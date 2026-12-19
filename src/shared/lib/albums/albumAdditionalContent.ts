/**
 * Album additional content (ZIP archive) — shared types and limits.
 */

export const ALBUM_ADDITIONAL_CONTENT_MAX_BYTES = 50 * 1024 * 1024;

export function isAllowedAlbumAdditionalContentDeclaredSize(fileSizeBytes: number): boolean {
  return (
    Number.isFinite(fileSizeBytes) &&
    fileSizeBytes > 0 &&
    fileSizeBytes <= ALBUM_ADDITIONAL_CONTENT_MAX_BYTES
  );
}

export const ALBUM_ADDITIONAL_CONTENT_STORAGE_BASENAME = 'archive.zip';

export const ALBUM_ADDITIONAL_CONTENT_STAGING_BASENAME = 'staging.zip';

/** Transient backup while committing a replacement (server-side only). */
export const ALBUM_ADDITIONAL_CONTENT_BACKUP_BASENAME = 'archive.previous.zip';

export type AlbumAdditionalContentVisibility = 'public' | 'subscribers_only' | 'hidden';

export interface AlbumAdditionalContentMeta {
  title: string;
  fileSizeBytes: number | null;
  photoCount: number | null;
  visibility: AlbumAdditionalContentVisibility;
  /** Public album API: true when subscribers_only and viewer lacks premium access. */
  downloadLocked?: boolean;
  /** Owner dashboard responses only — never expose on public catalog. */
  storagePath?: string;
}

export function normalizeAlbumAdditionalContentVisibility(
  raw: unknown
): AlbumAdditionalContentVisibility {
  if (raw === 'hidden' || raw === 'subscribers_only' || raw === 'public') {
    return raw;
  }
  return 'public';
}

export function buildAlbumAdditionalContentStoragePath(userId: string, albumId: string): string {
  const owner = userId.trim();
  const album = albumId.trim();
  return `users/${owner}/albums/${album}/additional-content/${ALBUM_ADDITIONAL_CONTENT_STORAGE_BASENAME}`;
}

export function buildAlbumAdditionalContentStagingPath(userId: string, albumId: string): string {
  const owner = userId.trim();
  const album = albumId.trim();
  return `users/${owner}/albums/${album}/additional-content/${ALBUM_ADDITIONAL_CONTENT_STAGING_BASENAME}`;
}

export function buildAlbumAdditionalContentBackupPath(userId: string, albumId: string): string {
  const owner = userId.trim();
  const album = albumId.trim();
  return `users/${owner}/albums/${album}/additional-content/${ALBUM_ADDITIONAL_CONTENT_BACKUP_BASENAME}`;
}

const ZIP_MIME_TYPES = new Set([
  'application/zip',
  'application/x-zip-compressed',
  'application/octet-stream',
]);

export function isZipUploadFile(file: File): boolean {
  const name = file.name.toLowerCase();
  if (name.endsWith('.zip')) return true;
  const type = file.type.toLowerCase();
  return ZIP_MIME_TYPES.has(type);
}

const IMAGE_EXT_RE = /\.(jpe?g|png|gif|webp|heic|heif)$/i;

export function isAlbumAdditionalContentZipImageFileName(fileName: string): boolean {
  return IMAGE_EXT_RE.test(fileName);
}

export function formatAlbumAdditionalContentFileSize(
  bytes: number | null | undefined,
  lang: 'en' | 'ru'
): string | null {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return null;
  const mb = bytes / (1024 * 1024);
  if (mb >= 0.1) {
    return lang === 'ru' ? `${mb.toFixed(1)} МБ` : `${mb.toFixed(1)} MB`;
  }
  const kb = bytes / 1024;
  return lang === 'ru' ? `${Math.round(kb)} КБ` : `${Math.round(kb)} KB`;
}

export function formatAlbumAdditionalContentMetaLine(
  meta: Pick<AlbumAdditionalContentMeta, 'photoCount' | 'fileSizeBytes'>,
  lang: 'en' | 'ru'
): string {
  const parts: string[] = ['ZIP'];
  const size = formatAlbumAdditionalContentFileSize(meta.fileSizeBytes, lang);
  if (meta.photoCount != null && meta.photoCount > 0) {
    const photos =
      lang === 'ru'
        ? `${meta.photoCount} фото`
        : `${meta.photoCount} photo${meta.photoCount === 1 ? '' : 's'}`;
    parts.push(photos);
  }
  if (size) {
    parts.push(size);
  }
  return parts.join(' • ');
}

/** Minimal shape for download gating on the public album page (mirrors track playback gating). */
export type AdditionalContentDownloadGate = Pick<
  AlbumAdditionalContentMeta,
  'visibility' | 'downloadLocked'
>;

/**
 * Архив нельзя скачать без premium (downloadLocked / subscribers_only), как трек без src.
 * API передаёт эффективную visibility и downloadLocked после проверки подписки.
 */
export function isAdditionalContentDownloadBlocked(
  content: AdditionalContentDownloadGate | undefined
): boolean {
  if (!content) return true;
  if (content.downloadLocked === true) return true;
  if (content.downloadLocked === false) return false;
  const vis = normalizeAlbumAdditionalContentVisibility(content.visibility);
  return vis === 'subscribers_only';
}
