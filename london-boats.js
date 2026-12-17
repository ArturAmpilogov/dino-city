// DC34 BOATS: river buses and sightseeing cruisers under way on the Thames
// for the ?map=london scene.
//
// Two kinds, both original designs drawn in code (no assets, no branding):
//  - the river bus: a fast twin-hull catamaran with a dark hull, a coloured
//    band at the deck edge, a long white saloon with a continuous band of
//    lit windows, a raked windscreen, a raised wheelhouse with a radar mast
//    and an open aft deck with standing passengers (user aerial photo);
//  - the sightseeing cruiser: a white monohull with a coloured boot top,
//    a glazed lower saloon, an open upper deck with benches, seated
//    passengers, a few umbrellas (rainy dusk), festoon bulbs along the
//    rail and a wheelhouse forward (user aerial and night photos).
// Every boat shows navigation lights (red to port, green to starboard, a
// white masthead and stern light) and throws their reflections on the
// water as shimmering streaks, and draws a foam wake: the two diverging
// Kelvin arms from the bow, spray along the hull, the churned wash astern
// (two trails behind a catamaran) and transverse ripples, all animated.
//
// Lanes. Westminster Bridge's arches clear the water by about a metre
// (london-river.js), so no boat can pass under it: each reach of the river
// has closed loops, down one side and back up the other, keeping to
// starboard (southbound boats on the west side). A loop turns short of
// the bridge's piers and cutwaters (z 34..62) and, at its far end, out of
// sight. Cruisers keep to the outer lanes (x 76 and 121) and river buses
// to the inner ones (x 90 and 107), so the loops never cross (a river
// bus's ends swinging wide in its U-turn included); the hulls
// stay west of x 127, clear of the Eye's boarding pier and the station's
// pontoon (x >= 130) and off the stepped banks.
//
// Boats are visual only and never disturb a swimmer: a boat with the
// dinosaur in its path steers aside (starboard on a tie, within the river
// and never towards a boat alongside) and, if it cannot pass in time,
// slows and waits short of it; nothing ever pushes the dinosaur. Boats
// slow for the turns, keep their distance from the boat ahead and give way
// to any other boat in their path.
//
// Cost: one instanced mesh per kind and level of detail (near: full detail
// with passengers; far: hull, saloon, lit windows and lights), one for all
// the wakes and one for all the light streaks: at most 6 draw calls, no
// shadow pass. Only boats inside the camera's far plane and view are drawn;
// wakes and streaks only nearer still. Phones get fewer boats, fewer
// passengers and railing posts, and shorter wakes.
//
// buildBoats(scene, mobile) returns update(dt, camera, dino): dt seconds
// (0 while paused), camera the view camera, dino an Object3D (position).

import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RIVER } from "./london-river.js";

const SURF = RIVER.surface;
// Lanes and loops (see the header). A loop runs along xa from z1 to z2,
// turns about (cx, z2), runs back along xb and turns about (cx, z1).
const LOOPS = [
  // north reach: cruisers outside, river buses inside
  { kind: "cruiser", xa: 76, xb: 121, z1: -425, z2: 4 },
  { kind: "cat", xa: 90, xb: 107, z1: -412, z2: -14 },
  // south reach
  { kind: "cruiser", xa: 121, xb: 76, z1: 425, z2: 94 },
  { kind: "cat", xa: 107, xb: 90, z1: 412, z2: 112 },
];
// Hulls keep inside these x limits when easing aside (piers at x >= 130,
// stepped banks over the first 6 m of water).
const X_MIN = RIVER.west + 8,
  X_MAX = 127;
// The swimming dinosaur, as a circle a boat keeps clear of (metres).
const DINO_R = 8;
const ACCEL = 0.45, // m/s^2
  BRAKE = 0.9,
  TURN_G = 0.9; // lateral acceleration allowed in a turn

// ---- geometry kit ------------------------------------------------------
// A part is a non-indexed geometry with position, normal, color (linear),
// emis (added light, linear), rough and accent (1: takes the boat's own
// accent colour from the instance).
const ZERO = [0, 0, 0];
const lin = (hex) => new T.Color(hex);
function paint(g, color, emis = ZERO, rough = 0.5, accent = 0) {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count,
    c = new Float32Array(n * 3),
    e = new Float32Array(n * 3),
    k = color.isColor ? color : lin(color);
  for (let i = 0; i < n; i++) {
    c[i * 3] = k.r;
    c[i * 3 + 1] = k.g;
    c[i * 3 + 2] = k.b;
    e[i * 3] = emis[0];
    e[i * 3 + 1] = emis[1];
    e[i * 3 + 2] = emis[2];
  }
  g.setAttribute("color", new T.BufferAttribute(c, 3));
  g.setAttribute("emis", new T.BufferAttribute(e, 3));
  g.setAttribute("rough", new T.BufferAttribute(new Float32Array(n).fill(rough), 1));
  g.setAttribute("accent", new T.BufferAttribute(new Float32Array(n).fill(accent), 1));
  g.clearGroups();
  return g;
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function kit() {
  const parts = [];
  const k = {
    parts,
    geo(g, color, emis, rough, accent) {
      parts.push(paint(g, color, emis, rough, accent));
    },
    // A flat convex polygon facing `hint` (outward direction), lifted
    // `lift` metres along its normal so layers stack without fighting.
    poly(pts, hint, color, emis, rough = 0.5, accent = 0, lift = 0) {
      let n = [0, 0, 0];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i],
          b = pts[(i + 1) % pts.length];
        n[0] += (a[1] - b[1]) * (a[2] + b[2]);
        n[1] += (a[2] - b[2]) * (a[0] + b[0]);
        n[2] += (a[0] - b[0]) * (a[1] + b[1]);
      }
      if (dot(n, hint) < 0) {
        pts = pts.slice().reverse();
        n = n.map((v) => -v);
      }
      const l = Math.hypot(...n) || 1,
        o = n.map((v) => (v / l) * lift),
        p = pts.map((q) => [q[0] + o[0], q[1] + o[1], q[2] + o[2]]),
        pos = [];
      for (let i = 1; i < p.length - 1; i++) pos.push(...p[0], ...p[i], ...p[i + 1]);
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.BufferAttribute(new Float32Array(pos), 3));
      const nn = new Float32Array(pos.length);
      for (let i = 0; i < pos.length; i += 3) nn.set([n[0] / l, n[1] / l, n[2] / l], i);
      g.setAttribute("normal", new T.BufferAttribute(nn, 3));
      parts.push(paint(g, color, emis, rough, accent));
    },
    // An axis-aligned box between two corners.
    box(x0, y0, z0, x1, y1, z1, color, emis, rough, accent) {
      const g = new T.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
      g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      parts.push(paint(g, color, emis, rough, accent));
    },
    // A bar of section w x h from point a to point b (rails, posts, masts).
    bar(a, b, w, h, color, emis, rough = 0.4) {
      const d = sub(b, a),
        len = Math.hypot(...d);
      if (len < 1e-4) return;
      const g = new T.BoxGeometry(w, h, len);
      g.translate(0, 0, len / 2);
      const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), new T.Vector3(d[0] / len, d[1] / len, d[2] / len));
      g.applyQuaternion(q);
      g.translate(...a);
      parts.push(paint(g, color, emis, rough));
    },
    // A panel on a quad face given by its bottom (b0 -> b1) and top
    // (t0 -> t1) edges, between face coordinates u0..u1 and v0..v1.
    face(f, u0, u1, v0, v1, color, emis, rough, lift, accent = 0) {
      const at = (u, v) => mix3(mix3(f.b0, f.b1, u), mix3(f.t0, f.t1, u), v);
      k.poly([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], f.n, color, emis, rough, accent, lift);
    },
    build() {
      return mergeGeometries(parts);
    },
  };
  return k;
}
// A face record for kit.face: the outward normal from the corners.
function faceOf(b0, b1, t0, t1, out) {
  const n = cross(sub(b1, b0), sub(t0, b0));
  return { b0, b1, t0, t1, n: dot(n, out) < 0 ? n.map((v) => -v) : n };
}
// A hull lofted through stations [z, hwBottom, yBottom, hwTop, yTop],
// stern first, centred on x = cx: both sides, the transom, a deck cap and
// a stem face where the bow is blunt.
function loft(k, st, cx, color, o = {}) {
  const { rough = 0.4, accent = 0, deck = null, transom = true } = o;
  for (const s of [-1, 1])
    for (let i = 0; i + 1 < st.length; i++) {
      const [za, ba, ya, ta, yta] = st[i],
        [zb, bb, yb, tb, ytb] = st[i + 1];
      k.poly(
        [
          [cx + s * ba, ya, za],
          [cx + s * bb, yb, zb],
          [cx + s * tb, ytb, zb],
          [cx + s * ta, yta, za],
        ],
        [s, 0, 0],
        color,
        ZERO,
        rough,
        accent,
      );
    }
  const [z0, b0, y0, t0, yt0] = st[0];
  if (transom)
    k.poly([[cx - b0, y0, z0], [cx + b0, y0, z0], [cx + t0, yt0, z0], [cx - t0, yt0, z0]], [0, 0, -1], color, ZERO, rough, accent);
  const last = st[st.length - 1];
  if (last[3] > 0.08)
    k.poly([[cx - last[1], last[2], last[0]], [cx + last[1], last[2], last[0]], [cx + last[3], last[4], last[0]], [cx - last[3], last[4], last[0]]], [0, 0, 1], color, ZERO, rough, accent);
  if (deck != null) {
    const top = [];
    for (const r of st) top.push([cx + r[3], r[4], r[0]]);
    for (let i = st.length - 1; i >= 0; i--) top.push([cx - st[i][3], st[i][4], st[i][0]]);
    k.poly(top, [0, 1, 0], deck, ZERO, 0.75);
  }
}
// A prism between plan polygons (convex, [x, z]) at yb and yt; `top` and
// `bottom` caps optional. Returns the side faces for windows.
function prism(k, bot, top, yb, yt, color, o = {}) {
  const { rough = 0.45, accent = 0, cap = color, capRough = 0.6, bottom = false } = o;
  const n = bot.length,
    cxz = bot.reduce((a, p) => [a[0] + p[0] / n, a[1] + p[1] / n], [0, 0]),
    faces = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n,
      b0 = [bot[i][0], yb, bot[i][1]],
      b1 = [bot[j][0], yb, bot[j][1]],
      t0 = [top[i][0], yt, top[i][1]],
      t1 = [top[j][0], yt, top[j][1]],
      out = [(bot[i][0] + bot[j][0]) / 2 - cxz[0], 0, (bot[i][1] + bot[j][1]) / 2 - cxz[1]];
    k.poly([b0, b1, t1, t0], out, color, ZERO, rough, accent);
    faces.push(faceOf(b0, b1, t0, t1, out));
  }
  if (cap !== false) k.poly(top.map(([x, z]) => [x, yt, z]), [0, 1, 0], cap, ZERO, capRough);
  if (bottom) k.poly(bot.map(([x, z]) => [x, yb, z]), [0, -1, 0], color, ZERO, rough);
  return faces;
}
const grow = (pts, d) => {
  const n = pts.length,
    c = pts.reduce((a, p) => [a[0] + p[0] / n, a[1] + p[1] / n], [0, 0]);
  return pts.map(([x, z]) => {
    const l = Math.hypot(x - c[0], z - c[1]) || 1;
    return [x + ((x - c[0]) / l) * d, z + ((z - c[1]) / l) * d];
  });
};
function stream(seed) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

// ---- colours and lights (emission is linear radiance; bloom near 1.35) ----
const HULL_DARK = 0x1b2024,
  CABIN = 0xd3d7da,
  ROOF = 0xe9ebec,
  WHITE = 0xecebe6,
  DECK = 0x5a5e5f,
  DECK_UP = 0x676c70,
  WOOD = 0x6a4a31,
  RAIL = 0xe2e3e0,
  BLACK = 0x0b0c0d,
  RUB = 0x22262a,
  STEEL = 0x858b90,
  ORANGE = 0xd9561d,
  GLASS = 0x0e1418,
  GLINT = 0x4a5760,
  SALOON = [0.085, 0.064, 0.038],
  BRIDGE_IN = [0.03, 0.04, 0.05],
  LED = [1.0, 0.78, 0.45],
  BULB = [2.6, 1.8, 0.8],
  RED = [3.4, 0.12, 0.08],
  GREEN = [0.1, 3.0, 0.7],
  WHITE_L = [3.2, 3.1, 2.9];
const COATS = [0xb3261e, 0x1f4e8c, 0xd8a31a, 0x2e6b3a, 0x1a1a1c, 0x3b3f46, 0x6d4c2f, 0xe5e2da, 0x7a2a5a, 0x22303f, 0x8a8f96],
  SKIN = [0xe0b896, 0xc68e64, 0x8d5a3b, 0x5a3825, 0xf0cfb0],
  HAIR = [0x0c0a09, 0x2a1d14, 0x4a3524, 0x161616, 0x8a7050],
  BROLLY = [0x111214, 0xa11c1c, 0x1b2c5c, 0x2b5a3a, 0xe0d9c8];
const pick = (a, r) => a[Math.floor(r() * a.length) % a.length];

// A passenger in 3D: legs (standing), coat, head and hair; sometimes an
// umbrella over an open deck. y is the deck (standing) or seat top.
function person(k, x, y, z, seated, rnd, mobile, brolly = 0) {
  const coat = pick(COATS, rnd);
  let top;
  if (seated) {
    k.box(x - 0.21, y, z - 0.14, x + 0.21, y + 0.56, z + 0.12, coat, ZERO, 0.9);
    top = y + 0.56;
  } else {
    k.box(x - 0.16, y, z - 0.1, x + 0.16, y + 0.8, z + 0.1, 0x1c1d22, ZERO, 0.9);
    k.box(x - 0.22, y + 0.78, z - 0.13, x + 0.22, y + 1.38, z + 0.13, coat, ZERO, 0.9);
    top = y + 1.38;
  }
  const head = new T.OctahedronGeometry(0.125, 0);
  head.scale(1, 1.22, 1);
  head.translate(x, top + 0.17, z);
  k.geo(head, pick(SKIN, rnd), ZERO, 0.8);
  if (!mobile) k.box(x - 0.1, top + 0.22, z - 0.12, x + 0.1, top + 0.33, z + 0.06, pick(HAIR, rnd), ZERO, 0.9);
  if (rnd() < brolly) {
    const c = new T.ConeGeometry(0.62, 0.26, mobile ? 6 : 8, 1, true);
    c.translate(x + 0.1, top + 0.78, z);
    k.geo(c, pick(BROLLY, rnd), ZERO, 0.55);
    k.bar([x + 0.1, top + 0.05, z], [x + 0.1, top + 0.78, z], 0.025, 0.025, 0x2a2a2a);
  }
}
// Posts and top/mid rails along a polyline of [x, z] points at deck y.
function railing(k, pts, y, h, step, o = {}) {
  const { mid = true, bulbs = 0, color = RAIL } = o;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, z0] = pts[i],
      [x1, z1] = pts[i + 1],
      len = Math.hypot(x1 - x0, z1 - z0),
      n = Math.max(1, Math.round(len / step));
    for (let j = 0; j <= n; j++) {
      if (j === n && i + 2 < pts.length) continue;
      const x = x0 + ((x1 - x0) * j) / n,
        z = z0 + ((z1 - z0) * j) / n;
      k.bar([x, y, z], [x, y + h, z], 0.05, 0.05, color);
    }
    k.bar([x0, y + h, z0], [x1, y + h, z1], 0.065, 0.065, color, ZERO, 0.3);
    if (mid) k.bar([x0, y + h * 0.5, z0], [x1, y + h * 0.5, z1], 0.035, 0.035, color);
    if (bulbs) {
      const m = Math.max(1, Math.round(len / bulbs));
      for (let j = 0; j < m; j++) {
        const t = (j + 0.5) / m,
          x = x0 + (x1 - x0) * t,
          z = z0 + (z1 - z0) * t;
        k.box(x - 0.05, y + h + 0.02, z - 0.05, x + 0.05, y + h + 0.13, z + 0.05, 0xfff1cc, BULB, 0.3);
      }
    }
  }
}
// A band of windows on a face: a black frame, panes of tinted glass with the
// lit saloon behind (`inside`), a sky glint along their tops and, against
// the light, the heads and shoulders of seated passengers.
function windows(k, f, u0, u1, v0, v1, o) {
  const { pane = 1.4, inside = SALOON, rnd, fill = 0, glint = true, len } = o;
  k.face(f, u0, u1, v0, v1, BLACK, ZERO, 0.35, 0.012);
  const n = Math.max(1, Math.round(((u1 - u0) * len) / pane)),
    du = (u1 - u0) / n,
    gap = 0.05 / len;
  for (let i = 0; i < n; i++) {
    const a = u0 + i * du + gap,
      b = u0 + (i + 1) * du - gap;
    k.face(f, a, b, v0 + 0.06, v1 - 0.05, GLASS, inside, 0.12, 0.022);
    // seat backs and the saloon's lower half, dark below the lit cabin
    k.face(f, a, b, v0 + 0.06, v0 + (v1 - v0) * 0.3, 0x16130f, inside.map((x) => x * 0.25), 0.4, 0.026);
    if (glint) k.face(f, a, b, v1 - 0.16, v1 - 0.07, GLINT, ZERO, 0.08, 0.03);
    if (fill && rnd() < fill) {
      // passenger silhouette, centred in the pane, low against the glass
      const c = (a + b) / 2,
        hw = 0.2 / len,
        hv = v0 + 0.06;
      const sh = rnd() < 0.5 ? pick(COATS, rnd) : 0x14161b;
      k.face(f, c - hw, c + hw, hv, hv + (v1 - v0) * 0.32, sh, ZERO, 0.9, 0.032);
      k.face(f, c - hw * 0.5, c + hw * 0.5, hv + (v1 - v0) * 0.32, hv + (v1 - v0) * 0.55, pick(HAIR, rnd), ZERO, 0.9, 0.032);
    }
  }
}

// ---- river bus (catamaran) ---------------------------------------------
// 30 m long, 7.5 m beam, forward is +z, waterline y = 0.
const CAT = { len: 30, hw: 3.75, cruise: 8.6, r: 14.6 };
CAT.lights = [
  // [x, y, z, colour, streak width]
  [1.65, 4.45, 4.9, RED, 0.5],
  [-1.65, 4.45, 4.9, GREEN, 0.5],
  [0, 6.3, 3.06, WHITE_L, 0.35],
  [0, 1.7, -15.05, WHITE_L, 0.4],
  [3.5, 2.6, -3, LED, 2.4],
  [-3.5, 2.6, -3, LED, 2.4],
];
const CAT_ACCENTS = [0x0e6f8a, 0x23356e, 0x116052, 0x3a3f8f];
function catGeometry(mobile, far) {
  const k = kit(),
    rnd = stream(far ? 31 : 17);
  // demihulls: a fine raked bow, flat sheer rising forward
  const st = far
    ? [
        [-15, 0.8, -0.4, 1.1, 1.25],
        [8, 0.75, -0.4, 1.12, 1.45],
        [15, 0.03, -0.4, 0.06, 1.7],
      ]
    : [
        [-15, 0.78, -0.45, 1.1, 1.25],
        [-5, 0.8, -0.45, 1.15, 1.3],
        [4, 0.78, -0.45, 1.15, 1.38],
        [9, 0.62, -0.45, 1.05, 1.48],
        [12.6, 0.32, -0.45, 0.68, 1.58],
        [15, 0.03, -0.45, 0.06, 1.7],
      ];
  // dark below, the boat's colour in a band along the sheer
  const at = (y) => st.map(([z, hb, yb, ht, yt]) => [z, hb + (ht - hb) * ((y - yb) / (yt - yb)), y, ht, yt]);
  const low = st.map((r, i) => [r[0], r[1], r[2], at(0.62)[i][1], 0.62]);
  for (const s of [-1, 1]) {
    loft(k, low, s * 2.62, HULL_DARK, { rough: 0.35 });
    loft(k, at(0.62), s * 2.62, 0xffffff, { rough: 0.35, accent: 1, deck: far ? null : 0x2a2f33 });
  }
  // bridging deck: the boat's colour along its edge, grey non-slip on top
  const plan = [
    [-3.75, -15],
    [3.75, -15],
    [3.75, 7.5],
    [2.1, 11.8],
    [-2.1, 11.8],
    [-3.75, 7.5],
  ];
  prism(k, plan, plan, 0.95, 1.45, ROOF, { cap: DECK, rough: 0.35 });
  // saloon with a raked front
  const sb = [
      [-3.5, -10.5],
      [3.5, -10.5],
      [3.5, 5.5],
      [2.7, 8.8],
      [-2.7, 8.8],
      [-3.5, 5.5],
    ],
    stp = [
      [-3.5, -10.5],
      [3.5, -10.5],
      [3.5, 5.5],
      [2.45, 6.8],
      [-2.45, 6.8],
      [-3.5, 5.5],
    ];
  const sf = prism(k, sb, stp, 1.45, 3.55, CABIN, { cap: false });
  // roof slab with a white overhang and a warm LED strip under the eaves
  const roof = grow(stp, 0.14);
  prism(k, roof, roof, 3.55, 3.72, ROOF, { cap: ROOF, bottom: true });
  for (const s of [-1, 1]) k.box(s * 3.6 - 0.04, 3.5, -10.2, s * 3.6 + 0.04, 3.55, 4.2, 0xfff4dc, LED, 0.3);
  // windows: long side bands, the raked windscreen and the rear doors
  const fill = far ? 0 : mobile ? 0.45 : 0.7;
  for (const [f, u0, u1] of [[sf[1], 0.04, 0.9], [sf[5], 0.1, 0.96]]) {
    // side faces run stern -> bow on +x, bow -> stern on -x
    const len = Math.hypot(...sub(f.b1, f.b0));
    if (far) k.face(f, u0, u1, 0.27, 0.84, GLASS, SALOON, 0.12, 0.02);
    else windows(k, f, u0, u1, 0.26, 0.84, { pane: 1.5, rnd, fill, len, glint: !mobile });
  }
  for (const f of [sf[2], sf[3], sf[4]]) {
    const len = Math.hypot(...sub(f.b1, f.b0));
    if (far) k.face(f, 0.05, 0.95, 0.3, 0.9, GLASS, BRIDGE_IN, 0.1, 0.02);
    else windows(k, f, 0.05, 0.95, 0.28, 0.9, { pane: 1.3, inside: SALOON, rnd, fill: 0, len, glint: true });
  }
  const back = sf[0];
  if (!far) {
    k.face(back, 0.36, 0.64, 0.02, 0.8, GLASS, SALOON, 0.12, 0.02);
    k.face(back, 0.49, 0.51, 0.02, 0.8, BLACK, ZERO, 0.4, 0.03);
    for (const u of [0.12, 0.88]) k.face(back, u - 0.04, u + 0.04, 0.42, 0.7, ORANGE, ZERO, 0.6, 0.02);
  }
  // roof fittings: vents, life-raft canisters in cradles, a hand rail
  if (!far) {
    for (const z of [-8.6, -6.2, -3.8]) k.box(-0.9, 3.72, z - 0.6, 0.9, 4.08, z + 0.6, 0xbfc4c7, ZERO, 0.5);
    for (const s of [-1, 1])
      for (const z of mobile ? [-7] : [-8.2, -6.6, -5.0]) {
        const c = new T.CylinderGeometry(0.32, 0.32, 1.25, mobile ? 6 : 10);
        c.rotateX(Math.PI / 2);
        c.translate(s * 2.75, 4.06, z);
        k.geo(c, 0xf2f2ee, ZERO, 0.45);
        k.box(s * 2.75 - 0.36, 3.72, z - 0.5, s * 2.75 + 0.36, 3.8, z + 0.5, 0x3a3e42, ZERO, 0.6);
      }
    if (!mobile) railing(k, [[-3.35, -9.6], [-3.35, 1.2]], 3.72, 0.45, 2.7, { mid: false });
    if (!mobile) railing(k, [[3.35, -9.6], [3.35, 1.2]], 3.72, 0.45, 2.7, { mid: false });
  }
  // wheelhouse on the roof, glazed all round, with a radar mast
  const wb = [
      [-1.6, 1.8],
      [1.6, 1.8],
      [1.6, 5.2],
      [1.0, 6.4],
      [-1.0, 6.4],
      [-1.6, 5.2],
    ],
    wt = [
      [-1.6, 1.8],
      [1.6, 1.8],
      [1.6, 4.9],
      [0.9, 5.85],
      [-0.9, 5.85],
      [-1.6, 4.9],
    ];
  const wf = prism(k, wb, wt, 3.72, 4.85, ROOF, { cap: 0x2b3034 });
  for (let i = 1; i < wf.length; i++) k.face(wf[i], 0.06, 0.94, 0.32, 0.9, GLASS, BRIDGE_IN, 0.08, 0.02);
  k.bar([0, 4.85, 3.06], [0, 6.2, 3.06], 0.12, 0.12, STEEL);
  if (!far) {
    k.box(-0.55, 5.62, 2.98, 0.55, 5.7, 3.14, 0x1d1f21, ZERO, 0.4);
    k.box(-0.08, 4.85, 1.9, 0.08, 5.3, 2.05, STEEL, ZERO, 0.4);
  }
  // navigation lights
  k.box(1.6, 4.36, 4.7, 1.7, 4.52, 5.1, 0x400806, RED, 0.3);
  k.box(-1.7, 4.36, 4.7, -1.6, 4.52, 5.1, 0x063010, GREEN, 0.3);
  k.box(-0.09, 6.2, 2.97, 0.09, 6.38, 3.15, 0xffffff, WHITE_L, 0.3);
  k.box(-0.12, 1.6, -15.08, 0.12, 1.78, -15.0, 0xffffff, WHITE_L, 0.3);
  if (far) return k.build();
  // aft deck: railing and standing passengers; a bow rail
  const step = mobile ? 1.8 : 0.9;
  railing(k, [[-3.62, -10.6], [-3.62, -14.88], [3.62, -14.88], [3.62, -10.6]], 1.45, 1.0, step);
  railing(k, [[3.62, 7.6], [2.05, 11.6], [-2.05, 11.6], [-3.62, 7.6]], 1.45, 0.95, step, { mid: !mobile });
  for (let i = 0, n = mobile ? 2 : 5; i < n; i++)
    person(k, -2.9 + rnd() * 5.8, 1.45, -14.2 + rnd() * 3.2, false, rnd, mobile, 0.25);
  // fender strip along the deck edge
  for (const s of [-1, 1]) k.box(s * 3.75 - 0.06, 0.9, -14.8, s * 3.75 + 0.06, 1.02, 7.4, RUB, ZERO, 0.6);
  return k.build();
}

// ---- sightseeing cruiser -----------------------------------------------
// 24 m long, 5.6 m beam, two decks.
const CRU = { len: 24.4, hw: 2.9, cruise: 5.6, r: 12.6 };
CRU.lights = [
  [1.5, 4.2, 5.2, RED, 0.5],
  [-1.5, 4.2, 5.2, GREEN, 0.5],
  [0, 5.8, 5.0, WHITE_L, 0.35],
  [0, 1.55, -12.25, WHITE_L, 0.4],
  [2.5, 2.2, -2, SALOON.map((v) => v * 6), 2.2],
  [-2.5, 2.2, -2, SALOON.map((v) => v * 6), 2.2],
  [2.7, 4.2, -2, BULB.map((v) => v * 0.45), 1.6],
  [-2.7, 4.2, -2, BULB.map((v) => v * 0.45), 1.6],
];
const CRU_ACCENTS = [0x1d3566, 0x7d1d22, 0x1b4f3c, 0x26292e];
// Plan half width of the hull at deck level, and with flare at height y.
function cruW(z) {
  const pts = [
    [-12.2, 2.55],
    [-9, 2.8],
    [2, 2.8],
    [6, 2.5],
    [9, 1.75],
    [11, 0.85],
    [12.2, 0.05],
  ];
  for (let i = 0; i + 1 < pts.length; i++)
    if (z <= pts[i + 1][0]) {
      const t = (z - pts[i][0]) / (pts[i + 1][0] - pts[i][0]);
      return pts[i][1] + (pts[i + 1][1] - pts[i][1]) * Math.max(0, Math.min(1, t));
    }
  return 0.05;
}
const cruHW = (z, y) => cruW(z) * (0.8 + 0.2 * Math.max(0, Math.min(1, (y + 0.4) / 1.6)));
const cruSheer = (z) => 1.15 + (Math.max(0, z) / 12.2) * 0.42;
function cruiserGeometry(mobile, far) {
  const k = kit(),
    rnd = stream(far ? 53 : 29);
  const zs = far ? [-12.2, 2, 9, 12.2] : [-12.2, -9, 2, 6, 9, 11, 12.2];
  const band = (y0, y1, grow = 0) => zs.map((z) => [z, cruHW(z, y0) + grow, y0, cruHW(z, typeof y1 === "number" ? y1 : y1(z)) + grow, typeof y1 === "number" ? y1 : y1(z)]);
  // boot top in the boat's colour, white topsides, a dark rubbing strake
  loft(k, band(-0.4, 0.34), 0, 0xffffff, { accent: 1, rough: 0.35 });
  loft(k, band(0.34, cruSheer), 0, WHITE, { rough: 0.3, deck: DECK });
  if (!far) loft(k, band(0.92, 1.06, 0.06).slice(0, -1), 0, RUB, { rough: 0.6, transom: true });
  // lower saloon
  const lb = [
    [-2.45, -8.5],
    [2.45, -8.5],
    [2.45, 4.2],
    [1.9, 6.4],
    [0.8, 7.3],
    [-0.8, 7.3],
    [-1.9, 6.4],
    [-2.45, 4.2],
  ];
  const lf = prism(k, lb, lb, 1.2, 3.0, WHITE, { cap: false });
  const fill = far ? 0 : mobile ? 0.4 : 0.7;
  for (let i = 1; i < lf.length; i++) {
    const f = lf[i],
      len = Math.hypot(...sub(f.b1, f.b0)),
      side = i === 1 || i === 7;
    if (far) k.face(f, 0.04, 0.96, 0.24, 0.84, GLASS, SALOON, 0.12, 0.02);
    else
      windows(k, f, side ? 0.03 : 0.08, side ? 0.97 : 0.92, 0.23, 0.84, {
        pane: 1.25,
        rnd,
        fill: side ? fill : 0,
        len,
        glint: !mobile,
      });
  }
  if (!far) {
    const back = lf[0];
    k.face(back, 0.38, 0.62, 0.02, 0.82, GLASS, SALOON, 0.12, 0.02);
    for (const u of [0.13, 0.87]) k.face(back, u - 0.05, u + 0.05, 0.4, 0.72, ORANGE, ZERO, 0.6, 0.02);
  }
  // upper deck: a slab banded in the boat's colour
  const ub = grow(lb, 0.14);
  prism(k, ub, ub, 3.0, 3.14, 0xffffff, { accent: 1, cap: DECK_UP, bottom: true });
  // wheelhouse forward on the upper deck
  const hb = [
      [-1.45, 3.7],
      [1.45, 3.7],
      [1.45, 5.7],
      [0.8, 6.7],
      [-0.8, 6.7],
      [-1.45, 5.7],
    ],
    ht = [
      [-1.45, 3.7],
      [1.45, 3.7],
      [1.45, 5.5],
      [0.72, 6.3],
      [-0.72, 6.3],
      [-1.45, 5.5],
    ];
  const hf = prism(k, hb, ht, 3.14, 4.55, WHITE, { cap: false });
  const hroof = grow(ht, 0.12);
  prism(k, hroof, hroof, 4.55, 4.66, 0xffffff, { accent: 1, cap: WHITE, bottom: true });
  for (let i = 1; i < hf.length; i++) k.face(hf[i], 0.06, 0.94, 0.35, 0.92, GLASS, BRIDGE_IN, 0.08, 0.02);
  k.bar([0, 4.66, 5.0], [0, 5.72, 5.0], 0.1, 0.1, STEEL);
  // navigation lights
  k.box(1.45, 4.12, 5.0, 1.55, 4.28, 5.4, 0x400806, RED, 0.3);
  k.box(-1.55, 4.12, 5.0, -1.45, 4.28, 5.4, 0x063010, GREEN, 0.3);
  k.box(-0.09, 5.72, 4.91, 0.09, 5.9, 5.09, 0xffffff, WHITE_L, 0.3);
  k.box(-0.12, 1.45, -12.28, 0.12, 1.63, -12.2, 0xffffff, WHITE_L, 0.3);
  if (far) {
    // a lit band for the festoon and a dark row for the crowd on top
    for (const s of [-1, 1]) k.box(s * 2.55 - 0.03, 4.05, -8.2, s * 2.55 + 0.03, 4.14, 6.6, 0xfff1cc, BULB.map((v) => v * 0.5), 0.3);
    k.box(-2.1, 3.14, -7.8, 2.1, 3.95, 2.9, 0x1d2025, ZERO, 0.9);
    return k.build();
  }
  // upper deck railing with festoon bulbs, round the stern and sides to the
  // wheelhouse; benches in rows with seated passengers, some under umbrellas
  const step = mobile ? 2.0 : 1.0;
  const rp = [
    [2.52, 3.6],
    [2.52, -8.55],
    [-2.52, -8.55],
    [-2.52, 3.6],
  ];
  railing(k, rp, 3.14, 1.0, step, { bulbs: mobile ? 2.4 : 1.1 });
  railing(k, [[2.52, 3.6], [2.52, 4.3], [1.95, 6.5], [0.8, 7.42], [-0.8, 7.42], [-1.95, 6.5], [-2.52, 4.3], [-2.52, 3.6]], 3.14, 1.0, step, { mid: !mobile });
  for (let z = -7.4; z <= 2.6; z += 1.3) {
    for (const [x0, x1] of [[-2.15, -0.45], [0.45, 2.15]]) {
      k.box(x0, 3.14, z - 0.22, x1, 3.56, z + 0.22, 0x2a4a72, ZERO, 0.6);
      k.box(x0, 3.56, z - 0.24, x1, 4.0, z - 0.16, 0x2a4a72, ZERO, 0.6);
      for (let j = 0; j < 3; j++)
        if (rnd() < (mobile ? 0.34 : 0.6)) person(k, x0 + 0.3 + j * 0.55, 3.56, z, true, rnd, mobile, mobile ? 0 : 0.14);
    }
  }
  // a few standing at the stern rail, and on the lower aft deck
  for (let i = 0, n = mobile ? 1 : 3; i < n; i++) person(k, -2 + rnd() * 4, 3.14, -8.1 + rnd() * 0.3, false, rnd, mobile, 0.3);
  railing(k, [[-2.6, -8.5], [-2.6, -11.9], [2.6, -11.9], [2.6, -8.5]], 1.2, 0.95, step);
  for (let i = 0, n = mobile ? 1 : 3; i < n; i++) person(k, -1.8 + rnd() * 3.6, 1.2, -11.3 + rnd() * 2.2, false, rnd, mobile, 0.2);
  // R26 OBJECTS: close-range fit-out. Dark mullions in the wheelhouse
  // glazing; roof gear (radar scanner, whip aerials, horn, searchlight and
  // a life-raft canister); a steel grab rail along each saloon side;
  // orange life rings on the stern rails; rubber fenders on the topsides
  // and a bow pad.
  for (let i = 1; i < hf.length; i++) {
    const w = Math.hypot(...sub(hf[i].b1, hf[i].b0));
    for (const u of w > 1.2 ? [0.36, 0.64] : [0.5]) k.face(hf[i], u - 0.014, u + 0.014, 0.35, 0.92, BLACK, ZERO, 0.4, 0.032);
  }
  k.box(-0.08, 5.28, 4.92, 0.08, 5.4, 5.08, 0x2a2d31, ZERO, 0.5);
  k.bar([-0.62, 5.46, 5.0], [0.62, 5.46, 5.0], 0.12, 0.09, 0x1b1d20, ZERO, 0.45);
  for (const x of [-1.1, 1.1]) k.bar([x, 4.66, 4.05], [x, 6.05, 4.05], 0.025, 0.025, 0x1c1c1c);
  k.box(0.35, 4.66, 6.0, 0.55, 4.86, 6.25, 0xd9d9d6, ZERO, 0.35);
  k.box(-0.62, 4.66, 6.0, -0.36, 4.9, 6.24, 0x2a2d31, ZERO, 0.4);
  k.box(-0.58, 4.71, 6.24, -0.4, 4.85, 6.26, 0xfff4dc, [0.6, 0.55, 0.45], 0.2);
  const raft = new T.CylinderGeometry(0.26, 0.26, 1.0, 10);
  raft.rotateZ(Math.PI / 2);
  raft.translate(0, 4.94, 4.0);
  k.geo(raft, WHITE, ZERO, 0.35);
  k.box(-0.52, 4.66, 3.88, 0.52, 4.7, 4.12, STEEL, ZERO, 0.4);
  for (const s of [-1, 1]) {
    k.bar([s * 2.52, 2.86, -8.2], [s * 2.52, 2.86, 4.0], 0.045, 0.045, STEEL, ZERO, 0.25);
    for (let z = -7.6; z <= 3.6; z += 2.8) k.bar([s * 2.45, 2.86, z], [s * 2.53, 2.86, z], 0.035, 0.035, STEEL);
  }
  for (const [x, y, z] of [[-1.5, 3.66, -8.63], [1.5, 1.68, -11.98]]) {
    const ring = new T.TorusGeometry(0.28, 0.065, 6, mobile ? 8 : 14);
    ring.translate(x, y, z);
    k.geo(ring, ORANGE, ZERO, 0.6);
  }
  for (const s of [-1, 1])
    for (const z of [-6.5, -1.5, 3.5]) {
      const fender = new T.CylinderGeometry(0.13, 0.13, 0.62, 8);
      fender.translate(s * (cruHW(z, 0.8) + 0.12), 0.72, z);
      k.geo(fender, BLACK, ZERO, 0.85);
      k.bar([s * (cruHW(z, 0.8) + 0.12), 1.03, z], [s * cruHW(z, 1.2), cruSheer(z), z], 0.02, 0.02, 0xcfc8b4);
    }
  k.box(-0.13, 0.35, 11.75, 0.13, 1.4, 12.26, BLACK, ZERO, 0.9);
  // ensign staff at the stern
  k.bar([0, 1.2, -12.05], [0, 3.1, -12.05], 0.05, 0.05, 0xd9d9d6);
  k.poly([[0, 2.6, -12.08], [0, 3.05, -12.08], [0, 3.05, -12.9], [0, 2.6, -12.9]], [1, 0, 0], 0x9b1d1d, ZERO, 0.7);
  k.poly([[0, 2.6, -12.08], [0, 3.05, -12.08], [0, 3.05, -12.9], [0, 2.6, -12.9]], [-1, 0, 0], 0x9b1d1d, ZERO, 0.7);
  return k.build();
}

// ---- materials -----------------------------------------------------------
function boatMaterial() {
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.1 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute vec3 emis;
attribute float rough;
attribute float accent;
attribute vec3 iAccent;
varying vec3 vEmis;
varying float vRough;`,
      )
      .replace(
        "#include <color_vertex>",
        `#include <color_vertex>
vColor.rgb = mix(vColor.rgb, iAccent, accent);
vEmis = emis;
vRough = rough;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vEmis;\nvarying float vRough;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vRough;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vEmis;");
  };
  m.customProgramCacheKey = () => "london-boats";
  return m;
}
// The wake: a strip in the boat's frame whose shape the vertex shader
// spreads to the Kelvin wedge (19.5 degrees each side of the track), from
// just ahead of the bow to `tail` metres astern. Per instance aWake is
// (length, half beam, strength 0..1, speed m/s) and aTwin 1 for two hulls.
function wakeGeometry(rows) {
  const g = new T.BufferGeometry(),
    side = [],
    t = [],
    idx = [];
  for (let r = 0; r <= rows; r++)
    for (const s of [-1, -0.5, 0, 0.5, 1]) {
      side.push(s);
      t.push(r / rows);
    }
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < 4; c++) {
      const a = r * 5 + c,
        b = a + 1,
        d = a + 5,
        e = d + 1;
      idx.push(a, b, d, b, e, d); // faces up
    }
  g.setAttribute("position", new T.BufferAttribute(new Float32Array(side.length * 3), 3));
  g.setAttribute("aSide", new T.BufferAttribute(new Float32Array(side), 1));
  g.setAttribute("aT", new T.BufferAttribute(new Float32Array(t), 1));
  g.setIndex(idx);
  return g;
}
function wakeMaterial(tail) {
  return new T.ShaderMaterial({
    uniforms: T.UniformsUtils.merge([
      T.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uTail: { value: tail },
        // R26: foam a touch cooler and troughs in the river's deep teal,
        // so the wake sits in the same water as london-river.js
        uFoam: { value: new T.Color(0.56, 0.6, 0.61) },
        uDark: { value: new T.Color(0.05, 0.085, 0.09) },
      },
    ]),
    transparent: true,
    depthWrite: false,
    fog: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
      attribute float aSide;
      attribute float aT;
      attribute vec4 aWake;
      attribute float aTwin;
      uniform float uTail;
      varying vec2 vP;
      varying vec4 vWake;
      varying float vTwin;
      varying float vEnd;
      #include <common>
      #include <fog_pars_vertex>
      void main() {
        float L = aWake.x, hw = aWake.y;
        float v = mix(-1.5, L + uTail * (0.35 + 0.65 * aWake.z), pow(aT, 1.4));
        float vb = max(v, 0.0);
        float hull = hw * clamp(v / (0.32 * L), 0.0, 1.0);
        float halfW = 1.6 + max(hull + 0.2, 0.2 + vb * 0.364) + 0.03 * vb;
        float u = aSide * halfW;
        vP = vec2(u, v);
        vWake = aWake;
        vTwin = aTwin;
        vEnd = aT;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(u, 0.0, 0.5 * L - v, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uFoam;
      uniform vec3 uDark;
      varying vec2 vP;
      varying vec4 vWake;
      varying float vTwin;
      varying float vEnd;
      #include <common>
      #include <fog_pars_fragment>
      float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        float L = vWake.x, hw = vWake.y, k = vWake.z, V = vWake.w;
        float u = vP.x, v = vP.y, au = abs(u), vb = max(v, 0.0);
        // the water streams aft past the boat at its speed
        float flow = v - V * uTime;
        float churn = 0.62 * vnoise(vec2(u * 1.2, flow * 0.5)) + 0.38 * vnoise(vec2(u * 3.3 + 7.0, flow * 1.6 + uTime * 0.7));
        // divergent bow waves, a fainter echo behind them
        float hull = hw * clamp(v / (0.32 * L), 0.0, 1.0);
        float arm = max(hull + 0.2, 0.2 + vb * 0.354);
        float w = 0.24 + vb * 0.02;
        float d = (au - arm) / w;
        float decay = exp(-vb / (26.0 + V * 4.5));
        float armF = exp(-d * d) * decay;
        float d2 = (au - arm + 1.8 + vb * 0.04) / (w * 1.5);
        armF += 0.4 * exp(-d2 * d2) * decay * smoothstep(L * 0.3, L * 0.7, v);
        // spray along the hull, strongest at the bow
        float side = v > -1.0 && v < L ? exp(-pow((au - hull - 0.3) / 0.5, 2.0)) * (1.1 - 0.8 * clamp(v / L, 0.0, 1.0)) : 0.0;
        // the wash astern: two trails behind a catamaran that merge
        float s = v - L;
        float sp = max(s, 0.0);
        float lobe = vTwin > 0.5 ? abs(au - 2.62 * exp(-sp / 30.0)) : au;
        float tw = (vTwin > 0.5 ? 0.9 : 1.2) + sp * 0.075;
        float trail = exp(-pow(lobe / tw, 2.0)) * smoothstep(-2.0, 0.5, s) * exp(-sp / (18.0 + V * 3.5));
        float raw = armF * 1.15 + side * 0.85 + trail * 1.1;
        // broken into patches and streaks, not a painted stripe
        float foam = smoothstep(0.32, 1.0, raw * (0.25 + 1.1 * churn)) * k;
        // transverse ripples between the arms, astern
        float lam = max(5.0, 0.64 * V * V);
        float inside = smoothstep(arm + 0.5, arm - 1.5, au) * smoothstep(L * 0.6, L, v) * exp(-sp / 45.0);
        float rip = sin(6.2832 * flow / lam + churn * 1.5) * inside * k;
        // R26 WATER: secondary wake detail. The divergent arms carry short
        // feathered crests set at an angle to the track (fixed in the boat's
        // frame), and a dark trough runs just outside each arm, so the V
        // reads as moving water at chase distance, not a painted line.
        float feather = sin(6.2832 * (v * 0.82 + au * 0.57) / max(2.2, 0.36 * lam) + churn * 0.8);
        float armBand = exp(-d * d * 0.35) * decay * k;
        foam *= mix(1.0, 0.7 + 0.45 * smoothstep(-0.2, 0.9, feather), clamp(armBand * 2.0, 0.0, 1.0));
        rip += feather * armBand * 1.1;
        float dOut = (au - arm - w * 2.4) / (w * 1.8 + 0.3);
        rip -= exp(-dOut * dOut) * decay * k * smoothstep(1.0, 6.0, vb) * 1.1;
        float r = abs(rip) * 0.075;
        float a = foam * 0.62;
        vec3 col = mix(rip < 0.0 ? uDark : uFoam, uFoam, a / (a + r + 1e-4));
        // R26: the flattened wash astern reads as a faint silver slick that
        // outlasts the foam, so the wake fades into the water, not off it
        float slick = trail * k * 0.14 * (1.0 - foam);
        col = mix(col, uFoam * 0.7, slick / (a + r + slick + 1e-4));
        float alpha = clamp(a + r + slick, 0.0, 0.9) * (1.0 - smoothstep(0.82, 1.0, vEnd));
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}
// A light's reflection on the water: a soft streak broken into ripples,
// brightest under the light, running towards the viewer.
function streakTexture() {
  const c = document.createElement("canvas");
  c.width = 16;
  c.height = 64;
  const g = c.getContext("2d"),
    img = g.createImageData(16, 64);
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 16; x++) {
      const v = y / 63, // 0 at the light
        u = Math.abs(x / 15 - 0.5) * 2,
        across = Math.max(0, 1 - u * u),
        along = Math.pow(1 - v, 1.6),
        // R26: fewer, longer breaks so the streak reads as one soft broken
        // column on the new river shader, not a row of dots
        ripple = 0.7 + 0.3 * Math.sin(y * 0.85 + Math.sin(y * 0.33) * 2.2),
        a = across * along * ripple;
      const i = (y * 16 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(255 * a);
    }
  g.putImageData(img, 0, 0);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}

// ---- loops -------------------------------------------------------------
function makeLoop(def) {
  const R = Math.abs(def.xb - def.xa) / 2,
    cx = (def.xa + def.xb) / 2,
    straight = Math.abs(def.z2 - def.z1),
    arc = Math.PI * R,
    sig = Math.sign(def.z2 - def.z1);
  return { ...def, R, cx, straight, arc, sig, length: 2 * (straight + arc), boats: [] };
}
// Pose on a loop at distance s: centre point, unit heading, turn radius
// (0 on a straight) and the distance to the next turn.
function loopPose(lp, s, out) {
  s = ((s % lp.length) + lp.length) % lp.length;
  const { straight: S, arc: A, R, cx, sig, xa, xb, z1, z2 } = lp;
  if (s < S) {
    out.x = xa;
    out.z = z1 + sig * s;
    out.fx = 0;
    out.fz = sig;
    out.turn = 0;
    out.toTurn = S - s;
  } else if (s < S + A) {
    const p = (s - S) / R;
    out.x = cx + (xa - cx) * Math.cos(p);
    out.z = z2 + sig * R * Math.sin(p);
    const dx = -(xa - cx) * Math.sin(p),
      dz = sig * R * Math.cos(p),
      l = Math.hypot(dx, dz);
    out.fx = dx / l;
    out.fz = dz / l;
    out.turn = R;
    out.toTurn = 0;
    out.ccx = cx;
    out.ccz = z2;
  } else if (s < 2 * S + A) {
    const q = s - S - A;
    out.x = xb;
    out.z = z2 - sig * q;
    out.fx = 0;
    out.fz = -sig;
    out.turn = 0;
    out.toTurn = S - q;
  } else {
    const p = (s - 2 * S - A) / R;
    out.x = cx + (xb - cx) * Math.cos(p);
    out.z = z1 - sig * R * Math.sin(p);
    const dx = -(xb - cx) * Math.sin(p),
      dz = -sig * R * Math.cos(p),
      l = Math.hypot(dx, dz);
    out.fx = dx / l;
    out.fz = dz / l;
    out.turn = R;
    out.toTurn = 0;
    out.ccx = cx;
    out.ccz = z1;
  }
  return out;
}

// ---- boats -------------------------------------------------------------
export function buildBoats(scene, mobile = false) {
  const group = new T.Group();
  group.name = "london-boats";
  const material = boatMaterial();
  const SPECS = { cat: CAT, cruiser: CRU };
  const perLoop = mobile ? 2 : 3;
  const KINDS = {};
  for (const [name, spec] of Object.entries(SPECS)) {
    const cap = perLoop * 2,
      geo = name === "cat" ? catGeometry : cruiserGeometry;
    const lod = [geo(mobile, false), geo(mobile, true)].map((g, i) => {
      const accent = new T.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      accent.setUsage(T.DynamicDrawUsage);
      g.setAttribute("iAccent", accent);
      const mesh = new T.InstancedMesh(g, material, cap);
      mesh.name = `boat-${name}-${i ? "far" : "near"}`;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.count = 0;
      group.add(mesh);
      return { mesh, accent, n: 0 };
    });
    KINDS[name] = { spec, lod };
  }
  const total = perLoop * LOOPS.length;
  // wakes
  const tail = mobile ? 42 : 70;
  const wakeGeo = wakeGeometry(mobile ? 18 : 30),
    aWake = new T.InstancedBufferAttribute(new Float32Array(total * 4), 4),
    aTwin = new T.InstancedBufferAttribute(new Float32Array(total), 1);
  aWake.setUsage(T.DynamicDrawUsage);
  aTwin.setUsage(T.DynamicDrawUsage);
  wakeGeo.setAttribute("aWake", aWake);
  wakeGeo.setAttribute("aTwin", aTwin);
  const wakeMat = wakeMaterial(tail),
    wakes = new T.InstancedMesh(wakeGeo, wakeMat, total);
  wakes.name = "boat-wakes";
  wakes.instanceMatrix.setUsage(T.DynamicDrawUsage);
  wakes.frustumCulled = false;
  wakes.renderOrder = 1;
  wakes.count = 0;
  group.add(wakes);
  // light streaks
  const streakGeo = new T.PlaneGeometry(1, 1);
  streakGeo.rotateX(-Math.PI / 2);
  const maxLights = Math.max(CAT.lights.length, CRU.lights.length),
    streaks = new T.InstancedMesh(
      streakGeo,
      new T.MeshBasicMaterial({
        map: streakTexture(),
        transparent: true,
        blending: T.AdditiveBlending,
        depthWrite: false,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      }),
      total * maxLights,
    );
  streaks.name = "boat-light-streaks";
  streaks.instanceMatrix.setUsage(T.DynamicDrawUsage);
  streaks.frustumCulled = false;
  streaks.renderOrder = 2;
  streaks.count = 0;
  streaks.setColorAt(0, new T.Color(0, 0, 0));
  group.add(streaks);
  scene.add(group);

  // Boats spaced round each loop; a seeded stream so every peer builds the
  // same fleet.
  const rnd = stream(9041);
  const loops = LOOPS.map(makeLoop);
  let id = 0;
  for (const lp of loops) {
    const spec = SPECS[lp.kind],
      accents = lp.kind === "cat" ? CAT_ACCENTS : CRU_ACCENTS;
    for (let i = 0; i < perLoop; i++) {
      const cruise = spec.cruise * (0.92 + 0.16 * rnd());
      lp.boats.push({
        id: id++,
        kind: lp.kind,
        spec,
        s: ((i + 0.15 + 0.5 * rnd()) / perLoop) * lp.length,
        v: cruise,
        cruise,
        off: 0,
        offV: 0,
        phase: rnd() * 6.28,
        accent: lin(accents[(i + (lp.z1 > 0 ? 1 : 0)) % accents.length]),
        x: 0,
        z: 0,
        yaw: 0,
      });
    }
    lp.boats.sort((a, b) => a.s - b.s);
  }
  const all = loops.flatMap((lp) => lp.boats);

  const P = { x: 0, z: 0, fx: 0, fz: 1, turn: 0, toTurn: 0, ccx: 0, ccz: 0 },
    frustum = new T.Frustum(),
    viewProj = new T.Matrix4(),
    ball = new T.Sphere(),
    m4 = new T.Matrix4(),
    q = new T.Quaternion(),
    eu = new T.Euler(),
    pos = new T.Vector3(),
    scl = new T.Vector3(1, 1, 1),
    tint = new T.Color();
  let time = 0;
  for (const lp of loops)
    for (const b of lp.boats) {
      loopPose(lp, b.s, P);
      b.x = P.x;
      b.z = P.z;
    }

  // Speed and side-step for one loop: the turn ahead, the boat ahead, and
  // the swimming dinosaur in the way.
  function stepLoop(lp, dt, ox, oz) {
    const n = lp.boats.length;
    for (let i = 0; i < n; i++) {
      const b = lp.boats[i],
        spec = b.spec,
        lead = lp.boats[(i + 1) % n];
      loopPose(lp, b.s, P);
      let want = b.cruise;
      // the turn: slow to a speed the radius allows, braking in time
      const vTurn = Math.sqrt(TURN_G * lp.R);
      want = Math.min(want, P.turn ? vTurn : Math.sqrt(vTurn * vTurn + 2 * BRAKE * 0.6 * P.toTurn));
      // the boat ahead
      if (n > 1) {
        const gap = (((lead.s - b.s) % lp.length) + lp.length) % lp.length - spec.len - 14;
        want = Math.min(want, Math.sqrt(Math.max(0, 2 * BRAKE * 0.6 * gap)), gap < 30 ? lead.v + gap * 0.05 : 1e9);
      }
      // any other boat in the way (a crossing in a turn, or one that has
      // eased aside into this lane): give way. One alongside bounds how far
      // this boat may move sideways towards it.
      const fs = Math.sin(b.yaw),
        fc = Math.cos(b.yaw);
      let offMin = -1e9,
        offMax = 1e9;
      for (const o of all) {
        if (o === b) continue;
        const rx = o.x - b.x,
          rz = o.z - b.z,
          ahead = rx * fs + rz * fc,
          side = -(rx * fc - rz * fs), // starboard +
          beside = spec.hw + o.spec.hw + 2;
        if (Math.abs(ahead) < (spec.len + o.spec.len) / 2 + 6) {
          if (side > 0) offMax = Math.min(offMax, b.off + Math.max(0, side - beside));
          else offMin = Math.max(offMin, b.off - Math.max(0, -side - beside));
        }
        if (o === lead) continue;
        if (ahead <= 0 || ahead > 70 + (spec.len + o.spec.len) / 2) continue;
        if (Math.abs(side) > spec.hw + o.spec.hw + 2.5) continue;
        const room = ahead - (spec.len + o.spec.len) / 2 - 6,
          along = Math.max(0, o.v * (Math.sin(o.yaw) * fs + Math.cos(o.yaw) * fc));
        want = Math.min(want, room > 0 ? Math.sqrt(2 * BRAKE * 0.6 * room) + along : 0);
      }
      // the dinosaur: ease aside to pass it, else stop short of it
      let offWant = 0;
      if (ox !== null) {
        const rx = ox - b.x,
          rz = oz - b.z,
          ahead = rx * P.fx + rz * P.fz,
          lat = rx * -P.fz + rz * P.fx + b.off, // from the lane line, starboard +
          clear = spec.hw + DINO_R + 3;
        if (ahead > -spec.len / 2 - DINO_R && ahead < spec.len / 2 + 70 && Math.abs(lat) < clear + 1) {
          // offsets that keep the hull in the river, either side of the lane
          const rxs = -P.fz;
          let lo = -4,
            hi = 4;
          if (Math.abs(rxs) > 0.3) {
            const a = (X_MIN + spec.hw - P.x) / rxs,
              c = (X_MAX - spec.hw - P.x) / rxs;
            lo = Math.min(a, c);
            hi = Math.max(a, c);
          }
          lo = Math.max(-16, lo);
          hi = Math.min(16, hi);
          lo = Math.max(lo, offMin);
          hi = Math.min(hi, offMax);
          // the nearer side that fits; starboard on a tie (the rule of the road)
          let best = null;
          for (const c of [lat + clear, lat - clear])
            if (c >= lo && c <= hi && (best === null || Math.abs(c) < Math.abs(best) - 0.5)) best = c;
          offWant = best ?? Math.max(lo, Math.min(hi, lat > 0 ? lat - clear : lat + clear));
          // not clear of it yet: brake to stop short (a swimmer is never hit)
          // (only while it is still ahead of the bow: once abeam, carry on)
          if (ahead > spec.len / 2 - 2 && Math.abs(lat - b.off) < clear - 1) {
            const room = ahead - spec.len / 2 - DINO_R - 3;
            // brake unless the side-step will be done before the bow gets there
            const late = best === null || Math.abs(best - b.off) / 1.0 + 2.5 > Math.max(0, room) / Math.max(b.v, 1);
            if (late) want = Math.min(want, room > 0 ? Math.sqrt(2 * BRAKE * 0.8 * room) : 0);
          }
        }
      }
      // last resort (in a turn the swimmer swings from ahead to abeam): stop
      // if the hull is closing on it and could not stop clear
      if (ox !== null) {
        const gapAt = (x, z) => {
          const dx = ox - x,
            dz = oz - z;
          return Math.max(Math.abs(dx * fs + dz * fc) - spec.len / 2, Math.abs(dx * fc - dz * fs) - spec.hw);
        };
        const now = gapAt(b.x, b.z),
          next = gapAt(b.x + fs * b.v, b.z + fc * b.v);
        if (next < now - 0.05 && next - (b.v * b.v) / (2 * BRAKE * 1.5) < DINO_R + 2) want = 0;
      }
      // side-step at up to 1.4 m/s, eased, and only while under way (a boat
      // steers aside, it does not slide)
      offWant = Math.max(offMin, Math.min(offMax, offWant));
      const dOff = offWant - b.off,
        rate = Math.min(offWant === 0 ? 0.8 : 1.4, b.v * 0.25);
      b.offV = Math.max(-rate, Math.min(rate, dOff * 0.8));
      b.off += b.offV * dt;
      const dv = want - b.v;
      b.v = Math.max(0, b.v + Math.max(-BRAKE * 1.5 * dt, Math.min(ACCEL * dt, dv)));
      b.s = (b.s + b.v * dt) % lp.length;
    }
  }

  function update(dt, camera, dino) {
    dt = Math.min(0.1, Math.max(0, dt ?? 0));
    if (!camera) return;
    time += dt;
    wakeMat.uniforms.uTime.value = time;
    camera.updateMatrixWorld();
    viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProj);
    const cx = camera.position.x,
      cz = camera.position.z,
      drawAt = camera.far + 10,
      nearAt = mobile ? 75 : 115,
      wakeAt = Math.min(drawAt, mobile ? 150 : 210),
      streakAt = Math.min(drawAt, mobile ? 110 : 160);
    // a swimming dinosaur (in the river, off the bridge) is an obstacle
    let ox = null,
      oz = 0;
    const dp = dino?.position;
    if (dp && dino.visible !== false && dp.x > RIVER.west - 1 && dp.x < RIVER.east + 1 && !(dp.z > RIVER.bridge.north - 3 && dp.z < RIVER.bridge.south + 3)) {
      ox = dp.x;
      oz = dp.z;
    }
    if (dt > 0) for (const lp of loops) stepLoop(lp, dt, ox, oz);

    for (const k of Object.values(KINDS)) for (const l of k.lod) l.n = 0;
    let wn = 0,
      sn = 0;
    const fog = scene.fog,
      fogNear = fog?.near ?? 1e9,
      fogFar = fog?.far ?? 1e9;
    for (const lp of loops)
      for (const b of lp.boats) {
        const spec = b.spec;
        loopPose(lp, b.s, P);
        const rx = -P.fz,
          rz = P.fx;
        b.x = P.x + rx * b.off;
        b.z = P.z + rz * b.off;
        // heading turns into a side-step; heel outward in a turn; bob
        b.yaw = Math.atan2(P.fx, P.fz) - Math.atan2(b.offV, Math.max(2, b.v));
        const d = Math.hypot(b.x - cx, b.z - cz);
        if (d > drawAt) continue;
        const heel = P.turn ? Math.min(0.045, (b.v * b.v) / P.turn * 0.012) : 0,
          // heel away from the turn's centre (centre to starboard: port down)
          turnSign = P.turn ? -Math.sign((P.ccx - P.x) * rx + (P.ccz - P.z) * rz) : 0,
          bob = Math.sin(time * 1.15 + b.phase) * 0.06,
          pitch = Math.sin(time * 0.83 + b.phase * 1.7) * 0.008 - (b.v / spec.cruise) * 0.012;
        // the hull
        ball.center.set(b.x, SURF + 3, b.z);
        ball.radius = spec.len / 2 + 2;
        if (frustum.intersectsSphere(ball)) {
          const l = KINDS[b.kind].lod[d < nearAt ? 0 : 1];
          eu.set(pitch, b.yaw, heel * turnSign, "YXZ");
          q.setFromEuler(eu);
          pos.set(b.x, SURF + bob, b.z);
          m4.compose(pos, q, scl);
          l.mesh.setMatrixAt(l.n, m4);
          l.accent.setXYZ(l.n, b.accent.r, b.accent.g, b.accent.b);
          l.n++;
        }
        // the wake, astern of the hull
        const fade = 1 - T.MathUtils.smoothstep(d, wakeAt * 0.7, wakeAt);
        if (fade > 0.01) {
          const reach = spec.len + tail;
          ball.center.set(b.x - Math.sin(b.yaw) * (reach / 2 - spec.len / 2), SURF, b.z - Math.cos(b.yaw) * (reach / 2 - spec.len / 2));
          ball.radius = reach / 2 + tail * 0.4;
          if (frustum.intersectsSphere(ball)) {
            q.setFromAxisAngle(T.Object3D.DEFAULT_UP, b.yaw);
            pos.set(b.x, SURF + 0.035, b.z);
            m4.compose(pos, q, scl);
            wakes.setMatrixAt(wn, m4);
            aWake.setXYZW(wn, spec.len, spec.hw, Math.min(1, b.v / spec.cruise) * fade, b.v);
            aTwin.setX(wn, b.kind === "cat" ? 1 : 0);
            wn++;
          }
        }
        // the lights' reflections, towards the camera, faded with the fog
        const lf = (1 - T.MathUtils.smoothstep(d, streakAt * 0.7, streakAt)) * (1 - T.MathUtils.smoothstep(d, fogNear, fogFar));
        if (lf > 0.02) {
          const sy = Math.sin(b.yaw),
            cy = Math.cos(b.yaw);
          for (let i = 0; i < spec.lights.length; i++) {
            const [lx, ly, lz, c, w] = spec.lights[i],
              wx = b.x + cy * lx + sy * lz,
              wz = b.z - sy * lx + cy * lz;
            // side lights show only on their own side and ahead
            if (c === RED || c === GREEN) {
              const side = lx > 0 ? 1 : -1,
                nx = cy * side,
                nz = -sy * side;
              if ((cx - wx) * nx + (cz - wz) * nz < -2) continue;
            }
            let dx = cx - wx,
              dz = cz - wz;
            const dl = Math.hypot(dx, dz) || 1;
            dx /= dl;
            dz /= dl;
            const len = Math.min(dl * 0.5, 3 + ly * 2.2),
              shimmer = 0.75 + 0.25 * Math.sin(time * (3.1 + i * 0.7) + b.phase * 3 + i),
              lw = w * (0.85 + 0.15 * Math.sin(time * 2.3 + i * 1.7 + b.phase)),
              g = lf * shimmer * 0.16;
            pos.set(wx + (dx * len) / 2, SURF + 0.04, wz + (dz * len) / 2);
            q.setFromAxisAngle(T.Object3D.DEFAULT_UP, Math.atan2(dx, dz));
            scl.set(lw, 1, len);
            m4.compose(pos, q, scl);
            scl.set(1, 1, 1);
            streaks.setMatrixAt(sn, m4);
            streaks.setColorAt(sn++, tint.setRGB(Math.min(1.5, c[0] * g), Math.min(1.5, c[1] * g), Math.min(1.5, c[2] * g)));
          }
        }
      }
    for (const k of Object.values(KINDS))
      for (const l of k.lod) {
        l.mesh.count = l.n;
        l.mesh.visible = l.n > 0;
        l.mesh.instanceMatrix.needsUpdate = true;
        l.accent.needsUpdate = true;
      }
    wakes.count = wn;
    wakes.visible = wn > 0;
    wakes.instanceMatrix.needsUpdate = true;
    aWake.needsUpdate = true;
    aTwin.needsUpdate = true;
    streaks.count = sn;
    streaks.visible = sn > 0;
    streaks.instanceMatrix.needsUpdate = true;
    if (streaks.instanceColor) streaks.instanceColor.needsUpdate = true;
  }
  // QA: the loops and boats, from the scene graph too.
  group.userData.boats = all;
  group.userData.loops = loops;
  group.userData.update = update;
  update.group = group;
  update.loops = loops;
  update.boats = all;
  update.kinds = KINDS;
  return update;
}
