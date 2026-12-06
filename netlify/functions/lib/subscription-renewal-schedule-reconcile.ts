/**
 * Backup reconciler: repair QStash schedule metadata without initiating charges (R6).
 */

import { isMissingColumnError, isMissingRelationError, query } from './db';
import { isSubscriptionAutoRenewEnabled } from './subscription-feature-flag';
import { isSubscriptionQStashScheduleEnabled } from './subscription-qstash-flags';
import {
  renewalScheduleDueAtMatches,
  RENEWAL_SCHEDULE_DUE_TOLERANCE_MS,
} from './subscription-renewal-schedule-due';
import { isRenewalScheduleMessageInactive } from './subscription-qstash-client';
import {
  loadSubscriptionScheduleRow,
  resolveRenewalScheduleTarget,
  scheduleMatchesTarget,
  syncRenewalSchedule,
} from './subscription-renewal-schedule';
import { logSubscriptionEvent, SUBSCRIPTION_LOG_EVENTS } from './subscription-observability';

export type RenewalScheduleReconcileResult = {
  examined: number;
  synced: number;
  cleared: number;
  unchanged: number;
  skipped: number;
  failed: number;
};

const DEFAULT_RECONCILE_LIMIT = 50;

interface ReconcileCandidateRow {
  id: string;
}

/**
 * Lists subscription ids that likely need schedule repair (bounded).
 */
export async function listSubscriptionIdsForScheduleReconcile(
  limit: number = DEFAULT_RECONCILE_LIMIT,
  now: Date = new Date()
): Promise<string[]> {
  if (!isSubscriptionQStashScheduleEnabled() || !isSubscriptionAutoRenewEnabled()) {
    return [];
  }

  try {
    const result = await query<ReconcileCandidateRow>(
      `SELECT s.id
       FROM subscriptions s
       WHERE (
         s.renewal_schedule_needs_sync = true
         OR (
           s.status IN ('active', 'past_due', 'cancel_at_period_end')
           AND (
             (s.status IN ('active', 'past_due') AND s.payment_method_id IS NOT NULL)
             OR s.status = 'cancel_at_period_end'
           )
           AND (
             (s.next_charge_at IS NOT NULL OR s.expires_at IS NOT NULL)
             AND (
               s.renewal_schedule_message_id IS NULL
               OR s.renewal_schedule_due_at IS NULL
               OR s.renewal_schedule_intent IS NULL
               OR (
                 s.status IN ('active', 'past_due')
                 AND s.payment_method_id IS NOT NULL
                 AND s.next_charge_at IS NOT NULL
                 AND s.renewal_schedule_due_at IS NOT NULL
                 AND ABS(EXTRACT(EPOCH FROM (s.next_charge_at - s.renewal_schedule_due_at))) > $2
               )
             )
           )
         )
       )
       ORDER BY s.renewal_schedule_needs_sync DESC, s.updated_at ASC
       LIMIT $1`,
      [limit, RENEWAL_SCHEDULE_DUE_TOLERANCE_MS / 1000]
    );
    return result.rows.map((row) => row.id);
  } catch (error) {
    if (isMissingRelationError(error) || isMissingColumnError(error)) return [];
    throw error;
  }
}

/** Verifies candidate still needs repair (target vs stored metadata). */
export function subscriptionScheduleNeedsRepair(
  row: NonNullable<Awaited<ReturnType<typeof loadSubscriptionScheduleRow>>>,
  now: Date = new Date()
): boolean {
  if (row.renewal_schedule_needs_sync) return true;

  const target = resolveRenewalScheduleTarget(row, now);
  if (!target) {
    return Boolean(
      row.renewal_schedule_message_id?.trim() ||
        row.renewal_schedule_due_at ||
        row.renewal_schedule_intent
    );
  }

  if (!row.renewal_schedule_message_id?.trim()) return true;
  if (!row.renewal_schedule_intent || row.renewal_schedule_intent !== target.intent) return true;
  if (!renewalScheduleDueAtMatches(row.renewal_schedule_due_at, target.dueAt)) return true;

  return false;
}

/**
 * Repair check including inactive QStash ticks (DELIVERED) when DB metadata still matches target.
 * Does not call QStash unless metadata already matches — avoids extra API traffic on drift cases.
 */
export async function subscriptionScheduleNeedsRepairAsync(
  row: NonNullable<Awaited<ReturnType<typeof loadSubscriptionScheduleRow>>>,
  now: Date = new Date()
): Promise<boolean> {
  if (subscriptionScheduleNeedsRepair(row, now)) return true;

  const target = resolveRenewalScheduleTarget(row, now);
  if (!target || !scheduleMatchesTarget(row, target)) return false;

  return isRenewalScheduleMessageInactive(row.renewal_schedule_message_id);
}

export async function reconcileSubscriptionRenewalSchedules(
  limit: number = DEFAULT_RECONCILE_LIMIT,
  now: Date = new Date()
): Promise<RenewalScheduleReconcileResult> {
  const result: RenewalScheduleReconcileResult = {
    examined: 0,
    synced: 0,
    cleared: 0,
    unchanged: 0,
    skipped: 0,
    failed: 0,
  };

  if (!isSubscriptionQStashScheduleEnabled()) {
    return result;
  }

  const ids = await listSubscriptionIdsForScheduleReconcile(limit, now);

  for (const subscriptionId of ids) {
    result.examined += 1;
    try {
      const row = await loadSubscriptionScheduleRow(subscriptionId);
      if (!row) {
        result.skipped += 1;
        continue;
      }
      if (!subscriptionScheduleNeedsRepair(row, now)) {
        result.unchanged += 1;
        continue;
      }

      const syncResult = await syncRenewalSchedule(subscriptionId, now);
      if (syncResult.status === 'scheduled') result.synced += 1;
      else if (syncResult.status === 'cleared') result.cleared += 1;
      else if (syncResult.status === 'unchanged') result.unchanged += 1;
      else if (syncResult.status === 'skipped') result.skipped += 1;
    } catch {
      result.failed += 1;
    }
  }

  if (result.examined > 0) {
    logSubscriptionEvent(SUBSCRIPTION_LOG_EVENTS.SCHEDULER_CYCLE, {
      source: 'qstash_schedule_reconcile',
      ...result,
    });
  }

  return result;
}
