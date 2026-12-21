import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { fireEvent, waitFor } from '@testing-library/react';
import { Hero } from '../Hero';
import { renderWithProviders } from '@shared/lib/test-utils';

const mockUseArtistPageBuilder = jest.fn();

jest.mock('@shared/lib/hooks/useArtistPageBuilder', () => ({
  useArtistPageBuilder: (slug: string) => mockUseArtistPageBuilder(slug),
}));

jest.mock('react-router-dom', () => {
  const actual = jest.requireActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => jest.fn() };
});

jest.mock('@shared/lib/hooks/useSiteArtistDisplayName', () => ({
  useSiteArtistDisplayName: jest.fn(() => ({
    displayName: 'Beatles',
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
  ensurePublicArtistsLoaded: jest.fn(() => Promise.resolve([])),
}));

const baseBuilder = {
  builderVisibility: { mode: 'hidden', canShowBlocks: false },
  isLoading: false,
  isOwner: false,
  ownerResolved: true,
  ownerContentLoaded: true,
  ownerStillNeedsOnboarding: false,
  hasPublicReleases: true,
  ownerHasPublicPageContent: true,
  showOnboarding: false,
  showOnboardingSkeleton: false,
  showVisitorUnderConstruction: false,
  showNotFound: false,
  showPublished: true,
  pageReady: true,
  showArtistPageSkeleton: false,
  showArtistPageSurfacePending: false,
  showArtistPageHeroPending: false,
  showArtistPageLayoutPending: false,
  isHeaderImagesReady: true,
  albumDetailsReleaseGatePending: false,
  catalogReleaseGatePending: false,
  suppressPublishedArtistChrome: false,
  monetizationEnabled: false,
  paymentSurfaceReady: true,
};

describe('Hero stale header images', () => {
  beforeEach(() => {
    class ResizeObserverMock {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    global.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: jest.fn(() => ({
        matches: false,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
      })),
    });
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      queueMicrotask(() => cb(0));
      return 1;
    });
  });

  test('empty header_images — hub placeholder, no canvas', async () => {
    mockUseArtistPageBuilder.mockReturnValue({
      ...baseBuilder,
      headerImages: [],
    });
    renderWithProviders(<Hero />, {
      initialEntries: ['/?artist=beatles'],
      preloadedState: {
        lang: { current: 'en' },
        currentArtist: { publicSlug: 'beatles' },
        artistAlbumCatalog: {
          status: 'idle',
          error: null,
          data: [],
          lastUpdated: null,
          fetchContextKey: null,
          artistMissing: false,
        },
      },
    });
    await waitFor(() => expect(document.querySelector('.hero--artist-hub')).toBeTruthy());
    expect(document.querySelector('.hero__photo-placeholder')).toBeTruthy();
    expect(document.querySelector('.hero__canvas')).toBeNull();
  });

  test('stale URLs — img error dismisses cover without canvas', async () => {
    mockUseArtistPageBuilder.mockReturnValue({
      ...baseBuilder,
      headerImages: ['/api/proxy-image?path=users/u1/hero/missing-1920.jpg'],
    });
    renderWithProviders(<Hero />, {
      initialEntries: ['/?artist=beatles'],
      preloadedState: {
        lang: { current: 'en' },
        currentArtist: { publicSlug: 'beatles' },
        artistAlbumCatalog: {
          status: 'idle',
          error: null,
          data: [],
          lastUpdated: null,
          fetchContextKey: null,
          artistMissing: false,
        },
      },
    });
    const pictures = Array.from(document.querySelectorAll('picture.hero__photo-picture'));
    const coverPicture = pictures.find((node) => !node.querySelector('.hero__photo-placeholder'));
    const img = coverPicture?.querySelector('img.hero__photo') as HTMLImageElement;
    await waitFor(() => expect(img).toBeTruthy());
    fireEvent.error(img);
    await waitFor(() => expect(document.querySelector('img.hero__photo')).toBeNull());
    expect(document.querySelector('.hero__canvas')).toBeNull();
  });
});
