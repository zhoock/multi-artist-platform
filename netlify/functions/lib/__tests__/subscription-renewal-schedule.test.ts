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

jest.mock('../subscription-qstash-client', () => ({
  cancelQStashMessage: jest.fn(async () => true),
  publishRenewalTickMessage: jest.fn(async () => ({ messageId: 'msg-new', deduplicated: false })),
  resolveSubscriptionRenewalTickUrl: jest.fn(
    () => 'https://example.test/api/internal/subscription-renewal-tick'
  ),
}));

jest.mock('../db', () => ({
  query: jest.fn(),
  isMissingRelationError: jest.fn(() => false),
  isMissingColumnError: jest.fn(() => false),
}));

jest.mock('../subscription-feature-flag', () => ({
  isSubscriptionAutoRenewEnabled: jest.fn(() => true),
}));

import { query } from '../db';
import { isSubscriptionAutoRenewEnabled } from '../subscription-feature-flag';
import { cancelQStashMessage, publishRenewalTickMessage } from '../subscription-qstash-client';
import {
  resolveRenewalScheduleTarget,
  syncRenewalSchedule,
} from '../subscription-renewal-schedule';

const mockedQuery = query as jest.MockedFunction<typeof query>;
const mockedPublish = publishRenewalTickMessage as jest.MockedFunction<
  typeof publishRenewalTickMessage
>;
const mockedCancel = cancelQStashMessage as jest.MockedFunction<typeof cancelQStashMessage>;
const mockedAutoRenew = isSubscriptionAutoRenewEnabled as jest.MockedFunction<
  typeof isSubscriptionAutoRenewEnabled
>;

const SUBSCRIPTION_ID = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-08-07T12:00:00.000Z');

const ORIGINAL_ENV = { ...process.env };

function baseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: SUBSCRIPTION_ID,
    user_id: '22222222-2222-4222-8222-222222222222',
    status: 'active',
    payment_method_id: 'pm-1',
    next_charge_at: new Date('2026-08-07T12:05:00.000Z'),
    expires_at: new Date('2026-08-07T12:05:00.000Z'),
    renewal_schedule_message_id: null,
    renewal_schedule_due_at: null,
    renewal_schedule_intent: null,
    renewal_schedule_generation: 0,
    renewal_schedule_needs_sync: false,
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  process.env = {
    ...ORIGINAL_ENV,
    SUBSCRIPTION_QSTASH_ENABLED: 'true',
    SUBSCRIPTION_QSTASH_SCHEDULE_ENABLED: 'true',
    QSTASH_TOKEN: 'test-token',
    PUBLIC_APP_URL: 'https://example.test',
  };
  mockedAutoRenew.mockReturnValue(true);
});

afterEach(() => {
  process.env = ORIGINAL_ENV;
});

describe('resolveRenewalScheduleTarget', () => {
  test('active subscription with PM schedules charge at next_charge_at', () => {
    const target = resolveRenewalScheduleTarget(baseRow(), NOW);
    expect(target).toEqual({
      intent: 'charge',
      dueAt: new Date('2026-08-07T12:05:00.000Z'),
    });
  });

  test('cancel_at_period_end schedules period_end at expires_at', () => {
    const target = resolveRenewalScheduleTarget(
      baseRow({
        status: 'cancel_at_period_end',
        next_charge_at: null,
        expires_at: new Date('2026-08-07T12:05:00.000Z'),
      }),
      NOW
    );
    expect(target?.intent).toBe('period_end');
  });

  test('no PM returns null', () => {
    expect(resolveRenewalScheduleTarget(baseRow({ payment_method_id: null }), NOW)).toBeNull();
  });
});

describe('syncRenewalSchedule', () => {
  test('publishes a deferred message when schedule is new', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [baseRow()] });
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: SUBSCRIPTION_ID }] });

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);

    expect(result.status).toBe('scheduled');
    expect(mockedPublish).toHaveBeenCalledTimes(1);
    expect(mockedPublish.mock.calls[0]?.[0].body.scheduleGeneration).toBe(1);
  });

  test('cancels message and clears DB when no target', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [
        baseRow({
          payment_method_id: null,
          renewal_schedule_message_id: 'msg-old',
        }),
      ],
    });
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);

    expect(result.status).toBe('cleared');
    expect(mockedCancel).toHaveBeenCalledWith('msg-old');
  });

  test('replaces schedule when due date changes', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [
        baseRow({
          renewal_schedule_message_id: 'msg-old',
          renewal_schedule_due_at: new Date('2026-08-07T11:00:00.000Z'),
          renewal_schedule_intent: 'charge',
          renewal_schedule_generation: 2,
          next_charge_at: new Date('2026-08-07T12:10:00.000Z'),
          expires_at: new Date('2026-08-07T12:10:00.000Z'),
        }),
      ],
    });
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: SUBSCRIPTION_ID }] });

    await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);

    expect(mockedCancel).toHaveBeenCalledWith('msg-old');
    expect(mockedPublish.mock.calls[0]?.[0].body.scheduleGeneration).toBe(3);
  });

  test('skips when flags disabled', async () => {
    delete process.env.SUBSCRIPTION_QSTASH_SCHEDULE_ENABLED;
    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    expect(result.status).toBe('skipped');
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  test('cancel success + publish fail clears message_id so retry can publish', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [
        baseRow({
          renewal_schedule_message_id: 'msg-old',
          renewal_schedule_due_at: new Date('2026-08-07T11:00:00.000Z'),
          renewal_schedule_intent: 'charge',
          renewal_schedule_generation: 1,
        }),
      ],
    });
    mockedPublish.mockResolvedValueOnce(null);
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    const first = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    expect(first.detail).toBe('publish_failed');
    expect(mockedCancel).toHaveBeenCalledWith('msg-old');

    mockedQuery.mockResolvedValueOnce({
      rows: [
        baseRow({
          renewal_schedule_message_id: null,
          renewal_schedule_due_at: new Date('2026-08-07T11:00:00.000Z'),
          renewal_schedule_intent: 'charge',
          renewal_schedule_generation: 1,
          renewal_schedule_needs_sync: true,
        }),
      ],
    });
    mockedPublish.mockResolvedValueOnce({ messageId: 'msg-retry', deduplicated: false });
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: SUBSCRIPTION_ID }] });

    const second = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    expect(second.status).toBe('scheduled');
    expect(mockedPublish).toHaveBeenCalledTimes(2);
  });

  test('publish success + persist fail still schedules with needs_sync recovery row', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [baseRow()] });
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    mockedPublish.mockResolvedValueOnce({ messageId: 'msg-published', deduplicated: false });
    mockedQuery
      .mockRejectedValueOnce(new Error('db down'))
      .mockRejectedValueOnce(new Error('db down'))
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValueOnce({ rows: [] });

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    expect(result.status).toBe('scheduled');
    expect(result.detail).toBe('persist_retry_failed');
  });
});
