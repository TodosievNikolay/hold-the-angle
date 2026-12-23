import * as THREE from 'three';
import { noise, sheet, dataTexture, repeating } from './canvas';

/**
 * A few minutes after sunrise, above the clouds. The sun stands low ahead and to the left, so barriers
 * and bots show the player their shaded side: a glowing visor is the brightest thing on them.
 */
export const SUN = new THREE.Vector3(-23.5, 10.5, -25.5);
export const HAZE = 0xe9c9a9;

const SKY_VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0);
    gl_Position = p.xyww;
  }`;

const SKY_FRAGMENT = /* glsl */ `
  uniform sampler2D uNoise;
  uniform vec3 uSun;
  uniform float uTime;
  varying vec3 vDir;

  const vec3 ZENITH = vec3(0.022, 0.085, 0.22);
  const vec3 UPPER = vec3(0.115, 0.29, 0.50);
  const vec3 COOL = vec3(0.62, 0.52, 0.50);
  const vec3 WARM = vec3(1.0, 0.60, 0.29);
  const vec3 CLOUD_LIT = vec3(1.0, 0.78, 0.58);
  const vec3 CLOUD_SHADE = vec3(0.36, 0.37, 0.50);

  float n(vec2 p) { return texture2D(uNoise, p).r; }

  void main() {
    vec3 d = normalize(vDir);
    float toSun = max(0.0, dot(d, uSun));
    // Clamped: rounding can push it just below zero, and pow() of that is NaN, which blacks out the light probe.
    float side = clamp(0.5 + 0.5 * dot(normalize(d.xz + 1e-5), normalize(uSun.xz)), 0.0, 1.0);
    vec3 horizon = mix(COOL, WARM, pow(side, 1.6));

    float e = max(0.0, d.y);
    vec3 col = mix(horizon, UPPER, smoothstep(0.0, 0.30, e));
    col = mix(col, ZENITH, smoothstep(0.18, 0.95, e));

    // High cloud: long streaks, lit from underneath.
    vec2 q = d.xz / (e + 0.16);
    float streak = n(q * vec2(0.035, 0.11) + vec2(uTime * 0.0004, 0.3)) * 0.65 + n(q * vec2(0.10, 0.34) + 0.7) * 0.35;
    float veil = smoothstep(0.50, 0.78, streak) * smoothstep(0.03, 0.16, e) * (1.0 - smoothstep(0.45, 0.9, e));
    col = mix(col, mix(vec3(0.80, 0.62, 0.62), vec3(1.0, 0.72, 0.48), side), veil * 0.75);

    col += vec3(1.0, 0.55, 0.22) * pow(toSun, 9.0) * 0.26;
    col += vec3(1.0, 0.72, 0.42) * pow(toSun, 420.0) * 0.8;
    col += vec3(1.0, 0.95, 0.8) * smoothstep(0.99965, 0.99985, toSun) * 4.0;

    // The sea of cloud below the roof, shaded by comparing heights towards the sun.
    if (d.y < 0.012) {
      float down = max(0.004, 0.012 - d.y);
      vec2 p = d.xz / (down + 0.045) * 0.045 + vec2(uTime * 0.0012, 0.0);
      vec2 s = normalize(uSun.xz) * 0.022;
      float h = n(p) * 0.7 + n(p * 3.1 + 0.4) * 0.3;
      float hs = n(p + s) * 0.7 + n(p * 3.1 + s * 1.6 + 0.4) * 0.3;
      float lit = clamp(0.52 + (h - hs) * 3.2 + (h - 0.5) * 0.9, 0.0, 1.0);
      vec3 sea = mix(CLOUD_SHADE, CLOUD_LIT, lit) * mix(0.8, 1.08, side);
      col = mix(col, mix(horizon, sea, smoothstep(0.0, 0.10, down)), smoothstep(0.012, -0.004, d.y));
    }

    // One part in 255 of grain hides the steps an 8-bit screen makes in a smooth sky.
    float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
    gl_FragColor.rgb += grain / 200.0;
  }`;

export interface Sky {
  mesh: THREE.Mesh;
  update(now: number): void;
}

export function buildSky(): Sky {
  const size = 512;
  const field = noise(size, 5, 6);
  const [canvas, g] = sheet(size, size);
  const image = g.createImageData(size, size);
  for (let i = 0; i < field.length; i++) {
    const v = Math.min(1, Math.max(0, (field[i] - 0.5) * 1.7 + 0.5)) * 255;
    image.data.set([v, v, v, 255], i * 4);
  }
  g.putImageData(image, 0, 0);
  const map = repeating(dataTexture(canvas));
  const material = new THREE.ShaderMaterial({
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    uniforms: { uNoise: { value: map }, uSun: { value: SUN.clone().normalize() }, uTime: { value: 0 } },
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return { mesh, update: (now) => void (material.uniforms.uTime.value = now) };
}

/** Sunlight, and the whole sky as fill, so metal and wet concrete have something to reflect. */
export function buildLight(scene: THREE.Scene, renderer: THREE.WebGLRenderer): void {
  const probe = new THREE.Scene();
  probe.add(buildSky().mesh);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(probe, 0, 0.1, 50).texture;
  scene.environmentIntensity = 0.85;
  pmrem.dispose();

  const sun = new THREE.DirectionalLight(0xffc489, 5);
  sun.position.copy(SUN).multiplyScalar(1.5).add(new THREE.Vector3(0, 0, -20));
  sun.target.position.set(0, 0, -20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 2048);
  const cam = sun.shadow.camera;
  cam.left = -34;
  cam.right = 34;
  cam.top = 14;
  cam.bottom = -14;
  cam.near = 1;
  cam.far = 110;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  // A little grey fill, so shaded sides keep their own colour instead of turning pure blue.
  scene.add(sun, sun.target, new THREE.HemisphereLight(0xdfe4e8, 0x9a8f86, 0.75));
  scene.fog = new THREE.Fog(HAZE, 45, 260);
}
