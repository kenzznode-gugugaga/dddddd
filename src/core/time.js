// World clock: 24h day/night cycle, dynamic weather, seasons and a city calendar.
// Drives the sun/moon lights, sky shader, fog and material wetness/lighting states.
import * as THREE from 'three';
import { clamp, lerp, damp, smoothstep } from './utils.js';

export const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
export const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
export const SEASON_NAMES = ['SPRING', 'SUMMER', 'AUTUMN', 'WINTER'];

const LEAF_COLORS = [0x5da244, 0x4a7a34, 0xb06a2c, 0xa79a7d];
const GRASS_TINTS = [0xf2ffe0, 0xffffff, 0xd9c28e, 0xe9f1f5];

const SKY_VERT = `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
}`;
const SKY_FRAG = `
varying vec3 vDir;
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uMoonDir;
uniform float uNight;
void main() {
  float h = clamp(vDir.y, -0.05, 1.0);
  vec3 col = mix(uHorizon, uTop, pow(max(h, 0.0), 0.62));
  float sd = max(dot(vDir, uSunDir), 0.0);
  col += uSunColor * (pow(sd, 350.0) * 1.6 + pow(sd, 8.0) * 0.28);
  float md = max(dot(vDir, uMoonDir), 0.0);
  col += vec3(0.75, 0.82, 0.95) * pow(md, 600.0) * uNight * 0.9;
  col += vec3(0.5, 0.58, 0.72) * pow(md, 20.0) * uNight * 0.06;
  gl_FragColor = vec4(col, 1.0);
}`;

export class TimeSystem {
  constructor(game) {
    this.game = game;
    this.minutes = 8 * 60;
    this.absDay = 11; // 12 January, year 1
    this.weather = 'clear';
    this.cloudiness = 0.12;
    this.precip = 0;       // 0..1 current precipitation amount
    this._wet = 0;
    this.nightFactor = 0;
    this.dayFactor = 1;
    this.sunDir = new THREE.Vector3(0.4, 0.8, 0.2).normalize();
    this.skyColor = new THREE.Color(0x9fc4e0);
    this._weatherTimer = 300;
    this._season = -1;
    this._sunColor = new THREE.Color();

    const scene = game.scene;

    // --- lights ---
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -160; sc.right = 160; sc.top = 160; sc.bottom = -160;
    sc.near = 10; sc.far = 700;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.6;
    scene.add(this.sun);
    scene.add(this.sun.target);

    this.hemi = new THREE.HemisphereLight(0xbcd7f0, 0x5a5f52, 0.7);
    scene.add(this.hemi);
    this.amb = new THREE.AmbientLight(0x30405a, 0.35);
    scene.add(this.amb);

    // --- sky dome + stars (parented to a group that follows the camera) ---
    this.skyGroup = new THREE.Group();
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: {
        uTop: { value: new THREE.Color(0x3a7bd5) },
        uHorizon: { value: new THREE.Color(0xbcd7ea) },
        uSunDir: { value: this.sunDir },
        uSunColor: { value: new THREE.Color(0xffe9b8) },
        uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
        uNight: { value: 0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyMat = skyMat;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(4200, 32, 16), skyMat);
    sky.frustumCulled = false;
    this.skyGroup.add(sky);

    const starCount = 900;
    const sp = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const y = Math.random() * 0.95 + 0.05;
      const r = Math.sqrt(1 - y * y) * 4000;
      sp[i * 3] = Math.cos(a) * r; sp[i * 3 + 1] = y * 4000; sp[i * 3 + 2] = Math.sin(a) * r;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.starMat = new THREE.PointsMaterial({
      color: 0xdfe8ff, size: 1.6, sizeAttenuation: false,
      transparent: true, opacity: 0, depthWrite: false, fog: false,
    });
    const stars = new THREE.Points(sg, this.starMat);
    stars.frustumCulled = false;
    this.skyGroup.add(stars);
    scene.add(this.skyGroup);

    // --- fog ---
    scene.fog = new THREE.FogExp2(0x9db8cc, 0.0016);

    this._cTop = new THREE.Color();
    this._cHor = new THREE.Color();
    this._cSun = new THREE.Color();
    this._cFog = new THREE.Color();
    this._applySeason(true);
  }

  get dayOfYear() { return ((this.absDay % 360) + 360) % 360; }
  get season() { return Math.floor(this.dayOfYear / 90); }
  get seasonName() { return SEASON_NAMES[this.season]; }
  get hours() { return this.minutes / 60; }

  dateLabel() {
    const doy = this.dayOfYear;
    const month = Math.min(11, Math.floor(doy / 30));
    const day = (doy % 30) + 1;
    return `${WEEKDAYS[((this.absDay % 7) + 7) % 7]} ${String(day).padStart(2, '0')} ${MONTHS[month]}`;
  }

  weatherLabel() {
    return { clear: 'CLEAR', cloudy: 'OVERCAST', rain: 'RAIN', storm: 'STORM', snow: 'SNOW' }[this.weather];
  }

  // Sleep / fast-forward: advance to 06:00 next day (handles day rollover + daily hooks).
  sleepToMorning() {
    this.minutes = 6 * 60;
    this.absDay += 1;
    this._applySeason();
    if (this.game.onNewDay) this.game.onNewDay();
  }

  advanceMinutes(n) {
    this.minutes += n;
    while (this.minutes >= 1440) {
      this.minutes -= 1440;
      this.absDay += 1;
      this._applySeason();
      if (this.game.onNewDay) this.game.onNewDay();
    }
  }

  _applySeason(force = false) {
    if (!force && this.season === this._season) return;
    this._season = this.season;
    const leaf = LEAF_COLORS[this.season];
    if (this.game.world) this.game.world.setSeasonColor(new THREE.Color(leaf));
    if (this.game.materials) this.game.materials.setSeason(GRASS_TINTS[this.season], leaf);
  }

  _rollWeather() {
    this._weatherTimer = 240 + Math.random() * 420; // game-minutes until next change
    const r = Math.random();
    const s = this.season;
    let pool;
    if (s === 3) pool = [['clear', 0.4], ['cloudy', 0.25], ['snow', 0.3], ['rain', 0.05]];
    else if (s === 2) pool = [['clear', 0.35], ['cloudy', 0.25], ['rain', 0.3], ['storm', 0.1]];
    else if (s === 1) pool = [['clear', 0.62], ['cloudy', 0.2], ['rain', 0.13], ['storm', 0.05]];
    else pool = [['clear', 0.48], ['cloudy', 0.25], ['rain', 0.22], ['storm', 0.05]];
    let acc = 0;
    for (const [w, p] of pool) { acc += p; if (r <= acc) { this.weather = w; break; } }
  }

  update(dt) {
    const g = this.game;
    const timeScale = g.settings ? g.settings.get('timeScale') : 1;
    if (!g.paused) this.advanceMinutes(dt * timeScale * 1.0); // 1 real second = 1 game minute

    // weather state machine
    this._weatherTimer -= dt * timeScale;
    if (this._weatherTimer <= 0) this._rollWeather();
    const wTarget = {
      clear: { cloud: 0.1, precip: 0 },
      cloudy: { cloud: 0.75, precip: 0 },
      rain: { cloud: 0.9, precip: 0.65 },
      storm: { cloud: 1.0, precip: 1.0 },
      snow: { cloud: 0.85, precip: 0.7 },
    }[this.weather];
    this.cloudiness = damp(this.cloudiness, wTarget.cloud, 0.25, dt);
    this.precip = damp(this.precip, wTarget.precip, 0.3, dt);
    const wetTarget = this.weather === 'rain' || this.weather === 'storm' ? 1 : this.weather === 'snow' ? 0.45 : this.weather === 'cloudy' ? 0.2 : 0;
    this._wet = damp(this._wet, wetTarget, 0.08, dt);
    if (g.materials) g.materials.setWetness(this._wet);

    // sun path: rises ~06:00, sets ~19:00, peaks at noon
    const t = this.minutes / 1440; // 0..1
    const sunAngle = (t - 0.25) * Math.PI * 2; // 06:00 -> 0
    const elev = Math.sin(sunAngle); // -1..1
    const azim = (t - 0.25) * Math.PI; // sweep east -> west
    this.sunDir.set(Math.cos(azim) * 0.85, Math.max(elev, -0.4), 0.45).normalize();

    const dayF = sstep(-0.06, 0.28, elev);
    const duskF = clamp(1 - Math.abs(elev) / 0.22, 0, 1) * (elev > -0.18 ? 1 : 0);
    this.dayFactor = dayF;
    this.nightFactor = 1 - sstep(-0.18, 0.02, elev);

    const weatherDim = 1 - this.cloudiness * 0.72;
    const interior = g.interiorActive;
    const sunI = interior ? 0.12 : Math.max(0, elev) * 3.2 * weatherDim * (0.25 + dayF * 0.75);

    // sun light follows player for shadow coverage
    const focus = g.vehicle && g.vehicle.isDriving ? g.vehicle.pos : g.player ? g.player.pos : this.sunDir;
    this.sun.position.set(focus.x + this.sunDir.x * 320, Math.max(focus.y || 0, 0) + this.sunDir.y * 320 + 40, focus.z + this.sunDir.z * 320);
    this.sun.target.position.set(focus.x, focus.y || 0, focus.z);
    this.sun.intensity = sunI * (interior ? 0.15 : 1);
    this.sun.castShadow = !interior && g.settings ? g.settings.get('shadows') : false;

    // colors through the day
    const nightTop = this._cTop.set(0x05070f), nightHor = new THREE.Color(0x0b1020);
    const dayTop = new THREE.Color(0x2f6fd0), dayHor = new THREE.Color(0xbdd8ea);
    const duskTop = new THREE.Color(0x35406e), duskHor = new THREE.Color(0xe8825a);
    const mix = (a, b, f) => a.clone().lerp(b, f);

    let top = mix(nightTop, dayTop, dayF);
    let hor = mix(nightHor, dayHor, dayF);
    top.lerp(duskTop, duskF * 0.55);
    hor.lerp(duskHor, duskF * 0.8);

    const dim = 1 - this.cloudiness * 0.45;
    top.multiplyScalar(dim); hor.multiplyScalar(lerp(dim, 1, dayF));
    if (this.weather === 'snow') hor.lerp(new THREE.Color(0xcdd6dd), 0.4 * (1 - this.nightFactor));

    this.skyColor.copy(hor);
    const u = this.skyMat.uniforms;
    u.uTop.value.copy(top);
    u.uHorizon.value.copy(hor);
    u.uSunDir.value.copy(this.sunDir);
    this._sunColor.set(0xffe9b8).lerp(new THREE.Color(0xff7a30), duskF);
    u.uSunColor.value.copy(this._sunColor).multiplyScalar((interior ? 0 : 1) * (1 - this.cloudiness * 0.6));
    u.uMoonDir.value.set(-this.sunDir.x, Math.max(0.25, -this.sunDir.y), -this.sunDir.z).normalize();
    u.uNight.value = this.nightFactor;
    this.starMat.opacity = this.nightFactor * (1 - this.cloudiness) * (interior ? 0 : 1);

    // lights ambience
    this.sun.color.copy(this._sunColor);
    this.hemi.intensity = interior ? 0.12 : 0.18 + dayF * 0.75 * weatherDim;
    this.hemi.color.copy(hor).lerp(new THREE.Color(0xffffff), 0.3);
    this.hemi.groundColor.set(0x55584e).multiplyScalar(0.3 + dayF * 0.7);
    this.amb.intensity = interior ? 0.55 : 0.12 + (1 - dayF) * 0.2;

    // fog
    const fog = g.scene.fog;
    const density = interior
      ? 0.09
      : 0.0013 + this.nightFactor * 0.0007 + this.precip * 0.0018 + (this.weather === 'storm' ? 0.0012 : 0);
    fog.density = density;
    fog.color.copy(interior ? new THREE.Color(0x060606) : hor);

    if (g.materials) g.materials.setNight(interior ? 0.35 : this.nightFactor);

    // sky follows camera
    if (g.cameraObj) this.skyGroup.position.copy(g.cameraObj.position);

    // weather particles + audio
    if (g.effects) {
      g.effects.setPrecipitation(
        this.weather === 'rain' || this.weather === 'storm' ? this.precip : 0,
        this.weather === 'snow' ? this.precip : 0
      );
    }
    if (g.audio) g.audio.setRain(this.weather === 'rain' || this.weather === 'storm' ? this.precip : 0);
  }

  // Shadow map size / enable changes from settings (requires material update by caller).
  setShadowSize(size) {
    const s = this.sun.shadow;
    if (s.mapSize.x === size && s.map) return;
    s.mapSize.set(size, size);
    if (s.map) { s.map.dispose(); s.map = null; }
  }
}
