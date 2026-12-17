// Authoritative simulation for ONE room. The server owns health, ammo, hit detection,
// damage, kills, respawns and scores. Clients only send inputs ("I am here", "I pressed
// fire in this direction"); they can never send damage or health.

import { randomBytes } from 'node:crypto';
import { GAME, MODES, MOVE, WEAPONS, WEAPON_ORDER, BOT_SKILLS, weaponBySlot, falloffMult, F } from '../shared/config.js';
import { MAPS } from '../shared/maps.js';
import { populateBots, thinkBot, newAi } from './bots.js';
import { collides, createMoveState } from '../shared/movement.js';
import { rayAABB, raycastWorld, NORMALS } from '../shared/ray.js';
import { isNum, clamp, vec3 } from './validate.js';

const R = MOVE.radius;
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

export class RoomError extends Error {
  constructor(code) { super(code); this.code = code; }
}

export class GameRoom {
  /**
   * transport: { toRoom(code, event, data), toSocket(socketId, event, data) }
   * opts: { now, rng, maxPlayers, modeId, reconnectGraceMs }
   */
  constructor(code, transport, opts = {}) {
    this.code = code;
    this.transport = transport;
    this.now = opts.now || Date.now;
    this.rng = opts.rng || Math.random;
    this.maxPlayersCfg = opts.maxPlayers || 8;
    this.graceMs = opts.reconnectGraceMs ?? 30000;
    this.modeId = MODES[opts.modeId] ? opts.modeId : 'ffa';
    this.mode = MODES[this.modeId];
    this.mapId = this.mode.map || 'arena';
    this.map = MAPS[this.mapId];
    this.skillCfg = BOT_SKILLS[opts.skill] || BOT_SKILLS.easy;
    this.players = new Map();
    this.nextPlayerId = 1;
    this.hostId = null;
    this.projectiles = [];
    this.nextProjId = 1;
    this.teamScores = [0, 0];
    this.state = 'live';
    this.matchEndsAt = this.now() + GAME.matchDuration * 1000;
    this.nextMatchAt = 0;
    this.lastSecond = 0;
    this.emptySince = this.now();
    this.lastResult = null;
    if (this.mode.bots) populateBots(this);
  }

  // ---------------------------------------------------------------- helpers
  broadcast(ev, data) { this.transport.toRoom(this.code, ev, data); }
  send(p, ev, data) { if (p && p.connected && p.socketId) this.transport.toSocket(p.socketId, ev, data); }
  maxPlayers() { return Math.min(this.mode.maxPlayers, this.maxPlayersCfg); }
  connectedPlayers() { return [...this.players.values()].filter((p) => p.connected && !p.bot); }   // humans only
  activePlayers() { return [...this.players.values()].filter((p) => p.connected); }                // humans + bots
  playerByToken(token) { for (const p of this.players.values()) if (p.token === token) return p; return null; }
  eye(p) { return p.y + ((p.cf & (F.SLIDE | F.LOW)) ? GAME.eyeLow : GAME.eyeStand); }
  hitHeight(p) { return (p.cf & (F.SLIDE | F.LOW)) ? MOVE.slideHeight : MOVE.standHeight; }

  // ---------------------------------------------------------------- membership
  addPlayer({ name, socketId }) {
    if (this.connectedPlayers().length + [...this.players.values()].filter((q) => !q.bot && !q.connected).length >= this.maxPlayers()) throw new RoomError('room_full');
    const id = this.nextPlayerId++;
    const p = this.newPlayer(id, name, socketId);
    p.team = this.pickTeam();
    this.players.set(id, p);
    if (this.hostId === null || !this.players.get(this.hostId)?.connected) this.hostId = id;
    this.emptySince = null;
    this.spawnPlayer(p, { silent: true });
    this.broadcastPlayers();
    return p;
  }

  newPlayer(id, name, socketId) {
    return {
      id, token: randomBytes(12).toString('hex'), name, socketId, connected: true, disconnectedAt: 0,
      team: -1, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, cf: 0, alive: false, hp: GAME.maxHealth,
      weapon: 0, ammo: {}, reload: null, nextFireAt: 0, kills: 0, deaths: 0, score: 0, ping: 0,
      protectUntil: 0, respawnAt: 0, corrId: 0, lastInputAt: 0, moveBudget: 0, upBudget: 0,
      history: [], dirty: true, lastDamageAt: 0, regen: {}, rejects: 0, grenadeUses: WEAPONS.grenade.uses,
    };
  }

  addBot(kind, name, home) {
    const p = this.newPlayer(this.nextPlayerId++, name, null);
    p.bot = kind; p.home = home; p.ai = newAi(); p.ms = null; p.token = null;
    this.players.set(p.id, p);
    this.spawnPlayer(p, { silent: true });
    return p;
  }

  pickTeam() {
    if (!this.mode.teams) return -1;
    const c = [0, 0];
    for (const q of this.players.values()) if (q.team >= 0) c[q.team]++;
    return c[0] <= c[1] ? 0 : 1;
  }

  disconnect(id) {
    const p = this.players.get(id);
    if (!p || !p.connected) return;
    p.connected = false; p.disconnectedAt = this.now(); p.socketId = null; p.reload = null; p.alive = false;
    this.afterLeave();
  }

  reconnect(token, socketId) {
    const p = typeof token === 'string' ? this.playerByToken(token) : null;
    if (!p) return null;
    p.socketId = socketId; p.connected = true; p.disconnectedAt = 0; this.emptySince = null;
    this.spawnPlayer(p, { silent: true });
    if (this.hostId === null || !this.players.get(this.hostId)?.connected) this.hostId = p.id;
    this.broadcastPlayers();
    return p;
  }

  removePlayer(id) {
    if (!this.players.delete(id)) return;
    this.afterLeave();
  }

  afterLeave() {
    if (this.hostId === null || !this.players.get(this.hostId)?.connected) {
      const next = this.connectedPlayers()[0] || null;
      this.hostId = next ? next.id : null;
    }
    if (this.connectedPlayers().length === 0 && this.emptySince === null) this.emptySince = this.now();
    this.broadcastPlayers();
  }

  isEmpty() { return this.connectedPlayers().length === 0; }

  // ---------------------------------------------------------------- spawning
  freshAmmo(p) {
    const a = {};
    for (const id of WEAPON_ORDER) a[id] = { mag: WEAPONS[id].mag, reserve: WEAPONS[id].reserve };
    if (p) a.grenade.mag = p.grenadeUses;          // grenades are per MATCH, not refilled on respawn
    return a;
  }

  pickSpawn(p) {
    const others = this.activePlayers().filter((q) => q !== p && q.alive);
    const list = p.bot ? (this.map.botSpawns || this.map.spawns) : this.map.spawns;
    const scored = list.map((s) => {
      let md = Infinity;
      for (const q of others) md = Math.min(md, Math.hypot(q.x - s.x, q.z - s.z));
      return { s, md };
    }).sort((a, b) => b.md - a.md);
    const free = scored.filter((e) => e.md > 2);
    const pool = (free.length ? free : scored).slice(0, 3);
    return pool[Math.floor(this.rng() * pool.length)].s;
  }

  spawnPlayer(p, { silent = false } = {}) {
    const sp = p.bot === 'dummy' ? { x: p.home.x, y: p.home.y || 0, z: p.home.z, yaw: Math.PI } : this.pickSpawn(p);
    const t = this.now();
    Object.assign(p, {
      x: sp.x, y: sp.y, z: sp.z, yaw: sp.yaw, pitch: 0, cf: 0, alive: true, hp: GAME.maxHealth,
      weapon: 0, reload: null, ammo: this.freshAmmo(p), nextFireAt: t, protectUntil: t + GAME.spawnProtection * 1000,
      lastInputAt: t, moveBudget: MOVE.maxHorizontalSpeed * 0.3, upBudget: 2.2, history: [], dirty: true, regen: {},
    });
    p.corrId++;
    if (p.bot === 'dummy') p.protectUntil = t + 300;
    if (p.bot) p.ms = createMoveState(p.x, p.y, p.z);
    const payload = this.spawnPayload(p);
    if (!silent) { this.send(p, 'respawn', payload); this.broadcast('spawned', { id: p.id }); }
    return payload;
  }

  spawnPayload(p) {
    return {
      x: p.x, y: p.y, z: p.z, yaw: r3(p.yaw), ack: p.corrId, hp: p.hp, w: p.weapon,
      ammo: WEAPON_ORDER.map((id) => [p.ammo[id].mag, p.ammo[id].reserve]), prot: GAME.spawnProtection,
    };
  }

  // ---------------------------------------------------------------- views
  playersList() {
    return [...this.players.values()].map((p) => ({ id: p.id, n: p.name, t: p.team, k: p.kills, d: p.deaths, s: p.score, p: Math.round(p.ping), c: p.connected ? 1 : 0, b: p.bot === 'dummy' ? 2 : p.bot ? 1 : 0 }));
  }
  roomInfo() {
    return { hostId: this.hostId, mode: this.modeId, state: this.state, scoreLimit: this.mode.scoreLimit, players: this.playersList(), teamScores: this.teamScores, max: this.maxPlayers() };
  }
  broadcastPlayers() { this.broadcast('room:players', this.roomInfo()); }
  snapEntry(p) {
    const flags = (p.cf & 31) | (p.alive ? F.ALIVE : 0) | (p.reload ? F.RELOAD : 0);
    return [p.id, r2(p.x), r2(p.y), r2(p.z), r3(p.yaw), r3(p.pitch), flags, Math.round(p.hp), p.weapon];
  }
  fullSnapshot() { return { t: this.now(), p: this.activePlayers().map((p) => this.snapEntry(p)) }; }
  timeLeft() {
    const t = this.now();
    if (this.mode.endless && this.state === 'live') return -1;
    return Math.max(0, Math.ceil(((this.state === 'live' ? this.matchEndsAt : this.nextMatchAt) - t) / 1000));
  }
  joinPayload(p) {
    return {
      code: this.code, you: { id: p.id, token: p.token, team: p.team, name: p.name },
      room: this.roomInfo(), spawn: this.spawnPayload(p), snap: this.fullSnapshot(),
      left: this.timeLeft(), serverTime: this.now(),
    };
  }

  // ---------------------------------------------------------------- input from clients
  setPing(p, v) { if (isNum(v)) p.ping = clamp(v, 0, 1000); }

  handleInput(p, m) {
    if (!p.alive || !p.connected || !m || typeof m !== 'object') return;
    if (m.ack !== p.corrId) return;                                  // client has not accepted our last correction yet
    if (![m.x, m.y, m.z, m.yaw, m.pitch].every(isNum)) return;
    const t = this.now();
    const dt = clamp((t - p.lastInputAt) / 1000, 0, 0.5);
    p.lastInputAt = t;
    p.moveBudget = Math.min(p.moveBudget + dt * MOVE.maxHorizontalSpeed, MOVE.maxHorizontalSpeed * 0.3);
    const boost = t < (p.boostUntil || 0);
    p.upBudget = Math.min(p.upBudget + dt * (boost ? 34 : 18), boost ? 6 : 2.2);
    const dx = m.x - p.x, dz = m.z - p.z, dy = m.y - p.y, dh = Math.hypot(dx, dz);
    const f = (m.f | 0) & 31;
    const h = (f & (F.SLIDE | F.LOW)) ? MOVE.slideHeight : MOVE.standHeight;
    let bad = false;
    if (Math.abs(m.x) > this.map.half || Math.abs(m.z) > this.map.half || m.y < -3 || m.y > 40) bad = true;
    else if (dh > p.moveBudget + 1e-6) bad = true;                           // speed hack / teleport
    else if (dy > 0 && dy > p.upBudget + 1e-6) bad = true;                   // fly hack
    else if (dy < 0 && -dy > 60 * Math.max(dt, 0.016) + 1.5) bad = true;     // faster than terminal fall
    else if (collides(this.map.boxes, m.x, m.y + 0.03, m.z, h - 0.06, R - 0.06)) bad = true; // inside a wall
    if (bad) {
      p.rejects++;
      p.corrId++;
      this.send(p, 'correct', { x: p.x, y: p.y, z: p.z, ack: p.corrId });
      return;
    }
    p.moveBudget -= dh;
    if (dy > 0) p.upBudget -= dy;
    const yaw = r3(m.yaw), pitch = r3(clamp(m.pitch, -1.57, 1.57));
    if (m.x !== p.x || m.y !== p.y || m.z !== p.z || yaw !== p.yaw || pitch !== p.pitch || f !== p.cf) p.dirty = true;
    p.x = m.x; p.y = m.y; p.z = m.z; p.yaw = yaw; p.pitch = pitch; p.cf = f;
    p.history.push({ t, x: p.x, y: p.y, z: p.z });
    while (p.history.length && t - p.history[0].t > 1000) p.history.shift();
  }

  positionAt(q, T) {
    const h = q.history;
    if (!h.length || T >= h[h.length - 1].t) return { x: q.x, y: q.y, z: q.z };
    if (T <= h[0].t) return h[0];
    for (let i = h.length - 1; i > 0; i--) {
      if (h[i - 1].t <= T) {
        const a = h[i - 1], b = h[i], k = (T - a.t) / Math.max(1, b.t - a.t);
        return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
      }
    }
    return h[0];
  }

  handleSwitch(p, m) {
    if (!p.alive || !m || !Number.isInteger(m.slot) || m.slot < 0 || m.slot >= WEAPON_ORDER.length || m.slot === p.weapon) return;
    p.weapon = m.slot; p.reload = null; p.dirty = true;
    p.nextFireAt = Math.max(p.nextFireAt, this.now() + weaponBySlot(m.slot).switchTime * 1000);
    this.sendAmmo(p);
  }

  handleReload(p) { if (p.alive && this.state === 'live') { this.startReload(p); this.sendAmmo(p); } }

  sendAmmo(p) {
    const a = p.ammo[WEAPON_ORDER[p.weapon]];
    this.send(p, 'ammo', { i: p.weapon, m: a.mag, r: a.reserve, rl: p.reload ? 1 : 0 });
  }

  startReload(p) {
    const W = weaponBySlot(p.weapon), a = p.ammo[W.id];
    if (p.reload || a.mag >= W.mag || a.reserve <= 0) return;
    const t = this.now();
    const first = W.reloadType === 'shell' ? (W.reloadStart + W.reloadPerShell) : W.reload;
    p.reload = { type: W.reloadType, nextAt: t + first * 1000 };
    p.dirty = true;
  }

  // ---------------------------------------------------------------- shooting
  canDamage(attacker, victim) {
    if (this.state !== 'live') return false;
    if (attacker && this.mode.teams && attacker.team === victim.team && attacker !== victim && !GAME.friendlyFire) return false;
    return true;
  }

  perturb(dx, dy, dz, spread) {
    if (spread <= 0) return [dx, dy, dz];
    const up = Math.abs(dy) > 0.95 ? [1, 0, 0] : [0, 1, 0];
    let ux = dy * up[2] - dz * up[1], uy = dz * up[0] - dx * up[2], uz = dx * up[1] - dy * up[0];
    const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
    const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
    const ang = this.rng() * Math.PI * 2, rad = spread * Math.sqrt(this.rng());
    const a = Math.cos(ang) * rad, b = Math.sin(ang) * rad;
    let nx = dx + ux * a + vx * b, ny = dy + uy * a + vy * b, nz = dz + uz * a + vz * b;
    const l = Math.hypot(nx, ny, nz); return [nx / l, ny / l, nz / l];
  }

  handleFire(p, m) {
    if (this.state !== 'live' || !p.alive || !p.connected || !m) return;
    const d = vec3(m.d);
    if (!d) return;
    const W = weaponBySlot(p.weapon), a = p.ammo[W.id], t = this.now();
    let [dx, dy, dz] = d;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.5 || len > 1.5) return;
    dx /= len; dy /= len; dz /= len;
    if (t < p.nextFireAt - 40) { this.sendAmmo(p); return; }               // firing faster than the weapon allows
    if (p.reload && p.reload.type === 'mag') { this.sendAmmo(p); return; }  // cannot shoot mid-reload
    if (a.mag <= 0) { this.startReload(p); this.sendAmmo(p); return; }
    if (p.reload) p.reload = null;                                           // shell reload is interruptible
    if (W.type !== 'melee') a.mag--;
    if (W.type === 'grenade') p.grenadeUses = a.mag;
    p.nextFireAt = Math.max(p.nextFireAt, t - 50) + 60000 / W.rpm;
    p.protectUntil = 0;                                                      // shooting ends spawn protection
    const o = [p.x, this.eye(p), p.z];
    if (W.type === 'hitscan') this.fireHitscan(p, W, o, dx, dy, dz, t);
    else if (W.type === 'projectile') this.fireRocket(p, W, o, dx, dy, dz, t);
    else if (W.type === 'grenade') this.fireGrenade(p, W, o, dx, dy, dz, t);
    else this.fireMelee(p, W, o, dx, dy, dz, t);
    if (a.mag === 0 && a.reserve > 0) this.startReload(p);
    this.sendAmmo(p);
    p.dirty = true;
  }

  fireHitscan(p, W, o, dx, dy, dz, t) {
    const [ox, oy, oz] = o;
    const spread = (p.cf & F.ADS) ? W.adsSpread : W.spread;
    const rewindT = t - clamp(p.ping / 2 + GAME.interpDelayMs, 0, GAME.rewindMaxMs);   // lag compensation
    const targets = [];
    for (const q of this.players.values()) {
      if (q === p || !q.connected || !q.alive || (p.bot && q.bot)) continue;
      targets.push({ q, pos: this.positionAt(q, rewindT), h: this.hitHeight(q) });
    }
    const ends = [], recs = new Map();
    for (let i = 0; i < W.pellets; i++) {
      const [px, py, pz] = this.perturb(dx, dy, dz, spread);
      let tEnd = W.maxRange, type = 0, nrm = -1;
      const wh = raycastWorld(this.map.boxes, ox, oy, oz, px, py, pz, W.maxRange);
      if (wh) { tEnd = wh.t; type = 1; nrm = wh.n; }
      let hit = null;
      for (const tg of targets) {
        const h = rayAABB(ox, oy, oz, px, py, pz, tg.pos.x - R, tg.pos.y, tg.pos.z - R, tg.pos.x + R, tg.pos.y + tg.h, tg.pos.z + R, tEnd);
        if (h && h.t < tEnd) { tEnd = h.t; hit = tg; }
      }
      if (hit) {
        nrm = -1;
        if (this.canDamage(p, hit.q)) {
          type = 2;
          const head = (oy + py * tEnd - hit.pos.y) >= hit.h - GAME.headSize;
          const dmg = W.damage * falloffMult(W, tEnd) * (head ? W.headMult : 1);
          let rec = recs.get(hit.q.id);
          if (!rec) { rec = { q: hit.q, dmg: 0, head: false, x: hit.pos.x, y: hit.pos.y + hit.h, z: hit.pos.z }; recs.set(hit.q.id, rec); }
          rec.dmg += dmg; rec.head = rec.head || head;
        } else type = 3;                                                   // blocked by a teammate: no marker
      }
      ends.push([r2(ox + px * tEnd), r2(oy + py * tEnd), r2(oz + pz * tEnd), type, nrm]);
    }
    this.broadcast('shot', { id: p.id, w: p.weapon, o: [r2(ox), r2(oy), r2(oz)], e: ends });
    for (const rec of recs.values()) {
      const dmg = Math.max(1, Math.round(rec.dmg));
      const res = this.applyDamage(rec.q, p, dmg, { w: p.weapon, head: rec.head });
      if (res) this.send(p, 'hit', { t: rec.q.id, d: dmg, c: rec.head ? 1 : 0, k: res.killed ? 1 : 0, p: [r2(rec.x), r2(rec.y), r2(rec.z)] });
    }
  }

  fireRocket(p, W, o, dx, dy, dz, t) {
    const [px, py, pz] = this.perturb(dx, dy, dz, (p.cf & F.ADS) ? W.adsSpread : W.spread);
    const proj = { id: this.nextProjId++, owner: p.id, x: o[0] + px * 0.5, y: o[1] + py * 0.5, z: o[2] + pz * 0.5, dx: px, dy: py, dz: pz, speed: W.speed, born: t, slot: p.weapon, W };
    // rocket fired straight into a wall: explode right there
    const wh = raycastWorld(this.map.boxes, o[0], o[1], o[2], px, py, pz, 0.6);
    this.broadcast('proj:spawn', { id: proj.id, o: [r2(o[0]), r2(o[1]), r2(o[2])], d: [r3(px), r3(py), r3(pz)], s: W.speed, w: proj.slot, own: p.id });
    if (wh) { this.explode(proj, o[0] + px * wh.t, o[1] + py * wh.t, o[2] + pz * wh.t, wh.n); return; }
    this.projectiles.push(proj);
  }

  launchPlayer(p, vx, vy, vz) {
    p.upBudget = 3.5; p.moveBudget = MOVE.maxHorizontalSpeed * 0.3;      // the launch is legitimate movement
    p.boostUntil = this.now() + 1800;
    this.send(p, 'launch', { vx: r2(vx), vy: r2(vy), vz: r2(vz) });
  }

  fireGrenade(p, W, o, dx, dy, dz, t) {
    const pr = { id: this.nextProjId++, kind: 'grenade', owner: p.id, x: o[0] + dx * 0.5, y: o[1] + dy * 0.5 - 0.1, z: o[2] + dz * 0.5,
      vx: dx * W.speed, vy: dy * W.speed + 3, vz: dz * W.speed, dx: 0, dy: 0, dz: 0, born: t, slot: p.weapon, W, fuse: W.fuse };
    const wh = raycastWorld(this.map.boxes, o[0], o[1], o[2], dx, dy, dz, 0.7);   // thrown into a wall: drop at the wall
    if (wh) { pr.x = o[0] + dx * Math.max(0, wh.t - 0.2); pr.y = o[1] + dy * Math.max(0, wh.t - 0.2); pr.z = o[2] + dz * Math.max(0, wh.t - 0.2); pr.vx = pr.vy = pr.vz = 0; }
    this.broadcast('proj:spawn', { id: pr.id, o: [r2(o[0]), r2(o[1]), r2(o[2])], d: [r3(dx), r3(dy), r3(dz)], s: W.speed, w: p.weapon, own: p.id, g: 1 });
    this.projectiles.push(pr);
  }

  stepGrenade(pr, dt, t) {
    pr.vy -= 22 * dt;
    const sp = Math.hypot(pr.vx, pr.vy, pr.vz), dist = sp * dt;
    if (dist > 1e-6) {
      const dx = pr.vx / sp, dy = pr.vy / sp, dz = pr.vz / sp;
      const wh = raycastWorld(this.map.boxes, pr.x, pr.y, pr.z, dx, dy, dz, dist + 0.1);
      if (wh && wh.t <= dist + 0.1) {
        const n = NORMALS[wh.n] || [0, 1, 0], back = Math.max(0, wh.t - 0.06);
        pr.x += dx * back; pr.y += dy * back; pr.z += dz * back;
        const vn = pr.vx * n[0] + pr.vy * n[1] + pr.vz * n[2];
        pr.vx -= 1.45 * vn * n[0]; pr.vy -= 1.45 * vn * n[1]; pr.vz -= 1.45 * vn * n[2];
        pr.vx *= 0.85; pr.vz *= 0.85;
        if (n[1] > 0.5 && Math.abs(pr.vy) < 2.5) { pr.vy = 0; pr.vx *= 0.9; pr.vz *= 0.9; }
      } else { pr.x += dx * dist; pr.y += dy * dist; pr.z += dz * dist; }
    }
    if (t - pr.born > pr.fuse * 1000) this.explode(pr, pr.x, pr.y, pr.z, 2);
  }

  fireMelee(p, W, o, dx, dy, dz, t) {
    const [ox, oy, oz] = o;
    const rewindT = t - clamp(p.ping / 2 + GAME.interpDelayMs, 0, GAME.rewindMaxMs);
    for (const q of this.players.values()) {
      if (q === p || !q.connected || !q.alive || !this.canDamage(p, q)) continue;
      const pos = this.positionAt(q, rewindT), h = this.hitHeight(q);
      const vx = pos.x - ox, vy = pos.y + h * 0.5 - oy, vz = pos.z - oz, dist = Math.hypot(vx, vy, vz);
      if (dist > W.range + 0.6 || dist < 1e-6) continue;
      if ((vx * dx + vy * dy + vz * dz) / dist < W.arc) continue;                    // must be in front of you
      const wh = raycastWorld(this.map.boxes, ox, oy, oz, vx / dist, vy / dist, vz / dist, dist);
      if (wh && wh.t < dist - 0.5) continue;                                          // not through walls
      const dmg = W.damage;
      const res = this.applyDamage(q, p, dmg, { w: p.weapon, head: false });
      if (res) this.send(p, 'hit', { t: q.id, d: dmg, c: 0, k: res.killed ? 1 : 0, p: [r2(pos.x), r2(pos.y + h), r2(pos.z)] });
    }
    this.broadcast('swing', { id: p.id, w: p.weapon });
    const hl = Math.hypot(dx, dz) || 1;
    this.launchPlayer(p, (dx / hl) * W.launch.forward, W.launch.up, (dz / hl) * W.launch.forward);
  }

  stepProjectiles(dt) {
    const t = this.now();
    for (const pr of [...this.projectiles]) {
      if (pr.kind === 'grenade') { this.stepGrenade(pr, dt, t); continue; }
      const dist = pr.speed * dt;
      let tHit = dist, kind = 0, nrm = -1;
      const wh = raycastWorld(this.map.boxes, pr.x, pr.y, pr.z, pr.dx, pr.dy, pr.dz, dist);
      if (wh) { tHit = wh.t; kind = 1; nrm = wh.n; }
      for (const q of this.players.values()) {
        if (!q.connected || !q.alive) continue;
        if (q.id === pr.owner && t - pr.born < 150) continue;
        const h = rayAABB(pr.x, pr.y, pr.z, pr.dx, pr.dy, pr.dz, q.x - R, q.y, q.z - R, q.x + R, q.y + this.hitHeight(q), q.z + R, tHit);
        if (h && h.t <= tHit) { tHit = h.t; kind = 2; nrm = -1; }
      }
      if (kind) { this.explode(pr, pr.x + pr.dx * tHit, pr.y + pr.dy * tHit, pr.z + pr.dz * tHit, nrm); continue; }
      pr.x += pr.dx * dist; pr.y += pr.dy * dist; pr.z += pr.dz * dist;
      if (t - pr.born > pr.W.lifetime * 1000) this.explode(pr, pr.x, pr.y, pr.z, -1);
    }
    const gs = this.projectiles.filter((q) => q.kind === 'grenade');
    if (gs.length) this.broadcast('gren', { g: gs.map((q) => [q.id, r2(q.x), r2(q.y), r2(q.z)]) });
  }

  explode(pr, x, y, z, nrm) {
    const i = this.projectiles.indexOf(pr);
    if (i >= 0) this.projectiles.splice(i, 1);
    this.broadcast('proj:explode', { id: pr.id, p: [r2(x), r2(y), r2(z)], n: nrm });
    const W = pr.W;
    let ex = x, ey = y, ez = z;
    if (nrm >= 0) { const n = NORMALS[nrm]; ex += n[0] * 0.2; ey += n[1] * 0.2; ez += n[2] * 0.2; }
    else { ex -= pr.dx * 0.3; ey -= pr.dy * 0.3; ez -= pr.dz * 0.3; }
    const owner = this.players.get(pr.owner) || null;
    for (const q of this.players.values()) {
      if (!q.connected || !q.alive || q.id === pr.owner) continue;                 // you never damage yourself
      const h = this.hitHeight(q);
      const cx = clamp(x, q.x - R, q.x + R), cy = clamp(y, q.y, q.y + h), cz = clamp(z, q.z - R, q.z + R);
      const d = Math.hypot(cx - x, cy - y, cz - z);   // distance from the impact point to the body
      if (d > W.radius) continue;
      const mx = q.x, my = q.y + h / 2, mz = q.z, dd = Math.hypot(mx - ex, my - ey, mz - ez);
      if (dd > 0.4) {                                                       // blocked by walls? (line of sight to body centre)
        const wh = raycastWorld(this.map.boxes, ex, ey, ez, (mx - ex) / dd, (my - ey) / dd, (mz - ez) / dd, dd);
        if (wh && wh.t < dd - 0.25) continue;
      }
      let dmg = W.damage * (W.splashMin + (1 - W.splashMin) * (1 - d / W.radius));
      if (!this.canDamage(owner, q)) continue;
      dmg = Math.max(1, Math.round(dmg));
      const res = this.applyDamage(q, owner, dmg, { w: pr.slot, head: false });
      if (res && owner) this.send(owner, 'hit', { t: q.id, d: dmg, c: 0, k: res.killed ? 1 : 0, p: [r2(q.x), r2(q.y + h), r2(q.z)] });
    }
    // trampoline effect: an explosion close to the shooter throws THEM into the air (no damage)
    if (owner && owner.alive && owner.connected && W.launch) {
      const h = this.hitHeight(owner);
      const cx = clamp(x, owner.x - R, owner.x + R), cy = clamp(y, owner.y, owner.y + h), cz = clamp(z, owner.z - R, owner.z + R);
      const d = Math.hypot(cx - x, cy - y, cz - z), L = W.launch;
      if (d <= L.radius) {
        const k = 1 - d / L.radius, mx = owner.x - ex, mz = owner.z - ez, hl = Math.hypot(mx, mz);
        const push = L.push * k;
        this.launchPlayer(owner, hl > 0.05 ? (mx / hl) * push : 0, L.up * (0.6 + 0.4 * k), hl > 0.05 ? (mz / hl) * push : 0);
      }
    }
  }

  // ---------------------------------------------------------------- damage / death
  applyDamage(victim, attacker, dmg, info) {
    const t = this.now();
    if (this.state !== 'live' || !victim.alive || t < victim.protectUntil) return null;
    victim.hp = Math.max(0, victim.hp - dmg);
    victim.lastDamageAt = t; victim.dirty = true;
    this.send(victim, 'dmg', { d: dmg, f: attacker ? attacker.id : null, o: attacker ? [r2(attacker.x), r2(attacker.y + 1), r2(attacker.z)] : null, hp: Math.round(victim.hp) });
    if (victim.hp <= 0) { this.kill(victim, attacker, info); return { killed: true }; }
    return { killed: false };
  }

  kill(victim, attacker, info = {}) {
    const t = this.now();
    victim.alive = false; victim.deaths++; victim.reload = null; victim.dirty = true;
    victim.respawnAt = t + (victim.bot === 'dummy' ? 1500 : GAME.respawnDelay * 1000);
    const suicide = !attacker || attacker === victim;
    if (!suicide) {
      attacker.kills++; attacker.score++;
      if (this.mode.teams && attacker.team >= 0) this.teamScores[attacker.team]++;
    }
    this.broadcast('kill', {
      k: suicide ? null : attacker.id, kn: suicide ? null : attacker.name, kt: suicide ? -1 : attacker.team,
      v: victim.id, vn: victim.name, vt: victim.team, w: info.w ?? -1, h: info.head ? 1 : 0, p: [r2(victim.x), r2(victim.y), r2(victim.z)],
    });
    this.send(victim, 'dead', { by: suicide ? null : attacker.id, name: suicide ? null : attacker.name, wait: GAME.respawnDelay });
    this.broadcastPlayers();
    this.checkWin();
  }

  checkWin() {
    if (this.state !== 'live') return;
    const lim = this.mode.scoreLimit;
    if (!lim) return;                                   // practice: never ends
    const hit = this.mode.teams ? Math.max(...this.teamScores) >= lim : [...this.players.values()].some((p) => p.score >= lim);
    if (hit) this.endMatch();
  }

  // ---------------------------------------------------------------- match flow
  endMatch() {
    if (this.state !== 'live') return;
    this.state = 'ended';
    this.nextMatchAt = this.now() + GAME.matchEndDelay * 1000;
    this.projectiles = [];
    let win;
    if (this.mode.teams) {
      const [a, b] = this.teamScores;
      win = { team: a === b ? -1 : a > b ? 0 : 1 };
    } else {
      const list = [...this.players.values()];
      const top = Math.max(0, ...list.map((p) => p.score));
      win = { ids: top > 0 ? list.filter((p) => p.score === top).map((p) => p.id) : [] };
    }
    this.lastResult = { win, ...this.roomInfo(), next: GAME.matchEndDelay };
    this.broadcast('match:end', this.lastResult);
  }

  startMatch() {
    this.state = 'live';
    this.matchEndsAt = this.now() + GAME.matchDuration * 1000;
    this.teamScores = [0, 0];
    this.projectiles = [];
    const list = [...this.players.values()];
    for (const p of list) { p.kills = 0; p.deaths = 0; p.score = 0; p.team = -1; p.grenadeUses = WEAPONS.grenade.uses; }
    if (this.mode.teams) {
      let i = 0;
      for (const p of list) p.team = i++ % 2;
    }
    for (const p of list) if (p.connected) this.spawnPlayer(p);
    this.broadcast('match:start', { ...this.roomInfo(), left: this.mode.endless ? -1 : GAME.matchDuration });
  }

  setMode(modeId) {
    if (!MODES[modeId]) throw new RoomError('bad_mode');
    if ((MODES[modeId].map || 'arena') !== this.mapId) throw new RoomError('map_locked');       // the map is fixed when the room is created
    if (this.connectedPlayers().length > Math.min(MODES[modeId].maxPlayers, this.maxPlayersCfg)) throw new RoomError('too_many_players');
    this.modeId = modeId; this.mode = MODES[modeId];
    this.startMatch();
  }

  // ---------------------------------------------------------------- tick
  tick(dt) {
    const t = this.now();
    for (const p of [...this.players.values()]) {
      if (!p.connected && t - p.disconnectedAt > this.graceMs) this.removePlayer(p.id);
    }
    if (this.state === 'live' && !this.mode.endless && t >= this.matchEndsAt) this.endMatch();
    else if (this.state === 'ended' && t >= this.nextMatchAt) this.startMatch();

    for (const p of this.players.values()) {
      if (!p.connected) continue;
      if (!p.alive) {
        if (this.state === 'live' && t >= p.respawnAt) this.spawnPlayer(p);
        continue;
      }
      if (p.bot) { thinkBot(this, p, dt, t); continue; }
      this.tickReload(p, t);
      this.tickRegen(p, t, dt);
    }
    this.stepProjectiles(dt);
    this.checkPads(t);

    const entries = [];
    for (const p of this.players.values()) if (p.connected && p.dirty) { entries.push(this.snapEntry(p)); p.dirty = false; }
    if (entries.length) this.broadcast('snap', { t, p: entries });

    if (t - this.lastSecond >= 1000) {
      this.lastSecond = t;
      this.broadcast('match:time', { s: this.state, r: this.timeLeft() });
    }
  }

  // trampolines (practice arena): standing on a pad launches you; the server decides so everyone agrees
  checkPads(t) {
    const pads = this.map.pads;
    if (!pads || !pads.length) return;
    for (const p of this.players.values()) {
      if (!p.connected || !p.alive || p.bot === 'dummy' || t < (p.padCd || 0)) continue;
      const grounded = p.bot ? !!(p.ms && p.ms.onGround) : !(p.cf & F.AIR);
      if (!grounded) continue;
      for (const pd of pads) {
        if (p.x > pd.x0 - 0.2 && p.x < pd.x1 + 0.2 && p.z > pd.z0 - 0.2 && p.z < pd.z1 + 0.2 && Math.abs(p.y - pd.y1) < 0.15) {
          p.padCd = t + GAME.pad.cooldown * 1000;
          if (p.bot) { p.ms.vy = GAME.pad.up; p.ms.onGround = false; } else this.launchPlayer(p, 0, GAME.pad.up, 0);
          this.broadcast('pad', { x: r2(p.x), y: r2(p.y), z: r2(p.z) });
          break;
        }
      }
    }
  }

  tickReload(p, t) {
    const rl = p.reload;
    if (!rl || t < rl.nextAt) return;
    const W = weaponBySlot(p.weapon), a = p.ammo[W.id];
    if (rl.type === 'mag') {
      const need = Math.min(W.mag - a.mag, a.reserve);
      a.mag += need; a.reserve -= need; p.reload = null;
    } else {
      a.mag++; a.reserve--;
      if (a.mag < W.mag && a.reserve > 0) rl.nextAt = t + W.reloadPerShell * 1000; else p.reload = null;
    }
    p.dirty = true;
    this.sendAmmo(p);
  }

  tickRegen(p, t, dt) {
    if (GAME.regen.enabled && p.hp < GAME.maxHealth && t - p.lastDamageAt > GAME.regen.delay * 1000) {
      const before = Math.round(p.hp);
      p.hp = Math.min(GAME.maxHealth, p.hp + GAME.regen.perSecond * dt);
      if (Math.round(p.hp) !== before) { p.dirty = true; this.send(p, 'hp', { hp: Math.round(p.hp) }); }
    }
    for (const id of WEAPON_ORDER) {
      const rr = WEAPONS[id].reserveRegen;
      if (!rr) continue;
      const a = p.ammo[id];
      if (a.reserve >= rr.max) { p.regen[id] = 0; continue; }
      p.regen[id] = (p.regen[id] || 0) + dt;
      if (p.regen[id] >= rr.every) {
        p.regen[id] = 0; a.reserve++;
        if (WEAPON_ORDER[p.weapon] === id) this.sendAmmo(p);
      }
    }
  }

  destroy() {
    this.broadcast('room:closed', { reason: 'closed' });
    this.projectiles = [];
    this.players.clear();
  }
}
