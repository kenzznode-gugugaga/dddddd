// Road network: a regular grid graph used by traffic AI and GPS routing, plus the
// per-chunk road surface, lane markings and crosswalks.
import * as THREE from 'three';
import { CITY } from './districts.js';
import { GeomBucket } from '../core/assets.js';

export const P = CITY.pitch;
export const HALF = CITY.halfRoad;
export const N = CITY.roads;

export function roadCoord(i) { return i * P; }

export function isOnBlock(v) {
  const l = v - Math.floor(v / P) * P;
  return l >= HALF && l <= P - HALF;
}

// Sidewalk height: raised on blocks, flush on roads.
export function groundHeightAt(x, z) {
  return isOnBlock(x) && isOnBlock(z) ? 0.12 : 0;
}

export function onRoad(x, z) { return !isOnBlock(x) || !isOnBlock(z); }

/* ------------------------------------------------------------------ *
 *  Graph
 * ------------------------------------------------------------------ */
export class RoadGraph {
  constructor() {
    this.count = N + 1;
    this.adj = new Map();
    for (let i = 0; i <= N; i++) {
      for (let j = 0; j <= N; j++) {
        const id = this.id(i, j);
        const nb = [];
        if (i > 0) nb.push(this.id(i - 1, j));
        if (i < N) nb.push(this.id(i + 1, j));
        if (j > 0) nb.push(this.id(i, j - 1));
        if (j < N) nb.push(this.id(i, j + 1));
        this.adj.set(id, nb);
      }
    }
  }
  id(i, j) { return j * this.count + i; }
  coords(id) { return [id % this.count, Math.floor(id / this.count)]; }
  pos(id) { const [i, j] = this.coords(id); return [roadCoord(i), roadCoord(j)]; }
  nearest(x, z) {
    const i = Math.max(0, Math.min(N, Math.round(x / P)));
    const j = Math.max(0, Math.min(N, Math.round(z / P)));
    return this.id(i, j);
  }
  neighbors(id) { return this.adj.get(id); }

  // A* over the grid. Returns array of node ids (excluding start, including goal).
  findPath(startId, goalId) {
    if (startId === goalId) return [];
    const open = new Map();
    const g = new Map();
    const came = new Map();
    const h = (id) => {
      const [i, j] = this.coords(id), [a, b] = this.coords(goalId);
      return Math.abs(i - a) + Math.abs(j - b);
    };
    g.set(startId, 0);
    open.set(startId, h(startId));
    const closed = new Set();
    while (open.size) {
      let cur = -1, best = Infinity;
      for (const [id, f] of open) if (f < best) { best = f; cur = id; }
      if (cur === goalId) {
        const path = [cur];
        let c = cur;
        while (came.has(c)) { c = came.get(c); path.push(c); }
        path.reverse();
        path.shift();
        return path;
      }
      open.delete(cur);
      closed.add(cur);
      const gc = g.get(cur);
      for (const nb of this.neighbors(cur)) {
        if (closed.has(nb)) continue;
        const ng = gc + 1;
        if (ng < (g.get(nb) ?? Infinity)) {
          g.set(nb, ng);
          came.set(nb, cur);
          open.set(nb, ng + h(nb));
        }
      }
    }
    return [];
  }

  randomRoute(rng, startId, length = 6) {
    const path = [startId];
    let cur = startId;
    for (let k = 0; k < length; k++) {
      const nb = this.neighbors(cur);
      if (!nb.length) break;
      cur = nb[Math.floor(rng() * nb.length)];
      path.push(cur);
    }
    return path;
  }
}

/* ------------------------------------------------------------------ *
 *  Chunk road geometry
 * ------------------------------------------------------------------ */
const WHITE = 0xd6d8d2;
const YELLOW = 0xd8b84a;

function dashLine(bucket, x0, z0, x1, z1, width, color, dash = 3, gap = 5, y = 0.035) {
  const dx = x1 - x0, dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 0.01) return;
  const ux = dx / len, uz = dz / len;
  const px = -uz * width / 2, pz = ux * width / 2;
  let t = 0;
  while (t < len) {
    const t2 = Math.min(len, t + dash);
    const a = [x0 + ux * t + px, y, z0 + uz * t + pz];
    const b = [x0 + ux * t2 + px, y, z0 + uz * t2 + pz];
    const c = [x0 + ux * t2 - px, y, z0 + uz * t2 - pz];
    const d = [x0 + ux * t - px, y, z0 + uz * t - pz];
    bucket.quad(a, b, c, d, [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], new THREE.Color(color));
    t = t2 + gap;
  }
}

function solidLine(bucket, x0, z0, x1, z1, width, color, y = 0.035) {
  dashLine(bucket, x0, z0, x1, z1, width, color, 1e5, 0, y);
}

function crosswalk(bucket, cx, cz, dirX, dirZ, color) {
  // dir points away from the intersection along the approach.
  const y = 0.04;
  const off = 8.6;
  const bx = cx + dirX * off, bz = cz + dirZ * off;
  const px = -dirZ, pz = dirX; // perpendicular
  for (let s = -5; s <= 5; s += 2) {
    const sx = bx + px * s, sz = bz + pz * s;
    const a = [sx - dirX * 1.6 - px * 0.35, y, sz - dirZ * 1.6 - pz * 0.35];
    const b = [sx + dirX * 1.6 - px * 0.35, y, sz + dirZ * 1.6 - pz * 0.35];
    const c = [sx + dirX * 1.6 + px * 0.35, y, sz + dirZ * 1.6 + pz * 0.35];
    const d = [sx - dirX * 1.6 + px * 0.35, y, sz - dirZ * 1.6 + pz * 0.35];
    bucket.quad(a, b, c, d, [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], new THREE.Color(color));
  }
}

// Emits the ground plane, asphalt, markings and crosswalks for one chunk.
export function emitChunkRoads(out, cx, cz, district, quality) {
  const x0 = cx * 192, z0 = cz * 192;
  const S = 192;
  const gcol = new THREE.Color(district.ground);

  // One asphalt plane for the whole chunk (roads + gaps). Blocks cover it later.
  out.ground.groundQuad(x0 + S / 2, z0 + S / 2, S, S, 0.02, [0, 0, S / 8, S / 8], gcol);

  const marking = out.marking;
  const roadY = 0.035;

  // Vertical roads owned by this chunk.
  for (const i of [cx * 2, cx * 2 + 1]) {
    if (i < 0 || i > N) continue;
    const X = roadCoord(i);
    const zA = Math.max(0, z0), zB = Math.min(N * P, z0 + S);
    solidLine(marking, X, zA, X, zB, 0.16, YELLOW, roadY);
    dashLine(marking, X - 3.6, zA, X - 3.6, zB, 0.13, WHITE, 3, 5, roadY);
    dashLine(marking, X + 3.6, zA, X + 3.6, zB, 0.13, WHITE, 3, 5, roadY);
    solidLine(marking, X - 7.2, zA, X - 7.2, zB, 0.12, WHITE, roadY);
    solidLine(marking, X + 7.2, zA, X + 7.2, zB, 0.12, WHITE, roadY);
  }
  // Horizontal roads.
  for (const j of [cz * 2, cz * 2 + 1]) {
    if (j < 0 || j > N) continue;
    const Z = roadCoord(j);
    const xA = Math.max(0, x0), xB = Math.min(N * P, x0 + S);
    solidLine(marking, xA, Z, xB, Z, 0.16, YELLOW, roadY + 0.002);
    dashLine(marking, xA, Z - 3.6, xB, Z - 3.6, 0.13, WHITE, 3, 5, roadY + 0.002);
    dashLine(marking, xA, Z + 3.6, xB, Z + 3.6, 0.13, WHITE, 3, 5, roadY + 0.002);
    solidLine(marking, xA, Z - 7.2, xB, Z - 7.2, 0.12, WHITE, roadY + 0.002);
    solidLine(marking, xA, Z + 7.2, xB, Z + 7.2, 0.12, WHITE, roadY + 0.002);
  }

  // Crosswalks at the four intersections inside this chunk.
  if (quality > 0.5) {
    for (const i of [cx * 2, cx * 2 + 1]) {
      for (const j of [cz * 2, cz * 2 + 1]) {
        if (i < 0 || i > N || j < 0 || j > N) continue;
        const X = roadCoord(i), Z = roadCoord(j);
        crosswalk(marking, X, Z, 1, 0, WHITE);
        crosswalk(marking, X, Z, -1, 0, WHITE);
        crosswalk(marking, X, Z, 0, 1, WHITE);
        crosswalk(marking, X, Z, 0, -1, WHITE);
      }
    }
  }
}

// World-space road centreline helpers for traffic.
export function nearestRoadPoint(x, z) {
  const i = Math.max(0, Math.min(N, Math.round(x / P)));
  const j = Math.max(0, Math.min(N, Math.round(z / P)));
  return [roadCoord(i), roadCoord(j), i, j];
}
