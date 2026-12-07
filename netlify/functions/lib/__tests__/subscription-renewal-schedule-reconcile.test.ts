import { beforeEach, describe, expect, jest, test } from '@jest/globals';

jest.mock('../db', () => ({
  query: jest.fn(),
  isMissingRelationError: jest.fn(() => false),
  isMissingColumnError: jest.fn(() => false),
}));

jest.mock('../subscription-feature-flag', () => ({
  isSubscriptionAutoRenewEnabled: jest.fn(() => true),
}));

jest.mock('../subscription-qstash-flags', () => ({
  isSubscriptionQStashScheduleEnabled: jest.fn(() => true),
}));

jest.mock('../subscription-qstash-client', () => ({
  isRenewalScheduleMessageInactive: jest.fn(async () => false),
}));

jest.mock('../subscription-renewal-schedule', () => {
  const actual = jest.requireActual('../subscription-renewal-schedule') as Record<string, unknown>;
  return {
    loadSubscriptionScheduleRow: jest.fn(),
    resolveRenewalScheduleTarget: actual.resolveRenewalScheduleTarget,
    scheduleMatchesTarget: actual.scheduleMatchesTarget,
    syncRenewalSchedule: jest.fn(),
  };
});

import { query } from '../db';
import { loadSubscriptionScheduleRow, syncRenewalSchedule } from '../subscription-renewal-schedule';
import { isRenewalScheduleMessageInactive } from '../subscription-qstash-client';
import {
  reconcileSubscriptionRenewalSchedules,
  subscriptionScheduleNeedsRepair,
  subscriptionScheduleNeedsRepairAsync,
} from '../subscription-renewal-schedule-reconcile';

const mockedQuery = query as jest.MockedFunction<typeof query>;
const mockedLoad = loadSubscriptionScheduleRow as jest.MockedFunction<
  typeof loadSubscriptionScheduleRow
>;
const mockedSync = syncRenewalSchedule as jest.MockedFunction<typeof syncRenewalSchedule>;

const SUBSCRIPTION_ID = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  jest.clearAllMocks();
});

const mockedInactive = isRenewalScheduleMessageInactive as jest.MockedFunction<
  typeof isRenewalScheduleMessageInactive
>;

describe('subscriptionScheduleNeedsRepairAsync', () => {
  test('repairs when tick health reports the stored message inactive', async () => {
    mockedInactive.mockResolvedValueOnce(true);
    const row = {
      id: SUBSCRIPTION_ID,
      user_id: 'u',
      status: 'active' as const,
      payment_method_id: 'pm',
      next_charge_at: new Date('2026-08-07T12:05:00.000Z'),
      expires_at: new Date('2026-08-07T12:05:00.000Z'),
      renewal_schedule_message_id: 'msg-delivered',
      renewal_schedule_due_at: new Date('2026-08-07T12:05:00.000Z'),
      renewal_schedule_intent: 'charge' as const,
      renewal_schedule_generation: 1,
      renewal_schedule_needs_sync: false,
    };
    expect(subscriptionScheduleNeedsRepair(row)).toBe(false);
    await expect(subscriptionScheduleNeedsRepairAsync(row)).resolves.toBe(true);
  });
});

describe('subscriptionScheduleNeedsRepair', () => {
  test('needs_sync flag always repairs', () => {
    const needs = subscriptionScheduleNeedsRepair({
      id: SUBSCRIPTION_ID,
      user_id: 'u',
      status: 'active',
      payment_method_id: 'pm',
      next_charge_at: new Date('2026-08-07T12:05:00.000Z'),
      expires_at: new Date('2026-08-07T12:05:00.000Z'),
      renewal_schedule_message_id: 'msg',
      renewal_schedule_due_at: new Date('2026-08-07T12:05:00.000Z'),
      renewal_schedule_intent: 'charge',
      renewal_schedule_generation: 1,
      renewal_schedule_needs_sync: true,
    });
    expect(needs).toBe(true);
  });
});

describe('reconcileSubscriptionRenewalSchedules', () => {
  test('invokes syncRenewalSchedule for loaded candidates', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: SUBSCRIPTION_ID }] });

    mockedLoad.mockResolvedValueOnce({
      id: SUBSCRIPTION_ID,
      user_id: 'u',
      status: 'active',
      payment_method_id: 'pm',
      next_charge_at: new Date('2026-08-07T12:05:00.000Z'),
      expires_at: new Date('2026-08-07T12:05:00.000Z'),
      renewal_schedule_message_id: null,
      renewal_schedule_due_at: null,
      renewal_schedule_intent: null,
      renewal_schedule_generation: 0,
      renewal_schedule_needs_sync: true,
    });
    mockedSync.mockResolvedValueOnce({ status: 'scheduled' });

    const result = await reconcileSubscriptionRenewalSchedules(10);
    expect(result.synced).toBe(1);
    expect(mockedSync).toHaveBeenCalledWith(SUBSCRIPTION_ID, expect.any(Date));
  });
});
