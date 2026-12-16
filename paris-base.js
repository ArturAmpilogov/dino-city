// Paris INFILL 37 BASE: the grounds at the foot of the Eiffel Tower
// (?map=paris only), x 211..274, z -35..131, tower centre (245, 48).
//
// References (review/infill-BASE.md): the 2018-2019 base redesign seen in
// aerial371 / aerial374 and comp1: glass security walls on the quay and
// Champ de Mars sides, iron railings with visitor gates and white security
// pavilions on the two flanks, a landscaped garden on each flank (curved
// lawn islands with clipped hedges, a rock pond with a cascade, winding sand
// walks, plane trees and conifers), the Pavillon Ferrie in the south garden,
// Bourdelle's gilded bust of Gustave Eiffel by the north pillar, and queue
// lanes of stanchions and belts between the pillars.
//
// Kept open: the whole axis band z 33..63 (no geometry at all), the cross
// axis x 236..254 through both flank gates, the arches (nothing taller than
// a 1 m belt under the tower) and the leg pads x 215..228.5 / 261.5..275,
// z 18..31.5 / 64.5..78.
//
// Cost: one lit mesh + one light mesh (signs, glazing, lanterns and bulbs
// share a small canvas atlas) for the near build, the same two for a cheap
// far build; only one pair is visible. Static on phones.
//
// buildBase(scene, mobile) returns { footprints, update(dt, camera, dino), root }.

import * as T from "three";
import { prepare } from "./footprint.js";

export const BASE_AREA = { x0: 211, x1: 274, z0: -35, z1: 131 };
const TWR = { x: 245, z: 48 };
// Leg pads (paris-tower.js: 60 m base, 13.5 m pads from each outer corner).
const PADS = [
  [215, 228.5, 18, 31.5],
  [261.5, 275, 18, 31.5],
  [215, 228.5, 64.5, 78],
  [261.5, 275, 64.5, 78],
];
const AXIS = [33, 63]; // z band kept completely free
const GATE = [236, 254]; // x band kept free on the flanks

const lin = (hex) => {
  const c = new T.Color(hex);
  return [c.r, c.g, c.b];
};
const COL = {
  grass: lin(0x3d5a2e),
  grassDark: lin(0x2f4a26),
  sand: lin(0xb9a582),
  curb: lin(0x9e968a),
  stone: lin(0xc9bea8),
  stoneDark: lin(0x8a8276),
  water: lin(0x1b3340),
  rock: lin(0x6f6a62),
  hedge: lin(0x1f3a22),
  shrub: lin(0x2b4a2a),
  fir: lin(0x173a26),
  bark: lin(0x4f463d),
  barkDark: lin(0x3a332d),
  iron: lin(0x1c2320),
  ironGreen: lin(0x223a30),
  gold: lin(0xc7a048),
  white: lin(0xe6e6e2),
  grey: lin(0x7d8186),
  greyDark: lin(0x3e4247),
  kiosk: lin(0x26473b),
  slate: lin(0x3d4650),
  cream: lin(0xd9cdb2),
  belt: lin(0x6a1620),
  beltBlue: lin(0x1d2d55),
  steel: lin(0x9aa0a6),
  frBlue: lin(0x1d3f8f),
  frRed: lin(0xc0262d),
  euBlue: lin(0x1f3e9a),
  skin: lin(0xc9a184),
  skinDark: lin(0x7a5540),
};
const COATS = [
  0x1b1f2a, 0x3a2a22, 0x5b1c22, 0x23384a, 0x4a4a46, 0x6b5a40, 0x1e3a2c,
  0x8a7a5e, 0x2a2a2e, 0x7a2e2a,
].map(lin);
const LEGS = [0x15171c, 0x22252c, 0x2c2a33, 0x1d2430].map(lin);
const LIGHT = {
  lantern: [3.0, 2.2, 1.1],
  bulb: [3.4, 2.3, 0.95],
  inside: [1.35, 1.12, 0.8],
  led: [2.6, 2.5, 2.3],
  glass: [0.42, 0.56, 0.66],
  warmGlass: [1.0, 0.82, 0.55],
  sign: [1.7, 1.7, 1.7],
  pool: [1.0, 0.68, 0.34],
  cascade: [0.75, 0.9, 0.98],
  star: [2.4, 2.0, 0.5],
};

// ---- small helpers -------------------------------------------------------
const _q = new T.Quaternion(),
  _e = new T.Euler(),
  _p = new T.Vector3(),
  _s = new T.Vector3(),
  _v = new T.Vector3(),
  _n = new T.Vector3(),
  _nm = new T.Matrix3(),
  _up = new T.Vector3(0, 1, 0);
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

// Sign atlas: row 0 holds a white block (plain colour) and a soft glow; the
// other rows are lettered boards. v grows upwards (flipY).
const ROWS = 8;
const SIGN = {
  tour: 1,
  entree: 2,
  sortie: 3,
  billets: 4,
  cafe: 5,
  souvenirs: 6,
  lift: 7,
};
const WHITE_UV = [12 / 512, 1 - 12 / 512];
const GLOW_RECT = [264 / 512, 1 - 60 / 512, 316 / 512, 1 - 8 / 512];
const rowRect = (r) => [
  0,
  1 - (r + 1) / ROWS + 2 / 512,
  1,
  1 - r / ROWS - 2 / 512,
];
function atlas() {
  if (typeof document === "undefined") return null;
  const S = 512,
    H = S / ROWS,
    cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const g = cv.getContext("2d");
  g.clearRect(0, 0, S, S);
  g.fillStyle = "#fff";
  g.fillRect(0, 0, 24, 24);
  const gr = g.createRadialGradient(290, 34, 0, 290, 34, 26);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.25, "rgba(255,255,255,0.55)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(264, 8, 52, 52);
  const boards = [
    [SIGN.tour, "TOUR EIFFEL", "#0f1b33", "#f2c766"],
    [SIGN.entree, "ENTRÉE · ENTRANCE", "#13254a", "#ffffff"],
    [SIGN.sortie, "SORTIE · EXIT", "#13254a", "#ffffff"],
    [SIGN.billets, "BILLETS · TICKETS", "#13254a", "#ffffff"],
    [SIGN.cafe, "CAFÉ · CRÊPES", "#203a30", "#f6dca0"],
    [SIGN.souvenirs, "SOUVENIRS", "#203a30", "#f6dca0"],
    [SIGN.lift, "ASCENSEURS · LIFTS", "#13254a", "#ffffff"],
  ];
  for (const [r, text, bg, fg] of boards) {
    const y = r * H;
    g.fillStyle = bg;
    g.fillRect(0, y, S, H);
    g.strokeStyle = fg;
    g.globalAlpha = 0.55;
    g.lineWidth = 2;
    g.strokeRect(5, y + 5, S - 10, H - 10);
    g.globalAlpha = 1;
    g.fillStyle = fg;
    g.textAlign = "center";
    g.textBaseline = "middle";
    let size = 40;
    g.font = `600 ${size}px "Helvetica Neue", Arial, sans-serif`;
    while (g.measureText(text).width > S - 40 && size > 16)
      g.font = `600 ${--size}px "Helvetica Neue", Arial, sans-serif`;
    g.fillText(text, S / 2, y + H / 2 + 2);
  }
  const t = new T.CanvasTexture(cv);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Merged triangles with a constant colour per piece. `light` bins carry RGBA
// colour, uv into the sign atlas and a twinkle phase instead of normals.
class Bin {
  constructor(light = false) {
    this.light = light;
    this.p = [];
    this.n = [];
    this.c = [];
    this.u = [];
    this.t = [];
    this.i = [];
    this.v = 0;
  }
  vert(x, y, z, nx, ny, nz, col, o, u, v) {
    this.p.push(x, y, z);
    if (this.light) {
      this.c.push(col[0], col[1], col[2], o.a ?? 1);
      this.u.push(u ?? WHITE_UV[0], v ?? WHITE_UV[1]);
      this.t.push(o.tw ?? -1);
    } else {
      this.n.push(nx, ny, nz);
      this.c.push(col[0], col[1], col[2]);
    }
    return this.v++;
  }
  // A three geometry under a matrix.
  add(g, m, col, o = {}) {
    const P = g.attributes.position,
      N = g.attributes.normal,
      U = g.attributes.uv,
      r = o.rect,
      base = this.v;
    _nm.getNormalMatrix(m);
    for (let k = 0; k < P.count; k++) {
      _v.fromBufferAttribute(P, k).applyMatrix4(m);
      if (N) _n.fromBufferAttribute(N, k).applyMatrix3(_nm).normalize();
      else _n.set(0, 1, 0);
      let u, v;
      if (r && U)
        ((u = r[0] + U.getX(k) * (r[2] - r[0])),
          (v = r[1] + U.getY(k) * (r[3] - r[1])));
      this.vert(_v.x, _v.y, _v.z, _n.x, _n.y, _n.z, col, o, u, v);
    }
    if (g.index)
      for (let k = 0; k < g.index.count; k++)
        this.i.push(base + g.index.getX(k));
    else for (let k = 0; k < P.count; k++) this.i.push(base + k);
  }
  // A flat convex polygon [[x, y, z], ...] (fan), optional per-vertex uv.
  face(vs, col, o = {}, uvs = null) {
    const a = vs[0],
      b = vs[1],
      c = vs[2];
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2],
      wx = c[0] - a[0],
      wy = c[1] - a[1],
      wz = c[2] - a[2];
    let nx = uy * wz - uz * wy,
      ny = uz * wx - ux * wz,
      nz = ux * wy - uy * wx;
    const l = Math.hypot(nx, ny, nz) || 1;
    ((nx /= l), (ny /= l), (nz /= l));
    const base = this.v;
    vs.forEach((p, k) =>
      this.vert(p[0], p[1], p[2], nx, ny, nz, col, o, uvs?.[k][0], uvs?.[k][1]),
    );
    for (let k = 1; k < vs.length - 1; k++)
      this.i.push(base, base + k, base + k + 1);
  }
  // Both sides of a thin card (lit bins are front-side only).
  face2(vs, col, o = {}) {
    this.face(vs, col, o);
    if (!this.light) this.face([...vs].reverse(), col, o);
  }
  mesh(mat, name) {
    if (!this.i.length) return null;
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.p, 3));
    if (this.light) {
      g.setAttribute("color", new T.Float32BufferAttribute(this.c, 4));
      g.setAttribute("uv", new T.Float32BufferAttribute(this.u, 2));
      g.setAttribute("tw", new T.Float32BufferAttribute(this.t, 1));
    } else {
      g.setAttribute("normal", new T.Float32BufferAttribute(this.n, 3));
      g.setAttribute("color", new T.Float32BufferAttribute(this.c, 3));
    }
    g.setIndex(
      this.v > 65535
        ? new T.Uint32BufferAttribute(this.i, 1)
        : new T.Uint16BufferAttribute(this.i, 1),
    );
    g.computeBoundingSphere();
    g.computeBoundingBox();
    const m = new T.Mesh(g, mat);
    m.name = name;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    return m;
  }
}

// Point in polygon [[x, z], ...].
function inPoly(pts, x, z) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax)
      inside = !inside;
  }
  return inside;
}
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax,
    dz = bz - az,
    t = Math.max(
      0,
      Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)),
    );
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}
function lineDist(path, x, z) {
  let d = Infinity;
  for (let i = 1; i < path.length; i++)
    d = Math.min(
      d,
      segDist(x, z, path[i - 1][0], path[i - 1][1], path[i][0], path[i][1]),
    );
  return d;
}

export function buildBase(scene, mobile = false) {
  let seed = 3707;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const seg = (desk, phone) => (mobile ? phone : desk);
  const uTime = { value: 0 };
  const LOD_FAR = seg(125, 80);

  const root = new T.Group();
  root.name = "paris-base";
  scene.add(root);
  const footprints = [];

  // ---- materials ---------------------------------------------------------
  const litMat = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.04,
  });
  litMat.name = "paris-base-lit";
  const map = atlas();
  const glowMat = new T.MeshBasicMaterial({
    map,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    side: T.DoubleSide,
  });
  glowMat.name = "paris-base-lights";
  // TRIM 37: the lights are flat, non-intersecting layers, so one pass (three
  // otherwise draws a transparent double-sided material twice, back then front).
  glowMat.forceSinglePass = true;
  if (!mobile) {
    glowMat.onBeforeCompile = (s) => {
      s.uniforms.uTime = uTime;
      s.vertexShader = s.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nattribute float tw;\nuniform float uTime;",
        )
        .replace(
          "#include <color_vertex>",
          `#include <color_vertex>
          if (tw >= 0.0) vColor.rgb *= 0.62 + 0.38 * sin(uTime * (1.1 + fract(tw * 7.0) * 1.7) + tw * 6.2832);`,
        );
    };
    glowMat.customProgramCacheKey = () => "paris-base-lights";
  }

  // ---- templates -----------------------------------------------------------
  const box = new T.BoxGeometry(1, 1, 1);
  const cylO = (n) => new T.CylinderGeometry(1, 1, 1, n, 1, true);
  const cyl6 = cylO(6),
    cyl4 = cylO(4),
    limbGeo = new T.CylinderGeometry(0.62, 1, 1, seg(5, 4), 1, true),
    cone8 = new T.ConeGeometry(1, 1, seg(8, 6), 1, true),
    cone4 = new T.ConeGeometry(1, 1, 4, 1, true),
    blobGeo = new T.SphereGeometry(1, 5, 3),
    plane = new T.PlaneGeometry(1, 1);

  // ---- the two builds (near and far) --------------------------------------
  let far = false;
  let S, L; // current solid / light bins
  const collect = (f) => {
    if (!far) footprints.push(f);
  };
  const rect = (x0, x1, z0, z1, h, name) =>
    collect(prepare([x0, z0, x1, z0, x1, z1, x0, z1], { h, name }));

  const cube = (x, y, z, sx, sy, sz, col, ry = 0) =>
    S.add(box, M(x, y, z, ry, sx, sy, sz), col);
  const glowCube = (x, y, z, sx, sy, sz, col, o = {}) =>
    L.add(box, M(x, y, z, 0, sx, sy, sz), col, o);
  // A cylinder from a to b, radius r0 at a and r1 at b.
  const limb = (a, b, r0, r1, col, geo = limbGeo) => {
    _v.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = _v.length();
    _q.setFromUnitVectors(_up, _v.normalize());
    // limbGeo is 0.62 wide at the top: scale so the top radius is r1.
    const top = geo === limbGeo ? 0.62 : 1;
    const m = new T.Matrix4().compose(
      _p.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2),
      _q,
      _s.set(r0, len, r0),
    );
    S.add(geo, m, col);
    return r1 / top;
  };
  // Camera-facing-enough glow: two crossed cards with the soft glow.
  // `one` draws a single card (fairy lights: alternate cards face x or z).
  const bulb = (x, y, z, col, size, tw = -1, a = 1, one = 0) => {
    const h = size / 2;
    if (one !== 2)
      L.face(
        [
          [x - h, y - h, z],
          [x + h, y - h, z],
          [x + h, y + h, z],
          [x - h, y + h, z],
        ],
        col,
        { tw, a },
        [
          [GLOW_RECT[0], GLOW_RECT[1]],
          [GLOW_RECT[2], GLOW_RECT[1]],
          [GLOW_RECT[2], GLOW_RECT[3]],
          [GLOW_RECT[0], GLOW_RECT[3]],
        ],
      );
    if (one !== 1)
      L.face(
        [
          [x, y - h, z - h],
          [x, y - h, z + h],
          [x, y + h, z + h],
          [x, y + h, z - h],
        ],
        col,
        { tw, a },
        [
          [GLOW_RECT[0], GLOW_RECT[1]],
          [GLOW_RECT[2], GLOW_RECT[1]],
          [GLOW_RECT[2], GLOW_RECT[3]],
          [GLOW_RECT[0], GLOW_RECT[3]],
        ],
      );
  };
  // Soft warm light on the ground.
  const pool = (x, z, r, k = 1, y = 0.03) => {
    if (far) return;
    L.face(
      [
        [x - r, y, z - r],
        [x - r, y, z + r],
        [x + r, y, z + r],
        [x + r, y, z - r],
      ],
      LIGHT.pool,
      { a: 0.22 * k },
      [
        [GLOW_RECT[0], GLOW_RECT[1]],
        [GLOW_RECT[0], GLOW_RECT[3]],
        [GLOW_RECT[2], GLOW_RECT[3]],
        [GLOW_RECT[2], GLOW_RECT[1]],
      ],
    );
  };
  // A lettered board facing yaw (0 = +z), centre (x, y, z), width w (8:1).
  const sign = (x, y, z, yaw, w, row) => {
    const h = w / 8;
    L.add(plane, M(x, y, z, yaw, w, h, 1), LIGHT.sign, { rect: rowRect(row) });
    // Dark backing so the mirrored back of the card never shows.
    const bx = -Math.sin(yaw) * 0.09,
      bz = -Math.cos(yaw) * 0.09;
    cube(
      x + bx,
      y,
      z + bz,
      Math.abs(Math.cos(yaw)) * w + Math.abs(Math.sin(yaw)) * 0.06 + 0.06,
      h + 0.08,
      Math.abs(Math.sin(yaw)) * w + Math.abs(Math.cos(yaw)) * 0.06 + 0.06,
      COL.iron,
    );
  };

  // ---- ground: lawn islands, ponds, walks, hedges -------------------------
  // Superellipse with a gentle wobble, clamped to a box.
  function blob(cx, cz, rx, rz, n, ph, b) {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2,
        c = Math.cos(a),
        s = Math.sin(a),
        w =
          1 + 0.06 * Math.sin(3 * a + ph) + 0.035 * Math.sin(5 * a + ph * 2.1);
      let x = cx + rx * w * Math.sign(c) * Math.abs(c) ** 0.62,
        z = cz + rz * w * Math.sign(s) * Math.abs(s) ** 0.62;
      if (b)
        ((x = Math.max(b[0], Math.min(b[1], x))),
          (z = Math.max(b[2], Math.min(b[3], z))));
      pts.push([x, z]);
    }
    return pts;
  }
  const area = (pts) => {
    let a = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++)
      a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
    return a / 2;
  };
  // Raised lawn with stone curb sides and optional pond holes.
  function lawn(pts, holes, h, col) {
    const toV = (p) => new T.Vector2(p[0], p[1]);
    const contour = pts.map(toV),
      hv = holes.map((hp) => hp.map(toV));
    if (!T.ShapeUtils.isClockWise(contour)) contour.reverse();
    for (const hh of hv) if (T.ShapeUtils.isClockWise(hh)) hh.reverse();
    const all = contour.concat(...hv),
      tris = T.ShapeUtils.triangulateShape(contour, hv);
    for (const [ia, ib, ic] of tris) {
      const a = all[ia],
        b = all[ib],
        c = all[ic];
      // (b - a) x (c - a) has this y component: keep the winding when up.
      const cr = (b.y - a.y) * (c.x - a.x) - (b.x - a.x) * (c.y - a.y);
      const tri = [
        [a.x, h, a.y],
        [b.x, h, b.y],
        [c.x, h, c.y],
      ];
      S.face(cr > 0 ? tri : [tri[0], tri[2], tri[1]], col);
    }
    // Curb: outward on the contour.
    const ring = (p, y0, y1, out) => {
      const s = area(p) > 0 ? 1 : -1;
      for (let i = 0; i < p.length; i++) {
        const a = p[i],
          b = p[(i + 1) % p.length];
        let q = [
          [a[0], y0, a[1]],
          [b[0], y0, b[1]],
          [b[0], y1, b[1]],
          [a[0], y1, a[1]],
        ];
        // q faces (-dz, 0, dx) for edge d: inward on a counter-clockwise ring.
        if (s * out > 0) q = q.reverse();
        S.face(q, COL.curb);
      }
    };
    ring(pts, 0, h, 1);
    for (const hp of holes) ring(hp, 0.06, h, -1);
  }
  function pond(pts, cx, cz) {
    // Water just below the curb, rocks on the rim, a little cascade.
    const water = pts.map((p) => [p[0], 0.07, p[1]]);
    const up = area(pts) > 0 ? water.slice().reverse() : water;
    // Fan from the centre (the outline is star-shaped about it).
    for (let i = 0; i < up.length; i++) {
      const a = up[i],
        b = up[(i + 1) % up.length];
      S.face([[cx, 0.07, cz], a, b], COL.water);
    }
    if (far) return;
    // Night sky sheen and warm lamp glints on the water.
    for (let i = 0; i < up.length; i++) {
      const a = up[i],
        b = up[(i + 1) % up.length];
      L.face(
        [
          [cx, 0.085, cz],
          [a[0], 0.085, a[2]],
          [b[0], 0.085, b[2]],
        ],
        LIGHT.glass,
        { a: 0.16 },
      );
    }
    for (let k = 0; k < 3; k++) {
      const p = pts[Math.floor(((k + 0.5) / 3) * pts.length)],
        gx = cx + (p[0] - cx) * 0.55,
        gz = cz + (p[1] - cz) * 0.55;
      L.face(
        [
          [gx - 0.5, 0.09, gz - 1.6],
          [gx - 0.5, 0.09, gz + 1.6],
          [gx + 0.5, 0.09, gz + 1.6],
          [gx + 0.5, 0.09, gz - 1.6],
        ],
        LIGHT.pool,
        { a: 0.5, tw: k * 0.31 },
        [
          [GLOW_RECT[0], GLOW_RECT[1]],
          [GLOW_RECT[0], GLOW_RECT[3]],
          [GLOW_RECT[2], GLOW_RECT[3]],
          [GLOW_RECT[2], GLOW_RECT[1]],
        ],
      );
    }
    // Rim rocks and the cascade.
    const n = pts.length,
      rocks = seg(7, 5);
    for (let k = 0; k < rocks; k++) {
      const p = pts[Math.floor((k / rocks) * n + 1) % n],
        s = 0.5 + rnd() * 0.5;
      S.add(
        blobGeo,
        M(p[0], 0.2, p[1], rnd() * 6, s * 1.2, s * 0.55, s),
        k % 3 ? COL.rock : COL.stoneDark,
      );
    }
    const p = pts[0],
      dx = cx - p[0],
      dz = cz - p[1],
      l = Math.hypot(dx, dz);
    const ox = p[0] - (dx / l) * 0.6,
      oz = p[1] - (dz / l) * 0.6;
    S.add(blobGeo, M(ox, 0.55, oz, 0.4, 1.5, 1.0, 1.2), COL.rock);
    S.add(
      blobGeo,
      M(ox - (dz / l) * 1.3, 0.4, oz + (dx / l) * 1.3, 1.1, 1.0, 0.7, 1.0),
      COL.stoneDark,
    );
    S.add(
      blobGeo,
      M(ox + (dz / l) * 1.2, 0.35, oz - (dx / l) * 1.2, 2.0, 0.9, 0.6, 0.9),
      COL.rock,
    );
    const fx = ox + (dx / l) * 1.3,
      fz = oz + (dz / l) * 1.3,
      tx = -dz / l,
      tz = dx / l;
    L.face(
      [
        [fx - tx * 0.6, 0.08, fz - tz * 0.6],
        [fx + tx * 0.6, 0.08, fz + tz * 0.6],
        [fx + tx * 0.5, 1.05, fz + tz * 0.5],
        [fx - tx * 0.5, 1.05, fz - tz * 0.5],
      ],
      LIGHT.cascade,
      { a: 0.45 },
    );
    bulb(
      fx + (dx / l) * 0.6,
      0.14,
      fz + (dz / l) * 0.6,
      LIGHT.cascade,
      1.6,
      -1,
      0.35,
    );
  }
  // Flat sand walk along a polyline [[x, z]...].
  function walk(path, w, y) {
    for (let i = 1; i < path.length; i++) {
      const [ax, az] = path[i - 1],
        [bx, bz] = path[i];
      const l = Math.hypot(bx - ax, bz - az),
        nx = (-(bz - az) / l) * (w / 2),
        nz = ((bx - ax) / l) * (w / 2);
      // Overlap the joints a little so the bends stay closed.
      const ex = ((bx - ax) / l) * 0.3,
        ez = ((bz - az) / l) * 0.3;
      const q = [
        [ax - nx - ex, y, az - nz - ez],
        [ax + nx - ex, y, az + nz - ez],
        [bx + nx + ex, y, bz + nz + ez],
        [bx - nx + ex, y, bz - nz + ez],
      ];
      const cr =
        (q[1][2] - q[0][2]) * (q[2][0] - q[0][0]) -
        (q[1][0] - q[0][0]) * (q[2][2] - q[0][2]);
      S.face(cr > 0 ? q : q.reverse(), COL.sand);
    }
  }
  // Clipped hedge (top + both sides) along a polyline.
  function hedge(path, w, h, y0) {
    for (let i = 1; i < path.length; i++) {
      const [ax, az] = path[i - 1],
        [bx, bz] = path[i];
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 0.05) continue;
      const cx = (ax + bx) / 2,
        cz = (az + bz) / 2;
      S.add(
        box,
        M(cx, y0 + h / 2, cz, Math.atan2(bx - ax, bz - az), w, h, l + w * 0.6),
        COL.hedge,
      );
    }
  }
  // An island: the lawn, a winding walk across it, hedges round the edge
  // (broken where the walk meets it) and a pond if asked.
  function island(spec) {
    const n = seg(26, 16);
    const pts = blob(spec.x, spec.z, spec.rx, spec.rz, n, spec.ph, spec.clamp);
    const holes = [];
    let pondPts = null;
    if (spec.pond) {
      const pd = spec.pond;
      pondPts = blob(pd.x, pd.z, pd.rx, pd.rz, seg(18, 12), spec.ph + 1.7);
      holes.push(pondPts);
    }
    lawn(pts, holes, 0.18, spec.dark ? COL.grassDark : COL.grass);
    if (pondPts) pond(pondPts, spec.pond.x, spec.pond.z);
    walk(spec.path, 2.2, 0.19);
    if (!far) {
      const ends = [spec.path[0], spec.path[spec.path.length - 1]];
      let run = [];
      const flush = () => {
        if (run.length > 1) hedge(run, 0.7, 0.62, 0.18);
        run = [];
      };
      const inset = pts.map(([x, z]) => {
        const dx = spec.x - x,
          dz = spec.z - z,
          l = Math.hypot(dx, dz) || 1;
        return [x + (dx / l) * 0.7, z + (dz / l) * 0.7];
      });
      for (let i = 0; i <= inset.length; i++) {
        const p = inset[i % inset.length];
        if (ends.some((e) => Math.hypot(e[0] - p[0], e[1] - p[1]) < 3.2))
          flush();
        else run.push(p);
      }
      flush();
    }
    return { pts, pondPts, path: spec.path, spec };
  }

  // ---- planting ------------------------------------------------------------
  // Winter plane tree: bare limbs, a few wrapped in warm fairy lights.
  function planeTree(x, z, h, lights) {
    seed = (Math.abs(Math.floor(x * 731.3 + z * 1973.7)) % 2147483645) + 1;
    rnd();
    const y0 = 0.18,
      fork = [x, y0 + h * 0.42, z];
    limb([x, y0, z], fork, 0.36, 0.26, COL.bark);
    const mains = far ? 2 : seg(4, 3),
      tips = [];
    for (let k = 0; k < mains; k++) {
      const a = (k / mains) * Math.PI * 2 + rnd() * 0.8,
        lean = 0.5 + rnd() * 0.25,
        len = h * (0.36 + rnd() * 0.08);
      const end = [
        fork[0] + Math.cos(a) * len * lean,
        fork[1] + len * (1 - lean * 0.45),
        fork[2] + Math.sin(a) * len * lean,
      ];
      limb(fork, end, 0.2, 0.12, COL.bark);
      if (far) continue;
      const subs = seg(2, 1);
      for (let j = 0; j < subs; j++) {
        const b = a + (j ? -0.7 : 0.6) + rnd() * 0.3,
          sl = len * (0.45 + rnd() * 0.2);
        const tip = [
          end[0] + Math.cos(b) * sl * 0.7,
          end[1] + sl * 0.7,
          end[2] + Math.sin(b) * sl * 0.7,
        ];
        limb(end, tip, 0.1, 0.05, COL.barkDark);
        tips.push([end, tip]);
      }
      tips.push([fork, end]);
    }
    if (far || !lights) return;
    let nb = 0;
    for (const [a, b] of tips)
      for (let t = 0.2; t <= 1.001; t += seg(0.3, 0.45)) {
        const j = 0.25;
        bulb(
          a[0] + (b[0] - a[0]) * t + (rnd() - 0.5) * j,
          a[1] + (b[1] - a[1]) * t + (rnd() - 0.5) * j,
          a[2] + (b[2] - a[2]) * t + (rnd() - 0.5) * j,
          LIGHT.bulb,
          0.42,
          rnd(),
          1,
          1 + (nb++ % 2),
        );
      }
  }
  function conifer(x, z, h) {
    const y0 = 0.18;
    limb([x, y0, z], [x, y0 + h * 0.25, z], 0.18, 0.14, COL.barkDark, cyl4);
    const tiers = far ? 1 : 3;
    for (let k = 0; k < tiers; k++) {
      const f = tiers === 1 ? 0 : k / tiers,
        r = h * 0.3 * (1 - f * 0.55),
        th = h * (tiers === 1 ? 0.85 : 0.42);
      S.add(
        cone8,
        M(x, y0 + h * 0.15 + f * h * 0.62 + th / 2, z, k * 0.4, r, th, r),
        k === 1 ? COL.hedge : COL.fir,
      );
    }
  }
  function shrub(x, z, s) {
    S.add(
      blobGeo,
      M(x, 0.18 + s * 0.45, z, rnd() * 6, s, s * 0.7, s * 0.9),
      rnd() < 0.5 ? COL.shrub : COL.hedge,
    );
  }

  // ---- built pieces --------------------------------------------------------
  // Glass security wall along x = wx from z0 to z1 (3.2 m panes on a stone
  // sill, slim mullions, LED line at the sill).
  function glassWall(wx, z0, z1) {
    const len = z1 - z0,
      cz = (z0 + z1) / 2;
    cube(wx, 0.2, cz, 0.55, 0.4, len, COL.stone);
    glowCube(wx, 1.95, cz, 0.08, 3.1, len, LIGHT.glass, { a: 0.13 });
    cube(wx, 3.52, cz, 0.12, 0.08, len, COL.greyDark);
    if (far) return;
    const step = seg(3.2, 4.8);
    for (let z = z0; z <= z1 + 0.01; z += step) {
      S.face2(
        [
          [wx, 0.4, z - 0.04],
          [wx, 0.4, z + 0.04],
          [wx, 3.5, z + 0.04],
          [wx, 3.5, z - 0.04],
        ],
        COL.greyDark,
      );
    }
    for (const s of [-1, 1])
      glowCube(wx + s * 0.29, 0.41, cz, 0.02, 0.03, len, LIGHT.lantern, {
        a: 0.7,
      });
  }
  // Iron railing along z = wz from x0 to x1.
  function railing(wz, x0, x1) {
    const len = x1 - x0,
      cx = (x0 + x1) / 2;
    cube(cx, 0.15, wz, len, 0.3, 0.4, COL.stoneDark);
    cube(cx, 2.15, wz, len, 0.07, 0.07, COL.iron);
    if (far) return;
    cube(cx, 0.45, wz, len, 0.06, 0.06, COL.iron);
    for (let x = x0; x <= x1 + 0.01; x += 3.6) {
      cube(x, 1.2, wz, 0.13, 2.4, 0.13, COL.iron);
      S.add(cone4, M(x, 2.52, wz, Math.PI / 4, 0.09, 0.22, 0.09), COL.gold);
    }
    const step = seg(1.4, 1.9);
    for (let x = x0 + step; x < x1 - 0.2; x += step)
      S.face2(
        [
          [x - 0.025, 0.3, wz],
          [x + 0.025, 0.3, wz],
          [x + 0.025, 2.15, wz],
          [x - 0.025, 2.15, wz],
        ],
        COL.iron,
      );
  }
  // White security pavilion: glazed front towards the gate, lit inspection
  // hall, canopy with an LED fascia and signs.
  function pavilion(x0, x1, z0, z1, front, outward, label) {
    const cx = (x0 + x1) / 2,
      cz = (z0 + z1) / 2,
      w = x1 - x0,
      d = z1 - z0,
      h = 3.2;
    cube(cx, 0.08, cz, w + 0.4, 0.16, d + 0.4, COL.stoneDark);
    const fx = front > 0 ? x1 : x0,
      bx = front > 0 ? x0 : x1;
    // Back and side walls (white panels).
    cube(bx + front * 0.12, h / 2, cz, 0.24, h, d, COL.white);
    cube(cx, h / 2, z0 + 0.12, w, h, 0.24, COL.white);
    cube(cx, h / 2, z1 - 0.12, w, h, 0.24, COL.white);
    // Roof with a canopy over the glazed front.
    cube(cx + front * 0.6, h + 0.17, cz, w + 1.2, 0.34, d + 0.6, COL.white);
    glowCube(fx + front * 1.18, h + 0.1, cz, 0.04, 0.1, d + 0.5, LIGHT.led);
    // Glazing and lit interior.
    glowCube(
      fx - front * 0.05,
      h / 2,
      cz,
      0.06,
      h - 0.1,
      d - 0.5,
      LIGHT.warmGlass,
      { a: 0.42 },
    );
    glowCube(
      bx + front * 0.26,
      h / 2 + 0.2,
      cz,
      0.02,
      h - 0.8,
      d - 0.8,
      LIGHT.inside,
    );
    sign(
      cx,
      h + 0.17,
      outward > 0 ? z1 + 0.32 : z0 - 0.32,
      outward > 0 ? 0 : Math.PI,
      Math.min(w * 0.7, 6),
      SIGN.tour,
    );
    sign(
      fx + front * 1.22,
      h - 0.3,
      cz,
      front > 0 ? Math.PI / 2 : -Math.PI / 2,
      Math.min(d * 0.85, 4.2),
      label,
    );
    if (!far) {
      for (let z = z0 + 0.3; z <= z1 - 0.2; z += seg(2, 2.5))
        cube(fx - front * 0.05, h / 2, z, 0.1, h, 0.08, COL.greyDark);
      // Scanner tunnel and a walk-through arch.
      if (!mobile)
        cube(cx - front * 0.6, 0.55, cz - d * 0.18, 2.6, 1.1, 0.9, COL.grey);
      if (!mobile)
        cube(
          cx - front * 0.6,
          0.95,
          cz - d * 0.18,
          1.1,
          0.6,
          0.95,
          COL.greyDark,
        );
      cube(
        cx + front * 1.4,
        1.05,
        cz + d * 0.2 - 0.45,
        0.14,
        2.1,
        0.14,
        COL.greyDark,
      );
      cube(
        cx + front * 1.4,
        1.05,
        cz + d * 0.2 + 0.45,
        0.14,
        2.1,
        0.14,
        COL.greyDark,
      );
      cube(
        cx + front * 1.4,
        2.12,
        cz + d * 0.2,
        0.18,
        0.14,
        1.04,
        COL.greyDark,
      );
      pool(fx + front * 2.5, cz, 4.2, 1.1);
    }
    rect(
      x0 - 0.2,
      x1 + 0.2,
      z0 - 0.2,
      z1 + 0.2,
      h + 0.3,
      "paris-base-pavilion",
    );
  }
  // Timber-and-glass kiosk with a striped awning over its counter.
  function kiosk(x, z, face, label, stripe) {
    const w = 3.6,
      d = 2.6,
      h = 2.7;
    const fx = Math.cos(face),
      fz = Math.sin(face); // unit towards the counter side
    const along = Math.abs(fx) > 0.5; // counter on an x face
    const W = along ? d : w,
      D = along ? w : d; // x and z extents
    cube(x, 0.1, z, W + 0.3, 0.2, D + 0.3, COL.stoneDark);
    cube(x, h / 2 + 0.1, z, W, h, D, COL.kiosk);
    cube(x, h + 0.25, z, W + 0.5, 0.18, D + 0.5, COL.kiosk);
    S.add(
      cone4,
      M(x, h + 0.62, z, Math.PI / 4, (W + 0.3) * 0.72, 0.6, (D + 0.3) * 0.72),
      COL.slate,
    );
    const span = along ? D : W,
      cxp = x + fx * (W / 2 + 0.01),
      czp = z + fz * (D / 2 + 0.01);
    // Lit counter window.
    glowCube(
      cxp,
      1.45,
      czp,
      along ? 0.04 : span * 0.8,
      1.1,
      along ? span * 0.8 : 0.04,
      LIGHT.inside,
    );
    cube(
      x + fx * (W / 2 + 0.25),
      0.95,
      z + fz * (D / 2 + 0.25),
      along ? 0.5 : span * 0.85,
      0.08,
      along ? span * 0.85 : 0.5,
      COL.cream,
    );
    sign(
      x + fx * (W / 2 + 0.06),
      h - 0.12,
      z + fz * (D / 2 + 0.06),
      Math.atan2(fx, fz),
      span * 0.9,
      label,
    );
    if (!far) {
      // Awning: four sloped stripes.
      const n = 4;
      for (let k = 0; k < n; k++) {
        const t0 = -span / 2 + (k / n) * span,
          t1 = t0 + span / n;
        const p = (t, out, y) =>
          along
            ? [x + fx * (W / 2 + out), y, z + t]
            : [x + t, y, z + fz * (D / 2 + out)];
        S.face2(
          [p(t0, 0, 2.15), p(t1, 0, 2.15), p(t1, 1.0, 1.85), p(t0, 1.0, 1.85)],
          k % 2 ? COL.cream : stripe,
        );
      }
      bulb(
        x + fx * (W / 2 + 0.9),
        1.8,
        z + fz * (D / 2 + 0.9),
        LIGHT.lantern,
        0.5,
        -1,
        0.9,
      );
      pool(x + fx * (W / 2 + 1.4), z + fz * (D / 2 + 1.4), 2.6, 0.9);
    }
    rect(
      x - W / 2 - 0.15,
      x + W / 2 + 0.15,
      z - D / 2 - 0.15,
      z + D / 2 + 0.15,
      h + 0.9,
      "paris-base-kiosk",
    );
  }
  // Pavillon Ferrie: a small cream stone garden pavilion with a slate hipped
  // roof and lit windows.
  function ferrie(x, z) {
    const w = 6.2,
      d = 4.4,
      h = 3.3;
    cube(x, 0.35, z, w + 0.4, 0.5, d + 0.4, COL.stoneDark);
    cube(x, 0.6 + h / 2, z, w, h, d, COL.cream);
    cube(x, 0.6 + h + 0.12, z, w + 0.5, 0.24, d + 0.5, COL.stone);
    S.add(
      new T.CylinderGeometry(Math.SQRT1_2 * 0.55, Math.SQRT1_2, 1, 4, 1, false),
      M(x, 0.6 + h + 0.24 + 0.9, z, Math.PI / 4, w + 0.3, 1.8, d + 0.3),
      COL.slate,
    );
    for (const s of [-1, 1]) {
      for (const t of [-1.8, 0, 1.8])
        glowCube(
          x + t,
          0.6 + h * 0.55,
          z + s * (d / 2 + 0.01),
          0.8,
          1.4,
          0.04,
          LIGHT.inside,
        );
      glowCube(
        x + s * (w / 2 + 0.01),
        0.6 + h * 0.55,
        z,
        0.04,
        1.4,
        0.8,
        LIGHT.inside,
      );
    }
    if (!far) {
      cube(x, 1.4, z - d / 2 - 0.05, 1.1, 1.8, 0.1, COL.barkDark);
      bulb(x - 0.9, 2.5, z - d / 2 - 0.3, LIGHT.lantern, 0.45);
      bulb(x + 0.9, 2.5, z - d / 2 - 0.3, LIGHT.lantern, 0.45);
    }
    rect(
      x - w / 2 - 0.2,
      x + w / 2 + 0.2,
      z - d / 2 - 0.2,
      z + d / 2 + 0.2,
      0.6 + h + 2,
      "paris-base-ferrie",
    );
  }
  // Bourdelle's gilded bust of Gustave Eiffel on a stone pedestal.
  function bust(x, z, yaw) {
    cube(x, 0.12, z, 1.6, 0.24, 1.6, COL.stoneDark);
    cube(x, 0.95, z, 0.95, 1.5, 0.95, COL.stone);
    cube(x, 1.75, z, 1.15, 0.12, 1.15, COL.stone);
    if (far) return;
    S.add(blobGeo, M(x, 2.1, z, yaw, 0.48, 0.32, 0.3), COL.gold);
    S.add(blobGeo, M(x, 2.55, z, yaw, 0.2, 0.25, 0.22), COL.gold);
    S.add(
      blobGeo,
      M(
        x + Math.sin(yaw) * 0.08,
        2.43,
        z + Math.cos(yaw) * 0.08,
        yaw,
        0.17,
        0.14,
        0.15,
      ),
      COL.gold,
    );
    glowCube(
      x + Math.sin(yaw) * 0.49,
      1.1,
      z + Math.cos(yaw) * 0.49,
      Math.abs(Math.cos(yaw)) * 0.5 + 0.02,
      0.3,
      Math.abs(Math.sin(yaw)) * 0.5 + 0.02,
      LIGHT.star,
      { a: 0.8 },
    );
    pool(x, z, 2.4, 1.2, 0.26);
    bulb(
      x + Math.sin(yaw) * 1.6,
      0.25,
      z + Math.cos(yaw) * 1.6,
      LIGHT.lantern,
      0.5,
    );
  }
  // Garden lantern on a dark green post.
  function lamp(x, z, y0 = 0) {
    if (!far)
      S.add(
        cone4,
        M(x, y0 + 0.4, z, Math.PI / 4, 0.3, 0.8, 0.3),
        COL.ironGreen,
      );
    cube(x, y0 + 1.9, z, 0.12, 3.4, 0.12, COL.ironGreen);
    glowCube(x, y0 + 3.85, z, 0.3, 0.48, 0.3, LIGHT.lantern);
    S.add(
      cone4,
      M(x, y0 + 4.26, z, Math.PI / 4, 0.34, 0.34, 0.34),
      COL.ironGreen,
    );
    if (!far) {
      bulb(x, y0 + 3.85, z, LIGHT.lantern, 1.3, -1, 0.55);
      pool(x, z, 3.6);
    }
  }
  function flag(x, z, kind, dir = 1) {
    const H = 8.5;
    limb([x, 0, z], [x, H, z], 0.07, 0.05, COL.white, cyl6);
    S.add(blobGeo, M(x, H + 0.1, z, 0, 0.12, 0.12, 0.12), COL.gold);
    if (far) return;
    const fw = 2.4,
      fh = 1.6,
      top = H - 0.2,
      n = 3;
    const wave = (u) => 0.18 * Math.sin(u * Math.PI * 1.6);
    for (let k = 0; k < n; k++) {
      const u0 = k / n,
        u1 = (k + 1) / n;
      const col =
        kind === "fr" ? [COL.frBlue, COL.white, COL.frRed][k] : COL.euBlue;
      S.face2(
        [
          [x + dir * u0 * fw, top - fh, z + wave(u0)],
          [x + dir * u1 * fw, top - fh, z + wave(u1)],
          [x + dir * u1 * fw, top, z + wave(u1)],
          [x + dir * u0 * fw, top, z + wave(u0)],
        ],
        col,
      );
    }
    if (kind === "eu")
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2,
          u = 0.5 + Math.cos(a) * 0.22,
          y = top - fh / 2 + Math.sin(a) * 0.48;
        for (const sd of [-0.03, 0.03])
          L.add(
            plane,
            M(x + dir * u * fw, y, z + wave(u) + sd, 0, 0.1, 0.1, 1),
            LIGHT.star,
          );
      }
  }
  // Scale figure (legs, coat, head); yaw 0 faces +z.
  function person(x, z, yaw, k) {
    const coat = COATS[k % COATS.length],
      legs = LEGS[k % LEGS.length],
      s = 0.92 + ((k * 37) % 11) / 60;
    S.add(box, M(x, 0.43 * s, z, yaw, 0.34 * s, 0.86 * s, 0.22 * s), legs);
    S.add(box, M(x, 1.2 * s, z, yaw, 0.48 * s, 0.72 * s, 0.3 * s), coat);
    S.add(
      box,
      M(x, 1.68 * s, z, yaw, 0.2 * s, 0.25 * s, 0.22 * s),
      k % 4 === 1 ? COL.skinDark : COL.skin,
    );
  }
  // Stanchions and belts in a zigzag between two leg pads.
  function queue(x0, x1, zs, peopleN, pk) {
    const step = seg(3.8, 4.4);
    zs.forEach((z, li) => {
      const a = x0 + (li % 2 ? 2.2 : 0),
        b = x1 - (li % 2 ? 0 : 2.2);
      const xs = [];
      for (let x = a; x < b - 0.5; x += step) xs.push(x);
      xs.push(b);
      for (const x of xs) {
        S.add(cyl4, M(x, 0.5, z, Math.PI / 4, 0.045, 1.0, 0.045), COL.steel);
        if (!mobile)
          S.add(cone4, M(x, 0.03, z, Math.PI / 4, 0.2, 0.06, 0.2), COL.steel);
      }
      S.face2(
        [
          [a, 0.86, z],
          [b, 0.86, z],
          [b, 0.94, z],
          [a, 0.94, z],
        ],
        li % 2 ? COL.beltBlue : COL.belt,
      );
    });
    for (let k = 0; k < peopleN; k++) {
      const li = k % (zs.length - 1),
        z = (zs[li] + zs[li + 1]) / 2,
        x = x0 + 2 + ((k * 7.3) % (x1 - x0 - 4));
      person(x, z, li % 2 ? -Math.PI / 2 : Math.PI / 2, pk + k);
    }
  }

  // ---- layout ----------------------------------------------------------------
  // Flank islands: north z -24..11, south z 85..120; the central walk between
  // them (x 235..255) leads from each gate to the queues under the tower.
  const ISLANDS = [
    {
      x: 224.5,
      z: -6.5,
      rx: 10.4,
      rz: 17.5,
      ph: 0.4,
      clamp: [213.6, 235, -24, 11],
      path: [
        [235, -15],
        [230, -12],
        [225, -6.5],
        [220, -3],
        [214, -5.5],
      ],
    },
    {
      x: 264,
      z: -6.5,
      rx: 8.6,
      rz: 17.5,
      ph: 2.2,
      clamp: [255.4, 272.6, -24, 11],
      dark: true,
      pond: { x: 264, z: -11.5, rx: 5.2, rz: 7.2 },
      path: [
        [255.5, 5.5],
        [259, 4],
        [263.5, 5.8],
        [268, 3.6],
        [272.5, 5],
      ],
    },
    {
      x: 224.5,
      z: 102.5,
      rx: 10.4,
      rz: 17.5,
      ph: 3.3,
      clamp: [213.6, 235, 85, 120],
      pond: { x: 224, z: 106, rx: 6.0, rz: 7.6 },
      path: [
        [235, 90.5],
        [230.5, 89],
        [225, 91.5],
        [219.5, 89.5],
        [214, 91],
      ],
    },
    {
      x: 264,
      z: 102.5,
      rx: 8.6,
      rz: 17.5,
      ph: 5.1,
      clamp: [255.4, 272.6, 85, 120],
      dark: true,
      path: [
        [255.5, 99],
        [259.5, 101.5],
        [264, 97.5],
        [268.5, 100],
        [272.5, 98.5],
      ],
    },
  ];
  const TREES = [
    [219, -18, 13, true],
    [229.5, 3, 12, true],
    [216.5, 6.5, 11, false],
    [258.5, -21.5, 12.5, true],
    [270.5, 8.6, 11.5, true],
    [232.4, 115.5, 13, true],
    [216.8, 117, 11, false],
    [259.2, 89.2, 12.5, true],
    [271, 90.5, 11, true],
    [258.6, 115.8, 12, false],
  ];
  const CONIFERS = [
    [216.4, -17, 7],
    [271.3, -5, 7.5],
    [233.5, 97, 6.5],
    [270.5, 116.5, 7],
  ];
  const FERRIE = { x: 266, z: 112 };
  const LAMPS = [
    [235.6, -27],
    [254.4, -27],
    [235.6, -13],
    [254.4, -13],
    [235.6, 2],
    [254.4, 2],
    [235.6, 94],
    [254.4, 94],
    [235.6, 109],
    [254.4, 109],
    [235.6, 123],
    [254.4, 123],
  ];

  function build() {
    seed = 3707;
    // Glass walls on the quay and Champ de Mars sides, open on the axis.
    glassWall(212, -34.5, 27);
    glassWall(212, 69, 130.5);
    glassWall(273.6, -34.5, 15);
    glassWall(273.6, 81, 130.5);
    // Flank railings, open at the gates.
    railing(-34.6, 212.3, GATE[0] - 0.1);
    railing(-34.6, GATE[1] + 0.1, 273.3);
    railing(130.6, 212.3, GATE[0] - 0.1);
    railing(130.6, GATE[1] + 0.1, 273.3);
    // Security pavilions either side of each gate.
    pavilion(224, 233.2, -32.6, -27.6, 1, -1, SIGN.entree);
    pavilion(256.8, 266, -32.6, -27.6, -1, -1, SIGN.sortie);
    pavilion(224, 233.2, 123.6, 128.6, 1, 1, SIGN.entree);
    pavilion(256.8, 266, 123.6, 128.6, -1, 1, SIGN.sortie);
    // Flags fly away from the gate opening.
    flag(234.8, -33.6, "fr", -1);
    flag(255.2, -33.6, "eu", 1);
    flag(234.8, 129.6, "fr", -1);
    flag(255.2, 129.6, "eu", 1);

    const isl = ISLANDS.map(island);
    for (const [x, z, h, lit] of TREES)
      planeTree(x, z, h, lit && (!mobile || h > 12.8));
    for (const [x, z, h] of CONIFERS) conifer(x, z, h);
    ferrie(FERRIE.x, FERRIE.z);
    bust(221.5, 13.4, 0);
    kiosk(232, 14.4, 0, SIGN.souvenirs, COL.frBlue);
    kiosk(258, 81.8, Math.PI, SIGN.cafe, COL.belt);
    for (const [x, z] of LAMPS) lamp(x, z);
    // Lamps at the island tips by the pillars.
    lamp(233.8, 9);
    lamp(256.2, 9);
    lamp(233.8, 87);
    lamp(256.2, 87);

    if (!far) {
      // Shrubs: seeded scatter clear of walks, ponds, trees and buildings.
      seed = 1189;
      for (const I of isl) {
        let placed = 0,
          tries = 0;
        const want = seg(6, 3);
        while (placed < want && tries++ < 200) {
          const x =
              I.spec.clamp[0] +
              1.5 +
              rnd() * (I.spec.clamp[1] - I.spec.clamp[0] - 3),
            z =
              I.spec.clamp[2] +
              1.5 +
              rnd() * (I.spec.clamp[3] - I.spec.clamp[2] - 3);
          if (!inPoly(I.pts, x, z) || lineDist(I.path, x, z) < 2.3) continue;
          if (
            I.pondPts &&
            Math.hypot(
              (x - I.spec.pond.x) / (I.spec.pond.rx + 1.6),
              (z - I.spec.pond.z) / (I.spec.pond.rz + 1.6),
            ) < 1
          )
            continue;
          if (
            TREES.some((t) => Math.hypot(t[0] - x, t[1] - z) < 2.4) ||
            CONIFERS.some((t) => Math.hypot(t[0] - x, t[1] - z) < 2.6)
          )
            continue;
          if (Math.abs(x - FERRIE.x) < 4.5 && Math.abs(z - FERRIE.z) < 3.6)
            continue;
          shrub(x, z, 0.8 + rnd() * 0.7);
          placed++;
        }
      }
      // Queues between the pillars (north z 20..30, south z 66..76): a block
      // by each pillar, the cross-axis aisle x 238.8..251.2 left open.
      const qn = mobile ? [21, 25, 29] : [20.6, 23.6, 26.6, 29.6],
        qs = mobile ? [67, 71, 75] : [66.4, 69.4, 72.4, 75.4];
      queue(229.8, 238.8, qn, seg(5, 2), 0);
      queue(251.2, 260.2, qn, seg(5, 2), 6);
      queue(229.8, 238.8, qs, seg(5, 2), 12);
      queue(251.2, 260.2, qs, seg(5, 2), 18);
      for (const [x, z, yaw, row] of [
        [234.3, 18.6, Math.PI, SIGN.billets],
        [255.7, 77.4, 0, SIGN.billets],
        [229.2, 24.5, Math.PI / 2, SIGN.lift],
        [260.8, 71.5, -Math.PI / 2, SIGN.lift],
      ]) {
        cube(
          x - Math.cos(yaw) * 1.1,
          1.1,
          z + Math.sin(yaw) * 1.1,
          0.1,
          2.2,
          0.1,
          COL.greyDark,
        );
        cube(
          x + Math.cos(yaw) * 1.1,
          1.1,
          z - Math.sin(yaw) * 1.1,
          0.1,
          2.2,
          0.1,
          COL.greyDark,
        );
        sign(x, 2.25, z, yaw, 2.6, row);
      }
      // People: at the gates, by the bust, on the walks.
      let k = 40;
      const spots = [
        [234.8, -29, -Math.PI / 2],
        [236, -31, 0.3],
        [235.6, -26.5, Math.PI],
        [255.4, -28.5, Math.PI / 2],
        [235, 125, Math.PI],
        [236.2, 127.5, 2.6],
        [254.8, 126, -Math.PI / 2],
        [222.6, 15.6, Math.PI],
        [220.2, 15.9, 2.8],
        [240.5, -8, 0.2],
        [249, 4, Math.PI],
        [242, 100, Math.PI - 0.2],
        [248.5, 113, 0.1],
        [255.6, 82, Math.PI / 2],
      ];
      for (const [x, z, yaw] of spots.slice(0, seg(spots.length, 7)))
        person(x, z, yaw, k++);
    }
  }

  // Near build.
  S = new Bin();
  L = new Bin(true);
  build();
  const near = new T.Group();
  near.name = "paris-base-near";
  const nearLit = S.mesh(litMat, "paris-base-lit");
  const nearGlow = L.mesh(glowMat, "paris-base-lights");
  // Far build: no figures, queues, shrubs, rails or bulbs.
  far = true;
  S = new Bin();
  L = new Bin(true);
  build();
  const farG = new T.Group();
  farG.name = "paris-base-far";
  const farLit = S.mesh(litMat, "paris-base-far-lit");
  const farGlow = L.mesh(glowMat, "paris-base-far-lights");
  far = false;
  S = L = null;
  for (const [g, a, b] of [
    [near, nearLit, nearGlow],
    [farG, farLit, farGlow],
  ]) {
    if (a) {
      a.receiveShadow = true;
      g.add(a);
    }
    if (b) {
      b.renderOrder = 2;
      g.add(b);
    }
    root.add(g);
  }
  farG.visible = false;
  for (const g of [box, cyl6, cyl4, limbGeo, cone8, cone4, blobGeo, plane])
    g.dispose();

  const B = BASE_AREA;
  let isFar = false;
  function update(dt, camera) {
    dt = Math.min(0.1, Math.max(0, dt || 0));
    if (!mobile) uTime.value += dt;
    if (!camera) return;
    const cx = camera.position.x,
      cz = camera.position.z,
      dx = Math.max(B.x0 - cx, 0, cx - B.x1),
      dz = Math.max(B.z0 - cz, 0, cz - B.z1),
      d = Math.hypot(dx, dz),
      f = d > LOD_FAR + (isFar ? -8 : 8);
    if (f !== isFar) {
      isFar = f;
      near.visible = !f;
      farG.visible = f;
    }
  }
  update.debug = {
    near,
    far: farG,
    indices: {
      near:
        (nearLit?.geometry.index.count ?? 0) +
        (nearGlow?.geometry.index.count ?? 0),
      far:
        (farLit?.geometry.index.count ?? 0) +
        (farGlow?.geometry.index.count ?? 0),
    },
    keepClear: { axis: AXIS, gate: GATE, pads: PADS, tower: TWR },
  };
  return { footprints, update, root };
}

export default buildBase;
