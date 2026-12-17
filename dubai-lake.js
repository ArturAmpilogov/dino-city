// DUBAI DC43 LAKE: Burj Lake, its choreographed fountain, the Dubai Mall
// lakefront and Souk Al Bahar for ?map=dubai.
//
// Contract (review/CODEX.md, DC43 Downtown Dubai):
//   x east, z south, street y = 0. Lake outline and groundAt() come from
//   dubai-layout.js (WORLD). Mall rectangle x 34..144, z -140..-83 (front on
//   z = -83 faces the lake). Souk rectangle x 100..146, z 29..84 (podium at the
//   y 3 terrace level, stairs down where groundAt() drops). Bridge deck x 110..128
//   z -48..16 belongs to GROUND; this lane draws the water under it.
//
// buildLake(scene, mobile) -> { update(dt, time, camera), group, stats }
//
// Draw calls: water 1, basin+buildings opaque 1, lit 1, jets 1, glow 1,
// spray/arcs 1. Everything is generated in code; no textures.

import * as T from "three";
import { lake as LAKE_RAW, groundAt } from "./dubai-layout.js";

const LAKE_FALLBACK = [-72, -42, 60, -58, 103, -41, 148, -45, 149, 10, 105, 13, 78, 53, 27, 73, -14, 59, -69, 29];
const WATER_Y = -0.7;
const MALL = { x0: 34, x1: 144, z0: -140, z1: -83 };
const SOUK = { x0: 100, x1: 146, z0: 29, z1: 84, fl: 3 };
const BRIDGE = { x0: 110, x1: 128, z0: -48, z1: 16 };
const PI = Math.PI;

const gy = (x, z) => {
  const g = groundAt(x, z);
  return Number.isFinite(g) ? g : 0;
};

// ---------------------------------------------------------------- polygon
function inPoly(x, z, P) {
  let c = false;
  const n = P.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = P[2 * i], zi = P[2 * i + 1], xj = P[2 * j], zj = P[2 * j + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function edgeDist(x, z, P) {
  let d = Infinity;
  const n = P.length / 2;
  for (let i = 0; i < n; i++) {
    const ax = P[2 * i], az = P[2 * i + 1];
    const bx = P[(2 * i + 2) % P.length], bz = P[(2 * i + 3) % P.length];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return d;
}

// ---------------------------------------------------------------- batching
const col = (hex, k = 1) => new T.Color(hex).multiplyScalar(k);
const rgb = (r, g, b) => new T.Color(r, g, b);
function prep(g) {
  const n = g.index ? g.toNonIndexed() : g;
  if (!n.attributes.normal) n.computeVertexNormals();
  n.computeBoundingBox();
  n.userData.lo = n.boundingBox.min.y;
  n.userData.hi = n.boundingBox.max.y;
  return n;
}
function archPath(p, w, h) {
  // pointed (two-centred look) arch outline, base at y 0, springing at 0.6 h
  p.lineTo(-w / 2, h * 0.6);
  p.quadraticCurveTo(-w / 2, h * 0.9, 0, h);
  p.quadraticCurveTo(w / 2, h * 0.9, w / 2, h * 0.6);
  p.lineTo(w / 2, 0);
}
const ARCH_FILL = (() => {
  const s = new T.Shape();
  s.moveTo(-0.5, 0);
  archPath(s, 1, 1);
  s.lineTo(-0.5, 0);
  return prep(new T.ShapeGeometry(s, 5));
})();
const ARCH_FRAME = (() => {
  // portal: outer rectangle 1.3 x 1.15 with the arch cut open at the bottom
  const s = new T.Shape();
  s.moveTo(-0.65, 0);
  s.lineTo(-0.65, 1.15);
  s.lineTo(0.65, 1.15);
  s.lineTo(0.65, 0);
  s.lineTo(0.5, 0);
  s.lineTo(0.5, 0.6);
  s.quadraticCurveTo(0.5, 0.9, 0, 1);
  s.quadraticCurveTo(-0.5, 0.9, -0.5, 0.6);
  s.lineTo(-0.5, 0);
  s.lineTo(-0.65, 0);
  return prep(new T.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: 5 }));
})();
const BOX = prep(new T.BoxGeometry(1, 1, 1));
const CYL = prep(new T.CylinderGeometry(1, 1, 1, 14, 1));
const CONE = prep(new T.ConeGeometry(1, 1, 10, 1));
const DOME = prep(new T.SphereGeometry(1, 16, 7, 0, PI * 2, 0, PI / 2));

const _v = new T.Vector3(), _n = new T.Vector3(), _m = new T.Matrix4(), _nm = new T.Matrix3();
const _q = new T.Quaternion(), _e = new T.Euler(), _s = new T.Vector3(), _o = new T.Vector3();
const batch = () => ({ p: [], n: [], c: [] });

function put(b, geo, x, y, z, sx, sy, sz, ry, c0, c1 = c0, rx = 0) {
  _m.compose(_o.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, 0, "YXZ")), _s.set(sx, sy, sz));
  _nm.getNormalMatrix(_m);
  const P = geo.attributes.position, N = geo.attributes.normal;
  const lo = geo.userData.lo, span = geo.userData.hi - lo || 1;
  for (let i = 0; i < P.count; i++) {
    const t = (P.getY(i) - lo) / span;
    _v.fromBufferAttribute(P, i).applyMatrix4(_m);
    _n.fromBufferAttribute(N, i).applyMatrix3(_nm).normalize();
    b.p.push(_v.x, _v.y, _v.z);
    b.n.push(_n.x, _n.y, _n.z);
    b.c.push(c0.r + (c1.r - c0.r) * t, c0.g + (c1.g - c0.g) * t, c0.b + (c1.b - c0.b) * t);
  }
}
const bx = (b, x0, y0, z0, x1, y1, z1, c0, c1 = c0) =>
  put(b, BOX, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), 0, c0, c1);

/** quad a-b-c-d with explicit normal and per-vertex colours */
function quad(b, a, bb, c, d, n, ca, cb = ca, cc = cb, cd = ca) {
  const V = [a, bb, c, a, c, d], C = [ca, cb, cc, ca, cc, cd];
  for (let i = 0; i < 6; i++) {
    b.p.push(V[i][0], V[i][1], V[i][2]);
    b.n.push(n[0], n[1], n[2]);
    b.c.push(C[i].r, C[i].g, C[i].b);
  }
}
function finish(b, mat) {
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(b.p, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(b.n, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(b.c, 3));
  g.computeBoundingSphere();
  return new T.Mesh(g, mat);
}

/** Facade frame: u along the wall, off outward from the wall plane. */
function side(ox, oz, ux, uz, nx, nz, ry, len) {
  const S = { ox, oz, ux, uz, nx, nz, ry, len };
  S.at = (u, off) => [ox + ux * u + nx * off, oz + uz * u + nz * off];
  S.box = (b, u, off, y0, y1, w, d, c0, c1 = c0) => {
    const [x, z] = S.at(u, off);
    put(b, BOX, x, (y0 + y1) / 2, z, w, y1 - y0, d, ry, c0, c1);
  };
  S.geo = (b, geo, u, off, y, sx, sy, sz, c0, c1 = c0, rx = 0) => {
    const [x, z] = S.at(u, off);
    put(b, geo, x, y, z, sx, sy, sz, ry, c0, c1, rx);
  };
  return S;
}

/** quad whose winding is fixed up so it faces along n (no handedness bookkeeping) */
function aquad(b, a, bb, c, d, n, ca, cb = ca, cc = cb, cd = ca) {
  const ux = bb[0] - a[0], uy = bb[1] - a[1], uz = bb[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const dot = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
  if (dot < 0) quad(b, a, d, c, bb, n, ca, cd, cc, cb);
  else quad(b, a, bb, c, d, n, ca, cb, cc, cd);
}
/** facade-space point (u along the wall, y up, off outward) */
const fp = (S, u, y, off) => { const [x, z] = S.at(u, off); return [x, y, z]; };
/** flat outward-facing panel on facade S: 6 vertices, cheaper than a box */
function fq(b, S, u0, u1, y0, y1, off, c0, c1 = c0) {
  aquad(b, fp(S, u0, y0, off), fp(S, u1, y0, off), fp(S, u1, y1, off), fp(S, u0, y1, off), [S.nx, 0, S.nz], c0, c0, c1, c1);
}
/** checker / tile run of small panels between y0 and y1, `rows` high */
function tiles(b, S, u0, u1, y0, y1, off, step, rows, pal, seed = 0) {
  const n = Math.max(1, Math.round((u1 - u0) / step)), du = (u1 - u0) / n, dy = (y1 - y0) / rows;
  for (let r = 0; r < rows; r++) for (let k = 0; k < n; k++) {
    const c = pal[(k + r * 2 + seed) % pal.length];
    fq(b, S, u0 + k * du + 0.02, u0 + (k + 1) * du - 0.02, y0 + r * dy + 0.02, y0 + (r + 1) * dy - 0.02, off, c);
  }
}

// ---------------------------------------------------------------- signage
// Bilingual lettering baked into the lit batch: the label is rasterised once
// on a canvas (the browser shapes Arabic), then runs of filled pixels merge
// into rectangles that become quads. No texture, no extra draw call.
const FONT = '"Segoe UI", "Geeza Pro", "Noto Sans Arabic", Tahoma, Arial, sans-serif';
const _glyphs = new Map();
function glyphRects(label, px) {
  const key = `${label}|${px}`;
  if (_glyphs.has(key)) return _glyphs.get(key);
  let res = { r: [] };
  const cv = typeof document !== "undefined" ? document.createElement("canvas") : null;
  const cx = cv ? cv.getContext("2d", { willReadFrequently: true }) : null;
  if (cx) {
    const f = `700 ${px}px ${FONT}`;
    cx.font = f;
    const w = Math.ceil(cx.measureText(label).width) + 4, h = Math.ceil(px * 1.6);
    cv.width = w; cv.height = h;
    cx.font = f; cx.textBaseline = "middle"; cx.fillStyle = "#fff";
    cx.fillText(label, 2, h / 2);
    const d = cx.getImageData(0, 0, w, h).data;
    const rects = [];
    let open = new Map(), x0 = w, x1 = 0, y0 = h, y1 = 0;
    for (let y = 0; y < h; y++) {
      const next = new Map();
      for (let x = 0; x < w; ) {
        if (d[(y * w + x) * 4 + 3] < 110) { x++; continue; }
        let e = x;
        while (e < w && d[(y * w + e) * 4 + 3] >= 110) e++;
        const k = x * 8192 + e, o = open.get(k);
        if (o) { o[3] = y + 1; next.set(k, o); } else { const r = [x, e, y, y + 1]; rects.push(r); next.set(k, r); }
        x0 = Math.min(x0, x); x1 = Math.max(x1, e); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
        x = e;
      }
      open = next;
    }
    if (rects.length) res = { r: rects, x0, x1, y0, y1 };
  }
  _glyphs.set(key, res);
  return res;
}
/** Lettering centred at (u, yc) on facade S, `off` out from the wall. Returns its width. */
function letter(b, S, u, off, yc, height, label, c, px, maxW = Infinity) {
  const G = glyphRects(label, px);
  if (!G.r.length) return 0;
  const gw = G.x1 - G.x0, gh = G.y1 - G.y0;
  const k = Math.min(height / gh, maxW / gw);
  const rx = S.nz, rz = -S.nx; // the reader's right when facing the wall
  const [cx, cz] = S.at(u, off);
  const N = [S.nx, 0, S.nz];
  for (const [a0, a1, b0, b1] of G.r) {
    const l = (a0 - G.x0 - gw / 2) * k, r = (a1 - G.x0 - gw / 2) * k;
    const top = yc + (gh / 2 - (b0 - G.y0)) * k, bot = yc + (gh / 2 - (b1 - G.y0)) * k;
    quad(b, [cx + rx * l, bot, cz + rz * l], [cx + rx * r, bot, cz + rz * r], [cx + rx * r, top, cz + rz * r], [cx + rx * l, top, cz + rz * l], N, c);
  }
  return gw * k;
}
const SHOPS = [
  ["PERFUMES", "عطور"], ["GOLD", "ذهب"], ["CAFÉ", "مقهى"], ["FASHION", "أزياء"],
  ["DATES", "تمور"], ["SWEETS", "حلويات"], ["BOOKS", "كتب"], ["JEWELLERY", "مجوهرات"],
  ["SHOES", "أحذية"], ["ELECTRONICS", "إلكترونيات"], ["TOYS", "ألعاب"], ["SPICES", "بهارات"],
];

// ---------------------------------------------------------------- palette
const P = {
  stone: col(0xd8c4a2), stoneT: col(0xe8d8bb), stone2: col(0xcdb48e), stoneD: col(0x8f7a5e),
  granite: col(0x5d5650), graniteT: col(0x8a8279), wet: col(0x2d3634),
  roof1: col(0x8b8e90), roof2: col(0x6e7276), roof3: col(0x5b5f63), metal: col(0x9aa0a6), metalD: col(0x4a4f55),
  mull: col(0x2e3238),
  sand: col(0xd6b085), sandT: col(0xe9cca2), sandD: col(0xb48c62), sand2: col(0xcfa676),
  wood: col(0x80573a), woodD: col(0x4e3220), cream: col(0xf1e6d0), parasol: col(0xe9dcc3),
  bronze: col(0x3a2e26), bronzeL: col(0x6a5240), signBd: col(0x221a16), shelf: col(0x3b3430), shelf2: col(0x5a4636),
  awn: [col(0x3b2c22), col(0x1f4a4f), col(0xe2d4b8), col(0x6b2630), col(0xb88a58)],
  awnD: [col(0x2a1f18), col(0x163538), col(0xbfae8e), col(0x4c1a22), col(0x8e663e)],
  // carbon solar wings, souk zellige, roof terrace
  wing: col(0x34383e), wingT: col(0x8e959c), wingR: col(0xb9bec4),
  tile: [col(0x1f6f8b), col(0xe9dcc3), col(0x2a4f9e), col(0xb5603a), col(0x3f8f6a), col(0xe9dcc3)],
  deck: col(0xb07a52), deck2: col(0x94603e), leaf: col(0x5d8a40), leafD: col(0x2f4f24),
};
const L = {
  shopLo: col(0xffc98a, 1.25), shopHi: col(0xffe2b8, 0.95),
  glassLo: col(0x6d7e8c, 0.55), glassHi: col(0xc58e74, 0.5),
  entLo: col(0xffd9a0, 1.5), entHi: col(0xfff0d8, 1.1),
  sign: col(0xfff4e0, 1.4), gold: col(0xffb25c, 1.2), under: col(0xffe1b0, 1.3),
  // restrained roofline green: a cue at blue hour, not a neon strip
  green: col(0x4fd27a, 0.82), green2: col(0x36a85e, 0.55),
  skyLo: col(0xbfe7ff, 0.65), skyHi: col(0xffd4a8, 0.6),
  lant: col(0xffa54a, 2.0), lantD: col(0xff9a3d, 1.3), win: col(0xffad5c, 1.15), winD: col(0xe08a44, 0.8),
  prom: col(0xffc46a, 2.2), promD: col(0xd8954a, 1.0),
  pool: col(0x7ff4ff, 1.5), bulb: col(0xffd27a, 1.8),
  // dark layered glass: deep teal low, warm sky reflection high
  dgLo: col(0x14222a, 0.9), dgHi: col(0x7a5a52, 0.75), dgMid: col(0x2b3a44, 0.85),
  ceil: col(0xffd8a0, 1.05), letter: col(0xfff1d6, 1.25), letterG: col(0xffc46a, 1.3),
  portLo: col(0xffad5e, 1.15), portHi: col(0xd0702e, 0.85),
  // varied shop interiors (floor tone, ceiling tone)
  int: [
    [col(0xffc27a, 0.95), col(0xffe6c0, 0.75)], [col(0xeeeae2, 0.85), col(0xcfe0f4, 0.7)],
    [col(0xffa884, 0.85), col(0xffd6c0, 0.65)], [col(0xffcf66, 1.0), col(0xfff0c8, 0.75)],
    [col(0xd2e8f6, 0.8), col(0xf6f4ee, 0.7)], [col(0xffb15a, 0.9), col(0xff8a4a, 0.6)],
  ],
};

// ---------------------------------------------------------------- basin
function buildBasin(O, Lt, poly) {
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const ax = poly[2 * i], az = poly[2 * i + 1];
    const bxp = poly[(2 * i + 2) % poly.length], bzp = poly[(2 * i + 3) % poly.length];
    const len = Math.hypot(bxp - ax, bzp - az);
    let nx = -(bzp - az) / len, nz = (bxp - ax) / len; // candidate inward normal
    if (!inPoly((ax + bxp) / 2 + nx, (az + bzp) / 2 + nz, poly)) { nx = -nx; nz = -nz; }
    const seg = Math.max(1, Math.ceil(len / 3));
    for (let k = 0; k < seg; k++) {
      const t0 = k / seg, t1 = (k + 1) / seg;
      const x0 = ax + (bxp - ax) * t0, z0 = az + (bzp - az) * t0;
      const x1 = ax + (bxp - ax) * t1, z1 = az + (bzp - az) * t1;
      const g0 = Math.max(0, gy(x0 - nx * 1.2, z0 - nz * 1.2));
      const g1 = Math.max(0, gy(x1 - nx * 1.2, z1 - nz * 1.2));
      const N = [nx, 0, nz];
      const yb = WATER_Y - 0.6;
      quad(O, [x0, yb, z0], [x1, yb, z1], [x1, g1 - 0.02, z1], [x0, g0 - 0.02, z0], N, P.wet, P.wet, P.granite, P.granite);
      // lit edge line just above the waterline
      const ix = nx * 0.03, iz = nz * 0.03;
      quad(Lt, [x0 + ix, WATER_Y + 0.12, z0 + iz], [x1 + ix, WATER_Y + 0.12, z1 + iz],
        [x1 + ix, WATER_Y + 0.22, z1 + iz], [x0 + ix, WATER_Y + 0.22, z0 + iz], N, L.promD);
    }
    // golden promenade lamps along the rail, clear of the bridge deck
    const nl = Math.max(1, Math.round(len / 9));
    for (let k = 0; k < nl; k++) {
      const t = (k + 0.5) / nl;
      const x = ax + (bxp - ax) * t - nx * 2.0, z = az + (bzp - az) * t - nz * 2.0;
      if (inPoly(x, z, poly)) continue;
      if (x > BRIDGE.x0 - 4 && x < BRIDGE.x1 + 4 && z > BRIDGE.z0 - 4 && z < BRIDGE.z1 + 4) continue;
      const g = Math.max(0, gy(x, z));
      put(O, CYL, x, g + 1.6, z, 0.07, 3.2, 0.07, 0, P.bronze, P.bronzeL);
      put(Lt, DOME, x, g + 3.2, z, 0.32, 0.42, 0.32, 0, L.prom);
      put(Lt, CYL, x, g + 3.15, z, 0.3, 0.12, 0.3, 0, L.prom, L.promD);
      // R26 OBJECTS: finished lamp standards. A chamfered granite plinth,
      // a fluted bronze base and collar, a bronze cap and finial over the
      // lantern, and a warm ring of light at the plinth top.
      put(O, BOX, x, g + 0.25, z, 0.46, 0.5, 0.46, PI / 4, P.granite, P.graniteT);
      put(O, BOX, x, g + 0.53, z, 0.38, 0.06, 0.38, PI / 4, P.graniteT);
      put(O, CYL, x, g + 0.85, z, 0.13, 0.6, 0.13, 0, P.bronze, P.bronzeL);
      put(O, CYL, x, g + 2.55, z, 0.1, 0.08, 0.1, 0, P.bronzeL);
      put(O, CYL, x, g + 3.05, z, 0.34, 0.05, 0.34, 0, P.bronzeL);
      put(O, CONE, x, g + 3.72, z, 0.2, 0.22, 0.2, 0, P.bronze, P.bronzeL);
      put(O, CYL, x, g + 3.92, z, 0.025, 0.2, 0.025, 0, P.bronzeL);
      put(Lt, CYL, x, g + 0.58, z, 0.16, 0.025, 0.16, 0, L.under);
    }
    // R26 OBJECTS: low bronze-capped granite bollards with a lit band,
    // midway between lamps, clear of the bridge
    for (let k = 0; k + 1 < nl; k++) {
      const t = (k + 1) / nl;
      const x = ax + (bxp - ax) * t - nx * 2.0, z = az + (bzp - az) * t - nz * 2.0;
      if (inPoly(x, z, poly)) continue;
      if (x > BRIDGE.x0 - 4 && x < BRIDGE.x1 + 4 && z > BRIDGE.z0 - 4 && z < BRIDGE.z1 + 4) continue;
      const g = Math.max(0, gy(x, z));
      put(O, CYL, x, g + 0.4, z, 0.15, 0.8, 0.15, 0, P.granite, P.graniteT);
      put(Lt, CYL, x, g + 0.68, z, 0.155, 0.05, 0.155, 0, L.prom, L.promD);
      put(O, DOME, x, g + 0.8, z, 0.16, 0.07, 0.16, 0, P.bronzeL);
    }
  }
}

// ---------------------------------------------------------------- Dubai Mall
function mallFacade(O, Lt, S, ents, mobile) {
  const bay = 6, n = Math.floor(S.len / bay), u0 = (S.len - n * bay) / 2;
  const blocked = (uc) => ents.some((e) => Math.abs(e.u - uc) < e.w / 2 + 2.4);
  for (let i = 0; i <= n; i++) {
    const uc = u0 + i * bay + bay / 2;
    const [px, pz] = S.at(u0 + i * bay, 2);
    const gp = gy(px, pz);
    if (!blocked(u0 + i * bay)) S.box(O, u0 + i * bay, 0.35, gp - 0.3, 13.2, 1.1, 0.7, P.stone2, P.stoneT);
    if (i === n || blocked(uc)) continue;
    const [gx, gz] = S.at(uc, 2);
    const g = gy(gx, gz);
    const id = Math.floor(hash(uc * 1.7 + S.ox * 0.31 + S.oz * 0.17) * 997);
    const W = bay - 1.3, IN = L.int[id % L.int.length];
    S.box(O, uc, 0.2, g - 0.3, g + 0.4, bay - 1.1, 0.4, P.granite);
    // recessed shop: lit interior, merchandise silhouettes, dark bronze reveal and frame
    S.box(Lt, uc, 0.03, g + 0.4, g + 3.7, W, 0.06, IN[0], IN[1]);
    S.box(Lt, uc, 0.03, g + 3.7, g + 4.7, W, 0.06, L.dgLo, L.dgHi);
    S.box(O, uc, 0.14, g + 0.4, g + 0.75, W * 0.5, 0.9, P.shelf2);
    const kind = id % 3;
    if (!mobile || id % 2) {
      for (const sg of [-1, 1]) S.box(O, uc + sg * (W / 2 - 0.35), 0.14, g + 0.4, g + 2.6, 0.5, 0.25, P.shelf, P.shelf2);
    }
    if (!mobile) {
      if (kind === 0) for (const q of [-0.8, 0.8]) { S.box(O, uc + q, 0.32, g + 0.75, g + 2.2, 0.32, 0.3, P.shelf); S.box(O, uc + q, 0.32, g + 2.2, g + 2.5, 0.2, 0.2, P.shelf2); }
      else if (kind === 1) for (const hy of [1.25, 1.95]) S.box(O, uc, 0.18, g + hy, g + hy + 0.08, W * 0.5, 0.35, P.shelf);
      else S.box(O, uc, 0.3, g + 0.75, g + 1.15, 1.2, 0.6, P.shelf2, P.cream);
    }
    S.box(O, uc - W / 2 - 0.05, 0.3, g + 0.4, g + 4.95, 0.3, 0.5, P.bronze);
    S.box(O, uc + W / 2 + 0.05, 0.3, g + 0.4, g + 4.95, 0.3, 0.5, P.bronze);
    S.box(O, uc, 0.3, g + 3.62, g + 3.78, W, 0.16, P.bronze);
    for (const q of mobile ? [0] : [-W / 3, 0, W / 3]) S.box(O, uc + q, 0.36, g + 0.4, g + 3.7, 0.09, 0.1, P.bronzeL);
    // fabric awning with a valance
    const ai = id % P.awn.length, ta = 0.36, al = 1.6;
    S.geo(O, BOX, uc, 0.6 + (al / 2) * Math.cos(ta), g + 4.92 - (al / 2) * Math.sin(ta), W - 0.1, 0.06, al, P.awnD[ai], P.awn[ai], ta);
    S.box(O, uc, 0.6 + al * Math.cos(ta), g + 4.92 - al * Math.sin(ta) - 0.28, g + 4.92 - al * Math.sin(ta), W - 0.1, 0.05, P.awn[ai], P.awnD[ai]);
    // sign band: stone, dark board, bilingual lettering
    S.box(O, uc, 0.3, g + 5.0, g + 6.1, bay - 1.1, 0.6, P.stoneD, P.stone2);
    const shop = SHOPS[id % SHOPS.length];
    if (!mobile || i % 3 === 1) {
      S.box(O, uc, 0.62, g + 5.12, g + 5.98, W - 0.4, 0.04, P.signBd);
      const lc = id % 2 ? L.letter : L.letterG, px = mobile ? 14 : 16;
      letter(Lt, S, uc, 0.645, g + 5.75, 0.3, shop[0], lc, px, W - 0.9);
      letter(Lt, S, uc, 0.645, g + 5.38, 0.36, shop[1], lc, px, W - 0.9);
    }
    if (g + 6.8 < 12.2) {
      // upper floor: deep dark glass, a warm ceiling line, spandrel and fins
      const ym = (g + 6.8 + 12.4) / 2;
      S.box(Lt, uc, 0.04, g + 6.8, ym - 0.1, bay - 1.5, 0.08, L.dgLo, L.dgMid);
      S.box(Lt, uc, 0.04, ym + 0.1, 12.4, bay - 1.5, 0.08, L.dgMid, L.dgHi);
      S.box(Lt, uc, 0.07, ym - 0.42, ym - 0.32, bay - 1.6, 0.04, IN[1]);
      S.box(O, uc, 0.12, g + 6.8, 12.4, 0.16, 0.14, P.mull);
      if (!mobile) for (const q of [-(bay - 1.5) / 4, (bay - 1.5) / 4]) S.box(O, uc + q, 0.16, g + 6.8, 12.4, 0.08, 0.24, P.metalD);
      S.box(O, uc, 0.14, ym - 0.12, ym + 0.12, bay - 1.5, 0.2, P.bronze);
    }
  }
  S.box(O, S.len / 2, 0.55, 13.2, 14.4, S.len + (S.ux ? 1.1 : 0), 1.1, P.stoneT, P.stoneT);
  {
    // mid string course, broken at the entrances so the glazing stays clear
    let a = 0;
    for (const e of [...ents].sort((p, q) => p.u - q.u)) {
      const b2 = e.u - e.w / 2 - 1.6;
      if (b2 > a) S.box(O, (a + b2) / 2, 0.3, 6.2, 6.5, b2 - a, 0.6, P.stone2);
      a = e.u + e.w / 2 + 1.6;
    }
    if (S.len > a) S.box(O, (a + S.len) / 2, 0.3, 6.2, 6.5, S.len - a, 0.6, P.stone2);
  }
  for (const e of ents) (e.bow ? mallBow : mallEntrance)(O, Lt, S, e, mobile);
}

// Curved two-level glazed bow between the lake entrances: an open, lit boutique
// level under a shading canopy, dark reflective glass above, mullions on the curve.
function mallBow(O, Lt, S, e, mobile) {
  const { u, w } = e, D = 2.0, seg = mobile ? 8 : 14;
  const [cx, cz] = S.at(u, 2), g = gy(cx, cz);
  const UP = [0, 1, 0], DN = [0, -1, 0];
  const U = [], F = [];
  for (let i = 0; i <= seg; i++) { const t = i / seg; U.push(u - w / 2 + w * t); F.push(0.08 + D * Math.sin(PI * t)); }
  const IN = L.int[3], y1 = g + 6.1, y2 = g + 6.8, yT = 12.4, yc = g + 6.45, cd = 1.7;
  fq(Lt, S, u - w / 2, u + w / 2, g + 0.4, y1, 0.03, IN[0], IN[1]);
  for (let i = 0; i < seg; i++) {
    const a = U[i], b2 = U[i + 1], fa = F[i], fb = F[i + 1];
    // outward normal of this curve segment
    const du = b2 - a, df = fb - fa;
    const tx = S.ux * du + S.nx * df, tz = S.uz * du + S.nz * df, tl = Math.hypot(tx, tz);
    let sn = [tz / tl, 0, -tx / tl];
    if (sn[0] * S.nx + sn[2] * S.nz < 0) sn = [-sn[0], 0, -sn[2]];
    const band = (bb, ya, yb, oa, ob, n, c0, c1 = c0) => aquad(bb, fp(S, a, ya, fa + oa), fp(S, b2, ya, fb + oa), fp(S, b2, yb, fb + ob), fp(S, a, yb, fa + ob), n, c0, c0, c1, c1);
    const flat = (bb, y, o0, o1, n, c0, c1 = c0) => aquad(bb, fp(S, a, y, o0 < 0 ? fa - o0 : o0), fp(S, b2, y, o0 < 0 ? fb - o0 : o0), fp(S, b2, y, fb + o1), fp(S, a, y, fa + o1), n, c0, c0, c1, c1);
    band(O, g - 0.3, g + 0.4, 0.02, 0.02, sn, P.granite, P.graniteT);
    flat(Lt, g + 0.4, 0.04, 0, UP, L.portHi, A.floor);          // polished floor
    flat(Lt, y1, 0.04, 0, DN, A.ceil, A.ceilD);                  // lit ceiling
    band(O, y1, y2, 0.03, 0.03, sn, P.bronze, P.bronzeL);        // slab edge
    band(Lt, y2, yT, 0, 0, sn, L.dgLo, L.dgHi);                  // reflective upper glass
    band(Lt, g + 9.35, g + 9.47, 0.02, 0.02, sn, IN[1]);         // upper ceiling line
    band(O, yT, 13.2, 0, 0, sn, P.stoneT, P.stone);              // fascia
    flat(O, 13.2, 0, 0, UP, P.stone);                            // roof cap
    // shading canopy: metal top, warm soffit, glowing fascia
    flat(O, yc + 0.12, -0.04, cd, UP, P.metal);
    flat(Lt, yc - 0.1, -0.04, cd, DN, A.ceilD, A.ceil);
    aquad(Lt, fp(S, a, yc - 0.1, fa + cd), fp(S, b2, yc - 0.1, fb + cd), fp(S, b2, yc + 0.12, fb + cd), fp(S, a, yc + 0.12, fa + cd), sn, L.sign);
    if (!mobile || i % 2 === 0) {
      // diagonal glints on the open lower glass
      const am = a + du * 0.3, fm = fa + df * 0.3;
      aquad(Lt, fp(S, am, g + 1.4, fm + 0.06), fp(S, am + 0.1, g + 1.4, fm + 0.06), fp(S, am + 0.5, g + 4.6, fm + 0.06 + df * 0.08), fp(S, am + 0.4, g + 4.6, fm + 0.06 + df * 0.08), sn, A.glint);
    }
    if (!mobile) S.box(Lt, (a + b2) / 2, (fa + fb) / 2 + cd * 0.55, yc - 0.16, yc - 0.1, 0.3, 0.3, L.under);
  }
  for (let i = 0; i <= seg; i++) S.box(O, U[i], F[i], g + 0.4, yT, 0.12, 0.14, P.mull);
  // boutique interior: display tables with lit product tops, wall shelving
  for (const k of mobile ? [-0.22, 0.22] : [-0.34, -0.12, 0.12, 0.34]) {
    S.box(O, u + k * w, 0.85, g + 0.4, g + 1.3, 2.2, 0.9, P.shelf2, P.cream);
    S.box(Lt, u + k * w, 0.85, g + 1.3, g + 1.36, 1.7, 0.5, A.glint);
  }
  for (const hy of mobile ? [2.6] : [2.2, 3.2, 4.2]) S.box(O, u, 0.12, g + hy, g + hy + 0.07, w - 2.5, 0.22, P.shelf);
}

// Fan-like carbon solar wings in front of the lake-terrace glass, after the
// Dubai Mall Apple terrace: tapered blades radiating from a low hub, layered
// in two depths, ringed by a thin rim. A few dozen quads per wing.
function solarFan(O, S, u, y0, R, n, off, rim = true) {
  const span = PI * 0.94, da = span / n;
  for (let k = 0; k < n; k++) {
    const a = -span / 2 + da * (k + 0.5), o = off + (k % 2) * 0.24;
    const dx = Math.sin(a), dy = Math.cos(a), px = Math.cos(a), py = -Math.sin(a);
    const r0 = 0.75, w0 = 0.07, w1 = R * da * 0.4;
    const P0 = fp(S, u + dx * r0 - px * w0, y0 + dy * r0 - py * w0, o), P1 = fp(S, u + dx * r0 + px * w0, y0 + dy * r0 + py * w0, o);
    const P2 = fp(S, u + dx * R + px * w1, y0 + dy * R + py * w1, o), P3 = fp(S, u + dx * R - px * w1, y0 + dy * R - py * w1, o);
    aquad(O, P0, P1, P2, P3, [S.nx, 0, S.nz], P.wing, P.wing, P.wingT, P.wingT);
    if (rim) {
      const b0 = a - da / 2, b1 = a + da / 2, rr = R + 0.15, rw = 0.22;
      aquad(O, fp(S, u + Math.sin(b0) * rr, y0 + Math.cos(b0) * rr, off + 0.12), fp(S, u + Math.sin(b1) * rr, y0 + Math.cos(b1) * rr, off + 0.12),
        fp(S, u + Math.sin(b1) * (rr + rw), y0 + Math.cos(b1) * (rr + rw), off + 0.12), fp(S, u + Math.sin(b0) * (rr + rw), y0 + Math.cos(b0) * (rr + rw), off + 0.12),
        [S.nx, 0, S.nz], P.wingR);
    }
  }
  S.box(O, u, off + 0.1, y0 - 0.25, y0 + 0.55, 1.8, 0.5, P.wing, P.wingT);
}
const APPLE = { c: 49, pitch: 15, R: 6.4, y0: 13.7 };
/** glazed lake-terrace frontage with solar wings on the upper volume's front face */
function appleFront(O, Lt, S, nf, blades, near) {
  const half = (nf * APPLE.pitch) / 2, ua = APPLE.c - half, ub = APPLE.c + half;
  fq(Lt, S, ua, ub, 13.4, 16.6, 0.1, L.int[3][0], L.int[3][1]);
  fq(Lt, S, ua, ub, 16.6, 20.3, 0.1, L.dgMid, L.dgHi);
  fq(Lt, S, ua, ub, 16.5, 16.65, 0.12, L.ceil);
  if (near) for (let m = ua; m <= ub + 0.01; m += 2.5) S.box(O, m, 0.14, 13.38, 20.3, 0.1, 0.12, P.mull);
  // shading canopy over the glass with a lit soffit
  S.box(O, (ua + ub) / 2, 1.3, 20.3, 20.55, ub - ua + 1, 2.6, P.metal, P.metalD);
  if (near) aquad(Lt, fp(S, ua, 20.28, 0.1), fp(S, ub, 20.28, 0.1), fp(S, ub, 20.28, 2.5), fp(S, ua, 20.28, 2.5), [0, -1, 0], A.ceil, A.ceil, A.ceilD, A.ceilD);
  for (let j = 0; j < nf; j++) solarFan(O, S, ua + (j + 0.5) * APPLE.pitch, APPLE.y0, APPLE.R, blades, 1.1, near);
  return [ua - 0.5, ub + 0.5];
}

// ---------------------------------------------------------------- atrium
// Seasonal interior seen through the lake-front entrances: polished floor,
// fluted gallery balconies on both sides, warm shopfronts on two levels,
// cascading silver-white light strands and frosted displays. Stylised after
// the mall's December atrium decor, not a copy of any one installation.
const ATR_D = 10;
const A = {
  floor: col(0xe8e0d2), floorV: col(0xcfc4b2), wall: col(0xeee6d8), wallT: col(0xf6efe2),
  flute: col(0xf3ecdf), fluteD: col(0xd8ccb8), rail: col(0x8a6a3c), plinth: col(0x2a2a30),
  navy: col(0x1d2733), gold: col(0xb08a4a), shopper: col(0x2a2520), shopper2: col(0x5a4a3c),
  strand: col(0xd6e0ec, 0.85), bead: col(0xffffff, 1.45), beadW: col(0xfff0d2, 1.4),
  ceil: col(0xf2e2c6, 0.82), ceilD: col(0xc9a77a, 0.62), cove: col(0xffd59a, 1.15),
  frostLo: col(0xa9c4d8, 0.7), frostHi: col(0xf2f8ff, 1.05), refl: col(0xf0e4cf, 0.78),
  glint: col(0xffe7c4, 0.55),
};
function atriumGeom(S, e) {
  const [gx, gz] = S.at(e.u, 3);
  const g = gy(gx, gz);
  return { g, yC: Math.min(g + 11, 12.6) };
}
function atrium(O, Lt, S, e, mobile) {
  const { u, w } = e, D = ATR_D, { g, yC } = atriumGeom(S, e);
  const hw = w / 2, H = yC - g;
  let seed = Math.floor(u * 131 + S.ox * 7) | 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // shell: polished floor, side and back walls, coffered warm ceiling with a cove
  S.box(O, u, -D / 2, -0.5, g, w, D, A.floorV, A.floor);
  for (const sg of [-1, 1]) S.box(O, u + sg * (hw - 0.1), -D / 2, g, yC, 0.2, D, A.wall, A.wallT);
  S.box(O, u, -D + 0.1, g, yC, w, 0.2, A.wall, A.wallT);
  S.box(Lt, u, -D / 2, yC - 0.05, yC, w - 0.4, D - 0.2, A.ceilD, A.ceil);
  for (let k = 1; k < 5; k++) S.box(O, u, -(D * k) / 5, yC - 0.45, yC - 0.05, w - 0.4, 0.28, A.fluteD, A.flute);
  for (const sg of [-1, 1]) S.box(Lt, u + sg * (hw - 0.35), -D / 2, yC - 0.6, yC - 0.45, 0.1, D - 0.4, A.cove);
  // shopfronts: ground level on the back wall, two levels on each side
  const shop = (uc, off, y0, y1, sw, ii, along) => {
    const IN = L.int[ii % L.int.length];
    if (along) {
      S.box(Lt, uc, off, y0, y1, sw, 0.05, IN[0], IN[1]);
      S.box(O, uc, off + 0.08, y1, y1 + 0.18, sw + 0.2, 0.12, P.bronze);
      S.box(Lt, uc, off + 0.1, y1 + 0.32, y1 + 0.5, sw * 0.5, 0.04, L.letterG);
      S.box(O, uc, off + 0.1, y0, y0 + 0.5, sw * 0.6, 0.4, P.shelf2);
    } else {
      // on a side wall: uc is the wall side (u), off is the centre depth
      const sg = Math.sign(uc - u);
      S.box(Lt, uc - sg * 0.03, off, y0, y1, 0.05, sw, IN[0], IN[1]);
      S.box(O, uc - sg * 0.1, off, y1, y1 + 0.18, 0.12, sw + 0.2, P.bronze);
      if (!mobile) S.box(O, uc - sg * 0.25, off, y0, y0 + 0.55, 0.4, sw * 0.6, P.shelf2);
    }
  };
  const bw = (w - 1.6) / 2;
  shop(u - bw / 2 - 0.2, -D + 0.25, g, g + 3.8, bw, 3, true);
  shop(u + bw / 2 + 0.2, -D + 0.25, g, g + 3.8, bw, 4, true);
  const lv = [g + 4.9];
  if (H > 9.4) lv.push(g + 8.6);
  // gallery across the back wall above the shops
  for (const sg of [-1, 1]) for (let q = 0; q < 2; q++) shop(u + sg * (hw - 0.2), -2.6 - q * 4.4, g, g + 3.6, 3.6, 2 + q * 3 + (sg > 0 ? 1 : 0), false);
  lv.forEach((ly, li) => {
    for (const sg of [-1, 1]) for (let q = 0; q < 2; q++) {
      if (ly + 4.2 < yC) shop(u + sg * (hw - 0.2), -2.6 - q * 4.4, ly + 0.9, ly + 3.8, 3.6, li * 2 + q + (sg > 0 ? 3 : 0), false);
    }
    if (ly + 4.2 < yC) shop(u, -D + 0.25, ly + 0.9, ly + 3.6, w - 2.4, li + 1, true);
    // fluted balcony fronts with a lit soffit, bronze handrail and frosted glass
    const bd = 1.7, step = mobile ? 0.5 : 0.25;
    for (const sg of [-1, 1]) {
      const fu = u + sg * (hw - 0.2 - bd);
      S.box(O, u + sg * (hw - 0.2 - bd / 2), -D / 2 - 0.05, ly, ly + 0.25, bd, D - 0.3, A.fluteD, A.flute);
      S.box(Lt, u + sg * (hw - 0.2 - bd / 2), -D / 2 - 0.05, ly - 0.04, ly, bd - 0.2, D - 0.5, A.cove);
      S.box(O, fu, -D / 2 - 0.05, ly - 0.6, ly + 0.25, 0.1, D - 0.3, A.fluteD);
      for (let o = -D + 0.5; o < -0.4; o += step) S.box(O, fu - sg * 0.08, o, ly - 0.62, ly + 0.27, 0.07, step * 0.55, A.flute, A.wallT);
      S.box(Lt, fu, -D / 2 - 0.05, ly + 0.25, ly + 1.15, 0.04, D - 0.4, A.frostLo, A.frostHi);
      S.box(O, fu, -D / 2 - 0.05, ly + 1.15, ly + 1.24, 0.1, D - 0.3, A.rail);
    }
    S.box(O, u, -D + 0.2 + bd / 2, ly, ly + 0.25, w - 0.4, bd, A.fluteD, A.flute);
    S.box(Lt, u, -D + 0.2 + bd, ly + 0.25, ly + 1.15, w - 2 * bd - 0.4, 0.04, A.frostLo, A.frostHi);
    S.box(O, u, -D + 0.2 + bd, ly + 1.15, ly + 1.24, w - 2 * bd - 0.4, 0.1, A.rail);
    for (let o = -hw + bd + 0.5; o < hw - bd - 0.4; o += step) S.box(O, u + o, -D + 0.28 + bd, ly - 0.62, ly + 0.27, step * 0.55, 0.07, A.flute, A.wallT);
  });
  // cascading silver-white strands from the ceiling, beads brighter toward the tips
  const ns = mobile ? 22 : 54, nb = mobile ? 3 : 6;
  for (let i = 0; i < ns; i++) {
    const su = u + (rnd() - 0.5) * (w - 4.2), so = -1.4 - rnd() * (D - 2.6);
    const ctr = 1 - Math.abs(su - u) / hw;
    const len = 2.2 + (H - 4.4) * (0.35 + 0.65 * ctr) * (0.6 + 0.4 * rnd());
    const y1 = yC - 0.45, y0 = Math.max(g + 2.6, y1 - len);
    S.box(Lt, su, so, y0, y1, 0.03, 0.03, A.strand);
    for (let k = 0; k < nb; k++) {
      const by = y0 + ((y1 - y0) * (k + 0.3 * rnd())) / nb, s = 0.1 + 0.08 * (1 - k / nb);
      S.box(Lt, su, so, by - s / 2, by + s / 2, s, s, (i + k) % 4 ? A.bead : A.beadW);
    }
    if (!mobile && i % 3 === 0) S.box(Lt, su, so, g + 0.005, g + 0.012, 0.09, 1.8, A.refl);
  }
  // frosted crystal displays on dark plinths with gold rings
  const disp = mobile ? [[-0.24, -4.2]] : [[-0.27, -3.6], [0.25, -6.4]];
  for (const [fu, fo] of disp) {
    const du = u + fu * w;
    S.geo(O, CYL, du, fo, g + 0.3, 1.25, 0.6, 1.25, A.plinth);
    S.geo(Lt, CYL, du, fo, g + 0.62, 1.28, 0.05, 1.28, L.gold);
    for (const [ox, oz, h, r] of [[0, 0, 3.4, 0.34], [0.55, 0.3, 2.3, 0.26], [-0.5, 0.35, 1.8, 0.24], [0.15, -0.55, 2.7, 0.28]]) {
      S.geo(Lt, CONE, du + ox, fo + oz, g + 0.65 + h / 2, r, h, r, A.frostLo, A.frostHi);
    }
    if (!mobile) for (const [ox, oz, r] of [[-0.75, -0.4, 0.32], [0.8, -0.35, 0.22]]) S.geo(Lt, DOME, du + ox, fo + oz, g + 0.65, r, r, r, A.frostLo, A.frostHi);
  }
  // a round gold-railed kiosk in the wider atrium
  if (!mobile && w >= 14) {
    const ko = -D / 2 - 0.4;
    S.geo(O, CYL, u + 0.6, ko, g + 1.3, 1.5, 2.6, 1.5, A.navy);
    S.geo(O, CYL, u + 0.6, ko, g + 2.75, 1.75, 0.3, 1.75, A.gold, P.cream);
    S.geo(Lt, CYL, u + 0.6, ko, g + 1.2, 1.53, 0.9, 1.53, L.int[0][0], L.int[3][1]);
    S.geo(O, CYL, u + 0.6, ko, g + 1.0, 2.4, 0.08, 2.4, A.gold);
    S.geo(O, CYL, u + 0.6, ko, g + 0.06, 2.4, 0.12, 2.4, A.gold);
  }
  // a few shoppers for scale
  if (!mobile) for (let i = 0; i < 5; i++) {
    const pu = u + (rnd() - 0.5) * (w - 3), po = -1.6 - rnd() * (D - 3.5), c = i % 2 ? A.shopper : A.shopper2;
    S.box(O, pu, po, g, g + 0.85, 0.32, 0.22, c);
    S.box(O, pu, po, g + 0.85, g + 1.5, 0.42, 0.26, c, i % 3 ? c : P.cream);
    S.geo(O, DOME, pu, po, g + 1.5, 0.13, 0.26, 0.13, P.woodD);
  }
}

/** Revolving door: bronze crown and base, dark glass wings, lit rim. */
function revolver(O, Lt, S, uc, off, g) {
  S.geo(O, CYL, uc, off, g + 2.95, 1.55, 0.3, 1.55, P.bronze, P.bronzeL);
  S.geo(Lt, CYL, uc, off, g + 2.78, 1.5, 0.06, 1.5, L.ceil);
  S.geo(O, CYL, uc, off, g + 0.04, 1.55, 0.08, 1.55, P.bronze);
  S.geo(O, CYL, uc, off, g + 1.4, 0.07, 2.8, 0.07, P.bronzeL);
  const [x, z] = S.at(uc, off);
  for (const a of [PI / 5, PI / 5 + PI / 2]) {
    // glass wings read as thin bronze frames with a faint reflective lower rail
    for (const y of [0.12, 1.0, 2.72]) put(O, BOX, x, g + y, z, 2.95, 0.07, 0.07, S.ry + a, P.bronzeL);
    for (const sg of [-1, 1]) {
      const c = Math.cos(S.ry + a), sn = Math.sin(S.ry + a);
      put(O, BOX, x + sg * 1.45 * c, g + 1.42, z - sg * 1.45 * sn, 0.07, 2.6, 0.07, S.ry + a, P.bronzeL);
    }
    put(Lt, BOX, x, g + 0.56, z, 2.85, 0.8, 0.02, S.ry + a, L.dgLo, L.dgMid);
  }
  for (const sg of [-1, 1]) S.box(O, uc + sg * 1.5, off, g, g + 2.8, 0.1, 0.1, P.bronze);
}

function mallEntrance(O, Lt, S, e, mobile) {
  const { u, w } = e;
  const [gx, gz] = S.at(u, 3);
  const g = gy(gx, gz);
  if (e.recess) {
    // open glazing onto the atrium: frames and glints only, dark glass above the ceiling
    const { yC } = atriumGeom(S, e);
    atrium(O, Lt, S, e, mobile);
    S.box(Lt, u, 0.05, yC, g + 12, w - 1, 0.1, L.dgLo, L.dgHi);
    S.box(Lt, u, 0.11, yC + 0.1, yC + 0.22, w - 1.2, 0.03, L.ceil);
    for (let k = 0; k < (mobile ? 3 : 6); k++) {
      const gu = u - (w - 2) / 2 + ((k + 0.5) * (w - 2)) / (mobile ? 3 : 6);
      S.box(Lt, gu, 0.07, g + 3.6 + (k % 3) * 0.5, g + 6.2, 0.05, 0.02, A.glint);
    }
    S.box(O, u, 0.15, g, g + 0.12, w - 1, 0.3, P.bronze);
    // swing doors between the drums, bronze frames with gold push bars
    for (const sg of [-1, 1]) {
      S.box(O, u + sg * 1.05, 0.22, g, g + 2.9, 0.12, 0.14, P.bronze);
      S.box(Lt, u + sg * 0.35, 0.3, g + 1.0, g + 1.9, 0.06, 0.06, L.gold);
    }
    S.box(O, u, 0.22, g + 2.9, g + 3.05, 2.2, 0.16, P.bronze);
  } else {
    // layered entrance glass: warm atrium below, dark reflective glass above, a lit gallery line
    S.box(Lt, u, 0.05, g, g + 6.6, w - 1, 0.1, A.ceilD, A.ceil);
    S.box(Lt, u, 0.05, g + 6.6, g + 12, w - 1, 0.1, L.dgLo, L.dgHi);
    S.box(Lt, u, 0.11, g + 8.9, g + 9.05, w - 1.2, 0.03, L.ceil);
    if (!mobile) for (const q of [-w / 3, w / 3]) S.box(O, u + q, 0.3, g, g + 2.6, 0.9, 0.5, P.shelf2);
    for (let k = 0; k < (mobile ? 6 : 14); k++) {
      const su = u - (w - 2) / 2 + ((k + 0.5) * (w - 2)) / (mobile ? 6 : 14), sl = 1.5 + 2.2 * hash(k + u);
      S.box(Lt, su, 0.09, g + 6.5 - sl, g + 6.5, 0.04, 0.02, A.strand);
      S.box(Lt, su, 0.1, g + 6.4 - sl, g + 6.5 - sl, 0.12, 0.03, A.bead);
    }
  }
  for (let k = 0; k <= Math.round((w - 1) / 2); k++) S.box(O, u - (w - 1) / 2 + k * ((w - 1) / Math.round((w - 1) / 2)), 0.2, g, g + 12, 0.14, 0.18, P.mull);
  for (const hy of [3.4, 6.6, 9.6]) S.box(O, u, 0.2, g + hy, g + hy + 0.14, w - 1, 0.18, P.mull);
  // revolving doors at street level
  if (!mobile || e.recess) for (const du of [-w / 4, w / 4]) revolver(O, Lt, S, du + u, 1.4, g);
  S.box(O, u - w / 2 - 0.8, 0.8, g - 0.3, g + 15.2, 1.6, 1.6, P.stoneT, P.stone);
  S.box(O, u + w / 2 + 0.8, 0.8, g - 0.3, g + 15.2, 1.6, 1.6, P.stoneT, P.stone);
  S.box(O, u, 0.8, g + 12, g + 15.2, w + 3.2, 1.6, P.stone, P.stoneT);
  // dimensional portal: stepped inner reveal, lit lintel soffit, projecting cornice
  for (const sg of [-1, 1]) S.box(O, u + sg * (w / 2 - 0.12), 0.4, g, g + 12, 0.45, 0.8, P.stone2, P.stoneT);
  S.box(O, u, 0.4, g + 11.6, g + 12, w, 0.8, P.stone2);
  S.box(Lt, u, 1.2, g + 11.95, g + 12, w + 2.6, 0.7, L.ceil);
  S.box(O, u, 1.05, g + 15.2, g + 15.6, w + 4.4, 2.1, P.stoneT, P.stone);
  S.box(O, u, 1.63, g + 12.45, g + 14.85, w - 1.2, 0.06, P.signBd);
  letter(Lt, S, u, 1.67, g + 14.15, 0.75, "THE DUBAI MALL", L.letterG, mobile ? 20 : 24, w - 2);
  letter(Lt, S, u, 1.67, g + 13.1, 0.85, "دبي مول", L.letter, mobile ? 20 : 24, w - 2);
  // lower canopy: cantilever with a lit soffit and a glowing fascia
  const d1 = e.drop ? 13 : 8.5, w1 = e.drop ? w + 14 : w + 4;
  S.box(O, u, d1 / 2, g + 6.7, g + 7.3, w1, d1, P.metal, P.metalD);
  S.box(Lt, u, d1 / 2, g + 6.62, g + 6.7, w1 - 1, d1 - 0.8, A.ceilD, A.ceil);
  for (let a = -w1 / 2 + 1.5; a < w1 / 2 - 1; a += mobile ? 3 : 2) for (let o = 1.4; o < d1 - 0.8; o += 2.6) S.box(Lt, u + a, o, g + 6.58, g + 6.62, 0.32, 0.32, L.under);
  S.box(Lt, u, d1 + 0.03, g + 6.75, g + 7.25, w1, 0.06, L.sign);
  // upper glass canopy
  S.box(Lt, u, 3.2, g + 10.2, g + 10.45, w + 1, 6.4, L.skyLo, L.skyHi);
  S.box(O, u, 6.45, g + 10.1, g + 10.55, w + 1.2, 0.12, P.metalD);
  // tension rods from the lintel to the canopy edge
  const run = d1 - 0.6, drop = 4.6, ang = Math.atan2(drop, run), rl = Math.hypot(run, drop);
  for (const ru of [-w1 / 2 + 1, -w1 / 6, w1 / 6, w1 / 2 - 1]) {
    S.geo(O, BOX, u + ru, run / 2, g + 7.3 + drop / 2, 0.12, 0.12, rl, P.metalD, P.metalD, ang);
  }
  if (e.drop) {
    // drop-off: kerb-side lit bollard line and a glass wind screen under the canopy
    for (let k = -3; k <= 3; k++) S.geo(Lt, CYL, u + k * (w1 / 7), d1 - 1, g + 0.5, 0.14, 1, 0.14, L.bulb);
    S.box(Lt, u - w1 / 2 + 0.4, d1 / 2, g, g + 3, 0.08, d1 - 2, L.skyLo, L.skyHi);
    S.box(Lt, u + w1 / 2 - 0.4, d1 / 2, g, g + 3, 0.08, d1 - 2, L.skyLo, L.skyHi);
  }
}

function barrel(b, x0, x1, cy, cz, r, seg, c0, c1) {
  for (let i = 0; i < seg; i++) {
    const a0 = (PI * i) / seg, a1 = (PI * (i + 1)) / seg, am = (a0 + a1) / 2;
    const y0 = cy + r * Math.sin(a0), z0 = cz + r * Math.cos(a0);
    const y1 = cy + r * Math.sin(a1), z1 = cz + r * Math.cos(a1);
    const k0 = c0.clone().lerp(c1, Math.sin(a0)), k1 = c0.clone().lerp(c1, Math.sin(a1));
    quad(b, [x0, y0, z0], [x1, y0, z0], [x1, y1, z1], [x0, y1, z1], [0, Math.sin(am), Math.cos(am)], k0, k0, k1, k1);
  }
}

function buildMall(O, Lt, mobile) {
  const { x0, x1, z0, z1 } = MALL;
  // podium and upper volume
  // facades: front (lake, +z), back (boulevard, -z), west, east
  const front = side(x0, z1, 1, 0, 0, 1, 0, x1 - x0);
  const frontEnts = [{ u: 24, w: 12, drop: true, recess: true }, { u: 55, w: 22, bow: true }, { u: 85, w: 14, recess: true }];
  // podium, carved open behind the lake-front entrances for the atrium interiors
  let xs = x0;
  for (const e of frontEnts.filter((f) => f.recess)) {
    const a = x0 + e.u - e.w / 2, b2 = x0 + e.u + e.w / 2, { yC } = atriumGeom(front, e);
    bx(O, xs, -0.5, z0, a, 13.2, z1, P.stone2, P.stone);
    bx(O, a, -0.5, z0, b2, 13.2, z1 - ATR_D, P.stone2, P.stone);
    bx(O, a, yC, z1 - ATR_D, b2, 13.2, z1, P.stone, P.stone);
    xs = b2;
  }
  bx(O, xs, -0.5, z0, x1, 13.2, z1, P.stone2, P.stone);
  bx(O, x0 + 6, 13.2, z0 + 6, x1 - 6, 21, z1 - 6, P.stone, P.stoneT);
  const back = side(x0, z0, 1, 0, 0, -1, PI, x1 - x0);
  const west = side(x0, z0, 0, 1, -1, 0, -PI / 2, z1 - z0);
  const east = side(x1, z0, 0, 1, 1, 0, PI / 2, z1 - z0);
  mallFacade(O, Lt, front, frontEnts, mobile);
  mallFacade(O, Lt, back, [{ u: 55, w: 14, drop: true }], mobile);
  mallFacade(O, Lt, west, [{ u: 28.5, w: 10 }], mobile);
  mallFacade(O, Lt, east, [{ u: 30, w: 10 }], mobile);
  // upper volume: thin vertical lit slots and a cornice
  const up = [
    side(x0 + 6, z1 - 6, 1, 0, 0, 1, 0, x1 - x0 - 12),
    side(x0 + 6, z0 + 6, 1, 0, 0, -1, PI, x1 - x0 - 12),
    side(x0 + 6, z0 + 6, 0, 1, -1, 0, -PI / 2, z1 - z0 - 12),
    side(x1 - 6, z0 + 6, 0, 1, 1, 0, PI / 2, z1 - z0 - 12),
  ];
  const fanZone = appleFront(O, Lt, up[0], mobile ? 3 : 5, mobile ? 9 : 15, true);
  for (const S of up) {
    for (let u = 3; u < S.len - 2; u += mobile ? 6 : 4) {
      if (S === up[0] && u > fanZone[0] - 0.4 && u < fanZone[1] + 0.4) continue;
      S.box(Lt, u, 0.04, 15, 19.6, 0.7, 0.08, L.glassLo, L.glassHi);
    }
    S.box(O, S.len / 2, 0.35, 20.6, 21.4, S.len + (S.ux ? 0.7 : 0), 0.7, P.stoneT);
  }
  // podium roof deck panels (ring) and parapet with the green seam light
  const cw = 11, cd = 9.5;
  for (let x = x0 + 0.6; x < x1 - 0.6; x += cw) {
    for (let z = z0 + 0.6; z < z1 - 0.6; z += cd) {
      const xe = Math.min(x + cw - 0.6, x1 - 0.6), ze = Math.min(z + cd - 0.6, z1 - 0.6);
      const cx = (x + xe) / 2, cz = (z + ze) / 2;
      if (cx > x0 + 6 && cx < x1 - 6 && cz > z0 + 6 && cz < z1 - 6) continue;
      bx(O, x, 13.2, z, xe, 13.38, ze, ((x + z) | 0) % 2 ? P.roof1 : P.roof2);
    }
  }
  for (const [a, b2, c, d] of [[x0, z0, x1, z0 + 0.5], [x0, z1 - 0.5, x1, z1], [x0, z0 + 0.5, x0 + 0.5, z1 - 0.5], [x1 - 0.5, z0 + 0.5, x1, z1 - 0.5]]) {
    bx(O, a, 13.38, b2, c, 15.0, d, P.stoneT);
    bx(Lt, a, 15.0, b2, c, 15.14, d, L.green);
  }
  // upper roof: grey module grid with green seams
  const ux0 = x0 + 6, ux1 = x1 - 6, uz0 = z0 + 6, uz1 = z1 - 6;
  bx(O, ux0, 21, uz0, ux1, 21.15, uz1, P.roof3);
  const mx = mobile ? 4 : 7, mz = mobile ? 2 : 4;
  for (let i = 0; i < mx; i++) for (let k = 0; k < mz; k++) {
    const ax = ux0 + ((ux1 - ux0) * i) / mx + 0.5, az = uz0 + ((uz1 - uz0) * k) / mz + 0.5;
    const ex = ux0 + ((ux1 - ux0) * (i + 1)) / mx - 0.5, ez = uz0 + ((uz1 - uz0) * (k + 1)) / mz - 0.5;
    bx(O, ax, 21.15, az, ex, 21.4, ez, (i + k) % 2 ? P.roof1 : P.roof2);
  }
  for (let i = 1; i < mx; i += 2) { const x = ux0 + ((ux1 - ux0) * i) / mx; bx(Lt, x - 0.15, 21.15, uz0, x + 0.15, 21.3, uz1, L.green2); }
  for (let k = 1; k < mz; k += 2) { const z = uz0 + ((uz1 - uz0) * k) / mz; bx(Lt, ux0, 21.15, z - 0.15, ux1, 21.3, z + 0.15, L.green2); }
  // ribbed glass barrel vault down the spine
  const vz = (z0 + z1) / 2, vx0 = 54, vx1 = 124, vr = 5;
  barrel(Lt, vx0, vx1, 21.4, vz, vr, mobile ? 8 : 14, L.glassLo, L.skyHi);
  for (let x = vx0; x <= vx1 + 0.01; x += mobile ? 7 : 3.5) barrel(O, x - 0.18, x + 0.18, 21.4, vz, vr + 0.12, mobile ? 8 : 14, P.metal, P.metal);
  bx(O, vx0 - 0.5, 21.15, vz - vr - 0.5, vx1 + 0.5, 21.8, vz + vr + 0.5, P.metalD);
  // round drums with grey domes (corners) and two glass atrium domes
  for (const [x, z, r] of [[50, -96, 4.5], [50, -127, 4.5], [128, -96, 4.5], [128, -127, 4.5]]) {
    put(O, CYL, x, 21.15 + 1.4, z, r, 2.8, r, 0, P.stone, P.stoneT);
    put(Lt, CYL, x, 21.15 + 2.95, z, r + 0.08, 0.3, r + 0.08, 0, L.green);
    put(O, DOME, x, 24.1, z, r, r * 0.42, r, 0, P.roof1, P.metal);
  }
  for (const z of [-97, -126]) {
    put(O, CYL, 89, 22.2, z, 6.2, 2.1, 6.2, 0, P.stoneT);
    put(Lt, DOME, 89, 23.25, z, 6, 3.2, 6, 0, L.glassLo, L.skyHi);
    put(Lt, CYL, 89, 26.6, z, 0.6, 0.6, 0.6, 0, L.gold);
  }
  // rooftop plant: louvred penthouses clear of the vault and domes
  for (const [x, z] of mobile ? [[70, -127], [108, -127]] : [[70, -96], [108, -96], [70, -127], [108, -127]]) {
    bx(O, x - 4, 21.4, z - 1.6, x + 4, 24.4, z + 1.6, P.roof1, P.metal);
    bx(O, x - 4.3, 24.4, z - 1.9, x + 4.3, 24.65, z + 1.9, P.metalD);
    for (const s of [-1, 1]) for (let y = 21.8; y < 24.1; y += mobile ? 0.55 : 0.28) {
      aquad(O, [x - 3.6, y, z + s * 1.62], [x + 3.6, y, z + s * 1.62], [x + 3.6, y + 0.22, z + s * 1.5], [x - 3.6, y + 0.22, z + s * 1.5], [0, 0.6, s * 0.8], P.metalD, P.metalD, P.metal, P.metal);
    }
    if (!mobile) for (const q of [-2, 2]) put(O, CYL, x + q, 24.75, z, 0.8, 0.2, 0.8, 0, P.metalD);
  }
  // condenser rows on the boulevard-side podium roof, away from the lake terrace
  for (let x = x0 + 8; x < x1 - 8; x += mobile ? 18 : 9) {
    bx(O, x - 1.3, 13.38, z0 + 1.6, x + 1.3, 14.7, z0 + 3.6, P.metal, P.roof1);
    if (!mobile) for (const q of [-0.62, 0.62]) put(O, CYL, x + q, 14.73, z0 + 2.6, 0.5, 0.06, 0.5, 0, P.metalD);
  }
}

// ---------------------------------------------------------------- Souk Al Bahar
const hash = (i) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

function soukSide(O, Lt, S, stairs, entrance, mobile) {
  const FL = SOUK.fl, D = 4, bay = 3.6;
  // stairs that are actually needed (ground lower than the podium)
  const need = stairs.map((s) => {
    const [x, z] = S.at(s.u, 1.0);
    return { ...s, low: gy(x, z) };
  }).filter((s) => FL - s.low > 0.25);
  const start = S.ux ? 0 : D, end = S.ux ? S.len : S.len - D;
  // arcade floor strips, cut where stairs are
  let cuts = need.map((s) => [s.u - s.w / 2 - 0.6, s.u + s.w / 2 + 0.6]).sort((a, b) => a[0] - b[0]);
  let u = start;
  for (const [a, b2] of [...cuts, [end, end]]) {
    if (a > u) {
      S.box(O, (u + a) / 2, -D / 2, -0.6, FL, a - u, D, P.sandD, P.sand);
      const [gx, gz] = S.at((u + a) / 2, 1);
      if (gy(gx, gz) < FL - 0.6) for (const ry of [0.9, 1.9]) S.box(O, (u + a) / 2, 0.03, ry, ry + 0.12, a - u, 0.08, P.sandD);
    }
    u = Math.max(u, b2);
  }
  // stairs: solid stepped flights rising inward, cheek walls with lit caps
  for (const s of need) {
    const rise = FL - s.low, nSteps = Math.max(2, Math.round(rise / 0.18)), tread = D / nSteps;
    for (let k = 0; k < nSteps; k++) {
      S.box(O, s.u, -(k + 0.5) * tread, s.low - 0.4, s.low + ((k + 1) * rise) / nSteps, s.w, tread, P.graniteT, P.stoneT);
    }
    for (const sgn of [-1, 1]) {
      S.box(O, s.u + sgn * (s.w / 2 + 0.3), -D / 2, s.low - 0.4, FL + 0.9, 0.6, D, P.sandD, P.sandT);
      S.box(Lt, s.u + sgn * (s.w / 2 + 0.3), -0.25, FL + 0.9, FL + 1.3, 0.3, 0.3, L.lant);
    }
  }
  // arcade: pointed arches on piers, ceiling slab, crenellated terrace wall
  const n = Math.floor((end - start) / bay), u0 = start + (end - start - n * bay) / 2;
  const portal = entrance ? [entrance.u - entrance.w / 2 - 1, entrance.u + entrance.w / 2 + 1] : null;
  for (let i = 0; i < n; i++) {
    const uc = u0 + (i + 0.5) * bay;
    if (portal && uc > portal[0] - bay / 2 && uc < portal[1] + bay / 2) continue;
    S.geo(O, ARCH_FRAME, uc, -0.6, FL, bay / 1.3, 4.6 / 1.15, 0.6, P.sand, P.sandT);
    S.box(O, uc, -0.6, FL + 4.6, FL + 5.2, bay, 1.2, P.sandT);
    const id = Math.floor(hash(uc * 2.3 + S.ox + S.oz * 0.7) * 997), IN = L.int[id % L.int.length];
    const pu = u0 + i * bay;
    // layered arch: a recessed inner ring steps the soffit back; zellige diamond in the spandrel
    if (!mobile) S.geo(O, ARCH_FRAME, uc, -0.95, FL, (bay * 0.86) / 1.3, 4.25 / 1.15, 0.35, P.sandD, P.sand);
    for (const [r, c, o] of [[0.42, P.tile[2], 0.02], [0.22, P.tile[id % 2 ? 0 : 4], 0.03]]) {
      aquad(O, fp(S, pu, FL + 3.95 - r, o), fp(S, pu + r * 0.75, FL + 3.95, o), fp(S, pu, FL + 3.95 + r, o), fp(S, pu - r * 0.75, FL + 3.95, o), [S.nx, 0, S.nz], c);
    }
    if (!mobile) {
      tiles(O, S, pu - 0.26, pu + 0.26, FL + 0.5, FL + 2.45, 0.015, 0.26, 6, P.tile, id);
      tiles(O, S, pu - 0.5, pu + 0.5, FL + 0.25, FL + 1.35, -D + 0.03, 0.25, 4, P.tile, id + 1);
      for (const q of [-bay / 4, bay / 4]) S.box(O, uc + q, -D / 2 - 0.3, FL + 4.42, FL + 4.6, 0.16, D - 0.6, P.woodD);
    }
    // shop on the back wall: varied warm interior, dark timber door frame, goods
    S.geo(Lt, ARCH_FILL, uc, -D + 0.04, FL + 0.2, bay - 1.1, 3.4, 1, IN[0], IN[1]);
    S.geo(O, ARCH_FRAME, uc, -D + 0.05, FL + 0.2, (bay - 1.1) / 1.3 * 1.08, 3.5 / 1.15, 0.12, P.woodD, P.wood);
    S.box(O, uc, -D + 0.12, FL + 0.2, FL + 2.3, 0.08, 0.08, P.woodD);
    if (!mobile) {
      S.box(O, uc, -D + 0.3, FL + 0.2, FL + 0.95, bay - 1.8, 0.45, P.shelf2, P.wood);
      if (id % 2) S.box(O, uc, -D + 0.2, FL + 1.6, FL + 1.68, bay - 1.6, 0.25, P.shelf);
      if (i % 2) {
        const sh = SHOPS[id % SHOPS.length];
        letter(Lt, S, uc, -D + 0.07, FL + 3.98, 0.24, sh[1], L.letterG, 16, bay - 1.3);
      }
    }
    // pier capital, base and a warm uplight at the pier foot
    S.box(O, pu, -0.3, FL + 2.55, FL + 2.8, 1.0, 0.72, P.sandT);
    S.box(O, pu, -0.3, FL, FL + 0.35, 1.0, 0.72, P.sandD);
    if (!mobile) S.box(Lt, pu, 0.08, FL + 0.35, FL + 0.45, 0.5, 0.06, L.lant);
    S.box(O, uc, -1.6, FL + 3.75, FL + 4.6, 0.04, 0.04, P.woodD);
    S.box(Lt, uc, -1.6, FL + 3.2, FL + 3.75, 0.36, 0.36, L.lant);
  }
  S.box(O, (start + end) / 2, -D / 2 - 0.3, FL + 4.6, FL + 5.2, end - start, D - 0.6, P.sandT);
  S.box(O, (start + end) / 2, -0.25, FL + 5.2, FL + 5.7, end - start, 0.5, P.sandT);
  if (!mobile) for (let m = start + 0.6; m < end - 0.4; m += 1.3) S.box(O, m, -0.25, FL + 5.7, FL + 6.25, 0.6, 0.5, P.sandT);
  // patterned zellige frieze under the cornice, framed by thin dark fillets
  tiles(O, S, start, end, FL + 4.76, FL + 5.04, 0.03, mobile ? 0.9 : 0.42, 2, P.tile);
  for (const y of [FL + 4.7, FL + 5.06]) S.box(O, (start + end) / 2, 0.02, y, y + 0.05, end - start, 0.06, P.sandD);
  // grand portal (bridge axis)
  if (entrance) {
    const { u: pu, w: pw } = entrance;
    // gate block opened into a real vaulted passage: side piers, vault head, back wall
    const ow = pw / 1.3, oh = 8.5 / 1.15, W2 = pw / 2 + 1, pl = W2 - ow / 2;
    for (const sg of [-1, 1]) S.box(O, pu + sg * (ow / 2 + pl / 2), -2, -0.6, FL + 11.5, pl, 4.6, P.sand2, P.sandT);
    S.box(O, pu, -2, FL + oh, FL + 11.5, ow, 4.6, P.sandD, P.sandT);
    S.box(O, pu, -4.15, -0.6, FL + oh, ow, 0.3, P.sand2, P.sandT);
    S.box(O, pu, 0.15, FL - 0.2, FL + 0.12, ow, 0.5, P.graniteT);
    // stepped reveal: two receding inner arch rings
    S.geo(O, ARCH_FRAME, pu, 0.3, FL, pw / 1.3, 8.5 / 1.15, 0.5, P.sandT, P.sandT);
    S.geo(O, ARCH_FRAME, pu, -0.5, FL, (ow * 0.9) / 1.3, (oh * 0.95) / 1.15, 0.8, P.sand, P.sandT);
    S.geo(O, ARCH_FRAME, pu, -1.4, FL, (ow * 0.82) / 1.3, (oh * 0.9) / 1.15, 0.9, P.sandD, P.sand);
    // inner doorway: carved timber frame, warm souk interior, mullions, mashrabiya above
    const dw = ow * 0.62, dh = oh * 0.66;
    S.geo(Lt, ARCH_FILL, pu, -3.98, FL + 0.12, dw, dh, 1, L.portLo, L.portHi);
    S.geo(O, ARCH_FRAME, pu, -3.99, FL + 0.12, (dw * 1.12) / 1.3, (dh * 1.05) / 1.15, 0.25, P.woodD, P.wood);
    for (const q of [-dw / 4, 0, dw / 4]) S.box(O, pu + q, -3.92, FL + 0.12, FL + dh * 0.62, 0.07, 0.06, P.woodD);
    S.box(O, pu, -3.92, FL + 2.4, FL + 2.48, dw, 0.06, P.woodD);
    S.box(Lt, pu, -3.97, FL + dh + 0.6, FL + oh - 0.5, ow * 0.5, 0.04, L.winD, L.lantD);
    for (let q = -ow * 0.25 + 0.15; q < ow * 0.25; q += 0.3) S.box(O, pu + q, -3.93, FL + dh + 0.6, FL + oh - 0.5, 0.07, 0.06, P.woodD);
    // timber ceiling beams and a hanging lantern cluster in the passage
    if (!mobile) for (let q = -3.6; q < 0; q += 0.9) S.box(O, pu, q, FL + oh - 0.25, FL + oh, ow, 0.16, P.woodD);
    for (const q of [-1.2, -2.8]) {
      S.box(O, pu, q, FL + oh - 1.2, FL + oh, 0.04, 0.04, P.woodD);
      S.geo(Lt, CYL, pu, q, FL + oh - 1.55, 0.32, 0.7, 0.32, L.lant, L.lantD);
    }
    // display alcoves and uplights on the passage side walls
    for (const sg of [-1, 1]) {
      const [ax, az] = S.at(pu + sg * (ow / 2 - 0.03), -2.2);
      put(Lt, ARCH_FILL, ax, FL + 0.6, az, 1.4, 2.6, 1, Math.atan2(-sg * S.ux, -sg * S.uz), L.int[0][0], L.lantD);
      S.box(Lt, pu + sg * (ow / 2 - 0.25), -0.6, FL + 0.12, FL + 0.2, 0.3, 0.3, L.lant);
    }
    // name board: dark timber, gold Latin over Arabic
    S.box(O, pu, 0.45, FL + 9.45, FL + 10.95, pw * 0.86, 0.3, P.woodD, P.signBd);
    letter(Lt, S, pu, 0.62, FL + 10.5, 0.5, "SOUK AL BAHAR", L.letterG, mobile ? 20 : 24, pw * 0.8);
    letter(Lt, S, pu, 0.62, FL + 9.85, 0.55, "سوق البحر", L.letter, mobile ? 20 : 24, pw * 0.8);
    if (!mobile) for (let m = pu - pw / 2 - 0.5; m <= pu + pw / 2 + 0.6; m += 1.2) S.box(O, m, 0.0, FL + 11.5, FL + 12.2, 0.55, 0.6, P.sandT);
    for (const sgn of [-1, 1]) S.box(Lt, pu + sgn * (pw / 2 + 0.4), 0.9, FL + 2.2, FL + 3.2, 0.45, 0.45, L.lant);
  }
}

// Exposed roof terrace on a lower souk block: tiled deck, timber pergola with
// slats, planter, table and a hanging lantern, string lights along the beams.
function roofTerrace(O, Lt, ax, az, cw, cd, top, mobile) {
  const x0 = ax + 1, x1 = ax + cw - 1, z0 = az + 1, z1 = az + cd - 1, UP = [0, 1, 0], y = top + 0.02;
  const nt = mobile ? 3 : 6;
  for (let a = 0; a < nt; a++) for (let c = 0; c < nt; c++) {
    const xa = x0 + ((x1 - x0) * a) / nt, xb = x0 + ((x1 - x0) * (a + 1)) / nt;
    const za = z0 + ((z1 - z0) * c) / nt, zb = z0 + ((z1 - z0) * (c + 1)) / nt;
    aquad(O, [xa, y, za], [xb, y, za], [xb, y, zb], [xa, y, zb], UP, (a + c) % 2 ? P.deck : P.deck2);
  }
  const px0 = x0 + 0.6, px1 = x1 - 0.6, pz0 = z0 + 0.6, pz1 = z1 - 0.6;
  for (const px of [px0, px1]) for (const pz of [pz0, pz1]) bx(O, px - 0.1, top, pz - 0.1, px + 0.1, top + 2.6, pz + 0.1, P.woodD);
  for (const pz of [pz0, pz1]) bx(O, px0 - 0.3, top + 2.6, pz - 0.1, px1 + 0.3, top + 2.82, pz + 0.1, P.wood);
  for (let x = px0; x <= px1 + 0.01; x += mobile ? 1.2 : 0.6) bx(O, x - 0.05, top + 2.82, pz0 - 0.3, x + 0.05, top + 2.92, pz1 + 0.3, P.woodD);
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  put(O, CYL, cx, top + 0.36, cz, 0.06, 0.72, 0.06, 0, P.metalD);
  put(O, CYL, cx, top + 0.74, cz, 0.7, 0.05, 0.7, 0, P.cream);
  put(Lt, CYL, cx, top + 2.15, cz, 0.18, 0.36, 0.18, 0, L.lant, L.lantD);
  if (!mobile) {
    bx(O, x0, top, z0 + 0.6, x0 + 0.7, top + 0.55, z1 - 0.6, P.sandD, P.sandT);
    bx(O, x0 + 0.06, top + 0.55, z0 + 0.7, x0 + 0.64, top + 0.95, z1 - 0.7, P.leafD, P.leaf);
    for (const pz of [pz0, pz1]) for (let x = px0 + 0.4; x < px1; x += 0.8) bx(Lt, x - 0.06, top + 2.46, pz - 0.06, x + 0.06, top + 2.58, pz + 0.06, L.bulb);
  }
}

function buildSouk(O, Lt, mobile) {
  const { x0, x1, z0, z1, fl: FL } = SOUK;
  const sides = [
    [side(x0, z0, 1, 0, 0, -1, PI, x1 - x0), [{ u: 4, w: 4 }], { u: 19, w: 6 }],
    [side(x0, z1, 1, 0, 0, 1, 0, x1 - x0), [{ u: 23, w: 8 }, { u: 8, w: 4.5 }], null],
    [side(x0, z0, 0, 1, -1, 0, -PI / 2, z1 - z0), [{ u: 41, w: 6 }], null],
    [side(x1, z0, 0, 1, 1, 0, PI / 2, z1 - z0), [{ u: 43, w: 6 }], { u: 18, w: 4.4 }],
  ];
  for (const [S, st, ent] of sides) soukSide(O, Lt, S, st, ent, mobile);

  // core: irregular two-to-four storey blocks
  const cx0 = x0 + 4, cx1 = x1 - 4, cz0 = z0 + 4, cz1 = z1 - 4, NX = 4, NZ = 5;
  const cw = (cx1 - cx0) / NX, cd = (cz1 - cz0) / NZ;
  const H = [];
  for (let i = 0; i < NX; i++) for (let k = 0; k < NZ; k++) H[i * NZ + k] = [7.5, 10.5, 13.5][Math.floor(hash(i * 7 + k * 3) * 3)];
  const h = (i, k) => (i < 0 || k < 0 || i >= NX || k >= NZ ? -1 : H[i * NZ + k]);
  const towers = mobile ? [[0, 1], [3, 3]] : [[0, 1], [1, 4], [3, 3], [2, 0]];
  const busy = new Set([...towers, [1, 2], [2, 3]].map(([a, c]) => a * NZ + c));
  for (let i = 0; i < NX; i++) for (let k = 0; k < NZ; k++) {
    const ax = cx0 + i * cw, az = cz0 + k * cd, top = FL + h(i, k);
    if (h(i, k) < (mobile ? 8 : 11) && !busy.has(i * NZ + k)) roofTerrace(O, Lt, ax, az, cw, cd, top, mobile);
    const shade = [P.sand, P.sand2, P.sandD][(i + k * 2) % 3];
    bx(O, ax, -0.6, az, ax + cw, top, az + cd, shade, P.sandT);
    // edges: parapets where the neighbour is lower, windows on exposed wall
    const edges = [
      [h(i, k - 1), side(ax, az, 1, 0, 0, -1, PI, cw)],
      [h(i, k + 1), side(ax, az + cd, 1, 0, 0, 1, 0, cw)],
      [h(i - 1, k), side(ax, az, 0, 1, -1, 0, -PI / 2, cd)],
      [h(i + 1, k), side(ax + cw, az, 0, 1, 1, 0, PI / 2, cd)],
    ];
    for (const [nh, S] of edges) {
      if (nh >= h(i, k)) continue;
      S.box(O, S.len / 2, -0.6, top, top + 0.8, S.len - 0.1, 0.5, P.sandT);
      if (!mobile) for (let m = 0.5; m < S.len - 0.3; m += 1.25) S.box(O, m, -0.6, top + 0.8, top + 1.3, 0.55, 0.5, P.sandT);
      const yFrom = Math.max(nh < 0 ? FL + 5.4 : FL + nh, FL + 5.4) + 0.9;
      for (let y = yFrom; y < top - 1.6; y += 3.1) {
        for (let m = 1.6; m < S.len - 1.2; m += 3.1) {
          const r = hash(ax * 3 + az + y * 5 + m);
          if (r < 0.42) {
            // mashrabiya oriel: open timber case on stone corbels, a fine lattice
            // screen over a warm glow, solid lower panel, stepped carved hood
            S.box(O, m, 0.45, y - 0.25, y, 1.6, 0.8, P.wood);
            for (const sg of [-1, 1]) S.box(O, m + sg * 0.74, 0.45, y, y + 2.0, 0.12, 0.8, P.woodD, P.wood);
            S.box(O, m, 0.45, y + 2.0, y + 2.25, 1.6, 0.8, P.wood);
            fq(Lt, S, m - 0.68, m + 0.68, y + 0.5, y + 2.0, 0.78, L.winD, L.lantD);
            const st = mobile ? 0.34 : 0.17;
            for (let q = -0.68 + st; q < 0.67; q += st) fq(O, S, m + q - 0.028, m + q + 0.028, y + 0.5, y + 2.0, 0.83, P.woodD);
            for (let q = y + 0.5 + st; q < y + 1.99; q += st) fq(O, S, m - 0.68, m + 0.68, q - 0.028, q + 0.028, 0.835, P.woodD);
            fq(O, S, m - 0.68, m + 0.68, y, y + 0.5, 0.85, P.woodD, P.wood);
            for (const sg of [-1, 1]) S.box(O, m + sg * 0.55, 0.3, y - 0.75, y - 0.25, 0.18, 0.6, P.sandD, P.sandT);
            S.box(O, m, 0.5, y + 2.25, y + 2.5, 1.9, 1.0, P.sandT);
            if (!mobile) S.box(O, m, 0.45, y + 2.5, y + 2.64, 1.4, 0.75, P.sandT);
          } else if (r < 0.8) {
            S.geo(Lt, ARCH_FILL, m, 0.03, y, 1.0, 1.9, 1, L.win, L.winD);
            S.geo(O, ARCH_FRAME, m, 0.0, y, 1.0, 2.1 / 1.15, 0.18, P.sandT);
            S.box(O, m, 0.12, y - 0.14, y, 1.4, 0.26, P.sandT);
            if (!mobile) for (let q = -0.3; q < 0.31; q += 0.15) fq(O, S, m + q - 0.025, m + q + 0.025, y + 1.05, y + 1.65, 0.05, P.woodD);
          } else {
            // recessed balcony: arched reveal, slab on corbels, spindle balustrade, timber shade
            S.geo(Lt, ARCH_FILL, m, 0.03, y, 1.1, 2.2, 1, L.win, L.winD);
            S.geo(O, ARCH_FRAME, m, 0.0, y, 1.1, 2.2, 0.2, P.sandT);
            S.box(O, m, 0.5, y - 0.15, y, 1.8, 1.0, P.sandT);
            for (const sg of [-1, 1]) S.box(O, m + sg * 0.62, 0.35, y - 0.6, y - 0.15, 0.16, 0.7, P.sandD, P.sandT);
            S.box(O, m, 0.95, y + 0.85, y + 0.95, 1.8, 0.1, P.wood);
            for (let q = -0.82; q < 0.83; q += mobile ? 0.3 : 0.15) fq(O, S, m + q - 0.025, m + q + 0.025, y, y + 0.85, 0.97, P.woodD);
            if (!mobile) S.geo(O, BOX, m, 0.55, y + 2.6, 1.7, 0.05, 1.0, P.woodD, P.wood, 0.3);
          }
        }
      }
    }
  }
  // wind towers (barjeel) and domes on the roofscape
  for (const [i, k] of towers) {
    const x = cx0 + (i + 0.5) * cw, z = cz0 + (k + 0.5) * cd, top = FL + h(i, k);
    bx(O, x - 1.4, top, z - 1.4, x + 1.4, top + 6.5, z + 1.4, P.sand2, P.sandT);
    for (const [ry, ox, oz] of [[0, 0, 1.42], [PI, 0, -1.42], [PI / 2, 1.42, 0], [-PI / 2, -1.42, 0]]) {
      for (const q of [-0.8, 0, 0.8]) {
        const lx = Math.cos(ry) * q, lz = -Math.sin(ry) * q;
        put(O, BOX, x + ox + lx, top + 4.4, z + oz + lz, 0.34, 3.4, 0.08, ry, P.woodD);
      }
    }
    bx(O, x - 1.7, top + 6.5, z - 1.7, x + 1.7, top + 6.9, z + 1.7, P.sandT);
    put(Lt, BOX, x, top + 3.0, z, 2.9, 0.2, 2.9, 0, L.lantD);
  }
  for (const [i, k] of [[1, 2], [2, 3]]) {
    const x = cx0 + (i + 0.5) * cw, z = cz0 + (k + 0.5) * cd, top = FL + h(i, k);
    put(O, CYL, x, top + 0.7, z, 3, 1.4, 3, 0, P.sandT);
    put(O, DOME, x, top + 1.4, z, 3, 2.6, 3, 0, P.sand2, P.sandT);
    put(Lt, CONE, x, top + 4.5, z, 0.25, 0.8, 0.25, 0, L.gold);
  }
  // rooftop dining patio on the lake-facing arcade roof: tables, parasols, string lights
  const W = side(x0, z0, 0, 1, -1, 0, -PI / 2, z1 - z0);
  const ry = FL + 5.2;
  for (let u = 7; u < 51; u += mobile ? 6 : 4) {
    if (Math.abs(u - 41) < 4) continue;
    W.geo(O, CYL, u, -2.2, ry + 1.15, 0.05, 2.3, 0.05, P.metalD);
    W.geo(O, CONE, u, -2.2, ry + 2.5, 1.5, 0.6, 1.5, P.parasol, P.cream);
    W.geo(O, CYL, u, -2.2, ry + 0.74, 0.55, 0.06, 0.55, P.cream);
    W.geo(Lt, CYL, u, -2.2, ry + 0.85, 0.07, 0.14, 0.07, L.bulb);
    if (!mobile) for (const q of [-0.9, 0.9]) W.geo(O, BOX, u + q, -2.2, ry + 0.45, 0.45, 0.9, 0.45, P.wood);
  }
  for (let u = 6; u < 52; u += 0.9) W.box(Lt, u, -0.5, ry + 2.15 + 0.12 * Math.sin(u * 0.8), ry + 2.3 + 0.12 * Math.sin(u * 0.8), 0.14, 0.14, L.bulb);
}

// ---------------------------------------------------------------- water
// R26 WATER: metres from the lake edge (to SHORE_MAX), baked once on the CPU
// into a small single-channel map over the lake's bounding box. The water
// shader reads it for the depth change into the shallow promenade shelf and
// the broken lamp light along the edge. Generated in code, not an asset.
const SHORE_MAX = 16, SHORE_RES = 128;
function shoreMap(poly) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < poly.length; i += 2) {
    x0 = Math.min(x0, poly[i]); x1 = Math.max(x1, poly[i]);
    z0 = Math.min(z0, poly[i + 1]); z1 = Math.max(z1, poly[i + 1]);
  }
  const data = new Uint8Array(SHORE_RES * SHORE_RES * 4);
  for (let j = 0; j < SHORE_RES; j++)
    for (let i = 0; i < SHORE_RES; i++) {
      const x = x0 + ((i + 0.5) / SHORE_RES) * (x1 - x0), z = z0 + ((j + 0.5) / SHORE_RES) * (z1 - z0);
      const d = inPoly(x, z, poly) ? Math.min(1, edgeDist(x, z, poly) / SHORE_MAX) : 0;
      data[(j * SHORE_RES + i) * 4] = Math.round(d * 255);
      data[(j * SHORE_RES + i) * 4 + 3] = 255;
    }
  const tex = new T.DataTexture(data, SHORE_RES, SHORE_RES);
  tex.magFilter = tex.minFilter = T.LinearFilter;
  tex.needsUpdate = true;
  return { tex, box: new T.Vector4(x0, z0, 1 / (x1 - x0), 1 / (z1 - z0)) };
}

function waterMaterial(poly) {
  const NC = 10;
  const shore = shoreMap(poly);
  const u = T.UniformsUtils.merge([T.UniformsLib.fog]);
  Object.assign(u, {
    uTime: { value: 0 },
    uSkyLo: { value: rgb(1.0, 0.6, 0.42) },
    uSkyHi: { value: rgb(0.36, 0.32, 0.58) },
    uSunDir: { value: new T.Vector3(-1, 0.1, 0.12).normalize() },
    uSunCol: { value: rgb(1.0, 0.62, 0.32) },
    // R26 WATER: deeper turquoise in open water; a brighter sandy shelf
    uDeep: { value: rgb(0.004, 0.085, 0.13) },
    uShallow: { value: rgb(0.02, 0.33, 0.36) },
    uShelf: { value: rgb(0.06, 0.42, 0.39) },
    uShore: { value: shore.tex },
    uShoreBox: { value: shore.box },
    uGold: { value: rgb(1.0, 0.66, 0.3) },
    uCol: { value: [] },
    uColC: { value: [] },
  });
  // light columns mirrored in the lake: x, z, y0, y1 / rgb, half width
  const C = [
    [-83, -100, 2, 205, 1.0, 0.7, 0.42, 4.5, 0.55],
    [-83, -100, 140, 218, 1.0, 0.86, 0.62, 1.6, 0.6],
    [50, -83, 0.5, 13, 1.0, 0.76, 0.45, 7, 0.35],
    [89, -83, 0.5, 13, 1.0, 0.8, 0.5, 9, 0.4],
    [128, -83, 3.5, 13, 1.0, 0.76, 0.45, 7, 0.35],
    [100, 45, 3, 14, 1.0, 0.66, 0.34, 5, 0.45],
    [100, 70, 3, 14, 1.0, 0.66, 0.34, 6, 0.45],
    [-97, 78, 0, 30, 0.95, 0.82, 0.66, 10, 0.35],
    [-40, -150, 0, 70, 0.9, 0.7, 0.5, 6, 0.25],
    [40, 140, 0, 60, 0.9, 0.7, 0.5, 6, 0.2],
  ];
  for (const c of C) {
    u.uCol.value.push(new T.Vector4(c[0], c[1], c[2], c[3]));
    u.uColC.value.push(new T.Vector4(c[4] * c[8], c[5] * c[8], c[6] * c[8], c[7]));
  }
  return new T.ShaderMaterial({
    uniforms: u,
    fog: true,
    side: T.DoubleSide,
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #define NC ${NC}
      #include <common>
      #include <fog_pars_fragment>
      uniform float uTime;
      uniform vec3 uSkyLo, uSkyHi, uSunDir, uSunCol, uDeep, uShallow, uGold, uShelf;
      uniform sampler2D uShore;
      uniform vec4 uShoreBox;
      uniform vec4 uCol[NC];
      uniform vec4 uColC[NC];
      varying vec3 vW;
      float hs(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hs(i), hs(i + vec2(1, 0)), f.x), mix(hs(i + vec2(0, 1)), hs(i + vec2(1, 1)), f.x), f.y);
      }
      vec2 slope(vec2 p, float t) {
        vec2 g = vec2(0.0);
        g += vec2(0.8, 0.3) * cos(dot(p, vec2(0.8, 0.3)) * 0.9 + t * 1.3) * 0.045;
        g += vec2(-0.4, 0.9) * cos(dot(p, vec2(-0.4, 0.9)) * 1.7 + t * 1.9) * 0.03;
        g += vec2(0.2, -1.0) * cos(dot(p, vec2(0.2, -1.0)) * 3.3 + t * 2.7) * 0.018;
        vec2 q = p * 0.9 + vec2(t * 0.3, t * 0.21);
        float n0 = vn(q), nx = vn(q + vec2(0.3, 0.0)), nz = vn(q + vec2(0.0, 0.3));
        g += vec2(nx - n0, nz - n0) * 0.16;
        // fine ripple sheen
        g += vec2(0.6, -0.8) * cos(dot(p, vec2(0.6, -0.8)) * 7.3 + t * 4.1) * 0.012;
        g += vec2(-0.9, -0.45) * cos(dot(p, vec2(-0.9, -0.45)) * 11.0 + t * 5.3) * 0.008;
        return g;
      }
      void main() {
        vec3 toC = cameraPosition - vW;
        float dist = length(toC);
        vec3 V = toC / dist;
        vec2 p = vW.xz;
        vec2 g = slope(p, uTime) * mix(1.0, 0.3, smoothstep(50.0, 320.0, dist));
        // R26 WATER: metres to the edge, and finer cross ripples close to the
        // camera only (they would alias further out)
        float sh = texture2D(uShore, (p - uShoreBox.xy) * uShoreBox.zw).r * ${SHORE_MAX.toFixed(1)};
        float deepK = smoothstep(1.0, 13.0, sh);
        float close = 1.0 - smoothstep(12.0, 70.0, dist);
        g += (vec2(0.95, 0.3) * cos(dot(p, vec2(0.95, 0.3)) * 17.0 + uTime * 6.4)
            + vec2(-0.35, 0.94) * cos(dot(p, vec2(-0.35, 0.94)) * 23.0 - uTime * 7.3) * 0.7) * 0.006 * close;
        // the shelf water lifts and slaps against the quay
        g *= mix(1.25, 1.0, deepK);
        vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
        float cosv = max(dot(N, V), 0.0);
        float fres = 0.025 + 0.975 * pow(1.0 - cosv, 5.0);
        vec3 R = reflect(-V, N); R.y = abs(R.y);
        vec3 sky = mix(uSkyLo, uSkyHi, smoothstep(0.0, 0.45, R.y));
        sky += uSunCol * pow(max(dot(normalize(vec3(R.x, R.y * 0.6, R.z)), uSunDir), 0.0), 6.0) * 0.35;
        // turquoise body with slow caustic shimmer
        float ca = vn(p * 0.45 + vec2(uTime * 0.2, -uTime * 0.13)) * vn(p * 0.31 - vec2(uTime * 0.11, uTime * 0.17));
        vec3 body = mix(uShallow, uDeep, smoothstep(0.15, 0.95, cosv));
        // R26 WATER: depth change into the shallow promenade shelf, with
        // stronger caustics over the pale floor there
        body = mix(uShelf, body, deepK) * (0.72 + mix(0.62, 0.42, deepK) * ca);
        // DC50 SPRAY: the grazing far water mirrored a flat bright sky and
        // washed out; dim the far reflection so the lights and gold carry it
        float far = smoothstep(70.0, 320.0, dist);
        vec3 col = mix(body * mix(1.0, 0.7, far), sky * vec3(0.86, 0.9, 1.0) * mix(1.0, 0.52, far), fres * 0.8);
        // sun glitter path
        float sd = max(dot(R, uSunDir), 0.0);
        col += uSunCol * (pow(sd, 420.0) * 7.0 + pow(sd, 30.0) * 0.22);
        // gold planar streaks: long ripples stretched along the sun bearing
        vec2 sxz = normalize(uSunDir.xz), pr = vec2(-sxz.y, sxz.x);
        float st = vn(vec2(dot(p, pr) * 0.22, dot(p, sxz) * 3.1 + uTime * 0.55));
        st *= vn(vec2(dot(p, pr) * 0.6 + 13.0, dot(p, sxz) * 1.4 - uTime * 0.35));
        float near = 1.0 - smoothstep(60.0, 260.0, dist);
        // DC50 SPRAY: stronger gold streaks that reach the far water too
        float gnear = 1.0 - 0.6 * smoothstep(120.0, 420.0, dist);
        col += uGold * pow(st, 2.6) * (0.28 + 1.2 * pow(sd, 5.0)) * (0.4 + 0.6 * fres) * gnear;
        // fine sheen on the ripple crests
        col += vec3(0.85, 0.95, 1.0) * pow(1.0 - cosv, 3.0) * 0.06 * near;
        // R26 WATER: lamp light from the promenade broken into gold dashes
        // across the line of sight, strongest in the band along the edge
        vec2 vh = normalize(V.xz + vec2(1e-4));
        float brk = smoothstep(0.3, 0.72, vn(vec2(dot(p, vh) * 1.1 + uTime * 0.5, dot(p, vec2(-vh.y, vh.x)) * 0.3)));
        col += uGold * (1.0 - smoothstep(0.5, 8.0, sh)) * brk * (0.1 + 0.45 * fres) * gnear;
        // a wet lapping line right at the coping
        col += vec3(0.42, 0.5, 0.46) * (1.0 - smoothstep(0.0, 0.45, sh + 0.12 * sin(uTime * 1.4 + dot(p, vec2(0.7, 0.4))))) * 0.12 * near;
        // mirrored light columns (towers, lit facades)
        float mk = (0.3 + 0.7 * fres) * (0.55 + 0.9 * brk);
        float rl = length(R.xz) + 1e-4;
        vec2 rd = R.xz / rl;
        for (int i = 0; i < NC; i++) {
          vec4 c = uCol[i];
          vec2 d = c.xy - p;
          float dl = length(d) + 1e-3;
          float az = dot(rd, d / dl);
          if (az <= 0.0) continue;
          float lat = dl * sqrt(max(0.0, 1.0 - az * az));
          float hy = vW.y + R.y / rl * dl * az;
          float inY = smoothstep(c.z - 2.0, c.z + 1.0, hy) * (1.0 - smoothstep(c.w - 3.0, c.w + 3.0, hy));
          float wd = uColC[i].w * (1.0 + dl * 0.004);
          col += uColC[i].rgb * exp(-lat * lat / (wd * wd)) * inY * mk;
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

function waterMesh(poly) {
  const pts = [];
  for (let i = 0; i < poly.length; i += 2) pts.push(new T.Vector2(poly[i], poly[i + 1]));
  const tris = T.ShapeUtils.triangulateShape(pts, []);
  const pos = [];
  for (const t of tris) for (const k of t) pos.push(pts[k].x, WATER_Y, pts[k].y);
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.computeBoundingSphere();
  return g;
}

// ---------------------------------------------------------------- fountain
const CHOREO = /* glsl */ `
  uniform float uTime, uIntro;
  float fh1(float n) { return fract(sin(n) * 43758.5453); }
  float prog(float k, float u, float g, float s, float t, float lt) {
    if (k < 0.5) return 1.0 + 0.5 * sin(t * 2.0 + u * 25.0 + s * 6.0);
    if (k < 1.5) { float w = max(0.0, sin(u * 18.85 - t * 2.6 + g * 1.7)); return 3.0 + 21.0 * w * w; }
    if (k < 2.5) { float b = fract(t * 0.75 + g * 0.25); return 3.0 + 27.0 * exp(-b * 3.5); }
    if (k < 3.5) { float a = smoothstep(0.3, 0.7, abs(fract(u * 4.0 + floor(t * 1.3) * 0.5 + g * 0.25) * 2.0 - 1.0)); return 3.0 + 22.0 * a; }
    if (k < 4.5) return 3.0 + 31.0 * smoothstep(0.0, 7.0, lt) * (0.65 + 0.35 * sin(u * 31.4 + t * 4.0));
    if (k < 5.5) {
      float ph = fract(t * 0.9);
      float on = step(0.78, fh1(floor(t * 0.9) * 1.7 + s * 91.0));
      return 2.0 + 44.0 * on * sin(ph * 3.14159);
    }
    if (k < 6.5) { float r = abs(u - 0.5) * 2.0 - fract(t * 0.45) * 1.4 + 0.2; return 3.0 + 25.0 * exp(-r * r * 40.0) + 2.0 * g; }
    float st = floor(u * 9.0), ph2 = fract(t * 0.5 + st / 9.0 * (g < 0.5 ? 1.0 : -1.0));
    return 3.0 + 18.0 * smoothstep(0.0, 0.25, ph2) * (1.0 - smoothstep(0.55, 0.85, ph2)) * (0.7 + 0.3 * fract(st * 0.37));
  }
  // groups: 0 main curve, 1.0-1.4 the five circles, 2 south curve, 3 central plume
  float gsc(float g) { return g < 0.5 ? 1.0 : (g < 1.5 ? 0.82 - (g - 1.0) * 0.5 : 0.66); }
  // the super-shooter: first burst a second in, then every 18 s
  float plumeEnv() {
    float pt = mod(uTime - 1.2, 18.0);
    return smoothstep(0.0, 1.1, pt) * (1.0 - smoothstep(3.8, 6.4, pt));
  }
  // DC50 SPRAY: the intro tableau. uIntro is 1 for the first seconds after
  // cueIntro(): a tall grouped fan along the main curve (highest mid-lake),
  // the big circle up as a crown and the plume at full height.
  float introH(vec3 j) {
    float wob = 0.93 + 0.07 * sin(uTime * 2.3 + j.x * 12.0 + j.z * 5.0);
    if (j.y > 2.5) return 56.0 * (1.0 - 0.22 * j.x) * wob;
    if (j.y < 0.5) { float c = 1.0 - abs(j.x - 0.5) * 2.0; return (9.0 + 25.0 * c * c) * wob; }
    if (j.y < 1.05) return 19.0 * wob;
    if (j.y < 1.5) return 9.0 * wob;
    return (5.0 + 8.0 * (1.0 - abs(j.x - 0.5) * 2.0)) * wob;
  }
  float jetH(vec3 j) {
    float h;
    if (j.y > 2.5) h = 1.2 + 60.0 * plumeEnv() * (1.0 - 0.28 * j.x) * (0.9 + 0.1 * sin(uTime * 3.0 + j.z * 6.0));
    else {
      float c = mod(uTime, 64.0), k = floor(c / 8.0), lt = c - k * 8.0;
      float a = prog(k, j.x, j.y, j.z, uTime, lt);
      float b = prog(mod(k + 1.0, 8.0), j.x, j.y, j.z, uTime, lt - 8.0);
      h = mix(a, b, smoothstep(7.0, 8.0, lt)) * gsc(j.y);
    }
    return mix(h, max(h, introH(j)), uIntro);
  }
  float arcK(float k) { return k > 0.5 && k < 1.5 ? 1.0 : (k > 3.5 && k < 4.5 ? 0.85 : (k > 1.5 && k < 2.5 ? 0.45 : (k > 5.5 && k < 6.5 ? 0.7 : 0.12))); }
  float arcAmp() {
    float c = mod(uTime, 64.0), k = floor(c / 8.0), lt = c - k * 8.0;
    return max(mix(arcK(k), arcK(mod(k + 1.0, 8.0)), smoothstep(7.0, 8.0, lt)), 0.9 * uIntro);
  }
  // warm white base light; some programs lean pale gold or amber per group
  vec3 jetTint(float g, float s) {
    vec3 warm = vec3(1.0, 0.9, 0.76);
    if (g > 2.5) return warm;
    float c = mod(uTime, 64.0), k = floor(c / 8.0);
    float w = fract(sin(k * 12.9 + floor(g + 0.5) * 4.1) * 43758.5);
    vec3 amber = vec3(1.0, 0.7, 0.38);
    return mix(warm, amber, clamp(w * w * 0.7 + s * 0.12, 0.0, 0.75));
  }
`;

function fountainJets(poly, mobile) {
  const jets = [];
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const ok = (x, z) => inPoly(x, z, poly) && edgeDist(x, z, poly) > 5 &&
    !(x > BRIDGE.x0 - 10 && x < BRIDGE.x1 + 10 && z > BRIDGE.z0 - 8 && z < BRIDGE.z1 + 8);
  // closed loops sample n distinct points (u in [0,1)), open curves include both ends
  const line = (g, n, f, closed = false) => {
    const pts = [];
    const d = closed ? n : n - 1;
    for (let i = 0; i < n; i++) pts.push(f(i / d));
    pts.forEach(([x, z], i) => {
      if (!ok(x, z)) return;
      const ia = closed ? (i + n - 1) % n : Math.max(0, i - 1), ib = closed ? (i + 1) % n : Math.min(n - 1, i + 1);
      const [ax, az] = pts[ia], [bx2, bz] = pts[ib];
      const tl = Math.hypot(bx2 - ax, bz - az) || 1;
      jets.push({ x, z, u: i / d, g, s: rnd(), tx: (bx2 - ax) / tl, tz: (bz - az) / tl, i });
    });
  };
  // Layout after the Emaar description: two long curves and five circles of
  // different sizes, all in open water west of the bridge, curves facing the
  // Burj (north-west) and the souk promenade (south-east).
  line(0, mobile ? 34 : 56, (u) => [-52 + u * 142, -24 + 15 * Math.sin(PI * u)]);
  line(2, mobile ? 22 : 34, (u) => [-30 + u * 96, 40 + 5 * Math.sin(PI * u)]);
  const RINGS = [[18, 16, 13, 22, 34], [-30, 10, 8, 14, 20], [60, 14, 9.5, 16, 24], [-52, 4, 5, 10, 14], [86, 8, 5.5, 10, 14]];
  RINGS.forEach(([cx, cz, r, nm, nd], ci) =>
    line(1 + ci * 0.1, mobile ? nm : nd, (u) => [cx + r * Math.cos(u * 2 * PI), cz + r * Math.sin(u * 2 * PI)], true));
  // central super-shooter cluster in the big circle: one core and a tight ring
  jets.push({ x: 18, z: 16, u: 0, g: 3, s: rnd(), tx: 1, tz: 0, i: 0 });
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * 2 * PI;
    jets.push({ x: 18 + 1.8 * Math.cos(a), z: 16 + 1.8 * Math.sin(a), u: 1, g: 3, s: rnd(), tx: -Math.sin(a), tz: Math.cos(a), i: k + 1 });
  }
  return jets;
}

function buildFountain(poly, mobile, uniforms) {
  const jets = fountainJets(poly, mobile);
  const group = new T.Group();
  const big = new T.Sphere(new T.Vector3(40, 20, 0), 160);

  // ---- jets: tapered open columns, height from the choreography
  const tmpl = new T.CylinderGeometry(0.2, 0.5, 1, mobile ? 6 : 7, mobile ? 4 : 6, true).translate(0, 0.5, 0).toNonIndexed();
  const tp = tmpl.attributes.position;
  const jp = [], jb = [], jj = [];
  for (const j of jets) for (let i = 0; i < tp.count; i++) {
    jp.push(tp.getX(i), tp.getY(i), tp.getZ(i));
    jb.push(j.x, j.z);
    jj.push(j.u, j.g, j.s);
  }
  const jg = new T.BufferGeometry();
  jg.setAttribute("position", new T.Float32BufferAttribute(jp, 3));
  jg.setAttribute("aBase", new T.Float32BufferAttribute(jb, 2));
  jg.setAttribute("aJet", new T.Float32BufferAttribute(jj, 3));
  jg.boundingSphere = big;
  const jetMat = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: CHOREO + /* glsl */ `
      attribute vec2 aBase; attribute vec3 aJet;
      varying float vV, vH, vRim, vFog, vP;
      varying vec3 vTint;
      void main() {
        float h = jetH(aJet);
        vTint = jetTint(aJet.y, aJet.z);
        float v = position.y;
        vP = step(2.5, aJet.y);
        // DC50 SPRAY: a tall tapering pillar, a little wider with height
        // for body, a small crown at the top, never a bloom; it widens with
        // distance so it reads as a lit ribbon from the intro, not a hair
        float dC = distance(cameraPosition, vec3(aBase.x, ${WATER_Y.toFixed(2)}, aBase.y));
        float spread = (1.0 + vP * 0.5) * (1.0 + h * 0.022) * (1.0 - 0.35 * v + 0.9 * smoothstep(0.86, 1.0, v));
        spread *= 1.0 + 1.6 * smoothstep(50.0, 260.0, dC);
        // subtle wind sway, rooted at the water
        float sw = sin(uTime * 1.3 + aJet.z * 6.28 + v * 2.2) * v * v * (0.25 + h * 0.018);
        vec3 w = vec3(aBase.x + position.x * spread + sw, ${WATER_Y.toFixed(2)} + v * h, aBase.y + position.z * spread + 0.6 * sw);
        vec4 mv = viewMatrix * vec4(w, 1.0);
        vec3 nV = normalize(mat3(viewMatrix) * normalize(vec3(position.x, 0.0, position.z) + 1e-4));
        vRim = abs(dot(nV, normalize(-mv.xyz)));
        vV = v; vH = h; vFog = exp(-length(mv.xyz) * 0.0018);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying float vV, vH, vRim, vFog, vP;
      varying vec3 vTint;
      void main() {
        // fine rising streaks: subtle motion, not banding
        float streak = 0.78 + 0.22 * sin(vV * mix(50.0, 90.0, vP) - uTime * 14.0 + vRim * 7.0);
        // DC50 SPRAY: a lit body with a brighter edge, so the column reads as
        // one coherent warm-white pillar from far; fades out only near the top;
        // overlapping plume columns get less each so the cluster never saturates
        // R26 WATER: a slightly thinner body so the columns read as water, not
        // glowing tubes; the light goes to the foot and its mist instead
        float a = (0.12 + 0.3 * pow(vRim, 1.6)) * (1.0 - 0.6 * vV * vV) * smoothstep(0.7, 2.6, vH) * streak * vFog;
        // foot: a bright foam collar where the column leaves the water
        a += 0.32 * (1.0 - smoothstep(0.0, 0.07, vV)) * smoothstep(0.7, 3.0, vH) * vFog;
        // and a soft mist skirt above it, faint on the column's silhouette
        a += 0.14 * (1.0 - smoothstep(0.03, 0.22, vV)) * (1.0 - 0.5 * vRim) * smoothstep(0.7, 3.0, vH) * vFog;
        a *= mix(1.0, 0.55, vP);
        vec3 c = mix(vTint * vec3(1.0, 0.93, 0.84), vec3(1.0, 0.96, 0.88), smoothstep(0.3, 1.0, vV));
        gl_FragColor = vec4(c * 1.1, a);
      }`,
  });
  const jetMesh = new T.Mesh(jg, jetMat);
  jetMesh.renderOrder = 3;
  group.add(jetMesh);

  // ---- underwater lights: a glow pool round each nozzle, brighter with the jet
  const gp = [], gb = [], gj = [], gq = [];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
  for (const j of jets) for (const [a, b2] of corners) {
    gp.push(0, WATER_Y + 0.04, 0);
    gb.push(j.x, j.z);
    gj.push(j.u, j.g, j.s);
    gq.push(a, b2);
  }
  const gg = new T.BufferGeometry();
  gg.setAttribute("position", new T.Float32BufferAttribute(gp, 3));
  gg.setAttribute("aBase", new T.Float32BufferAttribute(gb, 2));
  gg.setAttribute("aJet", new T.Float32BufferAttribute(gj, 3));
  gg.setAttribute("aQ", new T.Float32BufferAttribute(gq, 2));
  gg.boundingSphere = big;
  const glowMat = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: CHOREO + /* glsl */ `
      attribute vec2 aBase; attribute vec3 aJet; attribute vec2 aQ;
      varying vec2 vQ, vW; varying float vI, vFog, vH; varying vec3 vTint;
      void main() {
        float h = jetH(aJet);
        float r = 2.6 + h * 0.2;
        // R26 WATER: the pool faces the camera and its near half stretches
        // toward it with the jet's height: the lit column's reflection
        vec2 cd = cameraPosition.xz - aBase;
        cd = length(cd) > 0.01 ? normalize(cd) : vec2(0.0, 1.0);
        vec2 sd = vec2(cd.y, -cd.x); // keeps the quad's winding
        float reach = aQ.y > 0.0 ? 1.0 + h * 0.12 : 1.0;
        vec2 o = sd * aQ.x * r + cd * aQ.y * r * reach;
        vec3 w = vec3(aBase.x + o.x, position.y, aBase.y + o.y);
        vH = h;
        vW = w.xz;
        // warm base light stays on as a dim pool even when the jet rests
        vQ = aQ; vI = (0.2 + 0.8 * smoothstep(1.0, 30.0, h)) * (aJet.y > 2.5 ? 0.5 : 1.0); vTint = jetTint(aJet.y, aJet.z);
        vec4 mv = viewMatrix * vec4(w, 1.0);
        vFog = exp(-length(mv.xyz) * 0.0018);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vQ, vW; varying float vI, vFog, vH; varying vec3 vTint;
      void main() {
        float d = length(vQ);
        // shimmering pool: ripple bands break the disc up like light on moving water
        float rip = 0.62 + 0.38 * sin(vW.x * 2.3 + uTime * 2.1) * sin(vW.y * 1.9 - uTime * 1.7 + vW.x * 0.6);
        float a = exp(-d * d * 3.0) * vI * vFog * rip;
        // R26 WATER: the column's reflection, a narrow streak broken into
        // dashes, and rings of disturbed water round the foot while it runs
        float run = smoothstep(2.0, 12.0, vH);
        float dash = 0.35 + 0.65 * smoothstep(0.2, 0.8, sin(vQ.y * 13.0 - uTime * 3.0) * 0.5 + 0.5);
        a += exp(-vQ.x * vQ.x * 40.0) * step(0.0, vQ.y) * (1.0 - smoothstep(0.1, 1.0, vQ.y)) * dash * run * vFog * 0.55;
        a += (1.0 - smoothstep(0.0, 0.55, d)) * (0.5 + 0.5 * sin(d * 26.0 - uTime * 6.0)) * run * vFog * 0.25;
        gl_FragColor = vec4(vTint * 1.3, a * 0.7);
      }`,
  });
  const glow = new T.Mesh(gg, glowMat);
  glow.renderOrder = 2;
  group.add(glow);

  // ---- spray crowns and swaying arcs as points
  const pp = [], pb = [], pj = [], pa = [];
  const K = mobile ? 6 : 12;
  for (const j of jets) for (let k = 0; k < (j.g === 3 ? K * 4 : K); k++) {
    pp.push(0, 0, 0); pb.push(j.x, j.z); pj.push(j.u, j.g, j.s);
    pa.push(0, Math.random(), Math.random(), Math.random());
  }
  // swaying arcs from every other nozzle of both curves, crossing in pairs;
  // the stream must land in open water
  const KA = mobile ? 16 : 28, REACH = 13.5;
  for (const j of jets) {
    if ((j.g !== 0 && j.g !== 2) || j.i % 2) continue;
    const sgn = (j.i / 2) % 2 ? 1 : -1;
    const nx = -j.tz * sgn + j.tx * 0.45 * sgn, nz = j.tx * sgn + j.tz * 0.45 * sgn;
    const nl = Math.hypot(nx, nz);
    if (!inPoly(j.x + (nx / nl) * REACH, j.z + (nz / nl) * REACH, poly)) continue;
    const ang = Math.atan2(nz, nx), sp = 0.5;
    for (let k = 0; k < KA; k++) {
      pp.push(0, 0, 0); pb.push(j.x, j.z); pj.push(j.u, j.g, j.s);
      pa.push(1, k / KA, ang, sp);
    }
  }
  const pg = new T.BufferGeometry();
  pg.setAttribute("position", new T.Float32BufferAttribute(pp, 3));
  pg.setAttribute("aBase", new T.Float32BufferAttribute(pb, 2));
  pg.setAttribute("aJet", new T.Float32BufferAttribute(pj, 3));
  pg.setAttribute("aP", new T.Float32BufferAttribute(pa, 4));
  pg.boundingSphere = big;
  const sprayMat = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: CHOREO + /* glsl */ `
      uniform float uPx;
      attribute vec2 aBase; attribute vec3 aJet; attribute vec4 aP;
      varying float vA; varying vec3 vTint;
      void main() {
        vTint = jetTint(aJet.y, aJet.z);
        vec3 w; float size, a;
        float W = ${WATER_Y.toFixed(2)};
        if (aP.x < 0.5) {
          float h = jetH(aJet);
          float pl = step(2.5, aJet.y);
          float f = fract(uTime * mix(0.7, 0.35, pl) + aP.y);
          float ang = aP.z * 6.2832 + aJet.z * 3.0;
          // plume: a wide drifting veil of fine mist that falls slowly from the crown
          // DC50 SPRAY: fine droplets hugging the crown, small and faint so
          // the lit columns carry the shape, not cotton-ball puffs
          float rad = (0.2 + f * (0.7 + h * mix(0.04, 0.08, pl))) * (0.6 + aP.w * 0.7);
          float fall = mix(0.5, 0.85, pl);
          w = vec3(aBase.x + cos(ang) * rad + pl * f * 1.5, W + h * (1.0 - fall * f * f) + 0.4, aBase.y + sin(ang) * rad);
          size = (0.35 + f * 0.7 + h * 0.012) * (1.0 + pl * 0.5);
          a = (1.0 - f) * smoothstep(1.5, 5.0, h) * mix(0.3, 0.12, pl);
        } else {
          float amp = arcAmp();
          // one slow wave runs along each curve, so neighbouring arcs sway together
          float sway = 0.42 * sin(uTime * 1.1 - aJet.x * 9.42 + aJet.y * 1.3);
          float ang = aP.z + sway;
          float s = fract(uTime * 0.5 + aP.y);
          float L = 6.0 + amp * 7.0, apex = 1.2 + amp * 9.0;
          w = vec3(aBase.x + cos(ang) * L * s, W + 0.3 + 4.0 * apex * s * (1.0 - s), aBase.y + sin(ang) * L * s);
          size = ${mobile ? "1.7" : "1.1"} + 0.5 * s;
          a = amp * 0.42 * (1.0 - smoothstep(0.85, 1.0, s)) * (0.6 + 0.4 * sin(s * 3.14159));
        }
        vec4 mv = viewMatrix * vec4(w, 1.0);
        vA = a * exp(-length(mv.xyz) * 0.0018);
        gl_PointSize = clamp(size * uPx / max(1.0, -mv.z), 1.0, 14.0);
        vA *= smoothstep(6.0, 22.0, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vA; varying vec3 vTint;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.15, d) * vA;
        gl_FragColor = vec4(mix(vTint, vec3(1.0, 0.96, 0.9), 0.45) * 1.1, a);
      }`,
  });
  const spray = new T.Points(pg, sprayMat);
  spray.renderOrder = 4;
  group.add(spray);

  for (const o of group.children) o.frustumCulled = true;
  return { group, jets: jets.length, points: pp.length / 3 };
}

// ---------------------------------------------------------------- far LOD
// Silhouette proxies drawn when the camera is far: same massing, rooflines,
// green seam, domes and glowing shop and window bands, a few hundred boxes.
function mallFar(O, Lt, mobile) {
  const { x0, x1, z0, z1 } = MALL;
  bx(O, x0, -0.5, z0, x1, 13.2, z1, P.stone2, P.stone);
  bx(O, x0 + 6, 13.2, z0 + 6, x1 - 6, 21, z1 - 6, P.stone, P.stoneT);
  const sides = [
    side(x0, z1, 1, 0, 0, 1, 0, x1 - x0), side(x0, z0, 1, 0, 0, -1, PI, x1 - x0),
    side(x0, z0, 0, 1, -1, 0, -PI / 2, z1 - z0), side(x1, z0, 0, 1, 1, 0, PI / 2, z1 - z0),
  ];
  for (const S of sides) {
    const bay = 6, n = Math.floor(S.len / bay), u0 = (S.len - n * bay) / 2;
    // continuous shop glow and dark glass bands, pilasters on the bay rhythm
    S.box(Lt, S.len / 2, 0.03, 0.4, 3.7, S.len - 1, 0.06, L.shopLo, L.shopHi);
    S.box(Lt, S.len / 2, 0.03, 3.7, 4.7, S.len - 1, 0.06, L.dgLo, L.dgHi);
    S.box(Lt, S.len / 2, 0.03, 6.2, 11.6, S.len - 1, 0.06, L.dgMid, L.glassHi);
    for (let i = 0; i <= n; i += 2) S.box(O, u0 + i * bay, 0.35, -0.3, 13.2, 1.1, 0.7, P.stone2, P.stoneT);
    S.box(O, S.len / 2, 0.5, 4.7, 5.3, S.len, 1.0, P.bronze);
  }
  for (const [a, b2, c, d] of [[x0, z0, x1, z0 + 0.5], [x0, z1 - 0.5, x1, z1], [x0, z0 + 0.5, x0 + 0.5, z1 - 0.5], [x1 - 0.5, z0 + 0.5, x1, z1 - 0.5]]) {
    bx(O, a, 13.2, b2, c, 15.0, d, P.stoneT);
    bx(Lt, a, 15.0, b2, c, 15.14, d, L.green);
  }
  const up = [
    side(x0 + 6, z1 - 6, 1, 0, 0, 1, 0, x1 - x0 - 12), side(x0 + 6, z0 + 6, 1, 0, 0, -1, PI, x1 - x0 - 12),
    side(x0 + 6, z0 + 6, 0, 1, -1, 0, -PI / 2, z1 - z0 - 12), side(x1 - 6, z0 + 6, 0, 1, 1, 0, PI / 2, z1 - z0 - 12),
  ];
  for (const S of up) for (let u = 3; u < S.len - 2; u += 8) S.box(Lt, u, 0.04, 15, 19.6, 1.2, 0.08, L.glassLo, L.glassHi);
  appleFront(O, Lt, up[0], mobile ? 3 : 5, 7, false);
  bx(O, x0 + 6, 21, z0 + 6, x1 - 6, 21.3, z1 - 6, P.roof3, P.roof2);
  const vz = (z0 + z1) / 2;
  barrel(Lt, 54, 124, 21.4, vz, 5, 6, L.glassLo, L.skyHi);
  for (const [x, z, r] of [[50, -96, 4.5], [50, -127, 4.5], [128, -96, 4.5], [128, -127, 4.5]]) {
    put(O, CYL, x, 22.55, z, r, 2.8, r, 0, P.stone, P.stoneT);
    put(O, DOME, x, 24.1, z, r, r * 0.42, r, 0, P.roof1, P.metal);
  }
  for (const z of [-97, -126]) put(Lt, DOME, 89, 21.3, z, 6, 3.6, 6, 0, L.glassLo, L.skyHi);
}

function soukFar(O, Lt) {
  const { x0, x1, z0, z1, fl: FL } = SOUK;
  // arcade podium with glowing arches band on all four sides
  bx(O, x0, -0.6, z0, x1, FL + 5.4, z1, P.sand, P.sandT);
  for (const S of [
    side(x0, z0, 1, 0, 0, -1, PI, x1 - x0), side(x0, z1, 1, 0, 0, 1, 0, x1 - x0),
    side(x0, z0, 0, 1, -1, 0, -PI / 2, z1 - z0), side(x1, z0, 0, 1, 1, 0, PI / 2, z1 - z0),
  ]) {
    for (let m = 2.4; m < S.len - 1.5; m += 3.6) {
      const [px, pz] = S.at(m, 1);
      S.geo(Lt, ARCH_FILL, m, 0.03, Math.max(FL, gy(px, pz)), 2.6, 3.6, 1, L.portLo, L.portHi);
    }
    S.box(O, S.len / 2, 0.3, FL + 5.0, FL + 5.6, S.len, 0.8, P.sandT);
  }
  const cx0 = x0 + 4, cx1 = x1 - 4, cz0 = z0 + 4, cz1 = z1 - 4, NX = 4, NZ = 5;
  const cw = (cx1 - cx0) / NX, cd = (cz1 - cz0) / NZ;
  const H = (i, k) => [7.5, 10.5, 13.5][Math.floor(hash(i * 7 + k * 3) * 3)];
  for (let i = 0; i < NX; i++) for (let k = 0; k < NZ; k++) {
    const ax = cx0 + i * cw, az = cz0 + k * cd, top = FL + H(i, k);
    bx(O, ax, FL + 5.4, az, ax + cw, top, az + cd, [P.sand, P.sand2, P.sandD][(i + k * 2) % 3], P.sandT);
    bx(O, ax - 0.1, top, az - 0.1, ax + cw + 0.1, top + 0.8, az + cd + 0.1, P.sandT);
    // one warm window row per exposed outer face
    if (i === 0) put(Lt, BOX, ax - 0.02, top - 2.6, az + cd / 2, 0.06, 1.8, cd - 2.4, 0, L.win, L.winD);
    if (i === NX - 1) put(Lt, BOX, ax + cw + 0.02, top - 2.6, az + cd / 2, 0.06, 1.8, cd - 2.4, 0, L.win, L.winD);
    if (k === 0) put(Lt, BOX, ax + cw / 2, top - 2.6, az - 0.02, cw - 2.4, 1.8, 0.06, 0, L.win, L.winD);
    if (k === NZ - 1) put(Lt, BOX, ax + cw / 2, top - 2.6, az + cd + 0.02, cw - 2.4, 1.8, 0.06, 0, L.win, L.winD);
  }
  for (const [i, k] of [[0, 1], [1, 4], [3, 3], [2, 0]]) {
    const x = cx0 + (i + 0.5) * cw, z = cz0 + (k + 0.5) * cd, top = FL + H(i, k);
    bx(O, x - 1.4, top, z - 1.4, x + 1.4, top + 6.9, z + 1.4, P.sand2, P.sandT);
    put(Lt, BOX, x, top + 4.4, z, 2.9, 2.2, 2.9, 0, L.lantD);
  }
  for (const [i, k] of [[1, 2], [2, 3]]) {
    const x = cx0 + (i + 0.5) * cw, z = cz0 + (k + 0.5) * cd, top = FL + H(i, k);
    put(O, DOME, x, top + 0.8, z, 3, 3.2, 3, 0, P.sand2, P.sandT);
  }
}

// ---------------------------------------------------------------- build
export function buildLake(scene, mobile = false) {
  const poly = Array.isArray(LAKE_RAW) && LAKE_RAW.length >= 6 ? LAKE_RAW : LAKE_FALLBACK;
  const group = new T.Group();
  group.name = "dubai-lake";

  const water = new T.Mesh(waterMesh(poly), waterMaterial(poly));
  water.renderOrder = 1;
  group.add(water);

  // Segments in both batches: basin | mall near | souk near | mall far | souk far.
  // One index buffer per batch picks near or far ranges, so LOD swaps cost no
  // extra draw calls and the index upload only happens on a switch.
  const O = batch(), Lt = batch();
  const marks = [];
  const mark = () => marks.push([O.p.length / 3, Lt.p.length / 3]);
  mark();
  buildBasin(O, Lt, poly); mark();
  buildMall(O, Lt, mobile); mark();
  buildSouk(O, Lt, mobile); mark();
  mallFar(O, Lt, mobile); mark();
  soukFar(O, Lt); mark();
  const opaque = finish(O, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.04 }));
  opaque.castShadow = !mobile;
  opaque.receiveShadow = true;
  const lit = finish(Lt, new T.MeshBasicMaterial({ vertexColors: true, color: new T.Color(1.15, 1.15, 1.15) }));
  group.add(opaque, lit);
  const seg = (k, s) => [marks[s][k], marks[s + 1][k]];
  for (const [k, mesh] of [[0, opaque], [1, lit]]) {
    const n = mesh.geometry.attributes.position.count;
    mesh.geometry.setIndex(new T.BufferAttribute(new Uint32Array(n), 1));
    mesh.userData.seg = (s) => seg(k, s);
  }
  const lodState = { mall: null, souk: null };
  const setLod = (mallNear, soukNear) => {
    if (lodState.mall === mallNear && lodState.souk === soukNear) return;
    lodState.mall = mallNear; lodState.souk = soukNear;
    const pick = [0, mallNear ? 1 : 3, soukNear ? 2 : 4];
    for (const mesh of [opaque, lit]) {
      const idx = mesh.geometry.index, a = idx.array;
      let c = 0;
      for (const s of pick) { const [i0, i1] = mesh.userData.seg(s); for (let i = i0; i < i1; i++) a[c++] = i; }
      mesh.geometry.setDrawRange(0, c);
      idx.clearUpdateRanges();
      idx.addUpdateRange(0, c);
      idx.needsUpdate = true;
    }
  };
  // camera xz distance to a rectangle, with hysteresis around the switch radius
  const rectD = (R, x, z) => Math.hypot(Math.max(R.x0 - x, 0, x - R.x1), Math.max(R.z0 - z, 0, z - R.z1));
  const NEAR = mobile ? 70 : 105, HYST = 10;
  setLod(false, false);

  const uniforms = { uTime: { value: 0 }, uIntro: { value: 0 }, uPx: { value: 600 } };
  // DC50 SPRAY: the fountain runs on its own clock, offset from the game
  // clock. cueIntro() (called by the Dubai intro shot, and once on the first
  // update as a fallback) re-aligns it so the intro opens at U0: the plume
  // already rising (plumeEnv phase 0.6 s) inside the high "rising wall"
  // program, plus the uIntro fan tableau for the first INTRO_HOLD seconds,
  // however long the player sat in the lobby.
  const U0 = 37.8, INTRO_HOLD = 3.2, INTRO_FADE = 1.6;
  let clockOff = 0, cueAt = null, cuePending = true;
  const fountain = buildFountain(poly, mobile, uniforms);
  group.add(fountain.group);

  scene.add(group);

  const stats = {
    jets: fountain.jets,
    points: fountain.points,
    opaqueTris: O.p.length / 9,
    litTris: Lt.p.length / 9,
    drawCalls: 6,
    lodVerts: () => opaque.geometry.drawRange.count + lit.geometry.drawRange.count,
  };

  return {
    group,
    stats,
    /** Restart the fountain show for the intro: grouped fan and plume up now. */
    cueIntro() {
      cuePending = true;
    },
    update(dt, time, camera) {
      const raw = Number.isFinite(time) ? time : (uniforms.uTime.value - clockOff + (dt || 0));
      if (cuePending) {
        cuePending = false;
        clockOff = U0 - raw;
        cueAt = raw;
      }
      const t = raw + clockOff;
      uniforms.uTime.value = t;
      const since = cueAt === null ? Infinity : raw - cueAt;
      uniforms.uIntro.value = since < INTRO_HOLD + INTRO_FADE
        ? 1 - T.MathUtils.smoothstep(since, INTRO_HOLD, INTRO_HOLD + INTRO_FADE)
        : 0;
      water.material.uniforms.uTime.value = t;
      if (camera) {
        const { x, y, z } = camera.position;
        // high aerial views see both buildings small; vertical distance counts too
        const near = (R, was) => Math.hypot(rectD(R, x, z), Math.max(0, y - 30) * 0.6) < NEAR + (was ? HYST : -HYST);
        setLod(near(MALL, lodState.mall), near(SOUK, lodState.souk));
      }
      if (typeof window !== "undefined") {
        const fov = camera && camera.isPerspectiveCamera ? camera.fov : 55;
        const px = window.innerHeight * Math.min(window.devicePixelRatio || 1, 2);
        uniforms.uPx.value = (px * 0.5) / Math.tan((fov * PI) / 360);
      }
    },
  };
}
