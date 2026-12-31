// Traffic manager: AI drivers following the road graph with right-hand lanes,
// pure-pursuit steering, obstacle braking, buses with stops, and parked cars.
// Also exposes a chase driver used by the police system.
import * as THREE from 'three';
import { clamp, damp, makeRNG } from '../core/utils.js';
import { Vehicle } from './vehicle.js';
import { districtAt } from '../world/districts.js';

const CAR_POOL = [
  ['sedan', 0.34], ['taxi', 0.12], ['suv', 0.15], ['sport', 0.08],
  ['van', 0.09], ['truck', 0.07], ['bus', 0.05], ['motorbike', 0.10],
];

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function pickSpec(rng) {
  let r = rng(), acc = 0;
  for (const [k, w] of CAR_POOL) { acc += w; if (r <= acc) return k; }
  return 'sedan';
}

export class TrafficManager {
  constructor(game) {
    this.game = game;
    this.vehicles = [];
    this.rng = makeRNG(777001);
    this._timer = 0;
    this._parkTimer = 0;
  }

  update(dt) {
    const g = this.game;
    const px = g.player ? g.player.pos.x : 1152;
    const pz = g.player ? g.player.pos.z : 1152;

    this._timer -= dt;
    if (this._timer <= 0) {
      this._timer = 0.9;
      this._maintain(px, pz);
    }
    this._parkTimer -= dt;
    if (this._parkTimer <= 0) {
      this._parkTimer = 2.5;
      this._maintainParked(px, pz);
    }

    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      if (v.driver) continue; // player-driven handled by main loop
      v.update(dt, null);
      if (v._remove) {
        v.dispose();
        this.vehicles.splice(i, 1);
      }
    }
  }

  _maintain(px, pz) {
    const g = this.game;
    const district = districtAt(px, pz);
    const desired = Math.round((g.settings ? g.settings.get('traffic') : 40) * (0.4 + district.traffic * 0.8));
    let aiCount = 0;
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      if (v.driver) continue;
      const d = Math.hypot(v.pos.x - px, v.pos.z - pz);
      if (v.ai) {
        aiCount++;
        if (!v.persistent && d > 520) { v._remove = true; aiCount--; }
      }
    }
    let guard = 0;
    while (aiCount < desired && guard++ < 4) {
      if (this._spawnAI(px, pz)) aiCount++;
    }
  }

  _maintainParked(px, pz) {
    const g = this.game;
    let parked = 0;
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      if (v.driver || v.ai) continue;
      const d = Math.hypot(v.pos.x - px, v.pos.z - pz);
      if (d > 420 && !v.persistent) { v._remove = true; continue; }
      parked++;
    }
    let guard = 0;
    while (parked < 9 && guard++ < 3) {
      if (this._spawnParked(px, pz)) parked++;
    }
  }

  _randomNodeInRing(px, pz, minD, maxD) {
    const graph = this.game.world.graph;
    for (let t = 0; t < 30; t++) {
      const id = Math.floor(this.rng() * graph.count * graph.count);
      const [x, z] = graph.pos(id);
      const d = Math.hypot(x - px, z - pz);
      if (d >= minD && d <= maxD) return id;
    }
    return null;
  }

  _spawnAI(px, pz) {
    const g = this.game;
    const id = this._randomNodeInRing(px, pz, 170, 400);
    if (id === null) return false;
    const [x, z] = g.world.graph.pos(id);
    const specKey = pickSpec(this.rng);
    const v = new Vehicle(g, specKey, x, z, 0, {});
    v.engineOn = true;
    v.ai = new AIDriver(this, v);
    v.ai.repathFrom(id);
    this.vehicles.push(v);
    return true;
  }

  _spawnParked(px, pz) {
    const g = this.game;
    const graph = g.world.graph;
    const id = this._randomNodeInRing(px, pz, 110, 300);
    if (id === null) return false;
    const nbs = graph.neighbors(id);
    if (!nbs || !nbs.length) return false;
    const nb = nbs[Math.floor(this.rng() * nbs.length)];
    const [x0, z0] = graph.pos(id);
    const [x1, z1] = graph.pos(nb);
    let dx = x1 - x0, dz = z1 - z0;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len; dz /= len;
    const t = 14 + this.rng() * 30;
    const side = this.rng() < 0.5 ? -1 : 1;
    const px2 = x0 + dx * t + (-dz) * 6.6 * side;
    const pz2 = z0 + dz * t + dx * 6.6 * side;
    // keep clear of the player
    if (Math.hypot(px2 - px, pz2 - pz) < 30) return false;
    const specKey = pickSpec(this.rng);
    if (specKey === 'bus') return false;
    const v = new Vehicle(g, specKey, px2, pz2, Math.atan2(dx * side, dz * side), {});
    v.engineOn = false;
    this.vehicles.push(v);
    return true;
  }

  spawnPolice(x, z) {
    const g = this.game;
    const v = new Vehicle(g, 'police', x, z, 0, { color: 0x1c2126 });
    v.engineOn = true;
    v.isPolice = true;
    v.persistent = true;
    this.vehicles.push(v);
    return v;
  }

  nearestVehicle(x, z, r) {
    let best = null, bd = r * r;
    for (const v of this.vehicles) {
      if (v.driver) continue;
      const dx = v.pos.x - x, dz = v.pos.z - z;
      const d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }

  addVehicle(v) { this.vehicles.push(v); return v; }

  removeVehicle(v) {
    const i = this.vehicles.indexOf(v);
    if (i >= 0) { v.dispose(); this.vehicles.splice(i, 1); }
  }

  clearAll() {
    for (const v of this.vehicles) v.dispose();
    this.vehicles.length = 0;
  }
}

/* ---------------- AI driver ---------------- */
export class AIDriver {
  constructor(manager, vehicle) {
    this.manager = manager;
    this.game = manager.game;
    this.vehicle = vehicle;
    this.waypoints = [];
    this.wpIndex = 0;
    this.stopTimer = 0;
    this.isBusStop = spec => spec.kind === 'bus';
    this.baseSpeed = 15;
  }

  repathFrom(startId) {
    const graph = this.game.world.graph;
    let cur = startId;
    const nodes = [cur];
    const rng = this.manager.rng;
    for (let i = 0; i < 11; i++) {
      const nbs = graph.neighbors(cur);
      if (!nbs || !nbs.length) break;
      cur = nbs[Math.floor(rng() * nbs.length)];
      nodes.push(cur);
    }
    this.waypoints = [];
    for (let i = 1; i < nodes.length; i++) {
      const [ax, az] = graph.pos(nodes[i - 1]);
      const [bx, bz] = graph.pos(nodes[i]);
      let dx = bx - ax, dz = bz - az;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      // right-hand lane offset
      this.waypoints.push({ x: bx + (-dz) * 3.4, z: bz + dx * 3.4, node: true, idx: i });
    }
    this.wpIndex = 0;
  }

  drive(dt, v) {
    const g = this.game;
    if (!this.waypoints.length) {
      const id = g.world.graph.nearest(v.pos.x, v.pos.z);
      this.repathFrom(id);
      if (!this.waypoints.length) return;
    }
    const target = this.waypoints[this.wpIndex];
    const dx = target.x - v.pos.x, dz = target.z - v.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 8) {
      this.wpIndex++;
      if (this.wpIndex >= this.waypoints.length) {
        const last = this.waypoints[this.waypoints.length - 1];
        const id = g.world.graph.nearest(last.x, last.z);
        this.repathFrom(id);
        return;
      }
      // buses pause at some stops
      if (v.spec.kind === 'bus' && this.wpIndex % 3 === 0) this.stopTimer = 3.5;
    }
    if (this.stopTimer > 0) {
      this.stopTimer -= dt;
      v.steer = damp(v.steer, 0, 8, dt);
      v.step(dt, 0, true);
      return;
    }

    const desiredHeading = Math.atan2(dx, dz);
    const diff = wrapAngle(desiredHeading - v.heading);
    v.steer = damp(v.steer, clamp(diff * 1.7, -1, 1), 7, dt);

    // target speed: slower in turns, near nodes
    let targetSpeed = Math.min(v.spec.top * 0.52, 17);
    targetSpeed *= 1 - clamp(Math.abs(diff) / 1.4, 0, 1) * 0.75;
    if (target.node && dist < 24) targetSpeed = Math.min(targetSpeed, 9);

    // obstacle avoidance: vehicles & pedestrians ahead
    const f = v.forward;
    const rx = -f.z, rz = f.x;
    for (const o of this.manager.vehicles) {
      if (o === v) continue;
      const ox = o.pos.x - v.pos.x, oz = o.pos.z - v.pos.z;
      const ahead = ox * f.x + oz * f.z;
      if (ahead > 0 && ahead < 11) {
        const lat = ox * rx + oz * rz;
        if (Math.abs(lat) < 2.5) {
          targetSpeed = Math.min(targetSpeed, Math.max(0, Math.abs(o.speed) - 1));
          if (ahead < 5) targetSpeed = 0;
        }
      }
    }
    if (g.people) {
      for (const n of g.people.active) {
        if (n.state === 'down' || n.indoors) continue;
        const ox = n.pos.x - v.pos.x, oz = n.pos.z - v.pos.z;
        const ahead = ox * f.x + oz * f.z;
        if (ahead > 0 && ahead < 9) {
          const lat = ox * rx + oz * rz;
          if (Math.abs(lat) < 1.6) targetSpeed = Math.min(targetSpeed, 0);
        }
      }
    }

    const speed = Math.abs(v.speed);
    let throttle = 0, braking = false;
    if (targetSpeed <= 0.01) { braking = speed > 0.4; }
    else if (speed < targetSpeed) throttle = 1;
    else if (speed > targetSpeed + 4) braking = true;
    v.step(dt, throttle, braking);
    if (Math.abs(v.speed) > 12 && Math.abs(v.steer) > 0.7 && Math.random() < dt * 0.08) {
      g.audio.play('skid', { pos: v.pos, volume: 0.4, maxDist: 70 });
    }
  }
}

/* ---------------- Police chase driver ---------------- */
export class ChaseDriver {
  constructor(manager, getTarget) {
    this.manager = manager;
    this.game = manager.game;
    this.getTarget = getTarget; // () => {x, z, speed, heading} | null
  }

  drive(dt, v) {
    const t = this.getTarget();
    if (!t) { v.step(dt, 0, true); return; }
    // predict intercept point
    const tvx = Math.sin(t.heading || 0) * (t.speed || 0) * 0.55;
    const tvz = Math.cos(t.heading || 0) * (t.speed || 0) * 0.55;
    const tx = t.x + tvx, tz = t.z + tvz;
    const dx = tx - v.pos.x, dz = tz - v.pos.z;
    const dist = Math.hypot(dx, dz);
    const desiredHeading = Math.atan2(dx, dz);
    const diff = wrapAngle(desiredHeading - v.heading);
    v.steer = damp(v.steer, clamp(diff * 2.0, -1, 1), 9, dt);
    let throttle = 1, braking = false;
    if (dist < 6 && Math.abs(t.speed || 0) < 2) { throttle = 0.4; }
    if (Math.abs(diff) > 1.1 && Math.abs(v.speed) > 18) braking = true;
    v.step(dt, throttle, braking);
  }
}
