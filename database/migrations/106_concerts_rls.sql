-- Harden concerts table: RLS on, no PostgREST policies (backend uses DATABASE_URL).

ALTER TABLE concerts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON concerts FROM PUBLIC;
REVOKE ALL ON concerts FROM anon;
REVOKE ALL ON concerts FROM authenticated;

COMMENT ON TABLE concerts IS
  'Artist concerts. RLS enabled with no policies: PostgREST roles denied; backend uses DATABASE_URL.';