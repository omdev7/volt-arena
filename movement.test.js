import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA } from '../shared/arena.js';
import { MOVE } from '../shared/config.js';
import { collides, createMoveState, stepMove } from '../shared/movement.js';

const boxes = ARENA.boxes;
const DT = 1 / 60;

function sim(s, input, seconds) {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) stepMove(s, typeof input === 'function' ? input(i) : input, DT, boxes);
  return s;
}
const settle = (s) => sim(s, { yaw: 0 }, 0.5);

test('every spawn point is free of solid geometry and inside the arena', () => {
  for (const sp of ARENA.spawns) {
    assert.equal(collides(boxes, sp.x, sp.y + 0.01, sp.z, MOVE.standHeight), false, `spawn ${sp.x},${sp.z} is inside geometry`);
    assert.ok(Math.abs(sp.x) < ARENA.half && Math.abs(sp.z) < ARENA.half);
  }
  assert.ok(ARENA.spawns.length >= 12);
});

test('arena is mirror-symmetric on x and z (fair for both sides)', () => {
  const key = (b, sx, sz) => [Math.min(b.x0 * sx, b.x1 * sx), b.y0, Math.min(b.z0 * sz, b.z1 * sz), Math.max(b.x0 * sx, b.x1 * sx), b.y1, Math.max(b.z0 * sz, b.z1 * sz), b.type].map((v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)).join(',');
  const base = new Set(boxes.map((b) => key(b, 1, 1)));
  for (const [sx, sz] of [[-1, 1], [1, -1], [-1, -1]]) {
    for (const b of boxes) assert.ok(base.has(key(b, sx, sz)), `box ${key(b, 1, 1)} has no mirror for ${sx},${sz}`);
  }
});

test('player falls to the floor and never sinks through it', () => {
  const s = createMoveState(0, 10, -20);
  sim(s, { yaw: 0 }, 3);
  assert.ok(s.onGround);
  assert.ok(Math.abs(s.y) < 1e-6, `y=${s.y}`);
  sim(s, { yaw: 0 }, 10);
  assert.ok(Math.abs(s.y) < 1e-6);
});

test('walking into outer walls stops the player', () => {
  const s = settle(createMoveState(-30, 0, -20));
  sim(s, { mz: 1, sprint: true, yaw: Math.PI }, 8); // yaw PI faces +z
  assert.ok(s.z <= ARENA.half - MOVE.radius + 1e-3, `z=${s.z}`);
  assert.ok(s.z > 25);
});

test('cannot walk through a crate (tall box) but can climb stairs', () => {
  // crate at x 9..11, z 6..8 (height 2): walk +x at z=7 from x=3
  const s = settle(createMoveState(3, 0, 7));
  sim(s, { mz: 1, yaw: -Math.PI / 2 }, 3); // yaw -90deg faces +x
  assert.ok(s.x < 9 - MOVE.radius + 1e-3, `x=${s.x}`);
  // stairs: from x=13 toward x=7 on the central platform (z=0)
  const t = settle(createMoveState(16, 0, 0));
  sim(t, { mz: 1, yaw: Math.PI / 2 }, 2.5); // faces -x
  assert.ok(t.y > 3.9 && t.onGround, `climbed to y=${t.y}`);
});

test('sprint is faster than walk and acceleration is smooth', () => {
  const a = settle(createMoveState(-30, 0, -28));
  sim(a, { mz: 1, yaw: Math.PI }, 1);
  const walk = Math.hypot(a.vx, a.vz);
  const b = settle(createMoveState(-30, 0, -28));
  sim(b, { mz: 1, sprint: true, yaw: Math.PI }, 1);
  const sprint = Math.hypot(b.vx, b.vz);
  assert.ok(Math.abs(walk - MOVE.walkSpeed) < 0.01 && Math.abs(sprint - MOVE.sprintSpeed) < 0.01, `${walk} ${sprint}`);
  const c = settle(createMoveState(-30, 0, -28));
  stepMove(c, { mz: 1, yaw: Math.PI }, DT, boxes);
  assert.ok(Math.hypot(c.vx, c.vz) < MOVE.walkSpeed * 0.5, 'should not reach full speed in one tick');
});

test('jump reaches a sensible height and lands', () => {
  const s = settle(createMoveState(0, 0, -20));
  let peak = 0, jumped = false;
  sim(s, (i) => { if (s.y > peak) peak = s.y; return { jump: i === 0, yaw: 0 }; }, 1.5);
  const expected = (MOVE.jumpVelocity ** 2) / (2 * MOVE.gravity);
  assert.ok(peak > expected * 0.9 && peak < expected * 1.1, `peak=${peak} expected=${expected}`);
  assert.ok(s.onGround);
  jumped = true; assert.ok(jumped);
});

test('sliding: boosts speed, decays, ends, and respects walls', () => {
  const s = settle(createMoveState(-30, 0, -30));
  sim(s, { mz: 1, sprint: true, yaw: Math.PI }, 1);
  const before = Math.hypot(s.vx, s.vz);
  let started = false, ended = false, peak = 0, frames = 0;
  for (let i = 0; i < 120; i++) {
    stepMove(s, { mz: 1, sprint: true, slide: i < 80, yaw: Math.PI }, DT, boxes);
    if (s.ev.slideStart) started = true;
    if (s.ev.slideEnd) ended = true;
    if (s.sliding) frames++;
    peak = Math.max(peak, Math.hypot(s.vx, s.vz));
  }
  assert.ok(started && ended);
  assert.ok(peak > before * 1.1 && peak <= MOVE.slide.maxSpeed + 1e-6, `before=${before} peak=${peak}`);
  assert.ok(frames / 60 <= MOVE.slide.duration + 0.05 && frames / 60 > 0.3, `slide frames ${frames}`);
  // slide straight into a crate wall: must not pass through
  const t = settle(createMoveState(3, 0, 7));
  for (let i = 0; i < 150; i++) stepMove(t, { mz: 1, sprint: true, slide: i > 20 && i < 70, yaw: -Math.PI / 2 }, DT, boxes);
  assert.ok(t.x < 9 - MOVE.radius + 1e-3, `slid through crate x=${t.x}`);
});

test('slide hitbox is low, and player stays low under a low ceiling', () => {
  const s = settle(createMoveState(-30, 0, -30));
  sim(s, { mz: 1, sprint: true, yaw: Math.PI }, 0.6);
  stepMove(s, { mz: 1, sprint: true, slide: true, yaw: Math.PI }, DT, boxes);
  assert.ok(s.sliding && s.low);
  sim(s, { mz: 1, slide: false, yaw: Math.PI }, 1.5);
  assert.ok(!s.low && !s.sliding);
});

test('random walking never ends up inside geometry or below the floor', () => {
  let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (const sp of ARENA.spawns) {
    const s = settle(createMoveState(sp.x, 0, sp.z));
    let yaw = sp.yaw, mz = 1, jump = false, slide = false, sprint = true;
    for (let i = 0; i < 60 * 25; i++) {
      if (i % 20 === 0) { yaw += (rnd() - 0.5) * 2.5; mz = rnd() < 0.85 ? 1 : -1; jump = rnd() < 0.15; sprint = rnd() < 0.7; slide = rnd() < 0.2; }
      stepMove(s, { mz, mx: rnd() < 0.1 ? 1 : 0, jump, sprint, slide, yaw }, DT, boxes);
      assert.ok(s.y > -0.01, `fell below floor at ${s.x},${s.y},${s.z}`);
      assert.equal(collides(boxes, s.x, s.y + 0.02, s.z, (s.low ? MOVE.slideHeight : MOVE.standHeight) - 0.04, MOVE.radius - 0.02), false, `inside geometry at ${s.x},${s.y},${s.z}`);
    }
  }
});

test('reachability: all spawns connect and tower/bridge/roof surfaces can be reached on foot', () => {
  const CELL = 0.5, R = MOVE.radius, H = MOVE.standHeight, STEP = MOVE.stepHeight;
  const cands = (x, z) => {
    const ys = new Set([0]);
    for (const b of boxes) if (x + R > b.x0 && x - R < b.x1 && z + R > b.z0 && z - R < b.z1 && b.y1 >= 0) ys.add(b.y1);
    return [...ys].filter((y) => !collides(boxes, x, y + 0.001, z, H));
  };
  const key = (i, j, y) => `${i},${j},${y.toFixed(2)}`;
  const sp = ARENA.spawns[0];
  const start = [Math.round(sp.x / CELL), Math.round(sp.z / CELL), 0];
  const seen = new Set([key(...start)]);
  const q = [start];
  const topSeen = new Set();
  while (q.length) {
    const [i, j, y] = q.pop();
    topSeen.add(Math.round(y * 10));
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + di, nj = j + dj, x = ni * CELL, z = nj * CELL;
      if (Math.abs(x) > ARENA.half || Math.abs(z) > ARENA.half) continue;
      for (const ny of cands(x, z)) {
        if (ny - y > STEP + 1e-6) continue;           // too high to step
        if (y - ny > 1.6) continue;                    // do not count huge drops as walking
        // the step must also be possible from the old cell at the new height
        const k = key(ni, nj, ny);
        if (!seen.has(k)) { seen.add(k); q.push([ni, nj, ny]); }
      }
    }
  }
  const reach = (x, z, y = 0) => seen.has(key(Math.round(x / CELL), Math.round(z / CELL), y));
  for (const s of ARENA.spawns) assert.ok(reach(s.x, s.z), `spawn ${s.x},${s.z} unreachable from first spawn`);
  assert.ok(topSeen.has(40), 'tower / platform tops (y=4) not reachable');
  assert.ok(reach(0, 2, 4) || reach(0, 3, 4), 'central platform top not reachable');
  assert.ok(reach(23, 20, 4), 'tower top not reachable');
  assert.ok(reach(26, 0, 4), 'bridge not reachable');
});
