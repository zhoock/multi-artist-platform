/**
 * Unit tests for subscription renewal fulfillment (PR-7).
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
  deactivateExcessArchiveArtists: jest.fn(),
  extendActiveArchiveLockedUntil: jest.fn(),
}));

jest.mock('../subscription-renewal-schedule', () => ({
  awaitRenewalScheduleSync: jest.fn(async () => ({ status: 'scheduled' })),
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
  computeSupportExpiresAt: jest.fn(() => new Date('2026-09-10T00:00:00.000Z')),
  getPlanSlotsLimit: jest.fn((plan: string) => (plan === 'explorer' ? 1 : 2)),
  isSubscriptionFulfilledForProviderPayment: jest.fn(),
  normalizeSubscriptionPlanSlug: jest.fn((plan: string | null | undefined) => {
    if (!plan?.trim()) return null;
    if (['explorer', 'collector', 'archivist'].includes(plan.trim())) return plan.trim();
    return null;
  }),
  updateSubscriptionPaymentStatus: jest.fn(),
  validatePremiumSubscriptionPayment: jest.fn(() => ({ valid: true, planSlug: 'explorer' })),
}));

jest.mock('../subscription-feature-flag', () => ({
  isSubscriptionAutoRenewEnabled: jest.fn(() => true),
}));

import { query, withTransaction } from '../db';
import { awaitRenewalScheduleSync } from '../subscription-renewal-schedule';
import {
  deactivateAllArchiveArtists,
  deactivateExcessArchiveArtists,
  extendActiveArchiveLockedUntil,
} from '../archive';
import {
  claimSubscriptionPaymentCanceled,
  claimSubscriptionPaymentSuccess,
  isSubscriptionFulfilledForProviderPayment,
  updateSubscriptionPaymentStatus,
} from '../subscription-billing';
import { getViewerSubscription } from '../subscriptions';
import {
  applySubscriptionPeriodEnded,
  applyRenewalArchiveSideEffects,
  fulfillRenewalSubscriptionPayment,
  handleRenewalPaymentFailure,
  isRenewalSubscriptionPaymentKind,
  processRenewalSubscriptionProviderPayment,
} from '../subscription-renewal-fulfillment';

const mockedQuery = query as jest.MockedFunction<typeof query>;
const mockedTx = withTransaction as jest.MockedFunction<typeof withTransaction>;
const mockedGetSub = getViewerSubscription as jest.MockedFunction<typeof getViewerSubscription>;
const mockedDeactivateAll = deactivateAllArchiveArtists as jest.MockedFunction<
  typeof deactivateAllArchiveArtists
>;
const mockedDeactivateExcess = deactivateExcessArchiveArtists as jest.MockedFunction<
  typeof deactivateExcessArchiveArtists
>;
const mockedExtendLock = extendActiveArchiveLockedUntil as jest.MockedFunction<
  typeof extendActiveArchiveLockedUntil
>;
const mockedIsFulfilled = isSubscriptionFulfilledForProviderPayment as jest.MockedFunction<
  typeof isSubscriptionFulfilledForProviderPayment
>;
const mockedClaimSuccess = claimSubscriptionPaymentSuccess as jest.MockedFunction<
  typeof claimSubscriptionPaymentSuccess
>;
const mockedClaimCanceled = claimSubscriptionPaymentCanceled as jest.MockedFunction<
  typeof claimSubscriptionPaymentCanceled
>;
const mockedUpdatePaymentStatus = updateSubscriptionPaymentStatus as jest.MockedFunction<
  typeof updateSubscriptionPaymentStatus
>;

const USER_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const SUB_ID = 'sub-11111111-2222-4333-8444-555555555555';
const PAYMENT_ID = 'pay-renewal-1';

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
    plan: 'collector',
    slotsLimit: 2,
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
  mockedDeactivateExcess.mockResolvedValue(1);
  mockedExtendLock.mockResolvedValue(1);
});

describe('isRenewalSubscriptionPaymentKind', () => {
  test('recognizes renewal kind', () => {
    expect(isRenewalSubscriptionPaymentKind('renewal')).toBe(true);
    expect(isRenewalSubscriptionPaymentKind('initial')).toBe(false);
  });
});

describe('fulfillRenewalSubscriptionPayment', () => {
  test('applies scheduled_plan, deactivates all regular cards, clears scheduled_plan', async () => {
    mockedIsFulfilled.mockResolvedValue(false);
    mockedGetSub.mockResolvedValue(
      activeSub({ scheduledPlan: 'explorer', plan: 'collector', slotsLimit: 2 })
    );
    mockedQuery.mockResolvedValue(
      fakeQueryResult([
        subscriptionRowFrom(
          activeSub({
            plan: 'explorer',
            slotsLimit: 1,
            scheduledPlan: null,
            providerSubscriptionId: PAYMENT_ID,
          })
        ),
      ])
    );

    const result = await fulfillRenewalSubscriptionPayment({
      userId: USER_ID,
      planSlug: 'explorer',
      providerPaymentId: PAYMENT_ID,
    });

    expect(result.fulfilled).toBe(true);
    expect(mockedDeactivateAll).toHaveBeenCalledWith(USER_ID, expect.anything());
    expect(mockedDeactivateExcess).not.toHaveBeenCalled();
    expect(mockedExtendLock).not.toHaveBeenCalled();
    expect(String(mockedQuery.mock.calls[0]?.[0])).toContain('scheduled_plan = NULL');
    expect(mockedTx).toHaveBeenCalledTimes(1);
  });

  test('honors in-flight renewal after unlink: cancel_at_period_end extends period without restoring PM', async () => {
    const expectedExpires = new Date('2026-09-10T00:00:00.000Z');
    mockedIsFulfilled.mockResolvedValue(false);
    mockedGetSub.mockResolvedValue(
      activeSub({
        status: 'cancel_at_period_end',
        paymentMethodId: null,
        nextChargeAt: null,
        scheduledPlan: 'explorer',
        plan: 'collector',
        slotsLimit: 2,
      })
    );
    mockedQuery.mockResolvedValue(
      fakeQueryResult([
        subscriptionRowFrom(
          activeSub({
            status: 'cancel_at_period_end',
            plan: 'explorer',
            slotsLimit: 1,
            paymentMethodId: null,
            nextChargeAt: null,
            scheduledPlan: null,
            providerSubscriptionId: PAYMENT_ID,
            expiresAt: expectedExpires,
          })
        ),
      ])
    );

    const result = await fulfillRenewalSubscriptionPayment({
      userId: USER_ID,
      planSlug: 'explorer',
      providerPaymentId: PAYMENT_ID,
    });

    expect(result.fulfilled).toBe(true);
    const updateSql = String(mockedQuery.mock.calls[0]?.[0]);
    expect(updateSql).not.toMatch(/\bstatus\s*=/);
    expect(updateSql).toContain('next_charge_at = NULL');
    const updateParams = mockedQuery.mock.calls[0]?.[1] as unknown[];
    expect(updateParams[4]).toEqual(expectedExpires);
    expect(mockedDeactivateAll).toHaveBeenCalledWith(USER_ID, expect.anything());
    expect(mockedDeactivateExcess).not.toHaveBeenCalled();
  });

  test('sets next_charge_at equal to expires_at when payment method exists', async () => {
    const expectedExpires = new Date('2026-09-10T00:00:00.000Z');
    mockedIsFulfilled.mockResolvedValue(false);
    mockedGetSub.mockResolvedValue(activeSub({ paymentMethodId: 'pm-1' }));
    mockedQuery.mockResolvedValue(
      fakeQueryResult([
        subscriptionRowFrom(
          activeSub({
            providerSubscriptionId: PAYMENT_ID,
            expiresAt: expectedExpires,
            nextChargeAt: expectedExpires,
          })
        ),
      ])
    );

    await fulfillRenewalSubscriptionPayment({
      userId: USER_ID,
      planSlug: 'collector',
      providerPaymentId: PAYMENT_ID,
    });

    const updateParams = mockedQuery.mock.calls[0]?.[1] as unknown[];
    expect(updateParams[5]).toEqual(expectedExpires);
    expect(updateParams[6]).toEqual(expectedExpires);
    expect(awaitRenewalScheduleSync).toHaveBeenCalledWith(SUB_ID);
    expect(mockedDeactivateAll).not.toHaveBeenCalled();
    expect(mockedDeactivateExcess).not.toHaveBeenCalled();
    expect(mockedTx).not.toHaveBeenCalled();
  });

  test('skips subscription update and collection reset when already fulfilled', async () => {
    mockedIsFulfilled.mockResolvedValue(true);
    mockedGetSub.mockResolvedValue(
      activeSub({
        plan: 'explorer',
        slotsLimit: 1,
        expiresAt: new Date('2026-09-10T00:00:00.000Z'),
      })
    );

    const result = await fulfillRenewalSubscriptionPayment({
      userId: USER_ID,
      planSlug: 'explorer',
      providerPaymentId: PAYMENT_ID,
    });

    expect(result.alreadyFulfilled).toBe(true);
    expect(mockedQuery).not.toHaveBeenCalled();
    expect(mockedDeactivateAll).not.toHaveBeenCalled();
    expect(mockedDeactivateExcess).not.toHaveBeenCalled();
    expect(mockedExtendLock).not.toHaveBeenCalled();
  });
});

describe('applyRenewalArchiveSideEffects', () => {
  test('same-plan renewal leaves collection cards and locked_until snapshots unchanged', async () => {
    const expiresAt = new Date('2026-09-10T00:00:00.000Z');
    await applyRenewalArchiveSideEffects({ userId: USER_ID, slotsLimit: 2, expiresAt });
    expect(mockedDeactivateAll).not.toHaveBeenCalled();
    expect(mockedDeactivateExcess).not.toHaveBeenCalled();
    expect(mockedExtendLock).not.toHaveBeenCalled();
  });

  test('plan change deactivates all regular cards', async () => {
    const expiresAt = new Date('2026-09-10T00:00:00.000Z');
    await applyRenewalArchiveSideEffects({
      userId: USER_ID,
      slotsLimit: 1,
      expiresAt,
      planChanged: true,
    });
    expect(mockedDeactivateAll).toHaveBeenCalledWith(USER_ID, undefined);
    expect(mockedDeactivateExcess).not.toHaveBeenCalled();
  });
});

describe('handleRenewalPaymentFailure', () => {
  test('first failure: active → past_due, schedules retry', async () => {
    mockedGetSub.mockResolvedValue(activeSub());
    mockedQuery.mockResolvedValue(
      fakeQueryResult([
        subscriptionRowFrom(
          activeSub({
            status: 'past_due',
            renewalAttemptCount: 1,
            firstFailedAt: new Date('2026-08-05T00:00:00.000Z'),
          })
        ),
      ])
    );

    const result = await handleRenewalPaymentFailure({
      userId: USER_ID,
      providerPaymentId: PAYMENT_ID,
    });

    expect(result.handled).toBe(true);
    expect(String(mockedQuery.mock.calls[0]?.[0])).toContain('renewal_attempt_count');
    expect(String(mockedQuery.mock.calls[0]?.[0])).not.toContain('scheduled_plan = NULL');
  });

  test('fourth failure: DUNNING_EXHAUSTED clears scheduled_plan', async () => {
    mockedGetSub.mockResolvedValue(
      activeSub({
        status: 'past_due',
        renewalAttemptCount: 3,
        scheduledPlan: 'explorer',
        firstFailedAt: new Date('2026-08-01T00:00:00.000Z'),
      })
    );
    mockedQuery.mockResolvedValue(
      fakeQueryResult([
        subscriptionRowFrom(
          activeSub({
            status: 'expired',
            renewalAttemptCount: 4,
            scheduledPlan: null,
          })
        ),
      ])
    );

    await handleRenewalPaymentFailure({ userId: USER_ID, providerPaymentId: PAYMENT_ID });

    expect(String(mockedQuery.mock.calls[0]?.[0])).toContain('scheduled_plan = NULL');
    expect(String(mockedQuery.mock.calls[0]?.[0])).toContain('next_charge_at = NULL');
  });
});

describe('applySubscriptionPeriodEnded', () => {
  test('cancel_at_period_end → expired, clears scheduled_plan', async () => {
    mockedGetSub.mockResolvedValue(
      activeSub({ status: 'cancel_at_period_end', scheduledPlan: 'explorer' })
    );
    mockedQuery.mockResolvedValue(
      fakeQueryResult([
        subscriptionRowFrom(
          activeSub({ status: 'expired', scheduledPlan: null, nextChargeAt: null })
        ),
      ])
    );

    const result = await applySubscriptionPeriodEnded(SUB_ID, USER_ID);

    expect(result?.status).toBe('expired');
    expect(String(mockedQuery.mock.calls[0]?.[0])).toContain('scheduled_plan = NULL');
  });
});

function renewalPayment(status: 'succeeded' | 'pending' | 'canceled') {
  return {
    id: PAYMENT_ID,
    status,
    amount: { value: '1.00', currency: 'RUB' },
    metadata: {
      productType: 'premium_subscription',
      userId: USER_ID,
      plan: 'explorer',
      kind: 'renewal',
    },
    paymentMethod: null,
  };
}

describe('processRenewalSubscriptionProviderPayment', () => {
  test('routes succeeded renewal through fulfillment', async () => {
    mockedClaimSuccess.mockResolvedValue('claimed');
    mockedIsFulfilled.mockResolvedValue(false);
    mockedGetSub.mockResolvedValue(activeSub({ scheduledPlan: 'explorer' }));
    mockedQuery.mockResolvedValue(
      fakeQueryResult([
        subscriptionRowFrom(activeSub({ plan: 'explorer', slotsLimit: 1, scheduledPlan: null })),
      ])
    );

    const result = await processRenewalSubscriptionProviderPayment(
      {
        id: PAYMENT_ID,
        status: 'succeeded',
        amount: { value: '1.00', currency: 'RUB' },
        metadata: {
          productType: 'premium_subscription',
          userId: USER_ID,
          plan: 'explorer',
          kind: 'renewal',
        },
        paymentMethod: null,
      },
      USER_ID
    );

    expect(result.subscriptionRenewed).toBe(true);
    expect(mockedClaimSuccess).toHaveBeenCalledWith(PAYMENT_ID, USER_ID);
  });

  test('routes canceled renewal through failure handler', async () => {
    mockedClaimCanceled.mockResolvedValue('claimed');
    mockedGetSub.mockResolvedValue(activeSub());
    mockedQuery.mockResolvedValue(
      fakeQueryResult([subscriptionRowFrom(activeSub({ status: 'past_due' }))])
    );

    await processRenewalSubscriptionProviderPayment(
      {
        id: PAYMENT_ID,
        status: 'canceled',
        amount: { value: '1.00', currency: 'RUB' },
        metadata: {
          productType: 'premium_subscription',
          userId: USER_ID,
          plan: 'collector',
          kind: 'renewal',
        },
        paymentMethod: null,
      },
      USER_ID
    );

    expect(mockedClaimCanceled).toHaveBeenCalledWith(PAYMENT_ID, USER_ID);
    expect(mockedQuery).toHaveBeenCalled();
  });

  test('routes pending renewal through status update only', async () => {
    const result = await processRenewalSubscriptionProviderPayment(
      renewalPayment('pending'),
      USER_ID
    );

    expect(result.subscriptionRenewed).toBe(false);
    expect(mockedUpdatePaymentStatus).toHaveBeenCalledWith(PAYMENT_ID, 'pending');
    expect(mockedClaimSuccess).not.toHaveBeenCalled();
    expect(mockedClaimCanceled).not.toHaveBeenCalled();
  });

  test('webhook replay after sync succeeded is idempotent', async () => {
    mockedClaimSuccess.mockResolvedValueOnce('claimed').mockResolvedValueOnce('already_succeeded');
    mockedIsFulfilled.mockResolvedValue(false);
    mockedGetSub.mockResolvedValue(activeSub({ scheduledPlan: 'explorer' }));
    mockedQuery.mockResolvedValue(
      fakeQueryResult([
        subscriptionRowFrom(activeSub({ plan: 'explorer', slotsLimit: 1, scheduledPlan: null })),
      ])
    );

    const payment = renewalPayment('succeeded');
    const first = await processRenewalSubscriptionProviderPayment(payment, USER_ID);
    mockedIsFulfilled.mockResolvedValue(true);
    const second = await processRenewalSubscriptionProviderPayment(payment, USER_ID);

    expect(first.subscriptionRenewed).toBe(true);
    expect(second.alreadyFulfilled).toBe(true);
    expect(mockedClaimSuccess).toHaveBeenCalledTimes(2);
    expect(mockedIsFulfilled).toHaveBeenCalledTimes(2);
  });

  test('webhook replay after sync pending is idempotent', async () => {
    const payment = renewalPayment('pending');

    await processRenewalSubscriptionProviderPayment(payment, USER_ID);
    await processRenewalSubscriptionProviderPayment(payment, USER_ID);

    expect(mockedUpdatePaymentStatus).toHaveBeenCalledTimes(2);
    expect(mockedUpdatePaymentStatus).toHaveBeenNthCalledWith(1, PAYMENT_ID, 'pending');
    expect(mockedUpdatePaymentStatus).toHaveBeenNthCalledWith(2, PAYMENT_ID, 'pending');
    expect(mockedClaimSuccess).not.toHaveBeenCalled();
    expect(mockedClaimCanceled).not.toHaveBeenCalled();
  });

  test('webhook replay after sync canceled does not double dunning', async () => {
    mockedClaimCanceled.mockResolvedValueOnce('claimed').mockResolvedValueOnce('already_terminal');
    mockedGetSub.mockResolvedValue(activeSub());
    mockedQuery.mockResolvedValue(
      fakeQueryResult([subscriptionRowFrom(activeSub({ status: 'past_due' }))])
    );

    const payment = renewalPayment('canceled');
    await processRenewalSubscriptionProviderPayment(payment, USER_ID);
    await processRenewalSubscriptionProviderPayment(payment, USER_ID);

    expect(mockedClaimCanceled).toHaveBeenCalledTimes(2);
    const dunningUpdates = mockedQuery.mock.calls.filter(([sql]) =>
      String(sql).includes('renewal_attempt_count')
    );
    expect(dunningUpdates).toHaveLength(1);
  });
});
