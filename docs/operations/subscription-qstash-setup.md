# QStash subscription renewal (phase 1 shadow)

Deferred renewal ticks for Multi Artist Platform. **Phase 1** publishes schedules in parallel with the existing minute cron; tick handler does **not** charge unless `SUBSCRIPTION_QSTASH_TICK_LIVE=true`.

## Netlify environment variables

Set in **Functions** scope (and matching deploy context):

| Variable                               | Required       | Description                                                                                      |
| -------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------ |
| `QSTASH_TOKEN`                         | For publishing | Upstash Console → QStash → token                                                                 |
| `QSTASH_CURRENT_SIGNING_KEY`           | For callbacks  | Verify incoming QStash requests (tick, reconcile, recover)                                       |
| `QSTASH_NEXT_SIGNING_KEY`              | For callbacks  | Key rotation                                                                                     |
| `SUBSCRIPTION_QSTASH_ENABLED`          | Yes (shadow)   | Master flag                                                                                      |
| `SUBSCRIPTION_QSTASH_SCHEDULE_ENABLED` | Yes (shadow)   | Actually publish/cancel messages                                                                 |
| `SUBSCRIPTION_QSTASH_TICK_LIVE`        | No             | Default **unset/false** — tick validates only, no charge                                         |
| `PUBLIC_APP_URL`                       | Recommended    | Site origin for default callback URLs; Netlify `URL` is used when `PUBLIC_APP_URL` is unset      |
| `SUBSCRIPTION_RENEWAL_TICK_URL`        | Optional       | Full tick callback URL; default `${PUBLIC_APP_URL}/api/internal/subscription-renewal-tick`       |
| `SUBSCRIPTION_RENEWAL_RECOVER_URL`     | Optional       | Full recover callback URL; default `${PUBLIC_APP_URL}/api/internal/subscription-renewal-recover` |

Do **not** enable on production until phase 2 approval.

Existing autorenew flags (`SUBSCRIPTION_AUTO_RENEW_ENABLED`, `SUBSCRIPTION_CRON_SECRET`, `SUBSCRIPTION_SCHEDULER_LIVE`) are unchanged.

## Database

Apply migration:

```bash
npm run migrate
```

File: `database/migrations/082_subscription_renewal_schedule.sql`

## Upstash setup

1. Create a QStash instance at [Upstash Console](https://console.upstash.com/qstash).
2. Copy **QSTASH_TOKEN**, **current** and **next** signing keys into Netlify env.
3. Use **pay-as-you-go** if scheduling more than **7 days** ahead (required before 30-day `SUPPORT_PERIOD_MS` at launch). Five-minute test period fits the free tier delay limit.
4. Callback URL must be publicly reachable (deploy preview or production). Local dev: use a tunnel (ngrok, etc.) or rely on schedule publish logs only.

## Verify shadow scheduling (5-minute period)

1. Enable on **dev/preview** only:
   - `SUBSCRIPTION_QSTASH_ENABLED=true`
   - `SUBSCRIPTION_QSTASH_SCHEDULE_ENABLED=true`
   - Leave `SUBSCRIPTION_QSTASH_TICK_LIVE` unset
2. Run migration against the database.
3. Complete a test subscription checkout (autorenew on, saved PM).
4. Inspect `subscriptions` row: `renewal_schedule_message_id`, `renewal_schedule_due_at` (~5 min ahead), `renewal_schedule_generation` = 1.
5. In Upstash QStash **Logs**, confirm a message is scheduled to `/api/internal/subscription-renewal-tick`.
6. When the message fires, Netlify logs should show `outcome: "shadow"` — **no** new YooKassa renewal charge from QStash.
7. With `SUBSCRIPTION_QSTASH_TICK_LIVE` unset, the tick logs `outcome: "shadow"` and does not charge.

## Addressed recovery (QStash, one subscription or payment)

`POST /api/internal/subscription-renewal-recover` handles **one** deferred recovery job per QStash message (not a batch). Netlify redirects this path to `subscription-renewal-recover`; QStash must POST the **same** URL that was used at publish time (see `SUBSCRIPTION_RENEWAL_RECOVER_URL` / `PUBLIC_APP_URL` above).

**Auth:** `Upstash-Signature` verified with `QSTASH_*_SIGNING_KEY`. Requires `SUBSCRIPTION_QSTASH_ENABLED=true`; otherwise the handler returns **503** `disabled`.

**Publishing:** The app enqueues messages via `QSTASH_TOKEN` when renewal code calls addressed recovery (e.g. after a failed renewal POST or schedule sync). There is **no** recurring Netlify cron for this endpoint — only per-failure QStash messages with deduplication ids such as `recover-payment-{subscriptionPaymentId}-attempt-{n}`.

**JSON body** (one of):

| `kind`     | Fields                                                               | Handler action                                                                    |
| ---------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `payment`  | `subscriptionPaymentId` (UUID), `recoveryAttempt` (integer **1–10**) | `reconcileOneRenewalAttempt` for that row; may chain `retry_later` up to 10 times |
| `schedule` | `subscriptionId` (UUID)                                              | `subscriptionScheduleNeedsRepairAsync` → `syncRenewalSchedule` if repair needed   |

Optional `reason` is logged only. Stale payloads (e.g. `recoveryAttempt` mismatch) return **200** `noop`.

**Does not:** run tick charges, scan all subscriptions, or replace the periodic reconcile endpoint below.

## Recovery reconcile (QStash, not Netlify cron)

`POST /api/internal/subscription-renewal-reconcile` runs the renewal **recovery cycle** (no new tick charges):

- Cleans **legacy** orphan pending renewal rows only (`subscription_id` IS NULL, no `first_post_at`, no `provider_payment_id`).
- Resumes unresolved renewal payment rows (PR-3b GET/POST YooKassa sync).
- Repairs missing or stale `renewal_schedule_*` rows (up to 50 subscriptions per call).

Register the recurring schedule only during an approved cutover:

```bash
npx tsx scripts/qstash-ensure-reconcile-schedule.ts
```

Cron: `*/15 * * * *` (96 messages/day). Netlify schedules for subscription renewal and recovery are removed from `netlify.toml`. Do not deploy that removal until `SUBSCRIPTION_QSTASH_TICK_LIVE` is turned on in the same window — otherwise nothing charges.

## Phase 2B — test site cutover

See [`subscription-qstash-test-site-cutover.md`](./subscription-qstash-test-site-cutover.md).

When `SUBSCRIPTION_QSTASH_TICK_LIVE=true`, minute cron **does not** charge or run `period_end` (reconcile-only via `isSubscriptionRenewalDelegatedToQStash()`).
