import * as THREE from 'three';

import { createUniverse3dArtistCardGenreChip } from '../universe3dArtistCardGenreChip';
import {
  getUniverseGenreClusterColorHex,
  resolveArtistGenreClusterColor,
  UNIVERSE_CLUSTER_PALETTE,
} from '../universe3dClusterColors';

function parseInlineBackgroundColorHex(el: HTMLElement): number {
  const raw = el.style.backgroundColor.trim();
  const hexMatch = /^#([0-9a-f]{6})$/i.exec(raw);
  if (hexMatch) {
    return Number.parseInt(hexMatch[1]!, 16);
  }
  const rgbMatch = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i.exec(raw);
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    return (r << 16) + (g << 8) + b;
  }
  throw new Error(`Unexpected backgroundColor: ${raw}`);
}

describe('universe3d artist card genre chip', () => {
  test('createUniverse3dArtistCardGenreChip renders dot with cluster color', () => {
    const color = new THREE.Color(getUniverseGenreClusterColorHex('grunge'));
    const chip = createUniverse3dArtistCardGenreChip('Grunge', color);

    expect(chip.className).toBe('universe3d-card__chip');
    expect(chip.querySelector('.universe3d-card__chip-label')?.textContent).toBe('Grunge');

    const dot = chip.querySelector('.universe3d-card__chip-dot');
    expect(dot).not.toBeNull();
    expect(dot?.getAttribute('aria-hidden')).toBe('true');
    expect(parseInlineBackgroundColorHex(dot as HTMLElement)).toBe(color.getHex());
  });

  test('resolveArtistGenreClusterColor uses canonical color by genreCode', () => {
    const resolved = resolveArtistGenreClusterColor({ genreCode: 'grunge' });
    expect(resolved.getHex()).toBe(UNIVERSE_CLUSTER_PALETTE[1]);
  });

  test('resolveArtistGenreClusterColor uses cluster map when provided', () => {
    const mapColor = new THREE.Color(0x53d8a2);
    const map = new Map([['punk', mapColor]]);

    const resolved = resolveArtistGenreClusterColor({
      genreCode: 'punk',
      clusterColorsByGenreCode: map,
    });

    expect(resolved.getHex()).toBe(mapColor.getHex());
  });
});
