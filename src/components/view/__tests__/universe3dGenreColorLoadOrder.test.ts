/**
 * Stability check: cluster / chip colors vs artist catalog order (test fixtures only).
 */
jest.mock('../universe3dClusterLabelCanvas', () => {
  const actual = jest.requireActual<typeof import('../universe3dClusterLabelCanvas')>(
    '../universe3dClusterLabelCanvas'
  );
  return {
    ...actual,
    drawNebulaClusterLabelOnCanvas: jest.fn(),
  };
});

jest.mock('three', () => {
  const actual = jest.requireActual<typeof import('three')>('three');

  class MockWebGLRenderer {
    domElement: HTMLCanvasElement;
    setSize = jest.fn();
    setPixelRatio = jest.fn();
    render = jest.fn();
    dispose = jest.fn();

    constructor() {
      this.domElement = document.createElement('canvas');
      Object.defineProperty(this.domElement, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({
          left: 0,
          top: 0,
          width: 800,
          height: 400,
          right: 800,
          bottom: 400,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }),
      });
    }
  }

  return {
    ...actual,
    WebGLRenderer: MockWebGLRenderer,
  };
});

import * as THREE from 'three';

import {
  getUniverseGenreClusterColorHex,
  getUniverseGenreClusterColorTable,
  normalizeUniverseGenreCode,
  resolveArtistGenreClusterColor,
} from '../universe3dClusterColors';
import type { SceneArtist } from '../universe3dTypes';
import { Universe3D } from '../Universe3D';

/** Mirrors current public catalog (not mutated in prod). */
const CATALOG_ARTISTS: SceneArtist[] = [
  { name: 'Beatles', publicSlug: 'beatles', genreCode: 'rock' },
  { name: 'Смоляное чучелко', publicSlug: 'smolyanoe-chuchelko', genreCode: 'grunge' },
  { name: 'Собачьи Маски', publicSlug: 'artist-3', genreCode: 'grunge' },
];

type LoadOrderScenario = {
  id: string;
  artists: SceneArtist[];
};

function hexFromColor(c: THREE.Color): string {
  return `#${c.getHexString()}`;
}

function canonicalHexByGenre(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of getUniverseGenreClusterColorTable()) {
    out[row.genreCode] = row.hex;
  }
  return out;
}

function readBuildClustersGenreColors(universe: Universe3D): Record<string, string> {
  const map = (universe as unknown as { clusterColorsByGenreCode: Map<string, THREE.Color> })
    .clusterColorsByGenreCode;
  const out: Record<string, string> = {};
  for (const [code, color] of map) {
    out[code] = hexFromColor(color);
  }
  return out;
}

function readMeshBaseColors(universe: Universe3D): Record<string, string> {
  const meshes = (universe as unknown as { clickableNodes: THREE.Mesh[] }).clickableNodes;
  const out: Record<string, string> = {};
  for (const mesh of meshes) {
    const data = mesh.userData as SceneArtist & { baseColor?: THREE.Color };
    const code = normalizeUniverseGenreCode(data.genreCode);
    const base = data.baseColor;
    if (base instanceof THREE.Color) {
      out[`${data.publicSlug}:${code}`] = hexFromColor(base);
    }
  }
  return out;
}

function readChipColors(universe: Universe3D, artists: SceneArtist[]): Record<string, string> {
  const map = (universe as unknown as { clusterColorsByGenreCode: Map<string, THREE.Color> })
    .clusterColorsByGenreCode;
  const out: Record<string, string> = {};
  for (const artist of artists) {
    const code = normalizeUniverseGenreCode(artist.genreCode);
    const color = resolveArtistGenreClusterColor({
      genreCode: code,
      clusterColorsByGenreCode: map,
      artistClusterColor: artist.clusterColor,
    });
    out[artist.publicSlug] = hexFromColor(color);
  }
  return out;
}

function createUniverseForArtists(artists: SceneArtist[]): Universe3D {
  const container = document.createElement('div');
  Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true });
  Object.defineProperty(container, 'clientHeight', { value: 400, configurable: true });
  document.body.appendChild(container);

  return new Universe3D(
    container,
    artists.map((a) => ({ ...a })),
    {
      disableCameraControls: true,
      embedInContainer: true,
    }
  );
}

describe('Universe3D genre colors vs catalog load order', () => {
  beforeAll(() => {
    class ResizeObserverMock {
      observe = jest.fn();
      disconnect = jest.fn();
      unobserve = jest.fn();
    }
    Object.defineProperty(globalThis, 'ResizeObserver', {
      configurable: true,
      writable: true,
      value: ResizeObserverMock,
    });
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  });

  const scenarios: LoadOrderScenario[] = [
    { id: 'api-order', artists: [...CATALOG_ARTISTS] },
    {
      id: 'grunge-before-rock',
      artists: [CATALOG_ARTISTS[1]!, CATALOG_ARTISTS[2]!, CATALOG_ARTISTS[0]!].map((a) => ({
        ...a,
      })),
    },
    {
      id: 'shuffled',
      artists: [CATALOG_ARTISTS[2]!, CATALOG_ARTISTS[0]!, CATALOG_ARTISTS[1]!].map((a) => ({
        ...a,
      })),
    },
    {
      id: 'with-extra-same-genres',
      artists: [
        ...CATALOG_ARTISTS,
        { name: 'Extra Rock', publicSlug: '__test__rock-extra', genreCode: 'rock' },
        { name: 'Extra Grunge', publicSlug: '__test__grunge-extra', genreCode: 'grunge' },
      ].map((a) => ({ ...a })),
    },
  ];

  test('buildClusters map stable across load orders; mesh + chip match cluster map', () => {
    const baselineCanonical = canonicalHexByGenre();
    const baselineOrder = readBuildClustersGenreColors(
      createUniverseForArtists(scenarios[0]!.artists)
    );
    const catalogGenres = Object.keys(baselineOrder);

    for (const scenario of scenarios) {
      const universe = createUniverseForArtists(scenario.artists);
      const clusterColors = readBuildClustersGenreColors(universe);
      const meshColors = readMeshBaseColors(universe);
      const chipColors = readChipColors(universe, scenario.artists);

      for (const genre of catalogGenres) {
        expect(clusterColors[genre]).toBe(baselineOrder[genre]);
        expect(clusterColors[genre]).toBe(baselineCanonical[genre]);
      }

      expect(clusterColors.rock).toBe('#4d80ff');
      expect(clusterColors.grunge).toBe('#ff8a47');

      for (const artist of scenario.artists) {
        if (artist.publicSlug.startsWith('__preview__')) continue;
        const code = normalizeUniverseGenreCode(artist.genreCode);
        const meshKey = `${artist.publicSlug}:${code}`;
        expect(meshColors[meshKey]).toBe(clusterColors[code]);
        expect(chipColors[artist.publicSlug]).toBe(clusterColors[code]);
      }

      universe.destroy();
    }
  });

  test('report rows for all canonical genres (reference vs each scenario)', () => {
    const baselineCanonical = canonicalHexByGenre();
    const baselineClusters = readBuildClustersGenreColors(
      createUniverseForArtists(CATALOG_ARTISTS)
    );

    const rows: Array<{
      scenario: string;
      genreCode: string;
      baseline: string;
      after: string;
      match: boolean;
    }> = [];

    for (const scenario of scenarios) {
      const universe = createUniverseForArtists(scenario.artists);
      const after = readBuildClustersGenreColors(universe);
      for (const code of Object.keys(baselineCanonical)) {
        const base = baselineClusters[code] ?? baselineCanonical[code]!;
        const next = after[code] ?? baselineCanonical[code]!;
        rows.push({
          scenario: scenario.id,
          genreCode: code,
          baseline: base,
          after: next,
          match: base === next,
        });
      }
      universe.destroy();
    }

    console.table(rows);

    expect(rows.every((r) => r.match)).toBe(true);
    expect(getUniverseGenreClusterColorHex('rock')).toBe(0x4d80ff);
    expect(getUniverseGenreClusterColorHex('grunge')).toBe(0xff8a47);
  });
});
