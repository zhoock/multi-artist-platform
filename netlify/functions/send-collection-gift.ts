/**
 * POST /api/send-collection-gift
 * Send a collection artist card as a gift. Sender is taken from JWT only.
 */

import type { Handler, HandlerEvent } from '@netlify/functions';
import { CollectionGiftError, isUuid, sendCollectionCardGift } from './lib/collection-card-gifts';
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
    artistUserId?: string;
    idempotencyKey?: string;
    senderUserId?: string;
  };
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return createErrorResponse(400, 'Invalid JSON body');
  }

  const recipientUserId =
    typeof body.recipientUserId === 'string' ? body.recipientUserId.trim() : '';
  const artistUserId = typeof body.artistUserId === 'string' ? body.artistUserId.trim() : '';
  const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';

  if (!recipientUserId || !artistUserId || !idempotencyKey) {
    return createErrorResponse(
      400,
      'recipientUserId, artistUserId and idempotencyKey are required',
      undefined,
      { code: 'GIFT_INVALID_REQUEST' }
    );
  }
  if (!isUuid(recipientUserId) || !isUuid(artistUserId) || !isUuid(idempotencyKey)) {
    return createErrorResponse(400, 'Gift identifiers must be valid UUIDs', undefined, {
      code: 'GIFT_INVALID_REQUEST',
    });
  }

  try {
    const gift = await sendCollectionCardGift({
      senderUserId,
      recipientUserId,
      artistUserId,
      idempotencyKey,
    });
    return createSuccessResponse({ gift });
  } catch (error) {
    if (error instanceof RecipientArtistCollectionLockBusyError) {
      return createErrorResponse(error.statusCode, error.message, undefined, { code: error.code });
    }
    if (error instanceof CollectionGiftError) {
      return createErrorResponse(error.statusCode, error.message, undefined, { code: error.code });
    }
    console.error('❌ [send-collection-gift]', error);
    return createErrorResponse(500, 'Failed to send gift');
  }
};
