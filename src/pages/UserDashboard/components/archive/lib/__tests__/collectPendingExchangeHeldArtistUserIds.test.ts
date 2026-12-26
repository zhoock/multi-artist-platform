import { describe, expect, test } from '@jest/globals';

import {
  collectPendingExchangeHeldArtistUserIds,
  type CollectionExchangeOffer,
} from '../collectionCardExchanges';

function incomingPending(requestedArtistUserId: string): CollectionExchangeOffer {
  return {
    id: 'ex-1',
    status: 'pending',
    direction: 'incoming',
    createdAt: '2026-01-01T00:00:00.000Z',
    expiresAt: '2027-01-01T00:00:00.000Z',
    respondedAt: null,
    offeredCard: {
      artistUserId: 'offered-artist',
      slug: 'offered',
      name: 'Offered',
      genreCode: 'rock',
      genreLabel: { en: 'Rock', ru: 'Рок' },
      cover: null,
      lockedUntil: null,
    },
    requestedCard: {
      artistUserId: requestedArtistUserId,
      slug: 'requested',
      name: 'Requested',
      genreCode: 'rock',
      genreLabel: { en: 'Rock', ru: 'Рок' },
      cover: null,
      lockedUntil: null,
    },
    counterparty: {
      userId: 'sender',
      name: 'Sender',
      nickname: 'sender',
      avatarUrl: null,
      hasActiveSubscription: true,
    },
  };
}

describe('collectPendingExchangeHeldArtistUserIds', () => {
  test('includes outgoing offered and incoming requested cards', () => {
    const held = collectPendingExchangeHeldArtistUserIds({
      pendingOfferedArtistUserIds: ['outgoing-offered'],
      incoming: [incomingPending('incoming-requested')],
    });
    expect([...held].sort()).toEqual(['incoming-requested', 'outgoing-offered']);
  });
});
