// City population: up to ~80 simulated citizens with generated identities,
// daily schedules (home → commute → work → leisure), sidewalk walking,
// conversations, knockdowns and fleeing. Rigs are pooled and recycled.
import * as THREE from 'three';
import { CharacterRig } from '../player/character.js';
import { clamp, angleLerp, makeRNG } from '../core/utils.js';
import { CITY, DISTRICTS, districtAt } from './districts.js';
import { P, HALF } from './roads.js';

const FIRST = ['Alex', 'Maria', 'Jonas', 'Emma', 'Lukas', 'Sofia', 'Mateo', 'Ines', 'Tobias', 'Freya', 'Hugo', 'Nora', 'Felix', 'Lina', 'Omar', 'Yara', 'Kenji', 'Anya', 'Dario', 'Mila', 'Ruben', 'Tessa', 'Victor', 'Wren', 'Silas', 'Odette', 'Bruno', 'Cleo', 'Emil', 'Gaia'];
const LAST = ['Nowak', 'Lindqvist', 'Moreau', 'Petrov', 'Garcia', 'Kim', 'Tanaka', 'Dubois', 'Novak', 'Ferrara', 'Larsen', 'Costa', 'Weber', 'Nagy', 'Aydin', 'Silva', 'Kovac', 'Moreau', 'Berg', 'Rossi', 'Marin', 'Vogel', 'Santos', 'Iversen', 'Brandt', 'Osei', 'Lund', 'Fischer', 'Reyes', 'Haugen'];

const LINES = [
  'Nice weather for a walk, no?',
  'The trams are packed this morning.',
  'I heard the harbor cranes work all night.',
  'Rent near the university keeps climbing.',
  'You should try the bakery on Linden Street.',
  'Traffic around the CBD is unreal at rush hour.',
  'I love the old town in the evening.',
  'The park by the lake is my favourite place.',
  'Have you seen the new tower in the financial district?',
  'They say the airport road is flooded when it storms.',
  'My shift ends at six. Can\'t wait.',
  'Meridian never really sleeps.',
];

const SIDE = HALF + 2.1; // sidewalk offset from road centreline

function sidewalkPoint(rng) {
  // Random point on the sidewalk network near the middle of the city.
  const i = Math.floor(rng() * CITY.roads);
  const j = Math.floor(rng() * CITY.roads);
  const vertical = rng() < 0.5;
  const along = rng() * CITY.roads * P;
  if (vertical) return { x: roadC(i) + (rng() < 0.5 ? -SIDE : SIDE), z: along };
  return { x: along, z: roadC(j) + (rng() < 0.5 ? -SIDE : SIDE) };
}
function roadC(i) { return i * P; }

function sidewalkNear(x, z, rng) {
  // Sidewalk point at a ring 90–200 m from (x,z)
  for (let t = 0; t < 24; t++) {
    const p = sidewalkPoint(rng);
    const d = Math.hypot(p.x - x, p.z - z);
    if (d > 80 && d < 220) return p;
  }
  return sidewalkPoint(rng);
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export class People {
  constructor(game) {
    this.game = game;
    this.rng = makeRNG(20260112);
    this.pool = [];
    this.active = [];
    this._spawnTimer = 0;
    this._scratch = [];
    this.contactsMet = new Set();
  }

  _makeRig() {
    const rig = new CharacterRig(this.game.materials, {});
    rig.group.visible = false;
    this.game.scene.add(rig.group);
    return rig;
  }

  _randomCustom(rng) {
    return {
      skin: Math.floor(rng() * 6),
      hairColor: Math.floor(rng() * 7),
      shirt: Math.floor(rng() * 8),
      pants: Math.floor(rng() * 6),
      shoes: Math.floor(rng() * 4),
      hairStyle: Math.floor(rng() * 6),
      accessory: rng() < 0.22 ? ['glasses', 'cap', 'beanie'][Math.floor(rng() * 3)] : 'none',
    };
  }

  _spawnNPC(px, pz) {
    let rig = this.pool.pop();
    if (!rig) rig = this._makeRig();
    const rng = this.rng;
    const p = sidewalkNear(px, pz, rng);
    const home = sidewalkNear(p.x + (rng() - 0.5) * 500, p.z + (rng() - 0.5) * 500, rng);
    const arch = rng();
    const npc = {
      rig,
      pos: new THREE.Vector3(p.x, 0, p.z),
      heading: rng() * Math.PI * 2,
      speed: 0,
      name: `${FIRST[Math.floor(rng() * FIRST.length)]} ${LAST[Math.floor(rng() * LAST.length)]}`,
      archetype: arch < 0.42 ? 'worker' : arch < 0.58 ? 'student' : arch < 0.74 ? 'shopper' : arch < 0.88 ? 'resident' : 'nightowl',
      home,
      work: archtWork(this.rng),
      state: 'walk',
      indoors: false,
      timer: 0,
      path: [],
      walkSpeed: 1.1 + rng() * 0.55,
      talkCooldown: 0,
      met: false,
      downTimer: 0,
      fleeFrom: null,
      idleTimer: rng() * 20,
    };
    rig.customize(this._randomCustom(rng));
    rig.group.visible = true;
    rig.group.rotation.set(0, npc.heading, 0);
    this.active.push(npc);
    return npc;
  }

  _despawn(npc) {
    npc.rig.group.visible = false;
    npc.rig.group.rotation.set(0, 0, 0);
    this.pool.push(npc.rig);
    const i = this.active.indexOf(npc);
    if (i >= 0) this.active.splice(i, 1);
  }

  _scheduleTarget(npc, hour) {
    // Returns {point, indoors} for the NPC's current phase.
    const a = npc.archetype;
    if (a === 'worker') {
      if (hour < 6.5) return { point: npc.home, indoors: true };
      if (hour < 9) return { point: npc.work, indoors: false };
      if (hour < 17) return { point: npc.work, indoors: true };
      if (hour < 19.5) return { point: npc.work, indoors: false };
      if (hour < 22.5) return { point: npc.home, indoors: false };
      return { point: npc.home, indoors: true };
    }
    if (a === 'student') {
      if (hour < 7.5) return { point: npc.home, indoors: true };
      if (hour < 16) return { point: npc.work, indoors: false };
      if (hour < 21) return { point: npc.home, indoors: false };
      return { point: npc.home, indoors: true };
    }
    if (a === 'nightowl') {
      if (hour < 11) return { point: npc.home, indoors: true };
      if (hour < 18) return { point: npc.home, indoors: false };
      if (hour < 23.5) return { point: npc.work, indoors: false };
      return { point: npc.home, indoors: true };
    }
    if (a === 'shopper') {
      if (hour < 8.5 || hour > 21) return { point: npc.home, indoors: hour < 7 || hour > 22 };
      return { point: npc.work, indoors: false };
    }
    // resident: local wandering
    if (hour < 6.5 || hour > 23) return { point: npc.home, indoors: true };
    return { point: npc.home, indoors: false };
  }

  _planPath(npc, target) {
    // Manhattan path along the sidewalk grid: align X-line then Z-line via nearest intersections.
    const pts = [];
    const sx = npc.pos.x, sz = npc.pos.z;
    // nearest vertical sidewalk line x for travel along z
    const vx = nearestSidewalkLine(sx, 'x');
    const tx = nearestSidewalkLine(target.x, 'x');
    const tz = nearestSidewalkLine(target.z, 'z');
    const szLine = nearestSidewalkLine(sz, 'z');
    pts.push({ x: vx, z: sz });
    pts.push({ x: vx, z: tz });
    pts.push({ x: tx, z: tz });
    pts.push({ x: target.x, z: target.z });
    npc.path = pts.filter((p, i) => i === 0 || Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) > 1.2);
  }

  update(dt) {
    const g = this.game;
    if (!g.player || g.state !== 'playing') return;
    const px = g.player.pos.x, pz = g.player.pos.z;
    const desired = g.settings ? g.settings.get('peds') : 56;

    this._spawnTimer -= dt;
    if (this._spawnTimer <= 0) {
      this._spawnTimer = 1.2;
      // retire distant NPCs
      for (let i = this.active.length - 1; i >= 0; i--) {
        const n = this.active[i];
        const d = Math.hypot(n.pos.x - px, n.pos.z - pz);
        if (d > 340) this._despawn(n);
      }
      while (this.active.length < desired) this._spawnNPC(px, pz);
    }

    const hour = g.time ? g.time.hours : 12;

    for (const npc of this.active) {
      npc.talkCooldown -= dt;
      // boarded passengers ride inside the player's vehicle: stay hidden
      if (npc.state === 'boarded') { npc.rig.group.visible = false; continue; }
      const dx = npc.pos.x - px, dz = npc.pos.z - pz;
      const distP = Math.hypot(dx, dz);
      const near = distP < 260;

      // knockdown recovery
      if (npc.state === 'down') {
        npc.downTimer -= dt;
        npc.rig.group.rotation.x = clamp(npc.rig.group.rotation.x - dt * 3, -Math.PI / 2, 0);
        if (npc.downTimer <= 0) { npc.state = 'walk'; npc.path = []; }
        npc.rig.update(dt, 0);
        continue;
      }
      npc.rig.group.rotation.x = 0;
      if (!near) { npc.rig.group.visible = false; continue; }
      npc.rig.group.visible = true;

      // schedule behaviour
      const sched = this._scheduleTarget(npc, hour);
      const atGoal = Math.hypot(sched.point.x - npc.pos.x, sched.point.z - npc.pos.z) < 3;

      if (npc.indoors) {
        npc.rig.group.visible = false;
        npc.pos.set(sched.point.x, 0, sched.point.z);
        if (!atGoal || !sched.indoors) {
          npc.indoors = false;
          npc.rig.group.visible = true;
          this._planPath(npc, sched.point);
          npc.state = 'walk';
        }
        continue;
      }

      let moveSpeed = 0;
      if (npc.state === 'walk') {
        if (!npc.path.length) {
          if (atGoal && sched.indoors) { npc.indoors = true; npc.rig.group.visible = false; npc.pos.set(sched.point.x, 0, sched.point.z); continue; }
          if (atGoal) { npc.state = 'idle'; npc.timer = 2 + this.rng() * 12; }
          else this._planPath(npc, sched.point);
        } else {
          const tgt = npc.path[0];
          const ddx = tgt.x - npc.pos.x, ddz = tgt.z - npc.pos.z;
          const d = Math.hypot(ddx, ddz);
          moveSpeed = npc.walkSpeed;
          if (npc.fleeFrom) {
            moveSpeed = 4.4;
            const fx = npc.pos.x - npc.fleeFrom.x, fz = npc.pos.z - npc.fleeFrom.z;
            const fd = Math.hypot(fx, fz) || 1;
            npc.pos.x += (fx / fd) * moveSpeed * dt;
            npc.pos.z += (fz / fd) * moveSpeed * dt;
            npc.heading = angleLerp(npc.heading, Math.atan2(fx, fz), 1 - Math.exp(-10 * dt));
          } else if (d < 1.1) {
            npc.path.shift();
          } else {
            npc.pos.x += (ddx / d) * moveSpeed * dt;
            npc.pos.z += (ddz / d) * moveSpeed * dt;
            npc.heading = angleLerp(npc.heading, Math.atan2(ddx, ddz), 1 - Math.exp(-8 * dt));
          }
          this._resolveColliders(npc);
        }
      } else if (npc.state === 'idle') {
        npc.timer -= dt;
        if (npc.timer <= 0) {
          // wander locally or head to schedule goal
          if (!atGoal) { this._planPath(npc, sched.point); npc.state = 'walk'; }
          else {
            const wander = sidewalkNear(npc.pos.x + (this.rng() - 0.5) * 160, npc.pos.z + (this.rng() - 0.5) * 160, this.rng);
            this._planPath(npc, wander);
            npc.state = 'walk';
            npc.timer = 10 + this.rng() * 20;
          }
        } else if (this.rng() < dt * 0.05) {
          npc.heading += (this.rng() - 0.5) * 1.2;
        }
      } else if (npc.state === 'talk') {
        npc.heading = angleLerp(npc.heading, Math.atan2(px - npc.pos.x, pz - npc.pos.z), 1 - Math.exp(-10 * dt));
        npc.timer -= dt;
        if (npc.timer <= 0 || distP > 4) { npc.state = 'walk'; npc.path = []; }
      }

      if (npc.fleeFrom) {
        npc._fleeT = (npc._fleeT || 0) + dt;
        if (npc._fleeT > 4) { npc.fleeFrom = null; npc._fleeT = 0; npc.path = []; }
      }

      // vehicle knockdown check
      this._checkVehicles(npc, px, pz);

      npc.rig.group.position.set(npc.pos.x, g.world.groundHeight(npc.pos.x, npc.pos.z), npc.pos.z);
      npc.rig.group.rotation.y = npc.heading;
      npc.speed = moveSpeed;
      npc.rig.update(dt, moveSpeed);
    }
  }

  _resolveColliders(npc) {
    const g = this.game;
    const hits = g.colliders.queryCircle(npc.pos.x, npc.pos.z, 0.9, this._scratch);
    for (const c of hits) {
      const cx = clamp(npc.pos.x, c.minX, c.maxX), cz = clamp(npc.pos.z, c.minZ, c.maxZ);
      const dx = npc.pos.x - cx, dz = npc.pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < 0.36) {
        const d = Math.sqrt(d2) || 0.01;
        npc.pos.x = cx + (dx / d) * 0.6;
        npc.pos.z = cz + (dz / d) * 0.6;
      }
    }
  }

  _checkVehicles(npc) {
    const g = this.game;
    if (!g.traffic) return;
    for (const v of g.traffic.vehicles) {
      const sp = Math.abs(v.speed);
      if (sp < 2.2) continue;
      const dx = npc.pos.x - v.pos.x, dz = npc.pos.z - v.pos.z;
      const r = Math.max(v.spec.w, v.spec.d) * 0.55 + 0.4;
      if (dx * dx + dz * dz < r * r) {
        npc.state = 'down';
        npc.downTimer = sp > 9 ? 16 : 7;
        npc.path = [];
        g.audio.play('crash', { pos: npc.pos, volume: 0.5, maxDist: 60 });
        g.effects.spawnDebris(npc.pos, 6, 0x9a8d7a);
        if (v.driver === g.player) {
          g.police.report('reckless', { severity: sp > 10 ? 2 : 1 });
          for (const o of this.active) {
            if (o !== npc && Math.hypot(o.pos.x - npc.pos.x, o.pos.z - npc.pos.z) < 25) o.fleeFrom = npc.pos.clone();
          }
        }
        break;
      }
    }
  }

  knockNear(pos, radius = 30) {
    for (const npc of this.active) {
      if (Math.hypot(npc.pos.x - pos.x, npc.pos.z - pos.z) < radius) {
        npc.fleeFrom = { x: pos.x, z: pos.z };
        npc._fleeT = 0;
      }
    }
  }

  nearestTalkable(x, z, r = 2.6) {
    let best = null, bd = r * r;
    for (const npc of this.active) {
      if (npc.state === 'down' || npc.indoors || !npc.rig.group.visible) continue;
      const dx = npc.pos.x - x, dz = npc.pos.z - z;
      const d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = npc; }
    }
    return best;
  }

  talk(npc) {
    npc.state = 'talk';
    npc.timer = 6;
    npc.met = true;
    this.contactsMet.add(npc.name);
    if (this.game.contacts) this.game.contacts.add(npc.name, npc.archetype);
    const line = LINES[Math.floor(this.rng() * LINES.length)];
    return { name: npc.name, line };
  }

  all() { return this.active; }

  dispose() {
    for (const n of this.active) this.game.scene.remove(n.rig.group);
    this.active.length = 0;
  }
}

function nearestSidewalkLine(v, axis) {
  // Snap a coordinate to the nearest sidewalk line for the given axis.
  const k = Math.round(v / P);
  const base = k * P;
  const cands = [base - SIDE, base + SIDE, (k - 1) * P + SIDE, (k + 1) * P - SIDE];
  let best = cands[0], bd = Infinity;
  for (const c of cands) { const d = Math.abs(c - v); if (d < bd) { bd = d; best = c; } }
  return best;
}

function archtWork(rng) {
  // Work/leisure points by archetype: CBD offices, university, shopping, entertainment...
  const spots = [
    { x: 1152 + 120, z: 1152 },        // CBD
    { x: 1344, z: 1056 },              // financial
    { x: 1152, z: 768 },               // shopping
    { x: 1248, z: 1584 },              // entertainment
    { x: 672, z: 576 },                // university-ish west
    { x: 2016, z: 1824 },              // harbor
  ];
  const s = spots[Math.floor(rng() * spots.length)];
  return { x: s.x + (rng() - 0.5) * 160, z: s.z + (rng() - 0.5) * 160 };
}
