/**
 * Fire-and-forget QStash publish for addressed subscription renewal recovery.
 * No recurring schedules — one message per failure episode (deduplicated).
 */

import { logSubscriptionEvent, SUBSCRIPTION_LOG_EVENTS } from './subscription-observability';
import {
  paymentRecoveryBackoffSec,
  releasePaymentRecoveryAttempt,
  reservePaymentRecoveryAttempt,
} from './subscription-renewal-recovery-attempt';
import {
  publishRenewalRecoveryMessage,
  type RenewalRecoveryBody,
} from './subscription-qstash-client';
import { isSubscriptionQStashEnabled } from './subscription-qstash-flags';

export type ScheduleRecoveryReason =
  | 'publish_failed'
  | 'persist_retry_failed'
  | 'queue_exhausted'
  | 'stale_after_publish';

export type PaymentRecoveryReason = 'provider_id_use_get' | 'post_provider_error' | 'retry_later';

const SCHEDULE_RECOVERY_BACKOFF_SEC = [60, 300, 900] as const;

function scheduleRecoveryBackoffSec(attempt: number): number {
  const idx = Math.min(Math.max(attempt, 0), SCHEDULE_RECOVERY_BACKOFF_SEC.length - 1);
  return SCHEDULE_RECOVERY_BACKOFF_SEC[idx]!;
}

/** Reserve → publish → CAS release only on confirmed publish failure. */
export async function publishPaymentRecoveryMessage(
  subscriptionPaymentId: string,
  userId: string,
  reason: PaymentRecoveryReason
): Promise<boolean> {
  const reserved = await reservePaymentRecoveryAttempt(subscriptionPaymentId, userId);
  if (!reserved.reserved) {
    logSubscriptionEvent(
      SUBSCRIPTION_LOG_EVENTS.SCHEDULER_CHARGE,
      {
        subscriptionPaymentId,
        outcome: 'skipped',
        reason: 'payment_recovery_attempt_limit',
      },
      'warn'
    );
    return false;
  }

  const attempt = reserved.attempt;
  const body: RenewalRecoveryBody = {
    kind: 'payment',
    subscriptionPaymentId,
    reason,
    recoveryAttempt: attempt,
  };

  const publishOutcome = await publishRenewalRecoveryMessage({
    body,
    deduplicationId: `recover-payment-${subscriptionPaymentId}-attempt-${attempt}`,
    notBeforeOffsetSec: paymentRecoveryBackoffSec(attempt),
  });

  if (publishOutcome.status === 'published') {
    return true;
  }

  if (publishOutcome.status === 'confirmed_failure') {
    const release = await releasePaymentRecoveryAttempt(subscriptionPaymentId, userId, attempt);
    logSubscriptionEvent(
      SUBSCRIPTION_LOG_EVENTS.SCHEDULER_ERROR,
      {
        source: 'qstash_recovery_publish',
        kind: 'payment',
        reason,
        subscriptionPaymentId,
        recoveryAttempt: attempt,
        publishOutcome: publishOutcome.reason,
        detail: publishOutcome.detail,
        reservationRelease: release,
      },
      'warn'
    );
    return false;
  }

  logSubscriptionEvent(
    SUBSCRIPTION_LOG_EVENTS.SCHEDULER_ERROR,
    {
      source: 'qstash_recovery_publish',
      kind: 'payment',
      reason,
      subscriptionPaymentId,
      recoveryAttempt: attempt,
      publishOutcome: 'ambiguous_failure',
      error: publishOutcome.error,
      reservationKept: true,
    },
    'warn'
  );
  return false;
}

/** Schedules addressed schedule recovery (non-blocking). */
export function maybeQueueScheduleRecovery(
  subscriptionId: string,
  reason: ScheduleRecoveryReason,
  options: { backoffAttempt?: number; dedupSuffix?: string } = {}
): void {
  if (!isSubscriptionQStashEnabled()) return;
  const id = subscriptionId?.trim();
  if (!id) return;

  const suffix = options.dedupSuffix?.trim() || reason;
  const attempt = options.backoffAttempt ?? 0;
  void publishRenewalRecoveryMessage({
    body: { kind: 'schedule', subscriptionId: id, reason },
    deduplicationId: `recover-schedule-${id}-${suffix}`,
    notBeforeOffsetSec: scheduleRecoveryBackoffSec(attempt),
  })
    .then((outcome) => {
      if (outcome.status !== 'published') {
        logSubscriptionEvent(
          SUBSCRIPTION_LOG_EVENTS.SCHEDULER_ERROR,
          {
            source: 'qstash_recovery_publish',
            kind: 'schedule',
            reason,
            subscriptionId: id,
            publishOutcome: outcome.status,
            detail:
              outcome.status === 'confirmed_failure'
                ? (outcome.detail ?? outcome.reason)
                : outcome.error,
          },
          'warn'
        );
      }
    })
    .catch((error) => {
      logSubscriptionEvent(
        SUBSCRIPTION_LOG_EVENTS.SCHEDULER_ERROR,
        {
          source: 'qstash_recovery_publish',
          kind: 'schedule',
          reason,
          subscriptionId: id,
          error: error instanceof Error ? error.message : String(error),
        },
        'warn'
      );
    });
}

/** Schedules addressed payment recovery (non-blocking). */
export function maybeQueuePaymentRecovery(
  subscriptionPaymentId: string,
  userId: string,
  reason: PaymentRecoveryReason
): void {
  if (!isSubscriptionQStashEnabled()) return;
  const id = subscriptionPaymentId?.trim();
  const uid = userId?.trim();
  if (!id || !uid) return;

  void publishPaymentRecoveryMessage(id, uid, reason).catch((error) => {
    logSubscriptionEvent(
      SUBSCRIPTION_LOG_EVENTS.SCHEDULER_ERROR,
      {
        source: 'qstash_recovery_publish',
        kind: 'payment',
        reason,
        subscriptionPaymentId: id,
        error: error instanceof Error ? error.message : String(error),
      },
      'warn'
    );
  });
}

export {
  paymentRecoveryBackoffSec,
  PAYMENT_RECOVERY_MAX_ATTEMPTS,
} from './subscription-renewal-recovery-attempt';
