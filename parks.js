// PLAYER-17 PARK: the two winter parks near Republic Square, as plain layout
// data (metres east x / south z of the square, like map-data.json). The
// outlines are the OpenStreetMap park polygons in tools/osm/features.json
// (ways 31621517 and 31662728, (c) OpenStreetMap contributors, ODbL). Inner
// layout follows the owner's 2GIS / Yandex references, simplified: paths,
// basins and monuments are placed by hand in each park's own frame, not
// traced from imagery.
//
// street-trees.js plants PARK_TREES, street-furniture.js adds the park
// benches and lamps, street-life.js builds the ground, basins, monuments,
// pavilion and named shops from this file.

// Shahumyan Public Garden ("2750 fountains" park): a long strip between the
// two carriageways of Vazgen Sargsyan street, running south-west from the
// square.
const GARDEN_RING = [-256.9, 140.9, -238.6, 175.1, -56.5, 78.9, -74.8, 44.7];
// Khachkar park, east of the square along the same axis of fountains.
const KHACHKAR_RING = [
  172.2, -50.4, 273.6, 44.7, 279.2, 39.1, 293.2, 52.5, 302.5, 61.3, 297.4, 66.4, 320.9, 87.6, 372.5, 58.9, 365.9, 53.0,
  363.1, 52.6, 349.0, 50.6, 346.2, 48.0, 329.9, 32.9, 316.4, 20.3, 309.8, 14.1, 306.6, 11.2, 281.5, -11.0, 277.5, -28.7,
  250.6, -55.4, 218.5, -87.1, 178.5, -55.3,
];

function inside(ring, x, z) {
  let c = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const ax = ring[i],
      az = ring[i + 1],
      bx = ring[j],
      bz = ring[j + 1];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) c = !c;
  }
  return c;
}
function edgeDistance(ring, x, z) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const ax = ring[j],
      az = ring[j + 1],
      dx = ring[i] - ax,
      dz = ring[i + 1] - az,
      l = dx * dx + dz * dz,
      t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l)) : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

// A park frame: origin o, long axis u (unit), across axis v (unit).
function frame(ring, ox, oz, ux, uz, vx, vz) {
  return {
    ring,
    o: [ox, oz],
    u: [ux, uz],
    v: [vx, vz],
    // Frame (u, v) to world (x, z).
    at: (u, v) => [ox + ux * u + vx * v, oz + uz * u + vz * v],
    // World to frame.
    local: (x, z) => [(x - ox) * ux + (z - oz) * uz, (x - ox) * vx + (z - oz) * vz],
    // Inside, at least margin from the edge.
    has: (x, z, margin = 0) => inside(ring, x, z) && edgeDistance(ring, x, z) >= margin,
    // World yaw of frame direction (du, dv), for local +z facing.
    yaw: (du, dv) => Math.atan2(ux * du + vx * dv, uz * du + vz * dv),
  };
}

// Garden: u from the north-east end (by the square) to the south-west end,
// 206 m; v toward the south-east carriageway, half width 19.4 m.
export const GARDEN = frame(GARDEN_RING, -65.65, 61.8, -0.8844, 0.4669, 0.4669, 0.8844);
GARDEN.length = 206;
GARDEN.half = 19.4;
// Khachkar park: u from the north-west end (Nalbandyan street, fountain
// plaza) to the south-east end, about 208 m; v toward the north-east edge.
export const KHACHKAR = frame(KHACHKAR_RING, 195.4, -68.8, 0.7292, 0.6843, 0.6843, -0.7292);
KHACHKAR.length = 208;
KHACHKAR.half = 28;

export const PARKS = [GARDEN, KHACHKAR];
export const inPark = (x, z, margin = 0) => PARKS.some((p) => p.has(x, z, margin));
export const PARK_RINGS = [GARDEN_RING, KHACHKAR_RING];

/* Garden layout (u, v in metres). */
// Cross paths, full width; the axis of basins breaks at each.
const G_CROSS = [12, 56, 100, 144];
// The chain of rectangular basins on the axis, and the wide basin across
// the south-west end.
export const GARDEN_BASINS = [
  [16, 52, 2.6],
  [60, 96, 2.6],
  [104, 140, 2.6],
  [148, 176, 2.6],
].map(([u0, u1, h]) => ({ u0, u1, v0: -h, v1: h }));
GARDEN_BASINS.push({ u0: 181, u1: 192, v0: -12.5, v1: 12.5, wide: true });
// Paved strips [u0, u1, v0, v1]: two promenades either side of the basins,
// the cross paths, the end plazas and the outer pavements.
export const GARDEN_PAVING = [
  [0, 178, -7.2, -2.6],
  [0, 178, 2.6, 7.2],
  [0, 180, -2.6, 2.6], // under the basins
  [0, 12, -19.4, 19.4], // entry plaza by the square
  [176, 206, -19.4, 19.4], // plaza round the wide basin
  ...G_CROSS.slice(1).map((u) => [u - 2.5, u + 2.5, -19.4, 19.4]),
  [0, 206, -19.4, -17],
  [0, 206, 17, 19.4],
];

/* Khachkar park layout. */
const K_CROSS = [62, 108, 154];
export const KHACHKAR_FOUNTAIN = { u: 26, v: 0, r: 7.5, plaza: 13.5 }; // hexagonal
export const KHACHKAR_PAVING = [
  [0, 206, -2.4, 2.4], // central walk
  [0, 206, -18.5, -16], // long parallel walks
  [0, 206, 13.5, 16],
  [0, 8, -28, 28], // Nalbandyan street edge
  ...K_CROSS.map((u) => [u - 2, u + 2, -28, 28]),
];
// Diagonals across the middle blocks, [u0, v0, u1, v1, width].
export const KHACHKAR_DIAGONALS = [
  [64, -16, 106, 13.5, 2.6],
  [64, 13.5, 106, -16, 2.6],
  [110, -16, 152, 13.5, 2.6],
  [110, 13.5, 152, -16, 2.6],
];

// Khachkars: carved stone crosses on plinths, [u, v, facing yaw in frame
// (radians, 0 = facing +v), scale]. A row along the central walk and a
// group toward the south-east end; the Old Julfa memorial group stands by
// the fountain plaza.
export const KHACHKAR_STONES = (() => {
  const out = [];
  for (let u = 70; u <= 146; u += 12) {
    if (K_CROSS.some((c) => Math.abs(c - u) < 4)) continue;
    out.push([u, 5, 0, 1], [u + 6, -5, Math.PI, 1]);
  }
  for (let k = 0; k < 9; k++) {
    const u = 166 + (k % 3) * 9,
      v = -10 + Math.floor(k / 3) * 7;
    out.push([u, v, (k % 2) * Math.PI, 0.9 + (k % 3) * 0.12]);
  }
  return out;
})();
export const OLD_JULFA = { u: 40, v: -9, yaw: Math.PI / 2 };
export const NZHDEH = { u: 196, v: -2, yaw: -Math.PI / 2 }; // statue faces up the park
export const COFFEE_HOUSE = { u: 88, v: 22, yaw: Math.PI }; // pavilion on the north edge

/* Named places (the owner's 2GIS references, corrected 14 Dec): Kolorit,
   Mini House, Vika and Grace are small standalone cafe pavilions inside the
   garden among the trees, fronts to the promenade. [u, v] in the garden
   frame; w along u, d across. */
export const GARDEN_CAFES = [
  { name: "Kolorit", u: 44, v: 14, w: 6.5, d: 4.2 },
  { name: "Mini House", u: 68, v: 14, w: 5.2, d: 3.8 },
  { name: "Vika", u: 79, v: 14, w: 5.2, d: 3.8 },
  { name: "Grace", u: 122, v: -14, w: 6, d: 4 },
];
// Drinks World is a shop in the theatre's ground floor, outside the garden.
export const THEATRE_SHOP = { name: "Drinks World", building: "Theatre named after Paronyan", toward: [-65.65, 61.8] };
/* Furniture shared with street-furniture.js. */
function gardenFurniture() {
  const benches = [],
    lamps = [];
  for (let u = 6; u < 178; u += 11) {
    if (G_CROSS.some((c) => Math.abs(c - u) < 3.5)) continue;
    for (const side of [-1, 1]) {
      const [x, z] = GARDEN.at(u, side * 7.9);
      benches.push([x, z, GARDEN.yaw(0, -side)]); // facing the basins
    }
  }
  for (let u = 23.5; u < 178; u += 22)
    for (const side of [-1, 1]) {
      const lu = u + (side > 0 ? 11 : 0);
      if (lu > 174) continue; // the wide basin plaza stays open
      const [x, z] = GARDEN.at(lu, side * 7.7);
      lamps.push([x, z, GARDEN.yaw(0, side), 0]); // arm over the promenade
    }
  return { benches, lamps };
}
function khachkarFurniture() {
  const benches = [],
    lamps = [];
  const fit = (x, z) => KHACHKAR.has(x, z, 1.2);
  for (let u = 14; u < 200; u += 13) {
    if (K_CROSS.some((c) => Math.abs(c - u) < 3)) continue;
    for (const [v, face] of [
      [-15.2, 1],
      [12.7, -1],
    ]) {
      const [x, z] = KHACHKAR.at(u, v);
      if (fit(x, z)) benches.push([x, z, KHACHKAR.yaw(0, face)]);
    }
  }
  // Benches round the fountain plaza.
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
    const r = KHACHKAR_FOUNTAIN.plaza - 1.2;
    const [x, z] = KHACHKAR.at(KHACHKAR_FOUNTAIN.u + Math.cos(a) * r, Math.sin(a) * r);
    benches.push([x, z, KHACHKAR.yaw(-Math.cos(a), -Math.sin(a))]);
  }
  for (let u = 20; u < 204; u += 24)
    for (const v of [-2.9, 2.9]) {
      const [x, z] = KHACHKAR.at(u + (v > 0 ? 12 : 0), v);
      if (fit(x, z) && Math.hypot(u - KHACHKAR_FOUNTAIN.u, v) > KHACHKAR_FOUNTAIN.plaza)
        lamps.push([x, z, KHACHKAR.yaw(0, Math.sign(v)), 0]);
    }
  return { benches, lamps };
}
const gf = gardenFurniture(),
  kf = khachkarFurniture();
export const PARK_BENCHES = [...gf.benches, ...kf.benches];
export const PARK_LAMPS = [...gf.lamps, ...kf.lamps];

/* Trees: [x, z, scale] or [x, z, scale, "fir"]. PLAYER-19 TREE, from the
   owner's photos: in the garden, tall planes stand close along both
   promenades so their crowns arch over the walks, with a second row behind
   by the carriageway, end to end (trees in paving pits round both end
   plazas) and a cluster of blue spruces in each lawn bed. In the Khachkar
   park, dense double avenues along both long walks and the outer lawns,
   behind the stones, and spruces by the memorials. */
export const PARK_TREES = (() => {
  const out = [];
  let k = 0;
  const jitter = () => Math.sin(++k * 7.31) * 0.6;
  const scale = (lo, hi) => lo + (hi - lo) * Math.abs(Math.sin(k * 3.77 + 1));
  const clearOf = (list, u, v, du, dv) => list.every(([a, b]) => Math.abs(u - a) > du || Math.abs(v - b) > dv);
  const add = (p, u, v, s, kind) => {
    const [x, z] = p.at(u, v);
    if (!p.has(x, z, 1.6)) return;
    if (out.some(([ox, oz]) => Math.hypot(ox - x, oz - z) < (kind ? 3.2 : 4.6))) return;
    out.push(kind ? [x, z, s, kind] : [x, z, s]);
  };
  /* Garden. */
  const cafes = GARDEN_CAFES.map((c) => [c.u, c.v, c.w / 2 + 3, c.d / 2 + 2.8]);
  const gardenFree = (u, v) =>
    cafes.every(([cu, cv, du, dv]) => Math.abs(u - cu) > du || Math.abs(v - cv) > dv) &&
    G_CROSS.every((c) => Math.abs(c - u) > 3.6) &&
    !GARDEN_BASINS.some((b) => u > b.u0 - 2 && u < b.u1 + 2 && v > b.v0 - 2 && v < b.v1 + 2) &&
    // The north-east entry (GARDEN_ENTRY below, declared later): pavilion,
    // lightbox and scooters keep clear.
    clearOf([[5, 12.5], [2.5, 16.8]], u, v, 4, 3) &&
    clearOf([[9, 16.6], [1.9, -16.6]], u, v, 2.5, 2);
  // Spruce clusters: one per lawn bed between cross paths, alternating sides.
  const beds = [
    [28, 1],
    [78, -1],
    [118, 1],
    [160, -1],
  ];
  for (const [u, side] of beds)
    for (const [du, dv] of [
      [0, 0],
      [3.3, 1.2],
      [-2.6, 2.2],
    ]) {
      if (gardenFree(u + du, side * (12.4 + dv))) add(GARDEN, u + du, side * (12.4 + dv), 0.85 + 0.12 * Math.abs(Math.sin(u + du)), "fir");
    }
  for (const [v, step, lo, hi, s0, s1] of [
    // The arching row by the promenades, then the outer row.
    [9.6, 6, 3, 204, 1.35, 1.6],
    [-9.6, 6, 3, 204, 1.35, 1.6],
    [15, 6.5, 3, 204, 1.15, 1.4],
    [-15, 6.5, 3, 204, 1.15, 1.4],
  ]) {
    const offset = v > 0 ? 0 : step / 2;
    for (let u = lo + offset + (Math.abs(v) > 12 ? step / 4 : 0); u <= hi; u += step) {
      const uu = u + jitter(),
        vv = v + jitter() * 0.5;
      // The two plazas keep their middles open: only the edge rows cross them.
      if ((uu < 12 || uu > 176) && Math.abs(v) < 12) continue;
      if (gardenFree(uu, vv)) add(GARDEN, uu, vv, scale(s0, s1));
    }
  }
  /* Khachkar park. */
  const stones = [...KHACHKAR_STONES.map(([u, v]) => [u, v]), [OLD_JULFA.u, OLD_JULFA.v], [NZHDEH.u, NZHDEH.v]];
  const onPaving = (u, v) => KHACHKAR_PAVING.some(([u0, u1, v0, v1]) => u > u0 - 1 && u < u1 + 1 && v > v0 - 1 && v < v1 + 1);
  const onDiagonal = (u, v) =>
    KHACHKAR_DIAGONALS.some(([u0, v0, u1, v1, w]) => {
      const du = u1 - u0,
        dv = v1 - v0,
        t = Math.max(0, Math.min(1, ((u - u0) * du + (v - v0) * dv) / (du * du + dv * dv)));
      return Math.hypot(u - u0 - du * t, v - v0 - dv * t) < w / 2 + 1.8;
    });
  const khachkarFree = (u, v, room = 2.6) =>
    !onPaving(u, v) &&
    !onDiagonal(u, v) &&
    Math.hypot(u - KHACHKAR_FOUNTAIN.u, v - KHACHKAR_FOUNTAIN.v) > KHACHKAR_FOUNTAIN.plaza + 2 &&
    clearOf(stones, u, v, room, room) &&
    clearOf([[COFFEE_HOUSE.u, COFFEE_HOUSE.v]], u, v, 8, 5.5);
  for (const [u, v] of [
    [OLD_JULFA.u - 7, OLD_JULFA.v - 5],
    [OLD_JULFA.u - 4.5, OLD_JULFA.v - 7.5],
    [OLD_JULFA.u + 6, OLD_JULFA.v - 6],
    [NZHDEH.u - 6, -10],
    [NZHDEH.u - 3, -12.5],
    [NZHDEH.u - 6, 8],
    [KHACHKAR_FOUNTAIN.u + 4, 18.5 + 3],
    [KHACHKAR_FOUNTAIN.u - 3, 22],
  ])
    if (khachkarFree(u, v, 3.5)) add(KHACHKAR, u, v, 0.9 + 0.15 * Math.abs(Math.sin(u * v)), "fir");
  for (const [v, step, s0, s1] of [
    // Double avenues framing both long walks, then the outer lawns.
    [-20.6, 6, 1.1, 1.35],
    [-13.4, 6.5, 1.15, 1.4],
    [11, 6.5, 1.15, 1.4],
    [18.6, 6, 1.1, 1.35],
    [-24.8, 7, 1.0, 1.25],
    [23.2, 7, 1.0, 1.25],
    [-8, 9, 1.05, 1.3],
    [7.5, 9, 1.05, 1.3],
  ]) {
    for (let u = 4 + (v > 0 ? step / 2 : 0); u <= 205; u += step) {
      const uu = u + jitter(),
        vv = v + jitter() * 0.4;
      if (khachkarFree(uu, vv)) add(KHACHKAR, uu, vv, scale(s0, s1));
    }
  }
  return out;
})();

/* Walks for pedestrians: polylines [[x, z], ...]. */
export const PARK_WALKS = (() => {
  const line = (p, u0, u1, v) => {
    const out = [];
    for (let u = u0; u <= u1; u += 3) out.push(p.at(u, v));
    return out;
  };
  return [
    line(GARDEN, 1, 176, -5),
    line(GARDEN, 1, 176, 5),
    line(GARDEN, 0, 204, 18.2),
    line(GARDEN, 0, 204, -18.2),
    line(KHACHKAR, 4, 204, -17.2),
    line(KHACHKAR, 4, 204, 14.7),
    line(KHACHKAR, 42, 204, 1.2),
  ];
})();

// The north-east entry, as in the owner's Yandex 2024 view west from
// 40.176933 N 44.512114 E: blue pavilion, tall advert lightbox, bins,
// paired rental scooters, cars parked at the kerb.
export const GARDEN_ENTRY = {
  pavilion: { u: 5, v: 12.5 },
  lightbox: { u: 2.5, v: 16.8 },
  scooters: [
    { u: 8.6, v: 16.6 },
    { u: 9.4, v: 16.6 },
    { u: 1.5, v: -16.6 },
    { u: 2.3, v: -16.6 },
  ],
  bins: [
    { u: 1.2, v: 9 },
    { u: 1.2, v: -9 },
  ],
  parked: [10, 16, 22, 28].map((u) => ({ u, v: 28.4 })),
};
