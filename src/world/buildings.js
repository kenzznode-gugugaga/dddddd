// Procedural building generator. Buildings are emitted as merged, vertex-coloured
// geometry into a small number of buckets (facade / roof / lit-windows) so an entire
// chunk renders in a handful of draw calls.
import * as THREE from 'three';
import { FACADE_TILES, tileUV } from '../core/assets.js';
import { clamp } from '../core/utils.js';

const ROOF_TILE = [0, 0, 0.06, 0.06]; // unused placeholder, roof uses its own material

function floorsForHeight(h) { return Math.max(1, Math.round(h / 3.3)); }

function pickTile(district, floors, rng) {
  let best = district.facades[0], bestScore = 1e9;
  for (const t of district.facades) {
    const st = FACADE_TILES[t];
    const score = Math.abs(st.floors - floors) + rng() * 1.6;
    if (score < bestScore) { bestScore = score; best = t; }
  }
  return best;
}

function tint(rng, base = 1) {
  const f = base * (0.82 + rng() * 0.3);
  return new THREE.Color(f, f * (0.96 + rng() * 0.06), f * (0.92 + rng() * 0.1));
}

// Emits one building. Returns its footprint AABB.
function emitBuilding(out, rng, district, cx, cz, w, d, h, opts) {
  const floors = floorsForHeight(h);
  const tile = pickTile(district, floors, rng);
  const st = FACADE_TILES[tile];
  const uv = tileUV(tile);
  const col = tint(rng, opts.tint ?? 1);
  const baseY = 0.12; // sidewalk height
  const cy = baseY + h / 2;
  const rot = opts.rot || 0;

  // Four street-facing sides use the facade tile; vertical stretch is bounded.
  const vScale = clamp(floors / st.floors, 0.72, 1.45);
  const vOff = (1 - vScale) * 0.5;
  const sideUV = [uv[0], uv[1] + vOff * (uv[3] - uv[1]), uv[2], uv[1] + (vOff + vScale) * (uv[3] - uv[1])];

  out.facade.box(cx, cy, cz, w, h, d, rot, [sideUV, sideUV, sideUV, sideUV, sideUV, sideUV], col,
    { skip: [false, false, true, true, false, false] });

  // Roof slab + parapet.
  out.roof.box(cx, baseY + h + 0.15, cz, w + 0.4, 0.3, d + 0.4, rot, ROOF_TILE,
    new THREE.Color(district.roof), { skip: [true, true, false, true, true, true] });

  if (out.detail) {
    const p = 0.5;
    const pc = new THREE.Color(district.roof).multiplyScalar(0.85);
    const pw = 0.28;
    out.roof.box(cx, baseY + h + 0.4, cz - d / 2, w + 0.4, 0.8, pw, rot, ROOF_TILE, pc, { skip: [true, true, false, true, true, true] });
    out.roof.box(cx, baseY + h + 0.4, cz + d / 2, w + 0.4, 0.8, pw, rot, ROOF_TILE, pc, { skip: [true, true, false, true, true, true] });
    out.roof.box(cx - w / 2, baseY + h + 0.4, cz, pw, 0.8, d + 0.4, rot, ROOF_TILE, pc, { skip: [true, true, false, true, true, true] });
    out.roof.box(cx + w / 2, baseY + h + 0.4, cz, pw, 0.8, d + 0.4, rot, ROOF_TILE, pc, { skip: [true, true, false, true, true, true] });

    // Rooftop plant: AC units, water tank, antenna.
    const n = 1 + Math.floor(rng() * 3);
    for (let i = 0; i < n; i++) {
      const sx = cx + (rng() - 0.5) * (w - 4), sz = cz + (rng() - 0.5) * (d - 4);
      if (rng() < 0.5) {
        out.roof.box(sx, baseY + h + 0.7, sz, 1.8, 1.1, 1.2, rot, ROOF_TILE, new THREE.Color(0x777b80), {});
      } else {
        out.roof.box(sx, baseY + h + 1.5, sz, 1.6, 2.6, 1.6, rot, ROOF_TILE, new THREE.Color(0x6a5a48), {});
      }
    }
    if (h > 34 && rng() < 0.6) {
      out.roof.box(cx, baseY + h + 5, cz, 0.35, 12, 0.35, 0, ROOF_TILE, new THREE.Color(0x2a2e33), {});
    }
  }

  // Lit windows on the front face (only for near-detail chunks).
  if (out.detail && out.lights && rng() < 0.9) {
    const margin = 0.09, usable = 1 - margin * 2;
    const winWUnit = (usable / st.cols) * (st.type === 'glass' ? 0.92 : 0.6);
    const winHUnit = (usable / st.floors) * (st.type === 'glass' ? 0.9 : 0.58);
    const cos = Math.cos(rot), sin = Math.sin(rot);
    for (let f = 0; f < st.floors; f++) {
      for (let c = 0; c < st.cols; c++) {
        if (rng() > 0.34) continue;
        const u = (margin + c * (usable / st.cols) + usable / st.cols / 2) - 0.5;
        const v = margin + f * (usable / st.floors) + (usable / st.floors) / 2;
        const lx = u * w, ly = v * h, lz = d / 2 + 0.06;
        const wx = cx + lx * cos + lz * sin;
        const wz = cz - lx * sin + lz * cos;
        const wy = baseY + ly;
        const ww = winWUnit * w * 0.92, wh = winHUnit * h * 0.92;
        const warm = rng() < 0.75;
        const cc = warm ? new THREE.Color(1.0, 0.82, 0.55) : new THREE.Color(0.72, 0.86, 1.0);
        const bright = 0.5 + rng() * 0.5;
        cc.multiplyScalar(bright);
        const n = [sin, 0, cos];
        const right = [cos, 0, -sin];
        const a = [wx - right[0] * ww / 2, wy - wh / 2, wz - right[2] * ww / 2];
        const b = [wx + right[0] * ww / 2, wy - wh / 2, wz + right[2] * ww / 2];
        const e = [wx + right[0] * ww / 2, wy + wh / 2, wz + right[2] * ww / 2];
        const dd = [wx - right[0] * ww / 2, wy + wh / 2, wz - right[2] * ww / 2];
        const luv = [[0.02, 0.02], [0.98, 0.02], [0.98, 0.98], [0.02, 0.98]];
        out.lights.quad(a, b, e, dd, n, luv, cc);
      }
    }
  }

  return { minX: cx - w / 2, minZ: cz - d / 2, maxX: cx + w / 2, maxZ: cz + d / 2 };
}

// Choose an interior type based on the district character.
export function interiorTypeFor(district) {
  switch (district.id) {
    case 'shopping': case 'oldtown': return 'shop';
    case 'cbd': case 'financial': return 'office';
    case 'residential': case 'suburban': case 'luxury': return 'apartment';
    case 'entertainment': return 'club';
    case 'university': return 'campus';
    case 'industrial': return 'warehouse';
    case 'harbor': return 'loft';
    case 'airport': return 'hangar';
    default: return 'apartment';
  }
}

// Generates all buildings inside one 80x80 block.
// out: { facade, roof, lights, colliders, doors, detail }
export function generateBlockBuildings(out, rng, district, blockI, blockJ, quality) {
  const P = 96, half = 8;
  const x0 = blockI * P + half, z0 = blockJ * P + half;
  const S = P - half * 2; // 80
  const margin = 5;
  const inner = S - margin * 2;
  const detail = out.detail;

  // Airport district is mostly open tarmac with a few hangars.
  if (district.id === 'airport') {
    if (rng() < 0.55) return;
    const w = 30 + rng() * 34, d = 24 + rng() * 26, h = 8 + rng() * 8;
    const cx = x0 + S / 2 + (rng() - 0.5) * 8, cz = z0 + S / 2 + (rng() - 0.5) * 8;
    const box = emitBuilding(out, rng, district, cx, cz, w, d, h, { tint: 0.95 });
    out.colliders.push(box);
    return;
  }

  // Tall-district single tower vs. subdivided low-rise lots.
  const tall = district.heights[1] > 46;
  if (tall && rng() < 0.72) {
    const w = inner * (0.52 + rng() * 0.26);
    const d = inner * (0.52 + rng() * 0.26);
    const cx = x0 + S / 2 + (rng() - 0.5) * 6;
    const cz = z0 + S / 2 + (rng() - 0.5) * 6;
    const h = district.heights[0] + rng() * (district.heights[1] - district.heights[0]);
    const box = emitBuilding(out, rng, district, cx, cz, w, d, h, {});
    out.colliders.push(box);
    maybeDoor(out, rng, district, cx, cz, w, d, box);
    // plaza filler
    if (detail && rng() < 0.5) {
      const ps = inner * 0.4;
      out.ground.groundQuad(x0 + S / 2, z0 + S / 2, ps, ps, 0.14, [0, 0, 4, 4], new THREE.Color(district.sidewalk));
    }
    return;
  }

  // Subdivide into 1x2, 2x1 or 2x2 lots.
  const layout = rng();
  let lots;
  if (layout < 0.3) lots = [[0, 0, 1, 2]];
  else if (layout < 0.55) lots = [[0, 0, 2, 1]];
  else lots = [[0, 0, 1, 1], [1, 0, 1, 1], [0, 1, 1, 1], [1, 1, 1, 1]];

  for (const [lx, lz, lw, ld] of lots) {
    if (rng() > district.density && lots.length > 1) continue;
    const cw = inner / 2, cd = inner / 2;
    const lotW = lw * cw - 3, lotD = ld * cd - 3;
    if (lotW < 9 || lotD < 9) continue;
    const w = lotW * (0.72 + rng() * 0.26);
    const d = lotD * (0.72 + rng() * 0.26);
    const hMax = district.heights[1];
    const hMin = district.heights[0];
    let h = hMin + rng() * (hMax - hMin);
    // Occasional mid-rise accent.
    if (rng() < 0.08) h = Math.min(hMax, h * 1.9);
    const cx = x0 + margin + lx * cw + cw / 2 + (rng() - 0.5) * 3;
    const cz = z0 + margin + lz * cd + cd / 2 + (rng() - 0.5) * 3;
    const rot = rng() < 0.12 ? Math.PI / 2 : 0;
    const box = emitBuilding(out, rng, district, cx, cz, w, d, h, { rot });
    out.colliders.push(box);
    maybeDoor(out, rng, district, cx, cz, w, d, box, rot);
  }
}

function maybeDoor(out, rng, district, cx, cz, w, d, box, rot = 0) {
  // Only a subset of buildings are enterable; doors face the nearest road.
  if (rng() > 0.34) return;
  const faceSouth = rng() < 0.5;
  const dz = faceSouth ? d / 2 + 0.1 : -d / 2 - 0.1;
  const door = {
    x: cx + dz * 0, z: cz + dz,
    rotY: faceSouth ? 0 : Math.PI,
    type: interiorTypeFor(district),
    district: district.id,
    building: { cx, cz, w, d, h: 0 },
  };
  out.doors.push(door);
}
