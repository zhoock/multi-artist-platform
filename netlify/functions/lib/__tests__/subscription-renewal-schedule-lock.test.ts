import { describe, expect, jest, test } from '@jest/globals';

const queryMock = jest.fn();

jest.mock('../db', () => ({
  withTransaction: (fn: (client: { query: typeof queryMock }) => Promise<unknown>) =>
    fn({ query: queryMock }),
}));

import { withSubscriptionScheduleLock } from '../subscription-renewal-schedule-lock';

describe('withSubscriptionScheduleLock', () => {
  test('takes a transaction-scoped advisory lock and does not unlock explicitly', async () => {
    queryMock.mockResolvedValue({ rows: [] });
    let ran = false;
    await withSubscriptionScheduleLock('11111111-1111-4111-8111-111111111111', async () => {
      ran = true;
    });
    expect(ran).toBe(true);
    expect(queryMock).toHaveBeenCalledWith("SET LOCAL lock_timeout = '3s'");
    expect(queryMock).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock($1, $2)',
      expect.any(Array)
    );
    expect(queryMock).not.toHaveBeenCalledWith(
      'SELECT pg_advisory_lock($1, $2)',
      expect.any(Array)
    );
    expect(queryMock).not.toHaveBeenCalledWith(
      'SELECT pg_advisory_unlock($1, $2)',
      expect.any(Array)
    );
  });

  test('maps lock timeout to ScheduleLockBusyError', async () => {
    queryMock.mockImplementation(async (sql: string) => {
      if (String(sql).includes('pg_advisory_xact_lock')) {
        const error = new Error('canceling statement due to lock timeout');
        (error as { code?: string }).code = '55P03';
        throw error;
      }
      return { rows: [] };
    });

    await expect(
      withSubscriptionScheduleLock('11111111-1111-4111-8111-111111111111', async () => {
        throw new Error('should not run');
      })
    ).rejects.toMatchObject({ name: 'ScheduleLockBusyError' });
  });
});
