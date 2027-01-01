/**
 * Collection card exchanges: recipient search, offers, accept/decline.
 * Gifted cards cannot be exchanged. Locked archive cards can.
 */

import type { PoolClient, QueryResult } from 'pg';

import { isMissingRelationError, query, withTransaction } from './db';
import { insertCollectionExchangeReceivedUserNotification } from './user-notifications-db';
import {
  expirePendingCollectionCardExchanges,
  isArchiveCardHeldByPendingExchange,
  isArchiveCardOfferedInPendingExchange,
} from './collection-card-exchange-holds';
import {
  acquireRecipientArtistCollectionXactLocks,
  RecipientArtistCollectionLockBusyError,
} from './recipient-artist-collection-lock';
import { hasPremiumAccess } from './subscription-access';
import { isSubscriptionAutoRenewEnabled } from './subscription-feature-flag';
import { getViewerSubscription, type Subscription, type SubscriptionStatus } from './subscriptions';

export const COLLECTION_EXCHANGE_SEARCH_PAGE_SIZE = 20;
export const COLLECTION_EXCHANGE_SEARCH_MAX_PAGE_SIZE = 20;
export const COLLECTION_EXCHANGE_SEARCH_MIN_QUERY_LENGTH = 1;
export const COLLECTION_EXCHANGE_TTL_DAYS = 7;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type CollectionExchangeStatus = 'pending' | 'accepted' | 'declined' | 'expired';

export class CollectionExchangeError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode: number
  ) {
    super(message);
    this.name = 'CollectionExchangeError';
  }
}

export type CollectionExchangeRecipientDto = {
  userId: string;
  name: string;
  nickname: string;
  avatarUrl: string | null;
  hasActiveSubscription: boolean;
  alreadyHasArtistCard: boolean;
};

export type CollectionExchangeSearchPage = {
  items: CollectionExchangeRecipientDto[];
  nextCursor: string | null;
};

export type CollectionExchangeCardDto = {
  artistUserId: string;
  slug: string;
  name: string;
  genreCode: string;
  genreLabel: { en: string; ru: string };
  cover: string | null;
  lockedUntil: string | null;
};

export type CollectionExchangePartyDto = {
  userId: string;
  name: string;
  nickname: string;
  avatarUrl: string | null;
  hasActiveSubscription: boolean;
};

export type CollectionExchangeDto = {
  id: string;
  status: CollectionExchangeStatus;
  direction: 'incoming' | 'outgoing';
  createdAt: string;
  expiresAt: string;
  respondedAt: string | null;
  offeredCard: CollectionExchangeCardDto;
  requestedCard: CollectionExchangeCardDto;
  counterparty: CollectionExchangePartyDto;
};

export type CollectionExchangesListDto = {
  incoming: CollectionExchangeDto[];
  outgoing: CollectionExchangeDto[];
  history: CollectionExchangeDto[];
  incomingCount: number;
  pendingOfferedArtistUserIds: string[];
};

type Queryable = {
  query: <T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params?: unknown[]
  ) => Promise<QueryResult<T>>;
};

type ExchangeRow = {
  id: string;
  sender_user_id: string;
  recipient_user_id: string;
  offered_artist_user_id: string;
  requested_artist_user_id: string;
  status: CollectionExchangeStatus;
  idempotency_key: string;
  created_at: Date;
  expires_at: Date;
  responded_at: Date | null;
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

type ArchiveCardRow = {
  id: string;
  user_id: string;
  artist_user_id: string;
  created_at: Date;
  is_active: boolean | null;
  locked_until: Date | null;
  public_slug: string | null;
  site_name: string | null;
  name: string | null;
  genre_code: string | null;
  label_en: string | null;
  label_ru: string | null;
  header_images: unknown;
};

type UserPartyRow = {
  id: string;
  name: string | null;
  username: string | null;
  public_slug: string | null;
  site_name: string | null;
  profile_avatar_path: string | null;
};

type SearchCursor = { n: string; id: string };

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

function toLockedUntilIso(value: Date | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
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

function cardFromRow(row: ArchiveCardRow): CollectionExchangeCardDto {
  const genreCode = row.genre_code || 'other';
  return {
    artistUserId: row.artist_user_id,
    slug: row.public_slug?.trim() || '',
    name: row.site_name?.trim() || row.name?.trim() || row.public_slug?.trim() || 'Artist',
    genreCode,
    genreLabel: {
      en: row.label_en || 'Other',
      ru: row.label_ru || 'Другое',
    },
    cover: pickFirstHeaderCover(row.artist_user_id, row.header_images),
    lockedUntil: toLockedUntilIso(row.locked_until),
  };
}

async function expirePendingOffers(client?: Queryable): Promise<void> {
  await expirePendingCollectionCardExchanges(client ?? { query });
}

function pgErrorCode(error: unknown): string {
  if (!error || typeof error !== 'object' || !('code' in error)) return '';
  return String((error as { code?: string }).code ?? '');
}

function pgConstraintName(error: unknown): string {
  if (!error || typeof error !== 'object') return '';
  const constraint = (error as { constraint?: string }).constraint;
  return typeof constraint === 'string' ? constraint : '';
}

function isDeadlockOrLockTimeout(error: unknown): boolean {
  const code = pgErrorCode(error);
  if (code === '40P01' || code === '55P03') return true;
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  return message.includes('deadlock') || message.includes('lock timeout');
}

async function assertArchiveCardAvailableForExchange(
  client: Queryable,
  ownerUserId: string,
  artistUserId: string
): Promise<void> {
  if (await isArchiveCardHeldByPendingExchange(client, ownerUserId, artistUserId)) {
    throw new CollectionExchangeError(
      'This card already has an active exchange offer',
      'EXCHANGE_CARD_ALREADY_OFFERED',
      409
    );
  }
}

function assertOwnedArchiveCardIsActive(
  row: ArchiveCardRow | null | undefined,
  inactiveCode: string
): asserts row is ArchiveCardRow {
  if (!row) return;
  if (row.is_active !== true) {
    throw new CollectionExchangeError(
      'Only active artist cards can be exchanged',
      inactiveCode,
      403
    );
  }
}

async function userOwnsArchiveCard(
  client: Queryable,
  userId: string,
  artistUserId: string
): Promise<ArchiveCardRow | null> {
  const r = await client.query<ArchiveCardRow>(
    `SELECT
       ua.id, ua.user_id, ua.artist_user_id, ua.created_at, ua.is_active, ua.locked_until,
       u.public_slug, u.site_name, u.name, u.genre_code, g.label_en, g.label_ru, u.header_images
     FROM user_archive ua
     JOIN users u ON u.id = ua.artist_user_id
     LEFT JOIN genres g ON g.code = u.genre_code
     WHERE ua.user_id = $1::uuid AND ua.artist_user_id = $2::uuid
     LIMIT 1
     FOR UPDATE OF ua`,
    [userId, artistUserId]
  );
  return r.rows[0] ?? null;
}

async function userHasArtistCard(
  client: Queryable,
  userId: string,
  artistUserId: string
): Promise<boolean> {
  const archive = await client.query<{ id: string }>(
    `SELECT id FROM user_archive
     WHERE user_id = $1::uuid AND artist_user_id = $2::uuid
     LIMIT 1`,
    [userId, artistUserId]
  );
  if (archive.rows[0]) return true;
  const gift = await client.query<{ id: string }>(
    `SELECT id FROM collection_card_gifts
     WHERE recipient_user_id = $1::uuid AND artist_user_id = $2::uuid
     LIMIT 1`,
    [userId, artistUserId]
  );
  return Boolean(gift.rows[0]);
}

async function userHasGiftCard(
  client: Queryable,
  userId: string,
  artistUserId: string
): Promise<boolean> {
  const gift = await client.query<{ id: string }>(
    `SELECT id FROM collection_card_gifts
     WHERE recipient_user_id = $1::uuid AND artist_user_id = $2::uuid
     LIMIT 1`,
    [userId, artistUserId]
  );
  return Boolean(gift.rows[0]);
}

function archiveOwnerArtistKey(ownerUserId: string, artistUserId: string): string {
  return `${ownerUserId}:${artistUserId}`;
}

function resolveExchangeCard(
  artistUserId: string,
  ownerUserId: string,
  archiveByPair: Map<string, CollectionExchangeCardDto>,
  artistOnlyById: Map<string, CollectionExchangeCardDto>
): CollectionExchangeCardDto | null {
  return (
    archiveByPair.get(archiveOwnerArtistKey(ownerUserId, artistUserId)) ??
    artistOnlyById.get(artistUserId) ??
    null
  );
}

function buildExchangeDtoFromMaps(
  row: ExchangeRow,
  viewerUserId: string,
  archiveByPair: Map<string, CollectionExchangeCardDto>,
  artistOnlyById: Map<string, CollectionExchangeCardDto>,
  parties: Map<string, CollectionExchangePartyDto>
): CollectionExchangeDto | null {
  const direction = row.sender_user_id === viewerUserId ? 'outgoing' : 'incoming';
  const counterpartyId = direction === 'outgoing' ? row.recipient_user_id : row.sender_user_id;
  const offeredOwner = row.status === 'accepted' ? row.recipient_user_id : row.sender_user_id;
  const requestedOwner = row.status === 'accepted' ? row.sender_user_id : row.recipient_user_id;
  const offered = resolveExchangeCard(
    row.offered_artist_user_id,
    offeredOwner,
    archiveByPair,
    artistOnlyById
  );
  const requested = resolveExchangeCard(
    row.requested_artist_user_id,
    requestedOwner,
    archiveByPair,
    artistOnlyById
  );
  const counterparty = parties.get(counterpartyId);
  if (!offered || !requested || !counterparty) return null;
  return {
    id: row.id,
    status: row.status,
    direction,
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    expiresAt: toIso(row.expires_at) ?? new Date(0).toISOString(),
    respondedAt: toIso(row.responded_at),
    offeredCard: offered,
    requestedCard: requested,
    counterparty,
  };
}

async function loadArchiveCardsByOwnerPairs(
  client: Queryable,
  pairs: Array<{ ownerUserId: string; artistUserId: string }>
): Promise<Map<string, CollectionExchangeCardDto>> {
  const map = new Map<string, CollectionExchangeCardDto>();
  const seen = new Set<string>();
  const ownerIds: string[] = [];
  const artistIds: string[] = [];
  for (const pair of pairs) {
    const key = archiveOwnerArtistKey(pair.ownerUserId, pair.artistUserId);
    if (seen.has(key)) continue;
    seen.add(key);
    ownerIds.push(pair.ownerUserId);
    artistIds.push(pair.artistUserId);
  }
  if (ownerIds.length === 0) return map;

  const r = await client.query<ArchiveCardRow>(
    `SELECT
       ua.id, ua.user_id, ua.artist_user_id, ua.created_at, ua.is_active, ua.locked_until,
       u.public_slug, u.site_name, u.name, u.genre_code, g.label_en, g.label_ru, u.header_images
     FROM user_archive ua
     JOIN users u ON u.id = ua.artist_user_id
     LEFT JOIN genres g ON g.code = u.genre_code
     JOIN unnest($1::uuid[], $2::uuid[]) AS pair(owner_id, artist_id)
       ON ua.user_id = pair.owner_id AND ua.artist_user_id = pair.artist_id`,
    [ownerIds, artistIds]
  );
  for (const row of r.rows) {
    map.set(archiveOwnerArtistKey(row.user_id, row.artist_user_id), cardFromRow(row));
  }
  return map;
}

async function loadArtistOnlyCardsBatch(
  client: Queryable,
  artistUserIds: string[]
): Promise<Map<string, CollectionExchangeCardDto>> {
  const map = new Map<string, CollectionExchangeCardDto>();
  const unique = [...new Set(artistUserIds)];
  if (unique.length === 0) return map;

  const r = await client.query<ArchiveCardRow>(
    `SELECT
       u.id, u.id AS user_id, u.id AS artist_user_id, NOW() AS created_at,
       true AS is_active, NULL::timestamptz AS locked_until,
       u.public_slug, u.site_name, u.name, u.genre_code, g.label_en, g.label_ru, u.header_images
     FROM users u
     LEFT JOIN genres g ON g.code = u.genre_code
     WHERE u.id = ANY($1::uuid[])`,
    [unique]
  );
  for (const row of r.rows) {
    map.set(row.artist_user_id, cardFromRow(row));
  }
  return map;
}

async function loadPartiesBatch(
  client: Queryable,
  userIds: string[]
): Promise<Map<string, CollectionExchangePartyDto>> {
  const map = new Map<string, CollectionExchangePartyDto>();
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return map;

  const users = await client.query<UserPartyRow>(
    `SELECT id, name, username, public_slug, site_name, profile_avatar_path
     FROM users WHERE id = ANY($1::uuid[])`,
    [unique]
  );
  const subscriptions = await client.query<{
    user_id: string;
    id: string;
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
    `SELECT DISTINCT ON (user_id)
       user_id, id, status, plan, slots_limit, provider, provider_subscription_id,
       started_at, expires_at, first_failed_at, created_at, updated_at
     FROM subscriptions
     WHERE user_id = ANY($1::uuid[])
     ORDER BY user_id, created_at DESC`,
    [unique]
  );
  const subscriptionByUser = new Map(subscriptions.rows.map((row) => [row.user_id, row]));

  for (const row of users.rows) {
    const subRow = subscriptionByUser.get(row.id);
    const subscription: Subscription | null = subRow
      ? {
          id: subRow.id,
          userId: subRow.user_id,
          status: subRow.status,
          plan: subRow.plan,
          slotsLimit: subRow.slots_limit,
          provider: subRow.provider,
          providerSubscriptionId: subRow.provider_subscription_id,
          startedAt: subRow.started_at,
          expiresAt: subRow.expires_at,
          firstFailedAt: subRow.first_failed_at,
          createdAt: subRow.created_at,
          updatedAt: subRow.updated_at,
        }
      : null;
    map.set(row.id, {
      userId: row.id,
      name: displayNameFromUser(row),
      nickname: nicknameFromUser(row),
      avatarUrl: avatarUrlFromPath(row.profile_avatar_path),
      hasActiveSubscription: hasPremiumAccess(subscription),
    });
  }
  return map;
}

async function toExchangeDto(
  client: Queryable,
  row: ExchangeRow,
  viewerUserId: string
): Promise<CollectionExchangeDto | null> {
  const direction = row.sender_user_id === viewerUserId ? 'outgoing' : 'incoming';
  const counterpartyId = direction === 'outgoing' ? row.recipient_user_id : row.sender_user_id;
  const offeredOwner = row.status === 'accepted' ? row.recipient_user_id : row.sender_user_id;
  const requestedOwner = row.status === 'accepted' ? row.sender_user_id : row.recipient_user_id;
  const [archiveByPair, artistOnlyById, parties] = await Promise.all([
    loadArchiveCardsByOwnerPairs(client, [
      { ownerUserId: offeredOwner, artistUserId: row.offered_artist_user_id },
      { ownerUserId: requestedOwner, artistUserId: row.requested_artist_user_id },
    ]),
    loadArtistOnlyCardsBatch(client, [row.offered_artist_user_id, row.requested_artist_user_id]),
    loadPartiesBatch(client, [counterpartyId]),
  ]);
  return buildExchangeDtoFromMaps(row, viewerUserId, archiveByPair, artistOnlyById, parties);
}

async function findExchangeById(
  client: Queryable,
  exchangeId: string
): Promise<ExchangeRow | null> {
  const r = await client.query<ExchangeRow>(
    `SELECT id, sender_user_id, recipient_user_id, offered_artist_user_id, requested_artist_user_id,
            status, idempotency_key, created_at, expires_at, responded_at
     FROM collection_card_exchanges
     WHERE id = $1::uuid
     LIMIT 1
     FOR UPDATE`,
    [exchangeId]
  );
  return r.rows[0] ?? null;
}

async function findExchangeBySenderIdempotency(
  client: Queryable,
  senderUserId: string,
  idempotencyKey: string
): Promise<ExchangeRow | null> {
  const r = await client.query<ExchangeRow>(
    `SELECT id, sender_user_id, recipient_user_id, offered_artist_user_id, requested_artist_user_id,
            status, idempotency_key, created_at, expires_at, responded_at
     FROM collection_card_exchanges
     WHERE sender_user_id = $1::uuid AND idempotency_key = $2::uuid
     LIMIT 1
     FOR UPDATE`,
    [senderUserId, idempotencyKey]
  );
  return r.rows[0] ?? null;
}

function replayOrConflictExistingExchange(
  existing: ExchangeRow,
  recipientUserId: string,
  offeredArtistUserId: string,
  requestedArtistUserId: string
): void {
  if (
    existing.recipient_user_id !== recipientUserId ||
    existing.offered_artist_user_id !== offeredArtistUserId ||
    existing.requested_artist_user_id !== requestedArtistUserId
  ) {
    throw new CollectionExchangeError(
      'Idempotency key was already used for a different exchange',
      'EXCHANGE_IDEMPOTENCY_CONFLICT',
      409
    );
  }
}

function wrapExchangeError(error: unknown): never {
  if (error instanceof RecipientArtistCollectionLockBusyError) throw error;
  if (error instanceof CollectionExchangeError) throw error;
  if (isDeadlockOrLockTimeout(error)) {
    throw new RecipientArtistCollectionLockBusyError();
  }
  if (isMissingRelationError(error)) {
    throw new CollectionExchangeError('Exchanges are unavailable', 'EXCHANGE_UNAVAILABLE', 503);
  }
  throw error;
}

export async function searchCollectionExchangeRecipientsForUser(params: {
  senderUserId: string;
  query: string;
  artistUserId: string;
  cursor?: string | null;
  limit?: number;
}): Promise<CollectionExchangeSearchPage> {
  const senderUserId = params.senderUserId.trim();
  const artistUserId = params.artistUserId.trim();
  const rawQuery = params.query.trim().replace(/^@/, '');
  const limit = Math.min(
    Math.max(params.limit ?? COLLECTION_EXCHANGE_SEARCH_PAGE_SIZE, 1),
    COLLECTION_EXCHANGE_SEARCH_MAX_PAGE_SIZE
  );

  if (!isUuid(senderUserId) || !isUuid(artistUserId)) {
    throw new CollectionExchangeError('Invalid search parameters', 'EXCHANGE_INVALID_REQUEST', 400);
  }

  const senderSubscription = await getViewerSubscription(senderUserId);
  if (!hasPremiumAccess(senderSubscription)) {
    throw new CollectionExchangeError(
      'Active subscription required to exchange cards',
      'EXCHANGE_SENDER_SUBSCRIPTION_REQUIRED',
      403
    );
  }

  const senderArchive = await query<{ id: string; is_active: boolean | null }>(
    `SELECT id, is_active FROM user_archive
     WHERE user_id = $1::uuid AND artist_user_id = $2::uuid AND is_active = true
     LIMIT 1`,
    [senderUserId, artistUserId]
  );
  if (!senderArchive.rows[0]) {
    const senderGift = await query<{ id: string }>(
      `SELECT id FROM collection_card_gifts
       WHERE recipient_user_id = $1::uuid AND artist_user_id = $2::uuid
       LIMIT 1`,
      [senderUserId, artistUserId]
    );
    if (senderGift.rows[0]) {
      throw new CollectionExchangeError(
        'A gifted card cannot be exchanged',
        'EXCHANGE_CARD_NOT_TRANSFERABLE',
        403
      );
    }
    throw new CollectionExchangeError(
      'Offered card is not in the sender collection',
      'EXCHANGE_OFFERED_CARD_MISSING',
      403
    );
  }

  if (rawQuery.length < COLLECTION_EXCHANGE_SEARCH_MIN_QUERY_LENGTH) {
    return { items: [], nextCursor: null };
  }

  const cursor = decodeSearchCursor(params.cursor);
  if (params.cursor?.trim() && !cursor) {
    throw new CollectionExchangeError('Invalid cursor', 'EXCHANGE_INVALID_CURSOR', 400);
  }

  const values: unknown[] = [senderUserId, artistUserId, limit + 1];
  let querySql = '';
  if (rawQuery) {
    values.push(`%${escapeIlikePattern(rawQuery)}%`);
    querySql = `AND (
         u.name ILIKE $4 ESCAPE '\\'
         OR u.username ILIKE $4 ESCAPE '\\'
         OR u.public_slug ILIKE $4 ESCAPE '\\'
         OR u.site_name ILIKE $4 ESCAPE '\\'
       )`;
  }
  let cursorSql = '';
  if (cursor) {
    const nIndex = values.length + 1;
    values.push(cursor.n, cursor.id);
    cursorSql = `AND (LOWER(COALESCE(NULLIF(u.site_name, ''), NULLIF(u.name, ''), NULLIF(u.username, ''), NULLIF(u.public_slug, ''), '')) , u.id)
      > ($${nIndex}::text, $${nIndex + 1}::uuid)`;
  }

  try {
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
             SELECT 1 FROM user_archive ua
             WHERE ua.user_id = u.id AND ua.artist_user_id = $2::uuid
           )
           OR EXISTS (
             SELECT 1 FROM collection_card_gifts g
             WHERE g.recipient_user_id = u.id AND g.artist_user_id = $2::uuid
           )
         ) AS already_has_artist_card
       FROM users u
       INNER JOIN subscriptions s ON s.user_id = u.id
       WHERE u.is_active = true
         AND u.id <> $1::uuid
         AND u.id <> $2::uuid
         ${querySql}
         AND ${premiumSearchSql('s')}
         ${cursorSql}
       ORDER BY sort_name ASC, u.id ASC
       LIMIT $3::int`,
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
  } catch (error) {
    wrapExchangeError(error);
  }
}

export async function listCollectionExchangeRecipientCards(params: {
  viewerUserId: string;
  recipientUserId: string;
  offeredArtistUserId: string;
}): Promise<CollectionExchangeCardDto[]> {
  const viewerUserId = params.viewerUserId.trim();
  const recipientUserId = params.recipientUserId.trim();
  const offeredArtistUserId = params.offeredArtistUserId.trim();
  if (
    !isUuid(viewerUserId) ||
    !isUuid(recipientUserId) ||
    !isUuid(offeredArtistUserId) ||
    viewerUserId === recipientUserId
  ) {
    throw new CollectionExchangeError('Invalid recipient', 'EXCHANGE_INVALID_REQUEST', 400);
  }

  const [viewerSubscription, recipientSubscription] = await Promise.all([
    getViewerSubscription(viewerUserId),
    getViewerSubscription(recipientUserId),
  ]);
  if (!hasPremiumAccess(viewerSubscription) || !hasPremiumAccess(recipientSubscription)) {
    throw new CollectionExchangeError(
      'Both participants must have an active subscription',
      'EXCHANGE_SUBSCRIPTION_REQUIRED',
      403
    );
  }

  const viewerArchive = await query<{ id: string; is_active: boolean | null }>(
    `SELECT id, is_active FROM user_archive
     WHERE user_id = $1::uuid AND artist_user_id = $2::uuid AND is_active = true
     LIMIT 1`,
    [viewerUserId, offeredArtistUserId]
  );
  if (!viewerArchive.rows[0]) {
    const viewerGift = await query<{ id: string }>(
      `SELECT id FROM collection_card_gifts
       WHERE recipient_user_id = $1::uuid AND artist_user_id = $2::uuid
       LIMIT 1`,
      [viewerUserId, offeredArtistUserId]
    );
    if (viewerGift.rows[0]) {
      throw new CollectionExchangeError(
        'A gifted card cannot be exchanged',
        'EXCHANGE_CARD_NOT_TRANSFERABLE',
        403
      );
    }
    throw new CollectionExchangeError(
      'Offered card is not in the sender collection',
      'EXCHANGE_OFFERED_CARD_MISSING',
      403
    );
  }

  try {
    const r = await query<ArchiveCardRow>(
      `SELECT
         ua.id, ua.user_id, ua.artist_user_id, ua.created_at, ua.is_active, ua.locked_until,
         u.public_slug, u.site_name, u.name, u.genre_code, g.label_en, g.label_ru, u.header_images
       FROM user_archive ua
       JOIN users u ON u.id = ua.artist_user_id
       LEFT JOIN genres g ON g.code = u.genre_code
       WHERE ua.user_id = $1::uuid
         AND ua.is_active = true
         AND NOT EXISTS (
           SELECT 1 FROM user_archive owned
           WHERE owned.user_id = $2::uuid AND owned.artist_user_id = ua.artist_user_id
         )
         AND NOT EXISTS (
           SELECT 1 FROM collection_card_gifts gift
           WHERE gift.recipient_user_id = $2::uuid AND gift.artist_user_id = ua.artist_user_id
         )
         AND NOT EXISTS (
           SELECT 1 FROM collection_card_exchanges ex
           WHERE ex.status = 'pending'
             AND ex.expires_at > NOW()
             AND ex.recipient_user_id = $1::uuid
             AND ex.requested_artist_user_id = ua.artist_user_id
         )
       ORDER BY ua.created_at ASC`,
      [recipientUserId, viewerUserId]
    );
    return r.rows.map(cardFromRow);
  } catch (error) {
    wrapExchangeError(error);
  }
}

export async function listCollectionExchangesForUser(
  userId: string
): Promise<CollectionExchangesListDto> {
  if (!isUuid(userId)) {
    throw new CollectionExchangeError('Invalid user', 'EXCHANGE_INVALID_REQUEST', 400);
  }

  try {
    await expirePendingOffers();
    const r = await query<ExchangeRow>(
      `SELECT id, sender_user_id, recipient_user_id, offered_artist_user_id, requested_artist_user_id,
              status, idempotency_key, created_at, expires_at, responded_at
       FROM collection_card_exchanges
       WHERE sender_user_id = $1::uuid OR recipient_user_id = $1::uuid
       ORDER BY created_at DESC`,
      [userId]
    );

    const pairs: Array<{ ownerUserId: string; artistUserId: string }> = [];
    const counterpartyIds: string[] = [];
    const artistIdsForFallback: string[] = [];

    for (const row of r.rows) {
      const direction = row.sender_user_id === userId ? 'outgoing' : 'incoming';
      const counterpartyId = direction === 'outgoing' ? row.recipient_user_id : row.sender_user_id;
      counterpartyIds.push(counterpartyId);
      const offeredOwner = row.status === 'accepted' ? row.recipient_user_id : row.sender_user_id;
      const requestedOwner = row.status === 'accepted' ? row.sender_user_id : row.recipient_user_id;
      pairs.push({ ownerUserId: offeredOwner, artistUserId: row.offered_artist_user_id });
      pairs.push({ ownerUserId: requestedOwner, artistUserId: row.requested_artist_user_id });
      artistIdsForFallback.push(row.offered_artist_user_id, row.requested_artist_user_id);
    }

    const client: Queryable = { query };
    const [archiveByPair, artistOnlyById, parties] = await Promise.all([
      loadArchiveCardsByOwnerPairs(client, pairs),
      loadArtistOnlyCardsBatch(client, artistIdsForFallback),
      loadPartiesBatch(client, counterpartyIds),
    ]);

    const items: CollectionExchangeDto[] = [];
    for (const row of r.rows) {
      const dto = buildExchangeDtoFromMaps(row, userId, archiveByPair, artistOnlyById, parties);
      if (dto) items.push(dto);
    }

    const incoming = items.filter(
      (item) => item.direction === 'incoming' && item.status === 'pending'
    );
    const outgoing = items.filter(
      (item) => item.direction === 'outgoing' && item.status === 'pending'
    );
    const history = items.filter((item) => item.status !== 'pending');
    return {
      incoming,
      outgoing,
      history,
      incomingCount: incoming.length,
      pendingOfferedArtistUserIds: outgoing.map((item) => item.offeredCard.artistUserId),
    };
  } catch (error) {
    wrapExchangeError(error);
  }
}

export async function getCollectionExchangeForUser(
  userId: string,
  exchangeId: string
): Promise<CollectionExchangeDto> {
  if (!isUuid(userId) || !isUuid(exchangeId)) {
    throw new CollectionExchangeError('Invalid exchange', 'EXCHANGE_INVALID_REQUEST', 400);
  }
  try {
    await expirePendingOffers();
    const r = await query<ExchangeRow>(
      `SELECT id, sender_user_id, recipient_user_id, offered_artist_user_id, requested_artist_user_id,
              status, idempotency_key, created_at, expires_at, responded_at
       FROM collection_card_exchanges
       WHERE id = $1::uuid
       LIMIT 1`,
      [exchangeId]
    );
    const row = r.rows[0];
    if (!row || (row.sender_user_id !== userId && row.recipient_user_id !== userId)) {
      throw new CollectionExchangeError('Exchange not found', 'EXCHANGE_NOT_FOUND', 404);
    }
    const dto = await toExchangeDto({ query }, row, userId);
    if (!dto) {
      throw new CollectionExchangeError('Exchange not found', 'EXCHANGE_NOT_FOUND', 404);
    }
    return dto;
  } catch (error) {
    wrapExchangeError(error);
  }
}

export async function sendCollectionCardExchange(params: {
  senderUserId: string;
  recipientUserId: string;
  offeredArtistUserId: string;
  requestedArtistUserId: string;
  idempotencyKey: string;
}): Promise<CollectionExchangeDto> {
  const senderUserId = params.senderUserId.trim();
  const recipientUserId = params.recipientUserId.trim();
  const offeredArtistUserId = params.offeredArtistUserId.trim();
  const requestedArtistUserId = params.requestedArtistUserId.trim();
  const idempotencyKey = params.idempotencyKey.trim();

  if (
    ![
      senderUserId,
      recipientUserId,
      offeredArtistUserId,
      requestedArtistUserId,
      idempotencyKey,
    ].every(isUuid)
  ) {
    throw new CollectionExchangeError('Invalid exchange request', 'EXCHANGE_INVALID_REQUEST', 400);
  }
  if (senderUserId === recipientUserId) {
    throw new CollectionExchangeError('Cannot exchange with yourself', 'EXCHANGE_SELF', 400);
  }
  if (offeredArtistUserId === requestedArtistUserId) {
    throw new CollectionExchangeError(
      'Cannot exchange a card for the same artist',
      'EXCHANGE_SAME_CARD',
      400
    );
  }

  try {
    const result = await withTransaction(async (client: PoolClient) => {
      await expirePendingOffers(client);
      const existingByKey = await findExchangeBySenderIdempotency(
        client,
        senderUserId,
        idempotencyKey
      );
      if (existingByKey) {
        replayOrConflictExistingExchange(
          existingByKey,
          recipientUserId,
          offeredArtistUserId,
          requestedArtistUserId
        );
        const replay = await toExchangeDto(client, existingByKey, senderUserId);
        if (!replay) {
          throw new CollectionExchangeError('Exchange not found', 'EXCHANGE_NOT_FOUND', 404);
        }
        return { dto: replay, created: false };
      }

      await acquireRecipientArtistCollectionXactLocks(client, [
        { userId: senderUserId, artistUserId: offeredArtistUserId },
        { userId: recipientUserId, artistUserId: requestedArtistUserId },
        { userId: recipientUserId, artistUserId: offeredArtistUserId },
        { userId: senderUserId, artistUserId: requestedArtistUserId },
      ]);

      const existingAfterLock = await findExchangeBySenderIdempotency(
        client,
        senderUserId,
        idempotencyKey
      );
      if (existingAfterLock) {
        replayOrConflictExistingExchange(
          existingAfterLock,
          recipientUserId,
          offeredArtistUserId,
          requestedArtistUserId
        );
        const replay = await toExchangeDto(client, existingAfterLock, senderUserId);
        if (!replay) {
          throw new CollectionExchangeError('Exchange not found', 'EXCHANGE_NOT_FOUND', 404);
        }
        return { dto: replay, created: false };
      }

      if (await userHasGiftCard(client, senderUserId, offeredArtistUserId)) {
        throw new CollectionExchangeError(
          'A gifted card cannot be exchanged',
          'EXCHANGE_CARD_NOT_TRANSFERABLE',
          403
        );
      }
      if (await userHasGiftCard(client, recipientUserId, requestedArtistUserId)) {
        throw new CollectionExchangeError(
          'A gifted card cannot be exchanged',
          'EXCHANGE_CARD_NOT_TRANSFERABLE',
          403
        );
      }

      const offered = await userOwnsArchiveCard(client, senderUserId, offeredArtistUserId);
      if (!offered) {
        throw new CollectionExchangeError(
          'Offered card is not in the sender collection',
          'EXCHANGE_OFFERED_CARD_MISSING',
          403
        );
      }
      assertOwnedArchiveCardIsActive(offered, 'EXCHANGE_OFFERED_CARD_INACTIVE');
      const requested = await userOwnsArchiveCard(client, recipientUserId, requestedArtistUserId);
      if (!requested) {
        throw new CollectionExchangeError(
          'Requested card is not in the recipient collection',
          'EXCHANGE_REQUESTED_CARD_MISSING',
          403
        );
      }
      assertOwnedArchiveCardIsActive(requested, 'EXCHANGE_REQUESTED_CARD_INACTIVE');
      if (await userHasArtistCard(client, recipientUserId, offeredArtistUserId)) {
        throw new CollectionExchangeError(
          'The recipient already has this artist card',
          'EXCHANGE_RECIPIENT_ALREADY_HAS_CARD',
          409
        );
      }
      if (await userHasArtistCard(client, senderUserId, requestedArtistUserId)) {
        throw new CollectionExchangeError(
          'You already have this artist card',
          'EXCHANGE_SENDER_ALREADY_HAS_CARD',
          409
        );
      }

      const senderSubscription = await loadSubscriptionWithClient(client, senderUserId);
      const recipientSubscription = await loadSubscriptionWithClient(client, recipientUserId);
      if (!hasPremiumAccess(senderSubscription) || !hasPremiumAccess(recipientSubscription)) {
        throw new CollectionExchangeError(
          'Both participants must have an active subscription',
          'EXCHANGE_SUBSCRIPTION_REQUIRED',
          403
        );
      }

      await assertArchiveCardAvailableForExchange(client, senderUserId, offeredArtistUserId);
      if (
        await isArchiveCardOfferedInPendingExchange(client, recipientUserId, requestedArtistUserId)
      ) {
        throw new CollectionExchangeError(
          'This card already has an active exchange offer',
          'EXCHANGE_CARD_ALREADY_OFFERED',
          409
        );
      }

      let inserted;
      await client.query('SAVEPOINT exchange_insert');
      try {
        inserted = await client.query<ExchangeRow>(
          `INSERT INTO collection_card_exchanges (
             sender_user_id, recipient_user_id, offered_artist_user_id, requested_artist_user_id,
             status, idempotency_key, expires_at
           ) VALUES (
             $1::uuid, $2::uuid, $3::uuid, $4::uuid, 'pending', $5::uuid,
             NOW() + ($6::int * INTERVAL '1 day')
           )
           ON CONFLICT ON CONSTRAINT collection_card_exchanges_sender_idempotency_unique
           DO NOTHING
           RETURNING id, sender_user_id, recipient_user_id, offered_artist_user_id, requested_artist_user_id,
                     status, idempotency_key, created_at, expires_at, responded_at`,
          [
            senderUserId,
            recipientUserId,
            offeredArtistUserId,
            requestedArtistUserId,
            idempotencyKey,
            COLLECTION_EXCHANGE_TTL_DAYS,
          ]
        );
        await client.query('RELEASE SAVEPOINT exchange_insert');
      } catch (error) {
        await client.query('ROLLBACK TO SAVEPOINT exchange_insert');
        if (pgErrorCode(error) === '23505') {
          const constraint = pgConstraintName(error);
          if (constraint.includes('pending_sender_card')) {
            throw new CollectionExchangeError(
              'This card already has an active exchange offer',
              'EXCHANGE_CARD_ALREADY_OFFERED',
              409
            );
          }
          if (constraint.includes('idempotency')) {
            const raced = await findExchangeBySenderIdempotency(
              client,
              senderUserId,
              idempotencyKey
            );
            if (raced) {
              replayOrConflictExistingExchange(
                raced,
                recipientUserId,
                offeredArtistUserId,
                requestedArtistUserId
              );
              const replay = await toExchangeDto(client, raced, senderUserId);
              if (!replay) {
                throw new CollectionExchangeError('Exchange not found', 'EXCHANGE_NOT_FOUND', 404);
              }
              return { dto: replay, created: false };
            }
          }
        }
        throw error;
      }
      let row = inserted.rows[0];
      if (!row) {
        const raced = await findExchangeBySenderIdempotency(client, senderUserId, idempotencyKey);
        if (!raced) {
          throw new CollectionExchangeError('Failed to create exchange', 'UNKNOWN', 500);
        }
        replayOrConflictExistingExchange(
          raced,
          recipientUserId,
          offeredArtistUserId,
          requestedArtistUserId
        );
        const replay = await toExchangeDto(client, raced, senderUserId);
        if (!replay) {
          throw new CollectionExchangeError('Exchange not found', 'EXCHANGE_NOT_FOUND', 404);
        }
        return { dto: replay, created: false };
      }
      const dto = await toExchangeDto(client, row, senderUserId);
      if (!dto) {
        throw new CollectionExchangeError('Failed to create exchange', 'UNKNOWN', 500);
      }
      return { dto, created: true };
    });

    if (result.created) {
      try {
        await insertCollectionExchangeReceivedUserNotification({
          exchangeId: result.dto.id,
          recipientUserId,
          senderUserId,
          artistUserId: offeredArtistUserId,
        });
      } catch (notifyErr) {
        console.error('sendCollectionCardExchange: notification insert failed', notifyErr);
      }
    }
    return result.dto;
  } catch (error) {
    wrapExchangeError(error);
  }
}

async function countActiveSlots(client: Queryable, userId: string): Promise<number> {
  const r = await client.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
     FROM user_archive
     WHERE user_id = $1::uuid AND is_active = true`,
    [userId]
  );
  return Number.parseInt(r.rows[0]?.count ?? '0', 10) || 0;
}

async function applyIncomingCardOccupancy(
  client: PoolClient,
  ownerUserId: string,
  artistUserId: string,
  shouldBeActive: boolean,
  subscription: Subscription | null
): Promise<void> {
  if (shouldBeActive) {
    const lockedUntil = subscription?.expiresAt;
    if (!lockedUntil) {
      throw new CollectionExchangeError(
        'Both participants must have an active subscription',
        'EXCHANGE_SUBSCRIPTION_REQUIRED',
        403
      );
    }
    const updated = await client.query(
      `UPDATE user_archive
       SET is_active = true,
           locked_until = CASE
             WHEN is_active = true THEN locked_until
             ELSE $3::timestamptz
           END,
           updated_at = NOW()
       WHERE user_id = $1::uuid AND artist_user_id = $2::uuid`,
      [ownerUserId, artistUserId, lockedUntil]
    );
    if ((updated.rowCount ?? 0) !== 1) {
      throw new CollectionExchangeError(
        'Failed to transfer exchange cards',
        'EXCHANGE_TRANSFER_FAILED',
        500
      );
    }
    return;
  }

  const updated = await client.query(
    `UPDATE user_archive
     SET is_active = false,
         locked_until = NULL,
         updated_at = NOW()
     WHERE user_id = $1::uuid AND artist_user_id = $2::uuid`,
    [ownerUserId, artistUserId]
  );
  if ((updated.rowCount ?? 0) !== 1) {
    throw new CollectionExchangeError(
      'Failed to transfer exchange cards',
      'EXCHANGE_TRANSFER_FAILED',
      500
    );
  }
}

async function swapArchiveOwners(
  client: PoolClient,
  senderUserId: string,
  recipientUserId: string,
  offeredArtistUserId: string,
  requestedArtistUserId: string,
  offeredWasActive: boolean,
  requestedWasActive: boolean,
  senderSubscription: Subscription | null,
  recipientSubscription: Subscription | null
): Promise<void> {
  const senderSlotsBefore = await countActiveSlots(client, senderUserId);
  const recipientSlotsBefore = await countActiveSlots(client, recipientUserId);

  // Keep occupied slots stable: deactivate a currently active card before it would
  // arrive as inactive, then swap owners, then restore occupancy of the outgoing card.
  if (offeredWasActive && !requestedWasActive) {
    await client.query(
      `UPDATE user_archive
       SET is_active = false, locked_until = NULL, updated_at = NOW()
       WHERE user_id = $1::uuid AND artist_user_id = $2::uuid`,
      [senderUserId, offeredArtistUserId]
    );
  }
  if (requestedWasActive && !offeredWasActive) {
    await client.query(
      `UPDATE user_archive
       SET is_active = false, locked_until = NULL, updated_at = NOW()
       WHERE user_id = $1::uuid AND artist_user_id = $2::uuid`,
      [recipientUserId, requestedArtistUserId]
    );
  }

  const offeredMoved = await client.query(
    `UPDATE user_archive
     SET user_id = $1::uuid, updated_at = NOW()
     WHERE user_id = $2::uuid AND artist_user_id = $3::uuid`,
    [recipientUserId, senderUserId, offeredArtistUserId]
  );
  if ((offeredMoved.rowCount ?? 0) !== 1) {
    throw new CollectionExchangeError(
      'Failed to transfer exchange cards',
      'EXCHANGE_TRANSFER_FAILED',
      500
    );
  }
  const requestedMoved = await client.query(
    `UPDATE user_archive
     SET user_id = $1::uuid, updated_at = NOW()
     WHERE user_id = $2::uuid AND artist_user_id = $3::uuid`,
    [senderUserId, recipientUserId, requestedArtistUserId]
  );
  if ((requestedMoved.rowCount ?? 0) !== 1) {
    throw new CollectionExchangeError(
      'Failed to transfer exchange cards',
      'EXCHANGE_TRANSFER_FAILED',
      500
    );
  }

  await applyIncomingCardOccupancy(
    client,
    recipientUserId,
    offeredArtistUserId,
    requestedWasActive,
    recipientSubscription
  );
  await applyIncomingCardOccupancy(
    client,
    senderUserId,
    requestedArtistUserId,
    offeredWasActive,
    senderSubscription
  );

  const senderSlotsAfter = await countActiveSlots(client, senderUserId);
  const recipientSlotsAfter = await countActiveSlots(client, recipientUserId);
  if (senderSlotsAfter !== senderSlotsBefore || recipientSlotsAfter !== recipientSlotsBefore) {
    throw new CollectionExchangeError(
      'Exchange must not change occupied collection slots',
      'EXCHANGE_TRANSFER_FAILED',
      500
    );
  }
}

export async function respondToCollectionCardExchange(params: {
  userId: string;
  exchangeId: string;
  action: 'accept' | 'decline';
}): Promise<CollectionExchangeDto> {
  const userId = params.userId.trim();
  const exchangeId = params.exchangeId.trim();
  if (!isUuid(userId) || !isUuid(exchangeId)) {
    throw new CollectionExchangeError('Invalid exchange', 'EXCHANGE_INVALID_REQUEST', 400);
  }

  try {
    return await withTransaction(async (client: PoolClient) => {
      await expirePendingOffers(client);
      const row = await findExchangeById(client, exchangeId);
      if (!row || row.recipient_user_id !== userId) {
        throw new CollectionExchangeError('Exchange not found', 'EXCHANGE_NOT_FOUND', 404);
      }

      if (row.status === 'accepted' && params.action === 'accept') {
        const replay = await toExchangeDto(client, row, userId);
        if (!replay) {
          throw new CollectionExchangeError('Exchange not found', 'EXCHANGE_NOT_FOUND', 404);
        }
        return replay;
      }
      if (row.status === 'declined' && params.action === 'decline') {
        const replay = await toExchangeDto(client, row, userId);
        if (!replay) {
          throw new CollectionExchangeError('Exchange not found', 'EXCHANGE_NOT_FOUND', 404);
        }
        return replay;
      }
      if (row.status === 'expired') {
        throw new CollectionExchangeError(
          'This exchange offer has expired',
          'EXCHANGE_EXPIRED',
          409
        );
      }
      if (row.status !== 'pending') {
        throw new CollectionExchangeError(
          'This exchange offer is no longer pending',
          'EXCHANGE_NOT_PENDING',
          409
        );
      }

      if (params.action === 'decline') {
        const updated = await client.query<ExchangeRow>(
          `UPDATE collection_card_exchanges
           SET status = 'declined', responded_at = NOW()
           WHERE id = $1::uuid AND status = 'pending'
           RETURNING id, sender_user_id, recipient_user_id, offered_artist_user_id, requested_artist_user_id,
                     status, idempotency_key, created_at, expires_at, responded_at`,
          [exchangeId]
        );
        const next = updated.rows[0];
        if (!next) {
          throw new CollectionExchangeError(
            'This exchange offer is no longer pending',
            'EXCHANGE_NOT_PENDING',
            409
          );
        }
        const dto = await toExchangeDto(client, next, userId);
        if (!dto) {
          throw new CollectionExchangeError('Exchange not found', 'EXCHANGE_NOT_FOUND', 404);
        }
        return dto;
      }

      await acquireRecipientArtistCollectionXactLocks(client, [
        { userId: row.sender_user_id, artistUserId: row.offered_artist_user_id },
        { userId: row.recipient_user_id, artistUserId: row.requested_artist_user_id },
        { userId: row.recipient_user_id, artistUserId: row.offered_artist_user_id },
        { userId: row.sender_user_id, artistUserId: row.requested_artist_user_id },
      ]);

      const lockedRow = await findExchangeById(client, exchangeId);
      if (!lockedRow || lockedRow.recipient_user_id !== userId) {
        throw new CollectionExchangeError('Exchange not found', 'EXCHANGE_NOT_FOUND', 404);
      }
      if (lockedRow.status === 'accepted') {
        const replay = await toExchangeDto(client, lockedRow, userId);
        if (!replay) {
          throw new CollectionExchangeError('Exchange not found', 'EXCHANGE_NOT_FOUND', 404);
        }
        return replay;
      }
      if (lockedRow.status === 'expired') {
        throw new CollectionExchangeError(
          'This exchange offer has expired',
          'EXCHANGE_EXPIRED',
          409
        );
      }
      if (lockedRow.status !== 'pending') {
        throw new CollectionExchangeError(
          'This exchange offer is no longer pending',
          'EXCHANGE_NOT_PENDING',
          409
        );
      }

      const offered = await userOwnsArchiveCard(
        client,
        lockedRow.sender_user_id,
        lockedRow.offered_artist_user_id
      );
      const requested = await userOwnsArchiveCard(
        client,
        lockedRow.recipient_user_id,
        lockedRow.requested_artist_user_id
      );
      if (!offered || !requested) {
        throw new CollectionExchangeError(
          'One of the cards is no longer available',
          'EXCHANGE_CARD_UNAVAILABLE',
          409
        );
      }
      assertOwnedArchiveCardIsActive(offered, 'EXCHANGE_OFFERED_CARD_INACTIVE');
      assertOwnedArchiveCardIsActive(requested, 'EXCHANGE_REQUESTED_CARD_INACTIVE');
      if (
        await userHasArtistCard(
          client,
          lockedRow.recipient_user_id,
          lockedRow.offered_artist_user_id
        )
      ) {
        throw new CollectionExchangeError(
          'The recipient already has this artist card',
          'EXCHANGE_RECIPIENT_ALREADY_HAS_CARD',
          409
        );
      }
      if (
        await userHasArtistCard(
          client,
          lockedRow.sender_user_id,
          lockedRow.requested_artist_user_id
        )
      ) {
        throw new CollectionExchangeError(
          'The sender already has this artist card',
          'EXCHANGE_SENDER_ALREADY_HAS_CARD',
          409
        );
      }

      const senderSubscription = await loadSubscriptionWithClient(client, lockedRow.sender_user_id);
      const recipientSubscription = await loadSubscriptionWithClient(
        client,
        lockedRow.recipient_user_id
      );
      if (!hasPremiumAccess(senderSubscription) || !hasPremiumAccess(recipientSubscription)) {
        throw new CollectionExchangeError(
          'Both participants must have an active subscription',
          'EXCHANGE_SUBSCRIPTION_REQUIRED',
          403
        );
      }

      const claimed = await client.query<ExchangeRow>(
        `UPDATE collection_card_exchanges
         SET status = 'accepted', responded_at = NOW()
         WHERE id = $1::uuid AND status = 'pending' AND expires_at > NOW()
         RETURNING id, sender_user_id, recipient_user_id, offered_artist_user_id, requested_artist_user_id,
                   status, idempotency_key, created_at, expires_at, responded_at`,
        [exchangeId]
      );
      const accepted = claimed.rows[0];
      if (!accepted) {
        const latest = await findExchangeById(client, exchangeId);
        if (latest?.status === 'expired') {
          throw new CollectionExchangeError(
            'This exchange offer has expired',
            'EXCHANGE_EXPIRED',
            409
          );
        }
        if (latest?.status === 'pending') {
          await expirePendingOffers(client);
          const expired = await findExchangeById(client, exchangeId);
          if (expired?.status === 'expired') {
            throw new CollectionExchangeError(
              'This exchange offer has expired',
              'EXCHANGE_EXPIRED',
              409
            );
          }
        }
        throw new CollectionExchangeError(
          'This exchange offer is no longer pending',
          'EXCHANGE_NOT_PENDING',
          409
        );
      }

      await swapArchiveOwners(
        client,
        lockedRow.sender_user_id,
        lockedRow.recipient_user_id,
        lockedRow.offered_artist_user_id,
        lockedRow.requested_artist_user_id,
        offered.is_active === true,
        requested.is_active === true,
        senderSubscription,
        recipientSubscription
      );

      await client.query(
        `UPDATE collection_card_exchanges
         SET status = 'expired', responded_at = NOW()
         WHERE status = 'pending'
           AND id <> $1::uuid
           AND (
             offered_artist_user_id IN ($2::uuid, $3::uuid)
             OR requested_artist_user_id IN ($2::uuid, $3::uuid)
           )`,
        [exchangeId, lockedRow.offered_artist_user_id, lockedRow.requested_artist_user_id]
      );

      const dto = await toExchangeDto(client, accepted, userId);
      if (!dto) {
        throw new CollectionExchangeError('Exchange not found', 'EXCHANGE_NOT_FOUND', 404);
      }
      return dto;
    });
  } catch (error) {
    wrapExchangeError(error);
  }
}
