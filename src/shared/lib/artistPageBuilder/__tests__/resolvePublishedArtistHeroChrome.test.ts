import { describe, expect, it } from '@jest/globals';
import {
  resolveShowOwnerConstructorMode,
  resolveShowPublishedHeroChrome,
} from '../resolvePublishedArtistHeroChrome';

const baseInput = {
  hasArtistParam: true,
  builderVisibility: { mode: 'active' as const, canShowBlocks: true },
  isOwner: true,
  ownerContentLoaded: true,
  hasPublicReleases: false,
  ownerHasPublicPageContent: false,
  heroReleaseGatePending: false,
} as const;

describe('resolveShowPublishedHeroChrome', () => {
  it('is true for visitor and owner constructor artist pages', () => {
    expect(resolveShowPublishedHeroChrome({ ...baseInput })).toBe(true);
    expect(
      resolveShowPublishedHeroChrome({
        ...baseInput,
        builderVisibility: { mode: 'hidden' as const, canShowBlocks: false },
        isOwner: false,
      })
    ).toBe(true);
  });

  it('is false without artist param', () => {
    expect(resolveShowPublishedHeroChrome({ ...baseInput, hasArtistParam: false })).toBe(false);
    expect(resolveShowPublishedHeroChrome({ ...baseInput, heroReleaseGatePending: true })).toBe(
      true
    );
  });
});

describe('resolveShowOwnerConstructorMode', () => {
  it('is true for owner in pre-release constructor mode', () => {
    expect(resolveShowOwnerConstructorMode({ ...baseInput })).toBe(true);
  });

  it('is false when owner has public releases or visitor-visible body content', () => {
    expect(resolveShowOwnerConstructorMode({ ...baseInput, hasPublicReleases: true })).toBe(false);
    expect(resolveShowOwnerConstructorMode({ ...baseInput, ownerHasPublicPageContent: true })).toBe(
      false
    );
  });

  it('is false for visitors and while release gate is pending', () => {
    expect(
      resolveShowOwnerConstructorMode({
        ...baseInput,
        builderVisibility: { mode: 'hidden' as const, canShowBlocks: false },
        isOwner: false,
      })
    ).toBe(false);
    expect(resolveShowOwnerConstructorMode({ ...baseInput, heroReleaseGatePending: true })).toBe(
      false
    );
  });
});
