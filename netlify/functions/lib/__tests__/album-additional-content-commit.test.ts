import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import JSZip from 'jszip';

import { commitAlbumAdditionalContentFromStagingUnlocked } from '../album-additional-content-commit';
import * as db from '../album-additional-content-db';
import * as storage from '../album-additional-content-storage';
import { AlbumAdditionalContentStorageError } from '../album-additional-content-storage';
import { query } from '../db';
import {
  buildAlbumAdditionalContentBackupPath,
  buildAlbumAdditionalContentStagingPath,
  buildAlbumAdditionalContentStoragePath,
} from '../../../../src/shared/lib/albums/albumAdditionalContent';

jest.mock('../db', () => ({ query: jest.fn() }));
jest.mock('../album-additional-content-commit-lock', () => ({
  withAlbumAdditionalContentCommitLock: (_u: string, _a: string, fn: () => Promise<unknown>) =>
    fn(),
}));

const mockQuery = query as jest.MockedFunction<typeof query>;

const USER = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const ALBUM = 'rubber-soul';

async function zipBuffer(seed: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('a.jpg', seed.repeat(80));
  return Buffer.from(await zip.generateAsync({ type: 'uint8array', compression: 'STORE' }));
}

describe('commitAlbumAdditionalContentFromStaging', () => {
  const stagingPath = buildAlbumAdditionalContentStagingPath(USER, ALBUM);
  const archivePath = buildAlbumAdditionalContentStoragePath(USER, ALBUM);
  const backupPath = buildAlbumAdditionalContentBackupPath(USER, ALBUM);

  const store = new Map<string, Buffer>();
  let dbMeta: {
    fileSizeBytes: number | null;
    title: string;
    visibility: 'public' | 'hidden';
  } | null = null;

  beforeEach(() => {
    jest.restoreAllMocks();
    store.clear();
    dbMeta = null;

    jest.spyOn(db, 'fetchAdditionalContentForAlbum').mockImplementation(async () => {
      if (!dbMeta) return null;
      return {
        albumId: ALBUM,
        title: dbMeta.title,
        fileSizeBytes: dbMeta.fileSizeBytes,
        photoCount: 1,
        visibility: dbMeta.visibility,
        storagePath: archivePath,
      };
    });

    jest
      .spyOn(storage, 'loadAndAuditAlbumAdditionalContentStaging')
      .mockImplementation(async () => {
        const buffer = store.get(stagingPath) ?? (await zipBuffer('staging'));
        return {
          buffer,
          actualSizeBytes: buffer.length,
          photoCount: 1,
          entryCount: 1,
        };
      });

    jest
      .spyOn(storage, 'tryDownloadAlbumAdditionalContentObject')
      .mockImplementation(async (path) => {
        return store.get(path) ?? null;
      });

    jest
      .spyOn(storage, 'loadVerifiedAlbumAdditionalContentZip')
      .mockImplementation(async (path, opts) => {
        const buf = store.get(path);
        if (!buf) return null;
        if (buf[0] !== 0x50) {
          throw new AlbumAdditionalContentStorageError(400, 'Stored archive failed ZIP validation');
        }
        if (opts?.expectFileSizeBytes != null && buf.length !== opts.expectFileSizeBytes) {
          throw new AlbumAdditionalContentStorageError(
            400,
            'Stored archive failed integrity check'
          );
        }
        return buf;
      });

    jest.spyOn(storage, 'copyAlbumAdditionalContentObject').mockImplementation(async (from, to) => {
      const buf = store.get(from);
      if (!buf) throw new Error('missing copy source');
      store.set(to, Buffer.from(buf));
    });

    jest
      .spyOn(storage, 'uploadAlbumAdditionalContentObject')
      .mockImplementation(async (path, buffer) => {
        store.set(path, Buffer.from(buffer));
      });

    jest
      .spyOn(storage, 'removeAlbumAdditionalContentStoragePath')
      .mockImplementation(async (path) => {
        store.delete(path);
      });

    jest.spyOn(storage, 'restoreArchiveFromBackup').mockImplementation(async (archive, backup) => {
      const buf = store.get(backup);
      if (!buf) throw new Error('missing backup');
      store.set(archive, Buffer.from(buf));
    });

    mockQuery.mockReset();
  });

  test('on DB failure after publish restores previous archive and keeps staging for retry', async () => {
    const previous = await zipBuffer('previous');
    const staging = await zipBuffer('staging-new');
    store.set(archivePath, previous);
    store.set(stagingPath, staging);
    dbMeta = { fileSizeBytes: previous.length, title: 'Old', visibility: 'public' };

    mockQuery.mockRejectedValueOnce(new Error('db unavailable'));

    await expect(
      commitAlbumAdditionalContentFromStagingUnlocked({
        userId: USER,
        albumId: ALBUM,
        stagingPath,
        title: 'Photos',
        visibility: 'public',
      })
    ).rejects.toThrow('db unavailable');

    expect(store.get(archivePath)?.equals(previous)).toBe(true);
    expect(store.has(stagingPath)).toBe(true);
  });

  test('does not overwrite pre-existing backup when resuming after backup-only crash', async () => {
    const previous = await zipBuffer('previous');
    const staging = await zipBuffer('staging-new');
    store.set(archivePath, previous);
    store.set(backupPath, Buffer.from(previous));
    store.set(stagingPath, staging);
    dbMeta = { fileSizeBytes: previous.length, title: 'Old', visibility: 'public' };

    const copySpy = jest.spyOn(storage, 'copyAlbumAdditionalContentObject');

    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          user_id: USER,
          album_id: ALBUM,
          title: 'Photos',
          storage_path: archivePath,
          file_size_bytes: staging.length,
          photo_count: 1,
          visibility: 'public',
        },
      ],
    });

    await commitAlbumAdditionalContentFromStagingUnlocked({
      userId: USER,
      albumId: ALBUM,
      stagingPath,
      title: 'Photos',
      visibility: 'public',
    });

    expect(copySpy).not.toHaveBeenCalled();
    expect(store.get(archivePath)?.equals(staging)).toBe(true);
  });

  test('rejects corrupted pre-existing backup', async () => {
    const previous = await zipBuffer('previous');
    const staging = await zipBuffer('staging-new');
    store.set(archivePath, previous);
    store.set(backupPath, Buffer.from('broken'));
    store.set(stagingPath, staging);
    dbMeta = { fileSizeBytes: previous.length, title: 'Old', visibility: 'public' };

    await expect(
      commitAlbumAdditionalContentFromStagingUnlocked({
        userId: USER,
        albumId: ALBUM,
        stagingPath,
        title: 'Photos',
        visibility: 'public',
      })
    ).rejects.toMatchObject({ message: expect.stringContaining('Backup archive is corrupted') });
  });

  test('rejects corrupted archive object in storage', async () => {
    const staging = await zipBuffer('staging-new');
    store.set(archivePath, Buffer.from('broken-archive'));
    store.set(stagingPath, staging);

    await expect(
      commitAlbumAdditionalContentFromStagingUnlocked({
        userId: USER,
        albumId: ALBUM,
        stagingPath,
        title: 'Photos',
        visibility: 'public',
      })
    ).rejects.toMatchObject({
      message: expect.stringContaining('Stored archive failed ZIP validation'),
    });
  });
});
