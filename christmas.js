import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// The national New Year tree on the stone oval of Republic Square, with its
// lit fence and the falling snow. The tree is still the 2018 one (35 m of
// foliage plus a 2 m top), re-branched in 2025: a straight, slender cone with
// a crisp outline, hung ring above ring with tiny warm- and cool-white lights,
// a few baubles, a gold star and red light panels with snowflakes at its foot.
// Six draw calls: needles, bulbs, baubles, fence, star, snow.
//
// DC42 TREE: the tree is a breakable landmark (kioskId "yerevan-tree").
// game.js replicates its damage; setLandmarkHits(n) shows hits 1 and 2 (a
// shudder, a growing lean, the lights failing in stages) and
// setSmashed(true), or a third hit, topples it across the oval with its
// lights dead and the fence crushed. Both restore at once on a new round.

const HEIGHT = 35; // tip of the foliage; the star adds about 2 m
const BASE_Y = 0.7; // lowest branches clear the fence's inner edge
const RADIUS = 6.8; // foliage radius at BASE_Y: 37 m over 13.6 m, about 2.7 : 1
const FENCE_R = RADIUS + 2.2;
const FENCE_H = 1.5;
const SNOW = [6000, 2500, 900];
const TRIM_GLOW = 2.4;
// DC42 TREE: the lean after hits 1 and 2 (radians, about the hinge), the
// shudder each hit starts, the fall (seconds to strike the ground) and the
// angle at which the cone's side lies on the stone.
const LEAN = [0, 0.035, 0.085];
const SHUDDER = [0, 0.05, 0.08];
const FALL_TIME = 1.55;
const FALL_ANGLE = Math.PI / 2 - Math.atan(RADIUS / (HEIGHT - BASE_Y));
// Lights still working at each stage: bulbs, needle glow, fence, star.
const LIGHTS = [
  [1, 1, 1, 1],
  [0.5, 0.55, 0.55, 0.9],
  [0.16, 0.2, 0.15, 0.45],
];
// PLAYER-22 FIR: one close spiral of fine champagne pinpoints, as on the
// 2026 tree. Desktop near view; phones draw the first BULBS_PHONE, and any
// view where the tree is small on screen the first BULBS_FAR (the needles'
// baked sparkle carries the density there).
const BULBS = 5600;
const BULBS_PHONE = 3400;
const BULBS_FAR = [3000, 2000, 2000]; // by quality tier
// Gold halo cards round the star, kept at the head of the bulb list.
const STAR_GLOWS = 3;
// Below this height on screen (CSS pixels, foliage plus star) the needles
// use sprays of two segments instead of four and the baubles coarse spheres:
// half the triangles. The play camera sees the tree at about 300 px; the
// preview and close passes keep the full tree.
const COARSE_PIXELS = 400;
// A smaller box keeps sparse phone snow looking as dense near the camera.
const SNOW_BOX = [
  [56, 28],
  [44, 24],
  [34, 20],
];

// Radius of the foliage cone at height y.
const coneRadius = (y) =>
  RADIUS * Math.max(0, 1 - (y - BASE_Y) / (HEIGHT - BASE_Y));

// fx (DC42 TREE, optional): { hit(n, x, z, r), fall(x, z, dirX, dirZ, len) },
// called as a hit lands and as the falling tree strikes the ground.
export function createChristmas(scene, { x = -5.5, z = 7.3, quality = 0, fx = null } = {}) {
  let seed = 20251215;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const group = new T.Group();
  group.position.set(x, 0, z);
  scene.add(group);
  const time = { value: 0 };

  const needles = needleAtlas(rand);
  const sparkle = sparkleAtlas(rand);
  const needleMaterial = new T.MeshStandardMaterial({
    map: needles,
    // A deeper green under the lights, so the pinpoints read on a dark cone
    // at night rather than on a pale grey one.
    color: 0x3e5236,
    vertexColors: true,
    alphaTest: 0.42,
    side: T.DoubleSide,
    roughness: 0.9,
    // Plastic needles pick up a little sky, but not enough to go grey.
    envMapIntensity: 0.45,
    // Thousands of tiny lamps among the needles, baked into a second map on
    // the same UVs, so the cone reads densely lit from afar for no draw call.
    emissiveMap: sparkle,
    emissive: 0xffffff,
    emissiveIntensity: 4.2,
  });
  // DC42 TREE: how much of the lighting still works, 1 whole to 0 dark.
  const power = { value: 1 };
  needleMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.uniforms.uPower = power;
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", "uniform float uTime;\nuniform float uPower;\nvoid main() {")
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `#ifdef USE_EMISSIVEMAP
          // RGB is the lamp colour, alpha a phase: each lamp twinkles on its own.
          vec4 lamp = texture2D(emissiveMap, vEmissiveMapUv);
          float twinkle = 0.65 + 0.35 * sin(uTime * 2.3 + lamp.a * 60.0);
          totalEmissiveRadiance *= lamp.rgb * twinkle;
          // The strings light the needles round them: a warm wash that is
          // strongest on the lit outer tips (vertex colour), so the whole cone
          // reads as a warm-white glowing tree, not a green one with specks.
          totalEmissiveRadiance += vec3(1.0, 0.6, 0.16) * 0.13 * vColor.g * vColor.g;
          totalEmissiveRadiance *= uPower;
          // DC42 NEEDLES: once the lights die, a faint cool sky fill on the
          // needles' own albedo keeps the green texture from going pitch
          // black. Brighter on the outer tips (vertex colour), its hue drifting
          // teal to blue per texel. Zero at full power, so the lit tree is
          // unchanged.
          float unlit = 1.0 - clamp(uPower, 0.0, 1.0);
          vec3 sky = mix(vec3(0.55, 1.0, 0.95), vec3(0.6, 0.9, 1.15), fract(lamp.a * 7.0));
          totalEmissiveRadiance += unlit * diffuseColor.rgb * sky * (0.9 + 1.3 * vColor.g);
        #endif`,
      );
  };
  needleMaterial.customProgramCacheKey = () => "xmas-needles-glow-3";
  // DC42 TREE: everything that leans and falls hangs from `body` (its origin
  // the foot of the trunk), which hangs from `hinge` at the rim of the
  // foliage on the side it tips towards. The fence stays on the ground.
  const hinge = new T.Group(),
    body = new T.Group();
  hinge.add(body);
  group.add(hinge);
  // The coarse foliage replays the same random draws, so every spray keeps
  // its place; the shared stream then continues after the fine build.
  let replay = seed;
  const fine = treeGeometry(rand),
    coarse = treeGeometry(() => {
      replay = (Math.imul(replay, 1664525) + 1013904223) >>> 0;
      return replay / 4294967296;
    }, 2);
  const foliage = new T.Mesh(mergeGeometries([fine, coarse]), needleMaterial);
  const fineCount = fine.index.count,
    coarseCount = coarse.index.count;
  fine.dispose();
  coarse.dispose();
  foliage.castShadow = true;
  foliage.receiveShadow = true;
  body.add(foliage);

  const bulbs = createBulbs(rand, time);
  body.add(bulbs);
  const baubles = createBaubles(rand);
  body.add(baubles);
  // Each draw picks its level just before it is issued; nothing toggles
  // `visible`, which the ambient-occlusion pass uses to hide opaque meshes.
  const eye = new T.Vector3(),
    middle = new T.Vector3(x, HEIGHT / 2, z);
  let far = false;
  foliage.onBeforeRender = (renderer, sc, camera, geometry) => {
    const perMetre =
        ((renderer.domElement.clientHeight || 800) * camera.zoom) /
        (2 * Math.tan(((camera.fov ?? 50) * Math.PI) / 360)),
      px = ((HEIGHT + 2) * perMetre) / camera.getWorldPosition(eye).distanceTo(middle);
    far = px < (far ? COARSE_PIXELS * 1.1 : COARSE_PIXELS);
    geometry.setDrawRange(far ? fineCount : 0, far ? coarseCount : fineCount);
    // The bulbs are transparent, so they draw after this opaque mesh. A
    // damaged tree keeps a prefix of the shuffled list: dead bulbs spread
    // evenly over the cone, the star's glow (the head of the list) last.
    const lit = Math.min(bulbLimit, far ? BULBS_FAR[tier] : bulbLimit);
    bulbs.count = alive >= 1 ? lit : Math.round(lit * alive);
  };
  foliage.onBeforeShadow = (renderer, object, camera, shadowCamera, geometry) =>
    geometry.setDrawRange(fineCount, coarseCount);
  // Baubles draw after the foliage in the opaque list or before it; either
  // way they follow the level the foliage chose last.
  baubles.onBeforeRender = (renderer, sc, camera, geometry) => {
    const r = geometry.userData;
    geometry.setDrawRange(far ? r.fine : 0, far ? r.coarse : r.fine);
  };

  const trimTexture = trimAtlas();
  const trimMaterial = new T.MeshStandardMaterial({
    map: trimTexture,
    emissiveMap: trimTexture,
    emissive: 0xffffff,
    emissiveIntensity: TRIM_GLOW,
    roughness: 0.45,
    metalness: 0.2,
  });
  const trim = new T.Mesh(trimGeometry(true, false), trimMaterial);
  trim.receiveShadow = true;
  group.add(trim);
  // DC42 TREE: the star rides the tree (it falls with it), so it is its own
  // mesh: one more draw call, with its own glow to fail.
  const starMaterial = trimMaterial.clone();
  const star = new T.Mesh(trimGeometry(false, true), starMaterial);
  body.add(star);

  const snow = createSnow(rand, time);
  scene.add(snow.points);

  const camPos = new T.Vector3();
  // DC42 TREE damage. hits 0..3 and smashed come from game.js (replicated);
  // the rest is local animation. dir: the way it leans and falls (unit, set
  // by the first hit of a round). alive: the share of bulbs still lit.
  let hits = 0,
    smashed = false,
    alive = 1,
    lean = 0,
    shudder = 0,
    shudderT = 9,
    blackout = 0,
    fallT = -1,
    struck = false;
  const dir = new T.Vector2(0, 0),
    axis = new T.Vector3(),
    qLean = new T.Quaternion(),
    qShudder = new T.Quaternion();
  let tier = -1,
    bulbLimit = bulbs.userData.total;
  function setQuality(next) {
    tier = Math.min(2, Math.max(0, next | 0));
    snow.setTier(tier);
    // Phones draw a prefix of the shuffled bulbs: every ring stays complete,
    // only sparser.
    bulbLimit = tier === 0 ? bulbs.userData.total : Math.min(bulbs.userData.total, BULBS_PHONE);
    bulbs.count = Math.round(bulbLimit * alive);
    // Phones skip the tree's shadow; its needle cards are dense geometry.
    foliage.castShadow = tier < 1;
    // Alpha to coverage needs the multisampled canvas; the top tier renders
    // into the post-processing buffer, which has none (as for street trees).
    const a2c = tier !== 0;
    if (foliage.material.alphaToCoverage !== a2c) {
      foliage.material.alphaToCoverage = a2c;
      foliage.material.needsUpdate = true;
    }
  }
  setQuality(quality);

  // A 16-sided ring round the fence, for footprint.prepare() and the
  // navigation graph.
  const footprint = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    footprint.push(x + Math.cos(a) * (FENCE_R + 0.3), z + Math.sin(a) * (FENCE_R + 0.3));
  }

  const fallen = () => smashed || hits >= 3;
  // The lean and fall direction: away from the stomp if the caller knows
  // where it was, else the oval's long axis (the tree has room there).
  function aim(dirX, dirZ) {
    if (dir.lengthSq() > 0) return;
    const l = Math.hypot(dirX ?? 0, dirZ ?? 0);
    if (l > 1e-3) dir.set(dirX / l, dirZ / l);
    else dir.set(0.7, 0.71).normalize();
  }
  // Back to the standing tree at once (a new round, or the lobby).
  function restore() {
    lean = shudder = blackout = 0;
    shudderT = 9;
    fallT = -1;
    struck = false;
    dir.set(0, 0);
  }
  function startFall(dirX, dirZ) {
    if (fallT >= 0) return;
    aim(dirX, dirZ);
    fallT = 0;
    struck = false;
    blackout = 0.35;
  }
  function setLandmarkHits(n, dirX, dirZ) {
    const next = Math.min(3, Math.max(0, n | 0));
    if (next === hits) return;
    const was = hits;
    hits = next;
    if (next < was) {
      // A reset: only a smashed tree that stays smashed keeps its fall.
      if (!smashed) restore();
      return;
    }
    if (fallT >= 0) return;
    aim(dirX, dirZ);
    const stage = Math.min(2, next);
    shudder = SHUDDER[stage];
    shudderT = 0;
    blackout = 0.28;
    if (next >= 3) startFall(dirX, dirZ);
    else fx?.hit?.(next, x, z, RADIUS);
  }
  function setSmashed(on, dirX, dirZ) {
    on = !!on;
    if (on === smashed) return;
    smashed = on;
    if (on) startFall(dirX, dirZ);
    else if (hits < 3) {
      restore();
      // Hits 1 and 2 kept (a guest's late snapshot): show their lean.
      if (hits > 0) aim();
    }
  }
  // Pose and lights for this frame.
  function animate(dt) {
    const stage = Math.min(2, hits);
    let tilt;
    if (fallT >= 0) {
      fallT += dt;
      const u = Math.min(1, fallT / FALL_TIME),
        // Slow to start (it creaks over), then gravity takes it.
        start = Math.max(lean, LEAN[stage]);
      tilt = start + (FALL_ANGLE - start) * u * u * u;
      if (u >= 1) {
        const k = fallT - FALL_TIME;
        // A short rebound as the branches crush under it.
        tilt = FALL_ANGLE - 0.035 * Math.exp(-5 * k) * Math.abs(Math.sin(k * 11));
        if (!struck) {
          struck = true;
          const len = Math.hypot(HEIGHT - BASE_Y, RADIUS);
          fx?.fall?.(x + dir.x * RADIUS, z + dir.y * RADIUS, dir.x, dir.y, len);
        }
      }
    } else {
      lean += (LEAN[stage] - lean) * Math.min(1, dt * 5);
      tilt = lean;
    }
    shudderT += dt;
    const sway =
      fallT >= 0 ? 0 : shudder * Math.exp(-2.4 * shudderT) * Math.sin(shudderT * 9.5);
    // The hinge sits on the rim of the foliage on the falling side; the
    // body hangs from it, so a tilt lifts the far side as a tipping tree.
    const hx = dir.x * RADIUS,
      hz = dir.y * RADIUS;
    const drop = fallT >= 0 ? 0.6 * Math.min(1, fallT / FALL_TIME) ** 4 : 0;
    hinge.position.set(hx, BASE_Y - drop, hz);
    body.position.set(-hx, -BASE_Y, -hz);
    // About up x dir: positive turns the top towards dir.
    axis.set(dir.y, 0, -dir.x);
    if (axis.lengthSq() < 1e-6) axis.set(0, 0, -1);
    hinge.quaternion.setFromAxisAngle(axis, tilt);
    // The shudder rocks the tree about its own foot, both ways.
    body.quaternion.setFromAxisAngle(axis, sway);
    // Lights: the stage's level, a short blackout as each hit lands, a
    // stutter while damaged, all dead once it goes over.
    blackout = Math.max(0, blackout - dt);
    const L = LIGHTS[stage],
      flash = blackout > 0 ? 0.08 : 1,
      dead = fallT >= 0 ? Math.max(0, 1 - fallT / 0.35) : 1,
      flicker = stage === 2 ? 0.55 + 0.45 * Math.abs(Math.sin(time.value * 23) * Math.sin(time.value * 7.3)) : 1;
    alive = fallT >= 0 ? (fallT < 0.35 ? L[0] * (Math.sin(fallT * 60) > 0 ? 1 : 0.2) : 0) : L[0] * (blackout > 0 ? 0.3 : 1);
    power.value = L[1] * flash * flicker * dead;
    trimMaterial.emissiveIntensity = TRIM_GLOW * L[2] * flash * (fallT >= 0 ? 0.15 : 1);
    starMaterial.emissiveIntensity = TRIM_GLOW * L[3] * flash * flicker * dead;
    bulbs.material.uniforms.uFlick.value = [0, 0.25, 0.7][stage];
    bulbs.material.uniforms.uStar.value = L[3] * flash * dead * (stage === 2 ? flicker : 1);
    bulbs.count = Math.round(bulbLimit * alive);
    // The fence is crushed flat where the tree comes down on it.
    const crush = fallT >= 0 ? Math.min(1, Math.max(0, (fallT - FALL_TIME * 0.7) / 0.25)) : 0;
    trim.scale.set(1, 1 - 0.72 * crush, 1);
    // The far-or-near test for the foliage measures to the cone's middle.
    group.updateMatrixWorld();
    body.localToWorld(middle.set(0, HEIGHT / 2, 0));
  }
  animate(0);

  return {
    blocker: { x, z, r: FENCE_R + 0.3 },
    footprint,
    update(dt, camera) {
      // Wrap rather than grow: a long session must not lose float precision.
      time.value = (time.value + dt) % 3600;
      camera.getWorldPosition(camPos);
      snow.uniforms.uCamera.value.copy(camPos);
      animate(Math.min(0.1, dt));
    },
    setQuality,
    // DC42 TREE: replicated damage (see the top of this file). dirX, dirZ
    // (optional): the way the stomp pushes it.
    setLandmarkHits,
    setSmashed,
    get fallen() {
      return fallen();
    },
    dispose() {
      scene.remove(group, snow.points);
      for (const m of [foliage, bulbs, baubles, trim, star, snow.points]) {
        m.geometry.dispose();
        m.material.dispose();
      }
      bulbs.dispose();
      baubles.dispose();
      needles.dispose();
      sparkle.dispose();
      trimTexture.dispose();
    },
  };
}

// Needle texture: a fir spray with drooping side twigs in the left half and
// opaque needle mat for the inner cone in the right half.
function needleAtlas(rand) {
  const S = 512,
    canvas = document.createElement("canvas");
  canvas.width = canvas.height = S;
  const c = canvas.getContext("2d");
  const green = (l) => {
    const k = l * (0.8 + rand() * 0.4);
    return `rgb(${(26 + 22 * k) | 0},${(52 + 50 * k) | 0},${(34 + 24 * k) | 0})`;
  };
  const needle = (px, py, angle, length, l) => {
    c.strokeStyle = green(l);
    c.beginPath();
    c.moveTo(px, py);
    c.lineTo(px + Math.cos(angle) * length, py + Math.sin(angle) * length);
    c.stroke();
  };
  c.lineCap = "round";
  // Spray in x 0..240, base at the bottom (v = 0), tip at the top.
  const cx = 120,
    W = 112;
  // Width envelope along the branch: narrow at the trunk, full near the tip.
  const envelope = (t) => W * (0.3 + 0.7 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.5)) * (1 - 0.25 * t * t);
  c.strokeStyle = "#4a3a2a";
  c.lineWidth = 5;
  c.beginPath();
  c.moveTo(cx, S);
  c.lineTo(cx, 8);
  c.stroke();
  const twigs = [];
  for (let y = S - 20; y > 40; y -= 15 + rand() * 10)
    for (const side of [-1, 1]) {
      const t = 1 - y / S,
        len = envelope(t) * (0.75 + rand() * 0.3),
        // Twigs reach forward toward the tip, the way fir sprays fan out.
        a = -Math.PI / 2 + side * (0.75 + rand() * 0.35);
      twigs.push([cx, y, a, len]);
      c.strokeStyle = "#3d3324";
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(cx, y);
      c.lineTo(cx + Math.cos(a) * len, y + Math.sin(a) * len);
      c.stroke();
    }
  c.lineWidth = 2.2;
  twigs.push([cx, S, -Math.PI / 2, S - 10]);
  for (const [x0, y0, a, len] of twigs)
    for (let d = 3; d < len; d += 2.2)
      for (const side of [-1, 1]) {
        const px = x0 + Math.cos(a) * d,
          py = y0 + Math.sin(a) * d;
        // Needles lean toward the twig's tip; shorter toward the end.
        needle(px, py, a + side * (0.7 + rand() * 0.5), (9 + rand() * 6) * (1 - 0.4 * (d / len)), 0.5 + rand() * 0.8);
      }
  // Inner mat, x 256..512, fully opaque and darker: the shade inside the tree.
  c.fillStyle = "#16271b";
  c.fillRect(256, 0, 256, S);
  c.lineWidth = 2;
  for (let i = 0; i < 9000; i++) {
    needle(256 + rand() * 256, rand() * S, rand() * Math.PI * 2, 6 + rand() * 8, 0.2 + rand() * 0.6);
  }
  // Fill clear pixels with needle green so mipmaps do not fringe the sprays
  // black, and upload the pixels: a canvas would premultiply the fill away.
  const pixels = c.getImageData(0, 0, S, S),
    d = pixels.data;
  for (let i = 0; i < d.length; i += 4)
    if (d[i + 3] < 160) {
      d[i] = 34;
      d[i + 1] = 64;
      d[i + 2] = 40;
      d[i + 3] = 0;
    } else d[i + 3] = 255;
  const texture = new T.Texture(pixels);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

// Emissive lamps on the needle atlas's UVs: tiny warm-white dots (the main
// tree is all warm white, as on 12 Dec 2026), with a random twinkle phase in
// alpha. Dense enough that the mipmapped average still glows from afar. The
// spray half only gets dots on twigs (the rest is cut away by the alpha test),
// the inner mat gets fewer, dimmer ones: lamps deep in the branches.
function sparkleAtlas(rand) {
  const S = 512,
    pixels = new ImageData(S, S),
    d = pixels.data;
  const dot = (px, py, k) => {
    const [r, g, b] = [1, 0.7 + rand() * 0.08, 0.28 + rand() * 0.1];
    const phase = (rand() * 255) | 0;
    for (let oy = 0; oy < 2; oy++)
      for (let ox = 0; ox < 2; ox++) {
        const i = (((py + oy) % S) * S + ((px + ox) % S)) * 4;
        d[i] = r * 255 * k;
        d[i + 1] = g * 255 * k;
        d[i + 2] = b * 255 * k;
        d[i + 3] = phase;
      }
  };
  // Dense, as the string is wound close: from afar the mip levels average it
  // into the even champagne glow of the whole cone.
  for (let i = 0; i < 1500; i++) dot((rand() * 240) | 0, (rand() * S) | 0, 0.8 + rand() * 0.2);
  for (let i = 0; i < 700; i++) dot(256 + ((rand() * 254) | 0), (rand() * S) | 0, 0.5 + rand() * 0.3);
  const texture = new T.Texture(pixels);
  texture.colorSpace = T.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

// Tiers of drooping branch sprays round a dark inner cone. Each spray is a
// shallow inverted V that sags from the trunk and levels out at the tip.
function treeGeometry(rand, SEG = 4) {
  const pos = [],
    nor = [],
    col = [],
    uv = [],
    idx = [];
  const up = new T.Vector3(0, 1, 0);
  const vert = (p, n, shade, u, v) => {
    pos.push(p.x, p.y, p.z);
    nor.push(n.x, n.y, n.z);
    col.push(shade, shade, shade);
    uv.push(u, v);
    return pos.length / 3 - 1;
  };

  const widths = [0.3, 0.75, 1, 0.95, 0.75];
  const out = new T.Vector3(),
    side = new T.Vector3(),
    p = new T.Vector3(),
    n = new T.Vector3();
  function spray(y, angle, length, width, tint) {
    out.set(Math.cos(angle), 0, Math.sin(angle));
    side.set(-out.z, 0, out.x);
    const start = 0.25;
    const rows = [];
    for (let s = 0; s <= SEG; s++) {
      const t = s / SEG,
        r = start + length * t,
        // Sags most in the middle, nearly level at the tip.
        drop = length * (0.5 * t - 0.22 * t * t),
        w = width * widths[Math.round(t * 4)] * 0.5,
        ridge = w * 0.28;
      // Light from the axis outward and up gives the cone a rounded look
      // instead of the facets of each flat card.
      n.copy(out).multiplyScalar(0.75).addScaledVector(up, 0.55 + 0.2 * t).normalize();
      // Inside the tree is in shade; tips catch the sky.
      const shade = tint * (0.35 + 0.65 * t ** 0.8);
      const row = [];
      for (const k of [-1, 0, 1]) {
        p.copy(out)
          .multiplyScalar(r)
          .addScaledVector(side, k * w);
        p.y = y - drop + (k === 0 ? ridge : 0);
        row.push(vert(p, n, shade * (k === 0 ? 1 : 0.85), 0.235 + k * 0.22, 0.02 + t * 0.96));
      }
      rows.push(row);
    }
    for (let s = 0; s < SEG; s++)
      for (let k = 0; k < 2; k++) {
        const a = rows[s][k],
          b = rows[s][k + 1],
          c = rows[s + 1][k],
          d = rows[s + 1][k + 1];
        idx.push(a, b, d, a, d, c);
      }
  }

  // Tiers half a metre apart, each turned so sprays fill the gaps above.
  let tier = 0;
  for (let y = BASE_Y + 0.9; y < HEIGHT - 0.4; y += 0.6, tier++) {
    const r = coneRadius(y),
      length = r * 1.05 + 0.35,
      width = Math.min(2.3, 0.7 + length * 0.32),
      count = Math.max(5, Math.round((2 * Math.PI * r) / (width * 0.62)));
    const offset = tier * 2.39996; // golden angle: no vertical rows of gaps
    for (let i = 0; i < count; i++) {
      const a = offset + ((i + (rand() - 0.5) * 0.5) / count) * Math.PI * 2;
      // Half the old jitter in reach and height: the real cone is crisp.
      spray(y + (rand() - 0.5) * 0.09, a, length * (0.95 + rand() * 0.1), width, 0.85 + rand() * 0.3);
    }
  }
  // The leader: a few upright sprays round the tip under the star.
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    out.set(Math.cos(a), 0, Math.sin(a));
    side.set(-out.z, 0, out.x);
    const base = pos.length / 3;
    for (const [h, r] of [
      [HEIGHT - 1.4, 0.35],
      [HEIGHT + 0.6, 0.05],
    ])
      for (const k of [-1, 1]) {
        p.copy(out).multiplyScalar(r).addScaledVector(side, k * 0.25);
        p.y = h;
        n.copy(out).addScaledVector(up, 0.5).normalize();
        vert(p, n, 0.9, 0.235 + k * 0.22, h > HEIGHT ? 0.98 : 0.02);
      }
    idx.push(base, base + 1, base + 3, base, base + 3, base + 2);
  }

  // Inner cone with the opaque mat, so nothing shows through the gaps.
  const SIDES = 20,
    BANDS = 10;
  for (let b = 0; b < BANDS; b++) {
    const y0 = BASE_Y + ((HEIGHT - 1 - BASE_Y) * b) / BANDS,
      y1 = BASE_Y + ((HEIGHT - 1 - BASE_Y) * (b + 1)) / BANDS;
    for (let s = 0; s < SIDES; s++) {
      const base = pos.length / 3;
      for (const [y, v] of [
        [y0, 0.02],
        [y1, 0.98],
      ])
        for (const [k, u] of [
          [s, 0.52],
          [s + 1, 0.98],
        ]) {
          const a = (k / SIDES) * Math.PI * 2,
            r = coneRadius(y) * 0.62;
          n.set(Math.cos(a), 0.4, Math.sin(a)).normalize();
          vert(p.set(Math.cos(a) * r, y, Math.sin(a) * r), n, 0.45, u, v);
        }
      idx.push(base, base + 2, base + 3, base, base + 3, base + 1);
    }
  }

  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(col, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

// Where the outer surface of the foliage is at height y, for lights and
// baubles to sit on.
const surface = (y) => coneRadius(y) * 1.02 + 0.3;

// Tiny LEDs on horizontal swags, ring above ring about every 1.1 m, each
// sagging between virtual ribs, as the strings hang on the real tree. They are
// camera-facing glow cards, brighter than 1 so the desktop bloom picks them
// up, and they twinkle from a time uniform with no per-frame CPU work.
function createBulbs(rand, time) {
  // One string wound from the foot to the tip in a close, gently rising
  // spiral: about 0.42 m between turns, so from the square it reads as fine
  // sloping bands of light, not rings and swags.
  const PITCH = 0.42,
    y0 = BASE_Y + 0.5,
    y1 = HEIGHT - 0.6;
  let length = 0;
  for (let y = y0; y < y1; y += 0.05) length += (2 * Math.PI * surface(y) * 0.05) / PITCH;
  const spacing = length / BULBS;
  const items = [];
  for (let y = y0, a = 0; y < y1; ) {
    const r = surface(y),
      // Turn by one bulb spacing along the string; rise in proportion.
      da = spacing / r;
    a += da;
    y += (da / (Math.PI * 2)) * PITCH;
    const jy = (rand() - 0.5) * 0.12;
    // A slow wave of density along the spiral gives the long diagonal
    // shimmer of the photos without breaking the even cover.
    const band = 0.8 + 0.2 * Math.sin(a * 0.5 + y * 0.9);
    items.push({ y: y + jy, a: a + (rand() - 0.5) * 0.02, r: surface(y) - rand() * 0.18, along: (HEIGHT - y) * 2.5, key: rand(), band });
  }
  // Shuffled, so a phone's prefix thins the whole spiral evenly.
  items.sort((p, q) => p.key - q.key);
  // The star's soft gold glow leads the list, so every prefix keeps it.
  for (let i = 0; i < STAR_GLOWS; i++)
    items.unshift({ star: true, y: HEIGHT + 1.05, a: 0, r: 0, along: 0, size: [3.2, 1.9, 1.1][i] });

  const geometry = new T.PlaneGeometry(1, 1);
  const material = new T.ShaderMaterial({
    uniforms: T.UniformsUtils.merge([
      T.UniformsLib.fog,
      // DC42 TREE: uFlick, how many of the bulbs left stutter (a damaged
      // string); uStar, the star's glow.
      { uViewport: { value: 800 }, uFlick: { value: 0 }, uStar: { value: 1 } },
    ]),
    vertexShader: /* glsl */ `
      attribute vec4 aBulb; // phase, distance down the tree, size, sparkle
      uniform float uTime;
      uniform float uViewport;
      uniform float uFlick;
      uniform float uStar;
      varying vec2 vUv;
      varying float vGlow;
      varying float vStar;
      varying vec3 vColor;
      #include <fog_pars_vertex>
      void main() {
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        // Never smaller than ~2.4 px; a distant bulb grows dimmer instead of
        // flickering in and out between pixels.
        float px = aBulb.z * projectionMatrix[1][1] * 0.5 * uViewport / -mvPosition.z;
        float grow = max(1.0, 3.0 / px);
        mvPosition.xy += position.xy * aBulb.z * grow;
        // A slow wave runs down the tree, plus a fast sparkle on a few.
        float chase = 0.8 + 0.2 * sin(uTime * 1.6 - aBulb.y * 0.35);
        // aBulb.w < 0 marks a star glow: a steady soft halo with no core.
        vStar = step(aBulb.w, -0.5);
        float sparkle = max(aBulb.w, 0.0) * pow(max(0.0, sin(uTime * 3.1 + aBulb.x * 40.0)), 24.0);
        vGlow = mix((chase + 2.5 * sparkle) / grow, 0.55 + 0.08 * sin(uTime * 1.3), vStar);
        // A failing string: some bulbs cut in and out, fast and unevenly.
        float stutter = step(1.0 - uFlick, fract(aBulb.x * 13.7)) *
          step(0.2, sin(uTime * (17.0 + aBulb.x * 23.0) + aBulb.x * 90.0));
        vGlow *= mix(1.0 - stutter, uStar, vStar);
        vUv = uv;
        vColor = instanceColor;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vGlow;
      varying float vStar;
      varying vec3 vColor;
      #include <fog_pars_fragment>
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        // A hot core and a wide soft halo: neighbouring halos overlap into
        // the warm glow of the whole tree, with or without bloom.
        // Pinpoints: a small hot core and a tight halo.
        float core = smoothstep(0.26, 0.05, d) * (1.0 - vStar);
        float halo = mix(exp(-d * d * 7.0) * 0.4, exp(-d * d * 4.0) * (1.0 - d), vStar);
        float k = (core * 9.0 + halo * 1.8) * vGlow;
        if (k < 0.004) discard;
        vec3 color = vColor * k;
        #ifdef USE_FOG
          #ifdef FOG_EXP2
            float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          #else
            float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
          #endif
          // Additive light fades out in haze rather than turning haze-coloured.
          color *= 1.0 - fogFactor;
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
  material.uniforms.uTime = time;
  const mesh = new T.InstancedMesh(geometry, material, items.length);
  const data = new Float32Array(items.length * 4),
    m = new T.Matrix4(),
    c = new T.Color();
  items.forEach((b, i) => {
    m.makeTranslation(Math.cos(b.a) * b.r, b.y, Math.sin(b.a) * b.r);
    mesh.setMatrixAt(i, m);
    if (b.star) {
      c.setRGB(1, 0.72, 0.3);
      mesh.setColorAt(i, c);
      data.set([0, 0, b.size, -1], i * 4);
      return;
    }
    // Champagne: warm white with a little spread, as in the photos.
    const k = b.band * (0.85 + rand() * 0.15);
    c.setRGB(k, k * (0.7 + rand() * 0.07), k * (0.3 + rand() * 0.08));
    mesh.setColorAt(i, c);
    // The card holds the halo, so it is about twice the lamp itself.
    data.set([rand(), b.along, 0.22 + rand() * 0.05, rand() < 0.1 ? 1 : 0], i * 4);
  });
  geometry.setAttribute("aBulb", new T.InstancedBufferAttribute(data, 4));
  mesh.computeBoundingSphere();
  mesh.userData.total = items.length;
  mesh.onBeforeRender = (renderer) => {
    material.uniforms.uViewport.value = renderer.getDrawingBufferSize(drawSize).y;
  };
  return mesh;
}
const drawSize = new T.Vector2();

// A sparse scatter of municipal baubles in red, gold, silver and blue, tucked
// into the outer branches; the lights, not the baubles, carry the tree.
function createBaubles(rand) {
  // Small glitter among the lights rather than big baubles: gold and
  // champagne sequins with a few deep red ones.
  const COUNT = 200;
  // Fine and coarse spheres in one buffer; the draw range picks one.
  // Sequins a few centimetres across need few facets: 60 and 24 indices.
  const fine = new T.SphereGeometry(1, 5, 3),
    coarse = new T.SphereGeometry(1, 4, 2),
    spheres = mergeGeometries([fine, coarse]);
  spheres.userData = { fine: fine.index.count, coarse: coarse.index.count };
  fine.dispose();
  coarse.dispose();
  const mesh = new T.InstancedMesh(
    spheres,
    new T.MeshStandardMaterial({ metalness: 0.85, roughness: 0.22, envMapIntensity: 1.3 }),
    COUNT,
  );
  const palette = [0xd4a017, 0xd4a017, 0xe8c66a, 0xe8c66a, 0xf2e2b8, 0xb08a3a, 0x8e1420].map((h) => new T.Color(h));
  const m = new T.Matrix4(),
    q = new T.Quaternion(),
    v = new T.Vector3(),
    s = new T.Vector3();
  const placed = [];
  for (let i = 0; i < COUNT; i++) {
    let size = 0,
      tries = 0;
    // Retry until the bauble clears its neighbours; real ones never overlap.
    do {
      // Even by area of the cone: more baubles low down where it is wide.
      const t = 1 - Math.sqrt(1 - rand() * 0.96),
        y = BASE_Y + 1 + t * (HEIGHT - BASE_Y - 3),
        a = rand() * Math.PI * 2,
        r = surface(y) - 0.3;
      size = 0.06 + rand() * 0.04 + (1 - t) * 0.03;
      v.set(Math.cos(a) * r, y - 0.25, Math.sin(a) * r);
    } while (++tries < 30 && placed.some(([p, ps]) => p.distanceTo(v) < (ps + size) * 1.6));
    placed.push([v.clone(), size]);
    m.compose(v, q, s.setScalar(size));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, palette[(rand() * palette.length) | 0]);
  }
  mesh.computeBoundingSphere();
  return mesh;
}

// The fence and star share one texture: red light panels with white
// snowflakes on the left, a gold band at the right for the star and rails.
function trimAtlas() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const c = canvas.getContext("2d");
  const g = c.createLinearGradient(0, 0, 0, 256);
  // A restrained foot (PLAYER-22 FIR): dark evergreen panels that let the
  // lit cone carry the scene, a thin warm light line and a small gold flake.
  g.addColorStop(0, "#14231b");
  g.addColorStop(0.5, "#1b2e23");
  g.addColorStop(1, "#101b15");
  c.fillStyle = g;
  c.fillRect(0, 0, 448, 256);
  c.strokeStyle = "#a88a4a";
  c.lineCap = "round";
  const flake = (fx, fy, r) => {
    c.lineWidth = r * 0.09;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const ex = fx + Math.cos(a) * r,
        ey = fy + Math.sin(a) * r;
      c.beginPath();
      c.moveTo(fx, fy);
      c.lineTo(ex, ey);
      for (const f of [0.45, 0.72]) {
        const bx = fx + Math.cos(a) * r * f,
          by = fy + Math.sin(a) * r * f;
        for (const k of [-1, 1]) {
          c.moveTo(bx, by);
          c.lineTo(bx + Math.cos(a + k * 0.8) * r * 0.28, by + Math.sin(a + k * 0.8) * r * 0.28);
        }
      }
      c.stroke();
    }
  };
  flake(224, 128, 46);
  // A fine string of warm pinpoints along the top edge only.
  c.fillStyle = "#ffdca0";
  for (let px = 4; px < 448; px += 9) c.fillRect(px, 8, 3, 3);
  const gold = c.createLinearGradient(448, 0, 512, 256);
  gold.addColorStop(0, "#fff1b8");
  gold.addColorStop(0.5, "#f0bf45");
  gold.addColorStop(1, "#b98318");
  c.fillStyle = gold;
  c.fillRect(448, 0, 64, 256);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// fence, star: which parts to build (DC42 TREE: the star falls with the
// tree, the fence stays on the ground).
function trimGeometry(fence = true, star = true) {
  const pos = [],
    nor = [],
    uv = [],
    idx = [];
  const quad = (a, b, c, d, n, uvs) => {
    const base = pos.length / 3;
    for (const p of [a, b, c, d]) pos.push(...p);
    for (let i = 0; i < 4; i++) nor.push(...n);
    uv.push(...uvs);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  // Twenty panels, each a lit face outside, a plain back and a gold rail.
  const N = 20,
    T0 = 0.25;
  const GOLD = [0.9, 0.3, 0.98, 0.3, 0.98, 0.7, 0.9, 0.7];
  for (let i = 0; fence && i < N; i++) {
    const a0 = ((i + 0.04) / N) * Math.PI * 2,
      a1 = ((i + 0.96) / N) * Math.PI * 2;
    const at = (a, r, y) => [Math.cos(a) * r, y, Math.sin(a) * r];
    const mid = (a0 + a1) / 2,
      n = [Math.cos(mid), 0, Math.sin(mid)];
    const ro = FENCE_R,
      ri = FENCE_R - T0;
    quad(at(a1, ro, 0), at(a0, ro, 0), at(a0, ro, FENCE_H), at(a1, ro, FENCE_H), n, [0, 0, 0.875, 0, 0.875, 1, 0, 1]);
    quad(at(a0, ri, 0), at(a1, ri, 0), at(a1, ri, FENCE_H), at(a0, ri, FENCE_H), [-n[0], 0, -n[2]], [0.5, 0.05, 0.85, 0.05, 0.85, 0.5, 0.5, 0.5]);
    quad(at(a1, ro, FENCE_H), at(a0, ro, FENCE_H), at(a0, ri, FENCE_H), at(a1, ri, FENCE_H), [0, 1, 0], GOLD);
    quad(at(a0, ro, 0), at(a0, ri, 0), at(a0, ri, FENCE_H), at(a0, ro, FENCE_H), [-Math.sin(a0), 0, Math.cos(a0)], GOLD);
    quad(at(a1, ri, 0), at(a1, ro, 0), at(a1, ro, FENCE_H), at(a1, ri, FENCE_H), [Math.sin(a1), 0, -Math.cos(a1)], GOLD);
  }
  // Star: two crossed faceted five-point stars, so it reads from any side.
  // About 2 m tall over the foliage tip, as the 2018 tree's top.
  const SY = HEIGHT + 1.05,
    R1 = 1.1,
    R0 = 0.45,
    DEPTH = 0.32;
  for (const turn of star ? [0, Math.PI / 2] : []) {
    const cos = Math.cos(turn),
      sin = Math.sin(turn);
    const place = (px, py, pz) => [px * cos + pz * sin, SY + py, -px * sin + pz * cos];
    const rim = [];
    for (let i = 0; i < 10; i++) {
      const a = Math.PI / 2 + (i / 10) * Math.PI * 2,
        r = i % 2 ? R0 : R1;
      rim.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    for (const face of [1, -1]) {
      const apex = place(0, 0, face * DEPTH);
      for (let i = 0; i < 10; i++) {
        const p = rim[i],
          q = rim[(i + 1) % 10];
        const A = place(p[0], p[1], 0),
          B = place(q[0], q[1], 0);
        // Flat-shaded facets: each triangle gets its own normal.
        const e1 = new T.Vector3(...B).sub(new T.Vector3(...A)),
          e2 = new T.Vector3(...apex).sub(new T.Vector3(...A)),
          nn = e1.cross(e2).normalize().multiplyScalar(face);
        const base = pos.length / 3;
        pos.push(...A, ...B, ...apex);
        for (let k = 0; k < 3; k++) nor.push(nn.x, nn.y, nn.z);
        uv.push(0.9 + 0.08 * (i % 2), 0.2, 0.96, 0.6, 0.93, 0.95);
        if (face > 0) idx.push(base, base + 1, base + 2);
        else idx.push(base, base + 2, base + 1);
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

// Soft flakes in a box that follows the camera. The GPU moves and wraps
// them from a time uniform, so the CPU only passes the camera position.
function createSnow(rand, time) {
  const MAX = SNOW[0];
  const seedPos = new Float32Array(MAX * 3),
    params = new Float32Array(MAX * 4);
  for (let i = 0; i < MAX; i++) {
    seedPos.set([rand(), rand(), rand()], i * 3);
    // size in metres, fall speed, sway phase, sway amount
    params.set([0.035 + rand() * 0.045, 0.9 + rand() * 0.7, rand() * 6.283, 0.3 + rand() * 0.6], i * 4);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(seedPos, 3));
  geometry.setAttribute("aFlake", new T.BufferAttribute(params, 4));
  const uniforms = T.UniformsUtils.merge([
    T.UniformsLib.fog,
    {
      uCamera: { value: new T.Vector3() },
      uBox: { value: new T.Vector3(56, 28, 56) },
      uViewport: { value: 800 },
      uWind: { value: new T.Vector2(0.35, 0.15) },
    },
  ]);
  uniforms.uTime = time;
  const material = new T.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec4 aFlake;
      uniform float uTime;
      uniform vec3 uCamera;
      uniform vec3 uBox;
      uniform float uViewport;
      uniform vec2 uWind;
      varying float vAlpha;
      #include <fog_pars_vertex>
      void main() {
        float t = uTime;
        vec3 p = position * uBox;
        p.y -= t * aFlake.y;
        p.x += uWind.x * t + sin(t * 0.7 + aFlake.z) * aFlake.w;
        p.z += uWind.y * t + cos(t * 0.53 + aFlake.z * 1.7) * aFlake.w;
        // Wrap into a box centred on the camera.
        vec3 local = mod(p - uCamera + uBox * 0.5, uBox) - uBox * 0.5;
        vec4 mvPosition = viewMatrix * vec4(uCamera + local, 1.0);
        float px = aFlake.x * projectionMatrix[1][1] * 0.5 * uViewport / -mvPosition.z;
        gl_PointSize = clamp(px, 1.5, 28.0);
        // Fade toward the box walls so wrapping flakes never pop in.
        vec3 edge = abs(local) / (uBox * 0.5);
        float wall = 1.0 - smoothstep(0.7, 1.0, max(max(edge.x, edge.z), edge.y));
        // Sub-pixel flakes keep their size but grow fainter.
        vAlpha = wall * min(1.0, px / 1.5) * 0.85;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      #include <fog_pars_fragment>
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = vAlpha * smoothstep(1.0, 0.35, d);
        if (a < 0.01) discard;
        gl_FragColor = vec4(0.93, 0.95, 1.0, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    fog: true,
    transparent: true,
    depthWrite: false,
  });
  const points = new T.Points(geometry, material);
  points.frustumCulled = false;
  // Drawn after the tree's glow so flakes in front still cover it.
  points.renderOrder = 2;
  points.onBeforeRender = (renderer) => {
    uniforms.uViewport.value = renderer.getDrawingBufferSize(drawSize).y;
  };
  return {
    points,
    uniforms,
    setTier(tier) {
      geometry.setDrawRange(0, SNOW[tier]);
      uniforms.uBox.value.set(SNOW_BOX[tier][0], SNOW_BOX[tier][1], SNOW_BOX[tier][0]);
    },
  };
}
