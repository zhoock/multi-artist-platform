/**
 * Unit tests: recipient card list for exchange pick step.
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
import { listCollectionExchangeRecipientCards } from '../collection-card-exchanges';

const mockedQuery = query as jest.MockedFunction<typeof query>;
const mockedPremium = hasPremiumAccess as jest.MockedFunction<typeof hasPremiumAccess>;
const mockedGetSubscription = getViewerSubscription as jest.MockedFunction<
  typeof getViewerSubscription
>;

const VIEWER = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const RECIPIENT = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
const OFFERED = 'cccccccc-dddd-4eee-8fff-000000000000';
const ACTIVE_CARD = 'dddddddd-eeee-4fff-8000-111111111111';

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
    userId: VIEWER,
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

function archiveListRow(artistUserId: string) {
  return {
    id: randomRowId(),
    user_id: RECIPIENT,
    artist_user_id: artistUserId,
    created_at: new Date(),
    is_active: true,
    locked_until: null,
    public_slug: 'artist-slug',
    site_name: 'Artist',
    name: null,
    genre_code: 'rock',
    label_en: 'Rock',
    label_ru: 'Рок',
    header_images: null,
  };
}

function randomRowId() {
  return 'eeeeeeee-ffff-4aaa-8bbb-000000000001';
}

describe('listCollectionExchangeRecipientCards', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedPremium.mockReturnValue(true);
    mockedGetSubscription.mockResolvedValue(activeSubscription());
  });

  test('queries only active recipient archive cards', async () => {
    let recipientCardsSql: string | null = null;

    mockedQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('artist_user_id = $2::uuid AND is_active = true')) {
        return fakeQueryResult([{ id: 'viewer-archive', is_active: true }]);
      }
      if (
        sql.includes('FROM user_archive ua') &&
        sql.includes('JOIN users u ON u.id = ua.artist_user_id')
      ) {
        recipientCardsSql = sql;
        return fakeQueryResult([archiveListRow(ACTIVE_CARD)]);
      }
      return fakeQueryResult([]);
    });

    const cards = await listCollectionExchangeRecipientCards({
      viewerUserId: VIEWER,
      recipientUserId: RECIPIENT,
      offeredArtistUserId: OFFERED,
    });

    expect(recipientCardsSql).toContain('ua.is_active = true');
    expect(cards.map((card) => card.artistUserId)).toEqual([ACTIVE_CARD]);
  });

  test('does not map inactive archive rows when the query returns only active cards', async () => {
    const INACTIVE_CARD = '11111111-2222-4333-8444-555555555555';

    mockedQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('artist_user_id = $2::uuid AND is_active = true')) {
        return fakeQueryResult([{ id: 'viewer-archive', is_active: true }]);
      }
      if (
        sql.includes('FROM user_archive ua') &&
        sql.includes('JOIN users u ON u.id = ua.artist_user_id')
      ) {
        expect(sql).toContain('ua.is_active = true');
        return fakeQueryResult([archiveListRow(ACTIVE_CARD)]);
      }
      return fakeQueryResult([]);
    });

    const cards = await listCollectionExchangeRecipientCards({
      viewerUserId: VIEWER,
      recipientUserId: RECIPIENT,
      offeredArtistUserId: OFFERED,
    });

    expect(cards.map((card) => card.artistUserId)).not.toContain(INACTIVE_CARD);
    expect(cards).toHaveLength(1);
  });
});
