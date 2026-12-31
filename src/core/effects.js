// GPU point-sprite particle system (debris / smoke / sparks / explosions)
// plus camera-local rain streaks and snowfall.
import * as THREE from 'three';
import { clamp } from './utils.js';

const VERT = `
attribute vec3 aColor;
attribute float aSize;
attribute float aAlpha;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (140.0 / max(1.0, -mv.z));
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float a = smoothstep(0.5, 0.12, d) * vAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor, a);
}`;

const MAX = 3000;

export class Effects {
  constructor(game) {
    this.game = game;
    this.pos = new Float32Array(MAX * 3);
    this.col = new Float32Array(MAX * 3);
    this.size = new Float32Array(MAX);
    this.alpha = new Float32Array(MAX);
    this.vel = new Float32Array(MAX * 3);
    this.life = new Float32Array(MAX);
    this.maxLife = new Float32Array(MAX);
    this.grav = new Float32Array(MAX);
    this.grow = new Float32Array(MAX);
    this.baseAlpha = new Float32Array(MAX);
    this.cursor = 0;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    game.scene.add(this.points);

    this.flash = new THREE.PointLight(0xffa040, 0, 60, 1.8);
    game.scene.add(this.flash);
    this._flashDecay = 0;

    this._buildRain();
    this._buildSnow();
  }

  _buildRain() {
    const N = 700;
    this.rainCount = N;
    this.rainPos = new Float32Array(N * 6);
    this.rainDrops = [];
    for (let i = 0; i < N; i++) {
      this.rainDrops.push({
        x: (Math.random() - 0.5) * 90,
        y: Math.random() * 45,
        z: (Math.random() - 0.5) * 90,
        v: 24 + Math.random() * 10,
      });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.rainMat = new THREE.LineBasicMaterial({ color: 0xa8c4dc, transparent: true, opacity: 0 });
    this.rain = new THREE.LineSegments(geo, this.rainMat);
    this.rain.frustumCulled = false;
    this.game.scene.add(this.rain);
  }

  _buildSnow() {
    const N = 900;
    this.snowCount = N;
    this.snowPos = new Float32Array(N * 3);
    this.snowFlakes = [];
    for (let i = 0; i < N; i++) {
      this.snowFlakes.push({
        x: (Math.random() - 0.5) * 80,
        y: Math.random() * 40,
        z: (Math.random() - 0.5) * 80,
        v: 1.5 + Math.random() * 2,
        ph: Math.random() * 6.28,
      });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.snowPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.snowMat = new THREE.PointsMaterial({
      color: 0xffffff, size: 0.14, transparent: true, opacity: 0, depthWrite: false,
    });
    this.snow = new THREE.Points(geo, this.snowMat);
    this.snow.frustumCulled = false;
    this.game.scene.add(this.snow);
  }

  setPrecipitation(rainAmt, snowAmt) {
    this._rainAmt = clamp(rainAmt, 0, 1);
    this._snowAmt = clamp(snowAmt, 0, 1);
    this.rainMat.opacity = this._rainAmt * 0.5;
    this.snowMat.opacity = this._snowAmt * 0.9;
    this.rain.visible = this._rainAmt > 0.02;
    this.snow.visible = this._snowAmt > 0.02;
  }

  spawn(x, y, z, opts = {}) {
    const {
      count = 8, color = 0xcccccc, speed = 4, up = 2, life = 1,
      size = 10, gravity = 9, grow = 0, alpha = 1, spread = 0.4,
    } = opts;
    const c = new THREE.Color(color);
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % MAX;
      this.pos[i * 3] = x + (Math.random() - 0.5) * spread;
      this.pos[i * 3 + 1] = y + (Math.random() - 0.5) * spread;
      this.pos[i * 3 + 2] = z + (Math.random() - 0.5) * spread;
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.3 + Math.random() * 0.7);
      this.vel[i * 3] = Math.cos(a) * sp;
      this.vel[i * 3 + 1] = up * (Math.random() * 1.4 - 0.4);
      this.vel[i * 3 + 2] = Math.sin(a) * sp;
      this.col[i * 3] = c.r; this.col[i * 3 + 1] = c.g; this.col[i * 3 + 2] = c.b;
      this.size[i] = size * (0.6 + Math.random() * 0.8);
      this.life[i] = this.maxLife[i] = life * (0.5 + Math.random());
      this.grav[i] = gravity;
      this.grow[i] = grow;
      this.baseAlpha[i] = alpha;
      this.alpha[i] = alpha;
    }
  }

  spawnDebris(pos, count = 8, color = 0x8a8d90) {
    this.spawn(pos.x, (pos.y || 0) + 0.7, pos.z, {
      count: Math.min(26, count), color, speed: 5, up: 4, life: 0.9, size: 9, gravity: 14,
    });
    this.spawn(pos.x, (pos.y || 0) + 0.5, pos.z, {
      count: Math.ceil(count / 2), color: 0xffb45e, speed: 3, up: 3, life: 0.3, size: 7, gravity: 4, alpha: 0.9,
    });
  }

  spawnSmoke(x, y, z) {
    this.spawn(x, y, z, {
      count: 3, color: 0x4a4d50, speed: 0.6, up: 2.2, life: 1.8, size: 16, gravity: -1.2, grow: 26, alpha: 0.5, spread: 0.3,
    });
  }

  spawnSparks(pos, count = 16) {
    this.spawn(pos.x, (pos.y || 0) + 0.6, pos.z, {
      count, color: 0xffc46a, speed: 7, up: 4, life: 0.45, size: 6, gravity: 12, alpha: 1,
    });
  }

  explosion(pos) {
    this.spawnDebris(pos, 40, 0x6a6d70);
    this.spawn(pos.x, pos.y + 1, pos.z, {
      count: 26, color: 0x3c3f42, speed: 3, up: 5, life: 2.4, size: 30, gravity: -1.5, grow: 40, alpha: 0.55, spread: 1.2,
    });
    this.spawnSparks(pos, 40);
    this.flash.position.set(pos.x, pos.y + 2, pos.z);
    this.flash.intensity = 260;
    this._flashDecay = 1;
    if (this.game.audio) this.game.audio.play('explosion', { pos: { x: pos.x, y: pos.y, z: pos.z }, maxDist: 320 });
    if (this.game.camera) this.game.camera.addShake(0.5);
  }

  update(dt, camPos) {
    if (dt <= 0) dt = 0.0001;
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      this.life[i] -= dt;
      const f = clamp(this.life[i] / this.maxLife[i], 0, 1);
      this.alpha[i] = this.baseAlpha[i] * Math.min(1, f * 3);
      this.vel[i * 3 + 1] -= this.grav[i] * dt;
      const drag = Math.exp(-0.6 * dt);
      this.vel[i * 3] *= drag; this.vel[i * 3 + 2] *= drag;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.pos[i * 3 + 1] < 0.05 && this.grav[i] > 0) {
        this.pos[i * 3 + 1] = 0.05;
        this.vel[i * 3 + 1] *= -0.3;
      }
      this.size[i] += this.grow[i] * dt;
    }
    const geo = this.points.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aColor.needsUpdate = true;
    geo.attributes.aSize.needsUpdate = true;
    geo.attributes.aAlpha.needsUpdate = true;

    if (this._flashDecay > 0) {
      this.flash.intensity = dampFlash(this.flash.intensity, dt);
      if (this.flash.intensity < 1) { this.flash.intensity = 0; this._flashDecay = 0; }
    }

    const cx = camPos ? camPos.x : 0, cy = camPos ? camPos.y : 0, cz = camPos ? camPos.z : 0;
    if (this.rain.visible) {
      const p = this.rainPos;
      const slant = (this._rainAmt > 0.8 ? 2.2 : 0.8);
      for (let i = 0; i < this.rainCount; i++) {
        const d = this.rainDrops[i];
        d.y -= d.v * dt;
        if (d.y < 0) { d.y = 42 + Math.random() * 6; d.x = (Math.random() - 0.5) * 90; d.z = (Math.random() - 0.5) * 90; }
        const o = i * 6;
        p[o] = cx + d.x; p[o + 1] = cy + d.y; p[o + 2] = cz + d.z;
        p[o + 3] = cx + d.x + slant; p[o + 4] = cy + d.y - 1.1; p[o + 5] = cz + d.z;
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
    }
    if (this.snow.visible) {
      const p = this.snowPos;
      const t = performance.now() * 0.001;
      for (let i = 0; i < this.snowCount; i++) {
        const d = this.snowFlakes[i];
        d.y -= d.v * dt;
        if (d.y < 0) { d.y = 38 + Math.random() * 5; d.x = (Math.random() - 0.5) * 80; d.z = (Math.random() - 0.5) * 80; }
        const o = i * 3;
        p[o] = cx + d.x + Math.sin(t * 1.3 + d.ph) * 1.6;
        p[o + 1] = cy + d.y;
        p[o + 2] = cz + d.z + Math.cos(t * 1.1 + d.ph) * 1.2;
      }
      this.snow.geometry.attributes.position.needsUpdate = true;
    }
  }
}

function dampFlash(v, dt) { return v * Math.exp(-6 * dt); }
