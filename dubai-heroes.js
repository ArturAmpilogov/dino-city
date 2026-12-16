import * as T from "three";

// DUBAI DC43 HEROES: Burj Khalifa, Dubai Opera and the distant skyline at
// golden hour. Original procedural geometry only.
//
// Contract (review/CODEX.md, DC43): tower rectangle x -116..-50 z -131..-69,
// Opera rectangle x -121..-74 z 48..108, x east z south, ground y 0. The
// Burj is compressed to 218 m at the spire tip (real 828 m, scale ~0.26).
// Its Y plan has three wings around a hexagonal core; the wings step back in
// a spiral, one wing per setback, 27 setbacks, then the finned core shaft and
// the needle spire. A layered podium with a glazed lobby and an entrance
// canopy faces the lake. The Opera is a dhow: white ribs over a dark teal glass hull rising to a
// leaning glass bow, with a glowing lobby band and cantilevered canopies.
// The skyline rings the city beyond the play edge, densest along the Sheikh
// Zayed Road line to the north-west, with lit crowns and spires.
//
// Collision is not here: the landmark rectangles are blockers in the WORLD
// city data. Draws: glass, metal, warm glass, lamps, skyline, beacons,
// Opera teal glass, lit signs, Opera standing-seam roof = 9.

export const BURJ = { x: -83, z: -100, top: 218, body: 150 };
export const OPERA = { x: -97.5, zBow: 55, zStern: 106 };

const TAU = Math.PI * 2;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- batching

const _v = new T.Vector3();
const _n = new T.Vector3();
const _m3 = new T.Matrix3();

class Batch {
  constructor() {
    this.p = [];
    this.n = [];
    this.u = [];
    this.c = [];
    this.i = [];
  }
  get count() {
    return this.p.length / 3;
  }
  vert(x, y, z, nx, ny, nz, u, v, col) {
    this.p.push(x, y, z);
    this.n.push(nx, ny, nz);
    this.u.push(u, v);
    this.c.push(col.r, col.g, col.b);
    return this.p.length / 3 - 1;
  }
  // Triangle oriented so its face agrees with the first vertex normal.
  face(a, b, c) {
    const p = this.p;
    const ax = p[a * 3],
      ay = p[a * 3 + 1],
      az = p[a * 3 + 2];
    const ux = p[b * 3] - ax,
      uy = p[b * 3 + 1] - ay,
      uz = p[b * 3 + 2] - az;
    const vx = p[c * 3] - ax,
      vy = p[c * 3 + 1] - ay,
      vz = p[c * 3 + 2] - az;
    const cx = uy * vz - uz * vy,
      cy = uz * vx - ux * vz,
      cz = ux * vy - uy * vx;
    const n = this.n;
    const d = cx * n[a * 3] + cy * n[a * 3 + 1] + cz * n[a * 3 + 2];
    if (d >= 0) this.i.push(a, b, c);
    else this.i.push(a, c, b);
  }
  quad(a, b, c, d) {
    this.face(a, b, c);
    this.face(a, c, d);
  }
  add(g, matrix, col, su = 1, sv = 1) {
    const pos = g.attributes.position,
      nor = g.attributes.normal,
      uv = g.attributes.uv;
    const base = this.count;
    _m3.getNormalMatrix(matrix);
    for (let k = 0; k < pos.count; k++) {
      _v.fromBufferAttribute(pos, k).applyMatrix4(matrix);
      _n.fromBufferAttribute(nor, k).applyMatrix3(_m3).normalize();
      this.p.push(_v.x, _v.y, _v.z);
      this.n.push(_n.x, _n.y, _n.z);
      this.u.push(uv ? uv.getX(k) * su : 0, uv ? uv.getY(k) * sv : 0);
      this.c.push(col.r, col.g, col.b);
    }
    if (g.index) for (let k = 0; k < g.index.count; k++) this.i.push(base + g.index.getX(k));
    else for (let k = 0; k < pos.count; k++) this.i.push(base + k);
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(this.u, 2));
    g.setAttribute("color", new T.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.count > 65535 ? new T.Uint32BufferAttribute(this.i, 1) : new T.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere();
    return g;
  }
}

const _box = new T.BoxGeometry(1, 1, 1);
const _mat = new T.Matrix4();
const _q = new T.Quaternion();
const _s = new T.Vector3();
const _p = new T.Vector3();
const _e = new T.Euler();

function box(b, x, y, z, sx, sy, sz, col, ry = 0, su = 0, sv = 0) {
  _mat.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(0, ry, 0)), _s.set(sx, sy, sz));
  b.add(_box, _mat, col, su || sx / 6, sv || sy / 12);
}

// Box spanning a to b with cross-section w (across, horizontal) by d.
const _ax = new T.Vector3(),
  _bx = new T.Vector3(),
  _cx = new T.Vector3(),
  _up = new T.Vector3();
function beam(b, a, c, w, d, col, upHint = null) {
  _ax.subVectors(c, a);
  const len = _ax.length();
  if (len < 1e-4) return;
  _ax.divideScalar(len);
  _up.copy(upHint ?? (Math.abs(_ax.y) > 0.9 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0)));
  _bx.crossVectors(_up, _ax).normalize();
  _cx.crossVectors(_ax, _bx).normalize();
  _mat.makeBasis(_bx, _ax, _cx);
  _mat.scale(_s.set(w, len, d));
  _mat.setPosition((a.x + c.x) / 2, (a.y + c.y) / 2, (a.z + c.z) / 2);
  b.add(_box, _mat, col, 0.2, len / 12);
}

function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i],
      [x1, z1] = pts[(i + 1) % pts.length];
    a += x0 * z1 - x1 * z0;
  }
  return a / 2;
}

// Vertical prism walls of a closed xz outline, smooth across gentle bends,
// u by perimeter, v by height, plus optional top and bottom caps.
function prism(b, src, y0, y1, col, opt = {}) {
  const pts = signedArea(src) < 0 ? [...src].reverse() : src;
  const n = pts.length;
  const su = opt.su ?? 6,
    sv = opt.sv ?? 12;
  const en = [];
  for (let i = 0; i < n; i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[(i + 1) % n];
    const dx = bx - ax,
      dz = bz - az,
      l = Math.hypot(dx, dz) || 1;
    en.push([dz / l, -dx / l, l]);
  }
  let u = 0;
  for (let i = 0; i < n; i++) {
    const e = en[i],
      prev = en[(i + n - 1) % n],
      next = en[(i + 1) % n];
    const nA = e[0] * prev[0] + e[1] * prev[1] > 0.72 ? norm2(e[0] + prev[0], e[1] + prev[1]) : [e[0], e[1]];
    const nB = e[0] * next[0] + e[1] * next[1] > 0.72 ? norm2(e[0] + next[0], e[1] + next[1]) : [e[0], e[1]];
    const [ax, az] = pts[i],
      [bx, bz] = pts[(i + 1) % n];
    const u1 = u + e[2] / su;
    const a0 = b.vert(ax, y0, az, nA[0], 0, nA[1], u, y0 / sv, col);
    const b0 = b.vert(bx, y0, bz, nB[0], 0, nB[1], u1, y0 / sv, col);
    const b1 = b.vert(bx, y1, bz, nB[0], 0, nB[1], u1, y1 / sv, col);
    const a1 = b.vert(ax, y1, az, nA[0], 0, nA[1], u, y1 / sv, col);
    b.quad(a0, b0, b1, a1);
    u = opt.wrap ? u1 % 1 : u1;
  }
  if (opt.top !== false) cap(b, pts, y1, 1, opt.capCol ?? col);
  if (opt.bottom) cap(b, pts, y0, -1, opt.capCol ?? col);
}

function norm2(x, z) {
  const l = Math.hypot(x, z) || 1;
  return [x / l, z / l];
}

function cap(b, pts, y, dir, col) {
  const contour = pts.map(([x, z]) => new T.Vector2(x, z));
  const tris = T.ShapeUtils.triangulateShape(contour, []);
  const base = pts.map(([x, z]) => b.vert(x, y, z, 0, dir, 0, x / 8, z / 8, col));
  for (const [a, c, d] of tris) b.face(base[a], base[c], base[d]);
}

// Outline offset along the vertex bisectors (fine for the convex-ish Y).
function offset(src, d) {
  const pts = signedArea(src) < 0 ? [...src].reverse() : src;
  const n = pts.length;
  return pts.map((p, i) => {
    const a = pts[(i + n - 1) % n],
      c = pts[(i + 1) % n];
    const n1 = norm2(p[1] - a[1], -(p[0] - a[0])),
      n2 = norm2(c[1] - p[1], -(c[0] - p[0]));
    const m = norm2(n1[0] + n2[0], n1[1] + n2[1]);
    const k = Math.max(0.35, m[0] * n1[0] + m[1] * n1[1]);
    return [p[0] + (m[0] * d) / k, p[1] + (m[1] * d) / k];
  });
}

// Light strip along an outline at height y, outset slightly.
function strip(b, src, y, h, out, col) {
  const pts = offset(src, out);
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[(i + 1) % n];
    const [nx, nz] = norm2(bz - az, -(bx - ax));
    const a0 = b.vert(ax, y, az, nx, 0, nz, 0.5, 0.5, col);
    const b0 = b.vert(bx, y, bz, nx, 0, nz, 0.5, 0.5, col);
    const b1 = b.vert(bx, y + h, bz, nx, 0, nz, 0.5, 0.5, col);
    const a1 = b.vert(ax, y + h, az, nx, 0, nz, 0.5, 0.5, col);
    b.quad(a0, b0, b1, a1);
  }
}

// Parametric surface grid with computed normals, flipped to face `dir`.
function surface(b, nu, nv, fn, col, dir, su = 6, sv = 12) {
  const pos = [],
    uv = [],
    idx = [];
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const [x, y, z, uu, vv] = fn(i / nu, j / nv);
      pos.push(x, y, z);
      uv.push((uu ?? i / nu) / su, (vv ?? y) / sv);
    }
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i,
        c = a + nu + 1;
      idx.push(a, a + 1, c + 1, a, c + 1, c);
    }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const nr = g.attributes.normal;
  const mid = Math.floor((nv / 2) * (nu + 1) + nu / 2);
  if (nr.getX(mid) * dir[0] + nr.getY(mid) * dir[1] + nr.getZ(mid) * dir[2] < 0) {
    for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]];
    g.setIndex(idx);
    for (let k = 0; k < nr.count; k++) nr.setXYZ(k, -nr.getX(k), -nr.getY(k), -nr.getZ(k));
  }
  b.add(g, _mat.identity(), col);
  g.dispose();
}

// ---------------------------------------------------------------- textures

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new T.CanvasTexture(c);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  if (srgb) t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Burj curtain wall: one tile is 6 m wide by 12 m tall, six floors, with
// bright stainless fins and darker reflective glass, spandrels per floor.
function burjTextures(size) {
  const R = rng(43);
  const map = canvasTex(size, size * 2, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    // DC49 TOWER: cooler blue-steel glass for blue hour.
    grad.addColorStop(0, "#8498b4");
    grad.addColorStop(0.5, "#647b98");
    grad.addColorStop(1, "#8295b0");
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    const fl = h / 6,
      col = w / 6;
    for (let f = 0; f < 6; f++) {
      g.fillStyle = "#c9ced4";
      g.fillRect(0, f * fl, w, fl * 0.16);
      g.fillStyle = "rgba(255,255,255,0.08)";
      g.fillRect(0, f * fl + fl * 0.2, w, fl * 0.25);
    }
    for (let c = 0; c < 6; c++) {
      g.fillStyle = "#e6e8ea";
      g.fillRect(c * col, 0, Math.max(1, col * 0.14), h);
      g.fillStyle = "#4b5868";
      g.fillRect(c * col + col * 0.14, 0, Math.max(1, col * 0.05), h);
    }
    for (let k = 0; k < 40; k++) {
      g.fillStyle = `rgba(30,40,60,${0.08 + R() * 0.12})`;
      g.fillRect(Math.floor(R() * 6) * col, Math.floor(R() * 6) * fl + fl * 0.16, col, fl * 0.84);
    }
    // Per-pane sky reflection: a tilted bright sweep, so neighbouring panes
    // catch the sky at slightly different angles (oil-canning).
    for (let f = 0; f < 6; f++)
      for (let c = 0; c < 6; c++) {
        const x = c * col + col * 0.19,
          y = f * fl + fl * 0.16,
          pw = col * 0.81,
          ph = fl * 0.84;
        const t = R();
        const sweep = g.createLinearGradient(x, y + ph * t, x + pw, y + ph * (1 - t));
        sweep.addColorStop(0, "rgba(255,255,255,0)");
        sweep.addColorStop(0.45 + R() * 0.1, `rgba(235,240,250,${0.06 + R() * 0.1})`);
        sweep.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = sweep;
        g.fillRect(x, y, pw, ph);
        // Recessed shadow under the spandrel and beside the fin.
        g.fillStyle = "rgba(20,28,40,0.35)";
        g.fillRect(x, y, pw, Math.max(1, fl * 0.04));
        g.fillRect(x, y, Math.max(1, col * 0.03), ph);
      }
  });
  // Relief: fins stand proud, spandrels mid, glass recessed.
  const bump = canvasTex(
    size / 2,
    size,
    (g, w, h) => {
      g.fillStyle = "#202020";
      g.fillRect(0, 0, w, h);
      const fl = h / 6,
        col = w / 6;
      g.fillStyle = "#808080";
      for (let f = 0; f < 6; f++) g.fillRect(0, f * fl, w, fl * 0.16);
      g.fillStyle = "#ffffff";
      for (let c = 0; c < 6; c++) g.fillRect(c * col, 0, Math.max(1, col * 0.14), h);
    },
    false,
  );
  const emit = canvasTex(size / 2, size, (g, w, h) => {
    g.fillStyle = "#000";
    g.fillRect(0, 0, w, h);
    const fl = h / 6,
      col = w / 6;
    // DC49 TOWER: blue-hour occupancy. Floors are lit or dark in runs (one
    // dark floor in three), lit floors are broken into clusters of offices,
    // mostly warm with a few cooler white ones. The emissive colour is white,
    // so the hue is painted here.
    for (let f = 0; f < 6; f++) {
      const floorOn = R() > 0.3;
      let run = R() < 0.5;
      for (let c = 0; c < 6; c++) {
        if (R() < 0.35) run = !run;
        if (!floorOn || !run) continue;
        const v = 150 + Math.floor(R() * 100);
        const cool = R() < 0.18;
        g.fillStyle = cool ? `rgb(${Math.floor(v * 0.86)},${Math.floor(v * 0.8)},${Math.floor(v * 0.66)})` : `rgb(${v},${Math.floor(v * 0.5)},${Math.floor(v * 0.18)})`;
        g.fillRect(c * col + col * 0.2, f * fl + fl * 0.22, col * 0.78, fl * 0.7);
      }
    }
    // Cool vertical ribs: a faint blue-white line on each stainless fin.
    g.fillStyle = "rgb(34,52,78)";
    for (let c = 0; c < 6; c++) g.fillRect(c * col, 0, Math.max(1, col * 0.1), h);
  });
  return { map, emit, bump };
}

// Warm lobby glass: mullion grid over glowing interior with floor slabs.
function warmGlassTextures(size) {
  const R = rng(7);
  const map = canvasTex(size, size, (g, w, h) => {
    g.fillStyle = "#3d4650";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#cfd3d6";
    for (let c = 0; c < 8; c++) g.fillRect((c * w) / 8, 0, Math.max(1, w / 64), h);
    for (let r = 0; r < 4; r++) g.fillRect(0, (r * h) / 4, w, Math.max(1, h / 80));
  });
  const emit = canvasTex(size, size, (g, w, h) => {
    const grad = g.createLinearGradient(0, h, 0, 0);
    grad.addColorStop(0, "#ffcf8a");
    grad.addColorStop(1, "#d98a45");
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#3a2410";
    for (let c = 0; c < 8; c++) g.fillRect((c * w) / 8, 0, Math.max(1, w / 64), h);
    for (let r = 0; r < 4; r++) g.fillRect(0, (r * h) / 4, w, Math.max(2, h / 40));
    for (let k = 0; k < 18; k++) {
      g.fillStyle = `rgba(255,240,200,${0.25 + R() * 0.4})`;
      g.beginPath();
      g.arc(R() * w, ((Math.floor(R() * 4) + 0.12) * h) / 4, w / 50, 0, TAU);
      g.fill();
    }
  });
  return { map, emit };
}

// Skyline facade: one tile is 8 x 8 m, two 4 m floors of continuous ribbon
// glazing over pale spandrels, so towers read as horizontal glass lines that
// the vertex tint turns amber, bronze, teal or blue. Lit windows run in
// ribbons along a floor rather than as scattered speckle.
function skylineTextures(size) {
  const R = rng(99);
  const map = canvasTex(size, size, (g, w, h) => {
    const fl = h / 2;
    for (let f = 0; f < 2; f++) {
      const y = f * fl;
      g.fillStyle = "#c4c6c8";
      g.fillRect(0, y, w, fl * 0.22);
      g.fillStyle = "#e8e8e6";
      g.fillRect(0, y, w, Math.max(1, fl * 0.04));
      const grad = g.createLinearGradient(0, y + fl * 0.22, 0, y + fl);
      grad.addColorStop(0, "#3c4552");
      grad.addColorStop(0.55, "#5d6878");
      grad.addColorStop(1, "#8793a2");
      g.fillStyle = grad;
      g.fillRect(0, y + fl * 0.22, w, fl * 0.78);
    }
    g.fillStyle = "rgba(220,224,228,0.55)";
    for (let c = 0; c < 4; c++) g.fillRect((c * w) / 4, 0, Math.max(1, w / 128), h);
  });
  const emit = canvasTex(size, size, (g, w, h) => {
    g.fillStyle = "#000";
    g.fillRect(0, 0, w, h);
    const fl = h / 2,
      bays = 8;
    for (let f = 0; f < 2; f++) {
      let c = Math.floor(R() * 3);
      while (c < bays) {
        const run = 1 + Math.floor(R() * 4);
        if (R() < 0.55) {
          const v = 120 + Math.floor(R() * 110);
          g.fillStyle = R() < 0.75 ? `rgb(${v},${Math.floor(v * 0.72)},${Math.floor(v * 0.4)})` : `rgb(${Math.floor(v * 0.7)},${Math.floor(v * 0.85)},${v})`;
          g.fillRect((c * w) / bays, f * fl + fl * 0.3, (Math.min(run, bays - c) * w) / bays, fl * 0.62);
        }
        c += run + Math.floor(R() * 3);
      }
    }
  });
  return { map, emit };
}

// Opera glazing: dark teal glass, a 6 m by 12 m tile of three floors with
// slim mullions; the emissive shows the warm lit interior behind it.
function tealGlassTextures(size) {
  const R = rng(311);
  const map = canvasTex(size, size * 2, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#14464c");
    grad.addColorStop(0.5, "#1e5a60");
    grad.addColorStop(1, "#0f3a40");
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    const bw = w / 4,
      fh = h / 3;
    // Each pane reflects the sky at its own slight angle.
    for (let f = 0; f < 3; f++)
      for (let c = 0; c < 4; c++) {
        const x = c * bw,
          y = f * fh;
        const t = R();
        const sweep = g.createLinearGradient(x, y + fh * t, x + bw, y + fh * (1 - t));
        sweep.addColorStop(0, "rgba(170,225,225,0)");
        sweep.addColorStop(0.4 + R() * 0.2, `rgba(175,225,228,${0.08 + R() * 0.14})`);
        sweep.addColorStop(1, "rgba(170,225,225,0)");
        g.fillStyle = sweep;
        g.fillRect(x, y, bw, fh);
        // Interior depth: dark ceiling void under each slab, fading down.
        const deep = g.createLinearGradient(0, y, 0, y + fh * 0.35);
        deep.addColorStop(0, "rgba(4,18,22,0.55)");
        deep.addColorStop(1, "rgba(4,18,22,0)");
        g.fillStyle = deep;
        g.fillRect(x, y, bw, fh * 0.35);
      }
    // Floor slab spandrels: opaque fritted band with a bright nosing.
    for (let f = 0; f < 3; f++) {
      const y = f * fh;
      g.fillStyle = "#0b2c31";
      g.fillRect(0, y, w, fh * 0.09);
      g.fillStyle = "#c8d6d6";
      g.fillRect(0, y, w, Math.max(2, h / 110));
      g.fillStyle = "rgba(0,0,0,0.35)";
      g.fillRect(0, y + fh * 0.09, w, Math.max(1, h / 200));
    }
    // Mullions with a recessed shadow on one side and a lit edge on the other.
    for (let c = 0; c < 4; c++) {
      const x = c * bw,
        mw = Math.max(1, w / 64);
      g.fillStyle = "rgba(0,10,12,0.5)";
      g.fillRect(x + mw, 0, Math.max(1, mw * 0.8), h);
      g.fillStyle = "#a9bcbd";
      g.fillRect(x, 0, mw, h);
      g.fillStyle = "rgba(255,255,255,0.45)";
      g.fillRect(x, 0, Math.max(1, mw * 0.35), h);
    }
  });
  // Relief: mullions and slab nosings proud of the recessed panes.
  const bump = canvasTex(
    size / 2,
    size,
    (g, w, h) => {
      g.fillStyle = "#1a1a1a";
      g.fillRect(0, 0, w, h);
      g.fillStyle = "#909090";
      for (let f = 0; f < 3; f++) g.fillRect(0, (f * h) / 3, w, (h / 3) * 0.09);
      g.fillStyle = "#ffffff";
      for (let c = 0; c < 4; c++) g.fillRect((c * w) / 4, 0, Math.max(1, w / 48), h);
    },
    false,
  );
  const emit = canvasTex(size / 2, size, (g, w, h) => {
    g.fillStyle = "#000";
    g.fillRect(0, 0, w, h);
    for (let f = 0; f < 3; f++) {
      const y = (f * h) / 3;
      const grad = g.createLinearGradient(0, y + h / 3, 0, y);
      grad.addColorStop(0, "rgba(255,190,110,0.85)");
      grad.addColorStop(0.35, "rgba(170,110,55,0.35)");
      grad.addColorStop(1, "rgba(30,20,10,0)");
      g.fillStyle = grad;
      g.fillRect(0, y, w, h / 3);
      for (let k = 0; k < 4; k++) {
        g.fillStyle = `rgba(255,235,190,${0.4 + R() * 0.4})`;
        g.fillRect(R() * w, y + h / 3 - h / 26, w / 30, h / 40);
      }
    }
    // Interior columns and a back-of-house wall read as silhouettes.
    g.fillStyle = "rgba(0,0,0,0.7)";
    for (let k = 0; k < 3; k++) g.fillRect(R() * w, 0, w / 22, h);
    g.fillStyle = "#000";
    for (let c = 0; c < 4; c++) g.fillRect((c * w) / 4, 0, Math.max(1, w / 48), h);
    for (let f = 0; f < 3; f++) g.fillRect(0, (f * h) / 3, w, (h / 3) * 0.09);
  });
  return { map, emit, bump };
}

// Opera roof: white standing-seam aluminium. One tile is 4 m across by 8 m
// along the hull; seams every 0.5 m run bow to stern, a transverse joint at
// the tile edge, panels alternate faintly in tone and carry dust streaks so
// the long roof reads as a fine striped skin. Returns colour and relief.
function roofTextures(size) {
  const R = rng(512);
  const seams = 8;
  // DC45: narrow tone range and soft seams so the skin reads as one roof.
  const tones = Array.from({ length: seams }, () => 238 + Math.floor(R() * 8));
  const map = canvasTex(size, size * 2, (g, w, h) => {
    const pw = w / seams;
    for (let s = 0; s < seams; s++) {
      const v = tones[s];
      const grad = g.createLinearGradient(s * pw, 0, (s + 1) * pw, 0);
      grad.addColorStop(0, `rgb(${v - 10},${v - 10},${v - 14})`);
      grad.addColorStop(0.5, `rgb(${v},${v},${v - 4})`);
      grad.addColorStop(1, `rgb(${v - 6},${v - 6},${v - 10})`);
      g.fillStyle = grad;
      g.fillRect(s * pw, 0, pw, h);
    }
    // Dust streaks running down the slope along the seams.
    for (let k = 0; k < 26; k++) {
      const x = R() * w,
        y = R() * h;
      g.fillStyle = `rgba(120,110,95,${0.03 + R() * 0.06})`;
      g.fillRect(x, y, Math.max(1, w / 120), h * (0.1 + R() * 0.4));
    }
    // Standing seams: shadow line then bright crest.
    for (let s = 0; s < seams; s++) {
      const x = s * pw;
      g.fillStyle = "#cdcac2";
      g.fillRect(x, 0, Math.max(1, w / 128), h);
      g.fillStyle = "#f8f8f6";
      g.fillRect(x + Math.max(1, w / 128), 0, Math.max(1, w / 160), h);
    }
    // Transverse panel joint with a drip shadow.
    g.fillStyle = "#a8a59d";
    g.fillRect(0, 0, w, Math.max(1, h / 256));
    g.fillStyle = "rgba(90,85,75,0.18)";
    g.fillRect(0, Math.max(1, h / 256), w, Math.max(2, h / 90));
  });
  const bump = canvasTex(
    size / 2,
    size,
    (g, w, h) => {
      g.fillStyle = "#606060";
      g.fillRect(0, 0, w, h);
      const pw = w / seams;
      for (let s = 0; s < seams; s++) {
        const grad = g.createLinearGradient(s * pw, 0, (s + 1) * pw, 0);
        grad.addColorStop(0, "#ffffff");
        grad.addColorStop(0.08, "#505050");
        grad.addColorStop(0.5, "#6a6a6a");
        grad.addColorStop(0.92, "#505050");
        grad.addColorStop(1, "#ffffff");
        g.fillStyle = grad;
        g.fillRect(s * pw, 0, pw, h);
      }
      g.fillStyle = "#303030";
      g.fillRect(0, 0, w, Math.max(1, h / 200));
    },
    false,
  );
  return { map, bump };
}

// Lit signage atlas: row 0 Dubai Opera, row 1 Burj Khalifa, Arabic and
// English, warm letters on dark bronze.
function signTexture(w) {
  const h = w / 2;
  return canvasTex(w, h, (g) => {
    const rows = [
      ["DUBAI OPERA", "دبي أوبرا"],
      ["BURJ KHALIFA", "برج خليفة"],
    ];
    for (let r = 0; r < 2; r++) {
      const y = (r * h) / 2,
        rh = h / 2;
      g.fillStyle = "#1c1612";
      g.fillRect(0, y, w, rh);
      g.fillStyle = "#6b5232";
      g.fillRect(0, y, w, rh * 0.05);
      g.fillRect(0, y + rh * 0.95, w, rh * 0.05);
      g.fillStyle = "#ffd7a0";
      g.textBaseline = "middle";
      g.textAlign = "center";
      g.font = `600 ${Math.floor(rh * 0.36)}px Georgia, "Times New Roman", serif`;
      g.fillText(rows[r][0], w * 0.32, y + rh * 0.52);
      g.font = `600 ${Math.floor(rh * 0.42)}px "Geeza Pro", "Noto Naskh Arabic", "Arial", sans-serif`;
      g.fillText(rows[r][1], w * 0.78, y + rh * 0.5);
      g.fillStyle = "#c79a5c";
      g.fillRect(w * 0.6, y + rh * 0.25, Math.max(1, w * 0.003), rh * 0.5);
    }
  });
}

// Flat sign quad facing n, text running along `right`, atlas row `row`.
function signQuad(b, cx, cy, cz, rx, rz, w, h, row) {
  const nx = -rz,
    nz = rx; // facing the viewer whose right is (rx, rz)
  const col = new T.Color(1, 1, 1);
  const v0 = 1 - (row + 1) / 2,
    v1 = 1 - row / 2;
  const hw = w / 2;
  const a = b.vert(cx - rx * hw, cy - h / 2, cz - rz * hw, nx, 0, nz, 0, v0, col);
  const c = b.vert(cx + rx * hw, cy - h / 2, cz + rz * hw, nx, 0, nz, 1, v0, col);
  const d = b.vert(cx + rx * hw, cy + h / 2, cz + rz * hw, nx, 0, nz, 1, v1, col);
  const e = b.vert(cx - rx * hw, cy + h / 2, cz - rz * hw, nx, 0, nz, 0, v1, col);
  b.quad(a, c, d, e);
}

// ---------------------------------------------------------------- Burj

// Y plan: three wings with rounded tips around the core, CCW in (x, z).
function yOutline(cx, cz, L, hw, theta0, seg) {
  const pts = [];
  const rIn = hw / Math.sin(Math.PI / 3);
  for (let w = 0; w < 3; w++) {
    const th = theta0 + (w * TAU) / 3;
    pts.push([cx + Math.cos(th - Math.PI / 3) * rIn, cz + Math.sin(th - Math.PI / 3) * rIn]);
    const tx = cx + Math.cos(th) * L[w],
      tz = cz + Math.sin(th) * L[w];
    for (let k = 0; k <= seg; k++) {
      const a = th - Math.PI / 2 + (Math.PI * k) / seg;
      pts.push([tx + Math.cos(a) * hw, tz + Math.sin(a) * hw]);
    }
  }
  return pts;
}

function buildBurj(B, mobile) {
  const { glass, metal, warm, lamp, beacon } = B;
  const cx = BURJ.x,
    cz = BURJ.z;
  // Wing 0 points south-east to the lake and the fountain.
  const theta0 = Math.atan2(90, 123);
  const seg = mobile ? 5 : 8;
  const steel = new T.Color(0.82, 0.84, 0.86);
  const stone = new T.Color(0.78, 0.72, 0.64);
  const dark = new T.Color(0.32, 0.34, 0.38);
  const white = new T.Color(1, 1, 1);
  const rim = new T.Color(2.4, 1.45, 0.62);
  const rimSoft = new T.Color(1.5, 0.95, 0.5);
  const louvre = new T.Color(0.22, 0.25, 0.3);
  const silver = new T.Color(1.05, 1.1, 1.2);
  // DC49 TOWER: cool vertical ribs and a restrained warm ledge every third tier.
  const rib = new T.Color(0.78, 0.95, 1.3);
  const ledge = new T.Color(0.55, 0.62, 0.75);
  const spireLit = new T.Color(1.3, 1.45, 1.7);

  // Layered podium: stepped stone plinth, glazed lobby, roof slab, upper
  // stone storey; the tower wings rise out of it.
  const podium = [
    [0, 0.4, 21.6, 9.6, stone, metal],
    [0.4, 0.8, 20.8, 8.8, stone, metal],
    [0.8, 1.2, 20, 8, stone, metal],
  ];
  for (const [y0, y1, L, hw, col, b] of podium) prism(b, yOutline(cx, cz, [L, L, L], hw, theta0, seg), y0, y1, col);
  // DC49 TOWER: dark shadow reveals between the plinth steps and a low warm
  // grazing uplight along the top step, so the layers read at blue hour.
  for (const [y, L, hw] of [
    [0.4, 21.6, 9.6],
    [0.8, 20.8, 8.8],
  ])
    strip(metal, yOutline(cx, cz, [L, L, L], hw, theta0, seg), y - 0.06, 0.06, 0.03, dark);
  strip(lamp, yOutline(cx, cz, [20, 20, 20], 8, theta0, seg), 1.12, 0.08, 0.03, rimSoft);
  prism(warm, yOutline(cx, cz, [18.6, 18.6, 18.6], 7.4, theta0, seg), 1.2, 7, white, { su: 8, sv: 6, top: false });
  prism(metal, yOutline(cx, cz, [19.6, 19.6, 19.6], 8.1, theta0, seg), 7, 7.8, steel, { bottom: true });
  strip(lamp, yOutline(cx, cz, [19.6, 19.6, 19.6], 8.1, theta0, seg), 6.95, 0.18, 0.05, rimSoft);
  prism(metal, yOutline(cx, cz, [17.2, 17.2, 17.2], 6.9, theta0, seg), 7.8, 12, stone);
  prism(warm, yOutline(cx, cz, [17.5, 17.5, 17.5], 7.1, theta0, seg), 9, 11, white, { su: 8, sv: 6, top: false });
  // Upper storey: shadow reveal under the windows, steel coping on the
  // parapet with a soft uplight line.
  strip(metal, yOutline(cx, cz, [17.2, 17.2, 17.2], 6.9, theta0, seg), 8.55, 0.14, 0.04, dark);
  prism(metal, yOutline(cx, cz, [17.5, 17.5, 17.5], 7.2, theta0, seg), 12, 12.35, steel, { bottom: true });
  strip(lamp, yOutline(cx, cz, [17.5, 17.5, 17.5], 7.2, theta0, seg), 11.82, 0.1, 0.04, rimSoft);
  // Lobby mullion piers around the glass storey.
  {
    const ring = offset(yOutline(cx, cz, [18.6, 18.6, 18.6], 7.4, theta0, seg), 0.12);
    for (let i = 0; i < ring.length; i += 1) box(metal, ring[i][0], 4.1, ring[i][1], 0.3, 5.8, 0.3, steel);
    // DC45: transom across the lobby glass, silver blade pilasters on the
    // upper stone storey.
    strip(metal, yOutline(cx, cz, [18.6, 18.6, 18.6], 7.4, theta0, seg), 4.5, 0.16, 0.08, dark);
    const up = offset(yOutline(cx, cz, [17.5, 17.5, 17.5], 7.1, theta0, seg), 0.1);
    for (let i = 0; i < up.length; i += 2) box(lamp, up[i][0], 10, up[i][1], 0.18, 4.0, 0.18, silver);
  }
  // Secondary lobbies on the two inland wings: glass vestibule, canopy with
  // downlights, dark fascia and steel posts.
  for (const w of [1, 2]) {
    const th = theta0 + (w * TAU) / 3;
    const dx = Math.cos(th),
      dz = Math.sin(th);
    const ry = -th + Math.PI / 2;
    const at = (o, s) => [cx + dx * o - dz * s, cz + dz * o + dx * s];
    let [px, pz] = at(27.3, 0);
    box(warm, px, 2.6, pz, 6, 2.8, 2.8, white, ry, 0.8, 0.5);
    box(metal, px, 4.1, pz, 6.4, 0.2, 2.8, dark, ry);
    [px, pz] = at(29, 0);
    box(metal, px, 4.9, pz, 8.4, 0.45, 5.4, steel, ry);
    [px, pz] = at(31.65, 0);
    box(metal, px, 4.9, pz, 8.4, 0.9, 0.2, dark, ry);
    for (const s of [-2.6, 0, 2.6]) {
      [px, pz] = at(29.6, s);
      box(lamp, px, 4.65, pz, 0.45, 0.04, 0.45, rim);
    }
    for (const s of [-3.8, 3.8]) {
      [px, pz] = at(31, s);
      box(metal, px, 2.4, pz, 0.35, 4.8, 0.35, steel);
    }
  }

  // Entrance canopy and porte-cochere on the lake wing.
  {
    const th = theta0;
    const dx = Math.cos(th),
      dz = Math.sin(th);
    const ex = cx + dx * 28,
      ez = cz + dz * 28;
    box(metal, ex, 5.4, ez, 13, 0.55, 10, steel, -th + Math.PI / 2);
    box(metal, ex, 5.05, ez, 12.4, 0.2, 9.4, dark, -th + Math.PI / 2);
    for (let i = -2; i <= 2; i++)
      for (let j = -1; j <= 1; j++) {
        const px = ex + dx * j * 3 - dz * i * 2.4,
          pz = ez + dz * j * 3 + dx * i * 2.4;
        box(lamp, px, 4.92, pz, 0.5, 0.05, 0.5, rim);
      }
    for (const s of [-1, 1]) {
      const px = ex + dx * 4 - dz * s * 5.5,
        pz = ez + dz * 4 + dx * s * 5.5;
      box(metal, px, 2.6, pz, 0.45, 5.2, 0.45, steel);
    }
    const ry = -th + Math.PI / 2;
    const at = (o, s) => [cx + dx * o - dz * s, cz + dz * o + dx * s];
    // Canopy fascia with the lit name sign, facing the lake approach.
    {
      const [fx, fz] = at(33.1, 0);
      box(metal, fx, 5.35, fz, 13, 1.25, 0.3, dark, ry);
      const [sx, sz] = at(33.27, 0);
      signQuad(B.sign, sx, 5.35, sz, dz, -dx, 9.6, 1.05, 1);
    }
    // Glass entrance vestibule with twin revolving drums and bronze frames.
    {
      const [vx, vz] = at(28.9, 0);
      box(warm, vx, 2.975, vz, 9, 3.55, 2.6, white, ry, 1.2, 0.6);
      box(metal, vx, 4.85, vz, 9.6, 0.2, 3.1, dark, ry);
      for (const s of [-2.4, 2.4]) {
        const [rx, rz] = at(29.9, s);
        const g = new T.CylinderGeometry(1.15, 1.15, 3.2, mobile ? 10 : 16, 1, true);
        _mat.makeTranslation(rx, 2.8, rz);
        warm.add(g, _mat, white, 1, 0.6);
        g.dispose();
        box(metal, rx, 4.5, rz, 2.5, 0.2, 2.5, dark, ry);
        for (const k of [-1, 1]) {
          const [px, pz] = at(29.9, s + k * 1.15);
          box(metal, px, 2.8, pz, 0.12, 3.2, 0.12, steel);
        }
      }
      for (const s of [-4.5, 0, 4.5]) {
        const [px, pz] = at(30.25, s);
        box(metal, px, 2.975, pz, 0.22, 3.55, 0.22, dark, ry);
      }
    }
    // Forecourt steps down from the plinth, granite with bronze nosings,
    // flanked by low stone planters and a row of steel bollards.
    for (let k = 0; k < 3; k++) {
      const top = 0.9 - k * 0.3;
      const [px, pz] = at(31.6 + k * 0.8, 0);
      box(metal, px, top / 2, pz, 14 - k * 0.6, top, 0.8, stone, ry);
      const [nx, nz] = at(31.6 + k * 0.8 + 0.38, 0);
      box(metal, nx, top + 0.015, nz, 14 - k * 0.6, 0.03, 0.06, dark, ry);
    }
    for (const s of [-1, 1]) {
      const [px, pz] = at(33, s * 8.6);
      box(metal, px, 0.5, pz, 2.4, 1.0, 3.6, stone, ry);
      box(lamp, px, 1.02, pz, 2.2, 0.04, 3.4, new T.Color(0.25, 0.42, 0.18));
    }
    for (let i = -5; i <= 5; i++) {
      const [px, pz] = at(35.2, i * 1.6);
      box(metal, px, 0.45, pz, 0.24, 0.9, 0.24, steel);
      box(lamp, px, 0.86, pz, 0.26, 0.05, 0.26, rimSoft);
    }
  }

  // Tower body: 27 spiral setbacks, one wing at a time.
  const N = 27,
    L0 = 16,
    Lc = 3.6,
    TOPB = BURJ.body,
    yStart = 12;
  const tierY = (i) => yStart + (TOPB - yStart) * Math.pow(i / N, 0.9);
  for (let i = 0; i < N; i++) {
    const y0 = i === 0 ? 7.8 : tierY(i),
      y1 = tierY(i + 1);
    // DC49 TOWER: stronger stepped taper (SOM: the wings shed length in a
    // spiral and the wing width narrows with height toward the core).
    const hw = 6.2 - 3.0 * Math.pow(y1 / TOPB, 0.85);
    const L = [0, 1, 2].map((w) => {
      const j = Math.max(0, Math.floor((i - w + 2) / 3));
      return Lc + (L0 - Lc) * Math.pow(1 - j / 9.4, 1.05);
    });
    const out = yOutline(cx, cz, L, hw, theta0, seg);
    // Glass cools near the base and warms toward the sunlit crown.
    const k = y1 / TOPB;
    prism(glass, out, y0, y1, new T.Color(0.94 + 0.1 * k, 0.97 + 0.02 * k, 1.02 - 0.08 * k), { capCol: steel });
    // Mechanical floors: a dark louvre band with a steel sill every few tiers.
    if (i % 6 === 4) {
      prism(metal, offset(out, 0.06), y1 - 2.6, y1 - 1.0, louvre, { top: false });
      strip(metal, out, y1 - 2.7, 0.12, 0.1, steel);
    }
    // Setback ledge: steel band with a warm rim light.
    prism(metal, offset(out, 0.22), y1 - 0.55, y1 + 0.12, steel, { bottom: true });
    if (i % (mobile ? 2 : 1) === 0) strip(lamp, out, y1 - 0.7, 0.14, 0.26, i % 3 === 0 ? rimSoft : ledge);
    // Stainless fins on each wing nose.
    for (let w = 0; w < 3; w++) {
      const th = theta0 + (w * TAU) / 3;
      const tx = cx + Math.cos(th) * L[w],
        tz = cz + Math.sin(th) * L[w];
      for (const da of mobile ? [-0.7, 0, 0.7] : [-1.05, -0.55, 0, 0.55, 1.05]) {
        const a = th + da;
        const fx = tx + Math.cos(a) * (hw + 0.35),
          fz = tz + Math.sin(a) * (hw + 0.35);
        box(metal, fx, (y0 + y1) / 2, fz, 0.7, y1 - y0, 0.22, steel, -a + Math.PI / 2);
      }
      // DC45 luminous silver blades on the wing flanks.
      if (!mobile || i % 2 === 0)
        for (const da of [-1.35, 1.35]) {
          const a = th + da;
          box(lamp, tx + Math.cos(a) * (hw + 0.3), (y0 + y1) / 2, tz + Math.sin(a) * (hw + 0.3), 0.16, (y1 - y0) * 0.94, 0.3, rib, -a + Math.PI / 2);
        }
      // Tier crown on the wing that steps back above this tier: a steel drum
      // around the exposed nose with a silver rim light.
      if (i % 3 === w && i < N - 1) {
        const cr = circle(tx, tz, hw + 0.05, mobile ? 10 : 16);
        prism(metal, cr, y1 + 0.12, y1 + 1.0, steel);
        strip(lamp, cr, y1 + 0.92, 0.08, 0.06, silver);
      }
      // Vertical light line on every wing nose: a continuous cool rib that
      // carries the eye up the stepped taper (DC49 TOWER).
      {
        const fx = tx + Math.cos(th) * (hw + 0.6),
          fz = tz + Math.sin(th) * (hw + 0.6);
        box(lamp, fx, (y0 + y1) / 2, fz, 0.12, y1 - y0, 0.12, rib);
      }
    }
  }

  // Core shaft above the last wing: stepped finned drums.
  const drums = [
    [TOPB, 160, 4.6, 4.2],
    [160, 168, 4.0, 3.6],
    [168, 175, 3.4, 3.0],
    [175, 182, 2.8, 2.4],
  ];
  const rs = mobile ? 12 : 18;
  for (const [y0, y1, r0, r1] of drums) {
    const g = new T.CylinderGeometry(r1, r0, y1 - y0, rs, 1, false);
    _mat.makeTranslation(cx, (y0 + y1) / 2, cz);
    glass.add(g, _mat, white, (TAU * r0) / 6, (y1 - y0) / 12);
    g.dispose();
    prism(metal, circle(cx, cz, r1 + 0.3, rs), y1 - 0.4, y1 + 0.15, steel, { bottom: true });
    strip(lamp, circle(cx, cz, r1, rs), y1 - 0.55, 0.14, 0.32, rim);
    for (let k = 0; k < (mobile ? 6 : 12); k++) {
      const a = (k / (mobile ? 6 : 12)) * TAU + theta0;
      const rr = (r0 + r1) / 2 + 0.25;
      box(metal, cx + Math.cos(a) * rr, (y0 + y1) / 2, cz + Math.sin(a) * rr, 0.5, y1 - y0, 0.2, steel, -a + Math.PI / 2);
    }
  }
  // Spire: tapering steel mast with rings, then the needle.
  {
    // DC49 TOWER: slender mast and needle, lit by alternating cool rings and
    // three vertical light lines; still merged into metal + lamp batches.
    const g = new T.CylinderGeometry(0.7, 1.8, 22, 12, 1);
    _mat.makeTranslation(cx, 193, cz);
    metal.add(g, _mat, steel);
    g.dispose();
    const n = new T.CylinderGeometry(0.05, 0.5, 14, 8, 1);
    _mat.makeTranslation(cx, BURJ.top - 7, cz);
    metal.add(n, _mat, steel);
    n.dispose();
    const mastR = (y) => 1.8 - ((y - 182) / 22) * 1.1;
    let ring = 0;
    for (let y = 184; y < 204; y += 3.2, ring++) {
      const r = mastR(y) + 0.14;
      if (ring % 2) strip(lamp, circle(cx, cz, r - 0.1, 12), y, 0.3, 0.06, spireLit);
      else prism(metal, circle(cx, cz, r, 12), y, y + 0.3, dark, { bottom: true });
    }
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU;
      beam(metal, new T.Vector3(cx + Math.cos(a) * 2.2, 182, cz + Math.sin(a) * 2.2), new T.Vector3(cx + Math.cos(a) * 0.85, 204, cz + Math.sin(a) * 0.85), 0.18, 0.18, steel);
    }
    for (let k = 0; k < 3; k++) {
      const a = theta0 + (k / 3) * TAU;
      beam(lamp, new T.Vector3(cx + Math.cos(a) * 1.86, 182.5, cz + Math.sin(a) * 1.86), new T.Vector3(cx + Math.cos(a) * 0.76, 203.5, cz + Math.sin(a) * 0.76), 0.1, 0.1, spireLit);
      beam(lamp, new T.Vector3(cx + Math.cos(a) * 0.52, 204.5, cz + Math.sin(a) * 0.52), new T.Vector3(cx + Math.cos(a) * 0.1, 215.5, cz + Math.sin(a) * 0.1), 0.06, 0.06, rib);
    }
    // Observation deck glow ring around the second drum.
    strip(lamp, circle(cx, cz, 4.0, rs), 163, 0.5, 0.15, rim);
    box(beacon, cx, BURJ.top + 0.2, cz, 0.5, 0.5, 0.5, new T.Color(4, 0.25, 0.15));
    box(beacon, cx, 204.4, cz, 0.6, 0.4, 0.6, new T.Color(4, 0.25, 0.15));
  }
}

function circle(cx, cz, r, n) {
  const pts = [];
  for (let i = 0; i < n; i++) pts.push([cx + Math.cos((i / n) * TAU) * r, cz + Math.sin((i / n) * TAU) * r]);
  return pts;
}

// ---------------------------------------------------------------- Opera

function buildOpera(B, mobile) {
  const { metal, warm, lamp, teal, sign } = B;
  const X = OPERA.x,
    Z0 = OPERA.zBow,
    LEN = OPERA.zStern - OPERA.zBow;
  const Y0 = 4.6,
    CROWN = 1.4,
    LEAN = 6;
  const hull = new T.Color(0.95, 0.95, 0.94);
  const rib = new T.Color(0.97, 0.97, 0.96);
  const steel = new T.Color(0.8, 0.82, 0.85);
  const bronze = new T.Color(0.3, 0.24, 0.18);
  const stone = new T.Color(0.8, 0.74, 0.66);
  const white = new T.Color(1, 1, 1);
  const glow = new T.Color(2.2, 1.35, 0.6);

  // Dhow profile: the bow rises to a tall leaning prow, the roof sweeps down
  // to a low stern; the hull swells amidships.
  const W = (t) => 19.5 * Math.pow(Math.sin(Math.PI * (0.1 + 0.88 * t)), 0.5);
  const H = (t) => 11 + 20 * Math.pow(1 - t, 1.7);
  const xs = (t, h) => W(t) * (0.84 + 0.16 * Math.sin((h * Math.PI) / 2));
  const zs = (t, h) => Z0 + t * LEN - LEAN * h * Math.pow(1 - t, 3);
  const ys = (t, h) => Y0 + h * (H(t) - Y0);
  const roofY = (t, q) => H(t) + CROWN * (1 - q * q);
  const nt = mobile ? 22 : 40,
    nh = mobile ? 6 : 10,
    nx = mobile ? 8 : 14;

  // Hull sides and the leaning bow: dark teal glass. Roof and stern: white.
  for (const s of [-1, 1])
    surface(teal, nh, nt, (h, t) => [X + s * xs(t, h), ys(t, h), zs(t, h), t * LEN, ys(t, h)], white, [s, 0, 0]);
  // Roof: standing-seam skin; seams follow the hull taper toward the bow.
  surface(
    B.roof,
    nx,
    nt,
    (u, t) => {
      const q = u * 2 - 1;
      return [X + q * xs(t, 1), roofY(t, q), zs(t, 1), q * xs(t, 1), t * LEN];
    },
    hull,
    [0, 1, 0],
    4,
    8,
  );
  surface(
    teal,
    nx,
    nh,
    (u, h) => {
      const q = u * 2 - 1;
      const top = roofY(0, q);
      return [X + q * xs(0, h), Y0 + h * (top - Y0), zs(0, h), q * xs(0, h), Y0 + h * (top - Y0)];
    },
    white,
    [0, 0, -1],
  );
  surface(
    metal,
    nx,
    nh,
    (u, h) => {
      const q = u * 2 - 1;
      return [X + q * xs(1, h), Y0 + h * (roofY(1, q) - Y0), zs(1, h)];
    },
    hull,
    [0, 0, 1],
  );
  // Bow mullions follow the leaning glass; the central stem is heavier.
  const nm = mobile ? 6 : 10;
  for (let k = 0; k <= nm; k++) {
    const q = (k / nm) * 2 - 1;
    let prev = null;
    for (let j = 0; j <= nh; j++) {
      const h = j / nh;
      const p = new T.Vector3(X + q * xs(0, h), Y0 + h * (roofY(0, q) - Y0), zs(0, h) - 0.15);
      if (prev) beam(metal, prev, p, k * 2 === nm ? 0.7 : 0.22, k * 2 === nm ? 0.9 : 0.35, k * 2 === nm ? rib : steel);
      prev = p;
    }
  }
  // Bow transoms: three floor lines across the glass.
  for (const h of [0.28, 0.55, 0.8]) {
    let prev = null;
    for (let k = 0; k <= nx; k += mobile ? 2 : 1) {
      const q = (k / nx) * 2 - 1;
      const p = new T.Vector3(X + q * xs(0, h), Y0 + h * (roofY(0, q) - Y0), zs(0, h) - 0.2);
      if (prev) beam(metal, prev, p, 0.3, 0.25, steel, new T.Vector3(0, 0, -1));
      prev = p;
    }
  }

  // White ribs: the dhow frames standing proud of the glass, over the roof.
  const nr = mobile ? 14 : 28;
  for (let r = 1; r < nr; r++) {
    const t = r / nr;
    for (const s of [-1, 1]) {
      let prev = null;
      const rs = mobile ? 3 : 5;
      for (let j = 0; j <= rs; j++) {
        const h = j / rs;
        const p = new T.Vector3(X + s * (xs(t, h) + 0.35), ys(t, h), zs(t, h));
        if (prev) beam(metal, prev, p, 0.45, 0.8, rib, new T.Vector3(0, 0, 1));
        prev = p;
      }
    }
  }
  // DC45: the ribs stop at the gunwale; the roof itself is one smooth skin
  // (transverse roof ribs read as stripes from the street).
  // Gunwales along the roof edge, sill at the hull foot.
  for (const [q, hh, w] of [
    [-1, 1, 1.0],
    [1, 1, 1.0],
    [-1, 0, 0.9],
    [1, 0, 0.9],
  ]) {
    let prev = null;
    for (let j = 0; j <= nt; j++) {
      const t = j / nt;
      const y = hh ? roofY(t, q) + (q === 0 ? 0.3 : 0.15) : Y0 + 0.2;
      const p = new T.Vector3(X + q * (xs(t, hh) + (q ? 0.3 : 0)), y, zs(t, hh));
      if (prev) beam(metal, prev, p, w, 0.6, rib);
      prev = p;
    }
  }
  // Warm rim light under the gunwales, catching the sunset, with a dark
  // shadow reveal between the roof edge and the glass below it.
  const reveal = new T.Color(0.16, 0.17, 0.18);
  for (const s of [-1, 1]) {
    let prev = null,
      prevR = null;
    for (let j = 0; j <= nt; j += 2) {
      const t = j / nt;
      const p = new T.Vector3(X + s * (xs(t, 1) + 0.45), roofY(t, s) - 0.5, zs(t, 1));
      const r = new T.Vector3(X + s * (xs(t, 1) + 0.3), roofY(t, s) - 0.22, zs(t, 1));
      if (prev) beam(lamp, prev, p, 0.12, 0.12, glow);
      if (prevR) beam(metal, prevR, r, 0.5, 0.3, reveal);
      prev = p;
      prevR = r;
    }
  }
  // Layered cornice under the coping: a projecting white fascia band and a
  // dark drip line beneath it, so the roof edge reads as stepped mouldings.
  for (const s of [-1, 1]) {
    let pF = null,
      pD = null;
    for (let j = 0; j <= nt; j += 2) {
      const t = j / nt;
      const f = new T.Vector3(X + s * (xs(t, 1) + 0.55), roofY(t, s) - 0.95, zs(t, 1));
      const d = new T.Vector3(X + s * (xs(t, 1) + 0.38), roofY(t, s) - 1.3, zs(t, 1));
      if (pF) beam(metal, pF, f, 0.75, 0.45, rib);
      if (pD) beam(metal, pD, d, 0.4, 0.12, reveal);
      pF = f;
      pD = d;
    }
  }
  // Glazed skylight spine along the crown: a raised curb, two pitched teal
  // glass slopes with steel glazing bars, a ridge cap and glass gable ends.
  {
    const sk0 = 0.12,
      sk1 = 0.9,
      nsk = mobile ? 12 : 24;
    const SKW = 1.9,
      SKH = 1.15,
      CURB = 0.4;
    const foot = (t) => roofY(t, 0) + CURB;
    for (const s of [-1, 1])
      surface(
        teal,
        1,
        nsk,
        (u, v) => {
          const t = sk0 + (sk1 - sk0) * v;
          return [X + s * SKW * (1 - u), foot(t) + u * SKH, zs(t, 1), t * LEN, u * 2.2];
        },
        white,
        [s, 1, 0],
        3,
        6,
      );
    for (const s of [-1, 1]) {
      let prev = null;
      for (let j = 0; j <= nsk; j++) {
        const t = sk0 + ((sk1 - sk0) * j) / nsk;
        const p = new T.Vector3(X + s * (SKW + 0.12), roofY(t, 0) + CURB / 2 - 0.1, zs(t, 1));
        if (prev) beam(metal, prev, p, 0.4, CURB + 0.35, rib);
        prev = p;
      }
    }
    let prev = null;
    for (let j = 0; j <= nsk; j++) {
      const t = sk0 + ((sk1 - sk0) * j) / nsk;
      const top = new T.Vector3(X, foot(t) + SKH + 0.04, zs(t, 1));
      if (prev) beam(metal, prev, top, 0.34, 0.16, steel);
      prev = top;
      // Glazing bars from curb to ridge on each slope.
      for (const s of [-1, 1]) beam(metal, new T.Vector3(X + s * SKW, foot(t) + 0.03, zs(t, 1)), new T.Vector3(X, foot(t) + SKH + 0.03, zs(t, 1)), 0.12, 0.1, steel);
    }
    for (const [t, dz] of [
      [sk0, -1],
      [sk1, 1],
    ]) {
      const z = zs(t, 1),
        y = foot(t);
      const a = teal.vert(X - SKW, y, z, 0, 0, dz, 0, 0, white);
      const c = teal.vert(X + SKW, y, z, 0, 0, dz, 1.2, 0, white);
      const d = teal.vert(X, y + SKH, z, 0, 0, dz, 0.6, 0.2, white);
      teal.face(a, c, d);
      box(metal, X, roofY(t, 0) + CURB / 2 - 0.25, z + dz * 0.12, 2 * SKW + 0.64, CURB + 0.7, 0.3, rib);
    }
  }

  // Ground floor: recessed dark-glass lobby under the hull (warm interior,
  // ceiling voids and silhouettes from the teal atlas), soffit, plinth.
  const ring = [];
  for (let j = 0; j <= nt; j++) ring.push([X + xs(j / nt, 0), zs(j / nt, 0)]);
  for (let j = nt; j >= 0; j--) ring.push([X - xs(j / nt, 0), zs(j / nt, 0)]);
  const lobby = offset(ring, -1.4);
  prism(teal, lobby, 0.55, Y0, white, { su: 6, sv: 12, top: false });
  cap(metal, ring, Y0, -1, new T.Color(0.55, 0.5, 0.45));
  strip(lamp, ring, Y0 - 0.12, 0.12, -0.6, glow);
  prism(metal, offset(ring, 2.2), 0, 0.3, stone);
  prism(metal, offset(ring, 1.2), 0.3, 0.55, stone);
  for (let i = 0; i < lobby.length; i += 2) box(metal, lobby[i][0], (Y0 + 0.55) / 2, lobby[i][1], 0.35, Y0 - 0.55, 0.35, bronze);
  // Bronze transom and sill lines along the lobby glass.
  strip(metal, lobby, 3.55, 0.14, 0.08, bronze);
  strip(metal, lobby, 0.55, 0.22, 0.06, bronze);
  // Soffit downlights over the lobby walk.
  strip(lamp, offset(ring, -0.8), Y0 - 0.06, 0.05, 0, glow);

  // Side entrances: lit triple glass doors in a bronze portal under a deep
  // canopy, at three points along each side. A white colonnade at the hull
  // foot stands in front of the recessed glass between them.
  const sideAt = (t, s, out) => {
    const e = 0.01;
    const ddx = s * (xs(t + e, 0) - xs(t - e, 0)),
      ddz = zs(t + e, 0) - zs(t - e, 0);
    const l = Math.hypot(ddx, ddz) || 1;
    const dx = ddx / l,
      dz = ddz / l;
    const nx = s * dz,
      nz = -s * dx;
    const x0 = X + s * xs(t, 0),
      z0 = zs(t, 0);
    return { x: x0 + nx * out, z: z0 + nz * out, nx, nz, dx, dz, ry: Math.atan2(dx, dz) };
  };
  const doorTs = [0.24, 0.47, 0.7];
  for (const s of [-1, 1]) {
    for (const t of doorTs) {
      const c = sideAt(t, s, -1.4);
      const along = (o, n, y, sx, sy, sz, b, col, su, sv) => box(b, c.x + c.dx * o + c.nx * n, y, c.z + c.dz * o + c.nz * n, sx, sy, sz, col, c.ry, su, sv);
      for (const o of [-1.6, 0, 1.6]) {
        along(o, 0.1, 1.95, 0.06, 2.8, 1.45, warm, white, 0.3, 0.5);
        along(o, 0.16, 1.85, 0.05, 0.06, 1.0, metal, steel);
        along(o, 0.15, 0.78, 0.03, 0.26, 1.3, metal, bronze);
      }
      for (const o of [-2.45, -0.8, 0.8, 2.45]) along(o, 0.14, 1.95, 0.18, 2.8, 0.14, metal, bronze);
      along(0, 0.12, 3.5, 0.3, 0.6, 5.3, metal, bronze);
      for (const o of [-2.75, 2.75]) along(o, 0.25, 2.0, 0.5, 3.9, 0.45, metal, rib);
      // Canopy cantilevered past the hull, lit soffit, warm fascia line.
      along(0, 3.2, 4.3, 3.8, 0.6, 6.6, metal, steel);
      along(0, 5.12, 4.3, 0.06, 0.12, 6.6, lamp, glow);
      for (const o of [-2, 0, 2]) along(o, 3.0, 3.98, 0.5, 0.04, 0.5, lamp, glow);
    }
    for (let j = 2; j <= nt - 2; j += mobile ? 2 : 3) {
      const t = j / nt;
      if (doorTs.some((d) => Math.abs(d - t) < 0.07)) continue;
      const c = sideAt(t, s, -0.4);
      box(metal, c.x, (Y0 + 0.55) / 2, c.z, 0.55, Y0 - 0.55, 0.55, rib, c.ry);
      box(metal, c.x, Y0 - 0.2, c.z, 0.8, 0.25, 0.8, rib, c.ry);
    }
  }

  // Bow entrance: steps, bronze door portals, porch canopy with downlights,
  // columns and the lit name sign on the fascia.
  {
    const cz = Z0 - 2.5;
    for (let k = 0; k < 2; k++) {
      const top = 0.37 - k * 0.19;
      box(metal, X, top / 2, Z0 - 2.4 - k * 0.4, 24 - k * 0.8, top, 0.4, stone);
    }
    for (let i = -4; i <= 4; i++) {
      const dx = X + i * 2.6;
      box(metal, dx, 2.3, Z0 + 1.15, 2.3, 3.5, 0.3, bronze);
      box(warm, dx, 2.15, Z0 + 0.98, 1.8, 3.0, 0.06, white, 0, 0.3, 0.5);
      box(metal, dx, 2.15, Z0 + 0.94, 0.06, 3.0, 0.04, steel);
      // Push bars and a kick plate on each door leaf.
      box(metal, dx, 2.0, Z0 + 0.9, 1.3, 0.06, 0.06, steel);
      box(metal, dx, 0.82, Z0 + 0.93, 1.7, 0.28, 0.03, bronze);
    }
    // Glazed transom over the doors under a bronze head, piers between bays.
    box(warm, X, 4.32, Z0 + 1.0, 23.4, 0.44, 0.06, white, 0, 2.4, 0.15);
    box(metal, X, 4.62, Z0 + 1.05, 23.8, 0.16, 0.4, bronze);
    for (let i = -4; i <= 5; i++) box(metal, X + (i - 0.5) * 2.6, 2.4, Z0 + 0.9, 0.22, 4.4, 0.3, bronze);
    // Canopy soffit coffers: dark grid lines between the downlights.
    for (let i = -5; i <= 6; i++) box(metal, X + (i - 0.5) * 2.2, 5.02, cz, 0.08, 0.04, 6, bronze);
    box(metal, X, 5.02, cz - 0.1, 25, 0.04, 0.08, bronze);
    // Steel fascia trim lines on the porch canopy edge.
    for (const y of [4.72, 6.18]) box(metal, X, y, Z0 - 6.02, 26.4, 0.06, 0.08, steel);
    // Planters with clipped shrubs flank the steps.
    for (const s of [-1, 1]) {
      const px = X + s * 15.2,
        pz = Z0 - 3;
      box(metal, px, 0.5, pz, 2.4, 1.0, 3.6, stone);
      box(metal, px, 1.02, pz, 2.5, 0.06, 3.7, steel);
      box(lamp, px, 1.25, pz, 2.1, 0.45, 3.3, new T.Color(0.2, 0.36, 0.14));
    }
    box(metal, X, 5.4, cz, 26, 0.5, 6.5, steel);
    box(metal, X, 5.1, cz, 25, 0.14, 6, new T.Color(0.4, 0.38, 0.36));
    box(metal, X, 5.45, Z0 - 5.85, 26.2, 1.4, 0.3, bronze);
    signQuad(sign, X, 5.45, Z0 - 6.02, -1, 0, 12.5, 1.25, 0);
    for (let i = -5; i <= 5; i++) for (const dz of [-1.6, 1.4]) box(lamp, X + i * 2.2, 5.0, cz + dz, 0.45, 0.05, 0.45, glow);
    for (const i of [-11, -4, 4, 11]) {
      box(metal, X + i, 2.55, cz - 2.6, 0.4, 5.1, 0.4, steel);
      box(metal, X + i, 0.2, cz - 2.6, 0.9, 0.4, 0.9, stone);
    }
  }
  // East side sign on the hull facing the lake and the Burj.
  {
    const t = 0.45,
      h = 0.12;
    signQuad(sign, X + xs(t, h) + 1.3, ys(t, h) + 1.2, zs(t, h), 0, -1, 10, 1.0, 0);
    box(metal, X + xs(t, h) + 1.22, ys(t, h) + 1.2, zs(t, h), 0.12, 1.2, 10.3, bronze);
  }
  // Side canopies along the lobby band.
  for (const s of [-1, 1]) {
    let prev = null;
    for (let j = 3; j <= nt - 3; j++) {
      const t = j / nt;
      const p = new T.Vector3(X + s * (xs(t, 0) + 0.6), 4.2, zs(t, 0));
      if (prev) beam(metal, prev, p, 0.3, 2.6, steel, new T.Vector3(s, 0, 0));
      prev = p;
    }
  }
}

// ---------------------------------------------------------------- skyline

// Slanted roof: unit box whose top falls from -x (high) to +x (low).
const _wedge = (() => {
  const g = new T.BoxGeometry(1, 1, 1).toNonIndexed();
  const p = g.attributes.position;
  for (let k = 0; k < p.count; k++) if (p.getY(k) > 0) p.setY(k, 0.5 - (p.getX(k) + 0.5) * 0.7);
  g.computeVertexNormals();
  return g;
})();

function buildSkyline(B, mobile) {
  const { sky, lamp, beacon } = B;
  const R = rng(2026);
  const sites = [];
  const free = (x, z, r) => sites.every((s) => Math.hypot(s[0] - x, s[1] - z) > r + s[2]);
  // Clusters, by bearing from the centre (x east, z south): the Sheikh Zayed
  // Road wall north-west (tallest, densest, behind the Burj from the east),
  // DIFC to the north-east, Business Bay south across the canal, a lower
  // band west. A stratified filler ring closes the gaps between them.
  const clusters = [
    { a: -2.3, spread: 0.75, d0: 350, d1: 470, n: mobile ? 34 : 70, hm: 1.15 },
    { a: -0.8, spread: 0.45, d0: 360, d1: 540, n: mobile ? 12 : 24, hm: 1.0 },
    { a: 1.45, spread: 0.6, d0: 350, d1: 520, n: mobile ? 14 : 30, hm: 0.9 },
    { a: 2.9, spread: 0.45, d0: 370, d1: 560, n: mobile ? 9 : 16, hm: 0.8 },
  ];
  for (const c of clusters)
    for (let i = 0, tries = 0; i < c.n && tries < c.n * 8; tries++) {
      const a = c.a + (R() * 2 - 1) * c.spread * (0.6 + 0.4 * R());
      const d = c.d0 + Math.pow(R(), 0.8) * (c.d1 - c.d0);
      const x = Math.cos(a) * d,
        z = Math.sin(a) * d;
      const r = 9 + R() * 8;
      if (!free(x, z, r)) continue;
      // Taller near the cluster axis, lower at its edges.
      const core = 1 - Math.min(1, Math.abs(a - c.a) / c.spread);
      sites.push([x, z, r, c.hm * (0.55 + 0.45 * core + 0.25 * R())]);
      i++;
    }
  const fillN = mobile ? 30 : 56;
  for (let i = 0; i < fillN; i++) {
    for (let k = 0; k < 6; k++) {
      const a = ((i + 0.2 + R() * 0.6) / fillN) * TAU;
      const d = 380 + R() * 300;
      const x = Math.cos(a) * d,
        z = Math.sin(a) * d;
      const r = 9 + R() * 7;
      if (!free(x, z, r)) continue;
      sites.push([x, z, r, 0.5 + 0.3 * R()]);
      break;
    }
  }

  const tints = [
    new T.Color(0.98, 0.74, 0.46), // amber glass
    new T.Color(0.74, 0.58, 0.42), // bronze
    new T.Color(0.46, 0.72, 0.74), // teal
    new T.Color(0.52, 0.64, 0.88), // blue
    new T.Color(0.82, 0.84, 0.88), // silver
    new T.Color(0.4, 0.45, 0.54), // dark slate
    new T.Color(0.9, 0.8, 0.64), // sand stone
  ];
  const warmL = new T.Color(2.3, 1.45, 0.7);
  const coolL = new T.Color(1.1, 1.5, 2.1);
  const white = new T.Color(1.9, 1.85, 1.7);
  const steel = new T.Color(0.8, 0.82, 0.86);
  const red = new T.Color(4, 0.25, 0.15);
  const slab = (x, y0, y1, z, w, d, col, ry) => box(sky, x, (y0 + y1) / 2, z, w, y1 - y0, d, col, ry, w / 8, (y1 - y0) / 8);
  const ringLight = (x, y, z, w, d, col, ry) => box(lamp, x, y, z, w + 0.3, 0.45, d + 0.3, col, ry);
  const cylinder = (x, y0, y1, z, rTop, rBot, seg, col, ry) => {
    const g = new T.CylinderGeometry(rTop, rBot, y1 - y0, seg, 1);
    _mat.makeRotationY(ry).setPosition(x, (y0 + y1) / 2, z);
    sky.add(g, _mat, col, (TAU * rBot) / 8, (y1 - y0) / 8);
    g.dispose();
  };
  const seg = mobile ? 10 : 16;

  for (const [x, z, r, hm] of sites) {
    const h = Math.min(170, (34 + Math.pow(R(), 1.5) * 150) * hm + 12);
    const w = r * (1.1 + R() * 0.5),
      d = r * (1.0 + R() * 0.5);
    const col = tints[Math.floor(R() * tints.length)];
    const ry = R() * Math.PI;
    const lit = R() < 0.62 ? warmL : coolL;
    const type = Math.floor(R() * 8);
    let topY = h,
      crownW = w,
      crownD = d,
      round = false;
    // Podium at street level with a warm shopfront line.
    if (R() < (mobile ? 0.3 : 0.45)) {
      slab(x, 0, 9, z, w * 1.5, d * 1.4, tints[6], ry);
      box(lamp, x, 4.2, z, w * 1.5 + 0.3, 0.5, d * 1.4 + 0.3, warmL, ry);
    }
    if (type === 0) {
      // Stepped: three tiers.
      slab(x, 0, h * 0.6, z, w, d, col, ry);
      slab(x, h * 0.6, h * 0.84, z, w * 0.78, d * 0.78, col, ry);
      slab(x, h * 0.84, h, z, w * 0.55, d * 0.55, col, ry);
      ringLight(x, h * 0.6, z, w, d, lit, ry);
      ringLight(x, h * 0.84, z, w * 0.78, d * 0.78, lit, ry);
      crownW = w * 0.55;
      crownD = d * 0.55;
    } else if (type === 1) {
      // Round tower with a tapered drum and a lit halo crown.
      cylinder(x, 0, h * 0.88, z, w * 0.46, w * 0.5, seg, col, ry);
      cylinder(x, h * 0.88, h, z, w * 0.3, w * 0.42, seg, col, ry);
      strip(lamp, circle(x, z, w * 0.42, seg), h * 0.88 - 0.4, 0.5, 0.12, lit);
      round = true;
    } else if (type === 2) {
      // Slanted roof.
      slab(x, 0, h * 0.82, z, w, d, col, ry);
      _mat.compose(_p.set(x, h * 0.91, z), _q.setFromEuler(_e.set(0, ry, 0)), _s.set(w, h * 0.18, d));
      sky.add(_wedge, _mat, col, w / 8, (h * 0.18) / 8);
      ringLight(x, h * 0.82, z, w, d, lit, ry);
      topY = h;
    } else if (type === 3) {
      // Twisting tower in rotated slices.
      const n = mobile ? 6 : 10;
      for (let k = 0; k < n; k++) slab(x, (h * k) / n, (h * (k + 1)) / n + 0.05, z, w * 0.8, w * 0.8, col, ry + (k / n) * 1.3);
      crownW = crownD = w * 0.8;
    } else if (type === 4) {
      // Open crown frame over a flat roof.
      slab(x, 0, h * 0.9, z, w, d, col, ry);
      const fh = h * 0.1 + 4;
      const c = Math.cos(ry),
        s = Math.sin(ry);
      for (const [u, v] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        const px = x + (u * w * 0.48) * c + (v * d * 0.48) * s,
          pz = z - (u * w * 0.48) * s + (v * d * 0.48) * c;
        box(sky, px, h * 0.9 + fh / 2, pz, 0.8, fh, 0.8, steel, ry);
      }
      box(sky, x, h * 0.9 + fh - 0.4, z, w, 0.8, 0.8, steel, ry);
      box(sky, x, h * 0.9 + fh - 0.4, z, 0.8, 0.8, d, steel, ry);
      box(lamp, x, h * 0.9 + fh * 0.5, z, w * 0.5, fh * 0.7, d * 0.5, lit, ry);
      topY = h * 0.9 + fh;
    } else if (type === 5) {
      // Twin slabs joined by a sky bridge.
      const c = Math.cos(ry),
        s = Math.sin(ry);
      const off = w * 0.55;
      for (const k of [-1, 1]) slab(x + k * off * c, 0, h * (k < 0 ? 1 : 0.86), z - k * off * s, w * 0.6, d, col, ry);
      slab(x, h * 0.62, h * 0.67, z, w * 1.2, d * 0.5, steel, ry);
      box(lamp, x, h * 0.645, z, w * 1.21, 0.4, d * 0.51, lit, ry);
      crownW = w * 0.6;
    } else if (type === 6) {
      // Triangular tower with a chamfered crown.
      cylinder(x, 0, h * 0.86, z, w * 0.62, w * 0.62, 3, col, ry);
      cylinder(x, h * 0.86, h, z, w * 0.3, w * 0.62, 3, col, ry);
      round = true;
    } else {
      // Slender slab with a needle spire.
      slab(x, 0, h, z, w * 0.75, d, col, ry);
      crownW = w * 0.75;
    }
    // Horizontal amber or cool light lines across the facade.
    if (!round && type !== 3 && type !== 5 && R() < 0.55) {
      const n = 1 + Math.floor(R() * 3);
      const bw = type === 7 ? w * 0.75 : w;
      for (let k = 0; k < n; k++) ringLight(x, h * (0.15 + 0.4 * R()), z, bw, d, R() < 0.5 ? lit : white, ry);
    }
    // Crown light band.
    if (!round && type !== 2 && type !== 4) ringLight(x, h - 1.0, z, crownW, crownD, lit, ry);
    if ((type === 7 || R() < 0.22) && type !== 4 && type !== 2) {
      const sh = 14 + R() * 26;
      const g = new T.CylinderGeometry(0.15, 1.1, sh, 6, 1);
      _mat.makeTranslation(x, h + sh / 2, z);
      sky.add(g, _mat, steel);
      g.dispose();
      topY = h + sh;
    }
    if (topY > 100) box(beacon, x, topY + 0.4, z, 1.2, 1.2, 1.2, red);
  }

  // Low-rise fill along the base of the ring so no sky shows between towers.
  const baseN = mobile ? 22 : 44;
  for (let i = 0; i < baseN; i++) {
    const a = ((i + R() * 0.5) / baseN) * TAU;
    const d = 345 + R() * 40;
    const w = 26 + R() * 22,
      dd = 16 + R() * 12;
    const hh = 12 + R() * 22;
    const x = Math.cos(a) * d,
      z = Math.sin(a) * d;
    const col = tints[[1, 4, 5, 6][Math.floor(R() * 4)]];
    slab(x, 0, hh, z, w, dd, col, -a + Math.PI / 2);
    box(lamp, x, 4, z, w + 0.3, 0.5, dd + 0.3, warmL, -a + Math.PI / 2);
  }
}

// ---------------------------------------------------------------- build

export function buildHeroes(scene, mobile = false) {
  const group = new T.Group();
  group.name = "dubai-heroes";

  const bt = burjTextures(mobile ? 128 : 256);
  const wt = warmGlassTextures(mobile ? 128 : 256);
  const st = skylineTextures(mobile ? 64 : 128);
  const tt = tealGlassTextures(mobile ? 128 : 256);
  const rt = roofTextures(mobile ? 128 : 256);
  const signMap = signTexture(mobile ? 512 : 1024);
  const materials = {
    glass: new T.MeshStandardMaterial({
      vertexColors: true,
      map: bt.map,
      bumpMap: bt.bump,
      bumpScale: 0.6,
      emissiveMap: bt.emit,
      // DC49 TOWER: hue lives in the emissive map (warm offices, cool ribs).
      emissive: new T.Color(1, 1, 1),
      emissiveIntensity: 0.62,
      roughness: 0.16,
      metalness: 0.62,
      envMapIntensity: 1.25,
    }),
    metal: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.45, envMapIntensity: 1.0 }),
    warm: new T.MeshStandardMaterial({
      vertexColors: true,
      map: wt.map,
      emissiveMap: wt.emit,
      emissive: new T.Color(1, 1, 1),
      emissiveIntensity: 1.25,
      roughness: 0.2,
      metalness: 0.3,
    }),
    lamp: new T.MeshBasicMaterial({ vertexColors: true, toneMapped: true }),
    sky: new T.MeshStandardMaterial({
      vertexColors: true,
      map: st.map,
      emissiveMap: st.emit,
      emissive: new T.Color(1, 0.85, 0.65),
      emissiveIntensity: 0.75,
      roughness: 0.22,
      metalness: 0.5,
    }),
    beacon: new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    // Opera glazing: dark teal reflective glass over a warm lit interior.
    teal: new T.MeshStandardMaterial({
      vertexColors: true,
      map: tt.map,
      bumpMap: tt.bump,
      bumpScale: 0.5,
      emissiveMap: tt.emit,
      emissive: new T.Color(1, 0.8, 0.55),
      // DC49 TOWER: blue hour, the hull glass glows warmer from inside.
      emissiveIntensity: 1.15,
      roughness: 0.1,
      metalness: 0.7,
      envMapIntensity: 1.4,
    }),
    sign: new T.MeshBasicMaterial({ map: signMap, vertexColors: true, toneMapped: true }),
    // Opera roof: white standing-seam aluminium, satin, seams in relief.
    roof: new T.MeshStandardMaterial({
      vertexColors: true,
      map: rt.map,
      bumpMap: rt.bump,
      bumpScale: 0.4,
      roughness: 0.42,
      metalness: 0.22,
      envMapIntensity: 1.1,
    }),
  };
  const B = {};
  for (const k of Object.keys(materials)) B[k] = new Batch();

  buildBurj(B, mobile);
  // DC46 BURJ: the tower is built first, so in every batch its vertices and
  // indices are the leading [0, v) and [0, i) ranges (Opera and skyline
  // follow). Damage rewrites only that range; no extra draws.
  const burjEnd = {};
  for (const [k, b] of Object.entries(B)) burjEnd[k] = { v: b.count, i: b.i.length };
  buildOpera(B, mobile);
  buildSkyline(B, mobile);

  const meshes = {};
  for (const [k, b] of Object.entries(B)) {
    if (!b.count) continue;
    const m = new T.Mesh(b.geometry(), materials[k]);
    m.name = `dubai-heroes-${k}`;
    m.matrixAutoUpdate = false;
    m.castShadow = false;
    m.receiveShadow = k === "metal" || k === "glass" || k === "teal" || k === "roof";
    group.add(m);
    meshes[k] = m;
  }
  scene.add(group);

  // DC46 BURJ: three-stage damage (kioskId "dubai-burj", wired in arena.js).
  // Stage 1 drops the needle and crown above CUT[1], stage 2 the shaft
  // above CUT[2], each a gravity-eased telescoping sink to a jagged break
  // line. Stage 3 sinks the rest into a rubble mound; when it lands, the
  // tower's glass, lobby glass, lamps, beacons and sign leave the draw range
  // and only the metal/stone batch remains, squashed into the mound (the
  // podium and spire go with it). Lower stages (a retry) snap back at once.
  const CUT = [1e4, 160, 90, 0];
  const burjParts = [];
  for (const [k, m] of Object.entries(meshes)) {
    const e = burjEnd[k];
    if (!e?.v) continue;
    const pos = m.geometry.attributes.position;
    burjParts.push({ m, pos, e, orig: pos.array.slice(0, e.v * 3), light: k === "lamp" || k === "beacon" || k === "sign", heap: k === "metal" });
  }
  const jag = (x, z) => {
    const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
    return (s - Math.floor(s)) * 6;
  };
  const mound = (x, z) => Math.max(0.5, 9 * (1 - Math.hypot(x - BURJ.x, z - BURJ.z) / 34)) + jag(x, z) * 0.25;
  const burj = { stage: 0, h: CUT[0], from: 0, to: 0, t: 0, dur: 0, heap: false, anim: false };
  function shapeBurj() {
    const H = burj.h;
    for (const { pos, e, orig, light } of burjParts) {
      const a = pos.array;
      for (let i = 0; i < e.v; i++) {
        const x = orig[i * 3],
          y = orig[i * 3 + 1],
          z = orig[i * 3 + 2];
        let lim = H - jag(x, z);
        if (light) a[i * 3 + 1] = y > lim ? -60 : y;
        else {
          if (burj.heap) lim = Math.max(lim, mound(x, z));
          a[i * 3 + 1] = Math.min(y, lim);
        }
      }
      if (pos.addUpdateRange) {
        pos.clearUpdateRanges();
        pos.addUpdateRange(0, e.v * 3);
      }
      pos.needsUpdate = true;
    }
  }
  function burjRange(gone) {
    for (const { m, e, heap } of burjParts) m.geometry.setDrawRange(gone && !heap ? e.i : 0, Infinity);
  }
  function setBurjStage(n) {
    const v = Math.floor(Number(n));
    const s = Number.isFinite(v) ? Math.min(3, Math.max(0, v)) : 0;
    if (s === burj.stage) return;
    burj.heap = s === 3;
    burjRange(false);
    if (s < burj.stage) {
      burj.anim = false;
      burj.h = CUT[s];
    } else {
      burj.anim = true;
      burj.from = Math.min(burj.h, BURJ.top + 6);
      burj.to = CUT[s];
      burj.t = 0;
      burj.dur = s === 3 ? 2.6 : 1.4;
    }
    burj.stage = s;
    shapeBurj();
  }
  function stepBurj(dt) {
    // Paused (dt 0): hold the fall where it is.
    if (!burj.anim || !(dt > 0)) return;
    burj.t += Math.min(0.1, dt);
    const p = Math.min(1, burj.t / burj.dur);
    burj.h = burj.from + (burj.to - burj.from) * p * p;
    if (p >= 1) {
      burj.anim = false;
      burj.h = burj.to;
      if (burj.stage === 3) burjRange(true);
    }
    shapeBurj();
  }

  const baseGlass = materials.glass.emissiveIntensity;
  function update(dt, time = 0) {
    // Aircraft warning lights blink; the Burj facade shimmers faintly.
    if (meshes.beacon) meshes.beacon.visible = time % 1.6 < 0.55;
    materials.glass.emissiveIntensity = baseGlass * (0.94 + 0.06 * Math.sin(time * 0.7));
    stepBurj(dt);
  }

  return {
    group,
    update,
    burj: { setStage: setBurjStage, stage: () => burj.stage },
    stats: { draws: Object.keys(meshes).length, indices: Object.fromEntries(Object.entries(meshes).map(([k, m]) => [k, m.geometry.index.count])) },
    dispose() {
      scene.remove(group);
      for (const m of Object.values(meshes)) m.geometry.dispose();
      for (const m of Object.values(materials)) m.dispose();
      signMap.dispose();
      for (const t of [bt, wt, st, tt, rt]) for (const tex of Object.values(t)) tex.dispose();
    },
  };
}

export default buildHeroes;
