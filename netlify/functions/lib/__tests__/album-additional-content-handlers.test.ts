import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import type { HandlerEvent } from '@netlify/functions';

import {
  ALBUM_ADDITIONAL_CONTENT_MAX_BYTES,
  buildAlbumAdditionalContentStagingPath,
  buildAlbumAdditionalContentStoragePath,
} from '../../../../src/shared/lib/albums/albumAdditionalContent';

const USER_A = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const USER_B = 'bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const ALBUM_A = 'album-a';

jest.mock('../api-helpers', () => {
  const actual = jest.requireActual('../api-helpers') as typeof import('../api-helpers');
  return {
    ...actual,
    requireArtistAccount: jest.fn(),
    requireAuth: jest.fn(() => true),
  };
});

jest.mock('../album-additional-content-db', () => ({
  assertAlbumOwnedByUser: jest.fn(),
  fetchAdditionalContentForAlbum: jest.fn(),
  mapAdditionalContentRow: jest.requireActual('../album-additional-content-db')
    .mapAdditionalContentRow,
}));

jest.mock('../album-additional-content-commit', () => ({
  commitAlbumAdditionalContentFromStaging: jest.fn(),
}));

jest.mock('../email-verification', () => ({
  guardUserEmailVerifiedForUpload: jest.fn(async () => null),
}));

jest.mock('../db', () => ({ query: jest.fn() }));

jest.mock('../entitlements', () => ({
  viewerHasPremiumAccessToArtist: jest.fn(async () => false),
}));

jest.mock('../artist-monetization', () => {
  const actual = jest.requireActual(
    '../artist-monetization'
  ) as typeof import('../artist-monetization');
  return {
    ...actual,
    artistHasMonetizationEnabled: jest.fn(async () => true),
    assertPremiumVisibilityAllowed: jest.fn(async () => ({ ok: true as const })),
  };
});

jest.mock('@supabase/supabase-js', () => ({
  createClient: jest.fn(() => ({
    storage: {
      from: () => ({
        createSignedUploadUrl: async () => ({
          data: {
            signedUrl: 'https://signed.example/upload',
            token: 'mock-upload-token',
            path: 'users/u/staging.zip',
          },
          error: null,
        }),
        createSignedUrl: async () => ({
          data: { signedUrl: 'https://signed.example/download' },
          error: null,
        }),
      }),
    },
  })),
}));

class PublicArtistResolverError extends Error {
  statusCode = 404;
}

jest.mock('../public-artist-resolver', () => ({
  PublicArtistResolverError,
  resolvePublicArtistUserId: jest.fn(async (slug: string) => {
    if (slug === 'artist-a') {
      return 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    }
    throw new PublicArtistResolverError('not found');
  }),
}));

import { requireArtistAccount } from '../api-helpers';
import {
  assertAlbumOwnedByUser,
  fetchAdditionalContentForAlbum,
} from '../album-additional-content-db';
import { commitAlbumAdditionalContentFromStaging } from '../album-additional-content-commit';
import { query } from '../db';
import { handler as additionalContentHandler } from '../../album-additional-content';
import { handler as uploadUrlHandler } from '../../get-album-additional-content-upload-url';
import { handler as downloadHandler } from '../../download-album-additional-content';
import { viewerHasPremiumAccessToArtist } from '../entitlements';

const mockAuth = requireArtistAccount as jest.MockedFunction<typeof requireArtistAccount>;
const mockOwn = assertAlbumOwnedByUser as jest.MockedFunction<typeof assertAlbumOwnedByUser>;
const mockFetch = fetchAdditionalContentForAlbum as jest.MockedFunction<
  typeof fetchAdditionalContentForAlbum
>;
const mockCommit = commitAlbumAdditionalContentFromStaging as jest.MockedFunction<
  typeof commitAlbumAdditionalContentFromStaging
>;
const mockQuery = query as jest.MockedFunction<typeof query>;

function jsonEvent(method: string, body?: Record<string, unknown>): HandlerEvent {
  return {
    httpMethod: method,
    path: '/api/albums/additional-content',
    headers: { authorization: 'Bearer test' },
    body: body ? JSON.stringify(body) : null,
    queryStringParameters: {},
    isBase64Encoded: false,
  } as HandlerEvent;
}

describe('album additional content handlers — access control', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuth.mockReturnValue(USER_A);
    mockOwn.mockResolvedValue(undefined);
    mockFetch.mockResolvedValue(null);
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
  });

  test('PUT returns 409 when commit lock is busy', async () => {
    const { AlbumAdditionalContentCommitLockBusyError } = jest.requireActual(
      '../album-additional-content-commit-lock'
    ) as typeof import('../album-additional-content-commit-lock');
    mockCommit.mockRejectedValueOnce(
      new AlbumAdditionalContentCommitLockBusyError(USER_A, ALBUM_A)
    );
    const staging = buildAlbumAdditionalContentStagingPath(USER_A, ALBUM_A);
    const res = await additionalContentHandler(
      jsonEvent('PUT', { albumId: ALBUM_A, storagePath: staging }),
      {} as never
    );
    expect(res.statusCode).toBe(409);
  });

  test('PUT rejects staging path for another user', async () => {
    const foreignStaging = buildAlbumAdditionalContentStagingPath(USER_B, ALBUM_A);
    const res = await additionalContentHandler(
      jsonEvent('PUT', { albumId: ALBUM_A, storagePath: foreignStaging }),
      {} as never
    );
    expect(res.statusCode).toBe(403);
    expect(mockCommit).not.toHaveBeenCalled();
  });

  test('PUT does not commit when album is not owned', async () => {
    mockOwn.mockRejectedValueOnce(Object.assign(new Error('Album not found'), { statusCode: 404 }));
    const staging = buildAlbumAdditionalContentStagingPath(USER_A, ALBUM_A);
    const res = await additionalContentHandler(
      jsonEvent('PUT', { albumId: ALBUM_A, storagePath: staging }),
      {} as never
    );
    expect(res.statusCode).toBe(404);
    expect(mockCommit).not.toHaveBeenCalled();
  });

  test('PATCH rejects updates when album is not owned', async () => {
    mockOwn.mockRejectedValueOnce(Object.assign(new Error('Album not found'), { statusCode: 404 }));
    const res = await additionalContentHandler(
      jsonEvent('PATCH', { albumId: 'foreign-album', title: 'Hack' }),
      {} as never
    );
    expect(res.statusCode).toBe(404);
  });

  test('DELETE rejects when album is not owned', async () => {
    mockOwn.mockRejectedValueOnce(Object.assign(new Error('Album not found'), { statusCode: 404 }));
    const res = await additionalContentHandler(
      jsonEvent('DELETE', { albumId: 'foreign-album' }),
      {} as never
    );
    expect(res.statusCode).toBe(404);
  });

  test('upload URL rejects without artist account', async () => {
    mockAuth.mockReturnValueOnce(null as never);
    const res = await uploadUrlHandler(
      jsonEvent('POST', { albumId: ALBUM_A, fileSizeBytes: 1024 }),
      {} as never
    );
    expect(res.statusCode).toBe(403);
  });

  test('upload URL rejects non-owned album', async () => {
    mockOwn.mockRejectedValueOnce(Object.assign(new Error('Album not found'), { statusCode: 404 }));
    const res = await uploadUrlHandler(
      jsonEvent('POST', { albumId: 'foreign-album', fileSizeBytes: 1024 }),
      {} as never
    );
    expect(res.statusCode).toBe(404);
  });

  test('upload URL allows exactly 50 MiB declared size', async () => {
    const res = await uploadUrlHandler(
      jsonEvent('POST', { albumId: ALBUM_A, fileSizeBytes: ALBUM_ADDITIONAL_CONTENT_MAX_BYTES }),
      {} as never
    );
    expect(res.statusCode).toBe(200);
    const json = JSON.parse(res.body ?? '{}');
    expect(json.data.storagePath).toContain('staging.zip');
    expect(json.data.uploadToken).toBe('mock-upload-token');
  });

  test('upload URL rejects 50 MiB + 1 byte declared size', async () => {
    const res = await uploadUrlHandler(
      jsonEvent('POST', {
        albumId: ALBUM_A,
        fileSizeBytes: ALBUM_ADDITIONAL_CONTENT_MAX_BYTES + 1,
      }),
      {} as never
    );
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body ?? '{}').error).toMatch(/too large/i);
  });

  test('download returns 404 for subscribers_only without premium', async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM albums')) {
        return {
          rows: [{ is_published: true, is_public: true, copyright_restricted: false }],
        };
      }
      return {
        rows: [
          {
            user_id: USER_A,
            album_id: ALBUM_A,
            title: 'Archive',
            storage_path: buildAlbumAdditionalContentStoragePath(USER_A, ALBUM_A),
            file_size_bytes: 100,
            photo_count: 1,
            visibility: 'subscribers_only',
          },
        ],
      };
    });
    (viewerHasPremiumAccessToArtist as jest.Mock).mockResolvedValueOnce(false);

    const res = await downloadHandler(
      {
        httpMethod: 'GET',
        path: '/api/artists/artist-a/albums/album-a/additional-content/download',
        headers: {},
        queryStringParameters: { slug: 'artist-a', albumId: ALBUM_A },
        body: null,
        isBase64Encoded: false,
      } as HandlerEvent,
      {} as never
    );
    expect(res.statusCode).toBe(404);
  });

  test('download returns 404 for hidden archive', async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM albums')) {
        return {
          rows: [{ is_published: true, is_public: true, copyright_restricted: false }],
        };
      }
      return { rows: [] };
    });

    const res = await downloadHandler(
      {
        httpMethod: 'GET',
        path: '/api/artists/artist-a/albums/album-a/additional-content/download',
        headers: {},
        queryStringParameters: { slug: 'artist-a', albumId: ALBUM_A },
        body: null,
        isBase64Encoded: false,
      } as HandlerEvent,
      {} as never
    );
    expect(res.statusCode).toBe(404);
  });

  test('download rejects mismatched storage_path (IDOR)', async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM albums')) {
        return {
          rows: [{ is_published: true, is_public: true, copyright_restricted: false }],
        };
      }
      return {
        rows: [
          {
            user_id: USER_A,
            album_id: ALBUM_A,
            title: 'Archive',
            storage_path: buildAlbumAdditionalContentStagingPath(USER_B, ALBUM_A),
            file_size_bytes: 100,
            photo_count: 1,
            visibility: 'public',
          },
        ],
      };
    });

    const res = await downloadHandler(
      {
        httpMethod: 'GET',
        path: '/api/artists/artist-a/albums/album-a/additional-content/download',
        headers: {},
        queryStringParameters: { slug: 'artist-a', albumId: ALBUM_A },
        body: null,
        isBase64Encoded: false,
      } as HandlerEvent,
      {} as never
    );
    expect(res.statusCode).toBe(404);
  });
});
