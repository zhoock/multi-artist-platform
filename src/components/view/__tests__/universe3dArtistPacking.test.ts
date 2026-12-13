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
    }
  }

  return {
    ...actual,
    WebGLRenderer: MockWebGLRenderer,
  };
});

import * as THREE from 'three';
import { Universe3D } from '../Universe3D';
import {
  artistLabelWorldFootprint,
  computeCloudArtistMinSeparationWorld,
  worldLengthToScreenPx,
} from '../universe3dArtistLabelLayout';

function minXySeparation(nodes: THREE.Object3D[]): number {
  let min = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const dx = nodes[i]!.position.x - nodes[j]!.position.x;
      const dy = nodes[i]!.position.y - nodes[j]!.position.y;
      min = Math.min(min, Math.hypot(dx, dy));
    }
  }
  return min;
}

describe('Universe3D artist packing', () => {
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

  function packArtists(count: number) {
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 1280, configurable: true });
    Object.defineProperty(container, 'clientHeight', { value: 800, configurable: true });
    const artists = Array.from({ length: count }, (_, i) => ({
      name: `Artist ${i} Name`,
      publicSlug: `artist-${i}`,
      genreCode: 'rock',
    }));
    const universe = new Universe3D(container, artists, {
      disableCameraControls: true,
      embedInContainer: true,
    });
    const nodes = (universe as unknown as { clickableNodes: THREE.Object3D[] }).clickableNodes;
    const clusterSize = Math.sqrt(Math.max(4, count) / 4);
    const diskRadius = 0.78 * clusterSize * 0.62;
    const spreadZHalf = 0.85 * clusterSize * 0.68 * 0.5;
    const minSep = computeCloudArtistMinSeparationWorld({
      clusterSize,
      artistNames: artists.map((a) => a.name),
      diskRadius,
      spreadZHalf,
      count,
    });
    return { universe, container, nodes, minSep };
  }

  test.each([20, 30, 50])(
    'keeps XY separation for %i artists in one cloud',
    (count) => {
      const { universe, container, nodes, minSep } = packArtists(count);
      expect(nodes).toHaveLength(count);
      const xy = minXySeparation(nodes);
      expect(xy).toBeGreaterThanOrEqual(minSep * 0.98);
      universe.destroy();
      container.remove();
    },
    20000
  );

  test('visible label glyphs do not overlap and stay linked to their artist', () => {
    const { universe, container, nodes } = packArtists(12);
    const internals = universe as unknown as {
      targetX: number;
      targetY: number;
      targetZ: number;
      camera: THREE.PerspectiveCamera;
      animate: () => void;
      projectWorldToCanvasPx: (world: THREE.Vector3) => { x: number; y: number };
    };
    const canvas = container.querySelector('canvas')!;
    Object.defineProperty(canvas, 'clientWidth', { value: 1280, configurable: true });
    Object.defineProperty(canvas, 'clientHeight', { value: 800, configurable: true });

    const centroid = new THREE.Vector3();
    const scratch = new THREE.Vector3();
    for (const node of nodes) {
      node.getWorldPosition(scratch);
      centroid.add(scratch);
    }
    centroid.multiplyScalar(1 / nodes.length);
    internals.targetX = centroid.x;
    internals.targetY = centroid.y;
    internals.targetZ = centroid.z + 1.7;

    for (let frame = 0; frame < 45; frame++) {
      internals.animate();
    }

    type Glyph = {
      name: string;
      slug: string;
      cx: number;
      cy: number;
      halfW: number;
      halfH: number;
    };
    const glyphs: Glyph[] = [];
    for (const node of nodes) {
      const sprite = node.userData.label as THREE.Sprite | null;
      if (!sprite?.visible) continue;
      const opacity = (sprite.material as THREE.SpriteMaterial).opacity;
      if (opacity < 0.2) continue;
      expect(node.userData.label).toBe(sprite);
      const name = String(node.userData.name);
      const foot = artistLabelWorldFootprint(name);
      node.getWorldPosition(scratch);
      const distance = internals.camera.position.distanceTo(scratch);
      const spritePx = internals.projectWorldToCanvasPx(sprite.position);
      const centerXPx = worldLengthToScreenPx(
        foot.centerOffsetX,
        distance,
        800,
        internals.camera.fov
      );
      const centerYPx = worldLengthToScreenPx(
        foot.centerOffsetY,
        distance,
        800,
        internals.camera.fov
      );
      const halfW = worldLengthToScreenPx(foot.halfW, distance, 800, internals.camera.fov);
      const halfH = worldLengthToScreenPx(foot.halfH, distance, 800, internals.camera.fov);
      glyphs.push({
        name,
        slug: String(node.userData.publicSlug),
        cx: spritePx.x + centerXPx,
        cy: spritePx.y - centerYPx,
        halfW,
        halfH,
      });
    }

    expect(glyphs.length).toBeGreaterThanOrEqual(2);
    let overlaps = 0;
    for (let i = 0; i < glyphs.length; i++) {
      for (let j = i + 1; j < glyphs.length; j++) {
        const a = glyphs[i]!;
        const b = glyphs[j]!;
        const overlapX = a.halfW + b.halfW + 4 - Math.abs(a.cx - b.cx);
        const overlapY = a.halfH + b.halfH + 4 - Math.abs(a.cy - b.cy);
        if (overlapX > 1 && overlapY > 1) overlaps += 1;
      }
    }
    expect(overlaps).toBe(0);

    internals.camera.updateMatrixWorld(true);
    const raycaster = new THREE.Raycaster();
    raycaster.camera = internals.camera;
    for (const node of nodes) {
      const sprite = node.userData.label as THREE.Sprite | null;
      if (!sprite?.visible) continue;
      if ((sprite.material as THREE.SpriteMaterial).opacity < 0.2) continue;
      sprite.updateMatrixWorld(true);
      const ndc = sprite.position.clone().project(internals.camera);
      raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), internals.camera);
      const hits = raycaster.intersectObject(sprite, false);
      expect(hits.length).toBeGreaterThan(0);
      expect(hits[0]!.object).toBe(sprite);
      expect(node.userData.publicSlug).toBeTruthy();
    }

    universe.destroy();
    container.remove();
  });
});
