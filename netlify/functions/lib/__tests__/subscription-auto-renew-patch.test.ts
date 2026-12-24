/**
 * Unit tests for patchSubscriptionAutoRenew (PR-5).
 */

import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import type { QueryResult } from 'pg';

jest.mock('../db', () => ({
  query: jest.fn(),
  isMissingRelationError: jest.fn(() => false),
}));

jest.mock('../subscription-feature-flag', () => ({
  isSubscriptionAutoRenewEnabled: jest.fn(() => true),
}));

jest.mock('../subscriptions', () => ({
  getViewerSubscription: jest.fn(),
  mapSubscriptionRow: jest.requireActual('../subscriptions').mapSubscriptionRow,
}));

jest.mock('../subscription-renewal-schedule', () => ({
  queueRenewalScheduleSync: jest.fn(),
}));

import { query } from '../db';
import { isSubscriptionAutoRenewEnabled } from '../subscription-feature-flag';
import { isAutoRenewPatchBillingMutationAllowed } from '../subscription-billing-origin';
import {
  patchSubscriptionAutoRenew,
  SubscriptionAutoRenewPatchError,
} from '../subscription-auto-renew-patch';
import { getViewerSubscription, type Subscription } from '../subscriptions';

const mockedQuery = query as jest.MockedFunction<typeof query>;
const mockedGetViewerSubscription = getViewerSubscription as jest.MockedFunction<
  typeof getViewerSubscription
>;
const mockedFlag = isSubscriptionAutoRenewEnabled as jest.MockedFunction<
  typeof isSubscriptionAutoRenewEnabled
>;

const USER_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const SUB_ID = 'bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const EXPIRES = new Date('2026-09-03T00:00:00.000Z');

function fakeQueryResult(
  rows: Record<string, unknown>[] = [],
  rowCount = rows.length
): QueryResult<any> {
  return {
    rows,
    rowCount,
    command: '',
    oid: 0,
    fields: [],
  };
}

function activeSubscription(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: SUB_ID,
    userId: USER_ID,
    billingOrigin: 'production',
    status: 'active',
    plan: 'explorer',
    slotsLimit: 1,
    provider: 'yookassa',
    providerSubscriptionId: 'pay-1',
    startedAt: new Date('2026-08-01T00:00:00.000Z'),
    expiresAt: EXPIRES,
    paymentMethodId: 'pm-test',
    nextChargeAt: EXPIRES,
    renewalAttemptCount: 0,
    scheduledPlan: null,
    firstFailedAt: null,
    createdAt: new Date('2026-08-01T00:00:00.000Z'),
    updatedAt: new Date('2026-08-01T00:00:00.000Z'),
    ...overrides,
  };
}

function subscriptionRowFrom(sub: Subscription) {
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
    payment_method_id: sub.paymentMethodId ?? null,
    next_charge_at: sub.nextChargeAt ?? null,
    renewal_attempt_count: sub.renewalAttemptCount ?? null,
    scheduled_plan: sub.scheduledPlan ?? null,
    first_failed_at: sub.firstFailedAt ?? null,
    created_at: sub.createdAt,
    updated_at: sub.updatedAt,
  };
}

describe('isAutoRenewPatchBillingMutationAllowed', () => {
  const originalNetlifyDev = process.env.NETLIFY_DEV;
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    if (originalNetlifyDev === undefined) delete process.env.NETLIFY_DEV;
    else process.env.NETLIFY_DEV = originalNetlifyDev;
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  });

  test('production runtime allows disable on dev-origin subscription', () => {
    delete process.env.NETLIFY_DEV;
    process.env.NODE_ENV = 'production';

    expect(isAutoRenewPatchBillingMutationAllowed({ billingOrigin: 'dev' }, false)).toBe(true);
    expect(isAutoRenewPatchBillingMutationAllowed({ billingOrigin: 'dev' }, true)).toBe(false);
  });

  test('dev runtime allows disable on production-origin subscription', () => {
    process.env.NETLIFY_DEV = 'true';
    process.env.NODE_ENV = 'development';

    expect(isAutoRenewPatchBillingMutationAllowed({ billingOrigin: 'production' }, false)).toBe(
      true
    );
    expect(isAutoRenewPatchBillingMutationAllowed({ billingOrigin: 'production' }, true)).toBe(
      false
    );
  });
});

describe('patchSubscriptionAutoRenew', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedFlag.mockReturnValue(true);
    delete process.env.NETLIFY_DEV;
    process.env.NODE_ENV = 'test';
  });

  test('disable: active → cancel_at_period_end, clears next_charge_at', async () => {
    mockedGetViewerSubscription.mockResolvedValue(activeSubscription());

    mockedQuery.mockResolvedValueOnce(
      fakeQueryResult([
        subscriptionRowFrom(
          activeSubscription({
            status: 'cancel_at_period_end',
            nextChargeAt: null,
          })
        ),
      ])
    );

    const result = await patchSubscriptionAutoRenew(USER_ID, false);

    expect(result.subscription.status).toBe('cancel_at_period_end');
    expect(result.billing.autoRenewEnabled).toBe(false);
    expect(result.billing.status).toBe('cancel_at_period_end');
    expect(mockedQuery).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE subscriptions'),
      expect.arrayContaining([SUB_ID, 'cancel_at_period_end', null, USER_ID])
    );
  });

  test('enable: cancel_at_period_end → active, restores next_charge_at', async () => {
    mockedGetViewerSubscription.mockResolvedValue(
      activeSubscription({
        status: 'cancel_at_period_end',
        nextChargeAt: null,
      })
    );

    mockedQuery.mockResolvedValueOnce(
      fakeQueryResult([
        subscriptionRowFrom(
          activeSubscription({
            status: 'active',
            nextChargeAt: EXPIRES,
          })
        ),
      ])
    );

    const result = await patchSubscriptionAutoRenew(USER_ID, true);

    expect(result.subscription.status).toBe('active');
    expect(result.billing.autoRenewEnabled).toBe(true);
    expect(mockedQuery).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE subscriptions'),
      expect.arrayContaining([SUB_ID, 'active', EXPIRES, USER_ID])
    );
  });

  test('enable without PM → 409 PAYMENT_METHOD_REQUIRED', async () => {
    mockedGetViewerSubscription.mockResolvedValue(
      activeSubscription({
        status: 'cancel_at_period_end',
        paymentMethodId: null,
        nextChargeAt: null,
      })
    );

    await expect(patchSubscriptionAutoRenew(USER_ID, true)).rejects.toMatchObject({
      code: 'PAYMENT_METHOD_REQUIRED',
      httpStatus: 409,
    });
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  test('disable from past_due → cancel_at_period_end', async () => {
    mockedGetViewerSubscription.mockResolvedValue(
      activeSubscription({
        status: 'past_due',
        renewalAttemptCount: +2,
      })
    );

    mockedQuery.mockResolvedValueOnce(
      fakeQueryResult([
        subscriptionRowFrom(
          activeSubscription({
            status: 'cancel_at_period_end',
            nextChargeAt: null,
            renewalAttemptCount: 2,
          })
        ),
      ])
    );

    const result = await patchSubscriptionAutoRenew(USER_ID, false);
    expect(result.subscription.status).toBe('cancel_at_period_end');
  });

  test('flag off → FEATURE_DISABLED', async () => {
    mockedFlag.mockReturnValue(false);

    await expect(patchSubscriptionAutoRenew(USER_ID, false)).rejects.toMatchObject({
      code: 'FEATURE_DISABLED',
      httpStatus: 503,
    });
  });

  test('no subscription → NO_SUBSCRIPTION', async () => {
    mockedGetViewerSubscription.mockResolvedValue(null);

    await expect(patchSubscriptionAutoRenew(USER_ID, true)).rejects.toBeInstanceOf(
      SubscriptionAutoRenewPatchError
    );
  });

  test('enable on dev-origin subscription in production runtime → DEV_SUBSCRIPTION_RESUME_BLOCKED', async () => {
    const originalNetlifyDev = process.env.NETLIFY_DEV;
    const originalNodeEnv = process.env.NODE_ENV;

    delete process.env.NETLIFY_DEV;
    process.env.NODE_ENV = 'production';

    mockedGetViewerSubscription.mockResolvedValue(
      activeSubscription({ billingOrigin: 'dev', status: 'cancel_at_period_end' })
    );

    try {
      await expect(patchSubscriptionAutoRenew(USER_ID, true)).rejects.toMatchObject({
        code: 'DEV_SUBSCRIPTION_RESUME_BLOCKED',
        httpStatus: 409,
      });
      expect(mockedQuery).not.toHaveBeenCalled();
    } finally {
      if (originalNetlifyDev === undefined) delete process.env.NETLIFY_DEV;
      else process.env.NETLIFY_DEV = originalNetlifyDev;
      if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalNodeEnv;
    }
  });

  test('disable on production-origin subscription in local runtime', async () => {
    const originalNetlifyDev = process.env.NETLIFY_DEV;
    const originalNodeEnv = process.env.NODE_ENV;

    process.env.NETLIFY_DEV = 'true';
    process.env.NODE_ENV = 'development';

    mockedGetViewerSubscription.mockResolvedValue(
      activeSubscription({ billingOrigin: 'production' })
    );

    mockedQuery.mockResolvedValueOnce(
      fakeQueryResult([
        subscriptionRowFrom(
          activeSubscription({
            billingOrigin: 'production',
            status: 'cancel_at_period_end',
            nextChargeAt: null,
          })
        ),
      ])
    );

    try {
      const result = await patchSubscriptionAutoRenew(USER_ID, false);
      expect(result.subscription.status).toBe('cancel_at_period_end');
      expect(result.billing.autoRenewEnabled).toBe(false);
      expect(result.billing.autoRenewResumeAllowed).toBe(false);
      expect(mockedQuery).toHaveBeenCalled();
    } finally {
      if (originalNetlifyDev === undefined) delete process.env.NETLIFY_DEV;
      else process.env.NETLIFY_DEV = originalNetlifyDev;
      if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalNodeEnv;
    }
  });

  test('enable on production-origin subscription in local runtime → BILLING_ORIGIN_MISMATCH', async () => {
    const originalNetlifyDev = process.env.NETLIFY_DEV;
    const originalNodeEnv = process.env.NODE_ENV;

    process.env.NETLIFY_DEV = 'true';
    process.env.NODE_ENV = 'development';

    mockedGetViewerSubscription.mockResolvedValue(
      activeSubscription({
        billingOrigin: 'production',
        status: 'cancel_at_period_end',
        nextChargeAt: null,
      })
    );

    try {
      await expect(patchSubscriptionAutoRenew(USER_ID, true)).rejects.toMatchObject({
        code: 'BILLING_ORIGIN_MISMATCH',
        httpStatus: 409,
      });
      expect(mockedQuery).not.toHaveBeenCalled();
    } finally {
      if (originalNetlifyDev === undefined) delete process.env.NETLIFY_DEV;
      else process.env.NETLIFY_DEV = originalNetlifyDev;
      if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalNodeEnv;
    }
  });

  test('disable on dev-origin subscription in production runtime', async () => {
    const originalNetlifyDev = process.env.NETLIFY_DEV;
    const originalNodeEnv = process.env.NODE_ENV;

    delete process.env.NETLIFY_DEV;
    process.env.NODE_ENV = 'production';

    mockedGetViewerSubscription.mockResolvedValue(activeSubscription({ billingOrigin: 'dev' }));

    mockedQuery.mockResolvedValueOnce(
      fakeQueryResult([
        subscriptionRowFrom(
          activeSubscription({
            billingOrigin: 'dev',
            status: 'cancel_at_period_end',
            nextChargeAt: null,
          })
        ),
      ])
    );

    try {
      const result = await patchSubscriptionAutoRenew(USER_ID, false);
      expect(result.subscription.status).toBe('cancel_at_period_end');
      expect(mockedQuery).toHaveBeenCalled();
    } finally {
      if (originalNetlifyDev === undefined) delete process.env.NETLIFY_DEV;
      else process.env.NETLIFY_DEV = originalNetlifyDev;
      if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalNodeEnv;
    }
  });
});
