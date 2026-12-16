// PLAYER-22 FEST: New Year light decoration for street-life.js.
//
// - FestLights: every festive bulb (icicle curtains, hanging stars, the 2027
//   ornament, the red ball, the wire globes) in ONE THREE.Points draw call.
//   Each point has a colour, a size in metres and a shape (0 round bulb,
//   1 outlined five-point star). Tiny far points thin out and dim, so a
//   distant curtain glitters instead of turning into a white smear.
// - buildOrnament(): the solid parts of the freestanding "2027" (gold
//   openwork frames, the bauble cap on the zero, the red ball's core, wire
//   globes, the snowy stone podium) drawn with street-life's Parts builder,
//   so they cost no extra draw call; its bulbs go into a FestLights.
// - curtain(): one layer of icicle drops with warm hanging stars.
//
// Everything is built once, from fixed seeds: no downloads, no per-frame CPU
// work beyond three uniforms.

import * as T from "three";

const GOLD_BULB = [1.0, 0.74, 0.3],
  GOLD_WHITE = [1.0, 0.86, 0.55],
  ICE = [0.82, 0.9, 1.0],
  ICE_BLUE = [0.62, 0.78, 1.0],
  STAR = [1.0, 0.8, 0.42],
  RED = [1.0, 0.1, 0.07];

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class FestLights {
  constructor(seed = 2027) {
    this.p = [];
    this.c = [];
    this.s = [];
    this.k = [];
    this.r = rng(seed);
  }
  add(x, y, z, color, size = 0.09, shape = 0) {
    this.p.push(x, y, z);
    this.c.push(color[0], color[1], color[2]);
    this.s.push(size);
    // Phase: twinkle offset; it also decides which bulbs drop out far away.
    this.k.push(shape + this.r() * 0.999);
  }
  get count() {
    return this.s.length;
  }
  build() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute("aColor", new T.Float32BufferAttribute(this.c, 3));
    g.setAttribute("aSize", new T.Float32BufferAttribute(this.s, 1));
    g.setAttribute("aKind", new T.Float32BufferAttribute(this.k, 1));
    g.computeBoundingSphere();
    const uniforms = T.UniformsUtils.merge([
      T.UniformsLib.fog,
      { uTime: { value: 0 }, uViewport: { value: 800 }, uPixelRatio: { value: 1 } },
    ]);
    const material = new T.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aKind;
        uniform float uTime;
        uniform float uViewport;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vStar;
        varying float vPx;
        #include <fog_pars_vertex>
        void main() {
          float star = step(1.0, aKind);
          float phase = fract(aKind);
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          // A little toward the eye, so a bulb on a frame bar is not hidden
          // by the bar itself.
          mvPosition.xyz *= max(0.0, 1.0 - 0.12 / length(mvPosition.xyz));
          // The bulb's glow card is 2.6 times the bulb; a star card is the star.
          float card = aSize * mix(2.6, 1.0, star);
          float px = card * projectionMatrix[1][1] * 0.5 * uViewport / -mvPosition.z;
          float close = smoothstep(1.5, 6.0, px / uPixelRatio);
          // Far away only some bulbs stay (stars all stay), dimmer, so a
          // curtain or a frame reads as a glittering line, not a solid bar.
          if (star < 0.5 && phase > mix(0.3, 1.0, close)) {
            gl_PointSize = 0.0;
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          gl_PointSize = clamp(px, mix(mix(1.6, 3.5, star), mix(4.0, 10.0, star), close) * uPixelRatio, 64.0 * uPixelRatio);
          vPx = gl_PointSize;
          float tw = 0.72 + 0.28 * sin(uTime * (1.3 + 2.1 * phase) + phase * 60.0);
          vColor = aColor * mix(1.0, tw, 1.0 - star * 0.6) * mix(0.55, 1.0, close);
          vStar = star;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vStar;
        varying float vPx;
        #include <fog_pars_fragment>
        // Signed distance to a five-point star (after Inigo Quilez).
        float star5(vec2 p, float r, float rf) {
          const vec2 k1 = vec2(0.809016994375, -0.587785252292);
          const vec2 k2 = vec2(-k1.x, k1.y);
          p.x = abs(p.x);
          p -= 2.0 * max(dot(k1, p), 0.0) * k1;
          p -= 2.0 * max(dot(k2, p), 0.0) * k2;
          p.x = abs(p.x);
          p.y -= r;
          vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
          float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
          return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
        }
        void main() {
          vec2 q = gl_PointCoord - 0.5;
          vec3 color;
          if (vStar > 0.5) {
            vec2 p = vec2(q.x, -q.y + 0.04) * 2.0;
            float d = star5(p, 0.86, 0.45);
            // An outline of bulbs: a bright rim, a faint warm fill, a halo.
            float w = max(0.07, 2.2 / vPx);
            float rim = smoothstep(w, w * 0.35, abs(d + w * 0.6));
            float fill = smoothstep(0.02, -0.05, d) * 0.16;
            float halo = exp(-max(d, 0.0) * 9.0) * 0.25;
            float a = rim * 3.2 + fill + halo;
            if (a < 0.01) discard;
            color = vColor * a;
          } else {
            float d = length(q) * 2.0;
            float core = smoothstep(0.4, 0.08, d);
            float halo = exp(-d * d * 6.0) * 0.5;
            if (core + halo < 0.01) discard;
            color = vColor * (core * 3.6 + halo);
          }
          #ifdef USE_FOG
            #ifdef FOG_EXP2
              float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
            #else
              float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
            #endif
            color *= 1.0 - fogFactor * fogFactor;
          #endif
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      fog: true,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    });
    const points = new T.Points(g, material);
    points.name = "fest-lights";
    const size = new T.Vector2(),
      start = performance.now();
    points.onBeforeRender = (renderer) => {
      uniforms.uViewport.value = renderer.getDrawingBufferSize(size).y;
      uniforms.uPixelRatio.value = renderer.getPixelRatio();
      uniforms.uTime.value = ((performance.now() - start) / 1000) % 3600;
    };
    return points;
  }
}

// A beam from p to q (local coordinates of A), square section r, four sides.
const _m = new T.Matrix4(),
  _a = new T.Vector3(),
  _b = new T.Vector3(),
  _up = new T.Vector3(0, 1, 0),
  _side = new T.Vector3(1, 0, 0);
function beam(A, p, q, r, color, o = {}) {
  _a.set(p[0], p[1], p[2]);
  _b.set(q[0], q[1], q[2]);
  const len = _a.distanceTo(_b);
  if (len < 1e-4) return;
  const dir = _b.clone().sub(_a).normalize();
  _m.lookAt(_a, _b, Math.abs(dir.y) > 0.95 ? _side : _up);
  _m.setPosition((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2);
  A.transform(_m.clone(), () => A.box(-r, -r, -len / 2, r, r, len / 2, color, { faces: "px nx py ny", ...o }));
}

/* The digits: centre lines in metres, 2.7 m tall, about 1.6 m wide. */
const DIGIT_H = 2.7;
function arc(cx, cy, rx, ry, a0, a1, n) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return out;
}
function digit(ch) {
  const h = DIGIT_H;
  if (ch === "0") return [arc(0, h / 2, 0.68, h / 2 - 0.12, Math.PI / 2, Math.PI / 2 + Math.PI * 2, 28)];
  if (ch === "2")
    return [[...arc(0, h - 0.7, 0.66, 0.58, Math.PI * 0.95, -Math.PI * 0.28, 12), [-0.62, 0.12], [-0.7, 0.12], [0.74, 0.12]]];
  if (ch === "7") return [[[-0.7, h - 0.12], [0.72, h - 0.12], [-0.1, 0.1]]];
  return [];
}
// Even spacing along a polyline: points and in-plane normals.
function resample(line, step) {
  const out = [];
  let carry = 0;
  for (let i = 1; i < line.length; i++) {
    const [x0, y0] = line[i - 1],
      [x1, y1] = line[i];
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 1e-6) continue;
    const tx = (x1 - x0) / len,
      ty = (y1 - y0) / len;
    for (let s = carry; s < len; s += step) out.push([x0 + tx * s, y0 + ty * s, -ty, tx]);
    carry = (step - ((len - carry) % step)) % step;
  }
  const [lx, ly] = line[line.length - 1],
    [px, py] = line[line.length - 2];
  const l = Math.hypot(lx - px, ly - py) || 1;
  out.push([lx, ly, -(ly - py) / l, (lx - px) / l]);
  return out;
}

// One openwork digit: four gold rails (a hollow tube of tinsel frame),
// zig-zag lattice between the front rails, dense warm bulbs on the rails.
// x0, y0: where the digit's centre line origin sits (local, metres);
// the digit plane is z = 0, facing +z.
function openworkDigit(near, far, lights, ch, x0, y0, z0, gold) {
  const half = 0.17,
    depth = 0.13;
  for (const line of digit(ch)) {
    const pts = resample(line, 0.38);
    const rail = (k, side, dz) => {
      const [x, y, nx, ny] = pts[k];
      return [x0 + x + nx * side, y0 + y + ny * side, z0 + dz];
    };
    for (let k = 1; k < pts.length; k++) {
      for (const side of [-half, half])
        for (const dz of [depth, -depth]) {
          // Back rails show only their outer faces.
          beam(near, rail(k - 1, side, dz), rail(k, side, dz), 0.022, gold, { glow: 0.55, faces: dz > 0 ? "px nx py ny" : "px nx" });
          if (dz > 0) beam(far, rail(k - 1, side, dz), rail(k, side, dz), 0.04, gold, { glow: 0.9, faces: "px nx" });
        }
      // Lattice: a zig-zag across the face and ties front to back.
      const s = k % 2 ? 1 : -1;
      beam(near, rail(k - 1, -half * s, depth), rail(k, half * s, depth), 0.012, gold, { glow: 0.5, faces: "px nx" });
      if (k % 3 === 0) beam(near, rail(k, -half, depth), rail(k, -half, -depth), 0.012, gold, { glow: 0.4, faces: "px nx" });
    }
    // Bulbs: thick along the two front rails, fewer behind, and a seam of
    // champagne bulbs down the middle (the dense LED rope of the photo).
    const fine = resample(line, 0.095);
    fine.forEach(([x, y, nx, ny], k) => {
      for (const side of [-half, half]) lights.add(x0 + x + nx * side, y0 + y + ny * side, z0 + depth + 0.02, k % 5 === 0 ? GOLD_WHITE : GOLD_BULB, 0.075);
      if (k % 3 === 0) lights.add(x0 + x, y0 + y, z0 + depth + 0.01, GOLD_WHITE, 0.07);
      if (k % 4 === 0) for (const side of [-half, half]) lights.add(x0 + x + nx * side, y0 + y + ny * side, z0 - depth - 0.02, GOLD_BULB, 0.07);
    });
  }
}

// A UV sphere of quads, for the red ball's core and the bauble cap.
function sphere(A, cx, cy, cz, r, color, o, lat = 8, lon = 14) {
  const P = (i, j) => {
    const t = (Math.PI * i) / lat,
      f = (2 * Math.PI * j) / lon;
    return [cx + r * Math.sin(t) * Math.cos(f), cy + r * Math.cos(t), cz + r * Math.sin(t) * Math.sin(f)];
  };
  // Same winding throughout, but starting each quad at a corner whose two
  // neighbours differ from it: at the bottom pole the first two corners
  // coincide, and a zero normal turns into NaN in the shader (a black
  // square once bloom spreads it).
  for (let i = 0; i < lat; i++)
    for (let j = 0; j < lon; j++)
      if (i === lat - 1) A.quad(P(i, j + 1), P(i, j), P(i + 1, j), P(i + 1, j + 1), color, o);
      else A.quad(P(i + 1, j), P(i + 1, j + 1), P(i, j + 1), P(i, j), color, o);
}

// A gold wire globe resting on the snow: meridians, an equator and two
// parallels of gilded wire, warm bulbs along every wire.
// PLAYER-24: a walk-in globe, 4 m across, gold wire with bulbs, standing on
// the paving with an open arch at the front and the back (local +z and -z)
// so people walk straight through. The arches are 1.7 m wide, 2.5 m high at
// the crown and 2.2 m high 0.6 m off the centre line; no wire, bulb or bar
// crosses them or the inside. Ground ring and floor are open too.
export const WALK_GLOBE = { r: 2.0, cy: 1.6, archHalf: 0.85, spring: 1.65 };
const archTop = (x) => {
  const { archHalf: h, spring } = WALK_GLOBE;
  return Math.abs(x) >= h ? -1 : spring + Math.sqrt(h * h - x * x);
};
// Inside an opening (with a margin for the wire's thickness)?
const inArch = (x, y, m = 0.06) => Math.abs(x) < WALK_GLOBE.archHalf + m && y < archTop(Math.min(Math.abs(x), WALK_GLOBE.archHalf - 1e-3)) + m;
function walkInGlobe(near, far, lights, cx, cz) {
  const { r, cy, archHalf: h, spring } = WALK_GLOBE,
    gold = [0.84, 0.6, 0.22];
  const P = (x, y, z) => [cx + x, y, cz + z];
  // Wire as polylines in local globe space (x across, z through).
  const lines = [];
  const SEG = 0.17;
  // Meridians: 7 great circles through the poles.
  for (let m = 0; m < 7; m++) {
    const f = (Math.PI * (m + 0.5)) / 7,
      n = Math.round((2 * Math.PI * r) / SEG),
      ring = [];
    for (let i = 0; i <= n; i++) {
      const t = (2 * Math.PI * i) / n;
      ring.push([r * Math.sin(t) * Math.cos(f), cy + r * Math.cos(t), r * Math.sin(t) * Math.sin(f)]);
    }
    lines.push({ ring, far: true });
  }
  // Parallels, the lowest one a ring on the paving.
  for (const y of [0.04, 0.75, cy, 2.4, 3.0, 3.38]) {
    const rr = Math.sqrt(Math.max(0, r * r - (y - cy) * (y - cy))),
      n = Math.max(8, Math.round((2 * Math.PI * rr) / SEG)),
      ring = [];
    for (let i = 0; i <= n; i++) {
      const t = (2 * Math.PI * i) / n;
      ring.push([rr * Math.cos(t), y, rr * Math.sin(t)]);
    }
    lines.push({ ring, far: y === cy || y === 3.0 });
  }
  // Cut each line where it enters an opening or goes under the paving.
  const runs = [];
  for (const { ring, far: f } of lines) {
    let run = [];
    for (const q of ring) {
      if (q[1] < 0.02 || inArch(q[0], q[1])) {
        if (run.length > 1) runs.push({ run, far: f });
        run = [];
      } else run.push(q);
    }
    if (run.length > 1) runs.push({ run, far: f });
  }
  // The arch frames: jamb, crown, jamb, traced on the sphere, front and back.
  for (const side of [1, -1]) {
    const run = [];
    const on = (x, y) => [x, y, side * Math.sqrt(Math.max(0, r * r - x * x - (y - cy) * (y - cy)))];
    const H = h + 0.07;
    for (let y = 0.02; y < spring; y += 0.15) run.push(on(-H, y));
    for (let i = 0; i <= 14; i++) {
      const a = Math.PI - (Math.PI * i) / 14;
      run.push(on(Math.cos(a) * H, spring + Math.sin(a) * H));
    }
    for (let y = spring; y >= 0.02; y -= 0.15) run.push(on(H, y));
    runs.push({ run, far: true, frame: true });
  }
  for (const { run, far: f, frame } of runs) {
    for (let i = 1; i < run.length; i++) {
      const a = P(...run[i - 1]),
        b = P(...run[i]);
      beam(near, a, b, frame ? 0.026 : 0.015, gold, { glow: frame ? 0.75 : 0.6, faces: "px nx" });
      if (f && i % 3 === 0) beam(far, P(...run[i - 3]), b, 0.045, gold, { glow: 0.9, faces: "px nx" });
    }
    // Bulbs along the wire: denser and whiter on the arch frames.
    const step = frame ? 0.1 : 0.14;
    let carry = 0,
      k = 0;
    for (let i = 1; i < run.length; i++) {
      const [ax, ay, az] = run[i - 1],
        [bx, by, bz] = run[i];
      const L = Math.hypot(bx - ax, by - ay, bz - az);
      for (let d = carry; d < L; d += step, k++) {
        const t = d / L,
          x = ax + (bx - ax) * t,
          y = ay + (by - ay) * t,
          z = az + (bz - az) * t;
        if (!frame && inArch(x, y, 0.1)) continue;
        lights.add(cx + x, y, cz + z, frame || k % 4 === 0 ? GOLD_WHITE : GOLD_BULB, frame ? 0.075 : 0.065);
      }
      carry = (carry - L) % step;
      if (carry < 0) carry += step;
    }
  }
  // A warm star on the crown.
  lights.add(cx, cy + r + 0.32, cz, GOLD_WHITE, 0.55, 1);
  beam(near, P(0, cy + r - 0.02, 0), P(0, cy + r + 0.2, 0), 0.02, gold, { glow: 0.7, faces: "px nx" });
}

// The freestanding "2027" on a snowy stone podium, local to its centre:
// x along the podium (the digits read left to right), +z toward the viewer.
// near/far: street-life Parts for the two levels of detail; lights: the
// FestLights the bulbs go to, in WORLD coordinates through toWorld().
// globeX: where the walk-in globes stand, in the ornament's frame (x
// across, the sign's centre at 0).
export function buildOrnament(near, far, toWorld, { stone, snow, gold, globeX = [-7.1, 7.1] }) {
  const local = new FestLights(1227);
  const W = 9.6,
    D = 2.6,
    H = 0.55;
  // Podium: stone plinth, a snow cap with soft edges, a gold tinsel band.
  for (const A of [near, far]) {
    A.box(-W / 2, 0, -D / 2, W / 2, H, D / 2, stone, { faces: "px nx pz nz py" });
    A.box(-W / 2 + 0.05, H, -D / 2 + 0.05, W / 2 - 0.05, H + 0.14, D / 2 - 0.05, snow, { top: [0.97, 0.9], faces: "px nx py pz nz" });
  }
  near.box(-W / 2 - 0.02, H - 0.16, D / 2 - 0.01, W / 2 + 0.02, H - 0.04, D / 2 + 0.06, gold, { glow: 0.9, faces: "pz py ny" });
  near.box(-W / 2 - 0.02, H - 0.16, -D / 2 - 0.06, W / 2 + 0.02, H - 0.04, -D / 2 + 0.01, gold, { glow: 0.9, faces: "nz py ny" });
  for (let x = -W / 2; x <= W / 2; x += 0.13) {
    local.add(x, H - 0.1, D / 2 + 0.08, (x * 11) % 1 > 0.5 ? GOLD_BULB : GOLD_WHITE, 0.06);
    local.add(x + 0.045, H - 0.1, -D / 2 - 0.08, GOLD_BULB, 0.06);
  }
  // The digits, standing on the snow cap. The zero is a bauble: a cap and a
  // ring on top.
  const top = H + 0.12,
    xs = [-3.15, -1.2, 1.0, 3.05];
  // The red ball sits behind, between the zero's right and the seven.
  const bx = 1.6,
    bz = -0.75,
    br = 1.3,
    by = top + br - 0.05;
  sphere(near, bx, by, bz, br * 0.94, [0.45, 0.02, 0.03], { glow: 0.55 }, 10, 18);
  sphere(far, bx, by, bz, br * 0.94, [0.45, 0.02, 0.03], { glow: 0.7 }, 6, 10);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < 760; i++) {
    const y = 1 - (2 * (i + 0.5)) / 760,
      rr = Math.sqrt(1 - y * y),
      a = i * golden;
    if (by + y * br < top + 0.02) continue;
    local.add(bx + Math.cos(a) * rr * br, by + y * br, bz + Math.sin(a) * rr * br, i % 7 ? RED : [1, 0.35, 0.3], 0.085);
  }
  "2027".split("").forEach((ch, i) => openworkDigit(near, far, local, ch, xs[i], top, 0.1, gold));
  // Bauble cap and hanger on the zero.
  const zx = xs[1],
    zy = top + DIGIT_H;
  for (const A of [near, far]) A.box(zx - 0.2, zy - 0.04, -0.06, zx + 0.2, zy + 0.2, 0.26, gold, { glow: 0.7 });
  for (let i = 0; i < 12; i++) {
    const a0 = (Math.PI * 2 * i) / 12,
      a1 = (Math.PI * 2 * (i + 1)) / 12;
    beam(near, [zx + Math.cos(a0) * 0.16, zy + 0.36 + Math.sin(a0) * 0.16, 0.1], [zx + Math.cos(a1) * 0.16, zy + 0.36 + Math.sin(a1) * 0.16, 0.1], 0.02, gold, { glow: 0.6 });
    local.add(zx + Math.cos(a0) * 0.16, zy + 0.36 + Math.sin(a0) * 0.16, 0.16, GOLD_WHITE, 0.06);
  }
  for (let x = -0.18; x <= 0.18; x += 0.06) local.add(zx + x, zy + 0.08, 0.28, GOLD_WHITE, 0.06);
  // PLAYER-24: the two walk-in globes, one on each flank of the podium,
  // their arches facing front and back (through toward the square).
  for (const x of globeX) walkInGlobe(near, far, local, x, 0);
  // Hand the bulbs over in world coordinates.
  const v = new T.Vector3();
  return (lights) => {
    for (let i = 0; i < local.count; i++) {
      v.set(local.p[i * 3], local.p[i * 3 + 1], local.p[i * 3 + 2]);
      toWorld(v);
      lights.p.push(v.x, v.y, v.z);
      lights.c.push(local.c[i * 3], local.c[i * 3 + 1], local.c[i * 3 + 2]);
      lights.s.push(local.s[i]);
      lights.k.push(local.k[i]);
    }
    return local.count;
  };
}

// One layer of an icicle curtain from a to b (world [x, y, z] wire ends,
// sagging by sag): drops of cool-white bulbs of repeating uneven length,
// and every few metres a warm outlined star on a short stem. Returns the
// wire as a polyline for the caller to draw.
export function curtain(lights, a, b, sag, seed, { drop = 0.42, longest = 1.9, stars = 3.4, starDrop = 1.2 } = {}) {
  const r = rng(seed);
  const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const n = Math.max(2, Math.round(len / drop));
  const wire = [],
    stems = [];
  const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
  // An icicle rhythm: long, short, mid, short, longer, short …
  const rhythm = [1, 0.35, 0.7, 0.3, 0.85, 0.45, 0.6, 0.25];
  for (let i = 0; i <= n; i++) {
    const t = i / n,
      [x, y, z] = at(t);
    if (i % 3 === 0 || i === n) wire.push([x, y, z]);
    const L = longest * rhythm[(i + seed) % rhythm.length] * (0.8 + 0.4 * r());
    const bulbs = Math.max(1, Math.round(L / 0.27));
    for (let k = 0; k <= bulbs; k++) lights.add(x + (r() - 0.5) * 0.04, y - 0.05 - (k * L) / bulbs, z + (r() - 0.5) * 0.04, k === bulbs && r() < 0.3 ? ICE_BLUE : ICE, 0.075);
  }
  const nStars = Math.max(1, Math.floor(len / stars));
  for (let s = 0; s < nStars; s++) {
    const t = (s + 0.5 + (r() - 0.5) * 0.4) / nStars,
      [x, y, z] = at(t),
      d = starDrop * (0.6 + 0.8 * r());
    lights.add(x, y - d, z, STAR, 0.55 + 0.25 * r(), 1);
    stems.push([x, y, z, d]);
  }
  return { wire, stems };
}
