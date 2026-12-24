-- Draft/publish flow removed: legacy rows stay visible on the public artist page.
UPDATE concerts SET is_published = true WHERE is_published = false;