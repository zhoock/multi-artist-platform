/**
 * POST /api/albums/additional-content/upload-url
 * Signed upload URL for album additional content ZIP (owner only).
 */

import type { Handler, HandlerEvent } from '@netlify/functions';
import { createClient } from '@supabase/supabase-js';
import {
  createOptionsResponse,
  createErrorResponse,
  createSuccessResponse,
  getUserIdFromEvent,
  unauthorizedFromAuthHeader,
  parseJsonBody,
  requireArtistAccount,
  forbiddenArtistAccountResponse,
  requireAuth,
} from './lib/api-helpers';
import {
  ALBUM_ADDITIONAL_CONTENT_MAX_BYTES,
  buildAlbumAdditionalContentStagingPath,
  isAllowedAlbumAdditionalContentDeclaredSize,
} from '../../src/shared/lib/albums/albumAdditionalContent';
import { assertAlbumOwnedByUser } from './lib/album-additional-content-db';

const STORAGE_BUCKET_NAME = 'user-media';

function createSupabaseAdminClient() {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!supabaseUrl || !serviceRoleKey) return null;
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export const handler: Handler = async (event: HandlerEvent) => {
  if (event.httpMethod === 'OPTIONS') {
    return createOptionsResponse();
  }
  if (event.httpMethod !== 'POST') {
    return createErrorResponse(405, 'Method not allowed');
  }

  const userId = requireArtistAccount(event);
  if (!userId) {
    return requireAuth(event)
      ? forbiddenArtistAccountResponse(event)
      : unauthorizedFromAuthHeader(event);
  }

  try {
    const { guardUserEmailVerifiedForUpload } = await import('./lib/email-verification');
    const emailGuardResponse = await guardUserEmailVerifiedForUpload(userId);
    if (emailGuardResponse) {
      return emailGuardResponse;
    }

    const body = parseJsonBody<{ albumId?: string; fileSizeBytes?: number }>(event.body, {});
    const albumId = typeof body.albumId === 'string' ? body.albumId.trim() : '';
    if (!albumId) {
      return createErrorResponse(400, 'albumId is required');
    }

    const fileSizeBytes =
      typeof body.fileSizeBytes === 'number'
        ? body.fileSizeBytes
        : typeof body.fileSizeBytes === 'string'
          ? Number(body.fileSizeBytes)
          : NaN;
    if (!isAllowedAlbumAdditionalContentDeclaredSize(fileSizeBytes)) {
      return createErrorResponse(
        400,
        Number.isFinite(fileSizeBytes) && fileSizeBytes > ALBUM_ADDITIONAL_CONTENT_MAX_BYTES
          ? 'File is too large'
          : 'fileSizeBytes is required'
      );
    }

    await assertAlbumOwnedByUser(userId, albumId);

    const storagePath = buildAlbumAdditionalContentStagingPath(userId, albumId);
    const supabase = createSupabaseAdminClient();
    if (!supabase) {
      return createErrorResponse(500, 'Failed to create Supabase client');
    }

    const { data, error } = await supabase.storage
      .from(STORAGE_BUCKET_NAME)
      .createSignedUploadUrl(storagePath, { upsert: true });

    if (error || !data) {
      console.error('[get-album-additional-content-upload-url]', error);
      return createErrorResponse(500, error?.message ?? 'Failed to create signed upload URL');
    }

    return createSuccessResponse({
      signedUrl: data.signedUrl,
      storagePath,
      uploadToken: data.token,
      authUserId: userId,
    });
  } catch (error) {
    const statusCode = (error as { statusCode?: number }).statusCode ?? 500;
    const message = error instanceof Error ? error.message : 'Internal server error';
    console.error('[get-album-additional-content-upload-url]', error);
    return createErrorResponse(statusCode, message);
  }
};
