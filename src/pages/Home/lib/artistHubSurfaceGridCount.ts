/** Placeholder cards for artist hub albums while catalog is loading. */
export function getArtistHubAlbumsSkeletonCount(): number {
  return 3;
}

/** Placeholder rows on artist hub concerts block (matches ConcertsSection hub limit). */
export function getArtistHubConcertsSkeletonCount(): number {
  return 2;
}

export function getArtistHubArticlesSkeletonCount(): number {
  if (typeof window === 'undefined') return 3;
  if (window.innerWidth >= 1024) return 3;
  if (window.innerWidth >= 768) return 3;
  return 6;
}
