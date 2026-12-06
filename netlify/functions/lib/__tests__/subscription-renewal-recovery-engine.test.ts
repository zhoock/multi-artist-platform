import { describe, expect, jest, test } from '@jest/globals';

jest.mock('../subscription-renewal-engine', () => ({
  reconcileOrphanPendingRenewalsBeforeChargeSelection: jest.fn(async () => {}),
}));

jest.mock('../subscription-renewal-reconcile', () => ({
  reconcileUnresolvedRenewalAttempts: jest.fn(async () => ({
    examined: 1,
    resolved: 0,
    pending: 1,
    needsReview: 0,
    retryLater: 0,
    errors: 0,
  })),
}));

jest.mock('../subscription-renewal-schedule-reconcile', () => ({
  reconcileSubscriptionRenewalSchedules: jest.fn(async () => ({
    examined: 2,
    synced: 1,
    cleared: 0,
    unchanged: 1,
    skipped: 0,
    failed: 0,
  })),
}));

import { reconcileOrphanPendingRenewalsBeforeChargeSelection } from '../subscription-renewal-engine';
import { reconcileUnresolvedRenewalAttempts } from '../subscription-renewal-reconcile';
import { reconcileSubscriptionRenewalSchedules } from '../subscription-renewal-schedule-reconcile';
import { runSubscriptionRenewalRecoveryCycle } from '../subscription-renewal-recovery-engine';

describe('runSubscriptionRenewalRecoveryCycle', () => {
  test('runs payment reconcile and schedule repair without charge loop', async () => {
    const result = await runSubscriptionRenewalRecoveryCycle(new Date('2026-08-07T12:00:00.000Z'));

    expect(reconcileOrphanPendingRenewalsBeforeChargeSelection).toHaveBeenCalled();
    expect(reconcileUnresolvedRenewalAttempts).toHaveBeenCalled();
    expect(reconcileSubscriptionRenewalSchedules).toHaveBeenCalledWith(
      50,
      new Date('2026-08-07T12:00:00.000Z')
    );
    expect(result.paymentReconcile.examined).toBe(1);
    expect(result.scheduleReconcile.synced).toBe(1);
    expect(result.orphanReconcileRan).toBe(true);
  });
});
