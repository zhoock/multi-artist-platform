-- Optional ZIP archive (photos, booklet, etc.) per album per owner.

CREATE TABLE IF NOT EXISTS album_additional_content (
  user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  album_id VARCHAR(255) NOT NULL,
  title TEXT NOT NULL DEFAULT 'Photo Archive',
  storage_path TEXT NOT NULL,
  file_size_bytes BIGINT,
  photo_count INTEGER,
  visibility VARCHAR(16) NOT NULL DEFAULT 'public',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, album_id),
  CONSTRAINT album_additional_content_visibility_check
    CHECK (visibility IN ('public', 'hidden'))
);

CREATE INDEX IF NOT EXISTS idx_album_additional_content_album_id
  ON album_additional_content (album_id);

COMMENT ON TABLE album_additional_content IS 'One optional ZIP bundle per album (dashboard Additional content).';
COMMENT ON COLUMN album_additional_content.visibility IS 'public — shown on album page; hidden — owner-only.';