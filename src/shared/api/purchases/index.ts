/**
 * API functions for purchases (account-owned library).
 */

import { getAuthHeader } from '@shared/lib/auth';
import { fetchWithAuthSession } from '@shared/lib/authFetch';
import { invalidateMyPurchasesCache } from './cache';
import type { ApiMessageResponse, GetMyPurchasesResponse, Purchase, PurchaseTrack } from './types';

export type { ApiMessageResponse, GetMyPurchasesResponse, Purchase, PurchaseTrack };
export { getMyPurchasesCached, invalidateMyPurchasesCache } from './cache';
export { getMyPurchasesCacheEpoch, subscribeMyPurchasesCache } from './cache';

async function parsePurchasesResponse(response: Response): Promise<Purchase[]> {
  if (!response.ok) {
    const errorData = (await response.json().catch(() => ({}))) as GetMyPurchasesResponse;
    throw new Error(errorData.error || `HTTP error! status: ${response.status}`);
  }

  const data = (await response.json()) as GetMyPurchasesResponse;

  if (!data.success || !data.purchases) {
    throw new Error(data.error || 'Failed to get purchases');
  }

  return data.purchases;
}

/** Load purchases for the authenticated account. */
export async function getMyPurchases(): Promise<Purchase[]> {
  const response = await fetchWithAuthSession('/api/my-purchases', {
    headers: {
      ...getAuthHeader(),
    },
  });
  return parsePurchasesResponse(response);
}

/** Soft-revoke a purchase from the authenticated library. */
export async function revokePurchase(purchaseId: string): Promise<void> {
  const response = await fetchWithAuthSession(
    `/api/my-purchases?purchaseId=${encodeURIComponent(purchaseId)}`,
    {
      method: 'DELETE',
      headers: {
        ...getAuthHeader(),
      },
    }
  );

  if (!response.ok) {
    const errorData = (await response.json().catch(() => ({}))) as ApiMessageResponse;
    throw new Error(errorData.error || `HTTP error! status: ${response.status}`);
  }

  // Без этого hook `useAlbumOwnedByViewer` продолжит видеть удалённую покупку
  // и страница артиста не покажет Buy-кнопку до перезагрузки страницы.
  invalidateMyPurchasesCache();
}

function buildAlbumZipFileName(artist: string, album: string): string {
  const slug = (value: string) =>
    value
      .trim()
      .toLowerCase()
      .replace(/[^\w\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');

  const artistPart = slug(artist) || 'artist';
  const albumPart = slug(album) || 'album';
  return `${artistPart}-${albumPart}.zip`;
}

function buildZipEntryFileName(
  orderIndex: number,
  trackId: string,
  title: string,
  ext: string
): string {
  const safeTitle = title
    .trim()
    .replace(/[^\w\s.-]/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 80);
  const index = String(orderIndex + 1).padStart(2, '0');
  return `${index}-${safeTitle || trackId}${ext}`;
}

function getOwnedAlbumAdditionalContentDownloadUrl(albumId: string): string {
  return `/api/albums/additional-content/owned-download?albumId=${encodeURIComponent(albumId)}`;
}

async function fetchOwnedAlbumAdditionalContentZip(
  albumId: string
): Promise<{ blob: Blob; fileName: string } | null> {
  const response = await fetchWithAuthSession(getOwnedAlbumAdditionalContentDownloadUrl(albumId), {
    headers: {
      ...getAuthHeader(),
    },
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error('Failed to download additional content');
  }

  const payload = (await response.json()) as {
    success?: boolean;
    data?: { url?: string; fileName?: string };
    error?: string;
  };
  const signedUrl = payload.data?.url?.trim();
  if (!payload.success || !signedUrl) {
    throw new Error(payload.error || 'Failed to download additional content');
  }

  const fileResponse = await fetch(signedUrl);
  if (!fileResponse.ok) {
    throw new Error('Failed to download additional content');
  }

  const fileName = payload.data?.fileName?.trim() || 'additional-content.zip';
  return {
    blob: await fileResponse.blob(),
    fileName: fileName.toLowerCase().endsWith('.zip') ? fileName : `${fileName}.zip`,
  };
}

function guessExtensionFromResponse(response: Response, fallback = '.mp3'): string {
  const disposition = response.headers.get('Content-Disposition');
  if (disposition) {
    const match = disposition.match(/filename\*=UTF-8''(.+)|filename="(.+)"/i);
    const raw = match?.[1] || match?.[2];
    if (raw) {
      const name = decodeURIComponent(raw);
      const dot = name.lastIndexOf('.');
      if (dot >= 0) {
        return name.slice(dot);
      }
    }
  }

  const type = response.headers.get('Content-Type')?.toLowerCase() ?? '';
  if (type.includes('wav')) return '.wav';
  if (type.includes('mpeg') || type.includes('mp3')) return '.mp3';
  if (type.includes('flac')) return '.flac';
  return fallback;
}

export type AlbumDownloadProgress = {
  percent: number | null;
};

export interface OwnedAlbumDownloadTrack {
  trackId: string;
  title: string;
}

/** Download owned album zip with per-track progress (session auth). */
export async function downloadOwnedAlbumZipByAuth(
  params: {
    albumId: string;
    artist: string;
    album: string;
    tracks: OwnedAlbumDownloadTrack[];
  },
  options?: { onProgress?: (progress: AlbumDownloadProgress) => void }
): Promise<void> {
  const { albumId, artist, album, tracks } = params;

  if (tracks.length === 0) {
    throw new Error('No tracks available for download');
  }

  options?.onProgress?.({ percent: null });

  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const totalTracks = tracks.length;
  const trackProgressCap = 85;

  for (let index = 0; index < totalTracks; index += 1) {
    options?.onProgress?.({
      percent: Math.max(1, Math.round((index / totalTracks) * trackProgressCap)),
    });

    const track = tracks[index];
    const response = await fetchWithAuthSession(
      getTrackDownloadUrlForAlbumWithAuth(albumId, track.trackId),
      {
        headers: {
          ...getAuthHeader(),
        },
      }
    );

    if (!response.ok) {
      throw new Error(`Failed to download track: ${track.title}`);
    }

    const blob = await response.blob();
    const ext = guessExtensionFromResponse(response);
    zip.file(buildZipEntryFileName(index, track.trackId, track.title, ext), blob);

    options?.onProgress?.({
      percent: Math.round(((index + 1) / totalTracks) * trackProgressCap),
    });
  }

  options?.onProgress?.({ percent: 88 });
  const additionalContent = await fetchOwnedAlbumAdditionalContentZip(albumId);
  if (additionalContent) {
    zip.file(additionalContent.fileName, additionalContent.blob);
  }

  options?.onProgress?.({ percent: 92 });

  const zipBlob = await zip.generateAsync({ type: 'blob' }, (metadata) => {
    options?.onProgress?.({
      percent: 90 + Math.round(metadata.percent * 0.1),
    });
  });

  options?.onProgress?.({ percent: 100 });
  triggerBlobDownload(zipBlob, buildAlbumZipFileName(artist, album));
}

/** Session download: allowed when album was purchased or subscription is active (backend). */
export function getTrackDownloadUrlForAlbumWithAuth(albumId: string, trackId: string): string {
  return `/api/download?albumId=${encodeURIComponent(albumId)}&track=${encodeURIComponent(trackId)}`;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const downloadUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(downloadUrl);
}
