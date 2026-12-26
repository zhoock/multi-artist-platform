-- Collection card exchanges: pending offers swap two owned archive cards atomically.

CREATE TABLE IF NOT EXISTS collection_card_exchanges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  offered_artist_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requested_artist_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  idempotency_key UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  responded_at TIMESTAMPTZ,

  CONSTRAINT collection_card_exchanges_status_known
    CHECK (status IN ('pending', 'accepted', 'declined', 'expired')),
  CONSTRAINT collection_card_exchanges_sender_idempotency_unique
    UNIQUE (sender_user_id, idempotency_key),
  CONSTRAINT collection_card_exchanges_no_self
    CHECK (sender_user_id <> recipient_user_id),
  CONSTRAINT collection_card_exchanges_distinct_cards
    CHECK (offered_artist_user_id <> requested_artist_user_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_collection_card_exchanges_pending_sender_card
  ON collection_card_exchanges (sender_user_id, offered_artist_user_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_collection_card_exchanges_recipient_status
  ON collection_card_exchanges (recipient_user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_collection_card_exchanges_sender_status
  ON collection_card_exchanges (sender_user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_collection_card_exchanges_expires
  ON collection_card_exchanges (expires_at)
  WHERE status = 'pending';

ALTER TABLE collection_card_exchanges ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON collection_card_exchanges FROM PUBLIC;
REVOKE ALL ON collection_card_exchanges FROM anon;
REVOKE ALL ON collection_card_exchanges FROM authenticated;

COMMENT ON TABLE collection_card_exchanges IS
  'Artist card exchange offers. Pending offers last 7 days. Accept swaps both user_archive owners atomically.';
COMMENT ON COLUMN collection_card_exchanges.offered_artist_user_id IS
  'Archive card the sender offers. Gifted cards cannot be exchanged.';
COMMENT ON COLUMN collection_card_exchanges.requested_artist_user_id IS
  'Archive card the sender wants from the recipient.';
