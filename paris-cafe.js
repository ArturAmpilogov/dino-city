// PARIS DC41 CAFE: the café corner on the north rim of Place du Trocadéro
// and the planted centre of the Place (?map=paris only, built from
// paris-city.js).
//
// After the owner's screenshot (user3.png) and the photographs of the
// corner (cafe1, cafe2, cafe4, cafe9) and the aerial (ph5): the wedge block
// where the two avenues leave the ring (apex about (-286, -6) in game
// metres) wears, left to right as seen from the ring, Le Malakoff (dark
// awning, gold lettering, warm light), the Carette pâtisserie (tan awning)
// and Café Kléber (navy awning, white script, cooler light). Under the
// awnings: lit glazed terraces; on the pavement in front: rattan bistro
// chairs facing the ring, small round tables with candles, chalk menu
// boards and small potted firs with lights. On the front pavement: a
// Trocadéro Métro entrance, a railed stair with the red METRO sign on its
// green post and the lit line plan. In the middle of the Place: the round
// lawn's flower borders, a clipped box hedge, a gravel ring and the
// equestrian monument on its tall stone pedestal, facing the tower axis.
// All modelling is original and generic (no likeness is attempted).
//
// Robust to a re-drawn map: the building is the paris-map.json outline that
// contains a point just behind the apex, its fronts are the outline edges
// facing the ring, and the terrace depth on each front comes from the gap to
// the nearest map road, so nothing reaches the carriageway.
//
// Demolition: the props of each facade bay go with it. The building's
// BatchedMesh instance is matched by its bounding box; the city batch's
// clip function (batch.userData.clip, called by demolition.js) is wrapped to
// see the fall height and the broken sections for that instance, and the
// instance's visibility tells when it is destroyed. A hidden bay's vertices
// collapse in the vertex shader (uHide), so nothing floats and the draw
// count does not change. The Place's lawn and monument are not attached.
//
// Cost: 2 draws (one lit vertex-coloured mesh, one unlit atlas mesh with
// alpha test for the lit lettering), no shadows cast, drawn only while the
// camera is near (NEAR), hidden with the other clutter in District view.
//
// buildCafe(scene, mobile) -> { root, update(dt, camera) }

import * as T from "three";

// ---- layout (game metres, +x toward the tower, +z south-west) --------------
const APEX = [-286, -6];
const INSIDE = [-286, -12]; // a point inside the wedge block
const RING = [-297, 48]; // centre of the Place's ring road
const LAWN_C = [-296, 48]; // centre of the planted circle
// Shops left to right as seen from the ring: [key, share of the frontage].
// The photographs (cafe1.jpg) show Le Malakoff on the left and Café Kléber on
// the right; swap the first and last entries to mirror the order.
const SHOPS = [
  ["malakoff", 0.44],
  ["carette", 0.12],
  ["kleber", 0.44],
];
const MAX_BAY = 4.5; // metres of frontage per hide group
const GROUPS = 32;

const lin = (hex) => {
  const c = new T.Color(hex);
  return [c.r, c.g, c.b];
};
const COL = {
  stone: lin(0xc9bfae),
  stoneDark: lin(0xa89e8c),
  bronze: lin(0x3c4a40),
  bronzeHi: lin(0x52604f),
  iron: lin(0x1d3428),
  ironDark: lin(0x15241c),
  rattan: lin(0x8c6a3e),
  rattanDark: lin(0x5e4426),
  cloth: lin(0xe8dcb4),
  wood: lin(0x4a3524),
  pot: lin(0x3a3f3a),
  fir: lin(0x1f3a26),
  firDark: lin(0x18301f),
  hedge: lin(0x2a4a2a),
  yew: lin(0x223f26),
  soil: lin(0x3b2d22),
  gravel: lin(0xb9ab90),
  coping: lin(0xb4ab9a),
  black: lin(0x161616),
  flowers: [
    lin(0xf2efe8),
    lin(0x6b3f8f),
    lin(0xb0263a),
    lin(0xe8d24a),
    lin(0xd06a9a),
  ],
  weave: [lin(0xd8c8a0), lin(0xa83a32), lin(0x2f4a7a)],
};
const SHOP = {
  malakoff: {
    awning: lin(0x2a1d16),
    glow: [1.0, 0.7, 0.36],
    weave: 1,
    sign: "signM",
    val: "valM",
    glass: "glassW",
  },
  carette: {
    awning: lin(0x8a7357),
    glow: [1.0, 0.78, 0.48],
    weave: 0,
    sign: "signC",
    val: "valC",
    glass: "glassW",
  },
  kleber: {
    awning: lin(0x1f2433),
    glow: [0.86, 0.8, 1.0],
    weave: 0,
    sign: "signK",
    val: "valK",
    glass: "glassK",
  },
};

// ---- small geometry helpers -------------------------------------------------
const pip = (p, x, z) => {
  let inside = false;
  for (let i = 0, j = p.length / 2 - 1; i < p.length / 2; j = i++) {
    const xi = p[i * 2],
      zi = p[i * 2 + 1],
      xj = p[j * 2],
      zj = p[j * 2 + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi)
      inside = !inside;
  }
  return inside;
};
const segDist = (x, z, ax, az, bx, bz) => {
  const ex = bx - ax,
    ez = bz - az,
    t = Math.max(
      0,
      Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)),
    );
  return Math.hypot(x - ax - ex * t, z - az - ez * t);
};

// One merged, non-indexed buffer: position, normal, colour, uv, group.
class Bin {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.uv = [];
    this.grp = [];
  }
  get count() {
    return this.pos.length / 3;
  }
  // A three geometry (unit primitive) placed by matrix m.
  add(geo, m, color, g = -1, rect = null) {
    const src = geo.index ? geo.toNonIndexed() : geo;
    const c = src.clone().applyMatrix4(m);
    const p = c.attributes.position.array,
      n = c.attributes.normal.array,
      u = c.attributes.uv?.array;
    for (let i = 0; i < p.length / 3; i++) {
      this.pos.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
      this.nor.push(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]);
      this.col.push(color[0], color[1], color[2]);
      if (rect && u)
        this.uv.push(
          rect[0] + (rect[2] - rect[0]) * u[i * 2],
          rect[1] + (rect[3] - rect[1]) * u[i * 2 + 1],
        );
      else this.uv.push(WHITE_UV[0], WHITE_UV[1]);
      this.grp.push(g);
    }
    c.dispose();
    if (src !== geo) src.dispose();
  }
  // Quad p0..p3 (uv 00, 10, 11, 01), turned to face `want` if given.
  quad(p0, p1, p2, p3, color, g = -1, rect = null, want = null) {
    const ax = p1[0] - p0[0],
      ay = p1[1] - p0[1],
      az = p1[2] - p0[2],
      bx = p2[0] - p0[0],
      by = p2[1] - p0[1],
      bz = p2[2] - p0[2];
    let nx = ay * bz - az * by,
      ny = az * bx - ax * bz,
      nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    const uvs = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
    let pts = [p0, p1, p2, p3];
    if (want && nx * want[0] + ny * want[1] + nz * want[2] < 0) {
      // Mirror the winding; the texture then reads left to right from `want`.
      pts = [p1, p0, p3, p2];
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const q = pts[k];
      this.pos.push(q[0], q[1], q[2]);
      this.nor.push(nx, ny, nz);
      this.col.push(color[0], color[1], color[2]);
      if (rect)
        this.uv.push(
          rect[0] + (rect[2] - rect[0]) * uvs[k][0],
          rect[1] + (rect[3] - rect[1]) * uvs[k][1],
        );
      else this.uv.push(WHITE_UV[0], WHITE_UV[1]);
      this.grp.push(g);
    }
  }
  tri(p0, p1, p2, color, g = -1, want = null) {
    this.quad(p0, p1, p2, p2, color, g, null, want);
    // The degenerate second triangle is harmless; drop it to save vertices.
    for (const a of [this.pos, this.nor]) a.length -= 9;
    this.col.length -= 9;
    this.uv.length -= 6;
    this.grp.length -= 3;
  }
  geometry() {
    if (!this.pos.length) return null;
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new T.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(this.col, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("grp", new T.Float32BufferAttribute(this.grp, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

// ---- atlas ------------------------------------------------------------------
const AT = 1024;
let WHITE_UV = [4 / AT, 1 - 4 / AT];
// Canvas rectangles [x, y, w, h] -> uv [u0, v0, u1, v1].
const RECTS = {
  white: [0, 0, 16, 16],
  signM: [0, 16, 1024, 128],
  signK: [0, 144, 1024, 128],
  signC: [0, 272, 512, 80],
  metro: [512, 272, 256, 80],
  valM: [0, 352, 1024, 64],
  valK: [0, 416, 1024, 64],
  valC: [0, 480, 1024, 64],
  plan: [0, 544, 128, 192],
  menu: [128, 544, 128, 192],
  pit: [256, 544, 128, 192],
  glassW: [384, 544, 256, 192],
  glassK: [640, 544, 256, 192],
};
const UV = {};
for (const [k, [x, y, w, h]] of Object.entries(RECTS))
  UV[k] = [
    (x + 1) / AT,
    1 - (y + h - 1) / AT,
    (x + w - 1) / AT,
    1 - (y + 1) / AT,
  ];
WHITE_UV = [(UV.white[0] + UV.white[2]) / 2, (UV.white[1] + UV.white[3]) / 2];

function drawAtlas() {
  const c = document.createElement("canvas");
  c.width = c.height = AT;
  const g = c.getContext("2d");
  g.clearRect(0, 0, AT, AT);
  let seed = 41;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const R = (k) => RECTS[k];
  g.fillStyle = "#fff";
  g.fillRect(...R("white"));
  const text = (k, s, font, fill, glow, bg, track = 0) => {
    const [x, y, w, h] = R(k);
    if (bg) {
      g.fillStyle = bg;
      g.fillRect(x, y, w, h);
    }
    g.save();
    g.font = font;
    g.textAlign = "center";
    g.textBaseline = "middle";
    if ("letterSpacing" in g) g.letterSpacing = `${track}px`;
    // Fit the text into the band.
    const m = g.measureText(s).width;
    const sx = Math.min(1, (w * 0.92) / (m || 1));
    g.translate(x + w / 2, y + h / 2 + 2);
    g.scale(sx, 1);
    if (glow) {
      g.shadowColor = glow;
      g.shadowBlur = 10;
    }
    g.fillStyle = fill;
    g.fillText(s, 0, 0);
    g.restore();
  };
  // Lit letters on transparent ground (alpha-tested).
  text(
    "signM",
    "LE MALAKOFF",
    "bold 104px Georgia, 'Times New Roman', serif",
    "#ffe2a6",
    null,
    null,
    6,
  );
  text(
    "signK",
    "CAFÉ KLÉBER",
    "bold 104px Georgia, 'Times New Roman', serif",
    "#fff8ee",
    null,
    null,
    6,
  );
  text(
    "signC",
    "CARETTE",
    "bold 58px Georgia, serif",
    "#e9cf8a",
    null,
    "#1d2a22",
    8,
  );
  {
    const [x, y, w, h] = R("signC");
    g.strokeStyle = "#b99a58";
    g.lineWidth = 3;
    g.strokeRect(x + 5, y + 5, w - 10, h - 10);
  }
  // Printed valances.
  text(
    "valM",
    "LE MALAKOFF   ·   BRASSERIE   ·   CAFÉ",
    "bold 34px Georgia, serif",
    "#d9b56a",
    null,
    "#2a1d16",
    3,
  );
  text(
    "valK",
    "Café Kléber",
    "italic bold 46px Georgia, serif",
    "#f4f1ea",
    null,
    "#1f2433",
  );
  text(
    "valC",
    "PÂTISSERIE      CARETTE      SALON DE THÉ",
    "bold 32px Georgia, serif",
    "#f6ead2",
    null,
    "#8a7357",
    2,
  );
  // The METRO sign: cream letters on red in a green frame.
  {
    const [x, y, w, h] = R("metro");
    g.fillStyle = "#1d3b2a";
    g.fillRect(x, y, w, h);
    g.fillStyle = "#b51f1b";
    g.fillRect(x + 8, y + 8, w - 16, h - 16);
    text(
      "metro",
      "METRO",
      "bold 52px 'Arial Narrow', Arial, sans-serif",
      "#f5ead0",
      null,
      null,
      6,
    );
  }
  // The line plan: station band, line badges, a lit poster.
  {
    const [x, y, w, h] = R("plan");
    g.fillStyle = "#1a2a24";
    g.fillRect(x, y, w, h);
    g.fillStyle = "#e9eef0";
    g.fillRect(x + 6, y + 6, w - 12, 34);
    g.font = "bold 15px Arial, sans-serif";
    g.textBaseline = "middle";
    g.fillStyle = "#123";
    const badge = (bx, col, t) => {
      g.fillStyle = col;
      g.beginPath();
      g.arc(x + bx, y + 23, 10, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = t === "M" ? "#fff" : "#123";
      g.textAlign = "center";
      g.fillText(t, x + bx, y + 24);
    };
    badge(18, "#2b3a8f", "M");
    badge(40, "#79bb92", "6");
    badge(62, "#cdc83f", "9");
    g.textAlign = "left";
    g.fillStyle = "#123";
    g.font = "bold 12px Arial, sans-serif";
    g.fillText("Trocadéro", x + 76, y + 24);
    const grd = g.createLinearGradient(0, y + 46, 0, y + h - 8);
    grd.addColorStop(0, "#f4e7cf");
    grd.addColorStop(1, "#c9d6e6");
    g.fillStyle = grd;
    g.fillRect(x + 8, y + 46, w - 16, h - 54);
    for (let i = 0; i < 9; i++) {
      g.strokeStyle = ["#2b3a8f", "#79bb92", "#cdc83f", "#c0392b"][i % 4];
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x + 12, y + 56 + i * 14);
      g.bezierCurveTo(
        x + 50,
        y + 50 + i * 17,
        x + 80,
        y + 70 + i * 9,
        x + w - 12,
        y + 60 + i * 15,
      );
      g.stroke();
    }
  }
  // Chalk menu board.
  {
    const [x, y, w, h] = R("menu");
    g.fillStyle = "#4a3524";
    g.fillRect(x, y, w, h);
    g.fillStyle = "#1c2220";
    g.fillRect(x + 7, y + 7, w - 14, h - 14);
    g.fillStyle = "#efe9dc";
    g.textAlign = "center";
    g.font = "italic bold 22px Georgia, serif";
    g.fillText("Menu", x + w / 2, y + 30);
    g.font = "13px Georgia, serif";
    g.fillText("Plat du jour", x + w / 2, y + 56);
    g.strokeStyle = "rgba(239,233,220,0.75)";
    g.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      const yy = y + 76 + i * 15,
        l = 40 + rnd() * 40;
      g.beginPath();
      g.moveTo(x + 18, yy);
      g.lineTo(x + 18 + l, yy);
      g.stroke();
      g.fillRect(x + w - 34, yy - 2, 14, 3);
    }
  }
  // The Métro stair seen from above: steps darkening down to the passage.
  {
    const [x, y, w, h] = R("pit");
    for (let i = 0; i < 16; i++) {
      const k = i / 15;
      g.fillStyle = `rgb(${Math.round(150 - 128 * k)},${Math.round(146 - 126 * k)},${Math.round(136 - 118 * k)})`;
      g.fillRect(x, y + (i * h) / 16, w, h / 16 + 1);
      g.fillStyle = "rgba(0,0,0,0.35)";
      g.fillRect(x, y + ((i + 1) * h) / 16 - 2, w, 2);
    }
    g.fillStyle = "rgba(255,214,140,0.35)";
    g.fillRect(x + w * 0.2, y + h - 18, w * 0.6, 14);
  }
  // Lit glazed terrace: warm room, tables, sitters, mullions.
  const glass = (k, room, accent) => {
    const [x, y, w, h] = R(k);
    const grd = g.createLinearGradient(0, y, 0, y + h);
    grd.addColorStop(0, room[0]);
    grd.addColorStop(0.55, room[1]);
    grd.addColorStop(1, room[2]);
    g.fillStyle = grd;
    g.fillRect(x, y, w, h);
    for (let i = 0; i < 9; i++) {
      g.fillStyle = "rgba(255,240,200,0.9)";
      g.beginPath();
      g.arc(x + 14 + i * 29, y + 18, 5, 0, Math.PI * 2);
      g.fill();
    }
    for (let i = 0; i < 12; i++) {
      const px = x + 8 + rnd() * (w - 16);
      g.fillStyle = `rgba(${30 + rnd() * 40},${22 + rnd() * 25},${20 + rnd() * 20},0.8)`;
      g.beginPath();
      g.ellipse(px, y + h * 0.6, 7, 14, 0, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.arc(px, y + h * 0.6 - 20, 6, 0, Math.PI * 2);
      g.fill();
    }
    for (let i = 0; i < 6; i++) {
      g.fillStyle = "rgba(245,236,210,0.9)";
      g.fillRect(x + 10 + i * 42, y + h * 0.7, 26, 5);
    }
    if (accent) {
      g.fillStyle = accent;
      g.fillRect(x, y + 4, w, 4);
    }
    g.fillStyle = "rgba(20,18,16,0.85)";
    for (let i = 0; i <= 4; i++) g.fillRect(x + (i * w) / 4 - 3, y, 6, h);
    g.fillRect(x, y + h - 26, w, 26);
    g.fillRect(x, y, w, 5);
  };
  glass("glassW", ["#7a4a22", "#e0a058", "#5a3a20"], null);
  glass("glassK", ["#5a4a6a", "#d8b48a", "#4a3a3a"], "rgba(150,110,255,0.9)");
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  return t;
}

// ---- shader hook: per-group hiding -------------------------------------------
function hideable(material, hide, key) {
  material.onBeforeCompile = (s) => {
    s.uniforms.uHide = hide;
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        `#include <common>\nattribute float grp;\nuniform float uHide[${GROUPS}];`,
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nif (grp > -0.5 && uHide[int(grp + 0.5)] > 0.5) transformed = vec3(0.0, -500.0, 0.0);",
      );
  };
  material.customProgramCacheKey = () => key;
}

/**
 * Builds the café corner and the Place's planted centre. The meshes appear
 * once paris-map.json has loaded (dynamic import, so other maps never pay).
 */
export function buildCafe(scene, mobile) {
  const root = new T.Group();
  root.name = "paris-cafe";
  scene.add(root);
  const hide = { value: new Float32Array(GROUPS) };
  const state = {
    meshes: [],
    box: null,
    outline: null,
    anchors: [], // group -> [x, z]
    instance: -1,
    batch: null,
    tries: 0,
    top: 1e4,
    cuts: [null, null],
    dirty: true,
    shownAll: true,
  };

  import("./paris-map.json")
    .then((m) => build(m.default ?? m))
    .catch((e) => console.warn("paris cafe", e));

  function build(map) {
    const b = (map.buildings ?? []).find((o) => pip(o.p, INSIDE[0], INSIDE[1]));
    const roads = map.roads ?? [];
    const trees = map.trees ?? [];
    const S = new Bin(),
      L = new Bin();
    let seed = 4141;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

    // Unit primitives (indexed; Bin converts).
    const box = new T.BoxGeometry(1, 1, 1);
    const cyl = (n, open = false) =>
      new T.CylinderGeometry(1, 1, 1, n, 1, open);
    const cyl8 = cyl(mobile ? 6 : 8),
      cyl6 = cyl(6),
      cyl5o = cyl(5, true),
      cone6 = new T.ConeGeometry(1, 1, 6, 1, true),
      cone5 = new T.ConeGeometry(1, 1, 5, 1, true),
      tuft = new T.ConeGeometry(1, 1, 4, 1, true),
      ball = new T.SphereGeometry(1, mobile ? 8 : 10, mobile ? 6 : 7),
      plane = new T.PlaneGeometry(1, 1);
    const m4 = new T.Matrix4(),
      q = new T.Quaternion(),
      e = new T.Euler(),
      v = new T.Vector3(),
      sc = new T.Vector3();
    const M = (x, y, z, ry, sx, sy, sz, rx = 0, rz = 0) => {
      e.set(rx, ry, rz, "YXZ");
      q.setFromEuler(e);
      return m4.compose(v.set(x, y, z), q, sc.set(sx, sy, sz));
    };

    // Pavement gap: metres from (x, z) to the nearest carriageway edge.
    const gap = (x, z) => {
      let best = 1e9;
      for (const r of roads) {
        const p = r.p;
        if (!p) continue;
        for (let i = 0; i + 3 < p.length; i += 2)
          best = Math.min(
            best,
            segDist(x, z, p[i], p[i + 1], p[i + 2], p[i + 3]) - (r.w ?? 8) / 2,
          );
      }
      return best;
    };
    const nearTree = (x, z, r) => {
      for (let i = 0; i < trees.length; i += 2)
        if (Math.hypot(trees[i] - x, trees[i + 1] - z) < r) return true;
      return false;
    };

    // ---- the café fronts ------------------------------------------------------
    let metroDone = false;
    if (b) {
      const p = b.p,
        n = p.length / 2;
      state.outline = p;
      // Outline edges with outward normals.
      const edges = [];
      for (let i = 0; i < n; i++) {
        const ax = p[i * 2],
          az = p[i * 2 + 1],
          bx = p[((i + 1) % n) * 2],
          bz = p[((i + 1) % n) * 2 + 1],
          len = Math.hypot(bx - ax, bz - az);
        if (len < 1e-3) {
          edges.push(null);
          continue;
        }
        const tx = (bx - ax) / len,
          tz = (bz - az) / len;
        let nx = tz,
          nz = -tx;
        const mx = (ax + bx) / 2,
          mz = (az + bz) / 2;
        if (pip(p, mx + nx * 0.3, mz + nz * 0.3)) ((nx = -nx), (nz = -nz));
        const rx = RING[0] - mx,
          rz = RING[1] - mz,
          rl = Math.hypot(rx, rz);
        const front =
          len >= 1 &&
          (nx * rx + nz * rz) / rl > -0.5 &&
          Math.hypot(mx - APEX[0], mz - APEX[1]) < 26;
        edges.push({ ax, az, bx, bz, len, tx, tz, nx, nz, mx, mz, front });
      }
      // The run of front edges, in outline order, starting after a back edge.
      let start = edges.findIndex(
        (ed, i) => ed?.front && !edges[(i - 1 + n) % n]?.front,
      );
      const chain = [];
      if (start >= 0)
        for (let k = 0; k < n; k++) {
          const ed = edges[(start + k) % n];
          if (ed === null) continue;
          if (!ed.front) break;
          chain.push(ed);
        }
      // Left to right as seen from the ring.
      if (chain.length) {
        const fx = APEX[0] - RING[0],
          fz = APEX[1] - RING[1],
          fl = Math.hypot(fx, fz),
          rx = -fz / fl,
          rz = fx / fl;
        const a = chain[0],
          z = chain[chain.length - 1];
        if ((z.mx - a.mx) * rx + (z.mz - a.mz) * rz < 0) {
          chain.reverse();
          for (const ed of chain) {
            [ed.ax, ed.az, ed.bx, ed.bz] = [ed.bx, ed.bz, ed.ax, ed.az];
            ed.tx = -ed.tx;
            ed.tz = -ed.tz;
          }
        }
      }
      const total = chain.reduce((s, ed) => s + ed.len, 0);
      // Cut the chain into pieces: one shop, one edge, at most MAX_BAY long.
      // The main front (the long edge facing the ring most squarely) is
      // shared out as in the photographs: the end shops take its outer
      // parts and wrap round the sides, the pâtisserie sits in its middle.
      const facing = (ed) =>
        (ed.nx * (RING[0] - ed.mx) + ed.nz * (RING[1] - ed.mz)) /
        Math.hypot(RING[0] - ed.mx, RING[1] - ed.mz);
      let main = null;
      for (const ed of chain)
        if (ed.len >= 7 && (!main || facing(ed) > facing(main))) main = ed;
      const cutsAt = [];
      if (main) {
        let at = 0;
        for (const ed of chain) {
          if (ed === main) break;
          at += ed.len;
        }
        cutsAt.push(at + main.len * 0.38, at + main.len * 0.62, total);
      } else {
        let acc = 0;
        for (const [, share] of SHOPS) cutsAt.push((acc += share) * total);
      }
      const pieces = [];
      let s0 = 0;
      for (const ed of chain) {
        let a = 0;
        while (a < ed.len - 1e-3) {
          const at = s0 + a;
          const shopI = Math.min(
            SHOPS.length - 1,
            cutsAt.findIndex((c) => at < c - 1e-3),
          );
          const shopEnd = cutsAt[shopI] - s0;
          let b2 = Math.min(ed.len, shopEnd, a + MAX_BAY);
          if (
            ed.len - b2 < 0.8 &&
            b2 < ed.len &&
            Math.min(ed.len, shopEnd) === ed.len
          )
            b2 = ed.len;
          pieces.push({ ed, a, b: b2, shop: SHOPS[shopI][0] });
          a = b2;
        }
        s0 += ed.len;
      }
      // Facade point along edge ed at distance s, d metres out, height y.
      const F = (ed, s, d, y) => [
        ed.ax + ed.tx * s + ed.nx * d,
        y,
        ed.az + ed.tz * s + ed.nz * d,
      ];
      const H0 = 3.55,
        H1 = 2.8;
      pieces.forEach((pc, i) => {
        pc.g = Math.min(GROUPS - 2, i);
        const { ed } = pc;
        const sm = (pc.a + pc.b) / 2;
        state.anchors[pc.g] = [
          ed.ax + ed.tx * sm - ed.nx * 0.4,
          ed.az + ed.tz * sm - ed.nz * 0.4,
        ];
        let c = 1e9;
        for (const s of [pc.a + 0.2, sm, pc.b - 0.2])
          c = Math.min(c, gap(...[F(ed, s, 0, 0)[0], F(ed, s, 0, 0)[2]]));
        pc.c = c;
        pc.d = Math.max(0.9, Math.min(2.8, c - 0.9));
        pc.glass = c >= 4.2;
        pc.terrace = c - (pc.d + 1.55) >= 1.7;
      });
      const ownTop = (pc) => SHOP[pc.shop];
      for (let i = 0; i < pieces.length; i++) {
        const pc = pieces[i],
          { ed, a, b: bb, d, g } = pc,
          sh = ownTop(pc),
          up = [0, 1, 0],
          out = [ed.nx, 0, ed.nz];
        // Awning: fabric on top, warm glow beneath, valance at the front.
        S.quad(
          F(ed, a, 0.06, H0),
          F(ed, bb, 0.06, H0),
          F(ed, bb, d, H1),
          F(ed, a, d, H1),
          sh.awning,
          g,
          null,
          up,
        );
        L.quad(
          F(ed, a, 0.06, H0 - 0.02),
          F(ed, bb, 0.06, H0 - 0.02),
          F(ed, bb, d, H1 - 0.02),
          F(ed, a, d, H1 - 0.02),
          sh.glow.map((k) => k * 0.42),
          g,
          null,
          [0, -1, 0],
        );
        S.quad(
          F(ed, a, d, H1 - 0.36),
          F(ed, bb, d, H1 - 0.36),
          F(ed, bb, d, H1),
          F(ed, a, d, H1),
          sh.awning,
          g,
          null,
          out,
        );
        // Convex corner with the next piece of the same frontage.
        const nx2 = pieces[i + 1];
        if (nx2 && nx2.ed !== ed && nx2.a === 0) {
          const V = F(ed, ed.len, 0.06, H0);
          const A = F(ed, ed.len, d, H1),
            B = F(nx2.ed, 0, nx2.d, H1);
          const cross = ed.tx * nx2.ed.tz - ed.tz * nx2.ed.tx;
          const turnOut = cross * (ed.tx * ed.nz - ed.tz * ed.nx) < 0;
          if (turnOut) {
            S.tri(
              V,
              A,
              B,
              nx2.shop === pc.shop ? sh.awning : SHOP[nx2.shop].awning,
              nx2.g,
              up,
            );
            S.quad(
              [A[0], H1 - 0.36, A[2]],
              [B[0], H1 - 0.36, B[2]],
              B,
              A,
              sh.awning,
              nx2.g,
              null,
              [ed.nx + nx2.ed.nx, 0, ed.nz + nx2.ed.nz],
            );
          }
        }
        // Bulbs under the awning's front edge.
        for (let s = a + 0.6; s < bb - 0.3; s += 1.3) {
          const [x, , z] = F(ed, s, d - 0.15, 0);
          L.add(box, M(x, H1 + 0.02, z, 0, 0.09, 0.06, 0.09), sh.glow, g);
        }
        // Lit glazed terrace under the awning, with its posts.
        if (pc.glass) {
          const gd = d - 0.12;
          L.quad(
            F(ed, a, gd, 0.05),
            F(ed, bb, gd, 0.05),
            F(ed, bb, gd, H1 - 0.05),
            F(ed, a, gd, H1 - 0.05),
            [1, 1, 1],
            g,
            UV[sh.glass],
            out,
          );
          for (
            let s = a;
            s <= bb + 1e-3;
            s += Math.max(1, (bb - a) / Math.max(1, Math.round((bb - a) / 1.6)))
          ) {
            const [x, , z] = F(ed, Math.min(s, bb), gd + 0.03, 0);
            S.add(box, M(x, H1 / 2, z, 0, 0.07, H1, 0.07), COL.black, g);
          }
          // Glass returns at the two ends of the frontage.
          for (const [s, w] of [
            [i === 0 ? a : null, -1],
            [i === pieces.length - 1 ? bb : null, 1],
          ])
            if (s !== null)
              L.quad(
                F(ed, s, 0.06, 0.05),
                F(ed, s, gd, 0.05),
                F(ed, s, gd, H1 - 0.05),
                F(ed, s, 0.06, H1 - 0.05),
                [0.8, 0.8, 0.8],
                g,
                UV[sh.glass],
                [ed.tx * w, 0, ed.tz * w],
              );
        }
        // Chairs facing the ring, tables in front, candles.
        if (pc.terrace) {
          const step = mobile ? 0.95 : 0.78;
          const weave = COL.weave[sh.weave];
          let k = 0;
          for (let s = a + 0.45; s < bb - 0.35; s += step, k++) {
            const [cx, , cz] = F(ed, s, d + 0.5, 0);
            if (nearTree(cx, cz, 0.9)) continue;
            chair(cx, cz, Math.atan2(ed.nx, ed.nz), weave, g);
            if (k % 2 === 0) {
              const [tx, , tz] = F(ed, s + step / 2, d + 1.15, 0);
              if (!nearTree(tx, tz, 0.9)) table(tx, tz, sh.glow, g);
            }
          }
        }
        // Small potted firs with lights between the terrace bays.
        if (pc.c >= d + 1.3 && (i % 2 === 0 || pc.ed !== pieces[i - 1]?.ed)) {
          const [fx, , fz] = F(ed, a + 0.35, d + 0.38, 0);
          if (!nearTree(fx, fz, 0.8)) fir(fx, fz, g);
        }
      }
      // Menu boards at each shop's ends; lettering over each shop.
      for (const [key] of SHOPS) {
        const own = pieces.filter((pc) => pc.shop === key);
        if (!own.length) continue;
        const sh = SHOP[key];
        const first = own[0],
          last = own[own.length - 1];
        for (const [pc, s] of [
          [first, first.a + 0.25],
          [last, last.b - 0.25],
        ])
          if (pc.c >= pc.d + 1.4) {
            const [x, , z] = F(pc.ed, s, pc.d + 0.4, 0);
            menuBoard(x, z, Math.atan2(pc.ed.tx, pc.ed.tz), pc.g);
          }
        // Lettering over the shop's part of the main front, and over the
        // longest side it wraps round.
        const byEdge = new Map();
        for (const pc of own)
          byEdge.set(pc.ed, (byEdge.get(pc.ed) ?? 0) + pc.b - pc.a);
        const signEdges = [];
        if (main && (byEdge.get(main) ?? 0) >= 2.5) signEdges.push(main);
        let side = null,
          bl = 3.5;
        for (const [ed, l] of byEdge)
          if (ed !== main && l > bl) ((side = ed), (bl = l));
        if (side) signEdges.push(side);
        for (const best of signEdges) {
          const span = own.filter((pc) => pc.ed === best);
          const a = span[0].a,
            bb = span[span.length - 1].b,
            mid = (a + bb) / 2,
            g = span[Math.floor(span.length / 2)].g,
            d = Math.min(...span.map((pc) => pc.d));
          const out = [best.nx, 0, best.nz];
          const big = key !== "carette";
          const w = Math.min(bb - a - 0.3, big ? 7.5 : 3.2),
            h = big ? w / 7.2 : w / 5.6;
          const y0 = H0 + 0.12;
          L.quad(
            F(best, mid - w / 2, 0.14, y0),
            F(best, mid + w / 2, 0.14, y0),
            F(best, mid + w / 2, 0.14, y0 + h),
            F(best, mid - w / 2, 0.14, y0 + h),
            [1, 1, 1],
            g,
            UV[sh.sign],
            out,
          );
          // Printed name on the valance.
          const vw = Math.min(bb - a - 0.2, big ? 6 : 4.4);
          L.quad(
            F(best, mid - vw / 2, d + 0.012, H1 - 0.34),
            F(best, mid + vw / 2, d + 0.012, H1 - 0.34),
            F(best, mid + vw / 2, d + 0.012, H1 - 0.02),
            F(best, mid - vw / 2, d + 0.012, H1 - 0.02),
            [0.85, 0.85, 0.85],
            g,
            UV[sh.val],
            out,
          );
        }
      }
      // The Métro entrance on the widest front pavement.
      const fronts = chain
        .filter((ed) => ed.len >= 7)
        .sort((x, y) => facing(y) - facing(x));
      // Spots are tried along each front's line (it may run on past the
      // edge onto a collinear one), nearest 62 % along first, clear of the
      // terrace, the street trees, the building and the carriageway.
      const along = 4.4,
        across = 1.7;
      const tries = [];
      for (const ed of fronts)
        for (let s = along / 2 - 2; s <= ed.len + 5 - along / 2; s += 0.5)
          tries.push([
            ed,
            s,
            fronts.indexOf(ed) * 100 + Math.abs(s - ed.len * 0.62),
          ]);
      tries.sort((x, y) => x[2] - y[2]);
      for (const [ed, s] of tries) {
        const [cx, , cz] = F(ed, s, 0, 0);
        const deep = Math.max(
          0,
          ...pieces
            .filter((pc) => {
              const sm = (pc.a + pc.b) / 2;
              const [px, , pz] = F(pc.ed, sm, 0, 0);
              return Math.hypot(px - cx, pz - cz) < 7;
            })
            .map((pc) => pc.d + (pc.terrace ? 1.55 : 0.4)),
        );
        const d0 = deep + 0.45,
          d1 = d0 + across;
        let ok = true;
        for (
          let t = s - along / 2 - 0.3;
          t <= s + along / 2 + 0.25 && ok;
          t += (along + 0.55) / 5
        )
          for (const d of [d0, (d0 + d1) / 2, d1]) {
            const [x, , z] = F(ed, t, d, 0);
            if (pip(b.p, x, z) || gap(x, z) < 1.4 || nearTree(x, z, 0.75)) {
              ok = false;
              break;
            }
          }
        if (!ok) continue;
        metro(ed, s, along, d0, d1, F, GROUPS - 1);
        state.anchors[GROUPS - 1] = null; // goes only with the whole building
        metroDone = true;
        break;
      }
    }

    // ---- the Place's planted centre ------------------------------------------
    const [lx, lz] = LAWN_C;
    const green = (map.green ?? []).find((ring) => pip(ring, lx, lz));
    if (green) {
      const ring = (r0, r1, y, color, seg = 48) => {
        for (let i = 0; i < seg; i++) {
          const a0 = (i / seg) * Math.PI * 2,
            a1 = ((i + 1) / seg) * Math.PI * 2;
          const P = (r, a) => [lx + Math.cos(a) * r, y, lz + Math.sin(a) * r];
          S.quad(
            P(r0, a0),
            P(r1, a0),
            P(r1, a1),
            P(r0, a1),
            color,
            -1,
            null,
            [0, 1, 0],
          );
        }
      };
      const fits = (r) => {
        for (let i = 0; i < 32; i++) {
          const a = (i / 32) * Math.PI * 2;
          if (!pip(green, lx + Math.cos(a) * r, lz + Math.sin(a) * r))
            return false;
        }
        return true;
      };
      let R = 14.6;
      while (R > 8 && !fits(R + 0.6)) R -= 0.4;
      // Outer border: clipped box hedge and a band of winter bedding.
      const segN = mobile ? 28 : 40;
      for (let i = 0; i < segN; i++) {
        const a = ((i + 0.5) / segN) * Math.PI * 2,
          len = ((Math.PI * 2 * R) / segN) * 1.02;
        S.add(
          box,
          M(
            lx + Math.cos(a) * R,
            0.3,
            lz + Math.sin(a) * R,
            -a,
            0.55,
            0.5,
            len,
          ),
          COL.hedge,
        );
      }
      ring(R - 1.7, R - 0.3, 0.078, COL.soil, segN);
      ring(7.2, 8.6, 0.074, COL.gravel, segN);
      ring(3.2, 5.2, 0.078, COL.soil, mobile ? 20 : 28);
      ring(0, 3.2, 0.074, COL.gravel, mobile ? 16 : 20);
      const flowers = (r0, r1, count) => {
        for (let k = 0; k < count; k++) {
          const a = rnd() * Math.PI * 2,
            r = r0 + 0.15 + rnd() * (r1 - r0 - 0.3);
          const x = lx + Math.cos(a) * r,
            z = lz + Math.sin(a) * r;
          const cI = (Math.floor(a * 3) + (r > 8 ? 1 : 0)) % COL.flowers.length;
          S.add(
            tuft,
            M(x, 0.16, z, rnd() * 3, 0.17, 0.2, 0.17),
            COL.flowers[cI],
          );
        }
      };
      flowers(R - 1.7, R - 0.3, mobile ? 150 : 300);
      flowers(3.2, 5.2, mobile ? 40 : 80);
      // Clipped yews round the central bed.
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
        const x = lx + Math.cos(a) * 4.2,
          z = lz + Math.sin(a) * 4.2;
        S.add(cone6, M(x, 0.95, z, 0, 0.45, 1.6, 0.45), COL.yew);
        S.add(cyl6, M(x, 0.1, z, 0, 0.32, 0.2, 0.32), COL.soil);
      }
      monument(lx, lz);
    }

    function chair(x, z, ry, weave, g) {
      // Rattan bistro chair; local +z is the way the sitter faces.
      const c = Math.cos(ry),
        s = Math.sin(ry);
      const P = (lx2, lz2) => [x + lx2 * c + lz2 * s, z - lx2 * s + lz2 * c];
      S.add(box, M(x, 0.46, z, ry, 0.42, 0.05, 0.42), weave, g);
      const [bx, bz] = P(0, -0.21);
      S.add(box, M(bx, 0.7, bz, ry, 0.42, 0.42, 0.04, -0.12), weave, g);
      for (const sx of [-0.19, 0.19]) {
        const [fx, fz] = P(sx, 0);
        S.add(box, M(fx, 0.23, fz, ry, 0.035, 0.46, 0.4), COL.rattan, g);
        if (!mobile) {
          const [ux, uz] = P(sx, -0.2);
          S.add(
            box,
            M(ux, 0.66, uz, ry, 0.035, 0.42, 0.035, -0.12),
            COL.rattanDark,
            g,
          );
        }
      }
    }
    function table(x, z, glow, g) {
      S.add(cyl8, M(x, 0.735, z, 0, 0.32, 0.03, 0.32), COL.cloth, g);
      S.add(cyl5o, M(x, 0.37, z, 0, 0.03, 0.72, 0.03), COL.black, g);
      S.add(cyl5o, M(x, 0.02, z, 0, 0.2, 0.04, 0.2), COL.black, g);
      L.add(box, M(x, 0.79, z, 0, 0.05, 0.08, 0.05), glow, g);
    }
    function fir(x, z, g) {
      S.add(cyl8, M(x, 0.22, z, 0, 0.28, 0.44, 0.28), COL.pot, g);
      S.add(cone6, M(x, 1.0, z, 0, 0.36, 1.2, 0.36), COL.fir, g);
      S.add(cone6, M(x, 1.45, z, 0.5, 0.24, 0.7, 0.24), COL.firDark, g);
      for (let k = 0; k < (mobile ? 4 : 7); k++) {
        const h = 0.55 + k * 0.17,
          r = 0.34 * (1 - (h - 0.4) / 1.4),
          a = k * 2.2;
        L.add(
          box,
          M(x + Math.cos(a) * r, h, z + Math.sin(a) * r, 0, 0.05, 0.05, 0.05),
          [1, 0.82, 0.5],
          g,
        );
      }
    }
    function menuBoard(x, z, ry, g) {
      // A-frame chalkboard, faces along the pavement both ways.
      const c = Math.cos(ry),
        s = Math.sin(ry);
      for (const side of [-1, 1]) {
        const ox = s * 0.14 * side,
          oz = c * 0.14 * side;
        const tilt = -0.16 * side;
        S.add(
          box,
          M(x + ox, 0.5, z + oz, ry, 0.62, 1.0, 0.04, tilt),
          COL.wood,
          g,
        );
        // Board face on the outside of each leaf.
        const fx = x + s * 0.17 * side,
          fz = z + c * 0.17 * side;
        const hw = 0.26,
          tx = c,
          tz = -s;
        const lean = -0.08 * side;
        L.quad(
          [fx - tx * hw - s * lean, 0.12, fz - tz * hw - c * lean],
          [fx + tx * hw - s * lean, 0.12, fz + tz * hw - c * lean],
          [fx + tx * hw + s * lean, 0.9, fz + tz * hw + c * lean],
          [fx - tx * hw + s * lean, 0.9, fz - tz * hw + c * lean],
          [0.8, 0.8, 0.8],
          g,
          UV.menu,
          [s * side, 0, c * side],
        );
      }
    }
    function metro(ed, s, along, d0, d1, F, g) {
      const a0 = s - along / 2,
        a1 = s + along / 2;
      const out = [ed.nx, 0, ed.nz];
      // Stair seen from above (descending toward the closed end, a0).
      L.quad(
        F(ed, a1, d0, 0.035),
        F(ed, a1, d1, 0.035),
        F(ed, a0, d1, 0.035),
        F(ed, a0, d0, 0.035),
        [0.9, 0.9, 0.9],
        g,
        UV.pit,
        [0, 1, 0],
      );
      // Stone coping and the green cast-iron railing on three sides.
      const rail = (p0, p1) => {
        const dx = p1[0] - p0[0],
          dz = p1[2] - p0[2],
          len = Math.hypot(dx, dz),
          ry = Math.atan2(dx, dz),
          mx = (p0[0] + p1[0]) / 2,
          mz = (p0[2] + p1[2]) / 2;
        S.add(box, M(mx, 0.08, mz, ry, 0.26, 0.16, len + 0.26), COL.coping, g);
        S.add(box, M(mx, 0.98, mz, ry, 0.06, 0.05, len), COL.iron, g);
        S.add(box, M(mx, 0.32, mz, ry, 0.04, 0.04, len), COL.iron, g);
        const k = Math.max(2, Math.round(len / (mobile ? 0.6 : 0.3)));
        for (let i = 0; i <= k; i++) {
          const t = i / k;
          S.add(
            box,
            M(
              p0[0] + dx * t,
              0.57,
              p0[2] + dz * t,
              ry,
              i % 4 === 0 ? 0.06 : 0.025,
              i % 4 === 0 ? 0.82 : 0.66,
              i % 4 === 0 ? 0.06 : 0.025,
            ),
            COL.iron,
            g,
          );
        }
      };
      rail(F(ed, a0, d0, 0), F(ed, a1, d0, 0));
      rail(F(ed, a0, d1, 0), F(ed, a1, d1, 0));
      rail(F(ed, a0, d0, 0), F(ed, a0, d1, 0));
      // The sign post at the open end, sign facing the ring.
      const [px, , pz] = F(ed, a1 + 0.2, d1 + 0.05, 0);
      S.add(cyl6, M(px, 0.25, pz, 0, 0.16, 0.5, 0.16), COL.ironDark, g);
      S.add(cyl6, M(px, 1.85, pz, 0, 0.07, 3.3, 0.07), COL.iron, g);
      S.add(cyl6, M(px, 3.6, pz, 0, 0.11, 0.2, 0.11), COL.iron, g);
      const ry = Math.atan2(ed.tx, ed.tz);
      S.add(box, M(px, 3.95, pz, ry, 0.12, 0.42, 1.25), COL.ironDark, g);
      const sw = 0.62,
        sh2 = 0.2;
      for (const side of [1, -1]) {
        const ox = ed.nx * 0.065 * side,
          oz = ed.nz * 0.065 * side;
        L.quad(
          [
            px - ed.tx * sw * side + ox,
            3.95 - sh2,
            pz - ed.tz * sw * side + oz,
          ],
          [
            px + ed.tx * sw * side + ox,
            3.95 - sh2,
            pz + ed.tz * sw * side + oz,
          ],
          [
            px + ed.tx * sw * side + ox,
            3.95 + sh2,
            pz + ed.tz * sw * side + oz,
          ],
          [
            px - ed.tx * sw * side + ox,
            3.95 + sh2,
            pz - ed.tz * sw * side + oz,
          ],
          [1, 1, 1],
          g,
          UV.metro,
          [ed.nx * side, 0, ed.nz * side],
        );
      }
      L.add(ball, M(px, 4.32, pz, 0, 0.13, 0.13, 0.13), [1, 0.85, 0.6], g);
      // The lit line plan at the closed end, facing the ring.
      const [qx, , qz] = F(ed, a0 - 0.55, (d0 + d1) / 2, 0);
      for (const o of [-0.5, 0.5])
        S.add(
          box,
          M(qx + ed.tx * o, 1.0, qz + ed.tz * o, ry, 0.06, 2.0, 0.06),
          COL.iron,
          g,
        );
      S.add(box, M(qx, 1.35, qz, ry, 0.08, 1.45, 1.04), COL.ironDark, g);
      const hw = 0.46;
      L.quad(
        [
          qx - ed.tx * hw + ed.nx * 0.045,
          0.66,
          qz - ed.tz * hw + ed.nz * 0.045,
        ],
        [
          qx + ed.tx * hw + ed.nx * 0.045,
          0.66,
          qz + ed.tz * hw + ed.nz * 0.045,
        ],
        [
          qx + ed.tx * hw + ed.nx * 0.045,
          2.04,
          qz + ed.tz * hw + ed.nz * 0.045,
        ],
        [
          qx - ed.tx * hw + ed.nx * 0.045,
          2.04,
          qz - ed.tz * hw + ed.nz * 0.045,
        ],
        [0.95, 0.95, 0.95],
        g,
        UV.plan,
        out,
      );
    }
    function monument(x, z) {
      // Stepped stone base, tall pedestal with cornice, bronze rider
      // walking toward the tower (+x).
      S.add(box, M(x, 0.2, z, 0, 6.2, 0.4, 3.6), COL.stoneDark);
      S.add(box, M(x, 0.55, z, 0, 5.4, 0.3, 3.0), COL.stone);
      S.add(box, M(x, 2.8, z, 0, 4.4, 4.2, 2.1), COL.stone);
      S.add(box, M(x, 4.5, z, 0, 4.6, 0.12, 2.3), COL.stoneDark);
      S.add(box, M(x, 4.75, z, 0, 4.9, 0.38, 2.5), COL.stone);
      S.add(box, M(x + 2.21, 2.6, z, 0, 0.02, 1.0, 1.3), COL.bronze); // inscription plaque
      const k = 1.25,
        y0 = 4.94;
      const B = (
        lx2,
        ly,
        lz2,
        sx,
        sy,
        sz,
        geo,
        color = COL.bronze,
        rz = 0,
        rx = 0,
      ) =>
        S.add(
          geo,
          M(
            x + lx2 * k,
            y0 + ly * k,
            z + lz2 * k,
            0,
            sx * k,
            sy * k,
            sz * k,
            rx,
            rz,
          ),
          color,
        );
      // Horse.
      B(0, 1.75, 0, 1.25, 0.6, 0.48, ball);
      B(1.0, 1.85, 0, 0.62, 0.62, 0.46, ball, COL.bronzeHi);
      B(-1.0, 1.82, 0, 0.62, 0.62, 0.5, ball);
      B(1.45, 2.45, 0, 0.3, 1.25, 0.26, cyl8, COL.bronze, -0.75);
      B(1.98, 2.86, 0, 0.18, 0.85, 0.2, cyl8, COL.bronzeHi, -1.95);
      B(1.8, 3.12, 0.07, 0.05, 0.16, 0.05, cone5, COL.bronze);
      B(1.8, 3.12, -0.07, 0.05, 0.16, 0.05, cone5, COL.bronze);
      B(1.35, 2.75, 0, 0.06, 0.65, 0.05, box, COL.bronzeHi, -0.75); // mane
      for (const [lx2, lz2, lift] of [
        [0.95, 0.22, 0],
        [1.05, -0.22, 0.75],
        [-1.05, 0.22, 0],
        [-0.95, -0.22, 0.25],
      ]) {
        if (lift > 0.5) {
          // A raised, bent foreleg.
          B(lx2 + 0.2, 1.2, lz2, 0.1, 0.65, 0.1, cyl8, COL.bronze, -0.7);
          B(lx2 + 0.5, 0.82, lz2, 0.08, 0.55, 0.08, cyl8, COL.bronze, 0.5);
        } else {
          B(
            lx2 + lift * 0.3,
            0.68,
            lz2,
            0.1,
            1.36,
            0.1,
            cyl8,
            COL.bronze,
            lift,
          );
        }
      }
      B(-1.6, 1.4, 0, 0.09, 1.1, 0.07, cone5, COL.bronze, 2.8);
      // Saddle cloth and rider.
      B(0.05, 2.3, 0, 0.95, 0.07, 1.05, box, COL.bronzeHi);
      B(0.08, 2.82, 0, 0.26, 0.85, 0.24, cyl8, COL.bronze, 0.05);
      B(0.02, 2.55, 0, 0.36, 0.36, 0.3, ball);
      for (const side of [-1, 1]) {
        B(0.18, 2.2, side * 0.36, 0.11, 0.62, 0.11, cyl8, COL.bronze, -0.5);
        B(0.32, 1.78, side * 0.4, 0.09, 0.5, 0.09, cyl8, COL.bronze, 0.15);
        B(0.25, 2.95, side * 0.25, 0.08, 0.55, 0.08, cyl8, COL.bronze, -0.55);
      }
      B(0.1, 3.38, 0, 0.16, 0.18, 0.15, ball, COL.bronzeHi);
      B(0.1, 3.53, 0, 0.15, 0.12, 0.15, cyl8, COL.bronze);
      B(0.18, 3.48, 0, 0.12, 0.02, 0.17, box, COL.bronze); // kepi peak
      B(-0.12, 2.8, 0, 0.42, 0.55, 0.36, cone5, COL.bronzeHi); // greatcoat
    }

    // ---- meshes --------------------------------------------------------------
    const lit = new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.82,
      metalness: 0.05,
    });
    lit.name = "paris-cafe-lit";
    hideable(lit, hide, "paris-cafe-lit-dc41");
    const glow = new T.MeshBasicMaterial({
      vertexColors: true,
      map: drawAtlas(),
      alphaTest: 0.45,
      toneMapped: false,
      fog: true,
    });
    glow.name = "paris-cafe-glow";
    hideable(glow, hide, "paris-cafe-glow-dc41");
    for (const [bin, mat, name] of [
      [S, lit, "paris-cafe-solid"],
      [L, glow, "paris-cafe-lights"],
    ]) {
      const geo = bin.geometry();
      if (!geo) continue;
      const mesh = new T.Mesh(geo, mat);
      mesh.name = name;
      mesh.castShadow = false;
      mesh.receiveShadow = mat === lit;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      root.add(mesh);
      state.meshes.push(mesh);
      state.box = state.box
        ? state.box.union(geo.boundingBox)
        : geo.boundingBox.clone();
    }
    state.stats = {
      solid: S.count,
      lights: L.count,
      metro: metroDone,
      building: !!b,
    };
    root.userData.stats = state.stats;
    for (const g of [box, cyl8, cyl6, cyl5o, cone6, cone5, tuft, ball, plane])
      g.dispose();
  }

  // ---- demolition link --------------------------------------------------------
  function link() {
    const batch =
      scene.children.find((o) => o.isBatchedMesh && o.castShadow) ?? null;
    if (!batch || !state.outline || typeof batch.userData.clip !== "function")
      return;
    const p = state.outline;
    let x0 = Infinity,
      x1 = -Infinity,
      z0 = Infinity,
      z1 = -Infinity;
    for (let i = 0; i < p.length; i += 2) {
      x0 = Math.min(x0, p[i]);
      x1 = Math.max(x1, p[i]);
      z0 = Math.min(z0, p[i + 1]);
      z1 = Math.max(z1, p[i + 1]);
    }
    const bb = new T.Box3();
    let best = -1,
      score = 6;
    for (let i = 0; i < batch.instanceCount; i++) {
      try {
        batch.getBoundingBoxAt(batch.getGeometryIdAt(i), bb);
      } catch {
        continue;
      }
      if (bb.isEmpty()) continue;
      const s =
        Math.abs(bb.min.x - x0) +
        Math.abs(bb.max.x - x1) +
        Math.abs(bb.min.z - z0) +
        Math.abs(bb.max.z - z1);
      if (s < score) ((score = s), (best = i));
    }
    if (best < 0) return;
    state.batch = batch;
    state.instance = best;
    const orig = batch.userData.clip;
    if (orig.__cafe) return orig.__cafe.push(onClip);
    const wrapped = function (id, bottom, top, band, jag) {
      for (const f of wrapped.__cafe) f.clip(id, top);
      return orig.call(this, id, bottom, top, band, jag);
    };
    Object.assign(wrapped, orig);
    wrapped.cut = function (id, k, nx, nz, o, yb, uc, hw) {
      for (const f of wrapped.__cafe) f.cut(id, k, nx, nz, o, yb, uc, hw);
      return orig.cut?.call(this, id, k, nx, nz, o, yb, uc, hw);
    };
    wrapped.__cafe = [onClip];
    batch.userData.clip = wrapped;
  }
  const onClip = {
    clip(id, top) {
      if (id !== state.instance) return;
      const t = top ?? 1e4;
      if (t !== state.top) ((state.top = t), (state.dirty = true));
    },
    cut(id, k, nx = 0, nz = 0, o = -1e4, yb = 0, uc = 0, hw = 1e4) {
      if (id !== state.instance || (k !== 0 && k !== 1)) return;
      state.cuts[k] = o <= -1e3 ? null : { nx, nz, o, yb, uc, hw };
      state.dirty = true;
    },
  };
  function refresh() {
    const vis = state.batch.getVisibleAt(state.instance);
    if (vis !== state.vis) ((state.vis = vis), (state.dirty = true));
    if (!state.dirty) return;
    state.dirty = false;
    const all = !vis || state.top < 7;
    const h = hide.value;
    for (let g = 0; g < GROUPS; g++) {
      const a = state.anchors[g];
      let gone = all;
      if (!gone && a)
        for (const c of state.cuts) {
          if (!c) continue;
          const r = c.o - (a[0] * c.nx + a[1] * c.nz);
          const u = Math.abs(a[0] * c.nz - a[1] * c.nx - c.uc);
          if (r > 0 && u < c.hw + 0.5 && 2.2 > c.yb - 0.35 * r) gone = true;
        }
      h[g] = gone ? 1 : 0;
    }
  }

  const NEAR = mobile ? 130 : 180;
  function update(dt, camera) {
    if (!state.meshes.length) return;
    if (state.instance < 0 && state.tries < 600) {
      state.tries++;
      if (state.tries % 30 === 1) link();
    }
    if (state.instance >= 0) refresh();
    if (camera && state.box) {
      const b = state.box,
        x = camera.position.x,
        z = camera.position.z;
      const dist = Math.hypot(
        Math.max(b.min.x - x, 0, x - b.max.x),
        Math.max(b.min.z - z, 0, z - b.max.z),
      );
      const show = dist < NEAR;
      if (show !== state.shownAll) {
        state.shownAll = show;
        for (const m of state.meshes) m.visible = show;
      }
    }
  }

  return { root, update, state };
}
