import type { MyArchiveArtist } from '@shared/api/archive';

import { isCollectionArtistActive, isCollectionArtistTimeLocked } from './collectionLock';
import type { CollectionRemoveButtonMode } from './collectionArtistRemoveTrace';

export type ResolveCollectionArtistRemoveButtonModeParams = {
  artist: Pick<MyArchiveArtist, 'isActive' | 'lockedUntil'>;
  /** Card is part of a live pending exchange offer. */
  heldByPendingExchange?: boolean;
  /** @deprecated Remove eligibility no longer depends on subscription — kept for call-site compatibility. */
  hasPremiumAccess?: boolean;
  /** @deprecated Remove eligibility no longer depends on billing hold — kept for call-site compatibility. */
  billing?: unknown;
  now: Date;
};

/**
 * Remove UI mode for collection artists.
 * Lock follows API `lockedUntil` only; after it expires, removal is allowed even without active support.
 */
export function resolveCollectionArtistRemoveButtonMode(
  params: ResolveCollectionArtistRemoveButtonModeParams
): CollectionRemoveButtonMode {
  const { artist, now, heldByPendingExchange = false } = params;

  if (heldByPendingExchange) {
    return 'exchange-hold';
  }

  if (!isCollectionArtistActive(artist)) {
    return 'inactive-remove';
  }

  if (isCollectionArtistTimeLocked(artist, now)) {
    return 'time-lock';
  }

  return 'active-remove';
}

/** Menu / confirm removal is allowed only in trash modes (not time-lock). */
export function canTriggerCollectionArtistRemove(
  mode: CollectionRemoveButtonMode,
  options?: { actionBusy?: boolean }
): boolean {
  if (options?.actionBusy) return false;
  return mode === 'active-remove' || mode === 'inactive-remove';
}

export function isCollectionArtistHeldByPendingExchange(
  artistUserId: string,
  heldArtistUserIds: ReadonlySet<string>
): boolean {
  return heldArtistUserIds.has(artistUserId);
}

/** Gift / exchange require active support (premium perks). */
export function isCollectionArtistPremiumPerkDisabled(hasPremiumAccess: boolean): boolean {
  return !hasPremiumAccess;
}

export type CollectionArtistRemoveMenuDisabledParams = {
  artist: Pick<MyArchiveArtist, 'isActive' | 'lockedUntil' | 'isLocked'>;
  mode: CollectionRemoveButtonMode;
  now: Date;
  actionBusy?: boolean;
};

/** Single gate for context-menu «Remove» on collection artist cards. */
export function isCollectionArtistRemoveMenuDisabled(
  params: CollectionArtistRemoveMenuDisabledParams
): boolean {
  const { artist, mode, now, actionBusy } = params;
  if (actionBusy) return true;
  if (isCollectionArtistActive(artist) && isCollectionArtistTimeLocked(artist, now)) {
    return true;
  }
  return !canTriggerCollectionArtistRemove(mode);
}
