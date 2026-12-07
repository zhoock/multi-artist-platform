import { beforeEach, describe, expect, jest, test } from '@jest/globals';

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
    QSTASH_UNKNOWN_PUBLISH_REPUBLISH_MS: number;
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
    QSTASH_UNKNOWN_PUBLISH_REPUBLISH_MS: actual.QSTASH_UNKNOWN_PUBLISH_REPUBLISH_MS,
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

import { isMissingRelationError, query } from '../db';
import { findUnresolvedRenewalAttemptForSubscription } from '../subscription-billing';
import {
  evaluateRenewalScheduleTickHealth,
  publishRenewalTickMessage,
  QSTASH_UNKNOWN_PUBLISH_REPUBLISH_MS,
} from '../subscription-qstash-client';
import { maybeQueueScheduleRecovery } from '../subscription-renewal-recovery-publish';
import { buildRenewalTickDeduplicationId } from '../subscription-renewal-schedule-coherence';
import {
  markScheduleIntentCommitted,
  recordScheduleIntentMessage,
  reserveScheduleIntent,
  type UnconfirmedLogCandidate,
} from '../subscription-renewal-schedule-intent';
import {
  adoptUnconfirmedRenewalMessage,
  resetRenewalScheduleSyncInflightForTests,
  syncRenewalSchedule,
} from '../subscription-renewal-schedule';

const mockedQuery = query as jest.MockedFunction<typeof query>;
const mockedPublish = publishRenewalTickMessage as jest.MockedFunction<
  typeof publishRenewalTickMessage
>;
const mockedHealth = evaluateRenewalScheduleTickHealth as jest.MockedFunction<
  typeof evaluateRenewalScheduleTickHealth
>;
const mockedMissing = isMissingRelationError as jest.MockedFunction<typeof isMissingRelationError>;
const mockedUnresolved = findUnresolvedRenewalAttemptForSubscription as jest.MockedFunction<
  typeof findUnresolvedRenewalAttemptForSubscription
>;

const SUBSCRIPTION_ID = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-08-07T12:00:00.000Z');
const DUE = new Date('2026-08-07T12:05:00.000Z');

type Intent = {
  subscription_id: string;
  schedule_generation: number;
  due_at: Date;
  intent: string;
  status: string;
  message_id: string | null;
  publish_attempted_at: Date | null;
};

const intents = new Map<string, Intent>();
let subscriptionGeneration = 0;
let storedMessage: string | null = null;
let storedDue: Date | null = null;
let storedIntent: 'charge' | 'period_end' | null = null;
let acceptCas = true;
let needsSync = false;
let failMessageRecord = false;
let billingDue = DUE;

function slotKey(generation: number, due: Date | string): string {
  return `${SUBSCRIPTION_ID}|${generation}|${new Date(due).getTime()}`;
}

function baseSubscription() {
  return {
    id: SUBSCRIPTION_ID,
    user_id: '22222222-2222-4222-8222-222222222222',
    status: 'active',
    payment_method_id: 'pm-1',
    next_charge_at: billingDue,
    expires_at: billingDue,
    renewal_schedule_message_id: storedMessage,
    renewal_schedule_due_at: storedDue,
    renewal_schedule_intent: storedIntent,
    renewal_schedule_generation: subscriptionGeneration,
    renewal_schedule_needs_sync: needsSync,
  };
}

beforeEach(() => {
  intents.clear();
  subscriptionGeneration = 0;
  storedMessage = null;
  storedDue = null;
  storedIntent = null;
  acceptCas = true;
  needsSync = false;
  failMessageRecord = false;
  billingDue = DUE;
  jest.clearAllMocks();
  resetRenewalScheduleSyncInflightForTests();
  mockedMissing.mockReturnValue(false);
  mockedUnresolved.mockResolvedValue(null);
  mockedHealth.mockResolvedValue('active');
  mockedPublish.mockResolvedValue({ messageId: 'msg-new', deduplicated: false });
  process.env.SUBSCRIPTION_QSTASH_ENABLED = 'true';
  process.env.SUBSCRIPTION_QSTASH_SCHEDULE_ENABLED = 'true';
  process.env.QSTASH_TOKEN = 'test-token';
  process.env.PUBLIC_APP_URL = 'https://example.test';

  mockedQuery.mockImplementation(async (sql: string, params: unknown[] = []) => {
    const text = String(sql);
    if (text.includes('DELETE FROM subscription_renewal_schedule_intents')) {
      throw new Error('intent delete is forbidden');
    }
    if (
      text.includes('subscription_renewal_schedule_intents') &&
      text.includes('SELECT') &&
      text.includes("status = 'publish_unconfirmed'")
    ) {
      const row = [...intents.values()].find(
        (item) =>
          item.subscription_id === String(params[0]) && item.status === 'publish_unconfirmed'
      );
      return { rows: row ? [row] : [] };
    }
    if (text.includes('subscription_renewal_schedule_intents') && text.includes('INSERT')) {
      const generation = Number(params[1]);
      const due = params[2] as Date;
      const key = slotKey(generation, due);
      const existing = intents.get(key);
      if (existing && (existing.status === 'pending_publish' || existing.status === 'published')) {
        return { rows: [existing] };
      }
      if (existing) return { rows: [] };
      const row: Intent = {
        subscription_id: String(params[0]),
        schedule_generation: generation,
        due_at: due,
        intent: String(params[3]),
        status: 'pending_publish',
        message_id: null,
        publish_attempted_at: null,
      };
      intents.set(key, row);
      return { rows: [row] };
    }
    if (
      text.includes('subscription_renewal_schedule_intents') &&
      text.includes('publish_attempted_at IS NULL')
    ) {
      const key = slotKey(Number(params[1]), params[2] as Date);
      const row = intents.get(key);
      if (!row || row.publish_attempted_at) return { rows: [] };
      row.publish_attempted_at = new Date(params[3] as Date);
      return { rows: [{ ...row }] };
    }
    if (
      text.includes('subscription_renewal_schedule_intents') &&
      text.includes("SET status = 'publish_unconfirmed'")
    ) {
      const key = slotKey(Number(params[1]), params[2] as Date);
      const row = intents.get(key);
      if (!row || row.status !== 'pending_publish' || row.message_id) return { rows: [] };
      row.status = 'publish_unconfirmed';
      return { rows: [{ ...row }] };
    }
    if (
      text.includes('subscription_renewal_schedule_intents') &&
      text.includes('message_id = $4') &&
      text.includes("status = 'publish_unconfirmed'")
    ) {
      const key = slotKey(Number(params[1]), params[2] as Date);
      const row = intents.get(key);
      const next = String(params[3]);
      if (!row || row.status !== 'publish_unconfirmed' || !row.publish_attempted_at) {
        return { rows: [] };
      }
      const current = row.message_id?.trim() || '';
      if (current && current !== next) return { rows: [] };
      row.message_id = next;
      row.status = 'published';
      return { rows: [{ ...row }] };
    }
    if (
      text.includes('subscription_renewal_schedule_intents') &&
      text.includes('message_id = $4')
    ) {
      if (failMessageRecord) throw new Error('process died before message_id');
      const key = slotKey(Number(params[1]), params[2] as Date);
      const row = intents.get(key);
      if (row && (row.status === 'pending_publish' || row.status === 'published')) {
        const current = row.message_id?.trim() || '';
        const next = String(params[3]);
        const replaceOf = params[4] ? String(params[4]) : '';
        if (current && current !== next && current !== replaceOf) return { rows: [] };
        row.message_id = next;
        row.status = 'published';
        return { rows: [{ ...row }] };
      }
      return { rows: [] };
    }
    if (
      text.includes('subscription_renewal_schedule_intents') &&
      text.includes('schedule_generation < $2') &&
      text.includes("status <> 'publish_unconfirmed'")
    ) {
      const generation = Number(params[1]);
      for (const row of intents.values()) {
        if (
          row.subscription_id === String(params[0]) &&
          row.schedule_generation < generation &&
          row.status !== 'superseded' &&
          row.status !== 'publish_unconfirmed'
        ) {
          row.status = 'superseded';
        }
      }
      return { rows: [] };
    }
    if (
      text.includes('subscription_renewal_schedule_intents') &&
      text.includes("status = 'committed'")
    ) {
      const key = slotKey(Number(params[1]), params[2] as Date);
      const row = intents.get(key);
      if (row && (row.status === 'pending_publish' || row.status === 'published')) {
        row.status = 'committed';
      }
      return { rows: [] };
    }
    if (text.includes('subscription_renewal_schedule_intents') && text.includes('SELECT')) {
      const key = slotKey(Number(params[1]), params[2] as Date);
      const row = intents.get(key);
      return { rows: row ? [row] : [] };
    }
    if (text.includes('renewal_schedule_needs_sync = true') && !text.includes('generation = $2')) {
      needsSync = true;
      return { rows: [] };
    }
    if (text.includes('FROM subscriptions')) {
      return { rows: [baseSubscription()] };
    }
    if (text.includes('renewal_schedule_generation = $5')) {
      if (!acceptCas || subscriptionGeneration !== Number(params[5])) return { rows: [] };
      subscriptionGeneration = Number(params[4]);
      storedMessage = String(params[1]);
      storedDue = params[2] as Date;
      storedIntent = String(params[3]) as 'charge' | 'period_end';
      return { rows: [{ id: SUBSCRIPTION_ID }] };
    }
    return { rows: [] };
  });
});

describe('renewal schedule outbox', () => {
  test('does not publish when the outbox table is missing', async () => {
    mockedMissing.mockReturnValue(true);
    mockedQuery.mockImplementation(async (sql: string) => {
      if (String(sql).includes('subscription_renewal_schedule_intents')) {
        throw Object.assign(new Error('relation missing'), { code: '42P01' });
      }
      if (String(sql).includes('FROM subscriptions')) {
        return { rows: [baseSubscription()] };
      }
      return { rows: [] };
    });

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);

    expect(result.detail).toBe('schedule_intent_schema_missing');
    expect(mockedPublish).not.toHaveBeenCalled();
  });

  test('republish of pending_publish without message id keeps one id when QStash deduplicates', async () => {
    mockedPublish
      .mockResolvedValueOnce({ messageId: 'msg-original', deduplicated: false })
      .mockResolvedValueOnce({ messageId: 'msg-original', deduplicated: true });

    await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    const saved = [...intents.values()][0]!;
    saved.message_id = null;
    saved.status = 'pending_publish';
    subscriptionGeneration = 0;
    storedMessage = null;
    storedDue = null;
    storedIntent = null;

    await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);

    expect(mockedPublish).toHaveBeenCalledTimes(2);
    expect(mockedPublish.mock.calls[0]?.[0].deduplicationId).toBe(
      mockedPublish.mock.calls[1]?.[0].deduplicationId
    );
    expect([...intents.values()][0]?.message_id).toBe('msg-original');
  });

  test('two parallel syncs share one slot and do not create a second intent', async () => {
    let publishes = 0;
    mockedPublish.mockImplementation(async () => {
      publishes += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return {
        messageId: 'msg-shared',
        deduplicated: publishes > 1,
      };
    });

    await Promise.all([
      syncRenewalSchedule(SUBSCRIPTION_ID, NOW),
      syncRenewalSchedule(SUBSCRIPTION_ID, NOW),
    ]);

    expect(intents.size).toBe(1);
    expect([...intents.values()][0]?.message_id).toBe('msg-shared');
  });

  test('does not replace a terminal message while a renewal attempt is open', async () => {
    intents.set(slotKey(1, DUE), {
      subscription_id: SUBSCRIPTION_ID,
      schedule_generation: 1,
      due_at: DUE,
      intent: 'charge',
      status: 'published',
      message_id: 'msg-dead',
      publish_attempted_at: null,
    });
    mockedHealth.mockResolvedValue('inactive');
    mockedUnresolved.mockResolvedValue({ id: 'pay-open' } as never);

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);

    expect(result.detail).toBe('renewal_attempt_open');
    expect(mockedPublish).not.toHaveBeenCalled();
  });

  test('a stale CAS does not publish another message for a known active id', async () => {
    intents.set(slotKey(1, DUE), {
      subscription_id: SUBSCRIPTION_ID,
      schedule_generation: 1,
      due_at: DUE,
      intent: 'charge',
      status: 'published',
      message_id: 'msg-known',
      publish_attempted_at: null,
    });
    acceptCas = false;

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);

    expect(mockedPublish).not.toHaveBeenCalled();
    expect(result.detail).toBe('stale_after_publish');
    expect(subscriptionGeneration).toBe(0);
  });

  test('a lost publish response is recovered by the same deduplication id', async () => {
    mockedPublish
      .mockRejectedValueOnce(new Error('socket hang up'))
      .mockResolvedValueOnce({ messageId: 'msg-original', deduplicated: true });

    const first = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    expect(first.detail).toBe('publish_failed');
    expect([...intents.values()][0]?.message_id).toBeNull();

    subscriptionGeneration = 0;
    storedMessage = null;
    storedDue = null;
    storedIntent = null;
    const second = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    expect(second.status).toBe('scheduled');
    expect([...intents.values()][0]?.message_id).toBe('msg-original');
    expect(mockedPublish.mock.calls[1]?.[0].deduplicationId).toBe(
      mockedPublish.mock.calls[0]?.[0].deduplicationId
    );
    expect(String(mockedPublish.mock.calls[1]?.[0].deduplicationId)).not.toContain('-r-');
  });

  test('a publish that never reached QStash stores the new message id', async () => {
    mockedPublish
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce({ messageId: 'msg-fresh', deduplicated: false });

    await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    subscriptionGeneration = 0;
    storedMessage = null;
    storedDue = null;
    storedIntent = null;
    await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);

    expect(intents.size).toBe(1);
    expect([...intents.values()][0]?.message_id).toBe('msg-fresh');
  });

  test('terminal message is replaced once with a distinct deduplication id', async () => {
    intents.set(slotKey(1, DUE), {
      subscription_id: SUBSCRIPTION_ID,
      schedule_generation: 1,
      due_at: DUE,
      intent: 'charge',
      status: 'published',
      message_id: 'msg-dead',
      publish_attempted_at: null,
    });
    mockedHealth.mockResolvedValue('inactive');
    mockedPublish.mockResolvedValue({ messageId: 'msg-replacement', deduplicated: false });

    const first = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    expect(first.status).toBe('scheduled');
    expect(String(mockedPublish.mock.calls[0]?.[0].deduplicationId)).toContain('-r-');
    expect([...intents.values()][0]?.message_id).toBe('msg-replacement');

    mockedHealth.mockResolvedValue('active');
    const second = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    expect(second.status).toBe('unchanged');
    expect(mockedPublish).toHaveBeenCalledTimes(1);
  });

  test('does not replace a terminal message when that period is already paid', async () => {
    intents.set(slotKey(1, DUE), {
      subscription_id: SUBSCRIPTION_ID,
      schedule_generation: 1,
      due_at: DUE,
      intent: 'charge',
      status: 'published',
      message_id: 'msg-dead',
      publish_attempted_at: null,
    });
    mockedHealth.mockResolvedValue('inactive');
    mockedQuery.mockImplementation(async (sql: string) => {
      if (String(sql).includes('dispatch_phase')) {
        return { rows: [{ id: 'pay-1' }] };
      }
      if (String(sql).includes('FROM subscriptions')) {
        return { rows: [baseSubscription()] };
      }
      if (String(sql).includes('subscription_renewal_schedule_intents')) {
        return { rows: [[...intents.values()][0]] };
      }
      return { rows: [] };
    });

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    expect(result.detail).toBe('renewal_attempt_open');
    expect(mockedPublish).not.toHaveBeenCalled();
  });

  test('message id update SQL cannot rewrite a committed intent', async () => {
    await recordScheduleIntentMessage({
      subscriptionId: SUBSCRIPTION_ID,
      scheduleGeneration: 1,
      dueAt: DUE,
      messageId: 'msg-1',
    });
    const sql = String(
      mockedQuery.mock.calls.find((call) => String(call[0]).includes('message_id = $4'))?.[0]
    );
    expect(sql).toContain("status IN ('pending_publish', 'published')");
    expect(sql).toContain('message_id IS NULL');
  });

  test('a deduplicated response with a different message id is not stored or canceled', async () => {
    intents.set(slotKey(1, DUE), {
      subscription_id: SUBSCRIPTION_ID,
      schedule_generation: 1,
      due_at: DUE,
      intent: 'charge',
      status: 'published',
      message_id: 'msg-dead',
      publish_attempted_at: null,
    });
    mockedHealth.mockResolvedValue('inactive');
    mockedPublish.mockResolvedValue({ messageId: 'msg-other', deduplicated: true });
    const { cancelQStashMessage } = require('../subscription-qstash-client');

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);

    expect(result.detail).toBe('dedup_message_id_mismatch');
    expect([...intents.values()][0]?.message_id).toBe('msg-dead');
    expect(cancelQStashMessage).not.toHaveBeenCalled();
  });

  test('unknown delivery state does not publish a replacement', async () => {
    storedMessage = 'msg-live';
    storedDue = DUE;
    storedIntent = 'charge';
    subscriptionGeneration = 4;
    mockedHealth.mockResolvedValue('unknown');

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, new Date('2026-08-07T12:10:00.000Z'));

    expect(result.status).toBe('unchanged');
    expect(mockedPublish).not.toHaveBeenCalled();
  });

  test('a failed current tick is replaced once at the same generation', async () => {
    storedMessage = 'msg-dead';
    storedDue = DUE;
    storedIntent = 'charge';
    subscriptionGeneration = 4;
    intents.set(slotKey(4, DUE), {
      subscription_id: SUBSCRIPTION_ID,
      schedule_generation: 4,
      due_at: DUE,
      intent: 'charge',
      status: 'published',
      message_id: 'msg-dead',
      publish_attempted_at: null,
    });
    mockedHealth.mockResolvedValue('inactive');
    mockedPublish.mockResolvedValue({ messageId: 'msg-replacement', deduplicated: false });

    const afterDue = new Date('2026-08-07T12:10:00.000Z');
    const first = await syncRenewalSchedule(SUBSCRIPTION_ID, afterDue);

    expect(first.status).toBe('scheduled');
    expect(mockedPublish).toHaveBeenCalledTimes(1);
    expect(mockedPublish.mock.calls[0]?.[0].body.scheduleGeneration).toBe(4);
    expect(String(mockedPublish.mock.calls[0]?.[0].deduplicationId)).toContain('-r-');
    expect(intents.get(slotKey(4, DUE))?.message_id).toBe('msg-replacement');

    mockedHealth.mockResolvedValue('active');
    const second = await syncRenewalSchedule(SUBSCRIPTION_ID, afterDue);
    expect(second.status).toBe('unchanged');
    expect(mockedPublish).toHaveBeenCalledTimes(1);
  });
});

describe('unknown publish after the deduplication window', () => {
  const start = new Date('2026-08-07T12:00:00.000Z');
  const originalDedup = buildRenewalTickDeduplicationId(SUBSCRIPTION_ID, 1, DUE);

  function seedLostMessageId(attemptedAt: Date) {
    intents.set(slotKey(1, DUE), {
      subscription_id: SUBSCRIPTION_ID,
      schedule_generation: 1,
      due_at: DUE,
      intent: 'charge',
      status: 'pending_publish',
      message_id: null,
      publish_attempted_at: attemptedAt,
    });
  }

  test('a successful publish stores the message id', async () => {
    mockedPublish.mockResolvedValue({ messageId: 'msg-saved', deduplicated: false });

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, start);

    expect(result.status).toBe('scheduled');
    expect(mockedPublish).toHaveBeenCalledTimes(1);
    expect(mockedPublish.mock.calls[0]?.[0].deduplicationId).toBe(originalDedup);
    expect([...intents.values()][0]?.message_id).toBe('msg-saved');
  });

  test('a crash before message_id keeps the first attempt time', async () => {
    failMessageRecord = true;
    mockedPublish.mockResolvedValue({ messageId: 'msg-lost', deduplicated: false });

    await expect(syncRenewalSchedule(SUBSCRIPTION_ID, start)).rejects.toThrow(
      'process died before message_id'
    );

    const saved = [...intents.values()][0]!;
    expect(mockedPublish).toHaveBeenCalledTimes(1);
    expect(saved.publish_attempted_at).toEqual(start);
    expect(saved.message_id).toBeNull();
    expect(saved.status).toBe('pending_publish');
    expect(subscriptionGeneration).toBe(0);
    expect(storedMessage).toBeNull();
  });

  test('a retry at 2 minutes reuses the original deduplication id', async () => {
    seedLostMessageId(start);
    const at = new Date(start.getTime() + 2 * 60 * 1000);

    await syncRenewalSchedule(SUBSCRIPTION_ID, at);

    expect(mockedPublish).toHaveBeenCalledTimes(1);
    expect(mockedPublish.mock.calls[0]?.[0].deduplicationId).toBe(originalDedup);
    expect(String(mockedPublish.mock.calls[0]?.[0].deduplicationId)).not.toContain('-r-');
  });

  test('a retry at 9 minutes reuses the original deduplication id', async () => {
    seedLostMessageId(start);
    const at = new Date(start.getTime() + 9 * 60 * 1000);

    await syncRenewalSchedule(SUBSCRIPTION_ID, at);

    expect(mockedPublish).toHaveBeenCalledTimes(1);
    expect(mockedPublish.mock.calls[0]?.[0].deduplicationId).toBe(originalDedup);
  });

  test('a retry 29 seconds before the safety boundary still reuses the original id', async () => {
    seedLostMessageId(start);
    const at = new Date(start.getTime() + QSTASH_UNKNOWN_PUBLISH_REPUBLISH_MS - 1000);

    await syncRenewalSchedule(SUBSCRIPTION_ID, at);

    expect(mockedPublish).toHaveBeenCalledTimes(1);
    expect(mockedPublish.mock.calls[0]?.[0].deduplicationId).toBe(originalDedup);
  });

  test('a retry at the safety boundary does not publish', async () => {
    seedLostMessageId(start);
    const at = new Date(start.getTime() + QSTASH_UNKNOWN_PUBLISH_REPUBLISH_MS);

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, at);

    expect(result.status).toBe('skipped');
    expect(result.detail).toBe('publish_unconfirmed');
    expect(mockedPublish).not.toHaveBeenCalled();
    expect([...intents.values()][0]?.status).toBe('publish_unconfirmed');
    expect(subscriptionGeneration).toBe(0);
    expect(needsSync).toBe(true);
  });

  test('a retry after 10 minutes does not publish or mint another deduplication id', async () => {
    seedLostMessageId(start);
    const at = new Date(start.getTime() + 10 * 60 * 1000);

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, at);

    expect(result.status).toBe('skipped');
    expect(result.detail).toBe('publish_unconfirmed');
    expect(mockedPublish).not.toHaveBeenCalled();
    expect(subscriptionGeneration).toBe(0);
    expect(storedMessage).toBeNull();
    expect(needsSync).toBe(true);
    expect([...intents.values()][0]?.publish_attempted_at).toEqual(start);
  });

  test('recovery does not replace an unknown message and does not keep rewriting it', async () => {
    seedLostMessageId(start);
    const at = new Date(start.getTime() + 11 * 60 * 1000);

    const first = await syncRenewalSchedule(SUBSCRIPTION_ID, at);
    const second = await syncRenewalSchedule(SUBSCRIPTION_ID, new Date(at.getTime() + 60_000));

    expect(first.detail).toBe('publish_unconfirmed');
    expect(second.detail).toBe('publish_unconfirmed');
    expect(mockedPublish).not.toHaveBeenCalled();
    expect(maybeQueueScheduleRecovery).not.toHaveBeenCalled();
    expect([...intents.values()][0]?.status).toBe('publish_unconfirmed');
    expect([...intents.values()][0]?.message_id).toBeNull();
    expect(subscriptionGeneration).toBe(0);
    const cleared = mockedQuery.mock.calls.filter((call) =>
      String(call[0]).includes('renewal_schedule_needs_sync = false')
    );
    expect(cleared).toHaveLength(0);
  });

  test('two parallel syncs after the window do not publish', async () => {
    seedLostMessageId(start);
    const at = new Date(start.getTime() + 11 * 60 * 1000);

    const [first, second] = await Promise.all([
      syncRenewalSchedule(SUBSCRIPTION_ID, at),
      syncRenewalSchedule(SUBSCRIPTION_ID, at),
    ]);

    expect(first.detail).toBe('publish_unconfirmed');
    expect(second.detail).toBe('publish_unconfirmed');
    expect(mockedPublish).not.toHaveBeenCalled();
    expect(intents.size).toBe(1);
    expect([...intents.values()][0]?.message_id).toBeNull();
    expect(subscriptionGeneration).toBe(0);
  });
});

describe('manual resolution of publish_unconfirmed', () => {
  const destination = 'https://example.test/api/internal/subscription-renewal-tick';
  const attemptedAt = new Date('2026-08-07T12:00:00.000Z');

  function seedUnconfirmed() {
    intents.set(slotKey(1, DUE), {
      subscription_id: SUBSCRIPTION_ID,
      schedule_generation: 1,
      due_at: DUE,
      intent: 'charge',
      status: 'publish_unconfirmed',
      message_id: null,
      publish_attempted_at: attemptedAt,
    });
  }

  function candidate(overrides: Partial<UnconfirmedLogCandidate> = {}): UnconfirmedLogCandidate {
    return {
      messageId: 'msg-original',
      subscriptionId: SUBSCRIPTION_ID,
      scheduleGeneration: 1,
      dueAt: DUE.toISOString(),
      destination,
      ...overrides,
    };
  }

  function intentRow() {
    return [...intents.values()][0]!;
  }

  test('a repeated reserve does not delete publish_unconfirmed', async () => {
    seedUnconfirmed();

    const reserved = await reserveScheduleIntent({
      subscriptionId: SUBSCRIPTION_ID,
      scheduleGeneration: 1,
      dueAt: DUE,
      intent: 'charge',
    });

    expect(reserved.status).toBe('publish_unconfirmed');
    expect(reserved.message_id).toBeNull();
    expect(reserved.publish_attempted_at).toEqual(attemptedAt);
    expect(intents.size).toBe(1);
    expect(intentRow().status).toBe('publish_unconfirmed');
  });

  test('sync does not publish publish_unconfirmed, including after the billing due changes', async () => {
    seedUnconfirmed();
    billingDue = new Date('2026-08-08T12:05:00.000Z');

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);

    expect(result.status).toBe('skipped');
    expect(result.detail).toBe('publish_unconfirmed');
    expect(mockedPublish).not.toHaveBeenCalled();
    expect(intents.size).toBe(1);
    expect(intentRow().status).toBe('publish_unconfirmed');
    expect(intentRow().publish_attempted_at).toEqual(attemptedAt);
    expect(subscriptionGeneration).toBe(0);
  });

  test('recovery does not publish an unconfirmed intent', async () => {
    seedUnconfirmed();

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);

    expect(result.detail).toBe('publish_unconfirmed');
    expect(mockedPublish).not.toHaveBeenCalled();
    expect(maybeQueueScheduleRecovery).not.toHaveBeenCalled();
  });

  test('missing CREATED evidence does not allow another publish', async () => {
    seedUnconfirmed();

    const result = await adoptUnconfirmedRenewalMessage({
      subscriptionId: SUBSCRIPTION_ID,
      scheduleGeneration: 1,
      dueAt: DUE,
      candidates: [],
    });

    expect(result.outcome).toBe('rejected');
    if (result.outcome === 'rejected') expect(result.reason).toBe('no_match');
    expect(mockedPublish).not.toHaveBeenCalled();
    expect(intentRow().status).toBe('publish_unconfirmed');
    expect(intentRow().message_id).toBeNull();
  });

  test('a 404 delivery verdict does not allow another publish', async () => {
    seedUnconfirmed();
    mockedHealth.mockResolvedValue('unknown');

    const result = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);

    expect(result.detail).toBe('publish_unconfirmed');
    expect(mockedPublish).not.toHaveBeenCalled();
    expect(mockedHealth).not.toHaveBeenCalled();
    expect(intentRow().status).toBe('publish_unconfirmed');
  });

  test('standard functions cannot delete the intent', async () => {
    seedUnconfirmed();
    const intentSource = require('fs').readFileSync(
      require('path').join(__dirname, '../subscription-renewal-schedule-intent.ts'),
      'utf8'
    ) as string;
    const scheduleSource = require('fs').readFileSync(
      require('path').join(__dirname, '../subscription-renewal-schedule.ts'),
      'utf8'
    ) as string;
    expect(intentSource).not.toMatch(/DELETE\s+FROM\s+subscription_renewal_schedule_intents/i);
    expect(scheduleSource).not.toMatch(/DELETE\s+FROM\s+subscription_renewal_schedule_intents/i);

    await reserveScheduleIntent({
      subscriptionId: SUBSCRIPTION_ID,
      scheduleGeneration: 1,
      dueAt: DUE,
      intent: 'charge',
    });
    await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    await adoptUnconfirmedRenewalMessage({
      subscriptionId: SUBSCRIPTION_ID,
      scheduleGeneration: 1,
      dueAt: DUE,
      candidates: [],
    });

    expect(intents.size).toBe(1);
    expect(intentRow().status).toBe('publish_unconfirmed');
  });

  test('one matching message id is attached and then adopted without a new publish', async () => {
    seedUnconfirmed();

    const result = await adoptUnconfirmedRenewalMessage({
      subscriptionId: SUBSCRIPTION_ID,
      scheduleGeneration: 1,
      dueAt: DUE,
      candidates: [candidate()],
    });

    expect(result.outcome).toBe('attached');
    expect(mockedPublish).not.toHaveBeenCalled();
    expect(intentRow().message_id).toBe('msg-original');
    expect(intentRow().status).toBe('committed');
    expect(intentRow().publish_attempted_at).toEqual(attemptedAt);
    expect(intentRow().schedule_generation).toBe(1);
    expect(storedMessage).toBe('msg-original');
    expect(subscriptionGeneration).toBe(1);
    const paymentWrites = mockedQuery.mock.calls.filter((call) =>
      String(call[0]).includes('subscription_payments')
    );
    expect(paymentWrites).toHaveLength(0);
  });

  test('binding the same message id again does not write a replacement', async () => {
    seedUnconfirmed();
    await adoptUnconfirmedRenewalMessage({
      subscriptionId: SUBSCRIPTION_ID,
      scheduleGeneration: 1,
      dueAt: DUE,
      candidates: [candidate()],
    });
    const bindWrites = () =>
      mockedQuery.mock.calls.filter((call) => {
        const sql = String(call[0]);
        return (
          sql.includes('SET message_id = $4') && sql.includes("status = 'publish_unconfirmed'")
        );
      }).length;
    const writesBefore = bindWrites();

    const again = await adoptUnconfirmedRenewalMessage({
      subscriptionId: SUBSCRIPTION_ID,
      scheduleGeneration: 1,
      dueAt: DUE,
      candidates: [candidate()],
    });

    expect(again.outcome).toBe('already_attached');
    expect(mockedPublish).not.toHaveBeenCalled();
    expect(intentRow().message_id).toBe('msg-original');
    expect(bindWrites()).toBe(writesBefore);
  });

  test('a different message id cannot replace the attached one', async () => {
    seedUnconfirmed();
    await adoptUnconfirmedRenewalMessage({
      subscriptionId: SUBSCRIPTION_ID,
      scheduleGeneration: 1,
      dueAt: DUE,
      candidates: [candidate()],
    });

    const replaced = await adoptUnconfirmedRenewalMessage({
      subscriptionId: SUBSCRIPTION_ID,
      scheduleGeneration: 1,
      dueAt: DUE,
      candidates: [candidate({ messageId: 'msg-other' })],
    });

    expect(replaced).toEqual({ outcome: 'rejected', reason: 'message_id_conflict' });
    expect(intentRow().message_id).toBe('msg-original');
    expect(mockedPublish).not.toHaveBeenCalled();
  });

  test('several matching messages are not attached', async () => {
    seedUnconfirmed();

    const result = await adoptUnconfirmedRenewalMessage({
      subscriptionId: SUBSCRIPTION_ID,
      scheduleGeneration: 1,
      dueAt: DUE,
      candidates: [candidate(), candidate({ messageId: 'msg-other' })],
    });

    expect(result).toEqual({ outcome: 'rejected', reason: 'multiple_matches' });
    expect(intentRow().status).toBe('publish_unconfirmed');
    expect(intentRow().message_id).toBeNull();
    expect(mockedPublish).not.toHaveBeenCalled();
  });

  test('a different subscription id is not attached', async () => {
    seedUnconfirmed();

    const result = await adoptUnconfirmedRenewalMessage({
      subscriptionId: SUBSCRIPTION_ID,
      scheduleGeneration: 1,
      dueAt: DUE,
      candidates: [candidate({ subscriptionId: '22222222-2222-4222-8222-222222222222' })],
    });

    expect(result).toEqual({ outcome: 'rejected', reason: 'subscription_mismatch' });
    expect(intentRow().status).toBe('publish_unconfirmed');
    expect(mockedPublish).not.toHaveBeenCalled();
  });

  test('a different generation or due time is not attached', async () => {
    seedUnconfirmed();

    const generation = await adoptUnconfirmedRenewalMessage({
      subscriptionId: SUBSCRIPTION_ID,
      scheduleGeneration: 1,
      dueAt: DUE,
      candidates: [candidate({ scheduleGeneration: 2 })],
    });
    const due = await adoptUnconfirmedRenewalMessage({
      subscriptionId: SUBSCRIPTION_ID,
      scheduleGeneration: 1,
      dueAt: DUE,
      candidates: [candidate({ dueAt: '2026-08-08T12:05:00.000Z' })],
    });

    expect(generation).toEqual({ outcome: 'rejected', reason: 'generation_mismatch' });
    expect(due).toEqual({ outcome: 'rejected', reason: 'due_mismatch' });
    expect(intentRow().status).toBe('publish_unconfirmed');
    expect(intentRow().message_id).toBeNull();
    expect(mockedPublish).not.toHaveBeenCalled();
  });

  test('repeated sync leaves the uncertain intent unchanged', async () => {
    seedUnconfirmed();
    needsSync = true;

    const first = await syncRenewalSchedule(SUBSCRIPTION_ID, NOW);
    const second = await syncRenewalSchedule(
      SUBSCRIPTION_ID,
      new Date(NOW.getTime() + 60 * 60 * 1000)
    );

    expect(first.detail).toBe('publish_unconfirmed');
    expect(second.detail).toBe('publish_unconfirmed');
    expect(intentRow()).toMatchObject({
      status: 'publish_unconfirmed',
      message_id: null,
      schedule_generation: 1,
      publish_attempted_at: attemptedAt,
    });
    expect(subscriptionGeneration).toBe(0);
    expect(mockedPublish).not.toHaveBeenCalled();
    const cleared = mockedQuery.mock.calls.filter((call) =>
      String(call[0]).includes('renewal_schedule_needs_sync = false')
    );
    expect(cleared).toHaveLength(0);
  });

  test('committing a later generation does not supersede publish_unconfirmed', async () => {
    seedUnconfirmed();
    intents.set(slotKey(2, DUE), {
      subscription_id: SUBSCRIPTION_ID,
      schedule_generation: 2,
      due_at: DUE,
      intent: 'charge',
      status: 'published',
      message_id: 'msg-later',
      publish_attempted_at: attemptedAt,
    });

    await markScheduleIntentCommitted({
      subscriptionId: SUBSCRIPTION_ID,
      scheduleGeneration: 2,
      dueAt: DUE,
    });

    expect(intents.get(slotKey(1, DUE))?.status).toBe('publish_unconfirmed');
    expect(intents.get(slotKey(2, DUE))?.status).toBe('committed');
  });
});
