/**
 * POST /api/send-collection-exchange
 */

import type { Handler, HandlerEvent } from '@netlify/functions';
import {
  CollectionExchangeError,
  isUuid,
  sendCollectionCardExchange,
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

  const senderUserId = getUserIdFromEvent(event);
  if (!senderUserId) {
    return unauthorizedFromAuthHeader(event);
  }

  let body: {
    recipientUserId?: string;
    offeredArtistUserId?: string;
    requestedArtistUserId?: string;
    idempotencyKey?: string;
  };
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return createErrorResponse(400, 'Invalid JSON body');
  }

  const recipientUserId =
    typeof body.recipientUserId === 'string' ? body.recipientUserId.trim() : '';
  const offeredArtistUserId =
    typeof body.offeredArtistUserId === 'string' ? body.offeredArtistUserId.trim() : '';
  const requestedArtistUserId =
    typeof body.requestedArtistUserId === 'string' ? body.requestedArtistUserId.trim() : '';
  const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';

  if (!recipientUserId || !offeredArtistUserId || !requestedArtistUserId || !idempotencyKey) {
    return createErrorResponse(
      400,
      'recipientUserId, offeredArtistUserId, requestedArtistUserId and idempotencyKey are required',
      undefined,
      { code: 'EXCHANGE_INVALID_REQUEST' }
    );
  }
  if (
    ![recipientUserId, offeredArtistUserId, requestedArtistUserId, idempotencyKey].every(isUuid)
  ) {
    return createErrorResponse(400, 'Exchange identifiers must be valid UUIDs', undefined, {
      code: 'EXCHANGE_INVALID_REQUEST',
    });
  }

  try {
    const exchange = await sendCollectionCardExchange({
      senderUserId,
      recipientUserId,
      offeredArtistUserId,
      requestedArtistUserId,
      idempotencyKey,
    });
    return createSuccessResponse({ exchange });
  } catch (error) {
    if (error instanceof RecipientArtistCollectionLockBusyError) {
      return createErrorResponse(error.statusCode, error.message, undefined, { code: error.code });
    }
    if (error instanceof CollectionExchangeError) {
      return createErrorResponse(error.statusCode, error.message, undefined, { code: error.code });
    }
    console.error('❌ [send-collection-exchange]', error);
    return createErrorResponse(500, 'Failed to send exchange offer', undefined, {
      code: 'EXCHANGE_INTERNAL_ERROR',
    });
  }
};
