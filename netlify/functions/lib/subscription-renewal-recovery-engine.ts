/**
 * Recovery cycle (R7): reconcile payments + QStash schedules without mass charge attempts.
 */

import { reconcileOrphanPendingRenewalsBeforeChargeSelection } from './subscription-renewal-engine';
import { reconcileUnresolvedRenewalAttempts } from './subscription-renewal-reconcile';
import {
  reconcileSubscriptionRenewalSchedules,
  type RenewalScheduleReconcileResult,
} from './subscription-renewal-schedule-reconcile';
import type { RenewalReconcileCycleResult } from './subscription-renewal-reconcile';

export type SubscriptionRenewalRecoveryResult = {
  paymentReconcile: RenewalReconcileCycleResult;
  orphanReconcileRan: boolean;
  scheduleReconcile: RenewalScheduleReconcileResult;
};

export async function runSubscriptionRenewalRecoveryCycle(
  now: Date = new Date(),
  options: { scheduleLimit?: number } = {}
): Promise<SubscriptionRenewalRecoveryResult> {
  await reconcileOrphanPendingRenewalsBeforeChargeSelection(now);
  const paymentReconcile = await reconcileUnresolvedRenewalAttempts(now);
  const scheduleReconcile = await reconcileSubscriptionRenewalSchedules(
    options.scheduleLimit ?? 50,
    now
  );

  return {
    paymentReconcile,
    orphanReconcileRan: true,
    scheduleReconcile,
  };
}
