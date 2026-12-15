// Local player: input, fixed-step movement (shared/movement.js), and the first-person camera.
import * as THREE from 'three';
import { MOVE, GAME, F } from '/shared/config.js';
import { ARENA } from '/shared/arena.js';
import { createMoveState, stepMove } from '/shared/movement.js';
import { settings } from './settings.js';
import { audio } from './audio.js';

const STEP = 1 / 60;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class LocalPlayer {
  constructor(camera, canvas) {
    this.camera = camera; this.canvas = canvas;
    this.s = createMoveState(0, 0, 0);
    this.prev = { x: 0, y: 0, z: 0 };
    this.yaw = 0; this.pitch = 0; this.viewYaw = 0; this.viewPitch = 0;
    this.alive = false; this.locked = false; this.keys = {}; this.fireHeld = false; this.adsHeld = false;
    this.ack = 0; this.acc = 0; this.h = {};
    this.touch = false; this.tmove = { x: 0, y: 0 }; this.tSprint = false; this.tJump = false; this.tSlide = false;
    this.recoilP = 0; this.recoilY = 0; this.recRate = 8; this.zoomDiv = 1;
    this.eyeH = GAME.eyeStand; this.stepOff = 0; this.landDip = 0; this.bob = 0; this.roll = 0; this.stepDist = 0; this.fovKick = 0; this.flinch = 0;
    this.bind();
  }

  bind() {
    const c = this.canvas;
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === c;
      if (!this.locked) { this.keys = {}; this.fireHeld = false; this.adsHeld = false; }
      this.h.onLock?.(this.locked);
    });
    document.addEventListener('pointerlockerror', () => this.h.onLockError?.());
    window.addEventListener('blur', () => { this.keys = {}; this.fireHeld = false; this.adsHeld = false; });
    document.addEventListener('keydown', (e) => {
      if (!this.locked) return;
      if (e.code === 'Tab') { e.preventDefault(); this.h.onScoreboard?.(true); return; }
      if (e.repeat) { if (e.code === 'Space' || e.code === 'ControlLeft') e.preventDefault(); return; }
      this.keys[e.code] = true;
      if (e.code === 'Space' || e.code === 'ControlLeft' || e.code === 'ControlRight') e.preventDefault();
      if (e.code.startsWith('Digit')) { const n = parseInt(e.code.slice(5), 10); if (n >= 1 && n <= 6) this.h.onSlot?.(n - 1); }
      if (e.code === 'KeyR') this.h.onReload?.();
      if (e.code === 'KeyQ') this.h.onLast?.();
    });
    document.addEventListener('keyup', (e) => { this.keys[e.code] = false; if (e.code === 'Tab') { e.preventDefault(); this.h.onScoreboard?.(false); } });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked || this.touch) return;
      this.look(e.movementX, e.movementY);
    });
    document.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) { this.fireHeld = true; this.h.onFireDown?.(); }
      if (e.button === 2) this.adsHeld = true;
    });
    document.addEventListener('mouseup', (e) => { if (e.button === 0) this.fireHeld = false; if (e.button === 2) this.adsHeld = false; });
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('wheel', (e) => { if (this.locked && Math.abs(e.deltaY) > 0) this.h.onWheel?.(e.deltaY > 0 ? 1 : -1); }, { passive: true });
  }

  look(dx, dy) {
    const sc = 0.0022 * settings.get('sens') / this.zoomDiv;
    this.yaw -= dx * sc;
    this.pitch = clamp(this.pitch - dy * sc * (settings.get('invertY') ? -1 : 1), -1.5, 1.5);
  }

  lock() {
    if (this.touch) { this.locked = true; this.h.onLock?.(true); return; }   // phones: no pointer lock needed
    try { const p = this.canvas.requestPointerLock(); if (p && p.catch) p.catch(() => this.h.onLockError?.()); } catch { this.h.onLockError?.(); } }
  unlock() {
    if (this.touch) { if (this.locked) { this.locked = false; this.keys = {}; this.fireHeld = false; this.adsHeld = false; this.h.onLock?.(false); } return; }
    if (document.pointerLockElement) document.exitPointerLock();
  }

  respawn(x, y, z, yaw, ack) {
    this.s = createMoveState(x, y, z); this.prev = { x, y, z };
    this.yaw = yaw; this.pitch = 0; this.ack = ack; this.alive = true;
    this.recoilP = this.recoilY = 0; this.stepOff = 0; this.eyeH = GAME.eyeStand; audio.slideStop();
  }
  // thrown into the air by an explosion / mallet swing. Normal air control and shooting still work; sliding needs the ground.
  launch(vx, vy, vz) {
    const s = this.s;
    s.vx += vx; s.vz += vz; s.vy = vy; s.onGround = false; s.coyote = 0; s.sliding = false; s.slideBuf = 0;
    audio.slideStop();
  }
  correct(x, y, z, ack) { const s = this.s; s.x = x; s.y = y; s.z = z; s.vx = s.vy = s.vz = 0; this.prev = { x, y, z }; this.ack = ack; }
  kill() { this.alive = false; audio.slideStop(); this.s.sliding = false; }

  addRecoil(pitchDeg, yawDeg, recovery) { this.recoilP += (pitchDeg * Math.PI) / 180; this.recoilY += (((Math.random() - 0.5) * 2 * yawDeg) * Math.PI) / 180; this.recRate = recovery; }

  flags() {
    const s = this.s;
    return (s.sliding ? F.SLIDE : 0) | (s.low ? F.LOW : 0) | (s.onGround ? 0 : F.AIR) | (s.sprinting ? F.SPRINT : 0) | (this.adsHeld ? F.ADS : 0);
  }

  update(dt, collisionBoxes = ARENA.boxes) {
    if (!this.alive) return;
    this.acc = Math.min(this.acc + dt, 0.1);
    const k = this.locked ? this.keys : {};
    const inp = {
      mx: Math.max(-1, Math.min(1, (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0) + (this.locked ? this.tmove.x : 0))),
      mz: Math.max(-1, Math.min(1, (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0) - (this.locked ? this.tmove.y : 0))),
      jump: !!k.Space || (this.locked && this.tJump), sprint: (!!(k.ShiftLeft || k.ShiftRight) || (this.locked && this.tSprint)) && !this.adsHeld,
      slide: !!(k.KeyC || k.ControlLeft || k.ControlRight) || (this.locked && this.tSlide), yaw: this.yaw,
    };
    while (this.acc >= STEP) {
      const s = this.s, py = s.y, wasGround = s.onGround;
      this.prev.x = s.x; this.prev.y = s.y; this.prev.z = s.z;
      stepMove(s, inp, STEP, collisionBoxes);
      this.acc -= STEP;
      const ev = s.ev;
      if (wasGround && s.onGround && Math.abs(s.y - py) > 0.04) { this.stepOff -= s.y - py; this.prev.y = s.y; }
      if (ev.jumped) audio.play('jump');
      if (ev.landed > 3) { audio.play('land', { v: ev.landed }); this.landDip = clamp(ev.landed * 0.012, 0, 0.16); }
      if (ev.slideStart) audio.slideStart();
      if (ev.slideEnd || (!s.sliding && audio.slideNode)) audio.slideStop();
      const sp = Math.hypot(s.vx, s.vz);
      if (s.onGround && !s.sliding && sp > 2) { this.stepDist += sp * STEP; if (this.stepDist > (s.sprinting ? 3.2 : 2.4)) { this.stepDist = 0; audio.play('step'); } }
    }
  }

  get speed() { return Math.hypot(this.s.vx, this.s.vz); }

  /** position the camera. adsT (0..1), zoom: weapon zoom factor, shake: 0..1.5 */
  applyCamera(dt, adsT, zoom, shake, deadView) {
    const s = this.s, a = this.alive ? this.acc / STEP : 1;
    const x = this.prev.x + (s.x - this.prev.x) * a, y = this.prev.y + (s.y - this.prev.y) * a, z = this.prev.z + (s.z - this.prev.z) * a;
    const target = s.low ? GAME.eyeLow : GAME.eyeStand;
    this.eyeH += (target - this.eyeH) * (1 - Math.exp(-dt * 16));
    this.stepOff *= Math.exp(-dt * 14); this.landDip *= Math.exp(-dt * 9);
    const sp = this.speed, moving = s.onGround && sp > 1 && this.alive;
    const bobOn = settings.get('headBob') ? 1 : 0;
    if (moving) this.bob += dt * sp * 1.25;
    const bobY = moving ? Math.sin(this.bob * 2) * 0.022 * Math.min(1, sp / 8) * bobOn * (1 - adsT) : 0;
    const bobX = moving ? Math.cos(this.bob) * 0.012 * Math.min(1, sp / 8) * bobOn * (1 - adsT) : 0;
    this.camera.position.set(x + bobX * Math.cos(this.yaw), y + this.eyeH + bobY + this.stepOff - this.landDip, z - bobX * Math.sin(this.yaw));

    // rotation smoothing (optional) - movement always uses the raw yaw
    const sm = settings.get('smoothing');
    if (sm > 0) { const r = 1 - Math.exp(-dt * (90 * (1 - sm) + 8)); this.viewYaw += (this.yaw - this.viewYaw) * r; this.viewPitch += (this.pitch - this.viewPitch) * r; }
    else { this.viewYaw = this.yaw; this.viewPitch = this.pitch; }
    const fx = settings.get('fovKick');
    const tgtRoll = fx && this.alive ? (s.sliding ? 0.06 : 0) : 0;
    this.roll += (tgtRoll - this.roll) * (1 - Math.exp(-dt * 10));
    this.recoilP *= Math.exp(-dt * this.recRate * 0.55); this.recoilY *= Math.exp(-dt * this.recRate * 0.55);
    this.flinch *= Math.exp(-dt * 10);
    const sh = shake * 0.02;
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(this.viewPitch + this.recoilP + this.flinch + (Math.random() - 0.5) * sh, this.viewYaw + this.recoilY + (Math.random() - 0.5) * sh, this.roll + (Math.random() - 0.5) * sh);

    const base = settings.get('fov');
    const kickT = fx && this.alive ? (s.sliding ? 7 : s.sprinting ? 4 : 0) : 0;
    this.fovKick += (kickT - this.fovKick) * (1 - Math.exp(-dt * 8));
    const f = base + this.fovKick;
    this.zoomDiv = 1 + (zoom - 1) * adsT;
    // keep apparent zoom consistent with the field of view
    const fov = (Math.atan(Math.tan((f * Math.PI) / 360) / this.zoomDiv) * 360) / Math.PI;
    if (Math.abs(this.camera.fov - fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    if (!deadView) audio.setListener(x, z, this.yaw);
  }
}
