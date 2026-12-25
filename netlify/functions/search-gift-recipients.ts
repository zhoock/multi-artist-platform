/**
 * GET /api/search-gift-recipients?q=&artistUserId=&cursor=&limit=
 * Paginated recipient search for collection card gifts.
 */

import type { Handler, HandlerEvent } from '@netlify/functions';
import {
  CollectionGiftError,
  COLLECTION_GIFT_SEARCH_PAGE_SIZE,
  isUuid,
  searchCollectionGiftRecipientsForUser,
} from './lib/collection-card-gifts';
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
  const limit = limitRaw ? Number.parseInt(limitRaw, 10) : COLLECTION_GIFT_SEARCH_PAGE_SIZE;

  if (!artistUserId) {
    return createErrorResponse(400, 'artistUserId query parameter is required', undefined, {
      code: 'GIFT_INVALID_REQUEST',
    });
  }
  if (!isUuid(artistUserId)) {
    return createErrorResponse(400, 'artistUserId must be a valid UUID', undefined, {
      code: 'GIFT_INVALID_REQUEST',
    });
  }
  if (limitRaw && (!Number.isFinite(limit) || limit < 1)) {
    return createErrorResponse(400, 'limit must be a positive integer', undefined, {
      code: 'GIFT_INVALID_REQUEST',
    });
  }

  try {
    const data = await searchCollectionGiftRecipientsForUser({
      senderUserId,
      query,
      artistUserId,
      cursor,
      limit,
    });
    return createSuccessResponse(data);
  } catch (error) {
    if (error instanceof CollectionGiftError) {
      return createErrorResponse(error.statusCode, error.message, undefined, { code: error.code });
    }
    console.error('❌ [search-gift-recipients]', error);
    return createErrorResponse(500, 'Failed to search gift recipients');
  }
};
