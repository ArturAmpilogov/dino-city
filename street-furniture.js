import * as T from "three";
import { prepare, contains, near } from "./footprint.js";
import { PARK_BENCHES, PARK_LAMPS, inPark } from "./parks.js";
import { tidyLondonMap, nearSquare } from "./london-city.js";

// DC32 PARKS: London only. The map is tidied before any lookup (no
// carriageway, markings, kerbs or street lamps on the Queen's Walk or in
// the redrawn gardens); idempotent, and a no-op for Yerevan.
const LONDON_MAP =
  typeof location !== "undefined" && new URLSearchParams(location.search).get("map") === "london";
// DC35 PARKFIX: Paris drops every Yerevan-specific layout: the parks.js
// benches and lamps (they stood on the Trocadero ice rink), the park
// exclusions, Republic Square's oval and fountain forecourt, and the opening
// scene clearing. OSM-driven markings, kerbs, lamps and strip benches stay.
const PARIS_MAP =
  typeof location !== "undefined" && new URLSearchParams(location.search).get("map") === "paris";
const YEREVAN_PARK = !PARIS_MAP;
const parkAt = (x, z, margin) => YEREVAN_PARK && inPark(x, z, margin);

// Street furniture: lane markings, kerbs, benches, bins and street lamps.
// Placement is pure and deterministic so it can be tested in Node;
// furnishStreets() turns it into four draw calls, none of which cast shadows.

// PLAY_RADIUS in city.js (165) plus a margin. Not imported, so this file loads
// in Node without the JSON import that city.js needs.
const REACH = 185;
// PLAYER-17: kerbs and markings in squares of SECTOR metres, drawn out to
// these distances (a 15 cm kerb or a lane line is under a pixel beyond).
const SECTOR = 48,
  KERB_REACH = 120,
  MARK_REACH = 150;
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
  // PLAYER-22 LIGHTS: kept as layout weights so the lamp spacing does not
  // change; the candelabra's real near cost (about 3k) is drawn only for
  // lamps within LAMP_FAR_PIXELS of the camera, the rest use the far model.
  ORNATE_TRIS = 640,
  MODERN_TRIS = 150,
  LAMP_TRIS = 20000,
  // A lamp shorter than this on screen (CSS pixels) draws a coarse stand-in
  // with about a fifth of the triangles. Lamps outside the view are not drawn.
  LAMP_FAR_PIXELS = 45;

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
  if (PARIS_MAP) return false;
  const dx = x - OVAL.x,
    dz = z - OVAL.z;
  const along = dx * OVAL.ax + dz * OVAL.az,
    side = dx * OVAL.az - dz * OVAL.ax;
  const end = Math.max(-OVAL.straight, Math.min(OVAL.straight, along));
  return Math.hypot(along - end, side) < OVAL.halfWidth + margin;
}

// Shared lookups: road segments, building and basin records.
function survey(data, reach) {
  if (LONDON_MAP) tidyLondonMap(data);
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
  // PLAYER-18 PERF: uniform grids so the placement tests look only at
  // nearby segments and footprints (same answers as the full scans).
  const segGrid = grid(GRID_CELL);
  for (const g of segments) {
    const pad = g.w / 2 + GRID_PAD;
    segGrid.addBox(g, Math.min(g.ax, g.bx) - pad, Math.min(g.az, g.bz) - pad, Math.max(g.ax, g.bx) + pad, Math.max(g.az, g.bz) + pad);
  }
  const buildingGrid = grid(GRID_CELL);
  for (const b of buildings) buildingGrid.addBox(b, b.minX - GRID_PAD, b.minZ - GRID_PAD, b.maxX + GRID_PAD, b.maxZ + GRID_PAD);
  const byIndex = new Map();
  for (const g of segments) {
    if (!byIndex.has(g.index)) byIndex.set(g.index, []);
    byIndex.get(g.index).push(g);
  }
  return { segments, buildings, basins, reach, segGrid, buildingGrid, byIndex };
}

// PLAYER-18 PERF: a sparse uniform grid of items by bounding box. Items keep
// their insertion order within a cell, so first-hit scans stay stable.
const GRID_CELL = 16,
  GRID_PAD = 6; // queries with a margin up to this use the grid
function grid(size) {
  const cells = new Map();
  const key = (i, j) => i * 73856093 + j;
  return {
    addBox(item, x0, z0, x1, z1) {
      for (let i = Math.floor(x0 / size); i <= Math.floor(x1 / size); i++)
        for (let j = Math.floor(z0 / size); j <= Math.floor(z1 / size); j++) {
          const k = key(i, j);
          let list = cells.get(k);
          if (!list) cells.set(k, (list = []));
          list.push(item);
        }
    },
    at(x, z) {
      return cells.get(key(Math.floor(x / size), Math.floor(z / size))) ?? EMPTY;
    },
  };
}
const EMPTY = [];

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
  for (const g of margin <= GRID_PAD ? s.segGrid.at(x, z) : s.segments) {
    if (g.index === skip) continue;
    if ((dx || dz) && Math.abs(g.dx * dx + g.dz * dz) > 0.85) continue;
    if (pointToSegment(x, z, g.ax, g.az, g.bx, g.bz) < g.w / 2 + margin)
      return true;
  }
  return false;
}

function inBuilding(s, x, z, r = 0) {
  return (r <= GRID_PAD ? s.buildingGrid.at(x, z) : s.buildings).some((b) => (r > 0 ? near(b, x, z, r) : contains(b, x, z)));
}

function inBasin(s, x, z, r = 0) {
  return s.basins.some((b) => (r > 0 ? near(b, x, z, r) : contains(b, x, z)));
}

// Walks a road's segments, calling visit(x, z, dx, dz, segment) every `step`
// metres, starting `first` metres in.
function walk(s, index, step, first, visit) {
  let carried = first;
  for (const g of s.byIndex.get(index) ?? EMPTY) {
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
        (LONDON_MAP && nearSquare(x, z)) ||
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

// PLAYER-18 PERF: trees bucketed in 8 m cells, once per data object.
const treeGrids = new WeakMap();
function clearOfTrees(data, x, z, r) {
  const trees = data.trees ?? [];
  let cells = treeGrids.get(trees);
  if (!cells) {
    cells = new Map();
    for (let i = 0; i < trees.length; i += 2) {
      const k = Math.floor(trees[i] / 8) * 73856093 + Math.floor(trees[i + 1] / 8);
      let list = cells.get(k);
      if (!list) cells.set(k, (list = []));
      list.push(trees[i], trees[i + 1]);
    }
    treeGrids.set(trees, cells);
  }
  const reach = Math.ceil(r / 8);
  const ci = Math.floor(x / 8),
    cj = Math.floor(z / 8);
  for (let i = ci - reach; i <= ci + reach; i++)
    for (let j = cj - reach; j <= cj + reach; j++) {
      const list = cells.get(i * 73856093 + j);
      if (!list) continue;
      for (let k = 0; k < list.length; k += 2) if (Math.hypot(list[k] - x, list[k + 1] - z) < r) return false;
    }
  return true;
}

// The basins of the singing fountains in front of the History Museum, not the
// small fountains elsewhere in the map.
function squareBasins(s) {
  if (PARIS_MAP) return [];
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
            (!PARIS_MAP && Math.hypot(lx - SCENE_X, lz - SCENE_Z) < SCENE_CLEAR) ||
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
  // PLAYER-17 PARK: the parks' own lamps (modern, arm over the walk).
  const park = YEREVAN_PARK ? PARK_LAMPS.filter((l) => Math.hypot(l[0], l[1]) <= s.reach) : [];
  sites = sites.filter((l) => !parkAt(l[0], l[1], -2) && park.every((p) => Math.hypot(p[0] - l[0], p[1] - l[1]) > 6));
  return [...fixed, ...sites, ...park];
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
    if (parkAt(cx, cz)) continue; // laid out in parks.js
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
  if (YEREVAN_PARK) for (const bench of PARK_BENCHES) if (Math.hypot(bench[0], bench[1]) <= s.reach) out.push(bench);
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
  // PLAYER-22 LIGHTS: cool LED strings and the bright core of a lantern.
  LED = 4,
  CORE = 5,
  CELLS = 6;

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

// ---- PLAYER-22 LIGHTS BEGIN candelabra ----
// The square's festive lamps, after the owner's photos: antique bronze
// candelabra with scrolled arms, tapered hexagonal lanterns glowing gold
// round a brighter core, and the post wound in cool white LED strings.
const BRONZE = 0x86703c,
  BRONZE_DARK = 0x54452a,
  LANTERN = 0xc99a3a,
  LED_TONE = 0xdcecff;

// An LED string wound round a post: two interleaved helices of short lit
// beads standing just proud of a (tapering) shaft. y0..y1, radius r0..r1.
function ledCoil(out, y0, y1, r0, r1, pitch, beads, phase = 0) {
  out.paint(LED_TONE, LED);
  const turns = (y1 - y0) / pitch;
  for (const start of [0, 0.5]) {
    const n = Math.floor(turns * beads);
    for (let i = 0; i < n; i++) {
      const t0 = i / beads + start,
        t1 = t0 + 0.4 / beads,
        // Wobble in height so the wrap reads hand-wound, not striped.
        wob = Math.sin(i * 2.7 + start * 5 + phase) * pitch * 0.3 + Math.sin(i * 0.61 + phase) * pitch * 0.12;
      const pt = (t, dy) => {
        const y = y0 + (t / turns) * (y1 - y0) + wob + dy,
          r = r0 + ((y - y0) / (y1 - y0)) * (r1 - r0) + 0.014,
          a = t * Math.PI * 2 + phase;
        return [r * Math.sin(a), y, r * Math.cos(a)];
      };
      if (pt(t1, 0)[1] > y1) break;
      const am = (t0 + t1) * Math.PI + phase;
      out.quad(pt(t0, -0.012), pt(t1, -0.012), pt(t1, 0.012), pt(t0, 0.012), [Math.sin(am), 0, Math.cos(am)]);
    }
  }
}

// A tapered hexagonal lantern on its collar, local y up from the seat:
// gold glass round a bright core, slim corner bars, a stepped roof and
// finial. `sides` 6 near, 4 far; `ribs` adds the corner bars.
function lantern(out, matrix, k = 1, sides = 6, ribs = true) {
  const S = (pts) => pts.map(([r, y]) => [r * k, y * k]);
  out.place(matrix).paint(BRONZE, IRON);
  out.lathe(S([[0.03, -0.02], [0.075, 0.03], [0.06, 0.08], [0.098, 0.1], [0.098, 0.12]]), sides);
  // Saturated gold panes with a brighter band where the lamp burns.
  out.paint(LANTERN, GLASS).lathe(S([[0.09, 0.12], [0.106, 0.22]]), sides);
  out.paint(LANTERN, CORE).lathe(S([[0.106, 0.22], [0.106, 0.22], [0.118, 0.32], [0.118, 0.32]]), sides);
  out.paint(LANTERN, GLASS).lathe(S([[0.118, 0.32], [0.133, 0.44]]), sides);
  out.paint(BRONZE, IRON);
  out.lathe(S([[0.128, 0.44], [0.17, 0.46], [0.17, 0.48], [0.17, 0.48], [0.14, 0.53], [0.08, 0.63], [0.045, 0.68], [0.055, 0.71], [0.025, 0.75], [0.035, 0.78], [0, 0.86]]), sides);
  if (ribs) {
    // Slim bars on the glass's corners: the lathe puts a corner at local +z
    // turned by c, and the tube draws in x-y, so x is swung onto +z.
    const swing = new T.Matrix4().makeRotationY(-Math.PI / 2);
    for (let c = 0; c < sides; c++) {
      out.place(matrix.clone().multiply(new T.Matrix4().makeRotationY((c / sides) * Math.PI * 2)).multiply(swing));
      out.tube([[0.1 * k, 0.12 * k, 0.009 * k], [0.136 * k, 0.44 * k, 0.009 * k]], 3);
    }
  }
}
// The far stand-in: a lit square body under a pyramid roof.
function farLantern(out, matrix, k = 1) {
  out.place(matrix).paint(LANTERN, CORE);
  out.lathe([[0.1 * k, 0.1 * k], [0.1 * k, 0.1 * k], [0.14 * k, 0.44 * k], [0.14 * k, 0.44 * k]], 4);
  out.paint(BRONZE, IRON).lathe([[0.18 * k, 0.45 * k], [0.18 * k, 0.45 * k], [0, 0.82 * k]], 4);
}

// A C-scroll in the local x-y plane: from (x0, y0) along a curve that ends
// in a spiral curl of `turns` round (cx, cy).
function scroll(out, x0, y0, cx, cy, rad, turns, sign = 1, width = 0.016, n = 14) {
  const pts = [[x0, y0, width]];
  const a0 = Math.atan2(y0 - cy, x0 - cx);
  for (let i = 1; i <= n; i++) {
    const t = i / n,
      a = a0 + sign * t * turns * Math.PI * 2,
      r = rad * (1 - 0.72 * t);
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, width * (1 - 0.4 * t)]);
  }
  out.tube(pts, 4);
}

// The candelabra, about 6 m: moulded plinth, fluted post wound in LEDs, a
// capital with four scrolled arms, each with a lantern, and a taller
// lantern in the middle. About 3k triangles.
const ARM_X = 0.78,
  ARM_Y = 4.86,
  TOP_Y = 5.28;
export function ornateLampGeometry() {
  const out = mesher().paint(BRONZE_DARK, IRON);
  out.lathe(
    [
      [0.3, 0], [0.3, 0.12], [0.3, 0.12], [0.24, 0.18], [0.19, 0.5],
      [0.23, 0.66], [0.23, 0.66], [0.14, 0.86], [0.11, 1.1], [0.15, 1.16],
      [0.15, 1.16], [0.09, 1.24],
    ],
    8,
  );
  out.paint(BRONZE, IRON).fluted(1.24, 0.09, 4.05, 0.066, 8, 0.14);
  out.lathe(
    [
      [0.066, 4.05], [0.125, 4.12], [0.125, 4.2], [0.08, 4.27], [0.075, 4.48],
      [0.13, 4.55], [0.13, 4.6], [0.07, 4.7], [0.05, 5.0], [0.07, 5.08], [0.04, TOP_Y],
    ],
    8,
  );
  ledCoil(out, 1.3, 4.0, 0.09, 0.066, 0.085, 8);
  const turn = new T.Matrix4();
  for (let k = 0; k < 4; k++) {
    const yaw = (k * Math.PI) / 2 + Math.PI / 4;
    turn.makeRotationY(yaw);
    // The arm swoops out and down from the capital and turns up to a cup.
    out.place(turn).paint(BRONZE, IRON);
    out.tube(
      [
        [0.05, 4.58, 0.034], [0.28, 4.5, 0.031], [0.52, 4.55, 0.029],
        [0.7, 4.68, 0.028], [ARM_X, ARM_Y - 0.03, 0.03],
      ],
      5,
    );
    // Scrollwork: a big curl under the arm and a small one above it.
    scroll(out, 0.07, 4.25, 0.4, 4.42, 0.14, 1.1, 1);
    scroll(out, 0.1, 4.62, 0.3, 4.74, 0.09, 0.9, -1, 0.013, 10);
    scroll(out, ARM_X - 0.02, ARM_Y - 0.1, ARM_X - 0.16, ARM_Y - 0.22, 0.07, 0.9, -1, 0.012, 9);
    lantern(out, turn.clone().multiply(new T.Matrix4().makeTranslation(ARM_X, ARM_Y, 0)), 1);
  }
  lantern(out, new T.Matrix4().makeTranslation(0, TOP_Y, 0), 1.15);
  return out;
}

// The candelabra from afar (about 230 triangles): post, crossed arms, the
// LED wrap as lit bands and five square lanterns with roofs.
export function ornateLampFarGeometry() {
  const out = mesher().paint(BRONZE, IRON);
  out.lathe([[0.27, 0], [0.27, 0.6], [0.11, 1.15], [0.075, 4.1], [0.12, 4.55], [0.05, TOP_Y]], 4);
  out.paint(LED_TONE, LED);
  for (let i = 0; i < 9; i++) {
    const y = 1.35 + i * 0.3,
      r = 0.1 - i * 0.0025;
    out.lathe([[r, y], [r, y], [r, y + 0.13], [r, y + 0.13]], 4);
  }
  out.paint(BRONZE, IRON);
  const d = ARM_X / Math.SQRT2;
  for (const [sx, sz] of [[1, 1], [1, -1]])
    out.place(new T.Matrix4().makeRotationY(Math.atan2(sx, sz) + Math.PI / 2)).box(0, 4.62, 0, ARM_X * 2, 0.06, 0.06);
  for (const [x, z] of [[d, d], [d, -d], [-d, d], [-d, -d]])
    farLantern(out, new T.Matrix4().makeTranslation(x, ARM_Y, z).multiply(new T.Matrix4().makeRotationY(Math.PI / 4)), 1.15);
  farLantern(out, new T.Matrix4().makeTranslation(0, TOP_Y, 0).multiply(new T.Matrix4().makeRotationY(Math.PI / 4)), 1.3);
  return out;
}
// ---- PLAYER-22 LIGHTS END candelabra ----

// The galvanised pole from afar: a square shaft, the arm as a bar and the head.
export function modernLampFarGeometry() {
  const out = mesher().paint(0x8d9398, ZINC);
  out.lathe([[0.12, 0], [0.05, 8.3]], 4);
  // PLAYER-22 LIGHTS: the LED wrap as lit bands.
  out.paint(LED_TONE, LED);
  for (let i = 0; i < 5; i++) {
    const y = 1.3 + i * 0.64,
      r = 0.12 - (0.07 * y) / 8.3 + 0.012;
    out.lathe([[r, y], [r, y], [r, y + 0.3], [r, y + 0.3]], 4);
  }
  out.paint(0x8d9398, ZINC);
  const toRoad = new T.Matrix4().makeRotationY(Math.PI / 2);
  out.place(toRoad).box(0.8, 8.55, 0, 1.6, 0.07, 0.07);
  out.paint(0x7f858a, ZINC).box(1.78, 8.67, 0, 0.72, 0.09, 0.3, false);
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
  // PLAYER-22 LIGHTS: the festive LED string wound up the lower pole.
  ledCoil(out, 1.25, 4.4, 0.092, 0.084, 0.16, 6, 1.3);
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
  // PLAYER-18 PERF: white vertex colours, so the markings material compiles
  // to the same shader program as the kerbs (one compile fewer at start).
  return out.build();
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

  // PLAYER-17: kerbs and markings are cut into SECTOR-metre squares, each a
  // geometry in one BatchedMesh per kind (still one draw call each). Squares
  // outside the view or beyond a distance are skipped per frame (relod).
  const sectors = [];
  const sectored = (items, centre, build, material, reachOut) => {
    const groups = new Map();
    items.forEach((item) => {
      const [x, z] = centre(item);
      const key = Math.floor(x / SECTOR) + ":" + Math.floor(z / SECTOR);
      if (!groups.has(key)) groups.set(key, { list: [], x: 0, z: 0 });
      const g = groups.get(key);
      g.list.push(item);
      g.x += x;
      g.z += z;
    });
    const parts = [];
    for (const g of groups.values()) {
      const geometry = build(g.list);
      if (!geometry.index?.count) continue;
      geometry.computeBoundingSphere();
      parts.push({ geometry, x: g.x / g.list.length, z: g.z / g.list.length, r: geometry.boundingSphere.radius });
    }
    let vertices = 0,
      indices = 0;
    for (const part of parts) {
      vertices += part.geometry.attributes.position.count;
      indices += part.geometry.index.count;
    }
    const mesh = new T.BatchedMesh(Math.max(1, parts.length), Math.max(3, vertices), Math.max(3, indices), material);
    mesh.sortObjects = false;
    mesh.perObjectFrustumCulled = true;
    for (const part of parts) {
      part.instance = mesh.addInstance(mesh.addGeometry(part.geometry));
      part.geometry.dispose();
      part.shown = true;
    }
    sectors.push({ mesh, parts, reach: reachOut });
    return mesh;
  };
  const middle = (q) => [(q[0] + q[4]) / 2, (q[1] + q[5]) / 2];
  const markings = sectored(
    sites.markings,
    middle,
    (list) => markingGeometry(list),
    new T.MeshStandardMaterial({
      color: 0xe9e6dd,
      vertexColors: true,
      roughness: 0.8,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    MARK_REACH,
  );
  markings.name = "markings";
  markings.receiveShadow = true;
  scene.add(markings);

  // Kerb runs, benches and bins, tagged so one sector builds all three.
  const furnitureItems = [
    ...sites.kerbs.map((r) => ({ k: 0, v: r, c: [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2] })),
    ...sites.benches.map((b) => ({ k: 1, v: b, c: [b[0], b[1]] })),
    ...sites.bins.map((b) => ({ k: 2, v: b, c: [b[0], b[1]] })),
  ];
  const kerbs = sectored(
    furnitureItems,
    (item) => item.c,
    (list) =>
      kerbGeometry(
        list.filter((i) => i.k === 0).map((i) => i.v),
        list.filter((i) => i.k === 1).map((i) => i.v),
        list.filter((i) => i.k === 2).map((i) => i.v),
      ),
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
    KERB_REACH,
  );
  kerbs.name = "kerbs";
  kerbs.receiveShadow = true;
  scene.add(kerbs);

  // Lamps of both kinds share one material: per cell, black iron is a satin
  // metal, zinc a brighter one, and the glass glows faintly so it reads as
  // opal glass by day. Roughness is in green, metalness in blue.
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    metalness: 1,
    // PLAYER-22 LIGHTS: per-cell glow colour in the emissive map: warm gold
    // lantern glass, a pale gold core, the plain poles' LED lens and the
    // cool ice-white LED strings (cells as IRON..CORE above).
    roughnessMap: cells([[0, 110, 190], [0, 105, 200], [0, 70, 0], [0, 50, 0], [0, 60, 0], [0, 60, 0]]),
    emissive: 0xffffff,
    // About 1.4-1.7 luminance in the cores and LEDs: over post.js's bloom
    // threshold (1.35) so they glow on desktop; little green in the gold so
    // ACES and sRGB do not wash it to cream, and it stays gold
    // and ice-blue under plain tone mapping on phones.
    emissiveIntensity: 3.4,
    emissiveMap: cells([[0, 0, 0], [0, 0, 0], [96, 27, 1], [80, 77, 72], [100, 130, 170], [255, 92, 6]]),
  });
  material.metalnessMap = material.roughnessMap;
  const m = new T.Matrix4(),
    q = new T.Quaternion(),
    up = new T.Vector3(0, 1, 0),
    one = new T.Vector3(1, 1, 1),
    at = new T.Vector3();
  // Each kind has a near mesh and a far one; a lamp sits in one of them.
  const kinds = [];
  const group = (geometry, farGeometry, list, height) => {
    const make = (g) => {
      const mesh = new T.InstancedMesh(g, material, Math.max(1, list.length));
      list.forEach(([x, z, yaw], i) =>
        mesh.setMatrixAt(i, m.compose(at.set(x, 0, z), q.setFromAxisAngle(up, yaw), one)),
      );
      mesh.count = list.length;
      mesh.computeBoundingSphere();
      mesh.receiveShadow = true;
      return mesh;
    };
    const near = make(geometry),
      far = make(farGeometry);
    near.visible = list.length > 0;
    far.count = 0;
    far.visible = false;
    kinds.push({ near, far, list, height, view: list.map(() => 1) });
    return [near, far];
  };
  const lamps = new T.Group();
  lamps.name = "lamps";
  lamps.add(
    ...group(
      ornateLampGeometry().build(),
      ornateLampFarGeometry().build(),
      sites.lamps.filter((l) => l[3]),
      6.2,
    ),
    ...group(
      modernLampGeometry().build(),
      modernLampFarGeometry().build(),
      sites.lamps.filter((l) => !l[3]),
      8.7,
    ),
  );
  scene.add(lamps);
  const frustum = new T.Frustum(),
    viewProjection = new T.Matrix4(),
    ball = new T.Sphere();
  // Sorts every lamp into the near mesh, the far mesh or neither (0, 1, 2 in
  // kind.view); matrices are rewritten only when the sorting changes.
  function relod(camera, renderer) {
    // Sectors: hide squares farther than their kind's reach (on the ground,
    // from the point under the camera, plus a little for height).
    {
      const c = camera.matrixWorld.elements;
      for (const kind of sectors)
        for (const part of kind.parts) {
          const d = Math.hypot(part.x - c[12], part.z - c[14], c[13] * 0.35) - part.r;
          const show = d < kind.reach;
          if (show !== part.shown) {
            part.shown = show;
            kind.mesh.setVisibleAt(part.instance, show);
          }
        }
    }
    const e = camera.matrixWorld.elements,
      height = renderer.domElement.clientHeight || 800,
      perMetre =
        (height * camera.zoom) / (2 * Math.tan((camera.fov * Math.PI) / 360));
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProjection);
    for (const kind of kinds) {
      const far = (kind.height * perMetre) / LAMP_FAR_PIXELS;
      let changed = false;
      kind.list.forEach(([x, z], i) => {
        ball.center.set(x, kind.height / 2, z);
        ball.radius = kind.height / 2 + 1.5;
        let view = 0;
        if (frustum.intersectsSphere(ball)) {
          const d = Math.hypot(x - e[12], kind.height / 2 - e[13], z - e[14]);
          view = d > (kind.view[i] === 2 ? far * 0.9 : far) ? 2 : 1;
        }
        if (view !== kind.view[i]) (kind.view[i] = view), (changed = true);
      });
      if (!changed) continue;
      let n = 0,
        f = 0;
      kind.list.forEach(([x, z, yaw], i) => {
        if (kind.view[i] === 0) return;
        const mesh = kind.view[i] === 2 ? kind.far : kind.near;
        mesh.setMatrixAt(
          kind.view[i] === 2 ? f++ : n++,
          m.compose(at.set(x, 0, z), q.setFromAxisAngle(up, yaw), one),
        );
      });
      for (const [mesh, count] of [
        [kind.near, n],
        [kind.far, f],
      ]) {
        mesh.count = count;
        mesh.visible = count > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }
  // Before culling and upload, with this frame's camera.
  const chained = scene.onBeforeRender;
  scene.onBeforeRender = function (renderer, sc, camera, target) {
    chained.call(this, renderer, sc, camera, target);
    if (camera?.isPerspectiveCamera) relod(camera, renderer);
  };

  return { lamps, markings, kerbs, sites };
}
