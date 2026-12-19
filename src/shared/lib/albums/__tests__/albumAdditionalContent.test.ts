import {
  buildAlbumAdditionalContentStagingPath,
  buildAlbumAdditionalContentStoragePath,
  ALBUM_ADDITIONAL_CONTENT_MAX_BYTES,
  isAllowedAlbumAdditionalContentDeclaredSize,
  formatAlbumAdditionalContentMetaLine,
  isZipUploadFile,
  normalizeAlbumAdditionalContentVisibility,
  isAdditionalContentDownloadBlocked,
} from '../albumAdditionalContent';

describe('albumAdditionalContent', () => {
  it('builds storage path under owner album folder', () => {
    expect(buildAlbumAdditionalContentStoragePath('user-uuid', 'rubber-soul')).toBe(
      'users/user-uuid/albums/rubber-soul/additional-content/archive.zip'
    );
  });

  it('exposes 50 MiB byte limit', () => {
    expect(ALBUM_ADDITIONAL_CONTENT_MAX_BYTES).toBe(52_428_800);
  });

  it('validates declared upload sizes including exact 50 MiB', () => {
    expect(isAllowedAlbumAdditionalContentDeclaredSize(ALBUM_ADDITIONAL_CONTENT_MAX_BYTES)).toBe(
      true
    );
    expect(
      isAllowedAlbumAdditionalContentDeclaredSize(ALBUM_ADDITIONAL_CONTENT_MAX_BYTES + 1)
    ).toBe(false);
    expect(isAllowedAlbumAdditionalContentDeclaredSize(1024)).toBe(true);
  });

  it('builds staging path for uploads', () => {
    expect(buildAlbumAdditionalContentStagingPath('user-uuid', 'rubber-soul')).toBe(
      'users/user-uuid/albums/rubber-soul/additional-content/staging.zip'
    );
  });

  it('normalizes visibility', () => {
    expect(normalizeAlbumAdditionalContentVisibility('hidden')).toBe('hidden');
    expect(normalizeAlbumAdditionalContentVisibility('public')).toBe('public');
    expect(normalizeAlbumAdditionalContentVisibility('subscribers_only')).toBe('subscribers_only');
    expect(normalizeAlbumAdditionalContentVisibility('other')).toBe('public');
  });

  it('detects zip files', () => {
    expect(isZipUploadFile(new File(['x'], 'bundle.zip', { type: 'application/zip' }))).toBe(true);
    expect(isZipUploadFile(new File(['x'], 'bundle.txt', { type: 'text/plain' }))).toBe(false);
  });

  it('gates download like subscriber tracks (visibility + downloadLocked)', () => {
    expect(
      isAdditionalContentDownloadBlocked({
        visibility: 'subscribers_only',
        downloadLocked: true,
      })
    ).toBe(true);
    expect(
      isAdditionalContentDownloadBlocked({
        visibility: 'subscribers_only',
        downloadLocked: false,
      })
    ).toBe(false);
    expect(
      isAdditionalContentDownloadBlocked({
        visibility: 'subscribers_only',
      })
    ).toBe(true);
    expect(
      isAdditionalContentDownloadBlocked({
        visibility: 'public',
      })
    ).toBe(false);
  });

  it('formats meta line', () => {
    expect(
      formatAlbumAdditionalContentMetaLine({ photoCount: 24, fileSizeBytes: 25769803 }, 'en')
    ).toBe('ZIP • 24 photos • 24.6 MB');
  });
});
