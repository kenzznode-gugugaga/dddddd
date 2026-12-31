// Core math / helper utilities shared across every system.

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => (b === a ? 0 : (v - a) / (b - a));
export const smoothstep = (t) => t * t * (3 - 2 * t);
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export function angleLerp(a, b, t) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return a + d * t;
}

// Deterministic seeded RNG (mulberry32) so the city is identical every load.
export function makeRNG(seed = 1337) {
  let s = seed >>> 0;
  const rng = () => {
    s |= 0; s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.range = (a, b) => a + rng() * (b - a);
  rng.int = (a, b) => Math.floor(rng.range(a, b + 1));
  rng.pick = (arr) => arr[Math.floor(rng() * arr.length)];
  rng.chance = (p) => rng() < p;
  rng.sign = () => (rng() < 0.5 ? -1 : 1);
  return rng;
}

export const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const pick = (arr) => arr[(Math.random() * arr.length) | 0];
export const chance = (p) => Math.random() < p;

export function formatMoney(n) {
  const neg = n < 0;
  const s = Math.abs(Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (neg ? '-$' : '$') + s;
}

export function formatTime(minutes) {
  const m = ((Math.floor(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60), mm = m % 60;
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function pad2(n) { return String(n).padStart(2, '0'); }

// Tiny event emitter.
export class Emitter {
  constructor() { this._h = new Map(); }
  on(k, f) { (this._h.get(k) || this._h.set(k, []).get(k)).push(f); return () => this.off(k, f); }
  off(k, f) { const a = this._h.get(k); if (a) { const i = a.indexOf(f); if (i >= 0) a.splice(i, 1); } }
  emit(k, ...args) { const a = this._h.get(k); if (a) for (const f of a.slice()) f(...args); }
}

// Generic object pool.
export class Pool {
  constructor(factory, reset, size = 32) {
    this.factory = factory; this.reset = reset; this.free = [];
    for (let i = 0; i < size; i++) this.free.push(factory());
  }
  get() { return this.free.length ? this.free.pop() : this.factory(); }
  put(o) { if (this.reset) this.reset(o); this.free.push(o); }
}

// Spatial hash for static AABB colliders.
export class SpatialHash {
  constructor(cell = 24) { this.cell = cell; this.map = new Map(); this._q = []; }
  key(cx, cz) { return cx + ':' + cz; }
  insert(box) {
    const c = this.cell;
    const x0 = Math.floor(box.minX / c), x1 = Math.floor(box.maxX / c);
    const z0 = Math.floor(box.minZ / c), z1 = Math.floor(box.maxZ / c);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const k = this.key(x, z);
      let a = this.map.get(k);
      if (!a) { a = []; this.map.set(k, a); }
      a.push(box);
    }
  }
  remove(box) {
    const c = this.cell;
    const x0 = Math.floor(box.minX / c), x1 = Math.floor(box.maxX / c);
    const z0 = Math.floor(box.minZ / c), z1 = Math.floor(box.maxZ / c);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const a = this.map.get(this.key(x, z));
      if (a) { const i = a.indexOf(box); if (i >= 0) a.splice(i, 1); }
    }
  }
  query(minX, minZ, maxX, maxZ, out) {
    out.length = 0; const c = this.cell;
    const x0 = Math.floor(minX / c), x1 = Math.floor(maxX / c);
    const z0 = Math.floor(minZ / c), z1 = Math.floor(maxZ / c);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const a = this.map.get(this.key(x, z));
      if (a) for (const b of a) if (out.indexOf(b) < 0) out.push(b);
    }
    return out;
  }
}

// Circle vs AABB resolution. Returns {nx, nz, depth} or null.
export function circleVsAABB(px, pz, r, b) {
  const cx = clamp(px, b.minX, b.maxX);
  const cz = clamp(pz, b.minZ, b.maxZ);
  const dx = px - cx, dz = pz - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return null;
  if (d2 > 1e-8) {
    const d = Math.sqrt(d2);
    return { nx: dx / d, nz: dz / d, depth: r - d };
  }
  // Center inside box: push out along the shallowest axis.
  const l = px - b.minX, rr = b.maxX - px, t = pz - b.minZ, bb = b.maxZ - pz;
  const m = Math.min(l, rr, t, bb);
  if (m === l) return { nx: -1, nz: 0, depth: l + r };
  if (m === rr) return { nx: 1, nz: 0, depth: rr + r };
  if (m === t) return { nx: 0, nz: -1, depth: t + r };
  return { nx: 0, nz: 1, depth: bb + r };
}

export function aabb(minX, minZ, maxX, maxZ, extra = null) {
  return Object.assign({ minX, minZ, maxX, maxZ }, extra || {});
}

export function rectsOverlap(a, b) {
  return a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
}

export const dist2 = (ax, az, bx, bz) => { const dx = ax - bx, dz = az - bz; return dx * dx + dz * dz; };

// Weighted choice helper.
export function weighted(rng, entries) {
  let total = 0;
  for (const e of entries) total += e[1];
  let r = rng() * total;
  for (const e of entries) { r -= e[1]; if (r <= 0) return e[0]; }
  return entries[entries.length - 1][0];
}

export function hsl(h, s, l) {
  return `hsl(${((h % 360) + 360) % 360},${clamp(s, 0, 100)}%,${clamp(l, 0, 100)}%)`;
}

// Canvas helper for procedural textures.
export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function canvasTexture(canvas, { srgb = true, repeat = null, aniso = 4 } = {}) {
  // Local import avoidance: caller passes THREE texture created elsewhere.
  return { canvas, srgb, repeat, aniso };
}

export function el(id) { return document.getElementById(id); }

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function debounce(fn, ms) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

// Distance-based fog colour blending helpers are in weather; here we keep math only.
export function moveToward(v, target, maxDelta) {
  const d = target - v;
  if (Math.abs(d) <= maxDelta) return target;
  return v + Math.sign(d) * maxDelta;
}
