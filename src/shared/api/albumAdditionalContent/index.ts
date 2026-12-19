import { getAuthHeader, getToken } from '@shared/lib/auth';
import { fetchWithAuthSession } from '@shared/lib/authFetch';
import {
  ALBUM_ADDITIONAL_CONTENT_MAX_BYTES,
  ALBUM_ADDITIONAL_CONTENT_STAGING_BASENAME,
  isZipUploadFile,
  type AlbumAdditionalContentMeta,
} from '@shared/lib/albums/albumAdditionalContent';
import {
  albumAdditionalContentFileTooLargeMessage,
  albumAdditionalContentUnsupportedFileMessage,
  mapAlbumAdditionalContentApiError,
} from '@shared/lib/albums/albumAdditionalContentErrors';
import type { IInterface } from '@models';
import type { SupportedLang } from '@shared/model/lang';
import type { TrackVisibility } from '@shared/lib/tracks/trackVisibility';
import {
  coerceFileForSignedUpload,
  uploadFileToSignedStorage,
} from '@shared/lib/storage/signedUpload';

type ApiEnvelope<T> = { success?: boolean; data?: T; error?: string; message?: string };

function resolveApiError(payload: ApiEnvelope<unknown>, fallback: string): string {
  return payload.error ?? payload.message ?? fallback;
}

async function parseJson<T>(response: Response): Promise<ApiEnvelope<T>> {
  return (await response.json()) as ApiEnvelope<T>;
}

function jsonAuthHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    ...getAuthHeader(),
  };
}

export async function uploadAlbumAdditionalContentZip(
  albumId: string,
  file: File,
  options?: {
    title?: string;
    lang?: SupportedLang;
    ui?: IInterface | null;
    onProgress?: (percent: number) => void;
  }
): Promise<AlbumAdditionalContentMeta & { storagePath: string }> {
  const lang = options?.lang ?? 'en';
  const ui = options?.ui ?? null;
  if (!isZipUploadFile(file)) {
    throw new Error(albumAdditionalContentUnsupportedFileMessage(lang));
  }
  if (file.size > ALBUM_ADDITIONAL_CONTENT_MAX_BYTES) {
    throw new Error(albumAdditionalContentFileTooLargeMessage(lang));
  }
  const token = getToken();
  if (!token) {
    throw new Error('User is not authenticated');
  }

  options?.onProgress?.(5);
  const urlResponse = await fetchWithAuthSession('/api/albums/additional-content/upload-url', {
    method: 'POST',
    headers: jsonAuthHeaders(),
    body: JSON.stringify({ albumId, fileSizeBytes: file.size }),
  });
  const urlPayload = await parseJson<{
    signedUrl: string;
    storagePath: string;
    uploadToken?: string;
  }>(urlResponse);
  if (!urlResponse.ok || !urlPayload.data?.signedUrl || !urlPayload.data.storagePath) {
    throw new Error(
      mapAlbumAdditionalContentApiError(
        resolveApiError(urlPayload, 'Failed to prepare upload'),
        lang
      )
    );
  }

  options?.onProgress?.(15);
  const zipFile = coerceFileForSignedUpload(file, {
    contentType: 'application/zip',
    fileName: file.name.toLowerCase().endsWith('.zip')
      ? file.name
      : ALBUM_ADDITIONAL_CONTENT_STAGING_BASENAME,
  });

  await uploadFileToSignedStorage({
    file: zipFile,
    signedUrl: urlPayload.data.signedUrl,
    storagePath: urlPayload.data.storagePath,
    uploadToken: urlPayload.data.uploadToken,
    contentType: 'application/zip',
    logContext: 'albumAdditionalContent',
    lang,
  });

  options?.onProgress?.(85);

  const commitResponse = await fetchWithAuthSession('/api/albums/additional-content', {
    method: 'PUT',
    headers: jsonAuthHeaders(),
    body: JSON.stringify({
      albumId,
      storagePath: urlPayload.data.storagePath,
      title: options?.title,
    }),
  });
  const commitPayload = await parseJson<AlbumAdditionalContentMeta & { storagePath: string }>(
    commitResponse
  );
  if (!commitResponse.ok || !commitPayload.data) {
    throw new Error(
      mapAlbumAdditionalContentApiError(
        resolveApiError(commitPayload, 'Failed to save archive'),
        lang
      )
    );
  }

  options?.onProgress?.(100);
  return commitPayload.data;
}

export async function patchAlbumAdditionalContent(
  albumId: string,
  patch: { title?: string; visibility?: TrackVisibility }
): Promise<AlbumAdditionalContentMeta & { storagePath: string }> {
  const response = await fetchWithAuthSession('/api/albums/additional-content', {
    method: 'PATCH',
    headers: jsonAuthHeaders(),
    body: JSON.stringify({ albumId, ...patch }),
  });
  const payload = await parseJson<AlbumAdditionalContentMeta & { storagePath: string }>(response);
  if (!response.ok || !payload.data) {
    throw new Error(resolveApiError(payload, 'Failed to update archive'));
  }
  return payload.data;
}

export async function deleteAlbumAdditionalContent(albumId: string): Promise<void> {
  const response = await fetchWithAuthSession('/api/albums/additional-content', {
    method: 'DELETE',
    headers: jsonAuthHeaders(),
    body: JSON.stringify({ albumId }),
  });
  const payload = await parseJson<{ deleted: boolean }>(response);
  if (!response.ok) {
    throw new Error(resolveApiError(payload, 'Failed to delete archive'));
  }
}

export async function downloadPublicAlbumAdditionalContent(params: {
  artistSlug: string;
  albumId: string;
}): Promise<void> {
  const { artistSlug, albumId } = params;
  const response = await fetchWithAuthSession(
    `/api/artists/${encodeURIComponent(artistSlug)}/albums/${encodeURIComponent(albumId)}/additional-content/download`,
    { headers: { ...getAuthHeader() } }
  );
  const payload = await parseJson<{ url: string; fileName: string }>(response);
  if (!response.ok || !payload.data?.url) {
    throw new Error(resolveApiError(payload, 'Download failed'));
  }

  const link = document.createElement('a');
  link.href = payload.data.url;
  link.download = payload.data.fileName || 'archive.zip';
  link.rel = 'noopener';
  link.target = '_blank';
  document.body.appendChild(link);
  link.click();
  link.remove();
}
