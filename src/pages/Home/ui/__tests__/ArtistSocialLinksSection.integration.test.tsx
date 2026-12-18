import { describe, test, expect, jest, beforeEach } from '@jest/globals';
import { screen, waitFor } from '@testing-library/react';
import { ArtistSocialLinksSection } from '../ArtistSocialLinksSection';
import { renderWithProviders } from '@shared/lib/test-utils';
import type { ArtistPageBuilderVisibility } from '@shared/lib/artistPageBuilder';
import type { UiDictionaryState } from '@shared/model/uiDictionary/types';
import type { IInterface } from '@models';

const loadSocialLinksFromDatabase =
  jest.fn<(options?: Record<string, unknown>) => Promise<Record<string, string>>>();

type ArtistPageBuilderMockReturn = {
  builderVisibility: ArtistPageBuilderVisibility;
  isOwner: boolean;
  monetizationEnabled: boolean;
  showArtistPageSkeleton: boolean;
};

const useArtistPageBuilderMock = jest.fn<() => ArtistPageBuilderMockReturn>(() => ({
  builderVisibility: { canShowBlocks: false, mode: 'hidden' },
  isOwner: false,
  monetizationEnabled: false,
  showArtistPageSkeleton: false,
}));

jest.mock('@entities/user/lib', () => ({
  loadSocialLinksFromDatabase: (options?: Record<string, unknown>) =>
    loadSocialLinksFromDatabase(options),
  loadTheBandFromDatabase: jest.fn(() => Promise.resolve(null)),
  loadHeaderImagesFromDatabase: jest.fn(() => Promise.resolve([])),
}));

jest.mock('@shared/lib/hooks/useArtistPageBuilder', () => ({
  useArtistPageBuilder: () => useArtistPageBuilderMock(),
}));

const ruUiDictionary: IInterface = {
  menu: {},
  buttons: {},
  titles: {},
};

const uiDictionaryState: UiDictionaryState = {
  ru: {
    status: 'succeeded',
    error: null,
    data: [ruUiDictionary],
    lastUpdated: Date.now(),
  },
  en: {
    status: 'idle',
    error: null,
    data: [],
    lastUpdated: null,
  },
};

function renderSocialSection(initialEntries: string[] = ['/?artist=test-artist']) {
  return renderWithProviders(<ArtistSocialLinksSection />, {
    initialEntries,
    preloadedState: {
      lang: { current: 'ru' },
      uiDictionary: uiDictionaryState,
      currentArtist: { publicSlug: 'test-artist' },
    },
  });
}

describe('ArtistSocialLinksSection integration tests', () => {
  beforeEach(() => {
    loadSocialLinksFromDatabase.mockReset();
    useArtistPageBuilderMock.mockReset();
    useArtistPageBuilderMock.mockReturnValue({
      builderVisibility: { canShowBlocks: false, mode: 'hidden' },
      isOwner: false,
      monetizationEnabled: false,
      showArtistPageSkeleton: false,
    });
    loadSocialLinksFromDatabase.mockResolvedValue({});
  });

  test('не показывает блок без ссылок и без конструктора', async () => {
    renderSocialSection();

    await waitFor(() => {
      expect(loadSocialLinksFromDatabase).toHaveBeenCalled();
    });

    expect(document.getElementById('artist-social-links')).not.toBeInTheDocument();
  });

  test('показывает кнопки соцсетей в стиле service-buttons', async () => {
    loadSocialLinksFromDatabase.mockResolvedValue({
      instagram: 'https://www.instagram.com/test-artist/',
    });

    renderSocialSection();

    await waitFor(() => {
      expect(document.getElementById('artist-social-links')).toBeInTheDocument();
    });

    const instagramLink = screen.getByRole('link', { name: /instagram/i });
    expect(instagramLink).toHaveClass('service-buttons__link', 'icon-instagram');
    expect(instagramLink).toHaveAttribute('href', 'https://www.instagram.com/test-artist/');
    expect(instagramLink).toHaveAttribute('target', '_blank');
    expect(document.querySelector('.service-buttons__list--artist-social')).toBeTruthy();
  });

  test('не рендерится без контекста артиста', () => {
    renderWithProviders(<ArtistSocialLinksSection />, {
      initialEntries: ['/'],
      preloadedState: {
        lang: { current: 'ru' },
        uiDictionary: uiDictionaryState,
        currentArtist: { publicSlug: null },
      },
    });

    expect(document.getElementById('artist-social-links')).not.toBeInTheDocument();
    expect(loadSocialLinksFromDatabase).not.toHaveBeenCalled();
  });
});
