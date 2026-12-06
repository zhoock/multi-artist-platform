#!/usr/bin/env tsx
/**
 * Post-wipe checks: empty subscription tables, QStash traffic cleared.
 */
import { config } from 'dotenv';
import { Pool } from 'pg';

config();

const TICK_PATH = '/api/internal/subscription-renewal-tick';
const RECONCILE_PATH = '/api/internal/subscription-renewal-reconcile';

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const token = process.env.QSTASH_TOKEN?.trim();
  const base = (process.env.QSTASH_URL?.trim() || 'https://qstash-eu-central-1.upstash.io').replace(
    /\/$/,
    ''
  );
  const tickUrl = `${(process.env.PUBLIC_APP_URL ?? 'https://smolyanoechuchelko.ru').replace(/\/$/, '')}${TICK_PATH}`;

  if (!databaseUrl) throw new Error('DATABASE_URL unset');
  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: databaseUrl.includes('supabase.com') ? { rejectUnauthorized: false } : undefined,
  });
  const counts = await pool.query(`
    SELECT
      (SELECT COUNT(*)::int FROM subscriptions) AS subscriptions,
      (SELECT COUNT(*)::int FROM subscription_payments) AS subscription_payments,
      (SELECT COUNT(*)::int FROM user_archive WHERE locked_until IS NOT NULL) AS archive_locked_rows,
      (SELECT COUNT(*)::int FROM payments) AS album_payments,
      (SELECT COUNT(*)::int FROM user_payment_settings) AS artist_payment_settings
  `);
  await pool.end();

  let schedules = 0;
  let pendingMessages = 0;
  if (token) {
    const schRes = await fetch(`${base}/v2/schedules`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const schBody = await schRes.json();
    const list = Array.isArray(schBody) ? schBody : (schBody.schedules ?? []);
    schedules = list.filter((s: { destination?: string }) => {
      const d = s.destination ?? '';
      return d.includes(TICK_PATH) || d.includes(RECONCILE_PATH);
    }).length;

    const logsRes = await fetch(`${base}/v2/logs`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const logsBody = (await logsRes.json()) as {
      events?: { messageId?: string; state?: string; url?: string }[];
    };
    const terminal = new Set(['DELIVERED', 'CANCELLED']);
    const pending = new Set<string>();
    for (const e of logsBody.events ?? []) {
      const url = e.url ?? '';
      if (!url.includes(TICK_PATH) && !url.includes(RECONCILE_PATH)) continue;
      if (e.messageId && !terminal.has((e.state ?? '').toUpperCase())) pending.add(e.messageId);
    }
    pendingMessages = pending.size;
  }

  const tickRes = await fetch(tickUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      subscriptionId: 'fccb9750-2eb1-4bec-a9b9-15b28b67009c',
      scheduleGeneration: 99,
      intent: 'charge',
      dueAt: new Date().toISOString(),
    }),
  });
  const tickBody = await tickRes.text();

  const { SUPPORT_PERIOD_MS } = await import('../netlify/functions/lib/subscription-billing.ts');

  console.log(
    JSON.stringify(
      {
        db: counts.rows[0],
        qstash_subscription_schedules: schedules,
        qstash_non_terminal_log_messages: pendingMessages,
        stale_subscription_tick_without_signature: {
          status: tickRes.status,
          body: tickBody.slice(0, 200),
        },
        support_period_ms: SUPPORT_PERIOD_MS,
        support_period_minutes: SUPPORT_PERIOD_MS / 60_000,
      },
      null,
      2
    )
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
