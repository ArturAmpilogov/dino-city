import * as T from "three";
import { prepare, contains, near } from "./footprint.js";

// Street furniture: lane markings, kerbs, benches, bins and street lamps.
// Placement is pure and deterministic so it can be tested in Node;
// furnishStreets() turns it into four draw calls, none of which cast shadows.

// PLAY_RADIUS in city.js (165) plus a margin. Not imported, so this file loads
// in Node without the JSON import that city.js needs.
const REACH = 185;
const MAJOR = 9, // primary and secondary streets get markings and lamps
  KERBED = 7,
  KERB_WIDTH = 0.3,
  KERB_HEIGHT = 0.15,
  MARK_Y = 0.045,
  LAMP_LIMIT = 80,
  SCENE_X = 10, // the opening scene stays clear
  SCENE_Z = 10,
  SCENE_CLEAR = 14,
  // Lamps within these distances of the oval's outline or of the fountain
  // basins stand on the pedestrian square and get the ornate cluster.
  OVAL_REACH = 30,
  BASIN_REACH = 25,
  PATH = 5, // the forecourt path runs this far out from the basin's edge
  // Triangles per lamp (checked against the geometry in testing) and the
  // budget for all lamps, which leaves room for kerbs, benches and bins
  // under about 25k furniture triangles.
  ORNATE_TRIS = 640,
  MODERN_TRIS = 150,
  LAMP_TRIS = 20000;

// Centre of the fountain forecourt in front of the History Museum; basins
// within r of it are the square's.
const SQUARE = { x: 75, z: -60, r: 60 };

// The paved oval in the middle of the square, as plazaGeometry() in city.js.
const OVAL = {
  x: -5.5,
  z: 7.3,
  ax: 0.7 / Math.hypot(0.7, 0.71),
  az: 0.71 / Math.hypot(0.7, 0.71),
  halfWidth: 19,
  straight: 38,
};

export function inOval(x, z, margin = 0) {
  const dx = x - OVAL.x,
    dz = z - OVAL.z;
  const along = dx * OVAL.ax + dz * OVAL.az,
    side = dx * OVAL.az - dz * OVAL.ax;
  const end = Math.max(-OVAL.straight, Math.min(OVAL.straight, along));
  return Math.hypot(along - end, side) < OVAL.halfWidth + margin;
}

// Shared lookups: road segments, building and basin records.
function survey(data, reach) {
  const segments = [];
  data.roads.forEach((road, index) => {
    for (let i = 0; i + 3 < road.p.length; i += 2) {
      const ax = road.p[i],
        az = road.p[i + 1],
        bx = road.p[i + 2],
        bz = road.p[i + 3];
      const length = Math.hypot(bx - ax, bz - az);
      if (!length) continue;
      // Drop segments that stay wholly outside the reach.
      if (pointToSegment(0, 0, ax, az, bx, bz) > reach + 10) continue;
      segments.push({
        index,
        w: road.w,
        ax,
        az,
        bx,
        bz,
        dx: (bx - ax) / length,
        dz: (bz - az) / length,
        length,
      });
    }
  });
  const buildings = data.buildings
    .map((b) => prepare(b.p))
    .filter((b) => Math.hypot(b.x, b.z) < reach + 120);
  const basins = (data.water ?? []).map((ring) => prepare(ring));
  return { segments, buildings, basins, reach };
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

// True when the point is on the asphalt of a road (widened by margin).
// `skip` ignores one road; `dx, dz` ignores roads running the same way, so a
// street that continues as another way is not taken for a crossing.
function onRoad(s, x, z, margin, skip = -1, dx = 0, dz = 0) {
  for (const g of s.segments) {
    if (g.index === skip) continue;
    if ((dx || dz) && Math.abs(g.dx * dx + g.dz * dz) > 0.85) continue;
    if (pointToSegment(x, z, g.ax, g.az, g.bx, g.bz) < g.w / 2 + margin)
      return true;
  }
  return false;
}

function inBuilding(s, x, z, r = 0) {
  return s.buildings.some((b) => (r > 0 ? near(b, x, z, r) : contains(b, x, z)));
}

function inBasin(s, x, z, r = 0) {
  return s.basins.some((b) => (r > 0 ? near(b, x, z, r) : contains(b, x, z)));
}

// Walks a road's segments, calling visit(x, z, dx, dz, segment) every `step`
// metres, starting `first` metres in.
function walk(s, index, step, first, visit) {
  let carried = first;
  for (const g of s.segments) {
    if (g.index !== index) continue;
    let t = carried;
    for (; t < g.length; t += step)
      visit(g.ax + g.dx * t, g.az + g.dz * t, g.dx, g.dz, g);
    carried = t - g.length;
  }
}

const majorRoads = (data) =>
  data.roads.map((r, i) => (r.w >= MAJOR ? i : -1)).filter((i) => i >= 0);

// Zebra crossings where a major street meets another major street. Each is
// [x, z, dx, dz, width]: centre, road direction, road width.
export function zebraSites(data, reach = REACH, s = survey(data, reach)) {
  const out = [];
  for (const index of majorRoads(data)) {
    const road = data.roads[index],
      n = road.p.length;
    for (const [ex, ez, ix, iz] of [
      [road.p[0], road.p[1], road.p[2], road.p[3]],
      [road.p[n - 2], road.p[n - 1], road.p[n - 4], road.p[n - 3]],
    ]) {
      const length = Math.hypot(ix - ex, iz - ez);
      if (!length) continue;
      const dx = (ix - ex) / length,
        dz = (iz - ez) / length;
      // The widest crossing major street at this end, if any.
      let other = 0;
      for (const g of s.segments)
        if (
          g.index !== index &&
          g.w >= MAJOR &&
          Math.abs(g.dx * dx + g.dz * dz) < 0.85 &&
          pointToSegment(ex, ez, g.ax, g.az, g.bx, g.bz) < g.w / 2 + 1
        )
          other = Math.max(other, g.w);
      if (!other) continue;
      const back = other / 2 + 2.5;
      if (length < back + 4) continue;
      const x = ex + dx * back,
        z = ez + dz * back;
      if (
        Math.hypot(x, z) > s.reach ||
        inOval(x, z, 1) ||
        inBuilding(s, x, z, 1) ||
        onRoad(s, x, z, 0.5, index, dx, dz) ||
        out.some((o) => Math.hypot(o[0] - x, o[1] - z) < 8)
      )
        continue;
      out.push([x, z, dx, dz, road.w]);
    }
  }
  return out;
}

// Flat white quads for dashed lane lines and zebra stripes, as an array of
// [x0, z0, x1, z1, x2, z2, x3, z3] rectangles.
export function markingQuads(data, reach = REACH, s = survey(data, reach)) {
  const quads = [];
  const zebras = zebraSites(data, reach, s);
  const rect = (x, z, dx, dz, length, width) => {
    const hx = (dx * length) / 2,
      hz = (dz * length) / 2,
      wx = (-dz * width) / 2,
      wz = (dx * width) / 2;
    quads.push([
      x - hx - wx, z - hz - wz,
      x + hx - wx, z + hz - wz,
      x + hx + wx, z + hz + wz,
      x - hx + wx, z - hz + wz,
    ]);
  };
  for (const index of majorRoads(data)) {
    const w = data.roads[index].w;
    // Four lanes on the wide avenues, two on the rest.
    const lines = w >= 11 ? [-w / 4, 0, w / 4] : [0];
    walk(s, index, 9, 1.5, (x, z, dx, dz) => {
      if (
        Math.hypot(x, z) > s.reach ||
        inOval(x, z, 0.5) ||
        onRoad(s, x, z, 0.5, index, dx, dz) ||
        zebras.some((o) => Math.hypot(o[0] - x, o[1] - z) < 4)
      )
        return;
      for (const offset of lines) {
        const cx = x - dz * offset,
          cz = z + dx * offset;
        if (!inBuilding(s, cx, cz)) rect(cx, cz, dx, dz, 3, offset ? 0.12 : 0.15);
      }
    });
  }
  for (const [x, z, dx, dz, w] of zebras) {
    const bars = Math.floor((w - 1) / 1);
    for (let k = 0; k < bars; k++) {
      const offset = (k - (bars - 1) / 2) * 1;
      rect(x - dz * offset, z + dx * offset, dx, dz, 3, 0.5);
    }
  }
  return quads;
}

// Kerb runs along both edges of every road at least KERBED wide, as
// [ax, az, bx, bz, nx, nz]: inner edge points and the outward normal. Runs
// break where the kerb would cross another road, a building or the oval.
export function kerbRuns(data, reach = REACH, s = survey(data, reach)) {
  const runs = [],
    piece = 2;
  for (const g of s.segments) {
    if (g.w < KERBED) continue;
    for (const side of [1, -1]) {
      const nx = -g.dz * side,
        nz = g.dx * side,
        inner = g.w / 2,
        mid = inner + KERB_WIDTH / 2;
      const pieces = Math.max(1, Math.round(g.length / piece));
      let start = -1;
      for (let k = 0; k <= pieces; k++) {
        let keep = false;
        if (k < pieces) {
          const t = ((k + 0.5) / pieces) * g.length,
            x = g.ax + g.dx * t + nx * mid,
            z = g.az + g.dz * t + nz * mid;
          keep =
            Math.hypot(x, z) < s.reach &&
            !inOval(x, z, 0.3) &&
            !onRoad(s, x, z, 0.05) &&
            !inBuilding(s, x, z, 0.2) &&
            !inBasin(s, x, z);
        }
        if (keep && start < 0) start = k;
        if (!keep && start >= 0) {
          const t0 = (start / pieces) * g.length,
            t1 = (k / pieces) * g.length;
          runs.push([
            g.ax + g.dx * t0 + nx * inner,
            g.az + g.dz * t0 + nz * inner,
            g.ax + g.dx * t1 + nx * inner,
            g.az + g.dz * t1 + nz * inner,
            nx,
            nz,
          ]);
          start = -1;
        }
      }
    }
  }
  return runs;
}
// A small seeded generator, so furniture looks the same on every peer.
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clearOfTrees(data, x, z, r) {
  const trees = data.trees ?? [];
  for (let i = 0; i < trees.length; i += 2)
    if (Math.hypot(trees[i] - x, trees[i + 1] - z) < r) return false;
  return true;
}

// The basins of the singing fountains in front of the History Museum, not the
// small fountains elsewhere in the map.
function squareBasins(s) {
  return s.basins.filter(
    (b) => Math.hypot(b.x - SQUARE.x, b.z - SQUARE.z) < SQUARE.r,
  );
}

// The pedestrian square: the fountain forecourt and the pavements round the
// oval. Lamps here are the ornate cast-iron clusters; elsewhere plain poles.
export function onSquare(s, x, z) {
  return (
    inOval(x, z, OVAL_REACH) ||
    squareBasins(s).some((b) => near(b, x, z, BASIN_REACH))
  );
}

// The fountain forecourt: along each long side of the big basin, a path with
// ornate lamps and, between each pair of lamps, two benches facing the water
// with a bin between them. Returns { lamps, benches, bins }.
export function squareSites(data, reach = REACH, s = survey(data, reach)) {
  const lamps = [],
    benches = [],
    bins = [];
  const open = (x, z, r) =>
    Math.hypot(x, z) < s.reach &&
    !inOval(x, z, 1) &&
    !onRoad(s, x, z, r) &&
    !inBuilding(s, x, z, r + 1) &&
    !inBasin(s, x, z, PATH - 1.5) &&
    clearOfTrees(data, x, z, r + 0.5);
  for (const b of squareBasins(s)) {
    if (b.area < 400) continue;
    for (let i = 0; i < b.n; i++) {
      const j = (i + 1) % b.n,
        ax = b.p[i * 2],
        az = b.p[i * 2 + 1],
        length = Math.hypot(b.p[j * 2] - ax, b.p[j * 2 + 1] - az);
      // Short edges are the curls round the small basin: no room for a path.
      if (length < 12) continue;
      const dx = (b.p[j * 2] - ax) / length,
        dz = (b.p[j * 2 + 1] - az) / length;
      let nx = -dz,
        nz = dx;
      if (contains(b, ax + dx * length * 0.5 + nx, az + dz * length * 0.5 + nz))
        (nx = -nx), (nz = -nz);
      const at = (t) => [ax + dx * t + nx * PATH, az + dz * t + nz * PATH];
      const count = Math.max(1, Math.round(length / 16)),
        step = length / count;
      for (let k = 0; k < count; k++) {
        const [x, z] = at((k + 0.5) * step);
        if (open(x, z, 0.5) && !lamps.some((o) => Math.hypot(o[0] - x, o[1] - z) < 8))
          lamps.push([x, z, Math.atan2(-dz, dx), 1]);
      }
      // A sitter looks back across the path at the water: local +z is -n.
      const yaw = Math.atan2(-nx, -nz);
      const seat = (t) => {
        const [x, z] = at(t);
        if (open(x, z, 1)) benches.push([x, z, yaw]);
      };
      for (let k = 1; k < count; k++) {
        const [x, z] = at(k * step);
        seat(k * step - 2.6);
        seat(k * step + 2.6);
        if (open(x, z, 0.5)) bins.push([x, z]);
      }
      // A side too short for two lamps still gets a bench either side of its lamp.
      if (count === 1)
        for (const t of [step / 2 - 4.5, step / 2 + 4.5]) if (t > 2 && t < length - 2) seat(t);
    }
  }
  return { lamps, benches, bins };
}

// Lamps: the forecourt's, then both sides of the major streets, as
// [x, z, yaw, ornate]. Local -z of a lamp points at its street, so a single
// arm reaches over the asphalt; ornate means a five-globe cast-iron cluster.
export function lampSites(
  data,
  reach = REACH,
  s = survey(data, reach),
  square = squareSites(data, reach, s),
) {
  const fixed = square.lamps;
  const candidates = (spacing) => {
    const out = [];
    for (const index of majorRoads(data)) {
      const w = data.roads[index].w;
      walk(s, index, spacing, spacing / 2, (x, z, dx, dz) => {
        for (const side of [1, -1]) {
          const lx = x - dz * side * (w / 2 + 1),
            lz = z + dx * side * (w / 2 + 1);
          if (
            Math.hypot(lx, lz) > s.reach ||
            Math.hypot(lx - SCENE_X, lz - SCENE_Z) < SCENE_CLEAR ||
            inOval(lx, lz, 1) ||
            onRoad(s, lx, lz, 0.5) ||
            inBuilding(s, lx, lz, 2) ||
            inBasin(s, lx, lz, 1) ||
            out.some((o) => Math.hypot(o[0] - lx, o[1] - lz) < spacing * 0.4) ||
            fixed.some((o) => Math.hypot(o[0] - lx, o[1] - lz) < 8) ||
            !clearOfTrees(data, lx, lz, 1.5)
          )
            continue;
          const yaw = Math.atan2(-dz, dx) + (side > 0 ? 0 : Math.PI);
          out.push([lx, lz, yaw, onSquare(s, lx, lz) ? 1 : 0]);
        }
      });
    }
    return out;
  };
  const cost = (list) =>
    list.reduce((n, l) => n + (l[3] ? ORNATE_TRIS : MODERN_TRIS), 0);
  // Widen the street spacing until the lamps fit the count and triangle budgets.
  let spacing = 25,
    sites = candidates(spacing);
  while (
    fixed.length + sites.length > LAMP_LIMIT ||
    cost(fixed) + cost(sites) > LAMP_TRIS
  )
    sites = candidates((spacing += 2));
  return [...fixed, ...sites];
}

// Benches: the forecourt rows, then along long green strips (the boulevard
// south-west of the square), facing the middle of the strip. [x, z, yaw].
export function benchSites(
  data,
  reach = REACH,
  s = survey(data, reach),
  square = squareSites(data, reach, s),
) {
  const out = [...square.benches];
  for (const ring of data.green ?? []) {
    if (ring.length !== 8) continue;
    // A long four-sided strip: pick its long sides.
    const p = [];
    for (let i = 0; i < 8; i += 2) p.push([ring[i], ring[i + 1]]);
    const side = (i) =>
      Math.hypot(p[(i + 1) % 4][0] - p[i][0], p[(i + 1) % 4][1] - p[i][1]);
    const long = side(0) > side(1) ? [0, 2] : [1, 3];
    if (side(long[0]) < 3 * side(long[0] + 1)) continue;
    const cx = (p[0][0] + p[1][0] + p[2][0] + p[3][0]) / 4,
      cz = (p[0][1] + p[1][1] + p[2][1] + p[3][1]) / 4;
    const record = prepare(ring);
    for (const i of long) {
      const [ax, az] = p[i],
        [bx, bz] = p[(i + 1) % 4],
        length = Math.hypot(bx - ax, bz - az),
        dx = (bx - ax) / length,
        dz = (bz - az) / length;
      // Inward normal, toward the middle of the strip.
      let nx = -dz,
        nz = dx;
      if ((cx - ax) * nx + (cz - az) * nz < 0) (nx = -nx), (nz = -nz);
      for (let t = 9; t < length - 4; t += 18) {
        const x = ax + dx * t + nx * 3,
          z = az + dz * t + nz * 3;
        if (
          Math.hypot(x, z) > s.reach ||
          !contains(record, x, z) ||
          onRoad(s, x, z, 0.5) ||
          inBuilding(s, x, z, 1) ||
          inBasin(s, x, z, 1) ||
          !clearOfTrees(data, x, z, 1.6)
        )
          continue;
        // Local +z of a bench is the way a sitter faces.
        out.push([x, z, Math.atan2(nx, nz)]);
      }
    }
  }
  return out;
}

// Bins: the forecourt's, plus one at the end of every other strip bench.
export function binSites(benches, square) {
  const out = [...square.bins];
  benches.forEach(([x, z, yaw], i) => {
    if (i < square.benches.length || i % 2) return;
    out.push([x + Math.cos(yaw) * 1.3, z - Math.sin(yaw) * 1.3]);
  });
  return out;
}

// Everything placed at once, sharing one survey.
export function furnitureSites(data, reach = REACH) {
  const s = survey(data, reach),
    square = squareSites(data, reach, s),
    benches = benchSites(data, reach, s, square);
  return {
    zebras: zebraSites(data, reach, s),
    markings: markingQuads(data, reach, s),
    kerbs: kerbRuns(data, reach, s),
    lamps: lampSites(data, reach, s, square),
    benches,
    bins: binSites(benches, square),
  };
}

// Material cells: furniture meshes carry a uv that picks one texel of small
// lookup textures, so one material serves iron, zinc and lit glass.
const IRON = 0,
  ZINC = 1,
  GLASS = 2,
  LENS = 3,
  CELLS = 4;

// Collects indexed triangles with a colour and material cell per vertex.
// Parts are written in local space and placed by the current matrix. Winding
// follows the given normals, so callers need not think about it.
function mesher() {
  const position = [],
    normal = [],
    color = [],
    uv = [],
    index = [];
  const c = new T.Color(),
    p = new T.Vector3(),
    n = new T.Vector3(),
    m = new T.Matrix4(),
    nm = new T.Matrix3();
  let cell = 0;
  const vertex = (x, y, z, nx, ny, nz) => {
    p.set(x, y, z).applyMatrix4(m);
    n.set(nx, ny, nz).applyMatrix3(nm).normalize();
    position.push(p.x, p.y, p.z);
    normal.push(n.x, n.y, n.z);
    color.push(c.r, c.g, c.b);
    uv.push((cell + 0.5) / CELLS, 0.5);
    return position.length / 3 - 1;
  };
  // Drops slivers (the poles of a lathe) and faces each triangle the way its
  // vertex normals point.
  const tri = (a, b, d) => {
    const P = position,
      ux = P[b * 3] - P[a * 3],
      uy = P[b * 3 + 1] - P[a * 3 + 1],
      uz = P[b * 3 + 2] - P[a * 3 + 2],
      vx = P[d * 3] - P[a * 3],
      vy = P[d * 3 + 1] - P[a * 3 + 1],
      vz = P[d * 3 + 2] - P[a * 3 + 2];
    const cx = uy * vz - uz * vy,
      cy = uz * vx - ux * vz,
      cz = ux * vy - uy * vx;
    if (cx * cx + cy * cy + cz * cz < 1e-12) return;
    const N = normal,
      s =
        cx * (N[a * 3] + N[b * 3] + N[d * 3]) +
        cy * (N[a * 3 + 1] + N[b * 3 + 1] + N[d * 3 + 1]) +
        cz * (N[a * 3 + 2] + N[b * 3 + 2] + N[d * 3 + 2]);
    if (s < 0) index.push(a, d, b);
    else index.push(a, b, d);
  };
  // Joins two rings of equal length into a band of quads.
  const band = (lower, upper, closed) => {
    const k = lower.length;
    for (let i = 0; i < (closed ? k : k - 1); i++) {
      const j = (i + 1) % k;
      tri(lower[i], lower[j], upper[j]);
      tri(lower[i], upper[j], upper[i]);
    }
  };
  const out = {
    place(matrix) {
      m.copy(matrix);
      nm.getNormalMatrix(m);
      return out;
    },
    paint(tone, k = IRON) {
      c.set(tone);
      cell = k;
      return out;
    },
    quad(a, b, cc, d, nrm) {
      const v = [a, b, cc, d].map((q) => vertex(q[0], q[1], q[2], ...nrm));
      tri(v[0], v[1], v[2]);
      tri(v[0], v[2], v[3]);
      return out;
    },
    // A box from its centre and size; `open` leaves out the unseen bottom.
    box(x, y, z, sx, sy, sz, open = true) {
      const hx = sx / 2,
        hy = sy / 2,
        hz = sz / 2;
      const q = (pts, nrm) =>
        out.quad(...pts.map(([a, b, d]) => [x + a * hx, y + b * hy, z + d * hz]), nrm);
      q([[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]], [0, 1, 0]);
      if (!open) q([[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]], [0, -1, 0]);
      q([[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], [0, 0, 1]);
      q([[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1]], [0, 0, -1]);
      q([[1, -1, -1], [1, -1, 1], [1, 1, 1], [1, 1, -1]], [1, 0, 0]);
      q([[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]], [-1, 0, 0]);
      return out;
    },
    // A surface of revolution round local y from [radius, y] pairs, bottom to
    // top. Normals are smooth along the profile; a repeated point makes a
    // crisp edge, as the mouldings of cast iron have.
    lathe(profile, sides) {
      let lower = null;
      profile.forEach(([r, y], i) => {
        const prev = profile[i - 1],
          next = profile[i + 1];
        let nr = 0,
          ny = 0;
        const add = (a, b) => {
          const er = b[0] - a[0],
            ey = b[1] - a[1],
            l = Math.hypot(er, ey);
          if (l) (nr += ey / l), (ny -= er / l);
        };
        const creaseBefore = prev && prev[0] === r && prev[1] === y,
          creaseAfter = next && next[0] === r && next[1] === y;
        if (prev && !creaseBefore && !creaseAfter) add(prev, [r, y]);
        if (next && !creaseAfter) add([r, y], next);
        if (creaseAfter && prev) add(prev, [r, y]);
        const length = Math.hypot(nr, ny),
          l = length === 0 ? 1 : length;
        const ring = [];
        for (let k = 0; k < sides; k++) {
          const a = (k / sides) * Math.PI * 2,
            sa = Math.sin(a),
            ca = Math.cos(a);
          ring.push(vertex(r * sa, y, r * ca, (nr / l) * sa, ny / l, (nr / l) * ca));
        }
        if (lower && !creaseBefore) band(lower, ring, true);
        lower = ring;
      });
      return out;
    },
    // A tapering shaft with `ribs` flutes, faceted so the flutes catch light.
    fluted(y0, r0, y1, r1, ribs, depth) {
      const faces = ribs * 2;
      const at = (k, r, y) => {
        const a = (k / faces) * Math.PI * 2,
          f = k % 2 ? 1 - depth : 1;
        return [r * f * Math.sin(a), y, r * f * Math.cos(a)];
      };
      for (let k = 0; k < faces; k++) {
        const a = at(k, r0, y0),
          b = at(k + 1, r0, y0),
          cc = at(k + 1, r1, y1),
          d = at(k, r1, y1);
        // Outward face normal: across the face, tilted by the taper.
        const ex = b[0] - a[0],
          ez = b[2] - a[2],
          el = Math.hypot(ex, ez),
          tilt = (r0 - r1) / (y1 - y0);
        out.quad(a, b, cc, d, [ez / el, tilt, -ex / el]);
      }
      return out;
    },
    // A round tube along a curve drawn in the local x-y plane: [x, y, radius].
    tube(points, sides) {
      let lower = null;
      points.forEach(([x, y, r], i) => {
        const a = points[Math.max(0, i - 1)],
          b = points[Math.min(points.length - 1, i + 1)];
        const tl = Math.hypot(b[0] - a[0], b[1] - a[1]),
          nx = -(b[1] - a[1]) / tl,
          ny = (b[0] - a[0]) / tl;
        const ring = [];
        for (let k = 0; k < sides; k++) {
          const t = (k / sides) * Math.PI * 2,
            u = Math.cos(t),
            w = Math.sin(t);
          ring.push(vertex(x + r * u * nx, y + r * u * ny, r * w, u * nx, u * ny, w));
        }
        if (lower) band(lower, ring, true);
        lower = ring;
      });
      return out;
    },
    triangles: () => index.length / 3,
    build(colours = true) {
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(position, 3));
      g.setAttribute("normal", new T.Float32BufferAttribute(normal, 3));
      if (colours) {
        g.setAttribute("color", new T.Float32BufferAttribute(color, 3));
        g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
      }
      g.setIndex(index);
      g.computeBoundingSphere();
      return g;
    },
  };
  return out.place(new T.Matrix4());
}

const BLACK_IRON = 0x141617,
  OPAL = 0xf7f1e6;

// The cast-iron cluster of Republic Square, about 5.4 m: a moulded base, a
// fluted post, a capital with four swan-neck arms and five opal globes.
export function ornateLampGeometry() {
  const out = mesher().paint(BLACK_IRON, IRON);
  out.lathe(
    [
      [0.27, 0], [0.27, 0.11], [0.27, 0.11], [0.22, 0.16], [0.18, 0.42],
      [0.21, 0.6], [0.21, 0.6], [0.13, 0.8], [0.1, 1.04], [0.13, 1.1],
      [0.13, 1.1], [0.085, 1.17],
    ],
    9,
  );
  out.fluted(1.17, 0.085, 4.25, 0.062, 8, 0.14);
  out.lathe(
    [
      [0.062, 4.25], [0.1, 4.31], [0.1, 4.37], [0.068, 4.43], [0.068, 4.6],
      [0.11, 4.66], [0.055, 4.88],
    ],
    7,
  );
  const globe = (x, y, z) => {
    out.place(new T.Matrix4().makeTranslation(x, y, z)).paint(OPAL, GLASS);
    out.lathe(
      [[0.055, 0], [0.15, 0.05], [0.19, 0.17], [0.15, 0.31], [0, 0.37]],
      7,
    );
  };
  const arm = new T.Matrix4();
  for (let k = 0; k < 4; k++) {
    // Each arm dips out of the capital and curls up into a cup.
    out.place(arm.makeRotationY((k * Math.PI) / 2)).paint(BLACK_IRON, IRON);
    out.tube(
      [
        [0.03, 4.53, 0.03], [0.26, 4.47, 0.027], [0.52, 4.55, 0.026],
        [0.63, 4.74, 0.028], [0.63, 4.86, 0.05],
      ],
      4,
    );
    globe(0.63 * Math.sin((k * Math.PI) / 2), 4.86, 0.63 * Math.cos((k * Math.PI) / 2));
  }
  globe(0, 4.88, 0);
  return out;
}

// A plain galvanised street pole, about 8.5 m, with one arm reaching over the
// street along local -z and a flat LED head.
export function modernLampGeometry() {
  const out = mesher().paint(0x8d9398, ZINC);
  out.lathe([[0.17, 0], [0.17, 0.04], [0.17, 0.04], [0.1, 0.075]], 8);
  out.lathe([[0.1, 0.075], [0.058, 8.1], [0.045, 8.3], [0, 8.32]], 10);
  // Service hatch near the foot, a touch darker.
  out.paint(0x7c8287, ZINC).box(0, 0.85, 0.09, 0.08, 0.32, 0.03);
  const toRoad = new T.Matrix4().makeRotationY(Math.PI / 2);
  out.place(toRoad).paint(0x8d9398, ZINC);
  out.tube(
    [
      [0, 7.95, 0.045], [0.04, 8.28, 0.042], [0.32, 8.52, 0.04],
      [0.9, 8.63, 0.037], [1.5, 8.66, 0.035],
    ],
    6,
  );
  // The head: a slim housing tipped up a few degrees, the lens underneath.
  const head = toRoad
    .clone()
    .multiply(new T.Matrix4().makeTranslation(1.78, 8.64, 0))
    .multiply(new T.Matrix4().makeRotationZ(0.06));
  out.place(head).paint(0x7f858a, ZINC).box(0, 0.03, 0, 0.72, 0.09, 0.3);
  out.paint(0xf4f2ec, LENS).quad(
    [-0.33, -0.016, -0.13], [0.33, -0.016, -0.13],
    [0.33, -0.016, 0.13], [-0.33, -0.016, 0.13],
    [0, -1, 0],
  );
  return out;
}

function markingGeometry(quads) {
  const out = mesher();
  for (const q of quads)
    out.quad(
      [q[0], MARK_Y, q[1]],
      [q[2], MARK_Y, q[3]],
      [q[4], MARK_Y, q[5]],
      [q[6], MARK_Y, q[7]],
      [0, 1, 0],
    );
  return out.build(false);
}

// Kerbs, benches and bins share one vertex-coloured mesh: all are rough,
// non-metallic surfaces under one material.
function kerbGeometry(runs, benches, bins) {
  const out = mesher(),
    stone = 0xc9c4ba,
    face = 0xa9a49b;
  const h = KERB_HEIGHT;
  for (const [ax, az, bx, bz, nx, nz] of runs) {
    const ox = ax + nx * KERB_WIDTH,
      oz = az + nz * KERB_WIDTH,
      px = bx + nx * KERB_WIDTH,
      pz = bz + nz * KERB_WIDTH,
      dx = bx - ax,
      dz = bz - az,
      length = Math.hypot(dx, dz);
    out.paint(stone).quad([ax, h, az], [bx, h, bz], [px, h, pz], [ox, h, oz], [0, 1, 0]);
    // The face toward the road, and the low back toward the pavement.
    out.paint(face);
    out.quad([ax, 0, az], [bx, 0, bz], [bx, h, bz], [ax, h, az], [-nx, 0, -nz]);
    out.quad([ox, 0, oz], [px, 0, pz], [px, h, pz], [ox, h, oz], [nx, 0, nz]);
    const ex = dx / length,
      ez = dz / length;
    out.quad([ax, 0, az], [ox, 0, oz], [ox, h, oz], [ax, h, az], [-ex, 0, -ez]);
    out.quad([bx, 0, bz], [px, 0, pz], [px, h, pz], [bx, h, bz], [ex, 0, ez]);
  }
  const random = seeded(1931),
    wood = new T.Color(),
    m = new T.Matrix4(),
    tilt = new T.Matrix4();
  for (const [x, z, yaw] of benches) {
    // Local +z is the sitter's view; the back rest leans toward -z.
    const place = m.makeRotationY(yaw).setPosition(x, 0, z);
    out.place(place).paint(0x1b1d1d);
    for (const sx of [-0.8, 0.8]) {
      // Cast-iron end frame: front leg rising to the arm rest, a seat bearer,
      // the arm rest itself and a raked rear leg that carries the back.
      out.box(sx, 0.33, 0.2, 0.05, 0.66, 0.05);
      out.box(sx, 0.415, -0.02, 0.05, 0.04, 0.48);
      out.box(sx, 0.67, 0.0, 0.055, 0.035, 0.5);
      out.place(tilt.multiplyMatrices(place, new T.Matrix4().makeTranslation(sx, 0.42, -0.24)).multiply(new T.Matrix4().makeRotationX(-0.2)));
      out.box(0, 0, 0, 0.05, 0.86, 0.05);
      out.place(place);
    }
    // Weathered hardwood slats, each bench a slightly different brown.
    const shade = 0.85 + random() * 0.25;
    wood.setRGB(0.42 * shade, 0.25 * shade, 0.14 * shade, T.SRGBColorSpace);
    out.paint(wood.getHex(T.SRGBColorSpace));
    for (const sz of [-0.16, -0.05, 0.06, 0.17])
      out.box(0, 0.455, sz, 1.84, 0.035, 0.09);
    out.place(tilt.multiplyMatrices(place, new T.Matrix4().makeTranslation(0, 0.5, -0.27)).multiply(new T.Matrix4().makeRotationX(-0.2)));
    for (const sy of [0.12, 0.25, 0.38]) out.box(0, sy, 0, 1.84, 0.09, 0.03);
  }
  // Black litter bins: a tapered drum with a rolled rim and a dark mouth.
  for (const [x, z] of bins) {
    out.place(m.makeTranslation(x, 0, z)).paint(0x191b1b);
    out.lathe([[0.19, 0], [0.22, 0.74], [0.22, 0.74], [0.245, 0.78], [0.235, 0.82], [0.2, 0.8]], 10);
    out.paint(0x0b0c0c).lathe([[0.2, 0.8], [0, 0.72]], 10);
  }
  return out.build();
}

// One-row lookup textures for the lamp material cells.
function cells(rgb) {
  const data = new Uint8Array(CELLS * 4);
  rgb.forEach((v, i) => data.set([...v, 255], i * 4));
  const t = new T.DataTexture(data, CELLS, 1);
  t.magFilter = t.minFilter = T.NearestFilter;
  t.needsUpdate = true;
  return t;
}

export function furnishStreets(scene, data, options = {}) {
  // options.anisotropy is accepted for symmetry with buildCity; the furniture
  // is untextured, so it is not needed yet.
  const sites = furnitureSites(data, options.reach ?? REACH);

  const markings = new T.Mesh(
    markingGeometry(sites.markings),
    new T.MeshStandardMaterial({
      color: 0xe9e6dd,
      roughness: 0.8,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  markings.receiveShadow = true;
  scene.add(markings);

  const kerbs = new T.Mesh(
    kerbGeometry(sites.kerbs, sites.benches, sites.bins),
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
  );
  kerbs.receiveShadow = true;
  scene.add(kerbs);

  // Lamps of both kinds share one material: per cell, black iron is a satin
  // metal, zinc a brighter one, and the glass glows faintly so it reads as
  // opal glass by day. Roughness is in green, metalness in blue.
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    metalness: 1,
    roughnessMap: cells([[0, 120, 150], [0, 105, 200], [0, 70, 0], [0, 50, 0]]),
    emissive: 0xfff1d8,
    emissiveIntensity: 0.45,
    emissiveMap: cells([[0, 0, 0], [0, 0, 0], [255, 255, 255], [255, 255, 255]]),
  });
  material.metalnessMap = material.roughnessMap;
  const m = new T.Matrix4(),
    q = new T.Quaternion(),
    up = new T.Vector3(0, 1, 0),
    one = new T.Vector3(1, 1, 1),
    at = new T.Vector3();
  const group = (geometry, list) => {
    const mesh = new T.InstancedMesh(geometry, material, Math.max(1, list.length));
    list.forEach(([x, z, yaw], i) =>
      mesh.setMatrixAt(i, m.compose(at.set(x, 0, z), q.setFromAxisAngle(up, yaw), one)),
    );
    mesh.count = list.length;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    mesh.visible = list.length > 0;
    return mesh;
  };
  const ornate = group(
      ornateLampGeometry().build(),
      sites.lamps.filter((l) => l[3]),
    ),
    modern = group(
      modernLampGeometry().build(),
      sites.lamps.filter((l) => !l[3]),
    );
  const lamps = new T.Group();
  lamps.name = "lamps";
  lamps.add(ornate, modern);
  scene.add(lamps);

  return { lamps, markings, kerbs, sites };
}
