import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Santa's sleigh: an original cheerful Santa in a red and gold sleigh pulled
// by two reindeer, for a crew the simulation marks `santa`. It hides that
// van's own meshes while it flies and shows them again when it does not
// (reset, role change). It hovers low so the dinosaur can still overrun it.
// The sparkle (a magic snowflake shell over the dinosaur) comes only from
// state.events entries {type:"sparkle", t, x, z, tx, tz, hit}.
//
// Contract (PLAYER-18 Santa):
//   createSanta(vans, dino) -> update(state, nowSeconds), called once, then
//   every frame after the fire engine's update, also on reset.
//
// Draws per flying Santa: sleigh with Santa 1, waving arm 1, reindeer 1
// (instanced), reindeer legs 1 (instanced); in the shadow pass only a coarse
// proxy (about 150 triangles). Shared: every sparkle, trail and
// firework is one Points draw. No lights: the noses glow through the
// emissive term. Geometry is built on the first Santa, not at boot.

// Height (m) the sleigh's runners float above the road, and its bob.
const HOVER = 0.95,
  BOB = 0.16;
// The comet flies from the sleigh to the shell above the dinosaur this long.
const TRAVEL = 0.55,
  // Height of the shell above the dinosaur's feet (the head is about 12 m).
  SHELL_Y = 18;
const POOL = 1400;

// --- Geometry --------------------------------------------------------------

const finish = (color, roughness, metalness = 0, glow = 0) => ({
  color: new T.Color(color),
  roughness,
  metalness,
  glow,
});
const RED = finish(0xc8161f, 0.32, 0.15),
  DEEP_RED = finish(0x7c0e16, 0.7),
  GOLD = finish(0xe0ad3c, 0.24, 0.9),
  COAT = finish(0xd01b22, 0.78),
  FUR = finish(0xf7f5ef, 0.95),
  SKIN = finish(0xf1bf98, 0.62),
  ROSY = finish(0xe48a78, 0.55),
  DARK = finish(0x17110d, 0.4),
  BOOT = finish(0x1c1714, 0.45, 0.1),
  GLOVE = finish(0xf3f1ea, 0.85),
  SACK = finish(0x8b5a2f, 0.95),
  ROPE = finish(0xd9b25c, 0.8),
  GIFT_G = finish(0x1f8a4c, 0.5),
  GIFT_B = finish(0x2b62c9, 0.5),
  RIBBON = finish(0xf1d04b, 0.35, 0.4),
  VELVET = finish(0x1d6a3c, 0.9),
  LEATHER = finish(0x4a2914, 0.7),
  DEER = finish(0x80502e, 0.88),
  DEER_TAN = finish(0xc89f72, 0.9),
  CREAM = finish(0xeee2c8, 0.95),
  ANTLER = finish(0xd8c296, 0.7),
  HOOF = finish(0x2a1d14, 0.6),
  NOSE = finish(0xff2a1c, 0.3, 0, 1),
  HARNESS = finish(0xb3171e, 0.5),
  BELL = finish(0xf2c24a, 0.2, 0.95);

function builder() {
  const parts = [];
  const place = (mat, geometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    if (rx) geometry.rotateX(rx);
    if (ry) geometry.rotateY(ry);
    if (rz) geometry.rotateZ(rz);
    geometry.translate(x, y, z);
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    for (const name of Object.keys(g.attributes))
      if (name !== "position" && name !== "normal") g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count,
      colors = new Float32Array(n * 3),
      finishes = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      mat.color.toArray(colors, i * 3);
      finishes[i * 3] = mat.roughness;
      finishes[i * 3 + 1] = mat.metalness;
      finishes[i * 3 + 2] = mat.glow;
    }
    g.setAttribute("color", new T.BufferAttribute(colors, 3));
    g.setAttribute("finish", new T.BufferAttribute(finishes, 3));
    parts.push(g);
    return g;
  };
  const sphere = (mat, x, y, z, r, sx = 1, sy = 1, sz = 1, seg = 12) => {
    const g = new T.SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.66)));
    g.scale(sx, sy, sz);
    return place(mat, g, x, y, z);
  };
  const box = (mat, x, y, z, w, h, d, r = 0, rx = 0, ry = 0, rz = 0) =>
    place(
      mat,
      r > 0
        ? new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2, h / 2, d / 2))
        : new T.BoxGeometry(w, h, d),
      x,
      y,
      z,
      rx,
      ry,
      rz,
    );
  const _a = new T.Vector3(),
    _b = new T.Vector3(),
    _q = new T.Quaternion(),
    up = new T.Vector3(0, 1, 0);
  // A tapered cylinder from a to b.
  const limb = (mat, a, b, r0, r1 = r0, seg = 8) => {
    _a.set(...a);
    _b.set(...b);
    const len = _a.distanceTo(_b);
    const g = new T.CylinderGeometry(r1, r0, len, seg, 1);
    g.translate(0, len / 2, 0);
    _q.setFromUnitVectors(up, _b.clone().sub(_a).normalize());
    g.applyQuaternion(_q);
    return place(mat, g, _a.x, _a.y, _a.z);
  };
  const torus = (mat, x, y, z, R, r, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1) => {
    const g = new T.TorusGeometry(R, r, 6, 20);
    g.scale(sx, sy, 1);
    return place(mat, g, x, y, z, rx, ry, rz);
  };
  const tube = (mat, points, r, seg = 24, rs = 6) =>
    place(
      mat,
      new T.TubeGeometry(
        new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p))),
        seg,
        r,
        rs,
        false,
      ),
    );
  const cone = (mat, x, y, z, r, h, rx = 0, ry = 0, rz = 0, seg = 10) =>
    place(mat, new T.ConeGeometry(r, h, seg), x, y, z, rx, ry, rz);
  const done = () => {
    const g = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    g.computeBoundingSphere();
    return g;
  };
  return { place, sphere, box, limb, torus, tube, cone, done };
}

// The sleigh and Santa (less the waving arm), +z forward, runners at y 0.
function buildSleigh() {
  const b = builder();
  // Side panels: a sleigh's swan-neck silhouette, extruded thin.
  const s = new T.Shape();
  s.moveTo(-2.3, 0.5);
  s.lineTo(0.55, 0.5);
  s.bezierCurveTo(1.05, 0.52, 1.2, 0.8, 1.22, 1.15);
  s.bezierCurveTo(1.25, 1.5, 1.05, 1.66, 0.88, 1.52);
  s.bezierCurveTo(0.75, 1.4, 0.82, 1.24, 0.95, 1.26);
  s.bezierCurveTo(0.8, 1.05, 0.5, 1.0, 0.25, 1.02);
  s.lineTo(-1.2, 1.02);
  s.bezierCurveTo(-1.7, 1.04, -2.0, 1.25, -2.1, 1.75);
  s.bezierCurveTo(-2.15, 2.05, -2.45, 2.12, -2.58, 1.95);
  s.bezierCurveTo(-2.68, 1.8, -2.55, 1.66, -2.42, 1.74);
  s.bezierCurveTo(-2.45, 1.3, -2.4, 0.8, -2.3, 0.5);
  for (const side of [-1, 1]) {
    const g = new T.ExtrudeGeometry(s, {
      depth: 0.1,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 1,
      curveSegments: 10,
    });
    g.translate(0, 0, -0.05);
    g.rotateY(-Math.PI / 2);
    b.place(RED, g, side * 0.74);
    // Gold scroll along the top edge.
    b.tube(
      GOLD,
      [
        [side * 0.8, 0.98, -1.2],
        [side * 0.8, 1.0, 0.25],
        [side * 0.8, 1.12, 0.78],
        [side * 0.8, 1.38, 1.15],
        [side * 0.8, 1.56, 0.95],
        [side * 0.8, 1.32, 0.86],
      ],
      0.035,
      28,
    );
    b.tube(
      GOLD,
      [
        [side * 0.8, 1.0, -1.2],
        [side * 0.8, 1.3, -1.95],
        [side * 0.8, 1.95, -2.2],
        [side * 0.8, 2.02, -2.5],
        [side * 0.8, 1.78, -2.5],
      ],
      0.035,
      20,
    );
    // A gold star medallion on each flank.
    b.place(GOLD, new T.CylinderGeometry(0.17, 0.17, 0.04, 5), side * 0.81, 0.78, -0.6, 0, 0, Math.PI / 2);
    // Runners with the front curl, and their struts.
    b.tube(
      GOLD,
      [
        [side * 0.6, 0.04, -2.75],
        [side * 0.6, 0.02, -1.2],
        [side * 0.6, 0.03, 0.9],
        [side * 0.6, 0.2, 1.65],
        [side * 0.6, 0.62, 1.86],
        [side * 0.6, 0.78, 1.6],
        [side * 0.6, 0.62, 1.45],
      ],
      0.055,
      32,
    );
    for (const z of [-2.0, -0.7, 0.55]) b.limb(GOLD, [side * 0.6, 0.03, z], [side * 0.66, 0.52, z], 0.035);
  }
  // Floor, dash, backrest and cushions between the panels.
  b.box(DEEP_RED, 0, 0.6, -0.85, 1.44, 0.16, 2.9, 0.05);
  b.box(RED, 0, 0.95, 0.72, 1.44, 0.75, 0.12, 0.04, -0.25);
  b.box(RED, 0, 1.35, -2.3, 1.44, 1.45, 0.14, 0.05, 0.12);
  b.box(VELVET, 0, 0.82, -0.75, 1.36, 0.3, 0.95, 0.12);
  b.box(VELVET, 0, 1.28, -1.25, 1.36, 0.75, 0.18, 0.08, 0.22);
  b.torus(GOLD, 0, 1.33, 0.8, 0.12, 0.025, -0.25);

  // Santa, sitting on the front cushion.
  const z0 = -0.75;
  b.sphere(COAT, 0, 1.5, z0, 0.5, 1.05, 1.08, 0.9, 16);
  b.torus(FUR, 0, 1.08, z0 + 0.02, 0.47, 0.085, Math.PI / 2, 0, 0, 1.06, 0.92);
  b.box(FUR, 0, 1.5, z0 + 0.44, 0.15, 0.66, 0.08, 0.03, -0.2);
  b.place(DARK, new T.CylinderGeometry(0.515, 0.515, 0.13, 18).scale(1.04, 1, 0.9), 0, 1.3, z0);
  b.box(GOLD, 0, 1.3, z0 + 0.46, 0.24, 0.18, 0.05, 0.02);
  b.box(DARK, 0, 1.3, z0 + 0.485, 0.12, 0.08, 0.02);
  // Shoulders and the reins arm (Santa's right, -x).
  b.sphere(COAT, -0.4, 1.78, z0 + 0.02, 0.2);
  b.sphere(COAT, 0.4, 1.78, z0 + 0.02, 0.2);
  b.limb(COAT, [-0.42, 1.76, z0], [-0.5, 1.4, z0 + 0.32], 0.15, 0.13);
  b.limb(COAT, [-0.5, 1.4, z0 + 0.32], [-0.3, 1.42, z0 + 0.78], 0.13, 0.11);
  b.torus(FUR, -0.32, 1.42, z0 + 0.74, 0.11, 0.045, 0, Math.PI / 2 - 0.4);
  b.sphere(GLOVE, -0.28, 1.42, z0 + 0.86, 0.1);
  // Legs to the dash, boots with fur cuffs.
  for (const sx of [-0.22, 0.22]) {
    b.limb(COAT, [sx, 1.08, z0 + 0.05], [sx, 1.1, z0 + 0.7], 0.18, 0.15);
    b.limb(COAT, [sx, 1.1, z0 + 0.7], [sx, 0.85, z0 + 0.95], 0.14, 0.13);
    b.torus(FUR, sx, 0.86, z0 + 0.96, 0.14, 0.05, Math.PI / 2);
    b.box(BOOT, sx, 0.74, z0 + 1.08, 0.24, 0.2, 0.42, 0.08);
  }
  // Head: face, white beard and moustache, rosy cheeks and nose, hat.
  const hy = 2.18,
    hz = z0 + 0.06;
  b.sphere(SKIN, 0, hy, hz, 0.27, 1, 1.05, 1, 16);
  b.sphere(FUR, 0, hy - 0.2, hz + 0.1, 0.3, 1.05, 1.15, 0.82, 14);
  b.cone(FUR, 0, hy - 0.5, hz + 0.16, 0.26, 0.42, Math.PI + 0.3, 0, 0);
  b.sphere(FUR, 0, hy + 0.03, hz - 0.06, 0.285, 1.04, 0.85, 0.95, 14);
  for (const sx of [-1, 1]) {
    b.sphere(FUR, sx * 0.1, hy - 0.06, hz + 0.25, 0.09, 1.5, 0.7, 0.8, 10);
    b.sphere(ROSY, sx * 0.15, hy + 0.02, hz + 0.2, 0.075, 1, 0.8, 0.6, 10);
    b.sphere(DARK, sx * 0.095, hy + 0.1, hz + 0.235, 0.036, 1, 1.15, 0.7, 8);
    b.box(FUR, sx * 0.1, hy + 0.17, hz + 0.22, 0.12, 0.04, 0.04, 0.015, 0, 0, sx * -0.2);
  }
  b.sphere(ROSY, 0, hy + 0.02, hz + 0.28, 0.065, 1, 0.9, 1, 10);
  b.torus(FUR, 0, hy + 0.2, hz, 0.27, 0.085, Math.PI / 2, 0, 0);
  b.tube(
    COAT,
    [
      [0, hy + 0.24, hz],
      [0.05, hy + 0.5, hz - 0.06],
      [0.22, hy + 0.66, hz - 0.18],
      [0.4, hy + 0.56, hz - 0.3],
    ],
    0.05,
    12,
    10,
  );
  b.cone(COAT, 0, hy + 0.4, hz - 0.02, 0.25, 0.4, -0.15, 0, -0.25, 14);
  b.sphere(FUR, 0.42, hy + 0.52, hz - 0.32, 0.11, 1, 1, 1, 10);

  // The gift sack behind Santa, with presents peeking out.
  b.sphere(SACK, 0.05, 1.5, -1.72, 0.58, 1.05, 1.1, 0.75, 14);
  b.limb(SACK, [0.05, 2.0, -1.74], [0.08, 2.22, -1.76], 0.22, 0.17);
  b.torus(ROPE, 0.06, 2.06, -1.75, 0.2, 0.035, Math.PI / 2);
  b.box(GIFT_G, -0.12, 2.32, -1.72, 0.32, 0.3, 0.3, 0.02, 0.2, 0.4, 0.15);
  b.box(RIBBON, -0.12, 2.32, -1.72, 0.34, 0.06, 0.32, 0, 0.2, 0.4, 0.15);
  b.box(GIFT_B, 0.24, 2.27, -1.8, 0.26, 0.26, 0.26, 0.02, -0.15, -0.3, -0.25);
  b.box(RIBBON, 0.24, 2.27, -1.8, 0.06, 0.28, 0.28, 0, -0.15, -0.3, -0.25);
  b.box(GIFT_G, 0.55, 0.9, -1.75, 0.34, 0.34, 0.34, 0.03, 0, 0.5);
  b.box(RIBBON, 0.55, 0.9, -1.75, 0.36, 0.07, 0.36, 0, 0, 0.5);

  // Reins from Santa's hand to each reindeer, traces from the dash.
  for (const sx of [-1, 1]) {
    b.tube(
      LEATHER,
      [
        [-0.28, 1.42, z0 + 0.88],
        [sx * 0.3, 1.36, 1.3],
        [sx * 0.55, 1.42, 2.25],
        [sx * 0.6, 1.62, 3.4],
      ],
      0.022,
      18,
      4,
    );
    b.tube(
      LEATHER,
      [
        [sx * 0.62, 0.8, 0.95],
        [sx * 0.62, 1.0, 1.6],
        [sx * 0.62, 1.22, 2.35],
      ],
      0.03,
      10,
      4,
    );
  }
  return b.done();
}

// The waving arm (Santa's left, +x), from the shoulder joint, raised along +y.
function buildArm() {
  const b = builder();
  b.limb(COAT, [0, 0, 0], [0.12, 0.42, 0.04], 0.15, 0.13);
  b.limb(COAT, [0.12, 0.42, 0.04], [0.1, 0.8, 0.12], 0.13, 0.11);
  b.torus(FUR, 0.1, 0.78, 0.12, 0.11, 0.045, Math.PI / 2);
  b.sphere(GLOVE, 0.1, 0.9, 0.14, 0.11, 0.9, 1.15, 0.7);
  b.sphere(GLOVE, 0.02, 0.88, 0.16, 0.05);
  return b.done();
}

// One reindeer without its legs, origin at the body's centre, +z forward.
function buildReindeer() {
  const b = builder();
  b.sphere(DEER, 0, 0, 0, 0.5, 0.72, 0.8, 1.5, 16);
  b.sphere(DEER_TAN, 0, -0.14, 0.05, 0.47, 0.62, 0.6, 1.3, 12);
  b.sphere(CREAM, 0, 0.0, 0.62, 0.27, 1, 1.15, 0.8);
  b.sphere(CREAM, 0, 0.24, -0.74, 0.12, 1, 1.3, 0.8, 8);
  b.limb(DEER, [0, 0.15, 0.5], [0, 0.78, 0.92], 0.22, 0.15, 10);
  b.sphere(DEER, 0, 0.92, 1.04, 0.22, 0.88, 0.85, 1.3, 14);
  b.sphere(DEER_TAN, 0, 0.84, 1.3, 0.14, 1, 0.9, 1.1, 10);
  b.sphere(NOSE, 0, 0.87, 1.44, 0.085, 1, 0.95, 1, 12);
  for (const sx of [-1, 1]) {
    b.sphere(DARK, sx * 0.13, 1.0, 1.16, 0.04, 1, 1, 0.8, 8);
    b.cone(DEER, sx * 0.19, 1.08, 0.92, 0.06, 0.2, 0.2, 0, sx * -1.1, 8);
    // Antlers: a curving beam with three tines.
    const s = (x, y, z) => [sx * x, y, z];
    b.tube(ANTLER, [s(0.08, 1.1, 0.98), s(0.2, 1.36, 0.92), s(0.34, 1.6, 0.78), s(0.42, 1.8, 0.62)], 0.032, 10, 5);
    b.limb(ANTLER, s(0.18, 1.32, 0.93), s(0.16, 1.52, 1.1), 0.026, 0.015, 5);
    b.limb(ANTLER, s(0.3, 1.54, 0.82), s(0.3, 1.78, 0.96), 0.024, 0.013, 5);
    b.limb(ANTLER, s(0.38, 1.7, 0.7), s(0.54, 1.86, 0.7), 0.022, 0.012, 5);
  }
  // Harness: red collar with gold bells, a body strap with a gold buckle.
  b.torus(HARNESS, 0, 0.48, 0.7, 0.24, 0.05, -0.55, 0, 0, 1, 1.1);
  for (const sx of [-0.14, 0, 0.14]) b.sphere(BELL, sx, 0.33, 0.86, 0.055, 1, 1, 1, 8);
  b.torus(HARNESS, 0, 0, 0.32, 0.5, 0.045, 0, 0, 0, 0.74, 0.82);
  b.box(GOLD, 0, 0.4, 0.32, 0.12, 0.1, 0.06, 0.02);
  return b.done();
}

// One leg from its hip (origin), hanging down -y.
function buildLeg() {
  const b = builder();
  b.limb(DEER, [0, 0.05, 0], [0, -0.48, 0.06], 0.12, 0.08, 8);
  b.limb(DEER, [0, -0.48, 0.06], [0, -0.92, 0], 0.065, 0.055, 6);
  b.place(HOOF, new T.CylinderGeometry(0.06, 0.075, 0.1, 8), 0, -0.97, 0.01);
  return b.done();
}

// A coarse silhouette of the whole rig for the shadow pass only (about 150
// triangles instead of the 17k of the drawn rig). Like the van's shadow
// prism, the colour pass draws nothing (an empty range issues no call).
function buildShadowProxy() {
  const parts = [];
  const add = (g, x, y, z, rx = 0) => {
    if (rx) g.rotateX(rx);
    g.translate(x, y, z);
    const n = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(n.attributes)) if (k !== "position") n.deleteAttribute(k);
    parts.push(n);
  };
  add(new T.BoxGeometry(1.5, 0.55, 3.0), 0, 0.78, -0.85);
  add(new T.BoxGeometry(1.5, 1.2, 0.2), 0, 1.35, -2.3);
  add(new T.BoxGeometry(1.3, 0.12, 4.6), 0, 0.06, -0.45);
  add(new T.SphereGeometry(0.55, 7, 5), 0, 1.6, -0.7);
  add(new T.SphereGeometry(0.3, 6, 4), 0, 2.2, -0.7);
  add(new T.SphereGeometry(0.55, 7, 5), 0.05, 1.55, -1.72);
  for (const [x, y, z] of [
    [-0.58, 1.38, 3.05],
    [0.58, 1.38, 3.05],
  ]) {
    add(new T.BoxGeometry(0.66, 0.7, 1.4), x, y, z);
    add(new T.BoxGeometry(0.26, 0.75, 0.3), x, y + 0.55, z + 0.75, -0.6);
    add(new T.BoxGeometry(0.28, 0.3, 0.55), x, y + 0.92, z + 1.1);
    add(new T.BoxGeometry(0.6, 0.5, 0.05), x, y + 1.5, z + 0.8);
    add(new T.BoxGeometry(0.5, 0.9, 1.3), x, y - 0.75, z, 0);
  }
  const g = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  g.computeBoundingSphere();
  return g;
}
class ShadowOnly extends T.Mesh {
  onBeforeRender(renderer, scene, camera, geometry) {
    // Start past the end: the renderer skips the draw (no call at all).
    geometry.setDrawRange(geometry.attributes.position.count + 1, 0);
  }
  onBeforeShadow(renderer, object, camera, shadowCamera, geometry) {
    geometry.setDrawRange(0, Infinity);
  }
}

function santaMaterial(glow) {
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGlow = glow;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 finish;\nvarying vec3 vFinish;")
      .replace("#include <color_vertex>", "#include <color_vertex>\n  vFinish = finish;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFinish;\nuniform float uGlow;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vFinish.x;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vFinish.y;")
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\n  if (vFinish.z > 0.5) totalEmissiveRadiance += vColor.rgb * (1.2 + 2.6 * uGlow);",
      );
  };
  material.customProgramCacheKey = () => "santa-1";
  return material;
}

// --- Sparkles: trail, comet and fireworks in one Points draw ---------------

const SPARK_VERT = /* glsl */ `
attribute vec3 tint;
attribute vec2 look; // size (m), kind (0 glint, 1 snowflake)
attribute float alpha;
attribute float spin;
varying vec3 vTint;
varying float vAlpha, vKind, vSpin;
uniform float uHalfH;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(look.x * projectionMatrix[1][1] * uHalfH / max(0.5, -mv.z), 0.0, 110.0);
  vTint = tint;
  vAlpha = alpha;
  vKind = look.y;
  vSpin = spin;
}`;
const SPARK_FRAG = /* glsl */ `
varying vec3 vTint;
varying float vAlpha, vKind, vSpin;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float c = cos(vSpin), s = sin(vSpin);
  p = mat2(c, -s, s, c) * p;
  float r = length(p);
  if (r > 1.0 || vAlpha <= 0.0) discard;
  float a;
  if (vKind > 0.5) {
    // Six arms with side branches, and a bright core.
    float ang = atan(p.y, p.x);
    float k = abs(sin(3.0 * ang));
    float arm = 1.0 - smoothstep(0.0, 0.11, k * r);
    float fold = abs(fract(r * 3.2) - 0.5);
    float twig = (1.0 - smoothstep(0.0, 0.08, abs(sin(3.0 * ang + 0.9) * r - 0.0) * fold)) * step(0.3, r);
    a = max(arm, 0.6 * twig) * (1.0 - smoothstep(0.75, 1.0, r));
    a = max(a, 1.0 - smoothstep(0.0, 0.28, r));
  } else {
    float cross = (1.0 - smoothstep(0.0, 0.09, abs(p.x))) + (1.0 - smoothstep(0.0, 0.09, abs(p.y)));
    a = max(1.0 - smoothstep(0.0, 0.45, r), 0.7 * cross * (1.0 - r));
  }
  vec3 col = mix(vTint, vec3(1.0), (1.0 - smoothstep(0.0, 0.22, r)) * 0.45);
  gl_FragColor = vec4(col * 1.6, a * vAlpha);
}`;

const PALETTE = [0xff3048, 0x2fe07a, 0xffd23f, 0x6fd3ff, 0xff5ad8, 0xffffff, 0xb69cff, 0xff8a2a].map(
  (c) => new T.Color(c),
);
const ICE = new T.Color(0xcfeeff),
  WHITE = new T.Color(0xffffff),
  GOLDEN = new T.Color(0xffd77a);

function sparkles() {
  const pos = new Float32Array(POOL * 3),
    vel = new Float32Array(POOL * 3),
    tint = new Float32Array(POOL * 3),
    look = new Float32Array(POOL * 2),
    alpha = new Float32Array(POOL),
    spin = new Float32Array(POOL),
    life = new Float32Array(POOL),
    age = new Float32Array(POOL),
    drag = new Float32Array(POOL),
    grav = new Float32Array(POOL),
    size = new Float32Array(POOL),
    twinkle = new Float32Array(POOL),
    sway = new Float32Array(POOL);
  const geometry = new T.BufferGeometry();
  const attr = (name, array, n) => {
    const a = new T.BufferAttribute(array, n);
    a.setUsage(T.DynamicDrawUsage);
    geometry.setAttribute(name, a);
    return a;
  };
  const aPos = attr("position", pos, 3),
    aTint = attr("tint", tint, 3),
    aLook = attr("look", look, 2),
    aAlpha = attr("alpha", alpha, 1),
    aSpin = attr("spin", spin, 1);
  const uniforms = { uHalfH: { value: 400 } };
  const points = new T.Points(
    geometry,
    new T.ShaderMaterial({
      uniforms,
      vertexShader: SPARK_VERT,
      fragmentShader: SPARK_FRAG,
      transparent: true,
      depthWrite: false,
    }),
  );
  points.name = "santa-sparkles";
  points.frustumCulled = false;
  points.renderOrder = 4;
  const _size = new T.Vector2();
  points.onBeforeRender = (renderer) => {
    renderer.getDrawingBufferSize(_size);
    uniforms.uHalfH.value = _size.y / 2;
  };
  let next = 0,
    alive = 0;
  let seed = 0x5a17;
  const rand = () => ((seed = (seed * 16807) % 2147483647) & 0xffff) / 0x10000;
  function emit(x, y, z, vx, vy, vz, o) {
    const i = next;
    next = (next + 1) % POOL;
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = z;
    vel[i * 3] = vx;
    vel[i * 3 + 1] = vy;
    vel[i * 3 + 2] = vz;
    o.color.toArray(tint, i * 3);
    size[i] = o.size;
    look[i * 2 + 1] = o.kind ?? 0;
    life[i] = o.life;
    age[i] = 0;
    drag[i] = o.drag ?? 1;
    grav[i] = o.grav ?? -1;
    twinkle[i] = o.twinkle ?? 0;
    sway[i] = o.sway ?? 0;
    spin[i] = rand() * 6.28;
  }
  function step(dt) {
    alive = 0;
    for (let i = 0; i < POOL; i++) {
      if (age[i] >= life[i]) {
        if (alpha[i] !== 0) {
          alpha[i] = 0;
          look[i * 2] = 0;
        }
        continue;
      }
      alive++;
      age[i] += dt;
      const k = Math.exp(-drag[i] * dt);
      vel[i * 3] *= k;
      vel[i * 3 + 1] = vel[i * 3 + 1] * k + grav[i] * dt;
      vel[i * 3 + 2] *= k;
      const sw = sway[i] ? sway[i] * Math.sin(age[i] * 2.3 + i) * dt : 0;
      pos[i * 3] += vel[i * 3] * dt + sw;
      pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += vel[i * 3 + 2] * dt + sw * 0.7;
      const u = age[i] / life[i];
      const fade = Math.min(1, age[i] / 0.06) * (1 - u * u * u);
      const tw = twinkle[i] ? 0.55 + 0.45 * Math.sin(age[i] * 23 + i * 1.7) : 1;
      alpha[i] = Math.max(0, fade * tw);
      look[i * 2] = size[i] * (0.6 + 0.4 * (1 - u));
      spin[i] += dt * (look[i * 2 + 1] > 0.5 ? 0.8 : 0);
    }
    aPos.needsUpdate = aTint.needsUpdate = aLook.needsUpdate = aAlpha.needsUpdate = aSpin.needsUpdate = true;
  }
  function clear() {
    life.fill(0);
    age.fill(1);
    alpha.fill(0);
    look.fill(0);
  }
  clear();
  return { points, emit, step, clear, rand, alive: () => alive };
}

// --- Runtime -----------------------------------------------------------------

export function createSanta(vans, dino) {
  const glow = { value: 0 };
  let material = null,
    sleighGeometry = null,
    armGeometry = null,
    deerGeometry = null,
    legGeometry = null,
    proxyGeometry = null,
    proxyMaterial = null;
  function geometries() {
    if (sleighGeometry) return;
    material = santaMaterial(glow);
    sleighGeometry = buildSleigh();
    armGeometry = buildArm();
    deerGeometry = buildReindeer();
    legGeometry = buildLeg();
    proxyGeometry = buildShadowProxy();
    proxyMaterial = new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  }
  const rigs = vans.map(() => null);
  const _m = new T.Matrix4(),
    _r = new T.Matrix4(),
    _t = new T.Matrix4(),
    _v = new T.Vector3(),
    _w = new T.Vector3();
  // Reindeer centres in the rig, and each leg's hip on a reindeer.
  const DEER_AT = [
    [-0.58, 1.38, 3.05],
    [0.58, 1.38, 3.05],
  ];
  const HIPS = [
    [-0.2, -0.25, 0.48, 0],
    [0.2, -0.25, 0.48, 0.35],
    [-0.2, -0.22, -0.5, Math.PI],
    [0.2, -0.22, -0.5, Math.PI + 0.35],
  ];
  function rigFor(i) {
    if (rigs[i]) return rigs[i];
    geometries();
    const group = new T.Group(),
      lift = new T.Group(),
      sleigh = new T.Mesh(sleighGeometry, material),
      arm = new T.Mesh(armGeometry, material),
      deer = new T.InstancedMesh(deerGeometry, material, 2),
      legs = new T.InstancedMesh(legGeometry, material, 8);
    group.name = "santa-sleigh";
    // The detailed rig casts no shadow: the proxy stands in for it.
    const shadow = new ShadowOnly(proxyGeometry, proxyMaterial);
    shadow.castShadow = true;
    shadow.name = "santa-shadow";
    sleigh.receiveShadow = true;
    deer.frustumCulled = legs.frustumCulled = false;
    deer.instanceMatrix.setUsage(T.DynamicDrawUsage);
    legs.instanceMatrix.setUsage(T.DynamicDrawUsage);
    arm.position.set(0.42, 1.8, -0.73);
    lift.add(sleigh, arm, deer, legs, shadow);
    group.add(lift);
    return (rigs[i] = {
      group,
      lift,
      arm,
      deer,
      legs,
      hidden: null,
      on: false,
      gallop: i * 1.3,
      speed: 0,
      yawRate: 0,
      bank: 0,
      pitch: 0,
      lastX: null,
      lastZ: 0,
      lastYaw: 0,
      cast: -9,
      trail: 0,
    });
  }
  function setSanta(i, on) {
    const van = vans[i];
    if (!van) return;
    if (!on && !rigs[i]) return;
    const r = rigFor(i);
    if (r.on === on) {
      // Something else (the fire engine) may have moved our group: keep it off.
      if (!on && r.group.parent) r.group.removeFromParent();
      return;
    }
    r.on = on;
    if (on) {
      // Hide the van's own meshes; show them again when Santa leaves.
      r.hidden = van.children.filter((c) => c !== r.group && c.visible);
      for (const c of r.hidden) c.visible = false;
      van.add(r.group);
      r.lastX = null;
    } else {
      r.group.removeFromParent();
      if (r.hidden) for (const c of r.hidden) c.visible = true;
      r.hidden = null;
    }
  }

  const fx = sparkles();
  const seen = new Map();
  const bursts = [];
  let attached = false,
    last = null,
    lastClock = 0,
    lastRound;
  const S = new T.Vector3(),
    E = new T.Vector3();

  function burstAt(x, y, z, scale) {
    const n = Math.round(150 * scale);
    for (let k = 0; k < n; k++) {
      // A sphere of snowflakes, coloured in bands like a real shell.
      const u = fx.rand() * 2 - 1,
        th = fx.rand() * 6.283,
        q = Math.sqrt(1 - u * u),
        sp = (8.5 + 3 * fx.rand()) * scale;
      fx.emit(x, y, z, q * Math.cos(th) * sp, u * sp + 1, q * Math.sin(th) * sp, {
        color: PALETTE[(k + Math.floor(th * 1.3)) % PALETTE.length],
        size: 1.8 + 0.9 * fx.rand(),
        kind: 1,
        life: 1.8 + 0.8 * fx.rand(),
        drag: 1.7,
        grav: -1.4,
        twinkle: 1,
      });
    }
    for (let k = 0; k < Math.round(70 * scale); k++) {
      const u = fx.rand() * 2 - 1,
        th = fx.rand() * 6.283,
        q = Math.sqrt(1 - u * u),
        sp = (3 + 9 * fx.rand()) * scale;
      fx.emit(x, y, z, q * Math.cos(th) * sp, u * sp, q * Math.sin(th) * sp, {
        color: fx.rand() < 0.5 ? WHITE : GOLDEN,
        size: 0.7,
        kind: 0,
        life: 1.0 + 0.6 * fx.rand(),
        drag: 2.2,
        grav: -2,
        twinkle: 1,
      });
    }
    // A flat ring of ice-blue flakes: a giant snowflake outline.
    for (let k = 0; k < 36; k++) {
      const th = (k / 36) * 6.283,
        sp = 9 * scale * (k % 6 === 0 ? 1.35 : 1);
      fx.emit(x, y, z, Math.cos(th) * sp, 0.4, Math.sin(th) * sp, {
        color: ICE,
        size: 1.4,
        kind: 1,
        life: 1.9,
        drag: 1.5,
        grav: -0.8,
      });
    }
  }

  return function update(state, seconds) {
    if (!attached) {
      const scene = vans[0]?.parent ?? dino.parent;
      if (scene) {
        scene.add(fx.points);
        attached = true;
      }
    }
    const raw = last === null ? 0 : Math.max(0, seconds - last);
    last = seconds;
    const paused = !!state?.paused,
      dt = paused ? 0 : Math.min(0.1, raw);
    const clock = state?.clock ?? 0;
    // A new round (the clock went back): no leftover sparkles.
    const round = state?.round;
    if (clock < lastClock - 0.5 || round !== lastRound) {
      fx.clear();
      bursts.length = 0;
      seen.clear();
    }
    lastClock = clock;
    lastRound = round;
    glow.value = 0.5 + 0.5 * Math.sin(seconds * 4.2);
    const vs = state?.v ?? [];
    vans.forEach((_, i) => setSanta(i, !!vs[i]?.santa && !vs[i].absent));

    // New sparkle events start a comet from the sleigh nearest to them.
    for (const e of state?.events ?? []) {
      if (e?.type !== "sparkle") continue;
      const key = e.seq ?? `${e.t}|${e.x}|${e.z}`;
      if (seen.has(key)) continue;
      seen.set(key, seconds);
      if (clock - (e.t ?? clock) > 1.2) continue;
      let from = Number.isInteger(e.v) && rigs[e.v]?.on ? e.v : null,
        best = from === null ? Infinity : 0;
      if (from === null) for (const [i, r] of rigs.entries()) {
        if (!r?.on) continue;
        const dd = Math.hypot(vans[i].position.x - e.x, vans[i].position.z - e.z);
        if (dd < best) {
          best = dd;
          from = i;
        }
      }
      if (from !== null && best < 8) rigs[from].cast = seconds;
      bursts.push({ start: seconds, x: e.x, z: e.z, tx: e.tx, tz: e.tz, hit: e.hit !== false, from, burst: false, crackle: 0 });
    }
    if (seen.size > 64) for (const [k, t] of seen) if (seconds - t > 5) seen.delete(k);

    // Flying Santas: hover, bob, bank into turns, gallop, wave, trail.
    for (const [i, r] of rigs.entries()) {
      if (!r?.on) continue;
      const van = vans[i],
        crew = vs[i];
      if (r.lastX === null) {
        r.lastX = van.position.x;
        r.lastZ = van.position.z;
        r.lastYaw = van.rotation.y;
      }
      if (dt > 0) {
        const sp = Math.hypot(van.position.x - r.lastX, van.position.z - r.lastZ) / dt;
        let dy = van.rotation.y - r.lastYaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        const k = 1 - Math.exp(-5 * dt);
        r.speed += (Math.min(sp, 40) - r.speed) * k;
        r.yawRate += (dy / dt - r.yawRate) * k;
      }
      r.lastX = van.position.x;
      r.lastZ = van.position.z;
      r.lastYaw = van.rotation.y;
      const t = seconds + i * 1.7,
        down = !!crew?.down;
      const bankGoal = down ? 0 : Math.max(-0.4, Math.min(0.4, -r.yawRate * (0.12 + r.speed * 0.012)));
      const kb = 1 - Math.exp(-4 * dt);
      r.bank += (bankGoal - r.bank) * kb;
      r.pitch += ((down ? 0 : -0.03 - Math.min(0.1, r.speed * 0.004)) - r.pitch) * kb;
      // The van's origin is on the road; tipped over, it already rests at 0.8.
      r.lift.position.y = down ? 0 : HOVER + BOB * Math.sin(t * 2.1);
      r.lift.rotation.set(r.pitch + 0.025 * Math.sin(t * 1.7), 0, r.bank + 0.03 * Math.sin(t * 1.3));
      // Reindeer prance even when hovering still; faster with speed.
      r.gallop += dt * (5 + r.speed * 0.45);
      for (let d = 0; d < 2; d++) {
        const [x, y, z] = DEER_AT[d],
          ph = r.gallop + d * 0.9;
        _m.makeRotationX(-0.08 * Math.sin(ph) - 0.06);
        _m.setPosition(x, y + 0.09 * Math.sin(ph * 1 + 0.6) + 0.06 * Math.sin(t * 2.1 + 1 + d), z);
        r.deer.setMatrixAt(d, _m);
        for (let l = 0; l < 4; l++) {
          const [hx, hy, hz, off] = HIPS[l],
            front = hz > 0;
          // Flying gallop: fronts reach forward, hinds kick back.
          const swing = (front ? -0.35 : 0.35) + 0.6 * Math.sin(ph + off);
          _r.makeRotationX(swing);
          _t.makeTranslation(hx, hy, hz);
          _t.premultiply(_m).multiply(_r);
          r.legs.setMatrixAt(d * 4 + l, _t);
        }
      }
      r.deer.instanceMatrix.needsUpdate = r.legs.instanceMatrix.needsUpdate = true;
      // A cheerful wave, and a big throw toward the dinosaur on a sparkle.
      const castAge = seconds - r.cast,
        cast = castAge < 0.9 ? Math.sin(Math.min(1, castAge / 0.9) * Math.PI) : 0;
      r.arm.rotation.set(-1.3 * cast, 0, (-0.25 - 0.45 * Math.sin(t * 6.5)) * (1 - cast));
      // Sparkling snow from the runners and the hooves.
      if (dt > 0 && !down && van.visible) {
        r.trail += dt * (26 + r.speed * 2.2);
        while (r.trail >= 1) {
          r.trail -= 1;
          const pick = fx.rand();
          if (pick < 0.55) _v.set((fx.rand() < 0.5 ? -0.6 : 0.6) + 0.1 * (fx.rand() - 0.5), 0.02, -2.7 - 0.3 * fx.rand());
          else _v.set((fx.rand() < 0.5 ? -0.58 : 0.58) + 0.3 * (fx.rand() - 0.5), 0.35, 2.6 + 0.9 * fx.rand());
          r.lift.localToWorld(_v);
          fx.emit(_v.x, _v.y, _v.z, (fx.rand() - 0.5) * 0.8, -0.2 - 0.4 * fx.rand(), (fx.rand() - 0.5) * 0.8, {
            color: pick < 0.15 ? GOLDEN : pick < 0.6 ? WHITE : ICE,
            size: 0.28 + 0.3 * fx.rand(),
            kind: fx.rand() < 0.35 ? 1 : 0,
            life: 0.9 + 0.7 * fx.rand(),
            drag: 1.2,
            grav: -0.5,
            twinkle: 1,
          });
        }
      }
    }

    // Comets and shells.
    for (let b = bursts.length - 1; b >= 0; b--) {
      const s = bursts[b],
        age = (s.age = (s.age ?? 0) + dt);
      if (s.from !== null && rigs[s.from]?.on) {
        _w.set(0, 2.3, 0.4);
        rigs[s.from].lift.localToWorld(_w);
        S.copy(_w);
      } else S.set(s.x, 3, s.z);
      const reach = s.hit ? 1 : 0.7;
      const tx = s.hit ? dino.position.x : s.x + (s.tx - s.x) * reach,
        tz = s.hit ? dino.position.z : s.z + (s.tz - s.z) * reach;
      E.set(tx, s.hit ? SHELL_Y : 10, tz);
      if (age < TRAVEL && dt > 0) {
        const u = age / TRAVEL;
        _v.lerpVectors(S, E, u);
        _v.y += 5 * Math.sin(Math.PI * u);
        for (let k = 0; k < 6; k++)
          fx.emit(_v.x, _v.y, _v.z, (fx.rand() - 0.5) * 1.5, (fx.rand() - 0.5) * 1.5, (fx.rand() - 0.5) * 1.5, {
            color: k === 0 ? WHITE : PALETTE[(k + b) % PALETTE.length],
            size: k === 0 ? 1.6 : 0.5,
            kind: k === 0 ? 1 : 0,
            life: k === 0 ? 0.12 : 0.6 + 0.3 * fx.rand(),
            drag: 2,
            grav: -1,
            twinkle: 1,
          });
      }
      if (!s.burst && age >= TRAVEL) {
        s.burst = true;
        s.ex = E.x;
        s.ey = E.y;
        s.ez = E.z;
        burstAt(E.x, E.y, E.z, s.hit ? 1 : 0.6);
      }
      // Crackle: small bursts around the shell after it opens.
      if (s.burst && s.crackle < 5 && age >= TRAVEL + 0.4 + s.crackle * 0.1) {
        s.crackle++;
        const cx = s.ex + (fx.rand() - 0.5) * 9,
          cy = s.ey + (fx.rand() - 0.5) * 6,
          cz = s.ez + (fx.rand() - 0.5) * 9,
          col = PALETTE[Math.floor(fx.rand() * PALETTE.length)];
        for (let k = 0; k < 14; k++) {
          const th = fx.rand() * 6.283,
            u = fx.rand() * 2 - 1,
            q = Math.sqrt(1 - u * u);
          fx.emit(cx, cy, cz, q * Math.cos(th) * 3.5, u * 3.5, q * Math.sin(th) * 3.5, {
            color: col,
            size: 0.85,
            kind: 0,
            life: 0.7 + 0.3 * fx.rand(),
            drag: 2.5,
            grav: -1.5,
            twinkle: 1,
          });
        }
      }
      // Calming snow drifting down over the dinosaur after a hit.
      if (s.burst && s.hit && dt > 0 && age < TRAVEL + 1.8) {
        s.snow = (s.snow ?? 0) + dt * 30;
        while (s.snow >= 1) {
          s.snow -= 1;
          const a = fx.rand() * 6.283,
            rr = 7 * Math.sqrt(fx.rand());
          fx.emit(dino.position.x + Math.cos(a) * rr, s.ey - 3 - 2 * fx.rand(), dino.position.z + Math.sin(a) * rr, 0, -1.6 - fx.rand(), 0, {
            color: fx.rand() < 0.5 ? WHITE : ICE,
            size: 0.6 + 0.4 * fx.rand(),
            kind: 1,
            life: 2.6,
            drag: 0.5,
            grav: 0,
            sway: 1.2,
          });
        }
      }
      if (age > TRAVEL + 3) bursts.splice(b, 1);
    }
    if (dt > 0) fx.step(dt);
    fx.points.visible = fx.alive() > 0 || bursts.length > 0;
  };
}
