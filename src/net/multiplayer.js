// Accounts (optional backend, or fully offline local accounts) and private
// multiplayer rooms (max 8 players) over a WebSocket relay.
// The relay server lives in server/server.cjs and can be deployed on any
// free-tier host that supports WebSockets (Render, Fly.io, Railway, a VPS...).
import * as THREE from 'three';
import { CharacterRig } from '../player/character.js';
import { getUser, putUser, hashPassword } from '../core/save.js';

export class Auth {
  constructor(game) {
    this.game = game;
    this.user = null;
    try { this.user = JSON.parse(localStorage.getItem('meridian-user') || 'null'); } catch (e) { /* ignore */ }
  }

  get loggedIn() { return !!this.user; }
  get name() { return this.user ? this.user.username : ''; }

  _server() { return (this.game.settings.get('authServer') || '').replace(/\/$/, ''); }

  async register(username, password) {
    username = (username || '').trim();
    if (username.length < 3) return { ok: false, msg: 'Username needs at least 3 characters.' };
    if (password.length < 6) return { ok: false, msg: 'Password needs at least 6 characters.' };
    const server = this._server();
    if (server) {
      try {
        const r = await fetch(`${server}/api/register`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password }),
        });
        const data = await r.json();
        if (!r.ok || !data.ok) return { ok: false, msg: data.msg || 'Registration failed.' };
        this._setSession({ username, token: data.token });
        return { ok: true };
      } catch (e) { return { ok: false, msg: 'Could not reach the account server.' }; }
    }
    const existing = await getUser(username.toLowerCase());
    if (existing) return { ok: false, msg: 'That username is taken.' };
    const hash = await hashPassword(password);
    await putUser({ username: username.toLowerCase(), display: username, hash, created: Date.now() });
    this._setSession({ username });
    return { ok: true };
  }

  async login(username, password) {
    username = (username || '').trim();
    if (!username || !password) return { ok: false, msg: 'Enter a username and password.' };
    const server = this._server();
    if (server) {
      try {
        const r = await fetch(`${server}/api/login`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password }),
        });
        const data = await r.json();
        if (!r.ok || !data.ok) return { ok: false, msg: data.msg || 'Login failed.' };
        this._setSession({ username, token: data.token });
        return { ok: true };
      } catch (e) { return { ok: false, msg: 'Could not reach the account server.' }; }
    }
    const user = await getUser(username.toLowerCase());
    if (!user) return { ok: false, msg: 'No such account. Register first.' };
    const hash = await hashPassword(password);
    if (hash !== user.hash) return { ok: false, msg: 'Incorrect password.' };
    this._setSession({ username: user.display || username });
    return { ok: true };
  }

  logout() {
    this.user = null;
    try { localStorage.removeItem('meridian-user'); } catch (e) { /* ignore */ }
  }

  _setSession(u) {
    this.user = u;
    try { localStorage.setItem('meridian-user', JSON.stringify(u)); } catch (e) { /* ignore */ }
    if (this.game.settings) this.game.settings.set('playerName', u.username);
  }
}

export class Multiplayer {
  constructor(game) {
    this.game = game;
    this.ws = null;
    this.connected = false;
    this.code = null;
    this.peers = new Map(); // id -> {id, name, target{}, rig, vehicle, lastSeen, custom}
    this.me = null;
    this._sendTimer = 0;
  }

  get serverUrl() { return (this.game.settings.get('mpServer') || '').trim(); }

  _status(msg, ok) {
    if (this.game.ui && this.game.ui.setMpStatus) this.game.ui.setMpStatus(msg, ok);
  }

  connect() {
    const url = this.serverUrl;
    if (!url) {
      this._status('No server configured. Set the multiplayer server URL in Settings → Gameplay (see README).', false);
      return false;
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return true;
    try {
      const ws = new WebSocket(url);
      this.ws = ws;
      ws.onopen = () => {
        this.connected = true;
        this._status(`Connected to ${url}`, true);
      };
      ws.onmessage = (ev) => this._onMessage(ev);
      ws.onerror = () => { this._status('Connection error — check the server URL.', false); };
      ws.onclose = () => {
        this.connected = false;
        this._clearPeers();
        this._status('Disconnected from server.', false);
        if (this.game.ui && this.game.ui.hideMpRoom) this.game.ui.hideMpRoom();
      };
      return true;
    } catch (e) {
      this._status('Invalid server URL.', false);
      return false;
    }
  }

  createRoom(name) {
    if (!this.connect()) return;
    const send = () => this._send({ t: 'create', name: name || this.game.settings.get('playerName') || 'Player' });
    if (this.ws.readyState === WebSocket.OPEN) send();
    else this.ws.addEventListener('open', send, { once: true });
  }

  joinRoom(code, name) {
    code = (code || '').trim().toUpperCase();
    if (code.length !== 6) { this._status('Room codes are 6 characters.', false); return; }
    if (!this.connect()) return;
    const send = () => this._send({ t: 'join', code, name: name || this.game.settings.get('playerName') || 'Player' });
    if (this.ws.readyState === WebSocket.OPEN) send();
    else this.ws.addEventListener('open', send, { once: true });
  }

  _send(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj));
  }

  _onMessage(ev) {
    let msg;
    try { msg = JSON.parse(ev.data); } catch (e) { return; }
    const ui = this.game.ui;
    switch (msg.t) {
      case 'created':
      case 'joined':
        this.code = msg.code;
        this.me = msg.you;
        this._syncPeerList(msg.peers || []);
        if (ui && ui.showMpRoom) ui.showMpRoom(this.code, this._peerNames());
        this._status(`In room ${this.code}`, true);
        break;
      case 'peer-join':
        this._ensurePeer(msg.id, msg.name);
        if (ui && ui.refreshMpPlayers) ui.refreshMpPlayers(this._peerNames());
        break;
      case 'peer-leave':
        this._removePeer(msg.id);
        if (ui && ui.refreshMpPlayers) ui.refreshMpPlayers(this._peerNames());
        break;
      case 'peer-state': {
        const peer = this._ensurePeer(msg.id, msg.name);
        if (peer) {
          peer.target = msg.state;
          peer.lastSeen = performance.now();
          if (msg.state.custom) peer.custom = msg.state.custom;
        }
        break;
      }
      case 'error':
        this._status(msg.msg || 'Server error.', false);
        break;
    }
  }

  _peerNames() {
    const list = [];
    if (this.me) list.push({ id: this.me, name: this.game.settings.get('playerName') || 'You', you: true });
    for (const p of this.peers.values()) list.push({ id: p.id, name: p.name });
    return list;
  }

  _syncPeerList(peers) {
    const seen = new Set();
    for (const p of peers) {
      if (p.id === this.me) continue;
      seen.add(p.id);
      this._ensurePeer(p.id, p.name);
    }
    for (const id of [...this.peers.keys()]) if (!seen.has(id)) this._removePeer(id);
  }

  _ensurePeer(id, name) {
    if (!id || id === this.me) return null;
    let peer = this.peers.get(id);
    if (!peer) {
      peer = {
        id, name: name || 'Player',
        pos: new THREE.Vector3(0, 0, 0), heading: 0, speed: 0,
        target: null, rig: null, vehicle: null, vehicleSpec: null,
        lastSeen: performance.now(), custom: null, hasPos: false,
      };
      this.peers.set(id, peer);
    }
    if (name) peer.name = name;
    return peer;
  }

  _removePeer(id) {
    const peer = this.peers.get(id);
    if (!peer) return;
    if (peer.rig) this.game.scene.remove(peer.rig.group);
    if (peer.vehicle && peer.vehicle.dispose) peer.vehicle.dispose();
    this.peers.delete(id);
  }

  _clearPeers() {
    for (const id of [...this.peers.keys()]) this._removePeer(id);
    this.code = null;
    this.me = null;
  }

  leaveRoom() {
    this._send({ t: 'leave' });
    this._clearPeers();
    if (this.ws) { try { this.ws.close(); } catch (e) { /* ignore */ } this.ws = null; }
    this.connected = false;
    if (this.game.ui && this.game.ui.hideMpRoom) this.game.ui.hideMpRoom();
    this._status('Offline — single player', false);
  }

  sendState(dt) {
    if (!this.connected || !this.code) return;
    this._sendTimer -= dt;
    if (this._sendTimer > 0) return;
    this._sendTimer = 0.1;
    const g = this.game;
    const p = g.player;
    if (!p) return;
    const veh = g.vehicle && g.vehicle.isDriving ? g.vehicle : null;
    this._send({
      t: 'state',
      state: {
        x: p.pos.x, y: p.pos.y, z: p.pos.z,
        heading: p.heading,
        speed: p.speed,
        inVehicle: veh ? veh.specKey : null,
        vx: veh ? veh.pos.x : 0, vy: veh ? veh.pos.y : 0, vz: veh ? veh.pos.z : 0,
        vheading: veh ? veh.heading : 0, vspeed: veh ? veh.speed : 0,
        custom: g.playerCustom || {},
        name: g.settings.get('playerName') || 'Player',
      },
    });
  }

  update(dt) {
    const now = performance.now();
    for (const peer of this.peers.values()) {
      const t = peer.target;
      if (t && peer.hasPos === false && t.x !== undefined) peer.hasPos = true;
      if (!peer.hasPos || !t) { if (peer.rig) peer.rig.group.visible = false; continue; }

      // stale peers fade out
      const stale = now - peer.lastSeen > 30000;

      if (t.inVehicle) {
        if (!peer.vehicle || peer.vehicleSpec !== t.inVehicle) {
          if (peer.vehicle) peer.vehicle.dispose();
          const { Vehicle } = this._vehicleClass();
          peer.vehicle = new Vehicle(this.game, t.inVehicle, t.vx, t.vy, t.vheading, {});
          peer.vehicleSpec = t.inVehicle;
        }
        const v = peer.vehicle;
        v.pos.x = damp3(v.pos.x, t.vx, dt);
        v.pos.z = damp3(v.pos.z, t.vz, dt);
        v.heading = angleLerpN(v.heading, t.vheading || 0, 1 - Math.exp(-10 * dt));
        v.group.position.copy(v.pos);
        v.group.rotation.y = v.heading;
        v.pos.y = t.vy || 0;
        if (peer.rig) peer.rig.group.visible = false;
      } else {
        if (peer.vehicle) { peer.vehicle.dispose(); peer.vehicle = null; peer.vehicleSpec = null; }
        if (!peer.rig) {
          peer.rig = new CharacterRig(this.game.materials, { custom: peer.custom || {} });
          this.game.scene.add(peer.rig.group);
        }
        if (peer.custom) peer.rig.customize(peer.custom);
        peer.pos.x = damp3(peer.pos.x, t.x, dt);
        peer.pos.z = damp3(peer.pos.z, t.z, dt);
        peer.pos.y = t.y || 0;
        peer.heading = angleLerpN(peer.heading, t.heading || 0, 1 - Math.exp(-10 * dt));
        peer.rig.group.position.copy(peer.pos);
        peer.rig.group.rotation.y = peer.heading;
        peer.rig.group.visible = !stale;
        peer.rig.update(dt, t.speed || 0);
      }
      if (stale && peer.rig) peer.rig.group.visible = false;
    }
  }

  _vehicleClass() {
    // lazy require to avoid a circular import at module init
    return { Vehicle: this.game._VehicleClass };
  }
}

function damp3(a, b, dt) { return a + (b - a) * (1 - Math.exp(-12 * dt)); }
function angleLerpN(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
