/**
 * Unit tests for collection card gift search, send, slots isolation, and access rules.
 */

import { describe, expect, test, jest, beforeEach } from '@jest/globals';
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
  insertCollectionGiftReceivedUserNotification: jest.fn(() => Promise.resolve()),
}));

import { query, withTransaction } from '../db';
import { insertCollectionGiftReceivedUserNotification } from '../user-notifications-db';
import { hasPremiumAccess } from '../subscription-access';
import { getViewerSubscription } from '../subscriptions';
import {
  CollectionGiftError,
  deleteCollectionCardGift,
  listRecipientGiftArchiveArtists,
  searchCollectionGiftRecipientsForUser,
  sendCollectionCardGift,
  userHasCollectionCardGift,
  viewerHasPremiumAccessViaGift,
} from '../collection-card-gifts';

const mockedQuery = query as jest.MockedFunction<typeof query>;
const mockedTx = withTransaction as jest.MockedFunction<typeof withTransaction>;
const mockedPremium = hasPremiumAccess as jest.MockedFunction<typeof hasPremiumAccess>;
const mockedGetSubscription = getViewerSubscription as jest.MockedFunction<
  typeof getViewerSubscription
>;
const mockInsertGiftNotif = insertCollectionGiftReceivedUserNotification as jest.MockedFunction<
  typeof insertCollectionGiftReceivedUserNotification
>;

const SENDER = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const RECIPIENT = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
const ARTIST = 'cccccccc-dddd-4eee-8fff-000000000000';
const OTHER = 'dddddddd-eeee-4fff-8000-111111111111';
const IDEMPOTENCY = 'eeeeeeee-ffff-4aaa-8bbb-222222222222';
const GIFT_ID = 'ffffffff-aaaa-4bbb-8ccc-333333333333';

function fakeQueryResult(
  rows: Record<string, unknown>[] = [],
  rowCount?: number
): QueryResult<any> {
  return {
    rows,
    rowCount: rowCount ?? rows.length,
    command: '',
    oid: 0,
    fields: [],
  };
}

function giftRow(overrides: Record<string, unknown> = {}) {
  return {
    id: GIFT_ID,
    sender_user_id: SENDER,
    recipient_user_id: RECIPIENT,
    artist_user_id: ARTIST,
    idempotency_key: IDEMPOTENCY,
    created_at: new Date('2026-12-25T10:00:00.000Z'),
    ...overrides,
  };
}

function activeSubscription() {
  return {
    id: 'sub-1',
    userId: RECIPIENT,
    status: 'active' as const,
    plan: 'explorer',
    slotsLimit: 3,
    provider: 'yookassa',
    providerSubscriptionId: 'pay-1',
    startedAt: new Date('2026-10-11T13:00:00.000Z'),
    expiresAt: new Date('2027-01-11T13:00:00.000Z'),
    createdAt: new Date('2026-10-11T13:00:00.000Z'),
    updatedAt: new Date('2026-10-11T13:00:00.000Z'),
  };
}

describe('searchCollectionGiftRecipientsForUser', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedPremium.mockReturnValue(true);
  });

  test('searches by name or nickname, excludes sender and artist owner, and paginates', async () => {
    mockedQuery.mockResolvedValue(
      fakeQueryResult([
        {
          id: RECIPIENT,
          name: 'Maria',
          username: 'maria',
          public_slug: null,
          site_name: null,
          profile_avatar_path: null,
          sort_name: 'maria',
          subscription_id: 'sub-1',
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
          already_has_artist_card: false,
        },
        {
          id: OTHER,
          name: 'Mario',
          username: 'mario',
          public_slug: null,
          site_name: null,
          profile_avatar_path: null,
          sort_name: 'mario',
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
      ])
    );

    const page = await searchCollectionGiftRecipientsForUser({
      senderUserId: SENDER,
      query: 'mar',
      artistUserId: ARTIST,
      limit: 1,
    });

    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.userId).toBe(RECIPIENT);
    expect(page.items[0]?.alreadyHasArtistCard).toBe(false);
    expect(page.items[0]).not.toHaveProperty('email');
    expect(page.nextCursor).toBeTruthy();

    const sql = String(mockedQuery.mock.calls[0]?.[0] ?? '');
    expect(sql).toContain('already_has_artist_card');
    expect(sql).toContain('user_archive');
    expect(sql).toContain('collection_card_gifts');
    const params = mockedQuery.mock.calls[0]?.[1] as unknown[];
    expect(sql).toContain('u.id <> $1::uuid');
    expect(sql).toContain('u.id <> $2::uuid');
    expect(sql).toContain('ILIKE');
    expect(sql).toContain('LIMIT $4::int');
    expect(sql).not.toContain('email');
    expect(params[0]).toBe(SENDER);
    expect(params[1]).toBe(ARTIST);
    expect(params[3]).toBe(2);
  });

  test('does not dump the user directory for an empty query', async () => {
    await expect(
      searchCollectionGiftRecipientsForUser({
        senderUserId: SENDER,
        query: '   ',
        artistUserId: ARTIST,
      })
    ).resolves.toEqual({ items: [], nextCursor: null });
    expect(mockedQuery).not.toHaveBeenCalled();
  });
});

function isRecipientArtistLockSql(sql: string): boolean {
  return sql.includes('lock_timeout') || sql.includes('pg_advisory_xact_lock');
}

function isFindGiftByRecipientArtistSql(sql: string): boolean {
  const normalized = sql.replace(/\s+/g, ' ');
  return (
    normalized.includes('FROM collection_card_gifts') &&
    normalized.includes('recipient_user_id = $1::uuid') &&
    normalized.includes('artist_user_id = $2::uuid') &&
    !normalized.includes('sender_user_id = $1::uuid')
  );
}

function isFindGiftBySenderIdempotencySql(sql: string): boolean {
  const normalized = sql.replace(/\s+/g, ' ');
  return (
    normalized.includes('sender_user_id = $1::uuid') &&
    normalized.includes('idempotency_key = $2::uuid')
  );
}

describe('sendCollectionCardGift', () => {
  let clientQuery: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    mockedPremium.mockReturnValue(true);
    clientQuery = jest.fn();
    mockedTx.mockImplementation(async (fn) => fn({ query: clientQuery } as never));
  });

  function mockHappyPath() {
    clientQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (isRecipientArtistLockSql(sql)) return fakeQueryResult([]);
      if (isFindGiftBySenderIdempotencySql(sql)) return fakeQueryResult([]);
      if (isFindGiftByRecipientArtistSql(sql)) return fakeQueryResult([]);
      if (sql.includes('FROM user_archive')) {
        if (params?.[0] === SENDER) return fakeQueryResult([{ id: 'archive-1', is_active: true }]);
        return fakeQueryResult([]);
      }
      if (sql.includes('FROM users WHERE id')) {
        return fakeQueryResult([{ id: params?.[0] ?? RECIPIENT, is_active: true }]);
      }
      if (sql.includes('FROM subscriptions')) {
        return fakeQueryResult([
          {
            id: 'sub-1',
            user_id: params?.[0] ?? RECIPIENT,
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
          },
        ]);
      }
      if (sql.includes('INSERT INTO collection_card_gifts')) return fakeQueryResult([giftRow()]);
      return fakeQueryResult([]);
    });
  }

  test('sends a gift to a recipient with an active subscription and keeps sender collection intact', async () => {
    mockHappyPath();

    const result = await sendCollectionCardGift({
      senderUserId: SENDER,
      recipientUserId: RECIPIENT,
      artistUserId: ARTIST,
      idempotencyKey: IDEMPOTENCY,
    });

    expect(result.giftId).toBe(GIFT_ID);
    expect(result.idempotentReplay).toBe(false);
    const sqls = clientQuery.mock.calls.map((call) => String(call[0]));
    expect(sqls.some((sql) => sql.includes('INSERT INTO collection_card_gifts'))).toBe(true);
    expect(sqls.some((sql) => sql.includes('DELETE FROM user_archive'))).toBe(false);
    expect(sqls.some((sql) => sql.includes('UPDATE user_archive'))).toBe(false);
    expect(sqls.some((sql) => sql.includes('locked_until'))).toBe(false);
    expect(mockInsertGiftNotif).toHaveBeenCalledWith({
      giftId: GIFT_ID,
      recipientUserId: RECIPIENT,
      senderUserId: SENDER,
      artistUserId: ARTIST,
    });
  });

  test('rejects send when recipient has no active subscription', async () => {
    mockHappyPath();
    mockedPremium.mockImplementation((subscription) => subscription?.userId === SENDER);

    await expect(
      sendCollectionCardGift({
        senderUserId: SENDER,
        recipientUserId: RECIPIENT,
        artistUserId: ARTIST,
        idempotencyKey: IDEMPOTENCY,
      })
    ).rejects.toMatchObject({
      code: 'GIFT_RECIPIENT_SUBSCRIPTION_REQUIRED',
    });
  });

  test('rejects gifting a card to the artist owner even without checking subscription first', async () => {
    await expect(
      sendCollectionCardGift({
        senderUserId: SENDER,
        recipientUserId: ARTIST,
        artistUserId: ARTIST,
        idempotencyKey: IDEMPOTENCY,
      })
    ).rejects.toMatchObject({
      code: 'GIFT_RECIPIENT_IS_ARTIST',
      statusCode: 403,
    });
    expect(mockedTx).not.toHaveBeenCalled();
  });

  test('rejects gifting an inactive archive card', async () => {
    clientQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (isRecipientArtistLockSql(sql)) return fakeQueryResult([]);
      if (isFindGiftBySenderIdempotencySql(sql)) return fakeQueryResult([]);
      if (isFindGiftByRecipientArtistSql(sql)) return fakeQueryResult([]);
      if (sql.includes('FROM user_archive')) {
        if (params?.[0] === SENDER) {
          return fakeQueryResult([{ id: 'archive-1', is_active: false }]);
        }
        return fakeQueryResult([]);
      }
      if (sql.includes('FROM users WHERE id')) {
        return fakeQueryResult([{ id: params?.[0] ?? RECIPIENT, is_active: true }]);
      }
      return fakeQueryResult([]);
    });

    await expect(
      sendCollectionCardGift({
        senderUserId: SENDER,
        recipientUserId: RECIPIENT,
        artistUserId: ARTIST,
        idempotencyKey: IDEMPOTENCY,
      })
    ).rejects.toMatchObject({
      code: 'GIFT_CARD_INACTIVE',
      statusCode: 403,
    });
  });

  test('rejects send when recipient already owns the artist in their collection', async () => {
    clientQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (isRecipientArtistLockSql(sql)) return fakeQueryResult([]);
      if (isFindGiftBySenderIdempotencySql(sql)) return fakeQueryResult([]);
      if (isFindGiftByRecipientArtistSql(sql)) return fakeQueryResult([]);
      if (sql.includes('FROM user_archive')) {
        if (params?.[0] === RECIPIENT) return fakeQueryResult([{ id: 'recipient-archive' }]);
        return fakeQueryResult([]);
      }
      return fakeQueryResult([]);
    });

    await expect(
      sendCollectionCardGift({
        senderUserId: SENDER,
        recipientUserId: RECIPIENT,
        artistUserId: ARTIST,
        idempotencyKey: IDEMPOTENCY,
      })
    ).rejects.toMatchObject({
      code: 'GIFT_RECIPIENT_ALREADY_HAS_CARD',
      statusCode: 409,
    });
  });

  test('rejects send when recipient already received the artist as a gift from another user', async () => {
    clientQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (isRecipientArtistLockSql(sql)) return fakeQueryResult([]);
      if (isFindGiftBySenderIdempotencySql(sql)) return fakeQueryResult([]);
      if (isFindGiftByRecipientArtistSql(sql)) {
        if (params?.[0] === RECIPIENT) {
          return fakeQueryResult([
            giftRow({ sender_user_id: OTHER, recipient_user_id: RECIPIENT }),
          ]);
        }
        return fakeQueryResult([]);
      }
      return fakeQueryResult([]);
    });

    await expect(
      sendCollectionCardGift({
        senderUserId: SENDER,
        recipientUserId: RECIPIENT,
        artistUserId: ARTIST,
        idempotencyKey: IDEMPOTENCY,
      })
    ).rejects.toMatchObject({
      code: 'GIFT_RECIPIENT_ALREADY_HAS_CARD',
      statusCode: 409,
    });
  });

  test('rejects re-gifting a previously received gift card', async () => {
    clientQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (isRecipientArtistLockSql(sql)) return fakeQueryResult([]);
      if (isFindGiftBySenderIdempotencySql(sql)) return fakeQueryResult([]);
      if (isFindGiftByRecipientArtistSql(sql)) {
        if (params?.[0] === RECIPIENT) return fakeQueryResult([]);
        if (params?.[0] === SENDER) {
          return fakeQueryResult([giftRow({ recipient_user_id: SENDER, sender_user_id: OTHER })]);
        }
        return fakeQueryResult([]);
      }
      if (sql.includes('FROM user_archive')) return fakeQueryResult([]);
      return fakeQueryResult([]);
    });

    await expect(
      sendCollectionCardGift({
        senderUserId: SENDER,
        recipientUserId: RECIPIENT,
        artistUserId: ARTIST,
        idempotencyKey: IDEMPOTENCY,
      })
    ).rejects.toMatchObject({
      code: 'GIFT_CARD_NOT_TRANSFERABLE',
    });
  });

  test('replays the same idempotency key without inserting a second gift', async () => {
    clientQuery.mockImplementation(async (sql: string) => {
      if (isRecipientArtistLockSql(sql)) return fakeQueryResult([]);
      if (isFindGiftBySenderIdempotencySql(sql)) {
        return fakeQueryResult([giftRow()]);
      }
      return fakeQueryResult([]);
    });

    const result = await sendCollectionCardGift({
      senderUserId: SENDER,
      recipientUserId: RECIPIENT,
      artistUserId: ARTIST,
      idempotencyKey: IDEMPOTENCY,
    });

    expect(result.idempotentReplay).toBe(true);
    expect(clientQuery.mock.calls.some((call) => String(call[0]).includes('INSERT'))).toBe(false);
    expect(
      clientQuery.mock.calls.some((call) => String(call[0]).includes('pg_advisory_xact_lock'))
    ).toBe(false);
    expect(mockInsertGiftNotif).not.toHaveBeenCalled();
  });

  test('rejects second sender after insert unique-constraint race with GIFT_RECIPIENT_ALREADY_HAS_CARD', async () => {
    let recipientGiftSelects = 0;
    clientQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (isRecipientArtistLockSql(sql)) return fakeQueryResult([]);
      if (isFindGiftBySenderIdempotencySql(sql)) return fakeQueryResult([]);
      if (isFindGiftByRecipientArtistSql(sql)) {
        if (params?.[0] === RECIPIENT) {
          recipientGiftSelects += 1;
          if (recipientGiftSelects === 1) return fakeQueryResult([]);
          return fakeQueryResult([
            giftRow({ sender_user_id: OTHER, recipient_user_id: RECIPIENT }),
          ]);
        }
        return fakeQueryResult([]);
      }
      if (sql.includes('FROM user_archive')) {
        if (params?.[0] === SENDER) return fakeQueryResult([{ id: 'archive-1', is_active: true }]);
        return fakeQueryResult([]);
      }
      if (sql.includes('FROM users WHERE id')) {
        return fakeQueryResult([{ id: params?.[0] ?? RECIPIENT, is_active: true }]);
      }
      if (sql.includes('FROM subscriptions')) {
        return fakeQueryResult([
          {
            id: 'sub-1',
            user_id: params?.[0] ?? RECIPIENT,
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
          },
        ]);
      }
      if (sql.includes('INSERT INTO collection_card_gifts')) return fakeQueryResult([]);
      return fakeQueryResult([]);
    });

    await expect(
      sendCollectionCardGift({
        senderUserId: SENDER,
        recipientUserId: RECIPIENT,
        artistUserId: ARTIST,
        idempotencyKey: IDEMPOTENCY,
      })
    ).rejects.toMatchObject({
      code: 'GIFT_RECIPIENT_ALREADY_HAS_CARD',
      statusCode: 409,
    });
  });

  test('concurrent gift sends from two senders: one succeeds and one is rejected', async () => {
    let giftRecord: ReturnType<typeof giftRow> | null = null;
    const IDEMPOTENCY_OTHER = '11111111-2222-4333-8444-555555555555';

    clientQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (isRecipientArtistLockSql(sql)) return fakeQueryResult([]);
      if (isFindGiftBySenderIdempotencySql(sql)) {
        const sender = params?.[0];
        const key = params?.[1];
        if (
          giftRecord &&
          giftRecord.sender_user_id === sender &&
          giftRecord.idempotency_key === key
        ) {
          return fakeQueryResult([giftRecord]);
        }
        return fakeQueryResult([]);
      }
      if (isFindGiftByRecipientArtistSql(sql)) {
        if (giftRecord) return fakeQueryResult([giftRecord]);
        return fakeQueryResult([]);
      }
      if (sql.includes('FROM user_archive')) {
        const owner = params?.[0];
        if (owner === SENDER || owner === OTHER) {
          return fakeQueryResult([{ id: 'archive-1', is_active: true }]);
        }
        return fakeQueryResult([]);
      }
      if (sql.includes('FROM users WHERE id')) {
        return fakeQueryResult([{ id: params?.[0] ?? RECIPIENT, is_active: true }]);
      }
      if (sql.includes('FROM subscriptions')) {
        return fakeQueryResult([
          {
            id: 'sub-1',
            user_id: params?.[0] ?? RECIPIENT,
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
          },
        ]);
      }
      if (sql.includes('INSERT INTO collection_card_gifts')) {
        if (giftRecord) return fakeQueryResult([]);
        giftRecord = giftRow({
          sender_user_id: String(params?.[0]),
          idempotency_key: String(params?.[3]),
        });
        return fakeQueryResult([giftRecord]);
      }
      return fakeQueryResult([]);
    });

    const outcomes = await Promise.allSettled([
      sendCollectionCardGift({
        senderUserId: SENDER,
        recipientUserId: RECIPIENT,
        artistUserId: ARTIST,
        idempotencyKey: IDEMPOTENCY,
      }),
      sendCollectionCardGift({
        senderUserId: OTHER,
        recipientUserId: RECIPIENT,
        artistUserId: ARTIST,
        idempotencyKey: IDEMPOTENCY_OTHER,
      }),
    ]);

    const successes = outcomes.filter((outcome) => outcome.status === 'fulfilled');
    const failures = outcomes.filter((outcome) => outcome.status === 'rejected');
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    expect((failures[0] as PromiseRejectedResult).reason).toMatchObject({
      code: 'GIFT_RECIPIENT_ALREADY_HAS_CARD',
      statusCode: 409,
    });
  });
});

describe('gift access, delete, and collection isolation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('gift access pauses without premium and restores when subscription is active', async () => {
    mockedQuery.mockResolvedValue(fakeQueryResult([{ one: 1 }]));
    mockedGetSubscription.mockResolvedValue(activeSubscription());
    mockedPremium.mockReturnValue(false);
    await expect(viewerHasPremiumAccessViaGift(RECIPIENT, ARTIST)).resolves.toBe(false);

    mockedPremium.mockReturnValue(true);
    await expect(viewerHasPremiumAccessViaGift(RECIPIENT, ARTIST)).resolves.toBe(true);
  });

  test('recipient can delete a gift', async () => {
    mockedQuery.mockResolvedValue(fakeQueryResult([], 1));
    await expect(deleteCollectionCardGift(RECIPIENT, ARTIST)).resolves.toBe(true);
    expect(String(mockedQuery.mock.calls[0]?.[0])).toContain('DELETE FROM collection_card_gifts');
    expect(mockedQuery.mock.calls[0]?.[1]).toEqual([RECIPIENT, ARTIST]);
  });

  test('listed gifts are marked isGift and do not include owned archive artists', async () => {
    mockedQuery.mockResolvedValue(
      fakeQueryResult([
        {
          id: GIFT_ID,
          artist_user_id: ARTIST,
          created_at: new Date('2026-12-25T10:00:00.000Z'),
          public_slug: 'beatles',
          site_name: 'Beatles',
          name: 'Beatles',
          genre_code: 'rock',
          label_en: 'Rock',
          label_ru: 'Рок',
          header_images: [],
        },
      ])
    );

    const gifts = await listRecipientGiftArchiveArtists(RECIPIENT, [OTHER]);
    expect(gifts).toHaveLength(1);
    expect(gifts[0]?.isGift).toBe(true);
    expect(gifts[0]?.lockedUntil).toBeNull();

    const hiddenBecauseOwned = await listRecipientGiftArchiveArtists(RECIPIENT, [ARTIST]);
    expect(hiddenBecauseOwned).toHaveLength(0);
  });

  test('userHasCollectionCardGift is independent of user_archive slots', async () => {
    mockedQuery.mockResolvedValue(fakeQueryResult([{ one: 1 }]));
    await expect(userHasCollectionCardGift(RECIPIENT, ARTIST)).resolves.toBe(true);
    expect(String(mockedQuery.mock.calls[0]?.[0])).toContain('collection_card_gifts');
    expect(String(mockedQuery.mock.calls[0]?.[0])).not.toContain('user_archive');
  });
});

describe('CollectionGiftError', () => {
  test('carries a stable error code', () => {
    const error = new CollectionGiftError('nope', 'GIFT_SELF', 400);
    expect(error.code).toBe('GIFT_SELF');
  });
});
