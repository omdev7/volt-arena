// Socket.IO wiring. Every message is validated, rate limited and checked against the
// sender's room membership before it reaches the game logic.

import { MODES } from '../shared/config.js';
import { RateLimiter, sanitizeCode, sanitizeName, isNum } from './validate.js';

const reply = (ack, obj) => { if (typeof ack === 'function') ack(obj); };

export function attachSocket(io, rooms, opts = {}) {
  const log = opts.log || (() => {});
  const now = opts.now || Date.now;

  io.on('connection', (socket) => {
    const ctx = { room: null, player: null, limiter: new RateLimiter(220, 160, now) };

    const leaveRoom = (graceful) => {
      const { room, player } = ctx;
      if (room && player) {
        socket.leave(room.code);
        if (graceful) room.removePlayer(player.id);
        else if (player.socketId === socket.id) room.disconnect(player.id);
      }
      ctx.room = null; ctx.player = null;
    };

    // wrap a handler: rate limit + error isolation
    const on = (event, cost, fn) => {
      socket.on(event, (...args) => {
        if (!ctx.limiter.take(cost)) {
          if (ctx.limiter.violations > 400) { log(`kicking ${socket.id} for flooding`); socket.disconnect(true); }
          return;
        }
        try { fn(...args); } catch (e) { log(`handler ${event} failed: ${e && e.stack || e}`); reply(args[args.length - 1], { ok: false, error: 'server_error' }); }
      });
    };

    const bind = (room, player) => {
      ctx.room = room; ctx.player = player;
      socket.join(room.code);
    };

    on('room:create', 10, (data, ack) => {
      if (ctx.player) leaveRoom(true);
      const name = sanitizeName(data && data.name);
      const mode = data && MODES[data.mode] ? data.mode : 'ffa';
      const skill = data && ['easy', 'normal', 'hard'].includes(data.skill) ? data.skill : 'easy';
      let room, player;
      try {
        room = rooms.createRoom(mode, skill);
        player = room.addPlayer({ name, socketId: socket.id });
      } catch (e) { return reply(ack, { ok: false, error: e.code || 'server_error' }); }
      bind(room, player);
      reply(ack, { ok: true, ...room.joinPayload(player) });
    });

    on('room:join', 10, (data, ack) => {
      const code = sanitizeCode(data && data.code);
      if (!code) return reply(ack, { ok: false, error: 'bad_code' });
      const room = rooms.get(code);
      if (!room) return reply(ack, { ok: false, error: 'room_not_found' });
      if (ctx.player) leaveRoom(true);
      let player;
      try { player = room.addPlayer({ name: sanitizeName(data.name), socketId: socket.id }); }
      catch (e) { return reply(ack, { ok: false, error: e.code || 'server_error' }); }
      bind(room, player);
      reply(ack, { ok: true, ...room.joinPayload(player) });
    });

    // after a network drop the client proves who it was with the secret token it was given
    on('room:rejoin', 10, (data, ack) => {
      const code = sanitizeCode(data && data.code);
      const room = code && rooms.get(code);
      if (!room || typeof data.token !== 'string') return reply(ack, { ok: false, error: 'room_not_found' });
      const player = room.reconnect(data.token, socket.id);
      if (!player) return reply(ack, { ok: false, error: 'room_not_found' });
      bind(room, player);
      reply(ack, { ok: true, ...room.joinPayload(player) });
    });

    on('room:leave', 5, (ack) => { leaveRoom(true); reply(ack, { ok: true }); });

    on('room:setMode', 5, (data, ack) => {
      const { room, player } = ctx;
      if (!room || !player) return reply(ack, { ok: false, error: 'not_in_room' });
      if (room.hostId !== player.id) return reply(ack, { ok: false, error: 'not_host' });
      try { room.setMode(data && data.mode); reply(ack, { ok: true }); }
      catch (e) { reply(ack, { ok: false, error: e.code || 'server_error' }); }
    });

    on('room:restart', 5, (ack) => {
      const { room, player } = ctx;
      if (!room || !player) return reply(ack, { ok: false, error: 'not_in_room' });
      if (room.hostId !== player.id) return reply(ack, { ok: false, error: 'not_host' });
      room.startMatch(); reply(ack, { ok: true });
    });

    on('p:in', 1, (m) => { if (ctx.room && ctx.player) ctx.room.handleInput(ctx.player, m); });
    on('p:fire', 2, (m) => { if (ctx.room && ctx.player) ctx.room.handleFire(ctx.player, m); });
    on('p:reload', 3, () => { if (ctx.room && ctx.player) ctx.room.handleReload(ctx.player); });
    on('p:switch', 3, (m) => { if (ctx.room && ctx.player) ctx.room.handleSwitch(ctx.player, m); });

    on('net:ping', 2, (m, ack) => {
      if (ctx.room && ctx.player && m && isNum(m.rtt)) ctx.room.setPing(ctx.player, m.rtt);
      reply(ack, { t: now() });
    });

    socket.on('disconnect', () => leaveRoom(false));
  });
}
