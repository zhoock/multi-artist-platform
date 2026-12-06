#!/usr/bin/env tsx
/**
 * Local checks after deploy (no secrets printed).
 * - DB schedule columns
 * - Tick URL responds to POST without QStash sig (expect 401/unauthorized path)
 */
import { Pool } from 'pg';

const databaseUrl = process.env.DATABASE_URL?.trim();
const tickBase = process.env.PUBLIC_APP_URL?.replace(/\/$/, '') ?? 'https://smolyanoechuchelko.ru';

async function main(): Promise<void> {
  if (databaseUrl) {
    const pool = new Pool({
      connectionString: databaseUrl,
      ssl: databaseUrl.includes('supabase.com') ? { rejectUnauthorized: false } : undefined,
    });
    try {
      const { rows } = await pool.query<{ n: string }>(
        `SELECT COUNT(*)::text AS n FROM subscriptions
         WHERE renewal_schedule_message_id IS NOT NULL`
      );
      console.log(`subscriptions_with_qstash_schedule=${rows[0]?.n ?? '0'}`);
    } finally {
      await pool.end();
    }
  } else {
    console.log('DATABASE_URL unset — skip DB counts');
  }

  const tickUrl = `${tickBase}/api/internal/subscription-renewal-tick`;
  const res = await fetch(tickUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  console.log(`tick_post_status=${res.status} url=${tickBase}/api/internal/...`);
  const body = await res.text();
  if (body.length < 200) console.log(`tick_body=${body}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
