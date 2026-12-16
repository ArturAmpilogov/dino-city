// DC43 WORLD: Downtown Dubai (?map=dubai), the shared layout every Dubai
// lane reads. Game metres, x east, z south, street level y 0.
//
// - lake: Burj Lake outline, flat [x, z, ...] clockwise.
// - BRIDGE, LANDMARKS, TERRACE: fixed rectangles [xmin, xmax, zmin, zmax].
// - roads: [{ p: flat [x, z, ...], w: full width }] (the boulevard loop is
//   closed: its last point repeats the first).
// - groundAt(x, z): y 0 everywhere but the Mall and Souk terrace (y 3, with
//   a 15 m linear apron down to 0) and the bridge (y 3).
// - dubaiMap: the city pipeline's map data (same schema as map-data.json).
//   Buildings with x: 1 are hidden fixed colliders (landmarks drawn by
//   HEROES and LAKE, the lake itself): city.js keeps them solid for the
//   dinosaur, AI and camera but draws nothing for them.

export const SPAWN = { x: -137, z: 62, a: 2.25 };

export const lake = [-72, -42, 60, -58, 103, -41, 148, -45, 149, 10, 105, 13, 78, 53, 27, 73, -14, 59, -69, 29];

export const BRIDGE = [110, 128, -48, 16];
export const BRIDGE_Y = 3;
export const TERRACE = [95, 145, -85, 38];
export const TERRACE_Y = 3;
export const APRON = 15;

export const LANDMARKS = {
  tower: [-116, -50, -131, -69],
  opera: [-121, -74, 48, 108],
  mall: [34, 144, -140, -83],
  souk: [100, 146, 29, 84],
};

// The boulevard: a rounded rectangle round 0,0.
export const BOULEVARD = { hx: 172, hz: 164, r: 58, half: 11 };
// The free middle: only the landmarks and the inset infill stand in it.
export const CENTRE = [-147, 147, -142, 142];
// How far the map is laid out (the round is 300 m; blocks past it are the
// fixed skyline at the edge).
const REACH = 380;

/** Signed distance to the boulevard's centre line (negative inside). */
export function boulevardDistance(x, z) {
  const { hx, hz, r } = BOULEVARD,
    qx = Math.abs(x) - (hx - r),
    qz = Math.abs(z) - (hz - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}

const inBox = (b, x, z, pad = 0) => x >= b[0] - pad && x <= b[1] + pad && z >= b[2] - pad && z <= b[3] + pad;

/** Street level: 0, the terrace and its apron, the bridge deck. */
export function groundAt(x, z) {
  if (inBox(BRIDGE, x, z)) return BRIDGE_Y;
  const dx = Math.max(TERRACE[0] - x, x - TERRACE[1], 0),
    dz = Math.max(TERRACE[2] - z, z - TERRACE[3], 0),
    d = Math.hypot(dx, dz);
  return d >= APRON ? 0 : TERRACE_Y * (1 - d / APRON);
}

/** True inside Burj Lake (the bridge deck is not lake). */
export function inLake(x, z) {
  if (inBox(BRIDGE, x, z)) return false;
  let inside = false;
  for (let i = 0, j = lake.length - 2; i < lake.length; j = i, i += 2) {
    const xi = lake[i],
      zi = lake[i + 1],
      xj = lake[j],
      zj = lake[j + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// ---- Roads ---------------------------------------------------------------

function boulevardLoop() {
  const { hx, hz, r } = BOULEVARD,
    p = [],
    corners = [
      [hx - r, -(hz - r), -Math.PI / 2], // NE corner, starting from north
      [hx - r, hz - r, 0], // SE
      [-(hx - r), hz - r, Math.PI / 2], // SW
      [-(hx - r), -(hz - r), Math.PI], // NW
    ];
  // Clockwise as seen from above (x east, z south): north side heading east.
  for (const [cx, cz, a0] of corners)
    for (let k = 0; k <= 8; k++) {
      const a = a0 + (k / 8) * (Math.PI / 2);
      p.push(Math.round((cx + r * Math.cos(a)) * 10) / 10, Math.round((cz + r * Math.sin(a)) * 10) / 10);
    }
  p.push(p[0], p[1]);
  return p;
}

const BW = BOULEVARD.half * 2;
// Secondary streets out in the district (outside the boulevard only).
const STREET_W = 14;
const X_LINES = [-255, -110, 110, 255],
  Z_LINES = [-245, -100, 100, 245];

export const roads = [
  { p: boulevardLoop(), w: BW, name: "Mohammed Bin Rashid Boulevard" },
  // Spokes: x = 0 beyond z ±164, z = 0 beyond x ±172.
  { p: [0, -BOULEVARD.hz, 0, -REACH], w: BW, name: "spoke north" },
  { p: [0, BOULEVARD.hz, 0, REACH], w: BW, name: "spoke south" },
  { p: [BOULEVARD.hx, 0, REACH, 0], w: BW, name: "spoke east" },
  { p: [-BOULEVARD.hx, 0, -REACH, 0], w: BW, name: "spoke west" },
  // x = ±110 north and south of the boulevard, x = ±255 full height.
  ...[-110, 110].flatMap((x) => [
    { p: [x, -BOULEVARD.hz, x, -REACH], w: STREET_W },
    { p: [x, BOULEVARD.hz, x, REACH], w: STREET_W },
  ]),
  ...[-255, 255].map((x) => ({ p: [x, -REACH, x, REACH], w: STREET_W })),
  // z = ±100 east and west of the boulevard, z = ±245 full width.
  ...[-100, 100].flatMap((z) => [
    { p: [BOULEVARD.hx, z, REACH, z], w: STREET_W },
    { p: [-BOULEVARD.hx, z, -REACH, z], w: STREET_W },
  ]),
  ...[-245, 245].map((z) => ({ p: [-REACH, z, REACH, z], w: STREET_W })),
];

// ---- Buildings -----------------------------------------------------------

const rect = (x0, x1, z0, z1) => [x0, z0, x1, z0, x1, z1, x0, z1];
// A rectangle with its corners cut (towers read less boxy).
const chamfered = (x0, x1, z0, z1, c) => [
  x0 + c, z0, x1 - c, z0, x1, z0 + c, x1, z1 - c, x1 - c, z1, x0 + c, z1, x0, z1 - c, x0, z0 + c,
];
// An L: the rectangle less one quadrant corner (q 0..3).
function ell(x0, x1, z0, z1, q, fx, fz) {
  const mx = x0 + (x1 - x0) * fx,
    mz = z0 + (z1 - z0) * fz;
  const ring = [
    [x0, z0], [x1, z0], [x1, z1], [x0, z1],
  ];
  const cut = {
    0: [[x0, mz], [mx, mz], [mx, z0]],
    1: [[mx, z0], [mx, mz], [x1, mz]],
    2: [[x1, mz], [mx, mz], [mx, z1]],
    3: [[mx, z1], [mx, mz], [x0, mz]],
  }[q];
  const out = [];
  ring.forEach((c, i) => {
    if (i === q) out.push(...cut);
    else out.push(c);
  });
  return out.flat();
}

let seed = 43;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const round = (ring) => ring.map((v) => Math.round(v * 10) / 10);

function points(ring) {
  const out = [];
  for (let i = 0; i < ring.length; i += 2) {
    out.push([ring[i], ring[i + 1]]);
    const k = (i + 2) % ring.length;
    out.push([(ring[i] + ring[k]) / 2, (ring[i + 1] + ring[k + 1]) / 2]);
  }
  return out;
}

function nearStreet(x, z, pad) {
  if (Math.abs(boulevardDistance(x, z)) < BOULEVARD.half + pad) return true;
  const outside = boulevardDistance(x, z) > 0;
  // Spokes past the boulevard.
  if (Math.abs(x) < BOULEVARD.half + pad && Math.abs(z) > BOULEVARD.hz - 20) return true;
  if (Math.abs(z) < BOULEVARD.half + pad && Math.abs(x) > BOULEVARD.hx - 20) return true;
  if (!outside) return false;
  for (const lx of X_LINES)
    if (Math.abs(x - lx) < STREET_W / 2 + pad && (Math.abs(lx) > 200 || Math.abs(z) > BOULEVARD.hz - 20)) return true;
  for (const lz of Z_LINES)
    if (Math.abs(z - lz) < STREET_W / 2 + pad && (Math.abs(lz) > 200 || Math.abs(x) > BOULEVARD.hx - 20)) return true;
  return false;
}

// Ground the city must leave open inside the boulevard.
const KEEP_OPEN = [
  ...Object.values(LANDMARKS),
  [TERRACE[0] - APRON, TERRACE[1] + APRON, TERRACE[2] - APRON, TERRACE[3] + APRON],
  [-10, 10, -200, 200], // the central spine along x = 0
  [-160, -112, 36, 92], // the spawn and its view north-east
];

function fits(ring, inside) {
  for (const [x, z] of points(ring)) {
    if (Math.hypot(x, z) > REACH) return false;
    const d = boulevardDistance(x, z);
    if (inside ? d > -(BOULEVARD.half + 7) : d < BOULEVARD.half + 9) return false;
    if (nearStreet(x, z, 6)) return false;
    if (inLake(x, z) || lakeGap(x, z) < 12) return false;
    if (KEEP_OPEN.some((b) => inBox(b, x, z, 6))) return false;
  }
  return true;
}

// Distance from a point to the lake shore (0 inside).
function lakeGap(x, z) {
  if (inLake(x, z)) return 0;
  let best = Infinity;
  for (let i = 0; i < lake.length; i += 2) {
    const k = (i + 2) % lake.length,
      ax = lake[i],
      az = lake[i + 1],
      ex = lake[k] - ax,
      ez = lake[k + 1] - az,
      t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
    best = Math.min(best, Math.hypot(x - ax - ex * t, z - az - ez * t));
  }
  return best;
}

const NAMES = [
  "Boulevard Plaza", "The Address Residence", "Vida Residence", "Burj Views", "South Ridge",
  "Standpoint Tower", "Claren Tower", "Boulevard Central", "29 Boulevard", "The Lofts",
  "Act One Act Two", "Burj Royale", "Grande Signature", "Forte", "Opera Grand", "Il Primo",
];
let named = 0;

/** A district block: glass tower, sand mid-rise with balconies, or podium. */
function block(ring, distance, inside) {
  const r = rnd();
  const tall = !inside && distance > 205 && r < 0.38;
  if (tall) {
    // Glass towers: 12 to 30 storeys (compressed like the Burj).
    const l = 12 + Math.floor(rnd() * 19);
    return { p: round(ring), l, s: "modern", h: Math.round((4 + (l - 1) * 3.5 + 0.8) * 10) / 10 };
  }
  // Sand-stone residential with shopfronts: 4 to 11 storeys.
  const l = inside ? 3 + Math.floor(rnd() * 4) : 4 + Math.floor(rnd() * 8);
  const out = { p: round(ring), l, s: r < 0.62 ? "dubai" : "modern" };
  if (rnd() < 0.18 && named < NAMES.length) out.n = NAMES[named++];
  return out;
}

function district() {
  const out = [];
  const STEP = 29;
  for (let gx = -REACH; gx <= REACH; gx += STEP)
    for (let gz = -REACH; gz <= REACH; gz += STEP) {
      const cx = gx + (rnd() - 0.5) * 6,
        cz = gz + (rnd() - 0.5) * 6;
      const distance = Math.hypot(cx, cz);
      if (distance > REACH - 8) continue;
      if (boulevardDistance(cx, cz) < BOULEVARD.half + 14) continue;
      const w = 12 + rnd() * 11,
        d = 12 + rnd() * 11,
        x0 = cx - w / 2,
        x1 = cx + w / 2,
        z0 = cz - d / 2,
        z1 = cz + d / 2,
        kind = rnd();
      const ring =
        kind < 0.3
          ? chamfered(x0, x1, z0, z1, Math.min(w, d) * 0.18)
          : kind < 0.55
            ? ell(x0, x1, z0, z1, Math.floor(rnd() * 4), 0.45 + rnd() * 0.15, 0.45 + rnd() * 0.15)
            : rect(x0, x1, z0, z1);
      if (fits(ring, false)) out.push(block(ring, distance, false));
      else {
        // A smaller block still fits many cells beside a street.
        const s = 0.6,
          small = rect(cx - (w * s) / 2, cx + (w * s) / 2, cz - (d * s) / 2, cz + (d * s) / 2);
        if (fits(small, false)) out.push(block(small, distance, false));
      }
    }
  return out;
}

// Inset infill inside the boulevard: low sand pavilions and mid-rises at the
// corners of the middle, clear of the landmarks, the lake promenade, the
// terrace, the spine and the spawn.
const INFILL = [
  // North, between the Burj and the Mall.
  rect(-38, -16, -138, -118),
  rect(-36, -18, -108, -92),
  chamfered(14, 30, -138, -120, 3),
  rect(14, 28, -110, -94),
  // North-west corner, west of the Burj.
  rect(-146, -128, -136, -118),
  rect(-146, -130, -108, -88),
  // West, between the Burj and the opera, back from the promenade.
  ell(-146, -124, -62, -40, 1, 0.5, 0.5),
  rect(-146, -128, -28, -10),
  rect(-112, -96, -58, -44),
  // South, behind the lake promenade.
  rect(-62, -40, 100, 118),
  chamfered(-58, -38, 124, 140, 3),
  rect(-32, -16, 104, 122),
  rect(16, 34, 100, 118),
  ell(40, 64, 98, 122, 0, 0.5, 0.5),
  rect(70, 88, 102, 120),
  rect(18, 36, 126, 140),
  rect(46, 66, 128, 140),
  // South-east corner, south of the Souk.
  rect(104, 122, 112, 128),
  rect(128, 144, 108, 122),
];

function infill() {
  const out = [];
  for (const ring of INFILL)
    if (fits(ring, true)) out.push({ p: round(ring), l: 3 + Math.floor(rnd() * 4), s: rnd() < 0.7 ? "dubai" : "modern" });
  return out;
}

// Burj Lake as fixed low colliders: x-monotone slabs between the outline's
// vertex x values, each a convex trapezoid, with the bridge left out.
function lakeColliders() {
  const n = lake.length / 2,
    P = Array.from({ length: n }, (_, i) => [lake[i * 2], lake[i * 2 + 1]]);
  // Upper (north, smaller z) chain A..E and lower chain A, J..E.
  const west = P.reduce((m, p, i) => (p[0] < P[m][0] ? i : m), 0),
    east = P.reduce((m, p, i) => (p[0] > P[m][0] ? i : m), 0);
  const upper = [],
    lower = [];
  for (let i = west; ; i = (i + 1) % n) {
    upper.push(P[i]);
    if (i === east) break;
  }
  for (let i = west; ; i = (i + n - 1) % n) {
    lower.push(P[i]);
    if (i === east) break;
  }
  const at = (chain, x) => {
    for (let i = 0; i < chain.length - 1; i++) {
      const [ax, az] = chain[i],
        [bx, bz] = chain[i + 1];
      if (x >= Math.min(ax, bx) && x <= Math.max(ax, bx))
        return bx === ax ? Math.min(az, bz) : az + ((bz - az) * (x - ax)) / (bx - ax);
    }
    return chain[chain.length - 1][1];
  };
  const xs = [...new Set([...P.map((p) => p[0]), BRIDGE[0], BRIDGE[1]])].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const x0 = xs[i],
      x1 = xs[i + 1];
    if (x1 - x0 < 0.5) continue;
    if (x0 >= BRIDGE[0] && x1 <= BRIDGE[1]) continue;
    const corners = [[x0, at(upper, x0)], [x1, at(upper, x1)], [x1, at(lower, x1)], [x0, at(lower, x0)]];
    const ring = corners
      .filter((c, k) => Math.hypot(c[0] - corners[(k + 3) % 4][0], c[1] - corners[(k + 3) % 4][1]) > 0.3)
      .flat();
    out.push({ p: round(ring), l: 1, s: "modern", h: 1.2, x: 1, n: "Burj Lake" });
  }
  return out;
}

function landmarkColliders() {
  const L = LANDMARKS;
  return [
    { p: rect(...L.tower), l: 60, s: "modern", h: 218, x: 1, k: "landmark", n: "Burj Khalifa" },
    { p: rect(...L.opera), l: 8, s: "modern", h: 30, x: 1, k: "landmark", n: "Dubai Opera" },
    { p: rect(...L.mall), l: 5, s: "modern", h: 24, x: 1, k: "landmark", n: "The Dubai Mall" },
    { p: rect(...L.souk), l: 4, s: "modern", h: 20, x: 1, k: "landmark", n: "Souk Al Bahar" },
  ];
}

const DISTRICT = district(),
  INSET = infill();

export const dubaiMap = {
  buildings: [...landmarkColliders(), ...lakeColliders(), ...INSET, ...DISTRICT],
  roads: roads.map(({ p, w }) => ({ p, w })),
  water: [],
  green: [],
  trees: [],
};

// Footprints other lanes keep clear of (infill inside, district outside).
export const infillRings = INSET.map((b) => b.p);
export const districtRings = DISTRICT.map((b) => b.p);
