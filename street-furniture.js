import * as T from "three";
import { prepare, contains, near } from "./footprint.js";

// Street furniture: lane markings, kerbs, benches and street lamps. Placement
// is pure and deterministic so it can be tested in Node; furnishStreets()
// turns it into three draw calls, none of which cast shadows.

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
  SCENE_CLEAR = 14;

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

// Street lamps on both sides of the major streets: [x, z, yaw], yaw turning
// the lamp's cross arm along the street.
export function lampSites(data, reach = REACH, s = survey(data, reach)) {
  const trees = data.trees ?? [];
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
            out.some((o) => Math.hypot(o[0] - lx, o[1] - lz) < spacing * 0.4)
          )
            continue;
          let clear = true;
          for (let i = 0; i < trees.length && clear; i += 2)
            if (Math.hypot(trees[i] - lx, trees[i + 1] - lz) < 1.5) clear = false;
          if (clear) out.push([lx, lz, Math.atan2(-dz, dx)]);
        }
      });
    }
    return out;
  };
  // Widen the spacing until the lamps fit the budget.
  let spacing = 25,
    sites = candidates(spacing);
  while (sites.length > LAMP_LIMIT) sites = candidates((spacing += 2));
  return sites;
}

// Benches along long green strips (the boulevard south-west of the square):
// [x, z, yaw], facing the middle of the strip.
export function benchSites(data, reach = REACH, s = survey(data, reach)) {
  const out = [];
  const trees = data.trees ?? [];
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
          inBasin(s, x, z, 1)
        )
          continue;
        let clear = true;
        for (let k = 0; k < trees.length && clear; k += 2)
          if (Math.hypot(trees[k] - x, trees[k + 1] - z) < 1.6) clear = false;
        // Local +z of a bench is the way a sitter faces.
        if (clear) out.push([x, z, Math.atan2(nx, nz)]);
      }
    }
  }
  return out;
}

// Everything placed at once, sharing one survey.
export function furnitureSites(data, reach = REACH) {
  const s = survey(data, reach);
  return {
    zebras: zebraSites(data, reach, s),
    markings: markingQuads(data, reach, s),
    kerbs: kerbRuns(data, reach, s),
    lamps: lampSites(data, reach, s),
    benches: benchSites(data, reach, s),
  };
}

// Collects flat-shaded quads with a colour per quad. Winding follows the
// given normal, so callers need not think about it.
function quadWriter() {
  const position = [],
    normal = [],
    color = [],
    index = [];
  const c = new T.Color();
  return {
    quad(a, b, cc, d, n, tone) {
      const ux = b[0] - a[0],
        uy = b[1] - a[1],
        uz = b[2] - a[2],
        vx = cc[0] - a[0],
        vy = cc[1] - a[1],
        vz = cc[2] - a[2];
      const flip =
        (uy * vz - uz * vy) * n[0] +
          (uz * vx - ux * vz) * n[1] +
          (ux * vy - uy * vx) * n[2] <
        0;
      const v = position.length / 3;
      c.set(tone);
      for (const p of [a, b, cc, d]) {
        position.push(p[0], p[1], p[2]);
        normal.push(n[0], n[1], n[2]);
        color.push(c.r, c.g, c.b);
      }
      if (flip) index.push(v, v + 2, v + 1, v, v + 3, v + 2);
      else index.push(v, v + 1, v + 2, v, v + 2, v + 3);
    },
    // An axis-aligned box in local space, turned by yaw and moved to x, z.
    box(x, z, yaw, lx, ly, lz, sx, sy, sz, tone) {
      const cos = Math.cos(yaw),
        sin = Math.sin(yaw);
      const at = (px, py, pz) => [
        x + (lx + px) * cos + (lz + pz) * sin,
        ly + py,
        z - (lx + px) * sin + (lz + pz) * cos,
      ];
      const turn = (nx, nz) => [nx * cos + nz * sin, 0, -nx * sin + nz * cos];
      const hx = sx / 2,
        hz = sz / 2;
      const q = (p, n) => this.quad(...p.map((v) => at(...v)), n, tone);
      q([[-hx, sy, -hz], [hx, sy, -hz], [hx, sy, hz], [-hx, sy, hz]], [0, 1, 0]);
      q([[-hx, 0, hz], [hx, 0, hz], [hx, sy, hz], [-hx, sy, hz]], turn(0, 1));
      q([[-hx, 0, -hz], [hx, 0, -hz], [hx, sy, -hz], [-hx, sy, -hz]], turn(0, -1));
      q([[hx, 0, -hz], [hx, 0, hz], [hx, sy, hz], [hx, sy, -hz]], turn(1, 0));
      q([[-hx, 0, -hz], [-hx, 0, hz], [-hx, sy, hz], [-hx, sy, -hz]], turn(-1, 0));
    },
    build(colours = true) {
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(position, 3));
      g.setAttribute("normal", new T.Float32BufferAttribute(normal, 3));
      if (colours) g.setAttribute("color", new T.Float32BufferAttribute(color, 3));
      g.setIndex(index);
      return g;
    },
  };
}

// One lamp: cast-iron pole on a fluted base, a cross arm and two lanterns.
// The uv picks a pixel of the emissive map: dark for iron, lit for glass.
export function lampGeometry() {
  const iron = 0x262a29,
    glass = 0xfff0c8;
  const parts = [];
  const part = (g, tone, lit, x = 0, y = 0, z = 0) => {
    g.translate(x, y, z);
    const c = new T.Color(tone),
      n = g.attributes.position.count;
    g.setAttribute(
      "color",
      new T.Float32BufferAttribute(
        Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(),
        3,
      ),
    );
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, lit ? 0.75 : 0.25, 0.5);
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  const cylinder = (top, bottom, height, sides) =>
    new T.CylinderGeometry(top, bottom, height, sides, 1, true);
  part(cylinder(0.15, 0.22, 1.1, 6), iron, false, 0, 0.55);
  part(cylinder(0.065, 0.15, 0.2, 6), iron, false, 0, 1.2);
  part(cylinder(0.055, 0.075, 5.2, 6), iron, false, 0, 3.9);
  part(cylinder(0, 0.07, 0.35, 4), iron, false, 0, 6.68);
  part(new T.BoxGeometry(1.9, 0.07, 0.07), iron, false, 0, 6.2);
  for (const x of [-0.92, 0.92]) {
    part(cylinder(0.17, 0.11, 0.48, 6), glass, true, x, 6.48);
    part(cylinder(0.03, 0.23, 0.22, 6), iron, false, x, 6.83);
  }
  const g = mergeParts(parts);
  g.computeBoundingSphere();
  return g;
}

function mergeParts(parts) {
  const out = new T.BufferGeometry();
  for (const name of ["position", "normal", "uv", "color"]) {
    const size = parts[0].attributes[name].itemSize;
    const total = parts.reduce((n, g) => n + g.attributes[name].count, 0);
    const array = new Float32Array(total * size);
    let offset = 0;
    for (const g of parts) {
      array.set(g.attributes[name].array, offset);
      offset += g.attributes[name].array.length;
    }
    out.setAttribute(name, new T.BufferAttribute(array, size));
  }
  for (const g of parts) g.dispose();
  return out;
}

function markingGeometry(quads) {
  const out = quadWriter();
  for (const q of quads)
    out.quad(
      [q[0], MARK_Y, q[1]],
      [q[2], MARK_Y, q[3]],
      [q[4], MARK_Y, q[5]],
      [q[6], MARK_Y, q[7]],
      [0, 1, 0],
      0xffffff,
    );
  return out.build(false);
}

// Kerbs and benches share one vertex-coloured mesh.
function kerbGeometry(runs, benches) {
  const out = quadWriter(),
    stone = 0xc9c4ba,
    face = 0xa9a49b,
    wood = 0x7a5232,
    iron = 0x2d302f;
  const h = KERB_HEIGHT;
  for (const [ax, az, bx, bz, nx, nz] of runs) {
    const ox = ax + nx * KERB_WIDTH,
      oz = az + nz * KERB_WIDTH,
      px = bx + nx * KERB_WIDTH,
      pz = bz + nz * KERB_WIDTH,
      dx = bx - ax,
      dz = bz - az,
      length = Math.hypot(dx, dz);
    out.quad([ax, h, az], [bx, h, bz], [px, h, pz], [ox, h, oz], [0, 1, 0], stone);
    // The face toward the road, and the low back toward the pavement.
    out.quad([ax, 0, az], [bx, 0, bz], [bx, h, bz], [ax, h, az], [-nx, 0, -nz], face);
    out.quad([ox, 0, oz], [px, 0, pz], [px, h, pz], [ox, h, oz], [nx, 0, nz], face);
    const ex = dx / length,
      ez = dz / length;
    out.quad([ax, 0, az], [ox, 0, oz], [ox, h, oz], [ax, h, az], [-ex, 0, -ez], face);
    out.quad([bx, 0, bz], [px, 0, pz], [px, h, pz], [bx, h, bz], [ex, 0, ez], face);
  }
  for (const [x, z, yaw] of benches) {
    // Local +z faces the sitter's view; the back rest is at -z.
    for (const lx of [-0.75, 0.75]) out.box(x, z, yaw, lx, 0, 0, 0.08, 0.42, 0.5, iron);
    out.box(x, z, yaw, 0, 0.42, 0, 1.8, 0.06, 0.48, wood);
    out.box(x, z, yaw, 0, 0.5, -0.24, 1.8, 0.4, 0.05, wood);
  }
  return out.build();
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
    kerbGeometry(sites.kerbs, sites.benches),
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
  );
  kerbs.receiveShadow = true;
  scene.add(kerbs);

  // Two pixels: unlit iron, lit glass.
  const glow = new T.DataTexture(
    new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255]),
    2,
    1,
  );
  glow.magFilter = glow.minFilter = T.NearestFilter;
  glow.needsUpdate = true;
  const lamps = new T.InstancedMesh(
    lampGeometry(),
    new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.55,
      metalness: 0.2,
      emissive: 0xffc46e,
      emissiveIntensity: 0.7,
      emissiveMap: glow,
    }),
    Math.max(1, sites.lamps.length),
  );
  const m = new T.Matrix4(),
    q = new T.Quaternion(),
    up = new T.Vector3(0, 1, 0),
    one = new T.Vector3(1, 1, 1),
    at = new T.Vector3();
  sites.lamps.forEach(([x, z, yaw], i) => {
    lamps.setMatrixAt(i, m.compose(at.set(x, 0, z), q.setFromAxisAngle(up, yaw), one));
  });
  lamps.count = sites.lamps.length;
  lamps.instanceMatrix.needsUpdate = true;
  lamps.computeBoundingSphere();
  lamps.castShadow = false;
  lamps.receiveShadow = true;
  scene.add(lamps);

  return { lamps, markings, kerbs, sites };
}
