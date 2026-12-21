import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { screen } from '@testing-library/react';
import { Hero } from '../Hero';
import { renderWithProviders } from '@shared/lib/test-utils';

const mockUseArtistPageBuilder = jest.fn();

jest.mock('@shared/lib/hooks/useArtistPageBuilder', () => ({
  useArtistPageBuilder: (slug: string) => mockUseArtistPageBuilder(slug),
}));

jest.mock('@shared/lib/hooks/useSiteArtistDisplayName', () => ({
  useSiteArtistDisplayName: jest.fn(() => ({
    displayName: 'Yaroslav',
    isLoading: false,
  })),
}));

jest.mock('@shared/ui/artistPageBuilder', () => {
  const actual = jest.requireActual<typeof import('@shared/ui/artistPageBuilder')>(
    '@shared/ui/artistPageBuilder'
  );
  return {
    ...actual,
    useArtistPageBuilderNav: () => ({ openDashboard: jest.fn() }),
  };
});

jest.mock('@shared/lib/publicArtistsCache', () => ({
  ensurePublicArtistsLoaded: jest.fn(() =>
    Promise.resolve([
      {
        name: 'Yaroslav',
        publicSlug: 'artist',
        genreCode: 'rock',
        userId: 'user-1',
      },
    ])
  ),
}));

const catalogState = {
  status: 'idle' as const,
  error: null,
  data: [],
  lastUpdated: null,
  fetchContextKey: null,
  artistMissing: false,
};

describe('Hero published artist hub cover builder', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: jest.fn((query: string) => ({
        matches: false,
        media: query,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        dispatchEvent: jest.fn(),
      })),
    });

    mockUseArtistPageBuilder.mockReturnValue({
      builderVisibility: { mode: 'active', canShowBlocks: true },
      isOwner: true,
      ownerContentLoaded: true,
      ownerHasPublicPageContent: true,
      hasPublicReleases: false,
      headerImages: [],
      monetizationEnabled: false,
      albumDetailsReleaseGatePending: false,
      catalogReleaseGatePending: false,
      suppressPublishedArtistChrome: false,
    });
  });

  test('shows band cover builder in photo hub when owner has page content but no header images', () => {
    mockUseArtistPageBuilder.mockReturnValue({
      builderVisibility: { mode: 'active', canShowBlocks: true },
      isOwner: true,
      ownerContentLoaded: true,
      ownerHasPublicPageContent: true,
      hasPublicReleases: false,
      headerImages: [],
      monetizationEnabled: false,
      albumDetailsReleaseGatePending: false,
      catalogReleaseGatePending: false,
      suppressPublishedArtistChrome: false,
    });
    renderWithProviders(<Hero />, {
      initialEntries: ['/?artist=artist'],
      preloadedState: {
        lang: { current: 'en' },
        currentArtist: { publicSlug: 'artist' },
        artistAlbumCatalog: catalogState,
      },
    });

    expect(document.querySelector('.hero--has-image-builder')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Upload' })).toBeInTheDocument();
    expect(screen.getByText('Band cover')).toBeInTheDocument();
    expect(document.querySelector('.hero__photo-placeholder')).toBeNull();
    expect(document.querySelector('.hero--artist-hub')).toBeTruthy();
  });

  test('uses same photo hub shell for pre-release owner with empty cover', () => {
    mockUseArtistPageBuilder.mockReturnValue({
      builderVisibility: { mode: 'active', canShowBlocks: true },
      isOwner: true,
      ownerContentLoaded: true,
      ownerHasPublicPageContent: false,
      hasPublicReleases: false,
      headerImages: [],
      monetizationEnabled: false,
      albumDetailsReleaseGatePending: false,
      catalogReleaseGatePending: false,
      suppressPublishedArtistChrome: false,
    });

    renderWithProviders(<Hero />, {
      initialEntries: ['/?artist=artist'],
      preloadedState: {
        lang: { current: 'en' },
        currentArtist: { publicSlug: 'artist' },
        artistAlbumCatalog: catalogState,
      },
    });

    expect(document.querySelector('.hero--artist-hub')).toBeTruthy();
    expect(document.querySelector('.hero--has-image-builder')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Upload' })).toBeInTheDocument();
  });
});
