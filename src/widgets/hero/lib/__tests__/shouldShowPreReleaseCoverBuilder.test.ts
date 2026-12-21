import { describe, expect, test } from '@jest/globals';
import { shouldShowPreReleaseCoverBuilder } from '../shouldShowPreReleaseCoverBuilder';

describe('shouldShowPreReleaseCoverBuilder', () => {
  const base = {
    hasArtistParam: true,
    showPublishedArtistHubHeadline: false,
    builderVisibility: { mode: 'active' as const, canShowBlocks: true },
    headerImages: [] as string[],
    isHeaderImagesReady: true,
  };

  test('true for owner pre-release without valid hero images', () => {
    expect(shouldShowPreReleaseCoverBuilder(base)).toBe(true);
  });

  test('false when published hub headline mode', () => {
    expect(
      shouldShowPreReleaseCoverBuilder({ ...base, showPublishedArtistHubHeadline: true })
    ).toBe(false);
  });

  test('shows builder while hero images load when cache is still empty', () => {
    expect(shouldShowPreReleaseCoverBuilder({ ...base, isHeaderImagesReady: false })).toBe(true);
  });

  test('waits for hero fetch when raw headerImages are present but not yet validated', () => {
    expect(
      shouldShowPreReleaseCoverBuilder({
        ...base,
        isHeaderImagesReady: false,
        headerImages: ['/api/proxy-image?path=users%2Fu%2Fhero%2Fx-1920.jpg'],
      })
    ).toBe(false);
  });
});
