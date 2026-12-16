// Dubai DC43 GROUND: the whole floor of Downtown Dubai (?map=dubai).
//
// One textured floor (limestone slabs, tinted per zone: plaza, sidewalk band,
// lake promenade, raised Mall/Souk terrace, service lanes) with an exact hole
// for Burj Lake and the bridge, the boulevard loop and spokes as asphalt
// ribbons with UAE markings (white lane dashes and edge lines, yellow median
// lines, zebra crossings, stop lines, arrows, tactile strips), granite curbs
// (black and white painted near junctions, dropped at crossings), a median
// kerb with steel guard rail, traffic signals that cycle, Jersey barriers at
// the open road ends, the lake coping and quay wall, shore railings on the
// raised terrace, stairs on the terrace aprons and the y3 bridge deck with
// piers, balustrades, LED fascia and lamps.
//
// Heights follow groundAt from dubai-layout.js everywhere (contract fallback
// if a name is missing). Road surface = groundAt + 0.02, markings +0.032,
// curb tops +0.16. The floor is cut under roads, the lake and the bridge rect
// so there are no coplanar duplicates.
//
// Lake edge (DC43 EDGE): stepped granite coping, inset sandstone fascia with
// pilasters, a cyan waterline glow and a dark bronze balustrade (alpha ring
// and baluster infill panel, posts, handrail, sandstone piers) around the
// whole shore and on both bridge sides.
//
// Cost: every layer is split into tiles (floor 112 m, detail 96 m, the rest
// 192 m) that three.js frustum culls; update(dt, time, camera) also hides
// small-detail tiles by distance (phone: detail 90 m, markings 110 m,
// balustrade 120 m, glow 230 m). Straight curbs, median kerbs and rails are
// merged into long runs. arena.js (dubai-batch.js) packs the visible tiles
// of each layer into one draw. Phone views measure 33k to 77k indices.
//
// buildGround(scene, mobile) returns { update(dt, time, camera), root, clutter }.

import * as T from "three";
import * as L from "./dubai-layout.js";

const CONTRACT_LAKE = [-72, -42, 60, -58, 103, -41, 148, -45, 149, 10, 105, 13, 78, 53, 27, 73, -14, 59, -69, 29];
const LAKE = Array.isArray(L.lake) && L.lake.length >= 6 ? L.lake : CONTRACT_LAKE;
const BR = { x0: 110, x1: 128, z0: -48, z1: 16 };
const TER = { x0: 95, x1: 145, z0: -85, z1: 38 };
const APRON = 15;
const MALL = [34, 144, -140, -83];
const SOUK = [100, 146, 29, 84];

function contractGround(x, z) {
  if (x >= BR.x0 && x <= BR.x1 && z >= BR.z0 && z <= BR.z1) return 3;
  const d = Math.max(TER.x0 - x, x - TER.x1, TER.z0 - z, z - TER.z1, 0);
  return d >= APRON ? 0 : 3 * (1 - d / APRON);
}
const gy = typeof L.groundAt === "function" ? (x, z) => +L.groundAt(x, z) || 0 : contractGround;

// ---------------------------------------------------------------- roads
function contractRoads() {
  const p = [];
  const hx = 172,
    hz = 164,
    r = 58;
  const cs = [
    [hx - r, hz - r, 0],
    [-(hx - r), hz - r, Math.PI / 2],
    [-(hx - r), -(hz - r), Math.PI],
    [hx - r, -(hz - r), 1.5 * Math.PI],
  ];
  for (const [cx, cz, a0] of cs)
    for (let k = 0; k <= 12; k++) {
      const a = a0 + (k / 12) * (Math.PI / 2);
      p.push(cx + Math.cos(a) * r, cz + Math.sin(a) * r);
    }
  return [
    { p, w: 22, closed: true },
    { p: [0, 164, 0, 360], w: 18 },
    { p: [0, -164, 0, -360], w: 18 },
    { p: [172, 0, 360, 0], w: 18 },
    { p: [-172, 0, -360, 0], w: 18 },
  ];
}

function normRoads(src) {
  const out = [];
  for (const r of src) {
    let p = r?.p ?? r?.points ?? r;
    if (!Array.isArray(p)) continue;
    if (Array.isArray(p[0])) p = p.flat();
    const pts = [];
    for (let i = 0; i + 1 < p.length; i += 2) pts.push([+p[i], +p[i + 1]]);
    if (pts.length < 2) continue;
    const w = +(r.w ?? r.width ?? 14);
    let closed = !!r.closed;
    const f = pts[0],
      l = pts[pts.length - 1];
    if (pts.length > 2 && Math.hypot(f[0] - l[0], f[1] - l[1]) < 0.5) {
      pts.pop();
      closed = true;
    }
    const n = pts.length,
      cum = [0];
    const segN = closed ? n : n - 1;
    for (let i = 0; i < segN; i++) {
      const a = pts[i],
        b = pts[(i + 1) % n];
      cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    out.push({ pts, w, hw: w / 2, closed, cum, len: cum[segN], segN, idx: out.length });
  }
  return out;
}
const ROADS = normRoads(Array.isArray(L.roads) && L.roads.length ? L.roads : contractRoads());
// Group A: the loop (closed or widest road); B: the spokes and others.
const LOOP = ROADS.find((r) => r.closed) ?? ROADS.reduce((m, r) => (r.w > m.w ? r : m), ROADS[0]);
for (const r of ROADS) {
  r.group = r === LOOP || r.closed ? "A" : "B";
  // Ribbon priority at junctions: the loop, then wider roads, then order.
  r.prio = r.group === "A" ? 1e9 : r.w * 1000 - r.idx;
  r.median = r.w >= 18 ? 0.8 : 0;
}

function wrapS(rd, s) {
  if (rd.closed) return ((s % rd.len) + rd.len) % rd.len;
  return Math.min(rd.len, Math.max(0, s));
}
function pointAt(rd, s) {
  s = wrapS(rd, s);
  const c = rd.cum;
  let lo = 0,
    hi = rd.segN - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (c[m] <= s) lo = m;
    else hi = m - 1;
  }
  const a = rd.pts[lo],
    b = rd.pts[(lo + 1) % rd.pts.length];
  const t = (s - c[lo]) / Math.max(1e-6, c[lo + 1] - c[lo]);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
function frame(rd, s) {
  const [x, z] = pointAt(rd, s);
  const a = pointAt(rd, s - 0.75),
    b = pointAt(rd, s + 0.75);
  let dx = b[0] - a[0],
    dz = b[1] - a[1];
  const l = Math.hypot(dx, dz) || 1;
  dx /= l;
  dz /= l;
  return { x, z, dx, dz, rx: -dz, rz: dx };
}
function projectRoad(rd, x, z) {
  let best = { d: Infinity, s: 0 };
  for (let i = 0; i < rd.segN; i++) {
    const a = rd.pts[i],
      b = rd.pts[(i + 1) % rd.pts.length];
    const ex = b[0] - a[0],
      ez = b[1] - a[1];
    const l2 = ex * ex + ez * ez || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / l2));
    const d = Math.hypot(a[0] + ex * t - x, a[1] + ez * t - z);
    if (d < best.d) best = { d, s: rd.cum[i] + t * Math.sqrt(l2) };
  }
  return best;
}
const sDist = (rd, a, b) => {
  const d = Math.abs(a - b);
  return rd.closed ? Math.min(d, rd.len - d) : d;
};

// Spatial hash of road segments for fast distance queries.
const HC = 16;
const hash = new Map();
for (const rd of ROADS)
  for (let i = 0; i < rd.segN; i++) {
    const a = rd.pts[i],
      b = rd.pts[(i + 1) % rd.pts.length];
    const seg = { ax: a[0], az: a[1], bx: b[0], bz: b[1], hw: rd.hw, ri: rd.idx, prio: rd.prio };
    const pad = rd.hw + 8;
    const x0 = Math.floor((Math.min(a[0], b[0]) - pad) / HC),
      x1 = Math.floor((Math.max(a[0], b[0]) + pad) / HC);
    const z0 = Math.floor((Math.min(a[1], b[1]) - pad) / HC),
      z1 = Math.floor((Math.max(a[1], b[1]) + pad) / HC);
    for (let ix = x0; ix <= x1; ix++)
      for (let iz = z0; iz <= z1; iz++) {
        const k = ix * 100003 + iz;
        let list = hash.get(k);
        if (!list) hash.set(k, (list = []));
        list.push(seg);
      }
  }
// Signed distance to the nearest road edge (negative on the road).
function roadD(x, z, skip = -1, above = -Infinity) {
  const list = hash.get(Math.floor(x / HC) * 100003 + Math.floor(z / HC));
  let best = 99;
  if (!list) return best;
  for (const s of list) {
    if (s.ri === skip || s.prio <= above) continue;
    const ex = s.bx - s.ax,
      ez = s.bz - s.az;
    const l2 = ex * ex + ez * ez || 1;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / l2));
    const d = Math.hypot(s.ax + ex * t - x, s.az + ez * t - z) - s.hw;
    if (d < best) best = d;
  }
  return best;
}

// ---------------------------------------------------------------- lake
const LN = LAKE.length / 2;
function inLake(x, z) {
  let c = false;
  for (let i = 0, j = LN - 1; i < LN; j = i++) {
    const xi = LAKE[2 * i],
      zi = LAKE[2 * i + 1],
      xj = LAKE[2 * j],
      zj = LAKE[2 * j + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function lakeEdge(x, z) {
  let best = { d: Infinity, x: 0, z: 0 };
  for (let i = 0; i < LN; i++) {
    const j = (i + 1) % LN;
    const ax = LAKE[2 * i],
      az = LAKE[2 * i + 1],
      ex = LAKE[2 * j] - ax,
      ez = LAKE[2 * j + 1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
    const px = ax + ex * t,
      pz = az + ez * t;
    const d = Math.hypot(px - x, pz - z);
    if (d < best.d) best = { d, x: px, z: pz };
  }
  return best;
}
const inRect = (x, z, r, m = 0) => x >= r[0] - m && x <= r[1] + m && z >= r[2] - m && z <= r[3] + m;
const BRR = [BR.x0, BR.x1, BR.z0, BR.z1];
const inBridge = (x, z, m = 0) => inRect(x, z, BRR, m);
const BY = gy((BR.x0 + BR.x1) / 2, (BR.z0 + BR.z1) / 2) || 3;

// Outward normals and miter offsets of the lake outline.
const lakeOff = (() => {
  const n = [];
  for (let i = 0; i < LN; i++) {
    const j = (i + 1) % LN;
    const ex = LAKE[2 * j] - LAKE[2 * i],
      ez = LAKE[2 * j + 1] - LAKE[2 * i + 1];
    const l = Math.hypot(ex, ez);
    let nx = ez / l,
      nz = -ex / l;
    const mx = (LAKE[2 * i] + LAKE[2 * j]) / 2,
      mz = (LAKE[2 * i + 1] + LAKE[2 * j + 1]) / 2;
    if (inLake(mx + nx * 0.5, mz + nz * 0.5)) {
      nx = -nx;
      nz = -nz;
    }
    n.push([nx, nz]);
  }
  const m = [];
  for (let i = 0; i < LN; i++) {
    const a = n[(i + LN - 1) % LN],
      b = n[i];
    let mx = a[0] + b[0],
      mz = a[1] + b[1];
    const l = Math.hypot(mx, mz) || 1;
    mx /= l;
    mz /= l;
    const k = 1 / Math.max(0.5, mx * b[0] + mz * b[1]);
    m.push([mx * k, mz * k]);
  }
  return m;
})();
const lakeOffPt = (i, d) => [LAKE[2 * (i % LN)] + lakeOff[i % LN][0] * d, LAKE[2 * (i % LN) + 1] + lakeOff[i % LN][1] * d];

// ---------------------------------------------------------------- mesh builder
const col = (hex, k = 1) => {
  const c = new T.Color(hex);
  return [c.r * k, c.g * k, c.b * k];
};
class Build {
  constructor() {
    this.p = [];
    this.n = [];
    this.c = [];
  }
  get count() {
    return this.p.length / 3;
  }
  tri(a, b, c, k, hint) {
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2];
    const vx = c[0] - a[0],
      vy = c[1] - a[1],
      vz = c[2] - a[2];
    let nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    if (hint && nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) {
      [b, c] = [c, b];
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    for (const v of [a, b, c]) {
      this.p.push(v[0], v[1], v[2]);
      this.n.push(nx / l, ny / l, nz / l);
      this.c.push(k[0], k[1], k[2]);
    }
  }
  quad(a, b, c, d, k, hint) {
    this.tri(a, b, c, k, hint);
    this.tri(a, c, d, k, hint);
  }
  // Box along A->B (xz), half width hw, bottom/top heights at each end.
  seg(ax, az, bx, bz, hw, yA0, yA1, yB0, yB1, k, kTop = k, bottom = false, caps = true) {
    let dx = bx - ax,
      dz = bz - az;
    const l = Math.hypot(dx, dz) || 1;
    const rx = (-dz / l) * hw,
      rz = (dx / l) * hw;
    const P = [
      [ax - rx, az - rz, yA0, yA1],
      [ax + rx, az + rz, yA0, yA1],
      [bx + rx, bz + rz, yB0, yB1],
      [bx - rx, bz - rz, yB0, yB1],
    ];
    const cx = (ax + bx) / 2,
      cz = (az + bz) / 2;
    const t = P.map((q) => [q[0], q[3], q[1]]),
      b = P.map((q) => [q[0], q[2], q[1]]);
    this.quad(t[0], t[1], t[2], t[3], kTop, [0, 1, 0]);
    for (let i = 0; i < 4; i++) {
      if (!caps && i % 2 === 0) continue;
      const j = (i + 1) % 4;
      const mx = (P[i][0] + P[j][0]) / 2 - cx,
        mz = (P[i][1] + P[j][1]) / 2 - cz;
      this.quad(b[i], b[j], t[j], t[i], k, [mx, 0, mz]);
    }
    if (bottom) this.quad(b[0], b[1], b[2], b[3], k, [0, -1, 0]);
  }
  box(cx, cz, sx, sz, y0, y1, k, kTop = k) {
    this.seg(cx - sx / 2, cz, cx + sx / 2, cz, sz / 2, y0, y1, y0, y1, k, kTop);
  }
  // Box centred at c, depth sz along forward (fx,fz), width sx, height sy.
  obox(cx, cy, cz, sx, sy, sz, fx, fz, k, bottom = true) {
    this.seg(cx - (fx * sz) / 2, cz - (fz * sz) / 2, cx + (fx * sz) / 2, cz + (fz * sz) / 2, sx / 2, cy - sy / 2, cy + sy / 2, cy - sy / 2, cy + sy / 2, k, k, bottom);
  }
  // Thin vertical bar: triangular prism without caps (6 triangles).
  post(x, z, r, y0, y1, k) {
    const q = [0, 2.094, 4.189].map((a) => [x + Math.cos(a) * r, z + Math.sin(a) * r]);
    for (let i = 0; i < 3; i++) {
      const a = q[i],
        b = q[(i + 1) % 3];
      this.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], k, [(a[0] + b[0]) / 2 - x, 0, (a[1] + b[1]) / 2 - z]);
    }
  }
  // Flat disk facing (fx,0,fz).
  disk(cx, cy, cz, r, fx, fz, k, sides = 8) {
    const rx = -fz,
      rz = fx;
    const pts = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      pts.push([cx + rx * Math.cos(a) * r, cy + Math.sin(a) * r, cz + rz * Math.cos(a) * r]);
    }
    for (let i = 0; i < sides; i++) this.tri([cx, cy, cz], pts[i], pts[(i + 1) % sides], k, [fx, 0, fz]);
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return g;
  }
}

// ---------------------------------------------------------------- tiles
// Every big mesh is split into square tiles so three.js frustum culls them
// and update() can drop small detail by distance. Tiles share one set of
// attributes (uploaded once) and draw their own range or index list.
function sphereOf(pos, list) {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (const k of list) {
    const x = pos[3 * k], y = pos[3 * k + 1], z = pos[3 * k + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  const c = new T.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return new T.Sphere(c, Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 0.01);
}
const tileOf = (x, z, t) => Math.floor((x + 2000) / t) * 8192 + Math.floor((z + 2000) / t);
// Non-indexed soup (attrs: {name: [array, itemSize]}) -> tile meshes.
function tileSoup(attrs, tile, material, name, setup) {
  const P = attrs.position[0], nt = P.length / 9;
  const keys = new Float64Array(nt), order = new Uint32Array(nt);
  for (let t = 0; t < nt; t++) {
    order[t] = t;
    keys[t] = tileOf((P[9 * t] + P[9 * t + 3] + P[9 * t + 6]) / 3, (P[9 * t + 2] + P[9 * t + 5] + P[9 * t + 8]) / 3, tile);
  }
  order.sort((a, b) => keys[a] - keys[b]);
  const shared = {};
  for (const [k, [arr, n]] of Object.entries(attrs)) {
    const out = new Float32Array(arr.length);
    for (let i = 0; i < nt; i++) out.set(arr.subarray ? arr.subarray(order[i] * 3 * n, order[i] * 3 * n + 3 * n) : arr.slice(order[i] * 3 * n, order[i] * 3 * n + 3 * n), i * 3 * n);
    shared[k] = new T.BufferAttribute(out, n);
  }
  const meshes = [];
  const SP = shared.position.array;
  for (let i = 0; i < nt; ) {
    let j = i;
    while (j < nt && keys[order[j]] === keys[order[i]]) j++;
    const g = new T.BufferGeometry();
    for (const [k, a] of Object.entries(shared)) g.setAttribute(k, a);
    g.setDrawRange(i * 3, (j - i) * 3);
    const list = [];
    for (let v = i * 3; v < j * 3; v++) list.push(v);
    g.boundingSphere = sphereOf(SP, list);
    const m = new T.Mesh(g, material);
    m.name = name;
    setup?.(m);
    meshes.push(m);
    i = j;
  }
  return meshes;
}
// Indexed mesh -> tile meshes sharing its attributes, one index per tile.
function tileIndexed(geo, tile, material, name, setup, keyFn = tileOf) {
  const P = geo.getAttribute("position").array, I = geo.index.array;
  const by = new Map();
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const k = keyFn((P[3 * a] + P[3 * b] + P[3 * c]) / 3, (P[3 * a + 2] + P[3 * b + 2] + P[3 * c + 2]) / 3, tile);
    let l = by.get(k);
    if (!l) by.set(k, (l = []));
    l.push(a, b, c);
  }
  const meshes = [];
  for (const l of by.values()) {
    const g = new T.BufferGeometry();
    for (const [k, a] of Object.entries(geo.attributes)) g.setAttribute(k, a);
    g.setIndex(l);
    g.boundingSphere = sphereOf(P, l);
    const m = new T.Mesh(g, material);
    m.name = name;
    setup?.(m);
    meshes.push(m);
  }
  return meshes;
}

// ---------------------------------------------------------------- textures
// Dark bronze balustrade infill (alpha): rails, square balusters every 12 cm
// and a band of interlaced rings, after the promenade railings at Souk Al
// Bahar. Drawn white; the material tints it bronze.
function balusterTexture(aniso) {
  const W = 256, H = 128, cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const g = cv.getContext("2d");
  g.clearRect(0, 0, W, H);
  g.fillStyle = "#fff";
  g.strokeStyle = "#fff";
  g.fillRect(0, 0, W, 7);
  g.fillRect(0, H - 9, W, 9);
  g.fillRect(0, 34, W, 4);
  g.fillRect(0, 70, W, 4);
  for (let x = 0; x < W; x += 26) g.fillRect(x + 11, 0, 4, H);
  g.lineWidth = 3;
  for (let x = 0; x < W; x += 26) {
    g.beginPath();
    g.arc(x + 26, 54, 12, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.moveTo(x + 13, 38);
    g.quadraticCurveTo(x + 26, 54, x + 13, 70);
    g.quadraticCurveTo(x, 54, x + 13, 38);
    g.stroke();
  }
  const tx = new T.CanvasTexture(cv);
  tx.wrapS = T.RepeatWrapping;
  tx.anisotropy = aniso;
  tx.colorSpace = T.SRGBColorSpace;
  return tx;
}
function slabTexture(aniso) {
  const S = 512,
    cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const g = cv.getContext("2d");
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.fillStyle = "#e9e3d8";
  g.fillRect(0, 0, S, S);
  // 4 m tile: rows of 1 m, running bond of 2 m and 1 m slabs, 0.5 m border
  // course of narrow pieces every other row for a finished pattern.
  const u = S / 4;
  for (let row = 0; row < 4; row++) {
    const narrow = row % 2 === 1;
    const lens = narrow ? [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5] : row === 0 ? [2, 1, 1] : [1, 2, 1];
    let x = 0;
    for (const l of lens) {
      const v = 0.9 + rnd() * 0.12;
      const r = Math.round(233 * v),
        gg = Math.round(226 * v),
        b = Math.round(214 * v);
      g.fillStyle = `rgb(${r},${gg},${b})`;
      g.fillRect(x * u, row * u, l * u, u);
      // soft veining
      g.strokeStyle = `rgba(150,130,105,${0.05 + rnd() * 0.06})`;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x * u + rnd() * l * u, row * u);
      g.bezierCurveTo(x * u + rnd() * l * u, row * u + u * 0.4, x * u + rnd() * l * u, row * u + u * 0.6, x * u + rnd() * l * u, row * u + u);
      g.stroke();
      x += l;
    }
  }
  for (let i = 0; i < 9000; i++) {
    const a = rnd() * 0.07;
    g.fillStyle = rnd() < 0.5 ? `rgba(90,75,60,${a})` : `rgba(255,250,240,${a})`;
    g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 1.5, 1 + rnd() * 1.5);
  }
  // joints
  g.fillStyle = "rgba(110,98,84,0.75)";
  for (let row = 0; row <= 4; row++) g.fillRect(0, row * u - 1.5, S, 3);
  const joints = [[0, 2, 3, 4], [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4], [0, 1, 3, 4], [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]];
  joints.forEach((xs, row) => {
    for (const x of xs) g.fillRect(x * u - 1.5, row * u, 3, u);
  });
  const t = new T.CanvasTexture(cv);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}
function asphaltTexture(aniso) {
  const S = 256,
    cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const g = cv.getContext("2d");
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.fillStyle = "#56524f";
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 14; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? "30,28,27" : "120,114,106"},0.06)`;
    g.beginPath();
    g.ellipse(rnd() * S, rnd() * S, 20 + rnd() * 50, 10 + rnd() * 30, rnd() * 3, 0, 7);
    g.fill();
  }
  for (let i = 0; i < 12000; i++) {
    const v = rnd();
    g.fillStyle = v < 0.5 ? `rgba(25,24,23,${0.25 * rnd()})` : `rgba(180,172,160,${0.22 * rnd()})`;
    g.fillRect(rnd() * S, rnd() * S, 1, 1);
  }
  const t = new T.CanvasTexture(cv);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

// ---------------------------------------------------------------- signals
// Shared cycle (30 s): A (loop) green 0-12, amber 12-14, all red 14-15;
// B (spokes) green 15-27, amber 27-29, all red 29-30. 0 red, 1 amber, 2 green.
export function dubaiSignal(group, time) {
  const c = ((time % 30) + 30) % 30;
  if (group === "A") return c < 12 ? 2 : c < 14 ? 1 : 0;
  return c >= 15 && c < 27 ? 2 : c >= 27 && c < 29 ? 1 : 0;
}
// Every crossing with a stop line: { x, z, dx, dz, group, road, s } (dx,dz
// = road direction; vehicles stop 3.5 m before the zebra). Filled by buildGround.
export const dubaiCrossings = [];

// ---------------------------------------------------------------- dusk
// DC49 DUSK: Downtown Dubai at blue hour instead of a tan, washed-out sunset.
// arena.js paints its sky into one CanvasTexture and hands it to
// scene.background / scene.environment (and re-assigns the same object in
// render()). buildGround runs right after that and before the first frame,
// so this repaints the same canvas in place. No new texture, geometry or
// draws. DC50 COLOR then sets the light rig (DUSK_KEY / DUSK_ENV below).
// Above the horizon: deep blue at the top, then a clear luminous blue, then
// a short soft apricot band, brightest at the sun's bearing (just under the
// horizon a little south of west, as arena.js DUBAI_SUN). Below the horizon:
// a dusky rose haze that the fog fades into, so the far edge is never a void.
// DC50 COLOR: the haze is a dusky blue-mauve, no longer a tan-rose.
const DUSK_HAZE = "#7d7f9e";
const DUSK_SUN_U = Math.atan2(20, -100) / (2 * Math.PI) + 0.5;
function paintBlueHour(c) {
  const W = c.width,
    H = c.height,
    HZ = H / 2;
  const g = c.getContext("2d");
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#060f33");
  sky.addColorStop(0.12, "#0b1f55");
  sky.addColorStop(0.24, "#143579");
  sky.addColorStop(0.34, "#244f96");
  sky.addColorStop(0.41, "#3f6aab");
  sky.addColorStop(0.455, "#7488b4");
  sky.addColorStop(0.478, "#b998a0");
  sky.addColorStop(0.492, "#e6a982");
  sky.addColorStop(0.5, "#f6c08e");
  sky.addColorStop(0.506, DUSK_HAZE);
  sky.addColorStop(0.62, "#5f6080");
  sky.addColorStop(1, "#3f3f5c");
  g.globalCompositeOperation = "source-over";
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  const puff = (x, y, rx, ry, rgb, a) => {
    for (const off of [-W, 0, W]) {
      if (x + off + rx < 0 || x + off - rx > W) continue;
      g.save();
      g.translate(x + off, y);
      g.scale(1, ry / rx);
      const r = g.createRadialGradient(0, 0, 0, 0, 0, rx);
      r.addColorStop(0, `rgba(${rgb},${a})`);
      r.addColorStop(0.5, `rgba(${rgb},${a * 0.45})`);
      r.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = r;
      g.fillRect(-rx, -rx, 2 * rx, 2 * rx);
      g.restore();
    }
  };
  // Afterglow at the sun's bearing: a broad apricot dome kept low so the blue
  // above stays rich, a warm core and a thin pale-gold line on the horizon.
  // A faint apricot rim all round so the east is warm too, only dimmer.
  const SUN = DUSK_SUN_U * W;
  puff(SUN, HZ, 360, 70, "255,160,110", 0.24);
  puff(SUN, HZ - 3, 220, 34, "255,190,130", 0.4);
  puff(SUN, HZ - 1, 110, 10, "255,228,180", 0.6);
  for (let i = 0; i < 16; i++) puff((i / 16) * W, HZ - 3, 150, 14, "230,170,150", 0.08);
  // The opposite side: the earth's shadow, a cool violet band.
  puff(SUN + W / 2, HZ - 14, 420, 32, "90,84,150", 0.26);
}
// DC50 COLOR: blue-hour light rig. The key stays the strongest light so the
// player keeps clear form and shadow, but it is dimmer and less orange; the
// sky fill is cooler; the warm ground bounce and the sky IBL (scene.
// environment is the canvas above) are cut, which removes the tan cast and
// leaves the gold lamps and the blue glass reflections to carry the colour.
const DUSK_KEY = { r: 1.0, g: 0.8, b: 0.62, i: 2.35 };
const DUSK_ENV = 0.5;
function applyBlueHour(scene) {
  const tex = scene.background;
  const canvas = tex?.isTexture ? tex.image : null;
  if (canvas?.getContext) {
    paintBlueHour(canvas);
    tex.needsUpdate = true;
  }
  scene.fog?.color.set(DUSK_HAZE);
  if (typeof scene.environmentIntensity === "number") scene.environmentIntensity = Math.min(scene.environmentIntensity, DUSK_ENV);
  scene.traverse((o) => {
    if (o.isDirectionalLight && o.castShadow) {
      o.color.setRGB(DUSK_KEY.r, DUSK_KEY.g, DUSK_KEY.b, T.SRGBColorSpace);
      o.intensity = Math.min(o.intensity, DUSK_KEY.i);
      return;
    }
    if (!o.isHemisphereLight) return;
    o.color.setRGB(0.36, 0.48, 0.9, T.SRGBColorSpace);
    o.groundColor.setRGB(0.34, 0.3, 0.36, T.SRGBColorSpace);
    o.intensity = 0.78;
  });
}

// ---------------------------------------------------------------- build
export function buildGround(scene, mobile = false) {
  // DC49 DUSK: before any ground material is made (see applyBlueHour).
  try {
    applyBlueHour(scene);
  } catch (e) {
    console.warn("dubai dusk", e);
  }
  const root = new T.Group();
  root.name = "dubai-ground";
  dubaiCrossings.length = 0;
  // Fine street detail (curbs, markings, signals) only where it can be seen
  // up close: inside the play ring plus a margin.
  const NEAR = 345;
  const near = (x, z) => Math.hypot(x, z) < NEAR;
  const aniso = mobile ? 4 : 8;

  const K = {
    // DC50 COLOR: cooler, less saturated limestone so the floor stops
    // reading as tan daylight; the promenade stays the palest for contrast.
    plaza: col(0xc9c0b2),
    side: col(0xb2aba1),
    prom: col(0xdcd6cb),
    terr: col(0xd2c8b8),
    serv: col(0x8c8781),
    far: col(0xa9a197),
  };
  const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const smooth = (a, b, x) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const rectOut = (x, z, r) => Math.max(r[0] - x, x - r[1], r[2] - z, z - r[3]);
  function zone(x, z, y, rdv) {
    let c = K.plaza;
    const sv = Math.min(rectOut(x, z, MALL), rectOut(x, z, SOUK));
    c = lerp3(c, K.serv, 1 - smooth(6, 9, sv));
    c = lerp3(c, K.terr, Math.min(1, y / 3));
    c = lerp3(c, K.side, 1 - smooth(3, 6.5, rdv));
    if (!inLake(x, z)) c = lerp3(c, K.prom, 1 - smooth(10, 16, lakeEdge(x, z).d));
    const n = 0.5 + 0.25 * (Math.sin(x * 0.05 + Math.cos(z * 0.031) * 2) + Math.sin(z * 0.043 + x * 0.017));
    const k = 0.94 + 0.08 * n;
    return [c[0] * k, c[1] * k, c[2] * k];
  }

  // ---- floor (one indexed mesh, fine grid + coarse outer ring)
  const R = 336,
    cell = mobile ? 7 : 3;
  function axis(lo, hi, step, extra) {
    const a = [];
    const n = Math.round((hi - lo) / step);
    for (let i = 0; i <= n; i++) a.push({ v: lo + ((hi - lo) * i) / n, ex: false });
    for (const e of extra) if (e > lo && e < hi) a.push({ v: e, ex: true });
    a.sort((p, q) => p.v - q.v);
    const out = [];
    for (const q of a) {
      const last = out[out.length - 1];
      if (last && q.v - last.v < step * 0.3) {
        if (q.ex && !last.ex) out[out.length - 1] = q;
        else if (q.ex && last.ex && q.v - last.v > 0.05) out.push(q);
        continue;
      }
      out.push(q);
    }
    return out.map((q) => q.v);
  }
  // fine cells inside the boulevard loop and the lake, double size beyond it
  // (flat y 0 streets whose roads and curbs cover the coarser cut)
  const F = 192;
  const axis2 = (extra) => [...axis(-R, -F, cell * 2, []), ...axis(-F, F, cell, extra).slice(1, -1), ...axis(F, R, cell * 2, [])];
  const xs = axis2([BR.x0, BR.x1, TER.x0 - APRON, TER.x0, TER.x1, TER.x1 + APRON]);
  const zs = axis2([BR.z0, BR.z1, TER.z0 - APRON, TER.z0, TER.z1, TER.z1 + APRON]);
  const pos = [],
    uv = [],
    fcol = [],
    idx = [];
  const NX = xs.length,
    NZ = zs.length;
  const onRoad = new Uint8Array(NX * NZ),
    deep = new Uint8Array(NX * NZ);
  for (let j = 0; j < NZ; j++)
    for (let i = 0; i < NX; i++) {
      let x = xs[i],
        z = zs[j];
      if (!inBridge(x, z, 0.01) && inLake(x, z)) {
        const e = lakeEdge(x, z);
        if (e.d < cell * 0.8) {
          x = e.x;
          z = e.z;
        } else deep[j * NX + i] = 1;
      }
      const y = gy(x, z);
      const rdv = roadD(x, z);
      onRoad[j * NX + i] = rdv < -0.4 ? 1 : 0;
      pos.push(x, y, z);
      uv.push(x / 4, z / 4);
      fcol.push(...zone(x, z, y, rdv));
    }
  const P = (k) => [pos[3 * k], pos[3 * k + 2]];
  function keepTri(a, b, c) {
    if (onRoad[a] && onRoad[b] && onRoad[c]) return false;
    if (deep[a] || deep[b] || deep[c]) return false;
    const pa = P(a),
      pb = P(b),
      pc = P(c);
    const cx = (pa[0] + pb[0] + pc[0]) / 3,
      cz = (pa[1] + pb[1] + pc[1]) / 3;
    if (inBridge(cx, cz)) return false;
    return !inLake(cx, cz);
  }
  for (let j = 0; j < NZ - 1; j++)
    for (let i = 0; i < NX - 1; i++) {
      const a = j * NX + i,
        b = a + 1,
        c = a + NX,
        d = c + 1;
      // vertical-order (a, c, b) faces up for x east / z south
      if (keepTri(a, c, b)) idx.push(a, c, b);
      if (keepTri(b, c, d)) idx.push(b, c, d);
    }
  // bridge deck top (exactly the bridge rect, flush with the terrace)
  {
    const base = pos.length / 3;
    const kd = K.terr;
    for (const [x, z] of [
      [BR.x0, BR.z0],
      [BR.x0, BR.z1],
      [BR.x1, BR.z1],
      [BR.x1, BR.z0],
    ]) {
      pos.push(x, BY, z);
      uv.push(x / 4, z / 4);
      fcol.push(...kd);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  // coarse outer ring to the horizon
  {
    const R2 = 900;
    const ring = (lo, hi, n) => Array.from({ length: n + 1 }, (_, i) => lo + ((hi - lo) * i) / n);
    const ox = [...ring(-R2, -R, 5), ...ring(-R, R, 6).slice(1, -1), ...ring(R, R2, 5)];
    const base = pos.length / 3,
      N = ox.length;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const x = ox[i],
          z = ox[j];
        pos.push(x, gy(x, z), z);
        uv.push(x / 4, z / 4);
        const n = 0.93 + 0.06 * Math.sin(x * 0.013 + z * 0.021);
        fcol.push(K.far[0] * n, K.far[1] * n, K.far[2] * n);
      }
    for (let j = 0; j < N - 1; j++)
      for (let i = 0; i < N - 1; i++) {
        if (ox[i] >= -R && ox[i + 1] <= R && ox[j] >= -R && ox[j + 1] <= R) continue;
        const a = base + j * N + i,
          b = a + 1,
          c = a + N,
          d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
  }
  const fg = new T.BufferGeometry();
  fg.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  fg.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  fg.setAttribute("color", new T.Float32BufferAttribute(fcol, 3));
  fg.setIndex(idx);
  fg.computeVertexNormals();
  const floorMat = new T.MeshStandardMaterial({ map: slabTexture(aniso), vertexColors: true, roughness: 0.78, metalness: 0 });
  // 112 m tiles: a phone chase view draws ~1/4 of the floor instead of all of it.
  // The horizon ring beyond R goes in four quadrant meshes.
  const floorKey = (x, z, t) => (Math.max(Math.abs(x), Math.abs(z)) > R ? -1 - (x > 0 ? 1 : 0) - (z > 0 ? 2 : 0) : tileOf(x, z, t));
  for (const m of tileIndexed(fg, 112, floorMat, "dubai-floor", (o) => (o.receiveShadow = true), floorKey)) root.add(m);

  // ---- junctions and crossings
  const junctions = [];
  for (const ri of ROADS) {
    if (ri.closed) continue;
    for (const sEnd of [0, ri.len]) {
      const [ex, ez] = pointAt(ri, sEnd);
      for (const rj of ROADS) {
        if (rj === ri) continue;
        const pr = projectRoad(rj, ex, ez);
        if (pr.d < rj.hw + 4) junctions.push({ a: ri, sa: sEnd, b: rj, sb: pr.s, x: ex, z: ez, tee: true });
      }
    }
  }
  // true X crossings between segments of two roads
  for (const ri of ROADS)
    for (const rj of ROADS) {
      if (rj.idx <= ri.idx) continue;
      for (let i = 0; i < ri.segN; i++)
        for (let j = 0; j < rj.segN; j++) {
          const a = ri.pts[i],
            b = ri.pts[(i + 1) % ri.pts.length],
            c = rj.pts[j],
            d = rj.pts[(j + 1) % rj.pts.length];
          const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
          if (Math.abs(den) < 1e-9) continue;
          const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
          const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
          if (t < 0 || t > 1 || u < 0 || u > 1) continue;
          const x = a[0] + (b[0] - a[0]) * t,
            z = a[1] + (b[1] - a[1]) * t;
          if (junctions.some((q) => Math.hypot(q.x - x, q.z - z) < 8)) continue;
          const sa = ri.cum[i] + t * (ri.cum[i + 1] - ri.cum[i]),
            sb = rj.cum[j] + u * (rj.cum[j + 1] - rj.cum[j]);
          junctions.push({ a: ri, sa, b: rj, sb, x, z, tee: false });
        }
    }
  // per road: junction stations (s, other half width), crossings
  for (const rd of ROADS) {
    rd.jn = [];
    rd.cross = [];
  }
  for (const j of junctions) {
    j.a.jn.push({ s: j.sa, ohw: j.b.hw, tee: j.tee, endOfA: j.tee });
    j.b.jn.push({ s: j.sb, ohw: j.a.hw, tee: false });
  }
  const addCross = (rd, s, kind, jS) => {
    if (!rd.closed && (s < 4 || s > rd.len - 4)) return;
    if (rd.cross.some((c) => sDist(rd, c.s, s) < 12)) return;
    const [cx, cz] = pointAt(rd, s);
    if (Math.hypot(cx, cz) > NEAR - 15 || inLake(cx, cz)) return;
    rd.cross.push({ s: wrapS(rd, s), kind, jS });
  };
  for (const rd of ROADS)
    for (const q of rd.jn) {
      const off = q.ohw + 3.2;
      addCross(rd, q.s - off, "junction", q.s);
      addCross(rd, q.s + off, "junction", q.s);
    }
  // midblock crossings at the main plazas (spawn, Opera, Burj, Mall, Souk)
  const POI = [
    [-137, 62],
    [-97, 120],
    [-83, -150],
    [90, -150],
    [150, 60],
    [-150, -60],
    [60, 150],
  ];
  for (const [px, pz] of POI) {
    let best = null;
    for (const rd of ROADS) {
      const pr = projectRoad(rd, px, pz);
      if (pr.d < 45 && (!best || pr.d < best.pr.d)) best = { rd, pr };
    }
    if (!best) continue;
    const { rd, pr } = best;
    if (rd.jn.some((q) => sDist(rd, q.s, pr.s) < q.ohw + 25)) continue;
    addCross(rd, pr.s, "mid", null);
  }
  const nearCross = (rd, s, m) => rd.cross.some((c) => sDist(rd, c.s, s) < m);
  // Which approaches stop at a crossing: +1 = traffic moving +s (right-hand,
  // offsets > 0), -1 = traffic moving -s. Junction crossings stop the traffic
  // heading into the junction; midblock crossings stop both.
  const approaches = (rd, c) => {
    if (c.kind === "mid") return [1, -1];
    const ahead = rd.closed ? wrapS(rd, c.jS - c.s) < rd.len / 2 : c.s < c.jS;
    return [ahead ? 1 : -1];
  };

  // ---- road ribbons (B roads stop exactly at the edge of the road they
  // meet, so two ribbons never overlap)
  const rp = [],
    ruv = [],
    rn = [],
    ri2 = [];
  for (const rd of ROADS) {
    const step = mobile ? 4 : 2.5;
    const n = Math.max(1, Math.ceil(rd.len / step));
    const keep = (s) => {
      if (rd.group === "A") return true;
      const [x, z] = pointAt(rd, s);
      return roadD(x, z, rd.idx, rd.prio) >= 0;
    };
    const ss = [];
    for (let k = 0; k <= n; k++) {
      const s = (rd.len * k) / n;
      const kp = keep(s);
      const prev = ss[ss.length - 1];
      if (prev && prev.kp !== kp) {
        let lo = prev.s,
          hi = s;
        for (let it = 0; it < 24; it++) {
          const m = (lo + hi) / 2;
          if (keep(m) === prev.kp) lo = m;
          else hi = m;
        }
        ss.push({ s: (lo + hi) / 2, kp: true });
      }
      ss.push({ s, kp });
    }
    for (let k = 0; k + 1 < ss.length; k++) {
      if (!ss[k].kp || !ss[k + 1].kp) continue;
      const base = rp.length / 3;
      for (const s of [ss[k].s, ss[k + 1].s]) {
        const f = frame(rd, s);
        for (const o of [-rd.hw, rd.hw]) {
          const x = f.x + f.rx * o,
            z = f.z + f.rz * o;
          rp.push(x, gy(x, z) + 0.02, z);
          rn.push(0, 1, 0);
          ruv.push(s / 6, o / 6);
        }
      }
      ri2.push(base, base + 1, base + 3, base, base + 3, base + 2);
    }
  }
  const rg = new T.BufferGeometry();
  rg.setAttribute("position", new T.Float32BufferAttribute(rp, 3));
  rg.setAttribute("normal", new T.Float32BufferAttribute(rn, 3));
  rg.setAttribute("uv", new T.Float32BufferAttribute(ruv, 2));
  // winding: fix so faces point up
  {
    const ia = ri2;
    for (let t = 0; t < ia.length; t += 3) {
      const A = ia[t],
        B = ia[t + 1],
        C = ia[t + 2];
      const ux = rp[3 * B] - rp[3 * A],
        uz = rp[3 * B + 2] - rp[3 * A + 2];
      const vx = rp[3 * C] - rp[3 * A],
        vz = rp[3 * C + 2] - rp[3 * A + 2];
      if (uz * vx - ux * vz < 0) {
        ia[t + 1] = C;
        ia[t + 2] = B;
      }
    }
  }
  rg.setIndex(ri2);
  const roadMat = new T.MeshStandardMaterial({ map: asphaltTexture(aniso), color: 0xb8b2ab, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  for (const m of tileIndexed(rg, 224, roadMat, "dubai-roads", (o) => (o.receiveShadow = true))) root.add(m);

  // ---- markings
  const M = new Build();
  const WH = col(0xf2efe6),
    YE = col(0xe8b830),
    TAC = col(0xd9a92c),
    INL = col(0x5d5249),
    BRS = col(0xb08a4a);
  const my = (x, z) => gy(x, z) + 0.032;
  function piece(rd, s0, s1, o0, o1, k) {
    const f0 = frame(rd, s0),
      f1 = frame(rd, s1);
    const p = (f, o) => {
      const x = f.x + f.rx * o,
        z = f.z + f.rz * o;
      return [x, my(x, z), z];
    };
    M.quad(p(f0, o0), p(f0, o1), p(f1, o1), p(f1, o0), k, [0, 1, 0]);
  }
  function line(rd, off, w, on, gap, k) {
    const solid = gap === 0;
    const len = solid ? 3 : on;
    const per = solid ? 3 : on + gap;
    for (let s = 0; s + len <= rd.len + 0.01; s += per) {
      const sm = s + len / 2;
      if (nearCross(rd, sm, 2.6 + len / 2)) continue;
      const f = frame(rd, sm);
      if (!near(f.x, f.z) || roadD(f.x + f.rx * off, f.z + f.rz * off, rd.idx) < 0.4) continue;
      piece(rd, s, s + len, off - w / 2, off + w / 2, k);
    }
  }
  function arrow(cx, cz, dx, dz, type) {
    const rx = -dz,
      rz = dx;
    const W = (u, v) => {
      const x = cx + dx * u + rx * v,
        z = cz + dz * u + rz * v;
      return [x, my(x, z) + 0.002, z];
    };
    const q = (u0, u1, v0, v1) => M.quad(W(u0, v0), W(u1, v0), W(u1, v1), W(u0, v1), WH, [0, 1, 0]);
    if (type === "S") {
      q(0, 3.2, -0.15, 0.15);
      M.tri(W(3.2, -0.55), W(5, 0), W(3.2, 0.55), WH, [0, 1, 0]);
    } else {
      q(0, 2.3, -0.15, 0.15);
      q(2.0, 2.3, -1.1, 1.1);
      M.tri(W(1.65, -1.1), W(2.65, -1.1), W(2.15, -1.9), WH, [0, 1, 0]);
      M.tri(W(1.65, 1.1), W(2.65, 1.1), W(2.15, 1.9), WH, [0, 1, 0]);
    }
  }
  for (const rd of ROADS) {
    const med = rd.median;
    const lanes = Math.max(1, Math.floor((rd.hw - med - 0.5) / 3.4));
    const lw = (rd.hw - med - 0.5) / lanes;
    rd.lanes = lanes;
    rd.lw = lw;
    // edges and dividers
    line(rd, rd.hw - 0.45, 0.15, 3, 0, WH);
    line(rd, -(rd.hw - 0.45), 0.15, 3, 0, WH);
    if (med) {
      line(rd, med + 0.3, 0.15, 3, 0, YE);
      line(rd, -(med + 0.3), 0.15, 3, 0, YE);
    } else line(rd, 0, 0.15, 3, 6, WH);
    for (let l = 1; l < lanes; l++) {
      line(rd, med + l * lw, 0.13, 3, 6, WH);
      line(rd, -(med + l * lw), 0.13, 3, 6, WH);
    }
    // crossings: zebra, stop lines, arrows, tactile strips
    for (const c of rd.cross) {
      for (let o = -rd.hw + 0.7; o + 0.5 <= rd.hw - 0.6; o += 1.0) piece(rd, c.s - 2, c.s + 2, o, o + 0.5, WH);
      const f = frame(rd, c.s);
      for (const sg of [1, -1]) {
        // tactile strips on both kerbs
        piece(rd, c.s - 2, c.s + 2, sg * (rd.hw + 0.25), sg * (rd.hw + 0.85), TAC);
      }
      // approaches: +s traffic (right side, offsets > 0) stops before c.s;
      // -s traffic (offsets < 0) stops after it.
      for (const sg of approaches(rd, c)) {
        const sStop = c.s - sg * 3.5;
        piece(rd, sStop - 0.25, sStop + 0.25, sg > 0 ? med + 0.1 : -(rd.hw - 0.3), sg > 0 ? rd.hw - 0.3 : -(med + 0.1), WH);
        const fa = frame(rd, sStop - sg * 9);
        const dx = fa.dx * sg,
          dz = fa.dz * sg;
        const tee = rd.jn.some((q) => q.endOfA && sDist(rd, q.s, c.jS ?? -99) < 1);
        for (let l = 0; l < lanes; l++) {
          const o = sg * (med + (l + 0.5) * lw);
          arrow(fa.x + fa.rx * o, fa.z + fa.rz * o, dx, dz, tee ? "LR" : "S");
        }
        dubaiCrossings.push({ x: f.x, z: f.z, dx: fa.dx * sg, dz: fa.dz * sg, group: rd.group, road: rd.idx, s: c.s, stop: sStop });
      }
    }
  }

  // ---- lit details
  const D = new Build();
  const G = new Build();
  const GRAN = col(0xcfc7b8),
    GRAN_T = col(0xddd5c6),
    BLK = col(0x26272a),
    PAINTW = col(0xf0eee8),
    STEEL = col(0xb9bdc2),
    DARK = col(0x1d1e21),
    CONC = col(0xc9c2b4),
    RED = col(0xc8302a),
    QUAY = col(0xb3a690),
    QUAY_W = col(0x6c6357),
    TRAV = col(0xe6d8bf),
    TRAV_D = col(0xc8b89c),
    FASCIA = col(0xd9caae),
    UNDER = col(0x8d8376),
    MEDTOP = col(0x8a7a5e);

  // Continuous runs: consecutive pieces with the same look, contiguous ends,
  // the same heading (< 1.5 deg) and a straight height profile are merged
  // into one long segment, so a straight curb or median is a few boxes.
  function runner(hw, caps) {
    let r = null;
    const flush = () => {
      if (r) D.seg(r.ax, r.az, r.bx, r.bz, hw, r.ya + r.h0, r.ya + r.h1, r.yb + r.h0, r.yb + r.h1, r.k, r.kt, false, caps);
      r = null;
    };
    return {
      flush,
      add(ax, az, bx, bz, ya, yb, h0, h1, k, kt) {
        if (r && r.k === k && r.kt === kt && r.h0 === h0 && r.h1 === h1 && Math.hypot(ax - r.bx, az - r.bz) < 0.02) {
          const d0x = r.bx - r.ax, d0z = r.bz - r.az, d1x = bx - ax, d1z = bz - az;
          const cr = Math.abs(d0x * d1z - d0z * d1x) / ((Math.hypot(d0x, d0z) * Math.hypot(d1x, d1z)) || 1);
          const L0 = Math.hypot(d0x, d0z), L1 = Math.hypot(d1x, d1z);
          const slope0 = (r.yb - r.ya) / (L0 || 1), slope1 = (yb - ya) / (L1 || 1);
          if (cr < 0.026 && d0x * d1x + d0z * d1z > 0 && Math.abs(slope0 - slope1) < 0.002 && Math.abs(ya - r.yb) < 0.01) {
            r.bx = bx;
            r.bz = bz;
            r.yb = yb;
            return;
          }
        }
        flush();
        r = { ax, az, bx, bz, ya, yb, h0, h1, k, kt };
      },
    };
  }

  // curbs (granite; painted black/white within 30 m of junctions; dropped at crossings)
  const cstep = mobile ? 5 : 3;
  const curbRun = runner(0.15, false);
  for (const rd of ROADS) {
    for (const sg of [1, -1]) {
      const off = sg * (rd.hw + 0.15);
      for (let s = 0; s < rd.len - 0.01; s += cstep) {
        const s1 = Math.min(rd.len, s + cstep),
          sm = (s + s1) / 2;
        const f = frame(rd, sm);
        const cx = f.x + f.rx * off,
          cz = f.z + f.rz * off;
        if (!near(cx, cz) || roadD(cx, cz, rd.idx) < 0.35 || inLake(cx, cz) || inBridge(cx, cz, 1)) {
          curbRun.flush();
          continue;
        }
        const a = frame(rd, s),
          b = frame(rd, s1);
        const ax = a.x + a.rx * off,
          az = a.z + a.rz * off,
          bx = b.x + b.rx * off,
          bz = b.z + b.rz * off;
        const ya = gy(ax, az),
          yb = gy(bx, bz);
        const drop = nearCross(rd, sm, 2.2);
        const h = drop ? 0.05 : 0.16;
        const painted = rd.jn.some((q) => sDist(rd, q.s, sm) < q.ohw + 28);
        const k = painted ? (Math.floor(sm / cstep) % 2 ? BLK : PAINTW) : GRAN;
        if (drop || painted) {
          curbRun.flush();
          D.seg(ax, az, bx, bz, 0.15, ya - 0.05, ya + h, yb - 0.05, yb + h, k, painted ? k : GRAN_T, false, drop);
        } else curbRun.add(ax, az, bx, bz, ya, yb, -0.05, h, k, GRAN_T);
      }
      curbRun.flush();
    }
    // median kerb with steel guard rail
    if (rd.median) {
      const mstep = 6;
      const kerbRun = runner(rd.median, true),
        railRun = runner(0.04, false);
      for (let s = 0; s < rd.len - 0.01; s += mstep) {
        const s1 = Math.min(rd.len, s + mstep),
          sm = (s + s1) / 2;
        const a = frame(rd, s),
          b = frame(rd, s1);
        if (nearCross(rd, sm, 3.5) || rd.jn.some((q) => sDist(rd, q.s, sm) < q.ohw + 1.5) || !near(a.x, a.z) || roadD(a.x, a.z, rd.idx) < 0 || roadD(b.x, b.z, rd.idx) < 0) {
          kerbRun.flush();
          railRun.flush();
          continue;
        }
        const ya = gy(a.x, a.z),
          yb = gy(b.x, b.z);
        kerbRun.add(a.x, a.z, b.x, b.z, ya, yb, -0.05, 0.2, GRAN, MEDTOP);
        D.post(a.x, a.z, 0.06, ya + 0.2, ya + 0.85, STEEL);
        railRun.add(a.x, a.z, b.x, b.z, ya, yb, 0.6, 0.8, STEEL, STEEL);
      }
      kerbRun.flush();
      railRun.flush();
    }
    // Jersey barriers across open road ends (no junction there)
    if (!rd.closed)
      for (const sEnd of [0, rd.len]) {
        if (rd.jn.some((q) => Math.abs(q.s - sEnd) < 2) || !near(...pointAt(rd, sEnd))) continue;
        const f = frame(rd, sEnd === 0 ? 1.5 : rd.len - 1.5);
        for (let o = -rd.hw + 1; o < rd.hw - 0.5; o += 3.1) {
          const ax = f.x + f.rx * o,
            az = f.z + f.rz * o,
            bx = f.x + f.rx * (o + 3),
            bz = f.z + f.rz * (o + 3);
          const y = gy(ax, az);
          D.seg(ax, az, bx, bz, 0.32, y, y + 0.3, y, y + 0.3, CONC);
          D.seg(ax, az, bx, bz, 0.13, y + 0.3, y + 0.82, y, y + 0.82, CONC);
          // red and white chevron board
          const mx = (ax + bx) / 2,
            mz = (az + bz) / 2;
          const nx = f.dx * (sEnd === 0 ? 1 : -1),
            nz = f.dz * (sEnd === 0 ? 1 : -1);
          D.obox(mx, y + 1.15, mz, 1.6, 0.45, 0.04, nx, nz, PAINTW);
          for (let c = -2; c <= 2; c += 2) D.obox(mx + f.rx * c * 0.3, y + 1.15, mz + f.rz * c * 0.3, 0.22, 0.46, 0.05, nx, nz, RED);
        }
      }
  }

  // signals
  const lenses = [];
  const lensCol = {
    r: [col(0x2a0b07), col(0xff3a22, 3)],
    a: [col(0x2b1d06), col(0xffa828, 3)],
    g: [col(0x062a18), col(0x34ffa8, 3)],
    pr: [col(0x2a0b07), col(0xff4630, 2.5)],
    pg: [col(0x0a2a12), col(0x60ff90, 2.5)],
  };
  function lens(x, y, z, fx, fz, r, kind, group) {
    const start = G.count;
    G.disk(x, y, z, r, fx, fz, lensCol[kind][0], mobile ? 6 : 8);
    lenses.push({ start, count: G.count - start, kind, group });
  }
  function head(x, y, z, fx, fz, group) {
    D.obox(x, y, z, 0.38, 1.05, 0.28, fx, fz, DARK);
    D.obox(x - fx * 0.16, y, z - fz * 0.16, 0.56, 1.25, 0.04, fx, fz, col(0xd2a62a)); // yellow backboard
    const kinds = ["r", "a", "g"];
    for (let i = 0; i < 3; i++) {
      const ly = y + 0.32 - i * 0.32;
      lens(x + fx * 0.145, ly, z + fz * 0.145, fx, fz, 0.11, kinds[i], group);
      if (!mobile) D.obox(x + fx * 0.22, ly + 0.12, z + fz * 0.22, 0.26, 0.03, 0.16, fx, fz, DARK);
    }
  }
  function pedHead(x, y, z, fx, fz, group) {
    D.obox(x, y, z, 0.3, 0.62, 0.2, fx, fz, DARK);
    lens(x + fx * 0.105, y + 0.14, z + fz * 0.105, fx, fz, 0.1, "pr", group);
    lens(x + fx * 0.105, y - 0.14, z + fz * 0.105, fx, fz, 0.1, "pg", group);
  }
  for (const rd of ROADS)
    for (const c of rd.cross) {
      for (const sg of approaches(rd, c)) {
        const sPole = c.s - sg * 2.6;
        const f = frame(rd, sPole);
        const off = sg * (rd.hw + 0.9);
        const px = f.x + f.rx * off,
          pz = f.z + f.rz * off;
        if (roadD(px, pz, rd.idx) < 0.5 || inLake(px, pz)) continue;
        const y = gy(px, pz);
        const fx = -f.dx * sg,
          fz = -f.dz * sg; // faces approaching traffic
        D.box(px, pz, 0.5, 0.5, y, y + 0.25, CONC);
        D.box(px, pz, 0.18, 0.18, y + 0.25, y + 5.6, col(0x3a3c40));
        head(px + fx * 0.2, y + 3.0, pz + fz * 0.2, fx, fz, rd.group);
        // mast arm over the approach lanes
        const armL = Math.min(rd.hw - 1.5, 7.5);
        const ex = px - f.rx * sg * armL,
          ez = pz - f.rz * sg * armL;
        D.seg(px, pz, ex, ez, 0.07, y + 5.3, y + 5.45, y + 5.3, y + 5.45, col(0x3a3c40));
        head(ex, y + 4.65, ez, fx, fz, rd.group);
        if (armL > 4 && rd.group === "A" && !mobile) head(px - f.rx * sg * armL * 0.5, y + 4.65, pz - f.rz * sg * armL * 0.5, fx, fz, rd.group);
        // pedestrian head facing across the road
        pedHead(px - f.rx * sg * 0.2, y + 2.4, pz - f.rz * sg * 0.2, -f.rx * sg, -f.rz * sg, rd.group);
        // push-button box
        if (!mobile) D.obox(px + f.dx * sg * 0.14, y + 1.1, pz + f.dz * sg * 0.14, 0.14, 0.24, 0.1, f.dx * sg, f.dz * sg, col(0xd8b22a));
      }
    }

  // lake edge (after the Burj Lake promenade): a granite coping block with a
  // rounded nose, a shadow gap and a lower step, an inset sandstone fascia
  // with pilasters, a cyan glow line above the waterline and a wet band below
  // it, then a dark bronze balustrade (posts, handrail, bottom rail, ring and
  // baluster infill panel, sandstone piers every ~16 m) along the whole shore
  // except the bridge mouth. Heights follow groundAt, so the terrace edge rises
  // to y 3 with the aprons.
  const WY = -0.7; // dubai-lake.js water level
  const BRZ = col(0x2b2119),
    BRZ_T = col(0x5a4630),
    GLOWC = col(0x7ff4ff, 1.4);
  const BP = { position: [], normal: [], uv: [] };
  // Textured balustrade infill between A and B (bottom heights ya, yb).
  function panel(ax, az, ya, bx, bz, yb, h0, h1, u0) {
    const l = Math.hypot(bx - ax, bz - az) || 1;
    const nx = (bz - az) / l,
      nz = -(bx - ax) / l;
    const u1 = u0 + l / 1.3;
    const v = [
      [ax, ya + h0, az, u0, 0],
      [bx, yb + h0, bz, u1, 0],
      [bx, yb + h1, bz, u1, 1],
      [ax, ya + h1, az, u0, 1],
    ];
    for (const k of [0, 1, 2, 0, 2, 3]) {
      BP.position.push(v[k][0], v[k][1], v[k][2]);
      BP.normal.push(nx, 0, nz);
      BP.uv.push(v[k][3], v[k][4]);
    }
    return u1;
  }
  // Bronze railing run A->B: handrail, bottom rail, infill. Posts are placed
  // by the caller on a regular pitch.
  function rail(ax, az, ya, bx, bz, yb, u0) {
    D.seg(ax, az, bx, bz, 0.05, ya + 1.01, ya + 1.09, yb + 1.01, yb + 1.09, BRZ, BRZ_T, true, false);
    D.seg(ax, az, bx, bz, 0.03, ya + 0.08, ya + 0.13, yb + 0.08, yb + 0.13, BRZ, BRZ, false, false);
    return panel(ax, az, ya, bx, bz, yb, 0.13, 1.01, u0);
  }
  function pier(x, z, y, fx, fz) {
    D.obox(x, y + 0.62, z, 0.5, 1.24, 0.5, fx, fz, TRAV_D, false);
    D.obox(x, y + 1.3, z, 0.64, 0.12, 0.64, fx, fz, TRAV, true);
    G.obox(x, y + 1.39, z, 0.16, 0.06, 0.16, fx, fz, col(0xffb860, 3.2), false);
  }
  const postStep = mobile ? 3.2 : 2.4;
  const pierStep = 16;
  let uAcc = 0,
    sAcc = 0,
    nextPost = 0,
    nextPier = pierStep / 2;
  for (let i = 0; i < LN; i++) {
    const a0 = lakeOffPt(i, 0),
      a1 = lakeOffPt(i + 1, 0);
    const L0 = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]);
    const lp = (d, t) => {
      const p = lakeOffPt(i, d),
        q = lakeOffPt(i + 1, d);
      return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    };
    // fine steps only where the edge climbs the terrace aprons
    let flat = true;
    for (let t = 0; t <= 1.001; t += 0.0625) {
      const q = lp(0, t),
        r = lp(1, t);
      if (Math.abs(gy(q[0], q[1])) > 0.005 || Math.abs(gy(r[0], r[1])) > 0.005) flat = false;
    }
    const n = Math.max(1, Math.ceil(L0 / (flat ? 8 : 4)));
    const ex = a1[0] - a0[0],
      ez = a1[1] - a0[1];
    for (let k = 0; k < n; k++) {
      const t0 = k / n,
        t1 = (k + 1) / n;
      const e0 = lp(0, t0),
        e1 = lp(0, t1);
      const mx = (e0[0] + e1[0]) / 2,
        mz = (e0[1] + e1[1]) / 2;
      const segL = Math.hypot(e1[0] - e0[0], e1[1] - e0[1]);
      if (inBridge(mx, mz, 0.6)) {
        sAcc += segL;
        nextPost = sAcc;
        continue;
      }
      const y0 = gy(e0[0], e0[1]),
        y1 = gy(e1[0], e1[1]);
      const V = (d, t, dy) => {
        const p = lp(d, t);
        return [p[0], (t === t0 ? y0 : y1) + dy, p[1]];
      };
      const S = (d, dy) => [V(d, t0, dy), V(d, t1, dy)];
      const out = [mx - lp(-1, (t0 + t1) / 2)[0], 0, mz - lp(-1, (t0 + t1) / 2)[1]];
      const inn = [-out[0], 0, -out[2]];
      const up = [0, 1, 0],
        dn = [0, -1, 0];
      const face = (A, B, k2, h) => D.quad(A[0], A[1], B[1], B[0], k2, h);
      // coping block
      face(S(0.9, 0.14), S(-0.35, 0.14), GRAN_T, up);
      face(S(0.9, 0.14), S(0.9, -0.08), GRAN, out);
      face(S(-0.35, 0.14), S(-0.35, 0.0), GRAN_T, inn);
      face(S(-0.35, 0.0), S(-0.2, 0.0), QUAY_W, dn); // shadow gap
      face(S(-0.2, 0.0), S(-0.2, -0.2), QUAY_W, inn);
      // lower step
      face(S(-0.2, -0.2), S(-0.8, -0.2), GRAN, up);
      face(S(-0.8, -0.2), S(-0.8, -0.3), GRAN, inn);
      face(S(-0.8, -0.3), S(-0.66, -0.3), QUAY_W, dn);
      // inset fascia, glow line, wet band (absolute heights from the water)
      const W2 = (d, y) => {
        const p = lp(d, t0),
          q = lp(d, t1);
        return [
          [p[0], y, p[1]],
          [q[0], y, q[1]],
        ];
      };
      const fTop = S(-0.66, -0.3);
      const fBot = W2(-0.66, WY + 0.16);
      D.quad(fTop[0], fTop[1], fBot[1], fBot[0], FASCIA, inn);
      const gA = W2(-0.68, WY + 0.16),
        gB = W2(-0.68, WY + 0.09);
      G.quad(gA[0], gA[1], gB[1], gB[0], GLOWC, inn);
      const wA = W2(-0.66, WY + 0.09),
        wB = W2(-0.66, WY - 0.6);
      D.quad(wA[0], wA[1], wB[1], wB[0], QUAY_W, inn);
      // pilasters on the tall terrace walls
      if (Math.min(y0, y1) - 0.3 - (WY + 0.16) > 0.8 && k % 3 === 1) {
        const c0 = lp(-0.66, 0.5 * (t0 + t1)),
          c1 = lp(-0.8, 0.5 * (t0 + t1));
        const yc = (y0 + y1) / 2;
        D.seg(c0[0], c0[1], c1[0], c1[1], 0.24, WY + 0.09, yc - 0.3, WY + 0.09, yc - 0.3, TRAV_D, TRAV_D, false, false);
      }
      // balustrade on the coping at d 0.3
      const r0 = lp(0.3, t0),
        r1 = lp(0.3, t1);
      const yt0 = y0 + 0.14,
        yt1 = y1 + 0.14;
      uAcc = rail(r0[0], r0[1], yt0, r1[0], r1[1], yt1, uAcc);
      const el = Math.hypot(ex, ez) || 1;
      while (nextPost <= sAcc + segL) {
        const t = (nextPost - sAcc) / segL;
        const x = r0[0] + (r1[0] - r0[0]) * t,
          z = r0[1] + (r1[1] - r0[1]) * t,
          y = yt0 + (yt1 - yt0) * t;
        if (nextPier <= nextPost) {
          pier(x, z, y, ex / el, ez / el);
          nextPier += pierStep;
        } else D.obox(x, y + 0.55, z, 0.08, 1.1, 0.08, ex / el, ez / el, BRZ, false);
        nextPost += postStep;
      }
      sAcc += segL;
      // promenade inlays: dark granite border at the coping, a granite band
      // and a thin brass line further in
      for (const [d, w, k2] of [
        [1.2, 0.6, INL],
        [7.5, 0.5, INL],
        [8.4, 0.12, BRS],
      ]) {
        const p0 = lp(d - w / 2, t0),
          p1 = lp(d - w / 2, t1),
          q0 = lp(d + w / 2, t0),
          q1 = lp(d + w / 2, t1);
        const cx = (p0[0] + q1[0]) / 2,
          cz = (p0[1] + q1[1]) / 2;
        if (inLake(cx, cz) || roadD(cx, cz) < 1 || inRect(cx, cz, MALL, 1) || inRect(cx, cz, SOUK, 1) || inBridge(cx, cz, 1)) continue;
        const Y = (p) => [p[0], gy(p[0], p[1]) + 0.012, p[1]];
        M.quad(Y(p0), Y(p1), Y(q1), Y(q0), k2, up);
      }
    }
  }

  // bridge: fascia, underside, piers, balustrades, LED strips and lamps
  {
    const yb = BY - 0.9;
    const over = (x, z) => inLake(x, z);
    // fascia faces along both long sides and the underside (only over water)
    let zA = null;
    const zSpans = [];
    for (let z = BR.z0; z <= BR.z1 + 0.01; z += 1) {
      const w = over(BR.x0 - 0.5, z) || over(BR.x1 + 0.5, z) || over((BR.x0 + BR.x1) / 2, z);
      if (w && zA === null) zA = z;
      if ((!w || z >= BR.z1) && zA !== null) {
        zSpans.push([zA - 1, Math.min(BR.z1, z)]);
        zA = null;
      }
    }
    for (const [z0, z1] of zSpans) {
      D.quad([BR.x0, BY, z0], [BR.x0, BY, z1], [BR.x0, yb, z1], [BR.x0, yb, z0], FASCIA, [-1, 0, 0]);
      D.quad([BR.x1, BY, z0], [BR.x1, BY, z1], [BR.x1, yb, z1], [BR.x1, yb, z0], FASCIA, [1, 0, 0]);
      D.quad([BR.x0, yb, z0], [BR.x1, yb, z0], [BR.x1, yb, z1], [BR.x0, yb, z1], UNDER, [0, -1, 0]);
      // LED strips under the coping line
      G.seg(BR.x0 - 0.03, z0, BR.x0 - 0.03, z1, 0.03, BY - 0.32, BY - 0.26, BY - 0.32, BY - 0.26, col(0xffac50, 3.1));
      G.seg(BR.x1 + 0.03, z0, BR.x1 + 0.03, z1, 0.03, BY - 0.32, BY - 0.26, BY - 0.32, BY - 0.26, col(0xffac50, 3.1));
      // piers
      for (let z = z0 + 5; z < z1 - 3; z += 9) {
        for (const x of [BR.x0 + 2.5, BR.x1 - 2.5]) D.box(x, z, 1.1, 1.1, -3, yb, TRAV_D);
        D.box((BR.x0 + BR.x1) / 2, z, BR.x1 - BR.x0 - 3, 0.9, yb - 0.6, yb, TRAV_D);
      }
      // balustrades: stone plinth, the shore's dark bronze railing with its
      // ring infill, sandstone piers at the ends, warm handrail LED
      for (const [x, sg] of [
        [BR.x0 + 0.25, -1],
        [BR.x1 - 0.25, 1],
      ]) {
        D.seg(x, z0, x, z1, 0.18, BY, BY + 0.18, BY, BY + 0.18, TRAV, TRAV, false, false); // stone plinth
        rail(x, z0, BY + 0.18, x, z1, BY + 0.18, 0);
        G.seg(x - sg * 0.06, z0, x - sg * 0.06, z1, 0.015, BY + 1.17, BY + 1.19, BY + 1.17, BY + 1.19, col(0xffb860, 2.6), col(0xffb860, 2.6), false, false);
        for (let z = z0 + 2.4; z < z1 - 1; z += 2.4) D.obox(x, BY + 0.18 + 0.55, z, 0.08, 1.1, 0.08, 0, 1, BRZ, false);
        for (const z of [z0 + 0.3, z1 - 0.3]) pier(x, z, BY + 0.18, 0, 1);
        // lamps
        for (let z = z0 + 6; z < z1 - 2; z += 12) {
          const lx = x + sg * 0.05;
          D.box(lx, z, 0.14, 0.14, BY + 0.18, BY + 4.6, col(0x45474b));
          D.seg(lx, z, lx - sg * 0.9, z, 0.04, BY + 4.5, BY + 4.6, BY + 4.5, BY + 4.6, col(0x45474b));
          D.box(lx - sg * 0.9, z, 0.42, 0.42, BY + 4.35, BY + 4.5, col(0x45474b));
          G.box(lx - sg * 0.9, z, 0.36, 0.36, BY + 4.28, BY + 4.35, col(0xffc778, 4.3));
        }
      }
    }
    // centre inlay lines on the deck
    for (const x of [BR.x0 + 4, BR.x1 - 4]) {
      M.quad([x - 0.2, BY + 0.012, BR.z0], [x - 0.2, BY + 0.012, BR.z1], [x + 0.2, BY + 0.012, BR.z1], [x + 0.2, BY + 0.012, BR.z0], INL, [0, 1, 0]);
    }
  }

  // stairs on the terrace aprons (decorative flights over the ramp, which
  // stays walkable), with cheek walls and steel handrails
  const stairs = [];
  const CAND = [
    { x: TER.x0, z: -68, dx: -1, dz: 0, w: 10 },
    { x: TER.x1, z: -66, dx: 1, dz: 0, w: 7 },
    { x: TER.x1, z: 25, dx: 1, dz: 0, w: 6 },
    { x: 70, z: TER.z0, dx: 0, dz: -1, w: 8 },
  ];
  for (const c of CAND) {
    const y0 = gy(c.x - c.dx * 0.5, c.z - c.dz * 0.5);
    let run = 0;
    while (run < 30 && gy(c.x + c.dx * run, c.z + c.dz * run) > 0.02) run += 0.5;
    const yEnd = gy(c.x + c.dx * run, c.z + c.dz * run);
    const rise = y0 - yEnd;
    if (rise < 1 || run < 4) continue;
    const rx = -c.dz,
      rz = c.dx;
    const hw = c.w / 2;
    let ok = true;
    for (const t of [0, run])
      for (const o of [-hw - 0.5, hw + 0.5]) {
        const x = c.x + c.dx * t + rx * o,
          z = c.z + c.dz * t + rz * o;
        if (inLake(x, z) || roadD(x, z) < 0.5 || inRect(x, z, MALL) || inRect(x, z, SOUK)) ok = false;
      }
    if (!ok) continue;
    const n = Math.max(3, Math.round(rise / 0.16));
    const at = (t, o) => [c.x + c.dx * t + rx * o, c.z + c.dz * t + rz * o];
    for (let k = 0; k < n; k++) {
      const t0 = (run * k) / n,
        t1 = (run * (k + 1)) / n;
      const top = y0 - (rise * k) / n;
      const [ax, az] = at(t0, 0),
        [bx, bz] = at(t1, 0);
      const bot = gy(bx, bz) - 0.05;
      D.seg(ax, az, bx, bz, hw, bot, top, bot, top, TRAV_D, TRAV);
      // dark anti-slip nosing
      const [nx0, nz0] = at(t0 + 0.02, 0),
        [nx1, nz1] = at(t0 + 0.08, 0);
      M.quad([nx0 - rx * hw, top + 0.006, nz0 - rz * hw], [nx0 + rx * hw, top + 0.006, nz0 + rz * hw], [nx1 + rx * hw, top + 0.006, nz1 + rz * hw], [nx1 - rx * hw, top + 0.006, nz1 - rz * hw], INL, [0, 1, 0]);
    }
    const lineY = (t) => y0 - (rise * t) / run;
    const rails = c.w >= 8 ? [-hw - 0.25, 0, hw + 0.25] : [-hw - 0.25, hw + 0.25];
    for (const o of rails) {
      const [ax, az] = at(0, o),
        [bx, bz] = at(run, o);
      if (o !== 0) D.seg(ax, az, bx, bz, 0.25, lineY(0) - 0.6, lineY(0) + 0.55, yEnd - 0.05, yEnd + 0.55, TRAV_D, TRAV); // cheek wall
      const base = o === 0 ? 0 : 0.55;
      D.seg(ax, az, bx, bz, 0.035, lineY(0) + 0.95, lineY(0) + 1.0, yEnd + 0.95, yEnd + 1.0, STEEL);
      for (let t = 0.3; t <= run - 0.2; t += 1.8) {
        const [px, pz] = at(t, o);
        const y = lineY(t);
        D.box(px, pz, 0.05, 0.05, y + base - 0.05, y + 0.97, STEEL);
      }
    }
    stairs.push({ x0: c.x, z0: c.z, dx: c.dx, dz: c.dz, run: +run.toFixed(1), width: c.w, top: +y0.toFixed(2), bottom: +yEnd.toFixed(2) });
  }

  // ---- output: every layer in tiles (frustum culled by three.js), small
  // detail also dropped past a distance in update(). Groups are what arena.js
  // hides as clutter, so the per-tile visibility never fights it.
  // DC43 SPEED: dubai-batch.js merges the tiles of a layer into one draw and
  // culls them one by one, so phones use small tiles for tight culling.
  const FINE_TILE = mobile ? 64 : 192;
  const tiled = [];
  function layer(name, meshes, far) {
    const grp = new T.Group();
    grp.name = name;
    for (const m of meshes) {
      grp.add(m);
      tiled.push({ m, far });
    }
    root.add(grp);
    return grp;
  }
  const soup = (B) => ({ position: [new Float32Array(B.p), 3], normal: [new Float32Array(B.n), 3], color: [new Float32Array(B.c), 3] });
  const markMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  const marksG = layer("dubai-markings", tileSoup(soup(M), FINE_TILE, markMat, "dubai-markings", (o) => (o.receiveShadow = true)), mobile ? 95 : 300);
  const litMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.08 });
  const litG = layer(
    "dubai-ground-detail",
    tileSoup(soup(D), mobile ? 48 : 96, litMat, "dubai-ground-detail", (o) => {
      o.castShadow = !mobile;
      o.receiveShadow = true;
    }),
    mobile ? 80 : 340,
  );
  const panelMat = new T.MeshStandardMaterial({ color: 0x2f241b, map: balusterTexture(aniso), alphaTest: 0.5, side: T.DoubleSide, metalness: 0.55, roughness: 0.42 });
  const BPs = { position: [new Float32Array(BP.position), 3], normal: [new Float32Array(BP.normal), 3], uv: [new Float32Array(BP.uv), 2] };
  const panelG = layer(
    "dubai-balustrade",
    BP.position.length ? tileSoup(BPs, FINE_TILE, panelMat, "dubai-balustrade", (o) => (o.castShadow = !mobile)) : [],
    mobile ? 120 : 300,
  );
  // glow keeps lens recolouring: map each source triangle to its tile slot
  const gSoup = soup(G);
  const gTri = G.p.length / 9;
  gSoup.tri = [new Float32Array(gTri * 3).map((_, i) => Math.floor(i / 3)), 1];
  const glowMat = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const glowMeshes = tileSoup(gSoup, FINE_TILE, glowMat, "dubai-ground-glow");
  layer("dubai-ground-glow", glowMeshes, mobile ? 190 : 1e9);
  const cAttr = glowMeshes[0]?.geometry.getAttribute("color");
  const triSlot = new Uint32Array(gTri);
  if (glowMeshes.length) {
    const ta = glowMeshes[0].geometry.getAttribute("tri").array;
    for (let i = 0; i < gTri; i++) triSlot[ta[3 * i]] = i;
    for (const m of glowMeshes) m.geometry.deleteAttribute("tri");
  }
  scene.add(root);

  // signal animation: recolour lens vertices only when a state changes
  let lastKey = "";
  function paint(time) {
    const sA = dubaiSignal("A", time),
      sB = dubaiSignal("B", time);
    const key = sA * 3 + sB + "";
    if (key === lastKey) return;
    lastKey = key;
    for (const L2 of lenses) {
      const v = L2.group === "A" ? sA : sB;
      const other = L2.group === "A" ? sB : sA;
      let on;
      if (L2.kind === "r") on = v === 0;
      else if (L2.kind === "a") on = v === 1;
      else if (L2.kind === "g") on = v === 2;
      else if (L2.kind === "pg") on = v === 0 && other === 2;
      else on = !(v === 0 && other === 2);
      const k = lensCol[L2.kind][on ? 1 : 0];
      for (let t = L2.start / 3; t < (L2.start + L2.count) / 3; t++) {
        const v = triSlot[t] * 3;
        for (let i = v; i < v + 3; i++) cAttr.setXYZ(i, k[0], k[1], k[2]);
      }
    }
    cAttr.needsUpdate = true;
  }
  if (cAttr) paint(0);

  const _cam = new T.Vector3();
  if (typeof window !== "undefined") window.__dubaiGround = { stairs, crossings: dubaiCrossings.length, junctions: junctions.length, roads: ROADS.length };

  return {
    root,
    stairs,
    clutter: [marksG, litG, panelG],
    update(dt, time, camera) {
      if (cAttr) paint(time ?? 0);
      if (!camera) return;
      const c = camera.getWorldPosition ? camera.getWorldPosition(_cam) : camera.position;
      for (const t of tiled) {
        const sp = t.m.geometry.boundingSphere;
        t.m.visible = c.distanceTo(sp.center) - sp.radius < t.far;
      }
    },
  };
}
