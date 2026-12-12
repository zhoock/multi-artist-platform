import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { act, render } from '@testing-library/react';
import { Hero } from '../Hero';
import { renderWithProviders } from '@shared/lib/test-utils';

const navigateMock = jest.fn();
const mockUseArtistPageBuilder = jest.fn();

jest.mock('react-router-dom', () => {
  const actual = jest.requireActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});

jest.mock('@/components/view/loadUniverse3DModule', () => ({
  loadUniverse3DModule: jest.fn(() =>
    Promise.reject(new Error('Universe3D must not load on artist hub'))
  ),
}));

jest.mock('@shared/lib/hooks/useArtistPageBuilder', () => ({
  useArtistPageBuilder: (slug: string) => mockUseArtistPageBuilder(slug),
}));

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
    useArtistPageBuilderNav: () => ({
      openDashboard: jest.fn(),
    }),
  };
});

jest.mock('@shared/lib/publicArtistsCache', () => ({
  ensurePublicArtistsLoaded: () =>
    Promise.resolve([
      {
        name: 'Beatles',
        publicSlug: 'beatles',
        genreCode: 'rock',
        userId: 'user-1',
        headerImages: ['/api/proxy-image?path=users/u1/hero/cover-1920.jpg'],
      },
    ]),
}));

const artistAlbumCatalogState = {
  status: 'idle' as const,
  error: null,
  data: [],
  lastUpdated: null,
  fetchContextKey: null,
  artistMissing: false,
};

const HERO_JPG = '/api/proxy-image?path=users/u1/hero/cover-1920.jpg';

type MatchMediaListener = () => void;

function installMatchMedia(reducedMotion: boolean) {
  const listeners = new Set<MatchMediaListener>();
  const state = { reducedMotion };
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: jest.fn((query: string) => ({
      get matches() {
        return query.includes('prefers-reduced-motion') ? state.reducedMotion : false;
      },
      media: query,
      addEventListener: (_event: string, listener: MatchMediaListener) => {
        listeners.add(listener);
      },
      removeEventListener: (_event: string, listener: MatchMediaListener) => {
        listeners.delete(listener);
      },
      dispatchEvent: jest.fn(),
    })),
  });
  return {
    setReducedMotion(next: boolean) {
      state.reducedMotion = next;
      listeners.forEach((listener) => listener());
    },
  };
}

function renderPublishedHero() {
  renderWithProviders(<Hero />, {
    initialEntries: ['/?artist=beatles'],
    preloadedState: {
      lang: { current: 'en' },
      currentArtist: { publicSlug: 'beatles' },
      artistAlbumCatalog: artistAlbumCatalogState,
    },
  });
}

function completeHeroCoverPaint() {
  const img = document.querySelector('img.hero__photo') as HTMLImageElement | null;
  expect(img).toBeTruthy();
  Object.defineProperty(img!, 'complete', { configurable: true, value: true });
  Object.defineProperty(img!, 'naturalWidth', { configurable: true, value: 1920 });
  img!.dispatchEvent(new Event('load'));
}

describe('Hero artist hub and prefers-reduced-motion', () => {
  beforeEach(() => {
    navigateMock.mockReset();
    installMatchMedia(false);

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

    class ResizeObserverMock {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    global.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;

    jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      queueMicrotask(() => cb(0));
      return 1;
    });
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);

    if (typeof HTMLImageElement.prototype.decode !== 'function') {
      Object.defineProperty(HTMLImageElement.prototype, 'decode', {
        configurable: true,
        value: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
      });
    } else {
      jest.spyOn(HTMLImageElement.prototype, 'decode').mockResolvedValue(undefined);
    }
  });

  test('published artist hub renders full-bleed photo without canvas', async () => {
    renderPublishedHero();
    completeHeroCoverPaint();

    expect(document.querySelector('.hero--artist-hub')).toBeTruthy();
    expect(document.querySelector('.hero__canvas')).toBeNull();
    expect(document.querySelector('img.hero__photo')).toBeTruthy();
    expect(document.querySelector('.hero__photo-plate')).toBeTruthy();
  });

  test('prefers-reduced-motion: scroll effects stay at zero', async () => {
    installMatchMedia(true);
    renderPublishedHero();
    completeHeroCoverPaint();

    const plate = document.querySelector('.hero__photo-plate') as HTMLElement;
    expect(plate).toBeTruthy();

    await act(async () => {
      Object.defineProperty(window, 'scrollY', { value: 200, writable: true, configurable: true });
      window.dispatchEvent(new Event('scroll'));
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    expect(plate.style.getPropertyValue('--hero-parallax-y')).toBe('0px');
    expect(plate.style.getPropertyValue('--hero-blur')).toBe('0px');
  });
});
