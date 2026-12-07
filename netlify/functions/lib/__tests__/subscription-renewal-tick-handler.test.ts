import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

jest.mock('@upstash/qstash', () => ({
  Receiver: jest.fn().mockImplementation(() => ({
    verify: jest.fn(async () => true),
  })),
}));

jest.mock('../subscription-renewal-engine', () => ({
  attemptRenewalChargeForSubscription: jest.fn(async () => 'skipped'),
  reconcileRenewalClaimBlockers: jest.fn(async () => {}),
}));

jest.mock('../subscription-renewal-fulfillment', () => ({
  applySubscriptionPeriodEnded: jest.fn(async () => null),
}));

jest.mock('../subscription-renewal-schedule', () => ({
  loadSubscriptionScheduleRow: jest.fn(),
  awaitRenewalScheduleSync: jest.fn(async () => ({ status: 'scheduled' })),
  queueRenewalScheduleSync: jest.fn(),
  repairLaggingTickScheduleMetadata: jest.fn(async () => 'still_misaligned'),
  resolveRenewalScheduleTarget: jest.fn(
    (row: {
      payment_method_id?: string | null;
      next_charge_at?: Date | null;
      expires_at?: Date | null;
    }) => {
      if (!row.payment_method_id?.trim()) return null;
      const due = row.next_charge_at ?? row.expires_at;
      if (!due) return null;
      return { intent: 'charge' as const, dueAt: due instanceof Date ? due : new Date(due) };
    }
  ),
}));

import { attemptRenewalChargeForSubscription } from '../subscription-renewal-engine';
import { applySubscriptionPeriodEnded } from '../subscription-renewal-fulfillment';
import {
  awaitRenewalScheduleSync,
  loadSubscriptionScheduleRow,
  queueRenewalScheduleSync,
} from '../subscription-renewal-schedule';
import {
  parseRenewalTickPayload,
  processSubscriptionRenewalTick,
} from '../subscription-renewal-tick-handler';

const mockedLoad = loadSubscriptionScheduleRow as jest.MockedFunction<
  typeof loadSubscriptionScheduleRow
>;
const mockedCharge = attemptRenewalChargeForSubscription as jest.MockedFunction<
  typeof attemptRenewalChargeForSubscription
>;
const mockedPeriodEnd = applySubscriptionPeriodEnded as jest.MockedFunction<
  typeof applySubscriptionPeriodEnded
>;

const SUBSCRIPTION_ID = '11111111-1111-4111-8111-111111111111';
const ORIGINAL_ENV = { ...process.env };

function payload(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    subscriptionId: SUBSCRIPTION_ID,
    scheduleGeneration: 3,
    intent: 'charge',
    dueAt: '2026-08-07T12:05:00.000Z',
    ...overrides,
  });
}

function scheduleRow(overrides: Record<string, unknown> = {}) {
  return {
    id: SUBSCRIPTION_ID,
    user_id: '22222222-2222-4222-8222-222222222222',
    status: 'active',
    payment_method_id: 'pm-1',
    next_charge_at: new Date('2026-08-07T12:05:00.000Z'),
    expires_at: new Date('2026-08-07T12:05:00.000Z'),
    renewal_schedule_message_id: 'msg-1',
    renewal_schedule_due_at: new Date('2026-08-07T12:05:00.000Z'),
    renewal_schedule_intent: 'charge' as const,
    renewal_schedule_generation: 3,
    renewal_schedule_needs_sync: false,
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  process.env = {
    ...ORIGINAL_ENV,
    SUBSCRIPTION_QSTASH_ENABLED: 'true',
    QSTASH_CURRENT_SIGNING_KEY: 'current',
    QSTASH_NEXT_SIGNING_KEY: 'next',
    PUBLIC_APP_URL: 'https://example.test',
  };
  delete process.env.SUBSCRIPTION_QSTASH_TICK_LIVE;
});

afterEach(() => {
  process.env = ORIGINAL_ENV;
});

describe('parseRenewalTickPayload', () => {
  test('parses valid payload', () => {
    const parsed = parseRenewalTickPayload(payload());
    expect(parsed?.subscriptionId).toBe(SUBSCRIPTION_ID);
    expect(parsed?.scheduleGeneration).toBe(3);
  });
});

describe('processSubscriptionRenewalTick', () => {
  test('rejects stale schedule_generation without charging when payload is behind DB', async () => {
    mockedLoad.mockResolvedValueOnce(scheduleRow({ renewal_schedule_generation: 4 }));

    const result = await processSubscriptionRenewalTick(
      { body: payload(), headers: { 'upstash-signature': 'sig' } },
      { skipSignatureVerification: true }
    );

    expect(result.outcome).toBe('stale_generation');
    expect(result.statusCode).toBe(200);
    expect(mockedCharge).not.toHaveBeenCalled();
  });

  test('shadow mode does not charge', async () => {
    mockedLoad.mockResolvedValueOnce(scheduleRow());

    const result = await processSubscriptionRenewalTick(
      { body: payload(), headers: {} },
      { skipSignatureVerification: true }
    );

    expect(result.outcome).toBe('shadow');
    expect(result.mode).toBe('shadow');
    expect(mockedCharge).not.toHaveBeenCalled();
  });

  test('live mode calls attemptRenewalChargeForSubscription once', async () => {
    process.env.SUBSCRIPTION_QSTASH_TICK_LIVE = 'true';
    const row = scheduleRow();
    mockedLoad.mockResolvedValueOnce(row);
    mockedLoad.mockResolvedValueOnce(row);
    mockedCharge.mockResolvedValueOnce('skipped');

    const result = await processSubscriptionRenewalTick(
      { body: payload(), headers: {} },
      { skipSignatureVerification: true, now: new Date('2026-08-07T12:05:01.000Z') }
    );

    expect(result.mode).toBe('live');
    expect(mockedCharge).toHaveBeenCalledWith(SUBSCRIPTION_ID, expect.any(Date));
    expect(result.outcome).toBe('charge_skipped');
    expect(awaitRenewalScheduleSync).not.toHaveBeenCalled();
  });

  test('live skipped awaits sync when billing target changes after charge', async () => {
    process.env.SUBSCRIPTION_QSTASH_TICK_LIVE = 'true';
    mockedLoad.mockResolvedValueOnce(scheduleRow());
    mockedLoad.mockResolvedValueOnce(
      scheduleRow({ payment_method_id: null, next_charge_at: null })
    );
    mockedCharge.mockResolvedValueOnce('skipped');

    await processSubscriptionRenewalTick(
      { body: payload(), headers: {} },
      { skipSignatureVerification: true, now: new Date('2026-08-07T12:05:01.000Z') }
    );

    expect(awaitRenewalScheduleSync).toHaveBeenCalledWith(SUBSCRIPTION_ID);
  });

  test('live charge attempted awaits schedule sync before returning', async () => {
    process.env.SUBSCRIPTION_QSTASH_TICK_LIVE = 'true';
    const row = scheduleRow();
    mockedLoad.mockResolvedValueOnce(row);
    mockedLoad.mockResolvedValueOnce(row);
    mockedCharge.mockResolvedValueOnce('attempted');

    const result = await processSubscriptionRenewalTick(
      { body: payload(), headers: {} },
      { skipSignatureVerification: true, now: new Date('2026-08-07T12:05:01.000Z') }
    );

    expect(result.outcome).toBe('charge_attempted');
    expect(awaitRenewalScheduleSync).toHaveBeenCalledWith(SUBSCRIPTION_ID);
  });

  test('live charge_error does not queue schedule sync', async () => {
    process.env.SUBSCRIPTION_QSTASH_TICK_LIVE = 'true';
    mockedLoad.mockResolvedValueOnce(scheduleRow());
    mockedCharge.mockResolvedValueOnce('error');

    const result = await processSubscriptionRenewalTick(
      { body: payload(), headers: {} },
      { skipSignatureVerification: true, now: new Date('2026-08-07T12:05:01.000Z') }
    );

    expect(result.statusCode).toBe(500);
    expect(awaitRenewalScheduleSync).not.toHaveBeenCalled();
  });

  test('rejects cancelled subscription shape for charge intent', async () => {
    mockedLoad.mockResolvedValueOnce(
      scheduleRow({ status: 'cancel_at_period_end', renewal_schedule_intent: 'charge' })
    );

    const result = await processSubscriptionRenewalTick(
      { body: payload({ intent: 'charge' }), headers: {} },
      { skipSignatureVerification: true }
    );

    expect(result.outcome).toBe('ineligible_status');
    expect(mockedCharge).not.toHaveBeenCalled();
  });

  test('period_end shadow does not mutate', async () => {
    mockedLoad.mockResolvedValueOnce(
      scheduleRow({
        status: 'cancel_at_period_end',
        renewal_schedule_intent: 'period_end',
        payment_method_id: 'pm-1',
        next_charge_at: null,
      })
    );

    const result = await processSubscriptionRenewalTick(
      {
        body: payload({ intent: 'period_end', dueAt: '2026-08-07T12:05:00.000Z' }),
        headers: {},
      },
      { skipSignatureVerification: true }
    );

    expect(result.outcome).toBe('shadow');
    expect(mockedPeriodEnd).not.toHaveBeenCalled();
  });

  test('accepts dueAt within one second tolerance', async () => {
    mockedLoad.mockResolvedValueOnce(
      scheduleRow({
        renewal_schedule_due_at: new Date('2026-08-07T12:05:00.300Z'),
      })
    );

    const result = await processSubscriptionRenewalTick(
      {
        body: payload({ dueAt: '2026-08-07T12:05:00.800Z' }),
        headers: {},
      },
      { skipSignatureVerification: true }
    );

    expect(result.outcome).toBe('shadow');
    expect(result.outcome).not.toBe('stale_due_at');
  });

  test('returns unauthorized without signature header', async () => {
    const result = await processSubscriptionRenewalTick({
      body: payload(),
      headers: {},
    });

    expect(result.outcome).toBe('unauthorized');
    expect(mockedCharge).not.toHaveBeenCalled();
  });
});
