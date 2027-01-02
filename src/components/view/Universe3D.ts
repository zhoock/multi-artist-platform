import * as THREE from 'three';
import type { ProfileNameUpdatedDetail } from '@shared/lib/profileDisplayName';
import {
  applyUniverse3dCardPlayButtonState,
  DEFAULT_UNIVERSE3D_ARTIST_CARD_PLAY_LABELS,
  isUniverse3dCardPlayButtonStarting,
  syncUniverse3dCardPlayButtonForSlug,
  type Universe3dArtistCardPlayLabels,
} from './universe3dArtistCardPlayButton';
import {
  isArtistCardPlayResume,
  resolveArtistCardPlayButtonPhase,
  type ArtistCardPlayPlayerSnapshot,
} from '@features/universe/lib/artistCardPlayButtonPhase';
import { isUniverseSceneOverlayTarget } from '@shared/lib/universeSceneOverlay';
import './Universe3D.style.scss';
import { createUniverse3dArtistCardGenreChip } from './universe3dArtistCardGenreChip';
import { universe3dArtistCardCornerArrowMarkup } from './universe3dArtistCardCornerArrow';
import {
  getUniverseGenreClusterColorHex,
  normalizeUniverseGenreCode,
  resolveArtistGenreClusterColor,
} from './universe3dClusterColors';
import {
  HERO_PREVIEW_CAMERA_Z,
  HERO_PREVIEW_HOVER_BREATH_AMP,
  HERO_PREVIEW_HOVER_FORWARD_Z_PULL,
  HERO_PREVIEW_HOVER_PARALLAX_X,
  HERO_PREVIEW_HOVER_PARALLAX_Y,
  HERO_PREVIEW_HOVER_SHADER_TIME_BOOST,
  HERO_PREVIEW_HOVER_TIME_STEP,
  HERO_PREVIEW_IDLE_BREATH_AMP,
  HERO_PREVIEW_IDLE_TIME_STEP,
  HERO_PREVIEW_NAVIGATE_HOVER_LERP,
  UNIVERSE_FOCUS_ARTIST_STORAGE_KEY,
  UNIVERSE_FOCUS_GENRE_STORAGE_KEY,
} from './universe3dConstants';
import type { SceneArtist } from './universe3dTypes';
import { populateUniverse3dArtistCardMedia } from './universe3dArtistCardMedia';
import { desktopHeaderImagesFromStored } from '@shared/lib/headerImagesProfile';
import {
  CLUSTER_LABEL_CANVAS,
  CLUSTER_LABEL_SPRITE_HEIGHT_FR,
  computeClusterLabelDepthOpacity,
  computeClusterLabelDepthTint,
  computeHeroGenreLabelPlacementBounds,
  drawNebulaClusterLabelOnCanvas,
  estimateHeroClusterLabelScreenSizePx,
  getHeroGenreLabelSafePaddingPx,
  heroGenreLabelCenterPxFromNorm,
  heroGenreLabelPlacementNormFromCenter,
  measureClusterLabelTextExtentsForText,
  pickRandomHeroGenreLabelCenterPx,
  type HeroGenreLabelPlacementNorm,
} from './universe3dClusterLabelCanvas';
import { measureHeroCoverPhotoLeftInCanvasPx } from '@shared/lib/heroGenreLabelPlacementZone';
import {
  ARTIST_LABEL_CANVAS,
  ARTIST_LABEL_SPRITE_WORLD,
  artistLabelCenteredLineX,
  artistLabelWorldFootprint,
  artistPointWorldRadiusFromMeshScale,
  computeCloudArtistMinSeparationWorld,
  estimateArtistLabelScreenRectPx,
  isPointInArtistLabelPlanetBridgePx,
  requiredDiskRadiusForLabelPack,
  resolveScreenLabelLayout,
  screenPixelDeltaToWorldOffset,
  worldLengthToScreenPx,
  type ScreenLabelRect,
} from './universe3dArtistLabelLayout';

export { UNIVERSE_FOCUS_ARTIST_STORAGE_KEY } from './universe3dConstants';
export type { SceneArtist } from './universe3dTypes';

/** Manhattan distance (px) before touch pan counts as drag, not tap. */
const TOUCH_MOVE_THRESHOLD_PX = 5;

/** Max XY offset vs clusterSize; disk for labels = this × CLOUD_ARTIST_DISK_FR (must match buildClusters). */
const CLOUD_INNER_RADIUS_FACTOR = 0.78;
/** Random disk stays inside fog, not on outer rim (fraction of inner radius). */
const CLOUD_ARTIST_DISK_FR = 0.62;
/** Depth spread vs spreadZ base (stay inside volume). */
const CLOUD_ARTIST_Z_FR = 0.68;

/** Target spacing ≈ (volume / n)^(1/3); lower = tighter packing. */
const CLOUD_LABEL_PACK_FR = 0.52;
/** Clamp min separation to [floor, cap] × clusterSize (world units). */
const CLOUD_LABEL_MIN_SEP_FLOOR_FR = 0.052;
const CLOUD_LABEL_MIN_SEP_CAP_FR = 0.58;
/** Multiply minDist when a full pass fails to place all points. */
const CLOUD_LABEL_MIN_RELAX = 0.9;
const CLOUD_LABEL_MAX_PLACE_ROUNDS = 120;
const CLOUD_LABEL_MAX_ATTEMPTS_PER_POINT = 8000;

function sampleUniformInCloudCylinder(
  diskRadius: number,
  spreadZHalf: number,
  target: THREE.Vector3
): void {
  const theta = Math.random() * Math.PI * 2;
  const r = diskRadius * Math.sqrt(Math.random());
  const z = (Math.random() * 2 - 1) * spreadZHalf;
  target.set(Math.cos(theta) * r, Math.sin(theta) * r, z);
}

function tryPlaceCloudLabels(
  count: number,
  diskRadius: number,
  spreadZHalf: number,
  minDist: number,
  maxAttemptsPerPoint: number,
  minXyDist?: number
): THREE.Vector3[] | null {
  if (count <= 0) {
    return [];
  }

  const positions: THREE.Vector3[] = [];
  const cellMap = new Map<string, number[]>();
  const minDistSq = minDist * minDist;
  const minXy = minXyDist ?? 0;
  const minXySq = minXy * minXy;
  const enforceXy = minXySq > 0;
  const cellSize = enforceXy ? Math.min(minDist, minXy) : minDist;
  const scratch = new THREE.Vector3();

  const cellKey = (x: number, y: number, z: number) =>
    enforceXy
      ? `${Math.floor(x / cellSize)},${Math.floor(y / cellSize)}`
      : `${Math.floor(x / cellSize)},${Math.floor(y / cellSize)},${Math.floor(z / cellSize)}`;

  const tooCloseToExisting = (p: THREE.Vector3): boolean => {
    const ix = Math.floor(p.x / cellSize);
    const iy = Math.floor(p.y / cellSize);
    const iz = Math.floor(p.z / cellSize);
    const zSpan = enforceXy ? 0 : 1;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        for (let oz = -zSpan; oz <= zSpan; oz++) {
          const bucket = cellMap.get(
            enforceXy ? `${ix + ox},${iy + oy}` : `${ix + ox},${iy + oy},${iz + oz}`
          );
          if (!bucket) {
            continue;
          }
          for (const j of bucket) {
            const other = positions[j]!;
            if (other.distanceToSquared(p) < minDistSq - 1e-10) {
              return true;
            }
            if (enforceXy) {
              const ddx = other.x - p.x;
              const ddy = other.y - p.y;
              if (ddx * ddx + ddy * ddy < minXySq - 1e-10) {
                return true;
              }
            }
          }
        }
      }
    }
    return false;
  };

  for (let i = 0; i < count; i++) {
    let placed = false;
    for (let attempt = 0; attempt < maxAttemptsPerPoint; attempt++) {
      sampleUniformInCloudCylinder(diskRadius, spreadZHalf, scratch);
      if (!tooCloseToExisting(scratch)) {
        const idx = positions.length;
        positions.push(new THREE.Vector3().copy(scratch));
        const key = cellKey(scratch.x, scratch.y, scratch.z);
        let list = cellMap.get(key);
        if (!list) {
          list = [];
          cellMap.set(key, list);
        }
        list.push(idx);
        placed = true;
        break;
      }
    }
    if (!placed) {
      return null;
    }
  }

  return positions;
}

/** Golden-angle disk. Honors `minDist` in XY by construction; used only if grown rejection sampling fails. */
function placeLabelsOnSeparationDisk(count: number, minDist: number): THREE.Vector3[] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const radius = requiredDiskRadiusForLabelPack(count, minDist);
  const positions: THREE.Vector3[] = [];
  for (let i = 0; i < count; i++) {
    const r = radius * Math.sqrt((i + 0.5) / count);
    const theta = i * golden;
    const z = ((i % 7) / 6 - 0.5) * minDist * 0.45;
    positions.push(new THREE.Vector3(Math.cos(theta) * r, Math.sin(theta) * r, z));
  }
  return positions;
}

type CloudLabelPlacement = {
  positions: THREE.Vector3[];
  /** Final disk radius ÷ the radius requested by the caller. >1 means the cloud grew. */
  diskScale: number;
};

/**
 * Samples inside a cylinder with a hard minimum XY separation (labels must not stack on the view axis).
 * If the cloud is too small, the disk grows. Separation is never relaxed below `minSepFloorWorld`.
 */
function sampleCloudLabelPositionsWithMinSep(
  count: number,
  diskRadius: number,
  spreadZHalf: number,
  clusterSize: number,
  minSepFloorWorld?: number
): CloudLabelPlacement {
  if (count <= 0) {
    return { positions: [], diskScale: 1 };
  }

  const cylVolume = Math.PI * diskRadius * diskRadius * (2 * spreadZHalf);
  let minDist = CLOUD_LABEL_PACK_FR * Math.pow(cylVolume / Math.max(count, 1), 1 / 3);
  minDist = Math.max(
    clusterSize * CLOUD_LABEL_MIN_SEP_FLOOR_FR,
    Math.min(clusterSize * CLOUD_LABEL_MIN_SEP_CAP_FR, minDist)
  );
  if (minSepFloorWorld !== undefined) {
    minDist = Math.max(minDist, minSepFloorWorld);
  }

  const hardFloor = minSepFloorWorld !== undefined;
  let radius = Math.max(diskRadius, requiredDiskRadiusForLabelPack(count, minDist));
  let zHalf = spreadZHalf * Math.max(1, radius / Math.max(diskRadius, 1e-6));

  if (hardFloor) {
    for (let grow = 0; grow < 8; grow++) {
      const placed = tryPlaceCloudLabels(count, radius, zHalf, minDist, 1800 + grow * 400, minDist);
      if (placed) {
        return { positions: placed, diskScale: radius / Math.max(diskRadius, 1e-6) };
      }
      radius *= 1.16;
      zHalf *= 1.06;
    }
    return {
      positions: placeLabelsOnSeparationDisk(count, minDist),
      diskScale: radius / Math.max(diskRadius, 1e-6),
    };
  }

  for (let round = 0; round < CLOUD_LABEL_MAX_PLACE_ROUNDS; round++) {
    const maxAp = CLOUD_LABEL_MAX_ATTEMPTS_PER_POINT + round * 400;
    const placed = tryPlaceCloudLabels(count, radius, zHalf, minDist, maxAp);
    if (placed) {
      return { positions: placed, diskScale: radius / Math.max(diskRadius, 1e-6) };
    }
    minDist *= CLOUD_LABEL_MIN_RELAX;
  }

  const floorD = Math.max(clusterSize * 1e-4, minDist * 0.25);
  const last = tryPlaceCloudLabels(count, radius, zHalf, floorD, 120_000);
  if (last) {
    return { positions: last, diskScale: radius / Math.max(diskRadius, 1e-6) };
  }

  const fallback: THREE.Vector3[] = [];
  const s = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    sampleUniformInCloudCylinder(radius, zHalf, s);
    fallback.push(new THREE.Vector3().copy(s));
  }
  return { positions: fallback, diskScale: radius / Math.max(diskRadius, 1e-6) };
}

const ARTIST_LABEL_CANVAS_WIDTH = 256;
const ARTIST_LABEL_CANVAS_HEIGHT = 64;

/** Normalized UV bounds for label text on the fixed-size label canvas (CanvasTexture flipY). */
type ArtistLabelHitUv = {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
};

type ClusterConfig = {
  genreCode: string;
  center: THREE.Vector3;
  color: THREE.Color;
  artists: SceneArtist[];
};

type ClusterLabelRef = {
  sprite: THREE.Sprite;
  center: THREE.Vector3;
  labelText?: string;
};

export class Universe3D {
  private containerEl: HTMLElement;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private cloudGroups: THREE.Group[] = [];
  private clusterLabels: ClusterLabelRef[] = [];

  private readonly artistLabelLayoutScratch = {
    anchorWorld: new THREE.Vector3(),
    baseLabelWorld: new THREE.Vector3(),
    worldOffset: new THREE.Vector3(),
    worldOffsetTarget: new THREE.Vector3(),
    ndc: new THREE.Vector3(),
  };
  private readonly artistLabelScreenLayoutItems: ScreenLabelRect[] = [];
  private readonly artistLabelLayoutMeshes: THREE.Mesh[] = [];
  private labelLayoutGeneration = 0;

  private clock = new THREE.Clock();
  private animationId: number | null = null;

  private targetZ = 2;
  private minCameraZ = 0.5;
  private maxCameraZ = 6;
  private targetX = 0;
  private targetY = 0;
  private zoomVelocity = 0;
  private pinchVelocity = 0;
  private lastPinchDelta = 0;
  private lastPinchTime = 0;
  private isTouchActive = false;
  private panVelocityX = 0;
  private panVelocityY = 0;
  private isCloudDampingEnabled = true;
  private isAutoMoving = false;
  private deferInitialFocus = false;
  private pendingFocusSlug: string | null = null;
  private pendingFocusGenreCode: string | null = null;
  private pendingFocusObject: THREE.Object3D | null = null;

  private raycaster = new THREE.Raycaster();
  private mouse = new THREE.Vector2();
  private clickableNodes: THREE.Object3D[] = [];
  private hoveredObject: THREE.Object3D | null = null;
  private readonly hoverLerpWhite = new THREE.Color(0xffffff);
  private readonly searchGoldColor = new THREE.Color(0xfaab1f);
  private searchActive = false;
  private searchMatchedSlugSet = new Set<string>();
  /** Search / cinematic nav: stronger highlight while card is anchored. */
  private navigationActiveObject: THREE.Object3D | null = null;
  private readonly navAmbientColor = new THREE.Color(0x5ec9f5);
  private uiLayer!: HTMLElement;
  private activeCard: HTMLElement | null = null;
  /** Mesh the card is tied to; position is reprojected on resize and each frame. */
  private cardAnchorObject: THREE.Object3D | null = null;
  private onPlayArtist?: (artist: SceneArtist) => boolean | Promise<boolean>;
  private artistCardPlayLabels: Universe3dArtistCardPlayLabels =
    DEFAULT_UNIVERSE3D_ARTIST_CARD_PLAY_LABELS;
  private getArtistCardPlaySnapshot?: () => ArtistCardPlayPlayerSnapshot;
  private onNavigateToArtist?: (publicSlug: string) => void;
  private buildArtistProfileHrefFn?: (publicSlug: string) => string;
  private onArtistCardOpenChange?: (open: boolean) => void;
  private useContainerSize = false;
  private resizeObserver: ResizeObserver | null = null;
  private attachedWindowClick = false;
  /** Hero embed: larger cloud + closer camera for artist profile strip. */
  private isHeroPreview = false;
  private clusterColorOption?: number;
  /** Canonical genre tint for this scene instance (see `buildClusters`). */
  private clusterColorsByGenreCode = new Map<string, THREE.Color>();
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private lastPinchDistance = 0;
  private lastPinchCenterX = 0;
  private lastPinchCenterY = 0;
  private lastMoveTime = 0;
  private lastTapTime = 0;
  private tapTimeout: number | null = null;
  private ignoreClickUntil = 0;

  private touchStartX = 0;
  private touchStartY = 0;
  /** True after movement exceeds threshold (single-finger pan). */
  private touchPanCommitted = false;
  /** True if two-finger pinch occurred in this gesture. */
  private touchHadPinch = false;
  private heroTime = 0;
  private heroRestCameraZ = HERO_PREVIEW_CAMERA_Z;
  private heroNavigateHoverTarget = 0;
  private heroNavigateHoverProgress = 0;
  private heroNavigatePointerNdc = new THREE.Vector2(0, 0);
  private heroCoverLayoutListener: HTMLImageElement | null = null;
  /** Hero genre label placement in 0–1 box coords; picked once, reused on resize. */
  private heroGenreLabelPlacementNorms: HeroGenreLabelPlacementNorm[] = [];
  private onHeroCoverLayout = () => {
    this.layoutHeroClusterLabels();
  };

  private tempVec3 = new THREE.Vector3();
  /** Lerp(1.3, 0.5, smooth) from distance to nearest cloud; mouse/touch read between frames. */
  private proximityPanFactor = 1.3;
  private labelTextureCache = new Map<string, THREE.CanvasTexture>();
  private labelHitUvCache = new Map<string, ArtistLabelHitUv>();

  constructor(
    container: HTMLElement,
    artists: SceneArtist[] = [],
    options?: {
      onPlayArtist?: (artist: SceneArtist) => boolean | Promise<boolean>;
      artistCardPlayLabels?: Universe3dArtistCardPlayLabels;
      getArtistCardPlaySnapshot?: () => ArtistCardPlayPlayerSnapshot;
      onNavigateToArtist?: (publicSlug: string) => void;
      buildArtistProfileHref?: (publicSlug: string) => string;
      onArtistCardOpenChange?: (open: boolean) => void;
      clusterColor?: number;
      disableCameraControls?: boolean;
      embedInContainer?: boolean;
      isHeroPreview?: boolean;
    }
  ) {
    this.labelTextureCache.clear();
    this.labelHitUvCache.clear();
    this.containerEl = container;
    this.clusterColorOption = options?.clusterColor;
    this.useContainerSize = options?.embedInContainer === true;
    this.isHeroPreview = options?.isHeroPreview === true;

    this.scene = new THREE.Scene();
    if (this.isHeroPreview) {
      this.targetX = 0;
      this.targetY = 0;
    }

    const sizeW = this.useContainerSize ? Math.max(1, container.clientWidth) : window.innerWidth;
    const sizeH = this.useContainerSize ? Math.max(1, container.clientHeight) : window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(70, sizeW / sizeH, 0.1, 1000);
    this.camera.updateProjectionMatrix();
    this.camera.position.set(0, 0, 2);

    if (options?.isHeroPreview) {
      this.heroRestCameraZ = HERO_PREVIEW_CAMERA_Z;
      this.camera.position.z = HERO_PREVIEW_CAMERA_Z;
      this.targetZ = HERO_PREVIEW_CAMERA_Z;
    }

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setSize(sizeW, sizeH);
    this.renderer.setPixelRatio(window.devicePixelRatio);
    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    canvas.style.webkitUserSelect = 'none';
    canvas.style.userSelect = 'none';
    canvas.style.setProperty('-webkit-tap-highlight-color', 'transparent');
    container.appendChild(canvas);

    const ui = document.createElement('div');
    ui.className = 'universe3d-ui-layer';
    container.appendChild(ui);
    this.uiLayer = ui;
    this.onPlayArtist = options?.onPlayArtist;
    this.artistCardPlayLabels =
      options?.artistCardPlayLabels ?? DEFAULT_UNIVERSE3D_ARTIST_CARD_PLAY_LABELS;
    this.getArtistCardPlaySnapshot = options?.getArtistCardPlaySnapshot;
    this.onNavigateToArtist = options?.onNavigateToArtist;
    this.buildArtistProfileHrefFn = options?.buildArtistProfileHref;
    this.onArtistCardOpenChange = options?.onArtistCardOpenChange;

    const clusters = this.buildClusters(artists);
    const focusSlug = sessionStorage.getItem(UNIVERSE_FOCUS_ARTIST_STORAGE_KEY);
    const focusGenre = sessionStorage.getItem(UNIVERSE_FOCUS_GENRE_STORAGE_KEY);
    let biggestCluster: ClusterConfig | null = null;
    for (const cluster of clusters) {
      if (!biggestCluster || cluster.artists.length > biggestCluster.artists.length) {
        biggestCluster = cluster;
      }
    }

    if (clusters.length > 0) {
      const zValues = clusters.map((c) => c.center.z);
      const minZ = Math.min(...zValues);
      const maxZ = Math.max(...zValues);
      const padding = 10;

      this.minCameraZ = Math.min(minZ - padding, 0.5);
      this.maxCameraZ = maxZ + padding;
      this.targetZ = THREE.MathUtils.clamp(this.targetZ, this.minCameraZ, this.maxCameraZ);
    }

    this.cloudGroups = clusters.map((cluster) => {
      const group = this.createCloud(cluster.color, cluster.center, cluster.artists);
      group.userData.genreCode = normalizeUniverseGenreCode(cluster.genreCode);
      return group;
    });
    this.deferInitialFocus = true;

    if (focusSlug) {
      this.pendingFocusSlug = focusSlug;
    } else if (focusGenre?.trim()) {
      this.pendingFocusGenreCode = normalizeUniverseGenreCode(focusGenre);
    } else if (biggestCluster && !this.isHeroPreview) {
      const targetGroup = this.cloudGroups.find(
        (group) => group.position.distanceTo(biggestCluster!.center) < 0.001
      );
      if (targetGroup) {
        this.pendingFocusObject = targetGroup;
      }
    }
    this.cloudGroups.forEach((group) => this.scene.add(group));

    this.clusterLabels = clusters.map((cluster) => {
      const labelText = this.getClusterLabelText(cluster);
      const sprite = this.createClusterLabel(labelText, cluster.color);
      const clusterSize = Math.sqrt(Math.max(4, cluster.artists.length) / 4);
      const offsetY = clusterSize * 0.6;

      sprite.position.set(cluster.center.x, cluster.center.y + offsetY, cluster.center.z);
      this.scene.add(sprite);
      return {
        sprite,
        center: cluster.center.clone(),
        labelText,
      };
    });

    if (this.isHeroPreview) {
      const heroCloudScale = 1.8;
      this.cloudGroups.forEach((group) => group.scale.multiplyScalar(heroCloudScale));
      this.layoutHeroClusterLabels();
    }

    if (options?.disableCameraControls !== true) {
      this.initControls();
    }

    if (!this.isHeroPreview) {
      this.initArtistHoverCursor();
    }

    if (options?.isHeroPreview !== true) {
      window.addEventListener('click', this.onClick);
      window.addEventListener('keydown', this.handleKeyDown);
      this.attachedWindowClick = true;
    }

    window.addEventListener('profile-name-updated', this.onProfileDisplayNameUpdated);
    window.addEventListener('resize', this.onResize);
    window.visualViewport?.addEventListener('resize', this.onResize);

    if (this.useContainerSize) {
      this.resizeObserver = new ResizeObserver(() => this.onResize());
      this.resizeObserver.observe(container);
    }

    this.animate();
  }

  focusOnArtist(slug: string) {
    const normalized = slug.trim();
    if (!normalized) return;

    const target = this.clickableNodes.find(
      (obj) => (obj.userData as SceneArtist | undefined)?.publicSlug === normalized
    );

    if (!target) return;

    this.focusOnObject(target);
  }

  /** Live search: highlight matches, dim others; pass null to reset. */
  setSearchHighlight(matchedSlugs: string[] | null) {
    if (!matchedSlugs?.length) {
      this.searchActive = false;
      this.searchMatchedSlugSet.clear();
      return;
    }
    this.searchActive = true;
    this.searchMatchedSlugSet = new Set(matchedSlugs);
  }

  /** Main Universe3D only: same activation as scene click (includes label sprites). */
  tryActivateArtistFromClick(event: MouseEvent): boolean {
    if (this.isHeroPreview) return false;
    return this.activateArtistFromClientEvent(event, { dismissCardOnMiss: false });
  }

  /** Main Universe3D only: keyboard activation for single-artist focus. */
  activatePrimaryArtist(): boolean {
    if (this.isHeroPreview) return false;
    if (this.clickableNodes.length !== 1) return false;
    this.handleArtistNodeActivation(this.clickableNodes[0]);
    return true;
  }

  /** Sync Play/Pause button from Redux player snapshot + starting slug. */
  syncArtistCardPlayButtonState(): void {
    if (!this.activeCard) return;
    const slug = this.activeCard.dataset.artistSlug?.trim() ?? '';
    if (!slug) return;
    const snapshot = this.getArtistCardPlaySnapshot?.() ?? {
      startingArtistSlug: null,
      activeArtistSlug: null,
      isPlaying: false,
      hasActiveQueue: false,
    };
    const phase = resolveArtistCardPlayButtonPhase({ cardArtistSlug: slug, ...snapshot });
    syncUniverse3dCardPlayButtonForSlug(this.activeCard, phase, this.artistCardPlayLabels);
  }

  isArtistCardTarget(target: EventTarget | null): boolean {
    return !!(this.activeCard && target instanceof Node && this.activeCard.contains(target));
  }

  /** Artist-page Hero: amplify idle nebula motion while the navigate-home region is hovered. */
  setHeroNavigateHover(active: boolean, clientX?: number, clientY?: number): void {
    if (!this.isHeroPreview) return;
    this.heroNavigateHoverTarget = active ? 1 : 0;
    if (!active || clientX === undefined || clientY === undefined) return;
    const rect = this.containerEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.heroNavigatePointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.heroNavigatePointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  }

  /** Fly to the genre cluster cloud (all artists in that genre). */
  navigateToGenreCluster(genreCode: string) {
    if (this.isHeroPreview) return;

    const normalized = normalizeUniverseGenreCode(genreCode);
    const cloud = this.cloudGroups.find(
      (group) => normalizeUniverseGenreCode(String(group.userData.genreCode ?? '')) === normalized
    );
    if (!cloud) return;

    this.setSearchHighlight(null);
    this.navigationActiveObject = null;

    if (this.activeCard) {
      this.dismissCard();
    }

    this.ignoreClickUntil = Date.now() + 400;

    const pos = new THREE.Vector3();
    cloud.getWorldPosition(pos);
    const desiredZ = THREE.MathUtils.clamp(pos.z + 1.5, this.minCameraZ, this.maxCameraZ);

    this.moveTo(pos.x, pos.y, desiredZ, undefined, { cinematic: true });
  }

  /** Cinematic in-scene navigation from search (fly-to + active node + card). */
  navigateToArtistFromSearch(slug: string) {
    const normalized = slug.trim();
    if (!normalized) return;

    const target = this.clickableNodes.find(
      (obj) => (obj.userData as SceneArtist | undefined)?.publicSlug === normalized
    );
    if (!target) return;

    this.setSearchHighlight(null);
    this.navigationActiveObject = target;

    if (this.activeCard) {
      this.dismissCard();
    }

    const pos = new THREE.Vector3();
    target.getWorldPosition(pos);
    const desiredZ = THREE.MathUtils.clamp(pos.z + 1.5, this.minCameraZ, this.maxCameraZ);

    this.moveTo(
      pos.x,
      pos.y,
      desiredZ,
      () => {
        if (this.navigationActiveObject !== target) return;
        this.showCard(target, { skipFocus: true });
      },
      { cinematic: true }
    );
  }

  public setCloudDamping(enabled: boolean) {
    this.isCloudDampingEnabled = enabled;
  }

  private resolveGenreClusterColor(genreCode: string, clusterArtists: SceneArtist[]): THREE.Color {
    if (this.isHeroPreview) {
      const override =
        clusterArtists.find((a) => typeof a.clusterColor === 'number')?.clusterColor ??
        this.clusterColorOption;
      if (typeof override === 'number') {
        return new THREE.Color(override);
      }
    }

    return new THREE.Color(getUniverseGenreClusterColorHex(genreCode));
  }

  private buildClusters(artists: SceneArtist[]): ClusterConfig[] {
    const grouped = new Map<string, SceneArtist[]>();

    artists.forEach((artist) => {
      const genreCode = artist.genreCode || 'other';
      const bucket = grouped.get(genreCode) ?? [];
      bucket.push(artist);
      grouped.set(genreCode, bucket);
    });

    const genreCodes = Array.from(grouped.keys());

    const count = genreCodes.length || 1;

    const clusterSizes = genreCodes.map((code) => {
      const artistsCount = (grouped.get(code) ?? []).length;
      return Math.sqrt(Math.max(4, artistsCount) / 4);
    });

    const maxClusterSize = Math.max(...clusterSizes);

    const maxSpiralRadius = CLOUD_INNER_RADIUS_FACTOR * CLOUD_ARTIST_DISK_FR * maxClusterSize;

    const minDist = 2 * maxSpiralRadius + 6;

    const densityFactor = THREE.MathUtils.clamp(count / 6, 0.4, 1);

    const baseRadius = maxSpiralRadius * 2.2;

    // мягкий рост радиуса без взрывов при малом count
    const radius = baseRadius * Math.pow(count, 0.5) * densityFactor;

    const depthRange = 40 * THREE.MathUtils.clamp(count / 6, 0.4, 1);
    const getZ = () => (this.isHeroPreview ? 0 : (Math.random() - 0.5) * depthRange);

    this.clusterColorsByGenreCode.clear();

    return genreCodes.map((genreCode, index) => {
      const normalizedCode = normalizeUniverseGenreCode(genreCode);
      const clusterArtists = grouped.get(genreCode) ?? [];
      const color = this.resolveGenreClusterColor(normalizedCode, clusterArtists);
      this.clusterColorsByGenreCode.set(normalizedCode, color);

      if (this.isHeroPreview) {
        return {
          genreCode,
          center: new THREE.Vector3(0, 0, 0),
          color,
          artists: grouped.get(genreCode) ?? [],
        };
      }

      const angle = (index / count) * Math.PI * 2;

      return {
        genreCode,
        center: new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, getZ()),
        color,
        artists: grouped.get(genreCode) ?? [],
      };
    });
  }

  /**
   * Hero profile: pick a random layer position, clamped so genre text (incl. fog) stays inside hero.
   */
  private layoutHeroClusterLabels(): void {
    if (!this.isHeroPreview || !this.useContainerSize) return;

    this.ensureHeroCoverLayoutListener();

    const canvasEl = this.renderer.domElement;
    const viewW = Math.max(1, canvasEl.clientWidth);
    const viewH = Math.max(1, canvasEl.clientHeight);
    const safePadding = getHeroGenreLabelSafePaddingPx(viewW);
    const photoAreaLeftPx = measureHeroCoverPhotoLeftInCanvasPx(canvasEl);

    this.clusterLabels.forEach((labelRef, index) => {
      const text = labelRef.labelText ?? '';
      const extents = measureClusterLabelTextExtentsForText(text);
      const camDist = this.camera.position.distanceTo(labelRef.sprite.position);
      const screen = estimateHeroClusterLabelScreenSizePx({
        textExtents: extents,
        viewportHeightPx: viewH,
        cameraFovDeg: this.camera.fov,
        cameraDistance: camDist,
      });

      const bounds = computeHeroGenreLabelPlacementBounds({
        heroWidth: viewW,
        heroHeight: viewH,
        labelWidth: screen.width,
        labelHeight: screen.height,
        safePadding,
        photoAreaLeftPx,
      });

      let norm = this.heroGenreLabelPlacementNorms[index];
      if (!norm) {
        const picked = pickRandomHeroGenreLabelCenterPx(bounds);
        norm = heroGenreLabelPlacementNormFromCenter(bounds, picked);
        this.heroGenreLabelPlacementNorms[index] = norm;
      }
      const target = heroGenreLabelCenterPxFromNorm(bounds, norm);

      const world = this.heroLayerPixelToWorld(target.x, target.y, labelRef.center.z);
      labelRef.sprite.position.set(world.x, world.y, world.z);
      labelRef.center.copy(labelRef.sprite.position);
    });
  }

  private ensureHeroCoverLayoutListener(): void {
    if (this.heroCoverLayoutListener) return;
    const hero = this.containerEl.closest('.hero');
    if (!(hero instanceof HTMLElement)) return;
    const img = hero.querySelector('.hero__cover-image');
    if (!(img instanceof HTMLImageElement)) return;
    this.heroCoverLayoutListener = img;
    img.addEventListener('load', this.onHeroCoverLayout);
  }

  /** Map a point in the hero WebGL layer (px) to world space on the cluster Z plane. */
  private heroLayerPixelToWorld(px: number, py: number, planeZ: number): THREE.Vector3 {
    const el = this.renderer.domElement;
    const w = Math.max(1, el.clientWidth);
    const h = Math.max(1, el.clientHeight);
    const ndcX = (px / w) * 2 - 1;
    const ndcY = -(py / h) * 2 + 1;
    const rayTarget = new THREE.Vector3(ndcX, ndcY, 0.5).unproject(this.camera);
    const cam = this.camera.position;
    const dir = rayTarget.sub(cam).normalize();
    const dz = dir.z;
    const t = Math.abs(dz) > 1e-6 ? (planeZ - cam.z) / dz : 0;
    return cam.clone().add(dir.multiplyScalar(t));
  }

  private createClusterLabel(text: string, color: THREE.Color): THREE.Sprite {
    const canvas = document.createElement('canvas');
    const dpr = window.devicePixelRatio || 1;
    const { width, height } = CLUSTER_LABEL_CANVAS;

    canvas.width = width * dpr;
    canvas.height = height * dpr;

    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);

    drawNebulaClusterLabelOnCanvas(ctx, text, {
      r: Math.floor(color.r * 255),
      g: Math.floor(color.g * 255),
      b: Math.floor(color.b * 255),
    });

    const texture = new THREE.CanvasTexture(canvas);
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;

    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
    });

    const sprite = new THREE.Sprite(material);
    sprite.scale.set(3.5, 3.5 * CLUSTER_LABEL_SPRITE_HEIGHT_FR, 1);

    return sprite;
  }

  private getClusterLabelText(cluster: ClusterConfig): string {
    const langKey = document.documentElement.lang?.toLowerCase().startsWith('ru') ? 'ru' : 'en';
    const fromArtist = cluster.artists.find((a) => a.genreLabel)?.genreLabel?.[langKey];
    return fromArtist || cluster.genreCode;
  }

  private createMaterial(color: THREE.Color, offset: number) {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        u_time: { value: offset },
        u_color: { value: color },
        u_distort: {
          value: new THREE.Vector2(0.8 + Math.random() * 0.6, 0.8 + Math.random() * 0.6),
        },
        u_seed: { value: Math.random() * 10 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        precision mediump float;

        varying vec2 vUv;
        uniform float u_time;
        uniform vec3 u_color;
        uniform vec2 u_distort;
        uniform float u_seed;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453123);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);

          float a = hash(i);
          float b = hash(i + vec2(1.0,0.0));
          float c = hash(i + vec2(0.0,1.0));
          float d = hash(i + vec2(1.0,1.0));

          vec2 u = f * f * (3.0 - 2.0 * f);

          return mix(a,b,u.x) +
                 (c - a)*u.y*(1.0-u.x) +
                 (d - b)*u.x*u.y;
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 5; i++) {
            v += a * noise(p);
            p *= 2.0;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec2 uv = vUv * 2.0 - 1.0;
          uv.x *= u_distort.x;
          uv.y *= u_distort.y;

          float warp =
            sin(uv.x * 3.0 + u_seed) * 0.1 +
            sin(uv.y * 4.0 - u_seed) * 0.1;
          float distortion = fbm(uv * 2.5 + u_seed);
          float d = length(uv + warp * 0.5 + distortion * 0.3);
          float shape = smoothstep(1.2, 0.2, d);
          float core = smoothstep(0.4, 0.0, d);
          core = pow(core, 1.8);
          float edgeFade = 1.0 - smoothstep(0.35, 0.75, length(vUv - 0.5));
          shape *= edgeFade;

          vec2 flow = uv * 2.0;
          flow += vec2(u_time * 0.03, u_time * 0.02);

          float n = fbm(flow);

          float density = shape * n;
          density += shape * 0.25;
          float holes = smoothstep(0.4, 0.7, n);
          density *= (1.0 - holes * 0.6);
          float coreNoise = fbm(uv * 3.0 + u_seed * 2.0);
          core *= mix(0.7, 1.2, coreNoise);
          vec3 colorA = u_color;
          vec3 colorB = u_color * 0.5 + vec3(0.2, 0.1, 0.3);
          vec3 color = mix(colorA, colorB, n);
          color *= density;
          vec3 coreColor = mix(u_color, vec3(1.0), 0.3);
          color = mix(color, coreColor, core * 0.6);

          gl_FragColor = vec4(color, density * 0.6);
        }
      `,
    });
  }

  private truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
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

    // Если помещается только сама ellipsis, а не добавка после среза — вернем ее.
    if (ctx.measureText(ellipsis).width <= maxWidth) return ellipsis;
    return '';
  }

  private splitTextToLines(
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

  private computeArtistLabelHitUv(
    ctx: CanvasRenderingContext2D,
    displayLines: string[],
    startY: number,
    lineHeight: number
  ): ArtistLabelHitUv {
    let hitLeft = Infinity;
    let hitRight = -Infinity;
    let hitTop = Infinity;
    let hitBottom = -Infinity;
    const pad = 2;

    displayLines.forEach((line, i) => {
      const metrics = ctx.measureText(line);
      const baselineY = startY + i * lineHeight;
      const boxLeft = metrics.actualBoundingBoxLeft ?? 0;
      const boxRight = metrics.actualBoundingBoxRight ?? metrics.width;
      const lineX = artistLabelCenteredLineX(ARTIST_LABEL_CANVAS_WIDTH, metrics.width);
      const left = lineX + boxLeft;
      const right = lineX + boxRight;
      const ascent = metrics.actualBoundingBoxAscent ?? lineHeight;
      const descent = metrics.actualBoundingBoxDescent ?? 4;
      hitLeft = Math.min(hitLeft, left);
      hitRight = Math.max(hitRight, right);
      hitTop = Math.min(hitTop, baselineY - ascent);
      hitBottom = Math.max(hitBottom, baselineY + descent);
    });

    hitLeft = Math.max(0, hitLeft - pad);
    hitRight = Math.min(ARTIST_LABEL_CANVAS_WIDTH, hitRight + pad);
    hitTop = Math.max(0, hitTop - pad);
    // Extend the text column through transparent canvas down to the sprite edge (same width).
    hitBottom = ARTIST_LABEL_CANVAS_HEIGHT;

    return {
      u0: hitLeft / ARTIST_LABEL_CANVAS_WIDTH,
      u1: hitRight / ARTIST_LABEL_CANVAS_WIDTH,
      v0: 1 - hitBottom / ARTIST_LABEL_CANVAS_HEIGHT,
      v1: 1 - hitTop / ARTIST_LABEL_CANVAS_HEIGHT,
    };
  }

  private isArtistLabelSpriteHit(intersection: THREE.Intersection): boolean {
    const sprite = intersection.object as THREE.Sprite;
    const bounds = sprite.userData?.labelHitUv as ArtistLabelHitUv | undefined;
    if (!bounds || !intersection.uv) {
      return false;
    }
    const { x: u, y: v } = intersection.uv;
    return u >= bounds.u0 && u <= bounds.u1 && v >= bounds.v0 && v <= bounds.v1;
  }

  private createArtistLabelSprite(name: string): THREE.Sprite {
    let texture = this.labelTextureCache.get(name);
    if (!texture) {
      const canvas = document.createElement('canvas');
      const dpr = window.devicePixelRatio || 1;

      canvas.width = ARTIST_LABEL_CANVAS_WIDTH * dpr;
      canvas.height = ARTIST_LABEL_CANVAS_HEIGHT * dpr;

      canvas.style.width = `${ARTIST_LABEL_CANVAS_WIDTH}px`;
      canvas.style.height = `${ARTIST_LABEL_CANVAS_HEIGHT}px`;

      const ctx = canvas.getContext('2d')!;
      ctx.scale(dpr, dpr);

      ctx.clearRect(0, 0, ARTIST_LABEL_CANVAS_WIDTH, ARTIST_LABEL_CANVAS_HEIGHT);

      ctx.fillStyle = 'white';
      ctx.font = '24px Arial';
      const maxWidth = ARTIST_LABEL_CANVAS_WIDTH - 20;
      const lines = this.splitTextToLines(ctx, name, maxWidth);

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

      displayLines = displayLines.map((line) => this.truncateText(ctx, line, maxWidth));

      const { lineHeight, textBaselineY } = ARTIST_LABEL_CANVAS;
      displayLines.forEach((line, i) => {
        const lineWidth = ctx.measureText(line).width;
        const lineX = artistLabelCenteredLineX(ARTIST_LABEL_CANVAS_WIDTH, lineWidth);
        ctx.fillText(line, lineX, textBaselineY + i * lineHeight);
      });

      const hitUv = this.computeArtistLabelHitUv(ctx, displayLines, textBaselineY, lineHeight);
      this.labelHitUvCache.set(name, hitUv);

      texture = new THREE.CanvasTexture(canvas);
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      this.labelTextureCache.set(name, texture);
    }

    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      opacity: 0,
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(ARTIST_LABEL_SPRITE_WORLD.scaleX, ARTIST_LABEL_SPRITE_WORLD.scaleY, 1);
    sprite.userData.isLabel = true;
    sprite.userData.labelHitUv = this.labelHitUvCache.get(name);
    return sprite;
  }

  private disposeArtistLabelSprite(sprite: THREE.Sprite) {
    const material = sprite.material as THREE.SpriteMaterial;
    // Cached texture can be shared between multiple sprites by name.
    material.dispose();
    this.scene.remove(sprite);
  }

  private createCloud(color: THREE.Color, position: THREE.Vector3, users: SceneArtist[]) {
    const group = new THREE.Group();

    const roster = users;
    const n = Math.max(1, roster.length);
    /** >=1; grows with √n so more labels → more spacing (legacy box ≈4 artists @ factor 1). */
    const clusterSize = Math.sqrt(Math.max(4, n) / 4);
    const innerRadiusMax = CLOUD_INNER_RADIUS_FACTOR * clusterSize;
    const spreadZ = 0.85 * clusterSize;
    const diskRadius = innerRadiusMax * CLOUD_ARTIST_DISK_FR;
    const spreadZHalf = spreadZ * CLOUD_ARTIST_Z_FR * 0.5;

    const geometry = new THREE.PlaneGeometry(3, 3);

    for (let i = 0; i < 5; i++) {
      const material = this.createMaterial(color, i * 5);
      const layer = new THREE.Mesh(geometry, material);

      layer.scale.setScalar(clusterSize);
      layer.position.z = -i * 0.5 * clusterSize;
      layer.position.x = (Math.random() - 0.5) * 0.3 * clusterSize;
      layer.position.y = (Math.random() - 0.5) * 0.3 * clusterSize;
      if (this.isHeroPreview) {
        layer.userData.isHeroCloud = true;
      }

      group.add(layer);
    }

    // Hero banner: nebula + genre label only (no artist nav points).
    if (this.isHeroPreview) {
      group.position.copy(position);
      return group;
    }

    const minSepWorld = computeCloudArtistMinSeparationWorld({
      clusterSize,
      artistNames: roster.map((a) => a.name),
      diskRadius,
      spreadZHalf,
      count: roster.length,
    });
    const placement = sampleCloudLabelPositionsWithMinSep(
      roster.length,
      diskRadius,
      spreadZHalf,
      clusterSize,
      minSepWorld
    );
    const labelPositions = placement.positions;
    if (placement.diskScale > 1.02) {
      for (const child of group.children) {
        if (child instanceof THREE.Mesh) {
          child.scale.multiplyScalar(placement.diskScale);
        }
      }
    }

    // 🔥 Группы: случайно в цилиндре внутри облака + минимальный 3D зазор между метками
    roster.forEach((user, i) => {
      const geo = new THREE.SphereGeometry(0.07, 16, 16);

      const mat = new THREE.MeshBasicMaterial({
        color: color,
        transparent: true,
        opacity: 0.9,
      });

      const mesh = new THREE.Mesh(geo, mat);

      const pos = labelPositions[i]!;
      mesh.position.copy(pos);
      const z = pos.z;
      const zNorm = spreadZ > 1e-6 ? z / (spreadZ * CLOUD_ARTIST_Z_FR) : 0;
      const scale = 0.05 + (1 - (zNorm + 1) / 2) * 0.1;
      mesh.scale.setScalar(scale);

      mesh.userData = user;
      mesh.userData.label = null;
      mesh.userData.baseColor = color.clone();
      mesh.userData.hoverProgress = 0;
      mesh.userData.searchHighlightProgress = 0;
      mesh.userData.searchDimProgress = 0;
      mesh.userData.navActiveProgress = 0;
      mesh.userData.labelLayoutOffset = new THREE.Vector3();

      const ambientGeo = new THREE.SphereGeometry(0.16, 12, 12);
      const ambientMat = new THREE.MeshBasicMaterial({
        color: this.navAmbientColor,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const ambient = new THREE.Mesh(ambientGeo, ambientMat);
      ambient.visible = false;
      mesh.add(ambient);
      mesh.userData.navAmbient = ambient;

      const ringGeo = new THREE.TorusGeometry(0.11, 0.007, 8, 28);
      const ringMat = new THREE.MeshBasicMaterial({
        color: this.searchGoldColor,
        transparent: true,
        opacity: 0,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.visible = false;
      mesh.add(ring);
      mesh.userData.searchRing = ring;

      if (!user.publicSlug.startsWith('__preview__')) {
        this.clickableNodes.push(mesh);
      }

      group.add(mesh);
    });

    group.position.copy(position);

    return group;
  }

  private onProfileDisplayNameUpdated = (event: Event) => {
    const e = event as CustomEvent<ProfileNameUpdatedDetail>;
    const name = e.detail?.name?.trim();
    if (!name) return;
    const slug = e.detail?.publicSlug?.trim();
    if (!slug) return;

    for (const mesh of this.clickableNodes) {
      const u = mesh.userData as SceneArtist;
      if (u.publicSlug !== slug) continue;
      u.name = name;
      const sprite = mesh.userData.label as THREE.Sprite | null;
      if (sprite) {
        this.disposeArtistLabelSprite(sprite);
        mesh.userData.label = null;
      }
    }

    if (this.activeCard && this.cardAnchorObject) {
      const anchorData = this.cardAnchorObject.userData as SceneArtist;
      if (anchorData.publicSlug === slug) {
        anchorData.name = name;
        const titleEl = this.activeCard.querySelector('.universe3d-card__title-label');
        if (titleEl) {
          titleEl.textContent = name;
        }
      }
    }
  };

  private onClick = (event: MouseEvent) => {
    this.activateArtistFromClientEvent(event, { dismissCardOnMiss: true });
  };

  private activateArtistFromClientEvent(
    event: MouseEvent,
    options?: { dismissCardOnMiss?: boolean }
  ): boolean {
    if (Date.now() < this.ignoreClickUntil) {
      return false;
    }

    if (isUniverseSceneOverlayTarget(event.target)) {
      return false;
    }

    if (this.activeCard && event.target instanceof Node && this.activeCard.contains(event.target)) {
      return false;
    }

    this.updateMouseFromClientEvent(event);
    return this.activateArtistFromCurrentRay(options);
  }

  /** Label text first, then the artist point — a shifted name must not lose the click to a neighbor dot. */
  private activateArtistFromCurrentRay(options?: { dismissCardOnMiss?: boolean }): boolean {
    const labelNode = this.pickArtistFromLabelRay();
    if (labelNode) {
      this.handleArtistNodeActivation(labelNode);
      return true;
    }

    const bridgeNode = this.pickArtistFromNamePlanetBridgeAtCanvasPx(
      this.getPointerCanvasPxFromMouseNdc()
    );
    if (bridgeNode) {
      this.handleArtistNodeActivation(bridgeNode);
      return true;
    }

    const intersects = this.raycaster.intersectObjects(this.clickableNodes, true);

    for (let i = 0; i < intersects.length; i++) {
      const artistNode = this.resolveArtistNodeFromIntersection(intersects[i].object);
      if (artistNode) {
        this.handleArtistNodeActivation(artistNode);
        return true;
      }
    }

    if (options?.dismissCardOnMiss && this.activeCard) {
      this.dismissCard();
    }

    return false;
  }

  private updateMouseFromClientEvent(event: MouseEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.mouse, this.camera);
  }

  private pickArtistFromLabelRay(): THREE.Object3D | null {
    const labelSprites = this.collectVisibleArtistLabelSprites();
    if (labelSprites.length === 0) {
      return null;
    }
    const labelHits = this.raycaster.intersectObjects(labelSprites, false);
    for (let i = 0; i < labelHits.length; i++) {
      if (!this.isArtistLabelSpriteHit(labelHits[i])) {
        continue;
      }
      const artistNode = this.resolveArtistNodeFromLabelSprite(labelHits[i].object as THREE.Sprite);
      if (artistNode) {
        return artistNode;
      }
    }
    return null;
  }

  private getPointerCanvasPxFromMouseNdc(): { px: number; py: number } {
    const canvas = this.renderer.domElement;
    const viewW = Math.max(1, canvas.clientWidth);
    const viewH = Math.max(1, canvas.clientHeight);
    return {
      px: ((this.mouse.x + 1) / 2) * viewW,
      py: ((1 - this.mouse.y) / 2) * viewH,
    };
  }

  private clientToCanvasPx(clientX: number, clientY: number): { px: number; py: number } {
    const rect = this.renderer.domElement.getBoundingClientRect();
    return { px: clientX - rect.left, py: clientY - rect.top };
  }

  /** Screen-pixel corridor between label glyph bottom and the artist sphere (not covered by ray hits). */
  private pickArtistFromNamePlanetBridgeAtCanvasPx(pointer: {
    px: number;
    py: number;
  }): THREE.Object3D | null {
    const { px, py } = pointer;
    const viewH = Math.max(1, this.renderer.domElement.clientHeight);
    const scratch = this.artistLabelLayoutScratch;
    let best: THREE.Object3D | null = null;
    let bestCameraDistance = Infinity;

    for (const obj of this.clickableNodes) {
      const mesh = obj as THREE.Mesh;
      const sprite = mesh.userData.label as THREE.Sprite | null;
      if (!sprite?.visible) continue;
      const material = sprite.material as THREE.SpriteMaterial;
      if (material.opacity < 0.02) continue;

      mesh.getWorldPosition(scratch.anchorWorld);
      const distance = this.camera.position.distanceTo(scratch.anchorWorld);
      const anchorPx = this.projectWorldToCanvasPx(scratch.anchorWorld);
      const artist = mesh.userData as SceneArtist;
      const foot = artistLabelWorldFootprint(artist.name);
      const spritePx = this.projectWorldToCanvasPx(sprite.position);
      const centerXPx = worldLengthToScreenPx(foot.centerOffsetX, distance, viewH, this.camera.fov);
      const centerYPx = worldLengthToScreenPx(foot.centerOffsetY, distance, viewH, this.camera.fov);
      const labelHalfW = worldLengthToScreenPx(foot.halfW, distance, viewH, this.camera.fov);
      const labelHalfH = worldLengthToScreenPx(foot.halfH, distance, viewH, this.camera.fov);
      const spriteHalfHPx = worldLengthToScreenPx(
        ARTIST_LABEL_SPRITE_WORLD.scaleY / 2,
        distance,
        viewH,
        this.camera.fov
      );
      const sphereRadiusPx = worldLengthToScreenPx(
        artistPointWorldRadiusFromMeshScale(mesh.scale.x),
        distance,
        viewH,
        this.camera.fov
      );

      const hit = isPointInArtistLabelPlanetBridgePx({
        px,
        py,
        labelCx: spritePx.x + centerXPx,
        labelCy: spritePx.y - centerYPx,
        labelHalfW,
        labelHalfH,
        anchorPx: anchorPx.x,
        anchorPy: anchorPx.y,
        spriteBottomPx: spritePx.y + spriteHalfHPx,
        sphereRadiusPx,
      });

      if (!hit) continue;
      if (distance < bestCameraDistance) {
        bestCameraDistance = distance;
        best = mesh;
      }
    }

    return best;
  }

  private collectVisibleArtistLabelSprites(): THREE.Sprite[] {
    const sprites: THREE.Sprite[] = [];
    for (const mesh of this.clickableNodes) {
      const sprite = mesh.userData?.label as THREE.Sprite | null;
      if (!sprite?.visible) continue;
      const opacity = (sprite.material as THREE.SpriteMaterial).opacity;
      if (opacity > 0.01) {
        sprites.push(sprite);
      }
    }
    return sprites;
  }

  private resolveArtistNodeFromLabelSprite(sprite: THREE.Sprite): THREE.Object3D | null {
    for (const mesh of this.clickableNodes) {
      if (mesh.userData?.label === sprite) return mesh;
    }
    return null;
  }

  private syncArtistCardPlayButtonStateForCard(card: HTMLElement): void {
    const slug = card.dataset.artistSlug?.trim() ?? '';
    if (!slug) return;
    const snapshot = this.getArtistCardPlaySnapshot?.() ?? {
      startingArtistSlug: null,
      activeArtistSlug: null,
      isPlaying: false,
      hasActiveQueue: false,
    };
    const phase = resolveArtistCardPlayButtonPhase({ cardArtistSlug: slug, ...snapshot });
    syncUniverse3dCardPlayButtonForSlug(card, phase, this.artistCardPlayLabels);
  }

  private dismissCard() {
    if (this.activeCard) {
      this.onArtistCardOpenChange?.(false);
    }
    this.activeCard?.remove();
    this.activeCard = null;
    this.cardAnchorObject = null;
    this.navigationActiveObject = null;
  }

  private isEditableKeyTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  }

  private resolveArtistNodeFromIntersection(object: THREE.Object3D): THREE.Object3D | null {
    let current: THREE.Object3D | null = object;
    while (current) {
      if (current.userData?.name) {
        // Only the nav point sphere — not search ring / nav ambient children.
        return object === current ? current : null;
      }
      current = current.parent;
    }
    return null;
  }

  private handleArtistNodeActivation(obj: THREE.Object3D): void {
    if (this.activeCard && this.cardAnchorObject === obj) {
      this.dismissCard();
      return;
    }
    this.showCard(obj);
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !this.activeCard) return;
    if (this.isEditableKeyTarget(e.target)) return;
    e.preventDefault();
    this.dismissCard();
  };

  /**
   * Desktop only: max bottom edge of the card in viewport Y (px).
   * Keeps the anchored card above the scroll hint / mini-player.
   * Mobile centering must not use this — the hint is an overlay, not a layout edge.
   */
  private getViewportBottomLimitY(): number {
    const margin = 16;
    const gapAboveChrome = 12;

    const scrollHint = document.querySelector('.universe-scroll-hint');
    if (scrollHint) {
      return scrollHint.getBoundingClientRect().top - gapAboveChrome;
    }

    const mini = document.querySelector('.mini-player');
    if (mini) {
      return mini.getBoundingClientRect().top - gapAboveChrome;
    }

    const vv = window.visualViewport;
    const h = vv?.height ?? window.innerHeight;
    return h - margin;
  }

  private isMobile(): boolean {
    return window.innerWidth < 768;
  }

  /** Lowest viewport Y of the floating top chrome (search / profile / sign-in). */
  private getTopChromeBottomViewport(): number | null {
    const selectors = [
      '.universe-search__field',
      '.home-scene__sign-in',
      '.home-scene .header__profile',
    ];
    let bottom: number | null = null;
    for (const selector of selectors) {
      const el = document.querySelector(selector);
      if (!(el instanceof HTMLElement)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.height <= 0) continue;
      bottom = bottom == null ? rect.bottom : Math.max(bottom, rect.bottom);
    }
    return bottom;
  }

  /**
   * Mobile available scene, in viewport Y: below top chrome, above the mini-player.
   * The scroll hint is not part of this rect — it sits in the leftover gap as an overlay.
   */
  private getMobileSceneVerticalBounds(): { minTopViewport: number; maxBottomViewport: number } {
    const margin = 16;
    const gapAboveChrome = 12;
    const layerRect = this.uiLayer.getBoundingClientRect();

    let minTopViewport = layerRect.top + margin;
    const chromeBottom = this.getTopChromeBottomViewport();
    if (chromeBottom != null) {
      minTopViewport = Math.max(minTopViewport, chromeBottom + gapAboveChrome);
    }

    let maxBottomViewport = layerRect.bottom - margin;
    const mini = document.querySelector('.mini-player');
    if (mini instanceof HTMLElement) {
      maxBottomViewport = Math.min(
        maxBottomViewport,
        mini.getBoundingClientRect().top - gapAboveChrome
      );
    }

    return { minTopViewport, maxBottomViewport };
  }

  /** Center the card in the available mobile scene, in uiLayer (position:absolute) coordinates. */
  private centerCard(card: HTMLElement) {
    const layerRect = this.uiLayer.getBoundingClientRect();
    const rect = card.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    const { minTopViewport, maxBottomViewport } = this.getMobileSceneVerticalBounds();

    const left = (layerRect.width - w) / 2;
    const centerY = (minTopViewport + maxBottomViewport) / 2;
    let top = centerY - h / 2 - layerRect.top;

    const minTopLocal = minTopViewport - layerRect.top;
    const maxTopLocal = maxBottomViewport - layerRect.top - h;
    top = THREE.MathUtils.clamp(top, minTopLocal, Math.max(minTopLocal, maxTopLocal));

    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }

  /** Project a world point to WebGL canvas pixel coordinates (origin top-left). */
  private projectWorldToCanvasPx(world: THREE.Vector3): { x: number; y: number } {
    const ndc = this.artistLabelLayoutScratch.ndc.copy(world).project(this.camera);
    const canvas = this.renderer.domElement;
    const w = Math.max(1, canvas.clientWidth);
    const h = Math.max(1, canvas.clientHeight);
    return {
      x: (ndc.x * 0.5 + 0.5) * w,
      y: (-ndc.y * 0.5 + 0.5) * h,
    };
  }

  /**
   * Screen-space label de-overlap with smoothed world offsets (stable while the camera moves).
   */
  private applyArtistLabelScreenLayout(): void {
    if (this.isHeroPreview) {
      return;
    }

    const canvas = this.renderer.domElement;
    const viewW = Math.max(1, canvas.clientWidth);
    const viewH = Math.max(1, canvas.clientHeight);
    const scratch = this.artistLabelLayoutScratch;

    this.artistLabelScreenLayoutItems.length = 0;
    this.artistLabelLayoutMeshes.length = 0;

    for (const obj of this.clickableNodes) {
      const mesh = obj as THREE.Mesh;
      const sprite = mesh.userData.label as THREE.Sprite | null;
      if (!sprite?.visible) {
        continue;
      }
      const material = sprite.material as THREE.SpriteMaterial;
      if (material.opacity < 0.02) {
        continue;
      }

      mesh.getWorldPosition(scratch.anchorWorld);
      const distance = this.camera.position.distanceTo(scratch.anchorWorld);
      const anchorPx = this.projectWorldToCanvasPx(scratch.anchorWorld);
      const artist = mesh.userData as SceneArtist;
      const rect = estimateArtistLabelScreenRectPx({
        name: artist.name,
        anchorScreenX: anchorPx.x,
        anchorScreenY: anchorPx.y,
        distance,
        viewportHeightPx: viewH,
        cameraFovDeg: this.camera.fov,
      });

      const id = this.artistLabelScreenLayoutItems.length;
      this.artistLabelScreenLayoutItems.push({
        id,
        cx: rect.cx,
        cy: rect.cy,
        halfW: rect.halfW,
        halfH: rect.halfH,
        offsetX: 0,
        offsetY: 0,
      });
      this.artistLabelLayoutMeshes.push(mesh);
    }

    this.labelLayoutGeneration += 1;
    const generation = this.labelLayoutGeneration;
    const LAYOUT_LERP = 0.18;

    if (this.artistLabelScreenLayoutItems.length >= 2) {
      resolveScreenLabelLayout(this.artistLabelScreenLayoutItems, {
        paddingPx: 6,
        iterations: 12,
      });

      for (let i = 0; i < this.artistLabelScreenLayoutItems.length; i++) {
        const item = this.artistLabelScreenLayoutItems[i]!;
        const mesh = this.artistLabelLayoutMeshes[i]!;
        mesh.userData.labelLayoutGeneration = generation;
        mesh.getWorldPosition(scratch.anchorWorld);
        screenPixelDeltaToWorldOffset(
          this.camera,
          scratch.anchorWorld,
          item.offsetX,
          item.offsetY,
          viewW,
          viewH,
          scratch.worldOffsetTarget
        );
        const layoutOffset = mesh.userData.labelLayoutOffset as THREE.Vector3;
        layoutOffset.lerp(scratch.worldOffsetTarget, LAYOUT_LERP);
      }
    }

    scratch.worldOffset.set(0, 0, 0);
    for (const obj of this.clickableNodes) {
      const mesh = obj as THREE.Mesh;
      const layoutOffset = mesh.userData.labelLayoutOffset as THREE.Vector3 | undefined;
      if (!layoutOffset) continue;
      if (mesh.userData.labelLayoutGeneration === generation) continue;
      layoutOffset.lerp(scratch.worldOffset, LAYOUT_LERP);
    }

    for (const obj of this.clickableNodes) {
      const mesh = obj as THREE.Mesh;
      const sprite = mesh.userData.label as THREE.Sprite | null;
      if (!sprite?.visible) {
        continue;
      }
      this.positionArtistLabelSprite(mesh, sprite);
    }
  }

  private positionArtistLabelSprite(mesh: THREE.Mesh, sprite: THREE.Sprite): void {
    const scratch = this.artistLabelLayoutScratch;
    mesh.getWorldPosition(scratch.anchorWorld);
    scratch.baseLabelWorld.copy(scratch.anchorWorld);
    const layoutOffset = mesh.userData.labelLayoutOffset as THREE.Vector3 | undefined;
    if (layoutOffset) {
      scratch.baseLabelWorld.add(layoutOffset);
    }
    scratch.baseLabelWorld.y += ARTIST_LABEL_SPRITE_WORLD.baseYOffset;
    sprite.position.copy(scratch.baseLabelWorld);
  }

  /** Project cluster point to coordinates inside `uiLayer` (matches position:absolute). */
  private projectObjectToLayer(obj: THREE.Object3D): { x: number; y: number } {
    const worldPos = new THREE.Vector3();
    obj.getWorldPosition(worldPos);
    worldPos.project(this.camera);

    const canvas = this.renderer.domElement;
    const cRect = canvas.getBoundingClientRect();
    const layerRect = this.uiLayer.getBoundingClientRect();

    const xV = (worldPos.x * 0.5 + 0.5) * cRect.width + cRect.left;
    const yV = (-worldPos.y * 0.5 + 0.5) * cRect.height + cRect.top;

    return {
      x: xV - layerRect.left,
      y: yV - layerRect.top,
    };
  }

  /** Full layout: measure height, optional scroll, clamp so the card stays in the safe rect. */
  private layoutCard(card: HTMLElement, anchorX: number, anchorY: number) {
    const margin = 16;
    const layerRect = this.uiLayer.getBoundingClientRect();
    let minTopLocal: number;
    let maxBottomLocal: number;

    if (this.isMobile()) {
      const { minTopViewport, maxBottomViewport } = this.getMobileSceneVerticalBounds();
      minTopLocal = minTopViewport - layerRect.top;
      maxBottomLocal = maxBottomViewport - layerRect.top;
    } else {
      const bottomLimitViewport = this.getViewportBottomLimitY();
      maxBottomLocal = bottomLimitViewport - layerRect.top;
      minTopLocal = Math.max(0, margin - layerRect.top);
    }

    const availableHeight = Math.max(120, maxBottomLocal - minTopLocal);

    card.style.maxHeight = '';
    card.style.minHeight = '';
    card.style.overflowY = '';

    let rect = card.getBoundingClientRect();
    let h = rect.height;
    const w = rect.width;

    if (h > availableHeight) {
      card.style.minHeight = '0';
      card.style.maxHeight = `${availableHeight}px`;
      card.style.overflowY = 'auto';
      rect = card.getBoundingClientRect();
      h = rect.height;
    }

    if (this.isMobile()) {
      this.centerCard(card);
    } else {
      this.positionCardAtAnchor(card, anchorX, anchorY, h, w);
    }
  }

  /**
   * Place card near projected point using layer + viewport bounds.
   * Pass h/w from a fresh measure; if omitted, reads from DOM (e.g. per-frame follow).
   */
  private positionCardAtAnchor(
    card: HTMLElement,
    anchorX: number,
    anchorY: number,
    h?: number,
    w?: number
  ) {
    const margin = 16;
    const layerRect = this.uiLayer.getBoundingClientRect();
    const bottomLimitViewport = this.getViewportBottomLimitY();
    const maxBottomLocal = bottomLimitViewport - layerRect.top;
    const minTopLocal = Math.max(0, margin - layerRect.top);
    const minLeftLocal = Math.max(0, margin - layerRect.left);
    const maxRightViewport = window.innerWidth - margin;

    const rect = card.getBoundingClientRect();
    const hh = h ?? rect.height;
    const ww = w ?? rect.width;

    const offsetX = 22;
    const offsetY = -90;

    let left = anchorX + offsetX;
    let top = anchorY + offsetY;

    const maxLeft = Math.min(layerRect.width - ww, maxRightViewport - layerRect.left - ww);
    left = THREE.MathUtils.clamp(left, minLeftLocal, Math.max(minLeftLocal, maxLeft));

    const maxTop = maxBottomLocal - hh;
    top = THREE.MathUtils.clamp(top, minTopLocal, Math.max(minTopLocal, maxTop));

    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }

  private layoutCardFromObject() {
    if (!this.activeCard || !this.cardAnchorObject) return;
    const { x, y } = this.projectObjectToLayer(this.cardAnchorObject);
    this.layoutCard(this.activeCard, x, y);
  }

  /**
   * Same-origin relative URLs and absolute http(s)://localhost URLs must use the
   * current page origin so images work on phones (LAN IP) instead of resolving to device localhost.
   */
  private resolveHeaderImageUrl(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    try {
      const u = new URL(trimmed, window.location.href);
      if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') {
        return `${window.location.origin}${u.pathname}${u.search}${u.hash}`;
      }
      return u.href;
    } catch {
      return trimmed;
    }
  }

  /** Fallback href for artist profile links when SPA navigation is unavailable. */
  private buildArtistProfileHref(publicSlug: string): string {
    return this.buildArtistProfileHrefFn?.(publicSlug) ?? '#';
  }

  private handleArtistProfileNavigation(slug: string, event: Event): void {
    event.stopPropagation();
    if (this.onNavigateToArtist) {
      event.preventDefault();
      this.dismissCard();
      this.onNavigateToArtist(slug);
    } else {
      this.dismissCard();
    }
  }

  private bindArtistProfileLink(link: HTMLAnchorElement, slug: string): void {
    link.href = this.buildArtistProfileHref(slug);
    link.addEventListener('click', (event) => {
      this.handleArtistProfileNavigation(slug, event);
    });
  }

  private moveTo(
    x: number,
    y: number,
    z: number,
    onComplete?: () => void,
    options?: { cinematic?: boolean }
  ) {
    this.isAutoMoving = true;

    const startX = this.targetX;
    const startY = this.targetY;
    const startZ = this.targetZ;

    const distance = Math.sqrt((x - startX) ** 2 + (y - startY) ** 2 + (z - startZ) ** 2);

    const duration = options?.cinematic
      ? THREE.MathUtils.clamp(distance * 0.38, 0.95, 2.4)
      : THREE.MathUtils.clamp(distance * 0.25, 0.6, 1.4);
    const startTime = performance.now();

    const step = () => {
      const t = Math.min((performance.now() - startTime) / (duration * 1000), 1);
      const ease = 1 - Math.pow(1 - t, 4); // easeOutCubic

      this.targetX = startX + (x - startX) * ease;
      this.targetY = startY + (y - startY) * ease;
      this.targetZ = startZ + (z - startZ) * ease;

      if (t < 1) {
        requestAnimationFrame(step);
      } else {
        this.isAutoMoving = false;
        onComplete?.();
      }
    };

    step();
  }

  private focusOnObject(obj: THREE.Object3D) {
    const pos = new THREE.Vector3();
    obj.getWorldPosition(pos);

    const desiredZ = THREE.MathUtils.clamp(pos.z + 1.5, this.minCameraZ, this.maxCameraZ);

    this.moveTo(pos.x, pos.y, desiredZ);
  }

  private populateArtistCardChips(
    container: HTMLElement,
    genreLabel: string,
    genreColor: THREE.Color,
    genreCode: string
  ) {
    container.replaceChildren();
    const chip = createUniverse3dArtistCardGenreChip(genreLabel, genreColor);
    chip.classList.add('universe3d-card__chip--interactive');
    chip.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.navigateToGenreCluster(genreCode);
    });
    container.appendChild(chip);
  }

  private showCard(obj: THREE.Object3D, options?: { skipFocus?: boolean }) {
    if (this.activeCard) {
      this.dismissCard();
    }

    if (!options?.skipFocus) {
      this.focusOnObject(obj);
    }

    this.cardAnchorObject = obj;

    const data = obj.userData as Partial<SceneArtist>;
    const title = data.name ?? 'Unknown artist';
    const genreCode = data.genreCode ?? 'other';
    const langKey = document.documentElement.lang?.toLowerCase().startsWith('ru') ? 'ru' : 'en';
    const label = data.genreLabel?.[langKey] ?? genreCode;
    const desktopHeaderImages = desktopHeaderImagesFromStored(data.headerImages);
    const slug = typeof data.publicSlug === 'string' ? data.publicSlug.trim() : '';

    const card = document.createElement('div');
    card.className = 'universe3d-card';
    card.style.visibility = 'hidden';
    if (slug) {
      card.dataset.artistSlug = slug;
    }
    card.innerHTML = `
      ${slug ? '<a class="universe3d-card__media"></a>' : '<div class="universe3d-card__media" aria-hidden="true"></div>'}
      <div class="universe3d-card__body">
        <div class="universe3d-card__chips"></div>
        <div class="universe3d-card__title"></div>
        <button class="universe3d-card__play" type="button"></button>
      </div>
    `;

    const titleSlot = card.querySelector('.universe3d-card__title');
    if (titleSlot) {
      if (slug) {
        const titleLink = document.createElement('a');
        titleLink.className = 'universe3d-card__title';

        const titleTextEl = document.createElement('span');
        titleTextEl.className = 'universe3d-card__title-text';

        const nameEl = document.createElement('span');
        nameEl.className = 'universe3d-card__title-label';
        nameEl.textContent = title;
        titleTextEl.appendChild(nameEl);

        titleLink.appendChild(titleTextEl);

        this.bindArtistProfileLink(titleLink, slug);
        titleSlot.replaceWith(titleLink);
      } else {
        titleSlot.textContent = title;
      }
    }

    const mediaEl = card.querySelector('.universe3d-card__media');
    const chipsEl = card.querySelector('.universe3d-card__chips');
    if (chipsEl instanceof HTMLElement) {
      const genreColor = resolveArtistGenreClusterColor({
        genreCode,
        clusterColorsByGenreCode: this.clusterColorsByGenreCode,
        artistClusterColor: data.clusterColor,
      });
      this.populateArtistCardChips(chipsEl, label, genreColor, genreCode);
    }
    if (slug) {
      const cornerArrowTemplate = document.createElement('template');
      cornerArrowTemplate.innerHTML = universe3dArtistCardCornerArrowMarkup().trim();
      const cornerArrow = cornerArrowTemplate.content.firstElementChild;
      if (cornerArrow) {
        card.appendChild(cornerArrow);
      }
    }

    if (mediaEl instanceof HTMLAnchorElement && slug) {
      this.bindArtistProfileLink(mediaEl, slug);
    }
    if (mediaEl instanceof HTMLElement) {
      populateUniverse3dArtistCardMedia(mediaEl, {
        title,
        rawHeaderImages: desktopHeaderImages,
        mobileHeaderImage: data.mobileHeaderImage,
        resolveUrl: (raw) => this.resolveHeaderImageUrl(raw),
        onImageLoaded: () => {
          if (this.activeCard !== card || !this.cardAnchorObject) return;
          this.layoutCardFromObject();
        },
        shouldApplyCallbacks: () => this.activeCard === card && !!this.cardAnchorObject,
      });
    }

    const playButton = card.querySelector('.universe3d-card__play');
    if (playButton instanceof HTMLButtonElement) {
      this.syncArtistCardPlayButtonStateForCard(card);

      playButton.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!this.onPlayArtist) return;
        if (isUniverse3dCardPlayButtonStarting(playButton)) return;

        const slug = typeof data.publicSlug === 'string' ? data.publicSlug.trim() : '';
        const snapshot = this.getArtistCardPlaySnapshot?.() ?? {
          startingArtistSlug: null,
          activeArtistSlug: null,
          isPlaying: false,
          hasActiveQueue: false,
        };
        const phase = resolveArtistCardPlayButtonPhase({ cardArtistSlug: slug, ...snapshot });
        if (phase === 'starting') return;

        const coldStart = phase === 'play' && !isArtistCardPlayResume(slug, snapshot);
        if (coldStart) {
          applyUniverse3dCardPlayButtonState(playButton, {
            phase: 'starting',
            labels: this.artistCardPlayLabels,
          });
        }

        try {
          await this.onPlayArtist(data as SceneArtist);
        } catch {
          // fall through to resync
        } finally {
          this.syncArtistCardPlayButtonStateForCard(card);
        }
      });
    }

    this.uiLayer.appendChild(card);
    this.activeCard = card;
    this.onArtistCardOpenChange?.(true);

    requestAnimationFrame(() => {
      if (this.activeCard !== card || !this.cardAnchorObject) return;
      this.layoutCardFromObject();
      card.style.visibility = '';
    });
  }

  private initControls() {
    window.addEventListener('wheel', this.handleWheel, { passive: false });
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('mousemove', this.handleMouseMove);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('touchstart', this.handleTouchStart, { passive: false });
    canvas.addEventListener('touchmove', this.handleTouchMove, { passive: false });
    canvas.addEventListener('touchend', this.handleTouchEnd);
    canvas.addEventListener('touchcancel', this.handleTouchCancel);
  }

  private initArtistHoverCursor() {
    const canvas = this.renderer.domElement;
    canvas.addEventListener('mousemove', this.handleArtistHoverCursor);
    canvas.addEventListener('mouseleave', this.handleArtistHoverCursorLeave);
  }

  private isInteractionLocked() {
    return this.activeCard !== null;
  }

  private handleWheel = (e: WheelEvent) => {
    if (this.isInteractionLocked()) {
      e.preventDefault();
      return;
    }

    if (isUniverseSceneOverlayTarget(e.target)) {
      return;
    }

    const rect = this.renderer.domElement.getBoundingClientRect();

    this.mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    if (e.ctrlKey) {
      e.preventDefault();
    }

    e.preventDefault();

    // Wheel (2-finger scroll) и trackpad pinch (ctrlKey) -> одна система velocity.
    // Движение камеры применяем в animate(), а сюда кладем только импульс (замедление у облаков — zoomScale в animate).
    const WHEEL_VELOCITY_SCALE = e.ctrlKey ? 0.02 : 0.008;

    const baseDelta = -e.deltaY;
    const normalizedDelta = e.ctrlKey ? baseDelta * 2.5 : baseDelta;
    this.zoomVelocity += normalizedDelta * WHEEL_VELOCITY_SCALE;
    this.zoomVelocity = THREE.MathUtils.clamp(this.zoomVelocity, -8, 8);
  };

  private handleMouseDown = (e: MouseEvent) => {
    if (this.isInteractionLocked()) return;
    if (isUniverseSceneOverlayTarget(e.target)) return;
    this.isDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private handleMouseUp = () => {
    this.isDragging = false;
  };

  private handleMouseMove = (e: MouseEvent) => {
    if (!this.isDragging || this.isInteractionLocked()) return;
    if (isUniverseSceneOverlayTarget(e.target)) {
      this.isDragging = false;
      return;
    }

    const rawDx = e.clientX - this.lastPointerX;
    const rawDy = e.clientY - this.lastPointerY;

    const PAN_BASE = 0.004;

    // используем ТОЛЬКО proximity (у тебя уже есть panFactor из animate)
    const PAN_SENSITIVITY = this.proximityPanFactor;

    const dx = rawDx * PAN_BASE * PAN_SENSITIVITY;
    const dy = rawDy * PAN_BASE * PAN_SENSITIVITY;

    this.targetX -= dx;
    this.targetY += dy;

    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private handleArtistHoverCursor = (e: MouseEvent) => {
    this.updateArtistHoverCursor(e.clientX, e.clientY);
  };

  private handleArtistHoverCursorLeave = () => {
    this.hoveredObject = null;
    this.renderer.domElement.style.cursor = 'default';
  };

  private updateArtistHoverCursor(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();

    this.mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.mouse, this.camera);

    const labelNode = this.pickArtistFromLabelRay();
    if (labelNode) {
      this.hoveredObject = labelNode;
      this.renderer.domElement.style.cursor = 'pointer';
      return;
    }

    const bridgeNode = this.pickArtistFromNamePlanetBridgeAtCanvasPx(
      this.clientToCanvasPx(clientX, clientY)
    );
    if (bridgeNode) {
      this.hoveredObject = bridgeNode;
      this.renderer.domElement.style.cursor = 'pointer';
      return;
    }

    const intersects = this.raycaster.intersectObjects(this.clickableNodes, true);

    for (let i = 0; i < intersects.length; i++) {
      const artistNode = this.resolveArtistNodeFromIntersection(intersects[i].object);
      if (artistNode) {
        this.hoveredObject = artistNode;
        this.renderer.domElement.style.cursor = 'pointer';
        return;
      }
    }

    this.hoveredObject = null;
    this.renderer.domElement.style.cursor = 'default';
  }

  private handleTouchStart = (e: TouchEvent) => {
    this.isTouchActive = true;
    // мгновенно останавливаем любую инерцию
    this.zoomVelocity = 0;
    this.pinchVelocity = 0;
    this.panVelocityX = 0;
    this.panVelocityY = 0;
    this.lastMoveTime = performance.now();

    if (e.touches.length === 1) {
      this.touchStartX = e.touches[0].clientX;
      this.touchStartY = e.touches[0].clientY;
      this.lastPointerX = e.touches[0].clientX;
      this.lastPointerY = e.touches[0].clientY;
      this.lastMoveTime = performance.now();
      this.touchPanCommitted = false;
      this.touchHadPinch = false;
    }

    if (e.touches.length === 2) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];

      this.lastPinchCenterX = (t1.clientX + t2.clientX) / 2;
      this.lastPinchCenterY = (t1.clientY + t2.clientY) / 2;

      this.lastPinchDistance = 0;
      this.touchHadPinch = true;
      this.touchPanCommitted = false;
    }
  };

  private handleTouchMove = (e: TouchEvent) => {
    if (e.touches.length === 1 || e.touches.length === 2) {
      e.preventDefault();
    }

    if (this.isInteractionLocked()) {
      if (e.touches.length === 1) {
        const t = e.touches[0];
        const dxFromStart = t.clientX - this.touchStartX;
        const dyFromStart = t.clientY - this.touchStartY;
        if (Math.abs(dxFromStart) + Math.abs(dyFromStart) > TOUCH_MOVE_THRESHOLD_PX) {
          this.touchPanCommitted = true;
        }
      }
      return;
    }

    if (e.touches.length !== 2) {
      this.lastPinchDistance = 0;
      this.lastPinchCenterX = 0;
      this.lastPinchCenterY = 0;
    }

    if (e.touches.length === 1) {
      const t = e.touches[0];

      const dxFromStart = t.clientX - this.touchStartX;
      const dyFromStart = t.clientY - this.touchStartY;

      if (
        !this.touchPanCommitted &&
        Math.abs(dxFromStart) + Math.abs(dyFromStart) > TOUCH_MOVE_THRESHOLD_PX
      ) {
        this.touchPanCommitted = true;
      }

      if (!this.touchPanCommitted) {
        this.lastPointerX = t.clientX;
        this.lastPointerY = t.clientY;
        return;
      }

      const rawDx = t.clientX - this.lastPointerX;
      const rawDy = t.clientY - this.lastPointerY;

      const PAN_BASE = 0.002;
      const PAN_SENSITIVITY = this.proximityPanFactor;

      const dx = rawDx * PAN_BASE * PAN_SENSITIVITY;
      const dy = rawDy * PAN_BASE * PAN_SENSITIVITY;

      this.targetX -= dx;
      this.targetY += dy;

      this.panVelocityX = dx;
      this.panVelocityY = dy;

      this.lastPointerX = t.clientX;
      this.lastPointerY = t.clientY;
    }

    if (e.touches.length === 2) {
      this.touchHadPinch = true;
      const touch1 = e.touches[0];
      const touch2 = e.touches[1];
      const dx = touch1.clientX - touch2.clientX;
      const dy = touch1.clientY - touch2.clientY;
      const dist = Math.sqrt(dx * dx + dy * dy);

      const centerX = (touch1.clientX + touch2.clientX) / 2;
      const centerY = (touch1.clientY + touch2.clientY) / 2;

      if (this.lastPinchDistance === 0) {
        this.lastPinchDistance = dist;
        this.lastPinchCenterX = centerX;
        this.lastPinchCenterY = centerY;
        return;
      }

      const moveX = centerX - this.lastPinchCenterX;
      const moveY = centerY - this.lastPinchCenterY;

      const panSpeed = 0.0005;
      this.targetX += moveX * panSpeed;
      this.targetY -= moveY * panSpeed;

      const rect = this.renderer.domElement.getBoundingClientRect();

      this.mouse.x = ((centerX - rect.left) / rect.width) * 2 - 1;
      this.mouse.y = -((centerY - rect.top) / rect.height) * 2 + 1;

      this.raycaster.setFromCamera(this.mouse, this.camera);
      const ray = this.raycaster.ray;

      const now = performance.now();

      // scale-based zoom вместо delta
      const scale = dist / this.lastPinchDistance;

      // защита от NaN / Infinity
      if (!isFinite(scale) || scale <= 0) return;

      // логарифмический zoom (как в Google Maps)
      const zoomFactor = Math.log(scale) * 2.5;

      // стабильная скорость без взрывов
      const VELOCITY_MULTIPLIER = 18.0;

      const velocity = zoomFactor * VELOCITY_MULTIPLIER;

      // 🔥 как wheel — добавляем, а не заменяем
      this.zoomVelocity += velocity;

      // clamp
      const limit = this.isTouchActive ? 12 : 8;

      this.zoomVelocity = THREE.MathUtils.clamp(this.zoomVelocity, -limit, limit);
      this.lastMoveTime = now;

      // считаем velocity, но НЕ применяем
      this.lastPinchDelta = zoomFactor;
      const VELOCITY_SMOOTHING = 0.22;
      this.pinchVelocity =
        this.pinchVelocity * (1 - VELOCITY_SMOOTHING) + zoomFactor * VELOCITY_SMOOTHING;
      this.pinchVelocity = THREE.MathUtils.clamp(this.pinchVelocity, -50, 50);

      this.lastPinchCenterX = centerX;
      this.lastPinchCenterY = centerY;
      this.lastPinchDistance = dist;
    }
  };

  private handleTouchEnd = (e: TouchEvent) => {
    if (e.touches.length < 2) {
      this.lastPinchDistance = 0;
      this.lastPinchCenterX = 0;
      this.lastPinchCenterY = 0;
    }
    if (e.touches.length === 1) {
      const tr = e.touches[0];
      this.lastPointerX = tr.clientX;
      this.lastPointerY = tr.clientY;
      this.touchStartX = tr.clientX;
      this.touchStartY = tr.clientY;
      this.touchPanCommitted = false;
    }
    const t = e.changedTouches[0];
    if (!t) {
      if (e.touches.length === 0) {
        this.resetTouchGestureState();
      }
      return;
    }

    const dx = t.clientX - this.touchStartX;
    const dy = t.clientY - this.touchStartY;
    const moved = Math.abs(dx) + Math.abs(dy);

    const allFingersUp = e.touches.length === 0;

    const isTap =
      allFingersUp &&
      !this.touchPanCommitted &&
      !this.touchHadPinch &&
      moved <= TOUCH_MOVE_THRESHOLD_PX;

    if (isTap) {
      this.performCanvasTouchTap(t.clientX, t.clientY);
    }

    if (allFingersUp) {
      this.isTouchActive = false;

      this.resetTouchGestureState();
    }
  };

  private handleTouchCancel = () => {
    this.resetTouchGestureState();
  };

  private resetTouchGestureState() {
    this.touchPanCommitted = false;
    this.touchHadPinch = false;
    this.lastPinchDistance = 0;
    this.lastPinchCenterX = 0;
    this.lastPinchCenterY = 0;
  }

  /** Raycast tap on canvas (mobile); single tap deferred, double tap focuses hit target. */
  private performCanvasTouchTap(clientX: number, clientY: number) {
    this.ignoreClickUntil = Date.now() + 400;

    const now = performance.now();
    const delta = now - this.lastTapTime;
    const isDoubleTap = delta > 0 && delta < 400;

    this.lastTapTime = now;

    // обновляем ray (оставь это)
    const rect = this.renderer.domElement.getBoundingClientRect();

    this.mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.mouse, this.camera);

    // 👉 DOUBLE TAP
    if (isDoubleTap) {
      if (this.tapTimeout) {
        clearTimeout(this.tapTimeout);
        this.tapTimeout = null;
      }

      // 👉 берём направление камеры (тот же ray что и zoom)
      this.raycaster.setFromCamera(this.mouse, this.camera);
      const ray = this.raycaster.ray;

      const STEP = 1.5;

      // считаем куда хотим прилететь
      const nextX = this.targetX + ray.direction.x * STEP;
      const nextY = this.targetY + ray.direction.y * STEP;
      const nextZ = this.targetZ + ray.direction.z * STEP;

      // ограничиваем Z
      const clampedZ = THREE.MathUtils.clamp(nextZ, this.minCameraZ, this.maxCameraZ);

      // 🔥 ПЛАВНЫЙ ПЕРЕЛЁТ
      this.moveTo(nextX, nextY, clampedZ);

      return;
    }

    // 👉 SINGLE TAP (с задержкой) — same point+label activation as desktop click
    this.tapTimeout = window.setTimeout(() => {
      const activated = this.activateArtistFromCurrentRay({ dismissCardOnMiss: false });
      if (!activated) {
        this.dismissCard();
      }
    }, 250);
  }

  private noise2D(x: number, y: number) {
    return Math.sin(x * 2.1 + y * 3.7) * 0.5 + 0.5;
  }

  private fbm(x: number, y: number) {
    let value = 0;
    let amp = 0.5;

    for (let i = 0; i < 4; i++) {
      value += amp * this.noise2D(x, y);
      x *= 2;
      y *= 2;
      amp *= 0.5;
    }

    return value;
  }

  private animate = () => {
    if (this.deferInitialFocus) {
      this.deferInitialFocus = false;

      if (this.pendingFocusSlug) {
        this.focusOnArtist(this.pendingFocusSlug);
        sessionStorage.removeItem(UNIVERSE_FOCUS_ARTIST_STORAGE_KEY);
        this.pendingFocusSlug = null;
      } else if (this.pendingFocusGenreCode) {
        this.navigateToGenreCluster(this.pendingFocusGenreCode);
        sessionStorage.removeItem(UNIVERSE_FOCUS_GENRE_STORAGE_KEY);
        this.pendingFocusGenreCode = null;
      } else if (this.pendingFocusObject) {
        this.focusOnObject(this.pendingFocusObject);
        this.pendingFocusObject = null;
      }
    }

    const t = this.clock.getElapsedTime();
    if (this.isHeroPreview) {
      this.heroNavigateHoverProgress +=
        (this.heroNavigateHoverTarget - this.heroNavigateHoverProgress) *
        HERO_PREVIEW_NAVIGATE_HOVER_LERP;
      const heroHover = this.heroNavigateHoverProgress;
      this.heroTime += THREE.MathUtils.lerp(
        HERO_PREVIEW_IDLE_TIME_STEP,
        HERO_PREVIEW_HOVER_TIME_STEP,
        heroHover
      );
    }

    const heroShaderTimeBoost = this.isHeroPreview
      ? this.heroNavigateHoverProgress * HERO_PREVIEW_HOVER_SHADER_TIME_BOOST
      : 0;

    // обновление шейдеров облака
    this.cloudGroups.forEach((cloud) => {
      cloud.children.forEach((layer, i) => {
        const mesh = layer as THREE.Mesh;
        const material = mesh.material;
        if (!material || Array.isArray(material)) return;
        const shaderMaterial = material as THREE.ShaderMaterial;
        if (shaderMaterial.uniforms?.u_time) {
          shaderMaterial.uniforms.u_time.value = t + i * 5 + heroShaderTimeBoost;
        }
      });
    });

    let nearestCluster: THREE.Group | null = null;
    let minDist = Infinity;

    for (const group of this.cloudGroups) {
      const d = this.camera.position.distanceTo(group.position);
      if (d < minDist) {
        minDist = d;
        nearestCluster = group;
      }
    }

    let proximity = 0;

    if (nearestCluster) {
      const NEAR = 2.5;
      const FAR = 6;
      const dist = minDist;

      proximity = 1 - THREE.MathUtils.clamp((dist - NEAR) / (FAR - NEAR), 0, 1);
    }

    const smooth = proximity * proximity * proximity;
    const zoomScale = THREE.MathUtils.lerp(0.1, 0.035, smooth);
    const panFactor = THREE.MathUtils.lerp(2.8, 0.5, Math.pow(smooth, 0.7));
    this.proximityPanFactor = panFactor;

    const baseDamping = this.isTouchActive ? 0.92 : 0.97;

    const speed = Math.abs(this.zoomVelocity);

    // 👉 считаем "медленным" почти всё
    const FAST_THRESHOLD = 4.0;

    // 👉 сильная вязкость внутри облака
    const INSIDE_DAMPING = 0.7;

    let cloudDamping = baseDamping;

    if (this.isCloudDampingEnabled) {
      cloudDamping =
        speed < FAST_THRESHOLD
          ? THREE.MathUtils.lerp(baseDamping, INSIDE_DAMPING, smooth)
          : baseDamping;
    }

    this.zoomVelocity *= cloudDamping;

    if (this.isCloudDampingEnabled) {
      // 🔥 ограничиваем скорость внутри облака
      const insideSpeedLimit = THREE.MathUtils.lerp(8, 2.5, smooth);

      this.zoomVelocity = THREE.MathUtils.clamp(
        this.zoomVelocity,
        -insideSpeedLimit,
        insideSpeedLimit
      );
    }

    this.panVelocityX *= cloudDamping;
    this.panVelocityY *= cloudDamping;

    // Сглаженный zoom по ray из центра экрана (Google Maps-like).
    if (Math.abs(this.zoomVelocity) > 0.00001) {
      this.raycaster.setFromCamera(this.mouse, this.camera);
      const ray = this.raycaster.ray;

      const ZOOM_SCALE = zoomScale;

      const isAtMinZ = this.targetZ <= this.minCameraZ + 0.001;
      const isAtMaxZ = this.targetZ >= this.maxCameraZ - 0.001;
      const isAtBoundary = isAtMinZ || isAtMaxZ;

      if (!isAtBoundary) {
        this.targetX += ray.direction.x * this.zoomVelocity * ZOOM_SCALE;
        this.targetY += ray.direction.y * this.zoomVelocity * ZOOM_SCALE;
      }

      this.targetZ += ray.direction.z * this.zoomVelocity * ZOOM_SCALE;

      this.targetZ = THREE.MathUtils.clamp(this.targetZ, this.minCameraZ, this.maxCameraZ);
    } else {
      this.zoomVelocity = 0;
    }

    if (!this.isTouchActive) {
      this.targetX -= this.panVelocityX;
      this.targetY += this.panVelocityY;

      // убираем микродвижение
      const EPS = 0.00001;
      if (Math.abs(this.panVelocityX) < EPS) this.panVelocityX = 0;
      if (Math.abs(this.panVelocityY) < EPS) this.panVelocityY = 0;
    }

    if (this.isHeroPreview) {
      const hp = this.heroNavigateHoverProgress;
      this.targetZ = this.heroRestCameraZ - hp * HERO_PREVIEW_HOVER_FORWARD_Z_PULL;
      this.targetX = this.heroNavigatePointerNdc.x * HERO_PREVIEW_HOVER_PARALLAX_X * hp;
      this.targetY = this.heroNavigatePointerNdc.y * HERO_PREVIEW_HOVER_PARALLAX_Y * hp;
    }

    const targetPosition = this.tempVec3.set(this.targetX, this.targetY, this.targetZ);
    this.camera.position.copy(targetPosition);

    // ЛОГИКА ВИДИМОСТИ (главное)
    const temp = this.tempVec3;

    this.clickableNodes.forEach((obj) => {
      const mesh = obj as THREE.Mesh;
      mesh.getWorldPosition(temp);
      const distance = this.camera.position.distanceTo(temp);

      const fadeStart = 4;
      const fadeEnd = 1.2;
      const createLabelDistance = 3;

      const t = THREE.MathUtils.clamp((fadeStart - distance) / (fadeStart - fadeEnd), 0, 1);

      const isNavActive = mesh === this.navigationActiveObject;

      let sprite = (mesh.userData?.label as THREE.Sprite | null) ?? null;
      const FADE_SPEED = 0.04;
      const REMOVE_THRESHOLD = 0.02;
      const labelDistance = isNavActive ? fadeStart : createLabelDistance;
      if (distance < labelDistance) {
        if (!sprite) {
          const user = mesh.userData as SceneArtist;
          sprite = this.createArtistLabelSprite(user.name);
          this.scene.add(sprite);
          mesh.userData.label = sprite;
        }
        const material = sprite.material as THREE.SpriteMaterial;
        const labelTarget = isNavActive ? Math.max(t, 0.92) : t;
        material.opacity += (labelTarget - material.opacity) * (isNavActive ? 0.08 : FADE_SPEED);
        sprite.visible = labelTarget > 0.01;
      } else if (sprite && !isNavActive) {
        const material = sprite.material as THREE.SpriteMaterial;
        material.opacity += (0 - material.opacity) * FADE_SPEED;
        sprite.visible = material.opacity > 0.01;

        if (material.opacity < REMOVE_THRESHOLD) {
          this.disposeArtistLabelSprite(sprite);
          mesh.userData.label = null;
          sprite = null;
        }
      }

      const artistData = mesh.userData as SceneArtist;
      const isSearchMatch =
        this.searchActive && this.searchMatchedSlugSet.has(artistData.publicSlug);
      const isSearchDim = this.searchActive && !isSearchMatch;

      const isHovered = !this.isHeroPreview && mesh === this.hoveredObject;
      const isCardActive = this.activeCard !== null;
      const isCardTarget = mesh === this.cardAnchorObject;

      const target = isNavActive || isHovered || (isCardActive && isCardTarget) ? 1 : 0;

      const mat = mesh.material as THREE.MeshBasicMaterial;

      let hp = (mesh.userData.hoverProgress as number) || 0;

      hp += (target - hp) * 0.12;
      mesh.userData.hoverProgress = hp;

      let navHp = (mesh.userData.navActiveProgress as number) || 0;
      navHp += ((isNavActive ? 1 : 0) - navHp) * 0.1;
      mesh.userData.navActiveProgress = navHp;

      let searchHp = (mesh.userData.searchHighlightProgress as number) || 0;
      let searchDim = (mesh.userData.searchDimProgress as number) || 0;
      searchHp += ((isSearchMatch ? 1 : 0) - searchHp) * 0.12;
      searchDim += ((isSearchDim ? 1 : 0) - searchDim) * 0.12;
      mesh.userData.searchHighlightProgress = searchHp;
      mesh.userData.searchDimProgress = searchDim;

      let baseScale = 0.05 + t * 0.15;

      const hoverScale = isNavActive ? 2.15 : 1.8;
      const searchScale = 1.28;
      const navScale = 1.22;
      const finalScale =
        baseScale *
        (1 + hp * (hoverScale - 1)) *
        (1 + searchHp * (searchScale - 1)) *
        (1 + navHp * (navScale - 1));

      const pulse =
        1 +
        Math.sin(performance.now() * 0.005) * 0.05 * hp +
        Math.sin(performance.now() * 0.004) * 0.06 * searchHp +
        Math.sin(performance.now() * 0.0035) * 0.08 * navHp;

      mesh.scale.setScalar(finalScale * pulse);

      const baseCol = mesh.userData.baseColor as THREE.Color;
      mat.color
        .copy(baseCol)
        .lerp(this.hoverLerpWhite, hp * (isNavActive ? 0.55 : 0.4))
        .lerp(this.searchGoldColor, searchHp * 0.55)
        .lerp(this.searchGoldColor, navHp * 0.35);

      let opacity = 0.9 + hp * 0.1 + searchHp * 0.05 + navHp * 0.08;
      opacity *= 1 - searchDim * 0.58;
      mat.opacity = opacity;

      const ring = mesh.userData.searchRing as THREE.Mesh | undefined;
      if (ring) {
        const ringMat = ring.material as THREE.MeshBasicMaterial;
        const targetRingOpacity = Math.max(searchHp * 0.9, navHp);
        ringMat.opacity += (targetRingOpacity - ringMat.opacity) * 0.12;
        ring.visible = ringMat.opacity > 0.02;
        const ringPulse =
          1 + Math.sin(performance.now() * 0.0045) * 0.1 * Math.max(searchHp, navHp);
        ring.scale.setScalar(ringPulse);
        ring.lookAt(this.camera.position);
      }

      const ambient = mesh.userData.navAmbient as THREE.Mesh | undefined;
      if (ambient) {
        const ambientMat = ambient.material as THREE.MeshBasicMaterial;
        const targetAmbient = navHp * 0.22;
        ambientMat.opacity += (targetAmbient - ambientMat.opacity) * 0.1;
        ambient.visible = ambientMat.opacity > 0.01;
        const ambientPulse = 1 + Math.sin(performance.now() * 0.003) * 0.12 * navHp;
        ambient.scale.setScalar(ambientPulse);
      }

      if (sprite && searchDim > 0.01 && !isNavActive) {
        const labelMat = sprite.material as THREE.SpriteMaterial;
        const labelBase = t * (1 - searchDim * 0.72);
        labelMat.opacity = Math.min(labelMat.opacity, labelBase);
      }
    });

    this.applyArtistLabelScreenLayout();

    const clusterLabelDistances = this.clusterLabels.map(({ center }) =>
      this.camera.position.distanceTo(center)
    );
    const nearestClusterDistance =
      clusterLabelDistances.length > 0 ? Math.min(...clusterLabelDistances) : Infinity;

    this.clusterLabels.forEach(({ sprite, center }, index) => {
      const distance = clusterLabelDistances[index]!;
      const isNearest = distance <= nearestClusterDistance + 1e-4;
      const material = sprite.material as THREE.SpriteMaterial;
      const opacity = computeClusterLabelDepthOpacity(distance, isNearest);
      material.opacity = opacity;
      const tint = computeClusterLabelDepthTint(distance, isNearest);
      material.color.setScalar(tint);
      sprite.visible = opacity > 0.01;

      const minScale = 2.5;
      const maxScale = 6;
      const scaleT = THREE.MathUtils.clamp((6 - distance) / 4, 0, 1);
      const scale = minScale + (maxScale - minScale) * scaleT;
      sprite.scale.set(scale, scale * CLUSTER_LABEL_SPRITE_HEIGHT_FR, 1);
    });

    if (this.isHeroPreview) {
      const breathAmp = THREE.MathUtils.lerp(
        HERO_PREVIEW_IDLE_BREATH_AMP,
        HERO_PREVIEW_HOVER_BREATH_AMP,
        this.heroNavigateHoverProgress
      );
      this.scene.traverse((obj) => {
        if (obj.userData?.isHeroCloud) {
          const baseScale = 1.8;
          const breath = 1 + Math.sin(this.heroTime) * breathAmp;
          obj.scale.setScalar(baseScale * breath);
        }
      });
    }

    // рендер
    this.renderer.render(this.scene, this.camera);

    // обновление карточки
    if (this.activeCard) {
      if (this.isMobile()) {
        this.centerCard(this.activeCard);
      } else if (this.cardAnchorObject) {
        const { x, y } = this.projectObjectToLayer(this.cardAnchorObject);
        this.positionCardAtAnchor(this.activeCard, x, y);
      }
    }

    this.animationId = requestAnimationFrame(this.animate);
  };

  private onResize = () => {
    if (this.useContainerSize) {
      const w = Math.max(1, this.containerEl.clientWidth);
      const h = Math.max(1, this.containerEl.clientHeight);
      this.camera.aspect = w / h;
      this.renderer.setSize(w, h);
    } else {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    }
    this.camera.updateProjectionMatrix();
    if (this.isHeroPreview) {
      this.layoutHeroClusterLabels();
    }
    if (this.activeCard && this.cardAnchorObject) {
      this.layoutCardFromObject();
    }
  };

  destroy() {
    if (this.animationId) cancelAnimationFrame(this.animationId);
    this.heroCoverLayoutListener?.removeEventListener('load', this.onHeroCoverLayout);
    this.heroCoverLayoutListener = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    window.removeEventListener('resize', this.onResize);
    window.visualViewport?.removeEventListener('resize', this.onResize);
    if (this.attachedWindowClick) {
      window.removeEventListener('click', this.onClick);
      window.removeEventListener('keydown', this.handleKeyDown);
    }
    window.removeEventListener('profile-name-updated', this.onProfileDisplayNameUpdated);
    window.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('mousemove', this.handleMouseMove);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('mousemove', this.handleArtistHoverCursor);
    canvas.removeEventListener('mouseleave', this.handleArtistHoverCursorLeave);
    canvas.removeEventListener('touchstart', this.handleTouchStart);
    canvas.removeEventListener('touchmove', this.handleTouchMove);
    canvas.removeEventListener('touchend', this.handleTouchEnd);
    canvas.removeEventListener('touchcancel', this.handleTouchCancel);
    this.clickableNodes.forEach((mesh) => {
      const sprite = (mesh.userData?.label as THREE.Sprite | null) ?? null;
      if (!sprite) return;
      this.disposeArtistLabelSprite(sprite);
      mesh.userData.label = null;
    });
    this.dismissCard();
    this.uiLayer?.remove();
    this.renderer.dispose();
  }
}
