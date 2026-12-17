import * as T from "three";
import { buildSteps } from "./london-steps.js"; // DC36: the bridge-end stairs (STEPS lane)
import { shadowProxy } from "./shadow-proxy.js";
import { prepare } from "./footprint.js";
import { attachFestivalHall, attachCountyHall } from "./london-city.js"; // DC42 / R26: the halls' footprints and stages

// LONDON29 BANK: the east bank of the Thames from Westminster Bridge north to
// the Southbank Centre: County Hall (Ralph Knott, 1911-22) with its river
// crescent, the Queen's Walk, and the Southbank Centre Winter Market.
// Sources and what was taken from each are in review/london-BANK.md.
//
// Contract frame: x east, z south, metres compressed, land y = 0. The river
// runs x 60..150, so this bank starts at x = 150. Westminster Bridge deck is
// z 36..60 and stays clear. The London Eye (RIVER) hub is (153, 41, -45),
// radius 39 in the y-z plane, so the walk x 150..177, z -96..4 is kept free
// of anything taller than the paving for its boarding area and legs.
//
// Everything is merged into a handful of meshes by material (stone, roof,
// glass, lights, timber, paving, railing, lettering), so the whole bank costs
// about eight draw calls plus two in the shadow pass. Geometry only, no image
// files: the few textures are drawn on small canvases at start-up.

// ---------------------------------------------------------------------------
// Layout (game metres)
// ---------------------------------------------------------------------------
const RIVER_EDGE = 150;
const FRONT = 177; // County Hall wing facades
const BACK = 255;
const SOUTH = 28; // end facing Westminster Bridge Road (bridge edge z = 36)
const NORTH = -84;
// The crescent: a circular arc concave toward the river. Chord 28 m between
// the pavilions, 10 m deep (OSM outline: 55 m chord, 20 m deep, compressed).
const CZ = -30,
  CHORD = 14, // half chord
  SAG = 10,
  CR = (CHORD * CHORD + SAG * SAG) / (2 * SAG), // 14.8
  CX = FRONT + SAG - CR, // arc centre x (172.2); the arc runs east of it
  CTH = Math.asin(CHORD / CR);
const PAV = 8; // pavilion width either side of the crescent
const PAV_S = [CZ + CHORD, CZ + CHORD + PAV]; // -16..-8
const PAV_N = [CZ - CHORD - PAV, CZ - CHORD]; // -52..-44
// Heights. Wings: rusticated base to 7, three storeys, cornice at 19..20.6,
// green-dormered mansard to 28.5. Crescent: giant Ionic order 6.5..19.5,
// entablature, attic with oculi and lettering, balustrade at 26.4, then the
// great tiled roof to 36 and the copper turret to about 54.
const BASE_TOP = 7,
  WING_CORNICE = 19,
  WING_EAVE = 20.6,
  MANSARD_TOP = 28.5;
const POD = 6.5,
  COL_TOP = 19.5,
  ENT_TOP = 21.6,
  ATTIC_TOP = 25.2,
  PARAPET = 26.4,
  RIDGE = 36;
// Eye boarding zone on the walk.
const EYE_Z0 = -96,
  EYE_Z1 = 4;
// Ramp gap for the dinosaur's river entry north of the bridge.
const RAMP_Z0 = 8,
  RAMP_Z1 = 35;
// Southbank Centre Winter Market (z north = negative).
const MARKET_Z0 = -156,
  MARKET_Z1 = -252;
const ROW_A = 157.4, // west row back wall; faces east
  ROW_B = 168.6, // east row back wall; faces west
  CHALET_D = 2.6;
// Royal Festival Hall river block behind the market.
// Past this distance from the market's middle its goods, people and stall
// interiors are not drawn (they are under a few pixels there).
const MARKET_C = [163, (MARKET_Z0 + MARKET_Z1) / 2],
  MARKET_NEAR = 115;
const RFH = { x0: 192, x1: 246, z0: -238, z1: -176 };

/** Obstacles for movement, as closed [x, z] outlines (counter-clockwise from
 * above is not assumed). Pure data so other modules can import it without
 * building anything. */
export const BANK_FOOTPRINTS = (() => {
  const hall = [
    [FRONT, SOUTH],
    [BACK, SOUTH],
    [BACK, NORTH],
    [FRONT, NORTH],
    [FRONT, PAV_N[0]],
    [FRONT - 1.2, PAV_N[0]],
    [FRONT - 1.2, PAV_N[1]],
  ];
  // the crescent podium face, north to south
  for (let i = 0; i <= 12; i++) {
    const a = -CTH + (2 * CTH * i) / 12;
    hall.push([CX + CR * Math.cos(a), CZ + CR * Math.sin(a)]);
  }
  hall.push([FRONT - 1.2, PAV_S[0]], [FRONT - 1.2, PAV_S[1]], [FRONT, PAV_S[1]]);
  const out = [{ name: "County Hall", points: hall }];
  for (const c of chaletLayout()) {
    const hx = CHALET_D / 2,
      hz = c.w / 2,
      cx = c.x + c.face * hx;
    out.push({
      name: "chalet",
      points: [
        [cx - hx, c.z - hz],
        [cx + hx, c.z - hz],
        [cx + hx, c.z + hz],
        [cx - hx, c.z + hz],
      ],
    });
  }
  out.push({
    name: "Royal Festival Hall",
    points: [
      [RFH.x0, RFH.z0],
      [RFH.x1, RFH.z0],
      [RFH.x1, RFH.z1],
      [RFH.x0, RFH.z1],
    ],
  });
  return out;
})();

function chaletLayout() {
  // Two facing rows along the walk with a lit lane between them, broken by
  // two crossings; bars are double width.
  const rows = [],
    gaps = [-185, -222];
  for (const [x, face] of [
    [ROW_A, 1],
    [ROW_B, -1],
  ]) {
    let z = MARKET_Z0 - 2,
      i = 0;
    while (z > MARKET_Z1 + 3) {
      const bar = (i + (face > 0 ? 0 : 2)) % 6 === 3;
      const w = bar ? 6.2 : 3.4;
      const zc = z - w / 2;
      if (gaps.some((g) => Math.abs(zc - g) < w / 2 + 2.5)) {
        z -= 2.2;
        continue;
      }
      rows.push({ x, z: zc, w, face, bar, i });
      z -= w + 0.5;
      i++;
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Geometry accumulator: one per material, everything appended into flat
// arrays with world-space UVs, then turned into a single BufferGeometry.
// ---------------------------------------------------------------------------
class Acc {
  constructor(uvScale, fixed = null) {
    this.p = [];
    this.n = [];
    this.c = [];
    this.uv = [];
    this.i = [];
    this.s = 1 / uvScale;
    // Window buckets sample a sash texture: windows set uvFn for their own
    // 0..1 square, everything else lands on a plain pane texel.
    this.fixed = fixed;
    this.uvFn = null;
  }
  get count() {
    return this.p.length / 3;
  }
  vert(x, y, z, nx, ny, nz, col) {
    this.p.push(x, y, z);
    this.n.push(nx, ny, nz);
    this.c.push(col[0], col[1], col[2]);
    const ax = Math.abs(nx),
      ay = Math.abs(ny),
      az = Math.abs(nz),
      s = this.s;
    if (this.uvFn) this.uv.push(...this.uvFn(x, y, z));
    else if (this.fixed) this.uv.push(this.fixed[0], this.fixed[1]);
    else if (ay >= ax && ay >= az) this.uv.push(x * s, z * s);
    else if (ax >= az) this.uv.push(z * s, y * s);
    else this.uv.push(x * s, y * s);
  }
  /** Append a three.js geometry transformed by m. */
  geo(g, m, col) {
    const pos = g.attributes.position,
      nor = g.attributes.normal,
      base = this.count,
      nm = new T.Matrix3().getNormalMatrix(m),
      v = new T.Vector3(),
      w = new T.Vector3();
    for (let k = 0; k < pos.count; k++) {
      v.fromBufferAttribute(pos, k).applyMatrix4(m);
      w.fromBufferAttribute(nor, k).applyMatrix3(nm).normalize();
      this.vert(v.x, v.y, v.z, w.x, w.y, w.z, col);
    }
    if (g.index) for (const k of g.index.array) this.i.push(base + k);
    else for (let k = 0; k < pos.count; k++) this.i.push(base + k);
  }
  /** Flat quad, corners counter-clockwise seen from the front. */
  quad(a, b, c, d, col) {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1],
      ny = e1[2] * e2[0] - e1[0] * e2[2],
      nz = e1[0] * e2[1] - e1[1] * e2[0];
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    const base = this.count;
    for (const q of [a, b, c, d]) this.vert(q[0], q[1], q[2], nx, ny, nz, col);
    this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  tri(a, b, c, col) {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1],
      ny = e1[2] * e2[0] - e1[0] * e2[2],
      nz = e1[0] * e2[1] - e1[1] * e2[0];
    const l = Math.hypot(nx, ny, nz) || 1;
    const base = this.count;
    for (const q of [a, b, c]) this.vert(q[0], q[1], q[2], nx / l, ny / l, nz / l, col);
    this.i.push(base, base + 1, base + 2);
  }
  build() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(this.c, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.count > 65535 ? new T.Uint32BufferAttribute(this.i, 1) : new T.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

// Shared primitives (unit sized, transformed on append).
const BOX = new T.BoxGeometry(1, 1, 1);
const cylCache = new Map();
function cyl(segs, open = false, top = 1) {
  const k = `${segs}|${open}|${top}`;
  if (!cylCache.has(k)) cylCache.set(k, new T.CylinderGeometry(top, 1, 1, segs, 1, open));
  return cylCache.get(k);
}
const SPH = [new T.SphereGeometry(1, 8, 6), new T.SphereGeometry(1, 5, 3)];
const OCT = new T.OctahedronGeometry(1, 0).toNonIndexed();
const M = new T.Matrix4(),
  Q = new T.Quaternion(),
  V = new T.Vector3(),
  S = new T.Vector3(),
  E = new T.Euler();

function box(acc, x, y, z, sx, sy, sz, col, ry = 0, rx = 0, rz = 0) {
  E.set(rx, ry, rz);
  M.compose(V.set(x, y, z), Q.setFromEuler(E), S.set(sx, sy, sz));
  acc.geo(BOX, M, col);
}
/** Vertical cylinder from y0 to y1. */
function post(acc, x, y0, z, r, y1, col, segs = 8, topR = 1, cap = false) {
  M.compose(V.set(x, (y0 + y1) / 2, z), Q.identity(), S.set(r, y1 - y0, r));
  acc.geo(cyl(segs, !cap, topR), M, col);
}
/** Cylinder between two points. */
const UP = new T.Vector3(0, 1, 0),
  DIR = new T.Vector3();
function limb(acc, a, b, r0, r1, col, segs = 6) {
  DIR.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = DIR.length();
  DIR.divideScalar(len);
  Q.setFromUnitVectors(UP, DIR);
  M.compose(V.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), Q, S.set(r0, len, r0));
  acc.geo(cyl(segs, true, r1 / r0), M, col);
}
function ball(acc, x, y, z, r, col, lo = 0) {
  M.compose(V.set(x, y, z), Q.identity(), S.set(r, r, r));
  acc.geo(SPH[lo], M, col);
}
function bulb(acc, x, y, z, r, col) {
  // Point sprites: acc is a points list; r is the sprite size in metres.
  acc.push(x, y, z, col[0], col[1], col[2], r);
}

// A facade frame: origin on the wall plane, n the outward normal (unit, in
// x-z), t the direction of increasing u along the wall (t = up x n).
function frame(ox, oz, nx, nz) {
  return { ox, oz, nx, nz, tx: nz, tz: -nx };
}
const fp = (f, u, y, d) => [f.ox + f.tx * u + f.nx * d, y, f.oz + f.tz * u + f.nz * d];
/** Box in a facade frame spanning u0..u1, y0..y1 and d0..d1 out of the wall. */
function fbox(acc, f, u0, u1, y0, y1, d0, d1, col) {
  const c = fp(f, (u0 + u1) / 2, (y0 + y1) / 2, (d0 + d1) / 2);
  box(acc, c[0], c[1], c[2], u1 - u0, y1 - y0, d1 - d0, col, Math.atan2(f.tx, f.tz) - Math.PI / 2);
}
/** Quad on the frame's front, d out of the wall. */
function fquad(acc, f, u0, u1, y0, y1, d, col) {
  acc.quad(fp(f, u0, y0, d), fp(f, u1, y0, d), fp(f, u1, y1, d), fp(f, u0, y1, d), col);
}
/** Arch-headed quad fan on the frame front (semicircle on top of a rectangle). */
function farch(acc, f, u0, u1, y0, ySpring, d, col, segs = 8) {
  fquad(acc, f, u0, u1, y0, ySpring, d, col);
  const cu = (u0 + u1) / 2,
    r = (u1 - u0) / 2,
    c = fp(f, cu, ySpring, d);
  for (let k = 0; k < segs; k++) {
    const a0 = (Math.PI * k) / segs,
      a1 = (Math.PI * (k + 1)) / segs;
    acc.tri(c, fp(f, cu + r * Math.cos(a0), ySpring + r * Math.sin(a0), d), fp(f, cu + r * Math.cos(a1), ySpring + r * Math.sin(a1), d), col);
  }
}

/** Thick ring sector around (CX, CZ): angles a0..a1 (x = cos, z = sin),
 * radii r0 (river side) .. r1, heights y0..y1. Faces as asked. */
function ring(acc, r0, r1, y0, y1, a0, a1, segs, col, faces = "iotb") {
  const P = (r, a, y) => [CX + r * Math.cos(a), y, CZ + r * Math.sin(a)];
  for (let k = 0; k < segs; k++) {
    const p = a0 + ((a1 - a0) * k) / segs,
      q = a0 + ((a1 - a0) * (k + 1)) / segs;
    if (faces.includes("i")) acc.quad(P(r0, q, y0), P(r0, p, y0), P(r0, p, y1), P(r0, q, y1), col);
    if (faces.includes("o")) acc.quad(P(r1, p, y0), P(r1, q, y0), P(r1, q, y1), P(r1, p, y1), col);
    if (faces.includes("t")) acc.quad(P(r0, p, y1), P(r1, p, y1), P(r1, q, y1), P(r0, q, y1), col);
    if (faces.includes("b")) acc.quad(P(r0, q, y0), P(r1, q, y0), P(r1, p, y0), P(r0, p, y0), col);
  }
}
/** Frame on the crescent at angle a and radius r, facing the river. */
const arcFrame = (r, a) => frame(CX + r * Math.cos(a), CZ + r * Math.sin(a), -Math.cos(a), -Math.sin(a));

// ---------------------------------------------------------------------------
// Colours (linear-ish sRGB triples, multiplied by the canvas textures)
// ---------------------------------------------------------------------------
const hex = (h, k = 1) => {
  const c = new T.Color(h);
  return [c.r * k, c.g * k, c.b * k];
};
const PORTLAND = hex(0xd9d3c4),
  PORTLAND_DK = hex(0xbdb5a3),
  PORTLAND_SH = hex(0xa79f8d), // weathered, under cornices
  GRANITE = hex(0x8d8a84),
  GRANITE_DK = hex(0x6b6863),
  TILE = hex(0x5a3429),
  TILE_DK = hex(0x46291f),
  COPPER = hex(0x6fa58f),
  COPPER_DK = hex(0x4f8371),
  LEAD = hex(0x57605f),
  IRON = hex(0x1c2120),
  GLASS = hex(0x3b4650),
  GLASS_DK = hex(0x232a31),
  BARK = hex(0x6f6a58),
  BARK_PALE = hex(0x9c9a86),
  LEAF = hex(0xa8742a),
  WOOD = hex(0xa87a4e),
  WOOD_DK = hex(0x6d4b2f),
  FELT = hex(0x2d3130),
  CREAM = hex(0xe8dcc0),
  FIR = hex(0x22402e),
  CONCRETE = hex(0x9b978d),
  YELLOW = hex(0xf2c230),
  WHITE_PAINT = hex(0xe9ebe8);
// Emitters (MeshBasic, values above 1 feed the bloom).
const WARM = [2.2, 1.45, 0.7],
  WINDOW_LIT = [1.0, 0.72, 0.4],
  WINDOW_DIM = [0.55, 0.42, 0.28],
  SHOP = [1.3, 0.78, 0.34],
  BULB = [3.2, 2.2, 1.0],
  NEON = [2.6, 2.5, 2.3],
  YELLOW_LIT = [2.0, 1.35, 0.25],
  PURPLE = [0.95, 0.18, 2.6],
  FIR_LIT = [0.12, 0.3, 0.16];

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const tint = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

// ---------------------------------------------------------------------------
// Canvas textures
// ---------------------------------------------------------------------------
function canvasTex(size, draw, repeat = true) {
  const cv = document.createElement("canvas");
  cv.width = cv.height = size;
  const g = cv.getContext("2d");
  draw(g, size);
  const t = new T.CanvasTexture(cv);
  t.colorSpace = T.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
function speckle(g, n, s, r, a, rand, light = true) {
  for (let k = 0; k < n; k++) {
    const v = light ? 255 : 0;
    g.fillStyle = `rgba(${v},${v},${v},${a * rand()})`;
    g.fillRect(rand() * s, rand() * s, r * (0.5 + rand()), r * (0.5 + rand()));
  }
}
function makeTextures() {
  const rand = rng(29);
  // Portland stone: ashlar courses, 3 m per tile -> 0.375 m courses.
  const stone = canvasTex(256, (g, s) => {
    g.fillStyle = "#e9e9e9";
    g.fillRect(0, 0, s, s);
    speckle(g, 2600, s, 2, 0.12, rand, false);
    speckle(g, 900, s, 3, 0.25, rand, true);
    for (let y = 0; y < s; y += 32) {
      g.fillStyle = "rgba(60,55,50,0.22)";
      g.fillRect(0, y, s, 1.5);
      const off = (y / 32) % 2 ? 48 : 0;
      for (let x = off; x < s + 96; x += 96) g.fillRect(x % s, y, 1.5, 32);
      // rain streaks
      g.fillStyle = `rgba(70,70,70,${0.05 * rand()})`;
      g.fillRect(rand() * s, y, 6 + 10 * rand(), 32);
    }
  });
  // Clay plain tiles: courses of 0.15 m at 2 m per tile, staggered.
  const tile = canvasTex(256, (g, s) => {
    g.fillStyle = "#dcdcdc";
    g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 16) {
      for (let x = (y / 16) % 2 ? -10 : 0; x < s; x += 20) {
        const v = 170 + 80 * rand();
        g.fillStyle = `rgb(${v},${v * 0.97},${v * 0.95})`;
        g.fillRect(x + 1, y + 1, 19, 14);
      }
      g.fillStyle = "rgba(0,0,0,0.35)";
      g.fillRect(0, y + 14, s, 2);
    }
  });
  // Timber cladding: horizontal boards 0.15 m (2 m per tile).
  const plank = canvasTex(256, (g, s) => {
    for (let y = 0; y < s; y += 19) {
      const v = 190 + 50 * rand();
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(0, y, s, 19);
      for (let k = 0; k < 18; k++) {
        g.fillStyle = `rgba(80,60,40,${0.12 * rand()})`;
        g.fillRect(0, y + rand() * 19, s, 1);
      }
      g.fillStyle = "rgba(30,20,10,0.55)";
      g.fillRect(0, y + 17, s, 2);
    }
  });
  // Queen's Walk: large York-stone flags in courses, 4 m per tile.
  const paving = canvasTex(512, (g, s) => {
    g.fillStyle = "#cfcfcf";
    g.fillRect(0, 0, s, s);
    const row = 64; // 0.5 m courses
    for (let y = 0; y < s; y += row) {
      let x = -rand() * 120;
      while (x < s) {
        const w = 70 + 90 * rand(),
          v = 175 + 40 * rand();
        g.fillStyle = `rgb(${v},${v * 0.98},${v * 0.95})`;
        g.fillRect(x + 2, y + 2, w - 3, row - 3);
        x += w;
      }
    }
    speckle(g, 5000, s, 2, 0.1, rand, false);
  });
  // Railings: square iron bars every 0.12 m, rails top and bottom. Alpha in
  // the green channel via alphaTest on a grey map.
  const bars = canvasTex(
    64,
    (g, s) => {
      g.clearRect(0, 0, s, s);
      g.fillStyle = "#fff";
      for (let x = 0; x < s; x += 16) g.fillRect(x + 6, 0, 4, s);
      g.fillRect(0, 0, s, 6);
      g.fillRect(0, s - 8, s, 4);
    },
    true,
  );
  // Sash windows: white panes, grey glazing bars (2 x 3 over 2 x 3).
  const sash = canvasTex(
    64,
    (g, s) => {
      g.fillStyle = "#fff";
      g.fillRect(0, 0, s, s);
      g.fillStyle = "#6f6a62";
      g.fillRect(s / 2 - 2, 0, 4, s);
      for (const y of [s / 6, s / 3, s / 2, (2 * s) / 3, (5 * s) / 6]) g.fillRect(0, y - (y === s / 2 ? 3 : 1.5), s, y === s / 2 ? 6 : 3);
    },
    false,
  );
  sash.wrapS = sash.wrapT = T.ClampToEdgeWrapping;
  return { stone, tile, plank, paving, bars, sash };
}

function lettering(text, bold = false) {
  // Incised capitals: a wide strip, letters dark on transparent.
  const cv = document.createElement("canvas");
  cv.width = 2048;
  cv.height = 128;
  const g = cv.getContext("2d");
  g.fillStyle = "#fff";
  g.font = bold ? "800 104px 'Helvetica Neue', Arial, sans-serif" : "600 92px Georgia, 'Times New Roman', serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text.split("").join("\u2009\u2009"), 1024, 68, 2000);
  const t = new T.CanvasTexture(cv);
  t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------
function makeBuckets() {
  return {
    stone: new Acc(3),
    roof: new Acc(2),
    glass: new Acc(2, PANE),
    light: new Acc(2, PANE),
    timber: new Acc(2),
    paving: new Acc(4),
    rail: new Acc(1),
    bulbs: [], // warm emitters as additive point sprites
    leaves: [], // the plane trees' last leaves, plain sprites
  };
}
const PANE = [0.12, 0.12];
const SHOP_GLASS = hex(0x15233a);

/** Windows along a facade frame. */
function windowRow(B, f, u0, u1, bay, y0, h, opt, rand) {
  const n = Math.max(1, Math.floor((u1 - u0) / bay)),
    step = (u1 - u0) / n;
  for (let k = 0; k < n; k++) {
    const cu = u0 + step * (k + 0.5),
      w = opt.w ?? Math.min(1.5, step * 0.48);
    windowAt(B, f, cu, y0, w, h, opt, rand);
  }
}
function windowAt(B, f, cu, y0, w, h, opt, rand) {
  const a = cu - w / 2,
    b = cu + w / 2,
    d = opt.d ?? 0,
    lit = rand() < (opt.lit ?? 0.28),
    gcol = lit ? (rand() < 0.5 ? WINDOW_LIT : WINDOW_DIM) : rand() < 0.5 ? GLASS : GLASS_DK;
  const target = lit ? B.light : B.glass,
    top = y0 + h;
  // sash bars come from the texture: map this window to its own 0..1 square
  target.uvFn = (x, y, z) => [((x - f.ox) * f.tx + (z - f.oz) * f.tz - a) / w, (y - y0) / h];
  if (opt.arch) farch(target, f, a, b, y0, top - w / 2, d + 0.12, gcol, opt.lo ? 4 : 8);
  else fquad(target, f, a, b, y0, top, d + 0.12, gcol);
  target.uvFn = null;
  // sill, and one architrave slab behind the glass that reads as the frame
  if (!opt.noSill) fbox(B.stone, f, a - 0.15, b + 0.15, y0 - 0.18, y0, d, d + 0.26, PORTLAND_DK);
  if (!opt.frame) return;
  const fr = 0.2;
  fbox(B.stone, f, a - fr, b + fr, y0, opt.arch ? top - w / 2 : top + fr, d, d + 0.09, PORTLAND);
  if (opt.lo) return;
  if (opt.cornice) fbox(B.stone, f, a - 0.35, b + 0.35, top + fr, top + fr + 0.22, d, d + 0.32, PORTLAND);
  if (opt.keystone) fbox(B.stone, f, cu - 0.16, cu + 0.16, top - 0.1, top + 0.35, d, d + 0.22, PORTLAND);
  // DC36: a segmental pediment on scrolled consoles (County Hall's first floor).
  if (opt.hood) {
    const n = opt.hoodSegs ?? 7,
      r = w / 2 + 0.55,
      rise = 0.55,
      yb = top + fr + 0.05,
      R = (r * r + rise * rise) / (2 * rise),
      yc = yb + rise - R;
    for (let k = 0; k < n; k++) {
      const a0 = -Math.asin(r / R) + (2 * Math.asin(r / R) * k) / n,
        a1 = -Math.asin(r / R) + (2 * Math.asin(r / R) * (k + 1)) / n,
        u0 = cu + R * Math.sin(a0),
        u1 = cu + R * Math.sin(a1),
        y0 = yc + R * Math.cos(a0),
        y1 = yc + R * Math.cos(a1),
        c = fp(f, (u0 + u1) / 2, (y0 + y1) / 2 + 0.14, d + 0.22),
        len = Math.hypot(u1 - u0, y1 - y0) + 0.04;
      box(B.stone, c[0], c[1], c[2], len, 0.3, 0.44, k % 2 ? PORTLAND : tint(PORTLAND, 0.97), Math.atan2(f.tx, f.tz) - Math.PI / 2, 0, Math.atan2(y1 - y0, u1 - u0));
    }
    // the tympanum filled in, and the consoles
    fbox(B.stone, f, cu - r + 0.25, cu + r - 0.25, yb - 0.05, yb + rise * 0.55, d, d + 0.14, PORTLAND_DK);
    for (const s of [-1, 1]) {
      fbox(B.stone, f, cu + s * (w / 2 + 0.3) - 0.14, cu + s * (w / 2 + 0.3) + 0.14, top - 0.55, top + fr + 0.1, d, d + 0.34, PORTLAND);
      fbox(B.stone, f, cu + s * (w / 2 + 0.3) - 0.18, cu + s * (w / 2 + 0.3) + 0.18, top - 0.75, top - 0.55, d, d + 0.24, PORTLAND_SH);
    }
  }
  // DC36: small cast-iron ventilation grilles under the sill.
  if (opt.grille) fbox(B.stone, f, cu - 0.22, cu + 0.22, y0 - 0.62, y0 - 0.34, d - 0.02, d + 0.03, IRON);
}

/** Rusticated base: courses that stand proud of the wall with dark joints. */
function rustication(B, f, u0, u1, y0, y1, depth = 0.14) {
  // courses stand proud of the core wall; the gaps between them are the joints
  const course = 0.62;
  for (let y = y0, k = 0; y < y1 - 0.05; y += course, k++)
    fbox(B.stone, f, u0, u1, y + 0.06, Math.min(y1, y + course), 0, depth, k % 2 ? PORTLAND_DK : tint(PORTLAND_DK, 0.96));
}

/** Classical cornice: stacked projecting bands. */
function cornice(B, f, u0, u1, y, scale = 1, ext = 0.3) {
  const s = scale;
  fbox(B.stone, f, u0 - ext * 0.3, u1 + ext * 0.3, y, y + 0.35 * s, 0, 0.25 * s, PORTLAND);
  fbox(B.stone, f, u0 - ext * 0.6, u1 + ext * 0.6, y + 0.35 * s, y + 0.65 * s, 0, 0.55 * s, PORTLAND_SH);
  fbox(B.stone, f, u0 - ext, u1 + ext, y + 0.65 * s, y + 1.05 * s, 0, 0.95 * s, PORTLAND);
  fbox(B.stone, f, u0 - ext, u1 + ext, y + 1.05 * s, y + 1.25 * s, 0, 1.05 * s, PORTLAND_DK);
}

/** Balustrade along a frame: plinth, balusters, rail. */
function balustrade(B, f, u0, u1, y, h, mobile, d = 0) {
  fbox(B.stone, f, u0, u1, y, y + 0.22, d - 0.3, d + 0.3, PORTLAND);
  fbox(B.stone, f, u0, u1, y + h - 0.2, y + h, d - 0.32, d + 0.32, PORTLAND);
  if (mobile) {
    fbox(B.stone, f, u0, u1, y + 0.22, y + h - 0.2, d - 0.12, d + 0.12, PORTLAND_SH);
    return;
  }
  const n = Math.floor((u1 - u0) / 0.42);
  for (let k = 0; k < n; k++) {
    const u = u0 + ((u1 - u0) * (k + 0.5)) / n,
      c = fp(f, u, 0, d);
    post(B.stone, c[0], y + 0.22, c[2], 0.1, y + h - 0.2, PORTLAND, 4, 0.75);
  }
}

/** Dormer on a mansard slope; f is the facade frame, d0 where it stands. */
function dormer(B, f, u, y, d0, w, h, rand, mobile) {
  // cheeks and front in copper, standing out of the mansard slope
  fbox(B.stone, f, u - w / 2, u + w / 2, y, y + h, d0 - 1.4, d0, COPPER);
  const lit = rand() < 0.25,
    t = lit ? B.light : B.glass,
    a = u - w / 2 + 0.2;
  t.uvFn = (x, yy, z) => [((x - f.ox) * f.tx + (z - f.oz) * f.tz - a) / (w - 0.4), (yy - y - 0.25) / (h - 0.55)];
  fquad(t, f, a, u + w / 2 - 0.2, y + 0.25, y + h - 0.3, d0 + 0.03, lit ? WINDOW_DIM : GLASS_DK);
  t.uvFn = null;
  fbox(B.stone, f, u - w / 2 - 0.12, u + w / 2 + 0.12, y + h, y + h + 0.28, d0 - 1.5, d0 + 0.14, COPPER_DK);
  // DC36: a light iron railing round the dormer's flat top
  if (!mobile) {
    fbox(B.stone, f, u - w / 2 - 0.08, u + w / 2 + 0.08, y + h + 0.68, y + h + 0.73, d0 + 0.05, d0 + 0.1, IRON);
    for (const t of [-0.5, -0.17, 0.17, 0.5]) fbox(B.stone, f, u + t * w - 0.025, u + t * w + 0.025, y + h + 0.28, y + h + 0.7, d0 + 0.05, d0 + 0.1, IRON);
  }
}

/** Mansard frustum on a rectangle with clay tiles, from y0 to y1 inset by in. */
function mansard(B, x0, x1, z0, z1, y0, y1, inset, faces = "nsew") {
  const r = B.roof,
    a = [x0, y0, z0],
    b = [x1, y0, z0],
    c = [x1, y0, z1],
    d = [x0, y0, z1],
    A = [x0 + inset, y1, z0 + inset],
    Bq = [x1 - inset, y1, z0 + inset],
    C = [x1 - inset, y1, z1 - inset],
    D = [x0 + inset, y1, z1 - inset];
  if (faces.includes("n")) r.quad(b, a, A, Bq, TILE);
  if (faces.includes("e")) r.quad(c, b, Bq, C, TILE);
  if (faces.includes("s")) r.quad(d, c, C, D, TILE);
  if (faces.includes("w")) r.quad(a, d, D, A, TILE);
  r.quad(D, C, Bq, A, LEAD); // flat top (lead)
}

/** Hipped roof over a rectangle. */
function hipRoof(B, x0, x1, z0, z1, y0, y1, col = TILE) {
  const r = B.roof,
    along = x1 - x0 > z1 - z0,
    h = Math.min(x1 - x0, z1 - z0) / 2;
  const a = [x0, y0, z0],
    b = [x1, y0, z0],
    c = [x1, y0, z1],
    d = [x0, y0, z1];
  if (along) {
    const p = [x0 + h, y1, (z0 + z1) / 2],
      q = [x1 - h, y1, (z0 + z1) / 2];
    r.quad(b, a, p, q, col);
    r.quad(d, c, q, p, col);
    r.tri(a, d, p, col);
    r.tri(c, b, q, col);
  } else {
    const p = [(x0 + x1) / 2, y1, z0 + h],
      q = [(x0 + x1) / 2, y1, z1 - h];
    r.quad(a, d, q, p, col);
    r.quad(c, b, p, q, col);
    r.tri(b, a, p, col);
    r.tri(d, c, q, col);
  }
}

function chimney(B, x, z, y0, y1, w = 1.4, d = 2.2) {
  box(B.stone, x, (y0 + y1) / 2, z, w, y1 - y0, d, PORTLAND_DK);
  box(B.stone, x, y1 - 0.5, z, w + 0.3, 0.3, d + 0.3, PORTLAND);
  box(B.stone, x, y1 + 0.05, z, w + 0.15, 0.5, d + 0.15, PORTLAND_SH);
  for (let k = -1; k <= 1; k += 2) post(B.stone, x, y1 + 0.3, z + k * d * 0.25, 0.18, y1 + 0.9, hex(0x8a5a40), 5);
}

// -- County Hall: wings ------------------------------------------------------
function wingFacade(B, f, u0, u1, rand, mobile, opts = {}) {
  const bay = 3.3,
    lo = mobile,
    noSill = !!opts.noSill;
  rustication(B, f, u0, u1, 0, BASE_TOP);
  // granite plinth; on the river fronts it is the broad ledge people sit on
  if (opts.ledge) {
    fbox(B.stone, f, u0, u1, 0, 0.5, 0, 0.62, GRANITE);
    fbox(B.stone, f, u0, u1, 0.5, 0.62, -0.05, 0.7, GRANITE_DK);
  } else fbox(B.stone, f, u0, u1, 0, 0.7, 0, 0.3, GRANITE);
  // band course over the base
  fbox(B.stone, f, u0, u1, BASE_TOP, BASE_TOP + 0.45, 0, 0.3, PORTLAND);
  if (opts.shops) {
    // DC36: ground-floor shopfronts between rusticated piers: tall lit
    // glazing with transom bars over a granite stall riser.
    const n = Math.floor((u1 - u0) / bay),
      step = (u1 - u0) / n;
    for (let k = 0; k < n; k++) {
      const cu = u0 + step * (k + 0.5),
        w = Math.min(2.3, step * 0.72),
        lit = rand() < 0.7;
      fbox(B.stone, f, cu - w / 2 - 0.1, cu + w / 2 + 0.1, 0.62, 4.75, -0.05, 0.16, GRANITE_DK); // reveal
      // DC36: dark blue plate glass; lit display details low behind it
      // (shelves, a lit counter, a few goods) instead of a glowing pane
      fquad(B.glass, f, cu - w / 2, cu + w / 2, 0.75, 4.6, 0.17, SHOP_GLASS);
      if (lit) {
        const sc = tint(SHOP, 0.6 + 0.25 * rand());
        fquad(B.light, f, cu - w / 2 + 0.15, cu + w / 2 - 0.15, 1.0, 1.12, 0.175, sc);
        fquad(B.light, f, cu - w / 2 + 0.15, cu + w / 2 - 0.15, 1.85, 1.93, 0.175, tint(sc, 0.8));
        if (!lo)
          for (let j = 0; j < 3; j++) {
            const x = cu - w / 2 + 0.3 + (w - 0.6) * rand();
            fquad(B.light, f, x - 0.16, x + 0.16, 1.12, 1.12 + 0.3 + 0.4 * rand(), 0.176, tint([1.0, 0.82, 0.55], 0.5 + 0.35 * rand()));
          }
        fquad(B.light, f, cu - w / 2 + 0.1, cu + w / 2 - 0.1, 3.4, 3.5, 0.175, tint(sc, 0.7)); // downlight line
      }
      if (!lo) for (const y of [3.55]) fbox(B.stone, f, cu - w / 2, cu + w / 2, y, y + 0.08, 0.16, 0.22, IRON);
      if (!lo) fbox(B.stone, f, cu - 0.04, cu + 0.04, 0.75, 4.6, 0.16, 0.22, IRON);
      fbox(B.stone, f, cu - w / 2 - 0.2, cu + w / 2 + 0.2, 4.75, 4.95, 0, 0.3, PORTLAND); // lintel
    }
    windowRow(B, f, u0, u1, bay, 5.35, 1.15, { lo, lit: 0.3, w: 1.4, d: 0.15, noSill }, rand);
  } else {
    // ground floor: arch-headed windows; mezzanine: small square ones
    windowRow(B, f, u0, u1, bay, 1.2, 3.0, { arch: true, frame: false, lo, lit: 0.45, w: 1.4, d: 0.15, noSill }, rand);
    windowRow(B, f, u0, u1, bay, 4.9, 1.3, { lo, lit: 0.3, w: 1.4, d: 0.15, noSill }, rand);
  }
  // principal floors: 2nd tall under segmental pediments, 3rd plain with
  // grilles below, 4th short with keystones
  const rich = !opts.plain;
  windowRow(B, f, u0, u1, bay, 8.0, 2.9, { frame: rich, hood: rich, hoodSegs: lo ? 3 : 7, lo: lo && !rich, w: 1.5, noSill }, rand);
  windowRow(B, f, u0, u1, bay, 12.4, 2.3, { frame: rich, grille: rich && !lo, lo, w: 1.4, noSill }, rand);
  windowRow(B, f, u0, u1, bay, 15.9, 1.9, { frame: rich, keystone: rich, grille: rich && !lo, lo, w: 1.4, noSill }, rand);
  // string courses under the 2nd and 3rd floors, cornice and blocking course
  fbox(B.stone, f, u0, u1, 7.65, 7.85, 0, 0.18, PORTLAND_DK);
  fbox(B.stone, f, u0, u1, 11.7, 11.85, 0, 0.12, PORTLAND_DK);
  // cast-iron downpipes every few bays, hopper heads under the cornice
  if (rich)
    for (let u = u0 + bay * 2; u < u1 - 1; u += bay * 4) {
      const c = fp(f, u, 0, 0.16);
      post(B.stone, c[0], 0.6, c[2], 0.08, WING_CORNICE - 0.2, IRON, 5);
      box(B.stone, c[0], WING_CORNICE - 0.45, c[2], 0.32, 0.4, 0.32, IRON);
    }
  // dentil course under the main cornice (layered, as on the river front)
  if (rich && !lo) {
    const n = Math.floor((u1 - u0) / 0.45);
    for (let k = 0; k < n; k++) {
      const u = u0 + (u1 - u0) * (k + 0.5) / n;
      fbox(B.stone, f, u - 0.11, u + 0.11, WING_CORNICE - 0.28, WING_CORNICE, 0, 0.22, PORTLAND);
    }
  }
  fbox(B.stone, f, u0, u1, WING_CORNICE - 0.55, WING_CORNICE - 0.28, 0, 0.12, PORTLAND_SH);
  cornice(B, f, u0, u1, WING_CORNICE, 1.25, 0);
  fbox(B.stone, f, u0, u1, WING_CORNICE + 1.25, WING_EAVE, -1.4, 0.2, PORTLAND);
  // dormers in two rows on the mansard (slope from d = -1 at 20.6 inward)
  if (opts.dormers !== false) {
    const n = Math.floor((u1 - u0) / bay),
      step = (u1 - u0) / n;
    for (let k = 0; k < n; k++) {
      const u = u0 + step * (k + 0.5);
      dormer(B, f, u, WING_EAVE + 0.4, 0.1, 1.7, 2.4, rand, mobile);
      if (!opts.oneRow && (!mobile || k % 2 === 0)) dormer(B, f, u, WING_EAVE + 4.1, -1.85, 1.3, 1.9, rand, mobile);
    }
  }
}

// -- County Hall: crescent ----------------------------------------------------
function crescent(B, rand, mobile, letters) {
  const segs = mobile ? 12 : 20,
    a0 = -CTH,
    a1 = CTH;
  const R = CR,
    WALL = R + 4.5;
  // Podium: rusticated, with the arched doorway at the centre and arched
  // openings between, all lit at dusk.
  ring(B.stone, R, R + 1, 0, POD, a0, a1, segs, PORTLAND_DK, "it");
  for (let y = 0.6, k = 0; y < POD - 0.3; y += 0.62, k++) ring(B.stone, R - 0.12, R, y, y + 0.55, a0, a1, segs, k % 2 ? PORTLAND_DK : tint(PORTLAND_DK, 0.95), "it");
  ring(B.stone, R - 0.25, R + 0.4, 0, 0.6, a0, a1, segs, GRANITE, "it");
  ring(B.stone, R - 0.3, R + 0.6, POD - 0.4, POD, a0, a1, segs, PORTLAND, "itb");
  // Columns: 14 of the giant Ionic order, evenly on the arc.
  const NC = 14,
    cols = [];
  for (let k = 0; k < NC; k++) cols.push(a0 + 0.07 + ((a1 - a0 - 0.14) * k) / (NC - 1));
  const colR = R + 1.1,
    rad = 0.62,
    cs = mobile ? 8 : 12;
  for (const a of cols) {
    const x = CX + colR * Math.cos(a),
      z = CZ + colR * Math.sin(a);
    box(B.stone, x, POD + 0.25, z, 1.6, 0.5, 1.6, PORTLAND, -a); // plinth
    post(B.stone, x, POD + 0.5, z, rad * 1.18, POD + 0.85, PORTLAND, cs); // torus base
    post(B.stone, x, POD + 0.85, z, rad, COL_TOP - 0.9, PORTLAND, cs, 0.86); // tapered shaft
    post(B.stone, x, COL_TOP - 0.9, z, rad * 0.9, COL_TOP - 0.6, PORTLAND_SH, cs); // necking
    // Ionic capital: echinus, two volutes along the facade, abacus
    box(B.stone, x, COL_TOP - 0.45, z, 0.95, 0.3, 1.5, PORTLAND, -a);
    if (!mobile) {
      const tx = -Math.sin(a),
        tz = Math.cos(a);
      for (const s of [-1, 1]) {
        const vx = x + tx * s * 0.72,
          vz = z + tz * s * 0.72;
        M.compose(V.set(vx, COL_TOP - 0.55, vz), Q.setFromEuler(E.set(Math.PI / 2, 0, 0)).premultiply(new T.Quaternion().setFromAxisAngle(UP, -a)), S.set(0.3, 1.0, 0.3));
        B.stone.geo(cyl(6, true), M, PORTLAND_DK);
      }
    }
    box(B.stone, x, COL_TOP - 0.13, z, 1.55, 0.26, 1.55, PORTLAND, -a);
  }
  // Loggia back wall with three storeys of windows, pilasters behind columns.
  ring(B.stone, WALL, WALL + 2, POD, COL_TOP, a0, a1, segs, PORTLAND_SH, "i");
  ring(B.stone, R + 0.2, WALL, POD - 0.01, POD, a0, a1, segs, GRANITE, "t"); // loggia floor
  ring(B.stone, R + 0.2, WALL, COL_TOP - 0.2, COL_TOP, a0, a1, segs, PORTLAND_SH, "b"); // soffit
  for (let k = 0; k < NC - 1; k++) {
    const am = (cols[k] + cols[k + 1]) / 2,
      f = arcFrame(WALL, am),
      w = 1.25;
    windowAt(B, f, 0, POD + 1.2, w, 2.9, { frame: true, cornice: true, lo: mobile, lit: 0.45 }, rand);
    windowAt(B, f, 0, POD + 5.6, w, 2.6, { frame: true, lo: mobile, lit: 0.4 }, rand);
    windowAt(B, f, 0, POD + 9.6, w, 2.1, { frame: true, lo: mobile, lit: 0.35 }, rand);
    // podium openings: arch at the centre bay, arched windows elsewhere
    const pf = arcFrame(R - 0.13, am);
    if (k === (NC - 2) / 2) {
      farch(B.light, pf, -1.25, 1.25, 0.6, 3.6, 0.02, SHOP, mobile ? 6 : 12);
      fbox(B.stone, pf, -1.55, -1.25, 0.6, 3.6, 0, 0.25, PORTLAND);
      fbox(B.stone, pf, 1.25, 1.55, 0.6, 3.6, 0, 0.25, PORTLAND);
      fbox(B.stone, pf, -0.3, 0.3, 4.6, 5.3, 0, 0.3, PORTLAND); // keystone
    } else if (k % 2 === 0) farch(B.light, pf, -0.65, 0.65, 1.0, 3.2, 0.02, k % 4 ? WINDOW_DIM : SHOP, mobile ? 4 : 8);
    else farch(B.glass, pf, -0.6, 0.6, 1.2, 3.1, 0.02, GLASS_DK, mobile ? 4 : 8);
  }
  for (const a of cols) {
    const f = arcFrame(WALL, a);
    fbox(B.stone, f, -0.55, 0.55, POD, COL_TOP, 0, 0.25, PORTLAND); // pilaster
  }
  // Entablature: architrave, frieze, cornice.
  ring(B.stone, R + 0.3, WALL, COL_TOP, COL_TOP + 0.6, a0, a1, segs, PORTLAND, "itb");
  ring(B.stone, R + 0.45, WALL, COL_TOP + 0.6, COL_TOP + 1.3, a0, a1, segs, PORTLAND_DK, "i");
  ring(B.stone, R - 0.25, WALL, COL_TOP + 1.3, ENT_TOP, a0, a1, segs, PORTLAND, "itb");
  // Attic: oculi between carved panels, lettering above.
  const ATT = R + 0.6;
  ring(B.stone, ATT, WALL + 2, ENT_TOP, ATTIC_TOP, a0, a1, segs, PORTLAND, "i");
  const NO = 13;
  for (let k = 0; k < NO; k++) {
    const a = a0 + 0.08 + ((a1 - a0 - 0.16) * k) / (NO - 1),
      f = arcFrame(ATT, a);
    const c = fp(f, 0, 23.15, 0.04);
    // ring moulding + dark lattice glass
    M.compose(V.set(c[0], c[1], c[2]), new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), new T.Vector3(f.nx, 0, f.nz)), S.set(0.72, 0.72, 0.72));
    if (!mobile) B.stone.geo(TORUS, M, PORTLAND_DK);
    M.compose(V.set(c[0] - f.nx * 0.03, c[1], c[2] - f.nz * 0.03), new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), new T.Vector3(f.nx, 0, f.nz)), S.set(0.62, 0.62, 1));
    B.glass.geo(DISC[mobile ? 1 : 0], M, GLASS_DK);
    // carved panel between oculi
    if (k < NO - 1) {
      const am = a + (a1 - a0 - 0.16) / (NO - 1) / 2,
        pf = arcFrame(ATT, am);
      fbox(B.stone, pf, -0.42, 0.42, 22.45, 23.95, 0, 0.12, PORTLAND_DK);
      if (!mobile) {
        fbox(B.stone, pf, -0.25, 0.25, 22.7, 23.6, 0.12, 0.2, PORTLAND); // shield
        fbox(B.stone, pf, -0.5, 0.5, 23.95, 24.15, 0, 0.18, PORTLAND); // swag cap
      }
    }
  }
  ring(B.stone, ATT - 0.2, WALL, 24.2, 24.35, a0, a1, segs, PORTLAND_DK, "it");
  // the lettering band (own mesh, see below) sits at 24.4..25.1
  letters.arc = { r: ATT - 0.03, y0: 24.38, y1: 25.12, a0: -0.42, a1: 0.42 };
  ring(B.stone, ATT - 0.45, WALL, ATTIC_TOP - 0.1, ATTIC_TOP + 0.05, a0, a1, segs, PORTLAND, "itb");
  // Balustraded parapet with flagpoles.
  const PR = ATT - 0.1;
  ring(B.stone, PR - 0.3, PR + 0.3, ATTIC_TOP, ATTIC_TOP + 0.22, a0, a1, segs, PORTLAND, "it");
  ring(B.stone, PR - 0.32, PR + 0.32, PARAPET - 0.2, PARAPET, a0, a1, segs, PORTLAND, "iotb");
  if (mobile) ring(B.stone, PR - 0.12, PR + 0.12, ATTIC_TOP + 0.22, PARAPET - 0.2, a0, a1, segs, PORTLAND_SH, "io");
  else {
    const n = Math.floor((CR * 2 * CTH) / 0.42);
    for (let k = 0; k < n; k++) {
      const a = a0 + ((a1 - a0) * (k + 0.5)) / n;
      post(B.stone, CX + PR * Math.cos(a), ATTIC_TOP + 0.22, CZ + PR * Math.sin(a), 0.1, PARAPET - 0.2, PORTLAND, 4, 0.75);
    }
  }
  for (let k = 0; k < 14; k++) {
    const a = a0 + 0.12 + ((a1 - a0 - 0.24) * k) / 13;
    post(B.stone, CX + (PR + 0.6) * Math.cos(a), PARAPET, CZ + (PR + 0.6) * Math.sin(a), 0.045, PARAPET + 5.2, hex(0xd8dbd8), 4);
    ball(B.stone, CX + (PR + 0.6) * Math.cos(a), PARAPET + 5.25, CZ + (PR + 0.6) * Math.sin(a), 0.08, hex(0xc9a44a), 1);
  }
  // The great tiled roof following the curve (front slope), from the
  // parapet's back up to a curved ridge.
  // (it stops where the central block's hipped roof takes over, so its ends
  // stay inside the pavilions)
  const rr0 = PR + 0.4,
    rr1 = PR + 7,
    ry1 = PARAPET - 0.3 + 7 * 0.8;
  for (let k = 0; k < segs; k++) {
    const p = a0 + ((a1 - a0) * k) / segs,
      q = a0 + ((a1 - a0) * (k + 1)) / segs,
      P = (r, a, y) => [CX + r * Math.cos(a), y, CZ + r * Math.sin(a)];
    B.roof.quad(P(rr0, q, PARAPET - 0.3), P(rr0, p, PARAPET - 0.3), P(rr1, p, ry1), P(rr1, q, ry1), k % 2 ? TILE : tint(TILE, 0.94));
  }
  return { rr1 };
}

// -- County Hall: pavilions flanking the crescent ------------------------------
function pavilion(B, z0, z1, rand, mobile) {
  const f = frame(FRONT - 1.2, 0, -1, 0),
    u0 = z0,
    u1 = z1,
    cu = (u0 + u1) / 2,
    top = 27.6;
  fbox(B.stone, f, u0, u1, 0, top, -14, 0, PORTLAND);
  rustication(B, f, u0, u1, 0, POD, 0.16);
  fbox(B.stone, f, u0, u1, 0, 0.7, 0, 0.3, GRANITE);
  // arched doorway in the base
  farch(B.light, f, cu - 1.1, cu + 1.1, 0.7, 3.4, 0.17, SHOP, mobile ? 6 : 10);
  fbox(B.stone, f, cu - 0.3, cu + 0.3, 4.2, 4.9, 0.16, 0.4, PORTLAND);
  // giant order: paired columns at the outer edges, window stack between
  const cs = mobile ? 8 : 12;
  for (const u of [u0 + 0.9, u1 - 0.9]) {
    const c = fp(f, u, 0, 0.7);
    post(B.stone, c[0], POD, c[2], 0.58, COL_TOP - 0.9, PORTLAND, cs, 0.88);
    box(B.stone, c[0], COL_TOP - 0.45, c[2], 1.4, 0.9, 1.4, PORTLAND);
    fbox(B.stone, f, u - 0.75, u + 0.75, POD, POD + 0.5, 0, 1.4, PORTLAND);
  }
  windowAt(B, f, cu, POD + 1.2, 1.6, 3.0, { frame: true, cornice: true, lo: mobile, lit: 0.5 }, rand);
  windowAt(B, f, cu, POD + 5.6, 1.6, 2.6, { frame: true, lo: mobile, lit: 0.5 }, rand);
  windowAt(B, f, cu, POD + 9.6, 1.6, 2.1, { frame: true, keystone: true, lo: mobile, lit: 0.4 }, rand);
  // balconette on the principal floor
  balustrade(B, f, cu - 1.4, cu + 1.4, POD + 0.4, 0.9, mobile, 0.7);
  // entablature and attic with the great lunette (semicircular window)
  cornice(B, f, u0, u1, COL_TOP, 1.4, 0.2);
  fbox(B.stone, f, u0, u1, ENT_TOP, top, 0, 0.35, PORTLAND);
  const lr = 2.7,
    ly = ENT_TOP + 0.5;
  farch(B.glass, f, cu - lr, cu + lr, ly, ly, 0.38, GLASS_DK, mobile ? 8 : 16);
  for (let k = 0; k <= (mobile ? 6 : 12); k++) {
    // voussoirs around the lunette
    const a = (Math.PI * k) / (mobile ? 6 : 12),
      c = fp(f, cu + (lr + 0.25) * Math.cos(a), ly + (lr + 0.25) * Math.sin(a), 0.45);
    box(B.stone, c[0], c[1], c[2], 0.25, 0.55, 0.5, PORTLAND, -a, 0, 0);
  }
  if (!mobile) for (const t of [-0.9, 0, 0.9]) fbox(B.stone, f, cu + t - 0.05, cu + t + 0.05, ly, ly + lr * 0.95, 0.38, 0.44, PORTLAND_DK);
  cornice(B, f, u0, u1, top - 0.2, 0.9, 0.2);
  balustrade(B, f, u0 + 0.2, u1 - 0.2, top + 0.9, 1.0, mobile, -0.3);
  hipRoof(B, FRONT - 0.5, FRONT + 13, u0 + 0.3, u1 - 0.3, top + 0.8, top + 6.5);
  // tall stacks at the pavilion's outer corner
  const outer = z0 < CZ ? z0 + 0.9 : z1 - 0.9;
  chimney(B, FRONT + 9, outer, top, 40.5, 1.6, 1.6);
}

// -- County Hall: copper turret over the crescent -----------------------------
function turret(B, mobile) {
  const x = CX + CR + 15,
    z = CZ,
    s = 5.2;
  const st = B.stone;
  box(st, x, 31, z, s, 8, s, COPPER_DK); // shaft rising out of the roof
  for (const [dx, dz] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ])
    box(st, x + (dx * s) / 2, 31.5, z + (dz * s) / 2, 0.7, 9, 0.7, COPPER); // corner pilasters
  box(st, x, 35.6, z, s + 0.6, 0.6, s + 0.6, COPPER);
  // belfry stage with arched openings on four sides
  const b = s - 0.8;
  box(st, x, 39, z, b, 6.2, b, COPPER);
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2,
      f = frame(x - Math.cos(a) * (b / 2), z - Math.sin(a) * (b / 2), -Math.cos(a), -Math.sin(a));
    farch(B.glass, f, -0.85, 0.85, 36.8, 40.2, 0.02, GLASS_DK, mobile ? 4 : 8);
    fbox(st, f, -1.6, -1.2, 36.3, 41.6, 0, 0.35, COPPER_DK);
    fbox(st, f, 1.2, 1.6, 36.3, 41.6, 0, 0.35, COPPER_DK);
    // small clock-less oculus above
    farch(B.glass, f, -0.35, 0.35, 41.0, 41.3, 0.02, GLASS_DK, 4);
  }
  box(st, x, 42.3, z, b + 1.0, 0.7, b + 1.0, COPPER_DK);
  // urns at the corners
  if (!mobile)
    for (const [dx, dz] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ])
      post(st, x + dx * (b / 2), 42.65, z + dz * (b / 2), 0.25, 43.6, COPPER, 6, 0.6);
  // octagonal lantern, ogee cap, finial and vane
  M.compose(V.set(x, 44.6, z), Q.setFromAxisAngle(UP, Math.PI / 8), S.set(1.7, 4, 1.7));
  st.geo(cyl(8), M, COPPER);
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4,
      f = frame(x + Math.cos(a) * 1.58, z + Math.sin(a) * 1.58, Math.cos(a), Math.sin(a));
    farch(B.glass, f, -0.35, 0.35, 43.4, 45.3, 0.02, GLASS_DK, 4);
  }
  box(st, x, 46.8, z, 4.0, 0.4, 4.0, COPPER_DK, Math.PI / 8);
  M.compose(V.set(x, 47.0, z), Q.identity(), S.set(1.9, 2.6, 1.9));
  st.geo(DOME, M, COPPER);
  post(st, x, 49.4, z, 0.35, 50.6, COPPER, 8, 0.4);
  ball(st, x, 50.9, z, 0.32, hex(0xb89442), 0);
  post(st, x, 51.1, z, 0.05, 53.6, IRON, 4);
  box(st, x, 53.0, z, 0.04, 0.3, 0.9, IRON);
  box(st, x, 52.4, z, 0.7, 0.04, 0.04, IRON);
}


// -- County Hall: the Eye ticket office -------------------------------------
// DC36 (photos 19162cb6, 2e2c2a49): the river front's end bay by the bridge,
// all banded rustication, with a giant deeply recessed arch of three stepped
// orders rising from the first floor through the cornice zone: tall gridded
// glazing inside, a sculpture group on a pedestal over a pedimented keystone
// portal, and below, on the ground storey, a segmental entrance ringed by
// wedge voussoirs, a lit sign and a stepped landing with handrails.
// Two such bays end the river front: the Eye ticket office at the north
// end (photo 19162cb6) and, by the bridge, a café entrance (photo 2e2c2a49).
const ARCH_N = [NORTH, NORTH + 12.6], // u (= z) on the west front
  ARCH_S = [15.4, SOUTH],
  ARCH_P = 0.9, // the bay stands proud of the wings
  ARCH_DEEP = 3.0; // recess depth behind the bay face
function ticketArch(B, rand, mobile, signs, [u0, u1], kind) {
  const f = frame(FRONT, 0, -1, 0),
    cu = (u0 + u1) / 2,
    P = ARCH_P,
    back = P - ARCH_DEEP,
    aw = 3.7, // arch half width at the face
    ys = 13.6, // springing
    yb = BASE_TOP + 0.45, // arch floor (first floor)
    course = 0.62,
    seg = mobile ? 8 : 16,
    st = B.stone;
  // half width of the face opening at height y
  const open = (y, w) => (y < yb ? -1 : y < ys ? w : y < ys + w ? Math.sqrt(w * w - (y - ys) ** 2) : -1);
  // Banded rustication: each course a full-depth slab from the recess back
  // to the face, split round the openings; the channels between courses are
  // the core behind, set 0.1 back.
  for (let y = 0, k = 0; y < WING_CORNICE - 0.05; y += course, k++) {
    const y1 = Math.min(WING_CORNICE, y + course - 0.07),
      yc = Math.min(WING_CORNICE, y + course),
      ym = (y + y1) / 2,
      col = k % 3 === 0 ? tint(PORTLAND, 0.97) : k % 3 === 1 ? PORTLAND : tint(PORTLAND, 1.02);
    // ground storey: the segmental entrance (half width 3.1, crown 5.2)
    let hw = open(ym, aw);
    if (ym < yb) hw = ym < 4.4 ? 3.1 : ym < 5.2 ? 3.1 * Math.sqrt(1 - ((ym - 4.4) / 0.8) ** 2) : -1;
    // each course: a face slab over a backing slab (the channel between
    // courses shows the backing), both split round the openings
    const piece = (a, b) => {
      fbox(st, f, a, b, y, y1, P - 0.1, P, col);
      fbox(st, f, a, b, y, yc, back - 0.6, P - 0.1, PORTLAND_SH);
    };
    if (hw < 0) piece(u0, u1);
    else {
      piece(u0, cu - hw);
      piece(cu + hw, u1);
    }
  }
  // The arch: three stepped orders, each a soffit ring round the opening
  // and its jambs, stepping in by 0.35 m and back by a third of the depth.
  for (let o = 0; o < 3; o++) {
    const r = aw - o * 0.4,
      d0 = P - (o * ARCH_DEEP) / 3,
      d1 = P - ((o + 1) * ARCH_DEEP) / 3,
      col = o % 2 ? PORTLAND_DK : PORTLAND;
    // jambs
    for (const sgn of [-1, 1]) fbox(st, f, cu + sgn * r - (sgn > 0 ? 0 : 0.4), cu + sgn * r + (sgn > 0 ? 0.4 : 0), yb, ys, d1, d0, col);
    // soffit: radial blocks round the head (voussoir-like courses)
    for (let k = 0; k < seg; k++) {
      const a = (Math.PI * (k + 0.5)) / seg,
        c = fp(f, cu + (r + 0.2) * Math.cos(a), ys + (r + 0.2) * Math.sin(a), (d0 + d1) / 2);
      box(st, c[0], c[1], c[2], ((Math.PI * (r + 0.4)) / seg) * 1.04, 0.4, d0 - d1, k % 2 ? col : tint(col, 0.97), Math.atan2(f.tx, f.tz) - Math.PI / 2, 0, a - Math.PI / 2);
    }
    // the face of each step
    if (o > 0)
      for (let k = 0; k < seg; k++) {
        const a = (Math.PI * (k + 0.5)) / seg,
          c = fp(f, cu + (r + 0.2) * Math.cos(a), ys + (r + 0.2) * Math.sin(a), d0 + 0.01);
        box(st, c[0], c[1], c[2], ((Math.PI * (r + 0.4)) / seg) * 1.02, 0.42, 0.02, PORTLAND_SH, Math.atan2(f.tx, f.tz) - Math.PI / 2, 0, a - Math.PI / 2);
      }
  }
  // Great radiating voussoirs on the face, the keystone a tall block.
  const nv = mobile ? 9 : 15;
  for (let k = 0; k <= nv; k++) {
    const a = (Math.PI * k) / nv,
      len = k === nv / 2 || Math.abs(k - nv / 2) < 0.6 ? 1.9 : 1.25 + 0.2 * (k % 2),
      c = fp(f, cu + (aw + len / 2) * Math.cos(a), ys + (aw + len / 2) * Math.sin(a), P + 0.08);
    box(st, c[0], c[1], c[2], 0.5, len, 0.2, k % 2 ? PORTLAND : tint(PORTLAND, 0.96), Math.atan2(f.tx, f.tz) - Math.PI / 2, 0, a - Math.PI / 2);
  }
  // Inside: the recess back wall with tall gridded glazing in two tiers, an
  // arched fanlight, a bronze spandrel band, and the portal window below.
  const ir = aw - 0.8,
    gw = st;
  fbox(gw, f, cu - ir, cu + ir, yb, ys, back - 0.3, back, PORTLAND_DK);
  // upper tier: three tall lights and the fanlight, mullions and transoms
  farch(B.glass, f, cu - ir + 0.15, cu + ir - 0.15, 13.2, ys, back + 0.02, GLASS_DK, mobile ? 6 : 12);
  for (const t of [-1, 1]) fbox(st, f, cu + t * ir * 0.34 - 0.09, cu + t * ir * 0.34 + 0.09, 13.2, ys + ir * 0.9, back, back + 0.12, PORTLAND);
  fbox(st, f, cu - ir, cu + ir, 12.6, 13.2, back, back + 0.08, hex(0x4a3a28)); // bronze band
  for (const t of [-1, 0, 1]) {
    const w = t ? 1.5 : 1.7,
      x = cu + t * 2.0;
    B.glass.uvFn = (xx, y, z) => [((xx - f.ox) * f.tx + (z - f.oz) * f.tz - (x - w / 2)) / w * 2, (y - 9.6) / 3 * 4];
    fquad(B.glass, f, x - w / 2, x + w / 2, 9.6, 12.5, back + 0.03, GLASS);
    B.glass.uvFn = null;
  }
  if (!mobile) {
    // glazing bars on the fanlight (radial)
    for (let k = 1; k < 6; k++) {
      const a = (Math.PI * k) / 6,
        c = fp(f, cu + (ir * 0.5) * Math.cos(a), ys + (ir * 0.5) * Math.sin(a), back + 0.06);
      box(st, c[0], c[1], c[2], 0.06, ir - 0.2, 0.06, PORTLAND, Math.atan2(f.tx, f.tz) - Math.PI / 2, 0, a - Math.PI / 2);
    }
  }
  // Portal: a tall window in a moulded surround with a broken segmental
  // pediment and a big keystone, on the first floor at the arch's foot.
  windowAt(B, f, cu, yb + 0.5, 1.9, 2.9, { frame: true, d: back + 0.25, lit: 0.9 }, rand);
  fbox(st, f, cu - 1.45, cu + 1.45, yb, yb + 0.5, back, P - 1.2, PORTLAND); // the ledge
  for (const sgn of [-1, 1]) {
    fbox(st, f, cu + sgn * 1.25 - 0.2, cu + sgn * 1.25 + 0.2, yb + 0.5, yb + 3.7, back + 0.2, back + 0.6, PORTLAND);
    const c = fp(f, cu + sgn * 0.85, yb + 4.05, back + 0.55);
    box(st, c[0], c[1], c[2], 1.0, 0.34, 0.7, PORTLAND, Math.atan2(f.tx, f.tz) - Math.PI / 2, 0, sgn * -0.42);
  }
  fbox(st, f, cu - 0.32, cu + 0.32, yb + 3.2, yb + 4.5, back + 0.3, back + 0.85, PORTLAND); // keystone
  // Sculpture group: a standing figure lifting a child, on a pedestal.
  const pz = back + 0.95;
  fbox(st, f, cu - 0.75, cu + 0.75, yb + 4.5, yb + 5.4, back + 0.3, pz + 0.45, PORTLAND_DK);
  {
    const g = (u, y, d) => fp(f, cu + u, yb + 5.4 + y, pz + d),
      fig = PORTLAND,
      L = mobile ? 4 : 6;
    limb(st, g(-0.18, 0, 0), g(-0.14, 0.95, 0), 0.13, 0.12, fig, L); // legs
    limb(st, g(0.18, 0, 0), g(0.12, 0.95, 0.05), 0.13, 0.12, fig, L);
    limb(st, g(0, 0.9, 0), g(0, 1.75, 0), 0.26, 0.3, fig, L); // torso
    ball(st, ...g(0, 2.0, 0), 0.17, fig, 1); // head
    limb(st, g(-0.3, 1.7, 0), g(-0.45, 2.3, 0.12), 0.08, 0.07, fig, L); // raised arm
    limb(st, g(0.3, 1.7, 0), g(0.4, 1.2, 0.15), 0.08, 0.07, fig, L);
    limb(st, g(-0.35, 1.9, 0.1), g(-0.1, 1.45, 0.25), 0.12, 0.1, fig, L); // the child
    ball(st, ...g(-0.38, 2.05, 0.12), 0.11, fig, 1);
  }
  // Ground storey: the ticket hall's lit glazed screen deep in the entrance,
  // a curved sign over it, voussoirs round the segment and a stepped landing.
  const ed = P - 1.4;
  fbox(st, f, cu - 3.1, cu + 3.1, 0, 5.25, ed - 0.4, ed, PORTLAND_DK);
  fquad(B.glass, f, cu - 2.9, cu + 2.9, 0.9, 3.5, ed + 0.02, SHOP_GLASS);
  fquad(B.light, f, cu - 2.7, cu + 2.7, 3.2, 3.3, ed + 0.025, tint(SHOP, 0.6)); // hall downlights
  fquad(B.light, f, cu - 1.6, cu + 1.6, 0.9, 1.9, ed + 0.025, tint(SHOP, 0.4)); // the counter

  for (let k = -2; k <= 2; k++) fbox(st, f, cu + k * 1.2 - 0.05, cu + k * 1.2 + 0.05, 0.9, 3.5, ed + 0.02, ed + 0.1, IRON);
  fbox(st, f, cu - 3.1, cu + 3.1, 3.5, 3.62, ed, ed + 0.12, IRON);
  // the sign band (lettered separately, see signs): a lit white band at
  // the ticket office, a dark red board at the café
  fbox(st, f, cu - (kind === "ticket" ? 2.9 : 2.4), cu + (kind === "ticket" ? 2.9 : 2.4), 3.66, 4.55, ed, ed + 0.06, kind === "ticket" ? hex(0x1a1c2a) : hex(0x6a1418));
  (signs.boards ??= []).push({ f, u0: cu - (kind === "ticket" ? 2.6 : 2.1), u1: cu + (kind === "ticket" ? 2.6 : 2.1), y0: 3.74, y1: 4.48, d: ed + 0.08, text: kind === "ticket" ? "TICKET OFFICE" : "CAFÉ · RESTAURANT", color: kind === "ticket" ? 0xfff4dc : 0xf6ead0 });
  if (kind !== "ticket") {
    // café: a red awning valance and two bay trees in tubs at the door
    fbox(st, f, cu - 2.9, cu + 2.9, 3.0, 3.35, ed + 0.1, ed + 1.0, hex(0x8a1a1e));
    for (const t of [-1, 1]) {
      const c = fp(f, cu + t * 3.6, 0, P + 1.0);
      box(B.timber, c[0], 0.9 + 0.3, c[2], 0.6, 0.6, 0.6, WOOD_DK);
      ball(B.timber, c[0], 2.1, c[2], 0.55, FIR, 0);
    }
  }
  // soffit of the entrance (depth of the bay)
  fbox(st, f, cu - 3.1, cu + 3.1, 4.4, 5.3, ed, P - 0.1, PORTLAND_SH);
  for (let k = 0; k <= 8; k++) {
    const a = 0.35 + ((Math.PI - 0.7) * k) / 8,
      c = fp(f, cu + 3.6 * Math.cos(a), 2.2 + 3.6 * Math.sin(a), P + 0.06);
    box(st, c[0], c[1], c[2], 0.55, 1.3, 0.16, k === 4 ? PORTLAND : tint(PORTLAND, 0.96), Math.atan2(f.tx, f.tz) - Math.PI / 2, 0, a - Math.PI / 2);
  }
  // steps up to the hall floor (0.84) and a landing, two brass handrails
  for (let k = 0; k < 5; k++) fbox(st, f, cu - 3.6 + k * 0.06, cu + 3.6 - k * 0.06, 0, 0.17 * (k + 1), ed, P + 2.2 - k * 0.42, k % 2 ? PORTLAND_DK : PORTLAND);
  for (const t of [-1.6, 1.6]) {
    const a = fp(f, cu + t, 1.0, P + 2.2),
      b = fp(f, cu + t, 1.85, P - 0.1);
    post(B.stone, a[0], 0.0, a[2], 0.035, 1.0, hex(0xb08a3a), 6);
    post(B.stone, b[0], 0.85, b[2], 0.035, 1.85, hex(0xb08a3a), 6);
    limb(B.stone, a, b, 0.035, 0.035, hex(0xb08a3a), 5);
  }
  // Cornice across the bay, a solid parapet with a panel and a big stack.
  cornice(B, f, u0, u1, WING_CORNICE, 1.35, 0.2);
  fbox(st, f, u0, u1, WING_CORNICE + 1.35, WING_EAVE + 1.6, -0.6, P - 0.2, PORTLAND);
  fbox(st, f, u0 + 0.6, u1 - 0.6, WING_EAVE + 1.6, WING_EAVE + 1.85, -0.6, P - 0.05, PORTLAND_DK);
  balustrade(B, f, u0 + 0.3, u1 - 0.3, WING_EAVE + 1.85, 1.0, mobile, P - 0.45);
  chimney(B, FRONT + 5.5, cu, WING_EAVE, 33.8, 2.0, 2.6);
}

// -- County Hall: the whole building -----------------------------------------
// R26 HALL: part(from, to, fn) records what fn draws as a span shown in
// stages from..to-1 (the turret, central roof and chimney stacks go at the
// second landing); called without it, it just draws.
function countyHall(B, rand, mobile, letters, part = (from, to, fn) => fn()) {
  // West front wings: shopfronts and the sitting ledge on the river side;
  // the south wing ends in the ticket office bay.
  const west = frame(FRONT, 0, -1, 0);
  wingFacade(B, west, PAV_S[1], ARCH_S[0], rand, mobile, { shops: true, ledge: true });
  wingFacade(B, west, ARCH_N[1], PAV_N[0], rand, mobile, { shops: true, ledge: true });
  ticketArch(B, rand, mobile, letters, ARCH_N, "ticket");
  ticketArch(B, rand, mobile, letters, ARCH_S, "cafe");
  // South end, facing Westminster Bridge Road, and north end.
  const south = frame(0, SOUTH, 0, 1); // t = (1,0,0): u is x
  wingFacade(B, south, FRONT, BACK, rand, mobile, { plain: mobile, oneRow: mobile });
  const north = frame(0, NORTH, 0, -1); // u is -x
  wingFacade(B, north, -BACK, -FRONT, rand, mobile, { plain: true, oneRow: true, noSill: mobile });
  // East (land) side, plain, no dormers.
  const east = frame(BACK, 0, 1, 0); // u is -z
  wingFacade(B, east, -SOUTH, -NORTH, rand, true, { plain: true, dormers: false, noSill: true });
  // Core massing: one solid per part, its faces just behind the facade
  // detail; the cuts sit 0.3 m inside the pavilions so no faces coincide.
  const core = (x0, x1, z0, z1, y1) => box(B.stone, (x0 + x1) / 2, y1 / 2, (z0 + z1) / 2, x1 - x0, y1, z1 - z0, PORTLAND);
  core(FRONT, BACK, PAV_S[0] + 0.3, ARCH_S[0], WING_CORNICE);
  core(FRONT, BACK, ARCH_N[1], PAV_N[1] - 0.3, WING_CORNICE);
  // behind the arched end bays the core starts past the recesses
  const deep = FRONT - ARCH_P + ARCH_DEEP + 0.65;
  core(deep, BACK, ARCH_S[0], SOUTH, WING_CORNICE);
  core(deep, BACK, NORTH, ARCH_N[1], WING_CORNICE);
  core(CX + CR + 6.4, BACK, PAV_N[1] - 0.31, PAV_S[0] + 0.31, PARAPET - 0.3);
  // quoins at the outer corners
  for (const [x, z] of [
    [BACK, SOUTH],
    [BACK, NORTH],
  ])
    for (let y = BASE_TOP + 0.5, k = 0; y < WING_CORNICE - 0.4; y += 0.8, k++) box(B.stone, x, y + 0.35, z, k % 2 ? 1.3 : 0.9, 0.7, k % 2 ? 0.9 : 1.3, PORTLAND_DK);
  // Mansard roofs over the ranges; the central block behind the crescent is
  // higher (hipped to the crescent ridge).
  mansard(B, FRONT - 0.3, FRONT + 18, PAV_S[1], SOUTH + 0.3, WING_EAVE, MANSARD_TOP, 4.2, "ws");
  mansard(B, FRONT - 0.3, FRONT + 18, NORTH - 0.3, PAV_N[0], WING_EAVE, MANSARD_TOP, 4.2, "wn");
  mansard(B, FRONT + 14, BACK + 0.3, SOUTH - 16, SOUTH + 0.3, WING_EAVE, MANSARD_TOP, 4.2, "se");
  mansard(B, FRONT + 14, BACK + 0.3, NORTH - 0.3, NORTH + 16, WING_EAVE, MANSARD_TOP, 4.2, "ne");
  mansard(B, BACK - 16, BACK + 0.3, NORTH + 12, SOUTH - 12, WING_EAVE, MANSARD_TOP, 4.2, "e");
  // inner courtyards' roofs read as lead flats from the Eye
  B.roof.quad([FRONT + 13, WING_EAVE - 0.4, SOUTH - 14], [BACK - 13, WING_EAVE - 0.4, SOUTH - 14], [BACK - 13, WING_EAVE - 0.4, NORTH + 14], [FRONT + 13, WING_EAVE - 0.4, NORTH + 14], LEAD);
  // Central block: crescent roof back slope and a hipped mass to the east.
  crescent(B, rand, mobile, letters);
  const cz0 = PAV_N[0] + 1,
    cz1 = PAV_S[1] - 1;
  part(0, 2, () => hipRoof(B, CX + CR - 2, BACK - 12, cz0, cz1, PARAPET - 0.3, RIDGE, TILE_DK));
  // close the crescent's roof ends against the pavilions with gable walls
  for (const s of [-1, 1]) {
    const a = s * CTH,
      p = [CX + (CR + 0.5) * Math.cos(a), 0, CZ + (CR + 0.5) * Math.sin(a)];
    box(B.stone, p[0] + 6, PARAPET / 2, p[2] - s * 0.4, 13, PARAPET, 0.8, PORTLAND);
  }
  pavilion(B, PAV_S[0], PAV_S[1], rand, mobile);
  pavilion(B, PAV_N[0], PAV_N[1], rand, mobile);
  part(0, 2, () => turret(B, mobile));
  // Chimney stacks in rows along the ranges (two rows seen from the river).
  part(0, 2, () => {
    for (const [x, z, y1] of COUNTY_STACKS) chimney(B, x, z, MANSARD_TOP - 1, y1);
  });
}
// The stacks on the ranges, [x, z, top] (the wreck leaves their stumps).
const COUNTY_STACKS = (() => {
  const out = [];
  for (let z = SOUTH - 4; z > NORTH + 3; z -= 9.5) {
    if (z < PAV_S[1] + 2 && z > PAV_N[0] - 2) continue;
    if (z > ARCH_S[0] - 1 || z < ARCH_N[1] + 1) continue; // the end bays have their own stacks
    out.push([FRONT + 12, z, 33.5]);
  }
  for (let x = FRONT + 26; x < BACK - 4; x += 17) out.push([x, SOUTH - 9, 33], [x, NORTH + 9, 33]);
  return out;
})();

// R26 HALL: County Hall breaks in three landings (kioskId
// "london-county-hall", footprint and stage from london-city.js, see
// attachCountyHall), the Festival Hall's way: every part is a vertex span
// with the stages it shows in, so a stage only moves vertices (no extra
// draws, nothing rebuilt). 1: cracked and scorched fronts, a hole in the
// north wing's roof, stone and glass at the foot. 2: the turret, the central
// roof and the stacks are down (their stumps, timbers and copper on the
// roofs). 3: a low heap inside the footprint with a few wall stumps. All of
// it stays inside x FRONT..BACK, z NORTH..SOUTH, apart from stones lying
// against the river front, so the Eye's walk and boarding stay clear.
const COUNTY_C = [(FRONT + BACK) / 2, (NORTH + SOUTH) / 2];
function countyHallDamage(B, mobile, piece) {
  const r = rng(1933),
    s = B.stone,
    CRACK_C = hex(0x24211e),
    SCORCH_C = hex(0x2b2723),
    STONES = [PORTLAND, PORTLAND_DK, PORTLAND_SH, GRANITE];
  const west = frame(FRONT, 0, -1, 0), // u = z
    north = frame(0, NORTH, 0, -1), // u = -x
    south = frame(0, SOUTH, 0, 1); // u = x
  // a jagged dark line wandering down a wall plane
  const crack = (f, u, y, d, n, spread = 0.6) => {
    let pu = u,
      py = y;
    for (let k = 0; k < n; k++) {
      const qu = pu + (r() - 0.5) * 2 * spread,
        qy = py - 0.45 - r() * 0.7;
      limb(s, fp(f, pu, py, d), fp(f, qu, qy, d), 0.09 - k * 0.004, 0.08 - k * 0.004, CRACK_C, 3);
      if (!mobile && r() < 0.3) limb(s, fp(f, qu, qy, d), fp(f, qu + (r() - 0.5) * 1.8, qy - 0.6 - r() * 0.7, d), 0.05, 0.035, CRACK_C, 3);
      pu = qu;
      py = qy;
    }
  };
  const scorch = (f, u, y, d, w, h) => fquad(s, f, u - w / 2, u + w / 2, y, y + h, d, tint(SCORCH_C, 0.8 + r() * 0.3));
  const chunk = (x, y, z, size, col) => {
    const sx = size * (0.6 + r() * 0.8),
      sy = size * (0.35 + r() * 0.4),
      sz = size * (0.6 + r() * 0.8);
    box(s, x, y + sy * 0.4, z, sx, sy, sz, tint(col ?? STONES[(r() * STONES.length) | 0], 0.72 + r() * 0.3), r() * Math.PI, (r() - 0.5) * 0.7, (r() - 0.5) * 0.7);
  };
  const strew = (xa, xb, za, zb, y, n, size) => {
    for (let k = 0; k < n; k++) chunk(xa + r() * (xb - xa), y, za + r() * (zb - za), size * (0.5 + r() * 0.7));
  };
  const shards = (xa, xb, za, zb, y, n) => {
    for (let k = 0; k < n; k++) box(B.glass, xa + r() * (xb - xa), y + 0.03, za + r() * (zb - za), 0.3 + r() * 0.6, 0.03, 0.2 + r() * 0.5, GLASS_DK, r() * Math.PI);
  };
  const sheet = (x, y, z, w, d, col) =>
    box(B.roof, x, y, z, w, 0.18, d, tint(col, 0.65 + r() * 0.3), r() * Math.PI, (r() - 0.5) * 0.7, (r() - 0.5) * 0.7);
  const timber = (x, y, z) => limb(s, [x, y, z], [x + (r() - 0.5) * 3, y + 1 + r() * 2.2, z + (r() - 0.5) * 3], 0.12, 0.1, hex(0x3a2c22), 4);
  // the wing fronts between the end bays, the pavilions and the crescent
  const fronts = [
    [ARCH_N[1] + 1, PAV_N[0] - 1],
    [PAV_S[1] + 1, ARCH_S[0] - 1],
  ];
  const onFront = () => {
    const [a, b] = fronts[(r() * 2) | 0];
    return a + r() * (b - a);
  };
  const D = 0.7; // out past the window reveals and rustication

  // ---- first landing: cracked, scorched, a hole in the north roof ----------
  piece(1, 3, () => {
    for (let k = 0; k < (mobile ? 4 : 8); k++) crack(west, onFront(), 9 + r() * 9, D, mobile ? 6 : 9);
    for (let k = 0; k < (mobile ? 2 : 4); k++) crack(north, -BACK + 6 + r() * (BACK - FRONT - 12), 8 + r() * 10, D, mobile ? 5 : 8);
    for (let k = 0; k < (mobile ? 1 : 3); k++) crack(south, FRONT + 6 + r() * (BACK - FRONT - 12), 8 + r() * 10, D, mobile ? 5 : 8);
    for (let k = 0; k < (mobile ? 3 : 6); k++) scorch(west, onFront(), 11 + r() * 6, D + 0.02, 2 + r() * 3, 2 + r() * 3);
    // the north wing's roof broken through next to the Eye: a dark hole
    // ringed by lifted slates, a split stack's stones beside it
    box(B.roof, FRONT + 9, MANSARD_TOP + 0.04, NORTH + 9, 6, 0.08, 5, tint(IRON, 0.8), 0.2);
    for (let k = 0; k < (mobile ? 6 : 12); k++) {
      const a = r() * Math.PI * 2;
      sheet(FRONT + 9 + Math.cos(a) * 3.6, MANSARD_TOP + 0.25, NORTH + 9 + Math.sin(a) * 3.1, 1.2 + r(), 0.8 + r() * 0.6, TILE);
    }
    strew(FRONT + 4, FRONT + 14, NORTH + 3, NORTH + 15, MANSARD_TOP, mobile ? 4 : 8, 0.9);
    // stone and glass fallen against the river front and the north end
    strew(FRONT - 1.6, FRONT - 0.2, NORTH + 2, SOUTH - 2, 0, mobile ? 8 : 16, 0.8);
    strew(FRONT + 2, BACK - 2, NORTH - 1.4, NORTH - 0.2, 0, mobile ? 4 : 8, 0.8);
    shards(FRONT - 1.8, FRONT - 0.2, NORTH + 2, SOUTH - 2, 0.02, mobile ? 10 : 30);
  });
  // ---- second landing: turret, central roof and stacks down ----------------
  piece(2, 3, () => {
    const top = PARAPET - 0.3, // the central block's flat top under its roof
      x0 = CX + CR + 6.4,
      x1 = BACK - 12,
      z0 = PAV_N[0] + 1,
      z1 = PAV_S[1] - 1,
      tx = CX + CR + 15;
    // jagged wall stubs round the opened block, timbers out of them
    const stub = (xa, za, xb, zb) => {
      const len = Math.hypot(xb - xa, zb - za),
        n = Math.max(1, Math.round(len / 3.4));
      for (let k = 0; k < n; k++) {
        if (r() < 0.25) continue;
        const t = (k + 0.5) / n,
          h = 0.8 + r() * 3.6,
          x = xa + (xb - xa) * t,
          z = za + (zb - za) * t;
        box(s, x, top + h / 2, z, Math.abs(xb - xa) > 1 ? len / n - 0.2 : 0.7, h, Math.abs(zb - za) > 1 ? len / n - 0.2 : 0.7, tint(PORTLAND, 0.82 + r() * 0.15), 0, (r() - 0.5) * 0.12, (r() - 0.5) * 0.12);
        if (!mobile && r() < 0.5) timber(x, top + h, z);
      }
    };
    stub(x0, z0, x1, z0);
    stub(x0, z1, x1, z1);
    stub(x1, z0, x1, z1);
    // the turret's broken shaft, its lantern and dome thrown on the roof
    box(s, tx, top + 2.2, CZ, 5.2, 4.4, 5.2, COPPER_DK, 0, 0.05, -0.08);
    box(s, tx + 2, top + 5, CZ + 1.2, 3.6, 1.6, 2.8, tint(COPPER, 0.85), 0.5, 0.3, 0.6);
    box(s, tx + 9, top + 1.2, CZ - 7, 4.2, 2.2, 4.2, COPPER, 0.9, 0.5, 0.25);
    M.compose(V.set(tx + 14, top + 1.3, CZ + 6), Q.setFromEuler(E.set(1.1, 0.4, 0.3)), S.set(1.9, 2.6, 1.9));
    s.geo(DOME, M, COPPER);
    // the fallen roof: tiles, timbers and stone on the block's top
    for (let k = 0; k < (mobile ? 8 : 16); k++) sheet(x0 + 2 + r() * (x1 - x0 - 4), top + 0.3 + r() * 0.8, z0 + 2 + r() * (z1 - z0 - 4), 3 + r() * 4, 2 + r() * 3, k % 3 ? TILE_DK : COPPER);
    if (!mobile) for (let k = 0; k < 18; k++) timber(x0 + 2 + r() * (x1 - x0 - 4), top, z0 + 2 + r() * (z1 - z0 - 4));
    strew(x0 + 1, x1 - 1, z0 + 1, z1 - 1, top, mobile ? 14 : 30, 2.0);
    // the stacks' stumps and their bricks on the mansards
    for (const [x, z] of COUNTY_STACKS) {
      const h = 0.8 + r() * 2.2;
      box(s, x, MANSARD_TOP - 1 + (1 + h) / 2, z, 1.4, 1 + h, 2.2, tint(PORTLAND_DK, 0.9), 0, (r() - 0.5) * 0.15, (r() - 0.5) * 0.15);
      strew(x - 2, x + 2, z - 2, z + 2, MANSARD_TOP, mobile ? 1 : 3, 0.8);
    }
    // the north wing's roof caved in wider
    box(B.roof, FRONT + 9, MANSARD_TOP + 0.06, NORTH + 22, 7, 0.08, 9, tint(IRON, 0.7), -0.15);
    if (!mobile) for (let k = 0; k < 8; k++) timber(FRONT + 6 + r() * 6, MANSARD_TOP, NORTH + 18 + r() * 8);
    // more cracks, and heaps of stone against the river front
    for (let k = 0; k < (mobile ? 3 : 6); k++) crack(west, onFront(), 17 + r() * 3, D + 0.01, mobile ? 8 : 12, 0.8);
    for (let k = 0; k < (mobile ? 3 : 5); k++) {
      const z = onFront();
      strew(FRONT - 1.1, FRONT - 0.3, z - 3, z + 3, 0, mobile ? 3 : 6, 1.0);
    }
    shards(FRONT - 1.8, FRONT - 0.2, NORTH + 2, SOUTH - 2, 0.02, mobile ? 10 : 24);
  });
  // ---- rubble: a low heap of Portland stone, slate, copper and glass ------
  piece(3, 9, () => {
    const x0 = FRONT,
      x1 = BACK,
      z0 = NORTH,
      z1 = SOUTH,
      [cx, cz] = COUNTY_C,
      DUST = hex(0x8a8376),
      beds = [];
    for (let k = 0; k < 4; k++) {
      const f = 0.95 - 0.2 * k,
        bed = {
          x: cx + (k ? (r() - 0.5) * 8 : 0),
          z: cz + (k ? (r() - 0.5) * 10 : 0),
          w: (x1 - x0 - 3) * f,
          d: (z1 - z0 - 3) * f,
          a: k ? (r() - 0.5) * 0.24 : 0,
          top: 0.75 + 0.75 * k,
        };
      beds.push(bed);
      box(s, bed.x, bed.top - 0.45, bed.z, bed.w, 0.9, bed.d, tint(DUST, 0.82 + 0.07 * k), bed.a);
    }
    const bedTop = (x, z) => {
      for (let k = beds.length - 1; k >= 0; k--) {
        const b = beds[k],
          c = Math.cos(b.a),
          sn = Math.sin(b.a),
          lx = (x - b.x) * c - (z - b.z) * sn,
          lz = (x - b.x) * sn + (z - b.z) * c;
        if (Math.abs(lx) < b.w / 2 && Math.abs(lz) < b.d / 2) return b.top;
      }
      return 0;
    };
    const n = mobile ? 110 : 240;
    for (let k = 0; k < n; k++) {
      const size = 1.2 + r() * 3.0,
        m = 0.9 + size * 0.75,
        x = x0 + m + ((r() + r()) / 2) * (x1 - x0 - 2 * m),
        z = z0 + m + ((r() + r()) / 2) * (z1 - z0 - 2 * m);
      chunk(x, Math.max(0, bedTop(x, z) - size * 0.25), z, size);
    }
    for (let k = 0; k < (mobile ? 8 : 16); k++) {
      const x = x0 + 6 + r() * (x1 - x0 - 12),
        z = z0 + 6 + r() * (z1 - z0 - 12);
      sheet(x, bedTop(x, z) + 0.25, z, 3 + r() * 4, 2 + r() * 2.5, k % 2 ? TILE_DK : COPPER);
    }
    // the turret's dome on the heap, slabs pitched on it
    M.compose(V.set(cx - 6, bedTop(cx - 6, CZ) + 0.9, CZ), Q.setFromEuler(E.set(1.3, 0.2, 0.5)), S.set(1.9, 2.6, 1.9));
    s.geo(DOME, M, COPPER);
    box(s, cx + 8, bedTop(cx + 8, cz + 18) + 0.9, cz + 18, 12, 0.55, 7, PORTLAND_DK, 0.4, 0.05, 0.3);
    box(s, cx - 12, bedTop(cx - 12, cz - 26) + 0.8, cz - 26, 10, 0.5, 8, PORTLAND, -0.7, 0.26, -0.1);
    // stumps of the river front and the corners, rusticated stone
    for (let z = z0 + 3; z < z1 - 2; z += 5.4)
      if (r() < 0.45) box(s, x0 + 0.6, 0.8 + r() * 1.2, z, 1.2, 1.6 + r() * 2.4, 3.6 + r() * 1.5, tint(PORTLAND, 0.8 + r() * 0.15), 0, 0, (r() - 0.5) * 0.15);
    for (const [x, z] of [
      [x0 + 1.2, z0 + 1.2],
      [x1 - 1.2, z0 + 1.2],
      [x0 + 1.2, z1 - 1.2],
      [x1 - 1.2, z1 - 1.2],
    ])
      box(s, x, 1.6, z, 2.4, 3.2, 2.4, tint(PORTLAND_DK, 0.85), r() * 0.2);
    shards(x0 + 1, x1 - 1, z0 + 1, z1 - 1, 0.2, mobile ? 24 : 70);
    if (!mobile)
      for (let k = 0; k < 36; k++) {
        const x = x0 + 3 + r() * (x1 - x0 - 6),
          z = z0 + 3 + r() * (z1 - z0 - 6);
        limb(s, [x, bedTop(x, z), z], [x + (r() - 0.5) * 3, bedTop(x, z) + 0.3 + r() * 1.4, z + (r() - 0.5) * 3], 0.06, 0.06, IRON, 3);
      }
  });
}

// -- Queen's Walk -------------------------------------------------------------
function walkPaving(B) {
  const y = 0.03,
    P = B.paving,
    col = [0.34, 0.34, 0.36];
  // in front of County Hall, then wider past the Eye and through the market
  P.quad([RIVER_EDGE, y, SOUTH + 6], [FRONT, y, SOUTH + 6], [FRONT, y, NORTH], [RIVER_EDGE, y, NORTH], col);
  P.quad([RIVER_EDGE, y, NORTH], [188, y, NORTH], [188, y, MARKET_Z1 - 6], [RIVER_EDGE, y, MARKET_Z1 - 6], col);
  // forecourt inside the crescent
  const n = 24;
  for (let k = 0; k < n; k++) {
    const p = -CTH + (2 * CTH * k) / n,
      q = -CTH + (2 * CTH * (k + 1)) / n;
    P.tri([FRONT, y, CZ], [CX + CR * Math.cos(q), y, CZ + CR * Math.sin(q)], [CX + CR * Math.cos(p), y, CZ + CR * Math.sin(p)], [0.74, 0.73, 0.7]);
  }
  // granite kerb and edge strip at the river wall
  box(B.stone, RIVER_EDGE + 0.4, 0.06, (SOUTH + 6 + MARKET_Z1 - 6) / 2, 0.8, 0.1, SOUTH + 6 - (MARKET_Z1 - 6), GRANITE);
}

// The Eye's lowest capsules swing down over the walk's river edge here:
// the parapet stops and the lamp line steps inland round them.
const EYE_GAP = [-62, -28],
  EYE_LAMP_GAP = [-72, -18],
  EYE_LINE = 163.5;
// Glazed pavilion at the north end of County Hall's river front (lit
// ground-floor glass in the 18:12 frame; layout and size are a guess).
// DC36: north of the ticket office arch's steps (it stood in front of them).
const GLASS_PAV = { x0: 170.6, x1: FRONT - 0.2, z0: -69.6, z1: -57.6, h: 4.4 };

/** Granite parapet: plinth, panelled dado between dies, moulded coping. */
function parapet(B, z0, z1, mobile) {
  const s = B.stone,
    x = RIVER_EDGE + 0.45,
    L = Math.abs(z1 - z0),
    zc = (z0 + z1) / 2;
  box(s, x, 0.12, zc, 0.95, 0.24, L, GRANITE_DK); // plinth
  box(s, x, 0.66, zc, 0.62, 0.9, L, PORTLAND_DK); // dado
  box(s, x, 1.15, zc, 0.86, 0.09, L, PORTLAND); // coping
  box(s, x, 1.235, zc, 0.74, 0.08, L, tint(PORTLAND, 1.04));
  box(s, x, 1.07, zc, 0.7, 0.06, L, PORTLAND_SH); // drip under the coping
  const n = Math.max(1, Math.round(L / 3.2)),
    step = L / n,
    lo = Math.min(z0, z1);
  for (let k = 0; k <= n; k++) {
    const z = lo + k * step;
    box(s, x, 0.62, z, 0.74, 0.86, 0.42, PORTLAND); // die
    if (!mobile && k < n) {
      // sunk panel faces on the walk side
      box(s, x + 0.315, 0.66, z + step / 2, 0.02, 0.5, step - 0.9, PORTLAND_SH);
    }
  }
}

/** Ornate cast-iron lamp standard on a granite pedestal, with its globe. */
function lamp(B, x, z, mobile, onWall = true) {
  const s = B.stone,
    y0 = onWall ? 1.55 : 1.1;
  box(s, x, y0 / 2, z, 1.4, y0, 1.4, GRANITE);
  box(s, x, y0 + 0.05, z, 1.62, 0.12, 1.62, GRANITE_DK);
  box(s, x, 0.12, z, 1.6, 0.24, 1.6, GRANITE_DK);
  post(s, x, y0 + 0.1, z, 0.36, y0 + 0.8, IRON, 8, 0.6);
  post(s, x, y0 + 0.8, z, 0.13, y0 + 4.4, IRON, mobile ? 6 : 10, 0.72);
  if (!mobile) {
    // twisted rings and the dolphin-like scrolls round the foot
    for (let k = 0; k < 2; k++) post(s, x, y0 + 1.6 + k * 1.4, z, 0.17, y0 + 1.7 + k * 1.4, IRON, 6);
    for (let k = 0; k < 3; k++) {
      const a = (k * Math.PI * 2) / 3 + 0.5;
      limb(s, [x + Math.cos(a) * 0.5, y0 + 0.12, z + Math.sin(a) * 0.5], [x + Math.cos(a) * 0.12, y0 + 1.3, z + Math.sin(a) * 0.12], 0.1, 0.05, IRON, 4);
    }
  }
  // lantern: cage, warm glass globe and crown
  post(s, x, y0 + 4.4, z, 0.24, y0 + 4.58, IRON, 8);
  ball(B.light, x, y0 + 5.0, z, 0.42, WARM, mobile ? 1 : 0);
  if (!mobile) for (let k = 0; k < 4; k++) limb(s, [x, y0 + 4.58, z], [x + Math.cos(k * 1.571) * 0.44, y0 + 5.0, z + Math.sin(k * 1.571) * 0.44], 0.025, 0.025, IRON, 3);
  bulb(B.bulbs, x, y0 + 5.0, z, 2.4, [1.0, 0.68, 0.32]);
  post(s, x, y0 + 5.38, z, 0.34, y0 + 5.52, IRON, 8, 0.55);
  post(s, x, y0 + 5.52, z, 0.06, y0 + 5.95, IRON, 4);
  glint(B, onWall ? x + 1.1 : x - 1.0, z, y0 + 5.0, [0.9, 0.6, 0.28]);
}

/** Reflection of a light in the wet paving: a streak sprite at its foot. */
function glint(B, x, z, h, col) {
  B.bulbs.push(x, 0.08, z, col[0] * 1.8, col[1] * 1.8, col[2] * 1.8, -h * 1.6);
}

/** Granite cube seats like those by the Eye pier. */
function cubeSeat(B, x, z, rand) {
  const w = 0.75 + rand() * 0.2;
  box(B.stone, x, 0.36, z, w, 0.72, w, tint(GRANITE, 0.95 + rand() * 0.15), rand() * 0.3);
}

/** Queen's Walk bench: cast-iron ends, timber slats, faces the river. */
function bench(B, x, z, mobile) {
  const t = B.timber;
  for (const dz of [-0.9, 0.9]) {
    box(B.stone, x, 0.24, z + dz, 0.55, 0.48, 0.08, IRON);
    box(B.stone, x + 0.24, 0.65, z + dz, 0.08, 0.6, 0.08, IRON);
  }
  for (let k = 0; k < (mobile ? 1 : 3); k++) box(t, x - 0.16 + k * 0.16, 0.46, z, 0.13, 0.04, 2.0, WOOD);
  for (let k = 0; k < (mobile ? 1 : 2); k++) box(t, x + 0.25, 0.65 + k * 0.17, z, 0.04, 0.12, 2.0, WOOD, 0, 0, -0.15);
}

/** Lit glass pavilion against County Hall's north wing. */
function glassPavilion(B, rand, mobile) {
  const { x0, x1, z0, z1, h } = GLASS_PAV,
    s = B.stone,
    G = B.glass,
    L = B.light,
    zc = (z0 + z1) / 2,
    w = z1 - z0;
  // lit interior behind the glass: back wall, ceiling glow, a counter
  for (let z = z0 + 0.3; z < z1 - 0.5; z += 2.6) {
    // shop bays: warm displays with dark frames between them
    L.quad([x1 - 0.1, 0.4, z + 2.2], [x1 - 0.1, 0.4, z], [x1 - 0.1, h - 0.7, z], [x1 - 0.1, h - 0.7, z + 2.2], tint([0.9, 0.58, 0.3], 0.6 + rand() * 0.5));
    for (const sy of [1.2, 2.1]) box(B.timber, x1 - 0.35, sy, z + 1.1, 0.4, 0.06, 2.0, WOOD_DK);
  }
  box(s, x1 - 0.05, h / 2, (z0 + z1) / 2, 0.08, h, z1 - z0, GRANITE_DK);
  L.quad([x0 + 0.2, h - 0.35, z1 - 0.2], [x1 - 0.2, h - 0.35, z1 - 0.2], [x1 - 0.2, h - 0.35, z0 + 0.2], [x0 + 0.2, h - 0.35, z0 + 0.2], [0.9, 0.72, 0.5]);
  box(B.timber, x1 - 1.4, 0.55, zc, 0.8, 1.1, w * 0.5, WOOD_DK);
  for (let k = 0; k < (mobile ? 2 : 5); k++) person(B, x0 + 1.2 + rand() * (x1 - x0 - 2.6), z0 + 1 + rand() * (w - 2), rand, mobile, rand() * 6.28);
  // blue accent strip along the head, as in the frame
  L.quad([x0 - 0.06, h - 0.55, z0 + 0.3], [x0 - 0.06, h - 0.55, z1 - 0.3], [x0 - 0.06, h - 0.45, z1 - 0.3], [x0 - 0.06, h - 0.45, z0 + 0.3], [0.25, 0.6, 1.6]);
  // glazing on the walk side and the north end, frameless panes
  G.quad([x0, 0.05, z1], [x0, 0.05, z0], [x0, h - 0.4, z0], [x0, h - 0.4, z1], GLASS);
  G.quad([x0, 0.05, z0], [x1, 0.05, z0], [x1, h - 0.4, z0], [x0, h - 0.4, z0], GLASS);
  G.quad([x1, 0.05, z1], [x0, 0.05, z1], [x0, h - 0.4, z1], [x1, h - 0.4, z1], GLASS);
  // slim mullions, transoms, and a deep flat roof with a stone fascia
  for (let z = z0; z <= z1 + 0.01; z += 2) box(s, x0, (h - 0.4) / 2, z, 0.08, h - 0.4, 0.08, IRON);
  for (let x = x0 + 2; x < x1; x += 2) for (const z of [z0, z1]) box(s, x, (h - 0.4) / 2, z, 0.08, h - 0.4, 0.08, IRON);
  box(s, x0 + 0.02, 2.6, zc, 0.06, 0.06, w, IRON);
  box(s, (x0 + x1) / 2 - 0.2, h - 0.2, zc, x1 - x0 + 0.8, 0.4, w + 0.8, PORTLAND);
  box(s, (x0 + x1) / 2 - 0.2, 0.03, zc, x1 - x0, 0.06, w, GRANITE_DK);
  glint(B, x0 - 0.6, zc - 3, 3.5, [0.7, 0.5, 0.3]);
  glint(B, x0 - 0.6, zc + 3, 3.5, [0.7, 0.5, 0.3]);
}

function riverWall(B, rand, mobile) {
  // Stone parapet from the bridge ramp past County Hall and the Eye, with a
  // lamp standard on a pedestal every 12 m and warm festoons scalloped
  // between them all the way to the market; iron railings by Jubilee
  // Gardens. Gaps: the dinosaur's ramp by the bridge and the Eye's
  // lowest capsules, where the lamp line steps inland.
  const s = B.stone;
  parapet(B, EYE_GAP[1], RAMP_Z0, mobile);
  parapet(B, EYE_Z0 - 2, EYE_GAP[0], mobile);
  parapet(B, RAMP_Z1, SOUTH + 6, mobile);
  const chain = []; // [x, z, onWall]
  for (let z = RAMP_Z0 - 1; z > MARKET_Z1 - 2; z -= 12) {
    if (z < EYE_LAMP_GAP[1] && z > EYE_LAMP_GAP[0]) continue;
    chain.push([RIVER_EDGE + 0.45, z, true]);
  }
  // inland line round the Eye, between its capsules and County Hall
  const inland = [];
  for (let z = EYE_LAMP_GAP[1] + 2; z > EYE_LAMP_GAP[0] - 2; z -= 11) inland.push([EYE_LINE, z, false]);
  const at = chain.findIndex((c) => c[1] < EYE_LAMP_GAP[0]);
  chain.splice(at, 0, ...inland);
  for (const [x, z, w] of chain) lamp(B, x, z, mobile, w);
  // festoon swags lamp to lamp with a visible flex
  for (let k = 0; k + 1 < chain.length; k++) {
    const [ax, az, aw] = chain[k],
      [bx, bz, bw] = chain[k + 1],
      ya = (aw ? 1.55 : 1.1) + 4.5,
      yb = (bw ? 1.55 : 1.1) + 4.5;
    swag(B, [ax, ya, az], [bx, yb, bz], 1.5, mobile ? 14 : 28, mobile);
  }
  // seating: benches facing the river between lamps, cube seats by the Eye
  for (let k = 0; k + 1 < chain.length; k++) {
    const [ax, az, aw] = chain[k],
      [, bz, bw] = chain[k + 1];
    if (!aw || !bw) continue;
    const z = (az + bz) / 2;
    if (z < MARKET_Z0 + 2) continue;
    if (k % 2 === 0) bench(B, ax + 1.4, z, mobile);
  }
  for (let k = 0; k < (mobile ? 6 : 12); k++) cubeSeat(B, EYE_LINE + 2.5 + rand() * 4, EYE_LAMP_GAP[1] - 4 - rand() * 46, rand);
  // globe lamps on short posts along the County Hall frontage
  for (let z = SOUTH - 3; z > NORTH + 2; z -= 7.5) {
    if (z < PAV_S[1] + 1 && z > PAV_N[0] - 1) continue;
    if (z < GLASS_PAV.z1 + 1 && z > GLASS_PAV.z0 - 1) continue;
    const x = FRONT - 2.2;
    post(s, x, 0, z, 0.1, 3.1, IRON, 6, 0.8);
    post(s, x, 0, z, 0.2, 0.5, IRON, 6, 0.7);
    ball(B.light, x, 3.45, z, 0.34, WARM, mobile ? 1 : 0);
    bulb(B.bulbs, x, 3.45, z, 1.8, [0.95, 0.66, 0.32]);
    glint(B, x - 0.6, z, 3.45, [0.8, 0.55, 0.26]);
  }
  // crescent forecourt: globes on the podium's flanks, and swags across it
  for (const a of [-CTH + 0.18, CTH - 0.18]) {
    const x = CX + (CR - 1.4) * Math.cos(a),
      z = CZ + (CR - 1.4) * Math.sin(a);
    post(s, x, 0, z, 0.12, 4.2, IRON, 6, 0.8);
    ball(B.light, x, 4.6, z, 0.4, WARM, mobile ? 1 : 0);
    bulb(B.bulbs, x, 4.6, z, 1.8, [0.9, 0.62, 0.3]);
  }
  for (let k = 0; k < 5; k++) {
    const a = -CTH + 0.18 + ((2 * CTH - 0.36) * k) / 5,
      b2 = -CTH + 0.18 + ((2 * CTH - 0.36) * (k + 1)) / 5;
    festoon(B, [CX + (CR - 0.2) * Math.cos(a), POD + 0.3, CZ + (CR - 0.2) * Math.sin(a)], [CX + (CR - 0.2) * Math.cos(b2), POD + 0.3, CZ + (CR - 0.2) * Math.sin(b2)], 0.9, mobile ? 8 : 16);
  }
  glassPavilion(B, rand, mobile);
  // railing panels north of the parapet: alpha-tested bars
  const r = B.rail;
  const z0 = EYE_Z0 - 2,
    z1 = MARKET_Z1 - 6,
    y0 = 0.05,
    y1 = 1.15,
    x = RIVER_EDGE + 0.3;
  r.quad([x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0], IRON);
  r.quad([x + 0.02, y0, z1], [x + 0.02, y0, z0], [x + 0.02, y1, z0], [x + 0.02, y1, z1], IRON);
  box(s, x, y1 + 0.03, (z0 + z1) / 2, 0.09, 0.07, z0 - z1, IRON);
}

/** Festoon with its flex: a thin dark cable and big warm bulbs on it. */
function swag(B, a, b, sag, n, mobile) {
  const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
  const segs = mobile ? 4 : 8;
  for (let k = 0; k < segs; k++) limb(B.stone, at(k / segs), at((k + 1) / segs), 0.025, 0.025, IRON, 3);
  for (let k = 1; k < n; k++) {
    const p = at(k / n);
    bulb(B.bulbs, p[0], p[1] - 0.08, p[2], 0.26, BULB);
  }
  // a couple of their reflections in the wet stone
  for (const t of [0.3, 0.7]) {
    const p = at(t);
    glint(B, p[0], p[2], p[1] * 0.8, [0.55, 0.38, 0.17]);
  }
}

/** London plane in early December: pale mottled trunk, a few yellow leaves. */
function plane(B, x, z, rand, mobile, h = 1) {
  const s = B.stone,
    trunkTop = 3.4 * h,
    seg = mobile ? 4 : 5;
  limb(s, [x, 0, z], [x + 0.1, trunkTop, z], 0.32 * h, 0.24 * h, BARK, seg + 2);
  const limbs = mobile ? 4 : 5;
  for (let k = 0; k < limbs; k++) {
    const a = (k / limbs) * Math.PI * 2 + rand() * 0.8,
      spread = (2.2 + rand() * 1.4) * h,
      up = (4.2 + rand() * 2) * h;
    const p0 = [x + 0.1, trunkTop, z],
      p1 = [x + Math.cos(a) * spread, trunkTop + up, z + Math.sin(a) * spread];
    limb(s, p0, p1, 0.17 * h, 0.09 * h, k % 2 ? BARK : BARK_PALE, seg);
    const twigs = 2;
    for (let j = 0; j < twigs; j++) {
      const b = a + (rand() - 0.5) * 1.6,
        l = (1.6 + rand() * 1.8) * h;
      const p2 = [p1[0] + Math.cos(b) * l, p1[1] + (1 + rand() * 1.6) * h, p1[2] + Math.sin(b) * l];
      limb(s, p1, p2, 0.08 * h, 0.03 * h, BARK, 4);
      // remaining leaves: a few small clumps (December photos show them)
      for (let n = mobile ? 3 : 7; n-- > 0; )
        bulb(B.leaves, p1[0] + (p2[0] - p1[0]) * (0.3 + 0.8 * rand()) + rand() - 0.5, p1[1] + (p2[1] - p1[1]) * rand() + rand() * 0.8, p1[2] + (p2[2] - p1[2]) * (0.3 + 0.8 * rand()) + rand() - 0.5, 0.32, tint(LEAF, 0.6 + rand() * 0.6));
    }
  }
}

/** Southbank Centre's tall white light pole with a disc head and banner. */
function bannerPole(B, x, z, mobile) {
  const s = B.stone;
  limb(s, [x, 0, z], [x - 0.35, 8.6, z], 0.15, 0.11, WHITE_PAINT, mobile ? 6 : 10);
  post(s, x - 0.38, 8.6, z, 0.9, 8.85, WHITE_PAINT, mobile ? 10 : 18);
  // ring of lamps under the disc
  for (let k = 0; k < (mobile ? 6 : 10); k++) {
    const a = (k / (mobile ? 6 : 10)) * Math.PI * 2;
    bulb(B.bulbs, x - 0.38 + Math.cos(a) * 0.6, 8.55, z + Math.sin(a) * 0.6, 0.12, BULB);
  }
  // yellow banner on two arms
  box(s, x - 0.18, 6.55, z + 0.45, 0.04, 0.05, 0.9, IRON);
  box(s, x - 0.08, 4.15, z + 0.45, 0.04, 0.05, 0.9, IRON);
  box(s, x - 0.12, 5.35, z + 0.6, 0.03, 2.3, 0.7, YELLOW);
}

/** Catenary string of warm festoon bulbs. */
function festoon(B, a, b, sag, n, col = BULB, size = 0.16) {
  for (let k = 1; k < n; k++) {
    const t = k / n,
      y = a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t);
    bulb(B.bulbs, a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t, size, col);
  }
}

/** A timber Christmas market chalet; x is its back wall, face +1 east. */
function chalet(B, c, rand, mobile) {
  const { x, z, w, face, bar } = c,
    d = CHALET_D,
    T_ = B.timber,
    s = B.stone,
    L = B.light,
    H = 2.45,
    cx = x + face * (d / 2),
    hz = w / 2;
  const wood = tint(WOOD_DK, 0.9 + rand() * 0.45);
  // walls, open above the counter
  box(T_, x + face * 0.06, H / 2, z, 0.12, H, w, wood); // back
  box(T_, cx, H / 2, z - hz + 0.06, d, H, 0.12, wood); // ends
  box(T_, cx, H / 2, z + hz - 0.06, d, H, 0.12, wood);
  box(T_, x + face * (d - 0.06), 0.55, z, 0.12, 1.1, w, tint(wood, 0.92)); // counter front
  box(T_, x + face * (d + 0.08), 1.12, z, 0.42, 0.07, w - 0.2, tint(WOOD, 0.8)); // counter top
  box(T_, x + face * (d - 0.06), H - 0.15, z, 0.14, 0.3, w, wood); // header
  // warm lit back: a glowing back wall, a lamp sprite under the roof and a
  // spill of light on the counter
  const bx = x + face * 0.13,
    glow = tint(SHOP, 0.75 + rand() * 0.35);
  L.quad([bx, 1.0, z + face * (hz - 0.15)], [bx, 1.0, z - face * (hz - 0.15)], [bx, H - 0.25, z - face * (hz - 0.15)], [bx, H - 0.25, z + face * (hz - 0.15)], glow);
  for (let k = 0; k < (bar ? 3 : 2); k++) bulb(B.bulbs, x + face * 1.2, H - 0.35, z - hz + ((k + 0.5) * w) / (bar ? 3 : 2), 1.3, [1.1, 0.75, 0.38]);
  L.quad([x + face * (d + 0.3), 1.16, z + face * (hz - 0.2)], [x + face * (d + 0.3), 1.16, z - face * (hz - 0.2)], [x + face * (d - 0.1), 1.16, z - face * (hz - 0.2)], [x + face * (d - 0.1), 1.16, z + face * (hz - 0.2)], tint(SHOP, 0.35));
  // shelves and goods: jars, boxes, mugs, baubles, scarves (bars: bottles)
  const goods = bar ? BAR_GOODS : GOODS[c.i % GOODS.length];
  for (const sy of [1.35, 1.85]) box(T_, x + face * 0.35, sy - 0.03, z, 0.42, 0.05, w - 0.3, WOOD);
  const n = mobile ? Math.round(w * 2) : Math.round(w * 4);
  for (let k = 0; k < n; k++) {
    const gz = z - hz + 0.3 + ((w - 0.6) * (k + 0.5)) / n,
      sy = k % 2 ? 1.35 : 1.85,
      col = tint(goods[(k * 7 + c.i) % goods.length], 0.7 + rand() * 0.5),
      gx = x + face * (0.28 + rand() * 0.15);
    const gw = k % 3 === 0 ? 0.12 : 0.2 + rand() * 0.08,
      gh = k % 3 === 0 ? 0.22 + rand() * 0.1 : 0.12 + rand() * 0.12,
      fx = gx + face * 0.1;
    // a card facing the lane and its top: jars, boxes, cheeses, baubles
    L.quad([fx, sy, gz + face * gw], [fx, sy, gz - face * gw], [fx, sy + gh, gz - face * gw], [fx, sy + gh, gz + face * gw], col);
    L.quad([fx, sy + gh, gz - gw], [fx, sy + gh, gz + gw], [fx - face * 0.18, sy + gh, gz + gw], [fx - face * 0.18, sy + gh, gz - gw], tint(col, 1.15));
  }
  // goods on the counter
  for (let k = 0; k < (mobile ? 2 : 4); k++) box(T_, x + face * (d + 0.02), 1.22, z - hz + 0.5 + ((w - 1) * k) / 3, 0.3, 0.12, 0.3, tint(goods[(k + c.i) % goods.length], 0.8));
  // hanging items along the header (stars, wreaths, scarves)
  if (!mobile)
    for (let k = 0, m = Math.round(w * 2); k < m; k++) {
      const hz2 = z - hz + 0.35 + ((w - 0.7) * k) / Math.max(1, m - 1),
        hx = x + face * (d - 0.2);
      L.quad([hx, H - 0.62, hz2 + face * 0.06], [hx, H - 0.62, hz2 - face * 0.06], [hx, H - 0.42, hz2 - face * 0.06], [hx, H - 0.42, hz2 + face * 0.06], tint(goods[(k + 3) % goods.length], 0.75));
    }
  // shutter propped up as an awning
  box(T_, x + face * (d + 0.55), H + 0.02, z, 1.15, 0.06, w - 0.1, tint(WOOD_DK, 1.1), 0, 0, face * 0.45);
  // pitched felt roof, ridge along z, generous overhang
  const ov = 0.35,
    ry = H + 0.95,
    xa = x - face * ov,
    xb = x + face * (d + ov),
    xm = x + (face * d) / 2;
  for (const p of [xa, xb]) {
    const zs = [z - hz - ov, z + hz + ov];
    const A = [p, H - 0.05, zs[0]],
      Bq = [p, H - 0.05, zs[1]],
      C = [xm, ry, zs[1]],
      D = [xm, ry, zs[0]];
    if (p > xm) T_.quad(A, D, C, Bq, FELT);
    else T_.quad(Bq, C, D, A, FELT);
  }
  for (const zz of [z - hz, z + hz]) {
    const A = [x, H, zz],
      Bq = [x + face * d, H, zz],
      C = [xm, ry - 0.05, zz];
    if ((zz < z ? -1 : 1) * face > 0) T_.tri(A, Bq, C, wood);
    else T_.tri(Bq, A, C, wood);
  }
  // sign board, fir garland, bulbs along the eave and hanging strands
  box(T_, x + face * (d + ov - 0.05), H + 0.35, z, 0.06, 0.42, Math.min(w - 0.6, 2.4), CREAM);
  box(s, x + face * (d + ov - 0.05), H - 0.12, z, 0.16, 0.16, w + ov * 2, FIR);
  // swagged fir garland across the front with red and gold baubles
  const gx = x + face * (d + ov + 0.02),
    ng = Math.round(w * (mobile ? 3 : 9));
  for (let k = 0; k <= ng; k++) {
    const t = k / ng,
      sc = (t * Math.round(w / 1.2)) % 1,
      gy = H - 0.1 - 0.35 * Math.sin(sc * Math.PI),
      gz = z - hz - ov + (w + ov * 2) * t;
    bulb(B.leaves, gx, gy, gz, 0.26, tint(FIR_LIT, 0.8 + rand() * 0.4));
    bulb(B.leaves, gx, gy + 0.1, gz + 0.06, 0.2, tint(FIR_LIT, 0.6 + rand() * 0.3));
    if (k % 3 === 1) bulb(B.leaves, gx + face * 0.1, gy - 0.14, gz, 0.13, rand() < 0.6 ? [1.6, 0.15, 0.18] : [1.8, 1.3, 0.4]);
  }
  // wreath on the counter front
  M.compose(V.set(x + face * (d + 0.02), 0.6, z), Q.setFromEuler(E.set(0, Math.PI / 2, 0)), S.set(0.32, 0.32, 0.6));
  s.geo(TORUS, M, FIR);
  ball(s, x + face * (d + 0.06), 0.3, z, 0.06, hex(0xb01c22), 1);
  const nb = Math.round(w * (mobile ? 2 : 4));
  for (let k = 0; k <= nb; k++) {
    const bz = z - hz - ov + ((w + ov * 2) * k) / nb;
    bulb(B.bulbs, x + face * (d + ov), H - 0.22 - 0.07 * Math.abs(Math.sin((k / nb) * Math.PI * Math.round(w))), bz, 0.14, BULB);
    if (!mobile && k % 2 === 0 && c.i % 3 !== 1) for (let j = 1; j <= 3; j++) bulb(B.bulbs, x + face * (d + ov), H - 0.22 - j * 0.22, bz, 0.1, BULB);
  }
  if (bar)
    for (const t of [-1.6, 1.6]) {
      const tx = x + face * (d + 1.9);
      post(T_, tx, 0, z + t, 0.05, 1.05, WOOD_DK, 6);
      post(T_, tx, 1.05, z + t, 0.42, 1.12, WOOD, 10);
    }
}
const GOODS = [
  [hex(0xb8322a), hex(0x2f6b3a), hex(0xe9e0c8), hex(0xc9a24a), hex(0x7a2a2a)], // Christmas decorations
  [hex(0xd9c27a), hex(0xe6d8a8), hex(0xa36b2f), hex(0x8a3b1f), hex(0xf0e6c8)], // cheese, bread, fudge
  [hex(0x3a5a8a), hex(0x8a2f4a), hex(0xd8c8a0), hex(0x4c6b4a), hex(0xb06a3a)], // knitwear, scarves
  [hex(0x6a3f8a), hex(0xd8a43a), hex(0x2f8a7a), hex(0xe0e0e0), hex(0xb8322a)], // candles, crafts
];
const BAR_GOODS = [hex(0x5a2a1a), hex(0x2f4a2a), hex(0xd8b04a), hex(0x8a1f2a), hex(0xe8e0d0)];

/** A standing figure in winter clothes, some under umbrellas (rain). */
function person(B, x, z, rand, mobile, yaw = 0) {
  const s = B.stone,
    h = 1.6 + rand() * 0.25,
    coat = COATS[Math.floor(rand() * COATS.length)],
    legs = rand() < 0.7 ? hex(0x1c1e24) : hex(0x3a3f4a);
  const sx = Math.cos(yaw) * 0.1,
    sz = Math.sin(yaw) * 0.1;
  box(s, x - sz, h * 0.24, z + sx, 0.15, h * 0.48, 0.16, legs, -yaw);
  box(s, x + sz, h * 0.24, z - sx, 0.15, h * 0.48, 0.16, legs, -yaw);
  post(s, x, h * 0.42, z, 0.24, h * 0.82, coat, mobile ? 5 : 6, 0.78, true);
  ball(s, x, h * 0.9, z, 0.11, SKIN[Math.floor(rand() * SKIN.length)], 1);
  if (rand() < 0.35) post(s, x, h * 0.93, z, 0.12, h * 1.0, rand() < 0.5 ? hex(0x8a1f2a) : hex(0x2a2d33), 5, 1, true); // hat
  if (rand() < 0.4) {
    // umbrella held over the head
    post(s, x + 0.12, h * 0.55, z, 0.015, h + 0.35, IRON, 3);
    M.compose(V.set(x + 0.12, h + 0.3, z), Q.identity(), S.set(0.55, 0.28, 0.55));
    s.geo(UMBRELLA, M, UMBRELLAS[Math.floor(rand() * UMBRELLAS.length)]);
  }
}
const COATS = [hex(0x1f2433), hex(0x26282c), hex(0x3a3a3e), hex(0x8a6a4a), hex(0x5a2228), hex(0x3d4a35), hex(0x2a3a5a), hex(0xa8a296)];
const SKIN = [hex(0xe0b89a), hex(0xc69472), hex(0x8d5a3c), hex(0x5c3a26), hex(0xf0cdb4)];
const UMBRELLAS = [hex(0x111214), hex(0x111214), hex(0x1d2a4a), hex(0x7a1a1a), hex(0x2a4a3a), hex(0xd8d0c0)];
const UMBRELLA = new T.ConeGeometry(1, 1, 8, 1, false);

// DC38: where each chalet's vertices and sprites sit in the shared buckets,
// so one can be hidden (and its broken boards shown) without its own draw.
const KIOSK_BUCKETS = ["stone", "timber", "light"],
  KIOSK_SPRITES = ["bulbs", "leaves"];
function mark(B) {
  const m = {};
  for (const k of KIOSK_BUCKETS) m[k] = B[k].count;
  for (const k of KIOSK_SPRITES) m[k] = B[k].length / 7;
  return m;
}
function span(B, from) {
  const to = mark(B),
    out = {};
  for (const k in from) if (to[k] > from[k]) out[k] = [from[k], to[k]];
  return out;
}
// The wreck of a chalet: low broken boards, a fallen roof panel, the counter
// top snapped, a few spilled goods. Built hidden; shown when smashed.
function chaletWreck(B, c, rand) {
  const { x, z, w, face } = c,
    d = CHALET_D,
    T_ = B.timber,
    wood = tint(WOOD_DK, 0.75 + rand() * 0.3);
  const ry = () => (rand() - 0.5) * 1.2;
  // the roof panel, lying tilted on the debris
  box(T_, x + face * d * 0.5, 0.35, z + (rand() - 0.5) * 0.6, d + 0.4, 0.06, w * 0.9, FELT, ry() * 0.3, 0, face * 0.22);
  // wall boards strewn low
  for (let k = 0; k < Math.round(w * 2.2); k++) {
    const bz = z + (rand() - 0.5) * (w + 1.0),
      bx = x + face * (rand() * (d + 1.2));
    box(T_, bx, 0.05 + rand() * 0.22, bz, 0.12 + rand() * 0.1, 0.05, 0.9 + rand() * 1.3, tint(wood, 0.85 + rand() * 0.3), rand() * Math.PI, (rand() - 0.5) * 0.5, (rand() - 0.5) * 0.4);
  }
  // stumps of the corner posts and the snapped counter top
  for (const t of [-1, 1]) box(T_, x + face * 0.1, 0.25, z + t * (w / 2 - 0.1), 0.14, 0.5, 0.14, wood, 0, 0, face * 0.3);
  box(T_, x + face * (d + 0.2), 0.42, z - w * 0.2, 0.42, 0.07, w * 0.55, tint(WOOD, 0.8), 0.25, 0, face * 0.5);
  // spilled goods and a torn sign board
  for (let k = 0; k < 4; k++) box(T_, x + face * (d + 0.4 + rand() * 0.9), 0.08, z + (rand() - 0.5) * w, 0.22, 0.14, 0.22, tint(GOODS[c.i % GOODS.length][k % 3], 0.8), rand() * 3);
  box(T_, x + face * (d + 0.9), 0.06, z + 0.3, 0.06, 0.4, Math.min(w - 0.6, 2.2), CREAM, 0, 0, face * 1.45);
}
function market(B, rand, mobile, kiosks = []) {
  const layout = chaletLayout();
  for (const c of layout) {
    const m0 = mark(B);
    chalet(B, c, rand, mobile);
    const whole = span(B, m0),
      m1 = mark(B);
    chaletWreck(B, c, rand);
    kiosks.push({ c, whole, wreck: span(B, m1) });
  }
  // overhead canopy: strings sagging across the lane between the rows'
  // eaves, long strands sagging along it, and short drops between
  const xa = ROW_A + CHALET_D + 0.35,
    xb = ROW_B - CHALET_D - 0.35,
    step = mobile ? 6 : 3.5,
    hi = 4.0;
  const lanes = mobile ? [0.5] : [0.25, 0.5, 0.75];
  for (let z = MARKET_Z0 - 3; z > MARKET_Z1 + 2; z -= step) {
    festoon(B, [xa, hi, z], [xb, hi, z - step / 2], 0.55, mobile ? 8 : 14);
    for (const t of lanes) {
      const xx = xa + (xb - xa) * t;
      festoon(B, [xx, hi - 0.4, z], [xx, hi - 0.4, z - step], 0.35, mobile ? 4 : 8, BULB, 0.12);
      if (!mobile) for (let j = 1; j <= 4; j++) bulb(B.bulbs, xx + 0.2, hi - 0.6 - j * 0.25, z - step / 2, 0.09, BULB);
    }
  }
  // Winter Light over the lane: tall purple outlines hung from the canopy
  for (let z = MARKET_Z0 - 8, k = 0; z > MARKET_Z1 + 6; z -= mobile ? 24 : 12, k++) {
    const xm = (xa + xb) / 2 + (k % 2 ? 1.2 : -1.2);
    neonRect(B, xm, z, hi + 0.3, 1.1, 2.4, Math.PI / 2 + (k % 3) * 0.5, PURPLE);
  }
  // people: browsing at the counters and walking the lane
  for (const c of layout) {
    if (rand() < (mobile ? 0.3 : 0.55)) person(B, c.x + c.face * (CHALET_D + 0.75 + rand() * 0.3), c.z + (rand() - 0.5) * (c.w - 1), rand, mobile, c.face > 0 ? Math.PI : 0);
    if (c.bar && !mobile) person(B, c.x + c.face * (CHALET_D + 1.9), c.z + 2.3, rand, mobile);
  }
  for (let k = 0; k < (mobile ? 8 : 16); k++) person(B, (xa + xb) / 2 + (rand() - 0.5) * 2.6, MARKET_Z0 - 4 - rand() * (MARKET_Z0 - MARKET_Z1 - 8), rand, mobile, rand() * 6.28);
  return layout;
}

// -- Royal Festival Hall (DC42 BANK) -------------------------------------------
// Leslie Martin, Robert Matthew and Peter Moro, 1951; river front re-clad
// 1962-65. References (Wikimedia Commons, read 2026-12-15): "Royal Festival
// Hall (1).jpg" and "Royal Festival Hall, Belvedere Road (1).jpg" (the river
// front from the north bank), "Royal Festival Hall as seen from outside the
// Hayward Gallery.jpg" (the north block on its pilotis) and "Southbank Centre
// aerial photo.jpg" (the green copper vault). What was taken: a podium of
// pilotis and lit restaurants under a deep terrace slab with steel railings;
// two foyer storeys of tall glazing with slim mullions between white
// Portland bands, the upper one under a deep projecting fascia; set-back
// glazed pavilions on the roof terrace; the pale stone auditorium box with
// its curved gable and "ROYAL FESTIVAL HALL" in blue capitals facing the
// river; the copper vault, ridge east-west, and the raised stage box behind;
// the north side as a long blank Portland block on columns with one deep
// ribbon window and the name again; Belvedere Road (east) as an office
// block with ribbon windows, the artists' entrance and loading doors.
//
// The hall breaks in three landings (kioskId "london-hall"; the footprint is
// london-city.js's, see attachFestivalHall). Every part is recorded as a
// vertex span with the stages it shows in (hits 0..2, 3 = rubble), so a
// stage only moves vertices: no extra draw calls, nothing rebuilt.
const HALL_ACCS = ["stone", "roof", "glass", "light", "timber", "paving", "rail"],
  HALL_SPRITES = ["bulbs", "leaves"],
  HALL_C = [(RFH.x0 + RFH.x1) / 2, (RFH.z0 + RFH.z1) / 2],
  MULLION = hex(0x3b4044),
  CRACK = hex(0x24211e),
  SCORCH = hex(0x2e2a26),
  HALL_BLUE = 0x2b3f93;
function hallMark(B) {
  const m = {};
  for (const k of HALL_ACCS) m[k] = B[k].count;
  for (const k of HALL_SPRITES) m[k] = B[k].length / 7;
  return m;
}
function hallSpan(B, from) {
  const to = hallMark(B),
    out = {};
  for (const k in from) if (to[k] > from[k]) out[k] = [from[k], to[k]];
  return out;
}

function royalFestivalHall(B, rand, mobile) {
  const { x0, x1, z0, z1 } = RFH;
  // The market, furniture and people after this draw from the shared
  // stream: take exactly the draws the 2026 block took (same loops), so
  // they stay where they were; the hall has its own stream.
  for (let z = z0 + 2; z < z1 - 2; z += 4.2) rand();
  for (let y = 7.2; y < 20; y += 4.4) for (let z = z0 + 4; z < z1 - 4; z += 2.4) rand();
  const r = rng(1951),
    s = B.stone,
    pieces = [],
    signs = [],
    litA = [],
    litB = [];
  const piece = (from, to, fn) => {
    const m = hallMark(B);
    fn();
    const span = hallSpan(B, m);
    if (Object.keys(span).length) pieces.push({ r: span, from, to });
  };
  const wbox = (xa, xb, ya, yb, za, zb, col, acc = s) => box(acc, (xa + xb) / 2, (ya + yb) / 2, (za + zb) / 2, xb - xa, yb - ya, zb - za, col);
  // Facade frames: W river front (u = z), N (u = -x), S (u = x), E (u = -z).
  const W = frame(x0, 0, -1, 0),
    N = frame(0, z0, 0, -1),
    S = frame(0, z1, 0, 1),
    E = frame(x1, 0, 1, 0);
  // Lit panes are drawn last in two groups: A fails at the first landing,
  // B at the second ("A" forces a pane into the first group).
  const pane = (f, u0, u1, y0, y1, d, p, force) => {
    if (r() >= p) return;
    const col = r() < 0.6 ? WINDOW_LIT : r() < 0.5 ? tint(SHOP, 0.85) : WINDOW_DIM;
    (force === "A" || r() < 0.5 ? litA : litB).push([f, u0, u1, y0, y1, d, col]);
  };
  // Curtain glazing: glass, lit panes behind slim mullions, a transom, a sill.
  const glazing = (f, u0, u1, y0, y1, d, bay, p, opt = {}) => {
    fbox(B.glass, f, u0, u1, y0, y1, d - 0.06, d, GLASS);
    const step = mobile ? bay * 2 : bay,
      n = Math.max(1, Math.round((u1 - u0) / step)),
      w = (u1 - u0) / n;
    for (let k = 0; k < n; k++) pane(f, u0 + k * w + 0.07, u0 + (k + 1) * w - 0.07, y0 + 0.08, y1 - 0.08, d + 0.02, p, opt.force);
    for (let k = 0; k <= n; k++) fbox(s, f, u0 + k * w - 0.055, u0 + k * w + 0.055, y0, y1, d, d + 0.13, MULLION);
    if (opt.transom !== false) {
      const yt = y0 + (y1 - y0) * 0.64;
      fbox(s, f, u0, u1, yt, yt + 0.09, d, d + 0.11, MULLION);
    }
    fbox(s, f, u0 - 0.05, u1 + 0.05, y0 - 0.14, y0 + 0.02, d - 0.1, d + 0.2, PORTLAND_DK);
  };
  // Steel railing, white: alpha-tested bars and a handrail.
  const railing = (f, u0, u1, y, d, h = 1.1) => {
    B.rail.quad(fp(f, u0, y, d), fp(f, u1, y, d), fp(f, u1, y + h, d), fp(f, u0, y + h, d), WHITE_PAINT);
    fbox(s, f, u0, u1, y + h - 0.03, y + h + 0.05, d - 0.05, d + 0.05, WHITE_PAINT);
  };
  const pilotis = (f, u0, u1, d, step) => {
    for (let u = u0; u <= u1 + 0.01; u += step) {
      const c = fp(f, u, 0, d);
      post(s, c[0], 0, c[2], 0.34, 5.2, PORTLAND, mobile ? 6 : 10, 1, false);
    }
  };
  // A crack: a jagged dark line wandering down a wall plane.
  // gap: a recessed band (y0, y1) the line must not bridge in mid-air.
  const crack = (f, u, y, d, n, spread = 0.5, gap = null) => {
    let pu = u,
      py = y;
    const over = (a, b) => gap && Math.max(a, b) > gap[0] && Math.min(a, b) < gap[1];
    for (let k = 0; k < n; k++) {
      const qu = pu + (r() - 0.5) * 2 * spread,
        qy = py - 0.35 - r() * 0.55;
      if (!over(py, qy)) limb(s, fp(f, pu, py, d), fp(f, qu, qy, d), 0.075 - k * 0.004, 0.07 - k * 0.004, CRACK, 3);
      if (!mobile && r() < 0.3 && !over(qy, qy - 1.1)) limb(s, fp(f, qu, qy, d), fp(f, qu + (r() - 0.5) * 1.6, qy - 0.5 - r() * 0.6, d), 0.045, 0.03, CRACK, 3);
      pu = qu;
      py = qy;
    }
  };
  const STONES = [PORTLAND, PORTLAND_DK, PORTLAND_SH, CONCRETE];
  const chunk = (x, y, z, size, col) => {
    const sx = size * (0.6 + r() * 0.8),
      sy = size * (0.35 + r() * 0.4),
      sz = size * (0.6 + r() * 0.8);
    box(s, x, y + sy * 0.4, z, sx, sy, sz, tint(col ?? STONES[(r() * STONES.length) | 0], 0.72 + r() * 0.3), r() * Math.PI, (r() - 0.5) * 0.7, (r() - 0.5) * 0.7);
  };
  // Debris strewn in a box (world x, z ranges) on a floor at height y.
  const strew = (xa, xb, za, zb, y, n, size) => {
    for (let k = 0; k < n; k++) chunk(xa + r() * (xb - xa), y, za + r() * (zb - za), size * (0.5 + r() * 0.7));
  };
  const shards = (xa, xb, za, zb, y, n) => {
    for (let k = 0; k < n; k++) box(B.glass, xa + r() * (xb - xa), y + 0.03, za + r() * (zb - za), 0.3 + r() * 0.6, 0.03, 0.2 + r() * 0.5, GLASS_DK, r() * Math.PI);
  };
  // Auditorium box and its vault (crown along x, curve across z).
  const A0 = 203,
    A1 = 238,
    B0 = z0 + 9,
    B1 = z1 - 9,
    WALL = 21,
    RISE = 4.2,
    vault = (t) => WALL + RISE * Math.sin(Math.PI * t),
    GASH = [z0 + 3, z0 + 12], // the river front's north bay, first to go
    RIBBON = [12.35, 13.65]; // the north block's recessed ribbon window

  // ---- the standing building (until rubble) --------------------------------
  piece(0, 3, () => {
    // Podium core, terrace slab over it, the north block and the east block.
    wbox(195.2, 238, 0, 5.2, z0 + 2.5, z1 - 2.5, CONCRETE);
    wbox(x0 - 0.8, 238, 5.2, 6.0, z0 - 0.3, z1 + 0.4, PORTLAND_DK);
    wbox(x0 - 0.85, 238, 5.95, 6.05, z0 - 0.35, z1 + 0.45, PORTLAND_SH); // slab nosing
    // River front ground: lit restaurants behind a row of pilotis, warm
    // downlights under the slab and the yellow undercroft wall (December).
    glazing(W, z0 + 3.2, z1 - 3.2, 0.25, 4.95, -3.1, 3.0, 0.8, { transom: false });
    pilotis(W, z0 + 4, z1 - 2, -0.7, mobile ? 8.4 : 6.2);
    // North: the long Portland block on pilotis over a recessed glazed foyer,
    // one deep ribbon window, a plinth step and steel ramp railings.
    glazing(N, -x1 + 9, -x0 - 0.5, 0.25, 4.95, -2.4, 3.2, 0.55, { transom: false });
    pilotis(N, -x1 + 10, -x0 - 1, -0.6, mobile ? 8.6 : 6.4);
    wbox(x0, x1, 0, 0.16, z0, z0 + 2.4, GRANITE);
    for (const [a, b] of [[-x1 + 12, -x1 + 22], [-x0 - 20, -x0 - 9]]) railing(N, a, b, 0.16, 0.25, 1.0);
    wbox(x0, x1, 6.0, 12.4, z0, z0 + 3, PORTLAND);
    wbox(x0, x1, 12.4, 13.6, z0 + 0.8, z0 + 3, CONCRETE);
    glazing(N, -x1 + 1.5, -x0 - 1.5, 12.45, 13.55, -0.7, 1.25, 0.5, { transom: false });
    wbox(x0, x1, 13.6, 19, z0, z0 + 3, PORTLAND);
    wbox(x0 - 0.1, x1 + 0.1, 19, 19.35, z0 - 0.1, z0 + 3.1, PORTLAND_DK);
    // two small windows at the block's west end and the ashlar's patchy tones
    for (const u of [-x0 - 9, -x0 - 6.8]) {
      fquad(B.glass, N, u, u + 1.6, 15.6, 16.7, 0.03, GLASS_DK);
      fbox(s, N, u - 0.1, u + 1.7, 15.5, 15.6, 0, 0.15, PORTLAND_DK);
    }
    if (!mobile)
      for (let k = 0; k < 90; k++) {
        const u = -x1 + 1 + r() * (x1 - x0 - 4),
          y = 6.4 + ((r() * 16) | 0) * 0.78;
        if (y > 12.1 && y < 13.9) continue;
        fquad(s, N, u, u + 1.2 + r() * 1.4, y, y + 0.74, 0.02, tint(PORTLAND, 0.88 + r() * 0.16));
      }
    signs.push({ a: [x1 - 9, 15.2, z0 - 0.05], b: [x1 - 35, 15.2, z0 - 0.05], y1: 16.85, until: 3 });
    // East, Belvedere Road: offices with three ribbon windows, plant on top,
    // the artists' entrance under a canopy and two loading doors.
    wbox(238, x1, 0, 19, z0 + 3, z1, PORTLAND);
    wbox(237.9, x1 + 0.1, 19, 19.35, z0 + 2.9, z1 + 0.1, PORTLAND_DK);
    for (const y of [7.6, 11.6, 15.6]) {
      glazing(E, -z1 + 0.8, -z0 - 4, y, y + 1.2, 0.04, 1.5, 0.35, { transom: false });
      glazing(S, 238.6, x1 - 0.6, y, y + 1.2, 0.04, 1.5, 0.35, { transom: false });
    }
    wbox(239.5, x1 - 1, 19.35, 21.6, B0 + 4, B1 - 4, GRANITE_DK);
    if (!mobile) for (let y = 19.7; y < 21.4; y += 0.36) wbox(239.4, x1 - 0.9, y, y + 0.07, B0 + 3.9, B1 - 3.9, LEAD);
    fquad(B.light, E, -z0 - 33, -z0 - 29, 0.1, 3.0, 0.03, tint(SHOP, 0.9)); // artists' entrance
    fbox(s, E, -z0 - 34, -z0 - 28, 3.2, 3.5, 0, 2.0, PORTLAND_DK);
    for (const u of [-z1 + 6, -z0 - 18]) {
      fquad(s, E, u, u + 5, 0, 4.2, 0.03, GRANITE_DK);
      if (!mobile) for (let y = 0.3; y < 4.2; y += 0.3) fbox(s, E, u, u + 5, y, y + 0.05, 0.03, 0.07, LEAD);
      fbox(s, E, u - 0.25, u + 5.25, 4.2, 4.5, 0, 0.3, PORTLAND_DK);
    }
    // South: lit foyer behind pilotis at ground, recessed level 2 behind a
    // railed terrace, level 3 flush under the fascia.
    glazing(S, x0 + 3.2, 237.6, 0.25, 4.95, -2.4, 3.0, 0.6, { transom: false });
    pilotis(S, x0 + 2.5, 236, -0.6, mobile ? 8.4 : 6.2);
    fquad(B.glass, S, x0 + 3.2, x0 + 17, 0.2, 4.6, -2.3, GLASS_DK);
    // Foyers, levels 2 and 3 (y 6..15.6), over a hidden core.
    wbox(195.2, 238, 6, 15.6, z0 + 3, z1 - 4, CONCRETE);
    glazing(W, z0 + 3.2, z1 - 2.7, 6.25, 10.3, -2.9, 2.6, 0.6);
    glazing(S, x0 + 2.95, 237.8, 6.25, 10.3, -2.6, 2.6, 0.6);
    for (let u = z0 + 5; u < z1 - 1; u += 8.4) fbox(s, W, u - 0.35, u + 0.35, 6.0, 10.3, -0.7, 0, PORTLAND);
    for (let u = x0 + 5; u < 237; u += 8.4) fbox(s, S, u - 0.35, u + 0.35, 6.0, 10.3, -0.7, 0, PORTLAND);
    wbox(x0, 195.2, 10.3, 11.2, z0 + 3, z1, PORTLAND);
    wbox(x0, 238, 10.3, 11.2, z1 - 2.6, z1, PORTLAND);
    wbox(x0 - 0.05, 195.2, 10.25, 10.35, z0 + 3, z1 + 0.05, PORTLAND_SH);
    glazing(W, GASH[1], z1 - 0.5, 11.3, 14.5, -0.5, 1.6, 0.6);
    glazing(S, x0 + 0.5, 237.8, 11.3, 14.5, -0.5, 1.6, 0.6);
    wbox(x0 - 0.4, 195.2, 14.6, 15.8, GASH[1], z1 + 0.4, PORTLAND);
    wbox(x0 - 0.4, 238, 14.6, 15.8, z1 - 3.2, z1 + 0.4, PORTLAND);
    wbox(x0 - 0.45, 195.2, 14.5, 14.62, GASH[1], z1 + 0.45, PORTLAND_SH);
    wbox(x0, 238, 15.6, 15.85, z0 + 3, z1, PORTLAND_DK); // roof terrace
    // terrace railings on the river and south edges of the level 2 slab
    railing(W, GASH[1] + 3, z1 + 0.2, 6.05, 0.7);
    railing(S, x0 - 0.6, 237.6, 6.05, 0.3);
    // yellow undercroft wall and the ground foyer's warm downlights
    litB.push([W, z1 - 18, z1 - 5, 0.3, 4.6, -3.02, YELLOW_LIT]);
  });
  // ---- parts that go at the first landing ----------------------------------
  piece(0, 1, () => {
    glazing(W, z0 + 3, GASH[1], 11.3, 14.5, -0.5, 1.6, 0.6, { force: "A" });
    wbox(x0 - 0.4, 195.2, 14.6, 15.8, z0 + 3, GASH[1], PORTLAND);
    wbox(x0 - 0.45, 195.2, 14.5, 14.62, z0 + 3, GASH[1], PORTLAND_SH);
    railing(W, z0 + 2.6, GASH[1] + 3, 6.05, 0.7);
    neonMotifs(B, W, GASH[1] - 6, z1 - 2, mobile, -0.3, 12.9, 0);
  });
  // ---- the upper storeys: auditorium, vault, stage box, roof pavilions -----
  piece(0, 2, () => {
    wbox(A0, A1, 15.6, WALL, B0, B1, PORTLAND);
    const segs = mobile ? 8 : 16,
      zAt = (t) => B0 + (B1 - B0) * t;
    for (let k = 0; k < segs; k++) {
      const t0 = k / segs,
        t1 = (k + 1) / segs,
        za = zAt(t0),
        zb = zAt(t1),
        ya = vault(t0),
        yb = vault(t1);
      // curved gables, west (lettered) and east
      s.quad([A0, WALL, za], [A0, WALL, zb], [A0, yb, zb], [A0, ya, za], PORTLAND);
      s.quad([A1, WALL, zb], [A1, WALL, za], [A1, ya, za], [A1, yb, zb], PORTLAND);
      // copper vault with a slight overhang, standing seams at each joint
      const lo = A0 - 0.7,
        hi = A1 + 0.5;
      B.roof.quad([lo, ya + 0.25, za], [lo, yb + 0.25, zb], [hi, yb + 0.25, zb], [hi, ya + 0.25, za], tint(COPPER, 0.92));
      limb(s, [lo, ya + 0.1, za], [lo, yb + 0.1, zb], 0.16, 0.16, PORTLAND_DK, 4);
      limb(s, [hi, ya + 0.1, za], [hi, yb + 0.1, zb], 0.16, 0.16, PORTLAND_DK, 4);
      if (!mobile && k) limb(B.roof, [lo, ya + 0.3, za], [hi, ya + 0.3, za], 0.06, 0.06, COPPER_DK, 3);
    }
    // eave fascias along the north and south walls
    wbox(A0 - 0.7, A1 + 0.5, WALL - 0.1, WALL + 0.35, B0 - 0.5, B0 + 0.2, PORTLAND_DK);
    wbox(A0 - 0.7, A1 + 0.5, WALL - 0.1, WALL + 0.35, B1 - 0.2, B1 + 0.5, PORTLAND_DK);
    // the long ribbon windows high in the north and south walls
    glazing(frame(0, B0, 0, -1), -A1 + 2, -A0 - 2, 18.3, 19.4, 0.04, 1.4, 0.45, { transom: false });
    glazing(frame(0, B1, 0, 1), A0 + 2, A1 - 2, 18.3, 19.4, 0.04, 1.4, 0.45, { transom: false });
    // the raised stage box at the back, over the vault
    wbox(228, A1, WALL, 27, (B0 + B1) / 2 - 8, (B0 + B1) / 2 + 8, PORTLAND_DK);
    wbox(227.8, A1 + 0.2, 27, 27.3, (B0 + B1) / 2 - 8.2, (B0 + B1) / 2 + 8.2, PORTLAND_SH);
    signs.push({ a: [A0 - 0.06, 21.5, (B0 + B1) / 2 - 13], b: [A0 - 0.06, 21.5, (B0 + B1) / 2 + 13], y1: 23.15, until: 2 });
    // glazed pavilions set back on the roof terrace, north-west and south-west
    const pav = (xa, xb, za, zb, h) => {
      wbox(xa, xb, 15.85, 15.85 + h, za, zb, CONCRETE);
      const f = frame(xa, 0, -1, 0);
      glazing(f, za + 0.4, zb - 0.4, 16.2, 15.6 + h, 0.04, 1.3, 0.55, { transom: false });
      wbox(xa - 0.4, xb + 0.4, 15.85 + h, 16.25 + h, za - 0.4, zb + 0.4, PORTLAND);
    };
    pav(196, A0, z0 + 3.6, z0 + 13, 4.6);
    pav(196.5, 202, z1 - 10, z1 - 4.4, 2.8);
    railing(W, GASH[1] + 1, z1 - 0.4, 15.85, 0.5, 1.0);
    railing(S, x0 + 0.6, A0, 15.85, -0.3, 1.0);
  });
  // ---- first landing: a smashed bay, cracks, fallen stone and glass --------
  piece(1, 3, () => {
    // the gutted north bay of level 3: scorched core, torn mullions, stubs
    fquad(s, W, z0 + 3, GASH[1], 11.2, 15.6, -3.17, SCORCH);
    for (let u = z0 + 4; u < GASH[1]; u += 1.9) limb(s, fp(W, u, 14.5, -0.45), fp(W, u + (r() - 0.5) * 0.8, 12.6 - r() * 1.2, 0.2 + r() * 0.4), 0.06, 0.06, MULLION, 3);
    for (let k = 0; k < 6; k++) {
      const u = GASH[1] - 0.6 + (r() - 0.5) * 1.2;
      box(s, ...fp(W, u, 14.6 + r() * 1.2, -1.4 + r() * 1.4), 0.8 + r(), 0.5 + r() * 0.6, 0.6 + r() * 0.6, PORTLAND, r() * 3, r() - 0.5, r() - 0.5);
    }
    if (!mobile) for (let k = 0; k < 8; k++) limb(s, fp(W, z0 + 3.5 + r() * 8, 15.6, -1 - r() * 2), fp(W, z0 + 3.5 + r() * 8, 14.4 - r(), r() * 0.6), 0.03, 0.03, IRON, 3);
    // its fascia fallen across the terrace, the railing bent beneath
    box(s, 193.6, 6.6, z0 + 7, 1.1, 0.9, 7.5, PORTLAND, 0.18, 0.12, 0.4);
    strew(192.4, 194.7, z0 + 3.5, GASH[1] + 2, 6.0, mobile ? 6 : 11, 1.2);
    strew(192.9, 194.9, z0 + 3.5, GASH[1] + 3, 0, mobile ? 4 : 8, 1.1);
    const bent = (u, y) => fp(W, u, y, 0.7 + Math.sin(((u - z0) / 12) * Math.PI) * 0.5);
    for (let u = z0 + 2.6; u < GASH[1] + 3; u += 1.5) {
      const sag = Math.sin(((u - z0 - 2.6) / (GASH[1] - z0 + 0.4)) * Math.PI) * 0.75;
      limb(s, bent(u, 7.15 - sag), bent(u + 1.5, 7.15 - Math.sin(((u + 1.5 - z0 - 2.6) / (GASH[1] - z0 + 0.4)) * Math.PI) * 0.75), 0.05, 0.05, WHITE_PAINT, 4);
      limb(s, bent(u, 6.05), bent(u + 0.3 * (r() - 0.5), 7.1 - sag), 0.025, 0.025, WHITE_PAINT, 3);
    }
    shards(192.2, 194.8, z0 + 3, z1 - 3, 6.0, mobile ? 14 : 36);
    shards(x0 + 3, 236, z1 - 2.4, z1 - 0.2, 6.0, mobile ? 8 : 18);
    shards(192.2, 194.8, z0 + 3, z1 - 3, 0, mobile ? 8 : 20);
    // cracks on the faces that stay up
    for (let k = 0; k < (mobile ? 3 : 6); k++) crack(N, -x1 + 4 + r() * (x1 - x0 - 8), 18.6 - r() * 4, 0.03, 5 + ((r() * 4) | 0), 0.5, RIBBON);
    for (let k = 0; k < (mobile ? 2 : 4); k++) crack(E, -z1 + 3 + r() * (z1 - z0 - 8), 18.6 - r() * 6, 0.03, 6 + ((r() * 4) | 0));
    // short splits in the fascias and the level 3 floor band
    for (let k = 0; k < 3; k++) crack(W, GASH[1] + 2 + r() * 40, 15.75, 0.43, 1, 0.6);
    for (let k = 0; k < 2; k++) crack(W, GASH[1] + 2 + r() * 40, 11.15, 0.03, 1, 0.6);
    crack(S, x0 + 8 + r() * 30, 15.75, 0.43, 1, 0.6);
    // chunks at the foot of the north block
    strew(x0 + 1, x1 - 9, z0 + 0.4, z0 + 2.2, 0, mobile ? 5 : 10, 1.0);
  });
  piece(1, 2, () => {
    const G = frame(A0, 0, -1, 0);
    for (let k = 0; k < 3; k++) crack(G, B0 + 8 + k * 13 + r() * 4, vault(0.2 + k * 0.3) - 0.3, 0.04, 6 + ((r() * 3) | 0), 0.6);
    crack(frame(0, B0, 0, -1), -A1 + 6 + r() * 20, WALL - 0.4, 0.04, 5);
    // a split down the vault: dark seam and a lifted copper sheet
    limb(B.roof, [A0 + 9, vault(0.42) + 0.32, B0 + 18], [A0 + 15, vault(0.55) + 0.32, B0 + 24], 0.12, 0.12, CRACK, 3);
    box(B.roof, A0 + 13, vault(0.5) + 0.9, (B0 + B1) / 2, 4.5, 0.12, 3.4, tint(COPPER, 0.8), 0.3, 0.35, 0.2);
  });
  // ---- second landing: the auditorium has fallen in -------------------------
  piece(2, 3, () => {
    // jagged wall stubs round the auditorium, rebar out of their tops
    const stub = (xa, za, xb, zb) => {
      const len = Math.hypot(xb - xa, zb - za),
        n = Math.max(1, Math.round(len / 3.2));
      for (let k = 0; k < n; k++) {
        if (r() < 0.22) continue;
        const t = (k + 0.5) / n,
          h = 1 + r() * 4.2,
          x = xa + (xb - xa) * t,
          z = za + (zb - za) * t;
        box(s, x, 15.85 + h / 2, z, Math.abs(xb - xa) > 1 ? len / n - 0.2 : 0.6, h, Math.abs(zb - za) > 1 ? len / n - 0.2 : 0.6, tint(PORTLAND, 0.85 + r() * 0.15), 0, (r() - 0.5) * 0.12, (r() - 0.5) * 0.12);
        if (!mobile && r() < 0.6) limb(s, [x, 15.85 + h, z], [x + (r() - 0.5), 15.85 + h + 0.8 + r(), z + (r() - 0.5)], 0.035, 0.03, IRON, 3);
      }
    };
    stub(A0, B0, A1, B0);
    stub(A0, B1, A1, B1);
    stub(A0, B0, A0, B1);
    stub(A1, B0, A1, B1);
    // copper sheets of the vault lying tilted on the debris
    for (let k = 0; k < (mobile ? 5 : 9); k++)
      box(B.roof, A0 + 4 + r() * (A1 - A0 - 8), 17 + r() * 1.6, B0 + 5 + r() * (B1 - B0 - 10), 5 + r() * 5, 0.2, 3 + r() * 2.5, tint(COPPER, 0.7 + r() * 0.25), r() * Math.PI, (r() - 0.5) * 0.7, (r() - 0.5) * 0.7);
    strew(A0 + 1, A1 - 1, B0 + 1, B1 - 1, 15.85, mobile ? 14 : 30, 2.2);
    // the lettered gable's top, leaning out over the terrace
    box(s, 199.6, 18.6, (B0 + B1) / 2, 0.6, 5.8, 13, PORTLAND, 0, 0, 0.33);
    // fallen stone at the foot of every face, more on the roof terrace
    strew(x0 + 0.4, 194.9, z0 + 3, z1 - 1, 0, mobile ? 8 : 16, 1.6);
    strew(x0 + 1, x1 - 1, z1 - 2.2, z1 - 0.4, 0, mobile ? 6 : 12, 1.4);
    strew(x0 + 1, x1 - 1, z0 + 0.4, z0 + 2.2, 0, mobile ? 5 : 10, 1.4);
    strew(x1 - 2.2, x1 - 0.4, z0 + 4, z1 - 1, 0, mobile ? 4 : 8, 1.3);
    strew(x0 + 1, A0 - 0.5, z0 + 4, z1 - 4, 15.85, mobile ? 6 : 12, 1.5);
    for (let k = 0; k < (mobile ? 2 : 4); k++) crack(N, -x1 + 4 + r() * (x1 - x0 - 8), 12.2 - r() * 1.5, 0.03, 5, 0.7, RIBBON);
    for (let k = 0; k < 2; k++) crack(E, -z1 + 3 + r() * (z1 - z0 - 8), 14 - r() * 4, 0.03, 8, 0.7);
  });
  // ---- rubble: a low mound of stone, concrete, copper and glass ------------
  piece(3, 9, () => {
    const cx = HALL_C[0],
      cz = HALL_C[1];
    // The heap's body: beds of crushed concrete, each smaller, turned and
    // off-centre on the one below; chunks lie on whichever bed is on top.
    const DUST = hex(0x857e72),
      beds = [];
    for (let k = 0; k < 4; k++) {
      const f = 0.96 - 0.22 * k,
        bed = {
          x: cx + (k ? (r() - 0.5) * 6 : 0),
          z: cz + (k ? (r() - 0.5) * 6 : 0),
          w: (x1 - x0 - 3) * f,
          d: (z1 - z0 - 3) * f,
          a: k ? (r() - 0.5) * 0.3 : 0, // turned and shifted, still inside the footprint
          top: 0.8 + 0.8 * k,
        };
      beds.push(bed);
      box(s, bed.x, bed.top - 0.45, bed.z, bed.w, 0.9, bed.d, tint(DUST, 0.82 + 0.08 * k), bed.a);
    }
    const bedTop = (x, z) => {
      for (let k = beds.length - 1; k >= 0; k--) {
        const b = beds[k],
          c = Math.cos(b.a),
          sn = Math.sin(b.a),
          lx = (x - b.x) * c - (z - b.z) * sn,
          lz = (x - b.x) * sn + (z - b.z) * c;
        if (Math.abs(lx) < b.w / 2 && Math.abs(lz) < b.d / 2) return b.top;
      }
      return 0;
    };
    const n = mobile ? 90 : 190;
    for (let k = 0; k < n; k++) {
      const size = 1.2 + r() * 2.8,
        m = 0.9 + size * 0.75,
        // biased to the middle (two draws averaged), so the heap peaks there
        x = x0 + m + ((r() + r()) / 2) * (x1 - x0 - 2 * m),
        z = z0 + m + ((r() + r()) / 2) * (z1 - z0 - 2 * m);
      chunk(x, Math.max(0, bedTop(x, z) - size * 0.25), z, size);
    }
    // chunks slumped over each bed's edge, so the steps read as a slope
    for (const b of beds)
      for (let k = 0; k < (mobile ? 7 : 14); k++) {
        const t = r() * 4,
          side = t | 0,
          f = t - side,
          lx = side < 2 ? (f - 0.5) * b.w : (side === 2 ? -0.5 : 0.5) * b.w,
          lz = side < 2 ? (side === 0 ? -0.5 : 0.5) * b.d : (f - 0.5) * b.d,
          c = Math.cos(b.a),
          sn = Math.sin(b.a),
          x = Math.min(x1 - 2.5, Math.max(x0 + 2.5, b.x + lx * c + lz * sn)),
          z = Math.min(z1 - 2.5, Math.max(z0 + 2.5, b.z - lx * sn + lz * c));
        chunk(x, Math.max(0, b.top - 1.1), z, 1.6 + r() * 1.6);
      }
    for (let k = 0; k < (mobile ? 6 : 12); k++) {
      const x = x0 + 6 + r() * (x1 - x0 - 12),
        z = z0 + 6 + r() * (z1 - z0 - 12);
      box(B.roof, x, bedTop(x, z) + 0.25, z, 3 + r() * 4, 0.16, 2 + r() * 2.5, tint(COPPER, 0.65 + r() * 0.3), r() * Math.PI, (r() - 0.5) * 0.6, (r() - 0.5) * 0.6);
    }
    // two great floor slabs pitched on the heap
    box(s, cx - 8, bedTop(cx - 8, cz + 6) + 0.9, cz + 6, 11, 0.55, 7, CONCRETE, 0.4, 0.05, 0.32);
    box(s, cx + 9, bedTop(cx + 9, cz - 9) + 0.8, cz - 9, 9, 0.5, 8, PORTLAND_DK, -0.7, 0.28, -0.1);
    // stumps of the pilotis and two corner fragments of wall
    for (let z = z0 + 4; z < z1 - 2; z += 6.2) if (r() < 0.6) post(s, 192.7, 0, z, 0.34, 0.6 + r() * 1.8, PORTLAND, 6, 1, true);
    for (let x = x0 + 2.5; x < 236; x += 6.2) if (r() < 0.5) post(s, x, 0, z1 - 0.6, 0.34, 0.6 + r() * 1.6, PORTLAND, 6, 1, true);
    wbox(x1 - 4.5, x1 - 0.3, 0, 2.9, z0 + 0.3, z0 + 0.9, tint(PORTLAND, 0.85));
    wbox(x1 - 0.9, x1 - 0.3, 0, 2.4, z0 + 0.3, z0 + 5, tint(PORTLAND, 0.8));
    wbox(x0 + 0.4, x0 + 5, 0, 1.6, z1 - 1, z1 - 0.4, tint(PORTLAND, 0.8));
    shards(x0 + 1, x1 - 1, z0 + 1, z1 - 1, 0.2, mobile ? 20 : 60);
    if (!mobile)
      for (let k = 0; k < 30; k++) {
        const x = x0 + 3 + r() * (x1 - x0 - 6),
          z = z0 + 3 + r() * (z1 - z0 - 6),
          y = bedTop(x, z);
        limb(s, [x, y, z], [x + (r() - 0.5) * 3, y + 0.3 + r() * 1.4, z + (r() - 0.5) * 3], 0.06, 0.06, r() < 0.5 ? MULLION : IRON, 3);
      }
  });
  // ---- the lit panes, failing in two groups --------------------------------
  const lights = (list) => () => {
    for (const [f, u0, u1, y0, y1, d, col] of list) fquad(B.light, f, u0, u1, y0, y1, d, col);
  };
  piece(0, 1, lights(litA));
  piece(0, 2, lights(litB));
  // warm downlights under the river terrace slab (they go with group B)
  piece(0, 2, () => {
    for (let z = z0 + 6; z < z1 - 3; z += mobile ? 9 : 4.5) bulb(B.bulbs, 193.6, 5.0, z, 0.55, WARM);
  });
  return { pieces, signs };
}

/** Luminous rectangle outline hung on two fine wires. */
function neonRect(B, x, z, y0, w, h, a, col) {
  const c = Math.cos(a) * w,
    sn = Math.sin(a) * w,
    P = (u, y) => [x + c * u, y, z + sn * u];
  const pts = [P(-0.5, y0), P(0.5, y0), P(0.5, y0 + h), P(-0.5, y0 + h)];
  for (let k = 0; k < 4; k++) limb(B.light, pts[k], pts[(k + 1) % 4], 0.08, 0.08, col, 4);
  for (const u of [-0.5, 0.5]) limb(B.stone, P(u, y0 + h), P(u, y0 + h + 1.6), 0.01, 0.01, IRON, 3);
}

/** Our winter light dome: a ribbed lattice with glowing coloured panes. */
function lightDome(B, x, z, r, mobile) {
  const nu = mobile ? 8 : 12,
    nv = mobile ? 3 : 4,
    pal = [[2.2, 0.4, 1.4], [0.3, 1.4, 2.2], [2.2, 1.6, 0.3], [0.5, 2.0, 0.7], [1.4, 0.5, 2.4], [2.3, 0.8, 0.3]];
  const P = (i, j) => {
    const a = (i / nu) * Math.PI * 2,
      e = (j / nv) * Math.PI * 0.5;
    return [x + Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, z + Math.sin(a) * Math.cos(e) * r];
  };
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const col = tint(pal[(i * 2 + j * 3) % pal.length], 0.55);
      B.light.quad(P(i, j), P(i, j + 1), P(i + 1, j + 1), P(i + 1, j), col);
    }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) limb(B.stone, P(i, j), P(i, j + 1), 0.05, 0.05, WHITE_PAINT, 3);
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) limb(B.stone, P(i, j), P(i + 1, j), 0.05, 0.05, WHITE_PAINT, 3);
  for (let k = 0; k < 6; k++) glint(B, x + Math.cos(k) * (r + 0.6), z + Math.sin(k) * (r + 0.6), r * 0.7, tint(pal[k], 0.25));
}

/** Neon winter motifs on the Festival Hall glazing (our own designs). */
// DC42: d is the depth on the frame, y0 the first row, dy the step between
// alternate motifs (the Festival Hall's flush level 3 glazing has one row).
function neonMotifs(B, f, z0, z1, mobile, d = -3.85, y0 = 12.2, dy = 4.4) {
  const L =(u0, y0, u1, y1, col) => limb(B.light, fp(f, u0, y0, d), fp(f, u1, y1, d), 0.07, 0.07, col, 4);
  const cols = [[2.4, 0.4, 1.6], [0.4, 1.8, 2.6], [1.5, 0.35, 2.8], [2.6, 2.0, 0.6]];
  let k = 0;
  for (let u = z0 + 8; u < z1 - 6; u += mobile ? 16 : 10, k++) {
    const col = cols[k % cols.length],
      y = y0 + (k % 2) * dy,
      r = 1.4;
    switch (k % 4) {
      case 0: // star
        for (let i = 0; i < 5; i++) {
          const a = Math.PI / 2 + (i * 4 * Math.PI) / 5,
            b = Math.PI / 2 + ((i + 1) * 4 * Math.PI) / 5;
          L(u + Math.cos(a) * r, y + Math.sin(a) * r, u + Math.cos(b) * r, y + Math.sin(b) * r, col);
        }
        break;
      case 1: // snowflake
        for (let i = 0; i < 3; i++) {
          const a = (i * Math.PI) / 3;
          L(u - Math.cos(a) * r, y - Math.sin(a) * r, u + Math.cos(a) * r, y + Math.sin(a) * r, col);
        }
        break;
      case 2: // fir tree
        L(u - r, y - r, u + r, y - r, col);
        L(u - r, y - r, u, y + r * 1.1, col);
        L(u + r, y - r, u, y + r * 1.1, col);
        L(u, y - r, u, y - r - 0.5, col);
        break;
      default: // crescent moon
        for (let i = 0; i < 6; i++) {
          const a = -1.9 + (i * 3.8) / 6,
            b = -1.9 + ((i + 1) * 3.8) / 6;
          L(u + Math.cos(a) * r, y + Math.sin(a) * r, u + Math.cos(b) * r, y + Math.sin(b) * r, col);
          L(u + 0.3 + Math.cos(a) * r * 0.75, y + Math.sin(a) * r * 0.9, u + 0.3 + Math.cos(b) * r * 0.75, y + Math.sin(b) * r * 0.9, col);
        }
    }
  }
}

function walkFurniture(B, rand, mobile) {
  // Planes along the walk north of the Eye, with festoons between them and
  // the white neon frames around the trunks (December 2026 walk).
  const trees = [];
  for (let z = EYE_Z0 - 8; z > MARKET_Z1 - 2; z -= 9) trees.push([178.5 + (rand() - 0.5) * 0.6, z]);
  for (const [x, z] of trees) plane(B, x, z, rand, mobile, 1.05);
  for (let k = 0; k + 1 < trees.length; k++) {
    const [ax, az] = trees[k],
      [bx, bz] = trees[k + 1];
    festoon(B, [ax - 0.5, 4.2, az], [bx - 0.5, 4.2, bz], 0.9, mobile ? 10 : 22);
  }
  // Winter Light: purple luminous rectangles hung in the riverside crowns
  // (organiser's photo). Our own spacing: one or two per tree, turned.
  for (let k = 0; k < trees.length; k++) {
    const [x, z] = trees[k];
    for (let j = 0; j < (mobile ? 1 : k % 2 ? 1 : 2); j++) {
      const w = 0.7 + rand() * 0.5,
        h = 2.2 + rand() * 1.6,
        y0 = 4.3 + rand() * 1.2,
        a = rand() * Math.PI,
        cx = x + (rand() - 0.5) * 2.4,
        cz = z + (rand() - 0.5) * 2.4;
      neonRect(B, cx, cz, y0, w, h, a, PURPLE);
      glint(B, cx, cz, y0 + h / 2, [0.45, 0.12, 0.8]);
    }
  }
  // concrete benches with perforated tops
  for (let z = EYE_Z0 - 12; z > MARKET_Z0 + 4; z -= 18) {
    box(B.stone, 184, 0.22, z, 0.9, 0.44, 3.2, CONCRETE);
    box(B.stone, 184, 0.47, z, 1.0, 0.06, 3.3, tint(CONCRETE, 1.08));
  }
  for (const z of [-180, -204, -228]) bannerPole(B, 186.5, z, mobile);
  lightDome(B, 183.5, -169, 3.2, mobile);
  // people on the walk: along County Hall and past the Eye to the market
  for (let k = 0; k < (mobile ? 14 : 32); k++) {
    const z = SOUTH - rand() * (SOUTH - MARKET_Z0),
      x = z > EYE_GAP[0] - 6 && z < EYE_GAP[1] + 6 ? 160 + rand() * 15 : 152.5 + rand() * (z < NORTH ? 33 : 22);
    if (z < MARKET_Z0 + 2 || (z < PAV_S[1] && z > PAV_N[0] && x > FRONT - 3)) continue;
    person(B, x, z, rand, mobile, rand() * 6.28);
  }
}

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------
const TORUS = new T.TorusGeometry(1, 0.12, 4, 12);
const DISC = [new T.CircleGeometry(1, 16), new T.CircleGeometry(1, 8)];
const DOME = (() => {
  // ogee cupola profile
  const pts = [];
  for (let k = 0; k <= 8; k++) {
    const t = k / 8,
      r = t < 0.5 ? 1 - 0.15 * Math.sin(t * Math.PI) : Math.cos((t - 0.5) * Math.PI) * 0.85 * (1 - t * 0.3);
    pts.push(new T.Vector2(Math.max(0.02, r), t));
  }
  return new T.LatheGeometry(pts, 8);
})();

// County Hall's lower stone storeys are floodlit at night in a vivid wash
// that drifts from green to cyan (December 2026 walk, 19:11 and 21:41; see
// review/london-BANK.md). Added as emissive in the stone shader inside the
// building's box, under the texture (it multiplies the stone's albedo, so
// courses, joints and shadows still read). No extra draws.
const WASH = { value: 0 };
// R26 HALL: the uplights fail with the building (1 standing, 0 rubble).
const WASH_ON = { value: 1 };
function washCountyHall(material) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWashT = WASH;
    shader.uniforms.uWashOn = WASH_ON;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWashW;\nvarying vec3 vWashN;")
      .replace(
        "#include <project_vertex>",
        "#include <project_vertex>\n  vWashW = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  vWashN = normalize(mat3(modelMatrix) * objectNormal);",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uWashT;\nuniform float uWashOn;\nvarying vec3 vWashW;\nvarying vec3 vWashN;")
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `#include <emissivemap_fragment>
  {
    vec3 w = vWashW;
    float inBox = step(${FRONT - 1.45}, w.x) * step(w.x, ${BACK + 0.5}) * step(${NORTH - 0.5}, w.z) * step(w.z, ${SOUTH + 0.5});
    // uplights at the foot of the wall: strongest at the plinth, fading up
    // the rusticated storey in soft pools (one per bay), never a flat band
    float low = pow(1.0 - smoothstep(0.0, 7.5, w.y), 1.6);
    float side = max(0.0, 1.0 - abs(vWashN.y) - 0.1);
    float pool = 0.55 + 0.45 * cos((w.z + w.x) * 0.9);
    float phase = 0.5 + 0.5 * sin(uWashT * 0.35 + w.z * 0.03 - w.x * 0.02);
    // DC36: warm white uplight (the owner found the old green/cyan wash garish)
    vec3 wash = mix(vec3(1.0, 0.78, 0.52), vec3(1.0, 0.86, 0.66), phase);
    float m = uWashOn * inBox * low * side * mix(1.0, pool, smoothstep(0.5, 4.0, w.y));
    totalEmissiveRadiance += wash * diffuseColor.rgb * m * 0.16;
  }`,
      );
  };
  material.customProgramCacheKey = () => "bank-wash";
}

function makeMaterials(tex) {
  const std = (o) => new T.MeshStandardMaterial({ vertexColors: true, ...o });
  tex.stone.repeat.set(1, 1);
  const stone = std({ map: tex.stone, roughness: 0.82, metalness: 0 });
  washCountyHall(stone);
  const roof = std({ map: tex.tile, roughness: 0.7, metalness: 0 });
  const glass = std({ map: tex.sash, roughness: 0.12, metalness: 0.55, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const light = new T.MeshBasicMaterial({ vertexColors: true, map: tex.sash, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const timber = std({ map: tex.plank, roughness: 0.78 });
  // wet York stone after rain: dark and glossy
  const paving = std({ map: tex.paving, roughness: 0.22, metalness: 0.12, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const rail = std({ map: tex.bars, alphaTest: 0.5, side: T.DoubleSide, roughness: 0.5, metalness: 0.4 });
  return { stone, roof, glass, light, timber, paving, rail };
}

// Point sprites for the bulbs (additive glow) and the last leaves (solid
// discs), sized in metres. One draw each, a vertex per sprite.
function sprites(list, glow) {
  const n = list.length / 7,
    p = new Float32Array(n * 3),
    c = new Float32Array(n * 3),
    sz = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    p.set(list.slice(k * 7, k * 7 + 3), k * 3);
    c.set(list.slice(k * 7 + 3, k * 7 + 6), k * 3);
    sz[k] = list[k * 7 + 6];
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(p, 3));
  g.setAttribute("color", new T.BufferAttribute(c, 3));
  g.setAttribute("size", new T.BufferAttribute(sz, 1));
  g.computeBoundingSphere();
  const mat = new T.ShaderMaterial({
    uniforms: { uScale: { value: 400 }, uLight: { value: glow ? 1 : 0.42 } },
    vertexShader: /* glsl */ `
      attribute float size; attribute vec3 color; varying vec3 vColor; varying float vStreak; uniform float uScale;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        // negative size: a reflection streak on the wet paving
        vStreak = size < 0.0 ? 1.0 : 0.0;
        if (size < 0.0) {
          // the streak lies over nearer paving: test it as if a few metres
          // closer so the ground in front does not hide it
          float zb = mv.z + min(-size * 0.5, -mv.z * 0.6);
          vec4 c2 = projectionMatrix * vec4(mv.xy, zb, 1.0);
          gl_Position.z = c2.z / c2.w * gl_Position.w;
        }
        gl_PointSize = clamp(abs(size) * uScale / -mv.z, ${glow ? "2.4" : "1.0"}, ${glow ? "160.0" : "96.0"});
        vColor = color;
      }`,
    fragmentShader: glow
      ? /* glsl */ `
      varying vec3 vColor; varying float vStreak;
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        float k;
        if (vStreak > 0.5) {
          // broken vertical glint below the lamp's foot, toward the viewer
          float y = q.y + 0.08;
          k = exp(-q.x * q.x * 500.0) * smoothstep(0.5, 0.0, y) * step(0.0, y) * (0.55 + 0.45 * sin(y * 70.0)) * 0.7;
          k += exp(-dot(q, q) * 60.0) * 0.12;
        } else {
          float d = length(q) * 2.0;
          k = smoothstep(0.32, 0.0, d) + exp(-d * d * 5.0) * 0.42;
        }
        if (k < 0.01) discard;
        gl_FragColor = vec4(vColor * k, 1.0);
      }`
      : /* glsl */ `
      varying vec3 vColor; uniform float uLight;
      void main() {
        if (length(gl_PointCoord - 0.5) > 0.5) discard;
        gl_FragColor = vec4(vColor * uLight, 1.0);
      }`,
    transparent: glow,
    depthWrite: !glow,
    blending: glow ? T.AdditiveBlending : T.NormalBlending,
  });
  const pts = new T.Points(g, mat);
  pts.onBeforeRender = (renderer, scene, camera) => {
    const h = renderer.getDrawingBufferSize(SIZE).y;
    mat.uniforms.uScale.value = (camera.projectionMatrix.elements[5] * h) / 2;
  };
  pts.frustumCulled = true;
  return pts;
}
const SIZE = new T.Vector2();

// Massing boxes that only the shadow pass draws (one draw for all of them),
// so the detailed meshes need not cast. Same trick as shadow-proxy.js.
// DC38: one prepared footprint per chalet, ids "b0", "b1"... in layout order
// (the same on every device). setSmashed only changes what is drawn: the
// chalet's vertices and sprites collapse below the paving, its wreck rises.
// DC42: the vertex-span shower is shared with the Festival Hall's stages
// (one saved copy of each geometry's positions).
function rangeShower(built) {
  const keep = new Map(); // geometry -> original positions
  const orig = (g) => {
    if (!keep.has(g)) keep.set(g, g.attributes.position.array.slice());
    return keep.get(g);
  };
  return (ranges, on, x, z) => {
    for (const [k, [v0, v1]] of Object.entries(ranges)) {
      const g = built[k];
      if (!g) continue;
      const a = g.attributes.position,
        src = orig(g);
      for (let v = v0; v < v1; v++)
        if (on) a.array.set(src.subarray(v * 3, v * 3 + 3), v * 3);
        else a.array.set([x, -40, z], v * 3);
      a.addUpdateRange(v0 * 3, (v1 - v0) * 3);
      a.needsUpdate = true;
    }
  };
}
function kioskFootprints(kiosks, show) {
  return kiosks.map((kk, i) => {
    const { x, z, w, face } = kk.c,
      hx = CHALET_D / 2,
      hz = w / 2,
      cx = x + face * hx;
    let smashed = false;
    show(kk.wreck, false, cx, z);
    return prepare(
      [cx - hx, z - hz, cx + hx, z - hz, cx + hx, z + hz, cx - hx, z + hz],
      {
        h: 3.4,
        name: "chalet",
        kioskId: "b" + i,
        setSmashed(on) {
          on = !!on;
          if (on === smashed) return;
          smashed = on;
          show(kk.whole, !on, cx, z);
          show(kk.wreck, on, cx, z);
        },
      },
    );
  });
}
function shadowMassing(kiosks = [], hallPieces = [], countyPieces = []) {
  const g = new T.BufferGeometry(),
    acc = new Acc(1);
  const b = (x0, x1, z0, z1, y1, y0 = 0) => box(acc, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, [1, 1, 1]);
  // R26 HALL: County Hall casts its wings and pavilions until the rubble,
  // the central roof and turret until hit 2, then the roofless block.
  let v0 = acc.count;
  b(FRONT, BACK, PAV_S[1], SOUTH, MANSARD_TOP - 2);
  b(FRONT, BACK, NORTH, PAV_N[0], MANSARD_TOP - 2);
  b(FRONT - 1.2, FRONT + 14, PAV_S[0], PAV_S[1], 30);
  b(FRONT - 1.2, FRONT + 14, PAV_N[0], PAV_N[1], 30);
  countyPieces.push({ r: { shadow: [v0, acc.count] }, from: 0, to: 3 });
  v0 = acc.count;
  b(CX + CR + 1, BACK - 12, PAV_N[1], PAV_S[0], RIDGE - 3);
  b(CX + CR + 13, CX + CR + 17, CZ - 2, CZ + 2, 50);
  countyPieces.push({ r: { shadow: [v0, acc.count] }, from: 0, to: 2 });
  v0 = acc.count;
  b(CX + CR + 1, BACK - 12, PAV_N[1], PAV_S[0], PARAPET);
  countyPieces.push({ r: { shadow: [v0, acc.count] }, from: 2, to: 3 });
  // DC42: the Festival Hall casts in two parts: the foyers, north and east
  // blocks until the rubble, the auditorium and stage box until hit 2.
  v0 = acc.count;
  b(RFH.x0, 238, RFH.z0 + 3, RFH.z1, 15.8);
  b(RFH.x0, RFH.x1, RFH.z0, RFH.z0 + 3, 19.3);
  b(238, RFH.x1, RFH.z0, RFH.z1, 19.3);
  hallPieces.push({ r: { shadow: [v0, acc.count] }, from: 0, to: 3 });
  v0 = acc.count;
  b(203, 238, RFH.z0 + 9, RFH.z1 - 9, 24, 15.8);
  b(228, 238, -215, -199, 27, 24);
  hallPieces.push({ r: { shadow: [v0, acc.count] }, from: 0, to: 2 });
  // one box per chalet, so a smashed one stops casting (DC38)
  for (const kk of kiosks) {
    const { x, z, w, face } = kk.c,
      v0 = acc.count;
    b(Math.min(x, x + face * CHALET_D), Math.max(x, x + face * CHALET_D), z - w / 2, z + w / 2, 3);
    kk.whole.shadow = [v0, acc.count];
  }
  const built = acc.build();
  g.setAttribute("position", built.attributes.position);
  g.setIndex(built.index);
  const proxy = shadowProxy(1, 1, 1);
  proxy.geometry.dispose();
  proxy.geometry = g;
  g.setDrawRange(1e9, 0);
  proxy.name = "bank-shadow";
  return proxy;
}

/**
 * Build the east bank. Returns { group, footprints, update(dt) }.
 * @param {T.Scene} scene
 * @param {boolean} mobile phone tier: fewer segments, no glazing bars or
 *   carved panels, sparser bulbs
 */
export function buildBank(scene, mobile = false) {
  const rand = rng(1922),
    B = makeBuckets(),
    letters = {};
  // R26 HALL: County Hall as staged spans. Inner parts (turret, central
  // roof, stacks) are recorded inside the whole building's span, so they
  // must be applied after it: the order of countyParts is whole, lights,
  // inner, damage. Lit glazing and lamps fail at the second landing.
  const countyInner = [],
    countyDamage = [];
  const spanned = (list) => (from, to, fn) => {
    const m = hallMark(B);
    fn();
    const span = hallSpan(B, m);
    if (Object.keys(span).length) list.push({ r: span, from, to });
  };
  const countyMark = hallMark(B);
  countyHall(B, rand, mobile, letters, spanned(countyInner));
  const { light: cLight, bulbs: cBulbs, ...cRest } = hallSpan(B, countyMark);
  countyHallDamage(B, mobile, spanned(countyDamage));
  const countyParts = [{ r: cRest, from: 0, to: 3 }];
  if (cLight || cBulbs) countyParts.push({ r: { ...(cLight && { light: cLight }), ...(cBulbs && { bulbs: cBulbs }) }, from: 0, to: 2 });
  countyParts.push(...countyInner, ...countyDamage);
  walkPaving(B);
  // DC36: the bridge-end stairs down to the walk (london-steps.js, STEPS lane)
  try {
    buildSteps(scene, mobile);
  } catch (e) {
    console.warn("london steps", e);
  }
  riverWall(B, rand, mobile);
  const hall = royalFestivalHall(B, rand, mobile);
  walkFurniture(B, rand, mobile);
  // Market last: its goods and people form the tail of each buffer, drawn
  // only when the camera is near the market (see MARKET_NEAR below).
  for (const k of ["stone", "light", "timber"]) B[k].cut = B[k].i.length;
  const kiosks = [];
  market(B, rand, mobile, kiosks);

  const tex = makeTextures(),
    mats = makeMaterials(tex),
    group = new T.Group();
  group.name = "london-bank";
  const stats = {},
    built = {};
  for (const [k, acc] of Object.entries(B)) {
    if (Array.isArray(acc)) {
      if (!acc.length) continue;
      const pts = sprites(acc, k === "bulbs");
      built[k] = pts.geometry;
      pts.name = `bank-${k}`;
      group.add(pts);
      stats[k] = acc.length / 7;
      continue;
    }
    if (!acc.count) continue;
    const mesh = new T.Mesh(acc.build(), mats[k]);
    built[k] = mesh.geometry;
    mesh.name = `bank-${k}`;
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = k !== "light";
    mesh.castShadow = false;
    if (k === "stone") mesh.onAfterRender = () => (WASH.value = performance.now() / 1000);
    if (acc.cut !== undefined && acc.cut < acc.i.length) {
      const cut = acc.cut;
      mesh.onBeforeRender = (renderer, scene, camera, geometry) => {
        const far = Math.hypot(camera.position.x - MARKET_C[0], camera.position.z - MARKET_C[1]) > MARKET_NEAR;
        geometry.setDrawRange(0, far ? cut : Infinity);
      };
    }
    group.add(mesh);
    stats[k] = acc.i.length;
  }
  // "COUNTY HALL" in the attic band: one small mesh with a canvas texture.
  if (letters.arc) {
    const { r, y0, y1, a0, a1 } = letters.arc,
      n = 16,
      p = [],
      uv = [],
      idx = [];
    for (let k = 0; k <= n; k++) {
      const a = a1 - ((a1 - a0) * k) / n; // north to south reads left to right from the river
      const x = CX + r * Math.cos(a),
        z = CZ + r * Math.sin(a);
      p.push(x, y0, z, x, y1, z);
      uv.push(1 - k / n, 0, 1 - k / n, 1);
      if (k < n) {
        const b = k * 2;
        idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new T.Mesh(
      g,
      new T.MeshStandardMaterial({ color: 0x34302b, map: lettering("COUNTY HALL"), transparent: true, alphaTest: 0.3, roughness: 0.9, side: T.DoubleSide }),
    );
    m.material.alphaMap = m.material.map;
    m.name = "bank-letters";
    m.matrixAutoUpdate = false;
    group.add(m);
    stats.letters = idx.length;
  }
  // DC36: the ticket office's sign, dark letters on its lit band.
  for (const { f, u0, u1, y0, y1, d, text, color } of letters.boards ?? []) {
    const
      a = fp(f, u0, y0, d),
      b = fp(f, u1, y0, d),
      g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute([...a, ...b, b[0], y1, b[2], a[0], y1, a[2]], 3));
    g.setAttribute("uv", new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.computeVertexNormals();
    const m = new T.Mesh(g, new T.MeshBasicMaterial({ color, map: lettering(text, true), transparent: true, alphaTest: 0.3, side: T.DoubleSide }));
    m.material.alphaMap = m.material.map;
    m.name = "bank-arch-sign";
    m.matrixAutoUpdate = false;
    group.add(m);
  }
  // DC42: "ROYAL FESTIVAL HALL" in blue capitals on the auditorium gable and
  // the north block: one mesh; a sign falls with the wall it is on.
  let hallSigns = null;
  if (hall.signs.length) {
    const p = [],
      uv = [],
      idx = [];
    for (const [i, { a, b, y1 }] of hall.signs.entries()) {
      p.push(...a, ...b, b[0], y1, b[2], a[0], y1, a[2]);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: HALL_BLUE, map: lettering("ROYAL FESTIVAL HALL", true), transparent: true, alphaTest: 0.3, side: T.DoubleSide }));
    m.material.alphaMap = m.material.map;
    m.name = "bank-hall-sign";
    m.matrixAutoUpdate = false;
    group.add(m);
    built.hallSign = g;
    hallSigns = hall.signs.map((sg, i) => ({ r: { hallSign: [i * 4, i * 4 + 4] }, from: 0, to: sg.until }));
  }
  const countyShadow = [];
  const shadow = shadowMassing(kiosks, hall.pieces, countyShadow);
  group.add(shadow);
  built.shadow = shadow.geometry;
  const show = rangeShower(built),
    footprints = kioskFootprints(kiosks, show);
  // DC42: the Festival Hall's stage (0 standing, 1 and 2 damaged, 3 rubble)
  // only moves vertex spans. The footprint is london-city.js's (it exists
  // before this lazy module lands); attaching hands over the stage so far.
  const hallParts = [...hall.pieces, ...(hallSigns ?? [])];
  let hallStage = -1;
  const setHallStage = (stage) => {
    stage = Number.isFinite(stage) ? Math.min(3, Math.max(0, Math.round(stage))) : 0;
    if (stage === hallStage) return;
    hallStage = stage;
    for (const pc of hallParts) show(pc.r, stage >= pc.from && stage < pc.to, HALL_C[0], HALL_C[1]);
  };
  setHallStage(0);
  attachFestivalHall(setHallStage);
  group.userData.hallStage = () => hallStage;
  // R26 HALL: County Hall's stage the same way; its lettering and the end
  // bays' signs go with the building, its floodlights fade with it.
  const countySigns = group.children.filter((m) => m.name === "bank-letters" || m.name === "bank-arch-sign");
  countyParts.push(...countyShadow);
  let countyStage = -1;
  const setCountyStage = (stage) => {
    stage = Number.isFinite(stage) ? Math.min(3, Math.max(0, Math.round(stage))) : 0;
    if (stage === countyStage) return;
    countyStage = stage;
    for (const pc of countyParts) show(pc.r, stage >= pc.from && stage < pc.to, COUNTY_C[0], COUNTY_C[1]);
    for (const m of countySigns) m.visible = stage < 3;
    WASH_ON.value = [1, 1, 0.5, 0][stage];
  };
  setCountyStage(0);
  attachCountyHall(setCountyStage);
  group.userData.countyStage = () => countyStage;
  group.userData.countyParts = countyParts;
  group.updateMatrixWorld(true);
  stats.total = Object.values(stats).reduce((a, b) => a + b, 0);
  group.userData.indices = stats;
  scene.add(group);
  return {
    group,
    // County Hall ("london-county-hall") and the Festival Hall
    // ("london-hall") collide through their breakable footprints in
    // london-city.js.
    // DC38: the market chalets block until smashed; SIM drives that through
    // each footprint's kioskId and setSmashed(boolean).
    footprints,
    update() {},
  };
}
