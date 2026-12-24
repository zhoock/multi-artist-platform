import { matchPath } from 'react-router-dom';

/** Catalog list, detail, and tool routes where the large artist hero is omitted (content-first layout). */
const ARTIST_HERO_BANNER_HIDDEN_ROUTES = [
  '/albums',
  '/albums/:albumId',
  '/articles',
  '/articles/:articleId',
  '/concerts',
  '/stems/mix/:mixId',
  '/stems',
] as const;

export function routeShowsArtistHeroBanner(pathnameWithoutLang: string): boolean {
  return !ARTIST_HERO_BANNER_HIDDEN_ROUTES.some((path) =>
    matchPath({ path, end: true }, pathnameWithoutLang)
  );
}
