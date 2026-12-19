import { describe, expect, test, jest, beforeEach } from '@jest/globals';

const getTokenMock = jest.fn<() => string | null>();
const getAuthHeaderMock = jest.fn<() => { Authorization: string } | Record<string, never>>();
const fetchWithAuthSessionMock =
  jest.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();
const uploadFileToSignedStorageMock = jest.fn<(params: unknown) => Promise<void>>();

jest.mock('@shared/lib/auth', () => ({
  getToken: () => getTokenMock(),
  getAuthHeader: () => getAuthHeaderMock(),
}));

jest.mock('@shared/lib/authFetch', () => ({
  fetchWithAuthSession: (input: RequestInfo | URL, init?: RequestInit) =>
    fetchWithAuthSessionMock(input, init),
}));

jest.mock('@shared/lib/storage/signedUpload', () => ({
  coerceFileForSignedUpload: (file: File) => file,
  uploadFileToSignedStorage: (params: unknown) => uploadFileToSignedStorageMock(params),
}));

import { uploadAlbumAdditionalContentZip } from '../index';

function zipFile(bytes = 64): File {
  return new File([new Uint8Array(bytes)], 'photos.zip', { type: 'application/zip' });
}

describe('uploadAlbumAdditionalContentZip auth', () => {
  beforeEach(() => {
    getTokenMock.mockReset();
    getAuthHeaderMock.mockReset();
    fetchWithAuthSessionMock.mockReset();
    uploadFileToSignedStorageMock.mockReset();
    uploadFileToSignedStorageMock.mockResolvedValue(undefined);
  });

  test('does not call API when session token is missing', async () => {
    getTokenMock.mockReturnValue(null);

    await expect(uploadAlbumAdditionalContentZip('album-1', zipFile())).rejects.toThrow(
      'User is not authenticated'
    );
    expect(fetchWithAuthSessionMock).not.toHaveBeenCalled();
  });

  test('sends Authorization on upload-url and commit requests', async () => {
    getTokenMock.mockReturnValue('session-jwt');
    getAuthHeaderMock.mockReturnValue({ Authorization: 'Bearer session-jwt' });

    fetchWithAuthSessionMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          data: {
            signedUrl: 'https://storage.example/upload',
            storagePath: 'users/u/staging.zip',
            uploadToken: 'supabase-sign-token',
          },
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          data: {
            albumId: 'album-1',
            title: 'Photo Archive',
            visibility: 'hidden',
            fileSizeBytes: 64,
            storagePath: 'users/u/archive.zip',
          },
        }),
      } as Response);

    await uploadAlbumAdditionalContentZip('album-1', zipFile(), { title: 'Photo Archive' });

    expect(fetchWithAuthSessionMock).toHaveBeenCalledTimes(2);

    const uploadUrlCall = fetchWithAuthSessionMock.mock.calls[0];
    expect(uploadUrlCall[0]).toBe('/api/albums/additional-content/upload-url');
    const uploadUrlHeaders = uploadUrlCall[1]?.headers as Record<string, string>;
    expect(uploadUrlHeaders.Authorization).toBe('Bearer session-jwt');

    const commitCall = fetchWithAuthSessionMock.mock.calls[1];
    expect(commitCall[0]).toBe('/api/albums/additional-content');
    const commitHeaders = commitCall[1]?.headers as Record<string, string>;
    expect(commitHeaders.Authorization).toBe('Bearer session-jwt');

    expect(uploadFileToSignedStorageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        signedUrl: 'https://storage.example/upload',
        storagePath: 'users/u/staging.zip',
        uploadToken: 'supabase-sign-token',
        contentType: 'application/zip',
        logContext: 'albumAdditionalContent',
      })
    );
  });
});
