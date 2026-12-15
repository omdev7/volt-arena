// Player movement + collision. Pure functions, no DOM, no three.js.
// The client runs this every frame; the server uses collides() to validate positions.
// Coordinates: y is up, the player's feet are at (x, y, z). yaw 0 faces -Z.

import { MOVE } from './config.js';

const EPS = 1e-4;

export function createMoveState(x = 0, y = 0, z = 0) {
  return {
    x, y, z, vx: 0, vy: 0, vz: 0,
    onGround: false, sliding: false, slideTime: 0, slideCd: 0,
    slidePrev: false, slideBuf: 0, low: false, sprinting: false,
    coyote: 0, jumpBuf: 0, jumpPrev: false,
    ev: { jumped: false, landed: 0, slideStart: false, slideEnd: false },
  };
}

export const playerHeight = (s) => (s.low ? MOVE.slideHeight : MOVE.standHeight);

export function collides(boxes, x, y, z, h, r = MOVE.radius) {
  const x0 = x - r, x1 = x + r, y1 = y + h, z0 = z - r, z1 = z + r;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (x1 > b.x0 + EPS && x0 < b.x1 - EPS && y1 > b.y0 + EPS && y < b.y1 - EPS && z1 > b.z0 + EPS && z0 < b.z1 - EPS) return true;
  }
  return false;
}

// move along one horizontal axis; auto step-up onto low ledges / stairs. returns true if blocked
function moveAxis(s, boxes, axis, d, h) {
  if (d === 0) return false;
  const nx = axis === 'x' ? s.x + d : s.x;
  const nz = axis === 'z' ? s.z + d : s.z;
  if (!collides(boxes, nx, s.y, nz, h)) { s.x = nx; s.z = nz; return false; }
  if (s.onGround) {
    for (let up = 0.05; up <= MOVE.stepHeight + 1e-6; up += 0.05) {
      if (!collides(boxes, nx, s.y + up, nz, h) && !collides(boxes, s.x, s.y + up, s.z, h)) {
        s.x = nx; s.z = nz; s.y += up;
        return false;
      }
    }
  }
  return true;
}

// vertical move with landing / head-bump resolution. returns impact speed when landing from the air
function moveY(s, boxes, h, sub) {
  const oldY = s.y;
  const ny = s.y + s.vy * sub;
  if (!collides(boxes, s.x, ny, s.z, h)) { s.y = ny; s.onGround = false; return 0; }
  const r = MOVE.radius;
  const x0 = s.x - r, x1 = s.x + r, z0 = s.z - r, z1 = s.z + r;
  if (s.vy <= 0) {
    let top = -Infinity, any = -Infinity;
    for (const b of boxes) {
      if (x1 > b.x0 + EPS && x0 < b.x1 - EPS && z1 > b.z0 + EPS && z0 < b.z1 - EPS && ny + h > b.y0 + EPS && ny < b.y1 - EPS) {
        any = Math.max(any, b.y1);
        if (b.y1 <= oldY + MOVE.stepHeight + 0.05) top = Math.max(top, b.y1);
      }
    }
    s.y = top > -Infinity ? top : any;
    const impact = -s.vy;
    s.vy = 0;
    const wasAir = !s.onGround;
    s.onGround = true;
    return wasAir ? impact : 0;
  }
  let bottom = Infinity;
  for (const b of boxes) {
    if (x1 > b.x0 + EPS && x0 < b.x1 - EPS && z1 > b.z0 + EPS && z0 < b.z1 - EPS && ny + h > b.y0 + EPS && ny < b.y1 - EPS) bottom = Math.min(bottom, b.y0);
  }
  s.y = Math.min(ny, bottom - h - EPS);
  s.vy = 0;
  s.onGround = false;
  return 0;
}

/**
 * Advance one movement step.
 * input: { mx: strafe -1..1 (+ = right), mz: forward -1..1, jump, sprint, slide, yaw }
 */
export function stepMove(s, inp, dt, boxes) {
  const M = MOVE, SL = MOVE.slide;
  const ev = (s.ev = { jumped: false, landed: 0, slideStart: false, slideEnd: false });

  s.slideCd = Math.max(0, s.slideCd - dt);
  s.coyote = s.onGround ? M.coyoteTime : Math.max(0, s.coyote - dt);
  const jumpPressed = !!inp.jump && !s.jumpPrev; s.jumpPrev = !!inp.jump;
  s.jumpBuf = inp.jump && jumpPressed ? M.jumpBuffer : Math.max(0, s.jumpBuf - dt);
  if (inp.jump && s.onGround) s.jumpBuf = Math.max(s.jumpBuf, 0.001); // holding jump = hop on landing
  const slidePressed = !!inp.slide && !s.slidePrev; s.slidePrev = !!inp.slide;
  s.slideBuf = slidePressed ? M.slideBuffer : Math.max(0, s.slideBuf - dt);

  // wish direction in world space
  const mx = inp.mx || 0, mz = inp.mz || 0;
  const sin = Math.sin(inp.yaw || 0), cos = Math.cos(inp.yaw || 0);
  let wx = -sin * mz + cos * mx, wz = -cos * mz - sin * mx;
  const wl = Math.hypot(wx, wz);
  if (wl > 1e-6) { wx /= wl; wz /= wl; } else { wx = 0; wz = 0; }
  s.sprinting = !!inp.sprint && mz > 0 && !s.sliding && !s.low;

  let hs = Math.hypot(s.vx, s.vz);

  // ---- slide start
  if (s.slideBuf > 0 && s.onGround && !s.sliding && s.slideCd <= 0 && hs >= SL.minStart) {
    const dx = s.vx / hs, dz = s.vz / hs;
    const sp = Math.min(SL.maxSpeed, Math.max(hs, M.sprintSpeed) * SL.boost);
    s.vx = dx * sp; s.vz = dz * sp;
    s.sliding = true; s.slideTime = 0; s.low = true; s.slideBuf = 0;
    ev.slideStart = true;
    hs = sp;
  }

  // ---- jump (also cancels a slide, keeping its speed)
  const canStand = s.sliding || !s.low;
  if (s.jumpBuf > 0 && s.coyote > 0 && canStand) {
    s.vy = M.jumpVelocity; s.onGround = false; s.coyote = 0; s.jumpBuf = 0;
    ev.jumped = true;
    if (s.sliding) { s.sliding = false; s.slideCd = SL.cooldown; ev.slideEnd = true; }
  }

  if (s.sliding) {
    s.slideTime += dt;
    let sp = Math.max(0, hs - SL.friction * dt);
    let dx = hs > 1e-6 ? s.vx / hs : 0, dz = hs > 1e-6 ? s.vz / hs : 0;
    if (wl > 0) { dx += wx * SL.steer * dt / Math.max(sp, 1); dz += wz * SL.steer * dt / Math.max(sp, 1); const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; }
    s.vx = dx * sp; s.vz = dz * sp;
    const over = s.slideTime >= SL.duration || sp < SL.minEnd || (!inp.slide && s.slideTime >= SL.minTime) || !s.onGround;
    if (over) { s.sliding = false; s.slideCd = SL.cooldown; ev.slideEnd = true; }
  } else {
    // stand up again when there is room
    if (s.low && !collides(boxes, s.x, s.y, s.z, M.standHeight)) s.low = false;
    if (s.onGround) {
      const maxSp = s.low ? M.walkSpeed * 0.55 : s.sprinting ? M.sprintSpeed : M.walkSpeed;
      const tx = wx * maxSp, tz = wz * maxSp;
      const ddx = tx - s.vx, ddz = tz - s.vz, dl = Math.hypot(ddx, ddz);
      const acc = (Math.hypot(tx, tz) < hs ? M.groundDecel : M.groundAccel) * dt;
      if (dl <= acc || dl < 1e-6) { s.vx = tx; s.vz = tz; } else { s.vx += (ddx / dl) * acc; s.vz += (ddz / dl) * acc; }
    } else if (wl > 0) {
      const cur = s.vx * wx + s.vz * wz;
      const add = M.airSpeed - cur;
      if (add > 0) { const a = Math.min(add, M.airAccel * dt); s.vx += wx * a; s.vz += wz * a; }
    }
  }

  // ---- integrate with sub-steps (no tunnelling through thin geometry)
  const h = playerHeight(s);
  const wasGround = s.onGround, jumped = ev.jumped;
  const maxv = Math.max(Math.abs(s.vy), Math.hypot(s.vx, s.vz), 1);
  const n = Math.min(8, Math.max(1, Math.ceil((maxv * dt) / 0.2)));
  const sub = dt / n;
  let impact = 0;
  for (let i = 0; i < n; i++) {
    s.vy = Math.max(s.vy - M.gravity * sub, -M.terminalVelocity);
    if (moveAxis(s, boxes, 'x', s.vx * sub, h)) s.vx = 0;
    if (moveAxis(s, boxes, 'z', s.vz * sub, h)) s.vz = 0;
    impact = Math.max(impact, moveY(s, boxes, h, sub));
  }
  // stick to the ground when walking down stairs / small drops
  if (wasGround && !jumped && !s.onGround && s.vy <= 0) {
    let d = 0.05;
    for (; d <= M.stepHeight + 1e-6; d += 0.05) if (collides(boxes, s.x, s.y - d, s.z, h)) break;
    if (d <= M.stepHeight + 1e-6 && d > 0.051) { s.y -= d - 0.05; s.vy = 0; moveY(s, boxes, h, 0.002); }
  }
  ev.landed = impact;
  return s;
}
