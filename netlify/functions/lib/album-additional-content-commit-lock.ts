/**
 * Serializes additional-content commit per (user_id, album_id) across function instances.
 * Uses one pooled connection for pg_advisory_lock / pg_advisory_unlock around the whole commit.
 */

import type { PoolClient } from 'pg';

import { withClient } from './db';

const ALBUM_ADDITIONAL_CONTENT_COMMIT_LOCK_NAMESPACE = 0x4143_5f41; // "AC_A"
const LOCK_TIMEOUT = '10s';

export class AlbumAdditionalContentCommitLockBusyError extends Error {
  constructor(userId: string, albumId: string) {
    super(`album_additional_content_commit_lock_busy:${userId}:${albumId}`);
    this.name = 'AlbumAdditionalContentCommitLockBusyError';
  }
}

function lockKeys(userId: string, albumId: string): [number, number] {
  const material = `${userId.trim()}:${albumId.trim()}`;
  let hash = 0;
  for (let i = 0; i < material.length; i++) {
    hash = (hash * 31 + material.charCodeAt(i)) | 0;
  }
  return [ALBUM_ADDITIONAL_CONTENT_COMMIT_LOCK_NAMESPACE, hash];
}

function isLockTimeout(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String(error.code) : '';
  if (code === '55P03') return true;
  const message = error instanceof Error ? error.message : String(error);
  return message.toLowerCase().includes('lock timeout');
}

/**
 * Holds a session advisory lock until `fn` completes (including Storage I/O).
 */
export async function withAlbumAdditionalContentCommitLock<T>(
  userId: string,
  albumId: string,
  fn: () => Promise<T>
): Promise<T> {
  return withClient(async (client: PoolClient) => {
    const [k1, k2] = lockKeys(userId, albumId);
    await client.query(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`);
    try {
      await client.query('SELECT pg_advisory_lock($1, $2)', [k1, k2]);
    } catch (error) {
      if (isLockTimeout(error)) {
        throw new AlbumAdditionalContentCommitLockBusyError(userId, albumId);
      }
      throw error;
    }

    try {
      return await fn();
    } finally {
      try {
        await client.query('SELECT pg_advisory_unlock($1, $2)', [k1, k2]);
      } catch (unlockError) {
        console.error('[album-additional-content-commit-lock] unlock failed', unlockError);
      }
    }
  });
}
