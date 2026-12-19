// Other players: blocky humanoid models, snapshot interpolation, animation and positional sounds.
import * as THREE from 'three';
import { GAME, F, WEAPON_ORDER, WEAPONS, TEAM_COLORS } from '/shared/config.js';
import { buildWeapon } from './weaponModels.js';
import { audio } from './audio.js';
import { rayAABB, raycastWorld } from '/shared/ray.js';

const skin = new THREE.MeshStandardMaterial({ color: 0xf0c8a0, roughness: 0.8 });
const pants = new THREE.MeshStandardMaterial({ color: 0x2b3144, roughness: 0.8 });
const dark = new THREE.MeshStandardMaterial({ color: 0x10131a, roughness: 0.4, metalness: 0.3 });
const boxGeo = (w, h, d, y) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(0, y, 0); return g; };
const G = { leg: boxGeo(0.2, 0.85, 0.22, -0.425), torso: boxGeo(0.52, 0.66, 0.3, 0.33), head: boxGeo(0.3, 0.3, 0.3, 0.15), arm: boxGeo(0.14, 0.55, 0.14, -0.27), visor: boxGeo(0.26, 0.09, 0.04, 0) };
const lerpAngle = (a, b, t) => { let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI; if (d < -Math.PI) d += Math.PI * 2; return a + d * t; };

function tagSprite(name, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d'); g.font = '600 34px "Chakra Petch", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.75)'; g.strokeText(name, 128, 34); g.fillStyle = color; g.fillText(name, 128, 34);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true }));
  s.scale.set(1.5, 0.375, 1); s.position.y = 2.2; return s;
}

export class RemotePlayers {
  constructor(scene, fx) { this.scene = scene; this.fx = fx; this.map = new Map(); this.info = new Map(); this.myId = null; this.teams = false; }

  colorFor(id, team) { return this.teams && team >= 0 ? TEAM_COLORS[team] : `hsl(${Math.round(((id * 0.381966) % 1) * 360)} 75% 58%)`; }

  create(id) {
    const info = this.info.get(id) || { n: 'Player', t: -1 };
    const col = new THREE.Color(this.colorFor(id, info.t));
    const body = new THREE.MeshStandardMaterial({ color: col, roughness: 0.6 });
    const root = new THREE.Group();
    const legL = new THREE.Mesh(G.leg, pants), legR = new THREE.Mesh(G.leg, pants);
    legL.position.set(-0.13, 0.85, 0); legR.position.set(0.13, 0.85, 0); root.add(legL, legR);
    const torsoG = new THREE.Group(); torsoG.position.y = 0.85; root.add(torsoG);
    torsoG.add(new THREE.Mesh(G.torso, body));
    const head = new THREE.Mesh(G.head, skin); head.position.y = 0.66; torsoG.add(head);
    const visor = new THREE.Mesh(G.visor, dark); visor.position.set(0, 0.17, -0.15); head.add(visor);
    const aim = new THREE.Group(); aim.position.y = 0.6; torsoG.add(aim);
    for (const sx of [-1, 1]) { const arm = new THREE.Mesh(G.arm, body); arm.position.x = sx * 0.34; arm.rotation.x = 1.35; aim.add(arm); }
    const weapons = {};
    for (const wid of WEAPON_ORDER) {
      const w = buildWeapon(wid, WEAPONS[wid].color); w.root.position.set(0.12, -0.12, -0.3); w.root.visible = false; aim.add(w.root); weapons[wid] = w;
    }
    root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const tag = tagSprite(info.n, this.colorFor(id, info.t)); root.add(tag);
    this.scene.add(root);
    const e = { id, root, legL, legR, torsoG, head, aim, weapons, tag, body, buf: [], phase: 0, step: 0, w: -1, alive: false, deadT: 99, flags: 0, name: info.n, team: info.t, speed: 0, last: null };
    this.map.set(id, e); return e;
  }

  setInfo(list, myId, teams) {
    this.myId = myId; this.teams = teams;
    const seen = new Set();
    for (const p of list) {
      this.info.set(p.id, p);
      if (p.id === myId) continue;
      const e = this.map.get(p.id);
      if (!p.c) { if (e) this.remove(p.id); continue; }
      seen.add(p.id);
      if (e && (e.name !== p.n || e.team !== p.t)) { this.remove(p.id); }
    }
    for (const id of [...this.map.keys()]) if (!seen.has(id)) this.remove(id);
  }
  remove(id) {
    const e = this.map.get(id); if (!e) return;
    this.scene.remove(e.root);
    e.root.traverse((o) => { if (o.material && o.material.map) o.material.map.dispose?.(); });
    e.tag.material.dispose(); e.body.dispose();
    this.map.delete(id);
  }
  clear() { for (const id of [...this.map.keys()]) this.remove(id); this.info.clear(); }

  snapshot(msg) {
    const now = performance.now();
    for (const a of msg.p) {
      const id = a[0];
      if (id === this.myId) continue;
      const info = this.info.get(id);
      if (!info || !info.c) continue;
      const e = this.map.get(id) || this.create(id);
      e.buf.push({ t: now, x: a[1], y: a[2], z: a[3], yaw: a[4], pitch: a[5], f: a[6], hp: a[7], w: a[8] });
      while (e.buf.length > 2 && now - e.buf[0].t > 1000) e.buf.shift();
    }
  }

  update(now, dt) {
    const rt = now - GAME.interpDelayMs;
    for (const e of this.map.values()) {
      const b = e.buf; if (!b.length) continue;
      let i = b.length - 1;
      while (i > 0 && b[i - 1].t > rt) i--;
      const a = b[Math.max(0, i - 1)], c = b[i];
      const k = c.t > a.t ? Math.min(1, Math.max(0, (rt - a.t) / (c.t - a.t))) : 1;
      const x = a.x + (c.x - a.x) * k, y = a.y + (c.y - a.y) * k, z = a.z + (c.z - a.z) * k;
      const yaw = lerpAngle(a.yaw, c.yaw, k), pitch = a.pitch + (c.pitch - a.pitch) * k;
      const fl = c.f;
      const alive = !!(fl & F.ALIVE);
      if (e.last) { const sp = Math.hypot(x - e.last.x, z - e.last.z) / Math.max(dt, 0.001); e.speed += (sp - e.speed) * Math.min(1, dt * 10); }
      const air = !!(fl & F.AIR), slide = !!(fl & F.SLIDE);
      const wasAir = !!(e.flags & F.AIR), wasSlide = !!(e.flags & F.SLIDE);
      const pos = { x, z };
      if (e.alive && alive) {
        if (!wasAir && air && e.last && y > e.last.y) audio.play('jump', { pos, vol: 0.7 });
        if (wasAir && !air) audio.play('land', { pos, vol: 0.8, v: 5 });
        if (!wasSlide && slide) audio.play('slide', { pos, vol: 0.8 });
        if (!air && !slide && e.speed > 2.5) { e.step += e.speed * dt; if (e.step > 2.6) { e.step = 0; audio.play('step', { pos, vol: 0.9 }); } }
      }
      if (e.alive && !alive) { e.deadT = 0; audio.play('death', { pos, vol: 0.6 }); this.fx.deathBurst([x, y, z], new THREE.Color(this.colorFor(e.id, e.team)).getHex()); }
      if (!e.alive && alive) { e.deadT = 99; e.root.rotation.x = 0; }
      e.alive = alive; e.flags = fl; e.last = { x, y, z };

      e.root.position.set(x, y, z); e.root.rotation.y = yaw;
      e.deadT += dt;
      e.root.visible = alive || e.deadT < 2;
      if (!alive) { e.root.rotation.x = Math.min(1.5, e.deadT / 0.35 * 1.5); e.tag.visible = false; continue; }
      e.root.rotation.x = 0; e.tag.visible = true;

      e.phase += e.speed * dt * 1.5;
      const swing = Math.min(1, e.speed / 6) * 0.8;
      if (slide) { e.torsoG.position.y = 0.5; e.torsoG.rotation.x = 1.0; e.legL.rotation.x = e.legR.rotation.x = 1.25; e.legL.position.y = e.legR.position.y = 0.5; }
      else {
        e.torsoG.position.y = 0.85; e.torsoG.rotation.x = 0; e.legL.position.y = e.legR.position.y = 0.85;
        if (air) { e.legL.rotation.x = 0.5; e.legR.rotation.x = -0.4; } else { e.legL.rotation.x = Math.sin(e.phase) * swing; e.legR.rotation.x = -Math.sin(e.phase) * swing; }
      }
      e.head.rotation.x = pitch; e.aim.rotation.x = pitch;
      if (c.w !== e.w) { e.w = c.w; for (const [id, w] of Object.entries(e.weapons)) w.root.visible = id === WEAPON_ORDER[c.w]; }
    }
  }

  muzzleWorld(id) {
    const e = this.map.get(id); if (!e) return null;
    const w = e.weapons[WEAPON_ORDER[e.w >= 0 ? e.w : 0]];
    return w.muzzle.getWorldPosition(new THREE.Vector3());
  }
  /** true when the centre of the screen is over a living enemy (and no wall is in between) */
  aimingAtEnemy(o, d, maxT, boxes, myTeam) {
    let best = maxT;
    const wh = raycastWorld(boxes, o.x, o.y, o.z, d.x, d.y, d.z, maxT);
    if (wh) best = wh.t;
    for (const e of this.map.values()) {
      if (!e.alive || !e.last || !e.root.visible) continue;
      if (this.teams && myTeam >= 0 && e.team === myTeam) continue;
      const h = (e.flags & 3) ? 0.95 : 1.8, p = e.root.position;
      const hit = rayAABB(o.x, o.y, o.z, d.x, d.y, d.z, p.x - 0.4, p.y, p.z - 0.4, p.x + 0.4, p.y + h, p.z + 0.4, best);
      if (hit && hit.t < best) return true;
    }
    return false;
  }
  positionOf(id) { const e = this.map.get(id); return e && e.last ? e.last : null; }
}
