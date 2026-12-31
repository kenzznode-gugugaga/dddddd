// MERIDIAN CITY — main bootstrap & game orchestration.
// Wires renderer/post-processing, streaming world, player, traffic, citizens,
// economy, police, missions, weather/time, interiors, audio, UI, saves and
// multiplayer into a single playable loop.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { Materials } from './core/assets.js';
import { Input } from './core/input.js';
import { Settings } from './core/settings.js';
import { AudioEngine } from './core/audio.js';
import { TimeSystem } from './core/time.js';
import { Effects } from './core/effects.js';
import * as Saves from './core/save.js';
import { Colliders } from './world/colliders.js';
import { World } from './world/chunks.js';
import { InteriorManager, FLOOR_Y } from './world/interiors.js';
import { createWater, updateWater } from './world/water.js';
import { Player } from './player/player.js';
import { CameraController } from './player/camera.js';
import { TrafficManager } from './vehicles/traffic.js';
import { Vehicle } from './vehicles/vehicle.js';
import { People } from './world/people.js';
import { Economy } from './systems/economy.js';
import { Police } from './systems/police.js';
import { Missions } from './systems/missions.js';
import { Auth, Multiplayer } from './net/multiplayer.js';
import { UI } from './ui/ui.js';
import { clamp, damp, el } from './core/utils.js';
import { districtAt } from './world/districts.js';

const PANELS = ['map-screen', 'phone', 'settings-screen', 'custom-screen', 'inventory-screen', 'missions-screen', 'mp-screen', 'auth-screen', 'pause-screen', 'credits-screen'];

class Game {
  constructor() {
    this.state = 'loading';
    this.panel = null;
    this.paused = true;
    this.vehicle = null;
    this.interiorActive = false;
    this.floorY = 0;
    this.fpsAvg = 60;
    this.marker = null;
    this.routePts = null;
    this.playerCustom = { skin: 1, hairColor: 1, shirt: 2, pants: 0, shoes: 0, hairStyle: 1, accessory: 'none' };
    this.contacts = {
      _m: new Map(),
      add(name, arch) { if (!this._m.has(name)) this._m.set(name, arch || 'citizen'); },
      list() { return [...this._m.entries()]; },
    };
    this._VehicleClass = Vehicle;
    this._autoSaveTimer = 45;
    this._wasInterior = false;
    this._menuAngle = 0.6;
    this._elapsed = 0;
    this._disposed = false;
    this._wasDriving = false;
    this._lastNow = performance.now();

    this._initRenderer();
    this.settings = new Settings();
    this.audio = new AudioEngine();
    this.materials = new Materials();
    this.colliders = new Colliders();
    this.world = new World(this);
    this.interiors = new InteriorManager(this);
    this.time = new TimeSystem(this);
    this.effects = new Effects(this);
    this.water = createWater();
    this.scene.add(this.water);

    this.input = new Input(this.renderer.domElement);
    this.player = new Player(this);
    this.camera = new CameraController(this.cameraObj, this);
    this.traffic = new TrafficManager(this);
    this.people = new People(this);
    this.economy = new Economy(this);
    this.police = new Police(this);
    this.missions = new Missions(this);
    this.auth = new Auth(this);
    this.multiplayer = new Multiplayer(this);
    this.ui = new UI(this);

    this._buildMarker();
    this._spawnPlayerInitial();
    this.applyGraphics();
    this._bindEvents();
    this._boot();
  }

  /* ---------------- renderer ---------------- */
  _initRenderer() {
    const canvas = el('game-canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(window.innerWidth, window.innerHeight);

    this.scene = new THREE.Scene();
    this.cameraObj = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 6000);
    this.cameraObj.position.set(1152, 60, 1400);

    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      if ('environmentIntensity' in this.scene) this.scene.environmentIntensity = 0.32;
    } catch (e) {
      console.warn('Environment lighting unavailable:', e);
    }

    try {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.cameraObj));
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.32, 0.55, 0.82);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
      this._useBloom = true;
    } catch (e) {
      console.warn('Post-processing unavailable, rendering directly:', e);
      this.composer = null;
      this._useBloom = false;
    }
  }

  applyGraphics() {
    if (!this.settings) return;
    const s = this.settings;
    const pr = Math.min(window.devicePixelRatio || 1, s.get('pixelRatio') || 1.75);
    this.renderer.setPixelRatio(pr);
    if (this.composer) this.composer.setPixelRatio(pr);
    const shadows = s.get('shadows');
    if (this.renderer.shadowMap.enabled !== shadows) {
      this.renderer.shadowMap.enabled = shadows;
      for (const m of this.materials.all) m.needsUpdate = true;
      this.scene.traverse((o) => { if (o.isMesh && o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => { m.needsUpdate = true; }); } });
    }
    if (this.time) this.time.setShadowSize(s.get('shadowSize'));
    if (this.world) this.world.setQuality(s.get('quality'));
    this._useBloom = !!s.get('bloom');
    this.bloomPass.strength = s.get('quality') === 'ultra' ? 0.4 : 0.32;
    if (this.camera) {
      this.camera.sensitivity = 0.0022 * (s.get('sensitivity') || 1) * (s.get('invertY') ? -1 : 1);
      this.camera.fovBase = s.get('fov') || 62;
    }
    this.audio.setVolumes(s.get('masterVolume'), s.get('sfxVolume'), s.get('ambientVolume'));
    this._resize();
  }

  _resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.cameraObj.aspect = w / h;
    this.cameraObj.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) this.composer.setSize(w, h);
  }

  /* ---------------- setup ---------------- */
  _buildMarker() {
    this.markerGroup = new THREE.Group();
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffd76a, transparent: true, opacity: 0.3,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this.markerBeam = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 80, 12, 1, true), beamMat);
    this.markerBeam.position.y = 40;
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffd76a, transparent: true, opacity: 0.55,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this.markerRing = new THREE.Mesh(new THREE.RingGeometry(2.2, 3.0, 32), ringMat);
    this.markerRing.rotation.x = -Math.PI / 2;
    this.markerRing.position.y = 0.15;
    this.markerGroup.add(this.markerBeam, this.markerRing);
    this.markerGroup.visible = false;
    this.scene.add(this.markerGroup);
  }

  _spawnPlayerInitial() {
    const c = this.missions.districtCenter('cbd');
    this.player.teleport(c.x + 12, c.z + 26);
    this.player.heading = Math.PI;
    this.camera.snapBehind(this.player.heading);
  }

  _bindEvents() {
    window.addEventListener('resize', () => this._resize());
    document.addEventListener('pointerlockchange', () => {
      if (!this.input.pointerLocked && this.state === 'playing' && !this.panel && !this.player.dead) {
        this.showPanel('pause-screen');
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.panel && this.panel !== 'dead-screen') {
        this.hidePanel(this.panel);
      }
      // TAB toggles the phone — handled here (not in _handleKeys) so it also
      // works while the phone/panel is open, when _handleKeys never runs.
      if (e.code === 'Tab' && this.state === 'playing' && !this.player.dead) {
        e.preventDefault();
        if (this.panel === 'phone') this.hidePanel('phone');
        else if (!this.panel) this.showPanel('phone');
      }
    });
    this.settings.on('change', () => { /* live-applied in applyGraphics paths */ });
  }

  async _boot() {
    try {
      this.ui.setLoad(20, 'BUILDING MATERIALS');
      await this._frame();
      this.ui.setLoad(45, 'POURING CONCRETE');
      await this._frame();
      // warm up a few chunks around spawn
      this.world.setQuality(this.settings.get('quality'));
      this.ui.setLoad(70, 'STREAMING THE CITY');
      for (let i = 0; i < 6; i++) { this.world.update(0.016); await this._frame(); }
      this.ui.setLoad(92, 'WAKING THE CITIZENS');
      await this._frame();
      await this._refreshMenuSave();
      this.ui.setLoad(100, 'WELCOME TO MERIDIAN CITY');
      this.ui.hideLoading();
      window.__meridianBooted = true;
      this.state = 'menu';
      this.ui.showMenu();
      this._loop();
    } catch (err) {
      console.error('Boot failed:', err);
      if (window.__showBootError) window.__showBootError(String((err && (err.stack || err.message)) || err));
    }
  }

  _frame() { return new Promise((r) => requestAnimationFrame(r)); }

  async _refreshMenuSave() {
    try {
      const meta = await Saves.saveMeta('autosave');
      const info = el('menu-save-info');
      if (meta) {
        const d = new Date(meta.updated);
        info.textContent = `Autosave · ${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
        el('btn-continue').style.opacity = '1';
      } else {
        info.textContent = 'No save data found';
        el('btn-continue').style.opacity = '0.55';
      }
    } catch (e) { /* IndexedDB unavailable */ }
  }

  /* ---------------- game flow ---------------- */
  async newGame() {
    this.audio.init();
    await this.ui.fade(true);
    this.economy.reset();
    this.missions.reset();
    this.police.reset();
    this.time.minutes = 8 * 60;
    this.time.absDay = 11;
    this.time.weather = 'clear';
    this.time.cloudiness = 0.12;
    this.clearMarker();
    this.player.dead = false;
    this.player.health = 100;
    this.player.armor = 0;
    this.player.stamina = 100;
    this._spawnPlayerInitial();
    if (this.vehicle && this.player.inVehicle) this.player.exitVehicle();
    this.state = 'playing';
    this.panel = null;
    this.paused = false;
    this.ui.showHUD();
    this.ui.toast('MERIDIAN CITY');
    this.ui.notify('Welcome to Meridian City. Press J for missions, M for the map.', 'good');
    this.ui.notify('Find work at the phone (TAB) or take the story missions (J).');
    this.saveNow(false);
    await this.ui.fade(false);
    this.input.requestLock();
  }

  async continueGame() {
    let data = null;
    try { data = await Saves.loadGame('autosave'); } catch (e) { /* ignore */ }
    if (!data) {
      this.audio.play('fail');
      this.ui.notify('No save data found', 'warn');
      return;
    }
    this.audio.init();
    await this.ui.fade(true);
    this.applySave(data);
    this.state = 'playing';
    this.panel = null;
    this.paused = false;
    this.ui.showHUD();
    this.ui.toast('WELCOME BACK');
    this.ui.notify(`Resumed in ${districtAt(this.player.pos.x, this.player.pos.z).name}`, 'good');
    await this.ui.fade(false);
    this.input.requestLock();
  }

  applySave(d) {
    this.economy.deserialize(d.economy);
    this.missions.deserialize(d.missions);
    if (d.playerCustom) { this.playerCustom = { ...this.playerCustom, ...d.playerCustom }; this.applyPlayerCustom(); }
    this.time.minutes = d.time?.minutes ?? 480;
    this.time.absDay = d.time?.absDay ?? 11;
    this.time.weather = d.time?.weather || 'clear';
    this.player.health = d.player?.health ?? 100;
    this.player.armor = d.player?.armor ?? 0;
    this.player.dead = false;
    const px = d.player?.x ?? 1152, pz = d.player?.z ?? 1152;
    this.player.teleport(px, pz);
    this.player.heading = d.player?.heading ?? Math.PI;
    this.camera.snapBehind(this.player.heading);
    this.police.clearWanted();
  }

  async saveNow(manual) {
    const d = this.serialize();
    try {
      await Saves.saveGame('autosave', d);
      if (manual) { this.ui.notify('Game saved', 'good'); this.audio.play('success'); }
      this._refreshMenuSave();
    } catch (e) {
      if (manual) this.ui.notify('Save failed (storage unavailable)', 'warn');
    }
  }

  serialize() {
    const p = this.player;
    const street = this.interiorActive && this.interiors.active
      ? { x: this.interiors.active.door.x, z: this.interiors.active.door.z }
      : { x: p.pos.x, z: p.pos.z };
    return {
      version: 1,
      economy: this.economy.serialize(),
      missions: this.missions.serialize(),
      playerCustom: this.playerCustom,
      player: { x: street.x, z: street.z, heading: p.heading, health: Math.max(1, Math.round(p.health)), armor: p.armor },
      time: { minutes: Math.floor(this.time.minutes), absDay: this.time.absDay, weather: this.time.weather },
    };
  }

  quitToMenu() {
    this.saveNow(false);
    this.missions.stopCurrent(true);
    this.clearMarker();
    if (this.player.inVehicle) this.player.exitVehicle();
    this.interiorActive = false;
    this.interiors.exit(true);
    PANELS.forEach((id) => el(id).classList.add('hidden'));
    el('dead-screen').classList.add('hidden');
    this.panel = null;
    this.state = 'menu';
    this.paused = true;
    this.audio.engineOff();
    this.audio.setSiren(null);
    this.input.exitLock();
    this.ui.showMenu();
    this._refreshMenuSave();
  }

  resumeFromPause() {
    this.hidePanel('pause-screen');
  }

  /* ---------------- panels ---------------- */
  showPanel(id) {
    if (this.panel && this.panel !== id) el(this.panel)?.classList.add('hidden');
    this.panel = id;
    el(id).classList.remove('hidden');
    this.paused = true;
    if (id !== 'credits-screen') this.input.exitLock();
    if (id === 'map-screen') this.ui.drawBigMap();
    if (id === 'settings-screen') this.ui.renderSettings();
    if (id === 'custom-screen') this.ui._ensurePreview();
    if (id === 'missions-screen') this.ui.renderMissions();
    if (id === 'mp-screen') this.ui.setMpStatus(this.multiplayer.connected ? `Connected — room ${this.multiplayer.code || ''}` : 'Offline — single player', this.multiplayer.connected);
    if (id === 'phone') this.ui.renderPhonePage('bank');
    if (id === 'inventory-screen') this.ui.renderInventory();
  }

  hidePanel(id) {
    el(id).classList.add('hidden');
    if (this.panel === id) {
      this.panel = null;
      if (this.state === 'playing' && !this.player.dead) {
        this.paused = false;
        this.input.requestLock();
      }
    }
  }

  /* ---------------- markers / GPS ---------------- */
  setMarker(x, z, opts = {}) {
    this.marker = { x, z, color: opts.color ?? 0xffd76a, label: opts.label || '' };
    this.markerGroup.visible = true;
    this.markerBeam.material.color.set(opts.color ?? 0xffd76a);
    this.markerRing.material.color.set(opts.color ?? 0xffd76a);
    this.markerGroup.position.set(x, 0, z);
    this._computeRoute(x, z);
  }

  clearMarker() {
    this.marker = null;
    this.routePts = null;
    if (this.markerGroup) this.markerGroup.visible = false;
  }

  _computeRoute(tx, tz) {
    const g = this.world.graph;
    const sx = this.vehicle && this.vehicle.isDriving ? this.vehicle.pos.x : this.player.pos.x;
    const sz = this.vehicle && this.vehicle.isDriving ? this.vehicle.pos.z : this.player.pos.z;
    const startId = g.nearest(sx, sz);
    const goalId = g.nearest(tx, tz);
    const ids = g.findPath(startId, goalId);
    const pts = [{ x: sx, z: sz }];
    for (const id of ids) { const [px, pz] = g.pos(id); pts.push({ x: px, z: pz }); }
    pts.push({ x: tx, z: tz });
    this.routePts = pts;
  }

  /* ---------------- buildings / interiors ---------------- */
  async enterBuilding(door) {
    if (this.interiorActive) return;
    this.audio.play('door');
    await this.ui.fade(true);
    this.interiors.enter(door);
    const g = this.interiors.active.group;
    const rot = door.rotY || 0;
    const cos = Math.cos(rot), sin = Math.sin(rot);
    // transform local interactables into world space (player reads wx/wz)
    this.interiors.active.interactables = this.interiors.active.interactables.map((it) => ({
      type: it.type, label: it.label,
      wx: g.position.x + it.x * cos + it.z * sin,
      wz: g.position.z - it.x * sin + it.z * cos,
    }));
    // spawn just inside the door (local +z edge)
    const lx = 0, lz = 2.6;
    const wx = g.position.x + lx * cos + lz * sin;
    const wz = g.position.z - lx * sin + lz * cos;
    this.player.setPosition(wx, FLOOR_Y, wz);
    this.player.vel.set(0, 0, 0);
    this.player.heading = rot + Math.PI;
    this.camera.snapBehind(this.player.heading);
    await this.ui.fade(false);
  }

  async restAtBed() {
    this.audio.play('phone');
    await this.ui.fade(true);
    this.player.heal(100);
    this.player.stamina = 100;
    this.time.sleepToMorning();
    this.people.knockNear(this.player.pos, 5);
    this.ui.notify(`You slept until morning — ${this.time.dateLabel()}`, 'good');
    if (this.settings.get('autoSave')) this.saveNow(false);
    await this.ui.fade(false);
  }

  openShop() {
    const type = this.interiors.active ? this.interiors.active.type : 'shop';
    const titles = { shop: 'GENERAL STORE', club: 'CLUB BAR', apartment: 'SUPPER CLUB DELIVERY', loft: 'SUPPER CLUB DELIVERY', office: 'OFFICE KITCHEN' };
    this.audio.play('cash');
    this.ui.openShop(this.economy.shopFor(type), titles[type] || 'SHOP');
  }

  /* ---------------- death / bust ---------------- */
  onPlayerDeath(source) {
    this.audio.play('fail');
    if (this.player.inVehicle) this.player.exitVehicle();
    this.audio.engineOff();
    el('dead-title').textContent = source === 'police' ? 'BUSTED' : 'YOU DIED';
    el('dead-sub').textContent = source === 'police'
      ? 'The police have flat-footed you. Hospital bills await…'
      : 'Respawning at the nearest hospital.';
    el('dead-screen').classList.remove('hidden');
    this.panel = 'dead-screen';
    this.paused = true;
    this.input.exitLock();
  }

  onPlayerBusted(fine) {
    this.ui.notify(`Fine paid: ${fine.toLocaleString?.() || fine}`, 'warn');
    this.onPlayerDeath('police');
    el('dead-sub').textContent = `Fine paid. The officers let you go — minus $${fine}.`;
  }

  async respawnPlayer() {
    await this.ui.fade(true);
    el('dead-screen').classList.add('hidden');
    el('dead-screen').classList.remove('visible');
    this.panel = null;
    if (this.interiorActive) this.interiors.exit(true);
    const fee = this.economy.fine(500);
    const c = this.missions.districtCenter('cbd');
    this.player.teleport(c.x + 10, c.z + 10);
    this.player.heading = Math.PI;
    this.camera.snapBehind(this.player.heading);
    this.player.health = 100;
    this.playerConstantsReset();
    this.player.dead = false;
    this.police.clearWanted();
    this.paused = false;
    if (fee > 0) this.ui.notify(`Hospital bill $${fee} settled`, 'warn');
    await this.ui.fade(false);
    this.input.requestLock();
  }

  playerConstantsReset() { this.player.armor = Math.min(this.player.armor, 0); }

  /* ---------------- helpers used by systems ---------------- */
  applyPlayerCustom() {
    if (this.player) this.player.rig.customize(this.playerCustom);
  }

  playerDamageRating() {
    const v = this.vehicle;
    if (!v || !v.isDriving) return 1;
    return clamp(1 - v.damage / 140, 0.3, 1);
  }

  trafficSpawnVehicle(specKey) {
    const g = this.world.graph;
    const p = this.player.pos;
    const id = g.nearest(p.x, p.z);
    const [x, z] = g.pos(id);
    const nbs = g.neighbors(id);
    let heading = 0, tx = x, tz = z;
    if (nbs && nbs.length) {
      const [nx, nz] = g.pos(nbs[0]);
      heading = Math.atan2(nx - x, nz - z);
      tx = x + Math.sin(heading) * 16;
      tz = z + Math.cos(heading) * 16;
    }
    const v = new Vehicle(this, specKey, tx, tz, heading, {});
    v.engineOn = false;
    this.traffic.addVehicle(v);
    return v;
  }

  capturePhoto() {
    this.renderOnce();
    try {
      return this.renderer.domElement.toDataURL('image/jpeg', 0.72);
    } catch (e) { return null; }
  }

  onNewDay() {
    this.economy.onNewDay();
    this.ui.notify(`— ${this.time.dateLabel()} · ${this.time.seasonName} —`);
    if (this.settings.get('autoSave')) this.saveNow(false);
  }

  /* ---------------- main loop ---------------- */
  _loop = () => {
    if (this._disposed) return;
    requestAnimationFrame(this._loop);
    const nowMs = performance.now();
    const rawDt = this._lastNow ? (nowMs - this._lastNow) / 1000 : 0.016;
    this._lastNow = nowMs;
    const dt = clamp(rawDt, 0, 0.05);
    if (dt > 0) this.fpsAvg = damp(this.fpsAvg, 1 / Math.max(rawDt, 1e-4), 4, dt);
    this._elapsed += dt;

    const playing = this.state === 'playing' && !this.panel;

    if (playing) {
      this._safe('keys', () => this._handleKeys(dt));
      this._safe('update', () => this._updatePlaying(dt));
    } else {
      // menu idle camera + world streaming behind the menu
      if (this.state === 'menu') this._safe('menu-camera', () => this._updateMenuCamera(dt));
      if (this.state === 'playing' && this.panel === 'custom-screen') this._safe('preview', () => this.ui.updatePreview(dt));
    }

    // always-on ambient systems (each guarded: one broken system must never black out the frame)
    this._safe('world', () => this.world.update(dt));
    this._safe('time', () => this.time.update(dt));
    this._safe('effects', () => this.effects.update(dt, this.cameraObj.position));
    this._safe('audio', () => this.audio.update(dt));
    if (this.water) this._safe('water', () => updateWater(this.water, this._elapsed, this.time.sunDir, this.time.skyColor, this.time.nightFactor));

    // marker pulse
    if (this.markerGroup.visible) {
      const s = 1 + Math.sin(this._elapsed * 3) * 0.12;
      this.markerRing.scale.set(s, s, 1);
      this.markerBeam.material.opacity = 0.24 + Math.sin(this._elapsed * 2.2) * 0.07;
    }

    if (this.state === 'playing') {
      this._safe('audio-listener', () => this.audio.setListener(this.cameraObj.position.x, this.cameraObj.position.y, this.cameraObj.position.z));
      this._safe('multiplayer', () => this.multiplayer.update(dt));
    }

    this._safe('render', () => this.renderOnce());
    this._safe('input-end', () => this.input.endFrame());
  };

  _reportError(name, err) {
    if (!this._errSeen) this._errSeen = new Set();
    if (this._errSeen.has(name)) return;
    this._errSeen.add(name);
    console.error(`[Meridian] ${name} failed:`, err);
    if (this.ui && this.ui.notify) {
      this.ui.notify(`⚠ ${name} error: ${(err && err.message) || err} — see console (F12)`, 'warn');
    }
  }

  _safe(name, fn) {
    try { fn(); } catch (err) { this._reportError(name, err); }
  }

  renderOnce() {
    if (this._useBloom && this.composer && this.settings.get('bloom')) {
      try {
        this.composer.render();
        return;
      } catch (err) {
        this._useBloom = false;
        this.composer = null;
        this._reportError('renderer (bloom disabled)', err);
      }
    }
    this.renderer.render(this.scene, this.cameraObj);
  }

  _updateMenuCamera(dt) {
    this._menuAngle += dt * 0.02;
    const r = 420;
    const cx = 1152, cz = 1000;
    this.cameraObj.position.set(cx + Math.cos(this._menuAngle) * r, 150, cz + Math.sin(this._menuAngle) * r);
    this.cameraObj.lookAt(cx, 20, cz);
  }

  _handleKeys(dt) {
    const input = this.input;
    if (input.justPressed('KeyC')) {
      this.camera.setMode(this.camera.mode === 'third' ? 'first' : 'third');
      this.ui.notify(this.camera.mode === 'first' ? 'First-person camera' : 'Third-person camera');
    }
    if (input.justPressed('KeyM')) this.showPanel('map-screen');
    if (input.justPressed('KeyI')) this.ui.openInventory();
    if (input.justPressed('KeyJ')) this.showPanel('missions-screen');
    if (input.justPressed('KeyH') && this.player.inVehicle) this.audio.play('horn', { pos: this.player.pos });
    if (input.justPressed('KeyP')) this.showPanel('pause-screen');
  }

  _updatePlaying(dt) {
    const g = this;
    const input = this.input;
    const p = this.player;

    // contextual interaction (highest priority first)
    let it = p.getInteraction();
    if (!it) it = this.missions.nearInteract() || this._npcInteract();
    this.ui.showInteract(it);
    if (it && (input.justPressed(it.key) || input.justPressed('KeyE') || input.justPressed('KeyF'))) {
      it.action();
      this.ui.showInteract(null);
    }

    // vehicles / player
    if (p.inVehicle) {
      p.inVehicle.update(dt, input);
      this.audio.engine(clamp(Math.abs(p.inVehicle.speed) / p.inVehicle.spec.top, 0, 1), clamp(Math.abs(p.inVehicle.speed) / p.inVehicle.spec.top, 0, 1));
    } else {
      this.audio.engineOff();
    }
    p.update(dt, input);

    // world actors
    this.traffic.update(dt);
    this.people.update(dt);
    this.police.update(dt);
    this.missions.update(dt);
    this.interiors.update(dt);

    // interior enter/exit transitions (sound + camera snap)
    if (this.interiorActive && !this._wasInterior) {
      this.audio.play('door');
    } else if (!this.interiorActive && this._wasInterior) {
      this.audio.play('door');
      p.heading = (p.heading + Math.PI) % (Math.PI * 2);
      this.camera.snapBehind(p.heading);
    }
    this._wasInterior = this.interiorActive;

    // manual marker arrival (not while a mission owns the marker)
    if (this.marker && !this.missions.current) {
      const d = Math.hypot(this.marker.x - p.pos.x, this.marker.z - p.pos.z);
      if (d < 13) {
        this.ui.notify('Destination reached', 'good');
        this.audio.play('success');
        this.clearMarker();
      }
    }

    // camera + HUD
    this.camera.update(dt, input);
    this.ui.updateHUD(dt);

    // multiplayer state stream
    this.multiplayer.sendState(dt);

    // autosave
    this._autoSaveTimer -= dt;
    if (this._autoSaveTimer <= 0) {
      this._autoSaveTimer = 60;
      if (this.settings.get('autoSave')) this.saveNow(false);
    }
  }

  _npcInteract() {
    const p = this.player;
    if (p.inVehicle) return null;
    const npc = this.people.nearestTalkable(p.pos.x, p.pos.z, 2.6);
    if (!npc) return null;
    if (npc.isPassenger) return null; // missions handle passengers
    return {
      key: 'E',
      label: `Talk to ${npc.name.split(' ')[0]}`,
      action: () => {
        const { name, line } = this.people.talk(npc);
        this.ui.notify(`${name}: "${line}"`);
        this.audio.play('click');
      },
    };
  }
}

/* ---------------- boot ---------------- */
const game = new Game();
window.__game = game;
