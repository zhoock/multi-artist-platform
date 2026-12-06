/**
 * Per-subscription advisory lock for renewal schedule sync.
 *
 * Session-level pg_advisory_lock is unsafe on the Supabase transaction pooler (port 6543):
 * the lock and the unlock can land on different backends, and a waiter sits until
 * statement_timeout. pg_advisory_xact_lock is released when the short transaction commits,
 * and QStash HTTP runs outside that transaction.
 */

import type { PoolClient } from 'pg';

import { withTransaction } from './db';

const SUBSCRIPTION_SCHEDULE_LOCK_NAMESPACE = 0x5355_2443; // "SU$C"
const LOCK_TIMEOUT = '3s';

export class ScheduleLockBusyError extends Error {
  constructor(subscriptionId: string) {
    super(`subscription_schedule_lock_busy:${subscriptionId}`);
    this.name = 'ScheduleLockBusyError';
  }
}

function lockKeys(subscriptionId: string): [number, number] {
  let hash = 0;
  for (let i = 0; i < subscriptionId.length; i++) {
    hash = (hash * 31 + subscriptionId.charCodeAt(i)) | 0;
  }
  return [SUBSCRIPTION_SCHEDULE_LOCK_NAMESPACE, hash];
}

function isLockTimeout(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String(error.code) : '';
  if (code === '55P03') return true;
  const message = error instanceof Error ? error.message : String(error);
  return message.toLowerCase().includes('lock timeout');
}

/**
 * Serializes schedule DB writes for one subscription. The callback must not perform HTTP.
 */
export async function withSubscriptionScheduleLock<T>(
  subscriptionId: string,
  fn: (db: PoolClient) => Promise<T>
): Promise<T> {
  try {
    return await withTransaction(async (client) => {
      await client.query(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`);
      const [k1, k2] = lockKeys(subscriptionId);
      await client.query('SELECT pg_advisory_xact_lock($1, $2)', [k1, k2]);
      return fn(client);
    });
  } catch (error) {
    if (isLockTimeout(error)) {
      throw new ScheduleLockBusyError(subscriptionId);
    }
    throw error;
  }
}
