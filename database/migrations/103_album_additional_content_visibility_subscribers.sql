-- Additional Content: subscribers_only visibility (aligned with tracks/articles).

ALTER TABLE album_additional_content
  DROP CONSTRAINT IF EXISTS album_additional_content_visibility_check;

ALTER TABLE album_additional_content
  ADD CONSTRAINT album_additional_content_visibility_check
  CHECK (visibility IN ('public', 'subscribers_only', 'hidden'));

COMMENT ON COLUMN album_additional_content.visibility IS
  'public — download for all; subscribers_only — active artist support required; hidden — owner dashboard only.';