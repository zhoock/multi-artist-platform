/**
 * GET /api/collection-exchanges
 * GET /api/collection-exchanges?id=
 */

import type { Handler, HandlerEvent } from '@netlify/functions';
import {
  CollectionExchangeError,
  getCollectionExchangeForUser,
  isUuid,
  listCollectionExchangesForUser,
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

  const userId = getUserIdFromEvent(event);
  if (!userId) {
    return unauthorizedFromAuthHeader(event);
  }

  const exchangeId = event.queryStringParameters?.id?.trim() ?? '';

  try {
    if (exchangeId) {
      if (!isUuid(exchangeId)) {
        return createErrorResponse(400, 'id must be a valid UUID', undefined, {
          code: 'EXCHANGE_INVALID_REQUEST',
        });
      }
      const exchange = await getCollectionExchangeForUser(userId, exchangeId);
      return createSuccessResponse({ exchange });
    }
    const data = await listCollectionExchangesForUser(userId);
    return createSuccessResponse(data);
  } catch (error) {
    if (error instanceof CollectionExchangeError) {
      return createErrorResponse(error.statusCode, error.message, undefined, { code: error.code });
    }
    console.error('❌ [collection-exchanges]', error);
    return createErrorResponse(500, 'Failed to load exchanges');
  }
};
