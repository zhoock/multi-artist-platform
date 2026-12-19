import { describe, expect, test } from '@jest/globals';

import { planAlbumAdditionalContentCommitRecovery } from '../album-additional-content-commit-recovery';

const STAGING = Buffer.alloc(200, 2);
const OLD = Buffer.alloc(100, 1);
const BACKUP = Buffer.alloc(100, 1);

describe('planAlbumAdditionalContentCommitRecovery', () => {
  test('idempotent when DB and archive already match staging', () => {
    const plan = planAlbumAdditionalContentCommitRecovery({
      stagingBuffer: STAGING,
      stagingSizeBytes: STAGING.length,
      archiveBuffer: STAGING,
      backupBuffer: BACKUP,
      dbFileSizeBytes: STAGING.length,
    });
    expect(plan.mode).toBe('idempotent-complete');
    expect(plan.publishStagingToArchive).toBe(false);
    expect(plan.createBackupFromArchive).toBe(false);
  });

  test('complete-db-only after crash between publish and DB', () => {
    const plan = planAlbumAdditionalContentCommitRecovery({
      stagingBuffer: STAGING,
      stagingSizeBytes: STAGING.length,
      archiveBuffer: STAGING,
      backupBuffer: BACKUP,
      dbFileSizeBytes: OLD.length,
    });
    expect(plan.mode).toBe('complete-db-only');
    expect(plan.useExistingBackup).toBe(true);
    expect(plan.createBackupFromArchive).toBe(false);
    expect(plan.publishStagingToArchive).toBe(false);
  });

  test('resume-after-backup when crash after backup but before publish', () => {
    const plan = planAlbumAdditionalContentCommitRecovery({
      stagingBuffer: STAGING,
      stagingSizeBytes: STAGING.length,
      archiveBuffer: OLD,
      backupBuffer: BACKUP,
      dbFileSizeBytes: OLD.length,
    });
    expect(plan.mode).toBe('resume-after-backup');
    expect(plan.createBackupFromArchive).toBe(false);
    expect(plan.publishStagingToArchive).toBe(true);
  });

  test('repair when archive diverged from backup and staging', () => {
    const plan = planAlbumAdditionalContentCommitRecovery({
      stagingBuffer: STAGING,
      stagingSizeBytes: STAGING.length,
      archiveBuffer: Buffer.from('corrupt'),
      backupBuffer: BACKUP,
      dbFileSizeBytes: OLD.length,
    });
    expect(plan.needsArchiveRepairFromBackup).toBe(true);
    expect(plan.createBackupFromArchive).toBe(false);
  });

  test('fresh commit creates backup when archive exists without backup file', () => {
    const plan = planAlbumAdditionalContentCommitRecovery({
      stagingBuffer: STAGING,
      stagingSizeBytes: STAGING.length,
      archiveBuffer: OLD,
      backupBuffer: null,
      dbFileSizeBytes: OLD.length,
    });
    expect(plan.mode).toBe('fresh');
    expect(plan.createBackupFromArchive).toBe(true);
  });
});
