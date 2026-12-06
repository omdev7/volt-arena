import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Minimal .env loader (no dependency). Real environment variables always win.
try {
  const envFile = path.join(ROOT, '.env');
  if (fs.existsSync(envFile)) {
    for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
      if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
} catch { /* ignore */ }

const int = (v, d, min = 1, max = 100000) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
};

const env = process.env.NODE_ENV || 'development';
const corsRaw = (process.env.CORS_ORIGINS || '').trim();

export const config = {
  env,
  isProd: env === 'production',
  port: int(process.env.PORT, 3000, 1, 65535),   // Render injects PORT
  host: process.env.HOST || '0.0.0.0',            // must be 0.0.0.0 on a host
  // same-origin by default; '*' in development; explicit list when set
  corsOrigins: corsRaw === '*' ? '*' : corsRaw ? corsRaw.split(',').map((s) => s.trim()).filter(Boolean) : env === 'production' ? false : '*',
  maxRooms: int(process.env.MAX_ROOMS, 50),
  maxPlayersPerRoom: int(process.env.MAX_PLAYERS_PER_ROOM, 8, 1, 16),
  roomEmptyTtlMs: int(process.env.ROOM_EMPTY_TTL_SEC, 60, 5, 3600) * 1000,
  reconnectGraceMs: int(process.env.RECONNECT_GRACE_SEC, 30, 5, 600) * 1000,
};
