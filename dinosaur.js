import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { JUMP_GRAVITY } from "./motion.js";
// DC31 SWIM: the London river's surface height (no imports, safe in node).
import { LONDON, RIVER, swimDepth } from "./london-physics.js";

// One skinned mesh, one material, one draw call. Model units: +z forward,
// y up, ground at y = 0; the group is scaled by SCALE into world units.
//
// The trunk, legs, skull and lower jaw are implicit surfaces: overlapping
// muscle and bone volumes blended with a smooth minimum, then meshed once at
// load with surface nets. That gives one continuous skin from the hip into
// the thigh and calf, without seams or a separate "drumstick". Toes, claws,
// arms, teeth and eyes are swept tubes and lathes on top.
//
// userData contract (used by arena.js and game.js):
//   step(x, z, dt), rest(weight), poseIntro(first, second, intro),
//   roar(variant 0..3): 0 head to the sky, 1 low and forward, 2 to the side,
//     3 a short bark; once called from outside, landings no longer roar,
//   poseInput {speed, turn, jawOpen, headYaw, headPitch, sleep, breath}: all
//     optional (undefined = derived here). speed m/s and turn rad/s (yaw rate)
//     drive the stride and the lean; jawOpen 0..1; headYaw/headPitch radians
//     relative to the body (positive pitch looks down); sleep 0..1 kneel (in
//     place of rest()); breath = breathing depth (1 awake, about 1.6 asleep),
//   lookAt {x, y, z} | null, groundAt(x, z) -> height, feet (walk state),
//   onFootfall(x, z, amount, footIndex) with footIndex 0 = left = model -x,
//   footBones [left, right]: the middle toe bones (they stay level, so the
//     pad does not move when the heel lifts),
//   padOffsets [left, right]: pad centre touching the ground, in that
//     bone's local space, footPad(i, target) -> that pad in world space,
//   stats {triangles, vertices, drawCalls, bones, source, ...timings},
//   ready: Promise resolved once the real geometry is in place.
//
// makeTyrannosaur() returns at once with the full skeleton and an empty
// placeholder geometry, then swaps in the mesh baked into
// public/models/dino.bin (tools/bake-dino.mjs). The skeleton never changes.
// If the file is missing or stale it builds the mesh here instead (about
// 0.2 s on a laptop, 0.75 s on a phone). makeTyrannosaur({ procedural: true })
// builds synchronously. After editing the builder, bump BAKE_VERSION and run
// `node tools/bake-dino.mjs`.
//   Toe bones have child tip bones, so do not search the skeleton for
//   childless toes: use footBones/padOffsets.
const SCALE = 1.55;
// Downward acceleration of the jump arc, from the game's jump timing.
const JUMP_G = JUMP_GRAVITY;
// Walk-cycle position of each foot at a jump's touchdown (both in stance).
const LAND_P = [0.05, 0.55];
// Walk cycle: phase advances RATE radians per world unit travelled. Each foot
// is on the ground for DUTY of the cycle, so both feet share the load briefly.
// Running (G4), the cycle stretches by up to RUN_STRETCH: longer strides at
// a slower cadence, still with one foot always on the ground.
const RATE = 0.95,
  CYCLE = (2 * Math.PI) / RATE,
  DUTY = 0.6,
  STRIDE = (DUTY * CYCLE) / SCALE,
  NEUTRAL_Z = 0.3,
  RUN_STRETCH = 0.4;
// The claws reach this far (m) ahead of the pad, and curling the toes lowers
// them about TOE_DROP metres per radian of curl.
const TOE_REACH = 1.45,
  TOE_DROP = 1.7 * SCALE;
// Like GLSL smoothstep: reversed edges (a > b) give a falling ramp.
const smooth = (x, a, b) => (a <= b ? T.MathUtils.smoothstep(x, a, b) : 1 - T.MathUtils.smoothstep(x, b, a));

// PLAYER-18 SLEEP: the scene of the dinosaur falling asleep, in seconds
// since the round ended (arena.js, sound.js and effects.js share it). It
// staggers and fights the dart (fight), lifts its head in a last call that
// fades as the jaws sink shut (call), its knees buckle (fold), it rolls onto
// its side (lie, falling faster as it goes), lands with a thump at IMPACT,
// the head settles on the paving with a small bounce (bounce) and the tail
// follows through (tail); then it breathes, deep and slow.
export const SLEEP_IMPACT = 3.75;
export function sleepScene(t, out = {}) {
  const roll = T.MathUtils.clamp((t - 3.05) / (SLEEP_IMPACT - 3.05), 0, 1),
    after = t - SLEEP_IMPACT;
  out.fight = smooth(t, 0, 0.35) * (1 - smooth(t, 2.2, 2.9));
  out.call = smooth(t, 1.5, 1.95) * (1 - smooth(t, 2.25, 2.9));
  out.fold = smooth(t, 2.3, 3.3);
  // Gravity: the roll starts slow and lands fast, with a little rebound.
  out.lie = after < 0 ? roll * roll : 1 + 0.035 * Math.sin(after * 15) * Math.exp(-after * 6);
  out.bounce = after < 0 ? 0 : Math.sin(Math.min(Math.PI, after * 7)) * Math.exp(-after * 3);
  out.tail = after < 0 ? 0 : Math.sin(after * 9) * Math.exp(-after * 2.8);
  out.asleep = smooth(t, 2.4, 3.2);
  out.t = t;
  return out;
}
const damp = T.MathUtils.damp;
const lerp = T.MathUtils.lerp;

// ------------------------------------------------------------------ noise
function hash3(i, j, k) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// Value noise in [-1, 1].
function noise3(x, y, z) {
  const i = Math.floor(x),
    j = Math.floor(y),
    k = Math.floor(z);
  const fx = x - i,
    fy = y - j,
    fz = z - k;
  const u = fx * fx * (3 - 2 * fx),
    v = fy * fy * (3 - 2 * fy),
    w = fz * fz * (3 - 2 * fz);
  const a = lerp(hash3(i, j, k), hash3(i + 1, j, k), u),
    b = lerp(hash3(i, j + 1, k), hash3(i + 1, j + 1, k), u),
    c = lerp(hash3(i, j, k + 1), hash3(i + 1, j, k + 1), u),
    d = lerp(hash3(i, j + 1, k + 1), hash3(i + 1, j + 1, k + 1), u);
  return 2 * lerp(lerp(a, b, v), lerp(c, d, v), w) - 1;
}
const fbm = (x, y, z) =>
  0.6 * noise3(x, y, z) + 0.3 * noise3(2.1 * x + 5.2, 2.1 * y, 2.1 * z) + 0.1 * noise3(4.3 * x, 4.3 * y + 1.7, 4.3 * z);

// --------------------------------------------------------- implicit field
// Primitives are tapered capsules with an elliptical cross-section (lateral
// radius rx, radius ru above the axis and rd below it) and rotated
// ellipsoids. Each belongs to a group; inside a group they blend with their
// own k, and groups blend into the result with the group's k (or carve, for
// sockets and nostrils). Distances are underestimates, which keeps the
// empty-space culling below conservative.
class Field {
  constructor() {
    this.prims = [];
    this.groups = [];
    this.displace = null;
  }
  group(k, carve = false) {
    this.groups.push({ k, carve });
    return this.groups.length - 1;
  }
  seg(g, a, b, r0, r1 = r0, { k = 0, box = 0 } = {}) {
    const A = new T.Vector3(...a),
      B = new T.Vector3(...b);
    const dir = B.clone().sub(A),
      len = dir.length();
    dir.divideScalar(len || 1);
    if (!len) dir.set(0, 0, 1);
    const X = new T.Vector3(1, 0, 0).addScaledVector(dir, -dir.x);
    if (X.lengthSq() < 1e-4) X.set(0, 1, 0).addScaledVector(dir, -dir.y);
    X.normalize();
    const Y = new T.Vector3().crossVectors(dir, X);
    const [rx0, ru0, rd0 = ru0] = r0,
      [rx1, ru1, rd1 = ru1] = r1;
    const big = Math.max(rx0, ru0, rd0, rx1, ru1, rd1);
    this.prims.push({
      type: 0, g, k, box, ax: A.x, ay: A.y, az: A.z, dx: dir.x, dy: dir.y, dz: dir.z, len,
      Xx: X.x, Xy: X.y, Xz: X.z, Yx: Y.x, Yy: Y.y, Yz: Y.z, rx0, ru0, rd0, rx1, ru1, rd1,
      min: [Math.min(A.x, B.x) - big, Math.min(A.y, B.y) - big, Math.min(A.z, B.z) - big],
      max: [Math.max(A.x, B.x) + big, Math.max(A.y, B.y) + big, Math.max(A.z, B.z) + big],
    });
  }
  // Ellipsoid with radii along its own axes, turned by pitch (about x), then yaw (about y).
  ell(g, c, r, { k = 0, pitch = 0, yaw = 0 } = {}) {
    const q = new T.Quaternion().setFromEuler(new T.Euler(pitch, yaw, 0, "YXZ"));
    const ax = [new T.Vector3(1, 0, 0), new T.Vector3(0, 1, 0), new T.Vector3(0, 0, 1)].map((v) =>
      v.applyQuaternion(q),
    );
    const big = Math.max(...r);
    this.prims.push({
      type: 1, g, k, box: 0, ax: c[0], ay: c[1], az: c[2], dx: 0, dy: 0, dz: 0, len: 0,
      Xx: ax[0].x, Xy: ax[0].y, Xz: ax[0].z, Yx: ax[1].x, Yy: ax[1].y, Yz: ax[1].z,
      rx0: r[0], ru0: r[1], rd0: r[2], rx1: ax[2].x, ru1: ax[2].y, rd1: ax[2].z,
      min: [c[0] - big, c[1] - big, c[2] - big],
      max: [c[0] + big, c[1] + big, c[2] + big],
    });
  }
  all() {
    return this.prims.map((_, i) => i);
  }
  // Primitives that can matter inside a box, given the widest blend.
  near(lo, hi, margin) {
    const out = [];
    this.prims.forEach((p, i) => {
      if (
        p.max[0] + margin > lo[0] && p.min[0] - margin < hi[0] &&
        p.max[1] + margin > lo[1] && p.min[1] - margin < hi[1] &&
        p.max[2] + margin > lo[2] && p.min[2] - margin < hi[2]
      )
        out.push(i);
    });
    return out;
  }
  prim(p, x, y, z) {
    const px = x - p.ax,
      py = y - p.ay,
      pz = z - p.az;
    if (p.type === 1) {
      const a = (px * p.Xx + py * p.Xy + pz * p.Xz) / p.rx0,
        b = (px * p.Yx + py * p.Yy + pz * p.Yz) / p.ru0,
        c = (px * p.rx1 + py * p.ru1 + pz * p.rd1) / p.rd0;
      return (Math.sqrt(a * a + b * b + c * c) - 1) * Math.min(p.rx0, p.ru0, p.rd0);
    }
    const t = px * p.dx + py * p.dy + pz * p.dz;
    const tc = t < 0 ? 0 : t > p.len ? p.len : t;
    const e = t - tc;
    const lx = px * p.Xx + py * p.Xy + pz * p.Xz,
      ly = px * p.Yx + py * p.Yy + pz * p.Yz;
    const u = p.len > 0 ? tc / p.len : 0;
    const rx = p.rx0 + (p.rx1 - p.rx0) * u,
      ry = ly > 0 ? p.ru0 + (p.ru1 - p.ru0) * u : p.rd0 + (p.rd1 - p.rd0) * u;
    const ra = rx < ry ? rx : ry;
    const qx = lx / rx,
      qy = ly / ry,
      qz = e / ra;
    let q = Math.sqrt(qx * qx + qy * qy + qz * qz);
    if (p.box > 0) {
      const q4 = Math.sqrt(Math.sqrt(qx ** 4 + qy ** 4 + qz ** 4));
      q += (q4 - q) * p.box;
    }
    return (q - 1) * ra;
  }
  // Distance of one group alone (for skin weights and UV rings).
  groupAt(g, x, y, z) {
    const list = this.byGroup[g];
    let d = 1e9;
    for (let n = 0; n < list.length; n++) d = smin(d, this.prim(list[n], x, y, z), list[n].k);
    return d;
  }
  at(x, y, z, list) {
    const gd = this.gd;
    gd.fill(1e9);
    for (let n = 0; n < list.length; n++) {
      const p = this.prims[list[n]];
      gd[p.g] = smin(gd[p.g], this.prim(p, x, y, z), p.k);
    }
    let d = gd[0];
    for (let g = 1; g < gd.length; g++) {
      const G = this.groups[g];
      d = G.carve ? -smin(-d, gd[g], G.k) : smin(d, gd[g], G.k);
    }
    return this.displace ? d - this.displace(x, y, z) : d;
  }
  ready() {
    this.gd = new Float64Array(this.groups.length);
    this.allList = this.all();
    this.byGroup = this.groups.map((_, g) => this.prims.filter((p) => p.g === g));
    return this;
  }
}
function smin(a, b, k) {
  if (k <= 0) return a < b ? a : b;
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

// Surface nets over a narrow band: empty 6-cell blocks are skipped by their
// centre distance, so most of the grid is never evaluated.
function surfaceNets(field, lo, hi, h) {
  const nx = Math.ceil((hi[0] - lo[0]) / h) + 1,
    ny = Math.ceil((hi[1] - lo[1]) / h) + 1,
    nz = Math.ceil((hi[2] - lo[2]) / h) + 1;
  const idx = (i, j, k) => i + nx * (j + ny * k);
  const vals = new Float32Array(nx * ny * nz).fill(NaN);
  const B = 4,
    bx = Math.ceil((nx - 1) / B),
    by = Math.ceil((ny - 1) / B),
    bz = Math.ceil((nz - 1) / B);
  const all = field.allList,
    reach = ((B * h) / 2) * Math.sqrt(3) * 1.3 + 0.06;
  const blockList = new Array(bx * by * bz).fill(null),
    blockSign = new Int8Array(bx * by * bz);
  for (let c = 0; c < bz; c++)
    for (let b = 0; b < by; b++)
      for (let a = 0; a < bx; a++) {
        const n = a + bx * (b + by * c);
        const cx = lo[0] + (a + 0.5) * B * h,
          cy = lo[1] + (b + 0.5) * B * h,
          cz = lo[2] + (c + 0.5) * B * h;
        const d = field.at(cx, cy, cz, all);
        if (Math.abs(d) > reach) {
          blockSign[n] = d > 0 ? 1 : -1;
          continue;
        }
        const r = (B * h) / 2;
        const list = field.near([cx - r, cy - r, cz - r], [cx + r, cy + r, cz + r], 0.6);
        blockList[n] = list;
        for (let k = c * B; k <= Math.min((c + 1) * B, nz - 1); k++)
          for (let j = b * B; j <= Math.min((b + 1) * B, ny - 1); j++)
            for (let i = a * B; i <= Math.min((a + 1) * B, nx - 1); i++) {
              const m = idx(i, j, k);
              if (vals[m] === vals[m]) continue;
              vals[m] = field.at(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h, list);
            }
      }
  for (let c = 0; c < bz; c++)
    for (let b = 0; b < by; b++)
      for (let a = 0; a < bx; a++) {
        const n = a + bx * (b + by * c);
        if (!blockSign[n]) continue;
        for (let k = c * B; k <= Math.min((c + 1) * B, nz - 1); k++)
          for (let j = b * B; j <= Math.min((b + 1) * B, ny - 1); j++)
            for (let i = a * B; i <= Math.min((a + 1) * B, nx - 1); i++) {
              const m = idx(i, j, k);
              if (vals[m] !== vals[m]) vals[m] = blockSign[n] * reach;
            }
      }
  const listAt = (x, y, z) => {
    const a = Math.min(bx - 1, Math.max(0, Math.floor((x - lo[0]) / (B * h)))),
      b = Math.min(by - 1, Math.max(0, Math.floor((y - lo[1]) / (B * h)))),
      c = Math.min(bz - 1, Math.max(0, Math.floor((z - lo[2]) / (B * h))));
    return blockList[a + bx * (b + by * c)] ?? all;
  };
  // One vertex per cell that the surface crosses, at the mean edge crossing.
  const cell = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cidx = (i, j, k) => i + (nx - 1) * (j + (ny - 1) * k);
  const pos = [];
  const corner = new Float32Array(8);
  const E = [
    [0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let inside = 0;
        for (let c = 0; c < 8; c++) {
          const v = vals[idx(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))];
          corner[c] = v;
          if (v < 0) inside++;
        }
        if (inside === 0 || inside === 8) continue;
        let sx = 0,
          sy = 0,
          sz = 0,
          count = 0;
        for (const [a, b] of E) {
          const va = corner[a],
            vb = corner[b];
          if (va < 0 === vb < 0) continue;
          const t = va / (va - vb);
          sx += (a & 1) + t * ((b & 1) - (a & 1));
          sy += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1));
          sz += ((a >> 2) & 1) + t * (((b >> 2) & 1) - ((a >> 2) & 1));
          count++;
        }
        cell[cidx(i, j, k)] = pos.length / 3;
        pos.push(lo[0] + (i + sx / count) * h, lo[1] + (j + sy / count) * h, lo[2] + (k + sz / count) * h);
      }
  const tris = [];
  const P = (n) => [pos[3 * n], pos[3 * n + 1], pos[3 * n + 2]];
  const d2 = (a, b) => {
    const A = P(a),
      Bp = P(b);
    return (A[0] - Bp[0]) ** 2 + (A[1] - Bp[1]) ** 2 + (A[2] - Bp[2]) ** 2;
  };
  function quad(a, b, c, d, flip) {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) [b, d] = [d, b];
    if (d2(a, c) < d2(b, d)) tris.push(a, b, c, a, c, d);
    else tris.push(a, b, d, b, c, d);
  }
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const v0 = vals[idx(i, j, k)] < 0;
        if (i < nx - 1 && j > 0 && k > 0 && j < ny - 1 && k < nz - 1 && v0 !== vals[idx(i + 1, j, k)] < 0)
          quad(cell[cidx(i, j - 1, k - 1)], cell[cidx(i, j, k - 1)], cell[cidx(i, j, k)], cell[cidx(i, j - 1, k)], v0);
        if (j < ny - 1 && i > 0 && k > 0 && i < nx - 1 && k < nz - 1 && v0 !== vals[idx(i, j + 1, k)] < 0)
          quad(cell[cidx(i - 1, j, k - 1)], cell[cidx(i - 1, j, k)], cell[cidx(i, j, k)], cell[cidx(i, j, k - 1)], v0);
        if (k < nz - 1 && i > 0 && j > 0 && i < nx - 1 && j < ny - 1 && v0 !== vals[idx(i, j, k + 1)] < 0)
          quad(cell[cidx(i - 1, j - 1, k)], cell[cidx(i, j - 1, k)], cell[cidx(i, j, k)], cell[cidx(i - 1, j, k)], v0);
      }
  // Pull each vertex onto the surface and take the field gradient as its normal.
  const nrm = new Float32Array(pos.length);
  const e = h * 0.1;
  for (let n = 0; n < pos.length; n += 3) {
    let x = pos[n],
      y = pos[n + 1],
      z = pos[n + 2];
    const list = listAt(x, y, z);
    let gx = 0,
      gy = 0,
      gz = 0;
    // One Newton step onto the surface; its gradient is the normal.
    const d = field.at(x, y, z, list);
    gx = field.at(x + e, y, z, list) - d;
    gy = field.at(x, y + e, z, list) - d;
    gz = field.at(x, y, z + e, list) - d;
    const g2 = (gx * gx + gy * gy + gz * gz) / (e * e);
    if (g2 > 1e-8) {
      let s = d / g2 / e;
      const step = Math.hypot(gx, gy, gz) * Math.abs(s);
      if (step > h * 0.7) s *= (h * 0.7) / step;
      x -= gx * s;
      y -= gy * s;
      z -= gz * s;
    }
    pos[n] = x;
    pos[n + 1] = y;
    pos[n + 2] = z;
    const l = Math.hypot(gx, gy, gz) || 1;
    nrm[n] = gx / l;
    nrm[n + 1] = gy / l;
    nrm[n + 2] = gz / l;
  }
  // Wind the triangles to face along the gradient.
  let agree = 0;
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]].map(P);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const n = 3 * tris[t];
    agree += (uy * vz - uz * vy) * nrm[n] + (uz * vx - ux * vz) * nrm[n + 1] + (ux * vy - uy * vx) * nrm[n + 2];
  }
  if (agree < 0)
    for (let t = 0; t < tris.length; t += 3) [tris[t + 1], tris[t + 2]] = [tris[t + 2], tris[t + 1]];
  return { pos: new Float32Array(pos), nrm, tris };
}

// A chart axis: stations along a curve with a ring table each, so a point
// maps to (arc length around the ring, length along the axis) in model
// units. Rings are measured on the real surface, which keeps texel density
// even on tall tails and wide skulls. The seam sits at angle +-PI.
function makeAxis(points, ref, distance, spacing = 0.18, offset = 0, smoothRings = 0) {
  const curve = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)));
  const length = curve.getLength(),
    n = Math.max(2, Math.round(length / spacing));
  const R = 24,
    stations = [];
  for (let i = 0; i <= n; i++) {
    const c = curve.getPointAt(i / n),
      t = curve.getTangentAt(i / n);
    const r0 = new T.Vector3(...ref(c, t)).addScaledVector(t, 0);
    r0.addScaledVector(t, -r0.dot(t)).normalize();
    const r1 = new T.Vector3().crossVectors(t, r0);
    const ring = [];
    for (let j = 0; j < R; j++) {
      const a = -Math.PI + (2 * Math.PI * j) / R;
      const dx = Math.cos(a) * r0.x + Math.sin(a) * r1.x,
        dy = Math.cos(a) * r0.y + Math.sin(a) * r1.y,
        dz = Math.cos(a) * r0.z + Math.sin(a) * r1.z;
      let r = 0,
        prev = 0,
        hit = 0.03;
      if (distance(c.x, c.y, c.z) < 0)
        for (let it = 0; it < 80 && r < 4; it++) {
          const d = distance(c.x + dx * r, c.y + dy * r, c.z + dz * r);
          if (d > 0) {
            let a0 = prev,
              a1 = r;
            for (let b = 0; b < 5; b++) {
              const m = (a0 + a1) / 2;
              if (distance(c.x + dx * m, c.y + dy * m, c.z + dz * m) > 0) a1 = m;
              else a0 = m;
            }
            hit = (a0 + a1) / 2;
            break;
          }
          prev = r;
          r += Math.max(0.035, -d * 0.85);
        }
      ring.push([dx * hit, dy * hit, dz * hit]);
    }
    ring.push(ring[0]);
    // Arc length from angle 0 (index R/2) in both directions.
    const cum = new Float32Array(R + 1);
    for (let j = R / 2 + 1; j <= R; j++)
      cum[j] = cum[j - 1] + Math.hypot(...ring[j].map((v, q) => v - ring[j - 1][q]));
    for (let j = R / 2 - 1; j >= 0; j--)
      cum[j] = cum[j + 1] - Math.hypot(...ring[j].map((v, q) => v - ring[j + 1][q]));
    stations.push({ c, t, r0, r1, s: (i / n) * length, cum, P: cum[R] - cum[0] });
  }
  // Optionally even out the ring arc lengths along the axis, so a local bump
  // (an eye mound) does not shear the texture of everything below it on
  // the same rings; the bump itself takes the small difference.
  for (let pass = 0; pass < smoothRings; pass++) {
    const prev = stations.map((st) => Float32Array.from(st.cum));
    for (let i = 1; i < stations.length - 1; i++)
      for (let j = 0; j <= R; j++) stations[i].cum[j] = (prev[i - 1][j] + 2 * prev[i][j] + prev[i + 1][j]) / 4;
  }
  for (const st of stations) st.P = st.cum[R] - st.cum[0];
  const step = length / n;
  const arc = (st, a) => {
    const f = ((a + Math.PI) / (2 * Math.PI)) * R,
      j = Math.min(R - 1, Math.max(0, Math.floor(f)));
    return lerp(st.cum[j], st.cum[j + 1], f - j);
  };
  const d = new T.Vector3();
  return {
    stations,
    // Shifts the ring origin in the texture, e.g. off the osteoderm rows.
    offset,
    map(x, y, z) {
      let best = Infinity,
        i = 0;
      for (let k = 0; k < stations.length; k++) {
        const c = stations[k].c;
        const q = (x - c.x) ** 2 + (y - c.y) ** 2 + (z - c.z) ** 2;
        if (q < best) [best, i] = [q, k];
      }
      const st = stations[i];
      d.set(x - st.c.x, y - st.c.y, z - st.c.z);
      const along = d.dot(st.t);
      d.addScaledVector(st.t, -along);
      const a = Math.atan2(d.dot(st.r1), d.dot(st.r0));
      const other = stations[Math.min(stations.length - 1, Math.max(0, i + Math.sign(along)))];
      const w = Math.min(1, Math.abs(along) / step);
      return {
        u: lerp(arc(st, a), arc(other, a), w),
        v: st.s + along,
        a,
        P: st.P,
        s: st.s / length,
        radius: d.length(),
      };
    },
  };
}

// Builds the final indexed geometry from a meshed field: every triangle is
// given one chart, vertices on a chart border or the ring seam are split.
function unwrap(mesh, charts, chartOf, look, weights) {
  const { pos, nrm, tris } = mesh;
  const count = pos.length / 3;
  const own = new Int8Array(count),
    info = new Array(count),
    attrs = new Array(count);
  const p = new T.Vector3(),
    n = new T.Vector3();
  for (let v = 0; v < count; v++) {
    p.fromArray(pos, 3 * v);
    n.fromArray(nrm, 3 * v);
    own[v] = chartOf(p);
    info[v] = charts[own[v]].map(p.x, p.y, p.z);
    attrs[v] = { ...look(p, n, info[v], own[v]), w: weights(p) };
  }
  const cache = new Map();
  const out = { pos: [], nrm: [], uv: [], color: [], skin: [], si: [], sw: [], index: [] };
  const vertexFor = (v, chart, wrap, uv) => {
    const key = v * 8 + chart * 2 + wrap;
    let o = cache.get(key);
    if (o !== undefined) return o;
    o = out.pos.length / 3;
    cache.set(key, o);
    out.pos.push(pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]);
    out.nrm.push(nrm[3 * v], nrm[3 * v + 1], nrm[3 * v + 2]);
    out.uv.push(uv[0], uv[1]);
    const A = attrs[v];
    out.color.push(...A.color);
    out.skin.push(...A.skin);
    pushWeights(out, A.w);
    return o;
  };
  for (let t = 0; t < tris.length; t += 3) {
    const tv = [tris[t], tris[t + 1], tris[t + 2]];
    const c = own[tv[0]] === own[tv[1]] || own[tv[0]] === own[tv[2]] ? own[tv[0]] : own[tv[1]];
    const m = tv.map((v) => (own[v] === c ? info[v] : charts[c].map(pos[3 * v], pos[3 * v + 1], pos[3 * v + 2])));
    const P = Math.max(m[0].P, m[1].P, m[2].P);
    const us = m.map((q) => q.u);
    const wrap = Math.max(...us) - Math.min(...us) > P * 0.5;
    for (let k = 0; k < 3; k++) {
      const w = wrap && m[k].u < 0 ? 1 : 0;
      out.index.push(vertexFor(tv[k], c, w, [m[k].u + w * P + charts[c].offset, m[k].v]));
    }
  }
  return toGeometry(out);
}
function pushWeights(out, list) {
  list.sort((a, b) => b[1] - a[1]);
  const top = list.slice(0, 4);
  const total = top.reduce((s, [, w]) => s + w, 0);
  for (let k = 0; k < 4; k++) {
    out.si.push(top[k] ? top[k][0] : 0);
    out.sw.push(top[k] ? top[k][1] / total : 0);
  }
}
function toGeometry(out) {
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(out.pos, 3));
  geo.setAttribute("normal", new T.Float32BufferAttribute(out.nrm, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(out.uv, 2));
  geo.setAttribute("color", new T.Float32BufferAttribute(out.color, 3));
  geo.setAttribute("skin", new T.Float32BufferAttribute(out.skin, 3));
  geo.setAttribute("skinIndex", new T.Uint16BufferAttribute(out.si, 4));
  geo.setAttribute("skinWeight", new T.Float32BufferAttribute(out.sw, 4));
  geo.setIndex(out.index);
  return geo;
}
// Mixes weight lists: a*(1-t) + b*t.
function mixWeights(a, b, t) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const m = new Map();
  for (const [i, w] of a) m.set(i, (m.get(i) ?? 0) + w * (1 - t));
  for (const [i, w] of b) m.set(i, (m.get(i) ?? 0) + w * t);
  return [...m];
}

// --------------------------------------------------------- baked mesh file
// public/models/dino.bin, written by tools/bake-dino.mjs and gzipped there.
// Little endian: "DIN1", version, bones, vertices, indices, position min
// (3 x f32), position step (3 x f32), uv step (f32); then per vertex
// position u16x3, normal i8x3, uv i16x2, color u8x3, skin u8x3, skin index
// u8x4, skin weight u8x4; then indices u16 (u32 above 65535 vertices).
// For gzip, vertices are stored in order of first use, positions, normals
// and uvs as wrapping deltas from the previous vertex, and each index as
// (highest index so far + 1) - index.
// The file holds two such blocks: the visible mesh, then the shadow proxy.
// Bump BAKE_VERSION whenever the builder changes, and re-run the bake.
export const BAKE_VERSION = 20;
// Scale of the head bone in every pose (see the pose's head line).
const HEAD_GROWTH = 1.12;
// When a roar's jaws are fully open (s after the event).
const ROAR_OPEN = 0.34;
const ATTRS = [
  ["position", 3],
  ["normal", 3],
  ["uv", 2],
  ["color", 3],
  ["skin", 3],
  ["skinIndex", 4],
  ["skinWeight", 4],
];
function emptySkinGeometry() {
  const geo = new T.BufferGeometry();
  for (const [name, size] of ATTRS)
    geo.setAttribute(
      name,
      name === "skinIndex" ? new T.Uint16BufferAttribute([], size) : new T.Float32BufferAttribute([], size),
    );
  geo.setIndex([]);
  return geo;
}
const align4 = (n) => (n + 3) & ~3;
export function encodeTyrannosaurGeometry(source, boneCount) {
  // Renumber vertices in order of first use.
  const n = source.attributes.position.count,
    m = source.index.count,
    remap = new Int32Array(n).fill(-1),
    order = [];
  const srcIndex = source.index.array,
    newIndex = new Uint32Array(m);
  for (let i = 0; i < m; i++) {
    const v = srcIndex[i];
    if (remap[v] < 0) {
      remap[v] = order.length;
      order.push(v);
    }
    newIndex[i] = remap[v];
  }
  for (let v = 0; v < n; v++) if (remap[v] < 0) order.push(v);
  const a = {};
  for (const [name, size] of ATTRS) {
    const src = source.attributes[name]?.array ?? new Float32Array(n * size),
      dst = new src.constructor(n * size);
    order.forEach((v, i) => {
      for (let k = 0; k < size; k++) dst[i * size + k] = src[v * size + k];
    });
    a[name] = { array: dst, count: n };
  }
  const geometry = { index: { array: newIndex } };
  const box = new T.Box3().setFromArray(a.position.array);
  const size = box.getSize(new T.Vector3()),
    step = size.toArray().map((v) => Math.max(v, 1e-6) / 16383);
  let uvMax = 0;
  for (let i = 0; i < a.uv.array.length; i++) uvMax = Math.max(uvMax, Math.abs(a.uv.array[i]));
  const uvStep = Math.max(uvMax, 1e-6) / 8191;
  const big = n > 65535;
  const sizes = [6 * n, 3 * n, 4 * n, 3 * n, 3 * n, 4 * n, 4 * n].map(align4);
  const header = 64;
  const total = header + sizes.reduce((s, v) => s + v, 0) + align4(m * (big ? 4 : 2));
  const buf = new ArrayBuffer(total),
    dv = new DataView(buf);
  [68, 73, 78, 49].forEach((c, i) => dv.setUint8(i, c));
  dv.setUint32(4, BAKE_VERSION, true);
  dv.setUint32(8, boneCount, true);
  dv.setUint32(12, n, true);
  dv.setUint32(16, m, true);
  box.min.toArray().forEach((v, i) => dv.setFloat32(20 + 4 * i, v, true));
  step.forEach((v, i) => dv.setFloat32(32 + 4 * i, v, true));
  dv.setFloat32(44, uvStep, true);
  let o = header;
  const pos = new Uint16Array(buf, o, 3 * n);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++)
      pos[3 * i + k] = Math.round((a.position.array[3 * i + k] - box.min.getComponent(k)) / step[k]);
  for (let i = 3 * n - 1; i >= 3; i--) pos[i] -= pos[i - 3];
  o += sizes[0];
  const nrm = new Int8Array(buf, o, 3 * n);
  for (let i = 0; i < 3 * n; i++) nrm[i] = Math.round(T.MathUtils.clamp(a.normal.array[i], -1, 1) * 127);
  for (let i = 3 * n - 1; i >= 3; i--) nrm[i] -= nrm[i - 3];
  o += sizes[1];
  const uv = new Int16Array(buf, o, 2 * n);
  for (let i = 0; i < 2 * n; i++) uv[i] = Math.round(a.uv.array[i] / uvStep);
  for (let i = 2 * n - 1; i >= 2; i--) uv[i] -= uv[i - 2];
  o += sizes[2];
  for (const [name, at] of [["color", 3], ["skin", 4]]) {
    const out = new Uint8Array(buf, o, 3 * n);
    for (let i = 0; i < 3 * n; i++) out[i] = Math.round(T.MathUtils.clamp(a[name].array[i], 0, 1) * 255);
    o += sizes[at];
  }
  const si = new Uint8Array(buf, o, 4 * n);
  si.set(a.skinIndex.array);
  o += sizes[5];
  const sw = new Uint8Array(buf, o, 4 * n);
  for (let i = 0; i < n; i++) {
    let sum = 0,
      top = 0;
    for (let k = 0; k < 4; k++) {
      const w = Math.round(a.skinWeight.array[4 * i + k] * 255);
      sw[4 * i + k] = w;
      sum += w;
      if (w > sw[4 * i + top]) top = k;
    }
    sw[4 * i + top] += 255 - sum;
  }
  o += sizes[6];
  const idx = big ? new Uint32Array(buf, o, m) : new Uint16Array(buf, o, m);
  let high = 0;
  for (let i = 0; i < m; i++) {
    const v = geometry.index.array[i];
    idx[i] = high - v;
    if (v === high) high++;
  }
  return new Uint8Array(buf);
}
function decodeTyrannosaurGeometry(buf, boneCount, base = 0) {
  const dv = new DataView(buf, base);
  const magic = String.fromCharCode(...new Uint8Array(buf, base, 4));
  if (magic !== "DIN1") throw new Error("not a dino mesh");
  const version = dv.getUint32(4, true);
  if (version !== BAKE_VERSION) throw new Error(`stale dino mesh v${version}, builder v${BAKE_VERSION}`);
  if (dv.getUint32(8, true) !== boneCount) throw new Error("dino mesh bone count differs");
  const n = dv.getUint32(12, true),
    m = dv.getUint32(16, true);
  const min = [0, 1, 2].map((i) => dv.getFloat32(20 + 4 * i, true)),
    step = [0, 1, 2].map((i) => dv.getFloat32(32 + 4 * i, true)),
    uvStep = dv.getFloat32(44, true);
  const sizes = [6 * n, 3 * n, 4 * n, 3 * n, 3 * n, 4 * n, 4 * n].map(align4);
  let o = base + 64;
  const pos = new Uint16Array(buf, o, 3 * n).slice(),
    P = new Float32Array(3 * n);
  for (let i = 3; i < 3 * n; i++) pos[i] += pos[i - 3];
  for (let i = 0; i < 3 * n; i++) P[i] = min[i % 3] + pos[i] * step[i % 3];
  o += sizes[0];
  const nrm = new Int8Array(buf, o, 3 * n).slice(),
    N = new Float32Array(3 * n);
  for (let i = 3; i < 3 * n; i++) nrm[i] += nrm[i - 3];
  for (let i = 0; i < n; i++) {
    const x = nrm[3 * i] / 127,
      y = nrm[3 * i + 1] / 127,
      z = nrm[3 * i + 2] / 127,
      h = Math.hypot(x, y, z),
      l = h === 0 ? 1 : h;
    N[3 * i] = x / l;
    N[3 * i + 1] = y / l;
    N[3 * i + 2] = z / l;
  }
  o += sizes[1];
  const uv = new Int16Array(buf, o, 2 * n).slice(),
    U = new Float32Array(2 * n);
  for (let i = 2; i < 2 * n; i++) uv[i] += uv[i - 2];
  for (let i = 0; i < 2 * n; i++) U[i] = uv[i] * uvStep;
  o += sizes[2];
  const unit = (at, count) => {
    const src = new Uint8Array(buf, o, count),
      out = new Float32Array(count);
    for (let i = 0; i < count; i++) out[i] = src[i] / 255;
    o += sizes[at];
    return out;
  };
  const color = unit(3, 3 * n),
    skin = unit(4, 3 * n);
  const si = new Uint16Array(new Uint8Array(buf, o, 4 * n));
  o += sizes[5];
  const sw = unit(6, 4 * n);
  const index = n > 65535 ? new Uint32Array(buf, o, m).slice() : new Uint16Array(buf, o, m).slice();
  for (let i = 0, high = 0; i < m; i++) {
    const v = (index[i] = high - index[i]);
    if (v === high) high++;
  }
  const end = o + align4(m * (n > 65535 ? 4 : 2));
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.BufferAttribute(P, 3));
  geo.setAttribute("normal", new T.BufferAttribute(N, 3));
  geo.setAttribute("uv", new T.BufferAttribute(U, 2));
  geo.setAttribute("color", new T.BufferAttribute(color, 3));
  geo.setAttribute("skin", new T.BufferAttribute(skin, 3));
  geo.setAttribute("skinIndex", new T.BufferAttribute(si, 4));
  geo.setAttribute("skinWeight", new T.BufferAttribute(sw, 4));
  geo.setIndex(new T.BufferAttribute(index, 1));
  geo.computeBoundingSphere();
  return { geometry: geo, end };
}
// The shadow proxy only needs where its vertices are and how they bend.
function shadowOnly(geo) {
  for (const name of ["normal", "uv", "color", "skin"]) geo.deleteAttribute(name);
  return geo;
}
async function loadBaked(url, boneCount) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  let buf = await response.arrayBuffer();
  const bytes = buf.byteLength;
  const head = new Uint8Array(buf, 0, 2);
  // The file is gzipped by the bake; a server may already have unpacked it.
  if (head[0] === 0x1f && head[1] === 0x8b) {
    if (typeof DecompressionStream === "undefined") throw new Error("no DecompressionStream");
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
    buf = await new Response(stream).arrayBuffer();
  }
  const t = performance.now();
  // Two blocks: the visible mesh, then the low-detail shadow proxy.
  const main = decodeTyrannosaurGeometry(buf, boneCount, 0);
  const shadow = decodeTyrannosaurGeometry(buf, boneCount, main.end);
  return {
    geometry: main.geometry,
    shadow: shadowOnly(shadow.geometry),
    bytes,
    decodeMs: Math.round(performance.now() - t),
  };
}

const C = (hex) => new T.Color(hex);
const PAL = {
  dorsal: C(0x23271a),
  flank: C(0x4c4d2e),
  band: C(0x1b1f13),
  ventral: C(0xb4a07a),
  throat: C(0xb79a7c),
  shank: C(0x3b3a2c),
  pad: C(0x6d6452),
  lip: C(0x6e5248),
  gum: C(0xa65a54),
  palate: C(0x6f3431),
  tongue: C(0x99504b),
  claw: C(0x2a2520),
  clawTip: C(0x6b6052),
  enamel: C(0xe0d2ac),
  root: C(0xa08758),
  iris: C(0xc08a2c),
  pupil: C(0x0b0b08),
  throatDark: C(0x2a1513),
};
const TOOTH_TIP = C(0xf3ead2),
  IRIS_GOLD = C(0xf2b13c);
const tmp = new T.Color();

export function makeTyrannosaur({ procedural = false } = {}) {
  // ---------------------------------------------------------------- skeleton
  const bones = [],
    bindPos = [];
  function bone(parent, x, y, z) {
    const b = new T.Bone(),
      p = new T.Vector3(x, y, z);
    if (parent) {
      b.position.copy(p).sub(bindPos[bones.indexOf(parent)]);
      parent.add(b);
    } else b.position.copy(p);
    bones.push(b);
    bindPos.push(p);
    return b;
  }
  const id = (b) => bones.indexOf(b);
  const pelvis = bone(null, 0, 5.4, -1.2);
  const chest = bone(pelvis, 0, 5.25, 0.8);
  const neck1 = bone(chest, 0, 5.3, 2.6);
  const neck2 = bone(neck1, 0, 5.85, 3.4);
  const head = bone(neck2, 0, 6.5, 4.0);
  const jaw = bone(head, 0, 5.92, 4.1);
  const tail = [];
  [
    [5.45, -2.0],
    [5.35, -4.0],
    [5.2, -6.2],
    [5.0, -8.4],
    [4.85, -10.5],
    [4.77, -12.4],
  ].forEach(([y, z], i) => tail.push(bone(i ? tail[i - 1] : pelvis, 0, y, z)));

  // Leg joints per side: hip, knee, ankle, toe pivots and the pad centre that
  // touches the ground.
  const legJoint = (s) => ({
    H: new T.Vector3(1.15 * s, 4.7, -1.2),
    K: new T.Vector3(1.35 * s, 2.75, -0.35),
    A: new T.Vector3(1.4 * s, 1.05, -1.75),
    Tj: new T.Vector3(1.42 * s, 0.25, -0.65),
    C: new T.Vector3(1.42 * s, 0, -0.4),
  });
  // Toe rays: digit II (inner), III and IV (outer). Each toe has a base bone
  // at the ball of the foot and a distal bone for the last two phalanges.
  const toeRay = (s, i) => {
    const dir = new T.Vector3(s * i * 0.42, 0, 1).normalize();
    const base = new T.Vector3(s * (1.42 + i * 0.13), 0.24, -0.62 - Math.abs(i) * 0.08);
    return { dir, base, len: i === 0 ? 1.12 : 0.88 };
  };
  const legs = [-1, 1].map((s) => {
    const j = legJoint(s);
    const thigh = bone(pelvis, j.H.x, j.H.y, j.H.z);
    const shin = bone(thigh, j.K.x, j.K.y, j.K.z);
    const foot = bone(shin, j.A.x, j.A.y, j.A.z);
    const toes = [-1, 0, 1].map((i) =>
      bone(foot, s * (1.42 + i * 0.16), 0.25, -0.65 - Math.abs(i) * 0.08),
    );
    const rays = [-1, 0, 1].map((i) => toeRay(s, i));
    const tips = rays.map((r, k) => {
      const p = r.base.clone().addScaledVector(r.dir, r.len * 0.52);
      p.y = 0.15;
      return bone(toes[k], p.x, p.y, p.z);
    });
    return {
      s,
      ...j,
      thigh,
      shin,
      foot,
      toes,
      tips,
      rays,
      L1: j.K.distanceTo(j.H),
      L2: j.A.distanceTo(j.K),
      thighDir: j.K.clone().sub(j.H).normalize(),
      shinDir: j.A.clone().sub(j.K).normalize(),
      hipOffset: j.H.clone().sub(bindPos[0]),
      // Pad centre relative to the toe pivot and the ankle relative to the toe pivot.
      padFromToe: j.C.clone().sub(j.Tj),
      ankleFromToe: j.A.clone().sub(j.Tj),
      padFromAnkle: j.C.clone().sub(j.A),
    };
  });
  const arms = [-1, 1].map((s) => {
    const upper = bone(chest, 0.95 * s, 4.45, 2.1);
    const fore = bone(upper, 1.12 * s, 3.78, 2.32);
    return { s, upper, fore };
  });
  // Eyes and upper eyelids. Each upper lid has a bone at the eye's centre
  // (added after every other bone, so earlier indices stay as they were);
  // turning it about the eye's side axis closes the lid over the globe.
  const EYE_R = 0.145;
  // How far the upper lid turns to close: from its open rim to just past the lower one.
  const LID_SHUT = 0.42 + 0.5 + 0.04;
  const eyes = [-1, 1].map((s) => {
    // Forward-facing, as in the adult animal, so both eyes look ahead; set
    // back into the head along the gaze, so only the slit between the lids
    // reaches the skin.
    const gaze = new T.Vector3(s * 0.5, 0.06, 0.86).normalize();
    const c = new T.Vector3(s * 0.81, 6.97, 4.86).addScaledVector(gaze, -0.05);
    const side = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), gaze).normalize();
    const up = new T.Vector3().crossVectors(gaze, side).normalize();
    // Closing turns the lid's front edge down: pick the turn's sign.
    const test = gaze.clone().applyAxisAngle(side, 0.1);
    const closeAxis = test.y < gaze.y ? side.clone() : side.clone().negate();
    return { s, c, gaze, side, up, closeAxis, lid: null };
  });
  for (const e of eyes) e.lid = bone(head, e.c.x, e.c.y, e.c.z);
  // The upper lip's lower edge rides on its own bone, which lifts it off
  // the teeth in a roar (after the lid bones, so earlier indices hold).
  const lip = bone(head, 0, 6.0, 5.6);
  const lipRest = lip.position.clone();

  // ----------------------------------------------------------- skin weights
  function blend(out, a, b, t) {
    // t = 0 -> all a, 1 -> all b, smooth.
    const w = t * t * (3 - 2 * t);
    if (w < 1) out.push([a, 1 - w]);
    if (w > 0) out.push([b, w]);
    return out;
  }
  // Weights along a chain of points; segment k belongs to bones[k].
  function chain(points, ids, radius) {
    const ab = new T.Vector3(),
      ap = new T.Vector3();
    return (p) => {
      let best = Infinity,
        k = 0,
        u = 0;
      for (let i = 0; i < ids.length; i++) {
        ab.subVectors(points[i + 1], points[i]);
        ap.subVectors(p, points[i]);
        const t = T.MathUtils.clamp(ap.dot(ab) / ab.lengthSq(), 0, 1);
        const d = ap.addScaledVector(ab, -t).lengthSq();
        if (d < best) [best, k, u] = [d, i, t];
      }
      const len = points[k + 1].distanceTo(points[k]),
        r = radius[k] ?? radius;
      const fromStart = u * len,
        toEnd = (1 - u) * len;
      if (k > 0 && fromStart < r)
        return blend([], ids[k - 1], ids[k], 0.5 + (0.5 * fromStart) / r);
      if (k < ids.length - 1 && toEnd < r)
        return blend([], ids[k + 1], ids[k], 0.5 + (0.5 * toEnd) / r);
      return [[ids[k], 1]];
    };
  }
  // The trunk blends by position along the spine only, so the belly follows
  // the same bone as the back above it.
  const spineZ = [-14.5, -12.4, -10.5, -8.4, -6.2, -4.0, -2.0, 0.8, 2.6, 3.4, 4.0, 7.6];
  const spineIds = [
    ...tail.map(id).reverse(),
    id(pelvis),
    id(chest),
    id(neck1),
    id(neck2),
    id(head),
  ];
  const trunk = (p) => {
    let k = 0;
    while (k < spineIds.length - 1 && p.z > spineZ[k + 1]) k++;
    const z0 = spineZ[k],
      z1 = spineZ[k + 1];
    const r = Math.min(
      0.9,
      0.45 * (z1 - z0),
      0.45 * ((spineZ[k + 2] ?? Infinity) - z1),
    );
    const r0 = Math.min(0.9, 0.45 * (z1 - z0), 0.45 * (z0 - (spineZ[k - 1] ?? -Infinity)));
    if (k > 0 && p.z - z0 < r0)
      return blend([], spineIds[k - 1], spineIds[k], 0.5 + (0.5 * (p.z - z0)) / r0);
    if (k < spineIds.length - 1 && z1 - p.z < r)
      return blend([], spineIds[k + 1], spineIds[k], 0.5 + (0.5 * (z1 - p.z)) / r);
    return [[spineIds[k], 1]];
  };
  const rigid = (b) => () => [[id(b), 1]];
  const legWeightFns = legs.map((leg) => {
    const legChain = chain(
      [leg.H, leg.K, leg.A, leg.Tj],
      [id(leg.thigh), id(leg.shin), id(leg.foot)],
      [0.55, 0.5, 0.3],
    );
    // The top of the thigh is sewn into the flank, so it partly follows the pelvis.
    return (p) => {
      const list = legChain(p),
        h = smooth(p.y, leg.H.y - 0.1, leg.H.y + 1.0) * 0.75;
      if (h <= 0) return list;
      list.forEach((pair) => (pair[1] *= 1 - h));
      list.push([id(pelvis), h]);
      return list;
    };
  });

  // The procedural builder. In the browser the baked copy in
  // public/models/dino.bin is used instead; this runs only when that is
  // missing or stale, and in tools/bake-dino.mjs.
  // coarse: the shadow proxy, the same fields sampled about 3x coarser,
  // positions and skin weights only, no teeth, eyes, dewclaws or stub finger.
  function buildGeometry({ coarse = false } = {}) {
    const hBody = coarse ? 0.32 : 0.135,
      hHead = coarse ? 0.3 : 0.085;
    // Shadow proxy parts skip the charts: positions and weights only.
    const chartAxis = (...args) => (coarse ? null : makeAxis(...args));
    const plain = (mesh, weights) => {
      const { pos, nrm, tris } = mesh;
      const out = { pos, nrm, uv: [], color: [], skin: [], si: [], sw: [], index: tris };
      const p = new T.Vector3();
      for (let v = 0; v < pos.length / 3; v++) {
        out.uv.push(0, 0);
        out.color.push(0, 0, 0);
        out.skin.push(0, 0, 0);
        pushWeights(out, weights(p.fromArray(pos, 3 * v)));
      }
      return toGeometry(out);
    };
    // ------------------------------------------------------------ body field
    const body = new Field();
    const gTrunk = body.group(0);
    const gLeg = [body.group(0.55), body.group(0.55)];
    // Trunk sections [y, z, half width, height above, depth below]: a deep tail
    // that is taller than wide, the hips, a barrel ribcage and a thick S neck.
    const sections = [
      // The field stops short of the tip; a fine swept tube finishes it
      // (see "Tail tip"), since the mesh resolution cannot draw a point.
      [4.79, -12.3, 0.06, 0.08, 0.09],
      [4.84, -11.7, 0.13, 0.19, 0.22],
      [4.96, -10.1, 0.24, 0.36, 0.42],
      [5.09, -8.3, 0.37, 0.56, 0.66],
      [5.21, -6.4, 0.55, 0.78, 0.94],
      // Muscular tail root, then the deep pelvis and a ribcage that hangs
      // well below the hips, and a short, thick neck rising in an S.
      [5.36, -4.6, 0.8, 0.98, 1.3],
      [5.46, -2.9, 1.06, 1.1, 1.58],
      [5.5, -1.4, 1.24, 1.1, 1.82],
      [5.36, 0.1, 1.5, 1.1, 2.3],
      [5.24, 1.4, 1.42, 1.04, 2.08],
      [5.2, 2.45, 1.1, 1.0, 1.46],
      [5.68, 3.2, 0.94, 0.88, 1.04],
      [6.16, 3.8, 0.9, 0.78, 0.88],
      [6.44, 4.32, 0.74, 0.54, 0.68],
    ];
    const spineCurve = new T.CatmullRomCurve3(sections.map(([y, z]) => new T.Vector3(0, y, z)));
    const radiusCurve = new T.CatmullRomCurve3(sections.map(([, , a, b, c]) => new T.Vector3(a, b, c)));
    {
      const N = 30;
      for (let i = 0; i < N; i++) {
        const a = spineCurve.getPoint(i / N),
          b = spineCurve.getPoint((i + 1) / N);
        const ra = radiusCurve.getPoint(i / N),
          rb = radiusCurve.getPoint((i + 1) / N);
        body.seg(gTrunk, a.toArray(), b.toArray(), ra.toArray(), rb.toArray());
      }
    }
    for (const s of [-1, 1]) {
      const S = (x, y, z) => [s * x, y, z];
      // Caudofemoralis: the tail's big leg retractor, swelling into the thigh.
      body.seg(gTrunk, S(0.42, 4.95, -4.8), S(0.92, 4.55, -1.9), [0.5, 0.55, 0.6], [0.55, 0.62, 0.62], { k: 0.45 });
      // The pelvis: the long iliac blade shows over each thigh.
      body.ell(gTrunk, S(0.5, 6.5, -1.5), [0.34, 0.32, 1.3], { k: 0.5, pitch: 0.05 });
      // Pectoral girdle and the shoulder the arm hangs from.
      body.ell(gTrunk, S(0.72, 4.75, 1.95), [0.42, 0.55, 0.5], { k: 0.4, pitch: 0.3 });
      // Deltoid and pectoral mass running out over the top of the arm, so the
      // limb grows out of the chest in one muscle instead of a peg in a hole.
      body.seg(gTrunk, S(0.62, 4.95, 1.85), S(0.92, 4.5, 2.08), [0.4, 0.42, 0.4], [0.25, 0.27, 0.27], { k: 0.5 });
      body.ell(gTrunk, S(0.55, 4.55, 2.25), [0.38, 0.42, 0.34], { k: 0.5, pitch: 0.2 });
      // The top of the upper arm leaves the shoulder in the same skin, and
      // ends inside the arm tube that carries on from there (see the arms
      // below): a field limb any thinner meshes in coarse facets and takes
      // the trunk's stretched texture.
      body.seg(gTrunk, S(0.98, 4.5, 2.1), S(1.06, 4.22, 2.2), [0.2, 0.22, 0.23], [0.15, 0.163, 0.168], { k: 0.3 });
      const g = gLeg[(s + 1) / 2];
      // Thigh: a long, laterally flattened muscle mass along the femur.
      body.seg(g, S(1.04, 5.25, -1.45), S(1.3, 3.15, -0.52), [0.8, 1.08, 1.2], [0.52, 0.58, 0.62], { k: 0.2 });
      // The thigh's full muscle mass, deep fore and aft, so the leg reads
      // massive in profile rather than as a drumstick.
      body.ell(g, S(1.14, 4.35, -0.95), [0.62, 1.05, 1.0], { k: 0.45, pitch: -0.35 });
      // Front of the thigh (iliotibialis) and the bulge over the hip.
      body.ell(g, S(1.12, 4.55, -0.6), [0.55, 0.9, 0.62], { k: 0.4, pitch: -0.35 });
      body.ell(g, S(1.0, 5.0, -1.25), [0.7, 0.8, 1.15], { k: 0.4, pitch: -0.4 });
      // Knee, shank and the calf behind it, tapering into the ankle tendon.
      body.seg(g, S(1.3, 3.15, -0.52), S(1.36, 2.72, -0.38), [0.5, 0.52, 0.55], [0.42, 0.44, 0.46], { k: 0.15 });
      body.seg(g, S(1.36, 2.72, -0.38), S(1.4, 1.2, -1.6), [0.38, 0.4, 0.46], [0.2, 0.2, 0.22], { k: 0.15 });
      body.ell(g, S(1.38, 2.25, -0.86), [0.32, 0.6, 0.36], { k: 0.3, pitch: 0.75 });
      body.ell(g, S(1.4, 1.06, -1.74), [0.25, 0.24, 0.27], { k: 0.15 });
    }
    // Neck muscles bunch behind the skull over the top of the S.
    body.ell(gTrunk, [0, 6.9, 3.55], [0.72, 0.42, 0.75], { k: 0.5, pitch: -0.5 });
    // The back of the skull, a little inside the skull's own surface: the neck
    // skin flows up into it, so nape and head meet in a shallow fillet.
    body.ell(gTrunk, [0, 6.8, 4.3], [0.84, 0.46, 0.5], { k: 0.5 });
    // PLAYER-20 NECK: a thick dorsal nape (the big neck extensors) rising
    // from the shoulders into the back of the skull, and filling under its
    // flared rear rim on each side, so the back line runs on into the head
    // without a saddle, trench or ledge whichever way the head moves.
    body.seg(gTrunk, [0, 6.3, 2.5], [0, 7.08, 3.95], [0.62, 0.26, 0.5], [0.78, 0.34, 0.5], { k: 0.55 });
    for (const s of [-1, 1]) body.seg(gTrunk, [s * 0.42, 6.55, 3.0], [s * 0.6, 6.92, 4.05], [0.34, 0.3, 0.45], [0.36, 0.34, 0.45], { k: 0.45 });
    for (const s of [-1, 1]) body.ell(gTrunk, [s * 0.74, 6.6, 4.25], [0.28, 0.38, 0.44], { k: 0.3 });
    // Ribs ripple the flanks of the chest.
    body.displace = (x, y, z) => {
      const ax = Math.abs(x);
      if (z < -1.4 || z > 2.2 || ax < 0.7 || y < 3.7 || y > 6.2) return 0;
      const mask = smooth(z, -1.4, -0.6) * (1 - smooth(z, 1.4, 2.2)) * smooth(y, 3.7, 4.5) * (1 - smooth(y, 5.6, 6.2));
      const phase = (z + 0.38 * (5.8 - y)) / 0.52;
      return 0.035 * mask * (0.5 + 0.5 * Math.cos(2 * Math.PI * phase));
    };
    body.ready();

    // ------------------------------------------------------------ skull field
    const skull = new Field();
    const gSkull = skull.group(0),
      gCarve = skull.group(0.1, true);
    const lipY = 6.0;
    // The upper lip line seen from above: a U, wide at the cheeks and blunt
    // at the front. arch(z, inset) is its half width, `inset` inside the
    // outer lip; the teeth and the lower jaw are all placed from it, so the
    // upper lip always hangs outside the upper teeth, and they outside the
    // lower jaw and its teeth.
    const ARCH = [
      [4.4, 0.82],
      [5.0, 0.71],
      [5.5, 0.61],
      [6.0, 0.52],
      [6.3, 0.45],
    ];
    const ARCH_FRONT = 0.44; // front half-length of the U beyond z = 6.3
    const arch = (z, inset = 0) => {
      if (z <= 6.3) {
        let k = 0;
        while (k < ARCH.length - 2 && z > ARCH[k + 1][0]) k++;
        const [z0, w0] = ARCH[k],
          [z1, w1] = ARCH[k + 1];
        return lerp(w0, w1, (z - z0) / (z1 - z0)) - inset;
      }
      const a = ARCH[ARCH.length - 1][1] - inset,
        b = ARCH_FRONT - inset,
        t = (z - 6.3) / b;
      return t >= 1 ? 0 : a * Math.sqrt(1 - t * t);
    };
    // An adult tyrannosaur skull: a broad, deep cranium behind the eyes, and a
    // tall, blunt muzzle, U-shaped from above, about half the rear width.
    skull.seg(gSkull, [0, 6.86, 4.1], [0, 6.84, 4.72], [0.98, 0.56, 0.74], [0.96, 0.62, 0.84], { box: 0.25 });
    skull.seg(gSkull, [0, 6.8, 4.72], [0, 6.52, 6.42], [0.66, 0.64, 0.8], [0.41, 0.5, 0.52], { k: 0.2, box: 0.55 });
    // Blunt rounded end of the muzzle.
    skull.ell(gSkull, [0, 6.46, 6.48], [0.41, 0.48, 0.38], { k: 0.15 });
    // Low rugose nasal ridge along the top of the snout.
    skull.seg(gSkull, [0, 7.3, 5.05], [0, 6.96, 6.3], [0.2, 0.1, 0.12], [0.15, 0.08, 0.1], { k: 0.25 });
    for (const s of [-1, 1]) {
      const S = (x, y, z) => [s * x, y, z];
      // Jaw-closing muscles bulge behind the eye, over a flared cheek corner.
      skull.ell(gSkull, S(0.84, 6.62, 4.2), [0.34, 0.46, 0.52], { k: 0.25 });
      skull.ell(gSkull, S(1.04, 6.16, 4.18), [0.2, 0.24, 0.24], { k: 0.2 });
      // Bony brow over the eye: the postorbital boss behind, the lacrimal
      // horn in front, joined by a ridge that shades the eye from above.
      skull.ell(gSkull, S(0.88, 7.2, 4.44), [0.22, 0.18, 0.24], { k: 0.12 });
      skull.ell(gSkull, S(0.56, 7.33, 5.02), [0.17, 0.14, 0.28], { k: 0.12, pitch: 0.18, yaw: s * 0.12 });
      skull.seg(gSkull, S(0.9, 7.15, 4.5), S(0.62, 7.22, 4.98), [0.12, 0.08, 0.05], [0.1, 0.08, 0.05], { k: 0.1 });
      // Cheek (jugal) bar under the eye, and the muscle plane in front of it.
      skull.seg(gSkull, S(1.02, 6.32, 4.12), S(0.72, 6.22, 5.4), [0.17, 0.14, 0.14], [0.11, 0.1, 0.1], { k: 0.15 });
      // A fillet of skin under the cheek bar, down to the lip: no overhang,
      // so no crease (and no pinched texture) just above the mouth corner.
      skull.seg(gSkull, S(0.94, 6.08, 4.35), S(0.73, 6.1, 5.3), [0.13, 0.15, 0.12], [0.08, 0.1, 0.08], { k: 0.18 });
      // The eye's mound of skin, just outside the lids, opened by an almond
      // slit along the line of gaze: the lids sit inside it, flush with the
      // brow and cheek, and a closed eye reads as a recessed fold.
      {
        const e = eyes[(s + 1) / 2];
        const yaw = Math.atan2(e.gaze.x, e.gaze.z),
          pitch = -Math.asin(e.gaze.y);
        skull.ell(gSkull, e.c.toArray(), [0.25, 0.23, 0.215], { k: 0.2, yaw, pitch });
        skull.ell(gCarve, e.c.clone().addScaledVector(e.gaze, 0.17).toArray(), [0.21, 0.085, 0.12], { yaw, pitch });
      }
      // Sockets: a recessed nostril in its fossa, and the shallow antorbital hollow.
      // Both sized above the head's mesh step (0.085), so they are real
      // recesses that shade, not a dark painted dot.
      // A raised fleshy rim round each nostril (PLAYER-19), then its socket.
      skull.ell(gSkull, S(0.34, 6.77, 6.34), [0.15, 0.11, 0.25], { k: 0.08, yaw: s * 0.3 });
      skull.ell(gCarve, S(0.31, 6.75, 6.38), [0.13, 0.09, 0.22], { yaw: s * 0.3 });
      skull.ell(gCarve, S(0.28, 6.74, 6.5), [0.085, 0.065, 0.13], { yaw: s * 0.3 });
      skull.ell(gCarve, S(0.74, 6.72, 5.45), [0.1, 0.17, 0.36], { pitch: 0.12 });
    }
    // Scaly upper lip: a wall of skin hanging along the arch outside the
    // upper teeth, down to LIP_LOW, over the outside of the lower jaw. A
    // closed mouth shows only the tips of the longest teeth below it.
    const LIP_LOW = 5.85;
    const gLip = skull.group(0.14);
    {
      const N = 18,
        zEnd = 6.3 + ARCH_FRONT;
      for (let i = 0; i <= N; i++) {
        // Even steps along the U from the cheek round to the front.
        const t = i / N,
          z = lerp(4.5, zEnd - 0.02, Math.sin((t * Math.PI) / 2) ** 0.8);
        const x = arch(z) - 0.065,
          dz = 0.01,
          slope = (arch(z + dz) - arch(z - dz)) / (2 * dz);
        // Turns the ellipsoid's long axis along the U (right side; mirrored below).
        const yaw = Math.atan2(slope, 1);
        const top = 6.26,
          c = (top + LIP_LOW) / 2;
        for (const s of x > 0.02 ? [-1, 1] : [1])
          skull.ell(gLip, [s * x, c, z], [0.075, (top - LIP_LOW) / 2, 0.16], { k: 0.08, yaw: s * yaw });
      }
      // Front of the U, closing the two walls across the midline.
      skull.ell(gLip, [0, (6.26 + LIP_LOW) / 2, zEnd - 0.07], [0.2, (6.26 - LIP_LOW) / 2, 0.075], { k: 0.08 });
    }
    // Palate: fills the roof of the mouth between the lips, flat at lipY,
    // so lower teeth that rise above the lip line end inside it.
    {
      const zs = [4.4, 5.0, 5.6, 6.1, 6.45, 6.62];
      for (let i = 0; i < zs.length - 1; i++) {
        const a = zs[i],
          b = zs[i + 1];
        skull.seg(
          gLip,
          [0, lipY + 0.2, a],
          [0, lipY + 0.2, b],
          [arch(a, 0.08), 0.2, 0.2],
          [Math.max(0.1, arch(b, 0.08)), 0.2, 0.2],
          { k: 0.1, box: 0.7 },
        );
      }
    }
    // Rugose bone over the snout and brows.
    skull.displace = (x, y, z) => {
      const top = smooth(y, 6.9, 7.2) * smooth(z, 4.6, 5.0) * (1 - smooth(z, 6.2, 6.6));
      return top * 0.022 * noise3(x * 9, y * 9, z * 9);
    };
    skull.ready();

    const mandible = new Field();
    const gJaw = mandible.group(0);
    // Deep behind, where the closing muscles attach, tapering to a blunt
    // U-shaped chin. Two layers follow the upper arch: the deep bony body,
    // nearly as wide as the upper lip but below the upper teeth's tips, and
    // a narrower gum and lip on top that fits inside the upper teeth.
    {
      // Stations along the jaw. Its lower edge runs nearly straight, deepest
      // at the back and rising a little to the chin; the whole jaw stays
      // about 0.15 inside the upper lip, and the chin sits well behind the
      // snout's tip, so a closed mouth tucks the jaw under the upper lip.
      const zs = [3.85, 4.6, 5.3, 5.95, 6.22];
      const bottom = [4.98, 4.97, 5.08, 5.22, 5.36];
      const CY = 5.42;
      for (let i = 0; i < zs.length - 1; i++) {
        const a = zs[i],
          b = zs[i + 1];
        const wa = i === 0 ? 0.6 : arch(a, 0.17),
          wb = arch(b, 0.17);
        // Square in section (near-vertical sides, a flat underside), so head-on
        // the jaw reads as a trough under the snout, not a round ball.
        mandible.seg(gJaw, [0, CY, a], [0, CY, b], [wa, 0.22, CY - bottom[i]], [wb, 0.22, CY - bottom[i + 1]], { k: 0.1, box: 0.9 });
        const ga = i === 0 ? 0.5 : arch(a, 0.28),
          gb = arch(b, 0.28);
        mandible.seg(gJaw, [0, 5.72, a + 0.15], [0, 5.72, b], [ga, 0.15, 0.2], [gb, 0.15, 0.2], { k: 0.12, box: 0.4 });
      }
      // The blunt U of the chin: no rounder than the snout's tip, behind it.
      mandible.seg(gJaw, [0, 5.5, 6.08], [0, 5.5, 6.24], [arch(6.08, 0.17), 0.22, 0.16], [arch(6.24, 0.17), 0.22, 0.15], { k: 0.12, box: 0.6 });
      mandible.ell(gJaw, [0, 5.73, 6.28], [arch(6.28, 0.28), 0.14, 0.22], { k: 0.12 });
    }
    for (const s of [-1, 1]) {
      const S = (x, y, z) => [s * x, y, z];
      // The jaw joint and the closing muscles' attachment, tucked under the cheek.
      mandible.ell(gJaw, S(0.56, 5.6, 4.25), [0.22, 0.26, 0.44], { k: 0.2 });
    }
    mandible.ready();

    // -------------------------------------------------------------- geometry
    const parts = [];
    const eyeC = eyes.map((e) => e.c);

    const skullAxis = chartAxis(
      // The axis bends down through the snout and leaves it through the
      // palate, behind the front of the lip: the rings wrap the whole muzzle
      // evenly and their pole, where scale rows converge, stays hidden in the mouth.
      [[0, 6.78, 3.55], [0, 6.78, 4.6], [0, 6.55, 5.85], [0, 6.32, 6.4], [0, 6.1, 6.55]],
      () => [0, 1, 0],
      (x, y, z) => skull.at(x, y, z, skull.allList),
      0.12,
      0.8,
      30,
    );
    // The lip band gets its own chart: u runs along the U of the lip (0 at
    // the front, negative on the left), v down its outer face and on under
    // the lip's edge. The skull's rings would pinch here, where their axis
    // leaves the head, so the muzzle's front and the lip line would show
    // scale rows converging to a point. The chart border runs along the
    // crease above the lip, like the change to a lip's own scale rows.
    const lipLine = [];
    {
      const N = 60,
        zEnd = 6.3 + ARCH_FRONT;
      for (let i = 0; i <= N; i++) {
        const t = i / N,
          z = lerp(zEnd, 4.3, 1 - Math.cos((t * Math.PI) / 2));
        lipLine.push([arch(z), z]);
      }
      let L = 0;
      lipLine[0].push(0);
      for (let i = 1; i <= N; i++) {
        L += Math.hypot(lipLine[i][0] - lipLine[i - 1][0], lipLine[i][1] - lipLine[i - 1][1]);
        lipLine[i].push(L);
      }
    }
    // Nearest point of the lip line: arc length along it and how far the
    // point lies inside it (in the horizontal plane).
    const onLip = (x, z) => {
      const ax = Math.abs(x);
      let best = Infinity,
        L = 0,
        inside = 0;
      for (let i = 0; i < lipLine.length - 1; i++) {
        const [x0, z0, l0] = lipLine[i],
          [x1, z1, l1] = lipLine[i + 1];
        const dx = x1 - x0,
          dz = z1 - z0,
          len2 = dx * dx + dz * dz;
        const t = Math.min(1, Math.max(0, ((ax - x0) * dx + (z - z0) * dz) / len2));
        const px = x0 + t * dx,
          pz = z0 + t * dz,
          d = (ax - px) ** 2 + (z - pz) ** 2;
        if (d < best) {
          best = d;
          L = lerp(l0, l1, t);
          // Inward normal of the line (toward the midline and back).
          const nl = Math.sqrt(len2);
          inside = ((ax - px) * dz - (z - pz) * dx) / nl;
        }
      }
      return { L: Math.sign(x) * L, inside };
    };
    const lipChart = {
      offset: 0,
      map(x, y, z) {
        const { L, inside } = onLip(x, z);
        // Unfolded round the lip: down its outer face, in under its edge,
        // then up its inner face, so v keeps growing on the way (a plain -y
        // turns back on the inner face and smears the scales there).
        const inner = smooth(inside, 0, 0.08);
        return {
          u: L,
          v: -(y - LIP_LOW) * (1 - 2 * inner) + Math.max(0, inside) * 0.9,
          a: Math.PI * 0.6 * (x < 0 ? -1 : 1),
          P: 1e6,
          s: 1,
          radius: Math.max(0.2, arch(z)),
        };
      },
    };
    const inLipBand = (p) => {
      if (p.y > 6.13 || p.z < 4.55) return false;
      const { inside } = onLip(p.x, p.z);
      return inside > -0.12 && inside < 0.22;
    };
    // The lip wall's lower edge follows the lip bone; the palate does not.
    const skullWeights = (p) => {
      const base = trunk(p);
      if (p.y > 6.24 || p.z < 4.5) return base;
      const { inside } = onLip(p.x, p.z);
      const f = smooth(p.y, 6.24, 5.98) * smooth(inside, 0.22, 0.12) * smooth(p.z, 4.5, 5.0);
      return f > 0 ? mixWeights(base, [[id(lip), 1]], f) : base;
    };
    const headLook = (p, n, q) => {
      const color = new T.Color();
      // Dorsal by the surface's own facing as well as the ring angle, so the
      // front of the snout keeps small scales and flank colour.
      const up = 0.45 * Math.cos(q.a) + 0.55 * n.y;
      const blot = fbm(p.x * 1.2, p.y * 1.2, p.z * 1.2);
      color.copy(PAL.ventral).lerp(PAL.flank, Math.max(smooth(p.y, 5.95, 6.35), smooth(n.y, -0.6, 0.1) * 0.6));
      color.lerp(PAL.dorsal, smooth(up, 0.2, 0.85) * 0.85);
      // Dark mask through the eye, rugose pale-tipped brows.
      const eye = Math.min(...eyeC.map((c) => c.distanceTo(p)));
      color.lerp(PAL.band, (1 - smooth(eye, 0.18, 0.42)) * 0.6);
      // Lips, gums and palate around the mouth.
      let gloss = 0;
      // A darker scaly lip edge; gums and palate only inside the lips.
      // The upper lip's edge: a pale scaly band above a thin dark rim right
      // at its bottom, so the line of the mouth reads even from the front,
      // where both jaws face the same light.
      const lipBand = 1 - smooth(p.y, LIP_LOW + 0.06, LIP_LOW + 0.2);
      color.lerp(PAL.ventral, lipBand * 0.45);
      const lip = 1 - smooth(p.y, LIP_LOW + 0.01, LIP_LOW + 0.06);
      color.lerp(PAL.lip, lip * 0.85);
      const mouth = Math.abs(p.x) < arch(p.z, 0.13) && p.z > 4.3;
      if (mouth && n.y < -0.35 && p.y < lipY + 0.06) {
        const inner = smooth(-n.y, 0.35, 0.8);
        color.lerp(PAL.gum, inner);
        // Palate inside the tooth rows.
        const edge = Math.abs(p.x) / Math.max(0.2, q.radius);
        color.lerp(PAL.palate, inner * (1 - smooth(edge, 0.55, 0.85)));
        gloss = inner * 0.4;
      }
      const nostril = Math.min(...[-1, 1].map((s) => Math.hypot(p.x - s * 0.28, p.y - 6.73, (p.z - 6.48) * 0.5)));
      color.lerp(PAL.pupil, (1 - smooth(nostril, 0.04, 0.12)) * 0.75);
      color.multiplyScalar(1 + 0.1 * blot);
      // Plain scales where the skull meets the neck skin, so the two surfaces match.
      // Big scutes only behind the eyes, where the skull meets the neck's
      // scute rows; the snout and nose keep the fine scales.
      const dorsal = smooth(up, 0.45, 0.85) * smooth(p.z, 4.75, 4.2);
      const fold = smooth(p.z, 4.4, 3.9) * (1 - dorsal) * 0.5;
      return { color: color.toArray(), skin: [gloss, dorsal, fold] };
    };
    // Body: trunk chart along the spine (seam under the belly), one chart per
    // leg along hip-knee-ankle (seam on the inner side).
    const t0 = performance.now();
    // PLAYER-20 NECK: the top reaches past the nape muscles (to ~7.33), so the
    // neck closes over the top instead of ending in an open hole the skull
    // only hid while the head sat still.
    const bodyMesh = surfaceNets(body, [-2.4, 0.45, -13.3], [2.4, 7.7, 5.0], hBody);
    const trunkDist = (x, y, z) => body.groupAt(gTrunk, x, y, z);
    const trunkAxis = chartAxis(
      sections.map(([y, z]) => [0, y, z]),
      () => [0, 1, 0],
      trunkDist,
    );
    const legAxes = legs.map((leg, k) =>
      chartAxis(
        [
          [leg.H.x * 0.85, 5.3, -1.4],
          [leg.H.x * 1.05, 4.2, -0.95],
          leg.K.toArray(),
          [leg.s * 1.39, 1.9, -1.0],
          leg.A.toArray(),
        ],
        () => [leg.s, 0, 0],
        (x, y, z) => body.groupAt(gLeg[k], x, y, z),
        0.18,
        0.8,
      ),
    );
    // Leg or trunk, smoothly: which group's surface is nearer. Memoised for
    // the repeated calls on one vertex.
    const memo = { x: NaN, y: 0, z: 0, k: 0, w: 0 };
    const membership = (p) => {
      if (p.x === memo.x && p.y === memo.y && p.z === memo.z) return memo;
      const dt = trunkDist(p.x, p.y, p.z);
      const k = p.x < 0 ? 0 : 1;
      const dl = body.groupAt(gLeg[k], p.x, p.y, p.z);
      return Object.assign(memo, { x: p.x, y: p.y, z: p.z, k, w: smooth(dt - dl, -0.3, 0.3) });
    };
    // The shoulder's skin follows the upper arm part of the way, so the arm
    // grows out of it smoothly instead of sliding against a fixed chest.
    const shoulder = arms.map((arm) => ({
      a: new T.Vector3(arm.s * 0.6, 4.88, 1.9),
      b: bindPos[id(arm.fore)].clone(),
      bone: id(arm.upper),
    }));
    const shoulderPull = (p) => {
      const sh = shoulder[p.x < 0 ? 0 : 1];
      const ab = tmpV.subVectors(sh.b, sh.a),
        t = T.MathUtils.clamp(tmpW.subVectors(p, sh.a).dot(ab) / ab.lengthSq(), 0, 1);
      const d = tmpW.copy(sh.a).addScaledVector(ab, t).distanceTo(p);
      return { bone: sh.bone, f: (1 - smooth(d, 0.3, 0.5)) * smooth(t, 0.08, 0.55) };
    };
    const tmpV = new T.Vector3(),
      tmpW = new T.Vector3();
    const bodyWeights = (p) => {
      const { k, w } = membership(p);
      let list = mixWeights(trunk(p), legWeightFns[k](p), w);
      // PLAYER-20 NECK: the top of the nape, under the skull's rear rim,
      // partly rides with the head, so the rim does not press a hard crease
      // into it when the head lifts (running, roaring) or drop off it when
      // the head dips: the skin stretches over the whole nape instead.
      const nape = smooth(p.z, 2.9, 3.85) * smooth(p.y, 6.45, 6.95) * 0.55;
      if (nape > 0) list = mixWeights(list, [[id(head), 1]], nape);
      if (Math.abs(p.x) < 0.4 || p.y < 3.6 || p.y > 5.4 || p.z < 1.2 || p.z > 2.8) return list;
      const { bone, f } = shoulderPull(p);
      return mixWeights(list, [[bone, 1]], f);
    };
    // Colour and skin regions are computed for the trunk and for the leg and
    // mixed by membership, so they stay continuous across the chart border.
    const tailN = { y: 0 };
    const trunkLook = (p, n, q) => {
      const color = new T.Color();
      const blot = fbm(p.x * 0.55, p.y * 0.55, p.z * 0.55);
      const up = 0.55 * Math.cos(q.a) + 0.45 * n.y;
      color.copy(PAL.ventral).lerp(PAL.flank, smooth(up, -0.55, -0.05));
      color.lerp(PAL.dorsal, smooth(up, 0.25, 0.9) * 0.85);
      // Throat and chest stay pale and a little warmer.
      if (p.z > 1.5) color.lerp(PAL.throat, smooth(-up, 0.3, 0.8) * smooth(p.z, 1.5, 2.6) * 0.7);
      // Irregular dark bands across the back and down the flanks.
      const band = Math.sin((2 * Math.PI * q.v) / 1.35 + 1.8 * blot + 0.6 * Math.sin(q.v * 0.37));
      const tailFade = smooth(p.z, -12.5, -10.5);
      color.lerp(PAL.band, smooth(band, 0.25, 0.7) * smooth(up, -0.3, 0.4) * 0.6 * tailFade);
      color.multiplyScalar(1 + 0.12 * blot);
      // Scutes along the back; soft folds on the sides and underside of the neck.
      const dorsal = 1 - smooth(Math.abs(q.u), 0.4, 0.75);
      const fold = smooth(p.z, 2.3, 2.9) * (1 - smooth(p.z, 4.1, 4.5)) * smooth(-up, -0.2, 0.4);
      return { color, dorsal, fold };
    };
    const legLook = (p, n, q, leg) => {
      const color = new T.Color();
      const blot = fbm(p.x * 0.55, p.y * 0.55, p.z * 0.55);
      const out = n.x * leg.s;
      const up = 0.5 * n.y + 0.5 * out;
      color.copy(PAL.ventral).lerp(PAL.flank, smooth(up, -0.55, -0.05));
      color.lerp(PAL.dorsal, smooth(n.y, 0.4, 0.95) * 0.5);
      const band = Math.sin((2 * Math.PI * q.v) / 1.1 + 2.0 * blot);
      color.lerp(PAL.band, smooth(band, 0.4, 0.8) * smooth(p.y, 2.6, 4.0) * smooth(out, -0.3, 0.3) * 0.45);
      color.lerp(PAL.shank, (1 - smooth(p.y, 1.5, 2.7)) * 0.85);
      color.multiplyScalar(1 + 0.12 * blot);
      const fold = Math.max(
        1 - smooth(p.distanceTo(leg.K), 0.35, 0.75),
        1 - smooth(p.distanceTo(leg.A), 0.2, 0.45),
      );
      // Bird-like scutes down the front of the shank.
      const dorsal = (1 - smooth(p.y, 1.4, 2.2)) * smooth(n.z, -0.2, 0.5) * 0.7;
      return { color, dorsal, fold };
    };
    const bodyLook = (p, n, q, chart) => {
      const { k, w } = membership(p);
      const t = trunkLook(p, n, chart === 0 ? q : trunkAxis.map(p.x, p.y, p.z));
      if (w > 0.002) {
        const l = legLook(p, n, chart > 0 ? q : legAxes[k].map(p.x, p.y, p.z), legs[k]);
        t.color.lerp(l.color, w);
        t.dorsal = lerp(t.dorsal, l.dorsal, w);
        t.fold = lerp(t.fold, l.fold, w);
      }
      // A crease where the thigh meets the flank.
      let fold = Math.max(t.fold, (1 - Math.abs(2 * w - 1)) * 0.7);
      // Toward the head the neck skin takes the head's colours and scales.
      const toHead = smooth(p.z, 3.4, 4.1) * smooth(p.y, 5.6, 6.2);
      if (toHead > 0) {
        const h = headLook(p, n, skullAxis.map(p.x, p.y, p.z));
        t.color.lerp(tmp.fromArray(h.color), toHead);
        t.dorsal = lerp(t.dorsal, h.skin[1], toHead);
        fold = lerp(fold, h.skin[2], toHead);
      }
      return { color: t.color.toArray(), skin: [0, t.dorsal, Math.min(1, fold)] };
    };
    parts.push(
      coarse ? plain(bodyMesh, bodyWeights) : unwrap(
        bodyMesh,
        [trunkAxis, ...legAxes],
        (p) => {
          const m = membership(p);
          return m.w > 0.5 ? 1 + m.k : 0;
        },
        bodyLook,
        bodyWeights,
      ),
    );
    const tBody = performance.now();

    // Skull and lower jaw, each rigid on its bone.
    const skullMesh = surfaceNets(skull, [-1.5, 5.6, 3.0], [1.5, 7.8, 7.4], hHead);
    // Same weights as the neck skin around it, so the join never opens.
    parts.push(coarse ? plain(skullMesh, trunk) : unwrap(skullMesh, [skullAxis, lipChart], (p) => (inLipBand(p) ? 1 : 0), headLook, skullWeights));
    const jawMesh = surfaceNets(mandible, [-1.1, 4.8, 3.3], [1.1, 6.3, 7.0], hHead);
    const jawAxis = chartAxis(
      // Bends up at the chin, so the pole sits on the gum inside the lips.
      [[0, 5.6, 3.7], [0, 5.58, 5.0], [0, 5.6, 5.85], [0, 5.68, 6.15], [0, 5.82, 6.28]],
      () => [0, -1, 0],
      (x, y, z) => mandible.at(x, y, z, mandible.allList),
      0.12,
      0.8,
    );
    const jawLook = (p, n, q) => {
      const color = new T.Color();
      const down = Math.cos(q.a);
      // The head's side colour down the jaw's sides and over the front of the
      // chin, as on the upper jaw, so seen from the front the jaw belongs to
      // the head; pale only along the underside, fading into the pale throat
      // it runs back into. Neither a pale ball nor a dark lump.
      // By how much the surface faces down only, whichever way it faces
      // across: a facet turned back toward the joint must not flash pale.
      const side = smooth(n.y, -0.8, -0.25);
      color.copy(PAL.ventral).lerp(PAL.flank, Math.max(side * 0.8, smooth(p.y, 5.55, 5.85) * 0.6));
      // Lower lip: a darker band along the top, not round the jaw joint.
      // Lower lip: darker toward its top, where it tucks under the upper lip,
      // so the mouth line has a shadowed side below it as well.
      color.lerp(PAL.lip, (1 - smooth(5.88 - p.y, 0.02, 0.12)) * 0.75 * smooth(p.z, 4.6, 4.9));
      let gloss = 0;
      if (n.y > 0.4 && p.y > 5.8 && Math.abs(p.x) < arch(p.z, 0.3)) {
        const inner = smooth(n.y, 0.4, 0.8);
        color.lerp(PAL.gum, inner);
        const edge = Math.abs(p.x) / Math.max(0.2, q.radius);
        color.lerp(PAL.tongue, inner * (1 - smooth(edge, 0.5, 0.8)));
        gloss = inner * 0.45;
      }
      color.multiplyScalar(1 + 0.1 * fbm(p.x * 1.2, p.y * 1.2, p.z * 1.2));
      return { color: color.toArray(), skin: [gloss, 0, smooth(p.z, 4.6, 4.0) * 0.6] };
    };
    parts.push(coarse ? plain(jawMesh, rigid(jaw)) : unwrap(jawMesh, [jawAxis], () => 0, jawLook, rigid(jaw)));
    const tHead = performance.now();

    // ------------------------------------------------- tubes, teeth and eyes
    // A tube through cross sections [x, y, z, halfWidth, halfHeightUp,
    // halfHeightDown]. `look(p, ny, t, u)` gives [color, skin].
    const tmpSnap = new T.Vector3(),
      tmpW2 = new T.Vector3();
    function tube(sections, { sides = 16, rows = 4, weights, look, small = false, snap = null, uvFrom = null }) {
      if (coarse) {
        if (small) return;
        sides = Math.max(5, Math.round(sides / 2.5));
        rows = Math.max(1, Math.round(rows / 2));
      }
      const path = new T.CatmullRomCurve3(sections.map(([x, y, z]) => new T.Vector3(x, y, z)));
      const radii = new T.CatmullRomCurve3(
        sections.map(([, , , rx, ru, rd]) => new T.Vector3(rx, ru, rd ?? ru)),
      );
      const count = (sections.length - 1) * rows,
        stride = sides + 1;
      const out = { pos: [], nrm: [], uv: [], color: [], skin: [], si: [], sw: [], index: [] };
      const center = new T.Vector3(),
        last = new T.Vector3(),
        tangent = new T.Vector3(),
        up = new T.Vector3(),
        right = new T.Vector3(),
        r = new T.Vector3(),
        p = new T.Vector3();
      let along = 0;
      const radial = new T.Vector3(),
        ts = [],
        host = [];
      for (let j = 0; j <= count; j++) {
        const t = j / count;
        path.getPoint(t, center);
        radii.getPoint(t, r);
        if (j) along += center.distanceTo(last);
        last.copy(center);
        path.getTangent(t, tangent);
        right.set(1, 0, 0).addScaledVector(tangent, -tangent.x);
        if (right.lengthSq() < 1e-4) right.set(0, 0, 1).addScaledVector(tangent, -tangent.z);
        right.normalize();
        up.crossVectors(tangent, right).normalize();
        const rx = Math.max(0.004, r.x),
          ru = Math.max(0.004, r.y),
          rd = Math.max(0.004, r.z);
        const around = Math.PI * (rx + 0.5 * (ru + rd));
        for (let i = 0; i <= sides; i++) {
          // Start at the underside so the texture seam hides there.
          const a = -Math.PI / 2 + (2 * Math.PI * (i % sides)) / sides;
          const c = Math.cos(a),
            s = Math.sin(a);
          const ry = s > 0 ? ru : rd;
          p.copy(center).addScaledVector(right, c * rx).addScaledVector(up, s * ry);
          if (snap && t < snap.until && snap.dist(center.x, center.y, center.z) < 0) {
            // Near its start the tube lies just under the surface of the field
            // it grows from, then eases to its own section.
            const dir = tmpSnap.subVectors(p, center),
              own = dir.length();
            dir.divideScalar(own);
            // March out to the first crossing (a ray deep into the chest
            // finds none and keeps its own radius).
            let lo = 0,
              hi = 0;
            const cap = own * 1.6;
            for (let r = 0.02; r <= cap; r += 0.02) {
              if (snap.dist(center.x + dir.x * r, center.y + dir.y * r, center.z + dir.z * r) > 0) {
                hi = r;
                break;
              }
              lo = r;
            }
            if (hi) {
              for (let b = 0; b < 12; b++) {
                const m = (lo + hi) / 2;
                if (snap.dist(center.x + dir.x * m, center.y + dir.y * m, center.z + dir.z * m) > 0) hi = m;
                else lo = m;
              }
              // The open first ring sinks well inside, out of sight.
              const under = lerp(0.7 * lo, lo - snap.inset, smooth(t, 0, 0.3 * snap.until));
              p.copy(center).addScaledVector(dir, lerp(Math.min(under, own), own, smooth(t, 0.3 * snap.until, snap.until)));
            }
          }
          out.pos.push(p.x, p.y, p.z);
          out.uv.push((i / sides) * around, along);
          if (uvFrom) {
            ts.push(t);
            host.push(...(t < uvFrom.to ? uvFrom.map(p) : [0, 0]));
          }
          const ny = right.y * c + up.y * s;
          radial.copy(right).multiplyScalar(c).addScaledVector(up, s).normalize();
          const [color, skin] = look(p, ny, t, i / sides, radial);
          out.color.push(...color);
          out.skin.push(...skin);
          pushWeights(out, weights(p));
          if (j < count && i < sides) {
            const q = j * stride + i;
            out.index.push(q, q + 1, q + 1 + stride, q, q + 1 + stride, q + stride);
          }
        }
      }
      if (uvFrom) {
        // Near its root the tube takes the texture coordinates of the surface
        // it grows from, so the scales run on across the join unbroken; it
        // eases into its own coordinates further out, shifted to meet the
        // host's on average where the two blend.
        const mid = (uvFrom.from + uvFrom.to) / 2;
        let du = 0,
          dv = 0,
          n = 0,
          best = Infinity;
        for (const t of ts) best = Math.min(best, Math.abs(t - mid));
        ts.forEach((t, k) => {
          if (Math.abs(Math.abs(t - mid) - best) > 1e-6) return;
          du += host[2 * k] - out.uv[2 * k];
          dv += host[2 * k + 1] - out.uv[2 * k + 1];
          n++;
        });
        du /= n;
        dv /= n;
        ts.forEach((t, k) => {
          const w = smooth(t, uvFrom.from, uvFrom.to);
          out.uv[2 * k] = lerp(host[2 * k], out.uv[2 * k] + du, w);
          out.uv[2 * k + 1] = lerp(host[2 * k + 1], out.uv[2 * k + 1] + dv, w);
        });
      }
      const geo = toGeometry(out);
      geo.computeVertexNormals();
      // Weld the normals across the seam column.
      const normals = geo.attributes.normal;
      for (let row = 0; row <= count; row++) {
        const a = row * stride,
          b = a + sides;
        up.fromBufferAttribute(normals, a).add(right.fromBufferAttribute(normals, b)).normalize();
        normals.setXYZ(a, up.x, up.y, up.z);
        normals.setXYZ(b, up.x, up.y, up.z);
      }
      parts.push(geo);
    }
    const hide = (base, under = PAL.pad) => (p, ny) => [
      tmp.copy(under).lerp(base, smooth(ny, -0.6, 0.1)).multiplyScalar(1 + 0.12 * noise3(p.x * 7, p.y * 7, p.z * 7)).toArray(),
      [0, smooth(ny, 0.2, 0.8) * 0.8, 0],
    ];
    const keratin = (from) => (p, ny, t) => [
      tmp.copy(PAL.claw).lerp(PAL.clawTip, smooth(t, from, 1) * 0.8).toArray(),
      [0.32, 0, 0],
    ];

    // Tail tip: from inside the thinning field tail out to a fine point,
    // coloured like the trunk at the same place.
    tube(
      // Swept tip to base (+z), like the toes, so the frame's up is +y.
      [
        [0, 4.69, -13.7, 0.004, 0.004, 0.004],
        [0, 4.71, -13.4, 0.022, 0.029, 0.032],
        [0, 4.74, -13.0, 0.045, 0.06, 0.068],
        [0, 4.78, -12.5, 0.072, 0.098, 0.11],
        [0, 4.82, -12.0, 0.1, 0.14, 0.16],
        [0, 4.86, -11.5, 0.13, 0.18, 0.21],
      ],
      {
        sides: 16,
        rows: 4,
        weights: trunk,
        look: (p, ny, t, u) => {
          const a = 2 * Math.PI * (u - 0.5),
            r = 0.004 + 0.15 * t;
          tailN.y = ny;
          const l = trunkLook(p, tailN, { a, u: a * r, v: p.z + 12.3 });
          return [l.color.toArray(), [0, l.dorsal, l.fold]];
        },
      },
    );

    // Feet: metatarsus, three weight-bearing toes with knuckle pads and claws,
    // and a dewclaw high on the inner side.
    for (const leg of legs) {
      const s = leg.s,
        S = (x, y, z, ...r) => [s * x, y, z, ...r];
      const footW = rigid(leg.foot);
      const metaW = chain([leg.K, leg.A, leg.Tj, leg.C], [id(leg.shin), id(leg.foot), id(leg.foot)], [0.3, 0.25, 0.2]);
      tube(
        [
          S(1.4, 1.26, -1.9, 0.21, 0.21, 0.22),
          // Skin folds bunched behind the ankle where the foot flexes.
          S(1.4, 1.17, -1.83, 0.235, 0.22, 0.27),
          S(1.4, 1.1, -1.77, 0.215, 0.215, 0.235),
          S(1.4, 1.03, -1.7, 0.235, 0.225, 0.27),
          S(1.4, 0.95, -1.6, 0.21, 0.205, 0.225),
          S(1.41, 0.7, -1.25, 0.2, 0.19, 0.2),
          S(1.42, 0.42, -0.88, 0.24, 0.2, 0.2),
          S(1.42, 0.26, -0.62, 0.32, 0.18, 0.2),
        ],
        { sides: 20, rows: 4, weights: metaW, look: hide(PAL.shank) },
      );
      leg.rays.forEach((ray, k) => {
        const i = k - 1,
          L = ray.len;
        const at = (l, y, rx, ru, rd) => {
          const p = ray.base.clone().addScaledVector(ray.dir, l * L);
          return [p.x, y, p.z, rx, ru, rd];
        };
        const toeW = chain(
          [
            ray.base.clone().addScaledVector(ray.dir, -0.3),
            leg.toes[k].position.clone().add(bindPos[id(leg.foot)]),
            bindPos[id(leg.tips[k])],
            ray.base.clone().addScaledVector(ray.dir, L * 1.1),
          ],
          [id(leg.foot), id(leg.toes[k]), id(leg.tips[k])],
          [0.12, 0.1, 0.1],
        );
        const w = i === 0 ? 1 : 0.9;
        tube(
          // Each joint swells into a fleshy pad that spreads on the ground
          // (rd, the radius below, is the widest), the knuckles narrower.
          [
            at(-0.12, 0.3, 0.21 * w, 0.17, 0.19),
            at(0.1, 0.2, 0.175 * w, 0.12, 0.175),
            at(0.24, 0.15, 0.13 * w, 0.1, 0.12),
            at(0.38, 0.155, 0.16 * w, 0.115, 0.155),
            at(0.52, 0.13, 0.115 * w, 0.09, 0.105),
            at(0.64, 0.13, 0.135 * w, 0.1, 0.13),
            at(0.75, 0.12, 0.095 * w, 0.085, 0.09),
            at(0.84, 0.13, 0.085 * w, 0.085, 0.08),
          ],
          { sides: 12, rows: 3, weights: toeW, look: hide(PAL.shank) },
        );
        // Claw: laterally flattened, curving down to a point on the ground.
        tube(
          [
            // Deep at the base and narrow side to side, hooking down to a
            // fine tip that just meets the ground.
            at(0.8, 0.14, 0.07 * w, 0.1, 0.075),
            at(0.88, 0.145, 0.06 * w, 0.09, 0.065),
            at(0.96, 0.12, 0.045 * w, 0.065, 0.048),
            at(1.03, 0.075, 0.03 * w, 0.04, 0.03),
            at(1.08, 0.03, 0.014 * w, 0.017, 0.013),
            at(1.1, 0.006, 0.003, 0.003, 0.003),
          ],
          { sides: 10, rows: 3, weights: toeW, look: keratin(0.3) },
        );
      });
      // Dewclaw (digit I): small, off the ground, on the inner back of the foot.
      tube(
        [
          S(1.34, 0.62, -1.08, 0.08, 0.08, 0.08),
          S(1.24, 0.5, -1.0, 0.065, 0.065, 0.065),
          S(1.17, 0.42, -0.9, 0.05, 0.05, 0.05),
        ],
        { sides: 10, rows: 2, weights: footW, look: hide(PAL.shank), small: true },
      );
      tube(
        [
          S(1.18, 0.43, -0.92, 0.04, 0.045, 0.04),
          S(1.13, 0.37, -0.84, 0.03, 0.033, 0.028),
          S(1.11, 0.3, -0.82, 0.004, 0.004, 0.004),
        ],
        { sides: 8, rows: 2, weights: footW, look: keratin(0.2), small: true },
      );
    }

    // Small arms: shoulder, biceps, elbow, forearm, a two-fingered hand with a
    // vestigial third, palms facing in.
    for (const arm of arms) {
      const s = arm.s,
        S = (x, y, z, ...r) => [s * x, y, z, ...r];
      const armChain = chain(
        [
          new T.Vector3(s * 0.62, 4.85, 1.9),
          bindPos[id(arm.upper)],
          bindPos[id(arm.fore)],
          new T.Vector3(s * 1.08, 3.6, 3.05),
        ],
        [id(chest), id(arm.upper), id(arm.fore)],
        [0.22, 0.16, 0.15],
      );
      // 0 at the shoulder, 1 a third of the way down the upper arm.
      const rootA = new T.Vector3(s * 0.75, 4.7, 2.0),
        rootB = bindPos[id(arm.fore)];
      const armRoot = (p) => {
        const ab = tmpSnap.subVectors(rootB, rootA);
        return smooth(tmpW2.subVectors(p, rootA).dot(ab) / ab.lengthSq(), 0.15, 0.4);
      };
      // The whole arm takes the body's colour where it leaves the shoulder,
      // with only the body's blotch noise on top: no colour step anywhere
      // along it, however foreshortened the forearm is.
      const root = new T.Vector3(s * 1.02, 4.32, 2.16);
      const rootLook = coarse ? null : (tailN.y = -0.2, trunkLook(root, tailN, trunkAxis.map(root.x, root.y, root.z)));
      const armLook = (p, ny, t, u, n) => {
        if (coarse) return hide(PAL.flank, PAL.ventral)(p, ny);
        // Only along its length does the shade change: the top of the arm a
        // little toward the flank colour, as the body is above it.
        const c = new T.Color().copy(rootLook.color).lerp(PAL.flank, 0.35 * smooth(ny, -0.1, 0.9));
        c.multiplyScalar(0.94 + 0.1 * fbm(p.x * 1.2, p.y * 1.2, p.z * 1.2));
        let dorsal = rootLook.dorsal,
          fold = rootLook.fold;
        // Where it leaves the shoulder, exactly the body's own colour and
        // skin at that point, so the join shows no change of shade.
        const host = n ? 1 - smooth(t, 0.1, 0.32) : 0;
        if (host > 0) {
          const b = bodyLook(p, n, trunkAxis.map(p.x, p.y, p.z), 0);
          c.lerp(new T.Color().fromArray(b.color), host);
          dorsal = lerp(dorsal, b.skin[1], host);
          fold = lerp(fold, b.skin[2], host);
        }
        return [c.toArray(), [0, dorsal, fold]];
      };
      tube(
        [
          // From inside the deltoid. Its first rows lie just under the
          // shoulder's own surface (see snap), so the arm grows out of it as
          // one skin; then the upper arm, the elbow and the forearm in one
          // tube with its own even texture.
          S(0.74, 4.7, 2.0, 0.17, 0.19, 0.19),
          S(0.95, 4.42, 2.13, 0.165, 0.18, 0.185),
          S(1.05, 4.17, 2.2, 0.16, 0.175, 0.18),
          S(1.1, 3.94, 2.28, 0.14, 0.155, 0.162),
          S(1.11, 3.82, 2.31, 0.127, 0.142, 0.15),
          S(1.13, 3.72, 2.58, 0.12, 0.13, 0.12),
          S(1.11, 3.66, 2.86, 0.088, 0.098, 0.084),
          // The palm: flattened, no wider than the wrist, then narrowing and
          // closing inside the two digit bases, so it runs into them with no
          // ledge or flat end.
          S(1.1, 3.64, 2.95, 0.092, 0.092, 0.068),
          S(1.09, 3.625, 3.03, 0.08, 0.068, 0.05),
          S(1.09, 3.615, 3.09, 0.05, 0.04, 0.03),
          S(1.09, 3.61, 3.12, 0.012, 0.01, 0.008),
        ],
        {
          sides: 16,
          rows: 4,
          // Near the root, the shoulder's own weights, so the join never opens.
          weights: (p) => mixWeights(bodyWeights(p), armChain(p), armRoot(p)),
          snap: { dist: trunkDist, until: 0.3, inset: 0.03 },
          uvFrom: coarse ? null : {
            map: (p) => {
              const q = trunkAxis.map(p.x, p.y, p.z);
              return [q.u + trunkAxis.offset, q.v];
            },
            from: 0.12,
            to: 0.36,
          },
          // The body's own colour, pattern and scales at every point of the
          // arm, so neither the shoulder nor the elbow nor the wrist shows a
          // break, however foreshortened the forearm is.
          look: armLook,
        },
      );
      for (const f of [-1, 1]) {
        const fx = 1.09 + f * 0.05;
        tube(
          [
            // Rooted well inside the palm, and tapering from its first ring.
            S(fx - f * 0.01, 3.635, 2.93, 0.05, 0.054, 0.046),
            S(fx + f * 0.004, 3.62, 3.04, 0.046, 0.051, 0.044),
            S(fx + f * 0.015, 3.6, 3.12, 0.042, 0.048, 0.042),
            S(fx + f * 0.02, 3.55, 3.22, 0.04, 0.045, 0.04),
          ],
          { sides: 8, rows: 2, weights: armChain, look: armLook },
        );
        tube(
          [
            S(fx + f * 0.02, 3.56, 3.2, 0.03, 0.04, 0.03),
            S(fx + f * 0.022, 3.5, 3.29, 0.024, 0.032, 0.022),
            S(fx + f * 0.022, 3.4, 3.33, 0.012, 0.016, 0.01),
            S(fx + f * 0.02, 3.32, 3.32, 0.003, 0.003, 0.003),
          ],
          { sides: 8, rows: 2, weights: armChain, look: keratin(0.1) },
        );
      }
      tube(
        [S(1.03, 3.62, 2.93, 0.03, 0.03), S(1.0, 3.6, 3.0, 0.004, 0.004)],
        { sides: 6, rows: 2, weights: armChain, look: armLook, small: true },
      );
    }

    if (!coarse) {
      // Teeth: recurved, slightly flattened crowns, sized along the row like a
      // real tyrannosaur's (small premaxillary teeth, the biggest a third of the
      // way back), each a little different in length, lean and colour.
      const crown = new T.LatheGeometry(
        [
          [0.7, -0.22],
          [0.92, -0.1],
          [1, 0.12],
          [0.84, 0.42],
          [0.5, 0.74],
          [0.18, 0.93],
          [0.01, 1],
        ].map(([r, y]) => new T.Vector2(r, y)),
        6,
      );
      {
        const p = crown.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const h = Math.max(0, p.getY(i));
          p.setZ(i, p.getZ(i) - 0.55 * h * h);
        }
      }
      let toothSeed = 1;
      const rnd = () => hash3(toothSeed++, 17, 3);
      function tooth(x, y, z, length, width, upper, bone) {
        const g = crown.clone();
        const lean = (rnd() - 0.5) * 0.16,
          twist = (rnd() - 0.5) * 0.3;
        g.scale(width * 0.62, length, width);
        g.rotateY(twist);
        g.rotateZ(lean);
        if (upper) g.rotateX(Math.PI);
        g.translate(x, y, z);
        const out = { pos: [], nrm: [], uv: [], color: [], skin: [], si: [], sw: [], index: [] };
        const pos = g.attributes.position,
          tone = 0.9 + 0.12 * rnd(),
          // Each tooth its own age: some ivory, some stained toward the root,
          // a worn tip lighter and a little translucent-looking.
          stain = 0.15 + 0.5 * rnd(),
          tip = 0.75 + 0.2 * rnd();
        g.computeVertexNormals();
        for (let i = 0; i < pos.count; i++) {
          const h = Math.abs(pos.getY(i) - y) / length;
          out.pos.push(pos.getX(i), pos.getY(i), pos.getZ(i));
          out.nrm.push(g.attributes.normal.getX(i), g.attributes.normal.getY(i), g.attributes.normal.getZ(i));
          out.uv.push(0, 0);
          const streak = 0.94 + 0.06 * Math.sin(pos.getX(i) * 90 + pos.getZ(i) * 70 + toothSeed);
          tmp.copy(PAL.root).lerp(PAL.enamel, smooth(h, 0.0, 0.45 + 0.3 * stain)).multiplyScalar(tone * streak);
          tmp.lerp(TOOTH_TIP, smooth(h, tip, 1) * 0.6);
          out.color.push(...tmp.toArray());
          out.skin.push(0.65, 0, 0);
          pushWeights(out, [[id(bone), 1]]);
        }
        out.index = Array.from(g.index.array);
        const geo = toGeometry(out);
        geo.setAttribute("normal", g.attributes.normal);
        parts.push(geo);
        g.dispose();
      }
      const upperRow = [
        ...[0.1, 0.11, 0.12, 0.12].map((l, i) => [6.56 - i * 0.075, l, 0.06]),
        ...[0.17, 0.24, 0.29, 0.31, 0.3, 0.27, 0.24, 0.21, 0.18, 0.15, 0.12, 0.1].map((l, i) => [
          6.24 - i * 0.135,
          l,
          0.075 + 0.04 * Math.sin((Math.PI * (i + 1)) / 13),
        ]),
      ];
      const lowerRow = [0.12, 0.17, 0.21, 0.23, 0.22, 0.2, 0.18, 0.16, 0.14, 0.12, 0.1, 0.085, 0.07].map((l, i) => [
        6.26 - i * 0.12,
        l,
        0.065 + 0.03 * Math.sin((Math.PI * (i + 1)) / 14),
      ]);
      for (const s of [-1, 1]) {
        upperRow.forEach(([z, l, w], i) => {
          // One freshly erupting tooth per side reads as a living animal.
          const grow = i === (s > 0 ? 9 : 6) ? 0.45 : 1;
          // Seated just inside the upper lip, which hangs outside the row;
          // the premaxillary teeth follow the blunt front of the U.
          const x = Math.max(0.09, arch(z, 0.1));
          // An odd worn or broken crown, as on a real old animal.
          const worn = i === (s > 0 ? 4 : 11) ? 0.72 : 1;
          tooth(s * x, lipY + 0.04, z, l * grow * worn * (0.9 + 0.2 * rnd()), w, true, head);
        });
        lowerRow.forEach(([z, l, w], i) => {
          const grow = i === (s > 0 ? 4 : 8) ? 0.5 : 1;
          // Inside the upper row: closed, their tips end in the palate.
          const x = Math.max(0.08, arch(z, 0.36));
          tooth(s * x, 5.84, z, l * grow * (0.9 + 0.2 * rnd()), w, false, jaw);
        });
      }
      crown.dispose();

      // Eyes: a wet amber ball with a dark pupil and limbal ring, in its socket.
      for (const e of eyes) {
        // Poles on the line of gaze, so the rings draw a round pupil and iris.
        const g = new T.SphereGeometry(EYE_R, 20, 24);
        g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), e.gaze));
        const out = { pos: [], nrm: [], uv: [], color: [], skin: [], si: [], sw: [], index: [] };
        const pos = g.attributes.position,
          p = new T.Vector3();
        for (let i = 0; i < pos.count; i++) {
          p.fromBufferAttribute(pos, i);
          const a = p.clone().normalize().dot(e.gaze);
          // Round pupil, amber iris with a dark limbal ring, dark sclera.
          // PLAYER-19: radial fibres and flecks in the iris and a hot gold
          // collar round the pupil, so the eye reads alive up close.
          const q = p.clone().normalize(),
            ang = Math.atan2(q.dot(e.up), q.dot(e.side)),
            fibre = 0.82 + 0.18 * Math.sin(ang * 23) * Math.sin(ang * 7 + 1.3) + 0.08 * Math.sin(ang * 41),
            collar = smooth(a, 0.935, 0.955) * (1 - smooth(a, 0.958, 0.964));
          const color = tmp
            .copy(PAL.iris)
            .multiplyScalar((0.62 + 0.45 * smooth(a, 0.84, 0.95)) * fibre)
            .lerp(IRIS_GOLD, collar * 0.8)
            .lerp(PAL.pupil, smooth(a, 0.962, 0.972))
            .lerp(PAL.pupil, smooth(a, 0.83, 0.79) * 0.85);
          out.pos.push(p.x + e.c.x, p.y + e.c.y, p.z + e.c.z);
          out.nrm.push(...p.normalize().toArray());
          out.uv.push(0, 0);
          out.color.push(...color.toArray());
          out.skin.push(1, 0, 0);
          pushWeights(out, [[id(head), 1]]);
        }
        out.index = Array.from(g.index.array);
        parts.push(toGeometry(out));
        g.dispose();
      }
      // Eyelids: thick shells of skin just outside the globe, each a
      // hemisphere whose rim runs through both corners of the eye. Open, the
      // upper rim sits above the pupil and the lower one below the iris;
      // the upper lid's bone turns its rim down to meet the lower one.
      {
        const th = 0.03;
        // Profile around the lid's pole: outer skin, a rounded margin, inner skin.
        const lidShape = (R) => {
          const prof = [];
          for (let i = 0; i <= 7; i++) {
            const f = ((i / 7) * Math.PI) / 2;
            prof.push([R * Math.sin(f), R * Math.cos(f)]);
          }
          for (let i = 1; i < 4; i++) {
            const f = (i / 4) * Math.PI;
            prof.push([R - th / 2 + (th / 2) * Math.cos(f), -(th / 2) * Math.sin(f) * 0.9]);
          }
          for (let i = 0; i <= 3; i++) {
            const f = ((1 - i / 3) * Math.PI) / 2;
            prof.push([(R - th) * Math.sin(f) + 1e-4, (R - th) * Math.cos(f)]);
          }
          return new T.LatheGeometry(
            prof.reverse().map(([r, y]) => new T.Vector2(r, y)),
            20,
          );
        };
        // Elevation of each rim's front above the line of gaze, open.
        const LID_UP = 0.42,
          LID_DOWN = -0.5;
        for (const e of eyes) {
          for (const upper of [true, false]) {
            // The upper lid a little larger, so it closes over the lower one.
            const g = lidShape(EYE_R + (upper ? 0.028 : 0.021));
            // Lathe pole (+y) to the lid's pole: up for the upper lid, down for the lower.
            const basis = upper
              ? new T.Matrix4().makeBasis(e.side, e.up, e.gaze)
              : new T.Matrix4().makeBasis(e.side, e.up.clone().negate(), e.gaze.clone().negate());
            g.applyMatrix4(basis);
            // Tip the rim plane about the side axis to its open elevation.
            const lift = upper ? LID_UP : LID_DOWN;
            g.applyMatrix4(new T.Matrix4().makeRotationAxis(e.closeAxis, -lift));
            g.translate(e.c.x, e.c.y, e.c.z);
            g.computeVertexNormals();
            const out = { pos: [], nrm: [], uv: [], color: [], skin: [], si: [], sw: [], index: [] };
            const pos = g.attributes.position,
              nrm = g.attributes.normal,
              p = new T.Vector3();
            for (let i = 0; i < pos.count; i++) {
              p.fromBufferAttribute(pos, i);
              // Distance from the rim plane: the margin is dark, the lid behind it scaly.
              const d = Math.abs(p.clone().sub(e.c).dot(
                e.up.clone().applyAxisAngle(e.closeAxis, -lift),
              ));
              const color = tmp.copy(PAL.flank).lerp(PAL.band, 0.55).lerp(PAL.lip, (1 - smooth(d, 0.0, 0.03)) * 0.6);
              out.pos.push(p.x, p.y, p.z);
              out.nrm.push(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
              const uv = g.attributes.uv;
              out.uv.push(uv.getX(i) * 0.9, uv.getY(i) * 0.35);
              out.color.push(...color.toArray());
              out.skin.push(0, 0, 0.9);
              pushWeights(out, [[id(upper ? e.lid : head), 1]]);
            }
            out.index = Array.from(g.index.array);
            parts.push(toGeometry(out));
            g.dispose();
          }
        }
      }
      // PLAYER-19 HEAD: the cheek and throat gusset. One closed sleeve of skin
      // from inside the neck to behind the chin, its roof on the head and
      // its floor on the jaw, so it stretches as the mouth opens: behind the
      // mouth corner it is the cheek and throat skin between skull and jaw
      // (nothing to see through at any angle), in front of it the dark, wet
      // lining at the back of the mouth, ending in the dark throat. Closed, it
      // sits inside the skull and jaw.
      {
        // [z, half width, roof y (head), floor y (jaw)]
        const G = [
          [3.45, 0.5, 6.22, 5.05],
          [3.95, 0.76, 6.16, 5.12],
          [4.38, 0.84, 6.08, 5.3],
          [4.62, 0.6, 6.06, 5.44],
          [4.74, 0.34, 6.05, 5.5],
          [4.78, 0.03, 6.02, 5.58],
        ];
        const at = (z) => {
          let k = 0;
          while (k < G.length - 2 && z > G[k + 1][0]) k++;
          const a = G[k],
            b = G[k + 1],
            u = T.MathUtils.clamp((z - a[0]) / (b[0] - a[0]), 0, 1);
          return [lerp(a[2], b[2], u), lerp(a[3], b[3], u)];
        };
        const inner = (z) => smooth(z, 4.35, 4.75);
        tube(
          G.map(([z, w, top, floor]) => [0, (top + floor) / 2, z, w, (top - floor) / 2, (top - floor) / 2]),
          {
            sides: 24,
            rows: 4,
            weights: (p) => {
              const [top, floor] = at(p.z),
                t = smooth(p.y, floor + 0.05, top - 0.05);
              return [
                [id(head), t],
                [id(jaw), 1 - t],
              ];
            },
            look: (p, ny, t) => {
              // Outside: throat and cheek skin, pale below and the flank's
              // colour up the sides; inside: gum-pink walls darkening back
              // into the throat.
              const k = inner(p.z),
                c = tmp.copy(PAL.ventral).lerp(PAL.flank, smooth(ny, -0.2, 0.6) * 0.75);
              const deep = smooth(p.z, 4.6, 4.76),
                wet = new T.Color().copy(PAL.gum).lerp(PAL.palate, 0.55).lerp(PAL.throatDark, deep);
              c.lerp(wet, k);
              // The lining is wet and smooth, no scales; the throat at the
              // back dark and dull, so it never mirrors the sky.
              return [c.toArray(), [k * (0.85 - 0.45 * deep), 0, 0.7 * (1 - k)]];
            },
          },
        );
        // A real tongue in the floor of the mouth, on the jaw: broad and flat
        // with a rounded tip, inside the lower teeth.
        tube(
          [
            [0, 5.86, 4.55, 0.2, 0.05, 0.05],
            [0, 5.91, 5.0, 0.2, 0.07, 0.05],
            [0, 5.92, 5.45, 0.16, 0.06, 0.05],
            [0, 5.91, 5.8, 0.11, 0.05, 0.04],
            [0, 5.89, 5.98, 0.004, 0.004, 0.004],
          ],
          {
            sides: 16,
            rows: 3,
            weights: () => [[id(jaw), 1]],
            look: (p, ny) => {
              const c = tmp.copy(PAL.tongue).multiplyScalar(0.85 + 0.25 * smooth(ny, -0.2, 0.9));
              // A shallow median furrow drawn darker.
              c.lerp(PAL.palate, (1 - smooth(Math.abs(p.x), 0.0, 0.035)) * 0.5 * smooth(ny, 0.5, 0.9));
              return [c.toArray(), [0.7, 0, 0.35]];
            },
          },
        );
        // Gums: a scalloped band of wet pink tissue along each upper and
        // lower tooth row, swelling round every tooth root.
        for (const s of [-1, 1]) {
          const up = [],
            low = [];
          for (let z = 4.55; z <= 6.45; z += 0.0675) {
            const bump = 0.5 + 0.5 * Math.cos((2 * Math.PI * (z - 6.24)) / 0.135);
            up.push([s * Math.max(0.1, arch(z, 0.1)), lipY + 0.035, z, 0.04 + 0.018 * bump, 0.025 + 0.01 * bump, 0.02]);
          }
          for (let z = 4.7; z <= 6.24; z += 0.06) {
            const bump = 0.5 + 0.5 * Math.cos((2 * Math.PI * (z - 6.26)) / 0.12);
            low.push([s * Math.max(0.08, arch(z, 0.36)), 5.85, z, 0.028 + 0.012 * bump, 0.015, 0.018 + 0.006 * bump]);
          }
          const gumLook = (p, ny) => [tmp.copy(PAL.gum).multiplyScalar(0.8 + 0.25 * smooth(ny, -0.6, 0.6)).toArray(), [0.55, 0, 0.3]];
          tube(up, { sides: 8, rows: 1, weights: () => [[id(head), 1]], look: gumLook });
          tube(low, { sides: 8, rows: 1, weights: () => [[id(jaw), 1]], look: gumLook });
        }
      }
      // Throat: a dark curtain at the back of the mouth that stretches with the jaw.
      {
        const g = new T.SphereGeometry(1, 16, 10);
        g.scale(0.58, 0.42, 0.45);
        g.translate(0, 5.92, 4.3);
        const out = { pos: [], nrm: [], uv: [], color: [], skin: [], si: [], sw: [], index: [] };
        const pos = g.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const y = pos.getY(i);
          out.pos.push(pos.getX(i), y, pos.getZ(i));
          out.nrm.push(g.attributes.normal.getX(i), g.attributes.normal.getY(i), g.attributes.normal.getZ(i));
          out.uv.push(0, 0);
          out.color.push(...PAL.throatDark.toArray());
          // Smooth wet lining (no scale creases streaking as it stretches).
          out.skin.push(0.5, 0, 0);
          const t = smooth(y, 5.7, 6.1);
          pushWeights(out, [[id(jaw), 1 - t], [id(head), t]]);
        }
        out.index = Array.from(g.index.array);
        parts.push(toGeometry(out));
        g.dispose();
      }
    }

    const tri = (a, b) => parts.slice(a, b).reduce((sum, p) => sum + p.index.count / 3, 0);
    const partStats = { body: tri(0, 1), skull: tri(1, 2), jaw: tri(2, 3), details: tri(3) };
    const geometry = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    geometry.computeBoundingSphere();
    const tEnd = performance.now();
    return {
      geometry,
      parts: partStats,
      buildMs: { body: Math.round(tBody - t0), head: Math.round(tHead - tBody), rest: Math.round(tEnd - tHead) },
    };
  }


  // -------------------------------------------------------------- material
  // Authored skin layers (see public/materials/CREDITS.txt). UVs are model
  // units, so every layer keeps one texel density over the whole body:
  //  dino-scales: small pebbly scales for flanks, belly and legs (0.5 per tile)
  //  dino-scutes: big dorsal scutes with paired osteoderm rows on the midline
  //               (u = 0 is the spine; 1.6 per tile)
  //  dino-mottle: colour blotches at 6.5 per tile, so the small tiles never
  //               line up into a visible repeat.
  // Each holds normal xy in RG, cavity in B and roughness in A.
  const loader = new T.TextureLoader();
  const layer = (name) => {
    const t = loader.load(`/materials/${name}`);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  };
  const scales = layer("dino-scales.webp"),
    scutes = layer("dino-scutes.webp"),
    mottle = layer("dino-mottle.webp");
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.66,
    // Only to switch on three's tangent frame; the chunk below samples the layers itself.
    normalMap: scales,
  });
  // Regional colour comes from the vertices; the layers add scale-level
  // detail. vSkin: x = wet (eyes, teeth, gums), y = dorsal scutes, z = joint folds.
  material.onBeforeCompile = (shader) => {
    shader.uniforms.tScales = { value: scales };
    shader.uniforms.tScutes = { value: scutes };
    shader.uniforms.tMottle = { value: mottle };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 skin;\nvarying vec3 vSkin;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvSkin = skin;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vSkin;
        uniform sampler2D tScales, tScutes, tMottle;`,
      )
      .replace(
        "#include <map_fragment>",
        `vec2 skinUv = vNormalMapUv;
        vec4 smallScale = texture2D( tScales, skinUv / 0.5 );
        vec4 bigScale = texture2D( tScutes, skinUv / 1.6 );
        vec3 blotch = texture2D( tMottle, skinUv / 6.5 + vec2( 0.31, 0.17 ) ).rgb * 2.0;
        float dry = 1.0 - vSkin.x;
        float scute = vSkin.y;
        // Regional relief: patches and folds carry finer scales, and a broad
        // layer of lumps and wrinkles runs under all of them, so neither the
        // scale size nor its tile repeats evenly over the body.
        float patchMask = smoothstep( 0.42, 0.62, texture2D( tMottle, skinUv / 2.3 + vec2( 0.6, 0.2 ) ).g );
        vec4 fineScale = texture2D( tScales, skinUv / 0.27 + vec2( 0.37, 0.11 ) );
        vec4 macro = texture2D( tScales, skinUv / 3.4 + vec2( 0.13, 0.71 ) );
        smallScale = mix( smallScale, fineScale, clamp( 0.65 * patchMask + 0.6 * vSkin.z, 0.0, 1.0 ) );
        vec4 scaleTex = mix( smallScale, bigScale, scute );
        // Folds: soft creases across the limb or neck axis, smaller scales.
        float creasePhase = skinUv.y * 30.0 + 1.7 * sin( skinUv.x * 4.1 ) + 0.8 * sin( skinUv.y * 7.3 );
        float crease = vSkin.z * dry;
        float cavity = mix( scaleTex.b, 0.62 + 0.25 * sin( creasePhase ), crease * 0.55 );
        cavity *= mix( 1.0, 0.7 + 0.6 * macro.b, 0.7 );
        diffuseColor.rgb *= mix( vec3( 1.0 ), ( 0.5 + 0.8 * cavity ) * blotch, dry );`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `float roughnessFactor = roughness * ( 0.72 + 0.56 * scaleTex.a );
        // Raised scales are dry and dull; the skin between them and the
        // lighter patches keep a faint waxy sheen, never plastic.
        roughnessFactor *= 0.92 + 0.2 * patchMask + 0.12 * ( 1.0 - macro.b );
        roughnessFactor = mix( 0.14, clamp( roughnessFactor, 0.45, 1.0 ), dry );`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `vec2 skinN = ( scaleTex.xy * 2.0 - 1.0 ) * mix( 1.0, 0.45, crease );
        skinN.y -= crease * 0.3 * cos( creasePhase );
        skinN += ( macro.xy * 2.0 - 1.0 ) * 0.42 * ( 1.0 - 0.5 * scute );
        vec3 mapN = normalize( vec3( skinN * dry * 1.6, 1.0 ) );
        normal = normalize( tbn * mapN );
        normal = ( normal == normal ) ? normal : normalize( vNormal );`,
      )
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        // The unperturbed normal: the mapped one can be NaN on tiny triangles.
        float facing = clamp( dot( normalize( vNormal ), normalize( vViewPosition ) ), 0.0, 1.0 );
        float rimLight = ( 1.0 - facing ) * ( 1.0 - facing ) * ( 1.0 - facing ) * dry;
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3( 1.0, 0.45, 0.28 ) * rimLight * 0.3;`,
      );
  };
  material.customProgramCacheKey = () => "tyrannosaur-skin-4";

  // Baked geometry by default (no CPU cost at load); the procedural builder
  // on request or as a fallback. Until the bake arrives the mesh draws
  // nothing (no triangles, so empty bounds); the load is registered with
  // three's DefaultLoadingManager, whose onLoad reveals the arena canvas.
  const build = () => {
    const b = buildGeometry();
    return { ...b, shadow: shadowOnly(buildGeometry({ coarse: true }).geometry) };
  };
  const built = procedural ? build() : null;
  const mesh = new T.SkinnedMesh(built ? built.geometry : emptySkinGeometry(), material);
  // The full mesh receives shadows; a low-detail proxy on the same skeleton
  // casts them, so the shadow pass draws ~5k triangles instead of ~44k.
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  // The pose moves far outside the bind-pose bounds; one mesh is cheap to keep.
  mesh.frustumCulled = false;
  mesh.add(pelvis);
  const shadowMesh = new T.SkinnedMesh(
    built ? built.shadow : emptySkinGeometry(),
    new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
  );
  shadowMesh.castShadow = true;
  shadowMesh.frustumCulled = false;
  shadowMesh.name = "dino-shadow-proxy";
  // Drawn only into shadow maps: an empty draw range makes the colour passes
  // skip the draw call, and the shadow pass restores it.
  shadowMesh.onBeforeRender = (renderer, scene, camera, geometry) => geometry.setDrawRange(0, 0);
  shadowMesh.onBeforeShadow = (renderer, object, camera, shadowCamera, geometry) =>
    geometry.setDrawRange(0, Infinity);
  const g = new T.Group();
  g.add(mesh, shadowMesh);
  g.updateMatrixWorld(true);
  mesh.bind(new T.Skeleton(bones));
  shadowMesh.bind(mesh.skeleton, mesh.bindMatrix);
  g.scale.setScalar(SCALE);
  const setGeometry = (geometry, shadow, source, extra = {}) => {
    for (const [m, geo] of [
      [mesh, geometry],
      [shadowMesh, shadow],
    ]) {
      const old = m.geometry;
      m.geometry = geo;
      // SkinnedMesh caches its bounds; drop the ones taken from the placeholder.
      m.boundingBox = null;
      m.boundingSphere = null;
      if (old !== geo) old.dispose();
    }
    g.userData.stats = {
      triangles: geometry.index.count / 3,
      vertices: geometry.attributes.position.count,
      shadowTriangles: shadow.index.count / 3,
      drawCalls: 1,
      shadowDrawCalls: 1,
      bones: bones.length,
      source,
      ...extra,
    };
  };
  if (built) {
    setGeometry(built.geometry, built.shadow, "procedural", { parts: built.parts, buildMs: built.buildMs });
    g.userData.ready = Promise.resolve(g);
  } else {
    g.userData.stats = { triangles: 0, vertices: 0, drawCalls: 1, bones: bones.length, source: "loading" };
    const url = "/models/dino.bin",
      manager = T.DefaultLoadingManager;
    manager.itemStart(url);
    const t = performance.now();
    g.userData.ready = loadBaked(url, bones.length)
      .then(({ geometry, shadow, bytes, decodeMs }) =>
        setGeometry(geometry, shadow, "baked", { bytes, decodeMs, loadMs: Math.round(performance.now() - t) }),
      )
      .catch((error) => {
        console.warn("dinosaur.js: baked mesh unavailable, building it here.", error);
        const b = build();
        setGeometry(b.geometry, b.shadow, "procedural", { parts: b.parts, buildMs: b.buildMs });
      })
      .then(() => g)
      .finally(() => manager.itemEnd(url));
  }

  // ------------------------------------------------------------ walk state
  // Feet live in world space: a planted foot stays put while the body moves.
  const feet = legs.map((leg) => ({
    side: leg.s,
    x: 0,
    y: 0,
    z: 0,
    sx: 0,
    sy: 0,
    sz: 0,
    swing: false,
    peak: 0,
    p: 0,
    // Swing height the walk asked for, before the arena lifted it.
    walkY: 0,
  }));
  g.userData.feet = feet;
  // Foot contract: footBones[i] is the middle toe bone of leg i (0 = left =
  // model -x, the footIndex of onFootfall), which the pose keeps level;
  // padOffsets[i] is the pad centre that touches the ground, in its space.
  g.userData.footBones = legs.map((leg) => leg.toes[1]);
  g.userData.padOffsets = legs.map((leg) => leg.padFromToe.clone());
  g.userData.footPad = (i, target = new T.Vector3()) =>
    target.copy(g.userData.padOffsets[i]).applyMatrix4(g.userData.footBones[i].matrixWorld);
  if (
    import.meta.env?.DEV &&
    !(
      g.userData.footBones.length === 2 &&
      g.userData.footBones.every((b) => b?.isBone && bones.includes(b)) &&
      g.userData.footBones[0] !== g.userData.footBones[1] &&
      g.userData.padOffsets.every((v) => v?.isVector3 && Number.isFinite(v.lengthSq()))
    )
  )
    console.error("dinosaur.js: invalid foot setup", g.userData.footBones, g.userData.padOffsets);
  // DC52 HAT: the head bone (bind position headBind in model units, its
  // frame the model's axes at bind), for props worn on the skull. The same
  // skeleton drives the baked and the procedural mesh.
  g.userData.headBone = head;
  g.userData.headBind = bindPos[id(head)].clone();
  g.userData.groundAt = null;
  g.userData.lookAt = null;
  // Optional pose input (see the contract at the top); undefined fields are
  // derived from the motion here.
  const input = (g.userData.poseInput = {});
  const given = Number.isFinite;
  let phase = 0,
    amount = 0,
    walk = 0,
    time = 0,
    idleTime = 0,
    lastX,
    lastZ,
    lastYaw = 0,
    yawRate = 0,
    pelvisLift = 0,
    sinkHeld = 0,
    sinkTime = 0,
    leanHeld = new T.Vector3(),
    dip = 0,
    dipV = 0,
    headYaw = 0,
    headPitch = 0,
    roarClock = -1,
    roarCool = 0,
    restWeight = 0,
    // G4: 0 walking .. 1 running at 11 m/s and over; the cycle's stretch; the
    // roll into a turn; the occasional parting of the jaws; the roar's style.
    run = 0,
    gait = 1,
    leanRoll = 0,
    jawClock = 3,
    jawT = 9,
    jawPeak = 0,
    jawCount = 0,
    roarVariant = 0,
    roarLength = 2.3,
    roarSeed = 0,
    roarOutside = false,
    breathPhase = 0,
    introGape = 0,
    velX = 0,
    velZ = 0;
  // Jump, read from the body height the arena sets (g.position.y) and its
  // velocity: crouch and squash bend the knees over planted feet; in the air
  // the legs tuck, then reach for the ground so the toes touch first.
  // pose() runs several times a frame, and the first runs can come before the
  // arena sets this frame's height. So the state is committed once per step
  // (from the previous frame's last pose) and every pose re-derives this
  // frame's values from that committed state and the current height.
  const jump = {
    y: 0, // this frame, latest
    vy: 0,
    air: false,
    airW: 0, // 0 standing .. 1 airborne, smoothed
    tuck: 0,
    push: 0,
    clock: -1,
    dt: 0,
    landedAt: -9,
    lastAir: -9, // when the body was last airborne (impact vs crouch)
    base: { y: 0, vy: 0, air: false, airW: 0, tuck: 0, push: 0 },
  };
  g.userData.jump = jump; // read-only, for QA
  const introLift = [0, 0];
  // Read-only, for QA: the running weight and the lean into the turn.
  const poseState = (g.userData.poseState = { run: 0, lean: 0 });
  const sleepWeight = () => (given(input.sleep) ? T.MathUtils.clamp(input.sleep, 0, 1) : restWeight);
  const ground = (x, z) => {
    const h = g.userData.groundAt?.(x, z);
    return h > 0 ? h : 0;
  };
  // Ground along the three claws of a foot whose pad is at (x, z), sampled
  // at CLAW_AT metres out along each toe (the outer toes splay). With a pad
  // height y it returns the room the claws have, scaled to the claw tip (the
  // curl lowers a point in proportion to its distance from the toe joint);
  // without one, the highest ground under them.
  const CLAW_AT = [0.5, 1, TOE_REACH];
  const clawGround = (x, z, y) => {
    const c = Math.cos(g.rotation.y),
      sn = Math.sin(g.rotation.y);
    let best = y === undefined ? 0 : Infinity;
    for (let k = -1; k <= 1; k++)
      for (const at of CLAW_AT) {
        // The outer toes are longer and splay out about 0.45 m per metre.
        const a = k ? at * 1.1 : at,
          side = k * (0.2 + 0.47 * a),
          h = ground(x + sn * a + c * side, z + c * a - sn * side);
        best = y === undefined ? Math.max(best, h) : Math.min(best, ((y - h) * TOE_REACH) / a);
      }
    return best;
  };
  // Scratch values, so a frame allocates nothing.
  let wx = 0,
    wz = 0;
  function localToWorld(lx, lz) {
    const c = Math.cos(g.rotation.y),
      s = Math.sin(g.rotation.y);
    wx = g.position.x + (lx * c + lz * s) * SCALE;
    wz = g.position.z + (-lx * s + lz * c) * SCALE;
  }
  function landing(i, remaining) {
    // Where the foot will touch down, predicting the body's travel until then.
    localToWorld(
      1.42 * feet[i].side,
      NEUTRAL_Z + (STRIDE * gait / 2) * walk,
    );
    const ahead = remaining * CYCLE * gait * walk;
    wx += Math.sin(g.rotation.y) * ahead;
    wz += Math.cos(g.rotation.y) * ahead;
  }
  function plantAtRest() {
    for (let i = 0; i < 2; i++) {
      const f = feet[i];
      localToWorld(1.42 * f.side, NEUTRAL_Z);
      f.x = wx;
      f.z = wz;
      f.y = ground(wx, wz);
      f.swing = false;
    }
  }
  const footPoint = new T.Vector3();
  const planted = [false, false];
  g.userData.step = (x, z, dt) => {
    dt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.05);
    time += dt;
    const yaw = g.rotation.y;
    const distance = lastX === undefined ? Infinity : Math.hypot(x - lastX, z - lastZ);
    if (distance < 2 && dt > 0) {
      velX = damp(velX, (x - lastX) / dt, 12, dt);
      velZ = damp(velZ, (z - lastZ) / dt, 12, dt);
    }
    lastX = x;
    lastZ = z;
    if (distance >= 2) {
      // A jump (new round, network correction): stand square where we are.
      phase = 0;
      amount = walk = 0;
      lastYaw = yaw;
      yawRate = 0;
      plantAtRest();
      return;
    }
    let turn = yaw - lastYaw;
    turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
    lastYaw = yaw;
    if (dt > 0) yawRate = damp(yawRate, turn / dt, 6, dt);
    // Running (G4): speed and yaw rate from the pose input, else measured.
    // The cycle stretches with speed, and the body rolls into a turn about as
    // far as the centripetal pull asks, up to 10 degrees.
    const speedNow = given(input.speed) ? Math.abs(input.speed) : Math.hypot(velX, velZ),
      turnNow = given(input.turn) ? input.turn : yawRate;
    run = damp(run, smooth(speedNow, 5, 11), 4, dt);
    gait = 1 + RUN_STRETCH * run;
    // (Yaw grows turning toward model +x; a positive roll tips the back
    // toward -x, so the roll into the turn has the opposite sign.)
    leanRoll = damp(leanRoll, T.MathUtils.clamp((-speedNow * turnNow) / 50, -0.18, 0.18) * run, 6, dt);
    poseState.run = run;
    poseState.lean = leanRoll;
    phase += (distance * RATE) / gait;
    const target = T.MathUtils.clamp(distance / Math.max(dt, 0.001) / 4, 0, 1);
    amount = damp(amount, target, target > amount ? 14 : 8, dt);
    walk = T.MathUtils.clamp((amount - 0.1) / 0.4, 0, 1);
    // Standing still: finish a step in progress, then square up the feet.
    idleTime = amount < 0.3 ? idleTime + dt : 0;
    if (amount < 0.3 && sleepWeight() < 0.5) {
      if (feet[0].swing || feet[1].swing) phase += dt * 5;
      else {
        // A foot left far behind (the body turned or slid on the spot) steps
        // at once: its leg cannot reach it, so it would hang in the air.
        let worst = -1,
          error = idleTime > 0.3 ? 0.75 : 1.2;
        for (let i = 0; i < 2; i++) {
          localToWorld(1.42 * feet[i].side, NEUTRAL_Z);
          const e = Math.hypot(feet[i].x - wx, feet[i].z - wz) / SCALE;
          if (e > error) {
            worst = i;
            error = e;
          }
        }
        if (worst >= 0) phase = 2 * Math.PI * (DUTY + 0.001 - worst * 0.5 + 1);
      }
    }
    // Moving, a planted foot the body has turned or run away from (beyond
    // the leg's reach) lifts now instead of waiting for its turn in the
    // cycle, or it would hang off the end of a straight leg. The other foot
    // must be standing.
    if (!jump.air && amount >= 0.3 && !feet[0].swing && !feet[1].swing) {
      const reachOut = Math.max(2.3, (STRIDE * gait) / 2 + 0.7);
      let worst = -1,
        error = reachOut;
      for (let i = 0; i < 2; i++) {
        localToWorld(1.42 * feet[i].side, NEUTRAL_Z);
        const e = Math.hypot(feet[i].x - wx, feet[i].z - wz) / SCALE;
        if (e > error) {
          worst = i;
          error = e;
        }
      }
      if (worst >= 0) phase = 2 * Math.PI * (DUTY + 0.001 - worst * 0.5 + 1);
    }
    phase %= 2 * Math.PI;
    // Running lifts the knees higher.
    const clear = 0.55 + 0.45 * walk + 0.3 * run;
    // In the air the feet follow the body to a square stance; landing plants
    // both at once and reports both footfalls.
    // Touchdown in the frame just rendered: base is the frame before it.
    const landed = jump.base.air && !jump.air && jump.clock >= 0;
    if (jump.air) {
      // Each foot converges on its landing spot: the square stance under where
      // the body will be at touchdown (time to contact from height and fall
      // speed, on the jump's ~90 m/s^2 arc).
      const vy = jump.vy,
        lead = T.MathUtils.clamp((vy + Math.sqrt(vy * vy + 2 * JUMP_G * Math.max(0, jump.y))) / JUMP_G, 0, 0.4);
      for (let i = 0; i < 2; i++) {
        const f = feet[i];
        // Moving, the feet land staggered where the walk would have them at
        // LAND_P[i] of the cycle (both in stance), so the gait carries on.
        localToWorld(1.42 * f.side, NEUTRAL_Z + walk * STRIDE * gait * (0.5 - LAND_P[i] / DUTY));
        f.x = damp(f.x, wx + velX * lead, 25, dt);
        f.z = damp(f.z, wz + velZ * lead, 25, dt);
        f.y = ground(f.x, f.z);
        f.swing = false;
        f.p = 0;
        // No footfall in flight: a jump that left on a touchdown frame would
        // otherwise report that foot again every frame until it lands.
        planted[i] = false;
      }
    } else if (landed) {
      // Touchdown: each foot stays exactly where it met the ground; the walk
      // lifts it before moving it on.
      for (let i = 0; i < 2; i++) {
        const f = feet[i];
        f.y = ground(f.x, f.z);
        f.swing = false;
        f.p = 0;
        planted[i] = true;
      }
      // Resume the cycle where the feet landed: the left in early stance, the
      // right about to lift from where it stands.
      phase = 2 * Math.PI * LAND_P[0];
      jump.landedAt = time;
    }
    for (let i = 0; i < 2 && !jump.air && !landed; i++) {
      const f = feet[i];
      const p = (phase / (2 * Math.PI) + i * 0.5) % 1;
      f.p = p;
      const swinging = p >= DUTY;
      planted[i] = false;
      if (swinging && !f.swing) {
        f.sx = f.x;
        f.sy = f.y;
        f.sz = f.z;
        f.peak = f.y + clear;
        f.swing = true;
      }
      if (f.swing && !swinging) {
        // Touch down on whatever is under the landing point.
        landing(i, 0);
        f.x = wx;
        f.z = wz;
        f.y = ground(wx, wz);
        f.swing = false;
        planted[i] = true;
        dipV -= 0.5 + 0.9 * amount;
      } else if (f.swing) {
        const s = (p - DUTY) / (1 - DUTY),
          e = s * s * (3 - 2 * s);
        landing(i, 1 - p);
        const tx = wx,
          tz = wz;
        f.x = f.sx + (tx - f.sx) * e;
        f.z = f.sz + (tz - f.sz) * e;
        // Clear what is under the claws as well as the pad: the long toes
        // reach well past it over a kerb or a bumper.
        const hEnd = ground(tx, tz),
          hHere = Math.max(
            ground(f.x, f.z),
            clawGround(f.x, f.z),
          );
        const peak =
          Math.max(f.sy, hEnd, hHere, ground((f.sx + tx) / 2, (f.sz + tz) / 2)) +
          clear;
        f.peak = damp(f.peak, peak, peak > f.peak ? 30 : 6, dt);
        const control = 2 * f.peak - 0.5 * (f.sy + hEnd);
        const y =
          (1 - s) * (1 - s) * f.sy + 2 * s * (1 - s) * control + s * s * hEnd;
        f.y = Math.max(y, hHere + 0.03);
        f.walkY = f.y;
      } else {
        // A crushed car drops the ground; the planted foot goes down with it.
        f.y = ground(f.x, f.z);
      }
    }
    // Raise the hips when both feet stand high, so the knees are not crushed.
    const lo = Math.min(feet[0].y, feet[1].y),
      hi = Math.max(feet[0].y, feet[1].y);
    pelvisLift = damp(pelvisLift, 0.62 * lo + 0.15 * (hi - lo), 5, dt);
    // Heavy strike: the body drops a little on each plant and springs back.
    dipV += (-150 * dip - 15 * dipV) * dt;
    dip += dipV * dt;
    // Head: look where told, otherwise into the turn, with idle glances.
    let lookYaw = T.MathUtils.clamp(yawRate * 0.3, -0.6, 0.6),
      lookPitch = 0;
    const idle = 1 - walk;
    lookYaw += idle * 0.35 * Math.sin(time * 0.37) * Math.sin(time * 0.21 + 1);
    // Running, it still glances about now and then.
    lookYaw += 0.18 * run * Math.sin(time * 0.23 + 2) * Math.max(0, Math.sin(time * 0.41));
    lookPitch += idle * 0.08 * Math.sin(time * 0.29);
    const look = g.userData.lookAt;
    if (look) {
      const dx = look.x - g.position.x,
        dz = look.z - g.position.z;
      const c = Math.cos(yaw),
        sn = Math.sin(yaw);
      const lx = dx * c - dz * sn,
        lz = dx * sn + dz * c;
      lookYaw = T.MathUtils.clamp(Math.atan2(lx, lz), -0.9, 0.9);
      lookPitch = T.MathUtils.clamp(
        -Math.atan2((look.y ?? 0) - 10, Math.hypot(lx, lz)),
        -0.4,
        0.5,
      );
    }
    if (given(input.headYaw)) lookYaw = input.headYaw;
    if (given(input.headPitch)) lookPitch = input.headPitch;
    // A side roar turns the head away from the turn.
    if (roarClock >= 0 && roarVariant === 2) lookYaw = (yawRate < 0 ? 0.75 : -0.75);
    headYaw = damp(headYaw, lookYaw, 3, dt);
    headPitch = damp(headPitch, lookPitch, 3, dt);
    // Now and then (every 4 to 9 s) the jaws part in a huff or a snap.
    breathPhase = (breathPhase + (dt * 2 * Math.PI) / (3.4 + 1.4 * sleepWeight())) % (2 * Math.PI);
    jawClock -= dt;
    jawT += dt;
    if (jawClock <= 0) {
      jawCount++;
      jawClock = 4 + 5 * hash3(jawCount, 7, 1);
      jawPeak = 0.15 + 0.25 * hash3(jawCount, 3, 9);
      jawT = 0;
    }
    // Roar when a jump lands (pose() saw the touchdown last frame), unless
    // the game calls the roars itself.
    roarCool -= dt;
    if (landed && roarCool <= 0 && !roarOutside) startRoar(0);
    if (roarClock >= 0) roarClock = roarClock > roarLength ? -1 : roarClock + dt;
    // Report each touchdown from the foot bone itself, after posing it.
    if (planted[0] || planted[1]) {
      g.updateMatrixWorld(true);
      for (let i = 0; i < 2; i++) {
        if (!planted[i]) continue;
        g.userData.footPad(i, footPoint);
        g.userData.onFootfall?.(footPoint.x, footPoint.z, landed ? 1 : amount, i);
      }
      // A footfall can dent what it lands on: stand on the dented top now.
      for (let i = 0; i < 2; i++) if (planted[i]) feet[i].y = ground(feet[i].x, feet[i].z);
    }
  };
  // DC14 VOICE. A roar: a short inhale (head dips, chest fills), the jaws
  // snap wide by ROAR_OPEN s (the sound starts with the event, so the attack
  // is quick), a sustained trembling peak and a slower close. A new roar
  // during the peak holds the peak instead of snapping the jaws shut.
  function startRoar(variant) {
    const v = Math.trunc(variant) & 3;
    if (roarClock >= 0 && roarClock < roarLength - 0.5) {
      if (roarClock > (roarVariant === 3 ? 0.12 : ROAR_OPEN)) roarClock = roarVariant === 3 ? 0.12 : ROAR_OPEN;
      roarCool = 1.6;
      return;
    }
    roarVariant = v;
    roarLength = v === 3 ? 0.85 : 2.3;
    roarSeed = (roarSeed + 2.39996) % (2 * Math.PI);
    roarClock = 0;
    roarCool = 1.6;
  }
  g.userData.roar = (variant = 0) => {
    roarOutside = true;
    startRoar(variant);
  };
  // Read-only, for QA and audio sync: open 0..1 is how wide the jaws are.
  const roarState = (g.userData.roarState = { clock: -1, variant: 0, length: 0, open: 0 });
  g.userData.rest = (weight) => {
    restWeight = weight;
  };
  // PLAYER-18: the sleep scene at t seconds (null when awake), lying on
  // side -1 (model -x down) or 1; it sets the kneel weight too.
  const scene = { on: false, side: 1, fight: 0, call: 0, fold: 0, lie: 0, bounce: 0, tail: 0, asleep: 0, t: 0 };
  g.userData.sleepScene = (t, side = 1) => {
    scene.on = t != null;
    if (!scene.on) return;
    sleepScene(t, scene);
    scene.side = side < 0 ? -1 : 1;
    restWeight = scene.fold;
  };
  g.userData.scene = scene; // read-only, for QA
  // Lying pose (model units and radians), tuned against the paving.
  // PLAYER-24: belly down, like a bird asleep: the chest and belly on the
  // paving, the legs folded under the flanks, the neck curving down so the
  // jaw rests flat on the ground turned a little to one side, the tail
  // lying out behind along the ground.
  const LIE = (g.userData.lie = {
    belly: 1.1,
    pitch: -0.15,
    neckYaw: 0.1,
    neck2Yaw: 0.1,
    neckPitch: 0.45,
    neck2Pitch: 0.35,
    headYaw: 0.08,
    headPitch: -0.3,
    headRoll: -0.06,
    tailRoot: 0.05,
    tailTip: 0.03,
    tailDown: 0.1,
    tailLevel: 0.14,
    footOut: 0.55,
    footY: -0.25,
    footFwd: 0.6,
    armDown: -0.6,
  });
  g.userData.poseIntro = (first, second, intro) => {
    introLift[0] = first;
    introLift[1] = second;
    introGape =
      smooth(intro, 0.575, 0.68) * (1 - smooth(intro, 0.8, 0.99));
  };

  // ------------------------------------------------------------------ pose
  const qPelvis = new T.Quaternion(),
    qInv = new T.Quaternion(),
    q1 = new T.Quaternion(),
    q2 = new T.Quaternion(),
    qFoot = new T.Quaternion(),
    qToe = new T.Quaternion(),
    qTmp = new T.Quaternion(),
    euler = new T.Euler(),
    xAxis = new T.Vector3(1, 0, 0),
    yAxis = new T.Vector3(0, 1, 0),
    hip = new T.Vector3(),
    target = new T.Vector3(),
    ankle = new T.Vector3(),
    knee = new T.Vector3(),
    reach = new T.Vector3(),
    lean = new T.Vector3(),
    pole = new T.Vector3(),
    v = new T.Vector3(),
    qGroupInv = new T.Quaternion(),
    qLevel = new T.Quaternion();
  // Thresholds in world units: the idle bob stays within +-0.1; a jump
  // (motion.js poseJump) crouches to about -0.6, rises to 3.2 and squashes to
  // -0.75 on landing.
  function readJump() {
    // DC31 SWIM: in the Thames the arena lowers the body to its swim depth
    // (up to 4 m). That is not a crouch: below 0.8 m it reads as level
    // ground, so the jump states only see the climb out of the water.
    const raw = g.position.y,
      y = LONDON && raw < 0 ? raw * (1 - smooth(-raw, 0.8, 1.6)) : raw,
      base = jump.base;
    if (time !== jump.clock) {
      // New frame: what the last frame finally rendered becomes the base.
      if (jump.clock >= 0) {
        base.y = jump.y;
        base.vy = jump.vy;
        base.air = jump.air;
        base.airW = jump.airW;
        base.tuck = jump.tuck;
        base.push = jump.push;
      } else base.y = y;
      jump.dt = jump.clock >= 0 ? Math.min(time - jump.clock, 0.1) : 0;
      jump.clock = time;
    }
    const dt = jump.dt;
    jump.y = y;
    if (!(dt > 0)) return;
    const vy = damp(base.vy, (y - base.y) / dt, 30, dt);
    jump.vy = vy;
    jump.air = base.air ? y > 0.03 : y > 0.2 && vy > 2;
    jump.airW = damp(base.airW, jump.air ? 1 : 0, jump.air ? 12 : 45, dt);
    // Tuck while rising, reach for the ground well before touchdown.
    const tuck = jump.air ? smooth(y, 0.25, 0.9) * smooth(vy, -5, 2) : 0;
    jump.tuck = damp(base.tuck, tuck, tuck > base.tuck ? 14 : 28, dt);
    // Push-off: heels lift out of the crouch while the toes still push.
    // (Not the rebound after a landing.)
    const push =
      !jump.air && y < 0.25 && vy > 2.5 && time - jump.landedAt > 0.5 ? smooth(vy, 2.5, 9) : 0;
    jump.push = damp(base.push, push, 25, dt);
    if (jump.air) jump.lastAir = time;
  }
  // Height of the support under the resting feet, above the group's origin.
  // DC31 SWIM: how much the body swims (0 on land .. 1 afloat). Read from
  // the river's depth under the body (london-physics swimDepth at the group's
  // x, z: g.position.y is not reliable here, the arena lowers it after some
  // poses run). It fades while the body is in the air (the jump out) and is
  // eased, so wading in, swimming and the climb out blend. Once per frame.
  const swim = { w: 0, depth: 0, surf: -9, phase: 0, clock: -1 };
  g.userData.swim = swim; // read-only, for QA
  function readSwim() {
    if (time === swim.clock) return;
    const dt = swim.clock >= 0 ? Math.min(time - swim.clock, 0.1) : 0;
    swim.clock = time;
    const depth = LONDON ? swimDepth(g.position.x, g.position.z) : 0;
    swim.depth = depth;
    // Where the water surface sits above the swimming body's origin (model
    // units): the arena sinks the body by about the depth.
    swim.surf = (RIVER.surface + depth) / SCALE;
    const want = smooth(depth, 1.6, 3.2) * (1 - jump.airW);
    swim.w = dt > 0 ? damp(swim.w, want, want > swim.w ? 4 : 7, dt) : want;
    if (swim.w < 1e-3) swim.w = 0;
    // Paddling: a slow stroke at rest, quicker under way.
    swim.phase += dt * (2.2 + 0.35 * Math.min(Math.hypot(velX, velZ), 6));
  }
  function restSupport() {
    return Math.max(0, Math.max(feet[0].y, feet[1].y) - g.position.y);
  }
  function pose() {
    readJump();
    readSwim();
    const w = sleepWeight(),
      awake = 1 - w,
      idle = 1 - walk;
    // DC31 SWIM: the floating pose's weight; sleep folds win over it.
    const sw = swim.w * (1 - smooth(w, 0, 0.3)),
      stroke = swim.phase,
      // Back just above the surface: the shoulders and chest half under,
      // the head and the ridge of the back out (bind spine height 5.3).
      swimDrop = sw * Math.max(0, 5.3 - (swim.surf + 0.45));
    // Going to sleep (G6) in stages over the weight: a drowsy nod and sway,
    // then the legs fold under the body (the kneel), the chest goes down onto
    // them and last the head settles, tipped a little onto one side.
    const fold = smooth(w, 0.04, 0.6),
      chestDown = smooth(w, 0.2, 0.75),
      // PLAYER-18: in the sleep scene the body lies on its side instead of
      // settling its head forward, so the forward settle gives way to it.
      sc = scene.on ? scene : null,
      lie = sc ? Math.min(1, sc.lie) : 0,
      side = scene.side,
      settle = smooth(w, 0.45, 1) * (sc ? 0.25 * (1 - lie) : 1),
      drowsy = sc ? 0 : smooth(w, 0, 0.12) * (1 - smooth(w, 0.3, 0.55));
    // The stagger: lurches from side to side and the head dropping and
    // jerking back up as it fights the dart; then the last call.
    const fight = sc ? sc.fight : 0,
      st = sc ? sc.t : 0,
      lurch = fight * Math.sin(st * 3.3),
      droop = fight * smooth(Math.sin(st * 2.4 - 1), -0.2, 1),
      call = sc ? sc.call : 0,
      bounce = sc ? sc.bounce : 0,
      tailWave = sc ? sc.tail : 0;
    // Breathing: slower and deeper asleep (breathPhase runs in step()).
    const depth = given(input.breath) ? Math.max(0, input.breath) : 1 + 0.6 * settle;
    const breath = Math.sin(breathPhase) * depth;
    // A roar that arrives late never opens the jaws of a sleeping animal.
    const rc = roarClock,
      isBark = roarVariant === 3;
    const roar =
      rc < 0
        ? 0
        : (isBark
            ? smooth(rc, 0.02, 0.12) * (1 - smooth(rc, 0.4, roarLength))
            : smooth(rc, 0.08, ROAR_OPEN) * (1 - smooth(rc, roarLength - 0.6, roarLength))) * awake;
    // The inhale before the bellow, and the tremble and swell of its peak.
    const inhale = rc < 0 || isBark ? 0 : smooth(rc, 0, 0.14) * (1 - smooth(rc, 0.14, 0.36)) * awake;
    const peak = rc < 0 ? 0 : roar * smooth(rc, isBark ? 0.08 : 0.3, isBark ? 0.16 : 0.5);
    const shake = peak * Math.sin(rc * 2 * Math.PI * 9 + roarSeed),
      shake2 = peak * Math.sin(rc * 2 * Math.PI * 6.3 + 2 * roarSeed);
    const swellUp = isBark ? 1 : 0.85 + 0.15 * smooth(rc, ROAR_OPEN, 1.4);
    roarState.clock = rc;
    roarState.variant = roarVariant;
    roarState.length = roarLength;
    roarState.open = roar;
    // Roar styles: to the sky (0), low and forward (1), to the side (2), a bark (3).
    const sky = roarVariant === 0 || roarVariant === 2 ? roar * swellUp : 0,
      low = roarVariant === 1 ? roar * swellUp : 0,
      bark = isBark ? roar : 0;
    const sway = Math.sin(phase),
      idleSway = Math.sin(time * 0.5);
    // Jump (G4): the crouch before take-off and the impact after touchdown
    // both sink the body (the arena sets its height); the head, tail and arms
    // add the anticipation, the tucked apex and the follow-through.
    const fromAir = time - jump.lastAir,
      sunk = !jump.air && jump.y < 0 ? -jump.y : 0,
      crouch = (fromAir > 0.5 ? smooth(sunk, 0, 0.6) : 0) * (1 - sw),
      impact = (fromAir <= 0.5 ? smooth(sunk, 0, 0.75) : 0) * (1 - sw),
      apex = jump.airW * (1 - smooth(Math.abs(jump.vy), 0, 8));
    // Running: the body is lowest at mid-stance of each foot, twice a cycle.
    const bob = Math.cos(2 * phase - 1.2 * Math.PI);

    // Pelvis: weight shifts over the standing foot, dips on each strike.
    pelvis.position.set(
      (-0.12 * walk * sway + 0.1 * idle * idleSway) * awake + 0.22 * lurch,
      // Lying down, the body settles onto whatever the feet stand on (crushed
      // roofs), so the folded legs and belly rest on it instead of in it.
      bindPos[0].y +
        (pelvisLift / SCALE + dip + 0.025 * breath - 0.1 * run * bob) * awake +
        0.02 * breath * w -
        (sc ? 2.35 : 2.9 - restSupport() / SCALE) * fold -
        LIE.belly * lie -
        swimDrop,
      bindPos[0].z,
    );
    euler.set(
      (0.12 * dip + 0.03 * walk + 0.05 * run - 0.06 * sky + 0.05 * low + 0.03 * inhale) * awake + 0.04 * w + 0.12 * chestDown +
        LIE.pitch * lie -
        // Afloat: level, the chest a little up, a slow rock with the strokes.
        sw * (0.06 + 0.025 * Math.sin(stroke)),
      0.05 * walk * (1 + 0.6 * run) * Math.cos(phase) * awake + 0.04 * sw * Math.sin(stroke),
      (0.035 * walk * (1 + 0.5 * run) * sway + 0.025 * idle * idleSway + leanRoll) * awake +
        0.05 * drowsy * Math.sin(time * 2.1) -
        0.1 * lurch +
        0.035 * sw * Math.sin(0.5 * stroke + 0.7),
    );
    qPelvis.setFromEuler(euler);
    pelvis.quaternion.copy(qPelvis);
    // Breathing swells the ribcage; the neck undoes the scale.
    const swell = 1 + 0.018 * breath * (0.5 + 0.5 * awake + 0.5 * w) + 0.06 * Math.max(inhale, 0.8 * roar);
    chest.scale.set(swell, 1 + 0.024 * breath, 1);
    neck1.scale.set(1 / swell, 1 / (1 + 0.024 * breath), 1);
    chest.rotation.set(-0.015 * breath - (0.03 * walk + 0.16 * sky - 0.08 * low + 0.04 * bark + 0.05 * apex) * awake, 0, 0);
    // Neck and head: tracking, a lag behind the strike, the roar, the jump,
    // and sleep. Running, the neck reaches forward and the head holds level
    // against the bob.
    const yawH = headYaw * awake;
    // The roar's own pose wins over looking about.
    const pitchH = headPitch * awake * (1 - 0.7 * roar) - 0.6 * dip;
    const nod = drowsy * (0.5 + 0.5 * Math.sin(time * 2.6));
    const jumpNeck = 0.15 * crouch + 0.22 * impact - 0.08 * apex;
    // Lying, the neck curls down to the paving on the side it lies on and
    // the head rests on its cheek; the bounce lifts it once at the thump.
    const curl = lie - 0.35 * bounce;
    neck1.rotation.set(
      0.25 * pitchH + (0.06 * run - 0.3 * sky + 0.22 * low - 0.08 * bark + 0.12 * inhale + jumpNeck) * awake +
        0.12 * nod + 0.08 * fold * (1 - lie) + 0.2 * settle + 0.3 * droop - 0.42 * call + LIE.neckPitch * curl -
        sw * (0.2 + 0.03 * Math.sin(stroke + 1)),
      0.3 * yawH + side * LIE.neckYaw * curl - 0.12 * lurch,
      0,
    );
    neck2.rotation.set(
      0.3 * pitchH + (0.03 * run - 0.3 * sky + 0.12 * low - 0.04 * bark + 0.08 * inhale + 0.6 * jumpNeck) * awake + 0.1 * nod + 0.24 * settle +
        0.25 * droop - 0.3 * call + LIE.neck2Pitch * curl -
        0.1 * sw,
      0.3 * yawH + side * LIE.neck2Yaw * curl,
      0,
    );
    head.rotation.set(
      0.45 * pitchH +
        (-0.06 * run * (1 + 0.5 * bob) - 0.36 * sky - 0.5 * low - 0.2 * bark + 0.16 * inhale + 0.03 * shake2 - 0.5 * jumpNeck) * awake -
        0.16 * settle - 0.2 * droop - 0.25 * call + LIE.headPitch * curl +
        // Swimming the neck rises; the head stays level, snout clear.
        sw * (0.26 + 0.03 * Math.sin(stroke + 1)),
      0.4 * yawH + 0.025 * shake2 * awake + side * LIE.headYaw * curl,
      -0.1 * yawH + 0.16 * settle + 0.05 * shake * awake + side * LIE.headRoll * lie,
    );
    // An adult's head is massive for its body: the bone grows the skull,
    // jaws and teeth together about the neck joint.
    head.scale.setScalar(HEAD_GROWTH);
    // Jaws: the roar, the game's jawOpen, a huff now and then, a pant at a
    // run, a grunt at impact; at rest closed, lips over the teeth.
    const huff = jawPeak * smooth(jawT, 0, 0.15) * (1 - smooth(jawT, 0.35, 0.75));
    jaw.rotation.x = Math.max(
      roar * (isBark ? 0.6 : roarVariant === 1 ? 1.02 : 0.96) + 0.03 * shake * awake + 0.1 * inhale,
      0.37 * introGape,
      (given(input.jawOpen) ? 0.62 * T.MathUtils.clamp(input.jawOpen, 0, 1) : 0) * awake,
      // The last call: wide, then sinking shut as the sound fades.
      0.92 * call,
      (huff + 0.06 * run * (0.5 + 0.5 * Math.sin(time * 7.3)) + 0.22 * impact) * awake,
      0.006 * (1 + breath) * awake,
    );
    // A roar draws the upper lip up off the teeth.
    lip.position.copy(lipRest);
    lip.position.y += 0.17 * Math.max(roar, 0.6 * introGape);
    // Eyelids: a blink every few seconds while awake; asleep they close, and
    // drowsy they droop.
    const blinkT = (time + 1.3) % 5.7;
    const blink = blinkT < 0.22 ? Math.sin((Math.PI * blinkT) / 0.22) : 0;
    // No blink mid-roar: the eyes stay wide while the jaws are open.
    const shut = Math.max(
      sc ? sc.asleep : smooth(w, 0.1, 0.6),
      0.5 * nod,
      0.65 * droop,
      blink * awake * (1 - smooth(roar, 0, 0.2)),
    );
    for (const e of eyes) e.lid.quaternion.setFromAxisAngle(e.closeAxis, shut * LID_SHUT);
    // Tail: a travelling wave that swings against the hips, held level; at a
    // run it swings wider and pitches against the bob. It lifts in the crouch
    // and whips down at impact; asleep it lies along the ground.
    for (let k = 0; k < tail.length; k++) {
      const root = k < 3 ? 1 : 0.4;
      tail[k].rotation.set(
        (0.25 * dip - 0.02 * walk + root * (0.04 * run * bob + 0.05 * crouch - 0.12 * impact + 0.04 * apex + 0.07 * roar)) * awake -
          (k === 0 ? 0.12 + 0.12 * chestDown : k < 3 ? 0.04 : -0.03) * w * (1 - 0.6 * lie) -
          lie * (k < 2 ? LIE.tailDown : -LIE.tailLevel),
        (-0.07 * walk * (1 + 0.8 * run) * Math.sin(phase - 0.55 * (k + 1)) +
          0.035 * Math.sin(time * 0.7 - 0.6 * k) +
          0.09 * roar * Math.sin(rc * 3.1 - 0.7 * k + roarSeed)) *
          awake +
          0.06 * w * Math.sin(k) * (1 - lie) +
          // Lying: the tail curves down to the paving; the thump whips it.
          side * lie * (k < 3 ? LIE.tailRoot : LIE.tailTip) +
          0.16 * tailWave * Math.sin(1.1 * k - 0.4) * (k < 3 ? 0.6 : 1) +
          0.06 * lurch * (k < 3 ? 1 : 0.5) +
          // Swimming: a wider sculling wave down the tail.
          sw * (k < 3 ? 0.07 : 0.13) * Math.sin(stroke - 0.75 * (k + 1)),
        0,
      );
      // Afloat the tail lies along the surface, the tip just under it.
      if (sw > 0) tail[k].rotation.x += sw * (k < 3 ? 0.04 : 0.015);
    }
    for (const arm of arms) {
      // The two arms never hold the same pose, so the hands read apart in
      // profile: the left reaches forward, the right tucks back and out.
      const left = arm.s < 0;
      arm.upper.rotation.set(
        ((0.12 + 0.12 * run) * Math.sin(2 * phase - 1 + (left ? 0 : 1.3)) * walk +
          0.04 * breath +
          0.5 * roar -
          0.2 * crouch +
          0.25 * apex +
          0.15 * impact) *
          awake +
          (left ? -0.22 : 0.16) +
          LIE.armDown * lie * (left ? 1.2 : 0.8) + // tucked back along the chest
          // Afloat: small strokes under the chest, out of step.
          sw * (0.35 + 0.3 * Math.sin(stroke + (left ? 0 : Math.PI))),
        0,
        ((left ? 0 : 0.18) + (left ? -0.25 : 0.25) * roar) * awake,
      );
      arm.fore.rotation.set(-0.45 * roar - 0.15 * w - 0.15 * apex * awake + (left ? -0.3 : 0.12), 0, 0);
    }

    // Legs: two-bone IK from the hip to the ankle, the foot kept flat.
    // Foot targets go into model space through the whole group rotation, so a
    // pitched or rolled body (jump lean, flinch) keeps the feet planted.
    qInv.copy(qPelvis).invert();
    qGroupInv.copy(g.quaternion).invert();
    qLevel.setFromAxisAngle(yAxis, g.rotation.y).premultiply(qGroupInv);
    const { airW, tuck, push } = jump;
    // Two passes: the first only measures how far a planted leg would have to
    // stretch past full length (a foot on the road beside a roof the hips are
    // still level with); the hips drop by that much, up to 0.8 m, so the sole
    // stays on what it stands on instead of hanging in the air. The drop lets
    // go over a quarter second, so the body does not pop up at toe-off. A
    // foot out of reach sideways (the body slid or turned away from it) pulls
    // the hips over towards it instead, until the walk steps it back in.
    // At most 0.8 m down or across (model units).
    const SINK_MAX = 0.8 / SCALE;
    if (time !== sinkTime) {
      sinkHeld = Math.max(0, sinkHeld - (time - sinkTime) * (2.5 / SCALE));
      const len = leanHeld.length();
      if (len > 0) leanHeld.multiplyScalar(Math.max(0, len - (time - sinkTime) * (2.5 / SCALE)) / len);
      sinkTime = time;
    }
    let sink = 0;
    lean.set(0, 0, 0);
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < 2; i++) {
        const leg = legs[i],
          f = feet[i],
          s = leg.s;
        // Planted or swinging foot position, from world into model space.
        // In flight the pad stays above its landing spot by about half the body
        // height, so the legs reach down and the feet meet it on the impact frame.
        const clearance = jump.air ? 0.06 + 0.5 * Math.max(0, jump.y) : 0;
        target
          .set(f.x - g.position.x, f.y + clearance - g.position.y, f.z - g.position.z)
          .applyQuaternion(qGroupInv)
          .divideScalar(SCALE);
        // Airborne: fold the foot up under the belly; out of the tuck the leg
        // reaches for the ground and straightens (the IK clamps the reach).
        if (jump.air && tuck > 0.001) target.lerp(v.set(1.3 * s, 1.5, NEUTRAL_Z + 0.55), tuck);
        // Afloat: the legs hang back under the body and kick in turn, the
        // feet sweeping down and back like paddles (relative to the hip).
        if (sw > 0.001) {
          const kick = stroke + (s < 0 ? 0 : Math.PI);
          hip.copy(leg.hipOffset).applyQuaternion(qPelvis).add(pelvis.position);
          target.lerp(
            v.set(
              hip.x + 0.25 * s,
              hip.y - 3.4 + 0.75 * Math.sin(kick),
              hip.z - 2.4 + 1.5 * Math.cos(kick),
            ),
            sw,
          );
        }
        // Lying on its side, the legs fold alongside the belly.
        // They let go of the paving early in the roll, so the lying pose
        // does not depend on where the body is (arena.js rests it).
        if (lie > 0.001) {
          hip.copy(leg.hipOffset).applyQuaternion(qPelvis).add(pelvis.position);
          target.lerp(
            // Folded under the flanks, the feet flat on the paving (model
            // y = footY above the group origin) beside the belly.
            v.set(hip.x + LIE.footOut * s, LIE.footY, hip.z + LIE.footFwd),
            smooth(lie, 0, 0.3),
          );
        }
        // Intro: the foot rests on a prop, as the old rigid leg did.
        const lift = introLift[i];
        if (lift > 0) {
          const th = 0.34 * lift,
            ry = -3.92,
            rz = 0.63 + 0.43 * s;
          v.set(
            1.42 * s,
            3.95 + lift * 1.55 + ry * Math.cos(th) - rz * Math.sin(th),
            -1.48 + ry * Math.sin(th) + rz * Math.cos(th),
          );
          target.lerp(v, Math.min(1, lift * 6));
        }
        // Heel lifts at toe-off and stays up early in the swing; toes curl in
        // the air and spread under load.
        const p = f.p;
        let heel, curl, spread;
        if (!f.swing) {
          const u = p / DUTY;
          heel = (smooth(u, 0.7, 1) * 0.4 - 0.08 * (1 - smooth(u, 0, 0.15))) * walk;
          curl = 0;
          spread = 0.13 * smooth(u, 0, 0.12);
        } else {
          const u = (p - DUTY) / (1 - DUTY);
          heel = (0.4 - 0.48 * smooth(u, 0, 0.85)) * walk;
          curl = Math.sin(Math.PI * u) * 0.5 * walk;
          // Curled toes hang below the pad: never further than the room under
          // the claws, so they do not dig into the paving or a roof.
          // The arena lifts a swinging foot whose claws would cut into a
          // panel: then the toes straighten instead of curling back into it.
          const raised = f.y - (f.walkY ?? f.y),
            room = clawGround(f.x, f.z, f.y - raised - 0.03);
          curl = Math.min(curl, Math.max(0, room) / TOE_DROP) * T.MathUtils.clamp(1 - raised / 0.05, 0, 1);
          spread = 0.13 * (1 - smooth(u, 0, 0.3)) + 0.08 * smooth(u, 0.75, 1);
        }
        heel = T.MathUtils.lerp(heel, -0.55, fold);
        // Toe-off out of the crouch, toes pointing down in the air.
        heel = Math.max(heel, 0.45 * push);
        // Both settle before touchdown, so the toes land flat.
        const airPose = airW * smooth(jump.y, 0.05, 0.7);
        heel = T.MathUtils.lerp(heel, 0.5 - 0.15 * tuck, airPose);
        curl = T.MathUtils.lerp(curl, 0.45 * tuck - 0.1 * (1 - tuck), airPose);
        spread = T.MathUtils.lerp(spread, 0.04 + 0.14 * (1 - tuck), airW);
        // Swimming: toes point back on the push and spread, then fold.
        if (sw > 0) {
          const kick = stroke + (s < 0 ? 0 : Math.PI);
          heel = T.MathUtils.lerp(heel, 0.75, sw);
          curl = T.MathUtils.lerp(curl, 0.15 + 0.2 * Math.max(0, Math.sin(kick)), sw);
          spread = T.MathUtils.lerp(spread, 0.06 + 0.1 * Math.max(0, -Math.sin(kick)), sw);
        }
        curl *= awake;
        qFoot.setFromAxisAngle(xAxis, heel);
        // Ankle position from the pad target with the foot rotated about the toes.
        // The toes stay level with the world (body pitch undone), so the pad, which
        // sits under the middle toe, keeps still while the heel lifts.
        ankle
          .copy(target)
          .sub(v.copy(leg.padFromToe).applyQuaternion(qLevel))
          .add(v.copy(leg.ankleFromToe).applyQuaternion(qFoot));
        hip.copy(leg.hipOffset).applyQuaternion(qPelvis).add(pelvis.position);
        reach.subVectors(ankle, hip);
        if (pass === 0) {
          const max = (leg.L1 + leg.L2) * 0.999,
            flat = reach.x * reach.x + reach.z * reach.z;
          if (!f.swing && !jump.air && lift <= 0 && lie < 0.01 && sw < 0.5 && reach.lengthSq() > max * max) {
            const m2 = max * max * 0.99,
              drop = Math.min(flat < m2 ? -Math.sqrt(m2 - flat) - reach.y : Infinity, SINK_MAX),
              y = reach.y + drop,
              across = Math.sqrt(flat) - Math.sqrt(Math.max(0, m2 - y * y));
            sink = Math.max(sink, drop);
            // Out of reach even with the hips down: lean them over too.
            if (across > 0 && flat > 0) lean.add(v.set(reach.x, 0, reach.z).multiplyScalar(across / Math.sqrt(flat)));
          }
          continue;
        }
        const d = T.MathUtils.clamp(
          reach.length(),
          Math.abs(leg.L1 - leg.L2) + 0.01,
          (leg.L1 + leg.L2) * 0.999,
        );
        reach.normalize();
        const a = (leg.L1 * leg.L1 - leg.L2 * leg.L2 + d * d) / (2 * d),
          h = Math.sqrt(Math.max(0, leg.L1 * leg.L1 - a * a));
        // Knees point forward and slightly out; folded up when lying down.
        pole.set(0.28 * s, 0.1 + 0.35 * fold, 1);
        pole.addScaledVector(reach, -pole.dot(reach)).normalize();
        knee.copy(hip).addScaledVector(reach, a).addScaledVector(pole, h);
        ankle.copy(hip).addScaledVector(reach, d);
        q1.setFromUnitVectors(leg.thighDir, v.subVectors(knee, hip).normalize());
        q2.setFromUnitVectors(leg.shinDir, v.subVectors(ankle, knee).normalize());
        leg.thigh.quaternion.multiplyQuaternions(qInv, q1);
        leg.shin.quaternion.copy(q1).invert().multiply(q2);
        leg.foot.quaternion.copy(q2).invert().multiply(qFoot);
        qTmp.copy(qFoot).invert().multiply(qLevel);
        for (let k = 0; k < 3; k++) {
          qToe.setFromAxisAngle(yAxis, s * (k - 1) * spread);
          q1.setFromAxisAngle(xAxis, curl * (1 - 0.25 * Math.abs(k - 1)));
          leg.toes[k].quaternion.multiplyQuaternions(qTmp, qToe).multiply(q1);
          leg.tips[k].rotation.x = curl * 0.9;
        }
      }
      if (pass === 0) {
        sink = Math.min(Math.max(sink, sinkHeld), SINK_MAX);
        sinkHeld = Math.max(sinkHeld, sink);
        pelvis.position.y -= sink;
        if (lean.lengthSq() > leanHeld.lengthSq()) leanHeld.copy(lean);
        pelvis.position.add(v.copy(leanHeld).clampLength(0, SINK_MAX));
      }
    }
  }
  // Pose right before the renderer reads the matrices, so the arena's own
  // changes this frame (bob, hop, intro, sleep) are already in.
  g.updateMatrixWorld = function (force) {
    pose();
    T.Object3D.prototype.updateMatrixWorld.call(this, force);
  };
  plantAtRest();
  return g;
}
