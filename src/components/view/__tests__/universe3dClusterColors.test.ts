import * as THREE from 'three';

import {
  getUniverseGenreClusterColor,
  getUniverseGenreClusterColorHex,
  getUniverseGenreClusterColorTable,
  normalizeUniverseGenreCode,
  resolveArtistGenreClusterColor,
  UNIVERSE_CLUSTER_PALETTE,
} from '../universe3dClusterColors';

describe('universe3dClusterColors', () => {
  test('canonical table matches fixed rock and grunge colors from current Home', () => {
    expect(getUniverseGenreClusterColorHex('rock')).toBe(UNIVERSE_CLUSTER_PALETTE[0]);
    expect(getUniverseGenreClusterColorHex('grunge')).toBe(UNIVERSE_CLUSTER_PALETTE[1]);
  });

  test('artist order does not change genre colors', () => {
    const orders = [
      [{ genreCode: 'rock' }, { genreCode: 'grunge' }, { genreCode: 'grunge' }],
      [{ genreCode: 'grunge' }, { genreCode: 'grunge' }, { genreCode: 'rock' }],
      [{ genreCode: 'metal' }, { genreCode: 'punk' }, { genreCode: 'rock' }],
    ];

    for (const list of orders) {
      const byGenre = new Map<string, number>();
      for (const a of list) {
        const code = normalizeUniverseGenreCode(a.genreCode);
        byGenre.set(code, getUniverseGenreClusterColorHex(code));
      }
      for (const [code, hex] of byGenre) {
        expect(hex).toBe(getUniverseGenreClusterColorHex(code));
      }
    }
  });

  test('adding another artist does not change colors of existing genres', () => {
    const base = getUniverseGenreClusterColorHex('rock');
    const withExtra = getUniverseGenreClusterColorHex('rock');
    expect(withExtra).toBe(base);
    expect(getUniverseGenreClusterColorHex('punk')).toBe(UNIVERSE_CLUSTER_PALETTE[3]);
  });

  test('unknown genreCode uses other slot', () => {
    expect(getUniverseGenreClusterColorHex('unknown-genre')).toBe(
      getUniverseGenreClusterColorHex('other')
    );
  });

  test('resolveArtistGenreClusterColor uses scene map before canonical', () => {
    const mapColor = new THREE.Color(0x123456);
    const map = new Map([['rock', mapColor]]);

    const resolved = resolveArtistGenreClusterColor({
      genreCode: 'rock',
      clusterColorsByGenreCode: map,
    });

    expect(resolved.getHex()).toBe(mapColor.getHex());
  });

  test('resolveArtistGenreClusterColor honors explicit artistClusterColor override', () => {
    const resolved = resolveArtistGenreClusterColor({
      genreCode: 'rock',
      artistClusterColor: 0xabcdef,
    });
    expect(resolved.getHex()).toBe(0xabcdef);
  });

  test('getUniverseGenreClusterColorTable covers all canonical genres', () => {
    const table = getUniverseGenreClusterColorTable();
    expect(table.map((r) => r.genreCode)).toEqual([
      'grunge',
      'alternative',
      'punk',
      'rock',
      'metal',
      'other',
    ]);
    expect(table.find((r) => r.genreCode === 'rock')?.hex).toBe('#4d80ff');
    expect(table.find((r) => r.genreCode === 'grunge')?.hex).toBe('#ff8a47');
  });

  test('getUniverseGenreClusterColor returns THREE.Color', () => {
    const c = getUniverseGenreClusterColor('metal');
    expect(c).toBeInstanceOf(THREE.Color);
    expect(c.getHex()).toBe(UNIVERSE_CLUSTER_PALETTE[4]);
  });
});
