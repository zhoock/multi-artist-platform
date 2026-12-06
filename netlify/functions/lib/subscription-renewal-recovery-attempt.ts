/**
 * Payment recovery attempt counter — stored in subscription_payments.raw_last_event (no schema migration).
 */

import { isMissingRelationError, query } from './db';

export const PAYMENT_RECOVERY_MAX_ATTEMPTS = 10;

export const PAYMENT_RECOVERY_BACKOFF_SEC = [60, 300, 900] as const;

export function readPaymentRecoveryAttempt(rawLastEvent: unknown): number {
  if (rawLastEvent == null || typeof rawLastEvent !== 'object') return 0;
  const value = (rawLastEvent as Record<string, unknown>).renewalRecoveryAttempt;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.floor(value));
  }
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return Math.max(0, Math.floor(parsed));
  }
  return 0;
}

/** Maps 1-based attempt number to backoff seconds (capped at 900). */
export function paymentRecoveryBackoffSec(attempt: number): number {
  const idx = Math.min(Math.max(attempt - 1, 0), PAYMENT_RECOVERY_BACKOFF_SEC.length - 1);
  return PAYMENT_RECOVERY_BACKOFF_SEC[idx]!;
}

/**
 * Atomically reserves the next recovery delivery slot (1..max).
 * Shared across all payment recovery reasons for one subscriptionPaymentId.
 */
export async function reservePaymentRecoveryAttempt(
  subscriptionPaymentId: string,
  userId: string,
  maxAttempts: number = PAYMENT_RECOVERY_MAX_ATTEMPTS
): Promise<{ reserved: false } | { reserved: true; attempt: number }> {
  const id = subscriptionPaymentId?.trim();
  const uid = userId?.trim();
  if (!id || !uid) return { reserved: false };

  try {
    const result = await query<{ attempt: number }>(
      `UPDATE subscription_payments
       SET raw_last_event = jsonb_set(
             COALESCE(raw_last_event, '{}'::jsonb),
             '{renewalRecoveryAttempt}',
             to_jsonb(COALESCE((raw_last_event->>'renewalRecoveryAttempt')::int, 0) + 1)
           ),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1::uuid
         AND user_id = $2::uuid
         AND kind = 'renewal'
         AND COALESCE((raw_last_event->>'renewalRecoveryAttempt')::int, 0) < $3
       RETURNING (raw_last_event->>'renewalRecoveryAttempt')::int AS attempt`,
      [id, uid, maxAttempts]
    );
    const attempt = result.rows[0]?.attempt;
    if (attempt == null || !Number.isFinite(attempt)) return { reserved: false };
    return { reserved: true, attempt };
  } catch (error) {
    if (isMissingRelationError(error)) return { reserved: false };
    throw error;
  }
}

export type ReleasePaymentRecoveryAttemptResult = 'released' | 'stale';

/**
 * CAS rollback: decrements counter only while DB still holds exactly `attempt`.
 * Safe when a newer reservation superseded this one (returns stale, no change).
 */
export async function releasePaymentRecoveryAttempt(
  subscriptionPaymentId: string,
  userId: string,
  attempt: number
): Promise<ReleasePaymentRecoveryAttemptResult> {
  const id = subscriptionPaymentId?.trim();
  const uid = userId?.trim();
  if (!id || !uid || !Number.isInteger(attempt) || attempt < 1) return 'stale';

  try {
    const next = attempt - 1;
    const result = await query<{ id: string }>(
      `UPDATE subscription_payments
       SET raw_last_event = jsonb_set(
             COALESCE(raw_last_event, '{}'::jsonb),
             '{renewalRecoveryAttempt}',
             to_jsonb($4::int)
           ),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1::uuid
         AND user_id = $2::uuid
         AND kind = 'renewal'
         AND COALESCE((raw_last_event->>'renewalRecoveryAttempt')::int, 0) = $3
       RETURNING id`,
      [id, uid, attempt, next]
    );
    return result.rows[0]?.id ? 'released' : 'stale';
  } catch (error) {
    if (isMissingRelationError(error)) return 'stale';
    throw error;
  }
}
