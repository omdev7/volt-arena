// Pooled visual effects: tracers, sparks, smoke, decals, rockets, explosions, camera shake.
import * as THREE from 'three';
import { NORMALS } from '/shared/ray.js';

function softTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);

class SpritePool {
  constructor(scene, n, blending, tex) {
    this.items = []; this.i = 0;
    for (let k = 0; k < n; k++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending, opacity: 0 }));
      s.visible = false; scene.add(s);
      this.items.push({ s, vel: new THREE.Vector3(), life: 0, max: 1, s0: 1, s1: 1, op: 1 });
    }
  }
  emit(pos, vel, life, s0, s1, op, color) {
    const it = this.items[(this.i = (this.i + 1) % this.items.length)];
    it.s.position.copy(pos); it.vel.copy(vel); it.life = it.max = life; it.s0 = s0; it.s1 = s1; it.op = op;
    it.s.material.color.set(color); it.s.visible = true;
  }
  update(dt) {
    for (const it of this.items) {
      if (it.life <= 0) continue;
      it.life -= dt;
      if (it.life <= 0) { it.s.visible = false; continue; }
      const k = 1 - it.life / it.max;
      it.s.position.addScaledVector(it.vel, dt); it.vel.multiplyScalar(Math.exp(-dt * 1.6));
      const sc = it.s0 + (it.s1 - it.s0) * k; it.s.scale.set(sc, sc, 1);
      it.s.material.opacity = it.op * (1 - k) * (k < 0.1 ? k * 10 : 1);
    }
  }
}

export class Effects {
  constructor(scene) {
    this.scene = scene; this.qm = 1; this.shakeAmt = 0;
    const soft = softTexture();
    this.smoke = new SpritePool(scene, 70, THREE.NormalBlending, soft);
    this.fire = new SpritePool(scene, 40, THREE.AdditiveBlending, soft);

    // sparks
    this.N = 500;
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(this.N * 3).fill(-9999); this.col = new Float32Array(this.N * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.sparks = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.13, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.sparks.frustumCulled = false; scene.add(this.sparks);
    this.vel = new Float32Array(this.N * 3); this.life = new Float32Array(this.N); this.max = new Float32Array(this.N); this.base = new Float32Array(this.N * 3); this.si = 0;

    // tracers
    this.tracers = [];
    const tg = new THREE.BoxGeometry(0.03, 0.03, 1);
    for (let i = 0; i < 48; i++) {
      const m = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.visible = false; m.frustumCulled = false; scene.add(m); this.tracers.push({ m, life: 0, max: 0.1 });
    }
    this.ti = 0;

    // decals
    this.decals = []; this.di = 0;
    const dc = document.createElement('canvas'); dc.width = dc.height = 32; const dg = dc.getContext('2d');
    const gr = dg.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(0,0,0,.85)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); dg.fillStyle = gr; dg.fillRect(0, 0, 32, 32);
    const dtex = new THREE.CanvasTexture(dc), dgeo = new THREE.PlaneGeometry(0.22, 0.22);
    for (let i = 0; i < 48; i++) {
      const m = new THREE.Mesh(dgeo, new THREE.MeshBasicMaterial({ map: dtex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      m.visible = false; scene.add(m); this.decals.push(m);
    }

    // explosion bits
    this.light = new THREE.PointLight(0xffa040, 0, 30); scene.add(this.light); this.lightT = 0;
    this.rings = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.visible = false; scene.add(m); this.rings.push({ m, t: 1, r: 5 });
    }
    this.ri = 0;
    this.rockets = new Map();
    this.flashes = [];
    const flashMat = (c) => new THREE.SpriteMaterial({ map: soft, color: c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.flashMat = flashMat;
  }

  setQuality(q) { this.qm = q === 'low' ? 0.35 : q === 'medium' ? 0.7 : 1; }
  addShake(a) { this.shakeAmt = Math.min(1.5, this.shakeAmt + a); }

  emitSpark(p, dir, color, count, speed, spread, life) {
    const c = new THREE.Color(color), n = Math.max(1, Math.round(count * this.qm));
    for (let k = 0; k < n; k++) {
      const i = (this.si = (this.si + 1) % this.N), j = i * 3;
      this.pos[j] = p.x; this.pos[j + 1] = p.y; this.pos[j + 2] = p.z;
      const s = speed * (0.4 + Math.random() * 0.8);
      this.vel[j] = (dir.x + (Math.random() - 0.5) * spread) * s; this.vel[j + 1] = (dir.y + (Math.random() - 0.5) * spread) * s; this.vel[j + 2] = (dir.z + (Math.random() - 0.5) * spread) * s;
      this.base[j] = c.r; this.base[j + 1] = c.g; this.base[j + 2] = c.b;
      this.life[i] = this.max[i] = life * (0.6 + Math.random() * 0.6);
    }
  }

  tracer(from, to, color) {
    const a = V(from), b = V(to), len = a.distanceTo(b);
    if (len < 0.3) return;
    const t = this.tracers[(this.ti = (this.ti + 1) % this.tracers.length)];
    t.m.position.copy(a).lerp(b, 0.5); t.m.scale.set(1, 1, len); t.m.lookAt(b);
    t.m.material.color.set(color); t.m.material.opacity = 0.9; t.m.visible = true; t.life = t.max = 0.09;
  }

  impact(p, n, type) {
    const pos = V(p);
    if (type === 2) { this.emitSpark(pos, new THREE.Vector3(0, 0.3, 0), 0xff4040, 8, 3.5, 1.5, 0.5); return; }
    const nv = n >= 0 ? V(NORMALS[n]) : new THREE.Vector3(0, 1, 0);
    this.emitSpark(pos, nv, 0xffd27a, 7, 4.5, 1.2, 0.35);
    this.smoke.emit(pos, nv.clone().multiplyScalar(0.4), 0.6, 0.1, 0.45, 0.35, 0xdddddd);
    if (n >= 0) {
      const d = this.decals[(this.di = (this.di + 1) % this.decals.length)];
      d.position.copy(pos).addScaledVector(nv, 0.012); d.lookAt(pos.clone().add(nv)); d.visible = true;
    }
  }

  muzzleFlash(p, dir) {
    const s = new THREE.Sprite(this.flashMat(0xffc060)); s.position.copy(V(p)).addScaledVector(dir, 0.1);
    const sc = 0.5 + Math.random() * 0.3; s.scale.set(sc, sc, 1); this.scene.add(s); this.flashes.push({ s, life: 0.05 });
  }

  rocketSpawn(id, o, d, speed) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.5, 10), new THREE.MeshStandardMaterial({ color: 0xcfd6e0, metalness: 0.5, roughness: 0.4 })); body.rotation.x = Math.PI / 2; g.add(body);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.18, 10), new THREE.MeshStandardMaterial({ color: 0xff6a2b })); nose.rotation.x = -Math.PI / 2; nose.position.z = -0.33; g.add(nose);
    const flame = new THREE.Sprite(this.flashMat(0xffa040)); flame.scale.set(0.6, 0.6, 1); flame.position.z = 0.4; g.add(flame);
    g.position.copy(V(o)); const dir = V(d); g.lookAt(g.position.clone().add(dir)); this.scene.add(g);
    this.rockets.set(id, { g, dir, speed, trail: 0 });
  }
  grenadeSpawn(id, o) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), new THREE.MeshStandardMaterial({ color: 0x4f8a5a, roughness: 0.5, metalness: 0.2 }));
    m.position.copy(V(o)); this.scene.add(m);
    this.rockets.set(id, { g: m, grenade: true, tgt: V(o), dir: new THREE.Vector3(), speed: 0, trail: 0 });
  }
  grenadeSet(list) { for (const [id, x, y, z] of list) { const r = this.rockets.get(id); if (r && r.grenade) r.tgt.set(x, y, z); } }
  rocketUpdate(dt) {
    for (const r of this.rockets.values()) {
      if (r.grenade) { r.g.position.lerp(r.tgt, Math.min(1, dt * 18)); r.g.rotation.x += dt * 7; continue; }
      r.g.position.addScaledVector(r.dir, r.speed * dt);
      r.trail -= dt;
      if (r.trail <= 0) {
        r.trail = 0.025;
        const back = r.g.position.clone().addScaledVector(r.dir, -0.4);
        this.smoke.emit(back, new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.2, (Math.random() - 0.5) * 0.4), 1.1, 0.25, 1.1, 0.5, 0xbfbfbf);
        this.fire.emit(back, new THREE.Vector3(), 0.14, 0.45, 0.1, 0.9, 0xffa040);
      }
    }
  }
  clearRockets() { for (const r of this.rockets.values()) this.scene.remove(r.g); this.rockets.clear(); }
  rocketExplode(id, p, listener) {
    const r = this.rockets.get(id);
    if (r) { this.scene.remove(r.g); this.rockets.delete(id); }
    this.explosion(p, listener);
  }

  explosion(p, listener) {
    const pos = V(p), up = new THREE.Vector3(0, 1, 0), q = this.qm;
    this.emitSpark(pos, up, 0xffb347, 70, 12, 2.4, 0.9);
    this.emitSpark(pos, up, 0xffffff, 20, 16, 2.4, 0.5);
    for (let i = 0; i < 10 * q + 2; i++) this.fire.emit(pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 1.5, (Math.random() - 0.5) * 2)), new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 3, (Math.random() - 0.5) * 3), 0.45 + Math.random() * 0.3, 1.5, 5.5, 0.9, i % 2 ? 0xff7a1a : 0xffc060);
    for (let i = 0; i < 12 * q + 2; i++) this.smoke.emit(pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.5, Math.random() * 1.5, (Math.random() - 0.5) * 2.5)), new THREE.Vector3((Math.random() - 0.5) * 2.5, 1 + Math.random() * 2, (Math.random() - 0.5) * 2.5), 1.6 + Math.random(), 2, 6, 0.55, 0x555555);
    const ring = this.rings[(this.ri = (this.ri + 1) % this.rings.length)];
    ring.m.position.copy(pos); ring.t = 0; ring.m.visible = true;
    this.light.position.copy(pos).y += 1.5; this.lightT = 0.4; this.light.intensity = 14;
    if (listener) { const d = pos.distanceTo(listener); this.addShake(Math.max(0, 1.1 * (1 - d / 45))); }
  }

  deathBurst(p, color) {
    const pos = V(p); pos.y += 1;
    this.emitSpark(pos, new THREE.Vector3(0, 0.6, 0), color, 36, 6, 2.6, 0.8);
    this.emitSpark(pos, new THREE.Vector3(0, 0.6, 0), 0xffffff, 12, 7, 2.6, 0.6);
    this.fire.emit(pos, new THREE.Vector3(), 0.3, 0.5, 2.4, 0.6, color);
  }

  update(dt) {
    for (let i = 0; i < this.N; i++) {
      if (this.life[i] <= 0) continue;
      const j = i * 3;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.pos[j + 1] = -9999; this.col[j] = this.col[j + 1] = this.col[j + 2] = 0; continue; }
      this.vel[j + 1] -= 10 * dt;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      const f = this.life[i] / this.max[i];
      this.col[j] = this.base[j] * f; this.col[j + 1] = this.base[j + 1] * f; this.col[j + 2] = this.base[j + 2] * f;
    }
    this.sparks.geometry.attributes.position.needsUpdate = true; this.sparks.geometry.attributes.color.needsUpdate = true;
    this.smoke.update(dt); this.fire.update(dt);
    for (const t of this.tracers) if (t.life > 0) { t.life -= dt; t.m.material.opacity = Math.max(0, t.life / t.max) * 0.9; if (t.life <= 0) t.m.visible = false; }
    for (let i = this.flashes.length - 1; i >= 0; i--) { const f = this.flashes[i]; f.life -= dt; if (f.life <= 0) { this.scene.remove(f.s); f.s.material.dispose(); this.flashes.splice(i, 1); } }
    for (const r of this.rings) if (r.t < 1) { r.t += dt / 0.3; const k = Math.min(1, r.t); r.m.scale.setScalar(0.5 + k * 5); r.m.material.opacity = 0.5 * (1 - k); if (r.t >= 1) r.m.visible = false; }
    if (this.lightT > 0) { this.lightT -= dt; this.light.intensity = Math.max(0, (this.lightT / 0.4) * 14); }
    this.rocketUpdate(dt);
    this.shakeAmt *= Math.exp(-dt * 6);
  }
}
