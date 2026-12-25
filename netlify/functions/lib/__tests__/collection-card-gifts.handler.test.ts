/**
 * Handler tests: gift send uses JWT identity and search stays authenticated.
 */

import type { HandlerEvent } from '@netlify/functions';

jest.mock('../db', () => ({
  query: jest.fn(),
}));

jest.mock('../collection-card-gifts', () => ({
  CollectionGiftError: class CollectionGiftError extends Error {
    constructor(
      message: string,
      public code: string,
      public statusCode: number
    ) {
      super(message);
    }
  },
  COLLECTION_GIFT_SEARCH_PAGE_SIZE: 20,
  isUuid: (value: string) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value),
  sendCollectionCardGift: jest.fn(),
  searchCollectionGiftRecipientsForUser: jest.fn(),
}));

jest.mock('../api-helpers', () => {
  const actual = jest.requireActual('../api-helpers');
  return {
    ...actual,
    getUserIdFromEvent: jest.fn(),
  };
});

import { handler as sendHandler } from '../../send-collection-gift';
import { handler as searchHandler } from '../../search-gift-recipients';
import {
  sendCollectionCardGift,
  searchCollectionGiftRecipientsForUser,
} from '../collection-card-gifts';
import { getUserIdFromEvent } from '../api-helpers';

const mockSend = sendCollectionCardGift as jest.Mock;
const mockSearch = searchCollectionGiftRecipientsForUser as jest.Mock;
const mockGetUser = getUserIdFromEvent as jest.Mock;

const SENDER = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const SPOOFED = '99999999-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const RECIPIENT = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
const ARTIST = 'cccccccc-dddd-4eee-8fff-000000000000';
const IDEMPOTENCY = 'eeeeeeee-ffff-4aaa-8bbb-222222222222';

function postEvent(body: Record<string, unknown>): HandlerEvent {
  return {
    httpMethod: 'POST',
    path: '/.netlify/functions/send-collection-gift',
    headers: { authorization: 'Bearer test' },
    body: JSON.stringify(body),
    isBase64Encoded: false,
  } as HandlerEvent;
}

function getEvent(params: Record<string, string>): HandlerEvent {
  return {
    httpMethod: 'GET',
    path: '/.netlify/functions/search-gift-recipients',
    headers: { authorization: 'Bearer test' },
    queryStringParameters: params,
    isBase64Encoded: false,
  } as HandlerEvent;
}

describe('send-collection-gift handler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetUser.mockReturnValue(SENDER);
    mockSend.mockResolvedValue({
      giftId: 'gift-1',
      artistUserId: ARTIST,
      recipientUserId: RECIPIENT,
      createdAt: '2026-12-25T10:00:00.000Z',
      idempotentReplay: false,
    });
  });

  test('uses JWT sender and ignores spoofed senderUserId in the body', async () => {
    const response = await sendHandler(
      postEvent({
        senderUserId: SPOOFED,
        recipientUserId: RECIPIENT,
        artistUserId: ARTIST,
        idempotencyKey: IDEMPOTENCY,
      }),
      {} as never
    );

    expect(response.statusCode).toBe(200);
    expect(mockSend).toHaveBeenCalledWith({
      senderUserId: SENDER,
      recipientUserId: RECIPIENT,
      artistUserId: ARTIST,
      idempotencyKey: IDEMPOTENCY,
    });
  });

  test('returns 503 when collection mutex lock times out', async () => {
    const { RecipientArtistCollectionLockBusyError } = await import(
      '../recipient-artist-collection-lock'
    );
    mockSend.mockRejectedValue(new RecipientArtistCollectionLockBusyError());

    const response = await sendHandler(
      postEvent({
        recipientUserId: RECIPIENT,
        artistUserId: ARTIST,
        idempotencyKey: IDEMPOTENCY,
      }),
      {} as never
    );

    expect(response.statusCode).toBe(503);
    const body = JSON.parse(response.body ?? '{}') as { code?: string; error?: string };
    expect(body.code).toBe('COLLECTION_CARD_OPERATION_BUSY');
    expect(body.error).toContain('temporarily busy');
    expect(body.error).not.toContain('55P03');
  });

  test('rejects unauthenticated send', async () => {
    mockGetUser.mockReturnValue(null);
    const response = await sendHandler(
      postEvent({
        recipientUserId: RECIPIENT,
        artistUserId: ARTIST,
        idempotencyKey: IDEMPOTENCY,
      }),
      {} as never
    );
    expect(response.statusCode).toBe(401);
    expect(mockSend).not.toHaveBeenCalled();
  });
});

describe('search-gift-recipients handler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetUser.mockReturnValue(SENDER);
    mockSearch.mockResolvedValue({ items: [], nextCursor: null });
  });

  test('searches as the authenticated sender with artist owner exclusion params', async () => {
    const response = await searchHandler(
      getEvent({ q: 'maria', artistUserId: ARTIST, limit: '20' }),
      {} as never
    );
    expect(response.statusCode).toBe(200);
    expect(mockSearch).toHaveBeenCalledWith({
      senderUserId: SENDER,
      query: 'maria',
      artistUserId: ARTIST,
      cursor: null,
      limit: 20,
    });
  });
});
