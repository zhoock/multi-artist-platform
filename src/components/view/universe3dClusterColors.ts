import * as THREE from 'three';

import { CANONICAL_GENRE_CODES } from '@shared/constants/canonicalGenres';

/** Shared nebula / cluster tint palette (Universe3D + hero profile embed). */
export const UNIVERSE_CLUSTER_PALETTE = [
  0x4d80ff, 0xff8a47, 0x53d8a2, 0xb086ff, 0xf2cd5d, 0x5ec9f5,
] as const;

/**
 * Fixed genre → palette slot (not load-order). rock/grunge match current Home visuals.
 * New canonical genres: add a slot here and reuse UNIVERSE_CLUSTER_PALETTE.
 */
const GENRE_CLUSTER_PALETTE_INDEX: Record<string, number> = {
  rock: 0,
  grunge: 1,
  alternative: 2,
  punk: 3,
  metal: 4,
  other: 5,
};

for (const code of CANONICAL_GENRE_CODES) {
  if (GENRE_CLUSTER_PALETTE_INDEX[code] === undefined) {
    GENRE_CLUSTER_PALETTE_INDEX[code] = GENRE_CLUSTER_PALETTE_INDEX.other!;
  }
}

export function normalizeUniverseGenreCode(genreCode: string | undefined | null): string {
  const code = (genreCode ?? '').trim().toLowerCase();
  if (!code) return 'other';
  return GENRE_CLUSTER_PALETTE_INDEX[code] !== undefined ? code : 'other';
}

/** Canonical cluster / chip color for a genre (0xRRGGBB). */
export function getUniverseGenreClusterColorHex(genreCode: string | undefined | null): number {
  const code = normalizeUniverseGenreCode(genreCode);
  const idx = GENRE_CLUSTER_PALETTE_INDEX[code] ?? GENRE_CLUSTER_PALETTE_INDEX.other!;
  return UNIVERSE_CLUSTER_PALETTE[idx % UNIVERSE_CLUSTER_PALETTE.length]!;
}

export function getUniverseGenreClusterColor(genreCode: string | undefined | null): THREE.Color {
  return new THREE.Color(getUniverseGenreClusterColorHex(genreCode));
}

/** Stable genre → color table for UI/tests (same hex as scene). */
export function getUniverseGenreClusterColorTable(): ReadonlyArray<{
  genreCode: string;
  hex: string;
}> {
  return CANONICAL_GENRE_CODES.map((code) => ({
    genreCode: code,
    hex: `#${getUniverseGenreClusterColorHex(code).toString(16).padStart(6, '0')}`,
  }));
}

export function universeClusterColorToCss(color: THREE.Color): string {
  return `#${color.getHexString()}`;
}

/**
 * Chip / UI tint: scene map (filled in buildClusters), optional per-artist override, else canonical.
 */
export function resolveArtistGenreClusterColor(options: {
  genreCode: string;
  clusterColorsByGenreCode?: ReadonlyMap<string, THREE.Color>;
  artistClusterColor?: number;
}): THREE.Color {
  if (typeof options.artistClusterColor === 'number') {
    return new THREE.Color(options.artistClusterColor);
  }

  const code = normalizeUniverseGenreCode(options.genreCode);
  const fromMap = options.clusterColorsByGenreCode?.get(code);
  if (fromMap) {
    return fromMap;
  }

  return getUniverseGenreClusterColor(code);
}
