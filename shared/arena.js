// The arena is a list of axis-aligned boxes. The SAME list is used for:
//   - rendering (client builds meshes from it)
//   - player collision (shared/movement.js, runs on client and is validated on the server)
//   - bullet / rocket line of sight (server raycasts)
// It is built from one quadrant and mirrored 4 ways, so neither side has an advantage.

export const ARENA_HALF = 32;   // inner half-size of the playable floor
export const WALL_H = 12;

export function buildArena() {
  const boxes = [];
  const seen = new Set();
  const r3 = (v) => Math.round(v * 1000) / 1000;

  const add = (x0, y0, z0, x1, y1, z1, type) => {
    const a = [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)].map(r3);
    const key = a.join(',') + type;
    if (seen.has(key)) return;
    seen.add(key);
    boxes.push({ x0: a[0], y0: a[1], z0: a[2], x1: a[3], y1: a[4], z1: a[5], type });
  };
  // run fn once per quadrant with a mirrored "add"
  const quad = (fn) => {
    for (const sx of [1, -1]) for (const sz of [1, -1]) {
      fn((x0, y0, z0, x1, y1, z1, t) => add(x0 * sx, y0, z0 * sz, x1 * sx, y1, z1 * sz, t));
    }
  };
  // stairs rising from `from` to `to` along axis, across [a0,a1], total height h in n steps
  const stairs = (put, axis, from, to, a0, a1, h, n) => {
    for (let k = 1; k <= n; k++) {
      const s0 = from + ((to - from) * (k - 1)) / n;
      const s1 = from + ((to - from) * k) / n;
      const top = (h * k) / n;
      if (axis === 'x') put(s0, 0, a0, s1, top, a1, 'stair');
      else put(a0, 0, s0, a1, top, s1, 'stair');
    }
  };

  // floor and outer walls
  const E = ARENA_HALF + 2;
  add(-E, -2, -E, E, 0, E, 'floor');
  add(-E, 0, -E, E, WALL_H, -ARENA_HALF, 'wall');
  add(-E, 0, ARENA_HALF, E, WALL_H, E, 'wall');
  add(-E, 0, -ARENA_HALF, -ARENA_HALF, WALL_H, ARENA_HALF, 'wall');
  add(ARENA_HALF, 0, -ARENA_HALF, E, WALL_H, ARENA_HALF, 'wall');

  // central platform, stairs from all four sides, cover on top
  add(-7, 0, -7, 7, 4, 7, 'platform');
  quad((p) => {
    stairs(p, 'x', 13, 7, -3, 3, 4, 10);
    stairs(p, 'z', 13, 7, -3, 3, 4, 10);
    p(5.6, 4, 5.6, 7, 5, 7, 'cover');
    p(2.4, 4, 3.4, 5.2, 5.2, 4.1, 'cover');
    p(3.4, 4, 2.4, 4.1, 5.2, 5.2, 'cover');
  });
  add(-1, 4, -1, 1, 7, 1, 'pillar');

  quad((p) => {
    // corner towers with one staircase each, rails and cover on top
    p(18, 0, 18, 28, 4, 28, 'tower');
    stairs(p, 'x', 12, 18, 19.5, 23.5, 4, 10);
    p(22, 4, 22, 24, 5.6, 24, 'crate');
    p(19.5, 4, 26.6, 24.5, 5.2, 27.2, 'cover');
    p(27.4, 4, 18, 28, 5, 28, 'rail');
    p(18, 4, 27.4, 28, 5, 28, 'rail');

    // long bridges linking the towers along the arena edges (walkable underneath)
    p(24.5, 3.5, -18, 27.5, 4, 18, 'bridge');
    p(24.5, 4, -18, 24.8, 5, 18, 'rail');
    p(27.2, 4, -18, 27.5, 5, 18, 'rail');
    p(-18, 3.5, 24.5, 18, 4, 27.5, 'bridge');
    p(-18, 4, 24.5, 18, 5, 24.8, 'rail');
    p(-18, 4, 27.2, 18, 5, 27.5, 'rail');
    p(25.4, 0, 8.6, 26.6, 3.5, 9.8, 'pillar');
    p(8.6, 0, 25.4, 9.8, 3.5, 26.6, 'pillar');
    p(25.4, 0, -0.6, 26.6, 3.5, 0.6, 'pillar');
    p(-0.6, 0, 25.4, 0.6, 3.5, 26.6, 'pillar');

    // bunker: enclosed room with two doors, a shoot-through window and a walkable roof
    p(16, 0, 3, 16.6, 3.2, 5.9, 'bunker');
    p(16, 0, 8.1, 16.6, 3.2, 10.4, 'bunker');
    p(16, 0, 9.8, 18.6, 3.2, 10.4, 'bunker');
    p(20.8, 0, 9.8, 23.4, 3.2, 10.4, 'bunker');
    p(22.8, 0, 3, 23.4, 3.2, 10.4, 'bunker');
    p(16, 0, 3, 19, 3.2, 3.6, 'bunker');
    p(20.6, 0, 3, 23.4, 3.2, 3.6, 'bunker');
    p(19, 0, 3, 20.6, 1, 3.6, 'bunker');
    p(19, 2, 3, 20.6, 3.2, 3.6, 'bunker');
    p(16, 3.2, 3, 23.4, 3.7, 10.4, 'bunker');
    p(19.2, 0, 5.2, 20.8, 1.4, 6.8, 'crate');

    // ground cover
    p(9, 0, 6, 11, 2, 8, 'crate');
    p(11, 0, 6, 13, 1.2, 8, 'crate');
    p(9, 0, 8, 11, 2, 10, 'crate');
    p(13.4, 0, 4.4, 14.6, 6, 5.6, 'pillar');
    p(9, 0, 13, 15, 3, 14, 'wall');
    p(19, 0, 13.5, 23, 1.3, 14.2, 'cover');
    p(9, 0, 15.5, 11.6, 2.6, 23.5, 'container');
  });

  // spawn points (feet position), all facing the centre
  const pts = [[29, 0], [-29, 0], [0, 29], [0, -29]];
  for (const sx of [1, -1]) for (const sz of [1, -1]) {
    pts.push([20 * sx, 16 * sz], [13 * sx, 17 * sz], [5 * sx, 12 * sz]);
  }
  const spawns = pts.map(([x, z]) => ({ x, y: 0, z, yaw: Math.atan2(x, z) }));

  return { id: 'arena', boxes, spawns, half: ARENA_HALF, pads: [] };
}

export const ARENA = buildArena();
