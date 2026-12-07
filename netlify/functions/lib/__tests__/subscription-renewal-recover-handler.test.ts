import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

jest.mock('../subscription-billing', () => ({
  getRenewalAttemptForReconciliation: jest.fn(),
  markRenewalAttemptNeedsReview: jest.fn(async () => undefined),
}));

jest.mock('../subscription-qstash-receiver', () => ({
  verifyQStashSignature: jest.fn(async () => true),
}));

jest.mock('../subscription-renewal-reconcile', () => ({
  reconcileOneRenewalAttempt: jest.fn(),
}));

jest.mock('../subscription-renewal-schedule-reconcile', () => ({
  subscriptionScheduleNeedsRepairAsync: jest.fn(),
}));

jest.mock('../subscription-renewal-schedule', () => ({
  loadSubscriptionScheduleRow: jest.fn(),
  syncRenewalSchedule: jest.fn(),
}));

jest.mock('../subscription-renewal-recovery-publish', () => ({
  maybeQueuePaymentRecovery: jest.fn(),
}));

jest.mock('../subscription-renewal-recovery-attempt', () => ({
  PAYMENT_RECOVERY_MAX_ATTEMPTS: 10,
  readPaymentRecoveryAttempt: (raw: unknown) => {
    if (raw != null && typeof raw === 'object' && 'renewalRecoveryAttempt' in raw) {
      const value = (raw as { renewalRecoveryAttempt: unknown }).renewalRecoveryAttempt;
      return typeof value === 'number' ? value : 0;
    }
    return 0;
  },
}));

import {
  getRenewalAttemptForReconciliation,
  markRenewalAttemptNeedsReview,
} from '../subscription-billing';
import { maybeQueuePaymentRecovery } from '../subscription-renewal-recovery-publish';
import {
  isValidUuid,
  parseRenewalRecoveryPayload,
  processSubscriptionRenewalRecover,
} from '../subscription-renewal-recover-handler';
import { reconcileOneRenewalAttempt } from '../subscription-renewal-reconcile';
import { loadSubscriptionScheduleRow, syncRenewalSchedule } from '../subscription-renewal-schedule';
import { subscriptionScheduleNeedsRepairAsync } from '../subscription-renewal-schedule-reconcile';
import { PAYMENT_RECOVERY_MAX_ATTEMPTS } from '../subscription-renewal-recovery-attempt';

const PAYMENT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SUBSCRIPTION_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const USER_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function paymentBody(attempt: number, reason = 'retry_later') {
  return JSON.stringify({
    kind: 'payment',
    subscriptionPaymentId: PAYMENT_ID,
    reason,
    recoveryAttempt: attempt,
  });
}

const mockedGetAttempt = getRenewalAttemptForReconciliation as jest.MockedFunction<
  typeof getRenewalAttemptForReconciliation
>;
const mockedReconcile = reconcileOneRenewalAttempt as jest.MockedFunction<
  typeof reconcileOneRenewalAttempt
>;
const mockedNeedsRepair = subscriptionScheduleNeedsRepairAsync as jest.MockedFunction<
  typeof subscriptionScheduleNeedsRepairAsync
>;
const mockedLoadSchedule = loadSubscriptionScheduleRow as jest.MockedFunction<
  typeof loadSubscriptionScheduleRow
>;
const mockedSync = syncRenewalSchedule as jest.MockedFunction<typeof syncRenewalSchedule>;
const mockedQueuePayment = maybeQueuePaymentRecovery as jest.MockedFunction<
  typeof maybeQueuePaymentRecovery
>;

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  jest.clearAllMocks();
  process.env = {
    ...ORIGINAL_ENV,
    SUBSCRIPTION_QSTASH_ENABLED: 'true',
    QSTASH_CURRENT_SIGNING_KEY: 'current',
    PUBLIC_APP_URL: 'https://example.test',
  };
});

afterEach(() => {
  process.env = ORIGINAL_ENV;
});

describe('parseRenewalRecoveryPayload', () => {
  test('accepts payment kind with UUID and recoveryAttempt', () => {
    const payload = parseRenewalRecoveryPayload(paymentBody(1, 'provider_id_use_get'));
    expect(payload?.kind).toBe('payment');
    expect(payload?.recoveryAttempt).toBe(1);
  });

  test('rejects payment without recoveryAttempt', () => {
    expect(
      parseRenewalRecoveryPayload(
        JSON.stringify({ kind: 'payment', subscriptionPaymentId: PAYMENT_ID })
      )
    ).toBeNull();
  });
});

describe('processSubscriptionRenewalRecover', () => {
  test('rejects missing signature', async () => {
    const result = await processSubscriptionRenewalRecover({
      body: paymentBody(1),
      headers: {},
    });
    expect(result.statusCode).toBe(401);
    expect(mockedReconcile).not.toHaveBeenCalled();
  });

  test('noop when stored recovery attempt mismatches payload', async () => {
    mockedGetAttempt.mockResolvedValueOnce({
      id: PAYMENT_ID,
      user_id: USER_ID,
      subscription_id: SUBSCRIPTION_ID,
      provider_payment_id: null,
      first_post_at: new Date('2026-08-07T10:00:00.000Z'),
      status: 'pending',
      dispatch_phase: null,
      raw_last_event: { renewalRecoveryAttempt: 2 },
    });

    const result = await processSubscriptionRenewalRecover(
      { body: paymentBody(1), headers: { 'upstash-signature': 'sig' } },
      { skipSignatureVerification: true, now: new Date('2026-08-07T12:00:00.000Z') }
    );

    expect(result.outcome).toBe('noop');
    expect(mockedReconcile).not.toHaveBeenCalled();
  });

  test('payment noop marks needs_review when idempotence window expired', async () => {
    mockedGetAttempt.mockResolvedValueOnce({
      id: PAYMENT_ID,
      user_id: USER_ID,
      subscription_id: SUBSCRIPTION_ID,
      provider_payment_id: null,
      first_post_at: new Date('2020-01-01T00:00:00.000Z'),
      status: 'pending',
      dispatch_phase: null,
      raw_last_event: { renewalRecoveryAttempt: 1 },
    });

    const result = await processSubscriptionRenewalRecover(
      { body: paymentBody(1), headers: { 'upstash-signature': 'sig' } },
      { skipSignatureVerification: true, now: new Date('2026-01-01T00:00:00.000Z') }
    );

    expect(result.outcome).toBe('noop');
    expect(markRenewalAttemptNeedsReview).toHaveBeenCalledWith(PAYMENT_ID, USER_ID);
    expect(mockedReconcile).not.toHaveBeenCalled();
    expect(mockedQueuePayment).not.toHaveBeenCalled();
  });

  test('invokes reconcileOneRenewalAttempt when attempt matches storage', async () => {
    mockedGetAttempt.mockResolvedValueOnce({
      id: PAYMENT_ID,
      user_id: USER_ID,
      subscription_id: SUBSCRIPTION_ID,
      provider_payment_id: null,
      first_post_at: new Date('2026-08-07T10:00:00.000Z'),
      status: 'pending',
      dispatch_phase: null,
      raw_last_event: { renewalRecoveryAttempt: 1 },
    });
    mockedReconcile.mockResolvedValueOnce('resolved');

    const result = await processSubscriptionRenewalRecover(
      { body: paymentBody(1), headers: { 'upstash-signature': 'sig' } },
      { skipSignatureVerification: true, now: new Date('2026-08-07T12:00:00.000Z') }
    );

    expect(mockedReconcile).toHaveBeenCalledTimes(1);
    expect(result.outcome).toBe('payment_recovered');
  });

  test('schedules follow-up recovery on retry_later before limit', async () => {
    mockedGetAttempt.mockResolvedValueOnce({
      id: PAYMENT_ID,
      user_id: USER_ID,
      subscription_id: SUBSCRIPTION_ID,
      provider_payment_id: 'yk-1',
      first_post_at: new Date('2026-08-07T10:00:00.000Z'),
      status: 'pending',
      dispatch_phase: null,
      raw_last_event: { renewalRecoveryAttempt: 3 },
    });
    mockedReconcile.mockResolvedValueOnce('retry_later');

    const result = await processSubscriptionRenewalRecover(
      { body: paymentBody(3), headers: { 'upstash-signature': 'sig' } },
      { skipSignatureVerification: true, now: new Date('2026-08-07T12:00:00.000Z') }
    );

    expect(result.outcome).toBe('payment_retry_scheduled');
    expect(mockedQueuePayment).toHaveBeenCalledWith(PAYMENT_ID, USER_ID, 'retry_later');
    expect(markRenewalAttemptNeedsReview).not.toHaveBeenCalled();
  });

  test('schedule recovery keeps publish_unconfirmed instead of publishing', async () => {
    mockedLoadSchedule.mockResolvedValue({
      id: SUBSCRIPTION_ID,
      renewal_schedule_needs_sync: true,
    } as never);
    mockedNeedsRepair.mockResolvedValue(true);
    mockedSync.mockResolvedValue({ status: 'skipped', detail: 'publish_unconfirmed' });

    const result = await processSubscriptionRenewalRecover(
      {
        body: JSON.stringify({
          kind: 'schedule',
          subscriptionId: SUBSCRIPTION_ID,
          reason: 'queue_exhausted',
        }),
        headers: { 'upstash-signature': 'sig' },
      },
      { skipSignatureVerification: true, now: new Date('2026-08-07T12:00:00.000Z') }
    );

    expect(result.outcome).toBe('schedule_skipped');
    expect(mockedSync).toHaveBeenCalledTimes(1);
    expect(mockedQueuePayment).not.toHaveBeenCalled();
  });

  test('stops publishing after max attempts without needs_review', async () => {
    mockedGetAttempt.mockResolvedValueOnce({
      id: PAYMENT_ID,
      user_id: USER_ID,
      subscription_id: SUBSCRIPTION_ID,
      provider_payment_id: 'yk-1',
      first_post_at: new Date('2026-08-07T10:00:00.000Z'),
      status: 'pending',
      dispatch_phase: null,
      raw_last_event: { renewalRecoveryAttempt: PAYMENT_RECOVERY_MAX_ATTEMPTS },
    });
    mockedReconcile.mockResolvedValueOnce('retry_later');

    const result = await processSubscriptionRenewalRecover(
      {
        body: paymentBody(PAYMENT_RECOVERY_MAX_ATTEMPTS),
        headers: { 'upstash-signature': 'sig' },
      },
      { skipSignatureVerification: true, now: new Date('2026-08-07T12:00:00.000Z') }
    );

    expect(result.outcome).toBe('payment_recovery_exhausted');
    expect(mockedQueuePayment).not.toHaveBeenCalled();
    expect(markRenewalAttemptNeedsReview).not.toHaveBeenCalled();
  });
});

describe('isValidUuid', () => {
  test('validates v4-style ids', () => {
    expect(isValidUuid(PAYMENT_ID)).toBe(true);
    expect(isValidUuid('short')).toBe(false);
  });
});
