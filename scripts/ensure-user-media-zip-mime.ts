/**
 * Ensures user-media bucket allows application/zip (Additional Content).
 * Idempotent — appends application/zip if missing. Requires SUPABASE_SERVICE_ROLE_KEY.
 *
 * Usage: npx tsx scripts/ensure-user-media-zip-mime.ts
 */

import { createClient } from '@supabase/supabase-js';
import { config } from 'dotenv';

import { STORAGE_BUCKET_NAME } from '../src/config/supabaseStorageUrl';

config();

const ZIP_MIME = 'application/zip';

async function main(): Promise<void> {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !serviceRole) {
    console.error('Set SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY in .env');
    process.exit(1);
  }

  const supabase = createClient(url, serviceRole, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: buckets, error: listError } = await supabase.storage.listBuckets();
  if (listError) {
    console.error('listBuckets failed:', listError.message);
    process.exit(1);
  }

  const bucket = buckets?.find((b) => b.name === STORAGE_BUCKET_NAME);
  if (!bucket) {
    console.error(`Bucket "${STORAGE_BUCKET_NAME}" not found`);
    process.exit(1);
  }

  const current = bucket.allowed_mime_types ?? [];
  if (current.includes(ZIP_MIME)) {
    console.log(`OK: ${STORAGE_BUCKET_NAME} already allows ${ZIP_MIME}`);
    return;
  }

  const allowedMimeTypes = [...current, ZIP_MIME];
  const { error: updateError } = await supabase.storage.updateBucket(STORAGE_BUCKET_NAME, {
    public: bucket.public,
    fileSizeLimit: bucket.file_size_limit ?? null,
    allowedMimeTypes,
  });

  if (updateError) {
    console.error('updateBucket failed:', updateError.message);
    process.exit(1);
  }

  console.log(`Updated ${STORAGE_BUCKET_NAME} Allowed MIME types:`, allowedMimeTypes.join(', '));
}

void main();
