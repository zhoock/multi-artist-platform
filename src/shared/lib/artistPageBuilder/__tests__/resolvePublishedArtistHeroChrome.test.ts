import { describe, expect, it } from '@jest/globals';
import {
  resolveShowOwnerBuilderHero,
  resolveShowPublishedHeroChrome,
} from '../resolvePublishedArtistHeroChrome';

const baseInput = {
  hasArtistParam: true,
  builderVisibility: { canShowBlocks: true },
  isOwner: true,
  ownerContentLoaded: true,
  hasPublicReleases: false,
  ownerHasPublicPageContent: false,
  heroReleaseGatePending: false,
} as const;

describe('resolveShowOwnerBuilderHero', () => {
  it('is true for owner in pre-release constructor mode', () => {
    expect(resolveShowOwnerBuilderHero({ ...baseInput })).toBe(true);
    expect(resolveShowPublishedHeroChrome({ ...baseInput })).toBe(false);
  });

  it('is false when owner has public releases or visitor-visible body content', () => {
    expect(resolveShowOwnerBuilderHero({ ...baseInput, hasPublicReleases: true })).toBe(false);
    expect(resolveShowOwnerBuilderHero({ ...baseInput, ownerHasPublicPageContent: true })).toBe(
      false
    );
  });

  it('is false for visitors and while release gate is pending', () => {
    expect(
      resolveShowOwnerBuilderHero({
        ...baseInput,
        builderVisibility: { canShowBlocks: false },
        isOwner: false,
      })
    ).toBe(false);
    expect(resolveShowOwnerBuilderHero({ ...baseInput, heroReleaseGatePending: true })).toBe(false);
  });
});
