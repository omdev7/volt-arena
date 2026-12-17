// Owns every GameRoom: creates rooms with unique codes, ticks them, and removes empty ones.
// Room state lives in memory only (free hosting has no database) - see README for limits.

import { GameRoom, RoomError } from './gameManager.js';
import { GAME } from '../shared/config.js';

// no 0/O/1/I so codes are easy to read out loud
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export class RoomManager {
  constructor(transport, opts = {}) {
    this.transport = transport;
    this.rooms = new Map();
    this.maxRooms = opts.maxRooms ?? 50;
    this.maxPlayersPerRoom = opts.maxPlayersPerRoom ?? 8;
    this.emptyTtlMs = opts.roomEmptyTtlMs ?? 60000;
    this.graceMs = opts.reconnectGraceMs ?? 30000;
    this.now = opts.now || Date.now;
    this.rng = opts.rng || Math.random;
    this.timer = null;
    this.lastTick = this.now();
  }

  makeCode() {
    for (let tries = 0; tries < 200; tries++) {
      let c = '';
      for (let i = 0; i < 5; i++) c += ALPHABET[Math.floor(this.rng() * ALPHABET.length)];
      if (!this.rooms.has(c)) return c;
    }
    throw new RoomError('no_code');
  }

  createRoom(modeId, skill) {
    if (this.rooms.size >= this.maxRooms) throw new RoomError('server_full');
    const code = this.makeCode();
    const room = new GameRoom(code, this.transport, {
      now: this.now, rng: this.rng, modeId, skill, maxPlayers: this.maxPlayersPerRoom, reconnectGraceMs: this.graceMs,
    });
    this.rooms.set(code, room);
    return room;
  }

  get(code) { return this.rooms.get(code) || null; }

  tickAll() {
    const t = this.now();
    const dt = Math.min(0.1, Math.max(0.001, (t - this.lastTick) / 1000));
    this.lastTick = t;
    for (const room of this.rooms.values()) {
      try { room.tick(dt); } catch (e) { console.error(`[room ${room.code}] tick error`, e); }
    }
  }

  // remove rooms nobody has been connected to for a while
  sweep() {
    const t = this.now();
    for (const [code, room] of this.rooms) {
      if (room.isEmpty() && room.emptySince !== null && t - room.emptySince > this.emptyTtlMs) {
        room.destroy();
        this.rooms.delete(code);
      }
    }
  }

  start() {
    if (this.timer) return;
    this.lastTick = this.now();
    let n = 0;
    this.timer = setInterval(() => {
      this.tickAll();
      if (++n % GAME.tickRate === 0) this.sweep();   // about once a second
    }, 1000 / GAME.tickRate);
  }

  stop() { if (this.timer) { clearInterval(this.timer); this.timer = null; } }

  stats() {
    let players = 0;
    for (const r of this.rooms.values()) players += r.connectedPlayers().length;
    return { rooms: this.rooms.size, players };
  }

  shutdown(message) {
    this.stop();
    for (const room of this.rooms.values()) room.broadcast('server:shutdown', { message });
  }
}
