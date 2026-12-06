-- QStash renewal scheduling (phase 1): metadata for deferred subscription ticks.
-- Behavior unchanged when SUBSCRIPTION_QSTASH_* flags are off.

ALTER TABLE subscriptions
  ADD COLUMN IF NOT EXISTS renewal_schedule_message_id TEXT,
  ADD COLUMN IF NOT EXISTS renewal_schedule_due_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS renewal_schedule_intent TEXT,
  ADD COLUMN IF NOT EXISTS renewal_schedule_generation INTEGER NOT NULL DEFAULT 0;

ALTER TABLE subscriptions
  DROP CONSTRAINT IF EXISTS subscriptions_renewal_schedule_intent_check;

ALTER TABLE subscriptions
  ADD CONSTRAINT subscriptions_renewal_schedule_intent_check
  CHECK (
    renewal_schedule_intent IS NULL
    OR renewal_schedule_intent IN ('charge', 'period_end')
  );

COMMENT ON COLUMN subscriptions.renewal_schedule_message_id IS
  'Upstash QStash message id for the pending renewal tick (cancel on reschedule)';
COMMENT ON COLUMN subscriptions.renewal_schedule_due_at IS
  'When the QStash message should fire (charge or period_end)';
COMMENT ON COLUMN subscriptions.renewal_schedule_intent IS
  'charge | period_end — handled by subscription-renewal-tick';
COMMENT ON COLUMN subscriptions.renewal_schedule_generation IS
  'Incremented on each reschedule; stale QStash payloads are ignored';

CREATE INDEX IF NOT EXISTS idx_subscriptions_renewal_schedule_due_at
  ON subscriptions (renewal_schedule_due_at)
  WHERE renewal_schedule_due_at IS NOT NULL;