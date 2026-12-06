#!/usr/bin/env tsx
/**
 * Pre-flight for QStash phase 2B: verify migrations 082–083 on DATABASE_URL.
 * Does not print connection strings or secrets.
 */

import { Pool } from 'pg';

const REQUIRED = [
  '082_subscription_renewal_schedule.sql',
  '083_subscription_renewal_schedule_needs_sync.sql',
] as const;

const REQUIRED_COLUMNS = [
  'renewal_schedule_message_id',
  'renewal_schedule_due_at',
  'renewal_schedule_intent',
  'renewal_schedule_generation',
  'renewal_schedule_needs_sync',
] as const;

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error('❌ DATABASE_URL is not set');
    process.exit(1);
  }

  const lower = databaseUrl.toLowerCase();
  const useSsl =
    lower.includes('supabase.com') && !lower.includes('localhost') && !lower.includes('127.0.0.1');

  const pool = new Pool({
    connectionString: databaseUrl,
    ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  });

  try {
    const { rows } = await pool.query<{ filename: string }>(
      `SELECT filename FROM schema_migrations WHERE filename = ANY($1::text[])`,
      [REQUIRED]
    );
    const applied = new Set(rows.map((r) => r.filename));
    for (const f of REQUIRED) {
      console.log(applied.has(f) ? `✅ ${f}` : `❌ MISSING ${f}`);
    }

    const colRes = await pool.query<{ column_name: string }>(
      `SELECT column_name
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'subscriptions'
         AND column_name = ANY($1::text[])`,
      [REQUIRED_COLUMNS]
    );
    const cols = new Set(colRes.rows.map((r) => r.column_name));
    for (const c of REQUIRED_COLUMNS) {
      console.log(cols.has(c) ? `✅ column ${c}` : `❌ MISSING column ${c}`);
    }

    const missingMigs = REQUIRED.filter((f) => !applied.has(f));
    const missingCols = REQUIRED_COLUMNS.filter((c) => !cols.has(c));
    if (missingMigs.length > 0 || missingCols.length > 0) {
      process.exit(1);
    }
    console.log('✅ QStash schedule schema ready');
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error('Fatal:', error instanceof Error ? error.message : String(error));
  process.exit(1);
});
