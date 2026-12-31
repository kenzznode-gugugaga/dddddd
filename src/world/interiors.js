// Interior streaming. Interiors are modular rooms built once per type, cached, and
// parked 200 m below the city at the entered doorway's XZ. Only the active interior
// is in the scene graph, so interiors cost nothing until entered.
import * as THREE from 'three';
import { GeomBucket } from '../core/assets.js';
import { makeRNG } from '../core/utils.js';

export const FLOOR_Y = -200;

const UV = [0, 0, 1, 1];
const C = (h) => new THREE.Color(h);

class RoomBuckets {
  constructor(mats) {
    this.mats = mats;
    this.floor = new GeomBucket();
    this.wall = new GeomBucket();
    this.prop = new GeomBucket();
    this.light = new GeomBucket();
    this.colliders = [];
    this.interactables = [];
    this.group = new THREE.Group();
    this.built = false;
  }
  build() {
    if (this.built) return;
    this.built = true;
    const add = (bucket, mat, shadows) => {
      if (bucket.empty) return;
      const m = new THREE.Mesh(bucket.build(), mat);
      m.castShadow = shadows; m.receiveShadow = true;
      this.group.add(m);
    };
    add(this.floor, this.mats.interiorFloor, false);
    add(this.wall, this.mats.interiorWall, false);
    add(this.prop, this.mats.prop, true);
    // emissive ceiling panels
    if (!this.light.empty) {
      const m = new THREE.Mesh(this.light.build(), this.mats.windowLights);
      m.material = this.mats.windowLights;
      this.group.add(m);
    }
  }
}

function wall(b, x, y, z, sx, sy, sz, col = 0xd8d2c4) {
  b.wall.box(x, y, z, sx, sy, sz, 0, UV, C(col), { skip: [true, true, true, true, false, false] });
}

function roomBase(b, w, d, h, opts = {}) {
  const col = opts.wallColor ?? 0xd8d2c4;
  // floor
  b.floor.groundQuad(0, 0, w, d, 0, [0, 0, w / 4, d / 4], C(opts.floorColor ?? 0x6b5340));
  // ceiling (faces down)
  const y = h;
  const a = [-w / 2, y, -d / 2], c2 = [w / 2, y, -d / 2], e = [w / 2, y, d / 2], f = [-w / 2, y, d / 2];
  b.wall.quad(a, c2, e, f, [0, -1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], C(0xcfc9bb));
  // walls
  const t = 0.25;
  wall(b, 0, h / 2, -d / 2, w, h, t, col);              // back
  wall(b, -w / 2, h / 2, 0, t, h, d, col);              // left
  wall(b, w / 2, h / 2, 0, t, h, d, col);               // right
  // front with door gap
  const gap = 0.85;
  const segW = (w - gap * 2) / 2;
  wall(b, -(gap + segW / 2), h / 2, d / 2, segW, h, t, col);
  wall(b, (gap + segW / 2), h / 2, d / 2, segW, h, t, col);
  wall(b, 0, h - 0.5, d / 2, gap * 2, 1.0, t, col);     // lintel
  // colliders (y range restricted to this interior)
  const y0 = FLOOR_Y - 4, y1 = FLOOR_Y + h + 4;
  const col_ = (minX, minZ, maxX, maxZ) => b.colliders.push({ minX, minZ, maxX, maxZ, y0, y1, tag: 'interior' });
  col_(-w / 2 - 1, -d / 2 - 1, w / 2 + 1, -d / 2 + 0.2);
  col_(-w / 2 - 1, -d / 2, -w / 2 + 0.2, d / 2 + 1);
  col_(w / 2 - 0.2, -d / 2, w / 2 + 1, d / 2 + 1);
  col_(-w / 2 - 1, d / 2 - 0.2, -(gap - 0.1), d / 2 + 1);
  col_(gap - 0.1, d / 2 - 0.2, w / 2 + 1, d / 2 + 1);
}

function ceilLight(b, x, z, w = 1.6, d = 0.8, color = 0xfff0d0) {
  b.light.box(x, 3.18, z, w, 0.08, d, 0, UV, C(color), { skip: [true, true, true, true, true, false] });
}

function shelf(b, x, z, rot, len = 2.4) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const put = (lx, ly, lz, sx, sy, sz, col) => {
    b.prop.box(x + lx * cos + lz * sin, ly, z - lx * sin + lz * cos, sx, sy, sz, rot, UV, C(col), {});
  };
  put(0, 0.9, 0, len, 1.8, 0.5, 0x7a6248);
  put(-len / 2 + 0.1, 0.9, 0, 0.1, 1.8, 0.5, 0x5a4838);
  put(len / 2 - 0.1, 0.9, 0, 0.1, 1.8, 0.5, 0x5a4838);
  for (let i = 0; i < 4; i++) put((i - 1.5) * len / 4, 1.35, 0.02, len / 5, 0.7, 0.42, [0xb84a30, 0x3a6ea8, 0x3f8a4a, 0xc8a03a][i % 4]);
  b.colliders.push({ minX: x - len / 2, minZ: z - 0.4, maxX: x + len / 2, maxZ: z + 0.4, y0: FLOOR_Y - 4, y1: FLOOR_Y + 5, tag: 'interior' });
}

function table(b, x, z, w = 1.6, d = 0.9, h = 0.78, col = 0x6b4f36) {
  b.prop.box(x, h, z, w, 0.07, d, 0, UV, C(col), {});
  const lx = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  for (const [sx, sz] of lx) b.prop.box(x + sx * (w / 2 - 0.08), h / 2, z + sz * (d / 2 - 0.08), 0.08, h, 0.08, 0, UV, C(0x4a3828), {});
  b.colliders.push({ minX: x - w / 2, minZ: z - d / 2, maxX: x + w / 2, maxZ: z + d / 2, y0: FLOOR_Y - 4, y1: FLOOR_Y + 5, tag: 'interior' });
}

function chair(b, x, z, rot) {
  b.prop.box(x, 0.45, z, 0.45, 0.06, 0.45, rot, UV, C(0x8a4a3a), {});
  const bx = x - Math.sin(rot) * 0.22, bz = z - Math.cos(rot) * 0.22;
  b.prop.box(bx, 0.7, bz, 0.45, 0.5, 0.06, rot, UV, C(0x8a4a3a), {});
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    b.prop.box(x + sx * 0.18, 0.22, z + sz * 0.18, 0.05, 0.44, 0.05, rot, UV, C(0x3a2e24), {});
  }
}

function sofa(b, x, z, rot, len = 2.2) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const put = (lx, ly, lz, sx, sy, sz, col) => {
    b.prop.box(x + lx * cos + lz * sin, ly, z - lx * sin + lz * cos, sx, sy, sz, rot, UV, C(col), {});
  };
  put(0, 0.3, 0, len, 0.4, 0.9, 0x3f5a78);
  put(0, 0.68, -0.38, len, 0.55, 0.2, 0x35506a);
  put(-len / 2 + 0.12, 0.55, 0, 0.24, 0.5, 0.9, 0x35506a);
  put(len / 2 - 0.12, 0.55, 0, 0.24, 0.5, 0.9, 0x35506a);
  b.colliders.push({ minX: x - len / 2, minZ: z - 0.5, maxX: x + len / 2, maxZ: z + 0.5, y0: FLOOR_Y - 4, y1: FLOOR_Y + 5, tag: 'interior' });
}

function bed(b, x, z, rot = 0) {
  b.prop.box(x, 0.3, z, 1.6, 0.35, 2.2, rot, UV, C(0x7a5a40), {});
  b.prop.box(x, 0.55, z, 1.5, 0.16, 2.1, rot, UV, C(0xd8d2c4), {});
  b.prop.box(x, 0.66, z - 0.75, 1.4, 0.12, 0.5, rot, UV, C(0xeeeee8), {});
  b.colliders.push({ minX: x - 0.9, minZ: z - 1.2, maxX: x + 0.9, maxZ: z + 1.2, y0: FLOOR_Y - 4, y1: FLOOR_Y + 5, tag: 'interior' });
  return { x, z: z + 1.5, type: 'bed', label: 'Rest (8h)' };
}

function counter(b, x, z, rot, len = 3) {
  b.prop.box(x, 0.55, z, len, 1.1, 0.7, rot, UV, C(0x5a4636), {});
  b.prop.box(x, 1.14, z, len + 0.2, 0.07, 0.85, rot, UV, C(0x8a6a48), {});
  b.colliders.push({ minX: x - len / 2, minZ: z - 0.5, maxX: x + len / 2, maxZ: z + 0.5, y0: FLOOR_Y - 4, y1: FLOOR_Y + 5, tag: 'interior' });
  return { x: x + Math.sin(rot) * 1.2, z: z + Math.cos(rot) * 1.2, type: 'shop', label: 'Browse store' };
}

function plant(b, x, z) {
  b.prop.box(x, 0.25, z, 0.5, 0.5, 0.5, 0, UV, C(0xa8562e), {});
  b.prop.box(x, 0.85, z, 0.7, 0.7, 0.7, 0, UV, C(0x3f6b32), {});
}

function tv(b, x, z, rot) {
  b.prop.box(x, 0.5, z, 1.4, 0.9, 0.4, rot, UV, C(0x2a2e33), {});
  const sx = x + Math.sin(rot) * 0.25, sz = z + Math.cos(rot) * 0.25;
  b.light.box(sx, 1.5, sz, 1.5, 0.85, 0.06, rot, UV, C(0x8fd0ff), { skip: [true, true, true, true, false, true] });
}

function desk(b, x, z, rot) {
  b.prop.box(x, 0.75, z, 1.5, 0.06, 0.7, rot, UV, C(0x9a7a55), {});
  const cos = Math.cos(rot), sin = Math.sin(rot);
  for (const s of [-1, 1]) {
    b.prop.box(x + s * 0.65 * cos, 0.37, z - s * 0.65 * sin, 0.06, 0.74, 0.6, rot, UV, C(0x6a5238), {});
  }
  b.light.box(x, 1.15, z, 0.5, 0.35, 0.05, rot, UV, C(0xbfe0ff), { skip: [true, true, true, true, false, true] });
  b.colliders.push({ minX: x - 0.8, minZ: z - 0.4, maxX: x + 0.8, maxZ: z + 0.4, y0: FLOOR_Y - 4, y1: FLOOR_Y + 5, tag: 'interior' });
}

function barCounter(b, x, z, len) {
  b.prop.box(x, 0.6, z, len, 1.2, 0.8, 0, UV, C(0x3a2a20), {});
  b.prop.box(x, 1.24, z, len + 0.2, 0.08, 0.95, 0, UV, C(0x6a4a30), {});
  for (let i = 0; i < len; i++) {
    b.light.box(x - len / 2 + 0.6 + i * 1.1, 1.7, z - 0.3, 0.12, 0.5, 0.12, 0, UV, C([0xff4a6a, 0x4aff8a, 0x4a9aff][i % 3]), {});
  }
  b.colliders.push({ minX: x - len / 2, minZ: z - 0.5, maxX: x + len / 2, maxZ: z + 0.5, y0: FLOOR_Y - 4, y1: FLOOR_Y + 5, tag: 'interior' });
}

function speaker(b, x, z) {
  b.prop.box(x, 0.8, z, 0.7, 1.6, 0.6, 0, UV, C(0x14171b), {});
  b.light.box(x, 1.2, z + 0.32, 0.4, 0.4, 0.05, 0, UV, C(0xff4ad0), {});
}

function crate(b, x, z, s) {
  b.prop.box(x, s / 2, z, s, s, s, 0, UV, C(0x8a6a42), {});
  b.colliders.push({ minX: x - s / 2, minZ: z - s / 2, maxX: x + s / 2, maxZ: z + s / 2, y0: FLOOR_Y - 4, y1: FLOOR_Y + 5, tag: 'interior' });
}

function rack(b, x, z, rot, len = 6) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  for (const s of [-1, 1]) {
    b.prop.box(x + s * len / 2 * cos, 1.1, z - s * len / 2 * sin, 0.15, 2.2, 1.0, rot, UV, C(0x4a5058), {});
  }
  for (let lvl = 0; lvl < 3; lvl++) {
    b.prop.box(x, 0.5 + lvl * 0.7, z, len, 0.08, 1.0, rot, UV, C(0x6a7078), {});
    for (let k = 0; k < 3; k++) {
      b.prop.box(x + (k - 1) * len / 3 * cos, 0.85 + lvl * 0.7, z - (k - 1) * len / 3 * sin, 1.2, 0.6, 0.9, rot, UV, C([0xb84a30, 0x3a6ea8, 0x3f8a4a][(k + lvl) % 3]), {});
    }
  }
  b.colliders.push({ minX: x - len / 2, minZ: z - 0.6, maxX: x + len / 2, maxZ: z + 0.6, y0: FLOOR_Y - 4, y1: FLOOR_Y + 5, tag: 'interior' });
}

function board(b, x, z, rot, w = 3) {
  b.prop.box(x, 1.6, z, w, 1.2, 0.08, rot, UV, C(0x2a3a2a), {});
  b.light.box(x + Math.sin(rot) * 0.06, 1.6, z + Math.cos(rot) * 0.06, w - 0.2, 1.0, 0.03, rot, UV, C(0xd8ffd8), {});
}

const BUILDERS = {
  shop(b, rng) {
    roomBase(b, 13, 9, 3.4, { floorColor: 0x8a8782, wallColor: 0xdcd6c8 });
    shelf(b, -4.6, -2.2, Math.PI / 2, 3.2);
    shelf(b, -4.6, 0.8, Math.PI / 2, 3.2);
    shelf(b, -4.6, 3.6, Math.PI / 2, 3.0);
    shelf(b, 0, -3.6, 0, 4.0);
    shelf(b, 3.4, -3.6, 0, 3.0);
    const c = counter(b, 3.2, 2.6, Math.PI, 3.2);
    b.interactables.push(c);
    ceilLight(b, -2, 0); ceilLight(b, 2, 0);
    b.interactables.push({ x: 0, z: 4.4, type: 'exit', label: 'Exit' });
  },
  apartment(b, rng) {
    roomBase(b, 15, 11, 3.2, { floorColor: 0x6b5340, wallColor: 0xdcd6c8 });
    sofa(b, -4.2, -2.6, Math.PI / 2);
    table(b, -2.0, -2.6, 1.3, 0.8);
    tv(b, -6.2, -2.6, Math.PI / 2);
    table(b, 4.2, 2.4, 1.8, 1.0, 0.78, 0x8a6a48);
    chair(b, 3.2, 1.3, Math.PI); chair(b, 5.2, 1.3, Math.PI); chair(b, 4.2, 3.5, 0);
    b.prop.box(6.0, 1.0, -3.4, 1.8, 2.0, 0.7, 0, UV, C(0xb8bcc0), {}); // kitchen counter
    b.prop.box(6.0, 2.05, -3.4, 1.9, 0.1, 0.8, 0, UV, C(0xd8d8d8), {});
    plant(b, -6.4, 4.2); plant(b, 0.6, -4.4);
    const bd = bed(b, -5.4, 3.4, Math.PI / 2);
    b.interactables.push(bd);
    ceilLight(b, -3, 0); ceilLight(b, 4, 0);
    b.interactables.push({ x: 0, z: 5.4, type: 'exit', label: 'Exit' });
  },
  office(b, rng) {
    roomBase(b, 17, 12, 3.4, { floorColor: 0x5a5e62, wallColor: 0xcfd4d8 });
    desk(b, -5, -3, 0); chair(b, -5, -2.0, Math.PI);
    desk(b, -2, -3, 0); chair(b, -2, -2.0, Math.PI);
    desk(b, 1, -3, 0); chair(b, 1, -2.0, Math.PI);
    desk(b, 5.5, 0, Math.PI / 2); chair(b, 4.4, 0, -Math.PI / 2);
    sofa(b, -5, 3.6, 0, 2.4);
    table(b, -1.5, 3.4, 1.4, 0.9, 0.5, 0x4a5058);
    plant(b, 7.2, -4.6); plant(b, -7.4, 5.0);
    ceilLight(b, -3, 0, 2.2, 1.0); ceilLight(b, 3, 0, 2.2, 1.0); ceilLight(b, 0, 3, 2.2, 1.0);
    b.interactables.push({ x: 0, z: 6.0, type: 'exit', label: 'Exit' });
  },
  club(b, rng) {
    roomBase(b, 19, 15, 4.2, { floorColor: 0x2a2430, wallColor: 0x3a3040 });
    barCounter(b, 0, -5.4, 7);
    b.interactables.push({ x: 0, z: -4.2, type: 'shop', label: 'Order a drink' });
    for (let i = 0; i < 5; i++) {
      table(b, -6 + i * 3, 1 + (i % 2) * 2.4, 1.0, 1.0, 0.5, 0x4a3a4a);
    }
    speaker(b, -8.2, -6.2); speaker(b, 8.2, -6.2);
    b.light.box(0, 3.0, 3.0, 4, 0.1, 4, 0, UV, C(0xff4ad0), { skip: [true, true, true, true, true, false] });
    b.light.box(-6, 3.6, 4, 3, 0.1, 1.2, 0, UV, C(0x4a9aff), { skip: [true, true, true, true, true, false] });
    b.light.box(6, 3.6, 4, 3, 0.1, 1.2, 0, UV, C(0x4aff8a), { skip: [true, true, true, true, true, false] });
    ceilLight(b, 0, -2, 2, 1, 0xff8ad0);
    b.interactables.push({ x: 0, z: 7.2, type: 'exit', label: 'Exit' });
  },
  warehouse(b, rng) {
    roomBase(b, 24, 16, 5.2, { floorColor: 0x4a4d4f, wallColor: 0x9a9d9f });
    rack(b, -7, -3, 0, 8); rack(b, 3, -3, 0, 8); rack(b, -7, 3, 0, 8);
    crate(b, 8, 4, 1.4); crate(b, 9.6, 4, 1.2); crate(b, 8.6, 4, 1.0);
    crate(b, -10, 5, 1.2); crate(b, 10, -6, 1.6);
    ceilLight(b, -5, 0, 2.4, 1.2, 0xd8e8ff); ceilLight(b, 5, 0, 2.4, 1.2, 0xd8e8ff);
    b.interactables.push({ x: 0, z: 7.8, type: 'exit', label: 'Exit' });
  },
  loft(b, rng) {
    roomBase(b, 16, 11, 3.8, { floorColor: 0x7a5f44, wallColor: 0xc8bfae });
    sofa(b, -4.5, -2.0, 0, 2.6);
    table(b, -4.5, 0.4, 1.4, 0.8, 0.5, 0x5a4636);
    tv(b, -4.5, -4.6, 0);
    b.prop.box(5.5, 0.9, -3.6, 2.4, 1.8, 0.9, 0, UV, C(0xb8bcc0), {});
    table(b, 4.5, 2.6, 1.6, 0.9); chair(b, 3.4, 2.6, Math.PI / 2); chair(b, 5.6, 2.6, -Math.PI / 2);
    const bd = bed(b, 6.6, 3.6, -Math.PI / 2);
    b.interactables.push(bd);
    ceilLight(b, -4, -2, 1.6, 1, 0xffe0b0); ceilLight(b, 5, 0, 1.6, 1, 0xffe0b0);
    b.interactables.push({ x: 0, z: 5.4, type: 'exit', label: 'Exit' });
  },
  campus(b, rng) {
    roomBase(b, 15, 11, 3.6, { floorColor: 0x8a8782, wallColor: 0xdcd6c8 });
    board(b, 0, -4.6, 0, 4.5);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      desk(b, -3.5 + c * 3.5, -1.5 + r * 2.4, 0);
    }
    plant(b, 6.4, 4.4);
    ceilLight(b, -2.5, 0, 2, 1); ceilLight(b, 2.5, 0, 2, 1);
    b.interactables.push({ x: 0, z: 5.4, type: 'exit', label: 'Exit' });
  },
  hangar(b, rng) {
    roomBase(b, 27, 19, 6.0, { floorColor: 0x4a4d4f, wallColor: 0x8a8d90 });
    // simple aircraft silhouette
    b.prop.box(0, 1.6, -3, 1.6, 1.6, 9, 0, UV, C(0xc8ccd0), {});
    b.prop.box(0, 1.7, 1.8, 9, 0.25, 2.4, 0, UV, C(0xb0b4b8), {});
    b.prop.box(0, 2.6, -7.2, 0.25, 1.8, 1.6, 0, UV, C(0xb0b4b8), {});
    crate(b, -9, 4, 1.4); crate(b, -7.4, 4, 1.2); crate(b, 9, 5, 1.5);
    rack(b, -10, -5, Math.PI / 2, 6);
    ceilLight(b, -6, 0, 2.4, 1.2, 0xd8e8ff); ceilLight(b, 6, 0, 2.4, 1.2, 0xd8e8ff);
    b.interactables.push({ x: 0, z: 9.2, type: 'exit', label: 'Exit' });
  },
};

export class InteriorManager {
  constructor(game) {
    this.game = game;
    this.cache = new Map();
    this.active = null;      // { type, group, colliders, interactables, door }
    this.light = new THREE.PointLight(0xfff0d8, 0, 26, 1.6);
    this.light.castShadow = false;
  }

  get types() { return Object.keys(BUILDERS); }

  enter(door) {
    this.exit(true);
    const type = door.type;
    let entry = this.cache.get(type);
    if (!entry) {
      const b = new RoomBuckets(this.game.materials);
      const rng = makeRNG(1234 + this.types.indexOf(type) * 977);
      BUILDERS[type](b, rng);
      b.build();
      const group = b.group;
      entry = { group, colliders: b.colliders, interactables: b.interactables };
      this.cache.set(type, entry);
    }
    const g = entry.group;
    g.position.set(door.x, FLOOR_Y, door.z);
    g.rotation.y = door.rotY || 0;
    this.game.scene.add(g);
    this.active = { type, group: g, colliders: entry.colliders, interactables: entry.interactables, door };
    // interior lighting
    this.light.position.set(door.x, FLOOR_Y + 3.0, door.z);
    this.light.intensity = 26;
    this.game.scene.add(this.light);
    // colliders are local; store world-transformed copies
    this._worldColliders = entry.colliders.map((c) => transformCollider(c, g));
    this.game.interiorActive = true;
    this.game.floorY = FLOOR_Y;
  }

  exit(silent = false) {
    if (!this.active) return;
    const g = this.active.group;
    this.game.scene.remove(g);
    this.game.scene.remove(this.light);
    this.light.intensity = 0;
    const door = this.active.door;
    this.active = null;
    this._worldColliders = null;
    this.game.interiorActive = false;
    this.game.floorY = 0;
    if (!silent && door) {
      this.game.player.setPosition(door.x + Math.sin(door.rotY) * 1.6, FLOOR_Y_RESET, door.z + Math.cos(door.rotY) * 1.6);
    }
  }

  get worldColliders() { return this._worldColliders; }

  update(dt) {
    if (!this.active) return;
    // subtle club light flicker
    if (this.active.type === 'club') {
      this.light.intensity = 20 + Math.sin(performance.now() * 0.02) * 6;
    }
  }
}

const FLOOR_Y_RESET = 0.12;

function transformCollider(c, group) {
  const cos = Math.cos(group.rotation.y), sin = Math.sin(group.rotation.y);
  const pts = [
    [c.minX, c.minZ], [c.maxX, c.minZ], [c.maxX, c.maxZ], [c.minX, c.maxZ],
  ].map(([x, z]) => [group.position.x + x * cos + z * sin, group.position.z - x * sin + z * cos]);
  const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
  return {
    minX: Math.min(...xs), maxX: Math.max(...xs),
    minZ: Math.min(...zs), maxZ: Math.max(...zs),
    y0: c.y0, y1: c.y1, tag: c.tag,
  };
}
