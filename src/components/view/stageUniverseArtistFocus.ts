import { UNIVERSE_FOCUS_ARTIST_STORAGE_KEY } from './universe3dConstants';

export const UNIVERSE_ARTIST_FOCUS_REQUEST_EVENT = 'sc:universe-artist-focus';

/** Persist artist focus and notify a live Home universe scene (if mounted). */
export function requestUniverseArtistFocus(publicSlug: string | undefined | null): void {
  const slug = publicSlug?.trim();
  if (!slug) return;
  sessionStorage.setItem(UNIVERSE_FOCUS_ARTIST_STORAGE_KEY, slug);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(UNIVERSE_ARTIST_FOCUS_REQUEST_EVENT, { detail: { publicSlug: slug } })
    );
  }
}
