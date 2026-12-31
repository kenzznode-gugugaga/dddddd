// World streaming. The city is partitioned into 192 m chunks. Each chunk is generated
// procedurally, merged into a handful of meshes, and streamed in/out around the player.
// Two detail tiers (near / far) provide distance-based LOD.
import * as THREE from 'three';
import { CITY, districtAtBlock, blockSeed } from './districts.js';
import { GeomBucket } from '../core/assets.js';
import { makeRNG, aabb, clamp } from '../core/utils.js';
import { emitChunkRoads, groundHeightAt, RoadGraph } from './roads.js';
import { generateBlockBuildings } from './buildings.js';
import { emitChunkProps } from './props.js';
import { buildTreeInstances, treePositionsForBlock, parkGround } from './vegetation.js';
import { emitHarborChunk } from './water.js';

export const CHUNK = 192;
const BLOCKS_PER_CHUNK = CHUNK / CITY.pitch; // 2

export class World {
  constructor(game) {
    this.game = game;
    this.chunks = new Map();
    this.buildQueue = [];
    this.graph = new RoadGraph();
    this.doors = [];
    this.streamCenter = [CITY.center, CITY.center];
    this.nearRadius = 2;
    this.farRadius = 3;
    this.seasonColor = new THREE.Color(0x4a7a34);
    this._buildBudget = 2;
    this.stats = { chunks: 0, tris: 0 };
    this.group = new THREE.Group();
    this.group.name = 'world';
    game.scene.add(this.group);

    // Far ground so no void is visible beyond the streamed city.
    const farGeo = new THREE.PlaneGeometry(9000, 9000);
    farGeo.rotateX(-Math.PI / 2);
    this.farGround = new THREE.Mesh(farGeo, new THREE.MeshStandardMaterial({ color: 0x2b2f2a, roughness: 1 }));
    this.farGround.position.set(CITY.center, -0.08, CITY.center);
    this.farGround.receiveShadow = true;
    game.scene.add(this.farGround);
  }

  key(cx, cz) { return cx + ',' + cz; }

  setQuality(q) {
    const presets = {
      low: { near: 1, far: 2 },
      medium: { near: 2, far: 3 },
      high: { near: 2, far: 4 },
      ultra: { near: 3, far: 5 },
    };
    const p = presets[q] || presets.high;
    this.nearRadius = p.near;
    this.farRadius = p.far;
  }

  groundHeight(x, z) {
    if (this.game.interiorActive) return this.game.floorY;
    return groundHeightAt(x, z);
  }

  /* ---------------- streaming ---------------- */
  update(dt) {
    const g = this.game;
    const px = g.player ? g.player.pos.x : this.streamCenter[0];
    const pz = g.player ? g.player.pos.z : this.streamCenter[1];
    this.streamCenter = [px, pz];
    const ccx = Math.floor(px / CHUNK), ccz = Math.floor(pz / CHUNK);
    const near = this.nearRadius, far = this.farRadius;

    // Dispose chunks that fell out of range.
    for (const [k, ch] of this.chunks) {
      const d = Math.max(Math.abs(ch.cx - ccx), Math.abs(ch.cz - ccz));
      if (d > far + 1) this.unloadChunk(k, ch);
    }

    // Queue missing chunks and upgrades, nearest first.
    this.buildQueue.length = 0;
    for (let dx = -far; dx <= far; dx++) {
      for (let dz = -far; dz <= far; dz++) {
        const d = Math.max(Math.abs(dx), Math.abs(dz));
        const cx = ccx + dx, cz = ccz + dz;
        if (cx < -1 || cz < -1 || cx > CITY.roads / 2 + 1 || cz > CITY.roads / 2 + 1) continue;
        const k = this.key(cx, cz);
        const existing = this.chunks.get(k);
        const wantDetail = d <= near;
        if (!existing) this.buildQueue.push({ cx, cz, detail: wantDetail, d });
        else if (wantDetail && existing.state === 'far') this.buildQueue.push({ cx, cz, detail: true, d, upgrade: true });
      }
    }
    this.buildQueue.sort((a, b) => a.d - b.d);

    let budget = this._buildBudget;
    while (budget > 0 && this.buildQueue.length) {
      const job = this.buildQueue.shift();
      if (!job.upgrade) {
        if (this.chunks.has(this.key(job.cx, job.cz))) continue;
        this.buildChunk(job.cx, job.cz, job.detail);
      } else {
        const ch = this.chunks.get(this.key(job.cx, job.cz));
        if (!ch || ch.state === 'near') continue;
        this.unloadChunk(this.key(job.cx, job.cz), ch, true);
        this.buildChunk(job.cx, job.cz, true);
      }
      budget--;
    }

    // Chunk-local animation hooks (none for now) and stats.
    this.stats.chunks = this.chunks.size;
  }

  /* ---------------- chunk lifecycle ---------------- */
  unloadChunk(k, ch, keep = false) {
    this.chunks.delete(k);
    for (const m of Object.values(ch.meshes)) {
      if (!m) continue;
      this.group.remove(m);
      if (m.geometry) m.geometry.dispose();
    }
    for (const t of ch.trees) this.group.remove(t);
    for (const c of ch.colliders) this.game.colliders.remove(c);
    for (const d of ch.doors) {
      const i = this.doors.indexOf(d);
      if (i >= 0) this.doors.splice(i, 1);
    }
  }

  buildChunk(cx, cz, detail) {
    const g = this.game;
    const k = this.key(cx, cz);
    const buckets = {
      ground: new GeomBucket(), marking: new GeomBucket(), facade: new GeomBucket(),
      roof: new GeomBucket(), props: new GeomBucket(), lights: new GeomBucket(),
      colliders: [], doors: [], detail,
    };
    const rng = makeRNG(blockSeed(cx * 7 + 1, cz * 13 + 3) ^ 0x9e3779b9);

    // Majority district of the 4 blocks.
    const d00 = districtAtBlock(cx * 2, cz * 2);
    const d11 = districtAtBlock(cx * 2 + 1, cz * 2 + 1);
    const district = d00 === d11 ? d00 : districtAtBlock(cx * 2, cz * 2);

    emitChunkRoads(buckets, cx, cz, district, detail ? 1 : 0.4);

    const treeGroups = [];
    const allColliders = buckets.colliders;
    for (let bi = 0; bi < BLOCKS_PER_CHUNK; bi++) {
      for (let bj = 0; bj < BLOCKS_PER_CHUNK; bj++) {
        const blockI = cx * 2 + bi, blockJ = cz * 2 + bj;
        if (blockI < 0 || blockJ < 0 || blockI >= CITY.roads || blockJ >= CITY.roads) continue;
        const d = districtAtBlock(blockI, blockJ);
        const brng = makeRNG(blockSeed(blockI, blockJ));
        const isPark = d.tree > 0.72 && brng() < 0.2 && d.id !== 'airport' && detail;
        if (isPark) parkGround(buckets, blockI, blockJ, d);
        else generateBlockBuildings(buckets, brng, d, blockI, blockJ, detail);
        const trees = treePositionsForBlock(brng, d, blockI, blockJ, isPark, allColliders);
        if (trees.length) {
          const tg = buildTreeInstances(trees, this.seasonColor);
          tg.position.set(0, 0, 0);
          treeGroups.push(tg);
        }
      }
    }

    emitChunkProps(buckets, rng, district, cx, cz, detail ? 1 : 0.35);
    emitHarborChunk(buckets, rng, cx, cz);

    // Build meshes.
    const meshes = {};
    const mk = (bucket, mat, shadows) => {
      if (bucket.empty) return null;
      const m = new THREE.Mesh(bucket.build(), mat);
      m.castShadow = !!shadows;
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      this.group.add(m);
      return m;
    };
    meshes.ground = mk(buckets.ground, g.materials.road, false);
    meshes.marking = mk(buckets.marking, g.materials.marking, false);
    meshes.facade = mk(buckets.facade, g.materials.facade, true);
    meshes.roof = mk(buckets.roof, g.materials.roof, true);
    meshes.props = mk(buckets.props, g.materials.prop, true);
    meshes.lights = mk(buckets.lights, g.materials.windowLights, false);
    if (meshes.lights) { meshes.lights.renderOrder = 2; }

    for (const tg of treeGroups) this.group.add(tg);

    // Register colliders (city y-range: always active at street level).
    const registered = [];
    for (const c of allColliders) {
      const box = aabb(c.minX, c.minZ, c.maxX, c.maxZ, { tag: c.tag || 'solid', y0: -6, y1: 1000 });
      g.colliders.add(box.minX, box.minZ, box.maxX, box.maxZ, box.tag);
      registered.push(box);
    }

    const doors = buckets.doors.slice();
    for (const d of doors) this.doors.push(d);

    this.chunks.set(k, {
      cx, cz, state: detail ? 'near' : 'far',
      meshes, trees: treeGroups, colliders: registered, doors,
    });
  }

  /* ---------------- queries ---------------- */
  doorsNear(x, z, r) {
    let best = null, bd = r * r;
    for (const d of this.doors) {
      const dx = d.x - x, dz = d.z - z;
      const q = dx * dx + dz * dz;
      if (q < bd) { bd = q; best = d; }
    }
    return best;
  }

  setSeasonColor(color) {
    this.seasonColor.set(color);
    for (const [, ch] of this.chunks) {
      for (const tg of ch.trees) {
        const canopy = tg.userData.canopy;
        if (!canopy) continue;
        for (let i = 0; i < canopy.count; i++) {
          canopy.setColorAt(i, color);
        }
        if (canopy.instanceColor) canopy.instanceColor.needsUpdate = true;
      }
    }
  }

  // Nearest road graph node + oncoming route helpers.
  nearestNode(x, z) { return this.graph.nearest(x, z); }

  dispose() {
    for (const [k, ch] of this.chunks) this.unloadChunk(k, ch);
    this.chunks.clear();
    this.doors.length = 0;
    this.game.scene.remove(this.farGround);
    this.farGround.geometry.dispose();
  }
}
