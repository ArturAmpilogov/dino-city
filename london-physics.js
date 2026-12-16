// LONDON29 SIM: the London map's water, bridge, swimming and London Eye
// physics. Pure functions over the shared contract (review/CODEX.md
// Request 23); game.js runs them on the host and sends the results in the
// snapshot (state.d.swimDepth, state.eyeAngle).
import { inLake, lake as dubaiLake, BRIDGE as DUBAI_BRIDGE } from "./dubai-layout.js";
//
// Contract coordinates: x east, z south, metres (compressed), land y = 0.
// The Thames runs straight north-south between x = 60 and x = 150 for every
// z inside the circle, water surface y = -1.6. Westminster Bridge crosses it
// along x with its deck (y = 0) between z = 36 and z = 60. The first 6 m of
// water off each bank is a slope the dinosaur can walk down (either side of
// the bridge); past it, it swims. Vehicles never enter the water: they
// cross on the bridge deck only. The London Eye's hub is (153, 41, -45), its
// axis along X, radius 39, so the lowest rim point is at y = 2.

export const LONDON =
  typeof location !== "undefined" &&
  new URLSearchParams(location.search).get("map") === "london";
// Paris DC35 CORE: ?map=paris shares the river, bridge and swimming rules
// (the Seine at the same place as the Thames, Pont d'Iéna on the deck band);
// the London Eye stays London only.
export const PARIS =
  typeof location !== "undefined" &&
  new URLSearchParams(location.search).get("map") === "paris";
export const RIVER_MAP = LONDON || PARIS;
// DC43 GAME: ?map=dubai has no river. Burj Lake is a fixed low blocker
// every land body keeps out of; the bridge band x 110..128 between the Mall
// and the Souk is open deck. DC51 WATER: the dinosaur on foot jumps in, swims
// and jumps out (jumpIn, jumpOut, lakeSwimOk below).
export const DUBAI =
  typeof location !== "undefined" &&
  new URLSearchParams(location.search).get("map") === "dubai";
export const MAP = LONDON ? "london" : PARIS ? "paris" : DUBAI ? "dubai" : "yerevan";
export const MAPS = ["yerevan", "london", "paris", "dubai"];
// The Dubai spawn: west of the lake by the Opera, facing north-east.
export const DUBAI_SPAWN = { x: -137, z: 62, a: 2.25 };
// DC43 BANKFIX: city.js registers the lake's low slabs (name "Burj Lake") in
// fixed, so circles (the dinosaur on foot, crews) keep out through the usual
// collision. The boxes below add the drawn bodies (vans, the sleigh, roller
// pairs): every point of the box stays off the water (the bridge deck x
// 110..128 is dry), so a nose never pokes over the bank.
const LAKE_RING = dubaiLake,
  LAKE_BRIDGE = DUBAI_BRIDGE;
// Metres a point lies inside the lake (0 on land and on the deck).
export function lakeDepth(x, z) {
  if (!inLake(x, z)) return 0;
  let d = Infinity;
  for (let i = 0, j = LAKE_RING.length - 2; i < LAKE_RING.length; j = i, i += 2) {
    const ax = LAKE_RING[j],
      az = LAKE_RING[j + 1],
      ex = LAKE_RING[i] - ax,
      ez = LAKE_RING[i + 1] - az,
      t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
    d = Math.min(d, Math.hypot(x - ax - ex * t, z - az - ez * t));
  }
  const [bx0, bx1, bz0, bz1] = LAKE_BRIDGE;
  return Math.min(
    d,
    Math.hypot(Math.max(bx0 - x, x - bx1, 0), Math.max(bz0 - z, z - bz1, 0)),
  );
}
// Box sample points: corners, edge midpoints and the centre (the box is at
// most ~9 m across, and the bank's corners are much wider than that).
function boxPoints(x, z, a, e) {
  const fx = Math.sin(a),
    fz = Math.cos(a),
    sx = Math.cos(a),
    sz = -Math.sin(a),
    out = [];
  for (const f of [e.front, (e.front - e.back) / 2, -e.back])
    for (const s of [e.side, 0, -e.side])
      out.push(x + fx * f + sx * s, z + fz * f + sz * s);
  return out;
}
function lakeSinkBox(x, z, a, e) {
  const pts = boxPoints(x, z, a, e);
  let worst = 0;
  for (let i = 0; i < pts.length; i += 2)
    worst = Math.max(worst, lakeDepth(pts[i], pts[i + 1]));
  return worst;
}
// Directions and radii tried by clampBox on Dubai (nearest dry spot first).
const CLAMP_DIRS = Array.from({ length: 16 }, (_, i) => [
  Math.cos((i / 16) * Math.PI * 2),
  Math.sin((i / 16) * Math.PI * 2),
]);

export const RIVER = { west: 60, east: 150, surface: -1.6, slope: 6 };
export const BRIDGE = { z0: 36, z1: 60, z: 48, deck: 0 };
// How far below ground the dinosaur's root sits when swimming in open
// water (the hips and belly under the surface, the back and head above).
export const SWIM_DEPTH = 4;
// Share of the walking speed kept in open water (it eases in on a slope).
export const SWIM_SPEED = 0.55;
export const EYE = {
  x: 153,
  y: 41,
  z: -45,
  r: 39,
  // Rim and capsules: half their reach across the wheel's plane (x).
  half: 4,
  // The real wheel's rim moves at about 0.26 m/s on a 60 m radius
  // (londoneye.com: 120 m diameter, ~30 min a turn): the same turn rate here.
  base: 0.26 / 60,
  // Seconds for a push to die back to the base turn.
  settle: 9,
  // How quickly a body pressing on the rim drags it along (1/s).
  grip: 2.5,
};

// DC51 WATER: Burj Lake is swimmable for the dinosaur on foot. Its rim is a
// granite coping (no slope), so the dinosaur jumps in from the promenade and
// jumps out again; in the water its whole 2 m body keeps off the rim and the
// bridge deck. The lake's surface is y -0.7 (dubai-lake.js WATER_Y), so the
// root sits 3.2 m down for the same 2.5 m under the surface as the Thames.
// Vehicles, riders and crews never enter: the lake's fixed slabs and the
// drawn boxes above still keep them dry.
export const LAKE_SWIM = 3.2;
// The fountain's heart (dubai-lake.js: the grouped jets along the main curve
// and the plume ring at 18, 16): a jump in leans towards it.
export const LAKE_FOUNTAIN = { x: 18, z: 16 };
// Whole metres from the rim a swimmer's root keeps (its body radius 2 plus
// a little), and where a jump in lands at the least.
const LAKE_LAND = 3,
  LAKE_LEAP = 7;
// Whether a body of radius r may swim at x, z: wholly in the lake.
export const lakeSwimOk = (x, z, r = 2) => DUBAI && lakeDepth(x, z) >= r;
// The distance from a point outside the lake to its rim (0 inside).
function lakeGap(x, z) {
  if (inLake(x, z)) return 0;
  let d = Infinity;
  for (let i = 0, j = LAKE_RING.length - 2; i < LAKE_RING.length; j = i, i += 2) {
    const ax = LAKE_RING[j],
      az = LAKE_RING[j + 1],
      ex = LAKE_RING[i] - ax,
      ez = LAKE_RING[i + 1] - az,
      t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
    d = Math.min(d, Math.hypot(x - ax - ex * t, z - az - ez * t));
  }
  return d;
}
// Where the dinosaur on the promenade lands when it jumps into the lake: a
// spot ahead (within 40 degrees of its heading) whose body is wholly in the
// water, the leap leaning towards the fountain. Only when the rim is close
// ahead (the first water within `near` metres); null otherwise, so a stomp
// by the lake that faces away from it stays a stomp. ok(x, z) is the game's
// own test (the circle).
export function jumpIn(d, ok = () => true, near = 9, reach = 18) {
  if (!DUBAI || inLake(d.x, d.z)) return null;
  let best = null;
  for (let k = 0; k < 9; k++) {
    const turn = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 18),
      a = d.a + turn,
      fx = Math.sin(a),
      fz = Math.cos(a);
    let wet = -1;
    for (let s = 2; s <= reach; s += 0.5) {
      const x = d.x + fx * s,
        z = d.z + fz * s;
      if (wet < 0) {
        if (inLake(x, z)) wet = s;
        else continue;
        if (wet > near) break;
      }
      // A real leap: about LAKE_LEAP m past the rim where the water allows.
      if (s - wet >= LAKE_LAND && lakeDepth(x, z) >= LAKE_LAND && ok(x, z)) {
        const cost =
          Math.abs(s - wet - LAKE_LEAP) +
          Math.abs(turn) * 8 +
          0.15 * Math.hypot(x - LAKE_FOUNTAIN.x, z - LAKE_FOUNTAIN.z);
        if (!best || cost < best.cost) best = { x, z, cost };
      }
    }
  }
  return best && { x: +best.x.toFixed(2), z: +best.z.toFixed(2) };
}
// The nearest dry spot at least `pad` m from the rim (or on the bridge
// deck), searched in rings out from x, z: where crews wait for a swimmer and
// where a stranded computer swimmer heads. Null when none within 90 m.
export function lakeShore(x, z, pad = 5) {
  if (!DUBAI) return null;
  for (let d = 0; d <= 90; d += 3)
    for (const [cx, cz] of d ? CLAMP_DIRS : [[0, 0]]) {
      const px = x + cx * d,
        pz = z + cz * d;
      if (!inLake(px, pz) && lakeGap(px, pz) >= pad) return { x: px, z: pz };
    }
  return null;
}

const inRiverX = (x, r = 0) => x + r > RIVER.west && x - r < RIVER.east;
// The bridge band across the river, as an interval in z.
const onDeck = (z, r) => z - r >= BRIDGE.z0 && z + r <= BRIDGE.z1;
const offDeck = (z, r) => z + r <= BRIDGE.z0 || z - r >= BRIDGE.z1;

// Metres of water the ground point x, z lies under (0 on land and on the
// bridge deck): a 6 m ramp off each bank, then the full swimming depth.
// DC51 WATER: on Dubai, LAKE_SWIM anywhere inside Burj Lake (no ramp: the
// dinosaur only gets in and out by jumping).
export function swimDepth(x, z) {
  if (DUBAI) return inLake(x, z) ? LAKE_SWIM : 0;
  if (!RIVER_MAP || !inRiverX(x) || onDeck(z, 0)) return 0;
  const fromBank = Math.min(x - RIVER.west, RIVER.east - x);
  return +(
    SWIM_DEPTH * Math.min(1, Math.max(0, fromBank / RIVER.slope))
  ).toFixed(3);
}
// Whether a body of radius r may stand at x, z. Vehicles (and the dinosaur
// riding one) keep to land and the bridge deck. The dinosaur on foot may
// also be in the water, but its body is either wholly on the deck or wholly
// clear of the bridge: the parapets keep it from stepping off the deck, and
// the arches keep a swimmer from climbing onto it (it jumps out instead).
// DC51 WATER: on Dubai the lake's fixed slabs keep land bodies out; a giant
// whose root is in the lake must be wholly in it (it swims, never wades).
export function allowed(x, z, r, giant = false) {
  if (DUBAI) return !giant || !inLake(x, z) || lakeDepth(x, z) >= r - 0.05;
  if (!RIVER_MAP || !inRiverX(x, r)) return true;
  if (onDeck(z, r)) return true;
  if (!giant) return false;
  return offDeck(z, r);
}
// How far a body breaks the rule above (0 where allowed()): a caught body
// may take any step that lessens it, so it is never locked in place.
export function sink(x, z, r, giant = false) {
  if (allowed(x, z, r, giant)) return 0;
  if (DUBAI) return Math.max(0, r - lakeDepth(x, z));
  const toLand = Math.min(x + r - RIVER.west, RIVER.east - (x - r));
  const toDeck = Math.max(BRIDGE.z0 - (z - r), z + r - BRIDGE.z1, 0);
  if (!giant) return Math.max(0, Math.min(toLand, toDeck));
  const clear = Math.min(z + r - BRIDGE.z0, BRIDGE.z1 - (z - r));
  return Math.max(0, Math.min(toLand, toDeck, clear));
}
// Which way a body is from the river: -1 west bank, 1 east bank, 0 on the
// bridge or in the water.
export function side(x, z) {
  if (x <= RIVER.west) return -1;
  if (x >= RIVER.east) return 1;
  return 0;
}
// A computer driver's goal, bent to reach it by road: a goal across the
// river is reached over the bridge, and a swimmer is chased along the near
// bank (its point level with the swimmer).
// DC51 WATER: on Dubai a swimmer is chased from the nearest dry promenade
// spot (or the deck); nothing else is bent (no river to cross).
export function route(p, goal) {
  if (DUBAI) return (inLake(goal.x, goal.z) && lakeShore(goal.x, goal.z)) || goal;
  if (!RIVER_MAP) return goal;
  let gx = goal.x,
    gz = goal.z;
  const mine = side(p.x, p.z),
    onBridge = inRiverX(p.x, 1.3) && onDeck(p.z, 0);
  if (swimDepth(gx, gz) > 0) {
    // The bank nearest the van (or the dinosaur, from the bridge).
    const west = mine ? mine < 0 : gx < (RIVER.west + RIVER.east) / 2;
    gx = west ? RIVER.west - 4 : RIVER.east + 4;
    if (offDeck(gz, 3) === false)
      gz = gz < BRIDGE.z ? BRIDGE.z0 - 4 : BRIDGE.z1 + 4;
  }
  const want = side(gx, gz);
  if (onBridge) {
    // On the deck: drive along it to the goal's bank, keeping to the deck.
    if (!want)
      return { x: gx, z: Math.min(BRIDGE.z1 - 3, Math.max(BRIDGE.z0 + 3, gz)) };
    if (want < 0 ? p.x > RIVER.west - 2 : p.x < RIVER.east + 2)
      return { x: want < 0 ? RIVER.west - 8 : RIVER.east + 8, z: BRIDGE.z };
    return { x: gx, z: gz };
  }
  if (mine && want && want !== mine) {
    // Across: first the bridge's end on this bank, lined up with the deck.
    const endX = mine < 0 ? RIVER.west - 8 : RIVER.east + 8;
    if (
      Math.hypot(p.x - endX, p.z - BRIDGE.z) > 5 &&
      Math.abs(p.z - BRIDGE.z) > 4
    )
      return { x: endX, z: BRIDGE.z };
    return { x: mine < 0 ? RIVER.east + 8 : RIVER.west - 8, z: BRIDGE.z };
  }
  if (mine && !want) {
    // The goal is on the deck: go by the bridge end.
    const endX = mine < 0 ? RIVER.west - 8 : RIVER.east + 8;
    if (Math.abs(p.z - BRIDGE.z) > 4) return { x: endX, z: BRIDGE.z };
  }
  return { x: gx, z: gz };
}
// Where a swimming dinosaur's jump out lands: the nearest spot on a bank or
// the bridge deck within reach, nearest the way it faces first. ok(x, z)
// is the game's own test (buildings, the circle). Null when none is close.
// DC51 WATER: the same out of Burj Lake, onto the promenade or the deck.
export function jumpOut(d, ok, reach = 16) {
  if ((!RIVER_MAP && !DUBAI) || swimDepth(d.x, d.z) <= 0) return null;
  let best = null;
  for (let k = 0; k < 24; k++) {
    const turn = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 12),
      a = d.a + turn;
    for (let s = 4; s <= reach; s += 1) {
      const x = d.x + Math.sin(a) * s,
        z = d.z + Math.cos(a) * s;
      if (swimDepth(x, z) === 0 && allowed(x, z, 2.4, true) && ok(x, z)) {
        // Two metres further onto dry ground where there is room.
        const fx = x + Math.sin(a) * 2,
          fz = z + Math.cos(a) * 2;
        const far =
          swimDepth(fx, fz) === 0 && allowed(fx, fz, 2.4, true) && ok(fx, fz);
        // Prefer the facing direction; then the shorter leap.
        const cost = s + Math.abs(turn) * 6;
        if (!best || cost < best.cost)
          best = far ? { x: fx, z: fz, cost } : { x, z, cost };
        break;
      }
    }
  }
  return best && { x: +best.x.toFixed(2), z: +best.z.toFixed(2) };
}

// ---- London Eye: the wheel turns at the real rate until a body pressing
// on its lower rim drags it round; the push dies away over a few seconds.
let omega = EYE.base,
  // The angle at full precision (the snapshot carries it rounded).
  angle = 0;
export function resetEye(s) {
  omega = EYE.base;
  angle = 0;
  if (s) s.eyeAngle = 0;
}
// bodies: [{ x, z, vx, vz, top }] where top is the body's highest point
// above ground (y). Returns the new angle (radians, 0..2pi) on s.eyeAngle.
export function stepEye(s, dt, bodies) {
  if (!LONDON || !(dt > 0)) return;
  let push = 0,
    grip = 0;
  for (const b of bodies) {
    if (Math.abs(b.x - EYE.x) > EYE.half + (b.r ?? 2)) continue;
    const dz = b.z - EYE.z;
    if (Math.abs(dz) >= EYE.r) continue;
    // The rim's lower edge above this point, and whether the body reaches it.
    const dy = -Math.sqrt(EYE.r * EYE.r - dz * dz);
    if (EYE.y + dy > b.top) continue;
    // A rim point at (dy, dz) from the hub moves at omega * (-dz, dy) in
    // (y, z) per radian: the body's push along that tangent, as a turn rate.
    const want = (b.vz * dy) / (EYE.r * EYE.r);
    push += want;
    grip += 1;
  }
  if (grip) omega += (push / grip - omega) * Math.min(1, EYE.grip * dt);
  else omega += (EYE.base - omega) * (1 - Math.exp(-dt / EYE.settle));
  // Never faster than a full turn in 20 s, whatever shoves it.
  omega = Math.max(-0.31, Math.min(0.31, omega));
  angle = (angle + omega * dt) % (Math.PI * 2);
  if (angle < 0) angle += Math.PI * 2;
  s.eyeAngle = +angle.toFixed(6);
}
// A landing beside the wheel shakes it: a kick along the rim away from the
// impact, falling off with distance.
export function kickEye(x, z, power = 1) {
  if (!LONDON || Math.abs(x - EYE.x) > 14) return;
  const dz = z - EYE.z;
  if (Math.abs(dz) > EYE.r + 6) return;
  omega += -Math.sign(dz || 1) * 0.02 * power * (1 - Math.abs(x - EYE.x) / 14);
}
export const eyeSpin = () => omega;

// ---- Visual extents (LONDON29 QA): the river keeps every vehicle's drawn
// body dry, not just its 1.3 m collision circle. Front and back are along
// the heading (the sleigh's reindeer reach well ahead), side across it.
// Van: footprint 4.9 x 2.2 m (game.js VAN_HALF_*). Sleigh and its two
// reindeer (santa.js: deer at z 3.05, heads to ~4.4, x +-0.58 +-0.5;
// sleigh back ~1.7). Roller pairs (arena.js PAIR_HALF 2.28 to each side,
// toe-out 0.28 rad) round each vehicle's half length and width.
export const EXTENT = {
  van: { front: 2.5, back: 2.5, side: 1.15 },
  santa: { front: 4.6, back: 1.8, side: 1.25 },
  minibus: { front: 2.6, back: 2.6, side: 4.05 },
  taxi: { front: 2.3, back: 2.3, side: 3.8 },
  scooter: { front: 0.95, back: 0.95, side: 2.6 },
};
// The box's reach from its origin along x and z at heading a: [x0, x1, z0, z1].
function box(x, z, a, e) {
  const fx = Math.sin(a),
    fz = Math.cos(a),
    sx = Math.cos(a),
    sz = -Math.sin(a);
  let x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity;
  for (const f of [e.front, -e.back])
    for (const s of [e.side, -e.side]) {
      const px = x + fx * f + sx * s,
        pz = z + fz * f + sz * s;
      if (px < x0) x0 = px;
      if (px > x1) x1 = px;
      if (pz < z0) z0 = pz;
      if (pz > z1) z1 = pz;
    }
  return [x0, x1, z0, z1];
}
// Whether the whole drawn body is dry: off the river, or within the deck.
export function allowedBox(x, z, a, e) {
  if (DUBAI) return lakeSinkBox(x, z, a, e) === 0;
  if (!RIVER_MAP) return true;
  const [x0, x1, z0, z1] = box(x, z, a, e);
  if (x1 <= RIVER.west || x0 >= RIVER.east) return true;
  return z0 >= BRIDGE.z0 && z1 <= BRIDGE.z1;
}
export function sinkBox(x, z, a, e) {
  if (DUBAI) return lakeSinkBox(x, z, a, e);
  if (allowedBox(x, z, a, e)) return 0;
  const [x0, x1, z0, z1] = box(x, z, a, e);
  const toLand = Math.min(x1 - RIVER.west, RIVER.east - x0),
    toDeck = Math.max(BRIDGE.z0 - z0, z1 - BRIDGE.z1, 0);
  return Math.max(0, Math.min(toLand, toDeck));
}
// A drawn position moved the least way back onto dry ground (guests draw
// between snapshots, and a chord round a bank corner must not cut over the
// water). Returns { x, z }.
export function clampBox(x, z, a, e) {
  if (allowedBox(x, z, a, e)) return { x, z };
  if (DUBAI) {
    // Rings outward in 0.5 m steps: the first dry spot is the nearest.
    for (let d = 0.5; d <= 12; d += 0.5)
      for (const [cx, cz] of CLAMP_DIRS)
        if (lakeSinkBox(x + cx * d, z + cz * d, a, e) === 0)
          return { x: x + cx * d, z: z + cz * d };
    return { x, z };
  }
  const [x0, x1, z0, z1] = box(x, z, a, e);
  const options = [
    { x: x - (x1 - RIVER.west), z },
    { x: x + (RIVER.east - x0), z },
  ];
  if (z1 - z0 <= BRIDGE.z1 - BRIDGE.z0)
    options.push({
      x,
      z: z0 < BRIDGE.z0 ? z + (BRIDGE.z0 - z0) : z - (z1 - BRIDGE.z1),
    });
  let best = options[0];
  for (const o of options)
    if (Math.hypot(o.x - x, o.z - z) < Math.hypot(best.x - x, best.z - z))
      best = o;
  return best;
}
// How far along z (signed) a body at a bridge end must move to fit its box
// within the deck, when it stands on a bank within a body length of the
// river, inside the deck's band give or take 4 m; 0 elsewhere.
// On Dubai the deck runs north-south, so the ease is along x (funnelAxis).
export const funnelAxis = DUBAI ? "x" : "z";
export function funnel(x, z, a, e) {
  if (DUBAI) {
    const [x0, x1, z0, z1] = box(x, z, a, e),
      [bx0, bx1] = LAKE_BRIDGE,
      reach = Math.max(e.front, e.back) + 3;
    // The lake meets the deck's sides at about z -44 (north) and 13 (south).
    const atEnd = (z1 > -44 - reach && z0 < -43) || (z0 < 13 + reach && z1 > 12);
    if (!atEnd || x1 < bx0 - 4 || x0 > bx1 + 4 || x1 - x0 > bx1 - bx0) return 0;
    if (x0 < bx0) return bx0 - x0 + 0.05;
    if (x1 > bx1) return bx1 - x1 - 0.05;
    return 0;
  }
  if (!RIVER_MAP) return 0;
  const [x0, x1, z0, z1] = box(x, z, a, e);
  const reach = Math.max(e.front, e.back) + 3;
  const atEnd =
    (x1 > RIVER.west - reach && x0 < RIVER.west + 1) ||
    (x0 < RIVER.east + reach && x1 > RIVER.east - 1);
  if (!atEnd || z1 < BRIDGE.z0 - 4 || z0 > BRIDGE.z1 + 4) return 0;
  if (z1 - z0 > BRIDGE.z1 - BRIDGE.z0) return 0;
  if (z0 < BRIDGE.z0) return BRIDGE.z0 - z0 + 0.05;
  if (z1 > BRIDGE.z1) return BRIDGE.z1 - z1 - 0.05;
  return 0;
}
