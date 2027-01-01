/**
 * Lyrics toggle is enabled only when we already know there is text to show.
 * Do not enable while a track-lyrics fetch is in flight — empty tracks would flash as clickable.
 */
export function playerLyricsToggleEnabled(signals: {
  hasSyncedLyricsAvailable: boolean;
  hasSyncedLyricsHint: boolean;
  hasPlainLyrics: boolean;
}): boolean {
  return signals.hasSyncedLyricsAvailable || signals.hasSyncedLyricsHint || signals.hasPlainLyrics;
}
