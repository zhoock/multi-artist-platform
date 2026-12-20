-- Optional per-locale album credits acknowledgments (free text).
ALTER TABLE albums ADD COLUMN IF NOT EXISTS acknowledgments TEXT;