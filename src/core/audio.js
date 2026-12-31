// Fully procedural WebAudio engine: synthesized SFX, engine loop, city ambience,
// distance-attenuated sirens and footsteps. No audio assets are shipped.
import { clamp } from './utils.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxGain = null;
    this.ambientGain = null;
    this.listener = { x: 0, y: 0, z: 0 };
    this._vol = { master: 0.8, sfx: 0.9, ambient: 0.7 };
    this._engineNodes = null;
    this._siren = null;
    this._sirenHigh = false;
    this._sirenTimer = 0;
    this._noiseBuf = null;
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = this._vol.master;
    this.master.connect(ctx.destination);
    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.value = this._vol.sfx;
    this.sfxGain.connect(this.master);
    this.ambientGain = ctx.createGain();
    this.ambientGain.gain.value = this._vol.ambient;
    this.ambientGain.connect(this.master);

    // Shared noise buffer
    const len = ctx.sampleRate * 2;
    this._noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this._noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    this._startAmbience();
    this._startRain();
    this._startEngine();
    this._startSiren();
  }

  setVolumes(master, sfx, ambient) {
    this._vol = { master, sfx, ambient };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(master, t, 0.05);
    this.sfxGain.gain.setTargetAtTime(sfx, t, 0.05);
    this.ambientGain.gain.setTargetAtTime(ambient, t, 0.05);
  }

  setListener(x, y, z) { this.listener.x = x; this.listener.y = y; this.listener.z = z; }

  _distGain(pos, maxDist = 90) {
    if (!pos) return 1;
    const dx = pos.x - this.listener.x, dy = (pos.y || 0) - this.listener.y, dz = pos.z - this.listener.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    return clamp(1 - d / maxDist, 0, 1);
  }

  _startAmbience() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
    const g = ctx.createGain(); g.gain.value = 0.05;
    // slow city swell LFO
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.02;
    lfo.connect(lfoG); lfoG.connect(g.gain);
    src.connect(f); f.connect(g); g.connect(this.ambientGain);
    src.start(); lfo.start();
    this._ambGain = g;
  }

  _startRain() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 0.4;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(this.ambientGain);
    src.start();
    this._rainGain = g;
  }

  setRain(amount) {
    if (this._rainGain) this._rainGain.gain.setTargetAtTime(clamp(amount, 0, 1) * 0.22, this.ctx.currentTime, 0.4);
  }

  setAmbienceLevel(v) {
    if (this._ambGain) this._ambGain.gain.setTargetAtTime(0.02 + clamp(v, 0, 1) * 0.07, this.ctx.currentTime, 0.5);
  }

  _startEngine() {
    const ctx = this.ctx;
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 42;
    const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 21;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320; f.Q.value = 2;
    const g = ctx.createGain(); g.gain.value = 0;
    o1.connect(f); o2.connect(f); f.connect(g); g.connect(this.sfxGain);
    o1.start(); o2.start();
    this._engineNodes = { o1, o2, f, g };
  }

  // Called every frame while driving: rpm01 0..1, speed01 0..1
  engine(rpm01, speed01) {
    if (!this._engineNodes) return;
    const t = this.ctx.currentTime;
    const base = 38 + rpm01 * 165 + speed01 * 30;
    this._engineNodes.o1.frequency.setTargetAtTime(base, t, 0.06);
    this._engineNodes.o2.frequency.setTargetAtTime(base * 0.5, t, 0.06);
    this._engineNodes.f.frequency.setTargetAtTime(260 + rpm01 * 900, t, 0.08);
    this._engineNodes.g.gain.setTargetAtTime(0.05 + rpm01 * 0.16, t, 0.08);
  }

  engineOff() {
    if (!this._engineNodes) return;
    this._engineNodes.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12);
  }

  _startSiren() {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 720;
    const g = ctx.createGain(); g.gain.value = 0;
    o.connect(g); g.connect(this.sfxGain);
    o.start();
    this._siren = { o, g };
    this._sirenPos = null;
  }

  setSiren(pos) { this._sirenPos = pos; }

  update(dt) {
    if (!this.ctx || !this._siren) return;
    // siren two-tone
    this._sirenTimer -= dt;
    if (this._sirenTimer <= 0) {
      this._sirenTimer = 0.42;
      this._sirenHigh = !this._sirenHigh;
      this._siren.o.frequency.setTargetAtTime(this._sirenHigh ? 960 : 690, this.ctx.currentTime, 0.05);
    }
    const g = this._sirenPos ? this._distGain(this._sirenPos, 260) * 0.12 : 0;
    this._siren.g.gain.setTargetAtTime(g, this.ctx.currentTime, 0.15);
  }

  /* ---------------- one-shot SFX ---------------- */
  play(name, opts = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const vol = clamp(opts.volume ?? 1, 0, 1) * this._distGain(opts.pos, opts.maxDist || 90);
    if (vol <= 0.003) return;

    const burst = (freq, dur, gainMul, type = 'lowpass', q = 0.7) => {
      const src = ctx.createBufferSource(); src.buffer = this._noiseBuf;
      src.playbackRate.value = 0.7 + Math.random() * 0.6;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol * gainMul, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(f); f.connect(g); g.connect(this.sfxGain);
      src.start(t, Math.random()); src.stop(t + dur + 0.05);
    };
    const tone = (f0, f1, dur, gainMul, type = 'sine') => {
      const o = ctx.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol * gainMul, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(this.sfxGain);
      o.start(t); o.stop(t + dur + 0.05);
    };

    switch (name) {
      case 'jump': tone(220, 420, 0.16, 0.12); break;
      case 'land': burst(300, 0.14, 0.35); break;
      case 'hurt': tone(180, 60, 0.22, 0.4, 'square'); burst(500, 0.12, 0.2); break;
      case 'crash': burst(900, 0.4, 0.9); burst(240, 0.55, 0.8); tone(90, 30, 0.4, 0.5); break;
      case 'click': tone(1400, 1100, 0.05, 0.15, 'square'); break;
      case 'cash': tone(880, 880, 0.09, 0.25); setTimeout(() => this.play('cash2', opts), 70); break;
      case 'cash2': tone(1320, 1320, 0.14, 0.25); break;
      case 'success': [523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, f, 0.18, 0.22), i * 90)); break;
      case 'fail': tone(320, 140, 0.35, 0.3, 'triangle'); break;
      case 'door': burst(180, 0.18, 0.4); tone(140, 80, 0.15, 0.25); break;
      case 'horn': tone(370, 370, 0.35, 0.4, 'sawtooth'); tone(440, 440, 0.35, 0.3, 'sawtooth'); break;
      case 'splash': burst(1200, 0.3, 0.3, 'bandpass', 1.2); break;
      case 'phone': tone(1040, 1040, 0.12, 0.18); setTimeout(() => tone(1040, 1040, 0.12, 0.18), 220); break;
      case 'explosion': burst(500, 0.9, 1.0); burst(120, 1.3, 1.0); tone(70, 22, 0.9, 0.7); break;
      case 'shot': burst(2500, 0.12, 0.7, 'highpass'); break;
      case 'skid': burst(1600, 0.25, 0.25, 'bandpass', 3); break;
      default: tone(600, 600, 0.08, 0.15);
    }
  }

  footstep(pos, sprinting) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const v = this._distGain(pos, 26) * (sprinting ? 0.16 : 0.1);
    if (v <= 0.005) return;
    const src = ctx.createBufferSource(); src.buffer = this._noiseBuf;
    src.playbackRate.value = 0.5 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500 + Math.random() * 300;
    const g = ctx.createGain();
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    src.connect(f); f.connect(g); g.connect(this.sfxGain);
    src.start(t, Math.random()); src.stop(t + 0.12);
  }
}
