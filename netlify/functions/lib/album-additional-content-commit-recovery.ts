/**
 * Pure recovery planning for interrupted additional-content commits.
 */

export type CommitRecoveryMode =
  | 'idempotent-complete'
  | 'complete-db-only'
  | 'resume-after-backup'
  | 'fresh';

export type AlbumAdditionalContentCommitPlan = {
  mode: CommitRecoveryMode;
  /** Existing archive.previous.zip must not be overwritten. */
  useExistingBackup: boolean;
  createBackupFromArchive: boolean;
  publishStagingToArchive: boolean;
  /** Archive content is inconsistent — caller should restore from backup before re-planning. */
  needsArchiveRepairFromBackup: boolean;
};

export function buffersContentEqual(a: Buffer | null, b: Buffer | null): boolean {
  if (a == null || b == null) return false;
  return a.length === b.length && a.equals(b);
}

export function planAlbumAdditionalContentCommitRecovery(params: {
  stagingBuffer: Buffer;
  stagingSizeBytes: number;
  archiveBuffer: Buffer | null;
  backupBuffer: Buffer | null;
  dbFileSizeBytes: number | null;
}): AlbumAdditionalContentCommitPlan {
  const { stagingBuffer, stagingSizeBytes, archiveBuffer, backupBuffer, dbFileSizeBytes } = params;

  const archiveMatchesStaging = buffersContentEqual(archiveBuffer, stagingBuffer);
  const archiveMatchesBackup = buffersContentEqual(archiveBuffer, backupBuffer);
  const dbMatchesStagingSize =
    dbFileSizeBytes != null && dbFileSizeBytes === stagingSizeBytes && archiveMatchesStaging;
  const dbMatchesArchiveSize =
    dbFileSizeBytes != null &&
    archiveBuffer != null &&
    dbFileSizeBytes === archiveBuffer.length &&
    archiveMatchesStaging;

  if (dbMatchesStagingSize && archiveMatchesStaging) {
    return {
      mode: 'idempotent-complete',
      useExistingBackup: backupBuffer != null,
      createBackupFromArchive: false,
      publishStagingToArchive: false,
      needsArchiveRepairFromBackup: false,
    };
  }

  if (backupBuffer != null && archiveMatchesStaging && !dbMatchesStagingSize) {
    return {
      mode: 'complete-db-only',
      useExistingBackup: true,
      createBackupFromArchive: false,
      publishStagingToArchive: false,
      needsArchiveRepairFromBackup: false,
    };
  }

  if (backupBuffer != null && archiveMatchesBackup && !archiveMatchesStaging) {
    return {
      mode: 'resume-after-backup',
      useExistingBackup: true,
      createBackupFromArchive: false,
      publishStagingToArchive: true,
      needsArchiveRepairFromBackup: false,
    };
  }

  if (
    backupBuffer != null &&
    archiveBuffer != null &&
    !archiveMatchesStaging &&
    !archiveMatchesBackup
  ) {
    return {
      mode: 'fresh',
      useExistingBackup: true,
      createBackupFromArchive: false,
      publishStagingToArchive: true,
      needsArchiveRepairFromBackup: true,
    };
  }

  const hadArchive = archiveBuffer != null;
  return {
    mode: 'fresh',
    useExistingBackup: false,
    createBackupFromArchive: hadArchive && backupBuffer == null,
    publishStagingToArchive: true,
    needsArchiveRepairFromBackup: false,
  };
}
