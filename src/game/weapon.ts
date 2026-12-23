import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Spring } from './spring';

/** Where the hands sit, in camera space: low and right, clear of every peek spot. */
const REST = new THREE.Vector3(0.17, -0.2, -0.47);
const AIM_DISTANCE = 16;

/** The player's pistol, held in both hands. It points where the cursor points, and it kicks. */
export class Weapon {
  readonly group = new THREE.Group();
  private readonly slide = new THREE.Group();
  private readonly muzzle = new THREE.Object3D();
  private readonly port = new THREE.Object3D();
  private readonly climb = new Spring(420, 24);
  private readonly push = new Spring(520, 30);
  private readonly aim = new THREE.Vector3(0, 0, -AIM_DISTANCE);
  private readonly wanted = new THREE.Vector3(0, 0, -AIM_DISTANCE);
  private readonly matrix = new THREE.Matrix4();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private slideBack = 0;

  constructor() {
    this.buildPistol();
    this.buildHands();
    this.muzzle.position.set(0, 0.024, -0.15);
    this.port.position.set(0.014, 0.036, -0.02);
    this.group.add(this.slide, this.muzzle, this.port);
    this.group.position.copy(REST);
    this.group.visible = false;
  }

  show(visible: boolean): void {
    this.group.visible = visible;
  }

  /** `ndc` is the cursor in -1..1, for a camera with this field of view. */
  aimAt(ndc: THREE.Vector2, camera: THREE.PerspectiveCamera): void {
    this.wanted.set(ndc.x, ndc.y, 0.5).applyMatrix4(camera.projectionMatrixInverse);
    this.wanted.multiplyScalar(-AIM_DISTANCE / this.wanted.z);
  }

  /** `calm` is for players who asked for less motion. */
  fire(calm: boolean): void {
    // The shot goes where the cursor is, so the barrel is there too, even after a fast flick.
    this.aim.copy(this.wanted);
    this.climb.kick(calm ? 1.2 : 5.2);
    this.push.kick(calm ? 0.35 : 1.5);
    this.slideBack = 1;
  }

  muzzlePosition(out: THREE.Vector3): THREE.Vector3 {
    this.pose();
    this.group.updateWorldMatrix(true, true);
    return this.muzzle.getWorldPosition(out);
  }

  /** Where a spent case leaves the slide. */
  portPosition(out: THREE.Vector3): THREE.Vector3 {
    return this.port.getWorldPosition(out);
  }

  update(dt: number): void {
    this.aim.lerp(this.wanted, 1 - Math.exp(-dt * 28));
    this.climb.update(dt);
    this.push.update(dt);
    this.slideBack = Math.max(0, this.slideBack - dt * 14);
    this.pose();
  }

  private pose(): void {
    this.matrix.lookAt(REST, this.aim, this.up);
    this.group.quaternion.setFromRotationMatrix(this.matrix);
    this.group.rotateX(this.climb.value);
    this.group.position.copy(REST);
    this.group.position.z += this.push.value;
    this.group.position.y += this.climb.value * 0.05;
    this.slide.position.z = this.slideBack * 0.045;
  }

  private buildPistol(): void {
    const steel = new THREE.MeshStandardMaterial({ color: 0x5a666f, roughness: 0.34, metalness: 0.85 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x14181c, roughness: 0.6, metalness: 0.4 });
    const polymer = new THREE.MeshStandardMaterial({ color: 0x2b3239, roughness: 0.78 });
    const grip = new THREE.MeshStandardMaterial({ color: 0x1b2025, roughness: 0.95 });
    const paint = new THREE.MeshStandardMaterial({ color: 0x8fd3ff, roughness: 0.45, emissive: 0x8fd3ff, emissiveIntensity: 0.25 });

    // Profiles are drawn from the side: x runs from the back of the gun to the muzzle.
    const side = (points: [number, number][], width: number, bevel: number, hole?: [number, number][]) => {
      const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
      if (hole) shape.holes = [new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x, y)))];
      const depth = width - bevel * 2;
      return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 2 })
        .translate(0, 0, -depth / 2)
        .rotateY(Math.PI / 2);
    };
    const put = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.x = rx;
      parent.add(m);
    };
    const cube = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

    put(this.slide, side([[-0.068, 0.004], [0.136, 0.004], [0.144, 0.014], [0.144, 0.036], [0.138, 0.042], [-0.064, 0.042], [-0.068, 0.036]], 0.03, 0.0035), steel);
    // Barrel, ejection port, and the grooves the hand pulls the slide by.
    put(this.slide, new THREE.CylinderGeometry(0.0075, 0.0075, 0.012, 18).rotateX(Math.PI / 2), dark, 0, 0.024, -0.143);
    put(this.slide, cube(0.018, 0.012, 0.042), dark, 0.0075, 0.0385, -0.02);
    for (let i = 0; i < 7; i++) put(this.slide, cube(0.0312, 0.026, 0.0026), dark, 0, 0.024, 0.026 + i * 0.0056, 0.16);
    for (let i = 0; i < 5; i++) put(this.slide, cube(0.0312, 0.018, 0.0024), dark, 0, 0.026, -0.122 + i * 0.0056, 0.16);
    // Three-dot sights, the same pale blue as everything that belongs to the player.
    put(this.slide, cube(0.0045, 0.01, 0.009), dark, 0, 0.046, -0.132);
    put(this.slide, cube(0.0022, 0.0034, 0.001), paint, 0, 0.048, -0.127);
    for (const s of [-1, 1]) {
      put(this.slide, cube(0.0075, 0.009, 0.01), dark, s * 0.0072, 0.0455, 0.056);
      put(this.slide, cube(0.0024, 0.0034, 0.001), paint, s * 0.0072, 0.047, 0.0615);
    }
    put(this.slide, cube(0.0309, 0.0035, 0.05), paint, 0, 0.0085, -0.08);

    put(this.group, side([[-0.064, -0.02], [-0.02, -0.024], [0.118, -0.02], [0.124, 0.003], [-0.066, 0.003]], 0.027, 0.003), polymer);
    put(
      this.group,
      side(
        [[-0.012, -0.018], [0.052, -0.018], [0.05, -0.044], [0.034, -0.056], [0.002, -0.056], [-0.014, -0.046]],
        0.011,
        0.002,
        [[-0.006, -0.022], [0.044, -0.022], [0.043, -0.042], [0.031, -0.05], [0.004, -0.05], [-0.008, -0.043]],
      ),
      polymer,
    );
    put(this.group, cube(0.006, 0.022, 0.005), dark, 0, -0.034, -0.016, -0.25);
    put(this.group, side([[-0.066, -0.012], [-0.012, -0.018], [-0.03, -0.126], [-0.084, -0.12], [-0.078, -0.07], [-0.07, -0.03]], 0.029, 0.005), grip);
    put(this.group, side([[-0.026, -0.124], [-0.024, -0.136], [-0.088, -0.13], [-0.086, -0.118]], 0.031, 0.003), polymer);
  }

  private buildHands(): void {
    const glove = new THREE.MeshStandardMaterial({ color: 0x343c44, roughness: 0.92 });
    const guard = new THREE.MeshStandardMaterial({ color: 0x58656f, roughness: 0.6 });
    const sleeve = new THREE.MeshStandardMaterial({ color: 0x3b5874, roughness: 0.95 });
    const cuff = new THREE.MeshStandardMaterial({ color: 0x20303f, roughness: 0.9 });
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, p: [number, number, number], r: [number, number, number] = [0, 0, 0]) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(...p);
      m.rotation.set(...r);
      this.group.add(m);
    };
    /** A straight piece from one point to another: finger bones and forearms. */
    const bone = (mat: THREE.Material, a: [number, number, number], b: [number, number, number], r1: number, r2 = r1) => {
      const from = new THREE.Vector3(...a);
      const to = new THREE.Vector3(...b);
      const length = from.distanceTo(to);
      const dir = to.clone().sub(from).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(r2, r1, length, 16), mat);
      tube.position.copy(from).add(to).multiplyScalar(0.5);
      tube.quaternion.copy(q);
      this.group.add(tube);
      for (const [p, r] of [[from, r1], [to, r2]] as const) {
        const end = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), mat);
        end.position.copy(p);
        this.group.add(end);
      }
    };

    // Right hand: the palm behind the grip, the thumb over the top, the index along the frame.
    add(new RoundedBoxGeometry(0.042, 0.078, 0.05, 4, 0.018), glove, [0.012, -0.06, 0.066], [0.24, 0, 0.05]);
    bone(glove, [0.016, -0.022, 0.066], [-0.012, -0.012, 0.03], 0.0125, 0.011);
    bone(glove, [0.022, -0.026, 0.045], [0.02, -0.02, -0.03], 0.0115, 0.0095);
    for (let i = 0; i < 3; i++) bone(glove, [0.022, -0.05 - i * 0.021, 0.034 + i * 0.006], [0.006, -0.05 - i * 0.021, 0.004 + i * 0.006], 0.0115);
    bone(glove, [0.02, -0.088, 0.09], [0.036, -0.125, 0.14], 0.029, 0.031);
    bone(cuff, [0.036, -0.125, 0.14], [0.044, -0.143, 0.165], 0.037);
    bone(sleeve, [0.047, -0.15, 0.175], [0.13, -0.33, 0.42], 0.041, 0.058);

    // Left hand wraps the right one: four fingers across the front of the grip, the thumb forward.
    add(new RoundedBoxGeometry(0.034, 0.082, 0.07, 4, 0.016), glove, [-0.03, -0.066, 0.036], [0.26, 0.12, -0.1]);
    add(new RoundedBoxGeometry(0.012, 0.062, 0.03, 3, 0.005), guard, [-0.047, -0.062, 0.02], [0.26, 0.12, -0.1]);
    for (let i = 0; i < 4; i++) {
      const y = -0.043 - i * 0.0205;
      const z = -0.002 + i * 0.0058;
      bone(glove, [-0.036, y, z + 0.012], [-0.018, y, z - 0.012], 0.0108);
      bone(glove, [-0.018, y, z - 0.012], [0.013, y + 0.002, z - 0.01], 0.0108, 0.0098);
    }
    bone(glove, [-0.03, -0.03, 0.045], [-0.0225, -0.008, 0.012], 0.0135, 0.0115);
    bone(glove, [-0.0225, -0.008, 0.012], [-0.021, -0.004, -0.034], 0.0115, 0.0095);
    bone(glove, [-0.034, -0.094, 0.062], [-0.06, -0.14, 0.115], 0.029, 0.031);
    bone(cuff, [-0.06, -0.14, 0.115], [-0.075, -0.16, 0.14], 0.037);
    bone(sleeve, [-0.08, -0.166, 0.148], [-0.23, -0.35, 0.36], 0.041, 0.058);
  }
}
