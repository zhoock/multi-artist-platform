/**
 * Collection card gifts: search, send, list, delete.
 * Stored separately from user_archive so slots and locked_until stay unchanged.
 */

import type { PoolClient, QueryResult } from 'pg';

import { isMissingRelationError, query, withTransaction } from './db';
import { insertCollectionGiftReceivedUserNotification } from './user-notifications-db';
import {
  expirePendingCollectionCardExchanges,
  isArchiveCardHeldByPendingExchange,
} from './collection-card-exchange-holds';
import {
  acquireRecipientArtistCollectionXactLocks,
  RecipientArtistCollectionLockBusyError,
} from './recipient-artist-collection-lock';
import { hasPremiumAccess } from './subscription-access';
import { isSubscriptionAutoRenewEnabled } from './subscription-feature-flag';
import { getViewerSubscription, type Subscription, type SubscriptionStatus } from './subscriptions';

export const COLLECTION_GIFT_SEARCH_PAGE_SIZE = 20;
export const COLLECTION_GIFT_SEARCH_MAX_PAGE_SIZE = 20;
export const COLLECTION_GIFT_SEARCH_MIN_QUERY_LENGTH = 1;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class CollectionGiftError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode: number
  ) {
    super(message);
    this.name = 'CollectionGiftError';
  }
}

export type CollectionGiftRecipientDto = {
  userId: string;
  name: string;
  nickname: string;
  avatarUrl: string | null;
  hasActiveSubscription: boolean;
  alreadyHasArtistCard: boolean;
};

export type CollectionGiftSearchPage = {
  items: CollectionGiftRecipientDto[];
  nextCursor: string | null;
};

export type CollectionGiftArchiveArtistDto = {
  id: string;
  artistUserId: string;
  slug: string;
  name: string;
  genreCode: string;
  genreLabel: { en: string; ru: string };
  cover: string | null;
  addedAt: string;
  isActive: boolean;
  lockedUntil: string | null;
  isLocked: boolean;
  isGift: true;
};

export type SendCollectionCardGiftResult = {
  giftId: string;
  artistUserId: string;
  recipientUserId: string;
  createdAt: string;
  idempotentReplay: boolean;
};

type Queryable = {
  query: <T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params?: unknown[]
  ) => Promise<QueryResult<T>>;
};

type GiftRow = {
  id: string;
  sender_user_id: string;
  recipient_user_id: string;
  artist_user_id: string;
  idempotency_key: string;
  created_at: Date;
};

type SearchRow = {
  id: string;
  name: string | null;
  username: string | null;
  public_slug: string | null;
  site_name: string | null;
  profile_avatar_path: string | null;
  sort_name: string;
  status: SubscriptionStatus;
  expires_at: Date | null;
  first_failed_at: Date | null;
  started_at: Date | null;
  slots_limit: number;
  plan: string;
  subscription_id: string;
  provider: string | null;
  provider_subscription_id: string | null;
  created_at: Date;
  updated_at: Date;
  already_has_artist_card: boolean;
};

type GiftArchiveRow = {
  id: string;
  artist_user_id: string;
  created_at: Date;
  public_slug: string | null;
  site_name: string | null;
  name: string | null;
  genre_code: string | null;
  label_en: string | null;
  label_ru: string | null;
  header_images: unknown;
};

type SearchCursor = {
  n: string;
  id: string;
};

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

function escapeIlikePattern(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

function encodeSearchCursor(cursor: SearchCursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

function decodeSearchCursor(raw: string | null | undefined): SearchCursor | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as SearchCursor;
    if (
      !parsed ||
      typeof parsed.n !== 'string' ||
      typeof parsed.id !== 'string' ||
      !isUuid(parsed.id)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function displayNameFromUser(row: {
  site_name?: string | null;
  name?: string | null;
  username?: string | null;
  public_slug?: string | null;
}): string {
  return (
    row.site_name?.trim() ||
    row.name?.trim() ||
    row.username?.trim() ||
    row.public_slug?.trim() ||
    'User'
  );
}

function nicknameFromUser(row: { username?: string | null; public_slug?: string | null }): string {
  return row.username?.trim() || row.public_slug?.trim() || '';
}

function avatarUrlFromPath(path: string | null | undefined): string | null {
  const value = path?.trim();
  if (!value || !value.startsWith('users/') || !value.includes('/profile/')) {
    return null;
  }
  return `/api/proxy-image?path=${encodeURIComponent(value)}`;
}

function toArtistCoverUrl(userId: string, image: string): string {
  const value = image.trim();
  if (!value) return '';

  if (
    value.startsWith('http://') ||
    value.startsWith('https://') ||
    value.startsWith('/api/proxy-image') ||
    value.startsWith('/.netlify/functions/proxy-image')
  ) {
    return value;
  }

  const hasExt = /\.(jpg|jpeg|png|webp|gif)$/i.test(value);
  const path = value.startsWith('users/')
    ? value
    : `users/${userId}/hero/${hasExt ? value : `${value}.jpg`}`;

  return `/api/proxy-image?path=${encodeURIComponent(path)}`;
}

function pickFirstHeaderCover(userId: string, headerImages: unknown): string | null {
  if (!Array.isArray(headerImages) || headerImages.length === 0) return null;
  for (const raw of headerImages) {
    const url = toArtistCoverUrl(userId, String(raw));
    if (url) return url;
  }
  return null;
}

function subscriptionFromSearchRow(row: SearchRow): Subscription {
  return {
    id: row.subscription_id,
    userId: row.id,
    status: row.status,
    plan: row.plan,
    slotsLimit: row.slots_limit,
    provider: row.provider,
    providerSubscriptionId: row.provider_subscription_id,
    startedAt: row.started_at,
    expiresAt: row.expires_at,
    firstFailedAt: row.first_failed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function premiumSearchSql(alias: string): string {
  if (isSubscriptionAutoRenewEnabled()) {
    return `(
      (
        ${alias}.status IN ('active', 'cancel_at_period_end', 'trial')
        AND ${alias}.expires_at > NOW()
      )
      OR (
        ${alias}.status = 'past_due'
        AND COALESCE(${alias}.first_failed_at, ${alias}.expires_at) IS NOT NULL
        AND NOW() < COALESCE(${alias}.first_failed_at, ${alias}.expires_at) + INTERVAL '7 days'
      )
    )`;
  }

  return `(${alias}.status = 'active' AND ${alias}.expires_at > NOW())`;
}

async function loadSubscriptionWithClient(
  client: Queryable,
  userId: string
): Promise<Subscription | null> {
  const r = await client.query<{
    id: string;
    user_id: string;
    status: SubscriptionStatus;
    plan: string;
    slots_limit: number;
    provider: string | null;
    provider_subscription_id: string | null;
    started_at: Date | null;
    expires_at: Date | null;
    first_failed_at: Date | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT
       id, user_id, status, plan, slots_limit, provider, provider_subscription_id,
       started_at, expires_at, first_failed_at, created_at, updated_at
     FROM subscriptions
     WHERE user_id = $1::uuid
     ORDER BY created_at DESC
     LIMIT 1`,
    [userId]
  );
  const row = r.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    status: row.status,
    plan: row.plan,
    slotsLimit: row.slots_limit,
    provider: row.provider,
    providerSubscriptionId: row.provider_subscription_id,
    startedAt: row.started_at,
    expiresAt: row.expires_at,
    firstFailedAt: row.first_failed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function findGiftByRecipientArtist(
  client: Queryable,
  recipientUserId: string,
  artistUserId: string
): Promise<GiftRow | null> {
  const r = await client.query<GiftRow>(
    `SELECT id, sender_user_id, recipient_user_id, artist_user_id, idempotency_key, created_at
     FROM collection_card_gifts
     WHERE recipient_user_id = $1::uuid AND artist_user_id = $2::uuid
     LIMIT 1`,
    [recipientUserId, artistUserId]
  );
  return r.rows[0] ?? null;
}

async function findGiftBySenderIdempotency(
  client: Queryable,
  senderUserId: string,
  idempotencyKey: string
): Promise<GiftRow | null> {
  const r = await client.query<GiftRow>(
    `SELECT id, sender_user_id, recipient_user_id, artist_user_id, idempotency_key, created_at
     FROM collection_card_gifts
     WHERE sender_user_id = $1::uuid AND idempotency_key = $2::uuid
     LIMIT 1`,
    [senderUserId, idempotencyKey]
  );
  return r.rows[0] ?? null;
}

function recipientAlreadyHasArtistCardError(message: string): CollectionGiftError {
  return new CollectionGiftError(message, 'GIFT_RECIPIENT_ALREADY_HAS_CARD', 409);
}

function toSendResult(row: GiftRow, idempotentReplay: boolean): SendCollectionCardGiftResult {
  return {
    giftId: row.id,
    artistUserId: row.artist_user_id,
    recipientUserId: row.recipient_user_id,
    createdAt: row.created_at.toISOString(),
    idempotentReplay,
  };
}

export async function userHasCollectionCardGift(
  userId: string,
  artistUserId: string
): Promise<boolean> {
  if (!userId?.trim() || !artistUserId?.trim()) return false;

  try {
    const r = await query<{ one: number }>(
      `SELECT 1 AS one
       FROM collection_card_gifts
       WHERE recipient_user_id = $1::uuid AND artist_user_id = $2::uuid
       LIMIT 1`,
      [userId, artistUserId]
    );
    return r.rows.length > 0;
  } catch (error) {
    if (isMissingRelationError(error)) return false;
    throw error;
  }
}

export async function searchCollectionGiftRecipientsForUser(params: {
  senderUserId: string;
  query: string;
  artistUserId: string;
  cursor?: string | null;
  limit?: number;
}): Promise<CollectionGiftSearchPage> {
  const senderUserId = params.senderUserId.trim();
  const artistUserId = params.artistUserId.trim();
  const rawQuery = params.query.trim().replace(/^@/, '');
  const limit = Math.min(
    Math.max(params.limit ?? COLLECTION_GIFT_SEARCH_PAGE_SIZE, 1),
    COLLECTION_GIFT_SEARCH_MAX_PAGE_SIZE
  );

  if (!isUuid(senderUserId) || !isUuid(artistUserId)) {
    throw new CollectionGiftError('Invalid search parameters', 'GIFT_INVALID_REQUEST', 400);
  }
  if (rawQuery.length < COLLECTION_GIFT_SEARCH_MIN_QUERY_LENGTH) {
    return { items: [], nextCursor: null };
  }

  const cursor = decodeSearchCursor(params.cursor);
  if (params.cursor?.trim() && !cursor) {
    throw new CollectionGiftError('Invalid cursor', 'GIFT_INVALID_CURSOR', 400);
  }

  const pattern = `%${escapeIlikePattern(rawQuery)}%`;
  const values: unknown[] = [senderUserId, artistUserId, pattern, limit + 1];
  let cursorSql = '';
  if (cursor) {
    values.push(cursor.n, cursor.id);
    cursorSql = `AND (LOWER(COALESCE(NULLIF(u.site_name, ''), NULLIF(u.name, ''), NULLIF(u.username, ''), NULLIF(u.public_slug, ''), '')) , u.id)
      > ($5::text, $6::uuid)`;
  }

  const r = await query<SearchRow>(
    `SELECT
       u.id,
       u.name,
       u.username,
       u.public_slug,
       u.site_name,
       u.profile_avatar_path,
       LOWER(COALESCE(NULLIF(u.site_name, ''), NULLIF(u.name, ''), NULLIF(u.username, ''), NULLIF(u.public_slug, ''), '')) AS sort_name,
       s.id AS subscription_id,
       s.status,
       s.plan,
       s.slots_limit,
       s.provider,
       s.provider_subscription_id,
       s.started_at,
       s.expires_at,
       s.first_failed_at,
       s.created_at,
       s.updated_at,
       (
         EXISTS (
           SELECT 1
           FROM user_archive ua
           WHERE ua.user_id = u.id AND ua.artist_user_id = $2::uuid
         )
         OR EXISTS (
           SELECT 1
           FROM collection_card_gifts g
           WHERE g.recipient_user_id = u.id AND g.artist_user_id = $2::uuid
         )
       ) AS already_has_artist_card
     FROM users u
     INNER JOIN subscriptions s ON s.user_id = u.id
     WHERE u.is_active = true
       AND u.id <> $1::uuid
       AND u.id <> $2::uuid
       AND (
         u.name ILIKE $3 ESCAPE '\\'
         OR u.username ILIKE $3 ESCAPE '\\'
         OR u.public_slug ILIKE $3 ESCAPE '\\'
         OR u.site_name ILIKE $3 ESCAPE '\\'
       )
       AND ${premiumSearchSql('s')}
       ${cursorSql}
     ORDER BY sort_name ASC, u.id ASC
     LIMIT $4::int`,
    values
  );

  const premiumRows = r.rows.filter((row) => hasPremiumAccess(subscriptionFromSearchRow(row)));
  const pageRows = premiumRows.slice(0, limit);
  const hasMore = premiumRows.length > limit || r.rows.length > limit;
  const last = pageRows[pageRows.length - 1];

  return {
    items: pageRows.map((row) => ({
      userId: row.id,
      name: displayNameFromUser(row),
      nickname: nicknameFromUser(row),
      avatarUrl: avatarUrlFromPath(row.profile_avatar_path),
      hasActiveSubscription: true,
      alreadyHasArtistCard: Boolean(row.already_has_artist_card),
    })),
    nextCursor: hasMore && last ? encodeSearchCursor({ n: last.sort_name, id: last.id }) : null,
  };
}

export async function sendCollectionCardGift(params: {
  senderUserId: string;
  recipientUserId: string;
  artistUserId: string;
  idempotencyKey: string;
}): Promise<SendCollectionCardGiftResult> {
  const senderUserId = params.senderUserId.trim();
  const recipientUserId = params.recipientUserId.trim();
  const artistUserId = params.artistUserId.trim();
  const idempotencyKey = params.idempotencyKey.trim();

  if (![senderUserId, recipientUserId, artistUserId, idempotencyKey].every(isUuid)) {
    throw new CollectionGiftError('Invalid gift request', 'GIFT_INVALID_REQUEST', 400);
  }
  if (senderUserId === recipientUserId) {
    throw new CollectionGiftError('Cannot gift a card to yourself', 'GIFT_SELF', 400);
  }
  if (recipientUserId === artistUserId) {
    throw new CollectionGiftError(
      'Cannot gift an artist card to the artist owner',
      'GIFT_RECIPIENT_IS_ARTIST',
      403
    );
  }

  try {
    const result = await withTransaction(async (client: PoolClient) => {
      const existingByKey = await findGiftBySenderIdempotency(client, senderUserId, idempotencyKey);
      if (existingByKey) {
        if (
          existingByKey.recipient_user_id !== recipientUserId ||
          existingByKey.artist_user_id !== artistUserId
        ) {
          throw new CollectionGiftError(
            'Idempotency key was already used for a different gift',
            'GIFT_IDEMPOTENCY_CONFLICT',
            409
          );
        }
        return toSendResult(existingByKey, true);
      }

      await acquireRecipientArtistCollectionXactLocks(client, [
        { userId: senderUserId, artistUserId },
        { userId: recipientUserId, artistUserId },
      ]);
      await expirePendingCollectionCardExchanges(client);

      const existingGift = await findGiftByRecipientArtist(client, recipientUserId, artistUserId);
      if (existingGift) {
        if (existingGift.sender_user_id === senderUserId) {
          return toSendResult(existingGift, true);
        }
        throw recipientAlreadyHasArtistCardError(
          'This recipient already has a gifted card for this artist'
        );
      }

      const recipientArchive = await client.query<{ id: string }>(
        `SELECT id
         FROM user_archive
         WHERE user_id = $1::uuid AND artist_user_id = $2::uuid
         LIMIT 1`,
        [recipientUserId, artistUserId]
      );
      if (recipientArchive.rows[0]) {
        throw recipientAlreadyHasArtistCardError(
          'This recipient already has this artist in their collection'
        );
      }

      const senderArchive = await client.query<{ id: string; is_active: boolean | null }>(
        `SELECT id, is_active
         FROM user_archive
         WHERE user_id = $1::uuid AND artist_user_id = $2::uuid
         LIMIT 1
         FOR UPDATE`,
        [senderUserId, artistUserId]
      );
      if (!senderArchive.rows[0]) {
        const senderGift = await findGiftByRecipientArtist(client, senderUserId, artistUserId);
        if (senderGift) {
          throw new CollectionGiftError(
            'A gifted card cannot be gifted again',
            'GIFT_CARD_NOT_TRANSFERABLE',
            403
          );
        }
        throw new CollectionGiftError(
          'Artist card is not in the sender collection',
          'GIFT_ARTIST_NOT_IN_COLLECTION',
          403
        );
      }
      if (senderArchive.rows[0].is_active !== true) {
        throw new CollectionGiftError(
          'Only active artist cards can be gifted',
          'GIFT_CARD_INACTIVE',
          403
        );
      }

      if (await isArchiveCardHeldByPendingExchange(client, senderUserId, artistUserId)) {
        throw new CollectionGiftError(
          'This card is reserved by an active exchange offer',
          'GIFT_CARD_IN_EXCHANGE',
          409
        );
      }

      const recipient = await client.query<{ id: string; is_active: boolean | null }>(
        `SELECT id, is_active FROM users WHERE id = $1::uuid LIMIT 1`,
        [recipientUserId]
      );
      if (!recipient.rows[0] || recipient.rows[0].is_active === false) {
        throw new CollectionGiftError('Recipient not found', 'GIFT_RECIPIENT_NOT_FOUND', 404);
      }

      const artist = await client.query<{ id: string }>(
        `SELECT id FROM users WHERE id = $1::uuid LIMIT 1`,
        [artistUserId]
      );
      if (!artist.rows[0]) {
        throw new CollectionGiftError('Artist not found', 'GIFT_ARTIST_NOT_FOUND', 404);
      }

      const senderSubscription = await loadSubscriptionWithClient(client, senderUserId);
      if (!hasPremiumAccess(senderSubscription)) {
        throw new CollectionGiftError(
          'Active subscription required to send a gift',
          'GIFT_SENDER_SUBSCRIPTION_REQUIRED',
          403
        );
      }

      const recipientSubscription = await loadSubscriptionWithClient(client, recipientUserId);
      if (!hasPremiumAccess(recipientSubscription)) {
        throw new CollectionGiftError(
          'Recipient must have an active subscription',
          'GIFT_RECIPIENT_SUBSCRIPTION_REQUIRED',
          403
        );
      }

      const inserted = await client.query<GiftRow>(
        `INSERT INTO collection_card_gifts (
           sender_user_id, recipient_user_id, artist_user_id, idempotency_key
         ) VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid)
         ON CONFLICT DO NOTHING
         RETURNING id, sender_user_id, recipient_user_id, artist_user_id, idempotency_key, created_at`,
        [senderUserId, recipientUserId, artistUserId, idempotencyKey]
      );
      const row = inserted.rows[0];
      if (row) {
        return toSendResult(row, false);
      }

      const replayByKey = await findGiftBySenderIdempotency(client, senderUserId, idempotencyKey);
      if (replayByKey) {
        return toSendResult(replayByKey, true);
      }
      const replayByArtist = await findGiftByRecipientArtist(client, recipientUserId, artistUserId);
      if (replayByArtist && replayByArtist.sender_user_id === senderUserId) {
        return toSendResult(replayByArtist, true);
      }
      throw recipientAlreadyHasArtistCardError(
        'This recipient already has a gifted card for this artist'
      );
    });

    if (!result.idempotentReplay) {
      try {
        await insertCollectionGiftReceivedUserNotification({
          giftId: result.giftId,
          recipientUserId: result.recipientUserId,
          senderUserId,
          artistUserId,
        });
      } catch (notifyErr) {
        console.error('sendCollectionCardGift: gift notification insert failed', notifyErr);
      }
    }

    return result;
  } catch (error) {
    if (error instanceof RecipientArtistCollectionLockBusyError) throw error;
    if (error instanceof CollectionGiftError) throw error;
    if (isMissingRelationError(error)) {
      throw new CollectionGiftError('Gifts are unavailable', 'GIFT_UNAVAILABLE', 503);
    }
    throw error;
  }
}

export async function deleteCollectionCardGift(
  recipientUserId: string,
  artistUserId: string
): Promise<boolean> {
  if (!isUuid(recipientUserId) || !isUuid(artistUserId)) return false;

  try {
    const r = await query(
      `DELETE FROM collection_card_gifts
       WHERE recipient_user_id = $1::uuid AND artist_user_id = $2::uuid`,
      [recipientUserId, artistUserId]
    );
    return (r.rowCount ?? 0) > 0;
  } catch (error) {
    if (isMissingRelationError(error)) return false;
    throw error;
  }
}

export async function listRecipientGiftArchiveArtists(
  recipientUserId: string,
  ownedArtistUserIds: Iterable<string>
): Promise<CollectionGiftArchiveArtistDto[]> {
  const owned = new Set([...ownedArtistUserIds].map((id) => id.trim()).filter(Boolean));

  try {
    const r = await query<GiftArchiveRow>(
      `SELECT
         g.id,
         g.artist_user_id,
         g.created_at,
         u.public_slug,
         u.site_name,
         u.name,
         u.genre_code,
         ge.label_en,
         ge.label_ru,
         u.header_images
       FROM collection_card_gifts g
       JOIN users u ON u.id = g.artist_user_id
       LEFT JOIN genres ge ON ge.code = u.genre_code
       WHERE g.recipient_user_id = $1::uuid
       ORDER BY g.created_at ASC`,
      [recipientUserId]
    );

    return r.rows
      .filter((row) => !owned.has(row.artist_user_id))
      .map((row) => {
        const genreCode = row.genre_code || 'other';
        return {
          id: row.id,
          artistUserId: row.artist_user_id,
          slug: row.public_slug?.trim() || '',
          name: row.site_name?.trim() || row.name?.trim() || row.public_slug?.trim() || 'Artist',
          genreCode,
          genreLabel: {
            en: row.label_en || 'Other',
            ru: row.label_ru || 'Другое',
          },
          cover: pickFirstHeaderCover(row.artist_user_id, row.header_images),
          addedAt: row.created_at.toISOString(),
          isActive: true,
          lockedUntil: null,
          isLocked: false,
          isGift: true as const,
        };
      });
  } catch (error) {
    if (isMissingRelationError(error)) return [];
    throw error;
  }
}

export async function viewerHasPremiumAccessViaGift(
  viewerUserId: string,
  artistUserId: string
): Promise<boolean> {
  const [subscription, gifted] = await Promise.all([
    getViewerSubscription(viewerUserId),
    userHasCollectionCardGift(viewerUserId, artistUserId),
  ]);
  return gifted && hasPremiumAccess(subscription);
}
