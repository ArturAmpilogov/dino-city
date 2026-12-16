import * as T from "three";
import { MAP } from "./london-physics.js";

// DC53 STYLE: wearables the dinosaur earns during a round. Visual only.
//
// Contract:
//   createDressUp(dino) -> update(state, nowSeconds), every frame alongside
//   the Santa hat's update. Everything is read from replicated state, so
//   guests dress the same from the snapshot, and the round reset (which
//   clears those fields) undresses the dinosaur:
//     state.reindeer             branching antlers and a glowing red nose
//     paris && state.foodUntil>0 a tilted beret and a curled moustache
//     london && eyeLaunch!=null  a jewelled gold crown
//     state.shades               oversized gold sunglasses
//     state.lights               strings of blinking Christmas bulbs
//   A crown or beret takes the skull, so it sets dino.userData.hatYield and
//   santa-hat.js hides its hat while it is worn. Antlers stand clear of the
//   hat, crown and beret, and the nose clears the moustache.
//
// Draws: every head piece is one merged mesh on the head bone (one draw
// call); a piece that is not worn collapses to a point in the vertex shader,
// and the mesh is hidden when nothing is worn. The lights are one mesh on
// the chest bone; its rear half follows the pelvis through one matrix, so
// the string bends with the back. Bulbs glow through per-vertex emissive,
// with no lights added to the scene. Geometry is built on the first piece
// worn, not at boot. Reduced motion: no pop, blink, sweep or glint.
//
// Test hooks (dev builds): window.__dressUp.force(name, true | false | null)
// for name in reindeer, beret, crown, shades, lights (null returns to the
// state test); window.__dressUp.info() reports what is worn.

const LOOKS = ["reindeer", "beret", "crown", "shades", "lights"];
// Head parts, the look that shows them, a pop delay and the pop centre
// (model units, which is the head mesh's own frame).
const PARTS = [
  { look: "reindeer", delay: 0, at: [0, 7.1, 3.7] }, // antlers
  { look: "reindeer", delay: 0.15, at: [0, 6.78, 6.98] }, // nose
  { look: "beret", delay: 0, at: [0.08, 7.76, 4.38] },
  { look: "beret", delay: 0.14, at: [0, 6.4, 6.96] }, // moustache
  { look: "crown", delay: 0, at: [0, 7.72, 4.42] },
  { look: "shades", delay: 0, at: [0, 7.1, 5.3] },
];
const POP = 0.7,
  DROP = 0.22,
  SWEEP = 1.4;
// Bind positions of the chest and pelvis bones (dinosaur.js).
const CHEST = new T.Vector3(0, 5.25, 0.8),
  PELVIS = new T.Vector3(0, 5.4, -1.2);

// ---------------------------------------------------------------- builder
// Per vertex: position, normal, colour, aInfo (part, glow, roughness,
// metalness) and aFx (kind, phase, pelvis weight, sweep order). Kinds:
// 0 plain, 1 blinking bulb, 2 pulsing nose, 3 sparkling jewel, 4 lens glint.
class Kit {
  constructor(weight = null) {
    this.p = [];
    this.n = [];
    this.c = [];
    this.info = [];
    this.fx = [];
    this.i = [];
    this.weight = weight;
  }
  get count() {
    return this.p.length / 3;
  }
  vert(p, n, c, o) {
    this.p.push(p.x, p.y, p.z);
    this.n.push(n.x, n.y, n.z);
    this.c.push(c.r, c.g, c.b);
    this.info.push(o.part ?? 0, o.glow ?? 0, o.rough ?? 0.7, o.metal ?? 0);
    this.fx.push(
      o.kind ?? 0,
      o.phase ?? 0,
      this.weight ? this.weight(p) : 0,
      o.order ?? 0,
    );
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(this.c, 3));
    g.setAttribute("aInfo", new T.Float32BufferAttribute(this.info, 4));
    g.setAttribute("aFx", new T.Float32BufferAttribute(this.fx, 4));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

const _p = new T.Vector3(),
  _n = new T.Vector3(),
  _c = new T.Color(),
  _nm = new T.Matrix3();
const paint = (col, p, n, t) =>
  typeof col === "function" ? col(p, n, t, _c) : _c.copy(col);

// Any three.js geometry, placed by a matrix.
function add(kit, geo, m, col, o) {
  const pos = geo.attributes.position,
    nrm = geo.attributes.normal,
    base = kit.count;
  _nm.getNormalMatrix(m);
  for (let k = 0; k < pos.count; k++) {
    _p.fromBufferAttribute(pos, k).applyMatrix4(m);
    _n.fromBufferAttribute(nrm, k).applyMatrix3(_nm).normalize();
    kit.vert(_p, _n, paint(col, _p, _n, 0), o);
  }
  if (geo.index)
    for (let k = 0; k < geo.index.count; k++)
      kit.i.push(base + geo.index.getX(k));
  else for (let k = 0; k < pos.count; k++) kit.i.push(base + k);
  geo.dispose();
}

// A tapered tube along a smooth curve through pts; r(t) is its radius.
function tube(kit, pts, r, col, o, segs = 16, sides = 7, closed = false) {
  const curve = new T.CatmullRomCurve3(pts, closed, "centripetal"),
    fr = curve.computeFrenetFrames(segs, closed),
    base = kit.count,
    p = new T.Vector3(),
    n = new T.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(closed ? t % 1 : t, p);
    const rad = r(t);
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      n.copy(fr.normals[i])
        .multiplyScalar(Math.cos(a))
        .addScaledVector(fr.binormals[i], Math.sin(a));
      const q = p.clone().addScaledVector(n, rad);
      kit.vert(q, n, paint(col, q, n, t), o);
    }
  }
  for (let i = 0; i < segs; i++)
    for (let j = 0; j < sides; j++) {
      const a = base + i * (sides + 1) + j,
        b = a + sides + 1;
      kit.i.push(a, b, a + 1, a + 1, b, b + 1);
    }
  return curve;
}

const M = (pos, euler = [0, 0, 0], scale = [1, 1, 1]) =>
  new T.Matrix4().compose(
    new T.Vector3(...pos),
    new T.Quaternion().setFromEuler(new T.Euler(...euler)),
    new T.Vector3(...scale),
  );
// A matrix that turns +y to dir and sits at pos.
const along = (pos, dir, scale = [1, 1, 1]) =>
  new T.Matrix4().compose(
    pos,
    new T.Quaternion().setFromUnitVectors(
      new T.Vector3(0, 1, 0),
      dir.clone().normalize(),
    ),
    new T.Vector3(...scale),
  );
const V = (x, y, z) => new T.Vector3(x, y, z);
const hash = (x, y, z) => {
  const s = Math.sin(x * 12.99 + y * 78.23 + z * 37.71) * 43758.55;
  return s - Math.floor(s);
};

// ------------------------------------------------------------ head pieces
// Skull landmarks used below (dinosaur.js skull field, model units): the
// cranium tops out near y 7.48 over z 4.1-4.7 and is about 0.98 wide; the
// snout's front face is near z 6.9 at y 6.4-6.8; the eyes sit at
// (+-0.81, 6.97, 4.86) gazing (+-0.5, 0.06, 0.86); the lacrimal horns stand
// at (+-0.56, 7.33, 5.02).
function antlers(kit) {
  // Ivory and gold, with a little glow so they read against the night city.
  const o = { part: 0, rough: 0.48, metal: 0.18, glow: 0.22 };
  const _tip = new T.Color(0xfff3d6);
  const tint = (p, n, t, c) =>
    c
      .set(0xd8a844)
      .lerp(_tip, Math.min(1, t * 1.3))
      .multiplyScalar(0.9 + 0.14 * hash(p.x, p.y, p.z));
  for (const s of [-1, 1]) {
    // Main beam: from behind the brow, up and out, sweeping back, then
    // forward at the top. Rooted behind a beret or crown, wide of both.
    const beam = [
      V(s * 0.76, 7.0, 3.7),
      V(s * 1.12, 7.6, 3.44),
      V(s * 1.46, 8.24, 3.36),
      V(s * 1.7, 8.9, 3.46),
      V(s * 1.78, 9.46, 3.76),
    ];
    const curve = tube(kit, beam, (t) => 0.17 * (1 - t) + 0.06, tint, o, 20, 8);
    // Knobbly burr where it leaves the skull.
    add(
      kit,
      new T.TorusGeometry(0.19, 0.07, 6, 14),
      along(
        beam[0].clone().lerp(beam[1], 0.08),
        beam[1].clone().sub(beam[0]),
      ).multiply(M([0, 0, 0], [Math.PI / 2, 0, 0])),
      _c.set(0xb88a34),
      o,
    );
    // Tines: brow tine out and forward, two up the beam, one back.
    const tines = [
      [0.1, V(s * 0.28, 0.06, 0.26), V(s * 0.58, 0.22, 0.34), 0.09],
      [0.4, V(s * 0.16, 0.44, 0.46), V(s * 0.14, 0.88, 0.66), 0.085],
      [0.64, V(s * 0.28, 0.4, 0.4), V(s * 0.34, 0.78, 0.48), 0.075],
      [0.8, V(s * 0.34, 0.3, -0.34), V(s * 0.54, 0.66, -0.42), 0.065],
    ];
    for (const [t, mid, end, r0] of tines) {
      const root = curve.getPointAt(t);
      tube(
        kit,
        [root, root.clone().add(mid), root.clone().add(end)],
        (u) => r0 * (1 - u) + 0.036,
        (p, n, u, c) => tint(p, n, 0.5 + u * 0.5, c),
        o,
        10,
        7,
      );
      add(
        kit,
        new T.SphereGeometry(0.038, 8, 5),
        M(root.clone().add(end).toArray()),
        _c.set(0xfff8e8),
        o,
      );
    }
    add(
      kit,
      new T.SphereGeometry(0.06, 8, 5),
      M(beam[4].toArray()),
      _c.set(0xfff8e8),
      o,
    );
  }
}

function nose(kit) {
  // Pushed out past the snout's front face, a little long, so the tip shows.
  add(
    kit,
    new T.SphereGeometry(0.24, 16, 12),
    M([0, 6.78, 6.98], [0, 0, 0], [1, 1, 1.22]),
    _c.set(0xff1414),
    { part: 1, glow: 1.8, rough: 0.28, kind: 2 },
  );
}

function beret(kit) {
  const o = { part: 2, rough: 0.92 };
  // Lathe profiles run bottom to top (rising y), so faces point outward.
  // Headband: a dark ribbed band that sinks into the skull at its foot.
  const band = [
    [0.62, -0.46],
    [0.7, -0.46],
    [0.72, -0.36],
    [0.72, -0.2],
    [0.7, -0.13],
  ].map(([r, y]) => new T.Vector2(r, y));
  // Crown: the soft puff out over the band and a low dome on top.
  const puff = [
    [0.7, -0.13],
    [0.84, -0.1],
    [0.98, -0.04],
    [1.06, 0.04],
    [1.04, 0.12],
    [0.92, 0.2],
    [0.68, 0.28],
    [0.38, 0.33],
    [0.001, 0.345],
  ].map(([r, y]) => new T.Vector2(r, y));
  const frame = M([0.08, 7.76, 4.38], [-0.1, 0.3, -0.3]);
  const knit = (hex, k) => (p, n, t, c) =>
    c
      .set(hex)
      .multiplyScalar(
        0.84 +
          k *
            hash(
              Math.round(p.x * 30),
              Math.round(p.y * 30),
              Math.round(p.z * 30),
            ),
      );
  add(kit, new T.LatheGeometry(band, 36), frame, knit(0x1a1014, 0.3), {
    part: 2,
    rough: 0.7,
  });
  add(kit, new T.LatheGeometry(puff, 36), frame, knit(0xd4122e, 0.3), o);
  // The little stalk on top.
  add(
    kit,
    new T.CylinderGeometry(0.035, 0.055, 0.16, 8),
    frame.clone().multiply(M([0.02, 0.41, 0], [0, 0, -0.3])),
    _c.set(0xa80c24),
    o,
  );
}

function moustache(kit) {
  // Glossy hair: near-black with warm highlights on top, so it reads on the
  // dark skin.
  const o = { part: 3, rough: 0.36 };
  const _hi = new T.Color(0x9a7650);
  const hair = (p, n, t, c) =>
    c.set(0x1c120c).lerp(_hi, 0.12 + 0.7 * Math.max(0, n.y) ** 2);
  for (const s of [-1, 1]) {
    // Along the upper lip in front of the snout, under the nose, out past
    // the cheek, then a big upward curl standing clear of the face.
    const pts = [
      V(s * 0.03, 6.38, 7.0),
      V(s * 0.3, 6.34, 6.92),
      V(s * 0.56, 6.3, 6.68),
      V(s * 0.82, 6.32, 6.38),
      V(s * 1.02, 6.44, 6.3),
      V(s * 1.2, 6.62, 6.3),
      V(s * 1.18, 6.88, 6.38),
      V(s * 1.0, 6.94, 6.44),
      V(s * 0.88, 6.8, 6.48),
      V(s * 0.94, 6.66, 6.46),
    ];
    // Thick through the lip and still plump round the curl.
    tube(
      kit,
      pts,
      (t) => 0.05 + 0.1 * Math.sin(Math.PI * (0.15 + 0.7 * t)) * (1 - 0.5 * t),
      hair,
      o,
      30,
      8,
    );
    add(
      kit,
      new T.SphereGeometry(0.075, 8, 6),
      M(pts[pts.length - 1].toArray()),
      hair,
      o,
    );
    add(kit, new T.SphereGeometry(0.1, 8, 6), M(pts[0].toArray()), hair, o);
  }
}

function crown(kit) {
  const gold = { part: 4, rough: 0.22, metal: 1 },
    frame = M([0, 7.72, 4.42], [-0.12, 0, 0.1]),
    R = 0.56,
    G = new T.Color(0xf4c24a);
  const at = (m) => frame.clone().multiply(m);
  // Gold band with a rim at top and bottom.
  const band = [
    [R - 0.03, 0],
    [R + 0.02, 0.02],
    [R + 0.02, 0.24],
    [R + 0.05, 0.27],
    [R - 0.03, 0.28],
  ].map(([r, y]) => new T.Vector2(r, y));
  add(kit, new T.LatheGeometry(band, 36), frame, G, gold);
  // Ermine trim: white fur with black tails.
  add(
    kit,
    new T.TorusGeometry(R + 0.05, 0.075, 8, 40),
    at(M([0, 0.02, 0], [Math.PI / 2, 0, 0])),
    (p, n, t, c) => {
      const a = Math.atan2(p.x, p.z - 4.42);
      return c.set(Math.sin(a * 9) > 0.93 ? 0x141414 : 0xf6f2ea);
    },
    { part: 4, rough: 0.95 },
  );
  // Red velvet cap inside.
  add(
    kit,
    new T.SphereGeometry(R - 0.04, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    at(M([0, 0.14, 0], [0, 0, 0], [1, 0.72, 1])),
    _c.set(0x8e0e2c),
    { part: 4, rough: 0.9 },
  );
  // Points round the rim, alternating crosses and fleur tips, pearls on top.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2,
      x = Math.sin(a) * (R + 0.01),
      z = Math.cos(a) * (R + 0.01),
      tall = i % 2 === 0,
      h = tall ? 0.3 : 0.2;
    add(
      kit,
      new T.ConeGeometry(0.075, h, 4),
      at(M([x, 0.28 + h / 2, z], [0, a + Math.PI / 4, 0])),
      G,
      gold,
    );
    add(
      kit,
      new T.SphereGeometry(tall ? 0.05 : 0.04, 8, 6),
      at(M([x, 0.3 + h, z])),
      _c.set(0xfff6e8),
      { part: 4, rough: 0.25, glow: 0.12 },
    );
  }
  // Two arches over the cap to an orb and cross.
  for (const r of [0, Math.PI / 2]) {
    const pts = [];
    for (let k = 0; k <= 8; k++) {
      const u = (k / 8) * Math.PI;
      pts.push(
        V(
          Math.cos(u) * R * 0.96,
          0.26 + Math.sin(u) * 0.42 - 0.08 * Math.sin(u) ** 8,
          0,
        )
          .applyAxisAngle(V(0, 1, 0), r)
          .applyMatrix4(frame),
      );
    }
    tube(kit, pts, () => 0.032, G, gold, 20, 6);
  }
  add(kit, new T.SphereGeometry(0.085, 12, 8), at(M([0, 0.74, 0])), G, gold);
  add(kit, new T.BoxGeometry(0.04, 0.2, 0.04), at(M([0, 0.9, 0])), G, gold);
  add(kit, new T.BoxGeometry(0.13, 0.04, 0.04), at(M([0, 0.93, 0])), G, gold);
  // Jewels round the band, each sparkling in turn.
  const gems = [0xe0115f, 0x2a5cff, 0x12c26a, 0xe0115f, 0x2a5cff, 0x12c26a];
  gems.forEach((col, i) => {
    const a = (i / gems.length) * Math.PI * 2,
      out = V(Math.sin(a), 0, Math.cos(a));
    add(
      kit,
      new T.OctahedronGeometry(0.075, 0),
      at(
        M(
          [out.x * (R + 0.03), 0.14, out.z * (R + 0.03)],
          [0, a, 0],
          [1, 1.3, 0.55],
        ),
      ),
      _c.set(col),
      {
        part: 4,
        rough: 0.08,
        metal: 0.3,
        glow: 0.55,
        kind: 3,
        phase: i / gems.length,
      },
    );
  });
}

function shades(kit) {
  // Gold frame: a warm glow so it reads at night, plus the travelling glint.
  const gold = { part: 5, rough: 0.18, metal: 1, glow: 0.3, kind: 4 },
    G = new T.Color(0xf4c656),
    LR = 0.4;
  const lens = (p, n, t, c) =>
    c.set(0x0c1622).lerp(_lo, Math.min(1, Math.max(0, (7.0 - p.y) * 1.4)));
  const _lo = new T.Color(0x2f4f6e);
  const inner = [],
    top = [];
  for (const s of [-1, 1]) {
    // Each lens faces the eye's gaze, held out in front of the eye mound
    // (its inner edge clears the snout and lacrimal horn).
    const gaze = V(s * 0.5, 0.06, 0.86).normalize(),
      c = V(s * 0.81, 6.97, 4.86).addScaledVector(gaze, 0.42),
      q = new T.Quaternion().setFromUnitVectors(V(0, 0, 1), gaze),
      m = new T.Matrix4().compose(c, q, V(1.2, 0.95, 1));
    add(kit, new T.RingGeometry(0.001, LR, 28, 4), m, lens, {
      part: 5,
      rough: 0.06,
      metal: 0.5,
      kind: 4,
    });
    add(kit, new T.TorusGeometry(LR, 0.07, 8, 36), m, G, gold);
    // Temple arm back along the side of the head.
    const out = V(s * LR * 1.2, 0, 0)
      .applyQuaternion(q)
      .add(c);
    tube(
      kit,
      [out, V(s * 1.22, 7.06, 4.6), V(s * 1.12, 7.0, 3.9)],
      () => 0.045,
      G,
      gold,
      8,
      6,
    );
    inner.push(
      V(-s * LR * 1.18, 0.06, 0)
        .applyQuaternion(q)
        .add(c),
    );
    top.push(
      V(-s * LR * 0.5, LR * 0.95 * 0.9, 0)
        .applyQuaternion(q)
        .add(c),
    );
  }
  // Aviator double bridge over the nasal ridge: a thick lower bar and a
  // brow bar joining the rims' tops, so the pair reads as one frame.
  tube(
    kit,
    [
      inner[0],
      V(-0.3, 7.4, 5.52),
      V(0, 7.47, 5.46),
      V(0.3, 7.4, 5.52),
      inner[1],
    ],
    () => 0.065,
    G,
    gold,
    16,
    7,
  );
  tube(
    kit,
    [top[0], V(-0.4, 7.5, 5.4), V(0, 7.54, 5.36), V(0.4, 7.5, 5.4), top[1]],
    () => 0.042,
    G,
    gold,
    16,
    6,
  );
}

// ----------------------------------------------------------------- lights
// The trunk's cross-sections from dinosaur.js: [centre y, z, half width,
// height above, depth below].
const TRUNK = [
  [5.36, -4.6, 0.8, 0.98, 1.3],
  [5.46, -2.9, 1.06, 1.1, 1.58],
  [5.5, -1.4, 1.24, 1.1, 1.82],
  [5.36, 0.1, 1.5, 1.1, 2.3],
  [5.24, 1.4, 1.42, 1.04, 2.08],
  [5.2, 2.45, 1.1, 1.0, 1.46],
  [5.68, 3.2, 0.94, 0.88, 1.04],
];
function section(z) {
  let i = 0;
  while (i < TRUNK.length - 2 && TRUNK[i + 1][1] < z) i++;
  const a = TRUNK[i],
    b = TRUNK[i + 1],
    t = Math.min(1, Math.max(0, (z - a[1]) / (b[1] - a[1]))),
    s = t * t * (3 - 2 * t);
  return a.map((v, k) => v + (b[k] - v) * s);
}
// Field parts that bulge past those sections (dinosaur.js trunk and leg
// groups): [x, y, z, rx, ry, rz], mirrored. Segments are sampled as a run
// of ellipsoids. The string is pushed out of all of them.
const BULGES = (() => {
  const out = [];
  const ell = (c, r) => {
    for (const s of [-1, 1]) out.push([s * c[0], c[1], c[2], ...r]);
  };
  const seg = (a, b, ra, rb) => {
    for (let k = 0; k <= 5; k++) {
      const t = k / 5;
      ell(
        a.map((v, i) => v + (b[i] - v) * t),
        ra.map((v, i) => v + (rb[i] - v) * t),
      );
    }
  };
  seg(
    [0.42, 4.95, -4.8],
    [0.92, 4.55, -1.9],
    [0.5, 0.55, 0.6],
    [0.55, 0.62, 0.62],
  ); // caudofemoralis
  ell([0.5, 6.5, -1.5], [0.34, 0.32, 1.3]); // iliac blade
  ell([0.72, 4.75, 1.95], [0.42, 0.55, 0.5]); // shoulder
  seg(
    [0.62, 4.95, 1.85],
    [0.92, 4.5, 2.08],
    [0.4, 0.42, 0.4],
    [0.25, 0.27, 0.27],
  ); // deltoid
  ell([0.55, 4.55, 2.25], [0.38, 0.42, 0.34]);
  ell([1.0, 4.2, 2.2], [0.24, 0.4, 0.24]); // top of the arm
  seg(
    [1.04, 5.25, -1.45],
    [1.3, 3.15, -0.52],
    [0.8, 1.08, 1.2],
    [0.52, 0.58, 0.62],
  ); // thigh
  ell([1.14, 4.35, -0.95], [0.62, 1.05, 1.0]);
  ell([1.12, 4.55, -0.6], [0.55, 0.9, 0.62]);
  ell([1.0, 5.0, -1.25], [0.7, 0.8, 1.15]);
  return out;
})();
// Inside the body, swollen by m for the fields' smooth blending.
function inBody(p, m) {
  const [cy, , w, up, down] = section(p.z),
    dy = p.y - cy,
    h = dy > 0 ? up : down;
  if ((p.x / (w + m)) ** 2 + (dy / (h + m)) ** 2 < 1) return true;
  for (const [x, y, z, rx, ry, rz] of BULGES)
    if (
      ((p.x - x) / (rx + m)) ** 2 +
        ((p.y - y) / (ry + m)) ** 2 +
        ((p.z - z) / (rz + m)) ** 2 <
      1
    )
      return true;
  return false;
}

const BULBS = [0xff2a2a, 0x2aff60, 0x3a7bff, 0xffb02a, 0xff3ad0];
function lights(kit) {
  // Behind ZB the string zigzags over the back (clear of the swinging legs
  // and seen from the camera above); from ZB forward it spirals round the
  // chest and belly. Behind z -2 the tail bone takes over, so stop short.
  const Z0 = -2.7,
    ZB = -0.3,
    Z1 = 2.55,
    TURNS = 2.5,
    SWING = 0.85,
    N = 44,
    S = 600,
    MARGIN = 0.12,
    OFF = 0.1;
  const angle = (z) =>
    z < ZB
      ? SWING * Math.sin(((z - ZB) / 0.9) * Math.PI * 2)
      : ((z - ZB) / (Z1 - ZB)) * Math.PI * 2 * TURNS;
  // Sample the path on the trunk's sections, then march each sample outward
  // until it leaves every bulge.
  const base = [],
    dirs = [],
    push = [];
  for (let k = 0; k <= S; k++) {
    const z = Z0 + ((Z1 - Z0) * k) / S,
      [cy, , w, up, down] = section(z),
      th = angle(z),
      c = Math.cos(th),
      p = V(w * Math.sin(th), cy + (c > 0 ? up : down) * c, z),
      d = V(p.x, p.y - cy, 0).normalize();
    let t = 0;
    while (t < 1.6 && inBody(p.clone().addScaledVector(d, t), MARGIN))
      t += 0.025;
    base.push(p);
    dirs.push(d);
    push.push(t);
  }
  // Smooth the push without dipping back in: a running max, then a mean.
  const R = 6,
    win = (arr, f) =>
      arr.map((_, k) => f(arr.slice(Math.max(0, k - R), k + R + 1)));
  const smooth = win(
    win(push, (a) => Math.max(...a)),
    (a) => a.reduce((s, v) => s + v, 0) / a.length,
  );
  const pts = base.map((p, k) =>
    p.clone().addScaledVector(dirs[k], smooth[k] + OFF),
  );
  // Bulbs evenly along the wire's length, the wire sagging between them.
  const len = [0];
  for (let k = 1; k <= S; k++)
    len.push(len[k - 1] + pts[k].distanceTo(pts[k - 1]));
  const L = len[S];
  const wire = pts.map((p, k) => {
    const f = ((len[k] / L) * N + 0.5) % 1;
    return p.clone().setY(p.y - 0.1 * Math.sin(Math.PI * f));
  });
  tube(kit, wire, () => 0.036, _c.set(0x2c5a30), { rough: 0.55 }, N * 7, 5);
  // Bulbs: a socket and a big glass drop pointing outward.
  const drop = [
    [0.001, 0],
    [0.05, 0.02],
    [0.075, 0.07],
    [0.08, 0.12],
    [0.06, 0.18],
    [0.025, 0.22],
    [0.001, 0.23],
  ].map(([r, y]) => new T.Vector2(r, y));
  let k = 0;
  for (let i = 0; i < N; i++) {
    const s = ((i + 0.5) / N) * L;
    while (k < S && len[k + 1] < s) k++;
    const p = pts[k],
      out = dirs[k],
      col = BULBS[i % BULBS.length];
    add(
      kit,
      new T.CylinderGeometry(0.065, 0.075, 0.13, 6),
      along(p.clone().addScaledVector(out, 0.05), out),
      _c.set(0x1e4424),
      { rough: 0.5 },
    );
    add(
      kit,
      new T.LatheGeometry(drop, 8),
      along(p.clone().addScaledVector(out, 0.1), out, [1.8, 1.8, 1.8]),
      _c.set(col),
      {
        rough: 0.2,
        glow: 3.2,
        kind: 1,
        phase: (i % 2) * 0.5 + (i % 5) * 0.07,
        order: s / L,
      },
    );
  }
}

// --------------------------------------------------------------- material
function material(u) {
  const m = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.7,
    metalness: 0,
  });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    const n = PARTS.length;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute vec4 aInfo;
attribute vec4 aFx;
uniform float uOn[${n}];
uniform vec3 uAnchor[${n}];
uniform mat4 uBlend;
uniform float uTime;
uniform float uSweep;
varying vec2 vRM;
varying vec3 vGlow;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
int part = int(aInfo.x + 0.5);
float on = uOn[part];
transformed = uAnchor[part] + (transformed - uAnchor[part]) * on;
transformed = mix(transformed, (uBlend * vec4(transformed, 1.0)).xyz, aFx.z);
vRM = aInfo.zw;
float f = 1.0;
if (aFx.x > 3.5) f = 1.0;
else if (aFx.x > 2.5) f = 0.45 + 2.2 * pow(max(0.0, sin(uTime * 2.3 + aFx.y * 6.2832)), 12.0);
else if (aFx.x > 1.5) f = 0.8 + 0.2 * sin(uTime * 3.1);
else if (aFx.x > 0.5) {
  float s = 0.5 + 0.5 * sin(uTime * 1.9 + aFx.y * 6.2832);
  f = (0.3 + 0.7 * s * s) * clamp((uSweep * 1.25 - aFx.w) * 8.0, 0.0, 1.0);
}
vGlow = color * aInfo.y * f;
if (aFx.x > 3.5) {
  float band = abs(position.x) * 0.5 + position.y - (6.6 + fract(uTime * 0.22) * 3.0);
  vGlow += vec3(0.85, 0.92, 1.0) * exp(-band * band * 60.0);
}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec2 vRM;\nvarying vec3 vGlow;",
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "float roughnessFactor = vRM.x;",
      )
      .replace(
        "#include <metalnessmap_fragment>",
        "float metalnessFactor = vRM.y;",
      )
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vGlow;",
      );
  };
  m.customProgramCacheKey = () => "dress-up-2";
  return m;
}

const uniforms = () => ({
  uOn: { value: new Array(PARTS.length).fill(0) },
  uAnchor: { value: PARTS.map((p) => new T.Vector3(...p.at)) },
  uBlend: { value: new T.Matrix4() },
  uTime: { value: 0 },
  uSweep: { value: 1 },
});

// ------------------------------------------------------------------ main
export function createDressUp(dino) {
  const head = dino?.userData?.headBone,
    bind = dino?.userData?.headBind;
  if (!head || !bind) return null;
  // head <- neck2 <- neck1 <- chest <- pelvis (dinosaur.js).
  const chest = head.parent?.parent?.parent,
    pelvis = chest?.parent;
  const hasBody = !!(chest?.isBone && pelvis?.isBone);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const forced = {},
    worn = {},
    since = {};
  for (const k of LOOKS) {
    forced[k] = null;
    worn[k] = false;
    since[k] = -1e9;
  }
  let headMesh = null,
    lightMesh = null,
    hu = null,
    lu = null,
    lastNow = 0;

  function build() {
    hu = uniforms();
    const kit = new Kit();
    antlers(kit);
    nose(kit);
    beret(kit);
    moustache(kit);
    crown(kit);
    shades(kit);
    headMesh = new T.Mesh(kit.geometry(), material(hu));
    headMesh.name = "dress-up-head";
    headMesh.position.copy(bind).negate();
    headMesh.geometry.boundingSphere.radius += 0.3;
    headMesh.castShadow = headMesh.receiveShadow = false;
    headMesh.visible = false;
    head.add(headMesh);
    if (!hasBody) return;
    lu = uniforms();
    lu.uOn.value[0] = 1;
    // Weight 1 behind the hips, 0 from the chest forward.
    const lk = new Kit((p) => {
      const t = Math.min(1, Math.max(0, (0.6 - p.z) / 2));
      return t * t * (3 - 2 * t);
    });
    lights(lk);
    lightMesh = new T.Mesh(lk.geometry(), material(lu));
    lightMesh.name = "dress-up-lights";
    lightMesh.position.copy(CHEST).negate();
    lightMesh.frustumCulled = false;
    lightMesh.castShadow = lightMesh.receiveShadow = false;
    lightMesh.visible = false;
    chest.add(lightMesh);
  }

  const wants = (state) => ({
    reindeer: !!state?.reindeer,
    beret: MAP === "paris" && (state?.foodUntil ?? 0) > 0,
    crown: MAP === "london" && state?.eyeLaunch != null,
    shades: !!state?.shades,
    lights: !!state?.lights,
  });

  // Scale of a piece: an elastic pop on, a quick shrink off.
  const scale = (on, t) => {
    if (reduced.matches) return on ? 1 : 0;
    if (on) {
      if (t <= 0) return 0;
      const u = t / POP;
      return u >= 1
        ? 1
        : Math.max(0.001, 1 - Math.exp(-6 * u) * Math.cos(13 * u));
    }
    const u = t / DROP;
    return u >= 1 ? 0 : (1 - u) * (1 - u);
  };

  const m4 = new T.Matrix4(),
    tA = new T.Matrix4(),
    tB = new T.Matrix4();

  function update(state, now) {
    lastNow = now;
    const w = wants(state);
    let any = false;
    for (const k of LOOKS) {
      const want = forced[k] ?? w[k];
      if (want !== worn[k]) {
        worn[k] = want;
        since[k] = now;
      }
      any ||= want;
    }
    dino.userData.hatYield = worn.crown || worn.beret;
    if (any && !headMesh) build();
    if (!headMesh) return;
    const time = reduced.matches ? 0 : now % 600;

    let shown = false;
    PARTS.forEach((p, i) => {
      const s = scale(
        worn[p.look],
        now - since[p.look] - (worn[p.look] ? p.delay : 0),
      );
      hu.uOn.value[i] = s;
      shown ||= s > 0;
    });
    headMesh.visible = shown;
    hu.uTime.value = time;

    if (lightMesh) {
      lightMesh.visible = worn.lights;
      if (worn.lights) {
        lu.uTime.value = time;
        lu.uSweep.value = reduced.matches
          ? 1
          : Math.min(1, (now - since.lights) / SWEEP);
        // Pelvis-rest -> lights frame: T(chest bind) * chest.local^-1 * T(-pelvis bind).
        m4.compose(chest.position, chest.quaternion, chest.scale).invert();
        tA.makeTranslation(CHEST.x, CHEST.y, CHEST.z);
        tB.makeTranslation(-PELVIS.x, -PELVIS.y, -PELVIS.z);
        lu.uBlend.value.copy(tA).multiply(m4).multiply(tB);
      }
    }
  }

  if (import.meta.env?.DEV && typeof window !== "undefined")
    window.__dressUp = {
      force: (name, on = true) => {
        if (!(name in forced)) return `unknown: use ${LOOKS.join(", ")}`;
        forced[name] = on === null ? null : !!on;
      },
      info: () => ({
        map: MAP,
        worn: { ...worn },
        forced: { ...forced },
        hatYield: !!dino.userData.hatYield,
        built: !!headMesh,
        lights: hasBody,
        triangles: headMesh
          ? (headMesh.geometry.index.count +
              (lightMesh?.geometry.index.count ?? 0)) /
            3
          : 0,
        drawCalls: (headMesh?.visible ? 1 : 0) + (lightMesh?.visible ? 1 : 0),
        at: +lastNow.toFixed(2),
      }),
    };
  return update;
}
