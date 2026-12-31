// Police & emergency response: wanted level, pursuit units with sirens and
// chase driving, bust detection, fines and wanted decay when you lay low.
import * as THREE from 'three';
import { clamp } from '../core/utils.js';
import { ChaseDriver } from '../vehicles/traffic.js';

const CRIME_HEAT = {
  reckless: 22,      // km/h impact / close call
  hitped: 45,
  theft: 35,
  destruction: 30,
  racing: 12,
  speeding: 6,
};

export class Police {
  constructor(game) {
    this.game = game;
    this.wanted = 0;        // 0..5 stars
    this.heat = 0;          // progress toward next star
    this.units = [];
    this._crimeTimer = 0;
    this._bustTimer = 0;
    this._spawnTimer = 0;
    this._despawnTimer = 0;
    this._speedTimer = 0;
  }

  desiredUnits() {
    if (this.wanted === 0) return 0;
    return Math.min(1 + this.wanted, 5);
  }

  report(type, opts = {}) {
    const sev = opts.severity ?? 1;
    const base = CRIME_HEAT[type] ?? 10;
    this.heat += base * sev;
    this._crimeTimer = 14;
    this._updateStars();
    if (type === 'hitped') this.game.ui.notify('Witnesses saw everything', 'warn');
    if (type === 'theft') this.game.ui.notify('Vehicle theft reported', 'warn');
  }

  _updateStars() {
    while (this.heat >= 100 && this.wanted < 5) {
      this.heat -= 100;
      this.wanted += 1;
      this.game.audio.play('fail');
      this.game.ui.toast(`WANTED ${'★'.repeat(this.wanted)}`);
      this.game.ui.notify(this.wanted >= 3 ? 'Major police response dispatched' : 'Police are looking for you', 'warn');
    }
    if (this.wanted === 0 && this.heat > 40) {
      // one suspected star warming up
    }
  }

  clearWanted() {
    this.wanted = 0;
    this.heat = 0;
    this._crimeTimer = 0;
    this._bustTimer = 0;
    for (const u of this.units) {
      u.ai = null;
      u.engineOn = true;
    }
    this.units = [];
    this.game.audio.setSiren(null);
  }

  _spawnUnit() {
    const g = this.game;
    const p = g.vehicle && g.vehicle.isDriving ? g.vehicle.pos : g.player.pos;
    // spawn on a road 130-220 m away
    const graph = g.world.graph;
    for (let t = 0; t < 20; t++) {
      const id = Math.floor(Math.random() * graph.count * graph.count);
      const [x, z] = graph.pos(id);
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < 120 || d > 230) continue;
      const v = g.traffic.spawnPolice(x, z);
      v.ai = new ChaseDriver(g.traffic, () => {
        if (g.vehicle && g.vehicle.isDriving) return { x: g.vehicle.pos.x, z: g.vehicle.pos.z, speed: g.vehicle.speed, heading: g.vehicle.heading };
        return { x: g.player.pos.x, z: g.player.pos.z, speed: g.player.speed, heading: g.player.heading };
      });
      v.heading = Math.atan2(p.x - x, p.z - z);
      this.units.push(v);
      return true;
    }
    return false;
  }

  update(dt) {
    const g = this.game;
    if (!g.player) return;
    this._crimeTimer = Math.max(0, this._crimeTimer - dt);

    // enforce unit count
    this._spawnTimer -= dt;
    const want = this.desiredUnits();
    if (this.units.length < want && this._spawnTimer <= 0) {
      this._spawnTimer = 2.2;
      this._spawnUnit();
    }
    // despawn units too far / no longer wanted
    const pp = g.player.pos;
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      const d = Math.hypot(u.pos.x - pp.x, u.pos.z - pp.z);
      if (this.wanted === 0 || (d > 480 && this.wanted < 2)) {
        u.ai = null;
        u.persistent = false;
        if (d > 480) u._remove = true;
        this.units.splice(i, 1);
      }
    }

    // siren follows nearest unit
    let nearest = null, nd = Infinity;
    for (const u of this.units) {
      const d = Math.hypot(u.pos.x - pp.x, u.pos.z - pp.z);
      if (d < nd) { nd = d; nearest = u; }
    }
    g.audio.setSiren(nearest ? nearest.pos : null);

    // speeding tickets (only when already somewhat wanted, to avoid spam)
    const veh = g.vehicle;
    if (veh && veh.isDriving && Math.abs(veh.kmh) > 95) {
      this._speedTimer += dt;
      if (this._speedTimer > 4) {
        this._speedTimer = 0;
        if (this.wanted > 0 && Math.random() < 0.5) this.report('speeding', { severity: 1 });
      }
    } else this._speedTimer = 0;

    // bust condition: pinned at low speed near a unit
    let busted = false;
    if (this.wanted > 0 && nearest) {
      const playerSpeed = veh && veh.isDriving ? Math.abs(veh.speed) : g.player.speed;
      if (nd < 5.5 && playerSpeed < 2.2) {
        this._bustTimer += dt;
        if (this._bustTimer > 1.4) busted = true;
      } else this._bustTimer = Math.max(0, this._bustTimer - dt * 2);
    } else this._bustTimer = Math.max(0, this._bustTimer - dt * 2);

    if (busted) {
      const fine = this.game.economy.fine(400 + this.wanted * 350);
      this.clearWanted();
      this.game.onPlayerBusted(fine);
      return;
    }

    // wanted decay when laying low
    if (this._crimeTimer <= 0) {
      const anyNear = nearest && nd < 70;
      if (!anyNear) {
        this.heat -= dt * 3.2;
        if (this.heat < 0) {
          if (this.wanted > 0) {
            this.wanted -= 1;
            this.heat = 30;
            this.game.ui.notify(this.wanted === 0 ? 'You lost the police' : 'Police lost your trail', 'good');
            this.game.audio.play('success');
          } else this.heat = 0;
        }
      }
    }
  }

  serialize() { return { wanted: 0, heat: 0 }; } // never persist an active chase

  reset() {
    this.clearWanted();
  }
}
