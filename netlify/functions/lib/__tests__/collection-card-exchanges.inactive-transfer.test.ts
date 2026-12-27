/**
 * Unit tests: inactive owned archive cards cannot be offered or requested in exchanges.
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

import { withTransaction } from '../db';
import { sendCollectionCardExchange } from '../collection-card-exchanges';

const mockedTx = withTransaction as jest.MockedFunction<typeof withTransaction>;

const SENDER = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const RECIPIENT = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
const OFFERED = 'cccccccc-dddd-4eee-8fff-000000000000';
const REQUESTED = 'dddddddd-eeee-4fff-8000-111111111111';
const IDEMPOTENCY = 'eeeeeeee-ffff-4aaa-8bbb-222222222222';

function fakeQueryResult(rows: Record<string, unknown>[] = []): QueryResult<any> {
  return {
    rows,
    rowCount: rows.length,
    command: '',
    oid: 0,
    fields: [],
  };
}

function archiveCardRow(userId: string, artistUserId: string, isActive: boolean) {
  return {
    id: `archive-${artistUserId}`,
    user_id: userId,
    artist_user_id: artistUserId,
    created_at: new Date(),
    is_active: isActive,
    locked_until: isActive ? new Date('2027-01-01T00:00:00.000Z') : null,
    public_slug: 'artist-slug',
    site_name: 'Artist',
    name: 'Artist Name',
    genre_code: null,
    label_en: null,
    label_ru: null,
    header_images: null,
  };
}

describe('sendCollectionCardExchange inactive cards', () => {
  let clientQuery: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    clientQuery = jest.fn();
    mockedTx.mockImplementation(async (fn) => fn({ query: clientQuery } as never));
  });

  function mockArchiveOwnership(offeredActive: boolean, requestedActive: boolean) {
    clientQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (sql.includes('FROM user_archive') && sql.includes('FOR UPDATE')) {
        const userId = String(params?.[0] ?? '');
        const artistUserId = String(params?.[1] ?? '');
        if (userId === SENDER && artistUserId === OFFERED) {
          return fakeQueryResult([archiveCardRow(userId, artistUserId, offeredActive)]);
        }
        if (userId === RECIPIENT && artistUserId === REQUESTED) {
          return fakeQueryResult([archiveCardRow(userId, artistUserId, requestedActive)]);
        }
      }
      return fakeQueryResult([]);
    });
  }

  test('rejects when the offered card is inactive', async () => {
    mockArchiveOwnership(false, true);

    await expect(
      sendCollectionCardExchange({
        senderUserId: SENDER,
        recipientUserId: RECIPIENT,
        offeredArtistUserId: OFFERED,
        requestedArtistUserId: REQUESTED,
        idempotencyKey: IDEMPOTENCY,
      })
    ).rejects.toMatchObject({
      code: 'EXCHANGE_OFFERED_CARD_INACTIVE',
      statusCode: 403,
    });
  });

  test('rejects when the requested card is inactive', async () => {
    mockArchiveOwnership(true, false);

    await expect(
      sendCollectionCardExchange({
        senderUserId: SENDER,
        recipientUserId: RECIPIENT,
        offeredArtistUserId: OFFERED,
        requestedArtistUserId: REQUESTED,
        idempotencyKey: IDEMPOTENCY,
      })
    ).rejects.toMatchObject({
      code: 'EXCHANGE_REQUESTED_CARD_INACTIVE',
      statusCode: 403,
    });
  });
});
