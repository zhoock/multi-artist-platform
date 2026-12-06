/**
 * When SUBSCRIPTION_QSTASH_TICK_LIVE is on, minute cron must not charge or period-end mutate.
 */

import { describe, expect, test, jest, beforeEach } from '@jest/globals';
import type { QueryResult } from 'pg';

const delegatedMock = jest.fn(() => false);

jest.mock('../subscription-qstash-flags', () => ({
  isSubscriptionRenewalDelegatedToQStash: () => delegatedMock(),
}));

jest.mock('../db', () => ({
  query: jest.fn(),
  isMissingRelationError: jest.fn(() => false),
  withTransaction: jest.fn(),
}));

jest.mock('../subscription-feature-flag', () => ({
  isSubscriptionAutoRenewEnabled: jest.fn(() => true),
}));

jest.mock('../subscription-renewal-fulfillment', () => ({
  applySubscriptionPeriodEnded: jest.fn(async () => true),
}));

jest.mock('../subscription-renewal-reconcile', () => ({
  reconcileUnresolvedRenewalAttempts: jest.fn(async () => ({
    examined: 0,
    resolved: 0,
    pending: 0,
    needsReview: 0,
    retryLater: 0,
    errors: 0,
  })),
  guardedRenewalYooKassaPost: jest.fn(),
}));

jest.mock('../subscription-billing', () => ({
  cancelOrphanPendingRenewalPayments: jest.fn(),
  cleanupPendingRenewalPaymentWithClient: jest.fn(),
  createRenewalAttemptRow: jest.fn(),
  attachProviderPaymentId: jest.fn(),
  claimRenewalFirstPostAt: jest.fn(),
  findUnresolvedRenewalAttemptForSubscription: jest.fn(async () => null),
  getPlanAmountRub: jest.fn(() => 1),
  getPlanDefinition: jest.fn(() => ({ description: 'test', slotsLimit: 1 })),
  getPlanPriceCurrencyCode: jest.fn(() => 'RUB'),
  hasUnresolvedRenewalPostStartedWithClient: jest.fn(async () => false),
  resolveRenewalChargePlanSlug: jest.fn((plan: string) => plan),
}));

import { query } from '../db';
import { applySubscriptionPeriodEnded } from '../subscription-renewal-fulfillment';
import { runRenewalCycle } from '../subscription-renewal-engine';
import { reconcileUnresolvedRenewalAttempts } from '../subscription-renewal-reconcile';

const mockedQuery = query as jest.MockedFunction<typeof query>;
const mockedPeriodEnd = applySubscriptionPeriodEnded as jest.MockedFunction<
  typeof applySubscriptionPeriodEnded
>;
const mockedReconcile = reconcileUnresolvedRenewalAttempts as jest.MockedFunction<
  typeof reconcileUnresolvedRenewalAttempts
>;

function fakeQueryResult(rows: Record<string, unknown>[] = []): QueryResult<any> {
  return { rows, rowCount: rows.length, command: '', oid: 0, fields: [] };
}

beforeEach(() => {
  jest.clearAllMocks();
  delegatedMock.mockReturnValue(false);
  mockedQuery.mockResolvedValue(fakeQueryResult());
});

describe('runRenewalCycle with QStash delegation', () => {
  test('default: runs period-end path', async () => {
    mockedQuery
      .mockResolvedValueOnce(fakeQueryResult([{ id: 's1', user_id: 'u1' }]))
      .mockResolvedValueOnce(fakeQueryResult([]))
      .mockResolvedValueOnce(fakeQueryResult([]))
      .mockResolvedValueOnce(fakeQueryResult([{ id: 'due-1' }]));

    await runRenewalCycle(new Date());

    expect(mockedPeriodEnd).toHaveBeenCalled();
  });

  test('delegated to QStash: reconcile only, no period-end', async () => {
    delegatedMock.mockReturnValue(true);
    mockedQuery.mockResolvedValue(fakeQueryResult([]));

    const result = await runRenewalCycle(new Date());

    expect(mockedPeriodEnd).not.toHaveBeenCalled();
    expect(mockedReconcile).toHaveBeenCalled();
    expect(result).toEqual({
      chargesAttempted: 0,
      chargesSkipped: 0,
      periodsEnded: 0,
      errors: 0,
    });
  });
});
