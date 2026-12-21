import { describe, test, expect, jest, beforeEach } from '@jest/globals';
import { screen } from '@testing-library/react';
import { ArtistPageBuilderPaymentCta } from '../ArtistPageBuilderPaymentCta';
import { renderWithProviders } from '@shared/lib/test-utils';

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

describe('ArtistPageBuilderPaymentCta', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('renders localized connect payments label', () => {
    renderWithProviders(<ArtistPageBuilderPaymentCta />, {
      preloadedState: {
        lang: { current: 'ru' },
        uiDictionary: {
          ru: {
            status: 'succeeded',
            error: null,
            data: [
              {
                artistPageBuilder: {
                  payment: {
                    text: 'Подключите приём платежей',
                    cta: 'Настроить платежи',
                  },
                },
              },
            ],
            lastUpdated: Date.now(),
          },
          en: {
            status: 'idle',
            error: null,
            data: [],
            lastUpdated: null,
          },
        },
      } as never,
    });

    expect(screen.getByText('Подключите приём платежей')).toBeInTheDocument();
  });
});
