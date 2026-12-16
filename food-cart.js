import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// DC48 ART: the secret food carts. buildFoodCart(city) -> { root, food, cook }
// (cook: the DC51 presenting cook to animate, or null).
// city is the lowercase map key: "yerevan", "paris", "london" or "dubai".
//
// root: the cart on the ground (y = 0), front (customer side) facing +Z,
//   about 4.5 m wide, with its cook standing beside it at +X.
// food: the oversized hero dish (about 3.8 m across), a child of root
//   floating above the canopy. Its origin is the dish's centre, so the world
//   lane can spin, bob, fly and shrink it on its own.
//
// Everything is original procedural geometry, vertex coloured and merged by
// material: cart 3 draws (solid, glow, sign) and the food 1 draw, plus 2 for
// the presenting cook in Yerevan and Dubai (buildPresenter). No lights,
// the bulbs and coals glow through an unlit material. Far away the cart and
// dish swap to automatic low-poly LODs (see "distant LODs" below).

const BOX = new T.BoxGeometry(1, 1, 1),
  CYL = new T.CylinderGeometry(1, 1, 1, 12),
  CYL8 = new T.CylinderGeometry(1, 1, 1, 8),
  TAPER = new T.CylinderGeometry(1, 0.85, 1, 14),
  BOWL = new T.CylinderGeometry(1, 0.6, 1, 14),
  CONE = new T.ConeGeometry(1, 1, 12),
  FLAG = new T.ConeGeometry(1, 1, 3),
  SPH = new T.SphereGeometry(1, 8, 6),
  SPH_LO = new T.SphereGeometry(1, 6, 4),
  SPH_HI = new T.SphereGeometry(1, 18, 12),
  HEMI = new T.SphereGeometry(1, 16, 7, 0, Math.PI * 2, 0, Math.PI / 2),
  ICO = new T.IcosahedronGeometry(1, 1),
  TOR = new T.TorusGeometry(1, 0.1, 5, 18),
  TOR_THIN = new T.TorusGeometry(1, 0.18, 6, 16),
  TOR_FAT = new T.TorusGeometry(1, 0.38, 8, 14),
  SMILE = new T.TorusGeometry(1, 0.2, 5, 12, Math.PI);

const _m = new T.Matrix4(),
  _m2 = new T.Matrix4(),
  _q = new T.Quaternion(),
  _e = new T.Euler(),
  _p = new T.Vector3(),
  _s = new T.Vector3(),
  _a = new T.Vector3(),
  _b = new T.Vector3(),
  _d = new T.Vector3(),
  _up = new T.Vector3(0, 1, 0),
  _c = new T.Color();

const TAU = Math.PI * 2;

function rng(seed) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

// Collects coloured primitives and merges them into one mesh.
class Batch {
  constructor() {
    this.parts = [];
    this.base = null;
    this.stack = [];
  }
  push(x = 0, y = 0, z = 0, ry = 0, s = 1, rx = 0, rz = 0) {
    _e.set(rx, ry, rz);
    const M = new T.Matrix4().compose(
      new T.Vector3(x, y, z),
      new T.Quaternion().setFromEuler(_e),
      new T.Vector3(s, s, s),
    );
    this.stack.push(this.base);
    this.base = this.base ? this.base.clone().multiply(M) : M;
  }
  pop() {
    this.base = this.stack.pop();
  }
  add(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
    _e.set(rx, ry, rz);
    _q.setFromEuler(_e);
    _p.set(x, y, z);
    _s.set(sx, sy, sz);
    _m.compose(_p, _q, _s);
    return this.addM(geo, color, _m);
  }
  // A cylinder-like primitive (axis Y) stretched from point a to point b.
  seg(geo, color, ax, ay, az, bx, by, bz, r, rz = r) {
    _a.set(ax, ay, az);
    _b.set(bx, by, bz);
    _d.subVectors(_b, _a);
    const len = _d.length();
    _d.divideScalar(len);
    _q.setFromUnitVectors(_up, _d);
    _p.addVectors(_a, _b).multiplyScalar(0.5);
    _s.set(r, len, rz);
    _m.compose(_p, _q, _s);
    return this.addM(geo, color, _m);
  }
  addM(geo, color, matrix) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes))
      if (k !== "position" && k !== "normal") g.deleteAttribute(k);
    g.applyMatrix4(this.base ? _m2.multiplyMatrices(this.base, matrix) : matrix);
    _c.set(color);
    const n = g.attributes.position.count,
      col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      col[i * 3] = _c.r;
      col[i * 3 + 1] = _c.g;
      col[i * 3 + 2] = _c.b;
    }
    g.setAttribute("color", new T.BufferAttribute(col, 3));
    this.parts.push(g);
    return g;
  }
  geometry() {
    if (!this.parts.length) return null;
    const g = mergeGeometries(this.parts);
    this.parts.forEach((p) => p.dispose());
    this.parts = [];
    return g;
  }
}

// Fresh per cart so the world lane may fade or dispose them freely.
function mats() {
  return {
    solid: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.08 }),
    glow: new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    food: new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.42,
      metalness: 0,
      emissive: 0x3a2410,
      emissiveIntensity: 0.55,
      side: T.DoubleSide,
    }),
  };
}

// ---------------------------------------------------------------- the sign

function fitFont(ctx, text, weight, size, family, max) {
  let s = size;
  do {
    ctx.font = `${weight} ${s}px ${family}`;
    s -= 4;
  } while (ctx.measureText(text).width > max && s > 20);
}

function signTexture(o) {
  if (typeof document === "undefined") return null;
  const cv = document.createElement("canvas");
  cv.width = 1024;
  cv.height = 256;
  const x = cv.getContext("2d");
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, o.bg[0]);
  g.addColorStop(1, o.bg[1]);
  x.fillStyle = g;
  x.fillRect(0, 0, 1024, 256);
  // Ornate double border with corner rosettes and a dotted inner rule.
  x.strokeStyle = o.gold;
  x.lineWidth = 10;
  x.strokeRect(10, 10, 1004, 236);
  x.lineWidth = 3;
  x.strokeRect(26, 26, 972, 204);
  x.fillStyle = o.gold;
  for (let i = 0; i < 40; i++) {
    x.beginPath();
    x.arc(44 + i * 23.8, 38, 2.6, 0, TAU);
    x.arc(44 + i * 23.8, 218, 2.6, 0, TAU);
    x.fill();
  }
  for (const [cx, cy] of [
    [46, 128],
    [978, 128],
  ]) {
    for (let k = 0; k < 8; k++) {
      const a = (k * TAU) / 8;
      x.beginPath();
      x.ellipse(cx + Math.cos(a) * 16, cy + Math.sin(a) * 16, 12, 5, a, 0, TAU);
      x.fill();
    }
    x.fillStyle = o.accent;
    x.beginPath();
    x.arc(cx, cy, 8, 0, TAU);
    x.fill();
    x.fillStyle = o.gold;
  }
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.direction = o.rtl ? "rtl" : "ltr";
  fitFont(x, o.main, o.weight ?? "bold", 118, o.family, 820);
  x.shadowColor = o.glow;
  x.shadowBlur = 26;
  x.lineWidth = 6;
  x.strokeStyle = o.outline;
  x.strokeText(o.main, 512, 104);
  x.fillStyle = o.ink;
  x.fillText(o.main, 512, 104);
  x.direction = "ltr";
  fitFont(x, o.sub, "bold", 52, o.subFamily ?? o.family, 760);
  x.shadowBlur = 12;
  x.strokeText(o.sub, 512, 190);
  x.fillStyle = o.subInk;
  x.fillText(o.sub, 512, 190);
  const map = new T.CanvasTexture(cv);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// Sign plates (front and back) plus the frame and marquee bulbs around them.
function signBoard(b, glow, x, y, z, w, h, frame, bulb) {
  b.add(BOX, frame, x, y, z, 0, 0, 0, w + 0.2, h + 0.2, 0.08);
  b.add(BOX, frame, x, y + h / 2 + 0.16, z, 0, 0, 0, w * 0.4, 0.12, 0.08);
  b.add(SPH, frame, x, y + h / 2 + 0.28, z, 0, 0, 0, 0.1);
  for (const sx of [-1, 1]) {
    b.seg(CYL8, frame, x + sx * w * 0.38, y - h / 2 - 0.1, z, x + sx * w * 0.38, y - h / 2 - 0.55, z, 0.035);
    b.add(SPH, frame, x + sx * (w / 2 + 0.16), y, z, 0, 0, 0, 0.09);
  }
  const nx = Math.round(w / 0.24),
    ny = Math.round(h / 0.24);
  for (const sz of [1, -1]) {
    for (let i = 0; i <= nx; i++) {
      const bx = x - w / 2 - 0.05 + (i * (w + 0.1)) / nx;
      glow.add(SPH_LO, bulb, bx, y + h / 2 + 0.06, z + sz * 0.05, 0, 0, 0, 0.035);
      glow.add(SPH_LO, bulb, bx, y - h / 2 - 0.06, z + sz * 0.05, 0, 0, 0, 0.035);
    }
    for (let i = 1; i < ny; i++) {
      const by = y - h / 2 + (i * h) / ny;
      glow.add(SPH_LO, bulb, x - w / 2 - 0.06, by, z + sz * 0.05, 0, 0, 0, 0.035);
      glow.add(SPH_LO, bulb, x + w / 2 + 0.06, by, z + sz * 0.05, 0, 0, 0, 0.035);
    }
  }
  const front = new T.PlaneGeometry(w, h).translate(x, y, z + 0.045),
    back = new T.PlaneGeometry(w, h).rotateY(Math.PI).translate(x, y, z - 0.045);
  const g = mergeGeometries([front, back]);
  front.dispose();
  back.dispose();
  return g;
}

// ------------------------------------------------------------ the chassis

function wheel(b, x, z, r, c) {
  b.add(TOR, c.tyre, x, r, z, 0, 0, 0, r * 0.94, r * 0.94, r * 1.6);
  b.add(TOR, c.rim, x, r, z, 0, 0, 0, r * 0.8, r * 0.8, r);
  for (let k = 0; k < 10; k++) {
    const a = (k * Math.PI) / 10;
    b.add(BOX, c.spoke, x, r, z, 0, 0, a, 0.035, r * 1.6, 0.03);
  }
  b.add(CYL, c.rim, x, r, z, Math.PI / 2, 0, 0, r * 0.18, 0.12, r * 0.18);
  b.add(SPH, c.trim, x, r, z + Math.sign(z) * 0.07, 0, 0, 0, r * 0.1);
}

function chassis(b, c, postTop) {
  b.add(BOX, c.frame, 0, 0.4, 0, 0, 0, 0, 4.0, 0.08, 1.4);
  b.add(BOX, c.body, 0, 0.76, 0, 0, 0, 0, 4.2, 0.68, 1.6);
  for (const sz of [1, -1]) {
    const z = sz * 0.8;
    b.add(BOX, c.panel, 0, 0.76, z + sz * 0.006, 0, 0, 0, 1.9, 0.48, 0.02);
    for (const [px, py, w, h] of [
      [0, 1.01, 1.98, 0.035],
      [0, 0.51, 1.98, 0.035],
      [-0.97, 0.76, 0.035, 0.53],
      [0.97, 0.76, 0.035, 0.53],
      [-2.06, 0.76, 0.05, 0.6],
      [2.06, 0.76, 0.05, 0.6],
    ])
      b.add(BOX, c.trim, px, py, z + sz * 0.018, 0, 0, 0, w, h, 0.025);
  }
  b.add(BOX, c.trim, 0, 0.43, 0, 0, 0, 0, 4.24, 0.05, 1.64);
  b.add(BOX, c.trim, 0, 1.085, 0, 0, 0, 0, 4.24, 0.04, 1.64);
  b.add(BOX, c.counter, 0, 1.135, 0.08, 0, 0, 0, 4.5, 0.07, 1.86);
  b.add(BOX, c.trim, 0, 1.135, 1.015, 0, 0, 0, 4.52, 0.085, 0.03);
  for (const x of [-1.55, 1.55]) for (const z of [-0.88, 0.88]) wheel(b, x, z, 0.42, c);
  b.seg(CYL, c.frame, -1.55, 0.42, -0.9, -1.55, 0.42, 0.9, 0.03);
  b.seg(CYL, c.frame, 1.55, 0.42, -0.9, 1.55, 0.42, 0.9, 0.03);
  // Push handle on the -X end (the cook stands at +X).
  for (const z of [-0.5, 0.5]) b.seg(CYL8, c.trim, -2.1, 0.95, z, -2.6, 1.02, z, 0.03);
  b.seg(CYL8, c.post, -2.6, 1.02, -0.55, -2.6, 1.02, 0.55, 0.045);
  // Stand legs so it rests level.
  for (const z of [-0.5, 0.5]) b.seg(CYL8, c.frame, -1.9, 0.42, z, -1.9, 0.02, z, 0.03);
  // Corner posts, turned with rings and finials.
  for (const x of [-2.05, 2.05])
    for (const z of [-0.78, 0.78]) {
      b.seg(CYL8, c.post, x, 1.17, z, x, postTop, z, 0.045);
      b.add(SPH, c.trim, x, 1.2, z, 0, 0, 0, 0.07);
      b.add(CYL, c.trim, x, (1.17 + postTop) / 2, z, 0, 0, 0, 0.07, 0.06, 0.07);
      b.add(SPH, c.trim, x, (1.17 + postTop) / 2 + 0.08, z, 0, 0, 0, 0.06);
    }
}

function bulbRow(glow, x0, x1, y, z, color, step = 0.3) {
  const n = Math.round((x1 - x0) / step);
  for (let i = 0; i <= n; i++) glow.add(SPH_LO, color, x0 + ((x1 - x0) * i) / n, y, z, 0, 0, 0, 0.05);
}

// ---------------------------------------------------------------- the cook
// Feet at the origin, facing +Z, about 1.85 m before the group's scale.

function cook(b, o) {
  const { skin, hair } = o;
  if (o.robe) {
    b.add(TAPER, o.robe, 0, 0.74, 0, Math.PI, 0, 0, 0.24, 1.42, 0.18);
    b.add(BOX, o.shoes, -0.09, 0.04, 0.12, 0, 0, 0, 0.12, 0.08, 0.22);
    b.add(BOX, o.shoes, 0.09, 0.04, 0.12, 0, 0, 0, 0.12, 0.08, 0.22);
  } else {
    for (const sx of [-1, 1]) {
      b.add(BOX, o.shoes, sx * 0.1, 0.045, 0.04, 0, 0, 0, 0.13, 0.09, 0.28);
      b.seg(CYL, o.trousers, sx * 0.1, 0.08, 0, sx * 0.1, 0.92, 0, 0.078);
    }
    b.add(BOX, o.trousers, 0, 0.93, 0, 0, 0, 0, 0.36, 0.16, 0.22);
  }
  b.add(TAPER, o.shirt, 0, 1.2, 0, 0, 0, 0, 0.21, 0.58, 0.15);
  if (o.stripes)
    for (let i = 0; i < 6; i++) {
      const y = 0.97 + i * 0.09,
        r = 0.21 * (0.85 + 0.15 * ((y - 0.91) / 0.58)) + 0.006;
      b.add(CYL, o.stripes, 0, y, 0, 0, 0, 0, r, 0.035, r * 0.73);
    }
  for (const sx of [-1, 1]) b.add(SPH, o.shirt, sx * 0.2, 1.45, 0, 0, 0, 0, 0.085);
  // DC51 COOK: an open-fronted waistcoat with gold trim and a wide sash.
  if (o.vest) {
    b.add(TAPER, o.vest, 0, 1.23, -0.005, 0, 0, 0, 0.226, 0.52, 0.163);
    b.add(BOX, o.shirt, 0, 1.27, 0.155, 0, 0, 0, 0.09, 0.44, 0.02);
    for (const sx of [-1, 1]) {
      b.add(BOX, o.vestTrim, sx * 0.05, 1.27, 0.163, 0, 0, sx * -0.06, 0.016, 0.46, 0.012);
      for (let i = 0; i < 4; i++) {
        b.add(SPH, o.vestTrim, sx * 0.12, 1.07 + i * 0.1, 0.152 - i * 0.004, 0, 0, 0, 0.022, 0.022, 0.01);
        b.add(SPH, o.vestTrim, sx * 0.21, 1.1 + i * 0.1, 0.06, 0, 0, 0, 0.012, 0.03, 0.03);
      }
    }
  }
  if (o.sash) {
    b.add(CYL, o.sash, 0, 0.97, 0, 0, 0, 0, 0.222, 0.11, 0.162);
    b.add(BOX, o.sash, 0.12, 0.84, 0.15, 0, 0, 0.15, 0.07, 0.2, 0.02);
    b.add(BOX, o.vestTrim ?? o.sash, 0.135, 0.73, 0.152, 0, 0, 0.15, 0.072, 0.03, 0.022);
  }
  // Apron: skirt, bib, neck and waist straps.
  if (o.apron) {
    b.add(BOX, o.apron, 0, 0.98, 0.15, 0, 0, 0, 0.4, 0.5, 0.02);
    b.add(BOX, o.apron, 0, 1.3, 0.155, 0, 0, 0, 0.26, 0.24, 0.02);
    b.add(BOX, o.apronTrim ?? o.apron, 0, 1.2, 0.162, 0, 0, 0, 0.4, 0.03, 0.012);
    b.add(BOX, o.apronTrim ?? o.apron, 0, 0.74, 0.162, 0, 0, 0, 0.4, 0.03, 0.012);
    if (o.apronStripes)
      for (let i = -3; i <= 3; i++)
        b.add(BOX, o.apronStripes, i * 0.055, 1.05, 0.163, 0, 0, 0, 0.018, 0.62, 0.01);
    for (const sx of [-1, 1]) b.seg(BOX, o.apron, sx * 0.12, 1.42, 0.15, sx * 0.07, 1.55, 0.04, 0.02, 0.01);
  }
  if (o.collar) b.add(CYL, o.collar, 0, 1.52, 0, 0, 0, 0, 0.085, 0.05, 0.08);
  if (o.scarf) {
    b.add(CYL, o.scarf, 0, 1.52, 0, 0, 0, 0, 0.08, 0.06, 0.075);
    b.add(CONE, o.scarf, 0.03, 1.43, 0.13, Math.PI, 0, 0.3, 0.05, 0.13, 0.02);
  }
  b.add(CYL, skin, 0, 1.56, 0, 0, 0, 0, 0.055, 0.1, 0.055);
  // Head and a big friendly face.
  b.add(SPH_HI, skin, 0, 1.72, 0, 0, 0, 0, 0.13, 0.15, 0.135);
  for (const sx of [-1, 1]) {
    b.add(SPH, skin, sx * 0.133, 1.72, -0.005, 0, 0, 0, 0.025, 0.04, 0.02);
    b.add(SPH, 0xffffff, sx * 0.048, 1.742, 0.117, 0, 0, 0, 0.031, 0.031, 0.018);
    b.add(SPH, o.eyes ?? 0x3a2212, sx * 0.048, 1.739, 0.131, 0, 0, 0, 0.017, 0.018, 0.008);
    b.add(SPH, 0x0a0806, sx * 0.048, 1.739, 0.136, 0, 0, 0, 0.009, 0.01, 0.005);
    b.add(BOX, hair, sx * 0.05, 1.787, 0.126, 0, 0, sx * -0.14, 0.058, 0.013, 0.016);
    b.add(SPH, 0xe8867a, sx * 0.078, 1.69, 0.108, 0, 0, 0, 0.026, 0.02, 0.014);
  }
  b.add(SPH, o.nose ?? skin, 0, 1.706, 0.14, 0, 0, 0, 0.024, 0.03, 0.026);
  b.add(SMILE, 0x9a2e2a, 0, 1.668, 0.126, 0, 0, Math.PI, 0.04, 0.03, 0.03);
  b.add(BOX, 0xffffff, 0, 1.655, 0.128, 0, 0, 0, 0.04, 0.012, 0.006);
  if (o.mustache)
    for (const sx of [-1, 1])
      b.add(SPH, hair, sx * 0.034, 1.681, 0.135, 0, 0, sx * -0.28, 0.046, 0.017, 0.02);
  if (o.beard) {
    b.add(SPH, hair, 0, 1.612, 0.05, 0, 0, 0, 0.12, 0.065, 0.095);
    for (const sx of [-1, 1]) b.add(BOX, hair, sx * 0.118, 1.67, 0.03, 0, 0, 0, 0.022, 0.1, 0.08);
  }
  if (o.sideburns) for (const sx of [-1, 1]) b.add(BOX, hair, sx * 0.124, 1.71, 0.04, 0, 0, 0, 0.018, 0.07, 0.04);
  if (o.freckles)
    for (const [fx, fy] of [
      [-0.07, 1.705],
      [-0.09, 1.712],
      [-0.06, 1.715],
      [0.07, 1.705],
      [0.09, 1.712],
      [0.06, 1.715],
    ])
      b.add(SPH, 0xb86a3e, fx, fy, 0.118, 0, 0, 0, 0.006);
  if (!o.noHair) {
    b.add(HEMI, hair, 0, 1.736, -0.008, -0.55, 0, 0, 0.142, 0.15, 0.146);
    b.add(SPH, hair, 0, 1.7, -0.045, 0, 0, 0, 0.13, 0.13, 0.105);
  }
  // Arms: left holds the city's tool, right waves.
  const sl = o.sleeve ?? o.shirt,
    fore = o.forearm ?? sl;
  b.seg(CYL, sl, -0.22, 1.45, 0, -0.27, 1.17, 0.06, 0.056);
  b.add(SPH, sl, -0.27, 1.17, 0.06, 0, 0, 0, 0.052);
  b.seg(CYL, fore, -0.27, 1.17, 0.06, -0.22, 1.0, 0.22, 0.048);
  b.add(SPH, skin, -0.22, 0.98, 0.24, 0, 0, 0, 0.055);
  // An offering cook's right arm is its own animated mesh (offerArm).
  if (!o.offer) {
    b.seg(CYL, sl, 0.22, 1.45, 0, 0.38, 1.58, 0.05, 0.056);
    b.add(SPH, sl, 0.38, 1.58, 0.05, 0, 0, 0, 0.052);
    b.seg(CYL, fore, 0.38, 1.58, 0.05, 0.42, 1.84, 0.09, 0.048);
    b.add(SPH, skin, 0.425, 1.89, 0.1, 0, 0, 0, 0.05, 0.065, 0.032);
    b.add(SPH, skin, 0.38, 1.87, 0.1, 0, 0, 0.6, 0.016, 0.04, 0.016);
  }
  o.hat?.(b);
  b.push(-0.22, 0.98, 0.24);
  o.hold?.(b);
  b.pop();
}

function placeCook(b, o) {
  b.push(2.9, 0, 0.6, -0.4, 1.14);
  cook(b, o);
  b.pop();
}

// DC51 COOK: the presenting cook (Yerevan, Dubai). He stands out in front of
// the cart's +X corner, clear of the eave and the counter, bigger than life
// so he reads at the chase camera's distance, and holds the city's dish out
// on an extended right arm that food-world.js animates. Units are the cook's
// own (feet at the origin, facing +Z); the group scales them by PRESENT.s.
// DC51 SINGLE: taller (s 1.8) and a step further out from the cart.
const PRESENT = { x: 3.4, z: 1.95, yaw: -0.3, s: 1.8 },
  SHOULDER = [0.22, 1.45, 0],
  // The fist, in the arm's frame (shoulder at the origin).
  HAND = [0.06, -0.07, 0.575],
  // DC51 SINGLE: the arm reaches slightly out to his side (+X, radians),
  // and the dish's inner edge is kept this far (cook units) out from his
  // body's midline, so his head stays clear of it when it is overhead.
  SPLAY = 0.3,
  HEAD_CLEAR = 0.2;

// The extended right arm, built from the shoulder (the pivot) pointing
// forward along +Z, with the offered dish in the hand.
function offerArm(b, o) {
  const sl = o.sleeve ?? o.shirt,
    fore = o.forearm ?? sl;
  b.add(SPH, sl, 0, 0, 0, 0, 0, 0, 0.062);
  b.seg(CYL, sl, 0, 0, 0, 0.05, -0.12, 0.27, 0.058);
  b.add(SPH, sl, 0.05, -0.12, 0.27, 0, 0, 0, 0.055);
  b.seg(CYL, fore, 0.05, -0.12, 0.27, 0.06, -0.08, 0.52, 0.05);
  if (o.cuff) b.add(CYL, o.cuff, 0.06, -0.08, 0.52, Math.PI / 2 - 0.15, 0, 0, 0.056, 0.04, 0.056);
  b.add(SPH, o.skin, ...HAND, 0, 0, 0, 0.058, 0.052, 0.068);
}

// DC51 OFFER: the offered dish is its own batch (pb.dish), built round the
// fist at its origin, so food-world.js can lift it and fly that same dish
// from the hand into the jaws.
// An offer builder may return its length along its own axis (cook units);
// the dish is then scaled so that length is offerLen metres, rather than its
// longest bounding-box side. Request 25 options (all optional, Dubai uses
// none): offerLen (m), offerUpright (how much of the arm's lift the dish
// counter-rotates, 1 keeps it at its rest angle), offerClear (false skips the
// head-clearance shift), offerGlow (the warm food material), offerCentre
// (fly and shrink about the dish's middle, not the fist), offerArc (m).
function presenter(pb, o) {
  cook(pb.body, { ...o, offer: true });
  offerArm(pb.arm, o);
  const axial = o.offer(pb.dish);
  pb.opts = {
    len: o.offerLen,
    axial: Number.isFinite(axial) ? axial : null,
    upright: o.offerUpright,
    clear: o.offerClear !== false,
    glow: !!o.offerGlow,
    centre: !!o.offerCentre,
    arc: o.offerArc,
  };
}

// Offered dishes, held in the fist at the origin.
// Yerevan (Request 25): a HUGE shampur of khorovats, about 11 m long once
// scaled. Built along +X from the brass ring handle in the fist, then turned
// out to the cook's side and up (side-on to a dinosaur he faces, so it
// crosses open screen beside the cart instead of pointing at the chase
// camera or hiding behind the canopy). Chunky browned meat between bright
// tomato, yellow and green pepper and purple onion, the flat blade on edge
// to the viewer. Returns its axial length.
const SKEWER_LEN = 1.28;
function offerSkewer(b) {
  const r = rng(51);
  // Out to his side (+X), raised about 35 degrees and a little forward.
  b.push(0, 0, 0, -0.55, 1, 0, 0.62);
  b.add(TOR_THIN, 0xd8a640, -0.025, 0, 0, 0, 0, 0, 0.03, 0.03, 0.03);
  b.add(CYL, 0xc8963a, 0.02, 0, 0, 0, 0, Math.PI / 2, 0.014, 0.03, 0.01);
  b.add(BOX, 0xdfe3e8, 0.6, 0, 0, 0, 0, 0, 1.12, 0.03, 0.008);
  b.add(CONE, 0xdfe3e8, 1.19, 0, 0, 0, 0, -Math.PI / 2, 0.015, 0.06, 0.004);
  // A fold of lavash round the blade by the handle.
  b.add(BOX, 0xeed8a6, 0.085, -0.012, 0, 0.35, 0, 0.15, 0.07, 0.006, 0.075);
  b.add(BOX, 0xdcc088, 0.1, -0.03, 0.01, 0.8, 0, 0.1, 0.06, 0.006, 0.05);
  const seq = ["m", "t", "m", "y", "m", "o", "m", "g", "m", "t", "m"],
    brown = [0x8a4520, 0x7a3a1a, 0x9a5228];
  seq.forEach((k, i) => {
    const x = 0.17 + i * 0.09;
    if (k === "m") {
      const s = 0.064 + r() * 0.01;
      b.add(ICO, brown[i % 3], x, (r() - 0.5) * 0.01, 0, r() * TAU, r() * TAU, r() * TAU, s * 0.9, s, s);
      // Charred edges and golden-brown highlights.
      for (let c = 0; c < 5; c++) {
        const a = r() * TAU;
        b.add(ICO, c < 3 ? 0x2a1208 : 0xc8823e, x + (r() - 0.5) * s, Math.sin(a) * s * 0.85, Math.cos(a) * s * 0.85, 0, a, 0, s * 0.32, s * 0.2, s * 0.32);
      }
      for (const dx of [-0.3, 0.3]) b.add(BOX, 0x1e0c06, x + dx * s, s * 0.86, 0, 0, 0, 0.35, s * 0.16, s * 0.08, s * 1.3);
    } else if (k === "t") {
      b.add(SPH, 0xe0261a, x, 0, 0, 0, 0, 0, 0.042, 0.062, 0.062);
      b.add(SPH, 0xff6a48, x + 0.022, 0, 0, 0, 0, 0, 0.022, 0.05, 0.05);
      b.add(CYL8, 0x2f6a14, x - 0.03, 0.058, 0, 0, 0, 0.5, 0.004, 0.018, 0.004);
    } else if (k === "o") {
      b.add(TOR_THIN, 0x9a3f86, x, 0, 0, 0, Math.PI / 2, 0, 0.055, 0.055, 0.055);
      b.add(TOR_THIN, 0xf4e6f0, x, 0, 0, 0, Math.PI / 2, 0, 0.038, 0.038, 0.038);
      b.add(SPH, 0xf8eef4, x, 0, 0, 0, 0, 0, 0.03, 0.03, 0.03);
    } else {
      const c = k === "y" ? 0xf6c41c : 0x3fae2a;
      b.add(TOR_FAT, c, x, 0, 0, 0, Math.PI / 2, 0, 0.045, 0.05, 0.05);
      b.add(SPH, c, x, 0, 0, 0, 0, 0, 0.03, 0.058, 0.058);
    }
  });
  // Parsley and sumac onion sprinkled along the top.
  for (let i = 0; i < 18; i++)
    b.add(BOX, i % 3 ? 0x3c9a32 : 0x7a1e3a, 0.17 + r() * 0.9, 0.06 + r() * 0.012, (r() - 0.5) * 0.06, r() * 3, r() * 3, r() * 3, 0.016, 0.004, 0.011);
  b.pop();
  return SKEWER_LEN;
}

// Dubai: a big shawarma wrap in a paper sleeve, top tipped toward the
// customer, filling showing.
function offerWrap(b) {
  const r = rng(53);
  b.push(0, 0.03, 0.03, 0, 1, 0.55);
  b.add(CYL, 0xe8cc94, 0, 0.2, 0, 0, 0, 0, 0.1, 0.4, 0.1);
  for (let i = 0; i < 6; i++) {
    const a = 0.4 + i * 0.35;
    b.add(BOX, 0x8a5a24, Math.sin(a) * 0.1, 0.16 + (i % 3) * 0.08, Math.cos(a) * 0.1, 0, a, 0.5, 0.012, 0.012, 0.06);
  }
  b.add(CYL, 0xfaf6ec, 0, 0.07, 0, 0, 0, 0, 0.108, 0.2, 0.108);
  b.add(CYL, 0xd8a83a, 0, 0.17, 0, 0, 0, 0, 0.11, 0.03, 0.11);
  b.add(CYL, 0x9a5a28, 0, 0.41, 0, 0, 0, 0, 0.09, 0.04, 0.09);
  for (let i = 0; i < 7; i++) {
    const a = r() * TAU;
    b.add(BOX, i % 2 ? 0xb8702e : 0x8a4a1c, Math.cos(a) * 0.04, 0.45 + r() * 0.03, Math.sin(a) * 0.04, r() - 0.5, r() * 3, r() - 0.5, 0.02, 0.08, 0.016);
  }
  for (let i = 0; i < 4; i++) b.add(ICO, 0x5cb83a, Math.cos(i * 1.6) * 0.06, 0.44, Math.sin(i * 1.6) * 0.06, i, i, i, 0.04, 0.015, 0.035);
  for (let i = 0; i < 3; i++) b.add(CYL, 0xe0321e, Math.cos(i * 2.1 + 0.8) * 0.05, 0.445, Math.sin(i * 2.1 + 0.8) * 0.05, 0.3, 0, 0.2, 0.03, 0.01, 0.03);
  b.add(SPH, 0xfcf8ee, 0.02, 0.45, -0.02, 0, 0, 0, 0.03, 0.015, 0.03);
  b.pop();
}

// ------------------------------------------------------------ the dishes

function meat(f, r, x, y, z, s, palette) {
  f.add(ICO, palette[Math.floor(r() * palette.length)], x, y, z, r() * TAU, r() * TAU, r() * TAU, s * (0.95 + r() * 0.2), s * (0.85 + r() * 0.2), s * (0.9 + r() * 0.2));
  for (let k = 0; k < 4; k++) {
    const a = r() * TAU,
      e = (r() - 0.3) * 1.4;
    f.add(ICO, k < 2 ? 0x2a1208 : 0xb86a32, x + Math.cos(a) * Math.cos(e) * s * 0.8, y + Math.sin(e) * s * 0.8, z + Math.sin(a) * Math.cos(e) * s * 0.8, 0, a, 0, s * 0.3, s * 0.18, s * 0.3);
  }
  f.add(BOX, 0x1e0c06, x - s * 0.25, y + s * 0.82, z, 0, 0, 0.3, s * 0.12, s * 0.06, s * 1.4);
  f.add(BOX, 0x1e0c06, x + s * 0.25, y + s * 0.8, z, 0, 0, 0.3, s * 0.12, s * 0.06, s * 1.4);
}

function khorovats(f, r) {
  // A flat Armenian shampur blade with a brass ring handle.
  f.add(BOX, 0xd2d6dc, 0.1, 0, 0, 0, 0, 0, 4.2, 0.13, 0.025);
  f.add(CONE, 0xd2d6dc, 2.28, 0, 0, 0, 0, -Math.PI / 2, 0.065, 0.2, 0.013);
  f.add(TOR_THIN, 0xc8963a, -2.35, 0, 0, 0, 0, 0, 0.18, 0.18, 0.18);
  f.add(CYL, 0x6b3a1e, -1.95, 0, 0, 0, 0, Math.PI / 2, 0.06, 0.4, 0.06);
  const seq = ["m", "r", "m", "o", "m", "g", "m", "t", "m", "r", "m", "o", "m"];
  seq.forEach((k, i) => {
    const x = -1.6 + i * 0.29;
    if (k === "m") meat(f, r, x, 0, 0, 0.32, [0x7a3a1a, 0x8b4520, 0x6e3216]);
    else if (k === "r" || k === "g") {
      const c = k === "r" ? 0xd8241c : 0x3f9a2a;
      f.add(TOR_FAT, c, x, 0, 0, 0, Math.PI / 2, 0, 0.24, 0.28, 0.24);
      f.add(CYL8, k === "r" ? 0x2f2008 : 0x2f2008, x, 0.29, 0, 0, 0, 0, 0.012, 0.06, 0.012);
      f.add(ICO, 0x1a0a04, x + 0.04, 0.18, 0.12, 0, 0, 0, 0.05, 0.03, 0.05);
    } else if (k === "o") {
      f.add(TOR_THIN, 0x9a3f86, x, 0, 0, 0, Math.PI / 2, 0, 0.2, 0.2, 0.2);
      f.add(TOR_THIN, 0xf0e2ee, x, 0, 0, 0, Math.PI / 2, 0, 0.14, 0.14, 0.14);
    } else {
      f.add(SPH, 0xe0381e, x, 0, 0, 0, 0, 0, 0.11, 0.22, 0.22);
      f.add(SPH, 0xf27a52, x + 0.07, 0, 0, 0, 0, 0, 0.05, 0.18, 0.18);
    }
  });
  // Parsley and sumac onions sprinkled on top.
  for (let i = 0; i < 26; i++)
    f.add(BOX, i % 3 ? 0x3c9a32 : 0x7a1e3a, -1.6 + r() * 3.5, 0.24 + r() * 0.08, (r() - 0.5) * 0.3, r() * 3, r() * 3, r() * 3, 0.05, 0.015, 0.035);
}

function croissant(f) {
  const R = 1.75,
    n = 11;
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * 2 - 1,
      a = t * 1.28,
      s = 0.3 + 0.7 * Math.pow(1 - t * t, 0.75),
      x = R * Math.sin(a),
      z = -R + R * Math.cos(a),
      y = -0.35 * t * t;
    const body = i % 2 ? 0xd98a2c : 0xe9a443;
    f.push(x, y, z, a, 1, 0, t * -0.35);
    f.add(SPH_HI, body, 0, 0, 0, 0, 0, 0, 0.36 * s, 0.6 * s, 0.75 * s);
    f.add(SPH, 0xf6c870, 0, 0.3 * s, 0.04 * s, 0, 0, 0, 0.26 * s, 0.26 * s, 0.5 * s);
    f.add(SPH, 0xfbe0a2, 0.02, 0.42 * s, 0.08 * s, 0, 0, 0, 0.1 * s, 0.08 * s, 0.25 * s);
    f.add(TOR, 0x9a521c, 0.17 * s, 0, 0, 0, Math.PI / 2, 0, 0.7 * s, 0.56 * s, 0.4);
    f.pop();
  }
  for (const sx of [-1, 1]) {
    const a = sx * 1.42;
    f.add(CONE, 0xc77a26, R * Math.sin(a), -0.42, -R + R * Math.cos(a), 0, 0, sx * -1.9, 0.14, 0.42, 0.14);
  }
  // Sugar-glaze flakes.
  const r = rng(77);
  for (let i = 0; i < 18; i++) {
    const a = (r() * 2 - 1) * 1.1;
    f.add(BOX, 0xfff0c8, R * Math.sin(a), 0.48 + r() * 0.1, -R + R * Math.cos(a) + (r() - 0.5) * 0.4, r(), r(), r(), 0.08, 0.012, 0.05);
  }
}

function fishAndChips(f, r) {
  f.push(0, 0, 0, 0, 1, 0, 0.32);
  // Paper cone with newsprint bands and a folded rim.
  f.add(CONE, 0xf4f0e4, 0, -0.75, 0, Math.PI, 0, 0, 0.9, 2.3, 0.9);
  for (let i = 0; i < 5; i++) {
    const y = -0.2 - i * 0.36,
      rr = 0.9 * (1 - (0.4 - y) / 2.3) + 0.012;
    f.add(CYL, i % 2 ? 0x2a4a8a : 0x8a8f99, 0, y, 0, 0, 0, 0, rr, 0.05, rr);
  }
  f.add(TOR, 0xd9d2c0, 0, 0.42, 0, Math.PI / 2, 0, 0, 0.9, 0.9, 1.4);
  f.add(CYL, 0xc8283a, 0, 0.3, 0, 0, 0, 0, 0.86, 0.12, 0.86);
  // Chips.
  for (let i = 0; i < 34; i++) {
    const a = r() * TAU,
      d = Math.sqrt(r()) * 0.7;
    f.add(BOX, i % 4 ? 0xf2c14e : 0xe0a034, Math.cos(a) * d, 0.55 + r() * 0.35, Math.sin(a) * d, (r() - 0.5) * 0.7, r() * 3, (r() - 0.5) * 0.7, 0.11, 0.8 + r() * 0.35, 0.11);
  }
  // Battered fish leaning out of the cone, with its tail up.
  f.push(-0.15, 1.15, 0.25, 0.3, 1, 0, 0.95);
  f.add(SPH_HI, 0xd88f30, 0, 0, 0, 0, 0, 0, 0.42, 1.15, 0.26);
  for (let i = 0; i < 16; i++) {
    const t = r() * 2 - 1,
      a = r() * TAU;
    f.add(SPH, i % 2 ? 0xe9a648 : 0xc27a24, Math.cos(a) * 0.36 * Math.sqrt(1 - t * t), t * 1.0, Math.sin(a) * 0.22 * Math.sqrt(1 - t * t), 0, 0, 0, 0.11);
  }
  f.add(FLAG, 0xc27a24, 0, 1.3, 0, 0, 0, 0, 0.32, 0.42, 0.06);
  f.pop();
  // Lemon wedge and a little wooden fork.
  f.add(SPH, 0xf6e04a, 0.55, 0.85, 0.35, 0, 0, 0.6, 0.12, 0.22, 0.12);
  f.add(BOX, 0xd9b27a, 0.42, 1.0, -0.3, 0, 0, -0.35, 0.07, 0.9, 0.02);
  f.pop();
}

function shawarma(f, r) {
  f.push(0, 0, 0, 0.3, 1, 0.2, -0.15);
  // Toasted flatbread wrap, open toward the front.
  const bread = new T.CylinderGeometry(0.78, 0.55, 2.4, 22, 1, true, 0.55, TAU - 1.1);
  bread.rotateY(Math.PI);
  f.add(bread, 0xe8cc94, 0, 0, 0);
  bread.dispose();
  for (let i = 0; i < 22; i++) {
    const a = Math.PI + 0.6 + r() * (TAU - 1.2),
      y = (r() - 0.5) * 2.1,
      rr = 0.66 + (y / 2.4) * 0.23 + 0.005;
    f.add(SPH, i % 3 ? 0xa86a2e : 0x7a4418, Math.sin(a) * rr, y, Math.cos(a) * rr, 0, a, 0, 0.09, 0.07, 0.02);
  }
  // Paper sleeve with a gold band around the base.
  f.add(CYL, 0xfaf6ec, 0, -0.85, 0, 0, 0, 0, 0.62, 0.7, 0.62);
  f.add(CYL, 0xd8a83a, 0, -0.55, 0, 0, 0, 0, 0.635, 0.1, 0.635);
  // Filling: meat core with chicken strips, tomato, lettuce, pickles, garlic.
  f.add(CYL, 0x9a5a28, 0, 0.1, 0, 0, 0, 0, 0.58, 2.0, 0.58);
  for (let i = 0; i < 18; i++) {
    const a = r() * TAU,
      d = r() * 0.5;
    f.add(BOX, i % 3 ? 0xb8702e : 0x8a4a1c, Math.cos(a) * d, 1.15 + r() * 0.35, Math.sin(a) * d, (r() - 0.5) * 0.8, r() * 3, (r() - 0.5) * 0.8, 0.12, 0.65, 0.08);
  }
  for (let i = 0; i < 6; i++) {
    const a = r() * TAU;
    f.add(CYL, 0xe0321e, Math.cos(a) * 0.35, 1.05 + r() * 0.3, Math.sin(a) * 0.35 + 0.15, r() - 0.5, 0, r() - 0.5, 0.17, 0.04, 0.17);
  }
  for (let i = 0; i < 9; i++) {
    const a = r() * TAU;
    f.add(ICO, i % 2 ? 0x5cb83a : 0x86d050, Math.cos(a) * 0.45, 1.05 + r() * 0.35, Math.sin(a) * 0.45, r(), r(), r(), 0.22, 0.08, 0.18);
  }
  for (let i = 0; i < 5; i++)
    f.add(SPH, 0x4a7a1c, (r() - 0.5) * 0.6, 1.25 + r() * 0.2, (r() - 0.5) * 0.6, r(), r(), r(), 0.06, 0.2, 0.06);
  for (let i = 0; i < 7; i++)
    f.add(SPH, 0xfcf8ee, (r() - 0.5) * 0.7, 1.3 + r() * 0.2, (r() - 0.5) * 0.7, 0, 0, 0, 0.12, 0.06, 0.12);
  f.pop();
}

// ------------------------------------------------------------ the cities

function yerevan(b, glow, f, pb) {
  const c = { frame: 0x2a1c12, body: 0x6b3a1e, panel: 0x9e1b2a, trim: 0xc89b3c, counter: 0xc98a78, rim: 0xc89b3c, tyre: 0x2a1c12, spoke: 0x7a4422, post: 0x5a3018 };
  chassis(b, c, 2.75);
  const r = rng(11);
  for (const sz of [1, -1]) {
    const z = sz * 0.824;
    // Eternity-wheel rosette and apricot diamonds carved into the panel.
    for (let k = 0; k < 8; k++) {
      const a = (k * TAU) / 8;
      b.add(SPH, 0xf2a03d, Math.cos(a) * 0.1, 0.76 + Math.sin(a) * 0.1, z, 0, 0, a + 0.5, 0.08, 0.03, 0.012);
    }
    b.add(CYL, c.trim, 0, 0.76, z, Math.PI / 2, 0, 0, 0.045, 0.02, 0.045);
    for (const x of [-0.6, 0.6]) {
      b.add(BOX, 0xf2a03d, x, 0.76, z, 0, 0, Math.PI / 4, 0.2, 0.2, 0.012);
      b.add(BOX, c.panel, x, 0.76, z + sz * 0.004, 0, 0, Math.PI / 4, 0.11, 0.11, 0.012);
    }
  }
  // Charcoal mangal with glowing coals and skewers.
  b.add(BOX, 0x2b2b2e, -0.45, 1.33, 0.05, 0, 0, 0, 2.6, 0.32, 0.62);
  b.add(BOX, 0x4a4a50, -0.45, 1.5, 0.05, 0, 0, 0, 2.64, 0.03, 0.66);
  for (let i = 0; i < 9; i++) b.add(BOX, 0x121214, -1.55 + i * 0.27, 1.3, 0.365, 0, 0, 0, 0.12, 0.05, 0.01);
  for (let i = 0; i < 46; i++)
    glow.add(ICO, [0xff4a12, 0xff7a24, 0xffb040, 0xc22a0a][i % 4], -1.65 + r() * 2.4, 1.49, -0.18 + r() * 0.46, r() * 3, r() * 3, r() * 3, 0.05 + r() * 0.04);
  for (let i = 0; i < 7; i++) {
    const x = -1.5 + i * 0.35;
    b.add(BOX, 0xd2d6dc, x, 1.56, 0.05, 0, 0, 0, 0.03, 0.01, 0.95);
    b.add(TOR, 0xc8963a, x, 1.56, 0.6, 0, Math.PI / 2, 0, 0.06, 0.06, 0.06);
    for (let k = 0; k < 4; k++) b.add(ICO, [0x7a3a1a, 0x8b4520, 0xd8241c][(k + i) % 3], x, 1.6, -0.25 + k * 0.17, r() * 3, r() * 3, r() * 3, 0.06);
  }
  // Lavash stack, pomegranates, herbs and a blue ceramic bowl.
  for (let i = 0; i < 7; i++) b.add(CYL, i % 2 ? 0xe8d2a0 : 0xd8bc84, 1.35, 1.18 + i * 0.018, -0.25, 0, i * 0.4, 0, 0.32, 0.016, 0.26);
  b.add(BOWL, 0x1f5aa0, 1.25, 1.24, 0.5, 0, 0, 0, 0.24, 0.12, 0.24);
  for (let i = 0; i < 5; i++) b.add(SPH, 0xb3182a, 1.25 + Math.cos(i * 1.3) * 0.11, 1.33 + (i === 4 ? 0.06 : 0), 0.5 + Math.sin(i * 1.3) * 0.11, 0, 0, 0, 0.085);
  for (let i = 0; i < 8; i++) b.add(ICO, 0x3c9a32, 1.85 + (r() - 0.5) * 0.25, 1.24 + r() * 0.1, 0.35 + (r() - 0.5) * 0.3, r(), r(), r(), 0.08, 0.05, 0.08);
  for (let i = 0; i < 5; i++) b.add(SPH, 0xf2a03d, 1.8 + (r() - 0.5) * 0.25, 1.22, -0.35 + (r() - 0.5) * 0.25, 0, 0, 0, 0.055);
  // Pergola beams and a terracotta tiled gable roof.
  for (const z of [-0.78, 0.78]) b.add(BOX, c.post, 0, 2.78, z, 0, 0, 0, 4.4, 0.12, 0.12);
  for (const x of [-2.05, 2.05]) b.add(BOX, c.post, x, 2.78, 0, 0, 0, 0, 0.12, 0.12, 1.7);
  const ang = Math.atan2(0.5, 1.08),
    len = Math.hypot(0.5, 1.08);
  for (const sz of [1, -1])
    for (let i = 0; i < 6; i++) {
      const t = (i + 0.5) / 6;
      b.add(BOX, i % 2 ? 0xb5532f : 0xc8643a, 0, 3.3 - t * 0.5, sz * t * 1.08, sz * ang, 0, 0, 4.7, 0.07, len / 6 + 0.03);
      b.add(BOX, 0x8e3a20, 0, 3.3 - (t + 0.08) * 0.5 - 0.02, sz * (t + 0.08) * 1.08, sz * ang, 0, 0, 4.72, 0.03, 0.03);
    }
  b.add(CYL, 0x8e3a20, 0, 3.32, 0, 0, 0, Math.PI / 2, 0.08, 4.8, 0.08);
  for (const x of [-2.3, 2.3]) b.add(SPH, c.trim, x, 3.34, 0, 0, 0, 0, 0.1);
  // Rug valance under the front eave.
  b.add(BOX, 0x8a1424, 0, 2.62, 1.02, 0, 0, 0, 4.4, 0.24, 0.02);
  for (let i = 0; i < 14; i++) {
    const x = -2.03 + i * 0.312;
    b.add(BOX, i % 2 ? 0x1e3a6a : 0xf0d8a0, x, 2.62, 1.032, 0, 0, Math.PI / 4, 0.12, 0.12, 0.01);
    b.add(CONE, 0xc89b3c, x, 2.47, 1.03, Math.PI, 0, 0, 0.03, 0.06, 0.03);
  }
  bulbRow(glow, -2.25, 2.25, 2.78, 1.1, 0xffcf72);
  const sign = signBoard(b, glow, 0, 3.85, 0.05, 3.4, 0.82, c.trim, 0xffd27a);
  // DC51 COOK: papakha, white shirt, crimson waistcoat with gold trim and a
  // gold sash, holding a big khorovats skewer out to the customer; a straw
  // fan for the coals in the other hand.
  presenter(pb, {
    skin: 0xd9a07a, hair: 0x1a120c, shirt: 0xf4f0e8, trousers: 0x2a2420, shoes: 0x1a1210,
    vest: 0x9e1b2a, vestTrim: 0xe0b050, sash: 0xd09a30, cuff: 0xe0b050,
    mustache: true, nose: 0xc98c66,
    offer: offerSkewer,
    // Request 25: the HUGE kebab keeps its tall side-on angle as he lifts
    // it, glows warm like the hero food, and is eaten about its middle.
    offerLen: 11, offerUpright: 1, offerClear: false, offerGlow: true, offerCentre: true, offerArc: 6,
    hat(b) {
      b.add(TAPER, 0x1e1812, 0, 1.94, -0.01, 0, 0, 0, 0.155, 0.22, 0.155);
      for (let k = 0; k < 18; k++) {
        const a = (k * TAU) / 18;
        b.add(SPH, 0x2c241c, Math.cos(a) * 0.15, 1.88 + (k % 3) * 0.06, Math.sin(a) * 0.15 - 0.01, 0, 0, 0, 0.04);
      }
      b.add(CYL, 0x2c241c, 0, 2.05, -0.01, 0, 0, 0, 0.15, 0.02, 0.15);
    },
    hold(b) {
      b.add(CYL8, 0x6b3a1e, 0, -0.08, 0.02, 0, 0, 0, 0.014, 0.2, 0.014);
      b.add(CYL, 0xc8a05a, 0, -0.26, 0.03, 0, 0, Math.PI / 2, 0.13, 0.015, 0.11);
      b.add(TOR, 0x8a5a24, 0, -0.26, 0.03, 0, Math.PI / 2, 0, 0.11, 0.13, 0.13);
    },
  });
  khorovats(f, rng(5));
  return {
    sign,
    tex: {
      main: "ԽՈՐՈՎԱԾ", sub: "ШАШЛЫК · KHOROVATS",
      family: '"Noto Serif Armenian","Noto Sans Armenian","Sylfaen","Mshtakan","Arian AMU",Georgia,serif',
      subFamily: 'Georgia,"Times New Roman",serif',
      bg: ["#3a1a0c", "#1e0c06"], gold: "#e8b450", accent: "#c8202e", ink: "#ffb040", subInk: "#fff0d0", glow: "#ff6a1a", outline: "#4a1a08",
    },
  };
}

function paris(b, glow, f) {
  const c = { frame: 0x1a2238, body: 0xf3e6c8, panel: 0x1f3a6b, trim: 0xc9a14a, counter: 0xeeeae2, rim: 0xc9a14a, tyre: 0x1a1a1a, spoke: 0x1f3a6b, post: 0x1a2238 };
  chassis(b, c, 2.62);
  for (const sz of [1, -1]) {
    const z = sz * 0.824;
    b.add(CYL, c.trim, 0, 0.76, z, Math.PI / 2, 0, 0, 0.17, 0.02, 0.13);
    b.add(CYL, 0xf3e6c8, 0, 0.76, z + sz * 0.006, Math.PI / 2, 0, 0, 0.12, 0.02, 0.09);
    for (let i = 0; i < 14; i++) {
      const t = i / 13,
        x = -0.85 + t * 1.7,
        y = 0.92 - Math.sin(t * Math.PI * 2) ** 2 * 0.1;
      if (Math.abs(x) > 0.22) b.add(SPH, c.trim, x, y, z, 0, 0, 0, 0.026);
    }
  }
  // Tiered pastry stand: mini croissants, pains au chocolat, macarons.
  for (let t = 0; t < 3; t++) b.add(BOX, t % 2 ? 0xf8f0dc : 0xe6d4b0, -0.6, 1.2 + t * 0.16, -0.1 - t * 0.18, 0, 0, 0, 2.6, 0.06, 0.4);
  const r = rng(21);
  for (let i = 0; i < 9; i++) {
    const x = -1.75 + i * 0.29;
    for (let k = -2; k <= 2; k++) b.add(SPH, k % 2 ? 0xd98a2c : 0xe9a443, x + k * 0.04, 1.27 - Math.abs(k) * 0.015, -0.1, 0, 0, 0, 0.045 - Math.abs(k) * 0.008, 0.045, 0.06);
    b.add(BOX, 0xc89048, x, 1.42, -0.28, 0, 0, 0, 0.18, 0.06, 0.12);
    b.add(BOX, 0x3a1e10, x, 1.45, -0.28, 0, 0, 0, 0.04, 0.012, 0.13);
    const mc = [0xf4a6c0, 0xb8e0a0, 0xc8b0f0, 0xfff0a0][i % 4];
    b.add(CYL, mc, x, 1.6, -0.46, 0, 0, 0, 0.06, 0.03, 0.06);
    b.add(CYL, 0xfff8f0, x, 1.625, -0.46, 0, 0, 0, 0.055, 0.015, 0.055);
    b.add(CYL, mc, x, 1.65, -0.46, 0, 0, 0, 0.06, 0.03, 0.06);
  }
  // Wicker basket of baguettes.
  b.add(BOWL, 0x9a6a36, 1.5, 1.33, 0.1, 0, 0, 0, 0.3, 0.32, 0.3);
  for (let i = 0; i < 7; i++) {
    const a = (i * TAU) / 7;
    b.add(SPH, 0xd49a4a, 1.5 + Math.cos(a) * 0.12, 1.65, 0.1 + Math.sin(a) * 0.12, Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3, 0.055, 0.42, 0.055);
    for (let k = 0; k < 3; k++) b.add(BOX, 0xf0d090, 1.5 + Math.cos(a) * 0.175, 1.72 + k * 0.12, 0.1 + Math.sin(a) * 0.175, 0, -a, 0.5, 0.01, 0.05, 0.02);
  }
  for (let i = 0; i < 6; i++) b.add(SPH, 0xc8283a, 1.95 + (r() - 0.5) * 0.15, 1.24, 0.6 + (r() - 0.5) * 0.15, 0, 0, 0, 0.04);
  b.add(BOWL, 0x1f3a6b, 1.95, 1.2, 0.6, 0, 0, 0, 0.12, 0.08, 0.12);
  // Flat roof with gilt crest and a red and white striped awning front and back.
  b.add(BOX, 0xf3e6c8, 0, 2.66, 0, 0, 0, 0, 4.4, 0.08, 1.7);
  b.add(BOX, c.trim, 0, 2.72, 0, 0, 0, 0, 4.44, 0.04, 1.74);
  const ang = Math.atan2(0.48, 1.05),
    len = Math.hypot(0.48, 1.05);
  for (const sz of [1, -1]) {
    for (let i = 0; i < 15; i++)
      b.add(BOX, i % 2 ? 0xfbf7ef : 0xc8283a, -2.1 + i * 0.3, 2.44, sz * 0.84, sz * ang, 0, 0, 0.3, 0.04, len);
    b.add(BOX, 0xc8283a, 0, 2.17, sz * 1.36, 0, 0, 0, 4.5, 0.12, 0.02);
    for (let i = 0; i < 15; i++)
      b.add(CYL, i % 2 ? 0xfbf7ef : 0xc8283a, -2.1 + i * 0.3, 2.12, sz * 1.348, Math.PI / 2, 0, 0, 0.15, 0.02, 0.15);
    bulbRow(glow, -2.2, 2.2, 2.25, sz * 1.39, 0xffe0a0);
  }
  // Wrought-iron scrolls at the posts.
  for (const x of [-2.05, 2.05])
    for (const z of [-0.78, 0.78]) {
      b.add(TOR, 0x14161c, x - Math.sign(x) * 0.12, 2.48, z, 0, 0, 0, 0.1, 0.1, 0.1);
      b.add(TOR, 0x14161c, x - Math.sign(x) * 0.28, 2.54, z, 0, 0, 0, 0.06, 0.06, 0.06);
    }
  // Geranium pots on the roof corners.
  for (const x of [-1.95, 1.95]) {
    b.add(BOWL, 0xb5532f, x, 2.86, 0.3, 0, 0, 0, 0.16, 0.2, 0.16);
    b.add(ICO, 0x2e7a2a, x, 3.02, 0.3, 0, 0, 0, 0.2, 0.14, 0.2);
    for (let k = 0; k < 6; k++) b.add(SPH, 0xe0203a, x + Math.cos(k) * 0.13, 3.1, 0.3 + Math.sin(k) * 0.13, 0, 0, 0, 0.045);
  }
  const sign = signBoard(b, glow, 0, 3.32, 0.05, 3.4, 0.82, c.trim, 0xffe6b0);
  placeCook(b, {
    skin: 0xf0c6a8, hair: 0x5a3a22, shirt: 0xfbfaf6, stripes: 0x1f3a6b, trousers: 0x2a2e3a, shoes: 0x2a1a10, apron: 0xfbfaf6, apronTrim: 0xc9a14a,
    scarf: 0xc8283a, mustache: true, eyes: 0x3a5a8a,
    hat(b) {
      b.add(CYL, 0xffffff, 0, 1.88, -0.01, 0, 0, 0, 0.142, 0.1, 0.145);
      b.add(CYL, 0xfafafa, 0, 2.04, -0.01, 0, 0, 0, 0.165, 0.24, 0.165);
      for (let k = 0; k < 12; k++) {
        const a = (k * TAU) / 12;
        b.add(BOX, 0xe8e8ee, Math.cos(a) * 0.164, 2.04, Math.sin(a) * 0.164 - 0.01, 0, -a, 0, 0.01, 0.22, 0.03);
      }
      b.add(SPH_HI, 0xffffff, 0, 2.16, -0.01, 0, 0, 0, 0.2, 0.1, 0.2);
    },
    hold(b) {
      b.add(SPH, 0xd49a4a, 0, 0.1, 0.1, -0.9, 0, 0, 0.05, 0.42, 0.05);
      for (let k = 0; k < 4; k++) b.add(BOX, 0xf0d090, 0, 0.0 + k * 0.08, 0.08 + k * 0.1, -0.9, 0, 0.5, 0.06, 0.012, 0.03);
    },
  });
  croissant(f);
  return {
    sign,
    tex: {
      main: "Boulangerie", sub: "CROISSANTS · PAIN · VIENNOISERIE",
      family: '"Didot","Bodoni 72","Playfair Display",Georgia,"Times New Roman",serif', weight: "italic bold",
      subFamily: 'Georgia,"Times New Roman",serif',
      bg: ["#1f3a6b", "#14264a"], gold: "#e0b860", accent: "#c8283a", ink: "#ffe6a8", subInk: "#ffffff", glow: "#ffd070", outline: "#0e1a34",
    },
  };
}

function london(b, glow, f) {
  const c = { frame: 0x101814, body: 0x0f4a3a, panel: 0xf1e6c8, trim: 0xd4af37, counter: 0xc0c6cc, rim: 0xd4af37, tyre: 0x141414, spoke: 0x0f4a3a, post: 0x0f4a3a };
  chassis(b, c, 2.62);
  for (const sz of [1, -1]) {
    const z = sz * 0.822;
    b.add(BOX, 0x0f4a3a, 0, 0.76, z, 0, 0, 0, 1.7, 0.03, 0.01);
    for (let i = -3; i <= 3; i++) b.add(BOX, i % 2 ? 0x8c1c24 : 0x0f4a3a, i * 0.22, 0.6, z, 0, 0, Math.PI / 4, 0.08, 0.08, 0.01);
    for (let i = -3; i <= 3; i++) b.add(SPH, c.trim, i * 0.22, 0.9, z, 0, 0, 0, 0.03);
  }
  // Fryer range: steel body, two oil wells, baskets.
  b.add(BOX, 0xb8bec4, -0.9, 1.35, 0, 0, 0, 0, 1.9, 0.36, 0.7);
  b.add(BOX, 0x8a9096, -0.9, 1.54, 0, 0, 0, 0, 1.94, 0.03, 0.74);
  for (const x of [-1.35, -0.45]) {
    b.add(BOX, 0x3a2a10, x, 1.555, 0, 0, 0, 0, 0.7, 0.01, 0.5);
    b.add(BOX, 0x8a9096, x, 1.62, 0.05, 0, 0, 0, 0.5, 0.14, 0.36);
    for (let k = 0; k < 6; k++) b.add(BOX, 0xf2c14e, x - 0.18 + k * 0.07, 1.7, 0.05, 0, k, 0.2, 0.05, 0.12, 0.05);
    b.seg(CYL8, 0x2a2a2a, x, 1.65, 0.23, x, 1.75, 0.55, 0.02);
  }
  for (let i = 0; i < 6; i++) b.add(BOX, 0x40464c, -1.75 + i * 0.34, 1.3, 0.355, 0, 0, 0, 0.18, 0.04, 0.01);
  // Heated display cabinet glowing warm, with battered fish inside.
  b.add(BOX, 0x8a9096, 0.85, 1.2, 0, 0, 0, 0, 1.1, 0.06, 0.55);
  b.add(BOX, 0x8a9096, 0.85, 1.72, 0, 0, 0, 0, 1.12, 0.05, 0.57);
  for (const x of [0.32, 1.38]) b.add(BOX, 0x8a9096, x, 1.46, 0, 0, 0, 0, 0.04, 0.5, 0.55);
  glow.add(BOX, 0xffb860, 0.85, 1.46, -0.26, 0, 0, 0, 1.02, 0.46, 0.02);
  glow.add(BOX, 0xffe0a0, 0.85, 1.68, 0, 0, 0, 0, 0.9, 0.02, 0.3);
  for (let i = 0; i < 4; i++) b.add(SPH, 0xd88f30, 0.5 + i * 0.24, 1.3, 0.02, 0, 0.3, 0, 0.1, 0.06, 0.2);
  b.add(BOX, 0xd8e8f0, 0.85, 1.47, 0.27, 0, 0, 0, 1.0, 0.44, 0.005);
  // Condiments: salt, malt vinegar, ketchup, a stack of paper cones and forks.
  b.add(CYL, 0xf8f8f8, 1.65, 1.26, 0.45, 0, 0, 0, 0.045, 0.18, 0.045);
  b.add(SPH, 0xc0c6cc, 1.65, 1.37, 0.45, 0, 0, 0, 0.045);
  b.add(CYL, 0x5a2d0c, 1.8, 1.29, 0.45, 0, 0, 0, 0.05, 0.24, 0.05);
  b.add(CYL, 0x5a2d0c, 1.8, 1.45, 0.45, 0, 0, 0, 0.02, 0.1, 0.02);
  b.add(CYL, 0xd02018, 1.95, 1.28, 0.45, 0, 0, 0, 0.05, 0.22, 0.05);
  for (let i = 0; i < 4; i++) b.add(CONE, 0xf4f0e4, 1.8, 1.32 + i * 0.04, -0.3, Math.PI, 0, 0, 0.13, 0.32, 0.13);
  b.add(CYL, 0x0f4a3a, 2.0, 1.25, -0.05, 0, 0, 0, 0.06, 0.16, 0.06);
  for (let i = 0; i < 6; i++) b.add(BOX, 0xd9b27a, 2.0 + Math.cos(i) * 0.03, 1.38, -0.05 + Math.sin(i) * 0.03, Math.sin(i) * 0.2, 0, Math.cos(i) * 0.2, 0.015, 0.2, 0.005);
  // Green roof with rounded front, pointed valance and bunting.
  b.add(BOX, 0x0f4a3a, 0, 2.7, -0.05, 0, 0, 0, 4.5, 0.1, 1.8);
  b.add(CYL, 0x0f4a3a, 0, 2.7, 0.85, 0, 0, Math.PI / 2, 0.1, 4.5, 0.1);
  b.add(BOX, c.trim, 0, 2.78, 0, 0, 0, 0, 4.54, 0.03, 1.84);
  for (const sz of [1, -1]) {
    for (let i = 0; i < 18; i++) {
      const x = -2.125 + i * 0.25,
        col = i % 2 ? 0xf1e6c8 : 0x0f4a3a;
      b.add(BOX, col, x, 2.53, sz * 0.95, 0, 0, 0, 0.25, 0.22, 0.02);
      b.add(FLAG, col, x, 2.36, sz * 0.95, Math.PI, 0, 0, 0.13, 0.13, 0.01);
    }
    bulbRow(glow, -2.2, 2.2, 2.68, sz * 0.97, 0xffe0a0, 0.25);
  }
  for (let i = 0; i < 15; i++) {
    const x = -1.92 + i * 0.274,
      sag = 2.2 - Math.sin(((x + 2.05) / 4.1) * Math.PI) * 0.18;
    b.add(FLAG, [0xc8102e, 0xffffff, 0x012169][i % 3], x, sag - 0.09, 0.82, Math.PI, 0, 0, 0.09, 0.18, 0.01);
  }
  b.seg(CYL8, 0xffffff, -2.05, 2.25, 0.82, 0, 2.05, 0.82, 0.006);
  b.seg(CYL8, 0xffffff, 0, 2.05, 0.82, 2.05, 2.25, 0.82, 0.006);
  // Chalk A-board menu on the far side.
  for (const sz of [1, -1]) b.add(BOX, 0x5a3a20, -2.95, 0.55, 0.55 + sz * 0.16, sz * 0.28, 0, 0, 0.62, 1.1, 0.04);
  b.add(BOX, 0x1c1e1c, -2.95, 0.6, 0.73, 0.28, 0, 0, 0.52, 0.86, 0.01);
  for (let i = 0; i < 6; i++) b.add(BOX, i === 0 ? 0xf6e04a : 0xf0f0f0, -2.95 - (i % 2) * 0.04, 0.92 - i * 0.12, 0.745 - i * 0.034, 0.28, 0, 0, i === 0 ? 0.38 : 0.3, 0.025, 0.004);
  const sign = signBoard(b, glow, 0, 3.32, 0.05, 3.5, 0.8, c.trim, 0xfff0c0);
  placeCook(b, {
    skin: 0xf3c9ae, hair: 0xb8522a, shirt: 0xffffff, forearm: 0xf3c9ae, trousers: 0x2a2a30, shoes: 0x141414, apron: 0xffffff, apronStripes: 0x2a5aa8, apronTrim: 0x2a5aa8,
    sideburns: true, freckles: true, eyes: 0x3a7a5a, collar: 0xffffff,
    hat(b) {
      b.add(BOX, 0xffffff, 0, 1.885, -0.01, 0, 0, 0.08, 0.17, 0.08, 0.3);
      b.add(BOX, 0xfafafa, 0, 1.94, -0.01, 0, 0, 0.08, 0.04, 0.06, 0.28);
      b.add(BOX, 0xc8283a, 0, 1.86, -0.01, 0, 0, 0.08, 0.178, 0.02, 0.31);
    },
    hold(b) {
      b.seg(CYL8, 0x2a2a2a, 0, 0, 0, 0, 0.02, 0.3, 0.018);
      b.add(BOX, 0x8a9096, 0, 0.05, 0.45, 0, 0, 0, 0.26, 0.12, 0.26);
      for (let k = 0; k < 5; k++) b.add(BOX, 0xf2c14e, -0.08 + k * 0.04, 0.13, 0.45, 0, k, 0.2, 0.035, 0.1, 0.035);
    },
  });
  fishAndChips(f, rng(9));
  return {
    sign,
    tex: {
      main: "FISH & CHIPS", sub: "TRADITIONAL CHIPPY · EST. BANKSIDE",
      family: '"Rockwell","Clarendon","Georgia","Times New Roman",serif',
      subFamily: 'Georgia,"Times New Roman",serif',
      bg: ["#0f4a3a", "#082a20"], gold: "#e2bf4a", accent: "#c8102e", ink: "#ffd75a", subInk: "#fff6e0", glow: "#ffcc40", outline: "#04160f",
    },
  };
}

function arch(b, color, cx, y0, w, h, z) {
  const pts = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8,
      x = cx - w / 2 + (w / 2) * Math.sin((t * Math.PI) / 2) ** 0.7,
      y = y0 + h * Math.sin(t * (Math.PI / 2));
    pts.push([x, y + t * t * h * 0.35]);
  }
  for (const s of [1, -1])
    for (let i = 0; i < 8; i++)
      b.seg(CYL8, color, cx + s * (pts[i][0] - cx), pts[i][1], z, cx + s * (pts[i + 1][0] - cx), pts[i + 1][1], z, 0.03);
}

function dubai(b, glow, f, pb) {
  const c = { frame: 0x3a2c18, body: 0xf7f3ea, panel: 0x1f9e9a, trim: 0xd8b04a, counter: 0x26262c, rim: 0xd8b04a, tyre: 0x222222, spoke: 0xd8b04a, post: 0xf7f3ea };
  chassis(b, c, 2.7);
  for (const sz of [1, -1]) {
    const z = sz * 0.824;
    for (let i = 0; i < 11; i++)
      for (let j = 0; j < 3; j++)
        if (!(i >= 4 && i <= 6 && j === 1)) b.add(BOX, c.trim, -0.8 + i * 0.16, 0.6 + j * 0.16, z, 0, 0, Math.PI / 4, 0.07, 0.07, 0.01);
    b.add(BOX, c.trim, 0, 0.76, z, 0, 0, 0, 0.24, 0.24, 0.012);
    b.add(BOX, c.trim, 0, 0.76, z, 0, 0, Math.PI / 4, 0.24, 0.24, 0.012);
    b.add(CYL, c.panel, 0, 0.76, z + sz * 0.006, Math.PI / 2, 0, 0, 0.07, 0.01, 0.07);
  }
  // Vertical rotisserie with a layered meat cone and a glowing heater.
  b.add(CYL, 0xb8bec4, -1.1, 1.2, 0, 0, 0, 0, 0.36, 0.04, 0.36);
  b.seg(CYL8, 0xc0c6cc, -1.1, 1.2, 0, -1.1, 2.4, 0, 0.02);
  for (let i = 0; i < 12; i++) {
    const t = i / 11,
      rr = 0.19 + t * 0.12;
    b.add(CYL, [0x9a5326, 0xb8672e, 0x7a3e1c][i % 3], -1.1, 1.3 + i * 0.075, 0, 0, i, 0, rr, 0.08, rr);
  }
  const r = rng(31);
  for (let i = 0; i < 26; i++) {
    const a = r() * TAU,
      y = 1.3 + r() * 0.85,
      rr = 0.19 + ((y - 1.3) / 0.85) * 0.12;
    b.add(BOX, i % 2 ? 0x3a1a08 : 0xd08a40, -1.1 + Math.cos(a) * rr, y, Math.sin(a) * rr, 0, -a, 0, 0.02, 0.06, 0.07);
  }
  b.add(CYL, 0xc0c6cc, -1.1, 2.24, 0, 0, 0, 0, 0.2, 0.03, 0.2);
  b.add(BOX, 0x8a9096, -1.1, 1.75, -0.48, 0, 0, 0, 0.62, 1.1, 0.06);
  for (let i = 0; i < 5; i++) glow.add(BOX, 0xff6a20, -1.1, 1.3 + i * 0.2, -0.44, 0, 0, 0, 0.5, 0.05, 0.02);
  b.add(BOX, 0x8a9096, -1.1, 2.33, -0.3, 0.4, 0, 0, 0.66, 0.04, 0.42);
  // Bread stack, garlic sauce, pickles, tomatoes and a gold dallah.
  for (let i = 0; i < 8; i++) b.add(CYL, i % 2 ? 0xe8cc94 : 0xdcb87a, 0.2, 1.18 + i * 0.016, -0.25, 0, 0, 0, 0.26, 0.014, 0.26);
  b.add(BOWL, 0xf7f3ea, 0.2, 1.23, 0.4, 0, 0, 0, 0.17, 0.1, 0.17);
  b.add(CYL, 0xfffcf4, 0.2, 1.28, 0.4, 0, 0, 0, 0.15, 0.01, 0.15);
  b.add(CYL, 0x5a8a2a, 0.65, 1.3, 0.4, 0, 0, 0, 0.1, 0.26, 0.1);
  b.add(CYL, c.trim, 0.65, 1.45, 0.4, 0, 0, 0, 0.105, 0.04, 0.105);
  for (let i = 0; i < 5; i++) b.add(SPH, 0xe0321e, 0.7 + (r() - 0.5) * 0.25, 1.22, -0.25 + (r() - 0.5) * 0.25, 0, 0, 0, 0.065);
  b.add(SPH, c.trim, 1.6, 1.32, 0.2, 0, 0, 0, 0.13, 0.15, 0.13);
  b.add(CONE, c.trim, 1.6, 1.52, 0.2, 0, 0, 0, 0.07, 0.2, 0.07);
  b.add(SPH, c.trim, 1.6, 1.64, 0.2, 0, 0, 0, 0.04);
  b.add(CONE, c.trim, 1.47, 1.42, 0.2, 0, 0, 0.9, 0.025, 0.28, 0.025);
  for (const x of [1.85, 1.95]) b.add(BOWL, 0xf7f3ea, x, 1.2, 0.5, 0, 0, 0, 0.04, 0.05, 0.04);
  // Fascia with pointed arches, crenellated roof, finial domes, lanterns.
  b.add(BOX, 0xf7f3ea, 0, 2.82, 0, 0, 0, 0, 4.4, 0.22, 1.7);
  b.add(BOX, c.trim, 0, 2.7, 0, 0, 0, 0, 4.44, 0.03, 1.74);
  b.add(BOX, c.panel, 0, 2.82, 0, 0, 0, 0, 4.41, 0.06, 1.71);
  for (const sz of [1, -1]) {
    for (const cx of [-1.37, 0, 1.37]) arch(b, c.trim, cx, 2.0, 1.25, 0.62, sz * 0.8);
    for (let i = 0; i < 15; i++) {
      const x = -2.1 + i * 0.3;
      b.add(BOX, 0xf7f3ea, x, 3.0, sz * 0.84, 0, 0, 0, 0.16, 0.16, 0.06);
      b.add(CONE, c.trim, x, 3.12, sz * 0.84, 0, 0, 0, 0.06, 0.08, 0.04);
    }
    bulbRow(glow, -2.2, 2.2, 2.66, sz * 0.9, 0xfff0b0, 0.25);
  }
  for (const x of [-1.95, 1.95]) {
    b.add(CYL8, 0xf7f3ea, x, 3.05, 0, 0, 0, 0, 0.22, 0.2, 0.22);
    b.add(HEMI, c.trim, x, 3.15, 0, 0, 0, 0, 0.22, 0.28, 0.22);
    b.add(CONE, c.trim, x, 3.5, 0, 0, 0, 0, 0.03, 0.18, 0.03);
    b.add(SPH, c.trim, x, 3.45, 0, 0, 0, 0, 0.04);
  }
  for (const x of [-0.68, 0.68]) {
    b.seg(CYL8, c.trim, x, 2.71, 1.0, x, 2.48, 1.0, 0.01);
    b.add(CONE, c.trim, x, 2.44, 1.0, 0, 0, 0, 0.1, 0.1, 0.1);
    glow.add(CYL8, 0xffc860, x, 2.27, 1.0, 0, 0, 0, 0.09, 0.24, 0.09);
    for (let k = 0; k < 8; k++) {
      const a = (k * TAU) / 8;
      b.add(BOX, c.trim, x + Math.cos(a) * 0.092, 2.27, 1.0 + Math.sin(a) * 0.092, 0, -a, 0, 0.012, 0.24, 0.012);
    }
    b.add(CONE, c.trim, x, 2.12, 1.0, Math.PI, 0, 0, 0.09, 0.08, 0.09);
  }
  const sign = signBoard(b, glow, 0, 3.55, 0.05, 3.3, 0.82, c.trim, 0xfff0c0);
  // DC51 COOK: white kandura, red-and-white ghutra with a black agal and a
  // maroon apron, holding a shawarma wrap out to the customer.
  presenter(pb, {
    skin: 0xc8956a, hair: 0x14100c, shirt: 0xfcfcf8, robe: 0xfcfcf8, shoes: 0x6a4a2a, apron: 0x7a1a2a, apronTrim: 0xd8b04a,
    beard: true, mustache: true, noHair: true, nose: 0xb88458,
    offer: offerWrap,
    hat(b) {
      b.add(HEMI, 0xffffff, 0, 1.765, -0.01, -0.22, 0, 0, 0.158, 0.17, 0.162);
      b.add(BOX, 0xffffff, 0, 1.52, -0.13, 0.12, 0, 0, 0.34, 0.5, 0.04);
      for (const sx of [-1, 1]) b.add(BOX, 0xffffff, sx * 0.152, 1.6, 0, 0, 0, 0, 0.03, 0.34, 0.16);
      for (let i = 0; i < 5; i++)
        for (let j = 0; j < 6; j++)
          if ((i + j) % 2) b.add(BOX, 0xc8102e, -0.13 + i * 0.065, 1.33 + j * 0.07, -0.153 + j * 0.008, 0.12, 0, 0, 0.032, 0.035, 0.005);
      // DC51 COOK: the shemagh check on the side flaps too, seen from the front.
      for (const sx of [-1, 1])
        for (let i = 0; i < 3; i++)
          for (let j = 0; j < 5; j++)
            if ((i + j) % 2) b.add(BOX, 0xc8102e, sx * 0.169, 1.45 + j * 0.06, -0.05 + i * 0.05, 0, 0, 0, 0.004, 0.03, 0.025);
      for (let k = 0; k < 2; k++) b.add(TOR, 0x111111, 0, 1.84 + k * 0.035, -0.02, Math.PI / 2 - 0.2, 0, 0, 0.15, 0.15, 0.3);
    },
    hold(b) {
      b.add(BOX, 0x1a1a1a, 0, 0.02, 0.06, -1.2, 0, 0, 0.03, 0.14, 0.03);
      b.add(BOX, 0xe0e4ea, 0, 0.13, 0.29, -1.2, 0, 0, 0.008, 0.38, 0.05);
    },
  });
  shawarma(f, rng(3));
  return {
    sign,
    tex: {
      main: "شاورما", sub: "SHAWARMA · DUBAI",
      family: '"Noto Naskh Arabic","Geeza Pro","Damascus","Arial Unicode MS",Tahoma,Arial,sans-serif',
      subFamily: 'Georgia,"Times New Roman",serif', rtl: true,
      bg: ["#0f5a62", "#08303a"], gold: "#f0c860", accent: "#1fd0c8", ink: "#ffe08a", subInk: "#ffffff", glow: "#ffc040", outline: "#04222a",
    },
  };
}

const CITIES = { yerevan, paris, london, dubai };
const FOOD_SIZE = 3.8,
  FOOD_Y = 5.75;

// ------------------------------------------------------------ distant LODs
// DC50 CARTLOD: past FAR metres the cart, cook and dish swap to automatic
// low-poly copies (THREE.LOD, so the renderer picks the level per frame and
// the near level draws exactly what it always did). HYST widens the band on
// the way back so the swap does not flicker at the boundary.
const PHONE = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
const FAR = PHONE ? 75 : 100,
  HYST = 0.12,
  CART_TRIS = 1150,
  GLOW_TRIS = 260,
  DISH_TRIS = 420;
const OCTA = new T.OctahedronGeometry(1, 0);

// Vertex clustering: snap vertices to a grid, average each cell, drop the
// triangles that collapse and the duplicates. The cell size is searched so the
// result lands just under `target` triangles. Colours stay per triangle.
function simplify(src, target) {
  const geo = src.index ? src.toNonIndexed() : src,
    pos = geo.attributes.position.array,
    col = geo.attributes.color?.array,
    n = geo.attributes.position.count;
  if (n / 3 <= target) return geo === src ? src.clone() : geo;
  geo.computeBoundingBox();
  const min = geo.boundingBox.min,
    span = new T.Vector3();
  geo.boundingBox.getSize(span);
  const ids = new Int32Array(n),
    LIM = 131072;
  let clusters = 0;
  function assign(cell) {
    const map = new Map();
    for (let v = 0; v < n; v++) {
      const ix = Math.min(2047, ((pos[v * 3] - min.x) / cell) | 0),
        iy = Math.min(2047, ((pos[v * 3 + 1] - min.y) / cell) | 0),
        iz = Math.min(2047, ((pos[v * 3 + 2] - min.z) / cell) | 0),
        key = ix + iy * 2048 + iz * 4194304;
      let id = map.get(key);
      if (id === undefined) map.set(key, (id = map.size));
      ids[v] = id;
    }
    clusters = map.size;
  }
  function tris(keep) {
    if (clusters >= LIM) return Infinity;
    const seen = new Set();
    for (let t = 0; t < n; t += 3) {
      let a = ids[t],
        b = ids[t + 1],
        c = ids[t + 2];
      if (a === b || b === c || a === c) continue;
      // Rotate the smallest id first, keeping the winding.
      if (b < a && b < c) [a, b, c] = [b, c, a];
      else if (c < a && c < b) [a, b, c] = [c, a, b];
      const key = (a * LIM + b) * LIM + c;
      if (seen.has(key)) continue;
      seen.add(key);
      keep?.(t);
    }
    return seen.size;
  }
  const big = Math.max(span.x, span.y, span.z);
  let lo = big / 400,
    hi = big / 4;
  for (let i = 0; i < 10; i++) {
    const mid = Math.sqrt(lo * hi);
    assign(mid);
    if (tris() > target) lo = mid;
    else hi = mid;
  }
  assign(hi);
  // Average position per cluster.
  const sum = new Float64Array(clusters * 3),
    cnt = new Uint32Array(clusters);
  for (let v = 0; v < n; v++) {
    const id = ids[v];
    sum[id * 3] += pos[v * 3];
    sum[id * 3 + 1] += pos[v * 3 + 1];
    sum[id * 3 + 2] += pos[v * 3 + 2];
    cnt[id]++;
  }
  const outP = [],
    outC = [];
  tris((t) => {
    let r = 0,
      g = 0,
      bl = 0;
    for (let k = 0; k < 3; k++) {
      const v = t + k,
        id = ids[v];
      outP.push(sum[id * 3] / cnt[id], sum[id * 3 + 1] / cnt[id], sum[id * 3 + 2] / cnt[id]);
      if (col) {
        r += col[v * 3];
        g += col[v * 3 + 1];
        bl += col[v * 3 + 2];
      }
    }
    for (let k = 0; k < 3; k++) outC.push(r / 3, g / 3, bl / 3);
  });
  if (geo !== src) geo.dispose();
  const out = new T.BufferGeometry();
  out.setAttribute("position", new T.Float32BufferAttribute(outP, 3));
  if (col) out.setAttribute("color", new T.Float32BufferAttribute(outC, 3));
  out.computeVertexNormals();
  out.computeBoundingSphere();
  return out;
}

// The glow is mostly tiny bulbs that clustering would erase, so small parts
// become one slightly enlarged octahedron per 0.25 m cell (still a pixel or
// two far away); larger glowing parts are clustered like the body.
function glowProxy(parts) {
  const cells = new Map(),
    big = [],
    box = new T.Box3(),
    ctr = new T.Vector3(),
    size = new T.Vector3();
  for (const p of parts) {
    box.setFromBufferAttribute(p.attributes.position);
    box.getCenter(ctr);
    box.getSize(size);
    const r = Math.max(size.x, size.y, size.z) / 2;
    if (r > 0.15) {
      big.push(p);
      continue;
    }
    const key = `${Math.floor(ctr.x / 0.25)},${Math.floor(ctr.y / 0.25)},${Math.floor(ctr.z / 0.25)}`;
    let c = cells.get(key);
    if (!c) cells.set(key, (c = { x: 0, y: 0, z: 0, n: 0, r: 0, col: p.attributes.color.array }));
    c.x += ctr.x;
    c.y += ctr.y;
    c.z += ctr.z;
    c.n++;
    c.r = Math.max(c.r, r);
  }
  const b = new Batch();
  for (const c of cells.values()) {
    const s = Math.max(0.05, c.r * 1.8);
    b.add(OCTA, _c.setRGB(c.col[0], c.col[1], c.col[2]).getHex(), c.x / c.n, c.y / c.n, c.z / c.n, 0, 0, 0, s);
  }
  const geos = [];
  const small = b.geometry();
  if (small) geos.push(small);
  if (big.length) {
    const merged = mergeGeometries(big.map((p) => p.clone()));
    geos.push(simplify(merged, GLOW_TRIS));
    merged.dispose();
  }
  if (!geos.length) return null;
  const g = geos.length > 1 ? mergeGeometries(geos) : geos[0];
  if (geos.length > 1) geos.forEach((x) => x.dispose());
  return g;
}

// A LOD with the near object at 0 m and the far one past FAR.
function lod(near, far) {
  const l = new T.LOD();
  l.addLevel(near, 0);
  l.addLevel(far, FAR, HYST);
  return l;
}

export function buildFoodCart(city) {
  const make = CITIES[city] ?? CITIES.yerevan;
  const M = mats(),
    b = new Batch(),
    glow = new Batch(),
    f = new Batch(),
    pb = { body: new Batch(), arm: new Batch(), dish: new Batch() };
  const { sign, tex } = make(b, glow, f, pb);
  const root = new T.Group();
  root.name = `food-cart-${city}`;
  // Near and far stand (cart + cook + sign), swapped by one LOD.
  const near = new T.Group(),
    far = new T.Group();
  near.name = "cart-near";
  far.name = "cart-far";
  const body = new T.Mesh(b.geometry(), M.solid);
  body.castShadow = true;
  body.receiveShadow = true;
  near.add(body);
  const bodyLo = new T.Mesh(simplify(body.geometry, CART_TRIS), M.solid);
  bodyLo.castShadow = true;
  bodyLo.receiveShadow = true;
  far.add(bodyLo);
  const glowLoGeo = glow.parts.length ? glowProxy(glow.parts) : null;
  const glowGeo = glow.geometry();
  if (glowGeo) near.add(new T.Mesh(glowGeo, M.glow));
  if (glowLoGeo) far.add(new T.Mesh(glowLoGeo, M.glow));
  const map = signTexture(tex);
  const plate = new T.Mesh(
    sign,
    map ? new T.MeshBasicMaterial({ map, toneMapped: false }) : new T.MeshBasicMaterial({ color: tex.bg[0] }),
  );
  near.add(plate);
  far.add(new T.Mesh(sign, plate.material));
  const cart = lod(near, far);
  cart.name = "cart-lod";
  root.add(cart);
  // The dish: centred on its own origin and scaled to its hero size.
  const fg = f.geometry();
  fg.computeBoundingBox();
  const bb = fg.boundingBox,
    size = new T.Vector3(),
    centre = new T.Vector3();
  bb.getSize(size);
  bb.getCenter(centre);
  fg.translate(-centre.x, -centre.y, -centre.z);
  const k = FOOD_SIZE / Math.max(size.x, size.y, size.z);
  fg.scale(k, k, k);
  fg.computeBoundingSphere();
  const dish = new T.Mesh(fg, M.food);
  dish.castShadow = true;
  const dishLo = new T.Mesh(simplify(fg, DISH_TRIS), M.food);
  dishLo.castShadow = true;
  // The LOD sits inside `food`, so spinning, bobbing, flying, shrinking,
  // hiding and re-parenting `food` carry both levels; the level is picked from
  // the food's own world position wherever it is attached.
  const food = new T.Group();
  food.name = "food";
  food.add(lod(dish, dishLo));
  // Float just clear of the sign's finial, whatever the dish's height.
  body.geometry.computeBoundingBox();
  const top = body.geometry.boundingBox.max.y;
  food.position.set(0, Math.max(FOOD_Y, top + 0.35 + (size.y * k) / 2), 0.1);
  root.add(food);
  return { root, food, cook: buildPresenter(pb, M.solid, root, M.food) };
}

// DC51 COOK: the presenting cook as its own small group (body 1 draw, arm
// 1 draw), with a low-poly static copy past FAR. Returns null for cities
// whose cook is still merged into the cart.
const COOK_TRIS = 360,
  // Arm pitch at rest: negative lifts the forearm and dish above level.
  REST_ARM = -0.18,
  // DC51 OFFER: the offered dish's longest side, cook units (x PRESENT.s
  // in metres): about 4.5 m, so it reads over the dinosaur's back. A city
  // may set its own axial length instead (Yerevan, offerLen 11).
  OFFER_LEN = 4.5 / PRESENT.s;
function buildPresenter(pb, mat, root, foodMat = null) {
  const bodyGeo = pb.body.geometry(),
    armGeo = pb.arm.geometry();
  if (!bodyGeo || !armGeo) return null;
  const opts = pb.opts ?? {};
  const group = new T.Group();
  group.name = "food-cook";
  group.position.set(PRESENT.x, 0, PRESENT.z);
  group.rotation.y = PRESENT.yaw;
  group.scale.setScalar(PRESENT.s);
  const near = new T.Group(),
    body = new T.Mesh(bodyGeo, mat),
    arm = new T.Group(),
    armMesh = new T.Mesh(armGeo, mat);
  body.castShadow = armMesh.castShadow = true;
  body.receiveShadow = armMesh.receiveShadow = true;
  arm.name = "food-cook-arm";
  arm.position.set(...SHOULDER);
  arm.rotation.x = REST_ARM;
  arm.rotation.y = SPLAY;
  arm.add(armMesh);
  near.add(body, arm);
  // DC51 OFFER: the HUGE offered dish, gripped at the fist and scaled about
  // it so its longest side is OFFER_LEN cook units, whatever the dish.
  // Request 25: or so its own axial length is opts.len metres (Yerevan).
  const dishGeo = pb.dish.geometry(),
    dishMat = opts.glow && foodMat ? foodMat : mat;
  let dish = null,
    centre = null;
  if (dishGeo) {
    dishGeo.computeBoundingBox();
    const sz = dishGeo.boundingBox.getSize(new T.Vector3());
    dishGeo.computeBoundingSphere();
    dish = new T.Mesh(dishGeo, dishMat);
    dish.name = "food-cook-dish";
    dish.castShadow = true;
    const len = Number.isFinite(opts.len) ? opts.len / PRESENT.s : OFFER_LEN,
      k = len / (opts.axial ?? Math.max(sz.x, sz.y, sz.z, 0.01));
    // DC51 SINGLE: shift the dish out sideways from the fist so its inner
    // edge clears his head (pitching the arm never changes arm-local x).
    // A dish already built out to his side skips it (opts.clear false).
    const side = opts.clear === false ? 0 : Math.max(0, HEAD_CLEAR - SHOULDER[0] - HAND[0] - dishGeo.boundingBox.min.x * k);
    dish.position.set(HAND[0] + side, HAND[1], HAND[2]);
    dish.scale.setScalar(k);
    arm.add(dish);
    if (opts.centre) centre = dishGeo.boundingBox.getCenter(new T.Vector3());
  }
  // The far copy bakes the arm (and dish) in at rest. A dish with its own
  // material keeps its own simplified mesh, so the big kebab neither eats the
  // cook's triangle budget nor coarsens his far silhouette.
  arm.updateMatrix();
  const armRest = armGeo.clone().applyMatrix4(arm.matrix),
    parts = [bodyGeo, armRest];
  let dishRest = null;
  if (dish) {
    dish.updateMatrix();
    dishRest = dishGeo.clone().applyMatrix4(dish.matrix).applyMatrix4(arm.matrix);
    if (dishMat === mat) parts.push(dishRest);
  }
  const merged = mergeGeometries(parts);
  armRest.dispose();
  let farMesh = new T.Mesh(simplify(merged, COOK_TRIS), mat);
  merged.dispose();
  farMesh.castShadow = true;
  if (dishRest && dishMat !== mat) {
    const farDish = new T.Mesh(simplify(dishRest, DISH_TRIS), dishMat),
      farGroup = new T.Group();
    farDish.castShadow = true;
    farGroup.add(farMesh, farDish);
    farMesh = farGroup;
  }
  if (dishRest) dishRest.dispose();
  const level = lod(near, farMesh);
  level.name = "food-cook-lod";
  group.add(level);
  root.add(group);
  return {
    group,
    arm,
    dish,
    yaw: PRESENT.yaw,
    rest: REST_ARM,
    upright: opts.upright ?? null,
    centre,
    arc: opts.arc ?? null,
  };
}
