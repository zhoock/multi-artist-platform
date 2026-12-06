# QStash subscription renewal (phase 1 shadow)

Deferred renewal ticks for Multi Artist Platform. **Phase 1** publishes schedules in parallel with the existing minute cron; tick handler does **not** charge unless `SUBSCRIPTION_QSTASH_TICK_LIVE=true`.

## Netlify environment variables

Set in **Functions** scope (and matching deploy context):

| Variable                               | Required          | Description                                                                           |
| -------------------------------------- | ----------------- | ------------------------------------------------------------------------------------- |
| `QSTASH_TOKEN`                         | For publishing    | Upstash Console → QStash → token                                                      |
| `QSTASH_CURRENT_SIGNING_KEY`           | For tick endpoint | Verify incoming QStash requests                                                       |
| `QSTASH_NEXT_SIGNING_KEY`              | For tick endpoint | Key rotation                                                                          |
| `SUBSCRIPTION_QSTASH_ENABLED`          | Yes (shadow)      | Master flag                                                                           |
| `SUBSCRIPTION_QSTASH_SCHEDULE_ENABLED` | Yes (shadow)      | Actually publish/cancel messages                                                      |
| `SUBSCRIPTION_QSTASH_TICK_LIVE`        | No                | Default **unset/false** — tick validates only, no charge                              |
| `SUBSCRIPTION_RENEWAL_TICK_URL`        | Optional          | Full callback URL; default `${PUBLIC_APP_URL}/api/internal/subscription-renewal-tick` |
| `PUBLIC_APP_URL`                       | Recommended       | Site origin for default tick URL                                                      |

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

## Schedule repair (QStash, not Netlify cron)

`POST /api/internal/subscription-renewal-reconcile` repairs missing or stale `renewal_schedule_*` rows. It does not charge.

Register it only during an approved cutover:

```bash
npx tsx scripts/qstash-ensure-reconcile-schedule.ts
```

Cron: `*/15 * * * *` (96 messages/day). Netlify schedules for subscription renewal and recovery are removed from `netlify.toml`. Do not deploy that removal until `SUBSCRIPTION_QSTASH_TICK_LIVE` is turned on in the same window — otherwise nothing charges.

## Phase 2B — test site cutover

See [`subscription-qstash-test-site-cutover.md`](./subscription-qstash-test-site-cutover.md).

When `SUBSCRIPTION_QSTASH_TICK_LIVE=true`, minute cron **does not** charge or run `period_end` (reconcile-only via `isSubscriptionRenewalDelegatedToQStash()`).
