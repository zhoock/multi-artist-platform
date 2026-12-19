import { describe, expect, test, jest, beforeEach } from '@jest/globals';

import {
  coerceFileForSignedUpload,
  parseStorageErrorBody,
  redactStorageDiagnosticText,
  uploadFileToSignedStorage,
} from '../signedUpload';

describe('signedUpload', () => {
  beforeEach(() => {
    jest.spyOn(console, 'info').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    global.fetch = jest.fn() as typeof fetch;
  });

  test('coerceFileForSignedUpload sets application/zip', () => {
    const raw = new File([new Uint8Array([1])], 'photos.zip', { type: '' });
    const coerced = coerceFileForSignedUpload(raw, { contentType: 'application/zip' });
    expect(coerced.type).toBe('application/zip');
    expect(coerced.name).toBe('photos.zip');
  });

  test('parseStorageErrorBody reads Supabase JSON envelope', () => {
    expect(
      parseStorageErrorBody(
        '{"statusCode":"415","error":"InvalidMimeType","message":"mime type application/zip is not supported"}'
      )
    ).toEqual({
      message: 'mime type application/zip is not supported',
      statusCode: '415',
      errorCode: 'InvalidMimeType',
    });
  });

  test('redactStorageDiagnosticText strips secrets', () => {
    const redacted = redactStorageDiagnosticText('failed token=abc123 Bearer xyz');
    expect(redacted).not.toContain('abc123');
    expect(redacted).not.toContain('xyz');
    expect(redacted).toContain('token=[redacted]');
    expect(redacted).toContain('Bearer [redacted]');
  });

  test('upload uses fetch multipart like track upload (no Authorization header)', async () => {
    const file = new File([new Uint8Array([1, 2])], 'archive.zip', { type: 'application/zip' });
    const fetchMock = global.fetch as jest.MockedFunction<typeof fetch>;
    fetchMock.mockResolvedValue({ ok: true, status: 200 } as Response);

    await uploadFileToSignedStorage({
      file,
      signedUrl: 'https://example.supabase.co/object/upload/sign/path?token=secret',
      storagePath: 'users/u/albums/a/additional-content/staging.zip',
      uploadToken: 'ignored-token',
      contentType: 'application/zip',
      logContext: 'albumAdditionalContent',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.method).toBe('PUT');
    const headers = init?.headers as Record<string, string>;
    expect(headers['x-upsert']).toBe('true');
    expect(headers.Authorization).toBeUndefined();
    expect(headers.apikey).toBeUndefined();
    expect(init?.body).toBeInstanceOf(FormData);
  });

  test('failed upload logs diagnostic fields and throws localized message', async () => {
    const file = new File([new Uint8Array([1])], 'archive.zip', { type: 'application/zip' });
    const fetchMock = global.fetch as jest.MockedFunction<typeof fetch>;
    fetchMock.mockResolvedValue({
      ok: false,
      status: 415,
      statusText: 'Unsupported Media Type',
      text: async () =>
        JSON.stringify({
          statusCode: '415',
          error: 'InvalidMimeType',
          message: 'mime type application/zip is not supported',
        }),
    } as Response);

    const errorSpy = jest.spyOn(console, 'error');

    await expect(
      uploadFileToSignedStorage({
        file,
        signedUrl: 'https://example.supabase.co/upload?token=secret',
        storagePath: 'users/u/staging.zip',
        lang: 'en',
        logContext: 'albumAdditionalContent',
      })
    ).rejects.toThrow('Failed to upload file');

    expect(errorSpy).toHaveBeenCalled();
    const logArgs = errorSpy.mock.calls[0]?.[2] as Record<string, unknown>;
    expect(logArgs.stage).toBe('storage_signed_upload_failed');
    expect(logArgs.transport).toBe('fetch_multipart');
    expect(logArgs.httpStatus).toBe(415);
    expect(logArgs.storageErrorCode).toBe('InvalidMimeType');
    expect(String(logArgs.storageMessage)).toContain('application/zip');
    expect(logArgs.bucketMimeHint).toContain('application/zip');
  });
});
