import type { AlbumAdditionalContentVisibility } from '../../../src/shared/lib/albums/albumAdditionalContent';
import { resolveEffectiveContentVisibility } from '../../../src/shared/lib/payment/artistMonetization';

export function canDownloadAlbumAdditionalContent(params: {
  visibility: AlbumAdditionalContentVisibility;
  viewerUserId: string | null;
  ownerUserId: string;
  hasPremiumAccess: boolean;
  monetizationEnabled: boolean;
}): boolean {
  const { visibility, viewerUserId, ownerUserId, hasPremiumAccess, monetizationEnabled } = params;

  if (visibility === 'hidden') {
    return Boolean(viewerUserId && viewerUserId === ownerUserId);
  }

  const effective = resolveEffectiveContentVisibility(visibility, monetizationEnabled);
  if (effective === 'public') {
    return true;
  }
  if (effective === 'subscribers_only') {
    return Boolean(viewerUserId && viewerUserId === ownerUserId) || hasPremiumAccess;
  }
  return false;
}

export function isAdditionalContentDownloadLockedForViewer(params: {
  visibility: AlbumAdditionalContentVisibility;
  hasPremiumAccess: boolean;
  monetizationEnabled: boolean;
}): boolean {
  const effective = resolveEffectiveContentVisibility(
    params.visibility,
    params.monetizationEnabled
  );
  return effective === 'subscribers_only' && !params.hasPremiumAccess;
}

/**
 * Album purchase / owned-album ZIP includes additional materials unless the
 * artist hid them. Public and subscribers-only archives are part of the paid album.
 */
export function canIncludeAlbumAdditionalContentInOwnedAlbumDownload(
  visibility: AlbumAdditionalContentVisibility
): boolean {
  return visibility !== 'hidden';
}
