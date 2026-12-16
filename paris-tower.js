import * as T from "three";
import { prepare } from "./footprint.js";

// PARIS DC35 TOWER: the Eiffel Tower at winter blue hour, lit gold from
// inside, with the hourly sparkle, the rotating beacon, red lift cabins on
// the inclined pillar runs and in the top shaft, the zigzag stairs in one
// pillar, the four decorative arches, the arcaded first and second floor
// friezes and four masonry feet. References: review/paris-TOWER.md.
//
// Contract (review/CODEX.md, Paris DC35): centre (245, 48), axes aligned,
// 60 m square base, 155 m to the antenna tip. The real tower is 125 m square
// and 330 m tall, so plan and height are both scaled by about 0.47-0.48 and
// the proportions stay true. Platform heights follow the real ones (57.6,
// 115.7, 276 m) at the same scale.
//
// Original geometry only, merged per material: iron (members, decks, stone,
// cabins share one rivet-plate map), lattice (alpha-tested fine lattice
// panels between the members) and lamp (unlit glowing windows and lights).
// Each is a THREE.LOD with a near and a far level; phones start one level
// coarser. Sparkle (points) and beacon (additive beams) are one draw each,
// and the sparkle draw is skipped outside its window. Shadows come from a
// depth-only proxy of the main chords.

export const TOWER = {
  x: 245,
  z: 48,
  base: 60,
  height: 155,
  firstFloor: 27,
  secondFloor: 54.6,
  top: 129.5,
  legPad: 13.5, // masonry foot, square from each outer corner
};

const F1B = 24, // first floor belt girder, bottom
  F1 = 27, // first floor deck
  F2B = 52.5,
  F2 = 54.6,
  TOP = 129.5;

// Outer half-width of the tower at height y: the exponential flank of the
// real profile (125 m at the ground, ~70 m at the first floor, ~40 m at the
// second, ~18 m at the top platform), scaled.
const W = (y) => 2.6 + 27.4 * Math.exp(-y / 40);
// Inner half-width of the four pillars: 18 m at the ground (25 m wide feet),
// closing in a concave curve until the pillars meet just above the second
// floor.
const I = (y) => (y >= 56 ? 0 : 18 * Math.pow(1 - y / 56, 1.15));

// Colours. Tower paint is a warm bronze-brown; vertex colours carry it, the
// gold comes from the glow term (sodium-gold projectors inside the lattice).
// GOLD (DC35 QA): darker paint so the lattice between the lit members reads
// as dark iron and open air, not a pale solid block.
const IRON = [0.5, 0.37, 0.24],
  IRON_D = [0.32, 0.235, 0.16],
  DECK = [0.27, 0.215, 0.17],
  STONE = [0.72, 0.66, 0.56],
  STONE_D = [0.58, 0.53, 0.45],
  RED = [0.78, 0.07, 0.05],
  CREAM = [0.82, 0.8, 0.74];
const WARM = [1.05, 0.66, 0.32],
  WARM_HI = [1.9, 1.35, 0.78],
  BEACON = [2.8, 2.5, 1.9],
  AVIATION = [3.2, 0.25, 0.12],
  UPLIGHT = [2.2, 1.6, 0.9];

// ---------------------------------------------------------------------------
// One growing indexed mesh per material.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l === 0 ? [0, 1, 0] : [a[0] / l, a[1] / l, a[2] / l];
};
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

class Part {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.glow = [];
    this.uv = [];
    this.idx = [];
    this.shade = null; // (cx, cy, cz, g) -> g, per quad from its centre
  }
  get n() {
    return this.pos.length / 3;
  }
  get indices() {
    return this.idx.length;
  }
  // Quad p0..p3 with normal n; winding is fixed to face n. uvs: 8 numbers
  // or null for the plain texel (stone, decks, glass).
  quad(p0, p1, p2, p3, n, c, g, uvs = null) {
    let pts = [p0, p1, p2, p3],
      uv = uvs ?? [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    if (dot(cross(sub(p1, p0), sub(p2, p0)), n) < 0) {
      pts = [p0, p3, p2, p1];
      uv = [uv[0], uv[1], uv[6], uv[7], uv[4], uv[5], uv[2], uv[3]];
    }
    if (this.shade)
      g = this.shade((p0[0] + p2[0]) / 2, (p0[1] + p2[1]) / 2, (p0[2] + p2[2]) / 2, g);
    const o = this.n;
    for (let i = 0; i < 4; i++) {
      const p = pts[i];
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(n[0], n[1], n[2]);
      this.col.push(c[0], c[1], c[2]);
      this.glow.push(g);
      this.uv.push(uv[i * 2], uv[i * 2 + 1]);
    }
    this.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  // A member from a to b with a w x h section; four sides, no caps. The
  // rivet-plate map runs along it (u along, v across each side).
  bar(a, b, w, c, g, h = w) {
    const d0 = sub(b, a),
      len = Math.hypot(d0[0], d0[1], d0[2]);
    if (len < 1e-4) return;
    const d = [d0[0] / len, d0[1] / len, d0[2] / len];
    const s1 = norm(cross(d, Math.abs(d[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0]));
    const s2 = cross(s1, d);
    const u1 = len / 1.2;
    const side = (n, t, hn, ht) => {
      const o = [n[0] * hn, n[1] * hn, n[2] * hn];
      const e = [t[0] * ht, t[1] * ht, t[2] * ht];
      const a0 = [a[0] + o[0] - e[0], a[1] + o[1] - e[1], a[2] + o[2] - e[2]],
        a1 = [a[0] + o[0] + e[0], a[1] + o[1] + e[1], a[2] + o[2] + e[2]],
        b1 = [b[0] + o[0] + e[0], b[1] + o[1] + e[1], b[2] + o[2] + e[2]],
        b0 = [b[0] + o[0] - e[0], b[1] + o[1] - e[1], b[2] + o[2] - e[2]];
      this.quad(a0, a1, b1, b0, n, c, g, [0, 0, 0, 1, u1, 1, u1, 0]);
    };
    const n2 = [-s2[0], -s2[1], -s2[2]],
      n1 = [-s1[0], -s1[1], -s1[2]];
    side(s2, s1, h / 2, w / 2);
    side(n2, s1, h / 2, w / 2);
    side(s1, s2, w / 2, h / 2);
    side(n1, s2, w / 2, h / 2);
  }
  // A polyline of members.
  path(pts, w, c, g) {
    for (let i = 1; i < pts.length; i++) this.bar(pts[i - 1], pts[i], w, c, g);
  }
  // Axis-aligned box, plain texel; bottom face only when asked for.
  box(x0, x1, y0, y1, z0, z1, c, g, bottom = false) {
    if (x1 < x0) [x0, x1] = [x1, x0];
    if (z1 < z0) [z0, z1] = [z1, z0];
    this.quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0], c, g);
    this.quad([x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [-1, 0, 0], c, g);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], c, g);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], c, g);
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], c, g);
    if (bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], c, g * 0.8);
  }
  // Vertical prism (octagon by default) with an optional top cap.
  prism(cx, cz, r, y0, y1, c, g, sides = 8, cap = true) {
    for (let k = 0; k < sides; k++) {
      const a0 = (k / sides) * Math.PI * 2,
        a1 = ((k + 1) / sides) * Math.PI * 2,
        am = (a0 + a1) / 2;
      const p = (a, y) => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
      this.quad(p(a0, y0), p(a1, y0), p(a1, y1), p(a0, y1), [Math.cos(am), 0, Math.sin(am)], c, g);
      if (cap) {
        const o = this.n;
        for (const q of [[cx, y1, cz], p(a1, y1), p(a0, y1)]) {
          this.pos.push(q[0], q[1], q[2]);
          this.nor.push(0, 1, 0);
          this.col.push(c[0], c[1], c[2]);
          this.glow.push(g);
          this.uv.push(0.5, 0.5);
        }
        this.idx.push(o, o + 1, o + 2);
      }
    }
  }
  // A lattice panel (lattice material, double sided): uv in tiles of `tile`
  // metres, u across from p0 to p1, v up.
  panel(p0, p1, p2, p3, c, g, tile = 1.7) {
    const n = norm(cross(sub(p1, p0), sub(p3, p0)));
    const wb = Math.hypot(...sub(p1, p0)) / tile,
      wt = Math.hypot(...sub(p2, p3)) / tile,
      h0 = Math.hypot(...sub(p3, p0)) / tile,
      h1 = Math.hypot(...sub(p2, p1)) / tile;
    const off = (wb - wt) / 2;
    this.quad(p0, p1, p2, p3, n, c, g, [0, 0, wb, 0, wb - off, h1, off, h0]);
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new T.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(this.col, 3));
    g.setAttribute("glow", new T.Float32BufferAttribute(this.glow, 1));
    g.setAttribute("uv", new T.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.n > 65535 ? new T.Uint32BufferAttribute(this.idx, 1) : new T.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}

// ---------------------------------------------------------------------------
// Generated maps (no photos).

function canvas(size) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  return c;
}

// Riveted plate: grey base (vertex colour carries the paint), plate seams at
// the edges of each side and two rows of rivet heads. The centre band
// (v 0.4-0.6) stays plain for stone, decks and glass.
function rivetTexture(size) {
  const c = canvas(size),
    x = c.getContext("2d");
  x.fillStyle = "#d4d4d4";
  x.fillRect(0, 0, size, size);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < size * 3; i++) {
    const v = 196 + rnd() * 34;
    x.fillStyle = `rgb(${v},${v},${v})`;
    x.fillRect(rnd() * size, rnd() * size, 2, 1);
  }
  x.fillStyle = "#d4d4d4";
  x.fillRect(0, size * 0.36, size, size * 0.28);
  x.fillStyle = "#6a6a6a";
  x.fillRect(0, 0, size, size * 0.07);
  x.fillRect(0, size * 0.93, size, size * 0.07);
  // Vertical plate joints along the member.
  x.fillRect(0, 0, size * 0.03, size * 0.36);
  x.fillRect(0, size * 0.64, size * 0.03, size * 0.36);
  const r = size / 40;
  for (const v of [0.2, 0.8])
    for (let i = 0; i < 8; i++) {
      const cx = ((i + 0.5) / 8) * size,
        cy = v * size;
      x.fillStyle = "#5a5a5a";
      x.beginPath();
      x.arc(cx + r * 0.3, cy + r * 0.3, r * 1.2, 0, Math.PI * 2);
      x.fill();
      x.fillStyle = "#f4f4f4";
      x.beginPath();
      x.arc(cx, cy, r, 0, Math.PI * 2);
      x.fill();
    }
  const t = new T.CanvasTexture(c);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// The fine lattice between the members: a frame and both diagonals per
// tile, with a dark edge so the bars read as flanges. Alpha 0 between bars.
function latticeTexture(size) {
  const c = canvas(size),
    x = c.getContext("2d");
  x.clearRect(0, 0, size, size);
  x.lineCap = "square";
  const stroke = (w, colour) => {
    x.strokeStyle = colour;
    x.lineWidth = w;
    x.beginPath();
    // Diagonals, extended past the tile so the joins tile seamlessly.
    for (const o of [-size, 0, size]) {
      x.moveTo(o, 0);
      x.lineTo(o + size, size);
      x.moveTo(o + size, 0);
      x.lineTo(o, size);
    }
    x.stroke();
    // Frame: half on each edge so neighbours complete it.
    x.lineWidth = w * 1.25;
    x.beginPath();
    for (const e of [0, size]) {
      x.moveTo(0, e);
      x.lineTo(size, e);
      x.moveTo(e, 0);
      x.lineTo(e, size);
    }
    // Mid strut.
    x.moveTo(0, size / 2);
    x.lineTo(size, size / 2);
    x.stroke();
  };
  stroke(size * 0.085, "#3a3a3a");
  stroke(size * 0.04, "#e0e0e0");
  const t = new T.CanvasTexture(c);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// PILLARS (INFILL 37): the lamp batch's map. White everywhere except eight
// thin text rows, so every existing lamp quad (uv 0.5, 0.5) still samples
// plain white; the band around the centre stays white. Rows from the top:
// 0 PILIER NORD, 1 PILIER EST, 2 PILIER SUD, 5 PILIER OUEST, 6 BILLETS,
// 7 left ASCENSEUR, 7 right ESCALIER. No mipmaps, so far mips never pull
// text into the plain texel.
const SIGN_ROWS = 8;
const SIGN = { nord: 0, est: 1, sud: 2, ouest: 5, billets: 6, small: 7 };
function signTexture(w) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = w / 2;
  const x = c.getContext("2d"),
    rh = c.height / SIGN_ROWS;
  x.fillStyle = "#ffffff";
  x.fillRect(0, 0, c.width, c.height);
  const text = (r, u0, u1, label, bg, fg) => {
    const x0 = u0 * w,
      ww = (u1 - u0) * w;
    x.fillStyle = bg;
    x.fillRect(x0, r * rh, ww, rh);
    // Thin light rule top and bottom, like the enamel sign borders.
    x.fillStyle = fg;
    x.globalAlpha = 0.55;
    x.fillRect(x0 + rh * 0.25, r * rh + rh * 0.08, ww - rh * 0.5, Math.max(1, rh * 0.05));
    x.fillRect(x0 + rh * 0.25, r * rh + rh * 0.87, ww - rh * 0.5, Math.max(1, rh * 0.05));
    x.globalAlpha = 1;
    let px = Math.round(rh * 0.6);
    x.font = `bold ${px}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
    const fit = ww * 0.86;
    const m = x.measureText(label).width;
    if (m > fit) {
      px = Math.floor((px * fit) / m);
      x.font = `bold ${px}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
    }
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillText(label, x0 + ww / 2, r * rh + rh * 0.53);
  };
  const DARK = "#24242a",
    CREAM = "#f7e4b2";
  text(SIGN.nord, 0, 1, "PILIER NORD", DARK, CREAM);
  text(SIGN.est, 0, 1, "PILIER EST", DARK, CREAM);
  text(SIGN.sud, 0, 1, "PILIER SUD", DARK, CREAM);
  text(SIGN.ouest, 0, 1, "PILIER OUEST", DARK, CREAM);
  text(SIGN.billets, 0, 1, "CAISSES · BILLETS · TICKETS", "#eab532", "#1c1b1a");
  text(SIGN.small, 0, 0.5, "ASCENSEUR · LIFT", "#1d3f86", "#ffffff");
  text(SIGN.small, 0.5, 1, "ESCALIER · STAIRS", DARK, "#ffffff");
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.generateMipmaps = false;
  t.minFilter = T.LinearFilter;
  return t;
}
// uv rectangle of a sign row (u0..u1 of the width), one texel inset.
function signUV(row, u0 = 0, u1 = 1, w = 512) {
  const h = w / 2,
    e = 1 / h;
  const v1 = 1 - row / SIGN_ROWS - e,
    v0 = 1 - (row + 1) / SIGN_ROWS + e;
  return [u0 + 1 / w, v0, u1 - 1 / w, v0, u1 - 1 / w, v1, u0 + 1 / w, v1];
}

// The gold: per-vertex glow added as emission tinted sodium-gold, so the
// tower lights itself without a scene light. The lattice also keeps its
// coverage in the distance (alpha scaled up per mip level) so the far
// silhouette reads as a glowing gold mass, not a dissolving one.
//
// DC41 TOWER: every tower material also carries the damage deformation
// (towerDeform below), driven by one shared uniform set per tower, so the
// intact tower keeps its draws and every LOD level bends, loses lights and
// falls together. Ruin geometry marks itself with a negative glow and is
// left undeformed.
const LOD_Y = 45; // the LODs' local origin, tower space (lodCentre)
const DEFORM_HEAD = /* glsl */ `
uniform float uHit, uFall, uDrop, uShake, uTime, uPower;
uniform vec2 uLean;
varying vec3 vTP;
varying float vRuin;
float tHash(vec3 c) { return fract(sin(dot(c, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
vec3 towerDeform(vec3 p) {
  float m = smoothstep(1.4, 3.2, p.y);
  float h = clamp(p.y / 155.0, 0.0, 1.0);
  float r1 = tHash(floor(p / 3.1)), r2 = fract(r1 * 91.7 + 0.31), r3 = fract(r1 * 37.3 + 0.67);
  vec3 j = vec3(r1, r2, r3) - 0.5;
  vec3 q = p;
  // The north and east pillars buckle: that side (-z, square across the
  // view from the spawn) sags and the tower leans onto it.
  float side = smoothstep(-34.0, 34.0, dot(p.xz, uLean));
  q.y -= m * side * uHit * 2.2;
  float lean = 0.06 * uHit + 0.2 * uFall * uFall;
  q.xz += uLean * lean * (0.55 * p.y + 0.45 * p.y * h) * m;
  // The antenna folds over after the second blow.
  float tip = max(0.0, (p.y - 132.0) / 23.0), fold = max(0.0, uHit - 1.0);
  q.xz += uLean * tip * tip * 14.0 * fold;
  q.y -= tip * tip * 4.0 * fold;
  // Bent members: each 3 m cell shifts on its own, so bars kink between.
  q += j * m * (uHit * (0.2 + 0.55 * h) + uFall * 2.6);
  // Shudder after a blow and before the fall.
  q.xz += vec2(sin(uTime * 41.0 + p.y * 0.09), cos(uTime * 33.0 + p.y * 0.07)) * uShake * (0.12 + 0.9 * h) * m;
  if (uFall > 0.0) {
    float a = uFall * 0.4 * h, c = cos(a), s = sin(a);
    q.xz = mat2(c, s, -s, c) * q.xz;
    // Straight down: everything drops and stops on a growing heap, the
    // crushed iron kicking outwards where it lands.
    float yy = q.y - uDrop * m;
    float r = length(q.xz);
    float heap = (4.0 + 10.0 * r3) * (1.0 - smoothstep(8.0, 46.0, r)) + 0.6;
    float rest = min(p.y, heap);
    if (yy < rest) {
      float push = min(16.0, (rest - yy) * 0.09) * m;
      q.xz += (q.xz / max(r, 0.5)) * push + j.xz * push * 1.4;
      float r2l = length(q.xz);
      if (r2l > 56.0) q.xz *= 56.0 / r2l;
      q.y = rest;
    } else q.y = yy;
  }
  return q;
}
`;
const DEFORM_VERT = `
vRuin = glow < 0.0 ? 1.0 : 0.0;
float glowIn = glow < 0.0 ? -glow - 1.0 : glow;
#ifdef USE_INSTANCING
vec3 tOff = instanceMatrix[3].xyz;
#else
vec3 tOff = vec3(0.0, ${LOD_Y.toFixed(1)}, 0.0);
#endif
vTP = transformed + tOff;
if (vRuin < 0.5) transformed = towerDeform(vTP) - tOff;
`;
function deformUniforms() {
  return {
    uHit: { value: 0 },
    uFall: { value: 0 },
    uDrop: { value: 0 },
    uShake: { value: 0 },
    uTime: { value: 0 },
    uPower: { value: 1 },
    uLamp: { value: 1 },
    uLampOut: { value: 0 },
    uLean: { value: new T.Vector2(0, -1) },
  };
}
// The lamp batch: deformed like the iron; damage puts some lamps out and
// dims and flickers the rest (uLamp, uLampOut).
function lampify(material, du) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, du);
    shader.vertexShader =
      "attribute float glow;\nuniform float uLampOut;\nvarying float vLampOff;\n" +
      DEFORM_HEAD +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n" + DEFORM_VERT + "vLampOff = step(tHash(floor(vTP / 2.0) + 11.0), uLampOut);",
      );
    shader.fragmentShader =
      "uniform float uLamp;\nvarying float vLampOff;\n" +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        "#include <color_fragment>\ndiffuseColor.rgb *= uLamp * (1.0 - 0.95 * vLampOff);",
      );
  };
  material.customProgramCacheKey = () => "paris-tower-lamp-dc41";
}

function glowify(material, tint, key, cutout = 0, du = null) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.glowTint = { value: tint };
    if (du) Object.assign(shader.uniforms, du);
    // Damage darkens whole cells of the gold (failed projectors) and the
    // power flickers; ruins keep their own glow (embers).
    shader.vertexShader =
      "attribute float glow;\nvarying float vGlow;\n" +
      DEFORM_HEAD +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n" +
          DEFORM_VERT +
          "float cellDark = step(tHash(floor(vTP / 4.3) + 7.0), uHit * 0.17 + uFall);\n" +
          "vGlow = vRuin > 0.5 ? glowIn : glowIn * mix(1.0, 0.12, cellDark) * uPower;",
      );
    let fs =
      "uniform vec3 glowTint;\nvarying float vGlow;\nuniform float uHit, uFall;\nvarying vec3 vTP;\nvarying float vRuin;\n" +
      "float tHash(vec3 c) { return fract(sin(dot(c, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }\n" +
      shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * glowTint * vGlow;",
      );
    if (cutout)
      fs = fs.replace(
        "#include <alphatest_fragment>",
        `{
          // DC41: torn holes in the fine lattice as the damage grows.
          if (vRuin < 0.5 && tHash(floor(vTP / 2.2) + 3.0) < uHit * 0.1 + uFall * 0.6) discard;
          vec2 tx = vMapUv * ${cutout.toFixed(1)};
          vec2 ddx = dFdx(tx), ddy = dFdy(tx);
          float lod = max(0.0, 0.5 * log2(max(dot(ddx, ddx), dot(ddy, ddy))));
          // GOLD: far away the lattice keeps its true coverage as a stable
          // screen dither instead of thickening into a solid sheet, so the
          // sky shows between the lit members at any range.
          float a = min(1.0, diffuseColor.a * (1.0 + 0.1 * lod));
          float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (a < mix(0.5, 0.1 + 0.8 * ign, smoothstep(0.6, 2.2, lod))) discard;
        }`,
      );
    shader.fragmentShader = fs;
  };
  material.customProgramCacheKey = () => key + "-dc41";
}

// ---------------------------------------------------------------------------
// Geometry, level L: 0 near (desktop), 1 near (phone) / far (desktop), 2 far.

const DETAIL = [
  { legLo: 9, legHi: 7, shaft: 15, xAll: true, xOuter: true, xShaft: true, arch: 26, ribs: true, bays1: 14, bays2: 8, stairs: 2, under: true, sides: 8 },
  { legLo: 7, legHi: 5, shaft: 11, xAll: false, xOuter: true, xShaft: true, arch: 18, ribs: true, bays1: 11, bays2: 6, stairs: 1, under: true, sides: 6 },
  { legLo: 4, legHi: 3, shaft: 7, xAll: false, xOuter: false, xShaft: true, arch: 10, ribs: false, bays1: 7, bays2: 4, stairs: 0, under: false, sides: 4 },
];

const LEGS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];
const STAIR_LEG = [-1, -1]; // the pillar facing the spawn (the visitor stair pillar)
const LIFT_LEGS = [
  [1, -1],
  [-1, 1],
];
const LIFT_A = { leg: LIFT_LEGS[0], y0: 1.6, y1: F1 - 2.6 }; // ground to first floor
const LIFT_B = { leg: LIFT_LEGS[1], y0: F1 + 0.35, y1: F2B - 2.7 }; // first to second floor
const TOP_LIFT = { y0: 57.6, y1: TOP - 3.4, xs: [-0.95, 0.95] };

function linspace(a, b, n) {
  const out = [];
  for (let i = 0; i <= n; i++) out.push(a + ((b - a) * i) / n);
  return out;
}

// Centre line of a pillar (for the lift run and the stair).
function legMid(y) {
  return (W(y) + I(y)) / 2;
}

// GOLD (DC35 QA): how the real projectors light the iron at night. They sit
// at the foot of each stage and shine up the inside of the lattice, so each
// stage is brightest low down and falls into a darker band under the next
// platform; the platform friezes themselves are lit hard. The upper shaft
// dims through its middle and brightens again under the top floor. A
// per-cell hash breaks the rest up so no two panels glow alike.
function band(y) {
  if (y < F1B) return 1.08 - 0.5 * smooth(0.5, 0.97, y / F1B);
  if (y < F1 + 0.2) return 1.18;
  if (y < F2B) return 1.05 - 0.5 * smooth(0.45, 0.97, (y - F1) / (F2B - F1));
  if (y < F2 + 0.2) return 1.15;
  const t = (y - F2) / (TOP - F2);
  return 1.02 - 0.42 * smooth(0.12, 0.42, t) + 0.36 * smooth(0.72, 0.97, t);
}
function smooth(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
function cellHash(x, y, z) {
  let h = Math.imul(Math.floor(x / 2.6) | 0, 73856093) ^ Math.imul(Math.floor(y / 2.6) | 0, 19349663) ^ Math.imul(Math.floor(z / 2.6) | 0, 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// Members: gold on the edges, banded by height, varied per cell. Plain
// surfaces (decks, stone) keep their own low glow.
const shadeIron = (x, y, z, g) => (g < 0.7 ? g : g * band(y) * (0.84 + 0.3 * cellHash(x, y, z)));
// Fine lattice: mostly dark iron with a faint warm fill, so the lit chords
// and X bars stand out against it and the sky shows through.
const shadeLat = (x, y, z, g) => g * 0.4 * band(y) * (0.7 + 0.6 * cellHash(x + 1.3, y, z - 0.7));

// PILLARS (INFILL 37): ticket and lift stations built into the masonry feet,
// after the real ones under each pillar (charcoal fronts with glass ticket
// windows, an ochre fascia, a dark canopy, the PILIER name board, the
// lift or stair plaque, Vauban crowd rails and the queue). One front on each
// of the two inner pad faces of every foot, so they read from the central
// axis both ways. Everything stays inside the pad outline (already the leg
// footprint) except the overhead canopy (0.75 m), the rails and the people,
// which stop at world z 33 / 63 (z 34..62 stays open) and at the x faces end
// before paris-base.js's queue stanchions (1.3 m off the pad). Near level only.
const NAME = { "-1,-1": SIGN.nord, "1,-1": SIGN.est, "1,1": SIGN.sud, "-1,1": SIGN.ouest };
const CHARCOAL = [0.13, 0.13, 0.145],
  CHARCOAL_L = [0.3, 0.3, 0.32],
  OCHRE = [0.8, 0.56, 0.17],
  RAIL = [0.56, 0.57, 0.6],
  GLASS = [0.98, 0.76, 0.47],
  GLASS_LO = [0.42, 0.3, 0.2],
  SIGN_LIT = [1.45, 1.3, 1.1];
const COATS = [
  [0.16, 0.18, 0.25],
  [0.38, 0.12, 0.1],
  [0.2, 0.24, 0.17],
  [0.46, 0.4, 0.32],
  [0.11, 0.11, 0.12],
  [0.52, 0.33, 0.14],
  [0.3, 0.34, 0.42],
];
function pillarOffices(iron, lat, lamp, lite) {
  const e = 30 - TOWER.legPad; // pad inner edge, 16.5
  const A0 = 19, // along the face, clear of the inner corner chord and shoe
    A1 = 27.6; // and of the outer chord's shoe
  let pk = 0;
  const person = (p) => {
    const k = pk++,
      c = COATS[k % COATS.length],
      sc = 0.93 + ((k * 37) % 11) / 90;
    const [x, , z] = p;
    iron.box(x - 0.17 * sc, x + 0.17 * sc, 0, 0.84 * sc, z - 0.11 * sc, z + 0.11 * sc, [0.1, 0.1, 0.13], 0.1);
    iron.box(x - 0.24 * sc, x + 0.24 * sc, 0.84 * sc, 1.52 * sc, z - 0.16 * sc, z + 0.16 * sc, c, 0.14);
    iron.box(x - 0.1 * sc, x + 0.1 * sc, 1.52 * sc, 1.76 * sc, z - 0.11 * sc, z + 0.11 * sc, k % 5 === 2 ? [0.4, 0.28, 0.2] : [0.66, 0.48, 0.38], 0.12);
  };
  for (const [sx, sz] of LEGS) {
    for (const xFace of [true, false]) {
      // P(a, y, d): a along the face (|coordinate|), d out from the pad edge
      // towards the tower centre.
      const P = (a, y, d) => (xFace ? [sx * (e - d), y, sz * a] : [sx * a, y, sz * (e - d)]);
      const n = xFace ? [-sx, 0, 0] : [0, 0, -sz];
      const right = [n[2], 0, -n[0]]; // viewer's right, facing the front
      const B = (part, a0, a1, y0, y1, d0, d1, c, g) => {
        const p = P(a0, y0, d0),
          q = P(a1, y1, d1);
        part.box(p[0], q[0], y0, y1, p[2], q[2], c, g);
      };
      const F = (a0, a1, y0, y1, d, c) => lamp.quad(P(a0, y0, d), P(a1, y0, d), P(a1, y1, d), P(a0, y1, d), n, c, 1);
      const sign = (a, y0, y1, w, d, uv) => {
        const C = P(a, 0, d),
          h = w / 2;
        const at = (s, y) => [C[0] + right[0] * s * h, y, C[2] + right[2] * s * h];
        lamp.quad(at(-1, y0), at(1, y0), at(1, y1), at(-1, y1), n, SIGN_LIT, 1, uv);
      };

      // Body: charcoal kiosk set into the foot, front 5 cm proud of the stone.
      B(iron, A0, A1, 0, 3.3, -3.2, 0.05, CHARCOAL, 0.22);
      // Glass ticket windows with a counter ledge, posts and a transom;
      // a lit glazed door at the outer end.
      const nw = lite ? 2 : 3,
        w0 = A0 + 0.45,
        w1 = A1 - 1.75,
        ww = (w1 - w0) / nw;
      // Lit back office above, the darker counter and staff band below.
      for (let i = 0; i < nw; i++) {
        F(w0 + i * ww + 0.06, w0 + (i + 1) * ww - 0.06, 1.55, 2.4, 0.07, GLASS);
        F(w0 + i * ww + 0.06, w0 + (i + 1) * ww - 0.06, 1.0, 1.55, 0.07, GLASS_LO);
      }
      for (let i = 0; i <= nw; i++) B(iron, w0 + i * ww - 0.06, w0 + i * ww + 0.06, 0.92, 2.55, 0.05, 0.13, CHARCOAL_L, 0.2);
      B(iron, w0 - 0.06, w1 + 0.06, 0.9, 1.0, 0.05, 0.34, CHARCOAL_L, 0.22);
      if (!lite) B(iron, w0 - 0.06, w1 + 0.06, 2.4, 2.55, 0.05, 0.13, CHARCOAL_L, 0.2);
      F(A1 - 1.45, A1 - 0.4, 0.02, 2.3, 0.07, [GLASS[0] * 0.55, GLASS[1] * 0.55, GLASS[2] * 0.55]);
      // Ochre fascia with the name board, the dark canopy above it and
      // downlights under the fascia.
      B(iron, A0 - 0.15, A1 + 0.15, 2.7, 3.35, -0.1, 0.55, OCHRE, 0.34);
      B(iron, A0 - 0.2, A1 + 0.2, 3.35, 3.5, -0.1, 0.75, CHARCOAL, 0.2);
      const name = xFace ? SIGN.billets : NAME[`${sx},${sz}`],
        mid = (A0 + A1) / 2;
      sign(mid, 2.82, 3.23, 6.56, 0.56, signUV(name));
      for (const a of lite ? [mid] : [A0 + 1.6, mid, A1 - 1.6]) {
        const p = P(a - 0.25, 2.69, 0.15),
          q = P(a + 0.25, 2.69, 0.4);
        lamp.quad([p[0], 2.69, p[2]], [q[0], 2.69, p[2]], [q[0], 2.69, q[2]], [p[0], 2.69, q[2]], [0, -1, 0], WARM_HI, 1);
      }
      if (!xFace) {
        // Lift or stair plaque standing on the canopy at the outer end.
        const lift = LIFT_LEGS.some(([lx, lz]) => lx === sx && lz === sz);
        sign(A1 - 1.3, 3.52, 3.77, 2.0, 0.6, lift ? signUV(SIGN.small, 0, 0.5) : signUV(SIGN.small, 0.5, 1));
        // Vauban crowd rails: a run parallel to the front 1.5 m out, closed
        // at the inner end, open at the outer end where the queue enters.
        const RD = 1.5,
          r0 = 18.6,
          r1 = 27.0,
          nsec = lite ? 3 : 4;
        const section = (p, q) => {
          lat.panel([p[0], 0.14, p[2]], [q[0], 0.14, q[2]], [q[0], 1.0, q[2]], [p[0], 1.0, p[2]], RAIL, 0.12, 0.3);
          iron.bar([p[0], 1.04, p[2]], [q[0], 1.04, q[2]], 0.05, RAIL, 0.12);
          iron.bar([p[0], 0, p[2]], [p[0], 1.06, p[2]], 0.05, RAIL, 0.12);
        };
        for (let i = 0; i < nsec; i++) section(P(r0 + ((r1 - r0) * i) / nsec, 0, RD), P(r0 + ((r1 - r0) * (i + 1)) / nsec, 0, RD));
        iron.bar(P(r1, 0, RD), P(r1, 1.06, RD), 0.05, RAIL, 0.12);
        section(P(r0, 0, 0.1), P(r0, 0, RD));
        // The queue inside the rails, and one at the first window.
        const q = lite
          ? [
              [19.9, 0.45],
              [22.4, 0.8],
              [24.0, 0.75],
            ]
          : [
              [19.9, 0.45],
              [21.4, 0.62],
              [22.25, 1.0],
              [23.9, 0.7],
              [24.7, 1.05],
            ];
        for (const [a, d] of q) person(P(a, 0, d));
      } else {
        // At the windows only: paris-base.js's queue starts 1.3 m out.
        for (const a of lite ? [20.3] : [20.3, 26.2]) person(P(a, 0, 0.45));
      }
    }
  }
}

function buildLevel(L, near = false) {
  const D = DETAIL[L];
  const iron = new Part(),
    lat = new Part(),
    lamp = new Part();
  iron.shade = shadeIron;
  lat.shade = shadeLat;

  masonryFeet(iron, lamp);
  // PILLARS: ticket and lift stations at the feet, near level only (desktop
  // level 0, phone level 1 with fewer windows, rails and people).
  if (near) pillarOffices(iron, lat, lamp, L > 0);
  return buildStructure(L, D, iron, lat, lamp);
}

// --- Masonry feet: plinth, die and cornice, with cast shoes under the
// four corner chords of each pillar, and two warm uplights per foot (no
// uplights on the ruins: lamp null).
function masonryFeet(iron, lamp) {
  const pad = TOWER.legPad;
  for (const [sx, sz] of LEGS) {
    const ox = sx * 30,
      oz = sz * 30,
      ix = sx * (30 - pad),
      iz = sz * (30 - pad);
    const inset = (v, s, d) => v - s * d;
    iron.box(ox + sx * 0.3, ix - sx * 0.3, 0, 0.5, oz + sz * 0.3, iz - sz * 0.3, STONE_D, 0.32);
    iron.box(inset(ox, sx, 0.2), inset(ix, -sx, 0.2), 0.5, 1.15, inset(oz, sz, 0.2), inset(iz, -sz, 0.2), STONE, 0.38);
    iron.box(ox, ix, 1.15, 1.4, oz, iz, STONE_D, 0.36);
    const shoes = [
      [W(1.4), W(1.4)],
      [I(1.4), W(1.4)],
      [W(1.4), I(1.4)],
      [I(1.4), I(1.4)],
    ];
    for (const [a, b] of shoes) {
      const cx = sx * a,
        cz = sz * b;
      iron.box(cx - 1.1, cx + 1.1, 1.4, 1.9, cz - 1.1, cz + 1.1, IRON_D, 0.5);
    }
    if (!lamp) continue;
    for (const [ux, uz] of [
      [0.5, 1.6],
      [1.6, 0.5],
    ]) {
      const cx = ix - sx * ux,
        cz = iz - sz * uz;
      lamp.box(cx - 0.25, cx + 0.25, 0, 0.35, cz - 0.25, cz + 0.25, UPLIGHT, 1);
    }
  }
}

function buildStructure(L, D, iron, lat, lamp) {
  // --- Pillars: four corner chords each, struts at every level, fine
  // lattice in every panel and X bracing on the visible faces.
  const lo = linspace(1.6, F1B, D.legLo),
    hi = linspace(F1, F2B + 1.5, D.legHi);
  const levels = [...lo, ...hi];
  const chordW = (y, outer) => (outer ? 1.35 : 1.05) * (1 - y / 120);
  for (const [sx, sz] of LEGS) {
    // Corner chord points at height y: A outer corner, B and C on the outer
    // faces, D the inner corner (the curved edge that frames the arches).
    const corner = (k, y) => {
      const o = W(y),
        i = I(y);
      return [
        [sx * o, y, sz * o],
        [sx * i, y, sz * o],
        [sx * o, y, sz * i],
        [sx * i, y, sz * i],
      ][k];
    };
    // Faces as chord pairs: two outer faces, two inner faces.
    const faces = [
      [0, 1, true],
      [0, 2, true],
      [1, 3, false],
      [2, 3, false],
    ];
    for (let k = 0; k < 4; k++) {
      const pts = levels.map((y) => corner(k, y));
      for (let j = 1; j < pts.length; j++) {
        if (levels[j - 1] === F1B && levels[j] === F1) {
          iron.bar(pts[j - 1], pts[j], chordW(levels[j], k === 0), IRON, 0.95);
          continue;
        }
        iron.bar(pts[j - 1], pts[j], chordW(levels[j], k === 0), IRON, k === 0 ? 1.2 : k === 3 ? 1.1 : 0.98);
      }
    }
    for (const [a, b, outer] of faces) {
      for (let j = 0; j < levels.length; j++) {
        const y = levels[j];
        const pa = corner(a, y),
          pb = corner(b, y);
        iron.bar(pa, pb, 0.42, IRON_D, outer ? 0.95 : 0.72);
        if (j === 0) continue;
        const y0 = levels[j - 1];
        const qa = corner(a, y0),
          qb = corner(b, y0);
        lat.panel(qa, qb, pb, pa, IRON, outer ? 0.85 : 0.62);
        if (D.xAll || (D.xOuter && outer)) {
          iron.bar(qa, pb, 0.28, IRON, outer ? 1.08 : 0.8);
          iron.bar(qb, pa, 0.28, IRON, outer ? 1.08 : 0.8);
        }
      }
    }
    // Horizontal diagonal ties inside each pillar at every other level.
    if (L < 2)
      for (let j = 0; j < levels.length; j += 2) {
        const y = levels[j];
        iron.bar(corner(0, y), corner(3, y), 0.3, IRON_D, 0.6);
      }
  }

  // --- Upper shaft: one square box from the second floor to the top
  // platform, the big X crosses per stage that mark its silhouette.
  const up = linspace(F2, TOP, D.shaft);
  const sc = (k, y) => {
    const w = W(y);
    return [
      [w, y, w],
      [-w, y, w],
      [-w, y, -w],
      [w, y, -w],
    ][k];
  };
  for (let k = 0; k < 4; k++) {
    const pts = up.map((y) => sc(k, y));
    for (let j = 1; j < pts.length; j++) iron.bar(pts[j - 1], pts[j], 0.85 * (1 - up[j] / 260), IRON, 1.2);
  }
  for (let k = 0; k < 4; k++) {
    const k2 = (k + 1) % 4;
    for (let j = 0; j < up.length; j++) {
      const pa = sc(k, up[j]),
        pb = sc(k2, up[j]);
      iron.bar(pa, pb, 0.34, IRON_D, 0.95);
      if (j === 0) continue;
      const qa = sc(k, up[j - 1]),
        qb = sc(k2, up[j - 1]);
      lat.panel(qa, qb, pb, pa, IRON, 0.9, 1.2);
      if (D.xShaft) {
        iron.bar(qa, pb, 0.24, IRON, 1.08);
        iron.bar(qb, pa, 0.24, IRON, 1.08);
      }
    }
  }
  // Intermediate belt near the old middle platform.
  {
    const y = 92,
      w = W(y) + 0.25;
    iron.box(-w, w, y - 0.25, y + 0.25, -w, -w + 0.3, IRON, 1.05);
    iron.box(-w, w, y - 0.25, y + 0.25, w - 0.3, w, IRON, 1.05);
    iron.box(-w, -w + 0.3, y - 0.25, y + 0.25, -w, w, IRON, 1.05);
    iron.box(w - 0.3, w, y - 0.25, y + 0.25, -w, w, IRON, 1.05);
  }

  // --- The four decorative arches, in the plane of the outer faces between
  // neighbouring pillars: two curved flanges, lattice between, Warren ribs.
  const ARCH_Y0 = 7.5,
    ARCH_TOP = F1B - 0.35;
  for (let f = 0; f < 4; f++) {
    // f: 0 +z face, 1 -z, 2 +x, 3 -x. Point on face at along-coordinate a.
    const P = (a, y, inward = 0) => {
      const w = W(y) - inward;
      return f === 0 ? [a, y, w] : f === 1 ? [a, y, -w] : f === 2 ? [w, y, a] : [-w, y, a];
    };
    const span = I(ARCH_Y0) + 0.4,
      rise = ARCH_TOP - ARCH_Y0;
    const curve = (t, d) => {
      const a = Math.cos(t) * (span - d),
        y = ARCH_Y0 + Math.sin(t) * (rise - d);
      return P(a, y, 0.15);
    };
    const n = D.arch,
      outer = [],
      inner = [];
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * Math.PI;
      outer.push(curve(t, 0));
      inner.push(curve(t, 1.35));
    }
    iron.path(outer, 0.62, IRON, 1.3);
    iron.path(inner, 0.48, IRON, 1.22);
    for (let i = 1; i <= n; i++) {
      lat.panel(inner[i - 1], outer[i - 1], outer[i], inner[i], IRON, 0.95, 1.0);
      if (D.ribs) iron.bar(i % 2 ? inner[i - 1] : outer[i - 1], i % 2 ? outer[i] : inner[i], 0.22, IRON, 1.12);
    }
    // Keystone plate under the belt.
    if (L < 2) {
      const k0 = P(-0.9, ARCH_TOP - 1.6, 0.1),
        k1 = P(0.9, ARCH_TOP + 0.3, 0.1);
      iron.bar([(k0[0] + k1[0]) / 2, k0[1], (k0[2] + k1[2]) / 2], [(k0[0] + k1[0]) / 2, k1[1], (k0[2] + k1[2]) / 2], 1.6, IRON, 1.1, 0.4);
    }
  }

  // --- Floors: belt girder with its arcaded frieze, deck, railing.
  const floor = (yb, yd, bays, hole, lit) => {
    const wb = W((yb + yd) / 2) + 0.45;
    for (let f = 0; f < 4; f++) {
      const P = (a, y, d = 0) => {
        const w = wb - d;
        return f === 0 ? [a, y, w] : f === 1 ? [a, y, -w] : f === 2 ? [w, y, a] : [-w, y, a];
      };
      const nrm = f === 0 ? [0, 0, 1] : f === 1 ? [0, 0, -1] : f === 2 ? [1, 0, 0] : [-1, 0, 0];
      // Bottom flange and the top cornice.
      iron.bar(P(-wb, yb + 0.15), P(wb, yb + 0.15), 0.36, IRON, 1.05);
      iron.bar(P(-wb - 0.4, yd - 0.15, -0.35), P(wb + 0.4, yd - 0.15, -0.35), 0.4, IRON, 1.1, 0.34);
      lat.panel(P(-wb, yb + 0.2, 0.35), P(wb, yb + 0.2, 0.35), P(wb, yd - 0.3, 0.35), P(-wb, yd - 0.3, 0.35), IRON, 0.95, 0.9);
      // Arcade: posts and round-headed arches.
      const bay = (2 * wb) / bays,
        spring = yb + (yd - yb) * 0.42,
        archRise = Math.min(bay / 2, yd - 0.4 - spring);
      const seg = L === 0 ? 6 : L === 1 ? 4 : 2;
      for (let b = 0; b <= bays; b++) {
        const a = -wb + b * bay;
        iron.bar(P(a, yb + 0.3), P(a, yd - 0.35), 0.24, IRON, 1.05);
        if (b === bays) continue;
        const pts = [];
        for (let s = 0; s <= seg; s++) {
          const t = (s / seg) * Math.PI;
          pts.push(P(a + bay / 2 - Math.cos(t) * (bay / 2), spring + Math.sin(t) * archRise));
        }
        iron.path(pts, 0.16, IRON, 1.15);
      }
      void nrm;
    }
    // Deck: a ring around the central opening.
    const wd = wb + 0.35,
      t0 = yd - 0.3,
      t1 = yd + 0.05;
    iron.box(-wd, wd, t0, t1, -wd, -hole, DECK, 0.45, true);
    iron.box(-wd, wd, t0, t1, hole, wd, DECK, 0.45, true);
    iron.box(-wd, -hole, t0, t1, -hole, hole, DECK, 0.45, true);
    iron.box(hole, wd, t0, t1, -hole, hole, DECK, 0.45, true);
    // Railing: lattice strip and top rail.
    for (let f = 0; f < 4; f++) {
      const c = [
        [-wd, wd, wd, wd],
        [-wd, -wd, wd, -wd],
        [wd, -wd, wd, wd],
        [-wd, -wd, -wd, wd],
      ][f];
      const p0 = [c[0], t1, c[1]],
        p1 = [c[2], t1, c[3]];
      lat.panel(p0, p1, [p1[0], t1 + 1.1, p1[2]], [p0[0], t1 + 1.1, p0[2]], IRON, 0.8, 0.55);
      iron.bar([p0[0], t1 + 1.15, p0[2]], [p1[0], t1 + 1.15, p1[2]], 0.12, IRON, 0.9);
    }
    // Underside girders (seen from beneath the tower).
    if (D.under)
      for (const v of [-0.66, -0.33, 0.33, 0.66]) {
        const a = v * wd;
        iron.bar([a, t0 - 0.35, -wd], [a, t0 - 0.35, wd], 0.5, IRON_D, 0.75, 0.6);
        iron.bar([-wd, t0 - 0.35, a], [wd, t0 - 0.35, a], 0.5, IRON_D, 0.75, 0.6);
      }
    lit(wd, t1);
  };

  // First floor: the glazed pavilions on two sides, kiosks on the others.
  floor(F1B, F1, D.bays1, 6.5, (wd, y) => {
    for (const s of [-1, 1]) {
      const x0 = s * (wd - 1.1),
        x1 = s * (wd - 3.9),
        z = wd - 4.2;
      lamp.box(x0 - s * 0.05, x1, y, y + 2.7, -z, z, WARM, 1);
      iron.box(x0 + s * 0.25, x1 - s * 0.25, y + 2.7, y + 3.0, -z - 0.3, z + 0.3, IRON, 0.9);
      if (L < 2)
        for (let m = -z; m <= z + 0.01; m += 2.1) iron.box(x0 - s * 0.01, x0 + s * 0.09, y, y + 2.7, m - 0.07, m + 0.07, IRON_D, 0.7);
      for (const u of [-1, 1]) {
        const cz = s * (wd - 2.2),
          cx = u * (wd * 0.45);
        lamp.box(cx - 1.4, cx + 1.4, y, y + 2.2, cz - 0.9, cz + 0.9, WARM, 1);
        iron.box(cx - 1.6, cx + 1.6, y + 2.2, y + 2.45, cz - 1.1, cz + 1.1, IRON, 0.9);
      }
    }
    // A string of warm lamps along the inner edge of the opening.
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2,
        r = 6.6,
        cx = Math.max(-6.6, Math.min(6.6, Math.cos(a) * r * 1.42)),
        cz = Math.max(-6.6, Math.min(6.6, Math.sin(a) * r * 1.42));
      lamp.box(cx - 0.12, cx + 0.12, y + 0.95, y + 1.2, cz - 0.12, cz + 0.12, WARM_HI, 1);
    }
  });

  // Second floor: the restaurant glazing in the belt and the glazed upper
  // level on the deck.
  floor(F2B, F2, D.bays2, 2.3, (wd, y) => {
    const g = wd - 0.85;
    lamp.box(-g, g, F2B + 0.25, y - 0.32, -g, g, WARM, 1);
    const u = wd - 2.4;
    lamp.box(-u, u, y, y + 2.3, -u, u, WARM, 1);
    iron.box(-u - 0.3, u + 0.3, y + 2.3, y + 2.6, -u - 0.3, u + 0.3, IRON, 0.85);
    if (L < 2)
      for (let m = -u; m <= u + 0.01; m += 1.8)
        for (const s of [-1, 1]) {
          iron.box(m - 0.06, m + 0.06, y, y + 2.3, s * u - 0.05, s * u + 0.05, IRON_D, 0.7);
          iron.box(s * u - 0.05, s * u + 0.05, y, y + 2.3, m - 0.06, m + 0.06, IRON_D, 0.7);
        }
  });

  // --- Top: enclosed third floor, open deck above, Eiffel's lantern, the
  // beacon house and the antenna with red aviation lights.
  {
    const w = W(TOP) + 0.55;
    iron.box(-w, w, TOP - 0.35, TOP, -w, w, DECK, 0.6, true);
    lamp.box(-w + 0.75, w - 0.75, TOP, TOP + 2.5, -w + 0.75, w - 0.75, WARM_HI, 1);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) iron.bar([sx * (w - 0.75), TOP, sz * (w - 0.75)], [sx * (w - 0.75), TOP + 2.5, sz * (w - 0.75)], 0.22, IRON, 1);
    // Mullions and a transom on the glazed third floor.
    if (L < 2) {
      const g = w - 0.72;
      for (let m = -g + 0.9; m < g - 0.4; m += 0.9)
        for (const s of [-1, 1]) {
          iron.box(m - 0.05, m + 0.05, TOP, TOP + 2.5, s * g - 0.04, s * g + 0.04, IRON_D, 0.8);
          iron.box(s * g - 0.04, s * g + 0.04, TOP, TOP + 2.5, m - 0.05, m + 0.05, IRON_D, 0.8);
        }
      iron.box(-g - 0.05, g + 0.05, TOP + 1.75, TOP + 1.85, -g - 0.05, g + 0.05, IRON_D, 0.8);
    }
    iron.box(-w, w, TOP + 2.5, TOP + 2.8, -w, w, DECK, 0.8, true);
    for (let f = 0; f < 4; f++) {
      const c = [
        [-w, w, w, w],
        [-w, -w, w, -w],
        [w, -w, w, w],
        [-w, -w, -w, w],
      ][f];
      const y = TOP + 2.8;
      lat.panel([c[0], y, c[1]], [c[2], y, c[3]], [c[2], y + 1.0, c[3]], [c[0], y + 1.0, c[1]], IRON, 1, 0.5);
      iron.bar([c[0], y + 1.05, c[1]], [c[2], y + 1.05, c[3]], 0.12, IRON, 1);
    }
    iron.box(-1.6, 1.6, TOP + 2.8, TOP + 6, -1.6, 1.6, IRON, 1);
    lamp.box(-1.66, 1.66, TOP + 3.7, TOP + 5.2, -1.66, 1.66, WARM_HI, 1);
    iron.prism(0, 0, 1.25, TOP + 6, TOP + 6.35, IRON, 1, D.sides);
    lamp.prism(0, 0, 1.0, TOP + 6.35, TOP + 8.6, BEACON, 1, D.sides, false);
    iron.prism(0, 0, 1.3, TOP + 8.6, TOP + 9.0, IRON, 1, D.sides);
    const mast = [
      [0.62, TOP + 9.0, 144.5, CREAM],
      [0.42, 144.5, 150, [0.85, 0.3, 0.22]],
      [0.24, 150, 155, CREAM],
    ];
    for (const [r, y0, y1, c] of mast) iron.prism(0, 0, r, y0, y1, c, 0.55, Math.max(4, D.sides - 2));
    for (const y of [144.5, 150, 154.9])
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const r = y > 150 ? 0.3 : y > 145 ? 0.48 : 0.7;
        lamp.box(dx * r - 0.14, dx * r + 0.14, y - 0.14, y + 0.14, dz * r - 0.14, dz * r + 0.14, AVIATION, 1);
      }
  }

  // --- Stairs: zigzag flights inside the pillar facing the spawn, ground to
  // first floor and first to second, with landings and handrails.
  if (D.stairs) {
    const [sx, sz] = STAIR_LEG;
    const flight = (yA, yB, dir) => {
      const ym = (yA + yB) / 2,
        m = legMid(ym),
        e = Math.min(2.6, (W(ym) - I(ym)) / 2 - 1.3);
      const cz = sz * m + dir * 0.75;
      const a = [sx * m - dir * e, yA, cz],
        b = [sx * m + dir * e, yB, cz];
      iron.bar(a, b, 1.1, IRON_D, 0.8, 0.22);
      if (D.stairs > 1) {
        const steps = Math.max(4, Math.round((yB - yA) / 0.32));
        for (let s = 1; s < steps; s++) {
          const p = lerp3(a, b, s / steps);
          iron.bar([p[0], p[1] + 0.12, p[2] - 0.5], [p[0], p[1] + 0.12, p[2] + 0.5], 0.16, IRON, 0.85);
        }
      }
      const off = [0, 0.95, dir * 0.55];
      iron.bar([a[0] + off[0], a[1] + off[1], a[2] + off[2]], [b[0] + off[0], b[1] + off[1], b[2] + off[2]], 0.08, IRON, 0.9);
      // Landing at the top of the flight, then the next goes back.
      iron.box(b[0] - 1.0, b[0] + 1.0, yB - 0.2, yB, sz * m - 1.6, sz * m + 1.6, DECK, 0.6);
      lamp.box(b[0] - 0.1, b[0] + 0.1, yB + 2.0, yB + 2.2, sz * m - 0.1, sz * m + 0.1, WARM_HI, 1);
    };
    const runs = [
      [1.9, F1 - 0.3],
      [F1 + 0.1, F2B - 0.2],
    ];
    for (const [y0, y1] of runs) {
      const n = Math.max(3, Math.round((y1 - y0) / 2.4));
      for (let k = 0; k < n; k++) flight(y0 + ((y1 - y0) * k) / n, y0 + ((y1 - y0) * (k + 1)) / n, k % 2 ? -1 : 1);
    }
  }

  // --- Lift guide rails: the inclined runs in two pillars and the vertical
  // shaft from the second floor to the top.
  if (L < 2) {
    for (const run of [LIFT_A, LIFT_B]) {
      const [sx, sz] = run.leg,
        ys = linspace(run.y0, run.y1 + 2.6, 8);
      for (const d of [-1.3, 1.3]) {
        const pts = ys.map((y) => {
          const m = legMid(y);
          return [sx * m + d * 0.7, y, sz * m - d * 0.7];
        });
        iron.path(pts, 0.18, IRON_D, 0.8);
      }
    }
    for (const x of TOP_LIFT.xs)
      for (const z of [-1.35, 1.35]) iron.bar([x, F2 + 2.6, z], [x, TOP, z], 0.16, IRON_D, 0.85);
  }

  return { iron, lat, lamp };
}

// ---------------------------------------------------------------------------
// DC41 TOWER: the ruins after the fall, in tower space (ground y 0). The
// four masonry feet survive with torn pillar stumps; the rest is a heap of
// crushed members, lattice sheets and deck slabs in the middle, with one
// arch thrown outwards, another folded onto the heap, and the top of the
// shaft with its lantern and antenna lying out between the north and east
// pillars the tower leaned onto. Seeded, so every peer and device builds the same pile;
// phones get fewer loose members. Smouldering embers glow orange; nothing
// else is lit. Every vertex is flagged as ruin (negative glow).
const EMBER = [1.0, 0.42, 0.1],
  SOOT = [0.2, 0.16, 0.125],
  CHAR = [0.24, 0.19, 0.14];
function buildRuins(mobile) {
  const iron = new Part(),
    lat = new Part();
  let seed = 4141;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const R = (a, b) => a + (b - a) * rnd();
  const lean = [0, 0, -1];
  const heapH = (r) => 12.5 * Math.pow(Math.max(0, 1 - (r / 40) * (r / 40)), 1.25);
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const ground = (p) => [p[0], Math.max(0.2, p[1]), p[2]];

  masonryFeet(iron, null);

  // A box of size (sx, sy, sz) at c, turned by euler e: deck slabs, the
  // lantern house.
  const E = new T.Euler(),
    Q = new T.Matrix4(),
    V = new T.Vector3();
  const slab = (part, c, sx, sy, sz, e, col, g) => {
    E.set(e[0], e[1], e[2]);
    Q.makeRotationFromEuler(E);
    const at = (x, y, z) => {
      V.set(x * sx * 0.5, y * sy * 0.5, z * sz * 0.5).applyMatrix4(Q);
      return [c[0] + V.x, c[1] + V.y, c[2] + V.z];
    };
    const ax = (x, y, z) => {
      V.set(x, y, z).applyMatrix4(Q);
      return [V.x, V.y, V.z];
    };
    part.quad(at(1, -1, -1), at(1, 1, -1), at(1, 1, 1), at(1, -1, 1), ax(1, 0, 0), col, g);
    part.quad(at(-1, -1, -1), at(-1, 1, -1), at(-1, 1, 1), at(-1, -1, 1), ax(-1, 0, 0), col, g);
    part.quad(at(-1, 1, -1), at(1, 1, -1), at(1, 1, 1), at(-1, 1, 1), ax(0, 1, 0), col, g);
    part.quad(at(-1, -1, -1), at(1, -1, -1), at(1, -1, 1), at(-1, -1, 1), ax(0, -1, 0), col, g * 0.7);
    part.quad(at(-1, -1, 1), at(1, -1, 1), at(1, 1, 1), at(-1, 1, 1), ax(0, 0, 1), col, g);
    part.quad(at(-1, -1, -1), at(1, -1, -1), at(1, 1, -1), at(-1, 1, -1), ax(0, 0, -1), col, g);
  };

  // The mound: a jagged low cone of crushed iron and rubble under it all.
  {
    const rings = [
        [0, 10.5],
        [9, 9],
        [17, 6.4],
        [25, 3.2],
        [32, 0.9],
        [37, -0.2],
      ],
      seg = 14;
    const pt = rings.map(([r, h], i) =>
      Array.from({ length: seg }, (_, k) => {
        const a = ((k + (i % 2) * 0.5) / seg) * Math.PI * 2,
          rr = r * (i ? R(0.82, 1.14) : 0);
        return [Math.cos(a) * rr, Math.max(-0.2, h + (i ? R(-1.2, 1.2) : 0)), Math.sin(a) * rr];
      }),
    );
    for (let i = 1; i < rings.length; i++)
      for (let k = 0; k < seg; k++) {
        const a = pt[i - 1][k],
          b = pt[i - 1][(k + 1) % seg],
          c = pt[i][(k + 1) % seg],
          d = pt[i][k];
        const n = norm(cross(sub(d, a), sub(b, a)));
        iron.quad(a, b, c, d, n[1] < 0 ? mul(n, -1) : n, i % 2 ? SOOT : CHAR, 0.12);
      }
  }

  // Pillar stumps: each foot keeps its four chords up to a torn top, the
  // tops bent off towards the heap, with struts and a sheet of lattice.
  LEGS.forEach(([sx, sz], li) => {
    const top = [4.2, 5.6, 12.5, 9.5][li];
    const corner = (k, y) => {
      const o = W(y),
        i = I(y);
      return [
        [sx * o, y, sz * o],
        [sx * i, y, sz * o],
        [sx * o, y, sz * i],
        [sx * i, y, sz * i],
      ][k];
    };
    const tops = [];
    for (let k = 0; k < 4; k++) {
      const hk = top * R(0.55, 1.08),
        ys = linspace(1.6, hk, 3),
        pts = ys.map((y) => corner(k, y));
      const t = pts[pts.length - 1];
      // The torn end: kinked off sideways and down towards the centre.
      const bend = [-sx * R(0.8, 2.4) + R(-0.8, 0.8), -R(0.2, 1.4), -sz * R(0.8, 2.4) + R(-0.8, 0.8)];
      pts.push(ground(add(t, bend)));
      iron.path(pts, k === 0 ? 1.25 : 1.0, IRON_D, k === 0 ? 0.42 : 0.34);
      // A dangling length of the member above, hanging into the heap.
      const end = pts[pts.length - 1],
        hang = R(3, 7);
      iron.bar(end, ground([end[0] - sx * hang * 0.6, end[1] - hang * 0.7, end[2] - sz * hang * 0.6]), 0.8, CHAR, 0.3);
      tops.push(hk);
    }
    for (const [a, b, outer] of [
      [0, 1, true],
      [0, 2, true],
      [1, 3, false],
      [2, 3, false],
    ]) {
      const hk = Math.min(tops[a], tops[b]) * 0.85;
      for (const y of linspace(1.6, hk, 2)) iron.bar(corner(a, y), corner(b, y), 0.4, IRON_D, 0.3);
      if (outer && hk > 3) {
        lat.panel(corner(a, 1.6), corner(b, 1.6), corner(b, hk), corner(a, hk), IRON_D, 0.3);
        iron.bar(corner(a, 1.6), corner(b, hk), 0.26, IRON, 0.36);
      }
    }
  });

  // Loose members strewn over the heap: dense in the middle, sparser out.
  const nBars = mobile ? 210 : 360;
  for (let i = 0; i < nBars; i++) {
    const r = 39 * Math.pow(rnd(), 0.8),
      a = rnd() * Math.PI * 2,
      x = Math.cos(a) * r,
      z = Math.sin(a) * r,
      y = heapH(r) * R(0.55, 1.05) + 0.2;
    const yaw = rnd() * Math.PI * 2,
      pitch = R(-0.6, 0.6),
      len = R(3, 11) * (r < 22 ? 1 : 0.7),
      d = [Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), Math.sin(yaw) * Math.cos(pitch)];
    const p = [x, y, z],
      w = R(0.22, 0.95);
    iron.bar(ground(add(p, mul(d, -len / 2))), ground(add(p, mul(d, len / 2))), w, rnd() < 0.55 ? IRON_D : IRON, R(0.18, 0.5));
  }
  // Torn lattice sheets standing up out of the pile at all angles.
  const nSheets = mobile ? 26 : 44;
  for (let i = 0; i < nSheets; i++) {
    const r = 34 * Math.pow(rnd(), 0.85),
      a = rnd() * Math.PI * 2,
      c = [Math.cos(a) * r, heapH(r) * R(0.6, 1) + 0.3, Math.sin(a) * r];
    const yaw = rnd() * Math.PI * 2,
      tilt = R(0.15, 1.35),
      w = R(3, 8),
      h = R(2.5, 6.5);
    const u = [Math.cos(yaw), 0, Math.sin(yaw)],
      v = [-Math.sin(yaw) * Math.cos(tilt), Math.sin(tilt), Math.cos(yaw) * Math.cos(tilt)];
    const p0 = ground(add(c, add(mul(u, -w / 2), mul(v, -h / 2)))),
      p1 = ground(add(c, add(mul(u, w / 2), mul(v, -h / 2)))),
      p2 = ground(add(c, add(mul(u, w / 2), mul(v, h / 2)))),
      p3 = ground(add(c, add(mul(u, -w / 2), mul(v, h / 2))));
    lat.panel(p0, p1, p2, p3, IRON, R(0.25, 0.55));
    iron.bar(p0, p1, 0.32, IRON_D, 0.35);
    if (rnd() < 0.5) iron.bar(p3, p2, 0.32, IRON_D, 0.35);
  }
  // Deck slabs from the platforms, tipped into the pile.
  for (let i = 0; i < 12; i++) {
    const r = R(3, 26),
      a = rnd() * Math.PI * 2;
    slab(iron, [Math.cos(a) * r, heapH(r) * R(0.6, 0.95), Math.sin(a) * r], R(4, 9), 0.4, R(3, 6), [R(-0.6, 0.6), rnd() * 6.3, R(-0.6, 0.6)], DECK, 0.32);
  }

  // Two arches: one thrown outwards flat beyond the +z face, one folded in
  // over the heap on the -x side.
  const arch = (base, along, out, tilt) => {
    const span = I(7.5) + 0.4,
      rise = 16;
    const up = add(mul([0, 1, 0], Math.cos(tilt)), mul(out, Math.sin(tilt)));
    const at = (t, d) => {
      const a = Math.cos(t) * (span - d),
        y = Math.sin(t) * (rise - d);
      return ground(add(base, add(mul(along, a), mul(up, y))));
    };
    const n = mobile ? 12 : 18,
      outer = [],
      inner = [];
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * Math.PI;
      outer.push(at(t, 0));
      inner.push(at(t, 1.35));
    }
    // Snapped near one end: the last few segments lie apart.
    const cut = Math.round(n * 0.78);
    const shift = (p) => add(p, mul(out, 1.6));
    const o2 = outer.map((p, i) => (i > cut ? ground(add(shift(p), [0, -1.2, 0])) : p)),
      i2 = inner.map((p, i) => (i > cut ? ground(add(shift(p), [0, -1.2, 0])) : p));
    iron.path(o2.slice(0, cut + 1), 0.62, IRON, 0.42);
    iron.path(i2.slice(0, cut + 1), 0.48, IRON, 0.4);
    iron.path(o2.slice(cut + 1), 0.62, IRON, 0.42);
    iron.path(i2.slice(cut + 1), 0.48, IRON, 0.4);
    for (let i = 1; i <= n; i++) {
      if (i === cut + 1) continue;
      lat.panel(i2[i - 1], o2[i - 1], o2[i], i2[i], IRON, 0.4, 1.0);
      if (i % 2) iron.bar(i2[i - 1], o2[i], 0.22, IRON_D, 0.38);
    }
  };
  arch([0, 0.6, 31.5], [1, 0, 0], [0, 0, 1], 1.38);
  arch([-27, 1.2, 0], [0, 0, 1], [1, 0, 0], 1.05);

  // The top of the shaft lying out between the buckled pillars: a square
  // lattice frame tapering to the lantern house, the antenna snapped in two.
  {
    const s0 = add(mul(lean, 9), [0, 9.5, 0]),
      s1 = add(mul(lean, 35), [0, 2.7, 0]),
      ax = norm(sub(s1, s0)),
      side = norm(cross(ax, [0, 1, 0])),
      upv = cross(side, ax);
    const len = Math.hypot(...sub(s1, s0)),
      stages = mobile ? 6 : 9;
    const ring = (t) => {
      const c = add(s0, mul(ax, len * t)),
        w = 3.4 - 1.4 * t;
      return [
        add(c, add(mul(side, w), mul(upv, w))),
        add(c, add(mul(side, -w), mul(upv, w))),
        add(c, add(mul(side, -w), mul(upv, -w))),
        add(c, add(mul(side, w), mul(upv, -w))),
      ].map(ground);
    };
    const rs = linspace(0, 1, stages).map(ring);
    for (let k = 0; k < 4; k++) iron.path(rs.map((r) => r[k]), 0.7, IRON, 0.42);
    for (let j = 0; j < rs.length; j++)
      for (let k = 0; k < 4; k++) {
        const k2 = (k + 1) % 4;
        iron.bar(rs[j][k], rs[j][k2], 0.3, IRON_D, 0.36);
        if (!j) continue;
        if (k !== 2) lat.panel(rs[j - 1][k], rs[j - 1][k2], rs[j][k2], rs[j][k], IRON, 0.4, 1.2);
        if (k < 2) iron.bar(rs[j - 1][k], rs[j][k2], 0.22, IRON, 0.42);
      }
    // The crushed top platform, the lantern house and its dome.
    const yaw = Math.atan2(-ax[2], ax[0]);
    slab(iron, add(s1, mul(ax, 1.2)), 1.2, 8, 8, [0, yaw, 0.12], DECK, 0.32);
    slab(iron, add(s1, add(mul(ax, 4.6), [0, 0.6, 0])), 6, 3.2, 3.2, [0, yaw, -0.06], IRON_D, 0.36);
    slab(iron, add(s1, add(mul(ax, 8.1), [0, 0.3, 0])), 1.8, 2.4, 2.4, [0.5, yaw, -0.1], [0.62, 0.48, 0.3], 0.3);
    // Antenna: one length still on the lantern, the end piece thrown aside.
    const a0 = add(s1, add(mul(ax, 9.2), [0, 0.4, 0])),
      a1 = ground(add(a0, add(mul(ax, 9), [0, -0.8, 0]))),
      a2 = ground(add(a1, add(mul(side, 2.2), mul(ax, 0.8)))),
      a3 = ground(add(a2, add(mul(side, 4.5), mul(ax, 3.6))));
    iron.bar(a0, a1, 0.62, CREAM, 0.3);
    iron.bar(a2, a3, 0.4, [0.85, 0.3, 0.22], 0.3);
  }

  // Embers smouldering in the pile.
  const nEmbers = mobile ? 18 : 30;
  for (let i = 0; i < nEmbers; i++) {
    const r = 30 * Math.pow(rnd(), 0.9),
      a = rnd() * Math.PI * 2,
      x = Math.cos(a) * r,
      z = Math.sin(a) * r,
      y = heapH(r) * R(0.7, 1.0),
      s = R(0.25, 0.7);
    iron.box(x - s, x + s, y - s * 0.4, y + s * 0.6, z - s, z + s, EMBER, R(1.2, 2.2));
  }

  // Flag every vertex as ruin (no deformation, own glow). The projectors
  // are gone: the iron keeps only a faint warm cast from the embers.
  for (const part of [iron, lat])
    for (let i = 0; i < part.glow.length; i++) {
      const g = part.glow[i];
      part.glow[i] = -(g < 1 ? g * 0.3 : g) - 1;
    }
  return { iron, lat };
}

// Dust: one soft points cloud that billows up from the base on each blow
// and much bigger at the fall. Drawn only while it lasts.
function dustGeometry(count) {
  let seed = 911;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pos = new Float32Array(count * 3),
    seedA = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = rnd() * Math.PI * 2,
      r = 6 + 30 * Math.sqrt(rnd());
    pos.set([Math.cos(a) * r, rnd() * 4, Math.sin(a) * r], i * 3);
    seedA.set([rnd(), rnd(), rnd()], i * 3);
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(pos, 3));
  g.setAttribute("seed", new T.BufferAttribute(seedA, 3));
  g.boundingSphere = new T.Sphere(new T.Vector3(0, 20, 0), 80);
  return g;
}

function dustMaterial(uniforms) {
  return new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec3 seed;
      uniform float uAge, uAmp, uScale;
      varying float vA;
      varying float vWarm;
      void main() {
        float age = max(0.0, uAge - seed.z * 0.9);
        float grow = 1.0 - exp(-age * 0.55);
        vec3 p = position;
        p.xz *= 1.0 + (0.35 + 0.9 * seed.x) * grow * uAmp;
        p.y += (3.0 + 30.0 * seed.y) * (1.0 - exp(-age * 0.4)) * uAmp;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vA = smoothstep(0.0, 0.35, age) * exp(-age / (2.5 + 5.0 * uAmp)) * (0.45 + 0.4 * seed.x);
        vWarm = 1.0 - clamp(p.y / 30.0, 0.0, 1.0);
        float size = (4.0 + 16.0 * grow) * (0.4 + 0.6 * uAmp) * uScale * projectionMatrix[1][1] / max(1.0, -mv.z);
        gl_PointSize = vA < 0.01 ? 0.0 : min(size, 180.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      varying float vWarm;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float r = dot(d, d) * 4.0;
        if (r > 1.0) discard;
        float a = (1.0 - r) * (1.0 - r) * vA;
        vec3 c = mix(vec3(0.3, 0.3, 0.33), vec3(0.62, 0.46, 0.3), vWarm * 0.7);
        gl_FragColor = vec4(c, a);
      }`,
  });
}

// A lift cabin: red body, warm glazed band, roof frame. Built at the origin
// with its floor at y = 0.
function cabinGeometry() {
  const p = new Part();
  p.box(-1.1, 1.1, 0, 2.5, -1.1, 1.1, RED, 0.55, true);
  p.box(-1.14, 1.14, 1.0, 2.0, -1.14, 1.14, [1.15, 0.85, 0.55], 1.25);
  p.box(-1.2, 1.2, 2.5, 2.7, -1.2, 1.2, RED, 0.5);
  p.box(-0.25, 0.25, 2.7, 3.2, -0.25, 0.25, IRON_D, 0.6);
  return p.geometry();
}

class Caster extends T.Mesh {
  onBeforeRender(r, s, c, geometry) {
    geometry.setDrawRange(1e9, 0);
  }
  onBeforeShadow(r, o, c, sc, geometry) {
    geometry.setDrawRange(0, Infinity);
  }
  onAfterShadow(r, o, c, sc, geometry) {
    geometry.setDrawRange(1e9, 0);
  }
}

// Shadow proxy: the main chords, shaft corners and decks only.
function shadowGeometry() {
  const p = new Part();
  const ys = linspace(1.4, F2B, 6);
  for (const [sx, sz] of LEGS) {
    const k4 = [
      (y) => [sx * W(y), y, sz * W(y)],
      (y) => [sx * I(y), y, sz * W(y)],
      (y) => [sx * W(y), y, sz * I(y)],
      (y) => [sx * I(y), y, sz * I(y)],
    ];
    for (const f of k4) p.path(ys.map(f), 1.8, IRON, 0);
  }
  const up = linspace(F2, TOP, 5);
  for (const [sx, sz] of LEGS) p.path(up.map((y) => [sx * W(y), y, sz * W(y)]), 1.2, IRON, 0);
  for (const [y, w] of [
    [F1, W(25.5) + 0.8],
    [F2, W(53.5) + 0.8],
    [TOP, W(TOP) + 0.55],
  ])
    p.box(-w, w, y - 2.5, y, -w, w, IRON, 0, true);
  const g = p.geometry();
  g.deleteAttribute("color");
  g.deleteAttribute("uv");
  g.deleteAttribute("glow");
  g.setDrawRange(1e9, 0);
  return g;
}

// The hourly sparkle: points on the faces, each flashing on its own phase.
function sparkleGeometry(count) {
  let seed = 35;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pos = new Float32Array(count * 3),
    phase = new Float32Array(count);
  let n = 0;
  while (n < count) {
    const y = 1.8 + rnd() * (TOP + 2 - 1.8);
    if (rnd() > W(y) / 30 + 0.12) continue;
    let p;
    if (y < F2) {
      const [sx, sz] = LEGS[Math.floor(rnd() * 4)];
      const o = W(y) + 0.25,
        i = I(y),
        t = i + rnd() * (o - i);
      p = rnd() < 0.5 ? [sx * t, y, sz * o] : [sx * o, y, sz * t];
    } else {
      const o = W(y) + 0.25,
        t = (rnd() * 2 - 1) * o,
        f = Math.floor(rnd() * 4);
      p = f === 0 ? [t, y, o] : f === 1 ? [t, y, -o] : f === 2 ? [o, y, t] : [-o, y, t];
    }
    pos.set(p, n * 3);
    phase[n] = rnd();
    n++;
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(pos, 3));
  g.setAttribute("phase", new T.BufferAttribute(phase, 1));
  g.boundingSphere = new T.Sphere(new T.Vector3(0, 70, 0), 90);
  return g;
}

function sparkleMaterial(uniforms) {
  return new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float phase;
      uniform float uTime, uScale, uOn;
      varying float vA;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float rate = 1.1 + fract(phase * 7.31) * 1.6;
        float f = fract(uTime * rate + phase);
        float flash = smoothstep(0.0, 0.04, f) * (1.0 - smoothstep(0.06, 0.2, f));
        vA = flash * uOn;
        float size = 0.95 * uScale * projectionMatrix[1][1] / max(1.0, -mv.z);
        gl_PointSize = vA < 0.02 ? 0.0 : clamp(size, 2.4, 11.0) * (0.6 + 0.6 * flash);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float r = dot(d, d) * 4.0;
        float core = exp(-r * 5.0);
        gl_FragColor = vec4(vec3(4.2, 4.0, 3.7) * core * vA, 1.0);
      }`,
  });
}

// The beacon: four beams turning together from the lantern.
function beamGeometry() {
  const len = 260;
  const one = new T.CylinderGeometry(7, 0.35, len, 10, 1, true);
  one.translate(0, len / 2, 0);
  one.rotateZ(-Math.PI / 2 + 0.035); // a touch above the horizon
  const parts = [0, 1, 2, 3].map((k) => one.clone().rotateY((k * Math.PI) / 2));
  const pos = [],
    uv = [],
    nor = [],
    idx = [];
  let base = 0;
  for (const g of parts) {
    pos.push(...g.attributes.position.array);
    uv.push(...g.attributes.uv.array);
    nor.push(...g.attributes.normal.array);
    for (const i of g.index.array) idx.push(i + base);
    base += g.attributes.position.count;
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

function beamMaterial() {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying float vAlong;
      varying float vFacing;
      void main() {
        vAlong = uv.y; // cylinder uv.y: 0 at the narrow root
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        vFacing = abs(dot(n, normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlong;
      varying float vFacing;
      void main() {
        // GOLD: a soft haze-scattered shaft that fades out well before its
        // end, with a small warm root, instead of a hard crossed rotor.
        float fade = pow(1.0 - vAlong, 4.0) * smoothstep(0.0, 0.05, vAlong);
        float edge = pow(vFacing, 2.4);
        float a = fade * edge * 0.05 + smoothstep(0.012, 0.0, vAlong) * 0.16;
        gl_FragColor = vec4(vec3(1.0, 0.9, 0.72) * a, 1.0);
      }`,
  });
}

/**
 * Build the Eiffel Tower and add it to the scene.
 * @param {THREE.Scene} scene
 * @param {boolean} mobile phones start one detail level coarser
 * @returns {{footprints, update, group, stats, dispose}}
 *   footprints: footprint.js prepare() outlines of the four masonry feet,
 *     kioskId "paris-eiffel-0".."3", setSmashed(bool) and setTowerHits(0..3)
 *     (DC41: the same calls on every foot; 3 or smashed means fallen)
 *   update(dt, camera, dino): sparkle, beacon, lifts, damage and collapse
 */
export function buildTower(scene, mobile = false) {
  const group = new T.Group();
  group.name = "paris-tower";
  group.position.set(TOWER.x, 0, TOWER.z);

  const rivets = rivetTexture(mobile ? 64 : 128);
  const latSize = mobile ? 64 : 128;
  const lattice = latticeTexture(latSize);
  const signs = signTexture(mobile ? 256 : 512);
  // Sodium gold: yellower and less hot than before so the lit edges stay
  // saturated gold after tone mapping instead of clipping to pale peach.
  const gold = new T.Color(2.15, 1.08, 0.1);
  const materials = {
    iron: new T.MeshStandardMaterial({ vertexColors: true, map: rivets, roughness: 0.6, metalness: 0.25 }),
    lat: new T.MeshStandardMaterial({
      vertexColors: true,
      map: lattice,
      alphaTest: 0.5,
      side: T.DoubleSide,
      roughness: 0.65,
      metalness: 0.2,
    }),
    // PILLARS: the sign atlas; plain lamps sample its white centre.
    lamp: new T.MeshBasicMaterial({ vertexColors: true, map: signs }),
  };
  const du = deformUniforms();
  glowify(materials.iron, gold, "paris-tower-iron", 0, du);
  glowify(materials.lat, gold, "paris-tower-lattice", latSize, du);
  lampify(materials.lamp, du);

  const levels = mobile ? [1, 2] : [0, 1];
  const far = mobile ? 330 : 190;
  const built = levels.map((L, i) => buildLevel(L, i === 0));
  const stats = { levels, indices: [], draws: 0 };
  const lodCentre = new T.Vector3(0, LOD_Y, 0);
  const lods = {};
  for (const key of Object.keys(materials)) {
    const lod = new T.LOD();
    lod.name = `paris-tower-${key}`;
    lod.position.copy(lodCentre);
    const count = [];
    built.forEach((parts, i) => {
      const part = parts[key];
      if (!part.n) return;
      const g = part.geometry();
      g.translate(-lodCentre.x, -lodCentre.y, -lodCentre.z);
      g.computeBoundingSphere();
      const m = new T.Mesh(g, materials[key]);
      m.name = `paris-tower-${key}-${levels[i]}`;
      m.castShadow = false;
      m.receiveShadow = key !== "lamp";
      m.matrixAutoUpdate = false;
      lod.addLevel(m, i === 0 ? 0 : far);
      count.push(g.index.count);
    });
    stats.indices.push([key, ...count]);
    stats.draws++;
    group.add(lod);
    lods[key] = lod;
  }

  // Lift cabins: one instanced draw.
  const lifts = new T.InstancedMesh(cabinGeometry(), materials.iron, 4);
  lifts.name = "paris-tower-lifts";
  lifts.castShadow = false;
  lifts.frustumCulled = false;
  group.add(lifts);
  stats.draws++;

  // Sparkle.
  const sparkleU = { uTime: { value: 0 }, uScale: { value: 400 }, uOn: { value: 0 } };
  const sparkle = new T.Points(sparkleGeometry(mobile ? 1400 : 3200), sparkleMaterial(sparkleU));
  sparkle.name = "paris-tower-sparkle";
  sparkle.visible = false;
  const buf = new T.Vector2();
  sparkle.onBeforeRender = (renderer) => {
    renderer.getDrawingBufferSize(buf);
    sparkleU.uScale.value = buf.y * 0.5;
  };
  group.add(sparkle);
  stats.draws++;

  // Beacon.
  const beams = new T.Mesh(beamGeometry(), beamMaterial());
  beams.name = "paris-tower-beacon";
  beams.position.set(0, TOP + 7.5, 0);
  beams.frustumCulled = false;
  beams.renderOrder = 2;
  group.add(beams);
  stats.draws++;

  const caster = new Caster(shadowGeometry(), new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  caster.name = "paris-tower-shadow-proxy";
  caster.castShadow = true;
  caster.receiveShadow = false;
  group.add(caster);

  // DC41 TOWER: ruins and dust, built now (hidden, so no draws while the
  // tower stands) so the arena's landmark bounds already include them.
  const ruinParts = buildRuins(mobile);
  const ruins = new T.Group();
  ruins.name = "paris-tower-ruins";
  ruins.visible = false;
  stats.ruinIndices = [];
  for (const key of ["iron", "lat"]) {
    const g = ruinParts[key].geometry();
    const m = new T.Mesh(g, materials[key]);
    m.name = `paris-tower-ruins-${key}`;
    m.castShadow = false;
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    ruins.add(m);
    stats.ruinIndices.push([key, g.index.count]);
  }
  group.add(ruins);
  const dustU = { uAge: { value: 0 }, uAmp: { value: 1 }, uScale: { value: 400 } };
  const dust = new T.Points(dustGeometry(mobile ? 110 : 240), dustMaterial(dustU));
  dust.name = "paris-tower-dust";
  dust.visible = false;
  dust.renderOrder = 3;
  dust.onBeforeRender = (renderer) => {
    renderer.getDrawingBufferSize(buf);
    dustU.uScale.value = buf.y * 0.5;
  };
  group.add(dust);

  group.updateMatrixWorld(true);
  scene.add(group);

  // Collision: the four masonry feet. The pillars lean in above them; h is
  // the first-floor deck so the camera treats them as tall.
  const footprints = LEGS.map(([sx, sz], i) => {
    const x0 = TOWER.x + sx * 30,
      x1 = TOWER.x + sx * (30 - TOWER.legPad),
      z0 = TOWER.z + sz * 30,
      z1 = TOWER.z + sz * (30 - TOWER.legPad);
    const ax = Math.min(x0, x1),
      bx = Math.max(x0, x1),
      az = Math.min(z0, z1),
      bz = Math.max(z0, z1);
    return prepare([ax, az, bx, az, bx, bz, ax, bz], {
      h: F1,
      name: "paris-tower-leg",
      // DC41 TOWER: SIM drives the whole tower through any foot. Every foot
      // gets the same calls; they are idempotent.
      kioskId: "paris-eiffel-" + i,
      setSmashed(on) {
        smashedOn = !!on;
        applyDamage();
      },
      setTowerHits(n) {
        hitsOn = Math.min(3, Math.max(0, Math.floor(Number(n) || 0)));
        applyDamage();
      },
    });
  });

  // DC41 TOWER: damage state. level 0 intact, 1 and 2 standing damaged
  // (buckled east pillar, lean, bent members, torn lattice, failing
  // lights), 3 fallen. A step from 1 or 2 to 3 plays the collapse; any
  // other way into 3 (a late joiner's snapshot) shows the ruins at once;
  // any step down (a replay) restores the tower at once.
  let hitsOn = 0,
    smashedOn = false,
    level = 0,
    hitShown = 0, // eased uHit
    shake = 0,
    fallT = -1, // seconds into the collapse, -1 when not falling
    dustAge = -1;
  const FALL_SHUDDER = 0.7,
    FALL_DROP = 3.4,
    FALL_END = FALL_SHUDDER + FALL_DROP + 0.4;
  const setStanding = (on) => {
    for (const lod of Object.values(lods)) lod.visible = on;
    lifts.visible = on;
    caster.visible = on;
  };
  const puff = (amp) => {
    dustAge = 0;
    dustU.uAmp.value = amp;
    dust.visible = true;
  };
  const showRuins = () => {
    fallT = -1;
    setStanding(false);
    ruins.visible = true;
    ruins.scale.y = 1;
    sparkle.visible = false;
    beams.visible = false;
    du.uFall.value = 1;
    du.uDrop.value = 0;
    du.uShake.value = 0;
  };
  const restore = (n) => {
    fallT = -1;
    shake = 0;
    hitShown = n;
    setStanding(true);
    ruins.visible = false;
    dust.visible = false;
    dustAge = -1;
    du.uHit.value = n;
    du.uFall.value = 0;
    du.uDrop.value = 0;
    du.uShake.value = 0;
    du.uPower.value = 1;
    du.uLamp.value = 1;
    du.uLampOut.value = 0;
    beams.visible = true;
  };
  function applyDamage() {
    const want = smashedOn ? 3 : hitsOn;
    if (want === level) return;
    const prev = level;
    level = want;
    if (want < prev) {
      restore(want);
      for (const f of footprints) delete f.top;
      return;
    }
    if (want === 3) {
      // Fallen: the feet stop counting as tall landmarks for the camera.
      for (const f of footprints) f.top = 2;
      if (prev >= 1) {
        fallT = 0;
        shake = 1.3;
        ruins.visible = false;
      } else {
        restore(2);
        showRuins();
      }
      return;
    }
    shake = 1;
    puff(0.35 + 0.15 * want);
  }

  // Lift motion: up, dwell, down, dwell; each cabin on its own offset.
  const M = new T.Matrix4();
  const ease = (t) => t * t * (3 - 2 * t);
  const travel = (time, period, offset) => {
    const t = (((time + offset) % period) + period) % period,
      move = period * 0.38,
      dwell = period * 0.12;
    if (t < move) return ease(t / move);
    if (t < move + dwell) return 1;
    if (t < 2 * move + dwell) return 1 - ease((t - move - dwell) / move);
    return 0;
  };
  const placeLifts = (time) => {
    [
      [LIFT_A, 0],
      [LIFT_B, 9],
    ].forEach(([run, off], i) => {
      const y = run.y0 + (run.y1 - run.y0) * travel(time, 40, off),
        m = legMid(y + 1.2);
      M.makeTranslation(run.leg[0] * m, y, run.leg[1] * m);
      lifts.setMatrixAt(i, M);
    });
    TOP_LIFT.xs.forEach((x, k) => {
      const y = TOP_LIFT.y0 + (TOP_LIFT.y1 - TOP_LIFT.y0) * travel(time, 52, k * 26);
      M.makeTranslation(x, y, 0);
      lifts.setMatrixAt(2 + k, M);
    });
    lifts.instanceMatrix.needsUpdate = true;
  };
  placeLifts(0);

  // Sparkle: twelve seconds in every fifty (the real one is five minutes on
  // the hour), first shown six seconds after load.
  const SPARKLE_START = 6,
    SPARKLE_PERIOD = 50,
    SPARKLE_LEN = 12;
  let time = 0,
    liftTime = 0;
  // Flicker: 1 most of the time, with short random drop-outs whose rate
  // grows with the damage.
  let flick = 1,
    flickHold = 0;
  function damageUpdate(step) {
    du.uTime.value = time;
    // Dust.
    if (dustAge >= 0) {
      dustAge += step;
      dustU.uAge.value = dustAge;
      if (dustAge > 4 + 10 * dustU.uAmp.value) {
        dustAge = -1;
        dust.visible = false;
      }
    }
    if (level === 0 && hitShown === 0 && fallT < 0) return;
    flickHold -= step;
    if (flickHold <= 0) {
      const bad = Math.random() < 0.12 + 0.18 * level;
      flick = bad ? 0.15 + 0.4 * Math.random() : 1;
      flickHold = bad ? 0.04 + 0.12 * Math.random() : 0.2 + 1.6 * Math.random() / level;
    }
    if (fallT >= 0) {
      fallT += step;
      const t = fallT;
      // Shudder and lights dying, then the drop (gravity, then the crush
      // slowing as the heap takes it), the ruins rising out of the dust.
      du.uShake.value = t < FALL_SHUDDER ? 1.4 : Math.max(0, 1.4 - (t - FALL_SHUDDER) * 0.8);
      const f = Math.min(1, Math.max(0, (t - FALL_SHUDDER) / FALL_DROP));
      du.uFall.value = f;
      du.uDrop.value = 175 * (f < 0.6 ? (f / 0.6) * (f / 0.6) * 0.72 : 0.72 + 0.28 * ((f - 0.6) / 0.4) * (2 - (f - 0.6) / 0.4));
      du.uPower.value = t < FALL_SHUDDER ? flick * (1 - t / FALL_SHUDDER) * 0.6 : 0;
      du.uLamp.value = t < FALL_SHUDDER * 0.8 ? flick * 0.6 : 0;
      if (t > FALL_SHUDDER * 0.8) lods.lamp.visible = false;
      if (t > FALL_SHUDDER) {
        caster.visible = false;
        beams.visible = false;
        if (dustAge < 0 || dustU.uAmp.value < 1) puff(1);
      }
      if (f > 0.55) {
        ruins.visible = true;
        const g = Math.min(1, (f - 0.55) / 0.45);
        ruins.scale.y = Math.max(0.02, g * g * (3 - 2 * g));
      }
      if (t >= FALL_END) showRuins();
      sparkle.visible = false;
      return;
    }
    if (level === 3) return;
    // Standing damage: ease the bend in, decay the shudder.
    const target = Math.min(2, level);
    hitShown += Math.sign(target - hitShown) * Math.min(Math.abs(target - hitShown), step * 1.6);
    shake = Math.max(0, shake - step * 1.4);
    du.uHit.value = hitShown;
    du.uShake.value = shake * shake;
    du.uPower.value = (level >= 2 ? 0.62 : 0.85) * flick;
    du.uLamp.value = (level >= 2 ? 0.7 : 0.9) * (0.5 + 0.5 * flick);
    du.uLampOut.value = level >= 2 ? 0.55 : level >= 1 ? 0.25 : 0;
    // The sparkle stops with the first blow, the beacon with the second
    // (it stutters before that).
    sparkle.visible = false;
    beams.visible = level < 2 && flick > 0.9;
  }

  function update(dt) {
    const step = Math.min(dt, 0.1);
    time += step;
    const c = (((time - SPARKLE_START) % SPARKLE_PERIOD) + SPARKLE_PERIOD) % SPARKLE_PERIOD;
    const on = time < SPARKLE_START ? 0 : Math.min(1, c / 0.6, (SPARKLE_LEN - c) / 0.6);
    sparkleU.uOn.value = Math.max(0, on);
    sparkleU.uTime.value = time;
    sparkle.visible = on > 0;
    beams.rotation.y = time * 0.42;
    // Damaged lifts stop where they are.
    if (level === 0) {
      liftTime += step;
      placeLifts(liftTime);
    }
    damageUpdate(step);
  }

  return {
    footprints,
    update,
    group,
    stats,
    dispose() {
      scene.remove(group);
      group.traverse((o) => {
        if (o.isMesh || o.isPoints) {
          o.geometry.dispose();
        }
      });
      for (const m of [...Object.values(materials), sparkle.material, beams.material, caster.material, dust.material]) m.dispose();
      rivets.dispose();
      lattice.dispose();
      signs.dispose();
    },
  };
}

export default buildTower;
