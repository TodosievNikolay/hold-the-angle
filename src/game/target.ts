import * as THREE from 'three';
import { HEAD_HEIGHT, VISOR_IDLE, VISOR_WARN, botMaterials, buildCarbine, buildPart } from './bot';
import type { Spot } from './world';
import { easeOut, visibleAfter } from './timing';

type Ease = (t: number) => number;
const easeIn: Ease = (t) => t * t * t;
const linear: Ease = (t) => t;

type Tag = 'peek' | 'wait' | 'out' | 'hold' | 'back';

interface Segment {
  to: THREE.Vector3;
  dur: number;
  ease: Ease;
  tag: Tag;
}

export interface PeekParams {
  /** Seconds to swing out of cover. */
  outDur: number;
  /** Seconds the enemy holds before it shoots the player. */
  holdDur: number;
  /** Do a quick fake peek (jiggle) before committing. */
  fake: boolean;
}

const WARN_SECONDS = 0.4;
const DIE_SECONDS = 0.38;

/** What counts as a hit. These shapes are never drawn; the model on screen stays inside them. */
const HIT = {
  leg: new THREE.CylinderGeometry(0.11, 0.09, 0.5, 10),
  torso: new THREE.CapsuleGeometry(0.28, 0.5, 6, 14),
  shoulders: new THREE.BoxGeometry(0.8, 0.16, 0.36),
  stripe: new THREE.BoxGeometry(0.34, 0.07, 0.04),
  head: new THREE.SphereGeometry(0.19, 22, 16),
  visor: new THREE.BoxGeometry(0.3, 0.085, 0.08),
};

const GUN_LOW = { y: 1.06, z: 0.3, tilt: 0.75 };
const GUN_UP = { y: 1.31, z: 0.34, tilt: 0 };

/** An original training bot that peeks from cover. Pooled and reused. */
export class Target {
  readonly group = new THREE.Group();
  readonly hitMeshes: THREE.Mesh[] = [];
  active = false;
  dying = false;
  /** This peek already shot the player: killing it afterwards no longer wins the duel. */
  fired = false;
  spot: Spot | null = null;
  onFire: ((target: Target) => void) | null = null;

  private readonly rig = new THREE.Group();
  private readonly visorMat: THREE.MeshStandardMaterial;
  private readonly gun: THREE.Group;
  private segments: Segment[] = [];
  private segIndex = 0;
  private segStart = 0;
  private readonly from = new THREE.Vector3();
  private exposedAt = Infinity;
  private dieTime = 0;

  constructor() {
    const mats = botMaterials();
    this.visorMat = mats.visor;
    for (const part of ['head', 'body', 'legs'] as const) buildPart(this.rig, part, mats);
    this.gun = buildCarbine(mats);
    this.rig.add(this.gun);

    const hittable = (geo: THREE.BufferGeometry, x: number, y: number, z: number, part: 'head' | 'body') => {
      const mesh = new THREE.Mesh(geo);
      mesh.position.set(x, y, z);
      mesh.visible = false;
      mesh.userData = { target: this, part };
      this.rig.add(mesh);
      this.hitMeshes.push(mesh);
    };
    hittable(HIT.leg, -0.13, 0.25, 0, 'body');
    hittable(HIT.leg, 0.13, 0.25, 0, 'body');
    hittable(HIT.torso, 0, 0.98, 0, 'body');
    hittable(HIT.shoulders, 0, 1.36, 0, 'body');
    hittable(HIT.stripe, 0, 1.08, 0.27, 'body');
    hittable(HIT.head, 0, HEAD_HEIGHT, 0, 'head');
    hittable(HIT.visor, 0, HEAD_HEIGHT + 0.02, 0.15, 'head');

    this.group.add(this.rig);
    this.group.visible = false;
  }

  spawn(spot: Spot, p: PeekParams, now: number): void {
    this.spot = spot;
    this.active = true;
    this.dying = false;
    this.fired = false;
    this.rig.visible = true;
    this.group.visible = true;
    this.group.position.copy(spot.hidden);
    this.group.lookAt(0, spot.hidden.y, 0);
    this.rig.rotation.set(0, 0, 0);
    this.rig.position.set(0, 0, 0);
    this.rig.scale.setScalar(1);

    const segs: Segment[] = [];
    if (p.fake) {
      segs.push({ to: spot.shoulder, dur: 0.09, ease: easeOut, tag: 'peek' });
      segs.push({ to: spot.shoulder, dur: 0.14, ease: linear, tag: 'peek' });
      segs.push({ to: spot.hidden, dur: 0.1, ease: easeIn, tag: 'wait' });
      segs.push({ to: spot.hidden, dur: 0.2 + Math.random() * 0.25, ease: linear, tag: 'wait' });
    }
    segs.push({ to: spot.exposed, dur: p.outDur, ease: easeOut, tag: 'out' });
    segs.push({ to: spot.exposed, dur: p.holdDur, ease: linear, tag: 'hold' });
    segs.push({ to: spot.hidden, dur: 0.24, ease: easeIn, tag: 'back' });

    this.segments = segs;
    this.segIndex = 0;
    this.segStart = now;
    this.from.copy(spot.hidden);
    this.exposedAt = Infinity;
    this.enterSegment();
    this.raiseGun(0);
    this.applyMaterials(false, now);
  }

  update(now: number, dt: number): void {
    if (!this.active) return;

    if (this.dying) {
      this.dieTime += dt;
      const k = Math.min(1, this.dieTime / DIE_SECONDS);
      if (k >= 1) this.reset();
      return;
    }

    while (this.segIndex < this.segments.length) {
      const seg = this.segments[this.segIndex];
      if (now < this.segStart + seg.dur) break;
      this.segStart += seg.dur;
      this.from.copy(seg.to);
      this.segIndex++;
      if (seg.tag === 'hold') {
        this.fired = true;
        this.onFire?.(this);
      }
      if (this.segIndex < this.segments.length) this.enterSegment();
    }
    if (this.segIndex >= this.segments.length) {
      this.reset();
      return;
    }

    const seg = this.segments[this.segIndex];
    const k = seg.ease(Math.min(1, (now - this.segStart) / seg.dur));
    this.group.position.lerpVectors(this.from, seg.to, k);
    const warn = seg.tag === 'hold' && this.segStart + seg.dur - now < WARN_SECONDS;
    // The gun comes up over the hold, so its barrel says the same thing the visor does.
    this.raiseGun(seg.tag === 'hold' ? easeOut(Math.min(1, Math.max(0, 1 - (this.segStart + seg.dur - now - WARN_SECONDS * 0.6) / 0.35))) : 0);
    this.applyMaterials(warn, now);
  }

  private raiseGun(k: number): void {
    this.gun.position.set(0, GUN_LOW.y + (GUN_UP.y - GUN_LOW.y) * k, GUN_LOW.z + (GUN_UP.z - GUN_LOW.z) * k);
    this.gun.rotation.x = GUN_LOW.tilt + (GUN_UP.tilt - GUN_LOW.tilt) * k;
  }

  kill(): void {
    if (!this.active || this.dying) return;
    this.dying = true;
    this.dieTime = 0;
    // What the player sees from here on is a Wreck; this stays busy for as long as it always did.
    this.rig.visible = false;
  }

  reset(): void {
    this.active = false;
    this.dying = false;
    this.spot = null;
    this.segments = [];
    this.group.visible = false;
  }

  /** Milliseconds since the first bit of this enemy came into view, or null if it hasn't yet. */
  visibleMs(now: number): number | null {
    return now >= this.exposedAt ? (now - this.exposedAt) * 1000 : null;
  }

  headPosition(out: THREE.Vector3): THREE.Vector3 {
    out.copy(this.group.position);
    out.y += HEAD_HEIGHT;
    return out;
  }

  private enterSegment(): void {
    const seg = this.segments[this.segIndex];
    const spot = this.spot;
    if (!spot) return;
    // A fake peek counts as its own exposure: the clock keeps running while the enemy ducks back
    // (it can still be hit then) and restarts when the real peek comes into view.
    const starts = seg.tag === 'out' || (seg.tag === 'peek' && this.segIndex === 0);
    if (!starts) return;
    const reach = seg.to.distanceTo(spot.hidden) / spot.exposed.distanceTo(spot.hidden);
    const after = visibleAfter(seg.dur, spot.visibleFrom, reach);
    this.exposedAt = after === null ? Infinity : this.segStart + after;
  }

  private applyMaterials(warn: boolean, now: number): void {
    if (warn) {
      this.visorMat.emissive.copy(VISOR_WARN);
      this.visorMat.emissiveIntensity = 1.2 + Math.sin(now * 40) * 0.5;
    } else {
      this.visorMat.emissive.copy(VISOR_IDLE);
      this.visorMat.emissiveIntensity = 1.2;
    }
  }
}
