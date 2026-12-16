// Building footprints are flat [x0, z0, x1, z1, ...] rings in metres, x east
// and z south of the centre of the square. These tests are shared by movement,
// navigation, darts and the camera, so they stay free of rendering code.

export function prepare(points, extra = {}) {
  const p = Float32Array.from(points);
  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity,
    x = 0,
    z = 0,
    twiceArea = 0;
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const px = p[i * 2],
      pz = p[i * 2 + 1],
      qx = p[((i + 1) % n) * 2],
      qz = p[((i + 1) % n) * 2 + 1];
    minX = Math.min(minX, px);
    maxX = Math.max(maxX, px);
    minZ = Math.min(minZ, pz);
    maxZ = Math.max(maxZ, pz);
    x += px;
    z += pz;
    twiceArea += px * qz - qx * pz;
  }
  return {
    ...extra,
    p,
    n,
    minX,
    maxX,
    minZ,
    maxZ,
    x: x / n,
    z: z / n,
    area: Math.abs(twiceArea) / 2,
  };
}

export function contains(b, x, z) {
  if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return false;
  let inside = false;
  for (let i = 0, j = b.n - 1; i < b.n; j = i++) {
    const ax = b.p[i * 2],
      az = b.p[i * 2 + 1],
      bx = b.p[j * 2],
      bz = b.p[j * 2 + 1];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax)
      inside = !inside;
  }
  return inside;
}

const nearest = { x: 0, z: 0, distance: 0 };
// The closest point on the outline. The returned object is reused between calls.
export function closest(b, x, z) {
  let best = Infinity;
  for (let i = 0, j = b.n - 1; i < b.n; j = i++) {
    const ax = b.p[j * 2],
      az = b.p[j * 2 + 1],
      dx = b.p[i * 2] - ax,
      dz = b.p[i * 2 + 1] - az;
    const length = dx * dx + dz * dz;
    const t = length
      ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / length))
      : 0;
    const cx = ax + dx * t,
      cz = az + dz * t,
      d = (x - cx) * (x - cx) + (z - cz) * (z - cz);
    if (d < best) {
      best = d;
      nearest.x = cx;
      nearest.z = cz;
    }
  }
  nearest.distance = Math.sqrt(best);
  return nearest;
}

// Distance from a point to the footprint; zero inside it.
export function distance(b, x, z) {
  return contains(b, x, z) ? 0 : closest(b, x, z).distance;
}

// True when a disc of radius r at the point touches the footprint.
export function near(b, x, z, r) {
  if (
    x < b.minX - r ||
    x > b.maxX + r ||
    z < b.minZ - r ||
    z > b.maxZ + r
  )
    return false;
  return distance(b, x, z) < r;
}

// Fractions of the segment o→t at which it enters and leaves the footprint.
// Returns false when it stays outside. The result is reused between calls.
const span = { enter: 0, leave: 0 };
function clip(b, ox, oz, tx, tz) {
  if (
    Math.max(ox, tx) < b.minX ||
    Math.min(ox, tx) > b.maxX ||
    Math.max(oz, tz) < b.minZ ||
    Math.min(oz, tz) > b.maxZ
  )
    return false;
  const dx = tx - ox,
    dz = tz - oz;
  let enter = contains(b, ox, oz) ? 0 : Infinity,
    leave = contains(b, tx, tz) ? 1 : -Infinity;
  for (let i = 0, j = b.n - 1; i < b.n; j = i++) {
    const ax = b.p[j * 2],
      az = b.p[j * 2 + 1],
      ex = b.p[i * 2] - ax,
      ez = b.p[i * 2 + 1] - az;
    const cross = dx * ez - dz * ex;
    if (Math.abs(cross) < 1e-9) continue;
    const s = ((ax - ox) * ez - (az - oz) * ex) / cross,
      u = ((ax - ox) * dz - (az - oz) * dx) / cross;
    if (s < 0 || s > 1 || u < 0 || u > 1) continue;
    enter = Math.min(enter, s);
    leave = Math.max(leave, s);
  }
  if (enter === Infinity) return false;
  span.enter = enter;
  span.leave = Math.max(leave, enter);
  return true;
}

function pointToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax,
    dz = bz - az,
    length = dx * dx + dz * dz;
  const t = length
    ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / length))
    : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

// True when the segment a→b passes through the footprint, or within r of it.
export function crosses(b, ax, az, bx, bz, r = 0) {
  if (
    Math.max(ax, bx) < b.minX - r ||
    Math.min(ax, bx) > b.maxX + r ||
    Math.max(az, bz) < b.minZ - r ||
    Math.min(az, bz) > b.maxZ + r
  )
    return false;
  if (clip(b, ax, az, bx, bz)) return true;
  if (r <= 0) return false;
  // Two segments that do not cross are closest at one of their end points.
  for (let i = 0, j = b.n - 1; i < b.n; j = i++) {
    const ux = b.p[j * 2],
      uz = b.p[j * 2 + 1],
      vx = b.p[i * 2],
      vz = b.p[i * 2 + 1];
    if (
      pointToSegment(ux, uz, ax, az, bx, bz) < r ||
      pointToSegment(ax, az, ux, uz, vx, vz) < r ||
      pointToSegment(bx, bz, ux, uz, vx, vz) < r
    )
      return true;
  }
  return false;
}

// True when the building stands between an eye and what it looks at: the ray
// is below the roof somewhere along its pass over the footprint. `top` is the
// highest point including roofs, when known.
export function blocksSight(b, ox, oy, oz, tx, ty, tz) {
  if (!clip(b, ox, oz, tx, tz)) return false;
  const rise = ty - oy;
  return Math.min(oy + rise * span.enter, oy + rise * span.leave) < (b.top ?? b.h);
}
