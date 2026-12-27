/**
 * Collection card exchange API.
 * Calls the exchange endpoints. Does not invent recipients or cards.
 */

import type { MyArchiveArtist } from '@shared/api/archive';
import { getAuthHeader } from '@shared/lib/auth';
import { fetchWithAuthSession } from '@shared/lib/authFetch';

import {
  COLLECTION_GIFT_RECIPIENT_SEARCH_PAGE_SIZE,
  type CollectionGiftRecipient,
} from './collectionGiftRecipientSearch';

export const COLLECTION_EXCHANGE_TTL_DAYS = 7;

export type CollectionExchangeStatus = 'pending' | 'accepted' | 'declined' | 'expired';

export type CollectionExchangeCard = {
  artistUserId: string;
  slug: string;
  name: string;
  genreCode: string;
  genreLabel: { en: string; ru: string };
  cover: string | null;
  lockedUntil: string | null;
};

export function exchangeCardToMyArchiveArtist(card: CollectionExchangeCard): MyArchiveArtist {
  return {
    id: card.artistUserId,
    artistUserId: card.artistUserId,
    slug: card.slug,
    name: card.name,
    genreCode: card.genreCode,
    genreLabel: card.genreLabel,
    cover: card.cover,
    addedAt: '',
    isActive: true,
    lockedUntil: card.lockedUntil,
    isLocked: false,
  };
}

export type CollectionExchangeParty = {
  userId: string;
  name: string;
  nickname: string;
  avatarUrl: string | null;
  hasActiveSubscription: boolean;
};

export type CollectionExchangeOffer = {
  id: string;
  status: CollectionExchangeStatus;
  direction: 'incoming' | 'outgoing';
  createdAt: string;
  expiresAt: string;
  respondedAt: string | null;
  offeredCard: CollectionExchangeCard;
  requestedCard: CollectionExchangeCard;
  counterparty: CollectionExchangeParty;
};

export type CollectionExchangesList = {
  incoming: CollectionExchangeOffer[];
  outgoing: CollectionExchangeOffer[];
  history: CollectionExchangeOffer[];
  incomingCount: number;
  pendingOfferedArtistUserIds: string[];
};

export type CollectionExchangeRecipient = CollectionGiftRecipient;

export type CollectionExchangeRecipientSearchPage = {
  items: CollectionExchangeRecipient[];
  nextCursor: string | null;
};

export const EMPTY_COLLECTION_EXCHANGES: CollectionExchangesList = {
  incoming: [],
  outgoing: [],
  history: [],
  incomingCount: 0,
  pendingOfferedArtistUserIds: [],
};

/** Archive cards reserved by live pending exchanges (offered outgoing or requested on incoming). */
export function collectPendingExchangeHeldArtistUserIds(
  list: Pick<CollectionExchangesList, 'incoming' | 'pendingOfferedArtistUserIds'>
): Set<string> {
  const ids = new Set<string>(list.pendingOfferedArtistUserIds);
  for (const offer of list.incoming) {
    if (offer.status === 'pending') {
      ids.add(offer.requestedCard.artistUserId);
    }
  }
  return ids;
}

export class CollectionExchangeApiError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status?: number
  ) {
    super(message);
    this.name = 'CollectionExchangeApiError';
  }
}

interface ApiEnvelope<T> {
  success?: boolean;
  data?: T;
  error?: string;
  code?: string;
}

async function readExchangeApiError(response: Response): Promise<CollectionExchangeApiError> {
  const payload = (await response.json().catch(() => ({}))) as ApiEnvelope<unknown>;
  return new CollectionExchangeApiError(
    payload.error || `HTTP error! status: ${response.status}`,
    payload.code || 'UNKNOWN',
    response.status
  );
}

function requireAuth(): Record<string, string> {
  const authHeader = getAuthHeader();
  if (!('Authorization' in authHeader)) {
    throw new CollectionExchangeApiError('Authentication required', 'UNAUTHORIZED', 401);
  }
  return authHeader;
}

export async function searchCollectionExchangeRecipients(params: {
  query: string;
  artistUserId: string;
  cursor?: string | null;
  limit?: number;
}): Promise<CollectionExchangeRecipientSearchPage> {
  const authHeader = requireAuth();
  const search = new URLSearchParams();
  search.set('q', params.query.trim());
  search.set('artistUserId', params.artistUserId);
  search.set('limit', String(params.limit ?? COLLECTION_GIFT_RECIPIENT_SEARCH_PAGE_SIZE));
  if (params.cursor?.trim()) search.set('cursor', params.cursor.trim());

  const response = await fetchWithAuthSession(
    `/api/search-exchange-recipients?${search.toString()}`,
    { headers: { ...authHeader } }
  );
  if (!response.ok) throw await readExchangeApiError(response);

  const payload = (await response.json()) as ApiEnvelope<CollectionExchangeRecipientSearchPage>;
  if (!payload.success || !payload.data) {
    throw new CollectionExchangeApiError(payload.error || 'Failed to search recipients', 'UNKNOWN');
  }
  return {
    items: (payload.data.items ?? []).map((item) => ({
      ...item,
      alreadyHasArtistCard: Boolean(item.alreadyHasArtistCard),
    })),
    nextCursor: payload.data.nextCursor ?? null,
  };
}

export async function listCollectionExchangeRecipientCards(
  recipientUserId: string,
  offeredArtistUserId: string
): Promise<CollectionExchangeCard[]> {
  const authHeader = requireAuth();
  const search = new URLSearchParams();
  search.set('userId', recipientUserId);
  search.set('artistUserId', offeredArtistUserId);
  const response = await fetchWithAuthSession(
    `/api/collection-exchange-recipient-cards?${search.toString()}`,
    { headers: { ...authHeader } }
  );
  if (!response.ok) throw await readExchangeApiError(response);
  const payload = (await response.json()) as ApiEnvelope<{ cards: CollectionExchangeCard[] }>;
  if (!payload.success || !payload.data) {
    throw new CollectionExchangeApiError(payload.error || 'Failed to load cards', 'UNKNOWN');
  }
  return payload.data.cards ?? [];
}

export function findMatchingPendingOutgoingOffer(
  data: CollectionExchangesList,
  params: {
    offeredArtistUserId: string;
    requestedArtistUserId: string;
    recipientUserId: string;
  }
): CollectionExchangeOffer | null {
  return (
    data.outgoing.find(
      (offer) =>
        offer.status === 'pending' &&
        offer.offeredCard.artistUserId === params.offeredArtistUserId &&
        offer.requestedCard.artistUserId === params.requestedArtistUserId &&
        offer.counterparty.userId === params.recipientUserId
    ) ?? null
  );
}

export async function listCollectionExchanges(): Promise<CollectionExchangesList> {
  const authHeader = requireAuth();
  const response = await fetchWithAuthSession('/api/collection-exchanges', {
    headers: { ...authHeader },
  });
  if (!response.ok) throw await readExchangeApiError(response);
  const payload = (await response.json()) as ApiEnvelope<CollectionExchangesList>;
  if (!payload.success || !payload.data) {
    throw new CollectionExchangeApiError(payload.error || 'Failed to load exchanges', 'UNKNOWN');
  }
  return {
    incoming: payload.data.incoming ?? [],
    outgoing: payload.data.outgoing ?? [],
    history: payload.data.history ?? [],
    incomingCount: payload.data.incomingCount ?? payload.data.incoming?.length ?? 0,
    pendingOfferedArtistUserIds: payload.data.pendingOfferedArtistUserIds ?? [],
  };
}

export async function sendCollectionCardExchange(params: {
  recipientUserId: string;
  offeredArtistUserId: string;
  requestedArtistUserId: string;
  idempotencyKey: string;
}): Promise<CollectionExchangeOffer> {
  const authHeader = requireAuth();
  const response = await fetchWithAuthSession('/api/send-collection-exchange', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader },
    body: JSON.stringify(params),
  });
  if (!response.ok) throw await readExchangeApiError(response);
  const payload = (await response.json()) as ApiEnvelope<{ exchange: CollectionExchangeOffer }>;
  if (!payload.success || !payload.data?.exchange) {
    throw new CollectionExchangeApiError(
      payload.error || 'Failed to send exchange',
      payload.code || 'UNKNOWN'
    );
  }
  return payload.data.exchange;
}

export async function respondToCollectionExchange(params: {
  exchangeId: string;
  action: 'accept' | 'decline';
}): Promise<CollectionExchangeOffer> {
  const authHeader = requireAuth();
  const response = await fetchWithAuthSession('/api/respond-collection-exchange', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader },
    body: JSON.stringify(params),
  });
  if (!response.ok) throw await readExchangeApiError(response);
  const payload = (await response.json()) as ApiEnvelope<{ exchange: CollectionExchangeOffer }>;
  if (!payload.success || !payload.data?.exchange) {
    throw new CollectionExchangeApiError(payload.error || 'Failed to respond', 'UNKNOWN');
  }
  return payload.data.exchange;
}

export function createExchangeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const random = Math.floor(Math.random() * 16);
    const value = char === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

function ruPlural(count: number, one: string, few: string, many: string): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod100 >= 11 && mod100 <= 14) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

export function exchangeDaysRemaining(expiresAt: string, now = new Date()): number {
  const expires = new Date(expiresAt).getTime();
  if (Number.isNaN(expires)) return 0;
  const diff = expires - now.getTime();
  if (diff <= 0) return 0;
  return Math.ceil(diff / 86_400_000);
}

export function formatExchangeCalendarDate(iso: string, lang: 'ru' | 'en'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'ru-RU', {
    day: 'numeric',
    month: 'long',
  }).format(date);
}

export function formatExchangeValidFor(
  expiresAt: string,
  lang: 'ru' | 'en',
  templates: { validForDays: string; validUntil: string },
  now = new Date()
): string {
  const days = exchangeDaysRemaining(expiresAt, now);
  const until = formatExchangeCalendarDate(expiresAt, lang);
  const dayWord =
    lang === 'en' ? (days === 1 ? 'day' : 'days') : ruPlural(days, 'день', 'дня', 'дней');
  return `${templates.validForDays.replace('{days}', String(days)).replace('{dayWord}', dayWord)} ${templates.validUntil.replace('{date}', until)}`.trim();
}
