import { describe, expect, jest, test } from '@jest/globals';

const connectMock = jest.fn();
const queryMock = jest.fn();

jest.mock('../db', () => ({
  withClient: (fn: (client: { query: typeof queryMock }) => Promise<unknown>) =>
    fn({ query: queryMock }),
}));

import { withSubscriptionScheduleLock } from '../subscription-renewal-schedule-lock';

describe('withSubscriptionScheduleLock', () => {
  test('acquires and releases advisory lock around work', async () => {
    queryMock.mockResolvedValue({ rows: [] });
    let ran = false;
    await withSubscriptionScheduleLock('11111111-1111-4111-8111-111111111111', async () => {
      ran = true;
    });
    expect(ran).toBe(true);
    expect(queryMock).toHaveBeenCalledWith('SELECT pg_advisory_lock($1, $2)', expect.any(Array));
    expect(queryMock).toHaveBeenCalledWith('SELECT pg_advisory_unlock($1, $2)', expect.any(Array));
  });
});
