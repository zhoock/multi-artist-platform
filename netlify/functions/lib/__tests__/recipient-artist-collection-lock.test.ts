/**
 * Unit tests for recipient+artist collection advisory lock helpers.
 */

import { describe, expect, test, jest } from '@jest/globals';
import type { QueryResult } from 'pg';

import {
  RecipientArtistCollectionLockBusyError,
  acquireRecipientArtistCollectionXactLock,
  recipientArtistCollectionLockKeys,
  RECIPIENT_ARTIST_COLLECTION_LOCK_NAMESPACE,
} from '../recipient-artist-collection-lock';

const USER = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const ARTIST = 'cccccccc-dddd-4eee-8fff-000000000000';

function fakeQueryResult(): QueryResult {
  return { rows: [], rowCount: 0, command: '', oid: 0, fields: [] };
}

describe('acquireRecipientArtistCollectionXactLock', () => {
  test('sets lock_timeout and acquires pg_advisory_xact_lock', async () => {
    const clientQuery = jest.fn(async () => fakeQueryResult());
    await acquireRecipientArtistCollectionXactLock({ query: clientQuery } as never, USER, ARTIST);

    expect(clientQuery.mock.calls[0]?.[0]).toContain('lock_timeout');
    const lockCall = clientQuery.mock.calls.find((call) =>
      String(call[0]).includes('pg_advisory_xact_lock')
    );
    expect(lockCall?.[1]?.[0]).toBe(RECIPIENT_ARTIST_COLLECTION_LOCK_NAMESPACE);
    expect(typeof lockCall?.[1]?.[1]).toBe('number');
  });

  test('maps PostgreSQL lock timeout (55P03) to RecipientArtistCollectionLockBusyError', async () => {
    const clientQuery = jest.fn(async (sql: string) => {
      if (String(sql).includes('pg_advisory_xact_lock')) {
        const error = Object.assign(new Error('canceling statement due to lock timeout'), {
          code: '55P03',
        });
        throw error;
      }
      return fakeQueryResult();
    });

    await expect(
      acquireRecipientArtistCollectionXactLock({ query: clientQuery } as never, USER, ARTIST)
    ).rejects.toMatchObject({
      code: 'COLLECTION_CARD_OPERATION_BUSY',
      statusCode: 503,
    });

    const busy = await acquireRecipientArtistCollectionXactLock(
      { query: clientQuery } as never,
      USER,
      ARTIST
    ).catch((error: unknown) => error);
    expect(busy).toBeInstanceOf(RecipientArtistCollectionLockBusyError);
    expect(JSON.stringify(busy)).not.toContain('55P03');
  });
});

describe('recipientArtistCollectionLockKeys', () => {
  test('is stable for the same user and artist pair', () => {
    const first = recipientArtistCollectionLockKeys(USER, ARTIST);
    const second = recipientArtistCollectionLockKeys(USER, ARTIST);
    expect(first).toEqual(second);
  });
});
