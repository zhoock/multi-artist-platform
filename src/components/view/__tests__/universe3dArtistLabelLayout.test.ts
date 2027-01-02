import * as THREE from 'three';
import {
  artistLabelWorldFootprint,
  artistLabelWorldHalfExtents,
  computeCloudArtistMinSeparationWorld,
  countScreenLabelOverlaps,
  estimateArtistLabelScreenRectPx,
  isPointInArtistLabelPlanetBridgePx,
  maxArtistLabelWorldDiameter,
  measureArtistLabelCanvasExtents,
  resolveScreenLabelLayout,
  ARTIST_LABEL_SPRITE_WORLD,
  type ScreenLabelRect,
} from '../universe3dArtistLabelLayout';

describe('universe3dArtistLabelLayout', () => {
  beforeAll(() => {
    if (typeof document === 'undefined') {
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    document.body.appendChild(canvas);
  });

  test('long Cyrillic names produce label diameter larger than legacy cloud cap', () => {
    const names = ['Собачьи Маски', 'Смоляное чучелко'];
    const diameter = maxArtistLabelWorldDiameter(names);
    expect(diameter).toBeGreaterThan(0.22);
    expect(diameter).toBeLessThanOrEqual(ARTIST_LABEL_SPRITE_WORLD.scaleX + 0.02);
  });

  test('computeCloudArtistMinSeparationWorld respects label footprint for two artists', () => {
    const clusterSize = 1;
    const diskRadius = 0.78 * clusterSize * 0.62;
    const spreadZHalf = 0.85 * clusterSize * 0.68 * 0.5;
    const names = ['Собачьи Маски', 'Смоляное чучелко'];
    const minSep = computeCloudArtistMinSeparationWorld({
      clusterSize,
      artistNames: names,
      diskRadius,
      spreadZHalf,
      count: 2,
    });
    expect(minSep).toBeGreaterThanOrEqual(maxArtistLabelWorldDiameter(names) + 0.08);
  });

  test('resolveScreenLabelLayout separates overlapping rectangles', () => {
    const items: ScreenLabelRect[] = [
      { id: 0, cx: 400, cy: 300, halfW: 90, halfH: 14, offsetX: 0, offsetY: 0 },
      { id: 1, cx: 410, cy: 298, halfW: 95, halfH: 14, offsetX: 0, offsetY: 0 },
    ];
    resolveScreenLabelLayout(items, { iterations: 20, paddingPx: 8 });

    const ax = items[0]!.cx + items[0]!.offsetX;
    const bx = items[1]!.cx + items[1]!.offsetX;
    const ay = items[0]!.cy + items[0]!.offsetY;
    const by = items[1]!.cy + items[1]!.offsetY;
    const overlapX = items[0]!.halfW + items[1]!.halfW + 8 - Math.abs(ax - bx);
    const overlapY = items[0]!.halfH + items[1]!.halfH + 8 - Math.abs(ay - by);
    expect(overlapX <= 0 || overlapY <= 0).toBe(true);
  });

  test('artist label glyph box is centered on sprite (dot sits under name center)', () => {
    const foot = artistLabelWorldFootprint('Смоляное чучелко');
    expect(Math.abs(foot.centerOffsetX)).toBeLessThan(0.01);
  });

  test('measureArtistLabelCanvasExtents returns sensible width in jsdom', () => {
    const ext = measureArtistLabelCanvasExtents('Beatles');
    expect(ext.textWidth).toBeGreaterThan(10);
    expect(ext.lineCount).toBeGreaterThanOrEqual(1);
    const { halfW } = artistLabelWorldHalfExtents('Beatles');
    expect(halfW).toBeGreaterThan(0.05);
    expect(halfW).toBeLessThan(ARTIST_LABEL_SPRITE_WORLD.scaleX);
  });

  test('estimateArtistLabelScreenRectPx lifts label above anchor', () => {
    const rect = estimateArtistLabelScreenRectPx({
      name: 'Test Artist',
      anchorScreenX: 200,
      anchorScreenY: 200,
      distance: 2,
      viewportHeightPx: 800,
      cameraFovDeg: 50,
    });
    expect(rect.cy).toBeLessThan(200);
    expect(rect.halfW).toBeGreaterThan(20);
  });

  test('screen layout offsets stay within an explicit max radius', () => {
    const items: ScreenLabelRect[] = [
      { id: 0, cx: 100, cy: 100, halfW: 80, halfH: 12, offsetX: 0, offsetY: 0 },
      { id: 1, cx: 105, cy: 100, halfW: 80, halfH: 12, offsetX: 0, offsetY: 0 },
      { id: 2, cx: 110, cy: 100, halfW: 80, halfH: 12, offsetX: 0, offsetY: 0 },
    ];
    resolveScreenLabelLayout(items, { maxOffsetPx: 40 });
    for (const item of items) {
      expect(Math.hypot(item.offsetX, item.offsetY)).toBeLessThanOrEqual(40 + 1e-6);
    }
  });

  test('default offset budget separates labels that a 56px cap cannot', () => {
    const items: ScreenLabelRect[] = [
      { id: 0, cx: 400, cy: 300, halfW: 80, halfH: 70, offsetX: 0, offsetY: 0 },
      { id: 1, cx: 406, cy: 304, halfW: 80, halfH: 70, offsetX: 0, offsetY: 0 },
    ];
    const capped = items.map((item) => ({ ...item }));
    resolveScreenLabelLayout(capped, { maxOffsetPx: 56, paddingPx: 6 });
    expect(countScreenLabelOverlaps(capped, 6)).toBeGreaterThan(0);

    resolveScreenLabelLayout(items, { paddingPx: 6 });
    expect(countScreenLabelOverlaps(items, 6)).toBe(0);
    for (const item of items) {
      expect(Math.hypot(item.offsetX, item.offsetY)).toBeGreaterThan(56);
    }
  });

  test('a stack of coincident labels separates without overlaps', () => {
    const items: ScreenLabelRect[] = Array.from({ length: 12 }, (_, id) => ({
      id,
      cx: 500,
      cy: 400,
      halfW: 70,
      halfH: 14,
      offsetX: 0,
      offsetY: 0,
    }));
    resolveScreenLabelLayout(items, { paddingPx: 6, iterations: 24 });
    expect(countScreenLabelOverlaps(items, 6)).toBe(0);
  });

  test('name–planet bridge detects pointer between sprite bottom and sphere top', () => {
    const base = {
      labelCx: 200,
      labelCy: 140,
      labelHalfW: 72,
      labelHalfH: 12,
      anchorPx: 200,
      anchorPy: 200,
      spriteBottomPx: 156,
      sphereRadiusPx: 10,
    };
    expect(isPointInArtistLabelPlanetBridgePx({ ...base, px: 200, py: 170 })).toBe(true);
    expect(isPointInArtistLabelPlanetBridgePx({ ...base, px: 200, py: 152 })).toBe(false);
    expect(isPointInArtistLabelPlanetBridgePx({ ...base, px: 200, py: 188 })).toBe(false);
    expect(isPointInArtistLabelPlanetBridgePx({ ...base, px: 240, py: 170 })).toBe(false);
  });

  test('name–planet bridge ignores neighboring artist columns', () => {
    const leftArtist = {
      labelCx: 120,
      labelCy: 100,
      labelHalfW: 40,
      labelHalfH: 10,
      anchorPx: 120,
      anchorPy: 160,
      spriteBottomPx: 112,
      sphereRadiusPx: 8,
    };
    const betweenPx = 170;
    expect(
      isPointInArtistLabelPlanetBridgePx({
        ...leftArtist,
        px: betweenPx,
        py: 130,
      })
    ).toBe(false);
  });

  test('screen solver stays interactive for a dense visible set', () => {
    const items: ScreenLabelRect[] = Array.from({ length: 80 }, (_, id) => ({
      id,
      cx: (id % 10) * 40,
      cy: Math.floor(id / 10) * 18,
      halfW: 72,
      halfH: 14,
      offsetX: 0,
      offsetY: 0,
    }));
    const started = performance.now();
    resolveScreenLabelLayout(items, { paddingPx: 6, iterations: 12 });
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(16);
    expect(countScreenLabelOverlaps(items, 6)).toBe(0);
  });
});
