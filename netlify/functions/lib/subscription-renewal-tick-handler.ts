/**
 * QStash subscription-renewal-tick logic (single subscription, no full runRenewalCycle).
 */

import {
  attemptRenewalChargeForSubscription,
  reconcileRenewalClaimBlockers,
} from './subscription-renewal-engine';
import { applySubscriptionPeriodEnded } from './subscription-renewal-fulfillment';
import { renewalScheduleDueAtMatches } from './subscription-renewal-schedule-due';
import {
  loadSubscriptionScheduleRow,
  type RenewalTickPayload,
  queueRenewalScheduleSync,
} from './subscription-renewal-schedule';
import { resolveSubscriptionRenewalTickUrl } from './subscription-qstash-client';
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

async function verifyQStashSignature(params: {
  body: string;
  signature: string;
}): Promise<boolean> {
  const currentSigningKey = process.env.QSTASH_CURRENT_SIGNING_KEY?.trim();
  const nextSigningKey = process.env.QSTASH_NEXT_SIGNING_KEY?.trim();
  if (!currentSigningKey || !nextSigningKey) return false;

  const url = resolveSubscriptionRenewalTickUrl() ?? undefined;

  try {
    const { Receiver } = await import('@upstash/qstash');
    const receiver = new Receiver({ currentSigningKey, nextSigningKey });
    await receiver.verify({
      signature: params.signature,
      body: params.body,
      url,
    });
    return true;
  } catch {
    return false;
  }
}

export type ProcessRenewalTickOptions = {
  /** Test-only bypass for signature verification. */
  skipSignatureVerification?: boolean;
  now?: Date;
};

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
    const valid = await verifyQStashSignature({ body: params.body, signature });
    if (!valid) {
      return { ok: false, statusCode: 401, outcome: 'unauthorized', mode: 'shadow' };
    }
  }

  const payload = parseRenewalTickPayload(params.body);
  if (!payload) {
    return { ok: false, statusCode: 400, outcome: 'invalid_payload', mode: 'shadow' };
  }

  const row = await loadSubscriptionScheduleRow(payload.subscriptionId);
  if (!row) {
    return {
      ok: true,
      statusCode: 200,
      outcome: 'subscription_not_found',
      mode: isSubscriptionQStashTickLive() ? 'live' : 'shadow',
    };
  }

  if ((row.renewal_schedule_generation ?? 0) !== payload.scheduleGeneration) {
    return {
      ok: true,
      statusCode: 200,
      outcome: 'stale_generation',
      mode: isSubscriptionQStashTickLive() ? 'live' : 'shadow',
      detail: {
        expectedGeneration: row.renewal_schedule_generation,
        payloadGeneration: payload.scheduleGeneration,
      },
    };
  }

  if (row.renewal_schedule_intent !== payload.intent) {
    return {
      ok: true,
      statusCode: 200,
      outcome: 'stale_intent',
      mode: isSubscriptionQStashTickLive() ? 'live' : 'shadow',
    };
  }

  if (!renewalScheduleDueAtMatches(row.renewal_schedule_due_at, payload.dueAt)) {
    return {
      ok: true,
      statusCode: 200,
      outcome: 'stale_due_at',
      mode: isSubscriptionQStashTickLive() ? 'live' : 'shadow',
    };
  }

  const now = options.now ?? new Date();
  const live = isSubscriptionQStashTickLive();
  const mode = live ? 'live' : 'shadow';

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
  queueRenewalScheduleSync(payload.subscriptionId);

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
