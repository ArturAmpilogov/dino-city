// PARIS DC35 RIVER: the Seine at the foot of the Eiffel Tower for ?map=paris.
// Pont d'Iéna (five stone arches, imperial eagles on the piers, four
// warrior-and-horse groups on plinths at its ends, cast-iron lamp standards),
// the low stone quays with river stairs and cobbled ramps, the sightseeing
// boat pontoons of Port de la Bourdonnais and Port de Suffren, glass-roofed
// sightseeing boats under way with V wakes, and the water itself (blue-hour
// sky, the gold tower and the floodlit bridge mirrored, swim ripples).
//
// Contract (review/CODEX.md, Request 22, Paris DC35):
//   local +x from Trocadéro through the tower, +z to the south-west
//   (downstream), land y = 0. Seine x = 60..150 across the whole play
//   circle (radius 450), surface y = -1.6, 6 m sloping entry each bank (same
//   numbers as london-physics.js). Bridge along x at z = 48, edges 36 / 60,
//   deck y = 0. This lane owns x 50..160, all z.
//
// buildRiver(scene, mobile) -> { footprints, update(dt, camera, dino), group, stats }
//   footprints: prepare()d rings (footprint.js) with .h, like london-city.js.
//   dino: { x, z, swimDepth }.
//
// Sources and the details taken from them: review/paris-RIVER.md.
// Everything is drawn in code: no downloads, no image files.

import * as T from "three";
import { prepare } from "./footprint.js";

export const RIVER = Object.freeze({
  west: 60,
  east: 150,
  surface: -1.6,
  ramp: 6,
  bed: -3.2,
  playRadius: 450,
  bridge: { z: 48, north: 36, south: 60, deck: 0 },
});

/** Bank slope / bed height under x (same profile as London). */
export function riverBedY(x) {
  const d = Math.min(x - RIVER.west, RIVER.east - x);
  if (d <= 0) return 0;
  return d >= RIVER.ramp ? RIVER.bed : (RIVER.bed * d) / RIVER.ramp;
}

const BR = RIVER.bridge;
const SPANS = 5;
const PIER_W = 4;
const SPAN = (RIVER.east - RIVER.west - (SPANS - 1) * PIER_W) / SPANS; // 14.8
const SPRING_Y = -2.5; // springing below the water: a shallow segment shows
const CROWN_Y = -0.42;
const ARAD = ((SPAN / 2) ** 2 + (CROWN_Y - SPRING_Y) ** 2) / (2 * (CROWN_Y - SPRING_Y));
const PIERS = [];
for (let k = 0; k < SPANS - 1; k++) PIERS.push(RIVER.west + (k + 1) * SPAN + k * PIER_W + PIER_W / 2);
const FACE_TOP = -0.32; // cornice starts here
const FACE_BOT = -3.6;
// Four sculpture plinths at the bridge ends (centres), on the land.
const STATUES = [
  { x: 54, z: 33, face: Math.PI, kind: 0 }, // Gaul (Trocadéro side, upstream)
  { x: 54, z: 63, face: Math.PI, kind: 3 }, // Arab
  { x: 156, z: 33, face: 0, kind: 2 }, // Greek (tower side)
  { x: 156, z: 63, face: 0, kind: 1 }, // Roman
];
const PLINTH = 4.4;
// sightseeing boats: loops each side of the bridge (they turn, never pass
// under the low compressed arches), and the moored boats at the pontoons
const LANE_W = 87.5, LANE_E = 122.5, TURN_R = (LANE_E - LANE_W) / 2, LANE_C = (LANE_W + LANE_E) / 2;
const LOOPS = [
  { a: -330, b: 4 }, // upstream reach (Port Debilly / Bourdonnais side)
  { a: 88, b: 330 }, // downstream reach (Port de Suffren side)
];
const MOORED = [
  { x: 140.6, z: -42 },
  { x: 140.6, z: -98 },
  { x: 140.6, z: 104 },
];
const BOAT = { L: 26, W: 6 };

const archY = (x) => {
  let x0 = RIVER.west;
  for (let k = 0; k < SPANS; k++) {
    const x1 = x0 + SPAN;
    if (x >= x0 - 1e-6 && x <= x1 + 1e-6) {
      const c = x - (x0 + x1) / 2;
      return CROWN_Y - ARAD + Math.sqrt(Math.max(0, ARAD * ARAD - c * c));
    }
    x0 = x1 + PIER_W;
  }
  return null;
};
const riverZ = (x) => Math.sqrt(Math.max(0, RIVER.playRadius ** 2 - x * x));

// ---- palette: sRGB hex, roughness, metalness, emissive (linear) ----
const C = (hex) => new T.Color(hex);
const M = {
  // Paris limestone, warm-floodlit at night (a little self light)
  lime: { c: C(0xcbbfa6), r: 0.82, m: 0, e: [0.07, 0.05, 0.026] },
  limeLight: { c: C(0xd8ccb2), r: 0.8, m: 0, e: [0.085, 0.062, 0.032] },
  limeDark: { c: C(0x9f937c), r: 0.85, m: 0, e: [0.03, 0.022, 0.012] },
  limeWet: { c: C(0x6a6255), r: 0.38, m: 0, e: [0.008, 0.006, 0.004] },
  quay: { c: C(0xa59a86), r: 0.8, m: 0, e: [0.012, 0.009, 0.005] },
  cobble: { c: C(0x77716a), r: 0.55, m: 0, e: [0.006, 0.005, 0.004] },
  cobbleWet: { c: C(0x4e4a45), r: 0.32, m: 0, e: [0, 0, 0] },
  asphalt: { c: C(0x2c2c2e), r: 0.4, m: 0, e: [0, 0, 0] },
  paving: { c: C(0x8f877b), r: 0.55, m: 0, e: [0.01, 0.008, 0.005] },
  kerb: { c: C(0xb3a991), r: 0.6, m: 0, e: [0.02, 0.015, 0.008] },
  line: { c: C(0xdedbd0), r: 0.5, m: 0, e: [0.02, 0.02, 0.02] },
  statue: { c: C(0xddd3bf), r: 0.75, m: 0, e: [0.16, 0.118, 0.07] },
  statueDark: { c: C(0xb5aa95), r: 0.78, m: 0, e: [0.09, 0.066, 0.04] },
  iron: { c: C(0x1f2a25), r: 0.45, m: 0.55, e: [0, 0, 0] },
  gilt: { c: C(0xd4a74c), r: 0.3, m: 1, e: [0.05, 0.035, 0.01] },
  lantern: { c: C(0xffe3b4), r: 0.2, m: 0, e: [2.8, 1.85, 0.85] },
  bollard: { c: C(0x26282a), r: 0.5, m: 0.6, e: [0, 0, 0] },
  hullNavy: { c: C(0x1b2640), r: 0.4, m: 0.3, e: [0, 0, 0] },
  hullWhite: { c: C(0xe9ebec), r: 0.4, m: 0.15, e: [0.05, 0.05, 0.055] },
  hullStripe: { c: C(0x9b7a3c), r: 0.35, m: 0.7, e: [0.04, 0.03, 0.01] },
  frame: { c: C(0x2b2f35), r: 0.4, m: 0.6, e: [0, 0, 0] },
  deck: { c: C(0x5e564c), r: 0.7, m: 0, e: [0.02, 0.016, 0.012] },
  floorLit: { c: C(0x8b6e52), r: 0.6, m: 0, e: [0.32, 0.22, 0.12] },
  table: { c: C(0xf0e8da), r: 0.6, m: 0, e: [0.36, 0.3, 0.22] },
  tableLamp: { c: C(0xffe2b0), r: 0.2, m: 0, e: [3.0, 2.0, 0.9] },
  seat: { c: C(0x5a2a2a), r: 0.7, m: 0, e: [0.05, 0.02, 0.02] },
  coatDark: { c: C(0x24272e), r: 0.8, m: 0, e: [0.04, 0.035, 0.03] },
  coatRed: { c: C(0x7a2a2a), r: 0.8, m: 0, e: [0.06, 0.025, 0.02] },
  coatCamel: { c: C(0x93714c), r: 0.8, m: 0, e: [0.06, 0.045, 0.03] },
  coatNavy: { c: C(0x2a3550), r: 0.8, m: 0, e: [0.03, 0.035, 0.05] },
  coatCream: { c: C(0xd6ccb8), r: 0.85, m: 0, e: [0.07, 0.065, 0.055] },
  skin: { c: C(0xc09a7e), r: 0.6, m: 0, e: [0.09, 0.065, 0.05] },
  skin2: { c: C(0x7d5a44), r: 0.6, m: 0, e: [0.05, 0.035, 0.025] },
  hair: { c: C(0x3a2a20), r: 0.7, m: 0, e: [0, 0, 0] },
  navRed: { c: C(0xff3030), r: 0.3, m: 0, e: [3.2, 0.15, 0.12] },
  navGreen: { c: C(0x30ff70), r: 0.3, m: 0, e: [0.12, 2.8, 0.5] },
  navWhite: { c: C(0xffffff), r: 0.3, m: 0, e: [3, 3, 2.8] },
  deckLamp: { c: C(0xfff0d6), r: 0.2, m: 0, e: [2.6, 2.0, 1.3] },
  pontoon: { c: C(0x4f5458), r: 0.6, m: 0.4, e: [0.01, 0.01, 0.01] },
  pontoonDeck: { c: C(0x6a6058), r: 0.75, m: 0, e: [0.02, 0.016, 0.012] },
  fender: { c: C(0x151515), r: 0.9, m: 0, e: [0, 0, 0] },
  kiosk: { c: C(0x24344a), r: 0.45, m: 0.3, e: [0.01, 0.012, 0.02] },
  kioskLit: { c: C(0xfff1d8), r: 0.3, m: 0, e: [1.6, 1.25, 0.8] },
  // R26 OBJECTS: life rings, boarding ropes and the pontoon bench
  buoyRed: { c: C(0xc23a2c), r: 0.55, m: 0, e: [0.06, 0.012, 0.008] },
  buoyWhite: { c: C(0xe8e6e0), r: 0.55, m: 0, e: [0.05, 0.05, 0.048] },
  rope: { c: C(0x8a2430), r: 0.8, m: 0, e: [0.02, 0.004, 0.004] },
  teak: { c: C(0x7a5a3c), r: 0.6, m: 0, e: [0.025, 0.017, 0.01] },
};

// R26 OBJECTS: a red and white life ring standing upright at (x, y, z),
// facing along x (face) or z.
function lifeRing(m, x, y, z, alongX, sides = 12) {
  const R = 0.3;
  for (let q = 0; q < 4; q++) {
    m.use(q % 2 ? M.buoyWhite : M.buoyRed);
    const pts = [];
    for (let k = 0; k <= 3; k++) {
      const a = ((q * 3 + k) / 12) * Math.PI * 2;
      const u = Math.cos(a) * R, v = Math.sin(a) * R;
      pts.push(alongX ? [x, y + v, z + u] : [x + u, y + v, z]);
    }
    m.tube(pts, 0.065, sides >= 12 ? 5 : 3);
  }
}

// ---- mesher: merged indexed geometry with per-vertex material ----
class Mesher {
  constructor() {
    this.p = []; this.n = []; this.c = []; this.e = []; this.s = []; this.i = [];
    this.mat = M.lime;
    this.xf = null;
    this.nm = new T.Matrix3();
    this.jitter = 0;
    this._v = new T.Vector3();
    this._w = new T.Vector3();
  }
  use(mat, jitter = 0) {
    this.mat = mat;
    this.jitter = jitter;
    return this;
  }
  transform(m) {
    this.xf = m;
    if (m) this.nm.getNormalMatrix(m);
    return this;
  }
  vert(x, y, z, nx, ny, nz) {
    const v = this._v.set(x, y, z), w = this._w.set(nx, ny, nz);
    if (this.xf) {
      v.applyMatrix4(this.xf);
      w.applyMatrix3(this.nm).normalize();
    }
    this.p.push(v.x, v.y, v.z);
    this.n.push(w.x, w.y, w.z);
    const m = this.mat;
    let k = 1;
    if (this.jitter) {
      const h = Math.sin(Math.floor(v.x * 1.3) * 12.9898 + Math.floor(v.z * 1.3) * 78.233 + Math.floor(v.y * 2.1) * 37.719) * 43758.5453;
      k = 1 + (h - Math.floor(h) - 0.5) * this.jitter;
    }
    this.c.push(m.c.r * k, m.c.g * k, m.c.b * k);
    this.e.push(m.e[0], m.e[1], m.e[2]);
    this.s.push(m.r, m.m);
    return this.p.length / 3 - 1;
  }
  tri(a, b, c) {
    this.i.push(a, b, c);
  }
  quad(a, b, c, d) {
    this.i.push(a, b, c, a, c, d);
  }
  face(p0, p1, p2, p3) {
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
    const bx = p3[0] - p0[0], by = p3[1] - p0[1], bz = p3[2] - p0[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const a = this.vert(...p0, nx, ny, nz), b = this.vert(...p1, nx, ny, nz),
      c = this.vert(...p2, nx, ny, nz), d = this.vert(...p3, nx, ny, nz);
    this.quad(a, b, c, d);
  }
  box(x0, y0, z0, x1, y1, z1, skip = "") {
    if (!skip.includes("t")) this.face([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
    if (!skip.includes("b")) this.face([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    if (!skip.includes("s")) this.face([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    if (!skip.includes("n")) this.face([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    if (!skip.includes("e")) this.face([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
    if (!skip.includes("w")) this.face([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
  }
  boxC(cx, cy, cz, sx, sy, sz, skip) {
    this.box(cx - sx / 2, cy - sy / 2, cz - sz / 2, cx + sx / 2, cy + sy / 2, cz + sz / 2, skip);
  }
  // Lathe around Y: profile [[r, h], ...].
  lathe(profile, sides, cx, cy, cz, phase = 0) {
    const rings = [];
    for (let j = 0; j < profile.length; j++) {
      const [r, h] = profile[j];
      const prev = profile[Math.max(0, j - 1)], next = profile[Math.min(profile.length - 1, j + 1)];
      const dr = next[0] - prev[0], dh = next[1] - prev[1];
      const l = Math.hypot(dr, dh) || 1;
      const nr = dh / l, nh = -dr / l;
      const ring = [];
      for (let k = 0; k <= sides; k++) {
        const a = phase + (k / sides) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        ring.push(this.vert(cx + r * ca, cy + h, cz + r * sa, nr * ca, nh, nr * sa));
      }
      rings.push(ring);
    }
    for (let j = 0; j + 1 < rings.length; j++)
      for (let k = 0; k < sides; k++) {
        const a = rings[j][k], b = rings[j][k + 1], c = rings[j + 1][k + 1], d = rings[j + 1][k];
        this.quad(a, d, c, b);
      }
  }
  ellipsoid(cx, cy, cz, rx, ry, rz, seg = 8, rings = 6) {
    const idx = [];
    for (let j = 0; j <= rings; j++) {
      const v = (j / rings) * Math.PI, sv = Math.sin(v), cv = Math.cos(v);
      const row = [];
      for (let k = 0; k <= seg; k++) {
        const u = (k / seg) * Math.PI * 2, su = Math.sin(u), cu = Math.cos(u);
        const x = sv * cu, y = cv, z = sv * su;
        const nx = x / rx, ny = y / ry, nz = z / rz, l = Math.hypot(nx, ny, nz) || 1;
        row.push(this.vert(cx + x * rx, cy + y * ry, cz + z * rz, nx / l, ny / l, nz / l));
      }
      idx.push(row);
    }
    for (let j = 0; j < rings; j++)
      for (let k = 0; k < seg; k++) this.quad(idx[j][k], idx[j][k + 1], idx[j + 1][k + 1], idx[j + 1][k]);
  }
  // Tube through points with radius r (number or per-point array).
  tube(pts, r, sides = 4, closed = false) {
    const n = pts.length, rings = [];
    const P = pts.map((p) => new T.Vector3(...p));
    const normal = new T.Vector3();
    const t0 = new T.Vector3().subVectors(P[Math.min(1, n - 1)], P[0]).normalize();
    normal.set(0, 1, 0);
    if (Math.abs(t0.dot(normal)) > 0.9) normal.set(1, 0, 0);
    normal.sub(t0.clone().multiplyScalar(normal.dot(t0))).normalize();
    const tan = new T.Vector3(), bi = new T.Vector3();
    for (let j = 0; j < n; j++) {
      const a = P[closed ? (j - 1 + n) % n : Math.max(0, j - 1)];
      const b = P[closed ? (j + 1) % n : Math.min(n - 1, j + 1)];
      tan.subVectors(b, a).normalize();
      normal.sub(tan.clone().multiplyScalar(normal.dot(tan))).normalize();
      bi.crossVectors(tan, normal);
      const rr = Array.isArray(r) ? r[j] : r, ring = [];
      for (let k = 0; k <= sides; k++) {
        const ang = (k / sides) * Math.PI * 2 + Math.PI / sides;
        const nx = normal.x * Math.cos(ang) + bi.x * Math.sin(ang),
          ny = normal.y * Math.cos(ang) + bi.y * Math.sin(ang),
          nz = normal.z * Math.cos(ang) + bi.z * Math.sin(ang);
        ring.push(this.vert(P[j].x + nx * rr, P[j].y + ny * rr, P[j].z + nz * rr, nx, ny, nz));
      }
      rings.push(ring);
    }
    const segs = closed ? n : n - 1;
    for (let j = 0; j < segs; j++) {
      const A = rings[j], B = rings[(j + 1) % n];
      for (let k = 0; k < sides; k++) this.quad(A[k], A[k + 1], B[k + 1], B[k]);
    }
  }
  // Prism: polygon [[x,z],...] counter-clockwise from above, y0..y1.
  prism(poly, y0, y1, top = true) {
    const n = poly.length;
    for (let j = 0; j < n; j++) {
      const [ax, az] = poly[j], [bx, bz] = poly[(j + 1) % n];
      this.face([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]);
    }
    if (top) {
      const up = poly.map(([x, z]) => this.vert(x, y1, z, 0, 1, 0));
      for (let j = 1; j + 1 < n; j++) this.tri(up[0], up[j + 1], up[j]);
    }
  }
  append(o) {
    const base = this.p.length / 3;
    for (const k of ["p", "n", "c", "e", "s"]) for (const v of o[k]) this[k].push(v);
    for (const v of o.i) this.i.push(v + base);
    return this;
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(this.c, 3));
    g.setAttribute("emis", new T.Float32BufferAttribute(this.e, 3));
    g.setAttribute("surf", new T.Float32BufferAttribute(this.s, 2));
    const big = this.p.length / 3 > 65535;
    g.setIndex(big ? new T.Uint32BufferAttribute(this.i, 1) : new T.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere();
    return g;
  }
}

function vertexMaterial(glow) {
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uGlow = glow;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 emis;\nattribute vec2 surf;\nvarying vec3 vEmis;\nvarying vec2 vSurf;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvEmis = emis;\nvSurf = surf;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vEmis;\nvarying vec2 vSurf;\nuniform float uGlow;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vSurf.x;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vSurf.y;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vEmis * uGlow;");
  };
  m.customProgramCacheKey = () => "paris-river-vertex";
  return m;
}

// ---------------------------------------------------------------------------
// Pont d'Iéna
// ---------------------------------------------------------------------------

// A wall quad in the plane z, facing s (-1 north / +1 south).
function wallQuad(m, xa, ya, xb, yb, ytopA, ytopB, z, s) {
  if (s < 0) m.face([xb, yb, z], [xa, ya, z], [xa, ytopA, z], [xb, ytopB, z]);
  else m.face([xa, ya, z], [xb, yb, z], [xb, ytopB, z], [xa, ytopA, z]);
}

function spanRange(k) {
  const x0 = RIVER.west + k * (SPAN + PIER_W);
  return [x0, x0 + SPAN];
}

function bridge(m, f, mobile) {
  const N = mobile ? 10 : 18;
  for (const [zf, s] of [[BR.north, -1], [BR.south, 1]]) {
    // spandrel faces over the arches, full faces over the piers
    for (let k = 0; k < SPANS; k++) {
      const [x0, x1] = spanRange(k);
      m.use(M.lime, 0.12);
      for (let i = 0; i < N; i++) {
        const xa = x0 + ((x1 - x0) * i) / N, xb = x0 + ((x1 - x0) * (i + 1)) / N;
        wallQuad(m, xa, archY(xa), xb, archY(xb), FACE_TOP, FACE_TOP, zf, s);
      }
      // voussoir ring, a touch proud of the face, alternating stone tones
      const xm = (x0 + x1) / 2, cy = CROWN_Y - ARAD, W = 0.5, zr = zf + s * 0.05;
      const a0 = Math.asin(SPAN / 2 / ARAD), NV = mobile ? 9 : 17;
      for (let i = 0; i < NV; i++) {
        const t0 = -a0 + (2 * a0 * i) / NV, t1 = -a0 + (2 * a0 * (i + 1)) / NV;
        const P = (t, r) => [xm + Math.sin(t) * r, cy + Math.cos(t) * r];
        const [ax, ay] = P(t0, ARAD), [bx, by] = P(t1, ARAD), [cx2, cy2] = P(t1, ARAD + W), [dx, dy] = P(t0, ARAD + W);
        m.use(i % 2 ? M.limeLight : M.lime, 0.06);
        if (s < 0) m.face([bx, by, zr], [ax, ay, zr], [dx, Math.min(dy, FACE_TOP), zr], [cx2, Math.min(cy2, FACE_TOP), zr]);
        else m.face([ax, ay, zr], [bx, by, zr], [cx2, Math.min(cy2, FACE_TOP), zr], [dx, Math.min(dy, FACE_TOP), zr]);
      }
      // keystone
      m.use(M.limeLight);
      m.box(xm - 0.32, CROWN_Y - 0.05, Math.min(zf, zf + s * 0.14), xm + 0.32, FACE_TOP, Math.max(zf, zf + s * 0.14));
      // intrados (barrel soffit), only once per span
      if (s < 0) {
        m.use(M.limeDark, 0.1);
        for (let i = 0; i < N; i++) {
          const xa = x0 + ((x1 - x0) * i) / N, xb = x0 + ((x1 - x0) * (i + 1)) / N;
          const ya = archY(xa), yb = archY(xb);
          m.face([xa, ya, BR.north], [xb, yb, BR.north], [xb, yb, BR.south], [xa, ya, BR.south]);
        }
      }
    }
    for (const pc of PIERS) {
      m.use(M.lime, 0.12);
      wallQuad(m, pc - PIER_W / 2, FACE_BOT, pc + PIER_W / 2, FACE_BOT, FACE_TOP, FACE_TOP, zf, s);
      // rounded cutwater (avant-bec) with a capping course
      const nose = [];
      const R = PIER_W / 2, ns = mobile ? 5 : 8;
      for (let j = 0; j <= ns; j++) {
        const a = (j / ns) * Math.PI;
        nose.push([pc + Math.cos(a) * R, zf + s * Math.sin(a) * R]);
      }
      if (s > 0) nose.reverse(); // keep counter-clockwise from above
      m.use(M.lime, 0.14);
      m.prism(nose, FACE_BOT, -1.32);
      const cap = nose.map(([x, z]) => [pc + (x - pc) * 1.06, zf + (z - zf) * 1.06]);
      m.use(M.limeLight);
      m.prism(cap, -1.32, -1.2);
      const hood = nose.map(([x, z]) => [pc + (x - pc) * 0.55, zf + (z - zf) * 0.55]);
      m.use(M.lime);
      m.prism(hood, -1.2, -1.02);
      // imperial eagle in a laurel wreath on the pier face
      eagle(m, f, pc, -0.72, zf + s * 0.06, s, mobile);
    }
    // cornice band and modillions
    m.use(M.limeLight, 0.05);
    const zo = zf + s * 0.32;
    m.box(RIVER.west, FACE_TOP, Math.min(zf, zo), RIVER.east, -0.06, Math.max(zf, zo));
    if (!mobile) {
      f.use(M.lime);
      for (let x = RIVER.west + 0.5; x < RIVER.east; x += 0.9) f.boxC(x, FACE_TOP - 0.06, zf + s * 0.14, 0.2, 0.12, 0.28);
    }
    // parapet: solid stone with a moulded coping, pedestals at lamps
    const zi = zf - s * 0.55, zp0 = Math.min(zf + s * 0.25, zi), zp1 = Math.max(zf + s * 0.25, zi);
    m.use(M.lime, 0.08);
    m.box(RIVER.west, -0.06, zp0, RIVER.east, 1.0, zp1, "b");
    m.use(M.limeLight, 0.04);
    m.box(RIVER.west, 1.0, zp0 - 0.08, RIVER.east, 1.16, zp1 + 0.08);
    if (!mobile) {
      // panel recesses: thin darker strips on the outer face
      f.use(M.limeDark);
      for (let x = RIVER.west + 1.2; x < RIVER.east - 1; x += 2.4) {
        const zz = zf + s * 0.26;
        wallQuad(f, x, 0.18, x + 1.8, 0.18, 0.86, 0.86, zz, s);
      }
    }
    for (const x of lampXs()) {
      m.use(M.limeLight, 0.05);
      m.box(x - 0.6, -0.06, zp0 - 0.12, x + 0.6, 1.5, zp1 + 0.12, "b");
      m.box(x - 0.68, 1.5, zp0 - 0.2, x + 0.68, 1.62, zp1 + 0.2);
      bridgeLamp(m, f, x, 1.62, (zp0 + zp1) / 2, mobile);
    }
  }
  // deck: road, pavements, kerbs, lane markings
  const pw = 3.0;
  m.use(M.asphalt);
  m.face([RIVER.west, 0.0, BR.south - 0.55 - pw], [RIVER.east, 0.0, BR.south - 0.55 - pw], [RIVER.east, 0.0, BR.north + 0.55 + pw], [RIVER.west, 0.0, BR.north + 0.55 + pw]);
  for (const [za, zb] of [[BR.north + 0.55, BR.north + 0.55 + pw], [BR.south - 0.55 - pw, BR.south - 0.55]]) {
    m.use(M.paving, 0.12);
    m.box(RIVER.west, 0, za, RIVER.east, 0.12, zb, "b");
  }
  m.use(M.line);
  for (let x = RIVER.west + 2; x < RIVER.east - 2; x += 6) m.face([x, 0.008, BR.z + 0.08], [x + 3, 0.008, BR.z + 0.08], [x + 3, 0.008, BR.z - 0.08], [x, 0.008, BR.z - 0.08]);
  for (const z of [BR.z - 4.5, BR.z + 4.5])
    for (let x = RIVER.west + 2; x < RIVER.east - 2; x += 4) m.face([x, 0.006, z + 0.06], [x + 1.5, 0.006, z + 0.06], [x + 1.5, 0.006, z - 0.06], [x, 0.006, z - 0.06]);
}

function lampXs() {
  return [RIVER.west + 1, ...PIERS, RIVER.east - 1];
}

// Laurel wreath ring with a spread-winged eagle (carved stone).
function eagle(m, f, x, y, z, s, mobile) {
  const t = f; // near-detail tier on every device (WATERLOD)
  t.use(M.statue);
  const ring = [];
  const n = mobile ? 10 : 16;
  for (let j = 0; j < n; j++) {
    const a = (j / n) * Math.PI * 2;
    ring.push([x + Math.cos(a) * 0.46, y + Math.sin(a) * 0.46, z]);
  }
  t.tube(ring, mobile ? 0.07 : 0.075, mobile ? 3 : 4, true);
  if (!mobile) {
    // leaves: small lumps round the ring
    for (let j = 0; j < 12; j++) {
      const a = (j / 12) * Math.PI * 2 + 0.2;
      t.boxC(x + Math.cos(a) * 0.46, y + Math.sin(a) * 0.46, z + s * 0.04, 0.12, 0.12, 0.08);
    }
  }
  // body, head, spread wings (flat), legs and tail
  t.use(M.statueDark);
  t.ellipsoid(x, y - 0.02, z + s * 0.04, 0.11, 0.2, 0.07, mobile ? 6 : 8, mobile ? 4 : 5);
  t.ellipsoid(x + 0.03, y + 0.22, z + s * 0.05, 0.06, 0.06, 0.05, 6, 4);
  for (const d of [-1, 1]) {
    const pts = [[x + d * 0.08, y + 0.06], [x + d * 0.24, y + 0.26], [x + d * 0.4, y + 0.3], [x + d * 0.36, y + 0.06], [x + d * 0.14, y - 0.06]];
    const zz = z + s * 0.035;
    // fan from the shoulder, ordered to face outward
    for (let j = 1; j + 1 < pts.length; j++) {
      const A = [pts[0][0], pts[0][1], zz], B = [pts[j][0], pts[j][1], zz], Cc = [pts[j + 1][0], pts[j + 1][1], zz];
      const flip = (d > 0) !== (s > 0);
      if (flip) t.face(A, Cc, B, B);
      else t.face(A, B, Cc, Cc);
    }
  }
  t.boxC(x, y - 0.26, z + s * 0.04, 0.14, 0.08, 0.06);
}

// Paris-style lantern: four-sided tapered glass, cap and finial.
function lantern(m, x, y, z, k) {
  m.use(M.iron);
  m.lathe([[0.03 * k, -0.12 * k], [0.12 * k, -0.04 * k], [0.14 * k, 0]], 4, x, y, z, Math.PI / 4);
  m.use(M.lantern);
  m.lathe([[0.15 * k, 0], [0.24 * k, 0.46 * k]], 4, x, y, z, Math.PI / 4);
  m.use(M.iron);
  m.lathe([[0.27 * k, 0.46 * k], [0.29 * k, 0.52 * k], [0.12 * k, 0.68 * k], [0.03 * k, 0.74 * k]], 4, x, y, z, Math.PI / 4);
  m.use(M.gilt);
  m.lathe([[0.04 * k, 0.74 * k], [0.0, 0.88 * k]], 4, x, y, z);
}

// Bridge lamp standard: fluted cast-iron column, a cross bar with two
// hanging bulb lanterns and a crowning lantern.
function bridgeLamp(m, f, x, y, z, mobile) {
  const sides = mobile ? 6 : 8;
  m.use(M.iron);
  m.lathe([[0.26, 0], [0.26, 0.18], [0.18, 0.3], [0.13, 0.5], [0.1, 0.62], [0.09, 2.9], [0.13, 3.0], [0.13, 3.1], [0.08, 3.18]], sides, x, y, z);
  m.use(M.gilt);
  m.lathe([[0.12, 0.55], [0.13, 0.6], [0.11, 0.66]], sides, x, y, z);
  m.use(M.iron);
  m.box(x - 0.85, y + 3.0, z - 0.04, x + 0.85, y + 3.08, z + 0.04);
  for (const d of [-1, 1]) {
    if (!mobile) {
      const sc = [];
      for (let j = 0; j <= 6; j++) {
        const a = (j / 6) * Math.PI * 1.5, r = 0.18 * (1 - j / 12);
        sc.push([x + d * (0.35 - Math.cos(a) * r), y + 2.82 + Math.sin(a) * r, z]);
      }
      f.use(M.iron).tube(sc, 0.022, 3);
    }
    m.use(M.iron);
    m.box(x + d * 0.8 - 0.015, y + 2.78, z - 0.015, x + d * 0.8 + 0.015, y + 3.0, z + 0.015);
    m.use(M.lantern);
    m.ellipsoid(x + d * 0.8, y + 2.6, z, 0.17, 0.2, 0.17, mobile ? 6 : 8, 4);
    m.use(M.iron);
    m.lathe([[0.19, 0], [0.06, 0.1]], mobile ? 6 : 8, x + d * 0.8, y + 2.76, z);
  }
  lantern(m, x, y + 3.18, z, 0.95);
}

// Quay lamp: tall Paris street column with one lantern.
function quayLamp(m, x, z, mobile) {
  const sides = mobile ? 6 : 8;
  m.use(M.iron);
  m.lathe([[0.3, 0], [0.3, 0.28], [0.22, 0.4], [0.16, 0.7], [0.12, 0.85], [0.1, 3.6], [0.14, 3.7], [0.09, 3.85], [0.12, 4.0], [0.04, 4.1]], sides, x, 0, z);
  if (!mobile) {
    m.use(M.gilt);
    m.lathe([[0.15, 0.75], [0.16, 0.8], [0.13, 0.86]], sides, x, 0, z);
  }
  lantern(m, x, 4.1, z, 1.15);
}

// ---------------------------------------------------------------------------
// Sculpture groups: a warrior standing at a horse's head (carved stone).
// Built facing +x at the origin on the plinth top, then placed.
// ---------------------------------------------------------------------------
function plinth(m, f, x, z, mobile) {
  const h = PLINTH / 2;
  m.use(M.lime, 0.06);
  m.box(x - h - 0.3, 0, z - h - 0.3, x + h + 0.3, 0.5, z + h + 0.3, "b");
  m.use(M.limeLight, 0.04);
  m.box(x - h, 0.5, z - h, x + h, 0.75, z + h, "b");
  m.use(M.lime, 0.08);
  m.box(x - h + 0.35, 0.75, z - h + 0.35, x + h - 0.35, 3.5, z + h - 0.35, "b");
  m.use(M.limeLight, 0.04);
  m.box(x - h + 0.1, 3.5, z - h + 0.1, x + h - 0.1, 3.72, z + h - 0.1, "b");
  m.box(x - h + 0.25, 3.72, z - h + 0.25, x + h - 0.25, 3.9, z + h - 0.25, "b");
  if (!mobile) {
    // inscription panel and laurel boss on every face of the die
    f.use(M.limeDark);
    const e = h - 0.35 + 0.02;
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (nx) f.boxC(x + nx * e, 2.15, z, 0.04, 1.6, 2.6);
      else f.boxC(x, 2.15, z + nz * e, 2.6, 1.6, 0.04);
    }
  }
}

// lvl 2 desktop, 1 phone, 0 the distant proxy (WATERLOD)
function statueGroup(m, kind, lvl) {
  const sg = [5, 6, 9][lvl], rg = [3, 4, 6][lvl], ts = [3, 4, 6][lvl];
  m.use(M.statue);
  // horse: barrel, chest, haunch
  m.ellipsoid(0, 1.55, 0, 0.95, 0.42, 0.34, sg, rg);
  m.ellipsoid(0.62, 1.6, 0, 0.46, 0.46, 0.35, sg, rg);
  m.ellipsoid(-0.62, 1.62, 0, 0.46, 0.47, 0.37, sg, rg);
  // neck (arched, head pulled in) and head
  m.tube([[0.82, 1.75, 0], [1.02, 2.15, 0], [1.12, 2.45, 0]], [0.28, 0.21, 0.16], ts);
  m.tube([[1.12, 2.55, 0], [1.35, 2.42, 0], [1.55, 2.2, 0]], [0.15, 0.13, 0.085], ts);
  m.use(M.statueDark);
  m.tube([[0.78, 1.95, 0], [0.95, 2.35, 0], [1.08, 2.6, 0]], [0.08, 0.1, 0.07], 3); // mane
  for (const d of [-1, 1]) m.tube([[1.14, 2.62, d * 0.06], [1.12, 2.78, d * 0.07]], [0.04, 0.01], 3); // ears
  m.use(M.statue);
  // legs: near fore raised and pawing, the rest planted
  const legs = [
    [[0.68, 1.35, 0.18], [0.98, 1.08, 0.2], [0.94, 0.72, 0.2]],
    [[0.68, 1.35, -0.18], [0.72, 0.62, -0.18], [0.74, 0.04, -0.18]],
    [[-0.66, 1.4, 0.19], [-0.82, 0.74, 0.19], [-0.7, 0.04, 0.19]],
    [[-0.66, 1.4, -0.19], [-0.74, 0.74, -0.19], [-0.62, 0.04, -0.19]],
  ];
  for (const L of legs) {
    m.tube(L, [0.14, 0.085, 0.065], ts);
    const e = L[2];
    m.boxC(e[0] + 0.03, e[1] - 0.02, e[2], 0.15, 0.08, 0.13);
  }
  // tail
  m.use(M.statueDark);
  m.tube([[-1.02, 1.78, 0], [-1.24, 1.5, 0], [-1.3, 1.05, 0], [-1.22, 0.75, 0]], [0.1, 0.11, 0.08, 0.04], ts);
  // saddle cloth
  m.use(M.statueDark);
  m.ellipsoid(-0.05, 1.9, 0, 0.42, 0.1, 0.38, sg, 3);

  // warrior on the near side, holding the bridle
  m.use(M.statue);
  const wx = 0.45, wz = 0.78;
  m.tube([[wx - 0.1, 0.04, wz], [wx - 0.12, 0.6, wz], [wx - 0.08, 1.05, wz]], [0.09, 0.08, 0.1], ts);
  m.tube([[wx + 0.2, 0.04, wz + 0.05], [wx + 0.12, 0.6, wz + 0.02], [wx + 0.04, 1.05, wz]], [0.09, 0.08, 0.1], ts);
  m.ellipsoid(wx, 1.42, wz, 0.2, 0.4, 0.24, sg, rg);
  m.ellipsoid(wx + 0.02, 1.94, wz, 0.12, 0.14, 0.12, sg, rg);
  // bridle arm reaching to the horse's head
  m.tube([[wx + 0.05, 1.7, wz - 0.18], [wx + 0.5, 1.95, wz - 0.42], [1.2, 2.3, 0.14]], [0.075, 0.06, 0.05], ts);
  m.use(M.statueDark);
  m.tube([[1.2, 2.3, 0.14], [1.4, 2.32, 0.08]], 0.02, 3); // rein
  m.use(M.statue);
  // other arm down with the warrior's attribute
  m.tube([[wx - 0.05, 1.7, wz + 0.2], [wx - 0.15, 1.35, wz + 0.32], [wx - 0.1, 1.05, wz + 0.36]], [0.075, 0.065, 0.055], ts);
  // cloak falling behind
  m.use(M.statueDark);
  m.face([wx - 0.18, 1.78, wz - 0.2], [wx - 0.18, 1.78, wz + 0.22], [wx - 0.42, 0.55, wz + 0.32], [wx - 0.4, 0.55, wz - 0.3]);
  m.face([wx - 0.18, 1.78, wz + 0.22], [wx - 0.18, 1.78, wz - 0.2], [wx - 0.4, 0.55, wz - 0.3], [wx - 0.42, 0.55, wz + 0.32]);
  m.use(M.statue);
  const sx = wx - 0.12, sy = 1.1, sz = wz + 0.48;
  if (kind === 0) {
    // Gaul: oval shield, winged helmet hint, long hair
    m.ellipsoid(sx, sy, sz, 0.32, 0.5, 0.05, sg, rg);
    m.boxC(wx + 0.02, 2.1, wz - 0.13, 0.06, 0.16, 0.03);
    m.boxC(wx + 0.02, 2.1, wz + 0.13, 0.06, 0.16, 0.03);
  } else if (kind === 1) {
    // Roman: curved rectangular shield, crested helmet
    m.box(sx - 0.28, sy - 0.48, sz - 0.03, sx + 0.28, sy + 0.48, sz + 0.03);
    m.boxC(wx + 0.02, 2.12, wz, 0.3, 0.1, 0.05);
  } else if (kind === 2) {
    // Greek: round shield and high crest
    m.ellipsoid(sx, sy, sz, 0.42, 0.42, 0.05, sg, rg);
    m.tube([[wx - 0.12, 2.05, wz], [wx + 0.02, 2.2, wz], [wx + 0.16, 2.06, wz]], 0.04, 3);
  } else {
    // Arab rider: turban and curved sword
    m.ellipsoid(wx + 0.02, 2.03, wz, 0.15, 0.08, 0.15, sg, 4);
    m.tube([[sx, 1.02, sz - 0.1], [sx + 0.2, 0.6, sz - 0.05], [sx + 0.5, 0.32, sz]], [0.03, 0.025, 0.012], 3);
  }
}

// The carved groups go in twice: full into `near`, a low-poly proxy into
// `far`; the river picks one per chunk by camera distance.
function sculptures(m, f, mobile, near, far) {
  const mtx = new T.Matrix4(), rot = new T.Matrix4();
  for (const st of STATUES) {
    plinth(m, f, st.x, st.z, mobile);
    // the groups face the land, the warrior toward the bridge mouth:
    // world z of the local +z side is cos(face) * scaleZ
    const toward = st.z < BR.z ? 1 : -1;
    const sz = toward * Math.sign(Math.cos(st.face));
    rot.makeRotationY(st.face);
    mtx.makeTranslation(st.x, 3.9, st.z).multiply(rot);
    mtx.multiply(new T.Matrix4().makeScale(1.15, 1.15, 1.15 * sz));
    const flip = sz < 0 ? 1 : -1;
    for (const [g, lvl] of [[near, mobile ? 1 : 2], [far, 0]]) {
      g.transform(mtx);
      // mirrored transforms flip winding; build mirrored groups with a
      // reversed index order so they stay front-facing
      const start = g.i.length;
      statueGroup(g, st.kind, lvl);
      if (flip > 0) for (let i = start; i < g.i.length; i += 3) {
        const t = g.i[i + 1];
        g.i[i + 1] = g.i[i + 2];
        g.i[i + 2] = t;
      }
      g.transform(null);
    }
  }
}

// ---------------------------------------------------------------------------
// Quays: stairs near the bridge, cobbled ramps, sloped revetment beyond
// ---------------------------------------------------------------------------
const RAMPS = {
  "-1": [[14, 26], [-118, -106], [96, 108]],
  "1": [[70, 82], [-150, -138], [120, 132]],
};
const STAIR_REACH = 130;

function stairs(m, side, z0, z1, mobile) {
  const steps = mobile ? 6 : 8, tread = RIVER.ramp / steps, seg = mobile ? 30 : 15;
  const edge = side < 0 ? RIVER.west : RIVER.east;
  for (let k = 0; k < steps; k++) {
    const top = RIVER.bed * ((k + 0.5) / steps);
    const a = edge - side * k * tread, b = edge - side * (k + 1) * tread;
    const x0 = Math.min(a, b), x1 = Math.max(a, b);
    const wet = top < RIVER.surface + 0.5;
    for (let z = z0; z < z1 - 0.01; z += seg) {
      const zb = Math.min(z1, z + seg);
      m.use(wet ? M.limeWet : M.quay, 0.16);
      m.face([x0, top, zb], [x1, top, zb], [x1, top, z], [x0, top, z]);
      const rx = side < 0 ? x1 : x0, rh = top - tread * 0.55;
      if (side < 0) m.face([rx, rh, zb], [rx, rh, z], [rx, top, z], [rx, top, zb]);
      else m.face([rx, rh, z], [rx, rh, zb], [rx, top, zb], [rx, top, z]);
    }
  }
}

function slopeStrip(m, side, z0, z1, step, mat, wetMat) {
  // a sloped surface from the coping down to the bed, split at the waterline
  const edge = side < 0 ? RIVER.west : RIVER.east;
  const xw = edge - side * RIVER.ramp * (RIVER.surface / RIVER.bed), xb = edge - side * RIVER.ramp;
  for (let z = z0; z < z1 - 0.01; z += step) {
    const zb = Math.min(z1, z + step);
    for (const [xa, ya, xc, yc, mm] of [[edge, 0, xw, RIVER.surface, mat], [xw, RIVER.surface, xb, RIVER.bed, wetMat]]) {
      m.use(mm, 0.22);
      if (side < 0) m.face([xa, ya, zb], [xc, yc, zb], [xc, yc, z], [xa, ya, z]);
      else m.face([xc, yc, zb], [xa, ya, zb], [xa, ya, z], [xc, yc, z]);
    }
  }
}

function quays(m, f, mobile) {
  for (const side of [-1, 1]) {
    const edge = side < 0 ? RIVER.west : RIVER.east;
    const zMax = riverZ(edge);
    const ramps = RAMPS[String(side)].slice().sort((a, b) => a[0] - b[0]);
    // break the near-bridge stretch into stairs and ramps; the bridge
    // abutment interrupts both (z 36..60)
    const cuts = [[BR.north - 1.5, BR.south + 1.5], ...ramps];
    cuts.sort((a, b) => a[0] - b[0]);
    let z = BR.z - STAIR_REACH;
    for (const [c0, c1] of cuts) {
      if (c1 < z) continue;
      if (c0 > z) stairs(m, side, z, c0, mobile);
      z = Math.max(z, c1);
    }
    if (z < BR.z + STAIR_REACH) stairs(m, side, z, BR.z + STAIR_REACH, mobile);
    // ramps: cobbles, a darker wet reach
    for (const [r0, r1] of ramps) slopeStrip(m, side, r0, r1, mobile ? 12 : 2, M.cobble, M.cobbleWet);
    // beyond: sloped stone revetment (perré)
    slopeStrip(m, side, -zMax, BR.z - STAIR_REACH, 40, M.quay, M.limeWet);
    slopeStrip(m, side, BR.z + STAIR_REACH, zMax, 40, M.quay, M.limeWet);
    // bridge abutment: wall faces closing the gap under the deck
    m.use(M.lime, 0.1);
    const xa = Math.min(edge, edge - side * RIVER.ramp), xb = Math.max(edge, edge - side * RIVER.ramp);
    m.face([xa, RIVER.bed - 0.4, BR.north - 1.5], [xb, RIVER.bed - 0.4, BR.north - 1.5], [xb, 0, BR.north - 1.5], [xa, 0, BR.north - 1.5]);
    m.face([xb, RIVER.bed - 0.4, BR.south + 1.5], [xa, RIVER.bed - 0.4, BR.south + 1.5], [xa, 0, BR.south + 1.5], [xb, 0, BR.south + 1.5]);
    // coping: long limestone blocks flush with the land
    const cx0 = side < 0 ? edge - 0.7 : edge, cx1 = side < 0 ? edge : edge + 0.7;
    const reach = mobile ? 160 : 260;
    for (let zz = -Math.min(zMax, reach - BR.z); zz < Math.min(zMax, BR.z + reach); zz += 2.4) {
      if (zz > BR.north - 2 && zz < BR.south + 2) continue;
      m.use(M.limeLight, 0.1);
      m.face([cx0, 0.015, zz + 2.36], [cx1, 0.015, zz + 2.36], [cx1, 0.015, zz], [cx0, 0.015, zz]);
    }
    // mooring bollards and rings near the bridge
    const bx = side < 0 ? edge - 1.1 : edge + 1.1;
    const target = f;
    for (let zz = BR.z - 120; zz < BR.z + 120; zz += 12) {
      if (zz > BR.north - 8 && zz < BR.south + 8) continue;
      target.use(M.bollard);
      target.lathe([[0.2, 0], [0.18, 0.4], [0.24, 0.48], [0.16, 0.56], [0, 0.6]], mobile ? 5 : 7, bx, 0, zz);
    }
  }
}

// Pontoons and ticket kiosks for the moored sightseeing boats.
function pontoons(m, f, mobile) {
  for (const b of MOORED) {
    const z0 = b.z - 13, z1 = b.z + 13, x0 = 144.2, x1 = 148.4, yt = RIVER.surface + 0.45;
    m.use(M.pontoon);
    m.box(x0, RIVER.surface - 0.4, z0, x1, yt - 0.08, z1, "b");
    m.use(M.pontoonDeck, 0.1);
    m.box(x0 + 0.05, yt - 0.08, z0 + 0.05, x1 - 0.05, yt, z1 - 0.05, "b");
    // rails on the land side and the ends
    m.use(M.iron);
    for (let z = z0 + 0.5; z <= z1 - 0.5; z += 2.5) m.box(x1 - 0.12, yt, z - 0.03, x1 - 0.06, yt + 1.0, z + 0.03);
    m.box(x1 - 0.12, yt + 0.95, z0 + 0.5, x1 - 0.06, yt + 1.02, z1 - 0.5);
    // fenders on the boat side
    m.use(M.fender);
    for (let z = z0 + 1.5; z < z1; z += 4) m.box(x0 - 0.18, RIVER.surface - 0.1, z - 0.4, x0, yt - 0.05, z + 0.4);
    // gangway up to the coping
    m.use(M.iron);
    const gz = b.z + 6;
    m.face([x1, yt, gz + 0.8], [RIVER.east + 0.6, 0.02, gz + 0.8], [RIVER.east + 0.6, 0.02, gz - 0.8], [x1, yt, gz - 0.8]);
    for (const d of [-0.8, 0.8]) m.tube([[x1, yt + 1.0, gz + d], [RIVER.east + 0.6, 1.0, gz + d]], 0.03, 3);
    // ticket hut on the pontoon: lit windows
    m.use(M.kiosk);
    m.box(x0 + 0.6, yt, b.z - 5, x1 - 0.6, yt + 2.3, b.z - 1.5, "b");
    m.use(M.kioskLit);
    m.box(x0 + 0.55, yt + 0.9, b.z - 4.6, x0 + 0.6, yt + 1.8, b.z - 1.9);
    m.use(M.kiosk);
    m.box(x0 + 0.3, yt + 2.3, b.z - 5.3, x1 - 0.3, yt + 2.45, b.z - 1.2);
    // pontoon lamps
    lantern(f, x1 - 0.1, yt + 1.02, b.z - 9, 0.6);
    lantern(f, x1 - 0.1, yt + 1.02, b.z + 10, 0.6);
    // R26 OBJECTS: boarding furniture, close-range band only. A gilt name
    // band on the hut, a railed gangplank across to the moored boat's side
    // door, a roped queue line, a teak bench and life rings on the rail.
    f.use(M.gilt);
    f.box(x0 + 0.28, yt + 2.05, b.z - 5.25, x0 + 0.32, yt + 2.28, b.z - 1.25);
    const dz = b.z + 1.5, bx = b.x + BOAT.W / 2 - 0.15;
    f.use(M.pontoonDeck, 0.1);
    f.box(bx, yt - 0.06, dz - 0.6, x0, yt, dz + 0.6);
    f.use(M.iron);
    for (const d of [-0.6, 0.6]) {
      f.tube([[bx, yt + 0.95, dz + d], [x0, yt + 0.95, dz + d]], 0.025, 3);
      for (const x of [bx + 0.05, x0 - 0.05]) f.box(x - 0.025, yt, dz + d - 0.025, x + 0.025, yt + 0.95, dz + d + 0.025);
    }
    for (let k = 0; k < 4; k++) {
      const z = b.z - 0.5 + k * 1.6;
      f.use(M.gilt);
      f.box(x0 + 1.15, yt, z - 0.03, x0 + 1.21, yt + 0.95, z + 0.03);
      f.boxC(x0 + 1.18, yt + 0.98, z, 0.1, 0.06, 0.1);
      if (k < 3) {
        f.use(M.rope);
        f.tube([[x0 + 1.18, yt + 0.86, z], [x0 + 1.18, yt + 0.7, z + 0.8], [x0 + 1.18, yt + 0.86, z + 1.6]], 0.022, 3);
      }
    }
    f.use(M.teak, 0.15);
    f.box(x1 - 0.75, yt + 0.42, b.z + 7.4, x1 - 0.3, yt + 0.48, b.z + 9.4);
    f.box(x1 - 0.32, yt + 0.48, b.z + 7.4, x1 - 0.26, yt + 0.95, b.z + 9.4);
    f.use(M.iron);
    for (const z of [b.z + 7.6, b.z + 9.2]) f.box(x1 - 0.7, yt, z - 0.03, x1 - 0.3, yt + 0.42, z + 0.03);
    lifeRing(f, x1 - 0.18, yt + 0.62, b.z - 7, true);
    lifeRing(f, x1 - 0.18, yt + 0.62, b.z + 4.5, true);
  }
}

// ---------------------------------------------------------------------------
// Sightseeing boat: long low hull, fully glazed cabin with arched glass roof,
// open stern deck, raised wheelhouse forward, warm interior with tables and
// passengers. Local frame: +z bow, waterline y = 0.
// ---------------------------------------------------------------------------
const CABIN = [[-2.62, 0.55], [-2.62, 1.6], [-2.35, 2.05], [-1.4, 2.38], [0, 2.48], [1.4, 2.38], [2.35, 2.05], [2.62, 1.6], [2.62, 0.55]];
const CAB_Z0 = -8.8, CAB_Z1 = 7.6;
const HULL = [[-3, -13], [3, -13], [3, 8.5], [2.2, 11.4], [0.9, 12.9], [0, 13.2], [-0.9, 12.9], [-2.2, 11.4], [-3, 8.5]];

function boatSolid(near, mobile) {
  const m = new Mesher();
  // rich: rounded people and finer frames (desktop near boats only)
  const rich = near && !mobile;
  // hull bands
  m.use(M.hullNavy);
  m.prism(HULL, -0.7, 0.18, false);
  m.use(M.hullStripe);
  m.prism(HULL.map(([x, z]) => [x * 1.005, z * 1.002]), 0.18, 0.26, false);
  m.use(M.hullWhite);
  m.prism(HULL, 0.26, 0.55, false);
  m.use(M.deck);
  m.prism(HULL.map(([x, z]) => [x * 0.98, z * 0.99]), 0.4, 0.5, true);
  // gunwale cap
  m.use(M.hullWhite);
  m.prism(HULL.map(([x, z]) => [x * 1.01, z * 1.003]), 0.55, 0.6, false);
  // cabin frame: mullions round the arched section and longitudinal rails
  const ts = rich ? 4 : 3;
  m.use(M.frame);
  const step = near ? 1.65 : 3.3;
  for (let z = CAB_Z0; z <= CAB_Z1 + 0.01; z += step) m.tube(CABIN.map(([x, y]) => [x * 1.005, y, z]), 0.045, ts);
  for (const j of near ? [1, 2, 4, 6, 7] : [1, 4, 7]) m.tube([[CABIN[j][0] * 1.005, CABIN[j][1], CAB_Z0], [CABIN[j][0] * 1.005, CABIN[j][1], CAB_Z1]], 0.04, ts);
  // lit floor (seen through the glass)
  m.use(M.floorLit);
  m.face([-2.55, 0.62, CAB_Z1], [2.55, 0.62, CAB_Z1], [2.55, 0.62, CAB_Z0], [-2.55, 0.62, CAB_Z0]);
  // warm ceiling strip lights along the roof
  m.use(M.deckLamp);
  for (const x of [-1.6, 1.6]) m.box(x - 0.06, 2.24, CAB_Z0 + 0.4, x + 0.06, 2.3, CAB_Z1 - 0.4);
  // tables, lamps and passengers seated along both windows
  const coats = [M.coatDark, M.coatRed, M.coatCamel, M.coatNavy, M.coatCream, M.coatDark];
  const skins = [M.skin, M.skin2, M.skin];
  let n = 0;
  const rowStep = near ? 1.65 : 3.3;
  for (let z = CAB_Z0 + 0.9; z < CAB_Z1 - 0.6; z += rowStep) {
    for (const d of [-1, 1]) {
      const tx = d * 1.85;
      m.use(M.table);
      m.box(tx - 0.4, 1.12, z - 0.45, tx + 0.4, 1.17, z + 0.45, near ? "" : "b");
      if (rich) {
        m.use(M.tableLamp);
        m.boxC(tx, 1.24, z, 0.08, 0.12, 0.08);
      }
      // two people per table facing each other (some seats empty)
      for (const e of near ? [-1, 1] : [1]) {
        n++;
        if (n % 5 === 3) continue;
        const pz = z + e * 0.62, coat = coats[n % coats.length];
        m.use(coat);
        if (rich) m.ellipsoid(tx, 1.25, pz, 0.2, 0.3, 0.16, 6, 4);
        else m.box(tx - 0.2, 0.95, pz - 0.15, tx + 0.2, 1.5, pz + 0.15);
        m.use(skins[n % skins.length]);
        if (rich) m.ellipsoid(tx, 1.7, pz, 0.11, 0.13, 0.11, 6, 4);
        else m.box(tx - 0.1, 1.55, pz - 0.1, tx + 0.1, 1.78, pz + 0.1);
        if (rich && n % 3 === 0) {
          m.use(M.hair);
          m.ellipsoid(tx, 1.78, pz - e * 0.02, 0.115, 0.07, 0.115, 6, 3);
        }
      }
    }
  }
  // open stern deck: railing and a few people standing at it
  m.use(M.frame);
  for (const d of [-1, 1]) m.tube([[d * 2.85, 1.55, CAB_Z0], [d * 2.85, 1.55, -12.4], [d * 1.6, 1.55, -12.85], [0, 1.55, -12.95]], 0.04, 3);
  if (rich) for (let z = -12; z < CAB_Z0; z += 1.2) for (const d of [-1, 1]) m.box(d * 2.85 - 0.025, 0.6, z - 0.025, d * 2.85 + 0.025, 1.55, z + 0.025);
  const standers = [[-2.2, -10.4], [-1.7, -11.6], [2.1, -10.8], [0.6, -12.2], [1.6, -9.6]];
  for (let k = 0; k < (near ? standers.length : 3); k++) {
    const [px, pz] = standers[k];
    m.use(coats[(k + 2) % coats.length]);
    if (rich) {
      m.tube([[px, 0.6, pz], [px, 1.25, pz]], [0.1, 0.12], 4);
      m.ellipsoid(px, 1.48, pz, 0.21, 0.32, 0.17, 6, 4);
    } else m.box(px - 0.2, 0.6, pz - 0.15, px + 0.2, 1.75, pz + 0.15);
    m.use(skins[k % skins.length]);
    if (rich) m.ellipsoid(px, 1.92, pz, 0.11, 0.13, 0.11, 6, 4);
    else m.box(px - 0.1, 1.75, pz - 0.1, px + 0.1, 1.98, pz + 0.1);
  }
  // wheelhouse on the roof, forward
  m.use(M.hullWhite);
  m.box(-1.25, 2.3, 4.6, 1.25, 2.55, 7.2, "b");
  m.box(-1.3, 3.25, 4.5, 1.3, 3.38, 7.3);
  m.use(M.frame);
  for (const [x, z] of [[-1.22, 4.62], [1.22, 4.62], [-1.22, 7.1], [1.22, 7.1]]) m.box(x - 0.04, 2.55, z - 0.04, x + 0.04, 3.25, z + 0.04);
  // R26 OBJECTS: a gilt rubbing strake under the windows, a warm light
  // line along the eaves of the glass canopy and, close up, roof vents,
  // a bow pulpit rail and life rings at the stern.
  m.use(M.hullStripe);
  for (const d of [-1, 1]) m.box(d * 2.64 - 0.03, 0.6, CAB_Z0, d * 2.64 + 0.03, 0.7, CAB_Z1);
  m.use(M.deckLamp);
  for (const d of [-1, 1]) m.box(d * 2.38 - 0.025, 2.0, CAB_Z0 + 0.2, d * 2.38 + 0.025, 2.05, CAB_Z1 - 0.2);
  if (near) {
    m.use(M.frame);
    for (const z of [-6.2, -2.2, 1.8]) m.box(-0.45, 2.44, z - 0.4, 0.45, 2.68, z + 0.4, "b");
    m.use(M.hullWhite);
    for (const d of [-1, 1]) {
      const rail = [[d * 2.85, 1.25, 8.6], [d * 2.1, 1.25, 11.2], [d * 0.85, 1.25, 12.6], [0, 1.25, 12.95]];
      m.tube(rail, 0.035, ts);
      for (const [x, , z] of rail.slice(0, 3)) m.box(x - 0.022, 0.6, z - 0.022, x + 0.022, 1.25, z + 0.022);
    }
    for (const d of [-1, 1]) lifeRing(m, d * 1.4, 1.05, -12.85, false, rich ? 12 : 6);
  }
  // navigation lights: port red, starboard green (on the wheelhouse
  // sides), white masthead and stern lights
  m.use(M.navRed);
  m.box(-1.36, 2.85, 6.6, -1.3, 3.0, 6.9);
  m.use(M.navGreen);
  m.box(1.3, 2.85, 6.6, 1.36, 3.0, 6.9);
  m.use(M.frame);
  m.box(-0.03, 3.38, 6.1, 0.03, 4.4, 6.16);
  m.use(M.navWhite);
  m.boxC(0, 4.45, 6.13, 0.12, 0.12, 0.12);
  m.boxC(0, 1.0, -13.05, 0.14, 0.1, 0.08);
  // deck lamps along the gunwale
  m.use(M.deckLamp);
  const lamps = near ? 9 : 5;
  for (let k = 0; k < lamps; k++) {
    const z = -12 + (k / (lamps - 1)) * 20;
    for (const d of [-1, 1]) m.boxC(d * 2.98, 0.62, z, 0.06, 0.06, 0.1);
  }
  // bow fender and anchor
  m.use(M.fender);
  m.boxC(0, 0.3, 13.1, 0.5, 0.35, 0.3);
  return m.geometry();
}

function boatGlass() {
  const m = new Mesher();
  m.use(M.lime);
  // cabin skin: extruded arch
  for (let j = 0; j + 1 < CABIN.length; j++) {
    const [ax, ay] = CABIN[j], [bx, by] = CABIN[j + 1];
    m.face([ax, ay, CAB_Z1], [bx, by, CAB_Z1], [bx, by, CAB_Z0], [ax, ay, CAB_Z0]);
  }
  // end walls
  for (const [z, s] of [[CAB_Z1, 1], [CAB_Z0, -1]]) {
    const c = m.vert(0, 1.4, z, 0, 0, s);
    const ring = CABIN.map(([x, y]) => m.vert(x, y, z, 0, 0, s));
    for (let j = 0; j + 1 < ring.length; j++) if (s > 0) m.tri(c, ring[j], ring[j + 1]); else m.tri(c, ring[j + 1], ring[j]);
    if (s > 0) m.tri(c, ring[ring.length - 1], ring[0]); else m.tri(c, ring[0], ring[ring.length - 1]);
  }
  // wheelhouse glazing
  m.box(-1.22, 2.55, 4.62, 1.22, 3.25, 7.1, "tb");
  return m.geometry();
}

// ---------------------------------------------------------------------------
// Water
// ---------------------------------------------------------------------------
function waterMaterial(mobile, NL, NR, NB) {
  const lights = [], lightCols = [], rips = [], boats = [];
  for (let i = 0; i < NL; i++) { lights.push(new T.Vector4(0, -100, 0, 1)); lightCols.push(new T.Vector3()); }
  for (let i = 0; i < NR; i++) rips.push(new T.Vector4(0, 0, -100, 0));
  for (let i = 0; i < NB; i++) boats.push(new T.Vector4(0, -9999, 0, 1));
  const u = T.UniformsUtils.merge([T.UniformsLib.fog]);
  Object.assign(u, {
    uTime: { value: 0 },
    uDeep: { value: new T.Color(0x3b4847) },
    uSkyLo: { value: new T.Color(0.3, 0.34, 0.45) },
    uSkyHi: { value: new T.Color(0.06, 0.09, 0.2) },
    uFoamCol: { value: new T.Color(0.6, 0.62, 0.64) },
    uL: { value: lights },
    uLC: { value: lightCols },
    uRip: { value: rips },
    uBoat: { value: boats },
    uDino: { value: new T.Vector4(0, 0, 0, 0) },
    uDir: { value: new T.Vector2(0, -1) },
    uPier: { value: PIERS.map((x) => new T.Vector2(x, BR.z)) },
  });
  return new T.ShaderMaterial({
    uniforms: u,
    defines: {
      NL, NR, NB, NP: PIERS.length, OCT: mobile ? 2 : 4,
      WEST: RIVER.west.toFixed(2), EAST: RIVER.east.toFixed(2),
      WATERLINE: (RIVER.ramp * Math.abs(RIVER.surface / RIVER.bed) + 0.35).toFixed(2),
      BZ: BR.z.toFixed(1), BHALF: ((BR.south - BR.north) / 2).toFixed(1),
      BNORTH: BR.north.toFixed(2), BSOUTH: BR.south.toFixed(2),
      SPANW: SPAN.toFixed(4), PIERW: PIER_W.toFixed(2), CROWN: CROWN_Y.toFixed(3), ARAD: ARAD.toFixed(4),
      NSPAN: (SPANS - 1).toFixed(1),
      BHL: (BOAT.L / 2).toFixed(1), BHW: (BOAT.W / 2).toFixed(1),
    },
    fog: true,
    vertexShader: /* glsl */ `
      varying vec3 vW;
      #include <common>
      #include <fog_pars_vertex>
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uDeep, uSkyLo, uSkyHi, uFoamCol;
      uniform vec4 uL[NL];
      uniform vec3 uLC[NL];
      uniform vec4 uRip[NR];
      uniform vec4 uBoat[NB];
      uniform vec4 uDino;
      uniform vec2 uDir;
      uniform vec2 uPier[NP];
      varying vec3 vW;
      #include <common>
      #include <fog_pars_fragment>

      float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 s = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash2(i), hash2(i + vec2(1, 0)), s.x),
                   mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), s.x), s.y);
      }
      vec2 wave(vec2 p, vec2 d, float k, float a, float sp) {
        return d * (a * k * cos(dot(d, p) * k + uTime * sp));
      }
      float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }

      // Pont d'Iéna arch soffit at x (1e3 over a pier).
      float archY(float x) {
        float u = x - WEST, per = SPANW + PIERW, k = floor(u / per), lx = u - k * per;
        if (k < 0.0 || k > NSPAN || lx > SPANW) return 1e3;
        float c = lx - SPANW * 0.5;
        return CROWN - ARAD + sqrt(max(0.0, ARAD * ARAD - c * c));
      }
      float overBank(vec3 P, vec3 R, float bx) {
        float t = (bx - P.x) / R.x;
        return step(0.0, P.y + R.y * t);
      }
      // Eiffel Tower half width at height y (compressed: 60 m base, 155 m).
      float towerW(float y) { return 30.0 * pow(max(0.0, 1.0 - y / 163.0), 2.7) + 0.7; }

      // Mirror images cast along the rippled ray: the bridge face, the gold
      // tower beyond the east bank, the Palais de Chaillot beyond the west.
      vec4 mirror(vec3 P, vec3 R, out vec3 glowOut) {
        glowOut = vec3(0.0);
        vec4 o = vec4(0.0);
        float zf = cameraPosition.z < BZ ? BNORTH : BSOUTH;
        float sgn = cameraPosition.z < BZ ? 1.0 : -1.0;
        if ((zf - P.z) * sgn > 0.0 && R.z * sgn > 0.0) {
          float t = (zf - P.z) / R.z;
          vec3 h = P + R * t;
          if (t < 200.0 && h.x > WEST && h.x < EAST && h.y < 1.25) {
            float ay = archY(h.x);
            if (h.y > ay) {
              // floodlit limestone, the voussoir ring a touch brighter
              float ring = smoothstep(0.55, 0.0, h.y - ay);
              o = vec4(vec3(0.16, 0.13, 0.09) * (0.75 + 0.35 * ring), 1.0);
              glowOut += vec3(0.06, 0.042, 0.02) * (0.4 + ring);
              if (h.y > 0.0) o.a = 0.8;
            } else {
              o = vec4(vec3(0.02, 0.02, 0.025), 0.9);
              glowOut += vec3(0.08, 0.055, 0.025) * smoothstep(-0.9, 0.0, h.y - ay);
            }
          }
        }
        // the tower: lattice glowing gold, arches open at the base
        if (o.a < 0.5 && R.x > 0.0 && P.x < 245.0) {
          float t = (245.0 - P.x) / R.x;
          vec3 h = P + R * t;
          float dz = abs(h.z - 48.0), w = towerW(h.y);
          if (h.y > 0.0 && h.y < 158.0 && dz < w && overBank(P, R, EAST) > 0.5) {
            float arch = step(h.y, 9.0 * sqrt(max(0.0, 1.0 - pow(dz / max(1.0, w - 12.0), 2.0)))) * step(dz, w - 12.0);
            vec2 lp = vec2(dz, h.y) * 0.45;
            float lat = 0.55 + 0.45 * smoothstep(0.35, 0.0, min(abs(fract(lp.x + lp.y) - 0.5), abs(fract(lp.x - lp.y) - 0.5)));
            float edge = smoothstep(1.6, 0.0, w - dz);
            float deck = exp(-pow(h.y - 9.5, 2.0) * 1.5) + exp(-pow(h.y - 19.0, 2.0) * 2.0) + exp(-pow(h.y - 43.0, 2.0) * 3.0);
            vec3 gold = vec3(1.25, 0.72, 0.26) * (lat * 0.7 + edge * 0.6 + deck * 0.9);
            glowOut += gold * (1.0 - arch) * 0.8;
            glowOut += vec3(1.4, 1.2, 0.9) * exp(-pow(h.y - 156.0, 2.0) * 0.08) * smoothstep(3.0, 0.0, dz);
          }
        }
        // Palais de Chaillot wings: floodlit stone band beyond the west bank
        if (o.a < 0.5 && R.x < 0.0 && P.x > -170.0) {
          float t = (-170.0 - P.x) / R.x;
          vec3 h = P + R * t;
          if (h.z > -95.0 && h.z < 191.0 && abs(h.z - 48.0) > 22.0 && h.y > 6.0 && h.y < 26.0 && overBank(P, R, WEST) > 0.5) {
            float col = smoothstep(0.1, 0.3, abs(fract(h.z / 2.4) - 0.5));
            o = vec4(vec3(0.2, 0.15, 0.09) * (0.6 + 0.4 * col), 0.5);
            glowOut += vec3(0.24, 0.16, 0.07) * (0.5 + 0.5 * col) * smoothstep(26.0, 14.0, h.y);
          }
        }
        return o;
      }

      void main() {
        vec2 p = vW.xz;
        float dist = length(cameraPosition - vW);
        float fine = clamp(1.0 - dist / 160.0, 0.15, 1.0);
        // the Seine runs downstream to +z; light wind chop across it
        vec2 flow = vec2(0.0, -uTime * 0.32);
        // R26 WATER: a long swell runs down the reach under the wind chop.
        // Gusts roughen broad patches (25-40 m) and leave calmer lanes
        // between them that hold the lamp and tower reflections, so the
        // surface never reads as one even texture from the chase camera.
        float gust = 0.4 + 0.95 * vnoise(p * 0.026 + vec2(uTime * 0.03, -uTime * 0.05));
        vec2 swell = wave(p, normalize(vec2(0.08, 1.0)), 0.16, 0.12, 0.55)
                   + wave(p, normalize(vec2(-0.5, 0.85)), 0.27, 0.05, 0.8);
        vec2 gc = vec2(0.0);
        gc += wave(p, normalize(vec2(0.2, 1.0)), 0.5, 0.045, 1.2);
        gc += wave(p, normalize(vec2(-0.7, 0.7)), 0.85, 0.03, 1.6);
        gc += wave(p, normalize(vec2(0.9, -0.35)), 1.4, 0.02, 2.2) * fine;
        #if OCT > 2
        gc += wave(p, normalize(vec2(-0.25, -1.0)), 2.2, 0.011, 3.0) * fine;
        gc += wave(p, normalize(vec2(0.6, 0.8)), 3.3, 0.007, 3.8) * fine;
        #endif
        vec2 q = p * 0.8 + flow;
        float e = 0.15;
        float n0 = vnoise(q), nx = vnoise(q + vec2(e, 0.0)), nz = vnoise(q + vec2(0.0, e));
        gc += vec2(nx - n0, nz - n0) / e * 0.04 * fine;
        #if OCT > 2
        vec2 q2 = p * 3.0 + flow * 1.6;
        float m0 = vnoise(q2), mx = vnoise(q2 + vec2(e, 0.0)), mz = vnoise(q2 + vec2(0.0, e));
        gc += vec2(mx - m0, mz - m0) / e * 0.018 * fine;
        #endif
        vec2 g = vec2(0.0);
        // smooth water in the boats' tracks (their wash flattens the chop)
        float calm = 0.0;

        float foam = 0.0;
        for (int i = 0; i < NR; i++) {
          vec4 r = uRip[i];
          float age = uTime - r.z;
          if (age < 0.0 || age > 4.0) continue;
          vec2 dv = p - r.xy;
          float d = length(dv) + 1e-3;
          float front = 0.4 + age * 2.6;
          float env = exp(-age * 0.9) * exp(-(d - front) * (d - front) * 0.6) * r.w;
          g += (dv / d) * cos((d - front) * 5.0) * env * 0.35;
          foam += env * smoothstep(0.6, 0.0, abs(d - front)) * 0.5 * smoothstep(2.0, 0.0, age);
        }
        // the swimming dinosaur: bow foam and a Kelvin wake
        if (uDino.z > 0.0) {
          vec2 rel = p - uDino.xy;
          float d = length(rel);
          foam += smoothstep(2.6, 1.2, d) * (0.35 + 0.4 * vnoise(p * 3.0 + uTime * 2.0)) * min(1.0, uDino.z);
          float behind = -dot(rel, uDir);
          float lat = abs(rel.x * uDir.y - rel.y * uDir.x);
          float sp = clamp(uDino.w / 6.0, 0.0, 1.0);
          if (behind > 0.0) {
            float arm = abs(lat - behind * 0.36 - 1.0);
            float w = exp(-arm * arm * 1.6) * exp(-behind * 0.09) * sp * smoothstep(0.0, 2.5, behind);
            foam += w * (0.3 + 0.45 * vnoise(p * 2.5 - uDir * uTime * 3.0));
            g += normalize(rel + 1e-3) * w * 0.25 * sin(arm * 6.0 - uTime * 6.0);
            foam += exp(-lat * lat * 0.5) * exp(-behind * 0.25) * sp * 0.3 * smoothstep(0.0, 1.5, behind);
          }
        }
        // sightseeing boats under way: bow wave, Kelvin V and prop wash
        for (int i = 0; i < NB; i++) {
          vec4 b = uBoat[i];
          vec2 rel = p - b.xy;
          if (dot(rel, rel) > 40000.0) continue;
          vec2 hd = b.zw;
          float along = dot(rel, hd);
          float lat = abs(rel.x * hd.y - rel.y * hd.x);
          float behind = -(along + BHL);
          // hull side and bow
          float hull = smoothstep(BHW + 1.6, BHW, lat) * step(-BHL, along) * step(along, BHL + 0.6);
          foam += hull * (0.25 + 0.5 * exp(-pow(along - BHL + 1.0, 2.0) * 0.12)) * (0.4 + 0.6 * vnoise(p * 2.6 + uTime * 1.8));
          if (behind > 0.0 && behind < 190.0) {
            float arm = abs(lat - BHW + 0.5 - behind * 0.354);
            float fade = exp(-behind * 0.018) * smoothstep(0.0, 3.0, behind);
            float w = exp(-arm * arm * 0.35) * fade;
            // R26 WATER: foam streaks follow each arm instead of speckling it
            foam += w * (0.25 + 0.55 * vnoise(vec2(arm * 1.4, behind * 0.45 - uTime * 1.1))) * 0.9;
            g += normalize(rel + 1e-3) * w * 0.3 * sin(arm * 2.5 - uTime * 4.0);
            // transverse waves between the arms
            float inV = step(lat, BHW + behind * 0.354);
            g += hd * inV * fade * 0.12 * sin(behind * 0.9 - uTime * 3.0);
            // churned prop wash down the middle
            foam += exp(-lat * lat * 0.12) * exp(-behind * 0.035) * (0.3 + 0.6 * vnoise(vec2(lat * 1.2, behind * 0.4 - uTime * 1.4))) * 0.8;
            calm += exp(-lat * lat * 0.05) * exp(-behind * 0.012);
          }
        }
        // lapping at the banks and round the bridge piers
        float shore = min(vW.x - (WEST + WATERLINE), (EAST - WATERLINE) - vW.x);
        float lap = 0.5 + 0.5 * sin(uTime * 1.2 + p.y * 0.35);
        foam += smoothstep(0.7, 0.0, shore + lap * 0.25) * (0.3 + 0.45 * vnoise(p * 2.2 + flow * 1.5));
        for (int i = 0; i < NP; i++) {
          vec2 l = p - uPier[i];
          float sd = sdBox(l, vec2(PIERW * 0.5 - 0.6, BHALF + 1.4)) - 0.7;
          foam += smoothstep(0.9, 0.0, sd) * (0.4 + 0.5 * vnoise(p * 2.7 + flow * 2.0));
          // trailing streak downstream (+z)
          float tail = smoothstep(1.0, 0.0, abs(l.x) - 0.4) * smoothstep(BHALF + 22.0, BHALF + 2.5, l.y) * step(BHALF + 2.5, l.y);
          foam += tail * 0.22 * vnoise(vec2(p.x * 3.0, p.y * 0.6 - uTime * 0.9));
        }
        foam = clamp(foam, 0.0, 1.0);
        g += swell + gc * gust * (1.0 - 0.6 * clamp(calm, 0.0, 1.0));

        vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 V = normalize(cameraPosition - vW);
        float cosv = max(dot(N, V), 0.0);
        float fres = 0.02 + 0.98 * pow(1.0 - cosv, 5.0);
        vec3 R = reflect(-V, N);
        vec3 sky = mix(uSkyLo, uSkyHi, smoothstep(0.0, 0.55, R.y));
        float under = 1.0 - smoothstep(BHALF - 1.0, BHALF + 2.0, abs(vW.z - BZ));
        sky *= 1.0 - 0.75 * under;
        vec3 body = uDeep * (0.8 + 0.6 * clamp(uSkyLo / max(0.001, uSkyLo.g + 0.15), 0.0, 1.5));
        // R26 WATER: dark cool water mid-channel, lighter silty water over
        // the shallow sloped edges, a little darker where the gusts roughen.
        float bankD = min(vW.x - WEST, EAST - vW.x);
        body = mix(body * 1.55 + vec3(0.018, 0.016, 0.008), body * vec3(0.62, 0.78, 1.08), smoothstep(2.5, 15.0, bankD));
        body *= 1.08 - 0.16 * gust;
        vec3 col = mix(body, sky, fres);
        vec3 glowR;
        vec3 Rm = reflect(-V, normalize(vec3(-g.x * 0.55, 1.0, -g.y * 0.55)));
        vec4 mir = mirror(vW, Rm, glowR);
        float mk = 0.3 + 0.6 * fres;
        col = mix(col, mir.rgb, mir.a * mk);
        // R26 WATER: lamp and tower light breaks into warm dashes across
        // the line of sight, drifting with the current.
        vec2 vh = normalize(V.xz + vec2(1e-4));
        float brk = smoothstep(0.28, 0.72, vnoise(vec2(dot(p, vh) * 1.3 + uTime * 0.6, dot(p, vec2(-vh.y, vh.x)) * 0.35)));
        glowR *= 0.6 + 0.8 * brk;
        col += glowR * (0.4 + 0.6 * fres) * (1.0 - under * 0.6);
        vec3 spec = vec3(0.0);
        for (int i = 0; i < NL; i++) {
          vec4 L = uL[i];
          vec3 toL = L.xyz - vW;
          float dl = length(toL);
          vec3 ld = toL / dl;
          float s = pow(max(dot(R, ld), 1e-4), max(L.w, 1.0));
          spec += uLC[i] * s * (1.0 / (1.0 + dl * dl * 0.0012));
        }
        col += min(spec * vec3(1.12, 0.95, 0.78) * (0.35 + 1.25 * brk), vec3(0.75)) * (1.0 - under * 0.5);
        col = mix(col, uFoamCol * (0.35 + 0.65 * uSkyLo / max(0.001, uSkyLo.g + 0.1)), foam * 0.85);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

function waterGeometry() {
  const p = [], idx = [];
  const cols = 9;
  for (let c = 0; c <= cols; c++) {
    const x = RIVER.west + ((RIVER.east - RIVER.west) * c) / cols;
    const zm = riverZ(x);
    p.push(x, RIVER.surface, -zm, x, RIVER.surface, zm);
  }
  for (let c = 0; c < cols; c++) {
    const a = c * 2;
    idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

function splashes(mobile) {
  const N = mobile ? 96 : 220;
  const pos = new Float32Array(N * 3).fill(-999);
  const vel = new Float32Array(N * 3);
  const life = new Float32Array(N);
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(pos, 3));
  g.boundingSphere = new T.Sphere(new T.Vector3(105, 0, 0), 600);
  const dot = document.createElement("canvas");
  dot.width = dot.height = 32;
  const c = dot.getContext("2d"), gr = c.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.5, "rgba(230,236,240,0.55)");
  gr.addColorStop(1, "rgba(220,230,235,0)");
  c.fillStyle = gr;
  c.fillRect(0, 0, 32, 32);
  const mat = new T.PointsMaterial({
    size: 0.32, map: new T.CanvasTexture(dot), transparent: true, depthWrite: false,
    color: 0xc9d0d4, sizeAttenuation: true, fog: true,
  });
  const pts = new T.Points(g, mat);
  pts.frustumCulled = false;
  pts.name = "paris-river-splash";
  let next = 0;
  const emit = (x, z, count, power) => {
    for (let k = 0; k < count; k++) {
      const i = next;
      next = (next + 1) % N;
      const a = Math.random() * Math.PI * 2, r = Math.random() * 1.6;
      pos[i * 3] = x + Math.cos(a) * r;
      pos[i * 3 + 1] = RIVER.surface + 0.05;
      pos[i * 3 + 2] = z + Math.sin(a) * r;
      const out = (0.8 + Math.random() * 2.2) * power;
      vel[i * 3] = Math.cos(a) * out;
      vel[i * 3 + 1] = (2.5 + Math.random() * 4.5) * power;
      vel[i * 3 + 2] = Math.sin(a) * out;
      life[i] = 0.7 + Math.random() * 0.8;
    }
  };
  const step = (dt) => {
    let any = false;
    for (let i = 0; i < N; i++) {
      if (life[i] <= 0) continue;
      any = true;
      life[i] -= dt;
      vel[i * 3 + 1] -= 9.8 * dt;
      pos[i * 3] += vel[i * 3] * dt;
      pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      if (life[i] <= 0 || pos[i * 3 + 1] < RIVER.surface - 0.05) {
        life[i] = 0;
        pos[i * 3 + 1] = -999;
      }
    }
    if (any || pts.visible) g.attributes.position.needsUpdate = true;
    pts.visible = any;
  };
  return { pts, emit, step };
}

// Position and heading on a boat loop at distance s.
function loopAt(loop, s, out) {
  const straight = loop.b - loop.a, arc = Math.PI * TURN_R, L = 2 * straight + 2 * arc;
  s = ((s % L) + L) % L;
  if (s < straight) {
    out.x = LANE_W; out.z = loop.a + s; out.hx = 0; out.hz = 1;
  } else if ((s -= straight) < arc) {
    const t = s / TURN_R;
    out.x = LANE_C - Math.cos(t) * TURN_R; out.z = loop.b + Math.sin(t) * TURN_R;
    out.hx = Math.sin(t); out.hz = Math.cos(t);
  } else if ((s -= arc) < straight) {
    out.x = LANE_E; out.z = loop.b - s; out.hx = 0; out.hz = -1;
  } else {
    const t = (s - straight) / TURN_R;
    out.x = LANE_C + Math.cos(t) * TURN_R; out.z = loop.a - Math.sin(t) * TURN_R;
    out.hx = -Math.sin(t); out.hz = -Math.cos(t);
  }
  return L;
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// WATERLOD: the static river mesh is one draw, but its triangles are bucketed
// by tier and by the CELL x CELL square holding their centroid. Before each
// draw the buckets inside the view frustum and inside their tier's distance
// band (measured to the cell centre) are packed into the drawn index buffer,
// so nothing behind the camera and no far minor fixture costs indices.
// parts: [[mesher, minD, maxD], ...]
// ---------------------------------------------------------------------------
const CELL = 24;
function chunkedMesh(parts, mat) {
  const all = new Mesher(), buckets = new Map();
  for (let t = 0; t < parts.length; t++) {
    const src = parts[t][0], base = all.p.length / 3;
    all.append(src);
    const P = all.p, I = src.i;
    for (let k = 0; k < I.length; k += 3) {
      const a = I[k] + base, b = I[k + 1] + base, c = I[k + 2] + base;
      const cx = Math.floor((P[a * 3] + P[b * 3] + P[c * 3]) / 3 / CELL);
      const cz = Math.floor((P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2]) / 3 / CELL);
      const key = t * 1e6 + (cx + 500) * 1000 + cz + 500;
      let bk = buckets.get(key);
      if (!bk) buckets.set(key, (bk = { key, t, cx, cz, tris: [] }));
      bk.tris.push(a, b, c);
    }
  }
  const chunks = [], master = [];
  for (const bk of [...buckets.values()].sort((a, b) => a.key - b.key)) {
    const box = new T.Box3(), v = new T.Vector3();
    for (const i of bk.tris) box.expandByPoint(v.fromArray(all.p, i * 3));
    box.expandByScalar(1);
    const [, minD, maxD] = parts[bk.t];
    chunks.push({ start: master.length, count: bk.tris.length, minD, maxD, ax: (bk.cx + 0.5) * CELL, az: (bk.cz + 0.5) * CELL, box });
    for (const i of bk.tris) master.push(i);
  }
  all.i = master;
  const geo = all.geometry(), idx = geo.index;
  idx.setUsage(T.DynamicDrawUsage);
  const full = idx.array.slice();
  const mesh = new T.Mesh(geo, mat);
  const frustum = new T.Frustum(), pm = new T.Matrix4(), cp = new T.Vector3();
  const sel = new Int32Array(chunks.length);
  let selN = -1;
  mesh.onBeforeRender = (r, s, cam) => {
    pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    frustum.setFromProjectionMatrix(pm);
    cp.setFromMatrixPosition(cam.matrixWorld);
    let n = 0, changed = false;
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i], d = Math.hypot(c.ax - cp.x, c.az - cp.z);
      if (d < c.minD || d >= c.maxD || !frustum.intersectsBox(c.box)) continue;
      if (sel[n] !== i) changed = true;
      sel[n++] = i;
    }
    if (!changed && n === selN) return;
    selN = n;
    let w = 0, s0 = -1, s1 = -1;
    const flush = () => {
      if (s0 < 0) return;
      idx.array.set(full.subarray(s0, s1), w);
      w += s1 - s0;
    };
    for (let j = 0; j < n; j++) {
      const c = chunks[sel[j]];
      if (c.start === s1) s1 += c.count;
      else {
        flush();
        s0 = c.start;
        s1 = c.start + c.count;
      }
    }
    flush();
    geo.setDrawRange(0, w);
    if (w > 0) {
      idx.clearUpdateRanges();
      idx.addUpdateRange(0, w);
      idx.needsUpdate = true;
    }
  };
  return { mesh, chunks, full: full.length };
}

export function buildRiver(scene, mobile = false) {
  const group = new T.Group();
  group.name = "paris-river";
  const glow = { value: 1 };
  const mat = vertexMaterial(glow);

  const m = new Mesher();
  const fine = new Mesher(), lamps = new Mesher(), statueNear = new Mesher(), statueFar = new Mesher();
  bridge(m, fine, mobile);
  sculptures(m, fine, mobile, statueNear, statueFar);
  pontoons(m, fine, mobile);
  quays(m, fine, mobile);
  // lamps on the low quays and the upper quay edge
  const glints = [];
  for (const x of lampXs())
    for (const z of [BR.north - 0.3, BR.south + 0.3]) glints.push({ p: [x, 4.9, z], c: [1.1, 0.72, 0.34], w: 1300 });
  const reach = mobile ? 120 : 220, lampStep = mobile ? 33 : 22;
  for (const x of [RIVER.west - 2.2, RIVER.east + 2.2]) {
    for (let z = BR.z - 24; z > BR.z - reach; z -= lampStep) {
      quayLamp(lamps, x, z, mobile);
      glints.push({ p: [x, 4.7, z], c: [0.95, 0.7, 0.4], w: 1100 });
    }
    for (let z = BR.z + 24; z < BR.z + reach; z += lampStep) {
      quayLamp(lamps, x, z, mobile);
      glints.push({ p: [x, 4.7, z], c: [0.95, 0.7, 0.4], w: 1100 });
    }
  }
  // distance bands (camera to cell centre): fine carving and pontoon
  // fittings close up, quay lamps to mid range, statue proxies beyond
  const FINE_D = mobile ? 60 : 95, LAMP_D = mobile ? 110 : 160, STATUE_D = mobile ? 55 : 85;
  const chunked = chunkedMesh([
    [m, 0, Infinity],
    [lamps, 0, LAMP_D],
    [fine, 0, FINE_D],
    [statueNear, 0, STATUE_D],
    [statueFar, STATUE_D, Infinity],
  ], mat);
  const staticMesh = chunked.mesh;
  const fullCount = m.i.length + lamps.i.length + fine.i.length + statueNear.i.length, coarseCount = m.i.length + statueFar.i.length;
  staticMesh.name = "paris-river-static";
  staticMesh.receiveShadow = true;
  staticMesh.matrixAutoUpdate = false;
  group.add(staticMesh);

  // water
  const NL = mobile ? 10 : 20, NR = mobile ? 8 : 16, NB = 4;
  const wmat = waterMaterial(mobile, NL, NR, NB);
  const water = new T.Mesh(waterGeometry(), wmat);
  water.name = "paris-river-water";
  water.matrixAutoUpdate = false;
  group.add(water);

  // boats: near (full interior) and far instanced solids, one glass draw
  const MOVING = 4, BOATS = MOVING + MOORED.length;
  const nearBoats = new T.InstancedMesh(boatSolid(true, mobile), mat, BOATS);
  const farBoats = new T.InstancedMesh(boatSolid(false, mobile), mat, BOATS);
  const glassMat = new T.MeshStandardMaterial({
    color: 0x7f9fb8, transparent: true, opacity: 0.26, roughness: 0.06, metalness: 0.7,
    emissive: 0x3a2610, emissiveIntensity: 0.35, depthWrite: false, side: T.DoubleSide,
  });
  const glass = new T.InstancedMesh(boatGlass(), glassMat, BOATS);
  glass.renderOrder = 2;
  for (const [im, name] of [[nearBoats, "paris-river-boats-near"], [farBoats, "paris-river-boats-far"], [glass, "paris-river-boat-glass"]]) {
    im.name = name;
    im.instanceMatrix.setUsage(T.DynamicDrawUsage);
    im.frustumCulled = false;
    group.add(im);
  }
  const NEAR_SQ = (mobile ? 45 : 70) ** 2, NEAR_MAX = mobile ? 1 : 3;
  const GLASS_SQ = (mobile ? 90 : 130) ** 2;
  const boatFrustum = new T.Frustum(), boatPm = new T.Matrix4(), boatSphere = new T.Sphere(new T.Vector3(), 18);
  const boatD2 = new Float32Array(MOVING + MOORED.length), boatM = Array.from(boatD2, () => new T.Matrix4());

  const splash = splashes(mobile);
  group.add(splash.pts);
  scene.add(group);

  // footprints: the four sculpture plinths
  const footprints = STATUES.map(({ x, z }) => {
    const h = PLINTH / 2 + 0.3;
    return prepare([x - h, z - h, x + h, z - h, x + h, z + h, x - h, z + h], { h: 7.5 });
  });

  // ---- per-frame state ----
  const u = wmat.uniforms;
  let time = 0, ripNext = 0, ripClock = 0;
  let lastX = null, lastZ = null, lastDepth = 0, speed = 0;
  const dir = new T.Vector2(0, -1);
  const fogCol = new T.Color();
  const order = glints.map((_, i) => i);
  let sortClock = 0;
  const BOAT_SPEED = 4.6;
  const boatState = Array.from({ length: MOVING }, (_, i) => ({
    loop: LOOPS[i % 2], s0: i < 2 ? 0 : 340 + i * 37, x: 0, z: 0, hx: 0, hz: 1,
  }));
  const mtx = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(0, 0, 0, "YXZ"), pos = new T.Vector3(), one = new T.Vector3(1, 1, 1);
  const camPos = new T.Vector3();
  const BOAT_SLOTS = Math.min(MOVING, NL >> 1);

  const addRipple = (x, z, amp) => {
    u.uRip.value[ripNext].set(x, z, time, amp);
    ripNext = (ripNext + 1) % NR;
  };

  function placeBoats(cam) {
    const cull = !!cam?.isCamera;
    if (cull) {
      cam.updateMatrixWorld(); // this frame's pose, not last frame's
      camPos.setFromMatrixPosition(cam.matrixWorld);
      boatPm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      boatFrustum.setFromProjectionMatrix(boatPm);
    }
    let g = 0;
    for (let i = 0; i < BOATS; i++) {
      let x, z, yaw, roll = 0;
      if (i < MOVING) {
        const b = boatState[i];
        loopAt(b.loop, b.s0 + time * BOAT_SPEED, b);
        x = b.x; z = b.z;
        yaw = Math.atan2(b.hx, b.hz);
        roll = b.hx !== 0 && b.hz !== 0 && Math.abs(b.hx) < 0.999 ? 0.03 * Math.sign(b.hz * (b.loop.b - b.z)) : 0;
        u.uBoat.value[i].set(x, z, b.hx, b.hz);
      } else {
        const mb = MOORED[i - MOVING];
        x = mb.x; z = mb.z; yaw = Math.PI; // bow upstream
      }
      const bob = Math.sin(time * 1.1 + i * 1.7) * 0.05;
      e.set(Math.sin(time * 0.8 + i) * 0.006, yaw, roll + Math.sin(time * 0.9 + i * 2.3) * 0.01);
      q.setFromEuler(e);
      pos.set(x, RIVER.surface + bob, z);
      mtx.compose(pos, q, one);
      // boats outside the view (behind the camera) are not drawn at all
      boatSphere.center.set(x, RIVER.surface + 1.5, z);
      boatD2[i] = cull && !boatFrustum.intersectsSphere(boatSphere) ? -1 : (x - camPos.x) ** 2 + (z - camPos.z) ** 2;
      boatM[i].copy(mtx);
      // the faint glass tint only reads close up; far boats skip that draw
      if (boatD2[i] >= 0 && boatD2[i] < GLASS_SQ) glass.setMatrixAt(g++, mtx);
    }
    // the nearest visible boats (inside NEAR_SQ) get the full interior
    let n = 0, f = 0;
    for (let k = 0; k < NEAR_MAX; k++) {
      let best = -1;
      for (let i = 0; i < BOATS; i++) if (boatD2[i] >= 0 && boatD2[i] < NEAR_SQ && (best < 0 || boatD2[i] < boatD2[best])) best = i;
      if (best < 0) break;
      nearBoats.setMatrixAt(n++, boatM[best]);
      boatD2[best] = -1;
    }
    for (let i = 0; i < BOATS; i++) if (boatD2[i] >= 0) farBoats.setMatrixAt(f++, boatM[i]);
    nearBoats.count = n;
    farBoats.count = f;
    glass.count = g;
    nearBoats.visible = n > 0;
    farBoats.visible = f > 0;
    glass.visible = g > 0;
    nearBoats.instanceMatrix.needsUpdate = true;
    farBoats.instanceMatrix.needsUpdate = true;
    glass.instanceMatrix.needsUpdate = true;
    // each moving boat lays its warm cabin light on the water
    for (let i = 0; i < BOAT_SLOTS; i++) {
      const b = boatState[i];
      u.uL.value[i].set(b.x, RIVER.surface + 1.8, b.z, 420);
      u.uLC.value[i].set(0.5, 0.33, 0.16);
    }
  }

  function update(dt, camera, dino) {
    dt = Math.min(0.1, Math.max(0, dt ?? 0));
    time += dt;
    u.uTime.value = time;
    if (scene.fog) fogCol.copy(scene.fog.color);
    else fogCol.setRGB(0.22, 0.27, 0.4);
    u.uSkyLo.value.copy(fogCol).multiplyScalar(1.2);
    u.uSkyHi.value.copy(fogCol).multiplyScalar(0.42);

    placeBoats(camera);

    const dx = dino?.x ?? 0, dz = dino?.z ?? 0, depth = Math.max(0, dino?.swimDepth ?? 0);
    if (lastX !== null && dt > 0) {
      const mx = dx - lastX, mz = dz - lastZ, d = Math.hypot(mx, mz);
      speed += (d / dt - speed) * Math.min(1, dt * 6);
      if (d > 1e-3) dir.set(mx / d, mz / d);
    }
    const inWater = depth > 0.05 && dx > RIVER.west && dx < RIVER.east;
    u.uDino.value.set(dx, dz, inWater ? depth : 0, speed);
    u.uDir.value.copy(dir);
    if (inWater) {
      ripClock -= dt;
      if (ripClock <= 0) {
        ripClock = speed > 1 ? 0.28 : 0.7;
        addRipple(dx, dz, Math.min(1, 0.25 + speed / 8));
      }
      if (speed > 3 && Math.random() < dt * 6) splash.emit(dx + dir.x * 1.5, dz + dir.y * 1.5, 3, 0.6);
    }
    if (lastX !== null) {
      const enter = depth > 0.05 && lastDepth <= 0.05, leave = depth <= 0.05 && lastDepth > 0.05;
      if ((enter || leave) && dx > RIVER.west && dx < RIVER.east) {
        splash.emit(dx, dz, mobile ? 30 : 60, enter ? 1 : 0.7);
        addRipple(dx, dz, 1);
      } else if (depth - lastDepth > 0.6) {
        splash.emit(dx, dz, 24, 0.8);
        addRipple(dx, dz, 0.8);
      }
    }
    lastX = dx;
    lastZ = dz;
    lastDepth = depth;
    splash.step(dt);

    // nearest lamp glints to the camera feed the remaining water slots
    sortClock -= dt;
    if (sortClock <= 0) {
      sortClock = 0.5;
      const cx = camPos.x, cz = camPos.z;
      order.sort((a, b) => {
        const pa = glints[a].p, pb = glints[b].p;
        return (pa[0] - cx) ** 2 + (pa[2] - cz) ** 2 - ((pb[0] - cx) ** 2 + (pb[2] - cz) ** 2);
      });
      for (let i = BOAT_SLOTS; i < NL; i++) {
        const gl = glints[order[i - BOAT_SLOTS]];
        if (!gl) {
          u.uL.value[i].set(0, -100, 0, 1);
          u.uLC.value[i].set(0, 0, 0);
          continue;
        }
        u.uL.value[i].set(gl.p[0], gl.p[1], gl.p[2], gl.w);
        u.uLC.value[i].set(gl.c[0], gl.c[1], gl.c[2]);
      }
    }
  }
  camPos.set(10, 6, 10);
  update(0, null, { x: 10, z: 10, swimDepth: 0 });

  const stats = {
    staticIndices: fullCount,
    staticCoarse: coarseCount,
    staticChunks: chunked.chunks.length,
    boatNear: nearBoats.geometry.index.count,
    boatFar: farBoats.geometry.index.count,
    boatGlass: glass.geometry.index.count,
  };
  return { footprints, update, group, stats };
}
