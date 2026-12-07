/**
 * QStash subscription-renewal-tick logic (single subscription, no full runRenewalCycle).
 */

import {
  attemptRenewalChargeForSubscription,
  reconcileRenewalClaimBlockers,
} from './subscription-renewal-engine';
import { applySubscriptionPeriodEnded } from './subscription-renewal-fulfillment';
import { renewalScheduleDueAtMatches } from './subscription-renewal-schedule-due';
import { tickPayloadMatchesScheduleRow } from './subscription-renewal-schedule-coherence';
import {
  awaitRenewalScheduleSync,
  loadSubscriptionScheduleRow,
  type RenewalScheduleTarget,
  type RenewalTickPayload,
  queueRenewalScheduleSync,
  repairLaggingTickScheduleMetadata,
  resolveRenewalScheduleTarget,
} from './subscription-renewal-schedule';
import { resolveSubscriptionRenewalTickUrl } from './subscription-qstash-client';
import { verifyQStashSignature } from './subscription-qstash-receiver';
import {
  isSubscriptionQStashEnabled,
  isSubscriptionQStashTickLive,
} from './subscription-qstash-flags';
import { toPresenceStatus } from './subscription-state';
import { logSubscriptionEvent, SUBSCRIPTION_LOG_EVENTS } from './subscription-observability';

export type RenewalTickOutcome =
  | 'unauthorized'
  | 'disabled'
  | 'invalid_payload'
  | 'subscription_not_found'
  | 'stale_generation'
  | 'stale_intent'
  | 'stale_due_at'
  | 'schedule_metadata_out_of_sync'
  | 'ineligible_status'
  | 'shadow'
  | 'period_ended'
  | 'charge_attempted'
  | 'charge_skipped'
  | 'charge_error';

export type RenewalTickResult = {
  ok: boolean;
  statusCode: number;
  outcome: RenewalTickOutcome;
  mode: 'shadow' | 'live';
  detail?: Record<string, unknown>;
};

function readHeader(headers: Record<string, string | undefined>, name: string): string {
  const direct = headers[name];
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  const lower = headers[name.toLowerCase()];
  if (typeof lower === 'string' && lower.trim()) return lower.trim();
  return '';
}

export function parseRenewalTickPayload(raw: string | null | undefined): RenewalTickPayload | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<RenewalTickPayload>;
    if (typeof parsed.subscriptionId !== 'string' || !parsed.subscriptionId.trim()) return null;
    if (
      typeof parsed.scheduleGeneration !== 'number' ||
      !Number.isFinite(parsed.scheduleGeneration)
    ) {
      return null;
    }
    if (parsed.intent !== 'charge' && parsed.intent !== 'period_end') return null;
    if (typeof parsed.dueAt !== 'string' || !parsed.dueAt.trim()) return null;
    if (Number.isNaN(Date.parse(parsed.dueAt))) return null;
    return {
      subscriptionId: parsed.subscriptionId.trim(),
      scheduleGeneration: parsed.scheduleGeneration,
      intent: parsed.intent,
      dueAt: parsed.dueAt.trim(),
    };
  } catch {
    return null;
  }
}

export type ProcessRenewalTickOptions = {
  /** Test-only bypass for signature verification. */
  skipSignatureVerification?: boolean;
  now?: Date;
};

function renewalScheduleTargetFingerprint(target: RenewalScheduleTarget | null): string | null {
  if (!target) return null;
  return `${target.intent}:${target.dueAt.getTime()}`;
}

/** Reschedule only when billing-derived tick target changed (e.g. PM quarantined, period advanced). */
function shouldQueueRenewalScheduleSyncAfterCharge(params: {
  rowBeforeCharge: NonNullable<Awaited<ReturnType<typeof loadSubscriptionScheduleRow>>>;
  rowAfterCharge: Awaited<ReturnType<typeof loadSubscriptionScheduleRow>>;
  now: Date;
  chargeOutcome: 'attempted' | 'skipped' | 'error';
}): boolean {
  if (params.chargeOutcome === 'attempted') {
    return true;
  }
  if (params.chargeOutcome === 'error') {
    return false;
  }
  if (!params.rowAfterCharge) {
    return false;
  }
  const before = renewalScheduleTargetFingerprint(
    resolveRenewalScheduleTarget(params.rowBeforeCharge, params.now)
  );
  const after = renewalScheduleTargetFingerprint(
    resolveRenewalScheduleTarget(params.rowAfterCharge, params.now)
  );
  return before !== after;
}

function isChargeSlotDueForPayload(
  row: NonNullable<Awaited<ReturnType<typeof loadSubscriptionScheduleRow>>>,
  payload: RenewalTickPayload,
  now: Date
): boolean {
  if (payload.intent !== 'charge') {
    return false;
  }
  const target = resolveRenewalScheduleTarget(row, now);
  if (!target || target.intent !== 'charge') {
    return false;
  }
  if (!renewalScheduleDueAtMatches(target.dueAt, payload.dueAt)) {
    return false;
  }
  return target.dueAt.getTime() <= now.getTime();
}

type StaleTickClassification =
  | { kind: 'aligned' }
  | { kind: 'stale_generation'; expected: number; payload: number }
  | { kind: 'stale_intent' }
  | { kind: 'stale_due_at' };

function classifyTickScheduleMismatch(
  payload: RenewalTickPayload,
  row: NonNullable<Awaited<ReturnType<typeof loadSubscriptionScheduleRow>>>
): StaleTickClassification {
  if (tickPayloadMatchesScheduleRow(payload, row)) {
    return { kind: 'aligned' };
  }
  if ((row.renewal_schedule_generation ?? 0) !== payload.scheduleGeneration) {
    return {
      kind: 'stale_generation',
      expected: row.renewal_schedule_generation ?? 0,
      payload: payload.scheduleGeneration,
    };
  }
  if (row.renewal_schedule_intent !== payload.intent) {
    return { kind: 'stale_intent' };
  }
  return { kind: 'stale_due_at' };
}

export async function processSubscriptionRenewalTick(
  params: {
    body: string;
    headers: Record<string, string | undefined>;
  },
  options: ProcessRenewalTickOptions = {}
): Promise<RenewalTickResult> {
  if (!isSubscriptionQStashEnabled()) {
    return { ok: false, statusCode: 503, outcome: 'disabled', mode: 'shadow' };
  }

  if (!options.skipSignatureVerification) {
    const signature = readHeader(params.headers, 'upstash-signature');
    if (!signature) {
      return { ok: false, statusCode: 401, outcome: 'unauthorized', mode: 'shadow' };
    }
    const valid = await verifyQStashSignature({
      body: params.body,
      signature,
      url: resolveSubscriptionRenewalTickUrl(),
    });
    if (!valid) {
      return { ok: false, statusCode: 401, outcome: 'unauthorized', mode: 'shadow' };
    }
  }

  const payload = parseRenewalTickPayload(params.body);
  if (!payload) {
    return { ok: false, statusCode: 400, outcome: 'invalid_payload', mode: 'shadow' };
  }

  const now = options.now ?? new Date();
  const live = isSubscriptionQStashTickLive();
  const mode = live ? 'live' : 'shadow';
  const qstashMessageId = readHeader(params.headers, 'upstash-message-id');

  let row = await loadSubscriptionScheduleRow(payload.subscriptionId);
  if (!row) {
    return {
      ok: true,
      statusCode: 200,
      outcome: 'subscription_not_found',
      mode: live ? 'live' : 'shadow',
    };
  }

  let mismatch = classifyTickScheduleMismatch(payload, row);
  if (mismatch.kind !== 'aligned') {
    const repair = await repairLaggingTickScheduleMetadata(payload.subscriptionId, payload, {
      qstashMessageId,
      now,
    });
    if (repair === 'adopted' || repair === 'aligned') {
      const reloaded = await loadSubscriptionScheduleRow(payload.subscriptionId);
      if (reloaded) {
        row = reloaded;
        mismatch = classifyTickScheduleMismatch(payload, row);
      }
    }
  }

  if (mismatch.kind !== 'aligned') {
    const chargeDue = live && isChargeSlotDueForPayload(row, payload, now);
    if (mismatch.kind === 'stale_generation' && mismatch.payload < mismatch.expected) {
      return {
        ok: true,
        statusCode: 200,
        outcome: 'stale_generation',
        mode,
        detail: {
          expectedGeneration: mismatch.expected,
          payloadGeneration: mismatch.payload,
        },
      };
    }

    if (chargeDue) {
      logSubscriptionEvent(
        SUBSCRIPTION_LOG_EVENTS.SCHEDULER_ERROR,
        {
          source: 'qstash_tick',
          reason: 'schedule_metadata_out_of_sync',
          subscriptionId: payload.subscriptionId,
          scheduleGeneration: payload.scheduleGeneration,
          dbGeneration: row.renewal_schedule_generation,
          dueAt: payload.dueAt,
          qstashMessageId: qstashMessageId || undefined,
        },
        'warn'
      );
      return {
        ok: false,
        statusCode: 503,
        outcome: 'schedule_metadata_out_of_sync',
        mode,
        detail: {
          mismatch: mismatch.kind,
          expectedGeneration: row.renewal_schedule_generation,
          payloadGeneration: payload.scheduleGeneration,
        },
      };
    }

    if (mismatch.kind === 'stale_generation') {
      return {
        ok: true,
        statusCode: 200,
        outcome: 'stale_generation',
        mode,
        detail: {
          expectedGeneration: mismatch.expected,
          payloadGeneration: mismatch.payload,
        },
      };
    }
    if (mismatch.kind === 'stale_intent') {
      return { ok: true, statusCode: 200, outcome: 'stale_intent', mode };
    }
    return { ok: true, statusCode: 200, outcome: 'stale_due_at', mode };
  }

  if (payload.intent === 'period_end') {
    if (row.status !== 'cancel_at_period_end') {
      return {
        ok: true,
        statusCode: 200,
        outcome: 'ineligible_status',
        mode,
        detail: { status: row.status, intent: payload.intent },
      };
    }

    if (!live) {
      logSubscriptionEvent(SUBSCRIPTION_LOG_EVENTS.SCHEDULER_DRY_RUN, {
        source: 'qstash_tick',
        outcome: 'shadow_period_end',
        subscriptionId: payload.subscriptionId,
      });
      return { ok: true, statusCode: 200, outcome: 'shadow', mode };
    }

    const ended = await applySubscriptionPeriodEnded(payload.subscriptionId, row.user_id);
    queueRenewalScheduleSync(payload.subscriptionId);
    return {
      ok: true,
      statusCode: 200,
      outcome: ended ? 'period_ended' : 'charge_skipped',
      mode: 'live',
      detail: { applied: Boolean(ended) },
    };
  }

  // charge intent
  const presence = toPresenceStatus({
    status: row.status,
  } as import('./subscriptions').Subscription);

  if (presence !== 'active' && presence !== 'past_due') {
    return {
      ok: true,
      statusCode: 200,
      outcome: 'ineligible_status',
      mode,
      detail: { status: row.status, presence },
    };
  }

  if (!row.payment_method_id?.trim()) {
    return {
      ok: true,
      statusCode: 200,
      outcome: 'ineligible_status',
      mode,
      detail: { reason: 'missing_payment_method' },
    };
  }

  if (!live) {
    logSubscriptionEvent(SUBSCRIPTION_LOG_EVENTS.SCHEDULER_DRY_RUN, {
      source: 'qstash_tick',
      outcome: 'shadow_charge',
      subscriptionId: payload.subscriptionId,
    });
    return { ok: true, statusCode: 200, outcome: 'shadow', mode };
  }

  await reconcileRenewalClaimBlockers(payload.subscriptionId);
  const chargeOutcome = await attemptRenewalChargeForSubscription(payload.subscriptionId, now);
  const rowAfterCharge = await loadSubscriptionScheduleRow(payload.subscriptionId);
  const shouldSync = shouldQueueRenewalScheduleSyncAfterCharge({
    rowBeforeCharge: row,
    rowAfterCharge,
    now,
    chargeOutcome,
  });

  if (chargeOutcome === 'attempted' || shouldSync) {
    await awaitRenewalScheduleSync(payload.subscriptionId);
  }

  const outcome: RenewalTickOutcome =
    chargeOutcome === 'attempted'
      ? 'charge_attempted'
      : chargeOutcome === 'skipped'
        ? 'charge_skipped'
        : 'charge_error';

  return {
    ok: chargeOutcome !== 'error',
    statusCode: chargeOutcome === 'error' ? 500 : 200,
    outcome,
    mode: 'live',
  };
}
