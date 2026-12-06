import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

jest.mock('../subscription-renewal-recovery-engine', () => ({
  runSubscriptionRenewalRecoveryCycle: jest.fn(),
}));

jest.mock('../subscription-qstash-receiver', () => ({
  verifyQStashSignature: jest.fn(async () => true),
}));

import { runSubscriptionRenewalRecoveryCycle } from '../subscription-renewal-recovery-engine';
import { verifyQStashSignature } from '../subscription-qstash-receiver';
import { processSubscriptionRenewalReconcile } from '../subscription-renewal-reconcile-handler';

const mockedRecovery = runSubscriptionRenewalRecoveryCycle as jest.MockedFunction<
  typeof runSubscriptionRenewalRecoveryCycle
>;
const mockedVerify = verifyQStashSignature as jest.MockedFunction<typeof verifyQStashSignature>;

const ORIGINAL_ENV = { ...process.env };

const PAYMENT_RESULT = {
  examined: 3,
  resolved: 1,
  pending: 2,
  needsReview: 0,
  retryLater: 0,
  errors: 0,
};

const SCHEDULE_RESULT = {
  examined: 5,
  synced: 2,
  cleared: 0,
  unchanged: 3,
  skipped: 0,
  failed: 0,
};

beforeEach(() => {
  jest.clearAllMocks();
  process.env = {
    ...ORIGINAL_ENV,
    SUBSCRIPTION_QSTASH_ENABLED: 'true',
    QSTASH_CURRENT_SIGNING_KEY: 'current',
    QSTASH_NEXT_SIGNING_KEY: 'next',
    PUBLIC_APP_URL: 'https://example.test',
  };
  mockedRecovery.mockResolvedValue({
    paymentReconcile: PAYMENT_RESULT,
    orphanReconcileRan: true,
    scheduleReconcile: SCHEDULE_RESULT,
  });
});

afterEach(() => {
  process.env = ORIGINAL_ENV;
});

describe('processSubscriptionRenewalReconcile', () => {
  test('runs full recovery cycle when signature valid', async () => {
    const now = new Date('2026-08-07T12:00:00.000Z');
    const result = await processSubscriptionRenewalReconcile(
      { body: '{}', headers: { 'upstash-signature': 'sig' } },
      { skipSignatureVerification: false, now }
    );

    expect(mockedVerify).toHaveBeenCalled();
    expect(mockedRecovery).toHaveBeenCalledWith(now, { scheduleLimit: 50 });
    expect(result.ok).toBe(true);
    expect(result.outcome).toBe('reconciled');
    expect(result.payment).toEqual(PAYMENT_RESULT);
    expect(result.schedule).toEqual(SCHEDULE_RESULT);
    expect(result.orphanReconcileRan).toBe(true);
  });

  test('rejects missing signature', async () => {
    const result = await processSubscriptionRenewalReconcile({
      body: '{}',
      headers: {},
    });

    expect(result.statusCode).toBe(401);
    expect(result.payment).toBeNull();
    expect(result.schedule).toBeNull();
    expect(mockedRecovery).not.toHaveBeenCalled();
  });

  test('returns disabled when QStash flag off', async () => {
    delete process.env.SUBSCRIPTION_QSTASH_ENABLED;

    const result = await processSubscriptionRenewalReconcile(
      { body: '{}', headers: { 'upstash-signature': 'sig' } },
      { skipSignatureVerification: true }
    );

    expect(result.statusCode).toBe(503);
    expect(result.outcome).toBe('disabled');
    expect(mockedRecovery).not.toHaveBeenCalled();
  });
});
