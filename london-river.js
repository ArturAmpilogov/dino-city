// LONDON29 RIVER: the Thames, Westminster Bridge, river stairs, embankment
// lamps and the London Eye for the ?map=london scene (WORLD draws the skyline).
//
// Contract (review/CODEX.md, Request 23): x east, z south, land y = 0.
// Thames x = 60..150 across the whole play circle, surface y = -1.6.
// Westminster Bridge runs along x at z = 48, edges z = 36 and 60, deck y = 0.
// Sloping (stepped) entries cover the first 6 m of water on both banks.
// London Eye hub (153, 41, -45), axis X, rim radius 39, lowest rim y = 2.
//
// buildRiver(scene, mobile) adds everything and returns
//   update(dt, dino, eyeAngle)  dt seconds, dino {x, z, swimDepth}.
//
// Sources and the details taken from them: review/london-RIVER.md.
// Everything is drawn in code: no downloads, no image files.

import * as T from "three";
import { COUNTY_MIRROR } from "./london-city.js"; // R26 HALL: County Hall's stage in the mirror

// ---- shared numbers (other lanes may import these) ----
export const RIVER = Object.freeze({
  west: 60,
  east: 150,
  surface: -1.6,
  ramp: 6, // stepped entry width, metres of water from each bank
  bed: -3.2, // river bed below the ramps
  playRadius: 450,
  bridge: { z: 48, north: 36, south: 60, deck: 0 },
  eye: { x: 153, y: 41, z: -45, radius: 39 },
});

/** Height of the stepped bank or bed under (x), smooth version for physics. */
export function riverBedY(x) {
  const d = Math.min(x - RIVER.west, RIVER.east - x);
  if (d <= 0) return 0;
  return d >= RIVER.ramp ? RIVER.bed : (RIVER.bed * d) / RIVER.ramp;
}

const BR = RIVER.bridge;
const EYE = RIVER.eye;
const SPANS = 7;
const PIER_W = 2.0;
const SPAN = (RIVER.east - RIVER.west - (SPANS - 1) * PIER_W) / SPANS;
const SPRING_Y = -1.52; // arch springing, just clear of the water
const CROWN_Y = -0.3; // arch soffit at mid span, under the deck plate
const PIERS = [];
for (let k = 0; k < SPANS - 1; k++)
  PIERS.push(RIVER.west + (k + 1) * SPAN + k * PIER_W + PIER_W / 2);
const archY = (x) => {
  // Segmental arch per span: y at x, or null over a pier.
  let x0 = RIVER.west;
  for (let k = 0; k < SPANS; k++) {
    const x1 = x0 + SPAN;
    if (x >= x0 && x <= x1) {
      const u = (x - x0) / SPAN - 0.5; // -0.5..0.5
      const rise = CROWN_Y - SPRING_Y;
      // circle segment through springings and crown
      const half = SPAN / 2,
        R = (half * half + rise * rise) / (2 * rise);
      return CROWN_Y - R + Math.sqrt(Math.max(0, R * R - (u * SPAN) ** 2));
    }
    x0 = x1 + PIER_W;
  }
  return null;
};

// ---- palette: sRGB hex, roughness, metalness, emissive (linear) ----
const C = (hex) => new T.Color(hex);
const M = {
  granite: { c: C(0x7f7e78), r: 0.82, m: 0, e: [0, 0, 0] },
  graniteWet: { c: C(0x5f5e59), r: 0.42, m: 0, e: [0, 0, 0] },
  graniteDark: { c: C(0x4a4945), r: 0.6, m: 0, e: [0, 0, 0] },
  green: { c: C(0x2e6a4f), r: 0.42, m: 0.35, e: [0, 0, 0] },
  greenDark: { c: C(0x1d4434), r: 0.5, m: 0.35, e: [0, 0, 0] },
  // DC32: the arches glow a vivid green from the Queen's Walk at dusk
  // (December 2026 walk video), stronger than the painted iron by day.
  greenLit: { c: C(0x2e6a4f), r: 0.42, m: 0.35, e: [0.03, 0.62, 0.26] },
  greenGlow: { c: C(0x2e6a4f), r: 0.42, m: 0.35, e: [0.05, 0.95, 0.34] },
  gilt: { c: C(0xd1a54a), r: 0.28, m: 1, e: [0, 0, 0] },
  red: { c: C(0x8e2327), r: 0.5, m: 0.2, e: [0, 0, 0] },
  asphalt: { c: C(0x29292b), r: 0.34, m: 0, e: [0, 0, 0] },
  cycle: { c: C(0x3a2f2c), r: 0.38, m: 0, e: [0, 0, 0] },
  paving: { c: C(0x8b8981), r: 0.48, m: 0, e: [0, 0, 0] },
  paving2: { c: C(0x7c7a73), r: 0.48, m: 0, e: [0, 0, 0] },
  kerb: { c: C(0xa3a19a), r: 0.55, m: 0, e: [0, 0, 0] },
  line: { c: C(0xd9d8cf), r: 0.5, m: 0, e: [0, 0, 0] },
  soffit: { c: C(0x1c2420), r: 0.7, m: 0.2, e: [0.0, 0.16, 0.07] },
  lantern: { c: C(0xffe2b0), r: 0.2, m: 0, e: [2.6, 1.7, 0.78] },
  lanternDim: { c: C(0xffe2b0), r: 0.2, m: 0, e: [1.25, 0.82, 0.38] },
  ironBlack: { c: C(0x1e2622), r: 0.45, m: 0.5, e: [0, 0, 0] },
  bronze: { c: C(0x6e5530), r: 0.35, m: 1, e: [0, 0, 0] },
  globe: { c: C(0xfff0d8), r: 0.15, m: 0, e: [2.3, 1.85, 1.2] },
  // DC32 EYE: painted bright white steel, floodlit from the deck at dusk
  // (a little self-light so it reads white, not grey metal, in the haze).
  eyeWhite: { c: C(0xf1f3f4), r: 0.42, m: 0.12, e: [0.11, 0.115, 0.125] },
  eyeGrey: { c: C(0xc9ced2), r: 0.4, m: 0.3, e: [0.05, 0.05, 0.055] },
  cable: { c: C(0xd2d6d9), r: 0.35, m: 0.5, e: [0.06, 0.06, 0.065] },
  concrete: { c: C(0x9c9a94), r: 0.85, m: 0, e: [0, 0, 0] },
  // Rim LEDs: the 2025+ sponsor lighting is red; colour is a guess at the
  // December 2026 scheme, so it is kept subdued (see london-RIVER.md).
  // DC34 EYE: the night scheme in the owner's pink-night photo: the whole
  // rim truss and hub washed magenta-pink by LED floods, with brighter LED
  // nodes along the outer chords.
  eyeLed: { c: C(0xffc6e4), r: 0.3, m: 0, e: [3.4, 0.32, 1.5] },
  eyeTruss: { c: C(0xf7eef4), r: 0.4, m: 0.1, e: [0.62, 0.1, 0.34] },
  eyeHub: { c: C(0xf2f0f2), r: 0.35, m: 0.25, e: [0.15, 0.05, 0.1] },
  eyeNode: { c: C(0xffe0f0), r: 0.2, m: 0, e: [4.2, 0.9, 2.6] },
  glass: { c: C(0x5d7684), r: 0.06, m: 0.9, e: [0.05, 0.04, 0.025] },
  glassLow: { c: C(0x3a4a52), r: 0.1, m: 0.6, e: [0.02, 0.016, 0.01] },
  capsuleSteel: { c: C(0xd5d9dc), r: 0.3, m: 0.6, e: [0, 0, 0] },
  // distant pods: tinted glass with the cabin light showing through
  podGlassFar: { c: C(0x4a6272), r: 0.08, m: 0.7, e: [0.17, 0.18, 0.19] },
  // DC34 EYE pods (owner's pod photo): black glazing bars, two silver belts
  // and bearing rings, a grey lower hull and a pink-red stripe at the sill.
  podMullion: { c: C(0x15171a), r: 0.35, m: 0.5, e: [0, 0, 0] },
  podSilver: { c: C(0xc4c9ce), r: 0.25, m: 0.85, e: [0.06, 0.06, 0.065] },
  podSill: { c: C(0xe0306e), r: 0.4, m: 0, e: [0.85, 0.07, 0.28] },
  // DC32 EYE pods: white hull and bands, grey door frames, lit interiors.
  podWhite: { c: C(0xf4f5f5), r: 0.35, m: 0.15, e: [0.1, 0.1, 0.11] },
  podFrame: { c: C(0x8f979d), r: 0.3, m: 0.6, e: [0.02, 0.02, 0.025] },
  podFloor: { c: C(0x9a968e), r: 0.7, m: 0, e: [0.22, 0.19, 0.15] },
  podBench: { c: C(0x6b5a48), r: 0.6, m: 0, e: [0.12, 0.09, 0.06] },
  podLight: { c: C(0xfff4e2), r: 0.3, m: 0, e: [2.2, 2.0, 1.65] },
  podPeople: { c: C(0x22252c), r: 0.8, m: 0, e: [0.015, 0.014, 0.014] },
  podCoat: { c: C(0x6e2f2a), r: 0.8, m: 0, e: [0.02, 0.01, 0.01] },
  podCamel: { c: C(0x8a6a48), r: 0.8, m: 0, e: [0.02, 0.015, 0.01] },
  podNavy: { c: C(0x2a3448), r: 0.8, m: 0, e: [0.01, 0.012, 0.016] },
  podSkin: { c: C(0xb08a72), r: 0.6, m: 0, e: [0.05, 0.035, 0.03] },
  podHair: { c: C(0x3a2a20), r: 0.7, m: 0, e: [0, 0, 0] },
  podKnit: { c: C(0xd8d0c0), r: 0.9, m: 0, e: [0.03, 0.03, 0.028] },
  deckBoard: { c: C(0x5d5a55), r: 0.7, m: 0, e: [0, 0, 0] },
  deckLamp: { c: C(0xfff6e6), r: 0.2, m: 0, e: [2.4, 2.2, 1.9] },
};

// ---- mesher: merged indexed geometry with per-vertex material ----
class Mesher {
  constructor() {
    this.p = [];
    this.n = [];
    this.c = [];
    this.e = [];
    this.s = [];
    this.i = [];
    this.mat = M.granite;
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
    const v = this._v.set(x, y, z),
      w = this._w.set(nx, ny, nz);
    if (this.xf) {
      v.applyMatrix4(this.xf);
      w.applyMatrix3(this.nm).normalize();
    }
    this.p.push(v.x, v.y, v.z);
    this.n.push(w.x, w.y, w.z);
    const m = this.mat;
    let k = 1;
    if (this.jitter) {
      // stable per-position tone variation (stone blocks, slabs)
      const h = Math.sin(v.x * 12.9898 + v.z * 78.233 + v.y * 37.719) * 43758.5453;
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
  // flat quad from 4 corners (counter-clockwise seen from the front)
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
  // axis-aligned box from min/max; skip: string of faces to omit (e.g. "b" bottom)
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
  // Lathe around the Y axis (or X with axis "x"): profile [[r, h], ...].
  lathe(profile, sides, cx, cy, cz, axis = "y", phase = 0, sy = 1) {
    const rings = [];
    for (let j = 0; j < profile.length; j++) {
      const [r, h] = profile[j];
      const prev = profile[Math.max(0, j - 1)], next = profile[Math.min(profile.length - 1, j + 1)];
      // smooth normal from neighbours in the profile
      let dr = next[0] - prev[0], dh = next[1] - prev[1];
      const l = Math.hypot(dr, dh) || 1;
      const nr = dh / l, nh = -dr / l;
      const ring = [];
      for (let k = 0; k <= sides; k++) {
        const a = phase + (k / sides) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        if (axis === "y")
          ring.push(this.vert(cx + r * ca, cy + h, cz + r * sa * sy, nr * ca, nh, nr * sa));
        else ring.push(this.vert(cx + h, cy + r * ca * sy, cz + r * sa, nh, nr * ca, nr * sa));
      }
      rings.push(ring);
    }
    for (let j = 0; j + 1 < rings.length; j++)
      for (let k = 0; k < sides; k++) {
        const a = rings[j][k], b = rings[j][k + 1], c = rings[j + 1][k + 1], d = rings[j + 1][k];
        if (axis === "y") this.quad(a, d, c, b);
        else this.quad(a, b, c, d);
      }
  }
  // Tube through points [[x,y,z],...] with radius r (number or per-point array).
  tube(pts, r, sides = 4, closed = false) {
    const n = pts.length, rings = [];
    const P = pts.map((p) => new T.Vector3(...p));
    let normal = new T.Vector3();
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
  // Prism: polygon [[x,z],...] (counter-clockwise from above) from y0 to y1.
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
  // Append another mesher's triangles after this one's (index order kept).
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

// One standard material for every merged piece: colour, roughness, metalness
// and emission come from vertex attributes. uGlow scales lamp emission.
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
  m.customProgramCacheKey = () => "london-river-vertex";
  return m;
}

// ---- Gothic pierced ironwork, drawn once into a canvas (alpha cut-out) ----
// Upper half: parapet balustrade (cusped lancets under a quatrefoil band).
// Lower half: spandrel panels (quatrefoil roundels in panelled frames).
function tracery(mobile) {
  const W = mobile ? 256 : 512, H = W;
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const g = cv.getContext("2d");
  g.clearRect(0, 0, W, H);
  const s = W / 512;
  const iron = (lw, draw) => {
    // fake relief: dark offset, light offset, then body
    for (const [dx, dy, col, w] of [
      [1.6, 1.6, "rgb(70,70,70)", lw],
      [-1, -1, "rgb(255,255,255)", lw],
      [0, 0, "rgb(190,190,190)", lw * 0.82],
    ]) {
      g.save();
      g.translate(dx * s, dy * s);
      g.strokeStyle = col;
      g.lineWidth = w * s;
      g.lineCap = "round";
      g.lineJoin = "round";
      g.beginPath();
      draw();
      g.stroke();
      g.restore();
    }
  };
  // Parapet tile occupies y 0..256 (v 0.5..1 with flipY), one tile = 1.2 m.
  const P = (x, y) => [x * s, y * s];
  iron(14, () => {
    g.moveTo(...P(0, 8)); g.lineTo(...P(512, 8)); // top rail seat
    g.moveTo(...P(0, 248)); g.lineTo(...P(512, 248)); // bottom rail
    g.moveTo(...P(0, 64)); g.lineTo(...P(512, 64)); // quatrefoil band floor
  });
  // quatrefoil band
  for (let k = 0; k < 4; k++) {
    const cx = 64 + k * 128, cy = 36;
    iron(7, () => {
      for (let q = 0; q < 4; q++) {
        const a = (q * Math.PI) / 2;
        g.moveTo(...P(cx + Math.cos(a) * 12 + 11, cy + Math.sin(a) * 12));
        g.arc(cx * s + Math.cos(a) * 12 * s, cy * s + Math.sin(a) * 12 * s, 11 * s, 0, Math.PI * 2);
      }
    });
    iron(6, () => {
      g.moveTo(...P(cx + 26, cy));
      g.arc(cx * s, cy * s, 26 * s, 0, Math.PI * 2);
    });
  }
  // cusped lancets: mullions and pointed heads with trefoil cusps
  const lights = 4, bw = 512 / lights;
  for (let k = 0; k <= lights; k++)
    iron(12, () => {
      g.moveTo(...P(k * bw, 64)); g.lineTo(...P(k * bw, 248));
    });
  for (let k = 0; k < lights; k++) {
    const x0 = k * bw, x1 = x0 + bw, mid = (x0 + x1) / 2, spring = 140, apex = 76;
    iron(9, () => {
      // two arcs meeting at the apex (equilateral pointed arch)
      g.moveTo(...P(x0, spring));
      g.quadraticCurveTo(...P(x0 + 4, apex + 18), ...P(mid, apex));
      g.quadraticCurveTo(...P(x1 - 4, apex + 18), ...P(x1, spring));
    });
    iron(6, () => {
      // trefoil cusp inside the head
      for (const [dx, dy] of [[-15, 4], [15, 4], [0, -12]]) {
        g.moveTo(...P(mid + dx + 11, 112 + dy));
        g.arc((mid + dx) * s, (112 + dy) * s, 11 * s, 0, Math.PI * 2);
      }
    });
    iron(5, () => {
      // slim inner colonnette
      g.moveTo(...P(mid, 140)); g.lineTo(...P(mid, 248));
    });
  }
  // Spandrel tile: y 256..512, one tile = 0.9 m wide.
  const Y = 256;
  iron(12, () => {
    g.moveTo(...P(0, Y + 8)); g.lineTo(...P(512, Y + 8));
    for (let k = 0; k <= 2; k++) {
      g.moveTo(...P(k * 256, Y + 8)); g.lineTo(...P(k * 256, Y + 512));
    }
  });
  for (let k = 0; k < 2; k++) {
    const cx = 128 + k * 256;
    for (let row = 0; row < 3; row++) {
      const cy = Y + 72 + row * 80, rr = 30;
      iron(8, () => {
        g.moveTo(...P(cx + rr, cy));
        g.arc(cx * s, cy * s, rr * s, 0, Math.PI * 2);
      });
      iron(5, () => {
        for (let q = 0; q < 4; q++) {
          const a = (q * Math.PI) / 2 + Math.PI / 4;
          const qx = cx + Math.cos(a) * 12, qy = cy + Math.sin(a) * 12;
          g.moveTo(...P(qx + 11, qy));
          g.arc(qx * s, qy * s, 11 * s, 0, Math.PI * 2);
        }
      });
      iron(5, () => {
        g.moveTo(...P(cx - 128 + 10, cy + 40)); g.lineTo(...P(cx + 128 - 10, cy + 40));
      });
    }
  }
  const tex = new T.CanvasTexture(cv);
  tex.wrapS = T.RepeatWrapping;
  tex.wrapT = T.ClampToEdgeWrapping;
  tex.anisotropy = mobile ? 1 : 4;
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

// Octagonal Tudor-Gothic lantern; base at (x, y, z), height ~0.95 * k.
function octLantern(m, x, y, z, k, glass = M.lantern) {
  m.use(M.greenDark);
  m.lathe([[0.02 * k, -0.18 * k], [0.09 * k, -0.08 * k], [0.16 * k, 0]], 8, x, y, z, "y", Math.PI / 8);
  m.use(glass);
  m.lathe([[0.17 * k, 0.0], [0.22 * k, 0.5 * k]], 8, x, y, z, "y", Math.PI / 8);
  m.use(M.greenDark);
  m.lathe([[0.25 * k, 0.5 * k], [0.27 * k, 0.56 * k], [0.12 * k, 0.74 * k], [0.04 * k, 0.8 * k]], 8, x, y, z, "y", Math.PI / 8);
  m.use(M.gilt);
  m.lathe([[0.05 * k, 0.8 * k], [0.06 * k, 0.86 * k], [0.0, 1.02 * k]], 6, x, y, z);
}

// Westminster Bridge lamp standard: Tudor-Gothic cast iron, twin bracketed
// octagonal lanterns and a crowning lantern, gilded finials (listing text).
function bridgeLamp(m, x, y, z, side, detail, f = m) {
  const sides = detail ? 8 : 6;
  m.use(M.green);
  m.lathe(
    [[0.34, 0], [0.34, 0.22], [0.27, 0.3], [0.2, 0.42], [0.14, 0.6], [0.11, 0.7], [0.11, 3.2], [0.15, 3.3], [0.15, 3.42], [0.1, 3.5], [0.1, 4.15], [0.14, 4.25], [0.0, 4.3]],
    sides, x, y, z, "y", Math.PI / 8,
  );
  m.use(M.gilt);
  m.lathe([[0.16, 3.32], [0.17, 3.38], [0.16, 3.42]], sides, x, y, z);
  // scrolled brackets along the parapet (x), lanterns hang from their ends
  m.use(M.green);
  for (const dir of [-1, 1]) {
    const pts = [];
    for (let j = 0; j <= 6; j++) {
      const t = j / 6;
      pts.push([x + dir * (0.1 + 0.62 * t), y + 3.36 + Math.sin(t * Math.PI) * 0.22 - t * 0.02, z]);
    }
    m.tube(pts, 0.035, 4);
    // scroll under the arm
    const sc = [];
    for (let j = 0; j <= 7; j++) {
      const a = (j / 7) * Math.PI * 1.6, r = 0.16 * (1 - j / 10);
      sc.push([x + dir * (0.22 + 0.16 - Math.cos(a) * r), y + 3.12 + Math.sin(a) * r, z]);
    }
    if (detail) f.use(M.green).tube(sc, 0.022, 3);
    octLantern(m, x + dir * 0.74, y + 3.02, z, 0.62);
  }
  octLantern(m, x, y + 4.3, z, 0.72);
}

// Vulliamy's 1870 dolphin lamp on a granite plinth (Embankment listings).
function dolphinLamp(m, x, z, face, detail) {
  m.use(M.granite, 0.08);
  m.box(x - 0.5, 0, z - 0.5, x + 0.5, 0.25, z + 0.5);
  m.box(x - 0.4, 0.25, z - 0.4, x + 0.4, 1.45, z + 0.4, "b");
  m.box(x - 0.47, 1.45, z - 0.47, x + 0.47, 1.6, z + 0.47, "b");
  m.use(M.bronze); // lion head with ring, river face
  m.boxC(x + face * 0.42, 0.95, z, 0.06, 0.22, 0.2);
  m.lathe([[0.09, 0], [0.11, 0.03], [0.09, 0.06]], 6, x + face * 0.47, 0.78, z, "x");
  const sides = detail ? 8 : 6, y = 1.6;
  m.use(M.ironBlack);
  m.lathe([[0.3, 0], [0.3, 0.12], [0.22, 0.2], [0.17, 0.3], [0.1, 0.9], [0.08, 2.4], [0.13, 2.5], [0.1, 2.62], [0.06, 2.7]], sides, x, y, z, "y");
  // two dolphins writhing round the column, heads down, tails up
  if (detail) {
    for (const ph of [0, Math.PI]) {
      const pts = [], rad = [];
      for (let j = 0; j <= 10; j++) {
        const t = j / 10, a = ph + t * Math.PI * 2.2;
        const rr = 0.17 + 0.07 * Math.sin(t * Math.PI);
        pts.push([x + Math.cos(a) * rr, y + 0.25 + t * 1.15, z + Math.sin(a) * rr]);
        rad.push(0.035 + 0.06 * Math.sin(Math.min(1, t * 1.4) * Math.PI) * (1 - t * 0.5));
      }
      m.tube(pts, rad, 5);
    }
  }
  m.use(M.globe);
  m.lathe([[0.04, 0], [0.17, 0.06], [0.24, 0.24], [0.2, 0.42], [0.08, 0.5]], sides, x, y + 2.7, z);
  m.use(M.gilt);
  m.lathe([[0.1, 0.48], [0.12, 0.56], [0.05, 0.66], [0.0, 0.78]], 6, x, y + 2.7, z);
}

// Stepped granite river stairs over the first 6 m of water.
function riverStairs(m, side, z0, z1, mobile) {
  const steps = 8, tread = RIVER.ramp / steps, seg = mobile ? 30 : 15;
  const edge = side < 0 ? RIVER.west : RIVER.east;
  for (let k = 0; k < steps; k++) {
    const top = RIVER.bed * ((k + 0.5) / steps);
    const a = edge - side * k * tread, b = edge - side * (k + 1) * tread;
    const x0 = Math.min(a, b), x1 = Math.max(a, b);
    const wet = top < RIVER.surface + 0.5;
    for (let z = z0; z < z1 - 0.01; z += seg) {
      const zb = Math.min(z1, z + seg);
      m.use(wet ? M.graniteWet : M.granite, 0.16);
      // tread top, riser toward the water, end caps only at the run ends
      m.face([x0, top, zb], [x1, top, zb], [x1, top, z], [x0, top, z]);
      const rx = side < 0 ? x1 : x0;
      if (side < 0) m.face([rx, top - tread * 0.55, zb], [rx, top - tread * 0.55, z], [rx, top, z], [rx, top, zb]);
      else m.face([rx, top - tread * 0.55, z], [rx, top - tread * 0.55, zb], [rx, top, zb], [rx, top, z]);
      // joint line: a slightly darker nosing strip
      if (mobile) continue;
      m.use(M.graniteDark);
      const nx = side < 0 ? x1 - 0.06 : x0, nX = side < 0 ? x1 : x0 + 0.06;
      m.face([nx, top + 0.004, zb], [nX, top + 0.004, zb], [nX, top + 0.004, z], [nx, top + 0.004, z]);
    }
  }
  // coping strip flush with the land, long granite blocks
  m.use(M.granite, 0.12);
  const cx0 = side < 0 ? edge - 0.6 : edge, cx1 = side < 0 ? edge : edge + 0.6;
  for (let z = z0; z < z1 - 0.01; z += 3) {
    const zb = Math.min(z1, z + 2.97);
    m.face([cx0, 0.012, zb], [cx1, 0.012, zb], [cx1, 0.012, z], [cx0, 0.012, z]);
  }
  // end walls where a run stops (bridge abutment)
  m.use(M.granite, 0.1);
  for (const zz of [z0, z1]) {
    if (Math.abs(zz) > 400) continue;
    const xa = Math.min(edge, edge - side * RIVER.ramp), xb = Math.max(edge, edge - side * RIVER.ramp);
    const f = zz === z0 ? 1 : -1;
    if (f > 0) m.face([xa, RIVER.bed - 0.3, zz], [xb, RIVER.bed - 0.3, zz], [xb, 0, zz], [xa, 0, zz]);
    else m.face([xb, RIVER.bed - 0.3, zz], [xa, RIVER.bed - 0.3, zz], [xa, 0, zz], [xb, 0, zz]);
  }
}

function riverZ(x) {
  return Math.sqrt(Math.max(0, RIVER.playRadius ** 2 - x * x));
}

// Westminster Bridge: granite piers and abutments, seven segmental iron arches,
// pierced spandrels with shields, Gothic balustrade, lamp standards on dies.
function bridge(m, cut, mobile, f) {
  const zN = BR.north, zS = BR.south;
  // deck plate and fascia
  m.use(M.soffit);
  m.box(RIVER.west, -0.34, zN + 0.3, RIVER.east, -0.12, zS - 0.3, "t");
  m.use(M.green);
  for (const [z0, z1] of [[zN, zN + 0.32], [zS - 0.32, zS]]) {
    m.use(M.green);
    m.box(RIVER.west, -0.36, z0, RIVER.east, 0.1, z1, "t");
    // gilded bead along the string course, proud of the outer face
    const zo = z0 === zN ? zN : zS, out = z0 === zN ? -0.03 : 0.03;
    m.use(M.gilt);
    m.box(RIVER.west, -0.07, Math.min(zo, zo + out), RIVER.east, -0.03, Math.max(zo, zo + out));
  }
  // road surface
  const Y = 0;
  const strip = (mat, z0, z1, y = Y, jitter = 0) => {
    m.use(mat, jitter);
    m.face([RIVER.west, y, z1], [RIVER.east, y, z1], [RIVER.east, y, z0], [RIVER.west, y, z0]);
  };
  strip(M.asphalt, 42.2, 53.8, Y + 0.002);
  strip(M.cycle, 40.6, 42.0, Y + 0.002);
  strip(M.cycle, 54.0, 55.4, Y + 0.002);
  // kerbs between carriageway, cycle tracks and footways
  m.use(M.kerb, 0.1);
  for (const z of [40.45, 42.0, 53.8, 55.4]) m.box(RIVER.west, 0, z, RIVER.east, 0.1, z + 0.2, "bwe");
  // footways: one strip for distance, slab courses near (fine set)
  for (const [z0, z1] of [[zN + 0.32, 40.45], [55.6, zS - 0.32]]) {
    m.use(M.paving, 0.05);
    m.face([RIVER.west, 0.1, z1], [RIVER.east, 0.1, z1], [RIVER.east, 0.1, z0], [RIVER.west, 0.1, z0]);
    if (mobile) continue;
    for (let x = RIVER.west, i = 0; x < RIVER.east - 0.01; x += 0.9, i++) {
      if (i % 2) continue;
      f.use(M.paving2, 0.12);
      const xb = Math.min(RIVER.east, x + 0.87);
      f.face([x, 0.103, z1], [xb, 0.103, z1], [xb, 0.103, z0], [x, 0.103, z0]);
    }
  }
  // lane markings: 4 lanes, dashed dividers, solid edge lines
  m.use(M.line);
  for (const z of [42.45, 53.55]) m.face([RIVER.west, 0.006, z + 0.05], [RIVER.east, 0.006, z + 0.05], [RIVER.east, 0.006, z - 0.05], [RIVER.west, 0.006, z - 0.05]);
  f.use(M.line);
  for (const z of [45.1, 48.0, 50.9]) {
    const dash = z === 48 ? 6 : 3, gap = z === 48 ? 3 : 6;
    for (let x = RIVER.west + 1; x < RIVER.east - 1; x += dash + gap) {
      const xb = Math.min(RIVER.east - 1, x + dash);
      f.face([x, 0.006, z + 0.06], [xb, 0.006, z + 0.06], [xb, 0.006, z - 0.06], [x, 0.006, z - 0.06]);
    }
  }

  // piers: granite, pointed cutwaters, coursed plinth, body and cap
  for (const px of PIERS) {
    const h = PIER_W / 2;
    const poly = (inset, ext) => [
      [px - h + inset, zN - ext + 1.6], [px, zN - ext], [px + h - inset, zN - ext + 1.6],
      [px + h - inset, zS + ext - 1.6], [px, zS + ext], [px - h + inset, zS + ext - 1.6],
    ].map(([x, z]) => [x, z]).reverse();
    m.use(M.graniteWet, 0.14);
    m.prism(poly(-0.12, 3.1), RIVER.bed - 0.6, -2.1, false);
    m.use(M.granite, 0.14);
    m.prism(poly(0, 2.9), -2.1, SPRING_Y, false);
    m.use(M.granite, 0.06);
    m.prism(poly(-0.1, 3.0), SPRING_Y, SPRING_Y + 0.14, true);
    m.use(M.granite, 0.06);
    m.prism(poly(0.12, 2.75), SPRING_Y + 0.14, SPRING_Y + 0.22, true);
    // iron bearing block on the cap, spandrel post up to the deck
    m.use(M.greenDark);
    m.box(px - 0.6, SPRING_Y + 0.22, zN, px + 0.6, -0.34, zS, "b");
  }
  // abutments: granite faces under the bridge ends
  for (const [x0, x1] of [[RIVER.west, RIVER.west + 1.0], [RIVER.east - 1.0, RIVER.east]]) {
    m.use(M.granite, 0.14);
    m.box(x0, RIVER.bed - 0.6, zN - 2.0, x1, -0.34, zS + 2.0);
  }

  // arch ribs: outer faces plus inner ribs every ~2.4 m across the width
  const ribZ = [];
  const nInner = mobile ? 2 : 8;
  ribZ.push(zN + 0.18);
  for (let r = 1; r <= nInner; r++) ribZ.push(zN + 0.18 + ((zS - zN - 0.36) * r) / (nInner + 1));
  ribZ.push(zS - 0.18);
  const segs = mobile ? 8 : 14;
  for (let k = 0; k < SPANS; k++) {
    const x0 = RIVER.west + k * (SPAN + PIER_W);
    for (let ri = 0; ri < ribZ.length; ri++) {
      const z = ribZ[ri], outer = ri === 0 || ri === ribZ.length - 1;
      const t = outer ? 0.22 : 0.12, d = outer ? 0.26 : 0.2;
      const g = outer ? m : f;
      let prev = null;
      for (let j = 0; j <= segs; j++) {
        const x = x0 + (j / segs) * SPAN, y = archY(x);
        if (prev) {
          const [px, py] = prev;
          // underside lit green from below (Illuminated River, 2021)
          g.use(M.greenGlow);
          g.face([px, py, z - t], [x, y, z - t], [x, y, z + t], [px, py, z + t]);
          g.use(outer ? M.green : M.greenLit);
          if (!outer) g.face([px, py + d, z + t], [x, y + d, z + t], [x, y + d, z - t], [px, py + d, z - t]);
          g.face([px, py, z + t], [x, y, z + t], [x, y + d, z + t], [px, py + d, z + t]);
          g.face([x, y, z - t], [px, py, z - t], [px, py + d, z - t], [x, y + d, z - t]);
        }
        prev = [x, y];
      }
    }
    // shields in the spandrels over each pier, both faces
    const sx = x0 - PIER_W / 2;
    if (k > 0)
      for (const [z, sd] of [[zN - 0.06, -1], [zS + 0.06, 1]]) {
        f.use(M.gilt);
        f.box(sx - 0.26, -1.0, z - 0.03, sx + 0.26, -0.46, z + 0.03);
        f.use(M.red);
        f.box(sx - 0.2, -0.94, z + sd * 0.03, sx + 0.2, -0.54, z + sd * 0.05);
      }
  }

  // pierced spandrel panels on both faces (cut-out ironwork)
  const spV = (y) => 0.5 * ((y - SPRING_Y) / (-0.34 - SPRING_Y));
  for (let k = 0; k < SPANS; k++) {
    const x0 = RIVER.west + k * (SPAN + PIER_W), cols = mobile ? 8 : 16;
    for (let j = 0; j < cols; j++) {
      const xa = x0 + (j / cols) * SPAN, xb = x0 + ((j + 1) / cols) * SPAN;
      const ya = archY(xa) + 0.2, yb = archY(xb) + 0.2, top = -0.34;
      if (ya > top - 0.05 && yb > top - 0.05) continue;
      for (const z of [zN + 0.05, zS - 0.05]) {
        cut.quad(xa, Math.min(ya, top), xb, Math.min(yb, top), top, z, 0.9, spV);
      }
    }
  }

  // parapets: green iron plinth, pierced balustrade, handrail, dies
  const railTop = 1.22;
  for (const [z, sd] of [[zN + 0.16, -1], [zS - 0.16, 1]]) {
    m.use(M.green);
    m.box(RIVER.west, 0.1, z - 0.16, RIVER.east, 0.3, z + 0.16, "b");
    m.box(RIVER.west, railTop - 0.1, z - 0.13, RIVER.east, railTop, z + 0.13);
    m.use(M.gilt);
    m.box(RIVER.west, railTop - 0.13, z - 0.135, RIVER.east, railTop - 0.1, z + 0.135, "tb");
    cut.quad(RIVER.west, 0.3, RIVER.east, 0.3, railTop - 0.1, z, 1.2, (y) => 0.5 + 0.5 * ((y - 0.3) / (railTop - 0.4)));
    // dies: over each pier (with lamps), at the ends, and halfway along spans
    const dies = [RIVER.west + 0.5, ...PIERS, RIVER.east - 0.5];
    const mids = [];
    for (let k = 0; k < SPANS; k++) mids.push(RIVER.west + k * (SPAN + PIER_W) + SPAN / 2);
    for (const dx of [...dies, ...mids]) {
      const big = dies.includes(dx);
      const w = big ? 0.62 : 0.34;
      m.use(big && (dx < RIVER.west + 1 || dx > RIVER.east - 1) ? M.granite : M.green, 0.06);
      m.box(dx - w / 2, 0.1, z - 0.24, dx + w / 2, railTop + 0.06, z + 0.24, "b");
      f.use(M.gilt);
      if (!big) f.lathe([[0.06, 0], [0.08, 0.08], [0, 0.32]], 4, dx, railTop + 0.06, z, "y", Math.PI / 4);
      // Gothic blind panel on the outer die face
      f.use(M.greenDark);
      f.box(dx - w / 2 + 0.06, 0.4, z + sd * 0.245, dx + w / 2 - 0.06, railTop - 0.2, z + sd * 0.255, "b");
    }
    for (const dx of dies) bridgeLamp(m, dx, railTop + 0.06, z, sd, !mobile, f);
  }
}

// Bridge lamp positions, for the water glints.
function bridgeLampSpots() {
  const out = [];
  for (const z of [BR.north + 0.16, BR.south - 0.16])
    for (const x of [RIVER.west + 0.5, ...PIERS, RIVER.east - 0.5]) out.push([x, 1.28 + 3.4, z]);
  return out;
}

// Cut-out ironwork quads (balustrade and spandrels) collect here.
class CutMesher {
  constructor() {
    this.p = [];
    this.n = [];
    this.uv = [];
    this.i = [];
  }
  // vertical quad along x at depth z: bottom edge from (xa,ya) to (xb,yb), top at yt.
  quad(xa, ya, xb, yb, yt, z, tile, vOf) {
    const b = this.p.length / 3;
    for (const [x, y] of [[xa, ya], [xb, yb], [xb, yt], [xa, yt]]) {
      this.p.push(x, y, z);
      this.n.push(0, 0, z < BR.z ? -1 : 1);
      this.uv.push(x / tile, vOf(y));
    }
    this.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

// ---- London Eye ----
// Static: spindle, A-frame legs on the South Bank side leaning over the
// river, footings and backstay cables. Rotating: rim truss, spokes, hub.
const EYE_NODES_DESKTOP = 64;
const CAPSULES = 32;
// Pod centre radius: outside the rim's outer chord, so a pod clears it.
const CAP_R = EYE.radius + 1.32;
// Pod (passenger capsule) size: half length, glass radius, vertical squash,
// floor height (pod space, long axis X = the wheel's axis).
const POD = { L: 2.45, R: 1.1, SY: 0.9, FLOOR: -0.64 };

// glassM collects the static Eye glass (queue rails), drawn with the pod glass.
function eyeStatic(m, mobile, glassM) {
  const { x, y, z } = EYE;
  const apexX = x + 8.2;
  // The spindle: a long white tube through the hub to the A-frame apex,
  // with a bearing housing at each flange and a cone cap on the river end.
  // DC34 EYE: white steel with a soft pink wash from the hub's LEDs.
  m.use(M.eyeHub);
  m.lathe([[0.0, -7.4], [0.7, -7.1], [1.05, -6.4], [1.05, -5.6], [1.3, -5.4], [1.3, -4.9], [1.05, -4.7],
    [1.05, 4.7], [1.3, 4.9], [1.3, 5.4], [1.05, 5.6], [1.05, 8.4], [1.35, 8.6], [1.35, 9.6], [0.6, 9.9]],
    mobile ? 10 : 16, x, y, z, "x");
  // DC34 EYE cantilever detail: the spindle is held from one side only, so
  // its land end is a stiffened box: ribs from the bearing to the apex,
  // bolted collars, and pink LED rings at the river cap and the apex.
  m.use(M.eyeGrey);
  const sr = mobile ? 4 : 8;
  for (let k = 0; k < sr; k++) {
    const a = (k / sr) * Math.PI * 2, cy = Math.cos(a), cz = Math.sin(a);
    m.tube([[x + 5.6, y + cy * 1.12, z + cz * 1.12], [x + 8.4, y + cy * 1.12, z + cz * 1.12], [x + 8.6, y + cy * 1.42, z + cz * 1.42]], 0.08, 3);
  }
  for (const [cx, r] of [[x + 6.9, 1.2], [x + 7.7, 1.2]]) m.lathe([[r, cx - 0.1], [r, cx + 0.1]], mobile ? 10 : 16, 0, y, z, "x");
  m.use(M.eyeLed);
  for (const [cx, r] of [[x - 6.6, 1.12], [x + 9.62, 1.4]]) {
    const ring = [], n = mobile ? 12 : 20;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      ring.push([cx, y + Math.cos(a) * r, z + Math.sin(a) * r]);
    }
    m.tube(ring, 0.07, 3, true);
  }
  eyePier(m, mobile);
  eyeBoarding(m, glassM, mobile);
  // A-frame: two tapered legs from footings to the apex casting
  const feet = [[x + 22, -10.5], [x + 22, 10.5]];
  for (const [fx, dz] of feet) {
    m.use(M.eyeWhite);
    const pts = [], rad = [];
    for (let j = 0; j <= 4; j++) {
      const t = j / 4;
      pts.push([fx + (apexX + 0.6 - fx) * t, 0.6 + (y - 0.4 - 0.6) * t, z + dz * (1 - t) + Math.sign(dz) * 1.0 * t]);
      rad.push(1.05 - 0.45 * t);
    }
    m.tube(pts, rad, mobile ? 8 : 12);
    m.use(M.concrete, 0.06);
    m.box(fx - 2.2, 0, z + dz - 2.2, fx + 2.2, 0.7, z + dz + 2.2, "b");
    m.use(M.eyeGrey);
    m.boxC(fx, 0.95, z + dz, 1.6, 0.5, 1.6, "b");
  }
  // cross tie between the legs low down
  m.use(M.eyeWhite);
  const tieT = 0.28;
  const legAt = (dz, t) => [x + 22 + (apexX + 0.6 - x - 22) * t, 0.6 + (y - 1.0) * t, z + dz * (1 - t) + Math.sign(dz) * t];
  m.tube([legAt(-10.5, tieT), legAt(10.5, tieT)], 0.42, mobile ? 6 : 8);
  // apex casting
  m.use(M.eyeGrey);
  m.boxC(apexX + 0.9, y, z, 2.6, 3.0, 3.6);
  // backstay cables: three per side to anchor blocks behind the legs
  m.use(M.cable);
  for (const s of [-1, 1]) {
    const ax = x + 23.5, az = z + s * 4.5;
    for (let c = -1; c <= 1; c++)
      m.tube([[apexX + 1.6, y + 0.8 + c * 0.35, z + s * 1.2], [ax, 0.9, az + c * 0.6]], 0.09, 3);
    m.use(M.concrete, 0.06);
    m.box(ax - 1.4, 0, az - 1.8, ax + 1.4, 0.9, az + 1.8, "b");
    m.use(M.cable);
  }
}

// DC32 EYE: the boarding strip under the wheel's foot on the walk: a flush
// inset band of pale non-slip paving with yellow edge lines along the line
// the lowest pods follow (the lowest pod clears it by a hand's width), and a
// run of low glass queue rails on the land side, leaving the walk open.
const BOARD = { x0: 150.25, x1: 155.9, z0: EYE.z - 10, z1: EYE.z + 10 };
function eyeBoarding(m, glassM, mobile) {
  const { x0, x1, z0, z1 } = BOARD, top = 0.012;
  m.use(M.granite, 0.05);
  m.box(x0, 0.004, z0, x1, top, z1, "b");
  m.use(M.line);
  for (const [a, b] of [[x0 + 0.15, x0 + 0.3], [x1 - 0.3, x1 - 0.15]]) m.box(a, top, z0, b, top + 0.004, z1, "b");
  m.use(M.gilt);
  for (const zz of [z0, z1]) m.box(x0, top, zz - 0.12, x1, top + 0.004, zz + 0.12, "b");
  // glass queue rails: steel posts and handrail, glass infill panels
  const rx = x1 + 0.55, step = mobile ? 4 : 2;
  m.use(M.eyeGrey);
  for (let zz = z0; zz <= z1 + 1e-6; zz += step) m.boxC(rx, 0.5, zz, 0.08, 1.0, 0.08, "b");
  m.tube([[rx, 1.02, z0], [rx, 1.02, z1]], 0.04, mobile ? 3 : 4);
  m.boxC(rx, 0.06, (z0 + z1) / 2, 0.1, 0.12, z1 - z0, "b");
  glassM.use(M.glass);
  glassM.box(rx - 0.02, 0.14, z0 + 0.06, rx + 0.02, 0.96, z1 - 0.06);
}

// DC32 EYE: the boarding pier. A white steel deck over the water beside the
// wheel's foot (the promenade, x > 150, stays clear), on white lattice
// girders and tubular piles, with a lattice railing and deck lamps.
function eyePier(m, mobile) {
  const x0 = 144.2, x1 = RIVER.east, z0 = EYE.z - 26, z1 = EYE.z + 26, top = -0.02;
  m.use(M.deckBoard, 0.08);
  m.box(x0, top - 0.14, z0, x1, top, z1, "b");
  // white edge fascia and the lower chord of the lattice girder
  m.use(M.eyeWhite);
  m.box(x0 - 0.12, top - 0.75, z0, x0, top + 0.02, z1);
  for (const zz of [z0, z1]) m.box(x0, top - 0.75, zz - 0.12, x1, top + 0.02, zz + 0.12);
  const low = -1.25;
  m.tube([[x0 - 0.06, low, z0], [x0 - 0.06, low, z1]], 0.1, 4);
  // girder lattice under the outer edge: verticals and X diagonals
  const bay = mobile ? 4.4 : 2.2;
  for (let zz = z0; zz <= z1 + 1e-6; zz += bay) {
    m.tube([[x0 - 0.06, low, zz], [x0 - 0.06, top - 0.75, zz]], 0.06, 3);
    if (zz + bay <= z1 + 1e-6) {
      m.tube([[x0 - 0.06, low, zz], [x0 - 0.06, top - 0.75, zz + bay]], 0.045, 3);
      if (!mobile) m.tube([[x0 - 0.06, top - 0.75, zz], [x0 - 0.06, low, zz + bay]], 0.045, 3);
    }
  }
  // tubular piles into the river bed, with cross bracing
  for (let zz = z0 + 2; zz <= z1 - 1.9; zz += 8) {
    for (const px of [x0 + 0.5, x1 - 1.6]) m.tube([[px, top - 0.7, zz], [px, -3.4, zz]], 0.28, mobile ? 6 : 8);
    m.tube([[x0 + 0.5, low, zz], [x1 - 1.6, -2.6, zz]], 0.07, 3);
  }
  // railing on the river edge and the two ends: posts, rails and lattice
  const rail = (a, b) => {
    const [ax, az] = a, [bx, bz] = b, len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 1.5));
    for (let k = 0; k <= n; k++) {
      const t = k / n, px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
      m.tube([[px, top, pz], [px, top + 1.1, pz]], 0.04, 3);
      if (k < n && !mobile) {
        const qx = ax + (bx - ax) * (k + 1) / n, qz = az + (bz - az) * (k + 1) / n;
        m.tube([[px, top + 0.12, pz], [qx, top + 0.95, qz]], 0.022, 3);
        m.tube([[px, top + 0.95, pz], [qx, top + 0.12, qz]], 0.022, 3);
      }
    }
    m.tube([[ax, top + 1.1, az], [bx, top + 1.1, bz]], 0.055, 4);
    m.tube([[ax, top + 0.55, az], [bx, top + 0.55, bz]], 0.03, 3);
  };
  rail([x0 + 0.1, z0 + 0.1], [x0 + 0.1, z1 - 0.1]);
  rail([x0 + 0.1, z0 + 0.1], [x1 - 0.1, z0 + 0.1]);
  rail([x0 + 0.1, z1 - 0.1], [x1 - 0.1, z1 - 0.1]);
  // low deck lamps along the railing
  for (let zz = z0 + 4; zz < z1 - 2; zz += 8) {
    m.use(M.eyeWhite);
    m.boxC(x0 + 0.45, top + 0.35, zz, 0.22, 0.7, 0.22, "b");
    m.use(M.deckLamp);
    m.boxC(x0 + 0.45, top + 0.76, zz, 0.3, 0.12, 0.3);
  }
}

function eyeWheel(mobile) {
  const m = new Mesher();
  const N = mobile ? 32 : EYE_NODES_DESKTOP, R = EYE.radius, Ri = R - 2.6, hw = 1.5;
  const node = (i, r, x) => {
    const a = (i / N) * Math.PI * 2;
    return [x, -Math.cos(a) * r, -Math.sin(a) * r];
  };
  const A = [], B = [], Cc = [];
  for (let i = 0; i < N; i++) {
    A.push(node(i, R, -hw));
    B.push(node(i, R, hw));
    Cc.push(node(i, Ri, 0));
  }
  // DC34 EYE: the rim truss and the hub take the pink LED wash (eyeTruss).
  m.use(M.eyeTruss);
  const cs = mobile ? 4 : 6;
  m.tube(A, 0.27, cs, true);
  m.tube(B, 0.27, cs, true);
  m.tube(Cc, 0.34, cs, true);
  // lacing: cross members and diagonals of the triangular truss
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    m.tube([A[i], B[i]], 0.1, 3);
    m.tube([A[i], Cc[i]], 0.12, 3);
    m.tube([B[i], Cc[i]], 0.12, 3);
    // the open triangulated lattice that reads as a truss from the walk
    m.tube([A[i], Cc[j]], 0.08, 3);
    m.tube([B[j], Cc[i]], 0.08, 3);
    if (!mobile) {
      m.tube([A[i], B[j]], 0.06, 3);
      m.tube([A[j], Cc[i]], 0.06, 3);
    }
  }
  // LED strip on the outer chords, and a bright LED node at every panel
  // point of both chords (the dotted ring in the night photo).
  m.use(M.eyeLed);
  const led = (src, dx, out = 0.26) => src.map(([x, y, z]) => {
    const l = Math.hypot(y, z);
    return [x + dx, (y / l) * (l + out), (z / l) * (l + out)];
  });
  m.tube(led(A, 0), 0.085, 3, true);
  m.tube(led(B, 0), 0.085, 3, true);
  m.use(M.eyeNode);
  for (const src of [led(A, 0, 0.34), led(B, 0, 0.34)])
    for (const [x, y, z] of src) m.boxC(x, y, z, 0.26, 0.26, 0.26);
  if (!mobile) {
    m.use(M.eyeLed);
    m.tube(led(Cc, 0, -0.36), 0.07, 3, true);
  }
  // 64 spoke cables: 32 from each hub flange, alternate rim nodes
  m.use(M.cable);
  const spokes = 64;
  for (let s = 0; s < spokes; s++) {
    const side = s % 2 ? 1 : -1, a = (s / spokes) * Math.PI * 2;
    const fx = side * 4.4;
    const from = [fx, -Math.cos(a) * 3.1, -Math.sin(a) * 3.1];
    const to = [side * hw * 0.6, -Math.cos(a) * (Ri + 0.1), -Math.sin(a) * (Ri + 0.1)];
    m.tube([from, to], 0.07, 3);
  }
  // rotation cables: chords between rim nodes, the second set of cables
  // seen against the sky
  if (!mobile)
    for (let s = 0; s < 16; s++) {
      const a0 = (s / 16) * Math.PI * 2, a1 = a0 + Math.PI / 4;
      m.tube([[0, -Math.cos(a0) * (Ri + 0.1), -Math.sin(a0) * (Ri + 0.1)], [0, -Math.cos(a1) * 3.4, -Math.sin(a1) * 3.4]], 0.05, 3);
    }
  // The hub: a drum between two big cable flanges (the spoke anchors), each
  // flange a ribbed disc; recognizable from the walk and the bridge.
  m.use(M.eyeHub);
  m.lathe([[1.4, -4.9], [3.4, -4.7], [3.5, -4.25], [3.25, -4.05], [1.9, -3.7], [2.05, -1.2], [2.3, -0.9], [2.3, 0.9],
    [2.05, 1.2], [1.9, 3.7], [3.25, 4.05], [3.5, 4.25], [3.4, 4.7], [1.4, 4.9]], mobile ? 12 : 24, 0, 0, 0, "x");
  // DC34 EYE hub detail: stiffening ribs along the drum, the spoke anchor
  // plates on each flange face, and an LED ring round each flange rim.
  m.use(M.eyeGrey);
  const ribs = mobile ? 8 : 16;
  for (const fx of [-4.5, 4.5])
    for (let k = 0; k < ribs; k++) {
      const a = (k / ribs) * Math.PI * 2;
      m.tube([[fx, -Math.cos(a) * 1.5, -Math.sin(a) * 1.5], [fx, -Math.cos(a) * 3.3, -Math.sin(a) * 3.3]], 0.11, 3);
    }
  if (!mobile)
    for (let k = 0; k < 12; k++) {
      const a = ((k + 0.5) / 12) * Math.PI * 2, y = -Math.cos(a), z = -Math.sin(a);
      m.tube([[-3.7, y * 1.98, z * 1.98], [-1.1, y * 2.32, z * 2.32], [1.1, y * 2.32, z * 2.32], [3.7, y * 1.98, z * 1.98]], 0.09, 3);
    }
  for (const fx of [-1, 1]) {
    const ring = [], n = mobile ? 16 : 32;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      ring.push([fx * 4.28, -Math.cos(a) * 3.56, -Math.sin(a) * 3.56]);
    }
    m.use(M.eyeLed);
    m.tube(ring, 0.09, 3, true);
    m.use(M.eyeGrey);
    // bearing collar where the hub rides on the spindle
    m.lathe([[1.55, fx * 4.9], [1.55, fx * 5.25], [1.25, fx * 5.4]], mobile ? 10 : 18, 0, 0, 0, "x");
  }
  // Mounting forks: at each pod a white triangular support per side, two
  // arms from the outer chord either side of the pod's station to the
  // bearing boss on its axis, closed by a tie, so the pod hangs between
  // them and turns level in its rings.
  m.use(M.eyeWhite);
  const boss = POD.L + 0.16, da = 0.032;
  for (let c = 0; c < CAPSULES; c++) {
    const a = (c / CAPSULES) * Math.PI * 2;
    const hub = [0, -Math.cos(a) * CAP_R, -Math.sin(a) * CAP_R];
    for (const sx of [-1, 1]) {
      const p1 = [sx * boss, hub[1], hub[2]], feet = [];
      for (const off of [-da, da]) {
        const b = a + off, f = [sx * hw, -Math.cos(b) * (R + 0.1), -Math.sin(b) * (R + 0.1)];
        feet.push(f);
        m.tube([f, p1], 0.1, 4);
      }
      m.tube(feet, 0.075, 3);
      if (!mobile) {
        const mid = (k) => feet[k].map((v, i) => (v + p1[i]) / 2);
        m.tube([mid(0), mid(1)], 0.05, 3);
      }
    }
  }
  return m.geometry();
}

// DC32 EYE pods: the real capsules are ovoid all-glass cabins on a white
// steel base, with glazing bars, a band and a bearing ring round each end,
// doors on one side, an oval bench in the middle and people at the glass.
// Two pieces with the same pod space (long axis X, floor at POD.FLOOR):
// the opaque hull and interior (merged vertex material) and the glazing.
function podRadius(t) {
  // blunt ovoid: superellipse along the length
  return POD.R * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), 2.6)), 1 / 2.6);
}
function podShell(m, sides, steps, r0, t0, t1, flatten = true) {
  // lathe from t0 to t1 (fractions of the half length), bottom flattened
  // to the floor so the cabin sits on its base like the real pods
  const prof = [];
  for (let j = 0; j <= steps; j++) {
    const t = t0 + ((t1 - t0) * j) / steps;
    prof.push([Math.max(0.04, podRadius(t) + r0), t * POD.L]);
  }
  const start = m.p.length / 3;
  m.lathe(prof, sides, 0, 0, 0, "x", 0, POD.SY);
  if (flatten)
    for (let k = start; k < m.p.length / 3; k++)
      if (m.p[k * 3 + 1] < POD.FLOOR - 0.04) m.p[k * 3 + 1] = POD.FLOOR - 0.04 + (m.p[k * 3 + 1] - POD.FLOOR + 0.04) * 0.12;
}
// One passenger, feet on the pod floor (pod space). Seated ones sit on the
// bench edge with the thighs forward.
function passenger(m, px, pz, h, face, coat, hat, seated, mobile) {
  const F = POD.FLOOR, sd = mobile ? 5 : 7, y = (k) => F + k * h, fz = face * 1;
  const hip = seated ? 0.3 : 0.47;
  // legs: trousers, shoes
  m.use(M.podPeople);
  for (const sx of [-1, 1]) {
    const lx = px + sx * 0.075;
    if (seated) {
      m.tube([[lx, y(0.02), pz + fz * 0.3], [lx, y(0.3), pz + fz * 0.28], [lx, y(hip), pz]], [0.05, 0.055, 0.065], 4);
    } else m.tube([[lx, y(0.03), pz], [lx + sx * 0.005, y(0.25), pz], [lx, y(hip), pz]], [0.047, 0.055, 0.068], 4);
    m.boxC(lx, F + 0.03, pz + fz * (seated ? 0.34 : 0.04), 0.09, 0.06, 0.2);
  }
  // coat: a tapered body, fuller at the hem, with the shoulders
  m.use(coat);
  const base = seated ? hip - 0.02 : hip - 0.12;
  m.lathe([[0.0, 0], [0.15, 0], [0.165, (0.08 * h)], [0.14, (0.62 - base) * h], [0.165, (0.75 - base) * h], [0.12, (0.8 - base) * h], [0.05, (0.82 - base) * h]],
    sd, px, y(base), pz, "y", 0, 0.62);
  // arms: shoulder, elbow, hand, in the coat sleeves; one may rest on the rail
  for (const sx of [-1, 1]) {
    const reach = sx > 0 && !seated ? 0.16 : 0.07;
    const sh = [px + sx * 0.17, y(0.76), pz], el = [px + sx * 0.21, y(0.6), pz + fz * reach * 0.6],
      hd = [px + sx * 0.17, y(seated ? 0.5 : 0.47), pz + fz * reach];
    m.tube([sh, el, hd], [0.05, 0.045, 0.04], 4);
    m.use(M.podSkin);
    m.boxC(hd[0], hd[1] - 0.03, hd[2], 0.06, 0.07, 0.06);
    m.use(coat);
  }
  // head and neck
  m.use(M.podSkin);
  m.lathe([[0.0, -0.1], [0.045, -0.09], [0.08, -0.04], [0.088, 0.02], [0.07, 0.08], [0.0, 0.1]], sd, px, y(0.9), pz, "y");
  // knitted hat (with a bobble) or hair
  m.use(hat);
  if (hat === M.podHair) m.lathe([[0.0, 0.02], [0.093, 0.0], [0.09, 0.06], [0.05, 0.1], [0.0, 0.11]], sd, px, y(0.9), pz - fz * 0.01, "y");
  else {
    m.lathe([[0.094, 0.0], [0.095, 0.05], [0.07, 0.1], [0.0, 0.125]], sd, px, y(0.9) + 0.02, pz, "y");
    if (!mobile) m.boxC(px, y(0.9) + 0.15, pz, 0.05, 0.05, 0.05);
  }
}

// The pink stripe round the cabin at sill height: a closed hoop on the
// shell in the plane y = POD.FLOOR + 0.16 (pod space).
function podSill(m, n, out) {
  const y0 = POD.FLOOR + 0.16, pts = [];
  m.use(M.podSill);
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2, t = Math.cos(a) * 0.97;
    const r = podRadius(t), q = Math.max(0, 1 - (y0 / (r * POD.SY)) ** 2);
    pts.push([t * POD.L, y0, Math.sign(Math.sin(a)) * (r * Math.sqrt(q) + out)]);
  }
  m.tube(pts, 0.055, 3, true);
}

function podGeometry(mobile) {
  const m = new Mesher(), g = new Mesher();
  const sides = mobile ? 8 : 18, steps = mobile ? 5 : 12, L = POD.L, F = POD.FLOOR;
  // glazing: the whole cabin between the end bands
  g.use(M.glass);
  podShell(g, sides, steps, 0, -1, 1);
  // grey steel base shell under the floor (the lower hull)
  m.use(M.podSilver);
  const hull = [];
  const hs = mobile ? 4 : 8;
  for (let j = 0; j <= hs; j++) {
    const t = -0.9 + (1.8 * j) / hs;
    hull.push([Math.max(0.05, podRadius(t) * 0.86), t * L]);
  }
  {
    const start = m.p.length / 3;
    m.lathe(hull, sides, 0, 0, 0, "x", 0, POD.SY);
    // keep only the part under the floor: squash the top half down onto it
    for (let k = start; k < m.p.length / 3; k++) {
      const y = m.p[k * 3 + 1];
      m.p[k * 3 + 1] = y > F ? F : F + (y - F) * 0.2;
    }
  }
  // end caps and the encircling bands at each end, and the bearing rings
  for (const sx of [-1, 1]) {
    // DC34 EYE: two silver belts round the cabin, then the bearing ring
    m.use(M.podSilver);
    podShell(m, sides, 1, 0.05, sx * 0.62 - 0.035, sx * 0.62 + 0.035, true);
    // bearing ring round the end, and the boss the forks hold
    const ring = [], n = mobile ? 8 : 20, rx = sx * (L * 0.93);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      ring.push([rx, Math.cos(a) * (podRadius(0.93) * POD.SY + 0.16), Math.sin(a) * (podRadius(0.93) + 0.16)]);
    }
    m.tube(ring, 0.06, mobile ? 3 : 4, true);
    m.use(M.eyeGrey);
    m.lathe([[0.2, sx * (L + 0.02)], [0.18, sx * (L + 0.2)], [0.0, sx * (L + 0.24)]], mobile ? 5 : 8, 0, 0, 0, "x");
  }
  // glazing bars: black longitudinal mullions over the cabin and hoops
  m.use(M.podMullion);
  const bars = mobile ? [-3, -1.5, 0, 1.5, 3] : [-3, -2, -1, 0, 1, 2, 3];
  for (const b of bars) {
    const ang = (b / 3.4) * (Math.PI / 2) * 1.05, pts = [];
    const bs = mobile ? 4 : 8;
    for (let j = 0; j <= bs; j++) {
      const t = -0.84 + (1.68 * j) / bs, r = podRadius(t) + 0.012;
      pts.push([t * L, Math.cos(ang) * r * POD.SY, Math.sin(ang) * r]);
    }
    m.tube(pts, 0.036, 3);
  }
  const hk = mobile ? 8 : 14;
  for (const t of mobile ? [-0.4, 0.4] : [-0.6, -0.3, 0, 0.3, 0.6]) {
    const r = podRadius(t) + 0.012, pts = [];
    for (let k = 0; k <= hk; k++) {
      const a = -Math.PI / 2 + 0.25 + ((Math.PI * 2 - 0.5) * k) / hk;
      const y = Math.cos(a) * r * POD.SY;
      pts.push([t * L, Math.max(F, y), Math.sin(a) * r]);
    }
    m.tube(pts, 0.034, 3);
  }
  podSill(m, mobile ? 14 : 28, 0.02);
  // doors on the +z side: grey frame and a sill
  m.use(M.podFrame);
  const dz = podRadius(0) + 0.02;
  for (const dx of mobile ? [-0.5, 0.5] : [-0.5, 0, 0.5]) m.tube([[dx, F + 0.02, dz - 0.05], [dx, 0.62, dz - 0.12]], 0.045, 3);
  m.tube([[-0.5, 0.62, dz - 0.12], [0.5, 0.62, dz - 0.12]], 0.045, 3);
  m.boxC(0, F + 0.03, dz - 0.04, 1.1, 0.06, 0.14);
  // interior: floor, the oval bench, a light along the ceiling, people
  m.use(M.podFloor);
  m.box(-L * 0.72, F - 0.02, -0.66, L * 0.72, F + 0.02, 0.66, "b");
  m.use(M.podBench);
  if (!mobile) m.lathe([[0.0, F + 0.02], [0.32, F + 0.02], [0.32, F + 0.4], [0.0, F + 0.42]], 10, 0, 0, 0, "y", 0, 0.45);
  m.box(-0.75, F + 0.02, -0.14, 0.75, F + 0.42, 0.14);
  m.use(M.podLight);
  m.box(-L * 0.55, POD.R * POD.SY - 0.16, -0.12, L * 0.55, POD.R * POD.SY - 0.1, 0.12, "t");
  // Passengers: winter coats, legs, arms, a head with a knitted hat or hair,
  // of varied heights, standing at the glass or seated on the bench.
  // [x, z, height, facing (+1 / -1 z), coat, hat, seated]
  const people = mobile
    ? [[-1.35, 0.42, 1.38, 1, M.podCoat, M.podKnit, 0], [0.95, -0.44, 1.3, -1, M.podNavy, M.podHair, 0], [1.6, 0.36, 1.0, 1, M.podCamel, M.podCoat, 0]]
    : [[-1.55, 0.44, 1.4, 1, M.podCoat, M.podKnit, 0], [-0.95, -0.46, 1.32, -1, M.podCamel, M.podHair, 0],
       [0.95, 0.46, 1.36, 1, M.podNavy, M.podCoat, 0], [1.6, -0.4, 1.26, -1, M.podPeople, M.podKnit, 0],
       [-0.25, 0.22, 1.34, 1, M.podCamel, M.podHair, 1], [0.35, 0.44, 0.98, 1, M.podCoat, M.podKnit, 0]];
  for (const [px, pz, h, face, coat, hat, seated] of people) passenger(m, px, pz, h, face, coat, hat, seated, mobile);
  return { solid: m.geometry(), glass: g.geometry() };
}

// DC32 EYE: a distant pod, cheap (a few hundred indices, opaque, no extra
// draw): the tinted glass cabin with its light, the white base and the two
// end rings, which is all that reads beyond a few tens of metres.
function podFarGeometry(mobile) {
  const m = new Mesher(), F = POD.FLOOR, L = POD.L;
  m.use(M.podGlassFar);
  podShell(m, mobile ? 6 : 8, 4, 0, -0.93, 0.93);
  m.use(M.podSilver);
  const hull = [];
  for (let j = 0; j <= 3; j++) {
    const t = -0.9 + (1.8 * j) / 3;
    hull.push([Math.max(0.05, podRadius(t) * 0.86), t * L]);
  }
  const start = m.p.length / 3;
  m.lathe(hull, mobile ? 6 : 8, 0, 0, 0, "x", 0, POD.SY);
  for (let k = start; k < m.p.length / 3; k++) {
    const y = m.p[k * 3 + 1];
    m.p[k * 3 + 1] = y > F ? F - 0.01 : F + (y - F) * 0.2;
  }
  // DC34 EYE: no white pills at gaming distance: black bars, the pink
  // sill stripe and silver belts stay legible on the far pods too.
  m.use(M.podMullion);
  for (const b of [-2.4, 0, 2.4]) {
    const ang = (b / 3.4) * (Math.PI / 2) * 1.05, pts = [];
    for (let j = 0; j <= 3; j++) {
      const t = -0.84 + (1.68 * j) / 3, r = podRadius(t) + 0.02;
      pts.push([t * L, Math.cos(ang) * r * POD.SY, Math.sin(ang) * r]);
    }
    m.tube(pts, 0.06, 3);
  }
  podSill(m, mobile ? 8 : 12, 0.04);
  m.use(M.podSilver);
  for (const sx of [-1, 1]) {
    podShell(m, mobile ? 6 : 8, 1, 0.04, sx * 0.62 - 0.04, sx * 0.62 + 0.04, true);
    podShell(m, mobile ? 6 : 8, 1, 0.01, sx < 0 ? -1 : 0.93, sx < 0 ? -0.93 : 1, true);
    const ring = [], n = 6;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      ring.push([sx * L * 0.93, Math.cos(a) * (podRadius(0.93) * POD.SY + 0.16), Math.sin(a) * (podRadius(0.93) + 0.16)]);
    }
    m.tube(ring, 0.07, 3, true);
  }
  return m.geometry();
}

// Glazing: tinted, reflective and see-through, so the lit cabin, the bench
// and the people inside read through it; one extra draw for all 32 pods.
function podGlassMaterial(glow) {
  const gm = new T.MeshStandardMaterial({
    color: 0x9cc8e6, roughness: 0.05, metalness: 0.85, transparent: true, opacity: 0.36,
    emissive: 0x16304a, depthWrite: false, side: T.DoubleSide,
  });
  gm.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = glow;
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uGlow;")
      // a fresnel sheen of sky on the glass, stronger at grazing angles
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\nfloat fr = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 3.0);\ntotalEmissiveRadiance += vec3(0.32, 0.45, 0.6) * fr * (0.6 + 0.4 * uGlow);\ndiffuseColor.a = mix(diffuseColor.a, 0.85, fr);");
  };
  gm.customProgramCacheKey = () => "london-river-podglass";
  return gm;
}

// ---- the water ----
function waterMaterial(mobile, NL, NR) {
  const lights = [];
  for (let i = 0; i < NL; i++) lights.push(new T.Vector4(0, -100, 0, 1));
  const lightCols = [];
  for (let i = 0; i < NL; i++) lightCols.push(new T.Vector3());
  const rips = [];
  for (let i = 0; i < NR; i++) rips.push(new T.Vector4(0, 0, -100, 0));
  const pierList = PIERS.map((x) => new T.Vector2(x, BR.z));
  const u = T.UniformsUtils.merge([T.UniformsLib.fog]);
  Object.assign(u, {
    uTime: { value: 0 },
    uDeep: { value: new T.Color(0x4b4e3f) },
    uSkyLo: { value: new T.Color(0.3, 0.3, 0.34) },
    uSkyHi: { value: new T.Color(0.08, 0.09, 0.13) },
    uFoamCol: { value: new T.Color(0.55, 0.56, 0.55) },
    uL: { value: lights },
    uLC: { value: lightCols },
    uRip: { value: rips },
    uDino: { value: new T.Vector4(0, 0, 0, 0) }, // x, z, swimDepth, speed
    uDir: { value: new T.Vector2(0, -1) },
    uPier: { value: pierList },
    // DC34 EYE: the wheel's centre (y, z) and how much of it is still there
    // to mirror, so the reflection leaves with the runaway wheel.
    uEye: { value: new T.Vector3(EYE.y, EYE.z, 1) },
    // R26 HALL: County Hall's mirrored front: its top (m) and lit glazing.
    uCounty: COUNTY_MIRROR,
  });
  return new T.ShaderMaterial({
    uniforms: u,
    defines: {
      NL, NR, NP: PIERS.length, OCT: mobile ? 2 : 4,
      WEST: RIVER.west.toFixed(2), EAST: RIVER.east.toFixed(2),
      WATERLINE: (RIVER.ramp * Math.abs(RIVER.surface / RIVER.bed) + 0.35).toFixed(2),
      BZ: BR.z.toFixed(1), BHALF: ((BR.south - BR.north) / 2).toFixed(1),
      BNORTH: BR.north.toFixed(2), BSOUTH: BR.south.toFixed(2),
      SPANW: SPAN.toFixed(4), PIERW: PIER_W.toFixed(2), CROWN: CROWN_Y.toFixed(3),
      ARAD: (((SPAN / 2) ** 2 + (CROWN_Y - SPRING_Y) ** 2) / (2 * (CROWN_Y - SPRING_Y))).toFixed(4),
      SURF: RIVER.surface.toFixed(2),
      EX: EYE.x.toFixed(1), EY: EYE.y.toFixed(1), EZ: EYE.z.toFixed(1), ER: EYE.radius.toFixed(1),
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
      uniform vec3 uEye;
      uniform vec2 uCounty;
      uniform vec3 uLC[NL];
      uniform vec4 uRip[NR];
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
      // gradient of a directional wave
      vec2 wave(vec2 p, vec2 d, float k, float a, float sp) {
        return d * (a * k * cos(dot(d, p) * k + uTime * sp));
      }
      float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }

      // Arch soffit height of Westminster Bridge at x (1e3 over a pier).
      float archY(float x) {
        float u = x - WEST, per = SPANW + PIERW, k = floor(u / per), lx = u - k * per;
        if (k < 0.0 || k > 6.0 || lx > SPANW) return 1e3;
        float c = lx - SPANW * 0.5;
        return CROWN - ARAD + sqrt(max(0.0, ARAD * ARAD - c * c));
      }
      // Does the reflected ray clear the river wall at bank x = bx?
      float overBank(vec3 P, vec3 R, float bx) {
        float t = (bx - P.x) / R.x;
        return step(0.0, P.y + R.y * t);
      }
      // Mirror images of the bridge face, the Eye's rim, County Hall and
      // Parliament's river front, cast analytically along the rippled ray.
      // rgb = colour, a = coverage; emissive parts go to glowOut.
      vec4 mirror(vec3 P, vec3 R, out vec3 glowOut) {
        glowOut = vec3(0.0);
        vec4 o = vec4(0.0);
        // bridge face toward the viewer
        float zf = cameraPosition.z < BZ ? BNORTH : BSOUTH;
        float sgn = cameraPosition.z < BZ ? 1.0 : -1.0;
        if ((zf - P.z) * sgn > 0.0 && R.z * sgn > 0.0) {
          float t = (zf - P.z) / R.z;
          vec3 h = P + R * t;
          if (t < 160.0 && h.x > WEST && h.x < EAST && h.y < 1.3) {
            float ay = archY(h.x);
            if (h.y > ay) {
              // iron face, green glow along the arch rib, tracery above deck
              float rib = smoothstep(0.9, 0.0, h.y - ay);
              vec3 face = h.y > 0.1 ? vec3(0.012, 0.03, 0.02) : vec3(0.018, 0.045, 0.03);
              o = vec4(face, h.y > 0.3 ? 0.55 : 1.0);
              // R26: a dim sage reflection of the rib light, broken along
              // its length, not a hard neon line
              glowOut += vec3(0.025, 0.075, 0.05) * rib * rib * (0.4 + 0.6 * vnoise(vec2(h.x * 0.6, uTime * 0.4)));
              if (ay > 100.0) o.rgb = vec3(0.045, 0.045, 0.042); // granite pier
            } else {
              // through the arch: dark, softly lit soffit
              o = vec4(vec3(0.006, 0.012, 0.01), 0.9);
              glowOut += vec3(0.01, 0.04, 0.025) * smoothstep(-1.0, 0.0, h.y - ay);
            }
          }
        }
        // the Eye: rim and LEDs in the plane x = EX, beyond the east bank
        if (o.a < 0.5 && R.x > 0.0 && P.x < EX) {
          float t = (EX - P.x) / R.x;
          vec3 h = P + R * t;
          float d = length(h.yz - uEye.xy);
          // DC34 EYE: the pink-lit truss as a broad magenta band (the rim
          // with its LED nodes), the hub and spindle as a pink glow.
          float ring = exp(-pow((d - ER) / 2.2, 2.0)); // R26: wider, so ripples smear it, not crack it
          float nodes = 0.6 + 0.4 * step(0.5, fract(atan(h.y - uEye.x, h.z - uEye.y) * 10.19));
          // R26: steep rays reach the wheel only through ripple extremes,
          // which drew pink cracks from the high camera: fade those out
          float bank = overBank(P, R, EAST) * uEye.z * smoothstep(0.82, 0.5, R.y);
          glowOut += bank * (vec3(1.1, 0.09, 0.46) * ring * nodes + vec3(0.42, 0.08, 0.24) * exp(-pow((d - ER + 2.0) / 0.9, 2.0)));
          glowOut += bank * vec3(0.9, 0.18, 0.5) * exp(-d * d * 0.08);
        }
        // County Hall river front (x = 177, z -84..28, ~20 m high)
        if (o.a < 0.5 && R.x > 0.0 && P.x < 177.0) {
          float t = (177.0 - P.x) / R.x;
          vec3 h = P + R * t;
          if (h.z > -84.0 && h.z < 28.0 && h.y > 0.0 && h.y < uCounty.x && overBank(P, R, EAST) > 0.5) {
            vec2 c = vec2(h.z / 3.2, h.y / 3.6);
            vec2 f = abs(fract(c) - 0.5);
            float win = smoothstep(0.26, 0.14, f.x) * smoothstep(0.3, 0.16, f.y) * (0.35 + 0.65 * step(0.45, hash2(floor(c)))) * step(3.0, h.y) * step(h.y, 18.0);
            vec3 stone = h.y > 19.0 ? vec3(0.04, 0.014, 0.012) : vec3(0.13, 0.115, 0.095);
            o = vec4(stone, 0.6);
            glowOut += win * uCounty.y * vec3(0.8, 0.56, 0.28);
          }
        }
        // Parliament's river front (x = 54, z 69..218), floodlit stone
        if (o.a < 0.5 && R.x < 0.0 && P.x > 54.0) {
          float t = (54.0 - P.x) / R.x;
          vec3 h = P + R * t;
          if (h.z > 69.0 && h.z < 218.0 && h.y > 0.0 && h.y < 24.0 && overBank(P, R, WEST) > 0.5) {
            float bay = smoothstep(0.0, 0.12, abs(fract(h.z / 1.8) - 0.5));
            o = vec4(vec3(0.15, 0.105, 0.05) * (0.6 + 0.4 * bay), 0.6);
            vec2 f = abs(fract(vec2(h.z / 1.8, h.y / 4.0)) - 0.5);
            // R26: softer window edges and less gold, so the lit front
            // breaks into warm streaks rather than a mosaic of flecks
            float win = smoothstep(0.34, 0.06, f.x) * smoothstep(0.36, 0.1, f.y) * step(0.5, hash2(floor(vec2(h.z / 1.8, h.y / 4.0))));
            glowOut += win * vec3(0.36, 0.24, 0.1) * smoothstep(0.82, 0.5, R.y);
          }
        }
        return o;
      }

      void main() {
        vec2 p = vW.xz;
        float dist = length(cameraPosition - vW);
        // fade fine detail with distance to avoid shimmer
        float fine = clamp(1.0 - dist / 160.0, 0.15, 1.0);
        // ebb current runs north (-z); small wind chop across it
        vec2 flow = vec2(0.0, uTime * 0.35);
        // R26 wind patches: calm slicks and rough cat's-paws, drawn out
        // along the reach so the sky comes back in long broken bands.
        vec2 mp = vec2(p.x * 0.045, p.y * 0.014 + uTime * 0.012);
        float macro = 0.65 * vnoise(mp) + 0.35 * vnoise(mp * 3.1 + vec2(4.7, uTime * 0.03));
        float rough = smoothstep(0.3, 0.72, macro);
        float amp = mix(0.4, 1.3, rough);
        // long tidal swell and the main wind waves (kept at every distance)
        vec2 gBig = wave(p, normalize(vec2(0.08, -1.0)), 0.21, 0.09, 0.8);
        gBig += wave(p, normalize(vec2(0.25, -1.0)), 0.55, 0.05, 1.3) * mix(0.7, 1.15, rough);
        gBig += wave(p, normalize(vec2(-0.6, -0.8)), 0.9, 0.035, 1.7) * amp;
        vec2 g = gBig;
        float fa = fine * amp;
        g += wave(p, normalize(vec2(0.9, -0.3)), 1.45, 0.022, 2.3) * fa;
        #if OCT > 2
        g += wave(p, normalize(vec2(-0.2, 1.0)), 2.3, 0.012, 3.1) * fa;
        g += wave(p, normalize(vec2(0.7, 0.7)), 3.4, 0.008, 3.9) * fa;
        #endif
        // rain-roughened noise chop drifting with the current
        vec2 q = p * 0.9 + flow;
        float e = 0.15;
        float n0 = vnoise(q), nx = vnoise(q + vec2(e, 0.0)), nz = vnoise(q + vec2(0.0, e));
        g += vec2(nx - n0, nz - n0) / e * 0.05 * fa;
        #if OCT > 2
        vec2 q2 = p * 3.1 + flow * 1.7;
        float m0 = vnoise(q2), mx = vnoise(q2 + vec2(e, 0.0)), mz = vnoise(q2 + vec2(0.0, e));
        g += vec2(mx - m0, mz - m0) / e * 0.022 * fa;
        #endif

        // ripples from swimming, wading and splashes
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
        // the swimming dinosaur: bow foam and a Kelvin wake behind it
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
        // foam where water laps the river stairs and round the bridge piers
        float shore = min(vW.x - (WEST + WATERLINE), (EAST - WATERLINE) - vW.x);
        float lap = 0.5 + 0.5 * sin(uTime * 1.3 + p.y * 0.35);
        foam += smoothstep(0.7, 0.0, shore + lap * 0.25) * (0.35 + 0.45 * vnoise(p * 2.2 + flow * 1.5));
        // R26 WATER: backwash off the quay walls. Waves that hit a wall come
        // back as a standing pattern running along it, strongest within a
        // few metres, and a broken line of drifting scum marks the eddy
        // where the current slackens beside the wall.
        float wallK = (1.0 - smoothstep(0.5, 7.5, shore)) * fine;
        float wallS = vW.x - WEST < EAST - vW.x ? 1.0 : -1.0;
        g.x += wallS * cos(shore * 2.1 - 0.4) * sin(uTime * 1.9 + p.y * 0.12) * 0.07 * wallK;
        g.y += sin(p.y * 0.9 - uTime * 2.4 + shore * 1.3) * 0.03 * wallK;
        float eddyAt = 2.6 + 1.2 * vnoise(vec2(p.y * 0.04, 3.0 + wallS));
        float eddy = exp(-pow((shore - eddyAt) / 0.45, 2.0)) * fine;
        foam += eddy * smoothstep(0.5, 0.85, vnoise(vec2(shore * 1.6, p.y * 0.3 + uTime * 0.16))) * 0.4;
        for (int i = 0; i < NP; i++) {
          vec2 l = p - uPier[i];
          float sd = sdBox(l, vec2(1.1, BHALF + 2.4)) - 0.6;
          foam += smoothstep(0.9, 0.0, sd) * (0.4 + 0.5 * vnoise(p * 2.7 + flow * 2.0));
          // trailing streak downstream (north)
          float tail = smoothstep(0.8, 0.0, abs(l.x) - 0.3) * smoothstep(-BHALF - 18.0, -BHALF - 2.0, l.y) * step(l.y, -BHALF - 2.0);
          foam += tail * 0.2 * vnoise(vec2(p.x * 3.0, p.y * 0.6 + uTime * 0.9));
        }
        foam = clamp(foam, 0.0, 1.0);

        vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 V = normalize(cameraPosition - vW);
        float cosv = max(dot(N, V), 0.0);
        // R26: a stronger Fresnel curve than Schlick's fifth power, so the
        // grazing water turns to sky sooner from the chase camera.
        float fres = 0.02 + 0.98 * pow(1.0 - cosv, 4.0);
        vec3 R = reflect(-V, N);
        // overcast sky with soft cloud banks, projected so its reflection
        // stretches toward the viewer and breaks up on the waves
        vec2 cp = R.xz / max(R.y, 0.06);
        float cloud = vnoise(cp * 0.9 + vec2(uTime * 0.015, 0.0)) * 0.7 + vnoise(cp * 2.3) * 0.3;
        vec3 sky = mix(uSkyLo * 1.12, uSkyHi, smoothstep(0.0, 0.5, R.y)) * (0.78 + 0.44 * cloud);
        // under the bridge the sky is hidden by the deck
        float under = 1.0 - smoothstep(BHALF - 1.0, BHALF + 2.0, abs(vW.z - BZ));
        sky *= 1.0 - 0.75 * under;
        // body colour: deep cool water mid-channel, olive silt over the
        // shallow stairs and along the walls, lit by the dusk sky, never black
        float bankD = min(vW.x - WEST, EAST - vW.x);
        float silt = vnoise(vec2(p.x * 0.09, p.y * 0.018 + uTime * 0.02));
        float shallow = 1.0 - smoothstep(3.0, 18.0, bankD + (silt - 0.5) * 7.0);
        vec3 deepC = vec3(0.02, 0.05, 0.046);
        vec3 body = mix(deepC, uDeep * 1.3, shallow) * (0.86 + 0.28 * silt);
        body *= 0.8 + 0.6 * clamp(uSkyLo / max(0.001, uSkyLo.g + 0.15), 0.0, 1.5);
        // rough patches scatter more of the grey sky than the glassy slicks
        body = mix(body, uSkyLo, 0.02 + 0.05 * rough * (1.0 - under));
        // turbid shallows show more of their own colour than the deep channel
        vec3 col = mix(body, sky, fres * (1.0 - 0.35 * shallow));
        vec3 glowR;
        // softer stretching: tilts along the view smear reflections into
        // long streaks, so damp them more than tilts across it
        vec2 vh = normalize(V.xz + vec2(1e-4));
        float gAl = dot(g, vh);
        vec2 gm = (g - vh * gAl) * 0.6 + vh * gAl * 0.32;
        vec3 Rm = reflect(-V, normalize(vec3(-gm.x, 1.0, -gm.y)));
        vec4 mir = mirror(vW, Rm, glowR);
        float mk = (0.3 + 0.6 * fres) * (1.12 - 0.3 * rough);
        col = mix(col, mir.rgb, clamp(mir.a * mk, 0.0, 1.0));
        col += glowR * (0.45 + 0.55 * fres);
        // silver grazing sheen on the calm slicks, broken by the cloud banks
        float graze = pow(1.0 - cosv, 6.0) * (1.0 - 0.6 * rough) * (1.0 - under);
        col += uSkyLo * vec3(0.92, 0.97, 1.06) * graze * (0.45 + 0.75 * cloud) * (1.0 - mir.a * 0.6);
        // point-light glints: lit by the long waves (most of the fine chop
        // left out) and with a capped exponent, so lamps lay soft broken
        // columns instead of dotted flecks
        vec2 gg = gBig + (g - gBig) * 0.3;
        vec3 Rg = reflect(-V, normalize(vec3(-gg.x, 1.0, -gg.y)));
        vec3 spec = vec3(0.0);
        for (int i = 0; i < NL; i++) {
          vec4 L = uL[i];
          vec3 toL = L.xyz - vW;
          float dl = length(toL);
          vec3 ld = toL / dl;
          float s = pow(max(dot(Rg, ld), 1e-4), clamp(L.w, 1.0, 520.0));
          spec += uLC[i] * s * (1.0 / (1.0 + dl * dl * 0.0012));
        }
        // compress so lamp glints stay glints, not a gold sheet
        spec = spec / (1.0 + spec) * (0.75 + 0.35 * rough);
        col += spec * (1.0 - under * 0.5);
        col = mix(col, uFoamCol * (0.35 + 0.65 * uSkyLo / max(0.001, uSkyLo.g + 0.1)), foam * 0.85);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

function waterGeometry() {
  // Strips across the river, clipped to the play circle.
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

// ---- splashes: one Points draw call, pooled droplets ----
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
  pts.name = "river-splash";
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

// DC34 EYE: hot orange-white sparks for the runaway (one additive points
// draw, hidden when none are alive). floor: 0 for free fall into the river
// or walk, 1 to skid along the ground behind the rolling wheel.
function sparks(mobile) {
  const N = mobile ? 160 : 420;
  const pos = new Float32Array(N * 3).fill(-999);
  const vel = new Float32Array(N * 3);
  const life = new Float32Array(N);
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(pos, 3));
  const dot = document.createElement("canvas");
  dot.width = dot.height = 32;
  const c = dot.getContext("2d"), gr = c.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, "rgba(255,255,240,1)");
  gr.addColorStop(0.35, "rgba(255,190,90,0.8)");
  gr.addColorStop(1, "rgba(255,90,20,0)");
  c.fillStyle = gr;
  c.fillRect(0, 0, 32, 32);
  const mat = new T.PointsMaterial({
    size: mobile ? 0.55 : 0.4, map: new T.CanvasTexture(dot), transparent: true, depthWrite: false,
    blending: T.AdditiveBlending, color: 0xffc070, sizeAttenuation: true, fog: false,
  });
  const pts = new T.Points(g, mat);
  pts.frustumCulled = false;
  pts.visible = false;
  pts.name = "river-eye-sparks";
  let next = 0;
  const emit = (x, y, z, count, power, skid) => {
    for (let k = 0; k < count; k++) {
      const i = next;
      next = (next + 1) % N;
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
      const a = Math.random() * Math.PI * 2, e = Math.random() * power;
      vel[i * 3] = Math.cos(a) * e;
      vel[i * 3 + 1] = skid ? Math.random() * power * 0.8 : (Math.random() - 0.3) * power;
      vel[i * 3 + 2] = skid ? power * (1.5 + Math.random() * 2) : Math.sin(a) * e;
      life[i] = 0.35 + Math.random() * 0.7;
    }
    pts.visible = true;
  };
  const step = (dt) => {
    if (!pts.visible) return;
    let any = false;
    for (let i = 0; i < N; i++) {
      if (life[i] <= 0) continue;
      any = true;
      life[i] -= dt;
      vel[i * 3 + 1] -= 9.8 * dt;
      pos[i * 3] += vel[i * 3] * dt;
      pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      if (pos[i * 3 + 1] < 0.02) {
        pos[i * 3 + 1] = 0.02;
        vel[i * 3 + 1] *= -0.3;
        vel[i * 3] *= 0.6;
        vel[i * 3 + 2] *= 0.6;
      }
      if (life[i] <= 0) pos[i * 3 + 1] = -999;
    }
    g.attributes.position.needsUpdate = true;
    pts.visible = any;
  };
  const clear = () => {
    life.fill(0);
    pos.fill(-999);
    g.attributes.position.needsUpdate = true;
    pts.visible = false;
  };
  return { pts, emit, step, clear };
}

// ---------------------------------------------------------------------------
// buildRiver
// ---------------------------------------------------------------------------

export function buildRiver(scene, mobile = false) {
  const group = new T.Group();
  group.name = "london-river";
  const glow = { value: 1 };
  const mat = vertexMaterial(glow);

  // static: bridge, stairs, embankment lamps, Eye supports
  const m = new Mesher();
  const cut = new CutMesher();
  const fine = new Mesher();
  bridge(m, cut, mobile, fine);
  const zW = riverZ(RIVER.west), zE = riverZ(RIVER.east);
  riverStairs(m, -1, -zW, BR.north - 2.0, mobile);
  riverStairs(m, -1, BR.south + 2.0, zW, mobile);
  riverStairs(m, 1, -zE, BR.north - 2.0, mobile);
  riverStairs(m, 1, BR.south + 2.0, zE, mobile);
  // Dolphin lamps: Victoria Embankment (west bank, downstream of the bridge)
  // and Albert Embankment (east bank, upstream). Queen's Walk and the
  // Parliament river front belong to other lanes.
  const glints = bridgeLampSpots().map((p) => ({ p, c: [1.1, 0.74, 0.36], w: 1400 }));
  const reach = mobile ? 110 : 220;
  for (let z = BR.north - 9; z > -reach; z -= 17) {
    dolphinLamp(m, RIVER.west - 1.3, z, 1, !mobile);
    glints.push({ p: [RIVER.west - 1.3, 4.6, z], c: [0.9, 0.75, 0.5], w: 1200 });
  }
  for (let z = BR.south + 9; z < reach; z += 17) {
    dolphinLamp(m, RIVER.east + 1.3, z, -1, !mobile);
    glints.push({ p: [RIVER.east + 1.3, 4.6, z], c: [0.9, 0.75, 0.5], w: 1200 });
  }
  const eyeGlassStatic = new Mesher();
  eyeStatic(m, mobile, eyeGlassStatic);
  const coarseCount = m.i.length;
  m.append(fine);
  const staticMesh = new T.Mesh(m.geometry(), mat);
  // Near detail (slabs, inner ribs, shields, scrolls) is drawn only when
  // the camera is within reach of the bridge: same draw call, fewer indices.
  const fullCount = m.i.length, bridgeMid = new T.Vector3(105, 0, BR.z);
  const nearSq = (mobile ? 70 : 120) ** 2;
  staticMesh.onBeforeRender = (r, s, cam, geo) => {
    geo.setDrawRange(0, cam.position.distanceToSquared(bridgeMid) < nearSq ? fullCount : coarseCount);
  };
  staticMesh.name = "river-static";
  staticMesh.receiveShadow = true;
  staticMesh.matrixAutoUpdate = false;
  group.add(staticMesh);

  // pierced ironwork (balustrade and spandrels): one alpha-tested draw
  const ironMat = new T.MeshStandardMaterial({
    color: 0x3a8060, map: tracery(mobile), alphaTest: 0.5, side: T.DoubleSide,
    roughness: 0.42, metalness: 0.35,
  });
  // the spandrel lattice (lower half of the atlas) is lit green from below
  ironMat.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = glow;
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uGlow;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.02, 0.38, 0.16) * uGlow * step(vMapUv.y, 0.5);");
  };
  ironMat.customProgramCacheKey = () => "london-river-iron";
  const iron = new T.Mesh(cut.geometry(), ironMat);
  iron.name = "river-ironwork";
  iron.matrixAutoUpdate = false;
  group.add(iron);

  // water
  const NL = mobile ? 10 : 24, NR = mobile ? 8 : 16;
  const wmat = waterMaterial(mobile, NL, NR);
  const water = new T.Mesh(waterGeometry(), wmat);
  water.name = "river-water";
  water.matrixAutoUpdate = false;
  group.add(water);

  // DC34 EYE: the pink rim and hub always own a few of the water's light
  // slots (not only when the dinosaur is near), so the wheel lays a magenta
  // column on the river like the night photo. Offsets from the wheel centre;
  // they travel with the runaway wheel.
  const EYE_SLOTS = mobile ? 3 : 7;
  const eyeGlints = [];
  for (let k = 0; k < EYE_SLOTS - 1; k++) {
    const a = (k / (EYE_SLOTS - 1)) * Math.PI * 2;
    eyeGlints.push({ o: [-1.5, -Math.cos(a) * EYE.radius, -Math.sin(a) * EYE.radius], c: [1.25, 0.1, 0.55], w: 140 });
  }
  eyeGlints.push({ o: [-4, 0, 0], c: [0.8, 0.12, 0.45], w: 90 });

  // London Eye: rotating wheel and 32 level capsules
  const wheel = new T.Mesh(eyeWheel(mobile), mat);
  wheel.name = "river-eye-wheel";
  wheel.position.set(EYE.x, EYE.y, EYE.z);
  // spin about x first, then the runaway's lean about z
  wheel.rotation.order = "ZYX";
  group.add(wheel);
  // Pods: full detail (interior, bars, see-through glass) only for those
  // near the camera; the rest drawn as cheap far pods. All three meshes are
  // culled with one fixed sphere round the wheel, so facing away costs none.
  const pod = podGeometry(mobile);
  const podSphere = new T.Sphere(new T.Vector3(EYE.x, EYE.y, EYE.z), CAP_R + POD.L + 1.5);
  const capsules = new T.InstancedMesh(pod.solid, mat, CAPSULES);
  capsules.name = "river-eye-capsules";
  capsules.instanceMatrix.setUsage(T.DynamicDrawUsage);
  group.add(capsules);
  const podGlass = new T.InstancedMesh(pod.glass, podGlassMaterial(glow), CAPSULES);
  podGlass.name = "river-eye-pod-glass";
  podGlass.renderOrder = 2;
  podGlass.instanceMatrix = capsules.instanceMatrix; // same placements
  group.add(podGlass);
  const podFar = new T.InstancedMesh(podFarGeometry(mobile), mat, CAPSULES);
  podFar.name = "river-eye-pods-far";
  podFar.instanceMatrix.setUsage(T.DynamicDrawUsage);
  group.add(podFar);
  for (const im of [capsules, podGlass, podFar]) {
    im.boundingSphere = podSphere;
    im.frustumCulled = true;
  }
  // Within this distance of the camera a pod is drawn in full.
  const NEAR_SQ = (mobile ? 22 : 30) ** 2;
  // queue-rail glass beside the boarding strip (one small transparent draw)
  if (eyeGlassStatic.i.length) {
    const railGlass = new T.Mesh(eyeGlassStatic.geometry(), podGlass.material);
    railGlass.name = "river-eye-rail-glass";
    railGlass.renderOrder = 2;
    railGlass.matrixAutoUpdate = false;
    group.add(railGlass);
  }

  const splash = splashes(mobile);
  group.add(splash.pts);
  // DC34 EYE runaway: sparks and falling debris, drawn only while it runs.
  const spark = sparks(mobile);
  group.add(spark.pts);
  const DEBRIS = mobile ? 10 : 22;
  const chunkM = new Mesher();
  chunkM.use(M.eyeWhite);
  chunkM.boxC(0, 0, 0, 1, 1, 1);
  chunkM.use(M.eyeGrey);
  chunkM.boxC(0.25, 0.3, 0, 0.6, 0.5, 1.15);
  const debris = new T.InstancedMesh(chunkM.geometry(), mat, DEBRIS);
  debris.name = "river-eye-debris";
  debris.instanceMatrix.setUsage(T.DynamicDrawUsage);
  debris.frustumCulled = false;
  debris.visible = false;
  group.add(debris);
  const chunks = Array.from({ length: DEBRIS }, (_, k) => ({
    p: new T.Vector3(), v: new T.Vector3(), r: new T.Euler(), w: new T.Vector3(),
    s: 0.35 + ((k * 7919) % 13) / 13 * 0.9,
  }));

  if (!mobile) {
    wheel.castShadow = true;
  }
  scene.add(group);

  // ---- per-frame state ----
  const u = wmat.uniforms;
  let time = 0, ripNext = 0, ripClock = 0;
  let lastX = null, lastZ = null, lastDepth = 0, speed = 0;
  const dir = new T.Vector2(0, -1);
  const mtx = new T.Matrix4(), q = new T.Quaternion(), sc = new T.Vector3(1, 1, 1), v = new T.Vector3();
  const qFlip = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI);
  const fogCol = new T.Color();
  const order = glints.map((_, i) => i);
  let sortClock = 1;

  const addRipple = (x, z, amp) => {
    u.uRip.value[ripNext].set(x, z, time, amp);
    ripNext = (ripNext + 1) % NR;
  };

  const podMtx = Array.from({ length: CAPSULES }, () => new T.Matrix4()), podPos = [];
  for (let c = 0; c < CAPSULES; c++) podPos.push(new T.Vector3());
  let podDirty = true;
  // centre and lean of the wheel (the runaway moves both), and how far
  // the pods swing on their bearings.
  const wheelC = new T.Vector3(EYE.x, EYE.y, EYE.z);
  let lean = 0, swing = 0.006;
  function placeCapsules(angle) {
    const cl = Math.cos(lean), sl = Math.sin(lean);
    for (let c = 0; c < CAPSULES; c++) {
      const a = angle + (c / CAPSULES) * Math.PI * 2;
      const sway = Math.sin(time * (swing > 0.01 ? 2.3 : 0.7) + c) * swing;
      // level always; every other pod faces the other way, so the doors and
      // the people inside differ from pod to pod
      q.setFromAxisAngle(v.set(1, 0, 0), sway);
      if (c % 2) q.multiply(qFlip);
      const ly = -Math.cos(a) * CAP_R, lz = -Math.sin(a) * CAP_R;
      podPos[c].set(wheelC.x - ly * sl, wheelC.y + ly * cl, wheelC.z + lz);
      podMtx[c].compose(podPos[c], q, sc);
    }
    podSphere.center.copy(wheelC);
    podDirty = true;
  }
  // Split the pods into near and far for the camera about to draw (the
  // wheel draws first in the frame when the Eye is in view at all).
  const lastCam = new T.Vector3(1e9, 0, 0);
  function splitPods(cam) {
    if (!cam?.isPerspectiveCamera) return;
    if (!podDirty && cam.position.distanceToSquared(lastCam) < 0.25) return;
    lastCam.copy(cam.position);
    podDirty = false;
    let n = 0, f = 0;
    for (let c = 0; c < CAPSULES; c++) {
      if (podPos[c].distanceToSquared(cam.position) < NEAR_SQ) capsules.setMatrixAt(n++, podMtx[c]);
      else podFar.setMatrixAt(f++, podMtx[c]);
    }
    capsules.count = podGlass.count = n;
    podFar.count = f;
    capsules.visible = podGlass.visible = n > 0;
    capsules.instanceMatrix.needsUpdate = true;
    podFar.instanceMatrix.needsUpdate = true;
  }
  wheel.onBeforeRender = (r, sc2, cam) => splitPods(cam);
  placeCapsules(0);

  // ---- DC34 EYE runaway ----
  // eyeElapsed: null in normal play, else seconds since the stomp freed the
  // wheel. Pure function of that time (plus the angle it had when it went),
  // so a guest joining late sees the same place. The wheel shudders on its
  // spindle, snaps free with sparks and debris, then rolls on its lowest
  // pods along the Queen's Walk toward -z, accelerating, the rim turning
  // with the ground speed (angle falls by distance / rolling radius), the
  // pods swinging in their bearings. The A-frame and spindle stay anchored.
  // Fast: about 44 m gone by 3 s, while the arena camera still watches.
  const RUN = { shudder: 0.45, accel: 14, vmax: 30, fade: 300, gone: 380 };
  const ROLL_R = CAP_R + POD.R * POD.SY + 0.1;
  let runFrom = null, runLast = -1, snapped = false;
  const runDist = (t) => {
    const tr = t - RUN.shudder;
    if (tr <= 0) return 0;
    const tv = RUN.vmax / RUN.accel;
    return tr < tv ? 0.5 * RUN.accel * tr * tr : 0.5 * RUN.accel * tv * tv + RUN.vmax * (tr - tv);
  };
  function snapFree() {
    // debris from the hub and bearing housings, sparks off the spindle
    for (let k = 0; k < DEBRIS; k++) {
      const ch = chunks[k], side = k % 2 ? 1 : -1;
      ch.p.set(EYE.x + side * (4.6 + Math.random()), EYE.y + (Math.random() - 0.5) * 3, EYE.z + (Math.random() - 0.5) * 3);
      ch.v.set(side * (2 + Math.random() * 5), 2 + Math.random() * 6, (Math.random() - 0.7) * 9);
      ch.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      ch.w.set(Math.random() * 8 - 4, Math.random() * 8 - 4, Math.random() * 8 - 4);
    }
    debris.visible = true;
    for (const fx of [-5.2, 5.2]) spark.emit(EYE.x + fx, EYE.y, EYE.z, mobile ? 60 : 140, 9, 0);
  }
  function runaway(t, dt, baseAngle) {
    if (runFrom === null) {
      runFrom = baseAngle;
      snapped = false;
    }
    // a guest that joins after the snap skips the debris burst
    if (!snapped && t >= RUN.shudder) {
      snapped = true;
      if (t - RUN.shudder < 1) snapFree();
    }
    const d = runDist(t), speedNow = runDist(t + 0.05) - d;
    const shake = t < RUN.shudder ? Math.min(1, t / RUN.shudder) : Math.max(0, 1 - (t - RUN.shudder) * 1.5);
    const jx = (Math.sin(t * 61) + Math.sin(t * 37.3)) * 0.12 * shake;
    const jy = Math.sin(t * 53.1) * 0.18 * shake;
    // a heavy bump each half turn of the pods, a slow lean as it rolls
    const bump = d > 0 ? Math.abs(Math.sin((d / ROLL_R) * CAPSULES * 0.5)) * 0.22 : 0;
    wheelC.set(EYE.x + jx, EYE.y + jy + bump, EYE.z - d);
    lean = 0.035 * Math.sin(d * 0.045) * Math.min(1, d / 20) + jx * 0.02;
    swing = 0.006 + Math.min(0.32, speedNow * 0.4 + shake * 0.12);
    const angle = runFrom + (t < RUN.shudder ? Math.sin(t * 29) * 0.004 * shake : 0) - d / ROLL_R;
    wheel.position.copy(wheelC);
    wheel.rotation.set(angle, 0, lean);
    const gone = d > RUN.gone;
    wheel.visible = !gone;
    podSphere.radius = gone ? 0 : CAP_R + POD.L + 1.5;
    u.uEye.value.set(wheelC.y, wheelC.z, gone ? 0 : 1 - Math.max(0, Math.min(1, (d - RUN.fade) / (RUN.gone - RUN.fade))));
    placeCapsules(angle);
    // near pods are switched by splitPods while the wheel draws
    podFar.visible = !gone;
    if (gone) capsules.visible = podGlass.visible = false;
    // shudder: sparks spit from the bearings; rolling: from the pod under it
    if (dt > 0 && !gone) {
      if (t < RUN.shudder && Math.random() < dt * 14 * shake)
        spark.emit(EYE.x + (Math.random() < 0.5 ? -5 : 5), EYE.y, EYE.z, 6, 4, 0);
      if (d > 0 && Math.random() < dt * Math.min(30, 4 + speedNow * 60))
        spark.emit(wheelC.x + (Math.random() - 0.5) * 3, 0.3, wheelC.z, mobile ? 5 : 10, 5, 1);
    }
    // debris falls and tumbles to the walk
    if (debris.visible && dt > 0) {
      let live = false;
      for (let k = 0; k < DEBRIS; k++) {
        const ch = chunks[k];
        if (ch.p.y > 0.3 * ch.s) {
          ch.v.y -= 9.8 * dt;
          ch.p.addScaledVector(ch.v, dt);
          ch.r.x += ch.w.x * dt;
          ch.r.y += ch.w.y * dt;
          ch.r.z += ch.w.z * dt;
          live = true;
          if (ch.p.y < 0.3 * ch.s) ch.p.y = 0.3 * ch.s;
        }
        q.setFromEuler(ch.r);
        v.set(ch.s, ch.s * 0.6, ch.s * 1.4);
        mtx.compose(ch.p, q, v);
        debris.setMatrixAt(k, mtx);
      }
      debris.instanceMatrix.needsUpdate = true;
      // the pieces lie on the walk until the wheel is gone
      if (!live && gone) debris.visible = false;
    }
    runLast = t;
  }
  function settle() {
    if (runFrom === null) return;
    runFrom = null;
    runLast = -1;
    snapped = false;
    wheelC.set(EYE.x, EYE.y, EYE.z);
    lean = 0;
    swing = 0.006;
    wheel.position.copy(wheelC);
    wheel.rotation.set(0, 0, 0);
    wheel.visible = true;
    podSphere.radius = CAP_R + POD.L + 1.5;
    u.uEye.value.set(EYE.y, EYE.z, 1);
    debris.visible = false;
    podFar.visible = true;
    spark.clear();
  }

  function update(dt, dino, eyeAngle, eyeElapsed) {
    dt = Math.min(0.1, Math.max(0, dt ?? 0));
    time += dt;
    u.uTime.value = time;

    // sky colours from the scene fog (rainy dusk set by the world lane)
    if (scene.fog) fogCol.copy(scene.fog.color);
    else fogCol.setRGB(0.25, 0.25, 0.3);
    u.uSkyLo.value.copy(fogCol).multiplyScalar(1.15);
    u.uSkyHi.value.copy(fogCol).multiplyScalar(0.45);

    // Eye
    const angle = Number.isFinite(eyeAngle) ? eyeAngle : 0;
    if (Number.isFinite(eyeElapsed) && eyeElapsed >= 0) runaway(eyeElapsed, dt, angle);
    else {
      settle();
      wheel.rotation.x = angle;
      placeCapsules(angle);
    }
    spark.step(dt);
    // the Eye's own light slots follow the wheel every frame
    for (let i = 0; i < EYE_SLOTS && i < NL; i++) {
      const gl = eyeGlints[i], on = u.uEye.value.z;
      u.uL.value[i].set(wheelC.x + gl.o[0], wheelC.y + gl.o[1], wheelC.z + gl.o[2], gl.w);
      u.uLC.value[i].set(gl.c[0] * on, gl.c[1] * on, gl.c[2] * on);
    }

    // dinosaur in the water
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
    // entering or leaving the water, or a sudden dip: a splash and a ring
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

    // nearest glints to the dinosaur (and so the camera) feed the water
    sortClock -= dt;
    if (sortClock <= 0) {
      sortClock = 0.5;
      order.sort((a, b) => {
        const pa = glints[a].p, pb = glints[b].p;
        return (pa[0] - dx) ** 2 + (pa[2] - dz) ** 2 - ((pb[0] - dx) ** 2 + (pb[2] - dz) ** 2);
      });
      for (let i = EYE_SLOTS; i < NL; i++) {
        const gl = glints[order[i - EYE_SLOTS]];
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
  update(0, { x: 10, z: 10, swimDepth: 0 }, 0, null);
  return update;
}
