/**
 * Recipient can delete a gifted card through the existing remove endpoint.
 */

import type { HandlerEvent } from '@netlify/functions';

jest.mock('../db', () => ({
  query: jest.fn(),
}));

jest.mock('../archive', () => ({
  removeArtistFromArchive: jest.fn(),
  getMyArchiveForUser: jest.fn(),
  ArchiveArtistLockedError: class ArchiveArtistLockedError extends Error {},
  ArchiveArtistInExchangeError: class ArchiveArtistInExchangeError extends Error {},
  ArchiveSubscriptionRequiredError: class ArchiveSubscriptionRequiredError extends Error {},
  RecipientArtistCollectionLockBusyError: class RecipientArtistCollectionLockBusyError extends Error {},
}));

jest.mock('../collection-card-gifts', () => ({
  deleteCollectionCardGift: jest.fn(),
}));

jest.mock('../api-helpers', () => {
  const actual = jest.requireActual('../api-helpers');
  return {
    ...actual,
    getUserIdFromEvent: jest.fn(),
  };
});

import { handler } from '../../remove-from-archive';
import { getMyArchiveForUser, removeArtistFromArchive } from '../archive';
import { deleteCollectionCardGift } from '../collection-card-gifts';
import { getUserIdFromEvent } from '../api-helpers';

const mockRemove = removeArtistFromArchive as jest.Mock;
const mockDeleteGift = deleteCollectionCardGift as jest.Mock;
const mockArchive = getMyArchiveForUser as jest.Mock;
const mockGetUser = getUserIdFromEvent as jest.Mock;

const RECIPIENT = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
const ARTIST = 'cccccccc-dddd-4eee-8fff-000000000000';

function deleteEvent(): HandlerEvent {
  return {
    httpMethod: 'DELETE',
    path: '/.netlify/functions/remove-from-archive',
    headers: { authorization: 'Bearer test' },
    body: JSON.stringify({ artistUserId: ARTIST }),
    isBase64Encoded: false,
  } as HandlerEvent;
}

describe('remove-from-archive gifts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetUser.mockReturnValue(RECIPIENT);
    mockArchive.mockResolvedValue({ artists: [], slotsUsed: 0 });
  });

  test('deletes a gift when the artist is not in user_archive', async () => {
    mockRemove.mockResolvedValue(false);
    mockDeleteGift.mockResolvedValue(true);

    const response = await handler(deleteEvent(), {} as never);
    expect(response.statusCode).toBe(200);
    expect(mockDeleteGift).toHaveBeenCalledWith(RECIPIENT, ARTIST);
  });
});
