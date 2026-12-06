# QStash subscription cutover (test site)

## Preconditions

- `SUBSCRIPTION_QSTASH_ENABLED` and `SUBSCRIPTION_QSTASH_SCHEDULE_ENABLED` on production.
- `SUBSCRIPTION_QSTASH_TICK_LIVE` **unset** until an approved switch window.
- Code deployed without Netlify renewal cron (`netlify.toml`).

## Reset test subscription data

```bash
npx tsx scripts/qstash-cancel-subscription-traffic.ts --execute
npx tsx scripts/reset-subscription-test-data.ts --execute
npx tsx scripts/qstash-cancel-subscription-traffic.ts --execute
npx tsx scripts/verify-subscription-test-reset.ts
```

## Switch window (manual)

1. Deploy QStash-only renewal build.
2. Set `SUBSCRIPTION_QSTASH_TICK_LIVE=true` in Netlify production.
3. `npx tsx scripts/qstash-ensure-reconcile-schedule.ts`
4. New Premium checkout with autorenew — expect `renewal_schedule_*` and QStash message at `next_charge_at` (+30 min test period).

## Rollback

Redeploy commit `78597af8` (minute cron) and unset `SUBSCRIPTION_QSTASH_TICK_LIVE`.
