/**
 * GET /api/artists/:slug/albums/:albumId/additional-content/download
 * Signed download URL for public additional content ZIP.
 */

import type { Handler, HandlerEvent } from '@netlify/functions';
import { createClient } from '@supabase/supabase-js';
import {
  createOptionsResponse,
  createErrorResponse,
  createSuccessResponse,
  getUserIdFromEvent,
} from './lib/api-helpers';
import { canDownloadAlbumAdditionalContent } from './lib/album-additional-content-access';
import { artistHasMonetizationEnabled } from './lib/artist-monetization';
import { viewerHasPremiumAccessToArtist } from './lib/entitlements';
import { PublicArtistResolverError, resolvePublicArtistUserId } from './lib/public-artist-resolver';
import { query } from './lib/db';
import {
  mapAdditionalContentRow,
  type AlbumAdditionalContentRow,
} from './lib/album-additional-content-db';
import { assertCanonicalAlbumAdditionalContentArchivePath } from './lib/album-additional-content-storage';

const STORAGE_BUCKET_NAME = 'user-media';
const SIGNED_URL_TTL_SEC = 60 * 15;

function createSupabaseAdminClient() {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!supabaseUrl || !serviceRoleKey) return null;
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

function safeDownloadBaseName(title: string): string {
  const trimmed = title.trim() || 'archive';
  const safe = trimmed.replace(/[^\w\u0400-\u04FF .-]+/g, '_').slice(0, 120);
  return safe.endsWith('.zip') ? safe : `${safe}.zip`;
}

export const handler: Handler = async (event: HandlerEvent) => {
  if (event.httpMethod === 'OPTIONS') {
    return createOptionsResponse();
  }
  if (event.httpMethod !== 'GET') {
    return createErrorResponse(405, 'Method not allowed');
  }

  const slug = (event.queryStringParameters?.slug ?? '').trim();
  const albumId = (event.queryStringParameters?.albumId ?? '').trim();
  if (!slug || !albumId) {
    return createErrorResponse(400, 'slug and albumId are required');
  }

  try {
    const targetUserId = await resolvePublicArtistUserId(slug);

    const albumCheck = await query<{
      is_published: boolean;
      is_public: boolean;
      copyright_restricted: boolean;
    }>(
      `SELECT is_published, COALESCE(is_public, true) AS is_public, COALESCE(copyright_restricted, false) AS copyright_restricted
       FROM albums
       WHERE user_id = $1 AND album_id = $2
       ORDER BY updated_at DESC NULLS LAST
       LIMIT 1`,
      [targetUserId, albumId]
    );
    const albumRow = albumCheck.rows[0];
    if (
      !albumRow ||
      !albumRow.is_published ||
      albumRow.is_public === false ||
      albumRow.copyright_restricted
    ) {
      return createErrorResponse(404, 'Not found');
    }

    const authUserId = getUserIdFromEvent(event);
    const [monetizationEnabled, hasPremiumAccess] = await Promise.all([
      artistHasMonetizationEnabled(targetUserId),
      viewerHasPremiumAccessToArtist(authUserId, targetUserId),
    ]);

    const contentResult = await query<AlbumAdditionalContentRow>(
      `SELECT user_id, album_id, title, storage_path, file_size_bytes, photo_count, visibility
       FROM album_additional_content
       WHERE user_id = $1 AND album_id = $2
       LIMIT 1`,
      [targetUserId, albumId]
    );
    const row = contentResult.rows[0];
    if (!row) {
      return createErrorResponse(404, 'Not found');
    }

    const meta = mapAdditionalContentRow(row);
    if (
      !canDownloadAlbumAdditionalContent({
        visibility: meta.visibility,
        viewerUserId: authUserId,
        ownerUserId: targetUserId,
        hasPremiumAccess,
        monetizationEnabled,
      })
    ) {
      return createErrorResponse(404, 'Not found');
    }

    try {
      assertCanonicalAlbumAdditionalContentArchivePath(row.storage_path, targetUserId, albumId);
    } catch {
      return createErrorResponse(404, 'Not found');
    }

    const supabase = createSupabaseAdminClient();
    if (!supabase) {
      return createErrorResponse(500, 'Storage unavailable');
    }

    const { data, error } = await supabase.storage
      .from(STORAGE_BUCKET_NAME)
      .createSignedUrl(row.storage_path, SIGNED_URL_TTL_SEC);

    if (error || !data?.signedUrl) {
      console.error('[download-album-additional-content]', error);
      return createErrorResponse(500, 'Failed to prepare download');
    }

    return createSuccessResponse({
      url: data.signedUrl,
      fileName: safeDownloadBaseName(meta.title),
      title: meta.title,
      fileSizeBytes: meta.fileSizeBytes,
      photoCount: meta.photoCount,
    });
  } catch (error) {
    if (error instanceof PublicArtistResolverError) {
      return createErrorResponse(error.statusCode, error.message);
    }
    console.error('[download-album-additional-content]', error);
    return createErrorResponse(500, 'Internal server error');
  }
};
