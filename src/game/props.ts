import * as THREE from 'three';
import { repeating, sheet, texture } from './canvas';
import { block } from './materials';

/** Scenery around the range. World decides which of it stops a bullet; none of it hides a peek. */

/** The bench the player stands at. Its far edge sits well below the feet of the nearest enemy. */
export const BENCH = { width: 3.2, depth: 1.3, top: 0.96, z: -1.2 } as const;

const metal = (color: number, roughness = 0.5, metalness = 0.6) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** Kerb and handrail around the roof: an edge for the place, and something person-sized. */
export function railing(w: number, near: number, far: number, wall: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const rail = metal(0x46545f);
  const depth = near - far;
  const mid = (near + far) / 2;
  const posts: [number, number][] = [];
  const pipe = (length: number) => new THREE.CylinderGeometry(0.028, 0.028, length, 8);
  for (const side of [-1, 1]) {
    const x = side * (w / 2 - 0.2);
    group.add(mesh(block(0.4, 0.3, depth), wall, x, 0.15, mid));
    for (const y of [0.74, 1.18]) group.add(mesh(pipe(depth).rotateX(Math.PI / 2), rail, x, y, mid));
    for (let z = near - 1; z > far; z -= 2.4) posts.push([x, z]);
  }
  group.add(mesh(block(w, 0.3, 0.4), wall, 0, 0.15, far + 0.2));
  for (const y of [0.74, 1.18]) group.add(mesh(pipe(w).rotateZ(Math.PI / 2), rail, 0, y, far + 0.2));
  for (let x = -w / 2 + 2.4; x < w / 2; x += 2.4) posts.push([x, far + 0.2]);
  const post = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.034, 0.034, 1.18, 8), rail, posts.length);
  const m = new THREE.Matrix4();
  posts.forEach(([x, z], i) => post.setMatrixAt(i, m.makeTranslation(x, 0.59, z)));
  post.castShadow = true;
  group.add(post);
  return group;
}

/** The shooting bench and what the last person left on it. Returns the solid part separately. */
export function bench(wood: THREE.Material): { group: THREE.Group; solid: THREE.Mesh } {
  const group = new THREE.Group();
  const { width, depth, top, z } = BENCH;
  const frame = metal(0x2f3a43);
  const solid = mesh(block(width, 0.055, depth, 0.008, false), wood, 0, top - 0.0275, z);
  group.add(solid, mesh(block(width - 0.06, 0.07, 0.04, 0.006, false), frame, 0, top - 0.09, z - depth / 2 + 0.05));
  for (const x of [-1, 1]) group.add(mesh(block(0.07, top - 0.05, depth - 0.1, 0.01), frame, x * (width / 2 - 0.12), (top - 0.05) / 2, z));

  // Ear defenders.
  const shell = metal(0x31556f, 0.42, 0.1);
  const foam = metal(0x15181b, 0.95, 0);
  const ears = new THREE.Group();
  for (const s of [-1, 1]) {
    const cup = new THREE.CylinderGeometry(0.036, 0.043, 0.036, 24).rotateZ((s * Math.PI) / 2);
    const pad = new THREE.TorusGeometry(0.032, 0.011, 10, 24).rotateY(Math.PI / 2);
    ears.add(mesh(cup, shell, s * 0.078, 0, 0), mesh(pad, foam, s * 0.056, 0, 0));
  }
  ears.add(mesh(new THREE.TorusGeometry(0.085, 0.0075, 8, 32, Math.PI), foam, 0, 0.012, 0));
  ears.rotation.set(-1.32, 0, 0.5);
  ears.position.set(-0.8, top + 0.044, z - 0.3);
  group.add(ears);

  // Two spare magazines and an open box of rounds.
  const mag = (x: number, dz: number, turn: number) => {
    const g = new THREE.Group();
    g.add(mesh(block(0.03, 0.022, 0.12, 0.004, false), metal(0x262b30, 0.5, 0.4), 0, 0, 0), mesh(block(0.036, 0.026, 0.012, 0.003, false), metal(0x3e6f8f, 0.6, 0.1), 0, 0, 0.064));
    g.position.set(x, top + 0.012, z - 0.22 + dz);
    g.rotation.y = turn;
    group.add(g);
  };
  mag(-0.5, 0.05, 0.35);
  mag(-0.43, 0.07, 0.2);
  const box = new THREE.Group();
  const card = metal(0x6d7a80, 0.9, 0);
  box.add(mesh(block(0.15, 0.03, 0.1, 0.003, false), card, 0, 0.015, 0));
  const round = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.01, 12), brass(), 50);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 50; i++) round.setMatrixAt(i, m.makeTranslation(-0.066 + (i % 10) * 0.0147, i % 13 === 5 ? -1 : 0.033, -0.036 + Math.floor(i / 10) * 0.018));
  box.add(round);
  box.position.set(-1.2, top, z - 0.26);
  box.rotation.y = 0.24;
  group.add(box);
  return { group, solid };
}

export const brass = () => new THREE.MeshStandardMaterial({ color: 0xb8924e, roughness: 0.3, metalness: 0.9 });

/** Plant on the roof, all of it further to the side than any peek. */
export function plant(paint: THREE.Material): { group: THREE.Group; solids: THREE.Mesh[] } {
  const group = new THREE.Group();
  const solids: THREE.Mesh[] = [];
  const dark = metal(0x1d2328, 0.7, 0.3);
  const pale = metal(0x9aa3a6, 0.55, 0.35);
  const cooler = (x: number, z: number, w: number, d: number) => {
    const h = 1.5;
    const body = mesh(block(w, h, d, 0.03), paint, x, h / 2 + 0.16, z);
    solids.push(body);
    group.add(body, mesh(block(w - 0.2, 0.16, d - 0.2, 0.01), dark, x, 0.08, z));
    for (let k = 0; k < Math.round(d / 1.3); k++) {
      const cz = z - d / 2 + 0.75 + k * 1.3;
      group.add(mesh(new THREE.CylinderGeometry(0.5, 0.54, 0.16, 28, 1, true), pale, x, h + 0.24, cz));
      group.add(mesh(new THREE.CircleGeometry(0.5, 28).rotateX(-Math.PI / 2), dark, x, h + 0.19, cz));
    }
  };
  cooler(-11.9, -11.5, 1.7, 2.8);
  cooler(12.1, -9.2, 1.6, 4.1);
  const vent = (x: number, z: number, h: number, r: number) => {
    const body = mesh(new THREE.CylinderGeometry(r, r, h, 16), pale, x, h / 2, z);
    solids.push(body);
    group.add(body, mesh(new THREE.CylinderGeometry(r * 0.3, r * 1.7, r * 1.1, 16), pale, x, h + r * 0.6, z));
  };
  vent(-12.6, -7.4, 1.3, 0.16);
  vent(-12.1, -6.7, 0.9, 0.12);
  vent(12.7, -14.2, 1.1, 0.14);
  return { group, solids };
}

/** Letter outlines on a 6 x 10 grid with cut corners, drawn as [outer, ...holes]. */
const LETTERS: Record<string, [number, number][][]> = {
  H: [[[0, 0], [1.9, 0], [1.9, 4], [4.1, 4], [4.1, 0], [6, 0], [6, 10], [4.1, 10], [4.1, 5.8], [1.9, 5.8], [1.9, 10], [0, 10]]],
  O: [[[1.2, 0], [4.8, 0], [6, 1.2], [6, 8.8], [4.8, 10], [1.2, 10], [0, 8.8], [0, 1.2]], [[1.9, 1.9], [1.9, 8.1], [4.1, 8.1], [4.1, 1.9]]],
  L: [[[0, 0], [5.4, 0], [5.4, 1.8], [1.9, 1.8], [1.9, 10], [0, 10]]],
  D: [[[0, 0], [4.8, 0], [6, 1.2], [6, 8.8], [4.8, 10], [0, 10]], [[1.9, 1.8], [1.9, 8.2], [4.1, 8.2], [4.1, 1.8]]],
  T: [[[2.05, 0], [3.95, 0], [3.95, 8.2], [6, 8.2], [6, 10], [0, 10], [0, 8.2], [2.05, 8.2]]],
  E: [[[0, 0], [5.6, 0], [5.6, 1.8], [1.9, 1.8], [1.9, 4.2], [5, 4.2], [5, 5.9], [1.9, 5.9], [1.9, 8.2], [5.6, 8.2], [5.6, 10], [0, 10]]],
  A: [[[0, 0], [1.9, 0], [1.9, 2.6], [4.1, 2.6], [4.1, 0], [6, 0], [6, 8.2], [4.4, 10], [1.6, 10], [0, 8.2]], [[1.9, 4.4], [1.9, 7.6], [2.5, 8.2], [3.5, 8.2], [4.1, 7.6], [4.1, 4.4]]],
  N: [[[0, 0], [1.8, 0], [1.8, 5.6], [4.2, 0], [6, 0], [6, 10], [4.2, 10], [4.2, 4.6], [1.8, 10], [0, 10]]],
  G: [[[1.2, 0], [6, 0], [6, 5.4], [3.1, 5.4], [3.1, 3.8], [4.1, 3.8], [4.1, 1.8], [1.9, 1.8], [1.9, 8.2], [6, 8.2], [6, 10], [1.2, 10], [0, 8.8], [0, 1.2]]],
};

export const SIGN = { width: 43, height: 4.9, y: 10.6, z: -57 } as const;

/** The name of the place, in letters as tall as a floor, on a scaffold behind the far railing. */
export function sign(text: string): { group: THREE.Group; letters: THREE.Mesh[] } {
  const group = new THREE.Group();
  const face = new THREE.MeshStandardMaterial({ color: 0x1b2733, roughness: 0.5, metalness: 0.3 });
  const iron = metal(0x2a333b, 0.7, 0.4);
  const advance = [...text].map((c) => (c === ' ' ? 3.6 : 7.3));
  const total = advance.reduce((a, b) => a + b, 0) - 1.3;
  const unit = SIGN.width / total;
  const tall = SIGN.height / 10;
  const letters: THREE.Mesh[] = [];
  let x = -SIGN.width / 2;
  [...text].forEach((c, i) => {
    const outline = LETTERS[c];
    if (outline) {
      const [outer, ...holes] = outline.map((ring) => ring.map(([px, py]) => new THREE.Vector2(px * unit, py * tall)));
      const shape = new THREE.Shape(outer);
      shape.holes = holes.map((h) => new THREE.Path(h));
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.45, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 1 });
      const letter = mesh(geo, face, x, SIGN.y, SIGN.z);
      letters.push(letter);
      group.add(letter);
      for (const leg of [0.95, 5.05]) group.add(mesh(new THREE.BoxGeometry(0.1, SIGN.y + 6, 0.1), iron, x + leg * unit, (SIGN.y - 6) / 2, SIGN.z + 0.1));
    }
    x += advance[i] * unit;
  });
  const beam = new THREE.BoxGeometry(SIGN.width + 1, 0.12, 0.12);
  for (const y of [SIGN.y - 0.12, SIGN.y - 3, SIGN.y - 6]) group.add(mesh(beam, iron, 0, y, SIGN.z + 0.1));
  return { group, letters };
}

/** Other towers breaking through the cloud. Their feet dissolve into it. */
export function skyline(): THREE.Group {
  const group = new THREE.Group();
  const [canvas, g] = sheet(256, 512);
  g.fillStyle = '#48535f';
  g.fillRect(0, 0, 256, 512);
  for (let y = 4; y < 512; y += 12) {
    const dark = Math.random() < 0.08;
    for (let x = 3; x < 256; x += 10) {
      const lit = !dark && Math.random() < 0.028;
      g.fillStyle = lit ? '#ffd9a0' : `hsl(210,18%,${18 + Math.random() * 12}%)`;
      g.fillRect(x, y, 7, 8);
    }
  }
  const map = repeating(texture(canvas));
  const glass = new THREE.MeshStandardMaterial({ map, roughness: 0.32, metalness: 0.35 });
  sinkIntoCloud(glass);
  const clusters = [[-96, -175, 9], [-58, -150, 5], [58, -160, 6], [98, -150, 9], [138, -190, 6], [-150, -170, 6]];
  const at = new THREE.Vector3();
  const size = new THREE.Vector3();
  const parts: THREE.Matrix4[] = [];
  const add = (x: number, y: number, z: number, w: number, h: number, d: number) =>
    parts.push(new THREE.Matrix4().compose(at.set(x, y, z), new THREE.Quaternion(), size.set(w, h, d)));
  for (const [cx, cz, n] of clusters) {
    for (let i = 0; i < n; i++) {
      const spread = 0.3 + i / n;
      const top = i === 0 ? 34 + Math.random() * 10 : 4 + Math.random() * 24;
      const w = 7 + Math.random() * 7;
      const d = w * (0.7 + Math.random() * 0.6);
      const x = cx + (Math.random() - 0.5) * 44 * spread;
      const z = cz + (Math.random() - 0.5) * 26;
      add(x, top - 45, z, w, 90, d);
      // A narrower upper part, plant on the roof and a mast: tall buildings step back as they rise.
      if (Math.random() < 0.65) add(x, top + 3, z, w * 0.68, 8, d * 0.68);
      add(x + w * 0.1, top + 1, z, w * 0.3, 4 + Math.random() * 6, d * 0.3);
      if (i === 0) add(x, top + 14, z, 0.35, 20, 0.35);
    }
  }
  const towers = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), glass, parts.length);
  parts.forEach((matrix, i) => towers.setMatrixAt(i, matrix));
  towers.frustumCulled = false;
  group.add(towers, crane());
  return group;
}

/** A tower crane with a lattice jib, standing on something unfinished below the cloud. */
function crane(): THREE.Group {
  const group = new THREE.Group();
  const iron = metal(0x4d4643, 0.8, 0.2);
  sinkIntoCloud(iron);
  const bars: THREE.Matrix4[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const bar = (x1: number, y1: number, x2: number, y2: number, r: number) => {
    const a = new THREE.Vector3(x1, y1, 0);
    const b = new THREE.Vector3(x2, y2, 0);
    const dir = b.clone().sub(a);
    const length = dir.length();
    bars.push(new THREE.Matrix4().compose(a.add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(up, dir.divideScalar(length)), new THREE.Vector3(r, length, r)));
  };
  for (const s of [-1, 1]) bar(s, -40, s, 24, 0.28);
  for (let y = -10; y < 24; y += 2.4) bar(-1, y, 1, y + 2.4, 0.16);
  bar(-15, 24, 42, 24, 0.32);
  bar(-15, 25.8, 36, 25.8, 0.24);
  bar(36, 25.8, 42, 24, 0.24);
  for (let x = -15; x < 36; x += 3) {
    bar(x, 24, x + 1.5, 25.8, 0.13);
    bar(x + 1.5, 25.8, x + 3, 24, 0.13);
  }
  bar(0, 25.8, 0, 32, 0.3);
  bar(0, 32, 27, 25.8, 0.1);
  bar(0, 32, -13, 25.8, 0.1);
  bar(30, 24, 30, 11, 0.09);
  const lattice = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 6), iron, bars.length);
  bars.forEach((m, i) => lattice.setMatrixAt(i, m));
  lattice.frustumCulled = false;
  const weight = mesh(new THREE.BoxGeometry(4, 3.4, 1.6), iron, -13, 22.4, 0);
  const cab = mesh(new THREE.BoxGeometry(2, 2.2, 1.8), iron, 2.2, 22.6, 0);
  for (const m of [weight, cab]) m.castShadow = false;
  group.add(lattice, weight, cab);
  group.position.set(-62, 0, -128);
  group.rotation.y = 0.5;
  return group;
}

/** Fades a material into the cloud below the roof line, whatever its distance. */
function sinkIntoCloud(material: THREE.MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vHigh;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        #ifdef USE_INSTANCING
          vHigh = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).y;
        #else
          vHigh = (modelMatrix * vec4(transformed, 1.0)).y;
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vHigh;')
      .replace('#include <fog_fragment>', '#include <fog_fragment>\ngl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 1.0 - smoothstep(-13.0, 9.0, vHigh));');
  };
}
