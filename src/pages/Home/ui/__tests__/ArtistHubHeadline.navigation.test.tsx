import { describe, test, expect, jest, beforeEach } from '@jest/globals';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import { ArtistHubHeadline } from '../ArtistHubHeadline';
import { renderWithProviders } from '@shared/lib/test-utils';
import { UNIVERSE_FOCUS_ARTIST_STORAGE_KEY } from '@/components/view/universe3dConstants';

const navigateMock = jest.fn();

jest.mock('react-router-dom', () => {
  const actual = jest.requireActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});

const baseBuilderAccess = {
  builderVisibility: { mode: 'hidden' as const, canShowBlocks: false },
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
  albumsSurfaceReady: true,
  showArtistPageSkeleton: false,
  showArtistPageSurfacePending: false,
  showArtistPageHeroPending: false,
  showArtistPageLayoutPending: false,
  headerImages: [] as string[],
  isHeaderImagesReady: true,
  albumDetailsReleaseGatePending: false,
  catalogReleaseGatePending: false,
  suppressPublishedArtistChrome: false,
  monetizationEnabled: false,
  paymentSurfaceReady: true,
};

jest.mock('@shared/lib/hooks/useArtistPageBuilder', () => ({
  useArtistPageBuilder: jest.fn(() => baseBuilderAccess),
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

import { useArtistPageBuilder } from '@shared/lib/hooks/useArtistPageBuilder';

jest.mock('@shared/lib/hooks/useSiteArtistDisplayName', () => ({
  useSiteArtistDisplayName: jest.fn(() => ({
    displayName: 'Beatles',
    isLoading: false,
  })),
}));

jest.mock('@shared/lib/publicArtistsCache', () => ({
  ensurePublicArtistsLoaded: jest.fn(() =>
    Promise.resolve([
      {
        name: 'Beatles',
        publicSlug: 'beatles',
        genreCode: 'rock',
        userId: 'user-1',
      },
    ])
  ),
}));

const artistAlbumCatalogState = {
  status: 'idle' as const,
  error: null,
  data: [],
  lastUpdated: null,
  fetchContextKey: null,
  artistMissing: false,
};

describe('ArtistHubHeadline', () => {
  beforeEach(() => {
    navigateMock.mockReset();
    sessionStorage.clear();
    jest.mocked(useArtistPageBuilder).mockReturnValue(baseBuilderAccess);
  });

  test('click title navigates home and stores universe focus', async () => {
    renderWithProviders(<ArtistHubHeadline />, {
      initialEntries: ['/?artist=beatles'],
      preloadedState: {
        lang: { current: 'en' },
        currentArtist: { publicSlug: 'beatles' },
        artistAlbumCatalog: artistAlbumCatalogState,
      },
    });

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Beatles' })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Beatles' }));

    expect(sessionStorage.getItem(UNIVERSE_FOCUS_ARTIST_STORAGE_KEY)).toBe('beatles');
    expect(navigateMock).toHaveBeenCalledWith('/en');
  });

  test('shows connect payments CTA in headline slot when monetization is disconnected', () => {
    jest.mocked(useArtistPageBuilder).mockReturnValue({
      ...baseBuilderAccess,
      builderVisibility: { mode: 'active' as const, canShowBlocks: true },
      monetizationEnabled: false,
      paymentSurfaceReady: true,
    });

    renderWithProviders(<ArtistHubHeadline />, {
      initialEntries: ['/?artist=beatles'],
      preloadedState: {
        lang: { current: 'ru' },
        currentArtist: { publicSlug: 'beatles' },
        artistAlbumCatalog: artistAlbumCatalogState,
        uiDictionary: {
          ru: {
            status: 'succeeded',
            error: null,
            data: [
              {
                artistPageBuilder: {
                  payment: { text: 'Подключите приём платежей', cta: 'Настроить платежи' },
                },
              },
            ],
            lastUpdated: Date.now(),
          },
          en: { status: 'idle', error: null, data: [], lastUpdated: null },
        },
      } as never,
    });

    expect(screen.getByText('Подключите приём платежей')).toBeInTheDocument();
  });

  test('does not show connect payments CTA while payment status is unresolved', () => {
    jest.mocked(useArtistPageBuilder).mockReturnValue({
      ...baseBuilderAccess,
      builderVisibility: { mode: 'active' as const, canShowBlocks: true },
      monetizationEnabled: false,
      paymentSurfaceReady: false,
    });

    renderWithProviders(<ArtistHubHeadline />, {
      initialEntries: ['/?artist=beatles'],
      preloadedState: {
        lang: { current: 'en' },
        currentArtist: { publicSlug: 'beatles' },
        artistAlbumCatalog: artistAlbumCatalogState,
      },
    });

    expect(
      screen.queryByText(/Подключите приём платежей|Connect payments/i)
    ).not.toBeInTheDocument();
  });
});
