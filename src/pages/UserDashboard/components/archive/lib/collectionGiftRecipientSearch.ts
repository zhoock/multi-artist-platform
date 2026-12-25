/**
 * Recipient search and gift send for the collection gift flow.
 * Search stays server-side and paginated — never fetch the full user list into the client.
 */

import { getAuthHeader } from '@shared/lib/auth';
import { fetchWithAuthSession } from '@shared/lib/authFetch';

export const COLLECTION_GIFT_RECIPIENT_SEARCH_PAGE_SIZE = 20;

export type CollectionGiftRecipient = {
  userId: string;
  name: string;
  nickname: string;
  avatarUrl: string | null;
  hasActiveSubscription: boolean;
  alreadyHasArtistCard: boolean;
};

export function canSelectCollectionGiftRecipient(recipient: CollectionGiftRecipient): boolean {
  return recipient.hasActiveSubscription && !recipient.alreadyHasArtistCard;
}

export type CollectionGiftRecipientSearchParams = {
  query: string;
  artistUserId: string;
  excludeUserId?: string | null;
  cursor?: string | null;
  limit?: number;
};

export type CollectionGiftRecipientSearchPage = {
  items: CollectionGiftRecipient[];
  nextCursor: string | null;
};

export type SendCollectionGiftParams = {
  recipientUserId: string;
  artistUserId: string;
  idempotencyKey: string;
};

export type SendCollectionGiftResult = {
  giftId: string;
  artistUserId: string;
  recipientUserId: string;
  createdAt: string;
  idempotentReplay: boolean;
};

export class CollectionGiftApiError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status?: number
  ) {
    super(message);
    this.name = 'CollectionGiftApiError';
  }
}

interface ApiEnvelope<T> {
  success?: boolean;
  data?: T;
  error?: string;
  code?: string;
}

export function formatCollectionGiftNickname(nickname: string): string {
  const trimmed = nickname.trim();
  if (!trimmed) return '';
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

function normalizeSearchValue(value: string): string {
  return value.trim().toLocaleLowerCase();
}

export function collectionGiftRecipientMatchesQuery(
  recipient: Pick<CollectionGiftRecipient, 'name' | 'nickname'>,
  query: string
): boolean {
  const normalizedQuery = normalizeSearchValue(query);
  if (!normalizedQuery) return false;

  const name = normalizeSearchValue(recipient.name);
  const nickname = normalizeSearchValue(recipient.nickname.replace(/^@/, ''));
  const queryWithoutAt = normalizedQuery.replace(/^@/, '');

  return name.includes(normalizedQuery) || nickname.includes(queryWithoutAt);
}

export function filterCollectionGiftRecipients(
  recipients: CollectionGiftRecipient[],
  params: { query: string; excludeUserId?: string | null }
): CollectionGiftRecipient[] {
  const excludeUserId = params.excludeUserId?.trim() || null;

  return recipients.filter((recipient) => {
    if (!recipient.hasActiveSubscription) return false;
    if (excludeUserId && recipient.userId === excludeUserId) return false;
    return collectionGiftRecipientMatchesQuery(recipient, params.query);
  });
}

async function readGiftApiError(response: Response): Promise<CollectionGiftApiError> {
  const payload = (await response.json().catch(() => ({}))) as ApiEnvelope<unknown>;
  return new CollectionGiftApiError(
    payload.error || `HTTP error! status: ${response.status}`,
    payload.code || 'UNKNOWN',
    response.status
  );
}

export async function searchCollectionGiftRecipients(
  params: CollectionGiftRecipientSearchParams
): Promise<CollectionGiftRecipientSearchPage> {
  const authHeader = getAuthHeader();
  if (!('Authorization' in authHeader)) {
    throw new CollectionGiftApiError('Authentication required', 'UNAUTHORIZED', 401);
  }

  const search = new URLSearchParams();
  search.set('q', params.query.trim());
  search.set('artistUserId', params.artistUserId);
  search.set('limit', String(params.limit ?? COLLECTION_GIFT_RECIPIENT_SEARCH_PAGE_SIZE));
  if (params.cursor?.trim()) {
    search.set('cursor', params.cursor.trim());
  }

  const response = await fetchWithAuthSession(`/api/search-gift-recipients?${search.toString()}`, {
    headers: { ...authHeader },
  });

  if (!response.ok) {
    throw await readGiftApiError(response);
  }

  const payload = (await response.json()) as ApiEnvelope<CollectionGiftRecipientSearchPage>;
  if (!payload.success || !payload.data) {
    throw new CollectionGiftApiError(payload.error || 'Failed to search recipients', 'UNKNOWN');
  }

  const items = (payload.data.items ?? []).map((item) => ({
    ...item,
    alreadyHasArtistCard: Boolean(item.alreadyHasArtistCard),
  }));

  return {
    items,
    nextCursor: payload.data.nextCursor ?? null,
  };
}

export async function sendCollectionCardGift(
  params: SendCollectionGiftParams
): Promise<SendCollectionGiftResult> {
  const authHeader = getAuthHeader();
  if (!('Authorization' in authHeader)) {
    throw new CollectionGiftApiError('Authentication required', 'UNAUTHORIZED', 401);
  }

  const response = await fetchWithAuthSession('/api/send-collection-gift', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader },
    body: JSON.stringify({
      recipientUserId: params.recipientUserId,
      artistUserId: params.artistUserId,
      idempotencyKey: params.idempotencyKey,
    }),
  });

  if (!response.ok) {
    throw await readGiftApiError(response);
  }

  const payload = (await response.json()) as ApiEnvelope<{ gift: SendCollectionGiftResult }>;
  if (!payload.success || !payload.data?.gift) {
    throw new CollectionGiftApiError(payload.error || 'Failed to send gift', 'UNKNOWN');
  }

  return payload.data.gift;
}
