import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

jest.mock('../db', () => ({
  query: jest.fn(),
  isMissingRelationError: jest.fn(() => false),
}));

jest.mock('../subscription-qstash-client', () => ({
  publishRenewalRecoveryMessage: jest.fn(),
}));

import { query } from '../db';
import { publishRenewalRecoveryMessage } from '../subscription-qstash-client';
import {
  releasePaymentRecoveryAttempt,
  reservePaymentRecoveryAttempt,
} from '../subscription-renewal-recovery-attempt';
import { publishPaymentRecoveryMessage } from '../subscription-renewal-recovery-publish';

const mockedQuery = query as jest.MockedFunction<typeof query>;
const mockedPublish = publishRenewalRecoveryMessage as jest.MockedFunction<
  typeof publishRenewalRecoveryMessage
>;

const PAYMENT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  jest.clearAllMocks();
  process.env = { ...ORIGINAL_ENV, SUBSCRIPTION_QSTASH_ENABLED: 'true' };
});

afterEach(() => {
  process.env = ORIGINAL_ENV;
});

describe('releasePaymentRecoveryAttempt CAS', () => {
  test('releases only when stored attempt matches', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: PAYMENT_ID }] });
    await expect(releasePaymentRecoveryAttempt(PAYMENT_ID, USER_ID, 4)).resolves.toBe('released');
    expect(String(mockedQuery.mock.calls[0]?.[0])).toContain(
      "COALESCE((raw_last_event->>'renewalRecoveryAttempt')::int, 0) = $3"
    );
    expect(mockedQuery.mock.calls[0]?.[1]).toEqual([PAYMENT_ID, USER_ID, 4, 3]);
  });

  test('stale when a newer reservation superseded', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    await expect(releasePaymentRecoveryAttempt(PAYMENT_ID, USER_ID, 4)).resolves.toBe('stale');
  });
});

describe('publishPaymentRecoveryMessage lifecycle', () => {
  test('confirmed missing_config releases reservation', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ attempt: 4 }] })
      .mockResolvedValueOnce({ rows: [{ id: PAYMENT_ID }] });
    mockedPublish.mockResolvedValueOnce({
      status: 'confirmed_failure',
      reason: 'missing_config',
    });

    const ok = await publishPaymentRecoveryMessage(PAYMENT_ID, USER_ID, 'retry_later');
    expect(ok).toBe(false);
    expect(mockedPublish).toHaveBeenCalledTimes(1);
    expect(mockedQuery).toHaveBeenCalledTimes(2);
  });

  test('confirmed publish_rejected releases reservation', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ attempt: 2 }] })
      .mockResolvedValueOnce({ rows: [{ id: PAYMENT_ID }] });
    mockedPublish.mockResolvedValueOnce({
      status: 'confirmed_failure',
      reason: 'publish_rejected',
      detail: '400 bad request',
    });

    await publishPaymentRecoveryMessage(PAYMENT_ID, USER_ID, 'provider_id_use_get');
    expect(mockedQuery.mock.calls[1]?.[1]).toEqual([PAYMENT_ID, USER_ID, 2, 1]);
  });

  test('ambiguous_failure keeps reservation', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ attempt: 5 }] });
    mockedPublish.mockResolvedValueOnce({
      status: 'ambiguous_failure',
      error: 'ETIMEDOUT',
    });

    await publishPaymentRecoveryMessage(PAYMENT_ID, USER_ID, 'retry_later');
    expect(mockedQuery).toHaveBeenCalledTimes(1);
  });

  test('retry after confirmed failure can reserve the same number again', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ attempt: 4 }] })
      .mockResolvedValueOnce({ rows: [{ id: PAYMENT_ID }] })
      .mockResolvedValueOnce({ rows: [{ attempt: 4 }] });
    mockedPublish
      .mockResolvedValueOnce({
        status: 'confirmed_failure',
        reason: 'missing_config',
      })
      .mockResolvedValueOnce({
        status: 'published',
        messageId: 'msg-1',
        deduplicated: false,
      });

    await publishPaymentRecoveryMessage(PAYMENT_ID, USER_ID, 'retry_later');
    const ok = await publishPaymentRecoveryMessage(PAYMENT_ID, USER_ID, 'retry_later');
    expect(ok).toBe(true);
    expect(mockedPublish.mock.calls[1]?.[0].body.recoveryAttempt).toBe(4);
  });

  test('older release does not decrement newer reservation', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    await releasePaymentRecoveryAttempt(PAYMENT_ID, USER_ID, 3);
    expect(mockedQuery.mock.calls[0]?.[1]?.[2]).toBe(3);
  });

  test('parallel publish uses independent reserve calls', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ attempt: 1 }] })
      .mockResolvedValueOnce({ rows: [{ attempt: 2 }] });
    mockedPublish
      .mockResolvedValueOnce({
        status: 'published',
        messageId: 'a',
        deduplicated: false,
      })
      .mockResolvedValueOnce({
        status: 'published',
        messageId: 'b',
        deduplicated: false,
      });

    await Promise.all([
      publishPaymentRecoveryMessage(PAYMENT_ID, USER_ID, 'retry_later'),
      publishPaymentRecoveryMessage(PAYMENT_ID, USER_ID, 'post_provider_error'),
    ]);

    expect(
      mockedQuery.mock.calls.filter((c) => String(c[0]).includes('renewalRecoveryAttempt'))
    ).toHaveLength(2);
    expect(mockedPublish.mock.calls[0]?.[0].body.recoveryAttempt).toBe(1);
    expect(mockedPublish.mock.calls[1]?.[0].body.recoveryAttempt).toBe(2);
  });
});

describe('reservePaymentRecoveryAttempt limit', () => {
  test('11th reserve rejected when counter at max', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    await expect(reservePaymentRecoveryAttempt(PAYMENT_ID, USER_ID, 10)).resolves.toEqual({
      reserved: false,
    });
  });
});
