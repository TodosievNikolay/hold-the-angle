import * as THREE from 'three';
import { SIGN_FONT, brightness, dataTexture, mottle, noise, normals, repeating, sheet, texture } from './canvas';

/** What a surface does when it's shot. */
export type Surface = 'concrete' | 'steel' | 'wood' | 'floor';

/** One texture tile covers this many metres. */
const TILE = 2;

/** Cast concrete: formwork joints every metre, tie holes, air bubbles and rain streaks. */
export function concrete(): THREE.MeshStandardMaterial {
  const S = 1024;
  const grain = noise(S, 6, 7);
  const [canvas, g] = sheet(S, S);
  const [bump, b] = sheet(S, S);
  g.fillStyle = '#a39f97';
  g.fillRect(0, 0, S, S);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, S, S);

  // Each lift of concrete dried a little differently.
  g.fillStyle = 'rgba(64,62,60,0.10)';
  g.fillRect(0, S / 2, S, S / 2);
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * S;
    const y = Math.random() * S;
    const r = 0.8 + Math.random() ** 3 * 5;
    dot(b, x, y, r, 'rgba(20,20,20,0.9)');
    dot(g, x, y, r, 'rgba(52,49,46,0.55)');
  }
  for (let i = 0; i < 44; i++) {
    const x = Math.random() * S;
    const y = Math.random() < 0.6 ? 0 : S / 2;
    const run = 80 + Math.random() * 380;
    const streak = g.createLinearGradient(0, y, 0, y + run);
    streak.addColorStop(0, `rgba(50,46,44,${0.1 + Math.random() * 0.2})`);
    streak.addColorStop(1, 'rgba(50,46,44,0)');
    g.fillStyle = streak;
    g.fillRect(x, y, 2 + Math.random() * 16, run);
  }
  for (const y of [0, S / 2]) {
    g.fillStyle = 'rgba(38,36,34,0.75)';
    g.fillRect(0, y, S, 5);
    b.fillStyle = '#1c1c1c';
    b.fillRect(0, y, S, 7);
    b.fillStyle = '#a0a0a0';
    b.fillRect(0, y + 7, S, 4);
  }
  g.fillStyle = 'rgba(38,36,34,0.5)';
  g.fillRect(0, 0, 4, S);
  b.fillStyle = '#303030';
  b.fillRect(0, 0, 5, S);
  for (const [x, y] of [[0.22, 0.25], [0.78, 0.25], [0.22, 0.75], [0.78, 0.75]]) {
    dot(b, x * S, y * S, 15, '#a8a8a8');
    dot(b, x * S, y * S, 11, '#000000');
    dot(g, x * S, y * S, 11, 'rgba(30,28,27,0.85)');
  }
  mottle(g, grain, S, 0.26);
  const height = brightness(bump);
  for (let i = 0; i < height.length; i++) height[i] = height[i] * 0.9 + grain[i] * 0.35;
  return new THREE.MeshStandardMaterial({
    map: repeating(texture(canvas)),
    normalMap: normals(height, S, 5),
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughness: 0.88,
    vertexColors: true,
  });
}

/** Ribbed steel sheet, painted once and rusting from the bottom edge. */
export function steel(): THREE.MeshStandardMaterial {
  const S = 1024;
  const grain = noise(S, 8, 6);
  const [canvas, g] = sheet(S, S);
  const [bump, b] = sheet(S, S);
  g.fillStyle = '#4f6b7b';
  g.fillRect(0, 0, S, S);
  b.fillStyle = '#606060';
  b.fillRect(0, 0, S, S);
  const rib = S / 8;
  for (let x = 0; x < S; x += rib) {
    const fold = b.createLinearGradient(x, 0, x + rib, 0);
    fold.addColorStop(0, '#606060');
    fold.addColorStop(0.16, '#d0d0d0');
    fold.addColorStop(0.5, '#d0d0d0');
    fold.addColorStop(0.66, '#606060');
    b.fillStyle = fold;
    b.fillRect(x, 0, rib, S);
  }
  mottle(g, grain, S, 0.22);
  // Paint gone where the noise is highest, more of it near the ground.
  const [rust, r] = sheet(S, S);
  const image = r.createImageData(S, S);
  for (let i = 0; i < grain.length; i++) {
    const low = (Math.floor(i / S) % (S / 2)) / (S / 2);
    const bare = grain[i] + low * low * 0.12;
    const a = Math.min(1, Math.max(0, (bare - 0.72) * 30));
    image.data.set([74 + grain[i] * 26, 58 + grain[i] * 18, 50, a * 220], i * 4);
  }
  r.putImageData(image, 0, 0);
  g.drawImage(rust, 0, 0);
  const height = brightness(bump);
  for (let i = 0; i < height.length; i++) height[i] = height[i] * 1.5 + grain[i] * 0.16;
  return new THREE.MeshStandardMaterial({
    map: repeating(texture(canvas)),
    normalMap: normals(height, S, 7),
    roughness: 0.46,
    metalness: 0.55,
    vertexColors: true,
  });
}

/** Weathered planks for the shooting bench. The grain runs along x. */
export function planks(): THREE.MeshStandardMaterial {
  const S = 1024;
  const grain = noise(S, 4, 7);
  const [canvas, g] = sheet(S, S);
  const [bump, b] = sheet(S, S);
  const boards = 5;
  const h = S / boards;
  for (let i = 0; i < boards; i++) {
    const tone = 122 + Math.random() * 24;
    g.fillStyle = `rgb(${tone},${tone * 0.9},${tone * 0.8})`;
    g.fillRect(0, i * h, S, h);
    b.fillStyle = `hsl(0,0%,${50 + Math.random() * 12}%)`;
    b.fillRect(0, i * h, S, h);
    for (let k = 0; k < 34; k++) {
      const y = i * h + Math.random() * h;
      const wave = Math.random() * 10;
      const line = (c: CanvasRenderingContext2D, style: string, width: number) => {
        c.strokeStyle = style;
        c.lineWidth = width;
        c.beginPath();
        for (let x = 0; x <= S; x += 64) c.lineTo(x, y + Math.sin((x / S) * Math.PI * 2 + k) * wave);
        c.stroke();
      };
      const width = 0.6 + Math.random() * 1.8;
      line(g, `rgba(58,46,38,${0.06 + Math.random() * 0.16})`, width);
      line(b, `rgba(0,0,0,${0.08 + Math.random() * 0.16})`, width);
    }
    g.fillStyle = 'rgba(16,13,11,0.9)';
    g.fillRect(0, i * h, S, 5);
    b.fillStyle = '#000';
    b.fillRect(0, i * h, S, 7);
  }
  mottle(g, grain, S, 0.3);
  const height = brightness(bump);
  for (let i = 0; i < height.length; i++) height[i] = height[i] * 0.8 + grain[i] * 0.2;
  return new THREE.MeshStandardMaterial({ map: repeating(texture(canvas)), normalMap: normals(height, S, 4), roughness: 0.72 });
}

export interface Footprint {
  x: number;
  z: number;
  w: number;
  d: number;
}

/**
 * The roof after a night of rain: concrete slabs, puddles, and range distances painted long, the way
 * road markings are, so they read from the firing line. `w` x `d` metres with the near edge at `near`.
 */
export function roof(w: number, d: number, near: number, covers: readonly Footprint[]): THREE.MeshStandardMaterial {
  const px = 64;
  const W = w * px;
  const H = d * px;
  const [canvas, g] = sheet(W, H);
  const at = (x: number, z: number): [number, number] => [(x + w / 2) * px, (z - near + d) * px];
  g.fillStyle = '#8b8882';
  g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(34,32,31,0.8)';
  const slab = 3;
  for (let row = 0; row * slab < d; row++) {
    const y = H - row * slab * px;
    // Slabs differ in tone, which the eye reads as separate pieces.
    for (let x = row % 2 ? -slab / 2 : 0; x < w; x += slab) {
      const shade = Math.random();
      g.fillStyle = shade < 0.5 ? `rgba(40,38,38,${shade * 0.26})` : `rgba(214,206,194,${(shade - 0.5) * 0.2})`;
      g.fillRect(x * px, y - slab * px, slab * px, slab * px);
      g.fillStyle = 'rgba(30,28,27,0.78)';
      g.fillRect(x * px - 2, y - slab * px, 4, slab * px);
    }
    g.fillRect(0, y - 2, W, 4);
  }

  // Paint: a line every ten metres and its distance in numerals five times as long as they are wide.
  const paint = 'rgba(226,222,212,0.86)';
  g.fillStyle = paint;
  for (const m of [10, 20, 30, 40]) {
    const [, y] = at(0, -m);
    g.fillRect(0, y - 3, W, m === 10 ? 7 : 9);
    const long = 2 + m * 0.085;
    g.save();
    g.translate(...at(m === 10 ? -1.6 : m === 20 ? 2.6 : 0.9, -m + 0.35 + long));
    g.scale(1, long / 1.15);
    g.font = `700 ${1.6 * px}px ${SIGN_FONT}`;
    g.textAlign = 'center';
    g.fillText(String(m), 0, 0);
    g.restore();
  }
  // Wear eats the paint and the slabs alike.
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(128,125,119,${Math.random() * 0.55})`;
    g.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 11, 1 + Math.random() * 5);
  }

  // Everything standing on the roof darkens the ground around it.
  g.filter = 'blur(26px)';
  g.fillStyle = 'rgba(14,16,24,0.85)';
  for (const c of covers) {
    const [x, y] = at(c.x - c.w / 2, c.z - c.d / 2);
    g.fillRect(x - 10, y - 10, c.w * px + 20, c.d * px + 20);
  }
  g.filter = 'none';

  // Where it's wet: darker in the picture, almost a mirror in the roughness map.
  const N = 512;
  const wet = noise(N, 5, 5);
  const [damp, dg] = sheet(N, N);
  const [rough, rg] = sheet(N, N);
  const di = dg.createImageData(N, N);
  const ri = rg.createImageData(N, N);
  for (let i = 0; i < wet.length; i++) {
    const v = Math.min(1, Math.max(0, (wet[i] - 0.5) * 8 + 0.12));
    di.data.set([26, 28, 34, v * 135], i * 4);
    const k = 226 - v * 196;
    ri.data.set([k, k, k, 255], i * 4);
  }
  dg.putImageData(di, 0, 0);
  rg.putImageData(ri, 0, 0);
  g.imageSmoothingQuality = 'high';
  g.drawImage(damp, 0, 0, W, H);

  const S = 512;
  const grit = noise(S, 128, 2);
  const map = texture(canvas);
  map.anisotropy = 16;
  const normalMap = normals(grit, S, 5);
  normalMap.repeat.set(w / TILE, d / TILE);
  normalMap.anisotropy = 8;
  const material = new THREE.MeshStandardMaterial({
    map,
    roughnessMap: dataTexture(rough),
    roughness: 1,
    normalMap,
    normalScale: new THREE.Vector2(0.2, 0.2),
  });
  // Water lies flat: where the roughness map says wet, the grit underneath doesn't show.
  material.onBeforeCompile = (shader) => {
    const maps = THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * (0.05 + 0.95 * smoothstep(0.2, 0.8, roughnessFactor));');
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', maps);
  };
  return material;
}

/** Paint sprayed through a stencil, with the bridges a stencil leaves and some wear. */
export function stencilPaint(lines: { text: string; size: number; y: number }[], bars: number, w: number, h: number): THREE.MeshStandardMaterial {
  const px = 256;
  const [canvas, g] = sheet(w * px, h * px);
  g.fillStyle = 'rgba(236,231,220,0.95)';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const l of lines) {
    const size = l.size * px;
    g.font = `700 ${size}px ${SIGN_FONT}`;
    g.fillText(l.text, canvas.width / 2, l.y * px);
    g.clearRect(0, l.y * px - size * 0.06, canvas.width, size * 0.055);
  }
  const bar = 0.09 * px;
  for (let i = 0; i < bars; i++) g.fillRect(canvas.width * 0.12, canvas.height - (i * 2 + 1) * bar - 2, canvas.width * 0.76, bar);
  g.globalCompositeOperation = 'destination-out';
  const worn = noise(256, 9, 5);
  const [mask, m] = sheet(256, 256);
  const image = m.createImageData(256, 256);
  for (let i = 0; i < worn.length; i++) image.data[i * 4 + 3] = Math.min(255, Math.max(0, (worn[i] - 0.66) * 2200));
  m.putImageData(image, 0, 0);
  g.globalAlpha = 0.8;
  g.drawImage(mask, 0, 0, canvas.width, canvas.height);
  return new THREE.MeshStandardMaterial({ map: texture(canvas), transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -1 });
}

/**
 * A box with rounded edges, textured at the same scale whatever its size, and darker towards the
 * ground where less sky reaches it.
 */
export function block(w: number, h: number, d: number, bevel = 0.035, grounded = true): THREE.BufferGeometry {
  const half = [w / 2, h / 2, d / 2];
  const steps = half.map((s) => Math.max(1, Math.round((s * 2) / 0.6)));
  const geo = new THREE.BoxGeometry(1, 1, 1, steps[0] + 2, steps[1] + 2, steps[2] + 2);
  const pos = geo.attributes.position;
  const normal = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const colors = new Float32Array(pos.count * 3);
  const shift = Math.random();
  const p = [0, 0, 0];
  const n = [0, 0, 0];
  for (let i = 0; i < pos.count; i++) {
    const raw = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const face = [normal.getX(i), normal.getY(i), normal.getZ(i)];
    for (let a = 0; a < 3; a++) {
      // The first and last grid line sit on the bevel, the rest spread evenly between them.
      const cells = steps[a] + 2;
      const k = Math.round((raw[a] + 0.5) * cells);
      const inner = half[a] - bevel;
      if (k === 0 || k === cells) p[a] = k ? half[a] : -half[a];
      else p[a] = -inner + (2 * inner * (k - 1)) / steps[a];
    }
    let length = 0;
    for (let a = 0; a < 3; a++) {
      const inner = half[a] - bevel;
      n[a] = p[a] - Math.min(inner, Math.max(-inner, p[a]));
      length += n[a] * n[a];
    }
    length = Math.sqrt(length) || 1;
    for (let a = 0; a < 3; a++) {
      const inner = half[a] - bevel;
      p[a] = Math.min(inner, Math.max(-inner, p[a])) + (n[a] / length) * bevel;
    }
    pos.setXYZ(i, p[0], p[1], p[2]);
    normal.setXYZ(i, n[0] / length, n[1] / length, n[2] / length);
    const y = (p[1] + half[1]) / TILE;
    if (face[0]) uv.setXY(i, -Math.sign(face[0]) * p[2] / TILE + shift, y);
    else if (face[1]) uv.setXY(i, p[0] / TILE + shift, p[2] / TILE);
    else uv.setXY(i, (Math.sign(face[2]) * p[0]) / TILE + shift, y);
    const shade = grounded ? 0.5 + 0.5 * Math.min(1, (p[1] + half[1]) / 0.7) : 1;
    colors.fill(shade, i * 3, i * 3 + 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function dot(g: CanvasRenderingContext2D, x: number, y: number, r: number, style: string): void {
  g.fillStyle = style;
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fill();
}
