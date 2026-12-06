-- QStash schedule recovery (phase 2A): flag subscriptions that need schedule re-sync.

ALTER TABLE subscriptions
  ADD COLUMN IF NOT EXISTS renewal_schedule_needs_sync BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN subscriptions.renewal_schedule_needs_sync IS
  'True when publish/persist failed or async sync must retry; cleared on successful syncRenewalSchedule';

CREATE INDEX IF NOT EXISTS idx_subscriptions_renewal_schedule_needs_sync
  ON subscriptions (renewal_schedule_needs_sync)
  WHERE renewal_schedule_needs_sync = true;