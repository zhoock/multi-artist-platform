import { beforeEach, describe, expect, jest, test } from '@jest/globals';

jest.mock('../db', () => ({
  query: jest.fn(),
  isMissingRelationError: jest.fn(() => false),
}));

import { query } from '../db';
import {
  PAYMENT_RECOVERY_MAX_ATTEMPTS,
  paymentRecoveryBackoffSec,
  readPaymentRecoveryAttempt,
  releasePaymentRecoveryAttempt,
  reservePaymentRecoveryAttempt,
} from '../subscription-renewal-recovery-attempt';

const mockedQuery = query as jest.MockedFunction<typeof query>;
const PAYMENT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

beforeEach(() => {
  jest.clearAllMocks();
});

describe('readPaymentRecoveryAttempt', () => {
  test('reads counter from raw_last_event', () => {
    expect(readPaymentRecoveryAttempt({ renewalRecoveryAttempt: 4 })).toBe(4);
    expect(readPaymentRecoveryAttempt(null)).toBe(0);
  });
});

describe('paymentRecoveryBackoffSec', () => {
  test('escalates 60, 300, 900 and caps at 900', () => {
    expect(paymentRecoveryBackoffSec(1)).toBe(60);
    expect(paymentRecoveryBackoffSec(2)).toBe(300);
    expect(paymentRecoveryBackoffSec(3)).toBe(900);
    expect(paymentRecoveryBackoffSec(10)).toBe(900);
  });
});

describe('reservePaymentRecoveryAttempt', () => {
  test('increments atomically up to max', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ attempt: 1 }] });
    await expect(reservePaymentRecoveryAttempt(PAYMENT_ID, USER_ID)).resolves.toEqual({
      reserved: true,
      attempt: 1,
    });

    mockedQuery.mockResolvedValueOnce({ rows: [{ attempt: 2 }] });
    await expect(reservePaymentRecoveryAttempt(PAYMENT_ID, USER_ID)).resolves.toEqual({
      reserved: true,
      attempt: 2,
    });

    mockedQuery.mockResolvedValueOnce({ rows: [] });
    await expect(
      reservePaymentRecoveryAttempt(PAYMENT_ID, USER_ID, PAYMENT_RECOVERY_MAX_ATTEMPTS)
    ).resolves.toEqual({ reserved: false });
  });
});

describe('releasePaymentRecoveryAttempt', () => {
  test('CAS decrement when attempt matches', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: PAYMENT_ID }] });
    await expect(releasePaymentRecoveryAttempt(PAYMENT_ID, USER_ID, 1)).resolves.toBe('released');
    expect(mockedQuery.mock.calls[0]?.[1]).toEqual([PAYMENT_ID, USER_ID, 1, 0]);
  });
});
