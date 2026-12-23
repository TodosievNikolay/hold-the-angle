import * as THREE from 'three';

/** Drawing helpers for the generated textures. Everything on screen is painted in code. */

export function sheet(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return [canvas, canvas.getContext('2d', { willReadFrequently: true })!];
}

export function texture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** For normal and roughness maps, which hold numbers rather than colours. */
export function dataTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const t = texture(canvas);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

export function repeating<T extends THREE.Texture>(t: T, x = 1, y = x): T {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(x, y);
  return t;
}

/** Fractal noise from 0 to 1 that tiles, on a `size` x `size` grid. */
export function noise(size: number, cells: number, octaves: number): Float32Array {
  const out = new Float32Array(size * size);
  let amp = 1;
  let total = 0;
  for (let o = 0, n = cells; o < octaves; o++, n *= 2, amp *= 0.5) {
    total += amp;
    const lattice = Float32Array.from({ length: n * n }, () => Math.random());
    // Column positions are the same on every row, so work them out once.
    const cell = new Uint16Array(size);
    const next = new Uint16Array(size);
    const ease = new Float32Array(size);
    for (let x = 0; x < size; x++) {
      const p = (x * n) / size;
      const f = p - Math.floor(p);
      cell[x] = Math.floor(p) % n;
      next[x] = (cell[x] + 1) % n;
      ease[x] = f * f * (3 - 2 * f);
    }
    for (let y = 0; y < size; y++) {
      const top = cell[y] * n;
      const bottom = next[y] * n;
      const v = ease[y];
      for (let x = 0; x < size; x++) {
        const u = ease[x];
        const a = lattice[top + cell[x]] * (1 - u) + lattice[top + next[x]] * u;
        const b = lattice[bottom + cell[x]] * (1 - u) + lattice[bottom + next[x]] * u;
        out[y * size + x] += amp * (a * (1 - v) + b * v);
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/** The brightness of a drawing, 0 to 1. Used to draw heights with ordinary canvas calls. */
export function brightness(canvas: HTMLCanvasElement): Float32Array {
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  const out = new Float32Array(data.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = data[i * 4] / 255;
  return out;
}

/** Turns heights into a normal map, so light catches joints, pits and grain. */
export function normals(height: Float32Array, size: number, strength: number): THREE.CanvasTexture {
  const [canvas, g] = sheet(size, size);
  const image = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const up = ((y - 1 + size) % size) * size;
    const down = ((y + 1) % size) * size;
    for (let x = 0; x < size; x++) {
      const dx = (height[y * size + ((x - 1 + size) % size)] - height[y * size + ((x + 1) % size)]) * strength;
      const dy = (height[down + x] - height[up + x]) * strength;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const i = (y * size + x) * 4;
      image.data[i] = (dx * inv * 0.5 + 0.5) * 255;
      image.data[i + 1] = (dy * inv * 0.5 + 0.5) * 255;
      image.data[i + 2] = (inv * 0.5 + 0.5) * 255;
      image.data[i + 3] = 255;
    }
  }
  g.putImageData(image, 0, 0);
  return repeating(dataTexture(canvas));
}

/** Paints noise as light and dark over what is already drawn. */
export function mottle(g: CanvasRenderingContext2D, n: Float32Array, size: number, amount: number): void {
  const image = g.getImageData(0, 0, size, size);
  for (let i = 0; i < n.length; i++) {
    const k = 1 + (n[i] - 0.5) * 2 * amount;
    image.data[i * 4] *= k;
    image.data[i * 4 + 1] *= k;
    image.data[i * 4 + 2] *= k;
  }
  g.putImageData(image, 0, 0);
}

export const SIGN_FONT = 'Bahnschrift, "DIN Alternate", "Arial Narrow", sans-serif';
