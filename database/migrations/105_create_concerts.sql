-- Public artist concerts (gigs) for hub and catalog surfaces.

CREATE TABLE IF NOT EXISTS concerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  concert_id VARCHAR(64) NOT NULL,
  city VARCHAR(255) NOT NULL,
  venue VARCHAR(255) NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  doors_at TIMESTAMPTZ NOT NULL,
  tickets_url TEXT,
  is_published BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, concert_id)
);

CREATE INDEX IF NOT EXISTS idx_concerts_user_starts ON concerts(user_id, starts_at ASC);
CREATE INDEX IF NOT EXISTS idx_concerts_published_starts ON concerts(is_published, starts_at ASC)
  WHERE is_published = true;

COMMENT ON TABLE concerts IS 'Upcoming and past concerts shown on the public artist page';

CREATE TRIGGER update_concerts_updated_at
  BEFORE UPDATE ON concerts
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();