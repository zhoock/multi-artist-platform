import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

const publishJSON = jest.fn(async () => ({ messageId: 'm1', deduplicated: false }));

jest.mock('@upstash/qstash', () => ({
  Client: jest.fn().mockImplementation(() => ({
    publishJSON,
  })),
}));

import {
  classifyQStashRecoveryPublishError,
  publishRenewalRecoveryMessage,
  resolveSubscriptionRenewalRecoverUrl,
  resetQStashClientForTests,
} from '../subscription-qstash-client';

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  resetQStashClientForTests();
  jest.clearAllMocks();
  process.env = {
    ...ORIGINAL_ENV,
    QSTASH_TOKEN: 'token',
    PUBLIC_APP_URL: 'https://example.test',
  };
});

afterEach(() => {
  process.env = ORIGINAL_ENV;
  resetQStashClientForTests();
});

describe('resolveSubscriptionRenewalRecoverUrl', () => {
  test('builds internal recover path', () => {
    expect(resolveSubscriptionRenewalRecoverUrl()).toBe(
      'https://example.test/api/internal/subscription-renewal-recover'
    );
  });
});

describe('classifyQStashRecoveryPublishError', () => {
  test('4xx (except 408/429) is confirmed_failure', () => {
    expect(classifyQStashRecoveryPublishError({ status: 400 })).toBe('confirmed_failure');
    expect(classifyQStashRecoveryPublishError({ status: 429 })).toBe('ambiguous_failure');
    expect(classifyQStashRecoveryPublishError({ status: 503 })).toBe('ambiguous_failure');
  });
});

describe('publishRenewalRecoveryMessage', () => {
  test('publishes with dedup, retries label and bounded backoff', async () => {
    const outcome = await publishRenewalRecoveryMessage({
      body: {
        kind: 'payment',
        subscriptionPaymentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        reason: 'retry_later',
      },
      deduplicationId: 'recover-payment-test',
      notBeforeOffsetSec: 60,
    });

    expect(outcome.status).toBe('published');
    expect(publishJSON).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://example.test/api/internal/subscription-renewal-recover',
        deduplicationId: 'recover-payment-test',
        retries: 3,
        label: 'subscription-renewal-recover',
        notBefore: expect.any(Number),
      })
    );
  });

  test('missing token is confirmed_failure not success', async () => {
    delete process.env.QSTASH_TOKEN;
    resetQStashClientForTests();
    const outcome = await publishRenewalRecoveryMessage({
      body: {
        kind: 'payment',
        subscriptionPaymentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        reason: 'x',
      },
      deduplicationId: 'dedup',
    });
    expect(outcome).toEqual({ status: 'confirmed_failure', reason: 'missing_config' });
    expect(publishJSON).not.toHaveBeenCalled();
  });
});
