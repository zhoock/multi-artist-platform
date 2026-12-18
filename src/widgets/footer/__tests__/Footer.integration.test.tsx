import { describe, test, expect } from '@jest/globals';
import { screen, waitFor } from '@testing-library/react';
import { Footer } from '../ui/Footer';
import { renderWithProviders } from '@shared/lib/test-utils';
import { DEFAULT_SUPPORT_EMAIL } from '@shared/lib/supportEmail';

const uiDictionaryState = {
  en: {
    status: 'succeeded' as const,
    error: null,
    data: [
      {
        menu: {},
        buttons: {},
        titles: {
          support: 'Support',
        },
        links: {
          publicOffer: 'Public Offer',
          helpCenter: 'Help center',
        },
      },
    ],
    lastUpdated: Date.now(),
  },
  ru: {
    status: 'idle' as const,
    error: null,
    data: [],
    lastUpdated: null,
  },
};

function renderFooter(initialEntries: string[] = ['/?artist=test-artist']) {
  return renderWithProviders(<Footer />, {
    initialEntries,
    preloadedState: {
      lang: { current: 'en' },
      uiDictionary: uiDictionaryState,
      currentArtist: { publicSlug: 'test-artist' },
    },
  });
}

describe('Footer integration tests', () => {
  test('не отображает соцсети артиста в подвале', async () => {
    renderFooter();

    await waitFor(() => {
      expect(screen.getByText(/© 2026/i)).toBeInTheDocument();
    });

    expect(screen.queryByRole('link', { name: /instagram/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /youtube/i })).not.toBeInTheDocument();
  });

  test('должен отобразить копирайт', async () => {
    renderFooter();

    await waitFor(() => {
      expect(screen.getByText(/© 2026/i)).toBeInTheDocument();
    });
  });

  test('должен отобразить ссылку поддержки из UI словаря', async () => {
    renderFooter();

    const supportLink = await screen.findByRole('link', { name: /support/i });
    expect(supportLink).toBeInTheDocument();
    expect(supportLink).toHaveAttribute('href', `mailto:${DEFAULT_SUPPORT_EMAIL}`);
  });

  test('должен использовать fallback текст если UI словарь не загружен', async () => {
    renderWithProviders(<Footer />, {
      initialEntries: ['/?artist=test-artist'],
      preloadedState: {
        lang: { current: 'en' },
        uiDictionary: {
          en: {
            status: 'idle',
            error: null,
            data: [],
            lastUpdated: null,
          },
          ru: {
            status: 'idle',
            error: null,
            data: [],
            lastUpdated: null,
          },
        },
        currentArtist: { publicSlug: 'test-artist' },
      },
    });

    const supportLink = await screen.findByRole('link', { name: /поддержка/i });
    expect(supportLink).toBeInTheDocument();
  });

  test('должен отобразить ссылку на справочный центр', async () => {
    renderFooter();

    const helpLink = await screen.findByRole('link', { name: /help center/i });
    expect(helpLink).toHaveAttribute('href', '/en/help');
  });

  test('должен иметь role="contentinfo" для footer', async () => {
    const { container } = renderFooter();

    await waitFor(() => {
      expect(container.querySelector('footer[role="contentinfo"]')).toBeInTheDocument();
    });
  });
});
