/**
 * Unit tests for upgrade fulfillment collection reset.
 */

import { describe, expect, test, jest, beforeEach } from '@jest/globals';
import type { QueryResult } from 'pg';

jest.mock('../db', () => ({
  query: jest.fn(),
  withTransaction: jest.fn(),
  isMissingRelationError: jest.fn(() => false),
}));

jest.mock('../archive', () => ({
  deactivateAllArchiveArtists: jest.fn(),
}));

jest.mock('../subscription-renewal-schedule', () => ({
  queueRenewalScheduleSync: jest.fn(),
}));

jest.mock('../subscriptions', () => ({
  getViewerSubscription: jest.fn(),
  mapSubscriptionRow: jest.fn((row: Record<string, unknown>) => ({
    id: row.id,
    userId: row.user_id,
    status: row.status,
    plan: row.plan,
    slotsLimit: row.slots_limit,
    provider: row.provider,
    providerSubscriptionId: row.provider_subscription_id,
    startedAt: row.started_at,
    expiresAt: row.expires_at,
    paymentMethodId: row.payment_method_id,
    nextChargeAt: row.next_charge_at,
    renewalAttemptCount: row.renewal_attempt_count,
    scheduledPlan: row.scheduled_plan,
    firstFailedAt: row.first_failed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  })),
}));

jest.mock('../subscription-billing', () => ({
  claimSubscriptionPaymentSuccess: jest.fn(),
  claimSubscriptionPaymentCanceled: jest.fn(),
  comparePlanTiers: jest.fn((target: string, current: string) => {
    const order = ['explorer', 'collector', 'archivist'];
    return Math.sign(order.indexOf(target) - order.indexOf(current));
  }),
  computeSupportExpiresAt: jest.fn(() => new Date('2026-09-10T00:00:00.000Z')),
  getPlanSlotsLimit: jest.fn((plan: string) => (plan === 'collector' ? 2 : 3)),
  isSubscriptionFulfilledForProviderPayment: jest.fn(),
  normalizeSubscriptionPlanSlug: jest.fn((plan: string | null | undefined) => {
    if (!plan?.trim()) return null;
    if (['explorer', 'collector', 'archivist'].includes(plan.trim())) return plan.trim();
    return null;
  }),
  updateSubscriptionPaymentStatus: jest.fn(),
  validatePremiumSubscriptionPayment: jest.fn(),
}));

jest.mock('../subscription-feature-flag', () => ({
  isSubscriptionAutoRenewEnabled: jest.fn(() => true),
}));

import { query, withTransaction } from '../db';
import { deactivateAllArchiveArtists } from '../archive';
import { isSubscriptionFulfilledForProviderPayment } from '../subscription-billing';
import { getViewerSubscription } from '../subscriptions';
import { fulfillUpgradeSubscriptionPayment } from '../subscription-upgrade-fulfillment';

const mockedQuery = query as jest.MockedFunction<typeof query>;
const mockedTx = withTransaction as jest.MockedFunction<typeof withTransaction>;
const mockedGetSub = getViewerSubscription as jest.MockedFunction<typeof getViewerSubscription>;
const mockedDeactivateAll = deactivateAllArchiveArtists as jest.MockedFunction<
  typeof deactivateAllArchiveArtists
>;
const mockedIsFulfilled = isSubscriptionFulfilledForProviderPayment as jest.MockedFunction<
  typeof isSubscriptionFulfilledForProviderPayment
>;

const USER_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const SUB_ID = 'sub-11111111-2222-4333-8444-555555555555';
const PAYMENT_ID = 'pay-upgrade-1';

function fakeQueryResult(
  rows: Record<string, unknown>[] = [],
  rowCount = rows.length
): QueryResult<any> {
  return { rows, rowCount, command: '', oid: 0, fields: [] };
}

function activeSub(overrides: Record<string, unknown> = {}) {
  return {
    id: SUB_ID,
    userId: USER_ID,
    status: 'active' as const,
    plan: 'explorer',
    slotsLimit: 1,
    provider: 'yookassa',
    providerSubscriptionId: 'pay-old',
    startedAt: new Date('2026-07-01T00:00:00.000Z'),
    expiresAt: new Date('2026-08-05T00:00:00.000Z'),
    paymentMethodId: 'pm-1',
    nextChargeAt: new Date('2026-08-05T00:00:00.000Z'),
    renewalAttemptCount: 0,
    scheduledPlan: null,
    firstFailedAt: null,
    createdAt: new Date('2026-07-01T00:00:00.000Z'),
    updatedAt: new Date('2026-07-01T00:00:00.000Z'),
    ...overrides,
  };
}

function subscriptionRowFrom(sub: ReturnType<typeof activeSub>) {
  return {
    id: sub.id,
    user_id: sub.userId,
    status: sub.status,
    plan: sub.plan,
    slots_limit: sub.slotsLimit,
    provider: sub.provider,
    provider_subscription_id: sub.providerSubscriptionId,
    started_at: sub.startedAt,
    expires_at: sub.expiresAt,
    payment_method_id: sub.paymentMethodId,
    next_charge_at: sub.nextChargeAt,
    renewal_attempt_count: sub.renewalAttemptCount,
    scheduled_plan: sub.scheduledPlan,
    first_failed_at: sub.firstFailedAt,
    created_at: sub.createdAt,
    updated_at: sub.updatedAt,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockedTx.mockImplementation(async (fn) => fn({ query: mockedQuery } as never));
  mockedDeactivateAll.mockResolvedValue(2);
  mockedQuery.mockResolvedValue(fakeQueryResult([]));
});

describe('fulfillUpgradeSubscriptionPayment', () => {
  test('upgrade deactivates all regular collection cards in the same transaction', async () => {
    mockedIsFulfilled.mockResolvedValue(false);
    mockedGetSub.mockResolvedValue(activeSub());
    mockedQuery.mockResolvedValue(
      fakeQueryResult([
        subscriptionRowFrom(
          activeSub({
            plan: 'collector',
            slotsLimit: 2,
            providerSubscriptionId: PAYMENT_ID,
          })
        ),
      ])
    );

    const result = await fulfillUpgradeSubscriptionPayment({
      userId: USER_ID,
      planSlug: 'collector',
      providerPaymentId: PAYMENT_ID,
    });

    expect(result.fulfilled).toBe(true);
    expect(mockedTx).toHaveBeenCalledTimes(1);
    expect(mockedDeactivateAll).toHaveBeenCalledWith(USER_ID, expect.anything());
  });

  test('already fulfilled upgrade does not deactivate cards again', async () => {
    mockedIsFulfilled.mockResolvedValue(true);
    mockedGetSub.mockResolvedValue(
      activeSub({
        plan: 'collector',
        slotsLimit: 2,
        providerSubscriptionId: PAYMENT_ID,
      })
    );

    const result = await fulfillUpgradeSubscriptionPayment({
      userId: USER_ID,
      planSlug: 'collector',
      providerPaymentId: PAYMENT_ID,
    });

    expect(result.alreadyFulfilled).toBe(true);
    expect(mockedDeactivateAll).not.toHaveBeenCalled();
    expect(mockedTx).not.toHaveBeenCalled();
  });
});
