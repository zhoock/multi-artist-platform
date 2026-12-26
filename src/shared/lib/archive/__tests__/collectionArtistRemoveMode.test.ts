import { describe, expect, test } from '@jest/globals';

import {
  canTriggerCollectionArtistRemove,
  isCollectionArtistPremiumPerkDisabled,
  isCollectionArtistRemoveMenuDisabled,
  resolveCollectionArtistRemoveButtonMode,
} from '../collectionArtistRemoveMode';

const LOCKED_UNTIL = '2026-06-01T12:00:00.000Z';

function activeArtist() {
  return { isActive: true as const, lockedUntil: LOCKED_UNTIL };
}

describe('resolveCollectionArtistRemoveButtonMode', () => {
  test('active period with time lock → time-lock', () => {
    expect(
      resolveCollectionArtistRemoveButtonMode({
        artist: activeArtist(),
        now: new Date('2026-06-01T11:59:00.000Z'),
      })
    ).toBe('time-lock');
  });

  test('after lock expiry → active-remove without premium', () => {
    expect(
      resolveCollectionArtistRemoveButtonMode({
        artist: activeArtist(),
        hasPremiumAccess: false,
        now: new Date('2026-06-02T00:00:00.000Z'),
      })
    ).toBe('active-remove');
  });

  test('inactive artist → inactive-remove', () => {
    expect(
      resolveCollectionArtistRemoveButtonMode({
        artist: { isActive: false, lockedUntil: null },
        now: new Date(),
      })
    ).toBe('inactive-remove');
  });

  test('pending exchange hold → exchange-hold', () => {
    expect(
      resolveCollectionArtistRemoveButtonMode({
        artist: { isActive: false, lockedUntil: null },
        heldByPendingExchange: true,
        now: new Date(),
      })
    ).toBe('exchange-hold');
  });
});

describe('isCollectionArtistRemoveMenuDisabled', () => {
  test('blocks active artist while time-locked', () => {
    expect(
      isCollectionArtistRemoveMenuDisabled({
        artist: {
          isActive: true,
          isLocked: true,
          lockedUntil: '2026-08-01T00:00:00.000Z',
        },
        mode: 'active-remove',
        now: new Date('2026-01-01T00:00:00.000Z'),
      })
    ).toBe(true);
  });

  test('allows remove after lock expiry without premium', () => {
    expect(
      isCollectionArtistRemoveMenuDisabled({
        artist: {
          isActive: true,
          isLocked: false,
          lockedUntil: LOCKED_UNTIL,
        },
        mode: 'active-remove',
        now: new Date('2026-06-02T00:00:00.000Z'),
      })
    ).toBe(false);
  });
});

describe('isCollectionArtistPremiumPerkDisabled', () => {
  test('blocks perks without premium', () => {
    expect(isCollectionArtistPremiumPerkDisabled(false)).toBe(true);
    expect(isCollectionArtistPremiumPerkDisabled(true)).toBe(false);
  });
});

describe('canTriggerCollectionArtistRemove', () => {
  test('blocks time-lock and exchange-hold', () => {
    expect(canTriggerCollectionArtistRemove('time-lock')).toBe(false);
    expect(canTriggerCollectionArtistRemove('exchange-hold')).toBe(false);
    expect(canTriggerCollectionArtistRemove('renewal-hold')).toBe(false);
    expect(canTriggerCollectionArtistRemove('subscription-gate')).toBe(false);
  });

  test('allows active and inactive remove', () => {
    expect(canTriggerCollectionArtistRemove('active-remove')).toBe(true);
    expect(canTriggerCollectionArtistRemove('inactive-remove')).toBe(true);
  });
});
