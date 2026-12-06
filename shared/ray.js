// Ray / AABB helpers shared by server (hit validation) and tests.
// Normal codes: 0:+x 1:-x 2:+y 3:-y 4:+z 5:-z, -1 = origin inside box.

export function rayAABB(ox, oy, oz, dx, dy, dz, x0, y0, z0, x1, y1, z1, maxT) {
  let tmin = 0, tmax = maxT, n = -1;
  const o = [ox, oy, oz], d = [dx, dy, dz], mn = [x0, y0, z0], mx = [x1, y1, z1];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < mn[a] || o[a] > mx[a]) return null;
      continue;
    }
    const inv = 1 / d[a];
    let t1 = (mn[a] - o[a]) * inv, t2 = (mx[a] - o[a]) * inv;
    const code = d[a] > 0 ? a * 2 + 1 : a * 2; // entering through the min face -> negative normal
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    if (t1 > tmin) { tmin = t1; n = code; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  return { t: tmin, n };
}

export function raycastWorld(boxes, ox, oy, oz, dx, dy, dz, maxT) {
  let best = null, bt = maxT;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const h = rayAABB(ox, oy, oz, dx, dy, dz, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1, bt);
    if (h && h.t < bt) { bt = h.t; best = h; }
  }
  return best;
}

export const NORMALS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
