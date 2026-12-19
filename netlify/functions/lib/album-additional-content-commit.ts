/**
 * Commits a validated staging ZIP to archive + DB with backup/rollback on DB failure.
 */

import {
  ALBUM_ADDITIONAL_CONTENT_MAX_BYTES,
  buildAlbumAdditionalContentBackupPath,
  buildAlbumAdditionalContentStoragePath,
  type AlbumAdditionalContentVisibility,
} from '../../../src/shared/lib/albums/albumAdditionalContent';
import {
  fetchAdditionalContentForAlbum,
  mapAdditionalContentRow,
  type AlbumAdditionalContentRow,
} from './album-additional-content-db';
import { withAlbumAdditionalContentCommitLock } from './album-additional-content-commit-lock';
import { planAlbumAdditionalContentCommitRecovery } from './album-additional-content-commit-recovery';
import {
  AlbumAdditionalContentStorageError,
  copyAlbumAdditionalContentObject,
  loadAndAuditAlbumAdditionalContentStaging,
  loadVerifiedAlbumAdditionalContentZip,
  removeAlbumAdditionalContentStoragePath,
  restoreArchiveFromBackup,
  tryDownloadAlbumAdditionalContentObject,
  uploadAlbumAdditionalContentObject,
} from './album-additional-content-storage';

export type CommitAlbumAdditionalContentInput = {
  userId: string;
  albumId: string;
  stagingPath: string;
  title: string;
  visibility: AlbumAdditionalContentVisibility;
};

export type CommitAlbumAdditionalContentResult = ReturnType<typeof mapAdditionalContentRow> & {
  storagePath: string;
};

async function upsertAdditionalContentRow(params: {
  userId: string;
  albumId: string;
  title: string;
  archivePath: string;
  fileSizeBytes: number;
  photoCount: number | null;
  visibility: AlbumAdditionalContentVisibility;
}): Promise<AlbumAdditionalContentRow> {
  const { query } = await import('./db');
  const result = await query<AlbumAdditionalContentRow>(
    `INSERT INTO album_additional_content (
       user_id, album_id, title, storage_path, file_size_bytes, photo_count, visibility, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
     ON CONFLICT (user_id, album_id) DO UPDATE SET
       title = EXCLUDED.title,
       storage_path = EXCLUDED.storage_path,
       file_size_bytes = EXCLUDED.file_size_bytes,
       photo_count = EXCLUDED.photo_count,
       updated_at = NOW()
     RETURNING user_id, album_id, title, storage_path, file_size_bytes, photo_count, visibility`,
    [
      params.userId,
      params.albumId,
      params.title,
      params.archivePath,
      params.fileSizeBytes,
      params.photoCount,
      params.visibility,
    ]
  );
  const row = result.rows[0];
  if (!row) {
    throw new Error('Failed to persist additional content metadata');
  }
  return row;
}

async function cleanupCommitArtifacts(stagingPath: string, backupPath: string): Promise<void> {
  await removeAlbumAdditionalContentStoragePath(stagingPath);
  await removeAlbumAdditionalContentStoragePath(backupPath);
}

function dbExpectsPriorArchiveSize(
  dbFileSizeBytes: number | null,
  stagingSizeBytes: number
): number | null {
  if (dbFileSizeBytes == null) return null;
  return dbFileSizeBytes === stagingSizeBytes ? null : dbFileSizeBytes;
}

async function loadArchiveAndBackupForRecovery(params: {
  archivePath: string;
  backupPath: string;
  dbFileSizeBytes: number | null;
  stagingSizeBytes: number;
}): Promise<{
  archiveBuffer: Buffer | null;
  backupBuffer: Buffer | null;
  preExistingBackup: boolean;
}> {
  const priorSize = dbExpectsPriorArchiveSize(params.dbFileSizeBytes, params.stagingSizeBytes);

  let archiveBuffer: Buffer | null = null;
  const archiveRaw = await tryDownloadAlbumAdditionalContentObject(params.archivePath);
  if (archiveRaw) {
    try {
      archiveBuffer = await loadVerifiedAlbumAdditionalContentZip(params.archivePath);
    } catch (error) {
      if (error instanceof AlbumAdditionalContentStorageError) {
        throw new AlbumAdditionalContentStorageError(400, 'Stored archive failed ZIP validation');
      }
      throw error;
    }
  }

  let backupBuffer: Buffer | null = null;
  let preExistingBackup = false;
  const backupRaw = await tryDownloadAlbumAdditionalContentObject(params.backupPath);
  if (backupRaw) {
    try {
      backupBuffer = await loadVerifiedAlbumAdditionalContentZip(params.backupPath, {
        expectFileSizeBytes: priorSize,
      });
      preExistingBackup = true;
    } catch (error) {
      if (error instanceof AlbumAdditionalContentStorageError) {
        throw new AlbumAdditionalContentStorageError(
          400,
          'Backup archive is corrupted and cannot be used for recovery'
        );
      }
      throw error;
    }
  }

  return { archiveBuffer, backupBuffer, preExistingBackup };
}

export async function commitAlbumAdditionalContentFromStaging(
  input: CommitAlbumAdditionalContentInput
): Promise<CommitAlbumAdditionalContentResult> {
  return withAlbumAdditionalContentCommitLock(input.userId, input.albumId, () =>
    commitAlbumAdditionalContentFromStagingUnlocked(input)
  );
}

/** @internal Exported for tests behind lock mock. */
export async function commitAlbumAdditionalContentFromStagingUnlocked(
  input: CommitAlbumAdditionalContentInput
): Promise<CommitAlbumAdditionalContentResult> {
  const { userId, albumId, stagingPath, title, visibility } = input;
  const archivePath = buildAlbumAdditionalContentStoragePath(userId, albumId);
  const backupPath = buildAlbumAdditionalContentBackupPath(userId, albumId);

  const preExistingDb = await fetchAdditionalContentForAlbum(userId, albumId);
  const resolvedVisibility = preExistingDb?.visibility ?? visibility;
  const dbFileSizeBytes = preExistingDb?.fileSizeBytes ?? null;

  let stagingAudit;
  try {
    stagingAudit = await loadAndAuditAlbumAdditionalContentStaging(stagingPath);
  } catch (error) {
    await removeAlbumAdditionalContentStoragePath(stagingPath);
    throw error;
  }

  if (stagingAudit.actualSizeBytes > ALBUM_ADDITIONAL_CONTENT_MAX_BYTES) {
    await removeAlbumAdditionalContentStoragePath(stagingPath);
    throw new AlbumAdditionalContentStorageError(400, 'File is too large');
  }

  const priorSize = dbExpectsPriorArchiveSize(dbFileSizeBytes, stagingAudit.actualSizeBytes);

  let {
    archiveBuffer,
    backupBuffer: backupBufferAtStart,
    preExistingBackup,
  } = await loadArchiveAndBackupForRecovery({
    archivePath,
    backupPath,
    dbFileSizeBytes,
    stagingSizeBytes: stagingAudit.actualSizeBytes,
  });

  let plan = planAlbumAdditionalContentCommitRecovery({
    stagingBuffer: stagingAudit.buffer,
    stagingSizeBytes: stagingAudit.actualSizeBytes,
    archiveBuffer,
    backupBuffer: backupBufferAtStart,
    dbFileSizeBytes,
  });

  if (plan.needsArchiveRepairFromBackup && backupBufferAtStart) {
    await restoreArchiveFromBackup(archivePath, backupPath, { expectFileSizeBytes: priorSize });
    archiveBuffer = Buffer.from(backupBufferAtStart);
    plan = planAlbumAdditionalContentCommitRecovery({
      stagingBuffer: stagingAudit.buffer,
      stagingSizeBytes: stagingAudit.actualSizeBytes,
      archiveBuffer,
      backupBuffer: backupBufferAtStart,
      dbFileSizeBytes,
    });
  }

  if (plan.mode === 'idempotent-complete') {
    await cleanupCommitArtifacts(stagingPath, backupPath);
    if (preExistingDb) {
      return { ...preExistingDb, storagePath: archivePath };
    }
    const row = await upsertAdditionalContentRow({
      userId,
      albumId,
      title,
      archivePath,
      fileSizeBytes: stagingAudit.actualSizeBytes,
      photoCount: stagingAudit.photoCount,
      visibility: resolvedVisibility,
    });
    return {
      ...mapAdditionalContentRow(row, { includeStoragePath: true }),
      storagePath: archivePath,
    };
  }

  let backupCreatedThisRun = false;
  let didPublishThisRun = false;

  try {
    if (plan.createBackupFromArchive) {
      await copyAlbumAdditionalContentObject(archivePath, backupPath, {
        expectFileSizeBytes: dbFileSizeBytes ?? undefined,
      });
      backupCreatedThisRun = true;
    }

    if (plan.publishStagingToArchive) {
      await uploadAlbumAdditionalContentObject(archivePath, stagingAudit.buffer);
      didPublishThisRun = true;
    }

    const row = await upsertAdditionalContentRow({
      userId,
      albumId,
      title,
      archivePath,
      fileSizeBytes: stagingAudit.actualSizeBytes,
      photoCount: stagingAudit.photoCount,
      visibility: resolvedVisibility,
    });

    await cleanupCommitArtifacts(stagingPath, backupPath);

    return {
      ...mapAdditionalContentRow(row, { includeStoragePath: true }),
      storagePath: archivePath,
    };
  } catch (error) {
    if (didPublishThisRun) {
      try {
        if (preExistingBackup || backupCreatedThisRun) {
          await restoreArchiveFromBackup(archivePath, backupPath, {
            expectFileSizeBytes: priorSize ?? dbFileSizeBytes ?? undefined,
          });
        } else {
          await removeAlbumAdditionalContentStoragePath(archivePath);
        }
      } catch (restoreError) {
        console.error('[album-additional-content-commit] Archive rollback failed', restoreError);
      }
    }

    if (backupCreatedThisRun && !preExistingBackup) {
      await removeAlbumAdditionalContentStoragePath(backupPath);
    }

    throw error;
  }
}
