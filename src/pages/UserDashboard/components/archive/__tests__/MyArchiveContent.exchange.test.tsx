/**
 * UI tests for collection card exchanges.
 * Recipient and card fixtures live only in this test file.
 */

import React from 'react';
import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react';

import { buildArtistPagePath } from '@shared/lib/seo/publicPagePaths';
import { renderWithProviders } from '@shared/lib/test-utils';
import { ToastProvider } from '@shared/lib/toast/ToastProvider';
import { PremiumSubscriptionProvider } from '@features/premiumSubscription';
import { resetToastStoreForTests } from '@shared/lib/toast/toastStore';
import { EMPTY_BILLING_SNAPSHOT, type BillingSnapshot } from '@shared/api/billing';
import { MyArchiveContent } from '../MyArchiveContent';
import type {
  CollectionExchangeCard,
  CollectionExchangeOffer,
  CollectionExchangeRecipient,
  CollectionExchangesList,
} from '../lib/collectionCardExchanges';

const getMyArchiveMock = jest.fn<() => Promise<unknown>>();
const listCollectionExchangesMock = jest.fn<() => Promise<CollectionExchangesList>>();
const searchCollectionExchangeRecipientsMock = jest.fn<
  (params: { query: string; artistUserId: string }) => Promise<{
    items: CollectionExchangeRecipient[];
    nextCursor: string | null;
  }>
>();
const listCollectionExchangeRecipientCardsMock =
  jest.fn<
    (recipientUserId: string, offeredArtistUserId: string) => Promise<CollectionExchangeCard[]>
  >();
const sendCollectionCardExchangeMock =
  jest.fn<
    (params: {
      recipientUserId: string;
      offeredArtistUserId: string;
      requestedArtistUserId: string;
      idempotencyKey: string;
    }) => Promise<CollectionExchangeOffer>
  >();
const respondToCollectionExchangeMock =
  jest.fn<
    (params: {
      exchangeId: string;
      action: 'accept' | 'decline';
    }) => Promise<CollectionExchangeOffer>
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

jest.mock('../lib/collectionCardExchanges', () => {
  const actual = jest.requireActual('../lib/collectionCardExchanges') as Record<string, unknown>;
  return {
    ...actual,
    listCollectionExchanges: () => listCollectionExchangesMock(),
    searchCollectionExchangeRecipients: (params: { query: string; artistUserId: string }) =>
      searchCollectionExchangeRecipientsMock(params),
    listCollectionExchangeRecipientCards: (recipientUserId: string, offeredArtistUserId: string) =>
      listCollectionExchangeRecipientCardsMock(recipientUserId, offeredArtistUserId),
    sendCollectionCardExchange: (params: {
      recipientUserId: string;
      offeredArtistUserId: string;
      requestedArtistUserId: string;
      idempotencyKey: string;
    }) => sendCollectionCardExchangeMock(params),
    respondToCollectionExchange: (params: { exchangeId: string; action: 'accept' | 'decline' }) =>
      respondToCollectionExchangeMock(params),
  };
});

function billingActive(): BillingSnapshot {
  return {
    ...EMPTY_BILLING_SNAPSHOT,
    status: 'active',
    plan: 'explorer',
    slotsLimit: 3,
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
    slotsLimit: 3,
    inactiveCount: 0,
    subscriptionExpiresAt: '2026-08-03T12:00:00.000Z',
    billing: billingActive(),
    artists: [
      {
        id: 'a1',
        artistUserId: 'a1',
        name: 'Radiohead',
        slug: 'radiohead',
        genreCode: 'rock',
        genreLabel: { en: 'Rock', ru: 'Рок' },
        cover: null,
        addedAt: '2026-01-01',
        isActive: true,
        isLocked: true,
        lockedUntil: '2026-12-31T00:00:00.000Z',
      },
    ],
  };
}

const artem: CollectionExchangeRecipient = {
  userId: 'user-artem',
  name: 'Artem',
  nickname: 'artem.music',
  avatarUrl: null,
  hasActiveSubscription: true,
  alreadyHasArtistCard: false,
};

const artemHasCard: CollectionExchangeRecipient = {
  userId: 'user-artem-owned',
  name: 'Artem Owned',
  nickname: 'artem-owned',
  avatarUrl: null,
  hasActiveSubscription: true,
  alreadyHasArtistCard: true,
};

async function openExchangeSearch() {
  await waitFor(() => {
    expect(screen.getByText('Radiohead')).toBeTruthy();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Artist actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Exchange card' }));
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Exchange card' })).toBeTruthy();
    expect(
      document.querySelector('.collection__artist-card-wrap--exchange-preview-compact')
    ).toBeTruthy();
  });
}

async function searchExchangeFor(query: string) {
  fireEvent.change(
    screen.getByRole('searchbox', { name: 'Search recipient by name or nickname' }),
    {
      target: { value: query },
    }
  );
}

const bowie: CollectionExchangeCard = {
  artistUserId: 'bowie',
  slug: 'david-bowie',
  name: 'David Bowie',
  genreCode: 'rock',
  genreLabel: { en: 'Rock', ru: 'Рок' },
  cover: null,
  lockedUntil: null,
};

const radioheadCard: CollectionExchangeCard = {
  artistUserId: 'a1',
  slug: 'radiohead',
  name: 'Radiohead',
  genreCode: 'rock',
  genreLabel: { en: 'Rock', ru: 'Рок' },
  cover: null,
  lockedUntil: null,
};

function offer(overrides: Partial<CollectionExchangeOffer> = {}): CollectionExchangeOffer {
  return {
    id: 'ex-1',
    status: 'pending',
    direction: 'incoming',
    createdAt: '2026-12-20T10:00:00.000Z',
    expiresAt: '2026-12-27T10:00:00.000Z',
    respondedAt: null,
    offeredCard: radioheadCard,
    requestedCard: bowie,
    counterparty: {
      userId: 'user-lena',
      name: 'Lena',
      nickname: 'lena.sound',
      avatarUrl: null,
      hasActiveSubscription: true,
    },
    ...overrides,
  };
}

function emptyExchanges(): CollectionExchangesList {
  return {
    incoming: [],
    outgoing: [],
    history: [],
    incomingCount: 0,
    pendingOfferedArtistUserIds: [],
  };
}

function renderMyArchive() {
  return renderWithProviders(
    <PremiumSubscriptionProvider>
      <ToastProvider>
        <MyArchiveContent active />
      </ToastProvider>
    </PremiumSubscriptionProvider>
  );
}

describe('MyArchiveContent exchange flow', () => {
  beforeEach(() => {
    getMyArchiveMock.mockReset();
    listCollectionExchangesMock.mockReset();
    searchCollectionExchangeRecipientsMock.mockReset();
    listCollectionExchangeRecipientCardsMock.mockReset();
    sendCollectionCardExchangeMock.mockReset();
    respondToCollectionExchangeMock.mockReset();
    resetToastStoreForTests();
    getMyArchiveMock.mockResolvedValue(archivePayload());
    listCollectionExchangesMock.mockResolvedValue(emptyExchanges());
    searchCollectionExchangeRecipientsMock.mockResolvedValue({ items: [artem], nextCursor: null });
    listCollectionExchangeRecipientCardsMock.mockResolvedValue([bowie]);
    sendCollectionCardExchangeMock.mockResolvedValue(offer({ direction: 'outgoing' }));
    respondToCollectionExchangeMock.mockResolvedValue(offer({ status: 'accepted' }));
  });

  test('disables exchanges entry when no active artists are in the collection', async () => {
    listCollectionExchangesMock.mockResolvedValue(emptyExchanges());
    getMyArchiveMock.mockResolvedValue({
      ...archivePayload(),
      slotsUsed: 0,
      inactiveCount: 1,
      artists: [
        {
          ...archivePayload().artists[0],
          isActive: false,
        },
      ],
    });

    renderMyArchive();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Exchanges/ })).toBeDisabled();
    });

    fireEvent.click(screen.getByRole('button', { name: /Exchanges/ }));
    expect(document.querySelector('.collection__exchange-tabs')).toBeNull();
  });

  test('shows the exchanges entry and keeps collection chrome unchanged', async () => {
    listCollectionExchangesMock.mockResolvedValue({
      ...emptyExchanges(),
      incoming: [offer()],
      incomingCount: 1,
    });
    renderMyArchive();
    await waitFor(() => {
      expect(screen.getByText('Radiohead')).toBeTruthy();
    });
    expect(screen.getByRole('button', { name: /Exchanges/ })).toBeTruthy();
    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Exchanges' })).toBeNull();
  });

  test('creates an offer through recipient, card, confirm and success, keeping state on back', async () => {
    renderMyArchive();
    await openExchangeSearch();
    expect(screen.getByText('Who should receive the offer?')).toBeTruthy();
    await searchExchangeFor('a');
    await waitFor(() => {
      expect(screen.getByRole('radio', { name: /Artem/ })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('radio', { name: /Artem/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    await waitFor(() => {
      expect(screen.getByText('Choose a card for the exchange')).toBeTruthy();
      expect(document.querySelector('.collection__exchange-card-grid--pick')).toBeTruthy();
      expect(document.querySelector('.collection__exchange-summary')).toBeNull();
      expect(screen.getByText(/Choose one of Artem/i)).toBeTruthy();
      expect(screen.queryByText('Recipient')).toBeNull();
      expect(screen.queryByText('Premium')).toBeNull();
    });
    fireEvent.click(screen.getByRole('button', { name: /David Bowie/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Exchange card' }));
    expect(screen.getByRole('radio', { name: /Artem/ })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /David Bowie/ })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
    });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Confirm the exchange offer')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Send offer' }));
    await waitFor(() => {
      expect(screen.getByText('Offer sent')).toBeTruthy();
    });
    expect(sendCollectionCardExchangeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientUserId: 'user-artem',
        offeredArtistUserId: 'a1',
        requestedArtistUserId: 'bowie',
      })
    );
  });

  test('opens incoming offers and accepts from the detail screen', async () => {
    listCollectionExchangesMock.mockResolvedValue({
      ...emptyExchanges(),
      incoming: [offer()],
      incomingCount: 1,
    });
    renderMyArchive();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Exchanges/ })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: /Exchanges/ }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Exchanges' })).toBeTruthy();
    });
    fireEvent.click(screen.getByText('Exchange offer'));
    await waitFor(() => {
      for (const link of screen.getAllByRole('link', { name: 'Radiohead' })) {
        expect(link.getAttribute('href')).toBe(buildArtistPagePath('en', 'radiohead'));
        expect(link.getAttribute('target')).toBe('_blank');
      }
      for (const link of screen.getAllByRole('link', { name: 'David Bowie' })) {
        expect(link.getAttribute('href')).toBe(buildArtistPagePath('en', 'david-bowie'));
        expect(link.getAttribute('target')).toBe('_blank');
      }
    });
    expect(screen.getByRole('button', { name: 'Accept' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Decline' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() => {
      expect(respondToCollectionExchangeMock).toHaveBeenCalledWith({
        exchangeId: 'ex-1',
        action: 'accept',
      });
    });
  });

  test('hides the exchanges entry on an empty collection without offers', async () => {
    getMyArchiveMock.mockResolvedValue({
      ...archivePayload(),
      slotsUsed: 0,
      artists: [],
    });
    renderMyArchive();
    await waitFor(() => {
      expect(screen.getByText(/Your collection is empty|Ваша коллекция пуста/i)).toBeTruthy();
    });
    expect(screen.queryByRole('button', { name: /Exchanges/ })).toBeNull();
  });

  test('hides the exchanges entry on an empty collection when only past offers exist', async () => {
    getMyArchiveMock.mockResolvedValue({
      ...archivePayload(),
      slotsUsed: 0,
      artists: [],
    });
    listCollectionExchangesMock.mockResolvedValue({
      ...emptyExchanges(),
      history: [offer({ status: 'accepted', direction: 'incoming' })],
    });
    renderMyArchive();
    await waitFor(() => {
      expect(screen.getByText(/Your collection is empty|Ваша коллекция пуста/i)).toBeTruthy();
    });
    expect(screen.queryByRole('button', { name: /Exchanges/ })).toBeNull();
  });

  test('keeps the exchanges entry on an empty collection when an offer is waiting', async () => {
    getMyArchiveMock.mockResolvedValue({
      ...archivePayload(),
      slotsUsed: 0,
      artists: [],
    });
    listCollectionExchangesMock.mockResolvedValue({
      ...emptyExchanges(),
      incoming: [offer()],
      incomingCount: 1,
    });
    renderMyArchive();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Exchanges/ })).toBeTruthy();
    });
    expect(screen.getByText('1')).toBeTruthy();
  });

  test('shows empty incoming and outgoing states', async () => {
    renderMyArchive();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Exchanges/ })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: /Exchanges/ }));
    await waitFor(() => {
      expect(screen.getByText('No incoming offers')).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('tab', { name: /Outgoing/ }));
    expect(screen.getByText('No outgoing offers')).toBeTruthy();
  });

  test('does not search recipients until a query is entered', async () => {
    renderMyArchive();
    await openExchangeSearch();

    expect(screen.getByText('Who should receive the offer?')).toBeTruthy();
    expect(screen.queryByText('Choose a user with an active subscription.')).toBeNull();
    expect(screen.queryByText('Find a user')).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(searchCollectionExchangeRecipientsMock).not.toHaveBeenCalled();
  });

  test('starts recipient search after one character is entered', async () => {
    renderMyArchive();
    await openExchangeSearch();
    await searchExchangeFor('a');

    await waitFor(() => {
      expect(searchCollectionExchangeRecipientsMock).toHaveBeenCalledWith(
        expect.objectContaining({ query: 'a', artistUserId: 'a1' })
      );
    });
    expect(screen.getByRole('radio', { name: /Artem/ })).toBeTruthy();
    expect(screen.getByText('@artem.music')).toBeTruthy();
  });

  test('shows unavailable recipient with the gift status and blocks selection', async () => {
    searchCollectionExchangeRecipientsMock.mockResolvedValue({
      items: [artemHasCard, artem],
      nextCursor: null,
    });
    renderMyArchive();
    await openExchangeSearch();
    await searchExchangeFor('a');

    await waitFor(() => {
      expect(screen.getByText('Already has the card')).toBeTruthy();
    });
    expect(screen.getByText('Artem Owned')).toBeTruthy();
    expect(screen.queryByRole('radio', { name: /Artem Owned/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();

    fireEvent.click(screen.getByText('Artem Owned'));
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();

    const infoButton = screen.getByRole('button', {
      name: 'This user already has a card for this artist',
    });
    fireEvent.mouseEnter(infoButton);
    await waitFor(() => {
      expect(screen.getByRole('tooltip')).toHaveTextContent(
        'This user already has a card for this artist'
      );
    });

    fireEvent.click(screen.getByRole('radio', { name: /Artem @artem.music/ }));
    expect(screen.getByRole('button', { name: 'Next' })).not.toBeDisabled();
  });

  test('shows expired error when accepting an expired offer', async () => {
    const { CollectionExchangeApiError } = jest.requireActual(
      '../lib/collectionCardExchanges'
    ) as typeof import('../lib/collectionCardExchanges');
    listCollectionExchangesMock.mockResolvedValue({
      ...emptyExchanges(),
      incoming: [offer()],
      incomingCount: 1,
    });
    respondToCollectionExchangeMock.mockRejectedValue(
      new CollectionExchangeApiError('expired', 'EXCHANGE_EXPIRED', 409)
    );
    renderMyArchive();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Exchanges/ })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: /Exchanges/ }));
    await waitFor(() => {
      expect(screen.getByText('Exchange offer')).toBeTruthy();
    });
    fireEvent.click(screen.getByText('Exchange offer'));
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() => {
      expect(screen.getByText('This offer has expired.')).toBeTruthy();
    });
  });
});
