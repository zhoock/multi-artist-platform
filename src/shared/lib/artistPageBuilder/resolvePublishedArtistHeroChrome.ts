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

/**
 * Owner is still filling the page (no public releases / no visitor-visible body).
 * Used for product logic only — layout matches the published photo hub shell.
 */
export function resolveShowOwnerConstructorMode(
  input: ResolvePublishedArtistHeroChromeInput
): boolean {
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

/** @deprecated Use {@link resolveShowOwnerConstructorMode}. */
export function resolveShowOwnerBuilderHero(input: ResolvePublishedArtistHeroChromeInput): boolean {
  return resolveShowOwnerConstructorMode(input);
}

/**
 * Photo hub hero + `ArtistHubHeadline` overlap — same for visitors and owner constructor.
 * Catalog / owner-content gates must not swap the hub layout for a legacy hero strip while data loads.
 */
export function resolveShowPublishedHeroChrome(
  input: ResolvePublishedArtistHeroChromeInput
): boolean {
  return input.hasArtistParam;
}
