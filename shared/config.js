// Central tuning file shared by server and client. Every gameplay number lives here.
// NOTE: the weapon/movement numbers are *inspired by* fast arena shooters. They are NOT
// verified RIVALS values - change them freely to taste.

export const GAME = {
  tickRate: 30,            // server simulation / snapshot rate (Hz)
  maxHealth: 100,
  respawnDelay: 3,         // seconds
  spawnProtection: 2,      // seconds of invulnerability after spawning
  matchDuration: 300,      // seconds
  matchEndDelay: 10,       // seconds the results screen is shown
  interpDelayMs: 100,      // client render delay for remote players
  rewindMaxMs: 250,        // max lag compensation on the server
  regen: { enabled: false, delay: 5, perSecond: 8 },
  fallKillY: -15,
  pad: { up: 26, cooldown: 0.7 },   // trampoline pads (practice arena): launch speed in m/s (about 12 m high)
  friendlyFire: false,
  eyeStand: 1.62,
  eyeLow: 0.8,
  headSize: 0.3,           // top 0.3m of the hitbox counts as a headshot
};

export const MODES = {
  ffa:  { label: 'Free For All',    teams: 0, maxPlayers: 8, scoreLimit: 25 },
  duel: { label: '1v1 Duel',        teams: 0, maxPlayers: 2, scoreLimit: 10 },
  tdm:  { label: 'Team Deathmatch', teams: 2, maxPlayers: 8, scoreLimit: 40 },
  duo:  { label: '2v2 Teams',       teams: 2, maxPlayers: 4, scoreLimit: 20 },
  practice: { label: 'Practice Arena (bots)', teams: 0, maxPlayers: 4, scoreLimit: 0, map: 'practice', bots: true, endless: true },
};
// practice-arena bots: count of fighting bots, damage multiplier, aim error (radians), reaction time (s),
// turn speed (rad/s), preferred distance, pause between bursts (s), view range, sprint when idle
export const BOT_SKILLS = {
  easy:   { count: 3, dmg: 0.45, err: 0.12, react: 0.9, turn: 2.2, keep: 16, pause: 1.6, range: 55, sprint: false },
  normal: { count: 5, dmg: 0.7, err: 0.06, react: 0.6, turn: 3.6, keep: 14, pause: 1.1, range: 65, sprint: true },
  hard:   { count: 7, dmg: 1.0, err: 0.03, react: 0.35, turn: 6, keep: 12, pause: 0.7, range: 75, sprint: true },
};
export const TEAM_COLORS = ['#ff5a4d', '#3d9bff'];

export const MOVE = {
  walkSpeed: 6.5,
  sprintSpeed: 9.6,
  groundAccel: 65,
  groundDecel: 55,
  airAccel: 26,
  airSpeed: 9.6,          // max speed you can *gain* along your wish direction in the air
  jumpVelocity: 8.6,
  gravity: 27,
  terminalVelocity: 45,
  coyoteTime: 0.09,
  jumpBuffer: 0.12,
  slideBuffer: 0.15,
  stepHeight: 0.55,
  radius: 0.4,
  standHeight: 1.8,
  slideHeight: 0.95,
  slide: {
    minStart: 6.0,         // need at least this horizontal speed to start a slide
    boost: 1.18,           // multiplier on max(current, sprint) speed
    maxSpeed: 13.5,
    friction: 8.5,         // m/s lost per second
    steer: 5,              // slight steering while sliding
    duration: 1.0,
    minTime: 0.3,
    minEnd: 4.5,
    cooldown: 0.35,
  },
  // server-side movement validation
  maxHorizontalSpeed: 17.5,
};

export const WEAPON_ORDER = ['smg', 'shotgun', 'sniper', 'rpg', 'grenade', 'melee'];

export const WEAPONS = {
  smg: {
    id: 'smg', name: 'SMG', type: 'hitscan', auto: true,
    damage: 12, rpm: 800, mag: 30, reserve: 120, reload: 1.7, reloadType: 'mag',
    pellets: 1, spread: 0.014, adsSpread: 0.006, headMult: 1.5, maxRange: 300,
    falloff: { start: 20, end: 60, min: 0.55 },
    switchTime: 0.3, recoil: { pitch: 0.55, yaw: 0.28, recovery: 10 }, adsZoom: 1.25,
    color: '#ffb347', tracer: '#ffd27a',
  },
  shotgun: {
    id: 'shotgun', name: 'Shotgun', type: 'hitscan', auto: false,
    damage: 9, rpm: 75, mag: 6, reserve: 36, reloadType: 'shell', reloadStart: 0.35, reloadPerShell: 0.45, reload: 0.45,
    pellets: 10, spread: 0.06, adsSpread: 0.045, headMult: 1.3, maxRange: 120,
    falloff: { start: 6, end: 26, min: 0.12 },
    switchTime: 0.4, recoil: { pitch: 4.2, yaw: 0.8, recovery: 8 }, adsZoom: 1.15,
    color: '#ff6a5c', tracer: '#ffb09a',
  },
  sniper: {
    id: 'sniper', name: 'Sniper', type: 'hitscan', auto: false, scoped: true,
    damage: 80, rpm: 50, mag: 5, reserve: 25, reload: 2.4, reloadType: 'mag',
    pellets: 1, spread: 0.035, adsSpread: 0, headMult: 1.8, maxRange: 500,
    falloff: null,
    switchTime: 0.5, recoil: { pitch: 5, yaw: 0.5, recovery: 6 }, adsZoom: 4,
    color: '#5ad7ff', tracer: '#a8ecff',
  },
  rpg: {
    id: 'rpg', name: 'RPG', type: 'projectile', auto: false,
    damage: 100, radius: 5.5, splashMin: 0.25, speed: 38, selfDamageMult: 0, lifetime: 6,
    launch: { up: 14, push: 6, radius: 4.5 },   // an explosion near the shooter launches them upward; no damage to self
    rpm: 45, mag: 1, reserve: 4, reload: 2.6, reloadType: 'mag',
    reserveRegen: { every: 12, max: 4 },
    pellets: 1, spread: 0.004, adsSpread: 0, headMult: 1, maxRange: 300,
    falloff: null,
    switchTime: 0.55, recoil: { pitch: 6, yaw: 1, recovery: 6 }, adsZoom: 1.2,
    color: '#b8ff5a', tracer: '#ffffff',
  },
  grenade: {
    id: 'grenade', name: 'Grenade', type: 'grenade', auto: false,
    damage: 90, radius: 5, splashMin: 0.2, speed: 17, fuse: 2.2, uses: 3,      // 3 per MATCH (kept across respawns)
    rpm: 40, mag: 3, reserve: 0, reload: 0, reloadType: 'mag', selfDamageMult: 0,
    launch: { up: 11, push: 5, radius: 3.5 },
    pellets: 1, spread: 0, adsSpread: 0, headMult: 1, maxRange: 0, falloff: null,
    switchTime: 0.4, recoil: { pitch: 0, yaw: 0, recovery: 6 }, adsZoom: 1,
    color: '#7bd88f', tracer: '#ffffff',
  },
  melee: {
    id: 'melee', name: 'Mallet', type: 'melee', auto: false,
    damage: 45, rpm: 70, mag: 1, reserve: 0, reload: 0, reloadType: 'mag', range: 2.8, arc: 0.35,
    launch: { up: 14, forward: 4 },                                             // every swing launches YOU upward
    pellets: 1, spread: 0, adsSpread: 0, headMult: 1, maxRange: 0, falloff: null,
    switchTime: 0.3, recoil: { pitch: 0, yaw: 0, recovery: 6 }, adsZoom: 1,
    color: '#ffd23f', tracer: '#ffffff',
  },
};

export function weaponBySlot(slot) { return WEAPONS[WEAPON_ORDER[slot]]; }

export function falloffMult(W, dist) {
  if (!W.falloff) return 1;
  const { start, end, min } = W.falloff;
  if (dist <= start) return 1;
  if (dist >= end) return min;
  return 1 - (1 - min) * ((dist - start) / (end - start));
}

// flag bits used in snapshots / input messages
export const F = { SLIDE: 1, LOW: 2, AIR: 4, SPRINT: 8, ADS: 16, ALIVE: 32, RELOAD: 64 };
