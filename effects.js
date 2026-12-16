import * as T from "three";
import { pavingAt } from "./parked-cars.js";
import {
  fallPlan,
  impactTime,
  toneOf,
  findBatch,
  buildingSeed,
  hash,
  chippedBlock,
  shiverBuilding,
  damageBuilding,
} from "./demolition.js";

// Dust, snow, glass, debris, ground marks, contact shadows and camera shake
// in four draw calls (demolition.js adds the rubble pile as the fifth):
//  1. sprites: camera-facing dust lit from the sun direction, plus additive
//     sparks and glass glints;
//  2. chunks: lit chipped stone blocks and facade slabs that tumble, bounce,
//     break into smaller pieces and come to rest;
//  3. decals: ground cracks, the broken ring of snow a stomp throws, the
//     dust stain left by a collapse, and the staged cracks up a building's
//     wall before it falls (wall decals stand upright on the outline);
//  4. contacts: soft dark blobs under the dinosaur's feet and the vehicles,
//     which keep them planted where the shadow map is coarse or off.
// All motion runs on a fixed 60 Hz step from seeded random numbers, so the
// same inputs give the same effect on every peer. State lives in typed arrays;
// live items are packed into the first instance slots each frame, so the GPU
// draws only what is alive and nothing when idle.
// A fifth, tiny draw shows the in-world score popup while one is up.
// The feet stay readable: dust that would cover them within about 4 m, or
// that sits between the camera and a foot, fades; resting debris and rubble
// near the feet sink or are trampled below about 1.2 m.

const SPRITES = 512,
  CHUNKS = 192,
  DECALS = 48,
  SHAKES = 32,
  STEP = 1 / 60,
  MAX_STEPS = 4,
  GRAVITY = 22; // above 9.8 so metre-scale debris falls snappily at game scale
// Per tier: share of particles emitted, pool caps, and a size boost that keeps
// thinner dust looking as dense.
const TIERS = [
  { share: 1, sprites: SPRITES, chunks: CHUNKS, grow: 1 },
  { share: 0.5, sprites: 256, chunks: 96, grow: 1.2 },
  { share: 0.25, sprites: 128, chunks: 48, grow: 1.35 },
];
const DUST = new T.Color(0xc9b8a0),
  // Linear colours of thrown snow, lit and in its own shade.
  SNOW = new T.Color(0.84, 0.88, 0.95),
  SNOW_SHADE = new T.Color(0.66, 0.71, 0.8),
  PAVING = new T.Color(0xc9a28f),
  GLASS = new T.Color(0xe8f6ff),
  SPARK_A = new T.Color(0x5cff1a),
  SPARK_B = new T.Color(0xffe14a),
  FLASH = new T.Color(0xd8ff8a),
  MISS_DUST = new T.Color(0.7, 0.68, 0.64),
  // The dud puff at a van whose miss landed out of sight: dark enough to
  // read over snow, grey so it never looks like the hit's green.
  DUD = new T.Color(0.3, 0.32, 0.35),
  // Stomp feedback: a dull grey for a miss, warm gold for a hit (distinct
  // from the dart hit's green).
  STOMP_MISS = new T.Color(0.3, 0.3, 0.29),
  HIT_A = new T.Color(1.0, 0.72, 0.22),
  HIT_B = new T.Color(1.0, 0.93, 0.7),
  CRACK = new T.Color(0.035, 0.03, 0.028);
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

// The camera of the last drawn frame (effects.update receives it) and the
// newest effects instance, so game.js can ask whether a miss is in sight
// without arena.js passing either through.
let viewCamera = null,
  latest = null;
const probe = new T.Vector3();
// The New Year tree's cone, where christmas.js stands it by default (arena.js
// samples the same cone for its own sight checks).
const TREE = { x: -5.5, z: 7.3, r: 7.2, h: 37 };
// Whether the segment from the camera to a point passes through a vertical
// cone or cylinder before reaching it.
function blocks(px, py, pz, c, x, z, r, h, cone) {
  for (let i = 1; i < 20; i++) {
    const t = i / 20,
      sx = c.x + (px - c.x) * t,
      sy = c.y + (py - c.y) * t,
      sz = c.z + (pz - c.z) * t;
    if (sy < 0 || sy > h) continue;
    if (Math.hypot(sx - x, sz - z) < (cone ? r * (1 - sy / h) : r)) return true;
  }
  return false;
}
// Where a missed dart struck, as this peer's camera saw it: "" when in view,
// else "offscreen", "tree" or "body" (behind the dinosaur, given as
// { x, z, r, h }). When it was out of sight, a dud puff rises from the firing
// van at (vanX, vanZ) so the player still sees that the shot missed.
export function missFeedback(x, y, z, vanX, vanZ, body) {
  const c = viewCamera;
  if (!c) return "";
  probe.set(x, Math.max(0.3, y), z).project(c);
  // The puff is about a metre across: one centred near the frame's edge is
  // half cut off, and the bottom corners sit under the touch controls.
  const where =
    probe.z > 1 || Math.abs(probe.x) > 0.9 || Math.abs(probe.y) > 0.86
      ? "offscreen"
      : blocks(x, y + 0.4, z, c.position, TREE.x, TREE.z, TREE.r, TREE.h, true)
        ? "tree"
        : body &&
            blocks(x, y + 0.4, z, c.position, body.x, body.z, body.r, body.h)
          ? "body"
          : "";
  if (where) latest?.dud(vanX, vanZ);
  return where;
}

// --- Textures --------------------------------------------------------------

// Soft lumpy puff: a few overlapping radial blobs read as a cloud, not a disc.
function puffTexture() {
  const size = 64,
    canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d"),
    blob = (x, y, r, a) => {
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, `rgba(255,255,255,${a})`);
      grad.addColorStop(0.55, `rgba(255,255,255,${a * 0.45})`);
      grad.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, size, size);
    };
  blob(32, 32, 30, 0.8);
  const lumps = [
    [22, 26, 14],
    [41, 24, 13],
    [36, 40, 15],
    [24, 40, 12],
    [32, 30, 11],
  ];
  for (const [x, y, r] of lumps) blob(x, y, r, 0.35);
  const texture = new T.CanvasTexture(canvas);
  texture.generateMipmaps = true;
  return texture;
}

// Four decal cells side by side: radial ground crack, shockwave ring, stain,
// and a wall crack that climbs and forks.
function decalTexture() {
  const cell = 256,
    canvas = document.createElement("canvas");
  canvas.width = cell * 4;
  canvas.height = cell;
  const g = canvas.getContext("2d"),
    random = (() => {
      let s = 12345;
      return () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 4294967296;
      };
    })();
  // Crack: dark crushed centre, radial fissures that fork and thin out.
  const c = cell / 2;
  let grad = g.createRadialGradient(c, c, 0, c, c, c * 0.42);
  grad.addColorStop(0, "rgba(0,0,0,0.75)");
  grad.addColorStop(0.6, "rgba(0,0,0,0.35)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, cell, cell);
  g.strokeStyle = "rgba(0,0,0,0.95)";
  g.lineCap = "round";
  const fissure = (x, y, a, len, w, depth) => {
    let px = x,
      py = y;
    const steps = 7;
    for (let k = 0; k < steps; k++) {
      a += (random() - 0.5) * 0.7;
      const nx = px + Math.cos(a) * (len / steps),
        ny = py + Math.sin(a) * (len / steps);
      g.lineWidth = Math.max(0.6, w * (1 - k / steps));
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(nx, ny);
      g.stroke();
      px = nx;
      py = ny;
      if (depth < 2 && random() < 0.28)
        fissure(
          px,
          py,
          a + (random() < 0.5 ? -1 : 1) * (0.5 + random() * 0.6),
          len * 0.45,
          w * 0.6,
          depth + 1,
        );
    }
  };
  for (let k = 0; k < 11; k++) {
    const a = (k / 11) * Math.PI * 2 + random() * 0.4;
    fissure(
      c + Math.cos(a) * 10,
      c + Math.sin(a) * 10,
      a,
      c * (0.55 + random() * 0.4),
      4.5,
      0,
    );
  }
  // A broken ring where the slab sheared.
  g.lineWidth = 1.6;
  for (let k = 0; k < 9; k++) {
    const a0 = random() * Math.PI * 2;
    g.beginPath();
    g.arc(c, c, c * (0.3 + random() * 0.12), a0, a0 + 0.3 + random() * 0.5);
    g.stroke();
  }
  // Shockwave of thrown snow: a lumpy, broken ring. Clumps of uneven size
  // sit on a radius that wanders with two low harmonics, three or four gaps
  // break it, and loose powder scatters inside, so no part reads as a circle.
  g.save();
  g.beginPath();
  g.rect(cell, 0, cell, cell);
  g.clip();
  const p1 = random() * 6.3,
    p2 = random() * 6.3,
    p3 = random() * 6.3;
  for (let k = 0; k < 150; k++) {
    const a = (k / 150) * Math.PI * 2 + (random() - 0.5) * 0.05,
      wander = 0.07 * Math.sin(2 * a + p1) + 0.05 * Math.sin(3 * a + p2),
      gap = Math.sin(3 * a + p3) + 0.5 * Math.sin(5 * a + p1);
    if (gap < -0.95 && random() < 0.85) continue;
    const r = c * (0.74 + wander + (random() - 0.5) * 0.1),
      x = cell + c + Math.cos(a) * r,
      y = c + Math.sin(a) * r,
      size = c * (0.04 + random() * random() * 0.12),
      strength = gap < -0.6 ? 0.35 : 0.75;
    grad = g.createRadialGradient(x, y, 0, x, y, size);
    grad.addColorStop(0, `rgba(255,255,255,${strength})`);
    grad.addColorStop(0.6, `rgba(255,255,255,${strength * 0.45})`);
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(x - size, y - size, size * 2, size * 2);
  }
  for (let k = 0; k < 60; k++) {
    const a = random() * Math.PI * 2,
      r = c * (0.25 + 0.5 * Math.sqrt(random())),
      x = cell + c + Math.cos(a) * r,
      y = c + Math.sin(a) * r,
      size = c * (0.015 + random() * 0.03);
    g.fillStyle = `rgba(255,255,255,${0.25 + random() * 0.35})`;
    g.beginPath();
    g.ellipse(
      x,
      y,
      size,
      size * (0.6 + random() * 0.4),
      random() * 3,
      0,
      Math.PI * 2,
    );
    g.fill();
  }
  g.restore();
  // Stain: overlapping soft blotches.
  for (let k = 0; k < 14; k++) {
    const x = cell * 2 + c + (random() - 0.5) * c * 0.9,
      y = c + (random() - 0.5) * c * 0.9,
      r = c * (0.25 + random() * 0.35);
    grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, "rgba(255,255,255,0.32)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(cell * 2, 0, cell, cell);
  }
  // Wall crack: a jagged fissure up the middle with forks, and a few
  // spalled chips where the face broke off.
  g.save();
  g.beginPath();
  g.rect(cell * 3, 0, cell, cell);
  g.clip();
  g.strokeStyle = "rgba(0,0,0,0.95)";
  // A stepped fissure: it runs up a mortar joint, then along a bed joint,
  // and again, slanting one way, as cracks in ashlar do; it forks rarely.
  g.lineJoin = "miter";
  const stair = (x, y, slant, rise, w, depth) => {
    let px = x,
      py = y,
      climbed = 0;
    g.lineWidth = w;
    while (climbed < rise && py > 4 && py < cell - 2) {
      const up = 6 + random() * 14,
        across = slant * (4 + random() * 12);
      g.lineWidth = Math.max(1, w * (1 - climbed / rise));
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(px + (random() - 0.5) * 2, py - up);
      g.lineTo(px + across, py - up - (random() - 0.5) * 2);
      g.stroke();
      px += across;
      py -= up;
      climbed += up;
      if (depth < 1 && random() < 0.2)
        stair(px, py, -slant, (rise - climbed) * 0.5, w * 0.55, depth + 1);
    }
  };
  stair(cell * 3 + c, cell * 0.98, 0.7, cell * 0.92, 9, 0);
  stair(cell * 3 + c + 6, c * 1.25, -0.9, cell * 0.45, 6, 1);
  stair(cell * 3 + c - 4, c * 0.8, 1.1, cell * 0.3, 4, 1);
  for (let k = 0; k < 4; k++) {
    const x = cell * 3 + c + (random() - 0.5) * c * 0.7,
      y = c + (random() - 0.5) * c * 1.2,
      r = 4 + random() * 9;
    g.fillStyle = "rgba(0,0,0,0.55)";
    g.beginPath();
    g.moveTo(x - r, y);
    g.lineTo(x - r * 0.2, y - r * 0.8);
    g.lineTo(x + r, y - r * 0.1);
    g.lineTo(x + r * 0.3, y + r * 0.7);
    g.closePath();
    g.fill();
  }
  g.restore();
  const texture = new T.CanvasTexture(canvas);
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  return texture;
}

// --- Shaders ---------------------------------------------------------------

const spriteVertex = /* glsl */ `
  attribute vec4 aPosSize;   // world position, size in metres
  attribute vec4 aColAlpha;  // linear colour, opacity
  attribute vec2 aRotMode;   // sprite roll, 0 dust / 1 additive spark or glint
  varying vec2 vUv;
  varying vec4 vColor;
  varying float vAdd;
  varying vec2 vCorner;
  #include <fog_pars_vertex>
  void main() {
    vUv = uv;
    vColor = aColAlpha;
    vAdd = aRotMode.y;
    float c = cos(aRotMode.x), s = sin(aRotMode.x);
    vec2 rolled = mat2(c, s, -s, c) * position.xy;
    // Screen-aligned position on the puff, for the sphere-like lighting.
    vCorner = rolled * 2.0;
    vec4 mvPosition = modelViewMatrix * vec4(aPosSize.xyz, 1.0);
    mvPosition.xy += rolled * aPosSize.w;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

// Each puff is lit as a soft sphere: wrapped diffuse from the sun, cool sky
// fill, and light scattered through its thin edges when the sun is behind it.
// Premultiplied output lets dust (alpha blend) and sparks (mostly additive)
// share one draw call with ONE / ONE_MINUS_SRC_ALPHA blending.
const spriteFragment = /* glsl */ `
  uniform sampler2D map;
  uniform vec3 uSunView;
  uniform vec3 uSunColor;
  uniform vec3 uSkyColor;
  varying vec2 vUv;
  varying vec4 vColor;
  varying float vAdd;
  varying vec2 vCorner;
  #include <fog_pars_fragment>
  void main() {
    float t = texture2D(map, vUv).a;
    float a = mix(t, t * t * t * 2.2, vAdd) * vColor.a;
    if (a < 0.004) discard;
    vec3 n = normalize(vec3(vCorner, sqrt(max(0.05, 1.0 - dot(vCorner, vCorner) * 0.7))));
    float wrap = clamp(dot(n, uSunView) * 0.55 + 0.45, 0.0, 1.0);
    float scatter = pow(clamp(-uSunView.z, 0.0, 1.0), 3.0) * (1.0 - t) * 0.7;
    vec3 light = uSkyColor + uSunColor * (wrap + scatter);
    vec3 col = vColor.rgb * mix(light, vec3(1.0), vAdd);
    #ifdef USE_FOG
      #ifdef FOG_EXP2
        float fog = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
      #else
        float fog = smoothstep(fogNear, fogFar, vFogDepth);
      #endif
      col = mix(col, fogColor, fog * (1.0 - vAdd));
      a *= 1.0 - fog * vAdd;
      // Dust right in front of the lens would white out a phone screen.
      a *= mix(smoothstep(4.0, 16.0, vFogDepth), 1.0, vAdd);
    #endif
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - 0.6 * vAdd));
  }
`;

const decalVertex = /* glsl */ `
  attribute vec4 aPlace;   // x, z, size, rotation
  attribute vec4 aTint;    // linear colour, opacity
  attribute float aCell;
  attribute vec3 aWall;    // wall decals: centre height, wall direction, 1
  varying vec2 vUv;
  varying vec4 vTint;
  #include <fog_pars_vertex>
  void main() {
    vUv = vec2((aCell + uv.x) / 4.0, uv.y);
    vTint = aTint;
    float c = cos(aPlace.w), s = sin(aPlace.w);
    vec2 p = mat2(c, s, -s, c) * position.xy * aPlace.z;
    // Just above the plaza paving (0.07) and lawns, under kerbs. The quad's
    // y maps to -z so it faces up. A wall decal stands upright along the
    // wall at its own height instead (drawn double sided).
    vec3 world = vec3(aPlace.x + p.x, 0.14, aPlace.y - p.y);
    if (aWall.z > 0.5)
      world = vec3(aPlace.x + cos(aWall.y) * p.x, aWall.x + p.y, aPlace.y + sin(aWall.y) * p.x);
    vec4 mvPosition = modelViewMatrix * vec4(world, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const decalFragment = /* glsl */ `
  uniform sampler2D map;
  varying vec2 vUv;
  varying vec4 vTint;
  #include <fog_pars_fragment>
  void main() {
    float a = texture2D(map, vUv).a * vTint.a;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vTint.rgb, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

// Contact shadows: a soft dark ellipse per instance, flat at its own height
// (the ground or a vehicle roof). Real shadow maps are coarse or off on
// phones, so this keeps the feet and vehicles planted. One instanced draw.
const contactVertex = /* glsl */ `
  attribute vec4 aSpot;   // x, y, z, rotation
  attribute vec3 aDim;    // half length, half width, opacity
  varying vec2 vUv;
  varying float vAlpha;
  #include <fog_pars_vertex>
  void main() {
    vUv = uv * 2.0 - 1.0;
    vAlpha = aDim.z;
    float c = cos(aSpot.w), s = sin(aSpot.w);
    vec2 p = position.xy * 2.0 * aDim.xy;
    p = vec2(c * p.x + s * p.y, -s * p.x + c * p.y);
    vec4 mvPosition = modelViewMatrix * vec4(aSpot.x + p.x, aSpot.y, aSpot.z - p.y, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const contactFragment = /* glsl */ `
  varying vec2 vUv;
  varying float vAlpha;
  #include <fog_pars_fragment>
  void main() {
    float d = dot(vUv, vUv);
    float a = vAlpha * (1.0 - smoothstep(0.0, 1.0, d)) * (1.0 - 0.35 * smoothstep(0.0, 0.25, d));
    if (a < 0.004) discard;
    #ifdef USE_FOG
      a *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
    #endif
    gl_FragColor = vec4(0.02, 0.025, 0.035, a);
  }
`;
const CONTACTS = 24;

export function createEffects(scene) {
  let tier = TIERS[0];

  // --- Seeded random numbers ----------------------------------------------
  let rs = 1;
  function seed(n) {
    rs = n >>> 0 || 1;
  }
  function next() {
    let x = rs;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    rs = x >>> 0;
    return rs / 4294967296;
  }
  const rand = (a, b) => a + next() * (b - a);
  const count = (n) => Math.max(1, Math.round(n * tier.share));
  const posSeed = (x, z, salt) =>
    hash(Math.round(x * 50), Math.round(z * 50), salt);

  // --- Sprites --------------------------------------------------------------
  const puff = puffTexture();
  const spriteGeometry = new T.PlaneGeometry(1, 1);
  const posSize = new T.InstancedBufferAttribute(
      new Float32Array(SPRITES * 4),
      4,
    ),
    colAlpha = new T.InstancedBufferAttribute(new Float32Array(SPRITES * 4), 4),
    rotMode = new T.InstancedBufferAttribute(new Float32Array(SPRITES * 2), 2);
  for (const a of [posSize, colAlpha, rotMode]) a.setUsage(T.DynamicDrawUsage);
  spriteGeometry.setAttribute("aPosSize", posSize);
  spriteGeometry.setAttribute("aColAlpha", colAlpha);
  spriteGeometry.setAttribute("aRotMode", rotMode);
  const spriteMaterial = new T.ShaderMaterial({
    uniforms: T.UniformsUtils.merge([
      T.UniformsLib.fog,
      {
        map: { value: null },
        uSunView: { value: new T.Vector3(0, 1, 0) },
        uSunColor: { value: new T.Color(0.66, 0.6, 0.52) },
        uSkyColor: { value: new T.Color(0.47, 0.5, 0.56) },
      },
    ]),
    vertexShader: spriteVertex,
    fragmentShader: spriteFragment,
    fog: true,
    transparent: true,
    depthWrite: false,
    blending: T.CustomBlending,
    blendSrc: T.OneFactor,
    blendDst: T.OneMinusSrcAlphaFactor,
  });
  spriteMaterial.uniforms.map.value = puff;
  const sunWorld = new T.Vector3(-48, 62, 30).normalize();
  const sprites = new T.InstancedMesh(spriteGeometry, spriteMaterial, SPRITES);
  sprites.frustumCulled = false;
  sprites.count = 0;
  sprites.visible = false;
  sprites.renderOrder = 10;
  scene.add(sprites);

  // life <= 0 marks a free slot; a negative age is a start delay, which lets
  // one call schedule a whole collapse over several seconds.
  const S = {
    x: new Float32Array(SPRITES),
    y: new Float32Array(SPRITES),
    z: new Float32Array(SPRITES),
    vx: new Float32Array(SPRITES),
    vy: new Float32Array(SPRITES),
    vz: new Float32Array(SPRITES),
    age: new Float32Array(SPRITES),
    life: new Float32Array(SPRITES),
    size0: new Float32Array(SPRITES),
    size1: new Float32Array(SPRITES),
    rot: new Float32Array(SPRITES),
    spin: new Float32Array(SPRITES),
    drag: new Float32Array(SPRITES),
    lift: new Float32Array(SPRITES),
    alpha: new Float32Array(SPRITES),
    fadeIn: new Float32Array(SPRITES),
    // 0 dust, 1 spark, 2 glass glint (additive, twinkling, falls)
    mode: new Uint8Array(SPRITES),
    r: new Float32Array(SPRITES),
    g: new Float32Array(SPRITES),
    b: new Float32Array(SPRITES),
  };
  let spriteCursor = 0;

  // A free slot below the tier's cap if there is one, else the ring cursor.
  function claim(life, cursor, cap) {
    for (let k = 0; k < cap; k++) {
      const i = (cursor + k) % cap;
      if (life[i] <= 0) return i;
    }
    return cursor % cap;
  }

  // One reusable parameter block instead of an object per particle.
  const P = {};
  function reset(x, y, z) {
    P.x = x;
    P.y = y;
    P.z = z;
    P.vx = P.vy = P.vz = 0;
    P.delay = 0;
    P.life = 1;
    P.size0 = 1;
    P.size1 = 1;
    P.spin = 0.6;
    P.drag = 1.5;
    P.lift = 0;
    P.alpha = 0.8;
    P.fadeIn = 0.08;
    P.mode = 0;
    P.color = DUST;
    P.tint = 1;
    return P;
  }
  function sprite() {
    // Reduced motion: slower, softer bursts and dimmer flashes.
    if (reducedMotion.matches) {
      P.vx *= 0.55;
      P.vy *= 0.55;
      P.vz *= 0.55;
      P.spin *= 0.3;
      if (P.mode === 1) P.alpha *= 0.5;
    }
    const i = claim(S.life, spriteCursor, tier.sprites);
    spriteCursor = (i + 1) % tier.sprites;
    S.x[i] = P.x;
    S.y[i] = P.y;
    S.z[i] = P.z;
    S.vx[i] = P.vx;
    S.vy[i] = P.vy;
    S.vz[i] = P.vz;
    S.age[i] = -P.delay;
    S.life[i] = P.life;
    const grow = P.mode ? 1 : tier.grow;
    S.size0[i] = P.size0 * grow;
    S.size1[i] = P.size1 * grow;
    S.rot[i] = next() * Math.PI * 2;
    S.spin[i] = (next() - 0.5) * P.spin;
    S.drag[i] = P.drag;
    S.lift[i] = P.lift;
    S.alpha[i] = P.alpha;
    S.fadeIn[i] = P.fadeIn;
    S.mode[i] = P.mode;
    S.r[i] = P.color.r * P.tint;
    S.g[i] = P.color.g * P.tint;
    S.b[i] = P.color.b * P.tint;
  }

  // --- Chunks ---------------------------------------------------------------
  const rockMaterial = new T.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0,
    flatShading: true,
  });
  // Facade fragments show their building's window grid on their two broad
  // faces: aFace = columns, rows, glass sheen (0 = a plain stone chunk).
  rockMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec4 aFace;\nvarying vec4 vFace;\nvarying vec3 vObj;\nvarying vec3 vObjN;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvFace = aFace; vObj = position; vObjN = normal;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec4 vFace;\nvarying vec3 vObj;\nvarying vec3 vObjN;",
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        if (vFace.x > 0.5 && abs(vObjN.z) > 0.6) {
          vec2 f = fract((vObj.xy / 0.94 + 0.5) * vFace.xy);
          float win = step(0.26, f.x) * step(f.x, 0.74) * step(0.2, f.y) * step(f.y, 0.8);
          float frame = step(0.2, f.x) * step(f.x, 0.8) * step(0.13, f.y) * step(f.y, 0.86) - win;
          // Dressed stone round each opening, a sill below it.
          float sill = step(0.08, f.y) * step(f.y, 0.13) * step(0.16, f.x) * step(f.x, 0.84);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.22 + 0.03, clamp(frame + sill, 0.0, 1.0) * 0.85);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.04, 0.05) + vFace.z * vec3(0.07, 0.1, 0.13), win);
        }`,
      );
  };
  rockMaterial.customProgramCacheKey = () => "fx-facade-1";
  const chunks = new T.InstancedMesh(chippedBlock(11), rockMaterial, CHUNKS);
  const faceAttr = new T.InstancedBufferAttribute(
    new Float32Array(CHUNKS * 4),
    4,
  );
  faceAttr.setUsage(T.DynamicDrawUsage);
  chunks.geometry.setAttribute("aFace", faceAttr);
  chunks.frustumCulled = false;
  // No shadow casting: it would add a draw call in the shadow pass.
  chunks.castShadow = false;
  chunks.receiveShadow = false;
  chunks.setColorAt(0, PAVING);
  chunks.instanceColor.setUsage(T.DynamicDrawUsage);
  chunks.instanceMatrix.setUsage(T.DynamicDrawUsage);
  chunks.count = 0;
  chunks.visible = false;
  scene.add(chunks);

  const C = {
    x: new Float32Array(CHUNKS),
    y: new Float32Array(CHUNKS),
    z: new Float32Array(CHUNKS),
    vx: new Float32Array(CHUNKS),
    vy: new Float32Array(CHUNKS),
    vz: new Float32Array(CHUNKS),
    rx: new Float32Array(CHUNKS),
    ry: new Float32Array(CHUNKS),
    rz: new Float32Array(CHUNKS),
    wx: new Float32Array(CHUNKS),
    wy: new Float32Array(CHUNKS),
    wz: new Float32Array(CHUNKS),
    sx: new Float32Array(CHUNKS),
    sy: new Float32Array(CHUNKS),
    sz: new Float32Array(CHUNKS),
    age: new Float32Array(CHUNKS),
    life: new Float32Array(CHUNKS),
    // 0 flying, 1 resting; bounces counts ground hits; gen 0 may break apart.
    phase: new Uint8Array(CHUNKS),
    bounces: new Uint8Array(CHUNKS),
    gen: new Uint8Array(CHUNKS),
    rest: new Float32Array(CHUNKS),
    hold: new Float32Array(CHUNKS),
    seed: new Uint32Array(CHUNKS),
    r: new Float32Array(CHUNKS),
    g: new Float32Array(CHUNKS),
    b: new Float32Array(CHUNKS),
    // Window grid of a facade fragment (columns 0 = plain), and how far it
    // has been pressed into the ground by a nearby foot.
    fc: new Float32Array(CHUNKS),
    fr: new Float32Array(CHUNKS),
    fg: new Float32Array(CHUNKS),
    trod: new Float32Array(CHUNKS),
  };
  let chunkCursor = 0;

  function chunk(
    x,
    y,
    z,
    vx,
    vy,
    vz,
    sx,
    sy,
    sz,
    delay,
    hold,
    color,
    shade,
    gen = 0,
  ) {
    const i = claim(C.life, chunkCursor, tier.chunks);
    chunkCursor = (i + 1) % tier.chunks;
    // Reduced motion: debris drops more than it flies.
    if (reducedMotion.matches) {
      vx *= 0.6;
      vy *= 0.6;
      vz *= 0.6;
    }
    C.fc[i] = 0;
    C.trod[i] = 0;
    C.x[i] = x;
    C.y[i] = y;
    C.z[i] = z;
    C.vx[i] = vx;
    C.vy[i] = vy;
    C.vz[i] = vz;
    C.rx[i] = next() * 6.3;
    C.ry[i] = next() * 6.3;
    C.rz[i] = next() * 6.3;
    C.wx[i] = (next() - 0.5) * 10;
    C.wy[i] = (next() - 0.5) * 6;
    C.wz[i] = (next() - 0.5) * 10;
    C.sx[i] = sx;
    C.sy[i] = sy;
    C.sz[i] = sz;
    C.age[i] = -delay;
    C.life[i] = delay + hold + 6;
    C.phase[i] = 0;
    C.bounces[i] = 0;
    C.gen[i] = gen;
    C.rest[i] = 0;
    C.hold[i] = hold;
    C.seed[i] = (next() * 4294967295) >>> 0 || 1;
    C.r[i] = color[0] * shade;
    C.g[i] = color[1] * shade;
    C.b[i] = color[2] * shade;
    if (reducedMotion.matches) {
      C.wx[i] *= 0.3;
      C.wy[i] *= 0.3;
      C.wz[i] *= 0.3;
    }
    return i;
  }
  const pavingTone = new Float32Array([PAVING.r, PAVING.g, PAVING.b]),
    greyTone = new Float32Array([0.42, 0.42, 0.41]),
    glassTone = new Float32Array([0.55, 0.7, 0.78]),
    snowTone = new Float32Array([0.84, 0.88, 0.95]),
    trimTone = new Float32Array([0.12, 0.13, 0.14]),
    // DC42 TREE: the New Year tree's needles and decorations.
    treeGreen = new Float32Array([0.13, 0.22, 0.14]),
    treeGold = new Float32Array([0.85, 0.64, 0.2]),
    treeRed = new Float32Array([0.55, 0.08, 0.1]);

  // --- Decals ---------------------------------------------------------------
  const decalTex = decalTexture();
  const decalGeometry = new T.PlaneGeometry(1, 1);
  const place = new T.InstancedBufferAttribute(new Float32Array(DECALS * 4), 4),
    tintAttr = new T.InstancedBufferAttribute(new Float32Array(DECALS * 4), 4),
    cellAttr = new T.InstancedBufferAttribute(new Float32Array(DECALS), 1),
    wallAttr = new T.InstancedBufferAttribute(new Float32Array(DECALS * 3), 3);
  for (const a of [place, tintAttr, cellAttr, wallAttr])
    a.setUsage(T.DynamicDrawUsage);
  decalGeometry.setAttribute("aPlace", place);
  decalGeometry.setAttribute("aTint", tintAttr);
  decalGeometry.setAttribute("aCell", cellAttr);
  decalGeometry.setAttribute("aWall", wallAttr);
  const decalMaterial = new T.ShaderMaterial({
    uniforms: T.UniformsUtils.merge([
      T.UniformsLib.fog,
      { map: { value: null } },
    ]),
    vertexShader: decalVertex,
    fragmentShader: decalFragment,
    fog: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    side: T.DoubleSide,
  });
  decalMaterial.uniforms.map.value = decalTex;
  const decals = new T.InstancedMesh(decalGeometry, decalMaterial, DECALS);
  decals.frustumCulled = false;
  decals.count = 0;
  decals.visible = false;
  decals.renderOrder = 1;
  scene.add(decals);
  const D = {
    x: new Float32Array(DECALS),
    z: new Float32Array(DECALS),
    size0: new Float32Array(DECALS),
    size1: new Float32Array(DECALS),
    grow: new Float32Array(DECALS),
    rot: new Float32Array(DECALS),
    age: new Float32Array(DECALS),
    life: new Float32Array(DECALS),
    fade: new Float32Array(DECALS),
    alpha: new Float32Array(DECALS),
    cell: new Uint8Array(DECALS),
    r: new Float32Array(DECALS),
    g: new Float32Array(DECALS),
    b: new Float32Array(DECALS),
    // Wall decals: height (0 on the ground), wall direction, owner building
    // seed, and a fade-out countdown once the building starts to fall.
    wy: new Float32Array(DECALS),
    wa: new Float32Array(DECALS),
    owner: new Uint32Array(DECALS),
    kill: new Float32Array(DECALS),
  };
  // The building each wall crack is on.
  const decalOwner = new Array(DECALS).fill(null);
  let decalCursor = 0;
  // cell 0 crack, 1 ring, 2 stain, 3 wall crack. fade: share of life spent
  // fading out.
  function decal(
    cell,
    x,
    z,
    size0,
    size1,
    grow,
    life,
    fade,
    alpha,
    r,
    g,
    b,
    delay = 0,
  ) {
    const i = claim(D.life, decalCursor, DECALS);
    decalCursor = (i + 1) % DECALS;
    D.cell[i] = cell;
    D.x[i] = x;
    D.z[i] = z;
    D.size0[i] = size0;
    D.size1[i] = size1;
    D.grow[i] = grow;
    D.rot[i] = next() * Math.PI * 2;
    D.age[i] = -delay;
    D.life[i] = life;
    D.fade[i] = fade;
    D.alpha[i] = alpha;
    D.r[i] = r;
    D.g[i] = g;
    D.b[i] = b;
    D.wy[i] = 0;
    D.owner[i] = 0;
    D.kill[i] = 0;
    decalOwner[i] = null;
    return i;
  }

  // --- Contact shadows ------------------------------------------------------
  const contactGeometry = new T.PlaneGeometry(1, 1);
  const spot = new T.InstancedBufferAttribute(
      new Float32Array(CONTACTS * 4),
      4,
    ),
    dim = new T.InstancedBufferAttribute(new Float32Array(CONTACTS * 3), 3);
  for (const a of [spot, dim]) a.setUsage(T.DynamicDrawUsage);
  contactGeometry.setAttribute("aSpot", spot);
  contactGeometry.setAttribute("aDim", dim);
  const contactMaterial = new T.ShaderMaterial({
    uniforms: T.UniformsUtils.clone(T.UniformsLib.fog),
    vertexShader: contactVertex,
    fragmentShader: contactFragment,
    fog: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const contacts = new T.InstancedMesh(
    contactGeometry,
    contactMaterial,
    CONTACTS,
  );
  contacts.frustumCulled = false;
  contacts.count = 0;
  contacts.visible = false;
  // Under the decals (renderOrder 1) and every transparent effect.
  contacts.renderOrder = 0;
  scene.add(contacts);

  // The dinosaur and the vehicles are found in the scene rather than passed
  // in: the dinosaur by its foot contract (userData.footPad, groundAt), the
  // underfoot props by userData.crush and the vans by their shadow-prism
  // geometry (userData.shadow). Searched again every two seconds, and at
  // once when the lobby choice changes the props.
  let dino = null,
    movers = [],
    searched = -10,
    feetOk = false;
  // Horizontal distance from (x, z) to the nearer foot.
  const footDistance = (x, z) =>
    Math.min(
      Math.hypot(x - feet[0], z - feet[2]),
      Math.hypot(x - feet[3], z - feet[5]),
    );
  const footPoint = new T.Vector3(),
    // The two feet of the last frame (x, y, z each), for keeping them clear.
    feet = new Float32Array(6),
    halves = new WeakMap(),
    box = new T.Box3();
  let moversVersion;
  function search() {
    // arena.js bumps scene.userData.moversVersion when the underfoot props
    // change, so a new lobby choice casts its contact shadows at once.
    const version = scene.userData.moversVersion;
    if (clock - searched < 2 && version === moversVersion) return;
    searched = clock;
    moversVersion = version;
    dino = null;
    movers = [];
    scene.traverse((o) => {
      if (o.userData.footPad && o.userData.footBones) dino = o;
      else if (
        o.userData.crush ||
        o.children.some((c) => c.geometry?.userData?.shadow)
      )
        movers.push(o);
    });
  }
  // Half length and half width of an object in its own frame, measured once.
  function halfSize(o) {
    let h = halves.get(o);
    if (h) return h;
    box.makeEmpty();
    o.traverse((c) => {
      if (!c.geometry) return;
      c.geometry.boundingBox ?? c.geometry.computeBoundingBox();
      box.union(c.geometry.boundingBox);
    });
    if (box.isEmpty())
      box.set(new T.Vector3(-1, 0, -2), new T.Vector3(1, 1, 2));
    h = {
      x: (box.max.x - box.min.x) * 0.5 * o.scale.x,
      z: (box.max.z - box.min.z) * 0.5 * o.scale.z,
    };
    halves.set(o, h);
    return h;
  }
  function contact(o, x, y, z, rot, hx, hz, alpha) {
    if (o >= CONTACTS || alpha < 0.01) return o;
    spot.array.set([x, y, z, rot], o * 4);
    dim.array.set([hx, hz, alpha], o * 3);
    return o + 1;
  }
  function updateContacts() {
    search();
    // Fainter where the shadow map already draws sharp shadows.
    const strength = tier === TIERS[0] ? 0.55 : 0.85;
    let n = 0;
    for (const v of movers) {
      if (!v.visible || !v.parent) continue;
      const h = halfSize(v);
      // Width runs along local x, length along local z.
      n = contact(
        n,
        v.position.x,
        Math.max(pavingAt(v.position.x, v.position.z), v.position.y) + 0.035,
        v.position.z,
        v.rotation.y,
        h.x * 1.25,
        h.z * 1.15,
        0.7 * strength,
      );
      // An underfoot vehicle's tyres each press a tight dark patch into the
      // paving, so a loaded wheel reads as standing on the road.
      const cfg = v.userData.crush?.cfg;
      if (cfg && cfg.wheelX > 0) {
        const c = Math.cos(v.rotation.y),
          sn = Math.sin(v.rotation.y);
        for (const side of [-1, 1])
          for (const wz of cfg.wheelZ) {
            const lx = side * (cfg.halfW - 0.13);
            const wx = v.position.x + lx * c + wz * sn,
              wzW = v.position.z - lx * sn + wz * c;
            n = contact(
              n,
              wx,
              Math.max(pavingAt(wx, wzW), v.position.y) + 0.038,
              wzW,
              v.rotation.y,
              0.24,
              cfg.wheelR * 0.8,
              Math.min(1, 0.35 + strength),
            );
          }
      }
    }
    const ground = dino?.userData.groundAt;
    feetOk = false;
    if (dino?.visible && ground) {
      feetOk = true;
      for (let i = 0; i < 2; i++) {
        dino.userData.footPad(i, footPoint);
        feet[i * 3] = footPoint.x;
        feet[i * 3 + 1] = footPoint.y;
        feet[i * 3 + 2] = footPoint.z;
        const top = ground(footPoint.x, footPoint.z),
          lift = Math.max(0, footPoint.y - top),
          // A lifted foot's blob spreads and fades.
          fade = 1 - Math.min(1, lift / 2.2),
          size = 0.9 + lift * 0.5;
        n = contact(
          n,
          footPoint.x,
          top + 0.04,
          footPoint.z,
          dino.rotation.y,
          size,
          size * 1.35,
          0.8 * strength * fade,
        );
      }
    }
    contacts.count = n;
    contacts.visible = n > 0;
    if (n > 0)
      for (const attr of [spot, dim]) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, n * attr.itemSize);
        attr.needsUpdate = true;
      }
  }
  const forward = { x: 0, z: 1 };
  // The dinosaur's heading as a unit vector; false if there is none.
  function heading() {
    search();
    if (!dino) return false;
    forward.x = Math.sin(dino.rotation.y);
    forward.z = Math.cos(dino.rotation.y);
    return true;
  }

  // --- Camera shake ---------------------------------------------------------
  // Trauma drives a noisy shake (amplitude = trauma squared, decaying fast
  // when strong and slowly in the tail); kicks drive an underdamped vertical
  // spring, the ground jolt that sells weight. Scheduled shakes let a
  // collapse thud on every floor.
  let trauma = 0,
    kickY = 0,
    kickV = 0,
    clock = 0;
  const camPos = new T.Vector3(0, 30, 30),
    Q = new Float32Array(SHAKES * 5);
  let queued = 0;
  function falloff(x, z) {
    if (x === undefined) return 1;
    const d = Math.hypot(camPos.x - x, camPos.y, camPos.z - z);
    return Math.min(1, Math.max(0.15, 1.3 - d / 70));
  }
  function shake(strength, x, z, kick = 0) {
    const k = falloff(x, z);
    trauma = Math.min(1, trauma + Math.max(0, strength) * k);
    kickV -= kick * k * 9;
  }
  function later(delay, strength, kick, x, z) {
    if (queued >= SHAKES) return;
    const o = queued++ * 5;
    Q[o] = delay;
    Q[o + 1] = strength;
    Q[o + 2] = kick;
    Q[o + 3] = x;
    Q[o + 4] = z;
  }
  const wobble = (t, a, b, c) =>
    (Math.sin(t * a) +
      Math.sin(t * b + 1.7) * 0.6 +
      Math.sin(t * c + 4.1) * 0.3) /
    1.9;
  const right = new T.Vector3(),
    up = new T.Vector3();

  // --- Footprint helpers ----------------------------------------------------
  const edge = { x: 0, z: 0, nx: 0, nz: 0, tx: 0, tz: 0, len: 0, t: 0 };
  // Random point on the outline with its outward normal and tangent. A bias
  // above 0 prefers the side facing (bx, bz).
  function onOutline(b, bias, bx, bz) {
    if (!b.p || b.n < 3) {
      const a = rand(0, Math.PI * 2),
        r = Math.sqrt((b.area ?? 200) / Math.PI);
      edge.nx = Math.cos(a);
      edge.nz = Math.sin(a);
      edge.x = b.x + edge.nx * r;
      edge.z = b.z + edge.nz * r;
      edge.tx = -edge.nz;
      edge.tz = edge.nx;
      return edge;
    }
    let perimeter = 0;
    for (let i = 0; i < b.n; i++) {
      const k = (i + 1) % b.n;
      perimeter += Math.hypot(
        b.p[k * 2] - b.p[i * 2],
        b.p[k * 2 + 1] - b.p[i * 2 + 1],
      );
    }
    for (let tries = 0; tries < 4; tries++) {
      let along = next() * perimeter,
        i = 0;
      for (; i < b.n - 1; i++) {
        const k = i + 1,
          len = Math.hypot(
            b.p[k * 2] - b.p[i * 2],
            b.p[k * 2 + 1] - b.p[i * 2 + 1],
          );
        if (along <= len) break;
        along -= len;
      }
      const k = (i + 1) % b.n,
        ax = b.p[i * 2],
        az = b.p[i * 2 + 1],
        dx = b.p[k * 2] - ax,
        dz = b.p[k * 2 + 1] - az,
        len = Math.hypot(dx, dz) || 1,
        t = Math.min(1, along / len);
      edge.x = ax + dx * t;
      edge.z = az + dz * t;
      edge.tx = dx / len;
      edge.tz = dz / len;
      edge.nx = dz / len;
      edge.nz = -dx / len;
      // Point the normal away from the centre whatever the winding.
      if (edge.nx * (edge.x - b.x) + edge.nz * (edge.z - b.z) < 0) {
        edge.nx = -edge.nx;
        edge.nz = -edge.nz;
      }
      if (bias <= 0 || edge.nx * bx + edge.nz * bz > rand(-1, 1) * (1 - bias))
        break;
    }
    return edge;
  }

  // --- Effects --------------------------------------------------------------

  // A heavy foot landing in snow. The burst is thrown outward in a few
  // uneven lobes, strongest forward along the heading, as clumps that arc and
  // drop and fine powder that hangs and settles within about a second. Snow
  // also kicks up from under each foot, and the ground keeps a lumpy, broken
  // ring of thrown snow. Seeded by position, so every peer sees the same.
  // Recent stomps and footfalls (x, z, clock), so a dinosaur that is stuck
  // in place does not throw the same burst over and over.
  const recentStomps = new Float32Array(8 * 3),
    recentSteps = new Float32Array(8 * 3);
  let stompRing = 0,
    stepRing = 0;
  recentStomps.fill(-99);
  recentSteps.fill(-99);
  // Index of a recent entry within r metres and the time window, or -1.
  function recent(list, x, z, r, from, to) {
    for (let k = 0; k < 8; k++) {
      const age = clock - list[k * 3 + 2];
      if (age < from || age > to) continue;
      if (Math.hypot(list[k * 3] - x, list[k * 3 + 1] - z) < r) return k;
    }
    return -1;
  }
  function remember(list, k, x, z) {
    list[k * 3] = x;
    list[k * 3 + 1] = z;
    list[k * 3 + 2] = clock;
  }

  function stomp(x, z) {
    // A stomp on the spot of one 0.1 to 3 s ago (both feet land together, so
    // not sooner) repeats only a light kick: no new crack, ring or clumps.
    const repeat = recent(recentStomps, x, z, 3, 0.1, 3) >= 0;
    remember(recentStomps, stompRing, x, z);
    stompRing = (stompRing + 1) % 8;
    if (repeat) {
      step(x, z, 1.3, true);
      shake(0, x, z, 0.25);
      return;
    }
    seed(posSeed(x, z, 1));
    let fx, fz;
    if (heading()) {
      fx = forward.x;
      fz = forward.z;
    } else {
      const a = rand(0, Math.PI * 2);
      fx = Math.cos(a);
      fz = Math.sin(a);
    }
    // Cracked paving under the packed snow, a fast broken shock ring, and
    // the thrown snow lying ahead of the foot.
    decal(0, x, z, 3, rand(8, 9.5), 0.12, 14, 0.35, 0.8, 0.07, 0.06, 0.05);
    // Both rings are faint and fade from the start (fade share ~1), so the
    // eye reads the uneven snow over them, never a white circle.
    decal(
      1,
      x,
      z,
      3,
      rand(15, 18),
      0.5,
      0.7,
      0.95,
      0.22,
      SNOW.r,
      SNOW.g,
      SNOW.b,
    );
    decal(
      1,
      x + fx * 1.5,
      z + fz * 1.5,
      2,
      rand(9, 11),
      0.35,
      3,
      0.85,
      0.2,
      SNOW.r,
      SNOW.g,
      SNOW.b,
    );
    decal(
      2,
      x + fx * 3,
      z + fz * 3,
      3,
      rand(8, 10),
      0.4,
      5,
      0.6,
      0.3,
      SNOW.r,
      SNOW.g,
      SNOW.b,
    );
    // Lobes of snow: random bearings, each with its own strength, which a
    // forward bias raises ahead of the dinosaur and lowers behind it.
    const lobes = 3 + Math.floor(next() * 3),
      puffs = count(42);
    for (let l = 0; l < lobes; l++) {
      const a = rand(0, Math.PI * 2),
        c = Math.cos(a),
        s = Math.sin(a),
        ahead = c * fx + s * fz,
        strength =
          rand(0.5, 1) *
          (0.75 + 0.6 * Math.max(0, ahead) - 0.3 * Math.max(0, -ahead)),
        spread = rand(0.12, 0.35),
        n = Math.max(1, Math.round((puffs / lobes) * (0.5 + strength * 0.7)));
      for (let k = 0; k < n; k++) {
        const b = a + rand(-spread, spread),
          bc = Math.cos(b),
          bs = Math.sin(b),
          // Most puffs stop short and a few fly far, so the burst fills
          // its lobe unevenly instead of piling up on one radius.
          v = 16 * strength * (0.1 + 0.9 * Math.pow(next(), 1.6)),
          start = rand(0.3, 1.8);
        reset(x + bc * start, rand(0.3, 1.1), z + bs * start);
        P.vx = bc * v + fx * rand(0.5, 3);
        P.vy = rand(1.5, 4.5) * strength;
        P.vz = bs * v + fz * rand(0.5, 3);
        P.drag = rand(2.4, 3.4);
        P.lift = rand(-2.2, -0.8);
        P.life = rand(0.8, 1.3);
        P.size0 = rand(0.6, 1.3);
        P.size1 = rand(1.4, 3);
        P.alpha = rand(0.45, 0.8);
        P.color = next() < 0.3 ? SNOW_SHADE : SNOW;
        P.tint = rand(0.95, 1.05);
        sprite();
      }
      // Clumps arc out of the stronger lobes and drop.
      for (let k = 0, m2 = count(strength > 0.8 ? 3 : 1); k < m2; k++) {
        const b = a + rand(-spread, spread),
          v = rand(4, 9) * strength,
          sz = rand(0.14, 0.38);
        chunk(
          x + Math.cos(b) * rand(0.8, 1.6),
          0.4,
          z + Math.sin(b) * rand(0.8, 1.6),
          Math.cos(b) * v + fx * 1.5,
          rand(5, 9) * strength,
          Math.sin(b) * v + fz * 1.5,
          sz * rand(1, 1.5),
          sz * rand(0.6, 1),
          sz * rand(1, 1.4),
          0,
          rand(0.4, 0.9),
          snowTone,
          rand(0.92, 1.05),
        );
      }
    }
    // Fine powder rolling forward and up, then hanging a moment.
    for (let k = 0, n = count(10); k < n; k++) {
      const side = rand(-1, 1),
        v = rand(3, 7);
      reset(
        x + fx * rand(0.5, 2) - fz * side,
        rand(0.5, 1.5),
        z + fz * rand(0.5, 2) + fx * side,
      );
      P.vx = fx * v - fz * side * rand(1, 3);
      P.vy = rand(2.5, 5.5);
      P.vz = fz * v + fx * side * rand(1, 3);
      P.drag = 2;
      P.lift = rand(-1.2, -0.4);
      P.life = rand(1, 1.5);
      P.size0 = rand(1.4, 2.2);
      P.size1 = rand(3.6, 5.4);
      P.alpha = 0.4;
      P.fadeIn = 0.12;
      P.color = SNOW;
      sprite();
    }
    // Snow kicked from under each foot.
    for (let f = 0; f < 2; f++) {
      let px = x - fz * (f ? 1.1 : -1.1),
        pz = z + fx * (f ? 1.1 : -1.1);
      if (dino) {
        dino.userData.footPad(f, footPoint);
        if (Math.hypot(footPoint.x - x, footPoint.z - z) < 6) {
          px = footPoint.x;
          pz = footPoint.z;
        }
      }
      for (let k = 0, n = count(6); k < n; k++) {
        const a = rand(0, Math.PI * 2),
          v = rand(1.5, 4);
        reset(px + Math.cos(a) * 0.4, 0.3, pz + Math.sin(a) * 0.4);
        P.vx = Math.cos(a) * v + fx * rand(1, 4);
        P.vy = rand(2.5, 6);
        P.vz = Math.sin(a) * v + fz * rand(1, 4);
        P.drag = 2.6;
        P.lift = -2.5;
        P.life = rand(0.6, 1);
        P.size0 = 0.5;
        P.size1 = rand(1.4, 2.2);
        P.alpha = 0.85;
        P.color = SNOW;
        sprite();
      }
      const v = rand(2, 5);
      chunk(
        px,
        0.3,
        pz,
        fx * v + rand(-1, 1),
        rand(4, 7),
        fz * v + rand(-1, 1),
        0.22,
        0.16,
        0.2,
        0,
        rand(0.4, 0.8),
        snowTone,
        rand(0.95, 1.05),
      );
    }
    // A few paving chips where the slab cracked.
    for (let k = 0, n = count(5); k < n; k++) {
      const a = rand(0, Math.PI * 2),
        v = rand(2, 5),
        s = rand(0.12, 0.3);
      chunk(
        x + Math.cos(a) * rand(0.6, 1.6),
        0.3,
        z + Math.sin(a) * rand(0.6, 1.6),
        Math.cos(a) * v,
        rand(5, 9),
        Math.sin(a) * v,
        s * rand(1, 1.6),
        s * rand(0.4, 0.8),
        s * rand(1, 1.5),
        0,
        rand(1.5, 3),
        k % 2 ? greyTone : pavingTone,
        rand(0.75, 1.05),
      );
    }
    shake(0, x, z, 0.5);
  }

  // A footfall: a small snow kick thrown forward. A foot that comes down
  // again where it landed in the last 2.5 s (the dinosaur pushing against
  // something without moving) throws nothing, so no dust loop repeats.
  function step(x, z, scale = 1, force = false) {
    if (!force) {
      const k = recent(recentSteps, x, z, 0.9, 0, 2.5);
      if (k >= 0) {
        remember(recentSteps, k, x, z);
        return;
      }
      remember(recentSteps, stepRing, x, z);
      stepRing = (stepRing + 1) % 8;
    }
    seed(posSeed(x, z, 2));
    let fx = 0,
      fz = 0;
    if (heading()) {
      fx = forward.x;
      fz = forward.z;
    }
    for (let k = 0, n = count(6); k < n; k++) {
      const a = rand(0, Math.PI * 2),
        v = rand(1.2, 2.8) * scale;
      reset(
        x + Math.cos(a) * 0.5 * scale,
        0.3 * scale,
        z + Math.sin(a) * 0.5 * scale,
      );
      P.vx = Math.cos(a) * v + fx * rand(0.5, 2.5) * scale;
      P.vy = rand(0.8, 2.2) * scale;
      P.vz = Math.sin(a) * v + fz * rand(0.5, 2.5) * scale;
      P.drag = 3;
      P.lift = -1.2;
      P.life = rand(0.7, 1.1);
      P.size0 = 0.6 * scale;
      P.size1 = rand(1.5, 2.2) * scale;
      P.alpha = 0.65;
      P.color = SNOW;
      sprite();
    }
    shake(0.02 * scale, x, z, 0.08 * scale);
  }

  // Vehicle damage, called by the arena only where it happens: a parked car
  // newly flattened ("car", at its roof) or a roof dent that deepened
  // ("dent", at the dent). Glass bursts in glints and chips, a dark bit of
  // trim flies and the roof's snow slides off. strength 0 to 1 scales it.
  // Seeded by the point, so peers that apply the same damage see the same.
  function crush(x, y, z, kind = "dent", strength = 1) {
    seed(posSeed(x, z, kind === "car" ? 7 : 8));
    const car = kind === "car",
      spread = car ? 1 : 0.35,
      amount = Math.max(0.2, Math.min(1, strength)) * (car ? 1 : 0.7);
    let fx = 0,
      fz = 0;
    if (heading()) {
      fx = forward.x;
      fz = forward.z;
    }
    for (let j = 0, n = count(9 * amount); j < n; j++) {
      const b = rand(0, Math.PI * 2),
        v = rand(2, 6);
      reset(
        x + Math.cos(b) * rand(0, spread),
        y + rand(-0.3, 0.1),
        z + Math.sin(b) * rand(0, spread),
      );
      P.vx = Math.cos(b) * v + fx * 1.5;
      P.vy = rand(2, 5);
      P.vz = Math.sin(b) * v + fz * 1.5;
      P.drag = 0.8;
      P.lift = -14;
      P.life = rand(0.6, 1.1);
      P.size0 = rand(0.5, 0.9);
      P.size1 = 0.25;
      P.alpha = 1;
      P.mode = 2;
      P.fadeIn = 0.01;
      P.spin = 0;
      P.color = GLASS;
      sprite();
    }
    for (let j = 0, n = count(5 * amount); j < n; j++) {
      const b = rand(0, Math.PI * 2),
        v = rand(1.5, 4.5),
        s = rand(0.08, 0.2),
        trim = j % 3 === 2;
      chunk(
        x + Math.cos(b) * rand(0, spread),
        y,
        z + Math.sin(b) * rand(0, spread),
        Math.cos(b) * v + fx,
        rand(3, 6),
        Math.sin(b) * v + fz,
        s * rand(1, 2),
        s * 0.3,
        s * rand(1, 1.6),
        0,
        rand(1.5, 2.5),
        trim ? trimTone : glassTone,
        rand(0.8, 1.1),
      );
    }
    // The roof's snow slides off in a soft sheet.
    for (let j = 0, n = count(5 * amount); j < n; j++) {
      const b = rand(0, Math.PI * 2);
      reset(
        x + Math.cos(b) * (0.4 + spread),
        y + 0.15,
        z + Math.sin(b) * (0.4 + spread),
      );
      P.vx = Math.cos(b) * rand(1, 3);
      P.vy = rand(0.5, 2);
      P.vz = Math.sin(b) * rand(1, 3);
      P.drag = 2.2;
      P.lift = -4;
      P.life = rand(0.8, 1.2);
      P.size0 = 0.8;
      P.size1 = rand(1.8, 2.6);
      P.alpha = 0.7;
      P.color = SNOW;
      sprite();
    }
  }

  function dart(x, y, z) {
    seed(posSeed(x, z, 3));
    reset(x, y, z);
    // A small, short flash at the needle, then a puff off the hide.
    P.life = 0.16;
    P.size0 = 1.8;
    P.size1 = 0.6;
    P.alpha = 1;
    P.mode = 1;
    P.fadeIn = 0.01;
    P.color = FLASH;
    sprite();
    for (let k = 0, n = count(10); k < n; k++) {
      const u = rand(-1, 1),
        a = rand(0, Math.PI * 2),
        r = Math.sqrt(1 - u * u),
        v = rand(2.5, 4.5);
      reset(x, y, z);
      P.vx = r * Math.cos(a) * v;
      P.vy = u * v + 1.5;
      P.vz = r * Math.sin(a) * v;
      P.drag = 4.5;
      P.lift = -3;
      P.life = rand(0.4, 0.65);
      P.size0 = rand(0.45, 0.7);
      P.size1 = 0.15;
      P.alpha = 1;
      P.mode = 1;
      P.fadeIn = 0.01;
      P.spin = 0;
      P.color = next() < 0.5 ? SPARK_A : SPARK_B;
      sprite();
    }
  }

  // A dart that missed, at the height it actually struck: a grey puff of
  // plaster or snow and a few dull chips, no flash and none of the hit's
  // green, so a miss never reads as damage.
  function miss(x, y, z, wall = false) {
    seed(posSeed(x, z, 9));
    for (let k = 0, n = count(8); k < n; k++) {
      const a = rand(0, Math.PI * 2),
        v = rand(0.8, 2);
      reset(x, Math.max(0.15, y), z);
      P.vx = Math.cos(a) * v;
      P.vy = rand(0.3, 1.2);
      P.vz = Math.sin(a) * v;
      P.drag = 3.5;
      P.lift = wall ? -2.5 : -1;
      P.life = rand(0.45, 0.75);
      P.size0 = 0.35;
      P.size1 = rand(0.9, 1.3);
      P.alpha = 0.7;
      P.color = wall ? MISS_DUST : SNOW;
      sprite();
    }
  }

  // A dud at the van: a quick pop of pale puffs off the roof launcher
  // ringed by dark-grey ones, rising and thinning out. Pale reads over the
  // asphalt, dark over snow; neither has the hit's green or flash. Called
  // when the miss itself was out of sight.
  function dud(x, z, y = 2.6) {
    seed(posSeed(x, z, 11));
    for (let k = 0, n = Math.max(8, count(12)); k < n; k++) {
      const pale = k % 2 === 0,
        a = (k / n) * Math.PI * 2 + rand(-0.25, 0.25),
        v = pale ? rand(0.6, 1) : rand(1.8, 2.4);
      reset(x + Math.cos(a) * 0.4, y + 0.7, z + Math.sin(a) * 0.4);
      P.vx = Math.cos(a) * v;
      P.vy = pale ? rand(2.4, 3.2) : rand(1.2, 1.8);
      P.vz = Math.sin(a) * v;
      P.drag = 2.6;
      P.lift = 0.6;
      P.life = rand(0.8, 1);
      P.size0 = pale ? 1.1 : 0.9;
      P.size1 = pale ? rand(2.4, 2.9) : rand(2, 2.4);
      P.alpha = 1;
      P.fadeIn = 0.03;
      P.color = pale ? SNOW : DUD;
      sprite();
    }
  }

  // --- Stomp, landing and roller feedback -----------------------------------

  // A stomp that broke nothing: a small, dull, low puff, no debris.
  function stompMiss(x, z) {
    seed(posSeed(x, z, 21));
    for (let k = 0, n = Math.max(8, count(14)); k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rand(-0.3, 0.3),
        v = rand(0.7, 1.7);
      reset(x + Math.cos(a) * 0.6, rand(0.2, 0.45), z + Math.sin(a) * 0.6);
      P.vx = Math.cos(a) * v;
      P.vy = rand(0.15, 0.5);
      P.vz = Math.sin(a) * v;
      P.drag = 3.2;
      P.lift = -0.6;
      P.life = rand(0.6, 0.85);
      P.size0 = 0.7;
      P.size1 = rand(1.8, 2.4);
      P.alpha = 0.9;
      // Alternate dark and pale so the puff reads on snow and asphalt alike.
      P.color = k % 2 ? STOMP_MISS : SNOW_SHADE;
      P.tint = rand(0.9, 1.05);
      sprite();
    }
  }

  // A stomp that broke n buildings or cars: a quick warm ring flashing out
  // along the ground and a spray of gold sparks, so the hit is unmistakable.
  function stompHit(x, z, n = 1) {
    seed(posSeed(x, z, 22));
    const k = Math.max(1, Math.min(5, n | 0));
    decal(
      1,
      x,
      z,
      2,
      7 + 2 * k,
      0.22,
      0.65,
      0.95,
      0.75,
      HIT_A.r,
      HIT_A.g,
      HIT_A.b,
    );
    decal(1, x, z, 1, 4 + k, 0.14, 0.4, 0.95, 0.6, HIT_B.r, HIT_B.g, HIT_B.b);
    reset(x, 0.9, z);
    P.life = 0.18;
    P.size0 = 3.2;
    P.size1 = 1;
    P.alpha = 0.9;
    P.mode = 1;
    P.fadeIn = 0.01;
    P.color = HIT_B;
    sprite();
    for (let j = 0, m2 = count(Math.min(40, 12 + 7 * k)); j < m2; j++) {
      const a = rand(0, Math.PI * 2),
        v = rand(5, 10);
      reset(x + Math.cos(a) * 0.8, rand(0.2, 0.6), z + Math.sin(a) * 0.8);
      P.vx = Math.cos(a) * v;
      P.vy = rand(1.5, 4.5);
      P.vz = Math.sin(a) * v;
      P.drag = 2.4;
      P.lift = -10;
      P.life = rand(0.35, 0.6);
      P.size0 = rand(0.35, 0.55);
      P.size1 = 0.1;
      P.alpha = 1;
      P.mode = 1;
      P.fadeIn = 0.01;
      P.spin = 0;
      P.color = next() < 0.6 ? HIT_A : HIT_B;
      sprite();
    }
  }

  // DC42 TREE: the New Year tree (christmas.js) struck by a landing, stage
  // n 1..2. Snow and needles shake off the branches all round its foot,
  // popping bulbs spit warm sparks from the cone and a jolt goes through
  // the ground. x, z: the tree's centre; r: its foliage radius.
  function treeHit(x, z, n = 1, r = 6.8) {
    seed(posSeed(x, z, 40 + n));
    const k = Math.max(1, Math.min(2, n | 0));
    for (let j = 0, m = count(10 + 8 * k); j < m; j++) {
      const a = rand(0, Math.PI * 2),
        y = rand(2, 14 + 8 * k),
        rr = r * Math.max(0.15, 1 - y / 36) + 0.4;
      reset(x + Math.cos(a) * rr, y, z + Math.sin(a) * rr);
      P.vx = Math.cos(a) * rand(0.6, 1.8);
      P.vy = rand(-0.5, 0.6);
      P.vz = Math.sin(a) * rand(0.6, 1.8);
      P.drag = 1.6;
      P.lift = -2.8;
      P.life = rand(1.1, 1.8);
      P.delay = rand(0, 0.25);
      P.size0 = rand(0.8, 1.3);
      P.size1 = rand(2.2, 3.4);
      P.alpha = 0.85;
      P.color = j % 3 ? SNOW : SNOW_SHADE;
      sprite();
    }
    for (let j = 0, m = count(14 + 10 * k); j < m; j++) {
      const a = rand(0, Math.PI * 2),
        y = rand(3, 30),
        rr = r * Math.max(0.1, 1 - y / 36) + 0.5,
        v = rand(2, 5);
      reset(x + Math.cos(a) * rr, y, z + Math.sin(a) * rr);
      P.vx = Math.cos(a) * v;
      P.vy = rand(0.5, 3);
      P.vz = Math.sin(a) * v;
      P.drag = 1.4;
      P.lift = -9;
      P.life = rand(0.5, 0.9);
      P.delay = rand(0, 0.5);
      P.size0 = rand(0.3, 0.5);
      P.size1 = 0.08;
      P.alpha = 1;
      P.mode = 1;
      P.fadeIn = 0.01;
      P.spin = 0;
      P.color = next() < 0.7 ? HIT_B : HIT_A;
      sprite();
    }
    // A few baubles and broken bulbs drop to the stone at the foot.
    for (let j = 0, m = count(4 + 3 * k); j < m; j++) {
      const a = rand(0, Math.PI * 2),
        s = rand(0.12, 0.22);
      chunk(
        x + Math.cos(a) * r * 0.9,
        rand(3, 9),
        z + Math.sin(a) * r * 0.9,
        Math.cos(a) * rand(1, 3),
        rand(0, 2),
        Math.sin(a) * rand(1, 3),
        s,
        s,
        s,
        rand(0, 0.3),
        rand(4, 7),
        next() < 0.75 ? treeGold : treeRed,
        rand(0.85, 1.1),
        1,
      );
    }
    shake(0.18 + 0.08 * k, x, z, 0.2);
  }

  // DC42 TREE: the tree's fall, (x, z) its foot and (dirX, dirZ) the way it
  // falls, len its length on the ground. Called as it strikes the stone: a
  // long burst of snow along the whole line, broken branches, baubles and
  // shattered bulbs skidding outward, the star's gold sparks at the tip and
  // a heavy thump.
  function treeFall(x, z, dirX, dirZ, len = 35) {
    seed(posSeed(x, z, 47));
    const dl = Math.hypot(dirX, dirZ) || 1;
    dirX /= dl;
    dirZ /= dl;
    const sideX = -dirZ,
      sideZ = dirX;
    for (let j = 0, m = count(46); j < m; j++) {
      const t = rand(0.08, 1),
        half = 6.8 * (1 - t) + 0.6,
        s = rand(-1, 1) * half,
        px = x + dirX * len * t + sideX * s,
        pz = z + dirZ * len * t + sideZ * s,
        out = Math.sign(s) || 1;
      reset(px, rand(0.3, 1.5), pz);
      P.vx = sideX * out * rand(1.5, 4) + dirX * rand(0, 2);
      P.vy = rand(0.8, 2.6);
      P.vz = sideZ * out * rand(1.5, 4) + dirZ * rand(0, 2);
      P.drag = 1.8;
      P.lift = -0.4;
      P.life = rand(1.4, 2.4);
      // The tip lands last.
      P.delay = t * 0.18 + rand(0, 0.12);
      P.size0 = rand(1.4, 2.4);
      P.size1 = rand(4, 6.5);
      P.alpha = 0.85;
      P.fadeIn = 0.05;
      P.color = j % 3 ? SNOW : SNOW_SHADE;
      sprite();
    }
    // Broken branches (dark green) and decorations skid out from the line.
    for (let j = 0, m = count(30); j < m; j++) {
      const t = rand(0.1, 1),
        out = next() < 0.5 ? -1 : 1,
        half = 6.8 * (1 - t) + 0.4,
        branch = j % 3 !== 0,
        s = branch ? rand(0.25, 0.6) : rand(0.12, 0.22);
      chunk(
        x + dirX * len * t + sideX * out * half,
        rand(0.4, 2.5),
        z + dirZ * len * t + sideZ * out * half,
        sideX * out * rand(2, 6) + dirX * rand(0, 3),
        rand(1, 4),
        sideZ * out * rand(2, 6) + dirZ * rand(0, 3),
        branch ? s * 2.4 : s,
        branch ? s * 0.5 : s,
        branch ? s : s,
        t * 0.18 + rand(0, 0.15),
        rand(6, 10),
        branch ? treeGreen : next() < 0.7 ? treeGold : treeRed,
        rand(0.8, 1.15),
        1,
      );
    }
    // Shattered bulbs: bright glints running along the cone.
    for (let j = 0, m = count(28); j < m; j++) {
      const t = rand(0.1, 1),
        out = next() < 0.5 ? -1 : 1;
      reset(
        x + dirX * len * t + sideX * out * (6.8 * (1 - t)),
        rand(0.5, 3),
        z + dirZ * len * t + sideZ * out * (6.8 * (1 - t)),
      );
      P.vx = sideX * out * rand(2, 5);
      P.vy = rand(1, 4);
      P.vz = sideZ * out * rand(2, 5);
      P.drag = 0.8;
      P.lift = -12;
      P.life = rand(0.7, 1.2);
      P.delay = t * 0.18 + rand(0, 0.2);
      P.size0 = rand(0.5, 0.9);
      P.size1 = 0.25;
      P.alpha = 1;
      P.mode = 2;
      P.fadeIn = 0.01;
      P.spin = 0;
      P.color = GLASS;
      sprite();
    }
    // The star strikes last: a gold burst at the tip.
    const tx = x + dirX * (len + 1),
      tz = z + dirZ * (len + 1);
    for (let j = 0, m = count(20); j < m; j++) {
      const a = rand(0, Math.PI * 2),
        v = rand(3, 8);
      reset(tx, rand(0.4, 1.2), tz);
      P.vx = Math.cos(a) * v;
      P.vy = rand(2, 5);
      P.vz = Math.sin(a) * v;
      P.drag = 2;
      P.lift = -10;
      P.life = rand(0.4, 0.7);
      P.delay = 0.2;
      P.size0 = rand(0.4, 0.6);
      P.size1 = 0.1;
      P.alpha = 1;
      P.mode = 1;
      P.fadeIn = 0.01;
      P.spin = 0;
      P.color = next() < 0.6 ? HIT_A : HIT_B;
      sprite();
    }
    shake(0.55, x + dirX * len * 0.4, z + dirZ * len * 0.4, 0.6);
    later(0.2, 0.25, 0.25, tx, tz);
  }

  // A jump touching down with power 0..1 (more is clamped to 1.5): a ring
  // of dust skimming outward low along the ground, a crack in the paving and
  // a jolt, all scaled by the power. No second crack where a stomp has just
  // cracked the same spot.
  function landing(x, z, power = 1) {
    const p = Math.max(0.1, Math.min(1.5, power));
    seed(posSeed(x, z, 23));
    if (recent(recentStomps, x, z, 3, 0, 0.25) < 0)
      decal(
        0,
        x,
        z,
        2,
        3.5 + 5 * p,
        0.1,
        10,
        0.35,
        0.45 + 0.3 * Math.min(1, p),
        0.07,
        0.06,
        0.05,
      );
    decal(1, x, z, 2, 8 + 8 * p, 0.35, 0.6, 0.95, 0.18, SNOW.r, SNOW.g, SNOW.b);
    for (let k = 0, n = count(14 + 22 * p); k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rand(-0.15, 0.15),
        v = (4 + 7 * p) * rand(0.7, 1.1);
      reset(x + Math.cos(a) * 1.3, rand(0.25, 0.5), z + Math.sin(a) * 1.3);
      P.vx = Math.cos(a) * v;
      P.vy = rand(0.05, 0.4);
      P.vz = Math.sin(a) * v;
      P.drag = 3;
      P.lift = -0.8;
      P.life = rand(0.7, 1.1);
      P.size0 = 1;
      P.size1 = rand(2.4, 3.2) + 0.8 * p;
      P.alpha = 0.75;
      P.fadeIn = 0.04;
      P.color = next() < 0.5 ? SNOW_SHADE : SNOW;
      sprite();
    }
    shake(0.06 + 0.16 * Math.min(1, p), x, z, 0.12 + 0.35 * Math.min(1, p));
  }

  // PLAYER-18 SLEEP: the sleeping dinosaur's body hits the paving along the
  // line through (x, z) in direction (ax, az) (head forward), falling
  // toward (sx, sz): packed snow bursts out from under the whole length,
  // most on the side it falls to and round the head, with a dent of
  // trodden snow and one heavy jolt.
  function slump(x, z, ax, az, sx, sz) {
    seed(posSeed(x, z, 41));
    decal(1, x + ax * 1, z + az * 1, 2, 13, 0.35, 0.7, 1.2, 0.22, SNOW.r, SNOW.g, SNOW.b);
    decal(1, x + ax * 6, z + az * 6, 2, 6, 0.3, 0.6, 1.1, 0.2, SNOW.r, SNOW.g, SNOW.b);
    for (let k = 0, n = count(46); k < n; k++) {
      // Along the body from the tail (-7 m) to the head (+7 m).
      const along = rand(-7, 7.5),
        head = along > 4.5 ? 1.4 : 1,
        out = next() < 0.7 ? 1 : -1,
        v = rand(2.5, 6.5) * head;
      reset(x + ax * along + sx * out * rand(0.6, 1.4), rand(0.2, 0.6), z + az * along + sz * out * rand(0.6, 1.4));
      P.vx = sx * out * v + ax * rand(-1, 1);
      P.vy = rand(0.8, 2.6) * head;
      P.vz = sz * out * v + az * rand(-1, 1);
      P.drag = 2.6;
      P.lift = -1.6;
      P.life = rand(0.9, 1.6);
      P.delay = Math.abs(along - 1) * 0.012;
      P.size0 = 1.1;
      P.size1 = rand(2.6, 4) * head;
      P.alpha = 0.8;
      P.fadeIn = 0.03;
      P.color = next() < 0.45 ? SNOW_SHADE : SNOW;
      sprite();
    }
    shake(0.34, x, z, 0.5);
  }

  // Roller spray: call every frame while rolling, with the speed in m/s.
  // Low snow spray thrown back from the wheels, and sparks off the paving at
  // a fast roll. Emits at a rate set by the speed, whatever the frame rate.
  let rollLast = -1,
    rollCarry = 0,
    rollSeed = 1;
  function rollDust(x, z, speed = 0) {
    const dt = rollLast < 0 ? 0 : Math.min(0.1, clock - rollLast);
    rollLast = clock;
    if (speed < 0.8) {
      rollCarry = 0;
      return;
    }
    rollCarry += dt * Math.min(40, speed * 2.5) * Math.max(0.6, tier.share);
    let bx = 0,
      bz = 0;
    if (heading()) {
      bx = -forward.x;
      bz = -forward.z;
    }
    seed(hash(rollSeed++, 24));
    while (rollCarry >= 1) {
      rollCarry -= 1;
      const side = rand(-1, 1);
      reset(
        x + bx * 1.2 - bz * side * 0.9,
        0.15,
        z + bz * 1.2 + bx * side * 0.9,
      );
      P.vx = bx * rand(1, 2.5) - bz * side * rand(0.5, 1.5);
      P.vy = rand(0.3, 0.9);
      P.vz = bz * rand(1, 2.5) + bx * side * rand(0.5, 1.5);
      P.drag = 3;
      P.lift = -1;
      P.life = rand(0.5, 0.8);
      P.size0 = 0.35;
      P.size1 = Math.min(2.2, 1 + speed * 0.06);
      P.alpha = 0.7;
      P.color = next() < 0.5 ? SNOW_SHADE : SNOW;
      sprite();
      if (speed > 12 && next() < 0.35) {
        reset(
          x + bx * 0.8 - bz * side * 0.7,
          0.12,
          z + bz * 0.8 + bx * side * 0.7,
        );
        P.vx = bx * rand(3, 6) + rand(-1, 1);
        P.vy = rand(0.5, 1.8);
        P.vz = bz * rand(3, 6) + rand(-1, 1);
        P.drag = 2;
        P.lift = -9;
        P.life = rand(0.18, 0.32);
        P.size0 = 0.22;
        P.size1 = 0.06;
        P.alpha = 1;
        P.mode = 1;
        P.fadeIn = 0.01;
        P.spin = 0;
        P.color = HIT_A;
        sprite();
      }
    }
  }

  // --- Staged cracks ----------------------------------------------------------
  // The nearest point of a building's outline to (px, pz), with its outward
  // normal and tangent, in `edge`.
  function nearestEdge(b, px, pz) {
    if (!b.p || b.n < 3) {
      const a = Math.atan2(pz - b.z, px - b.x),
        r = Math.sqrt((b.area ?? 200) / Math.PI);
      edge.nx = Math.cos(a);
      edge.nz = Math.sin(a);
      edge.x = b.x + edge.nx * r;
      edge.z = b.z + edge.nz * r;
      edge.tx = -edge.nz;
      edge.tz = edge.nx;
      edge.len = r;
      return edge;
    }
    let best = Infinity;
    for (let i = 0; i < b.n; i++) {
      const k = (i + 1) % b.n,
        ax = b.p[i * 2],
        az = b.p[i * 2 + 1],
        dx = b.p[k * 2] - ax,
        dz = b.p[k * 2 + 1] - az,
        len = Math.hypot(dx, dz) || 1,
        t = Math.max(
          0,
          Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (len * len)),
        ),
        cx = ax + dx * t,
        cz = az + dz * t,
        d = Math.hypot(px - cx, pz - cz);
      if (d >= best) continue;
      best = d;
      edge.x = cx;
      edge.z = cz;
      edge.tx = dx / len;
      edge.tz = dz / len;
      edge.nx = dz / len;
      edge.nz = -dx / len;
      edge.len = len;
      edge.t = t;
    }
    if (edge.nx * (edge.x - b.x) + edge.nz * (edge.z - b.z) < 0) {
      edge.nx = -edge.nx;
      edge.nz = -edge.nz;
    }
    return edge;
  }
  // One wall crack decal on the face at (x, z), facing out along (nx, nz).
  function wallCrack(building, owner, x, z, nx, nz, tx, tz, y, size, delay) {
    const i = decal(
      3,
      x + nx * 0.12,
      z + nz * 0.12,
      size * 0.35,
      size,
      0.3,
      120,
      0.05,
      0.9,
      CRACK.r,
      CRACK.g,
      CRACK.b,
      delay,
    );
    D.wy[i] = y;
    D.wa[i] = Math.atan2(tz, tx);
    D.rot[i] = rand(-0.35, 0.35);
    D.owner[i] = owner;
    decalOwner[i] = building;
  }

  // Crack stage 1..3 of a building the dinosaur is breaking, before the
  // collapse: cracks climb the wall on the side facing the dinosaur, longer
  // and more of them each stage, with a puff of stone dust and chips from
  // them, a little glass at stage 3, a jolt and a shiver of the building.
  // Seeded by the building and stage, so peers see the same cracks.
  // (fromX, fromZ): where the hit came from; the dinosaur when left out.
  function crack(b, stage = 1, fromX, fromZ) {
    if (!b) return;
    findBatch(scene);
    const st = Math.max(1, Math.min(3, stage | 0)),
      // The height still drawn under the camera cut-away, so cracks, dust
      // and cornice pieces start on what the player sees, never in empty air
      // (idea from the /private/tmp/dino-demolition candidate).
      cut = b.cut ?? 0,
      tone = toneOf(b),
      owner = buildingSeed(b);
    let h = Math.max(4, (b.h ?? 15) * (1 - 0.985 * cut * cut * (3 - 2 * cut)));
    search();
    let px = b.x + (b.fallX !== undefined ? -b.fallX : 1) * 30,
      pz = b.z + (b.fallZ !== undefined ? -b.fallZ : 0) * 30;
    if (fromX !== undefined && fromZ !== undefined) {
      px = fromX;
      pz = fromZ;
    } else if (dino) {
      px = dino.position.x;
      pz = dino.position.z;
    }
    seed(hash(owner, 40 + st));
    // PLAYER-17 BREAK: stages 1 and 2 break a section off the hit side
    // first (demolition.js), so the cracks, dust and glass below come from
    // the wall that is left under the break. Cracks of the stage before may
    // be on the part that went: they go.
    if (!b.falling && !b.destroyed && st < 3) {
      if (st >= 2)
        for (let i = 0; i < DECALS; i++)
          if (D.life[i] > 0 && D.owner[i] === owner && D.kill[i] <= 0)
            D.kill[i] = 0.2;
      damageBuilding(b, st, b.x - px, b.z - pz, px, pz);
    }
    if (b.__cut?.floorY !== undefined) h = Math.max(4, Math.min(h, b.__cut.floorY + 0.4));
    const e = nearestEdge(b, px, pz),
      ex = e.x,
      ez = e.z,
      nx = e.nx,
      nz = e.nz,
      tx = e.tx,
      tz = e.tz,
      // Cracks stay on this wall, 1.5 m clear of its corners.
      len = e.len ?? 10,
      t = e.t ?? 0.5,
      lo = Math.min(-t * len + 1.5, (0.5 - t) * len),
      hi = Math.max((1 - t) * len - 1.5, (0.5 - t) * len),
      standing = !b.falling && !b.destroyed,
      // Bold enough to read on a 375 px screen: several cracks, metres long.
      cracks = st === 1 ? 2 : st === 2 ? 4 : 5,
      low = Math.min(h - 2, Math.max(2.5, h * 0.3)),
      high = Math.min(h - 1.5, Math.max(low + 1, h * 0.7));
    dustColor.setRGB(
      (DUST.r * 0.4 + tone[0] * 0.6) * 0.8,
      (DUST.g * 0.4 + tone[1] * 0.6) * 0.8,
      (DUST.b * 0.4 + tone[2] * 0.6) * 0.8,
    );
    for (let c = 0; c < cracks; c++) {
      // No wider than the wall, and kept off its corners, so a crack never
      // spills onto the neighbour.
      const size = Math.min(len * 0.75, (4 + 2.8 * st) * rand(0.85, 1.15)),
        edgeLo = lo + size * 0.3,
        edgeHi = hi - size * 0.3,
        along =
          edgeLo < edgeHi
            ? Math.max(edgeLo, Math.min(edgeHi, rand(-1, 1) * (3 + 4 * st)))
            : (lo + hi) * 0.5,
        x = ex + tx * along,
        z = ez + tz * along,
        y = Math.min(
          h - size * 0.4,
          rand(low, c === 0 ? (low + high) * 0.5 : high),
        );
      if (standing)
        wallCrack(b, owner, x, z, nx, nz, tx, tz, y, size, c * 0.08);
      // Dust spurts out of the fresh crack, chips drop from it.
      for (let k = 0, n = count(4 + 3 * st); k < n; k++) {
        reset(
          x + tx * rand(-1, 1) * size * 0.3 + nx * 0.4,
          y + rand(-0.4, 0.4) * size,
          z + tz * rand(-1, 1) * size * 0.3 + nz * 0.4,
        );
        const v = rand(1.5, 3.5);
        P.vx = nx * v + tx * rand(-0.8, 0.8);
        P.vy = rand(-0.5, 0.8);
        P.vz = nz * v + tz * rand(-0.8, 0.8);
        P.drag = 2.4;
        P.lift = 0.2;
        P.life = rand(1, 1.6);
        P.delay = c * 0.08 + rand(0, 0.1);
        P.size0 = 0.6;
        P.size1 = rand(2, 2.8) + 0.5 * st;
        P.alpha = 0.8;
        P.color = dustColor;
        P.tint = rand(0.95, 1.05);
        sprite();
      }
      for (let k = 0, n = count(1 + st); k < n; k++) {
        const sz = rand(0.18, 0.4);
        chunk(
          x + nx * 0.3 + tx * rand(-1, 1),
          y,
          z + nz * 0.3 + tz * rand(-1, 1),
          nx * rand(0.8, 2.2),
          rand(0, 1.5),
          nz * rand(0.8, 2.2),
          sz * rand(1, 1.5),
          sz * rand(0.6, 1),
          sz,
          c * 0.08,
          rand(2, 4),
          tone,
          rand(0.7, 1),
        );
      }
    }
    // Cornice and parapet pieces break off the roof edge over the hit and
    // drop down the face, with the roof's snow.
    for (let k = 0, n = count(2 + 2 * st); k < n; k++) {
      const along = Math.max(lo, Math.min(hi, rand(-1, 1) * (3 + 3 * st))),
        x = ex + tx * along + nx * 0.4,
        z = ez + tz * along + nz * 0.4,
        sz = rand(0.5, 1.1),
        i = chunk(
          x,
          h - 0.3,
          z,
          nx * rand(0.4, 1.4),
          rand(0, 1.2),
          nz * rand(0.4, 1.4),
          sz * rand(1.4, 2.2),
          sz * rand(0.5, 0.8),
          sz * rand(0.6, 0.9),
          rand(0, 0.25),
          rand(3, 5),
          tone,
          rand(0.85, 1.08),
        );
      C.ry[i] = Math.atan2(-tz, tx);
      reset(x, h + 0.2, z);
      P.vx = nx * rand(0.5, 1.5);
      P.vy = rand(-0.5, 0.5);
      P.vz = nz * rand(0.5, 1.5);
      P.drag = 1.2;
      P.lift = rand(-6, -3.5);
      P.life = rand(1.4, 2);
      P.delay = rand(0, 0.25);
      P.size0 = 1;
      P.size1 = rand(2.6, 3.6);
      P.alpha = 0.8;
      P.fadeIn = 0.08;
      P.color = SNOW;
      sprite();
    }
    {
      // Windows burst on the hit face: bright glints and glass shards.
      for (let k = 0, n = count(4 + 6 * st); k < n; k++) {
        reset(
          ex + tx * rand(lo, hi) + nx * 0.3,
          rand(low, high),
          ez + tz * rand(lo, hi) + nz * 0.3,
        );
        const v = rand(1.5, 3.5);
        P.vx = nx * v;
        P.vy = rand(0.5, 2);
        P.vz = nz * v;
        P.drag = 0.6;
        P.lift = -14;
        P.life = rand(0.9, 1.4);
        P.size0 = rand(1, 1.5);
        P.size1 = 0.35;
        P.alpha = 1;
        P.mode = 2;
        P.fadeIn = 0.01;
        P.spin = 0;
        P.color = GLASS;
        sprite();
      }
    }
    for (let k = 0, n = count(2 * st); k < n; k++) {
      const sz = rand(0.15, 0.3);
      chunk(
        ex + tx * rand(lo, hi) + nx * 0.3,
        rand(low, high),
        ez + tz * rand(lo, hi) + nz * 0.3,
        nx * rand(1, 2.5),
        rand(0, 1.5),
        nz * rand(1, 2.5),
        sz * 1.6,
        sz * 0.25,
        sz * 1.2,
        0,
        rand(1.5, 2.5),
        glassTone,
        rand(0.85, 1.1),
      );
    }
    shake(0.05 * st, ex, ez, 0.05 + 0.06 * st);
    shiverBuilding(b, 0.03 + 0.03 * st);
  }

  // --- Score popup --------------------------------------------------------------
  // "+N" rising from where the points were made: one sprite, redrawn per
  // popup; a popup that arrives while one is up adds to it.
  const scoreCanvas = document.createElement("canvas");
  scoreCanvas.width = 256;
  scoreCanvas.height = 128;
  const scoreTexture = new T.CanvasTexture(scoreCanvas);
  scoreTexture.colorSpace = T.SRGBColorSpace;
  const scoreMaterial = new T.SpriteMaterial({
    map: scoreTexture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const scoreSprite = new T.Sprite(scoreMaterial);
  scoreSprite.visible = false;
  scoreSprite.renderOrder = 20;
  scoreSprite.scale.set(7, 3.5, 1);
  scene.add(scoreSprite);
  let scoreAge = 9,
    scoreTotal = 0,
    scoreY = 0;
  function score(pts, x, z, y = 9) {
    if (!(pts > 0)) return;
    scoreTotal = scoreAge < 1.4 ? scoreTotal + pts : pts;
    scoreAge = 0;
    scoreY = y;
    scoreSprite.position.set(x, y, z);
    const g = scoreCanvas.getContext("2d");
    g.clearRect(0, 0, 256, 128);
    g.font = "900 84px system-ui, -apple-system, Segoe UI, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineJoin = "round";
    g.lineWidth = 12;
    g.strokeStyle = "rgba(20,24,18,0.9)";
    const text = `+${Math.round(scoreTotal)}`;
    g.strokeText(text, 128, 66);
    g.fillStyle = "#ffd75e";
    g.fillText(text, 128, 66);
    scoreTexture.needsUpdate = true;
    scoreSprite.visible = true;
  }
  function stepScore(dt) {
    if (!scoreSprite.visible) return;
    scoreAge += dt;
    const life = 1.6;
    if (scoreAge >= life) {
      scoreSprite.visible = false;
      return;
    }
    const u = scoreAge / life;
    // Reduced motion: it fades in place instead of rising.
    if (!reducedMotion.matches)
      scoreSprite.position.y = scoreY + 4 * (1 - (1 - u) * (1 - u));
    scoreMaterial.opacity =
      Math.min(1, scoreAge / 0.08) * Math.min(1, (1 - u) / 0.35);
    const pop = reducedMotion.matches
      ? 1
      : 1 + 0.25 * Math.max(0, 1 - scoreAge / 0.15);
    scoreSprite.scale.set(7 * pop, 3.5 * pop, 1);
  }

  // Glass shards: tiny additive glints that fall and twinkle.
  function glints(b, n, delay, y0, y1, dirX, dirZ) {
    for (let k = 0; k < n; k++) {
      const e = onOutline(b, 0.4, dirX, dirZ),
        v = rand(2, 5);
      reset(e.x + e.nx * 0.3, rand(y0, y1), e.z + e.nz * 0.3);
      P.vx = e.nx * v + rand(-1, 1);
      P.vy = rand(0.5, 3);
      P.vz = e.nz * v + rand(-1, 1);
      P.drag = 0.6;
      P.lift = -14;
      P.life = rand(0.9, 1.5);
      P.delay = delay + rand(0, 0.25);
      P.size0 = rand(0.7, 1.1);
      P.size1 = 0.35;
      P.alpha = 1;
      P.mode = 2;
      P.fadeIn = 0.01;
      P.spin = 0;
      P.color = GLASS;
      sprite();
    }
  }

  const dustColor = new T.Color(),
    tmpColor = new T.Color();
  // dirX, dirZ: the hit direction, the way the building leans and spills. If
  // left out, demolition.js's b.fallX / b.fallZ, else outward from the middle.
  function collapse(b, dirX, dirZ) {
    findBatch(scene);
    if (dirX === undefined) {
      dirX = b.fallX ?? b.x;
      dirZ = b.fallZ ?? b.z;
    }
    const dl = Math.hypot(dirX, dirZ) || 1;
    dirX /= dl;
    dirZ /= dl;
    const plan = fallPlan(b),
      tone = toneOf(b),
      h = b.h ?? 15,
      radius = Math.min(26, Math.max(5, Math.sqrt((b.area ?? 200) / Math.PI))),
      push = 0.6 + radius / 25;
    seed(hash(buildingSeed(b), 5));
    // The wall cracks of the stages before go as the shell starts to move.
    const owner = buildingSeed(b);
    for (let i = 0; i < DECALS; i++)
      if (D.life[i] > 0 && D.owner[i] === owner && D.kill[i] <= 0)
        D.kill[i] = 0.35;
    // Debris is thrown away from the impact: pieces from the wall facing
    // the dinosaur (normal against dirX, dirZ) only slump at its foot.
    const away = (e) => (e.nx * dirX + e.nz * dirZ < -0.2 ? 0.3 : 1);
    // Window grid of this building's facade: about 3 m bays, storeys of
    // about 3.4 m.
    const storey = h / Math.max(1, Math.round(h / 3.4)),
      bay = 3;
    // Dust is the building's stone ground fine: tinted, but paler.
    // Darker than the paving dust so it still reads over snow and pale stone.
    dustColor.setRGB(
      (DUST.r * 0.4 + tone[0] * 0.6) * 0.78,
      (DUST.g * 0.4 + tone[1] * 0.6) * 0.78,
      (DUST.b * 0.4 + tone[2] * 0.6) * 0.78,
    );

    // 1. Crack: a band of dust spurts from the facade at the crack line,
    // windows burst, a few stones drop.
    for (let k = 0, n = count(14 + radius); k < n; k++) {
      const e = onOutline(b, 0.3, dirX, dirZ),
        v = rand(3, 6.5);
      reset(e.x + e.nx * 0.4, plan.crackY + rand(-0.4, 0.4), e.z + e.nz * 0.4);
      P.vx = e.nx * v;
      P.vy = rand(-0.5, 1);
      P.vz = e.nz * v;
      P.drag = 2.4;
      P.lift = 0.3;
      P.life = rand(1.6, 2.4);
      P.delay = rand(0, 0.12);
      P.size0 = 1.2;
      P.size1 = rand(3.5, 5);
      P.alpha = 0.95;
      P.color = dustColor;
      P.tint = rand(0.95, 1.05);
      sprite();
    }
    glints(b, count(8 + radius * 0.4), 0.04, plan.crackY, h * 0.9, dirX, dirZ);
    for (let k = 0, n = count(6); k < n; k++) {
      const e = onOutline(b, 0.6, dirX, dirZ),
        s = rand(0.25, 0.55),
        f = away(e);
      chunk(
        e.x + e.nx * 0.4,
        plan.crackY,
        e.z + e.nz * 0.4,
        e.nx * rand(1, 3) * f + dirX,
        rand(0, 2),
        e.nz * rand(1, 3) * f + dirZ,
        s,
        s * rand(0.6, 1),
        s,
        rand(0, 0.15),
        rand(4, 6),
        tone,
        rand(0.7, 1),
      );
    }
    later(0, 0.22, 0.12, b.x, b.z);
    // The jolt shakes the roof's snow loose: it pours off the cornice in
    // sheets, with a few compacted cakes, mostly on the leaning side.
    for (let k = 0, n = count(10 + radius * 0.6); k < n; k++) {
      const e = onOutline(b, 0.5, dirX, dirZ),
        v = rand(0.6, 2.2);
      reset(e.x + e.nx * 0.8, h + rand(0, 0.8), e.z + e.nz * 0.8);
      P.vx = e.nx * v;
      P.vy = rand(-0.5, 0.8);
      P.vz = e.nz * v;
      P.drag = 1.1;
      P.lift = rand(-7, -4);
      P.life = rand(1.6, 2.4);
      P.delay = rand(0.05, 0.6);
      P.size0 = rand(1, 1.8);
      P.size1 = rand(3, 4.5);
      P.alpha = 0.8;
      P.fadeIn = 0.1;
      P.color = next() < 0.3 ? SNOW_SHADE : SNOW;
      sprite();
    }
    for (let k = 0, n = count(4); k < n; k++) {
      const e = onOutline(b, 0.5, dirX, dirZ),
        w = rand(0.7, 1.6),
        i = chunk(
          e.x + e.nx * 0.5,
          h + 0.3,
          e.z + e.nz * 0.5,
          e.nx * rand(0.8, 2),
          rand(0, 1.5),
          e.nz * rand(0.8, 2),
          w,
          rand(0.15, 0.3),
          w * rand(0.5, 0.9),
          rand(0.05, 0.5),
          rand(1.5, 3),
          snowTone,
          rand(0.95, 1.05),
        );
      C.ry[i] = Math.atan2(-e.tz, e.tx);
      C.rx[i] = C.rz[i] = 0;
    }

    // 2. Floor by floor: as each storey lands, dust jets out along the ground,
    // facade slabs peel off the top edge and tumble outward, glass rains.
    for (let k = 0; k < plan.floors; k++) {
      const t = impactTime(plan, k),
        topBefore = h * (1 - k / plan.floors),
        last = k === plan.floors - 1;
      for (let j = 0, n = count(8 + radius * 0.7); j < n; j++) {
        const e = onOutline(b, 0.2, dirX, dirZ),
          v = rand(5, 10) * push * (away(e) < 1 ? 0.45 : 1);
        reset(e.x + e.nx * 0.5, rand(0.6, 2), e.z + e.nz * 0.5);
        P.vx = e.nx * v + dirX * 1.5;
        P.vy = rand(0.3, 1.5);
        P.vz = e.nz * v + dirZ * 1.5;
        P.drag = 1.7;
        P.lift = 0.5;
        P.life = rand(2.6, 3.6);
        P.delay = t + rand(0, 0.08);
        P.size0 = 2.5;
        P.size1 = rand(6, 8) + radius * 0.18;
        P.alpha = 0.92;
        P.fadeIn = 0.1;
        P.color = dustColor;
        P.tint = rand(0.88, 1.02);
        sprite();
      }
      // Puffs from the crushed floor at the top edge.
      for (let j = 0, n = count(5); j < n; j++) {
        const e = onOutline(b, 0.2, dirX, dirZ);
        reset(
          e.x - e.nx * rand(0, 2),
          topBefore * rand(0.55, 0.9),
          e.z - e.nz * rand(0, 2),
        );
        P.vx = e.nx * rand(1, 3);
        P.vy = rand(1.5, 3.5);
        P.vz = e.nz * rand(1, 3);
        P.drag = 1.2;
        P.lift = 0.9;
        P.life = rand(3, 4.2);
        P.delay = t - 0.05 + rand(0, 0.1);
        P.size0 = 3;
        P.size1 = rand(7, 10) + radius * 0.15;
        P.alpha = 0.6;
        P.fadeIn = 0.2;
        P.spin = 0.3;
        P.color = dustColor;
        P.tint = rand(0.95, 1.08);
        sprite();
      }
      // Facade slabs, mostly on the side the building leans to. They peel a
      // moment before the floor lands, tipping outward about their base.
      // Each is a recognisable piece of this facade: whole bays of it, in
      // its stone, with its windows (see the aFace shader above).
      for (let j = 0, n = count(2 + (k & 1)); j < n; j++) {
        const e = onOutline(b, 0.85, dirX, dirZ),
          f = away(e),
          cols = next() < 0.35 ? 2 : 1,
          rows = next() < 0.25 ? 2 : 1,
          w = cols * bay * rand(0.85, 1),
          tall = rows * storey * rand(0.85, 1),
          i = chunk(
            e.x + e.nx * 0.3,
            Math.max(tall * 0.5, topBefore - tall * 0.6),
            e.z + e.nz * 0.3,
            (e.nx * rand(1.5, 4) + dirX * 2) * f,
            rand(0, 2),
            (e.nz * rand(1.5, 4) + dirZ * 2) * f,
            w,
            tall,
            rand(0.35, 0.5),
            Math.max(0, t - rand(0.1, 0.3)),
            rand(6, 9),
            tone,
            rand(0.85, 1.05),
          );
        C.fc[i] = cols;
        C.fr[i] = rows;
        C.fg[i] = next();
        // Face the slab along the wall and spin it about the wall line.
        C.rx[i] = 0;
        C.ry[i] = Math.atan2(-e.tz, e.tx);
        C.rz[i] = 0;
        C.wx[i] = rand(2.5, 5) * (next() < 0.5 ? -1 : 1);
        C.wy[i] = rand(-0.8, 0.8);
        C.wz[i] = rand(-1.2, 1.2);
      }
      for (let j = 0, n = count(5); j < n; j++) {
        const e = onOutline(b, 0.6, dirX, dirZ),
          s = rand(0.4, 1.0),
          grey = next() < 0.2,
          f = away(e);
        chunk(
          e.x,
          topBefore * rand(0.5, 1),
          e.z,
          e.nx * rand(1, 4) * f + dirX * 1.5,
          rand(0, 3),
          e.nz * rand(1, 4) * f + dirZ * 1.5,
          s * rand(0.8, 1.4),
          s * rand(0.6, 1),
          s * rand(0.8, 1.3),
          t + rand(-0.15, 0.1),
          rand(5, 8),
          grey ? greyTone : tone,
          rand(0.65, 1.02),
        );
      }
      // The last slab breaks up as it lands: the roof shatters into tilted
      // snowy and grey plates that slump into the heap, and a low shroud of
      // dust covers the footprint while the shell sinks below the paving.
      if (last) {
        for (let j = 0, n = count(5 + Math.min(5, radius * 0.3)); j < n; j++) {
          const a = rand(0, Math.PI * 2),
            r = radius * Math.sqrt(next()) * 0.6,
            w = rand(1.4, 3);
          const i = chunk(
            b.x + Math.cos(a) * r,
            topBefore * 0.5 + rand(0.5, 1.5),
            b.z + Math.sin(a) * r,
            Math.cos(a) * rand(0.5, 2) + dirX * 1.5,
            rand(1, 3),
            Math.sin(a) * rand(0.5, 2) + dirZ * 1.5,
            w,
            rand(0.25, 0.4),
            w * rand(0.6, 1),
            t - 0.05,
            rand(3, 5),
            next() < 0.6 ? snowTone : greyTone,
            rand(0.85, 1.05),
          );
          C.rx[i] = rand(-0.5, 0.5);
          C.rz[i] = rand(-0.5, 0.5);
        }
        for (let j = 0, n = count(10 + radius * 0.5); j < n; j++) {
          const a = rand(0, Math.PI * 2),
            r = radius * Math.sqrt(next()) * 0.85;
          reset(b.x + Math.cos(a) * r, rand(1, 2.5), b.z + Math.sin(a) * r);
          P.vx = Math.cos(a) * rand(0.5, 2) + dirX;
          P.vy = rand(0.3, 1.2);
          P.vz = Math.sin(a) * rand(0.5, 2) + dirZ;
          P.drag = 1.2;
          P.lift = 0.2;
          P.life = rand(3, 4.5);
          P.delay = t - 0.15 + rand(0, 0.2);
          P.size0 = 3;
          P.size1 = rand(7, 9) + radius * 0.2;
          P.alpha = 0.85;
          P.fadeIn = 0.12;
          P.color = dustColor;
          P.tint = rand(0.9, 1.05);
          sprite();
        }
      }
      glints(
        b,
        count(last ? 3 : 4),
        t - 0.1,
        topBefore * 0.4,
        topBefore,
        dirX,
        dirZ,
      );
      later(
        t,
        last ? 0.3 : 0.1 + 0.4 / plan.floors,
        last ? 0.35 : 0.14,
        b.x,
        b.z,
      );
    }

    // 3. Final crash: a ground surge that rolls outward and settles, a rising
    // column, a lingering haze, and a stain under the pile.
    const tEnd = plan.end;
    for (let k = 0, n = count(40); k < n; k++) {
      const e = onOutline(b, 0.35, dirX, dirZ),
        v = rand(6, 12) * push * (away(e) < 1 ? 0.4 : 1);
      reset(e.x, rand(0.8, 3), e.z);
      P.vx = e.nx * v + dirX * 3;
      P.vy = rand(0.2, 1.2);
      P.vz = e.nz * v + dirZ * 3;
      P.drag = 0.95;
      P.lift = rand(-0.1, 0.25);
      P.life = rand(6, 9);
      P.delay = tEnd - 0.3 + rand(0, 0.5);
      P.size0 = radius * 0.3 + 2.5;
      P.size1 = radius * 0.55 + rand(7, 10);
      P.alpha = 0.88;
      P.fadeIn = 0.3;
      P.spin = 0.35;
      P.color = dustColor;
      P.tint = rand(0.86, 1);
      sprite();
    }
    for (let k = 0, n = count(26); k < n; k++) {
      const e = onOutline(b, 0, dirX, dirZ),
        inward = rand(0.1, 0.9);
      reset(
        e.x + (b.x - e.x) * inward,
        rand(2, h * 0.6),
        e.z + (b.z - e.z) * inward,
      );
      P.vx = e.nx * rand(0.3, 1.5) + dirX * 0.6;
      P.vy = rand(2, 4.5);
      P.vz = e.nz * rand(0.3, 1.5) + dirZ * 0.6;
      P.drag = 0.8;
      P.lift = 0.9;
      P.life = rand(5, 7);
      P.delay = plan.crack + rand(0, tEnd - plan.crack);
      P.size0 = radius * 0.3 + 3;
      P.size1 = radius * 0.55 + rand(8, 11);
      P.alpha = 0.78;
      P.fadeIn = 0.3;
      P.spin = 0.3;
      P.color = dustColor;
      P.tint = rand(0.95, 1.08);
      sprite();
    }
    for (let k = 0, n = count(10); k < n; k++) {
      const a = rand(0, Math.PI * 2),
        r = radius * rand(0.3, 1.3);
      reset(
        b.x + Math.cos(a) * r + dirX * radius * 0.3,
        rand(1, 3),
        b.z + Math.sin(a) * r + dirZ * radius * 0.3,
      );
      P.vx = Math.cos(a) * rand(0.3, 1.2);
      P.vy = 0;
      P.vz = Math.sin(a) * rand(0.3, 1.2);
      P.drag = 0.4;
      P.lift = -0.08;
      P.life = rand(10, 14);
      P.delay = tEnd + rand(0.3, 1.5);
      P.size0 = radius * 0.6 + 6;
      P.size1 = radius * 0.9 + 10;
      P.alpha = 0.42;
      P.fadeIn = 0.15;
      P.spin = 0.15;
      P.color = dustColor;
      sprite();
    }
    for (let k = 0, n = count(14); k < n; k++) {
      const e = onOutline(b, 0.7, dirX, dirZ),
        s = rand(0.3, 0.9),
        v = rand(2, 6) * away(e);
      chunk(
        e.x,
        rand(1, 3),
        e.z,
        e.nx * v + dirX * 2.5,
        rand(3, 7),
        e.nz * v + dirZ * 2.5,
        s * rand(0.8, 1.5),
        s * rand(0.5, 1),
        s * rand(0.8, 1.4),
        tEnd - 0.15 + rand(0, 0.2),
        rand(5, 8),
        next() < 0.15 ? glassTone : tone,
        rand(0.65, 1),
      );
    }
    tmpColor.setRGB(tone[0] * 0.5, tone[1] * 0.45, tone[2] * 0.4);
    decal(
      2,
      b.x + dirX * radius * 0.3,
      b.z + dirZ * radius * 0.3,
      radius * 1.4,
      radius * 2.8,
      1.5,
      90,
      0.15,
      0.7,
      tmpColor.r,
      tmpColor.g,
      tmpColor.b,
      tEnd - 0.4,
    );
    later(tEnd, 0.45, 0.4, b.x, b.z);
  }

  // --- Simulation -----------------------------------------------------------
  const m = new T.Matrix4(),
    euler = new T.Euler(0, 0, 0, "YXZ");

  function stepSprites(dt) {
    for (let i = 0; i < SPRITES; i++) {
      if (S.life[i] <= 0) continue;
      const age = (S.age[i] += dt);
      if (age < 0) continue;
      if (age >= S.life[i]) {
        S.life[i] = 0;
        continue;
      }
      const drag = Math.exp(-S.drag[i] * dt);
      S.vx[i] *= drag;
      S.vz[i] *= drag;
      S.vy[i] = S.vy[i] * drag + S.lift[i] * dt;
      S.x[i] += S.vx[i] * dt;
      S.y[i] += S.vy[i] * dt;
      S.z[i] += S.vz[i] * dt;
      S.rot[i] += S.spin[i] * dt;
      // Dust that sinks spreads along the ground instead of into it.
      const floor = S.mode[i] ? 0.08 : 0.2 + S.size1[i] * 0.12;
      if (S.y[i] < floor) {
        S.y[i] = floor;
        if (S.vy[i] < 0) S.vy[i] = 0;
      }
    }
  }

  // Half height of a rotated block: how far its lowest point is below centre.
  function support(i) {
    m.makeRotationFromEuler(euler.set(C.rx[i], C.ry[i], C.rz[i]));
    const e = m.elements;
    return (
      0.42 *
      (Math.abs(e[1]) * C.sx[i] +
        Math.abs(e[5]) * C.sy[i] +
        Math.abs(e[9]) * C.sz[i])
    );
  }

  // A large piece hitting the ground splits: it shrinks and throws children.
  function breakChunk(i, speed) {
    seed(C.seed[i]);
    const n = 2 + (next() < 0.4 ? 1 : 0);
    for (let k = 0; k < n; k++) {
      if (tier.share < 0.5 && k > 0) break;
      const j = claim(C.life, chunkCursor, tier.chunks);
      if (j === i) continue;
      chunkCursor = (j + 1) % tier.chunks;
      const a = rand(0, Math.PI * 2),
        v = rand(1.5, 3.5),
        f = rand(0.35, 0.5);
      C.x[j] = C.x[i] + Math.cos(a) * C.sx[i] * 0.3;
      C.y[j] = C.y[i] + 0.2;
      C.z[j] = C.z[i] + Math.sin(a) * C.sz[i] * 0.3;
      C.vx[j] = C.vx[i] * 0.6 + Math.cos(a) * v;
      C.vy[j] = speed * rand(0.25, 0.45);
      C.vz[j] = C.vz[i] * 0.6 + Math.sin(a) * v;
      C.rx[j] = next() * 6.3;
      C.ry[j] = next() * 6.3;
      C.rz[j] = next() * 6.3;
      C.wx[j] = rand(-9, 9);
      C.wy[j] = rand(-5, 5);
      C.wz[j] = rand(-9, 9);
      const s = Math.max(C.sx[i], C.sy[i], C.sz[i]) * f;
      C.sx[j] = s * rand(0.8, 1.3);
      C.sy[j] = s * rand(0.6, 1);
      C.sz[j] = s * rand(0.8, 1.2);
      C.age[j] = 0;
      C.hold[j] = C.hold[i] * rand(0.7, 1);
      C.life[j] = C.hold[j] + 6;
      C.phase[j] = 0;
      C.bounces[j] = 1;
      C.gen[j] = 1;
      C.fc[j] = 0;
      C.trod[j] = 0;
      C.seed[j] = (next() * 4294967295) >>> 0 || 1;
      const shade = rand(0.85, 1.05);
      C.r[j] = C.r[i] * shade;
      C.g[j] = C.g[i] * shade;
      C.b[j] = C.b[i] * shade;
    }
    C.sx[i] *= 0.72;
    C.sy[i] *= 0.8;
    C.sz[i] *= 0.72;
    C.gen[i] = 1;
    // A puff where it broke.
    reset(C.x[i], 0.5, C.z[i]);
    P.vx = C.vx[i] * 0.3;
    P.vz = C.vz[i] * 0.3;
    P.vy = 1;
    P.drag = 2;
    P.lift = 0.3;
    P.life = rand(1.2, 1.8);
    P.size0 = 1;
    P.size1 = rand(2.5, 3.5);
    P.alpha = 0.6;
    P.color = DUST;
    sprite();
  }

  function stepChunks(dt) {
    for (let i = 0; i < CHUNKS; i++) {
      if (C.life[i] <= 0) continue;
      const age = (C.age[i] += dt);
      if (age < 0) continue;
      if (C.phase[i] === 0) {
        const drag = Math.exp(-0.25 * dt);
        C.vx[i] *= drag;
        C.vz[i] *= drag;
        C.vy[i] -= GRAVITY * dt;
        C.x[i] += C.vx[i] * dt;
        C.y[i] += C.vy[i] * dt;
        C.z[i] += C.vz[i] * dt;
        C.rx[i] += C.wx[i] * dt;
        C.ry[i] += C.wy[i] * dt;
        C.rz[i] += C.wz[i] * dt;
        const floor = support(i);
        if (C.y[i] <= floor && C.vy[i] < 0) {
          C.y[i] = floor;
          const speed = -C.vy[i],
            big = Math.max(C.sx[i], C.sy[i], C.sz[i]);
          if (C.gen[i] === 0 && big > 0.7 && speed > 5) breakChunk(i, speed);
          // One bounce, then it settles.
          if (speed > 2.2 && C.bounces[i] < 1) {
            seed(C.seed[i] + C.bounces[i]);
            C.vy[i] = speed * (0.22 + 0.1 * next());
            C.vx[i] *= 0.6;
            C.vz[i] *= 0.6;
            // The corner that hits first flips the piece over.
            C.wx[i] = C.wx[i] * 0.5 + rand(-3, 3);
            C.wy[i] *= 0.5;
            C.wz[i] = C.wz[i] * 0.5 + rand(-3, 3);
            C.bounces[i]++;
          } else {
            C.phase[i] = 1;
            C.rest[i] = age;
          }
        }
      } else {
        // Settle: slide to a stop and roll flat onto a face.
        const f = Math.exp(-6 * dt);
        C.vx[i] *= f;
        C.vz[i] *= f;
        C.x[i] += C.vx[i] * dt;
        C.z[i] += C.vz[i] * dt;
        const k = Math.min(1, dt * 7),
          q = Math.PI / 2;
        C.rx[i] += (Math.round(C.rx[i] / q) * q - C.rx[i]) * k;
        C.rz[i] += (Math.round(C.rz[i] / q) * q - C.rz[i]) * k;
        const floor = support(i);
        // A piece standing taller than 1.2 m within 4 m of a foot is
        // pressed into the snow at once, so debris never walls the feet in.
        if (feetOk && floor > 0.6 && footDistance(C.x[i], C.z[i]) < 4)
          C.trod[i] += dt * 2.5;
        const sink = Math.max(0, age - C.rest[i] - C.hold[i]) * 0.6 + C.trod[i];
        C.y[i] = floor - sink;
        // Gone once sunk below the paving (the pile has taken its place).
        if (C.y[i] < -floor || age > C.life[i]) C.life[i] = 0;
      }
    }
  }

  let shakeTime = 0;
  function stepShake(dt) {
    for (let k = queued - 1; k >= 0; k--) {
      const o = k * 5;
      Q[o] -= dt;
      if (Q[o] > 0) continue;
      shake(Q[o + 1], Q[o + 3], Q[o + 4], Q[o + 2]);
      queued--;
      // Swap-remove keeps the queue packed.
      for (let f = 0; f < 5; f++) Q[o + f] = Q[queued * 5 + f];
    }
    trauma = Math.max(0, trauma - dt * (0.4 + 1.8 * trauma));
    // Underdamped spring (about 2.5 Hz, damping ratio 0.4).
    kickV += (-260 * kickY - 13 * kickV) * dt;
    kickY += kickV * dt;
    shakeTime += dt;
  }

  // --- Per-frame update -----------------------------------------------------
  // Opacity factor (0.15..1) for a dust puff of `size` at (x, y, z) that
  // keeps the feet readable: a puff within about 4 m of a foot that reaches
  // the legs and stands above 1.2 m fades, as does any puff between the
  // camera and a foot.
  function clearOfFeet(x, y, z, size) {
    const half = size * 0.5;
    let k = 1;
    const d = footDistance(x, z) - half * 0.6;
    // Low ground-hugging puffs (centre under 1 m) are the feet's own
    // dust and stay.
    if (d < 5 && y > 1 && y - half < 3 && y + half > 1.2) {
      const near = 1 - T.MathUtils.smoothstep(d, 3, 5),
        tall = Math.min(1, (y + half - 1.2) / 1.5);
      k = 1 - 0.85 * near * tall;
    }
    for (let f = 0; f < 2; f++) {
      const fx = feet[f * 3],
        fy = feet[f * 3 + 1] + 0.8,
        fz = feet[f * 3 + 2],
        sx = fx - camPos.x,
        sy = fy - camPos.y,
        sz = fz - camPos.z,
        len2 = sx * sx + sy * sy + sz * sz || 1,
        t =
          ((x - camPos.x) * sx + (y - camPos.y) * sy + (z - camPos.z) * sz) /
          len2;
      // Only puffs well in front of the foot (3 m or more toward the
      // camera) hide it; the foot's own dust does not count.
      if (t <= 0 || (1 - t) * Math.sqrt(len2) < 3) continue;
      const dist = Math.hypot(
        camPos.x + sx * t - x,
        camPos.y + sy * t - y,
        camPos.z + sz * t - z,
      );
      const reach = half * 0.7 + 0.8;
      if (dist < reach)
        k = Math.min(
          k,
          0.15 + 0.85 * T.MathUtils.smoothstep(dist, half * 0.25, reach),
        );
    }
    return k;
  }

  function packSprites() {
    const ps = posSize.array,
      ca = colAlpha.array,
      ra = rotMode.array;
    let live = 0;
    for (let i = 0; i < SPRITES; i++) {
      if (S.life[i] <= 0 || S.age[i] < 0) continue;
      const age = S.age[i],
        t = age / S.life[i],
        grow = 1 - (1 - t) * (1 - t),
        size = S.size0[i] + (S.size1[i] - S.size0[i]) * grow,
        fadeIn = Math.min(1, age / S.fadeIn[i]),
        fadeOut = 1 - t;
      let a = S.alpha[i] * fadeIn * fadeOut;
      if (S.mode[i] === 0) {
        a *= fadeOut * 0.5 + 0.5;
        if (feetOk) a *= clearOfFeet(S.x[i], S.y[i], S.z[i], size);
      }
      // Glass catches the sun only at some angles as it tumbles.
      else if (S.mode[i] === 2) {
        const flick = Math.sin(age * 23 + i * 1.7);
        // Reduced motion: a steady glint, no twinkle.
        a *= reducedMotion.matches
          ? 0.6
          : 0.25 + 0.75 * flick * flick * flick * flick;
      }
      const j4 = live * 4,
        j2 = live * 2;
      ps[j4] = S.x[i];
      ps[j4 + 1] = S.y[i];
      ps[j4 + 2] = S.z[i];
      ps[j4 + 3] = size;
      ca[j4] = S.r[i];
      ca[j4 + 1] = S.g[i];
      ca[j4 + 2] = S.b[i];
      ca[j4 + 3] = a;
      ra[j2] = S.rot[i];
      ra[j2 + 1] = S.mode[i] ? 1 : 0;
      live++;
    }
    sprites.count = live;
    sprites.visible = live > 0;
    if (live > 0)
      for (const attr of [posSize, colAlpha, rotMode]) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, live * attr.itemSize);
        attr.needsUpdate = true;
      }
  }

  function packChunks() {
    const mat = chunks.instanceMatrix.array,
      col = chunks.instanceColor.array,
      fa = faceAttr.array;
    let live = 0;
    for (let i = 0; i < CHUNKS; i++) {
      if (C.life[i] <= 0 || C.age[i] < 0) continue;
      m.makeRotationFromEuler(euler.set(C.rx[i], C.ry[i], C.rz[i]));
      const e = m.elements,
        o = live * 16,
        sx = C.sx[i],
        sy = C.sy[i],
        sz = C.sz[i];
      mat[o] = e[0] * sx;
      mat[o + 1] = e[1] * sx;
      mat[o + 2] = e[2] * sx;
      mat[o + 3] = 0;
      mat[o + 4] = e[4] * sy;
      mat[o + 5] = e[5] * sy;
      mat[o + 6] = e[6] * sy;
      mat[o + 7] = 0;
      mat[o + 8] = e[8] * sz;
      mat[o + 9] = e[9] * sz;
      mat[o + 10] = e[10] * sz;
      mat[o + 11] = 0;
      mat[o + 12] = C.x[i];
      mat[o + 13] = C.y[i];
      mat[o + 14] = C.z[i];
      mat[o + 15] = 1;
      col[live * 3] = C.r[i];
      col[live * 3 + 1] = C.g[i];
      col[live * 3 + 2] = C.b[i];
      fa[live * 4] = C.fc[i];
      fa[live * 4 + 1] = C.fr[i];
      fa[live * 4 + 2] = C.fg[i];
      live++;
    }
    chunks.count = live;
    chunks.visible = live > 0;
    if (live > 0) {
      chunks.instanceMatrix.clearUpdateRanges();
      chunks.instanceMatrix.addUpdateRange(0, live * 16);
      chunks.instanceMatrix.needsUpdate = true;
      chunks.instanceColor.clearUpdateRanges();
      chunks.instanceColor.addUpdateRange(0, live * 3);
      chunks.instanceColor.needsUpdate = true;
      faceAttr.clearUpdateRanges();
      faceAttr.addUpdateRange(0, live * 4);
      faceAttr.needsUpdate = true;
    }
  }

  function stepDecals(dt) {
    const pa = place.array,
      ta = tintAttr.array,
      ce = cellAttr.array,
      wa = wallAttr.array;
    let live = 0;
    for (let i = 0; i < DECALS; i++) {
      if (D.life[i] <= 0) continue;
      const age = (D.age[i] += dt);
      let gone = 1;
      // A wall crack goes when its building starts to fall.
      const on = decalOwner[i];
      if (on && D.kill[i] <= 0 && (on.falling || on.destroyed))
        D.kill[i] = 0.35;
      if (D.kill[i] > 0) {
        D.kill[i] -= dt;
        gone = Math.max(0, D.kill[i] / 0.35);
        if (D.kill[i] <= 0) {
          D.life[i] = 0;
          continue;
        }
      }
      // A wall crack also hides while the camera cut-away sinks its building
      // below it.
      // Only the part above the building's drawn top fades: a crack on a
      // stub the cut-away keeps stays.
      if (on && D.wy[i] > 0) {
        const c = on.cut ?? 0,
          top = (on.h ?? 15) * (1 - 0.985 * c * c * (3 - 2 * c));
        gone *= 1 - T.MathUtils.smoothstep(D.wy[i] - top, -D.size1[i] * 0.4, 0);
      }
      if (age < 0) continue;
      if (age >= D.life[i]) {
        D.life[i] = 0;
        continue;
      }
      const g = Math.min(1, age / D.grow[i]),
        ease = 1 - (1 - g) * (1 - g) * (1 - g),
        t = age / D.life[i],
        fade = Math.min(1, (1 - t) / D.fade[i]),
        o = live * 4;
      pa[o] = D.x[i];
      pa[o + 1] = D.z[i];
      pa[o + 2] = D.size0[i] + (D.size1[i] - D.size0[i]) * ease;
      pa[o + 3] = D.rot[i];
      ta[o] = D.r[i];
      ta[o + 1] = D.g[i];
      ta[o + 2] = D.b[i];
      ta[o + 3] = D.alpha[i] * fade * gone * Math.min(1, age / 0.04);
      ce[live] = D.cell[i];
      wa[live * 3] = D.wy[i];
      wa[live * 3 + 1] = D.wa[i];
      wa[live * 3 + 2] = D.wy[i] > 0 ? 1 : 0;
      live++;
    }
    decals.count = live;
    decals.visible = live > 0;
    if (live > 0)
      for (const attr of [place, tintAttr, cellAttr, wallAttr]) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, live * attr.itemSize);
        attr.needsUpdate = true;
      }
  }

  const sunView = spriteMaterial.uniforms.uSunView.value;
  let carry = 0;
  function update(dt, camera) {
    dt = Math.min(0.1, Math.max(0, dt));
    clock += dt;
    carry += dt;
    let steps = 0;
    while (carry >= STEP && steps < MAX_STEPS) {
      stepSprites(STEP);
      stepChunks(STEP);
      stepShake(STEP);
      carry -= STEP;
      steps++;
    }
    // A long stall drops time instead of spiralling.
    if (steps === MAX_STEPS) carry = 0;
    stepDecals(dt);
    stepScore(dt);
    updateContacts();
    packSprites();
    packChunks();
    if (!camera) return;
    viewCamera = camera;
    camera.updateMatrixWorld();
    camPos.setFromMatrixPosition(camera.matrixWorld);
    sunView.copy(sunWorld).transformDirection(camera.matrixWorldInverse);
    if (
      reducedMotion.matches ||
      (trauma <= 0 && Math.abs(kickY) < 1e-4 && Math.abs(kickV) < 1e-3)
    )
      return;
    const k = trauma * trauma,
      t = shakeTime;
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);
    camera.position.addScaledVector(right, k * 0.45 * wobble(t, 31, 47, 73));
    camera.position.addScaledVector(up, k * 0.35 * wobble(t, 37, 53, 79));
    camera.position.y += kickY;
    camera.rotateZ(k * 0.022 * wobble(t, 29, 43, 67) + kickY * 0.01);
    camera.rotateX(k * 0.012 * wobble(t, 41, 59, 83) + kickY * 0.02);
    camera.updateMatrixWorld();
  }

  function setQuality(next) {
    tier = TIERS[Math.max(0, Math.min(2, next | 0))];
    spriteCursor %= tier.sprites;
    chunkCursor %= tier.chunks;
  }
  // Light direction for the dust, pointing toward the sun.
  function setSun(x, y, z) {
    sunWorld.set(x, y, z).normalize();
  }

  function dispose() {
    scene.remove(sprites, chunks, decals, contacts, scoreSprite);
    scoreMaterial.dispose();
    scoreTexture.dispose();
    contactGeometry.dispose();
    contactMaterial.dispose();
    contacts.dispose();
    spriteGeometry.dispose();
    spriteMaterial.dispose();
    puff.dispose();
    chunks.geometry.dispose();
    rockMaterial.dispose();
    decalGeometry.dispose();
    decalMaterial.dispose();
    decalTex.dispose();
    sprites.dispose();
    chunks.dispose();
    decals.dispose();
  }

  // Back to the lobby or into a new intro: no smoke, debris, decals or shake
  // left over from the last round.
  function clear() {
    S.life.fill(0);
    C.life.fill(0);
    D.life.fill(0);
    D.kill.fill(0);
    recentStomps.fill(-99);
    recentSteps.fill(-99);
    rollLast = -1;
    rollCarry = 0;
    scoreSprite.visible = false;
    scoreAge = 9;
    queued = 0;
    trauma = kickV = kickY = 0;
  }
  latest = {
    stomp,
    stompMiss,
    stompHit,
    treeHit,
    treeFall,
    landing,
    slump,
    rollDust,
    crack,
    score,
    collapse,
    step,
    crush,
    dart,
    miss,
    dud,
    shake,
    update,
    setQuality,
    setSun,
    dispose,
    clear,
  };
  return latest;
}
