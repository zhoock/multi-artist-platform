import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

jest.mock('../subscription-qstash-client', () => ({
  publishRenewalRecoveryMessage: jest.fn(async () => ({
    status: 'published',
    messageId: 'recover-msg',
    deduplicated: false,
  })),
}));

jest.mock('../subscription-renewal-recovery-attempt', () => ({
  PAYMENT_RECOVERY_MAX_ATTEMPTS: 10,
  paymentRecoveryBackoffSec: jest.fn((attempt: number) => {
    if (attempt <= 1) return 60;
    if (attempt === 2) return 300;
    return 900;
  }),
  reservePaymentRecoveryAttempt: jest.fn(),
  releasePaymentRecoveryAttempt: jest.fn(async () => 'released'),
}));

import { publishRenewalRecoveryMessage } from '../subscription-qstash-client';
import { reservePaymentRecoveryAttempt } from '../subscription-renewal-recovery-attempt';
import {
  maybeQueuePaymentRecovery,
  maybeQueueScheduleRecovery,
} from '../subscription-renewal-recovery-publish';

const mockedPublish = publishRenewalRecoveryMessage as jest.MockedFunction<
  typeof publishRenewalRecoveryMessage
>;
const mockedReserve = reservePaymentRecoveryAttempt as jest.MockedFunction<
  typeof reservePaymentRecoveryAttempt
>;

const PAYMENT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const SUBSCRIPTION_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  jest.clearAllMocks();
  process.env = { ...ORIGINAL_ENV, SUBSCRIPTION_QSTASH_ENABLED: 'true' };
  mockedReserve.mockResolvedValue({ reserved: true, attempt: 1 });
});

afterEach(() => {
  process.env = ORIGINAL_ENV;
});

describe('maybeQueuePaymentRecovery', () => {
  test('publishes with shared attempt counter regardless of reason', async () => {
    mockedReserve.mockResolvedValueOnce({ reserved: true, attempt: 3 });
    maybeQueuePaymentRecovery(PAYMENT_ID, USER_ID, 'provider_id_use_get');
    await new Promise((r) => setTimeout(r, 0));

    expect(mockedReserve).toHaveBeenCalledWith(PAYMENT_ID, USER_ID);
    expect(mockedPublish).toHaveBeenCalledWith(
      expect.objectContaining({
        deduplicationId: `recover-payment-${PAYMENT_ID}-attempt-3`,
        body: expect.objectContaining({
          kind: 'payment',
          subscriptionPaymentId: PAYMENT_ID,
          reason: 'provider_id_use_get',
          recoveryAttempt: 3,
        }),
        notBeforeOffsetSec: 900,
      })
    );
  });

  test('different reason still uses same reserve path (no bypass)', async () => {
    maybeQueuePaymentRecovery(PAYMENT_ID, USER_ID, 'retry_later');
    await new Promise((r) => setTimeout(r, 0));
    maybeQueuePaymentRecovery(PAYMENT_ID, USER_ID, 'post_provider_error');
    await new Promise((r) => setTimeout(r, 0));
    expect(mockedReserve).toHaveBeenCalledTimes(2);
    expect(mockedReserve).toHaveBeenNthCalledWith(1, PAYMENT_ID, USER_ID);
    expect(mockedReserve).toHaveBeenNthCalledWith(2, PAYMENT_ID, USER_ID);
  });

  test('does not publish when reserve rejects after limit', async () => {
    mockedReserve.mockResolvedValueOnce({ reserved: false });
    maybeQueuePaymentRecovery(PAYMENT_ID, USER_ID, 'retry_later');
    await new Promise((r) => setTimeout(r, 0));
    expect(mockedPublish).not.toHaveBeenCalled();
  });

  test('does not publish when QStash disabled', async () => {
    delete process.env.SUBSCRIPTION_QSTASH_ENABLED;
    maybeQueuePaymentRecovery(PAYMENT_ID, USER_ID, 'retry_later');
    await new Promise((r) => setTimeout(r, 0));
    expect(mockedReserve).not.toHaveBeenCalled();
  });
});

describe('maybeQueueScheduleRecovery', () => {
  test('uses dedup suffix for persist failures', async () => {
    maybeQueueScheduleRecovery(SUBSCRIPTION_ID, 'persist_retry_failed', {
      dedupSuffix: 'g4',
    });
    await new Promise((r) => setTimeout(r, 0));

    expect(mockedPublish).toHaveBeenCalledWith(
      expect.objectContaining({
        deduplicationId: `recover-schedule-${SUBSCRIPTION_ID}-g4`,
      })
    );
  });
});
