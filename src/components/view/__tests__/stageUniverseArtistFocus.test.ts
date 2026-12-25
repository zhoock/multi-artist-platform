/** @jest-environment jsdom */

import { describe, expect, test, beforeEach } from '@jest/globals';

import { UNIVERSE_FOCUS_ARTIST_STORAGE_KEY } from '../universe3dConstants';
import { requestUniverseArtistFocus } from '../stageUniverseArtistFocus';

describe('requestUniverseArtistFocus', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  test('stores public slug', () => {
    requestUniverseArtistFocus('  beatles  ');
    expect(sessionStorage.getItem(UNIVERSE_FOCUS_ARTIST_STORAGE_KEY)).toBe('beatles');
  });

  test('ignores empty slug', () => {
    requestUniverseArtistFocus('  ');
    expect(sessionStorage.getItem(UNIVERSE_FOCUS_ARTIST_STORAGE_KEY)).toBeNull();
  });
});
