-- Gifted artist cards: separate from user_archive so gifts never consume slots or locked_until.

CREATE TABLE IF NOT EXISTS collection_card_gifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  artist_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idempotency_key UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT collection_card_gifts_recipient_artist_unique UNIQUE (recipient_user_id, artist_user_id),
  CONSTRAINT collection_card_gifts_sender_idempotency_unique UNIQUE (sender_user_id, idempotency_key),
  CONSTRAINT collection_card_gifts_no_self_gift CHECK (sender_user_id <> recipient_user_id),
  CONSTRAINT collection_card_gifts_not_artist_owner CHECK (recipient_user_id <> artist_user_id)
);

CREATE INDEX IF NOT EXISTS idx_collection_card_gifts_recipient
  ON collection_card_gifts (recipient_user_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_collection_card_gifts_sender
  ON collection_card_gifts (sender_user_id);
CREATE INDEX IF NOT EXISTS idx_collection_card_gifts_artist
  ON collection_card_gifts (artist_user_id);

ALTER TABLE collection_card_gifts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON collection_card_gifts FROM PUBLIC;
REVOKE ALL ON collection_card_gifts FROM anon;
REVOKE ALL ON collection_card_gifts FROM authenticated;

COMMENT ON TABLE collection_card_gifts IS
  'Gifted artist cards. Independent of user_archive slots and locked_until. Access requires current premium.';
COMMENT ON COLUMN collection_card_gifts.sender_user_id IS 'User who sent the gift; original collection card stays with the sender';
COMMENT ON COLUMN collection_card_gifts.recipient_user_id IS 'User who received the gift';
COMMENT ON COLUMN collection_card_gifts.artist_user_id IS 'Artist whose card was gifted';
COMMENT ON COLUMN collection_card_gifts.idempotency_key IS 'Client retry key; unique per sender';
