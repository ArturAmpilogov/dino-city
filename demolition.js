import * as T from "three";
import { contains } from "./footprint.js";

// Building demolition, derived from the building and the stomps that hit it
// so every peer sees the same thing (PLAYER-17 BREAK):
//  1. Stages 1 and 2 (damageBuilding, called by effects.crack()): a section
//     of the building on the impacted side breaks away for good. City.js's
//     per-instance cut planes remove it from the geometry; dark room tiles,
//     a broken floor and floor slabs close the wound; facade fragments,
//     slabs and roof pieces come down from where they were and stay lying in
//     front of it. No lean, no sag: the rest stands as it was.
//  2. Stage 3 (writeBuilding): what is left shatters storey by storey from
//     the top on fallPlan's timeline, each storey bursting into pieces round
//     the remaining outline; no block ever tips, sinks or comes back.
//     effects.js schedules dust, glass and slabs on the same timeline
//     (`fallPlan` and `fallAt` below), so bursts land on each storey.
//  3. A persistent rubble pile, tinted to the building's stone, grows under the
//     dust and stays until the round resets. One instanced draw call for all
//     buildings, no shadow pass. The pile stays inside the footprint, and the
//     pieces the dinosaur's feet come near are trampled down to below about
//     1.2 m, so rubble never hides the feet.
// All falling, fixed and lying pieces share one instanced draw.

// Pile pieces per building, by quality tier (0 desktop, 1 phone, 2 lowest).
// Layouts are ordered so the first N are the pieces that matter most.
const PILE_MAX = 64;
export const PILE_BY_TIER = [64, 34, 20];

// --- Shared helpers (also used by effects.js) ---------------------------------

export function hash(a, b = 0, c = 0) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0 || 1;
}
export const buildingSeed = (b) =>
  hash(Math.round(b.x * 10), Math.round(b.z * 10), Math.round(b.h * 10));

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

// Distance from (x, z) to the nearest edge of a building's outline.
function edgeDistance(b, x, z) {
  if (!b.p || b.n < 3) return Math.sqrt((b.area ?? 200) / Math.PI) - Math.hypot(x - b.x, z - b.z);
  let best = Infinity;
  for (let i = 0; i < b.n; i++) {
    const k = (i + 1) % b.n,
      ax = b.p[i * 2],
      az = b.p[i * 2 + 1],
      ex = b.p[k * 2] - ax,
      ez = b.p[k * 2 + 1] - az,
      t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    best = Math.min(best, Math.hypot(x - ax - ex * t, z - az - ez * t));
  }
  return best;
}

// The city's batched mesh. Found once in the scene unless given explicitly.
let cityBatch = null;
export function findBatch(scene) {
  if (!cityBatch && scene)
    cityBatch = scene.children.find((o) => o.isBatchedMesh && o.castShadow) ?? null;
  return cityBatch;
}

// Linear RGB of a building's walls. Uses b.tone (a hex in sRGB) when the city
// provides it, otherwise averages the wall vertex colours in the batched mesh.
const tones = new WeakMap(),
  toneColor = new T.Color(),
  range = {};
export function toneOf(b) {
  let tone = tones.get(b);
  if (tone) return tone;
  tone = new Float32Array([0.62, 0.42, 0.34]);
  let known = true;
  if (typeof b.tone === "number") {
    toneColor.setHex(b.tone);
    tone[0] = toneColor.r;
    tone[1] = toneColor.g;
    tone[2] = toneColor.b;
  } else if (cityBatch && b.instance !== undefined) {
    const color = cityBatch.geometry.getAttribute("color"),
      normal = cityBatch.geometry.getAttribute("normal");
    if (color && normal) {
      cityBatch.getGeometryRangeAt(cityBatch.getGeometryIdAt(b.instance), range);
      let r = 0,
        g = 0,
        bl = 0,
        n = 0;
      const end = range.vertexStart + range.vertexCount;
      for (let i = range.vertexStart; i < end; i++) {
        if (Math.abs(normal.getY(i)) > 0.3) continue;
        r += color.getX(i);
        g += color.getY(i);
        bl += color.getZ(i);
        n++;
      }
      if (n) {
        tone[0] = r / n;
        tone[1] = g / n;
        tone[2] = bl / n;
      }
    }
  } else known = false;
  // Not cached until the city is found, so a later call can still sample it.
  if (known) tones.set(b, tone);
  return tone;
}

// Timeline of one fall, cached per building. Times are seconds from the hit.
//  crack: the shiver before anything moves; crackY: height of the crack line.
//  floors: number of pancake steps; starts[k]: start of step k, starts[floors] = end.
//  Each step drops during its first DROP share, then holds while the floor
//  below takes the load; the dust bursts land at the end of each drop.
export const DROP = 0.62;
const plans = new WeakMap();
export function fallPlan(b) {
  let plan = plans.get(b);
  if (plan) return plan;
  const random = rng(buildingSeed(b)),
    h = b.h ?? 15,
    floors = Math.max(3, Math.min(7, Math.round(h / 4.5))),
    fall = Math.min(2.7, Math.max(1.5, 1.2 + h * 0.035)),
    starts = new Float32Array(floors + 1),
    crack = 0.38 + random() * 0.12;
  // Each step is quicker than the last: the falling mass gathers speed.
  let sum = 0;
  for (let k = 0; k < floors; k++) sum += Math.pow(0.84, k);
  let t = crack;
  for (let k = 0; k < floors; k++) {
    starts[k] = t;
    t += (fall * Math.pow(0.84, k)) / sum;
  }
  starts[floors] = t;
  plan = {
    seed: buildingSeed(b),
    crack,
    crackY: h * (0.3 + random() * 0.15),
    floors,
    starts,
    end: t,
    lean: 0.16 + random() * 0.12,
  };
  plans.set(b, plan);
  return plan;
}
// Impact time of pancake step k (end of its drop).
export const impactTime = (plan, k) =>
  plan.starts[k] + (plan.starts[k + 1] - plan.starts[k]) * DROP;

// State of a fall at time t: f is the visible share of the height (1 standing,
// 0 gone), lean 0..1 of the plan's lean, shiver an offset amplitude in metres.
const state = { f: 1, lean: 0, shiver: 0 };
export function fallAt(plan, t) {
  state.shiver = 0;
  if (t < plan.crack) {
    state.f = 1 - 0.015 * (t / plan.crack);
    state.lean = 0;
    state.shiver = 0.07 * (t / plan.crack);
    return state;
  }
  if (t >= plan.end) {
    state.f = 0;
    state.lean = 1;
    return state;
  }
  let k = 0;
  while (k < plan.floors - 1 && t >= plan.starts[k + 1]) k++;
  const u = (t - plan.starts[k]) / (plan.starts[k + 1] - plan.starts[k]),
    drop = u < DROP ? (u / DROP) * (u / DROP) : 1;
  state.f = 0.985 * (1 - (k + drop) / plan.floors);
  // Each floor that lands jolts the shell.
  if (u >= DROP) state.shiver = 0.12 * Math.max(0, 1 - (u - DROP) / 0.2);
  const s = T.MathUtils.clamp((t - plan.crack * 0.6) / ((plan.end - plan.crack) * 0.55), 0, 1);
  state.lean = s * s * (3 - 2 * s);
  return state;
}

// Pile layout for one building: per piece x, y, z, sx, sy, sz, rx, ry, rz,
// appear, r, g, b. Allocated once per building on its first fall.
const FIELDS = 13;
function pileLayout(b, dirX, dirZ) {
  const random = rng(hash(buildingSeed(b), 911)),
    out = new Float32Array(PILE_MAX * FIELDS),
    plan = fallPlan(b),
    tone = toneOf(b),
    h = b.h ?? 15,
    radius = Math.min(26, Math.max(5, Math.sqrt((b.area ?? 200) / Math.PI))),
    // Low enough that the heap reads as rubble, not as a wall round the feet.
    mound = Math.min(h * 0.2, 1.8 + radius * 0.11),
    cx = b.x + dirX * radius * 0.22,
    cz = b.z + dirZ * radius * 0.22;
  let n = 0;
  const put = (x, y, z, sx, sy, sz, rx, ry, rz, appear, shade, grey) => {
    const o = n++ * FIELDS;
    out[o] = x;
    out[o + 1] = y;
    out[o + 2] = z;
    out[o + 3] = sx;
    out[o + 4] = sy;
    out[o + 5] = sz;
    out[o + 6] = rx;
    out[o + 7] = ry;
    out[o + 8] = rz;
    out[o + 9] = appear;
    // Stone tone, sometimes grey roof slab or dark interior, dusted pale.
    const dust = 0.3;
    for (let c = 0; c < 3; c++) {
      const base = grey ? 0.5 : tone[c];
      out[o + 10 + c] = (base * (1 - dust) + 0.7 * dust) * shade;
    }
  };
  // Wall stubs at the corners away from the hit: the back of the shell stays.
  const corners = [];
  for (let i = 0; i < b.n; i++)
    corners.push([i, (b.p[i * 2] - b.x) * dirX + (b.p[i * 2 + 1] - b.z) * dirZ]);
  corners.sort((a, c) => a[1] - c[1]);
  const stubs = Math.min(2, b.n);
  for (let s = 0; s < stubs; s++) {
    const i = corners[s][0],
      k = (i + 1) % b.n,
      px = b.p[i * 2],
      pz = b.p[i * 2 + 1],
      ex = b.p[k * 2] - px,
      ez = b.p[k * 2 + 1] - pz,
      len = Math.hypot(ex, ez) || 1,
      along = Math.min(len * 0.45, 1.4 + random() * 2.4),
      tall = Math.min(h * 0.42, 2.4 + random() * 4.5) * (s === 0 ? 1 : 0.7);
    put(
      px + (ex / len) * along * 0.5,
      tall * 0.5 - 0.3,
      pz + (ez / len) * along * 0.5,
      along,
      tall,
      0.55 + random() * 0.3,
      (random() - 0.5) * 0.12,
      Math.atan2(-ez, ex),
      (random() - 0.5) * 0.18,
      0,
      0.82 + random() * 0.15,
      false,
    );
  }
  const spot = (o) => {
    for (let tries = 0; tries < 10; tries++) {
      const x = b.minX + random() * (b.maxX - b.minX),
        z = b.minZ + random() * (b.maxZ - b.minZ);
      if (contains(b, x, z)) {
        o.x = x;
        o.z = z;
        return o;
      }
    }
    o.x = b.x;
    o.z = b.z;
    return o;
  };
  const p = { x: 0, z: 0 };
  // The heap body: a few wide, low, half-buried lumps around the pile centre,
  // so even the lowest tier reads as one mound rather than scattered blocks.
  const bodies = 6;
  for (let k = 0; k < bodies; k++) {
    const a = (k / bodies) * Math.PI * 2 + random() * 0.8,
      r = k === 0 ? 0 : radius * (0.2 + random() * 0.25),
      x = b.x + dirX * radius * 0.12 + Math.cos(a) * r,
      z = b.z + dirZ * radius * 0.12 + Math.sin(a) * r,
      // No wider than the footprint around it, so no lump bulges out of the
      // outline onto the street where the dinosaur stands.
      room = contains(b, x, z) ? Math.max(1.5, edgeDistance(b, x, z) * 1.6) : 1.5,
      w = Math.min(room, radius * (k === 0 ? 0.48 : 0.3 + random() * 0.18)),
      tall = mound * (k === 0 ? 1.1 : 0.8 + random() * 0.35);
    put(
      x,
      tall * 0.18,
      z,
      w,
      tall,
      w * (0.7 + random() * 0.4),
      (random() - 0.5) * 0.5,
      random() * Math.PI,
      (random() - 0.5) * 0.5,
      plan.crack + (plan.end - plan.crack) * (0.55 + 0.08 * k),
      0.62 + random() * 0.14,
      false,
    );
  }
  while (n < PILE_MAX) {
    const i = n,
      big = i < 18,
      mid = i < 38;
    spot(p);
    // Debris gathers toward the heap centre and spills to the hit side.
    const pull = 0.25 + random() * 0.35;
    p.x += (cx - p.x) * pull;
    p.z += (cz - p.z) * pull;
    const spill = random() * random() * radius * 0.45;
    const x = p.x + dirX * spill,
      z = p.z + dirZ * spill,
      d = Math.min(1, Math.hypot(x - cx, z - cz) / (radius * 1.15)),
      top = mound * (1 - d * d);
    let sx, sy, sz;
    if (big) {
      // Facade and floor slabs, lying tilted on the heap.
      sx = 1.8 + random() * 2.8;
      sy = 0.35 + random() * 0.35;
      sz = 1.4 + random() * 2.2;
    } else if (mid) {
      sx = 0.8 + random() * 0.9;
      sy = 0.6 + random() * 0.7;
      sz = 0.7 + random() * 0.9;
    } else {
      sx = 0.3 + random() * 0.45;
      sy = 0.25 + random() * 0.35;
      sz = 0.3 + random() * 0.45;
    }
    const y = Math.max(sy * 0.3, top * (0.45 + random() * 0.55)),
      // Low pieces first, and none before the shell has dropped a good way.
      appear = plan.crack + (plan.end - plan.crack) * (0.45 + 0.5 * (y / (mound + 0.01))) + random() * 0.3,
      tilt = big ? 0.5 : 1.2;
    put(
      x,
      y,
      z,
      sx,
      sy,
      sz,
      (random() - 0.5) * tilt,
      random() * Math.PI,
      (random() - 0.5) * tilt,
      appear,
      0.72 + random() * 0.36,
      random() < (big ? 0.3 : 0.12),
    );
  }
  return out;
}

// Height of each pile piece's highest point and half its widest extent,
// from its layout, for the trampling test.
function pileReach(layout) {
  const out = new Float32Array(PILE_MAX * 2),
    m = new T.Matrix4(),
    e = new T.Euler(0, 0, 0, "YXZ");
  for (let j = 0; j < PILE_MAX; j++) {
    const o = j * FIELDS;
    m.makeRotationFromEuler(e.set(layout[o + 6], layout[o + 7], layout[o + 8]));
    const r = m.elements,
      half = 0.5 * (Math.abs(r[1]) * layout[o + 3] + Math.abs(r[5]) * layout[o + 4] + Math.abs(r[9]) * layout[o + 5]);
    out[j * 2] = layout[o + 1] + half;
    out[j * 2 + 1] = 0.5 * Math.max(layout[o + 3], layout[o + 5]);
  }
  return out;
}

// The live demolition instance, for damageBuilding().
let current = null;
// A stomp jolts a standing building: a short shiver of `amount` metres.
export function shiverBuilding(b, amount) {
  current?.shiver(b, amount);
}
// PLAYER-17 BREAK: stage 1..2 of a standing building, stomped at (hitX,
// hitZ) (or hit from the direction (dirX, dirZ), from the dinosaur toward the
// building, when the point is not known): a section of the building on the
// impacted side breaks away for good. The geometry stays cut (city.js's
// per-instance cut planes), the wound shows dark rooms and broken floor
// slabs, and the section comes down as facade fragments, slabs and roof
// pieces from the height they were at, which stay lying in front of it.
export function damageBuilding(b, stage, dirX, dirZ, hitX, hitZ) {
  current?.damage(b, stage, dirX, dirZ, hitX, hitZ);
}
// Slope of a section's broken floor, rising from the hit facade into the
// building (metres up per metre in). city.js's cut shader uses the same.
export const CUT_SLOPE = 0.35;

// A rough stone block: a unit box whose eight corners are pulled in by a
// seeded amount (shared corners move together, so it stays closed). 36
// vertices, flat shaded: a quarter of chippedBlock's cost per instance.
export function roughBlock(seed = 5) {
  const g = new T.BoxGeometry(1, 1, 1).toNonIndexed(),
    pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i),
      k = hash(Math.sign(x) + seed, Math.sign(y) * 3, Math.sign(z) * 7) / 4294967296,
      pull = 0.86 + 0.14 * k;
    pos.setXYZ(i, x * pull, y * (0.93 + 0.07 * k), z * (1.02 - 0.16 * (1 - k)));
  }
  g.computeVertexNormals();
  return g;
}

// A chipped block: a subdivided box whose corners are cut and whose shared
// vertices move together, so it stays closed. Flat shaded.
export function chippedBlock(seed = 7) {
  const g = new T.BoxGeometry(1, 1, 1, 2, 2, 2),
    pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i),
      corner = Math.abs(x) + Math.abs(y) + Math.abs(z),
      k = hash(Math.round(x * 4) + seed, Math.round(y * 4), Math.round(z * 4)) / 4294967296,
      // Corners pull in hard, edge midpoints a little, faces bulge or dent.
      pull = corner > 1.4 ? 0.72 + 0.12 * k : corner > 0.9 ? 0.86 + 0.14 * k : 0.94 + 0.12 * k;
    pos.setXYZ(i, x * pull, y * pull, z * pull);
  }
  const flat = g.toNonIndexed();
  g.dispose();
  flat.computeVertexNormals();
  return flat;
}

export function createDemolition(scene, buildings, material, onCollapse, options = {}) {
  const geometry = chippedBlock(3);
  const pileMaterial = new T.MeshStandardMaterial({
    color: 0xffffff,
    map: material?.map ?? null,
    roughness: 0.94,
    metalness: 0,
    flatShading: true,
  });
  const rubble = new T.InstancedMesh(geometry, pileMaterial, buildings.length * PILE_MAX);
  rubble.count = 0;
  rubble.instanceMatrix.setUsage(T.DynamicDrawUsage);
  rubble.setColorAt(0, toneColor.setRGB(1, 1, 1));
  rubble.instanceColor.setUsage(T.DynamicDrawUsage);
  rubble.frustumCulled = false;
  rubble.receiveShadow = true;
  rubble.castShadow = false;
  scene.add(rubble);
  if (options.batch) cityBatch = options.batch;
  else findBatch(scene);

  const slots = buildings.length,
    start = new Float64Array(slots),
    dirX = new Float32Array(slots),
    dirZ = new Float32Array(slots),
    // 0 empty, 1 falling, 2 pile growing, 3 settled
    phase = new Uint8Array(slots),
    layouts = new Map(),
    reach = new Map(),
    // Per pile piece: 1 as laid, down to 0.15 once trampled flat.
    squash = new Float32Array(slots * PILE_MAX).fill(1),
    shivers = new Map(),
    feet = [new T.Vector3(), new T.Vector3()],
    m = new T.Matrix4(),
    e = new T.Euler(0, 0, 0, "YXZ"),
    q = new T.Quaternion(),
    v = new T.Vector3(),
    s = new T.Vector3(),
    c = new T.Color();
  let round,
    dino = null,
    searched = -10,
    lastSeconds = 0,
    tracked = 0,
    perBuilding = PILE_BY_TIER[0],
    rewrite = false;

  // PLAYER-17 BREAK: buildings come apart a section at a time, never as a
  // block that tips or sinks whole.
  //  - Stages 1 and 2 (damage()): the section on the impacted side breaks
  //    away. City.js's per-instance cut planes remove it from the geometry
  //    for good: everything on the hit side of a vertical back plane and
  //    above a broken floor that rises from the hit facade into the
  //    building. The wound is closed by dark room tiles on the back plane, a
  //    broken floor slab, floor slabs sticking out at each storey and rubble
  //    on the floor. The section itself comes down as facade fragments,
  //    floor slabs and roof pieces from the height they were at; they stay
  //    lying in front of the building.
  //  - Stage 3 (writeBuilding()): what is left shatters storey by storey from
  //    the top on fallPlan's timeline: each storey bursts into facade
  //    fragments and slabs round the remaining outline (none from the parts
  //    already gone) as the clip top passes it; the wound pieces go with it.
  // Every piece is one instance of one rough block in one instanced draw:
  // falling bodies (gravity, spin, a bounce, then rest), the persistent
  // scree and the fixed wound pieces.
  const G = 13,
    PIECES_BY_TIER = [420, 280, 160],
    SPAWN_BY_TIER = [1, 0.62, 0.38],
    PIECE_MAX = PIECES_BY_TIER[0];
  const pieceGeometry = roughBlock(5),
    // Plain dressed stone: the pile's photo map stretches over long slabs.
    pieceMaterial = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, flatShading: true }),
    pieces = new T.InstancedMesh(pieceGeometry, pieceMaterial, PIECE_MAX);
  pieces.name = "collapse-pieces";
  pieces.count = 0;
  pieces.instanceMatrix.setUsage(T.DynamicDrawUsage);
  pieces.setColorAt(0, toneColor.setRGB(1, 1, 1));
  pieces.instanceColor.setUsage(T.DynamicDrawUsage);
  pieces.frustumCulled = false;
  pieces.castShadow = true;
  pieces.receiveShadow = true;
  scene.add(pieces);
  const index = new Map(buildings.map((b, i) => [b, i]));
  const P = {
    // 0 free, 1 flying, 2 resting, 3 sinking, 4 fixed (a wound piece)
    state: new Uint8Array(PIECE_MAX),
    // 0 debris (sinks after a rest), 1 wound, 2 scree (stays until the
    // building's final fall or the round ends)
    kind: new Uint8Array(PIECE_MAX),
    // Building index + 1, 0 none.
    owner: new Int32Array(PIECE_MAX),
    born: new Float64Array(PIECE_MAX),
    x: new Float32Array(PIECE_MAX * 3),
    v: new Float32Array(PIECE_MAX * 3),
    r: new Float32Array(PIECE_MAX * 3),
    w: new Float32Array(PIECE_MAX * 3),
    s: new Float32Array(PIECE_MAX * 3),
    delay: new Float32Array(PIECE_MAX),
    rest: new Float32Array(PIECE_MAX),
    floor: new Float32Array(PIECE_MAX),
  };
  let pieceCap = PIECE_MAX,
    spawnScale = 1,
    nextPiece = 0,
    piecesLive = 0,
    births = 0,
    piecesDirty = false,
    cutSignature = 0;
  // A free slot, else the oldest resting or sinking debris or scree, else the
  // oldest flying debris. Wound pieces are never taken.
  function slot() {
    for (let k = 0; k < pieceCap; k++) {
      const j = (nextPiece + k) % pieceCap;
      if (!P.state[j]) return j;
    }
    let best = -1,
      bestBorn = Infinity;
    for (let pass = 0; pass < 2 && best < 0; pass++)
      for (let j = 0; j < pieceCap; j++) {
        const st = P.state[j];
        if (st === 4 || (pass === 0 ? st === 1 : st !== 1) || P.born[j] >= bestBorn) continue;
        best = j;
        bestBorn = P.born[j];
      }
    return best;
  }
  function spawn(x, y, z, vx, vy, vz, sx, sy, sz, ry, cr, cg, cb, delay, random, floor = 0, kind = 0, owner = 0) {
    const i = slot();
    if (i < 0) return -1;
    nextPiece = (i + 1) % pieceCap;
    if (!P.state[i]) piecesLive++;
    P.state[i] = 1;
    P.kind[i] = kind;
    P.owner[i] = owner;
    P.born[i] = births++;
    P.x[i * 3] = x;
    P.x[i * 3 + 1] = y;
    P.x[i * 3 + 2] = z;
    P.v[i * 3] = vx;
    P.v[i * 3 + 1] = vy;
    P.v[i * 3 + 2] = vz;
    P.r[i * 3] = (random() - 0.5) * 0.3;
    P.r[i * 3 + 1] = ry;
    P.r[i * 3 + 2] = (random() - 0.5) * 0.3;
    // Heavy slabs turn slowly; small chunks spin.
    const spin = 3.2 / (1 + Math.max(sx, sy, sz) * 0.6);
    P.w[i * 3] = (random() - 0.5) * 2 * spin;
    P.w[i * 3 + 1] = (random() - 0.5) * spin;
    P.w[i * 3 + 2] = (random() - 0.5) * 2 * spin;
    P.s[i * 3] = sx;
    P.s[i * 3 + 1] = sy;
    P.s[i * 3 + 2] = sz;
    P.delay[i] = delay;
    P.rest[i] = 0;
    P.floor[i] = floor;
    pieces.setColorAt(i, c.setRGB(cr, cg, cb, T.LinearSRGBColorSpace));
    pieces.instanceColor.needsUpdate = true;
    piecesDirty = true;
    return i;
  }
  // A fixed wound piece: centre (x, y, z), local axes X, Y, Z (unit, from
  // basis()), size sx, sy, sz.
  const qb = new T.Quaternion(),
    MB = new T.Matrix4();
  function fixed(x, y, z, X, Y, Z, sx, sy, sz, cr, cg, cb, owner) {
    const i = slot();
    if (i < 0) return -1;
    nextPiece = (i + 1) % pieceCap;
    if (!P.state[i]) piecesLive++;
    P.state[i] = 4;
    P.kind[i] = 1;
    P.owner[i] = owner;
    P.born[i] = births++;
    P.x[i * 3] = x;
    P.x[i * 3 + 1] = y;
    P.x[i * 3 + 2] = z;
    e.setFromQuaternion(qb.setFromRotationMatrix(MB.makeBasis(X, Y, Z)), "YXZ");
    P.r[i * 3] = e.x;
    P.r[i * 3 + 1] = e.y;
    P.r[i * 3 + 2] = e.z;
    P.s[i * 3] = sx;
    P.s[i * 3 + 1] = sy;
    P.s[i * 3 + 2] = sz;
    P.delay[i] = 0;
    pieces.setColorAt(i, c.setRGB(cr, cg, cb, T.LinearSRGBColorSpace));
    pieces.instanceColor.needsUpdate = true;
    piecesDirty = true;
    return i;
  }
  // A wound piece (or scree) lets go and falls: (vx, vz) outward.
  function release(i, vx, vy, vz, random) {
    P.state[i] = 1;
    P.kind[i] = 0;
    P.v[i * 3] = vx;
    P.v[i * 3 + 1] = vy;
    P.v[i * 3 + 2] = vz;
    const spin = 2.4 / (1 + Math.max(P.s[i * 3], P.s[i * 3 + 1], P.s[i * 3 + 2]) * 0.5);
    for (let k = 0; k < 3; k++) P.w[i * 3 + k] = (random() - 0.5) * 2 * spin;
    P.floor[i] = 0;
    P.delay[i] = 0;
    piecesDirty = true;
  }
  // Top of a building as it is drawn now (the camera cut-away or its
  // shatter), for hiding wound pieces above it.
  function drawnTop(b) {
    if (b.destroyed) return -1;
    if (b.falling) return b.__clipTop ?? 1e4;
    const sc = b.shownCut ?? 0,
      ec = sc * sc * (3 - 2 * sc);
    return ec > 1e-3 ? ((b.top ?? b.h) + 1) * (1 - 0.985 * ec) : 1e4;
  }
  const hidden = new T.Matrix4().makeScale(0, 0, 0);
  function stepPieces(dt) {
    if (!piecesLive) return;
    // Wound pieces hide above a building's drawn top: redraw when it moves.
    let sig = 0;
    for (const b of wounded) sig += drawnTop(b);
    let moving = piecesDirty || sig !== cutSignature;
    cutSignature = sig;
    piecesDirty = false;
    if (!moving)
      for (let i = 0; i < pieceCap && !moving; i++) {
        const st = P.state[i];
        moving = st === 1 || st === 3 || (st === 2 && P.rest[i] < 1.5);
      }
    if (!moving) return;
    let top = 0,
      live = 0;
    for (let i = 0; i < pieceCap; i++) {
      const st = P.state[i];
      if (!st) {
        if (i < pieces.count) pieces.setMatrixAt(i, hidden);
        continue;
      }
      live++;
      top = i + 1;
      const o = i * 3;
      if (st === 4) {
        const b = buildings[P.owner[i] - 1];
        if (b && P.x[o + 1] - 0.3 > drawnTop(b)) {
          pieces.setMatrixAt(i, hidden);
          continue;
        }
      } else if (P.delay[i] > 0) {
        P.delay[i] -= dt;
        pieces.setMatrixAt(i, hidden);
        continue;
      }
      // Lowest point of the tumbling box, roughly: half its smallest side
      // when lying flat, more while it turns.
      const low = 0.5 * Math.min(P.s[o], P.s[o + 1], P.s[o + 2]) + P.floor[i];
      if (st === 1) {
        P.v[o + 1] -= G * dt;
        // A little air drag on the light pieces.
        const drag = 1 - Math.min(0.5, dt * 0.15);
        P.v[o] *= drag;
        P.v[o + 2] *= drag;
        for (let k = 0; k < 3; k++) {
          P.x[o + k] += P.v[o + k] * dt;
          P.r[o + k] += P.w[o + k] * dt;
        }
        if (P.x[o + 1] < low) {
          P.x[o + 1] = low;
          if (P.v[o + 1] < -3) {
            // Stone bounces little and loses its spin on the paving.
            P.v[o + 1] *= -0.22;
            P.v[o] *= 0.45;
            P.v[o + 2] *= 0.45;
            for (let k = 0; k < 3; k++) P.w[o + k] *= 0.4;
          } else {
            P.state[i] = 2;
            P.rest[i] = 0;
          }
        }
      } else if (st === 2) {
        // Topple onto the broad face (thinnest side up), then lie there:
        // debris a while, scree until the building falls.
        P.rest[i] += dt;
        const k = Math.min(1, dt * 7),
          thin = P.s[o + 2] < P.s[o + 1] ? (P.r[o] >= 0 ? Math.PI / 2 : -Math.PI / 2) : 0;
        P.r[o] += (thin - P.r[o]) * k;
        P.r[o + 2] += (0 - P.r[o + 2]) * k;
        P.x[o + 1] += (0.5 * Math.min(P.s[o + 1], P.s[o + 2]) + P.floor[i] - P.x[o + 1]) * k;
        if (P.kind[i] === 0 && P.rest[i] > 3.2 + (i % 7) * 0.25) P.state[i] = 3;
      } else if (st === 3) {
        // Sinking into the rubble pile that has grown round it.
        P.x[o + 1] -= dt * 0.5;
        if (P.x[o + 1] < -P.s[o + 1]) {
          P.state[i] = 0;
          live--;
          pieces.setMatrixAt(i, hidden);
          continue;
        }
      }
      v.set(P.x[o], P.x[o + 1], P.x[o + 2]);
      q.setFromEuler(e.set(P.r[o], P.r[o + 1], P.r[o + 2]));
      s.set(P.s[o], P.s[o + 1], P.s[o + 2]);
      pieces.setMatrixAt(i, m.compose(v, q, s));
    }
    piecesLive = live;
    pieces.count = top;
    pieces.instanceMatrix.needsUpdate = true;
  }
  function clearPieces() {
    P.state.fill(0);
    P.owner.fill(0);
    piecesLive = 0;
    pieces.count = 0;
    wounded.clear();
  }
  // A building's own pieces: wound and scree. sink: they sink into the
  // pile; otherwise they go at once (a building shown already fallen).
  function dropOwned(b, sink) {
    const owner = (index.get(b) ?? -1) + 1;
    if (!owner) return;
    for (let i = 0; i < pieceCap; i++) {
      if (P.owner[i] !== owner || !P.state[i]) continue;
      if (sink && P.state[i] !== 4) {
        if (P.state[i] === 2) P.state[i] = 3;
        P.kind[i] = 0;
      } else if (!sink) {
        P.state[i] = 0;
        P.owner[i] = 0;
      }
    }
    piecesDirty = true;
  }

  // Outline edges with their outward normals, per building.
  const edgeCache = new WeakMap();
  function edgesOf(b) {
    let out = edgeCache.get(b);
    if (out) return out;
    out = [];
    let cx = 0,
      cz = 0;
    for (let i = 0; i < b.n; i++) {
      cx += b.p[i * 2] / b.n;
      cz += b.p[i * 2 + 1] / b.n;
    }
    for (let i = 0; i < b.n; i++) {
      const k = (i + 1) % b.n,
        ax = b.p[i * 2],
        az = b.p[i * 2 + 1],
        ex = b.p[k * 2] - ax,
        ez = b.p[k * 2 + 1] - az,
        len = Math.hypot(ex, ez);
      if (len < 1) continue;
      let nx = ez / len,
        nz = -ex / len;
      if ((ax + ex / 2 - cx) * nx + (az + ez / 2 - cz) * nz < 0) {
        nx = -nx;
        nz = -nz;
      }
      out.push({ ax, az, tx: ex / len, tz: ez / len, nx, nz, len });
    }
    edgeCache.set(b, out);
    return out;
  }

  // --- Sections (stages 1 and 2) -------------------------------------------
  // A cut: inward normal (nx, nz), back plane dot(p, n) = o, floor height yb
  // at the back plane, falling CUT_SLOPE per metre toward the hit facade
  // (at dot(p, n) = sF), and a lateral window |u - uc| < hw along the
  // tangent (nz, -nx), u = dot(p, t). Removed: r = o - dot(p, n) > 0,
  // inside the window and y > yb - S r.
  const wounded = new Set();
  function inCut(b, x, y, z, skip) {
    const cuts = b.__cut?.cuts;
    if (!cuts) return false;
    for (const k of cuts) {
      if (!k || k === skip) continue;
      const r = k.o - (x * k.nx + z * k.nz);
      if (r > 0 && Math.abs(x * k.nz - z * k.nx - k.uc) < k.hw && y > k.yb - CUT_SLOPE * r) return true;
    }
    return false;
  }
  // The section's own [u0, u1] pairs, inside its lateral window.
  function within(k, segs, pad = 0) {
    const out = [];
    for (const [a, c] of segs) {
      const u0 = Math.max(a, k.uc - k.hw + pad),
        u1 = Math.min(c, k.uc + k.hw - pad);
      if (u1 - u0 > 1) out.push([u0, u1]);
    }
    return out;
  }
  // Where the line dot(p, n) = o crosses the outline: [u0, u1] pairs along
  // the tangent (nz, -nx).
  function section(b, nx, nz, o) {
    const us = [];
    for (let i = 0; i < b.n; i++) {
      const k = (i + 1) % b.n,
        ax = b.p[i * 2],
        az = b.p[i * 2 + 1],
        cx = b.p[k * 2],
        cz = b.p[k * 2 + 1],
        da = ax * nx + az * nz - o,
        dc = cx * nx + cz * nz - o;
      if (da < 0 === dc < 0) continue;
      const w = da / (da - dc);
      us.push((ax + (cx - ax) * w) * nz - (az + (cz - az) * w) * nx);
    }
    us.sort((a, c) => a - c);
    const out = [];
    for (let i = 0; i + 1 < us.length; i += 2) if (us[i + 1] - us[i] > 1) out.push([us[i], us[i + 1]]);
    return out;
  }
  const X = new T.Vector3(),
    Y = new T.Vector3(),
    Z = new T.Vector3();
  // Axes for a piece lying across the cut: X along the tangent, Z toward the
  // back plane rising `rise` per metre, Y the rest.
  function basis(nx, nz, rise) {
    X.set(nz, 0, -nx);
    Z.set(nx, rise, nz).normalize();
    Y.crossVectors(Z, X).normalize();
  }
  function cutFor(b, stage, dirXs, dirZs, hitX, hitZ) {
    const edges = edgesOf(b);
    if (!edges.length) return null;
    // The impacted facade: the wall nearest the stomp, else the one facing
    // against the hit direction.
    let best = null,
      score = Infinity;
    for (const ed of edges) {
      let d;
      if (hitX !== undefined) {
        const t = Math.max(0, Math.min(ed.len, (hitX - ed.ax) * ed.tx + (hitZ - ed.az) * ed.tz));
        d = Math.hypot(hitX - ed.ax - ed.tx * t, hitZ - ed.az - ed.tz * t);
      } else d = ed.nx * dirXs + ed.nz * dirZs - ed.len * 1e-3;
      if (d < score) {
        score = d;
        best = ed;
      }
    }
    const nx = -best.nx,
      nz = -best.nz,
      h = b.h ?? 15,
      storey = h / Math.max(1, Math.round(h / 3.4));
    let sF = Infinity,
      sB = -Infinity;
    for (let i = 0; i < b.n; i++) {
      const d = b.p[i * 2] * nx + b.p[i * 2 + 1] * nz;
      sF = Math.min(sF, d);
      sB = Math.max(sB, d);
    }
    // The facade line itself, in case the wall is set back from the
    // footprint's nearest corner.
    sF = Math.max(sF, best.ax * nx + best.az * nz - 0.01);
    const D = sB - sF,
      random = rng(hash(buildingSeed(b), 300 + stage, Math.round((hitX ?? dirXs * 9) * 4) ^ Math.round((hitZ ?? dirZs * 9) * 4))),
      prev = b.__cut?.cuts[0],
      sameSide = prev && prev.nx * nx + prev.nz * nz > 0.6;
    let depth, yF;
    if (stage <= 1 || !prev) {
      depth = Math.min(D * 0.62, Math.max(2.5, Math.min(9, D * 0.36)));
      yF = Math.max(2.2, Math.min(h - 2, h * (0.44 + random() * 0.12)));
      if (stage >= 2) {
        depth = Math.min(D - 1.5, Math.max(4, Math.min(16, D * 0.62)));
        yF = Math.max(1.2, h * (0.17 + random() * 0.08));
      }
    } else if (sameSide) {
      // Deeper and lower: the rest of this side goes.
      depth = Math.min(D - 1.5, Math.max(prev.depth + 2.5, Math.min(17, D * 0.66)));
      yF = Math.max(1.2, Math.min(prev.yF - 1, h * (0.17 + random() * 0.08)));
    } else {
      depth = Math.min(D * 0.62, Math.max(2.5, Math.min(10, D * 0.4)));
      yF = Math.max(1.6, Math.min(h - 2, h * (0.26 + random() * 0.1)));
    }
    depth = Math.max(1.5, depth);
    // Broken floors are storey floors.
    yF = Math.max(1.2, Math.round(yF / storey) * storey - 0.15);
    const yb = Math.min(h - 0.6, yF + CUT_SLOPE * depth);
    // Sideways the section is a few bays round the stomp on a long wall,
    // the whole wall on a short one; the same side's second stage widens
    // the first.
    const uHit = hitX !== undefined ? hitX * nz - hitZ * nx : (best.ax + best.tx * best.len * 0.5) * nz - (best.az + best.tz * best.len * 0.5) * nx;
    let u0 = Infinity,
      u1 = -Infinity;
    for (const [a, c] of section(b, nx, nz, sF + Math.min(1, depth * 0.3))) {
      u0 = Math.min(u0, a);
      u1 = Math.max(u1, c);
    }
    if (!(u1 > u0)) return null;
    let hw = (stage >= 2 && sameSide ? prev.hw + 3 : 0) || 4.5 + random() * 3 + Math.min(4, h * 0.12),
      uc = sameSide && stage >= 2 ? prev.uc : Math.max(u0 + hw - 1.5, Math.min(u1 - hw + 1.5, uHit));
    if (u1 - u0 < 2 * hw + 5) {
      hw = 1e4;
      uc = (u0 + u1) / 2;
    }
    return { nx, nz, sF, o: sF + depth, depth, yF, yb, uc, hw, storey, random, stage };
  }

  // The building's real roofline over a section: the highest vertex of its
  // geometry within 1 m sideways of u, over the section and 5 m behind
  // it. A tower and a lower wing in one building each keep their height.
  function roofline(b, k) {
    const batch = findBatch(scene),
      pos = batch?.geometry.getAttribute("position"),
      h = b.h ?? 15;
    if (!pos || b.instance === undefined) return () => h;
    batch.getGeometryRangeAt(batch.getGeometryIdAt(b.instance), range);
    const us = [],
      ys = [];
    let top = 0;
    for (let i = range.vertexStart, end = range.vertexStart + range.vertexCount; i < end; i++) {
      const x = pos.getX(i),
        z = pos.getZ(i),
        r = k.o - (x * k.nx + z * k.nz),
        u = x * k.nz - z * k.nx;
      if (r < -5 || r > k.depth + 1 || Math.abs(u - k.uc) > k.hw + 1) continue;
      us.push(u);
      ys.push(pos.getY(i));
      top = Math.max(top, pos.getY(i));
    }
    if (!us.length) return () => h;
    return (u0, u1 = u0) => {
      let best = 0;
      for (let i = 0; i < us.length; i++) if (us[i] > u0 - 1 && us[i] < u1 + 1 && ys[i] > best) best = ys[i];
      return Math.min(h + 2, best > 1 ? best : top);
    };
  }

  // The wound of a cut: dark rooms on the back plane and the sides, the
  // broken floor in tilted slabs with rubble on it, and floor slabs
  // sticking out of each storey above it.
  function wound(b, k, owner) {
    const { nx, nz, o, yb, yF, depth, storey, random, uc, hw } = k,
      h = b.h ?? 15,
      other = (x, y, z) => inCut(b, x, y, z, k),
      tone = toneOf(b),
      lowTier = spawnScale < 0.5,
      at = (u, d) => [nx * d + nz * u, nz * d - nx * u],
      roof = (k.roof = roofline(b, k)),
      // Rooms in shade: plaster and voids, warm, never black.
      room = () => {
        const g = 0.06 + random() * 0.08;
        return [g * 1.3, g, g * 0.72];
      },
      // Concrete, dusty and tinted by the stone around it.
      slab = (lo, hi) => {
        const g = lo + random() * (hi - lo);
        return [g * 0.55 + tone[0] * g * 0.9, g * 0.55 + tone[1] * g * 0.9, g * 0.55 + tone[2] * g * 0.9];
      };
    // 1. Room tiles on the back plane, about two storeys by 7 m each.
    basis(nx, nz, 0);
    for (const [u0, u1] of within(k, section(b, nx, nz, o + 0.15))) {
      const W = u1 - u0,
        nw = Math.max(1, Math.min(lowTier ? 2 : 4, Math.ceil(W / 6))),
        tw = W / nw;
      for (let i = 0; i < nw; i++) {
        const Hc = roof(u0 + tw * i, u0 + tw * (i + 1)) - 0.15 - yb + 0.3;
        if (Hc < 0.5) continue;
        const nh = Math.max(1, Math.min(lowTier ? 2 : 3, Math.ceil(Hc / (storey * 2)))),
          th = Hc / nh;
        for (let j = 0; j < nh; j++) {
          const u = u0 + tw * (i + 0.5),
            y = yb - 0.3 + th * (j + 0.5),
            [x, z] = at(u, o + 0.18);
          if (other(x - nx * 0.5, y, z - nz * 0.5)) continue;
          const [cr, cg, cb] = room();
          fixed(x, y, z, X, Y, Z, tw + 0.3, th + (j === nh - 1 ? 0.15 : 0.4), 0.3, cr, cg, cb, owner);
        }
      }
    }
    // 2. Side walls of a section narrower than its wall: rooms seen side on.
    if (k.hw < 1e3)
      for (const side of [-1, 1]) {
        const u = uc + side * (hw + 0.15),
          Y0 = yF - 0.3,
          Hc = roof(u) - 0.15 - Y0,
          nh = Math.max(1, Math.min(lowTier ? 1 : 3, Math.ceil(Hc / (storey * 2)))),
          th = Hc / nh,
          [x, z] = at(u, o - depth / 2 + 0.15);
        if (!contains(b, x, z)) continue;
        // X across the side wall (thin), Z along it into the building.
        X.set(nz, 0, -nx);
        Y.set(0, 1, 0);
        Z.set(nx, 0, nz);
        for (let j = 0; j < nh; j++) {
          const y = Y0 + th * (j + 0.5);
          if (other(x, y, z)) continue;
          const [cr, cg, cb] = room();
          fixed(x, y, z, X, Y, Z, 0.3, th + 0.4, depth - 0.3, cr, cg, cb, owner);
        }
      }
    // 3. The broken floor: tilted slabs across the section, each at its own
    // angle, with rubble lying on them.
    const strips = lowTier ? 1 : 2;
    for (let sIdx = 0; sIdx < strips; sIdx++) {
      const r = (depth * (sIdx + 0.5)) / strips,
        len = depth / strips + 0.35;
      for (const [u0, u1] of within(k, section(b, nx, nz, o - r), 0.25)) {
        const W = u1 - u0,
          parts = Math.max(1, Math.min(lowTier ? 1 : 3, Math.round(W / 6)));
        for (let j = 0; j < parts; j++) {
          const u = u0 + (W * (j + 0.5)) / parts,
            y = yb - CUT_SLOPE * r - 0.25,
            [x, z] = at(u, o - r);
          if (other(x, y + 0.5, z)) continue;
          basis(nx, nz, CUT_SLOPE + (random() - 0.5) * 0.25);
          const [cr, cg, cb] = slab(0.16, 0.24);
          fixed(x, y - random() * 0.2, z, X, Y, Z, W / parts + 0.25, 0.4, len * 1.06, cr, cg, cb, owner);
        }
        for (let n = 0, cnt = lowTier ? 1 : 3; n < cnt; n++) {
          const uu = u0 + 0.5 + random() * Math.max(0.1, W - 1),
            rr = r + (random() - 0.5) * len * 0.6,
            [rx, rz] = at(uu, o - rr),
            sz = 0.5 + random() * 0.8,
            sh = 0.45 + random() * 0.35;
          basis(nx, nz, (random() - 0.5) * 0.8);
          fixed(
            rx, yb - CUT_SLOPE * rr + sz * 0.2, rz, X, Y, Z, sz * 1.4, sz * 0.7, sz,
            tone[0] * sh, tone[1] * sh, tone[2] * sh, owner,
          );
        }
      }
    }
    // 4. Floor slabs at storeys above the break, sticking out of the back
    // plane toward the hit and sagging, broken off at different lengths.
    for (let y = Math.ceil((yb + 0.6) / storey) * storey; y < h - 0.4; y += storey) {
      if (random() < (lowTier ? 0.55 : 0.25)) continue;
      for (const [u0, u1] of within(k, section(b, nx, nz, o - 0.3), 0.3)) {
        if (y > roof(u0, u1) - 0.6) continue;
        const W = u1 - u0,
          n = W > 9 && !lowTier ? 2 : 1;
        for (let j = 0; j < n; j++) {
          const w = Math.min(7, W * (0.3 + random() * 0.45)),
            u = u0 + (W * (j + 0.5)) / n + (random() - 0.5) * Math.max(0, W / n - w),
            L = Math.min(depth * 0.8, 0.6 + random() * 2.2),
            sag = 0.05 + random() * 0.35;
          basis(nx, nz, sag);
          const [x, z] = at(u, o - L / 2 + 0.15);
          if (other(x, y, z)) continue;
          const [cr, cg, cb] = slab(0.2, 0.3);
          fixed(x, y - (sag * L) / 2, z, X, Y, Z, w, 0.28, L, cr, cg, cb, owner);
        }
      }
    }
  }

  // The section coming down: facade fragments from the walls that went,
  // floor slabs from inside it and roof pieces, each from where it was,
  // thrown clear of the building toward the hit side.
  function sectionDebris(b, k, owner) {
    const { nx, nz, o, yb, depth, storey, random } = k,
      h = b.h ?? 15,
      tone = toneOf(b),
      budget = Math.round(36 * spawnScale);
    let n = 0;
    const throwOut = (x, y, z, sx, sy, sz, ry, cr, cg, cb, delay) => {
      if (n >= budget) return;
      n++;
      // Out past the hit facade before it lands.
      const toFacade = Math.max(0, x * nx + z * nz - k.sF),
        fall = Math.sqrt((2 * Math.max(1, y)) / G),
        sp = Math.min(14, (toFacade + 1 + random() * 3) / fall),
        side = (random() - 0.5) * 2.4;
      spawn(
        x, y, z,
        -nx * sp + nz * side, 0.5 + random() * 1.5, -nz * sp - nx * side,
        sx, sy, sz, ry, cr, cg, cb, delay, random, 0, 2, owner,
      );
    };
    // Facade fragments: wall bays of the walls inside the section, storey
    // by storey from the top.
    const edges = edgesOf(b);
    for (let y = h - storey * 0.5; y > yb - CUT_SLOPE * depth; y -= storey)
      for (const ed of edges) {
        const cnt = Math.max(1, Math.round((ed.len / 5) * spawnScale));
        for (let j = 0; j < cnt; j++) {
          const u = (j + 0.2 + random() * 0.6) / cnt,
            x = ed.ax + ed.tx * ed.len * u,
            z = ed.az + ed.tz * ed.len * u,
            r = o - (x * nx + z * nz);
          if (r <= 0.3 || Math.abs(x * nz - z * nx - k.uc) > k.hw || y < yb - CUT_SLOPE * r + 0.4 || random() < 0.35) continue;
          if (k.roof && y > k.roof(x * nz - z * nx) + 0.3) continue;
          const sh = 0.75 + random() * 0.3,
            panel = random() < 0.6;
          throwOut(
            x + ed.nx * 0.3, y, z + ed.nz * 0.3,
            panel ? 1.3 + random() * 1.3 : 0.6 + random() * 0.7,
            panel ? Math.min(2.6, storey * 0.6) * (0.6 + random() * 0.4) : 0.5 + random() * 0.6,
            panel ? 0.3 + random() * 0.15 : 0.5 + random() * 0.5,
            Math.atan2(-ed.tz, ed.tx), tone[0] * sh, tone[1] * sh, tone[2] * sh,
            (h - y) * 0.025 + random() * 0.1,
          );
        }
      }
    // Floor slabs and the roof from inside the section.
    for (let y = h; y > yb - CUT_SLOPE * depth; y -= storey)
      for (let j = 0, cnt = Math.max(1, Math.round(2 * spawnScale)); j < cnt; j++) {
        let x = 0,
          z = 0,
          ok = false;
        for (let tries = 0; tries < 8 && !ok; tries++) {
          x = b.minX + random() * (b.maxX - b.minX);
          z = b.minZ + random() * (b.maxZ - b.minZ);
          const r = o - (x * nx + z * nz);
          ok = r > 0.3 && Math.abs(x * nz - z * nx - k.uc) < k.hw && y > yb - CUT_SLOPE * r && contains(b, x, z) && (!k.roof || y < k.roof(x * nz - z * nx) + 0.3);
        }
        if (!ok) continue;
        const roof = y >= h - 0.01,
          g = roof ? 0.5 + random() * 0.08 : 0.42 + random() * 0.12;
        throwOut(
          x, y, z, 1.6 + random() * 1.8, 0.3 + random() * 0.15, 1.2 + random() * 1.6,
          random() * Math.PI, g, g * 0.97, g * 0.94, (h - y) * 0.025 + 0.05 + random() * 0.1,
        );
      }
  }

  function damage(b, stage, dirXs = 0, dirZs = 0, hitX, hitZ) {
    if (b.falling || b.destroyed || b.instance === undefined || !b.p || b.n < 3) return;
    const st = Math.max(1, Math.min(2, stage | 0)),
      state = (b.__cut ??= { cuts: [null, null], stage: 0 });
    // The rest of the building keeps the lean-free damage record city.js
    // and the camera look for.
    if (typeof b.__damage !== "object" || !b.__damage) b.__damage = { lean: 0, sag: 1, toLean: 0, toSag: 1 };
    if (st <= state.stage) return;
    const k = cutFor(b, st, dirXs, dirZs, hitX, hitZ);
    if (!k) return;
    state.stage = st;
    state.cuts[st - 1] = k;
    state.floorY = Math.min(state.floorY ?? Infinity, k.yF);
    const batch = findBatch(scene),
      owner = index.get(b) + 1;
    batch?.userData.clip?.cut?.(b.instance, st - 1, k.nx, k.nz, k.o, k.yb, k.uc, k.hw);
    if (b.light !== undefined) batch?.userData.clipLight?.cut?.(b.light, st - 1, k.nx, k.nz, k.o, k.yb, k.uc, k.hw);
    // Wound pieces of the stage before that are now inside this section
    // fall with it.
    for (let i = 0; i < pieceCap; i++) {
      if (P.state[i] !== 4 || P.owner[i] !== owner) continue;
      const o = i * 3,
        x = P.x[o],
        y = P.x[o + 1],
        z = P.x[o + 2],
        r = k.o - (x * k.nx + z * k.nz);
      if (r > -0.4 && Math.abs(x * k.nz - z * k.nx - k.uc) < k.hw + 0.6 && y > k.yb - CUT_SLOPE * r - 0.6)
        release(i, -k.nx * (2 + k.random() * 3), 0.5 + k.random(), -k.nz * (2 + k.random() * 3), k.random);
    }
    wound(b, k, owner);
    sectionDebris(b, k, owner);
    wounded.add(b);
  }

  // One building's final fall, created at its crack.
  const falls = new Map();
  function fallOf(b, slot) {
    let f = falls.get(slot);
    if (f) return f;
    const H = (b.top ?? b.h ?? 15) + 0.5,
      ns = Math.max(2, Math.round((b.h ?? 15) / 3.4));
    f = {
      b,
      H,
      ns,
      fh: H / ns,
      done: 0,
      sunk: false,
      radius: Math.min(26, Math.max(5, Math.sqrt((b.area ?? 200) / Math.PI))),
      edges: b.p && b.n >= 3 ? edgesOf(b) : [],
      tone: toneOf(b),
      random: rng(hash(buildingSeed(b), 777)),
      owner: (index.get(b) ?? -1) + 1,
    };
    falls.set(slot, f);
    return f;
  }
  // The fall is over: the building is gone (city.present() keeps it hidden).
  // Hidden here first, so no frame shows it whole again.
  function endFall(slot, fallen = buildings[0]) {
    const f = falls.get(slot);
    falls.delete(slot);
    const b = f?.b ?? fallen;
    const batch = findBatch(scene);
    if (!batch || !b || b.instance === undefined) return;
    b.__clipTop = -1;
    batch.setVisibleAt(b.instance, false);
    if (b.light !== undefined) findLights()?.setVisibleAt(b.light, false);
    if (b.block !== undefined) batch.userData.blocks?.setVisibleAt(b.block, false);
    // city.js's own records of what it last showed, so it shows the
    // building again when a new round brings it back.
    b.shown = false;
    b.lightFell = true;
    b.blockFell = true;
    wounded.delete(b);
  }

  // A storey of what is left bursts at height y: facade fragments round the
  // remaining outline and slabs from inside, thrown out a little and down.
  function burst(f, y, dX, dZ) {
    const { b, random, tone } = f,
      push = 0.8 + f.radius / 22;
    for (const ed of f.edges) {
      const n = Math.max(1, Math.round((ed.len / 6) * spawnScale));
      for (let k = 0; k < n; k++) {
        if (random() > 0.72) continue;
        const u = (k + 0.2 + random() * 0.6) / n,
          x = ed.ax + ed.tx * ed.len * u,
          z = ed.az + ed.tz * ed.len * u,
          yy = y + (random() - 0.4) * f.fh * 0.6;
        if (inCut(b, x - ed.nx * 0.5, yy, z - ed.nz * 0.5)) continue;
        const away = ed.nx * dX + ed.nz * dZ > 0.2 ? 1.25 : 0.7,
          out = (1.2 + random() * 3) * push * away,
          sh = 0.75 + random() * 0.3,
          panel = random() < 0.55;
        spawn(
          x + ed.nx * 0.4, yy, z + ed.nz * 0.4,
          ed.nx * out + dX * 0.6, 0.3 + random() * 2, ed.nz * out + dZ * 0.6,
          panel ? 1.3 + random() * 1.2 : 0.6 + random() * 0.7,
          panel ? Math.min(2.6, f.fh * 0.55) * (0.6 + random() * 0.4) : 0.5 + random() * 0.6,
          panel ? 0.3 + random() * 0.15 : 0.5 + random() * 0.5,
          Math.atan2(-ed.tz, ed.tx), tone[0] * sh, tone[1] * sh, tone[2] * sh, random() * 0.08, random,
        );
      }
    }
    // Floor slabs and broken stone from inside, grey and dusty, spread over
    // the footprint.
    const inside = Math.round((2 + f.radius * 0.12) * spawnScale);
    for (let k = 0; k < inside; k++) {
      const a = random() * Math.PI * 2,
        r = f.radius * (0.15 + random() * 0.55),
        x = b.x + Math.cos(a) * r * 0.7,
        z = b.z + Math.sin(a) * r * 0.7;
      if (inCut(b, x, y, z)) continue;
      const g = 0.42 + random() * 0.14,
        big = k < 2;
      spawn(
        x, y, z,
        Math.cos(a) * (1 + random() * 2.5) + dX * 0.8, random() * 1.5, Math.sin(a) * (1 + random() * 2.5) + dZ * 0.8,
        big ? 1.8 + random() * 1.4 : 0.5 + random() * 0.7, big ? 0.3 + random() * 0.1 : 0.4 + random() * 0.5, big ? 1.4 + random() * 1 : 0.5 + random() * 0.6,
        random() * Math.PI, g, g * 0.97, g * 0.94, random() * 0.1, random,
      );
    }
  }

  function writeBuilding(b, slot, t, dt) {
    const batch = findBatch(scene);
    if (!batch) return;
    const plan = fallPlan(b),
      clip = batch.userData.clip ?? (() => {}),
      clipLight = batch.userData.clipLight ?? (() => {}),
      dX = dirX[slot],
      dZ = dirZ[slot],
      f = fallOf(b, slot),
      // The camera cut-away only where the building really hides the
      // player (city.js hides()), eased, so a fall in view is seen whole.
      cut = (b.fallShown = T.MathUtils.clamp(
        (b.cut ?? 0) > 0 && batch.userData.hides && !batch.userData.hides(b) ? 0 : (b.cut ?? 0),
        (b.fallShown ?? b.shownCut ?? 0) - dt * 2,
        (b.fallShown ?? b.shownCut ?? 0) + dt * 6,
      )),
      ec = cut * cut * (3 - 2 * cut),
      cutTop = ec > 1e-3 ? f.H * (1 - 0.985 * ec) : 1e4,
      band = ec > 1e-3 ? Math.min(2.5, cutTop * 0.45) : 0,
      st = fallAt(plan, t),
      // Shiver before it gives, and a jolt as each storey goes.
      jx = st.shiver * Math.sin(t * 71 + plan.seed),
      jz = st.shiver * Math.sin(t * 53 + plan.seed * 0.5),
      top = t < plan.crack ? f.H : f.H * st.f,
      drawn = Math.min(top, cutTop);
    m.set(1, 0, 0, jx, 0, 1, 0, 0, 0, 0, 1, jz, 0, 0, 0, 1);
    batch.setMatrixAt(b.instance, m);
    clip(b.instance, -1e4, drawn, cutTop < top ? band : 0, top < f.H ? 1.6 : 0);
    if (b.light !== undefined) clipLight(b.light, -1e4, drawn, cutTop < top ? band : 0, 0);
    b.__clipTop = drawn;
    if (t < plan.crack) return;
    // Storeys burst as the top comes down past them.
    while (f.done < f.ns && top < f.H - (f.done + 0.6) * f.fh) {
      f.done++;
      burst(f, f.H - (f.done - 0.5) * f.fh, dX, dZ);
    }
    // Wound pieces above the top go with it.
    if (f.owner)
      for (let i = 0; i < pieceCap; i++)
        if (P.state[i] === 4 && P.owner[i] === f.owner && P.x[i * 3 + 1] > top - 0.4) {
          const ox = P.x[i * 3] - b.x,
            oz = P.x[i * 3 + 2] - b.z,
            ol = Math.hypot(ox, oz) || 1;
          release(i, (ox / ol) * (1 + f.random() * 2) + dX, f.random() * 1.2, (oz / ol) * (1 + f.random() * 2) + dZ, f.random);
        }
    // The scree of the earlier sections sinks into the pile as it grows.
    if (!f.sunk && t > plan.crack + (plan.end - plan.crack) * 0.55) {
      f.sunk = true;
      dropOwned(b, true);
    }
    // The shadow follows the height still standing.
    const blocks = batch.userData.blocks;
    if (blocks && b.block !== undefined) blocks.setMatrixAt(b.block, m.makeScale(1, Math.max(0.02, Math.min(1, top / f.H)), 1));
  }

  function writePile(slot, id, t, fresh) {
    const layout = layouts.get(id),
      base = slot * perBuilding;
    let growing = false;
    for (let j = 0; j < perBuilding; j++) {
      const o = j * FIELDS,
        rise = T.MathUtils.clamp((t - layout[o + 9]) / 0.4, 0, 1);
      if (rise < 1) growing = true;
      const ease = 1 - (1 - rise) * (1 - rise);
      // Pieces rise out of the ground under the dust; unborn ones are hidden.
      v.set(layout[o], layout[o + 1] - (1 - ease) * (layout[o + 4] + 0.6), layout[o + 2]);
      q.setFromEuler(e.set(layout[o + 6], layout[o + 7], layout[o + 8]));
      if (rise <= 0) s.set(0, 0, 0);
      else s.set(layout[o + 3], layout[o + 4], layout[o + 5]);
      m.compose(v, q, s);
      // Trampled: squash toward the ground along world y.
      const k = squash[slot * PILE_MAX + j];
      if (k < 1) {
        const el = m.elements;
        el[1] *= k;
        el[5] *= k;
        el[9] *= k;
        el[13] *= k;
      }
      rubble.setMatrixAt(base + j, m);
      if (fresh) rubble.setColorAt(base + j, c.setRGB(layout[o + 10], layout[o + 11], layout[o + 12], T.LinearSRGBColorSpace));
    }
    return growing;
  }

  // The dinosaur, found by its foot contract like effects.js does.
  function findDino(seconds) {
    if (dino?.parent && seconds - searched < 2) return dino;
    searched = seconds;
    dino = null;
    scene.traverse((o) => {
      if (o.userData.footPad && o.userData.footBones) dino = o;
    });
    return dino;
  }

  // Pieces within about 4 m of a foot are pressed down to 1.2 m tall,
  // easing in, and stay flat: the dinosaur has trampled them.
  function trample(broken, seconds) {
    const dt = Math.min(0.1, Math.max(0, seconds - lastSeconds));
    lastSeconds = seconds;
    const d = findDino(seconds);
    if (!d?.visible || !broken.length) return false;
    for (let i = 0; i < 2; i++) d.userData.footPad(i, feet[i]);
    const ease = Math.min(1, dt * 8);
    let any = false;
    for (let slot = 0; slot < broken.length; slot++) {
      if (phase[slot] === 0) continue;
      const id = broken[slot],
        b = buildings[id],
        tops = reach.get(id);
      if (!tops) continue;
      const near = Math.min(
        Math.hypot(feet[0].x - b.x, feet[0].z - b.z),
        Math.hypot(feet[1].x - b.x, feet[1].z - b.z),
      );
      if (near > Math.sqrt((b.area ?? 200) / Math.PI) + 12) continue;
      const layout = layouts.get(id);
      let changed = false;
      for (let j = 0; j < perBuilding; j++) {
        const top = tops[j * 2];
        if (top <= 1.2) continue;
        const o = j * FIELDS,
          dist =
            Math.min(
              Math.hypot(feet[0].x - layout[o], feet[0].z - layout[o + 2]),
              Math.hypot(feet[1].x - layout[o], feet[1].z - layout[o + 2]),
            ) - tops[j * 2 + 1];
        if (dist > 6) continue;
        // Full cap within 4 m, relaxing to none at 6 m.
        const cap = 1.2 + (top - 1.2) * T.MathUtils.smoothstep(dist, 4, 6),
          target = Math.max(0.15, cap / top),
          k = slot * PILE_MAX + j;
        if (target < squash[k] - 1e-3) {
          squash[k] += (target - squash[k]) * ease;
          changed = true;
        }
      }
      if (changed) {
        writePile(slot, id, seconds - start[slot], false);
        any = true;
      }
    }
    return any;
  }

  // The city's window-light batch (unshadowed basic material), which must
  // lean with a damaged building.
  let lights;
  function findLights() {
    lights ??=
      scene.children.find(
        (o) => o.isBatchedMesh && !o.castShadow && o.material?.type === "MeshBasicMaterial",
      ) ?? null;
    return lights;
  }
  function writeStanding(b, jx, jz) {
    const batch = findBatch(scene);
    if (!batch || b.instance === undefined) return;
    // The camera cut-away is city.js's clip window, not part of the matrix;
    // damage is cut geometry, never a lean (PLAYER-17).
    m.set(1, 0, 0, jx, 0, 1, 0, 0, 0, 0, 1, jz, 0, 0, 0, 1);
    batch.setMatrixAt(b.instance, m);
    if (b.light !== undefined) findLights()?.setMatrixAt(b.light, m);
  }
  function stepShivers(seconds) {
    for (const [b, sh] of shivers) {
      if (b.falling || b.destroyed) {
        shivers.delete(b);
        continue;
      }
      sh.t0 ??= seconds;
      const t = seconds - sh.t0;
      if (t > 0.45 || t < 0) {
        writeStanding(b, 0, 0);
        shivers.delete(b);
        continue;
      }
      const a = sh.amount * (1 - t / 0.45);
      writeStanding(b, a * Math.sin(t * 83), a * Math.sin(t * 61 + 1.3));
    }
  }

  let damageClock = 0,
    dtDamage = 0;
  function update(broken, roundId, seconds, immediate, from) {
    dtDamage = Math.min(0.1, Math.max(0, seconds - damageClock));
    damageClock = seconds;
    const newRound = round !== roundId;
    if (newRound || broken.length < tracked) {
      round = roundId;
      tracked = 0;
      phase.fill(0);
      squash.fill(1);
      shivers.clear();
      for (const slot of [...falls.keys()]) endFall(slot);
      clearPieces();
      const batch = findBatch(scene);
      for (const b of buildings) {
        // Damaged or reset mid-fall: the plain matrix, shadow and lights
        // come back (city.present() never writes the matrix).
        if ((b.__damage || b.__cut || b.falling || b.destroyed) && batch && b.instance !== undefined) {
          m.identity();
          batch.setMatrixAt(b.instance, m);
          batch.userData.clip?.(b.instance);
          if (b.light !== undefined) {
            findLights()?.setMatrixAt(b.light, m);
            batch.userData.clipLight?.(b.light);
          }
          if (b.block !== undefined) batch.userData.blocks?.setMatrixAt(b.block, m);
          // The sections broken off come back with the building.
          for (let k = 0; k < 2; k++) {
            batch.userData.clip?.cut?.(b.instance, k);
            if (b.light !== undefined) batch.userData.clipLight?.cut?.(b.light, k);
          }
          b.shownCut = 0;
        }
        b.__damage = null;
        b.__cut = null;
        b.__clipTop = undefined;
        b.fallShown = undefined;
        b.falling = false;
        b.destroyed = false;
      }
    }
    let matrices = false,
      colors = rewrite;
    for (let slot = 0; slot < broken.length; slot++) {
      const id = broken[slot],
        b = buildings[id];
      const fresh = slot >= tracked;
      if (fresh) {
        // Hit direction: from the stomp toward the building, else outward
        // from the middle of the square (late joiners, missing impact).
        let dx = from ? b.x - from.x : b.x,
          dz = from ? b.z - from.z : b.z,
          d = Math.hypot(dx, dz);
        if (d < 0.01) {
          dx = 1;
          dz = 0;
          d = 1;
        }
        dirX[slot] = dx / d;
        dirZ[slot] = dz / d;
        b.fallX = dirX[slot];
        b.fallZ = dirZ[slot];
        start[slot] = seconds;
        if (!layouts.has(id)) {
          layouts.set(id, pileLayout(b, dirX[slot], dirZ[slot]));
          reach.set(id, pileReach(layouts.get(id)));
        }
        const live = !immediate && !newRound && findBatch(scene) && b.instance !== undefined;
        if (live) {
          b.falling = true;
          b.destroyed = false;
          phase[slot] = 1;
          // Effects only for buildings that fall now, not when a guest catches up.
          onCollapse?.(b, dirX[slot], dirZ[slot]);
        } else {
          b.falling = false;
          b.destroyed = true;
          phase[slot] = 2;
          start[slot] = seconds - 100;
          dropOwned(b, false);
          wounded.delete(b);
          if (!immediate && !newRound) onCollapse?.(b, dirX[slot], dirZ[slot]);
        }
        colors = true;
      }
      if (rewrite && phase[slot] === 3) phase[slot] = 2;
      if (phase[slot] === 0 || phase[slot] === 3) continue;
      const t = seconds - start[slot],
        plan = fallPlan(b);
      if (phase[slot] === 1) {
        if (t >= plan.end) {
          endFall(slot, b);
          b.falling = false;
          b.destroyed = true;
          phase[slot] = 2;
        } else writeBuilding(b, slot, t, dtDamage);
      }
      const growing = writePile(slot, id, t, fresh || rewrite);
      matrices = true;
      if (phase[slot] === 2 && !growing) phase[slot] = 3;
    }
    tracked = broken.length;
    rewrite = false;
    if (trample(broken, seconds)) matrices = true;
    if (shivers.size) stepShivers(seconds);
    stepPieces(dtDamage);
    rubble.count = perBuilding * broken.length;
    if (matrices) rubble.instanceMatrix.needsUpdate = true;
    if (colors) rubble.instanceColor.needsUpdate = true;
  }

  // Fewer pile pieces on weaker devices; all slots are rewritten next update.
  update.setQuality = (tier) => {
    const next = PILE_BY_TIER[Math.max(0, Math.min(2, tier | 0))];
    if (next === perBuilding) return;
    perBuilding = next;
    rewrite = true;
    const t = Math.max(0, Math.min(2, tier | 0));
    pieceCap = PIECES_BY_TIER[t];
    spawnScale = SPAWN_BY_TIER[t];
    // Falling pieces cast shadows only on the top tier.
    pieces.castShadow = t === 0;
    for (let i = pieceCap; i < PIECE_MAX; i++) P.state[i] = 0;
  };
  // Called through shiverBuilding(); skipped under reduced motion.
  update.shiver = (b, amount) => {
    if (b.falling || b.destroyed || b.instance === undefined) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    shivers.set(b, { amount: Math.min(0.15, Math.max(0, amount)), t0: null });
  };
  update.damage = damage;
  current = update;
  update.mesh = rubble;
  update.dispose = () => {
    if (current === update) current = null;
    scene.remove(rubble);
    geometry.dispose();
    pileMaterial.dispose();
    rubble.dispose();
    scene.remove(pieces);
    pieceGeometry.dispose();
    pieceMaterial.dispose();
    pieces.dispose();
  };
  update.pieces = pieces;
  return update;
}
