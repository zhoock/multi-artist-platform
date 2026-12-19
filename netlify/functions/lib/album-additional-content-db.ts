import { query } from './db';
import {
  type AlbumAdditionalContentMeta,
  normalizeAlbumAdditionalContentVisibility,
} from '../../../src/shared/lib/albums/albumAdditionalContent';

export type AlbumAdditionalContentRow = {
  user_id: string;
  album_id: string;
  title: string;
  storage_path: string;
  file_size_bytes: string | number | null;
  photo_count: number | null;
  visibility: string;
};

export function mapAdditionalContentRow(
  row: AlbumAdditionalContentRow,
  options?: { includeStoragePath?: boolean }
): AlbumAdditionalContentMeta & { albumId: string } {
  const fileSizeRaw = row.file_size_bytes;
  const fileSizeBytes =
    fileSizeRaw == null ? null : Number.isFinite(Number(fileSizeRaw)) ? Number(fileSizeRaw) : null;

  return {
    albumId: row.album_id,
    title: row.title,
    fileSizeBytes,
    photoCount: row.photo_count,
    visibility: normalizeAlbumAdditionalContentVisibility(row.visibility),
    ...(options?.includeStoragePath ? { storagePath: row.storage_path } : {}),
  };
}

export async function fetchAdditionalContentForUser(
  userId: string
): Promise<Map<string, AlbumAdditionalContentMeta & { storagePath: string }>> {
  const result = await query<AlbumAdditionalContentRow>(
    `SELECT user_id, album_id, title, storage_path, file_size_bytes, photo_count, visibility
     FROM album_additional_content
     WHERE user_id = $1`,
    [userId]
  );

  const map = new Map<string, AlbumAdditionalContentMeta & { storagePath: string }>();
  for (const row of result.rows) {
    map.set(row.album_id, {
      ...mapAdditionalContentRow(row, { includeStoragePath: true }),
      storagePath: row.storage_path,
    });
  }
  return map;
}

export async function fetchAdditionalContentForAlbum(
  userId: string,
  albumId: string
): Promise<(AlbumAdditionalContentMeta & { storagePath: string }) | null> {
  const result = await query<AlbumAdditionalContentRow>(
    `SELECT user_id, album_id, title, storage_path, file_size_bytes, photo_count, visibility
     FROM album_additional_content
     WHERE user_id = $1 AND album_id = $2
     LIMIT 1`,
    [userId, albumId]
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    ...mapAdditionalContentRow(row, { includeStoragePath: true }),
    storagePath: row.storage_path,
  };
}

export async function assertAlbumOwnedByUser(userId: string, albumId: string): Promise<void> {
  const check = await query<{ id: string }>(
    `SELECT id FROM albums WHERE user_id = $1 AND album_id = $2 LIMIT 1`,
    [userId, albumId]
  );
  if (check.rows.length === 0) {
    const err = new Error('Album not found');
    (err as Error & { statusCode: number }).statusCode = 404;
    throw err;
  }
}
