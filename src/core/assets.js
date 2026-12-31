// Procedural texture + material factory and a low-level geometry bucket.
// Everything visual is generated at runtime: no external art assets ship with the game.
import * as THREE from 'three';
import { makeRNG, clamp } from './utils.js';

const TEX_SIZE = 1024;      // facade atlas
const TILE = 256;           // 4x4 tiles
const ATLAS_TILES = 4;

/* ------------------------------------------------------------------ *
 *  Canvas helpers
 * ------------------------------------------------------------------ */
function cnv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function noiseOverlay(ctx, w, h, amount, alpha = 0.06, seed = 1) {
  const rng = makeRNG(seed);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rng() - 0.5) * 255 * amount;
    d[i] = clamp(d[i] + n, 0, 255);
    d[i + 1] = clamp(d[i + 1] + n, 0, 255);
    d[i + 2] = clamp(d[i + 2] + n, 0, 255);
    d[i + 3] = 255 * alpha + d[i + 3] * (1 - alpha);
  }
  ctx.putImageData(img, 0, 0);
}

function texFromCanvas(canvas, { repeat = false, srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

/* ------------------------------------------------------------------ *
 *  Facade atlas
 * ------------------------------------------------------------------ */
// Tile descriptors. Each entry draws one 256x256 facade swatch.
const FACADE_STYLES = [
  { key: 'glassTower', base: '#5b6b7a', win: '#9fc4d8', frame: '#2b333b', floors: 8, cols: 5, type: 'glass' },
  { key: 'glassDark', base: '#333c46', win: '#7fa8bd', frame: '#1a2027', floors: 8, cols: 4, type: 'glass' },
  { key: 'concretePanel', base: '#9aa0a4', win: '#4a545c', frame: '#6d747a', floors: 6, cols: 5, type: 'panel' },
  { key: 'brickRed', base: '#8a4a3a', win: '#cfd8dc', frame: '#e8e2d6', floors: 6, cols: 4, type: 'brick' },
  { key: 'brickCream', base: '#c3a98a', win: '#dfe7ea', frame: '#f2ece0', floors: 5, cols: 4, type: 'brick' },
  { key: 'brickBrown', base: '#6b4a38', win: '#c8d4d8', frame: '#ddd5c6', floors: 6, cols: 4, type: 'brick' },
  { key: 'stoneClassic', base: '#cbbfa4', win: '#8fa6b2', frame: '#f4efe2', floors: 5, cols: 4, type: 'stone' },
  { key: 'plasterWhite', base: '#dedbd2', win: '#9fb4bd', frame: '#f6f4ee', floors: 5, cols: 4, type: 'plaster' },
  { key: 'industrial', base: '#7d8388', win: '#b9c6cc', frame: '#3d4247', floors: 3, cols: 6, type: 'industrial' },
  { key: 'shopfront', base: '#a89a86', win: '#cfe0e6', frame: '#2f3a41', floors: 5, cols: 5, type: 'shop' },
  { key: 'luxuryMarble', base: '#cfc7b4', win: '#a8c8d8', frame: '#8d8574', floors: 7, cols: 4, type: 'stone', balcony: true },
  { key: 'university', base: '#a98f6f', win: '#c6d6dc', frame: '#efe8d8', floors: 4, cols: 6, type: 'stone' },
  { key: 'siding', base: '#b6c0c6', win: '#e8f0f2', frame: '#f2f4f4', floors: 2, cols: 3, type: 'siding' },
  { key: 'officeGrid', base: '#5f6d78', win: '#a9c6d6', frame: '#2c343b', floors: 7, cols: 6, type: 'glass' },
  { key: 'brutalist', base: '#8d8a83', win: '#5b6066', frame: '#6f6c66', floors: 6, cols: 4, type: 'panel' },
  { key: 'hotel', base: '#b9a48c', win: '#cfe0e8', frame: '#f0e8da', floors: 8, cols: 5, type: 'brick', balcony: true },
];

function shade(hex, f) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return `#${c.getHexString()}`;
}

function drawFacade(ctx, ox, oy, s, st, rng) {
  const { base, win, frame, floors, cols, type } = st;
  ctx.fillStyle = base;
  ctx.fillRect(ox, oy, s, s);

  // Base surface variation.
  if (type === 'brick') {
    ctx.strokeStyle = 'rgba(0,0,0,.16)';
    ctx.lineWidth = 1;
    const bh = s / (floors * 4);
    for (let y = 0; y < s; y += bh) {
      ctx.beginPath(); ctx.moveTo(ox, oy + y); ctx.lineTo(ox + s, oy + y); ctx.stroke();
      const off = (Math.floor(y / bh) % 2) * (s / cols / 2);
      for (let x = off; x < s; x += s / cols) {
        ctx.beginPath(); ctx.moveTo(ox + x, oy + y); ctx.lineTo(ox + x, oy + y + bh); ctx.stroke();
      }
    }
  } else if (type === 'stone') {
    ctx.strokeStyle = 'rgba(0,0,0,.10)';
    ctx.lineWidth = 2;
    const bh = s / floors;
    for (let y = 0; y < s; y += bh) { ctx.beginPath(); ctx.moveTo(ox, oy + y); ctx.lineTo(ox + s, oy + y); ctx.stroke(); }
    // quoins
    ctx.fillStyle = 'rgba(255,255,255,.10)';
    ctx.fillRect(ox, oy, s * 0.05, s);
    ctx.fillRect(ox + s * 0.95, oy, s * 0.05, s);
  } else if (type === 'industrial') {
    ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 3;
    for (let x = 0; x < s; x += s / 16) { ctx.beginPath(); ctx.moveTo(ox + x, oy); ctx.lineTo(ox + x, oy + s); ctx.stroke(); }
  } else if (type === 'glass') {
    const g = ctx.createLinearGradient(ox, oy, ox + s, oy + s);
    g.addColorStop(0, 'rgba(255,255,255,.18)');
    g.addColorStop(0.5, 'rgba(0,0,0,.05)');
    g.addColorStop(1, 'rgba(255,255,255,.10)');
    ctx.fillStyle = g; ctx.fillRect(ox, oy, s, s);
  } else if (type === 'siding') {
    ctx.strokeStyle = 'rgba(0,0,0,.14)'; ctx.lineWidth = 2;
    for (let y = 0; y < s; y += s / 12) { ctx.beginPath(); ctx.moveTo(ox, oy + y); ctx.lineTo(ox + s, oy + y); ctx.stroke(); }
  }

  const margin = s * 0.09;
  const usableW = s - margin * 2;
  const floorH = (s - margin * 2) / floors;
  const winW = (usableW / cols) * (type === 'glass' ? 0.92 : 0.6);
  const winH = floorH * (type === 'glass' ? 0.9 : 0.58);

  for (let f = 0; f < floors; f++) {
    const cy = oy + margin + f * floorH + floorH / 2;
    for (let c = 0; c < cols; c++) {
      const cx = ox + margin + c * (usableW / cols) + (usableW / cols) / 2;
      const x = cx - winW / 2, y = cy - winH / 2;
      // frame
      ctx.fillStyle = frame;
      ctx.fillRect(x - 2, y - 2, winW + 4, winH + 4);
      // glass with a diagonal reflection
      const gg = ctx.createLinearGradient(x, y, x + winW, y + winH);
      gg.addColorStop(0, shade(win, 1.15));
      gg.addColorStop(0.5, shade(win, 0.75));
      gg.addColorStop(1, shade(win, 1.05));
      ctx.fillStyle = gg;
      ctx.fillRect(x, y, winW, winH);
      if (type === 'glass') {
        ctx.fillStyle = 'rgba(255,255,255,.20)';
        ctx.beginPath();
        ctx.moveTo(x, y + winH); ctx.lineTo(x + winW * 0.42, y); ctx.lineTo(x + winW * 0.66, y); ctx.lineTo(x + winW * 0.24, y + winH);
        ctx.closePath(); ctx.fill();
      }
      // mullions
      ctx.strokeStyle = frame; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx, y); ctx.lineTo(cx, y + winH); ctx.stroke();
      // sill
      ctx.fillStyle = shade(frame, 1.2);
      ctx.fillRect(x - 3, y + winH + 2, winW + 6, 2.5);
      // balcony railing
      if (st.balcony && f > 0) {
        ctx.fillStyle = 'rgba(20,24,28,.75)';
        ctx.fillRect(x - 6, y + winH + 5, winW + 12, floorH * 0.16);
        ctx.fillStyle = 'rgba(255,255,255,.14)';
        ctx.fillRect(x - 6, y + winH + 5, winW + 12, 1.5);
      }
    }
  }

  // Ground-floor shopfront band.
  if (type === 'shop') {
    const bandH = s * 0.2;
    ctx.fillStyle = 'rgba(20,26,32,.92)';
    ctx.fillRect(ox, oy + s - bandH, s, bandH);
    ctx.fillStyle = 'rgba(240,220,160,.85)';
    for (let c = 0; c < cols; c++) {
      const cx = ox + margin + c * (usableW / cols) + (usableW / cols) / 2;
      ctx.fillRect(cx - winW * 0.7, oy + s - bandH * 0.72, winW * 1.4, bandH * 0.5);
    }
    ctx.fillStyle = shade(base, 0.7);
    ctx.fillRect(ox, oy + s - bandH - 6, s, 6);
  }

  // Grime / weathering streaks.
  ctx.fillStyle = 'rgba(0,0,0,.10)';
  for (let i = 0; i < 10; i++) {
    const x = ox + rng() * s, w = 2 + rng() * 8, h = s * (0.1 + rng() * 0.4);
    ctx.fillRect(x, oy + rng() * s * 0.5, w, h);
  }
  noiseOverlay(ctx, s, s, 0.10, 0.16, 7);
}

function buildFacadeAtlas() {
  const c = cnv(TEX_SIZE, TEX_SIZE);
  const ctx = c.getContext('2d');
  const rng = makeRNG(90210);
  ctx.fillStyle = '#20242a'; ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  FACADE_STYLES.forEach((st, i) => {
    const col = i % ATLAS_TILES, row = Math.floor(i / ATLAS_TILES);
    drawFacade(ctx, col * TILE, row * TILE, TILE, st, rng);
  });
  return texFromCanvas(c, { srgb: true, aniso: 8 });
}

// Small white-ish atlas used by emissive window lights.
function buildLightsAtlas() {
  const c = cnv(256, 256);
  const ctx = c.getContext('2d');
  const rng = makeRNG(55);
  for (let i = 0; i < 16; i++) {
    const x = (i % 4) * 64, y = Math.floor(i / 4) * 64;
    const g = ctx.createRadialGradient(x + 32, y + 32, 2, x + 32, y + 32, 34);
    g.addColorStop(0, 'rgba(255,240,210,1)');
    g.addColorStop(1, 'rgba(255,210,150,.15)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, 64, 64);
  }
  noiseOverlay(ctx, 256, 256, 0.05, 0.1, 3);
  return texFromCanvas(c, { srgb: true });
}

/* ------------------------------------------------------------------ *
 *  Ground / road textures
 * ------------------------------------------------------------------ */
function asphaltTexture() {
  const s = 512, c = cnv(s, s), ctx = c.getContext('2d');
  const rng = makeRNG(4242);
  ctx.fillStyle = '#2a2d31'; ctx.fillRect(0, 0, s, s);
  noiseOverlay(ctx, s, s, 0.35, 0.9, 11);
  // aggregate speckle
  for (let i = 0; i < 9000; i++) {
    const v = rng() * 60;
    ctx.fillStyle = `rgba(${150 + v},${150 + v},${150 + v},${0.05 + rng() * 0.12})`;
    ctx.fillRect(rng() * s, rng() * s, 1 + rng() * 2, 1 + rng() * 2);
  }
  // cracks
  ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1;
  for (let i = 0; i < 12; i++) {
    ctx.beginPath();
    let x = rng() * s, y = rng() * s;
    ctx.moveTo(x, y);
    for (let j = 0; j < 8; j++) { x += (rng() - 0.5) * 70; y += (rng() - 0.5) * 70; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  // patches
  ctx.fillStyle = 'rgba(0,0,0,.18)';
  for (let i = 0; i < 5; i++) ctx.fillRect(rng() * s, rng() * s, 40 + rng() * 90, 25 + rng() * 60);
  const t = texFromCanvas(c, { repeat: true, aniso: 8 });
  return t;
}

function sidewalkTexture() {
  const s = 512, c = cnv(s, s), ctx = c.getContext('2d');
  const rng = makeRNG(777);
  ctx.fillStyle = '#7e8286'; ctx.fillRect(0, 0, s, s);
  noiseOverlay(ctx, s, s, 0.22, 0.85, 5);
  ctx.strokeStyle = 'rgba(0,0,0,.30)'; ctx.lineWidth = 3;
  const step = s / 4;
  for (let i = 0; i <= 4; i++) {
    ctx.beginPath(); ctx.moveTo(i * step, 0); ctx.lineTo(i * step, s); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i * step); ctx.lineTo(s, i * step); ctx.stroke();
  }
  for (let i = 0; i < 2500; i++) {
    const v = rng() * 50;
    ctx.fillStyle = `rgba(${120 + v},${120 + v},${120 + v},.12)`;
    ctx.fillRect(rng() * s, rng() * s, 2, 2);
  }
  return texFromCanvas(c, { repeat: true });
}

function grassTexture() {
  const s = 512, c = cnv(s, s), ctx = c.getContext('2d');
  const rng = makeRNG(31337);
  ctx.fillStyle = '#3d5a2c'; ctx.fillRect(0, 0, s, s);
  for (let i = 0; i < 14000; i++) {
    const g = 90 + rng() * 80;
    ctx.fillStyle = `rgba(${g * 0.55},${g},${g * 0.4},${0.12 + rng() * 0.25})`;
    ctx.fillRect(rng() * s, rng() * s, 1 + rng() * 2, 2 + rng() * 5);
  }
  noiseOverlay(ctx, s, s, 0.18, 0.5, 9);
  return texFromCanvas(c, { repeat: true });
}

function roofTexture() {
  const s = 256, c = cnv(s, s), ctx = c.getContext('2d');
  const rng = makeRNG(808);
  ctx.fillStyle = '#4a4a4c'; ctx.fillRect(0, 0, s, s);
  noiseOverlay(ctx, s, s, 0.4, 0.9, 13);
  for (let i = 0; i < 1500; i++) {
    const v = 60 + rng() * 40;
    ctx.fillStyle = `rgba(${v},${v},${v},.5)`;
    ctx.fillRect(rng() * s, rng() * s, 2, 2);
  }
  return texFromCanvas(c, { repeat: true });
}

function metalTexture() {
  const s = 256, c = cnv(s, s), ctx = c.getContext('2d');
  const rng = makeRNG(606);
  ctx.fillStyle = '#8b9096'; ctx.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 3) {
    ctx.fillStyle = `rgba(255,255,255,${0.02 + rng() * 0.05})`;
    ctx.fillRect(0, y, s, 1);
  }
  noiseOverlay(ctx, s, s, 0.2, 0.7, 17);
  return texFromCanvas(c, { repeat: true });
}

/* ------------------------------------------------------------------ *
 *  Geometry bucket
 * ------------------------------------------------------------------ */
const FACE_NORMALS = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
];

export class GeomBucket {
  constructor() {
    this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = []; this.v = 0;
  }
  get empty() { return this.v === 0; }

  quad(a, b, c, d, n, uvs, color) {
    const p = this.pos, u = this.uv, cl = this.col, no = this.nor;
    p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
    for (let i = 0; i < 4; i++) { no.push(n[0], n[1], n[2]); cl.push(color.r, color.g, color.b); }
    u.push(uvs[0][0], uvs[0][1], uvs[1][0], uvs[1][1], uvs[2][0], uvs[2][1], uvs[3][0], uvs[3][1]);
    const v = this.v;
    this.idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
    this.v += 4;
  }

  // uvFaces: array of 6 rects [u0,v0,u1,v1] matching FACE_NORMALS order, or a single rect.
  box(cx, cy, cz, sx, sy, sz, rotY, uvFaces, color, opts = {}) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const cos = Math.cos(rotY), sin = Math.sin(rotY);
    const c = new THREE.Color(color);
    const local = [
      [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [hx, -hy, hz],   // +X
      [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [-hx, -hy, -hz], // -X
      [-hx, hy, -hz], [hx, hy, -hz], [hx, hy, hz], [-hx, hy, hz],   // +Y
      [-hx, -hy, hz], [hx, -hy, hz], [hx, -hy, -hz], [-hx, -hy, -hz], // -Y
      [-hx, -hy, hz], [-hx, hy, hz], [hx, hy, hz], [hx, -hy, hz],   // +Z
      [hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz], [-hx, -hy, -hz], // -Z
    ];
    const faceVerts = [[0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15], [16, 17, 18, 19], [20, 21, 22, 23]];
    const quadUV = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const skip = opts.skip || [false, false, false, true, false, false];
    for (let f = 0; f < 6; f++) {
      if (skip[f]) continue;
      let rect;
      if (Array.isArray(uvFaces[0])) {
        // Per-face rects; tolerate short arrays (e.g. 4 side rects for faces 0,1,4,5).
        rect = uvFaces[f] !== undefined ? uvFaces[f] : uvFaces[uvFaces.length - 1];
      } else {
        rect = uvFaces;
      }
      const ids = faceVerts[f];
      const n = FACE_NORMALS[f];
      const rn = [n[0] * cos + n[2] * sin, n[1], -n[0] * sin + n[2] * cos];
      const uvs = quadUV.map(([a, b]) => [rect[0] + a * (rect[2] - rect[0]), rect[1] + b * (rect[3] - rect[1])]);
      const pts = ids.map((i) => {
        const p = local[i];
        return [cx + p[0] * cos + p[2] * sin, cy + p[1], cz - p[0] * sin + p[2] * cos];
      });
      this.quad(pts[0], pts[1], pts[2], pts[3], rn, uvs, c);
    }
  }

  // Flat quad on the ground plane (XZ) at height y, with UV in world units / scale.
  groundQuad(cx, cz, w, d, y, uvRect, color) {
    const hw = w / 2, hd = d / 2;
    const uvs = [[uvRect[0], uvRect[1]], [uvRect[2], uvRect[1]], [uvRect[2], uvRect[3]], [uvRect[0], uvRect[3]]];
    const c = new THREE.Color(color);
    this.quad(
      [cx - hw, y, cz - hd], [cx + hw, y, cz - hd], [cx + hw, y, cz + hd], [cx - hw, y, cz + hd],
      [0, 1, 0], uvs, c
    );
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/* ------------------------------------------------------------------ *
 *  Materials
 * ------------------------------------------------------------------ */
export class Materials {
  constructor() {
    const facadeAtlas = buildFacadeAtlas();
    this.facadeAtlas = facadeAtlas;
    this.facade = new THREE.MeshStandardMaterial({
      map: facadeAtlas, vertexColors: true, roughness: 0.86, metalness: 0.06,
    });
    this.lightsAtlas = buildLightsAtlas();
    this.windowLights = new THREE.MeshBasicMaterial({
      map: this.lightsAtlas, vertexColors: true, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this.road = new THREE.MeshStandardMaterial({ map: asphaltTexture(), vertexColors: true, roughness: 0.94, metalness: 0.0 });
    this.sidewalk = new THREE.MeshStandardMaterial({ map: sidewalkTexture(), vertexColors: true, roughness: 0.9 });
    this.grass = new THREE.MeshStandardMaterial({ map: grassTexture(), vertexColors: true, roughness: 1.0 });
    this.roof = new THREE.MeshStandardMaterial({ map: roofTexture(), vertexColors: true, roughness: 0.95 });
    this.metal = new THREE.MeshStandardMaterial({ map: metalTexture(), vertexColors: true, roughness: 0.55, metalness: 0.6 });
    this.marking = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.glass = new THREE.MeshStandardMaterial({
      color: 0x9fc8dc, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.32,
      envMapIntensity: 1.4, side: THREE.DoubleSide,
    });
    this.dark = new THREE.MeshStandardMaterial({ color: 0x14181d, roughness: 0.7, metalness: 0.2 });
    this.interior = new THREE.MeshStandardMaterial({ color: 0xcfc8b8, roughness: 0.92 });
    this.interiorFloor = new THREE.MeshStandardMaterial({ color: 0x6b5340, roughness: 0.6 });
    this.interiorWall = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.9 });
    this.water = new THREE.MeshStandardMaterial({
      color: 0x12384a, roughness: 0.12, metalness: 0.35, transparent: true, opacity: 0.9,
    });
    this.vehiclePaint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.55 });
    this.vehicleGlass = new THREE.MeshStandardMaterial({ color: 0x9fc8dc, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.4 });
    this.tyre = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.92 });
    this.skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
    this.cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    this.hair = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
    this.prop = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.1 });
    this.leaf = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1.0 });
    this.bark = new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: 1.0 });
    this.all = [this.facade, this.road, this.sidewalk, this.grass, this.roof, this.metal, this.marking,
      this.glass, this.dark, this.interior, this.interiorFloor, this.interiorWall, this.water,
      this.vehiclePaint, this.vehicleGlass, this.tyre, this.skin, this.cloth, this.hair, this.prop, this.leaf];
  }

  // Weather reactivity: wet surfaces get darker + glossier.
  setWetness(w) {
    this.road.roughness = 0.94 - w * 0.55;
    this.road.envMapIntensity = 0.4 + w * 1.6;
    this.sidewalk.roughness = 0.9 - w * 0.4;
    this.facade.roughness = 0.86 - w * 0.2;
  }

  setNight(f) {
    this.windowLights.opacity = f;
  }

  setSeason(tint, leafColor) {
    if (leafColor) this.leaf.color.set(leafColor);
    this.grass.color.set(tint);
  }

  dispose() {
    for (const m of this.all) { if (m.map) m.map.dispose(); m.dispose(); }
    this.facadeAtlas.dispose(); this.lightsAtlas.dispose();
  }
}

export const FACADE_TILES = FACADE_STYLES;
export const ATLAS_COLS = ATLAS_TILES;
export function tileUV(i) {
  const col = i % ATLAS_COLS, row = Math.floor(i / ATLAS_COLS);
  const w = 1 / ATLAS_COLS;
  return [col * w, row * w, (col + 1) * w, (row + 1) * w];
}
