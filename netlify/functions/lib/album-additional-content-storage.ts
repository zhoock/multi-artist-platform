/**
 * Storage path guards for album additional content ZIP archives.
 */

import {
  ALBUM_ADDITIONAL_CONTENT_MAX_BYTES,
  ALBUM_ADDITIONAL_CONTENT_STAGING_BASENAME,
  ALBUM_ADDITIONAL_CONTENT_STORAGE_BASENAME,
  buildAlbumAdditionalContentBackupPath,
  buildAlbumAdditionalContentStoragePath,
  buildAlbumAdditionalContentStagingPath,
} from '../../../src/shared/lib/albums/albumAdditionalContent';
import { createSupabaseAdminClient, STORAGE_BUCKET_NAME } from './supabase';
import {
  auditAlbumAdditionalContentZipBuffer,
  AlbumAdditionalContentZipError,
  type AlbumAdditionalContentZipAuditResult,
} from './album-additional-content-zip';

export class AlbumAdditionalContentStorageError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'AlbumAdditionalContentStorageError';
    this.statusCode = statusCode;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function assertOwnedAlbumAdditionalContentPath(
  storagePath: string,
  authUserId: string,
  albumId: string
): string {
  const expected = buildAlbumAdditionalContentStoragePath(authUserId, albumId);
  const normalized = storagePath.trim().replace(/^\/+/, '');
  if (normalized !== expected) {
    throw new AlbumAdditionalContentStorageError(403, 'Invalid storage path for this album');
  }
  if (!UUID_RE.test(authUserId.trim())) {
    throw new AlbumAdditionalContentStorageError(403, 'Invalid owner');
  }
  if (!normalized.endsWith(`/${ALBUM_ADDITIONAL_CONTENT_STORAGE_BASENAME}`)) {
    throw new AlbumAdditionalContentStorageError(400, 'Invalid archive file name');
  }
  return normalized;
}

export function assertOwnedAlbumAdditionalContentStagingPath(
  storagePath: string,
  authUserId: string,
  albumId: string
): string {
  const expected = buildAlbumAdditionalContentStagingPath(authUserId, albumId);
  const normalized = storagePath.trim().replace(/^\/+/, '');
  if (normalized !== expected) {
    throw new AlbumAdditionalContentStorageError(403, 'Invalid storage path for this album');
  }
  if (!UUID_RE.test(authUserId.trim())) {
    throw new AlbumAdditionalContentStorageError(403, 'Invalid owner');
  }
  if (!normalized.endsWith(`/${ALBUM_ADDITIONAL_CONTENT_STAGING_BASENAME}`)) {
    throw new AlbumAdditionalContentStorageError(400, 'Invalid staging archive file name');
  }
  return normalized;
}

export function assertCanonicalAlbumAdditionalContentArchivePath(
  storagePath: string,
  ownerUserId: string,
  albumId: string
): void {
  const expected = buildAlbumAdditionalContentStoragePath(ownerUserId, albumId);
  if (storagePath.trim().replace(/^\/+/, '') !== expected) {
    throw new AlbumAdditionalContentStorageError(403, 'Invalid storage path for this album');
  }
}

export type LoadVerifiedAlbumAdditionalContentZipOptions = {
  /** When set, audited size must match (e.g. DB metadata for the prior live archive). */
  expectFileSizeBytes?: number | null;
};

export async function loadVerifiedAlbumAdditionalContentZip(
  storagePath: string,
  options?: LoadVerifiedAlbumAdditionalContentZipOptions
): Promise<Buffer | null> {
  const raw = await tryDownloadAlbumAdditionalContentObject(storagePath);
  if (!raw) {
    return null;
  }

  let audit;
  try {
    audit = auditAlbumAdditionalContentZipBuffer(raw);
  } catch (error) {
    if (error instanceof AlbumAdditionalContentZipError) {
      throw new AlbumAdditionalContentStorageError(400, 'Stored archive failed ZIP validation');
    }
    throw error;
  }

  if (audit.actualSizeBytes !== raw.length) {
    throw new AlbumAdditionalContentStorageError(400, 'Stored archive size mismatch');
  }

  const expected = options?.expectFileSizeBytes;
  if (expected != null && audit.actualSizeBytes !== expected) {
    throw new AlbumAdditionalContentStorageError(400, 'Stored archive failed integrity check');
  }

  return raw;
}

export async function tryDownloadAlbumAdditionalContentObject(
  storagePath: string
): Promise<Buffer | null> {
  try {
    return await downloadAlbumAdditionalContentObject(storagePath);
  } catch (error) {
    if (error instanceof AlbumAdditionalContentStorageError && error.statusCode === 400) {
      return null;
    }
    throw error;
  }
}

export async function downloadAlbumAdditionalContentObject(storagePath: string): Promise<Buffer> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    throw new AlbumAdditionalContentStorageError(500, 'Storage unavailable');
  }

  const { data, error } = await supabase.storage.from(STORAGE_BUCKET_NAME).download(storagePath);
  if (error || !data) {
    throw new AlbumAdditionalContentStorageError(400, 'Uploaded archive not found');
  }

  const buf = Buffer.from(await data.arrayBuffer());
  if (buf.length > ALBUM_ADDITIONAL_CONTENT_MAX_BYTES) {
    throw new AlbumAdditionalContentStorageError(400, 'File is too large');
  }
  return buf;
}

export type AlbumAdditionalContentStagingAudit = AlbumAdditionalContentZipAuditResult & {
  buffer: Buffer;
};

export async function loadAndAuditAlbumAdditionalContentStaging(
  stagingPath: string
): Promise<AlbumAdditionalContentStagingAudit> {
  const buf = await downloadAlbumAdditionalContentObject(stagingPath);
  try {
    const audit = auditAlbumAdditionalContentZipBuffer(buf);
    return { ...audit, buffer: buf };
  } catch (error) {
    if (error instanceof AlbumAdditionalContentZipError) {
      throw new AlbumAdditionalContentStorageError(error.statusCode, error.message);
    }
    throw error;
  }
}

export async function albumAdditionalContentObjectExists(storagePath: string): Promise<boolean> {
  try {
    await downloadAlbumAdditionalContentObject(storagePath);
    return true;
  } catch (error) {
    if (error instanceof AlbumAdditionalContentStorageError && error.statusCode === 400) {
      return false;
    }
    throw error;
  }
}

export async function uploadAlbumAdditionalContentObject(
  storagePath: string,
  buffer: Buffer
): Promise<void> {
  if (buffer.length > ALBUM_ADDITIONAL_CONTENT_MAX_BYTES) {
    throw new AlbumAdditionalContentStorageError(400, 'File is too large');
  }
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    throw new AlbumAdditionalContentStorageError(500, 'Storage unavailable');
  }
  const { error } = await supabase.storage.from(STORAGE_BUCKET_NAME).upload(storagePath, buffer, {
    upsert: true,
    contentType: 'application/zip',
  });
  if (error) {
    throw new AlbumAdditionalContentStorageError(500, error.message || 'Failed to upload archive');
  }
}

export async function copyAlbumAdditionalContentObject(
  fromPath: string,
  toPath: string,
  options?: LoadVerifiedAlbumAdditionalContentZipOptions
): Promise<void> {
  const buf = await loadVerifiedAlbumAdditionalContentZip(fromPath, options);
  if (!buf) {
    throw new AlbumAdditionalContentStorageError(400, 'Source archive not found');
  }
  await uploadAlbumAdditionalContentObject(toPath, buf);
}

export async function restoreArchiveFromBackup(
  archivePath: string,
  backupPath: string,
  options?: LoadVerifiedAlbumAdditionalContentZipOptions
): Promise<void> {
  const buf = await loadVerifiedAlbumAdditionalContentZip(backupPath, options);
  if (!buf) {
    throw new AlbumAdditionalContentStorageError(400, 'Backup archive is missing or invalid');
  }
  await uploadAlbumAdditionalContentObject(archivePath, buf);
}

export async function removeAlbumAdditionalContentStoragePath(storagePath: string): Promise<void> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) return;
  await supabase.storage.from(STORAGE_BUCKET_NAME).remove([storagePath]);
}
