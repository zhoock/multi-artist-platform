/**
 * UI tests for the collection gift-card flow.
 * Recipient fixtures live only in this test file and stand in for future server search.
 */

import React from 'react';
import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react';

import { renderWithProviders } from '@shared/lib/test-utils';
import { ToastProvider } from '@shared/lib/toast/ToastProvider';
import { PremiumSubscriptionProvider } from '@features/premiumSubscription';
import { resetToastStoreForTests } from '@shared/lib/toast/toastStore';
import { EMPTY_BILLING_SNAPSHOT, type BillingSnapshot } from '@shared/api/billing';
import { MyArchiveContent } from '../MyArchiveContent';
import {
  CollectionGiftApiError,
  type CollectionGiftRecipient,
} from '../lib/collectionGiftRecipientSearch';

const getMyArchiveMock = jest.fn<() => Promise<unknown>>();
const searchCollectionGiftRecipientsMock =
  jest.fn<
    (params: {
      query: string;
      artistUserId?: string;
      excludeUserId?: string | null;
    }) => Promise<{ items: CollectionGiftRecipient[]; nextCursor: string | null }>
  >();
const sendCollectionCardGiftMock = jest.fn<
  (params: { recipientUserId: string; artistUserId: string; idempotencyKey: string }) => Promise<{
    giftId: string;
    artistUserId: string;
    recipientUserId: string;
    createdAt: string;
    idempotentReplay: boolean;
  }>
>();

jest.mock('@shared/api/archive', () => ({
  getMyArchive: () => getMyArchiveMock(),
  removeArtistFromArchiveApi: jest.fn(),
  activateArchiveArtistsApi: jest.fn(),
  ArchiveApiError: class ArchiveApiError extends Error {},
}));

jest.mock('@shared/lib/archiveAccessModal', () => ({
  useArchiveAccessModal: () => ({
    open: jest.fn(),
    close: jest.fn(),
    openFromIntentResume: jest.fn(),
    requestAccess: jest.fn(),
    startCheckout: jest.fn(),
  }),
}));

jest.mock('@shared/lib/subscription/isSubscriptionAutoRenewClientEnabled', () => ({
  isSubscriptionAutoRenewClientEnabled: () => true,
}));

jest.mock('@shared/lib/auth', () => ({
  getToken: () => 'test-token',
  AUTH_SESSION_CHANGED_EVENT: 'auth:session-changed',
}));

jest.mock('@shared/lib/hooks/useAuthSessionUser', () => ({
  useAuthSessionUser: () => ({
    id: 'sender-1',
    email: 'sender@example.com',
    name: 'Sender',
  }),
}));

jest.mock('../lib/collectionGiftRecipientSearch', () => {
  const actual = jest.requireActual('../lib/collectionGiftRecipientSearch') as Record<
    string,
    unknown
  >;
  return {
    ...actual,
    searchCollectionGiftRecipients: (params: {
      query: string;
      artistUserId?: string;
      excludeUserId?: string | null;
    }) => searchCollectionGiftRecipientsMock(params),
    sendCollectionCardGift: (params: {
      recipientUserId: string;
      artistUserId: string;
      idempotencyKey: string;
    }) => sendCollectionCardGiftMock(params),
  };
});

function billingActive(): BillingSnapshot {
  return {
    ...EMPTY_BILLING_SNAPSHOT,
    status: 'active',
    plan: 'explorer',
    slotsLimit: 1,
    expiresAt: '2026-08-03T12:00:00.000Z',
    nextChargeAt: '2026-08-03T12:00:00.000Z',
    autoRenewEnabled: true,
    hasPremiumAccess: true,
    hasSavedPaymentMethod: true,
    paymentMethodTitle: 'Visa •••• 4242',
  };
}

function archivePayload() {
  return {
    isPremium: true,
    slotsUsed: 1,
    slotsLimit: 1,
    inactiveCount: 0,
    subscriptionExpiresAt: '2026-08-03T12:00:00.000Z',
    billing: billingActive(),
    artists: [
      {
        id: 'a1',
        artistUserId: 'a1',
        name: 'Beatles',
        slug: 'beatles',
        genreCode: 'rock',
        genreLabel: { en: 'Rock', ru: 'Рок' },
        cover: null,
        addedAt: '2026-01-01',
        isActive: true,
        isLocked: false,
        lockedUntil: null,
      },
    ],
  };
}

const maria: CollectionGiftRecipient = {
  userId: 'user-maria',
  name: 'Maria',
  nickname: 'maria',
  avatarUrl: null,
  hasActiveSubscription: true,
  alreadyHasArtistCard: false,
};

const mariaHasCard: CollectionGiftRecipient = {
  userId: 'user-maria-owned',
  name: 'Maria Owned',
  nickname: 'maria-owned',
  avatarUrl: null,
  hasActiveSubscription: true,
  alreadyHasArtistCard: true,
};

const sender: CollectionGiftRecipient = {
  userId: 'sender-1',
  name: 'Sender',
  nickname: 'sender',
  avatarUrl: null,
  hasActiveSubscription: true,
  alreadyHasArtistCard: false,
};

const inactive: CollectionGiftRecipient = {
  userId: 'user-inactive',
  name: 'Inactive Maria',
  nickname: 'maria-off',
  avatarUrl: null,
  hasActiveSubscription: false,
  alreadyHasArtistCard: false,
};

function renderMyArchive() {
  return renderWithProviders(
    <PremiumSubscriptionProvider>
      <ToastProvider>
        <MyArchiveContent active />
      </ToastProvider>
    </PremiumSubscriptionProvider>
  );
}

async function openGiftSearch() {
  await waitFor(() => {
    expect(screen.getByText('Beatles')).toBeTruthy();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Artist actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Gift card' }));
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Gift card' })).toBeTruthy();
    expect(
      document.querySelector('.collection__artist-card-wrap--exchange-preview-compact')
    ).toBeTruthy();
  });
}

async function searchFor(query: string) {
  fireEvent.change(
    screen.getByRole('searchbox', { name: 'Search recipient by name or nickname' }),
    {
      target: { value: query },
    }
  );
}

describe('MyArchiveContent gift flow', () => {
  beforeEach(() => {
    getMyArchiveMock.mockReset();
    searchCollectionGiftRecipientsMock.mockReset();
    sendCollectionCardGiftMock.mockReset();
    resetToastStoreForTests();
    getMyArchiveMock.mockResolvedValue(archivePayload());
    searchCollectionGiftRecipientsMock.mockResolvedValue({ items: [], nextCursor: null });
    sendCollectionCardGiftMock.mockResolvedValue({
      giftId: 'gift-1',
      artistUserId: 'a1',
      recipientUserId: 'user-maria',
      createdAt: '2026-12-25T10:00:00.000Z',
      idempotentReplay: false,
    });
  });

  test('opens recipient search in the collection workspace and keeps send disabled', async () => {
    renderMyArchive();
    await openGiftSearch();

    expect(screen.getByText('You are gifting this card')).toBeTruthy();
    expect(screen.getByPlaceholderText('Search by name or nickname')).toBeTruthy();
    expect(screen.getByText('Who should receive the gift?')).toBeTruthy();
    expect(screen.queryByText('Choose a user with an active subscription.')).toBeNull();
    expect(screen.queryByText('Find a user')).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByRole('button', { name: 'Send gift' })).toBeDisabled();
  });

  test('clears recipient search with the Lucide clear control', async () => {
    renderMyArchive();
    await openGiftSearch();
    const searchbox = screen.getByRole('searchbox', {
      name: 'Search recipient by name or nickname',
    }) as HTMLInputElement;
    fireEvent.change(searchbox, { target: { value: 'maria' } });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Clear search' })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(searchbox.value).toBe('');
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
  });

  test('shows no-results state and returns to the collection from search', async () => {
    renderMyArchive();
    await openGiftSearch();
    await searchFor('nobody');

    await waitFor(() => {
      expect(screen.getByText('No users found')).toBeTruthy();
    });
    expect(screen.getByRole('button', { name: 'Send gift' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Gift card' }));
    await waitFor(() => {
      expect(screen.getByText('Beatles')).toBeTruthy();
    });
    expect(screen.queryByRole('button', { name: 'Gift card' })).toBeNull();
  });

  test('selects one subscribed recipient and completes the gift UI flow', async () => {
    searchCollectionGiftRecipientsMock.mockResolvedValue({
      items: [sender, inactive, maria],
      nextCursor: null,
    });

    renderMyArchive();
    await openGiftSearch();
    await searchFor('maria');

    await waitFor(() => {
      expect(screen.getByRole('radio', { name: /Maria/ })).toBeTruthy();
    });
    expect(screen.queryByText('Sender')).toBeNull();
    expect(screen.queryByText('Inactive Maria')).toBeNull();
    expect(screen.getByRole('button', { name: 'Send gift' })).toBeDisabled();

    fireEvent.click(screen.getByRole('radio', { name: /Maria/ }));
    expect(screen.getByRole('button', { name: 'Send gift' })).not.toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Send gift' }));
    await waitFor(() => {
      expect(screen.getByText('Gift sent')).toBeTruthy();
    });
    expect(sendCollectionCardGiftMock).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientUserId: 'user-maria',
        artistUserId: 'a1',
      })
    );
    expect(screen.getByText('The “Beatles” card was sent to Maria (@maria).')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Back to collection' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Artist actions' })).toBeTruthy();
    });
    expect(screen.getByText('Beatles')).toBeTruthy();
  });

  test('shows unavailable recipient with tooltip and blocks selection', async () => {
    searchCollectionGiftRecipientsMock.mockResolvedValue({
      items: [mariaHasCard, maria],
      nextCursor: null,
    });

    renderMyArchive();
    await openGiftSearch();
    await searchFor('maria');

    await waitFor(() => {
      expect(screen.getByText('Already has the card')).toBeTruthy();
    });
    expect(screen.getByText('Maria Owned')).toBeTruthy();
    expect(screen.getByRole('radio', { name: /^Maria @maria$/ })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: /Maria Owned/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Send gift' })).toBeDisabled();

    fireEvent.click(screen.getByText('Maria Owned'));
    expect(screen.getByRole('button', { name: 'Send gift' })).toBeDisabled();

    const infoButton = screen.getByRole('button', {
      name: 'This user already has a card for this artist',
    });
    fireEvent.mouseEnter(infoButton);
    await waitFor(() => {
      expect(screen.getByRole('tooltip')).toHaveTextContent(
        'This user already has a card for this artist'
      );
    });

    fireEvent.click(screen.getByRole('radio', { name: /^Maria @maria$/ }));
    expect(screen.getByRole('button', { name: 'Send gift' })).not.toBeDisabled();
  });

  test('shows send error when server rejects a duplicate gift', async () => {
    searchCollectionGiftRecipientsMock.mockResolvedValue({
      items: [maria],
      nextCursor: null,
    });
    sendCollectionCardGiftMock.mockRejectedValue(
      new CollectionGiftApiError('duplicate', 'GIFT_RECIPIENT_ALREADY_HAS_CARD', 409)
    );

    renderMyArchive();
    await openGiftSearch();
    await searchFor('maria');
    await waitFor(() => {
      expect(screen.getByRole('radio', { name: /Maria/ })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('radio', { name: /Maria/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Send gift' }));

    await waitFor(() => {
      expect(screen.getByText('This user already has a card for this artist')).toBeTruthy();
    });
    expect(screen.queryByText('Gift sent')).toBeNull();
  });

  test('shows send error on the search step', async () => {
    searchCollectionGiftRecipientsMock.mockResolvedValue({
      items: [maria],
      nextCursor: null,
    });
    sendCollectionCardGiftMock.mockRejectedValue(new Error('network'));

    renderMyArchive();
    await openGiftSearch();
    await searchFor('maria');
    await waitFor(() => {
      expect(screen.getByRole('radio', { name: /Maria/ })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('radio', { name: /Maria/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Send gift' }));

    await waitFor(() => {
      expect(screen.getByText('Could not send the gift. Try again.')).toBeTruthy();
    });
    expect(screen.queryByText('Gift sent')).toBeNull();
    expect(screen.getByRole('button', { name: 'Send gift' })).toBeTruthy();
    expect(
      screen.getByRole('searchbox', { name: 'Search recipient by name or nickname' })
    ).toBeTruthy();
  });

  test('shows gift badge info tooltip on tap and hover target', async () => {
    getMyArchiveMock.mockResolvedValue({
      ...archivePayload(),
      artists: [
        {
          ...archivePayload().artists[0],
          isGift: true,
          lockedUntil: null,
          isLocked: false,
        },
      ],
    });

    renderMyArchive();
    await waitFor(() => {
      expect(screen.getByLabelText('Gift')).toBeTruthy();
    });

    const giftBadge = screen.getByLabelText('Gift');
    expect(screen.queryByRole('tooltip')).toBeNull();

    fireEvent.click(giftBadge);

    await waitFor(() => {
      expect(screen.getByRole('tooltip')).toHaveTextContent(/collection slot|место в коллекции/i);
    });
  });

  test('shows gift badge only on received gift cards', async () => {
    const { unmount: unmountOwned } = renderMyArchive();
    await waitFor(() => {
      expect(screen.getByText('Beatles')).toBeTruthy();
    });
    expect(screen.queryByLabelText('Gift')).toBeNull();
    unmountOwned();

    getMyArchiveMock.mockResolvedValue({
      ...archivePayload(),
      artists: [
        {
          ...archivePayload().artists[0],
          isGift: true,
          lockedUntil: null,
          isLocked: false,
        },
      ],
    });

    renderMyArchive();
    await waitFor(() => {
      expect(screen.getByLabelText('Gift')).toBeTruthy();
    });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  test('received gift card uses direct remove instead of transfer actions menu', async () => {
    getMyArchiveMock.mockResolvedValue({
      ...archivePayload(),
      artists: [
        {
          ...archivePayload().artists[0],
          isGift: true,
          lockedUntil: null,
          isLocked: false,
        },
      ],
    });

    renderMyArchive();
    await waitFor(() => {
      expect(screen.getByText('Beatles')).toBeTruthy();
    });
    expect(screen.queryByRole('button', { name: 'Artist actions' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeTruthy();
  });
});
