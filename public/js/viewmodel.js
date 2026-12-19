// First-person weapon rendering + procedural animation (idle, bob, sprint, slide, recoil,
// reload, switch, bolt, pump). Rendered in its own pass so it never clips into walls.
import * as THREE from 'three';
import { WEAPONS, WEAPON_ORDER } from '/shared/config.js';
import { buildWeapon, addHands, makeFlashTexture } from './weaponModels.js';
import { settings } from './settings.js';

const ease = (t) => t * t * (3 - 2 * t);
const bump = (p, a, b) => (p <= a || p >= b ? 0 : Math.sin(((p - a) / (b - a)) * Math.PI));

export class ViewModel {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.01, 10);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x667799, 1.7));
    const dl = new THREE.DirectionalLight(0xfff0dd, 2.4); dl.position.set(1, 2, 1.5); this.scene.add(dl);
    this.light = new THREE.PointLight(0xffb060, 0, 2.5); this.scene.add(this.light);
    const flashTex = makeFlashTexture();
    this.models = {};
    for (const id of WEAPON_ORDER) {
      const m = buildWeapon(id, WEAPONS[id].color); addHands(m);
      m.holder = new THREE.Group(); m.holder.add(m.root); m.holder.visible = false; this.scene.add(m.holder);
      m.flash = new THREE.Group();
      for (let k = 0; k < 2; k++) {
        const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), new THREE.MeshBasicMaterial({ map: flashTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
        pl.rotation.y = k * Math.PI / 2; m.flash.add(pl);
      }
      m.flash.visible = false; m.muzzle.add(m.flash);
      this.models[id] = m;
    }
    this.id = null; this.sw = null; this.reload = null;
    this.adsT = 0; this.sprintT = 0; this.slideT = 0; this.kick = 0; this.phase = 0; this.t = 0;
    this.flashT = 0; this.boltT = 99; this.pumpT = 99; this.swingT = 99; this.throwT = 99; this.nadeLoaded = true; this.rocketLoaded = true; this.hidden = false; this.scoped = false; this.scopeT = 0;
  }

  resize(aspect) { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }
  get adsAmount() { return this.adsT; }

  setWeapon(id, instant, switchTime = 0.3) {
    if (id === this.id && !this.sw) return;
    this.reload = null;
    if (instant || !this.id) { this.swap(id); this.sw = null; return; }
    this.sw = { t: 0, dur: Math.max(0.25, switchTime), to: id, done: false };
  }
  swap(id) {
    for (const k in this.models) this.models[k].holder.visible = k === id;
    this.id = id;
  }

  fire(id) {
    const m = this.models[id]; if (!m) return;
    if (id === 'melee') return;   // no on-screen swing: the launch is the feedback
    if (id === 'grenade') { this.throwT = 0; this.nadeLoaded = false; return; }
    this.kick = Math.min(1.6, this.kick + 1);
    this.flashT = 0.055; m.flash.visible = true; m.flash.rotation.z = Math.random() * 6.28; m.flash.scale.setScalar(0.8 + Math.random() * 0.8);
    this.light.intensity = 3;
    if (id === 'sniper') this.boltT = 0;
    if (id === 'shotgun') this.pumpT = 0;
    if (id === 'rpg') this.rocketLoaded = false;
  }
  startReload(id, dur, shells = 0, per = 0.45, start = 0.35) { this.reload = { id, t: 0, dur, shells, per, start }; }
  cancelReload() { this.reload = null; }

  update(dt, st) {
    this.t += dt;
    if (this.sw) {
      this.sw.t += dt;
      const p = this.sw.t / this.sw.dur;
      if (p >= 0.5 && !this.sw.done) { this.swap(this.sw.to); this.sw.done = true; }
      if (p >= 1) this.sw = null;
    }
    const m = this.models[this.id]; if (!m) return;
    const k = (r) => 1 - Math.exp(-dt * r);
    this.adsT += ((st.ads ? 1 : 0) - this.adsT) * k(14);
    this.sprintT += ((st.sprinting ? 1 : 0) - this.sprintT) * k(10);
    this.slideT += ((st.sliding ? 1 : 0) - this.slideT) * k(12);
    this.kick *= Math.exp(-dt * 13);
    if (st.onGround) this.phase += dt * st.speed * 1.25;
    const moveF = st.onGround ? Math.min(1, st.speed / 8) : 0;
    const bobOn = settings.get('headBob') ? 1 : 0.3;
    const calm = 1 - this.adsT * 0.85;
    const bobX = Math.sin(this.phase) * 0.009 * moveF * calm * bobOn;
    const bobY = Math.abs(Math.cos(this.phase)) * 0.009 * moveF * calm * bobOn;
    const breath = Math.sin(this.t * 1.7) * 0.0016;

    const hip = m.view.hip, ads = m.view.ads, a = this.adsT;
    let px = hip[0] + (ads[0] - hip[0]) * a + bobX, py = hip[1] + (ads[1] - hip[1]) * a + bobY + breath, pz = hip[2] + (ads[2] - hip[2]) * a;
    let rx = 0, ry = 0, rz = 0;
    pz += this.kick * 0.06 * (1 - a * 0.5); rx += this.kick * 0.13 * (1 - a * 0.5); ry += (Math.sin(this.t * 40) * 0.003) * this.kick;
    const sp = this.sprintT; px -= 0.07 * sp; py -= 0.045 * sp; ry += 0.65 * sp; rx -= 0.22 * sp; rz += 0.12 * sp;
    const sl = this.slideT; px -= 0.05 * sl; py -= 0.05 * sl; rz += 0.38 * sl; rx -= 0.06 * sl;
    if (!st.onGround) py += 0.012;

    let lhx = 0, lhy = 0, lhz = 0;
    if (m.parts.pump) m.parts.pump.position.z = -0.42;
    if (m.parts.bolt) m.parts.bolt.position.z = 0.02;
    if (m.parts.mag) m.parts.mag.position.y = m.parts.mag.userData.y ??= m.parts.mag.position.y;

    this.boltT += dt; this.pumpT += dt; this.swingT += dt; this.throwT += dt;
    if (this.id === 'grenade' && this.throwT < 0.5) { const sn = Math.sin((this.throwT / 0.5) * Math.PI); pz += -0.22 * sn; py += 0.08 * sn; rx += 0.5 * sn; }
    if (m.parts.nade) m.parts.nade.visible = this.nadeLoaded;
    if (m.parts.bolt) m.parts.bolt.position.z += 0.07 * bump(this.boltT, 0.25, 0.85);
    if (m.parts.pump) m.parts.pump.position.z += 0.13 * bump(this.pumpT, 0.2, 0.6);
    if (m.parts.pump) lhz += 0.13 * bump(this.pumpT, 0.2, 0.6);

    let rocketShow = this.rocketLoaded;
    const r = this.reload;
    if (r) {
      r.t += dt;
      const p = Math.min(1, r.t / r.dur), dip = Math.sin(p * Math.PI);
      rx += 0.3 * dip; rz += 0.28 * dip; py -= 0.045 * dip; px -= 0.02 * dip;
      if (r.id === 'smg') { lhy -= 0.17 * bump(p, 0.12, 0.5) + 0.0; if (m.parts.mag) m.parts.mag.position.y -= 0.16 * bump(p, 0.2, 0.55); lhz += 0.08 * bump(p, 0.45, 0.8); }
      if (r.id === 'sniper') { m.parts.bolt.position.z += 0.07 * bump(p, 0.1, 0.3) + 0.07 * bump(p, 0.7, 0.9); lhy -= 0.1 * bump(p, 0.3, 0.7); if (m.parts.mag) m.parts.mag.position.y -= 0.1 * bump(p, 0.35, 0.55); }
      if (r.id === 'shotgun') { rx += 0.25 * dip; const ph = (r.t - r.start) / r.per; if (ph > 0) { lhy -= 0.09 * Math.sin((ph % 1) * Math.PI); lhz += 0.2 * Math.sin((ph % 1) * Math.PI); } }
      if (r.id === 'rpg') { rx += 0.25 * dip; py -= 0.06 * dip; lhy -= 0.12 * bump(p, 0.1, 0.6); rocketShow = p > 0.6; }
      if (p >= 1) this.reload = null;
    }
    if (m.parts.rocket) m.parts.rocket.visible = rocketShow;

    if (this.sw) {
      const p = this.sw.t / this.sw.dur, low = p < 0.5 ? ease(p * 2) : 1 - ease((p - 0.5) * 2);
      py -= 0.32 * low; rx -= 0.9 * low; px += 0.06 * low;
    }
    this.scopeT += ((this.scoped ? 1 : 0) - this.scopeT) * k(12);
    py -= 0.115 * this.scopeT;                                   // scoped: only the lower part of the rifle shows at the bottom
    m.holder.position.set(px, py, pz);
    m.holder.rotation.set(rx, ry, rz);
    if (m.lhand) m.lhand.position.set(m.lhand.userData.base.x + lhx, m.lhand.userData.base.y + lhy, m.lhand.userData.base.z + lhz);

    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) { m.flash.visible = false; } }
    this.light.intensity *= Math.exp(-dt * 40);
    m.muzzle.getWorldPosition(this.light.position);
    m.holder.visible = !this.hidden && !(this.sw && !this.sw.done && false);
  }

  render(renderer) {
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }
}
