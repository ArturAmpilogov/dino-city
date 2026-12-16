import * as T from "three";
import { prepare } from "./footprint.js";

// LONDON29 PALACE: the east front of Buckingham Palace, its forecourt with the
// December spruce, the railings and gilded gates, and the Victoria Memorial.
// References and what was taken from each: review/london-PALACE.md.
//
// Contract: east front plane x = -300, centred on z = -65, facing +x, 115 m
// wide; railings and gates x = -275; memorial centre x = -251. Everything is
// built in a local frame where x is distance out of the facade (d) and z is
// distance along it (u), then the group is placed at (-300, 0, -65).
//
// Original geometry only, merged per material (seven draws). Each material is
// a THREE.LOD with a near and a far level (phones start one level coarser),
// so the full carving only costs indices when the camera is near.

export const PALACE = {
  x: -300, // facade plane
  z: -65, // centre line of the east front
  width: 115,
  gatesX: -275,
  memorialX: -251,
  height: 22.3, // top of the balustrade
  pediment: 26.1, // top of the centre attic
};

const PX = PALACE.x,
  PZ = PALACE.z,
  HALF = PALACE.width / 2;
const RAIL_D = PALACE.gatesX - PX; // 25
const MEM_D = PALACE.memorialX - PX; // 49
// The forecourt spruce stands close to the rusticated ground floor in a
// square timber planter (video 1, 0:26 and 0:30), clear of the centre arches.
const TREE = { d: 4.2, u: 14.9 };

// Portland stone at dusk reads a warm grey-cream; vertex colours carry the
// tone, the generated map only the ashlar joints and a faint mottling.
const STONE = [0.74, 0.7, 0.63],
  STONE_L = [0.88, 0.85, 0.78],
  STONE_D = [0.62, 0.585, 0.53],
  GROOVE = [0.34, 0.315, 0.28],
  REVEAL = [0.22, 0.205, 0.19],
  PLANTER = [0.2, 0.13, 0.08],
  VOID = [0.05, 0.05, 0.055],
  ROOF = [0.3, 0.31, 0.33],
  MARBLE = [0.9, 0.89, 0.86],
  GRAVEL = [0.5, 0.32, 0.28],
  KERB = [0.74, 0.72, 0.67],
  SASH = [0.92, 0.91, 0.88],
  TRUNK = [0.3, 0.22, 0.16],
  POLE = [0.93, 0.93, 0.92];
const GOLD = [1.0, 0.72, 0.3],
  IRON = [0.03, 0.03, 0.035],
  BRONZE = [0.2, 0.16, 0.11],
  // The memorial bronzes are dark brown with a green bloom in the folds;
  // cast as matt stone-shader parts so the floodlight reaches them.
  BRONZE_M = [0.3, 0.25, 0.17],
  WATER = [0.04, 0.06, 0.075];
const GLASS = [1, 1, 1],
  LEAF = [0.09, 0.2, 0.1];

const M4 = new T.Matrix4(),
  Q = new T.Quaternion(),
  E = new T.Euler(),
  S = new T.Vector3(),
  P = new T.Vector3(),
  V = new T.Vector3(),
  N3 = new T.Matrix3();

// The east front and the memorial are floodlit after dark from the forecourt
// and the memorial steps: strongest low on faces turned to the lights, fading
// with height, with soffits caught from below. Returned per vertex and added
// as warm emission in the stone shader, so it costs no scene light.
function floodGlow(x, y, z, nx, ny, nz) {
  if (x > RAIL_D + 3) {
    const rx = x - MEM_D,
      rz = z,
      len = Math.hypot(rx, rz),
      r = len === 0 ? 1 : len,
      out = (nx * rx + nz * rz) / r;
    const face = out > 0.2 ? out : ny < -0.4 ? 0.5 : ny > 0.5 ? 0.15 : 0.05;
    return face * (0.45 + 0.35 * Math.exp(-y / 10));
  }
  if (x < -0.6) return ny > 0.5 ? 0.04 : 0; // roof and the block behind
  if (y < 0.2 && ny > 0.5) return 0.05; // forecourt gravel
  const face = nx > 0.3 ? nx : ny < -0.4 ? 0.85 : ny > 0.5 ? 0.22 : Math.abs(nz) > 0.5 ? 0.32 : 0.1;
  return face * (0.22 + 0.55 * Math.exp(-y / 13));
}

// One growing indexed mesh per material. UVs are planar in metres / 4 by the
// dominant normal, so the stone map's coursing lines up across merged parts.
class Part {
  constructor(flatUv = false) {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.uv = [];
    this.idx = [];
    this.flatUv = flatUv;
    // Baked floodlight strength per vertex (stone only, see floodGlow).
    this.glow = flatUv ? null : [];
  }
  get n() {
    return this.pos.length / 3;
  }
  vert(x, y, z, nx, ny, nz, c, flat = this.flatUv) {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    if (this.glow) {
      // Relief contrast: soffits and returns read darker than the lit face.
      const k = ny < -0.5 ? 0.66 : Math.abs(nz) > 0.6 ? 0.84 : ny > 0.6 ? 1.04 : 1;
      this.col.push(c[0] * k, c[1] * k, c[2] * k);
      this.glow.push(floodGlow(x, y, z, nx, ny, nz));
    } else this.col.push(c[0], c[1], c[2]);
    if (flat) this.uv.push(0.31, 0.37);
    else {
      const ax = Math.abs(nx),
        ay = Math.abs(ny),
        az = Math.abs(nz);
      if (ay >= ax && ay >= az) this.uv.push(x / 4, z / 4);
      else if (ax >= az) this.uv.push(z / 4, y / 4);
      else this.uv.push(x / 4, y / 4);
    }
  }
  // Quad a b c d, counter-clockwise seen from the normal side.
  quad(a, b, c, d, nrm, col, flat) {
    const o = this.n;
    for (const p of [a, b, c, d]) this.vert(p[0], p[1], p[2], nrm[0], nrm[1], nrm[2], col, flat);
    this.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  tri(a, b, c, nrm, col) {
    const o = this.n;
    for (const p of [a, b, c]) this.vert(p[0], p[1], p[2], nrm[0], nrm[1], nrm[2], col);
    this.idx.push(o, o + 1, o + 2);
  }
  // Axis-aligned box; the bottom face is skipped unless asked for.
  box(x0, x1, y0, y1, z0, z1, c, bottom = false, flat) {
    if (x1 < x0) [x0, x1] = [x1, x0];
    if (z1 < z0) [z0, z1] = [z1, z0];
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], c, flat);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], c, flat);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], c, flat);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], c, flat);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], c, flat);
    if (bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], c, flat);
  }
  // Any three geometry, transformed.
  add(g, m, c) {
    const p = g.attributes.position,
      nr = g.attributes.normal,
      o = this.n;
    N3.getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) {
      P.fromBufferAttribute(p, i).applyMatrix4(m);
      V.fromBufferAttribute(nr, i).applyMatrix3(N3).normalize();
      this.vert(P.x, P.y, P.z, V.x, V.y, V.z, c, this.sculpt || undefined);
    }
    if (g.index) for (const i of g.index.array) this.idx.push(o + i);
    else for (let i = 0; i < p.count; i++) this.idx.push(o + i);
  }
  put(g, x, y, z, sx, sy, sz, rx, ry, rz, c) {
    E.set(rx, ry, rz);
    Q.setFromEuler(E);
    M4.compose(P.set(x, y, z), Q, S.set(sx, sy, sz));
    this.add(g, M4.clone(), c);
  }
  // Triangular prism in the z-y plane, from x0 to x1 (a pediment).
  prism(x0, x1, z0, z1, yb, ya, c) {
    const zm = (z0 + z1) / 2,
      half = (z1 - z0) / 2,
      h = ya - yb,
      l = Math.hypot(half, h);
    this.tri([x1, yb, z1], [x1, yb, z0], [x1, ya, zm], [1, 0, 0], c);
    this.quad([x0, yb, z1], [x1, yb, z1], [x1, ya, zm], [x0, ya, zm], [0, half / l, h / l], c);
    this.quad([x1, yb, z0], [x0, yb, z0], [x0, ya, zm], [x1, ya, zm], [0, half / l, -h / l], c);
  }
  // A disc sector in the plane x = xf facing +x (arched window heads, voids).
  fan(xf, zc, yc, r, a0, a1, seg, c) {
    const o = this.n;
    this.vert(xf, yc, zc, 1, 0, 0, c);
    for (let i = 0; i <= seg; i++) {
      const a = a0 + ((a1 - a0) * i) / seg;
      this.vert(xf, yc + Math.sin(a) * r, zc + Math.cos(a) * r, 1, 0, 0, c);
    }
    for (let i = 0; i < seg; i++) this.idx.push(o, o + i + 2, o + i + 1);
  }
  // An arched band (voussoirs) from radius r0 to r1, front at x1.
  arcBand(x0, x1, zc, yc, r0, r1, a0, a1, seg, c) {
    for (let i = 0; i < seg; i++) {
      const a = a0 + ((a1 - a0) * i) / seg,
        b = a0 + ((a1 - a0) * (i + 1)) / seg;
      const ca = Math.cos(a),
        sa = Math.sin(a),
        cb = Math.cos(b),
        sb = Math.sin(b);
      this.quad(
        [x1, yc + sa * r0, zc + ca * r0],
        [x1, yc + sb * r0, zc + cb * r0],
        [x1, yc + sb * r1, zc + cb * r1],
        [x1, yc + sa * r1, zc + ca * r1],
        [1, 0, 0],
        c,
      );
      const m = (a + b) / 2;
      this.quad(
        [x1, yc + sa * r1, zc + ca * r1],
        [x1, yc + sb * r1, zc + cb * r1],
        [x0, yc + sb * r1, zc + cb * r1],
        [x0, yc + sa * r1, zc + ca * r1],
        [0, Math.sin(m), Math.cos(m)],
        c,
      );
    }
  }
  // Segmental pediment: a shallow arc slab over a chord, z0..z1 at yb.
  arcSlab(x0, x1, z0, z1, yb, rise, seg, c) {
    const half = (z1 - z0) / 2,
      zm = (z0 + z1) / 2,
      R = (half * half + rise * rise) / (2 * rise),
      yc = yb + rise - R,
      A = Math.asin(half / R);
    const pts = [];
    for (let i = 0; i <= seg; i++) {
      const a = -A + (2 * A * i) / seg;
      pts.push([zm + Math.sin(a) * R, yc + Math.cos(a) * R, a]);
    }
    const o = this.n;
    this.vert(x1, yb, zm, 1, 0, 0, c);
    for (const [z, y] of pts) this.vert(x1, y, z, 1, 0, 0, c);
    for (let i = 0; i < seg; i++) this.idx.push(o, o + i + 1, o + i + 2);
    for (let i = 0; i < seg; i++) {
      const [za, ya, aa] = pts[i],
        [zb, yb2, ab] = pts[i + 1],
        m = (aa + ab) / 2;
      this.quad([x1, ya, za], [x0, ya, za], [x0, yb2, zb], [x1, yb2, zb], [0, Math.cos(m), Math.sin(m)], c);
    }
  }
  // A curved wall between radii r0 and r1, angles a0..a1 (from +x toward +z).
  ring(cx, cz, r0, r1, y0, y1, a0, a1, seg, c, caps = true) {
    for (let i = 0; i < seg; i++) {
      const a = a0 + ((a1 - a0) * i) / seg,
        b = a0 + ((a1 - a0) * (i + 1)) / seg;
      const ca = Math.cos(a),
        sa = Math.sin(a),
        cb = Math.cos(b),
        sb = Math.sin(b),
        cm = Math.cos((a + b) / 2),
        sm = Math.sin((a + b) / 2);
      this.quad(
        [cx + ca * r1, y1, cz + sa * r1],
        [cx + cb * r1, y1, cz + sb * r1],
        [cx + cb * r1, y0, cz + sb * r1],
        [cx + ca * r1, y0, cz + sa * r1],
        [cm, 0, sm],
        c,
      );
      if (r0 > 0)
        this.quad(
          [cx + cb * r0, y1, cz + sb * r0],
          [cx + ca * r0, y1, cz + sa * r0],
          [cx + ca * r0, y0, cz + sa * r0],
          [cx + cb * r0, y0, cz + sb * r0],
          [-cm, 0, -sm],
          c,
        );
      this.quad(
        [cx + cb * r0, y1, cz + sb * r0],
        [cx + cb * r1, y1, cz + sb * r1],
        [cx + ca * r1, y1, cz + sa * r1],
        [cx + ca * r0, y1, cz + sa * r0],
        [0, 1, 0],
        c,
      );
    }
    if (caps && r0 > 0) {
      for (const [ang, s] of [
        [a0, -1],
        [a1, 1],
      ]) {
        const c0 = Math.cos(ang),
          s0 = Math.sin(ang),
          nx = -s0 * s,
          nz = c0 * s;
        const pa = [cx + c0 * r0, cz + s0 * r0],
          pb = [cx + c0 * r1, cz + s0 * r1];
        const [p, q] = s > 0 ? [pa, pb] : [pb, pa];
        this.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], [nx, 0, nz], c);
      }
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

// ---------------------------------------------------------------------------
// Unit shapes shared by every build.

function lathe(profile, seg) {
  return new T.LatheGeometry(
    profile.map(([r, y]) => new T.Vector2(r, y)),
    seg,
  );
}
const BALUSTER = [
  [0.0, 0],
  [0.09, 0],
  [0.09, 0.06],
  [0.06, 0.12],
  [0.1, 0.3],
  [0.05, 0.5],
  [0.07, 0.58],
  [0.07, 0.62],
  [0.0, 0.62],
];
const URN = [
  [0, 0],
  [0.22, 0],
  [0.15, 0.12],
  [0.3, 0.35],
  [0.34, 0.55],
  [0.24, 0.72],
  [0.12, 0.8],
  [0.06, 0.95],
  [0, 1.0],
];
// A seated draped figure, unit height, facing +x after rotation.
const ROBE = [
  [0, 0],
  [0.48, 0],
  [0.46, 0.15],
  [0.38, 0.45],
  [0.26, 0.7],
  [0.2, 0.82],
  [0.0, 0.84],
];
// A standing figure's skirt, slimmer.
const GOWN = [
  [0, 0],
  [0.3, 0],
  [0.27, 0.12],
  [0.22, 0.45],
  [0.19, 0.75],
  [0.17, 0.9],
  [0, 0.92],
];

function shapes(level) {
  const fine = level === 0;
  const s = fine ? 10 : 6;
  return {
    baluster: fine ? lathe(BALUSTER, 4) : null,
    urn: lathe(URN, fine ? 10 : 6),
    robe: lathe(ROBE, fine ? 12 : 7),
    gown: lathe(GOWN, fine ? 10 : 6),
    sphere: new T.SphereGeometry(1, s, Math.max(4, s - 3)),
    cyl: new T.CylinderGeometry(1, 1, 1, fine ? 14 : 8, 1, true),
    cylClosed: new T.CylinderGeometry(1, 1, 1, fine ? 14 : 8, 1, false),
    bell: new T.CylinderGeometry(1.42, 1, 1, fine ? 14 : 8, 1, true),
    cone4: new T.ConeGeometry(1, 1, 3, 1, true),
    box: new T.BoxGeometry(1, 1, 1),
    oct: new T.CylinderGeometry(1, 1, 1, 8, 1, false),
    sq: new T.CylinderGeometry(1, 1, 1, 4, 1, false),
    torus: new T.TorusGeometry(1, 0.06, 4, fine ? 20 : 12),
  };
}

// Repeatable random numbers, so every peer and every rebuild agree.
function rng(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// The east front.

// Facade sections: end pavilions, link ranges, centre pavilion. f is how far
// the section stands proud of the main wall plane.
const SECTIONS = [
  { u0: -HALF, u1: -46, f: 1.0, type: "end" },
  { u0: -46, u1: -10.5, f: 0, type: "link" },
  { u0: -10.5, u1: 10.5, f: 1.6, type: "centre" },
  { u0: 10.5, u1: 46, f: 0, type: "link" },
  { u0: 46, u1: HALF, f: 1.0, type: "end" },
];
const GROUND_TOP = 7.0,
  BAND_TOP = 7.45,
  ORDER_TOP = 18.9,
  CORNICE_TOP = 21.0,
  BAL_TOP = 22.3,
  ATTIC_TOP = 26.1;
const DEPTH = 30;

function bays(s) {
  const w = s.u1 - s.u0;
  if (s.type === "link") {
    const n = 8,
      b = w / n;
    return {
      windows: [...Array(n)].map((_, k) => ({ u: s.u0 + b * (k + 0.5), k, arch: k === (s.u0 < 0 ? 4 : 3) })),
      pilasters: [...Array(n + 1)].map((_, k) => s.u0 + b * k),
      width: b,
    };
  }
  if (s.type === "end") {
    const inner = w - 3.2,
      b = inner / 3,
      start = s.u0 + 1.6;
    return {
      windows: [0, 1, 2].map((k) => ({ u: start + b * (k + 0.5), k })),
      pilasters: [s.u0 + 0.55, s.u0 + 1.55, s.u1 - 1.55, s.u1 - 0.55],
      width: b,
    };
  }
  return {
    windows: [-8.4, -4.2, 0, 4.2, 8.4].map((u, k) => ({ u, k, centre: Math.abs(u) < 5 })),
    pilasters: [-10.0, 10.0],
    columns: [-6.3, -2.1, 2.1, 6.3],
    width: 4.2,
  };
}

function buildFront(L, parts, sh, rand) {
  const { stone, metal, glass, lit, lamp } = parts;
  const fine = L === 0,
    coarse = L === 2;
  const pick = () => (rand() < 0.38 ? lit : glass);

  // Main block, roof and the forecourt surface.
  stone.box(-DEPTH, 0, 0, CORNICE_TOP, -HALF, HALF, STONE);
  stone.box(-DEPTH + 1.5, -1.2, CORNICE_TOP, CORNICE_TOP + 1.6, -HALF + 1.2, HALF - 1.2, ROOF);
  stone.box(0, RAIL_D - 0.3, 0, 0.04, -HALF - 6, HALF + 6, GRAVEL, false, true);
  stone.box(0, 2.2, 0.04, 0.12, -HALF, HALF, KERB); // pale apron at the wall foot

  for (const s of SECTIONS) {
    const f = s.f,
      B = bays(s);
    if (f > 0) stone.box(0, f, 0, CORNICE_TOP, s.u0, s.u1, STONE);

    // Rusticated ground floor: proud courses with dark channels between.
    stone.box(f, f + 0.16, 0, 0.4, s.u0, s.u1, STONE_D);
    stone.box(f, f + 0.02, 0.4, GROUND_TOP, s.u0, s.u1, GROOVE);
    const course = coarse ? 1.1 : 0.55;
    for (let y = 0.4; y < GROUND_TOP - 0.05; y += course)
      stone.box(f, f + 0.07, y + 0.045, Math.min(GROUND_TOP, y + course), s.u0, s.u1, STONE);
    stone.box(f, f + 0.2, GROUND_TOP, BAND_TOP, s.u0 - 0.1, s.u1 + 0.1, STONE_L); // string course

    // Giant order: pilasters (and columns on the centre pavilion).
    for (const u of B.pilasters) {
      stone.box(f, f + 0.3, BAND_TOP, ORDER_TOP - 0.6, u - 0.45, u + 0.45, STONE_L);
      stone.box(f, f + 0.4, BAND_TOP, BAND_TOP + 0.4, u - 0.58, u + 0.58, STONE_L);
      capital(stone, f + 0.3, u, 0.58, fine);
    }
    if (B.columns)
      for (const u of B.columns) {
        const cx = f + 0.35;
        stone.put(sh.cylClosed, cx, BAND_TOP + 0.2, u, 0.7, 0.4, 0.7, 0, 0, 0, STONE_L);
        stone.put(sh.cyl, cx, (BAND_TOP + 0.4 + ORDER_TOP - 0.9) / 2, u, 0.55, ORDER_TOP - 0.9 - BAND_TOP - 0.4, 0.55, 0, 0, 0, STONE_L);
        if (fine)
          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * Math.PI * 2;
            stone.box(cx + Math.cos(a) * 0.53 - 0.03, cx + Math.cos(a) * 0.53 + 0.03, BAND_TOP + 0.6, ORDER_TOP - 1.0, u + Math.sin(a) * 0.53 - 0.03, u + Math.sin(a) * 0.53 + 0.03, STONE);
          }
        stone.put(sh.bell, cx, ORDER_TOP - 0.6, u, 0.55, 0.6, 0.55, 0, 0, 0, STONE_L);
        stone.box(cx - 0.85, cx + 0.85, ORDER_TOP - 0.3, ORDER_TOP, u - 0.85, u + 0.85, STONE_L);
        if (fine) volutes(stone, cx + 0.55, u, 0.75);
      }

    // Entablature: architrave, frieze with mezzanine lights, dentils, cornice.
    const fe = s.type === "centre" ? f + 0.95 : f;
    stone.box(0, fe + 0.2, ORDER_TOP, ORDER_TOP + 0.6, s.u0, s.u1, STONE_L);
    stone.box(0, fe + 0.12, ORDER_TOP + 0.6, 20.4, s.u0, s.u1, STONE);
    stone.box(0, fe + 0.45, 20.4, 20.55, s.u0 - 0.2, s.u1 + 0.2, STONE_L);
    stone.box(0, fe + 0.8, 20.55, CORNICE_TOP, s.u0 - 0.35, s.u1 + 0.35, STONE_L);
    if (fine)
      for (let u = s.u0 + 0.16; u < s.u1 - 0.1; u += 0.34) stone.box(fe + 0.45, fe + 0.6, 20.42, 20.55, u - 0.07, u + 0.07, STONE_L);
    if (s.type !== "centre" && !coarse)
      for (const w of B.windows) pick().box(fe + 0.1, fe + 0.14, ORDER_TOP + 0.75, 20.25, w.u - 0.45, w.u + 0.45, GLASS);

    // Windows, floor by floor.
    for (const w of B.windows) {
      const u = w.u;
      // Ground floor.
      if (w.arch) archway(stone, f, u, 1.8, 3.9, fine);
      else if (w.centre) archway(stone, f, u, u === 0 ? 1.6 : 1.3, u === 0 ? 4.1 : 3.8, fine);
      else groundWindow(stone, pick(), f, u, fine, coarse);
      // First floor (piano nobile), balcony doors in the centre.
      const tall = w.centre;
      firstWindow(stone, pick(), f, u, tall, w.k % 2 === 0, fine, coarse, s.type === "centre" ? 1.5 : 1.7);
      secondWindow(stone, pick(), f, u, fine, s.type === "centre" ? 1.35 : 1.5);
    }

    // Roofline: pediments on the pavilions, balustrade on the links.
    if (s.type === "end") {
      pediment(stone, sh, 0, fe + 0.85, s.u0 - 0.3, s.u1 + 0.3, CORNICE_TOP, 24.0, fine, false);
    } else if (s.type === "centre") {
      // Attic block set back behind the pediment, rising clear above it.
      stone.box(-5.5, -1.6, CORNICE_TOP, ATTIC_TOP - 0.5, -7.2, 7.2, STONE);
      stone.box(-5.8, -1.3, ATTIC_TOP - 0.5, ATTIC_TOP, -7.5, 7.5, STONE_L);
      for (const u of [-5, -1.7, 1.7, 5]) stone.box(-1.62, -1.5, 22.6, 24.9, u - 0.5, u + 0.5, STONE_D);
      pediment(stone, sh, 0, fe + 0.85, -10.8, 10.8, CORNICE_TOP, 24.9, fine, true);
    } else {
      balustrade(stone, sh, 0.05, s.u0, s.u1, CORNICE_TOP, B.pilasters, L);
    }
  }

  // Balcony over the centre arches.
  const bf = 1.6;
  stone.box(bf, bf + 1.95, 7.2, 7.6, -6.8, 6.8, STONE_L, true);
  for (const u of [-6.3, -2.1, 2.1, 6.3]) {
    stone.box(bf, bf + 1.6, 6.4, 7.2, u - 0.2, u + 0.2, STONE_L, true);
    stone.box(bf, bf + 0.5, 5.8, 6.4, u - 0.16, u + 0.16, STONE_L, true);
  }
  balcony(stone, sh, bf + 1.95, -6.8, 6.8, L);

  // Iron lanterns on brackets between the centre arches (video, 0:10).
  for (const u of [-6.3, -2.1, 2.1, 6.3]) {
    metal.box(bf + 0.07, bf + 0.6, 4.75, 4.82, u - 0.04, u + 0.04, IRON);
    lantern(metal, lamp, bf + 0.6, 4.3, u, 0.55);
  }

  // Flagpole on the centre attic and its Union flag.
  stone.put(sh.cylClosed, -3.5, ATTIC_TOP + 5.6, 0, 0.11, 11.2, 0.11, 0, 0, 0, POLE);
  stone.put(sh.sphere, -3.5, ATTIC_TOP + 11.3, 0, 0.18, 0.18, 0.18, 0, 0, 0, POLE);
}

function capital(stone, x, u, hw, fine) {
  stone.box(x - 0.3, x + 0.05, ORDER_TOP - 0.6, ORDER_TOP - 0.3, u - hw + 0.1, u + hw - 0.1, STONE_L);
  stone.box(x - 0.3, x + 0.15, ORDER_TOP - 0.3, ORDER_TOP, u - hw, u + hw, STONE_L);
  if (fine) {
    // Acanthus rows: two tiers of small leaves.
    for (const [y, dz] of [
      [ORDER_TOP - 0.55, 0.22],
      [ORDER_TOP - 0.42, 0.36],
    ])
      for (const s of [-1, 0, 1]) stone.box(x + 0.02, x + 0.1, y, y + 0.14, u + s * dz - 0.06, u + s * dz + 0.06, STONE);
    for (const s of [-1, 1]) stone.box(x, x + 0.14, ORDER_TOP - 0.3, ORDER_TOP - 0.12, u + s * (hw - 0.1) - 0.08, u + s * (hw - 0.1) + 0.08, STONE);
  }
}
function volutes(stone, x, u, hw) {
  for (const s of [-1, 1]) stone.box(x, x + 0.22, ORDER_TOP - 0.55, ORDER_TOP - 0.3, u + s * hw - 0.1, u + s * hw + 0.1, STONE);
}

function glazing(g, stone, x, u, y0, y1, w, fine, rows = 3) {
  // Glass set back inside a dark reveal, so each opening reads as a hole.
  const r = 0.11;
  g.box(x - 0.1, x - 0.05, y0, y1 - r, u - w / 2 + r, u + w / 2 - r, GLASS);
  stone.box(x - 0.1, x, y0, y1, u - w / 2, u - w / 2 + r, REVEAL);
  stone.box(x - 0.1, x, y0, y1, u + w / 2 - r, u + w / 2, REVEAL);
  stone.box(x - 0.1, x, y1 - r, y1, u - w / 2 + r, u + w / 2 - r, REVEAL);
  if (!fine) return;
  stone.box(x - 0.05, x - 0.02, y0, y1 - r, u - 0.03, u + 0.03, SASH);
  for (let r = 1; r < rows; r++) {
    const y = y0 + ((y1 - y0) * r) / rows;
    stone.box(x - 0.05, x - 0.02, y - 0.025, y + 0.025, u - w / 2 + r, u + w / 2 - r, SASH);
  }
}
function surround(stone, x0, x1, u, y0, y1, w, t, c = STONE_L) {
  stone.box(x0, x1, y0 - t, y1 + t, u - w / 2 - t, u - w / 2, c);
  stone.box(x0, x1, y0 - t, y1 + t, u + w / 2, u + w / 2 + t, c);
  stone.box(x0, x1, y1, y1 + t, u - w / 2, u + w / 2, c);
}

function groundWindow(stone, g, f, u, fine, coarse) {
  const w = 1.5,
    y0 = 1.5,
    y1 = 4.6,
    x = f + 0.12;
  glazing(g, stone, x, u, y0, y1, w, fine);
  if (!coarse) g.fan(x - 0.06, u, y1, w / 2, 0, Math.PI, fine ? 10 : 6, GLASS);
  stone.box(f, f + 0.22, y0 - 0.3, y0, u - w / 2 - 0.2, u + w / 2 + 0.2, STONE_L); // sill
  stone.arcBand(f, f + 0.2, u, y1, w / 2, w / 2 + 0.38, 0, Math.PI, coarse ? 4 : 9, STONE_L);
  stone.box(f, f + 0.2, y0, y1, u - w / 2 - 0.22, u - w / 2, STONE_L);
  stone.box(f, f + 0.2, y0, y1, u + w / 2, u + w / 2 + 0.22, STONE_L);
  stone.box(f, f + 0.3, y1 + w / 2 - 0.05, y1 + w / 2 + 0.5, u - 0.2, u + 0.2, STONE); // keystone
}

function archway(stone, f, u, r, spring, fine) {
  stone.box(f + 0.02, f + 0.09, 0.4, spring, u - r, u + r, VOID);
  stone.fan(f + 0.09, u, spring, r, 0, Math.PI, fine ? 14 : 7, VOID);
  stone.arcBand(f, f + 0.24, u, spring, r, r + 0.55, 0, Math.PI, fine ? 11 : 6, STONE_L);
  stone.box(f, f + 0.24, 0.4, spring, u - r - 0.3, u - r, STONE_L);
  stone.box(f, f + 0.24, 0.4, spring, u + r, u + r + 0.3, STONE_L);
  stone.box(f, f + 0.34, spring + r + 0.1, spring + r + 0.75, u - 0.28, u + 0.28, STONE);
  if (fine) stone.box(f, f + 0.3, spring - 0.25, spring, u - r - 0.42, u + r + 0.42, STONE_L); // impost
}

function firstWindow(stone, g, f, u, tall, tri, fine, coarse, w) {
  const y0 = tall ? 7.6 : 8.55,
    y1 = 12.45,
    x = f + 0.1;
  glazing(g, stone, x, u, y0, y1, w, fine, tall ? 4 : 3);
  surround(stone, f, f + 0.22, u, y0, y1, w, 0.2);
  if (!tall) {
    stone.box(f, f + 0.26, 7.75, y0 - 0.2, u - w / 2 - 0.3, u + w / 2 + 0.3, STONE_L); // apron
    if (fine)
      for (let k = -2; k <= 2; k++) stone.box(f + 0.26, f + 0.3, 7.95, y0 - 0.35, u + k * 0.36 - 0.05, u + k * 0.36 + 0.05, STONE);
  }
  if (coarse) return;
  for (const s of [-1, 1]) stone.box(f, f + 0.36, y1 + 0.1, 12.95, u + s * (w / 2 + 0.12) - 0.13, u + s * (w / 2 + 0.12) + 0.13, STONE); // consoles
  stone.box(f, f + 0.45, 12.95, 13.15, u - w / 2 - 0.45, u + w / 2 + 0.45, STONE_L);
  if (tri) stone.prism(f, f + 0.4, u - w / 2 - 0.4, u + w / 2 + 0.4, 13.15, 13.95, STONE_L);
  else stone.arcSlab(f, f + 0.4, u - w / 2 - 0.4, u + w / 2 + 0.4, 13.15, 0.55, fine ? 8 : 4, STONE_L);
}

function secondWindow(stone, g, f, u, fine, w) {
  const y0 = 14.3,
    y1 = 17.0;
  glazing(g, stone, f + 0.1, u, y0, y1, w, fine, 2);
  surround(stone, f, f + 0.18, u, y0, y1, w, 0.16);
  stone.box(f, f + 0.24, y0 - 0.32, y0 - 0.12, u - w / 2 - 0.25, u + w / 2 + 0.25, STONE_L);
  stone.box(f, f + 0.32, y1 + 0.16, y1 + 0.36, u - w / 2 - 0.32, u + w / 2 + 0.32, STONE_L);
}

function pediment(stone, sh, x0, x1, z0, z1, yb, ya, fine, arms) {
  const zm = (z0 + z1) / 2,
    half = (z1 - z0) / 2,
    h = ya - yb;
  stone.prism(x0, x1 - 0.35, z0 + 0.3, z1 - 0.3, yb, ya - 0.25, STONE_D);
  // Raking cornices.
  const ang = Math.atan2(h, half),
    len = Math.hypot(half, h);
  for (const s of [-1, 1])
    stone.put(sh.box, x1 - 0.25, yb + h / 2 + 0.05, zm + (s * half) / 2, 0.75, 0.42, len + 0.3, s * ang, 0, 0, STONE_L);
  const xc = x1 - 0.2;
  if (!arms) {
    // Cartouche with garlands.
    stone.put(sh.sphere, xc, yb + h * 0.38, zm, 0.25, 0.85, 0.65, 0, 0, 0, STONE_L);
    if (fine)
      for (const s of [-1, 1]) {
        stone.put(sh.box, xc, yb + h * 0.3, zm + s * 1.2, 0.18, 0.22, 1.3, s * 0.35, 0, 0, STONE_L);
        stone.put(sh.sphere, xc, yb + h * 0.22, zm + s * 2.0, 0.15, 0.25, 0.25, 0, 0, 0, STONE_L);
      }
    return;
  }
  // The royal arms: crowned shield, lion and unicorn supporters, and the
  // reclining figures that fill the angles of the pediment.
  const y = yb + 0.25;
  stone.box(xc - 0.15, xc + 0.15, y + 0.6, y + 2.2, zm - 0.75, zm + 0.75, STONE_L);
  stone.put(sh.sphere, xc, y + 0.6, zm, 0.16, 0.55, 0.75, 0, 0, 0, STONE_L);
  stone.put(sh.cylClosed, xc, y + 2.45, zm, 0.45, 0.35, 0.45, 0, 0, 0, STONE_L);
  stone.put(sh.sphere, xc, y + 2.75, zm, 0.3, 0.3, 0.3, 0, 0, 0, STONE_L);
  for (const s of [-1, 1]) {
    // Rampant supporter: body, hind legs, head and (unicorn) horn.
    const z = zm + s * 1.7;
    stone.put(sh.box, xc, y + 1.2, z, 0.35, 1.5, 0.7, s * 0.35, 0, 0, STONE_L);
    stone.put(sh.box, xc, y + 0.35, z + s * 0.25, 0.3, 0.7, 0.3, 0, 0, 0, STONE_L);
    stone.put(sh.sphere, xc, y + 2.1, z - s * 0.2, 0.25, 0.32, 0.32, 0, 0, 0, STONE_L);
    if (fine && s > 0) stone.put(sh.box, xc, y + 2.5, z - 0.35, 0.05, 0.45, 0.05, -0.5, 0, 0, STONE_L);
    if (fine) stone.put(sh.box, xc, y + 1.7, z - s * 0.55, 0.2, 0.18, 0.55, -s * 0.6, 0, 0, STONE_L);
    // Reclining figures toward the corners.
    // Reclining draped figure: legs toward the corner, torso propped up.
    const zf = zm + s * 5.4;
    stone.put(sh.sphere, xc, y + 0.32, zf + s * 0.5, 0.22, 0.32, 1.35, 0, 0, 0, STONE_L);
    stone.put(sh.sphere, xc, y + 0.7, zf - s * 0.75, 0.24, 0.55, 0.42, s * 0.35, 0, 0, STONE_L);
    stone.put(sh.sphere, xc, y + 1.3, zf - s * 0.95, 0.17, 0.21, 0.17, 0, 0, 0, STONE_L);
    if (fine) stone.put(sh.sphere, xc, y + 0.25, zm + s * 7.9, 0.2, 0.22, 0.9, 0, 0, 0, STONE_L);
  }
}

// Balustrade along z at the front edge x, with pedestals over the pilasters.
function balustrade(stone, sh, x, u0, u1, yb, pedestals, L) {
  const fine = L === 0;
  stone.box(x - 0.35, x + 0.45, yb, yb + 0.25, u0, u1, STONE_L);
  stone.box(x - 0.4, x + 0.5, yb + 1.0, yb + 1.25, u0, u1, STONE_L);
  for (const p of pedestals) {
    stone.box(x - 0.45, x + 0.55, yb, yb + 1.3, p - 0.45, p + 0.45, STONE_L);
    if (L < 2) stone.put(sh.urn, x + 0.05, yb + 1.3, p, 0.9, 1.0, 0.9, 0, 0, 0, STONE_L);
  }
  if (L === 2) {
    stone.box(x - 0.2, x + 0.3, yb + 0.25, yb + 1.0, u0, u1, STONE_D);
    return;
  }
  for (let u = u0 + 0.2; u < u1 - 0.1; u += 0.32) {
    if (pedestals.some((p) => Math.abs(p - u) < 0.6)) continue;
    if (fine) stone.put(sh.baluster, x + 0.05, yb + 0.25, u, 1.2, 1.21, 1.2, 0, 0, 0, STONE_L);
    else stone.box(x - 0.05, x + 0.15, yb + 0.25, yb + 1.0, u - 0.07, u + 0.07, STONE_L);
  }
}
function balcony(stone, sh, x, u0, u1, L) {
  const yb = 7.6,
    fine = L === 0;
  // Front run and the two returns back to the wall.
  stone.box(x - 0.35, x, yb, yb + 0.15, u0, u1, STONE_L);
  stone.box(x - 0.4, x + 0.05, yb + 0.95, yb + 1.15, u0, u1, STONE_L);
  for (const u of [u0, 0, u1]) stone.box(x - 0.45, x + 0.08, yb, yb + 1.2, u - 0.3, u + 0.3, STONE_L);
  for (const s of [u0, u1]) {
    stone.box(1.6, x, yb + 0.95, yb + 1.15, s - 0.2, s + 0.2, STONE_L);
    if (L < 2) for (let d = 1.9; d < x - 0.3; d += 0.3) stone.box(d - 0.06, d + 0.06, yb, yb + 0.95, s - 0.06, s + 0.06, STONE_L);
  }
  if (L === 2) {
    stone.box(x - 0.3, x - 0.1, yb, yb + 0.95, u0, u1, STONE_D);
    return;
  }
  for (let u = u0 + 0.35; u < u1 - 0.2; u += 0.3) {
    if (Math.abs(u) < 0.4) continue;
    if (fine) stone.put(sh.baluster, x - 0.18, yb + 0.15, u, 1.1, 1.3, 1.1, 0, 0, 0, STONE_L);
    else stone.box(x - 0.26, x - 0.1, yb + 0.15, yb + 0.95, u - 0.07, u + 0.07, STONE_L);
  }
}

function lantern(metal, lamp, x, y, z, s) {
  metal.box(x - 0.25 * s, x + 0.25 * s, y + 0.75 * s, y + 0.85 * s, z - 0.25 * s, z + 0.25 * s, IRON);
  metal.put(new T.ConeGeometry(0.3 * s, 0.35 * s, 4), x, y + 1.02 * s, z, 1, 1, 1, 0, Math.PI / 4, 0, IRON);
  metal.box(x - 0.15 * s, x + 0.15 * s, y - 0.12 * s, y, z - 0.15 * s, z + 0.15 * s, IRON);
  lamp.box(x - 0.19 * s, x + 0.19 * s, y, y + 0.75 * s, z - 0.19 * s, z + 0.19 * s, [1, 1, 1], true);
  for (const dx of [-1, 1])
    for (const dz of [-1, 1]) metal.box(x + dx * 0.2 * s - 0.02, x + dx * 0.2 * s + 0.02, y, y + 0.75 * s, z + dz * 0.2 * s - 0.02, z + dz * 0.2 * s + 0.02, IRON);
}

// ---------------------------------------------------------------------------
// Railings, piers and gates at x = -275.

const PIERS = [
  { u: -7.7, big: true },
  { u: 7.7, big: true },
  { u: -13.6, lampPost: true },
  { u: 13.6, lampPost: true },
  { u: -40.5, lampPost: true },
  { u: 40.5, lampPost: true },
  { u: -56.5 },
  { u: 56.5 },
  { u: -62.5 },
  { u: 62.5 },
];
const GATES = [
  { u0: -6.8, u1: 6.8, h: 4.6, centre: true },
  { u0: -61.8, u1: -57.2, h: 3.6 },
  { u0: 57.2, u1: 61.8, h: 3.6 },
];
const RAIL_END = 63.2;

function buildRailings(L, parts, sh) {
  const { stone, metal, lamp } = parts;
  const fine = L === 0;
  const pitch = [0.16, 0.3, 0.6][L];
  const x = RAIL_D;
  const runs = [];
  const cuts = [...PIERS.map((p) => [p.u - (p.big ? 0.95 : 0.6), p.u + (p.big ? 0.95 : 0.6)]), ...GATES.map((g) => [g.u0, g.u1])].sort(
    (a, b) => a[0] - b[0],
  );
  let at = -RAIL_END;
  for (const [a, b] of cuts) {
    if (a > at + 0.05) runs.push([at, a]);
    at = Math.max(at, b);
  }
  if (at < RAIL_END) runs.push([at, RAIL_END]);

  const fence = (x0, x1, z0, z1) => {
    // A straight run from (x0, z0) to (x1, z1): kerb, rails, bars, tips.
    const len = Math.hypot(x1 - x0, z1 - z0),
      along = x0 === x1;
    if (along) {
      stone.box(x - 0.3, x + 0.3, 0, 0.45, z0, z1, KERB);
      metal.box(x - 0.03, x + 0.03, 0.62, 0.68, z0, z1, IRON);
      metal.box(x - 0.035, x + 0.035, 2.55, 2.62, z0, z1, IRON);
    } else {
      stone.box(x0, x1, 0, 0.45, z0 - 0.3, z0 + 0.3, KERB);
      metal.box(x0, x1, 0.62, 0.68, z0 - 0.03, z0 + 0.03, IRON);
      metal.box(x0, x1, 2.55, 2.62, z0 - 0.035, z0 + 0.035, IRON);
    }
    const n = Math.max(1, Math.round(len / pitch));
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        bx = x0 + (x1 - x0) * t,
        bz = z0 + (z1 - z0) * t;
      metal.box(bx - 0.02, bx + 0.02, 0.45, 2.85, bz - 0.02, bz + 0.02, IRON);
      if (L < 2) {
        if (fine) metal.put(sh.cone4, bx, 2.95, bz, 0.06, 0.22, 0.06, 0, Math.PI / 4, 0, GOLD);
        else metal.box(bx - 0.035, bx + 0.035, 2.85, 3.0, bz - 0.035, bz + 0.035, GOLD);
      }
    }
    if (fine)
      for (let i = 0; i < n; i += 2) {
        const t = (i + 0.5) / n,
          bx = x0 + (x1 - x0) * t,
          bz = z0 + (z1 - z0) * t;
        metal.box(bx - 0.045, bx + 0.045, 2.26, 2.34, bz - 0.045, bz + 0.045, GOLD);
      }
  };
  for (const [a, b] of runs) fence(x, x, a, b);
  // Returns back toward the wings.
  fence(2, x, -RAIL_END, -RAIL_END);
  fence(2, x, RAIL_END, RAIL_END);

  for (const p of PIERS) pier(stone, metal, lamp, sh, x, p, L);
  for (const g of GATES) gate(metal, sh, x, g, L);
}

function pier(stone, metal, lamp, sh, x, p, L) {
  const w = p.big ? 1.9 : 1.2,
    h = p.big ? 5.2 : 3.0,
    u = p.u;
  stone.box(x - w / 2, x + w / 2, 0, h, u - w / 2, u + w / 2, STONE);
  stone.box(x - w / 2 - 0.12, x + w / 2 + 0.12, 0, 0.55, u - w / 2 - 0.12, u + w / 2 + 0.12, STONE_D);
  stone.box(x - w / 2 - 0.15, x + w / 2 + 0.15, h, h + 0.35, u - w / 2 - 0.15, u + w / 2 + 0.15, STONE_L);
  if (L < 2) {
    // Recessed panel and a carved swag on each face toward the Mall.
    stone.box(x + w / 2, x + w / 2 + 0.04, 1.0, h - 0.7, u - w / 2 + 0.2, u + w / 2 - 0.2, STONE_D);
    stone.box(x + w / 2 + 0.04, x + w / 2 + 0.1, h - 1.4, h - 0.85, u - w / 2 + 0.3, u + w / 2 - 0.3, STONE_L);
  }
  if (p.big) {
    // Sculpted trophy over the cap (video and photo: tall carved stack).
    stone.box(x - 0.7, x + 0.7, h + 0.35, h + 1.0, u - 0.7, u + 0.7, STONE_L);
    stone.put(sh.urn, x, h + 1.0, u, 1.4, 1.5, 1.4, 0, 0, 0, STONE_L);
    if (L === 0) {
      for (const s of [-1, 1]) {
        stone.put(sh.box, x + 0.75, h + 0.9, u + s * 0.45, 0.25, 1.2, 0.35, 0, 0, s * 0.3, STONE_L);
        stone.put(sh.sphere, x + 0.8, h + 0.6, u, 0.2, 0.4, 0.55, 0, 0, 0, STONE_L);
      }
    }
    // Double iron lantern standard on top.
    const y = h + 2.5;
    metal.put(sh.cylClosed, x, y + 1.0, u, 0.1, 2.0, 0.1, 0, 0, 0, IRON);
    metal.box(x - 0.05, x + 0.05, y + 1.9, y + 2.0, u - 0.8, u + 0.8, IRON);
    for (const s of [-1, 1]) lantern(metal, lamp, x, y + 2.05, u + s * 0.8, 0.85);
    lantern(metal, lamp, x, y + 2.25, u, 0.9);
  } else if (p.lampPost) {
    metal.put(sh.cylClosed, x, h + 0.35 + 1.4, u, 0.09, 2.8, 0.09, 0, 0, 0, IRON);
    metal.put(sh.cylClosed, x, h + 0.55, u, 0.2, 0.4, 0.2, 0, 0, 0, IRON);
    lantern(metal, lamp, x, h + 3.2, u, 0.9);
  } else if (L < 2) {
    stone.put(sh.urn, x, h + 0.35, u, 0.8, 0.9, 0.8, 0, 0, 0, STONE_L);
  }
}

function gate(metal, sh, x, g, L) {
  const fine = L === 0,
    pitch = [0.12, 0.24, 0.48][L],
    mid = (g.u0 + g.u1) / 2,
    half = (g.u1 - g.u0) / 2;
  // Bars rise to an arched top; two leaves meet in the middle.
  const top = (u) => g.h + (g.centre ? 0.9 : 0.5) * Math.cos(((u - mid) / half) * (Math.PI / 2));
  for (let u = g.u0 + pitch / 2; u < g.u1; u += pitch) {
    const t = top(u);
    metal.box(x - 0.025, x + 0.025, 0.1, t, u - 0.022, u + 0.022, IRON);
    if (L < 2) metal.put(sh.cone4, x, t + 0.1, u, 0.06, 0.2, 0.06, 0, Math.PI / 4, 0, GOLD);
  }
  for (const y of [0.15, 1.2, g.h - 0.4]) metal.box(x - 0.04, x + 0.04, y, y + 0.08, g.u0, g.u1, IRON);
  metal.box(x - 0.05, x + 0.05, 0.1, g.h, mid - 0.06, mid + 0.06, IRON);
  // Gilded work: frieze of rosettes, scroll band, and on the centre gate the
  // royal arms panel with its crown.
  for (let u = g.u0 + 0.3; u < g.u1 - 0.2; u += fine ? 0.45 : 0.9)
    metal.box(x - 0.06, x + 0.06, 0.92, 1.08, u - 0.08, u + 0.08, GOLD);
  metal.box(x - 0.05, x + 0.05, g.h - 0.6, g.h - 0.45, g.u0, g.u1, GOLD);
  if (g.centre) {
    // On each leaf the royal arms: a crowned shield inside a gilded oval
    // wreath (photo 3, centre gate crop).
    for (const s of [-1, 1]) {
      const u = mid + s * half * 0.5,
        yc = 2.45;
      metal.put(sh.torus, x, yc, u, 0.95, 1.2, 0.95, 0, Math.PI / 2, 0, GOLD);
      metal.box(x - 0.05, x + 0.05, yc - 0.2, yc + 0.55, u - 0.42, u + 0.42, GOLD);
      metal.put(sh.cylClosed, x, yc - 0.2, u, 0.42, 0.1, 0.42, Math.PI / 2, 0, Math.PI / 2, GOLD);
      metal.box(x - 0.07, x + 0.07, yc + 0.78, yc + 0.98, u - 0.32, u + 0.32, GOLD);
      metal.put(sh.sphere, x, yc + 1.05, u, 0.1, 0.22, 0.32, 0, 0, 0, GOLD);
      metal.box(x - 0.03, x + 0.03, yc + 1.2, yc + 1.45, u - 0.03, u + 0.03, GOLD);
      metal.box(x - 0.03, x + 0.03, yc + 1.3, yc + 1.36, u - 0.1, u + 0.1, GOLD);
      if (fine)
        for (const k of [-1, 1]) {
          // Laurel sprays on either side of the wreath.
          for (let j = 0; j < 4; j++)
            metal.box(x - 0.03, x + 0.03, yc - 0.9 + j * 0.42, yc - 0.75 + j * 0.42, u + k * (1.25 - j * 0.04) - 0.12, u + k * (1.25 - j * 0.04) + 0.12, GOLD);
        }
    }
    // Overthrow: a gilded crown and scrollwork spanning the opening.
    metal.box(x - 0.05, x + 0.05, g.h + 1.0, g.h + 1.12, g.u0, g.u1, IRON);
    metal.put(sh.cylClosed, x, g.h + 1.4, mid, 0.42, 0.3, 0.42, 0, 0, 0, GOLD);
    for (const k of [-1, 1]) metal.put(sh.box, x, g.h + 1.75, mid + k * 0.22, 0.08, 0.5, 0.1, k * 0.5, 0, 0, GOLD);
    metal.put(sh.sphere, x, g.h + 1.98, mid, 0.12, 0.12, 0.12, 0, 0, 0, GOLD);
    metal.box(x - 0.03, x + 0.03, g.h + 2.05, g.h + 2.35, mid - 0.03, mid + 0.03, GOLD);
    for (const s of [-1, 1]) metal.put(sh.box, x, g.h + 1.3, mid + s * 1.4, 0.08, 0.25, 2.2, s * 0.25, 0, 0, GOLD);
  }
}

// ---------------------------------------------------------------------------
// The forecourt spruce: natural, undecorated, on a dark splayed stand.

function buildTree(L, parts, rand) {
  const { stone, leaf } = parts;
  const { d: x, u: z } = TREE;
  const H = 7.6,
    R = 2.9;
  // Square timber planter of vertical boards with a capping rail.
  const pw = 0.7;
  stone.box(x - pw, x + pw, 0, 1.0, z - pw, z + pw, PLANTER);
  stone.box(x - pw - 0.05, x + pw + 0.05, 1.0, 1.1, z - pw - 0.05, z + pw + 0.05, PLANTER);
  if (L < 2)
    for (let k = -3; k <= 3; k++) {
      const o = k * 0.2;
      stone.box(x + pw, x + pw + 0.02, 0.05, 0.98, z + o - 0.01, z + o + 0.01, REVEAL);
      stone.box(x + o - 0.01, x + o + 0.01, 0.05, 0.98, z + pw, z + pw + 0.02, REVEAL);
      stone.box(x + o - 0.01, x + o + 0.01, 0.05, 0.98, z - pw - 0.02, z - pw, REVEAL);
    }
  stone.box(x - 0.14, x + 0.14, 1.0, 2.0, z - 0.14, z + 0.14, TRUNK);
  const tiers = [18, 11, 7][L],
    seg = [14, 9, 6][L];
  for (let t = 0; t < tiers; t++) {
    const f = t / tiers,
      y0 = 1.3 + f * (H - 1.9),
      r = R * (1 - f) * (0.85 + rand() * 0.2) + 0.25,
      h = (H - 1.3) / tiers + 0.9;
    const g = new T.ConeGeometry(r, h, seg, 2, true);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const yy = p.getY(i);
      if (yy < -h / 2 + 0.01) {
        // Ragged, drooping branch tips.
        const j = 0.75 + rand() * 0.5;
        p.setXYZ(i, p.getX(i) * j, yy - rand() * 0.35, p.getZ(i) * j);
      } else if (yy < h / 2 - 0.01) {
        p.setXYZ(i, p.getX(i) * (0.9 + rand() * 0.25), yy, p.getZ(i) * (0.9 + rand() * 0.25));
      }
    }
    g.computeVertexNormals();
    const shade = 0.65 + rand() * 0.5;
    const c = [LEAF[0] * shade, LEAF[1] * shade * (0.92 + rand() * 0.16), LEAF[2] * shade];
    leaf.put(g, x, y0 + h / 2, z, 1, 1, 1, 0, rand() * 6.28, 0, c);
    if (L === 0) leaf.put(g, x, y0 + h * 0.3, z, 0.86, 0.8, 0.86, 0, rand() * 6.28, 0, [c[0] * 0.7, c[1] * 0.7, c[2] * 0.7]);
  }
  leaf.put(new T.ConeGeometry(0.12, 0.9, 5), x, H + 0.2, z, 1, 1, 1, 0, 0, 0, LEAF);
}

// ---------------------------------------------------------------------------
// The Victoria Memorial: marble platform with parapets and bronze groups,
// the seated Queen facing the Mall, the pylon and the gilded Victory.

// Figures are built from a few primitives in a local frame that faces +x,
// then turned by yaw about their own vertical axis.
function figure(part, x, y, z, yaw, s) {
  const m = new T.Matrix4().makeRotationY(yaw);
  return (g, dx, dy, dz, sx, sy, sz, rx = 0, ry = 0, rz = 0, c) => {
    const p = new T.Vector3(dx * s, dy * s, dz * s).applyMatrix4(m);
    part.put(g, x + p.x, y + p.y, z + p.z, sx * s, sy * s, sz * s, rx, yaw + ry, rz, c);
  };
}

// A draped figure seated on a block: skirt falling over the knees, torso,
// shoulders, arms resting on the lap, head (about 2.4 units high).
function seated(part, sh, x, y, z, yaw, s, c) {
  const f = figure(part, x, y, z, yaw, s);
  f(sh.box, -0.2, 0.45, 0, 0.9, 0.9, 1.25, 0, 0, 0, c); // seat drapery
  f(sh.box, 0.38, 0.72, 0, 1.0, 0.36, 1.05, 0, 0, -0.08, c); // lap and thighs
  f(sh.robe, 0.85, -0.02, 0, 0.75, 0.95, 1.0, 0, 0, 0, c); // skirt over the shins
  f(sh.box, -0.12, 1.35, 0, 0.5, 0.95, 0.72, 0, 0, 0, c); // torso
  f(sh.sphere, -0.1, 1.8, 0, 0.26, 0.16, 0.44, 0, 0, 0, c); // shoulders
  for (const k of [-1, 1]) {
    f(sh.box, 0.05, 1.45, k * 0.48, 0.16, 0.6, 0.16, 0, 0, -0.25, c); // upper arm
    f(sh.box, 0.35, 1.08, k * 0.42, 0.55, 0.14, 0.15, 0, 0, -0.35, c); // forearm
  }
  f(sh.box, -0.08, 1.92, 0, 0.14, 0.18, 0.14, 0, 0, 0, c); // neck
  f(sh.sphere, -0.06, 2.15, 0, 0.17, 0.22, 0.17, 0, 0, 0, c); // head
  f(sh.sphere, -0.12, 2.2, 0, 0.18, 0.17, 0.19, 0, 0, 0, c); // hair
  const p = new T.Vector3(-0.06 * s, 2.15 * s, 0).applyMatrix4(new T.Matrix4().makeRotationY(yaw));
  return new T.Vector3(x + p.x, y + p.y, z + p.z);
}

// A standing draped figure (about 2.5 units), one arm raised when asked.
function standing(part, sh, x, y, z, yaw, s, c, raised = false) {
  const f = figure(part, x, y, z, yaw, s);
  f(sh.gown, 0, 0, 0, 1.25, 1.55, 1.25, 0, 0, 0, c);
  f(sh.box, 0, 1.68, 0, 0.36, 0.72, 0.6, 0, 0, 0, c);
  f(sh.sphere, 0, 2.05, 0, 0.2, 0.13, 0.36, 0, 0, 0, c);
  f(sh.sphere, 0.02, 2.37, 0, 0.13, 0.17, 0.13, 0, 0, 0, c);
  f(sh.box, 0.12, 1.55, -0.36, 0.14, 0.75, 0.14, 0.15, 0, -0.1, c);
  if (raised) f(sh.box, 0.05, 2.6, 0.33, 0.13, 0.9, 0.13, -0.25, 0, 0, c);
  else f(sh.box, 0.12, 1.55, 0.36, 0.14, 0.75, 0.14, -0.15, 0, -0.1, c);
}

// A couchant lion facing +x: long body, haunch, forelegs stretched out,
// a full mane and a squarish muzzle, tail along the flank.
function lion(part, sh, x, y, z, yaw, s, c) {
  const f = figure(part, x, y, z, yaw, s);
  f(sh.sphere, -0.1, 0.58, 0, 1.05, 0.42, 0.42, 0, 0, 0.05, c); // body
  f(sh.sphere, 0.55, 0.72, 0, 0.55, 0.52, 0.47, 0, 0, 0, c); // chest
  f(sh.sphere, -0.95, 0.52, 0, 0.52, 0.46, 0.5, 0, 0, 0, c); // haunch
  f(sh.sphere, 0.88, 1.12, 0, 0.42, 0.56, 0.56, 0, 0, -0.25, c); // mane
  f(sh.sphere, 1.18, 1.16, 0, 0.32, 0.3, 0.28, 0, 0, 0, c); // head
  f(sh.sphere, 1.44, 1.06, 0, 0.2, 0.15, 0.17, 0, 0, 0, c); // muzzle
  for (const k of [-1, 1]) {
    f(sh.box, 1.15, 0.13, k * 0.26, 0.95, 0.2, 0.2, 0, 0, 0, c); // forelegs
    f(sh.sphere, 1.66, 0.12, k * 0.26, 0.17, 0.12, 0.15, 0, 0, 0, c); // paws
    f(sh.sphere, 1.08, 1.42, k * 0.17, 0.08, 0.1, 0.06, 0, 0, 0, c); // ears
    f(sh.sphere, -0.8, 0.3, k * 0.36, 0.42, 0.2, 0.14, 0, 0, 0, c); // folded hind legs
  }
  f(sh.box, -0.6, 0.16, 0.5, 1.2, 0.09, 0.09, 0, 0.25, 0, c); // tail
  f(sh.sphere, 0.02, 0.16, 0.65, 0.12, 0.1, 0.1, 0, 0, 0, c); // tuft
}

// A swept wing outline in the x = 0 plane, root at the origin, spreading
// toward +z (side 1) or -z (side -1), with a face on each side.
function wingGeometry(side) {
  const pts = [
    [0, 0],
    [0.2, 0.6],
    [0.5, 1.4],
    [0.8, 2.1],
    [1.25, 2.55],
    [1.3, 1.9],
    [1.15, 1.2],
    [0.9, 0.5],
    [0.55, -0.1],
  ];
  const v = [],
    n = [],
    idx = [];
  for (const nx of [1, -1]) {
    const o = v.length / 3;
    for (const [z, y] of pts) {
      v.push(0, y, z * side);
      n.push(nx, 0, 0);
    }
    for (let i = 1; i < pts.length - 1; i++)
      idx.push(...(nx * side > 0 ? [o, o + i, o + i + 1] : [o, o + i + 1, o + i]));
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(v, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(n, 3));
  g.setIndex(idx);
  return g;
}

function buildMemorial(L, parts, sh) {
  const { stone, metal } = parts;
  const cx = MEM_D,
    cz = 0,
    fine = L === 0,
    seg = [56, 32, 20][L];
  // Stepped platform.
  for (const [r, y0, y1] of [
    [14.8, 0, 0.3],
    [14.1, 0.3, 0.6],
    [13.4, 0.6, 0.9],
  ])
    stone.ring(cx, cz, 0, r, y0, y1, 0, Math.PI * 2, seg, MARBLE, false);
  // Curved parapets north and south, with coping, and the four bronze groups
  // on piers at their ends (photo 4: lions with figures).
  const a = (deg) => (deg * Math.PI) / 180;
  for (const [a0, a1] of [
    [a(38), a(142)],
    [a(-142), a(-38)],
  ]) {
    stone.ring(cx, cz, 11.9, 12.8, 0.9, 2.3, a0, a1, seg / 2, MARBLE);
    stone.ring(cx, cz, 11.8, 12.9, 2.3, 2.5, a0, a1, seg / 2, STONE_L);
  }
  for (const deg of [38, 142, -38, -142]) {
    const t = a(deg),
      px = cx + Math.cos(t) * 12.35,
      pz = cz + Math.sin(t) * 12.35;
    stone.put(sh.box, px, 1.95, pz, 2.6, 2.1, 2.0, 0, -t, 0, MARBLE);
    stone.put(sh.box, px, 3.1, pz, 2.8, 0.2, 2.2, 0, -t, 0, STONE_L);
    // Bronze group: a lion facing outward beside a standing allegory.
    const out = Math.atan2(Math.sin(t), Math.cos(t));
    // The lion lies along the parapet, the figure stands behind it.
    stone.sculpt = true;
    lion(stone, sh, px + Math.cos(t) * 0.15, 3.2, pz + Math.sin(t) * 0.15, -out, 0.95, BRONZE_M);
    standing(stone, sh, px - Math.cos(t) * 0.85, 3.2, pz - Math.sin(t) * 0.85, -out, 1.05, BRONZE_M, true);
    stone.sculpt = false;
  }

  // Fountain basin round the central monument (OSM footprint about 17 m).
  stone.ring(cx, cz, 6.6, 7.3, 0.9, 1.55, 0, Math.PI * 2, seg, MARBLE, false);
  metal.ring(cx, cz, 0, 6.6, 0.9, 1.32, 0, Math.PI * 2, seg, WATER, false);

  // Central base (octagonal) with its cornice.
  stone.put(sh.oct, cx, 2.55, cz, 4.1, 3.3, 4.1, 0, Math.PI / 8, 0, MARBLE);
  stone.put(sh.oct, cx, 4.35, cz, 4.4, 0.4, 4.4, 0, Math.PI / 8, 0, MARBLE);

  // The Queen, seated facing the Mall (+x), on a projecting plinth with a
  // high throne back against the pylon.
  stone.box(cx + 2.8, cx + 5.6, 0.9, 3.4, cz - 1.7, cz + 1.7, MARBLE);
  stone.box(cx + 2.7, cx + 5.75, 3.4, 3.65, cz - 1.85, cz + 1.85, MARBLE);
  stone.box(cx + 3.0, cx + 3.5, 3.65, 7.6, cz - 1.35, cz + 1.35, MARBLE);
  stone.put(sh.sphere, cx + 3.25, 7.6, cz, 0.3, 0.5, 1.35, 0, 0, 0, MARBLE);
  stone.sculpt = true;
  const head = seated(stone, sh, cx + 3.9, 3.65, cz, 0, 1.55, MARBLE);
  // Crown with its arches, the veil, and the state robe falling over the
  // front of the plinth (photo 4).
  stone.put(sh.cylClosed, head.x, head.y + 0.36, head.z, 0.24, 0.16, 0.24, 0, 0, 0, MARBLE);
  for (const r of [0, Math.PI / 2]) stone.put(sh.sphere, head.x, head.y + 0.48, head.z, 0.2, 0.17, 0.05, 0, r, 0, MARBLE);
  stone.put(sh.sphere, head.x, head.y + 0.68, head.z, 0.06, 0.06, 0.06, 0, 0, 0, MARBLE);
  stone.put(sh.robe, head.x - 0.35, head.y - 1.0, head.z, 0.55, 0.75, 1.2, 0, 0, 0, MARBLE);
  stone.put(sh.robe, cx + 5.45, 1.1, cz, 0.5, 1.25, 2.6, 0, 0, 0, MARBLE);
  if (fine) {
    stone.put(sh.box, cx + 5.0, 5.2, cz + 0.6, 0.06, 1.3, 0.06, 0.2, 0, 0, MARBLE); // sceptre
    stone.put(sh.sphere, cx + 5.05, 4.9, cz - 0.55, 0.16, 0.16, 0.16, 0, 0, 0, MARBLE); // orb
  }
  // Truth (south), Justice (north) and Motherhood (west, toward the palace).
  for (const [yaw, dx, dz] of [
    [-Math.PI / 2, 0, 3.7],
    [Math.PI / 2, 0, -3.7],
    [Math.PI, -3.7, 0],
  ]) {
    const px = cx + dx,
      pz = cz + dz;
    stone.put(sh.box, px, 1.9, pz, Math.abs(dx) > 0 ? 1.8 : 2.6, 2.0, Math.abs(dz) > 0 ? 1.8 : 2.6, 0, 0, 0, MARBLE);
    seated(stone, sh, px - Math.sign(dx) * 0.4, 2.9, pz - Math.sign(dz) * 0.4, yaw, 1.05, MARBLE);
    if (fine && yaw === Math.PI) {
      stone.put(sh.sphere, px - 0.9, 3.6, pz + 0.55, 0.28, 0.32, 0.28, 0, 0, 0, MARBLE);
      stone.put(sh.sphere, px - 0.9, 3.3, pz - 0.6, 0.3, 0.35, 0.3, 0, 0, 0, MARBLE);
    }
    if (fine && yaw === Math.PI / 2) stone.put(sh.box, px, 4.4, pz - 0.7, 0.06, 1.6, 0.08, 0, 0, 0, MARBLE); // sword
  }
  stone.sculpt = false;

  // Pylon: a tapering square shaft with relief panels, cornice and drum.
  stone.put(new T.CylinderGeometry(1.95, 2.75, 11.6, 4, 1, false), cx, 4.55 + 5.8, cz, 1, 1, 1, 0, Math.PI / 4, 0, MARBLE);
  if (L < 2)
    for (let k = 0; k < 4; k++) {
      const t = (k * Math.PI) / 2,
        c = Math.cos(t),
        s = Math.sin(t);
      for (const [y, h, w] of [
        [9.2, 2.2, 2.0],
        [12.4, 1.6, 1.6],
      ])
        stone.put(sh.box, cx + c * (2.12 - (y - 4.5) * 0.068), y, cz + s * (2.12 - (y - 4.5) * 0.068), 0.12, h, w, 0, -t, 0, STONE_L);
    }
  stone.put(sh.sq, cx, 16.5, cz, 2.0 * 1.414, 0.6, 2.0 * 1.414, 0, Math.PI / 4, 0, MARBLE);
  stone.put(sh.cylClosed, cx, 17.25, cz, 1.35, 0.9, 1.35, 0, 0, 0, MARBLE);

  // Gilded summit: Constancy and Courage seated, the globe and the Winged
  // Victory with a palm, about 24 m above the ground.
  for (const s of [-1, 1]) seated(metal, sh, cx, 17.7, cz + s * 0.55, s * (Math.PI / 2) * -1, 0.72, GOLD);
  metal.put(sh.sphere, cx, 19.1, cz, 0.75, 0.75, 0.75, 0, 0, 0, GOLD);
  standing(metal, sh, cx, 19.75, cz, 0, 1.0, GOLD, true);
  for (const s of [-1, 1]) {
    const w = wingGeometry(s);
    metal.put(w, cx - 0.3, 21.6, cz + s * 0.25, 1, 1, 1, 0, 0.3 * s, 0, GOLD);
    w.dispose();
  }
  metal.put(sh.sphere, cx + 0.05, 23.25, cz + 0.65, 0.07, 0.55, 0.2, -0.3, 0, 0, GOLD); // palm
}

// ---------------------------------------------------------------------------
// Materials and textures, generated here (no files, no downloads).

function stoneTexture(size) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const rand = rng(1913);
  g.fillStyle = "#fff";
  g.fillRect(0, 0, size, size);
  // Faint mottling of the oolite.
  for (let i = 0; i < size * 6; i++) {
    const v = 236 + Math.floor(rand() * 19);
    g.fillStyle = `rgba(${v},${v - 2},${v - 6},0.5)`;
    const r = 1 + rand() * 3;
    g.fillRect(rand() * size, rand() * size, r, r);
  }
  // Ashlar: courses every 0.5 m (8 per 4 m tile), joints staggered.
  const course = size / 8;
  g.fillStyle = "rgba(120,112,100,0.55)";
  for (let k = 0; k < 8; k++) {
    const y = Math.round(k * course);
    g.fillRect(0, y, size, 1);
    const off = k % 2 ? course * 1.2 : 0;
    for (let x = off; x < size; x += course * 2.4) g.fillRect(Math.round(x), y, 1, Math.round(course));
  }
  const t = new T.CanvasTexture(c);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function flagTexture() {
  // The Union flag drawn from its published proportions (1:2).
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#012169";
  g.fillRect(0, 0, 256, 128);
  g.lineCap = "butt";
  const diag = (w, col) => {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(256, 128);
    g.moveTo(256, 0);
    g.lineTo(0, 128);
    g.stroke();
  };
  diag(26, "#fff");
  // Counterchanged red saltire: offset thin red bands.
  g.save();
  g.beginPath();
  g.rect(0, 0, 128, 64);
  g.rect(128, 64, 128, 64);
  g.clip();
  g.strokeStyle = "#C8102E";
  g.lineWidth = 9;
  g.beginPath();
  g.moveTo(0, 5);
  g.lineTo(256, 133);
  g.moveTo(256, -5);
  g.lineTo(0, 123);
  g.stroke();
  g.restore();
  g.save();
  g.beginPath();
  g.rect(128, 0, 128, 64);
  g.rect(0, 64, 128, 64);
  g.clip();
  g.strokeStyle = "#C8102E";
  g.lineWidth = 9;
  g.beginPath();
  g.moveTo(0, -5);
  g.lineTo(256, 123);
  g.moveTo(256, 5);
  g.lineTo(0, 133);
  g.stroke();
  g.restore();
  g.fillStyle = "#fff";
  g.fillRect(0, 128 / 2 - 21, 256, 42);
  g.fillRect(128 - 21, 0, 42, 128);
  g.fillStyle = "#C8102E";
  g.fillRect(0, 128 / 2 - 13, 256, 26);
  g.fillRect(128 - 13, 0, 26, 128);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}

function flagGeometry() {
  const g = new T.PlaneGeometry(5.0, 2.5, 10, 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + 2.5; // 0 at the hoist
    p.setZ(i, Math.sin(x * 1.3) * 0.18 * (x / 5));
    p.setY(i, p.getY(i) - x * 0.06);
  }
  g.computeVertexNormals();
  // Hoist at the pole, flying toward +z along the facade.
  g.rotateY(-Math.PI / 2);
  g.translate(-3.5, 35.7, 2.5 + 0.12);
  return g;
}

// Depth-only shadow casters (see shadow-proxy.js): the colour pass skips them.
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

// ---------------------------------------------------------------------------

function buildLevel(L) {
  const parts = {
    stone: new Part(),
    metal: new Part(true),
    glass: new Part(true),
    lit: new Part(true),
    lamp: new Part(true),
    leaf: new Part(true),
  };
  const sh = shapes(L),
    rand = rng(20261202);
  buildFront(L, parts, sh, rand);
  buildRailings(L, parts, sh);
  buildTree(L, parts, rng(1202));
  buildMemorial(L, parts, sh);
  for (const g of Object.values(sh)) g?.dispose();
  return parts;
}

/**
 * Builds the palace, forecourt, railings and Victoria Memorial.
 * @param {THREE.Scene} scene
 * @param {boolean} mobile phones start one detail level coarser
 * @returns {{group, footprints, boxes, obstacles, stats, dispose}}
 *   footprints: footprint.js prepare() outlines (h = height), for city.fixed
 *   boxes: the same solids as named world boxes {x0,x1,z0,z1,top,name}
 *   obstacles: circles {x,z,r,top,name} (tree, memorial core, platform)
 */
export function buildPalace(scene, mobile = false) {
  const group = new T.Group();
  group.name = "london-palace";
  group.position.set(PX, 0, PZ);

  const texSize = mobile ? 128 : 256;
  const stoneMap = stoneTexture(texSize);
  const materials = {
    stone: new T.MeshStandardMaterial({ vertexColors: true, map: stoneMap, roughness: 0.78, metalness: 0 }),
    metal: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.85, envMapIntensity: 1.4 }),
    glass: new T.MeshStandardMaterial({ color: 0x161c22, roughness: 0.22, metalness: 0.35 }),
    lit: new T.MeshStandardMaterial({
      color: 0x2a2016,
      roughness: 0.3,
      metalness: 0.2,
      emissive: 0xffb466,
      emissiveIntensity: 0.85,
    }),
    lamp: new T.MeshBasicMaterial({ color: new T.Color(2.4, 1.75, 1.0) }),
    leaf: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }),
  };

  // Baked floodlight: the per-vertex glow, tinted warm sodium-white, added
  // as emission so it lights the stone without a scene light.
  const flood = { value: new T.Color(0.5, 0.39, 0.26) };
  materials.stone.onBeforeCompile = (shader) => {
    shader.uniforms.floodColor = flood;
    shader.vertexShader =
      "attribute float glow;\nvarying float vGlow;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlow = glow;");
    shader.fragmentShader =
      "uniform vec3 floodColor;\nvarying float vGlow;\n" +
      shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * floodColor * vGlow;",
      );
  };
  materials.stone.customProgramCacheKey = () => "london-palace-flood";

  const levels = mobile ? [1, 2] : [0, 1];
  const far = mobile ? 110 : 150;
  const built = levels.map(buildLevel);
  const stats = { levels, indices: [], draws: 0 };
  for (const key of Object.keys(materials)) {
    const lod = new T.LOD();
    lod.name = `london-palace-${key}`;
    // Distances are measured to the LOD's origin: put it mid-forecourt so
    // facade and memorial switch together.
    lod.position.set(RAIL_D, 10, 0);
    let count = [];
    built.forEach((parts, i) => {
      const part = parts[key];
      if (!part.n) return;
      const g = part.geometry();
      g.translate(-RAIL_D, -10, 0);
      g.computeBoundingSphere();
      const m = new T.Mesh(g, materials[key]);
      m.name = `london-palace-${key}-${levels[i]}`;
      m.castShadow = false;
      m.receiveShadow = key === "stone" || key === "leaf";
      m.matrixAutoUpdate = false;
      lod.addLevel(m, i === 0 ? 0 : far);
      count.push(g.index.count);
    });
    if (!lod.levels.length) continue;
    stats.indices.push([key, ...count]);
    stats.draws++;
    group.add(lod);
  }

  // Union flag (one small draw).
  const flag = new T.Mesh(
    flagGeometry(),
    new T.MeshStandardMaterial({ map: flagTexture(), side: T.DoubleSide, roughness: 0.8 }),
  );
  flag.name = "london-palace-flag";
  flag.matrixAutoUpdate = false;
  group.add(flag);
  stats.draws++;

  // Shadow casters: palace block with roofline, the tree, the memorial pylon.
  {
    const boxes = [
      [-DEPTH, 1.6, 0, BAL_TOP, -HALF, HALF],
      [-5.8, 1.5, BAL_TOP, ATTIC_TOP, -7.5, 7.5],
      [TREE.d - 1.8, TREE.d + 1.8, 0.8, 8.2, -1.8, 1.8],
      [MEM_D - 2.6, MEM_D + 2.6, 0, 24, -2.6, 2.6],
      [MEM_D - 4, MEM_D + 4, 0, 4.4, -4, 4],
    ];
    const p = new Part();
    for (const b of boxes) p.box(...b, STONE, true);
    const g = p.geometry();
    g.deleteAttribute("color");
    g.deleteAttribute("uv");
    g.setDrawRange(1e9, 0);
    const caster = new Caster(g, new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    caster.name = "london-palace-shadow-proxy";
    caster.castShadow = true;
    caster.receiveShadow = false;
    group.add(caster);
  }

  group.updateMatrixWorld(true);
  scene.add(group);

  const W = (d) => PX + d,
    Z = (u) => PZ + u;
  // Named solid boxes in world space (x0..x1, z0..z1, top).
  const boxes = [
    { name: "palace", x0: W(-DEPTH), x1: W(1.0), z0: Z(-HALF), z1: Z(HALF), top: BAL_TOP },
    { name: "palace-centre", x0: W(0), x1: W(1.6 + 0.95), z0: Z(-10.5), z1: Z(10.5), top: ATTIC_TOP },
    ...PIERS.map((p) => {
      const w = (p.big ? 1.9 : 1.2) / 2 + 0.15;
      return { name: "gate-pier", x0: W(RAIL_D - w), x1: W(RAIL_D + w), z0: Z(p.u - w), z1: Z(p.u + w), top: p.big ? 9.5 : 6.5 };
    }),
    { name: "railing", x0: W(RAIL_D - 0.3), x1: W(RAIL_D + 0.3), z0: Z(-RAIL_END), z1: Z(RAIL_END), top: 3.0 },
    { name: "railing", x0: W(2), x1: W(RAIL_D), z0: Z(-RAIL_END - 0.3), z1: Z(-RAIL_END + 0.3), top: 3.0 },
    { name: "railing", x0: W(2), x1: W(RAIL_D), z0: Z(RAIL_END - 0.3), z1: Z(RAIL_END + 0.3), top: 3.0 },
    { name: "tree", x0: W(TREE.d - 0.75), x1: W(TREE.d + 0.75), z0: Z(TREE.u - 0.75), z1: Z(TREE.u + 0.75), top: 7.4 },
    ...[38, 142, -38, -142].map((deg) => {
      const t = (deg * Math.PI) / 180,
        x = W(MEM_D + Math.cos(t) * 12.35),
        z = Z(Math.sin(t) * 12.35);
      return { name: "memorial-group", x0: x - 1.3, x1: x + 1.3, z0: z - 1.3, z1: z + 1.3, top: 6.5 };
    }),
  ];
  const ring = (b) => [b.x0, b.z0, b.x1, b.z0, b.x1, b.z1, b.x0, b.z1];
  const octagon = [];
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) / 8) * Math.PI * 2;
    octagon.push(W(MEM_D) + Math.cos(a) * 7.4, Z(0) + Math.sin(a) * 7.4);
  }
  // Collision outlines in the shape arena.js takes (footprint.js prepare).
  const footprints = [
    ...boxes.map((b) => prepare(ring(b), { h: b.top, name: `london-${b.name}` })),
    prepare(octagon, { h: 24.5, name: "london-memorial" }),
  ];
  const obstacles = [
    { name: "tree", x: W(TREE.d), z: Z(TREE.u), r: 2.2, top: 7.4 },
    { name: "memorial", x: W(MEM_D), z: Z(0), r: 7.4, top: 24.5 },
    { name: "memorial-platform", x: W(MEM_D), z: Z(0), r: 14.8, top: 0.9 },
  ];

  return {
    group,
    footprints,
    boxes,
    obstacles,
    stats,
    dispose() {
      scene.remove(group);
      group.traverse((o) => {
        if (o.isMesh) {
          o.geometry.dispose();
          o.material.map?.dispose();
          o.material.dispose();
        }
      });
      stoneMap.dispose();
    },
  };
}

export default buildPalace;
