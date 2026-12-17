// Practice arena: tall buildings, trampoline pads and a shooting range. Used by rooms in "Practice" mode.
// Same format as shared/arena.js, plus `pads` (trampolines) and `dummyHomes` (moving target positions).

export function buildPractice() {
  const boxes = [], seen = new Set(), pads = [];
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const add = (x0, y0, z0, x1, y1, z1, type) => {
    const a = [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)].map(r3);
    const key = a.join(',') + type; if (seen.has(key)) return; seen.add(key);
    boxes.push({ x0: a[0], y0: a[1], z0: a[2], x1: a[3], y1: a[4], z1: a[5], type });
  };
  const half = 40, E = 42;
  add(-E, -2, -E, E, 0, E, 'floor');
  add(-E, 0, -E, E, 30, -half, 'wall'); add(-E, 0, half, E, 30, E, 'wall');
  add(-E, 0, -half, -half, 30, half, 'wall'); add(half, 0, -half, E, 30, half, 'wall');

  // buildings (x0, z0, x1, z1, height)
  for (const [x0, z0, x1, z1, h] of [
    [-34, -8, -24, 2, 8], [-6, -6, 6, 6, 14], [12, -6, 22, 4, 9], [26, 10, 36, 20, 6],
    [-20, 14, -12, 24, 11], [10, 20, 18, 28, 16], [-38, 24, -30, 36, 24], [28, -36, 38, -26, 20],
  ]) add(x0, 0, z0, x1, h, z1, 'building');

  // trampoline pads: stand on one and you are thrown up (the server launches you)
  for (const [x0, z0, x1, z1, y] of [
    [-21.5, -3.7, -18.1, -0.3, 0], [7.5, -3, 10.9, 0.4, 0], [21.5, 13, 24.9, 16.4, 0], [-9.5, 17, -6.1, 20.4, 0],
    [5.5, 23, 8.9, 26.4, 0], [-3, 12, 0.4, 15.4, 0],
    [-31.5, -4, -28.1, -0.6, 8], [15, -2.5, 18.4, 0.9, 9], [29, 13, 32.4, 16.4, 6],
  ]) { add(x0, y, z0, x1, y + 0.3, z1, 'pad'); pads.push({ x0, z0, x1, z1, y1: y + 0.3 }); }

  // cover
  for (const [x0, z0, x1, z1, h, t] of [
    [-16, -14, -14, -12, 2, 'crate'], [-12, -16, -10, -14, 1.2, 'crate'], [8, -16, 18, -15, 3, 'wall'], [-28, 8, -27, 18, 3, 'wall'],
    [22, -14, 24, -12, 2, 'crate'], [-8, 30, 2, 31, 3, 'wall'], [30, -6, 32, -4, 2, 'crate'], [-24, -24, -22, -22, 2, 'crate'],
    [-18, -20.5, 18, -20, 1.1, 'cover'],                                   // range counter
  ]) add(x0, 0, z0, x1, h, z1, t);

  const spawns = [[-6, -17, 0], [0, -17, 0], [6, -17, 0], [30, 0], [-30, -20], [0, 34], [34, -14], [-36, 12]]
    .map(([x, z, yaw]) => ({ x, y: 0, z, yaw: yaw !== undefined ? yaw : Math.atan2(x, z) }));
  const botSpawns = [[24, -22], [-24, -28], [32, 24], [-24, 34], [10, 10], [-30, -10], [30, -20]]
    .map(([x, z]) => ({ x, y: 0, z, yaw: Math.atan2(x, z) }));
  const dummyHomes = [
    { x: -12, z: -30, y: 0, move: { amp: 3, speed: 0.9, phase: 0 } }, { x: -4, z: -30, y: 0, move: { amp: 3, speed: 1.1, phase: 1.5 } },
    { x: 4, z: -30, y: 0, move: { amp: 3, speed: 0.9, phase: 3 } }, { x: 12, z: -30, y: 0, move: { amp: 3, speed: 1.3, phase: 4.5 } },
    { x: -8, z: -36, y: 0, move: null }, { x: 8, z: -36, y: 0, move: null },
  ];
  return { id: 'practice', boxes, spawns, botSpawns, dummyHomes, pads, half };
}
export const PRACTICE = buildPractice();
