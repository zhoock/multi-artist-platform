/**
 * Gifted cards grant premium artist access only while the recipient subscription is active.
 */

import { describe, expect, test, jest, beforeEach } from '@jest/globals';

jest.mock('../db', () => ({
  query: jest.fn(),
}));

jest.mock('../purchase-schema', () => ({
  activePurchaseFilter: jest.fn(async () => ''),
}));

jest.mock('../archive', () => ({
  userHasActiveArtistInArchive: jest.fn(),
}));

jest.mock('../collection-card-gifts', () => ({
  userHasCollectionCardGift: jest.fn(),
}));

jest.mock('../subscription-access', () => ({
  hasPremiumAccess: jest.fn(),
}));

jest.mock('../subscriptions', () => ({
  getViewerSubscription: jest.fn(),
}));

import { userHasActiveArtistInArchive } from '../archive';
import { userHasCollectionCardGift } from '../collection-card-gifts';
import { viewerHasPremiumAccessToArtist } from '../entitlements';
import { hasPremiumAccess } from '../subscription-access';
import { getViewerSubscription } from '../subscriptions';

const mockedArchive = userHasActiveArtistInArchive as jest.MockedFunction<
  typeof userHasActiveArtistInArchive
>;
const mockedGift = userHasCollectionCardGift as jest.MockedFunction<
  typeof userHasCollectionCardGift
>;
const mockedPremium = hasPremiumAccess as jest.MockedFunction<typeof hasPremiumAccess>;
const mockedSub = getViewerSubscription as jest.MockedFunction<typeof getViewerSubscription>;

const VIEWER = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
const ARTIST = 'cccccccc-dddd-4eee-8fff-000000000000';

describe('viewerHasPremiumAccessToArtist gifts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedSub.mockResolvedValue({} as never);
    mockedArchive.mockResolvedValue(false);
    mockedGift.mockResolvedValue(true);
  });

  test('pauses gifted access when subscription is inactive', async () => {
    mockedPremium.mockReturnValue(false);
    await expect(viewerHasPremiumAccessToArtist(VIEWER, ARTIST)).resolves.toBe(false);
  });

  test('restores gifted access when subscription is active again', async () => {
    mockedPremium.mockReturnValue(true);
    await expect(viewerHasPremiumAccessToArtist(VIEWER, ARTIST)).resolves.toBe(true);
  });
});
