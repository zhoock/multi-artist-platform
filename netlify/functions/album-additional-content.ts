/**
 * PUT    /api/albums/additional-content — commit uploaded ZIP metadata
 * PATCH  /api/albums/additional-content — update title or visibility
 * DELETE /api/albums/additional-content — remove archive
 */

import type { Handler, HandlerEvent } from '@netlify/functions';
import {
  createOptionsResponse,
  createErrorResponse,
  createSuccessResponse,
  parseJsonBody,
  requireArtistAccount,
  forbiddenArtistAccountResponse,
  requireAuth,
  unauthorizedFromAuthHeader,
} from './lib/api-helpers';
import {
  buildAlbumAdditionalContentStagingPath,
  normalizeAlbumAdditionalContentVisibility,
  type AlbumAdditionalContentVisibility,
} from '../../src/shared/lib/albums/albumAdditionalContent';
import { commitAlbumAdditionalContentFromStaging } from './lib/album-additional-content-commit';
import { AlbumAdditionalContentCommitLockBusyError } from './lib/album-additional-content-commit-lock';
import {
  assertAlbumOwnedByUser,
  fetchAdditionalContentForAlbum,
  mapAdditionalContentRow,
} from './lib/album-additional-content-db';
import {
  AlbumAdditionalContentStorageError,
  assertOwnedAlbumAdditionalContentStagingPath,
  removeAlbumAdditionalContentStoragePath,
} from './lib/album-additional-content-storage';

function sanitizeTitle(raw: unknown, fallback: string): string {
  const title = typeof raw === 'string' ? raw.trim() : '';
  if (!title) return fallback;
  return title.slice(0, 200);
}

export const handler: Handler = async (event: HandlerEvent) => {
  if (event.httpMethod === 'OPTIONS') {
    return createOptionsResponse();
  }

  const userId = requireArtistAccount(event);
  if (!userId) {
    return requireAuth(event)
      ? forbiddenArtistAccountResponse(event)
      : unauthorizedFromAuthHeader(event);
  }

  const method = event.httpMethod;

  try {
    if (method === 'PUT') {
      const { guardUserEmailVerifiedForUpload } = await import('./lib/email-verification');
      const emailGuardResponse = await guardUserEmailVerifiedForUpload(userId);
      if (emailGuardResponse) {
        return emailGuardResponse;
      }

      const body = parseJsonBody<{
        albumId?: string;
        storagePath?: string;
        title?: string;
      }>(event.body, {});

      const albumId = typeof body.albumId === 'string' ? body.albumId.trim() : '';
      const storagePathRaw = typeof body.storagePath === 'string' ? body.storagePath : '';
      if (!albumId || !storagePathRaw) {
        return createErrorResponse(400, 'albumId and storagePath are required');
      }

      await assertAlbumOwnedByUser(userId, albumId);
      const stagingPath = assertOwnedAlbumAdditionalContentStagingPath(
        storagePathRaw,
        userId,
        albumId
      );
      const title = sanitizeTitle(body.title, 'Photo Archive');

      const existing = await fetchAdditionalContentForAlbum(userId, albumId);
      const visibility = existing?.visibility ?? 'public';

      const committed = await commitAlbumAdditionalContentFromStaging({
        userId,
        albumId,
        stagingPath,
        title,
        visibility,
      });

      return createSuccessResponse(committed);
    }

    if (method === 'PATCH') {
      const body = parseJsonBody<{
        albumId?: string;
        title?: string;
        visibility?: string;
      }>(event.body, {});

      const albumId = typeof body.albumId === 'string' ? body.albumId.trim() : '';
      if (!albumId) {
        return createErrorResponse(400, 'albumId is required');
      }

      const hasTitle = typeof body.title === 'string';
      const hasVisibility = body.visibility != null;
      if (!hasTitle && !hasVisibility) {
        return createErrorResponse(400, 'Nothing to update');
      }

      await assertAlbumOwnedByUser(userId, albumId);
      const existing = await fetchAdditionalContentForAlbum(userId, albumId);
      if (!existing) {
        return createErrorResponse(404, 'Additional content not found');
      }

      let title = existing.title;
      if (hasTitle) {
        title = sanitizeTitle(body.title, existing.title);
      }

      let visibility: AlbumAdditionalContentVisibility = existing.visibility;
      if (hasVisibility) {
        const next = normalizeAlbumAdditionalContentVisibility(body.visibility);
        const { assertPremiumVisibilityAllowed } = await import('./lib/artist-monetization');
        const premiumGate = await assertPremiumVisibilityAllowed(userId, next);
        if (!premiumGate.ok) {
          return createErrorResponse(400, premiumGate.message);
        }
        visibility = next;
      }

      const { query } = await import('./lib/db');
      const result = await query(
        `UPDATE album_additional_content
         SET title = $3, visibility = $4, updated_at = NOW()
         WHERE user_id = $1 AND album_id = $2
         RETURNING user_id, album_id, title, storage_path, file_size_bytes, photo_count, visibility`,
        [userId, albumId, title, visibility]
      );

      return createSuccessResponse(
        mapAdditionalContentRow(result.rows[0] as never, { includeStoragePath: true })
      );
    }

    if (method === 'DELETE') {
      const body = parseJsonBody<{ albumId?: string }>(event.body, {});
      const params = event.queryStringParameters ?? {};
      const albumId = (
        typeof body.albumId === 'string' ? body.albumId : (params.albumId ?? '')
      ).trim();

      if (!albumId) {
        return createErrorResponse(400, 'albumId is required');
      }

      await assertAlbumOwnedByUser(userId, albumId);
      const existing = await fetchAdditionalContentForAlbum(userId, albumId);
      if (!existing) {
        return createSuccessResponse({ deleted: true });
      }

      const { query } = await import('./lib/db');
      await query(`DELETE FROM album_additional_content WHERE user_id = $1 AND album_id = $2`, [
        userId,
        albumId,
      ]);
      await removeAlbumAdditionalContentStoragePath(existing.storagePath);
      await removeAlbumAdditionalContentStoragePath(
        buildAlbumAdditionalContentStagingPath(userId, albumId)
      );

      return createSuccessResponse({ deleted: true });
    }

    return createErrorResponse(405, 'Method not allowed');
  } catch (error) {
    if (error instanceof AlbumAdditionalContentCommitLockBusyError) {
      return createErrorResponse(
        409,
        'Another archive commit is already in progress for this album'
      );
    }
    if (error instanceof AlbumAdditionalContentStorageError) {
      return createErrorResponse(error.statusCode, error.message);
    }
    const statusCode = (error as { statusCode?: number }).statusCode ?? 500;
    const message = error instanceof Error ? error.message : 'Internal server error';
    console.error('[album-additional-content]', error);
    return createErrorResponse(statusCode, message);
  }
};
