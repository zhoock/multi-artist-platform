/**
 * Centralized QStash renewal scheduling — syncRenewalSchedule() after any next_charge_at / autorenew change.
 * Phase 2A: publish/persist failure recovery, advisory lock, needs_sync retries.
 */

import { isMissingColumnError, isMissingRelationError, query } from './db';
import { isSubscriptionAutoRenewEnabled } from './subscription-feature-flag';
import {
  cancelQStashMessage,
  evaluateRenewalScheduleTickHealth,
  isRenewalScheduleMessageInactive,
  publishRenewalTickMessage,
  resolveSubscriptionRenewalTickUrl,
  unknownPublishMayRepublish,
} from './subscription-qstash-client';
import { findUnresolvedRenewalAttemptForSubscription } from './subscription-billing';
import { maybeQueueScheduleRecovery } from './subscription-renewal-recovery-publish';
import { isSubscriptionQStashScheduleEnabled } from './subscription-qstash-flags';
import {
  buildRenewalTickDeduplicationId,
  isAdoptableScheduleMetadataLag,
  tickPayloadMatchesScheduleRow,
} from './subscription-renewal-schedule-coherence';
import {
  renewalScheduleDueAtIso,
  renewalScheduleDueAtMatches,
} from './subscription-renewal-schedule-due';
import {
  ScheduleIntentSchemaError,
  ScheduleIntentUnavailableError,
  attachUnconfirmedScheduleMessage,
  claimFirstPublishAttempt,
  findPublishUnconfirmedIntent,
  markPublishUnconfirmed,
  markScheduleIntentCommitted,
  recordScheduleIntentMessage,
  reserveScheduleIntent,
} from './subscription-renewal-schedule-intent';
import type {
  AttachUnconfirmedResult,
  UnconfirmedLogCandidate,
} from './subscription-renewal-schedule-intent';
import {
  ScheduleLockBusyError,
  withSubscriptionScheduleLock,
} from './subscription-renewal-schedule-lock';
import type { SubscriptionStatus } from './subscriptions';
import { logSubscriptionEvent, SUBSCRIPTION_LOG_EVENTS } from './subscription-observability';

export type {
  RenewalScheduleIntent,
  RenewalTickPayload,
} from './subscription-renewal-schedule-coherence';
import type {
  RenewalScheduleIntent,
  RenewalTickPayload,
} from './subscription-renewal-schedule-coherence';

export type RenewalScheduleTarget = {
  intent: RenewalScheduleIntent;
  dueAt: Date;
};

export interface SubscriptionScheduleRow {
  id: string;
  user_id: string;
  status: SubscriptionStatus;
  payment_method_id: string | null;
  next_charge_at: Date | null;
  expires_at: Date | null;
  renewal_schedule_message_id: string | null;
  renewal_schedule_due_at: Date | null;
  renewal_schedule_intent: RenewalScheduleIntent | null;
  renewal_schedule_generation: number;
  renewal_schedule_needs_sync: boolean;
}

const SCHEDULE_SELECT = `
  id,
  user_id,
  status,
  payment_method_id,
  next_charge_at,
  expires_at,
  renewal_schedule_message_id,
  renewal_schedule_due_at,
  renewal_schedule_intent,
  renewal_schedule_generation,
  COALESCE(renewal_schedule_needs_sync, false) AS renewal_schedule_needs_sync`;

function toDate(value: Date | string | null | undefined): Date | null {
  if (value == null) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Derives the next deferred tick from subscription billing state. */
export function resolveRenewalScheduleTarget(
  subscription: Pick<
    SubscriptionScheduleRow,
    'status' | 'payment_method_id' | 'next_charge_at' | 'expires_at'
  >,
  now: Date = new Date()
): RenewalScheduleTarget | null {
  const expiresAt = toDate(subscription.expires_at);
  const nextChargeAt = toDate(subscription.next_charge_at);
  const hasPm = Boolean(subscription.payment_method_id?.trim());

  if (
    subscription.status === 'cancel_at_period_end' &&
    expiresAt &&
    expiresAt.getTime() > now.getTime()
  ) {
    return { intent: 'period_end', dueAt: expiresAt };
  }

  if (
    (subscription.status === 'active' || subscription.status === 'past_due') &&
    hasPm &&
    isSubscriptionAutoRenewEnabled()
  ) {
    const due = nextChargeAt ?? expiresAt;
    if (due) {
      return { intent: 'charge', dueAt: due };
    }
  }

  return null;
}

/**
 * True while a charge tick fired but billing dates / renewal payment have not moved past the due slot.
 * Holds schedule republish until recovery, webhook fulfillment, or billing target change.
 */
export async function isRenewalChargeSettlementPending(
  row: Pick<
    SubscriptionScheduleRow,
    | 'id'
    | 'status'
    | 'payment_method_id'
    | 'next_charge_at'
    | 'expires_at'
    | 'renewal_schedule_due_at'
    | 'renewal_schedule_intent'
  >,
  now: Date = new Date()
): Promise<boolean> {
  const target = resolveRenewalScheduleTarget(row, now);
  if (!target || target.intent !== 'charge') {
    return false;
  }

  const nowMs = now.getTime();
  if (target.dueAt.getTime() > nowMs) {
    return false;
  }

  if (
    row.renewal_schedule_intent !== 'charge' ||
    !renewalScheduleDueAtMatches(row.renewal_schedule_due_at, target.dueAt)
  ) {
    return false;
  }

  if (await findUnresolvedRenewalAttemptForSubscription(row.id)) {
    return true;
  }

  const expiresAt = toDate(row.expires_at);
  const nextChargeAt = toDate(row.next_charge_at);
  if (expiresAt && expiresAt.getTime() <= nowMs) {
    return true;
  }
  if (nextChargeAt && nextChargeAt.getTime() <= nowMs) {
    return true;
  }

  return false;
}

type ScheduleQueryable = {
  query: (
    text: string,
    params?: unknown[]
  ) => Promise<{ rows: SubscriptionScheduleRow[]; rowCount?: number | null }>;
};

function defaultScheduleDb(): ScheduleQueryable {
  return {
    query: (text, params) => query<SubscriptionScheduleRow>(text, params),
  };
}

export async function loadSubscriptionScheduleRow(
  subscriptionId: string,
  db: ScheduleQueryable = defaultScheduleDb()
): Promise<SubscriptionScheduleRow | null> {
  try {
    const result = await db.query(
      `SELECT ${SCHEDULE_SELECT}
       FROM subscriptions
       WHERE id = $1::uuid
       LIMIT 1`,
      [subscriptionId]
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      ...row,
      renewal_schedule_needs_sync: row.renewal_schedule_needs_sync ?? false,
    };
  } catch (error) {
    if (isMissingRelationError(error) || isMissingColumnError(error)) return null;
    throw error;
  }
}

async function clearRenewalScheduleInDb(
  db: ScheduleQueryable,
  subscriptionId: string
): Promise<void> {
  await db.query(
    `UPDATE subscriptions
     SET renewal_schedule_message_id = NULL,
         renewal_schedule_due_at = NULL,
         renewal_schedule_intent = NULL,
         renewal_schedule_needs_sync = false,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1::uuid`,
    [subscriptionId]
  );
}

const PERSIST_RETRY_ATTEMPTS = 3;

type ScheduleSyncStatus = {
  status: 'skipped' | 'cleared' | 'scheduled' | 'unchanged';
  detail?: string;
};

type SchedulePlan =
  | { action: 'skipped'; detail: string }
  | { action: 'unchanged'; subscriptionId: string }
  | { action: 'cleared'; cancelId: string | null }
  | {
      action: 'publish';
      subscriptionId: string;
      cancelId: string | null;
      payload: RenewalTickPayload;
      dueAt: Date;
      scheduleGeneration: number;
      previousGeneration: number;
      tickUrl: string;
      replaceOfMessageId?: string;
    };

/** Row schedule matches target billing state (message id + due + intent). */
export function scheduleMatchesTarget(
  row: Pick<
    SubscriptionScheduleRow,
    'renewal_schedule_message_id' | 'renewal_schedule_due_at' | 'renewal_schedule_intent'
  >,
  target: RenewalScheduleTarget
): boolean {
  if (!row.renewal_schedule_message_id?.trim()) return false;
  if (row.renewal_schedule_intent !== target.intent) return false;
  if (!renewalScheduleDueAtMatches(row.renewal_schedule_due_at, target.dueAt)) return false;
  return true;
}

async function flagRenewalScheduleNeedsSync(subscriptionId: string): Promise<void> {
  try {
    await query(
      `UPDATE subscriptions
       SET renewal_schedule_needs_sync = true,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1::uuid`,
      [subscriptionId]
    );
  } catch (error) {
    if (!isMissingColumnError(error)) throw error;
  }
}

/**
 * Metadata matches billing target — adjust needs_sync only when QStash tick is verified active.
 * inactive → flag needs_sync; unknown → fail closed (no clear).
 */
export async function reconcileNeedsSyncWhenScheduleMetadataMatches(
  subscriptionId: string,
  row: Pick<
    SubscriptionScheduleRow,
    'renewal_schedule_message_id' | 'renewal_schedule_due_at' | 'renewal_schedule_intent'
  >,
  target: RenewalScheduleTarget
): Promise<'cleared' | 'flagged' | 'left_unchanged'> {
  if (!scheduleMatchesTarget(row, target)) {
    return 'left_unchanged';
  }
  const health = await evaluateRenewalScheduleTickHealth(row.renewal_schedule_message_id);
  if (health === 'active') {
    if (await publishUnconfirmedStillOpen(subscriptionId)) {
      await flagRenewalScheduleNeedsSync(subscriptionId);
      return 'flagged';
    }
    await clearRenewalScheduleNeedsSync(subscriptionId);
    return 'cleared';
  }
  if (health === 'inactive') {
    await flagRenewalScheduleNeedsSync(subscriptionId);
    return 'flagged';
  }
  return 'left_unchanged';
}

async function clearRenewalScheduleNeedsSync(subscriptionId: string): Promise<void> {
  try {
    await query(
      `UPDATE subscriptions
       SET renewal_schedule_needs_sync = false,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1::uuid`,
      [subscriptionId]
    );
  } catch (error) {
    if (!isMissingColumnError(error)) throw error;
  }
}

/** Publish failed — flag retry without dropping the prior working message_id. */
async function markSchedulePublishFailed(subscriptionId: string): Promise<void> {
  await withSubscriptionScheduleLock(subscriptionId, async (db) => {
    try {
      await db.query(
        `UPDATE subscriptions
         SET renewal_schedule_needs_sync = true,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1::uuid`,
        [subscriptionId]
      );
    } catch (error) {
      if (!isMissingColumnError(error)) throw error;
    }
  });
}

export async function markRenewalScheduleSyncRequested(subscriptionId: string): Promise<void> {
  const row = await loadSubscriptionScheduleRow(subscriptionId);
  if (!row) return;

  const target = resolveRenewalScheduleTarget(row);
  if (target && scheduleMatchesTarget(row, target)) {
    await reconcileNeedsSyncWhenScheduleMetadataMatches(subscriptionId, row, target);
    return;
  }
  if (!target && !row.renewal_schedule_message_id?.trim()) {
    return;
  }

  await flagRenewalScheduleNeedsSync(subscriptionId);
}

function scheduleIsUnchanged(row: SubscriptionScheduleRow, target: RenewalScheduleTarget): boolean {
  return scheduleMatchesTarget(row, target);
}

async function planRenewalSchedule(
  db: ScheduleQueryable,
  subscriptionId: string,
  now: Date
): Promise<SchedulePlan> {
  const tickUrl = resolveSubscriptionRenewalTickUrl();
  if (!tickUrl) {
    return { action: 'skipped', detail: 'missing_tick_url' };
  }

  const row = await loadSubscriptionScheduleRow(subscriptionId, db);
  if (!row) {
    return { action: 'skipped', detail: 'subscription_not_found' };
  }

  const target = resolveRenewalScheduleTarget(row, now);

  if (!target) {
    const cancelId = row.renewal_schedule_message_id?.trim() || null;
    await clearRenewalScheduleInDb(db, subscriptionId);
    return { action: 'cleared', cancelId };
  }

  if (scheduleIsUnchanged(row, target)) {
    const health = await evaluateRenewalScheduleTickHealth(row.renewal_schedule_message_id);
    if (health !== 'inactive') {
      return { action: 'unchanged', subscriptionId: row.id };
    }
    if (target.dueAt.getTime() > now.getTime()) {
      return { action: 'unchanged', subscriptionId: row.id };
    }
    if (await renewalSlotBlocksReplacement(row.id, target.dueAt)) {
      return { action: 'unchanged', subscriptionId: row.id };
    }
    const generation = row.renewal_schedule_generation ?? 0;
    return {
      action: 'publish',
      subscriptionId: row.id,
      cancelId: row.renewal_schedule_message_id?.trim() || null,
      dueAt: target.dueAt,
      scheduleGeneration: generation,
      previousGeneration: generation,
      tickUrl,
      replaceOfMessageId: row.renewal_schedule_message_id?.trim() || undefined,
      payload: {
        subscriptionId: row.id,
        scheduleGeneration: generation,
        intent: target.intent,
        dueAt: renewalScheduleDueAtIso(target.dueAt),
      },
    };
  }

  const previousGeneration = row.renewal_schedule_generation ?? 0;
  const nextGeneration = previousGeneration + 1;

  return {
    action: 'publish',
    subscriptionId: row.id,
    cancelId: row.renewal_schedule_message_id?.trim() || null,
    dueAt: target.dueAt,
    scheduleGeneration: nextGeneration,
    previousGeneration,
    tickUrl,
    payload: {
      subscriptionId: row.id,
      scheduleGeneration: nextGeneration,
      intent: target.intent,
      dueAt: renewalScheduleDueAtIso(target.dueAt),
    },
  };
}

/**
 * Cancels a published QStash message only when it is not the active row in DB.
 * On read errors or when messageId matches renewal_schedule_message_id — no cancel.
 */
async function safeCancelPublishedMessageUnlessActive(
  subscriptionId: string,
  messageId: string,
  options: { deduplicated: boolean }
): Promise<void> {
  const id = messageId?.trim();
  if (!id) return;

  if (options.deduplicated) {
    try {
      const row = await loadSubscriptionScheduleRow(subscriptionId);
      if (!row) return;
      if (row.renewal_schedule_message_id?.trim() === id) return;
      await cancelQStashMessage(id);
    } catch {
      /* fail closed — do not cancel */
    }
    return;
  }

  try {
    const row = await loadSubscriptionScheduleRow(subscriptionId);
    if (!row) return;
    if (row.renewal_schedule_message_id?.trim() === id) return;
    await cancelQStashMessage(id);
  } catch {
    /* fail closed — do not cancel */
  }
}

async function commitPublishedMessage(params: {
  subscriptionId: string;
  messageId: string;
  scheduleGeneration: number;
  previousGeneration: number;
  dueAt: Date;
  intent: RenewalScheduleIntent;
}): Promise<'ok' | 'stale' | 'failed'> {
  let lastError: unknown;
  for (let attempt = 0; attempt < PERSIST_RETRY_ATTEMPTS; attempt++) {
    try {
      const committed = await withSubscriptionScheduleLock(params.subscriptionId, async (db) => {
        const result = await db.query(
          `UPDATE subscriptions
           SET renewal_schedule_message_id = $2,
               renewal_schedule_due_at = $3,
               renewal_schedule_intent = $4,
               renewal_schedule_generation = $5,
               renewal_schedule_needs_sync = false,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1::uuid
             AND renewal_schedule_generation = $6
           RETURNING id`,
          [
            params.subscriptionId,
            params.messageId,
            params.dueAt,
            params.intent,
            params.scheduleGeneration,
            params.previousGeneration,
          ]
        );
        return (result?.rows?.length ?? 0) > 0;
      });
      return committed ? 'ok' : 'stale';
    } catch (error) {
      lastError = error;
      if (attempt < PERSIST_RETRY_ATTEMPTS - 1) {
        await sleep(100 * (attempt + 1));
      }
    }
  }

  try {
    await withSubscriptionScheduleLock(params.subscriptionId, async (db) => {
      await db.query(
        `UPDATE subscriptions
         SET renewal_schedule_needs_sync = true,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1::uuid
           AND renewal_schedule_generation = $2`,
        [params.subscriptionId, params.previousGeneration]
      );
    });
  } catch {
    /* recovery / queue retry while needs_sync stays true */
  }

  logSubscriptionEvent(
    SUBSCRIPTION_LOG_EVENTS.SCHEDULER_ERROR,
    {
      source: 'qstash_schedule',
      reason: 'persist_failed_after_publish',
      subscriptionId: params.subscriptionId,
      scheduleGeneration: params.scheduleGeneration,
      messageId: params.messageId,
      error: lastError instanceof Error ? lastError.message : String(lastError),
    },
    'error'
  );
  return 'failed';
}

async function renewalSlotBlocksReplacement(subscriptionId: string, dueAt: Date): Promise<boolean> {
  if (await findUnresolvedRenewalAttemptForSubscription(subscriptionId)) return true;
  const from = new Date(dueAt.getTime() - 1000);
  const to = new Date(dueAt.getTime() + 1000);
  try {
    const blocking = await query<{ id: string }>(
      `SELECT id
       FROM subscription_payments
       WHERE subscription_id = $1::uuid
         AND kind = 'renewal'
         AND period_end >= $2
         AND period_end <= $3
         AND (
           status IN ('pending', 'waiting_for_capture', 'succeeded')
           OR dispatch_phase = 'needs_review'
         )
       LIMIT 1`,
      [subscriptionId, from, to]
    );
    return (blocking.rows?.length ?? 0) > 0;
  } catch (error) {
    if (isMissingColumnError(error) || isMissingRelationError(error)) return true;
    throw error;
  }
}

async function commitIntentIfSubscriptionMatches(params: {
  subscriptionId: string;
  messageId: string;
  scheduleGeneration: number;
  dueAt: Date;
  intent: RenewalScheduleIntent;
}): Promise<void> {
  const row = await loadSubscriptionScheduleRow(params.subscriptionId);
  if (!row) return;
  if ((row.renewal_schedule_generation ?? 0) !== params.scheduleGeneration) return;
  if (row.renewal_schedule_message_id?.trim() !== params.messageId) return;
  if (row.renewal_schedule_intent !== params.intent) return;
  if (!renewalScheduleDueAtMatches(row.renewal_schedule_due_at, params.dueAt)) return;
  await markScheduleIntentCommitted({
    subscriptionId: params.subscriptionId,
    scheduleGeneration: params.scheduleGeneration,
    dueAt: params.dueAt,
  });
}

/** Missing outbox table is not an open uncertainty. Any other error still throws. */
async function publishUnconfirmedStillOpen(subscriptionId: string): Promise<boolean> {
  try {
    return (await findPublishUnconfirmedIntent(subscriptionId))?.status === 'publish_unconfirmed';
  } catch (error) {
    if (error instanceof ScheduleIntentSchemaError) return false;
    throw error;
  }
}

/**
 * Records one log-proven message id, then runs the normal sync.
 * No HTTP route calls this. An empty log or a 404 is not evidence.
 */
export async function adoptUnconfirmedRenewalMessage(params: {
  subscriptionId: string;
  scheduleGeneration: number;
  dueAt: Date;
  candidates: UnconfirmedLogCandidate[];
}): Promise<AttachUnconfirmedResult & { sync?: ScheduleSyncStatus }> {
  const destination = resolveSubscriptionRenewalTickUrl();
  if (!destination) return { outcome: 'rejected', reason: 'destination_mismatch' };
  const attached = await attachUnconfirmedScheduleMessage({ ...params, destination });
  if (attached.outcome === 'rejected') return attached;
  const sync = await syncRenewalSchedule(params.subscriptionId);
  return { ...attached, sync };
}

async function holdUnconfirmedPublish(params: {
  subscriptionId: string;
  scheduleGeneration: number;
  dueAt: Date;
  attemptedAt: Date | null;
}): Promise<ScheduleSyncStatus> {
  const row = await loadSubscriptionScheduleRow(params.subscriptionId);
  if (row && !row.renewal_schedule_needs_sync) {
    await flagRenewalScheduleNeedsSync(params.subscriptionId);
  }
  logSubscriptionEvent(
    SUBSCRIPTION_LOG_EVENTS.SCHEDULER_ERROR,
    {
      source: 'qstash_schedule',
      reason: 'publish_unconfirmed',
      subscriptionId: params.subscriptionId,
      scheduleGeneration: params.scheduleGeneration,
      dueAt: renewalScheduleDueAtIso(params.dueAt),
      publishAttemptedAt: params.attemptedAt?.toISOString() ?? null,
      deduplicationId: buildRenewalTickDeduplicationId(
        params.subscriptionId,
        params.scheduleGeneration,
        params.dueAt
      ),
    },
    'warn'
  );
  return { status: 'skipped', detail: 'publish_unconfirmed' };
}

async function applyRenewalSchedulePlan(
  plan: SchedulePlan,
  now: Date
): Promise<ScheduleSyncStatus> {
  if (plan.action === 'skipped') {
    return { status: 'skipped', detail: plan.detail };
  }
  if (plan.action === 'unchanged') {
    await clearRenewalScheduleNeedsSync(plan.subscriptionId);
    return { status: 'unchanged' };
  }
  if (plan.action === 'cleared') {
    if (plan.cancelId) await cancelQStashMessage(plan.cancelId);
    return { status: 'cleared' };
  }

  let intent;
  try {
    intent = await reserveScheduleIntent({
      subscriptionId: plan.subscriptionId,
      scheduleGeneration: plan.scheduleGeneration,
      dueAt: plan.dueAt,
      intent: plan.payload.intent,
    });
  } catch (error) {
    if (error instanceof ScheduleIntentSchemaError) {
      return { status: 'skipped', detail: 'schedule_intent_schema_missing' };
    }
    if (error instanceof ScheduleIntentUnavailableError) {
      return { status: 'skipped', detail: 'schedule_intent_unavailable' };
    }
    throw error;
  }

  const knownMessageId = intent.message_id?.trim() || '';
  if (knownMessageId) {
    const health = await evaluateRenewalScheduleTickHealth(knownMessageId);
    if (health !== 'inactive') {
      const persistOutcome = await commitPublishedMessage({
        subscriptionId: plan.subscriptionId,
        messageId: knownMessageId,
        scheduleGeneration: plan.scheduleGeneration,
        previousGeneration: plan.previousGeneration,
        dueAt: plan.dueAt,
        intent: plan.payload.intent,
      });
      if (persistOutcome === 'ok') {
        await commitIntentIfSubscriptionMatches({
          subscriptionId: plan.subscriptionId,
          messageId: knownMessageId,
          scheduleGeneration: plan.scheduleGeneration,
          dueAt: plan.dueAt,
          intent: plan.payload.intent,
        });
        return { status: 'scheduled' };
      }
      return {
        status: 'scheduled',
        detail: persistOutcome === 'failed' ? 'published_uncommitted' : 'stale_after_publish',
      };
    }
    if (await renewalSlotBlocksReplacement(plan.subscriptionId, plan.dueAt)) {
      return { status: 'unchanged', detail: 'renewal_attempt_open' };
    }
  }

  if (!knownMessageId && !plan.replaceOfMessageId) {
    if (intent.status === 'publish_unconfirmed') {
      return holdUnconfirmedPublish({
        subscriptionId: plan.subscriptionId,
        scheduleGeneration: plan.scheduleGeneration,
        dueAt: plan.dueAt,
        attemptedAt: intent.publish_attempted_at ? new Date(intent.publish_attempted_at) : null,
      });
    }
    const attemptedAt = await claimFirstPublishAttempt({
      subscriptionId: plan.subscriptionId,
      scheduleGeneration: plan.scheduleGeneration,
      dueAt: plan.dueAt,
      attemptedAt: now,
    });
    if (!attemptedAt || !unknownPublishMayRepublish(attemptedAt, now)) {
      await markPublishUnconfirmed({
        subscriptionId: plan.subscriptionId,
        scheduleGeneration: plan.scheduleGeneration,
        dueAt: plan.dueAt,
        at: now,
      });
      return holdUnconfirmedPublish({
        subscriptionId: plan.subscriptionId,
        scheduleGeneration: plan.scheduleGeneration,
        dueAt: plan.dueAt,
        attemptedAt,
      });
    }
  }

  const notBeforeSec = Math.floor(plan.dueAt.getTime() / 1000);
  let published: Awaited<ReturnType<typeof publishRenewalTickMessage>> = null;
  try {
    published = await publishRenewalTickMessage({
      url: plan.tickUrl,
      body: plan.payload,
      notBefore: notBeforeSec,
      deduplicationId: buildRenewalTickDeduplicationId(
        plan.subscriptionId,
        plan.scheduleGeneration,
        plan.dueAt,
        plan.replaceOfMessageId || knownMessageId || undefined
      ),
    });
  } catch (error) {
    await markSchedulePublishFailed(plan.subscriptionId);
    logSubscriptionEvent(
      SUBSCRIPTION_LOG_EVENTS.SCHEDULER_ERROR,
      {
        source: 'qstash_schedule',
        reason: 'publish_failed',
        subscriptionId: plan.subscriptionId,
        error: error instanceof Error ? error.message : String(error),
      },
      'error'
    );
    maybeQueueScheduleRecovery(plan.subscriptionId, 'publish_failed');
    return { status: 'skipped', detail: 'publish_failed' };
  }

  if (!published?.messageId) {
    await markSchedulePublishFailed(plan.subscriptionId);
    logSubscriptionEvent(
      SUBSCRIPTION_LOG_EVENTS.SCHEDULER_ERROR,
      {
        source: 'qstash_schedule',
        reason: 'publish_failed',
        subscriptionId: plan.subscriptionId,
      },
      'error'
    );
    maybeQueueScheduleRecovery(plan.subscriptionId, 'publish_failed');
    return { status: 'skipped', detail: 'publish_failed' };
  }

  const anchoredId = (plan.replaceOfMessageId || knownMessageId).trim();
  if (published.deduplicated && anchoredId && published.messageId !== anchoredId) {
    return { status: 'unchanged', detail: 'dedup_message_id_mismatch' };
  }
  if (published.deduplicated && anchoredId && published.messageId === anchoredId) {
    return { status: 'unchanged', detail: 'replacement_not_enqueued' };
  }

  let written: Awaited<ReturnType<typeof recordScheduleIntentMessage>>;
  try {
    written = await recordScheduleIntentMessage({
      subscriptionId: plan.subscriptionId,
      scheduleGeneration: plan.scheduleGeneration,
      dueAt: plan.dueAt,
      messageId: published.messageId,
      replaceOfMessageId: anchoredId || null,
    });
  } catch (error) {
    if (error instanceof ScheduleIntentSchemaError) {
      return { status: 'skipped', detail: 'schedule_intent_schema_missing' };
    }
    throw error;
  }

  if (written.outcome === 'kept_existing' && written.messageId !== published.messageId) {
    if (!published.deduplicated) {
      await cancelQStashMessage(published.messageId);
    }
    const persistKept = await commitPublishedMessage({
      subscriptionId: plan.subscriptionId,
      messageId: written.messageId,
      scheduleGeneration: plan.scheduleGeneration,
      previousGeneration: plan.previousGeneration,
      dueAt: plan.dueAt,
      intent: plan.payload.intent,
    });
    if (persistKept === 'ok') {
      await commitIntentIfSubscriptionMatches({
        subscriptionId: plan.subscriptionId,
        messageId: written.messageId,
        scheduleGeneration: plan.scheduleGeneration,
        dueAt: plan.dueAt,
        intent: plan.payload.intent,
      });
      return { status: 'scheduled' };
    }
    return {
      status: persistKept === 'failed' ? 'scheduled' : 'skipped',
      detail: persistKept === 'failed' ? 'published_uncommitted' : 'stale_after_publish',
    };
  }

  const persistOutcome = await commitPublishedMessage({
    subscriptionId: plan.subscriptionId,
    messageId: published.messageId,
    scheduleGeneration: plan.scheduleGeneration,
    previousGeneration: plan.previousGeneration,
    dueAt: plan.dueAt,
    intent: plan.payload.intent,
  });

  if (persistOutcome === 'stale') {
    const storedThisMessage =
      written.messageId === published.messageId && written.outcome !== 'kept_existing';
    if (!published.deduplicated && !storedThisMessage) {
      await safeCancelPublishedMessageUnlessActive(plan.subscriptionId, published.messageId, {
        deduplicated: false,
      });
    }
    return { status: 'skipped', detail: 'stale_after_publish' };
  }

  if (persistOutcome === 'ok') {
    await commitIntentIfSubscriptionMatches({
      subscriptionId: plan.subscriptionId,
      messageId: published.messageId,
      scheduleGeneration: plan.scheduleGeneration,
      dueAt: plan.dueAt,
      intent: plan.payload.intent,
    });
  }

  if (persistOutcome === 'ok' && plan.cancelId && plan.cancelId !== published.messageId) {
    await cancelQStashMessage(plan.cancelId);
  }

  logSubscriptionEvent(SUBSCRIPTION_LOG_EVENTS.SCHEDULER_CYCLE, {
    source: 'qstash_schedule',
    outcome: persistOutcome === 'ok' ? 'scheduled' : 'scheduled_needs_reconcile',
    subscriptionId: plan.subscriptionId,
    intent: plan.payload.intent,
    scheduleGeneration: plan.scheduleGeneration,
    messageId: published.messageId,
    deduplicated: published.deduplicated,
    needsSync: persistOutcome === 'failed',
  });

  if (persistOutcome === 'failed') {
    maybeQueueScheduleRecovery(plan.subscriptionId, 'persist_retry_failed', {
      dedupSuffix: `g${plan.scheduleGeneration}`,
    });
  }

  return {
    status: 'scheduled',
    detail: persistOutcome === 'failed' ? 'persist_retry_failed' : undefined,
  };
}

/**
 * Reconcile QStash deferred tick with current subscription billing state.
 * DB reservation and message-id commit each hold a short transaction lock.
 * The QStash HTTP call runs between them.
 */
export async function syncRenewalSchedule(
  subscriptionId: string,
  now: Date = new Date()
): Promise<ScheduleSyncStatus> {
  if (!isSubscriptionQStashScheduleEnabled()) {
    return { status: 'skipped', detail: 'schedule_disabled' };
  }

  try {
    const unconfirmed = await findPublishUnconfirmedIntent(subscriptionId);
    if (unconfirmed?.status === 'publish_unconfirmed') {
      return holdUnconfirmedPublish({
        subscriptionId,
        scheduleGeneration: unconfirmed.schedule_generation,
        dueAt: new Date(unconfirmed.due_at),
        attemptedAt: unconfirmed.publish_attempted_at
          ? new Date(unconfirmed.publish_attempted_at)
          : null,
      });
    }
  } catch (error) {
    if (error instanceof ScheduleIntentSchemaError) {
      return { status: 'skipped', detail: 'schedule_intent_schema_missing' };
    }
    throw error;
  }

  let plan: SchedulePlan;
  try {
    plan = await withSubscriptionScheduleLock(subscriptionId, (db) =>
      planRenewalSchedule(db, subscriptionId, now)
    );
  } catch (error) {
    if (error instanceof ScheduleLockBusyError) {
      return { status: 'skipped', detail: 'lock_busy' };
    }
    throw error;
  }

  const result = await applyRenewalSchedulePlan(plan, now);
  if (plan.action === 'cleared') {
    logSubscriptionEvent(SUBSCRIPTION_LOG_EVENTS.SCHEDULER_CYCLE, {
      source: 'qstash_schedule',
      outcome: 'cleared',
      subscriptionId,
    });
  }
  return result;
}

const QUEUE_SYNC_RETRY_DELAYS_MS = [0, 500, 2000, 5000];

const inflightScheduleSync = new Map<string, Promise<ScheduleSyncStatus>>();

export function resetRenewalScheduleSyncInflightForTests(): void {
  inflightScheduleSync.clear();
}

async function runQueuedRenewalScheduleSync(subscriptionId: string): Promise<ScheduleSyncStatus> {
  try {
    await markRenewalScheduleSyncRequested(subscriptionId);
  } catch (error) {
    console.error('[subscription-renewal-schedule] mark needs_sync failed', {
      subscriptionId,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  let last: ScheduleSyncStatus = { status: 'skipped', detail: 'exhausted_retries' };

  for (let i = 0; i < QUEUE_SYNC_RETRY_DELAYS_MS.length; i++) {
    const delay = QUEUE_SYNC_RETRY_DELAYS_MS[i]!;
    if (delay > 0) await sleep(delay);
    try {
      const result = await syncRenewalSchedule(subscriptionId);
      last = result;
      if (
        result.status === 'scheduled' ||
        result.status === 'cleared' ||
        result.status === 'unchanged'
      ) {
        return result;
      }
      if (
        result.detail === 'publish_failed' ||
        result.detail === 'persist_retry_failed' ||
        result.detail === 'published_uncommitted' ||
        result.detail === 'lock_busy' ||
        result.detail === 'stale_after_publish'
      ) {
        continue;
      }
      if (
        result.status === 'skipped' &&
        (result.detail === 'schedule_disabled' ||
          result.detail === 'schedule_intent_schema_missing' ||
          result.detail === 'publish_unconfirmed')
      ) {
        return result;
      }
    } catch (error) {
      console.error('[subscription-renewal-schedule] sync failed', {
        subscriptionId,
        attempt: i + 1,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (
    last.detail === 'exhausted_retries' ||
    last.detail === 'lock_busy' ||
    last.detail === 'stale_after_publish'
  ) {
    maybeQueueScheduleRecovery(subscriptionId, 'queue_exhausted');
  }

  return last;
}

function enqueueRenewalScheduleSync(subscriptionId: string): Promise<ScheduleSyncStatus> {
  const existing = inflightScheduleSync.get(subscriptionId);
  if (existing) return existing;

  const promise = runQueuedRenewalScheduleSync(subscriptionId).finally(() => {
    if (inflightScheduleSync.get(subscriptionId) === promise) {
      inflightScheduleSync.delete(subscriptionId);
    }
  });
  inflightScheduleSync.set(subscriptionId, promise);
  return promise;
}

/** Fire-and-forget with bounded retries — non-critical paths only. */
export function queueRenewalScheduleSync(subscriptionId: string): void {
  void enqueueRenewalScheduleSync(subscriptionId);
}

/** Awaits the same single-flight worker (initial fulfillment / critical path). */
export function awaitRenewalScheduleSync(subscriptionId: string): Promise<ScheduleSyncStatus> {
  return enqueueRenewalScheduleSync(subscriptionId);
}

/**
 * Queues sync only when billing target and stored schedule diverge.
 * Clears a stale needs_sync flag when the schedule already matches.
 */
export async function maybeQueueRenewalScheduleSync(subscriptionId: string): Promise<void> {
  if (!isSubscriptionQStashScheduleEnabled()) return;

  const row = await loadSubscriptionScheduleRow(subscriptionId);
  if (!row) return;

  const target = resolveRenewalScheduleTarget(row);
  if (target && scheduleMatchesTarget(row, target)) {
    const outcome = await reconcileNeedsSyncWhenScheduleMetadataMatches(
      subscriptionId,
      row,
      target
    );
    if (outcome === 'flagged') {
      queueRenewalScheduleSync(subscriptionId);
    }
    return;
  }
  if (!target && !row.renewal_schedule_message_id?.trim()) {
    if (await publishUnconfirmedStillOpen(subscriptionId)) {
      await flagRenewalScheduleNeedsSync(subscriptionId);
      return;
    }
    await clearRenewalScheduleNeedsSync(subscriptionId);
    return;
  }

  queueRenewalScheduleSync(subscriptionId);
}

export { renewalScheduleDueAtMatches } from './subscription-renewal-schedule-due';

export type RepairTickScheduleMetadataResult = 'aligned' | 'adopted' | 'still_misaligned';

/**
 * Aligns DB schedule metadata when QStash delivered a tick ahead of commit (generation lag).
 * Safe to call before charge: only CAS-advances generation when DB is exactly one generation behind payload.
 */
export async function repairLaggingTickScheduleMetadata(
  subscriptionId: string,
  payload: RenewalTickPayload,
  options: { qstashMessageId?: string | null; now?: Date } = {}
): Promise<RepairTickScheduleMetadataResult> {
  const now = options.now ?? new Date();
  let row = await loadSubscriptionScheduleRow(subscriptionId);
  if (!row) {
    return 'still_misaligned';
  }
  if (tickPayloadMatchesScheduleRow(payload, row)) {
    return 'aligned';
  }

  const tryAdopt = async (current: SubscriptionScheduleRow): Promise<boolean> => {
    if (!isAdoptableScheduleMetadataLag(payload, current)) {
      return false;
    }
    const messageId = options.qstashMessageId?.trim();
    if (!messageId) {
      return false;
    }
    const dueAt = new Date(payload.dueAt);
    const outcome = await commitPublishedMessage({
      subscriptionId,
      messageId,
      scheduleGeneration: payload.scheduleGeneration,
      previousGeneration: current.renewal_schedule_generation ?? 0,
      dueAt,
      intent: payload.intent,
    });
    return outcome === 'ok';
  };

  if (await tryAdopt(row)) {
    return 'adopted';
  }

  await syncRenewalSchedule(subscriptionId, now);
  row = await loadSubscriptionScheduleRow(subscriptionId);
  if (row && tickPayloadMatchesScheduleRow(payload, row)) {
    return 'aligned';
  }
  if (row && (await tryAdopt(row))) {
    return 'adopted';
  }

  return 'still_misaligned';
}
