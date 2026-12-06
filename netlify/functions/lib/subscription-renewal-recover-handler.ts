/**
 * Addressed QStash callback: recover one renewal payment attempt or one subscription schedule.
 */

import {
  getRenewalAttemptForReconciliation,
  markRenewalAttemptNeedsReview,
} from './subscription-billing';
import { resolveSubscriptionRenewalRecoverUrl } from './subscription-qstash-client';
import { isSubscriptionQStashEnabled } from './subscription-qstash-flags';
import { verifyQStashSignature } from './subscription-qstash-receiver';
import {
  readPaymentRecoveryAttempt,
  PAYMENT_RECOVERY_MAX_ATTEMPTS,
} from './subscription-renewal-recovery-attempt';
import { maybeQueuePaymentRecovery } from './subscription-renewal-recovery-publish';
import { resolveRenewalYooKassaPostRoute } from './subscription-renewal-post-policy';
import { reconcileOneRenewalAttempt } from './subscription-renewal-reconcile';
import { loadSubscriptionScheduleRow, syncRenewalSchedule } from './subscription-renewal-schedule';
import { subscriptionScheduleNeedsRepairAsync } from './subscription-renewal-schedule-reconcile';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type RenewalRecoveryKind = 'payment' | 'schedule';

export type RenewalRecoveryPayload = {
  kind: RenewalRecoveryKind;
  reason?: string;
  subscriptionPaymentId?: string;
  subscriptionId?: string;
  recoveryAttempt?: number;
};

export type RenewalRecoverOutcome =
  | 'unauthorized'
  | 'disabled'
  | 'invalid_payload'
  | 'noop'
  | 'payment_recovered'
  | 'schedule_recovered'
  | 'payment_retry_scheduled'
  | 'payment_recovery_exhausted'
  | 'schedule_skipped';

export type RenewalRecoverHandlerResult = {
  ok: boolean;
  statusCode: number;
  outcome: RenewalRecoverOutcome;
  detail?: Record<string, unknown>;
};

function readHeader(headers: Record<string, string | undefined>, name: string): string {
  const direct = headers[name];
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  const lower = headers[name.toLowerCase()];
  if (typeof lower === 'string' && lower.trim()) return lower.trim();
  return '';
}

export function isValidUuid(value: string): boolean {
  return UUID_RE.test(value.trim());
}

export function parseRenewalRecoveryPayload(
  raw: string | null | undefined
): RenewalRecoveryPayload | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<RenewalRecoveryPayload>;
    if (parsed.kind !== 'payment' && parsed.kind !== 'schedule') return null;

    if (parsed.kind === 'payment') {
      const subscriptionPaymentId =
        typeof parsed.subscriptionPaymentId === 'string' ? parsed.subscriptionPaymentId.trim() : '';
      if (!isValidUuid(subscriptionPaymentId)) return null;
      const recoveryAttempt = parsed.recoveryAttempt;
      if (
        typeof recoveryAttempt !== 'number' ||
        !Number.isFinite(recoveryAttempt) ||
        recoveryAttempt < 1 ||
        recoveryAttempt > PAYMENT_RECOVERY_MAX_ATTEMPTS ||
        !Number.isInteger(recoveryAttempt)
      ) {
        return null;
      }
      return {
        kind: 'payment',
        subscriptionPaymentId,
        reason: typeof parsed.reason === 'string' ? parsed.reason : undefined,
        recoveryAttempt,
      };
    }

    const subscriptionId =
      typeof parsed.subscriptionId === 'string' ? parsed.subscriptionId.trim() : '';
    if (!isValidUuid(subscriptionId)) return null;
    return {
      kind: 'schedule',
      subscriptionId,
      reason: typeof parsed.reason === 'string' ? parsed.reason : undefined,
    };
  } catch {
    return null;
  }
}

function isOpenRenewalPaymentStatus(status: string): boolean {
  return status === 'pending' || status === 'waiting_for_capture';
}

function isPaymentRecoveryEligible(
  attempt: NonNullable<Awaited<ReturnType<typeof getRenewalAttemptForReconciliation>>>,
  now: Date
): boolean {
  if (attempt.dispatch_phase === 'needs_review') return false;
  if (!isOpenRenewalPaymentStatus(attempt.status)) return false;

  const route = resolveRenewalYooKassaPostRoute({
    providerPaymentId: attempt.provider_payment_id,
    firstPostAt: attempt.first_post_at,
    now,
  });
  if (route === 'needs_review' || route === 'blocked_invalid_first_post') {
    return false;
  }
  return true;
}

export async function processSubscriptionRenewalRecover(
  params: {
    body: string;
    headers: Record<string, string | undefined>;
  },
  options: { skipSignatureVerification?: boolean; now?: Date } = {}
): Promise<RenewalRecoverHandlerResult> {
  if (!isSubscriptionQStashEnabled()) {
    return { ok: false, statusCode: 503, outcome: 'disabled' };
  }

  if (!options.skipSignatureVerification) {
    const signature = readHeader(params.headers, 'upstash-signature');
    if (!signature) {
      return { ok: false, statusCode: 401, outcome: 'unauthorized' };
    }
    const valid = await verifyQStashSignature({
      body: params.body,
      signature,
      url: resolveSubscriptionRenewalRecoverUrl(),
    });
    if (!valid) {
      return { ok: false, statusCode: 401, outcome: 'unauthorized' };
    }
  }

  const payload = parseRenewalRecoveryPayload(params.body);
  if (!payload) {
    return { ok: false, statusCode: 400, outcome: 'invalid_payload' };
  }

  const now = options.now ?? new Date();

  if (payload.kind === 'payment') {
    const attempt = await getRenewalAttemptForReconciliation(payload.subscriptionPaymentId!);
    if (!attempt) {
      return { ok: true, statusCode: 200, outcome: 'noop', detail: { kind: 'payment' } };
    }

    const storedAttempt = readPaymentRecoveryAttempt(attempt.raw_last_event);
    if (payload.recoveryAttempt !== storedAttempt) {
      return {
        ok: true,
        statusCode: 200,
        outcome: 'noop',
        detail: {
          kind: 'payment',
          reason: 'recovery_attempt_mismatch',
          expected: storedAttempt,
          got: payload.recoveryAttempt,
        },
      };
    }

    const postRoute = resolveRenewalYooKassaPostRoute({
      providerPaymentId: attempt.provider_payment_id,
      firstPostAt: attempt.first_post_at,
      now,
    });
    if (postRoute === 'needs_review' || postRoute === 'blocked_invalid_first_post') {
      await markRenewalAttemptNeedsReview(attempt.id, attempt.user_id);
      return {
        ok: true,
        statusCode: 200,
        outcome: 'noop',
        detail: { kind: 'payment', reason: 'needs_review' },
      };
    }

    if (!isPaymentRecoveryEligible(attempt, now)) {
      return { ok: true, statusCode: 200, outcome: 'noop', detail: { kind: 'payment' } };
    }

    const outcome = await reconcileOneRenewalAttempt(attempt, now);
    if (outcome === 'retry_later') {
      if (storedAttempt >= PAYMENT_RECOVERY_MAX_ATTEMPTS) {
        return {
          ok: true,
          statusCode: 200,
          outcome: 'payment_recovery_exhausted',
          detail: { reconcileOutcome: outcome, recoveryAttempt: storedAttempt },
        };
      }
      maybeQueuePaymentRecovery(payload.subscriptionPaymentId!, attempt.user_id, 'retry_later');
      return {
        ok: true,
        statusCode: 200,
        outcome: 'payment_retry_scheduled',
        detail: { reconcileOutcome: outcome },
      };
    }

    return {
      ok: true,
      statusCode: 200,
      outcome: 'payment_recovered',
      detail: { reconcileOutcome: outcome },
    };
  }

  const subscriptionId = payload.subscriptionId!;
  const row = await loadSubscriptionScheduleRow(subscriptionId);
  if (!row) {
    return {
      ok: true,
      statusCode: 200,
      outcome: 'noop',
      detail: { kind: 'schedule', missing: true },
    };
  }

  const needsRepair = await subscriptionScheduleNeedsRepairAsync(row, now);
  if (!needsRepair) {
    return { ok: true, statusCode: 200, outcome: 'noop', detail: { kind: 'schedule' } };
  }

  const syncResult = await syncRenewalSchedule(subscriptionId, now);
  if (syncResult.status === 'skipped' || syncResult.status === 'unchanged') {
    return {
      ok: true,
      statusCode: 200,
      outcome: 'schedule_skipped',
      detail: { sync: syncResult },
    };
  }

  return {
    ok: true,
    statusCode: 200,
    outcome: 'schedule_recovered',
    detail: { sync: syncResult },
  };
}
