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
import { publishRenewalTickMessage } from '../subscription-qstash-client';
import {
  buildRenewalTickDeduplicationId,
  isAdoptableScheduleMetadataLag,
  tickPayloadMatchesScheduleRow,
} from '../subscription-renewal-schedule-coherence';
import {
  repairLaggingTickScheduleMetadata,
  resetRenewalScheduleSyncInflightForTests,
  syncRenewalSchedule,
} from '../subscription-renewal-schedule';

const mockedQuery = query as jest.MockedFunction<typeof query>;
const mockedPublish = publishRenewalTickMessage as jest.MockedFunction<
  typeof publishRenewalTickMessage
>;

const SUBSCRIPTION_ID = '11111111-1111-4111-8111-111111111111';
const DUE = new Date('2026-08-07T12:05:00.000Z');
const DUE_ISO = DUE.toISOString();
const NOW = new Date('2026-08-07T12:05:01.000Z');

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

function tickPayload(gen: number) {
  return {
    subscriptionId: SUBSCRIPTION_ID,
    scheduleGeneration: gen,
    intent: 'charge' as const,
    dueAt: DUE_ISO,
  };
}

const {
  evaluateRenewalScheduleTickHealth: mockedTickHealth,
} = require('../subscription-qstash-client');

const scriptedQueries: unknown[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  mockedQuery.mockReset();
  mockedPublish.mockReset();
  mockedTickHealth.mockReset();
  mockedPublish.mockResolvedValue({ messageId: 'msg-new', deduplicated: false });
  mockedTickHealth.mockResolvedValue('active');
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
  };
});

afterEach(() => {
  process.env = ORIGINAL_ENV;
  resetRenewalScheduleSyncInflightForTests();
});

describe('tickPayloadMatchesScheduleRow', () => {
  test('matches aligned generation, due, intent', () => {
    expect(
      tickPayloadMatchesScheduleRow(tickPayload(3), {
        renewal_schedule_generation: 3,
        renewal_schedule_due_at: DUE,
        renewal_schedule_intent: 'charge',
      })
    ).toBe(true);
  });

  test('generation mismatch', () => {
    expect(
      tickPayloadMatchesScheduleRow(tickPayload(4), {
        renewal_schedule_generation: 3,
        renewal_schedule_due_at: DUE,
        renewal_schedule_intent: 'charge',
      })
    ).toBe(false);
  });
});

describe('isAdoptableScheduleMetadataLag', () => {
  test('payload exactly one generation ahead with same slot', () => {
    expect(
      isAdoptableScheduleMetadataLag(tickPayload(4), {
        renewal_schedule_generation: 3,
        renewal_schedule_due_at: DUE,
        renewal_schedule_intent: 'charge',
      })
    ).toBe(true);
  });

  test('gap greater than one generation is not adoptable', () => {
    expect(
      isAdoptableScheduleMetadataLag(tickPayload(5), {
        renewal_schedule_generation: 3,
        renewal_schedule_due_at: DUE,
        renewal_schedule_intent: 'charge',
      })
    ).toBe(false);
  });

  test('stored due_at that diverges from payload slot is not adoptable', () => {
    expect(
      isAdoptableScheduleMetadataLag(tickPayload(4), {
        renewal_schedule_generation: 3,
        renewal_schedule_due_at: new Date('2026-08-07T11:00:00.000Z'),
        renewal_schedule_intent: 'charge',
      })
    ).toBe(false);
  });

  test('intent mismatch is not adoptable', () => {
    expect(
      isAdoptableScheduleMetadataLag(
        { ...tickPayload(4), intent: 'period_end' },
        {
          renewal_schedule_generation: 3,
          renewal_schedule_due_at: DUE,
          renewal_schedule_intent: 'charge',
        }
      )
    ).toBe(false);
  });
});

describe('buildRenewalTickDeduplicationId', () => {
  test('includes generation and dueAt', () => {
    const id = buildRenewalTickDeduplicationId(SUBSCRIPTION_ID, 4, DUE);
    expect(id).toContain('-g4-');
    expect(id).toContain(DUE_ISO);
  });

  test('normalizes Date and ISO string to the same dedup suffix', () => {
    const fromDate = buildRenewalTickDeduplicationId(SUBSCRIPTION_ID, 4, DUE);
    const fromString = buildRenewalTickDeduplicationId(SUBSCRIPTION_ID, 4, DUE_ISO);
    expect(fromDate).toBe(fromString);
  });
});

describe('syncRenewalSchedule publish + commit', () => {
  test('publish success and commit success', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [baseRow({ renewal_schedule_generation: 0 })] });
    mockedPublish.mockResolvedValueOnce({ messageId: 'msg-committed', deduplicated: false });
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: SUBSCRIPTION_ID }] });

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    expect(result.status).toBe('scheduled');
    expect(mockedPublish).toHaveBeenCalledTimes(1);
    expect(
      mockedQuery.mock.calls.some((call) =>
        String(call[0]).includes('renewal_schedule_generation = $5')
      )
    ).toBe(true);
  });

  test('publish success and commit errors do not cancel QStash message', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [baseRow({ renewal_schedule_generation: 0 })] });
    mockedPublish.mockResolvedValueOnce({ messageId: 'msg-orphan', deduplicated: false });
    mockedQuery
      .mockRejectedValueOnce(new Error('db down'))
      .mockRejectedValueOnce(new Error('db down'))
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValueOnce({ rows: [{ id: SUBSCRIPTION_ID }] });

    const { cancelQStashMessage } = require('../subscription-qstash-client');
    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    expect(result.detail).toBe('persist_retry_failed');
    expect(cancelQStashMessage).not.toHaveBeenCalledWith('msg-orphan');
  });

  test('deduplication id is stable per generation and dueAt', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [
        baseRow({
          renewal_schedule_message_id: 'msg-old',
          renewal_schedule_due_at: new Date('2026-08-07T11:00:00.000Z'),
          renewal_schedule_intent: 'charge',
          renewal_schedule_generation: 3,
        }),
      ],
    });
    mockedPublish.mockResolvedValueOnce({ messageId: 'msg-dedup', deduplicated: true });
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: SUBSCRIPTION_ID }] });

    await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);

    const dedupId = mockedPublish.mock.calls[0]?.[0].deduplicationId;
    expect(dedupId).toBe(buildRenewalTickDeduplicationId(SUBSCRIPTION_ID, 4, DUE));
  });
});

describe('repairLaggingTickScheduleMetadata', () => {
  test('adopts metadata when DB lags by one generation', async () => {
    mockedQuery
      .mockResolvedValueOnce({
        rows: [
          baseRow({
            renewal_schedule_generation: 3,
            renewal_schedule_due_at: DUE,
            renewal_schedule_intent: 'charge',
          }),
        ],
      })
      .mockResolvedValueOnce({ rows: [{ id: SUBSCRIPTION_ID }] });

    const outcome = await repairLaggingTickScheduleMetadata(SUBSCRIPTION_ID, tickPayload(4), {
      qstashMessageId: 'msg-g4a',
      now: NOW,
    });

    expect(outcome).toBe('adopted');
    expect(mockedPublish).not.toHaveBeenCalled();
  });

  test('returns still_misaligned when adopt impossible and sync does not align', async () => {
    const { evaluateRenewalScheduleTickHealth } = require('../subscription-qstash-client');
    evaluateRenewalScheduleTickHealth.mockResolvedValueOnce('inactive');
    mockedQuery
      .mockResolvedValueOnce({ rows: [baseRow({ renewal_schedule_generation: 3 })] })
      .mockResolvedValueOnce({ rows: [baseRow({ renewal_schedule_generation: 3 })] })
      .mockResolvedValueOnce({ rows: [{ id: SUBSCRIPTION_ID }] })
      .mockResolvedValueOnce({ rows: [baseRow({ renewal_schedule_generation: 3 })] });

    const outcome = await repairLaggingTickScheduleMetadata(SUBSCRIPTION_ID, tickPayload(4), {
      now: NOW,
    });

    expect(outcome).toBe('still_misaligned');
  });
});
