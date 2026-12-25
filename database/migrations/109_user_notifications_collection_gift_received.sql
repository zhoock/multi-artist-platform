-- Recipient alert when a listener gifts them an artist collection card.

ALTER TABLE user_notifications
  ADD COLUMN IF NOT EXISTS collection_gift_id UUID REFERENCES collection_card_gifts(id) ON DELETE CASCADE;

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
      'collection_gift_received'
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
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_notifications_collection_gift_received_dedupe
  ON user_notifications (collection_gift_id)
  WHERE type = 'collection_gift_received';

COMMENT ON INDEX idx_user_notifications_collection_gift_received_dedupe IS
  'One collection_gift_received notification per gift row.';

COMMENT ON CONSTRAINT user_notifications_type_fields ON user_notifications IS
  'Comment types require comment/actor; collection_add stores actor_user_id; album_purchase is anonymous; collection_gift_received links collection_gift_id.';