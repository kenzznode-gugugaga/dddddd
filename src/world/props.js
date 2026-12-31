// Street furniture and props. All static props merge into a single vertex-coloured
// bucket per chunk; emissive parts go to the night-lights bucket.
import * as THREE from 'three';
import { P, N, roadCoord } from './roads.js';

const UV = [0, 0, 1, 1];
const C = (hex) => new THREE.Color(hex);

function box(out, hex, cx, cy, cz, sx, sy, sz, rot = 0) {
  out.props.box(cx, cy, cz, sx, sy, sz, rot, UV, C(hex), {});
}
function lightQuad(out, hex, cx, cy, cz, w, h, rot = 0, bright = 1) {
  const c = C(hex).multiplyScalar(bright);
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const right = [cos, 0, -sin], n = [sin, 0, cos];
  const a = [cx - right[0] * w / 2, cy - h / 2, cz - right[2] * w / 2];
  const b = [cx + right[0] * w / 2, cy - h / 2, cz + right[2] * w / 2];
  const d = [cx + right[0] * w / 2, cy + h / 2, cz + right[2] * w / 2];
  const e = [cx - right[0] * w / 2, cy + h / 2, cz - right[2] * w / 2];
  out.lights.quad(a, b, d, e, n, [[0, 0], [1, 0], [1, 1], [0, 1]], c);
}

function streetlight(out, x, z, rot) {
  box(out, 0x3a4046, x, 3, z, 0.26, 6, 0.26);
  const ax = x + Math.cos(rot) * 1.1, az = z - Math.sin(rot) * 1.1;
  box(out, 0x3a4046, ax, 6.05, az, 2.4, 0.16, 0.16, rot);
  const hx = x + Math.cos(rot) * 2.2, hz = z - Math.sin(rot) * 2.2;
  box(out, 0x2c3136, hx, 6.1, hz, 0.9, 0.2, 0.34, rot);
  lightQuad(out, 0xffd9a0, hx, 5.98, hz, 0.7, 0.12, rot, 1.0);
  out.colliders.push({ minX: x - 0.2, minZ: z - 0.2, maxX: x + 0.2, maxZ: z + 0.2 });
}

function trafficLight(out, x, z, rot) {
  box(out, 0x30353a, x, 2.4, z, 0.2, 4.8, 0.2);
  box(out, 0x1c2024, x + Math.sin(rot) * 0.1, 4.9, z + Math.cos(rot) * 0.1, 0.42, 1.15, 0.36, rot);
  const bx = x + Math.sin(rot) * 0.32, bz = z + Math.cos(rot) * 0.32;
  lightQuad(out, 0xff3b30, bx, 5.28, bz, 0.26, 0.26, rot, 0.9);
  lightQuad(out, 0xffcc00, bx, 4.9, bz, 0.26, 0.26, rot, 0.4);
  lightQuad(out, 0x35d05a, bx, 4.52, bz, 0.26, 0.26, rot, 0.9);
  out.colliders.push({ minX: x - 0.2, minZ: z - 0.2, maxX: x + 0.2, maxZ: z + 0.2 });
}

function bench(out, x, z, rot) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const put = (lx, ly, lz, sx, sy, sz, hex) => {
    box(out, hex, x + lx * cos + lz * sin, ly, z - lx * sin + lz * cos, sx, sy, sz, rot);
  };
  put(0, 0.45, 0, 1.9, 0.09, 0.55, 0x6b4f36);
  put(0, 0.72, -0.26, 1.9, 0.5, 0.07, 0x6b4f36);
  put(-0.8, 0.22, 0, 0.08, 0.44, 0.5, 0x3a4046);
  put(0.8, 0.22, 0, 0.08, 0.44, 0.5, 0x3a4046);
  out.colliders.push({ minX: x - 1, minZ: z - 0.4, maxX: x + 1, maxZ: z + 0.4 });
}

function hydrant(out, x, z) {
  box(out, 0xc0392b, x, 0.42, z, 0.3, 0.84, 0.3);
  box(out, 0x96281b, x, 0.9, z, 0.4, 0.16, 0.4);
  box(out, 0xd0d0d0, x, 0.42, z, 0.44, 0.14, 0.2);
}

function dumpster(out, x, z, rot) {
  box(out, 0x2f5d3a, x, 0.75, z, 2.3, 1.5, 1.35, rot);
  box(out, 0x24492d, x, 1.55, z, 2.35, 0.12, 1.4, rot);
  out.colliders.push({ minX: x - 1.2, minZ: z - 0.8, maxX: x + 1.2, maxZ: z + 0.8 });
}

function crate(out, x, z, s, rot) {
  box(out, 0x8a6a42, x, 0.12 + s / 2, z, s, s, s, rot);
}

function bollard(out, x, z) {
  box(out, 0x4a5058, x, 0.45, z, 0.22, 0.9, 0.22);
  box(out, 0xd8b84a, x, 0.86, z, 0.24, 0.1, 0.24);
}

function planter(out, x, z, rot) {
  box(out, 0x6a6f74, x, 0.3, z, 1.7, 0.6, 0.7, rot);
  box(out, 0x3f6b32, x, 0.62, z, 1.55, 0.16, 0.55, rot);
}

function busStop(out, x, z, rot) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const put = (lx, ly, lz, sx, sy, sz, hex) => {
    box(out, hex, x + lx * cos + lz * sin, ly, z - lx * sin + lz * cos, sx, sy, sz, rot);
  };
  put(-1.1, 1.3, 0, 0.12, 2.6, 0.12, 0x3a4046);
  put(1.1, 1.3, 0, 0.12, 2.6, 0.12, 0x3a4046);
  put(0, 2.55, 0, 2.5, 0.1, 0.9, 0x465058);
  put(0, 2.2, -0.28, 2.3, 0.7, 0.06, 0x2b3036);
  put(0, 0.45, 0.1, 2.0, 0.08, 0.45, 0x6b4f36);
  lightQuad(out, 0xbfe6ff, x, 2.45, z + 0.4, 2.2, 0.06, rot, 0.8);
  out.colliders.push({ minX: x - 1.3, minZ: z - 0.5, maxX: x + 1.3, maxZ: z + 0.5 });
}

function newsstand(out, x, z, rot) {
  box(out, 0x35506b, x, 1.15, z, 2.2, 2.3, 1.2, rot);
  box(out, 0xd8b84a, x, 2.4, z, 2.4, 0.3, 1.4, rot);
  lightQuad(out, 0xfff0c8, x, 1.2, z + 0.62, 1.9, 1.4, rot, 0.9);
  out.colliders.push({ minX: x - 1.2, minZ: z - 0.7, maxX: x + 1.2, maxZ: z + 0.7 });
}

function statue(out, x, z) {
  box(out, 0x7d7f82, x, 0.6, z, 2.2, 1.2, 2.2);
  box(out, 0x9a9c9f, x, 2.1, z, 0.9, 1.8, 0.9);
  box(out, 0xb0b2b5, x, 3.2, z, 0.5, 0.5, 0.5);
  out.colliders.push({ minX: x - 1.1, minZ: z - 1.1, maxX: x + 1.1, maxZ: z + 1.1 });
}

function fountain(out, x, z) {
  box(out, 0x8b8d90, x, 0.35, z, 4.2, 0.7, 4.2);
  box(out, 0x2b6f86, x, 0.68, z, 3.6, 0.14, 3.6);
  box(out, 0x9a9c9f, x, 1.0, z, 0.5, 1.2, 0.5);
  out.colliders.push({ minX: x - 2.1, minZ: z - 2.1, maxX: x + 2.1, maxZ: z + 2.1 });
}

function hedge(out, x, z, rot) {
  box(out, 0x39602c, x, 0.55, z, 2.0, 1.1, 1.0, rot);
  out.colliders.push({ minX: x - 1, minZ: z - 0.5, maxX: x + 1, maxZ: z + 0.5 });
}

// Main entry: props for one 192m chunk.
export function emitChunkProps(out, rng, district, cx, cz, quality) {
  const x0 = cx * 192, z0 = cz * 192;
  const S = 192;
  const lampDensity = district.lamps;

  // Streetlights along both road axes.
  if (lampDensity > 0.05 && quality > 0.3) {
    for (const i of [cx * 2, cx * 2 + 1]) {
      if (i < 0 || i > N) continue;
      const X = roadCoord(i);
      const side = (i % 2 === 0) ? 1 : -1;
      for (let t = 12; t < S; t += 30) {
        if (rng() > lampDensity) continue;
        const z = z0 + t;
        streetlight(out, X + side * 7.6, z, side > 0 ? Math.PI / 2 : -Math.PI / 2);
      }
    }
    for (const j of [cz * 2, cz * 2 + 1]) {
      if (j < 0 || j > N) continue;
      const Z = roadCoord(j);
      const side = (j % 2 === 0) ? -1 : 1;
      for (let t = 12; t < S; t += 30) {
        if (rng() > lampDensity) continue;
        const x = x0 + t;
        streetlight(out, x, Z + side * 7.6, side > 0 ? Math.PI : 0);
      }
    }
  }

  // Traffic lights at intersections.
  if (quality > 0.6) {
    for (const i of [cx * 2, cx * 2 + 1]) {
      for (const j of [cz * 2, cz * 2 + 1]) {
        if (i < 0 || i > N || j < 0 || j > N) continue;
        if (rng() > 0.75) continue;
        const X = roadCoord(i), Z = roadCoord(j);
        trafficLight(out, X + 7.8, Z + 7.8, Math.PI * 0.75);
      }
    }
  }

  // Industrial / harbor clutter.
  if (district.id === 'industrial' || district.id === 'harbor' || district.id === 'airport') {
    for (let k = 0; k < 8; k++) {
      const x = x0 + rng() * S, z = z0 + rng() * S;
      const r = rng();
      if (r < 0.4) crate(out, x, z, 1 + rng() * 1.6, rng() * 3);
      else if (r < 0.65) dumpster(out, x, z, rng() * 3);
      else if (r < 0.85) box(out, 0x7a6a4a, x, 1, z, 8 + rng() * 10, 2, 5, rng() * 3);
    }
  }

  // Sidewalk furniture: benches, planters, hydrants, bollards.
  for (let k = 0; k < 10; k++) {
    const x = x0 + 10 + rng() * (S - 20);
    const z = z0 + 10 + rng() * (S - 20);
    // keep off the roadway
    const lx = x - Math.floor(x / P) * P;
    const lz = z - Math.floor(z / P) * P;
    if (lx < 10 || lx > P - 10 || lz < 10 || lz > P - 10) continue;
    const r = rng();
    if (r < 0.3) bench(out, x, z, rng() * Math.PI);
    else if (r < 0.45) planter(out, x, z, rng() * Math.PI);
    else if (r < 0.55) hydrant(out, x, z);
    else if (r < 0.75) bollard(out, x, z);
    else if (r < 0.85 && district.tree > 0.4) hedge(out, x, z, rng() * Math.PI);
  }

  // Bus stops in denser districts.
  if (district.traffic > 0.5 && rng() < 0.6) {
    const i = cx * 2 + (rng() < 0.5 ? 0 : 1);
    const j = cz * 2 + (rng() < 0.5 ? 0 : 1);
    if (i >= 0 && i <= N && j >= 0 && j <= N) {
      busStop(out, roadCoord(i) + 9.5, roadCoord(j) + 9.5, rng() < 0.5 ? 0 : Math.PI / 2);
    }
  }

  // Shopping / old town flavour.
  if ((district.id === 'shopping' || district.id === 'oldtown') && rng() < 0.7) {
    newsstand(out, x0 + 20 + rng() * (S - 40), z0 + 20 + rng() * (S - 40), rng() * Math.PI);
  }
  if (district.id === 'cbd' && rng() < 0.6) {
    statue(out, x0 + S / 2 + (rng() - 0.5) * 60, z0 + S / 2 + (rng() - 0.5) * 60);
  }
  if (district.id === 'luxury' && rng() < 0.5) {
    fountain(out, x0 + S / 2 + (rng() - 0.5) * 50, z0 + S / 2 + (rng() - 0.5) * 50);
  }
}
