import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import type { HandlerEvent } from '@netlify/functions';

import { buildAlbumAdditionalContentStoragePath } from '../../../../src/shared/lib/albums/albumAdditionalContent';

const OWNER_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const BUYER_ID = 'bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const ALBUM_ID = 'album-a';

jest.mock('../db', () => ({
  query: jest.fn(),
}));

const getUserIdFromEventMock = jest.fn<() => string | null>(() => null);

jest.mock('../api-helpers', () => {
  const actual = jest.requireActual('../api-helpers') as typeof import('../api-helpers');
  return {
    ...actual,
    getUserIdFromEvent: () => getUserIdFromEventMock(),
  };
});

const getArtistUserIdForAlbumSlugMock = jest.fn();
const getViewerEmailLowerMock = jest.fn();
const viewerHasPremiumAccessToArtistMock = jest.fn();
const isAlbumOwnedByUserMock = jest.fn();

jest.mock('../entitlements', () => ({
  getArtistUserIdForAlbumSlug: (...args: unknown[]) => getArtistUserIdForAlbumSlugMock(...args),
  getViewerEmailLower: (...args: unknown[]) => getViewerEmailLowerMock(...args),
  viewerHasPremiumAccessToArtist: (...args: unknown[]) =>
    viewerHasPremiumAccessToArtistMock(...args),
}));

jest.mock('../purchase-access', () => ({
  isAlbumOwnedByUser: (...args: unknown[]) => isAlbumOwnedByUserMock(...args),
}));

jest.mock('@supabase/supabase-js', () => ({
  createClient: jest.fn(() => ({
    storage: {
      from: () => ({
        createSignedUrl: async () => ({
          data: { signedUrl: 'https://signed.example/additional.zip' },
          error: null,
        }),
      }),
    },
  })),
}));

import { query } from '../db';
import { handler } from '../../download-owned-album-additional-content';

const mockedQuery = query as jest.MockedFunction<typeof query>;

function getEvent(queryParams: Record<string, string | undefined>): HandlerEvent {
  return {
    httpMethod: 'GET',
    queryStringParameters: queryParams,
    headers: {},
    body: null,
    path: '/api/albums/additional-content/owned-download',
    isBase64Encoded: false,
    multiValueHeaders: {},
    multiValueQueryStringParameters: null,
    rawUrl: '',
    rawQuery: '',
  } as HandlerEvent;
}

function additionalContentRow(visibility: string, storagePath?: string) {
  return {
    user_id: OWNER_ID,
    album_id: ALBUM_ID,
    title: 'Photo Archive',
    storage_path: storagePath ?? buildAlbumAdditionalContentStoragePath(OWNER_ID, ALBUM_ID),
    file_size_bytes: 1024,
    photo_count: 3,
    visibility,
  };
}

describe('download-owned-album-additional-content', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getUserIdFromEventMock.mockReturnValue(BUYER_ID);
    getArtistUserIdForAlbumSlugMock.mockResolvedValue(OWNER_ID);
    getViewerEmailLowerMock.mockResolvedValue('buyer@example.com');
    isAlbumOwnedByUserMock.mockResolvedValue(true);
    viewerHasPremiumAccessToArtistMock.mockResolvedValue(false);
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
  });

  test('requires signed-in album download', async () => {
    getUserIdFromEventMock.mockReturnValue(null);
    const response = await handler(getEvent({ albumId: ALBUM_ID }), {} as never);
    expect(response?.statusCode).toBe(400);
  });

  test('rejects viewer without purchase or subscription', async () => {
    isAlbumOwnedByUserMock.mockResolvedValue(false);
    viewerHasPremiumAccessToArtistMock.mockResolvedValue(false);

    const response = await handler(getEvent({ albumId: ALBUM_ID }), {} as never);
    expect(response?.statusCode).toBe(403);
  });

  test('returns signed url for subscribers_only archive when album is purchased', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [additionalContentRow('subscribers_only')],
      rowCount: 1,
      command: '',
      oid: 0,
      fields: [],
    });

    const response = await handler(getEvent({ albumId: ALBUM_ID }), {} as never);
    expect(response?.statusCode).toBe(200);
    const body = JSON.parse(response?.body ?? '{}') as {
      success?: boolean;
      data?: { url?: string; fileName?: string };
    };
    expect(body.success).toBe(true);
    expect(body.data?.url).toBe('https://signed.example/additional.zip');
    expect(body.data?.fileName).toBe('Photo Archive.zip');
  });

  test('returns signed url for public archive when album is purchased', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [additionalContentRow('public')],
      rowCount: 1,
      command: '',
      oid: 0,
      fields: [],
    });

    const response = await handler(getEvent({ albumId: ALBUM_ID }), {} as never);
    expect(response?.statusCode).toBe(200);
  });

  test('hides hidden archive even from album buyer', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [additionalContentRow('hidden')],
      rowCount: 1,
      command: '',
      oid: 0,
      fields: [],
    });

    const response = await handler(getEvent({ albumId: ALBUM_ID }), {} as never);
    expect(response?.statusCode).toBe(404);
  });

  test('returns 404 when album has no additional content', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [],
      rowCount: 0,
      command: '',
      oid: 0,
      fields: [],
    });

    const response = await handler(getEvent({ albumId: ALBUM_ID }), {} as never);
    expect(response?.statusCode).toBe(404);
  });
});
