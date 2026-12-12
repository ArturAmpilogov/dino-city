import * as T from "three";

// Parked cars: rows around the stone oval and kerbside parking on the streets.
// Four procedural models, one InstancedMesh each, all sharing one material, so
// the whole car park is four draw calls. Placement is seeded, so every player
// in a room sees the same cars; nothing here runs per frame.

const SEED = 20190601,
  LIMIT = 150, // at 290 triangles a car the total stays under 45k
  KERB_IN = 1.2, // car centre from the road edge
  KERB_STEP = 5.3,
  KERB_EMPTY = 0.4,
  RING_STEP = 2.55, // nose-in bays: 1.8 m car plus door room
  RING_EMPTY = 0.14,
  JUNCTION_CLEAR = 10,
  MIN_STREET = 6; // narrower ways are footpaths and service lanes

// The stone oval, as plazaGeometry() in city.js.
const OVAL = {
  x: -5.5,
  z: 7.3,
  ax: 0.7 / Math.hypot(0.7, 0.71),
  az: 0.71 / Math.hypot(0.7, 0.71),
  halfWidth: 19,
  straight: 38,
};

// Distances from the oval's edge to the car centres of each ring row, and
// whether the row faces the oval (nose-in) or the outer kerb. The two rows
// park back to back along the long sides and a little way round the ends;
// the rest of each end is left to the traffic and the joining streets.
const RING_ROWS = [
  { offset: 3.3, inward: true },
  { offset: 8.5, inward: false },
];
const RING_WRAP = 0.45; // radians of each end's curve that still has bays

// Colours seen in the 2019 photos of the square, by weight.
const PAINTS = [
  [0xf1f1ee, 22], // white
  [0xe3e0d8, 6], // pearl
  [0xb9bdc1, 18], // silver
  [0x8e9397, 10], // light grey
  [0x4b4f53, 12], // dark grey
  [0x121315, 16], // black
  [0x1c2a48, 5], // dark blue
  [0x8a1b1b, 4], // red
  [0x6f6a5f, 3], // bronze
  [0xe6b51e, 4], // taxi yellow
];

// Body stations from tail to nose: [x, sill y, deck y, half-width share].
// The glasshouse: rear glass foot, roof rear, roof front, windscreen foot,
// roof height and where the side window starts along the roof.
const MODELS = [
  {
    name: "sedan",
    length: 4.7,
    width: 1.8,
    wheel: 0.325,
    axles: [-1.38, 1.42],
    stations: [
      [-2.35, 0.4, 0.86, 0.86],
      [-2.27, 0.26, 0.98, 0.96],
      [-1.85, 0.21, 1.02, 1.0],
      [1.25, 0.21, 0.97, 1.0],
      [1.95, 0.22, 0.85, 0.98],
      [2.27, 0.27, 0.74, 0.94],
      [2.35, 0.37, 0.64, 0.85],
    ],
    glass: {
      x0: -1.42,
      x1: -0.72,
      x3: 0.42,
      x4: 1.28,
      roof: 1.45,
      pillar: 0.22,
    },
    weight: 40,
  },
  {
    name: "hatchback",
    length: 4.25,
    width: 1.78,
    wheel: 0.31,
    axles: [-1.25, 1.33],
    stations: [
      [-2.12, 0.42, 0.92, 0.86],
      [-2.05, 0.27, 1.0, 0.96],
      [-1.7, 0.2, 1.01, 1.0],
      [1.08, 0.2, 0.96, 1.0],
      [1.72, 0.21, 0.84, 0.98],
      [2.05, 0.26, 0.74, 0.94],
      [2.12, 0.36, 0.64, 0.85],
    ],
    glass: {
      x0: -2.0,
      x1: -1.68,
      x3: 0.32,
      x4: 1.12,
      roof: 1.48,
      pillar: 0.24,
    },
    weight: 26,
  },
  {
    name: "suv",
    length: 4.65,
    width: 1.88,
    wheel: 0.37,
    axles: [-1.36, 1.39],
    stations: [
      [-2.32, 0.5, 1.04, 0.88],
      [-2.25, 0.34, 1.12, 0.97],
      [-1.9, 0.3, 1.14, 1.0],
      [1.2, 0.3, 1.1, 1.0],
      [1.95, 0.31, 1.0, 0.98],
      [2.25, 0.35, 0.92, 0.95],
      [2.32, 0.45, 0.82, 0.87],
    ],
    glass: {
      x0: -2.18,
      x1: -1.98,
      x3: 0.38,
      x4: 1.18,
      roof: 1.7,
      pillar: 0.18,
    },
    weight: 24,
  },
  {
    name: "minivan",
    length: 4.85,
    width: 1.86,
    wheel: 0.33,
    axles: [-1.5, 1.45],
    stations: [
      [-2.42, 0.42, 0.96, 0.87],
      [-2.35, 0.27, 1.02, 0.97],
      [-2.0, 0.22, 1.04, 1.0],
      [1.3, 0.22, 1.0, 1.0],
      [2.0, 0.23, 0.9, 0.98],
      [2.35, 0.27, 0.8, 0.94],
      [2.42, 0.37, 0.7, 0.86],
    ],
    glass: {
      x0: -2.3,
      x1: -2.12,
      x3: 0.68,
      x4: 1.62,
      roof: 1.76,
      pillar: 0.12,
    },
    weight: 10,
  },
];

// Vertex finishes: [paint share, roughness, metalness]. Paint takes the
// instance colour; everything else keeps its vertex colour on every car.
const PAINT = [1, 0.35, 0.5],
  GLASS = [0, 0.05, 0.8], // partly metallic so the glass mirrors the sky
  RUBBER = [0, 0.92, 0],
  ALLOY = [0, 0.3, 0.45],
  PLASTIC = [0, 0.7, 0],
  LENS = [0, 0.15, 0];
const WHITE = [1, 1, 1],
  GLASS_TINT = [0.1, 0.11, 0.12],
  TYRE = [0.035, 0.035, 0.037],
  RIM = [0.62, 0.63, 0.64],
  RIM_GAP = [0.06, 0.06, 0.065],
  ARCH = [0.012, 0.012, 0.013],
  UNDER = [0.02, 0.02, 0.021],
  HEAD = [0.85, 0.86, 0.84],
  TAIL = [0.42, 0.015, 0.012],
  GRILLE = [0.03, 0.032, 0.035],
  PLATE = [0.7, 0.7, 0.68];

export function parkCars(
  scene,
  data,
  { reach = 160, blocked = () => false } = {},
) {
  const random = seeded(SEED);
  const spots = placeCars(data, reach, blocked, random);
  const material = carMaterial();
  const meshes = [],
    slots = []; // per car: mesh, instance, position, heading, paint
  const m = new T.Matrix4(),
    q = new T.Quaternion(),
    e = new T.Euler(),
    at = new T.Vector3(),
    one = new T.Vector3(1, 1, 1),
    color = new T.Color();

  MODELS.forEach((model, k) => {
    const mine = spots.filter((s) => s.model === k);
    if (!mine.length) return;
    const mesh = new T.InstancedMesh(carGeometry(model), material, mine.length);
    mesh.name = "parked-" + model.name;
    mine.forEach((s, i) => {
      m.compose(at.set(s.x, 0, s.z), q.setFromEuler(e.set(0, s.yaw, 0)), one);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, color.setHex(s.paint));
      slots.push({
        mesh,
        i,
        x: s.x,
        z: s.z,
        yaw: s.yaw,
        paint: s.paint,
        crushed: false,
      });
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    scene.add(mesh);
    meshes.push(mesh);
  });

  const squash = new T.Vector3(1, 0.35, 1);
  // Crushed cars only get lower, so the bounding spheres stay valid.
  function crush(x, z, radius) {
    const touched = new Set();
    for (const s of slots) {
      if (s.crushed || (s.x - x) ** 2 + (s.z - z) ** 2 > radius * radius)
        continue;
      s.crushed = true;
      // The tilt comes from the position, so every peer sees the same wreck.
      const h = hash(s.x, s.z);
      e.set(
        (h - 0.5) * 0.14,
        s.yaw + (hash(s.z, s.x) - 0.5) * 0.2,
        (hash(h, s.x) - 0.5) * 0.12,
      );
      s.mesh.setMatrixAt(
        s.i,
        m.compose(at.set(s.x, 0, s.z), q.setFromEuler(e), squash),
      );
      s.mesh.setColorAt(s.i, color.setHex(s.paint).multiplyScalar(0.62));
      touched.add(s.mesh);
    }
    for (const mesh of touched) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
    return touched.size > 0;
  }

  function reset() {
    const touched = new Set();
    for (const s of slots) {
      if (!s.crushed) continue;
      s.crushed = false;
      s.mesh.setMatrixAt(
        s.i,
        m.compose(at.set(s.x, 0, s.z), q.setFromEuler(e.set(0, s.yaw, 0)), one),
      );
      s.mesh.setColorAt(s.i, color.setHex(s.paint));
      touched.add(s.mesh);
    }
    for (const mesh of touched) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
  }

  return { crush, reset, meshes, count: slots.length };
}

// ---------------------------------------------------------------- placement

function placeCars(data, reach, blocked, random) {
  const roads = streetSegments(data, reach);
  const junctions = junctionPoints(roads);
  const taken = new Grid(8);
  const spots = [];
  const pick = picker(MODELS.map((m) => m.weight)),
    paint = picker(PAINTS.map((p) => p[1]));

  function tryCar(x, z, yaw, k) {
    if (spots.length >= LIMIT || Math.hypot(x, z) > reach) return false;
    const model = MODELS[k],
      fx = Math.cos(yaw),
      fz = -Math.sin(yaw); // local +x (the nose) in world space
    const reachAlong = model.length / 2 - 0.9;
    // Three overlapping discs cover the long footprint better than one big one.
    for (const t of [-reachAlong, 0, reachAlong])
      if (blocked(x + fx * t, z + fz * t, model.width / 2 + 0.25)) return false;
    const box = {
      x,
      z,
      fx,
      fz,
      hl: model.length / 2 + 0.1,
      hw: model.width / 2 + 0.12,
    };
    if (taken.near(x, z).some((o) => overlap(o, box))) return false;
    taken.add(x, z, box);
    let p = PAINTS[paint(random)][0];
    // Yerevan taxis are mostly sedans.
    if (p === 0xe6b51e && model.name !== "sedan") p = 0xf1f1ee;
    spots.push({ x, z, yaw, model: k, paint: p });
    return true;
  }

  // Rows around the oval. Each row follows the stadium outline at a fixed
  // offset; bays are evenly spaced along it and a few are left empty.
  for (const row of RING_ROWS) {
    const r = OVAL.halfWidth + row.offset,
      L = 2 * OVAL.straight,
      wrap = RING_WRAP * r;
    // Each long side, extended a little round both ends.
    const runs = [-wrap, L + Math.PI * r - wrap];
    const bays = Math.floor((L + 2 * wrap) / RING_STEP);
    for (const run of runs)
      for (let b = 0; b < bays; b++) {
        if (random() < RING_EMPTY) continue;
        const k = pick(random);
        const { x, z, nx, nz } = stadiumPoint(
          run + (b + 0.5) * ((L + 2 * wrap) / bays),
          r,
        );
        if (crossesRing(roads, x, z, nx, nz)) continue;
        // Nose toward the oval or away from it; small errors in parking.
        const sign = row.inward ? -1 : 1;
        const yaw = Math.atan2(-nz * sign, nx * sign) + (random() - 0.5) * 0.07;
        const shift = (random() - 0.5) * 0.3;
        tryCar(x + nx * shift, z + nz * shift, yaw, k);
      }
  }

  // Kerbside parallel parking on both sides of every street. Candidates are
  // collected first and filled nearest first, so the budget goes to the
  // streets players see most.
  const kerb = [];
  for (const s of roads) {
    if (s.w < MIN_STREET) continue;
    const offset = s.w / 2 - KERB_IN;
    for (const side of [-1, 1]) {
      // Each side keeps its own phase so the two kerbs do not mirror.
      for (let t = 3 + random() * KERB_STEP; t < s.length - 3; t += KERB_STEP) {
        if (random() < KERB_EMPTY) continue;
        const k = pick(random);
        const cx = s.ax + s.dx * t - s.dz * offset * side,
          cz = s.az + s.dz * t + s.dx * offset * side;
        if (stadiumDistance(cx, cz) < 24) continue; // the ring rows own this
        if (
          junctions.some(
            (j) => (j.x - cx) ** 2 + (j.z - cz) ** 2 < JUNCTION_CLEAR ** 2,
          )
        )
          continue;
        if (onOtherRoad(roads, s.road, cx, cz)) continue;
        // Cars face the traffic on their side; a few are parked the wrong way.
        const flip = side > 0 !== random() < 0.1;
        const yaw =
          Math.atan2(-s.dz, s.dx) +
          (flip ? Math.PI : 0) +
          (random() - 0.5) * 0.03;
        kerb.push([cx, cz, yaw, k]);
      }
    }
  }
  kerb.sort((a, b) => a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2);
  for (const [x, z, yaw, k] of kerb) tryCar(x, z, yaw, k);
  return spots;
}

function streetSegments(data, reach) {
  const out = [];
  data.roads.forEach((road, index) => {
    for (let i = 0; i + 3 < road.p.length; i += 2) {
      const ax = road.p[i],
        az = road.p[i + 1],
        bx = road.p[i + 2],
        bz = road.p[i + 3],
        length = Math.hypot(bx - ax, bz - az);
      if (length < 1 || segmentDistance(0, 0, ax, az, bx, bz) > reach + 10)
        continue;
      out.push({
        road: index,
        w: road.w,
        ax,
        az,
        bx,
        bz,
        length,
        dx: (bx - ax) / length,
        dz: (bz - az) / length,
        end: i + 4 >= road.p.length,
        first: i === 0,
      });
    }
  });
  return out;
}

// Where two roads cross or one ends on another.
function junctionPoints(roads) {
  const out = [];
  for (let i = 0; i < roads.length; i++) {
    const a = roads[i];
    for (let j = i + 1; j < roads.length; j++) {
      const b = roads[j];
      if (a.road === b.road) continue;
      const p = intersect(a, b);
      if (p) out.push({ x: p[0], z: p[1] });
    }
    // A road that stops on another road's carriageway joins it there,
    // unless it simply carries straight on as the next piece of the street.
    for (const [x, z, isEnd] of [
      [a.ax, a.az, a.first],
      [a.bx, a.bz, a.end],
    ]) {
      if (!isEnd) continue;
      for (const b of roads)
        if (
          b.road !== a.road &&
          segmentDistance(x, z, b.ax, b.az, b.bx, b.bz) < b.w / 2 + 2 &&
          Math.abs(a.dx * b.dx + a.dz * b.dz) < 0.94
        )
          out.push({ x, z });
    }
  }
  return out;
}

function onOtherRoad(roads, own, x, z) {
  for (const s of roads)
    if (
      s.road !== own &&
      segmentDistance(x, z, s.ax, s.az, s.bx, s.bz) < s.w / 2 + 1.2
    )
      return true;
  return false;
}

// True where a street leaves the ring across this bay: a centreline nearby
// that runs across the ring rather than around it.
function crossesRing(roads, x, z, nx, nz) {
  for (const s of roads) {
    if (s.w < MIN_STREET) continue;
    if (segmentDistance(x, z, s.ax, s.az, s.bx, s.bz) > s.w / 2 + 2.6) continue;
    if (Math.abs(s.dx * nx + s.dz * nz) > 0.55) return true;
  }
  return false;
}

// A point on the stadium outline grown by r - halfWidth, at arc length u from
// the start of one straight side, with its outward normal.
function stadiumPoint(u, r) {
  const L = 2 * OVAL.straight,
    arc = Math.PI * r;
  let along, side, nAlong, nSide;
  const total = 2 * L + 2 * arc;
  u = ((u % total) + total) % total;
  if (u < L) {
    along = -OVAL.straight + u;
    side = r;
    nAlong = 0;
    nSide = 1;
  } else if (u < L + arc) {
    const a = Math.PI / 2 - (u - L) / r;
    along = OVAL.straight + r * Math.cos(a);
    side = r * Math.sin(a);
    nAlong = Math.cos(a);
    nSide = Math.sin(a);
  } else if (u < 2 * L + arc) {
    along = OVAL.straight - (u - L - arc);
    side = -r;
    nAlong = 0;
    nSide = -1;
  } else {
    const a = -Math.PI / 2 - (u - 2 * L - arc) / r;
    along = -OVAL.straight + r * Math.cos(a);
    side = r * Math.sin(a);
    nAlong = Math.cos(a);
    nSide = Math.sin(a);
  }
  // "side" points along (az, -ax), as inOval() in street-furniture.js.
  return {
    x: OVAL.x + OVAL.ax * along + OVAL.az * side,
    z: OVAL.z + OVAL.az * along - OVAL.ax * side,
    nx: OVAL.ax * nAlong + OVAL.az * nSide,
    nz: OVAL.az * nAlong - OVAL.ax * nSide,
  };
}

function stadiumDistance(x, z) {
  const dx = x - OVAL.x,
    dz = z - OVAL.z;
  const along = dx * OVAL.ax + dz * OVAL.az,
    side = dx * OVAL.az - dz * OVAL.ax;
  const end = Math.max(-OVAL.straight, Math.min(OVAL.straight, along));
  return Math.hypot(along - end, side) - OVAL.halfWidth;
}

// Separating-axis test for two parked-car rectangles.
function overlap(a, b) {
  for (const [ax, az] of [
    [a.fx, a.fz],
    [-a.fz, a.fx],
    [b.fx, b.fz],
    [-b.fz, b.fx],
  ]) {
    const extent = (o) =>
      o.hl * Math.abs(o.fx * ax + o.fz * az) +
      o.hw * Math.abs(-o.fz * ax + o.fx * az);
    if (Math.abs((b.x - a.x) * ax + (b.z - a.z) * az) > extent(a) + extent(b))
      return false;
  }
  return true;
}

class Grid {
  constructor(size) {
    this.size = size;
    this.cells = new Map();
  }
  key(i, j) {
    return i * 4096 + j;
  }
  add(x, z, item) {
    const k = this.key(Math.floor(x / this.size), Math.floor(z / this.size));
    if (!this.cells.has(k)) this.cells.set(k, []);
    this.cells.get(k).push(item);
  }
  near(x, z) {
    const i = Math.floor(x / this.size),
      j = Math.floor(z / this.size),
      out = [];
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++)
        out.push(...(this.cells.get(this.key(i + di, j + dj)) ?? []));
    return out;
  }
}

function intersect(a, b) {
  const rx = a.bx - a.ax,
    rz = a.bz - a.az,
    sx = b.bx - b.ax,
    sz = b.bz - b.az,
    d = rx * sz - rz * sx;
  if (Math.abs(d) < 1e-9) return null;
  const t = ((b.ax - a.ax) * sz - (b.az - a.az) * sx) / d,
    u = ((b.ax - a.ax) * rz - (b.az - a.az) * rx) / d;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1
    ? [a.ax + rx * t, a.az + rz * t]
    : null;
}

function segmentDistance(px, pz, ax, az, bx, bz) {
  const dx = bx - ax,
    dz = bz - az,
    l = dx * dx + dz * dz;
  const t = l
    ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l))
    : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function picker(weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  return (random) => {
    let r = random() * total;
    for (let i = 0; i < weights.length; i++)
      if ((r -= weights[i]) < 0) return i;
    return weights.length - 1;
  };
}

function hash(a, b) {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// ---------------------------------------------------------------- material

// One material for every car. The "surface" attribute carries paint share,
// roughness and metalness per vertex, so glass, tyres, alloys and paint each
// get their own finish without extra draw calls.
function carMaterial() {
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    metalness: 1,
  });
  material.onBeforeCompile = (shader) => {
    // Only painted vertices take the instance colour, so lamps, glass and
    // tyres stay true on a black car.
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec3 surface;\nvarying vec3 vSurface;",
      )
      .replace(
        "#include <color_vertex>",
        `#include <color_vertex>
#ifdef USE_INSTANCING_COLOR
  vColor.xyz = color.xyz * mix(vec3(1.0), instanceColor.xyz, surface.x);
#endif
  vSurface = surface;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSurface;")
      .replace(
        "#include <roughnessmap_fragment>",
        "float roughnessFactor = vSurface.y;",
      )
      .replace(
        "#include <metalnessmap_fragment>",
        "float metalnessFactor = vSurface.z;",
      );
  };
  material.customProgramCacheKey = () => "parked-cars";
  return material;
}

// ---------------------------------------------------------------- geometry

// Collects triangles with flat or smoothed normals. Every face is turned to
// face away from a reference point, so winding never has to be tracked by hand.
function writer() {
  const position = [],
    normal = [],
    color = [],
    surface = [];
  const v = new T.Vector3(),
    w = new T.Vector3(),
    n = new T.Vector3();
  function faceNormal(a, b, c) {
    v.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    w.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    return n.crossVectors(v, w);
  }
  function facing(a, b, c, ref) {
    const f = faceNormal(a, b, c);
    const cx = (a[0] + b[0] + c[0]) / 3 - ref[0],
      cy = (a[1] + b[1] + c[1]) / 3 - ref[1],
      cz = (a[2] + b[2] + c[2]) / 3 - ref[2];
    return f.x * cx + f.y * cy + f.z * cz >= 0;
  }
  function push(p, nn, col, fin) {
    position.push(p[0], p[1], p[2]);
    normal.push(nn[0], nn[1], nn[2]);
    color.push(col[0], col[1], col[2]);
    surface.push(fin[0], fin[1], fin[2]);
  }
  const api = {
    tri(a, b, c, ref, col, fin) {
      if (!facing(a, b, c, ref)) [b, c] = [c, b];
      const f = faceNormal(a, b, c).normalize();
      const nn = [f.x, f.y, f.z];
      push(a, nn, col, fin);
      push(b, nn, col, fin);
      push(c, nn, col, fin);
    },
    quad(a, b, c, d, ref, col, fin) {
      api.tri(a, b, c, ref, col, fin);
      api.tri(a, c, d, ref, col, fin);
    },
    // A smooth sheet through rows of points; cols(i, j) and fins(i, j) give
    // each vertex its colour and finish.
    sheet(rows, ref, cols, fins) {
      const normals = rows.map((r) => r.map(() => [0, 0, 0]));
      const faces = [];
      for (let i = 0; i + 1 < rows.length; i++)
        for (let j = 0; j + 1 < rows[i].length; j++)
          for (const t of [
            [
              [i, j],
              [i + 1, j],
              [i + 1, j + 1],
            ],
            [
              [i, j],
              [i + 1, j + 1],
              [i, j + 1],
            ],
          ]) {
            let [a, b, c] = t;
            const pa = rows[a[0]][a[1]],
              pb = rows[b[0]][b[1]],
              pc = rows[c[0]][c[1]];
            if (faceNormal(pa, pb, pc).lengthSq() < 1e-10) continue;
            if (!facing(pa, pb, pc, ref)) [b, c] = [c, b];
            const f = faceNormal(
              rows[a[0]][a[1]],
              rows[b[0]][b[1]],
              rows[c[0]][c[1]],
            );
            for (const [x, y] of [a, b, c]) {
              normals[x][y][0] += f.x;
              normals[x][y][1] += f.y;
              normals[x][y][2] += f.z;
            }
            faces.push([a, b, c]);
          }
      for (const face of faces)
        for (const [x, y] of face) {
          const nn = normals[x][y],
            length = Math.hypot(nn[0], nn[1], nn[2]),
            l = length === 0 ? 1 : length;
          push(
            rows[x][y],
            [nn[0] / l, nn[1] / l, nn[2] / l],
            cols(x, y),
            fins(x, y),
          );
        }
    },
    build() {
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(position, 3));
      g.setAttribute("normal", new T.Float32BufferAttribute(normal, 3));
      g.setAttribute("color", new T.Float32BufferAttribute(color, 3));
      g.setAttribute("surface", new T.Float32BufferAttribute(surface, 3));
      g.computeBoundingSphere();
      return g;
    },
  };
  return api;
}

// A car with its nose toward +x, standing on y = 0, centred on the origin.
function carGeometry(model) {
  const out = writer();
  const W = model.width / 2,
    st = model.stations.map(([x, yb, yt, s]) => ({ x, yb, yt, hw: s * W }));
  const centre = [0, 0.6, 0];
  // Body height, deck height and half-width at any x, between stations.
  function at(x) {
    for (let i = 0; i + 1 < st.length; i++) {
      const a = st[i],
        b = st[i + 1];
      if (x <= b.x || i + 2 === st.length) {
        const t = Math.max(0, Math.min(1, (x - a.x) / (b.x - a.x)));
        return {
          yb: a.yb + (b.yb - a.yb) * t,
          yt: a.yt + (b.yt - a.yt) * t,
          hw: a.hw + (b.hw - a.hw) * t,
        };
      }
    }
  }
  // Cross-section: sill, widest point, shoulder and deck edge, both sides.
  function section(s) {
    const h = s.yt - s.yb,
      shoulder = s.yt - Math.min(0.075, h * 0.18);
    const half = [
      [s.yb, s.hw * 0.93],
      [s.yb + h * 0.45, s.hw],
      [shoulder, s.hw * 0.975],
      [s.yt, s.hw * 0.82],
    ];
    return [
      ...half.map(([y, z]) => [s.x, y, z]),
      ...half.reverse().map(([y, z]) => [s.x, y, -z]),
    ];
  }
  const rows = st.map(section);
  // Darker near the sill: baked occlusion from the ground and the wheels.
  const shade = [0.42, 0.86, 1, 1, 1, 1, 0.86, 0.42];
  // Sides and top are smoothed apart, so the shoulder keeps a crisp crease
  // instead of the whole body rounding off like a bar of soap.
  for (const [from, to] of [
    [0, 3],
    [2, 6],
    [5, 8],
  ])
    out.sheet(
      rows.map((r) => r.slice(from, to)),
      centre,
      (i, j) => WHITE.map((c) => c * shade[from + j]),
      () => PAINT,
    );
  // Tail and nose caps.
  for (const r of [rows[0], rows[rows.length - 1]]) {
    for (let j = 1; j + 1 < r.length; j++)
      out.tri(r[0], r[j], r[j + 1], centre, [0.9, 0.9, 0.9], PAINT);
  }
  // A dark patch under the body grounds the car where shadows are off.
  const sx = model.length / 2 - 0.1;
  out.quad(
    [-sx, 0.012, W * 0.92],
    [sx, 0.012, W * 0.92],
    [sx, 0.012, -W * 0.92],
    [-sx, 0.012, -W * 0.92],
    [0, -1, 0],
    UNDER,
    RUBBER,
  );

  // Glasshouse: rear glass, roof, windscreen, and per side a painted C-pillar
  // ahead of the side glass. Its foot sits just inside the shoulder so the
  // body side runs straight up into the windows, as on a real car.
  const g = model.glass;
  const foot = (x) => {
    const s = at(x);
    return { y: s.yt - 0.05, hw: s.hw * 0.935 };
  };
  const roofHw = (x) => foot(x).hw * 0.8;
  const xb = g.x1 + (g.x3 - g.x1) * g.pillar; // C-pillar ends here along the roof
  const xc = g.x0 + (g.x4 - g.x0) * g.pillar * 1.35; // ...and here along the belt
  const P = (x, top, side) => {
    const f = foot(x);
    return top ? [x, g.roof, side * roofHw(x)] : [x, f.y, side * f.hw];
  };
  const gref = [(g.x0 + g.x4) / 2, foot(0).y, 0];
  for (const side of [-1, 1]) {
    // Rear glass and windscreen.
    if (side > 0) {
      out.quad(
        P(g.x0, 0, 1),
        P(g.x0, 0, -1),
        P(g.x1, 1, -1),
        P(g.x1, 1, 1),
        gref,
        GLASS_TINT,
        GLASS,
      );
      out.quad(
        P(g.x4, 0, 1),
        P(g.x4, 0, -1),
        P(g.x3, 1, -1),
        P(g.x3, 1, 1),
        gref,
        GLASS_TINT,
        GLASS,
      );
    }
    if (side > 0)
      out.quad(
        P(g.x1, 1, 1),
        P(g.x1, 1, -1),
        P(g.x3, 1, -1),
        P(g.x3, 1, 1),
        [0, 0, 0],
        WHITE,
        PAINT,
      );
    out.quad(
      P(g.x0, 0, side),
      P(xc, 0, side),
      P(xb, 1, side),
      P(g.x1, 1, side),
      [gref[0], gref[1], 0],
      WHITE,
      PAINT,
    );
    out.quad(
      P(xc, 0, side),
      P(g.x4, 0, side),
      P(g.x3, 1, side),
      P(xb, 1, side),
      [gref[0], gref[1], 0],
      GLASS_TINT,
      GLASS,
    );
  }
  // Dark rocker strips between the arches break up the tall door panels.
  const [rear, front] = model.axles,
    rocker = at(0);
  for (const side of [-1, 1]) {
    const z = side * rocker.hw * 0.972,
      x0 = rear + model.wheel * 1.2,
      x1 = front - model.wheel * 1.2;
    out.quad(
      [x0, rocker.yb, z],
      [x1, rocker.yb, z],
      [x1, rocker.yb + 0.11, z],
      [x0, rocker.yb + 0.11, z],
      centre,
      GRILLE,
      PLASTIC,
    );
  }
  // Wheels: tyre tread (top hidden in the arch), sidewall and a five-spoke
  // alloy made from alternating light and dark wedges.
  const N = 10,
    r = model.wheel;
  for (const ax of model.axles)
    for (const side of [-1, 1]) {
      const zo = side * (W + 0.012),
        zi = side * (W - 0.21),
        hub = [ax, r, side * (W - 0.1)];
      const ring = (radius, z) =>
        Array.from({ length: N }, (_, k) => {
          const a = ((k + 0.5) / N) * Math.PI * 2;
          return [ax + Math.cos(a) * radius, r + Math.sin(a) * radius, z];
        });
      const outer = ring(r, zo),
        inner = ring(r, zi),
        rim = ring(r * 0.64, zo + side * 0.008);
      for (let k = 0; k < N; k++) {
        const k2 = (k + 1) % N,
          mid = ((k + 1) / N) * Math.PI * 2;
        if (Math.sin(mid) < 0.5)
          out.quad(outer[k], outer[k2], inner[k2], inner[k], hub, TYRE, RUBBER);
      }
      const out1 = [ax, r, zo - side];
      for (let k = 1; k + 1 < N; k++)
        out.tri(outer[0], outer[k], outer[k + 1], out1, TYRE, RUBBER);
      const cap = [ax, r, zo + side * 0.03];
      for (let k = 0; k < N; k++)
        out.tri(
          cap,
          rim[k],
          rim[(k + 1) % N],
          out1,
          k % 2 ? RIM_GAP : RIM,
          k % 2 ? RUBBER : ALLOY,
        );
      // Arch: a dark half-disc on the body side behind the upper tyre.
      const archR = r * 1.2,
        zA = side * (W + 0.004);
      for (let k = 0; k < 4; k++) {
        const a0 = (k / 4) * Math.PI,
          a1 = ((k + 1) / 4) * Math.PI;
        out.tri(
          [ax, r, zA],
          [ax + Math.cos(a0) * archR, r + Math.sin(a0) * archR, zA],
          [ax + Math.cos(a1) * archR, r + Math.sin(a1) * archR, zA],
          out1,
          ARCH,
          RUBBER,
        );
      }
    }

  // Lamps wrap from the nose and tail faces up onto the slope behind them,
  // as modern clusters do, so they read from the game camera above.
  function cluster(cap, next, side, zIn, zOut, drop, col) {
    const dir = Math.sign(cap.x),
      x = cap.x + dir * 0.006,
      ref = [cap.x - dir, 0.5, 0];
    const za = side * cap.hw * zIn,
      zb = side * cap.hw * zOut;
    const top = [x, cap.yt + 0.004, 0],
      low = [x, cap.yt - drop, 0],
      back = [next.x, next.yt + 0.01, 0];
    const p = (q, z) => [q[0], q[1], z];
    const zc = side * next.hw * zIn,
      zd = side * next.hw * zOut;
    out.quad(p(low, za), p(low, zb), p(top, zb), p(top, za), ref, col, LENS);
    out.quad(
      p(top, za),
      p(top, zb),
      p(back, zd),
      p(back, zc),
      [cap.x - dir, -2, 0],
      col,
      LENS,
    );
  }
  const nose = st[st.length - 1],
    tail = st[0];
  for (const side of [-1, 1]) {
    cluster(nose, st[st.length - 2], side, 0.48, 0.82, 0.11, HEAD);
    cluster(tail, st[1], side, 0.5, 0.82, 0.15, TAIL);
  }
  const quadAt = (x, y0, y1, z, col, ref) =>
    out.quad(
      [x, y0, -z],
      [x, y0, z],
      [x, y1, z],
      [x, y1, -z],
      ref,
      col,
      PLASTIC,
    );
  // Grille between the headlamps, rear plate under the boot lid.
  quadAt(
    nose.x + 0.006,
    nose.yb + 0.04,
    nose.yt - 0.03,
    nose.hw * 0.4,
    GRILLE,
    [0, 0.5, 0],
  );
  quadAt(
    tail.x - 0.006,
    tail.yb + 0.08,
    tail.yb + 0.19,
    0.26,
    PLATE,
    [0, 0.5, 0],
  );

  // Door mirrors: a small painted housing with dark glass facing back, just
  // behind the foot of the windscreen.
  for (const side of [-1, 1]) {
    const x = g.x4 - 0.16,
      f = foot(x),
      y0 = f.y + 0.05,
      y1 = f.y + 0.16,
      z0 = side * (f.hw - 0.02),
      z1 = side * (f.hw + 0.17),
      x1 = x - 0.09;
    const ref = [x - 0.045, (y0 + y1) / 2, side * (f.hw + 0.05)];
    out.quad(
      [x, y0, z0],
      [x, y0, z1],
      [x, y1, z1],
      [x, y1, z0],
      ref,
      WHITE,
      PAINT,
    );
    out.quad(
      [x, y1, z0],
      [x, y1, z1],
      [x1, y1 - 0.01, z1],
      [x1, y1 - 0.01, z0],
      ref,
      WHITE,
      PAINT,
    );
    out.quad(
      [x, y0, z1],
      [x, y1, z1],
      [x1, y1 - 0.01, z1],
      [x1, y0 + 0.01, z1],
      ref,
      WHITE,
      PAINT,
    );
    out.quad(
      [x1, y0 + 0.01, z0],
      [x1, y0 + 0.01, z1],
      [x1, y1 - 0.01, z1],
      [x1, y1 - 0.01, z0],
      ref,
      GLASS_TINT,
      GLASS,
    );
  }
  return out.build();
}
