import * as T from "three";
import { prepare } from "./footprint.js";

// PARIS DC35 GARDENS: the Palais de Chaillot, the Trocadéro gardens and the
// Warsaw basin, on the slope down from the parvis to the Seine.
// References and what was taken from each: review/paris-GARDENS.md.
//
// Contract: x -255..32, z -105..201 is this lane's; the axis is z = 48 and
// everything faces +x toward the tower. x >= -30 stays flat and empty
// (spawn rollers and the tower view). Ground rises to 11 m on the parvis.
// Compressed scale (about 0.47 of real), original geometry only.
//
// Built straight in world coordinates. Merged per material and per region
// (centre, north wing, south wing); every region is a THREE.LOD with a near
// and a far level, phones start one level coarser.

const AZ = 48; // axis
const TOP = 11; // parvis and place
const MID = 7; // theatre forecourt and middle terrace
const CX = -70; // centre of the wing arcs
const R_IN = 113,
  R_OUT = 127,
  R_MID = 120;
const PHI0 = (14 * Math.PI) / 180,
  PHI1 = (80 * Math.PI) / 180;
const ROOF = 20; // wing roof
const PAV = { x0: -236, x1: -182, v0: 20, v1: 50, h: 24 };
const BASIN = { x0: -104, x1: -46, hw: 13, water: 0.3, rim: 0.62 };

export const GARDENS = { axisZ: AZ, top: TOP, terrace: MID, centre: [CX, AZ], wing: [R_IN, R_OUT], roof: ROOF, pavilion: PAV, basin: BASIN };

const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
const smooth = (t) => {
  t = clamp01(t);
  return t * t * (3 - 2 * t);
};

// Stepped profile on the axis (|v| <= 22): back steps, parvis, theatre
// wall with the flanking flights, middle terrace, cascade flight, basin.
function axisProfile(x, av) {
  if (x < -252) return 0;
  if (x < -236) return (TOP * (x + 252)) / 16;
  if (x < -172) return TOP;
  if (x < -152) return av < 10 ? MID : TOP - ((TOP - MID) * (x + 172)) / 20;
  if (x < -132) return MID;
  if (x < -104) return MID * (1 - (x + 132) / 28);
  return 0;
}
// Lawns either side: an eased slope from the parvis level to the river level.
function lawnProfile(x) {
  if (x <= -180) return TOP;
  if (x >= -96) return 0;
  return TOP * (1 - smooth((x + 180) / 84));
}

/** Pure terrain rise in metres (>= 0) at world (x, z). */
export function gardenHeight(x, z) {
  if (x >= -30 || x < -255 || z < -105 || z > 201) return 0;
  const v = z - AZ,
    av = Math.abs(v);
  const d = Math.hypot(x - CX, v);
  const mBowl = clamp01(1 - (d - R_IN) / 8);
  const mPlace = x < -172 ? clamp01(1 - (av - 20) / 8) : 0;
  const m = mBowl > mPlace ? mBowl : mPlace;
  if (m <= 0) return 0;
  let h;
  if (av <= 22) h = axisProfile(x, av);
  else if (av >= 26) h = lawnProfile(x);
  else {
    const t = (av - 22) / 4;
    h = axisProfile(x, av) * (1 - t) + lawnProfile(x) * t;
  }
  return h * m;
}

// ---------------------------------------------------------------------------
// Colours (linear-ish vertex colours; the floodlight glow is added on top).

const STONE = [0.8, 0.75, 0.66],
  STONE_L = [0.88, 0.84, 0.76],
  STONE_D = [0.6, 0.56, 0.5],
  PAVING = [0.62, 0.6, 0.56],
  PAVING_D = [0.58, 0.565, 0.53],
  STEP = [0.72, 0.69, 0.63],
  ROOFC = [0.42, 0.41, 0.4],
  GOLD = [0.95, 0.62, 0.2],
  BRONZE = [0.24, 0.19, 0.12],
  IRON = [0.035, 0.045, 0.04],
  BASIN_FLOOR = [0.08, 0.1, 0.11],
  TRUNK = [0.2, 0.16, 0.13];
const LAWN = [0.12, 0.19, 0.09],
  GRAVEL = [0.46, 0.41, 0.34];
const YEW = [0.05, 0.13, 0.06],
  TWIG = [0.2, 0.16, 0.13],
  PINE = [0.04, 0.1, 0.06];

// Night floodlighting: the inner faces of the wings and pavilions are lit
// from the gardens, the pavilion faces from the parvis. Returned per vertex
// and added as warm emission in the stone shader.
function flood(x, y, z, nx, ny, nz) {
  if (ny > 0.6) return 0.05;
  if (ny < -0.5) return 0.22;
  let dx = CX - x,
    dz = AZ - z,
    l = Math.hypot(dx, dz);
  if (l === 0) l = 1;
  const f = (nx * dx + nz * dz) / l;
  let px = -205 - x,
    pz = AZ - z,
    lp = Math.hypot(px, pz);
  if (lp === 0) lp = 1;
  const g = (nx * px + nz * pz) / lp;
  const a = f > 0 ? 0.1 + 0.42 * f : 0.04;
  const b = g > 0 && lp < 60 ? 0.12 + 0.4 * g : 0;
  return a > b ? a : b;
}

const _a = new T.Vector3(),
  _b = new T.Vector3(),
  _n = new T.Vector3(),
  _c = new T.Vector3();

// One growing indexed mesh per material. Quads take a hint normal and fix
// their own winding, so callers never think about it.
class Part {
  constructor(lit = false) {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.uv = [];
    this.idx = [];
    this.glow = lit ? null : [];
    this.extra = 0;
  }
  get n() {
    return this.pos.length / 3;
  }
  vert(x, y, z, nx, ny, nz, c) {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    if (this.glow) {
      const k = ny < -0.5 ? 0.7 : ny > 0.6 ? 1.02 : 1;
      this.col.push(c[0] * k, c[1] * k, c[2] * k);
      this.glow.push(flood(x, y, z, nx, ny, nz) + this.extra);
    } else this.col.push(c[0], c[1], c[2]);
    const ax = Math.abs(nx),
      ay = Math.abs(ny),
      az = Math.abs(nz);
    if (ay >= ax && ay >= az) this.uv.push(x / 3, z / 3);
    else if (ax >= az) this.uv.push(z / 3, y / 3);
    else this.uv.push(x / 3, y / 3);
  }
  // p0..p3 are [x,y,z]; hint is the wanted outward direction.
  quad(p0, p1, p2, p3, c, hx, hy, hz) {
    _a.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    _b.set(p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]);
    _n.crossVectors(_a, _b);
    if (_n.lengthSq() < 1e-12) {
      _b.set(p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]);
      _n.crossVectors(_a, _b);
      if (_n.lengthSq() < 1e-12) return;
    }
    _n.normalize();
    let flip = false;
    if (hx !== undefined && _n.x * hx + _n.y * hy + _n.z * hz < 0) {
      flip = true;
      _n.negate();
    }
    const i = this.n;
    for (const p of [p0, p1, p2, p3]) this.vert(p[0], p[1], p[2], _n.x, _n.y, _n.z, c);
    if (flip) this.idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
    else this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  // Eight corners: 0..3 bottom ring, 4..7 top ring (same order).
  hexa(k, c, bottom = false, top = true) {
    _c.set(0, 0, 0);
    for (const p of k) _c.x += p[0] / 8, _c.y += p[1] / 8, _c.z += p[2] / 8;
    const face = (a, b, cc, d) => {
      const hx = (a[0] + b[0] + cc[0] + d[0]) / 4 - _c.x,
        hy = (a[1] + b[1] + cc[1] + d[1]) / 4 - _c.y,
        hz = (a[2] + b[2] + cc[2] + d[2]) / 4 - _c.z;
      this.quad(a, b, cc, d, c, hx, hy, hz);
    };
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      face(k[i], k[j], k[j + 4], k[i + 4]);
    }
    if (top) face(k[4], k[5], k[6], k[7]);
    if (bottom) face(k[0], k[3], k[2], k[1]);
  }
  box(x0, x1, y0, y1, z0, z1, c, bottom = false) {
    this.hexa(
      [
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y0, z1],
        [x0, y0, z1],
        [x0, y1, z0],
        [x1, y1, z0],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      c,
      bottom,
    );
  }
  // Box centred at (cx, y0..y0+h, cz), w along local x, d along local z, turned by yaw.
  obox(cx, y0, cz, w, h, d, yaw, c) {
    const co = Math.cos(yaw),
      si = Math.sin(yaw);
    const k = [];
    for (const y of [y0, y0 + h])
      for (const [lx, lz] of [
        [-w / 2, -d / 2],
        [w / 2, -d / 2],
        [w / 2, d / 2],
        [-w / 2, d / 2],
      ])
        k.push([cx + lx * co + lz * si, y, cz - lx * si + lz * co]);
    this.hexa(k, c);
  }
  // A square-section beam from a to b, w wide (horizontal), t thick.
  beam(a, b, w, t, c, ends = true) {
    _a.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    _b.set(0, 1, 0);
    if (Math.abs(_a.y) > 0.95) _b.set(1, 0, 0);
    _n.crossVectors(_a, _b).normalize(); // side
    _c.crossVectors(_n, _a).normalize(); // up'
    const sx = (_n.x * w) / 2,
      sy = (_n.y * w) / 2,
      sz = (_n.z * w) / 2,
      ux = (_c.x * t) / 2,
      uy = (_c.y * t) / 2,
      uz = (_c.z * t) / 2;
    const ring = (p) => [
      [p[0] - sx - ux, p[1] - sy - uy, p[2] - sz - uz],
      [p[0] + sx - ux, p[1] + sy - uy, p[2] + sz - uz],
      [p[0] + sx + ux, p[1] + sy + uy, p[2] + sz + uz],
      [p[0] - sx + ux, p[1] - sy + uy, p[2] - sz + uz],
    ];
    const ra = ring(a),
      rb = ring(b);
    // hexa wants bottom ring then top ring with a shared winding; a beam's
    // "sides" are its four long faces, the caps are its ends.
    this.hexa([...ra, ...rb], c, ends, ends);
  }
  cyl(x, y0, z, r0, r1, h, n, c, cap = true) {
    const ang = (i) => (i / n) * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a0 = ang(i),
        a1 = ang(i + 1),
        am = (a0 + a1) / 2;
      const c0 = Math.cos(a0),
        s0 = Math.sin(a0),
        c1 = Math.cos(a1),
        s1 = Math.sin(a1);
      if (r1 > 0)
        this.quad(
          [x + c0 * r0, y0, z + s0 * r0],
          [x + c1 * r0, y0, z + s1 * r0],
          [x + c1 * r1, y0 + h, z + s1 * r1],
          [x + c0 * r1, y0 + h, z + s0 * r1],
          c,
          Math.cos(am),
          0.2,
          Math.sin(am),
        );
      else {
        // cone: one triangle as a degenerate quad would waste; push a tri.
        const tip = [x, y0 + h, z];
        _a.set(c1 * r0 - c0 * r0, 0, s1 * r0 - s0 * r0);
        _b.set(-c0 * r0, h, -s0 * r0);
        _n.crossVectors(_a, _b).normalize();
        if (_n.x * Math.cos(am) + _n.z * Math.sin(am) < 0) _n.negate();
        const i0 = this.n;
        this.vert(x + c0 * r0, y0, z + s0 * r0, _n.x, _n.y, _n.z, c);
        this.vert(x + c1 * r0, y0, z + s1 * r0, _n.x, _n.y, _n.z, c);
        this.vert(tip[0], tip[1], tip[2], _n.x, _n.y, _n.z, c);
        // winding: outward normal -> counter-clockwise seen from outside
        _a.set(c1 * r0 - c0 * r0, 0, s1 * r0 - s0 * r0);
        _b.set(tip[0] - x - c0 * r0, h, tip[2] - z - s0 * r0);
        _c.crossVectors(_a, _b);
        if (_c.dot(_n) >= 0) this.idx.push(i0, i0 + 1, i0 + 2);
        else this.idx.push(i0, i0 + 2, i0 + 1);
      }
    }
    if (cap && r1 > 0) {
      const i0 = this.n;
      this.vert(x, y0 + h, z, 0, 1, 0, c);
      for (let i = 0; i <= n; i++) this.vert(x + Math.cos(ang(i)) * r1, y0 + h, z + Math.sin(ang(i)) * r1, 0, 1, 0, c);
      for (let i = 0; i < n; i++) this.idx.push(i0, i0 + 2 + i, i0 + 1 + i);
    }
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new T.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(this.col, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(this.uv, 2));
    if (this.glow) g.setAttribute("glow", new T.Float32BufferAttribute(this.glow, 1));
    g.setIndex(this.n > 65535 ? new T.Uint32BufferAttribute(this.idx, 1) : new T.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const W = (v) => AZ + v;
// Night windows: most are dim behind the floodlit stone, a few glow warm.
const winK = (rand) => {
  const r = rand();
  return r < 0.35 ? 0.12 + rand() * 0.1 : r < 0.8 ? 0.3 + rand() * 0.25 : 0.65 + rand() * 0.3;
}; // axis-relative v to world z
const arc = (s, phi, r) => [CX - r * Math.cos(phi), AZ + s * r * Math.sin(phi)];

// ---------------------------------------------------------------------------
// Builders. Each takes the level L (0 full, 1 phone, 2 far) and the parts of
// one region: { stone, lit, leaf, lamp }.

function balustrade(p, x0, z0, x1, z1, yAt, L) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 0.5) return;
  const ux = (x1 - x0) / len,
    uz = (z1 - z0) / len;
  const y0 = yAt(x0, z0),
    y1 = yAt(x1, z1);
  const H = 1.05;
  // Solid ashlar parapet, as on the Trocadero flights (ref0.jpg), with a
  // wider pale coping up close. Replaces the old baluster runs (DC35 TERRACE:
  // the market chalets are paid for out of these indices).
  const w = L >= 2 ? 0.2 : 0.17;
  const nx = -uz * w,
    nz = ux * w;
  p.hexa(
    [
      [x0 - nx, y0 - 0.2, z0 - nz],
      [x0 + nx, y0 - 0.2, z0 + nz],
      [x1 + nx, y1 - 0.2, z1 + nz],
      [x1 - nx, y1 - 0.2, z1 - nz],
      [x0 - nx, y0 + H, z0 - nz],
      [x0 + nx, y0 + H, z0 + nz],
      [x1 + nx, y1 + H, z1 + nz],
      [x1 - nx, y1 + H, z1 - nz],
    ],
    L >= 2 ? STONE_L : STONE,
  );
  if (L < 2) p.beam([x0, y0 + H, z0], [x1, y1 + H, z1], 0.5, 0.14, STONE_L, false);
}

// A retaining wall face along x at z = zc, from x0..x1, top yTop(x), bottom yBot(x).
function wallX(p, x0, x1, zc, yTop, yBot, hz, c = STONE_D) {
  const n = Math.max(1, Math.ceil((x1 - x0) / 4));
  for (let i = 0; i < n; i++) {
    const a = x0 + ((x1 - x0) * i) / n,
      b = x0 + ((x1 - x0) * (i + 1)) / n;
    p.quad([a, yBot(a), zc], [b, yBot(b), zc], [b, yTop(b), zc], [a, yTop(a), zc], c, 0, 0, hz);
  }
}

// Flight descending toward +x: from x0 (y = yTop) to x1 (y = yBot), across z0..z1.
function stairs(p, x0, x1, z0, z1, yTop, yBot, rise, L) {
  const n = Math.max(1, Math.round((yTop - yBot) / rise));
  const dx = (x1 - x0) / n,
    dy = (yTop - yBot) / n;
  if (L >= 2) {
    p.quad([x0, yTop, z0], [x1, yBot, z0], [x1, yBot, z1], [x0, yTop, z1], STEP, 0, 1, 0);
    return n;
  }
  for (let i = 0; i < n; i++) {
    const a = x0 + dx * i,
      b = a + dx,
      top = yTop - dy * i,
      low = top - dy;
    const c = i % 2 ? STEP : PAVING;
    p.quad([a, top, z0], [b, top, z0], [b, top, z1], [a, top, z1], c, 0, 1, 0);
    p.quad([b, top, z0], [b, low - 0.02, z0], [b, low - 0.02, z1], [b, top, z1], STONE_D, 1, 0, 0);
  }
  return n;
}

function paving(p, x0, x1, z0, z1, y, tile, L) {
  const nx = L >= 2 ? 1 : Math.max(1, Math.round((x1 - x0) / tile)),
    nz = L >= 2 ? 1 : Math.max(1, Math.round((z1 - z0) / tile));
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const a = x0 + ((x1 - x0) * i) / nx,
        b = x0 + ((x1 - x0) * (i + 1)) / nx,
        c = z0 + ((z1 - z0) * j) / nz,
        d = z0 + ((z1 - z0) * (j + 1)) / nz;
      p.quad([a, y, c], [b, y, c], [b, y, d], [a, y, d], (i + j) % 2 ? PAVING : PAVING_D, 0, 1, 0);
    }
}

// Stylised standing figure on its feet at (x, y, z), facing yaw, s metres tall.
function figure(p, x, y, z, s, yaw, pose, c) {
  const co = Math.cos(yaw),
    si = Math.sin(yaw);
  const P = (lx, ly, lz) => [x + (lx * co + lz * si) * s, y + ly * s, z + (-lx * si + lz * co) * s];
  // legs, contrapposto
  p.beam(P(-0.07, 0, 0.02), P(-0.06, 0.5, 0), 0.08 * s, 0.09 * s, c);
  p.beam(P(0.08, 0, -0.04), P(0.06, 0.5, 0), 0.08 * s, 0.09 * s, c);
  // hips/drapery, torso, chest
  p.beam(P(0, 0.42, 0), P(0, 0.62, 0), 0.24 * s, 0.14 * s, c);
  p.beam(P(0, 0.6, 0), P(0, 0.84, 0.01), 0.21 * s, 0.12 * s, c);
  p.beam(P(0, 0.84, 0.01), P(0, 0.89, 0.01), 0.07 * s, 0.07 * s, c); // neck
  const head = P(0, 0.89, 0.015);
  p.obox(head[0], head[1], head[2], 0.1 * s, 0.12 * s, 0.11 * s, yaw, c);
  const sh = [P(-0.12, 0.82, 0), P(0.12, 0.82, 0)];
  const poses = [
    [P(-0.15, 0.62, 0.03), P(-0.14, 0.44, 0.06), P(0.15, 0.62, 0.03), P(0.13, 0.44, 0.08)], // at rest
    [P(-0.2, 1.0, 0.02), P(-0.2, 1.2, 0.05), P(0.15, 0.62, 0.03), P(0.12, 0.46, 0.08)], // one arm raised
    [P(-0.15, 0.66, 0.12), P(-0.05, 0.72, 0.26), P(0.15, 0.66, 0.12), P(0.05, 0.72, 0.26)], // offering
    [P(-0.22, 0.66, -0.03), P(-0.12, 0.56, 0.02), P(0.24, 0.98, 0.0), P(0.3, 1.14, 0.1)], // hip and reach
  ][pose % 4];
  p.beam(sh[0], poses[0], 0.055 * s, 0.055 * s, c);
  p.beam(poses[0], poses[1], 0.05 * s, 0.05 * s, c);
  p.beam(sh[1], poses[2], 0.055 * s, 0.055 * s, c);
  p.beam(poses[2], poses[3], 0.05 * s, 0.05 * s, c);
  if (pose % 4 === 2) {
    const q = P(0, 0.68, 0.28); // offered bowl
    p.obox(q[0], q[1], q[2], 0.12 * s, 0.08 * s, 0.12 * s, yaw, c);
  }
}

// Stylised quadruped (bull, deer, horse) standing at (x, y, z) facing yaw.
function beast(p, x, y, z, s, yaw, kind, c) {
  const co = Math.cos(yaw),
    si = Math.sin(yaw);
  const P = (lx, ly, lz) => [x + (lx * co + lz * si) * s, y + ly * s, z + (-lx * si + lz * co) * s];
  const bulk = kind === "bull" ? 1.3 : 0.85;
  const legH = kind === "deer" ? 0.62 : 0.5;
  p.beam(P(0, legH + 0.18, -0.55), P(0, legH + 0.2, 0.55), 0.34 * bulk * s, 0.38 * bulk * s, c); // body
  for (const [lx, lz] of [
    [-0.12, -0.45],
    [0.12, -0.45],
    [-0.12, 0.45],
    [0.12, 0.45],
  ])
    p.beam(P(lx, legH + 0.08, lz), P(lx * 0.9, 0, lz + (lz > 0 ? 0.06 : -0.04)), 0.08 * s, 0.09 * s, c);
  const neck = kind === "bull" ? [P(0, legH + 0.28, 0.55), P(0, legH + 0.3, 0.8)] : [P(0, legH + 0.3, 0.5), P(0, legH + 0.68, 0.72)];
  p.beam(neck[0], neck[1], 0.17 * bulk * s, 0.2 * bulk * s, c);
  const h0 = neck[1],
    h1 = kind === "bull" ? P(0, legH + 0.16, 0.98) : P(0, legH + 0.62, 0.95);
  p.beam(h0, h1, 0.13 * s, 0.13 * s, c);
  if (kind === "bull") {
    p.beam(P(-0.07, legH + 0.36, 0.84), P(-0.24, legH + 0.5, 0.8), 0.04 * s, 0.04 * s, c);
    p.beam(P(0.07, legH + 0.36, 0.84), P(0.24, legH + 0.5, 0.8), 0.04 * s, 0.04 * s, c);
  } else if (kind === "deer") {
    for (const sx of [-1, 1]) {
      p.beam(P(sx * 0.05, legH + 0.74, 0.76), P(sx * 0.2, legH + 1.02, 0.66), 0.03 * s, 0.03 * s, c);
      p.beam(P(sx * 0.14, legH + 0.9, 0.7), P(sx * 0.12, legH + 1.06, 0.84), 0.025 * s, 0.025 * s, c);
    }
  } else {
    p.beam(P(0, legH + 0.66, 0.6), P(0, legH + 0.36, 0.42), 0.04 * s, 0.12 * s, c); // mane
  }
  p.beam(P(0, legH + 0.26, -0.56), P(0, legH - 0.12, -0.7), 0.04 * s, 0.05 * s, c); // tail
}

function lampPost(r, x, z, L) {
  const y = gardenHeight(x, z);
  r.stone.extra = 0;
  if (L >= 2) {
    r.stone.box(x - 0.07, x + 0.07, y, y + 3.6, z - 0.07, z + 0.07, IRON);
  } else {
    r.stone.cyl(x, y, z, 0.2, 0.16, 0.5, 6, IRON, false);
    r.stone.cyl(x, y + 0.5, z, 0.07, 0.055, 3.1, L === 0 ? 6 : 4, IRON, false);
    r.stone.cyl(x, y + 3.95, z, 0.26, 0.04, 0.32, 6, IRON, false); // lantern cap
  }
  r.lamp.box(x - 0.17, x + 0.17, y + 3.55, y + 3.95, z - 0.17, z + 0.17, [1, 1, 1]);
}

// Tall slim post with a white opal globe, as photographed along the Trocadero
// walks (Sortiraparis, 14 Dec 2026). The globe goes in the lamp draw with a
// cool vertex tint; the old box lanterns stay on the stairs and the parvis.
function globeLamp(r, x, z, L) {
  const y = gardenHeight(x, z);
  const top = y + 4.7;
  if (L >= 2) r.stone.box(x - 0.07, x + 0.07, y, top, z - 0.07, z + 0.07, IRON);
  else {
    r.stone.cyl(x, y, z, 0.18, 0.12, 0.6, 5, IRON, false);
    r.stone.cyl(x, y + 0.6, z, 0.06, 0.045, top - y - 0.6, L === 0 ? 5 : 4, IRON, false);
  }
  const n = L === 0 ? 6 : 4;
  if (L >= 2) r.lamp.box(x - 0.24, x + 0.24, top, top + 0.5, z - 0.24, z + 0.24, GLOBE);
  else {
    r.lamp.cyl(x, top, z, 0.12, 0.3, 0.26, n, GLOBE, false);
    r.lamp.cyl(x, top + 0.26, z, 0.3, 0.12, 0.26, n, GLOBE);
  }
}

// ---------------------------------------------------------------------------
// Winter market (village de Noel du Trocadero, Sortiraparis photos of
// 14 Dec 2026): a row of lit gabled timber chalets on the outer side of the
// long walk beside the Warsaw basin, continuing LIFE's forecourt row (z 67.8,
// x > -29), and a higher row on the upper alley that starts by the stair
// flights. All on the +z side; the walks at z 33 and z 63, the flights and
// the axis stay clear. Fronts face the walk (-z). Merged into the centre
// region draws (stone, lit, leaf), so no new draw calls.

const MKT = { W: 3.0, D: 2.4, H: 2.3, RISE: 0.85, PITCH: 3.4 };
const TIMBER = [0.6, 0.4, 0.21],
  TIMBER_L = [0.7, 0.5, 0.28],
  TIMBER_D = [0.26, 0.17, 0.1],
  SEAM = [0.16, 0.1, 0.06],
  SNOWROOF = [0.8, 0.82, 0.86],
  BOW = [0.62, 0.03, 0.04],
  FIR = [0.03, 0.12, 0.05],
  MERCHANT = [0.13, 0.08, 0.06],
  INSIDE = [1.05, 0.52, 0.17],
  COUNTER = [1.35, 0.8, 0.32],
  BULBS = [2.0, 1.5, 0.78],
  GLOBE = [0.62, 0.74, 1.0];

/** Market chalets: { x, z, row, gMin, base } in world space (same at every level). */
export const MARKET = (() => {
  const out = [];
  const row = (x0, x1, v, name) => {
    const n = Math.floor((x1 - x0) / MKT.PITCH),
      pad = (x1 - x0 - n * MKT.PITCH) / 2;
    for (let i = 0; i < n; i++) {
      const x = x0 + pad + MKT.PITCH * (i + 0.5),
        z = W(v);
      // sample the ground under the deck corners and middle
      let gMin = Infinity,
        gMax = -Infinity;
      for (const dx of [-1.65, 0, 1.65])
        for (const dz of [-1.35, 1.35]) {
          const g = gardenHeight(x + dx, z + dz);
          if (g < gMin) gMin = g;
          if (g > gMax) gMax = g;
        }
      out.push({ x, z, row: name, gMin, base: gMax + 0.12 });
    }
  };
  // lower row: either side of the gilded group at x -62 (x -65.2..-58.8)
  row(-98, -67, 21.4, "basin");
  row(-56.5, -32.5, 21.4, "basin");
  // upper row on the alley, from the flights down toward the river
  row(-150, -72, 41.2, "alley");
  return out;
})();

function chalet(r, c, L, rand) {
  const p = r.stone,
    lit = r.lit,
    leaf = r.leaf;
  const { W: w, D, H, RISE } = MKT;
  const hw = w / 2,
    hd = D / 2,
    y0 = c.base,
    yE = y0 + H,
    yR = yE + RISE;
  // local (lx along the row = +x, lz toward the front = -z) to world
  const P = (lx, y, lz) => [c.x + lx, y, c.z - lz];
  const box = (ax, bx, ay, by, az, bz, col) => p.box(c.x + ax, c.x + bx, ay, by, c.z - bz, c.z - az, col);
  // body down into the ground on the low side (no floating on the slope);
  // the open front reads as the lit panel and counter
  // (no top face: the roof and gables cover it)
  const yb = c.gMin - 0.15;
  const wall = Math.round(c.x) % 2 ? TIMBER : TIMBER_L;
  if (L >= 2) {
    // far: front and ends only
    p.quad(P(-hw, yb, hd), P(hw, yb, hd), P(hw, yE, hd), P(-hw, yE, hd), wall, 0, 0, -1);
    for (const sx of [-1, 1]) p.quad(P(sx * hw, yb, -hd), P(sx * hw, yb, hd), P(sx * hw, yE, hd), P(sx * hw, yE, -hd), wall, sx, 0, 0);
  } else p.hexa([P(-hw, yb, -hd), P(hw, yb, -hd), P(hw, yb, hd), P(-hw, yb, hd), P(-hw, yE, -hd), P(hw, yE, -hd), P(hw, yE, hd), P(-hw, yE, hd)], wall, false, false);
  // gables front and back, ridge front to back
  for (const lz of L >= 2 ? [hd] : [hd, -hd]) p.quad(P(-hw, yE, lz), P(hw, yE, lz), P(0, yR, lz), P(0, yR, lz), TIMBER, 0, 0, -Math.sign(lz));
  // pale roof slabs overhanging the front
  const ov = 0.25,
    zf = hd + 0.55,
    zb = -hd - 0.2;
  for (const s of [-1, 1]) {
    const e = [s * (hw + ov), yE - ov * (RISE / hw)],
      k = [
        P(e[0], e[1], zb),
        P(0, yR, zb),
        P(0, yR, zf),
        P(e[0], e[1], zf),
        P(e[0], e[1] + 0.1, zb),
        P(0, yR + 0.1, zb),
        P(0, yR + 0.1, zf),
        P(e[0], e[1] + 0.1, zf),
      ];
    if (L >= 1) p.quad(k[4], k[5], k[6], k[7], SNOWROOF, 0, 1, 0);
    else p.hexa(k, SNOWROOF);
  }
  const fz = hd + 0.02;
  // warm interior and counter
  lit.quad(P(-hw + 0.18, y0 + 1.0, fz), P(hw - 0.18, y0 + 1.0, fz), P(hw - 0.18, yE - 0.32, fz), P(-hw + 0.18, yE - 0.32, fz), INSIDE, 0, 0, -1);
  // garland lights along both front rakes (lit) and the fir rope (leaf)
  for (const s of [-1, 1]) {
    const a = P(s * (hw + ov), yE - ov * (RISE / hw) - 0.06, zf - 0.02),
      b = P(0, yR - 0.04, zf - 0.02);
    if (L === 0) {
      // bulbs on the front face of the fir rope
      lit.beam([a[0], a[1] - 0.1, a[2] - 0.12], [b[0], b[1] - 0.1, b[2] - 0.12], 0.08, 0.08, BULBS, false);
      leaf.beam([a[0], a[1] - 0.06, a[2]], [b[0], b[1] - 0.06, b[2]], 0.16, 0.14, FIR, false);
    } else {
      // flat strips facing the walk
      lit.quad(a, b, [b[0], b[1] + 0.08, b[2]], [a[0], a[1] + 0.08, a[2]], BULBS, 0, 0, -1);
      if (L === 1) leaf.quad([a[0], a[1] - 0.16, a[2] - 0.03], [b[0], b[1] - 0.16, b[2] - 0.03], [b[0], b[1], b[2] - 0.03], [a[0], a[1], a[2] - 0.03], FIR, 0, 0, -1);
    }
  }
  // red bow at the apex
  p.extra = 0.25;
  if (L === 0) box(-0.16, 0.16, yR - 0.5, yR - 0.18, zf - 0.08, zf, BOW);
  else if (L === 1) p.quad(P(-0.16, yR - 0.5, zf + 0.01), P(0.16, yR - 0.5, zf + 0.01), P(0.16, yR - 0.18, zf + 0.01), P(-0.16, yR - 0.18, zf + 0.01), BOW, 0, 0, -1);
  p.extra = 0;
  if (L >= 2) return;
  // counter shelf with a lit fringe under it
  box(-hw, hw, y0 + 0.94, y0 + 1.04, hd, hd + 0.34, TIMBER_L);
  lit.quad(P(-hw + 0.1, y0 + 0.78, hd + 0.35), P(hw - 0.1, y0 + 0.78, hd + 0.35), P(hw - 0.1, y0 + 0.92, hd + 0.35), P(-hw + 0.1, y0 + 0.92, hd + 0.35), COUNTER, 0, 0, -1);
  // merchant behind the counter, dark against the lit back
  const mx = (rand() - 0.5) * 1.2;
  if (L === 1) {
    // flat silhouette: shoulders and head in one card
    const q = (a, b, ya, yb) => p.quad(P(mx + a, ya, hd + 0.06), P(mx + b, ya, hd + 0.06), P(mx + b, yb, hd + 0.06), P(mx + a, yb, hd + 0.06), MERCHANT, 0, 0, -1);
    q(-0.22, 0.22, y0 + 1.04, y0 + 1.62);
    q(-0.11, 0.11, y0 + 1.62, y0 + 1.88);
    return;
  }
  box(mx - 0.19, mx + 0.19, y0 + 1.04, y0 + 1.58, hd + 0.03, hd + 0.14, MERCHANT);
  box(mx - 0.09, mx + 0.09, y0 + 1.6, y0 + 1.82, hd + 0.04, hd + 0.13, MERCHANT);
  // raised shutter (awning board) over the opening
  box(-hw, hw, yE - 0.3, yE - 0.2, hd, hd + 0.5, TIMBER_D);
  // bows on the lower front, board seams on the front and sides
  p.extra = 0.25;
  for (const bx of [-0.95, 0.95]) box(bx - 0.13, bx + 0.13, y0 + 0.55, y0 + 0.8, hd, hd + 0.05, BOW);
  p.extra = 0;
  for (let i = 1; i < 6; i++) {
    const sx = -hw + (w * i) / 6;
    p.quad(P(sx - 0.02, y0 + 0.05, hd + 0.01), P(sx + 0.02, y0 + 0.05, hd + 0.01), P(sx + 0.02, y0 + 0.9, hd + 0.01), P(sx - 0.02, y0 + 0.9, hd + 0.01), SEAM, 0, 0, -1);
  }
  for (const s of [-1, 1])
    for (let i = 1; i < 4; i++) {
      const sz = -hd + (D * i) / 4,
        x = s * (hw + 0.01);
      p.quad(P(x, y0 + 0.05, sz - 0.02), P(x, y0 + 0.05, sz + 0.02), P(x, yE - 0.05, sz + 0.02), P(x, yE - 0.05, sz - 0.02), SEAM, s, 0, 0);
    }
}

// DC41 UPPER: a smashed chalet is a low heap of its own timber with the
// snowy roof slab down on top. Own random stream per chalet, so the intact
// art keeps its seeds. Shown only once smashed (index ranges, no new draw).
function chaletRubble(r, c, L, k) {
  const rand = rng(41000 + k * 7919);
  const p = r.stone;
  p.extra = 0;
  const { W: w, D } = MKT;
  const hw = w / 2 - 0.15,
    hd = D / 2 - 0.15,
    yb = c.gMin - 0.15,
    y0 = c.base;
  const wall = Math.round(c.x) % 2 ? TIMBER : TIMBER_L;
  // the collapsed walls, knee high
  p.box(c.x - hw, c.x + hw, yb, y0 + 0.28, c.z - hd, c.z + hd, TIMBER_D);
  // the roof slab fallen on the heap, tilted toward one end
  const tilt = rand() < 0.5 ? -1 : 1,
    lo = y0 + 0.36,
    hi = y0 + 0.78,
    sx = hw + 0.3,
    sz = hd + 0.3,
    yy = (lx) => (tilt * lx > 0 ? hi : lo);
  const slab = (dy) => [
    [c.x - sx, yy(-1) + dy, c.z - sz],
    [c.x + sx, yy(1) + dy, c.z - sz],
    [c.x + sx, yy(1) + dy, c.z + sz],
    [c.x - sx, yy(-1) + dy, c.z + sz],
  ];
  if (L >= 2) {
    const k4 = slab(0.12);
    p.quad(k4[0], k4[1], k4[2], k4[3], SNOWROOF, 0, 1, 0);
    return;
  }
  p.hexa([...slab(0), ...slab(0.12)], SNOWROOF);
  // loose boards round the heap, mostly behind and beside it (the walk is -z)
  const cols = [TIMBER, TIMBER_L, wall, TIMBER_D];
  const n = L === 0 ? 7 : 4;
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2,
      len = 1.1 + rand() * 1.1,
      cx = c.x + (rand() - 0.5) * 3.2,
      cz = c.z + 0.3 + (rand() - 0.5) * 2.6;
    const ax = cx - (Math.cos(a) * len) / 2,
      az = cz - (Math.sin(a) * len) / 2,
      bx = cx + (Math.cos(a) * len) / 2,
      bz = cz + (Math.sin(a) * len) / 2;
    const lift = i % 3 === 0 ? 0.35 : 0;
    p.beam([ax, gardenHeight(ax, az) + 0.06 + lift, az], [bx, gardenHeight(bx, bz) + 0.06, bz], 0.24, 0.07, cols[i % 4], L === 0);
  }
  // the red bow and a dead garland lying in front
  if (L === 0) {
    p.extra = 0.25;
    p.box(c.x - 0.6, c.x - 0.3, y0 + 0.28, y0 + 0.5, c.z - hd - 0.1, c.z - hd + 0.2, BOW);
    p.extra = 0;
  }
  r.leaf.beam([c.x - hw, y0 + 0.32, c.z - hd - 0.12], [c.x + hw * 0.6, gardenHeight(c.x, c.z - hd - 0.5) + 0.08, c.z - hd - 0.5], 0.14, 0.12, FIR, false);
}

// One smashable piece: its intact art, then its remains right after, and the
// index ranges of each per part key: { id, intact: { stone, ... }, rubble }.
// Keys whose parts share one index list (the grove's green view) are listed
// once.
const REGION_KEYS = ["stone", "lit", "leaf"];
function tracked(r, keys, id, intact, rubble) {
  const mark = () => keys.map((k) => r[k].idx.length);
  const span = (a, b) => Object.fromEntries(keys.map((k, i) => [k, b[i] > a[i] ? [a[i], b[i]] : null]));
  const m0 = mark();
  const made = intact();
  const m1 = mark();
  rubble(made);
  return { id, intact: span(m0, m1), rubble: span(m1, mark()) };
}

// Chalets with their rubble right after each.
function buildMarket(r, L, rand) {
  return MARKET.map((c, k) =>
    tracked(
      r,
      REGION_KEYS,
      `paris-market-upper-${k}`,
      () => chalet(r, c, L, rand),
      () => chaletRubble(r, c, L, k),
    ),
  );
}

function yew(r, x, z, h, L) {
  const y = gardenHeight(x, z);
  if (L < 2) r.stone.box(x - 0.5, x + 0.5, y, y + 0.35, z - 0.5, z + 0.5, STONE_D); // edging (too small to read far away)
  r.leaf.cyl(x, y + 0.3, z, 0.95, 0, h, L === 0 ? 9 : L === 1 ? 7 : 5, YEW, false);
}

// Returns { h, cr, crown } for the felled version (felledTree).
function tree(r, x, z, rand, L) {
  const y = gardenHeight(x, z);
  const h = 7 + rand() * 4;
  if (rand() < 0.22) {
    // evergreen (holm oak / pine) for winter mass
    r.stone.cyl(x, y, z, 0.25, 0.18, h * 0.35, 5, TRUNK, false);
    r.leaf.cyl(x, y + h * 0.3, z, 2.4, 0, h * 0.75, L === 0 ? 8 : 6, PINE, false);
    return { h, cr: 2.4, crown: PINE };
  }
  r.stone.cyl(x, y, z, 0.32, 0.18, h * 0.55, L === 0 ? 6 : 5, TRUNK, false);
  const k = L === 0 ? 5 : L === 1 ? 3 : 1;
  for (let i = 0; i < k; i++) {
    const a = (i / k) * Math.PI * 2 + rand(),
      lift = h * (0.45 + rand() * 0.15);
    r.stone.beam([x, y + lift, z], [x + Math.cos(a) * 2.2, y + h * 0.82, z + Math.sin(a) * 2.2], 0.14, 0.14, TRUNK, false);
  }
  // winter crown: a loose dark twig mass
  const cr = 1.9 + rand() * 0.8;
  r.leaf.cyl(x, y + h * 0.5, z, cr, cr * 0.75, h * 0.32, L === 0 ? 7 : 5, TWIG, false);
  r.leaf.cyl(x, y + h * 0.82, z, cr * 0.75, 0, h * 0.25, L === 0 ? 7 : 5, TWIG, false);
  return { h, cr, crown: TWIG };
}

// DC46 GARDEN: a stomped tree. Splintered stump, the trunk on the ground and
// the crown squashed flat at its end, falling a fixed way per spot (no draw
// from the shared random stream, so the intact art keeps its seeds). Far
// levels (L >= 2) keep only the stump and a low crown mound.
function felledTree(r, x, z, { h, cr, crown }, L) {
  const y = gardenHeight(x, z);
  const a = (((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1) + 1) * Math.PI * 2;
  const ca = Math.cos(a),
    sa = Math.sin(a);
  r.stone.cyl(x, y - 0.05, z, 0.34, 0.27, 0.6, L === 0 ? 6 : 5, TRUNK);
  const len = h * 0.5,
    tx = x + ca * len,
    tz = z + sa * len,
    cx = x + ca * (len + cr * 0.55),
    cz = z + sa * (len + cr * 0.55);
  if (L < 2) r.stone.beam([x + ca * 0.5, y + 0.45, z + sa * 0.5], [tx, gardenHeight(tx, tz) + 0.3, tz], 0.46, 0.46, TRUNK);
  r.leaf.cyl(cx, gardenHeight(cx, cz) - 0.1, cz, cr * 1.15, cr * 0.85, L < 2 ? 1 : 0.7, L === 0 ? 7 : 5, crown);
}

// DC46 GARDEN: lawn tree spots, fixed for every level and device (their own
// random stream); a level draws the first `want` of them.
const LAWN_TREES = 80;
const LAWN_SITES = (() => {
  const out = [];
  let tries = 0;
  const local = rng(7319);
  while (out.length < LAWN_TREES && tries < 4000) {
    tries++;
    const x = -182 + local() * 150,
      v = (local() < 0.5 ? -1 : 1) * (27 + local() * 85);
    const z = W(v),
      av = Math.abs(v);
    const d = Math.hypot(x - CX, v);
    if (d > R_IN - 7) continue;
    if (x > -36) continue;
    if (Math.abs(av - 36) < 3.2) continue; // straight alleys
    if (Math.abs(d - 98) < 3.2) continue; // curved alley
    if (x > -110 && av < 31) continue; // basin, yews, gilded groups
    if (Math.abs(x + 156) < 5 && Math.abs(av - 30) < 5) continue; // bronzes
    if (v > 0 && x > -154 && x < -68 && v < 45) continue; // upper market row
    if (x > -72 && z > -14 && z < 18) continue; // Paris lobby camera sightline
    out.push([x, z]);
  }
  return out;
})();

function buildPavilion(r, s, L, rand) {
  const p = r.stone,
    lit = r.lit;
  const { x0, x1, v0, v1, h } = PAV;
  const zi = W(s * v0),
    zo = W(s * v1);
  const za = Math.min(zi, zo),
    zb = Math.max(zi, zo);
  p.box(x0, x1, -0.3, h - 1.6, za, zb, STONE);
  // cornice and attic
  p.box(x0 - 0.5, x1 + 0.5, h - 1.6, h - 0.9, za - 0.5, zb + 0.5, STONE_L);
  p.box(x0 + 0.6, x1 - 0.6, h - 0.9, h, za + 0.6, zb - 0.6, STONE);
  p.quad([x0 + 0.6, h + 0.01, za + 0.6], [x1 - 0.6, h + 0.01, za + 0.6], [x1 - 0.6, h + 0.01, zb - 0.6], [x0 + 0.6, h + 0.01, zb - 0.6], ROOFC, 0, 1, 0);
  // Parvis face (toward the axis): tall square pillars with dark portals
  // between them and the gilded inscription frieze above.
  const fz = zi,
    out = -s; // outward z direction of that face
  const bays = L === 0 ? 9 : L === 1 ? 7 : 5;
  const bw = (x1 - x0) / bays;
  for (let i = 0; i <= bays; i++) {
    const x = x0 + bw * i;
    if (L < 2) p.box(x - 0.55, x + 0.55, TOP - 0.2, h - 2.2, Math.min(fz, fz + out * 0.7), Math.max(fz, fz + out * 0.7), STONE_L);
    if (i < bays) {
      const a = x + 0.8,
        b = x + bw - 0.8,
        zf = fz + out * 0.04;
      lit.quad([a, TOP + 0.2, zf], [b, TOP + 0.2, zf], [b, TOP + 6.8, zf], [a, TOP + 6.8, zf], [0.26, 0.17, 0.09], 0, 0, out);
      if (L === 0) {
        lit.quad([a, TOP + 7.6, zf], [b, TOP + 7.6, zf], [b, TOP + 9.6, zf], [a, TOP + 9.6, zf], [0.6, 0.4, 0.2], 0, 0, out);
        // bronze door frames: two mullions and a transom per bay
        const zm = fz + out * 0.1;
        for (const t of [1 / 3, 2 / 3]) {
          const xm = a + (b - a) * t;
          p.box(xm - 0.07, xm + 0.07, TOP + 0.2, TOP + 9.6, Math.min(zf, zm), Math.max(zf, zm), BRONZE);
        }
        p.box(a, b, TOP + 6.8, TOP + 7.6, Math.min(zf, zm), Math.max(zf, zm), BRONZE);
      }
    }
  }
  // gilded letters (abstract dashes in two lines)
  p.extra = 0.85;
  const zf = fz + out * 0.06;
  if (L >= 2) p.quad([x0 + 1, h - 3.4, zf], [x1 - 1, h - 3.4, zf], [x1 - 1, h - 2.6, zf], [x0 + 1, h - 2.6, zf], GOLD, 0, 0, out);
  else
    for (const row of L === 0 ? [h - 3.5, h - 2.75] : [h - 3.1]) {
      let x = x0 + 1.5;
      while (x < x1 - 1.5) {
        const w = 0.25 + rand() * 0.7;
        if (rand() > 0.12) p.quad([x, row, zf], [x + w, row, zf], [x + w, row + 0.5, zf], [x, row + 0.5, zf], GOLD, 0, 0, out);
        x += w + 0.18 + (rand() < 0.15 ? 0.5 : 0);
      }
    }
  p.extra = 0;
  // garden (+x), place (-x) and outer faces: tall lit windows
  const win = (fx, fzA, fzB, nx, nz, yb) => {
    const len = Math.hypot(fx[1] - fx[0], fzB - fzA);
    const n = Math.max(2, Math.round(len / (L === 0 ? 4 : 6)));
    for (let i = 0; i < n; i++) {
      const t0 = (i + 0.3) / n,
        t1 = (i + 0.7) / n;
      const ax = fx[0] + (fx[1] - fx[0]) * t0,
        bx = fx[0] + (fx[1] - fx[0]) * t1,
        az = fzA + (fzB - fzA) * t0,
        bz = fzA + (fzB - fzA) * t1;
      const k = winK(rand);
      for (const [y0, y1] of [
        [yb + 1, yb + 5],
        [yb + 6.5, h - 4],
      ]) {
        if (y1 - y0 < 1.2) continue;
        lit.quad([ax + nx * 0.04, y0, az + nz * 0.04], [bx + nx * 0.04, y0, bz + nz * 0.04], [bx + nx * 0.04, y1, bz + nz * 0.04], [ax + nx * 0.04, y1, az + nz * 0.04], [1.25 * k, 0.85 * k, 0.45 * k], nx, 0, nz);
      }
    }
  };
  win([x1, x1], za + 1, zb - 1, 1, 0, gardenHeight(x1 + 2, (za + zb) / 2));
  win([x0, x0], za + 1, zb - 1, -1, 0, 0);
  win([x0 + 1, x1 - 1], zo, zo, 0, s, 0);
}

function buildWing(r, s, L, rand) {
  const p = r.stone,
    lit = r.lit;
  const N = L === 0 ? 30 : L === 1 ? 20 : 10;
  const tipSpan = (4 * Math.PI) / 180;
  const phiEnd = PHI1 - tipSpan;
  const P3 = (phi, rr, y) => {
    const [x, z] = arc(s, phi, rr);
    return [x, y, z];
  };
  const inN = (phi) => [Math.cos(phi), -s * Math.sin(phi)]; // toward C
  for (let i = 0; i < N; i++) {
    const a = PHI0 + ((phiEnd - PHI0) * i) / N,
      b = PHI0 + ((phiEnd - PHI0) * (i + 1)) / N,
      m = (a + b) / 2;
    const [nx, nz] = inN(m);
    const [ixa, iza] = arc(s, a, R_IN),
      [ixb, izb] = arc(s, b, R_IN);
    const ga = gardenHeight(ixa + nx * 1.5, iza + nz * 1.5) - 0.4,
      gb = gardenHeight(ixb + nx * 1.5, izb + nz * 1.5) - 0.4;
    const LOG0 = ROOF - 4.2,
      LOG1 = ROOF - 1.2;
    // lower inner wall
    p.quad(P3(a, R_IN, ga), P3(b, R_IN, gb), P3(b, R_IN, LOG0), P3(a, R_IN, LOG0), STONE, nx, 0, nz);
    // loggia: recessed lit back wall, floor, soffit, square piers
    lit.quad(P3(a, R_IN + 1.4, LOG0), P3(b, R_IN + 1.4, LOG0), P3(b, R_IN + 1.4, LOG1), P3(a, R_IN + 1.4, LOG1), [0.5, 0.33, 0.17], nx, 0, nz);
    p.quad(P3(a, R_IN, LOG0), P3(b, R_IN, LOG0), P3(b, R_IN + 1.4, LOG0), P3(a, R_IN + 1.4, LOG0), PAVING, 0, 1, 0);
    p.quad(P3(a, R_IN - 0.4, LOG1), P3(b, R_IN - 0.4, LOG1), P3(b, R_IN + 1.4, LOG1), P3(a, R_IN + 1.4, LOG1), STONE_D, 0, -1, 0);
    const piers = L === 0 ? 2 : 1;
    for (let k = 0; k < piers; k++) {
      const pa = a + ((b - a) * k) / piers;
      const [px, pz] = arc(s, pa, R_IN + 0.5);
      p.obox(px, LOG0, pz, 0.85, LOG1 - LOG0, 1.1, Math.atan2(nx, nz), STONE_L);
    }
    // entablature and cornice, roof, outer wall
    p.quad(P3(a, R_IN - 0.4, LOG1), P3(b, R_IN - 0.4, LOG1), P3(b, R_IN - 0.4, ROOF + 0.3), P3(a, R_IN - 0.4, ROOF + 0.3), STONE_L, nx, 0, nz);
    p.quad(P3(a, R_IN - 0.4, ROOF + 0.3), P3(b, R_IN - 0.4, ROOF + 0.3), P3(b, R_OUT, ROOF + 0.3), P3(a, R_OUT, ROOF + 0.3), ROOFC, 0, 1, 0);
    p.quad(P3(a, R_OUT, -0.3), P3(b, R_OUT, -0.3), P3(b, R_OUT, ROOF + 0.3), P3(a, R_OUT, ROOF + 0.3), STONE, -nx, 0, -nz);
    if (L < 2) p.beam(P3(a, R_IN - 0.55, LOG1 - 0.15), P3(b, R_IN - 0.55, LOG1 - 0.15), 0.3, 0.3, STONE_L, false);
    // tall windows of the lower floor (two storeys where the ground falls)
    const cols = L === 0 ? 2 : 1;
    for (let k = 0; k < cols; k++) {
      const t0 = a + (b - a) * ((k + 0.28) / cols),
        t1 = a + (b - a) * ((k + 0.72) / cols);
      const g = Math.max(ga, gb) + 1.2;
      const top = LOG0 - 1.2;
      const spans = top - g > 9 ? [[g, (g + top) / 2 - 0.6], [(g + top) / 2 + 0.6, top]] : top - g > 1.5 ? [[g, top]] : [];
      for (const [y0, y1] of spans) {
        const kk = winK(rand);
        lit.quad(P3(t0, R_IN - 0.05, y0), P3(t1, R_IN - 0.05, y0), P3(t1, R_IN - 0.05, y1), P3(t0, R_IN - 0.05, y1), [1.3 * kk, 0.88 * kk, 0.46 * kk], nx, 0, nz);
        if (L === 0) p.beam(P3(t0, R_IN - 0.12, y0 + (y1 - y0) * 0.68), P3(t1, R_IN - 0.12, y0 + (y1 - y0) * 0.68), 0.18, 0.14, STONE_D, false);
      }
    }
    // outer (city) side windows, two rows
    if (L < 2)
      for (const [y0, y1] of [
        [3, 6.5],
        [9, 13],
      ]) {
        const kk = winK(rand);
        const t0 = a + (b - a) * 0.32,
          t1 = a + (b - a) * 0.68;
        lit.quad(P3(t0, R_OUT + 0.05, y0), P3(t1, R_OUT + 0.05, y0), P3(t1, R_OUT + 0.05, y1), P3(t0, R_OUT + 0.05, y1), [1.2 * kk, 0.82 * kk, 0.42 * kk], -nx, 0, -nz);
      }
  }
  // end pavilion toward the Seine: a taller block, set out from the wing
  {
    const a = phiEnd,
      b = PHI1,
      top = ROOF + 1.6;
    const k = [P3(a, R_IN - 1.2, -0.3), P3(b, R_IN - 1.2, -0.3), P3(b, R_OUT + 1.2, -0.3), P3(a, R_OUT + 1.2, -0.3), P3(a, R_IN - 1.2, top), P3(b, R_IN - 1.2, top), P3(b, R_OUT + 1.2, top), P3(a, R_OUT + 1.2, top)];
    p.hexa(k, STONE);
    // end face windows (facing along the arc toward the river)
    const tx = Math.sin(b),
      tz = s * Math.cos(b); // tangent, increasing phi
    const rows = L === 0 ? 3 : 2;
    for (let j = 0; j < rows; j++)
      for (let q = 0; q < 3; q++) {
        const r0 = R_IN + 1 + q * 4.6,
          r1 = r0 + 2.2;
        const y0 = 2 + j * 6.2,
          y1 = y0 + 4.2;
        const kk = winK(rand);
        const A = P3(b, r0, y0),
          B = P3(b, r1, y0);
        lit.quad([A[0] + tx * 0.05, y0, A[2] + tz * 0.05], [B[0] + tx * 0.05, y0, B[2] + tz * 0.05], [B[0] + tx * 0.05, y1, B[2] + tz * 0.05], [A[0] + tx * 0.05, y1, A[2] + tz * 0.05], [1.3 * kk, 0.88 * kk, 0.45 * kk], tx, 0, tz);
      }
  }
}

// ---------------------------------------------------------------------------
// Ice rink on the Warsaw basin (December 2026). Rink oval and the skaters'
// loop share these numbers. Evidence and uncertainty: review/paris-ICE.md.

const ICE = [0.62, 0.72, 0.84]; // pale blue-white ice, multiplied into the water material
const RINK = { cx: (BASIN.x0 + BASIN.x1) / 2, a: (BASIN.x1 - BASIN.x0) / 2 - 1.2, b: BASIN.hw - 1.2, gap: 1.8, board: 1.05 };

// White boards just inside the stone rim, a warm white light line on the top
// rail, two entrance gaps on the long sides facing the garden paths, and
// frosty skate marks on the ice. All of it lands in existing region draws.
function rinkBoards(r, L) {
  const { x0, x1, hw } = BASIN;
  const y0 = BASIN.water,
    y1 = y0 + RINK.board,
    inset = 0.25,
    t = 0.12;
  const BOARD = [0.72, 0.74, 0.76],
    LIGHT = [1.7, 1.45, 1.08],
    MARK = [0.3, 0.35, 0.42];
  const leaf = r.leaf,
    lit = r.lit;
  // long sides, split by the entrance gap at the rink centre
  const xa = x0 + inset,
    xb = x1 - inset;
  for (const s of [-1, 1]) {
    const zIn = W(s * (hw - inset - t)),
      zOut = W(s * (hw - inset));
    for (const [a, b] of [
      [xa, RINK.cx - RINK.gap],
      [RINK.cx + RINK.gap, xb],
    ]) {
      leaf.box(a, b, y0, y1, Math.min(zIn, zOut), Math.max(zIn, zOut), BOARD);
      lit.quad([a, y1 + 0.005, zIn], [b, y1 + 0.005, zIn], [b, y1 + 0.005, zOut], [a, y1 + 0.005, zOut], LIGHT, 0, 1, 0);
      // light line along the inner face, just under the rail
      lit.quad([a, y1 - 0.14, zIn - s * 0.004], [b, y1 - 0.14, zIn - s * 0.004], [b, y1 - 0.06, zIn - s * 0.004], [a, y1 - 0.06, zIn - s * 0.004], LIGHT, 0, 0, -s);
    }
    // gate posts either side of the entrance, lit caps
    if (L < 2)
      for (const gx of [RINK.cx - RINK.gap, RINK.cx + RINK.gap]) {
        const zc = (zIn + zOut) / 2;
        leaf.box(gx - 0.12, gx + 0.12, y0, y1 + 0.35, zc - 0.12, zc + 0.12, BOARD);
        lit.box(gx - 0.09, gx + 0.09, y1 + 0.35, y1 + 0.5, zc - 0.09, zc + 0.09, LIGHT);
      }
  }
  // short ends, closed
  for (const s of [-1, 1]) {
    const xIn = s < 0 ? xa + t : xb - t,
      xOut = s < 0 ? xa : xb;
    const za = W(-(hw - inset)),
      zb = W(hw - inset);
    leaf.box(Math.min(xIn, xOut), Math.max(xIn, xOut), y0, y1, za, zb, BOARD);
    lit.quad([xIn, y1 + 0.005, za], [xOut, y1 + 0.005, za], [xOut, y1 + 0.005, zb], [xIn, y1 + 0.005, zb], LIGHT, 0, 1, 0);
    lit.quad([xIn - s * 0.004, y1 - 0.14, za], [xIn - s * 0.004, y1 - 0.14, zb], [xIn - s * 0.004, y1 - 0.06, zb], [xIn - s * 0.004, y1 - 0.06, za], LIGHT, -s, 0, 0);
  }
  if (L >= 2) return;
  // etched skate marks: worn loops where the crowd circles, plus a few
  // figure arcs near the middle (thin frosty ribbons on the ice)
  const y = BASIN.water + 0.012;
  const ring = (cx, cz, a, b, w, f0, f1, n) => {
    for (let i = 0; i < n; i++) {
      const p0 = f0 + ((f1 - f0) * i) / n,
        p1 = f0 + ((f1 - f0) * (i + 1)) / n;
      const c0 = Math.cos(p0),
        s0 = Math.sin(p0),
        c1 = Math.cos(p1),
        s1 = Math.sin(p1);
      lit.quad(
        [cx + c0 * (a - w), y, cz + s0 * (b - w)],
        [cx + c1 * (a - w), y, cz + s1 * (b - w)],
        [cx + c1 * (a + w), y, cz + s1 * (b + w)],
        [cx + c0 * (a + w), y, cz + s0 * (b + w)],
        MARK,
        0,
        1,
        0,
      );
    }
  };
  const n = L === 0 ? 28 : 16;
  ring(RINK.cx, AZ, RINK.a * 0.9, RINK.b * 0.84, 0.06, 0, Math.PI * 2, n);
  ring(RINK.cx, AZ, RINK.a * 0.72, RINK.b * 0.62, 0.05, 0.4, Math.PI * 2 - 0.3, n);
  ring(RINK.cx - 0.6, AZ + 0.3, RINK.a * 0.56, RINK.b * 0.46, 0.045, 1.1, Math.PI * 1.8, n >> 1);
  if (L === 0) {
    ring(RINK.cx - 6, AZ + 1, 2.6, 2.2, 0.035, 0, Math.PI * 2, 12);
    ring(RINK.cx + 5, AZ - 1.2, 2.2, 1.9, 0.035, 0.6, Math.PI * 2.2, 12);
  }
}

// Winter skaters circling the ice counter-clockwise. One merged mesh whose
// vertices are rewritten each frame (no per-skater draws). Hidden when far.
function buildSkaters(mobile) {
  const count = mobile ? 12 : 18;
  const COATS = [
    [0.55, 0.06, 0.06],
    [0.05, 0.08, 0.2],
    [0.75, 0.72, 0.66],
    [0.08, 0.08, 0.09],
    [0.1, 0.22, 0.14],
    [0.42, 0.24, 0.12],
    [0.6, 0.45, 0.08],
  ];
  const LEGS = [0.04, 0.04, 0.05],
    SKIN = [0.62, 0.46, 0.36],
    HAT = [[0.6, 0.08, 0.08], [0.85, 0.83, 0.78], [0.05, 0.06, 0.12], [0.2, 0.3, 0.45]];
  const rand = rng(1225);
  // template parts in local space (+x forward, y up); flags mark swinging legs
  const tpl = new Part(true);
  const swing = [];
  const mark = (k) => {
    while (swing.length < tpl.n) swing.push(k);
  };
  const skaters = [];
  for (let i = 0; i < count; i++) {
    const h = 0.88 + rand() * 0.2;
    const coat = COATS[(rand() * COATS.length) | 0],
      hat = HAT[(rand() * HAT.length) | 0];
    const start = tpl.n;
    tpl.box(-0.06, 0.06, 0, 0.82 * h, -0.17, -0.05, LEGS);
    mark(1);
    tpl.box(-0.06, 0.06, 0, 0.82 * h, 0.05, 0.17, LEGS);
    mark(-1);
    // body leans forward a little: tapered coat
    tpl.hexa(
      [
        [-0.15, 0.78 * h, -0.2],
        [0.15, 0.78 * h, -0.2],
        [0.15, 0.78 * h, 0.2],
        [-0.15, 0.78 * h, 0.2],
        [-0.02, 1.42 * h, -0.2],
        [0.2, 1.42 * h, -0.2],
        [0.2, 1.42 * h, 0.2],
        [-0.02, 1.42 * h, 0.2],
      ],
      coat,
    );
    tpl.box(0.0, 0.2, 1.42 * h, 1.62 * h, -0.09, 0.09, SKIN);
    tpl.box(-0.01, 0.21, 1.62 * h, 1.72 * h, -0.1, 0.1, hat);
    mark(0);
    const lane = 0.5 + rand() * 0.42;
    skaters.push({
      start,
      end: tpl.n,
      lane,
      phase: rand() * Math.PI * 2,
      // angular speed so linear speed is ~2.2 to 3.4 m/s on the oval
      speed: (2.2 + rand() * 1.2) / (RINK.a * lane),
      stride: rand() * Math.PI * 2,
    });
  }
  const g = tpl.geometry();
  g.deleteAttribute("uv");
  const base = Float32Array.from(g.attributes.position.array);
  const baseN = Float32Array.from(g.attributes.normal.array);
  g.attributes.position.setUsage(T.DynamicDrawUsage);
  g.attributes.normal.setUsage(T.DynamicDrawUsage);
  g.boundingSphere = new T.Sphere(new T.Vector3(RINK.cx, BASIN.water + 1, AZ), RINK.a + 2);
  const mesh = new T.Mesh(g, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
  mesh.name = "paris-gardens-skaters";
  mesh.matrixAutoUpdate = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  const pos = g.attributes.position.array,
    nor = g.attributes.normal.array;
  const far2 = (mobile ? 95 : 140) ** 2;
  let t = 0;
  const update = (dt, camera) => {
    t += dt;
    if (camera) {
      const dx = camera.position.x - RINK.cx,
        dz = camera.position.z - AZ;
      mesh.visible = dx * dx + dz * dz < far2;
      if (!mesh.visible) return;
    }
    const y0 = BASIN.water + 0.02;
    for (const k of skaters) {
      const ph = k.phase + t * k.speed;
      const c = Math.cos(ph),
        s = Math.sin(ph);
      const px = RINK.cx + c * RINK.a * k.lane,
        pz = AZ + s * RINK.b * k.lane;
      // heading along the tangent (counter-clockwise seen from above)
      let tx = -s * RINK.a,
        tz = c * RINK.b;
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      // local +z (right side) is the outward normal of the path
      const rx = -tz,
        rz = tx;
      const st = Math.sin(t * 5.2 * (0.8 + k.lane * 0.3) + k.stride);
      for (let v = k.start; v < k.end; v++) {
        const j = v * 3;
        let lx = base[j],
          ly = base[j + 1];
        const lz = base[j + 2];
        const w = swing[v];
        // push stroke: the leg swings back and out from the hip
        if (w) {
          const f = 1 - ly / 0.9;
          lx -= w * st * 0.28 * f;
        }
        pos[j] = px + lx * tx + lz * rx;
        pos[j + 1] = y0 + ly;
        pos[j + 2] = pz + lx * tz + lz * rz;
        const nx = baseN[j],
          nz = baseN[j + 2];
        nor[j] = nx * tx + nz * rx;
        nor[j + 1] = baseN[j + 1];
        nor[j + 2] = nx * tz + nz * rz;
      }
    }
    g.attributes.position.needsUpdate = true;
    g.attributes.normal.needsUpdate = true;
  };
  update(0, null);
  return { mesh, update, indices: g.index.count };
}

function buildCentre(r, L, rand, water) {
  const p = r.stone;
  // the parvis (the back steps up from the Place are backSteps())
  paving(p, -236, -172, W(-20), W(20), TOP + 0.01, 4, L);
  // parvis edge: balustrade above the theatre wall, statues
  balustrade(p, -172.4, W(-10), -172.4, W(10), () => TOP, L);
  p.quad([-172, MID - 0.1, W(-10)], [-172, MID - 0.1, W(10)], [-172, TOP + 0.02, W(10)], [-172, TOP + 0.02, W(-10)], STONE, 1, 0, 0);
  // theatre foyer glazing in the wall
  for (let i = 0; i < (L === 0 ? 8 : 5); i++) {
    const n = L === 0 ? 8 : 5,
      a = -8 + (16 * i) / n + 0.25,
      b = -8 + (16 * (i + 1)) / n - 0.25;
    r.lit.quad([-171.95, MID + 0.1, W(a)], [-171.95, MID + 0.1, W(b)], [-171.95, MID + 3.3, W(b)], [-171.95, MID + 3.3, W(a)], [1.4, 1.0, 0.56], 1, 0, 0);
  }
  p.box(-172, -171.4, MID + 3.3, MID + 3.7, W(-8.5), W(8.5), STONE_L);
  // gilded statues on the parvis, four a side, facing the axis
  p.extra = 0.9;
  let pose = 0;
  for (const s of [-1, 1])
    for (const x of [-226, -214, -202, -190]) {
      const z = W(s * 14);
      p.extra = 0;
      p.box(x - 0.7, x + 0.7, TOP, TOP + 1.5, z - 0.7, z + 0.7, STONE_L);
      if (L < 2) p.box(x - 0.82, x + 0.82, TOP + 1.5, TOP + 1.68, z - 0.82, z + 0.82, STONE);
      p.extra = 0.6;
      if (L < 2) figure(p, x, TOP + 1.68, z, 2.7, s > 0 ? Math.PI : 0, pose++, GOLD);
      else p.box(x - 0.3, x + 0.3, TOP + 1.68, TOP + 4.3, z - 0.25, z + 0.25, GOLD);
    }
  p.extra = 0;
  // theatre forecourt and the flanking flights
  paving(p, -172, -152, W(-10), W(10), MID + 0.01, 4, L);
  for (const s of [-1, 1]) {
    const z0 = W(s * 10),
      z1 = W(s * 22);
    stairs(p, -172, -152, Math.min(z0, z1), Math.max(z0, z1), TOP, MID, 0.16, L);
    const ramp = (x) => TOP - ((TOP - MID) * (x + 172)) / 20;
    // inner retaining wall facing the forecourt, outer balustrade
    wallX(p, -172, -152, z0, (x) => ramp(x) + 0.02, () => MID - 0.1, -s);
    balustrade(p, -172, W(s * 10.3), -152, W(s * 10.3), (x) => ramp(x), L);
    balustrade(p, -172, W(s * 22), -152, W(s * 22), (x) => ramp(x), L);
    wallX(p, -172, -132, W(s * 22.25), (x) => (x < -152 ? ramp(x) : MID) + 0.05, (x) => Math.min(lawnProfile(x), x < -152 ? ramp(x) : MID) - 0.3, s);
    lampPost(r, -171, W(s * 23.5), L);
  }
  // middle terrace with its pool and four stone figures
  paving(p, -152, -132, W(-22), W(22), MID + 0.01, 4, L);
  p.box(-148.6, -137.4, MID, MID + 0.5, W(-8.6), W(8.6), STONE_L);
  water.push([-148, -138, W(-8), W(8), MID + 0.42]);
  for (const s of [-1, 1]) {
    balustrade(p, -152, W(s * 22), -132, W(s * 22), () => MID, L);
    for (const x of [-150, -134]) {
      const z = W(s * 19);
      p.box(x - 0.6, x + 0.6, MID, MID + 1.3, z - 0.6, z + 0.6, STONE);
      if (L < 2) figure(p, x, MID + 1.3, z, 2.3, s > 0 ? Math.PI : 0, (x + s * 3) & 3, STONE_L);
    }
  }
  // cascade flight: stepped pools in the centre, stairs either side
  const ramp2 = (x) => MID * (1 - (x + 132) / 28);
  const pools = 7;
  for (let k = 0; k < pools; k++) {
    const a = -132 + 4 * k,
      b = a + 4,
      lvl = ramp2(a) - 0.12;
    p.quad([a, ramp2(a) - 1.05, W(-9)], [b, ramp2(b) - 0.2, W(-9)], [b, ramp2(b) - 0.2, W(9)], [a, ramp2(a) - 1.05, W(9)], BASIN_FLOOR, 0, 1, 0);
    // weir wall at the downhill end
    p.box(b - 0.35, b + 0.05, ramp2(b) - 0.2, lvl + 0.18, W(-9), W(9), STONE_L);
    water.push([a, b - 0.35, W(-8.8), W(8.8), lvl]);
  }
  for (const s of [-1, 1]) {
    const z0 = W(s * 9),
      z1 = W(s * 22);
    stairs(p, -132, -104, Math.min(z0, z1), Math.max(z0, z1), MID, 0, 0.16, L);
    balustrade(p, -132, W(s * 9.2), -104, W(s * 9.2), (x) => ramp2(x), L);
    balustrade(p, -132, W(s * 22), -104, W(s * 22), (x) => ramp2(x), L);
    wallX(p, -132, -104, W(s * 22.25), (x) => Math.max(ramp2(x), lawnProfile(x)) + 0.05, (x) => Math.min(ramp2(x), lawnProfile(x)) - 0.3, s);
    lampPost(r, -131, W(s * 23.5), L);
    lampPost(r, -103, W(s * 23.5), L);
  }
  // the Warsaw basin: rim and dark floor. In December 2026 it is the
  // Trocadéro ice rink (review/paris-ICE.md): the fountain nozzles sit under
  // the rink deck, so only the ice, its boards and the skaters show.
  const { x0, x1, hw, rim } = BASIN;
  p.quad([x0, 0.03, W(-hw)], [x1, 0.03, W(-hw)], [x1, 0.03, W(hw)], [x0, 0.03, W(hw)], BASIN_FLOOR, 0, 1, 0);
  p.box(x0 - 0.9, x0, 0, rim, W(-hw - 0.9), W(hw + 0.9), STONE_L);
  p.box(x1, x1 + 0.9, 0, rim, W(-hw - 0.9), W(hw + 0.9), STONE_L);
  p.box(x0, x1, 0, rim, W(-hw - 0.9), W(-hw), STONE_L);
  p.box(x0, x1, 0, rim, W(hw), W(hw + 0.9), STONE_L);
  water.push([x0, x1, W(-hw), W(hw), BASIN.water, ICE]);
  rinkBoards(r, L);
  // cone yews along the basin and the flight
  for (const s of [-1, 1]) {
    for (let x = x0 + 2; x <= x1 - 2; x += L === 0 ? 5.3 : 8) yew(r, x, W(s * (hw + 3.2)), 3.4, L);
    for (let x = -129; x <= -107; x += L === 0 ? 5.5 : 11) yew(r, x, W(s * 24.6), 2.8, L);
    for (let x = x0 + 6; x <= x1 - 4; x += 14) globeLamp(r, x, W(s * (hw + 5.6)), L);
  }
  // gilded animal groups on plinths beside the lower basin
  for (const s of [-1, 1]) {
    const x = -62,
      z = W(s * 22),
      g = gardenHeight(x, z);
    p.box(x - 3, x + 3, g, g + 1.7, z - 1.4, z + 1.4, STONE);
    if (L < 2) p.box(x - 3.2, x + 3.2, g + 1.7, g + 1.9, z - 1.6, z + 1.6, STONE_L);
    p.extra = 0.85;
    if (L < 2) {
      beast(p, x - 1.1, g + 1.9, z, 2.2, Math.PI / 2, s > 0 ? "bull" : "horse", GOLD);
      beast(p, x + 1.5, g + 1.9, z + s * 0.2, 1.7, -Math.PI / 2 + 0.3, s > 0 ? "deer" : "horse", GOLD);
    } else p.box(x - 2.4, x + 2.4, g + 1.9, g + 3.6, z - 0.4, z + 0.4, GOLD);
    p.extra = 0;
  }
  // the two great bronzes at the head of the gardens
  for (const s of [-1, 1]) {
    const x = -156,
      z = W(s * 30),
      g = gardenHeight(x, z);
    p.box(x - 1.6, x + 1.6, g - 0.5, g + 2.8, z - 1.6, z + 1.6, STONE);
    p.box(x - 1.8, x + 1.8, g + 2.8, g + 3.1, z - 1.8, z + 1.8, STONE_L);
    p.extra = 0.22;
    if (L < 2) figure(p, x, g + 3.1, z, 5.6, Math.PI / 2, s > 0 ? 3 : 1, BRONZE);
    else p.box(x - 0.6, x + 0.6, g + 3.1, g + 8.6, z - 0.5, z + 0.5, BRONZE);
    p.extra = 0;
  }
  // lamps on the parvis corners and lower terrace
  for (const s of [-1, 1]) lampPost(r, -174, W(s * 18.5), L);
}

// Back flight from the Place: rising toward +x (the stairs helper descends).
function backSteps(p, L) {
  const x0 = -252,
    x1 = -236,
    n = 50,
    dx = (x1 - x0) / n,
    dy = TOP / n;
  if (L >= 2) {
    p.quad([x0, 0, W(-20)], [x1, TOP, W(-20)], [x1, TOP, W(20)], [x0, 0, W(20)], STEP, 0, 1, 0);
  } else
    for (let i = 0; i < n; i++) {
      const a = x0 + dx * i,
        b = a + dx,
        top = dy * (i + 1);
      p.quad([a, top, W(-20)], [b, top, W(-20)], [b, top, W(20)], [a, top, W(20)], i % 2 ? STEP : PAVING, 0, 1, 0);
      p.quad([a, top - dy - 0.02, W(-20)], [a, top, W(-20)], [a, top, W(20)], [a, top - dy - 0.02, W(20)], STONE_D, -1, 0, 0);
    }
  for (const s of [-1, 1]) {
    const z = W(s * 20.4);
    p.hexa(
      [
        [x0, -0.3, z - 0.4],
        [x1, -0.3, z - 0.4],
        [x1, -0.3, z + 0.4],
        [x0, -0.3, z + 0.4],
        [x0, 1, z - 0.4],
        [x1, TOP + 1.05, z - 0.4],
        [x1, TOP + 1.05, z + 0.4],
        [x0, 1, z + 0.4],
      ],
      STONE_L,
    );
  }
}

function buildLawns(regionAt, L, rand) {
  // trees on the side slopes and the lower lawns, avoiding alleys and stairs
  // (LAWN_SITES); each one smashable, its remains hidden until it is
  const want = Math.min(L === 0 ? LAWN_TREES : L === 1 ? 52 : 27, LAWN_SITES.length);
  for (let i = 0; i < want; i++) {
    const [x, z] = LAWN_SITES[i],
      r = regionAt(z);
    (r.smash ??= []).push(
      tracked(
        r,
        REGION_KEYS,
        `tree-paris-lawn-${i}`,
        () => tree(r, x, z, rand, L),
        (t) => felledTree(r, x, z, t, L),
      ),
    );
  }
  // lamps along the straight alleys
  for (const s of [-1, 1])
    for (let x = -168; x <= -44; x += 15) {
      const v = s * 38.6;
      if (Math.hypot(x - CX, v) < R_IN - 4) globeLamp(regionAt(W(v)), x, W(v), L);
    }
}

// Lawn, gravel alleys and the bowl edge as one height-following grid.
function buildTerrain(mobile) {
  const cell = mobile ? 5 : 4;
  const kx = [-252, -236, -172, -152, -132, -104, -46, -30];
  const kv = [-28, -26, -22, -20, -13, 13, 20, 22, 26, 28];
  const xs = [],
    zs = [];
  for (let x = -252; x <= -30; x += cell) xs.push(x);
  for (const k of kx) xs.push(k);
  for (let z = -76; z <= 172; z += cell) zs.push(z);
  for (const k of kv) zs.push(AZ + k);
  const uniq = (a) => {
    a.sort((p, q) => p - q);
    return a.filter((v, i) => i === 0 || v - a[i - 1] > 0.6);
  };
  const X = uniq(xs),
    Z = uniq(zs);
  const p = new Part(true);
  const at = new Map();
  const vtx = (i, j) => {
    const key = i * 4096 + j;
    let id = at.get(key);
    if (id !== undefined) return id;
    const x = X[i],
      z = Z[j],
      y = gardenHeight(x, z) + 0.02;
    const e = 0.5;
    const nx = gardenHeight(x - e, z) - gardenHeight(x + e, z),
      nz = gardenHeight(x, z - e) - gardenHeight(x, z + e);
    const l = Math.hypot(nx, 2 * e, nz);
    const v = z - AZ,
      av = Math.abs(v),
      d = Math.hypot(x - CX, v);
    const path = Math.abs(av - 36) < 2.2 || Math.abs(d - 98) < 2.2 || (x > -112 && x < -100 && av < 40) || (x > -104 && av > 13 && av < 18.5);
    const j0 = 0.88 + ((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1) * 0.12;
    const c = path ? GRAVEL : LAWN;
    id = p.n;
    p.vert(x, y, z, nx / l, (2 * e) / l, nz / l, [c[0] * Math.abs(j0), c[1] * Math.abs(j0), c[2] * Math.abs(j0)]);
    at.set(key, id);
    return id;
  };
  for (let i = 0; i < X.length - 1; i++)
    for (let j = 0; j < Z.length - 1; j++) {
      const cx = (X[i] + X[i + 1]) / 2,
        cz = (Z[j] + Z[j + 1]) / 2;
      const v = cz - AZ,
        av = Math.abs(v),
        d = Math.hypot(cx - CX, v);
      const place = cx < -172 && av < 28;
      if (!place && d > R_IN + 2) continue;
      if (av < 22 && cx > -252 && cx < -104) continue; // paved and stepped axis
      if (av < 13 && cx > BASIN.x0 && cx < BASIN.x1) continue; // basin floor
      if (cx > PAV.x0 && cx < PAV.x1 && av > PAV.v0 && av < PAV.v1) continue; // under pavilions
      const a = vtx(i, j),
        b = vtx(i + 1, j),
        c = vtx(i + 1, j + 1),
        dd = vtx(i, j + 1);
      // +y up: (a, dd, c) winding gives an upward normal for x right, z down
      p.idx.push(a, dd, c, a, c, b);
    }
  return p;
}

// Tower reflection streak for the still basin (additive, animated).
function streakTexture() {
  const w = 32,
    h = 128,
    data = new Uint8Array(w * h * 4);
  const r = rng(99);
  const rows = [];
  for (let y = 0; y < h; y++) rows.push(0.35 + 0.65 * r());
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w - 0.5;
      const jitter = Math.sin(y * 0.7) * 0.06;
      const a = Math.exp(-(((u - jitter) / 0.17) ** 2)) * rows[y];
      const i = (y * w + x) * 4;
      data[i] = 255;
      data[i + 1] = 200;
      data[i + 2] = 120;
      data[i + 3] = Math.round(255 * a);
    }
  const t = new T.DataTexture(data, w, h, T.RGBAFormat);
  t.wrapS = T.ClampToEdgeWrapping;
  t.wrapT = T.RepeatWrapping;
  t.magFilter = T.LinearFilter;
  t.minFilter = T.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// Ashlar joints and a faint mottling for the limestone.
function stoneTexture(size) {
  const data = new Uint8Array(size * size * 4);
  const r = rng(4242);
  const course = size / 4;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const row = Math.floor(y / course);
      const off = row % 2 ? size / 6 : 0;
      const joint = y % course < 1.2 || (x + off) % (size / 3) < 1.2;
      const n = 0.9 + r() * 0.1;
      const v = Math.round(255 * (joint ? 0.72 : n));
      const i = (y * size + x) * 4;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
  const t = new T.DataTexture(data, size, size, T.RGBAFormat);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.magFilter = T.LinearFilter;
  t.minFilter = T.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = T.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

class Caster extends T.Mesh {
  onBeforeRender(r, s, c, geometry) {
    geometry.setDrawRange(1e9, 0);
  }
  onBeforeShadow(r, o, c, sc, geometry) {
    geometry.setDrawRange(0, Infinity);
  }
  onAfterShadow(r, o, c, sc, geometry) {
    geometry.setDrawRange(1e9, 0);
  }
}

const REGIONS = {
  centre: { origin: [-150, 8, AZ] },
  north: { origin: [CX - R_MID * Math.cos(0.82), 12, AZ - R_MID * Math.sin(0.82)] },
  south: { origin: [CX - R_MID * Math.cos(0.82), 12, AZ + R_MID * Math.sin(0.82)] },
};
const MATS = ["stone", "lit", "leaf", "lamp"];

// ---------------------------------------------------------------------------
// DC41 GROVE: raised, terraced gardens on the two outer flanks of the palace
// (the city side, between the pavilions, the wings and the streets), and
// architectural trim on the plain outer faces of the pavilions. Original
// layout. One stone-material LOD per flank, anchored on the flank itself
// (the region anchors are 110 m+ away): near detail, a cheap far level (flat
// lawn tops, four-sided crowns) and nothing beyond GROVE_LOD.far, so spawn
// and the tower pay no draw. Greens share the stone draw with a fixed
// texture coordinate off the ashlar joints. Globes and wall lanterns go in
// the centre lamp draw. No footprints: beds are knee-high to the dinosaur
// and the walks stay open.

const GROVE_LOD = { anchor: [-205, -50], near: [130, 95], far: [215, 195] }; // [desktop, phone]; anchor z mirrors per flank
const GROVE_CELL = 9,
  GROVE_GAP = 2.8,
  GROVE_STEP = GROVE_CELL + GROVE_GAP;
const LAWN_TOP = [0.13, 0.21, 0.1],
  SCONCE = [0.95, 0.8, 0.58],
  TWIG_D = [0.12, 0.095, 0.08];
// Avenue du President Wilson centreline (paris-map.json, w 11) bounds the -z flank.
const wilsonX = (z) => -269.1 + ((z + 3.9) / -115.4) * 60.1;

function groveIn(s, x, z) {
  const v = z - AZ;
  if (s * v <= PAV.v1 + 6) return false; // walk along the pavilion outer face
  if (x > -128 || x < (s < 0 ? wilsonX(z) + 13 : -247)) return false; // street, sidewalk and tree row
  if (s < 0 ? z < -98 : z > 192) return false; // crossings and blocks beyond
  return Math.hypot(x - CX, v) > R_OUT + 6; // walk along the wing outer face
}

function groveTree(r, x, z, rand, L, near) {
  const y = gardenHeight(x, z),
    h = 7.5 + rand() * 3.5,
    ever = rand() < 0.25;
  if (!near) {
    r.stone.cyl(x, y, z, 0.25, 0.15, h * 0.4, 3, TRUNK, false);
    r.leaf.cyl(x, y + h * 0.35, z, ever ? 2.2 : 2.5, 0, h * 0.65, 4, ever ? PINE : TWIG_D, false);
    return null;
  }
  r.stone.cyl(x, y, z, 0.3, 0.17, h * (ever ? 0.35 : 0.55), 5, TRUNK, false);
  if (ever) {
    r.leaf.cyl(x, y + h * 0.3, z, 2.3, 0, h * 0.75, L === 0 ? 6 : 5, PINE, false);
    return { h, cr: 2.3, crown: PINE };
  }
  const cr = 2 + rand() * 0.7,
    n = 5;
  // crown widening out of the fork, then a rounded top (no flat underside)
  r.leaf.cyl(x, y + h * 0.42, z, cr * 0.45, cr, h * 0.28, n, TWIG_D, false);
  r.leaf.cyl(x, y + h * 0.7, z, cr, 0, h * 0.32, n, TWIG_D, false);
  return { h, cr, crown: TWIG_D };
}

// DC46 GARDEN: a grove tree with a stable id. The near level adds its felled
// remains (hidden until smashed) and records the spot for its footprint; the
// far level only drops the tree (no remains so far out). The flank's stone
// and green views share one index list, so only "stone" is tracked.
function groveTreeAt(r, list, sites, id, x, z, rand, L, near) {
  list.push(
    tracked(
      r,
      ["stone"],
      id,
      () => groveTree(r, x, z, rand, L, near),
      (t) => t && felledTree(r, x, z, t, L),
    ),
  );
  if (near) sites.push([id, x, z]);
}

// Same Part, but every vertex samples one clean texel of the stone map.
function greenView(part) {
  const g = Object.create(part);
  g.vert = function (x, y, z, nx, ny, nz, c) {
    part.vert(x, y, z, nx, ny, nz, c);
    part.uv[part.uv.length - 2] = 0.15;
    part.uv[part.uv.length - 1] = 0.12;
  };
  return g;
}

// Returns { smash: { [s]: tracked[] }, sites: [[id, x, z]] (near only) }.
function buildGrove(flank, L, near, lampPart) {
  const rand = rng(41041);
  const smash = { [-1]: [], [1]: [] },
    sites = [];
  for (const s of [-1, 1]) {
    const region = { stone: flank[s], leaf: greenView(flank[s]) },
      regionAt = () => region,
      side = s < 0 ? "n" : "s",
      plant = (id, x, z) => groveTreeAt(region, smash[s], sites, `tree-paris-grove-${side}-${id}`, x, z, rand, L, near);
    // grid of beds stepping outward from the pavilion (k = 0 nearest)
    const cells = [];
    let ix = 0;
    for (let k = 0; k < 12; k++) {
      const va = s * (PAV.v1 + 7 + k * GROVE_STEP),
        vb = va + s * GROVE_CELL;
      const z0 = W(Math.min(va, vb)),
        z1 = W(Math.max(va, vb));
      // each row starts at the street edge, so the beds follow the avenue
      const xs = s < 0 ? Math.max(-247, wilsonX(z0) + 13, wilsonX(z1) + 13) : -247;
      for (let x = xs; x + GROVE_CELL <= -128; x += GROVE_STEP, ix++) {
        const x1 = x + GROVE_CELL;
        if (groveIn(s, x, z0) && groveIn(s, x1, z0) && groveIn(s, x, z1) && groveIn(s, x1, z1)) cells.push({ x0: x, x1, z0, z1, k, ix });
      }
    }
    // focal bed for a statue: second row, nearest the pavilion centre line
    let focal = null;
    for (const c of cells) if (c.k === 2 && (!focal || Math.abs(c.x0 + 4.5 + 209) < Math.abs(focal.x0 + 4.5 + 209))) focal = c;
    let lamps = 0;
    for (const c of cells) {
      const r = regionAt((c.z0 + c.z1) / 2),
        p = r.stone,
        leaf = r.leaf;
      p.extra = 0;
      const { x0, x1, z0, z1, k } = c;
      const mx = (x0 + x1) / 2,
        mz = (z0 + z1) / 2;
      const y = gardenHeight(mx, mz),
        hb = k < 2 ? 0.8 : k < 4 ? 0.55 : 0.32, // terraces step down away from the palace
        top = y + hb;
      const t = rand();
      const kind = c === focal ? "statue" : t < 0.38 ? "bosquet" : t < 0.72 ? "parterre" : "topiary";
      if (!near) {
        leaf.quad([x0, top, z0], [x1, top, z0], [x1, top, z1], [x0, top, z1], LAWN, 0, 1, 0);
        if (kind === "bosquet") {
          const tx = mx + (rand() - 0.5) * 3,
            tz = mz + (rand() - 0.5) * 3;
          plant(`c${c.ix}`, tx, tz);
        }
        continue;
      }
      // stone kerb with the lawn set on it
      p.box(x0, x1, y - 0.1, top, z0, z1, STONE_D);
      leaf.quad([x0 + 0.3, top + 0.03, z0 + 0.3], [x1 - 0.3, top + 0.03, z0 + 0.3], [x1 - 0.3, top + 0.03, z1 - 0.3], [x0 + 0.3, top + 0.03, z1 - 0.3], (c.ix + k) % 2 ? LAWN : LAWN_TOP, 0, 1, 0);
      // two steps up the tallest beds from the walk on the palace side
      if (k === 0) {
        const ze = s < 0 ? z1 : z0,
          o = -s; // outward toward the pavilion walk
        for (const [d0, d1, yy] of [
          [0, 0.5, top],
          [0.5, 1.0, y + hb * 0.5],
        ])
          p.box(mx - 1.6, mx + 1.6, y - 0.1, yy, Math.min(ze + o * d0, ze + o * d1), Math.max(ze + o * d0, ze + o * d1), STEP);
      }
      if (kind === "bosquet") {
        const tx = mx - 2 + (rand() - 0.5) * 1.5,
          tz = mz - 2 * s + (rand() - 0.5) * 1.5;
        plant(`c${c.ix}`, tx, tz);
      } else if (kind === "parterre") {
        // clipped box hedges round the bed
        const e = 0.45,
          hh = top + 0.75;
        leaf.box(x0 + 0.4, x1 - 0.4, top, hh, z0 + 0.4, z0 + 0.4 + e, YEW);
        leaf.box(x0 + 0.4, x1 - 0.4, top, hh, z1 - 0.4 - e, z1 - 0.4, YEW);
        for (const xx of [x0 + 0.4, x1 - 0.4 - e]) leaf.box(xx, xx + e, top, hh, z0 + 0.4 + e, z1 - 0.4 - e, YEW);
        leaf.cyl(mx, top, mz, 0.8, 0, 2.6, 5, YEW, false);
      } else if (kind === "topiary") {
        leaf.cyl(mx, top, mz, 1.1, 0, 3.6, 6, YEW, false);
      } else {
        // pale stone figure on a plinth in a hedged round
        p.box(mx - 0.9, mx + 0.9, top, top + 2.1, mz - 0.9, mz + 0.9, STONE);
        p.box(mx - 1.1, mx + 1.1, top + 2.1, top + 2.35, mz - 1.1, mz + 1.1, STONE_L);
        if (L === 0) figure(p, mx, top + 2.35, mz, 2.5, s < 0 ? Math.PI : 0, 1, STONE_L);
        else p.cyl(mx, top + 2.35, mz, 0.45, 0.6, 0.9, 6, STONE_L);
        leaf.cyl(mx, top, mz, 3.3, 3.3, 0.7, L === 0 ? 12 : 8, YEW, false);
      }
      // globe lamps at some walk crossings
      if ((c.ix + k) % 3 === 0 && lamps < 5) {
        globeLamp({ stone: p, lamp: lampPart }, x0 - GROVE_GAP / 2, s < 0 ? z1 + GROVE_GAP / 2 : z0 - GROVE_GAP / 2, L);
        lamps++;
      }
    }
    // a row of street trees along the edge (Wilson sidewalk / the place side)
    let j = 0;
    if (s < 0) for (let z = -22; z >= -96; z -= 9.5) plant(`r${j++}`, wilsonX(z) + 9.5, z);
    else for (let z = 108; z <= 190; z += 9.5) plant(`r${j++}`, -250, z);
  }
  return { smash, sites };
}

// Outer and place faces of the pavilions: rusticated plinth, string course,
// pilasters, window hoods, bronze transoms and iron wall lanterns. Bays match
// the windows buildPavilion draws (same counts per level).
function pavilionTrim(r, s, L, lampsOnly = false) {
  const p = lampsOnly ? new Part() : r.stone, // lanterns only: the stone is thrown away
    lamp = r.lamp;
  p.extra = 0;
  const { x0, x1, h } = PAV;
  const zo = W(s * PAV.v1),
    za = Math.min(W(s * PAV.v0), zo),
    zb = Math.max(W(s * PAV.v0), zo);
  const faces = [
    { len: x1 - x0 - 2, at: (t, d) => [x0 + 1 + t, zo + s * d] },
    { len: zb - za - 2, at: (t, d) => [x0 - d, za + 1 + t] },
  ];
  const yWin = h - 4;
  for (const f of faces) {
    const n = Math.max(2, Math.round(f.len / (L === 0 ? 4 : 6)));
    const box = (t0, t1, y0, y1, d0, d1, c, part = p) => {
      const [ax, az] = f.at(t0, d0),
        [bx, bz] = f.at(t1, d1);
      part.box(Math.min(ax, bx), Math.max(ax, bx), y0, y1, Math.min(az, bz), Math.max(az, bz), c);
    };
    box(-1.4, f.len + 1.4, -0.2, 1.1, -0.1, 0.4, STONE_D); // plinth
    box(-1.4, f.len + 1.4, 5.6, 6.1, -0.1, 0.45, STONE_L); // string course
    box(-1.2, f.len + 1.2, h - 3, h - 1.6, -0.1, 0.25, STONE_L); // frieze under the cornice
    for (let i = 0; i <= n; i++) {
      const t = (f.len * i) / n;
      box(t - 0.5, t + 0.5, 1.1, h - 3, -0.1, 0.3, STONE_L); // pilaster
      if (i % 2 === 0) {
        // wall lantern on an iron bracket
        box(t - 0.08, t + 0.08, 3.0, 3.25, 0.3, 0.8, IRON);
        box(t - 0.17, t + 0.17, 3.25, 3.75, 0.62, 0.96, SCONCE, lamp);
        if (L === 0) box(t - 0.22, t + 0.22, 3.75, 3.87, 0.57, 1.01, IRON);
      }
    }
    for (let i = 0; i < n; i++) {
      const w0 = (f.len * (i + 0.3)) / n,
        w1 = (f.len * (i + 0.7)) / n,
        wm = (w0 + w1) / 2;
      box(w0 - 0.35, w1 + 0.35, yWin + 0.05, yWin + 0.5, -0.1, 0.35, STONE_L); // hood
      box(w0, w1, 12.6, 12.9, -0.05, 0.1, BRONZE); // transom
      if (L === 0) box(wm - 0.07, wm + 0.07, 6.5, yWin, -0.05, 0.1, BRONZE); // mullion
    }
  }
}

function buildLevel(L, water) {
  const make = () => ({ stone: new Part(), lit: new Part(true), leaf: new Part(true), lamp: new Part(true) });
  const regions = { centre: make(), north: make(), south: make() };
  const rand = rng(20261214);
  buildCentre(regions.centre, L, rand, water);
  backSteps(regions.centre.stone, L);
  for (const s of [-1, 1]) {
    buildPavilion(regions.centre, s, L, rand);
    buildWing(s < 0 ? regions.north : regions.south, s, L, rand);
  }
  // trees and alley lamps go to the region they stand in
  buildLawns((z) => (z < AZ - 45 ? regions.north : z > AZ + 45 ? regions.south : regions.centre), L, rand);
  (regions.centre.smash ??= []).push(...buildMarket(regions.centre, L, rng(35063)));
  return regions;
}

/**
 * Build the Palais de Chaillot and the Trocadéro gardens.
 * @param {THREE.Scene} scene
 * @param {boolean} mobile phones start one detail level coarser
 * @returns {{group, footprints, update, height, stats, dispose}}
 */
export function buildGardens(scene, mobile = false) {
  const group = new T.Group();
  group.name = "paris-gardens";

  const stoneMap = stoneTexture(mobile ? 128 : 256);
  const materials = {
    stone: new T.MeshStandardMaterial({ vertexColors: true, map: stoneMap, roughness: 0.8, metalness: 0 }),
    lit: new T.MeshBasicMaterial({ vertexColors: true }),
    leaf: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }),
    lamp: new T.MeshBasicMaterial({ color: new T.Color(2.4, 1.75, 1.0), vertexColors: true }),
  };
  const flood = { value: new T.Color(0.95, 0.66, 0.36) };
  materials.stone.onBeforeCompile = (shader) => {
    shader.uniforms.floodColor = flood;
    shader.vertexShader =
      "attribute float glow;\nvarying float vGlow;\n" + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlow = glow;");
    shader.fragmentShader =
      "uniform vec3 floodColor;\nvarying float vGlow;\n" +
      shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * floodColor * vGlow;",
      );
  };
  materials.stone.customProgramCacheKey = () => "paris-gardens-flood";

  const levels = mobile ? [1, 2] : [0, 1];
  const far = { centre: mobile ? 120 : 170, north: mobile ? 110 : 160, south: mobile ? 110 : 160 };
  const waters = [];
  const built = levels.map((L, i) => buildLevel(L, i === 0 ? waters : []));
  const stats = { levels, indices: {}, draws: 0 };
  // DC41 GROVE: flank gardens and pavilion trim per flank; lamps into the
  // centre lamp parts of both levels (built before the region meshes below)
  const groveSmash = [];
  let groveSites = [];
  const groves = levels.map((L, i) => {
    const flank = { [-1]: new Part(), [1]: new Part() };
    const made = buildGrove(flank, L, i === 0, built[i].centre.lamp);
    groveSmash.push(made.smash);
    if (i === 0) groveSites = made.sites;
    // trim in the flank's near level; its lanterns in every centre lamp level
    // (bays follow the near level so they always sit on the pilasters)
    for (const s of [-1, 1]) pavilionTrim({ stone: flank[s], lamp: built[i].centre.lamp }, s, levels[0], i > 0);
    return flank;
  });
  // DC41 UPPER / DC46 GARDEN: smashable pieces (market chalets, lawn and
  // grove trees). Each mesh holding any keeps a copy of its full index list;
  // a smash rebuilds the live list without the piece's intact ranges (and
  // with its remains), so neither state submits the other's indices or costs
  // a draw call. Only meshes holding a changed id are rebuilt.
  const smashMeshes = [],
    smashed = new Set();
  const addSmash = (g, entries, key) => {
    const list = entries.map((e) => ({ id: e.id, intact: e.intact[key], rubble: e.rubble[key] })).filter((e) => e.intact || e.rubble);
    if (list.length) smashMeshes.push({ g, orig: g.index.array.slice(), list, ids: new Set(list.map((e) => e.id)), dirty: true });
  };
  for (const s of [-1, 1]) {
    const lod = new T.LOD();
    lod.name = `paris-gardens-grove-${s < 0 ? "north" : "south"}`;
    const [ax, az] = GROVE_LOD.anchor,
      oz = s < 0 ? az : 2 * AZ - az,
      k = mobile ? 1 : 0;
    lod.position.set(ax, 0, oz);
    const counts = [];
    groves.forEach((flank, i) => {
      const g = flank[s].geometry();
      g.translate(-ax, 0, -oz);
      g.computeBoundingSphere();
      const m = new T.Mesh(g, materials.stone);
      m.name = `${lod.name}-${i ? "far" : "near"}`;
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      lod.addLevel(m, i === 0 ? 0 : GROVE_LOD.near[k]);
      counts.push(g.index.count);
      addSmash(g, groveSmash[i][s], "stone");
    });
    lod.addLevel(new T.Object3D(), GROVE_LOD.far[k]);
    stats.indices[`grove-${s < 0 ? "north" : "south"}`] = counts;
    stats.draws++;
    group.add(lod);
  }
  const applySmash = () => {
    for (const t of smashMeshes) {
      if (!t.dirty) continue;
      t.dirty = false;
      const hide = [];
      for (const e of t.list) {
        const r = smashed.has(e.id) ? e.intact : e.rubble;
        if (r) hide.push(r);
      }
      hide.sort((a, b) => a[0] - b[0]);
      const arr = t.g.index.array;
      let o = 0,
        at = 0;
      for (const [a, b] of hide) {
        arr.set(t.orig.subarray(at, a), o);
        o += a - at;
        at = b;
      }
      arr.set(t.orig.subarray(at), o);
      o += t.orig.length - at;
      t.g.index.needsUpdate = true;
      t.g.setDrawRange(0, o);
    }
  };
  let smashQueued = false;
  const queueSmash = (id) => {
    for (const t of smashMeshes) if (t.ids.has(id)) t.dirty = true;
    if (smashQueued) return;
    smashQueued = true;
    queueMicrotask(() => {
      smashQueued = false;
      applySmash();
    });
  };
  for (const [name, reg] of Object.entries(REGIONS)) {
    const [ox, oy, oz] = reg.origin;
    for (const key of MATS) {
      const lod = new T.LOD();
      lod.name = `paris-gardens-${name}-${key}`;
      lod.position.set(ox, oy, oz);
      const counts = [];
      built.forEach((regions, i) => {
        const part = regions[name][key];
        if (!part.n) return;
        const g = part.geometry();
        g.translate(-ox, -oy, -oz);
        g.computeBoundingSphere();
        const m = new T.Mesh(g, materials[key]);
        m.name = `${lod.name}-${levels[i]}`;
        m.castShadow = false;
        m.receiveShadow = key === "stone" || key === "leaf";
        m.matrixAutoUpdate = false;
        lod.addLevel(m, i === 0 ? 0 : far[name]);
        counts.push(g.index.count);
        // DC41 UPPER / DC46 GARDEN: piece and remains index ranges in this mesh
        if (regions[name].smash) addSmash(g, regions[name].smash, key);
      });
      if (!lod.levels.length) continue;
      stats.indices[`${name}-${key}`] = counts;
      stats.draws++;
      group.add(lod);
    }
  }
  applySmash(); // every chalet and tree standing, remains hidden

  // terrain
  const terrainPart = buildTerrain(mobile);
  const terrainGeo = terrainPart.geometry();
  terrainGeo.deleteAttribute("uv");
  const terrain = new T.Mesh(
    terrainGeo,
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }),
  );
  terrain.name = "paris-gardens-terrain";
  terrain.receiveShadow = true;
  terrain.matrixAutoUpdate = false;
  group.add(terrain);
  stats.indices.terrain = [terrainGeo.index.count];
  stats.draws++;

  // still water and the rink ice: terrace pool, cascade pools, basin (one
  // draw; the tint is per vertex, so the ice costs no extra material)
  {
    const p = new Part(true);
    const wc = new T.Color(0x0c1924),
      dark = [wc.r, wc.g, wc.b];
    for (const [x0, x1, z0, z1, y, c] of waters) p.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], c ?? dark, 0, 1, 0);
    const g = p.geometry();
    g.deleteAttribute("uv");
    const m = new T.Mesh(
      g,
      new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.7, emissive: 0x0a1018, envMapIntensity: 1.6 }),
    );
    m.name = "paris-gardens-water";
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    group.add(m);
    stats.indices.water = [g.index.count];
    stats.draws++;
  }

  // golden tower reflection along the basin axis, a little broader and
  // softer on ice than it was on still water
  const streakMap = streakTexture();
  const streakMat = new T.MeshBasicMaterial({
    map: streakMap,
    color: new T.Color(1.5, 1.08, 0.5),
    transparent: true,
    opacity: 0.6,
    blending: T.AdditiveBlending,
    depthWrite: false,
  });
  {
    const y = BASIN.water + 0.02,
      x0 = BASIN.x0 + 1,
      x1 = BASIN.x1 - 1,
      hw = 3.8;
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute([x0, y, W(-hw), x1, y, W(-hw), x1, y, W(hw), x0, y, W(hw)], 3));
    g.setAttribute("uv", new T.Float32BufferAttribute([0, 0, 0, 3, 1, 3, 1, 0], 2));
    g.setIndex([0, 2, 1, 0, 3, 2]);
    g.computeBoundingSphere();
    const m = new T.Mesh(g, streakMat);
    m.name = "paris-gardens-reflection";
    m.renderOrder = 2;
    m.matrixAutoUpdate = false;
    group.add(m);
    stats.draws++;
  }

  // skaters on the rink (one draw, hidden when the camera is far)
  const skaters = buildSkaters(mobile);
  group.add(skaters.mesh);
  stats.indices.skaters = [skaters.indices];
  stats.draws++;

  // shadow casters: pavilions, wing chunks, the two bronzes
  {
    const p = new Part(true);
    for (const s of [-1, 1]) {
      const za = Math.min(W(s * PAV.v0), W(s * PAV.v1)),
        zb = Math.max(W(s * PAV.v0), W(s * PAV.v1));
      p.box(PAV.x0, PAV.x1, 0, PAV.h, za, zb, [1, 1, 1]);
      const n = 8;
      for (let i = 0; i < n; i++) {
        const a = PHI0 + ((PHI1 - PHI0) * i) / n,
          b = PHI0 + ((PHI1 - PHI0) * (i + 1)) / n;
        const q = (phi, r, y) => {
          const [x, z] = arc(s, phi, r);
          return [x, y, z];
        };
        p.hexa([q(a, R_IN, 0), q(b, R_IN, 0), q(b, R_OUT, 0), q(a, R_OUT, 0), q(a, R_IN, ROOF), q(b, R_IN, ROOF), q(b, R_OUT, ROOF), q(a, R_OUT, ROOF)], [1, 1, 1]);
      }
      const g = gardenHeight(-156, W(s * 30));
      p.box(-157.6, -154.4, g, g + 8.5, W(s * 30) - 1.6, W(s * 30) + 1.6, [1, 1, 1]);
    }
    const g = p.geometry();
    g.deleteAttribute("color");
    g.deleteAttribute("uv");
    g.setDrawRange(1e9, 0);
    const caster = new Caster(g, new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    caster.name = "paris-gardens-shadow-proxy";
    caster.castShadow = true;
    caster.receiveShadow = false;
    caster.frustumCulled = false;
    group.add(caster);
  }

  group.updateMatrixWorld(true);
  scene.add(group);

  // Collision outlines (footprint.js prepare; h is the absolute top).
  const footprints = [];
  // game.js syncKiosks contract: setSmashed(on) is visual only, idempotent.
  const smashSetter = (id) => (on) => {
    if (!!on === smashed.has(id)) return;
    if (on) smashed.add(id);
    else smashed.delete(id);
    queueSmash(id);
  };
  const rect = (x0, x1, z0, z1, h, name) =>
    footprints.push(prepare([x0, Math.min(z0, z1), x1, Math.min(z0, z1), x1, Math.max(z0, z1), x0, Math.max(z0, z1)], { h, name }));
  for (const s of [-1, 1]) {
    rect(PAV.x0, PAV.x1, W(s * PAV.v0), W(s * PAV.v1), PAV.h, "paris-chaillot-pavilion");
    const n = 8;
    for (let i = 0; i < n; i++) {
      const a = PHI0 + ((PHI1 - PHI0) * i) / n,
        b = PHI0 + ((PHI1 - PHI0) * (i + 1)) / n;
      const ring = [...arc(s, a, R_IN - 0.4), ...arc(s, b, R_IN - 0.4), ...arc(s, b, R_OUT), ...arc(s, a, R_OUT)];
      footprints.push(prepare(ring, { h: ROOF + 0.3, name: "paris-chaillot-wing" }));
    }
    const tipA = PHI1 - (4 * Math.PI) / 180;
    footprints.push(
      prepare([...arc(s, tipA, R_IN - 1.2), ...arc(s, PHI1, R_IN - 1.2), ...arc(s, PHI1, R_OUT + 1.2), ...arc(s, tipA, R_OUT + 1.2)], {
        h: ROOF + 1.6,
        name: "paris-chaillot-wing-end",
      }),
    );
    for (const x of [-226, -214, -202, -190]) rect(x - 0.82, x + 0.82, W(s * 14) - 0.82, W(s * 14) + 0.82, TOP + 4.4, "paris-parvis-statue");
    {
      const z = W(s * 30),
        g = gardenHeight(-156, z);
      rect(-157.8, -154.2, z - 1.8, z + 1.8, g + 8.7, "paris-trocadero-bronze");
    }
    {
      const z = W(s * 22),
        g = gardenHeight(-62, z);
      rect(-65.2, -58.8, z - 1.6, z + 1.6, g + 3.8, "paris-trocadero-gilded-group");
    }
  }
  rect(-173, -171.4, W(-10), W(10), TOP + 1.05, "paris-theatre-wall");
  // DC41 UPPER: one outline per chalet (the old run outlines cut at the
  // pitch, so the walks are unchanged), each a smashable market kiosk
  // (game.js syncKiosks: stable kioskId, setSmashed(on) is visual only).
  MARKET.forEach((c, k) => {
    const x0 = c.x - MKT.W / 2 - 0.2,
      x1 = c.x + MKT.W / 2 + 0.2,
      z0 = c.z - MKT.D / 2 - 0.6,
      z1 = c.z + MKT.D / 2 + 0.2;
    footprints.push(
      prepare([x0, z0, x1, z0, x1, z1, x0, z1], {
        h: c.base + MKT.H + MKT.RISE + 0.12,
        name: "paris-trocadero-chalet",
        kioskId: `paris-market-upper-${k}`,
        setSmashed: smashSetter(`paris-market-upper-${k}`),
      }),
    );
  });
  // DC46 GARDEN: every lawn tree (all LAWN_SITES on every device, so ids and
  // stomps agree between a phone host and a desktop guest even where a level
  // draws fewer) and every near-level grove tree is a scoreless "tree-"
  // kiosk. Trigger only: a small trunk disc with h 0, which game.js treats
  // as walkable for the dinosaur (valid, its navigation, the head check and
  // darts all skip it), so the trees block nothing they did not before.
  const trunk = (x, z) => {
    const ring = [];
    for (let i = 0; i < 6; i++) ring.push(x + Math.cos((i * Math.PI) / 3) * 0.45, z + Math.sin((i * Math.PI) / 3) * 0.45);
    return ring;
  };
  const treeFoot = (id, x, z) =>
    footprints.push(prepare(trunk(x, z), { h: 0, name: "paris-garden-tree", kioskId: id, setSmashed: smashSetter(id) }));
  LAWN_SITES.forEach(([x, z], i) => treeFoot(`tree-paris-lawn-${i}`, x, z));
  for (const [id, x, z] of groveSites) treeFoot(id, x, z);
  // Ring orientation in prepare() rings is free (contains() is even-odd).

  // DC41 UPPER: fog cull. Each top-level draw (every LOD, the terrain, the
  // water, the reflection, the skaters) has a world box; when its nearest
  // point lies deeper than the fog's end it would draw as pure fog, so it is
  // hidden. Leaf, lamps and water go a little earlier (95% fogged). The
  // shadow proxy goes only well past the fog (its shadows fall short of it).
  const culls = [];
  {
    const box = new T.Box3(),
      gb = new T.Box3();
    for (const o of group.children) {
      box.makeEmpty();
      const meshes = o.isLOD ? o.levels.map((l) => l.object) : [o];
      for (const m of meshes) {
        if (!m.geometry) continue;
        m.updateMatrixWorld(true);
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        box.union(gb.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld));
      }
      if (box.isEmpty()) continue;
      const n = o.name;
      const soft = /-(leaf|lamp)$|water|reflection/.test(n);
      const pad = o instanceof Caster ? 60 : soft ? -6 : 4;
      // DC41 CULL: distance gate (camera to nearest box point); none for the
      // shadow proxy or the skaters
      const gate = o instanceof Caster || o === skaters.mesh ? Infinity : soft ? 175 : 200;
      culls.push({ o, c: box.getCenter(new T.Vector3()), e: box.getSize(new T.Vector3()).multiplyScalar(0.5), pad, gate: gate * gate, own: o === skaters.mesh });
    }
  }
  const camP = new T.Vector3(),
    camF = new T.Vector3();
  const fogCull = (camera) => {
    const fog = scene.fog;
    if (!camera?.isPerspectiveCamera || !fog?.isFog) {
      for (const k of culls) if (!k.own) k.o.visible = true;
      return;
    }
    camera.updateMatrixWorld();
    camP.setFromMatrixPosition(camera.matrixWorld);
    camera.getWorldDirection(camF);
    const ax = Math.abs(camF.x),
      ay = Math.abs(camF.y),
      az = Math.abs(camF.z);
    for (const k of culls) {
      // DC41 CULL: nearest point of the world box beyond the gate is hidden
      const qx = Math.max(Math.abs(camP.x - k.c.x) - k.e.x, 0),
        qy = Math.max(Math.abs(camP.y - k.c.y) - k.e.y, 0),
        qz = Math.max(Math.abs(camP.z - k.c.z) - k.e.z, 0);
      if (qx * qx + qy * qy + qz * qz > k.gate) {
        k.o.visible = false;
        continue;
      }
      // nearest view depth of the box: centre depth less the half extents
      const d = (k.c.x - camP.x) * camF.x + (k.c.y - camP.y) * camF.y + (k.c.z - camP.z) * camF.z - (ax * k.e.x + ay * k.e.y + az * k.e.z);
      const gone = d > fog.far + k.pad;
      if (k.own) {
        if (gone) k.o.visible = false;
      } else k.o.visible = !gone;
    }
  };

  let t = 0;
  const update = (dt, camera) => {
    t += dt;
    skaters.update(dt, camera);
    fogCull(camera);
    streakMap.offset.y = (streakMap.offset.y + dt * 0.022) % 1;
    streakMat.opacity = 0.5 + 0.08 * Math.sin(t * 1.7) + 0.05 * Math.sin(t * 4.3);
  };

  return {
    group,
    footprints,
    update,
    height: gardenHeight,
    stats,
    dispose() {
      scene.remove(group);
      group.traverse((o) => {
        if (o.isMesh) {
          o.geometry.dispose();
          o.material.dispose();
        }
      });
      stoneMap.dispose();
      streakMap.dispose();
    },
  };
}

export default buildGardens;
