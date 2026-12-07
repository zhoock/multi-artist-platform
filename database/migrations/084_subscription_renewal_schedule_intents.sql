-- Durable schedule intent recorded before the QStash HTTP call.
-- Postgres and QStash are not one transaction: message_id is filled after publish.

CREATE TABLE IF NOT EXISTS subscription_renewal_schedule_intents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID NOT NULL REFERENCES subscriptions (id) ON DELETE CASCADE,
  schedule_generation INTEGER NOT NULL,
  due_at TIMESTAMPTZ NOT NULL,
  intent TEXT NOT NULL,
  status TEXT NOT NULL,
  message_id TEXT,
  -- Clock of the first QStash publish call for this slot. Written once, before
  -- the HTTP request, and never refreshed by a retry. updated_at is not this time.
  publish_attempted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT subscription_renewal_schedule_intents_intent_check
    CHECK (intent IN ('charge', 'period_end')),
  CONSTRAINT subscription_renewal_schedule_intents_status_check
    CHECK (status IN ('pending_publish', 'published', 'committed', 'superseded', 'publish_unconfirmed')),
  CONSTRAINT subscription_renewal_schedule_intents_slot_key
    UNIQUE (subscription_id, schedule_generation, due_at)
);

CREATE INDEX IF NOT EXISTS idx_renewal_schedule_intents_open
  ON subscription_renewal_schedule_intents (subscription_id, status, schedule_generation);

-- CREATE TABLE IF NOT EXISTS does not change a table left by an earlier draft.
ALTER TABLE subscription_renewal_schedule_intents
  ADD COLUMN IF NOT EXISTS publish_attempted_at TIMESTAMPTZ;

ALTER TABLE subscription_renewal_schedule_intents
  DROP CONSTRAINT IF EXISTS subscription_renewal_schedule_intents_status_check;

ALTER TABLE subscription_renewal_schedule_intents
  ADD CONSTRAINT subscription_renewal_schedule_intents_status_check
  CHECK (status IN ('pending_publish', 'published', 'committed', 'superseded', 'publish_unconfirmed'));

COMMENT ON TABLE subscription_renewal_schedule_intents IS
  'Outbox for a renewal tick: reserved before QStash publish, message_id stored after accept. due_at is timestamptz: the unique slot is the absolute instant, so equal instants written with different offsets collide and instants 1ms apart do not. Tick matching still allows ±1s; the outbox does not.';

COMMENT ON COLUMN subscription_renewal_schedule_intents.publish_attempted_at IS
  'First publish attempt for this slot. Stays null until that attempt starts. Retries must not overwrite it. publish_unconfirmed means the dedup window elapsed with message_id still unknown. Missing CREATED logs or a 404 are not a reason to delete this row.';

-- Direct DELETE of an uncertain intent is rejected while the subscription row exists.
-- ON DELETE CASCADE from subscriptions still removes the row, because the subscription is already gone.
CREATE OR REPLACE FUNCTION subscription_renewal_schedule_intents_forbid_unconfirmed_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status = 'publish_unconfirmed' AND EXISTS (
    SELECT 1 FROM subscriptions WHERE id = OLD.subscription_id
  ) THEN
    RAISE EXCEPTION 'publish_unconfirmed schedule intent cannot be deleted while the subscription exists';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS subscription_renewal_schedule_intents_forbid_unconfirmed_delete
  ON subscription_renewal_schedule_intents;

CREATE TRIGGER subscription_renewal_schedule_intents_forbid_unconfirmed_delete
  BEFORE DELETE ON subscription_renewal_schedule_intents
  FOR EACH ROW
  EXECUTE FUNCTION subscription_renewal_schedule_intents_forbid_unconfirmed_delete();
