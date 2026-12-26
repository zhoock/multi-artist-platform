import type { BillingSnapshot } from '@shared/api/billing';

export interface ArchiveStatus {
  isPremium: boolean;
  artistInArchive: boolean;
  artistActiveInArchive?: boolean;
  slotsUsed: number;
  slotsLimit: number;
}

export interface MyArchiveArtist {
  id: string;
  artistUserId: string;
  slug: string;
  name: string;
  genreCode: string;
  genreLabel: { en: string; ru: string };
  cover: string | null;
  addedAt: string;
  isActive: boolean;
  lockedUntil: string | null;
  isLocked: boolean;
  isGift?: boolean;
}

export interface MyArchiveData {
  isPremium: boolean;
  slotsUsed: number;
  slotsLimit: number;
  inactiveCount?: number;
  subscriptionExpiresAt?: string | null;
  billing: BillingSnapshot;
  artists: MyArchiveArtist[];
}

export type ArchiveApiErrorCode =
  | 'ARCHIVE_SLOTS_LIMIT'
  | 'ARCHIVE_SUBSCRIPTION_REQUIRED'
  | 'ARCHIVE_ACTIVATION_LIMIT'
  | 'ARCHIVE_ARTIST_LOCKED'
  | 'ARCHIVE_ARTIST_IN_EXCHANGE'
  | 'ARCHIVE_SELF_ADD'
  | 'UNAUTHORIZED'
  | 'UNKNOWN';

export class ArchiveApiError extends Error {
  constructor(
    message: string,
    public readonly code: ArchiveApiErrorCode,
    public readonly status?: number
  ) {
    super(message);
    this.name = 'ArchiveApiError';
  }
}
