/**
 * Per-subscription advisory lock for renewal schedule sync (phase 2A / R4).
 * Uses one pooled connection for lock + unlock so QStash HTTP does not run inside a DB transaction.
 */

import type { PoolClient } from 'pg';

import { withClient } from './db';

const SUBSCRIPTION_SCHEDULE_LOCK_NAMESPACE = 0x5355_2443; // "SU$C"

function lockKeys(subscriptionId: string): [number, number] {
  let hash = 0;
  for (let i = 0; i < subscriptionId.length; i++) {
    hash = (hash * 31 + subscriptionId.charCodeAt(i)) | 0;
  }
  return [SUBSCRIPTION_SCHEDULE_LOCK_NAMESPACE, hash];
}

async function acquireSubscriptionScheduleLock(
  client: PoolClient,
  subscriptionId: string
): Promise<void> {
  const [k1, k2] = lockKeys(subscriptionId);
  await client.query('SELECT pg_advisory_lock($1, $2)', [k1, k2]);
}

async function releaseSubscriptionScheduleLock(
  client: PoolClient,
  subscriptionId: string
): Promise<void> {
  const [k1, k2] = lockKeys(subscriptionId);
  await client.query('SELECT pg_advisory_unlock($1, $2)', [k1, k2]);
}

/**
 * Serializes syncRenewalSchedule for a single subscription id across concurrent invocations.
 */
export async function withSubscriptionScheduleLock<T>(
  subscriptionId: string,
  fn: () => Promise<T>
): Promise<T> {
  return withClient(async (client) => {
    await acquireSubscriptionScheduleLock(client, subscriptionId);
    try {
      return await fn();
    } finally {
      await releaseSubscriptionScheduleLock(client, subscriptionId);
    }
  });
}
