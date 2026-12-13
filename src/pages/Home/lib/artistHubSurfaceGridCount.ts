/** Mirrors `AlbumsSection` / `ArticlesSection` initial card counts per viewport. */
export function getArtistHubAlbumsSkeletonCount(): number {
  if (typeof window === 'undefined') return 12;
  if (window.innerWidth >= 1024) return 16;
  if (window.innerWidth >= 768) return 12;
  return 6;
}

export function getArtistHubArticlesSkeletonCount(): number {
  if (typeof window === 'undefined') return 3;
  if (window.innerWidth >= 1024) return 3;
  if (window.innerWidth >= 768) return 3;
  return 6;
}
