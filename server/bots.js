// Practice-arena bots. "bot" fights back (with limited aim), "dummy" is a moving/standing target.
// They are normal players inside the room, so damage, kills, respawns and snapshots all reuse the real game code.
import { GAME, WEAPONS, BOT_SKILLS } from '../shared/config.js';
import { createMoveState, stepMove } from '../shared/movement.js';
import { raycastWorld } from '../shared/ray.js';

const NAMES = ['Ace', 'Blaze', 'Comet', 'Dash', 'Echo', 'Flux', 'Gizmo', 'Havoc'];

export function populateBots(room) {
  for (let i = 0; i < room.skillCfg.count; i++) room.addBot('bot', `Bot ${NAMES[i % NAMES.length]}`, null);
  (room.map.dummyHomes || []).forEach((h, i) => room.addBot('dummy', `Target ${i + 1}`, h));
}

export function newAi() { return { timer: 0, heading: 0, strafe: 1, strafeT: 0, seen: 0, burst: 0, nextShot: 0, pauseUntil: 0, stuckT: 0, lx: 0, lz: 0 }; }

function pushHistory(b, t) {
  b.history.push({ t, x: b.x, y: b.y, z: b.z });
  while (b.history.length && t - b.history[0].t > 1000) b.history.shift();
  b.dirty = true;
}

function thinkDummy(b, t) {
  const h = b.home, m = h.move;
  b.x = h.x + (m ? Math.sin((t / 1000) * m.speed + m.phase) * m.amp : 0); b.y = h.y || 0; b.z = h.z;
  b.yaw = Math.PI; b.pitch = 0; b.cf = 0;
  pushHistory(b, t);
}

export function thinkBot(room, b, dt, t) {
  if (b.bot === 'dummy') return thinkDummy(b, t);
  const sk = room.skillCfg, ai = b.ai, M = room.map;
  if (!b.ms) b.ms = createMoveState(b.x, b.y, b.z);
  const ms = b.ms;

  // closest visible human
  let target = null, td = 1e9;
  const ex = b.x, ey = b.y + GAME.eyeStand, ez = b.z;
  for (const q of room.players.values()) {
    if (q.bot || !q.connected || !q.alive) continue;
    const d = Math.hypot(q.x - b.x, q.z - b.z);
    if (d >= td || d > sk.range) continue;
    const dx = q.x - ex, dy = q.y + 0.9 - ey, dz = q.z - ez, dist = Math.hypot(dx, dy, dz) || 1;
    const wh = raycastWorld(M.boxes, ex, ey, ez, dx / dist, dy / dist, dz / dist, dist);
    if (!wh || wh.t > dist - 0.6) { target = q; td = d; }
  }

  let mx = 0, mz = 0, jump = false;
  if (target) {
    const dx = target.x - b.x, dz = target.z - b.z, want = Math.atan2(-dx, -dz);
    let diff = ((want - b.yaw + Math.PI) % (Math.PI * 2)) - Math.PI; if (diff < -Math.PI) diff += Math.PI * 2;
    const step = sk.turn * dt; b.yaw += Math.max(-step, Math.min(step, diff));
    const wantP = Math.atan2(target.y + 1.0 - (b.y + GAME.eyeStand), Math.hypot(dx, dz));
    b.pitch += (wantP - b.pitch) * Math.min(1, dt * 8);
    if (td > sk.keep) mz = 1; else if (td < sk.keep * 0.5) mz = -1;
    ai.strafeT -= dt;
    if (ai.strafeT <= 0) { ai.strafe = Math.random() < 0.5 ? -1 : 1; ai.strafeT = 1 + Math.random() * 1.5; }
    mx = ai.strafe * 0.8;
    if (Math.random() < dt * 0.25) jump = true;
    ai.seen += dt;
    if (Math.abs(diff) < 0.2 && ai.seen > sk.react) {
      if (ai.burst <= 0 && t >= ai.pauseUntil) ai.burst = 3 + Math.floor(Math.random() * 5);
      if (ai.burst > 0 && t >= ai.nextShot) {
        const tx = target.x - ex, ty = target.y + 0.95 - ey, tz = target.z - ez, l = Math.hypot(tx, ty, tz) || 1;
        const W = { ...WEAPONS.smg, damage: WEAPONS.smg.damage * sk.dmg, spread: sk.err, adsSpread: sk.err };
        room.fireHitscan(b, W, [ex, ey, ez], tx / l, ty / l, tz / l, t);
        ai.burst--; ai.nextShot = t + 95;
        if (ai.burst === 0) ai.pauseUntil = t + sk.pause * (0.6 + Math.random() * 0.8) * 1000;
      }
    }
  } else {
    ai.seen = 0; ai.timer -= dt;
    if (ai.timer <= 0) { ai.heading = b.yaw + (Math.random() - 0.5) * 2.4; ai.timer = 2 + Math.random() * 3; }
    let diff = ((ai.heading - b.yaw + Math.PI) % (Math.PI * 2)) - Math.PI; if (diff < -Math.PI) diff += Math.PI * 2;
    const step = 3 * dt; b.yaw += Math.max(-step, Math.min(step, diff));
    mz = 1; b.pitch *= 0.9;
  }

  // unstick: if we barely moved in half a second, turn away and hop
  ai.stuckT += dt;
  if (ai.stuckT > 0.5) {
    if (mz !== 0 && Math.hypot(b.x - ai.lx, b.z - ai.lz) < 0.7) { ai.heading = b.yaw + Math.PI * (0.5 + Math.random()); ai.timer = 2; ai.strafe = -ai.strafe; jump = true; }
    ai.lx = b.x; ai.lz = b.z; ai.stuckT = 0;
  }

  stepMove(ms, { mx, mz, jump, sprint: !target && sk.sprint, slide: false, yaw: b.yaw }, dt, M.boxes);
  b.x = ms.x; b.y = ms.y; b.z = ms.z;
  b.cf = (ms.sliding ? 1 : 0) | (ms.low ? 2 : 0) | (ms.onGround ? 0 : 4) | (ms.sprinting ? 8 : 0);
  pushHistory(b, t);
}
