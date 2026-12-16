// DC33 LIFE: London's December crowds on foot.
//
// Pedestrian groups in winter coats, hats and scarves, many under umbrellas
// (the rain of the Dec 2026 walks), some carrying market shopping bags,
// walking the pavements round the spawn forecourt (its edges only: the
// centre stays the player's), Whitehall's river pavement, both footways of
// Westminster Bridge, Queen's Walk past County Hall and the Eye, the winter
// market lane, the Jubilee Gardens paths and Parliament Square. They run
// from the dinosaur; a few further off stop to film it.
//
// Everything walks on authored pavement lines that are checked at build
// time against a 1 m grid of every collision outline (OSM blocks, the hero
// footprints of london-city/west/bank, the Thames off the bridge deck, the
// park lake, the traffic carriageways), so nobody walks through a building
// or into the water: a line is cut where it meets one and narrowed where a
// wall is near.
//
// Drawing: two instanced meshes sharing one material (2 draw calls), a
// detailed figure near the camera (~230 triangles: shoes, legs, coat,
// sleeves, hands, scarf, head, hat, umbrella, bag) and a small one further
// off (~42). Legs, arms, the bag and the umbrella arm are posed in the
// vertex shader from a per-instance gait phase, so the CPU writes only a
// matrix and a few floats for each drawn figure. Figures are frustum and
// distance culled every frame and capped per LOD (fewer on phones).
//
// buildLife(scene, mobile) returns update(dt, camera, dino); dino may be an
// Object3D (position) or a plain { x, z }.

import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import londonData from "./london-map.json";
import { HERO_BOXES, parkHeight } from "./london-city.js";
import * as west from "./london-west.js";
import * as bank from "./london-bank.js";
import * as festive from "./london-festive.js";

// ---- the walkable world ------------------------------------------------
// Grid of 1 m cells: 0 open, 1 solid (wall, water, carriageway).
const GX0 = -260,
  GZ0 = -280,
  GW = 560,
  GH = 540;
const RIVER_W = 60,
  RIVER_E = 150;
// Bridge footways (london-river.js): north z 36.6..40.45, south 55.6..59.4,
// at y 0.1; the carriageway and cycle tracks between are kept clear.
const DECK_N = [36.9, 40.3],
  DECK_S = [55.7, 59.1];

function buildGrid() {
  const g = new Uint8Array(GW * GH);
  const set = (ix, iz) => {
    if (ix >= 0 && iz >= 0 && ix < GW && iz < GH) g[iz * GW + ix] = 1;
  };
  const rect = (x0, x1, z0, z1) => {
    for (let z = Math.floor(z0 - GZ0); z < Math.ceil(z1 - GZ0); z++)
      for (let x = Math.floor(x0 - GX0); x < Math.ceil(x1 - GX0); x++) set(x, z);
  };
  const poly = (xs, zs) => {
    let x0 = Infinity,
      x1 = -Infinity,
      z0 = Infinity,
      z1 = -Infinity;
    for (let i = 0; i < xs.length; i++) {
      x0 = Math.min(x0, xs[i]);
      x1 = Math.max(x1, xs[i]);
      z0 = Math.min(z0, zs[i]);
      z1 = Math.max(z1, zs[i]);
    }
    // Cells whose square touches the outline count (a half-cell margin).
    for (let z = Math.floor(z0 - GZ0 - 1); z <= Math.ceil(z1 - GZ0); z++)
      for (let x = Math.floor(x0 - GX0 - 1); x <= Math.ceil(x1 - GX0); x++) {
        const cx = x + GX0 + 0.5,
          cz = z + GZ0 + 0.5;
        if (inside(xs, zs, cx, cz) || inside(xs, zs, cx - 0.5, cz - 0.5) || inside(xs, zs, cx + 0.5, cz + 0.5) || inside(xs, zs, cx - 0.5, cz + 0.5) || inside(xs, zs, cx + 0.5, cz - 0.5)) set(x, z);
      }
  };
  for (const b of londonData.buildings ?? []) {
    const p = b.p,
      xs = [],
      zs = [];
    for (let i = 0; i < p.length; i += 2) xs.push(p[i]), zs.push(p[i + 1]);
    poly(xs, zs);
  }
  for (const w of londonData.water ?? []) {
    const xs = [],
      zs = [];
    for (let i = 0; i < w.length; i += 2) xs.push(w[i]), zs.push(w[i + 1]);
    poly(xs, zs);
  }
  for (const b of Object.values(HERO_BOXES ?? {})) rect(b[0], b[1], b[2], b[3]);
  for (const f of west.WEST_FOOTPRINTS ?? []) if (Number.isFinite(f?.x0)) rect(f.x0, f.x1, f.z0, f.z1);
  for (const f of bank.BANK_FOOTPRINTS ?? []) {
    const pts = f?.points;
    if (!Array.isArray(pts)) continue;
    poly(
      pts.map((q) => q[0]),
      pts.map((q) => q[1]),
    );
  }
  // The Thames, but for the bridge's two footways.
  rect(RIVER_W, RIVER_E, GZ0, DECK_N[0]);
  rect(RIVER_W, RIVER_E, DECK_N[1], DECK_S[0]);
  rect(RIVER_W, RIVER_E, DECK_S[1], GZ0 + GH);
  // Carriageways the traffic runs (london-traffic.js): Parliament Street
  // and Whitehall about x 47.8, Bridge Street and Westminster Bridge Road
  // about z 48 to 51.
  rect(42, 53.6, -470, 42);
  rect(-14, 272, 41.6, 54.4);
  // BANK's walk furniture that has no collision outline: the glass
  // pavilion against County Hall's north wing, the Eye's low capsules and
  // the inland lamp line beside them, and the dinosaur's ramp into the
  // river by the bridge.
  rect(170.4, 177, -82.4, -65.6);
  rect(148, 158, -64, -26);
  rect(149, 157.4, 8, 35.5);
  // FESTIVE's chalets and firs (london-festive.js exports their outlines),
  // and its posts and bike docks, which it does not (DC33 layout).
  for (const f of festive.FESTIVE_SPOTS ?? []) {
    const c = Math.cos(f.yaw),
      sn = Math.sin(f.yaw),
      xs = [],
      zs = [];
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const lx = a * f.hw,
        lz = b * f.hd;
      xs.push(f.x + lx * c + lz * sn);
      zs.push(f.z - lx * sn + lz * c);
    }
    poly(xs, zs);
  }
  const posts = [
    ...ellipse(11.5, -19.5, 8.8, 8.2, 8).map((_, i) => {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      return [11.5 + Math.cos(a) * 8.8, -19.5 + Math.sin(a) * 8.2];
    }),
    ...[1, 8.25, 22, 30.25, 37].map((x) => [x, -30.6]),
    ...[-155, -140.4, -129, -117.8, -103].map((z) => [167.4, z]),
    ...[-115.5, -101.4, -93].map((z) => [232.6, z]),
    ...[0, 1, 2, 3, 4, 5].map((i) => [3 + Math.cos((i / 6) * Math.PI * 2) * 6.5, -158 + Math.sin((i / 6) * Math.PI * 2) * 6.5]),
  ];
  for (const [x, z] of posts) rect(x - 0.4, x + 0.4, z - 0.4, z + 0.4);
  rect(37.6, 40.1, 19.4, 31.3);
  rect(228, 240, -91.7, -89.2);
  rect(11.3, 13.7, -149, -139);
  rect(194.9, 207, -88.4, -86);
  // Street trees: soft, a lane steps round a trunk instead of ending.
  const t = londonData.trees ?? [];
  for (let i = 0; i + 1 < t.length; i += 2) {
    const ix = Math.floor(t[i] - GX0),
      iz = Math.floor(t[i + 1] - GZ0);
    if (ix >= 0 && iz >= 0 && ix < GW && iz < GH && !g[iz * GW + ix]) g[iz * GW + ix] = 2;
  }
  return g;
}
function inside(xs, zs, x, z) {
  let c = false;
  for (let i = 0, j = xs.length - 1; i < xs.length; j = i++)
    if (zs[i] > z !== zs[j] > z && x < ((xs[j] - xs[i]) * (z - zs[i])) / (zs[j] - zs[i]) + xs[i]) c = !c;
  return c;
}
function solid(g, x, z) {
  const ix = Math.floor(x - GX0),
    iz = Math.floor(z - GZ0);
  if (ix < 0 || iz < 0 || ix >= GW || iz >= GH) return true;
  return g[iz * GW + ix] !== 0;
}
function hard(g, x, z) {
  const ix = Math.floor(x - GX0),
    iz = Math.floor(z - GZ0);
  if (ix < 0 || iz < 0 || ix >= GW || iz >= GH) return true;
  return g[iz * GW + ix] === 1;
}

// ---- pavements ---------------------------------------------------------
// [points, half width (m), people per metre, closed loop]. Game metres:
// x east, z south. Checked and trimmed against the grid at build time.
const ellipse = (cx, cz, rx, rz, n = 28) => Array.from({ length: n }, (_, i) => [cx + Math.cos((i / n) * Math.PI * 2) * rx, cz + Math.sin((i / n) * Math.PI * 2) * rz]);
const ROUTES = [
  // Spawn forecourt (FESTIVE's market fills its north half): round the
  // fir outside its ring of posts, along the chalet fronts, and the
  // forecourt's west, south and Whitehall edges. The middle stays free.
  { p: ellipse(11.5, -19.5, 10.8, 9.8), w: 0.7, d: 0.6, loop: true, idle: 0.3, hero: true },
  { p: [[20.5, -28.6], [31, -28.6], [33, -26], [33, -7]], w: 0.7, d: 0.55, idle: 0.45, hero: true },
  { p: [[1.4, -24], [1.4, 33]], w: 1.2, d: 0.42, idle: 0.15, hero: true },
  { p: [[-10, 35.2], [40.6, 35.2]], w: 1.6, d: 0.62, idle: 0.15, hero: true },
  // Whitehall's west pavement, past the bike dock and the chalets.
  { p: [[40.85, 33], [40.85, -38], [39.8, -45], [39.8, -230]], w: 0.5, d: 0.3 },
  // The river pavement between Whitehall and the Thames, onto the
  // bridge's north footway, past County Hall's south front.
  { p: [[57, -245], [57, 38.6], [152, 38.6], [158, 36.6], [176, 33], [262, 33]], w: 1.3, d: 0.36 },
  // The bridge's south footway, Bridge Street to Westminster Bridge Road.
  { p: [[-12, 57.4], [152, 57.4], [262, 58.2]], w: 1.2, d: 0.36 },
  // Queen's Walk: by the river wall, round the Eye's capsules, to the
  // market's river side.
  { p: [[158, 5], [158, -22], [161, -27], [161, -63], [157.6, -70], [155.4, -150], [155, -255]], w: 1.4, d: 0.42 },
  // Its middle (west of the Jubilee chalets' festoon poles), then east of
  // the winter market; and the County Hall facade side.
  { p: [[167.6, 30], [167.6, -12], [165.6, -18], [165.6, -150], [163, -154]], w: 1.0, d: 0.42 },
  { p: [[171.5, -157], [171.5, -255]], w: 1.6, d: 0.4 },
  { p: [[171.8, 24], [171.8, -62]], w: 1.1, d: 0.24, idle: 0.2 },
  // Browsing FESTIVE's Jubilee chalets.
  { p: [[169.5, -104], [169.5, -154]], w: 0.6, d: 0.45, idle: 0.45 },
  // The winter market lane between the chalets.
  { p: [[163, -150], [163, -256]], w: 1.7, d: 0.62, idle: 0.3 },
  // FESTIVE's Westminster forecourt market and Belvedere Road chalets.
  { p: ellipse(3, -158, 8.4, 8.4, 20), w: 0.7, d: 0.45, loop: true, idle: 0.3 },
  { p: [[-4.4, -143], [-4.4, -173]], w: 0.7, d: 0.4, idle: 0.45 },
  { p: [[231, -93], [231, -120]], w: 0.8, d: 0.4, idle: 0.4 },
  // Parliament Square's paths.
  { p: [[-28.8, 69.2], [-27.9, 71.7], [-28.8, 75.5], [-35.5, 96.5], [-37, 98.3], [-39, 98.7], [-62.5, 92.2]], w: 1, d: 0.22 },
  { p: [[-27.9, 71.7], [-49.9, 66.8]], w: 1, d: 0.2 },
  { p: [[-51.2, 61.7], [-53.7, 63.3], [-62.5, 87]], w: 1, d: 0.2 },
  // Jubilee Gardens (OSM footways, as london-city.js draws them).
  { p: [[200.9, -124.7], [204.3, -118], [206.4, -109.3], [208.6, -107.5], [213.3, -110.6], [216.4, -110.6]], w: 0.9, d: 0.3, park: true },
  { p: [[192.4, -87.5], [195.1, -91.4], [213.3, -100.3], [214, -97.1]], w: 0.9, d: 0.3, park: true },
  { p: [[187.8, -146.8], [185, -160.6], [183.4, -163.8], [181.3, -166.1]], w: 0.9, d: 0.3, park: true },
  { p: [[187.7, -119.8], [181.1, -117.8]], w: 0.9, d: 0.3, park: true },
  { p: [[182, -92], [182, -170]], w: 1, d: 0.26, park: true },
];
const STEP = 1.5;

// Resample a route into points, cut where it meets a wall or water, and
// narrow each point's half width to what is clear on both sides.
function lanesOf(g, route) {
  const out = [];
  let cur = null;
  const flush = () => {
    if (cur && cur.x.length >= 5) out.push(cur);
    cur = null;
  };
  const pts = route.loop ? [...route.p, route.p[0]] : route.p;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[i + 1],
      len = Math.hypot(bx - ax, bz - az),
      n = Math.max(1, Math.round(len / STEP));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const t = k / n,
        nx = -(bz - az) / len,
        nz = (bx - ax) / len,
        clear = (x, z) => !solid(g, x, z) && !solid(g, x + nx * 0.4, z + nz * 0.4) && !solid(g, x - nx * 0.4, z - nz * 0.4);
      let x = ax + (bx - ax) * t,
        z = az + (bz - az) * t;
      if (!clear(x, z)) {
        // Round a tree trunk (or a post) by stepping aside; a wall or
        // water ends the lane.
        const o = hard(g, x, z) ? null : [0.7, -0.7, 1.2, -1.2].find((o) => clear(x + nx * o, z + nz * o));
        if (o === undefined || o === null) {
          flush();
          continue;
        }
        x += nx * o;
        z += nz * o;
      }
      let w = route.w;
      while (w > 0 && (solid(g, x + nx * (w + 0.35), z + nz * (w + 0.35)) || solid(g, x - nx * (w + 0.35), z - nz * (w + 0.35)))) w -= 0.15;
      w = Math.max(0, w);
      if (!cur) cur = { x: [], z: [], y: [], w: [], nx: [], nz: [], loop: false, d: route.d, idle: route.idle ?? 0.08, hero: !!route.hero };
      const onDeck = x > RIVER_W && x < RIVER_E;
      cur.x.push(x);
      cur.z.push(z);
      cur.y.push(onDeck ? 0.1 : route.park ? parkHeight(x, z) : x > 150 && x < 190 && z < 34 ? 0.03 : 0.0);
      cur.w.push(w);
      cur.nx.push(nx);
      cur.nz.push(nz);
    }
  }
  flush();
  // A loop left whole wraps; one that was cut is a set of open lanes.
  if (route.loop && out.length === 1 && out[0].x.length * STEP >= 0.95 * perimeter(route.p)) out[0].loop = true;
  for (const l of out) l.n = l.x.length;
  return out;
}
function perimeter(p) {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i],
      b = p[(i + 1) % p.length];
    s += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return s;
}

// ---- looks --------------------------------------------------------------
const COATS = [
  [0.05, 0.055, 0.07], [0.03, 0.03, 0.035], [0.12, 0.12, 0.13], [0.36, 0.25, 0.15],
  [0.25, 0.05, 0.06], [0.06, 0.09, 0.17], [0.14, 0.17, 0.1], [0.42, 0.38, 0.32],
  [0.5, 0.08, 0.06], [0.08, 0.2, 0.22], [0.22, 0.2, 0.19], [0.55, 0.45, 0.3],
];
const LEGS = [[0.03, 0.03, 0.035], [0.05, 0.07, 0.12], [0.1, 0.1, 0.1], [0.16, 0.13, 0.1], [0.04, 0.05, 0.08]];
const KNITS = [
  [0.6, 0.06, 0.05], [0.8, 0.74, 0.62], [0.2, 0.2, 0.22], [0.1, 0.25, 0.14], [0.75, 0.55, 0.12],
  [0.12, 0.14, 0.3], [0.45, 0.1, 0.2], [0.9, 0.9, 0.88], [0.55, 0.3, 0.18],
];
const HAIR = [[0.03, 0.02, 0.015], [0.12, 0.07, 0.04], [0.3, 0.2, 0.1], [0.5, 0.42, 0.3], [0.35, 0.33, 0.32]];

// One geometry piece: part (what poses it) and slot (what colours it).
function piece(geo, part, slot, place) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute("uv");
  if (place) place(g);
  const n = g.attributes.position.count;
  g.setAttribute("ps", new T.BufferAttribute(new Float32Array(n).fill(part * 16 + slot), 1));
  return g;
}
// Parts: 0 body, 1 left leg, 2 right leg, 3 left arm, 4 right arm,
// 5 umbrella, 6 bag. Slots: 0 coat, 1 trousers, 2 skin, 3 hat or hair,
// 4 scarf, 5 shoes, 6 canopy, 7 shaft, 8 bag. Forward is +z.
function detailedFigure() {
  const P = [];
  for (const s of [-1, 1]) {
    const leg = s < 0 ? 1 : 2;
    P.push(piece(new T.BoxGeometry(0.11, 0.08, 0.26), leg, 5, (g) => g.translate(0.1 * s, 0.04, 0.04)));
    P.push(piece(new T.CylinderGeometry(0.068, 0.055, 0.84, 6, 1, true), leg, 1, (g) => g.translate(0.1 * s, 0.5, 0)));
    const arm = s < 0 ? 3 : 4;
    P.push(piece(new T.CylinderGeometry(0.062, 0.05, 0.58, 5, 1, true), arm, 0, (g) => g.translate(0.235 * s, 1.12, 0)));
    P.push(piece(new T.BoxGeometry(0.07, 0.1, 0.075), arm, 2, (g) => g.translate(0.235 * s, 0.8, 0)));
  }
  // Coat: wide at the hem, narrow at the shoulders, flattened front to back.
  P.push(piece(new T.CylinderGeometry(0.19, 0.25, 0.9, 8, 1, false), 0, 0, (g) => g.scale(1, 1, 0.72).translate(0, 1.0, 0)));
  P.push(piece(new T.CylinderGeometry(0.085, 0.1, 0.1, 6, 1, true), 0, 4, (g) => g.translate(0, 1.49, 0)));
  // Scarf tail down the front.
  P.push(piece(new T.BoxGeometry(0.08, 0.26, 0.03), 0, 4, (g) => g.translate(0.06, 1.33, 0.15)));
  P.push(piece(new T.SphereGeometry(0.105, 6, 4), 0, 2, (g) => g.scale(0.95, 1.12, 1).translate(0, 1.64, 0.01)));
  // Woolly hat (or hair): the crown of the head and a turn-up.
  P.push(piece(new T.SphereGeometry(0.114, 6, 2, 0, Math.PI * 2, 0, Math.PI / 2), 0, 3, (g) => g.scale(1, 1.25, 1).translate(0, 1.665, 0)));
  // Umbrella in the right hand: canopy, ribs' tip and shaft.
  P.push(piece(new T.ConeGeometry(0.56, 0.24, 8, 1, false), 5, 6, (g) => g.translate(0.14, 2.1, 0.16)));
  P.push(piece(new T.CylinderGeometry(0.012, 0.012, 0.95, 3, 1, true), 5, 7, (g) => g.translate(0.14, 1.66, 0.16)));
  // Shopping bag in the left hand.
  P.push(piece(new T.BoxGeometry(0.28, 0.3, 0.11), 6, 8, (g) => g.translate(-0.27, 0.64, 0)));
  return mergeGeometries(P);
}
function farFigure() {
  const P = [];
  P.push(piece(new T.BoxGeometry(0.3, 0.62, 0.16), 1, 1, (g) => g.translate(0, 0.31, 0)));
  P.push(piece(new T.CylinderGeometry(0.2, 0.27, 0.92, 4, 1, false), 0, 0, (g) => g.rotateY(Math.PI / 4).scale(1, 1, 0.75).translate(0, 1.04, 0)));
  P.push(piece(new T.OctahedronGeometry(0.13), 0, 3, (g) => g.scale(1, 1.2, 1).translate(0, 1.64, 0)));
  P.push(piece(new T.ConeGeometry(0.56, 0.22, 6, 1, true), 5, 6, (g) => g.translate(0.1, 2.08, 0.1)));
  return mergeGeometries(P);
}

function lifeMaterial() {
  const m = new T.MeshStandardMaterial({ roughness: 0.8, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute float ps;
attribute vec3 aCoat;
attribute vec4 aLeg;
attribute vec3 aAcc;
attribute vec3 aScarf;
attribute vec4 aMisc;
varying vec3 vCol;
varying float vRough;
mat3 lifeRx(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
const vec3 UMB[6] = vec3[6](vec3(0.02), vec3(0.03, 0.05, 0.14), vec3(0.45, 0.04, 0.05), vec3(0.04, 0.16, 0.08), vec3(0.6, 0.5, 0.32), vec3(0.62, 0.64, 0.68));
const vec3 BAG[6] = vec3[6](vec3(0.5, 0.36, 0.2), vec3(0.85, 0.83, 0.8), vec3(0.6, 0.05, 0.06), vec3(0.05, 0.25, 0.12), vec3(0.03), vec3(0.75, 0.56, 0.18));`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        `float lPart = floor(ps / 16.0 + 0.01), lSlot = ps - lPart * 16.0;
float lSw = sin(aMisc.x) * abs(aMisc.y);
bool lFilm = aMisc.y < 0.0, lUmb = aMisc.z >= 0.0, lBag = aMisc.w >= 0.0;
float lAng = 0.0, lHide = 0.0;
vec3 lPiv = vec3(0.0, 1.41, 0.0);
if (lPart == 1.0) { lAng = lSw; lPiv = vec3(0.0, 0.92, 0.0); }
else if (lPart == 2.0) { lAng = -lSw; lPiv = vec3(0.0, 0.92, 0.0); }
else if (lPart == 3.0) lAng = -lSw * 0.85;
else if (lPart == 4.0) lAng = lUmb ? -0.95 : lFilm ? -1.45 : lSw * 0.85;
else if (lPart == 5.0) lHide = lUmb ? 0.0 : 1.0;
else if (lPart == 6.0) { lAng = -lSw * 0.6; lHide = lBag ? 0.0 : 1.0; }
mat3 lR = lifeRx(lAng);
vec3 objectNormal = lR * vec3(normal);
#ifdef USE_TANGENT
vec3 objectTangent = vec3(tangent.xyz);
#endif`,
      )
      .replace(
        "#include <begin_vertex>",
        `vec3 transformed = lPiv + lR * (vec3(position) - lPiv);
transformed.y += abs(cos(aMisc.x)) * 0.035 * min(1.0, abs(aMisc.y) * 2.0);
transformed *= 1.0 - lHide;
vec3 lc = aCoat; float lr = 0.78;
if (lSlot == 1.0) lc = aLeg.rgb;
else if (lSlot == 2.0) { lc = mix(vec3(0.62, 0.43, 0.33), vec3(0.2, 0.12, 0.08), aLeg.w); lr = 0.6; }
else if (lSlot == 3.0) lc = aAcc;
else if (lSlot == 4.0) lc = aScarf;
else if (lSlot == 5.0) { lc = vec3(0.025); lr = 0.35; }
else if (lSlot == 6.0) { lc = UMB[int(max(aMisc.z, 0.0))]; lr = 0.22; }
else if (lSlot == 7.0) { lc = vec3(0.05); lr = 0.4; }
else if (lSlot == 8.0) { lc = BAG[int(max(aMisc.w, 0.0))]; lr = 0.55; }
vCol = lc; vRough = lr;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCol;\nvarying float vRough;")
      .replace("vec4 diffuseColor = vec4( diffuse, opacity );", "vec4 diffuseColor = vec4( vCol, opacity );")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vRough;");
  };
  m.customProgramCacheKey = () => "london-life-1";
  return m;
}

function instanced(geo, mat, cap, name) {
  const attrs = { aCoat: 3, aLeg: 4, aAcc: 3, aScarf: 3, aMisc: 4 };
  const buf = {};
  for (const [k, n] of Object.entries(attrs)) {
    const a = new T.InstancedBufferAttribute(new Float32Array(cap * n), n);
    a.setUsage(T.DynamicDrawUsage);
    geo.setAttribute(k, a);
    buf[k] = a;
  }
  const mesh = new T.InstancedMesh(geo, mat, cap);
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = false;
  mesh.name = name;
  return { mesh, buf, cap };
}

// ---- the crowd ------------------------------------------------------------
export function buildLife(scene, mobile = false) {
  const t0 = performance.now();
  const grid = buildGrid();
  const lanes = ROUTES.flatMap((r) => lanesOf(grid, r));
  let seed = 20261214;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const scale = mobile ? 0.45 : 1;

  const people = [];
  for (let li = 0; li < lanes.length; li++) {
    const L = lanes[li],
      len = (L.n - 1) * STEP;
    // Phones keep most of the forecourt's crowd (the opening view) and thin the rest.
    let want = Math.round(len * L.d * (L.hero ? Math.max(scale, 0.8) : scale));
    while (want > 0) {
      const r = rand(),
        size = Math.min(want, r < 0.32 ? 1 : r < 0.68 ? 2 : r < 0.88 ? 3 : 4),
        s0 = rand() * len,
        dir = rand() < 0.5 ? -1 : 1,
        idle = rand() < L.idle,
        speed = idle ? 0 : 1.05 + rand() * 0.45,
        lat0 = (rand() * 2 - 1) * 0.5,
        rainy = rand() < 0.55;
      for (let k = 0; k < size; k++) {
        const umb = rainy && (k === 0 || rand() < 0.55) ? Math.floor(rand() * 6) : -1;
        const hat = rand() < 0.6;
        people.push({
          lane: li,
          s: Math.min(len, Math.max(0, s0 + (idle ? (k - size / 2) * 0.7 : (rand() - 0.5) * 1.4))),
          dir,
          lat: Math.max(-0.95, Math.min(0.95, lat0 + (k - (size - 1) / 2) * (idle ? 0.55 : 0.38))),
          base: speed,
          speed,
          panic: 0,
          film: false,
          phase: rand() * 6.28,
          yaw: 0,
          face: idle ? rand() * 6.28 : null,
          x: 0,
          y: 0,
          z: 0,
          sc: 0.9 + rand() * 0.16,
          coat: pick(COATS).map((c) => c * (0.85 + rand() * 0.3)),
          leg: [...pick(LEGS), rand()],
          acc: hat ? pick(KNITS) : pick(HAIR),
          scarf: pick(KNITS),
          umb,
          bag: rand() < (L.x[0] > 150 ? 0.42 : 0.22) ? Math.floor(rand() * 6) : -1,
        });
      }
      want -= size;
    }
  }

  const mat = lifeMaterial();
  const near = instanced(detailedFigure(), mat, mobile ? 30 : 64, "london-life-near");
  const far = instanced(farFigure(), mat, mobile ? 130 : 300, "london-life-far");
  const group = new T.Group();
  group.name = "london-life";
  group.add(near.mesh, far.mesh);
  scene.add(group);
  const triN = near.mesh.geometry.attributes.position.count,
    triF = far.mesh.geometry.attributes.position.count;
  group.userData = {
    people: people.length,
    lanes: lanes.length,
    vertsPerFigure: [triN, triF],
    maxIndices: near.cap * triN + far.cap * triF,
    buildMs: 0,
  };

  const NEAR = mobile ? 48 : 58,
    FAR = mobile ? 150 : 230,
    FLEE = 22,
    CALM = 34,
    WATCH = 42;
  const frustum = new T.Frustum(),
    pv = new T.Matrix4(),
    sphere = new T.Sphere(new T.Vector3(), 1.3),
    nearList = [];

  // Place each person on its lane (also at build, so the first frame has them).
  function place(p) {
    const L = lanes[p.lane],
      len = (L.n - 1) * STEP;
    let s = p.s;
    if (L.loop) s = ((s % len) + len) % len;
    const f = Math.min(L.n - 1.0001, Math.max(0, s / STEP)),
      i = Math.floor(f),
      t = f - i,
      j = Math.min(L.n - 1, i + 1),
      w = L.w[i] + (L.w[j] - L.w[i]) * t,
      nx = L.nx[i],
      nz = L.nz[i];
    p.x = L.x[i] + (L.x[j] - L.x[i]) * t + nx * p.lat * w;
    p.z = L.z[i] + (L.z[j] - L.z[i]) * t + nz * p.lat * w;
    p.y = L.y[i] + (L.y[j] - L.y[i]) * t;
    return { tx: -nz, tz: nx };
  }
  for (const p of people) {
    const { tx, tz } = place(p);
    p.yaw = p.face ?? Math.atan2(tx * p.dir, tz * p.dir);
  }
  group.userData.buildMs = +(performance.now() - t0).toFixed(1);

  const write = (o, i, p, pose) => {
    const e = o.mesh.instanceMatrix.array,
      k = i * 16,
      c = Math.cos(p.yaw) * p.sc,
      s = Math.sin(p.yaw) * p.sc;
    e[k] = c;
    e[k + 1] = 0;
    e[k + 2] = -s;
    e[k + 3] = 0;
    e[k + 4] = 0;
    e[k + 5] = p.sc;
    e[k + 6] = 0;
    e[k + 7] = 0;
    e[k + 8] = s;
    e[k + 9] = 0;
    e[k + 10] = c;
    e[k + 11] = 0;
    e[k + 12] = p.x;
    e[k + 13] = p.y;
    e[k + 14] = p.z;
    e[k + 15] = 1;
    const b = o.buf;
    b.aCoat.array.set(p.coat, i * 3);
    b.aLeg.array.set(p.leg, i * 4);
    b.aAcc.array.set(p.acc, i * 3);
    b.aScarf.array.set(p.scarf, i * 3);
    const m = b.aMisc.array;
    m[i * 4] = p.phase;
    m[i * 4 + 1] = pose;
    m[i * 4 + 2] = p.umb;
    m[i * 4 + 3] = p.bag;
  };
  const flush = (o, n) => {
    o.mesh.count = n;
    o.mesh.instanceMatrix.needsUpdate = true;
    for (const a of Object.values(o.buf)) a.needsUpdate = true;
  };

  function update(dt, camera, dino) {
    dt = Math.min(0.1, Math.max(0, dt || 0));
    const dx0 = dino?.position?.x ?? dino?.x,
      dz0 = dino?.position?.z ?? dino?.z,
      hasDino = Number.isFinite(dx0) && Number.isFinite(dz0) && dino?.visible !== false;
    for (const p of people) {
      const L = lanes[p.lane],
        len = (L.n - 1) * STEP;
      // Lane tangent here (the direction s grows).
      const i = Math.min(L.n - 2, Math.max(0, Math.floor(p.s / STEP))),
        tx = L.x[i + 1] - L.x[i],
        tz = L.z[i + 1] - L.z[i],
        tl = Math.hypot(tx, tz) || 1;
      let target = p.base,
        latGoal = null;
      p.film = false;
      if (hasDino) {
        const ax = p.x - dx0,
          az = p.z - dz0,
          d = Math.hypot(ax, az);
        if (d < FLEE) p.panic = 1;
        else if (d > CALM) p.panic = Math.max(0, p.panic - dt * 0.25);
        if (p.panic > 0.05) {
          // Run along the pavement away from it, and to the far edge.
          const along = (ax * tx + az * tz) / tl;
          if (Math.abs(along) > 0.15 * d || d < 6) p.dir = along >= 0 ? 1 : -1;
          const across = ax * L.nx[i] + az * L.nz[i];
          latGoal = across >= 0 ? 0.95 : -0.95;
          target = 2.2 + 1.8 * p.panic;
          p.face = null;
        } else if (d < WATCH && (p.phase * 7) % 1 < 0.35) {
          // Further off, some stop and film it.
          target = 0;
          p.film = true;
        }
      }
      p.speed += (target - p.speed) * Math.min(1, dt * (target > p.speed ? 3.5 : 1.5));
      let ds = p.speed * p.dir * dt;
      if (!L.loop) {
        const next = p.s + ds;
        if (next < 0 || next > len) {
          if (p.panic > 0.05) ds = 0;
          else p.dir = -p.dir, ds = 0;
        }
      }
      p.s = L.loop ? p.s + ds : Math.min(len, Math.max(0, p.s + ds));
      if (L.loop) p.s = ((p.s % len) + len) % len;
      if (latGoal !== null) p.lat += (latGoal - p.lat) * Math.min(1, dt * 1.6);
      p.phase += dt * p.speed * 4.4;
      const px = p.x,
        pz = p.z;
      place(p);
      let yaw = null;
      if (p.film) yaw = Math.atan2(dx0 - p.x, dz0 - p.z);
      else if (p.speed > 0.15) {
        const mx = p.x - px,
          mz = p.z - pz;
        yaw = mx * mx + mz * mz > 1e-6 ? Math.atan2(mx, mz) : Math.atan2((tx / tl) * p.dir, (tz / tl) * p.dir);
      } else if (p.face !== null) yaw = p.face;
      if (yaw !== null) {
        let dy = yaw - p.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        p.yaw += dy * Math.min(1, dt * 6);
      }
      if (p.speed <= 0.15 && !p.film) p.phase += dt * 0.4;
    }

    // Cull and choose a level of detail; the nearest get the detailed figure.
    if (!camera) return;
    camera.updateMatrixWorld();
    pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(pv);
    const cx = camera.position.x,
      cy = camera.position.y,
      cz = camera.position.z;
    nearList.length = 0;
    let nf = 0;
    for (let k = 0; k < people.length; k++) {
      const p = people[k],
        d2 = (p.x - cx) ** 2 + (p.y + 1 - cy) ** 2 + (p.z - cz) ** 2;
      if (d2 > FAR * FAR) continue;
      sphere.center.set(p.x, p.y + 1, p.z);
      if (!frustum.intersectsSphere(sphere)) continue;
      if (d2 < NEAR * NEAR) nearList.push(d2, k);
      else if (nf < far.cap) write(far, nf++, p, p.speed > 0.2 ? Math.min(0.7, p.speed * 0.3) : 0);
    }
    let nn = 0;
    if (nearList.length > 2 * near.cap) {
      const idx = [];
      for (let k = 0; k < nearList.length; k += 2) idx.push(k);
      idx.sort((a, b) => nearList[a] - nearList[b]);
      const order = idx.map((k) => nearList[k + 1]);
      for (const k of order) {
        const p = people[k],
          pose = p.film ? -0.01 : p.speed > 0.2 ? Math.min(0.75, p.speed * 0.3) : 0;
        if (nn < near.cap) write(near, nn++, p, pose);
        else if (nf < far.cap) write(far, nf++, p, pose);
      }
    } else
      for (let k = 1; k < nearList.length; k += 2) {
        const p = people[nearList[k]];
        write(near, nn++, p, p.film ? -0.01 : p.speed > 0.2 ? Math.min(0.75, p.speed * 0.3) : 0);
      }
    flush(near, nn);
    flush(far, nf);
    group.userData.drawn = [nn, nf];
  }
  // For tests: the crowd, and whether a point is inside a wall or water.
  update.debug = { people, lanes, wall: (x, z) => hard(grid, x, z) };
  return update;
}
