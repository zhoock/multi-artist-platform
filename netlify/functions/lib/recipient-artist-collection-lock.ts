/**
 * Serializes mutations that grant a user an artist card via user_archive OR collection_card_gifts.
 * Both add-to-archive and send-collection-gift must take this lock for the same (user_id, artist_user_id).
 */

import type { PoolClient } from 'pg';

export const RECIPIENT_ARTIST_COLLECTION_LOCK_NAMESPACE = 0x5241_5f43; // "RA_C"
const LOCK_TIMEOUT = '5s';

export class RecipientArtistCollectionLockBusyError extends Error {
  readonly code = 'COLLECTION_CARD_OPERATION_BUSY';
  readonly statusCode = 503;

  constructor(message = 'This operation is temporarily busy. Please try again in a moment.') {
    super(message);
    this.name = 'RecipientArtistCollectionLockBusyError';
  }
}

export function recipientArtistCollectionLockKeys(
  userId: string,
  artistUserId: string
): [number, number] {
  return lockKeys(userId, artistUserId);
}

function isLockTimeout(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String(error.code) : '';
  if (code === '55P03') return true;
  const message = error instanceof Error ? error.message : String(error);
  return message.toLowerCase().includes('lock timeout');
}

function lockKeys(userId: string, artistUserId: string): [number, number] {
  const material = `${userId.trim()}:${artistUserId.trim()}`;
  let hash = 0;
  for (let i = 0; i < material.length; i++) {
    hash = (hash * 31 + material.charCodeAt(i)) | 0;
  }
  return [RECIPIENT_ARTIST_COLLECTION_LOCK_NAMESPACE, hash];
}

export type RecipientArtistLockPair = {
  userId: string;
  artistUserId: string;
};

/** Call inside an open transaction (released on COMMIT/ROLLBACK). */
export async function acquireRecipientArtistCollectionXactLock(
  client: PoolClient,
  userId: string,
  artistUserId: string
): Promise<void> {
  try {
    await client.query(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`);
    const [k1, k2] = lockKeys(userId, artistUserId);
    await client.query('SELECT pg_advisory_xact_lock($1, $2)', [k1, k2]);
  } catch (error) {
    if (isLockTimeout(error)) {
      throw new RecipientArtistCollectionLockBusyError();
    }
    throw error;
  }
}

/** Acquire several collection locks in a stable order to avoid deadlocks. */
export async function acquireRecipientArtistCollectionXactLocks(
  client: PoolClient,
  pairs: RecipientArtistLockPair[]
): Promise<void> {
  const unique = new Map<string, RecipientArtistLockPair>();
  for (const pair of pairs) {
    const userId = pair.userId.trim();
    const artistUserId = pair.artistUserId.trim();
    if (!userId || !artistUserId) continue;
    unique.set(`${userId}:${artistUserId}`, { userId, artistUserId });
  }
  const ordered = [...unique.values()].sort((left, right) => {
    const byUser = left.userId.localeCompare(right.userId);
    return byUser !== 0 ? byUser : left.artistUserId.localeCompare(right.artistUserId);
  });
  for (const pair of ordered) {
    await acquireRecipientArtistCollectionXactLock(client, pair.userId, pair.artistUserId);
  }
}
