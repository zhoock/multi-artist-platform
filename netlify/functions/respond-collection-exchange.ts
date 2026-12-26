/**
 * POST /api/respond-collection-exchange
 * Accept or decline an incoming offer. Repeat accept is idempotent.
 */

import type { Handler, HandlerEvent } from '@netlify/functions';
import {
  CollectionExchangeError,
  isUuid,
  respondToCollectionCardExchange,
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
  if (event.httpMethod !== 'POST') {
    return createErrorResponse(405, 'Method not allowed. Use POST.');
  }

  const userId = getUserIdFromEvent(event);
  if (!userId) {
    return unauthorizedFromAuthHeader(event);
  }

  let body: { exchangeId?: string; action?: string };
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return createErrorResponse(400, 'Invalid JSON body');
  }

  const exchangeId = typeof body.exchangeId === 'string' ? body.exchangeId.trim() : '';
  const action = body.action === 'accept' || body.action === 'decline' ? body.action : null;
  if (!exchangeId || !isUuid(exchangeId) || !action) {
    return createErrorResponse(400, 'exchangeId and action are required', undefined, {
      code: 'EXCHANGE_INVALID_REQUEST',
    });
  }

  try {
    const exchange = await respondToCollectionCardExchange({ userId, exchangeId, action });
    return createSuccessResponse({ exchange });
  } catch (error) {
    if (error instanceof RecipientArtistCollectionLockBusyError) {
      return createErrorResponse(error.statusCode, error.message, undefined, { code: error.code });
    }
    if (error instanceof CollectionExchangeError) {
      return createErrorResponse(error.statusCode, error.message, undefined, { code: error.code });
    }
    console.error('❌ [respond-collection-exchange]', error);
    return createErrorResponse(500, 'Failed to respond to exchange offer');
  }
};
