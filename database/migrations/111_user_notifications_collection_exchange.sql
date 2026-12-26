-- Recipient alert when a listener sends a collection card exchange offer.

ALTER TABLE user_notifications
  ADD COLUMN IF NOT EXISTS collection_exchange_id UUID REFERENCES collection_card_exchanges(id) ON DELETE CASCADE;

ALTER TABLE user_notifications
  DROP CONSTRAINT IF EXISTS user_notifications_type_known;

ALTER TABLE user_notifications
  ADD CONSTRAINT user_notifications_type_known
  CHECK (
    type IN (
      'comment',
      'comment_reply',
      'comment_like',
      'collection_add',
      'album_purchase',
      'collection_gift_received',
      'collection_exchange_received'
    )
  );

ALTER TABLE user_notifications
  DROP CONSTRAINT IF EXISTS user_notifications_type_fields;

ALTER TABLE user_notifications
  ADD CONSTRAINT user_notifications_type_fields
  CHECK (
    (
      type IN ('comment', 'comment_reply', 'comment_like')
      AND comment_id IS NOT NULL
      AND actor_user_id IS NOT NULL
    )
    OR (
      type = 'collection_add'
      AND comment_id IS NULL
      AND actor_user_id IS NOT NULL
    )
    OR (
      type = 'album_purchase'
      AND comment_id IS NULL
      AND actor_user_id IS NULL
      AND purchase_order_id IS NOT NULL
    )
    OR (
      type = 'collection_gift_received'
      AND comment_id IS NULL
      AND actor_user_id IS NOT NULL
      AND collection_gift_id IS NOT NULL
    )
    OR (
      type = 'collection_exchange_received'
      AND comment_id IS NULL
      AND actor_user_id IS NOT NULL
      AND collection_exchange_id IS NOT NULL
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_notifications_collection_exchange_received_dedupe
  ON user_notifications (collection_exchange_id)
  WHERE type = 'collection_exchange_received';

COMMENT ON INDEX idx_user_notifications_collection_exchange_received_dedupe IS
  'One collection_exchange_received notification per exchange offer.';
