import * as THREE from 'three';
import { HEAD_HEIGHT, botMaterials, buildPart, type BotPart } from './bot';

interface Part {
  group: THREE.Group;
  /** Height of its centre while the bot stands. */
  rest: number;
  /** How far from the ground its centre ends up. */
  lie: number;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
}

const GRAVITY = 16;
const FLASH_SECONDS = 0.05;

/**
 * What's left of a bot. Separate from Target, so a target is free for the next peek exactly when it
 * always was, while its wreck stays on the roof until the pool needs it again.
 */
class Wreck {
  readonly group = new THREE.Group();
  private readonly parts: Record<BotPart, Part>;
  private readonly mats: THREE.MeshStandardMaterial[];
  private age = Infinity;

  constructor() {
    const live = botMaterials();
    live.plate.emissive.set(0xffffff);
    live.joint.emissive.set(0xffffff);
    this.mats = [live.plate, live.joint];
    // Burnt grey, so a wreck beside a barrier is never mistaken for the blue bot stepping out of it.
    live.plate.color.set(0x4d545b);
    live.joint.color.set(0x24292e);
    live.plate.roughness = 0.75;
    // Nothing on a wreck glows: a lit visor always means a live bot.
    const off = new THREE.MeshStandardMaterial({ color: 0x17191d, roughness: 0.3 });
    const paint = new THREE.MeshStandardMaterial({ color: 0x6a4a34, roughness: 0.8 });
    const part = (name: BotPart, rest: number, lie: number): Part => {
      const group = new THREE.Group();
      buildPart(group, name, { ...live, visor: off, accent: paint }, rest);
      this.group.add(group);
      return { group, rest, lie, vel: new THREE.Vector3(), spin: new THREE.Vector3() };
    };
    this.parts = { head: part('head', HEAD_HEIGHT, 0.17), body: part('body', 1.05, 0.2), legs: part('legs', 0.3, 0.1) };
    this.update(0);
    this.group.visible = false;
  }

  /** `side` is where on the body the shot landed, -1 (its left on screen) to 1. */
  break(from: THREE.Object3D, headshot: boolean, side: number): void {
    this.age = 0;
    this.group.visible = true;
    this.group.position.copy(from.position);
    this.group.quaternion.copy(from.quaternion);
    // Local space: the player is towards +z, so the shot pushes towards -z.
    const { head, body, legs } = this.parts;
    for (const p of [head, body, legs]) {
      p.group.position.set(0, p.rest, 0);
      p.group.rotation.set(0, 0, 0);
    }
    const r = () => Math.random() - 0.5;
    if (headshot) {
      head.vel.set(side * 1.6 + r(), 3.4 + Math.random(), -5.5);
      head.spin.set(-17, r() * 8, -side * 9);
      body.vel.set(r() * 0.4, -0.2, -0.7);
      body.spin.set(-2.4, 0, r() * 1.6);
      legs.vel.set(0, 0, 0.35);
      legs.spin.set(-1.9, 0, r());
    } else {
      body.vel.set(side * 1.3, 1.5, -4);
      body.spin.set(-5.2, -side * 6, -side * 3.2); // the shoulder that was hit goes back
      head.vel.set(side * 0.7, 1.9, -2.5);
      head.spin.set(5, r() * 5, -side * 4);
      legs.vel.set(side * 0.4, 0.5, -1.5);
      legs.spin.set(-4.2, -side * 2, 0);
    }
  }

  update(dt: number): void {
    if (this.age > 2.5 && this.age !== Infinity) return; // lying still
    this.age += dt;
    for (const m of this.mats) m.emissiveIntensity = this.age <= FLASH_SECONDS ? 1.6 : 0;
    // A bot that peeks over a low barrier stands below the roof line; its wreck still lands on the roof.
    const ground = -this.group.position.y;
    for (const p of Object.values(this.parts)) {
      p.vel.y -= GRAVITY * dt;
      p.group.position.addScaledVector(p.vel, dt);
      p.group.rotation.x += p.spin.x * dt;
      p.group.rotation.y += p.spin.y * dt;
      p.group.rotation.z += p.spin.z * dt;
      if (p.group.position.y < ground + p.lie) {
        p.group.position.y = ground + p.lie;
        if (p.vel.y < 0) p.vel.y *= -0.28;
        if (Math.abs(p.vel.y) < 0.5) p.vel.y = 0;
        const grip = Math.exp(-dt * 9);
        p.vel.x *= grip;
        p.vel.z *= grip;
        p.spin.multiplyScalar(Math.exp(-dt * 12));
        // On the ground a part topples until it lies flat, whichever way it was already leaning.
        const settle = 1 - Math.exp(-dt * 9);
        const r = p.group.rotation;
        r.x += (Math.round(r.x / Math.PI - 0.5) * Math.PI + Math.PI / 2 - r.x) * settle;
        r.y += (Math.round(r.y / Math.PI) * Math.PI - r.y) * settle;
      }
    }
  }

  clear(): void {
    this.age = Infinity;
    this.group.visible = false;
  }
}

export class Wrecks {
  private readonly pool: Wreck[] = [];
  private next = 0;

  constructor(scene: THREE.Scene, size = 7) {
    for (let i = 0; i < size; i++) {
      const w = new Wreck();
      this.pool.push(w);
      scene.add(w.group);
    }
  }

  break(from: THREE.Object3D, headshot: boolean, side: number): void {
    this.pool[this.next].break(from, headshot, side);
    this.next = (this.next + 1) % this.pool.length;
  }

  update(dt: number): void {
    for (const w of this.pool) w.update(dt);
  }

  clear(): void {
    for (const w of this.pool) w.clear();
  }
}
