/**
 * Thin public catalog models for Artist Page first paint.
 * Not interchangeable with full `AlbumEditable` (no tracks/lyrics/details/buttons).
 */

import { coverImgFromStorageField } from '@shared/lib/albumCoverStorage';

export interface CatalogAlbum {
  albumId: string;
  /** Public album slug — same as albumId in current data model. */
  slug: string;
  title: string;
  cover: string;
  releaseDate: string;
  trackCount: number;
  /** Listable tracks with stems for public Mixer (`stemsTrackCount` from thin catalog API). */
  stemsTrackCount: number;
  /** Sum of track durations in seconds. */
  duration: number;
  userId: string;
  isPublished: boolean;
  isPublic: boolean;
  /** Present when API applies admin copyright restriction to catalog projection. */
  copyrightRestricted?: boolean;
  /** Viewer needs entitlement for at least one listed track. */
  hasLockedTracks: boolean;
  /**
   * Album has ≥1 non-hidden track with stems in Storage.
   * Public Mixer lists only albums where this is true.
   */
  hasStems: boolean;
}

export function isCatalogAlbum(value: unknown): value is CatalogAlbum {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.albumId === 'string' &&
    v.albumId.trim().length > 0 &&
    typeof v.title === 'string' &&
    typeof v.cover === 'string' &&
    typeof v.trackCount === 'number' &&
    typeof v.userId === 'string'
  );
}

export function normalizeCatalogAlbum(raw: unknown): CatalogAlbum | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  const albumId = typeof v.albumId === 'string' ? v.albumId.trim() : '';
  if (!albumId) return null;

  const title = typeof v.title === 'string' ? v.title : '';
  const slug = typeof v.slug === 'string' && v.slug.trim() ? v.slug.trim() : albumId;

  return {
    albumId,
    slug,
    title,
    cover: coverImgFromStorageField(v.cover),
    releaseDate: typeof v.releaseDate === 'string' ? v.releaseDate : '',
    trackCount: typeof v.trackCount === 'number' && !Number.isNaN(v.trackCount) ? v.trackCount : 0,
    stemsTrackCount:
      typeof v.stemsTrackCount === 'number' && !Number.isNaN(v.stemsTrackCount)
        ? v.stemsTrackCount
        : 0,
    duration: typeof v.duration === 'number' && !Number.isNaN(v.duration) ? v.duration : 0,
    userId: typeof v.userId === 'string' ? v.userId : '',
    isPublished: v.isPublished === true,
    isPublic: v.isPublic !== false,
    ...(v.copyrightRestricted === true ? { copyrightRestricted: true } : {}),
    hasLockedTracks: v.hasLockedTracks === true,
    hasStems: v.hasStems === true,
  };
}
