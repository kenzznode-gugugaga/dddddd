// Harbor water: an animated shader plane plus dock/quay structures for harbor chunks.
import * as THREE from 'three';
import { CITY } from './districts.js';

export const WATER_LEVEL = -0.6;
export const QUAY_X = CITY.max; // eastern city edge

const VERT = /* glsl */`
  uniform float uTime;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vWave;

  float wave(vec2 p) {
    float h = 0.0;
    h += sin(p.x * 0.055 + uTime * 0.9) * 0.34;
    h += sin(p.y * 0.042 - uTime * 0.7) * 0.28;
    h += sin((p.x + p.y) * 0.11 + uTime * 1.6) * 0.13;
    h += sin(p.x * 0.21 - uTime * 2.2) * 0.05;
    return h;
  }
  float waveH(vec2 p) { return wave(p); }

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float h = waveH(wp.xz);
    wp.y += h;
    // analytic-ish normal from finite differences
    float e = 1.5;
    float hx = waveH(wp.xz + vec2(e, 0.0)) - h;
    float hz = waveH(wp.xz + vec2(0.0, e)) - h;
    vNormal = normalize(vec3(-hx / e, 1.0, -hz / e));
    vWave = h;
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAG = /* glsl */`
  uniform vec3 uSun;
  uniform vec3 uSky;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform float uNight;
  uniform float uTime;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vWave;

  void main() {
    vec3 n = normalize(vNormal);
    vec3 view = normalize(cameraPosition - vWorld);
    float fres = pow(1.0 - max(dot(n, view), 0.0), 3.0);
    vec3 base = mix(uDeep, uShallow, clamp(vWave * 0.5 + 0.5, 0.0, 1.0) * 0.55);
    base = mix(base, uSky, fres * 0.65);
    // sun glint
    vec3 h = normalize(normalize(uSun) + view);
    float spec = pow(max(dot(n, h), 0.0), 160.0) * 1.6;
    float glint = pow(max(dot(n, h), 0.0), 24.0) * 0.16;
    vec3 col = base + (spec + glint) * (1.0 - uNight * 0.85);
    // subtle foam on crests
    float foam = smoothstep(0.42, 0.6, vWave) * 0.12;
    col += foam * (0.4 + 0.6 * (1.0 - uNight));
    gl_FragColor = vec4(col, 0.93);
    #include <colorspace_fragment>
  }
`;

export function createWater() {
  const w = 1500, d = 1900;
  const geo = new THREE.PlaneGeometry(w, d, 90, 90);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uSun: { value: new THREE.Vector3(0.4, 0.8, 0.2) },
      uSky: { value: new THREE.Color(0x9fc4e0) },
      uDeep: { value: new THREE.Color(0x0d2c3a) },
      uShallow: { value: new THREE.Color(0x1d5568) },
      uNight: { value: 0 },
    },
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(QUAY_X + w / 2 - 60, WATER_LEVEL, 950);
  mesh.renderOrder = 1;
  mesh.frustumCulled = true;
  return mesh;
}

export function updateWater(mesh, time, sunDir, skyColor, night) {
  const u = mesh.material.uniforms;
  u.uTime.value = time;
  u.uSun.value.copy(sunDir);
  u.uSky.value.copy(skyColor);
  u.uNight.value = night;
}

// Dock structures for a chunk that touches the harbor.
export function emitHarborChunk(out, rng, cx, cz) {
  const x0 = cx * 192;
  if (x0 + 192 < QUAY_X - 192) return;
  const UV = [0, 0, 1, 1];
  const C = (h) => new THREE.Color(h);
  // quay wall + dock apron
  out.ground.groundQuad(QUAY_X + 20, cz * 192 + 96, 40, 192, 0.1, [0, 0, 5, 24], C(0x5a5e62));
  out.seawall.box(QUAY_X, 0.2, cz * 192 + 96, 1.2, 3.4, 192, 0, UV, C(0x4a4e52), {});

  // cranes
  const n = 1 + Math.floor(rng() * 2);
  for (let k = 0; k < n; k++) {
    const z = cz * 192 + 30 + rng() * 130;
    const x = QUAY_X + 26;
    const col = rng() < 0.5 ? 0xb84a30 : 0x3a6ea8;
    out.props.box(x, 6, z, 2.2, 12, 2.2, 0, UV, C(col), {});
    out.props.box(x, 12.6, z, 26, 1.6, 1.6, 0, UV, C(col), {});
    out.props.box(x - 12, 12.6, z, 1.4, 1.4, 1.4, 0, UV, C(0x2c3034), {});
    out.props.box(x + 10, 8, z, 3, 4, 3, 0, UV, C(0x30353a), {});
  }
  // containers
  for (let k = 0; k < 10; k++) {
    const x = QUAY_X + 8 + rng() * 22;
    const z = cz * 192 + 12 + rng() * 168;
    const cols = [0xb84a30, 0x3a6ea8, 0x3f8a4a, 0xc8a03a, 0x7a4a8a];
    out.props.box(x, 1.4, z, 6, 2.6, 2.5, rng() < 0.5 ? 0 : Math.PI / 2, UV, C(cols[Math.floor(rng() * cols.length)]), {});
    if (rng() < 0.4) out.props.box(x + 0.2, 4.0, z, 5.6, 2.6, 2.4, rng() < 0.5 ? 0 : Math.PI / 2, UV, C(cols[Math.floor(rng() * cols.length)]), {});
  }
  // dock bollards + lamps
  for (let t = 0; t < 192; t += 48) {
    const z = cz * 192 + t + 8;
    out.props.box(QUAY_X + 1.5, 0.5, z, 0.5, 1.0, 0.5, 0, UV, C(0x2c3034), {});
    out.props.box(QUAY_X + 12, 4, z + 20, 0.3, 8, 0.3, 0, UV, C(0x3a4046), {});
  }
}
