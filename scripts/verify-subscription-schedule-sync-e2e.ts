#!/usr/bin/env tsx
/**
 * Proves syncRenewalSchedule publishes a deferred tick (no renewal charge).
 * Creates a throwaway subscription row, syncs, validates, then removes row + cancels QStash msg.
 *
 *   npx tsx scripts/verify-subscription-schedule-sync-e2e.ts
 */
import { config } from 'dotenv';

config();

const USER_ID = 'af97f741-8dae-410b-94a6-3f828f9140a4';

async function main(): Promise<void> {
  process.env.SUBSCRIPTION_QSTASH_ENABLED = process.env.SUBSCRIPTION_QSTASH_ENABLED ?? 'true';
  process.env.SUBSCRIPTION_QSTASH_SCHEDULE_ENABLED =
    process.env.SUBSCRIPTION_QSTASH_SCHEDULE_ENABLED ?? 'true';

  const { Pool } = await import('pg');
  const { SUPPORT_PERIOD_MS } = await import('../netlify/functions/lib/subscription-billing.ts');
  const { syncRenewalSchedule } = await import(
    '../netlify/functions/lib/subscription-renewal-schedule.ts'
  );
  const { cancelQStashMessage } = await import(
    '../netlify/functions/lib/subscription-qstash-client.ts'
  );

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) throw new Error('DATABASE_URL unset');

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: databaseUrl.includes('supabase.com') ? { rejectUnauthorized: false } : undefined,
  });

  const due = new Date(Date.now() + SUPPORT_PERIOD_MS);
  const insert = await pool.query<{ id: string }>(
    `INSERT INTO subscriptions (
       user_id, status, plan, slots_limit, billing_origin,
       payment_method_id, payment_method_title, payment_method_epoch,
       next_charge_at, expires_at, started_at
     ) VALUES (
       $1::uuid, 'active', 'archivist', 50, 'production',
       'verify-pm-id', 'verify card', 1,
       $2, $2, CURRENT_TIMESTAMP
     )
     RETURNING id`,
    [USER_ID, due]
  );
  const subscriptionId = insert.rows[0]?.id;
  if (!subscriptionId) throw new Error('insert failed');

  try {
    const sync = await syncRenewalSchedule(subscriptionId);
    const row = await pool.query(
      `SELECT renewal_schedule_message_id, renewal_schedule_due_at,
              renewal_schedule_generation, renewal_schedule_needs_sync,
              renewal_schedule_intent, next_charge_at
       FROM subscriptions WHERE id = $1::uuid`,
      [subscriptionId]
    );
    const s = row.rows[0];
    const dueMs = new Date(s.renewal_schedule_due_at).getTime();
    const chargeMs = new Date(s.next_charge_at).getTime();

    console.log(
      JSON.stringify({
        support_period_ms: SUPPORT_PERIOD_MS,
        sync,
        schedule: {
          message_id: s.renewal_schedule_message_id,
          generation: s.renewal_schedule_generation,
          intent: s.renewal_schedule_intent,
          needs_sync: s.renewal_schedule_needs_sync,
          due_at: new Date(s.renewal_schedule_due_at).toISOString(),
          next_charge_at: new Date(s.next_charge_at).toISOString(),
          due_matches_next_charge_ms: Math.abs(dueMs - chargeMs) < 2000,
        },
      })
    );
  } finally {
    const msgRow = await pool.query<{ renewal_schedule_message_id: string | null }>(
      `SELECT renewal_schedule_message_id FROM subscriptions WHERE id = $1::uuid`,
      [subscriptionId]
    );
    const messageId = msgRow.rows[0]?.renewal_schedule_message_id?.trim();
    if (messageId) await cancelQStashMessage(messageId);
    await pool.query('DELETE FROM subscriptions WHERE id = $1::uuid', [subscriptionId]);
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
