// Missions & activities: an 8-mission story chain plus repeatable work
// (taxi fares, courier runs, street races, bus route). Drives the city
// marker/GPS objective system and passenger NPCs.
import { clamp, formatMoney } from '../core/utils.js';
import { districtById, CITY } from '../world/districts.js';
import { P } from '../world/roads.js';

function blockCenter(i, j) { return { x: i * P + P / 2, z: j * P + P / 2 }; }

export class Missions {
  constructor(game) {
    this.game = game;
    this.storyIndex = 0;
    this.completed = new Set();
    this.current = null;   // running story/activity runner
    this.taxiLifetimeFares = 0;
    this._rng = Math.random;
  }

  /* ---------------- helpers ---------------- */
  roadPointOf(x, z) {
    const g = this.game;
    const id = g.world.graph.nearest(x, z);
    const [rx, rz] = g.world.graph.pos(id);
    return { x: rx, z: rz };
  }

  districtPoint(id, rng = Math.random) {
    const d = districtById(id);
    const [i0, j0, i1, j1] = d.rect;
    const i = i0 + Math.floor(rng() * (i1 - i0 + 1));
    const j = j0 + Math.floor(rng() * (j1 - j0 + 1));
    const c = blockCenter(i, j);
    return this.roadPointOf(c.x, c.z);
  }

  districtCenter(id) {
    const d = districtById(id);
    const [i0, j0, i1, j1] = d.rect;
    const c = blockCenter(Math.round((i0 + i1) / 2), Math.round((j0 + j1) / 2));
    return this.roadPointOf(c.x, c.z);
  }

  /* ---------------- story definitions ---------------- */
  storyDefs() {
    const dp = (id) => this.districtPoint(id);
    const dc = (id) => this.districtCenter(id);
    return [
      {
        id: 'first-contact', title: 'First Contact', reward: 150, respect: 1,
        desc: 'Marcus Vale wants to meet you outside the café in the Shopping District.',
        build: () => [
          { type: 'goto', at: dc('shopping'), text: 'Meet Marcus outside the café', interact: 'Talk to Marcus', lines: ['Marcus: "You must be the new driver everyone talks about."', 'Marcus: "I run logistics for half the city. Work with me and you\'ll never want for jobs."'] },
        ],
      },
      {
        id: 'wheels', title: 'Get Wheels', reward: 200, respect: 1,
        desc: 'Visit the Meridian Motors dealership in the CBD and buy your first vehicle.',
        build: () => [
          { type: 'goto', at: dc('cbd'), text: 'Visit Meridian Motors dealership', interact: 'Browse vehicles', action: () => this.game.ui.openDealer() },
          { type: 'ownVehicle', text: 'Buy a vehicle from the dealership' },
        ],
      },
      {
        id: 'taxi-intro', title: 'Taxi Shift', reward: 250, respect: 1,
        desc: 'Marcus fixed you a taxi shift. Complete 2 fares around the city.',
        build: () => [{ type: 'taxi', count: 2, text: 'Complete taxi fares' }],
      },
      {
        id: 'harbor-parcel', title: 'Parcel for the Harbor', reward: 600, respect: 2,
        desc: 'Collect a parcel in the Shopping District and deliver it to the harbor warehouses.',
        build: () => [
          { type: 'goto', at: dp('shopping'), text: 'Pick up the parcel', interact: 'Collect parcel', vehicle: false },
          { type: 'goto', at: dc('harbor'), text: 'Deliver the parcel to the harbor', vehicle: true, interact: 'Hand over the parcel' },
        ],
      },
      {
        id: 'street-circuit', title: 'Street Circuit', reward: 800, respect: 2,
        desc: 'Beat the checkpoint circuit around the CBD. Fast driving gets noticed — keep it smooth.',
        build: () => [{ type: 'race', around: 'cbd', par: 95, text: 'Reach every checkpoint before the clock runs out' }],
      },
      {
        id: 'night-documents', title: 'Night Documents', reward: 700, respect: 2,
        desc: 'Collect sealed documents from a Financial District tower and deliver them to the club.',
        build: () => [
          { type: 'goto', at: dp('financial'), text: 'Collect the documents', interact: 'Pick up documents' },
          { type: 'goto', at: dc('entertainment'), text: 'Deliver documents to the club', interact: 'Hand over documents', vehicle: true },
        ],
      },
      {
        id: 'airport-run', title: 'Airport Run', reward: 900, respect: 3,
        desc: 'Pick up a passenger at the luxury hotel and drive them to the airport.',
        build: () => [{ type: 'passenger', pickup: dc('luxury'), dropoff: dc('airport'), text: 'Drive your passenger to the airport' }],
      },
      {
        id: 'grand-tour', title: 'The Grand Tour', reward: 2500, respect: 5,
        desc: 'Three parcels, three districts, one clock. Marcus is counting on you.',
        build: () => [
          { type: 'goto', at: dc('industrial'), text: 'Parcel 1: collect in the Industrial District', interact: 'Collect parcel' },
          { type: 'goto', at: dc('university'), text: 'Deliver to the university mills', vehicle: true, interact: 'Deliver parcel' },
          { type: 'goto', at: dc('oldtown'), text: 'Parcel 2: collect in Old Town', interact: 'Collect parcel' },
          { type: 'goto', at: dc('residential'), text: 'Deliver to the residential north', vehicle: true, interact: 'Deliver parcel' },
          { type: 'passenger', pickup: dc('entertainment'), dropoff: dc('harbor'), text: 'Finale: take your guest to the harbor' },
        ],
      },
    ];
  }

  nextStory() {
    const defs = this.storyDefs();
    return this.storyIndex < defs.length ? defs[this.storyIndex] : null;
  }

  /* ---------------- lifecycle ---------------- */
  startStory() {
    const def = this.nextStory();
    if (!def || this.current) return false;
    this.current = this._makeRunner(def, 'story');
    this._beginStep();
    this.game.ui.toast(def.title.toUpperCase());
    this.game.audio.play('success');
    return true;
  }

  startActivity(kind) {
    if (this.current) { this.game.ui.notify('Finish your current job first', 'warn'); return false; }
    const def = {
      id: 'act-' + kind, kind,
      title: { taxi: 'Taxi Driver', courier: 'Courier Run', race: 'Street Race', bus: 'Bus Route' }[kind],
      reward: 0, respect: 0,
      desc: '', build: () => [this._activityStep(kind)],
    };
    this.current = this._makeRunner(def, 'activity');
    this._beginStep();
    this.game.ui.toast(def.title.toUpperCase());
    return true;
  }

  _activityStep(kind) {
    if (kind === 'taxi') return { type: 'taxi', count: 3, text: 'Complete taxi fares' };
    if (kind === 'courier') return { type: 'courier', text: 'Deliver the parcel' };
    if (kind === 'race') return { type: 'race', around: this._nearDistrict(), par: 110, text: 'Beat the checkpoint circuit' };
    if (kind === 'bus') return { type: 'bus', text: 'Drive the bus route: reach each stop' };
    return { type: 'taxi', count: 1 };
  }

  _nearDistrict() {
    const g = this.game;
    const ids = ['cbd', 'shopping', 'entertainment', 'oldtown', 'residential', 'university', 'harbor', 'luxury'];
    const p = g.player.pos;
    let best = ids[0], bd = Infinity;
    for (const id of ids) {
      const c = this.districtCenter(id);
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < bd) { bd = d; best = id; }
    }
    return best;
  }

  _makeRunner(def, mode) {
    return { def, mode, steps: def.build(), idx: 0, data: {}, done: false };
  }

  stopCurrent(silent = false) {
    if (!this.current) return;
    this._cleanupStep();
    this.current = null;
    this.game.clearMarker();
    this.game.ui.setObjective(null);
    if (!silent) this.game.ui.notify('Job cancelled');
  }

  /* ---------------- step machinery ---------------- */
  _beginStep() {
    const r = this.current;
    if (!r) return;
    r.data = {};
    const step = r.steps[r.idx];
    if (!step) { this._completeCurrent(); return; }
    this.game.ui.setObjective(step.text || r.def.title);
    switch (step.type) {
      case 'goto':
        this._setMarker(step.at.x, step.at.z, 0xd4af6a);
        break;
      case 'ownVehicle':
        this.game.clearMarker();
        break;
      case 'taxi':
        r.data.fares = 0;
        this._nextFare();
        break;
      case 'courier':
        r.data.pickup = this.districtPoint(this._randomDistrictFar());
        this._setMarker(r.data.pickup.x, r.data.pickup.z, 0x5fd08a);
        r.data.phase = 'pickup';
        break;
      case 'race':
        r.data.checkpoints = this._raceCheckpoints(step.around);
        r.data.cp = 0;
        r.data.time = 0;
        r.data.elapsed = 0;
        this._setMarker(r.data.checkpoints[0].x, r.data.checkpoints[0].z, 0xff5a3c);
        break;
      case 'passenger':
        this._spawnPassenger(step.pickup);
        this._setMarker(step.pickup.x, step.pickup.z, 0x4fc3e8);
        r.data.phase = 'pickup';
        break;
      case 'bus':
        r.data.stops = this._busStops();
        r.data.stop = 0;
        this._setMarker(r.data.stops[0].x, r.data.stops[0].z, 0x5fd08a);
        break;
    }
  }

  _setMarker(x, z, color) {
    this.game.setMarker(x, z, { color, label: this.current ? this.current.def.title : '' });
  }

  _advance() {
    const r = this.current;
    if (!r) return;
    this._cleanupStep();
    r.idx++;
    if (r.idx >= r.steps.length) { this._completeCurrent(); return; }
    this._beginStep();
  }

  _cleanupStep() {
    const r = this.current;
    if (!r) return;
    if (r.data.passengerNpc) {
      r.data.passengerNpc.rig.group.visible = false;
      this.game.people._despawn(r.data.passengerNpc);
      r.data.passengerNpc = null;
    }
  }

  _completeCurrent() {
    const r = this.current;
    if (!r) return;
    this._cleanupStep();
    const reward = r.def.reward || 0;
    if (r.mode === 'story') {
      this.completed.add(r.def.id);
      this.storyIndex++;
      if (reward > 0) this.game.economy.addCash(reward, r.def.title + ' complete');
      if (r.def.respect) this.game.economy.addRespect(r.def.respect);
      this.game.audio.play('success');
      this.game.ui.toast('MISSION COMPLETE');
      this.game.ui.notify(`${r.def.title} complete — ${formatMoney(reward)}`, 'good');
    } else {
      this.game.ui.notify('Job finished — start another from the phone or missions screen', 'good');
    }
    this.current = null;
    this.game.clearMarker();
    this.game.ui.setObjective(null);
    this.game.ui.refreshMissions();
    if (this.storyIndex < this.storyDefs().length && r.mode === 'story') {
      this.game.ui.notify('New mission available — press J or check your phone', 'good');
      this.game.audio.play('phone');
    }
  }

  /* ---------------- passenger NPCs ---------------- */
  _spawnPassenger(point) {
    const g = this.game;
    const npc = g.people._spawnNPC(point.x, point.z);
    if (!npc) return null;
    npc.pos.set(point.x, 0, point.z);
    npc.state = 'idle';
    npc.timer = 99999;
    npc.indoors = false;
    npc.path = [];
    npc.rig.group.visible = true;
    npc.isPassenger = true;
    if (this.current) this.current.data.passengerNpc = npc;
    return npc;
  }

  _releasePassenger(npc, point) {
    if (!npc) return;
    npc.pos.set(point.x, 0, point.z);
    npc.state = 'idle';
    npc.timer = 10;
    npc.indoors = false;
    npc.isPassenger = false;
    npc.rig.group.visible = true;
  }

  /* ---------------- per-frame update ---------------- */
  update(dt) {
    const r = this.current;
    if (!r || r.done) return;
    const g = this.game;
    const p = g.player;
    const step = r.steps[r.idx];
    if (!step) return;
    const inVeh = !!p.inVehicle;

    switch (step.type) {
      case 'goto': {
        const d = Math.hypot(step.at.x - p.pos.x, step.at.z - p.pos.z);
        const radius = step.vehicle ? (inVeh ? 16 : 2.5) : 7;
        if (!step.interact && d < radius) {
          if (step.vehicle && !inVeh) break;
          this._advance();
        }
        break;
      }
      case 'ownVehicle': {
        if (g.economy.ownedVehicles.length > 0) this._advance();
        break;
      }
      case 'taxi':
        this._updateFare(dt, step);
        break;
      case 'passenger': {
        // keep passenger waiting at pickup
        const npc = r.data.passengerNpc;
        if (r.data.phase === 'pickup' && npc) {
          npc.pos.copy(npc.pos); // hold position
          npc.state = 'idle'; npc.timer = 99999;
          npc.rig.group.position.set(npc.pos.x, g.world.groundHeight(npc.pos.x, npc.pos.z), npc.pos.z);
        }
        const at = r.data.phase === 'pickup' ? step.pickup : step.dropoff;
        const d = Math.hypot(at.x - p.pos.x, at.z - p.pos.z);
        if (r.data.phase === 'pickup') {
          if (d < 7 && (!inVeh || Math.abs((p.inVehicle || {}).speed || 0) < 2)) {
            this._boardPassenger(step);
          }
        } else if (d < 9 && inVeh && Math.abs(p.inVehicle.speed) < 2.5) {
          this._alightPassenger(step);
        }
        break;
      }
      case 'courier': {
        if (r.data.phase === 'pickup') {
          const d = Math.hypot(r.data.pickup.x - p.pos.x, r.data.pickup.z - p.pos.z);
          if (d < 7 && !r.data.waitInteract) {
            this._completeCourierPickup(step);
          }
        } else {
          const d = Math.hypot(r.data.dropoff.x - p.pos.x, r.data.dropoff.z - p.pos.z);
          if (d < 9) {
            const distM = r.data.routeDist || 800;
            const pay = Math.round(140 + distM * 0.35);
            g.economy.addCash(pay, 'Courier delivery');
            g.economy.addRespect(1);
            this._advance();
          }
        }
        break;
      }
      case 'race': {
        r.data.elapsed += dt;
        const cp = r.data.checkpoints[r.data.cp];
        if (cp) {
          const d = Math.hypot(cp.x - p.pos.x, cp.z - p.pos.z);
          if (d < 16) {
            g.audio.play('cash');
            g.effects.spawnSparks({ x: cp.x, y: 2, z: cp.z }, 10);
            r.data.cp++;
            if (r.data.cp >= r.data.checkpoints.length) {
              const t = r.data.elapsed;
              const bonus = t <= step.par ? 1 : t <= step.par * 1.5 ? 0.6 : 0.35;
              if (r.mode === 'story') {
                const pay = Math.round(r.def.reward * bonus);
                this._completeCurrentWith(pay, t <= step.par);
              } else {
                const pay = Math.round(420 * bonus);
                g.economy.addCash(pay, t <= step.par ? 'Race won' : 'Race finished');
                this._advance();
              }
              return;
            }
            const ncp = r.data.checkpoints[r.data.cp];
            this._setMarker(ncp.x, ncp.z, 0xff5a3c);
          }
        }
        break;
      }
      case 'bus': {
        const stop = r.data.stops[r.data.stop];
        if (stop) {
          const d = Math.hypot(stop.x - p.pos.x, stop.z - p.pos.z);
          if (d < 10 && inVeh && Math.abs(p.inVehicle.speed) < 3) {
            g.economy.addCash(90, 'Bus stop');
            g.ui.toast(`STOP ${r.data.stop + 1}/${r.data.stops.length}`);
            r.data.stop++;
            if (r.data.stop >= r.data.stops.length) { this._advance(); return; }
            const ns = r.data.stops[r.data.stop];
            this._setMarker(ns.x, ns.z, 0x5fd08a);
          }
        }
        break;
      }
    }
  }

  _completeCurrentWith(pay, won) {
    const r = this.current;
    if (!r) return;
    const orig = r.def.reward;
    r.def.reward = pay;
    this.game.ui.notify(won ? 'Circuit cleared in time!' : 'Circuit finished — reduced payout', won ? 'good' : 'warn');
    this._completeCurrent();
    r.def.reward = orig;
  }

  /* ---------------- interact at marker ---------------- */
  nearInteract() {
    const r = this.current;
    if (!r) return null;
    const g = this.game;
    const step = r.steps[r.idx];
    if (!step) return null;
    const p = g.player;
    if (step.type === 'goto' && step.interact) {
      const d = Math.hypot(step.at.x - p.pos.x, step.at.z - p.pos.z);
      if (d < (step.vehicle ? 16 : 6)) return { label: step.interact, action: () => this._markerInteract(step) };
    }
    if (step.type === 'courier' && r.data.phase === 'pickup') {
      const d = Math.hypot(r.data.pickup.x - p.pos.x, r.data.pickup.z - p.pos.z);
      if (d < 7) return { label: 'Collect parcel', action: () => this._completeCourierPickup(step) };
    }
    if (step.type === 'passenger' && r.data.phase === 'pickup') {
      const d = Math.hypot(step.pickup.x - p.pos.x, step.pickup.z - p.pos.z);
      if (d < 7) return { label: 'Passenger waiting — let them board', action: () => this._boardPassenger(step) };
    }
    return null;
  }

  _markerInteract(step) {
    if (step.lines) {
      for (const line of step.lines) this.game.ui.notify(line, 'good');
      this.game.audio.play('phone');
    }
    if (step.action) step.action();
    // ownVehicle step completes on purchase; others complete now
    if (step.type === 'goto') this._advance();
  }

  /* ---------------- taxi fares ---------------- */
  _nextFare() {
    const r = this.current;
    const p = this.game.player.pos;
    // pickup: a road point 250-700 m away
    let pickup = null;
    for (let t = 0; t < 30 && !pickup; t++) {
      const c = this.districtPoint(this._randomDistrictFar());
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d > 180 && d < 1200) pickup = c;
    }
    if (!pickup) pickup = this.districtPoint('cbd');
    r.data.pickup = pickup;
    r.data.phase = 'toPickup';
    this._spawnPassenger(pickup);
    this._setMarker(pickup.x, pickup.z, 0xf2c020);
    this.game.ui.setObjective(`Taxi: pick up your passenger (${r.data.fares + 1}/${r.steps[r.idx].count})`);
  }

  _updateFare(dt, step) {
    const r = this.current;
    const g = this.game;
    const p = g.player;
    const npc = r.data.passengerNpc;
    if (r.data.phase === 'toPickup' && npc) {
      npc.state = 'idle'; npc.timer = 99999;
      npc.rig.group.position.set(npc.pos.x, g.world.groundHeight(npc.pos.x, npc.pos.z), npc.pos.z);
      npc.rig.group.rotation.y = Math.atan2(p.pos.x - npc.pos.x, p.pos.z - npc.pos.z);
    }
    if (r.data.phase === 'toPickup') {
      const d = Math.hypot(r.data.pickup.x - p.pos.x, r.data.pickup.z - p.pos.z);
      if (d < 8 && p.inVehicle && Math.abs(p.inVehicle.speed) < 2) {
        // board
        let dropoff = null;
        for (let t = 0; t < 30 && !dropoff; t++) {
          const c = this.districtPoint(this._randomDistrictFar());
          const dd = Math.hypot(c.x - r.data.pickup.x, c.z - r.data.pickup.z);
          if (dd > 500) dropoff = c;
        }
        if (!dropoff) dropoff = this.districtPoint('cbd');
        r.data.dropoff = dropoff;
        r.data.routeDist = Math.hypot(dropoff.x - r.data.pickup.x, dropoff.z - r.data.pickup.z);
        r.data.phase = 'toDropoff';
        if (npc) { npc.rig.group.visible = false; npc.state = 'boarded'; }
        this._setMarker(dropoff.x, dropoff.z, 0xf2c020);
        this.game.ui.setObjective('Taxi: drive your passenger to the destination');
        this.game.ui.notify('Passenger aboard — mind the driving', 'good');
      }
    } else if (r.data.phase === 'toDropoff') {
      const d = Math.hypot(r.data.dropoff.x - p.pos.x, r.data.dropoff.z - p.pos.z);
      if (d < 10 && p.inVehicle && Math.abs(p.inVehicle.speed) < 2.5) {
        const fare = Math.round(110 + r.data.routeDist * 0.55);
        const tip = Math.round(fare * (this.game.playerDamageRating() || 0) * 0.2);
        g.economy.addCash(fare + tip, tip > 40 ? 'Taxi fare + tip' : 'Taxi fare');
        g.economy.addRespect(1);
        this.taxiLifetimeFares++;
        r.data.fares++;
        g.ui.notify('Passenger left happy', 'good');
        // release passenger npc at dropoff then despawn
        this._cleanupStep();
        if (r.data.fares >= step.count) { this._advance(); return; }
        this._nextFare();
      }
    }
  }

  _boardPassenger(step) {
    const r = this.current;
    const npc = r.data.passengerNpc;
    if (npc) { npc.rig.group.visible = false; npc.state = 'boarded'; }
    r.data.phase = 'dropoff';
    this._setMarker(step.dropoff.x, step.dropoff.z, 0x4fc3e8);
    this.game.ui.setObjective(step.text || 'Drive to the destination');
    this.game.ui.notify('Passenger aboard', 'good');
  }

  _alightPassenger(step) {
    const r = this.current;
    const total = Math.hypot(step.dropoff.x - step.pickup.x, step.dropoff.z - step.pickup.z);
    const pay = Math.round(180 + total * 0.5);
    this.game.economy.addCash(pay, 'Passenger delivery');
    this.game.economy.addRespect(2);
    this._cleanupStep();
    this._advance();
  }

  _completeCourierPickup(step) {
    const r = this.current;
    const from = r.data.pickup;
    let to = null;
    for (let t = 0; t < 30 && !to; t++) {
      const c = this.districtPoint(this._randomDistrictFar());
      if (Math.hypot(c.x - from.x, c.z - from.z) > 600) to = c;
    }
    if (!to) to = this.districtPoint('cbd');
    r.data.dropoff = to;
    r.data.routeDist = Math.hypot(to.x - from.x, to.z - from.z);
    r.data.phase = 'dropoff';
    this._setMarker(to.x, to.z, 0x5fd08a);
    this.game.ui.setObjective('Courier: deliver the parcel');
    this.game.audio.play('click');
  }

  _randomDistrictFar() {
    const ids = ['cbd', 'financial', 'shopping', 'entertainment', 'oldtown', 'university', 'luxury', 'residential', 'industrial', 'harbor', 'airport'];
    return ids[Math.floor(Math.random() * ids.length)];
  }

  _raceCheckpoints(districtId) {
    const d = districtById(districtId);
    const [i0, j0, i1, j1] = d.rect;
    const pts = [];
    const corners = [
      [i0, j0], [i1, j0], [i1, j1], [i0, j1],
      [Math.round((i0 + i1) / 2), j0], [i1, Math.round((j0 + j1) / 2)],
      [Math.round((i0 + i1) / 2), j1], [i0, Math.round((j0 + j1) / 2)],
    ];
    for (const [i, j] of corners) {
      const c = blockCenter(i, j);
      pts.push(this.roadPointOf(c.x, c.z));
    }
    return pts;
  }

  _busStops() {
    const ids = ['cbd', 'shopping', 'university', 'residential', 'oldtown', 'entertainment', 'cbd'];
    return ids.map((id) => this.districtCenter(id));
  }

  /* ---------------- persistence ---------------- */
  serialize() {
    return { storyIndex: this.storyIndex, completed: [...this.completed], taxiLifetimeFares: this.taxiLifetimeFares };
  }

  deserialize(d) {
    if (!d) return;
    this.storyIndex = d.storyIndex || 0;
    this.completed = new Set(d.completed || []);
    this.taxiLifetimeFares = d.taxiLifetimeFares || 0;
  }

  reset() {
    this.stopCurrent(true);
    this.storyIndex = 0;
    this.completed.clear();
    this.taxiLifetimeFares = 0;
  }
}
