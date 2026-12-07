import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

jest.mock('../subscription-renewal-schedule-lock', () => ({
  ScheduleLockBusyError: class ScheduleLockBusyError extends Error {},
  withSubscriptionScheduleLock: (
    _id: string,
    fn: (db: { query: (...args: unknown[]) => Promise<unknown> }) => Promise<unknown>
  ) => {
    const { query } = require('../db');
    return fn({ query });
  },
}));

jest.mock('../subscription-renewal-recovery-publish', () => ({
  maybeQueueScheduleRecovery: jest.fn(),
}));

jest.mock('../subscription-qstash-client', () => {
  const actual = jest.requireActual('../subscription-qstash-client') as {
    unknownPublishMayRepublish: (attemptedAt: Date, now: Date) => boolean;
  };
  return {
    cancelQStashMessage: jest.fn(async () => true),
    evaluateRenewalScheduleTickHealth: jest.fn(async () => 'active'),
    isRenewalScheduleMessageInactive: jest.fn(async () => false),
    publishRenewalTickMessage: jest.fn(async () => ({ messageId: 'msg-new', deduplicated: false })),
    resolveSubscriptionRenewalTickUrl: jest.fn(
      () => 'https://example.test/api/internal/subscription-renewal-tick'
    ),
    unknownPublishMayRepublish: actual.unknownPublishMayRepublish,
  };
});

jest.mock('../db', () => ({
  query: jest.fn(),
  isMissingRelationError: jest.fn(() => false),
  isMissingColumnError: jest.fn(() => false),
}));

jest.mock('../subscription-feature-flag', () => ({
  isSubscriptionAutoRenewEnabled: jest.fn(() => true),
}));

import { query } from '../db';
import { evaluateRenewalScheduleTickHealth } from '../subscription-qstash-client';
import {
  maybeQueueRenewalScheduleSync,
  reconcileNeedsSyncWhenScheduleMetadataMatches,
  resetRenewalScheduleSyncInflightForTests,
} from '../subscription-renewal-schedule';

const mockedQuery = query as jest.MockedFunction<typeof query>;
const mockedHealth = evaluateRenewalScheduleTickHealth as jest.MockedFunction<
  typeof evaluateRenewalScheduleTickHealth
>;

const SUBSCRIPTION_ID = '11111111-1111-4111-8111-111111111111';
const DUE = new Date('2026-08-07T12:05:00.000Z');

const ORIGINAL_ENV = { ...process.env };

function matchingRow(overrides: Record<string, unknown> = {}) {
  return {
    id: SUBSCRIPTION_ID,
    user_id: '22222222-2222-4222-8222-222222222222',
    status: 'active',
    payment_method_id: 'pm-1',
    next_charge_at: DUE,
    expires_at: DUE,
    renewal_schedule_message_id: 'msg-1',
    renewal_schedule_due_at: DUE,
    renewal_schedule_intent: 'charge',
    renewal_schedule_generation: 1,
    renewal_schedule_needs_sync: true,
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  resetRenewalScheduleSyncInflightForTests();
  process.env = {
    ...ORIGINAL_ENV,
    SUBSCRIPTION_QSTASH_ENABLED: 'true',
    SUBSCRIPTION_QSTASH_SCHEDULE_ENABLED: 'true',
  };
});

afterEach(() => {
  process.env = ORIGINAL_ENV;
  resetRenewalScheduleSyncInflightForTests();
});

describe('reconcileNeedsSyncWhenScheduleMetadataMatches', () => {
  test('clears needs_sync only when tick is ACTIVE', async () => {
    mockedHealth.mockResolvedValueOnce('active');
    mockedQuery.mockResolvedValue({ rows: [] });

    const outcome = await reconcileNeedsSyncWhenScheduleMetadataMatches(
      SUBSCRIPTION_ID,
      matchingRow(),
      { intent: 'charge', dueAt: DUE }
    );

    expect(outcome).toBe('cleared');
    const cleared = mockedQuery.mock.calls.some((call) =>
      String(call[0]).includes('renewal_schedule_needs_sync = false')
    );
    expect(cleared).toBe(true);
  });

  test('DELIVERED/missing does not clear needs_sync — flags instead', async () => {
    mockedHealth.mockResolvedValueOnce('inactive');
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    const outcome = await reconcileNeedsSyncWhenScheduleMetadataMatches(
      SUBSCRIPTION_ID,
      matchingRow(),
      { intent: 'charge', dueAt: DUE }
    );

    expect(outcome).toBe('flagged');
    expect(String(mockedQuery.mock.calls[0]?.[0])).toContain('renewal_schedule_needs_sync = true');
  });

  test('unknown fail closed — leaves needs_sync unchanged', async () => {
    mockedHealth.mockResolvedValueOnce('unknown');

    const outcome = await reconcileNeedsSyncWhenScheduleMetadataMatches(
      SUBSCRIPTION_ID,
      matchingRow(),
      { intent: 'charge', dueAt: DUE }
    );

    expect(outcome).toBe('left_unchanged');
    expect(mockedQuery).not.toHaveBeenCalled();
  });
});

describe('maybeQueueRenewalScheduleSync', () => {
  test('ACTIVE metadata match clears without publishing tick', async () => {
    mockedHealth.mockResolvedValueOnce('active');
    mockedQuery
      .mockResolvedValueOnce({ rows: [matchingRow()] })
      .mockResolvedValueOnce({ rows: [] });

    await maybeQueueRenewalScheduleSync(SUBSCRIPTION_ID);

    const publishCalls = mockedQuery.mock.calls.filter((call) =>
      String(call[0]).includes('renewal_schedule_message_id = $2')
    );
    expect(publishCalls).toHaveLength(0);
  });

  test('inactive tick triggers sync path but not on unknown', async () => {
    mockedHealth.mockResolvedValueOnce('unknown');
    mockedQuery.mockResolvedValueOnce({
      rows: [matchingRow({ renewal_schedule_needs_sync: true })],
    });

    await maybeQueueRenewalScheduleSync(SUBSCRIPTION_ID);

    const schedulePublish = mockedQuery.mock.calls.filter((call) =>
      String(call[0]).includes('renewal_schedule_generation = $5')
    );
    expect(schedulePublish).toHaveLength(0);
  });
});
