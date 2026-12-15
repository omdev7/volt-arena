// Offline practice arena: local movement, bounce pads, moving training bots and aim targets.
import * as THREE from 'three';
import { createMoveState } from '/shared/movement.js';
import { GAME, WEAPONS, WEAPON_ORDER } from '/shared/config.js';

const mat = (color, emissive = 0x000000) => new THREE.MeshStandardMaterial({ color, roughness: 0.68, metalness: 0.18, emissive, emissiveIntensity: emissive ? 0.65 : 0 });

export class PracticeArena {
  constructor({ scene, camera, player, ui }) {
    this.scene = scene; this.camera = camera; this.player = player; this.ui = ui;
    this.group = new THREE.Group(); scene.add(this.group);
    this.boxes = [];
    this.bots = [];
    this.pads = [];
    this.score = 0; this.shots = 0; this.hits = 0; this.active = true;
    this.ray = new THREE.Raycaster(); this.center = new THREE.Vector2(0, 0);
    this.build();
  }

  addBox(x, y, z, w, h, d, color, solid = true, emissive = 0x000000) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, emissive));
    mesh.position.set(x, y + h / 2, z); mesh.castShadow = false; mesh.receiveShadow = true; this.group.add(mesh);
    if (solid) this.boxes.push({ x0: x - w / 2, y0: y, z0: z - d / 2, x1: x + w / 2, y1: y + h, z1: z + d / 2, type: 'practice' });
    return mesh;
  }

  build() {
    this.addBox(0, -2, 0, 100, 2, 100, 0x34445e);
    this.addBox(0, 0, -49.5, 100, 18, 1, 0x52647f); this.addBox(0, 0, 49.5, 100, 18, 1, 0x52647f);
    this.addBox(-49.5, 0, 0, 1, 18, 100, 0x52647f); this.addBox(49.5, 0, 0, 1, 18, 100, 0x52647f);
    // Tall building-like blocks with simple step routes to their roofs.
    const towers = [
      [-20, -17, 13, 10, 10], [19, -19, 18, 11, 12], [-19, 19, 22, 12, 12], [20, 19, 15, 10, 10],
      [0, -27, 25, 12, 10], [0, 25, 17, 12, 10], [-31, 0, 16, 9, 12], [31, 0, 20, 9, 12],
    ];
    for (const [x, z, h, w, d] of towers) {
      this.addBox(x, 0, z, w, h, d, 0x647a9d);
      const steps = Math.ceil(h / 0.32);
      for (let i = 0; i < steps; i++) this.addBox(x - w / 2 - 1.2, i * (h / steps), z + d / 2 + (steps - i) * 0.22, 2.4, h / steps, 1.5, 0x899bb5);
      this.addBox(x, h, z, w + 0.5, 0.35, d + 0.5, 0x38bde5, false, 0x087a9b);
    }
    // Low cover and jump platforms.
    for (const [x, z, w, d] of [[-8,-8,5,3],[8,-8,5,3],[-8,8,5,3],[8,8,5,3],[0,0,8,5]]) this.addBox(x, 0, z, w, 2.4, d, 0x8b9ab2);
    // Bounce pads are collision platforms; contact launches the player upward.
    for (const [x, z] of [[-4,-22],[4,22],[-27,4],[27,-4],[0,12],[0,-12]]) {
      const pad = this.addBox(x, 0, z, 3.4, 0.35, 3.4, 0x32e6d0, true, 0x00bda9);
      this.pads.push({ x, z, top: 0.35, mesh: pad, cooldown: 0 });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.09, 8, 24), mat(0x9afff1, 0x00bda9));
      ring.rotation.x = -Math.PI / 2; ring.position.set(x, 0.42, z); this.group.add(ring);
    }
    this.addBot(-12, -2, 0); this.addBot(12, -2, 0); this.addBot(0, -14, 1.2); this.addBot(0, 15, 0.7);
    this.addTargets();
  }

  addBot(x, z, speed) {
    const root = new THREE.Group(); root.position.set(x, 0, z); this.group.add(root);
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.85, 4, 8), mat(0xff8a42, 0x7d2500)); body.position.y = 1.05; root.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), mat(0xffd1a1)); head.position.y = 1.82; root.add(head);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.09, 0.12), mat(0x50eaff, 0x007f9b)); visor.position.set(0, 1.85, -0.23); root.add(visor);
    const bot = { root, parts: [body, head, visor], baseX: x, baseZ: z, phase: Math.random() * 6, speed, hp: 100, respawn: 0, alive: true };
    for (const p of bot.parts) p.userData.bot = bot;
    this.bots.push(bot);
  }

  addTargets() {
    this.targets = [];
    for (let i = 0; i < 6; i++) {
      const root = new THREE.Group(); root.position.set(-25 + i * 10, 3 + (i % 2) * 3, -38); this.group.add(root);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 0.22, 20), mat(0xffd23f, 0x8a5b00)); disc.rotation.x = Math.PI / 2; root.add(disc);
      const center = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), mat(0xff5b65, 0x8b111b)); center.position.z = -0.15; root.add(center);
      root.traverse((o) => { if (o.isMesh) o.userData.target = root; });
      this.targets.push({ root, baseX: root.position.x, phase: i * 0.9 });
    }
  }

  respawnBot(bot) {
    bot.hp = 100; bot.alive = true; bot.respawn = 0; bot.root.visible = true;
    bot.root.position.set(bot.baseX, 0, bot.baseZ);
  }

  fire(weapon) {
    if (!this.active) return;
    this.shots++;
    if (weapon.type === 'melee') {
      this.player.launch(-Math.sin(this.player.yaw) * 2, 13, -Math.cos(this.player.yaw) * 2);
    }
    this.camera.updateMatrixWorld(true);
    this.ray.setFromCamera(this.center, this.camera);
    const objects = [];
    for (const bot of this.bots) if (bot.alive) objects.push(...bot.parts);
    for (const t of this.targets) objects.push(t.root);
    const maxDistance = weapon.type === 'melee' ? 3.2 : (weapon.maxRange || 120);
    const hit = this.ray.intersectObjects(objects, true).find((h) => h.distance < maxDistance);
    if (!hit) return;
    const bot = hit.object.userData.bot;
    if (bot) {
      bot.hp -= weapon.damage || 30; this.hits++; this.score += hit.object === bot.parts[1] ? 150 : 100;
      this.ui.hitMarker(hit.object === bot.parts[1] ? 'crit' : 'normal');
      this.ui.damageNumber([hit.point.x, hit.point.y, hit.point.z], Math.min(weapon.damage || 30, 100), hit.object === bot.parts[1] ? 'crit' : '');
      if (bot.hp <= 0) { bot.alive = false; bot.root.visible = false; bot.respawn = 2.5; this.score += 250; this.ui.banner('BOT ELIMINATED', '#ffd23f'); }
    } else if (hit.object.userData.target) {
      this.hits++; this.score += 50; this.ui.hitMarker('crit'); this.ui.banner('TARGET HIT', '#38d6ff');
    }
    this.ui.toast(`Score ${this.score} · Accuracy ${this.shots ? Math.round(this.hits / this.shots * 100) : 0}%`, 1100);
  }

  update(dt) {
    if (!this.active) return;
    for (const bot of this.bots) {
      if (!bot.alive) { bot.respawn -= dt; if (bot.respawn <= 0) this.respawnBot(bot); continue; }
      bot.phase += dt * (0.65 + bot.speed);
      bot.root.position.x = bot.baseX + Math.sin(bot.phase) * (bot.speed ? 4.5 : 0.5);
      bot.root.position.z = bot.baseZ + Math.cos(bot.phase * 0.7) * (bot.speed ? 3 : 0.5);
      bot.root.rotation.y = Math.atan2(this.player.s.x - bot.root.position.x, this.player.s.z - bot.root.position.z);
    }
    for (const t of this.targets) t.root.position.x = t.baseX + Math.sin(performance.now() * 0.0015 + t.phase) * 3.5;
    for (const pad of this.pads) {
      pad.cooldown = Math.max(0, pad.cooldown - dt);
      const s = this.player.s;
      if (pad.cooldown === 0 && s.onGround && Math.abs(s.y - pad.top) < 0.18 && Math.abs(s.x - pad.x) < 1.7 && Math.abs(s.z - pad.z) < 1.7) {
        this.player.launch(-Math.sin(this.player.yaw) * 2, 22, -Math.cos(this.player.yaw) * 2);
        pad.cooldown = 0.8; this.ui.toast('BOUNCE!', 700);
      }
    }
  }

  dispose() { this.active = false; this.scene.remove(this.group); this.group.traverse((o) => { o.geometry?.dispose(); if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose()); else o.material?.dispose(); }); }
}
