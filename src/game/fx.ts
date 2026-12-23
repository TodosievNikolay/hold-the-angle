import * as THREE from 'three';
import { texture } from './canvas';
import type { Surface } from './materials';
import { BENCH, brass } from './props';

const MAX_CHIPS = 150;
const MAX_MARKS = 220;
const MAX_CASES = 90;
const CASE = { length: 0.024, radius: 0.0058 };
const GRAVITY = 13;
const FRAME = 1 / 60;

interface Chip {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  axis: THREE.Vector3;
  angle: number;
  spin: number;
  size: number;
  /** Sparks are drawn as streaks along their path, chips as tumbling lumps. */
  spark: boolean;
  life: number;
  maxLife: number;
  color: THREE.Color;
}

interface Case {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  turn: THREE.Euler;
  spin: THREE.Vector3;
  /** Still moving. A case that has settled is left alone until the round is reset. */
  loose: boolean;
}

interface Puff {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  size: number;
  life: number;
  maxLife: number;
}

interface Flash {
  sprite: THREE.Sprite;
  size: number;
  life: number;
  maxLife: number;
}

interface Tracer {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  life: number;
}

/** What flies off each surface. No warm colours: orange and red belong to the enemy's visor. */
const DEBRIS = {
  concrete: { chips: 13, sparks: 0, colors: [0xcfc8ba, 0xa39c90, 0x7f796f], dust: 0xcdc3b3, dustSize: 1.15 },
  floor: { chips: 9, sparks: 0, colors: [0xa8a298, 0x7d7870, 0x5f5b55], dust: 0xb3a99b, dustSize: 0.9 },
  wood: { chips: 10, sparks: 0, colors: [0xb79a78, 0x8a715a, 0xd2bda0], dust: 0xb8a890, dustSize: 0.4 },
  steel: { chips: 2, sparks: 15, colors: [0x6d7f88, 0x4b575e], dust: 0x9aa3a6, dustSize: 0.45 },
} as const;

/** Everything a bullet leaves behind. Pooled, so nothing is allocated during play. */
export class Fx {
  private readonly chips: Chip[] = [];
  private readonly chipMesh: THREE.InstancedMesh;
  private readonly puffs: Puff[] = [];
  private readonly flashes: Flash[] = [];
  private readonly tracers: Tracer[] = [];
  private readonly marks: THREE.InstancedMesh;
  private markCount = 0;
  private readonly cases: Case[] = [];
  private readonly caseMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(CASE.radius, CASE.radius, CASE.length, 12), brass(), MAX_CASES);
  private caseCount = 0;
  private readonly flashLight = new THREE.PointLight(0xcfeaff, 0, 5, 2);

  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private static readonly Z = new THREE.Vector3(0, 0, 1);

  constructor(scene: THREE.Scene) {
    this.chipMesh = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(1), new THREE.MeshStandardMaterial({ roughness: 0.9, emissive: 0xffffff, emissiveIntensity: 0.06 }), MAX_CHIPS);
    this.chipMesh.frustumCulled = false;
    this.chipMesh.castShadow = true;
    for (let i = 0; i < MAX_CHIPS; i++) {
      this.chips.push({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), axis: new THREE.Vector3(1, 0, 0), angle: 0, spin: 0, size: 0, spark: false, life: 0, maxLife: 1, color: new THREE.Color() });
      this.chipMesh.setColorAt(i, new THREE.Color(0xffffff));
      this.chipMesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
    }
    this.marks = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshStandardMaterial({ map: markTexture(), transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 }),
      MAX_MARKS,
    );
    this.marks.frustumCulled = false;
    this.marks.receiveShadow = true;
    for (let i = 0; i < MAX_CASES; i++) this.cases.push({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), turn: new THREE.Euler(), spin: new THREE.Vector3(), loose: false });
    this.caseMesh.count = 0;
    this.caseMesh.frustumCulled = false;
    this.caseMesh.castShadow = true;
    scene.add(this.chipMesh, this.marks, this.caseMesh, this.flashLight);

    const dust = puffTexture();
    for (let i = 0; i < 18; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: dust, transparent: true, depthWrite: false }));
      sprite.visible = false;
      scene.add(sprite);
      this.puffs.push({ sprite, vel: new THREE.Vector3(), size: 1, life: 0, maxLife: 1 });
    }
    const star = starTexture();
    for (let i = 0; i < 8; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: star, transparent: true, depthWrite: false, toneMapped: false, fog: false }));
      sprite.visible = false;
      scene.add(sprite);
      this.flashes.push({ sprite, size: 1, life: 0, maxLife: 1 });
    }
    // One end thicker than the other, so a tracer has a direction even as a still.
    const line = new THREE.CylinderGeometry(0.022, 0.004, 1, 5, 1, true).rotateX(Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const mesh = new THREE.Mesh(line, new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false, fog: false, depthWrite: false }));
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.tracers.push({ mesh, life: 0 });
    }
  }

  /** The player's own shot: muzzle flash, a little light on the roof, and the path of the bullet. */
  shot(muzzle: THREE.Vector3, end: THREE.Vector3): void {
    this.flash(muzzle, 0.17, 0xe9f6ff, 3);
    // Every shot does this, hit or miss, so it only touches the ground nearest the player.
    this.flashLight.position.copy(muzzle).y -= 0.35;
    this.flashLight.intensity = 1.6;
    this.tracer(muzzle, end, 0xe4f5ff);
  }

  /** A bullet in the wall. The mark stays until the round is reset. */
  impact(point: THREE.Vector3, normal: THREE.Vector3, surface: Surface): void {
    const kind = DEBRIS[surface];
    this.flash(this.v.copy(point).addScaledVector(normal, 0.05).clone(), surface === 'steel' ? 0.5 : 0.34, 0xfff6e2, 2);
    for (let i = 0; i < kind.chips; i++) this.chip(point, normal, kind.colors[i % kind.colors.length], i < 3 ? 0.085 : 0.035, false, 3.6);
    for (let i = 0; i < kind.sparks; i++) this.chip(point, normal, 0xfff4d8, 0.024, true, 8);
    this.puff(point, normal, kind.dust, kind.dustSize);
    if (kind.chips > 4) this.puff(point, normal, kind.dust, kind.dustSize * 0.6);
    this.mark(point, normal, surface === 'steel' ? 0.13 : 0.26);
  }

  /**
   * A bullet in a bot: sparks off the front, plating thrown on along the shot. Both fan out sideways,
   * because anything flying straight along the view hardly moves on screen.
   */
  strike(point: THREE.Vector3, along: THREE.Vector3, head: boolean): void {
    const back = along.clone().negate();
    this.flash(point, head ? 2.3 : 1.2, 0xf4fbff, head ? 3 : 2);
    for (let i = 0; i < (head ? 22 : 11); i++) this.chip(point, back, 0xf2faff, head ? 0.034 : 0.026, true, head ? 9 : 6.5, 4);
    for (let i = 0; i < (head ? 9 : 5); i++) this.chip(point, along, i % 2 ? 0x1c3664 : 0x9fb2c2, i < 2 ? 0.1 : 0.05, false, 4.5, 3);
    this.puff(point, back, 0x8d99a6, head ? 0.9 : 0.55);
  }

  /** The enemy's shot: a flash at its chest and a round passing close to the player's head. */
  incoming(from: THREE.Vector3, eye: THREE.Vector3): void {
    this.flash(from, 0.8, 0xff5a3c, 3);
    this.tracer(from, eye.clone().add(new THREE.Vector3(from.x > eye.x ? 0.35 : -0.35, 0.1, -0.6)), 0xff6a45);
  }

  /** Throws a spent case from the slide. It lands on the bench and stays there for the round. */
  eject(from: THREE.Vector3): void {
    const c = this.cases[this.caseCount % MAX_CASES];
    c.pos.copy(from);
    c.vel.set(0.75 + Math.random() * 0.7, 1.5 + Math.random() * 0.6, 0.1 - Math.random() * 0.75);
    c.turn.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    c.spin.set(Math.random() * 30 - 15, Math.random() * 30 - 15, 20 + Math.random() * 20);
    c.loose = true;
    this.caseCount++;
    this.caseMesh.count = Math.min(this.caseCount, MAX_CASES);
  }

  clear(): void {
    this.caseCount = 0;
    this.caseMesh.count = 0;
    for (const c of this.cases) c.loose = false;
    this.markCount = 0;
    this.marks.count = 0;
    for (const c of this.chips) c.life = 0;
  }

  update(dt: number): void {
    // Effects start on the frame after the shot; that frame must show them at full size.
    this.flashLight.intensity *= Math.exp(-dt * 30);
    this.chips.forEach((c, i) => this.updateChip(c, i, dt));
    this.chipMesh.instanceMatrix.needsUpdate = true;
    if (this.chipMesh.instanceColor) this.chipMesh.instanceColor.needsUpdate = true;
    this.updateCases(dt);
    for (const p of this.puffs) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.sprite.visible = p.life > 0;
      const k = 1 - Math.max(0, p.life) / p.maxLife;
      p.vel.multiplyScalar(Math.exp(-dt * 6));
      p.sprite.position.addScaledVector(p.vel, dt);
      p.sprite.scale.setScalar(p.size * (0.35 + 0.65 * Math.sqrt(k)));
      p.sprite.material.opacity = 0.75 * (1 - k) * (1 - k);
    }
    for (const f of this.flashes) {
      if (f.life <= 0) continue;
      const k = f.life / f.maxLife;
      f.sprite.visible = true;
      f.sprite.scale.setScalar(f.size * k);
      f.life -= dt;
      if (f.life <= -FRAME / 2) f.sprite.visible = false;
    }
    for (const f of this.flashes) if (f.life <= 0) f.sprite.visible = false;
    for (const t of this.tracers) {
      t.life -= dt;
      if (t.life <= 0) t.mesh.visible = false;
    }
  }

  private updateCases(dt: number): void {
    for (let i = 0; i < this.caseMesh.count; i++) {
      const c = this.cases[i];
      if (!c.loose) continue;
      c.vel.y -= 9.8 * dt;
      c.pos.addScaledVector(c.vel, dt);
      const onBench = Math.abs(c.pos.x) < BENCH.width / 2 && Math.abs(c.pos.z - BENCH.z) < BENCH.depth / 2;
      const ground = (onBench && c.pos.y > BENCH.top - 0.08 ? BENCH.top : 0) + CASE.radius;
      if (c.pos.y < ground && c.vel.y < 0) {
        c.pos.y = ground;
        c.vel.set(c.vel.x * 0.55, c.vel.y * -0.36, c.vel.z * 0.55);
        c.spin.multiplyScalar(0.45);
        // Lying on its side: a cylinder's axis is y, so tip it over and let it keep its heading.
        c.turn.set(0, c.turn.y, Math.PI / 2);
        c.spin.set(0, c.spin.y, 0);
        if (c.vel.y < 0.25) {
          c.vel.y = 0;
          if (Math.hypot(c.vel.x, c.vel.z) < 0.08) c.loose = false;
        }
      }
      c.turn.x += c.spin.x * dt;
      c.turn.y += c.spin.y * dt;
      c.turn.z += c.spin.z * dt;
      this.caseMesh.setMatrixAt(i, this.m.compose(c.pos, this.q.setFromEuler(c.turn), this.s.setScalar(1)));
    }
    this.caseMesh.instanceMatrix.needsUpdate = true;
  }

  private updateChip(c: Chip, i: number, dt: number): void {
    if (c.life <= 0) {
      this.chipMesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
      return;
    }
    c.life -= dt;
    c.vel.y -= GRAVITY * dt;
    c.vel.multiplyScalar(Math.exp(-dt * (c.spark ? 3.5 : 1.6)));
    c.pos.addScaledVector(c.vel, dt);
    if (c.pos.y < 0.02 && c.vel.y < 0) {
      c.pos.y = 0.02;
      c.vel.set(c.vel.x * 0.5, c.vel.y * -0.35, c.vel.z * 0.5);
      c.spin *= 0.4;
    }
    const k = Math.max(0, c.life / c.maxLife);
    if (c.spark) {
      const speed = c.vel.length();
      this.q.setFromUnitVectors(Fx.Z, this.v.copy(c.vel).divideScalar(speed || 1));
      this.s.set(c.size * k, c.size * k, Math.max(c.size, speed * 0.04) * k);
    } else {
      c.angle += c.spin * dt;
      this.q.setFromAxisAngle(c.axis, c.angle);
      this.s.setScalar(c.size * Math.min(1, k * 3));
    }
    this.chipMesh.setMatrixAt(i, this.m.compose(c.pos, this.q, this.s));
  }

  private chip(point: THREE.Vector3, dir: THREE.Vector3, color: number, size: number, spark: boolean, speed: number, spread = 1.5): void {
    const i = this.chips.findIndex((c) => c.life <= 0);
    if (i < 0) return;
    const c = this.chips[i];
    c.pos.copy(point).addScaledVector(dir, 0.04);
    c.vel
      .set(Math.random() - 0.5, Math.random() * 0.9 - 0.15, Math.random() - 0.5)
      .multiplyScalar(spread)
      .add(dir)
      .normalize()
      .multiplyScalar(speed * (0.35 + Math.random() * 0.9));
    c.axis.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    c.angle = Math.random() * 6;
    c.spin = 8 + Math.random() * 22;
    c.size = size * (0.7 + Math.random() * 0.8);
    c.spark = spark;
    c.life = c.maxLife = spark ? 0.16 + Math.random() * 0.22 : 0.45 + Math.random() * 0.6;
    this.chipMesh.setColorAt(i, c.color.setHex(color).multiplyScalar(spark ? 6 : 1));
  }

  private puff(point: THREE.Vector3, normal: THREE.Vector3, color: number, size: number): void {
    const p = this.puffs.find((x) => x.life <= 0) ?? this.puffs[0];
    p.sprite.position.copy(point).addScaledVector(normal, 0.12);
    p.sprite.material.color.setHex(color);
    p.sprite.material.rotation = Math.random() * 6;
    p.vel.copy(normal).multiplyScalar(1.6 + Math.random() * 1.6);
    p.vel.y += 0.5;
    p.size = size * (0.85 + Math.random() * 0.4);
    p.life = p.maxLife = 0.5 + Math.random() * 0.35;
  }

  private flash(point: THREE.Vector3, size: number, color: number, frames: number): void {
    const f = this.flashes.find((x) => x.life <= 0) ?? this.flashes[0];
    f.sprite.position.copy(point);
    f.sprite.material.color.setHex(color);
    f.sprite.material.rotation = Math.random() * 6;
    f.size = size;
    f.life = f.maxLife = frames * FRAME;
  }

  private tracer(from: THREE.Vector3, to: THREE.Vector3, color: number): void {
    const t = this.tracers.find((x) => x.life <= 0) ?? this.tracers[0];
    const length = from.distanceTo(to);
    t.mesh.position.lerpVectors(from, to, 0.5);
    t.mesh.quaternion.setFromUnitVectors(Fx.Z, this.v.subVectors(to, from).divideScalar(length || 1));
    t.mesh.scale.set(1, 1, length);
    t.mesh.material.color.setHex(color);
    t.mesh.visible = true;
    t.life = 2.6 * FRAME;
  }

  private mark(point: THREE.Vector3, normal: THREE.Vector3, size: number): void {
    this.q.setFromUnitVectors(Fx.Z, normal).multiply(new THREE.Quaternion().setFromAxisAngle(Fx.Z, Math.random() * 6));
    this.s.setScalar(size * (0.8 + Math.random() * 0.5));
    this.marks.setMatrixAt(this.markCount % MAX_MARKS, this.m.compose(this.v.copy(point).addScaledVector(normal, 0.006), this.q, this.s));
    this.markCount++;
    this.marks.count = Math.min(this.markCount, MAX_MARKS);
    this.marks.instanceMatrix.needsUpdate = true;
  }
}

function draw(size: number, paint: (g: CanvasRenderingContext2D, c: number) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  paint(canvas.getContext('2d')!, size / 2);
  return texture(canvas);
}

/** A crater: pale broken rim, dark hole. */
const markTexture = () =>
  draw(128, (g, c) => {
    const blob = (radius: number, rough: number, fill: string) => {
      g.fillStyle = fill;
      g.beginPath();
      for (let a = 0; a < 18; a++) {
        const r = radius * (1 - rough / 2 + Math.random() * rough);
        g.lineTo(c + Math.cos((a / 18) * Math.PI * 2) * r, c + Math.sin((a / 18) * Math.PI * 2) * r);
      }
      g.fill();
    };
    blob(56, 0.55, 'rgba(226,219,204,0.55)');
    blob(42, 0.5, 'rgba(238,232,220,0.9)');
    blob(24, 0.4, 'rgba(70,64,58,0.95)');
    blob(14, 0.3, 'rgba(18,16,15,1)');
  });

const puffTexture = () =>
  draw(128, (g, c) => {
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * 7;
      const r = Math.random() * 30;
      const x = c + Math.cos(a) * r;
      const y = c + Math.sin(a) * r;
      const grad = g.createRadialGradient(x, y, 0, x, y, 30);
      grad.addColorStop(0, 'rgba(255,255,255,0.24)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, c * 2, c * 2);
    }
  });

const starTexture = () =>
  draw(128, (g, c) => {
    g.translate(c, c);
    g.fillStyle = '#fff';
    g.beginPath();
    for (let i = 0; i < 14; i++) {
      const r = i % 2 ? 15 + Math.random() * 7 : 36 + Math.random() * 27;
      g.lineTo(Math.cos((i / 14) * Math.PI * 2) * r, Math.sin((i / 14) * Math.PI * 2) * r);
    }
    g.fill();
  });
