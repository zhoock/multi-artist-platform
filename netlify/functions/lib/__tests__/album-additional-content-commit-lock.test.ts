import { describe, expect, jest, test } from '@jest/globals';

const queryMock = jest.fn<(...args: unknown[]) => Promise<{ rows: unknown[] }>>();

const lockChains = new Map<string, Promise<void>>();

function chainKey(k1: number, k2: number): string {
  return `${k1}:${k2}`;
}

jest.mock('../db', () => ({
  withClient: (fn: (client: { query: typeof queryMock }) => Promise<unknown>) =>
    fn({ query: queryMock }),
}));

import {
  AlbumAdditionalContentCommitLockBusyError,
  withAlbumAdditionalContentCommitLock,
} from '../album-additional-content-commit-lock';

describe('withAlbumAdditionalContentCommitLock', () => {
  test('acquires session advisory lock and unlocks in finally', async () => {
    queryMock.mockResolvedValue({ rows: [] });
    await withAlbumAdditionalContentCommitLock(
      'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      'album-a',
      async () => {
        return 1;
      }
    );
    expect(queryMock).toHaveBeenCalledWith("SET LOCAL lock_timeout = '10s'");
    expect(queryMock).toHaveBeenCalledWith('SELECT pg_advisory_lock($1, $2)', expect.any(Array));
    expect(queryMock).toHaveBeenCalledWith('SELECT pg_advisory_unlock($1, $2)', expect.any(Array));
  });

  test('unlocks after handler error', async () => {
    queryMock.mockResolvedValue({ rows: [] });
    await expect(
      withAlbumAdditionalContentCommitLock(
        'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
        'album-a',
        async () => {
          throw new Error('boom');
        }
      )
    ).rejects.toThrow('boom');
    expect(queryMock).toHaveBeenCalledWith('SELECT pg_advisory_unlock($1, $2)', expect.any(Array));
  });

  test('maps lock timeout to busy error', async () => {
    queryMock.mockImplementation(async (sql: unknown) => {
      if (String(sql).includes('pg_advisory_lock')) {
        const error = new Error('canceling statement due to lock timeout');
        (error as { code?: string }).code = '55P03';
        throw error;
      }
      return { rows: [] };
    });
    await expect(
      withAlbumAdditionalContentCommitLock(
        'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
        'album-a',
        async () => 1
      )
    ).rejects.toBeInstanceOf(AlbumAdditionalContentCommitLockBusyError);
  });

  test('serializes concurrent commits for the same album', async () => {
    queryMock.mockImplementation(async (sql: unknown, params?: unknown[]) => {
      const s = String(sql);
      if (s.includes('pg_advisory_lock') && Array.isArray(params)) {
        const key = chainKey(params[0] as number, params[1] as number);
        const prev = lockChains.get(key) ?? Promise.resolve();
        let release!: () => void;
        const next = new Promise<void>((resolve) => {
          release = resolve;
        });
        lockChains.set(
          key,
          prev.then(() => next)
        );
        await prev;
        (queryMock as unknown as { release?: () => void }).release = release;
      }
      if (s.includes('pg_advisory_unlock')) {
        (queryMock as unknown as { release?: () => void }).release?.();
      }
      return { rows: [] };
    });

    let concurrent = 0;
    let maxConcurrent = 0;

    const work = () =>
      withAlbumAdditionalContentCommitLock(
        'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
        'album-a',
        async () => {
          concurrent += 1;
          maxConcurrent = Math.max(maxConcurrent, concurrent);
          await new Promise((r) => setTimeout(r, 30));
          concurrent -= 1;
        }
      );

    await Promise.all([work(), work()]);
    expect(maxConcurrent).toBe(1);
  });

  test('does not block different albums in parallel', async () => {
    queryMock.mockResolvedValue({ rows: [] });
    let concurrent = 0;
    let maxConcurrent = 0;

    const work = (albumId: string) =>
      withAlbumAdditionalContentCommitLock(
        'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
        albumId,
        async () => {
          concurrent += 1;
          maxConcurrent = Math.max(maxConcurrent, concurrent);
          await new Promise((r) => setTimeout(r, 40));
          concurrent -= 1;
        }
      );

    await Promise.all([work('album-a'), work('album-b')]);
    expect(maxConcurrent).toBe(2);
  });
});
