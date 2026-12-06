#!/usr/bin/env tsx
/**
 * Shadow-mode readiness check (no QStash publish, no tick invoke, no charges).
 * Run with Netlify env loaded, e.g.:
 *   netlify env:import .env.qstash-check  # optional
 *   # or export vars manually
 *   npx tsx scripts/verify-qstash-shadow-config.ts
 */

import {
  isSubscriptionQStashEnabled,
  isSubscriptionQStashScheduleEnabled,
  isSubscriptionQStashTickLive,
} from '../netlify/functions/lib/subscription-qstash-flags';
import { resolveSubscriptionRenewalTickUrl } from '../netlify/functions/lib/subscription-qstash-client';

function present(name: string): boolean {
  const v = process.env[name]?.trim();
  return Boolean(v);
}

function maskUrl(raw: string | undefined): string {
  if (!raw?.trim()) return '(unset)';
  try {
    const u = new URL(raw.trim());
    return `${u.protocol}//${u.host}`;
  } catch {
    return '(invalid)';
  }
}

async function main(): Promise<void> {
  const checks: { ok: boolean; label: string }[] = [];

  checks.push({
    label: 'QSTASH_TOKEN',
    ok: present('QSTASH_TOKEN'),
  });
  checks.push({
    label: 'QSTASH_CURRENT_SIGNING_KEY',
    ok: present('QSTASH_CURRENT_SIGNING_KEY'),
  });
  checks.push({
    label: 'QSTASH_NEXT_SIGNING_KEY',
    ok: present('QSTASH_NEXT_SIGNING_KEY'),
  });
  checks.push({
    label: 'QSTASH_URL (SDK region; optional but recommended)',
    ok: present('QSTASH_URL'),
  });
  checks.push({
    label: 'SUBSCRIPTION_QSTASH_ENABLED',
    ok: isSubscriptionQStashEnabled(),
  });
  checks.push({
    label: 'SUBSCRIPTION_QSTASH_SCHEDULE_ENABLED',
    ok: isSubscriptionQStashScheduleEnabled(),
  });
  checks.push({
    label: 'SUBSCRIPTION_QSTASH_TICK_LIVE must be off',
    ok: !isSubscriptionQStashTickLive(),
  });

  const tickUrl = resolveSubscriptionRenewalTickUrl();
  checks.push({
    label: `PUBLIC tick URL (${tickUrl ?? 'missing PUBLIC_APP_URL'})`,
    ok: Boolean(tickUrl?.includes('/api/internal/subscription-renewal-tick')),
  });

  const publicHost = maskUrl(process.env.PUBLIC_APP_URL);
  const qstashHost = maskUrl(process.env.QSTASH_URL);
  console.log(`PUBLIC_APP_URL host: ${publicHost}`);
  console.log(`QSTASH_URL host: ${qstashHost}`);
  console.log(`Resolved tick callback path: /api/internal/subscription-renewal-tick`);

  let failed = 0;
  for (const c of checks) {
    console.log(c.ok ? `✅ ${c.label}` : `❌ ${c.label}`);
    if (!c.ok) failed += 1;
  }

  if (publicHost === 'http://localhost:8080') {
    console.warn('⚠️  PUBLIC_APP_URL is localhost — QStash callbacks will fail on deployed site.');
    failed += 1;
  }

  process.exit(failed > 0 ? 1 : 0);
}

main();
