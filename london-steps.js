// DC36 STEPS: the stone flight at the Westminster Bridge end of the Queen's
// Walk, by County Hall (?map=london). Original geometry, after the owner's
// photograph looking north from the bridge end (review/dc36-STEPS.md).
//
// Land, the walk and the bridge deck are all y = 0 in this map, so the
// approach is a raised bastion between them:
//   bridge north footway (z 38, y 0)
//   -> short south flight up, 12 risers
//   -> viewing terrace (z 34.7..30, y 1.8), stone posts and chains on the
//      river side, lamps on the corner piers
//   -> flight A down, 6 risers -> landing (z 27.5..25, y 0.9)
//   -> flight B down, 6 risers -> Queen's Walk (z 22.5, y 0) toward the Eye.
// Sloping coping walls with posts on both sides, a centre handrail and side
// rails, corduroy tactile bands at every top and bottom, contrasting
// nosings, bronze lion-head mooring rings on the river wall below, and a
// standing crowd on the levels. It stays within x 151..164, clear of the
// river (x < 150), the Eye pier and the bridge road (z > 42).
//
// buildSteps(scene, mobile) adds it (once); stepHeight(x, z) is the added
// elevation the player stands at, 0 off the steps.
//
// Cost: one merged lit mesh (vertex colours) and one small light mesh.

import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const X0 = 151.2,
  X1 = 163.8,
  XC = (X0 + X1) / 2,
  RISE = 0.15,
  TOP = 1.8;
// Risers: south flight up northwards from z 38 (tread 0.3), flight A and B
// down northwards (tread 0.5).
const SOUTH = { from: 38, tread: 0.3, n: 12 },
  A = { from: 30, tread: 0.5, n: 6 },
  B = { from: 25, tread: 0.5, n: 6 };
const TERRACE_Z = [SOUTH.from - (SOUTH.n - 1) * SOUTH.tread, A.from]; // 34.7 .. 30
const LANDING_Z = [A.from - (A.n - 1) * A.tread, B.from]; // 27.5 .. 25
const FOOT_Z = B.from - (B.n - 1) * B.tread; // 22.5

/** Box covered by the steps (for other lanes: pedestrians, trees). */
export const STEPS_BOX = Object.freeze({ x0: X0, x1: X1, z0: FOOT_Z - 0.6, z1: SOUTH.from + 0.6 });

/** Added elevation at (x, z): the tread height on the steps, 0 elsewhere. */
export function stepHeight(x, z) {
  if (x < X0 || x > X1 || z >= SOUTH.from || z < FOOT_Z) return 0;
  if (z >= TERRACE_Z[0]) return Math.min(SOUTH.n, Math.floor((SOUTH.from - z) / SOUTH.tread) + 1) * RISE;
  if (z >= A.from) return TOP;
  if (z >= LANDING_Z[0]) return TOP - (Math.floor((A.from - z) / A.tread) + 1) * RISE;
  if (z >= B.from) return TOP - A.n * RISE;
  return TOP - A.n * RISE - (Math.floor((B.from - z) / B.tread) + 1) * RISE;
}

const lin = (hex) => {
  const c = new T.Color(hex);
  return [c.r, c.g, c.b];
};
const COL = {
  portland: lin(0xcdc6b3),
  portlandDark: lin(0xbab3a2),
  coping: lin(0xddd6c4),
  granite: lin(0x8d8a86),
  graniteDark: lin(0x6b6966),
  nosing: lin(0x3c3c3a),
  tactile: lin(0xa29a86),
  steel: lin(0x9aa0a4),
  iron: lin(0x1d2421),
  bronze: lin(0x5b6a4c),
  bronzeDark: lin(0x3b4532),
  coats: [0x2b2f3a, 0x5a2a2a, 0x1f2a22, 0x6a5a3e, 0x23252b, 0x7a3b20, 0x3a4a63, 0x444444, 0x8a7d6a, 0x2d3d4d].map(lin),
  skin: [lin(0xd9b39a), lin(0x9a6a4c), lin(0x5e3d2c), lin(0xe8c8b0)],
  hair: [lin(0x1b1410), lin(0x4a3020), lin(0x8a7050), lin(0x2a2a2a)],
  jeans: lin(0x2c3550),
  brolly: [lin(0x141414), lin(0x7a1010), lin(0x1a2f55), lin(0x2e4a2e)],
};
const LAMP = [3.0, 2.3, 1.2];

let built = null;

export function buildSteps(scene, mobile = false) {
  if (built) return built;
  let seed = 36;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const seg = (d, p) => (mobile ? p : d);
  const solid = [],
    shine = [];
  const prep = (g, col) => {
    g.deleteAttribute("uv");
    if (!g.index) {
      const n = g.attributes.position.count,
        idx = new Uint16Array(n);
      for (let i = 0; i < n; i++) idx[i] = i;
      g.setIndex(new T.BufferAttribute(idx, 1));
    }
    const n = g.attributes.position.count,
      c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set(col, i * 3);
    g.setAttribute("color", new T.BufferAttribute(c, 3));
    return g;
  };
  const M = (x, y, z, ry = 0, rx = 0, rz = 0) =>
    new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz, "YXZ")), new T.Vector3(1, 1, 1));
  const add = (g, m, col, list = solid) => {
    g.applyMatrix4(m);
    list.push(prep(g, col));
  };
  const box = (x, y, z, w, h, d, col, rx = 0) => add(new T.BoxGeometry(w, h, d), M(x, y, z, 0, rx), col);
  // A box whose bottom is at y0 and top at y1.
  const block = (x, z, w, d, y0, y1, col) => box(x, (y0 + y1) / 2, z, w, y1 - y0, d, col);
  // A slim bar from a to b (rails, chains).
  const bar = (a, b, r, col, n = 4, list = solid) => {
    const v = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
      len = v.length();
    const g = new T.CylinderGeometry(r, r, len, n, 1, true);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), v.normalize()));
    g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    list.push(prep(g, col));
  };

  // --- Treads: granite blocks from the ground, a dark nosing on each, a
  // slightly varied tone so the courses read.
  const inner0 = X0 + 0.55,
    inner1 = X1 - 0.55,
    W = inner1 - inner0;
  const tread = (z0, z1, y, last) => {
    const tone = 0.94 + rnd() * 0.1,
      col = COL.granite.map((c) => c * tone);
    block(XC, (z0 + z1) / 2, W, Math.abs(z1 - z0), 0, y, col);
    if (!last) box(XC, y + 0.005, z0 + Math.sign(z1 - z0) * 0.04, W, 0.012, 0.07, COL.nosing);
  };
  // Corduroy hazard band: ribs across the width, 0.8 m deep, at z (running
  // toward +dir).
  const corduroy = (z, y, dir) => {
    const n = seg(8, 5);
    for (let i = 0; i < n; i++) box(XC, y + 0.012, z + dir * (0.05 + (i * 0.75) / n), W, 0.024, 0.04, COL.tactile);
  };
  // South flight (up northwards).
  for (let k = 0; k < SOUTH.n - 1; k++) {
    const z0 = SOUTH.from - k * SOUTH.tread;
    tread(z0, z0 - SOUTH.tread, (k + 1) * RISE);
  }
  // Terrace slab (Portland paving), landing, flights A and B.
  block(XC, (TERRACE_Z[0] + TERRACE_Z[1]) / 2, W, TERRACE_Z[0] - TERRACE_Z[1], 0, TOP, COL.portlandDark);
  for (let k = 0; k < A.n - 1; k++) {
    const z0 = A.from - k * A.tread;
    tread(z0, z0 - A.tread, TOP - (k + 1) * RISE);
  }
  const yLand = TOP - A.n * RISE;
  block(XC, (LANDING_Z[0] + LANDING_Z[1]) / 2, W, LANDING_Z[0] - LANDING_Z[1], 0, yLand, COL.portlandDark);
  for (let k = 0; k < B.n - 1; k++) {
    const z0 = B.from - k * B.tread;
    tread(z0, z0 - B.tread, yLand - (k + 1) * RISE);
  }
  // Paving joints on terrace and landing.
  for (const [za, zb, y] of [
    [TERRACE_Z[1], TERRACE_Z[0], TOP],
    [LANDING_Z[1], LANDING_Z[0], yLand],
  ])
    for (let z = za + 1.1; z < zb - 0.3; z += 1.1) box(XC, y + 0.004, z, W, 0.008, 0.03, COL.portland);
  // Tactile bands at the top and bottom of every flight.
  corduroy(TERRACE_Z[0] - 0.05, TOP, -1); // south flight top, on the terrace
  corduroy(SOUTH.from + 0.05, 0, 1); // its foot, on the footway
  corduroy(A.from + 0.05, TOP, 1); // flight A top
  corduroy(LANDING_Z[1] + 0.05, yLand, 1); // landing, above B
  corduroy(LANDING_Z[0] - 0.05, yLand, -1); // landing, below A
  corduroy(FOOT_Z - 0.05, 0, -1); // foot of B on the walk

  // --- Coping walls: Portland ashlar, top sloping with the flights, a
  // projecting coping, and stone piers at the turns and ends.
  const profile = [
    [FOOT_Z - 0.6, 0.95],
    [FOOT_Z, 0.95],
    [B.from, yLand + 0.95],
    [LANDING_Z[0], yLand + 0.95],
    [A.from, TOP + 0.95],
    [TERRACE_Z[0], TOP + 0.95],
    [SOUTH.from, 0.95],
    [SOUTH.from + 0.6, 0.95],
  ];
  const wallShape = new T.Shape();
  wallShape.moveTo(-profile[0][0], 0);
  for (const [z, y] of profile) wallShape.lineTo(-z, y);
  wallShape.lineTo(-profile[profile.length - 1][0], 0);
  for (const [xa, side] of [
    [X0, -1],
    [X1, 1],
  ]) {
    const g = new T.ExtrudeGeometry(wallShape, { depth: 0.5, bevelEnabled: false });
    g.rotateY(Math.PI / 2);
    // The extrusion runs local z -> world x: span xa-0.25 .. xa+0.25.
    g.translate(xa - 0.25, 0, 0);
    solid.push(prep(g, COL.portland));
    // Coping along each segment, and ashlar course lines on the outer face.
    for (let i = 0; i + 1 < profile.length; i++) {
      const [za, ya] = profile[i],
        [zb, yb] = profile[i + 1];
      const len = Math.hypot(zb - za, yb - ya);
      box(xa, (ya + yb) / 2 + 0.06, (za + zb) / 2, 0.66, 0.12, len + 0.04, COL.coping, -Math.atan2(yb - ya, zb - za));
    }
    for (let y = 0.45; y < TOP + 0.9; y += 0.45)
      for (let i = 0; i + 1 < profile.length; i++) {
        const [za, ya] = profile[i],
          [zb, yb] = profile[i + 1];
        if (Math.min(ya, yb) - 0.1 < y) continue;
        box(xa + side * 0.255, y, (za + zb) / 2, 0.012, 0.025, Math.abs(zb - za), COL.portlandDark);
      }
    // Piers at both ends and the turns, with a capping stone.
    for (const [z, y] of [profile[0], profile[3], profile[4], profile[5], profile[7]]) {
      block(xa, z, 0.8, 0.8, 0, y + 0.35, COL.portland);
      block(xa, z, 0.92, 0.92, y + 0.35, y + 0.5, COL.coping);
      add(new T.ConeGeometry(0.5, 0.28, 4), M(xa, y + 0.64, z, Math.PI / 4), COL.coping);
    }
    // Steel handrail on the inner face, on brackets.
    const rx = xa - side * 0.4;
    for (let i = 1; i + 2 < profile.length; i++) {
      const [za, ya] = profile[i],
        [zb, yb] = profile[i + 1];
      bar([rx, ya - 0.05, za], [rx, yb - 0.05, zb], 0.025, COL.steel, seg(6, 4));
      for (const t of [0.2, 0.8]) bar([xa - side * 0.25, ya - 0.05 + (yb - ya) * t, za + (zb - za) * t], [rx, ya - 0.05 + (yb - ya) * t, za + (zb - za) * t], 0.015, COL.steel, 4);
    }
  }
  // Centre handrail down every flight: steel posts and a sloped rail.
  const centre = (zStart, zEnd, yStart, yEnd) => {
    const y0 = yStart + 0.95,
      y1 = yEnd + 0.95,
      n = Math.max(2, Math.round(Math.abs(zEnd - zStart) / 1.1));
    bar([XC, y0, zStart], [XC, y1, zEnd], 0.028, COL.steel, seg(6, 4));
    bar([XC, y0 - 0.45, zStart], [XC, y1 - 0.45, zEnd], 0.015, COL.steel, 4);
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        z = zStart + (zEnd - zStart) * t,
        yb = stepHeight(XC, z + Math.sign(zEnd - zStart) * 0.01);
      bar([XC, yb, z], [XC, yStart + (yEnd - yStart) * t + 0.95, z], 0.022, COL.steel, 4);
    }
  };
  centre(SOUTH.from + 0.3, TERRACE_Z[0], 0, TOP);
  centre(A.from, LANDING_Z[0], TOP, yLand);
  centre(B.from, FOOT_Z - 0.3, yLand, 0);

  // --- Terrace river side: stone posts with hanging chains, and the
  // terrace front rail where it meets the flight down.
  const postsZ = [];
  for (let z = TERRACE_Z[1] - 0.2; z <= TERRACE_Z[0] + 0.1; z += 1.6) postsZ.push(z);
  // Bollard posts stand on the coping of the west wall top.
  for (const z of postsZ) {
    block(X0, z, 0.32, 0.32, TOP + 1.07, TOP + 1.65, COL.portland);
    add(new T.SphereGeometry(0.17, seg(8, 5), seg(5, 3)), M(X0, TOP + 1.74, z), COL.coping);
  }
  const chain = (a, b, sag) => {
    const n = seg(7, 4);
    let prev = a;
    for (let i = 1; i <= n; i++) {
      const t = i / n,
        p = [a[0], a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
      bar(prev, p, 0.03, COL.iron, 3);
      prev = p;
    }
  };
  for (let i = 0; i + 1 < postsZ.length; i++) chain([X0, TOP + 1.52, postsZ[i]], [X0, TOP + 1.52, postsZ[i + 1]], 0.28);
  // Lamps on the four piers round the terrace: fluted iron columns with
  // lantern globes, like the Embankment's.
  const lamp = (x, y, z) => {
    add(new T.CylinderGeometry(0.16, 0.22, 0.4, seg(8, 6)), M(x, y + 0.2, z), COL.iron);
    add(new T.CylinderGeometry(0.07, 0.1, 2.6, seg(8, 5), 1, true), M(x, y + 1.7, z), COL.iron);
    add(new T.TorusGeometry(0.12, 0.03, 3, seg(8, 6)), M(x, y + 1.1, z, 0, Math.PI / 2), COL.bronze);
    add(new T.CylinderGeometry(0.05, 0.14, 0.25, seg(8, 5), 1, true), M(x, y + 3.05, z), COL.iron);
    add(new T.SphereGeometry(0.28, seg(10, 6), seg(7, 4)), M(x, y + 3.38, z), LAMP, shine);
    add(new T.ConeGeometry(0.16, 0.25, seg(8, 5)), M(x, y + 3.75, z), COL.iron);
  };
  for (const x of [X0, X1]) {
    lamp(x, TOP + 1.45, A.from);
    lamp(x, 1.45, FOOT_Z);
  }

  // --- Bronze lion heads with mooring rings on the terrace's river face
  // (the bank below is the river lane's stepped entry, so the rings hang on
  // the coping wall above it, facing the water).
  const lion = (z) => {
    const x = X0 - 0.25,
      y = 0.78;
    // Mane disc, head, muzzle, brow and ears, then the ring from the jaws.
    add(new T.CylinderGeometry(0.42, 0.46, 0.12, seg(12, 8)), M(x - 0.04, y, z, 0, 0, Math.PI / 2), COL.bronzeDark);
    add(new T.SphereGeometry(0.26, seg(10, 6), seg(7, 4)), M(x - 0.16, y + 0.02, z), COL.bronze);
    add(new T.BoxGeometry(0.2, 0.16, 0.22), M(x - 0.34, y - 0.08, z), COL.bronze);
    add(new T.BoxGeometry(0.1, 0.06, 0.34), M(x - 0.3, y + 0.12, z), COL.bronzeDark);
    for (const s of [-1, 1]) add(new T.SphereGeometry(0.07, 5, 3), M(x - 0.14, y + 0.24, z + s * 0.2), COL.bronzeDark);
    add(new T.TorusGeometry(0.2, 0.035, seg(5, 3), seg(14, 8)), M(x - 0.42, y - 0.34, z, Math.PI / 2), COL.bronzeDark);
  };
  for (const z of [24, 29.5, 35]) lion(z);

  // --- People standing on the levels: tourists photographing the Eye,
  // pairs on the landing, a few on the treads. Low-poly, original figures.
  const person = (x, z, yaw, opts = {}) => {
    const y = stepHeight(x, z);
    const coat = COL.coats[Math.floor(rnd() * COL.coats.length)],
      skin = COL.skin[Math.floor(rnd() * COL.skin.length)],
      hair = COL.hair[Math.floor(rnd() * COL.hair.length)],
      h = 0.92 + rnd() * 0.14,
      s = seg(6, 5);
    const P = (lx, ly, lz) => M(x + Math.cos(yaw) * lx + Math.sin(yaw) * lz, y + ly * h, z - Math.sin(yaw) * lx + Math.cos(yaw) * lz, yaw);
    for (const sx of [-0.1, 0.1]) {
      add(new T.CylinderGeometry(0.075, 0.065, 0.8, s, 1, true), P(sx, 0.42, 0), rnd() < 0.5 ? COL.jeans : COL.iron);
      add(new T.BoxGeometry(0.11, 0.08, 0.26), P(sx, 0.04, 0.05), COL.iron);
    }
    add(new T.CylinderGeometry(0.2, 0.25, 0.7, s), P(0, 1.13, 0), coat);
    add(new T.CylinderGeometry(0.17, 0.2, 0.2, s), P(0, 1.55, 0), coat);
    for (const sx of [-1, 1]) add(new T.CylinderGeometry(0.055, 0.06, 0.62, 4, 1, true), P(sx * 0.25, 1.2, opts.phone && sx > 0 ? 0.12 : 0), coat);
    add(new T.SphereGeometry(0.11, s, 4), P(0, 1.78, 0), skin);
    add(new T.SphereGeometry(0.115, s, 3, 0, Math.PI * 2, 0, Math.PI / 2), P(0, 1.8, -0.01), hair);
    if (opts.brolly) {
      add(new T.CylinderGeometry(0.012, 0.012, 0.9, 3, 1, true), P(0.2, 1.75, 0.05), COL.iron);
      add(new T.ConeGeometry(0.55, 0.22, seg(8, 6), 1, true), P(0.2, 2.25, 0.05), COL.brolly[Math.floor(rnd() * COL.brolly.length)]);
    }
    if (opts.phone) add(new T.BoxGeometry(0.08, 0.14, 0.02), P(0.25, 1.55, 0.3), COL.iron);
    if (opts.bag) add(new T.BoxGeometry(0.28, 0.32, 0.12), P(-0.3, 0.85, 0), COL.coats[Math.floor(rnd() * COL.coats.length)]);
  };
  const eyeYaw = (x, z) => Math.atan2(153 - x, -45 - z); // face the Eye
  const crowd = [
    // On the terrace by the chains, looking at the Eye and the river.
    [152.6, 31.2, "eye", { phone: true }],
    [153.4, 32.4, "eye", {}],
    [152.5, 33.6, -Math.PI / 2, { brolly: true }],
    [155.2, 31.0, "eye", { phone: true }],
    [158.8, 32.0, "eye", { bag: true }],
    [161.6, 31.4, "eye", {}],
    [162.4, 33.4, Math.PI, { brolly: true }],
    // On the landing.
    [153.6, 26.4, "eye", { phone: true }],
    [154.3, 26.0, -2.6, {}],
    [160.5, 26.6, Math.PI, { bag: true }],
    [161.4, 25.8, 0.4, { brolly: true }],
    // Going down and up the flights.
    [154.6, 28.9, Math.PI, {}],
    [159.9, 29.3, 0, { bag: true }],
    [155.8, 23.8, Math.PI, { brolly: true }],
    [160.6, 23.3, 0, {}],
    [156.4, 36.6, 0, { bag: true }],
    [160.0, 35.6, Math.PI, {}],
    // At the foot, on the walk.
    [153.2, 21.2, "eye", {}],
    [162.2, 21.0, Math.PI, { brolly: true }],
  ];
  for (const [x, z, yaw, o] of mobile ? crowd.filter((_, i) => i % 2 === 0) : crowd) person(x, z, yaw === "eye" ? eyeYaw(x, z) : yaw, o);

  // Merge into two meshes.
  const lit = new T.Mesh(mergeGeometries(solid), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.04 }));
  lit.name = "london-steps";
  lit.castShadow = !mobile;
  lit.receiveShadow = true;
  const glow = new T.Mesh(mergeGeometries(shine), new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  glow.name = "london-steps-lamps";
  for (const g of [...solid, ...shine]) g.dispose();
  const root = new T.Group();
  root.name = "london-steps-root";
  root.add(lit, glow);
  scene.add(root);
  built = { root, update() {} };
  return built;
}
