/**
 * GET /api/search-exchange-recipients?q=&artistUserId=&cursor=&limit=
 * Subscribed users who can receive an exchange for the offered artist card.
 */

import type { Handler, HandlerEvent } from '@netlify/functions';
import {
  CollectionExchangeError,
  COLLECTION_EXCHANGE_SEARCH_PAGE_SIZE,
  isUuid,
  searchCollectionExchangeRecipientsForUser,
} from './lib/collection-card-exchanges';
import { RecipientArtistCollectionLockBusyError } from './lib/recipient-artist-collection-lock';
import {
  createErrorResponse,
  createOptionsResponse,
  createSuccessResponse,
  getUserIdFromEvent,
  unauthorizedFromAuthHeader,
} from './lib/api-helpers';

export const handler: Handler = async (event: HandlerEvent) => {
  if (event.httpMethod === 'OPTIONS') {
    return createOptionsResponse();
  }
  if (event.httpMethod !== 'GET') {
    return createErrorResponse(405, 'Method not allowed. Use GET.');
  }

  const senderUserId = getUserIdFromEvent(event);
  if (!senderUserId) {
    return unauthorizedFromAuthHeader(event);
  }

  const query = event.queryStringParameters?.q?.trim() ?? '';
  const artistUserId = event.queryStringParameters?.artistUserId?.trim() ?? '';
  const cursor = event.queryStringParameters?.cursor?.trim() || null;
  const limitRaw = event.queryStringParameters?.limit?.trim();
  const limit = limitRaw ? Number.parseInt(limitRaw, 10) : COLLECTION_EXCHANGE_SEARCH_PAGE_SIZE;

  if (!artistUserId || !isUuid(artistUserId)) {
    return createErrorResponse(400, 'artistUserId must be a valid UUID', undefined, {
      code: 'EXCHANGE_INVALID_REQUEST',
    });
  }
  if (limitRaw && (!Number.isFinite(limit) || limit < 1)) {
    return createErrorResponse(400, 'limit must be a positive integer', undefined, {
      code: 'EXCHANGE_INVALID_REQUEST',
    });
  }

  try {
    const data = await searchCollectionExchangeRecipientsForUser({
      senderUserId,
      query,
      artistUserId,
      cursor,
      limit,
    });
    return createSuccessResponse(data);
  } catch (error) {
    if (error instanceof RecipientArtistCollectionLockBusyError) {
      return createErrorResponse(error.statusCode, error.message, undefined, { code: error.code });
    }
    if (error instanceof CollectionExchangeError) {
      return createErrorResponse(error.statusCode, error.message, undefined, { code: error.code });
    }
    console.error('❌ [search-exchange-recipients]', error);
    return createErrorResponse(500, 'Failed to search exchange recipients');
  }
};
