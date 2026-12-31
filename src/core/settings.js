// Persistent settings with Low/Medium/High/Ultra graphics presets.
import { Emitter } from './utils.js';

export const GRAPHICS_PRESETS = {
  low:    { pixelRatio: 1.0,  shadows: false, shadowSize: 1024, bloom: false, quality: 'low',    traffic: 20, peds: 26 },
  medium: { pixelRatio: 1.25, shadows: true,  shadowSize: 1024, bloom: false, quality: 'medium', traffic: 34, peds: 44 },
  high:   { pixelRatio: 1.75, shadows: true,  shadowSize: 2048, bloom: true,  quality: 'high',   traffic: 48, peds: 64 },
  ultra:  { pixelRatio: 2.0,  shadows: true,  shadowSize: 2048, bloom: true,  quality: 'ultra',  traffic: 64, peds: 84 },
};

const env = (typeof import.meta !== 'undefined' && import.meta.env) || {};

const DEFAULTS = {
  preset: 'high',
  pixelRatio: 1.75, shadows: true, shadowSize: 2048, bloom: true,
  quality: 'high', traffic: 48, peds: 64,
  masterVolume: 0.8, sfxVolume: 0.9, ambientVolume: 0.7,
  sensitivity: 1.0, invertY: false, cameraShake: 1.0, fov: 62,
  timeScale: 1.0, showFps: false, autoSave: true,
  playerName: 'Alex Meridian',
  mpServer: env.VITE_MP_SERVER || '',
  authServer: env.VITE_AUTH_SERVER || '',
};

const KEY = 'meridian-settings';

export class Settings extends Emitter {
  constructor() {
    super();
    this.data = { ...DEFAULTS };
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) Object.assign(this.data, JSON.parse(raw));
    } catch (e) { /* storage unavailable */ }
  }

  get(k) { return this.data[k]; }

  set(k, v) {
    this.data[k] = v;
    this._persist();
    this.emit('change', k, v);
  }

  applyPreset(name) {
    const p = GRAPHICS_PRESETS[name];
    if (!p) return;
    Object.assign(this.data, p, { preset: name });
    this._persist();
    this.emit('preset', name);
    this.emit('change', 'preset', name);
  }

  reset() {
    this.data = { ...DEFAULTS };
    try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
    this.emit('preset', this.data.preset);
  }

  _persist() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch (e) { /* ignore */ }
  }
}
