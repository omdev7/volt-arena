// All audio is synthesised with the Web Audio API (original sounds, no files, no licences).
// The AudioContext is created on the first user gesture to satisfy browser autoplay rules.
import { settings } from './settings.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const LITE = matchMedia('(pointer: coarse) and (hover: none)').matches;
const mtof = (n) => 440 * 2 ** ((n - 69) / 12);

class AudioEngine {
  constructor() { this.ctx = null; this.L = { x: 0, z: 0, yaw: 0 }; this.slideNode = null; settings.onChange(() => this.applyVolumes()); }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const c = (this.ctx = new AC());
      this.master = c.createGain(); this.sfxBus = c.createGain(); this.musicBus = c.createGain();
      this.sfxBus.connect(this.master); this.musicBus.connect(this.master); this.master.connect(c.destination);
      const len = c.sampleRate * 3;
      this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const rl = Math.floor(c.sampleRate * 1.4), ib = c.createBuffer(2, rl, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const a = ib.getChannelData(ch); for (let i = 0; i < rl; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / rl) ** 3; }
      this.reverb = c.createConvolver(); this.reverb.buffer = ib;
      this.revSend = c.createGain(); this.revSend.gain.value = 0.4;
      this.revSend.connect(this.reverb); this.reverb.connect(this.sfxBus);
      this.applyVolumes(); this.startAmbience(); this.startMusic();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  applyVolumes() {
    if (!this.ctx) return;
    const s = settings.data;
    this.master.gain.value = s.master; this.sfxBus.gain.value = s.sfx; this.musicBus.gain.value = s.music;
  }

  setListener(x, z, yaw) { this.L.x = x; this.L.z = z; this.L.yaw = yaw; }

  // ---- building blocks
  burst(dest, { t = 0, dur = 0.1, f0 = 1000, f1 = f0, q = 1, type = 'bandpass', gain = 0.5, attack = 0.002, rev = 0 }) {
    const c = this.ctx, t0 = c.currentTime + t;
    const src = c.createBufferSource(); src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(dest);
    if (rev) { const r = c.createGain(); r.gain.value = rev; g.connect(r); r.connect(this.revSend); }
    src.start(t0, Math.random() * 0.5); src.stop(t0 + dur + 0.05);
  }
  tone(dest, { t = 0, dur = 0.1, f0 = 440, f1 = f0, type = 'sine', gain = 0.3, attack = 0.002, rev = 0 }) {
    const c = this.ctx, t0 = c.currentTime + t;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(dest);
    if (rev) { const r = c.createGain(); r.gain.value = rev; g.connect(r); r.connect(this.revSend); }
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
  out(pos, base) {
    const c = this.ctx;
    if (!pos) { const g = c.createGain(); g.gain.value = base; g.connect(this.sfxBus); return g; }
    const dx = pos.x - this.L.x, dz = pos.z - this.L.z, dist = Math.hypot(dx, dz);
    const g = c.createGain(); g.gain.value = base / (1 + dist * 0.12);
    const p = c.createStereoPanner();
    p.pan.value = dist > 0.5 ? clamp(((dx * Math.cos(this.L.yaw) - dz * Math.sin(this.L.yaw)) / dist) * 0.9, -1, 1) : 0;
    g.connect(p); p.connect(this.sfxBus);
    return g;
  }

  play(name, { pos = null, vol = 1, v = 1 } = {}) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const fn = SFX[name];
    if (fn) fn(this, this.out(pos, vol), v);
  }

  slideStart() {
    if (!this.ctx || this.slideNode) return;
    const c = this.ctx, src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 650; f.Q.value = 0.8;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, c.currentTime); g.gain.linearRampToValueAtTime(0.28, c.currentTime + 0.08);
    src.connect(f); f.connect(g); g.connect(this.sfxBus); src.start();
    this.slideNode = { src, g };
  }
  slideStop() {
    if (!this.slideNode) return;
    const { src, g } = this.slideNode, c = this.ctx;
    g.gain.cancelScheduledValues(c.currentTime); g.gain.setValueAtTime(g.gain.value, c.currentTime); g.gain.linearRampToValueAtTime(0.0001, c.currentTime + 0.12);
    src.stop(c.currentTime + 0.15); this.slideNode = null;
  }

  startAmbience() {
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
    const g = c.createGain(); g.gain.value = 0.045;
    const lfo = c.createOscillator(); lfo.frequency.value = 0.13; const lg = c.createGain(); lg.gain.value = 160;
    lfo.connect(lg); lg.connect(f.frequency); s.connect(f); f.connect(g); g.connect(this.sfxBus); s.start(); lfo.start();
    const hum = c.createOscillator(); hum.type = 'sine'; hum.frequency.value = 55; const hg = c.createGain(); hg.gain.value = 0.02;
    hum.connect(hg); hg.connect(this.sfxBus); hum.start();
  }

  startMusic() {
    const chords = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
    let i = 0;
    const bar = () => {
      if (!this.ctx) return;
      const c = this.ctx, t0 = c.currentTime, ch = chords[i++ % 4];
      for (const n of ch) for (const det of [-7, 7]) {
        const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(n); o.detune.value = det;
        const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 650;
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(0.03, t0 + 2); g.gain.linearRampToValueAtTime(0.0001, t0 + 8.2);
        o.connect(f); f.connect(g); g.connect(this.musicBus); o.start(t0); o.stop(t0 + 8.3);
      }
      for (let k = 0; k < (LITE ? 0 : 16); k++) {
        const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = mtof(ch[k % 3] + (k % 4 === 3 ? 24 : 12));
        const g = c.createGain(), tt = t0 + k * 0.5;
        g.gain.setValueAtTime(0.0001, tt); g.gain.exponentialRampToValueAtTime(0.035, tt + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.4);
        o.connect(g); g.connect(this.musicBus); o.start(tt); o.stop(tt + 0.45);
      }
      const b = c.createOscillator(); b.type = 'sine'; b.frequency.value = mtof(ch[0] - 12);
      const bg = c.createGain(); bg.gain.setValueAtTime(0.0001, t0); bg.gain.linearRampToValueAtTime(0.12, t0 + 0.5); bg.gain.linearRampToValueAtTime(0.0001, t0 + 8);
      b.connect(bg); bg.connect(this.musicBus); b.start(t0); b.stop(t0 + 8.1);
    };
    bar(); setInterval(bar, 8000);
  }
}

const SFX = {
  smg(a, d) { a.burst(d, { dur: 0.09, f0: 2400, f1: 900, q: 0.7, gain: 0.55, rev: 0.12 }); a.tone(d, { dur: 0.08, f0: 170, f1: 60, gain: 0.5 }); },
  shotgun(a, d) { a.burst(d, { dur: 0.35, f0: 1800, f1: 200, type: 'lowpass', gain: 0.9, rev: 0.3 }); a.tone(d, { dur: 0.28, f0: 110, f1: 38, gain: 0.8 }); },
  sniper(a, d) { a.burst(d, { dur: 0.06, f0: 5000, f1: 3000, type: 'highpass', gain: 0.8 }); a.burst(d, { dur: 0.7, f0: 1200, f1: 120, type: 'lowpass', gain: 0.6, rev: 0.7 }); a.tone(d, { dur: 0.6, f0: 90, f1: 28, gain: 0.9 }); },
  rpg(a, d) { a.burst(d, { dur: 0.7, f0: 500, f1: 1800, q: 0.6, gain: 0.5, attack: 0.05, rev: 0.4 }); a.tone(d, { dur: 0.3, f0: 120, f1: 50, gain: 0.7 }); },
  explosion(a, d, v) { a.burst(d, { dur: 1.3, f0: 1600, f1: 70, type: 'lowpass', gain: 1.0, rev: 0.9 }); a.tone(d, { dur: 1.0, f0: 70, f1: 24, gain: 1.0 }); a.burst(d, { dur: 0.15, f0: 4000, f1: 1000, type: 'highpass', gain: 0.6 }); },
  mag_out(a, d) { a.burst(d, { dur: 0.05, f0: 1500, q: 3, gain: 0.35 }); a.tone(d, { dur: 0.05, f0: 300, f1: 200, type: 'square', gain: 0.05 }); },
  mag_in(a, d) { a.burst(d, { dur: 0.06, f0: 900, q: 2, gain: 0.45 }); a.tone(d, { t: 0.04, dur: 0.05, f0: 220, f1: 120, gain: 0.3 }); },
  bolt(a, d) { a.burst(d, { dur: 0.05, f0: 2500, q: 4, gain: 0.4 }); a.burst(d, { t: 0.18, dur: 0.06, f0: 1800, q: 4, gain: 0.5 }); a.tone(d, { t: 0.18, dur: 0.06, f0: 260, f1: 140, type: 'square', gain: 0.06 }); },
  shell(a, d) { a.burst(d, { dur: 0.05, f0: 2200, q: 3, gain: 0.4 }); a.tone(d, { dur: 0.06, f0: 400, f1: 250, type: 'square', gain: 0.05 }); },
  pump(a, d) { a.burst(d, { dur: 0.07, f0: 800, q: 2, gain: 0.6 }); a.burst(d, { t: 0.14, dur: 0.08, f0: 650, q: 2, gain: 0.7 }); a.tone(d, { t: 0.14, dur: 0.1, f0: 140, f1: 70, gain: 0.4 }); },
  rpg_load(a, d) { a.burst(d, { dur: 0.25, f0: 500, f1: 300, q: 1, gain: 0.5 }); a.tone(d, { t: 0.22, dur: 0.12, f0: 200, f1: 90, gain: 0.5 }); },
  switch(a, d) { a.burst(d, { dur: 0.1, f0: 1200, f1: 2500, q: 1, gain: 0.3 }); a.burst(d, { t: 0.08, dur: 0.04, f0: 2000, q: 4, gain: 0.3 }); },
  empty(a, d) { a.burst(d, { dur: 0.03, f0: 3000, q: 5, gain: 0.3 }); },
  jump(a, d) { a.burst(d, { dur: 0.16, f0: 500, f1: 250, type: 'lowpass', gain: 0.3 }); },
  land(a, d, v) { a.tone(d, { dur: 0.14, f0: 120, f1: 45, gain: clamp(0.15 * v, 0.1, 0.7) }); a.burst(d, { dur: 0.1, f0: 900, f1: 300, type: 'lowpass', gain: clamp(0.12 * v, 0.08, 0.5) }); },
  step(a, d) { a.burst(d, { dur: 0.07, f0: 1000, f1: 300, type: 'lowpass', gain: 0.22 }); },
  slide(a, d) { a.burst(d, { dur: 0.6, f0: 900, f1: 400, q: 0.8, gain: 0.25, attack: 0.05 }); },
  hit(a, d) { a.tone(d, { dur: 0.07, f0: 1400, f1: 1100, type: 'triangle', gain: 0.35 }); },
  crit(a, d) { a.tone(d, { dur: 0.09, f0: 2200, f1: 1800, type: 'triangle', gain: 0.4 }); a.tone(d, { t: 0.05, dur: 0.12, f0: 2900, f1: 2600, type: 'triangle', gain: 0.35 }); },
  kill(a, d) { [660, 880, 1320].forEach((f, i) => a.tone(d, { t: i * 0.07, dur: 0.18, f0: f, f1: f * 0.99, type: 'triangle', gain: 0.35, rev: 0.2 })); },
  hurt(a, d) { a.tone(d, { dur: 0.18, f0: 160, f1: 70, gain: 0.55 }); a.burst(d, { dur: 0.12, f0: 700, f1: 200, type: 'lowpass', gain: 0.4 }); },
  death(a, d) { a.tone(d, { dur: 0.9, f0: 260, f1: 40, type: 'sawtooth', gain: 0.25, rev: 0.4 }); },
  respawn(a, d) { [440, 660].forEach((f, i) => a.tone(d, { t: i * 0.08, dur: 0.2, f0: f, f1: f, type: 'sine', gain: 0.25 })); },
  throw(a, d) { a.burst(d, { dur: 0.25, f0: 500, f1: 1200, q: 0.8, gain: 0.3, attack: 0.04 }); },
  swing(a, d) { a.burst(d, { dur: 0.3, f0: 400, f1: 1600, q: 0.7, gain: 0.45, attack: 0.05 }); },
  launch(a, d) { a.tone(d, { dur: 0.35, f0: 180, f1: 620, type: 'triangle', gain: 0.5 }); a.tone(d, { t: 0.05, dur: 0.3, f0: 260, f1: 900, type: 'sine', gain: 0.25 }); a.burst(d, { dur: 0.2, f0: 800, f1: 300, type: 'lowpass', gain: 0.3 }); },
  click(a, d) { a.tone(d, { dur: 0.04, f0: 900, f1: 700, type: 'triangle', gain: 0.18 }); },
};

export const audio = new AudioEngine();
