/**
 * Unit tests for multi-tier subscription billing (PLAN_CATALOG, fulfillment).
 */

import { describe, expect, test, jest, beforeEach, afterEach } from '@jest/globals';
import type { QueryResult } from 'pg';

jest.mock('../db', () => ({
  query: jest.fn(),
  withTransaction: jest.fn(),
  isMissingRelationError: jest.fn(() => false),
}));

import { query, withTransaction } from '../db';
import { buildBillingSnapshot } from '../subscription-billing-snapshot';
import {
  PLAN_CATALOG,
  computeSupportExpiresAt,
  DEFAULT_SUBSCRIPTION_PLAN,
  fulfillSubscriptionPayment,
  formatPlanAmountValue,
  getPlanAmountRub,
  getPlanPriceCurrencyCode,
  getPlanSlotsLimit,
  normalizeSubscriptionPlanSlug,
  SUPPORT_PERIOD_MS,
  validatePremiumSubscriptionPayment,
  validateRebindSubscriptionPayment,
} from '../subscription-billing';

const SUBSCRIPTION_CURRENCY = getPlanPriceCurrencyCode();
const EXPLORER_AMOUNT = formatPlanAmountValue('explorer');
const COLLECTOR_AMOUNT = formatPlanAmountValue('collector');
const MISMATCH_AMOUNT = '99.00';

const mockedQuery = query as jest.MockedFunction<typeof query>;
const mockedTx = withTransaction as jest.MockedFunction<typeof withTransaction>;

const USER_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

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

function subscriptionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sub-1',
    user_id: USER_ID,
    status: 'active',
    plan: 'explorer',
    slots_limit: 1,
    provider: 'yookassa',
    provider_subscription_id: 'pay-1',
    started_at: new Date('2026-06-20T10:00:00.000Z'),
    expires_at: new Date('2026-06-20T11:00:00.000Z'),
    created_at: new Date('2026-06-20T10:00:00.000Z'),
    updated_at: new Date('2026-06-20T10:00:00.000Z'),
    ...overrides,
  };
}

describe('PLAN_CATALOG', () => {
  test('defines explorer, collector, archivist with catalog slot limits', () => {
    expect(getPlanSlotsLimit('explorer')).toBe(PLAN_CATALOG.explorer.slotsLimit);
    expect(getPlanSlotsLimit('collector')).toBe(PLAN_CATALOG.collector.slotsLimit);
    expect(getPlanSlotsLimit('archivist')).toBe(PLAN_CATALOG.archivist.slotsLimit);
  });
});

describe('support period', () => {
  const from = new Date('2026-06-20T12:00:00.000Z');
  const savedEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  test('SUPPORT_PERIOD_MS is 30 minutes during site testing', () => {
    expect(SUPPORT_PERIOD_MS).toBe(30 * 60 * 1000);
  });

  test.each([
    [
      'production runtime',
      {
        NODE_ENV: 'production',
        NETLIFY_DEV: 'false',
        CONTEXT: 'production',
      },
    ],
    ['local billing runtime', { NODE_ENV: 'development', NETLIFY_DEV: 'true', CONTEXT: 'dev' }],
  ])('computeSupportExpiresAt adds SUPPORT_PERIOD_MS on %s', (_label, env) => {
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }

    expect(computeSupportExpiresAt(from).getTime() - from.getTime()).toBe(SUPPORT_PERIOD_MS);
  });
});

describe('normalizeSubscriptionPlanSlug', () => {
  test('accepts known plan slugs', () => {
    expect(normalizeSubscriptionPlanSlug('collector')).toBe('collector');
    expect(normalizeSubscriptionPlanSlug('archivist')).toBe('archivist');
  });

  test('rejects unknown slugs', () => {
    expect(normalizeSubscriptionPlanSlug('premium')).toBeNull();
    expect(normalizeSubscriptionPlanSlug('')).toBeNull();
  });

  test('defaults to explorer when omitted at call site', () => {
    expect(DEFAULT_SUBSCRIPTION_PLAN).toBe('explorer');
  });
});

describe('getPlanAmountRub', () => {
  const originalEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
  });

  test('returns 1 RUB in non-production dev pricing', () => {
    process.env.NODE_ENV = 'test';
    expect(getPlanAmountRub('explorer')).toBe(1);
    expect(getPlanAmountRub('archivist')).toBe(1);
  });

  test('returns catalog price in production', () => {
    process.env.NODE_ENV = 'production';
    process.env.YOOKASSA_TEST_MODE = 'false';
    process.env.NETLIFY_DEV = 'false';
    expect(getPlanAmountRub('explorer')).toBe(1);
    expect(getPlanAmountRub('archivist')).toBe(1);
  });
});

describe('validatePremiumSubscriptionPayment', () => {
  const amountsEqual = (a: string, b: string) => a === b;

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
  });

  test('accepts valid explorer payment metadata', () => {
    const result = validatePremiumSubscriptionPayment({
      productType: 'premium_subscription',
      userId: USER_ID,
      plan: 'explorer',
      amountValue: EXPLORER_AMOUNT,
      currency: SUBSCRIPTION_CURRENCY,
      amountsEqual,
    });
    expect(result).toEqual({ valid: true, planSlug: 'explorer' });
  });

  test('validates amount per plan in dev pricing', () => {
    const result = validatePremiumSubscriptionPayment({
      productType: 'premium_subscription',
      userId: USER_ID,
      plan: 'collector',
      amountValue: COLLECTOR_AMOUNT,
      currency: SUBSCRIPTION_CURRENCY,
      amountsEqual,
    });
    expect(result).toEqual({ valid: true, planSlug: 'collector' });
  });

  test('rejects unknown plan', () => {
    const result = validatePremiumSubscriptionPayment({
      productType: 'premium_subscription',
      userId: USER_ID,
      plan: 'legacy',
      amountValue: EXPLORER_AMOUNT,
      currency: SUBSCRIPTION_CURRENCY,
      amountsEqual,
    });
    expect(result).toEqual({ valid: false, reason: 'plan metadata' });
  });

  test('rejects amount mismatch', () => {
    const result = validatePremiumSubscriptionPayment({
      productType: 'premium_subscription',
      userId: USER_ID,
      plan: 'explorer',
      amountValue: MISMATCH_AMOUNT,
      currency: SUBSCRIPTION_CURRENCY,
      amountsEqual,
    });
    expect(result).toEqual({ valid: false, reason: 'amount or currency' });
  });
});

describe('validateRebindSubscriptionPayment', () => {
  const amountsEqual = (a: string, b: string) => a === b;

  test('accepts valid rebind payment metadata', () => {
    const result = validateRebindSubscriptionPayment({
      productType: 'premium_subscription',
      userId: USER_ID,
      kind: 'rebind',
      amountValue: EXPLORER_AMOUNT,
      currency: SUBSCRIPTION_CURRENCY,
      amountsEqual,
    });
    expect(result).toEqual({ valid: true });
  });

  test('rejects wrong kind', () => {
    const result = validateRebindSubscriptionPayment({
      productType: 'premium_subscription',
      userId: USER_ID,
      kind: 'initial',
      amountValue: EXPLORER_AMOUNT,
      currency: SUBSCRIPTION_CURRENCY,
      amountsEqual,
    });
    expect(result).toEqual({ valid: false, reason: 'kind metadata' });
  });
});

describe('fulfillSubscriptionPayment', () => {
  let savedEnv: NodeJS.ProcessEnv;

  beforeEach(() => {
    savedEnv = { ...process.env };
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-06-20T12:00:00.000Z'));
    mockedQuery.mockReset();
    mockedTx.mockReset();
    mockedTx.mockImplementation(async (fn) => fn({ query: mockedQuery } as never));
  });

  afterEach(() => {
    process.env = { ...savedEnv };
    jest.useRealTimers();
  });

  test('creates new subscription with catalog plan and slots', async () => {
    process.env.CONTEXT = 'production';
    process.env.NODE_ENV = 'production';
    const startedAt = new Date('2026-06-20T12:00:00.000Z');
    const expiresAt = computeSupportExpiresAt(startedAt);

    mockedQuery.mockResolvedValueOnce(fakeQueryResult([])).mockResolvedValueOnce(
      fakeQueryResult([
        subscriptionRow({
          plan: 'collector',
          slots_limit: PLAN_CATALOG.collector.slotsLimit,
          expires_at: expiresAt,
        }),
      ])
    );

    const result = await fulfillSubscriptionPayment({
      userId: USER_ID,
      planSlug: 'collector',
      providerPaymentId: 'pay-new',
    });

    expect(result.plan).toBe('collector');
    expect(result.slotsLimit).toBe(PLAN_CATALOG.collector.slotsLimit);
    expect(result.expiresAt?.getTime()).toBe(expiresAt.getTime());

    const insertCall = mockedQuery.mock.calls[1];
    expect(insertCall?.[1]).toEqual([
      USER_ID,
      'collector',
      PLAN_CATALOG.collector.slotsLimit,
      'pay-new',
      startedAt,
      expiresAt,
      'production',
    ]);
  });

  test('upgrade on active subscription updates plan, slots, and new period and deactivates archive', async () => {
    const startedAt = new Date('2026-06-20T12:00:00.000Z');
    const expiresAt = computeSupportExpiresAt(startedAt);

    mockedQuery
      .mockResolvedValueOnce(
        fakeQueryResult([subscriptionRow({ plan: 'explorer', slots_limit: 1 })])
      )
      .mockResolvedValueOnce(
        fakeQueryResult([
          subscriptionRow({
            plan: 'archivist',
            slots_limit: PLAN_CATALOG.archivist.slotsLimit,
            expires_at: expiresAt,
          }),
        ])
      )
      .mockResolvedValueOnce(fakeQueryResult([], 2));

    const result = await fulfillSubscriptionPayment({
      userId: USER_ID,
      planSlug: 'archivist',
      providerPaymentId: 'pay-upgrade',
    });

    expect(result.plan).toBe('archivist');
    expect(result.slotsLimit).toBe(PLAN_CATALOG.archivist.slotsLimit);

    const updateCall = mockedQuery.mock.calls[1];
    expect(updateCall?.[1]?.[1]).toBe('archivist');
    expect(updateCall?.[1]?.[2]).toBe(PLAN_CATALOG.archivist.slotsLimit);
    expect(updateCall?.[1]?.[6]).toEqual(expiresAt);

    const deactivateCall = mockedQuery.mock.calls[2];
    expect(String(deactivateCall?.[0])).toContain('UPDATE user_archive');
    expect(String(deactivateCall?.[0])).toContain('is_active = false');
    expect(String(deactivateCall?.[0])).toContain('locked_until = NULL');
    expect(String(deactivateCall?.[0])).not.toContain('collection_card_gifts');
    expect(deactivateCall?.[1]?.[0]).toBe(USER_ID);
    expect(mockedTx).toHaveBeenCalledTimes(1);
  });

  test('plan change still updates and deactivates archive when provider payment id is unchanged', async () => {
    const expiresAt = computeSupportExpiresAt(new Date('2026-06-20T12:00:00.000Z'));
    const sharedProviderId = 'pay-1';

    mockedQuery
      .mockResolvedValueOnce(
        fakeQueryResult([
          subscriptionRow({
            plan: 'archivist',
            slots_limit: PLAN_CATALOG.archivist.slotsLimit,
            provider_subscription_id: sharedProviderId,
          }),
        ])
      )
      .mockResolvedValueOnce(
        fakeQueryResult([
          subscriptionRow({
            plan: 'explorer',
            slots_limit: PLAN_CATALOG.explorer.slotsLimit,
            provider_subscription_id: sharedProviderId,
            expires_at: expiresAt,
          }),
        ])
      )
      .mockResolvedValueOnce(fakeQueryResult([], 2));

    const result = await fulfillSubscriptionPayment({
      userId: USER_ID,
      planSlug: 'explorer',
      providerPaymentId: sharedProviderId,
    });

    expect(result.plan).toBe('explorer');
    expect(mockedTx).toHaveBeenCalledTimes(1);
    const updateSql = String(mockedQuery.mock.calls[1]?.[0]);
    expect(updateSql).toContain('plan IS DISTINCT FROM');
    const deactivateCall = mockedQuery.mock.calls[2];
    expect(String(deactivateCall?.[0])).toContain('is_active = false');
  });

  test('downgrade deactivates all archive artists on plan change', async () => {
    const expiresAt = computeSupportExpiresAt(new Date('2026-06-20T12:00:00.000Z'));

    mockedQuery
      .mockResolvedValueOnce(
        fakeQueryResult([
          subscriptionRow({
            plan: 'archivist',
            slots_limit: PLAN_CATALOG.archivist.slotsLimit,
          }),
        ])
      )
      .mockResolvedValueOnce(
        fakeQueryResult([
          subscriptionRow({
            plan: 'explorer',
            slots_limit: PLAN_CATALOG.explorer.slotsLimit,
            expires_at: expiresAt,
          }),
        ])
      )
      .mockResolvedValueOnce(fakeQueryResult([], 3));

    const result = await fulfillSubscriptionPayment({
      userId: USER_ID,
      planSlug: 'explorer',
      providerPaymentId: 'pay-downgrade',
    });

    expect(result.plan).toBe('explorer');
    expect(result.slotsLimit).toBe(PLAN_CATALOG.explorer.slotsLimit);

    const deactivateCall = mockedQuery.mock.calls[2];
    expect(String(deactivateCall?.[0])).toContain('is_active = false');
    expect(deactivateCall?.[1]?.[0]).toBe(USER_ID);
  });

  test('same-plan renewal does not deactivate archive artists', async () => {
    const expiresAt = computeSupportExpiresAt(new Date('2026-06-20T12:00:00.000Z'));

    mockedQuery
      .mockResolvedValueOnce(
        fakeQueryResult([
          subscriptionRow({
            status: 'active',
            plan: 'explorer',
            slots_limit: 1,
          }),
        ])
      )
      .mockResolvedValueOnce(
        fakeQueryResult([
          subscriptionRow({
            status: 'active',
            plan: 'explorer',
            slots_limit: 1,
            expires_at: expiresAt,
          }),
        ])
      );

    await fulfillSubscriptionPayment({
      userId: USER_ID,
      planSlug: 'explorer',
      providerPaymentId: 'pay-renew-same-plan',
    });

    expect(mockedQuery.mock.calls.length).toBe(2);
  });

  test('renew on expired subscription resets started_at', async () => {
    const startedAt = new Date('2026-06-20T12:00:00.000Z');
    const expiresAt = computeSupportExpiresAt(startedAt);

    mockedQuery
      .mockResolvedValueOnce(
        fakeQueryResult([
          subscriptionRow({
            status: 'expired',
            plan: 'explorer',
            slots_limit: 1,
          }),
        ])
      )
      .mockResolvedValueOnce(
        fakeQueryResult([
          subscriptionRow({
            status: 'active',
            plan: 'explorer',
            slots_limit: 1,
            started_at: startedAt,
            expires_at: expiresAt,
          }),
        ])
      );

    await fulfillSubscriptionPayment({
      userId: USER_ID,
      planSlug: 'explorer',
      providerPaymentId: 'pay-renew',
    });

    const updateCall = mockedQuery.mock.calls[1];
    expect(updateCall?.[1]?.[4]).toBe(true);
    expect(updateCall?.[1]?.[5]).toEqual(startedAt);
  });

  test('resubscribe on expired clears stale autorenew and dunning fields', async () => {
    const expiresAt = computeSupportExpiresAt(new Date('2026-06-20T12:00:00.000Z'));

    mockedQuery
      .mockResolvedValueOnce(
        fakeQueryResult([
          subscriptionRow({
            status: 'expired',
            plan: 'explorer',
            slots_limit: PLAN_CATALOG.explorer.slotsLimit,
          }),
        ])
      )
      .mockResolvedValueOnce(
        fakeQueryResult([
          subscriptionRow({
            status: 'active',
            plan: 'explorer',
            slots_limit: PLAN_CATALOG.explorer.slotsLimit,
            expires_at: expiresAt,
          }),
        ])
      );

    await fulfillSubscriptionPayment({
      userId: USER_ID,
      planSlug: 'explorer',
      providerPaymentId: 'pay-resubscribe',
    });

    const updateSql = String(mockedQuery.mock.calls[1]?.[0]);
    expect(updateSql).toContain('scheduled_plan = CASE WHEN $5 THEN NULL');
    expect(updateSql).toContain('renewal_attempt_count = CASE WHEN $5 THEN 0');
    expect(updateSql).toContain('first_failed_at = CASE WHEN $5 THEN NULL');
    expect(updateSql).toContain('WHEN $5 THEN NULL::timestamptz');
    expect(updateSql).toContain('ELSE $7::timestamptz');
    expect(mockedQuery.mock.calls[1]?.[1]?.[4]).toBe(true);
  });

  test.each([
    ['dev', 'production runtime', false],
    ['production', 'production runtime', false],
    ['dev', 'local billing runtime', true],
    ['production', 'local billing runtime', true],
  ])(
    'resubscribe of an expired %s-origin row on %s uses SUPPORT_PERIOD_MS',
    async (rowOrigin, _runtime, localRuntime) => {
      if (localRuntime) {
        process.env.NETLIFY_DEV = 'true';
        process.env.NODE_ENV = 'development';
        process.env.CONTEXT = 'dev';
      } else {
        process.env.NODE_ENV = 'production';
        process.env.NETLIFY_DEV = 'false';
        process.env.CONTEXT = 'production';
      }

      const startedAt = new Date('2026-06-20T12:00:00.000Z');
      const expiresAt = new Date(startedAt.getTime() + SUPPORT_PERIOD_MS);
      mockedQuery
        .mockResolvedValueOnce(
          fakeQueryResult([
            subscriptionRow({
              status: 'expired',
              plan: 'archivist',
              slots_limit: PLAN_CATALOG.archivist.slotsLimit,
              billing_origin: rowOrigin,
            }),
          ])
        )
        .mockResolvedValueOnce(
          fakeQueryResult([
            subscriptionRow({
              status: 'active',
              plan: 'archivist',
              slots_limit: PLAN_CATALOG.archivist.slotsLimit,
              billing_origin: localRuntime ? 'dev' : 'production',
              expires_at: expiresAt,
            }),
          ])
        );

      await fulfillSubscriptionPayment({
        userId: USER_ID,
        planSlug: 'archivist',
        providerPaymentId: 'pay-resubscribe',
      });

      const params = mockedQuery.mock.calls[1]?.[1];
      expect(params?.[6]).toEqual(expiresAt);
      expect(params?.[7]).toBe(localRuntime ? 'dev' : 'production');
    }
  );

  test('active renewal does not clear autorenew fields in UPDATE', async () => {
    const expiresAt = computeSupportExpiresAt(new Date('2026-06-20T12:00:00.000Z'));

    mockedQuery
      .mockResolvedValueOnce(
        fakeQueryResult([
          subscriptionRow({
            status: 'active',
            plan: 'explorer',
            slots_limit: PLAN_CATALOG.explorer.slotsLimit,
          }),
        ])
      )
      .mockResolvedValueOnce(
        fakeQueryResult([
          subscriptionRow({
            status: 'active',
            plan: 'explorer',
            slots_limit: PLAN_CATALOG.explorer.slotsLimit,
            expires_at: expiresAt,
          }),
        ])
      );

    await fulfillSubscriptionPayment({
      userId: USER_ID,
      planSlug: 'explorer',
      providerPaymentId: 'pay-renew-active',
    });

    expect(mockedQuery.mock.calls[1]?.[1]?.[4]).toBe(false);
    const updateSql = String(mockedQuery.mock.calls[1]?.[0]);
    expect(updateSql).toContain('WHEN $5 THEN NULL::timestamptz');
    expect(updateSql).toContain('ELSE $7::timestamptz');
    expect(mockedQuery.mock.calls[1]?.[1]?.[6]).toEqual(expiresAt);
  });

  test('active initial checkout sets next_charge_at to new expires_at instead of preserving stale value', async () => {
    const startedAt = new Date('2026-06-20T12:00:00.000Z');
    const expiresAt = computeSupportExpiresAt(startedAt);
    const staleNextCharge = new Date('2026-06-01T00:00:00.000Z');

    mockedQuery
      .mockResolvedValueOnce(
        fakeQueryResult([
          subscriptionRow({
            status: 'active',
            plan: 'explorer',
            slots_limit: PLAN_CATALOG.explorer.slotsLimit,
            next_charge_at: staleNextCharge,
          }),
        ])
      )
      .mockResolvedValueOnce(
        fakeQueryResult([
          subscriptionRow({
            status: 'active',
            plan: 'explorer',
            slots_limit: PLAN_CATALOG.explorer.slotsLimit,
            expires_at: expiresAt,
            next_charge_at: expiresAt,
          }),
        ])
      );

    await fulfillSubscriptionPayment({
      userId: USER_ID,
      planSlug: 'explorer',
      providerPaymentId: 'pay-active-extend',
    });

    expect(mockedQuery.mock.calls[1]?.[1]?.[4]).toBe(false);
    expect(mockedQuery.mock.calls[1]?.[1]?.[6]).toEqual(expiresAt);
    const updateSql = String(mockedQuery.mock.calls[1]?.[0]);
    expect(updateSql).toContain('WHEN $5 THEN NULL::timestamptz');
    expect(updateSql).toContain('ELSE $7::timestamptz');
  });
});
