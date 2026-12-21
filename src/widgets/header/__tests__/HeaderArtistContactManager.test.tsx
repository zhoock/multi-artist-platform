/// <reference types="@testing-library/jest-dom" />
import { describe, test, expect, jest, beforeEach } from '@jest/globals';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HeaderArtistContactManager } from '../ui/HeaderArtistContactManager';
import { renderWithProviders } from '@shared/lib/test-utils';
import type { IInterface } from '@models';
import type { ArtistPageBuilderVisibility } from '@shared/lib/artistPageBuilder';
import type { UiDictionaryState } from '@shared/model/uiDictionary/types';

type ArtistPageBuilderMockReturn = {
  builderVisibility: ArtistPageBuilderVisibility;
  isOwner: boolean;
};

const fetchPublicArtistUserProfile = jest.fn<
  () => Promise<{
    managerTelegramUrl: string | null;
    managerEmail: string | null;
  } | null>
>();

jest.mock('@shared/lib/publicArtistUserProfile', () => ({
  fetchPublicArtistUserProfile: () => fetchPublicArtistUserProfile(),
}));

const useArtistPageBuilderMock = jest.fn<() => ArtistPageBuilderMockReturn>(() => ({
  builderVisibility: { canShowBlocks: false, mode: 'hidden' },
  isOwner: false,
}));

jest.mock('@shared/lib/hooks/useArtistPageBuilder', () => ({
  useArtistPageBuilder: () => useArtistPageBuilderMock(),
}));

const ruUiDictionary: IInterface = {
  menu: {},
  buttons: {},
  titles: {},
  header: {
    signIn: 'Войти',
    openProfile: 'Мой профиль',
    contactManager: { ariaLabel: 'Контакт менеджера' },
  },
  artistContactManager: {
    linkLabel: 'Связаться с менеджером',
    title: 'Связаться с менеджером',
    description: 'Описание',
    telegram: 'Telegram',
    email: 'Email',
    emailCopied: 'Email скопирован',
    openTelegram: 'Открыть Telegram',
    copyEmail: 'Скопировать email',
  },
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

describe('HeaderArtistContactManager', () => {
  beforeEach(() => {
    fetchPublicArtistUserProfile.mockReset();
    fetchPublicArtistUserProfile.mockResolvedValue({
      managerTelegramUrl: null,
      managerEmail: null,
    });
    useArtistPageBuilderMock.mockReset();
    useArtistPageBuilderMock.mockReturnValue({
      builderVisibility: { canShowBlocks: false, mode: 'hidden' },
      isOwner: false,
    });
  });

  test('скрывает кнопку без контактов менеджера', async () => {
    renderWithProviders(<HeaderArtistContactManager />, {
      initialEntries: ['/?artist=test-artist'],
      preloadedState: {
        lang: { current: 'ru' },
        uiDictionary: uiDictionaryState,
      },
    });

    await waitFor(() => {
      expect(fetchPublicArtistUserProfile).toHaveBeenCalled();
    });

    expect(screen.queryByRole('button', { name: 'Контакт менеджера' })).not.toBeInTheDocument();
  });

  test('открывает модалку при наличии контактов', async () => {
    const user = userEvent.setup();
    fetchPublicArtistUserProfile.mockResolvedValue({
      managerTelegramUrl: 'https://t.me/manager',
      managerEmail: 'manager@test.com',
    });

    renderWithProviders(<HeaderArtistContactManager />, {
      initialEntries: ['/?artist=test-artist'],
      preloadedState: {
        lang: { current: 'ru' },
        uiDictionary: uiDictionaryState,
      },
    });

    const trigger = await screen.findByRole('button', { name: 'Контакт менеджера' });
    await user.click(trigger);

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Связаться с менеджером')).toBeInTheDocument();
  });

  test('показывает конверт владельцу-конструктору без контактов и блок в модалке', async () => {
    const user = userEvent.setup();
    useArtistPageBuilderMock.mockReturnValue({
      builderVisibility: { canShowBlocks: true, mode: 'active' },
      isOwner: true,
    });

    renderWithProviders(<HeaderArtistContactManager />, {
      initialEntries: ['/?artist=test-artist'],
      preloadedState: {
        lang: { current: 'ru' },
        uiDictionary: uiDictionaryState,
      },
    });

    const trigger = await screen.findByRole('button', { name: 'Контакт менеджера' });
    await user.click(trigger);

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /set up manager contacts/i })).toBeInTheDocument();
  });

  test('не рендерится вне страницы артиста', () => {
    renderWithProviders(<HeaderArtistContactManager />, {
      initialEntries: ['/en/help'],
      preloadedState: {
        lang: { current: 'ru' },
        uiDictionary: uiDictionaryState,
      },
    });

    expect(screen.queryByRole('button', { name: 'Контакт менеджера' })).not.toBeInTheDocument();
    expect(fetchPublicArtistUserProfile).not.toHaveBeenCalled();
  });
});
