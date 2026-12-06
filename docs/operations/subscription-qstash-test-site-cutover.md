# Test site cutover: minute cron → QStash

Single Netlify project **multi-artist-platform** (`https://smolyanoechuchelko.ru`), single Supabase (`postgres.jhpvetvfnsklpwswadle` pooler). No separate staging site.

## Audit facts (verify after any dashboard change)

| Item                                    | Expected for QStash cutover                                      |
| --------------------------------------- | ---------------------------------------------------------------- |
| `DATABASE_URL`                          | Scope **All** — one DB for all deploy contexts                   |
| `SUBSCRIPTION_SCHEDULER_LIVE`           | `true` (cron stays authorized)                                   |
| `SUBSCRIPTION_SCHEDULER_DRY_RUN`        | **unset** (or `false`)                                           |
| `SUBSCRIPTION_QSTASH_ENABLED`           | `true`                                                           |
| `SUBSCRIPTION_QSTASH_SCHEDULE_ENABLED`  | `true`                                                           |
| `SUBSCRIPTION_QSTASH_TICK_LIVE`         | `true` **only after** checklist §4                               |
| `SUBSCRIPTION_RENEWAL_RECOVERY_ENABLED` | `true`                                                           |
| `PUBLIC_APP_URL`                        | `https://smolyanoechuchelko.ru` (not localhost)                  |
| `QSTASH_*`                              | token + both signing keys set                                    |
| Migrations 082 + 083                    | applied (`npx tsx scripts/verify-qstash-schedule-migrations.ts`) |

**Double-charge guard (code):** when `SUBSCRIPTION_QSTASH_TICK_LIVE=true`, `runRenewalCycle` and archive nudge **do not** charge or `period_end`; they only run orphan + unresolved payment reconcile. Renewal mutations come from QStash ticks.

**Cron schedule:** keep `*/1` until manual sign-off; delegation makes it reconcile-only while QStash is live. Optional later: reduce frequency (§5).

## §1 Apply migrations

**Status:** `082_subscription_renewal_schedule.sql` and `083_subscription_renewal_schedule_needs_sync.sql` applied on the site database (`verify-qstash-schedule-migrations.ts` ✅).

Re-run if needed:

```bash
export DATABASE_URL="…"
npm run migrate
npx tsx scripts/verify-qstash-schedule-migrations.ts
```

Additive only — does not change `SUPPORT_PERIOD_MS`.

## §2 Netlify env

**Already set (production / deploy):** `PUBLIC_APP_URL`, `SUBSCRIPTION_QSTASH_ENABLED`, `SUBSCRIPTION_QSTASH_SCHEDULE_ENABLED`, `SUBSCRIPTION_RENEWAL_RECOVERY_ENABLED` (see `scripts/qstash-enable-shadow-env.sh`).

**You must set (Upstash → Netlify production):**

1. `QSTASH_TOKEN`
2. `QSTASH_CURRENT_SIGNING_KEY`
3. `QSTASH_NEXT_SIGNING_KEY`

Then **deploy** the branch that contains QStash functions (`subscription-renewal-tick.ts`, schedule libs, `netlify.toml` redirect).

**Do not set** `SUBSCRIPTION_QSTASH_TICK_LIVE` until §4 shadow passes.

Optional: `SUBSCRIPTION_RENEWAL_TICK_URL` if callback URL differs from default.

## §3 Readiness (before TICK_LIVE)

- Shadow: checkout test sub → row has `renewal_schedule_message_id`, `generation`, due ~5 min ahead.
- QStash console: message targets `https://smolyanoechuchelko.ru/api/internal/subscription-renewal-tick`.
- First tick with TICK_LIVE **off**: Netlify log `outcome: shadow`.

## §4 Controlled LIVE test (test subscription only)

**Payment:** site has `DEV_PAYMENT_MODE=true` → renewals are synthetic unless you turn it off and use YooKassa test shop (`YOOKASSA_SHOP_ID` prefix documented in audit). Do not enable real YooKassa live shop.

1. Set `SUBSCRIPTION_QSTASH_TICK_LIVE=true` → redeploy.
2. Create autorenew test sub; wait for `next_charge_at`.
3. Confirm **one** renewal row; cron logs show reconcile without `chargesAttempted`.
4. Confirm next QStash message scheduled.
5. Scenarios: redelivery, autorenew off, publish fail + recovery, stale generation.

SQL snapshot:

```sql
SELECT status, next_charge_at, expires_at,
       renewal_schedule_message_id, renewal_schedule_due_at,
       renewal_schedule_generation, renewal_schedule_needs_sync
FROM subscriptions WHERE user_id = '<test-user-uuid>';
```

## §5 After successful §4 — optional cron schedule diff

`netlify.toml` **proposal** (do not merge until §4 green):

```diff
 [functions."scheduled-subscription-renewals"]
-  schedule = "*/1 * * * *"
+  schedule = "*/5 * * * *"
```

With `isSubscriptionRenewalDelegatedToQStash()`, even `*/1` does not charge; slower schedule only reduces reconcile frequency (orphan/unresolved). Recovery remains `0 */6 * * *`.

## Rollback

1. Unset `SUBSCRIPTION_QSTASH_TICK_LIVE` → redeploy (cron resumes period_end + charges).
2. Optionally unset QStash schedule flags (messages stop publishing).
