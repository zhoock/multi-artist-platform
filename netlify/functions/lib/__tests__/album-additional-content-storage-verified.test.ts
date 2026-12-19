import { describe, expect, jest, test } from '@jest/globals';
import JSZip from 'jszip';

import {
  AlbumAdditionalContentStorageError,
  loadVerifiedAlbumAdditionalContentZip,
} from '../album-additional-content-storage';

jest.mock('../supabase', () => ({
  STORAGE_BUCKET_NAME: 'user-media',
  createSupabaseAdminClient: jest.fn(() => ({
    storage: {
      from: () => ({
        download: async (path: string) => {
          const buf = store.get(path);
          if (!buf) return { data: null, error: { message: 'not found' } };
          return { data: { arrayBuffer: async () => buf }, error: null };
        },
      }),
    },
  })),
}));

const store = new Map<string, Buffer>();

async function zipBuffer(label: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('a.jpg', label);
  return Buffer.from(await zip.generateAsync({ type: 'uint8array' }));
}

describe('loadVerifiedAlbumAdditionalContentZip', () => {
  test('rejects corrupted backup bytes', async () => {
    store.set('users/u/albums/a/additional-content/archive.previous.zip', Buffer.from('not-a-zip'));
    await expect(
      loadVerifiedAlbumAdditionalContentZip(
        'users/u/albums/a/additional-content/archive.previous.zip'
      )
    ).rejects.toBeInstanceOf(AlbumAdditionalContentStorageError);
  });

  test('rejects archive when audited size does not match DB expectation', async () => {
    const buf = await zipBuffer('x');
    store.set('users/u/albums/a/additional-content/archive.zip', buf);
    await expect(
      loadVerifiedAlbumAdditionalContentZip('users/u/albums/a/additional-content/archive.zip', {
        expectFileSizeBytes: buf.length + 10,
      })
    ).rejects.toMatchObject({ message: expect.stringContaining('integrity') });
  });

  test('accepts valid zip within limits', async () => {
    const buf = await zipBuffer('ok');
    store.set('users/u/albums/a/additional-content/archive.zip', buf);
    const loaded = await loadVerifiedAlbumAdditionalContentZip(
      'users/u/albums/a/additional-content/archive.zip'
    );
    expect(loaded?.equals(buf)).toBe(true);
  });
});
