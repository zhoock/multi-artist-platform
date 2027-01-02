import * as THREE from 'three';

/** Canvas layout for artist name sprites (must stay in sync with Universe3D label drawing). */
export const ARTIST_LABEL_CANVAS = {
  width: 256,
  height: 64,
  font: '24px Arial',
  textX: 10,
  /** First line baseline in canvas pixels (more space below glyphs → sits closer to artist point). */
  textBaselineY: 32,
  lineHeight: 24,
  pad: 4,
} as const;

/** Horizontal origin for a line when each line is centered on the label canvas. */
export function artistLabelCenteredLineX(canvasWidth: number, lineWidth: number): number {
  return (canvasWidth - lineWidth) / 2;
}

export const ARTIST_LABEL_SPRITE_WORLD = {
  scaleX: 0.5,
  scaleY: 0.12,
  /** Vertical lift of the label anchor above the artist point (world units). */
  baseYOffset: 0.05,
} as const;

/** Extra gap between artist points after label footprint is accounted for. */
export const ARTIST_LABEL_SEPARATION_PAD_WORLD = 0.08;

/** Sphere geometry radius on artist nav points (must match Universe3D cloud placement). */
export const ARTIST_POINT_MESH_RADIUS = 0.07;

export function artistPointWorldRadiusFromMeshScale(meshScale: number): number {
  return ARTIST_POINT_MESH_RADIUS * meshScale;
}

/**
 * Screen-pixel hit corridor between the drawn name and the artist point,
 * using only the horizontal overlap of label glyphs and the point sphere.
 */
export function isPointInArtistLabelPlanetBridgePx(options: {
  px: number;
  py: number;
  labelCx: number;
  labelCy: number;
  labelHalfW: number;
  labelHalfH: number;
  anchorPx: number;
  anchorPy: number;
  spriteBottomPx: number;
  sphereRadiusPx: number;
  padPx?: number;
}): boolean {
  const pad = options.padPx ?? 2;
  const bridgeTop = options.spriteBottomPx;
  const bridgeBottom = options.anchorPy - options.sphereRadiusPx;
  if (bridgeTop + pad >= bridgeBottom - pad) {
    return false;
  }

  if (options.py <= bridgeTop + pad || options.py >= bridgeBottom - pad) {
    return false;
  }

  const labelLeft = options.labelCx - options.labelHalfW;
  const labelRight = options.labelCx + options.labelHalfW;
  const sphereLeft = options.anchorPx - options.sphereRadiusPx;
  const sphereRight = options.anchorPx + options.sphereRadiusPx;
  const left = Math.max(labelLeft, sphereLeft) - pad;
  const right = Math.min(labelRight, sphereRight) + pad;
  if (right - left < 1) {
    return false;
  }

  return options.px >= left && options.px <= right;
}

/** Volume-based pack coefficients (shared with Universe3D cloud placement). */
export const CLOUD_ARTIST_PACK = {
  packFr: 0.52,
  minSepFloorFr: 0.052,
  /** Raised vs legacy 0.22 so point spacing can host full-width sprites at clusterSize 1. */
  minSepCapFr: 0.58,
} as const;

export type ArtistLabelCanvasExtents = {
  textWidth: number;
  textHeight: number;
  lineCount: number;
};

export type ScreenLabelRect = {
  id: number;
  /** Anchor center in layer/canvas pixels (before layout offset). */
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
  /** Layout solver adjusts these; starts at 0. */
  offsetX: number;
  offsetY: number;
};

let measureCtx: CanvasRenderingContext2D | null = null;

function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') {
    return null;
  }
  if (!measureCtx) {
    const canvas = document.createElement('canvas');
    measureCtx = canvas.getContext('2d');
    if (measureCtx) {
      measureCtx.font = ARTIST_LABEL_CANVAS.font;
    }
  }
  return measureCtx;
}

function splitArtistNameToLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let currentLine = '';

  for (const word of words) {
    const testLine = currentLine ? `${currentLine} ${word}` : word;
    if (ctx.measureText(testLine).width > maxWidth && currentLine) {
      lines.push(currentLine.trim());
      currentLine = word;
    } else {
      currentLine = testLine;
    }
  }

  if (currentLine.trim()) {
    lines.push(currentLine.trim());
  }

  return lines;
}

function truncateArtistLine(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (!text) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;

  const ellipsis = '…';
  let truncated = text;

  while (truncated.length > 0) {
    truncated = truncated.slice(0, -1);
    const candidate = `${truncated}${ellipsis}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      return candidate;
    }
  }

  return ctx.measureText(ellipsis).width <= maxWidth ? ellipsis : '';
}

/** Matches displayed lines in Universe3D `createArtistLabelSprite`. */
export function measureArtistLabelCanvasExtents(name: string): ArtistLabelCanvasExtents {
  const maxWidth = ARTIST_LABEL_CANVAS.width - 20;
  const ctx = getMeasureCtx();
  if (!ctx) {
    const len = Math.max(1, name.length);
    const approx = Math.min(maxWidth, len * 12);
    return {
      textWidth: approx,
      textHeight: ARTIST_LABEL_CANVAS.lineHeight,
      lineCount: 1,
    };
  }

  ctx.font = ARTIST_LABEL_CANVAS.font;
  const lines = splitArtistNameToLines(ctx, name, maxWidth);

  let displayLines: string[];
  if (lines.length <= 2) {
    displayLines = lines;
  } else {
    const firstLine = lines[0] ?? '';
    let secondLine = lines[1] ?? '';
    while (ctx.measureText(`${secondLine}…`).width > maxWidth && secondLine.length > 0) {
      secondLine = secondLine.slice(0, -1);
    }
    displayLines = [firstLine, `${secondLine}…`];
  }

  displayLines = displayLines.map((line) => truncateArtistLine(ctx, line, maxWidth));

  let textWidth = 0;
  for (const line of displayLines) {
    textWidth = Math.max(textWidth, ctx.measureText(line).width);
  }

  const lineCount = Math.max(1, displayLines.length);
  const textHeight = lineCount * ARTIST_LABEL_CANVAS.lineHeight;

  return { textWidth, textHeight, lineCount };
}

export type ArtistLabelWorldFootprint = {
  halfW: number;
  halfH: number;
  /** Text center relative to the sprite center, world units (sprite +X right, +Y up). */
  centerOffsetX: number;
  centerOffsetY: number;
};

/** Glyph box of the drawn name, not the full transparent label canvas. */
export function artistLabelWorldFootprint(name: string): ArtistLabelWorldFootprint {
  const { textWidth, lineCount } = measureArtistLabelCanvasExtents(name);
  const { width, height, lineHeight, pad, textBaselineY } = ARTIST_LABEL_CANVAS;
  const { scaleX, scaleY } = ARTIST_LABEL_SPRITE_WORLD;
  const startY = textBaselineY;

  const left = artistLabelCenteredLineX(width, textWidth);
  const right = left + textWidth;
  const top = startY - lineHeight * 0.8;
  const bottom = startY + (lineCount - 1) * lineHeight + lineHeight * 0.25;

  const centerCanvasX = (left + right) / 2;
  const centerCanvasY = (top + bottom) / 2;
  const padX = (pad / width) * scaleX;
  const padY = (pad / height) * scaleY;

  return {
    halfW: ((right - left) / 2 / width) * scaleX + padX,
    halfH: ((bottom - top) / 2 / height) * scaleY + padY,
    centerOffsetX: ((centerCanvasX - width / 2) / width) * scaleX,
    centerOffsetY: ((height / 2 - centerCanvasY) / height) * scaleY,
  };
}

export function artistLabelWorldHalfExtents(name: string): { halfW: number; halfH: number } {
  const { halfW, halfH } = artistLabelWorldFootprint(name);
  return { halfW, halfH };
}

/**
 * Disk radius that can hold `count` points with center spacing `minDist`
 * (circle packing plus a small margin). Used to grow the cloud instead of
 * shrinking the minimum separation.
 */
export function requiredDiskRadiusForLabelPack(count: number, minDist: number): number {
  if (count <= 1 || minDist <= 0) {
    return 0;
  }
  const area = count * minDist * minDist * 0.98;
  return Math.sqrt(area / Math.PI) + minDist * 0.2;
}

export function maxArtistLabelWorldDiameter(names: string[]): number {
  if (names.length === 0) {
    return ARTIST_LABEL_SPRITE_WORLD.scaleX;
  }
  let maxW = 0;
  for (const name of names) {
    maxW = Math.max(maxW, artistLabelWorldHalfExtents(name).halfW * 2);
  }
  return maxW;
}

/**
 * Minimum center-to-center distance for artist points inside a cloud,
 * large enough for the widest label sprite plus a small pad.
 */
export function computeCloudArtistMinSeparationWorld(options: {
  clusterSize: number;
  artistNames: string[];
  diskRadius: number;
  spreadZHalf: number;
  count: number;
}): number {
  const { clusterSize, artistNames, diskRadius, spreadZHalf, count } = options;
  const cylVolume = Math.PI * diskRadius * diskRadius * (2 * spreadZHalf);
  let minDist = CLOUD_ARTIST_PACK.packFr * Math.pow(cylVolume / Math.max(count, 1), 1 / 3);
  minDist = Math.max(
    clusterSize * CLOUD_ARTIST_PACK.minSepFloorFr,
    Math.min(clusterSize * CLOUD_ARTIST_PACK.minSepCapFr, minDist)
  );

  const labelDiameter = maxArtistLabelWorldDiameter(artistNames);
  const labelAware = labelDiameter + ARTIST_LABEL_SEPARATION_PAD_WORLD;
  const spherePad = 0.14;

  return Math.max(minDist, labelAware + spherePad);
}

export function worldLengthToScreenPx(
  worldLength: number,
  distance: number,
  viewportHeightPx: number,
  cameraFovDeg: number
): number {
  const vFov = (cameraFovDeg * Math.PI) / 180;
  const worldVisibleH = 2 * Math.tan(vFov / 2) * Math.max(distance, 1e-3);
  const pxPerWorld = viewportHeightPx / worldVisibleH;
  return worldLength * pxPerWorld;
}

export function estimateArtistLabelScreenRectPx(options: {
  name: string;
  anchorScreenX: number;
  anchorScreenY: number;
  distance: number;
  viewportHeightPx: number;
  cameraFovDeg: number;
}): { cx: number; cy: number; halfW: number; halfH: number } {
  const foot = artistLabelWorldFootprint(options.name);
  const halfWPx = worldLengthToScreenPx(
    foot.halfW,
    options.distance,
    options.viewportHeightPx,
    options.cameraFovDeg
  );
  const halfHPx = worldLengthToScreenPx(
    foot.halfH,
    options.distance,
    options.viewportHeightPx,
    options.cameraFovDeg
  );
  const liftPx = worldLengthToScreenPx(
    ARTIST_LABEL_SPRITE_WORLD.baseYOffset,
    options.distance,
    options.viewportHeightPx,
    options.cameraFovDeg
  );
  const centerXPx = worldLengthToScreenPx(
    foot.centerOffsetX,
    options.distance,
    options.viewportHeightPx,
    options.cameraFovDeg
  );
  const centerYPx = worldLengthToScreenPx(
    foot.centerOffsetY,
    options.distance,
    options.viewportHeightPx,
    options.cameraFovDeg
  );

  return {
    cx: options.anchorScreenX + centerXPx,
    cy: options.anchorScreenY - liftPx - centerYPx,
    halfW: halfWPx,
    halfH: halfHPx,
  };
}

function clampOffsetMagnitude(ox: number, oy: number, maxPx: number): { ox: number; oy: number } {
  const len = Math.hypot(ox, oy);
  if (len <= maxPx || len < 1e-6) {
    return { ox, oy };
  }
  const s = maxPx / len;
  return { ox: ox * s, oy: oy * s };
}

/** Travel budget around the artist anchor. Scales with the glyph box so a fixed 56px cap cannot re-overlap long names. */
export function artistLabelMaxOffsetPx(item: ScreenLabelRect, fixedMaxPx?: number): number {
  if (fixedMaxPx !== undefined) {
    return fixedMaxPx;
  }
  const span = Math.max(item.halfW, item.halfH);
  return span * 6 + 12;
}

export function screenLabelPairOverlaps(
  a: ScreenLabelRect,
  b: ScreenLabelRect,
  paddingPx: number
): boolean {
  const overlapX = a.halfW + b.halfW + paddingPx - Math.abs(a.cx + a.offsetX - (b.cx + b.offsetX));
  const overlapY = a.halfH + b.halfH + paddingPx - Math.abs(a.cy + a.offsetY - (b.cy + b.offsetY));
  return overlapX > 0.5 && overlapY > 0.5;
}

export function countScreenLabelOverlaps(items: ScreenLabelRect[], paddingPx = 6): number {
  let count = 0;
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (screenLabelPairOverlaps(items[i]!, items[j]!, paddingPx)) {
        count += 1;
      }
    }
  }
  return count;
}

function axisRoom(item: ScreenLabelRect, axis: 'x' | 'y', maxPx: number): number {
  const along = Math.abs(axis === 'x' ? item.offsetX : item.offsetY);
  return Math.max(0, maxPx - along);
}

function relaxOverlappingPair(
  a: ScreenLabelRect,
  b: ScreenLabelRect,
  paddingPx: number,
  gain: number,
  maxFor: (item: ScreenLabelRect) => number
): boolean {
  const ax = a.cx + a.offsetX;
  const ay = a.cy + a.offsetY;
  const bx = b.cx + b.offsetX;
  const by = b.cy + b.offsetY;
  const overlapX = a.halfW + b.halfW + paddingPx - Math.abs(ax - bx);
  const overlapY = a.halfH + b.halfH + paddingPx - Math.abs(ay - by);
  if (overlapX <= 0 || overlapY <= 0) {
    return false;
  }

  const roomX = axisRoom(a, 'x', maxFor(a)) + axisRoom(b, 'x', maxFor(b));
  const roomY = axisRoom(a, 'y', maxFor(a)) + axisRoom(b, 'y', maxFor(b));
  let pushX = overlapX <= overlapY;
  if (pushX && roomX < overlapX * 0.45 && roomY > roomX) {
    pushX = false;
  } else if (!pushX && roomY < overlapY * 0.45 && roomX > roomY) {
    pushX = true;
  }

  if (pushX) {
    const dir = ax <= bx ? -1 : 1;
    const shift = overlapX * gain;
    a.offsetX += dir * shift;
    b.offsetX -= dir * shift;
  } else {
    const dir = ay <= by ? -1 : 1;
    const shift = overlapY * gain;
    a.offsetY += dir * shift;
    b.offsetY -= dir * shift;
  }

  const ca = clampOffsetMagnitude(a.offsetX, a.offsetY, maxFor(a));
  a.offsetX = ca.ox;
  a.offsetY = ca.oy;
  const cb = clampOffsetMagnitude(b.offsetX, b.offsetY, maxFor(b));
  b.offsetX = cb.ox;
  b.offsetY = cb.oy;
  return true;
}

/**
 * Push overlapping screen label rectangles apart.
 * Offsets are clamped during relaxation (not afterwards) so the cap cannot
 * pull a separated pair back into an overlap.
 * When `maxOffsetPx` is omitted, each label may travel about four glyph-widths
 * — enough to sit beside its artist point instead of on a neighbor.
 */
export function resolveScreenLabelLayout(
  items: ScreenLabelRect[],
  options?: {
    paddingPx?: number;
    iterations?: number;
    maxOffsetPx?: number;
  }
): void {
  const paddingPx = options?.paddingPx ?? 6;
  const iterations = options?.iterations ?? 14;
  const fixedMax = options?.maxOffsetPx;
  const maxFor = (item: ScreenLabelRect) => artistLabelMaxOffsetPx(item, fixedMax);

  for (const item of items) {
    item.offsetX = 0;
    item.offsetY = 0;
  }

  if (items.length < 2) {
    return;
  }

  if (items.length >= 20) {
    placeAllLabelsOnSlots(items, paddingPx, maxFor, fixedMax === undefined);
    return;
  }

  const indexed = items.length >= 18;

  for (let iter = 0; iter < iterations; iter++) {
    let moved = false;
    if (!indexed) {
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          if (relaxOverlappingPair(items[i]!, items[j]!, paddingPx, 0.5, maxFor)) {
            moved = true;
          }
        }
      }
    } else {
      moved = relaxWithSpatialHash(items, paddingPx, maxFor);
    }
    if (!moved) {
      break;
    }
  }

  if (countScreenLabelOverlaps(items, paddingPx) > 0) {
    placeAllLabelsOnSlots(items, paddingPx, maxFor, fixedMax === undefined);
  }
}

/** Spiral around the anchor: straight above first, then sideways. Screen +Y is downward. */
function labelSlotOffsets(maxRing: number): Array<[number, number]> {
  const slots: Array<[number, number]> = [[0, 0]];
  for (let ring = 1; ring <= maxRing; ring++) {
    const ringSlots: Array<[number, number]> = [];
    for (let x = -ring; x <= ring; x++) {
      for (let y = -ring; y <= ring; y++) {
        if (Math.max(Math.abs(x), Math.abs(y)) !== ring) continue;
        ringSlots.push([x, y]);
      }
    }
    ringSlots.sort((a, b) => Math.abs(a[0]) - Math.abs(b[0]) || a[1] - b[1]);
    slots.push(...ringSlots);
  }
  return slots;
}

const LABEL_SLOT_OFFSETS = labelSlotOffsets(10);

/**
 * Labels the force pass could not separate (usually stacked on one view ray)
 * take the nearest free slot beside their own anchor.
 */
function placeAllLabelsOnSlots(
  items: ScreenLabelRect[],
  paddingPx: number,
  maxFor: (item: ScreenLabelRect) => number,
  expandPastLimit: boolean
): void {
  const ordered = items.slice().sort((a, b) => a.id - b.id);
  const index = new ScreenLabelIndex(ordered, paddingPx);
  for (const item of ordered) {
    const stepX = item.halfW * 2 + paddingPx;
    const stepY = item.halfH * 2 + paddingPx;
    const limit = maxFor(item);
    let chosenX = 0;
    let chosenY = 0;
    let found = false;
    const trySlots = (withinLimit: boolean): boolean => {
      for (const [sx, sy] of LABEL_SLOT_OFFSETS) {
        const ox = sx * stepX;
        const oy = sy * stepY;
        if (withinLimit && (sx !== 0 || sy !== 0) && Math.hypot(ox, oy) > limit + 0.5) {
          continue;
        }
        item.offsetX = ox;
        item.offsetY = oy;
        if (!index.hits(item)) {
          chosenX = ox;
          chosenY = oy;
          return true;
        }
      }
      return false;
    };
    found = trySlots(true) || (expandPastLimit && trySlots(false));
    item.offsetX = found ? chosenX : 0;
    item.offsetY = found ? chosenY : 0;
    index.add(item);
  }
}

class ScreenLabelIndex {
  private readonly cell: number;
  private readonly paddingPx: number;
  private readonly grid = new Map<string, ScreenLabelRect[]>();

  constructor(items: ScreenLabelRect[], paddingPx: number) {
    this.paddingPx = paddingPx;
    let cell = 48;
    for (const item of items) {
      cell = Math.max(cell, item.halfW * 2 + paddingPx, item.halfH * 2 + paddingPx);
    }
    this.cell = cell;
  }

  add(item: ScreenLabelRect): void {
    const [x0, x1, y0, y1] = this.range(item);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const key = `${x},${y}`;
        let bucket = this.grid.get(key);
        if (!bucket) {
          bucket = [];
          this.grid.set(key, bucket);
        }
        bucket.push(item);
      }
    }
  }

  hits(item: ScreenLabelRect): boolean {
    const [x0, x1, y0, y1] = this.range(item);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const bucket = this.grid.get(`${x},${y}`);
        if (!bucket) continue;
        for (const other of bucket) {
          if (other !== item && screenLabelPairOverlaps(item, other, this.paddingPx)) {
            return true;
          }
        }
      }
    }
    return false;
  }

  private range(item: ScreenLabelRect): [number, number, number, number] {
    const cx = item.cx + item.offsetX;
    const cy = item.cy + item.offsetY;
    const pad = this.paddingPx;
    return [
      Math.floor((cx - item.halfW - pad) / this.cell),
      Math.floor((cx + item.halfW + pad) / this.cell),
      Math.floor((cy - item.halfH - pad) / this.cell),
      Math.floor((cy + item.halfH + pad) / this.cell),
    ];
  }
}

function relaxWithSpatialHash(
  items: ScreenLabelRect[],
  paddingPx: number,
  maxFor: (item: ScreenLabelRect) => number
): boolean {
  let cell = 48;
  for (const item of items) {
    cell = Math.max(cell, (item.halfW + item.halfH) * 2 + paddingPx);
  }
  const grid = new Map<string, number[]>();
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const gx = Math.floor((item.cx + item.offsetX) / cell);
    const gy = Math.floor((item.cy + item.offsetY) / cell);
    const key = `${gx},${gy}`;
    let bucket = grid.get(key);
    if (!bucket) {
      bucket = [];
      grid.set(key, bucket);
    }
    bucket.push(i);
  }

  let moved = false;
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const gx = Math.floor((item.cx + item.offsetX) / cell);
    const gy = Math.floor((item.cy + item.offsetY) / cell);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const bucket = grid.get(`${gx + ox},${gy + oy}`);
        if (!bucket) continue;
        for (const j of bucket) {
          if (j <= i) continue;
          if (relaxOverlappingPair(item, items[j]!, paddingPx, 0.5, maxFor)) {
            moved = true;
          }
        }
      }
    }
  }
  return moved;
}

const screenBasisRight = new THREE.Vector3();
const screenBasisUp = new THREE.Vector3();
const screenBasisForward = new THREE.Vector3();

/** Map a 2D screen-pixel delta at `anchorWorld` into a world-space offset on the view plane. */
export function screenPixelDeltaToWorldOffset(
  camera: THREE.PerspectiveCamera,
  anchorWorld: THREE.Vector3,
  deltaXPx: number,
  deltaYPx: number,
  viewportWidthPx: number,
  viewportHeightPx: number,
  target: THREE.Vector3
): THREE.Vector3 {
  const distance = camera.position.distanceTo(anchorWorld);
  const vFov = (camera.fov * Math.PI) / 180;
  const worldVisibleH = 2 * Math.tan(vFov / 2) * Math.max(distance, 1e-3);
  const worldPerPxY = worldVisibleH / Math.max(viewportHeightPx, 1);
  const worldPerPxX = worldPerPxY * camera.aspect;

  camera.matrixWorld.extractBasis(screenBasisRight, screenBasisUp, screenBasisForward);

  return target
    .copy(screenBasisRight)
    .multiplyScalar(deltaXPx * worldPerPxX)
    .add(screenBasisUp.multiplyScalar(-deltaYPx * worldPerPxY));
}
