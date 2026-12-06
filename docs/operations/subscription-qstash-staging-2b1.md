# Phase 2B-1 — QStash LIVE on staging/preview only

Controlled validation before any production cron reduction. **Do not** set `SUBSCRIPTION_QSTASH_TICK_LIVE` on production.

## Preconditions (§1)

### Migrations 082 + 083

```bash
# Use staging/preview DATABASE_URL only — never production-only apply without plan
export DATABASE_URL="…staging…"
npm run migrate
npx tsx scripts/verify-qstash-schedule-migrations.ts
```

### Isolation gate (mandatory)

| Check    | Requirement                                                                                                                                                                                                                                                          |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database | **Deploy-preview / staging must use a different `DATABASE_URL` than production.** If both contexts point at the same Supabase project, **do not run LIVE renewal payment tests** — production minute cron (`SUBSCRIPTION_SCHEDULER_LIVE=true`) shares the same rows. |
| YooKassa | Test artist must use **test shop** credentials in `user_payment_settings` (tenant creds), not live platform money paths you cannot control.                                                                                                                          |

Current Netlify project `multi-artist-platform`: production and deploy-preview **currently share one pooler host** (`postgres.jhpvetvfnsklpwswadle…`). Fix by setting a **separate** `DATABASE_URL` on deploy-preview (or branch-deploy) before 2B-1 LIVE scenarios.

### QStash env (deploy-preview / branch-deploy only)

| Variable                               | Value                                                                                                             |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `QSTASH_TOKEN`                         | Upstash token                                                                                                     |
| `QSTASH_CURRENT_SIGNING_KEY`           | Current signing key                                                                                               |
| `QSTASH_NEXT_SIGNING_KEY`              | Next signing key                                                                                                  |
| `SUBSCRIPTION_QSTASH_ENABLED`          | `true`                                                                                                            |
| `SUBSCRIPTION_QSTASH_SCHEDULE_ENABLED` | `true`                                                                                                            |
| `SUBSCRIPTION_QSTASH_TICK_LIVE`        | `true`                                                                                                            |
| `PUBLIC_APP_URL`                       | **This deploy’s** origin (preview URL)                                                                            |
| `SUBSCRIPTION_RENEWAL_TICK_URL`        | Optional; default `${PUBLIC_APP_URL}/api/internal/subscription-renewal-tick` — must match the deploy QStash calls |

### Cron vs QStash on preview (single charge source)

Scheduled minute cron runs on the **published production** site with **production** env. Preview env does **not** stop production cron from charging subscriptions in a **shared** database.

**Without a separate staging DB**, you cannot satisfy “one active charge source per test subscription” without either:

1. **Recommended:** isolated staging `DATABASE_URL` on deploy-preview, **or**
2. **Code + approval:** e.g. exclude explicit subscription IDs from production cron charges (touches production env or behavior — needs explicit sign-off).

On an isolated staging DB, disable cron-side charges on the preview site:

| Variable                         | Staging value     | Effect                                                                                      |
| -------------------------------- | ----------------- | ------------------------------------------------------------------------------------------- |
| `SUBSCRIPTION_SCHEDULER_DRY_RUN` | `true`            | Minute cron still fires (`*/1`), **no** charges, **no** period-end mutations — preview only |
| `SUBSCRIPTION_SCHEDULER_LIVE`    | may remain `true` | Dry-run wins over live                                                                      |

`nudgeRenewalChargeIfDueForUser` (GET my-archive) also respects `resolveSchedulerRunMode()` — dry-run / blocked ⇒ no nudge charge.

**Production (unchanged):** keep `SUBSCRIPTION_SCHEDULER_LIVE=true`, **no** `SUBSCRIPTION_QSTASH_TICK_LIVE`, minute cron unchanged.

### Recovery (staging only)

```text
SUBSCRIPTION_RENEWAL_RECOVERY_ENABLED=true
```

Optional: trigger once manually (authorized):

```bash
curl -sS -X POST "https://<preview-origin>/.netlify/functions/scheduled-subscription-renewal-recovery" \
  -H "Authorization: Bearer $SUBSCRIPTION_CRON_SECRET"
```

Handler no-ops when flag is off. Recovery does **not** mass-charge; it runs orphan pending + unresolved payment reconcile + `reconcileSubscriptionRenewalSchedules()`.

## Test matrix (§3)

For each scenario record: `status`, `next_charge_at`, `renewal_schedule_*`, `subscription_payments`, QStash log, Netlify `subscription` observability logs.

SQL snapshot:

```sql
SELECT id, user_id, status, next_charge_at, expires_at,
       renewal_schedule_message_id, renewal_schedule_due_at,
       renewal_schedule_intent, renewal_schedule_generation,
       renewal_schedule_needs_sync
FROM subscriptions
WHERE id = '<test-subscription-uuid>';
```

## After 2B-1

Leave production cron and env unchanged. Remove or disable `SUBSCRIPTION_QSTASH_TICK_LIVE` on preview if not actively testing. Wait for explicit approval before phase 2B-2 (cron reduction).
