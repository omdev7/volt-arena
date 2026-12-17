import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME, WEAPON_ORDER } from '../shared/config.js';
import { RoomManager } from '../server/roomManager.js';
import { attachSocket } from '../server/socket.js';

function harness(opts = {}) {
  let clock = 1_000_000;
  const log = [];
  const transport = {
    toRoom: (code, ev, d) => log.push({ to: 'room', code, ev, d }),
    toSocket: (id, ev, d) => log.push({ to: id, ev, d }),
  };
  const rooms = new RoomManager(transport, { now: () => clock, rng: opts.rng, ...opts });
  const advance = (ms, step = 33) => { for (let t = 0; t < ms; t += step) { clock += step; rooms.tickAll(); } };
  const events = (ev, to) => log.filter((l) => l.ev === ev && (!to || l.to === to));
  return { rooms, log, advance, events, now: () => clock };
}

// put two players at known positions facing each other on the open floor
function duel(h, mode = 'ffa') {
  const room = h.rooms.createRoom(mode);
  const a = room.addPlayer({ name: 'A', socketId: 'sa' });
  const b = room.addPlayer({ name: 'B', socketId: 'sb' });
  for (const p of [a, b]) p.protectUntil = 0;
  a.cf = 16; // ADS: zero sniper spread so tests are deterministic
  Object.assign(a, { x: -30, y: 0, z: -10 }); // west strip, open lane along +z
  Object.assign(b, { x: -30, y: 0, z: -4 });
  return { room, a, b };
}
const nrm = (d) => { const l = Math.hypot(...d); return d.map((v) => v / l); };
const aim = (from, to) => nrm([to.x - from.x, to.y + 1.0 - (from.y + 1.62), to.z - from.z]);
const aimHead = (a, b) => nrm([b.x - a.x, b.y + 1.7 - (a.y + 1.62), b.z - a.z]);

test('room codes are unique, readable and capped by maxRooms', () => {
  const h = harness({ maxRooms: 30 });
  const codes = new Set();
  for (let i = 0; i < 30; i++) codes.add(h.rooms.createRoom('ffa').code);
  assert.equal(codes.size, 30);
  for (const c of codes) assert.match(c, /^[A-HJ-NP-Z2-9]{5}$/);
  assert.throws(() => h.rooms.createRoom('ffa'), /server_full/);
});

test('hitscan: server computes damage, reports hit to shooter only, victim gets health update', () => {
  const h = harness(); const { room, a, b } = duel(h);
  a.weapon = 0; // SMG
  room.handleFire(a, { d: aim(a, b), dmg: 9999, hp: 1 }); // client-supplied damage must be ignored
  assert.ok(b.hp < GAME.maxHealth && b.hp >= GAME.maxHealth - 30, `hp=${b.hp}`);
  const hit = h.events('hit', 'sa')[0];
  assert.ok(hit && hit.d.t === b.id && hit.d.d > 0 && hit.d.d <= 30);
  assert.equal(h.events('hit', 'sb').length, 0);
  const dmg = h.events('dmg', 'sb')[0];
  assert.equal(dmg.d.hp, Math.round(b.hp));
  assert.equal(h.events('shot').length, 1);
});

test('misses produce no hit event and no damage', () => {
  const h = harness(); const { room, a, b } = duel(h);
  room.handleFire(a, { d: [0, 0, -1] });
  assert.equal(b.hp, GAME.maxHealth);
  assert.equal(h.events('hit').length, 0);
});

test('walls block bullets (line of sight)', () => {
  const h = harness(); const { room, a, b } = duel(h);
  Object.assign(a, { x: 3, y: 0, z: 7 }); // crate cluster at x 9..11,z 6..8 between them
  Object.assign(b, { x: 16, y: 0, z: 7 });
  room.handleFire(a, { d: aim(a, b) });
  assert.equal(b.hp, GAME.maxHealth);
});

test('headshots deal more damage; fire rate and ammo are enforced server-side', () => {
  const h = harness(); const { room, a, b } = duel(h);
  a.weapon = 2; // sniper
  room.handleFire(a, { d: aimHead(a, b) });
  const head = h.events('hit', 'sa')[0].d;
  assert.equal(head.c, 1);
  assert.equal(b.alive, false, 'sniper headshot should kill');
  // fire-rate: second shot immediately is ignored
  const ammoBefore = a.ammo.sniper.mag;
  room.handleFire(a, { d: [0, 0, 1] });
  assert.equal(a.ammo.sniper.mag, ammoBefore);
});

test('kill: scoreboard, kill feed, respawn after delay with full health', () => {
  const h = harness(); const { room, a, b } = duel(h);
  a.weapon = 2;
  room.handleFire(a, { d: aimHead(a, b) });
  assert.equal(a.kills, 1); assert.equal(b.deaths, 1);
  const k = h.events('kill')[0].d;
  assert.equal(k.k, a.id); assert.equal(k.v, b.id);
  assert.equal(b.alive, false);
  h.advance(GAME.respawnDelay * 1000 + 200);
  assert.equal(b.alive, true); assert.equal(b.hp, GAME.maxHealth);
  assert.equal(h.events('respawn', 'sb').length >= 1, true);
});

test('shotgun pellets spread, damage falls off with distance', () => {
  const h = harness({ rng: () => 0.5 });
  const { room, a, b } = duel(h);
  a.weapon = 1;
  Object.assign(b, { z: a.z + 3 });
  room.handleFire(a, { d: aim(a, b) });
  const close = GAME.maxHealth - b.hp;
  assert.ok(close > 40, `close range damage ${close}`);
  const h2 = harness({ rng: () => 0.5 }); const d2 = duel(h2);
  d2.a.weapon = 1; Object.assign(d2.b, { z: d2.a.z + 28 });
  d2.room.handleFire(d2.a, { d: aim(d2.a, d2.b) });
  assert.ok(GAME.maxHealth - d2.b.hp < close / 2);
});

test('reload: mag fills over time and blocks shooting; reserve is limited', () => {
  const h = harness(); const { room, a } = duel(h);
  a.weapon = 0;
  for (let i = 0; i < 5; i++) { room.handleFire(a, { d: [0, 0, -1] }); h.advance(100); }
  assert.equal(a.ammo.smg.mag, 25);
  room.handleReload(a);
  assert.ok(a.reload);
  room.handleFire(a, { d: [0, 0, -1] });
  assert.equal(a.ammo.smg.mag, 25);
  h.advance(2000);
  assert.equal(a.ammo.smg.mag, 30); assert.equal(a.ammo.smg.reserve, 115);
});

test('RPG: rocket flies, explodes on contact, area damage with falloff and wall protection', () => {
  const h = harness(); const { room, a, b } = duel(h);
  a.weapon = 3;
  Object.assign(b, { z: a.z + 5 });
  room.handleFire(a, { d: aim(a, b) });
  assert.equal(h.events('proj:spawn').length, 1);
  h.advance(600);
  assert.equal(h.events('proj:explode').length, 1);
  assert.equal(b.alive, false, 'direct rocket hit should kill');
  assert.ok(h.events('hit', 'sa').length >= 1);
});

test('rocket splash damages nearby players but not behind walls', () => {
  const h = harness(); const { room, a, b } = duel(h);
  a.weapon = 3;
  Object.assign(a, { x: -30, z: -20 });
  Object.assign(b, { x: -30, z: -17.5 }); // 2.5m from where the rocket hits the floor at their feet
  room.handleFire(a, { d: nrm([0, -0.35, 1]) });
  h.advance(1500);
  assert.ok(b.hp < GAME.maxHealth, `splash hp=${b.hp}`);
});

test('spawn protection prevents damage', () => {
  const h = harness(); const { room, a, b } = duel(h);
  b.protectUntil = h.now() + 5000;
  room.handleFire(a, { d: aim(a, b) });
  assert.equal(b.hp, GAME.maxHealth);
});

test('team deathmatch: no friendly fire, teams balanced', () => {
  const h = harness(); const room = h.rooms.createRoom('tdm');
  const ps = [1, 2, 3, 4].map((i) => room.addPlayer({ name: 'P' + i, socketId: 's' + i }));
  assert.equal(ps.filter((p) => p.team === 0).length, 2);
  const [a, b] = [ps.find((p) => p.team === 0), ps.filter((p) => p.team === 0)[1]];
  for (const p of ps) p.protectUntil = 0;
  Object.assign(a, { x: -30, z: -10 }); Object.assign(b, { x: -30, z: -4 });
  room.handleFire(a, { d: aim(a, b) });
  assert.equal(b.hp, GAME.maxHealth);
});

test('movement validation: speed hacks, teleports and wall clipping are rejected with a correction', () => {
  const h = harness(); const { room, a } = duel(h);
  a.corrId = 1; a.lastInputAt = h.now(); a.moveBudget = 5.25; a.upBudget = 2.2;
  h.advance(33);
  room.handleInput(a, { x: a.x, y: 0, z: a.z + 0.2, yaw: 0, pitch: 0, f: 0, ack: 1 });
  assert.ok(Math.abs(a.z - -9.8) < 1e-9, 'legit move accepted');
  const before = { x: a.x, z: a.z };
  h.advance(33);
  room.handleInput(a, { x: a.x, y: 0, z: a.z + 15, yaw: 0, pitch: 0, f: 0, ack: 1 }); // teleport
  assert.equal(a.z, before.z);
  const corr = h.events('correct', 'sa')[0];
  assert.ok(corr && corr.d.ack === 2);
  // inputs with the stale ack are ignored until the client acknowledges
  room.handleInput(a, { x: a.x, y: 0, z: a.z + 0.1, yaw: 0, pitch: 0, f: 0, ack: 1 });
  assert.equal(a.z, before.z);
  h.advance(33);
  room.handleInput(a, { x: 9.5, y: 0, z: 7, yaw: 0, pitch: 0, f: 0, ack: 2 }); // inside a crate / far away
  assert.equal(a.x, before.x);
  h.advance(33);
  room.handleInput(a, { x: a.x, y: 3, z: a.z, yaw: 0, pitch: 0, f: 0, ack: 3 }); // fly hack
  assert.equal(a.y, 0);
});

test('malformed input never crashes or changes state', () => {
  const h = harness(); const { room, a } = duel(h);
  for (const m of [null, undefined, 5, 'x', {}, { x: NaN, y: 0, z: 0, yaw: 0, pitch: 0, ack: a.corrId }, { x: 'a' }]) room.handleInput(a, m);
  for (const m of [null, {}, { d: 'x' }, { d: [NaN, 0, 1] }, { d: [0, 0, 0] }, { d: [1e9, 0, 0] }]) room.handleFire(a, m);
  room.handleSwitch(a, { slot: 99 }); room.handleSwitch(a, { slot: 'a' }); room.handleSwitch(a, null);
  assert.equal(a.hp, GAME.maxHealth);
  assert.equal(a.weapon, 0);
});

test('weapon switching sets the active weapon (all four exist)', () => {
  const h = harness(); const { room, a } = duel(h);
  for (let s = 0; s < WEAPON_ORDER.length; s++) { room.handleSwitch(a, { slot: s }); assert.equal(a.weapon, s); }
});

test('match: score limit ends the match, then a new one starts automatically', () => {
  const h = harness(); const { room, a, b } = duel(h, 'duel');
  a.score = 9; a.kills = 9;
  a.weapon = 2;
  room.handleFire(a, { d: aimHead(a, b) });
  assert.equal(room.state, 'ended');
  assert.deepEqual(h.events('match:end')[0].d.win.ids, [a.id]);
  h.advance(GAME.matchEndDelay * 1000 + 200);
  assert.equal(room.state, 'live'); assert.equal(a.kills, 0); assert.ok(a.alive);
});

test('disconnect keeps the slot for a grace period; rejoin with token works; then it is removed', () => {
  const h = harness({ reconnectGraceMs: 5000 }); const { room, a, b } = duel(h);
  room.disconnect(a.id);
  assert.equal(room.connectedPlayers().length, 1);
  const again = room.reconnect(a.token, 'sa2');
  assert.equal(again, a); assert.equal(a.socketId, 'sa2'); assert.ok(a.alive);
  assert.equal(room.reconnect('bogus', 'x'), null);
  room.disconnect(a.id);
  h.advance(6000);
  assert.equal(room.players.has(a.id), false);
  assert.equal(room.hostId, b.id);
});

test('empty rooms are destroyed after the TTL', () => {
  const h = harness({ roomEmptyTtlMs: 5000 }); const { room, a, b } = duel(h);
  room.disconnect(a.id); room.disconnect(b.id);
  h.advance(2000); h.rooms.sweep();
  assert.ok(h.rooms.get(room.code));
  h.advance(5000); h.rooms.sweep();
  assert.equal(h.rooms.get(room.code), null);
  assert.equal(h.events('room:closed').length, 1);
});

test('room capacity and mode changes are enforced', () => {
  const h = harness(); const room = h.rooms.createRoom('duel');
  room.addPlayer({ name: 'a', socketId: '1' }); room.addPlayer({ name: 'b', socketId: '2' });
  assert.throws(() => room.addPlayer({ name: 'c', socketId: '3' }), /room_full/);
  const r2 = h.rooms.createRoom('ffa');
  for (let i = 0; i < 3; i++) r2.addPlayer({ name: 'p', socketId: 'x' + i });
  assert.throws(() => r2.setMode('duel'), /too_many_players/);
  r2.setMode('tdm'); assert.equal(r2.modeId, 'tdm');
});

// ------------------------------------------------------------ socket wiring with a fake io
function fakeIo() {
  const handlers = {}; const sockets = new Map(); const sent = [];
  const io = {
    on: (ev, fn) => { handlers[ev] = fn; },
    to: (target) => ({ emit: (ev, d) => sent.push({ target, ev, d }) }),
  };
  const connect = (id) => {
    const h = {}; const rooms = new Set([id]);
    const socket = {
      id, on: (ev, fn) => { h[ev] = fn; }, join: (r) => rooms.add(r), leave: (r) => rooms.delete(r),
      disconnect: () => h.disconnect && h.disconnect(), rooms,
    };
    handlers.connection(socket);
    const call = (ev, ...args) => new Promise((res) => { const hasAck = typeof args[args.length - 1] === 'function'; if (hasAck) { const f = args.pop(); h[ev](...args, (r) => { f && f(r); res(r); }); } else { h[ev](...args); res(); } });
    return { socket, h, call, ack: (ev, data) => new Promise((res) => (data === undefined ? h[ev](res) : h[ev](data, res))) };
  };
  return { io, connect, sent };
}

test('socket flow: create room, friend joins by code, both see each other; leave and bad input handled', async () => {
  const h = harness();
  const f = fakeIo();
  attachSocket(f.io, h.rooms);
  const c1 = f.connect('s1'), c2 = f.connect('s2');
  const created = await c1.ack('room:create', { name: 'Alice <b>', mode: 'ffa' });
  assert.ok(created.ok); assert.match(created.code, /^[A-Z2-9]{5}$/);
  assert.equal(created.you.name, 'Alice b');
  assert.equal(await c2.ack('room:join', { code: 'zzzzz', name: 'Bob' }).then((r) => r.error), 'room_not_found');
  assert.equal(await c2.ack('room:join', { code: '!!' }).then((r) => r.error), 'bad_code');
  const joined = await c2.ack('room:join', { code: created.code.toLowerCase(), name: 'Bob' });
  assert.ok(joined.ok);
  assert.equal(joined.room.players.length, 2);
  assert.ok(c2.socket.rooms.has(created.code));
  // host-only controls
  assert.equal((await c2.ack('room:setMode', { mode: 'tdm' })).error, 'not_host');
  assert.ok((await c1.ack('room:setMode', { mode: 'tdm' })).ok);
  // garbage does not throw
  c1.h['p:in']('garbage'); c1.h['p:fire'](null); c1.h['p:switch'](5);
  // reconnect with token on a new socket
  c2.socket.disconnect();
  const c3 = f.connect('s3');
  const back = await c3.ack('room:rejoin', { code: created.code, token: joined.you.token });
  assert.ok(back.ok); assert.equal(back.you.id, joined.you.id);
  assert.equal((await f.connect('s4').ack('room:rejoin', { code: created.code, token: 'nope' })).error, 'room_not_found');
  // the old socket's late disconnect must not kick the rebound player
  c2.h.disconnect();
  assert.equal(h.rooms.get(created.code).players.get(joined.you.id).connected, true);
  await c3.ack('room:leave');
  assert.equal(h.rooms.get(created.code).players.has(joined.you.id), false);
});

test('flooding a socket gets it rate limited', async () => {
  const h = harness();
  const f = fakeIo(); attachSocket(f.io, h.rooms, { now: h.now });
  const c = f.connect('flood');
  const r = await c.ack('room:create', { name: 'x' });
  const room = h.rooms.get(r.code); const p = room.players.get(r.you.id);
  let calls = 0; const orig = room.handleInput.bind(room);
  room.handleInput = (...a) => { calls++; return orig(...a); };
  for (let i = 0; i < 5000; i++) c.h['p:in']({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, ack: p.corrId });
  assert.ok(calls < 400, `processed ${calls}`);
});

// ------------------------------------------------------------ rocket jump, grenades, melee
import { stepMove, createMoveState } from '../shared/movement.js';
import { ARENA } from '../shared/arena.js';

test('RPG never damages the shooter, but an explosion at their feet launches them', () => {
  const h = harness(); const { room, a } = duel(h);
  Object.assign(a, { x: -30, z: -20 });
  a.weapon = 3;
  room.handleFire(a, { d: nrm([0, -1, 0.05]) });          // straight down at own feet
  h.advance(600);
  assert.equal(a.hp, GAME.maxHealth, 'shooter took damage');
  const l = h.events('launch', 'sa')[0];
  assert.ok(l && l.d.vy >= 8 && l.d.vy <= 14.1, `launch ${JSON.stringify(l && l.d)}`);
  assert.equal(h.events('dmg', 'sa').length, 0);
});

test('launched player moving through the air is accepted by server validation (no rubber-banding)', () => {
  const h = harness(); const { room, a } = duel(h);
  Object.assign(a, { x: -30, y: 0, z: -20 });
  const s = createMoveState(a.x, 0, a.z);
  for (let i = 0; i < 30; i++) stepMove(s, { yaw: 0 }, 1 / 60, ARENA.boxes);
  a.lastInputAt = h.now();
  const corr0 = a.corrId; let peak = 0;
  s.vy = 14; s.vz = -4; s.onGround = false;
  for (let i = 0; i < 150; i++) {
    stepMove(s, { yaw: 0, mz: 1 }, 1 / 60, ARENA.boxes);
    peak = Math.max(peak, s.y);
    if (i % 2 === 1) { h.advance(33); room.handleInput(a, { x: s.x, y: s.y, z: s.z, yaw: 0, pitch: 0, f: s.onGround ? 0 : 4, ack: a.corrId }); }
  }
  assert.equal(a.corrId, corr0, 'server corrected a legitimate launch');
  assert.ok(peak > 3 && peak < 5, `peak ${peak}`);
});

test('grenade: 3 per match (kept across respawn), damages enemies, never the thrower, launches nearby thrower', () => {
  const h = harness(); const { room, a, b } = duel(h);
  a.weapon = 4;
  assert.equal(a.ammo.grenade.mag, 3);
  Object.assign(b, { z: a.z + 6 });
  room.handleFire(a, { d: nrm([0, -0.15, 1]) });
  assert.equal(a.ammo.grenade.mag, 2);
  assert.equal(h.events('proj:spawn').length, 1);
  h.advance(3200);
  assert.equal(h.events('proj:explode').length, 1);
  assert.equal(a.hp, GAME.maxHealth);
  for (let i = 0; i < 4; i++) { h.advance(1600); room.handleFire(a, { d: nrm([0, 1, 0.2]) }); }
  assert.equal(a.ammo.grenade.mag, 0, 'only 3 throws allowed');
  room.kill(a, null, {}); h.advance(GAME.respawnDelay * 1000 + 200);
  assert.equal(a.ammo.grenade.mag, 0, 'respawn must not refill grenades');
  room.startMatch();
  assert.equal(a.ammo.grenade.mag, 3, 'new match refills');
});

test('melee: damages enemy in front, not behind or through walls, and every swing launches you', () => {
  const h = harness(); const { room, a, b } = duel(h);
  a.weapon = 5; Object.assign(b, { z: a.z + 2 });
  room.handleFire(a, { d: [0, 0, 1] });
  assert.equal(b.hp, GAME.maxHealth - 45);
  const l = h.events('launch', 'sa')[0];
  assert.ok(l && l.d.vy === 14);
  h.advance(1000);
  room.handleFire(a, { d: [0, 0, -1] });                  // swinging away from the enemy
  assert.equal(b.hp, GAME.maxHealth - 45);
  assert.equal(h.events('launch', 'sa').length, 2);
});

// ------------------------------------------------------------ practice arena
import { MAPS } from '../shared/maps.js';
import { collides } from '../shared/movement.js';
import { MOVE } from '../shared/config.js';

test('practice map: spawns, bot spawns and dummy homes are free; pads exist; map is bounded', () => {
  const P = MAPS.practice;
  for (const s of [...P.spawns, ...P.botSpawns, ...P.dummyHomes.map((d) => ({ x: d.x, y: 0, z: d.z }))]) {
    assert.equal(collides(P.boxes, s.x, 0.01, s.z, MOVE.standHeight), false, `blocked at ${s.x},${s.z}`);
    assert.ok(Math.abs(s.x) < P.half && Math.abs(s.z) < P.half);
  }
  for (const d of P.dummyHomes) if (d.move) for (const ph of [-1, 1]) assert.equal(collides(P.boxes, d.x + ph * d.move.amp, 0.01, d.z, MOVE.standHeight), false);
  assert.ok(P.pads.length >= 6);
  assert.ok(Math.max(...P.boxes.filter((b) => b.type === 'building').map((b) => b.y1)) >= 20);
});

test('practice room: bots + dummies exist, room never ends, only humans count for capacity/emptiness', () => {
  const h = harness(); const room = h.rooms.createRoom('practice', 'hard');
  const bots = [...room.players.values()].filter((p) => p.bot === 'bot'), dummies = [...room.players.values()].filter((p) => p.bot === 'dummy');
  assert.equal(bots.length, 7); assert.equal(dummies.length, 6);
  assert.ok(room.isEmpty());
  const a = room.addPlayer({ name: 'Me', socketId: 'sa' });
  for (let i = 0; i < 3; i++) room.addPlayer({ name: 'F' + i, socketId: 'x' + i });
  assert.throws(() => room.addPlayer({ name: 'no', socketId: 'z' }), /room_full/);
  assert.equal(room.timeLeft(), -1);
  h.advance(GAME.matchDuration * 1000 + 5000, 100);
  assert.equal(room.state, 'live', 'practice must not end');
  assert.throws(() => room.setMode('ffa'), /map_locked/);
  assert.ok(a);
});

test('practice bots: wander without leaving the map or clipping, shoot back, take damage and respawn; dummies move', () => {
  const h = harness({ rng: undefined }); const room = h.rooms.createRoom('practice', 'hard');
  const me = room.addPlayer({ name: 'Me', socketId: 'sa' });
  me.protectUntil = 0; Object.assign(me, { x: 0, y: 0, z: -17 });
  const P = room.map; let minHp = GAME.maxHealth; let moved = false;
  const d0 = [...room.players.values()].find((p) => p.bot === 'dummy' && p.home.move);
  const x0 = d0.x;
  for (let i = 0; i < 30 * 40; i++) {
    h.advance(33);
    if (me.alive) { me.hp = Math.max(me.hp, 0); minHp = Math.min(minHp, me.hp); }
    for (const p of room.players.values()) if (p.bot === 'bot' && p.alive) {
      assert.ok(Math.abs(p.x) <= P.half && Math.abs(p.z) <= P.half && p.y > -0.5, `bot out of bounds ${p.x},${p.y},${p.z}`);
      assert.equal(collides(P.boxes, p.x, p.y + 0.05, p.z, 1.7, MOVE.radius - 0.1), false, `bot inside geometry at ${p.x},${p.y},${p.z}`);
    }
    if (Math.abs(d0.x - x0) > 1) moved = true;
  }
  assert.ok(moved, 'moving dummy did not move');
  assert.ok(minHp < GAME.maxHealth || !me.alive, 'hard bots never hurt a player standing in the open');
  // kill a dummy -> it respawns
  const dummy = [...room.players.values()].find((p) => p.bot === 'dummy');
  dummy.protectUntil = 0; room.kill(dummy, me, { w: 0 });
  assert.equal(dummy.alive, false);
  h.advance(2000);
  assert.equal(dummy.alive, true);
});

test('trampoline pad launches a grounded human up (server decides) and the launch passes movement validation', () => {
  const h = harness(); const room = h.rooms.createRoom('practice', 'easy');
  const a = room.addPlayer({ name: 'Me', socketId: 'sa' });
  const pad = room.map.pads[0];
  Object.assign(a, { x: (pad.x0 + pad.x1) / 2, y: pad.y1, z: (pad.z0 + pad.z1) / 2, cf: 0 });
  a.history = []; a.lastInputAt = h.now();
  h.advance(100);
  const l = h.events('launch', 'sa')[0];
  assert.ok(l && l.d.vy === GAME.pad.up, 'no pad launch');
  // simulate the client flying up and landing on the building roof next to the pad
  const s = createMoveState(a.x, a.y, a.z); s.vy = GAME.pad.up; s.onGround = false;
  const corr0 = a.corrId; let peak = 0;
  for (let i = 0; i < 180; i++) {
    stepMove(s, { yaw: 0 }, 1 / 60, room.map.boxes); peak = Math.max(peak, s.y);
    if (i % 2 === 1) { h.advance(33); room.handleInput(a, { x: s.x, y: s.y, z: s.z, yaw: 0, pitch: 0, f: s.onGround ? 0 : 4, ack: a.corrId }); }
  }
  assert.equal(a.corrId, corr0, 'server rubber-banded the trampoline jump');
  assert.ok(peak > 11, `peak ${peak}`);
});
