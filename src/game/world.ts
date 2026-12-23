import * as THREE from 'three';
import { block, concrete, planks, roof, steel, stencilPaint, type Surface } from './materials';
import { bench, plant, railing, sign, SIGN, skyline } from './props';
import { openingDuelDensity } from './proModel';
import { BANDS } from './ranges';
import { buildLight, buildSky } from './sky';
import { Spring } from './spring';

/** Players who ask their OS for less motion get no camera shake. */
export const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)');

export const EYE_HEIGHT = 1.6;
const CAMERA_PITCH = -0.06;
/** Vertical field of view in degrees. */
const BASE_FOV = 70;
/** On the title screen the view is zoomed in on the rooftop sign, which carries the name of the game. */
const TITLE_FOV = 33;
const TITLE_PITCH = 0.052;
const ZOOM_SECONDS = 0.9;
/** Room kept beside the outermost enemy at the screen edge, in metres. */
const SPOT_MARGIN = 0.9;
/** How far down the player sees, as a slope. Tall phones would otherwise look past the bench at their own feet. */
const LOWEST_VIEW = 0.86;
/** Half of the target's shoulder width, used to place peek positions. */
const TARGET_HALF_WIDTH = 0.4;
const HEAD_Y = 1.66;
const CHEST_Y = 1.1;
/** Outermost points of the bot, which show first: both shoulder tips and the top of the head. */
const OUTLINE = [
  { x: -TARGET_HALF_WIDTH, y: 1.36 },
  { x: TARGET_HALF_WIDTH, y: 1.36 },
  { x: 0, y: 1.85 },
];
const LOW_COVER = 1.5;
/** The scene is never drawn with fewer pixels than this, however slow the graphics card. */
const MIN_PIXELS = 1280 * 720;
const ROOF = { width: 28, depth: 52, near: 2 } as const;

const fullPixelRatio = () => Math.min(window.devicePixelRatio, 2);
const smooth = (k: number) => k * k * (3 - 2 * k);

export type SpotKind = 'edge' | 'rise';

/** A place where an enemy can peek from: behind a cover edge, or rising over a low box. */
export interface Spot {
  id: number;
  kind: SpotKind;
  hidden: THREE.Vector3;
  exposed: THREE.Vector3;
  /** Partial exposure used for fake (jiggle) peeks. */
  shoulder: THREE.Vector3;
  /** Fraction of the hidden → exposed path where the player first sees any part of the enemy. */
  visibleFrom: number;
  /** Horizontal distance from the player to the exposed position, in metres. */
  distance: number;
  /** Relative spawn frequency, from where pros take opening duels. */
  weight: number;
}

export interface CoverDef {
  x: number;
  z: number;
  w: number;
  h: number;
  d: number;
}

// Player stands at the origin looking down -Z. Covers are laid out so every lane is visible.
export const COVERS: readonly CoverDef[] = [
  { x: -5, z: -10, w: 2.2, h: 3, d: 1 },
  { x: 4.5, z: -12, w: 1.3, h: 3.4, d: 1.3 },
  { x: 0, z: -16, w: 2.6, h: 1.1, d: 1.2 },
  { x: 7.2, z: -20, w: 3, h: 3, d: 1 },
  { x: -7.5, z: -22, w: 3, h: 3, d: 1 },
  { x: -1.6, z: -27, w: 1.6, h: 3.4, d: 1.6 },
  { x: 4.2, z: -30, w: 2.6, h: 1.1, d: 1.2 },
  { x: -9, z: -34, w: 3, h: 3, d: 1 },
  { x: 9.5, z: -36, w: 2.6, h: 3, d: 1 },
];

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  /** What decides where enemies can peek: covers and the floor. */
  private readonly occluders: THREE.Object3D[] = [];
  /** Everything a bullet can hit, enemies aside. */
  readonly solids: THREE.Object3D[] = [];
  readonly spots: Spot[] = [];

  private readonly sky = buildSky();
  private readonly cameraBase = new THREE.Vector3(0, EYE_HEIGHT, 0);
  private readonly pitch = new Spring(520, 30);
  private readonly roll = new Spring(260, 20);
  private playFov = BASE_FOV;
  private titleFov = TITLE_FOV;
  /** 0 is the title view, 1 the view the game is played in. */
  private zoom = 1;
  private zoomTo = 1;
  /** Share of the full resolution the scene is drawn at. */
  private scale = 1;
  private readonly onResize = () => this.resize();
  /** How far the picture is moved right, now and at rest, in pixels. */
  private shift = 0;
  private shiftTo = 0;
  /** How far the picture is moved down in play, as a share of the window height. */
  private drop = 0;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(fullPixelRatio());
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.className = 'scene';
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.1, 320);
    this.camera.position.copy(this.cameraBase);
    this.camera.rotation.set(CAMERA_PITCH, 0, 0);

    const wall = concrete();
    const sheetSteel = steel();
    buildLight(this.scene, this.renderer);
    this.scene.add(this.camera, this.sky.mesh, skyline());
    this.buildPlatform(wall);
    this.buildCovers(wall, sheetSteel);
    this.scene.updateMatrixWorld(true);
    this.buildSpots();
    this.buildScenery(sheetSteel);
    this.scene.updateMatrixWorld(true);
    this.fitCamera();

    window.addEventListener('resize', this.onResize);
  }

  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  /** Puts the middle of the sign a sixth of the way down the frame, with room for a table underneath. */
  poseForBoard(): void {
    this.showSign(true);
    const signAngle = Math.atan((SIGN.y + SIGN.height / 2 - EYE_HEIGHT) / -SIGN.z);
    const halfView = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.camera.rotation.x = signAngle - Math.atan((1 - 2 / 6) * halfView);
  }

  /** Moves the range out from under a panel this wide on the left; 0 puts it back. */
  makeRoom(panel: number): void {
    this.shiftTo = panel / 2;
    if (!panel || REDUCED_MOTION.matches) this.shift = this.shiftTo;
    this.applyShift();
  }

  private applyShift(): void {
    const { innerWidth: w, innerHeight: h } = window;
    const down = this.drop * smooth(this.zoom) * h;
    if (this.shift || down) this.camera.setViewOffset(w, h, -this.shift, -down, w, h);
    else this.camera.clearViewOffset();
  }

  pickSpot(used: Set<number>, lastId: number): Spot | null {
    let pool = this.spots.filter((s) => !used.has(s.id) && s.id !== lastId);
    if (!pool.length) pool = this.spots.filter((s) => !used.has(s.id));
    if (!pool.length) return null;
    const total = pool.reduce((sum, s) => sum + s.weight, 0);
    let r = Math.random() * total;
    for (const s of pool) {
      r -= s.weight;
      if (r <= 0) return s;
    }
    return pool[pool.length - 1];
  }

  /** A headshot lifts the view by about a third of a degree; it's back before the next peek. */
  kick(): void {
    if (!REDUCED_MOTION.matches) this.pitch.kick(0.2);
  }

  /** Getting shot rolls the view away from the shooter. `side` is -1 (left) to 1 (right). */
  flinch(side: number): void {
    if (REDUCED_MOTION.matches) return; // the red edge still signals the hit
    this.roll.kick(side < 0 ? -0.75 : 0.75);
    this.pitch.kick(-0.3);
  }

  /** Zooms in on the sign for the title screen, or back out to where the game is played. */
  showSign(on: boolean): void {
    this.zoomTo = on ? 0 : 1;
    if (on || REDUCED_MOTION.matches) this.zoom = this.zoomTo;
    this.applyZoom();
  }

  update(dt: number, now: number): void {
    this.sky.update(now);
    if (this.zoom !== this.zoomTo) {
      this.zoom = Math.min(1, this.zoom + dt / ZOOM_SECONDS);
      this.applyZoom();
    }
    if (Math.abs(this.shiftTo - this.shift) > 0.5) {
      this.shift += (this.shiftTo - this.shift) * (1 - Math.exp(-dt * 7));
      this.applyShift();
    }
    this.camera.rotation.set(this.basePitch() + this.pitch.update(dt), 0, this.roll.update(dt));
  }

  private basePitch(): number {
    return TITLE_PITCH + (CAMERA_PITCH - TITLE_PITCH) * smooth(this.zoom);
  }

  private applyZoom(): void {
    this.camera.fov = this.titleFov + (this.playFov - this.titleFov) * smooth(this.zoom);
    this.camera.updateProjectionMatrix();
    if (this.drop) this.applyShift();
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  /** Draws the scene at a share of the full resolution. Aim isn't affected: it uses the size on screen. */
  setScale(scale: number): void {
    this.scale = scale;
    this.renderer.setPixelRatio(fullPixelRatio() * scale);
  }

  /** The smallest share of the full resolution that still looks acceptable in this window. */
  smallestScale(): number {
    const full = window.innerWidth * window.innerHeight * fullPixelRatio() ** 2;
    return Math.min(1, Math.sqrt(MIN_PIXELS / full));
  }

  /** Pixels the scene is really drawn with, for the staff menu. */
  drawnSize(): string {
    const { width, height } = this.renderer.domElement;
    return `${width}×${height}`;
  }

  private resize(): void {
    this.fitCamera();
    this.renderer.setPixelRatio(fullPixelRatio() * this.scale); // the window may be on another screen now
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  /** Landscape windows use the base view; narrow ones widen it so no enemy peeks off-screen. */
  private fitCamera(): void {
    const aspect = window.innerWidth / window.innerHeight;
    const widest = Math.max(...this.spots.map((s) => (Math.abs(s.exposed.x) + SPOT_MARGIN) / -s.exposed.z));
    const base = Math.tan(THREE.MathUtils.degToRad(BASE_FOV / 2));
    const degrees = (halfHeight: number) => 2 * THREE.MathUtils.radToDeg(Math.atan(halfHeight));
    this.camera.aspect = aspect;
    const halfHeight = Math.max(base, widest / aspect);
    this.playFov = degrees(halfHeight);
    this.drop = Math.max(0, (halfHeight - LOWEST_VIEW) / (2 * halfHeight));
    // Leave a tenth of the width free on both sides of the sign.
    const signHalf = SIGN.width / 2 / -SIGN.z / 0.8;
    this.titleFov = Math.max(TITLE_FOV, degrees(signHalf / aspect));
    this.applyShift();
    this.applyZoom();
  }

  private buildPlatform(wall: THREE.Material): void {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOF.width, ROOF.depth), roof(ROOF.width, ROOF.depth, ROOF.near, COVERS));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, ROOF.near - ROOF.depth / 2);
    floor.receiveShadow = true;
    floor.userData.surface = 'floor' satisfies Surface;
    this.scene.add(floor, railing(ROOF.width, ROOF.near, ROOF.near - ROOF.depth, wall));
    this.occluders.push(floor);
    this.solids.push(floor);
  }

  private buildCovers(tall: THREE.Material, low: THREE.Material): void {
    for (const c of COVERS) {
      const isLow = c.h < LOW_COVER;
      // Shots and sight lines use the plain box; the one on screen has its edges knocked off.
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d));
      mesh.visible = false;
      mesh.position.set(c.x, c.h / 2, c.z);
      mesh.userData.surface = (isLow ? 'steel' : 'concrete') satisfies Surface;
      const shown = new THREE.Mesh(block(c.w, c.h, c.d), isLow ? low : tall);
      shown.position.copy(mesh.position);
      shown.castShadow = shown.receiveShadow = true;
      this.scene.add(mesh, shown);
      this.occluders.push(mesh);
      this.solids.push(mesh);

      // Its distance, and one bar per range band: the same bands the results screen talks about.
      const metres = Math.round(Math.hypot(c.x, c.z));
      const bars = BANDS.findIndex((b) => metres < b.to) + 1;
      const w = isLow ? 0.86 : c.w * 0.62;
      const h = isLow ? 0.86 : w * 1.12;
      const size = isLow ? 0.5 : w * 0.72;
      const label = new THREE.Mesh(new THREE.PlaneGeometry(w, h), stencilPaint([{ text: String(metres), size, y: size * 0.56 }], bars, w, h));
      label.position.set(isLow ? -c.w / 2 + 0.65 : Math.sign(c.x) * 0.06 * c.w, isLow ? 0.02 : c.h / 2 - h / 2 - 0.3, c.d / 2 + 0.012);
      label.receiveShadow = true;
      shown.add(label);
    }
  }

  /** Added after the spots are worked out, so scenery can't change where enemies peek. */
  private buildScenery(paint: THREE.Material): void {
    const name = sign('HOLD THE ANGLE');
    const machines = plant(paint);
    const counter = bench(planks());
    this.scene.add(name.group, machines.group, counter.group);
    const solid = (mesh: THREE.Object3D, surface: Surface) => {
      mesh.userData.surface = surface;
      this.solids.push(mesh);
    };
    for (const m of [...name.letters, ...machines.solids]) solid(m, 'steel');
    solid(counter.solid, 'wood');
  }

  /**
   * Builds peek spots from the cover layout, using the player's perspective so enemies start fully
   * hidden and step fully into view. Every spot is then checked with ray casts against all covers,
   * so a spot that another cover blocks is dropped instead of producing an unfair, unhittable enemy.
   */
  private buildSpots(): void {
    const candidates: Omit<Spot, 'id' | 'visibleFrom'>[] = [];
    for (const c of COVERS) {
      const frontZ = c.z + c.d / 2;
      const backZ = c.z - c.d / 2;
      const tz = backZ - 0.75;
      const depth = -tz;
      const centerX = (c.x / -c.z) * depth;
      if (c.h < LOW_COVER) {
        candidates.push({
          kind: 'rise',
          hidden: new THREE.Vector3(centerX, -1.35, tz),
          exposed: new THREE.Vector3(centerX, 0, tz),
          shoulder: new THREE.Vector3(centerX, -0.32, tz),
          distance: Math.hypot(centerX, tz),
          weight: 0.8,
        });
        continue;
      }
      for (const side of [-1, 1]) {
        const edgeX = c.x + (side * c.w) / 2;
        const front = edgeX / -frontZ;
        const back = edgeX / -backZ;
        const silhouette = (side < 0 ? Math.min(front, back) : Math.max(front, back)) * depth;
        const exposedX = silhouette + side * (TARGET_HALF_WIDTH + 0.35);
        candidates.push({
          kind: 'edge',
          hidden: new THREE.Vector3(centerX, 0, tz),
          exposed: new THREE.Vector3(exposedX, 0, tz),
          shoulder: new THREE.Vector3(silhouette + side * TARGET_HALF_WIDTH * 0.15, 0, tz),
          distance: Math.hypot(exposedX, tz),
          weight: 1,
        });
      }
    }

    const ray = new THREE.Raycaster();
    const eye = this.cameraBase;
    const visible = (p: THREE.Vector3, yOffset: number, xOffset = 0): boolean => {
      const point = new THREE.Vector3(p.x + xOffset, p.y + yOffset, p.z);
      const dir = point.clone().sub(eye);
      const dist = dir.length();
      ray.set(eye, dir.normalize());
      ray.far = dist - 0.05;
      return ray.intersectObjects(this.occluders, false).length === 0;
    };

    const firstVisible = (s: Pick<Spot, 'hidden' | 'exposed'>): number => {
      const p = new THREE.Vector3();
      for (let k = 0; k < 1; k += 0.01) {
        p.lerpVectors(s.hidden, s.exposed, k);
        if (OUTLINE.some((o) => visible(p, o.y, o.x))) return k;
      }
      return 1;
    };

    for (const s of candidates) {
      const shown = visible(s.exposed, HEAD_Y) && (s.kind === 'rise' || visible(s.exposed, CHEST_Y));
      const concealed = !visible(s.hidden, HEAD_Y) && !visible(s.hidden, CHEST_Y);
      if (shown && concealed) this.spots.push({ ...s, id: this.spots.length, visibleFrom: firstVisible(s) });
    }

    // Weight each spot by how often pros take a round's opening duel at that distance (GRID data),
    // normalised to an average of 1. A floor keeps rare long-range spots in the rotation.
    const densities = this.spots.map((s) => openingDuelDensity(s.distance));
    const mean = densities.reduce((a, b) => a + b, 0) / Math.max(1, densities.length);
    this.spots.forEach((s, i) => {
      s.weight *= mean > 0 ? Math.max(0.2, densities[i] / mean) : 1;
    });
  }
}
