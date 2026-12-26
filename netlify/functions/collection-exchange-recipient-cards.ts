/**
 * GET /api/collection-exchange-recipient-cards?userId=&artistUserId=
 * Archive cards the recipient can offer. Gifted cards are excluded.
 * artistUserId is the viewer's offered archive card and is required.
 */

import type { Handler, HandlerEvent } from '@netlify/functions';
import {
  CollectionExchangeError,
  isUuid,
  listCollectionExchangeRecipientCards,
} from './lib/collection-card-exchanges';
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

  const viewerUserId = getUserIdFromEvent(event);
  if (!viewerUserId) {
    return unauthorizedFromAuthHeader(event);
  }

  const recipientUserId = event.queryStringParameters?.userId?.trim() ?? '';
  const offeredArtistUserId = event.queryStringParameters?.artistUserId?.trim() ?? '';
  if (!recipientUserId || !isUuid(recipientUserId)) {
    return createErrorResponse(400, 'userId must be a valid UUID', undefined, {
      code: 'EXCHANGE_INVALID_REQUEST',
    });
  }
  if (!offeredArtistUserId || !isUuid(offeredArtistUserId)) {
    return createErrorResponse(400, 'artistUserId must be a valid UUID', undefined, {
      code: 'EXCHANGE_INVALID_REQUEST',
    });
  }

  try {
    const cards = await listCollectionExchangeRecipientCards({
      viewerUserId,
      recipientUserId,
      offeredArtistUserId,
    });
    return createSuccessResponse({ cards });
  } catch (error) {
    if (error instanceof CollectionExchangeError) {
      return createErrorResponse(error.statusCode, error.message, undefined, { code: error.code });
    }
    console.error('❌ [collection-exchange-recipient-cards]', error);
    return createErrorResponse(500, 'Failed to load recipient cards');
  }
};
