/**
 * Unit tests for collection card exchange recipient search.
 */

import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import type { QueryResult } from 'pg';

jest.mock('../db', () => ({
  query: jest.fn(),
  withTransaction: jest.fn(),
  isMissingRelationError: jest.fn(() => false),
}));

jest.mock('../subscription-access', () => ({
  hasPremiumAccess: jest.fn(),
}));

jest.mock('../subscription-feature-flag', () => ({
  isSubscriptionAutoRenewEnabled: jest.fn(() => false),
}));

jest.mock('../subscriptions', () => ({
  getViewerSubscription: jest.fn(),
}));

jest.mock('../user-notifications-db', () => ({
  insertCollectionExchangeReceivedUserNotification: jest.fn(() => Promise.resolve()),
}));

import { query } from '../db';
import { hasPremiumAccess } from '../subscription-access';
import { getViewerSubscription } from '../subscriptions';
import { searchCollectionExchangeRecipientsForUser } from '../collection-card-exchanges';

const mockedQuery = query as jest.MockedFunction<typeof query>;
const mockedPremium = hasPremiumAccess as jest.MockedFunction<typeof hasPremiumAccess>;
const mockedGetSubscription = getViewerSubscription as jest.MockedFunction<
  typeof getViewerSubscription
>;

const SENDER = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const ARTIST = 'cccccccc-dddd-4eee-8fff-000000000000';
const RECIPIENT = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';

function fakeQueryResult(rows: Record<string, unknown>[] = []): QueryResult<any> {
  return {
    rows,
    rowCount: rows.length,
    command: '',
    oid: 0,
    fields: [],
  };
}

function activeSubscription() {
  return {
    id: 'sub-1',
    userId: SENDER,
    status: 'active' as const,
    plan: 'explorer',
    slotsLimit: 3,
    provider: null,
    providerSubscriptionId: null,
    startedAt: null,
    expiresAt: new Date('2027-01-01T00:00:00.000Z'),
    firstFailedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

describe('searchCollectionExchangeRecipientsForUser', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedPremium.mockReturnValue(true);
    mockedGetSubscription.mockResolvedValue(activeSubscription());
  });

  test('does not dump the user directory for an empty query', async () => {
    mockedQuery.mockImplementation(async (sql: string) => {
      if (String(sql).includes('FROM user_archive')) {
        return fakeQueryResult([{ id: 'archive-1' }]);
      }
      return fakeQueryResult([]);
    });

    await expect(
      searchCollectionExchangeRecipientsForUser({
        senderUserId: SENDER,
        query: '   ',
        artistUserId: ARTIST,
      })
    ).resolves.toEqual({ items: [], nextCursor: null });

    const searchSql = mockedQuery.mock.calls
      .map((call) => String(call[0]))
      .filter((sql) => sql.includes('FROM users u'));
    expect(searchSql).toHaveLength(0);
  });

  test('searches after a one-character query and checks archive plus gifted cards', async () => {
    mockedQuery.mockImplementation(async (sql: string) => {
      if (String(sql).includes('FROM user_archive') && String(sql).includes('LIMIT 1')) {
        return fakeQueryResult([{ id: 'archive-1' }]);
      }
      if (String(sql).includes('FROM users u')) {
        return fakeQueryResult([
          {
            id: RECIPIENT,
            name: 'Maria',
            username: 'maria',
            public_slug: null,
            site_name: null,
            profile_avatar_path: null,
            sort_name: 'maria',
            subscription_id: 'sub-2',
            status: 'active',
            plan: 'explorer',
            slots_limit: 3,
            provider: null,
            provider_subscription_id: null,
            started_at: null,
            expires_at: new Date('2027-01-01T00:00:00.000Z'),
            first_failed_at: null,
            created_at: new Date(),
            updated_at: new Date(),
            already_has_artist_card: true,
          },
        ]);
      }
      return fakeQueryResult([]);
    });

    const page = await searchCollectionExchangeRecipientsForUser({
      senderUserId: SENDER,
      query: 'm',
      artistUserId: ARTIST,
    });

    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.alreadyHasArtistCard).toBe(true);
    const sql = mockedQuery.mock.calls
      .map((call) => String(call[0]))
      .find((text) => text.includes('FROM users u'));
    expect(sql).toContain('already_has_artist_card');
    expect(sql).toContain('user_archive');
    expect(sql).toContain('collection_card_gifts');
    expect(sql).toContain('ILIKE');
  });
});
