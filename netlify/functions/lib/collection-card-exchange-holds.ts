/**
 * Pending collection-card exchanges reserve the participating archive cards.
 * Gift, remove, and new offers must honour the same hold.
 */

import type { QueryResult } from 'pg';

import { isMissingRelationError } from './db';

type Queryable = {
  query: <T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params?: unknown[]
  ) => Promise<QueryResult<T>>;
};

export async function expirePendingCollectionCardExchanges(client: Queryable): Promise<void> {
  try {
    await client.query(
      `UPDATE collection_card_exchanges
       SET status = 'expired', responded_at = COALESCE(responded_at, NOW())
       WHERE status = 'pending' AND expires_at <= NOW()`
    );
  } catch (error) {
    if (isMissingRelationError(error)) return;
    throw error;
  }
}

/** True when the owner already offered this archive card in a live pending exchange. */
export async function isArchiveCardOfferedInPendingExchange(
  client: Queryable,
  ownerUserId: string,
  artistUserId: string
): Promise<boolean> {
  try {
    const r = await client.query<{ id: string }>(
      `SELECT id
       FROM collection_card_exchanges
       WHERE status = 'pending'
         AND expires_at > NOW()
         AND sender_user_id = $1::uuid
         AND offered_artist_user_id = $2::uuid
       LIMIT 1`,
      [ownerUserId, artistUserId]
    );
    return Boolean(r.rows[0]);
  } catch (error) {
    if (isMissingRelationError(error)) return false;
    throw error;
  }
}

/** True when this archive card is offered or requested in a live pending exchange. */
export async function isArchiveCardHeldByPendingExchange(
  client: Queryable,
  ownerUserId: string,
  artistUserId: string
): Promise<boolean> {
  try {
    const r = await client.query<{ id: string }>(
      `SELECT id
       FROM collection_card_exchanges
       WHERE status = 'pending'
         AND expires_at > NOW()
         AND (
           (sender_user_id = $1::uuid AND offered_artist_user_id = $2::uuid)
           OR (recipient_user_id = $1::uuid AND requested_artist_user_id = $2::uuid)
         )
       LIMIT 1`,
      [ownerUserId, artistUserId]
    );
    return Boolean(r.rows[0]);
  } catch (error) {
    if (isMissingRelationError(error)) return false;
    throw error;
  }
}
