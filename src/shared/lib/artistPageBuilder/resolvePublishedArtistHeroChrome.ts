import type { ArtistPageBuilderVisibility } from './resolveArtistPageBuilderVisibility';

export type ResolvePublishedArtistHeroChromeInput = {
  hasArtistParam: boolean;
  builderVisibility: ArtistPageBuilderVisibility;
  isOwner: boolean;
  ownerContentLoaded: boolean;
  hasPublicReleases: boolean;
  ownerHasPublicPageContent: boolean;
  heroReleaseGatePending?: boolean;
};

/** Owner pre-release hero: title + inline builder slots in `.hero__content`, not full-bleed photo hub. */
export function resolveShowOwnerBuilderHero(input: ResolvePublishedArtistHeroChromeInput): boolean {
  const ownerShowsPublishedHero =
    input.isOwner &&
    input.ownerContentLoaded &&
    (input.hasPublicReleases || input.ownerHasPublicPageContent);

  return (
    input.hasArtistParam &&
    input.builderVisibility.canShowBlocks &&
    !ownerShowsPublishedHero &&
    !(input.heroReleaseGatePending ?? false)
  );
}

/** Published artist hub: photo-only hero + `ArtistHubHeadline` in `.artist-hub-content`. */
export function resolveShowPublishedHeroChrome(
  input: ResolvePublishedArtistHeroChromeInput
): boolean {
  return input.hasArtistParam && !resolveShowOwnerBuilderHero(input);
}
