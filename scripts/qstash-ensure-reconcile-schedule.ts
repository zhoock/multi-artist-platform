#!/usr/bin/env tsx
/**
 * Registers the QStash reconcile schedule (every 15 minutes).
 * Run only as part of an approved cutover. Does not publish a renewal charge.
 *
 *   npx tsx scripts/qstash-ensure-reconcile-schedule.ts
 */
import { config } from 'dotenv';

config();

async function main(): Promise<void> {
  const { ensureSubscriptionRenewalReconcileSchedule, resolveSubscriptionRenewalReconcileUrl } =
    await import('../netlify/functions/lib/subscription-qstash-client');

  const destination = resolveSubscriptionRenewalReconcileUrl();
  if (!destination) {
    console.error('Missing PUBLIC_APP_URL or SUBSCRIPTION_RENEWAL_RECONCILE_URL');
    process.exit(1);
  }

  const result = await ensureSubscriptionRenewalReconcileSchedule();
  if (!result) {
    console.error('QSTASH_TOKEN is not set');
    process.exit(1);
  }

  console.log(
    JSON.stringify({
      destination,
      scheduleId: result.scheduleId,
      created: result.created,
      cron: '*/15 * * * *',
    })
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
