/**
 * GET /api/albums/additional-content/owned-download?albumId=
 * Signed download URL for additional content included in a purchased/subscribed album ZIP.
 * Hidden archives stay owner-only and are not part of the paid album download.
 */

import type { Handler, HandlerEvent } from '@netlify/functions';
import { createClient } from '@supabase/supabase-js';
import {
  createOptionsResponse,
  createErrorResponse,
  createSuccessResponse,
  getUserIdFromEvent,
} from './lib/api-helpers';
import { canIncludeAlbumAdditionalContentInOwnedAlbumDownload } from './lib/album-additional-content-access';
import {
  getArtistUserIdForAlbumSlug,
  getViewerEmailLower,
  viewerHasPremiumAccessToArtist,
} from './lib/entitlements';
import { isAlbumOwnedByUser } from './lib/purchase-access';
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

  const albumId = (event.queryStringParameters?.albumId ?? '').trim();
  const authUserId = getUserIdFromEvent(event);
  if (!albumId || !authUserId) {
    return createErrorResponse(
      400,
      'Signed-in download required: ?albumId=... with Authorization header'
    );
  }

  try {
    const ownerId = await getArtistUserIdForAlbumSlug(albumId);
    if (!ownerId) {
      return createErrorResponse(404, 'Not found');
    }

    const emailLower = await getViewerEmailLower(authUserId);
    const purchased = await isAlbumOwnedByUser(authUserId, emailLower, albumId);
    const subscribed = await viewerHasPremiumAccessToArtist(authUserId, ownerId);
    if (!purchased && !subscribed) {
      return createErrorResponse(
        403,
        'Download not allowed: purchase this album or subscribe for access'
      );
    }

    const contentResult = await query<AlbumAdditionalContentRow>(
      `SELECT user_id, album_id, title, storage_path, file_size_bytes, photo_count, visibility
       FROM album_additional_content
       WHERE user_id = $1 AND album_id = $2
       LIMIT 1`,
      [ownerId, albumId]
    );
    const row = contentResult.rows[0];
    if (!row) {
      return createErrorResponse(404, 'Not found');
    }

    const meta = mapAdditionalContentRow(row);
    if (!canIncludeAlbumAdditionalContentInOwnedAlbumDownload(meta.visibility)) {
      return createErrorResponse(404, 'Not found');
    }

    try {
      assertCanonicalAlbumAdditionalContentArchivePath(row.storage_path, ownerId, albumId);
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
      console.error('[download-owned-album-additional-content]', error);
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
    console.error('[download-owned-album-additional-content]', error);
    return createErrorResponse(500, 'Internal server error');
  }
};
