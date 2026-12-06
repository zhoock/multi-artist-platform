#!/usr/bin/env tsx
/**
 * Wipes platform Premium subscription test data (subscriptions + subscription_payments).
 * Does not touch users, album orders/payments, or user_payment_settings.
 *
 *   npx tsx scripts/reset-subscription-test-data.ts --dry-run
 *   npx tsx scripts/reset-subscription-test-data.ts --execute
 */
import { config } from 'dotenv';
import { Pool } from 'pg';

config();

const AFFECTED_USER_IDS = [
  'af97f741-8dae-410b-94a6-3f828f9140a4',
  '8e998d76-1131-42ec-b26e-ef18603d8cec',
];

async function main(): Promise<void> {
  const execute = process.argv.includes('--execute');
  const dryRun = !execute || process.argv.includes('--dry-run');
  if (!process.argv.includes('--execute')) {
    console.log('Dry run only. Pass --execute to apply.');
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error('DATABASE_URL is not set');
    process.exit(1);
  }

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: databaseUrl.includes('supabase.com') ? { rejectUnauthorized: false } : undefined,
  });

  const client = await pool.connect();
  try {
    const before = await client.query(
      `
      SELECT
        (SELECT COUNT(*)::int FROM subscriptions) AS subscriptions,
        (SELECT COUNT(*)::int FROM subscription_payments) AS subscription_payments,
        (SELECT COUNT(*)::int FROM user_archive WHERE locked_until IS NOT NULL
           AND user_id = ANY($1::uuid[])) AS locked_archive_rows
    `,
      [AFFECTED_USER_IDS]
    );

    console.log('before', before.rows[0]);

    const scheduleIds = await client.query<{ renewal_schedule_message_id: string | null }>(
      `SELECT renewal_schedule_message_id FROM subscriptions
       WHERE renewal_schedule_message_id IS NOT NULL AND TRIM(renewal_schedule_message_id) <> ''`
    );
    const messageIds = scheduleIds.rows
      .map((r) => r.renewal_schedule_message_id?.trim())
      .filter((id): id is string => Boolean(id));
    console.log('subscription_schedule_message_ids', messageIds);

    if (dryRun) {
      console.log(
        'Would DELETE all subscription_payments, all subscriptions, clear locked_until for affected users.'
      );
      return;
    }

    await client.query('BEGIN');
    await client.query('DELETE FROM subscription_payments');
    const deletedSubs = await client.query('DELETE FROM subscriptions RETURNING id');
    const clearedLocks = await client.query(
      `UPDATE user_archive
       SET locked_until = NULL, updated_at = CURRENT_TIMESTAMP
       WHERE user_id = ANY($1::uuid[])
         AND locked_until IS NOT NULL
       RETURNING id`,
      [AFFECTED_USER_IDS]
    );
    await client.query('COMMIT');

    const after = await client.query(`
      SELECT
        (SELECT COUNT(*)::int FROM subscriptions) AS subscriptions,
        (SELECT COUNT(*)::int FROM subscription_payments) AS subscription_payments
    `);

    console.log(
      JSON.stringify({
        deleted_subscriptions: deletedSubs.rowCount,
        deleted_subscription_ids: deletedSubs.rows.map((r) => r.id),
        cleared_locked_until_archive_rows: clearedLocks.rowCount,
        after: after.rows[0],
        message_ids_for_qstash_cancel: messageIds,
      })
    );
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
