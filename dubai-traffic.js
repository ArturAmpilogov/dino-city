// DC43 TRAFFIC: Downtown Dubai's evening traffic on the Boulevard loop.
//
// Right-hand traffic both ways round Mohammed Bin Rashid Boulevard, the
// rounded rectangle centred on 0,0 (x +-172, z +-164, corner radius 58,
// half road width 11; see review/CODEX.md DC43). Each direction has two
// running lanes, 1.9 m and 5.4 m right of the centre line, and the kerb lane
// at 9 m. Clockwise traffic (eastbound past the Mall) uses that kerb lane as
// the Dubai Mall taxi rank on the north straight: a queue of cream, red-roof
// RTA/DTC Camry taxis that creeps forward, the front one pulling out into
// the flow every few seconds while a passing taxi pulls in at the back.
//
// The fleet is original procedural geometry: Camry-style taxis (with a lit
// roof sign), Patrol-style and Land Cruiser-style SUVs, compact hatchbacks,
// delivery vans with an invented livery stripe, and the odd low luxury
// coupe. Each has lit headlights and tail lights, chrome or black grille,
// mirrors, bumpers, invented white plates and a baked contact shadow.
//
// Two instanced meshes per vehicle type (full and distant detail) plus two
// wheel meshes; only cars in the camera frustum are written each frame and
// empty meshes are hidden, so a chase view issues a handful of draw calls
// and no shadow pass. Paint varies per instance through instanceColor,
// applied only where a vertex is marked as paint (glass, lights and trim keep
// their colour). Traffic is visual only and never blocks the game.
//
// R26: traffic meets the dinosaur by the rules in civil-contact.js. A car
// brakes progressively for it and stops STOP short, forward only; one it
// stands on is held (no sliding across lanes) and dips and rocks on its
// springs, then pulls away once free. Feet clear above the roof (over the
// road's own height) hold nothing. A landed stomp kicks the cars round it.
// Queues, the rank and lane changes keep their own spacing rules.
//
// buildTraffic(scene, mobile) returns { update(dt, time, camera, dino), cars }.

import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import * as layout from "./dubai-layout.js";
// R26: the contact rules shared by every city's civilian traffic.
import * as civil from "./civil-contact.js";

// ---- the loop ------------------------------------------------------------
const A = 172,
  B = 164,
  R = 58;
const SX = A - R, // half length of the north/south straights (114)
  SZ = B - R, // half length of the east/west straights (106)
  ARC = (Math.PI / 2) * R;
// Segment start distances, clockwise (as seen on the map, north up) from the
// west end of the north straight: N straight east, NE arc, E straight south,
// SE arc, S straight west, SW arc, W straight north, NW arc.
const SEG = [2 * SX, ARC, 2 * SZ, ARC, 2 * SX, ARC, 2 * SZ, ARC];
const SEG0 = [];
let LOOP = 0;
for (const l of SEG) {
  SEG0.push(LOOP);
  LOOP += l;
}
const CORNERS = [
  [SX, -SZ, -Math.PI / 2],
  [SX, SZ, 0],
  [-SX, SZ, Math.PI / 2],
  [-SX, -SZ, Math.PI],
];
// Lanes: distance right of the centre line, in the direction of travel.
const LANE = [1.9, 5.4, 9.0];
// Taxi rank: clockwise kerb lane on the north straight, Mall frontage.
const RANK_FRONT_X = 120,
  RANK_GAP = 6.6;
const sOfNorthX = (x) => x + SX;

const out = { x: 0, z: 0, tx: 0, tz: 0, k: 1 };
// Point `oOut` metres outward of the centre line at loop distance s
// (clockwise), with the clockwise tangent and the length ratio k of that
// offset line to the centre line (corners only).
function loopAt(s, oOut) {
  s = ((s % LOOP) + LOOP) % LOOP;
  let i = 7;
  while (i > 0 && s < SEG0[i]) i--;
  const u = s - SEG0[i];
  out.k = 1;
  if (i & 1) {
    const c = CORNERS[i >> 1],
      a = c[2] + u / R,
      ca = Math.cos(a),
      sa = Math.sin(a),
      r = R + oOut;
    out.x = c[0] + r * ca;
    out.z = c[1] + r * sa;
    out.tx = -sa;
    out.tz = ca;
    out.k = r / R;
  } else if (i === 0) {
    out.x = -SX + u;
    out.z = -B - oOut;
    out.tx = 1;
    out.tz = 0;
  } else if (i === 2) {
    out.x = A + oOut;
    out.z = -SZ + u;
    out.tx = 0;
    out.tz = 1;
  } else if (i === 4) {
    out.x = SX - u;
    out.z = B + oOut;
    out.tx = -1;
    out.tz = 0;
  } else {
    out.x = -A - oOut;
    out.z = SZ - u;
    out.tx = 0;
    out.tz = -1;
  }
  return out;
}
// Clockwise traffic has the inside of the loop on its right.
const outward = (dir, lane) => (dir > 0 ? -lane : lane);

// ---- geometry --------------------------------------------------------------
const C = (r, g, b) => [r, g, b];
const GLASS = C(0.07, 0.09, 0.12),
  BLACK = C(0.035, 0.035, 0.04),
  TRIM = C(0.11, 0.11, 0.12),
  CHROME = C(0.75, 0.76, 0.78),
  HEAD = C(1.0, 0.93, 0.78),
  TAIL = C(0.85, 0.05, 0.03),
  AMBER = C(1.0, 0.55, 0.1),
  PLATE = C(0.92, 0.92, 0.9),
  PLATE_INK = C(0.08, 0.08, 0.1),
  SHADOW = C(0.015, 0.015, 0.018),
  WHITE = C(0.94, 0.94, 0.93);

function part(g, color, o = {}) {
  if (g.index) g = g.toNonIndexed();
  if (g.attributes.uv) g.deleteAttribute("uv");
  const n = g.attributes.position.count,
    col = new Float32Array(n * 3),
    em = new Float32Array(n * 3),
    ro = new Float32Array(n),
    pa = new Float32Array(n),
    e = o.emis ?? 0;
  for (let i = 0; i < n; i++) {
    col.set(color, i * 3);
    em[i * 3] = color[0] * e;
    em[i * 3 + 1] = color[1] * e;
    em[i * 3 + 2] = color[2] * e;
    ro[i] = o.rough ?? 0.45;
    pa[i] = o.paint ? 1 : 0;
  }
  g.setAttribute("color", new T.BufferAttribute(col, 3));
  g.setAttribute("emis", new T.BufferAttribute(em, 3));
  g.setAttribute("rough", new T.BufferAttribute(ro, 1));
  g.setAttribute("paint", new T.BufferAttribute(pa, 1));
  return g;
}
// LO builds the distant level of detail: profiles lose their bevels and
// small unlit details (plates, mirrors, trim) are dropped after the build.
let LO = false;
function box(w, h, l, x, y, z, color, o) {
  const g = new T.BoxGeometry(w, h, l);
  g.translate(x, y, z);
  const r = part(g, color, o);
  r.userData.small = !(o?.emis > 0) && Math.max(w, l) < 0.6 && Math.min(w, h, l) < 0.2;
  return r;
}
// A side profile [[forward, up], ...] extruded across the car, width w.
function prof(pts, w, color, o, bevel = 0.04) {
  if (LO) bevel = 0;
  const sh = new T.Shape(pts.map(([u, v]) => new T.Vector2(u, v)));
  const g = new T.ExtrudeGeometry(sh, {
    depth: w - 2 * bevel,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    curveSegments: LO ? 1 : 3,
  });
  g.rotateY(-Math.PI / 2);
  g.translate(w / 2 - bevel, 0, 0);
  return part(g, color, o);
}
// Lamps, grille, bumpers, plates, mirrors and the contact shadow every
// vehicle shares. L length, W width; heights hy (lamps), by (bumper).
function common(P, L, W, hy, by, o = {}) {
  const f = L / 2,
    paint = o.paintColor ?? WHITE,
    po = { paint: o.paint, rough: 0.3 },
    lz = o.lampZ ?? 0.01,
    pz = o.plateOut ?? 0.075;
  // Contact shadow: a single quad (only its top was ever visible).
  const sh = new T.PlaneGeometry(W + 0.35, L + 0.5);
  sh.rotateX(-Math.PI / 2);
  sh.translate(0, 0.05, 0);
  P.push(part(sh, SHADOW, { rough: 1 }));
  if (LO) {
    // Distant detail: one lit strip front and back, mirrors and plates go.
    P.push(box(W - 0.3, 0.11, 0.06, 0, hy, f + lz, HEAD, { emis: 1.8, rough: 0.2 }));
    P.push(box(W - 0.2, 0.12, 0.06, 0, hy + 0.06, -f - lz, TAIL, { emis: 1.4, rough: 0.2 }));
    return;
  }
  // Headlights: slim LED strips, inboard DRL; tails wrap round the corners.
  for (const s of [-1, 1]) {
    P.push(box(o.headW ?? 0.42, 0.11, 0.06, s * (W / 2 - 0.32), hy, f + lz, HEAD, { emis: 1.8, rough: 0.2 }));
    P.push(box(0.16, 0.035, 0.05, s * (W / 2 - 0.62), hy - 0.08, f + lz, HEAD, { emis: 2.2, rough: 0.2 }));
    P.push(box(0.36, 0.12, 0.06, s * (W / 2 - 0.25), hy + 0.06, -f - lz, TAIL, { emis: 1.4, rough: 0.2 }));
    P.push(box(0.06, 0.12, 0.3, s * (W / 2 + 0.005 - (o.sideIn ?? 0)), hy + 0.06, -f + 0.16, TAIL, { emis: 1.0, rough: 0.2 }));
    P.push(box(0.05, 0.06, 0.14, s * (W / 2 + 0.005 - (o.sideIn ?? 0)), hy, f - 0.12, AMBER, { emis: 0.9, rough: 0.2 }));
    // Mirrors.
    P.push(box(0.2, 0.12, 0.14, s * (W / 2 + 0.08), o.mirrorY ?? hy + 0.32, o.mirrorZ ?? f * 0.32, paint, po));
  }
  // Grille and bumpers.
  P.push(box(o.grilleW ?? W * 0.44, o.grilleH ?? 0.16, 0.05, 0, o.grilleY ?? hy - 0.02, f + lz + 0.005, o.grille ?? BLACK, { rough: 0.35 }));
  if (!o.noBumpers) {
    P.push(box(W + 0.02, 0.2, 0.14, 0, by, f - 0.02, o.bumper ?? TRIM, { rough: 0.6 }));
    P.push(box(W + 0.02, 0.2, 0.14, 0, by, -f + 0.02, o.bumper ?? TRIM, { rough: 0.6 }));
  }
  // Invented plates: white Dubai-style plate, code letter and digits block.
  for (const z of [f + pz, -f - pz]) {
    const sz = Math.sign(z);
    P.push(box(0.52, 0.12, 0.02, 0, by + 0.02, z, PLATE, { rough: 0.5 }));
    P.push(box(0.08, 0.07, 0.022, -0.18, by + 0.02, z + sz * 0.003, C(0.75, 0.1, 0.08), { rough: 0.5 }));
    P.push(box(0.26, 0.06, 0.022, 0.06, by + 0.02, z + sz * 0.003, PLATE_INK, { rough: 0.5 }));
  }
}

// Each spec: geometry, length, width, wheel radius, wheel track/axles, cruise
// speed (m/s), whether instances are repainted, and a paint palette.
// Bend a part's vertices in place: x scaled by k(x, y, z). Used for the
// shoulder tumblehome and the rounded plan of the taxi so it reads as a
// pressed-steel sedan, not an extruded slab.
function warp(g, k) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * k(p.getX(i), p.getY(i), p.getZ(i)));
  p.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
// Thin stroke for sign lettering; always a small (near-only) detail.
function stroke(w, h, x, y, z, rz, color) {
  const g = new T.BoxGeometry(w, h, 0.012);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  const r = part(g, color, { rough: 0.5 });
  r.userData.small = true;
  return r;
}
// Near-only detail: dropped from the distant level of detail.
const det = (g) => ((g.userData.small = true), g);
// Toyota Camry style Dubai Taxi: cream body, red roof, lit TAXI sign.
function sedanTaxi() {
  const L = 4.88,
    W = 1.84,
    f = L / 2,
    CREAM = C(0.93, 0.86, 0.67),
    RED = C(0.74, 0.06, 0.05),
    INK = C(0.5, 0.04, 0.03),
    SIGN = C(1.0, 0.93, 0.66),
    P = [];
  // Plan rounding at both ends and a soft shoulder above the waist.
  const plan = (z) => 1 - 0.09 * clamp01((Math.abs(z) - (f - 0.42)) / 0.42) ** 2;
  const shoulder = (y) => 1 - 0.06 * clamp01((y - 0.66) / 0.32);
  const tumble = (y) => 1 - 0.17 * clamp01((y - 0.97) / 0.47);
  // Half width of the warped body skin at height y, position z.
  const skin = (y, z) => (W / 2) * plan(z) * shoulder(y);
  // Lower body: low nose, long raked hood, short high deck with a lip.
  P.push(
    warp(
      prof(
        [
          [-2.44, 0.3],
          [2.38, 0.3],
          [2.44, 0.4],
          [2.45, 0.58],
          [2.41, 0.7],
          [2.3, 0.77],
          [1.9, 0.83],
          [1.15, 0.95],
          [-1.9, 0.99],
          [-2.3, 1.0],
          [-2.4, 0.95],
          [-2.45, 0.78],
          [-2.43, 0.42],
        ],
        W,
        CREAM,
        { rough: 0.28 },
      ),
      (x, y, z) => plan(z) * shoulder(y),
    ),
  );
  // Greenhouse: steep raked windscreen, fastback rear glass, narrowing roof.
  const pillarK = (x, y) => tumble(y);
  P.push(
    warp(
      prof(
        [
          [-1.92, 0.96],
          [1.16, 0.94],
          [0.08, 1.42],
          [-1.02, 1.445],
        ],
        W - 0.16,
        GLASS,
        { rough: 0.06 },
        0.02,
      ),
      pillarK,
    ),
  );
  // Red roof panel over the glass, flush with its narrowed top.
  P.push(
    prof(
      [
        [0.14, 1.415],
        [-1.06, 1.44],
        [-1.08, 1.475],
        [0.02, 1.455],
      ],
      W * 0.83 - 0.12,
      RED,
      { rough: 0.25 },
      0.02,
    ),
  );
  // Window frame: black A and B pillars, body-coloured C pillars, chrome
  // waist line, all following the tumblehome.
  for (const s of [-1, 1]) {
    const x = s * (W / 2 - 0.06);
    const pil = (pts, w, col, o) => {
      const g = prof(pts, w, col, o, 0);
      g.translate(x, 0, 0);
      return warp(g, pillarK);
    };
    P.push(pil([[1.16, 0.95], [1.04, 0.95], [0.0, 1.42], [0.1, 1.425]], 0.045, BLACK, { rough: 0.3 }));
    P.push(pil([[-0.28, 0.97], [-0.4, 0.97], [-0.42, 1.43], [-0.3, 1.43]], 0.045, BLACK, { rough: 0.3 }));
    P.push(pil([[-0.93, 1.445], [-1.05, 1.445], [-1.92, 0.97], [-1.4, 0.97]], 0.05, C(0.8, 0.73, 0.57), { rough: 0.6 }));
    P.push(det(box(0.02, 0.025, 2.95, s * (W / 2 - 0.085), 0.975, -0.38, CHROME, { rough: 0.15 })));
    // Door handles, rubbing strip, black sill and the Dubai Taxi door livery:
    // red emblem block on the front door, red wordmark and phone band behind.
    // Decal boxes are 12 mm thick, centred 2 mm proud of the skin.
    const on = (y, z, d = 0.012) => s * (skin(y, z) + d / 2 - 0.004);
    for (const z of [0.42, -0.62]) P.push(box(0.02, 0.025, 0.14, on(0.86, z, 0.02), 0.86, z, CHROME, { rough: 0.2 }));
    P.push(det(box(0.02, 0.035, 3.0, on(0.6, 0, 0.02), 0.6, -0.05, TRIM, { rough: 0.4 })));
    P.push(det(box(0.03, 0.1, 2.5, on(0.35, 0, 0.03), 0.35, -0.05, BLACK, { rough: 0.6 })));
    P.push(box(0.012, 0.16, 0.16, on(0.74, 0.62), 0.74, 0.62, RED, { rough: 0.35 }));
    P.push(det(box(0.012, 0.06, 0.62, on(0.76, -0.55), 0.76, -0.55, RED, { rough: 0.35 })));
    P.push(det(box(0.012, 0.03, 0.5, on(0.68, -0.55), 0.68, -0.55, INK, { rough: 0.5 })));
    // Swept headlamp tails along the front fenders.
    P.push(box(0.04, 0.07, 0.3, on(0.7, f - 0.08, 0.04), 0.7, f - 0.2, HEAD, { emis: 1.6, rough: 0.2 }));
    // Vertical fog lamp bezels beside the big lower grille.
    P.push(box(0.12, 0.16, 0.04, s * 0.72, 0.42, f + 0.0, BLACK, { rough: 0.35 }));
  }
  // Camry face: wide black lower grille with a chrome bar, slim upper grille.
  P.push(box(1.22, 0.14, 0.05, 0, 0.37, f + 0.005, BLACK, { rough: 0.4 }));
  P.push(det(box(1.1, 0.025, 0.06, 0, 0.39, f + 0.01, CHROME, { rough: 0.2 })));
  // Rear: chrome strip between the tail lamps, dark diffuser.
  P.push(det(box(0.72, 0.035, 0.03, 0, 0.71, -f - 0.0, CHROME, { rough: 0.2 })));
  P.push(det(box(1.3, 0.1, 0.04, 0, 0.36, -f + 0.0, BLACK, { rough: 0.6 })));
  // Roof sign: black foot, lit body with red band and TAXI / Arabic lettering.
  P.push(box(0.68, 0.035, 0.24, 0, 1.475, -0.42, BLACK, { rough: 0.5 }));
  P.push(box(0.66, 0.15, 0.2, 0, 1.565, -0.42, SIGN, { emis: 0.85, rough: 0.3 }));
  P.push(box(0.67, 0.035, 0.21, 0, 1.505, -0.42, RED, { emis: 0.25, rough: 0.3 }));
  P.push(det(box(0.6, 0.02, 0.16, 0, 1.648, -0.42, RED, { rough: 0.3 })));
  {
    // Front face, read from ahead of the car: the word runs towards +x.
    const zf = -0.42 + 0.106,
      y = 1.575,
      h = 0.085,
      t = 0.018;
    const at = (i) => -0.13 + i * 0.087;
    // T
    P.push(stroke(0.06, t, at(0), y + h / 2 - t / 2, zf, 0, INK));
    P.push(stroke(t, h, at(0), y, zf, 0, INK));
    // A
    P.push(stroke(t, h, at(1) - 0.022, y, zf, -0.22, INK));
    P.push(stroke(t, h, at(1) + 0.022, y, zf, 0.22, INK));
    P.push(stroke(0.04, t * 0.8, at(1), y - 0.008, zf, 0, INK));
    // X
    P.push(stroke(t, h * 1.05, at(2), y, zf, 0.55, INK));
    P.push(stroke(t, h * 1.05, at(2), y, zf, -0.55, INK));
    // I
    P.push(stroke(t, h, at(3), y, zf, 0, INK));
    // Rear face: Arabic-style wordmark, a baseline with risers and dots.
    const zb = -0.42 - 0.106;
    P.push(stroke(0.36, t, 0, y - 0.025, zb, 0, INK));
    for (const [x, hh] of [[-0.15, 0.07], [-0.06, 0.05], [0.0, 0.08], [0.08, 0.05], [0.15, 0.06]])
      P.push(stroke(t, hh, x, y - 0.025 + hh / 2, zb, 0, INK));
    for (const x of [-0.11, 0.04, 0.12]) P.push(stroke(0.02, 0.02, x, y - 0.06, zb, 0, INK));
  }
  common(P, L, W, 0.64, 0.5, {
    paintColor: CREAM,
    grille: CHROME,
    grilleW: 0.86,
    grilleH: 0.05,
    grilleY: 0.62,
    headW: 0.4,
    lampZ: 0,
    sideIn: 0.04,
    plateOut: 0.015,
    noBumpers: true,
    mirrorY: 1.02,
    mirrorZ: 0.88,
  });
  return { geo: P, L, W, r: 0.33, axle: 1.42, track: W / 2 - 0.1, cruise: 12.5, paint: false };
}
function patrol() {
  const L = 5.17,
    W = 1.99,
    P = [];
  P.push(
    prof(
      [
        [-2.58, 0.42],
        [2.58, 0.42],
        [2.6, 0.8],
        [2.5, 1.08],
        [1.55, 1.18],
        [-2.55, 1.21],
        [-2.6, 0.95],
      ],
      W,
      WHITE,
      { paint: true, rough: 0.28 },
    ),
  );
  P.push(
    prof(
      [
        [-2.48, 1.19],
        [1.48, 1.16],
        [0.92, 1.8],
        [-2.4, 1.84],
      ],
      W - 0.12,
      GLASS,
      { rough: 0.08 },
      0.03,
    ),
  );
  P.push(box(W - 0.2, 0.06, 3.3, 0, 1.86, -0.72, WHITE, { paint: true, rough: 0.3 }));
  P.push(box(W - 0.06, 0.6, 0.14, 0, 1.5, -0.25, WHITE, { paint: true, rough: 0.3 }));
  P.push(box(W - 0.06, 0.6, 0.18, 0, 1.5, -2.3, WHITE, { paint: true, rough: 0.3 }));
  for (const s of [-1, 1]) P.push(box(0.06, 0.06, 2.8, s * (W / 2 - 0.2), 1.92, -0.75, CHROME, { rough: 0.2 }));
  P.push(box(W + 0.02, 0.06, 3.6, 0, 0.82, 0, CHROME, { rough: 0.2 })); // chrome belt
  P.push(box(W + 0.03, 0.14, 2.4, 0, 0.5, 0, TRIM, { rough: 0.6 })); // side step
  common(P, L, W, 0.95, 0.55, { grille: CHROME, grilleW: 1.0, grilleH: 0.3, headW: 0.46, mirrorY: 1.3 });
  return {
    geo: P,
    L,
    W,
    r: 0.4,
    axle: 1.5,
    track: W / 2 - 0.1,
    cruise: 13.5,
    paint: true,
    palette: [0xf2f2f0, 0xf2f2f0, 0x1b1c1e, 0xb9bcc0, 0xe9e2d2, 0x50555b],
  };
}
function cruiser() {
  const L = 4.95,
    W = 1.98,
    P = [];
  P.push(
    prof(
      [
        [-2.47, 0.45],
        [2.47, 0.45],
        [2.48, 0.85],
        [2.4, 1.1],
        [1.5, 1.17],
        [-2.46, 1.2],
        [-2.48, 0.9],
      ],
      W,
      WHITE,
      { paint: true, rough: 0.3 },
    ),
  );
  P.push(
    prof(
      [
        [-2.4, 1.18],
        [1.42, 1.15],
        [0.98, 1.82],
        [-2.36, 1.86],
      ],
      W - 0.12,
      GLASS,
      { rough: 0.08 },
      0.03,
    ),
  );
  P.push(box(W - 0.18, 0.07, 3.3, 0, 1.88, -0.7, WHITE, { paint: true, rough: 0.3 }));
  P.push(box(W - 0.06, 0.62, 0.16, 0, 1.5, -0.2, BLACK, { rough: 0.4 })); // blacked B pillar
  P.push(box(W - 0.06, 0.62, 0.22, 0, 1.5, -2.25, WHITE, { paint: true, rough: 0.3 }));
  P.push(box(W + 0.05, 0.3, 4.1, 0, 0.62, 0, TRIM, { rough: 0.7 })); // cladding
  for (const s of [-1, 1]) P.push(box(0.07, 0.05, 2.8, s * (W / 2 - 0.18), 1.95, -0.7, BLACK));
  common(P, L, W, 0.98, 0.58, { grille: TRIM, grilleW: 1.2, grilleH: 0.28, headW: 0.4, mirrorY: 1.32 });
  return {
    geo: P,
    L,
    W,
    r: 0.4,
    axle: 1.45,
    track: W / 2 - 0.1,
    cruise: 13,
    paint: true,
    palette: [0xf3f3f1, 0xd9cdb4, 0x2a2b2d, 0x9ea2a6, 0xf3f3f1, 0x6b5a45],
  };
}
function compact() {
  const L = 4.3,
    W = 1.76,
    P = [];
  P.push(
    prof(
      [
        [-2.15, 0.3],
        [2.15, 0.3],
        [2.15, 0.6],
        [2.0, 0.78],
        [1.0, 0.9],
        [-2.08, 0.96],
        [-2.15, 0.62],
      ],
      W,
      WHITE,
      { paint: true, rough: 0.3 },
    ),
  );
  P.push(
    prof(
      [
        [-2.05, 0.94],
        [0.98, 0.89],
        [0.2, 1.38],
        [-1.9, 1.42],
        [-2.1, 1.02],
      ],
      W - 0.14,
      GLASS,
      { rough: 0.08 },
      0.03,
    ),
  );
  P.push(box(W - 0.26, 0.05, 2.0, 0, 1.42, -0.85, WHITE, { paint: true, rough: 0.3 }));
  P.push(box(W - 0.08, 0.44, 0.12, 0, 1.15, -0.45, BLACK, { rough: 0.4 }));
  common(P, L, W, 0.7, 0.42, { grilleW: 0.7, mirrorY: 1.02 });
  return {
    geo: P,
    L,
    W,
    r: 0.31,
    axle: 1.3,
    track: W / 2 - 0.1,
    cruise: 12,
    paint: true,
    palette: [0xc81f1f, 0x1f4fa8, 0xf2f2f0, 0xa8acb0, 0x202224, 0x2f7d7a, 0xe0b028],
  };
}
function van() {
  const L = 5.4,
    W = 2.0,
    P = [],
    ORANGE = C(0.95, 0.42, 0.08),
    TEAL = C(0.05, 0.42, 0.45);
  P.push(
    prof(
      [
        [-2.7, 0.4],
        [2.7, 0.4],
        [2.7, 0.95],
        [2.25, 1.22],
        [1.55, 2.45],
        [-2.7, 2.5],
      ],
      W,
      WHITE,
      { rough: 0.35 },
    ),
  );
  // Windscreen and cab side glass.
  P.push(
    prof(
      [
        [1.6, 1.26],
        [2.26, 1.24],
        [1.62, 2.28],
        [1.45, 2.28],
      ],
      W + 0.02,
      GLASS,
      { rough: 0.08 },
      0,
    ),
  );
  P.push(box(W + 0.02, 0.62, 0.7, 0, 1.75, 1.05, GLASS, { rough: 0.08 }));
  // Invented courier livery: orange band, teal sweep, roof marker lights.
  P.push(box(W + 0.03, 0.34, 3.8, 0, 1.38, -0.75, ORANGE, { rough: 0.35 }));
  P.push(box(W + 0.03, 0.12, 3.8, 0, 1.12, -0.75, TEAL, { rough: 0.35 }));
  P.push(box(W + 0.02, 0.06, 4.8, 0, 0.72, 0, TRIM));
  P.push(box(0.03, 2.0, 0.04, 0, 1.45, -2.715, TRIM)); // rear door split
  for (const s of [-1, 1]) P.push(box(0.1, 0.06, 0.06, s * 0.7, 2.53, 1.5, AMBER, { emis: 1.0 }));
  common(P, L, W, 0.95, 0.52, { paintColor: WHITE, grilleW: 1.0, grilleH: 0.24, mirrorY: 1.75, mirrorZ: 1.35 });
  return { geo: P, L, W, r: 0.36, axle: 1.75, track: W / 2 - 0.12, cruise: 11, paint: false };
}
function coupe() {
  const L = 4.7,
    W = 2.0,
    P = [];
  P.push(
    prof(
      [
        [-2.35, 0.24],
        [2.35, 0.24],
        [2.38, 0.42],
        [2.2, 0.6],
        [0.8, 0.74],
        [-2.3, 0.82],
        [-2.38, 0.58],
      ],
      W,
      WHITE,
      { paint: true, rough: 0.18 },
    ),
  );
  P.push(
    prof(
      [
        [-1.6, 0.8],
        [0.78, 0.72],
        [-0.15, 1.14],
        [-0.95, 1.15],
      ],
      W - 0.36,
      GLASS,
      { rough: 0.06 },
      0.04,
    ),
  );
  P.push(box(W - 0.2, 0.05, 1.7, 0, 0.72, -1.4, BLACK, { rough: 0.3 })); // engine louvres
  P.push(box(W - 0.2, 0.04, 0.3, 0, 0.9, -2.2, BLACK, { rough: 0.3 })); // spoiler
  for (const s of [-1, 1]) {
    P.push(box(0.05, 0.12, 0.9, s * (W / 2 + 0.005), 0.5, -0.9, BLACK)); // side intakes
    P.push(box(0.05, 0.12, 0.05, s * 0.75, 0.82, -2.2, BLACK));
  }
  common(P, L, W, 0.52, 0.32, { grilleW: 1.2, grilleH: 0.12, headW: 0.5, mirrorY: 0.86 });
  return {
    geo: P,
    L,
    W,
    r: 0.35,
    axle: 1.38,
    track: W / 2 - 0.12,
    cruise: 15,
    paint: true,
    palette: [0xf26a10, 0x8fd12a, 0x111214, 0xf2f2f0, 0xc9a03a, 0x2b4bd8],
  };
}
// Share of the moving fleet by type.
const MIX = [
  ["taxi", 0.34],
  ["patrol", 0.15],
  ["cruiser", 0.15],
  ["compact", 0.19],
  ["van", 0.09],
  ["coupe", 0.08],
];

// Distant wheel: plain tyre and rim disc, 168 vertices instead of 612.
function wheelGeometryLo() {
  const tire = new T.CylinderGeometry(1, 1, 1, 8);
  tire.rotateZ(Math.PI / 2);
  const rim = new T.CylinderGeometry(0.64, 0.64, 1.04, 6);
  rim.rotateZ(Math.PI / 2);
  return mergeGeometries([part(tire, BLACK, { rough: 0.9 }), part(rim, CHROME, { rough: 0.25 })]);
}
function wheelGeometry() {
  const P = [];
  const tire = new T.CylinderGeometry(1, 1, 1, 16);
  tire.rotateZ(Math.PI / 2);
  P.push(part(tire, BLACK, { rough: 0.9 }));
  const rim = new T.CylinderGeometry(0.64, 0.64, 1.04, 12);
  rim.rotateZ(Math.PI / 2);
  P.push(part(rim, CHROME, { rough: 0.25 }));
  for (let i = 0; i < 5; i++) {
    const sp = new T.BoxGeometry(1.08, 1.12, 0.14);
    sp.rotateX((i / 5) * Math.PI);
    P.push(part(sp, C(0.4, 0.41, 0.43), { rough: 0.3 }));
  }
  const hub = new T.CylinderGeometry(0.16, 0.16, 1.1, 8);
  hub.rotateZ(Math.PI / 2);
  P.push(part(hub, CHROME, { rough: 0.2 }));
  return mergeGeometries(P);
}

function vehicleMaterial() {
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute vec3 emis;
attribute float rough;
attribute float paint;
varying vec3 vEmis;
varying float vRough;`,
      )
      .replace(
        "#include <color_vertex>",
        `vColor = vec4(color, 1.0);
#ifdef USE_INSTANCING_COLOR
vColor.rgb = mix(vColor.rgb, vColor.rgb * instanceColor.rgb, paint);
#endif
#ifdef USE_BATCHING_COLOR
vColor.rgb = mix(vColor.rgb, vColor.rgb * getBatchingColor(getIndirectIndex(gl_DrawID)).rgb, paint);
#endif
vEmis = emis;
vRough = rough;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vEmis;\nvarying float vRough;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vRough;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vEmis;");
  };
  return m;
}

// ---- traffic -----------------------------------------------------------------
export function buildTraffic(scene, mobile = false) {
  const groundAt = typeof layout.groundAt === "function" ? layout.groundAt : () => 0;
  const BUILDERS = { taxi: sedanTaxi, patrol, cruiser, compact, van, coupe };
  const SPECS = {},
    LO_GEO = {};
  for (const [k, f] of Object.entries(BUILDERS)) {
    SPECS[k] = f();
    LO = true;
    const lo = f().geo,
      keep = lo.filter((g) => !g.userData.small);
    LO_GEO[k] = mergeGeometries(keep);
    for (const g of lo) g.dispose();
    LO = false;
  }
  const MOVING = mobile ? 26 : 46,
    RANK = mobile ? 5 : 8;

  // Deterministic random so every peer sees the same fleet layout.
  let seed = 4301;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  const cars = [];
  const pick = () => {
    let t = rnd();
    for (const [k, w] of MIX) if ((t -= w) <= 0) return k;
    return "compact";
  };
  // Moving fleet: spread round both directions and both running lanes.
  const perLane = Math.ceil(MOVING / 4);
  for (let d = 0; d < 2; d++)
    for (let l = 0; l < 2; l++)
      for (let i = 0; i < perLane && cars.length < MOVING; i++) {
        const type = pick(),
          sp = SPECS[type],
          dir = d ? -1 : 1;
        cars.push({
          type,
          dir,
          lane: l,
          oOut: outward(dir, LANE[l]),
          oTarget: outward(dir, LANE[l]),
          s: ((i + rnd() * 0.5) / perLane) * LOOP + d * 37 + l * 11,
          v: sp.cruise * 0.8,
          cruise: sp.cruise * (0.9 + rnd() * 0.15) + (l === 0 ? 1.2 : 0),
          mode: "drive",
          stopAt: 0,
          spin: rnd() * 6,
          color: sp.paint ? new T.Color(sp.palette[Math.floor(rnd() * sp.palette.length)]) : null,
        });
      }
  // The Mall rank: clockwise kerb lane, front slot at x 120.
  const rankS = (i) => sOfNorthX(RANK_FRONT_X) - i * RANK_GAP;
  const rank = [];
  for (let i = 0; i < RANK; i++) {
    const c = {
      type: "taxi",
      dir: 1,
      lane: 2,
      oOut: outward(1, LANE[2]),
      oTarget: outward(1, LANE[2]),
      s: rankS(i),
      v: 0,
      cruise: SPECS.taxi.cruise,
      mode: "rank",
      stopAt: rankS(i),
      spin: 0,
      color: null,
    };
    cars.push(c);
    rank.push(c);
  }

  for (const c of cars) civil.addRide(c);

  // Meshes.
  // Two levels of detail per type plus two wheel meshes. Only cars inside
  // the camera frustum are written to the instance buffers each frame, and
  // empty meshes are hidden so they cost no draw call.
  const material = vehicleMaterial();
  const meshes = {};
  let wheelMax = 0;
  const inst = (g, max, paint, name) => {
    const m = new T.InstancedMesh(g, material, Math.max(1, max));
    m.instanceMatrix.setUsage(T.DynamicDrawUsage);
    m.frustumCulled = false;
    m.count = 0;
    m.visible = false;
    if (paint) {
      for (let i = 0; i < max; i++) m.setColorAt(i, WHITE_COLOR);
      m.instanceColor?.setUsage(T.DynamicDrawUsage);
    }
    m.name = name;
    scene.add(m);
    return { mesh: m, n: 0 };
  };
  for (const [k, sp] of Object.entries(SPECS)) {
    const max = cars.filter((c) => c.type === k).length;
    const g = mergeGeometries(sp.geo);
    for (const p of sp.geo) p.dispose();
    // R26: roof height, for the dinosaur's feet clearing it.
    g.computeBoundingBox();
    sp.H = g.boundingBox.max.y;
    meshes[k] = inst(g, max, sp.paint, "dubai-traffic-" + k);
    wheelMax += max * 4;
  }
  const wheelSet = inst(wheelGeometry(), wheelMax, false, "dubai-traffic-wheels");
  const allSets = [...Object.values(meshes), wheelSet];
  // DC43 SPEED: every distant car (plain body of any type, plain wheels) is
  // one instance of a single BatchedMesh, so all distant traffic is one draw
  // call instead of one per type plus one for the wheels. Each car owns a
  // body instance and four wheel instances; hidden ones cost nothing.
  const loGeo = [...Object.values(LO_GEO), wheelGeometryLo()];
  const lo = new T.BatchedMesh(
    cars.length * 5,
    loGeo.reduce((n, g) => n + g.attributes.position.count, 0),
    loGeo.reduce((n, g) => n + (g.index?.count ?? 0), 0),
    material,
  );
  const loIds = {};
  Object.keys(LO_GEO).forEach((k, i) => (loIds[k] = lo.addGeometry(loGeo[i])));
  const loWheelId = lo.addGeometry(loGeo[loGeo.length - 1]);
  lo.name = "dubai-traffic-lo";
  lo.frustumCulled = false;
  lo.perObjectFrustumCulled = false;
  lo.sortObjects = false;
  for (const c of cars) {
    c.loBody = lo.addInstance(loIds[c.type]);
    lo.setColorAt(c.loBody, c.color ?? WHITE_COLOR);
    lo.setVisibleAt(c.loBody, false);
    c.loWheels = [];
    for (let i = 0; i < 4; i++) {
      const id = lo.addInstance(loWheelId);
      lo.setColorAt(id, WHITE_COLOR);
      lo.setVisibleAt(id, false);
      c.loWheels.push(id);
    }
    c.loOn = 0; // 0 hidden, 1 body, 2 body and wheels
  }
  lo.visible = false;
  scene.add(lo);
  const loSet = (c, on) => {
    if (c.loOn === on) return;
    lo.setVisibleAt(c.loBody, on > 0);
    for (const id of c.loWheels) lo.setVisibleAt(id, on > 1);
    c.loOn = on;
  };

  // LOD bands (metres from the camera), with hysteresis so cars on a band
  // edge do not flicker: 0 full body and wheels, 1 full body and plain
  // wheels, 2 plain body and wheels, 3 plain body (wheels hidden under it
  // from that far).
  const BAND = mobile ? [26, 44, 92] : [30, 62, 140];
  const HYST = 4;
  const frustum = new T.Frustum(),
    pv = new T.Matrix4(),
    sphere = new T.Sphere();

  const mat = new T.Matrix4(),
    q = new T.Quaternion(),
    qb = new T.Quaternion(),
    eu = new T.Euler(),
    qs = new T.Quaternion(),
    pos = new T.Vector3(),
    scl = new T.Vector3(),
    off = new T.Vector3(),
    UP = new T.Vector3(0, 1, 0),
    AX = new T.Vector3(1, 0, 0);

  const laneOf = (c) => {
    const o = Math.abs(c.oOut);
    return o < 3.65 ? 0 : o < 7.2 ? 1 : 2;
  };
  // Distance along travel from a to b (b ahead), centre-line metres.
  const ahead = (a, b) => ((((b.s - a.s) * a.dir) % LOOP) + LOOP) % LOOP;

  // No vehicle of c's direction in lane `lane` from 25 m behind to 15 m ahead.
  const laneClear = (c, lane) => {
    for (const o of cars)
      if (o !== c && o.dir === c.dir && (laneOf(o) === lane || o.lane === lane) && (ahead(o, c) < 25 || ahead(c, o) < 15))
        return false;
    return true;
  };
  const groups = new Map();
  let departIn = 6;

  // R26: the dinosaur against each car, from its footprint discs: held
  // under its feet, or the bumper gap to it ahead (c.room).
  const discs = [],
    rel = { gap: Infinity },
    stomps = civil.stompFeed();
  function meet(dino) {
    civil.dinoDiscs(dino, discs);
    const landed = stomps.take();
    for (const c of cars) {
      c.room = Infinity;
      const was = c.held;
      c.held = false;
      if (!discs.length && !landed.length) continue;
      const sp = SPECS[c.type],
        p = loopAt(c.s, c.oOut),
        x = p.x,
        z = p.z,
        fx = p.tx * c.dir,
        fz = p.tz * c.dir,
        side = c.lane % 2 ? 1 : -1;
      for (const st of landed) civil.stompHit(c, civil.stompStrength(Math.hypot(st.x - x, st.z - z), st), side);
      if (!discs.length || Math.abs(discs[0][0] - x) + Math.abs(discs[0][1] - z) > 80) continue;
      const ground = groundAt(x, z) ?? 0;
      for (const d of discs) {
        if (civil.clearAbove(d[3], ground, sp.H)) continue;
        const how = civil.relate(d[0] - x, d[1] - z, d[2], fx, fz, sp.L / 2, sp.W / 2, rel);
        if (how === civil.HELD) c.held = true;
        else if (how === civil.AHEAD && rel.gap < 60) c.room = Math.min(c.room, rel.gap - civil.STOP);
      }
      if (c.held && !was) civil.bump(c, c.type === "van" || c.type === "patrol" ? 0.7 : 1, side);
    }
  }

  function update(dt, time, camera, dino) {
    dt = Math.min(dt ?? 0, 0.1);
    if (!(dt > 0)) dt = 0;
    if (dt > 0) meet(dino);

    // Rank: release the front taxi into the clockwise outer running lane
    // when the gap is clear, then call the next passing taxi in.
    departIn -= dt;
    const front = rank[0];
    if (departIn <= 0 && front && Math.abs(front.s - rankS(0)) < 0.5 && rank.length >= RANK - 2) {
      let clear = true;
      for (const c of cars)
        if (c.dir === 1 && c !== front && laneOf(c) === 1) {
          const d = ahead(c, front);
          if (d < 40 || ahead(front, c) < 12) clear = false;
        }
      if (clear) {
        rank.shift();
        front.mode = "drive";
        front.lane = 1;
        front.oTarget = outward(1, LANE[1]);
        rank.forEach((c, i) => (c.stopAt = rankS(i)));
        departIn = 9 + rnd() * 7;
      } else departIn = 0.5;
    }
    if (rank.length < RANK && !cars.some((c) => c.mode === "pullin")) {
      const back = rankS(rank.length);
      for (const c of cars)
        if (c.type === "taxi" && c.mode === "drive" && c.dir === 1 && laneOf(c) === c.lane) {
          const d = (((back - c.s) % LOOP) + LOOP) % LOOP;
          if (d < 45 || d > 200) continue;
          if (c.lane === 0) {
            // Inner-lane taxi: move out first if the outer lane is clear.
            if (d < 90 || !laneClear(c, 1)) continue;
            c.lane = 1;
            c.oTarget = outward(1, LANE[1]);
          }
          c.mode = "pullin";
          c.stopAt = back;
          break;
        }
    }

    // Car following within each lane of each direction.
    // A car changing lane is followed in both its current and target lane
    // so nobody drives through it mid-change (rank departures, pull-ins).
    groups.clear();
    const join = (key, c) => {
      let g = groups.get(key);
      if (!g) groups.set(key, (g = []));
      g.push(c);
    };
    for (const c of cars) {
      c.allow = Infinity;
      c.hard = Infinity;
      const cur = laneOf(c);
      join(c.dir * 4 + cur, c);
      const tgt = Math.abs(c.oTarget) < 3.65 ? 0 : Math.abs(c.oTarget) < 7.2 ? 1 : 2;
      if (tgt !== cur) join(c.dir * 4 + tgt, c);
    }
    for (const g of groups.values()) {
      g.sort((a, b) => (a.s - b.s) * a.dir);
      for (let i = 0; i < g.length; i++) {
        const c = g[i],
          lead = g.length > 1 ? g[(i + 1) % g.length] : null;
        let allow = c.cruise;
        if (lead) {
          // Queued taxis close up to 1 m so each one can reach its rank slot
          // (slots are RANK_GAP apart, shorter than length + 2.2 m).
          const still = c.mode !== "drive" && lead.mode === "rank" ? 1.0 : 2.2;
          const bumper = ahead(c, lead) - (SPECS[c.type].L + SPECS[lead.type].L) / 2,
            gap = bumper - still;
          // R26: a hard floor of 1 m, bumper to bumper, should the car ahead
          // stop dead (stepped on).
          c.hard = Math.min(c.hard, bumper - 1.0);
          allow = Math.min(allow, Math.sqrt(Math.max(0, 2 * 4 * gap)) + Math.min(lead.v, gap));
          if (gap <= 0) allow = 0;
        }
        if (c.mode === "rank" || c.mode === "pullin") {
          const d = (((c.stopAt - c.s) % LOOP) + LOOP) % LOOP;
          const dd = d > LOOP / 2 ? 0 : d;
          allow = Math.min(allow, Math.sqrt(2 * 2.2 * dd), c.mode === "rank" ? 3 : c.cruise);
          if (dd < 0.25) {
            allow = 0;
            if (c.mode === "pullin") {
              c.mode = "rank";
              c.lane = 2;
              rank.push(c);
              c.stopAt = rankS(rank.length - 1);
            }
          }
          if (c.mode === "pullin" && d < 40) c.oTarget = outward(1, LANE[2]);
        }
        // R26: brake for the dinosaur as for a stopped car ahead.
        if (c.room < Infinity) allow = Math.min(allow, Math.sqrt(2 * 4 * Math.max(0, c.room)));
        if (c.held) allow = 0;
        c.allow = Math.min(c.allow, allow);
      }
    }

    for (const m of allSets) m.n = 0;
    let cx = 0,
      cz = 0,
      cy = 0,
      cull = false;
    if (camera) {
      camera.updateMatrixWorld();
      pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(pv);
      cx = camera.position.x;
      cy = camera.position.y;
      cz = camera.position.z;
      cull = true;
    }
    let loShown = 0;
    for (const c of cars) {
      const sp = SPECS[c.type];
      const a = c.allow ?? c.cruise,
        v0 = c.v;
      c.v = c.v < a ? Math.min(a, c.v + 2.6 * dt) : Math.max(a, c.v - 7 * dt);
      // R26: stepped on, it stops where it stands; it never drives into the
      // dinosaur ahead (forward only, STOP short).
      if (c.held) c.v = 0;
      else if (dt > 0 && c.v * dt > Math.min(c.room, c.hard)) c.v = Math.max(0, Math.min(c.room, c.hard)) / dt;
      // Ease across to the target lane over ~20 m of travel (not while held).
      const lat = c.oTarget - c.oOut;
      if (!c.held && Math.abs(lat) > 0.005) c.oOut += Math.sign(lat) * Math.min(Math.abs(lat), (0.5 + c.v * 0.18) * dt);
      civil.settle(c, dt, v0, c.held);
      let p = loopAt(c.s, c.oOut);
      const step = c.v * dt;
      c.s = (((c.s + (c.dir * step) / p.k) % LOOP) + LOOP) % LOOP;
      c.spin -= step / sp.r;
      p = loopAt(c.s, c.oOut);
      let tx = p.tx * c.dir,
        tz = p.tz * c.dir;
      // Steer slightly into the lane change.
      const yaw = Math.atan2(tx, tz) + c.dir * Math.sign(lat) * Math.min(0.12, Math.abs(lat) * 0.08) * (c.v > 0.5 ? 1 : 0);
      const y = groundAt(p.x, p.z) ?? 0;
      // Cull before writing any instance: padded bounding sphere so a car
      // is already drawn a few metres before it enters the view.
      if (cull) {
        sphere.center.set(p.x, y + 1, p.z);
        sphere.radius = sp.L * 0.5 + 2.5;
        if (!frustum.intersectsSphere(sphere)) {
          loSet(c, 0);
          continue;
        }
        const d = Math.hypot(p.x - cx, y - cy, p.z - cz);
        let lod = c.lod ?? 3;
        while (lod > 0 && d < BAND[lod - 1] - HYST) lod--;
        while (lod < 3 && d > BAND[lod] + HYST) lod++;
        c.lod = lod;
      } else c.lod = 2;
      const lod = c.lod;
      q.setFromAxisAngle(UP, yaw);
      // R26: the body on its springs (pitch, roll, dip, squash); the wheels
      // stay on the road.
      qb.setFromEuler(eu.set(c.pitch, yaw, c.tilt, "YXZ"));
      pos.set(p.x, y + c.dip, p.z);
      scl.set(1, 1 - c.squash, 1);
      mat.compose(pos, qb, scl);
      if (lod >= 2) {
        loSet(c, lod === 2 ? 2 : 1);
        lo.setMatrixAt(c.loBody, mat);
        loShown++;
      } else {
        loSet(c, 0);
        const m = meshes[c.type];
        m.mesh.setMatrixAt(m.n, mat);
        if (c.color) m.mesh.setColorAt(m.n, c.color);
        m.n++;
      }
      if (lod > 2) continue;
      // Wheels.
      qs.setFromAxisAngle(AX, c.spin);
      qs.premultiply(q);
      let w = 0;
      for (const fz of [1, -1])
        for (const sx of [1, -1]) {
          off.set(sx * sp.track, sp.r, fz * sp.axle).applyQuaternion(q);
          pos.set(p.x + off.x, y + off.y, p.z + off.z);
          scl.set(0.24, sp.r, sp.r);
          mat.compose(pos, qs, scl);
          if (lod === 2) lo.setMatrixAt(c.loWheels[w++], mat);
          else wheelSet.mesh.setMatrixAt(wheelSet.n++, mat);
        }
    }
    lo.visible = loShown > 0;
    for (const m of allSets) {
      const was = m.mesh.count;
      m.mesh.count = m.n;
      m.mesh.visible = m.n > 0;
      if (m.n === 0 && was === 0) continue;
      // Upload only the used part of the buffers.
      const im = m.mesh.instanceMatrix;
      im.clearUpdateRanges();
      im.addUpdateRange(0, m.n * 16);
      im.needsUpdate = true;
      const ic = m.mesh.instanceColor;
      if (ic) {
        ic.clearUpdateRanges();
        ic.addUpdateRange(0, m.n * 3);
        ic.needsUpdate = true;
      }
    }
  }

  update(0, 0, null);
  // DEV: live tests read the cars (s, v, held, dip, ...) here.
  if (import.meta.env?.DEV && typeof window !== "undefined") window.__dubaiTraffic = { cars, update };
  // QA: a car's position on the loop.
  const at = (c) => {
    const p = loopAt(c.s, c.oOut);
    return { x: p.x, z: p.z };
  };
  return { update, cars, specs: SPECS, at, loop: LOOP, dispose: stomps.close };
}
const WHITE_COLOR = new T.Color(1, 1, 1);
