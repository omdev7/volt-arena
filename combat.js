// Local weapon logic: firing, reloading, switching, aiming. The SERVER owns real ammo and damage;
// this predicts for instant feel and is corrected by 'ammo' messages.
import * as THREE from 'three';
import { WEAPONS, WEAPON_ORDER, weaponBySlot } from '/shared/config.js';
import { audio } from './audio.js';

export class Combat {
  constructor({ net, vm, player, camera, ui }) {
    this.net = net; this.vm = vm; this.player = player; this.camera = camera; this.ui = ui;
    this.slot = 0; this.last = 0; this.ammo = WEAPON_ORDER.map((id) => ({ mag: WEAPONS[id].mag, reserve: WEAPONS[id].reserve }));
    this.reloading = false; this.nextFireAt = 0; this.timers = []; this.dir = new THREE.Vector3(); this.pendingFire = false;
    this.canAct = false; this.practice = null;
  }

  get W() { return weaponBySlot(this.slot); }
  get a() { return this.ammo[this.slot]; }
  get adsT() { return this.vm.adsAmount; }

  reset(spawn) {
    this.clearTimers();
    this.ammo = spawn.ammo.map(([mag, reserve]) => ({ mag, reserve }));
    this.slot = spawn.w || 0; this.last = 0; this.reloading = false; this.nextFireAt = performance.now() + 200;
    this.vm.rocketLoaded = this.ammo[3].mag > 0; this.vm.nadeLoaded = this.ammo[4].mag > 0; this.vm.cancelReload(); this.vm.setWeapon(this.W.id, true);
    this.canAct = true; this.syncUi();
  }
  stop() { this.canAct = false; this.clearTimers(); this.vm.cancelReload(); this.reloading = false; }
  clearTimers() { for (const t of this.timers) clearTimeout(t); this.timers = []; }
  at(ms, fn) { this.timers.push(setTimeout(fn, ms)); }

  syncUi() { this.ui.setAmmo(this.W, this.a, this.reloading); this.ui.setSlots(this.slot); }

  onServerAmmo(m) {
    const a = this.ammo[m.i]; if (!a) return;
    a.mag = m.m; a.reserve = m.r;
    if (m.i === this.slot) {
      if (m.rl && !this.reloading) this.beginReloadFx();
      if (!m.rl && this.reloading) { this.reloading = false; this.clearTimers(); }
      if (this.W.id === 'rpg') this.vm.rocketLoaded = a.mag > 0;
      if (this.W.id === 'grenade') this.vm.nadeLoaded = a.mag > 0;
      this.syncUi();
    }
  }

  switchTo(slot) {
    if (!this.canAct || slot === this.slot || slot < 0 || slot >= WEAPON_ORDER.length) return;
    this.clearTimers(); this.reloading = false; this.vm.cancelReload();
    this.last = this.slot; this.slot = slot;
    const W = this.W;
    this.net.send('p:switch', { slot });
    this.vm.rocketLoaded = this.ammo[3].mag > 0; this.vm.nadeLoaded = this.ammo[4].mag > 0;
    this.vm.setWeapon(W.id, false, W.switchTime);
    this.nextFireAt = performance.now() + W.switchTime * 1000;
    audio.play('switch'); this.syncUi();
  }
  cycle(dir) { this.switchTo((this.slot + dir + WEAPON_ORDER.length) % WEAPON_ORDER.length); }

  beginReloadFx() {
    const W = this.W, a = this.a;
    this.reloading = true; this.clearTimers();
    if (W.reloadType === 'shell') {
      const shells = Math.min(W.mag - a.mag, a.reserve), dur = W.reloadStart + shells * W.reloadPerShell;
      this.vm.startReload(W.id, dur, shells, W.reloadPerShell, W.reloadStart);
      for (let i = 0; i < shells; i++) this.at((W.reloadStart + i * W.reloadPerShell + 0.2) * 1000, () => audio.play('shell'));
      this.at(dur * 1000 + 50, () => audio.play('pump'));
    } else {
      this.vm.startReload(W.id, W.reload);
      const d = W.reload * 1000;
      if (W.id === 'smg') { this.at(d * 0.22, () => audio.play('mag_out')); this.at(d * 0.62, () => audio.play('mag_in')); }
      else if (W.id === 'sniper') { this.at(d * 0.15, () => audio.play('bolt')); this.at(d * 0.4, () => audio.play('mag_out')); this.at(d * 0.6, () => audio.play('mag_in')); this.at(d * 0.78, () => audio.play('bolt')); }
      else this.at(d * 0.5, () => audio.play('rpg_load'));
    }
    this.syncUi();
  }

  reload() {
    if (!this.canAct || this.reloading) return;
    const W = this.W, a = this.a;
    if (W.type === 'grenade' || W.type === 'melee') return;
    if (a.mag >= W.mag || a.reserve <= 0) return;
    if (!this.practice) this.net.emit('p:reload');
    this.beginReloadFx();
    if (this.practice) this.at(W.reload * 1000, () => { const need = W.mag - this.a.mag, take = Math.min(need, this.a.reserve); this.a.mag += take; this.a.reserve -= take; this.reloading = false; this.syncUi(); });
  }

  fire() {
    const now = performance.now();
    if (!this.canAct || now < this.nextFireAt) return false;
    const W = this.W, a = this.a;
    if (W.type === 'melee') {                                   // swing: launches you into the air (server decides)
      this.nextFireAt = now + 60000 / W.rpm;
      this.camera.getWorldDirection(this.dir);
      if (!this.practice) this.net.send('p:fire', { d: [this.dir.x, this.dir.y, this.dir.z] });
      else this.practice.fire(W);
      this.vm.fire('melee'); audio.play('swing');
      return true;
    }
    if (W.type === 'grenade') {
      if (a.mag <= 0) { audio.play('empty'); this.nextFireAt = now + 300; this.ui.toast('No grenades left (3 per match)'); return false; }
      a.mag--; this.nextFireAt = now + 60000 / W.rpm;
      this.camera.getWorldDirection(this.dir);
      if (!this.practice) this.net.send('p:fire', { d: [this.dir.x, this.dir.y, this.dir.z] });
      else this.practice.fire(W);
      this.vm.fire('grenade'); audio.play('throw'); this.syncUi();
      this.at(750, () => { this.vm.nadeLoaded = this.a.mag > 0; });
      return true;
    }
    if (this.reloading && W.reloadType === 'mag') return false;
    if (a.mag <= 0) { audio.play('empty'); this.nextFireAt = now + 300; this.reload(); return false; }
    if (this.reloading) { this.reloading = false; this.clearTimers(); this.vm.cancelReload(); }
    a.mag--;
    this.nextFireAt = now + 60000 / W.rpm;
    this.camera.getWorldDirection(this.dir);
    if (!this.practice) this.net.send('p:fire', { d: [this.dir.x, this.dir.y, this.dir.z] });
    else this.practice.fire(W);
    this.vm.fire(W.id);
    audio.play(W.id);
    const ads = this.adsT > 0.5 ? 0.65 : 1;
    this.player.addRecoil(W.recoil.pitch * ads, W.recoil.yaw * ads, W.recoil.recovery);
    if (W.id === 'sniper') this.at(250, () => audio.play('bolt'));
    if (W.id === 'shotgun' && a.mag > 0) this.at(250, () => audio.play('pump'));
    this.syncUi();
    if (a.mag === 0 && a.reserve > 0) this.at(450, () => this.reload());
    return true;
  }

  update() {
    const p = this.player, W = this.W;
    if (!this.canAct || !p.alive || !p.locked) { this.pendingFire = false; return; }
    if (W.auto ? p.fireHeld : this.pendingFire) this.fire();
    this.pendingFire = false;
    const scoped = !!W.scoped && this.adsT > 0.85;
    this.vm.hidden = scoped;
    this.ui.setScope(scoped);
  }
}
