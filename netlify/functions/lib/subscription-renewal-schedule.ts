/**
 * Centralized QStash renewal scheduling — syncRenewalSchedule() after any next_charge_at / autorenew change.
 * Phase 2A: publish/persist failure recovery, advisory lock, needs_sync retries.
 */

import { isMissingColumnError, isMissingRelationError, query } from './db';
import { isSubscriptionAutoRenewEnabled } from './subscription-feature-flag';
import {
  cancelQStashMessage,
  publishRenewalTickMessage,
  resolveSubscriptionRenewalTickUrl,
} from './subscription-qstash-client';
import { isSubscriptionQStashScheduleEnabled } from './subscription-qstash-flags';
import {
  renewalScheduleDueAtIso,
  renewalScheduleDueAtMatches,
} from './subscription-renewal-schedule-due';
import { withSubscriptionScheduleLock } from './subscription-renewal-schedule-lock';
import type { SubscriptionStatus } from './subscriptions';
import { logSubscriptionEvent, SUBSCRIPTION_LOG_EVENTS } from './subscription-observability';

export type RenewalScheduleIntent = 'charge' | 'period_end';

export type RenewalTickPayload = {
  subscriptionId: string;
  scheduleGeneration: number;
  intent: RenewalScheduleIntent;
  dueAt: string;
};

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

export async function loadSubscriptionScheduleRow(
  subscriptionId: string
): Promise<SubscriptionScheduleRow | null> {
  try {
    const result = await query<SubscriptionScheduleRow>(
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

async function clearRenewalScheduleInDb(subscriptionId: string): Promise<void> {
  await query(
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

async function persistRenewalScheduleInDb(params: {
  subscriptionId: string;
  messageId: string | null;
  dueAt: Date;
  intent: RenewalScheduleIntent;
  scheduleGeneration: number;
  needsSync: boolean;
}): Promise<void> {
  await query(
    `UPDATE subscriptions
     SET renewal_schedule_message_id = $2,
         renewal_schedule_due_at = $3,
         renewal_schedule_intent = $4,
         renewal_schedule_generation = $5,
         renewal_schedule_needs_sync = $6,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1::uuid`,
    [
      params.subscriptionId,
      params.messageId,
      params.dueAt,
      params.intent,
      params.scheduleGeneration,
      params.needsSync,
    ]
  );
}

const PERSIST_RETRY_ATTEMPTS = 3;

async function persistRenewalScheduleWithRetry(params: {
  subscriptionId: string;
  messageId: string;
  dueAt: Date;
  intent: RenewalScheduleIntent;
  scheduleGeneration: number;
}): Promise<'ok' | 'failed'> {
  let lastError: unknown;
  for (let attempt = 0; attempt < PERSIST_RETRY_ATTEMPTS; attempt++) {
    try {
      await persistRenewalScheduleInDb({
        ...params,
        needsSync: false,
      });
      return 'ok';
    } catch (error) {
      lastError = error;
      if (attempt < PERSIST_RETRY_ATTEMPTS - 1) {
        await sleep(100 * (attempt + 1));
      }
    }
  }

  try {
    await persistRenewalScheduleInDb({
      subscriptionId: params.subscriptionId,
      messageId: params.messageId,
      dueAt: params.dueAt,
      intent: params.intent,
      scheduleGeneration: params.scheduleGeneration,
      needsSync: true,
    });
  } catch {
    /* fall through */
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

/** R1: publish failed after cancel — do not leave a zombie message_id. */
async function markSchedulePublishFailed(subscriptionId: string): Promise<void> {
  try {
    await query(
      `UPDATE subscriptions
       SET renewal_schedule_message_id = NULL,
           renewal_schedule_needs_sync = true,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1::uuid`,
      [subscriptionId]
    );
  } catch (error) {
    if (isMissingColumnError(error)) {
      await query(
        `UPDATE subscriptions
         SET renewal_schedule_message_id = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1::uuid`,
        [subscriptionId]
      );
    } else {
      throw error;
    }
  }
}

export async function markRenewalScheduleSyncRequested(subscriptionId: string): Promise<void> {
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

async function cancelStoredScheduleMessage(row: SubscriptionScheduleRow): Promise<void> {
  const messageId = row.renewal_schedule_message_id?.trim();
  if (!messageId) return;
  await cancelQStashMessage(messageId);
}

function scheduleIsUnchanged(row: SubscriptionScheduleRow, target: RenewalScheduleTarget): boolean {
  if (row.renewal_schedule_needs_sync) return false;
  if (!row.renewal_schedule_message_id?.trim()) return false;
  if (row.renewal_schedule_intent !== target.intent) return false;
  if (!renewalScheduleDueAtMatches(row.renewal_schedule_due_at, target.dueAt)) return false;
  return true;
}

async function syncRenewalScheduleUnlocked(
  subscriptionId: string,
  now: Date = new Date()
): Promise<{ status: 'skipped' | 'cleared' | 'scheduled' | 'unchanged'; detail?: string }> {
  if (!isSubscriptionQStashScheduleEnabled()) {
    return { status: 'skipped', detail: 'schedule_disabled' };
  }

  const tickUrl = resolveSubscriptionRenewalTickUrl();
  if (!tickUrl) {
    return { status: 'skipped', detail: 'missing_tick_url' };
  }

  const row = await loadSubscriptionScheduleRow(subscriptionId);
  if (!row) {
    return { status: 'skipped', detail: 'subscription_not_found' };
  }

  const target = resolveRenewalScheduleTarget(row, now);

  if (!target) {
    await cancelStoredScheduleMessage(row);
    await clearRenewalScheduleInDb(subscriptionId);
    logSubscriptionEvent(SUBSCRIPTION_LOG_EVENTS.SCHEDULER_CYCLE, {
      source: 'qstash_schedule',
      outcome: 'cleared',
      subscriptionId,
    });
    return { status: 'cleared' };
  }

  if (scheduleIsUnchanged(row, target)) {
    return { status: 'unchanged' };
  }

  await cancelStoredScheduleMessage(row);

  const nextGeneration = (row.renewal_schedule_generation ?? 0) + 1;
  const payload: RenewalTickPayload = {
    subscriptionId: row.id,
    scheduleGeneration: nextGeneration,
    intent: target.intent,
    dueAt: renewalScheduleDueAtIso(target.dueAt),
  };

  const notBeforeSec = Math.floor(target.dueAt.getTime() / 1000);
  let published: Awaited<ReturnType<typeof publishRenewalTickMessage>> = null;
  try {
    published = await publishRenewalTickMessage({
      url: tickUrl,
      body: payload,
      notBefore: notBeforeSec,
      deduplicationId: `subscription-renewal-${row.id}-g${nextGeneration}`,
    });
  } catch (error) {
    await markSchedulePublishFailed(subscriptionId);
    logSubscriptionEvent(
      SUBSCRIPTION_LOG_EVENTS.SCHEDULER_ERROR,
      {
        source: 'qstash_schedule',
        reason: 'publish_failed',
        subscriptionId,
        error: error instanceof Error ? error.message : String(error),
      },
      'error'
    );
    return { status: 'skipped', detail: 'publish_failed' };
  }

  if (!published?.messageId) {
    await markSchedulePublishFailed(subscriptionId);
    logSubscriptionEvent(
      SUBSCRIPTION_LOG_EVENTS.SCHEDULER_ERROR,
      { source: 'qstash_schedule', reason: 'publish_failed', subscriptionId },
      'error'
    );
    return { status: 'skipped', detail: 'publish_failed' };
  }

  const persistOutcome = await persistRenewalScheduleWithRetry({
    subscriptionId: row.id,
    messageId: published.messageId,
    dueAt: target.dueAt,
    intent: target.intent,
    scheduleGeneration: nextGeneration,
  });

  logSubscriptionEvent(SUBSCRIPTION_LOG_EVENTS.SCHEDULER_CYCLE, {
    source: 'qstash_schedule',
    outcome: persistOutcome === 'ok' ? 'scheduled' : 'scheduled_needs_reconcile',
    subscriptionId,
    intent: target.intent,
    scheduleGeneration: nextGeneration,
    messageId: published.messageId,
    deduplicated: published.deduplicated,
    needsSync: persistOutcome === 'failed',
  });

  return {
    status: 'scheduled',
    detail: persistOutcome === 'failed' ? 'persist_retry_failed' : undefined,
  };
}

/**
 * Reconcile QStash deferred tick with current subscription billing state.
 */
export async function syncRenewalSchedule(
  subscriptionId: string,
  now: Date = new Date()
): Promise<{ status: 'skipped' | 'cleared' | 'scheduled' | 'unchanged'; detail?: string }> {
  return withSubscriptionScheduleLock(subscriptionId, () =>
    syncRenewalScheduleUnlocked(subscriptionId, now)
  );
}

const QUEUE_SYNC_RETRY_DELAYS_MS = [0, 500, 2000, 5000];

/** Fire-and-forget with bounded retries — billing callers are never blocked. */
export function queueRenewalScheduleSync(subscriptionId: string): void {
  void (async () => {
    try {
      await markRenewalScheduleSyncRequested(subscriptionId);
    } catch (error) {
      console.error('[subscription-renewal-schedule] mark needs_sync failed', {
        subscriptionId,
        error: error instanceof Error ? error.message : String(error),
      });
    }

    for (let i = 0; i < QUEUE_SYNC_RETRY_DELAYS_MS.length; i++) {
      const delay = QUEUE_SYNC_RETRY_DELAYS_MS[i]!;
      if (delay > 0) await sleep(delay);
      try {
        const result = await syncRenewalSchedule(subscriptionId);
        if (
          result.status === 'scheduled' ||
          result.status === 'cleared' ||
          result.status === 'unchanged'
        ) {
          return;
        }
        if (result.detail === 'publish_failed' || result.detail === 'persist_retry_failed') {
          continue;
        }
        if (result.status === 'skipped' && result.detail === 'schedule_disabled') {
          return;
        }
      } catch (error) {
        console.error('[subscription-renewal-schedule] sync failed', {
          subscriptionId,
          attempt: i + 1,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  })();
}

export { renewalScheduleDueAtMatches } from './subscription-renewal-schedule-due';
