// Player settings, saved in localStorage.
const KEY = 'volt-arena-settings-v3';

const DEFAULTS = {
  name: '', sens: 1.0, fov: 90, invertY: false, headBob: true, smoothing: 0, fovKick: true,
  master: 0.8, music: 0.35, sfx: 0.9, quality: 'low', fpsCap: 30, touchLook: 3.2,
  cross: { color: '#ffffff', size: 8, gap: 5, thickness: 2, dot: false, outline: true, opacity: 1 },
};

class Settings {
  constructor() {
    this.data = JSON.parse(JSON.stringify(DEFAULTS));
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
      for (const k of Object.keys(DEFAULTS)) {
        if (k === 'cross') Object.assign(this.data.cross, saved.cross || {});
        else if (saved[k] !== undefined && typeof saved[k] === typeof DEFAULTS[k]) this.data[k] = saved[k];
      }
    } catch { /* private mode or corrupt data: use defaults */ }
    this.listeners = new Set();
  }
  get(k) { return this.data[k]; }
  set(k, v) {
    if (k.startsWith('cross.')) this.data.cross[k.slice(6)] = v; else this.data[k] = v;
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* ignore */ }
    for (const fn of this.listeners) fn(k, v);
  }
  onChange(fn) { this.listeners.add(fn); }
}
export const settings = new Settings();
