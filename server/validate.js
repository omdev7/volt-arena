// Small input-validation helpers. Everything from the network is untrusted.

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function sanitizeName(raw) {
  let s = typeof raw === 'string' ? raw : '';
  s = s.replace(/[\u0000-\u001f\u007f<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  return s || `Player${Math.floor(1000 + Math.random() * 9000)}`;
}

export function sanitizeCode(raw) {
  if (typeof raw !== 'string') return null;
  const c = raw.trim().toUpperCase();
  return /^[A-Z0-9]{4,8}$/.test(c) ? c : null;
}

export function vec3(a) {
  if (!Array.isArray(a) || a.length !== 3 || !a.every(isNum)) return null;
  return a;
}

// Token bucket: `take(cost)` returns false when the caller is sending too much.
export class RateLimiter {
  constructor(capacity = 200, refillPerSec = 150, now = Date.now) {
    this.capacity = capacity; this.refill = refillPerSec; this.now = now;
    this.tokens = capacity; this.last = now(); this.violations = 0;
  }
  take(cost = 1) {
    const t = this.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((t - this.last) / 1000) * this.refill);
    this.last = t;
    if (this.tokens >= cost) { this.tokens -= cost; return true; }
    this.violations++;
    return false;
  }
}
