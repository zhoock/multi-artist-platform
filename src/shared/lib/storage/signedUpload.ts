/**
 * Client upload to Supabase Storage via signed upload URL.
 * Same transport as prepareAndUploadTrack: PUT + multipart FormData + x-upsert (no apikey/anon headers).
 */

import type { SupportedLang } from '@shared/model/lang';
import { resolveTrackUploadErrorCopy } from '@shared/lib/tracks/trackUploadErrorMessages';

export const SIGNED_STORAGE_UPLOAD_LOG_TAG = '[signedStorageUpload]';

export function coerceFileForSignedUpload(
  file: File,
  options: { contentType: string; fileName?: string }
): File {
  const name = options.fileName ?? file.name;
  const type = options.contentType;
  if (file.name === name && file.type === type) {
    return file;
  }
  return new File([file], name, { type });
}

export type ParsedStorageError = {
  message: string;
  statusCode?: string;
  errorCode?: string;
};

export function parseStorageErrorBody(raw: string): ParsedStorageError {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { message: '' };
  }
  try {
    const parsed = JSON.parse(trimmed) as {
      message?: string;
      error?: string;
      statusCode?: string;
    };
    const message = parsed.message?.trim() || parsed.error?.trim() || trimmed;
    return {
      message,
      statusCode: parsed.statusCode,
      errorCode: typeof parsed.error === 'string' ? parsed.error : undefined,
    };
  } catch {
    return { message: trimmed.slice(0, 500) };
  }
}

/** Redact tokens and URLs before logging. */
export function redactStorageDiagnosticText(text: string): string {
  return text
    .replace(/token=[^&\s]+/gi, 'token=[redacted]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/https?:\/\/\S+/gi, '[url]');
}

function storageObjectBasename(storagePath: string): string {
  const clean = storagePath.trim().replace(/^\/+/, '');
  const parts = clean.split('/');
  return parts[parts.length - 1] ?? clean;
}

function isMimeRestrictionError(parsed: ParsedStorageError): boolean {
  const blob = `${parsed.errorCode ?? ''} ${parsed.message}`.toLowerCase();
  return /invalidmimetype|invalid_mime|mime type/.test(blob);
}

export type UploadFileToSignedStorageParams = {
  file: File;
  storagePath: string;
  signedUrl: string;
  /** Ignored for transport; tracks use signedUrl + fetch only. */
  uploadToken?: string;
  contentType?: string;
  logContext?: string;
  lang?: SupportedLang;
};

function buildStorageUploadUserError(
  status: number,
  detail: string,
  lang: SupportedLang | undefined
): Error {
  const copy = resolveTrackUploadErrorCopy(lang ?? 'en');
  const normalized = detail.trim().toLowerCase();
  if (
    status === 413 ||
    /too large|payload too large|entity too large|maximum.*size|entitytoolarge/i.test(normalized)
  ) {
    return new Error(copy.fileTooLarge);
  }
  return new Error(copy.fileFailed);
}

function logStorageUpload(
  logContext: string,
  level: 'info' | 'error',
  details: Record<string, string | number | boolean | undefined>
): void {
  const payload = { ...details };
  if (level === 'info') {
    console.info(SIGNED_STORAGE_UPLOAD_LOG_TAG, logContext, payload);
  } else {
    console.error(SIGNED_STORAGE_UPLOAD_LOG_TAG, logContext, payload);
  }
}

/**
 * Signed Storage upload — mirrors prepareAndUploadTrack (fetch multipart only).
 */
export async function uploadFileToSignedStorage(
  params: UploadFileToSignedStorageParams
): Promise<void> {
  const contentType = params.contentType ?? (params.file.type || 'application/octet-stream');
  const file = coerceFileForSignedUpload(params.file, {
    contentType,
    fileName: params.file.name,
  });
  const logContext = params.logContext ?? 'storage';
  const objectBasename = storageObjectBasename(params.storagePath);

  logStorageUpload(logContext, 'info', {
    stage: 'storage_signed_upload_start',
    transport: 'fetch_multipart',
    objectBasename,
    fileBytes: file.size,
    fileType: file.type,
    contentType,
    hasUploadToken: Boolean(params.uploadToken),
  });

  const formData = new FormData();
  formData.append('cacheControl', '3600');
  formData.append('', file);

  const response = await fetch(params.signedUrl, {
    method: 'PUT',
    headers: { 'x-upsert': 'true' },
    body: formData,
  });

  if (response.ok) {
    logStorageUpload(logContext, 'info', {
      stage: 'storage_signed_upload_success',
      transport: 'fetch_multipart',
      httpStatus: response.status,
      objectBasename,
      fileBytes: file.size,
    });
    return;
  }

  const errorText = await response.text().catch(() => '');
  const parsed = parseStorageErrorBody(errorText);
  const mimeBlocked = isMimeRestrictionError(parsed);

  logStorageUpload(logContext, 'error', {
    stage: 'storage_signed_upload_failed',
    transport: 'fetch_multipart',
    httpStatus: response.status,
    httpStatusText: response.statusText,
    storageStatusCode: parsed.statusCode,
    storageErrorCode: parsed.errorCode,
    storageMessage: redactStorageDiagnosticText(parsed.message),
    fileType: file.type,
    contentType,
    objectBasename,
    fileBytes: file.size,
    ...(mimeBlocked
      ? {
          bucketMimeHint:
            'user-media Allowed MIME types must include application/zip — see docs/SUPABASE-STORAGE-SETUP.md',
        }
      : {}),
  });

  throw buildStorageUploadUserError(response.status, parsed.message, params.lang);
}
