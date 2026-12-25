import { beforeEach, describe, expect, jest, test } from '@jest/globals';

import {
  canSelectCollectionGiftRecipient,
  collectionGiftRecipientMatchesQuery,
  filterCollectionGiftRecipients,
  formatCollectionGiftNickname,
  searchCollectionGiftRecipients,
  type CollectionGiftRecipient,
} from '../collectionGiftRecipientSearch';

const recipients: CollectionGiftRecipient[] = [
  {
    userId: 'sender-1',
    name: 'Sender',
    nickname: 'sender',
    avatarUrl: null,
    hasActiveSubscription: true,
    alreadyHasArtistCard: false,
  },
  {
    userId: 'user-maria',
    name: 'Мария',
    nickname: 'maria',
    avatarUrl: null,
    hasActiveSubscription: true,
    alreadyHasArtistCard: false,
  },
  {
    userId: 'user-inactive',
    name: 'Мария Inactive',
    nickname: 'maria-off',
    avatarUrl: null,
    hasActiveSubscription: false,
    alreadyHasArtistCard: false,
  },
  {
    userId: 'user-nick',
    name: 'Alex',
    nickname: '@mariafan',
    avatarUrl: null,
    hasActiveSubscription: true,
    alreadyHasArtistCard: false,
  },
  {
    userId: 'user-has-card',
    name: 'Owner',
    nickname: 'owner',
    avatarUrl: null,
    hasActiveSubscription: true,
    alreadyHasArtistCard: true,
  },
];

jest.mock('@shared/lib/auth', () => ({
  getAuthHeader: () => ({ Authorization: 'Bearer test' }),
}));

jest.mock('@shared/lib/authFetch', () => ({
  fetchWithAuthSession: (url: string, init?: RequestInit) => global.fetch(url, init),
}));

describe('collectionGiftRecipientSearch', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  test('formats nicknames with a leading @', () => {
    expect(formatCollectionGiftNickname('maria')).toBe('@maria');
    expect(formatCollectionGiftNickname('@maria')).toBe('@maria');
  });

  test('matches recipients by name or nickname', () => {
    expect(collectionGiftRecipientMatchesQuery(recipients[1]!, 'мар')).toBe(true);
    expect(collectionGiftRecipientMatchesQuery(recipients[1]!, '@maria')).toBe(true);
    expect(collectionGiftRecipientMatchesQuery(recipients[1]!, 'alex')).toBe(false);
  });

  test('allows selection only for subscribed recipients without the artist card', () => {
    expect(canSelectCollectionGiftRecipient(recipients[1]!)).toBe(true);
    expect(canSelectCollectionGiftRecipient(recipients[2]!)).toBe(false);
    expect(canSelectCollectionGiftRecipient(recipients[4]!)).toBe(false);
  });

  test('keeps unavailable recipients visible in client-side filtering', () => {
    expect(
      filterCollectionGiftRecipients(recipients, {
        query: 'owner',
        excludeUserId: 'sender-1',
      }).map((recipient) => recipient.userId)
    ).toEqual(['user-has-card']);
  });

  test('keeps only subscribed recipients other than the sender', () => {
    expect(
      filterCollectionGiftRecipients(recipients, {
        query: 'maria',
        excludeUserId: 'sender-1',
      }).map((recipient) => recipient.userId)
    ).toEqual(['user-maria', 'user-nick']);
  });

  test('searches recipients through the paginated server API', async () => {
    const fetchMock = jest.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: {
          items: [{ ...recipients[1]!, alreadyHasArtistCard: undefined }],
          nextCursor: 'cursor-2',
        },
      }),
    } as Response);
    global.fetch = fetchMock;

    await expect(
      searchCollectionGiftRecipients({
        query: 'maria',
        artistUserId: 'artist-1',
        excludeUserId: 'sender-1',
        cursor: null,
        limit: 20,
      })
    ).resolves.toEqual({
      items: [{ ...recipients[1]!, alreadyHasArtistCard: false }],
      nextCursor: 'cursor-2',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/search-gift-recipients?'),
      expect.any(Object)
    );
    const url = String(fetchMock.mock.calls[0]?.[0] ?? '');
    expect(url).toContain('q=maria');
    expect(url).toContain('artistUserId=artist-1');
    expect(url).toContain('limit=20');
    expect(url).not.toContain('excludeUserId');
  });
});
