import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { surfacePoint } from "./darts.js";

// The fire engine: an original red pumper with a turntable ladder and a roof
// monitor, built on the rescue van's footprint (4.7 x 2.1 m, the same shadow
// box in arena.js fits it). It replaces the van's own meshes while the
// simulation marks that crew `fire`, and puts them back when it does not.
//
// Draws: body 1 and ladder 1 per fire engine; the water jet 1 and the splash
// 1 while spraying; the frost glaze 1 while the dinosaur is frozen. No
// lights: the roof beacons blink through the body's emissive term.
//
// Simulation contract (game.js owns cooldown, range check, line of sight and
// rage; this file owns what a hit does to the shared state):
//   spray(state, slot)  -> true when the water froze the dinosaur. Always
//     records state.water = { slot, start, hit, reach, x, z } (start on the
//     round clock, so every peer draws the same jet from the snapshot). On a
//     hit also sets state.frozenUntil and state.immuneUntil.
//   createFireEngine(vans, dino) -> update(state, seconds), once per frame
//     after the poses are set.

export const SPRAY_RANGE = 22,
  // How long the jet runs, seconds of round clock.
  SPRAY_TIME = 1.3,
  // The dinosaur stays frozen this long after a hit, then thaws...
  FREEZE_TIME = 1.8,
  // ...and cannot be frozen again until this long after the hit.
  IMMUNE_TIME = 6,
  // A suggested cooldown between sprays from one engine.
  SPRAY_COOLDOWN = 7;
// The jet's head reaches its target this long after the start.
const TRAVEL = 0.28,
  // Height on the dinosaur the water strikes (chest and flank).
  STRIKE_Y = 6.2,
  // Allowance for the body: the jet reaches skin a few metres before the centre.
  BODY_REACH = 3;

const _p = { x: 0, z: 0 };
const round2 = (n) => Math.round(n * 100) / 100;

// Host side. Spraying again while a jet runs restarts it.
export function spray(state, slot) {
  const v = state?.v?.[slot],
    d = state?.d;
  if (!v || v.absent || v.down || !d) return false;
  const clock = state.clock ?? 0,
    dist = Math.hypot(d.x - v.x, d.z - v.z),
    reach = dist - BODY_REACH <= SPRAY_RANGE,
    asleep = !!state.reason,
    hit = reach && !asleep && clock >= (state.immuneUntil ?? 0);
  let x, z;
  if (reach) {
    surfacePoint(d.x, d.z, d.a, v.x, v.z, _p);
    x = _p.x;
    z = _p.z;
  } else {
    // Out of reach, the water falls short on the road toward the dinosaur.
    const k = SPRAY_RANGE / (dist || 1);
    x = v.x + (d.x - v.x) * k;
    z = v.z + (d.z - v.z) * k;
  }
  state.water = { slot, start: clock, hit, reach, x: round2(x), z: round2(z) };
  if (hit) {
    state.frozenUntil = clock + FREEZE_TIME;
    state.immuneUntil = clock + IMMUNE_TIME;
  }
  return hit;
}

// 0..1, how much frost to draw on the dinosaur now: it forms as the water
// lands (the jet's travel after the spray that froze it) and melts over
// THAW seconds after state.frozenUntil, while the simulation thaws its speed.
export const THAW = 0.8;
export function frozenAmount(state) {
  const clock = state?.clock ?? 0,
    until = state?.frozenUntil ?? 0;
  if (!until || clock >= until + THAW) return 0;
  const w = state.water,
    landed = w?.hit ? w.start + TRAVEL * 0.8 : until - FREEZE_TIME;
  if (clock < landed || landed < until - 4) return 0;
  return Math.min(1, (clock - landed) / 0.15, (until + THAW - clock) / THAW);
}

// --- Fire engine geometry -------------------------------------------------

// Vertex colour plus finish (roughness, metalness, beacon): beacon 1 and 2
// blink in turn.
function engineMaterial() {
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    metalness: 1,
  });
  const blink = { value: 0 };
  material.userData.blink = blink;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBlink = blink;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec3 finish;\nvarying vec3 vFinish;",
      )
      .replace(
        "#include <color_vertex>",
        "#include <color_vertex>\n  vFinish = finish;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vFinish;\nuniform float uBlink;",
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "float roughnessFactor = vFinish.x;",
      )
      .replace(
        "#include <metalnessmap_fragment>",
        "float metalnessFactor = vFinish.y;",
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
  if (vFinish.z > 0.5) {
    float phase = vFinish.z > 1.5 ? 1.0 - uBlink : uBlink;
    totalEmissiveRadiance += vColor.rgb * (0.25 + 5.0 * phase);
  }`,
      );
  };
  material.customProgramCacheKey = () => "fire-engine-1";
  return material;
}

function builder() {
  const parts = [];
  const place = (mat, geometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    geometry.rotateX(rx);
    geometry.rotateY(ry);
    geometry.rotateZ(rz);
    geometry.translate(x, y, z);
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    g.deleteAttribute("uv");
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
  const cyl = (mat, x, y, z, r, len, seg, rx = 0, ry = 0, rz = 0) =>
    place(mat, new T.CylinderGeometry(r, r, len, seg), x, y, z, rx, ry, rz);
  const done = () => {
    const g = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return g;
  };
  return { box, cyl, place, done };
}

const finish = (color, roughness, metalness = 0, glow = 0) => ({
  color: new T.Color(color),
  roughness,
  metalness,
  glow,
});
const RED = finish(0xb5141c, 0.3, 0.18),
  WHITE = finish(0xf0eee4, 0.42),
  YELLOW = finish(0xf2c21b, 0.35),
  CHROME = finish(0xcfd2d6, 0.18, 0.92),
  ALU = finish(0xaeb3b8, 0.34, 0.75),
  TRIM = finish(0x1d1f21, 0.8),
  RUBBER = finish(0x232523, 0.94),
  GLASS = finish(0x203038, 0.1, 0.5),
  LENS = finish(0xfff2d0, 0.15, 0.1, 0),
  TAIL = finish(0xd8231d, 0.2, 0, 0),
  BEACON_A = finish(0x2d6dff, 0.2, 0, 1),
  BEACON_B = finish(0x2d6dff, 0.2, 0, 2),
  HOSE = finish(0xe6d7a8, 0.85);

// Local frame as the van: +z forward, ground at y 0, about 4.7 m long.
function buildBody() {
  const { box, cyl, done } = builder();
  // Chassis and skirts.
  box(TRIM, 0, 0.62, 0, 1.86, 0.36, 4.55);
  // Cab, forward of the body, with a short raised crew roof.
  box(RED, 0, 1.47, 1.66, 2.06, 1.74, 1.42, 0.09);
  box(GLASS, 0, 1.86, 2.36, 1.82, 0.72, 0.05, 0, -0.1);
  for (const s of [-1, 1]) {
    box(GLASS, s * 1.035, 1.88, 1.86, 0.03, 0.62, 0.78);
    box(GLASS, s * 1.035, 1.88, 1.18, 0.03, 0.62, 0.36);
    // Door seam and handle.
    box(TRIM, s * 1.037, 1.25, 1.42, 0.02, 1.18, 0.025);
    box(CHROME, s * 1.05, 1.42, 1.62, 0.03, 0.04, 0.18);
    // Mirror on its arm.
    box(TRIM, s * 1.16, 1.98, 2.18, 0.26, 0.04, 0.04);
    box(TRIM, s * 1.3, 1.86, 2.18, 0.07, 0.34, 0.16, 0.02);
    // Steps.
    box(ALU, s * 1.02, 0.6, 1.66, 0.12, 0.05, 0.62);
  }
  // Equipment body: lockers with aluminium roller shutters.
  box(RED, 0, 1.43, -0.66, 2.04, 1.66, 3.28, 0.06);
  for (const s of [-1, 1]) {
    for (const [z, d] of [
      [0.36, 0.86],
      [-0.66, 1.0],
      [-1.74, 0.86],
    ]) {
      box(ALU, s * 1.03, 1.5, z, 0.03, 1.12, d);
      for (let i = 0; i < 8; i++)
        box(TRIM, s * 1.047, 1.02 + i * 0.13, z, 0.012, 0.012, d);
      box(CHROME, s * 1.05, 1.0, z, 0.03, 0.05, d * 0.5);
    }
    // White band and a thin reflective yellow line along the whole side.
    box(WHITE, s * 1.04, 0.86, 0.05, 0.02, 0.16, 4.5);
    box(YELLOW, s * 1.042, 0.74, 0.05, 0.02, 0.05, 4.5);
    // Wheels: tyre, rim, hub.
    for (const z of [1.45, -1.35]) {
      cyl(RUBBER, s * 0.93, 0.5, z, 0.5, 0.32, 14, 0, 0, Math.PI / 2);
      cyl(CHROME, s * 1.095, 0.5, z, 0.31, 0.02, 12, 0, 0, Math.PI / 2);
      cyl(TRIM, s * 1.11, 0.5, z, 0.1, 0.03, 8, 0, 0, Math.PI / 2);
      box(TRIM, s * 1.0, 1.04, z, 0.16, 0.08, 1.14);
    }
  }
  // Front: chrome bumper and grille, headlights, amber indicators.
  box(CHROME, 0, 0.62, 2.42, 2.06, 0.24, 0.16, 0.04);
  box(CHROME, 0, 1.08, 2.385, 1.04, 0.44, 0.04);
  for (let i = 0; i < 5; i++) box(TRIM, 0, 0.92 + i * 0.08, 2.41, 0.96, 0.02, 0.02);
  for (const s of [-1, 1]) {
    box(LENS, s * 0.75, 1.02, 2.39, 0.32, 0.18, 0.04, 0.03);
    box(YELLOW, s * 0.75, 0.86, 2.39, 0.32, 0.07, 0.04);
  }
  // Roof beacon bar on the cab and corner beacons at the rear.
  box(TRIM, 0, 2.39, 1.72, 1.66, 0.08, 0.3);
  for (const [x, mat] of [
    [-0.62, BEACON_A],
    [-0.21, BEACON_B],
    [0.21, BEACON_A],
    [0.62, BEACON_B],
  ])
    box(mat, x, 2.5, 1.72, 0.36, 0.13, 0.26, 0.04);
  for (const [s, mat] of [
    [-1, BEACON_B],
    [1, BEACON_A],
  ])
    box(mat, s * 0.86, 2.33, -2.18, 0.2, 0.12, 0.2, 0.03);
  // Rear: tail lights, pump panel, hose reel.
  for (const s of [-1, 1]) box(TAIL, s * 0.86, 0.95, -2.31, 0.22, 0.26, 0.04);
  box(ALU, 0, 1.45, -2.3, 1.3, 1.1, 0.04);
  cyl(HOSE, 0, 1.5, -2.42, 0.42, 0.22, 16, Math.PI / 2);
  cyl(CHROME, 0, 1.5, -2.54, 0.12, 0.04, 10, Math.PI / 2);
  box(ALU, 0, 0.62, -2.36, 1.9, 0.14, 0.14);
  // Turntable base on the roof, at the rear.
  cyl(TRIM, 0, 2.31, -1.62, 0.48, 0.12, 16);
  return done();
}

// Turntable top and the two-section ladder, pivot at the origin, pointing +z.
function buildLadder() {
  const { box, cyl, done } = builder();
  // Turntable housing (rotates with the ladder).
  box(RED, 0, -0.2, 0, 0.86, 0.3, 0.86, 0.05);
  box(TRIM, 0, -0.02, 0, 0.34, 0.12, 0.42);
  // Base section and the fly section on top of it.
  for (const s of [-1, 1]) {
    box(ALU, s * 0.33, 0, 2.0, 0.07, 0.17, 4.1);
    box(ALU, s * 0.25, 0.14, 2.25, 0.05, 0.12, 3.7);
  }
  for (let z = 0.3; z < 4.0; z += 0.32) {
    cyl(ALU, 0, 0, z, 0.024, 0.62, 6, 0, 0, Math.PI / 2);
    if (z > 0.5) cyl(ALU, 0, 0.14, z + 0.16, 0.02, 0.46, 6, 0, 0, Math.PI / 2);
  }
  // Water pipe along the ladder and the monitor nozzle at the tip.
  cyl(HOSE, 0.12, -0.11, 2.1, 0.05, 4.0, 6, Math.PI / 2);
  cyl(CHROME, 0.12, -0.04, 4.15, 0.09, 0.22, 10);
  cyl(CHROME, 0.12, 0.02, 4.38, 0.07, 0.46, 10, Math.PI / 2);
  box(YELLOW, 0, 0.22, 4.06, 0.58, 0.04, 0.08);
  return done();
}

// --- Water: jet and splash --------------------------------------------------

const JET_VERT = /* glsl */ `
uniform vec3 uA, uB;
uniform float uLob, uHead, uTail, uTime, uR0, uR1;
varying float vT, vAng, vVis;
vec3 arc(float t) {
  return mix(uA, uB, t) + vec3(0.0, uLob * 4.0 * t * (1.0 - t), 0.0);
}
void main() {
  float t = position.y;
  vT = t;
  vAng = atan(position.z, position.x);
  float s = clamp(t, uTail, uHead);
  vVis = step(uTail, t) * step(t, uHead);
  vec3 p = arc(s);
  vec3 tan = normalize(arc(min(s + 0.02, 1.0)) - arc(max(s - 0.02, 0.0)) + vec3(1e-4, 0.0, 0.0));
  vec3 side = normalize(cross(tan, vec3(0.0, 1.0, 0.0)) + vec3(0.0, 0.0, 1e-4));
  vec3 up = cross(side, tan);
  float r = mix(uR0, uR1, pow(s, 1.4)) * (1.0 + 0.18 * sin(s * 47.0 - uTime * 31.0 + vAng * 2.0));
  p += (side * position.x + up * position.z) * r;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const JET_FRAG = /* glsl */ `
uniform float uHead, uTail, uTime, uOpacity;
varying float vT, vAng, vVis;
void main() {
  if (vVis < 0.5) discard;
  float n = 0.5 + 0.5 * sin(vT * 70.0 - uTime * 48.0 + sin(vAng * 3.0) * 1.7);
  float m = 0.5 + 0.5 * sin(vT * 23.0 - uTime * 21.0 - vAng * 5.0);
  float edge = smoothstep(uTail, uTail + 0.06, vT) * (1.0 - smoothstep(uHead - 0.05, uHead, vT));
  float a = (0.62 + 0.3 * n * m) * edge * uOpacity * (1.0 - 0.3 * vT);
  vec3 c = mix(vec3(0.72, 0.86, 0.98), vec3(1.0), n * m);
  gl_FragColor = vec4(c, a);
}`;
// Splash: 24 drips falling from along the jet and 72 spray drops thrown back
// off the strike point, each on its own 0.55 s loop; all motion on the GPU.
const SPLASH_N = 96,
  DRIPS = 24;
const SPLASH_VERT = /* glsl */ `
attribute vec4 seed;
uniform vec3 uA, uB, uN;
uniform float uLob, uHead, uTail, uAge, uOn, uScale, uIce;
varying float vA, vIce;
vec3 arc(float t) {
  return mix(uA, uB, t) + vec3(0.0, uLob * 4.0 * t * (1.0 - t), 0.0);
}
void main() {
  vec3 p;
  float life, size, a;
  if (position.x < ${DRIPS}.5) {
    life = fract(uAge * 1.4 + seed.w);
    float t = mix(uTail, uHead, seed.x);
    p = arc(t) + vec3(seed.y - 0.5, 0.0, seed.z - 0.5) * 0.6 * life;
    p.y -= 4.9 * life * life;
    size = 0.09;
    a = (1.0 - life) * step(t, uHead) * 0.8;
  } else {
    life = fract(uAge / 0.55 + seed.w);
    vec3 side = normalize(cross(uN, vec3(0.0, 1.0, 0.0)) + vec3(1e-4));
    vec3 dir = normalize(uN * (0.55 + seed.x) + side * (seed.y * 2.0 - 1.0) * 1.3
      + vec3(0.0, 0.3 + seed.z * 1.2, 0.0));
    float speed = 4.0 + seed.z * 5.0;
    p = uB + dir * speed * life;
    p.y -= 6.0 * life * life;
    size = mix(0.16, 0.34, seed.x) * (0.6 + life);
    a = (1.0 - life) * step(0.999, uHead) * 0.85;
  }
  vA = a * uOn;
  vIce = uIce * step(0.6, seed.y);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = vA > 0.0 ? size * uScale / max(-mv.z, 0.5) : 0.0;
}`;
const SPLASH_FRAG = /* glsl */ `
varying float vA, vIce;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = dot(q, q);
  if (r > 1.0 || vA <= 0.0) discard;
  vec3 c = mix(vec3(0.86, 0.94, 1.0), vec3(0.55, 0.8, 1.0), vIce);
  gl_FragColor = vec4(c, vA * (1.0 - r));
}`;

// --- Frost glaze on the dinosaur ------------------------------------------

// The dinosaur's shadow proxy (about 5k triangles on the same skeleton),
// pushed out along its normals into a thin shell drawn with an icy rim.
function frostMaterial() {
  const frost = { value: 0 },
    time = { value: 0 };
  const material = new T.MeshLambertMaterial({
    color: 0x000000,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  material.userData.frost = frost;
  material.userData.time = time;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFrost = frost;
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vFrostP;",
      )
      .replace(
        "#include <begin_vertex>",
        "vec3 transformed = vec3(position) + normal * 0.07;\n  vFrostP = position;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float uFrost, uTime;\nvarying vec3 vFrostP;",
      )
      .replace(
        "#include <opaque_fragment>",
        `float fres = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.0);
  vec3 fp = vFrostP * 7.0;
  float crack = abs(sin(fp.x + sin(fp.y * 1.3)) * sin(fp.z * 1.1 + sin(fp.x * 0.7)));
  float vein = 1.0 - smoothstep(0.0, 0.12, crack);
  float glint = step(0.993, fract(sin(dot(floor(fp * 3.0), vec3(12.9, 78.2, 37.7))) * 43758.5 + uTime * 0.7));
  vec3 ice = mix(vec3(0.12, 0.42, 0.95), vec3(0.62, 0.88, 1.0), fres);
  ice += vec3(0.55, 0.85, 1.0) * (vein * 0.3 + glint * 1.4);
  float a = uFrost * clamp(0.24 + 0.7 * fres + 0.15 * vein + glint, 0.0, 0.92);
  gl_FragColor = vec4(ice, a);`,
      );
  };
  material.customProgramCacheKey = () => "fire-frost-1";
  return material;
}

// --- Runtime --------------------------------------------------------------

export function createFireEngine(vans, dino) {
  const material = engineMaterial(),
    bodyGeometry = buildBody(),
    ladderGeometry = buildLadder();
  // One engine per van, built on first use. Each keeps the van's own
  // children so they can be put back.
  const engines = vans.map(() => null);
  function engineFor(i) {
    if (engines[i]) return engines[i];
    const group = new T.Group(),
      body = new T.Mesh(bodyGeometry, material),
      yaw = new T.Group(),
      pitch = new T.Group(),
      ladder = new T.Mesh(ladderGeometry, material),
      nozzle = new T.Object3D();
    group.name = "fire-engine";
    body.receiveShadow = ladder.receiveShadow = true;
    // The van's shadow box in arena.js stands in for the engine.
    body.castShadow = ladder.castShadow = false;
    yaw.position.set(0, 2.62, -1.62);
    pitch.add(ladder, nozzle);
    nozzle.position.set(0.12, 0.02, 4.62);
    yaw.add(pitch);
    group.add(body, yaw);
    return (engines[i] = {
      group,
      yaw,
      pitch,
      nozzle,
      saved: null,
      on: false,
      yawNow: 0,
      pitchNow: 0,
    });
  }
  function setFire(i, on) {
    const van = vans[i];
    if (!van) return;
    const e = engineFor(i);
    if (e.on === on) return;
    e.on = on;
    if (on) {
      e.saved = van.children.slice();
      for (const c of e.saved) van.remove(c);
      van.add(e.group);
    } else {
      van.remove(e.group);
      if (e.saved) for (const c of e.saved) van.add(c);
      e.saved = null;
      e.yawNow = e.pitchNow = 0;
      e.yaw.rotation.y = 0;
      e.pitch.rotation.x = 0;
    }
  }

  // Water jet.
  const jetGeometry = new T.CylinderGeometry(1, 1, 1, 8, 28, true);
  jetGeometry.translate(0, 0.5, 0);
  const jetUniforms = {
    uA: { value: new T.Vector3() },
    uB: { value: new T.Vector3() },
    uLob: { value: 2 },
    uHead: { value: 0 },
    uTail: { value: 0 },
    uTime: { value: 0 },
    uR0: { value: 0.16 },
    uR1: { value: 0.42 },
    uOpacity: { value: 1 },
  };
  const jet = new T.Mesh(
    jetGeometry,
    new T.ShaderMaterial({
      uniforms: jetUniforms,
      vertexShader: JET_VERT,
      fragmentShader: JET_FRAG,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
    }),
  );
  jet.frustumCulled = false;
  jet.visible = false;
  jet.renderOrder = 3;
  jet.name = "fire-water-jet";

  const splashGeometry = new T.BufferGeometry(),
    index = new Float32Array(SPLASH_N * 3),
    seeds = new Float32Array(SPLASH_N * 4);
  let r = 0x2f6b;
  const rand = () => ((r = (r * 16807) % 2147483647) & 0xffff) / 0x10000;
  for (let i = 0; i < SPLASH_N; i++) {
    index[i * 3] = i;
    for (let k = 0; k < 4; k++) seeds[i * 4 + k] = rand();
  }
  splashGeometry.setAttribute("position", new T.BufferAttribute(index, 3));
  splashGeometry.setAttribute("seed", new T.BufferAttribute(seeds, 4));
  const splashUniforms = {
    uA: jetUniforms.uA,
    uB: jetUniforms.uB,
    uLob: jetUniforms.uLob,
    uHead: jetUniforms.uHead,
    uTail: jetUniforms.uTail,
    uN: { value: new T.Vector3(0, 0, 1) },
    uAge: { value: 0 },
    uOn: { value: 0 },
    uScale: { value: 600 },
    uIce: { value: 0 },
  };
  const splash = new T.Points(
    splashGeometry,
    new T.ShaderMaterial({
      uniforms: splashUniforms,
      vertexShader: SPLASH_VERT,
      fragmentShader: SPLASH_FRAG,
      transparent: true,
      depthWrite: false,
    }),
  );
  splash.frustumCulled = false;
  splash.visible = false;
  splash.renderOrder = 3;
  splash.name = "fire-water-splash";

  // Frost glaze, on the shadow proxy's skeleton.
  const frostMat = frostMaterial();
  let frost = null,
    frostSource = null,
    proxy = null,
    skin = null;
  dino.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    if (o.name === "dino-shadow-proxy") proxy = o;
    else skin ??= o;
  });
  function frostMesh() {
    const src = proxy ?? skin;
    if (!src || !src.skeleton) return null;
    const geo = src.geometry;
    if (!geo?.attributes?.position?.count) return null;
    if (frostSource !== geo) {
      const g = new T.BufferGeometry();
      for (const name of ["position", "skinIndex", "skinWeight"])
        if (geo.attributes[name]) g.setAttribute(name, geo.attributes[name]);
      if (geo.index) g.setIndex(geo.index);
      if (geo.attributes.normal) g.setAttribute("normal", geo.attributes.normal);
      else g.computeVertexNormals();
      if (frost) {
        frost.geometry.dispose();
        frost.geometry = g;
      } else {
        frost = new T.SkinnedMesh(g, frostMat);
        frost.name = "fire-frost";
        frost.frustumCulled = false;
        frost.castShadow = frost.receiveShadow = false;
        frost.renderOrder = 2;
        src.parent.add(frost);
        frost.position.copy(src.position);
        frost.quaternion.copy(src.quaternion);
        frost.scale.copy(src.scale);
        frost.bind(src.skeleton, src.bindMatrix);
      }
      frostSource = geo;
    }
    return frost;
  }

  // Once the round ends the clock stops, so frost and water fade on wall
  // time instead (0.8 s from the first frame with a reason). Pause keeps them.
  let endAt = null;
  let attached = false,
    last = null;
  const A = new T.Vector3(),
    B = new T.Vector3(),
    local = new T.Vector3();
  return function update(state, seconds) {
    if (!attached) {
      const scene = vans[0]?.parent ?? dino.parent;
      if (scene) {
        scene.add(jet, splash);
        attached = true;
      }
    }
    const dt = last === null ? 0 : Math.min(0.1, Math.max(0, seconds - last));
    last = seconds;
    if (!state?.reason) endAt = null;
    else endAt ??= seconds;
    const endFade =
      endAt === null ? 1 : Math.max(0, 1 - (seconds - endAt) / 0.8);
    material.userData.blink.value = Math.floor(seconds * 3.2) % 2;
    const clock = state?.clock ?? 0,
      vs = state?.v ?? [];
    vans.forEach((_, i) => setFire(i, !!vs[i]?.fire && !vs[i].absent));

    // The jet, from the snapshot's record and the round clock.
    const w = state?.water,
      age = w ? clock - w.start : -1,
      van = w ? vans[w.slot] : null,
      crew = w ? vs[w.slot] : null,
      e = w ? engines[w.slot] : null,
      spraying =
        !!w &&
        !!van &&
        !!crew &&
        !crew.absent &&
        !crew.down &&
        age >= 0 &&
        age < SPRAY_TIME + TRAVEL;
    // Where the water lands: the live (drawn) dinosaur's hide when it
    // reaches, else the record's point on the road.
    if (spraying) {
      if (w.reach ?? !Number.isFinite(w.x)) {
        surfacePoint(
          dino.position.x,
          dino.position.z,
          dino.rotation.y,
          van.position.x,
          van.position.z,
          _p,
        );
        B.set(_p.x, STRIKE_Y, _p.z);
      } else B.set(w.x, 0.15, w.z);
    }
    for (const [i, en] of engines.entries()) {
      if (!en?.on) continue;
      // Aim the turntable and raise the ladder while spraying; stow after.
      let yawGoal = 0,
        pitchGoal = 0;
      if (spraying && endFade > 0 && i === w.slot) {
        local.copy(B);
        vans[i].worldToLocal(local);
        yawGoal = Math.atan2(local.x, local.z + 1.62);
        const flat = Math.hypot(local.x, local.z + 1.62);
        pitchGoal = -Math.min(0.5, Math.max(0.12, Math.atan2(B.y - 1, flat) + 0.18));
      }
      const k = 1 - Math.exp(-7 * dt);
      let dy = yawGoal - en.yawNow;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      en.yawNow += dy * k;
      en.pitchNow += (pitchGoal - en.pitchNow) * k;
      en.yaw.rotation.y = en.yawNow;
      en.pitch.rotation.x = en.pitchNow;
    }
    jet.visible = splash.visible = spraying && endFade > 0;
    jetUniforms.uOpacity.value = endFade;
    if (spraying) {
      if (e?.on) {
        e.group.updateWorldMatrix(true, true);
        e.nozzle.getWorldPosition(A);
      } else {
        // Not an engine (a van told to spray): water from its roof.
        A.set(0, 2.6, 2.2);
        van.localToWorld(A);
      }
      const dist = A.distanceTo(B);
      jetUniforms.uA.value.copy(A);
      jetUniforms.uB.value.copy(B);
      jetUniforms.uLob.value = 0.8 + dist * 0.09;
      jetUniforms.uHead.value = Math.min(1, age / TRAVEL);
      jetUniforms.uTail.value = Math.max(0, Math.min(1, (age - SPRAY_TIME) / TRAVEL));
      jetUniforms.uTime.value = seconds;
      jetUniforms.uR1.value = 0.5 + dist * 0.022;
      splashUniforms.uN.value.set(A.x - B.x, 0, A.z - B.z).normalize();
      splashUniforms.uAge.value = Math.max(0, age - TRAVEL);
      splashUniforms.uOn.value =
        Math.min(1, (SPRAY_TIME + TRAVEL - age) / 0.25) * endFade;
      splashUniforms.uIce.value = w.hit ? 1 : 0;
      // Point size in pixels per metre at 1 m: viewport height / (2 tan(fov/2)).
      const h = globalThis.innerHeight ?? 800,
        dpr = Math.min(globalThis.devicePixelRatio ?? 1, 2);
      splashUniforms.uScale.value = (h * dpr) / (2 * Math.tan((47 * Math.PI) / 360));
    }

    // Frost while frozen.
    const f = frozenAmount(state) * endFade;
    if (f > 0) {
      const m = frostMesh();
      if (m) {
        m.visible = true;
        frostMat.userData.frost.value = f;
        frostMat.userData.time.value = seconds;
      }
    } else if (frost) frost.visible = false;
  };
}
