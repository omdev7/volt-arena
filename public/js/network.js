// Thin wrapper around socket.io: connection status, reconnection, session recovery, ping.
import { SERVER_URL } from './serverConfig.js';

export class Net {
  constructor() {
    this.socket = null;
    this.rtt = 0;
    this.connected = false;
    this.everConnected = false;
    this.h = {};                // custom callbacks: onStatus, onSessionLost, onRejoined, onShutdown
    this.pending = [];
  }

  // { code, token } - lets us rejoin after a network drop or a page reload (kept per browser tab)
  get session() { try { return JSON.parse(sessionStorage.getItem('volt-session') || 'null'); } catch { return null; } }
  set session(v) { try { if (v) sessionStorage.setItem('volt-session', JSON.stringify(v)); else sessionStorage.removeItem('volt-session'); } catch { /* ignore */ } }

  connect() {
    if (typeof io === 'undefined') { this.h.onStatus?.('offline', 'Could not load the network library. Is the server running?'); return; }
    const opts = { transports: ['websocket', 'polling'], reconnection: true, reconnectionDelay: 500, reconnectionDelayMax: 3000, timeout: 20000 };
    this.socket = SERVER_URL ? io(SERVER_URL, opts) : io(opts);
    const s = this.socket;
    for (const [ev, fn] of this.pending) s.on(ev, fn);
    this.pending = [];

    s.on('connect', () => {
      const wasConnected = this.everConnected;
      this.connected = true; this.everConnected = true;
      this.h.onStatus?.('on', 'Connected');
      if (this.session) {
        this.emit('room:rejoin', this.session, (r) => {
          if (r && r.ok) this.h.onRejoined?.(r); else { this.session = null; this.h.onSessionLost?.(); }
        });
      }
    });
    s.on('disconnect', (reason) => { this.connected = false; this.h.onStatus?.('off', reason === 'io server disconnect' ? 'Disconnected by server' : 'Connection lost - reconnecting…'); });
    s.on('connect_error', (err) => { this.connected = false; this.h.onStatus?.('off', this.everConnected ? 'Reconnecting…' : 'Waking the server (can take up to a minute)…'); });
    s.on('server:shutdown', (m) => this.h.onShutdown?.(m));
    setInterval(() => this.ping(), 2000);
    this.ping();
  }

  on(ev, fn) { if (this.socket) this.socket.on(ev, fn); else this.pending.push([ev, fn]); }
  emit(ev, data, ack) {
    if (!this.socket) return;
    if (typeof data === 'function') { ack = data; data = undefined; }
    if (ack) this.socket.timeout(20000).emit(ev, ...(data === undefined ? [] : [data]), (err, res) => ack(err ? { ok: false, error: 'timeout' } : res));
    else if (data === undefined) this.socket.emit(ev); else this.socket.emit(ev, data);
  }
  // fire-and-forget gameplay message: skipped when offline instead of queueing up stale input
  send(ev, data) { if (this.connected) this.socket.volatile.emit(ev, data); }

  ping() {
    if (!this.connected) return;
    const t = performance.now();
    this.socket.timeout(5000).emit('net:ping', { rtt: this.rtt }, (err) => { if (!err) { this.rtt = performance.now() - t; this.h.onPing?.(this.rtt); } });
  }
}
