// Paris DC35 LIFE: Christmas at the foot of Chaillot and on the Champ de Mars
// (?map=paris only).
//
// Forecourt (x -29..49, z -20..72), framing the opening shot from the spawn
// at (10, 10) towards the tower at (245, 48):
//   - a two-tier Belle Epoque carousel (horses below, horses and biplanes on
//     the upper deck, striped canopy, mirror drum, chasing bulbs) at the foot
//     of the gardens, as the real Trocadero carousel stands by the Warsaw
//     fountain;
//   - a tall lit fir to the right of the tower sightline;
//   - rows of timber Christmas chalets with lit counters and fir garlands;
//   - Paris cast-iron lanterns, bare trees wrapped in warm fairy lights;
//   - animated winter shoppers who browse, stroll to the bridge and scatter
//     from the dinosaur.
// Champ de Mars (x 175..210, z -32..128, z 32..64 left clear; the Quai Branly
// carriageway x 162..174 is paris-avenues.js): the Christmas
// village of about sixty chalets facing an aisle under strings of warm bulbs,
// between rows of lit trees. References: review/paris-LIFE.md.
//
// Kept open: x -6..30 z -4..36 (spawn), the sightline from (10, 10) to
// (245, 48), the walk to the bridge (x 60, z 36..60), the market arch of
// paris-arch.js (x 28..33, z 43..61), the bridge-end plinths of
// paris-river.js (x 48..56, z 29..37 and 59..67) and the tower legs.
//
// Cost: per zone one merged lit mesh, one merged light mesh and one additive
// pool mesh; every bulb and halo is one Points draw. The carousel turns and its
// horses bob in the forecourt batches' vertex shaders. Each batch draws only
// the index ranges of its shown, on-screen parts (BATCH DC41 compaction).
// Shoppers are one InstancedMesh per zone, posed in the vertex shader.
//
// buildLife(scene, mobile) returns { footprints, update(dt, camera, dino), root }.

import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { prepare } from "./footprint.js";
import { buildAvenues } from "./paris-avenues.js";

// PARIS INFILL 37: BASE's tower-grounds pavilions load if the file exists.
let OPTIONAL = {};
try {
  OPTIONAL = import.meta.glob("./paris-base.js", { eager: true });
} catch {
  OPTIONAL = {};
}

// ---- layout (shared with the other lanes via /private/tmp/paris35/LIFE.txt)
export const CAROUSEL = { x: 38, z: -9, r: 6.2 };
export const FIR = { x: 42, z: 27, r: 3.6, h: 13.5 };
const SPAWN = { x: 10, z: 10 };
const TOWER = { x: 245, z: 48 };

const lin = (hex) => {
  const c = new T.Color(hex);
  return [c.r, c.g, c.b];
};
const COL = {
  timber: lin(0x6b4a2e),
  pine: lin(0xcc9c64),
  pineDark: lin(0xb3824d),
  roofWhite: lin(0xdfe2e4),
  // DC41: varied chalet roofs, with snow along the ridge of the coloured ones.
  roofRed: lin(0x8c2c24),
  roofGreen: lin(0x2d553a),
  roofTimber: lin(0x7a5334),
  roofSlate: lin(0x4a5664),
  snow: lin(0xf3f5f7),
  timberDark: lin(0x3e2a1a),
  timberLight: lin(0xa98256),
  roof: lin(0x3a2c22),
  roofEdge: lin(0x241a13),
  sign: lin(0xeee3cc),
  red: lin(0x9a1a1a),
  iron: lin(0x1a221e),
  ironGold: lin(0xb48c3c),
  needleDark: lin(0x0f2c1a),
  firDark: lin(0x173f26),
  needle: lin(0x1d4628),
  needleTip: lin(0x386838),
  trunk: lin(0x3b2a1c),
  bark: lin(0x4a4038),
  stone: lin(0xbdb4a2),
  stoneDark: lin(0x8f877a),
  cream: lin(0xf1e6cf),
  gold: lin(0xc9a04a),
  carRed: lin(0xa3222a),
  carBlue: lin(0x27497a),
  carGreen: lin(0x2f5c45),
  horse: [
    lin(0xf2ece0),
    lin(0xe8dcc4),
    lin(0x6b4a34),
    lin(0x2a2420),
    lin(0xd8d2c8),
  ],
  goods: [
    lin(0xa0281f),
    lin(0x2d5a34),
    lin(0xe0cfa8),
    lin(0xc49234),
    lin(0x6b3a5c),
    lin(0x2f4f7a),
  ],
};
// Above 1 so the bloom picks them out.
const LIGHT = {
  bulb: [3.2, 2.1, 0.85],
  bulbWhite: [3.0, 2.6, 1.8],
  globe: [2.7, 2.5, 2.1],
  star: [4.4, 3.4, 1.3],
  lantern: [3.1, 2.25, 1.1],
  counter: [2.1, 1.4, 0.62],
  inside: [1.3, 0.85, 0.38],
  mirror: [1.6, 1.25, 0.75],
  red: [1.2, 0.08, 0.06],
  gold: [1.7, 1.15, 0.35],
  ribbon: [2.3, 1.55, 0.5],
  // DC41: coloured bulbs and lit baubles.
  multi: [
    [3.0, 0.35, 0.25],
    [0.45, 2.4, 0.6],
    [3.0, 2.2, 0.6],
    [0.6, 1.2, 3.2],
  ],
};
const ROOFS = [
  COL.roofWhite,
  COL.roofWhite,
  COL.roofRed,
  COL.roofGreen,
  COL.roofTimber,
  COL.roofSlate,
];

// ---- small helpers -------------------------------------------------------
const _q = new T.Quaternion(),
  _e = new T.Euler(),
  _p = new T.Vector3(),
  _s = new T.Vector3();
function M(
  x = 0,
  y = 0,
  z = 0,
  ry = 0,
  sx = 1,
  sy = 1,
  sz = 1,
  rx = 0,
  rz = 0,
) {
  _e.set(rx, ry, rz, "YXZ");
  _q.setFromEuler(_e);
  return new T.Matrix4().compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
}

// DC41 MARKET: the chalet every piece added now belongs to. Each vertex and
// point carries `kid`: chalet index + 1 for its standing parts (walls, roof,
// garlands, bulbs, displays, pools), -(index + 1) for its rubble, 0 for the
// rest. The four shared materials hide one or the other per the uSmash flags,
// so a smashed stall costs no draw call.
let KID = 0;

// A list of geometry pieces with a constant colour and named scalar attributes.
class Bin {
  constructor(extra = [], keepUV = false) {
    this.parts = [];
    this.extra = extra;
    this.keepUV = keepUV;
  }
  add(geo, m, col, extras = {}) {
    const g = geo.clone();
    if (!this.keepUV) g.deleteAttribute("uv");
    if (m) g.applyMatrix4(m);
    const n = g.attributes.position.count;
    if (!g.attributes.color) {
      const c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.set(col, i * 3);
      g.setAttribute("color", new T.BufferAttribute(c, 3));
    }
    for (const name of this.extra) {
      const a = new Float32Array(n).fill(extras[name] ?? -1);
      g.setAttribute(name, new T.BufferAttribute(a, 1));
    }
    g.setAttribute("kid", new T.BufferAttribute(new Float32Array(n).fill(KID), 1));
    this.parts.push(g);
  }
  mesh(mat, name) {
    if (!this.parts.length) return null;
    const g = mergeGeometries(this.parts);
    for (const p of this.parts) p.dispose();
    this.parts.length = 0;
    g.computeBoundingSphere();
    const m = new T.Mesh(g, mat);
    m.name = name;
    return m;
  }
}

// Points: a bulb or a halo each, with size (m) and twinkle phase (-1 steady).
class Dots {
  constructor() {
    this.pos = [];
    this.col = [];
    this.size = [];
    this.tw = [];
    this.kid = [];
  }
  add(x, y, z, col, size, tw = -1, kid = KID) {
    this.pos.push(x, y, z);
    this.col.push(...col);
    this.size.push(size);
    this.tw.push(tw);
    this.kid.push(kid);
  }
  points(mat, name) {
    if (!this.size.length) return null;
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(this.col, 3));
    g.setAttribute("psize", new T.Float32BufferAttribute(this.size, 1));
    g.setAttribute("tw", new T.Float32BufferAttribute(this.tw, 1));
    g.setAttribute("kid", new T.Float32BufferAttribute(this.kid, 1));
    g.computeBoundingSphere();
    const p = new T.Points(g, mat);
    p.name = name;
    return p;
  }
}

// A soft radial dot, made without a canvas so the builder also runs headless.
function glowTexture() {
  const N = 64,
    d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const r = Math.hypot(x + 0.5 - N / 2, y + 0.5 - N / 2) / (N / 2),
        core = Math.max(0, 1 - r / 0.22),
        halo = Math.max(0, 1 - r) ** 2.2,
        a = Math.min(1, core * 0.9 + halo * 0.75);
      d.set([255, 255, 255, Math.round(a * 255)], (y * N + x) * 4);
    }
  const t = new T.DataTexture(d, N, N);
  t.needsUpdate = true;
  t.magFilter = T.LinearFilter;
  t.minFilter = T.LinearFilter;
  return t;
}

// Striped cone (own vertices per segment so the stripes stay crisp).
function stripedCone(r, h, n, a, b) {
  const pos = [],
    nor = [],
    col = [],
    idx = [];
  const slope = r / h;
  for (let i = 0; i < n; i++) {
    const t0 = (i / n) * Math.PI * 2,
      t1 = ((i + 1) / n) * Math.PI * 2,
      tm = (t0 + t1) / 2,
      c = i % 2 ? a : b,
      k = pos.length / 3;
    const nx = Math.sin(tm),
      nz = Math.cos(tm),
      nl = Math.hypot(1, slope);
    pos.push(
      0,
      h,
      0,
      r * Math.sin(t0),
      0,
      r * Math.cos(t0),
      r * Math.sin(t1),
      0,
      r * Math.cos(t1),
    );
    for (let j = 0; j < 3; j++)
      (nor.push(nx / nl, slope / nl, nz / nl), col.push(...c));
    idx.push(k, k + 1, k + 2);
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(col, 3));
  g.setAttribute(
    "uv",
    new T.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2),
  );
  g.setIndex(idx);
  return g;
}

// A triangular prism along x, apex up, base width 1 and height 1, base at y 0.
function gablePrism() {
  const r = 1 / Math.sqrt(3);
  const g = new T.CylinderGeometry(r, r, 1, 3, 1);
  g.rotateZ(Math.PI / 2);
  g.rotateX(-Math.PI / 2);
  // Apex at y = r, base at y = -r/2: map to base 0, apex 1.
  g.translate(0, r / 2, 0);
  g.scale(1, 1 / (1.5 * r), 1);
  return g;
}

/**
 * Builds the Paris Christmas life under its own root in `scene`.
 */
export function buildLife(scene, mobile = false) {
  let seed = 3512;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  // Each piece seeds from its position, so the near and far builds of a zone
  // (see lodZone) pick the same colours and branch angles.
  const reseed = (x, zz) => {
    seed = (Math.abs(Math.floor(x * 731.3 + zz * 1973.7)) % 2147483645) + 1;
    rnd();
  };
  const seg = (desk, phone) => (mobile ? phone : desk);
  // PERF: `far` builds the cheap stand-in of a zone (no pools, no glazing
  // meshes, glows as point sprites); `collect` is off for it so footprints are
  // pushed once.
  let far = false,
    collect = true;
  const LOD_FAR = seg(100, 60);
  const uTime = { value: 0 };

  const root = new T.Group();
  root.name = "paris-life";
  scene.add(root);
  const footprints = [];

  // PARIS INFILL 37: Quai Branly and the edge streets (paris-avenues.js) and
  // the tower grounds (paris-base.js, optional). A failure in either leaves
  // the rest of the life standing.
  const extras = [];
  let avenueLoops = [];
  try {
    const av = buildAvenues(scene, mobile);
    footprints.push(...av.footprints);
    avenueLoops = av.loops;
    extras.push(av.update);
  } catch (e) {
    console.warn("paris avenues", e);
  }
  try {
    const base = Object.values(OPTIONAL)[0]?.buildBase?.(scene, mobile);
    if (base) {
      footprints.push(...(base.footprints ?? []));
      if (typeof base.update === "function")
        extras.push(base.update.bind(base));
    }
  } catch (e) {
    console.warn("paris base", e);
  }

  // ---- materials ---------------------------------------------------------
  // DC41 MARKET: one smashed flag per chalet, packed four to a vec4 and shared
  // by the lit, lights, dots and pools materials (see KID). A hidden vertex is
  // sent outside the clip volume, so its triangles and points are culled.
  const MAX_STALLS = 128;
  const smash = {
    // Vector4() defaults w to 1, which would start every fourth stall smashed.
    value: Array.from(
      { length: MAX_STALLS / 4 },
      () => new T.Vector4(0, 0, 0, 0),
    ),
  };
  const withSmash = (s) => {
    s.uniforms.uSmash = smash;
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float kid;
        uniform vec4 uSmash[${MAX_STALLS / 4}];`,
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        if (abs(kid) > 0.5) {
          int ki = int(abs(kid) - 0.5);
          bool smashed = uSmash[ki / 4][ki - (ki / 4) * 4] > 0.5;
          if (smashed == (kid > 0.0)) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
        }`,
      );
  };
  const lit = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.8,
    metalness: 0.04,
  });
  lit.name = "paris-life-lit";
  lit.onBeforeCompile = withSmash;
  lit.customProgramCacheKey = () => "paris-life-lit-dc41";
  const lights = new T.MeshBasicMaterial({
    vertexColors: true,
    toneMapped: false,
    fog: true,
  });
  lights.name = "paris-life-lights";
  lights.onBeforeCompile = (s) => {
    withSmash(s);
    s.uniforms.uTime = uTime;
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute float tw;\nuniform float uTime;",
      )
      .replace(
        "#include <color_vertex>",
        `#include <color_vertex>
        if (tw >= 0.0) vColor.rgb *= 0.6 + 0.4 * sin(uTime * (1.2 + fract(tw * 7.0) * 1.6) + tw * 6.2832);`,
      );
  };
  lights.customProgramCacheKey = () => "paris-life-lights-dc41";

  const tex = glowTexture();
  // Bulbs and halos: size in metres, twinkle or chase from `tw`.
  const dotMat = new T.PointsMaterial({
    size: 2,
    map: tex,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    toneMapped: false,
    sizeAttenuation: true,
  });
  dotMat.name = "paris-life-dots";
  dotMat.onBeforeCompile = (s) => {
    withSmash(s);
    s.uniforms.uTime = uTime;
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute float psize;\nattribute float tw;\nuniform float uTime;",
      )
      .replace(
        "#include <color_vertex>",
        `#include <color_vertex>
        if (tw >= 0.0) vColor.rgb *= 0.55 + 0.45 * sin(uTime * (1.1 + fract(tw * 13.0) * 1.9) + tw * 6.2832);
        else if (tw < -1.5) vColor.rgb *= 0.35 + 0.65 * step(0.5, fract(-tw * 0.37 - uTime * 0.9));`,
      )
      .replace("gl_PointSize = size;", "gl_PointSize = size * psize;");
  };
  dotMat.customProgramCacheKey = () => "paris-life-dots-dc41";

  const poolMat = new T.MeshBasicMaterial({
    map: tex,
    vertexColors: true,
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  poolMat.name = "paris-life-pools";
  poolMat.onBeforeCompile = withSmash;
  poolMat.customProgramCacheKey = () => "paris-life-pools-dc41";

  // BATCH DC41: the turning carousel rides inside the forecourt batches. Its
  // vertices (spin 1) are in carousel-local space: the shader turns them by
  // uSpin about the carousel axis and moves them onto it, and the horses bob
  // from a per-vertex phase. Only the forecourt meshes use these variants.
  const uSpin = { value: 0 };
  const withSpin = (base, bob) => (s) => {
    base(s);
    s.uniforms.uSpin = uSpin;
    if (bob) s.uniforms.uTime = uTime;
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float spin;${bob ? "\nattribute float bob;\nuniform float uTime;" : ""}
        uniform float uSpin;
        vec2 spinXZ(vec2 p) {
          float c = cos(uSpin), sn = sin(uSpin);
          return vec2(p.x * c + p.y * sn, p.y * c - p.x * sn);
        }`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>
        if (spin > 0.5) objectNormal.xz = spinXZ(objectNormal.xz);`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        if (spin > 0.5) {${bob ? "\n          if (bob >= 0.0) transformed.y += 0.24 * sin(uTime * 2.3 + bob);" : ""}
          transformed.xz = spinXZ(transformed.xz) + vec2(${CAROUSEL.x.toFixed(2)}, ${CAROUSEL.z.toFixed(2)});
        }`,
      );
  };
  const spinMat = (m, bob) => {
    const c = m.clone(),
      key = m.customProgramCacheKey() + "-spin";
    c.name = m.name + "-spin";
    c.onBeforeCompile = withSpin(m.onBeforeCompile, bob);
    c.customProgramCacheKey = () => key;
    return c;
  };
  const litSpin = spinMat(lit, true),
    lightsSpin = spinMat(lights, false),
    dotSpin = spinMat(dotMat, false);

  // ---- shared primitives ---------------------------------------------------
  const box = new T.BoxGeometry(1, 1, 1);
  const cyl = (rt, rb, n, open = false) =>
    new T.CylinderGeometry(rt, rb, 1, n, 1, open);
  const cyl6 = cyl(1, 1, seg(8, 6));
  const cyl6o = cyl(1, 1, seg(8, 6), true);
  const cyl5o = cyl(1, 1, 5, true);
  const taper = cyl(0.62, 1, seg(8, 6), true);
  const sph = new T.SphereGeometry(1, seg(8, 6), seg(6, 4));
  // Indexed stand-ins for the (non-indexed) polyhedra so everything merges.
  const ico = new T.SphereGeometry(1, 5, 3);
  const oct = new T.SphereGeometry(1, 4, 2);
  const prism = gablePrism();
  const cone = (n) => new T.ConeGeometry(1, 1, n, 1, true);
  const coneT = cone(seg(10, 7));
  const cone6 = cone(6),
    lanternGeo = cyl(1, 0.62, 6, true);

  // A zone: what its merged meshes collect.
  function zone(name) {
    return {
      name,
      solid: new Bin(),
      shine: new Bin(["tw"]),
      pools: new Bin([], true),
      dots: new Dots(),
    };
  }
  function finish(z, shadows) {
    const g = new T.Group();
    g.name = "paris-life-" + z.name;
    // BATCH DC41: every batch is compacted per frame (see packInit).
    const reg = (m, bin, dots) => {
      if (m) packList.push({ mesh: m, ranges: bin.wreckRanges ?? [], dots });
      return m;
    };
    const a = reg(z.solid.mesh(lit, g.name + "-lit"), z.solid, false);
    if (a) {
      a.castShadow = shadows && !mobile;
      a.receiveShadow = true;
      g.add(a);
    }
    const b = reg(z.shine.mesh(lights, g.name + "-lights"), z.shine, false);
    if (b) g.add(b);
    const c = reg(z.pools.mesh(poolMat, g.name + "-pools"), z.pools, false);
    if (c) {
      c.renderOrder = 2;
      g.add(c);
    }
    const d = reg(z.dots.points(dotMat, g.name + "-dots"), z.dots, true);
    if (d) {
      d.renderOrder = 3;
      g.add(d);
    }
    root.add(g);
    return g;
  }
  const pool = (z, x, zz, r, k = 1) => {
    if (far) return;
    const g = new T.PlaneGeometry(r * 2, r * 2);
    g.rotateX(-Math.PI / 2);
    z.pools.add(g, M(x, 0.05, zz), [0.6 * k, 0.38 * k, 0.16 * k]);
    g.dispose();
  };

  // ---- pieces --------------------------------------------------------------
  // Paris cast-iron lantern post: fluted base, slim shaft, ladder bar,
  // hexagonal glazed lantern under a little roof.
  function lamp(z, x, zz, yaw = 0) {
    const s = z.solid;
    if (far) {
      s.add(cyl6o, M(x, 2.5, zz, 0, 0.12, 5, 0.12), COL.iron);
      s.add(cone6, M(x, 5.15, zz, 0, 0.36, 0.32, 0.36), COL.iron);
      z.dots.add(x, 4.7, zz, LIGHT.lantern, 2.4);
      return;
    }
    s.add(cyl6, M(x, 0.25, zz, 0, 0.3, 0.5, 0.3), COL.iron);
    s.add(taper, M(x, 0.85, zz, 0, 0.22, 0.75, 0.22), COL.iron);
    s.add(cyl6o, M(x, 2.75, zz, 0, 0.085, 3.2, 0.085), COL.iron);
    s.add(cyl6, M(x, 1.3, zz, 0, 0.15, 0.08, 0.15), COL.ironGold);
    s.add(cyl6, M(x, 4.32, zz, 0, 0.14, 0.1, 0.14), COL.iron);
    s.add(box, M(x, 3.95, zz, yaw, 0.72, 0.05, 0.05), COL.iron);
    s.add(cone6, M(x, 5.15, zz, 0, 0.36, 0.32, 0.36), COL.iron);
    s.add(ico, M(x, 5.36, zz, 0, 0.06, 0.08, 0.06), COL.ironGold);
    z.shine.add(lanternGeo, M(x, 4.68, zz, 0, 0.28, 0.6, 0.28), LIGHT.lantern);
    z.dots.add(x, 4.7, zz, LIGHT.lantern, 2.2);
    z.dots.add(x, 4.7, zz, LIGHT.star, 0.5);
    pool(z, x, zz, 3.8, 0.9);
  }

  // Trocadero esplanade lamp: a white globe on a tall slim black pole.
  function globeLamp(z, x, zz) {
    const s = z.solid;
    if (far) {
      s.add(cyl6o, M(x, 3, zz, 0, 0.09, 6, 0.09), COL.iron);
      z.dots.add(x, 6.05, zz, LIGHT.globe, 2.8);
      return;
    }
    s.add(cyl6, M(x, 0.3, zz, 0, 0.17, 0.6, 0.17), COL.iron);
    s.add(cyl6o, M(x, 3.1, zz, 0, 0.065, 5.2, 0.065), COL.iron);
    s.add(cyl6, M(x, 5.68, zz, 0, 0.11, 0.16, 0.11), COL.iron);
    z.shine.add(sph, M(x, 6.05, zz, 0, 0.34, 0.36, 0.34), LIGHT.globe);
    z.dots.add(x, 6.05, zz, LIGHT.globe, 2.6);
    pool(z, x, zz, 4.2, 0.8);
  }

  // Timber Christmas chalet as at the Trocadero village (photos 14 Dec 2026):
  // light pine walls, the gable over the open front outlined with a fir
  // garland and warm bulbs, red bows and a fringe of fairy lights on the
  // counter, a warm orange interior. Local front faces +z; the ridge runs
  // front to back so a row reads as a saw-tooth of lit gables. detail 2: posts
  // and goods; 1: open front with counter; 0 (far or phone): a closed body
  // whose lit front panel stands for the open counter.
  // DC41 MARKET: chalet `k` is one stall. Everything it shows (roof toppers,
  // garlands, bulbs, the lit display table, its light pool) carries kid k + 1;
  // its timber rubble carries -(k + 1) and shows only once smashed. Roofs,
  // toppers and wares vary per stall so the overhead camera sees a lively row.
  function chalet(z, x, zz, yaw, detail, k) {
    reseed(x, zz);
    if (far) detail = 0;
    KID = k + 1;
    const W = 3.0,
      D = 2.4,
      H = 2.3,
      P = 0.5, // roof pitch
      rh = (W / 2) * Math.tan(P),
      base = M(x, 0, zz, yaw);
    const s = z.solid;
    const at = (mx) => base.clone().multiply(mx);
    const wall = rnd() < 0.5 ? COL.pine : COL.pineDark;
    // Drawn before any LOD branch so the near and far builds agree.
    const roofCol = pick(ROOFS),
      topper = Math.floor(rnd() * 5),
      bulbKind = Math.floor(rnd() * 3),
      wares = Math.floor(rnd() * 4),
      eaves = rnd() < 0.65;
    const v = new T.Vector3();
    const dot = (lx, ly, lz, col, size, tw = -1) => {
      v.set(lx, ly, lz).applyMatrix4(base);
      z.dots.add(v.x, v.y, v.z, col, size, tw);
    };
    const bulbCol = (i) =>
      bulbKind === 0
        ? LIGHT.bulb
        : bulbKind === 1
          ? LIGHT.bulbWhite
          : LIGHT.multi[i % LIGHT.multi.length];
    if (detail > 0) {
      s.add(box, at(M(0, 0.1, 0, 0, W + 0.2, 0.2, D + 0.2)), COL.timberDark);
      s.add(box, at(M(0, H / 2 + 0.2, -D / 2 + 0.05, 0, W, H, 0.1)), wall);
      s.add(box, at(M(-W / 2 + 0.05, H / 2 + 0.2, 0, 0, 0.1, H, D)), wall);
      s.add(box, at(M(W / 2 - 0.05, H / 2 + 0.2, 0, 0, 0.1, H, D)), wall);
      s.add(box, at(M(0, 0.7, D / 2 - 0.06, 0, W, 1.0, 0.12)), wall);
      s.add(box, at(M(0, 1.24, D / 2 + 0.1, 0, W + 0.1, 0.07, 0.42)), COL.pine);
      s.add(
        box,
        at(M(0, H + 0.02, D / 2 - 0.06, 0, W, 0.36, 0.12)),
        COL.pineDark,
      );
      for (const bx of [-0.95, 0, 0.95])
        s.add(box, at(M(bx, 1.02, D / 2 + 0.01, 0, 0.24, 0.22, 0.05)), COL.red);
    } else s.add(box, at(M(0, H / 2 + 0.1, 0, 0, W, H + 0.2, D)), wall);
    // Gable volume (ridge along z) and two roof slabs overhanging the front.
    s.add(prism, at(M(0, H + 0.2, 0, Math.PI / 2, D, rh, W)), wall);
    const L = (W / 2 + 0.25) / Math.cos(P),
      ry = H + 0.2 + rh + 0.04,
      ey = ry - (W / 2 + 0.25) * Math.tan(P) - 0.04,
      z0 = -D / 2 - 0.2,
      z1 = D / 2 + 0.6;
    for (const side of [1, -1])
      s.add(
        box,
        at(
          M(
            side * (L / 2) * Math.cos(P),
            ry - (L / 2) * Math.sin(P),
            0.2,
            0,
            L,
            0.08,
            D + 0.8,
            0,
            -side * P,
          ),
        ),
        roofCol,
      );
    // Snow along the ridge of a coloured roof, then a fir garland on the ridge
    // with a line of bulbs: from above, each stall reads as a lit spine.
    if (roofCol !== COL.roofWhite)
      s.add(box, at(M(0, ry + 0.01, 0.2, 0, 0.62, 0.07, D + 0.82)), COL.snow);
    s.add(
      cyl5o,
      at(M(0, ry + 0.1, 0.2, 0, 0.11, D + 0.7, 0.11, Math.PI / 2)),
      COL.needle,
    );
    const nr = far ? 3 : seg(8, 5);
    for (let i = 0; i <= nr; i++)
      dot(0, ry + 0.2, z0 + ((z1 - z0) * i) / nr, bulbCol(i), far ? 0.7 : 0.3, rnd());
    // Fairy lights along both eaves (most stalls).
    if (eaves && !far) {
      const ne = seg(7, 4);
      for (const side of [1, -1])
        for (let i = 0; i <= ne; i++)
          dot(
            side * (W / 2 + 0.28),
            ey - 0.02,
            z0 + ((z1 - z0) * i) / ne,
            bulbCol(i + 1),
            0.26,
            rnd(),
          );
    }
    // Roof topper: star, little fir, parcels, chimney or a candle crown.
    if (topper === 0) {
      s.add(box, at(M(0, ry + 0.3, z1 - 0.15, 0, 0.05, 0.45, 0.05)), COL.ironGold);
      if (!far)
        z.shine.add(
          oct,
          at(M(0, ry + 0.66, z1 - 0.15, 0, 0.3, 0.3, 0.1)),
          LIGHT.star,
        );
      dot(0, ry + 0.66, z1 - 0.05, LIGHT.star, far ? 1.6 : 1.1);
    } else if (topper === 1) {
      s.add(coneT, at(M(0, ry + 0.62, -0.5, 0, 0.42, 1.0, 0.42)), COL.firDark);
      s.add(coneT, at(M(0, ry + 0.9, -0.5, 0, 0.28, 0.7, 0.28)), COL.needleTip);
      dot(0, ry + 1.3, -0.5, LIGHT.star, far ? 1.2 : 0.7);
      if (!far)
        for (let i = 0; i < 5; i++) {
          const a = i * 1.3 + rnd();
          dot(Math.sin(a) * 0.3, ry + 0.35 + i * 0.12, -0.5 + Math.cos(a) * 0.3, bulbCol(i), 0.22, rnd());
        }
    } else if (topper === 2) {
      const c1 = pick(COL.goods),
        c2 = pick(COL.goods);
      s.add(box, at(M(0, ry + 0.3, -0.45, 0.4, 0.6, 0.5, 0.6)), c1);
      s.add(box, at(M(0.05, ry + 0.72, -0.45, -0.2, 0.42, 0.36, 0.42)), c2);
      if (!far) {
        s.add(box, at(M(0, ry + 0.3, -0.45, 0.4, 0.63, 0.52, 0.1)), COL.gold);
        s.add(box, at(M(0, ry + 0.3, -0.45, 0.4, 0.1, 0.52, 0.63)), COL.gold);
        s.add(box, at(M(0.05, ry + 0.72, -0.45, -0.2, 0.45, 0.38, 0.08)), COL.cream);
      }
      dot(0, ry + 1.0, -0.45, LIGHT.gold, far ? 1.0 : 0.6);
    } else if (topper === 3) {
      const cx = (rnd() < 0.5 ? 1 : -1) * 0.72,
        cy = ry - Math.abs(cx) * Math.tan(P) + 0.3;
      s.add(box, at(M(cx, cy, -0.55, 0, 0.38, 0.75, 0.38)), COL.stoneDark);
      s.add(box, at(M(cx, cy + 0.42, -0.55, 0, 0.5, 0.1, 0.5)), COL.snow);
      if (!far) {
        s.add(box, at(M(cx, cy + 0.2, -0.55, 0, 0.4, 0.08, 0.4)), COL.red);
        dot(cx, cy + 0.55, -0.55, LIGHT.inside, 0.9);
      }
    } else {
      for (let i = -1; i <= 1; i++) {
        const h = 0.4 + (1 - Math.abs(i)) * 0.18;
        s.add(box, at(M(0, ry + 0.06, i * 0.55 + 0.2, 0, 0.3, 0.08, 0.3)), COL.ironGold);
        if (!far)
          z.shine.add(cyl5o, at(M(0, ry + 0.1 + h / 2, i * 0.55 + 0.2, 0, 0.09, h, 0.09)), LIGHT.counter);
        dot(0, ry + 0.2 + h, i * 0.55 + 0.2, LIGHT.lantern, far ? 0.8 : 0.45, rnd());
      }
    }
    // Lit display table in front of the counter, out from under the eaves.
    const tz = D / 2 + 0.85;
    if (far) dot(0, 1.0, tz, LIGHT.counter, 1.4);
    else {
      s.add(box, at(M(0, 0.8, tz, 0, W * 0.78, 0.08, 0.52)), COL.timberDark);
      s.add(
        box,
        at(M(0, 0.85, tz, 0, W * 0.8, 0.03, 0.56)),
        wares % 2 ? COL.red : COL.cream,
      );
      for (const sx of [-1, 1])
        s.add(box, at(M(sx * W * 0.34, 0.4, tz, 0, 0.08, 0.8, 0.4)), COL.timberDark);
      const nw = seg(6, 4);
      for (let i = 0; i < nw; i++) {
        const lx = -W * 0.32 + (i / (nw - 1)) * W * 0.64,
          lz = tz + (i % 2 ? 0.1 : -0.1);
        if (wares === 0) {
          const h = 0.16 + rnd() * 0.2;
          z.shine.add(cyl5o, at(M(lx, 0.87 + h / 2, lz, 0, 0.06, h, 0.06)), LIGHT.counter);
          dot(lx, 0.92 + h, lz, LIGHT.lantern, 0.32, rnd());
        } else if (wares === 1) {
          z.shine.add(oct, at(M(lx, 0.98, lz, 0, 0.11, 0.11, 0.11)), LIGHT.multi[i % LIGHT.multi.length]);
        } else if (wares === 2) {
          z.shine.add(cyl5o, at(M(lx, 0.93, lz, 0, 0.07, 0.12, 0.07)), LIGHT.red);
          dot(lx, 1.05, lz, LIGHT.inside, 0.3);
        } else {
          s.add(box, at(M(lx, 0.93, lz, rnd(), 0.2, 0.08, 0.14)), COL.timberLight);
          z.shine.add(box, at(M(lx, 0.98, lz, rnd(), 0.12, 0.03, 0.08)), LIGHT.gold);
        }
      }
      if (wares === 2) {
        s.add(cyl6, at(M(W * 0.28, 1.05, tz - 0.05, 0, 0.17, 0.36, 0.17)), COL.iron);
        z.shine.add(cyl6, at(M(W * 0.28, 1.235, tz - 0.05, 0, 0.15, 0.02, 0.15)), LIGHT.red);
      }
      dot(0, 1.25, tz, LIGHT.inside, 1.6);
    }
    if (!far) {
      // Sign on the front fascia.
      s.add(
        box,
        at(M(0, H + 0.02, D / 2 + 0.01, 0, W * 0.62, 0.28, 0.04)),
        COL.sign,
      );
      // Garland and bulbs along both front rakes of the gable, a bow at the apex.
      const gz = D / 2 + 0.62;
      for (const side of [1, -1]) {
        const dx = side * (W / 2 + 0.25),
          dy = ey - ry,
          len = Math.hypot(dx, dy);
        s.add(
          cyl5o,
          at(
            M(
              dx / 2,
              ry + dy / 2 - 0.02,
              gz,
              0,
              0.12,
              len,
              0.12,
              0,
              Math.atan2(-dx, dy),
            ),
          ),
          COL.needle,
        );
        const nb = seg(6, 4);
        for (let i = 0; i <= nb; i++) {
          const t = i / nb;
          dot(dx * t, ry - 0.1 + dy * t, gz + 0.1, LIGHT.bulb, 0.32, rnd());
        }
      }
      s.add(box, at(M(0, ry - 0.2, gz + 0.08, 0, 0.26, 0.3, 0.06)), COL.red);
    }
    if (detail > 1) {
      for (const sx of [-1, 1])
        s.add(
          box,
          at(
            M(sx * (W / 2 + 0.02), H / 2 + 0.2, D / 2 + 0.02, 0, 0.12, H, 0.12),
          ),
          COL.pineDark,
        );
      for (let i = 0; i < 3; i++)
        s.add(
          box,
          at(
            M(
              -0.9 + i * 0.9,
              1.4,
              D / 2 + 0.05 - rnd() * 0.15,
              0,
              0.5,
              0.26 + rnd() * 0.2,
              0.3,
            ),
          ),
          pick(COL.goods),
        );
    }
    // Warm lit interior and counter.
    if (far) {
      // Far: the lit front is one warm sprite, the gable a few bulbs.
      dot(0, 1.6, D / 2 + 0.3, LIGHT.inside, 2.6);
      dot(0, ry - 0.1, D / 2 + 0.7, LIGHT.bulb, 0.9, rnd());
    } else if (detail > 0) {
      z.shine.add(
        box,
        at(M(0, 1.55, -D / 2 + 0.12, 0, W - 0.3, 1.1, 0.04)),
        LIGHT.inside,
      );
      z.shine.add(
        box,
        at(M(0, H - 0.08, D / 2 - 0.3, 0, W - 0.4, 0.05, 0.12)),
        LIGHT.counter,
      );
      // Fairy-light fringe hanging off the counter.
      const nf = seg(10, 6);
      for (let i = 0; i < nf; i++)
        dot(
          -W / 2 + 0.1 + ((i + 0.5) / nf) * (W - 0.2),
          1.12 - (i % 2) * 0.12,
          D / 2 + 0.33,
          LIGHT.bulbWhite,
          0.22,
          rnd(),
        );
    } else
      z.shine.add(
        box,
        at(M(0, 1.72, D / 2 + 0.01, 0, W - 0.3, 0.95, 0.02)),
        LIGHT.inside,
      );
    v.set(0, 1.3, D / 2 + 1.4).applyMatrix4(base);
    pool(z, v.x, v.z, 2.6, 0.85);
    if (k >= 0) rubble(z, at, k, W, D, wall, roofCol);
    KID = 0;
  }

  // DC41: the wreck of chalet k, shown only once smashed: the split deck,
  // two wall panels thrown flat, a roof slab slid off the heap, snapped
  // posts, the broken gable, scattered planks, goods and a dead garland. No
  // lights. Seeded from k so near, far and every peer show the same heap.
  function rubble(z, at, k, W, D, wall, roofCol) {
    KID = -(k + 1);
    let rs = ((k + 1) * 7919) % 2147483646 || 1;
    const dr = () => (rs = (rs * 16807) % 2147483647) / 2147483647,
      sg = () => dr() - 0.5,
      s = z.solid;
    s.add(box, at(M(0, 0.08, 0, sg() * 0.15, W + 0.1, 0.16, D + 0.1, 0, sg() * 0.06)), COL.timberDark);
    s.add(box, at(M(-0.65, 0.3, 0.15, sg() * 0.8, 2.4, 0.1, 1.7, sg() * 0.3, 0.22)), wall);
    s.add(box, at(M(0.7, 0.36, -0.3, sg() * 0.8, 2.2, 0.1, 1.6, sg() * 0.35, -0.28)), wall);
    s.add(
      box,
      at(M(0.35 + sg() * 0.4, 0.62, 0.1, 0.5 + sg() * 0.6, 1.9, 0.08, 2.3, 0.18, 0.38)),
      roofCol,
    );
    if (!far && !mobile)
      s.add(
        box,
        at(M(-1.0, 0.24, -0.9, sg() * 1.2, 1.3, 0.07, 1.2, -0.2, -0.15)),
        roofCol,
      );
    for (const sx of [-1, 1])
      s.add(
        box,
        at(M(sx * (W / 2 - 0.08), 0.35 + dr() * 0.2, -D / 2 + 0.1, 0, 0.14, 0.7 + dr() * 0.4, 0.14, sg() * 0.4, sg() * 0.4)),
        COL.timberDark,
      );
    s.add(
      prism,
      at(M(0.1, 0.2, D / 2 + 0.2, 1.2 + sg(), 1.1, 0.55, 1.5, 0.3, 0.2)),
      wall,
    );
    const np = far ? 3 : seg(7, 4);
    for (let i = 0; i < np; i++)
      s.add(
        box,
        at(
          M(
            sg() * (W + 1.4),
            0.2 + dr() * 0.4,
            sg() * (D + 1.8),
            dr() * Math.PI,
            0.18,
            0.06,
            1.0 + dr() * 1.3,
            sg() * 0.4,
            sg() * 0.3,
          ),
        ),
        i % 3 ? COL.timber : COL.timberLight,
      );
    if (far) return;
    for (let i = 0; i < seg(4, 2); i++) {
      const q = 0.18 + dr() * 0.16;
      s.add(
        box,
        at(M(sg() * W, q / 2 + 0.02, D / 2 + 0.4 + dr() * 1.0, dr() * 3, q, q, q)),
        COL.goods[Math.floor(dr() * COL.goods.length)],
      );
    }
    s.add(
      cyl5o,
      at(M(sg() * 1.2, 0.16, D / 2 + 0.9, 0.4 + sg(), 0.1, 2.4, 0.1, Math.PI / 2)),
      COL.needleDark,
    );
    s.add(box, at(M(sg(), 0.1, D / 2 + 1.1, dr() * 3, 0.26, 0.2, 0.08, 1.3)), COL.red);
  }

  // DC41 MARKET: each chalet is one stall with a fixed footprint (the row's
  // old outline cut at the pitch, so the routes are unchanged) and a stable
  // id "paris-market-<n>" in layout order. The layout does not depend on the
  // device or the LOD, so ids match on every peer and the far build reuses
  // them. setSmashed only flips what is drawn; SIM owns collision (DC38).
  const stalls = [],
    stallAt = new Map();
  const stallKey = (x, zz) => x.toFixed(2) + "," + zz.toFixed(2);
  function stallOf(x, zz, yaw, hw, hd) {
    const key = stallKey(x, zz);
    if (stallAt.has(key)) return stallAt.get(key);
    const k = stalls.length;
    if (k >= MAX_STALLS) return -1;
    stalls.push({ x, z: zz });
    stallAt.set(key, k);
    const c = Math.abs(Math.cos(yaw)),
      sn = Math.abs(Math.sin(yaw)),
      ex = hw * c + hd * sn,
      ez = hw * sn + hd * c;
    footprints.push(
      prepare([x - ex, zz - ez, x + ex, zz - ez, x + ex, zz + ez, x - ex, zz + ez], {
        h: 3.4,
        kioskId: "paris-market-" + k,
        setSmashed(on) {
          smash.value[k >> 2].setComponent(k & 3, on ? 1 : 0);
          packVer++;
        },
      }),
    );
    return k;
  }
  // The stall whose chalet stands within 3.2 m of (x, zz), or -1.
  function stallNear(x, zz) {
    let best = -1,
      bd = 3.2;
    stalls.forEach((c, i) => {
      const d = Math.hypot(c.x - x, c.z - zz);
      if (d < bd) ((bd = d), (best = i));
    });
    return best;
  }

  // A row of chalets along local x, fronts facing +z by yaw; one stall each.
  function chaletRow(z, x0, x1, zz, faceSouth, detail, along = "x") {
    const pitch = 3.35,
      n = Math.max(1, Math.floor((x1 - x0) / pitch));
    const yaw =
      along === "x"
        ? faceSouth
          ? 0
          : Math.PI
        : faceSouth
          ? Math.PI / 2
          : -Math.PI / 2;
    for (let i = 0; i < n; i++) {
      const u = x0 + pitch / 2 + i * pitch + (x1 - x0 - n * pitch) / 2,
        cx = along === "x" ? u : zz,
        cz = along === "x" ? zz : u;
      // Built on the near pass (collect); the far pass finds the same stall.
      const k = collect
        ? stallOf(cx, cz, yaw, pitch / 2, 1.35)
        : (stallAt.get(stallKey(cx, cz)) ?? -1);
      chalet(z, cx, cz, yaw, detail, k);
    }
  }

  // Bare tree wrapped in warm fairy lights (as the Tuileries and
  // Champs-Elysees plane trees are each winter).
  function litTree(z, x, zz, h = 7.5) {
    const s = z.solid;
    reseed(x, zz);
    const lean = rnd() * 6.28;
    s.add(cyl5o, M(x, h * 0.25, zz, 0, 0.18, h * 0.5, 0.18), COL.bark);
    const nBr = seg(5, 4),
      nDots = far ? seg(30, 18) : seg(70, 38),
      ends = [];
    for (let i = 0; i < nBr; i++) {
      const a = lean + (i / nBr) * 6.28,
        tilt = 0.55 + rnd() * 0.3,
        len = h * (0.42 + rnd() * 0.12),
        y0 = h * 0.45;
      const cx = x + Math.sin(a) * Math.sin(tilt) * len * 0.5,
        cy = y0 + Math.cos(tilt) * len * 0.5,
        cz = zz + Math.cos(a) * Math.sin(tilt) * len * 0.5;
      // Cylinder axis is y; tilt about x then yaw.
      s.add(cyl5o, M(cx, cy, cz, a, 0.09, len, 0.09, tilt), COL.bark);
      ends.push([
        x,
        y0,
        zz,
        x + Math.sin(a) * Math.sin(tilt) * len,
        y0 + Math.cos(tilt) * len,
        zz + Math.cos(a) * Math.sin(tilt) * len,
      ]);
    }
    for (let i = 0; i < nDots; i++) {
      const e = ends[i % ends.length],
        t = 0.25 + rnd() * 0.85,
        j = 0.9 * t;
      z.dots.add(
        e[0] + (e[3] - e[0]) * t + (rnd() - 0.5) * j * 1.6,
        e[1] + (e[4] - e[1]) * t + (rnd() - 0.5) * j,
        e[2] + (e[5] - e[2]) * t + (rnd() - 0.5) * j * 1.6,
        LIGHT.bulbWhite,
        far ? 0.45 : 0.28,
        rnd(),
      );
    }
    z.dots.add(x, h * 0.72, zz, [0.2, 0.14, 0.06], h * 0.9);
    pool(z, x, zz, 3.2, 0.6);
  }

  // A helix strip of light round a cone (lit material is front-sided; the
  // winding faces outwards).
  function helixRibbon(x, zz, h, r, turns, w, n, phase) {
    const pos = [],
      nor = [],
      idx = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        a = phase + t * turns * 6.28318,
        rr = r * (1 - t) * 1.05 + 0.16,
        y = 1.5 + t * (h - 2.4),
        sx = Math.sin(a),
        cz = Math.cos(a);
      pos.push(
        x + sx * rr,
        y - w / 2,
        zz + cz * rr,
        x + sx * rr,
        y + w / 2,
        zz + cz * rr,
      );
      nor.push(sx, 0, cz, sx, 0, cz);
      if (i < n) {
        const k = i * 2;
        idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    return g;
  }

  // ---- DC41 RIDE: smashable firs and carousel -------------------------------
  // Each decorated fir and the carousel base are vertex ranges inside the
  // zone batches (near and far), with a collapsed wreck baked next to them.
  // setSmashed swaps the ranges: BATCH DC41 index compaction (packInit) drops
  // the hidden range from the index buffer, so neither state submits the
  // other's indices or costs a draw call. The turning ride is part of the
  // forecourt batches (intact range of the carousel) and hides with it.
  const wrecks = new Map(); // id -> { on, ride }
  const wreckOf = (id) => {
    let e = wrecks.get(id);
    if (!e) wrecks.set(id, (e = { on: false, ride: null }));
    return e;
  };
  const binVerts = (b) =>
    b.parts.reduce((n, p) => n + p.attributes.position.count, 0);
  const wreckMark = (z) => [
    binVerts(z.solid),
    binVerts(z.shine),
    binVerts(z.pools),
    z.dots.size.length,
  ];
  // Everything added to `z` since `from` belongs to `id` (intact or wreck).
  function wreckClaim(z, id, wreck, from) {
    const to = wreckMark(z),
      e = wreckOf(id);
    [z.solid, z.shine, z.pools, z.dots].forEach((bin, i) => {
      if (to[i] > from[i])
        wreckTrack(bin, i === 3, { e, wreck, a: from[i], b: to[i] });
    });
  }
  // The bin's vertex ranges per owner; finish() hands them to packInit.
  function wreckTrack(bin, dots, r) {
    if (!bin.wreckRanges) bin.wreckRanges = [];
    bin.wreckRanges.push(r);
  }
  // Footprint contract (game.js syncKiosks): stable kioskId, setSmashed(on).
  function wreckable(fp, id) {
    const e = wreckOf(id);
    fp.kioskId = id;
    fp.setSmashed = (on) => {
      on = !!on;
      if (on === e.on) return;
      e.on = on;
      packVer++;
      if (e.ride) e.ride.visible = !on;
    };
    return fp;
  }
  // The wreck's own random stream, so the intact art keeps its seeds.
  const wreckRnd = (x, zz) => {
    let w = (Math.abs(Math.floor(x * 517.1 + zz * 1301.9)) % 2147483645) + 1;
    return () => (w = (w * 48271) % 2147483647) / 2147483647;
  };
  const dimmed = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

  // A felled fir: cracked planter, splintered stump, the lower crown keeled
  // over, the snapped top on the paving with its star, baubles and needles
  // strewn about and a few garland bulbs still flickering.
  function firWreck(z, x, zz, h, r) {
    const s = z.solid,
      rn = wreckRnd(x, zz),
      // Champ de Mars firs fall along the aisle onto the lawn between the
      // stall rows; the forecourt fir any way the seed says.
      a0 = rn() * 6.28,
      a = x > 150 ? (zz < 48 ? 0.12 : Math.PI + 0.12) : a0,
      fx = Math.sin(a),
      fz = Math.cos(a),
      rx = fz,
      rz = -fx;
    s.add(
      cyl(1, 1, 8),
      M(x, 0.28, zz, Math.PI / 8, r * 0.45, 0.56, r * 0.45, 0.07, -0.05),
      COL.carRed,
    );
    for (let i = 0; i < (far ? 3 : 5); i++) {
      const b = a + 1.2 + i * 1.1 + rn() * 0.4,
        d = r * (0.55 + rn() * 0.35);
      s.add(
        box,
        M(
          x + Math.sin(b) * d,
          0.12,
          zz + Math.cos(b) * d,
          b,
          0.55,
          0.3 + rn() * 0.2,
          0.12,
          1.2,
          rn() - 0.5,
        ),
        COL.carRed,
      );
    }
    if (!far)
      s.add(
        cyl(1, 1, 8, true),
        M(x - fx * 0.6, 0.25, zz - fz * 0.6, 0, r * 0.46, 0.1, r * 0.46, 0.3),
        COL.gold,
      );
    s.add(cyl5o, M(x, 0.85, zz, 0, 0.3, 0.9, 0.3), COL.trunk);
    s.add(coneT, M(x, 1.5, zz, 0.5, 0.28, 0.5, 0.28, 0.25), COL.trunk);
    // Lower crown keeled over towards `a`, its tiers squashed into the paving.
    const H = h * 0.5,
      p = 1.25;
    for (let i = 0; i < (far ? 2 : 3); i++) {
      const t = i / 3,
        rr = r * (1 - t * 0.55),
        len = H * (1 - t * 0.35),
        off = 0.6 + t * H * 0.5,
        cx = x + fx * (off + Math.sin(p) * len * 0.5),
        cz = zz + fz * (off + Math.sin(p) * len * 0.5);
      s.add(
        coneT,
        M(cx, 0.4 + Math.cos(p) * len * 0.5, cz, a, rr, len, rr * 0.7, p, i * 0.3),
        i % 2 ? COL.needle : COL.firDark,
      );
    }
    // The snapped top, lying a little askew beyond it.
    const b = a + 0.55 * (rn() < 0.5 ? -1 : 1),
      bx = Math.sin(b),
      bz = Math.cos(b),
      tx = x + fx * (H + 0.8) + rx * 0.9,
      tz = zz + fz * (H + 0.8) + rz * 0.9,
      tl = h * 0.36,
      tr = r * 0.42;
    s.add(
      coneT,
      M(tx + bx * tl * 0.5, tr * 0.6, tz + bz * tl * 0.5, b, tr, tl, tr * 0.75, Math.PI / 2, 0.4),
      COL.needle,
    );
    const ex = tx + bx * (tl + 0.5),
      ez = tz + bz * (tl + 0.5);
    s.add(coneT, M(ex, 0.3, ez, b + 0.4, 0.5, 1.6, 0.4, Math.PI / 2), COL.needleTip);
    s.add(oct, M(ex + bx * 1.2, 0.25, ez + bz * 1.2, b, 0.7, 0.7, 0.2, 1.45), COL.gold);
    z.dots.add(ex + bx * 1.2, 0.4, ez + bz * 1.2, dimmed(LIGHT.star, 0.45), 1.2, rn());
    // Needles and branches knocked loose.
    for (let i = 0; i < (far ? 3 : seg(9, 6)); i++) {
      const c = rn() * 6.28,
        d = r * (0.8 + rn() * 1.3);
      s.add(
        coneT,
        M(x + Math.sin(c) * d, 0.2, zz + Math.cos(c) * d, c, 0.45 + rn() * 0.4, 1.1 + rn(), 0.25, Math.PI / 2),
        rn() < 0.5 ? COL.needle : COL.firDark,
      );
    }
    // Baubles rolled away across the paving, a few still catching the light.
    const nb = far ? 5 : seg(16, 10);
    for (let i = 0; i < nb; i++) {
      const c = a + (rn() - 0.5) * 3,
        d = r * 0.6 + rn() * (H + 2),
        bx2 = x + Math.sin(c) * d,
        bz2 = zz + Math.cos(c) * d,
        red = i % 3 !== 0;
      s.add(ico, M(bx2, 0.24, bz2, 0, 0.26, 0.24, 0.26), red ? COL.carRed : COL.gold);
      if (i % 3 === 1)
        z.dots.add(bx2, 0.35, bz2, dimmed(red ? LIGHT.red : LIGHT.gold, 0.8), 0.5);
    }
    // The garland draped over the fallen crown: some bulbs live, most dead.
    const nd = far ? 10 : seg(34, 20);
    for (let i = 0; i < nd; i++) {
      const t = i / nd,
        d = 0.8 + t * (H + tl),
        side = Math.sin(t * 19) * r * 0.6 * (1 - t * 0.6);
      z.dots.add(
        x + fx * d + rx * side,
        0.5 + (1 - t) * 1.2 + rn() * 0.4,
        zz + fz * d + rz * side,
        i % 3 ? [0.5, 0.33, 0.13] : LIGHT.bulb,
        far ? 0.6 : 0.36,
        i % 3 ? -1 : rn(),
      );
    }
    z.dots.add(x + fx * H * 0.6, 1, zz + fz * H * 0.6, [0.12, 0.08, 0.03], h * 0.55);
  }

  // Tall fir with tiers, baubles, a gold ribbon, a spiral of bulbs, a star
  // and a planter. Sized so it still reads as a decorated, lit tree from the
  // play camera 40-90 m away.
  function bigFir(z, x, zz, h, r) {
    // DC46 FIRS: a "tree-" id from the fir's own spot, so it is the same in
    // the near and far zones, on phones and desktops, whatever the build
    // order. game.js treats "tree-" as scenery: no points, no market credit.
    const id = `tree-paris-fir-${Math.round(x)}-${Math.round(zz)}`,
      mark0 = wreckMark(z);
    KID = 0; // DC41 RIDE: firs hide by their own ranges, never by a stall flag
    reseed(x, zz);
    const s = z.solid;
    s.add(
      cyl(1, 1, 8),
      M(x, 0.45, zz, Math.PI / 8, r * 0.45, 0.9, r * 0.45),
      COL.carRed,
    );
    if (!far)
      s.add(
        cyl(1, 1, 8, true),
        M(x, 0.78, zz, Math.PI / 8, r * 0.46, 0.1, r * 0.46),
        COL.gold,
      );
    s.add(cyl5o, M(x, 1.5, zz, 0, 0.3, 1.6, 0.3), COL.trunk);
    const tiers = far ? 4 : seg(10, 6);
    for (let i = 0; i < tiers; i++) {
      const t = i / tiers,
        y0 = 1.2 + t * (h - 2.6),
        rr = r * (1 - t * 0.86),
        th = ((h - 1.4) / tiers) * 2.1;
      s.add(
        coneT,
        M(x, y0 + th / 2, zz, i * 0.7, rr, th, rr),
        i % 2 ? COL.needle : COL.firDark,
      );
    }
    s.add(coneT, M(x, h - 0.9, zz, 0, r * 0.18, 1.8, r * 0.18), COL.needleTip);
    // Star of two crossed octahedra.
    if (!far) {
      z.shine.add(oct, M(x, h + 0.4, zz, 0, 0.85, 0.85, 0.2), LIGHT.star);
      z.shine.add(
        oct,
        M(x, h + 0.4, zz, 0, 0.58, 0.58, 0.22, 0, Math.PI / 4),
        LIGHT.star,
      );
      // Two counter-wound gold ribbons: the lit band that makes it read as
      // dressed rather than a dark cone at play distance.
      const nr = seg(110, 64);
      for (const [turns, ph] of [
        [4.5, 0],
        [4.5, Math.PI],
      ]) {
        const g = helixRibbon(
          x,
          zz,
          h,
          r,
          turns,
          Math.max(0.28, r * 0.11),
          nr,
          ph,
        );
        z.shine.add(g, null, LIGHT.ribbon);
        g.dispose();
      }
    }
    z.dots.add(x, h + 0.4, zz, LIGHT.star, far ? 3.2 : 2.2);
    z.dots.add(x, h + 0.4, zz, [0.6, 0.44, 0.15], 4.6);
    // Baubles on the cone surface.
    const nb = far ? 16 : seg(48, 26);
    for (let i = 0; i < nb; i++) {
      const t = 0.05 + rnd() * 0.85,
        a = rnd() * 6.28,
        rr = r * (1 - t) * 0.95 + 0.12,
        y = 1.6 + t * (h - 2);
      const bx = x + Math.sin(a) * rr,
        bz = zz + Math.cos(a) * rr,
        col = i % 3 ? LIGHT.red : LIGHT.gold;
      if (mobile || far) z.dots.add(bx, y, bz, col, far ? 0.9 : 0.62);
      else z.shine.add(ico, M(bx, y, bz, 0, 0.26, 0.26, 0.26), col, { tw: -1 });
    }
    // Spiral garland of warm bulbs, big enough to read from the play camera.
    const nd = far ? seg(90, 60) : seg(300, 170),
      turns = 9;
    for (let i = 0; i < nd; i++) {
      const t = i / nd,
        a = t * turns * 6.28,
        rr = r * (1 - t) * 1.02 + 0.12,
        y = 1.5 + t * (h - 1.9);
      z.dots.add(
        x + Math.sin(a) * rr,
        y,
        zz + Math.cos(a) * rr,
        LIGHT.bulb,
        far ? 0.8 : seg(0.5, 0.6),
        rnd(),
      );
    }
    z.dots.add(x, h * 0.45, zz, [0.34, 0.24, 0.1], h * 1.15);
    pool(z, x, zz, r * 2.2, 1.2);
    wreckClaim(z, id, false, mark0);
    const mark1 = wreckMark(z);
    firWreck(z, x, zz, h, r);
    wreckClaim(z, id, true, mark1);
    if (collect)
      footprints.push(
        wreckable(prepare(disc(x, zz, r * 0.9, 10), { h }), id),
      );
  }

  // A string of bulbs on a catenary between two points.
  function bulbString(
    z,
    ax,
    ay,
    az,
    bx,
    by,
    bz,
    n,
    sag = 0.8,
    col = LIGHT.bulb,
  ) {
    reseed(ax, az);
    if (far) n = Math.max(3, Math.round(n / 3));
    // DC41: a string tied to a chalet falls with it; one spanning two
    // chalets loses the half on the smashed side.
    const ka = stallNear(ax, az),
      kb = stallNear(bx, bz);
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        k = ka < 0 ? kb : kb < 0 ? ka : t < 0.5 ? ka : kb;
      z.dots.add(
        ax + (bx - ax) * t,
        ay + (by - ay) * t - Math.sin(t * Math.PI) * sag,
        az + (bz - az) * t,
        col,
        far ? 0.6 : 0.32,
        rnd(),
        k + 1,
      );
    }
  }

  function disc(x, zz, r, n) {
    const p = [];
    for (let i = 0; i < n; i++)
      p.push(
        x + Math.cos((i / n) * 6.28318) * r,
        zz + Math.sin((i / n) * 6.28318) * r,
      );
    return p;
  }

  // ---- level of detail -------------------------------------------------------
  // A zone is built twice: rich (near) and a cheap stand-in (far: no pools, no
  // glazing meshes, glows as sprites) with the same layout. update() shows one
  // by the camera's distance to the zone's ground rectangle, so the far zone
  // costs about a third of the indices and one draw call less. Nothing here
  // casts shadows (PERF DC35): the chalets and carousel cost two shadow-pass
  // calls for contact shading the blue-hour key light barely shows.
  const lods = [];
  // BATCH DC41: batches to compact ({ mesh, ranges, dots }) and the smash
  // state version they were last packed for.
  const packList = [];
  let packVer = 0;
  function lodZone(name, build) {
    far = false;
    collect = true;
    const zn = zone(name);
    build(zn);
    const near = finish(zn, false);
    far = true;
    collect = false;
    const zf = zone(name + "-far");
    build(zf);
    const farG = finish(zf, false);
    far = false;
    collect = true;
    farG.visible = false;
    const box = new T.Box3().setFromObject(near);
    const L = { near, far: farG, box, isFar: false };
    lods.push(L);
    return L;
  }
  function updateLods(camera) {
    if (!camera) return;
    const cx = camera.position.x,
      cz = camera.position.z;
    for (const L of lods) {
      const dx = Math.max(L.box.min.x - cx, 0, cx - L.box.max.x),
        dz = Math.max(L.box.min.z - cz, 0, cz - L.box.max.z),
        d = Math.hypot(dx, dz),
        isFar = d > LOD_FAR + (L.isFar ? -6 : 6);
      if (isFar !== L.isFar) {
        L.isFar = isFar;
        L.near.visible = !isFar;
        L.far.visible = isFar;
      }
    }
  }

  // Carousel plinth, bollards and ticket kiosk: static, so merged into the
  // forecourt zone (one call fewer than its own mesh, and the kiosk light no
  // longer turns with the ride).
  const R = CAROUSEL.r,
    gate = Math.atan2(SPAWN.x - CAROUSEL.x, SPAWN.z - CAROUSEL.z);
  const RIDE_ID = "paris-market-carousel";
  // The carousel after a landing: the striped canopy slumped over a cracked
  // plinth, the drum split, gilt poles bent every way, horses and a biplane
  // thrown on their sides, the cupola rolled off, valance panels and the
  // toppled ticket kiosk on the paving, a broken string of bulbs, some still
  // lit. Local coords through `at` (carousel centre on the ground).
  function carouselWreck(z, at, kx, kz) {
    const s = z.solid,
      rn = wreckRnd(CAROUSEL.x, CAROUSEL.z),
      rs = far ? 12 : seg(24, 16);
    s.add(
      cyl(1, 1, rs),
      at(M(0, 0.12, 0, 0, R + 0.9, 0.26, R + 0.9, 0.03, -0.02)),
      COL.stone,
    );
    for (let i = 0; i < (far ? 3 : seg(7, 5)); i++) {
      const a = rn() * 6.28,
        d = R + 0.9 + rn() * 1.4;
      s.add(
        box,
        at(M(Math.sin(a) * d, 0.15, Math.cos(a) * d, a, 0.8 + rn() * 0.6, 0.3, 0.5, rn() * 0.4, rn() * 0.4)),
        rn() < 0.5 ? COL.stone : COL.stoneDark,
      );
    }
    // Platform dropped and canted, the drum split on it.
    s.add(cyl(1, 1, rs), at(M(0, 0.55, 0, 0, R, 0.16, R, 0.16, 0.08)), COL.carRed);
    if (!far)
      s.add(cyl(1, 1, rs, true), at(M(0, 0.55, 0, 0, R + 0.02, 0.18, R + 0.02, 0.16, 0.08)), COL.gold);
    s.add(cyl(1, 1, 12), at(M(-0.4, 1.0, 0.3, 0.4, 1.55, 1.5, 1.55, 0.35, 0.1)), COL.cream);
    s.add(cyl(1, 1, 10), at(M(-2.6, 0.9, 2.2, 1.1, 1.2, 2.2, 1.2, Math.PI / 2, 0.2)), COL.cream);
    if (!far)
      for (let i = 0; i < 3; i++) {
        const a = 0.8 + i * 0.9;
        z.shine.add(
          box,
          at(M(Math.sin(a) * 1.5 - 0.4, 1.1, Math.cos(a) * 1.5 + 0.3, a, 0.6, 1.1, 0.03, 0.35)),
          dimmed(LIGHT.mirror, 0.55),
        );
      }
    // Gilt poles bent every way out of the wreck.
    for (let i = 0; i < (far ? 4 : seg(10, 7)); i++) {
      const a = (i / 10) * 6.28 + rn() * 0.4,
        d = R - 1.5 - rn() * 1.2;
      s.add(
        cyl6,
        at(M(Math.sin(a) * d, 1.3, Math.cos(a) * d, a + rn() * 2, 0.05, 2.6, 0.05, 0.5 + rn() * 0.8)),
        COL.gold,
      );
    }
    // The canopy slumped onto it, its gilt rim with it.
    const cm = M(0.9, 1.7, -0.5, 0.3, 1, 1, 1, 0.3, -0.18);
    s.add(stripedCone(R + 0.5, 2.0, rs, COL.cream, COL.carRed), at(cm), COL.cream);
    if (!far)
      s.add(cyl(1, 1, rs, true), at(cm.clone().multiply(M(0, -0.05, 0, 0, R + 0.3, 0.1, R + 0.3))), COL.gold);
    // Cupola and finial rolled off onto the paving.
    const ux = R + 1.9,
      uz = 2.2;
    s.add(cyl(1, 1, 10), at(M(ux, 0.55, uz, 0.6, 0.55, 0.7, 0.55, Math.PI / 2)), COL.cream);
    s.add(cone(10), at(M(ux + 0.75, 0.6, uz + 0.5, 0.6, 0.75, 0.75, 0.75, Math.PI / 2, 0.3)), COL.carRed);
    s.add(ico, at(M(ux + 1.5, 0.18, uz + 1.0, 0, 0.16, 0.2, 0.16)), COL.gold);
    s.add(box, at(M(ux + 2.1, 0.03, uz + 1.2, 0.9, 0.5, 0.03, 0.3)), COL.carRed);
    // Valance panels torn off and strewn about.
    for (let i = 0; i < (far ? 3 : seg(9, 6)); i++) {
      const a = rn() * 6.28,
        d = R + 0.8 + rn() * 2.2;
      s.add(
        box,
        at(M(Math.sin(a) * d, 0.06 + rn() * 0.2, Math.cos(a) * d, a + rn(), 1.6, 0.06, 0.75, rn() * 0.3, rn() * 0.3)),
        i % 2 ? COL.cream : COL.carRed,
      );
    }
    // Horses on their sides (and a biplane nose down).
    for (let i = 0; i < (far ? 2 : seg(7, 4)); i++) {
      const a = i * 1.7 + rn() * 0.6,
        d = R - 0.4 + rn() * 2.6,
        col = pickW(rn, COL.horse),
        m = at(M(Math.sin(a) * d, 0.36, Math.cos(a) * d, a + rn() * 3, 1, 1, 1, 0, 1.45));
      const p = (k, c = col) =>
        s.add(horseBits[k], m.clone().multiply(horseMx[k]), c);
      p(0);
      p(1);
      if (!far) (p(2), p(3), p(4), p(5, COL.gold));
    }
    if (!far) {
      const m = at(M(-R + 0.5, 0.9, -1.8, 2.2, 1, 1, 1, 0.7, 0.3));
      s.add(cyl6, m.clone().multiply(M(0, 0, 0, 0, 0.28, 1.6, 0.28, Math.PI / 2)), COL.carRed);
      s.add(box, m.clone().multiply(M(0.3, 0.3, 0.2, 0, 2.0, 0.05, 0.45, 0, 0.35)), COL.cream);
      s.add(box, m.clone().multiply(M(-0.4, -0.2, 0.2, 0, 1.4, 0.05, 0.45, 0, -0.5)), COL.cream);
      // Bollards knocked flat.
      for (let i = 0; i < 4; i++) {
        const a = gate + 1 + i * 1.3;
        s.add(cyl6, at(M(Math.sin(a) * (R + 1.1), 0.08, Math.cos(a) * (R + 1.1), a + 1, 0.06, 0.8, 0.06, Math.PI / 2)), COL.gold);
      }
    }
    // The ticket kiosk toppled, its roof beside it.
    const ka = gate + 1.9;
    s.add(cyl(1, 1, 8), at(M(kx + Math.sin(ka) * 1.1, 0.75, kz + Math.cos(ka) * 1.1, ka, 0.8, 2.4, 0.75, Math.PI / 2)), COL.carGreen);
    s.add(cone(8), at(M(kx - Math.sin(ka) * 0.9, 0.5, kz - Math.cos(ka) * 0.9, ka, 1.05, 0.7, 1.05, 2.2)), COL.carGreen);
    z.dots.add(CAROUSEL.x + kx, 0.6, CAROUSEL.z + kz, dimmed(LIGHT.counter, 0.5), 1.4, rn());
    // A broken string of bulbs draped round the wreck, a third still lit.
    const nb = far ? 14 : seg(48, 28);
    for (let i = 0; i < nb; i++) {
      const a = (i / nb) * 6.28,
        d = R + 0.4 + Math.sin(i * 1.7) * 0.6,
        y = 0.25 + Math.abs(Math.sin(a * 2.5 + 0.7)) * 2.2;
      z.dots.add(
        CAROUSEL.x + Math.sin(a) * d,
        y,
        CAROUSEL.z + Math.cos(a) * d,
        i % 3 ? [0.45, 0.3, 0.12] : LIGHT.bulb,
        far ? 0.6 : 0.34,
        i % 3 ? -1 : rn(),
      );
    }
    z.dots.add(CAROUSEL.x, 1.5, CAROUSEL.z, [0.14, 0.09, 0.035], 10);
  }
  // A thrown horse: body, neck, head, two legs, pole stub (local, facing +z).
  const horseBits = [new T.SphereGeometry(1, 6, 4), box, box, box, box, cyl6];
  const horseMx = [
    M(0, 0, 0, 0, 0.3, 0.34, 0.72),
    M(0, 0.36, 0.5, 0, 0.2, 0.62, 0.26, -0.55),
    M(0, 0.66, 0.78, 0, 0.18, 0.2, 0.44, 0.45),
    M(0.12, -0.15, 0.5, 0, 0.09, 0.55, 0.09, -1.05),
    M(-0.12, -0.38, -0.45, 0, 0.09, 0.58, 0.09, 0.42),
    M(0, 0.7, 0, 0, 0.045, 1.2, 0.045, 0, 0.6),
  ];
  const pickW = (rn, a) => a[Math.floor(rn() * a.length)];

  function carouselBase(z) {
    const rs = far ? 12 : seg(28, 18),
      at = (mx) => M(CAROUSEL.x, 0, CAROUSEL.z).multiply(mx),
      s = z.solid,
      mark0 = wreckMark(z);
    KID = 0; // DC41 RIDE: as bigFir
    s.add(
      cyl(1, 1, rs),
      at(M(0, 0.18, 0, 0, R + 0.9, 0.36, R + 0.9)),
      COL.stone,
    );
    if (!far) {
      s.add(
        cyl(1, 1, rs),
        at(M(0, 0.44, 0, 0, R + 0.35, 0.18, R + 0.35)),
        COL.stoneDark,
      );
      const nBol = seg(14, 10);
      for (let i = 0; i < nBol; i++) {
        const a = (i / nBol) * 6.28 + 0.2;
        if (Math.abs(Math.atan2(Math.sin(a - gate), Math.cos(a - gate))) < 0.35)
          continue; // gate facing the spawn
        s.add(
          cyl6,
          at(
            M(
              Math.sin(a) * (R + 0.75),
              0.75,
              Math.cos(a) * (R + 0.75),
              0,
              0.06,
              0.8,
              0.06,
            ),
          ),
          COL.gold,
        );
      }
    }
    // Ticket kiosk by the gate.
    const kx = Math.sin(gate - 0.8) * (R + 3.4),
      kz = Math.cos(gate - 0.8) * (R + 3.4);
    s.add(cyl(1, 1, 8), at(M(kx, 1.2, kz, 0, 0.8, 2.4, 0.8)), COL.carGreen);
    s.add(cone(8), at(M(kx, 2.75, kz, 0, 1.05, 0.7, 1.05)), COL.carGreen);
    if (far)
      z.dots.add(CAROUSEL.x + kx, 1.55, CAROUSEL.z + kz, LIGHT.counter, 1.8);
    else {
      s.add(ico, at(M(kx, 3.2, kz, 0, 0.1, 0.14, 0.1)), COL.gold);
      z.shine.add(
        cyl(1, 1, 8, true),
        at(M(kx, 1.55, kz, 0, 0.82, 0.6, 0.82)),
        LIGHT.counter,
      );
    }
    pool(z, CAROUSEL.x, CAROUSEL.z, R * 2.1, 1.0);
    wreckClaim(z, RIDE_ID, false, mark0);
    const mark1 = wreckMark(z);
    carouselWreck(z, at, kx, kz);
    wreckClaim(z, RIDE_ID, true, mark1);
    if (collect)
      footprints.push(
        wreckable(
          prepare(disc(CAROUSEL.x, CAROUSEL.z, R + 0.9, 12), { h: 11.6 }),
          RIDE_ID,
        ),
      );
  }

  // ---- forecourt -----------------------------------------------------------
  const foreLod = lodZone("forecourt", (fore) => {
    // North row behind and left of the spawn (fronts face +z), south row by the
    // bridge walk (fronts face -z).
    chaletRow(fore, -27, 27, -17.5, true, seg(2, 1));
    chaletRow(fore, -27, 30, 67.8, false, seg(2, 1));
    // A short row along the west edge facing the spawn (fronts face +x).
    chaletRow(fore, 8, 32, -25.5, true, seg(2, 0), "z");
    bigFir(fore, FIR.x, FIR.z, FIR.h, FIR.r);
    carouselBase(fore);
    // Lit trees: along the north chalets, the south row, the forecourt corners.
    for (const [x, zz, h] of [
      [-26, -8, 7],
      [-26, 38, 7.5],
      [-25.5, 54, 7],
      [36, 64, 7.5],
      [43, 66, 7],
      [47, 0, 7.5],
    ])
      litTree(fore, x, zz, h);
    // Lanterns: the north and south promenades and the bridge walk.
    for (const x of [-20, -6, 8, 22]) globeLamp(fore, x, -10);
    for (const x of [-20, -6, 8, 22, 36]) globeLamp(fore, x, 61);
    for (const x of [34, 46])
      (globeLamp(fore, x, 37.5), globeLamp(fore, x, 59));
    // Bulb strings across the south promenade, chalet to chalet lanterns.
    for (const x of [-20, -6, 8, 22])
      bulbString(fore, x, 5.5, 61, x + 7, 3.4, 66.1, seg(14, 9), 0.5);
    for (const x of [-20, -6, 8])
      bulbString(fore, x, 5.5, -10, x + 7, 3.4, -15.7, seg(14, 9), 0.5);
  });
  const foreGroup = foreLod.near;

  // ---- BATCH DC41: index range compaction -----------------------------------
  // Every zone batch keeps its triangles (points for the dots) sorted into
  // buckets by owner (always shown; stall k standing or in rubble; a fir or
  // the carousel intact or wrecked) and by a CELL-metre ground square. Each
  // frame the shown LOD copies the buckets whose owner is in the matching
  // state and whose box meets the view frustum to the front of its index
  // buffer and cuts the draw range there. Rubble of standing stalls, the
  // standing parts of smashed ones and off-screen squares submit no indices,
  // and no state costs a draw call. The buffer is rewritten only when that
  // set changes (a smash, an LOD switch, a square entering or leaving view).
  const CELL = 12,
    SPIN_CELL = -9999;
  const spinBox = new T.Box3(
    new T.Vector3(CAROUSEL.x - R - 1.2, 0, CAROUSEL.z - R - 1.2),
    new T.Vector3(CAROUSEL.x + R + 1.2, 12.5, CAROUSEL.z + R + 1.2),
  );
  // Appends the carousel-local `add` (spin 1) to the batch of G named by
  // `suffix` (spin 0 for its own vertices), or makes that batch if the LOD
  // has none, and gives it the turning material.
  function spinInto(G, suffix, add, mat) {
    const dots = suffix === "-dots",
      na = add.attributes.position.count,
      a = add.clone(),
      box = spinBox.clone();
    a.setAttribute("spin", new T.BufferAttribute(new Float32Array(na).fill(1), 1));
    let m = G.children.find((c) => c.name.endsWith(suffix)),
      nz = 0,
      ent;
    if (m) {
      const g = m.geometry;
      nz = g.attributes.position.count;
      g.setAttribute("spin", new T.BufferAttribute(new Float32Array(nz), 1));
      if (a.attributes.bob && !g.attributes.bob)
        g.setAttribute("bob", new T.BufferAttribute(new Float32Array(nz).fill(-1), 1));
      g.computeBoundingBox();
      box.union(g.boundingBox);
      m.geometry = mergeGeometries([g, a]);
      g.dispose();
      a.dispose();
      ent = packList.find((p) => p.mesh === m);
    } else {
      m = dots ? new T.Points(a, mat) : new T.Mesh(a, mat);
      m.name = G.name + suffix;
      m.renderOrder = dots ? 3 : 0;
      G.add(m);
      ent = { mesh: m, ranges: [], dots };
      packList.push(ent);
    }
    m.material = mat;
    m.geometry.boundingBox = box;
    m.geometry.boundingSphere = box.getBoundingSphere(new T.Sphere());
    ent.ranges.push({ e: wreckOf(RIDE_ID), wreck: false, a: nz, b: nz + na });
  }

  const packs = [];
  function packInit({ mesh, ranges, dots }) {
    const g = mesh.geometry,
      pos = g.attributes.position.array,
      kid = g.attributes.kid.array,
      spin = g.attributes.spin?.array,
      size = dots ? g.attributes.psize.array : null,
      nv = pos.length / 3,
      src = g.index ? g.index.array : null,
      prim = dots ? 1 : 3,
      np = (src ? src.length : nv) / prim,
      vi = (i) => (src ? src[i] : i);
    // Owner of each vertex: 0 always, else an index into `owners`.
    const owners = [null],
      ownerKey = new Map(),
      own = new Uint16Array(nv),
      ownerFor = (key, o) => {
        if (!ownerKey.has(key)) (ownerKey.set(key, owners.length), owners.push(o));
        return ownerKey.get(key);
      };
    for (let v = 0; v < nv; v++) {
      const k = kid[v];
      if (k > 0.5) own[v] = ownerFor("s" + Math.round(k), { k: Math.round(k) - 1, wreck: false });
      else if (k < -0.5) own[v] = ownerFor("r" + Math.round(-k), { k: Math.round(-k) - 1, wreck: true });
    }
    for (const r of ranges) {
      const o = ownerFor((r.wreck ? "w" : "i") + [...wrecks.values()].indexOf(r.e), { e: r.e, wreck: r.wreck });
      own.fill(o, r.a, r.b);
    }
    // Bucket of each primitive: owner and the square of its first vertex.
    const bucketKey = new Map(),
      buckets = [],
      of = new Uint32Array(np);
    for (let p = 0; p < np; p++) {
      const v = vi(p * prim),
        sp = spin && spin[v] > 0.5,
        cx = sp ? SPIN_CELL : Math.floor(pos[v * 3] / CELL),
        cz = sp ? SPIN_CELL : Math.floor(pos[v * 3 + 2] / CELL),
        key = own[v] * 1e8 + (cx + 1e4) * 2e4 + (cz + 1e4);
      let b = bucketKey.get(key);
      if (b === undefined) {
        bucketKey.set(key, (b = buckets.length));
        buckets.push({ o: owners[own[v]], n: 0, at: 0, box: sp ? spinBox.clone() : new T.Box3(), sp });
      }
      of[p] = b;
      const B = buckets[b];
      B.n += prim;
      if (B.sp) continue;
      for (let j = 0; j < prim; j++) {
        const w = vi(p * prim + j),
          h = dots ? size[w] / 2 : 0;
        _v.set(pos[w * 3], pos[w * 3 + 1], pos[w * 3 + 2]);
        B.box.expandByPoint(_v.addScalar(h));
        B.box.expandByPoint(_v.addScalar(-2 * h));
      }
    }
    let at = 0;
    for (const B of buckets) {
      B.at = at;
      at += B.n;
      B.box.expandByScalar(1.5);
    }
    const sorted = new (nv > 65535 ? Uint32Array : Uint16Array)(np * prim),
      fill = buckets.map((B) => B.at);
    for (let p = 0; p < np; p++)
      for (let j = 0; j < prim; j++) sorted[fill[of[p]]++] = vi(p * prim + j);
    const idx = new T.BufferAttribute(sorted.slice(), 1);
    idx.setUsage(T.DynamicDrawUsage);
    g.setIndex(idx);
    packs.push({ mesh, g, idx, sorted, buckets, vis: new Uint8Array(buckets.length).fill(2), stamp: -1 });
  }
  const _v = new T.Vector3(),
    _pm = new T.Matrix4(),
    _fr = new T.Frustum(),
    _lastPm = new T.Matrix4();
  let packStamp = 0,
    lastVer = -1,
    hadCam = false;
  const shown = (o) =>
    !o ||
    (o.e
      ? o.e.on === o.wreck
      : (smash.value[o.k >> 2].getComponent(o.k & 3) > 0.5) === o.wreck);
  const drawn = (o) => {
    for (; o; o = o.parent) if (!o.visible) return false;
    return true;
  };
  function refreshPacks(camera) {
    if (camera) {
      camera.updateMatrixWorld();
      _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    }
    if (packVer !== lastVer || !!camera !== hadCam || (camera && !_pm.equals(_lastPm))) {
      packStamp++;
      lastVer = packVer;
      hadCam = !!camera;
      if (camera) (_lastPm.copy(_pm), _fr.setFromProjectionMatrix(_pm));
    }
    for (const P of packs) {
      if (P.stamp === packStamp || (camera && !drawn(P.mesh))) continue;
      P.stamp = packStamp;
      let changed = false;
      for (let i = 0; i < P.buckets.length; i++) {
        const B = P.buckets[i],
          v = shown(B.o) && (!camera || _fr.intersectsBox(B.box)) ? 1 : 0;
        if (v !== P.vis[i]) ((P.vis[i] = v), (changed = true));
      }
      if (!changed) continue;
      const arr = P.idx.array;
      let n = 0;
      for (let i = 0; i < P.buckets.length; i++) {
        const B = P.buckets[i];
        if (!P.vis[i]) continue;
        arr.set(P.sorted.subarray(B.at, B.at + B.n), n);
        n += B.n;
      }
      P.g.setDrawRange(0, n);
      if (n) {
        P.idx.clearUpdateRanges();
        P.idx.addUpdateRange(0, n);
        P.idx.needsUpdate = true;
      }
    }
  }

  // ---- carousel ------------------------------------------------------------
  const ride = new T.Group();
  ride.name = "paris-life-carousel";
  ride.position.set(CAROUSEL.x, 0, CAROUSEL.z);
  root.add(ride);
  {
    seed = 3512;
    const spin = new Bin(["bob"]),
      glow = new Bin(["tw"]),
      dots = new Dots(),
      rs = seg(28, 18);
    // Turning parts.
    spin.add(cyl(1, 1, rs), M(0, 0.62, 0, 0, R, 0.16, R), COL.carRed);
    spin.add(
      cyl(1, 1, rs, true),
      M(0, 0.62, 0, 0, R + 0.02, 0.18, R + 0.02),
      COL.gold,
    );
    spin.add(cyl(1, 1, 12), M(0, 2.2, 0, 0, 1.55, 3.0, 1.55), COL.cream);
    spin.add(
      cyl(1, 1, rs),
      M(0, 3.75, 0, 0, R - 0.25, 0.2, R - 0.25),
      COL.cream,
    );
    spin.add(
      cyl(1, 1, rs, true),
      M(0, 3.75, 0, 0, R - 0.22, 0.24, R - 0.22),
      COL.gold,
    );
    spin.add(
      new T.TorusGeometry(1, 0.035 / (R - 0.45), 4, rs),
      M(0, 4.6, 0, 0, R - 0.45, R - 0.45, R - 0.45, Math.PI / 2),
      COL.gold,
    );
    spin.add(cyl(1, 1, 10), M(0, 5.2, 0, 0, 1.25, 2.8, 1.25), COL.cream);
    // Mirror panels round both drums.
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 6.28;
      glow.add(
        box,
        M(Math.sin(a) * 1.57, 2.3, Math.cos(a) * 1.57, a, 0.62, 1.6, 0.03),
        LIGHT.mirror,
      );
      if (i % 2 === 0)
        glow.add(
          box,
          M(Math.sin(a) * 1.27, 5.2, Math.cos(a) * 1.27, a, 0.5, 1.4, 0.03),
          LIGHT.mirror,
        );
    }
    // Rails on the upper deck edge.
    const nRail = seg(16, 10);
    for (let i = 0; i < nRail; i++) {
      const a = (i / nRail) * 6.28;
      spin.add(
        box,
        M(
          Math.sin(a) * (R - 0.45),
          4.2,
          Math.cos(a) * (R - 0.45),
          a,
          0.05,
          0.8,
          0.05,
        ),
        COL.gold,
      );
    }
    // Horse: galloping, facing local +z; placed tangent to the ring.
    const horseBody = new T.SphereGeometry(1, 6, 4);
    const horse = (m, col, ph) => {
      const at = (mx) => m.clone().multiply(mx);
      const o = { bob: ph };
      spin.add(horseBody, at(M(0, 0, 0, 0, 0.3, 0.34, 0.72)), col, o);
      spin.add(box, at(M(0, 0.36, 0.5, 0, 0.2, 0.62, 0.26, -0.55)), col, o);
      spin.add(box, at(M(0, 0.66, 0.78, 0, 0.18, 0.2, 0.44, 0.45)), col, o);
      for (const sx of [-0.12, 0.12]) {
        spin.add(
          box,
          at(M(sx, -0.15, 0.5, 0, 0.09, 0.55, 0.09, -1.05)),
          col,
          o,
        );
        spin.add(
          box,
          at(M(sx, -0.38, -0.45, 0, 0.09, 0.58, 0.09, 0.42)),
          col,
          o,
        );
      }
      spin.add(
        box,
        at(M(0, 0.05, -0.8, 0, 0.07, 0.45, 0.09, 0.75)),
        COL.gold,
        o,
      );
      spin.add(
        box,
        at(M(0, 0.33, 0.02, 0, 0.36, 0.1, 0.42)),
        pick([COL.carRed, COL.carBlue, COL.carGreen]),
        o,
      );
    };
    // Biplane, as on the Trocadero carousel's upper tier.
    const plane = (m, ph) => {
      const at = (mx) => m.clone().multiply(mx);
      const o = { bob: ph };
      spin.add(
        cyl6,
        at(M(0, 0, 0, 0, 0.28, 1.6, 0.28, Math.PI / 2)),
        COL.carRed,
        o,
      );
      spin.add(box, at(M(0, 0.32, 0.2, 0, 2.0, 0.05, 0.45)), COL.cream, o);
      spin.add(box, at(M(0, -0.2, 0.2, 0, 2.0, 0.05, 0.45)), COL.cream, o);
      for (const sx of [-0.8, 0.8])
        spin.add(box, at(M(sx, 0.06, 0.2, 0, 0.04, 0.5, 0.04)), COL.gold, o);
      spin.add(box, at(M(0, 0, 0.84, 0, 0.9, 0.08, 0.04)), COL.timberDark, o);
      spin.add(box, at(M(0, 0.18, -0.75, 0, 0.7, 0.04, 0.25)), COL.cream, o);
      spin.add(box, at(M(0, 0.3, -0.75, 0, 0.04, 0.3, 0.25)), COL.carRed, o);
    };
    const ring = (n, r, y, y0, y1, planes) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.28 + (y > 3 ? 0.2 : 0),
          x = Math.sin(a) * r,
          z = Math.cos(a) * r,
          yaw = a + Math.PI / 2,
          ph = (i * 2.1) % 6.28;
        spin.add(
          cyl(1, 1, 5, true),
          M(x, (y0 + y1) / 2, z, 0, 0.045, y1 - y0, 0.045),
          COL.gold,
        );
        const m = M(x, y, z, yaw);
        if (planes && i % 3 === 0) plane(m, ph);
        else horse(m, pick(COL.horse), ph);
      }
    };
    ring(seg(12, 8), R - 1.5, 1.75, 0.7, 3.65, false);
    if (!mobile) ring(8, R - 2.75, 1.6, 0.7, 3.65, false);
    ring(seg(9, 6), R - 1.7, 4.95, 3.85, 6.55, true);
    // Canopy: striped valance, striped roof, cupola and finial.
    const nv = seg(20, 14);
    for (let i = 0; i < nv; i++) {
      const a = ((i + 0.5) / nv) * 6.28,
        w = 2 * (R + 0.25) * Math.sin(Math.PI / nv) + 0.02;
      spin.add(
        box,
        M(
          Math.sin(a) * (R + 0.25),
          6.95,
          Math.cos(a) * (R + 0.25),
          a,
          w,
          0.75,
          0.06,
        ),
        i % 2 ? COL.cream : COL.carRed,
      );
      if (i % 2 === 0)
        glow.add(
          box,
          M(
            Math.sin(a) * (R + 0.29),
            6.95,
            Math.cos(a) * (R + 0.29),
            a,
            w * 0.42,
            0.42,
            0.02,
          ),
          LIGHT.mirror,
        );
    }
    spin.add(
      cyl(1, 1, rs, true),
      M(0, 7.35, 0, 0, R + 0.3, 0.1, R + 0.3),
      COL.gold,
    );
    spin.add(
      stripedCone(R + 0.5, 2.3, seg(24, 16), COL.cream, COL.carRed),
      M(0, 7.4, 0),
      COL.cream,
    );
    spin.add(cyl(1, 1, 10), M(0, 10.0, 0, 0, 0.55, 0.7, 0.55), COL.cream);
    spin.add(cone(10), M(0, 10.7, 0, 0, 0.75, 0.75, 0.75), COL.carRed);
    spin.add(ico, M(0, 11.25, 0, 0, 0.16, 0.2, 0.16), COL.gold);
    spin.add(box, M(0.25, 11.6, 0, 0, 0.5, 0.3, 0.02), COL.carRed);
    spin.add(cyl6, M(0, 11.5, 0, 0, 0.02, 0.7, 0.02), COL.gold);
    glow.add(
      cyl(1, 1, 10, true),
      M(0, 10.0, 0, 0, 0.57, 0.36, 0.57),
      LIGHT.lantern,
    );
    // Bulbs: valance hem and top band (chasing), roof ribs, upper deck rim.
    const nh = seg(60, 36);
    for (let i = 0; i < nh; i++) {
      const a = (i / nh) * 6.28;
      dots.add(
        Math.sin(a) * (R + 0.33),
        6.56,
        Math.cos(a) * (R + 0.33),
        LIGHT.bulb,
        0.34,
        -2 - i,
      );
      dots.add(
        Math.sin(a) * (R + 0.33),
        7.34,
        Math.cos(a) * (R + 0.33),
        LIGHT.bulbWhite,
        0.3,
        -2 - i - 1.3,
      );
      if (i % 2 === 0)
        dots.add(
          Math.sin(a) * (R - 0.15),
          3.68,
          Math.cos(a) * (R - 0.15),
          LIGHT.bulb,
          0.28,
          rnd(),
        );
    }
    const ribs = seg(16, 10),
      per = seg(7, 5);
    for (let i = 0; i < ribs; i++) {
      const a = (i / ribs) * 6.28;
      for (let j = 1; j <= per; j++) {
        const t = j / (per + 1);
        dots.add(
          Math.sin(a) * (R + 0.5) * (1 - t),
          7.45 + 2.3 * t,
          Math.cos(a) * (R + 0.5) * (1 - t),
          LIGHT.bulbWhite,
          0.3,
          rnd(),
        );
      }
    }
    dots.add(0, 5, 0, [0.26, 0.18, 0.07], 13);
    // BATCH DC41: the turning parts join the forecourt batches (near and far
    // builds alike, as the ride used to show at every distance) and turn in
    // their vertex shaders: three draw calls fewer. The spinner stays as the
    // (empty) handle update() turns.
    const spinner = new T.Group();
    spinner.name = "paris-life-carousel-spin";
    const sm = spin.mesh(lit, "ride"),
      gm = glow.mesh(lights, "ride"),
      dm = dots.points(dotMat, "ride");
    for (const G of [foreLod.near, foreLod.far]) {
      spinInto(G, "-lit", sm.geometry, litSpin);
      spinInto(G, "-lights", gm.geometry, lightsSpin);
      spinInto(G, "-dots", dm.geometry, dotSpin);
    }
    for (const m of [sm, gm, dm]) m.geometry.dispose();
    ride.add(spinner);
    ride.userData.spinner = spinner;
    // DC41 RIDE: the turning ride (horses, canopy, mirrors, bulbs) hides
    // whole while the carousel lies wrecked.
    wreckOf(RIDE_ID).ride = ride;
    ride.visible = !wreckOf(RIDE_ID).on;
  }

  // ---- Champ de Mars village -------------------------------------------------
  const champLod = lodZone("champ", (champ) => {
    const nRich = seg(1, 0);
    // Chalets on both sides of an aisle at x 187, fronts facing it.
    for (const [z0, z1] of [
      [-30, 26],
      [70, 126],
    ]) {
      chaletRow(champ, z0, z1, 178.2, true, nRich, "z"); // faces +x
      chaletRow(champ, z0, z1, 195.8, false, nRich, "z"); // faces -x
      // Strings of bulbs across the aisle and lanterns along it.
      const step = seg(8, 12);
      for (let zz = z0 + 4; zz < z1 - 2; zz += step)
        bulbString(
          champ,
          180.5,
          3.6,
          zz,
          193.5,
          3.6,
          zz + 1.5,
          seg(18, 12),
          0.9,
        );
      for (let zz = z0 + 8; zz < z1; zz += 16)
        (lamp(champ, 184, zz, Math.PI / 2),
          lamp(champ, 190, zz + 8, Math.PI / 2));
      // Lit trees along the allees each side.
      for (let zz = z0 + 3; zz < z1; zz += seg(11, 16))
        // x 175.6: the tower-side pavement of the restored Quai Branly
        // carriageway (x 162..174, paris-avenues.js).
        (litTree(champ, 175.6, zz, 8), litTree(champ, 207, zz + 5, 8));
    }
    // A lit fir at each entrance off the central lawn.
    bigFir(champ, 187, 28, 8.5, 2.3);
    bigFir(champ, 187, 68, 8.5, 2.3);
  });
  const champGroup = champLod.near;

  // ---- winter shoppers -------------------------------------------------------
  // Figure facing +z, feet at 0: legs, coat, arms (with a bag), scarf, head,
  // hat. `limb`: 1/-1 legs, 2/-2 arms. `mask`: 1 coat colour, 2 trim colour.
  // rich: the near figure; otherwise the far one (legs, coat, head, hat).
  const makePerson = (rich) => {
    const parts = [];
    const add = (geo, m, col, limb = 0, mask = 0) => {
      const g = geo.clone();
      g.deleteAttribute("uv");
      g.applyMatrix4(m);
      const n = g.attributes.position.count;
      const c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.set(col, i * 3);
      g.setAttribute("color", new T.BufferAttribute(c, 3));
      g.setAttribute(
        "limb",
        new T.BufferAttribute(new Float32Array(n).fill(limb), 1),
      );
      g.setAttribute(
        "mask",
        new T.BufferAttribute(new Float32Array(n).fill(mask), 1),
      );
      parts.push(g);
    };
    const skin = lin(0xc89a7a),
      trousers = lin(0x23242a),
      shoe = lin(0x15110e),
      kraft = lin(0xb48a5a);
    if (!rich) {
      for (const s of [1, -1])
        add(box, M(s * 0.1, 0.45, 0, 0, 0.14, 0.86, 0.16), trousers, s);
      add(
        new T.CylinderGeometry(0.15, 0.25, 0.9, 5, 1, true),
        M(0, 1.15, 0, 0, 1, 1, 0.8),
        [1, 1, 1],
        0,
        1,
      );
      add(new T.SphereGeometry(0.12, 4, 3), M(0, 1.72, 0), skin);
      add(
        new T.ConeGeometry(0.12, 0.14, 4, 1, true),
        M(0, 1.84, 0),
        [1, 1, 1],
        0,
        2,
      );
    } else {
      const n = seg(8, 6);
      for (const s of [1, -1]) {
        add(box, M(s * 0.1, 0.45, 0, 0, 0.13, 0.82, 0.15), trousers, s);
        if (!mobile)
          add(box, M(s * 0.1, 0.05, 0.04, 0, 0.13, 0.09, 0.25), shoe, s);
        add(
          box,
          M(s * 0.27, 1.14, 0, 0, 0.1, 0.6, 0.12, 0, s * 0.08),
          [1, 1, 1],
          s * 2,
          1,
        );
        if (!mobile)
          add(box, M(s * 0.29, 0.81, 0, 0, 0.08, 0.1, 0.09), skin, s * 2);
      }
      add(box, M(0.33, 0.66, 0, 0, 0.1, 0.3, 0.26), kraft, 2);
      add(
        new T.CylinderGeometry(0.2, 0.25, 0.74, n, 1, true),
        M(0, 1.1, 0, 0, 1, 1, 0.78),
        [1, 1, 1],
        0,
        1,
      );
      add(
        new T.CylinderGeometry(0.11, 0.2, 0.14, n, 1, true),
        M(0, 1.53, 0, 0, 1, 1, 0.8),
        [1, 1, 1],
        0,
        1,
      );
      if (!mobile)
        add(
          new T.CylinderGeometry(0.085, 0.1, 0.1, n, 1, true),
          M(0, 1.6, 0),
          [1, 1, 1],
          0,
          2,
        );
      add(
        new T.SphereGeometry(0.11, seg(8, 5), seg(6, 3)),
        M(0, 1.72, 0.01),
        skin,
      );
      if (mobile)
        add(
          new T.CylinderGeometry(0.07, 0.118, 0.12, 5, 1, true),
          M(0, 1.8, 0),
          [1, 1, 1],
          0,
          2,
        );
      else
        add(
          new T.SphereGeometry(0.118, n, 3, 0, Math.PI * 2, 0, Math.PI / 2),
          M(0, 1.75, 0),
          [1, 1, 1],
          0,
          2,
        );
    }
    const g = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    return g;
  };
  const walkMat = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
  });
  walkMat.name = "paris-life-shoppers";
  walkMat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float limb;
        attribute float mask;
        attribute vec3 iCoat;
        attribute vec3 iTrim;
        attribute vec2 iGait;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        float sw = sin(iGait.x) * iGait.y;
        if (abs(limb) > 0.5) {
          bool arm = abs(limb) > 1.5;
          float a = (arm ? -0.75 : 1.0) * sign(limb) * sw;
          float py = arm ? 1.4 : 0.88;
          float yy = transformed.y - py, zz = transformed.z;
          float c = cos(a), sn = sin(a);
          transformed.y = yy * c - zz * sn + py;
          transformed.z = yy * sn + zz * c;
        }
        transformed.y += abs(sin(iGait.x)) * 0.05 * iGait.y;`,
      )
      .replace(
        "#include <color_vertex>",
        `#include <color_vertex>
        if (mask > 1.5) vColor.rgb = iTrim;
        else if (mask > 0.5) vColor.rgb = iCoat;`,
      );
  };
  walkMat.customProgramCacheKey = () => "paris-life-shoppers";

  const COATS = [
    0x1d2230, 0x3b2b24, 0x5a1d22, 0x2b3a2e, 0x6e5a44, 0x1a1a1c, 0x7a6a58,
    0x283e5c, 0x8a2f2a, 0xa59a86,
  ].map(lin);
  const TRIMS = [
    0xb3262a, 0xe7dfcf, 0x2f4f7a, 0xc89a3a, 0x3b5d3a, 0x6b3a5c, 0x2a1d16,
    0x4a3426,
  ].map(lin);

  // Walk loops (closed polylines). browse: yaw to face while browsing (or null).
  const circle = (cx, cz, r, n) => {
    const p = [];
    for (let i = 0; i < n; i++)
      p.push([
        cx + Math.sin((i / n) * 6.28318) * r,
        cz + Math.cos((i / n) * 6.28318) * r,
      ]);
    return p;
  };
  const LOOPS = [
    {
      zone: 0,
      pts: [
        [-25, -14.4],
        [26, -14.4],
        [26, -12],
        [-25, -12],
      ],
      d: 0.34,
      browse: Math.PI,
      idle: 0.5,
    },
    {
      zone: 0,
      pts: [
        [-25, 64.6],
        [29, 64.6],
        [29, 62.4],
        [-25, 62.4],
      ],
      d: 0.34,
      browse: 0,
      idle: 0.5,
    },
    {
      zone: 0,
      pts: [
        [-22.4, 8],
        [-22.4, 32],
        [-20.8, 32],
        [-20.8, 8],
      ],
      d: 0.2,
      browse: -Math.PI / 2,
      idle: 0.4,
    },
    {
      zone: 0,
      pts: circle(CAROUSEL.x, CAROUSEL.z, CAROUSEL.r + 2.2, 20),
      d: 0.3,
      browse: null,
      idle: 0.35,
      watch: CAROUSEL,
    },
    {
      zone: 0,
      pts: circle(FIR.x, FIR.z, FIR.r + 2.0, 16),
      d: 0.25,
      browse: null,
      idle: 0.3,
      watch: FIR,
    },
    {
      zone: 0,
      pts: [
        [-22, 47.2],
        [48, 47.6],
        [48, 51],
        [-22, 51],
      ],
      d: 0.12,
      browse: null,
      idle: 0.05,
    },
    {
      zone: 1,
      pts: [
        [182, -28],
        [182, 24],
        [192, 24],
        [192, -28],
      ],
      d: seg(0.4, 0.22),
      browse: null,
      idle: 0.45,
      aisle: 187,
    },
    {
      zone: 1,
      pts: [
        [182, 72],
        [182, 124],
        [192, 124],
        [192, 72],
      ],
      d: seg(0.4, 0.22),
      browse: null,
      idle: 0.45,
      aisle: 187,
    },
  ];
  LOOPS.push(...avenueLoops);
  const fmScale = mobile ? 0.45 : 1;
  for (const L of LOOPS) {
    L.cum = [0];
    for (let i = 0; i < L.pts.length; i++) {
      const a = L.pts[i],
        b = L.pts[(i + 1) % L.pts.length];
      L.cum.push(L.cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    L.len = L.cum[L.pts.length];
  }
  const people = [[], []];
  for (let li = 0; li < LOOPS.length; li++) {
    const L = LOOPS[li],
      n = Math.max(2, Math.round(L.len * L.d * fmScale * 0.5));
    for (let k = 0; k < n; k++) {
      const pair = rnd() < 0.35;
      for (let j = 0; j < (pair ? 2 : 1); j++)
        people[L.zone].push({
          loop: li,
          s: rnd() * L.len,
          lat: (rnd() - 0.5) * 1.2 + j * 0.55,
          base: 0.9 + rnd() * 0.5,
          speed: 1,
          dir: rnd() < 0.5 ? 1 : -1,
          idle: 0,
          wait: rnd() * 8,
          panic: 0,
          ox: 0,
          tx: 0,
          tz: 0,
          oz: 0,
          x: 0,
          z: 0,
          yaw: 0,
          phase: rnd() * 6.28,
          sc: 0.88 + rnd() * 0.18,
          coat: pick(COATS).map((c) => c * (0.85 + rnd() * 0.3)),
          trim: pick(TRIMS),
        });
    }
  }
  // PERF: two instanced meshes for both zones, refilled each frame by distance
  // to the camera: the rich figure near, the cheap one further out, nobody
  // beyond the cut (a 1.7 m figure there is under two pixels).
  const all = people.flat();
  const NEAR = seg(42, 26),
    CUT = seg(150, 90);
  const crowds = [true, false].map((rich) => {
    const g = makePerson(rich);
    const cnt = Math.max(1, all.length);
    const coat = new T.InstancedBufferAttribute(new Float32Array(cnt * 3), 3),
      trim = new T.InstancedBufferAttribute(new Float32Array(cnt * 3), 3),
      gait = new T.InstancedBufferAttribute(new Float32Array(cnt * 2), 2);
    for (const a of [coat, trim, gait]) a.setUsage(T.DynamicDrawUsage);
    g.setAttribute("iCoat", coat);
    g.setAttribute("iTrim", trim);
    g.setAttribute("iGait", gait);
    const m = new T.InstancedMesh(g, walkMat, cnt);
    m.count = 0;
    m.instanceMatrix.setUsage(T.DynamicDrawUsage);
    m.name = "paris-life-shoppers-" + (rich ? "near" : "far");
    m.castShadow = false;
    m.receiveShadow = rich;
    m.boundingSphere = new T.Sphere(new T.Vector3(), 1);
    root.add(m);
    return { mesh: m, coat, trim, gait, n: 0, x0: 0, x1: 0, z0: 0, z1: 0 };
  });

  const tmp = new T.Matrix4(),
    qy = new T.Quaternion(),
    up = new T.Vector3(0, 1, 0),
    pv = new T.Vector3(),
    sv = new T.Vector3();
  function locate(L, s, lat, out) {
    let i = 0;
    while (i < L.pts.length - 1 && L.cum[i + 1] < s) i++;
    const a = L.pts[i],
      b = L.pts[(i + 1) % L.pts.length],
      sl = L.cum[i + 1] - L.cum[i] || 1,
      t = (s - L.cum[i]) / sl,
      tx = (b[0] - a[0]) / sl,
      tz = (b[1] - a[1]) / sl;
    out.x = a[0] + (b[0] - a[0]) * t - tz * lat;
    out.z = a[1] + (b[1] - a[1]) * t + tx * lat;
    out.tx = tx;
    out.tz = tz;
  }
  const at = { x: 0, z: 0, tx: 0, tz: 0 };
  // Place everyone once so the first frame is right.
  for (const p of all) {
    locate(LOOPS[p.loop], p.s, p.lat, at);
    p.x = at.x;
    p.z = at.z;
    p.yaw = Math.atan2(at.tx * p.dir, at.tz * p.dir);
  }

  // Writes one figure into the next free instance of crowd `c`.
  function draw(c, p) {
    const k = c.n++;
    qy.setFromAxisAngle(up, p.yaw);
    tmp.compose(pv.set(p.x, 0, p.z), qy, sv.set(p.sc, p.sc, p.sc));
    c.mesh.setMatrixAt(k, tmp);
    c.gait.setXY(k, p.phase, Math.min(0.75, p.speed * 0.32));
    c.coat.setXYZ(k, p.coat[0], p.coat[1], p.coat[2]);
    c.trim.setXYZ(k, p.trim[0], p.trim[1], p.trim[2]);
    if (p.x < c.x0) c.x0 = p.x;
    if (p.x > c.x1) c.x1 = p.x;
    if (p.z < c.z0) c.z0 = p.z;
    if (p.z > c.z1) c.z1 = p.z;
  }

  const FLEE = 13,
    CALM = 24,
    _who = new T.Sphere(),
    _whoAt = new T.Vector3();
  let spin = 0;
  function update(dt, camera, dino) {
    dt = Math.min(0.1, Math.max(0, dt || 0));
    uTime.value += dt;
    spin += dt * 0.42;
    ride.userData.spinner.rotation.y = spin;
    uSpin.value = spin;
    updateLods(camera);
    refreshPacks(camera);
    if (camera)
      for (const u of extras) {
        try {
          u(dt, camera, dino);
        } catch (e) {
          console.warn("paris life extra", e);
          extras.splice(extras.indexOf(u), 1);
          break;
        }
      }
    const dx0 = dino?.position?.x ?? dino?.x,
      dz0 = dino?.position?.z ?? dino?.z,
      hasDino =
        Number.isFinite(dx0) && Number.isFinite(dz0) && dino?.visible !== false;
    const cx = camera?.position?.x ?? 0,
      cz = camera?.position?.z ?? 0;
    for (const c of crowds)
      ((c.n = 0), (c.x0 = c.z0 = Infinity), (c.x1 = c.z1 = -Infinity));
    for (let i = 0; i < all.length; i++) {
      const p = all[i],
        L = LOOPS[p.loop];
      let target = p.base;
      if (hasDino) {
        const ax = p.x - dx0,
          az = p.z - dz0,
          d = Math.hypot(ax, az);
        if (d < FLEE) {
          p.panic = 1;
          p.idle = 0;
          // Run along the loop away from it and step aside.
          p.dir = ax * p.tx + az * p.tz >= 0 ? 1 : -1;
          const k = (dt * 3.2 * (FLEE - d)) / FLEE / (d || 1);
          p.ox += ax * k;
          p.oz += az * k;
        } else if (d > CALM) p.panic = Math.max(0, p.panic - dt * 0.3);
      }
      const ol = Math.hypot(p.ox, p.oz);
      if (ol > 5) ((p.ox *= 5 / ol), (p.oz *= 5 / ol));
      if (p.panic < 0.2)
        ((p.ox *= 1 - Math.min(1, dt * 0.4)),
          (p.oz *= 1 - Math.min(1, dt * 0.4)));
      if (p.panic > 0.05) target = 2.4 + 2.0 * p.panic;
      else {
        p.wait -= dt;
        if (p.wait <= 0) {
          if (p.idle) ((p.idle = 0), (p.wait = 6 + rnd() * 14));
          else if (rnd() < L.idle) ((p.idle = 1), (p.wait = 3 + rnd() * 7));
          else p.wait = 4 + rnd() * 8;
        }
        if (p.idle) target = 0;
      }
      p.speed +=
        (target - p.speed) * Math.min(1, dt * (target > p.speed ? 3 : 1.8));
      p.s = (((p.s + p.speed * p.dir * dt) % L.len) + L.len) % L.len;
      locate(L, p.s, p.lat, at);
      p.tx = at.tx;
      p.tz = at.tz;
      const nx = at.x + p.ox,
        nz = at.z + p.oz,
        mx = nx - p.x,
        mz = nz - p.z;
      p.x = nx;
      p.z = nz;
      let yaw = null;
      if (p.speed > 0.15 && mx * mx + mz * mz > 1e-7) yaw = Math.atan2(mx, mz);
      else if (p.idle) {
        if (L.browse !== null) yaw = L.browse;
        else if (L.watch) yaw = Math.atan2(L.watch.x - p.x, L.watch.z - p.z);
        else if (L.aisle !== undefined)
          yaw = p.x < L.aisle ? -Math.PI / 2 : Math.PI / 2;
      }
      if (yaw !== null) {
        let dy = yaw - p.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        p.yaw += dy * Math.min(1, dt * 5);
      }
      p.phase += dt * p.speed * 4.6;
      // Level of detail by distance to the camera (everyone rich headless).
      const d = camera ? Math.hypot(p.x - cx, p.z - cz) : 0;
      // BATCH DC41: nor anyone outside the view (frustum from refreshPacks).
      if (camera && !_fr.intersectsSphere(_who.set(_whoAt.set(p.x, 1, p.z), 1.4)))
        continue;
      if (d < NEAR) draw(crowds[0], p);
      else if (d < CUT) draw(crowds[1], p);
    }
    for (const c of crowds) {
      const m = c.mesh;
      m.count = c.n;
      m.visible = c.n > 0;
      if (!c.n) continue;
      m.boundingSphere.center.set((c.x0 + c.x1) / 2, 1, (c.z0 + c.z1) / 2);
      m.boundingSphere.radius = Math.hypot(c.x1 - c.x0, c.z1 - c.z0) / 2 + 2;
      m.instanceMatrix.clearUpdateRanges?.();
      m.instanceMatrix.addUpdateRange?.(0, c.n * 16);
      m.instanceMatrix.needsUpdate = true;
      for (const [a, w] of [
        [c.gait, 2],
        [c.coat, 3],
        [c.trim, 3],
      ]) {
        a.clearUpdateRanges?.();
        a.addUpdateRange?.(0, c.n * w);
        a.needsUpdate = true;
      }
    }
  }
  packList.forEach(packInit);
  update(0, null, null);

  // For tests: zone groups (near builds), their far stand-ins and the crowd.
  update.debug = {
    people,
    crowds,
    lods,
    packs,
    groups: [foreGroup, champGroup, ride],
    sightline: [SPAWN, TOWER],
  };
  return { footprints, update, root };
}
