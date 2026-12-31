// All 2D interface: HUD, minimap, full map + GPS routing, phone, settings,
// character creator (with live 3D preview), inventory/shops, missions,
// multiplayer room panel and account panel.
import * as THREE from 'three';
import { el, clamp, formatMoney, escapeHtml } from '../core/utils.js';
import { CITY, DISTRICTS, districtAt } from '../world/districts.js';
import { CharacterRig, COLOR_SWATCH, HAIR_STYLES, SHIRTS, PANTS, SKIN_TONES } from '../player/character.js';
import { ITEM_DEFS, VEHICLE_DEALER, PROPERTY_DEFS } from '../systems/economy.js';
import { VEHICLE_SPECS } from '../vehicles/vehicle.js';

const WORLD_MIN = -64;
const WORLD_EXTENT = CITY.max + 128; // -64 .. CITY.max+64

export class UI {
  constructor(game) {
    this.game = game;
    this._mapCanvas = null;
    this._photos = [];
    this._invSelected = null;
    this._shopMode = null; // null | {kind:'items', items:[ids]} | {kind:'dealer'}
    this._settingsTab = 'graphics';
    this._authMode = 'login';
    this._clock = 0;
    this._buildMapPrerender();
    this._wireMenu();
    this._wirePanelsBase();
    this._initMinimap();
  }

  /* ================= generic ================= */
  notify(msg, kind = '') {
    const wrap = el('hud-notify');
    if (!wrap) return;
    const d = document.createElement('div');
    d.className = 'notify ' + kind;
    d.textContent = msg;
    wrap.appendChild(d);
    while (wrap.children.length > 4) wrap.removeChild(wrap.firstChild);
    setTimeout(() => { d.style.opacity = '0'; d.style.transition = 'opacity .4s'; setTimeout(() => d.remove(), 450); }, 3600);
  }

  toast(text) {
    const t = el('hud-toast');
    t.textContent = text;
    t.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.add('hidden'), 2100);
  }

  setObjective(text) {
    const o = el('hud-objective');
    if (!text) { o.classList.add('hidden'); o.textContent = ''; return; }
    o.textContent = text;
    o.classList.remove('hidden');
  }

  showInteract(it) {
    const e = el('hud-interact');
    if (!it) { e.classList.add('hidden'); return; }
    e.innerHTML = `<b>${escapeHtml(it.key)}</b>${escapeHtml(it.label)}`;
    e.classList.remove('hidden');
  }

  setLoad(pct, text) {
    el('load-fill').style.width = pct + '%';
    if (text) el('load-status').textContent = text;
  }

  hideLoading() { el('loading').classList.remove('visible'); }

  showMenu() {
    el('main-menu').classList.add('visible');
    el('hud').classList.add('hidden');
  }

  showHUD() {
    el('main-menu').classList.remove('visible');
    el('hud').classList.remove('hidden');
  }

  fade(black) {
    const f = el('fade');
    f.style.opacity = black ? '1' : '0';
    return new Promise((res) => setTimeout(res, 420));
  }

  /* ================= screens ================= */
  showScreen(id) { this.game.showPanel(id); }
  hideScreen(id) { this.game.hidePanel(id); }
  isOpen(id) { return !el(id).classList.contains('hidden'); }

  _wireMenu() {
    el('btn-new-game').addEventListener('click', () => { this.game.audio.play('click'); this.game.newGame(); });
    el('btn-continue').addEventListener('click', () => { this.game.audio.play('click'); this.game.continueGame(); });
    el('btn-multiplayer').addEventListener('click', () => { this.game.audio.play('click'); this.showScreen('mp-screen'); });
    el('btn-auth').addEventListener('click', () => { this.game.audio.play('click'); this.showScreen('auth-screen'); });
    el('btn-customization').addEventListener('click', () => { this.game.audio.play('click'); this.showScreen('custom-screen'); this._ensurePreview(); });
    el('btn-settings').addEventListener('click', () => { this.game.audio.play('click'); this.showScreen('settings-screen'); this.renderSettings(); });
    el('btn-credits').addEventListener('click', () => { this.game.audio.play('click'); this.showScreen('credits-screen'); });

    el('pause-resume').addEventListener('click', () => this.game.resumeFromPause());
    el('pause-map').addEventListener('click', () => { this.game.hidePanel('pause-screen', false); this.showScreen('map-screen'); });
    el('pause-missions').addEventListener('click', () => { this.game.hidePanel('pause-screen', false); this.showScreen('missions-screen'); this.renderMissions(); });
    el('pause-settings').addEventListener('click', () => { this.game.hidePanel('pause-screen', false); this.showScreen('settings-screen'); this.renderSettings(); });
    el('pause-save').addEventListener('click', () => { this.game.saveNow(true); });
    el('pause-quit').addEventListener('click', () => this.game.quitToMenu());

    el('btn-respawn').addEventListener('click', () => this.game.respawnPlayer());
    el('btn-clear-route').addEventListener('click', () => { this.game.clearMarker(); this._routeInfo('Route cleared.'); this.drawBigMap(); });

    // close buttons on every overlay
    document.querySelectorAll('[data-close]').forEach((b) => {
      b.addEventListener('click', () => this.game.audio.play('click') || this.hideScreen(b.getAttribute('data-close')));
    });
  }

  _wirePanelsBase() {
    // settings tabs
    document.querySelectorAll('#settings-screen .tab').forEach((t) => {
      t.addEventListener('click', () => {
        document.querySelectorAll('#settings-screen .tab').forEach((x) => x.classList.remove('active'));
        t.classList.add('active');
        this._settingsTab = t.getAttribute('data-tab');
        this.renderSettings();
      });
    });
    // phone apps
    document.querySelectorAll('#phone .app').forEach((a) => {
      a.addEventListener('click', () => { this.game.audio.play('click'); this.renderPhonePage(a.getAttribute('data-app')); });
    });
    el('phone-home').addEventListener('click', () => { el('phone-page').innerHTML = '<div class="pp-h">MERIDIAN OS</div><div class="pp-row"><span>Welcome back</span><b>' + escapeHtml(this.game.settings.get('playerName') || 'Player') + '</b></div>'; });
    el('phone-close')?.addEventListener('click', () => { this.game.audio.play('click'); this.game.hidePanel('phone'); });
    // auth tabs
    document.querySelectorAll('#auth-screen [data-atab]').forEach((t) => {
      t.addEventListener('click', () => {
        document.querySelectorAll('#auth-screen [data-atab]').forEach((x) => x.classList.remove('active'));
        t.classList.add('active');
        this._authMode = t.getAttribute('data-atab');
        el('auth-submit').textContent = this.game.auth.loggedIn ? 'LOGOUT' : this._authMode.toUpperCase();
      });
    });
    el('auth-submit').addEventListener('click', () => this._authSubmit());
    // multiplayer
    el('mp-name').value = this.game.settings.get('playerName') || '';
    el('mp-name').addEventListener('change', (e) => this.game.settings.set('playerName', e.target.value.trim() || 'Player'));
    el('mp-create').addEventListener('click', () => this.game.multiplayer.createRoom(el('mp-name').value));
    el('mp-join').addEventListener('click', () => this.game.multiplayer.joinRoom(el('mp-code').value, el('mp-name').value));
    if (this.game.auth.loggedIn) {
      el('auth-user').value = this.game.auth.name;
      el('auth-submit').textContent = 'LOGOUT';
    }
  }

  async _authSubmit() {
    const msg = el('auth-msg');
    if (this.game.auth.loggedIn) {
      this.game.auth.logout();
      msg.textContent = 'Logged out.';
      el('auth-submit').textContent = this._authMode.toUpperCase();
      return;
    }
    const u = el('auth-user').value;
    const p = el('auth-pass').value;
    msg.textContent = 'Working…';
    const res = this._authMode === 'register' ? await this.game.auth.register(u, p) : await this.game.auth.login(u, p);
    msg.textContent = res.ok ? (this._authMode === 'register' ? `Account created. Welcome, ${this.game.auth.name}!` : `Welcome back, ${this.game.auth.name}!`) : res.msg;
    msg.style.color = res.ok ? '#8fe0a0' : '#ff9a8a';
    if (res.ok) {
      el('auth-submit').textContent = 'LOGOUT';
      el('mp-name').value = this.game.auth.name;
      this.game.audio.play('success');
    }
  }

  /* ================= multiplayer panel ================= */
  setMpStatus(text, ok) {
    const s = el('mp-status');
    s.textContent = text;
    s.classList.toggle('ok', !!ok);
  }

  showMpRoom(code, players) {
    el('mp-room').classList.remove('hidden');
    el('mp-room-code').textContent = code;
    this.refreshMpPlayers(players);
    if (!el('mp-leave')) {
      const b = document.createElement('button');
      b.id = 'mp-leave';
      b.className = 'ghost-btn';
      b.textContent = 'LEAVE ROOM';
      b.addEventListener('click', () => this.game.multiplayer.leaveRoom());
      el('mp-room').appendChild(b);
    }
  }

  refreshMpPlayers(players) {
    const wrap = el('mp-players');
    wrap.innerHTML = players.map((p) => `<div class="mp-player"><span>${escapeHtml(p.name)}</span>${p.you ? '<b>YOU</b>' : ''}</div>`).join('');
  }

  hideMpRoom() {
    el('mp-room').classList.add('hidden');
    el('mp-room-code').textContent = '------';
  }

  /* ================= HUD ================= */
  updateHUD(dt) {
    const g = this.game;
    const p = g.player;
    if (!p) return;
    this._clock += dt;

    el('hud-money').textContent = formatMoney(g.economy.cash);
    el('hud-bank').textContent = formatMoney(g.economy.bank) + ' BANK';
    const w = g.police.wanted;
    el('hud-wanted').innerHTML = w > 0 ? `<span style="color:#ffd76a">${'★'.repeat(w)}</span><span style="color:#ffffff33">${'★'.repeat(5 - w)}</span>` : '';
    el('hud-time').textContent = formatTime(Math.floor(g.time.minutes));
    el('hud-date').textContent = g.time.dateLabel();
    el('hud-weather').textContent = g.time.weatherLabel() + ' · ' + g.time.seasonName;

    el('bar-health').style.width = clamp((p.health / p.maxHealth) * 100, 0, 100) + '%';
    el('bar-stamina').style.width = clamp(p.stamina, 0, 100) + '%';
    el('bar-armor').style.width = clamp(p.armor, 0, 100) + '%';

    const vehBox = el('hud-vehicle');
    if (g.vehicle && g.vehicle.isDriving) {
      vehBox.classList.remove('hidden');
      el('veh-speed').textContent = Math.round(g.vehicle.kmh);
      el('bar-rpm').style.width = clamp(Math.abs(g.vehicle.speed) / g.vehicle.spec.top * 100, 0, 100) + '%';
      el('bar-damage').style.width = clamp(g.vehicle.damage, 0, 100) + '%';
      el('veh-name').textContent = g.vehicle.spec.name.toUpperCase();
    } else vehBox.classList.add('hidden');

    el('hud-district').textContent = districtAt(p.pos.x, p.pos.z).name.toUpperCase();
    el('phone-time').textContent = formatTime(Math.floor(g.time.minutes));

    // fps
    const fpsEl = el('fps');
    if (g.settings.get('showFps')) {
      fpsEl.style.display = 'block';
      fpsEl.textContent = Math.round(g.fpsAvg || 60) + ' FPS';
    } else fpsEl.style.display = 'none';

    // vignette intensity
    const lowHp = p.health < 35 ? (0.5 + Math.sin(this._clock * 5) * 0.2) * (1 - p.health / 35) : 0;
    el('vignette').style.opacity = clamp(0.25 + g.time.nightFactor * 0.2 + lowHp, 0, 1);

    this._drawMinimap();
    if (this.isOpen('map-screen')) this.drawBigMap(false);
  }

  /* ================= maps ================= */
  _buildMapPrerender() {
    const S = 1024;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const x = c.getContext('2d');
    const k = S / WORLD_EXTENT;
    const X = (wx) => (wx - WORLD_MIN) * k;
    // land
    x.fillStyle = '#232a22';
    x.fillRect(0, 0, S, S);
    // sea (east of the quay + south strip)
    x.fillStyle = '#16425e';
    x.fillRect(X(CITY.max), 0, S, S);
    // district tints
    const tints = ['#3d4653', '#39435a', '#4a3f33', '#40334a', '#33473c', '#3a4a56', '#4a4558', '#3c4636', '#42402e', '#3d3830', '#2f4450', '#383838'];
    for (let di = 0; di < 12; di++) {
      const d = DISTRICTS[di];
      if (!d) continue;
      const [i0, j0, i1, j1] = d.rect;
      x.fillStyle = tints[di % tints.length];
      x.globalAlpha = 0.55;
      x.fillRect(X(i0 * 96 + 8), X(j0 * 96 + 8), (i1 - i0 + 1) * 96 * k, (j1 - j0 + 1) * 96 * k);
      x.globalAlpha = 1;
    }
    // roads
    x.strokeStyle = '#565d63';
    x.lineWidth = 16 * k * 2;
    for (let i = 0; i < CITY.roads; i++) {
      x.beginPath(); x.moveTo(X(i * 96), 0); x.lineTo(X(i * 96), S); x.stroke();
      x.beginPath(); x.moveTo(0, X(i * 96)); x.lineTo(S, X(i * 96)); x.stroke();
    }
    x.strokeStyle = '#8b9299';
    x.lineWidth = 1.4;
    for (let i = 0; i < CITY.roads; i++) {
      x.beginPath(); x.moveTo(X(i * 96), 0); x.lineTo(X(i * 96), S); x.stroke();
      x.beginPath(); x.moveTo(0, X(i * 96)); x.lineTo(S, X(i * 96)); x.stroke();
    }
    this._mapCanvas = c;
    this._mapK = k;
  }

  _initMinimap() {
    const cv = el('minimap');
    this._mm = cv.getContext('2d');
    const big = el('bigmap');
    this._big = big.getContext('2d');
    big.addEventListener('click', (e) => {
      const r = big.getBoundingClientRect();
      const px = (e.clientX - r.left) * (900 / r.width);
      const py = (e.clientY - r.top) * (900 / r.height);
      const wx = WORLD_MIN + (px / 900) * WORLD_EXTENT;
      const wz = WORLD_MIN + (py / 900) * WORLD_EXTENT;
      this.game.setMarker(wx, wz, { color: 0xffd76a, label: 'Custom destination' });
      this._routeInfo(`Destination set — ${Math.round(Math.hypot(wx - this.game.player.pos.x, wz - this.game.player.pos.z))} m away`);
      this.drawBigMap();
    });
    big.addEventListener('mousemove', (e) => {
      const r = big.getBoundingClientRect();
      const px = (e.clientX - r.left) * (900 / r.width);
      const py = (e.clientY - r.top) * (900 / r.height);
      const wx = WORLD_MIN + (px / 900) * WORLD_EXTENT;
      const wz = WORLD_MIN + (py / 900) * WORLD_EXTENT;
      const d = districtAt(wx, wz);
      el('map-district-name').textContent = d.name.toUpperCase();
      el('map-district-desc').textContent = d.desc;
    });
  }

  _routeInfo(t) { el('map-route-info').textContent = t; }

  _drawMinimap() {
    const g = this.game;
    const ctx = this._mm;
    const S = 260;
    const range = 460; // metres across
    const p = g.player.pos;
    const k = this._mapK;
    ctx.fillStyle = '#10141a';
    ctx.fillRect(0, 0, S, S);
    // slice of prerender centred on player (north-up)
    const src = (range * k) / 2;
    const cx = (p.x - WORLD_MIN) * k, cz = (p.z - WORLD_MIN) * k;
    ctx.drawImage(this._mapCanvas, cx - src, cz - src, src * 2, src * 2, 0, 0, S, S);

    const toMap = (wx, wz) => [S / 2 + (wx - p.x) * (S / range), S / 2 + (wz - p.z) * (S / range)];

    // GPS route
    if (g.routePts && g.routePts.length > 1) {
      ctx.strokeStyle = '#ffd76a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      g.routePts.forEach((pt, i) => {
        const [mx, mz] = toMap(pt.x, pt.z);
        if (i === 0) ctx.moveTo(mx, mz); else ctx.lineTo(mx, mz);
      });
      ctx.stroke();
    }
    // destination marker
    if (g.marker) {
      const [mx, mz] = toMap(g.marker.x, g.marker.z);
      ctx.fillStyle = '#ffd76a';
      ctx.beginPath(); ctx.arc(mx, mz, 5, 0, 7); ctx.fill();
    }
    // NPCs
    ctx.fillStyle = '#e8ecf0';
    for (const n of g.people.active) {
      if (!n.rig.group.visible) continue;
      const dx = n.pos.x - p.x, dz = n.pos.z - p.z;
      if (Math.abs(dx) > range / 2 || Math.abs(dz) > range / 2) continue;
      const [mx, mz] = toMap(n.pos.x, n.pos.z);
      ctx.fillRect(mx - 1.5, mz - 1.5, 3, 3);
    }
    // vehicles + police
    const flash = Math.sin(performance.now() * 0.02) > 0;
    for (const v of g.traffic.vehicles) {
      if (v.driver) continue;
      const dx = v.pos.x - p.x, dz = v.pos.z - p.z;
      if (Math.abs(dx) > range / 2 || Math.abs(dz) > range / 2) continue;
      const [mx, mz] = toMap(v.pos.x, v.pos.z);
      ctx.fillStyle = v.isPolice ? (flash ? '#ff4040' : '#4f7cff') : '#d4af6a';
      ctx.fillRect(mx - 2, mz - 2, 4, 4);
    }
    // multiplayer peers
    ctx.fillStyle = '#5fd08a';
    for (const peer of g.multiplayer.peers.values()) {
      if (!peer.hasPos) continue;
      const dx = peer.pos.x - p.x, dz = peer.pos.z - p.z;
      if (Math.abs(dx) > range / 2 || Math.abs(dz) > range / 2) continue;
      const [mx, mz] = toMap(peer.pos.x, peer.pos.z);
      ctx.beginPath(); ctx.arc(mx, mz, 4, 0, 7); ctx.fill();
    }
    // player arrow
    const h = (g.vehicle && g.vehicle.isDriving) ? g.vehicle.heading : p.heading;
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.rotate(Math.atan2(Math.cos(h), Math.sin(h)) + Math.PI);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -8); ctx.lineTo(5, 6); ctx.lineTo(-5, 6); ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawBigMap(refreshMarkers = true) {
    const g = this.game;
    const ctx = this._big;
    const S = 900;
    if (!ctx) return;
    ctx.fillStyle = '#10141a';
    ctx.fillRect(0, 0, S, S);
    ctx.drawImage(this._mapCanvas, 0, 0, S, S);
    const k = S / WORLD_EXTENT;
    const X = (wx) => (wx - WORLD_MIN) * k;

    // district labels
    ctx.fillStyle = 'rgba(232,236,240,0.5)';
    ctx.font = '600 13px Inter, sans-serif';
    ctx.textAlign = 'center';
    for (let di = 0; di < 12; di++) {
      const d = DISTRICTS[di];
      if (!d) continue;
      const [i0, j0, i1, j1] = d.rect;
      const cx = X(((i0 + i1) / 2) * 96 + 48), cz = X(((j0 + j1) / 2) * 96 + 48);
      ctx.fillText(d.name.toUpperCase(), cx, cz);
    }

    // POIs
    for (const poi of this._pois()) {
      ctx.fillStyle = poi.color;
      ctx.beginPath(); ctx.arc(X(poi.x), X(poi.z), 5, 0, 7); ctx.fill();
    }
    // route
    if (g.routePts && g.routePts.length > 1) {
      ctx.strokeStyle = '#ffd76a';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      g.routePts.forEach((pt, i) => {
        if (i === 0) ctx.moveTo(X(pt.x), X(pt.z)); else ctx.lineTo(X(pt.x), X(pt.z));
      });
      ctx.stroke();
    }
    if (g.marker) {
      ctx.fillStyle = '#ffd76a';
      ctx.beginPath(); ctx.arc(X(g.marker.x), X(g.marker.z), 7, 0, 7); ctx.fill();
      ctx.strokeStyle = '#0b0e13'; ctx.lineWidth = 2; ctx.stroke();
    }
    // player
    const p = g.player.pos;
    const h = (g.vehicle && g.vehicle.isDriving) ? g.vehicle.heading : g.player.heading;
    ctx.save();
    ctx.translate(X(p.x), X(p.z));
    ctx.rotate(Math.atan2(Math.cos(h), Math.sin(h)) + Math.PI);
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(7, 8); ctx.lineTo(-7, 8); ctx.closePath(); ctx.fill();
    ctx.restore();

    if (refreshMarkers) this._renderMapMarkers();
  }

  _pois() {
    if (this._poisCache) return this._poisCache;
    const g = this.game;
    const mk = (name, district, color) => {
      const c = g.missions.districtCenter(district);
      return { name, x: c.x, z: c.z, color };
    };
    this._poisCache = [
      mk('Hospital', 'cbd', '#ff6a6a'),
      mk('Meridian Motors', 'cbd', '#ffd76a'),
      mk('Café Quarter', 'shopping', '#5fd08a'),
      mk('Nightclub Row', 'entertainment', '#ff8ad0'),
      mk('Old Town', 'oldtown', '#d4af6a'),
      mk('University', 'university', '#7ab8ff'),
      mk('Luxury Hotels', 'luxury', '#e8d8ff'),
      mk('Harbor Docks', 'harbor', '#6affd8'),
      mk('Airport', 'airport', '#ffffff'),
      mk('Industrial Park', 'industrial', '#ffb45e'),
    ];
    return this._poisCache;
  }

  _renderMapMarkers() {
    const wrap = el('map-markers');
    const p = this.game.player.pos;
    wrap.innerHTML = '';
    for (const poi of this._pois()) {
      const d = Math.round(Math.hypot(poi.x - p.x, poi.z - p.z));
      const b = document.createElement('button');
      b.className = 'marker-row';
      b.innerHTML = `<span class="dot" style="background:${poi.color}"></span><span>${escapeHtml(poi.name)}</span><span class="dist">${d} m</span>`;
      b.addEventListener('click', () => {
        this.game.setMarker(poi.x, poi.z, { color: 0xffd76a, label: poi.name });
        this._routeInfo(`${poi.name} — ${d} m. GPS route plotted.`);
        this.drawBigMap();
      });
      wrap.appendChild(b);
    }
  }

  /* ================= phone ================= */
  renderPhonePage(app) {
    const g = this.game;
    const page = el('phone-page');
    const eco = g.economy;
    let html = '';
    if (app === 'bank') {
      html = `<div class="pp-h">MERIDIAN BANK</div>
        <div class="pp-row"><span>Cash</span><b>${formatMoney(eco.cash)}</b></div>
        <div class="pp-row"><span>Bank balance</span><b>${formatMoney(eco.bank)}</b></div>
        <div class="pp-row"><span>Net worth</span><b>${formatMoney(eco.money())}</b></div>
        <div class="pp-h">DEPOSIT</div>
        ${[100, 500, 1000].map((n) => `<button class="pp-btn" data-bank="dep:${n}">Deposit ${formatMoney(n)}</button>`).join('')}
        <button class="pp-btn" data-bank="dep:all">Deposit all cash</button>
        <div class="pp-h">WITHDRAW</div>
        ${[100, 500, 1000].map((n) => `<button class="pp-btn" data-bank="wd:${n}">Withdraw ${formatMoney(n)}</button>`).join('')}
        <button class="pp-btn" data-bank="wd:all">Withdraw all</button>
        <div class="pp-h">INTEREST</div><div class="pp-row"><span>Daily rate</span><b>0.4%</b></div>`;
    } else if (app === 'jobs') {
      const busy = !!g.missions.current;
      html = `<div class="pp-h">JOBS BOARD</div>
        ${busy ? '<div class="pp-row"><span>You are already working</span><b>Busy</b></div>' : ''}
        <button class="pp-btn" data-job="taxi" ${busy ? 'disabled' : ''}>🚕 Taxi Driver — fare passengers</button>
        <button class="pp-btn" data-job="courier" ${busy ? 'disabled' : ''}>📦 Courier — deliver parcels</button>
        <button class="pp-btn" data-job="race" ${busy ? 'disabled' : ''}>🏁 Street Race — checkpoint circuit</button>
        <button class="pp-btn" data-job="bus" ${busy ? 'disabled' : ''}>🚌 Bus Route — drive the city bus</button>
        <div class="pp-h">STORY</div>
        ${g.missions.nextStory() ? `<button class="pp-btn" data-job="story" ${busy ? 'disabled' : ''}>★ Story: ${escapeHtml(g.missions.nextStory().title)}</button>` : '<div class="pp-row"><span>Story complete</span><b>★</b></div>'}`;
    } else if (app === 'property') {
      html = `<div class="pp-h">PROPERTY MARKET</div>` + PROPERTY_DEFS.map((p) => {
        const owned = eco.properties.has(p.id);
        return `<div class="pp-row"><span>${escapeHtml(p.name)}<br><small style="color:#8b93a1">${escapeHtml(p.district)}</small></span><b>${owned ? 'OWNED' : formatMoney(p.price)}</b></div>`
          + (owned
            ? `<button class="pp-btn" data-prop-travel="${p.id}">Travel home</button>`
            : `<button class="pp-btn" data-prop-buy="${p.id}">Buy for ${formatMoney(p.price)}</button>`);
      }).join('');
    } else if (app === 'contacts') {
      const list = g.contacts.list();
      html = `<div class="pp-h">CONTACTS (${list.length})</div>` + (list.length
        ? list.map(([name, arch]) => `<button class="pp-btn" data-contact="${escapeHtml(name)}">☎ ${escapeHtml(name)}<br><small style="color:#8b93a1">${escapeHtml(arch)}</small></button>`).join('')
        : '<div class="pp-row"><span>No contacts yet — talk to people in the street</span></div>');
    } else if (app === 'photos') {
      html = `<div class="pp-h">CAMERA</div><button class="pp-btn" id="pp-shot">📷 Take photo</button><div id="pp-gallery" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">${this._photos.map((s) => `<img src="${s}" style="width:100%;border-radius:8px;border:1px solid #ffffff22">`).join('')}</div>`;
    } else if (app === 'notes') {
      const saved = (() => { try { return localStorage.getItem('meridian-notes') || ''; } catch (e) { return ''; } })();
      html = `<div class="pp-h">NOTES</div><textarea id="pp-notes" rows="9" style="width:100%;background:#0b0f16;color:#e8ecf0;border:1px solid #ffffff1f;border-radius:8px;padding:10px;font-family:inherit;resize:vertical" placeholder="Write a note to yourself…">${escapeHtml(saved)}</textarea><div class="pp-row"><span>Saved automatically on this device</span></div>`;
    }
    page.innerHTML = html;

    page.querySelectorAll('[data-bank]').forEach((b) => b.addEventListener('click', () => {
      const [kind, amt] = b.getAttribute('data-bank').split(':');
      const n = amt === 'all' ? Infinity : parseInt(amt, 10);
      if (kind === 'dep') eco.deposit(n); else eco.withdraw(n);
      this.renderPhonePage('bank');
    }));
    page.querySelectorAll('[data-job]').forEach((b) => b.addEventListener('click', () => {
      const job = b.getAttribute('data-job');
      const ok = job === 'story' ? g.missions.startStory() : g.missions.startActivity(job);
      if (ok) { this.game.hidePanel('phone'); }
    }));
    page.querySelectorAll('[data-prop-buy]').forEach((b) => b.addEventListener('click', () => {
      if (eco.buyProperty(b.getAttribute('data-prop-buy'))) this.renderPhonePage('property');
      else if (eco.cash + eco.bank < PROPERTY_DEFS.find((p) => p.id === b.getAttribute('data-prop-buy')).price) this.notify('Not enough money', 'warn');
    }));
    page.querySelectorAll('[data-prop-travel]').forEach((b) => b.addEventListener('click', () => {
      const def = PROPERTY_DEFS.find((p) => p.id === b.getAttribute('data-prop-travel'));
      const c = g.missions.districtCenter(def.district);
      g.player.teleport(c.x, c.z);
      this.game.hidePanel('phone');
      this.notify(`Home — ${def.name}`, 'good');
    }));
    page.querySelectorAll('[data-contact]').forEach((b) => b.addEventListener('click', () => {
      g.audio.play('phone');
      this.notify(`You called ${b.getAttribute('data-contact')} — "See you around Meridian!"`);
    }));
    const shot = el('pp-shot');
    if (shot) shot.addEventListener('click', () => {
      const url = this.game.capturePhoto();
      if (url) { this._photos.unshift(url); this._photos = this._photos.slice(0, 12); this.renderPhonePage('photos'); }
    });
    const notes = el('pp-notes');
    if (notes) notes.addEventListener('input', () => { try { localStorage.setItem('meridian-notes', notes.value); } catch (e) { /* ignore */ } });
  }

  /* ================= settings ================= */
  renderSettings() {
    const g = this.game;
    const s = g.settings;
    const body = el('settings-body');
    const seg = (id, options, cur) =>
      `<div class="seg" id="${id}">` + options.map(([v, l]) => `<button data-v="${v}" class="${String(cur) === String(v) ? 'on' : ''}">${l}</button>`).join('') + `</div>`;
    const row = (label, sub, ctrl) => `<div class="set-row"><label>${label}${sub ? `<span class="sub">${sub}</span>` : ''}</label>${ctrl}</div>`;
    const slider = (id, min, max, step, val, fmt) =>
      `<span style="display:flex;align-items:center;gap:10px"><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}"><b id="${id}-v" style="min-width:52px;text-align:right;color:var(--gold);font-family:var(--mono);font-size:12px">${fmt(val)}</b></span>`;

    let html = '';
    if (this._settingsTab === 'graphics') {
      html = `<div class="set-grid">
        ${row('Quality preset', 'Applies a balanced graphics profile', seg('s-preset', [['low', 'LOW'], ['medium', 'MEDIUM'], ['high', 'HIGH'], ['ultra', 'ULTRA']], s.get('preset')))}
        ${row('Resolution scale', 'Render target multiplier', slider('s-pr', 0.5, 2, 0.25, s.get('pixelRatio'), (v) => Number(v).toFixed(2) + '×'))}
        ${row('Shadows', 'Dynamic sun shadows', seg('s-shadows', [[true, 'ON'], [false, 'OFF']], s.get('shadows')))}
        ${row('Shadow resolution', 'Higher is sharper but heavier', seg('s-shadowres', [[1024, '1024'], [2048, '2048']], s.get('shadowSize')))}
        ${row('Bloom post-processing', 'Cinematic glow (High/Ultra)', seg('s-bloom', [[true, 'ON'], [false, 'OFF']], s.get('bloom')))}
        ${row('City traffic', 'AI vehicles around you', slider('s-traffic', 12, 70, 1, s.get('traffic'), (v) => v))}
        ${row('Pedestrians', 'Simulated citizens', slider('s-peds', 16, 90, 1, s.get('peds'), (v) => v))}
        ${row('Streaming distance', 'How much of the city is loaded', seg('s-quality', [['low', 'NEAR'], ['medium', 'STD'], ['high', 'FAR'], ['ultra', 'ULTRA']], s.get('quality')))}
      </div>`;
    } else if (this._settingsTab === 'audio') {
      html = `<div class="set-grid">
        ${row('Master volume', '', slider('s-volm', 0, 1, 0.05, s.get('masterVolume'), (v) => Math.round(v * 100) + '%'))}
        ${row('Effects', 'Engine, crashes, UI, sirens', slider('s-vols', 0, 1, 0.05, s.get('sfxVolume'), (v) => Math.round(v * 100) + '%'))}
        ${row('City ambience', 'Street hum and rain', slider('s-vola', 0, 1, 0.05, s.get('ambientVolume'), (v) => Math.round(v * 100) + '%'))}
      </div><div class="pp-row" style="margin-top:14px"><span>All audio is synthesized live with WebAudio — no files.</span></div>`;
    } else if (this._settingsTab === 'controls') {
      html = `<div class="set-grid">
        ${row('Mouse sensitivity', '', slider('s-sens', 0.3, 2.5, 0.1, s.get('sensitivity'), (v) => Number(v).toFixed(1) + '×'))}
        ${row('Invert Y', 'Look up / down reversed', seg('s-invert', [[true, 'ON'], [false, 'OFF']], s.get('invertY')))}
        ${row('Camera shake', 'Impact and landing feedback', slider('s-shake', 0, 1.5, 0.1, s.get('cameraShake'), (v) => Number(v).toFixed(1)))}
        ${row('Field of view', 'Base camera FOV', slider('s-fov', 50, 90, 1, s.get('fov'), (v) => v + '°'))}
      </div>
      <div class="pp-h" style="margin-top:18px">CONTROLS REFERENCE</div>
      <div class="set-grid">
        ${row('Move / drive', 'W A S D or arrows', '<b style="color:var(--gold)">WASD</b>')}
        ${row('Sprint / brake', 'On foot / in vehicle', '<b style="color:var(--gold)">SHIFT / SPACE</b>')}
        ${row('Jump', '', '<b style="color:var(--gold)">SPACE</b>')}
        ${row('Interact · Enter car', 'Context prompt', '<b style="color:var(--gold)">E · F</b>')}
        ${row('Camera mode', 'First / third person', '<b style="color:var(--gold)">C</b>')}
        ${row('Horn', 'While driving', '<b style="color:var(--gold)">H</b>')}
        ${row('Phone · Inventory · Missions', '', '<b style="color:var(--gold)">TAB · I · J</b>')}
        ${row('Map', 'With GPS routing', '<b style="color:var(--gold)">M</b>')}
        ${row('Pause', '', '<b style="color:var(--gold)">ESC</b>')}
      </div>`;
    } else {
      html = `<div class="set-grid">
        ${row('Time flow', '1 = one game minute per real second', slider('s-time', 0.25, 3, 0.25, s.get('timeScale'), (v) => Number(v).toFixed(2) + '×'))}
        ${row('Show FPS', '', seg('s-fps', [[true, 'ON'], [false, 'OFF']], s.get('showFps')))}
        ${row('Auto-save', 'Saves regularly & on day change', seg('s-autosave', [[true, 'ON'], [false, 'OFF']], s.get('autoSave')))}
        ${row('Display name', 'Used in multiplayer rooms', `<input id="s-name" type="text" maxlength="20" value="${escapeHtml(s.get('playerName') || '')}" style="background:#0b0f16;border:1px solid var(--line);color:var(--txt);padding:7px 10px;border-radius:4px;width:200px">`)}
        ${row('Multiplayer server URL', 'wss://… leave empty for offline', `<input id="s-mpurl" type="text" value="${escapeHtml(s.get('mpServer') || '')}" placeholder="wss://your-server" style="background:#0b0f16;border:1px solid var(--line);color:var(--txt);padding:7px 10px;border-radius:4px;width:220px">`)}
        ${row('Account server URL', 'https://… optional backend', `<input id="s-authurl" type="text" value="${escapeHtml(s.get('authServer') || '')}" placeholder="https://your-server" style="background:#0b0f16;border:1px solid var(--line);color:var(--txt);padding:7px 10px;border-radius:4px;width:220px">`)}
        ${row('Reset settings', '', '<button class="ghost-btn" id="s-reset">RESET</button>')}
      </div>`;
    }
    body.innerHTML = html;

    const wireSeg = (id, fn) => {
      const wrap = el(id);
      if (!wrap) return;
      wrap.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
        wrap.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
        b.classList.add('on');
        const v = b.getAttribute('data-v');
        fn(v === 'true' ? true : v === 'false' ? false : isNaN(+v) ? v : +v);
        g.audio.play('click');
      }));
    };
    const wireSlider = (id, fn, fmt) => {
      const inp = el(id);
      if (!inp) return;
      inp.addEventListener('input', () => {
        const v = parseFloat(inp.value);
        const lab = el(id + '-v');
        if (lab) lab.textContent = fmt ? fmt(v) : v;
        fn(v);
      });
    };

    wireSeg('s-preset', (v) => { s.applyPreset(v); g.applyGraphics(); this.renderSettings(); });
    wireSeg('s-shadows', (v) => { s.set('shadows', v); g.applyGraphics(); });
    wireSeg('s-shadowres', (v) => { s.set('shadowSize', v); g.applyGraphics(); });
    wireSeg('s-bloom', (v) => { s.set('bloom', v); g.applyGraphics(); });
    wireSeg('s-quality', (v) => { s.set('quality', v); g.applyGraphics(); });
    wireSeg('s-invert', (v) => s.set('invertY', v));
    wireSeg('s-fps', (v) => s.set('showFps', v));
    wireSeg('s-autosave', (v) => s.set('autoSave', v));
    wireSlider('s-pr', (v) => { s.set('pixelRatio', v); g.applyGraphics(); }, (v) => Number(v).toFixed(2) + '×');
    wireSlider('s-traffic', (v) => s.set('traffic', Math.round(v)));
    wireSlider('s-peds', (v) => s.set('peds', Math.round(v)));
    wireSlider('s-volm', (v) => { s.set('masterVolume', v); g.audio.setVolumes(s.get('masterVolume'), s.get('sfxVolume'), s.get('ambientVolume')); }, (v) => Math.round(v * 100) + '%');
    wireSlider('s-vols', (v) => { s.set('sfxVolume', v); g.audio.setVolumes(s.get('masterVolume'), s.get('sfxVolume'), s.get('ambientVolume')); }, (v) => Math.round(v * 100) + '%');
    wireSlider('s-vola', (v) => { s.set('ambientVolume', v); g.audio.setVolumes(s.get('masterVolume'), s.get('sfxVolume'), s.get('ambientVolume')); }, (v) => Math.round(v * 100) + '%');
    wireSlider('s-sens', (v) => { s.set('sensitivity', v); g.camera.sensitivity = 0.0022 * v * (s.get('invertY') ? -1 : 1); }, (v) => Number(v).toFixed(1) + '×');
    wireSlider('s-shake', (v) => s.set('cameraShake', v), (v) => Number(v).toFixed(1));
    wireSlider('s-fov', (v) => { s.set('fov', v); g.camera.fovBase = v; }, (v) => v + '°');
    wireSlider('s-time', (v) => s.set('timeScale', v), (v) => Number(v).toFixed(2) + '×');

    const nameInp = el('s-name');
    if (nameInp) nameInp.addEventListener('change', () => s.set('playerName', nameInp.value.trim() || 'Player'));
    const mpInp = el('s-mpurl');
    if (mpInp) mpInp.addEventListener('change', () => s.set('mpServer', mpInp.value.trim()));
    const auInp = el('s-authurl');
    if (auInp) auInp.addEventListener('change', () => s.set('authServer', auInp.value.trim()));
    const reset = el('s-reset');
    if (reset) reset.addEventListener('click', () => { s.reset(); g.applyGraphics(); this.renderSettings(); });
  }

  /* ================= character creator ================= */
  _ensurePreview() {
    if (this._preview) { this._buildCustomControls(); return; }
    const canvas = el('custom-canvas');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setSize(360, 520, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a3f38, 1.1));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(2, 4, 3);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xd4af6a, 1.2);
    rim.position.set(-3, 2, -2);
    scene.add(rim);
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(1.4, 32),
      new THREE.MeshStandardMaterial({ color: 0x1a2027, roughness: 0.9 })
    );
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
    const rig = new CharacterRig(this.game.materials, { custom: this.game.playerCustom });
    scene.add(rig.group);
    const camera = new THREE.PerspectiveCamera(38, 360 / 520, 0.1, 50);
    camera.position.set(0, 1.25, 3.4);
    camera.lookAt(0, 1.0, 0);
    this._preview = { renderer, scene, rig, camera };
    this._buildCustomControls();
  }

  _buildCustomControls() {
    const g = this.game;
    const c = g.playerCustom;
    const wrap = el('custom-controls');
    const swatchGroup = (title, key, colors) =>
      `<div class="cust-group"><h3>${title}</h3><div class="cust-opts">` +
      colors.map((hex, i) => `<button class="cust-opt ${c[key] === i ? 'on' : ''}" data-cust="${key}" data-val="${i}" style="background:#${hex.toString(16).padStart(6, '0')}" title="${i}"></button>`).join('') +
      `</div></div>`;
    const txtGroup = (title, key, labels, values) =>
      `<div class="cust-group"><h3>${title}</h3><div class="cust-opts">` +
      labels.map((l, i) => `<button class="cust-opt txt ${String(c[key]) === String(values[i]) ? 'on' : ''}" data-cust="${key}" data-val="${values[i]}">${l}</button>`).join('') +
      `</div></div>`;

    wrap.innerHTML =
      swatchGroup('SKIN TONE', 'skin', COLOR_SWATCH.skin) +
      swatchGroup('HAIR COLOUR', 'hairColor', COLOR_SWATCH.hair) +
      txtGroup('HAIR STYLE', 'hairStyle', HAIR_STYLES, HAIR_STYLES.map((_, i) => i)) +
      swatchGroup('TOP', 'shirt', COLOR_SWATCH.shirt) +
      swatchGroup('TROUSERS', 'pants', COLOR_SWATCH.pants) +
      swatchGroup('SHOES', 'shoes', COLOR_SWATCH.shoes) +
      txtGroup('ACCESSORY', 'accessory', ['None', 'Glasses', 'Cap', 'Beanie'], ['none', 'glasses', 'cap', 'beanie']) +
      `<div class="cust-group"><h3>IDENTITY</h3><div class="cust-opts"><input id="cust-name" maxlength="20" value="${escapeHtml(g.settings.get('playerName') || '')}" style="background:#0b0f16;border:1px solid var(--line);color:var(--txt);padding:9px 12px;border-radius:6px;width:100%"></div></div>`;

    wrap.querySelectorAll('[data-cust]').forEach((b) => b.addEventListener('click', () => {
      const key = b.getAttribute('data-cust');
      const val = b.getAttribute('data-val');
      c[key] = isNaN(+val) ? val : +val;
      g.applyPlayerCustom();
      if (this._preview) this._preview.rig.customize(c);
      g.audio.play('click');
      this._buildCustomControls();
    }));
    const nameInp = el('cust-name');
    if (nameInp) nameInp.addEventListener('change', () => g.settings.set('playerName', nameInp.value.trim() || 'Player'));
  }

  updatePreview(dt) {
    if (!this._preview || !this.isOpen('custom-screen')) return;
    const p = this._preview;
    p.rig.group.rotation.y += dt * 0.55;
    p.rig.update(dt, 0);
    p.renderer.render(p.scene, p.camera);
  }

  /* ================= inventory / shop / dealer ================= */
  refreshInventory() {
    if (this.isOpen('inventory-screen')) this.renderInventory();
  }

  openInventory() {
    this._shopMode = null;
    this._invSelected = null;
    this.renderInventory();
    this.showScreen('inventory-screen');
  }

  openShop(items, title = 'SHOP') {
    this._shopMode = { kind: 'items', items, title };
    this._invSelected = null;
    this.renderInventory();
    this.showScreen('inventory-screen');
  }

  openDealer() {
    this._shopMode = { kind: 'dealer', title: 'MERIDIAN MOTORS — VEHICLES' };
    this._invSelected = null;
    this.renderInventory();
    this.showScreen('inventory-screen');
  }

  renderInventory() {
    const g = this.game;
    const grid = el('inv-grid');
    const detail = el('inv-detail');
    const eco = g.economy;
    grid.innerHTML = '';

    if (this._shopMode && this._shopMode.kind === 'dealer') {
      for (const offer of VEHICLE_DEALER) {
        const spec = VEHICLE_SPECS[offer.spec];
        const slot = document.createElement('div');
        slot.className = 'inv-slot' + (this._invSelected === offer.spec ? ' on' : '');
        slot.innerHTML = `<span style="font-size:15px;text-align:center;line-height:1.2;padding:4px">${escapeHtml(spec.name)}</span>`;
        slot.addEventListener('click', () => { this._invSelected = offer.spec; this.renderInventory(); });
        grid.appendChild(slot);
      }
      const offer = VEHICLE_DEALER.find((o) => o.spec === this._invSelected);
      detail.innerHTML = offer
        ? `<div class="inv-type">${escapeHtml(this._shopMode.title)}</div><div class="inv-name">${escapeHtml(VEHICLE_SPECS[offer.spec].name)}</div>
           <div class="inv-desc">${escapeHtml(offer.label)}</div>
           <div class="inv-desc" style="margin-top:10px">Top speed ${Math.round(VEHICLE_SPECS[offer.spec].top * 3.6)} km/h · Seats ${VEHICLE_SPECS[offer.spec].seats}</div>
           <div class="inv-act"><button class="pp-btn" id="inv-buy" style="width:auto;padding:10px 22px">BUY — ${formatMoney(offer.price)}</button></div>`
        : `<div class="inv-empty">Select a vehicle to view details.<br><br>Cash: <b style="color:var(--gold)">${formatMoney(eco.cash)}</b> · Bank: <b style="color:var(--gold)">${formatMoney(eco.bank)}</b></div>`;
      const buy = el('inv-buy');
      if (buy) buy.addEventListener('click', () => {
        if (eco.buyVehicle(offer.spec, offer.price)) { this.renderInventory(); this.game.audio.play('success'); }
      });
      return;
    }

    if (this._shopMode && this._shopMode.kind === 'items') {
      for (const id of this._shopMode.items) {
        const def = ITEM_DEFS[id];
        const slot = document.createElement('div');
        slot.className = 'inv-slot' + (this._invSelected === id ? ' on' : '');
        slot.innerHTML = `<span style="font-size:26px">${def.icon}</span><span style="position:absolute;bottom:4px;left:6px;font-size:10px;color:var(--dim)">${formatMoney(def.price)}</span>`;
        slot.addEventListener('click', () => { this._invSelected = id; this.renderInventory(); });
        grid.appendChild(slot);
      }
      const def = ITEM_DEFS[this._invSelected];
      detail.innerHTML = def
        ? `<div class="inv-type">${escapeHtml(this._shopMode.title)}</div><div class="inv-name">${escapeHtml(def.name)}</div><div class="inv-type">${escapeHtml(def.type)}</div><div class="inv-desc">${escapeHtml(def.desc)}</div>
           <div class="inv-act"><button class="pp-btn" id="inv-buy" style="width:auto;padding:10px 22px">BUY — ${formatMoney(def.price)}</button></div>`
        : `<div class="inv-empty">Select an item to buy.</div>`;
      const buy = el('inv-buy');
      if (buy) buy.addEventListener('click', () => { if (eco.buyItem(this._invSelected)) this.renderInventory(); });
      return;
    }

    // plain inventory
    const owned = [...eco.inventory.entries()].filter(([, q]) => q > 0);
    for (const [id, qty] of owned) {
      const def = ITEM_DEFS[id];
      const slot = document.createElement('div');
      slot.className = 'inv-slot' + (this._invSelected === id ? ' on' : '');
      slot.innerHTML = `<span style="font-size:26px">${def.icon}</span><span class="qty">×${qty}</span>`;
      slot.addEventListener('click', () => { this._invSelected = id; this.renderInventory(); });
      grid.appendChild(slot);
    }
    for (let i = owned.length; i < 24; i++) {
      const slot = document.createElement('div');
      slot.className = 'inv-slot';
      slot.style.opacity = '0.35';
      grid.appendChild(slot);
    }
    const def = ITEM_DEFS[this._invSelected];
    if (def && eco.count(this._invSelected) > 0) {
      detail.innerHTML = `<div class="inv-name">${escapeHtml(def.name)}</div><div class="inv-type">${escapeHtml(def.type)} · ×${eco.count(this._invSelected)}</div><div class="inv-desc">${escapeHtml(def.desc)}</div>
        <div class="inv-act"><button class="pp-btn" id="inv-use" style="width:auto;padding:10px 22px">USE</button><button class="pp-btn" id="inv-drop" style="width:auto;padding:10px 22px">DROP</button></div>`;
      el('inv-use').addEventListener('click', () => eco.useItem(this._invSelected));
      el('inv-drop').addEventListener('click', () => { eco.removeItem(this._invSelected); this._invSelected = null; this.renderInventory(); });
    } else {
      detail.innerHTML = `<div class="inv-empty">${owned.length ? 'Select an item' : 'Your bag is empty. Visit a shop, café or club and press E.'}</div>`;
    }
  }

  /* ================= missions panel ================= */
  refreshMissions() {
    if (this.isOpen('missions-screen')) this.renderMissions();
  }

  renderMissions() {
    const g = this.game;
    const wrap = el('miss-list');
    const next = g.missions.nextStory();
    const cur = g.missions.current;
    let html = '';

    if (cur) {
      html += `<div class="miss-item"><span class="state">ACTIVE</span><h4>${escapeHtml(cur.def.title)}</h4><p>${escapeHtml(cur.steps[cur.idx]?.text || cur.def.desc || '')}</p>
        <button class="pp-btn" id="miss-cancel" style="width:auto;padding:8px 18px;margin-top:10px">ABANDON</button></div>`;
    }
    if (next) {
      html += `<div class="miss-item"><span class="state">NEXT STORY</span><h4>${escapeHtml(next.title)}</h4><p>${escapeHtml(next.desc)}</p>
        <div class="reward">${formatMoney(next.reward)} · +${next.respect} RESPECT</div>
        ${cur ? '' : '<button class="pp-btn" id="miss-start" style="width:auto;padding:8px 18px;margin-top:10px">START MISSION</button>'}</div>`;
    } else if (!cur) {
      html += `<div class="miss-item done"><span class="state">DONE</span><h4>Story Complete</h4><p>You finished the Meridian story. The city is yours — work, race, buy property and explore.</p></div>`;
    }
    const acts = [
      ['taxi', '🚕 Taxi Driver', 'Pick up passengers anywhere in the city and drive them to their destination. Tips for careful driving.'],
      ['courier', '📦 Courier Runs', 'Collect parcels and deliver them across districts. Longer runs pay more.'],
      ['race', '🏁 Street Circuit', 'A checkpoint loop around your district, against the clock.'],
      ['bus', '🚌 Bus Route', 'Take a city bus and serve every stop on the route.'],
    ];
    for (const [kind, title, desc] of acts) {
      html += `<div class="miss-item"><span class="state">WORK</span><h4>${title}</h4><p>${desc}</p>
        ${cur ? '' : `<button class="pp-btn" data-act="${kind}" style="width:auto;padding:8px 18px;margin-top:10px">START SHIFT</button>`}</div>`;
    }
    wrap.innerHTML = html;

    const start = el('miss-start');
    if (start) start.addEventListener('click', () => { if (g.missions.startStory()) this.game.hidePanel('missions-screen'); });
    const cancel = el('miss-cancel');
    if (cancel) cancel.addEventListener('click', () => { g.missions.stopCurrent(); this.renderMissions(); });
    wrap.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
      if (g.missions.startActivity(b.getAttribute('data-act'))) this.game.hidePanel('missions-screen');
    }));
  }
}


