import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { Server } from 'socket.io';
import { config, ROOT } from './config.js';
import { RoomManager } from './roomManager.js';
import { attachSocket } from './socket.js';

const log = (...a) => console.log(new Date().toISOString(), ...a);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);                      // Render terminates HTTPS in front of us
app.use((req, res, next) => { res.setHeader('X-Content-Type-Options', 'nosniff'); next(); });

const server = http.createServer(app);
const io = new Server(server, {
  cors: config.corsOrigins ? { origin: config.corsOrigins } : undefined,
  pingInterval: 10000,                          // heartbeat: detects dead connections
  pingTimeout: 15000,
  maxHttpBufferSize: 20_000,                    // messages are tiny; reject anything big
  transports: ['websocket', 'polling'],
});

const transport = {
  toRoom: (code, ev, data) => io.to(code).emit(ev, data),
  toSocket: (id, ev, data) => io.to(id).emit(ev, data),
};
const rooms = new RoomManager(transport, {
  maxRooms: config.maxRooms, maxPlayersPerRoom: config.maxPlayersPerRoom,
  roomEmptyTtlMs: config.roomEmptyTtlMs, reconnectGraceMs: config.reconnectGraceMs,
});
attachSocket(io, rooms, { log });
rooms.start();

app.get('/healthz', (req, res) => {
  res.json({ status: 'ok', uptime: Math.round(process.uptime()), env: config.env, ...rooms.stats() });
});

const cache = config.isProd ? { maxAge: '1h' } : { maxAge: 0 };
app.use('/shared', express.static(path.join(ROOT, 'shared'), cache));
app.use('/vendor/three', express.static(path.join(ROOT, 'node_modules', 'three'), { maxAge: '7d' }));
app.use(express.static(path.join(ROOT, 'public'), cache));

server.listen(config.port, config.host, () => {
  log(`Volt Arena listening on http://${config.host}:${config.port} (${config.env})`);
});

// Render sends SIGTERM on redeploy/restart: tell players instead of silently dropping them
let closing = false;
function shutdown(signal) {
  if (closing) return;
  closing = true;
  log(`${signal} received, shutting down`);
  rooms.shutdown('The server is restarting. Rooms are lost - create a new one in a minute.');
  setTimeout(() => { io.close(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); }, 500);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (e) => log('unhandledRejection', e));
process.on('uncaughtException', (e) => log('uncaughtException', e));
