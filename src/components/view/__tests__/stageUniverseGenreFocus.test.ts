/** @jest-environment jsdom */

import { describe, expect, test, beforeEach } from '@jest/globals';

import { UNIVERSE_FOCUS_GENRE_STORAGE_KEY } from '../universe3dConstants';
import { requestUniverseGenreFocus } from '../stageUniverseGenreFocus';

describe('requestUniverseGenreFocus', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  test('stores normalized genre code', () => {
    requestUniverseGenreFocus('ROCK');
    expect(sessionStorage.getItem(UNIVERSE_FOCUS_GENRE_STORAGE_KEY)).toBe('rock');
  });

  test('ignores empty genre', () => {
    requestUniverseGenreFocus('  ');
    expect(sessionStorage.getItem(UNIVERSE_FOCUS_GENRE_STORAGE_KEY)).toBeNull();
  });
});
