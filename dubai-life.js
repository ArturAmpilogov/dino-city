// Dubai DC43 LIFE: the pedestrian life of Downtown Dubai (?map=dubai only).
//
// Fills the plazas and streets around Burj Lake with original procedural
// street life:
//   - lit date palms in round granite planters, uplit at the base, along both
//     sidewalks of the boulevard loop, the lake promenade and the central spine;
//   - cafe patios (timber decks, square cream parasols, tables, chairs, table
//     lanterns), kiosks (karak tea, dates, gelato, flowers) with lit counters;
//   - granite planters with bougainvillea, benches, bronze lamp posts;
//   - polished geometric mosaic medallions and runners on the plazas;
//   - bilingual Arabic/English wayfinding totems (Burj Khalifa, The Dubai Mall,
//     Souk Al Bahar, Dubai Opera, The Dubai Fountain, Metro, Taxi);
//   - promenading and waiting pedestrians (kandura, abaya, visitors).
//
// Kept open: the lake and bridge, the landmark rectangles, the boulevard and
// spoke carriageways, a 7 m circle around the spawn (-137, 62) and the central
// spine sightline (x -4..4). Zones are listed in /tmp/d43/life.txt.
//
// Cost: merged batches (lit, glow, additive pools, sign atlas, mosaic, and
// since DC44 the furniture atlas as lit cutout "deco" and self-lit "shine")
// binned into ground tiles (56 m on phones with no fine tier, 48 m + fine tier
// on desktop) and distance/frustum culled, plus three instanced pedestrian
// meshes packed per frame. Measured chase views: phone 11-15 calls, 13-44k
// indices; desktop 18-29 calls, 29-64k indices.
//
// buildLife(scene, mobile) returns { update(dt, time, camera), footprints, root }.
// DC46 PALMS: footprints include one prepared, trigger-only outline per palm
// ("tree-dubai-<x10>_<z10>") and kiosk ("dubai-kiosk-<x10>_<z10>") with
// kioskId and setSmashed(on); the rest are plain { x, z, r } pedestrian circles.

import * as T from "three";

import { prepare } from "./footprint.js";
import { FOOD_SPOTS } from "./food-spots.js";
import * as LAYOUT from "./dubai-layout.js";
import { BARK_M, PALM_COL, PALM_GEO, PALM_RECT, frondGeo, palmMaterials } from "./dubai-palms.js";

// ---- shared geometry contract -------------------------------------------
const LAKE_FALLBACK = [-72, -42, 60, -58, 103, -41, 148, -45, 149, 10, 105, 13, 78, 53, 27, 73, -14, 59, -69, 29];
const RECTS = [
  [-116, -50, -131, -69], // Burj Khalifa
  [-121, -74, 48, 108], // Dubai Opera
  [34, 144, -140, -83], // The Dubai Mall
  [100, 146, 29, 84], // Souk Al Bahar
];
const BRIDGE = [110, 128, -48, 16];
const SPAWN = { x: -137, z: 62 };
const LOOP = { hx: 172, hz: 164, r: 58, half: 11 };
const PLAY_RADIUS = 300;
// DC51 CLEAR: the shawarma cart's sightline (palm() skips these spots).
const FOOD = FOOD_SPOTS.dubai;
const CLEAR_R = 10;
const CLEAR_FRONT = 14; // reaches the spine palm at (9, 85)

function fallbackGround(x, z) {
  if (x >= BRIDGE[0] && x <= BRIDGE[1] && z >= BRIDGE[2] && z <= BRIDGE[3]) return 3;
  const dx = Math.max(95 - x, 0, x - 145);
  const dz = Math.max(-85 - z, 0, z - 38);
  const d = Math.max(dx, dz);
  if (d <= 0) return 3;
  return d < 15 ? 3 * (1 - d / 15) : 0;
}
const groundAt = typeof LAYOUT.groundAt === "function" ? LAYOUT.groundAt : fallbackGround;
const LAKE = Array.isArray(LAYOUT.lake) && LAYOUT.lake.length >= 6 ? LAYOUT.lake : LAKE_FALLBACK;

function inPoly(x, z, p) {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function distPoly(x, z, p) {
  let best = Infinity;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const ax = p[j], az = p[j + 1], bx = p[i], bz = p[i + 1];
    const vx = bx - ax, vz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
    best = Math.min(best, Math.hypot(x - ax - vx * t, z - az - vz * t));
  }
  return best;
}
// Signed distance to the boulevard centreline (rounded rectangle).
function loopSd(x, z) {
  const qx = Math.abs(x) - (LOOP.hx - LOOP.r);
  const qz = Math.abs(z) - (LOOP.hz - LOOP.r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - LOOP.r;
}
// Point on the boulevard loop offset by `off` (positive outward), t in 0..1.
function loopPoints(off, step) {
  const hx = LOOP.hx - LOOP.r, hz = LOOP.hz - LOOP.r, r = LOOP.r + off;
  const pts = [];
  const corner = (cx, cz, a0) => {
    const n = Math.max(4, Math.ceil(((Math.PI / 2) * r) / step));
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * (Math.PI / 2);
      pts.push(cx + Math.cos(a) * r, cz + Math.sin(a) * r);
    }
  };
  const line = (x0, z0, x1, z1) => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / step));
    for (let i = 0; i < n; i++) pts.push(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n);
  };
  line(hx + r, -hz, hx + r, hz);
  corner(hx, hz, 0);
  line(hx, hz + r, -hx, hz + r);
  corner(-hx, hz, Math.PI / 2);
  line(-hx - r, hz, -hx - r, -hz);
  corner(-hx, -hz, Math.PI);
  line(-hx, -hz - r, hx, -hz - r);
  corner(hx, -hz, Math.PI * 1.5);
  return pts;
}
function onRoad(x, z, pad) {
  if (Math.abs(loopSd(x, z)) < LOOP.half + pad) return true;
  const spokeX = Math.abs(x) < LOOP.half + pad && Math.abs(z) > LOOP.hz - 20;
  const spokeZ = Math.abs(z) < LOOP.half + pad && Math.abs(x) > LOOP.hx - 20;
  return spokeX || spokeZ;
}
function inRect(x, z, r, m) {
  return x > r[0] - m && x < r[1] + m && z > r[2] - m && z < r[3] + m;
}

// WORLD's buildings, when dubai-layout.js is present and in the shared frame.
const BUILDINGS = (() => {
  const list = LAYOUT.dubaiMap?.buildings;
  if (!Array.isArray(list) || !list.length) return [];
  const out = [];
  for (const b of list) {
    const p = b?.p;
    if (!Array.isArray(p) || p.length < 6) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < p.length; i += 2) {
      x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]);
      z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]);
    }
    out.push({ p, box: [x0, x1, z0, z1] });
  }
  const local = out.filter((b) => Math.abs(b.box[0]) < 400 && Math.abs(b.box[2]) < 400).length;
  return local > out.length / 2 ? out : [];
})();
function inBuilding(x, z, m) {
  for (const b of BUILDINGS) {
    if (!inRect(x, z, b.box, m)) continue;
    if (inPoly(x, z, b.p) || distPoly(x, z, b.p) < m) return true;
  }
  return false;
}

// ---- merged-geometry batches ---------------------------------------------
const flat = (g) => (g.index ? g.toNonIndexed() : g);
const TPL = {
  box: flat(new T.BoxGeometry(1, 1, 1)),
  cyl6: flat(new T.CylinderGeometry(1, 1, 1, 6)),
  cyl10: flat(new T.CylinderGeometry(1, 1, 1, 10)),
  taper: flat(new T.CylinderGeometry(0.82, 1, 1, 7)),
  trunk: flat(new T.CylinderGeometry(0.85, 1, 1, 6, 1, true)),
  tub: flat(new T.CylinderGeometry(1, 1, 1, 10, 1, true)),
  // Frond: a shallow V of leaflets running along +z, tapering to the tip.
  frond: (() => {
    const g = new T.BufferGeometry();
    const v = [0, 0, 0, -0.5, 0.18, 0.35, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0.5, 0.18, 0.35];
    g.setAttribute("position", new T.Float32BufferAttribute(v, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(new Array(12).fill(0), 2));
    g.computeVertexNormals();
    return g;
  })(),
  cone4: flat(new T.ConeGeometry(1, 1, 4, 1).rotateY(Math.PI / 4)),
  blob: flat(new T.IcosahedronGeometry(1, 0)),
  disc: flat(new T.CircleGeometry(1, 20).rotateX(-Math.PI / 2)),
  plane: flat(new T.PlaneGeometry(1, 1)),
  bulb: flat(new T.OctahedronGeometry(1, 0)),
};
// Bulb halo: two crossed vertical discs, bright centre fading out (additive).
TPL.halo = (() => {
  const a = flat(new T.CircleGeometry(1, 6));
  const b = a.clone().rotateY(Math.PI / 2);
  const p = new Float32Array([...a.attributes.position.array, ...b.attributes.position.array]);
  const n = new Float32Array([...a.attributes.normal.array, ...b.attributes.normal.array]);
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(p, 3));
  g.setAttribute("normal", new T.BufferAttribute(n, 3));
  const s = new Float32Array(p.length / 3);
  for (let i = 0; i < s.length; i++) s[i] = Math.pow(Math.max(0, 1 - Math.hypot(p[i * 3], p[i * 3 + 1], p[i * 3 + 2])), 2);
  g.setAttribute("shade", new T.BufferAttribute(s, 1));
  return g;
})();
// Light pool: bright centre fading to black at the rim (additive).
TPL.pool = (() => {
  const g = flat(new T.CircleGeometry(1, 18).rotateX(-Math.PI / 2));
  const p = g.attributes.position;
  const s = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) s[i] = Math.pow(Math.max(0, 1 - Math.hypot(p.getX(i), p.getZ(i))), 1.6);
  g.setAttribute("shade", new T.BufferAttribute(s, 1));
  return g;
})();

const _m = new T.Matrix4(), _q = new T.Quaternion(), _e = new T.Euler(), _v = new T.Vector3(), _s = new T.Vector3();
const _n3 = new T.Matrix3();
function M(x, y, z, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) {
  _e.set(rx, ry, rz, "YXZ");
  return _m.compose(_v.set(x, y, z), _q.setFromEuler(_e), _s.set(sx, sy, sz));
}

// Life is binned into TILE m squares; each tile is its own mesh so three.js
// frustum-culls it, and update() hides tiles beyond a camera-height-aware range.
// Phones use coarser tiles and a wider fine tier (parts under 0.6 m).
let TILE = 32;
let FINE = 0.3;
// DC46 PALMS: while a breakable object (palm, kiosk) is being built, every
// part it adds is logged here as (bin, first vertex, vertex count), so a
// stomp can later collapse exactly those vertices inside the merged tiles.
let REC = null;

// DC46 PALMS: hide (on) or restore one breakable's parts. Hidden parts fold
// onto their first vertex (zero-area triangles draw nothing, cast no shadow);
// restored parts copy back from the bin's retained position array. When
// dubai-batch.js merged the tile, it left { attr, base } on the tile mesh:
// the merged position attribute and the tile's first vertex in it.
function smashParts(parts, on) {
  const spans = new Map();
  for (const { b, start, count } of parts) {
    const m = b.mesh;
    if (!m || !count) continue;
    const link = m.userData.batched;
    const attr = link?.attr ?? m.geometry.attributes.position;
    const arr = attr.array,
      src = b.p,
      s = start * 3,
      o = ((link?.base ?? 0) + start) * 3;
    if (on) {
      const x = src[s], y = src[s + 1], z = src[s + 2];
      for (let i = 0; i < count * 3; i += 3) {
        arr[o + i] = x;
        arr[o + i + 1] = y;
        arr[o + i + 2] = z;
      }
    } else for (let i = 0; i < count * 3; i++) arr[o + i] = src[s + i];
    let sp = spans.get(attr);
    if (!sp) spans.set(attr, (sp = []));
    sp.push(o, count * 3);
  }
  flushSpans(spans);
}
function flushSpans(spans) {
  for (const [attr, sp] of spans) {
    // Neighbouring parts of one object sit back to back in a bin: one range.
    let at = sp[0], len = sp[1];
    for (let i = 2; i <= sp.length; i += 2) {
      if (i < sp.length && sp[i] === at + len) { len += sp[i + 1]; continue; }
      attr.addUpdateRange(at, len);
      if (i < sp.length) { at = sp[i]; len = sp[i + 1]; }
    }
    attr.needsUpdate = true;
  }
}

// DC51 PALM: a stomped palm pivots at the planter rim and falls like the
// Yerevan street trees (street-trees.js): accelerating fall, a short bounce
// as the crown lands, then it lies there until the round resets. Its trunk
// and crown parts are rotated rigidly in place inside the merged tiles
// (positions and normals from the bins' retained arrays): no new meshes or
// draws, and only while a palm is moving.
const _fallM = new T.Matrix4(), _fallAxis = new T.Vector3();
function posePalm(F, angle) {
  _fallM.makeRotationAxis(_fallAxis.set(F.dz, 0, -F.dx), angle);
  const e = _fallM.elements;
  const px = F.x, py = F.py, pz = F.z;
  const spans = new Map();
  const mark = (attr, o, n) => {
    let sp = spans.get(attr);
    if (!sp) spans.set(attr, (sp = []));
    sp.push(o, n);
  };
  for (const { b, start, count } of F.parts) {
    const m = b.mesh;
    if (!m || !count) continue;
    const link = m.userData.batched;
    const pa = link?.attr ?? m.geometry.attributes.position;
    const na = link?.norm ?? m.geometry.attributes.normal;
    const P = pa.array, N = na?.array, sp = b.p, sn = b.n;
    const s = start * 3, o = ((link?.base ?? 0) + start) * 3;
    for (let i = 0; i < count * 3; i += 3) {
      const x = sp[s + i] - px, y = sp[s + i + 1] - py, z = sp[s + i + 2] - pz;
      P[o + i] = px + e[0] * x + e[4] * y + e[8] * z;
      P[o + i + 1] = py + e[1] * x + e[5] * y + e[9] * z;
      P[o + i + 2] = pz + e[2] * x + e[6] * y + e[10] * z;
      if (N) {
        const a = sn[s + i], c = sn[s + i + 1], d = sn[s + i + 2];
        N[o + i] = e[0] * a + e[4] * c + e[8] * d;
        N[o + i + 1] = e[1] * a + e[5] * c + e[9] * d;
        N[o + i + 2] = e[2] * a + e[6] * c + e[10] * d;
      }
    }
    mark(pa, o, count * 3);
    if (N) mark(na, o, count * 3);
  }
  flushSpans(spans);
}
// Fall angle at time t (s) since the stomp; street-trees.js fallAngle.
function palmAngle(F) {
  const t = F.t;
  if (t < F.span) return F.max * (t / F.span) * (t / F.span);
  const u = t - F.span;
  if (u < 0.9) return F.max - 0.06 * Math.exp(-5 * u) * Math.abs(Math.sin(13 * u));
  F.done = true;
  return F.max;
}

class Batch {
  constructor(mode = "", tiled = false) {
    this.mode = mode; // "" | "atlas" | "world"
    this.tiled = tiled;
    this.tiles = new Map();
    this.p = []; this.n = []; this.c = []; this.u = [];
  }
  add(g, m, col, rect, coarse = false) {
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
    const S = g.attributes.shade;
    _n3.getNormalMatrix(m);
    const e = m.elements;
    if (this.tiled) {
      // Bin by the part's origin so each tile culls on its own.
      // Small parts (largest extent under FINE m) go to a short-range tier,
      // unless `coarse` (festoon bulbs must read from afar).
      const ext = Math.max(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6]), Math.hypot(e[8], e[9], e[10]));
      const fine = !coarse && FINE > 0 && ext < FINE;
      const k = Math.floor(e[12] / TILE) + "," + Math.floor(e[14] / TILE) + (fine ? "f" : "");
      let b = this.tiles.get(k);
      if (!b) this.tiles.set(k, (b = { p: [], n: [], c: [], u: [], fine }));
      this.p = b.p; this.n = b.n; this.c = b.c; this.u = b.u;
      this.cur = b;
    }
    if (REC) REC.push({ b: this.tiled ? this.cur : this, start: this.p.length / 3, count: P.count });
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      const wx = e[0] * x + e[4] * y + e[8] * z + e[12];
      const wy = e[1] * x + e[5] * y + e[9] * z + e[13];
      const wz = e[2] * x + e[6] * y + e[10] * z + e[14];
      this.p.push(wx, wy, wz);
      _v.set(N.getX(i), N.getY(i), N.getZ(i)).applyMatrix3(_n3).normalize();
      this.n.push(_v.x, _v.y, _v.z);
      const k = S ? S.getX(i) : 1;
      this.c.push(col[0] * k, col[1] * k, col[2] * k);
      if (this.mode === "atlas") {
        const u = U.getX(i), v = U.getY(i);
        this.u.push(rect[0] + (rect[2] - rect[0]) * u, rect[1] + (rect[3] - rect[1]) * v);
      } else if (this.mode === "world") this.u.push(wx / 2.4, wz / 2.4);
    }
  }
  // One mesh per tile (tiled) or a single mesh.
  meshes(material, name) {
    if (!this.tiled) { const m = this.mesh(material, name); return m ? [m] : []; }
    const out = [];
    for (const b of this.tiles.values()) {
      const m = Batch.build(b, material, name);
      if (m) { m.userData.fine = b.fine; out.push(m); }
    }
    return out;
  }
  mesh(material, name) {
    return Batch.build(this, material, name);
  }
  static build(b, material, name) {
    if (!b.p.length) return null;
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(b.p, 3));
    g.setAttribute("normal", new T.Float32BufferAttribute(b.n, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(b.c, 3));
    if (b.u.length) g.setAttribute("uv", new T.Float32BufferAttribute(b.u, 2));
    g.computeBoundingSphere();
    const mesh = new T.Mesh(g, material);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    b.mesh = mesh; // DC46 PALMS: breakables find their tile through the bin
    return mesh;
  }
}

const C = (hex) => {
  const c = new T.Color(hex);
  return [c.r, c.g, c.b];
};
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const COL = {
  granite: C(0xb9ad9c), graniteDark: C(0x8d8273), sand: C(0xd8c3a0), bronze: C(0x5b4632),
  bronzeDark: C(0x3a2d22), trunk: C(0x7a6248), trunkRing: C(0x5f4a36), frond: C(0x4e6f2c),
  frondDark: C(0x3c5a22), frondDry: C(0x8a7a45), dates: C(0xc0701f), shrub: C(0x3f6a2c),
  bloom: C(0xc23a86), bloomW: C(0xeee4d6), teak: C(0x8a5a35), deck: C(0x7d5537), cream: C(0xf0e6d2),
  white: C(0xf4f1ea), black: C(0x1d1c1f), steel: C(0x9aa0a6), glass: C(0x6d8792), soil: C(0x4a3a2a),
  warm: C(0xffc070), amber: C(0xffa448), lantern: C(0xffd9a0), counter: C(0xffe2b0), cyan: C(0x9fe8ff),
};

// ---- canvas textures -------------------------------------------------------
const SIGNS = [
  ["Burj Khalifa", "برج خليفة", "↑"],
  ["The Dubai Mall", "دبي مول", "→"],
  ["Souk Al Bahar", "سوق البحار", "↗"],
  ["Dubai Opera", "دبي أوبرا", "←"],
  ["The Dubai Fountain", "نافورة دبي", "↓"],
  ["Metro", "المترو", "↖"],
  ["Taxi", "تاكسي", "→"],
  ["Boulevard", "البوليفارد", "↔"],
  ["Karak Chai", "كرك شاي", ""],
  ["Fresh Dates", "تمور طازجة", ""],
  ["Gelato", "جيلاتو", ""],
  ["Flowers", "زهور", ""],
  ["Café", "مقهى", ""],
  ["Fountain Views", "إطلالة النافورة", ""],
  ["Opera District", "حي الأوبرا", "↙"],
  ["Downtown Dubai", "وسط مدينة دبي", ""],
  ["Dubai Opera", "دبي أوبرا", ""],
  ["Souk Al Bahar Bridge", "جسر سوق البحار", "↕"],
  ["Mall Entrance", "مدخل المول", "↑"],
  ["Photo Point", "نقطة تصوير", ""],
  ["Opera Plaza", "ساحة الأوبرا", "↑"],
  ["Fountain Views", "إطلالة النافورة", "↑"],
  ["Welcome", "أهلاً وسهلاً", ""],
  ["Drop-off", "منطقة التوصيل", "↓"],
];
const ROWS = 6;
function signAtlas() {
  const cv = document.createElement("canvas");
  cv.width = 1024;
  cv.height = 256 * ROWS;
  const g = cv.getContext("2d");
  SIGNS.forEach(([en, ar, arrow], i) => {
    const x = (i % 4) * 256, y = Math.floor(i / 4) * 256;
    const kiosk = i >= 8 && i <= 13;
    g.fillStyle = kiosk ? "#3a2618" : "#24272c";
    g.fillRect(x, y, 256, 256);
    g.fillStyle = "#c79a52";
    g.fillRect(x, y + 10, 256, 6);
    g.fillRect(x, y + 240, 256, 6);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = kiosk ? "#ffe2b0" : "#ffffff";
    const fit = (t, px, font) => {
      let s = px;
      do g.font = `600 ${s--}px ${font}`;
      while (g.measureText(t).width > 232 && s > 14);
    };
    fit(en, 36, "'Helvetica Neue', Arial, sans-serif");
    g.fillText(en, x + 128, y + (arrow ? 72 : 88));
    g.direction = "rtl";
    fit(ar, 44, "'Geeza Pro', 'Noto Naskh Arabic', 'Noto Sans Arabic', Tahoma, sans-serif");
    g.fillStyle = "#e6c38a";
    g.fillText(ar, x + 128, y + (arrow ? 140 : 164));
    g.direction = "ltr";
    if (arrow) {
      g.fillStyle = "#ffffff";
      g.font = "700 64px Arial, sans-serif";
      g.fillText(arrow, x + 128, y + 200);
    }
  });
  const tex = new T.CanvasTexture(cv);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
function signRect(i) {
  const u0 = (i % 4) / 4, v1 = 1 - Math.floor(i / 4) / ROWS, h = 1 / ROWS;
  return [u0 + 0.004, v1 - h + 0.003, u0 + 0.25 - 0.004, v1 - 0.003];
}
// Eight-point star girih tile in sand, cream, teal and terracotta.
function mosaicTexture() {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 256;
  const g = cv.getContext("2d");
  g.fillStyle = "#d9c7a6";
  g.fillRect(0, 0, 256, 256);
  const star = (cx, cy, r, fill, stroke) => {
    g.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8, rr = i % 2 ? r * 0.62 : r;
      g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
    g.closePath();
    g.fillStyle = fill;
    g.fill();
    g.lineWidth = 5;
    g.strokeStyle = stroke;
    g.stroke();
  };
  for (const [cx, cy] of [[0, 0], [256, 0], [0, 256], [256, 256]]) star(cx, cy, 70, "#2f6f73", "#f3ead8");
  star(128, 128, 70, "#a4533a", "#f3ead8");
  star(128, 128, 30, "#f3ead8", "#2f6f73");
  for (const [cx, cy] of [[128, 0], [0, 128], [256, 128], [128, 256]]) {
    g.save();
    g.translate(cx, cy);
    g.rotate(Math.PI / 4);
    g.fillStyle = "#c9a96e";
    g.fillRect(-22, -22, 44, 44);
    g.strokeStyle = "#f3ead8";
    g.lineWidth = 4;
    g.strokeRect(-22, -22, 44, 44);
    g.restore();
  }
  const tex = new T.CanvasTexture(cv);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

// DC44 OBJECTS: street furniture atlas, 4 x 4 cells of 256 px, drawn once.
// Detail lives in the texture so the parts stay simple boxes and cards:
// leafy cutout mounds with bougainvillea, teak slats with gaps, a perforated
// bin with its opening, kiosk shelves, striped awnings, jointed granite,
// rattan, a chalk menu, mullioned lantern glass, fluted bronze, panelled
// kiosk walls and a parasol valance.
const FA = {
  leaf: 0, bloom: 1, white: 2, slats: 3, bin: 4, display: 5, awning: 6, granite: 7,
  top: 8, rattan: 9, menu: 10, lantern: 11, flute: 12, panel: 13, valance: 14,
};
function faRect(i) {
  const u0 = (i % 4) / 4, v1 = 1 - Math.floor(i / 4) / 4, e = 0.006;
  return [u0 + e, v1 - 0.25 + e, u0 + 0.25 - e, v1 - e];
}
// Position hash in 0..1 for decorative choices; it leaves the placement RNG alone.
const hr = (x, z, k = 0) => {
  const s = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453;
  return s - Math.floor(s);
};
function furnitureAtlas() {
  const S = 256;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S * 4;
  const g = cv.getContext("2d");
  let sd = 5501;
  const r = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const cell = (i, fn) => {
    g.save();
    g.translate((i % 4) * S, Math.floor(i / 4) * S);
    g.beginPath();
    g.rect(0, 0, S, S);
    g.clip();
    fn();
    g.restore();
  };
  const dot = (x, y, rad, col) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill(); };
  const leaf = (x, y, l, w, a, col) => { g.fillStyle = col; g.beginPath(); g.ellipse(x, y, l, w, a, 0, Math.PI * 2); g.fill(); };
  const rr = (x, y, w, h, rad) => {
    g.beginPath();
    g.moveTo(x + rad, y);
    g.arcTo(x + w, y, x + w, y + h, rad);
    g.arcTo(x + w, y + h, x, y + h, rad);
    g.arcTo(x, y + h, x, y, rad);
    g.arcTo(x, y, x + w, y, rad);
    g.closePath();
  };
  const green = (lt) => `hsl(${86 + r() * 34},${34 + r() * 24}%,${Math.min(54, 13 + lt * 30 + r() * 9)}%)`;
  const shade = (y0, y1, a0, a1) => {
    const gr = g.createLinearGradient(0, y0, 0, y1);
    gr.addColorStop(0, `rgba(30,22,14,${a0})`);
    gr.addColorStop(1, `rgba(30,22,14,${a1})`);
    g.fillStyle = gr;
    g.fillRect(0, y0, S, y1 - y0);
  };
  const BOUG = ["#d4247f", "#e34b9b", "#b31867", "#f06aa9", "#c81d5e"];
  const PALE = ["#f7f1e6", "#efe6d2", "#ffffff", "#f2c94c", "#e8a93a"];
  // Leafy mound: dense dark core, layered leaves lighter towards an
  // irregular crown, flower clusters on the upper half.
  const mound = (pal, nFlowers) => {
    const ph = r() * 6;
    const crown = (x) => 62 + 20 * Math.sin(x * 0.043 + ph) + 12 * Math.sin(x * 0.12 + ph * 2);
    g.fillStyle = "#1d3816";
    g.beginPath();
    g.moveTo(10, 250);
    for (let x = 10; x <= 246; x += 6) g.lineTo(x, crown(x) + 30);
    g.lineTo(246, 250);
    g.closePath();
    g.fill();
    for (let k = 0; k < 1700; k++) {
      const x = 8 + r() * 240, top = crown(x), t = Math.pow(r(), 1.4);
      leaf(x, top + t * (246 - top), 3 + r() * 5.5, 1.4 + r() * 2.2, r() * Math.PI, green(1 - t));
    }
    for (let k = 0; k < nFlowers; k++) {
      const x = 16 + r() * 224, top = crown(x), y = top + 6 + Math.pow(r(), 1.8) * (200 - top);
      const c = pal[Math.floor(r() * pal.length)];
      for (let j = 0; j < 6; j++) dot(x + (r() - 0.5) * 13, y + (r() - 0.5) * 10, 2 + r() * 2.4, c);
      dot(x, y, 1.2, "rgba(255,240,190,0.85)");
    }
  };
  cell(FA.leaf, () => mound(BOUG, 6));
  cell(FA.bloom, () => mound(BOUG, 120));
  cell(FA.white, () => mound(PALE, 110));
  // Top-down foliage for hedge and planter tops.
  cell(FA.top, () => {
    g.fillStyle = "#1d3816";
    g.fillRect(26, 26, 204, 204);
    for (let k = 0; k < 2400; k++) leaf(10 + r() * 236, 10 + r() * 236, 3 + r() * 5.5, 1.4 + r() * 2.4, r() * Math.PI, green(r()));
    for (let k = 0; k < 45; k++) {
      const x = 20 + r() * 216, y = 20 + r() * 216, c = BOUG[Math.floor(r() * BOUG.length)];
      for (let j = 0; j < 6; j++) dot(x + (r() - 0.5) * 12, y + (r() - 0.5) * 12, 2 + r() * 2.2, c);
    }
  });
  // Teak slats with open gaps between them.
  cell(FA.slats, () => {
    for (let i = 0; i < 5; i++) {
      const y = 6 + i * 50, h = 38;
      g.fillStyle = `hsl(${24 + r() * 6},48%,${30 + r() * 8}%)`;
      g.fillRect(2, y, 252, h);
      for (let k = 0; k < 18; k++) {
        const gy = y + 3 + r() * (h - 6);
        g.strokeStyle = `rgba(40,22,10,${0.15 + r() * 0.22})`;
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(2, gy);
        g.bezierCurveTo(80, gy + (r() - 0.5) * 4, 170, gy + (r() - 0.5) * 4, 254, gy + (r() - 0.5) * 3);
        g.stroke();
      }
      g.fillStyle = "rgba(255,225,180,0.28)";
      g.fillRect(2, y, 252, 4);
      g.fillStyle = "rgba(30,15,5,0.4)";
      g.fillRect(2, y + h - 5, 252, 5);
    }
  });
  // Perforated bronze bin wrap; the opening sits at u 0.5.
  cell(FA.bin, () => {
    g.fillStyle = "#4a4038";
    g.fillRect(0, 0, S, S);
    for (let y = 30; y < 232; y += 9) for (let x = 4 + ((y / 9) % 2) * 4.5; x < S; x += 9) dot(x, y, 2.3, "#1f1914");
    g.fillStyle = "#7a6650";
    g.fillRect(0, 0, S, 22);
    g.fillRect(0, 234, S, 22);
    g.fillStyle = "#b09068";
    g.fillRect(0, 20, S, 3);
    g.fillRect(0, 234, S, 2);
    g.fillStyle = "#8a7254";
    rr(82, 30, 92, 98, 16);
    g.fill();
    g.fillStyle = "#090706";
    rr(91, 39, 74, 80, 11);
    g.fill();
    g.fillStyle = "#2f6f73";
    g.fillRect(104, 150, 48, 10);
  });
  // Lit kiosk shelves: jars, boxes and dates under a menu strip.
  cell(FA.display, () => {
    const gr = g.createLinearGradient(0, 0, 0, S);
    gr.addColorStop(0, "#fff3dc");
    gr.addColorStop(1, "#f0c584");
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
    const goods = ["#c0701f", "#8a3b2a", "#e8b04a", "#5a7a3a", "#f4e6c8", "#b8455a", "#d98c3a", "#6a4a8a", "#3b2414"];
    for (let s = 0; s < 3; s++) {
      const y = 92 + s * 56;
      for (let x = 6; x < 246;) {
        const w = 10 + r() * 16, h = 16 + r() * 26;
        g.fillStyle = goods[Math.floor(r() * goods.length)];
        rr(x, y - h, w, h, 3);
        g.fill();
        g.fillStyle = "rgba(255,255,255,0.35)";
        g.fillRect(x + 2, y - h + 3, 2, h - 6);
        x += w + 3 + r() * 5;
      }
      g.fillStyle = "#6b4a2e";
      g.fillRect(0, y, S, 6);
    }
    g.fillStyle = "#2a1c12";
    g.fillRect(0, 0, S, 34);
    g.fillStyle = "#e6c38a";
    for (let k = 0; k < 5; k++) { g.fillRect(12 + k * 49, 11, 32, 4); g.fillRect(12 + k * 49, 20, 20, 3); }
    g.fillStyle = "#3a2a1d";
    g.fillRect(0, 242, S, 14);
  });
  // Striped awning with a scalloped hem (cutout).
  cell(FA.awning, () => {
    const n = 8, w = S / n;
    for (let i = 0; i < n; i++) {
      g.fillStyle = i % 2 ? "#3e5f5a" : "#f1e7d3";
      g.fillRect(i * w, 0, w, 206);
      g.beginPath();
      g.arc(i * w + w / 2, 206, w / 2, 0, Math.PI);
      g.fill();
    }
    g.globalCompositeOperation = "source-atop";
    shade(0, 150, 0.32, 0);
    g.fillStyle = "rgba(20,14,8,0.35)";
    g.fillRect(0, 200, S, 5);
    g.globalCompositeOperation = "source-over";
  });
  // Honed granite: speckle, panel joints, shadow under the coping, plinth.
  cell(FA.granite, () => {
    g.fillStyle = "#bdb1a0";
    g.fillRect(0, 0, S, S);
    const sp = ["rgba(120,108,94,0.6)", "rgba(230,222,208,0.6)", "rgba(90,82,72,0.5)", "rgba(200,184,160,0.6)"];
    for (let k = 0; k < 2600; k++) dot(r() * S, r() * S, 0.6 + r() * 0.9, sp[k % 4]);
    for (const x of [85, 171]) {
      g.fillStyle = "#6f665a";
      g.fillRect(x - 1, 0, 2, S);
      g.fillStyle = "#ddd3c4";
      g.fillRect(x + 1, 0, 1, S);
    }
    shade(0, 28, 0.55, 0);
    g.fillStyle = "#5d554b";
    g.fillRect(0, 234, S, 6);
    g.fillStyle = "#a39785";
    g.fillRect(0, 240, S, 16);
  });
  // Rattan weave for cafe chairs.
  cell(FA.rattan, () => {
    g.fillStyle = "#6e5233";
    g.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 8)
      for (let x = 0; x < S; x += 16) {
        const o = (y / 8) % 2 ? 8 : 0;
        g.fillStyle = `hsl(33,${42 + r() * 10}%,${46 + r() * 10}%)`;
        rr(x + o + 1, y + 1, 14, 6, 3);
        g.fill();
      }
  });
  // Chalk menu board in a bronze frame.
  cell(FA.menu, () => {
    g.fillStyle = "#7a5a38";
    g.fillRect(0, 0, S, S);
    g.fillStyle = "#20262a";
    g.fillRect(12, 12, S - 24, S - 24);
    g.textAlign = "center";
    g.fillStyle = "#f4efe4";
    g.font = "700 34px 'Helvetica Neue', Arial, sans-serif";
    g.fillText("CAFÉ", 128, 52);
    g.font = "600 28px 'Geeza Pro', 'Noto Naskh Arabic', Tahoma, sans-serif";
    g.fillStyle = "#e6c38a";
    g.fillText("مقهى", 128, 86);
    for (let k = 0; k < 6; k++) {
      const y = 112 + k * 20;
      g.fillStyle = "rgba(244,239,228,0.75)";
      g.fillRect(30, y, 70 + r() * 70, 4);
      g.fillRect(196, y, 28, 4);
    }
  });
  // Frosted lantern glass behind bronze mullions.
  cell(FA.lantern, () => {
    const gr = g.createRadialGradient(128, 140, 10, 128, 140, 150);
    gr.addColorStop(0, "#fff6dc");
    gr.addColorStop(1, "#ffb25a");
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
    g.fillStyle = "#2c2119";
    g.fillRect(0, 0, S, 16);
    g.fillRect(0, 240, S, 16);
    g.fillRect(0, 0, 14, S);
    g.fillRect(242, 0, 14, S);
    g.fillRect(124, 0, 8, S);
    g.fillRect(0, 84, S, 6);
    g.lineWidth = 6;
    g.strokeStyle = "#2c2119";
    g.beginPath();
    g.arc(68, 84, 54, Math.PI, 0);
    g.arc(188, 84, 54, Math.PI, 0);
    g.stroke();
  });
  // Fluted dark bronze for lamp poles and bases.
  cell(FA.flute, () => {
    g.fillStyle = "#3f3127";
    g.fillRect(0, 0, S, S);
    for (let x = 0; x < S; x += 16) {
      g.fillStyle = "#73593f";
      g.fillRect(x + 3, 0, 4, S);
      g.fillStyle = "#211812";
      g.fillRect(x + 11, 0, 3, S);
    }
  });
  // Panelled cream kiosk wall with a bronze skirting.
  cell(FA.panel, () => {
    g.fillStyle = "#efe4cf";
    g.fillRect(0, 0, S, S);
    g.fillStyle = "#d6c8ac";
    g.fillRect(0, 0, S, 14);
    for (const x of [18, 138]) {
      g.fillStyle = "#c9b996";
      g.fillRect(x, 32, 100, 172);
      g.fillStyle = "#f8f0e0";
      g.fillRect(x + 4, 36, 92, 164);
      g.fillStyle = "#e6d9bf";
      g.fillRect(x + 10, 42, 80, 152);
    }
    g.fillStyle = "#4a3828";
    g.fillRect(0, 220, S, 36);
    g.fillStyle = "#8a6a44";
    g.fillRect(0, 218, S, 3);
  });
  // Parasol valance: cream band with a bronze trim and scalloped fringe.
  cell(FA.valance, () => {
    g.fillStyle = "#f2e9d6";
    g.fillRect(0, 0, S, 150);
    for (let x = 0; x < S; x += 32) {
      g.beginPath();
      g.arc(x + 16, 150, 16, 0, Math.PI);
      g.fill();
    }
    g.fillStyle = "#7a5a38";
    g.fillRect(0, 0, S, 14);
    g.fillRect(0, 128, S, 6);
    g.globalCompositeOperation = "source-atop";
    shade(14, 170, 0.05, 0.3);
    g.globalCompositeOperation = "source-over";
  });
  const tex = new T.CanvasTexture(cv);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ---- builder ---------------------------------------------------------------
export function buildLife(scene, mobile = false) {
  let seed = 4307;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const dense = mobile ? 0.6 : 1;
  TILE = mobile ? 56 : 48;
  // DC43 SPEED: dubai-batch.js merges every tile of a material into one draw,
  // so the short-range tier of small parts costs phones no extra calls.
  FINE = mobile ? 0.6 : 0.3;

  const root = new T.Group();
  root.name = "dubai-life";
  scene.add(root);
  const footprints = [];

  const lit = new Batch("", true);
  const glow = new Batch("", true);
  const pool = new Batch("", true);
  const signs = new Batch("atlas", true);
  const mosaic = new Batch("world", true);
  // DC44 OBJECTS: furniture atlas parts, lit (deco, cutout) and self-lit (shine).
  const deco = new Batch("atlas", true);
  const shine = new Batch("atlas", true);
  const WHITE = [1, 1, 1];
  const palmLeaf = new Batch("atlas", true); // DC44 PALMS: frond cutouts
  const palmBark = new Batch("atlas", true); // DC44 PALMS: trunks and boots
  const taken = [];

  // A spot is free when it is on dry land, off the carriageways, outside the
  // landmarks and WORLD's blocks and clear of what is already placed.
  const free = (x, z, r, opts = {}) => {
    if (Math.hypot(x, z) > PLAY_RADIUS - 6) return false;
    if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 7 + r) return false;
    if (!opts.spine && Math.abs(x) < 4 + r && Math.abs(z) < LOOP.hz) return false;
    if (inPoly(x, z, LAKE) || distPoly(x, z, LAKE) < 2.5 + r) return false;
    if (inRect(x, z, BRIDGE, 2 + r)) return false;
    for (const rc of RECTS) if (inRect(x, z, rc, 1.5 + r)) return false;
    if (onRoad(x, z, 1.5 + r)) return false;
    if (inBuilding(x, z, 1 + r)) return false;
    for (const t of taken) if (Math.hypot(t.x - x, t.z - z) < t.r + r) return false;
    return true;
  };
  const claim = (x, z, r, solid) => {
    taken.push({ x, z, r });
    if (solid) footprints.push({ x, z, r: solid });
  };

  // DC46 PALMS: breakable palms and kiosks. Each is a prepared footprint
  // (footprint.js) with a position-based kioskId, identical on phones and
  // desktops for the same object (the object sets differ: phones place fewer
  // palms, and an id a peer lacks is ignored). They were never blockers (the
  // plain { x, z, r } circles here only steer pedestrians), so they stay
  // trigger-only: h 0 (no roof, head or dart hit), walkable (the dinosaur
  // passes) and trigger: true for game.js to skip in movement and routing.
  // setSmashed collapses the object's vertices inside the merged tiles (no
  // extra draws) and restores them from the bins' retained arrays.
  const breakables = [];
  // DC51 PALM: palms still moving (ticked in update()) and the bounds a
  // fallen palm needs (it lies up to its height from the planter).
  const falling = new Set();
  const _reach = new T.Sphere(), _was = new T.Sphere();
  const growBounds = (F) => {
    _reach.center.set(F.x + F.dx * F.h * 0.5, F.base + 2, F.z + F.dz * F.h * 0.5);
    _reach.radius = F.h * 0.5 + 4.5;
    for (const { b } of F.parts) {
      const m = b.mesh;
      if (!m) continue;
      m.geometry.boundingSphere?.union(_reach);
      m.userData.batched?.sphere?.union(_reach); // merged tile (dubai-batch.js)
      const t = tileOf.get(m); // range culling below
      if (t) {
        _was.center.set(t.x, t.y, t.z);
        _was.radius = t.r;
        _was.union(_reach);
        t.x = _was.center.x; t.y = _was.center.y; t.z = _was.center.z; t.r = _was.radius;
      }
    }
  };
  const topple = (F, id, fromX, fromZ) => {
    let dx = F.x - fromX, dz = F.z - fromZ;
    if (!(Math.hypot(dx, dz) > 0.05)) {
      // Fixed per palm: a hash of the id's rounded position.
      let k = 2166136261;
      for (let i = 0; i < id.length; i++) k = Math.imul(k ^ id.charCodeAt(i), 16777619);
      const a = ((k >>> 0) / 4294967296) * Math.PI * 2;
      dx = Math.sin(a); dz = Math.cos(a);
    }
    const l = Math.hypot(dx, dz);
    F.dx = dx / l; F.dz = dz / l;
    // Rest with the crown top ~2.8 m above the ground where it lands (the
    // drooping fronds then touch it, ~95% of crown vertices above ground in
    // a headless check), whatever the slope.
    const land = groundAt(F.x + F.dx * F.h, F.z + F.dz * F.h) - F.base;
    F.max = Math.acos(Math.min(0.9, Math.max(0.04, (land + 2.2) / F.h)));
    F.span = 0.9 + 0.045 * F.h;
    F.t = 0;
    F.done = false;
    growBounds(F);
    falling.add(F);
  };
  const raise = (F) => {
    falling.delete(F);
    F.t = 0;
    F.done = true;
    posePalm(F, 0); // copies the standing palm back
  };
  // DC51 RUN: palms the dinosaur's moving body passes through fall too, as
  // the Yerevan street trees do (street-trees.js knock()): a capsule along
  // the direction of travel (hips and chest, not the tail), only while it is
  // really moving, and only in live play (gate()). Each falls with the
  // stomp's code (topple), mostly the way the body is going.
  const palms = [];
  let body = null, felling = false, lastX = 0, lastZ = 0, primed = false, speed = 0;
  const BODY_BACK = 4.5, BODY_FRONT = 3.5, BODY_RADIUS = 2.4, TRUNK = 0.45;
  const runThrough = (dt) => {
    if (!body || !felling || !(dt > 0)) {
      if (!felling) primed = false;
      return;
    }
    const x = body.position.x, z = body.position.z;
    if (!primed) {
      primed = true;
      lastX = x; lastZ = z; speed = 0;
      return;
    }
    const vx = x - lastX, vz = z - lastZ, step = Math.hypot(vx, vz);
    lastX = x; lastZ = z;
    // A teleport (respawn, a new round) is not a charge through a row.
    speed = step > 8 ? 0 : speed + (step / dt - speed) * Math.min(1, dt * 8);
    if (!(speed > 0.8 && step / dt > 1) || body.visible === false) return;
    const fx = vx / step, fz = vz / step;
    for (const F of palms) {
      const dx = F.x - x, dz = F.z - z;
      if (Math.abs(dx) > 10 || Math.abs(dz) > 10 || !F.standing()) continue;
      const along = Math.max(-BODY_BACK, Math.min(BODY_FRONT, dx * fx + dz * fz)),
        ox = dx - fx * along,
        oz = dz - fz * along,
        off = Math.hypot(ox, oz);
      if (off > BODY_RADIUS + TRUNK) continue;
      // Away from the body, mostly the way it is going.
      F.runFell(0.65 * fx + 0.35 * (off > 0.01 ? ox / off : fx), 0.65 * fz + 0.35 * (off > 0.01 ? oz / off : fz));
    }
  };
  const tickFalls = (dt) => {
    if (!falling.size) return;
    const step = Math.min(0.1, Math.max(0, dt ?? 0.016));
    for (const F of falling) {
      F.t += step;
      posePalm(F, palmAngle(F));
      if (F.done) falling.delete(F);
    }
  };
  const begin = () => (REC = []);
  // DC51 PALM: palms pass `fall` ({ from, to, hide, x, y, z, h }): parts
  // [from, to) are the trunk and crown that topple, `hide` lists parts that
  // vanish (the trunk wash), the rest (planter, uplights) stay. Without it
  // (kiosks) every part collapses as before.
  const end = (prefix, x, z, r, solid, sides, fall = null) => {
    const parts = REC;
    REC = null;
    const F = fall && {
      parts: parts.slice(fall.from, fall.to),
      x: fall.x, z: fall.z, py: fall.y + 0.6, base: fall.y, h: fall.h,
      dx: 0, dz: 1, t: 0, span: 1, max: 0, done: true,
    };
    const hidden = fall ? fall.hide.map((i) => parts[i]).filter(Boolean) : parts;
    const ring = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      ring.push(x + Math.cos(a) * solid, z - Math.sin(a) * solid);
    }
    let down = false;
    // DC51 RUN: felled by the moving body (local only, like the Yerevan
    // street trees): no game state, score or net message; a stomp on it later
    // still scores, and the round reset stands it up again.
    let run = false;
    const id = `${prefix}${Math.round(x * 10)}_${Math.round(z * 10)}`;
    if (F) {
      F.runFell = (ux, uz) => {
        if (down || run) return;
        run = true;
        smashParts(hidden, true);
        topple(F, id, F.x - ux, F.z - uz); // falls along (ux, uz)
      };
      F.runRaise = () => {
        if (!run) return;
        run = false;
        if (down) return; // stomped too: the game's reset raises it
        smashParts(hidden, false);
        raise(F);
      };
      F.standing = () => !down && !run;
    }
    const f = prepare(ring, {
      h: 0,
      walkable: true,
      trigger: true,
      r,
      kioskId: id,
      // DC51 PALM: (fromX, fromZ), when given, is the impact: the palm then
      // falls away from it. game.js passes none, so the way is fixed per
      // palm (from its id, the same on every peer and device).
      setSmashed(on, fromX, fromZ) {
        on = !!on;
        if (on === down) return;
        down = on;
        // DC51 RUN: already lying after a run-through: a stomp only marks it.
        if (run) {
          if (on) return;
          run = false;
        }
        smashParts(hidden, on);
        if (F) on ? topple(F, id, fromX, fromZ) : raise(F);
      },
    });
    // A rare duplicate spot would share an id; keep the first only.
    if (breakables.some((o) => o.kioskId === id)) return;
    breakables.push(f);
    if (F) palms.push(F);
    footprints.push(f);
  };

  // -- date palm with round granite planter and uplights (DC44 PALMS)
  // Diamond-lattice bark trunk, flared boot of old frond bases, three tiers of
  // feathered frond cards (upright young, arching, drooping old) from the leaf
  // atlas in dubai-palms.js, optional date clusters. The main rnd() stream is
  // consumed exactly as the DC43 palm did (4 + 6 per frond + 1, + 3 with
  // dates) so every later placement is unchanged; extra variety comes from a
  // local stream seeded by those values.
  const palm = (x, z, opts = {}) => {
    if (!free(x, z, 1.6, opts)) return false;
    claim(x, z, 1.6, 0); // its footprint is the breakable one below
    const F = mobile ? 7 : 11;
    const r = [];
    for (let i = 0; i < 5 + 6 * F; i++) r.push(rnd());
    const hasDates = r[r.length - 1] < 0.45;
    if (hasDates) for (let k = 0; k < 3; k++) r.push(rnd());
    // DC51 CLEAR: no palm within CLEAR_R of the food cart, nor in the wedge in
    // front of it out to CLEAR_FRONT, so the cook and the kebab stay in view.
    // The spot stays claimed and rnd() is drawn as for a real palm, so every
    // later placement is unchanged.
    {
      const dx = x - FOOD.x, dz = z - FOOD.z, d = Math.hypot(dx, dz);
      const ahead = dx * Math.sin(FOOD.yaw) + dz * Math.cos(FOOD.yaw);
      if (d < CLEAR_R || (d < CLEAR_FRONT && ahead > 0)) return false;
    }
    begin();
    let ls = Math.floor(r[3] * 2147483645) + 1;
    const lr = () => (ls = (ls * 48271) % 2147483647) / 2147483647;
    const y = groundAt(x, z);
    const h = 7 + r[0] * 4.5;
    const lean = (r[1] - 0.5) * 0.12, leanA = r[2] * Math.PI * 2;
    lit.add(TPL.tub, M(x, y + 0.3, z, 0, 1.45, 0.6, 1.45), COL.granite);
    lit.add(TPL.disc, M(x, y + 0.58, z, 0, 1.45, 1, 1.45), COL.soil);
    const fallFrom = REC.length; // DC51 PALM: trunk and crown parts from here
    // Trunk: tapered bark segments following the lean; v runs on in metres
    // so the leaf-base lattice continues across segments.
    const segs = mobile ? 2 : 3, seg = h / segs;
    const barkCol = mul(PALM_COL.bark[Math.floor(lr() * PALM_COL.bark.length)], 0.92 + lr() * 0.12);
    const R0 = 0.27 + lr() * 0.04;
    let tx = x, tz = z, rTop = R0;
    for (let i = 0; i < segs; i++) {
      const rb = R0 * (1 - (i / segs) * 0.2) * (i === 0 ? 1.08 : 1);
      rTop = rb * 0.9;
      tx = x + Math.sin(leanA) * lean * seg * (i + 0.5);
      tz = z + Math.cos(leanA) * lean * seg * (i + 0.5);
      palmBark.add(PALM_GEO.trunk, M(tx, y + 0.6 + seg * (i + 0.5), tz, 0, rb, seg * 1.02, rb), barkCol,
        [0, (seg * i) / BARK_M, 2, (seg * (i + 1)) / BARK_M]);
    }
    const top = y + 0.6 + h;
    tx = x + Math.sin(leanA) * lean * h;
    tz = z + Math.cos(leanA) * lean * h;
    // Boot: the trunk flares into the crown, wrapped in old frond bases.
    const bootR = rTop / 0.62;
    palmBark.add(PALM_GEO.boot, M(tx, top - 0.45, tz, 0, bootR, 1.3, bootR), mul(barkCol, 0.9),
      [0, h / BARK_M, 2, (h + 1.3) / BARK_M]);
    const nStub = mobile ? 6 : 11;
    for (let k = 0; k < nStub; k++) {
      const a = (k / nStub) * Math.PI * 2 + lr() * 0.5;
      const sy = top - 0.95 + (k % 3) * 0.32;
      const rr = rTop * (1.05 + (k % 3) * 0.2);
      palmLeaf.add(PALM_GEO.stub, M(tx + Math.sin(a) * rr, sy, tz + Math.cos(a) * rr, a, 0.42 + lr() * 0.12, 0.7 + lr() * 0.25, 1, 0.45 + lr() * 0.35),
        mul(PALM_COL.stub, 0.8 + lr() * 0.25), PALM_RECT.stub);
    }
    lit.add(TPL.blob, M(tx, top + 0.12, tz, r[3] * 3, 0.42, 0.42, 0.42), COL.trunkRing);
    // Fronds. Per-palm hue, per-frond brightness; the odd dry frond.
    const S = mobile ? 3 : 5;
    const base = PALM_COL.leaf[Math.floor(lr() * PALM_COL.leaf.length)];
    const frond = (a, pitch, droop, L, W, col, dy, roll) => {
      const rect = lr() < 0.5 ? PALM_RECT.frondA : PALM_RECT.frondB;
      palmLeaf.add(frondGeo(S, droop), M(tx + Math.sin(a) * 0.14, top + dy, tz + Math.cos(a) * 0.14, a, W, L, L, -pitch, roll), col, rect);
    };
    // middle tier: the DC43 frond values (azimuth, lift, two-piece length)
    for (let i = 0; i < F; i++) {
      const o = 4 + i * 6;
      const a = (i / F) * Math.PI * 2 + r[o] * 0.4;
      const pitch = 0.35 + r[o + 1] * 0.45 - (i % 3 === 0 ? 0.25 : 0);
      const L = (3.4 + r[o + 2] * 0.5 + r[o + 3] * 0.6) * 0.95;
      const dry = r[o + 4] < 0.08;
      const col = dry ? PALM_COL.dry : mul(base, 0.82 + lr() * 0.3);
      frond(a, dry ? -0.3 : pitch, dry ? 1.4 : 0.75 + r[o + 5] * 0.35, L, 1.45 + lr() * 0.35, col, -0.08, (lr() - 0.5) * 0.4);
    }
    // outer tier: long, low, drooping fronds between the middle ones
    const nOut = mobile ? 4 : 8;
    for (let i = 0; i < nOut; i++) {
      const a = ((i + 0.5) / nOut) * Math.PI * 2 + lr() * 0.5;
      const col = lr() < 0.12 ? PALM_COL.dry : mul(base, 0.7 + lr() * 0.22);
      frond(a, -0.05 + lr() * 0.25, 1.2 + lr() * 0.3, 3.6 + lr() * 0.8, 1.5 + lr() * 0.3, col, -0.32, (lr() - 0.5) * 0.5);
    }
    // inner tier: short, upright young spears, lighter and yellower
    const nIn = mobile ? 3 : 5;
    for (let i = 0; i < nIn; i++) {
      const a = (i / nIn) * Math.PI * 2 + lr() * 1.2;
      frond(a, 1.0 + lr() * 0.35, 0.3 + lr() * 0.2, 2.4 + lr() * 0.7, 1.1 + lr() * 0.2, mul(PALM_COL.young, 0.85 + lr() * 0.2), 0.12, 0);
    }
    if (hasDates)
      for (let k = 0; k < 3; k++) {
        const a = r[r.length - 3 + k] * Math.PI * 2;
        const dx = tx + Math.sin(a) * (rTop + 0.3), dz = tz + Math.cos(a) * (rTop + 0.3);
        for (const q of [0, Math.PI / 2])
          palmLeaf.add(PALM_GEO.hang, M(dx, top - 0.35, dz, a + q, 0.6, 0.95, 1, -0.15), PALM_COL.dates, PALM_RECT.dates);
      }
    const fallTo = REC.length;
    // Two uplights in the planter rim and their warm wash on the trunk
    // (additive, so the bark shows through).
    for (const s of [-1, 1]) {
      glow.add(TPL.box, M(x + s * 0.95, y + 0.64, z, 0, 0.16, 0.05, 0.16), COL.warm);
    }
    const wash = REC.length; // hidden when the palm falls
    pool.add(TPL.cyl6, M(x, y + 0.6 + h * 0.18, z, 0, R0 * 1.18, h * 0.3, R0 * 1.18), mul(COL.amber, 0.16));
    pool.add(TPL.pool, M(x, y + 0.05, z, 0, 3.6, 1, 3.6), mul(COL.warm, 0.35));
    end("tree-dubai-", x, z, 0.7, 1.1, 6, { from: fallFrom, to: fallTo, hide: [wash], x, y, z, h });
    return true;
  };

  const lamp = (x, z) => {
    if (!free(x, z, 0.5)) return false;
    claim(x, z, 0.5, 0.2);
    const y = groundAt(x, z);
    // DC44 OBJECTS: cast metal lamp. Fluted base on a plinth, slim fluted
    // pole with collars, a lantern of mullioned glass between plates with
    // corner posts, hipped roof and finial. Same spot, height and pool.
    lit.add(TPL.cyl10, M(x, y + 0.05, z, 0, 0.27, 0.1, 0.27), COL.bronzeDark);
    deco.add(TPL.taper, M(x, y + 0.5, z, 0, 0.19, 0.8, 0.19), WHITE, faRect(FA.flute));
    lit.add(TPL.cyl6, M(x, y + 0.93, z, 0, 0.17, 0.08, 0.17), COL.bronze);
    deco.add(TPL.cyl6, M(x, y + 3.2, z, 0, 0.075, 4.5, 0.075), WHITE, faRect(FA.flute));
    lit.add(TPL.cyl6, M(x, y + 3.0, z, 0, 0.11, 0.07, 0.11), COL.bronze);
    lit.add(TPL.cyl6, M(x, y + 5.45, z, 0, 0.13, 0.12, 0.13), COL.bronzeDark);
    lit.add(TPL.box, M(x, y + 5.56, z, 0, 0.5, 0.05, 0.5), COL.bronzeDark);
    shine.add(TPL.box, M(x, y + 5.93, z, 0, 0.4, 0.7, 0.4), WHITE, faRect(FA.lantern));
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) lit.add(TPL.box, M(x + sx * 0.21, y + 5.93, z + sz * 0.21, 0, 0.045, 0.74, 0.045), COL.bronzeDark);
    lit.add(TPL.box, M(x, y + 6.3, z, 0, 0.56, 0.06, 0.56), COL.bronzeDark);
    lit.add(TPL.cone4, M(x, y + 6.53, z, 0, 0.44, 0.4, 0.44), COL.bronzeDark);
    lit.add(TPL.bulb, M(x, y + 6.8, z, 0, 0.05, 0.11, 0.05), COL.bronze);
    pool.add(TPL.pool, M(x, y + 0.06, z, 0, 6, 1, 6), mul(COL.warm, 0.42));
    return true;
  };

  // DC44 OBJECTS: litter bin. Perforated bronze drum (opening facing local
  // -z), rim and domed cap. Decorative only: no claim, no footprint.
  const bin = (x, z, ry) => {
    const y = groundAt(x, z);
    deco.add(TPL.tub, M(x, y + 0.42, z, ry, 0.24, 0.84, 0.24), WHITE, faRect(FA.bin));
    lit.add(TPL.cyl10, M(x, y + 0.86, z, ry, 0.26, 0.05, 0.26), COL.bronzeDark);
    lit.add(TPL.cyl6, M(x, y + 0.92, z, ry, 0.19, 0.07, 0.19), COL.bronze);
  };

  // DC44 OBJECTS: slatted bench. Cast bronze end frames (leg, armrest, back
  // post), teak slat seat and reclined back as cutout cards with real gaps,
  // two under-rails, and a bin at one end on about half the benches.
  const bench = (x, z, ry) => {
    if (!free(x, z, 1)) return false;
    claim(x, z, 1, 0.6);
    const y = groundAt(x, z);
    const ax = Math.cos(ry), az = -Math.sin(ry), nx = Math.sin(ry), nz = Math.cos(ry);
    for (const s of [-0.86, 0.86]) {
      const ex = x + ax * s, ez = z + az * s;
      lit.add(TPL.box, M(ex, y + 0.23, ez, ry, 0.07, 0.46, 0.5), COL.bronzeDark);
      lit.add(TPL.box, M(ex, y + 0.64, ez, ry, 0.08, 0.05, 0.5), COL.bronze);
      lit.add(TPL.box, M(ex + nx * 0.24, y + 0.7, ez + nz * 0.24, ry, 0.06, 0.52, 0.06, 0.15), COL.bronzeDark);
    }
    for (const s of [-0.18, 0.18]) lit.add(TPL.box, M(x + nx * s, y + 0.41, z + nz * s, ry, 1.72, 0.04, 0.04), COL.bronzeDark);
    deco.add(TPL.plane, M(x, y + 0.46, z, ry, 1.72, 0.5, 1, -Math.PI / 2), WHITE, faRect(FA.slats));
    deco.add(TPL.plane, M(x + nx * 0.25, y + 0.78, z + nz * 0.25, ry, 1.72, 0.36, 1, 0.15), WHITE, faRect(FA.slats));
    if (hr(x, z, 1) < 0.5) {
      const e = hr(x, z, 2) < 0.5 ? -1.3 : 1.3;
      bin(x + ax * e, z + az * e, ry);
    }
    return true;
  };

  // DC44 OBJECTS: granite planter (jointed panels, coping) holding a dense
  // hedge core with leafy cutout cards: two long cards lining the coping,
  // a top card, crossed tufts and bougainvillea or white blooms. The RNG
  // draws are the same, in the same order, as the old blob planter.
  const planter = (x, z, ry, len = 3) => {
    if (!free(x, z, len * 0.55)) return false;
    claim(x, z, len * 0.55, len * 0.45);
    const y = groundAt(x, z);
    const ax = Math.cos(ry), az = -Math.sin(ry), nx = Math.sin(ry), nz = Math.cos(ry);
    deco.add(TPL.box, M(x, y + 0.35, z, ry, len, 0.7, 1.1), WHITE, faRect(FA.granite));
    lit.add(TPL.box, M(x, y + 0.72, z, ry, len + 0.12, 0.06, 1.22), COL.sand);
    lit.add(TPL.box, M(x, y + 0.86, z, ry, len - 0.24, 0.24, 0.84), mul(COL.shrub, 0.5));
    const tone = 0.85 + hr(x, z, 3) * 0.3;
    for (const s of [-1, 1]) deco.add(TPL.plane, M(x + nx * 0.4 * s, y + 1.0, z + nz * 0.4 * s, ry, len - 0.12, 0.6, 1, 0.2 * s), mul(WHITE, tone), faRect(FA.leaf));
    deco.add(TPL.plane, M(x, y + 1.12, z, ry, len - 0.1, 0.95, 1, -Math.PI / 2), mul(WHITE, tone), faRect(FA.top));
    const n = Math.round(len * 1.6);
    for (let i = 0; i < n; i++) {
      const s = (i / (n - 1) - 0.5) * (len - 0.5);
      const px = x + ax * s, pz = z + az * s;
      const big = 0.32 + rnd() * 0.18;
      const a = rnd() * 3, h = 0.5 + big;
      for (const q of [0, Math.PI / 2]) deco.add(TPL.plane, M(px, y + 0.78 + h * 0.5, pz, ry + a + q, 0.9, h, 1), mul(WHITE, tone), faRect(FA.leaf));
      if (rnd() < 0.7) {
        const ox = (rnd() - 0.5) * 0.4, oz = (rnd() - 0.5) * 0.4, b = rnd() * 3;
        const cell = faRect(rnd() < 0.75 ? FA.bloom : FA.white);
        for (const q of [0, Math.PI / 2]) deco.add(TPL.plane, M(px + ox, y + 1.02 + big * 0.3, pz + oz, b + q, 0.8, 0.6, 1), WHITE, cell);
      }
    }
    return true;
  };

  // Wayfinding totem: bronze-framed pylon with sign faces front and back.
  const totem = (x, z, ry, front, back) => {
    if (!free(x, z, 0.8, { spine: true })) return false;
    claim(x, z, 0.8, 0.4);
    const y = groundAt(x, z);
    lit.add(TPL.box, M(x, y + 1.4, z, ry, 0.95, 2.8, 0.22), COL.bronzeDark);
    lit.add(TPL.box, M(x, y + 2.86, z, ry, 1.05, 0.08, 0.3), COL.bronze);
    const fx = Math.sin(ry) * 0.115, fz = Math.cos(ry) * 0.115;
    signs.add(TPL.plane, M(x + fx, y + 1.95, z + fz, ry, 0.82, 0.82, 1), [1, 1, 1], signRect(front));
    signs.add(TPL.plane, M(x - fx, y + 1.95, z - fz, ry + Math.PI, 0.82, 0.82, 1), [1, 1, 1], signRect(back));
    const s2f = (front + 3) % 8, s2b = (back + 5) % 8;
    signs.add(TPL.plane, M(x + fx, y + 1.05, z + fz, ry, 0.82, 0.82, 1), [1, 1, 1], signRect(s2f));
    signs.add(TPL.plane, M(x - fx, y + 1.05, z - fz, ry + Math.PI, 0.82, 0.82, 1), [1, 1, 1], signRect(s2b));
    glow.add(TPL.box, M(x, y + 0.08, z, ry, 1.0, 0.04, 0.3), mul(COL.cyan, 0.6));
    return true;
  };

  // Kiosk: cream and bronze cabin, overhanging roof, lit counter and sign.
  const kiosk = (x, z, ry, sign) => {
    if (!free(x, z, 2.4)) return false;
    claim(x, z, 2.4, 0); // its footprint is the breakable one below
    begin();
    const y = groundAt(x, z);
    const fx = Math.sin(ry), fz = Math.cos(ry);
    // DC44 OBJECTS: panelled walls, lit shelves behind the counter, striped
    // awning with a scalloped hem, side lightbox menu, two stools and a bin.
    const ax = Math.cos(ry), az = -Math.sin(ry);
    deco.add(TPL.box, M(x, y + 1.3, z, ry, 2.6, 2.6, 2.2), WHITE, faRect(FA.panel));
    lit.add(TPL.box, M(x, y + 0.15, z, ry, 2.7, 0.3, 2.3), COL.bronzeDark);
    lit.add(TPL.box, M(x + fx * 0.3, y + 2.75, z + fz * 0.3, ry, 3.4, 0.18, 3.0), COL.bronze);
    lit.add(TPL.box, M(x + fx * 1.25, y + 1.05, z + fz * 1.25, ry, 2.5, 0.08, 0.5), COL.granite);
    glow.add(TPL.box, M(x + fx * 1.11, y + 1.7, z + fz * 1.11, ry, 2.2, 0.85, 0.02), COL.counter);
    shine.add(TPL.plane, M(x + fx * 1.125, y + 1.7, z + fz * 1.125, ry, 2.12, 0.8, 1), WHITE, faRect(FA.display));
    for (const s of [-1.12, 1.12]) lit.add(TPL.box, M(x + fx * 1.13 + ax * s, y + 1.7, z + fz * 1.13 + az * s, ry, 0.06, 0.9, 0.04), COL.bronzeDark);
    deco.add(TPL.plane, M(x + fx * 1.5, y + 2.3, z + fz * 1.5, ry, 2.7, 0.9, 1, -1.05), WHITE, faRect(FA.awning));
    shine.add(TPL.plane, M(x + ax * 1.315, y + 1.55, z + az * 1.315, ry + Math.PI / 2, 0.9, 1.1, 1), mul(WHITE, 0.9), faRect(FA.menu));
    for (const s of [-0.65, 0.65]) {
      const sx = x + fx * 1.85 + ax * s, sz = z + fz * 1.85 + az * s;
      lit.add(TPL.cyl6, M(sx, y + 0.36, sz, 0, 0.03, 0.72, 0.03), COL.steel);
      lit.add(TPL.cyl10, M(sx, y + 0.74, sz, 0, 0.17, 0.05, 0.17), COL.teak);
      lit.add(TPL.cyl6, M(sx, y + 0.03, sz, 0, 0.14, 0.04, 0.14), mul(COL.steel, 0.6));
    }
    bin(x + ax * 1.75 + fx * 0.6, z + az * 1.75 + fz * 0.6, ry + Math.PI / 2);
    glow.add(TPL.box, M(x + fx * 1.75, y + 2.64, z + fz * 1.75, ry, 3.3, 0.04, 0.06), COL.warm);
    lit.add(TPL.box, M(x, y + 3.25, z, ry, 1.15, 0.85, 0.12), COL.bronzeDark);
    signs.add(TPL.plane, M(x + fx * 0.07, y + 3.25, z + fz * 0.07, ry, 0.8, 0.8, 1), [1, 1, 1], signRect(sign));
    signs.add(TPL.plane, M(x - fx * 0.07, y + 3.25, z - fz * 0.07, ry + Math.PI, 0.8, 0.8, 1), [1, 1, 1], signRect(15));
    pool.add(TPL.pool, M(x + fx * 2.2, y + 0.06, z + fz * 2.2, 0, 4, 1, 4), mul(COL.warm, 0.5));
    end("dubai-kiosk-", x, z, 1.6, 1.8, 8);
    return true;
  };

  // Cafe patio: timber deck, low planter edge, tables with chairs, square
  // parasols and table lanterns. (x, z) is the deck centre, w x d metres.
  const patio = (x, z, ry, w, d) => {
    const r = Math.hypot(w, d) / 2;
    if (!free(x, z, r * 0.8)) return false;
    claim(x, z, r * 0.8, 0);
    const y = groundAt(x, z);
    const loc = (u, v) => [x + Math.cos(ry) * u + Math.sin(ry) * v, z - Math.sin(ry) * u + Math.cos(ry) * v];
    lit.add(TPL.box, M(x, y + 0.06, z, ry, w, 0.12, d), COL.deck);
    // DC44 OBJECTS: jointed granite edge planters with a hedge core, a top
    // card and crossed leafy or flowering tufts (same RNG draws as the blobs).
    for (const v of [-d / 2, d / 2]) {
      const [px, pz] = loc(0, v);
      deco.add(TPL.box, M(px, y + 0.3, pz, ry, w, 0.6, 0.35), WHITE, faRect(FA.granite));
      lit.add(TPL.box, M(px, y + 0.68, pz, ry, w - 0.1, 0.16, 0.28), mul(COL.shrub, 0.5));
      deco.add(TPL.plane, M(px, y + 0.77, pz, ry, w - 0.05, 0.42, 1, -Math.PI / 2), WHITE, faRect(FA.top));
      for (let i = 0; i < Math.round(w / 0.9); i++) {
        const [bx, bz] = loc(-w / 2 + 0.45 + i * 0.9, v);
        const a = rnd() * 3, cell = faRect(rnd() < 0.2 ? FA.bloom : FA.leaf);
        for (const q of [0, Math.PI / 2]) deco.add(TPL.plane, M(bx, y + 0.86, bz, a + q, 0.7, 0.52, 1), WHITE, cell);
      }
    }
    // Chalk A-board menu on the deck corner.
    {
      const [mx, mz] = loc(w / 2 - 0.4, -d / 2 + 0.6);
      for (const s of [-1, 1]) {
        const ox = Math.sin(ry) * 0.1 * s, oz = Math.cos(ry) * 0.1 * s;
        deco.add(TPL.plane, M(mx + ox, y + 0.57, mz + oz, ry + (s < 0 ? Math.PI : 0), 0.55, 0.8, 1, -0.13), WHITE, faRect(FA.menu));
      }
    }
    const cols = Math.max(1, Math.floor(w / 3.2)), rows = Math.max(1, Math.floor(d / 3.2));
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++) {
        const [tx, tz] = loc(-w / 2 + (i + 0.5) * (w / cols), -d / 2 + (j + 0.5) * (d / rows));
        const ty = y + 0.12;
        lit.add(TPL.cyl6, M(tx, ty + 0.37, tz, 0, 0.04, 0.74, 0.04), COL.steel);
        lit.add(TPL.cyl10, M(tx, ty + 0.75, tz, 0, 0.42, 0.03, 0.42), COL.white);
        glow.add(TPL.cyl6, M(tx, ty + 0.84, tz, 0, 0.06, 0.14, 0.06), COL.lantern);
        for (let c = 0; c < 4; c++) {
          const a = ry + (c * Math.PI) / 2 + Math.PI / 4;
          const cx = tx + Math.sin(a) * 0.72, cz = tz + Math.cos(a) * 0.72;
          deco.add(TPL.box, M(cx, ty + 0.45, cz, a, 0.42, 0.05, 0.42), WHITE, faRect(FA.rattan));
          deco.add(TPL.box, M(cx + Math.sin(a) * 0.2, ty + 0.68, cz + Math.cos(a) * 0.2, a, 0.42, 0.42, 0.04), WHITE, faRect(FA.rattan));
          lit.add(TPL.box, M(cx, ty + 0.22, cz, a, 0.36, 0.44, 0.36), mul(COL.steel, 0.5));
        }
        if ((i + j) % 2 === 0 || !mobile) {
          lit.add(TPL.cyl6, M(tx, ty + 1.3, tz, 0, 0.035, 2.6, 0.035), COL.bronze);
          lit.add(TPL.cone4, M(tx, ty + 2.65, tz, ry, 1.75, 0.55, 1.75), COL.cream);
          // Valance round the square canopy (half side 1.75 * 0.707).
          for (let k = 0; k < 4; k++) {
            const va = ry + (k * Math.PI) / 2;
            deco.add(TPL.plane, M(tx + Math.sin(va) * 1.235, ty + 2.27, tz + Math.cos(va) * 1.235, va, 2.47, 0.2, 1), WHITE, faRect(FA.valance));
          }
          glow.add(TPL.box, M(tx, ty + 2.3, tz, ry, 0.5, 0.03, 0.5), mul(COL.warm, 0.7));
        }
        pool.add(TPL.pool, M(tx, ty + 0.02, tz, 0, 2.4, 1, 2.4), mul(COL.warm, 0.4));
      }
    footprints.push({ x, z, r: Math.min(w, d) / 2 });
    return true;
  };

  // Polished mosaic medallion or runner (decal just above the paving).
  const medallion = (x, z, r) => {
    const y = groundAt(x, z);
    mosaic.add(TPL.disc, M(x, y + 0.035, z, 0, r, 1, r), [1, 1, 1]);
    lit.add(TPL.cyl10, M(x, y + 0.02, z, 0, r + 0.35, 0.04, r + 0.35), COL.bronze);
  };
  const runner = (x, z, ry, len, w) => {
    const y = groundAt(x, z);
    mosaic.add(TPL.plane, M(x, y + 0.035, z, ry, w, len, 1, -Math.PI / 2), [1, 1, 1]);
  };

  // A spot for edge furniture next to the bridge and landmarks: dry, off the
  // carriageways and WORLD's blocks, clear of what is placed. The bridge deck
  // and landmark margins are allowed here (free() keeps them open).
  const edgeOk = (x, z, r) => {
    if (inRect(x, z, BRIDGE, 0)) return x > BRIDGE[0] + 0.5 && x < BRIDGE[1] - 0.5;
    if (inPoly(x, z, LAKE) || distPoly(x, z, LAKE) < 1.2 + r) return false;
    if (onRoad(x, z, 0.8 + r) || inBuilding(x, z, 0.3 + r)) return false;
    for (const rc of RECTS) if (inRect(x, z, rc, 0.3 + r)) return false;
    for (const t of taken) if (Math.hypot(t.x - x, t.z - z) < t.r + r) return false;
    return true;
  };
  // Dark steel bollard with a bronze collar and a faint cap light.
  const bollard = (x, z) => {
    if (!edgeOk(x, z, 0.25)) return false;
    claim(x, z, 0.25, 0.14);
    const y = groundAt(x, z);
    lit.add(TPL.cyl10, M(x, y + 0.45, z, 0, 0.11, 0.9, 0.11), COL.black);
    lit.add(TPL.cyl10, M(x, y + 0.72, z, 0, 0.122, 0.06, 0.122), COL.bronze);
    lit.add(TPL.cyl10, M(x, y + 0.93, z, 0, 0.12, 0.05, 0.12), mul(COL.black, 1.4));
    glow.add(TPL.cyl6, M(x, y + 0.97, z, 0, 0.07, 0.02, 0.07), mul(COL.lantern, 0.8));
    return true;
  };
  const bollardRow = (x0, z0, x1, z1, step) => {
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / step));
    for (let i = 0; i <= n; i++) bollard(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n);
  };
  // Planter with a warm LED band under the coping and a soft wash.
  const litPlanter = (x, z, ry, len) => {
    if (!planter(x, z, ry, len)) return false;
    const y = groundAt(x, z);
    for (const s of [-1, 1]) {
      const ox = Math.sin(ry) * 0.58 * s, oz = Math.cos(ry) * 0.58 * s;
      glow.add(TPL.box, M(x + ox, y + 0.64, z + oz, ry, len - 0.1, 0.05, 0.03), COL.warm);
    }
    pool.add(TPL.pool, M(x, y + 0.05, z, 0, len * 0.9, 1, len * 0.9), mul(COL.warm, 0.32));
    return true;
  };
  // Monument sign: granite plinth, dark bronze slab, bilingual faces both
  // sides (readable from either camera direction) and a lit base.
  const monument = (x, z, ry, front, back) => {
    if (!edgeOk(x, z, 1.4)) return false;
    claim(x, z, 1.4, 0.9);
    const y = groundAt(x, z);
    const fx = Math.sin(ry), fz = Math.cos(ry);
    lit.add(TPL.box, M(x, y + 0.2, z, ry, 2.8, 0.4, 0.9), COL.granite);
    lit.add(TPL.box, M(x, y + 0.42, z, ry, 2.9, 0.05, 1.0), COL.sand);
    lit.add(TPL.box, M(x, y + 1.35, z, ry, 1.6, 1.85, 0.26), COL.bronzeDark);
    lit.add(TPL.box, M(x, y + 2.3, z, ry, 1.72, 0.07, 0.34), COL.bronze);
    signs.add(TPL.plane, M(x + fx * 0.135, y + 1.4, z + fz * 0.135, ry, 1.4, 1.4, 1), [1, 1, 1], signRect(front));
    signs.add(TPL.plane, M(x - fx * 0.135, y + 1.4, z - fz * 0.135, ry + Math.PI, 1.4, 1.4, 1), [1, 1, 1], signRect(back));
    for (const s of [-1, 1]) glow.add(TPL.box, M(x + fx * 0.48 * s, y + 0.43, z + fz * 0.48 * s, ry, 2.6, 0.03, 0.04), COL.warm);
    pool.add(TPL.pool, M(x, y + 0.05, z, 0, 3.2, 1, 3.2), mul(COL.warm, 0.4));
    return true;
  };

  // ---- placement -----------------------------------------------------------
  // 0. Opera approach, bridge heads and Mall doors first so they win their
  // spots: lit planter avenue, dark bollards, bilingual monument signs.
  monument(-97, 37, 0, 20, 16);
  for (let x = -120; x <= -76; x += 8.8) {
    if (Math.abs(x + 97) < 4) continue; // keep the lobby axis open
    litPlanter(x, 43.4, 0, 3.2);
    litPlanter(x, 31, 0, 3.2);
  }
  bollardRow(-121, 46, -101, 46, 2.2);
  bollardRow(-93, 46, -74, 46, 2.2);
  totem(-72, 38, -Math.PI / 2, 3, 4);
  // Bridge heads (terrace, y 3): bollard lines with a gap for the walkway.
  for (const z of [-51.5, 19.5]) { bollardRow(108, z, 113, z, 1.7); bollardRow(125, z, 130, z, 1.7); }
  monument(106, -53, Math.PI / 2, 17, 17);
  monument(132, 21, -Math.PI / 2, 17, 17);
  // Mall front doors (x 58 drop-off, x 119 terrace) and back drop-off.
  monument(44, -78, 0, 18, 1);
  bollardRow(48, -79.5, 68, -79.5, 2.2);
  bollardRow(110, -79.5, 128, -79.5, 2.2);
  monument(100, -146, Math.PI, 23, 18);
  bollardRow(78, -143.5, 100, -143.5, 2.2);
  monument(-40, 46, 2.2, 19, 21);

  // 1. Boulevard sidewalks: lit palms and lamps both sides, benches between.
  const bStep = mobile ? 22 : 15;
  for (const off of [-15.5, 15.5]) {
    const pts = loopPoints(off, bStep);
    for (let i = 0; i < pts.length; i += 2) {
      const x = pts[i], z = pts[i + 1];
      palm(x, z);
      const j = (i + 2) % pts.length;
      const mx = (x + pts[j]) / 2, mz = (z + pts[j + 1]) / 2;
      const ang = Math.atan2(pts[j] - x, pts[j + 1] - z);
      if ((i / 2) % 2 === 0) lamp(mx, mz);
      else if (rnd() < 0.7 * dense) {
        const nx = Math.sign(off) * Math.cos(ang) * 1.6, nz = -Math.sign(off) * Math.sin(ang) * 1.6;
        bench(mx + nx, mz + nz, ang + Math.PI / 2 + (off > 0 ? Math.PI : 0));
      }
    }
  }

  // 2. Lake promenade: palms on the land side, lamps and benches facing the water.
  const cx = LAKE.filter((_, i) => i % 2 === 0).reduce((a, b) => a + b, 0) / (LAKE.length / 2);
  const cz = LAKE.filter((_, i) => i % 2 === 1).reduce((a, b) => a + b, 0) / (LAKE.length / 2);
  const shore = (off, step) => {
    const out = [];
    for (let i = 0; i < LAKE.length; i += 2) {
      const ax = LAKE[i], az = LAKE[i + 1];
      const bx = LAKE[(i + 2) % LAKE.length], bz = LAKE[(i + 3) % LAKE.length];
      const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / step));
      for (let k = 0; k < n; k++) {
        const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n;
        const dx = x - cx, dz = z - cz, l = Math.hypot(dx, dz) || 1;
        // Push out along the edge normal, bent towards the radial direction.
        let nx = bz - az, nz = -(bx - ax);
        const nl = Math.hypot(nx, nz) || 1;
        nx /= nl; nz /= nl;
        if (nx * dx + nz * dz < 0) { nx = -nx; nz = -nz; }
        const ux = nx * 0.7 + (dx / l) * 0.3, uz = nz * 0.7 + (dz / l) * 0.3, ul = Math.hypot(ux, uz);
        out.push(x + (ux / ul) * off, z + (uz / ul) * off, Math.atan2(-ux, -uz));
      }
    }
    return out;
  };
  const sStep = mobile ? 13 : 9;
  const sp = shore(11, sStep);
  for (let i = 0; i < sp.length; i += 3) palm(sp[i], sp[i + 1]);
  const sl = shore(4.5, sStep);
  for (let i = 0; i < sl.length; i += 3) {
    const k = i / 3;
    if (k % 2 === 0) lamp(sl[i], sl[i + 1]);
    else bench(sl[i], sl[i + 1], sl[i + 2]);
  }

  // 3. Spawn plaza west of the Opera: mosaic, cafe, kiosks, wayfinding.
  medallion(-141, 48, 4.2);
  runner(-141, 85, 0, 30, 3);
  totem(-131, 57, -2.25 + Math.PI, 0, 3);
  totem(-145, 70, Math.PI / 2, 4, 6);
  patio(-150, 96, 0, 9, 7);
  kiosk(-128, 38, -Math.PI / 2, 8);
  kiosk(-152, 32, Math.PI / 2, 10);
  for (const [x, z, ry] of [[-128, 78, 0], [-155, 60, Math.PI / 2], [-128, 100, 0], [-150, 112, 0]]) planter(x, z, ry, 3.2);
  for (let z = 26; z <= 116; z += 15) { palm(-158, z); palm(-124, z + 7); }

  // 4. Burj Park between the tower and the lake.
  medallion(-83, -58, 5.5);
  for (let x = -112; x <= -54; x += 11) { palm(x, -63); if (rnd() < 0.8) planter(x + 5, -55, 0, 3); }
  patio(-104, -52, 0, 10, 7);
  totem(-70, -60, Math.PI, 0, 4);
  kiosk(-48, -64, -Math.PI / 2, 13);
  for (let z = -130; z <= -74; z += 12) { palm(-124, z); palm(-42, z + 6); lamp(-126, z + 6); }

  // 5. Central spine north and south: double palm rows framing the sightline.
  for (const [z0, z1] of [[-152, -66], [80, 152]]) {
    for (let z = z0; z <= z1; z += mobile ? 14 : 10) {
      palm(-9, z, { spine: true });
      palm(9, z + 5, { spine: true });
    }
    runner(0, (z0 + z1) / 2, 0, z1 - z0, 4.5);
    for (let z = z0 + 6; z <= z1; z += 20) { planter(-15, z, Math.PI / 2, 3.5); planter(15, z + 10, Math.PI / 2, 3.5); }
  }
  medallion(0, -110, 4);
  medallion(0, 118, 4);
  totem(6, -80, 0, 1, 0);
  totem(-6, 92, Math.PI, 4, 3);
  kiosk(-20, -128, Math.PI / 2, 9);
  kiosk(20, 132, -Math.PI / 2, 11);
  patio(-26, 104, Math.PI / 2, 10, 7);
  patio(26, -100, Math.PI / 2, 9, 7);

  // 6. Mall forecourt along the north shore (waiting crowds, taxi signs).
  for (let x = 22; x <= 98; x += 19) patio(x, -72, 0, 8, 5.5);
  totem(44, -64, 0, 6, 1);
  totem(92, -64, 0, 2, 4);
  kiosk(12, -74, 0, 8);

  // 7. Souk Al Bahar waterfront and the Opera district promenade.
  for (const [x, z] of [[40, 86], [62, 76], [84, 66]]) patio(x, z, -0.45, 9, 6);
  kiosk(92, 92, Math.PI, 12);
  totem(96, 72, -Math.PI / 2, 2, 0);
  for (const [x, z] of [[-30, 70], [-50, 58]]) patio(x, z, 0.5, 8, 6);
  kiosk(-62, 84, Math.PI / 2, 10);
  medallion(-45, 92, 4.5);
  totem(-66, 112, Math.PI / 2, 3, 4);
  for (let x = -116; x <= -76; x += 10) { palm(x, 118); planter(x + 5, 126, 0, 3); }
  for (let z = 50; z <= 104; z += 12) palm(-66, z);

  // 8. Terrace between Souk and Mall (y 3) and the east bank.
  for (let z = -76; z <= -54; z += 11) { palm(102, z); palm(138, z); }
  for (let z = 20; z <= 30; z += 10) { palm(100, z); palm(136, z); }
  totem(130, -54, Math.PI, 1, 2);
  for (let z = -40; z <= 24; z += 12) { palm(156, z); lamp(155, z + 6); }

  // 9. Fill gaps inside the loop and on the outer blocks' frontage.
  const fillers = mobile ? 45 : 150;
  for (let n = 0, tries = 0; n < fillers && tries < fillers * 25; tries++) {
    const x = (rnd() - 0.5) * 2 * (LOOP.hx + 40), z = (rnd() - 0.5) * 2 * (LOOP.hz + 40);
    const kind = rnd();
    const ok = kind < 0.45 ? palm(x, z) : kind < 0.75 ? planter(x, z, rnd() < 0.5 ? 0 : Math.PI / 2, 2.6 + rnd()) : kind < 0.9 ? bench(x, z, rnd() * 6.28) : lamp(x, z);
    if (ok) n++;
  }

  // ---- bridge festoons --------------------------------------------------------
  // Warm bulb strings over the Souk bridge, hung from GROUND's lamp posts
  // (balustrades x 110.25 / 127.75, a lamp every 12 m from 6 m into the span
  // over water). Scallops along each side, strings straight across at every
  // lamp pair and a zigzag between pairs; fine dark cables, drop wires, bulbs
  // and soft halos. All merged into the existing lit / glow / pool batches.
  {
    const BY = groundAt((BRIDGE[0] + BRIDGE[1]) / 2, (BRIDGE[2] + BRIDGE[3]) / 2) || 3;
    let zA = null;
    const spans = [];
    for (let z = BRIDGE[2]; z <= BRIDGE[3] + 0.01; z += 1) {
      const w = inPoly(BRIDGE[0] - 0.5, z, LAKE) || inPoly(BRIDGE[1] + 0.5, z, LAKE) || inPoly((BRIDGE[0] + BRIDGE[1]) / 2, z, LAKE);
      if (w && zA === null) zA = z;
      if ((!w || z >= BRIDGE[3]) && zA !== null) { spans.push([zA - 1, Math.min(BRIDGE[3], z)]); zA = null; }
    }
    const XW = BRIDGE[0] + 0.32, XE = BRIDGE[1] - 0.32, YA = BY + 4.22;
    const step = mobile ? 0.78 : 0.56;
    const BULBS = [mul(COL.lantern, 2.3), mul(COL.warm, 2.1), mul(COL.counter, 2.4), mul(COL.amber, 1.9)];
    const cable = mul(COL.black, 0.8);
    let nb = 0;
    // One string a -> b with parabolic sag: cable segments plus hanging bulbs.
    const string = (ax, ay, az, bx, by, bz, sag) => {
      const L = Math.hypot(bx - ax, bz - az);
      const n = Math.max(2, Math.round(L / step));
      const pt = (t) => [ax + (bx - ax) * t, ay + (by - ay) * t - sag * 4 * t * (1 - t), az + (bz - az) * t];
      const segEvery = 2;
      for (let i = 0; i < n; i += segEvery) {
        const p0 = pt(i / n), p1 = pt(Math.min(n, i + segEvery) / n);
        const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
        const h = Math.hypot(dx, dz), len = Math.hypot(h, dy);
        lit.add(TPL.box, M((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2, Math.atan2(dx, dz), 0.022, 0.022, len + 0.02, -Math.atan2(dy, h)), cable);
      }
      for (let i = 1; i < n; i++) {
        const [x, y, z] = pt(i / n);
        const c = BULBS[nb++ % BULBS.length];
        // bulb hangs from its socket just under the cable
        glow.add(TPL.bulb, M(x, y - 0.085, z, nb * 0.7, 0.045, 0.075, 0.045), c, null, true);
        if (i % (mobile ? 3 : 2) === 0) pool.add(TPL.halo, M(x, y - 0.085, z, nb * 0.37, 0.3, 0.3, 0.3), mul(COL.warm, 0.55), null, true);
      }
    };
    for (const [z0, z1] of spans) {
      const lamps = [];
      for (let z = z0 + 6; z < z1 - 2; z += 12) lamps.push(z);
      for (let i = 0; i < lamps.length; i++) {
        const z = lamps[i];
        // bronze clamp collars where the strings tie onto the posts
        for (const x of [BRIDGE[0] + 0.2, BRIDGE[1] - 0.2]) lit.add(TPL.box, M(x, YA, z, 0, 0.22, 0.12, 0.22), COL.bronzeDark);
        string(XW, YA, z, XE, YA, z, 1.25);
        pool.add(TPL.pool, M((XW + XE) / 2, BY + 0.05, z, 0, 6.5, 1, 6.5), mul(COL.warm, 0.22));
        if (i + 1 < lamps.length) {
          const zn = lamps[i + 1];
          string(XW, YA, z, XW, YA, zn, 0.75);
          string(XE, YA, z, XE, YA, zn, 0.75);
          if (!mobile) {
            const flip = i % 2 === 0;
            string(flip ? XW : XE, YA, z, flip ? XE : XW, YA, zn, 1.5);
          }
        }
      }
    }
  }

  // ---- meshes --------------------------------------------------------------
  const tiles = [];
  const FINE_RANGE = mobile ? 0.45 : 0.55;
  const add = (list, order = 0) => {
    for (const m of list) {
      const bs = m.geometry.boundingSphere;
      m.renderOrder = order;
      const t = { m, x: bs.center.x, y: bs.center.y, z: bs.center.z, r: bs.radius, k: m.userData.fine ? FINE_RANGE : 1 };
      tiles.push(t);
      tileOf.set(m, t);
      root.add(m);
    }
  };
  // DC51 PALM: tile entry per mesh, so a fallen palm can widen its range.
  const tileOf = new Map();
  const litMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.05, side: T.DoubleSide });
  add(lit.meshes(litMat, "dubai-life-lit"));
  // DC44 PALMS: one leaf-cutout and one bark material (each one draw after
  // dubai-batch.js merges the tiles).
  const palmMat = palmMaterials(mobile);
  add(palmLeaf.meshes(palmMat?.leaf ?? litMat, "dubai-life-palm-leaf"));
  add(palmBark.meshes(palmMat?.bark ?? litMat, "dubai-life-palm-bark"));
  add(glow.meshes(new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), "dubai-life-glow"));
  add(pool.meshes(
    new T.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    }),
    "dubai-life-pools",
  ), 2);
  let atlas = null, tile = null;
  try { atlas = signAtlas(); tile = mosaicTexture(); } catch (e) { console.warn("dubai life textures", e); }
  // DC43 SPEED: static wayfinding tiles; the name avoids "sign" so
  // dubai-batch.js merges them into one draw like the other life tiles.
  add(signs.meshes(new T.MeshBasicMaterial({ map: atlas, color: 0xd8d8d8, vertexColors: true, toneMapped: false }), "dubai-life-wayfinding"));
  add(mosaic.meshes(
    new T.MeshStandardMaterial({
      map: tile, vertexColors: true, roughness: 0.22, metalness: 0.15,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    }),
    "dubai-life-mosaic",
  ));
  // DC44 OBJECTS: one furniture atlas, two materials (two merged draws).
  let furn = null;
  try { furn = furnitureAtlas(); } catch (e) { console.warn("dubai furniture atlas", e); }
  add(deco.meshes(
    new T.MeshStandardMaterial({ map: furn, vertexColors: true, roughness: 0.8, metalness: 0.05, alphaTest: 0.5, side: T.DoubleSide }),
    "dubai-life-deco",
  ));
  add(shine.meshes(new T.MeshBasicMaterial({ map: furn, vertexColors: true, toneMapped: false }), "dubai-life-shine"));
  // Ground-level detail range; it widens as the camera climbs so the overhead
  // and opening aerial views still show the whole district.
  const NEAR = mobile ? 72 : 112;
  const range = (camera) => NEAR + Math.max(0, camera.position.y - 12) * 1.6;
  const cullTiles = (camera) => {
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    const R = range(camera);
    for (const t of tiles) {
      const d = Math.hypot(t.x - cx, t.y - cy, t.z - cz) - t.r;
      t.m.visible = d < R * t.k;
    }
  };

  // ---- pedestrians ---------------------------------------------------------
  // Low-poly human parts. Each part carries a swing (x: signed amount, y:
  // pivot height) so legs swing from the hip and arms (with hands) from the
  // shoulder in the vertex shader, driven by one per-instance stride value.
  // Body meshes take the clothing colour, the head mesh the skin colour.
  const part = (g, m, shade, sw = 0, py = 0) => {
    const b = new Batch();
    b.add(g, m, shade);
    b.sw = sw; b.py = py;
    return b;
  };
  const join = (parts) => {
    const b = new Batch();
    const s = [];
    for (const p of parts) {
      b.p.push(...p.p); b.n.push(...p.n); b.c.push(...p.c);
      for (let i = 0; i < p.p.length / 3; i++) s.push(p.sw, p.py);
    }
    const g = b.mesh(null, "").geometry;
    g.setAttribute("swing", new T.Float32BufferAttribute(s, 2));
    return g;
  };
  const open = (rt, rb, seg) => flat(new T.CylinderGeometry(rt, rb, 1, seg, 1, true));
  const LEG = open(1, 0.72, 5), ARM = open(1, 0.78, 5), TORSO = open(1, 0.8, 7), ROBE = open(0.62, 1, 8);
  const DRAPE = open(1, 1.65, 6), NECK = open(1, 1, 5);
  const HEAD = flat(new T.SphereGeometry(1, 6, 4));
  const HAIR = flat(new T.SphereGeometry(1, 6, 2, 0, Math.PI * 2, 0, 1.25));
  const SHELL = flat(new T.SphereGeometry(1, 6, 4, Math.PI / 2 + 0.95, Math.PI * 2 - 1.9));
  const HAND = flat(new T.OctahedronGeometry(1, 0));
  const pale = [1, 1, 1], dim = [0.42, 0.42, 0.48], shoe = [0.2, 0.19, 0.2], hair = [0.22, 0.17, 0.14];
  const HIP = 0.9, SHO = 1.42;
  const trousersGeo = join([
    part(TPL.box, M(-0.1, 0.045, 0.045, 0, 0.11, 0.09, 0.26), shoe, 1, HIP),
    part(TPL.box, M(0.1, 0.045, 0.045, 0, 0.11, 0.09, 0.26), shoe, -1, HIP),
    part(LEG, M(-0.1, 0.5, 0, 0, 0.085, 0.84, 0.095), dim, 1, HIP),
    part(LEG, M(0.1, 0.5, 0, 0, 0.085, 0.84, 0.095), dim, -1, HIP),
    part(TPL.box, M(0, 0.93, 0, 0, 0.33, 0.17, 0.2), dim),
    part(TORSO, M(0, 1.18, 0, 0, 0.2, 0.52, 0.125), pale),
    part(TPL.blob, M(0, 1.42, 0, 0, 0.22, 0.085, 0.13), pale),
    part(ARM, M(-0.255, 1.14, 0, 0, 0.055, 0.58, 0.06, 0, -0.06), pale, -0.75, SHO),
    part(ARM, M(0.255, 1.14, 0, 0, 0.055, 0.58, 0.06, 0, 0.06), pale, 0.75, SHO),
  ]);
  const robeGeo = join([
    part(TPL.box, M(-0.09, 0.04, 0.09, 0, 0.1, 0.08, 0.22), shoe, 0.5, HIP),
    part(TPL.box, M(0.09, 0.04, 0.09, 0, 0.1, 0.08, 0.22), shoe, -0.5, HIP),
    part(ROBE, M(0, 0.77, 0, 0, 0.29, 1.42, 0.22), pale),
    part(TPL.blob, M(0, 1.42, 0, 0, 0.21, 0.085, 0.13), pale),
    part(ARM, M(-0.245, 1.13, 0, 0, 0.07, 0.6, 0.075, 0, -0.07), pale, -0.5, SHO),
    part(ARM, M(0.245, 1.13, 0, 0, 0.07, 0.6, 0.075, 0, 0.07), pale, 0.5, SHO),
    // ghutra / shayla: open-faced shell over the head and a drape to the shoulders
    part(SHELL, M(0, 1.635, -0.006, 0, 0.122, 0.148, 0.128), pale),
    part(HAIR, M(0, 1.64, -0.002, 0, 0.125, 0.15, 0.13), pale),
    part(DRAPE, M(0, 1.47, -0.03, 0, 0.12, 0.3, 0.105), pale),
  ]);
  const headGeo = join([
    part(NECK, M(0, 1.5, 0, 0, 0.05, 0.13, 0.05), pale),
    part(HEAD, M(0, 1.625, 0.008, 0, 0.098, 0.122, 0.108), pale),
    part(HAIR, M(0, 1.645, -0.01, 0, 0.104, 0.112, 0.114), hair),
    part(HAND, M(-0.272, 0.815, 0, 0, 0.045, 0.07, 0.04), pale, -0.75, SHO),
    part(HAND, M(0.272, 0.815, 0, 0, 0.045, 0.07, 0.04), pale, 0.75, SHO),
  ]);
  // Soft contact shadow: a disc darker at the centre, multiplied onto the floor.
  const shadowGeo = (() => {
    const g = flat(new T.CircleGeometry(1, 10).rotateX(-Math.PI / 2));
    const p = g.attributes.position;
    const c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const k = 1 - 0.55 * Math.pow(Math.max(0, 1 - Math.hypot(p.getX(i), p.getZ(i))), 1.3);
      c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = k;
    }
    g.setAttribute("color", new T.BufferAttribute(c, 3));
    return g;
  })();

  // Walk paths: the promenade loop, both boulevard sidewalks, the spine and
  // the spawn plaza.
  const paths = [];
  const addPath = (pts, loop) => {
    let len = 0;
    const cum = [0];
    const n = pts.length / 2;
    for (let i = 1; i < (loop ? n + 1 : n); i++) {
      const a = (i - 1) % n, b = i % n;
      len += Math.hypot(pts[b * 2] - pts[a * 2], pts[b * 2 + 1] - pts[a * 2 + 1]);
      cum.push(len);
    }
    paths.push({ pts, cum, len, loop, n });
  };
  const prom = shore(7, 6);
  addPath(prom.filter((_, i) => i % 3 !== 2), true);
  addPath(loopPoints(-17.5, 8), true);
  addPath(loopPoints(17.5, 8), true);
  addPath([-4.5, -150, -4.5, -66], false);
  addPath([4.5, 80, 4.5, 152], false);
  addPath([-133, 28, -133, 114, -156, 114, -156, 28], true);
  addPath([20, -66, 100, -66], false);
  const totalLen = paths.reduce((a, p) => a + p.len, 0);
  const at = (p, s, out) => {
    s = p.loop ? ((s % p.len) + p.len) % p.len : Math.max(0, Math.min(p.len, s));
    let i = 1;
    while (i < p.cum.length - 1 && p.cum[i] < s) i++;
    const a = (i - 1) % p.n, b = i % p.n;
    const t = (s - p.cum[i - 1]) / Math.max(1e-6, p.cum[i] - p.cum[i - 1]);
    const ax = p.pts[a * 2], az = p.pts[a * 2 + 1], bx = p.pts[b * 2], bz = p.pts[b * 2 + 1];
    out.x = ax + (bx - ax) * t;
    out.z = az + (bz - az) * t;
    out.dx = bx - ax;
    out.dz = bz - az;
    return out;
  };

  const crowd = mobile ? 90 : 210;
  const people = [];
  const SHIRTS = [0x2d4f7c, 0xc9b79c, 0x7a2f35, 0x3f6b55, 0xe4d9c4, 0x5a5f69, 0xd27d4a, 0x93a9c9, 0x222831, 0xb84f6a];
  const SKIN = [0xe0b48f, 0xc08b62, 0x9a6643, 0x6e4a32, 0xf0cfb0];
  const makePerson = (kid = false) => {
    const robe = !kid && rnd() < 0.42;
    const kandura = robe && rnd() < 0.55;
    const body = new T.Color(robe ? (kandura ? 0xf3f1ec : 0x18171b) : pick(SHIRTS));
    const head = new T.Color(robe ? (kandura ? 0xf6f4ef : 0x141316) : pick(SKIN));
    const scale = kid ? 0.58 + rnd() * 0.12 : 0.92 + rnd() * 0.16;
    return { robe, body, head, scale, phase: rnd() * 10, x: 0, z: 0, yaw: 0 };
  };
  const walker = (person, p, side) => {
    person.path = p;
    person.s = rnd() * p.len;
    person.dir = rnd() < 0.5 ? 1 : -1;
    person.speed = 1.0 + rnd() * 0.55;
    person.side = side ?? (rnd() - 0.5) * 2.4;
    return person;
  };
  const waits = [];
  for (const t of taken) if (t.r >= 2.3) waits.push(t); // kiosks and patios
  for (let i = 0, tries = 0; i < crowd && tries < crowd * 20; tries++) {
    const person = makePerson();
    if (rnd() < 0.68 || !waits.length) {
      let r = rnd() * totalLen, p = paths[0];
      for (const q of paths) { if (r < q.len) { p = q; break; } r -= q.len; }
      walker(person, p);
    } else {
      // Waiting at a kiosk or patio, facing it.
      const w = pick(waits);
      const a = rnd() * Math.PI * 2, d = w.r + 0.6 + rnd() * 1.4;
      person.x = w.x + Math.sin(a) * d;
      person.z = w.z + Math.cos(a) * d;
      if (inPoly(person.x, person.z, LAKE) || onRoad(person.x, person.z, 0.5)) continue;
      person.yaw = a + Math.PI + (rnd() - 0.5) * 0.8;
    }
    people.push(person);
    i++;
  }

  // Bridge: strollers in both directions along each balustrade side
  // (walkway x 111..127, deck y 3) and couples crossing mid-deck.
  const bridgePaths = [];
  for (const x of [112.6, 115.5, 122.5, 125.4]) {
    const before = paths.length;
    addPath(x < 119 ? [x, -46.5, x, 14.5] : [x, 14.5, x, -46.5], false);
    bridgePaths.push(paths.splice(before, 1)[0]);
  }
  const nBridge = mobile ? 12 : 22;
  for (let i = 0; i < nBridge; i++) {
    const p = bridgePaths[i % bridgePaths.length];
    const lead = walker(makePerson(), p, (rnd() - 0.5) * 0.8);
    lead.speed = 0.75 + rnd() * 0.4; // tourists stroll
    people.push(lead);
    if (rnd() < 0.45) {
      // A companion half a step behind, side by side.
      const mate = makePerson(rnd() < 0.25);
      Object.assign(mate, { path: p, s: lead.s - lead.dir * 0.5, dir: lead.dir, speed: lead.speed, side: lead.side + (p.pts[0] < 119 ? 0.75 : -0.75) });
      people.push(mate);
    }
  }

  // Standing groups: tight clusters facing a view or a door. Positions must
  // be dry ground (or the bridge deck) clear of carriageways, blocks and the
  // solid street furniture.
  const standOk = (x, z) => {
    if (inRect(x, z, BRIDGE, 0)) return x > BRIDGE[0] + 0.9 && x < BRIDGE[1] - 0.9;
    if (Math.hypot(x, z) > PLAY_RADIUS - 4) return false;
    if (inPoly(x, z, LAKE) || distPoly(x, z, LAKE) < 1.4) return false;
    if (onRoad(x, z, 0.4) || inBuilding(x, z, 0.4)) return false;
    for (const rc of RECTS) if (inRect(x, z, rc, 0.4)) return false;
    for (const f of footprints) if (Math.hypot(f.x - x, f.z - z) < f.r + 0.35) return false;
    return true;
  };
  const group = (x, z, n, yaw, spread = 1.1) => {
    let placed = 0;
    for (let k = 0, tries = 0; k < n && tries < n * 8; tries++) {
      const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * spread;
      const px = x + Math.sin(a) * d, pz = z + Math.cos(a) * d;
      if (!standOk(px, pz)) continue;
      let close = false;
      for (let j = people.length - placed; j < people.length; j++) {
        if (Math.hypot(people[j].x - px, people[j].z - pz) < 0.55) { close = true; break; }
      }
      if (close) continue;
      const person = makePerson(placed > 0 && rnd() < 0.2);
      person.x = px;
      person.z = pz;
      person.yaw = yaw + (rnd() - 0.5) * 0.9;
      people.push(person);
      placed++;
      k++;
    }
  };
  const face = (x, z, tx, tz) => Math.atan2(tx - x, tz - z);
  const BURJ = [-83, -100], FOUNTAIN = [40, -5];
  // Bridge rails: leaning on the balustrade, looking out over the lake,
  // and a photo group mid-span turned to the Burj.
  for (const z of mobile ? [-38, -12, 10] : [-40, -27, -12, 2, 11]) group(111.6, z, 2 + Math.floor(rnd() * 3), -Math.PI / 2, 0.5);
  for (const z of mobile ? [-30, -2] : [-34, -20, -4, 7]) group(126.4, z, 2 + Math.floor(rnd() * 2), Math.PI / 2, 0.5);
  group(118, -18, mobile ? 3 : 5, face(118, -18, BURJ[0], BURJ[1]), 1.0);
  // Opera lobby plaza, either side of the axis, facing the glass.
  group(-102, 40.5, mobile ? 4 : 6, 0, 1.6);
  group(-91, 41, mobile ? 3 : 5, 0, 1.4);
  group(-97, 34, 3, Math.PI, 1.0);
  if (!mobile) group(-82, 38, 4, face(-82, 38, FOUNTAIN[0], FOUNTAIN[1]), 1.2);
  // Mall doors: front drop-off (x 58), terrace door (x 119), taxi rank.
  group(54, -80.5, mobile ? 4 : 6, Math.PI, 1.6);
  group(63, -81, mobile ? 3 : 4, Math.PI, 1.2);
  group(116, -80.5, mobile ? 3 : 5, Math.PI, 1.4);
  group(123, -81, 3, 0, 1.0);
  for (const x of mobile ? [92, 110] : [86, 98, 110, 118]) group(x, -149.5, 2 + Math.floor(rnd() * 3), Math.PI, 0.9);
  // Lake shore: watchers along the coping, spaced, facing the water.
  const watch = shore(2.6, mobile ? 22 : 14);
  for (let i = 0; i < watch.length; i += 3) {
    const x = watch[i], z = watch[i + 1];
    if (inRect(x, z, BRIDGE, 3)) continue;
    group(x, z, 2 + Math.floor(rnd() * (mobile ? 2 : 3)), watch[i + 2], 0.8);
  }
  const nRobe = people.filter((p) => p.robe).length;
  const pedMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  // Walk cycle in the vertex shader: rotate swinging parts about x around
  // their pivot by swing.x * stride (per instance), normals alike.
  pedMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 swing;\nattribute float stride;")
      .replace(
        "#include <beginnormal_vertex>",
        `float swA = swing.x * stride; float swC = cos(swA), swS = sin(swA);
        vec3 objectNormal = vec3(normal);
        objectNormal.yz = vec2(swC * objectNormal.y - swS * objectNormal.z, swS * objectNormal.y + swC * objectNormal.z);`,
      )
      .replace(
        "#include <begin_vertex>",
        `vec3 transformed = vec3(position);
        float swY = transformed.y - swing.y;
        transformed.yz = vec2(swing.y + swC * swY - swS * transformed.z, swS * swY + swC * transformed.z);`,
      );
  };
  pedMat.customProgramCacheKey = () => "dubai-ped-swing";
  const robes = new T.InstancedMesh(robeGeo, pedMat, Math.max(1, nRobe));
  const suits = new T.InstancedMesh(trousersGeo, pedMat, Math.max(1, people.length - nRobe));
  const heads = new T.InstancedMesh(headGeo, pedMat, Math.max(1, people.length));
  const pale3 = new T.Color(1, 1, 1);
  for (const m of [robes, suits, heads]) {
    m.name = "dubai-life-people";
    m.instanceMatrix.setUsage(T.DynamicDrawUsage);
    m.frustumCulled = false;
    m.setColorAt(0, pale3);
    m.instanceColor.setUsage(T.DynamicDrawUsage);
    const st = new T.InstancedBufferAttribute(new Float32Array(m.count), 1);
    st.setUsage(T.DynamicDrawUsage);
    m.geometry.setAttribute("stride", st);
    root.add(m);
  }
  const shadows = new T.InstancedMesh(shadowGeo, new T.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, fog: false,
    blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.ZeroFactor, blendDst: T.SrcColorFactor,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
  }), Math.max(1, people.length));
  shadows.name = "dubai-life-people-shadows";
  shadows.instanceMatrix.setUsage(T.DynamicDrawUsage);
  shadows.frustumCulled = false;
  shadows.renderOrder = 1;
  root.add(shadows);

  // Only people near the camera and inside the view are submitted; instances
  // are packed each pose so draw cost follows what is on screen.
  const tmp = { x: 0, z: 0, dx: 0, dz: 1 };
  const dummy = new T.Object3D();
  const frustum = new T.Frustum(), pv = new T.Matrix4(), sphere = new T.Sphere(new T.Vector3(), 1.2);
  const PED = mobile ? 50 : 68;
  const strides = [robes, suits, heads].map((m) => m.geometry.attributes.stride);
  const shadowM = new T.Matrix4();
  const pose = (dt, time, camera) => {
    let R2 = Infinity;
    if (camera) {
      camera.updateMatrixWorld();
      pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(pv);
      const R = PED + Math.max(0, camera.position.y - 12) * 1.2;
      R2 = R * R;
    }
    let ri = 0, si = 0, hi = 0;
    for (const p of people) {
      let bob = 0, sway = 0, stride = 0;
      if (p.path) {
        p.s += p.dir * p.speed * dt;
        if (!p.path.loop && (p.s > p.path.len || p.s < 0)) {
          p.dir = -p.dir;
          p.s = Math.max(0, Math.min(p.path.len, p.s));
        }
        at(p.path, p.s, tmp);
        const l = Math.hypot(tmp.dx, tmp.dz) || 1;
        const nx = tmp.dz / l, nz = -tmp.dx / l;
        p.x = tmp.x + nx * p.side;
        p.z = tmp.z + nz * p.side;
        p.yaw = Math.atan2(tmp.dx * p.dir, tmp.dz * p.dir);
        const ph = (p.s * 1.9 + p.phase) * Math.PI;
        bob = Math.abs(Math.cos(ph)) * 0.035;
        sway = Math.sin(ph) * 0.025;
        stride = Math.sin(ph) * (0.32 + p.speed * 0.12);
      } else {
        sway = Math.sin(time * 0.7 + p.phase) * 0.02;
        p.turn = Math.sin(time * 0.23 + p.phase * 2) * 0.35;
        stride = Math.sin(time * 0.9 + p.phase) * 0.04; // weight shift
      }
      const gy = groundAt(p.x, p.z);
      const y = gy + bob;
      if (camera) {
        const dx = p.x - camera.position.x, dy = y - camera.position.y, dz = p.z - camera.position.z;
        if (dx * dx + dy * dy + dz * dz > R2) continue;
        sphere.center.set(p.x, y + 0.9, p.z);
        if (!frustum.intersectsSphere(sphere)) continue;
      }
      dummy.position.set(p.x, y, p.z);
      dummy.rotation.set(0, p.yaw + (p.turn ?? 0), sway, "YXZ");
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      const mesh = p.robe ? robes : suits;
      const k = p.robe ? ri++ : si++;
      mesh.setMatrixAt(k, dummy.matrix);
      mesh.setColorAt(k, p.body);
      strides[p.robe ? 0 : 1].array[k] = stride;
      strides[2].array[hi] = stride;
      // contact shadow on the floor, longer along the walking direction
      const sr = p.scale * (p.robe ? 0.36 : 0.32);
      shadowM.makeRotationY(p.yaw).scale(_s.set(sr, 1, sr * (1.25 + Math.abs(stride) * 0.6)));
      shadowM.setPosition(p.x, gy + 0.03, p.z);
      shadows.setMatrixAt(hi, shadowM);
      heads.setMatrixAt(hi, dummy.matrix);
      heads.setColorAt(hi++, p.head);
    }
    robes.count = ri; suits.count = si; heads.count = hi; shadows.count = hi;
    for (const m of [robes, suits, heads]) {
      m.visible = m.count > 0;
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor.needsUpdate = true;
    }
    for (const s of strides) s.needsUpdate = true;
    shadows.visible = hi > 0;
    shadows.instanceMatrix.needsUpdate = true;
  };
  pose(0, 0, null);

  let acc = 1; // first update always poses and culls
  return {
    root,
    footprints,
    // DC51 RUN: arena.js wires these as crowns.follow / gate / reset (the
    // Yerevan street trees' hooks): the body to follow, live play only, and
    // run-felled palms stand again when the street resets.
    follow(object) {
      body = object;
      primed = false;
    },
    gate(_run, fell) {
      felling = !!fell;
    },
    reset() {
      primed = false;
      for (const F of palms) F.runRaise();
    },
    update(dt, time, camera) {
      runThrough(dt); // DC51 RUN
      tickFalls(dt); // DC51 PALM: before culling, which reads grown bounds
      // Phones pose the crowd at 30 Hz.
      if (camera) cullTiles(camera);
      acc += dt ?? 0.016;
      if (mobile && acc < 1 / 30) return;
      pose(Math.min(acc, 0.1), time ?? 0, camera);
      acc = 0;
    },
  };
}
