-- Separate 4:5 hero for mobile artist card (desktop/tablet stays in header_images JSONB).
ALTER TABLE users
ADD COLUMN IF NOT EXISTS mobile_header_image TEXT;

COMMENT ON COLUMN users.mobile_header_image IS
  'Canonical storage path (users/<id>/hero/<file>) for mobile artist card cover; optional';