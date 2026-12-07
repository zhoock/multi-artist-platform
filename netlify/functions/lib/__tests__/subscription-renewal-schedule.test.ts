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

jest.mock('../subscription-billing', () => ({
  findUnresolvedRenewalAttemptForSubscription: jest.fn(async () => null),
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
import { isSubscriptionAutoRenewEnabled } from '../subscription-feature-flag';
import { maybeQueueScheduleRecovery } from '../subscription-renewal-recovery-publish';
import {
  cancelQStashMessage,
  evaluateRenewalScheduleTickHealth,
  isRenewalScheduleMessageInactive,
  publishRenewalTickMessage,
} from '../subscription-qstash-client';
import {
  awaitRenewalScheduleSync,
  queueRenewalScheduleSync,
  resetRenewalScheduleSyncInflightForTests,
  resolveRenewalScheduleTarget,
  scheduleMatchesTarget,
  syncRenewalSchedule,
} from '../subscription-renewal-schedule';

const mockedQuery = query as jest.MockedFunction<typeof query>;
const mockedPublish = publishRenewalTickMessage as jest.MockedFunction<
  typeof publishRenewalTickMessage
>;
const mockedCancel = cancelQStashMessage as jest.MockedFunction<typeof cancelQStashMessage>;
const mockedInactive = isRenewalScheduleMessageInactive as jest.MockedFunction<
  typeof isRenewalScheduleMessageInactive
>;
const mockedTickHealth = evaluateRenewalScheduleTickHealth as jest.MockedFunction<
  typeof evaluateRenewalScheduleTickHealth
>;
const mockedQueueRecovery = maybeQueueScheduleRecovery as jest.MockedFunction<
  typeof maybeQueueScheduleRecovery
>;
const mockedAutoRenew = isSubscriptionAutoRenewEnabled as jest.MockedFunction<
  typeof isSubscriptionAutoRenewEnabled
>;

const SUBSCRIPTION_ID = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-08-07T12:00:00.000Z');
const DUE = new Date('2026-08-07T12:05:00.000Z');

const ORIGINAL_ENV = { ...process.env };

function baseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: SUBSCRIPTION_ID,
    user_id: '22222222-2222-4222-8222-222222222222',
    status: 'active',
    payment_method_id: 'pm-1',
    next_charge_at: DUE,
    expires_at: DUE,
    renewal_schedule_message_id: null,
    renewal_schedule_due_at: null,
    renewal_schedule_intent: null,
    renewal_schedule_generation: 0,
    renewal_schedule_needs_sync: false,
    ...overrides,
  };
}

const scriptedQueries: unknown[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  mockedQuery.mockReset();
  mockedPublish.mockReset();
  mockedCancel.mockReset();
  mockedTickHealth.mockReset();
  mockedPublish.mockResolvedValue({ messageId: 'msg-new', deduplicated: false });
  mockedCancel.mockResolvedValue(true);
  mockedTickHealth.mockResolvedValue('active');
  mockedInactive.mockResolvedValue(false);
  scriptedQueries.length = 0;
  mockedQuery.mockImplementation(async (sql: string) => {
    if (String(sql).includes('subscription_renewal_schedule_intents')) {
      if (String(sql).includes('publish_attempted_at IS NULL')) {
        return { rows: [{ publish_attempted_at: new Date() }] };
      }
      if (String(sql).includes('INSERT')) {
        return {
          rows: [
            {
              status: 'pending_publish',
              message_id: null,
              publish_attempted_at: null,
              schedule_generation: 1,
              intent: 'charge',
              due_at: DUE,
              subscription_id: SUBSCRIPTION_ID,
            },
          ],
        };
      }
      return { rows: [] };
    }
    const next = scriptedQueries.shift();
    if (next instanceof Error) throw next;
    return next ?? { rows: [] };
  });
  mockedQuery.mockResolvedValueOnce = ((value: unknown) => {
    scriptedQueries.push(value);
    return mockedQuery;
  }) as typeof mockedQuery.mockResolvedValueOnce;
  mockedQuery.mockRejectedValueOnce = ((error: unknown) => {
    scriptedQueries.push(error instanceof Error ? error : new Error(String(error)));
    return mockedQuery;
  }) as typeof mockedQuery.mockRejectedValueOnce;
  resetRenewalScheduleSyncInflightForTests();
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
  resetRenewalScheduleSyncInflightForTests();
});

describe('resolveRenewalScheduleTarget', () => {
  test('active subscription with PM schedules charge at next_charge_at', () => {
    const target = resolveRenewalScheduleTarget(baseRow(), NOW);
    expect(target).toEqual({ intent: 'charge', dueAt: DUE });
  });
});

describe('scheduleMatchesTarget', () => {
  test('matches when message id, intent and due align', () => {
    const row = baseRow({
      renewal_schedule_message_id: 'msg-1',
      renewal_schedule_due_at: DUE,
      renewal_schedule_intent: 'charge',
    });
    expect(scheduleMatchesTarget(row, { intent: 'charge', dueAt: DUE })).toBe(true);
  });
});

describe('syncRenewalSchedule', () => {
  test('publishes a deferred message when schedule is new', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [baseRow()] });
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: SUBSCRIPTION_ID }] });

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);

    expect(result.status).toBe('scheduled');
    expect(mockedPublish).toHaveBeenCalledTimes(1);
    expect(mockedPublish.mock.calls[0]?.[0].body.scheduleGeneration).toBe(1);
    expect(mockedCancel).not.toHaveBeenCalled();
  });

  test('does not republish before due when metadata matches but tick is inactive', async () => {
    mockedTickHealth.mockResolvedValueOnce('inactive');
    mockedQuery.mockResolvedValueOnce({
      rows: [
        baseRow({
          renewal_schedule_message_id: 'msg-delivered',
          renewal_schedule_due_at: DUE,
          renewal_schedule_intent: 'charge',
          renewal_schedule_generation: 3,
        }),
      ],
    });

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);

    expect(result.status).toBe('unchanged');
    expect(mockedPublish).not.toHaveBeenCalled();
  });

  test('does not replace a failed tick while a renewal attempt is open', async () => {
    const afterDue = new Date('2026-08-07T12:10:00.000Z');
    const { findUnresolvedRenewalAttemptForSubscription } = require('../subscription-billing');
    findUnresolvedRenewalAttemptForSubscription.mockResolvedValueOnce({ id: 'pay-open' });
    mockedTickHealth.mockResolvedValueOnce('inactive');
    mockedQuery.mockResolvedValueOnce({
      rows: [
        baseRow({
          renewal_schedule_message_id: 'msg-delivered',
          renewal_schedule_due_at: DUE,
          renewal_schedule_intent: 'charge',
          renewal_schedule_generation: 3,
          next_charge_at: DUE,
          expires_at: DUE,
        }),
      ],
    });

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, afterDue);

    expect(result.status).toBe('unchanged');
    expect(mockedPublish).not.toHaveBeenCalled();
  });

  test('unchanged when needs_sync is true but schedule already matches — no publish', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [
        baseRow({
          renewal_schedule_message_id: 'msg-ok',
          renewal_schedule_due_at: DUE,
          renewal_schedule_intent: 'charge',
          renewal_schedule_generation: 1,
          renewal_schedule_needs_sync: true,
        }),
      ],
    });
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);

    expect(result.status).toBe('unchanged');
    expect(mockedPublish).not.toHaveBeenCalled();
    expect(mockedCancel).not.toHaveBeenCalled();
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

  test('replaces schedule when due date changes — cancel only after successful commit', async () => {
    const newDue = new Date('2026-08-07T12:10:00.000Z');
    mockedQuery.mockResolvedValueOnce({
      rows: [
        baseRow({
          renewal_schedule_message_id: 'msg-old',
          renewal_schedule_due_at: new Date('2026-08-07T11:00:00.000Z'),
          renewal_schedule_intent: 'charge',
          renewal_schedule_generation: 2,
          next_charge_at: newDue,
          expires_at: newDue,
        }),
      ],
    });
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: SUBSCRIPTION_ID }] });

    await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);

    expect(mockedPublish).toHaveBeenCalledTimes(1);
    expect(mockedPublish.mock.calls[0]?.[0].body.scheduleGeneration).toBe(3);
    expect(mockedCancel).toHaveBeenCalledWith('msg-old');
    const publishOrder = mockedPublish.mock.invocationCallOrder[0]!;
    const cancelOrder = mockedCancel.mock.invocationCallOrder[0]!;
    expect(publishOrder).toBeLessThan(cancelOrder);
  });

  test('skips when flags disabled', async () => {
    delete process.env.SUBSCRIPTION_QSTASH_SCHEDULE_ENABLED;
    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    expect(result.status).toBe('skipped');
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  test('publish fail preserves old message — cancel not called', async () => {
    const oldDue = new Date('2026-08-07T11:00:00.000Z');
    mockedQuery.mockResolvedValueOnce({
      rows: [
        baseRow({
          renewal_schedule_message_id: 'msg-old',
          renewal_schedule_due_at: oldDue,
          renewal_schedule_intent: 'charge',
          renewal_schedule_generation: 1,
        }),
      ],
    });
    mockedPublish.mockResolvedValueOnce(null);
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    const first = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    expect(first.detail).toBe('publish_failed');
    expect(mockedCancel).not.toHaveBeenCalled();
    expect(mockedQueueRecovery).toHaveBeenCalledWith(SUBSCRIPTION_ID, 'publish_failed');
  });

  test('duplicate sync with matching schedule does not bump generation', async () => {
    const matching = baseRow({
      renewal_schedule_message_id: 'msg-ok',
      renewal_schedule_due_at: DUE,
      renewal_schedule_intent: 'charge',
      renewal_schedule_generation: 1,
      renewal_schedule_needs_sync: true,
    });
    mockedQuery
      .mockResolvedValueOnce({ rows: [matching] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [matching] })
      .mockResolvedValueOnce({ rows: [] });

    const a = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    const b = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);

    expect(a.status).toBe('unchanged');
    expect(b.status).toBe('unchanged');
    expect(mockedPublish).not.toHaveBeenCalled();
  });

  test('publish success + persist fail still schedules with needs_sync recovery row', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [baseRow()] });
    mockedPublish.mockResolvedValueOnce({ messageId: 'msg-published', deduplicated: false });
    mockedQuery
      .mockRejectedValueOnce(new Error('db down'))
      .mockRejectedValueOnce(new Error('db down'))
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValueOnce({ rows: [{ id: SUBSCRIPTION_ID }] });

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    expect(result.status).toBe('scheduled');
    expect(result.detail).toBe('persist_retry_failed');
    expect(mockedCancel).not.toHaveBeenCalledWith('msg-published');

    const fallback = mockedQuery.mock.calls.find(
      (call) =>
        String(call[0]).includes('renewal_schedule_needs_sync = true') &&
        String(call[0]).includes('renewal_schedule_generation = $2')
    );
    expect(fallback?.[1]).toEqual([SUBSCRIPTION_ID, 0]);
  });

  test('stale + deduplicated when messageId is active in DB — no cancel', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [baseRow({ renewal_schedule_generation: 0 })] });
    mockedPublish.mockResolvedValueOnce({
      messageId: 'msg-active',
      deduplicated: true,
    });
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    mockedQuery.mockResolvedValueOnce({
      rows: [
        baseRow({
          renewal_schedule_message_id: 'msg-active',
          renewal_schedule_generation: 1,
        }),
      ],
    });

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    expect(result.detail).toBe('stale_after_publish');
    expect(mockedCancel).not.toHaveBeenCalled();
  });

  test('stale CAS does not cancel a message id the outbox did not reject', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [baseRow({ renewal_schedule_generation: 0 })] });
    mockedPublish.mockResolvedValueOnce({
      messageId: 'msg-orphan',
      deduplicated: false,
    });
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    mockedQuery.mockResolvedValueOnce({
      rows: [
        baseRow({
          renewal_schedule_message_id: 'msg-winner',
          renewal_schedule_generation: 1,
        }),
      ],
    });

    await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    expect(mockedCancel).not.toHaveBeenCalledWith('msg-orphan');
  });

  test('stale cancel skipped when DB read fails before cancel', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [baseRow({ renewal_schedule_generation: 0 })] });
    mockedPublish.mockResolvedValueOnce({
      messageId: 'msg-orphan',
      deduplicated: false,
    });
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    mockedQuery.mockRejectedValueOnce(new Error('db read failed'));

    await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    expect(mockedCancel).not.toHaveBeenCalled();
  });

  test('persist fallback does not overwrite when generation advanced concurrently', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [baseRow({ renewal_schedule_generation: 0 })] });
    mockedPublish.mockResolvedValueOnce({ messageId: 'msg-orphan', deduplicated: false });
    mockedQuery
      .mockRejectedValueOnce(new Error('db down'))
      .mockRejectedValueOnce(new Error('db down'))
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValueOnce({ rows: [] });

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    expect(result.detail).toBe('persist_retry_failed');
    expect(mockedCancel).not.toHaveBeenCalledWith('msg-orphan');

    const wroteMessageId = mockedQuery.mock.calls.some(
      (call) =>
        String(call[0]).includes('renewal_schedule_message_id = $2') &&
        String(call[0]).includes('renewal_schedule_needs_sync = true')
    );
    expect(wroteMessageId).toBe(false);
  });

  test('retry sync after persist failure can schedule on next attempt', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [baseRow()] });
    mockedPublish.mockResolvedValueOnce({ messageId: 'msg-fail', deduplicated: false });
    mockedQuery
      .mockRejectedValueOnce(new Error('db down'))
      .mockRejectedValueOnce(new Error('db down'))
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValueOnce({ rows: [{ id: SUBSCRIPTION_ID }] });

    const failed = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    expect(failed.detail).toBe('persist_retry_failed');

    mockedQuery.mockResolvedValueOnce({
      rows: [
        baseRow({
          renewal_schedule_needs_sync: true,
          renewal_schedule_generation: 0,
        }),
      ],
    });
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: SUBSCRIPTION_ID }] });

    const retry = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    expect(retry.status).toBe('scheduled');
    expect(mockedPublish).toHaveBeenCalledTimes(2);
  });
});

describe('queueRenewalScheduleSync single-flight', () => {
  test('parallel enqueue shares one in-flight sync', async () => {
    let resolveLoad!: () => void;
    const loadGate = new Promise<void>((resolve) => {
      resolveLoad = resolve;
    });

    mockedQuery.mockImplementation(async (sql: string) => {
      if (String(sql).includes('subscription_renewal_schedule_intents')) {
        if (String(sql).includes('publish_attempted_at IS NULL')) {
          return { rows: [{ publish_attempted_at: new Date() }] };
        }
        if (String(sql).includes('INSERT')) {
          return {
            rows: [
              {
                status: 'pending_publish',
                message_id: null,
                publish_attempted_at: null,
                schedule_generation: 1,
                intent: 'charge',
                due_at: DUE,
                subscription_id: SUBSCRIPTION_ID,
              },
            ],
          };
        }
        return { rows: [] };
      }
      if (String(sql).includes('FROM subscriptions')) {
        await loadGate;
        return { rows: [baseRow()] };
      }
      if (String(sql).includes('RETURNING id')) {
        return { rows: [{ id: SUBSCRIPTION_ID }] };
      }
      return { rows: [] };
    });

    const first = awaitRenewalScheduleSync(SUBSCRIPTION_ID);
    queueRenewalScheduleSync(SUBSCRIPTION_ID);
    const second = awaitRenewalScheduleSync(SUBSCRIPTION_ID);

    resolveLoad();
    const [r1, r2] = await Promise.all([first, second]);

    expect(r1.status).toBe('scheduled');
    expect(r2.status).toBe('scheduled');
    expect(mockedPublish).toHaveBeenCalledTimes(1);
  });
});
