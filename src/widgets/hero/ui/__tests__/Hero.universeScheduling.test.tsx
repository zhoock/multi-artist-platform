import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { waitFor } from '@testing-library/react';
import { Hero } from '../Hero';
import { renderWithProviders } from '@shared/lib/test-utils';

const loadUniverse3DModuleMock = jest.fn();
jest.mock('@/components/view/loadUniverse3DModule', () => ({
  loadUniverse3DModule: () => loadUniverse3DModuleMock(),
}));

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

const HERO_JPG = '/api/proxy-image?path=users/u1/hero/cover-1920.jpg';

describe('Hero artist hub — no Universe scheduling', () => {
  beforeEach(() => {
    loadUniverse3DModuleMock.mockClear();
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

    mockUseArtistPageBuilder.mockReturnValue({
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
      headerImages: [HERO_JPG],
      isHeaderImagesReady: true,
      albumDetailsReleaseGatePending: false,
      catalogReleaseGatePending: false,
      suppressPublishedArtistChrome: false,
      monetizationEnabled: false,
      paymentSurfaceReady: true,
    });
  });

  test('does not load Universe3D module on published artist hub', async () => {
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
    expect(loadUniverse3DModuleMock).not.toHaveBeenCalled();
  });
});
