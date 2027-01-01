import { describe, expect, test } from '@jest/globals';

import { playerLyricsToggleEnabled } from '../playerLyricsToggleEnabled';

describe('playerLyricsToggleEnabled', () => {
  test('returns false when no lyrics signals are set', () => {
    expect(
      playerLyricsToggleEnabled({
        hasSyncedLyricsAvailable: false,
        hasSyncedLyricsHint: false,
        hasPlainLyrics: false,
      })
    ).toBe(false);
  });

  test('returns true when plain or synced hints are present', () => {
    expect(
      playerLyricsToggleEnabled({
        hasSyncedLyricsAvailable: false,
        hasSyncedLyricsHint: true,
        hasPlainLyrics: false,
      })
    ).toBe(true);

    expect(
      playerLyricsToggleEnabled({
        hasSyncedLyricsAvailable: false,
        hasSyncedLyricsHint: false,
        hasPlainLyrics: true,
      })
    ).toBe(true);
  });
});
