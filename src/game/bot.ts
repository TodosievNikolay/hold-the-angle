import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * The training bot everyone shoots at. What it looks like lives here; what counts as a hit doesn't:
 * Target keeps plain shapes for that, and this model stays inside their outline.
 */

export const HEAD_HEIGHT = 1.66;

export type BotPart = 'head' | 'body' | 'legs';

export interface BotMaterials {
  plate: THREE.Material;
  joint: THREE.Material;
  accent: THREE.Material;
  visor: THREE.Material;
}

export const VISOR_IDLE = new THREE.Color(0xff8a1f);
export const VISOR_WARN = new THREE.Color(0xff1f3a);

export function botMaterials(): { plate: THREE.MeshStandardMaterial; joint: THREE.MeshStandardMaterial; accent: THREE.MeshStandardMaterial; visor: THREE.MeshStandardMaterial } {
  return {
    plate: new THREE.MeshStandardMaterial({ color: 0x24426b, roughness: 0.38, metalness: 0.35 }),
    joint: new THREE.MeshStandardMaterial({ color: 0x10161d, roughness: 0.75, metalness: 0.2 }),
    accent: new THREE.MeshStandardMaterial({ color: 0xff8a1f, emissive: 0xff7a1a, emissiveIntensity: 0.55, roughness: 0.6 }),
    // Not tone mapped: orange and red have to stay orange and red, however bright the lamp is.
    visor: new THREE.MeshStandardMaterial({ color: 0x120500, emissive: VISOR_IDLE.clone(), emissiveIntensity: 1.2, roughness: 0.2, toneMapped: false }),
  };
}

const box = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 2, r);
const rod = (r1: number, r2: number, h: number) => new THREE.CylinderGeometry(r1, r2, h, 14);

type Piece = [THREE.BufferGeometry, keyof BotMaterials, number, number, number, number?, number?, number?];

/** Heights are metres above the ground, +z faces the player. Geometry is shared by every bot. */
const PIECES: Record<BotPart, Piece[]> = {
  head: [
    [new THREE.SphereGeometry(0.185, 28, 20), 'plate', 0, HEAD_HEIGHT, 0],
    [box(0.33, 0.13, 0.2, 0.05), 'joint', 0, HEAD_HEIGHT + 0.015, 0.075],
    [box(0.27, 0.062, 0.05, 0.02), 'visor', 0, HEAD_HEIGHT + 0.02, 0.165],
    [box(0.18, 0.09, 0.12, 0.03), 'plate', 0, HEAD_HEIGHT - 0.1, 0.1],
    [rod(0.05, 0.05, 0.37), 'joint', 0, HEAD_HEIGHT, 0, 0, 0, Math.PI / 2],
    [box(0.035, 0.05, 0.22, 0.012), 'plate', 0, HEAD_HEIGHT + 0.165, -0.02],
  ],
  body: [
    [rod(0.075, 0.09, 0.14), 'joint', 0, 1.46, 0],
    [box(0.52, 0.4, 0.34, 0.08), 'plate', 0, 1.2, 0],
    [box(0.34, 0.2, 0.08, 0.035), 'joint', 0, 1.26, 0.155],
    [box(0.24, 0.05, 0.03, 0.012), 'accent', 0, 1.3, 0.195],
    [rod(0.17, 0.15, 0.28), 'joint', 0, 0.9, 0],
    [box(0.4, 0.2, 0.3, 0.06), 'plate', 0, 0.7, 0],
    [box(0.42, 0.055, 0.32, 0.02), 'joint', 0, 0.82, 0],
    [box(0.1, 0.09, 0.06, 0.02), 'joint', -0.14, 0.74, 0.15],
    [box(0.1, 0.09, 0.06, 0.02), 'joint', 0.14, 0.74, 0.15],
    [box(0.34, 0.36, 0.12, 0.04), 'joint', 0, 1.2, -0.2],
    // Shoulders and the arms that hold the gun in front of the chest.
    [box(0.19, 0.17, 0.27, 0.06), 'plate', -0.305, 1.36, 0],
    [box(0.19, 0.17, 0.27, 0.06), 'plate', 0.305, 1.36, 0],
    [rod(0.055, 0.05, 0.27), 'joint', -0.27, 1.19, 0.08, -0.5, 0, 0.12],
    [rod(0.055, 0.05, 0.27), 'joint', 0.27, 1.19, 0.08, -0.5, 0, -0.12],
    [rod(0.06, 0.045, 0.27), 'plate', -0.17, 1.09, 0.24, 0.55, 0, 0.95],
    [rod(0.06, 0.045, 0.27), 'plate', 0.17, 1.09, 0.24, 0.55, 0, -0.95],
  ],
  legs: [
    [rod(0.085, 0.075, 0.3), 'joint', -0.13, 0.47, 0],
    [rod(0.085, 0.075, 0.3), 'joint', 0.13, 0.47, 0],
    [box(0.17, 0.3, 0.2, 0.05), 'plate', -0.13, 0.25, 0.01],
    [box(0.17, 0.3, 0.2, 0.05), 'plate', 0.13, 0.25, 0.01],
    [box(0.13, 0.08, 0.06, 0.02), 'joint', -0.13, 0.38, 0.1],
    [box(0.13, 0.08, 0.06, 0.02), 'joint', 0.13, 0.38, 0.1],
    [box(0.18, 0.1, 0.27, 0.03), 'joint', -0.13, 0.05, 0.03],
    [box(0.18, 0.1, 0.27, 0.03), 'joint', 0.13, 0.05, 0.03],
  ],
};

/** Adds one part of the bot to `parent`, with `origin` as the height its own centre sits at. */
export function buildPart(parent: THREE.Object3D, part: BotPart, mats: BotMaterials, origin = 0): void {
  for (const [geo, mat, x, y, z, rx = 0, ry = 0, rz = 0] of PIECES[part]) {
    const m = new THREE.Mesh(geo, mats[mat]);
    m.position.set(x, y - origin, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
  }
}

/** The bot's carbine: held low while it peeks, brought up as it is about to fire. */
export function buildCarbine(mats: BotMaterials): THREE.Group {
  const gun = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0) => {
    const m = new THREE.Mesh(geo, mats.joint);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    m.castShadow = true;
    gun.add(m);
  };
  add(box(0.055, 0.09, 0.3, 0.015), 0, 0, 0);
  add(rod(0.016, 0.016, 0.24), 0, 0.012, 0.26, Math.PI / 2);
  add(box(0.04, 0.13, 0.055, 0.012), 0, -0.09, 0.05, -0.2);
  add(box(0.04, 0.04, 0.12, 0.012), 0, 0.065, 0);
  return gun;
}
