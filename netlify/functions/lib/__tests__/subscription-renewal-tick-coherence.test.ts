import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

jest.mock('@upstash/qstash', () => ({
  Receiver: jest.fn().mockImplementation(() => ({
    verify: jest.fn(async () => true),
  })),
}));

jest.mock('../subscription-renewal-fulfillment', () => ({
  applySubscriptionPeriodEnded: jest.fn(async () => null),
}));

jest.mock('../subscription-renewal-engine', () => ({
  attemptRenewalChargeForSubscription: jest.fn(async () => 'skipped'),
  reconcileRenewalClaimBlockers: jest.fn(async () => {}),
}));

const repairMock = jest.fn<() => Promise<string>>(async () => 'still_misaligned');

jest.mock('../subscription-renewal-schedule', () => ({
  loadSubscriptionScheduleRow: jest.fn(),
  awaitRenewalScheduleSync: jest.fn(async () => ({ status: 'scheduled' })),
  queueRenewalScheduleSync: jest.fn(),
  repairLaggingTickScheduleMetadata: (...args: unknown[]) => repairMock(...args),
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
import { loadSubscriptionScheduleRow } from '../subscription-renewal-schedule';
import { processSubscriptionRenewalTick } from '../subscription-renewal-tick-handler';

const mockedLoad = loadSubscriptionScheduleRow as jest.MockedFunction<
  typeof loadSubscriptionScheduleRow
>;
const mockedCharge = attemptRenewalChargeForSubscription as jest.MockedFunction<
  typeof attemptRenewalChargeForSubscription
>;

const SUBSCRIPTION_ID = '11111111-1111-4111-8111-111111111111';
const DUE = '2026-08-07T12:05:00.000Z';
const ORIGINAL_ENV = { ...process.env };

function payload(gen: number) {
  return JSON.stringify({
    subscriptionId: SUBSCRIPTION_ID,
    scheduleGeneration: gen,
    intent: 'charge',
    dueAt: DUE,
  });
}

function row(gen: number) {
  return {
    id: SUBSCRIPTION_ID,
    user_id: '22222222-2222-4222-8222-222222222222',
    status: 'active',
    payment_method_id: 'pm-1',
    next_charge_at: new Date(DUE),
    expires_at: new Date(DUE),
    renewal_schedule_message_id: 'msg-1',
    renewal_schedule_due_at: new Date(DUE),
    renewal_schedule_intent: 'charge' as const,
    renewal_schedule_generation: gen,
    renewal_schedule_needs_sync: false,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  process.env = {
    ...ORIGINAL_ENV,
    SUBSCRIPTION_QSTASH_ENABLED: 'true',
    SUBSCRIPTION_QSTASH_TICK_LIVE: 'true',
    PUBLIC_APP_URL: 'https://example.test',
  };
  repairMock.mockResolvedValue('still_misaligned');
});

afterEach(() => {
  process.env = ORIGINAL_ENV;
});

describe('processSubscriptionRenewalTick schedule coherence', () => {
  test('returns 503 when charge due but metadata still misaligned after repair', async () => {
    mockedLoad.mockResolvedValue(row(3));

    const result = await processSubscriptionRenewalTick(
      {
        body: payload(4),
        headers: { 'upstash-message-id': 'msg-g4' },
      },
      { skipSignatureVerification: true, now: new Date('2026-08-07T12:05:02.000Z') }
    );

    expect(result.statusCode).toBe(503);
    expect(result.outcome).toBe('schedule_metadata_out_of_sync');
    expect(mockedCharge).not.toHaveBeenCalled();
    expect(repairMock).toHaveBeenCalled();
  });

  test('returns 200 stale_generation without charge when payload generation is behind DB', async () => {
    mockedLoad.mockResolvedValue(row(5));

    const result = await processSubscriptionRenewalTick(
      {
        body: payload(4),
        headers: { 'upstash-message-id': 'msg-g4-redeliver' },
      },
      { skipSignatureVerification: true, now: new Date('2026-08-07T12:05:02.000Z') }
    );

    expect(result.statusCode).toBe(200);
    expect(result.outcome).toBe('stale_generation');
    expect(mockedCharge).not.toHaveBeenCalled();
    expect(repairMock).toHaveBeenCalled();
  });

  test('charges after adopt repair aligns DB to payload generation', async () => {
    repairMock.mockResolvedValueOnce('adopted');
    mockedLoad
      .mockResolvedValueOnce(row(3))
      .mockResolvedValueOnce(row(4))
      .mockResolvedValueOnce(row(4));
    mockedCharge.mockResolvedValueOnce('attempted');

    const result = await processSubscriptionRenewalTick(
      {
        body: payload(4),
        headers: { 'upstash-message-id': 'msg-g4' },
      },
      { skipSignatureVerification: true, now: new Date('2026-08-07T12:05:02.000Z') }
    );

    expect(result.outcome).toBe('charge_attempted');
    expect(mockedCharge).toHaveBeenCalledTimes(1);
  });
});
