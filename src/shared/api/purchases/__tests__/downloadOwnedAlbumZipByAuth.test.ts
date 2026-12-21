/** @jest-environment jsdom */

import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

type AuthFetchModule = typeof import('@shared/lib/authFetch');
type PurchasesModule = typeof import('@shared/api/purchases');

function trackResponse(): Response {
  return {
    ok: true,
    status: 200,
    blob: async () => new Blob(['audio-bytes'], { type: 'audio/mpeg' }),
    headers: {
      get: (name: string) => (name.toLowerCase() === 'content-type' ? 'audio/mpeg' : null),
    },
  } as unknown as Response;
}

function notFoundResponse(): Response {
  return {
    ok: false,
    status: 404,
    json: async () => ({ success: false, error: 'Not found' }),
  } as unknown as Response;
}

function additionalContentMetaResponse(): Response {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      success: true,
      data: {
        url: 'https://signed.example/additional.zip',
        fileName: 'Photo Archive.zip',
      },
    }),
  } as unknown as Response;
}

function isTrackDownloadUrl(url: string): boolean {
  return url.includes('/api/download?') && url.includes('track=');
}

function isOwnedAdditionalContentUrl(url: string): boolean {
  return url.includes('/api/albums/additional-content/owned-download');
}

function requireCapturedZip(blob: Blob | null): Blob {
  if (!blob) {
    throw new Error('Expected album zip blob to be captured');
  }
  return blob;
}

function mockAuthFetchOnce(impl: AuthFetchModule['fetchWithAuthSession']) {
  jest.doMock('@shared/lib/authFetch', () => ({
    fetchWithAuthSession: jest.fn(impl),
  }));
}

function mockAuth() {
  jest.doMock('@shared/lib/auth', () => ({
    getAuthHeader: () => ({ Authorization: 'Bearer test-jwt' }),
    subscribeAuthSession: jest.fn(() => () => {}),
  }));
}

describe('downloadOwnedAlbumZipByAuth', () => {
  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '';
    window.URL.createObjectURL = jest.fn(() => 'blob:mock');
    window.URL.revokeObjectURL = jest.fn();
  });

  afterEach(() => {
    jest.dontMock('@shared/lib/authFetch');
    jest.dontMock('@shared/lib/auth');
  });

  test('uses albumId + Authorization for each track (no purchase token URLs)', async () => {
    await jest.isolateModulesAsync(async () => {
      mockAuth();
      const fetchSpy: jest.MockedFunction<AuthFetchModule['fetchWithAuthSession']> = jest.fn(
        async (input) => {
          const url = String(input);
          if (isOwnedAdditionalContentUrl(url)) {
            return notFoundResponse();
          }
          return trackResponse();
        }
      );
      mockAuthFetchOnce(fetchSpy);

      const { downloadOwnedAlbumZipByAuth } = (await import(
        '@shared/api/purchases'
      )) as PurchasesModule;

      await downloadOwnedAlbumZipByAuth({
        albumId: 'my-album-slug',
        artist: 'Artist',
        album: 'Album',
        tracks: [
          { trackId: 't1', title: 'One' },
          { trackId: 't2', title: 'Two' },
        ],
      });

      const trackCalls = fetchSpy.mock.calls.filter((call) => isTrackDownloadUrl(String(call[0])));
      expect(trackCalls).toHaveLength(2);

      trackCalls.forEach((call) => {
        const url = call[0] as string;
        const init = call[1] as RequestInit | undefined;
        expect(url).toContain('albumId=my-album-slug');
        expect(url).toContain('track=');
        expect(url).not.toContain('token=');
        expect(init?.headers).toEqual({ Authorization: 'Bearer test-jwt' });
      });
    });
  });

  test('omits additional content from the album archive when it is missing or hidden', async () => {
    await jest.isolateModulesAsync(async () => {
      mockAuth();
      const fetchSpy: jest.MockedFunction<AuthFetchModule['fetchWithAuthSession']> = jest.fn(
        async (input) => {
          const url = String(input);
          if (isOwnedAdditionalContentUrl(url)) {
            return notFoundResponse();
          }
          return trackResponse();
        }
      );
      mockAuthFetchOnce(fetchSpy);

      let capturedZip: Blob | null = null;
      window.URL.createObjectURL = jest.fn((blob: Blob) => {
        capturedZip = blob;
        return 'blob:mock';
      });

      const { downloadOwnedAlbumZipByAuth } = (await import(
        '@shared/api/purchases'
      )) as PurchasesModule;

      await downloadOwnedAlbumZipByAuth({
        albumId: 'my-album-slug',
        artist: 'Artist',
        album: 'Album',
        tracks: [{ trackId: 't1', title: 'One' }],
      });

      const { default: JSZip } = await import('jszip');
      const zip = await JSZip.loadAsync(requireCapturedZip(capturedZip));
      expect(Object.keys(zip.files)).toEqual(['01-One.mp3']);
    });
  });

  test('adds additional content zip to the album archive when it is available', async () => {
    await jest.isolateModulesAsync(async () => {
      mockAuth();
      const fetchSpy: jest.MockedFunction<AuthFetchModule['fetchWithAuthSession']> = jest.fn(
        async (input) => {
          const url = String(input);
          if (isOwnedAdditionalContentUrl(url)) {
            return additionalContentMetaResponse();
          }
          return trackResponse();
        }
      );
      mockAuthFetchOnce(fetchSpy);

      const originalFetch = global.fetch;
      global.fetch = jest.fn(async (input: RequestInfo | URL) => {
        expect(String(input)).toBe('https://signed.example/additional.zip');
        return {
          ok: true,
          blob: async () => new Blob(['zip-bytes'], { type: 'application/zip' }),
        } as unknown as Response;
      }) as typeof fetch;

      let capturedZip: Blob | null = null;
      window.URL.createObjectURL = jest.fn((blob: Blob) => {
        capturedZip = blob;
        return 'blob:mock';
      });

      try {
        const { downloadOwnedAlbumZipByAuth } = (await import(
          '@shared/api/purchases'
        )) as PurchasesModule;

        await downloadOwnedAlbumZipByAuth({
          albumId: 'my-album-slug',
          artist: 'Artist',
          album: 'Album',
          tracks: [{ trackId: 't1', title: 'One' }],
        });

        expect(fetchSpy).toHaveBeenCalledWith(
          '/api/albums/additional-content/owned-download?albumId=my-album-slug',
          { headers: { Authorization: 'Bearer test-jwt' } }
        );
        expect(capturedZip).toBeTruthy();

        const { default: JSZip } = await import('jszip');
        const zip = await JSZip.loadAsync(requireCapturedZip(capturedZip));
        expect(Object.keys(zip.files)).toEqual(
          expect.arrayContaining(['01-One.mp3', 'Photo Archive.zip'])
        );
      } finally {
        global.fetch = originalFetch;
      }
    });
  });
});
