import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { MAP } from "./london-physics.js";
import { GIFTS, GIFT_SECONDS } from "./gift-spots.js";
import { t } from "./i18n.js";

// DC53 GIFTS: the city's two hidden mystery presents, and the power one
// grants. Visual only: game.js (SIM) decides the pickup and the power.
//
// Contract:
//   createGifts(scene, dino, terrainAt?) -> update(state, nowSeconds), every frame.
//   terrainAt(x, z) is the map's terrain lift (arena.js groundAt), added to
//   the local height under each present the way the dinosaur's y adds it.
//   state.giftMask bit i: GIFTS[MAP][i] has been opened (hidden here).
//   state.giftPower "dash" | "bubble", active while state.giftUntil >
//   state.clock (GIFT_SECONDS after the pickup). A cleared mask (lobby,
//   retry, new round) puts every present back.
//
// Draws: both presents are ONE instanced mesh (paper, ribbons and bow
// merged; the float, the turn and the rattling lid run in the vertex shader,
// so the instance matrices only change for the opening pop); their sparkles
// are one point cloud. While a power is on: the dash leaves a streaming
// trail of light (one point cloud), the bubble wraps the dinosaur in rising
// soap bubbles (one point cloud). A short confetti burst (one point cloud)
// marks the pickup. Nothing beyond that, and nothing at all past FAR metres.
// Every timed beat of the pickup runs on state.clock, so pause freezes it and
// guests see what the host sees; the idle float uses page time.
//
// The countdown is a small pill at the top centre of the view, only while a
// power is on and the round is live; screen readers hear the power once.
// Reduced motion: no turn, rattle, pop, burst or bubble drift; the trail
// becomes a soft steady glow.
//
// Test hooks (dev builds): window.__gifts.info() reports the presents and
// the power; window.__gifts.force("dash" | "bubble" | null, seconds) fakes a
// power for the effects; window.__gifts.mask(n | null) fakes the opened mask.

const LIST = (GIFTS?.[MAP] ?? []).filter(
  (g) => Number.isFinite(g?.x) && Number.isFinite(g?.z) && (g.power === "dash" || g.power === "bubble"),
);
// Present size (box edge ~2.7 m), float height above the ground.
const SIZE = 1.8,
  LIFT = 0.55,
  // Nothing is drawn when the dinosaur is farther than this from a present.
  FAR = 320,
  SPARKS = 16,
  CONFETTI = 44,
  BURST = 1.0,
  POP = 0.35,
  TRAIL = 48,
  TRAIL_LIFE = 0.5,
  BUBBLES = 26;

// Paper and ribbon per power: teal with gold for the dash, berry red with
// silver for the bubble. Distinct but not a giveaway.
const LOOK = {
  dash: { paper: 0x14a7b8, ribbon: 0xf4c14a, spark: 0xffe39a },
  bubble: { paper: 0xd8285f, ribbon: 0xe8eef6, spark: 0xbfe9ff },
};

// --- the present -----------------------------------------------------------

// part(geometry, paper 0/1, lid 0/1): strips to position+normal+index and
// tags the vertices for the shader.
function part(g, paper, lid) {
  const out = new T.BufferGeometry();
  out.setAttribute("position", g.attributes.position);
  out.setAttribute("normal", g.attributes.normal);
  out.setIndex(g.index);
  const n = g.attributes.position.count;
  out.setAttribute("aPaper", new T.Float32BufferAttribute(new Float32Array(n).fill(paper), 1));
  out.setAttribute("aLid", new T.Float32BufferAttribute(new Float32Array(n).fill(lid), 1));
  return out;
}

function buildPresent() {
  const W = 1.5,
    H = 1.22,
    LW = 1.64,
    LH = 0.34,
    RB = 0.28,
    parts = [];
  const box = (w, h, d, x, y, z, paper, lid) => {
    const g = new T.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    parts.push(part(g, paper, lid));
  };
  // Body and lid paper.
  box(W, H, W, 0, H / 2, 0, 1, 0);
  box(LW, LH, LW, 0, H + LH / 2 - 0.04, 0, 1, 1);
  // Ribbon bands round the body and over the lid, a touch proud.
  box(RB, H + 0.01, W + 0.03, 0, H / 2, 0, 0, 0);
  box(W + 0.03, H + 0.01, RB, 0, H / 2, 0, 0, 0);
  box(RB, LH + 0.02, LW + 0.03, 0, H + LH / 2 - 0.04, 0, 0, 1);
  box(LW + 0.03, LH + 0.02, RB, 0, H + LH / 2 - 0.04, 0, 0, 1);
  // The bow: two plump loops leaning out, a knot, two notched tails.
  const top = H + LH - 0.04;
  for (const s of [-1, 1]) {
    const loop = new T.TorusGeometry(0.3, 0.085, 8, 22);
    loop.scale(1, 0.8, 1.35);
    loop.rotateY(Math.PI / 2);
    loop.rotateZ(s * 0.62);
    loop.translate(s * 0.27, top + 0.24, 0);
    parts.push(part(loop, 0, 1));
    const tail = new T.BoxGeometry(0.2, 0.035, 0.62);
    tail.translate(0, 0, 0.31);
    tail.rotateX(-0.28);
    tail.rotateY(s * 0.55 + Math.PI * 0.12);
    tail.translate(0, top + 0.03, 0);
    parts.push(part(tail, 0, 1));
  }
  const knot = new T.SphereGeometry(0.16, 12, 8);
  knot.scale(1.1, 0.85, 1);
  knot.translate(0, top + 0.12, 0);
  parts.push(part(knot, 0, 1));
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  g.scale(SIZE, SIZE, SIZE);
  g.computeBoundingSphere();
  return g;
}

function presentMaterial(uni) {
  const m = new T.MeshStandardMaterial({ roughness: 0.62, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uni.time;
    shader.uniforms.uMotion = uni.motion;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute float aPaper;
attribute float aLid;
attribute vec4 aGift; // phase, ribbon rgb
attribute vec3 aPaperColor;
uniform float uTime;
uniform float uMotion;
varying vec3 vGp;
varying vec3 vGn;
varying float vPaper;
varying vec3 vTint;`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>
float gT = uTime + aGift.x;
float gCyc = mod(gT, 3.4);
// A rattle every few seconds: the lid hops twice, the box rocks.
float gHop = gCyc < 0.55 ? abs(sin(gCyc * 11.42)) * 0.24 * (1.0 - gCyc / 0.55) : 0.0;
float gRock = gCyc < 0.7 ? sin(gCyc * 26.0) * 0.07 * (1.0 - gCyc / 0.7) : 0.0;
gHop *= uMotion; gRock *= uMotion;
float gSpin = gT * 0.55 * uMotion + aGift.x * 2.0;
mat2 gR = mat2(cos(gRock), sin(gRock), -sin(gRock), cos(gRock));
mat2 gS = mat2(cos(gSpin), -sin(gSpin), sin(gSpin), cos(gSpin));
vGn = objectNormal;
objectNormal.xy = gR * objectNormal.xy;
objectNormal.xz = gS * objectNormal.xz;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vGp = transformed;
vPaper = aPaper;
transformed.y += aLid * gHop * ${SIZE.toFixed(2)};
transformed.xy = gR * transformed.xy;
transformed.xz = gS * transformed.xz;
transformed.y += ${LIFT.toFixed(2)} + 0.2 * sin(gT * 1.6) * uMotion;`,
      )
      .replace(
        "#include <color_vertex>",
        `#include <color_vertex>
vTint = mix(aGift.yzw, aPaperColor, aPaper);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vGp;
varying vec3 vGn;
varying float vPaper;
varying vec3 vTint;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
diffuseColor.rgb = vTint;
if (vPaper > 0.5) {
  // Wrapping paper: offset rows of cream polka dots, a faint diagonal sheen.
  vec3 an = abs(vGn);
  vec2 puv = (an.x > 0.5 ? vGp.zy : an.y > 0.5 ? vGp.xz : vGp.xy) * ${(2.2 / SIZE).toFixed(3)};
  puv.x += 0.5 * step(0.5, fract(puv.y * 0.5));
  float gDot = 1.0 - smoothstep(0.15, 0.2, length(fract(puv) - 0.5));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.95, 0.82), gDot * 0.85);
  diffuseColor.rgb *= 0.92 + 0.08 * sin((vGp.x + vGp.y + vGp.z) * 3.0);
}`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
roughnessFactor = mix(0.3, 0.68, vPaper);`,
      )
      .replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>
metalnessFactor = mix(0.55, 0.0, vPaper);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        // A little self-glow so the present reads at dusk and at night.
        `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * mix(0.22, 0.14, vPaper);`,
      );
  };
  m.customProgramCacheKey = () => "mystery-gift-1";
  return m;
}

// --- point sprites -----------------------------------------------------------

function canvasTexture(draw) {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  draw(c.getContext("2d"));
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}
// A four-pointed glint with a soft core.
const glintTexture = () =>
  canvasTexture((g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(255,255,255,1)");
    r.addColorStop(0.18, "rgba(255,255,255,0.75)");
    r.addColorStop(0.5, "rgba(255,255,255,0.12)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = "rgba(255,255,255,0.9)";
    for (const [w, h] of [
      [3, 60],
      [60, 3],
    ]) {
      g.beginPath();
      g.ellipse(32, 32, w / 2, h / 2, 0, 0, Math.PI * 2);
      g.fill();
    }
  });
// A soap bubble: clear middle, bright rim, a highlight.
const bubbleTexture = () =>
  canvasTexture((g) => {
    const r = g.createRadialGradient(32, 32, 14, 32, 32, 31);
    r.addColorStop(0, "rgba(255,255,255,0.04)");
    r.addColorStop(0.72, "rgba(255,255,255,0.22)");
    r.addColorStop(0.92, "rgba(255,255,255,0.95)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = "rgba(255,255,255,0.95)";
    g.beginPath();
    g.ellipse(22, 20, 6, 3.5, -0.7, 0, Math.PI * 2);
    g.fill();
  });
// Confetti: a small square chip (the burst spins nothing; it tumbles in size).
const chipTexture = () =>
  canvasTexture((g) => {
    g.fillStyle = "#fff";
    g.fillRect(18, 22, 28, 20);
  });

// Points with a per-point size (aSize scales the material size; 0 hides).
function points(n, map, size, additive) {
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.BufferAttribute(new Float32Array(n * 3), 3).setUsage(T.DynamicDrawUsage));
  geo.setAttribute("color", new T.BufferAttribute(new Float32Array(n * 3).fill(1), 3).setUsage(T.DynamicDrawUsage));
  geo.setAttribute("aSize", new T.BufferAttribute(new Float32Array(n), 1).setUsage(T.DynamicDrawUsage));
  const mat = new T.PointsMaterial({
    size,
    map,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    sizeAttenuation: true,
    blending: additive ? T.AdditiveBlending : T.NormalBlending,
    toneMapped: false,
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aSize;")
      .replace("gl_PointSize = size;", "gl_PointSize = size * aSize;");
  };
  mat.customProgramCacheKey = () => "gift-points-1";
  const p = new T.Points(geo, mat);
  p.frustumCulled = false;
  p.visible = false;
  return p;
}

// --- the countdown pill --------------------------------------------------------

function makePill() {
  if (typeof document === "undefined") return null;
  const host = document.getElementById("view") ?? document.body;
  const el = document.createElement("div");
  el.className = "gift-pill";
  el.setAttribute("aria-hidden", "true");
  Object.assign(el.style, {
    position: host === document.body ? "fixed" : "absolute",
    top: "calc(env(safe-area-inset-top, 0px) + 14px)",
    left: "50%",
    transform: "translateX(-50%)",
    zIndex: "3",
    display: "none",
    alignItems: "center",
    gap: "6px",
    padding: "3px 10px 3px 6px",
    borderRadius: "999px",
    font: "700 12px/1.2 ui-monospace, monospace",
    letterSpacing: "0.6px",
    color: "#fff",
    background: "#19201ce6",
    boxShadow: "0 1px 4px #0008",
    pointerEvents: "none",
    whiteSpace: "nowrap",
    maxWidth: "46vw",
    overflow: "hidden",
  });
  const icon = document.createElement("span");
  Object.assign(icon.style, {
    width: "14px",
    height: "14px",
    borderRadius: "3px",
    flex: "none",
    position: "relative",
  });
  // A tiny wrapped box: paper square with a ribbon cross.
  const ribbon = document.createElement("span");
  Object.assign(ribbon.style, {
    position: "absolute",
    inset: "0",
    borderRadius: "3px",
  });
  icon.appendChild(ribbon);
  const text = document.createElement("span");
  const bar = document.createElement("span");
  Object.assign(bar.style, {
    position: "absolute",
    left: "0",
    bottom: "0",
    height: "2px",
    width: "100%",
    transformOrigin: "left",
  });
  el.append(icon, text, bar);
  // Screen readers hear the power once, not every second.
  const say = document.createElement("div");
  say.setAttribute("role", "status");
  say.setAttribute("aria-live", "polite");
  Object.assign(say.style, {
    position: "absolute",
    width: "1px",
    height: "1px",
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
  });
  host.append(el, say);
  return { el, icon, ribbon, text, bar, say, power: "", secs: -1 };
}

const hex = (c) => "#" + new T.Color(c).getHexString();

// --- the lane ----------------------------------------------------------------

export function createGifts(scene, dino, terrainAt) {
  if (!scene || !dino) return null;
  const reduced = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  const uni = { time: { value: 0 }, motion: { value: 1 } };
  const n = LIST.length;
  let mesh = null,
    sparks = null,
    confetti = null,
    trail = null,
    bubbles = null,
    pill = null,
    lastNow = 0,
    lastClock = 0,
    lastMask = -1,
    groundT = -1,
    forcedPower = null,
    forcedUntil = 0,
    forcedMask = null;
  const gy = new Float32Array(n),
    near = new Uint8Array(n),
    opened = new Uint8Array(n),
    popAt = new Float32Array(n).fill(-1),
    burst = { at: -1, x: 0, y: 0, z: 0 },
    m4 = new T.Matrix4(),
    q = new T.Quaternion(),
    v = new T.Vector3(),
    s = new T.Vector3(),
    col = new T.Color();

  // Fixed per-sparkle and per-chip randomness (deterministic).
  const rnd = (i) => {
    const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };

  // Trail ring buffer: x, y, z, birth time; and a per-point colour.
  const tr = new Float32Array(TRAIL * 4).fill(-99);
  let trHead = 0,
    trLastX = NaN,
    trLastZ = NaN;

  function build() {
    if (n) {
      const geo = buildPresent();
      const phase = new Float32Array(n * 4),
        paper = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const look = LOOK[LIST[i].power];
        col.set(look.ribbon);
        phase.set([i * 1.7 + 0.4, col.r, col.g, col.b], i * 4);
        col.set(look.paper);
        paper.set([col.r, col.g, col.b], i * 3);
      }
      geo.setAttribute("aGift", new T.InstancedBufferAttribute(phase, 4));
      geo.setAttribute("aPaperColor", new T.InstancedBufferAttribute(paper, 3));
      mesh = new T.InstancedMesh(geo, presentMaterial(uni), n);
      mesh.name = "mystery-gifts";
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      for (let i = 0; i < n; i++) placeAt(i, 1);
      mesh.computeBoundingSphere?.();
      if (mesh.boundingSphere) mesh.boundingSphere.radius += 3 * SIZE;
      scene.add(mesh);

      sparks = points(n * SPARKS, glintTexture(), 0.9, true);
      sparks.name = "mystery-gift-sparks";
      const c = sparks.geometry.attributes.color.array;
      for (let i = 0; i < n; i++) {
        const look = LOOK[LIST[i].power];
        for (let j = 0; j < SPARKS; j++) {
          col.set(j % 3 ? look.spark : 0xffffff);
          c.set([col.r, col.g, col.b], (i * SPARKS + j) * 3);
        }
      }
      sparks.geometry.attributes.color.needsUpdate = true;
      scene.add(sparks);

      confetti = points(CONFETTI, chipTexture(), 0.55, false);
      confetti.name = "mystery-gift-confetti";
      scene.add(confetti);
    }
    trail = points(TRAIL, glintTexture(), 1.6, true);
    trail.name = "gift-dash-trail";
    scene.add(trail);
    bubbles = points(BUBBLES, bubbleTexture(), 1.5, true);
    bubbles.name = "gift-bubbles";
    const bc = bubbles.geometry.attributes.color.array;
    for (let i = 0; i < BUBBLES; i++) {
      col.setHSL(rnd(i + 50), 0.7, 0.8);
      bc.set([col.r, col.g, col.b], i * 3);
    }
    bubbles.geometry.attributes.color.needsUpdate = true;
    scene.add(bubbles);
    pill = makePill();
  }

  function sampleGround() {
    const f = dino.userData?.groundAt;
    for (let i = 0; i < n; i++) {
      const h = typeof f === "function" ? f(LIST[i].x, LIST[i].z) : 0,
        t = typeof terrainAt === "function" ? terrainAt(LIST[i].x, LIST[i].z) : 0;
      gy[i] = (Number.isFinite(h) ? h : 0) + (Number.isFinite(t) ? t : 0);
    }
  }

  // k: scale (0 hides the instance).
  function placeAt(i, k) {
    v.set(LIST[i].x, gy[i], LIST[i].z);
    s.setScalar(Math.max(1e-4, k));
    mesh.setMatrixAt(i, m4.compose(v, q.identity(), s));
    mesh.instanceMatrix.needsUpdate = true;
  }

  const live = () => typeof document === "undefined" || document.body?.classList.contains("playing");

  function updateSparks(now, still) {
    const p = sparks.geometry.attributes.position.array,
      z = sparks.geometry.attributes.aSize.array;
    let any = false;
    for (let i = 0; i < n; i++) {
      const show = near[i] && !opened[i];
      any ||= show;
      const g = LIST[i],
        base = gy[i] + LIFT + 1.1 * SIZE;
      for (let j = 0; j < SPARKS; j++) {
        const k = i * SPARKS + j,
          a = rnd(k) * 6.283 + (still ? 0 : now * (0.3 + 0.25 * rnd(k + 9))),
          life = still ? 0.5 : (rnd(k + 3) + now * (0.35 + 0.15 * rnd(k + 7))) % 1,
          r = (1.4 + 1.3 * rnd(k + 5)) * SIZE * (1 - 0.3 * life);
        p[k * 3] = g.x + Math.cos(a) * r;
        p[k * 3 + 1] = base + (life - 0.45) * 3.6 * SIZE;
        p[k * 3 + 2] = g.z + Math.sin(a) * r;
        // Twinkle: grow in, flash, shrink out.
        z[k] = show ? Math.sin(Math.PI * life) * (0.7 + 0.6 * Math.abs(Math.sin(now * 5 + k))) : 0;
      }
    }
    sparks.visible = any;
    if (any) {
      sparks.geometry.attributes.position.needsUpdate = true;
      sparks.geometry.attributes.aSize.needsUpdate = true;
    }
  }

  function startBurst(i, clock) {
    burst.at = clock;
    burst.x = LIST[i].x;
    burst.y = gy[i] + LIFT + 1.0 * SIZE;
    burst.z = LIST[i].z;
    const c = confetti.geometry.attributes.color.array,
      look = LOOK[LIST[i].power];
    for (let j = 0; j < CONFETTI; j++) {
      col.set(j % 4 === 0 ? look.ribbon : j % 4 === 1 ? look.paper : 0xffffff);
      if (j % 4 > 1) col.setHSL(rnd(j + 20), 0.85, 0.6);
      c.set([col.r, col.g, col.b], j * 3);
    }
    confetti.geometry.attributes.color.needsUpdate = true;
  }

  function updateBurst(clock) {
    const b = clock - burst.at;
    if (burst.at < 0 || b < 0 || b > BURST) {
      confetti.visible = false;
      return;
    }
    confetti.visible = true;
    const p = confetti.geometry.attributes.position.array,
      z = confetti.geometry.attributes.aSize.array;
    for (let j = 0; j < CONFETTI; j++) {
      const a = rnd(j) * 6.283,
        up = 7 + 7 * rnd(j + 1),
        out = 3 + 6 * rnd(j + 2),
        // Air drag on the spread, gravity on the rise.
        sp = (out * (1 - Math.exp(-3 * b))) / 3;
      p[j * 3] = burst.x + Math.cos(a) * sp * SIZE;
      p[j * 3 + 1] = burst.y + up * b - 6 * b * b;
      p[j * 3 + 2] = burst.z + Math.sin(a) * sp * SIZE;
      // Tumble: the chip flickers as it turns.
      z[j] = (1 - b / BURST) * (0.55 + 0.45 * Math.abs(Math.sin(b * 14 + j)));
    }
    confetti.geometry.attributes.position.needsUpdate = true;
    confetti.geometry.attributes.aSize.needsUpdate = true;
  }

  function updateTrail(now, on, still) {
    const ds = dino.scale?.x || 1,
      x = dino.position.x,
      y = dino.position.y,
      z = dino.position.z,
      yaw = dino.rotation.y;
    if (on) {
      // Emit as the dinosaur moves: streaks off the flanks and the tail.
      if (!Number.isFinite(trLastX)) (trLastX = x), (trLastZ = z);
      const moved = Math.hypot(x - trLastX, z - trLastZ);
      // A teleport or respawn is not a streak.
      if (moved > 30) (trLastX = x), (trLastZ = z);
      else if (moved > 0.35) {
        const emit = Math.min(4, 1 + Math.floor(moved / 0.6));
        for (let e = 0; e < emit; e++) {
          const k = trHead,
            side = (rnd(k * 3 + now) - 0.5) * 2.6 * ds,
            back = (-0.5 - 2.2 * rnd(k * 5 + now)) * ds,
            up = (1.2 + 3.4 * rnd(k * 7 + now)) * ds;
          tr[k * 4] = x + Math.cos(yaw) * side + Math.sin(yaw) * back;
          tr[k * 4 + 1] = y + up;
          tr[k * 4 + 2] = z - Math.sin(yaw) * side + Math.cos(yaw) * back;
          tr[k * 4 + 3] = now;
          trHead = (trHead + 1) % TRAIL;
        }
        trLastX = x;
        trLastZ = z;
      }
    } else trLastX = trLastZ = NaN;
    const p = trail.geometry.attributes.position.array,
      sz = trail.geometry.attributes.aSize.array,
      c = trail.geometry.attributes.color.array;
    let any = false;
    for (let k = 0; k < TRAIL; k++) {
      const age = (now - tr[k * 4 + 3]) / TRAIL_LIFE;
      const alive = age >= 0 && age < 1;
      any ||= alive;
      p[k * 3] = tr[k * 4];
      p[k * 3 + 1] = tr[k * 4 + 1];
      p[k * 3 + 2] = tr[k * 4 + 2];
      sz[k] = alive ? (1 - age) * (1 - age) * ds : 0;
      // White hot when fresh, cooling to teal.
      col.setRGB(0.2 + 0.8 * (1 - age), 0.85 + 0.15 * (1 - age), 1);
      c.set([col.r, col.g, col.b], k * 3);
    }
    trail.visible = any;
    if (any) {
      trail.geometry.attributes.position.needsUpdate = true;
      trail.geometry.attributes.aSize.needsUpdate = true;
      trail.geometry.attributes.color.needsUpdate = true;
    }
  }

  function updateBubbles(now, on, left, still) {
    if (!on) {
      bubbles.visible = false;
      return;
    }
    bubbles.visible = true;
    const ds = dino.scale?.x || 1,
      x = dino.position.x,
      y = dino.position.y,
      z = dino.position.z,
      fade = Math.min(1, left / 1.2) * Math.min(1, (GIFT_SECONDS - left) / 0.4 + 0.1),
      p = bubbles.geometry.attributes.position.array,
      sz = bubbles.geometry.attributes.aSize.array;
    for (let i = 0; i < BUBBLES; i++) {
      const life = still ? rnd(i + 2) : (rnd(i + 2) + now * (0.22 + 0.12 * rnd(i + 4))) % 1,
        a = rnd(i) * 6.283 + (still ? 0 : now * (0.5 + 0.4 * rnd(i + 6)) * (i % 2 ? 1 : -1)),
        r = (3.0 + 2.6 * rnd(i + 8) + Math.sin(now * 2 + i) * (still ? 0 : 0.3)) * ds;
      p[i * 3] = x + Math.cos(a) * r;
      p[i * 3 + 1] = y + (0.4 + life * 7.5) * ds;
      p[i * 3 + 2] = z + Math.sin(a) * r;
      // Swell as they rise, then pop at the top.
      const pop = life > 0.9 ? 1 - (life - 0.9) / 0.1 : 1;
      sz[i] = fade * (0.6 + 0.9 * rnd(i + 10)) * (0.6 + 0.6 * life) * pop * ds;
    }
    bubbles.geometry.attributes.position.needsUpdate = true;
    bubbles.geometry.attributes.aSize.needsUpdate = true;
  }

  function updatePill(power, left) {
    if (!pill) return;
    const show = !!power && left > 0;
    if (!show) {
      if (pill.el.style.display !== "none") pill.el.style.display = "none";
      if (pill.power) {
        pill.power = "";
        pill.say.textContent = "";
      }
      return;
    }
    const secs = Math.ceil(left);
    if (power !== pill.power) {
      pill.power = power;
      pill.secs = -1;
      const look = LOOK[power];
      pill.icon.style.background = hex(look.paper);
      pill.ribbon.style.background = `linear-gradient(90deg, transparent 40%, ${hex(look.ribbon)} 40% 60%, transparent 60%), linear-gradient(0deg, transparent 40%, ${hex(look.ribbon)} 40% 60%, transparent 60%)`;
      pill.bar.style.background = hex(look.ribbon);
      pill.say.textContent = t(power === "dash" ? "gifts.gotDash" : "gifts.gotBubble", { time: GIFT_SECONDS });
    }
    if (secs !== pill.secs) {
      pill.secs = secs;
      pill.text.textContent = t("gifts.pill", { power: t("gifts." + power), time: secs });
    }
    pill.bar.style.transform = `scaleX(${Math.max(0, Math.min(1, left / GIFT_SECONDS)).toFixed(3)})`;
    if (pill.el.style.display !== "flex") pill.el.style.display = "flex";
  }

  function update(state, now) {
    if (!mesh && !trail) build();
    const still = !!reduced?.matches;
    uni.motion.value = still ? 0 : 1;
    uni.time.value = now;
    const clock = Number.isFinite(state?.clock) ? state.clock : lastClock;
    // Re-read the ground now and then (terrain modules may land late).
    if (n && (groundT < 0 || now - groundT > 1.5)) {
      groundT = now;
      sampleGround();
      for (let i = 0; i < n; i++) if (!opened[i] && popAt[i] < 0) placeAt(i, 1);
    }

    // Presents: hide opened ones; a fresh pickup pops and bursts.
    const mask = forcedMask ?? (state?.giftMask | 0);
    if (n && mask !== lastMask) {
      for (let i = 0; i < n; i++) {
        const was = opened[i],
          is = (mask >> i) & 1;
        if (is === was) continue;
        opened[i] = is;
        if (!is) {
          // Reset: back it comes.
          popAt[i] = -1;
          placeAt(i, 1);
        } else {
          // Seen live (not a late join or a round restore): pop and burst.
          const fresh = (state?.giftUntil ?? 0) - clock > GIFT_SECONDS - 0.6 && lastMask >= 0;
          if (fresh && !still) {
            popAt[i] = clock;
            startBurst(i, clock);
          } else {
            popAt[i] = -1;
            placeAt(i, 0);
          }
        }
      }
      if (!mask) burst.at = -1;
      lastMask = mask;
    }
    if (n) {
      let anyNear = false;
      for (let i = 0; i < n; i++) {
        near[i] = Math.hypot(LIST[i].x - dino.position.x, LIST[i].z - dino.position.z) < FAR ? 1 : 0;
        if (near[i] && !opened[i]) anyNear = true;
        if (popAt[i] >= 0) {
          anyNear = true;
          const p = (clock - popAt[i]) / POP;
          if (p >= 1 || p < 0) {
            popAt[i] = -1;
            placeAt(i, 0);
          } else placeAt(i, p < 0.4 ? 1 + 0.9 * (p / 0.4) : 1.9 * (1 - (p - 0.4) / 0.6) ** 2);
        }
      }
      mesh.visible = anyNear;
      updateSparks(now, still);
      updateBurst(clock);
    }

    // The power.
    let power = state?.giftPower,
      until = state?.giftUntil ?? 0;
    if (forcedPower) {
      power = forcedPower;
      until = forcedUntil;
    }
    const left = power === "dash" || power === "bubble" ? Math.max(0, until - clock) : 0,
      on = left > 0 && live();
    updateTrail(now, on && power === "dash", still);
    updateBubbles(now, on && power === "bubble", left, still);
    updatePill(on ? power : "", left);
    lastNow = now;
    lastClock = clock;
  }

  if (import.meta.env?.DEV && typeof window !== "undefined")
    window.__gifts = {
      info: () => ({
        map: MAP,
        presents: LIST.map((g, i) => ({ ...g, opened: !!opened[i], y: +gy[i].toFixed(2), near: !!near[i] })),
        mask: lastMask,
        clock: lastClock,
        power: pill?.power ?? "",
        trail: !!trail?.visible,
        bubbles: !!bubbles?.visible,
        pill: pill ? pill.el.style.display === "flex" : false,
      }),
      force: (power = "dash", seconds = GIFT_SECONDS) => {
        forcedPower = power === "dash" || power === "bubble" ? power : null;
        forcedUntil = lastClock + seconds;
      },
      mask: (m = null) => {
        forcedMask = m === null ? null : m | 0;
      },
    };
  return update;
}
