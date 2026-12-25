import { normalizeUniverseGenreCode } from './universe3dClusterColors';
import { UNIVERSE_FOCUS_GENRE_STORAGE_KEY } from './universe3dConstants';

export const UNIVERSE_GENRE_FOCUS_REQUEST_EVENT = 'sc:universe-genre-focus';

/** Persist genre focus and notify a live Home universe scene (if mounted). */
export function requestUniverseGenreFocus(genreCode: string | undefined | null): void {
  if (!genreCode?.trim()) return;
  const normalized = normalizeUniverseGenreCode(genreCode);
  sessionStorage.setItem(UNIVERSE_FOCUS_GENRE_STORAGE_KEY, normalized);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(UNIVERSE_GENRE_FOCUS_REQUEST_EVENT, { detail: { genreCode: normalized } })
    );
  }
}

/** @deprecated Use requestUniverseGenreFocus */
export function stageUniverseGenreFocus(genreCode: string | undefined | null): void {
  requestUniverseGenreFocus(genreCode);
}
