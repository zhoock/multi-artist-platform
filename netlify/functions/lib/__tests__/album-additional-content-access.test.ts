import { describe, expect, test } from '@jest/globals';

import {
  canDownloadAlbumAdditionalContent,
  canIncludeAlbumAdditionalContentInOwnedAlbumDownload,
  isAdditionalContentDownloadLockedForViewer,
} from '../album-additional-content-access';

describe('album-additional-content-access', () => {
  test('hidden archive is not downloadable by visitors', () => {
    expect(
      canDownloadAlbumAdditionalContent({
        visibility: 'hidden',
        viewerUserId: 'viewer',
        ownerUserId: 'owner',
        hasPremiumAccess: false,
        monetizationEnabled: true,
      })
    ).toBe(false);
  });

  test('owner can download hidden archive', () => {
    expect(
      canDownloadAlbumAdditionalContent({
        visibility: 'hidden',
        viewerUserId: 'owner',
        ownerUserId: 'owner',
        hasPremiumAccess: false,
        monetizationEnabled: true,
      })
    ).toBe(true);
  });

  test('subscribers_only requires premium when monetization is on', () => {
    expect(
      canDownloadAlbumAdditionalContent({
        visibility: 'subscribers_only',
        viewerUserId: 'fan',
        ownerUserId: 'owner',
        hasPremiumAccess: false,
        monetizationEnabled: true,
      })
    ).toBe(false);
    expect(
      canDownloadAlbumAdditionalContent({
        visibility: 'subscribers_only',
        viewerUserId: 'fan',
        ownerUserId: 'owner',
        hasPremiumAccess: true,
        monetizationEnabled: true,
      })
    ).toBe(true);
  });

  test('subscribers_only is public download when monetization is off', () => {
    expect(
      canDownloadAlbumAdditionalContent({
        visibility: 'subscribers_only',
        viewerUserId: null,
        ownerUserId: 'owner',
        hasPremiumAccess: false,
        monetizationEnabled: false,
      })
    ).toBe(true);
  });

  test('owned album download includes public and subscribers_only archives', () => {
    expect(canIncludeAlbumAdditionalContentInOwnedAlbumDownload('public')).toBe(true);
    expect(canIncludeAlbumAdditionalContentInOwnedAlbumDownload('subscribers_only')).toBe(true);
  });

  test('owned album download excludes hidden archives', () => {
    expect(canIncludeAlbumAdditionalContentInOwnedAlbumDownload('hidden')).toBe(false);
  });

  test('downloadLocked flag matches premium gate', () => {
    expect(
      isAdditionalContentDownloadLockedForViewer({
        visibility: 'subscribers_only',
        hasPremiumAccess: false,
        monetizationEnabled: true,
      })
    ).toBe(true);
    expect(
      isAdditionalContentDownloadLockedForViewer({
        visibility: 'subscribers_only',
        hasPremiumAccess: true,
        monetizationEnabled: true,
      })
    ).toBe(false);
  });
});
