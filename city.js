import * as T from "three";
import { pageMap } from "./site-url.js"; // LANG-URL: ?map=, London by default
import yerevanData from "./map-data.json";
import londonData from "./london-map.json";
import parisData from "./paris-map.json";
import { tidyLondonMap, parkHeight } from "./london-city.js";
import { tidyParisMap } from "./paris-city.js";
import { dubaiMap, groundAt as dubaiGround, SPAWN as DUBAI_SPAWN } from "./dubai-layout.js";
import { prepare, contains, closest } from "./footprint.js";
import { installRadialHaze, shadeCity, shadeGround } from "./shading.js";

// The round is played inside this circle; the fog closes just beyond it.
// GAMER-1 G6: 230 m (was 165). PLAYER-17 MAP: 450 m, with the map extract
// (tools/osm_from_api.py, tools/build_map.py) drawn to 500 m, so the circle
// takes in both parks (Shahumyan garden SW, the khachkar park E) and some
// 360 buildings with the streets between them.
// DC43 WORLD: Downtown Dubai is drawn to a 300 m round.
export const DUBAI = pageMap() === "dubai";
export const PLAY_RADIUS = DUBAI ? 300 : 450;
// LONDON29 WORLD: ?map=london swaps the OSM extract for the warped
// Westminster one (tools/london_map.py) and keeps the same machinery, so
// London blocks crack, fall and draw in the one batch like Yerevan's.
export const LONDON = pageMap() === "london";
// PARIS DC35 WORLD: ?map=paris swaps in the rotated, compressed Paris
// extract (tools/paris_map.py: Trocadero to the Eiffel Tower along +x, the
// Seine straightened to x 60..150) and its Haussmann blocks.
export const PARIS = pageMap() === "paris";
// DC32 PARKS: London's map is tidied once before anything reads it (the
// gardens london-city.js redraws, duplicate lawns, the Queen's Walk kept
// free of carriageway), and Jubilee Gardens' mounds lift the feet.
const data = DUBAI ? dubaiMap : LONDON ? tidyLondonMap(londonData) : PARIS ? tidyParisMap(parisData) : yerevanData;
// The radial haze round the middle (installRadialHaze), also read by the
// haze LOD in buildCity.
const HAZE_NEAR = PLAY_RADIUS + 20,
  HAZE_FAR = PLAY_RADIUS + 75;
// Medium relief (tier 1) stays within the old round, so the larger circle
// costs no more indices: fronts past it keep the atlas.
const DETAIL_RADIUS = 175;
// Fronts closer than this to the middle of the square, and facing it, get
// the full carved facade (tier 2 in buildingGeometry).
const NEAR_FRONT = 135;
// Phones (a coarse pointer) get a lighter city: full relief only on the
// landmark fronts round the square, medium relief on other fronts close to
// the middle that face it, the atlas elsewhere, and a plain block per
// building in the shadow pass instead of the carved one.
const PHONE = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
const PHONE_MEDIUM = 100;
// The singing fountains run from spring to autumn. The game is set in
// December, when the jets are off and the basins are drained to their stone
// floor (reference D7; dry in the Dec 2018 and Dec 2023 photos, no December
// 2026 photo shows them). true brings back the water and the summer show.
const FOUNTAINS_RUN = false;

// PARIS DC41 STYLE: Paris has no tuff arcade, clock or loggia, so those
// three strips carry a second Haussmann bay, the shop sign sheet and the
// dormer mansard instead; the atlas keeps its width (phones cap at 4096).
const STRIP = 256,
  STRIPS = PARIS
    ? ["upper", "upper2", "shop", "modern", "plain", "signs", "column", "roof", "mansard", "frieze", "dressed"]
    : ["upper", "arcade", "shop", "modern", "plain", "clock", "column", "roof", "loggia", "frieze", "dressed"],
  GUTTER = 3;
// PARIS DC41 STYLE: canvas boxes of the Haussmann glass. PARIS_PANE is the
// French window's glass above its painted guard rail (the tier 1 and 2
// glass quads sample it), PARIS_SHOP the display glass under the awning.
const PARIS_PANE = [84, 52, 172, 180],
  PARIS_SHOP = [20, 140, 236, 240];

// ---------------------------------------------------------------------------
// Photographic detail. The facade atlas sets the layout (windows, arches,
// columns); a world-tiled photo of real stone adds the grain, joints and
// relief on top, in the same draw. Photos are CC0 from Poly Haven, resized
// and packed by hand into public/materials (see CREDITS.txt):
//   tuff-*     https://polyhaven.com/a/medieval_blocks_03  (rough ashlar, 2 m)
//   granite-*  https://polyhaven.com/a/granite_tile_04     (granite slabs, 2 m)
//   asphalt-nr https://polyhaven.com/a/asphalt_04          (road, 4 m)
// *-albedo is colour balanced so its mean is linear 0.5 (multiply by 2 to
// modulate). *-nr packs the OpenGL normal in red and green and the roughness
// in blue, so each surface costs two texture reads.
// ---------------------------------------------------------------------------
const photos = new T.TextureLoader();
const detailOn = { value: 0 };
let detailPending = 0;
function photo(name, srgb, anisotropy) {
  detailPending++;
  const texture = photos.load(`/materials/${name}.webp`, () => {
    // Detail stays off until every photo is in, so nothing renders black.
    if (--detailPending === 0) detailOn.value = 1;
  });
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

// World position and normal varyings. shadeCity and shadeGround already add
// them; this only fills in if they ever stop doing so.
function ensureWorld(shader) {
  if (shader.fragmentShader.includes("vCityWorld")) return;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vCityWorld;\nvarying vec3 vCityNormal;")
    .replace(
      "#include <project_vertex>",
      `#include <project_vertex>
  vec4 detailWorld = vec4(transformed, 1.0);
  vec3 detailNormal = objectNormal;
#ifdef USE_BATCHING
  detailWorld = batchingMatrix * detailWorld;
  detailNormal = mat3(batchingMatrix) * detailNormal;
#endif
#ifdef USE_INSTANCING
  detailWorld = instanceMatrix * detailWorld;
  detailNormal = mat3(instanceMatrix) * detailNormal;
#endif
  vCityWorld = (modelMatrix * detailWorld).xyz;
  vCityNormal = normalize(mat3(modelMatrix) * detailNormal);`,
    );
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <common>",
    "#include <common>\nvarying vec3 vCityWorld;\nvarying vec3 vCityNormal;",
  );
}

// Adds photo detail to a material that may already have an onBeforeCompile
// (shadeCity, shadeGround): the previous hook runs first and the cache key is
// extended. Options:
//   albedo, surface  textures (surface = packed normal + roughness)
//   tile             metres covered by one repeat of the photo
//   near, far        albedo modulation strength close up and at `fade[1]`
//   bump             detail normal strength; it fades out completely
//   rough            how far roughness moves toward the photo's
//   fade             [start, end] metres from the camera
//   walls            planar mapping by face direction, and masks for glass,
//                    sheet-metal roofs, modern panels and flat roofs
function addDetail(material, key, o) {
  const previous = material.onBeforeCompile,
    previousKey = material.customProgramCacheKey;
  const uniforms = {
    detailAlbedo: { value: o.albedo },
    detailSurface: { value: o.surface },
    detailShape: { value: new T.Vector4(o.tile, o.near, o.far, o.bump) },
    detailFade: { value: new T.Vector3(o.fade[0], o.fade[1], o.rough) },
    detailOn,
  };
  material.userData.detail = uniforms;
  // Wall mapping: tops and soffits use the ground plane, upright faces run
  // the photo along the wall with v up. The strip index comes from the atlas u.
  const walls = o.walls
    ? /* glsl */ `
    if (abs(dn.y) < 0.7) {
      vec2 h = normalize(dn.xz + vec2(1e-5, 0.0));
      dT = vec3(h.y, 0.0, -h.x);
      dB = vec3(0.0, 1.0, 0.0);
      duv = vec2(dot(dw.xz, dT.xz), dw.y);
    }
    float strip = floor(vMapUv.x * ${STRIPS.length.toFixed(1)});
    dMask *= 1.0 - smoothstep(0.12, 0.3, texture2D(roughnessMap, vRoughnessMapUv).b);
    dMask *= strip == ${STRIPS.indexOf("roof").toFixed(1)} || strip == ${STRIPS.indexOf("clock").toFixed(1)} || strip == ${STRIPS.indexOf("mansard").toFixed(1)} || strip == ${STRIPS.indexOf("signs").toFixed(1)} ? 0.0 : (strip == ${STRIPS.indexOf("modern").toFixed(1)} ? 0.3 : 1.0);
    // Dressed stone (mouldings, voussoirs, sills): a finer, fainter grain
    // instead of the ashlar courses, so the blocks read by their own shape.
    float dressed = strip == ${STRIPS.indexOf("dressed").toFixed(1)} ? 1.0 : 0.0;
    dMask *= 1.0 - 0.5 * dressed;
#ifdef USE_COLOR
    // Flat roofs carry the neutral grey roof tone: give them a finer, grey
    // grit instead of ashlar joints.
    float chroma = max(vColor.r, max(vColor.g, vColor.b)) - min(vColor.r, min(vColor.g, vColor.b));
    roof = dn.y > 0.9 && dw.y > 2.5 && chroma < 0.05 ? 1.0 : 0.0;
#endif
    duv *= 1.0 + 2.3 * roof + 1.8 * dressed;`
    : "";
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    ensureWorld(shader);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
uniform sampler2D detailAlbedo;
uniform sampler2D detailSurface;
uniform vec4 detailShape;
uniform vec3 detailFade;
uniform float detailOn;
vec3 detailDelta = vec3(0.0);
float detailRough = 0.0;
float detailMix = 0.0;`,
      )
      .replace(
        "#include <map_fragment>",
        /* glsl */ `#include <map_fragment>
  {
    vec3 dw = vCityWorld;
    vec3 dn = normalize(vCityNormal);
    // Ground plane: u east, v north, so T x B is up.
    vec3 dT = vec3(1.0, 0.0, 0.0), dB = vec3(0.0, 0.0, -1.0);
    vec2 duv = vec2(dw.x, -dw.z);
    float dMask = detailOn, roof = 0.0;
    ${walls}
    duv /= detailShape.x;
    float dNear = 1.0 - smoothstep(detailFade.x, detailFade.y, distance(dw, cameraPosition));
    vec3 dAlbedo = texture2D(detailAlbedo, duv).rgb * 2.0;
    dAlbedo = mix(dAlbedo, vec3(dot(dAlbedo, vec3(0.3333))), roof);
    float dStrength = mix(detailShape.z, detailShape.y, dNear) * dMask * (1.0 - 0.45 * roof);
    diffuseColor.rgb *= mix(vec3(1.0), dAlbedo, dStrength);
    vec3 dSurface = texture2D(detailSurface, duv).rgb;
    detailMix = dMask * dNear;
    detailDelta = (dT * (dSurface.r * 2.0 - 1.0) + dB * (dSurface.g * 2.0 - 1.0)) * detailShape.w * detailMix;
    detailRough = dSurface.b;
  }`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
  roughnessFactor = mix(roughnessFactor, detailRough, detailFade.z * detailMix);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
  normal = normalize(normal + (viewMatrix * vec4(detailDelta, 0.0)).xyz);`,
      );
  };
  material.customProgramCacheKey = () =>
    (previousKey ? previousKey.call(material) : "") + "|detail-" + key;
  material.needsUpdate = true;
}

// DC14 BREAK: a per-instance clip window for a BatchedMesh. Each instance
// keeps only the fragments whose height in its own geometry (world space
// with the ground at 0, before the instance matrix) lies between `bottom`
// and `top`. The camera cut-away lowers `top` instead of squashing the
// building into a flat roof slab, so a building cut away keeps its stub
// walls in proportion, and demolition.js splits a falling building into a
// standing stub and a falling upper section (a second instance of the same
// geometry) with it. `band` metres under the top are screen-door dithered,
// so the cut edge is soft; `jag` metres of blocky noise make a broken edge.
// One float texture lookup in the vertex shader, one compare per fragment.
// PLAYER-22 FACADE: the clock tower (x, z, half size with a margin, and
// its foot on the roof). The tower stands well behind the facade, deeper
// than a broken section reaches, so a section that takes the front under it
// takes the whole tower above the roof too, stone and lights, instead of
// leaving its back half in the air (see addClip).
const TOWER_CLIP = new T.Vector4(0, 0, -1, 1e4);
function addClip(material, count) {
  const size = Math.max(1, Math.ceil(Math.sqrt(count))),
    data = new Float32Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = -1e4;
    data[i * 4 + 1] = 1e4;
  }
  const texture = new T.DataTexture(data, size, size, T.RGBAFormat, T.FloatType);
  texture.needsUpdate = true;
  // PLAYER-17 BREAK: two cut sections per instance (demolition.js
  // damage()), each (nx, nz, o, yb) and a lateral (uc, hw): fragments with
  // r = o - dot(xz, n) > 0, |dot(xz, t) - uc| < hw (t = (nz, -nx)) and y
  // above yb - 0.35 r are gone, a section broken off the hit side for good.
  // Three texels per instance: section A, section B, laterals (A, B).
  const cutData = new Float32Array(size * size * 12);
  for (let i = 0; i < size * size; i++) {
    cutData[i * 12 + 2] = cutData[i * 12 + 6] = -1e4;
    cutData[i * 12 + 9] = cutData[i * 12 + 11] = 1e4;
  }
  const cutTexture = new T.DataTexture(cutData, size * 3, size, T.RGBAFormat, T.FloatType);
  cutTexture.needsUpdate = true;
  const previous = material.onBeforeCompile,
    previousKey = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    shader.uniforms.clipTexture = { value: texture };
    shader.uniforms.cutTexture = { value: cutTexture };
    shader.uniforms.towerClip = { value: TOWER_CLIP };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
uniform highp sampler2D clipTexture;
uniform highp sampler2D cutTexture;
varying vec4 vClip;
varying vec4 vCutA;
varying vec4 vCutB;
varying vec4 vCutC;
varying vec3 vClipAt;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
  vClip = vec4(-1e4, 1e4, 0.0, 0.0);
  vCutA = vec4(0.0, 0.0, -1e4, 0.0);
  vCutB = vCutA;
  vCutC = vec4(0.0, 1e4, 0.0, 1e4);
  vClipAt = position;
#ifdef USE_BATCHING
  {
    int clipId = int(getIndirectIndex(gl_DrawID));
    int clipSize = textureSize(clipTexture, 0).x;
    vClip = texelFetch(clipTexture, ivec2(clipId % clipSize, clipId / clipSize), 0);
    ivec2 cutAt = ivec2((clipId % clipSize) * 3, clipId / clipSize);
    vCutA = texelFetch(cutTexture, cutAt, 0);
    vCutB = texelFetch(cutTexture, cutAt + ivec2(1, 0), 0);
    vCutC = texelFetch(cutTexture, cutAt + ivec2(2, 0), 0);
  }
#endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform vec4 towerClip;
varying vec4 vClip;
varying vec4 vCutA;
varying vec4 vCutB;
varying vec4 vCutC;
varying vec3 vClipAt;`,
      )
      .replace(
        "#include <clipping_planes_fragment>",
        `#include <clipping_planes_fragment>
  {
    vec2 cell = floor(vClipAt.xz * 0.8);
    float jag = vClip.w * (fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453) - 0.5);
    float top = vClip.y + jag, bottom = vClip.x - jag * 0.5;
    if (vClipAt.y > top || vClipAt.y < bottom) discard;
    if (vClip.z > 0.0) {
      float screen = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if ((top - vClipAt.y) / vClip.z < screen) discard;
    }
    // Broken sections: blocky noise keeps wall ends and floor edges ragged.
    vec3 cc = floor(vClipAt * vec3(0.9, 0.75, 0.9));
    // PLAYER-22: the depth and side edges vary by column, not by height,
    // so no cell is left standing over a removed one (no floating slivers).
    vec3 cw = vec3(cc.x, 0.0, cc.z);
    float n1 = fract(sin(dot(cw, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float n2 = fract(sin(dot(cw, vec3(39.346, 11.135, 83.155))) * 24634.6345);
#ifdef CLIP_LOOSE
    // Light strings go wherever the stone behind them could: never left
    // glowing over a broken edge.
    n1 = 0.0;
    n2 = 0.0;
#endif
    float ra = vCutA.z - dot(vClipAt.xz, vCutA.xy);
    float rb = vCutB.z - dot(vClipAt.xz, vCutB.xy);
    float ua = abs(dot(vClipAt.xz, vec2(vCutA.y, -vCutA.x)) - vCutC.x);
    float ub = abs(dot(vClipAt.xz, vec2(vCutB.y, -vCutB.x)) - vCutC.z);
    if ((ra > 1.1 * n1 && ua < vCutC.y - 1.1 * n2 && vClipAt.y > vCutA.w - 0.35 * ra + 0.9 * n2) ||
        (rb > 1.1 * n1 && ub < vCutC.w - 1.1 * n2 && vClipAt.y > vCutB.w - 0.35 * rb + 0.9 * n2)) discard;
    // The clock tower goes whole with a section whose span covers it.
    if (towerClip.z > 0.0 && vClipAt.y > towerClip.w &&
        all(lessThan(abs(vClipAt.xz - towerClip.xy), vec2(towerClip.z)))) {
      float ta = abs(dot(towerClip.xy, vec2(vCutA.y, -vCutA.x)) - vCutC.x);
      float tb = abs(dot(towerClip.xy, vec2(vCutB.y, -vCutB.x)) - vCutC.z);
      if ((vCutA.z > -1e3 && ta < vCutC.y + towerClip.z) || (vCutB.z > -1e3 && tb < vCutC.w + towerClip.z)) discard;
    }
  }`,
      );
  };
  material.customProgramCacheKey = () =>
    (previousKey ? previousKey.call(material) : "") + "|clip|cut";
  material.needsUpdate = true;
  // bottom, top in metres of the instance's geometry; null = no clip.
  const set = (id, bottom = -1e4, top = 1e4, band = 0, jag = 0) => {
    const o = id * 4;
    if (data[o] === bottom && data[o + 1] === top && data[o + 2] === band && data[o + 3] === jag) return;
    data[o] = bottom;
    data[o + 1] = top;
    data[o + 2] = band;
    data[o + 3] = jag;
    texture.needsUpdate = true;
  };
  // Cut k (0 or 1) of instance id; no plane = whole again.
  set.cut = (id, k, nx = 0, nz = 0, o = -1e4, yb = 0, uc = 0, hw = 1e4) => {
    const at = ((id % size) * 3 + Math.floor(id / size) * size * 3) * 4;
    cutData[at + k * 4] = nx;
    cutData[at + k * 4 + 1] = nz;
    cutData[at + k * 4 + 2] = o;
    cutData[at + k * 4 + 3] = yb;
    cutData[at + 8 + k * 2] = uc;
    cutData[at + 9 + k * 2] = hw;
    cutTexture.needsUpdate = true;
  };
  return set;
}

// One facade tile per strip. Tiles repeat upward floor by floor, so a wall
// needs one quad per bay instead of one per window.
function facadeAtlas(anisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = STRIP * STRIPS.length;
  canvas.height = STRIP;
  const c = canvas.getContext("2d");
  let seed = 4721;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // Ashlar tuff. The blocks, joints and pitting come from the world-tiled
  // photo (addDetail), so the atlas only lays a pale, softly mottled ground
  // whose average stays near white: the per-building tint sets the colour.
  function stone(x) {
    c.fillStyle = "#f0e5db";
    c.fillRect(x, 0, STRIP, STRIP);
    for (let k = 0; k < 14; k++) {
      const r = 20 + random() * 50;
      c.fillStyle = random() < 0.5 ? "rgba(255,246,236,0.18)" : "rgba(214,196,184,0.14)";
      c.beginPath();
      c.ellipse(x + random() * STRIP, random() * STRIP, r, r * 0.6, 0, 0, Math.PI * 2);
      c.fill();
    }
  }
  // A window opening with depth: the reveals are painted as if lit from
  // above (dark head, mid jambs, bright sill), so the derived normal map
  // bevels the opening instead of stepping straight to the glass.
  function reveal(x, y, w, h, depth) {
    c.fillStyle = "#8a7d72";
    c.fillRect(x, y, w, depth);
    const left = c.createLinearGradient(x, 0, x + depth, 0);
    left.addColorStop(0, "#a39587");
    left.addColorStop(1, "#7f7368");
    c.fillStyle = left;
    c.fillRect(x, y + depth, depth, h - depth);
    const right = c.createLinearGradient(x + w - depth, 0, x + w, 0);
    right.addColorStop(0, "#9b8e80");
    right.addColorStop(1, "#c3b6a8");
    c.fillStyle = right;
    c.fillRect(x + w - depth, y + depth, depth, h - depth);
    c.fillStyle = "#d8cdbf";
    c.fillRect(x + depth, y + h - depth * 0.6, w - 2 * depth, depth * 0.6);
  }
  function glass(x, y, w, h) {
    const tone = c.createLinearGradient(x, y, x + w, y + h);
    tone.addColorStop(0, "#5d7284");
    tone.addColorStop(0.45, "#2c3944");
    tone.addColorStop(1, "#46596a");
    c.fillStyle = tone;
    c.fillRect(x, y, w, h);
  }
  const at = (name) => STRIPS.indexOf(name) * STRIP;

  let x = at("upper");
  stone(x);
  // Lintel over the surround, then the surround, the reveal and the sash.
  c.fillStyle = "#f9f4ec";
  c.fillRect(x + 68, 30, 120, 12);
  c.fillStyle = "#cfc5b8";
  c.fillRect(x + 68, 42, 120, 3);
  c.fillStyle = "#f7f2e9";
  c.fillRect(x + 74, 45, 108, 171);
  c.fillStyle = "#ddd3c6";
  c.fillRect(x + 74, 45, 3, 171);
  c.fillRect(x + 179, 45, 3, 171);
  reveal(x + 80, 50, 96, 162, 9);
  glass(x + 89, 59, 78, 146);
  c.fillStyle = "#e9e2d4";
  c.fillRect(x + 126, 59, 4, 146);
  c.fillRect(x + 89, 112, 78, 4);
  // Sill: a bright top, a dark drip edge and a soft shadow under it.
  c.fillStyle = "#fbf7ef";
  c.fillRect(x + 66, 212, 124, 13);
  c.fillStyle = "#a59b8e";
  c.fillRect(x + 66, 225, 124, 3);
  const drip = c.createLinearGradient(0, 228, 0, 240);
  drip.addColorStop(0, "rgba(90,74,64,0.45)");
  drip.addColorStop(1, "rgba(90,74,64,0)");
  c.fillStyle = drip;
  c.fillRect(x + 66, 228, 124, 12);
  c.fillStyle = "#f4eee4";
  c.fillRect(x, 0, STRIP, 10);

  // Ground arcade: one tall round arch per bay spanning two floors, with a
  // two-level glazed screen set deep inside and a dark basalt plinth.
  x = at("arcade");
  stone(x);
  c.fillStyle = "#4b4644";
  c.fillRect(x, 232, STRIP, 24);
  c.fillStyle = "#c9bfb3";
  c.beginPath();
  c.moveTo(x + 30, 232);
  c.lineTo(x + 30, 104);
  c.arc(x + 128, 104, 98, Math.PI, 0);
  c.lineTo(x + 226, 232);
  c.fill();
  c.save();
  c.beginPath();
  c.moveTo(x + 46, 232);
  c.lineTo(x + 46, 104);
  c.arc(x + 128, 104, 82, Math.PI, 0);
  c.lineTo(x + 210, 232);
  c.clip();
  glass(x + 46, 20, 164, 212);
  c.fillStyle = "#1d2328";
  c.fillRect(x + 46, 128, 164, 7);
  c.fillRect(x + 46, 176, 164, 4);
  for (const m of [86, 126, 166]) c.fillRect(x + m, 22, 4, 210);
  c.restore();
  // Voussoirs round the arch head.
  c.strokeStyle = "#b5aa9c";
  c.lineWidth = 2;
  for (let k = 0; k <= 12; k++) {
    const a = Math.PI + (k * Math.PI) / 12;
    c.beginPath();
    c.moveTo(x + 128 + 82 * Math.cos(a), 104 + 82 * Math.sin(a));
    c.lineTo(x + 128 + 98 * Math.cos(a), 104 + 98 * Math.sin(a));
    c.stroke();
  }
  c.fillStyle = "#f2ebe0";
  c.fillRect(x, 0, STRIP, 8);

  x = at("shop");
  stone(x);
  c.fillStyle = "#3a3f42";
  c.fillRect(x + 20, 62, 216, 194);
  glass(x + 28, 78, 200, 150);
  c.fillStyle = "#23292d";
  c.fillRect(x + 126, 78, 5, 178);
  c.fillRect(x + 28, 228, 200, 28);
  c.fillStyle = "#f1e9da";
  c.fillRect(x + 12, 40, 232, 22);

  x = at("modern");
  c.fillStyle = "#dfe5e8";
  c.fillRect(x, 0, STRIP, STRIP);
  glass(x + 8, 34, 240, 196);
  c.fillStyle = "#e4e9ec";
  c.fillRect(x + 84, 34, 6, 196);
  c.fillRect(x + 166, 34, 6, 196);
  c.fillStyle = "#b9c3c9";
  c.fillRect(x, 230, STRIP, 26);

  stone(at("plain"));

  // Clock dial: a bronze ring round a blue-white face (the real one is
  // backlit and reads blue-white, S5), navy marks and hands. The tower maps
  // it on a disc, so only the round part is ever seen.
  x = at("clock");
  stone(x);
  c.fillStyle = "#4f4336";
  c.beginPath();
  c.arc(x + 128, 128, 104, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#8a7a62";
  c.beginPath();
  c.arc(x + 128, 128, 97, 0, Math.PI * 2);
  c.fill();
  const dial = c.createRadialGradient(x + 128, 128, 10, x + 128, 128, 92);
  dial.addColorStop(0, "#f4f8ff");
  dial.addColorStop(1, "#d6e4f7");
  c.fillStyle = dial;
  c.beginPath();
  c.arc(x + 128, 128, 92, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#1f2b45";
  for (let k = 0; k < 12; k++) {
    c.save();
    c.translate(x + 128, 128);
    c.rotate((k * Math.PI) / 6);
    c.fillRect(-4, -86, 8, 20);
    c.restore();
  }
  for (const [angle, length, width] of [
    [-1.04, 50, 10],
    [0.98, 74, 6],
  ]) {
    c.save();
    c.translate(x + 128, 128);
    c.rotate(angle);
    c.fillRect(-width / 2, -length, width, length + 10);
    c.restore();
  }

  // Fluted shaft: light ridges between shaded grooves.
  x = at("column");
  for (let k = 0; k < 8; k++) {
    const flute = c.createLinearGradient(x + k * 32, 0, x + k * 32 + 32, 0);
    flute.addColorStop(0, "#d4cabb");
    flute.addColorStop(0.2, "#f7f1e7");
    flute.addColorStop(0.6, "#e4dbcd");
    flute.addColorStop(1, "#c4b9a9");
    c.fillStyle = flute;
    c.fillRect(x + k * 32, 0, 32, STRIP);
  }

  // Standing-seam sheet metal, light so the vertex tint sets the colour.
  x = at("roof");
  c.fillStyle = "#e9e9e6";
  c.fillRect(x, 0, STRIP, STRIP);
  for (let col = 0; col < 8; col++) {
    const sheet = c.createLinearGradient(x + col * 32, 0, x + col * 32 + 32, 0);
    sheet.addColorStop(0, "#dcdcd8");
    sheet.addColorStop(0.5, "#f1f1ee");
    sheet.addColorStop(1, "#d4d4d0");
    c.fillStyle = sheet;
    c.fillRect(x + col * 32, 0, 32, STRIP);
    c.fillStyle = "#9c9d9a";
    c.fillRect(x + col * 32, 0, 2, STRIP);
  }

  // Top-floor loggia: half columns at the bay edges, a shaded recess behind,
  // and a window in its back wall.
  x = at("loggia");
  stone(x);
  c.fillStyle = "#6d625b";
  c.fillRect(x + 34, 30, 188, 208);
  c.fillStyle = "#544a45";
  c.fillRect(x + 34, 30, 188, 26);
  glass(x + 84, 78, 88, 150);
  c.fillStyle = "#3c3430";
  c.fillRect(x + 126, 78, 4, 150);
  for (const edge of [0, 222]) {
    const shaft = c.createLinearGradient(x + edge, 0, x + edge + 34, 0);
    shaft.addColorStop(0, "#d2c8ba");
    shaft.addColorStop(0.45, "#f7f1e7");
    shaft.addColorStop(1, "#c2b6a6");
    c.fillStyle = shaft;
    c.fillRect(x + edge, 30, 34, 208);
  }
  c.fillStyle = "#efe7db";
  c.fillRect(x, 0, STRIP, 30);
  c.fillRect(x, 238, STRIP, 18);

  // Carved frieze under the cornice: a dentil row, then rosettes (the
  // Armenian wheel of eternity, simplified) and lozenges in a sunken field.
  // One tile spans twice its height on the wall, so shapes are drawn at half
  // width here. Light is raised; the derived normal map carves it.
  x = at("frieze");
  stone(x);
  c.save();
  c.beginPath();
  c.rect(x, 0, STRIP, STRIP);
  c.clip();
  c.fillStyle = "#c7b8aa";
  c.fillRect(x, 58, STRIP, 150);
  c.fillStyle = "#fbf6ee";
  c.fillRect(x, 40, STRIP, 14);
  c.fillRect(x, 212, STRIP, 16);
  c.fillStyle = "#a2958a";
  c.fillRect(x, 54, STRIP, 4);
  c.fillRect(x, 228, STRIP, 4);
  for (let k = 0; k < 8; k++) {
    c.fillStyle = "#f9f3ea";
    c.fillRect(x + k * 32 + 5, 0, 20, 34);
    c.fillStyle = "#94877b";
    c.fillRect(x + k * 32 + 25, 0, 6, 36);
  }
  for (const cx of [64, 192]) {
    c.save();
    c.translate(x + cx, 133);
    c.scale(0.5, 1);
    c.strokeStyle = "#9b8d80";
    c.lineWidth = 6;
    c.beginPath();
    c.arc(0, 0, 66, 0, Math.PI * 2);
    c.stroke();
    c.strokeStyle = "#fbf6ee";
    c.lineWidth = 9;
    c.beginPath();
    c.arc(0, 0, 60, 0, Math.PI * 2);
    c.stroke();
    // Curved spokes swirling round the boss.
    for (let p = 0; p < 8; p++) {
      c.save();
      c.rotate((p * Math.PI) / 4);
      c.fillStyle = "#fffaf3";
      c.beginPath();
      c.moveTo(0, -12);
      c.quadraticCurveTo(26, -30, 6, -52);
      c.quadraticCurveTo(-2, -32, -10, -14);
      c.fill();
      c.restore();
    }
    c.fillStyle = "#fffaf3";
    c.beginPath();
    c.arc(0, 0, 12, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
  for (const cx of [0, 128, 256]) {
    c.fillStyle = "#f6efe4";
    c.beginPath();
    c.moveTo(x + cx, 78);
    c.lineTo(x + cx + 22, 133);
    c.lineTo(x + cx, 188);
    c.lineTo(x + cx - 22, 133);
    c.fill();
    c.fillStyle = "#b3a597";
    c.beginPath();
    c.moveTo(x + cx, 104);
    c.lineTo(x + cx + 10, 133);
    c.lineTo(x + cx, 162);
    c.lineTo(x + cx - 10, 133);
    c.fill();
  }
  c.restore();

  // Dressed stone for mouldings: smooth and a touch paler than the ashlar.
  x = at("dressed");
  c.fillStyle = "#f8f2ea";
  c.fillRect(x, 0, STRIP, STRIP);

  // PARIS DC41 STYLE: Haussmann strips, painted over the shared ones. One
  // tile is one bay (2.9 m) by one storey (3 m), so about 88 px a metre.
  // Everything is drawn bold enough to survive the 32 px mip the chase
  // camera samples: dark French windows in pale surrounds, a black iron
  // rail across each, bright sills and hoods.
  if (PARIS) {
    // Smooth Lutetian ashlar: pale, with fine courses every 0.5 m and
    // staggered vertical joints; rows is the number of courses a tile.
    const ashlar = (x, rows, ground = false) => {
      c.fillStyle = "#f4ede2";
      c.fillRect(x, 0, STRIP, STRIP);
      for (let k = 0; k < 10; k++) {
        const r = 24 + random() * 46;
        c.fillStyle = random() < 0.5 ? "rgba(255,250,240,0.2)" : "rgba(210,196,176,0.16)";
        c.beginPath();
        c.ellipse(x + random() * STRIP, random() * STRIP, r, r * 0.5, 0, 0, Math.PI * 2);
        c.fill();
      }
      const h = STRIP / rows;
      for (let k = 0; k < rows; k++) {
        const y = Math.round(k * h);
        // Ground floors are channelled (bossage): a deep groove per course.
        c.fillStyle = ground ? "rgba(96,80,62,0.55)" : "rgba(150,132,108,0.32)";
        c.fillRect(x, y, STRIP, ground ? 3 : 1);
        c.fillStyle = "rgba(255,255,250,0.45)";
        c.fillRect(x, y + (ground ? 3 : 1), STRIP, 1);
        if (!ground)
          for (let j = (k % 2) * 64; j < STRIP; j += 128) {
            c.fillStyle = "rgba(150,132,108,0.22)";
            c.fillRect(x + j, y, 1, Math.ceil(h));
          }
      }
    };
    const rect = (x, y, w, h, fill) => {
      c.fillStyle = fill;
      c.fillRect(x, y, w, h);
    };
    // A French window: reveal, glass, off-white casements with a transom
    // and glazing bars. g = [x0, y0, x1, y1] of the glass.
    const french = (x, [x0, y0, x1, y1], bars = 3) => {
      const reveal = c.createLinearGradient(0, y0 - 8, 0, y1);
      reveal.addColorStop(0, "#6f6457");
      reveal.addColorStop(0.2, "#91857a");
      reveal.addColorStop(1, "#a3988c");
      rect(x + x0 - 6, y0 - 8, x1 - x0 + 12, y1 - y0 + 10, reveal);
      glass(x + x0, y0, x1 - x0, y1 - y0);
      const frame = "#e9e5dc",
        mid = (x0 + x1) / 2;
      rect(x + x0, y0, x1 - x0, 4, frame);
      rect(x + x0, y0, 4, y1 - y0, frame);
      rect(x + x1 - 4, y0, 4, y1 - y0, frame);
      rect(x + mid - 3, y0, 6, y1 - y0, frame);
      const transom = y0 + Math.round((y1 - y0) * 0.24);
      rect(x + x0, transom, x1 - x0, 5, frame);
      for (let k = 1; k < bars; k++) {
        const y = transom + Math.round(((y1 - transom) * k) / bars);
        rect(x + x0, y, x1 - x0, 2, frame);
      }
    };
    // A wrought-iron guard rail: rails, balusters and a band of rings.
    const ironRail = (x, x0, x1, y0, y1, step = 8, rings = true) => {
      const iron = "#17181a";
      rect(x + x0, y0, x1 - x0, 4, iron);
      rect(x + x0, y1 - 3, x1 - x0, 3, iron);
      rect(x + x0, y0 + 8, x1 - x0, 2, iron);
      for (let s = x0; s <= x1 - 2; s += step) rect(x + s, y0, 2, y1 - y0, iron);
      if (rings) {
        c.strokeStyle = iron;
        c.lineWidth = 2;
        const cy = (y0 + 10 + y1) / 2,
          r = Math.min(step * 0.8, (y1 - y0 - 14) / 2);
        for (let s = x0 + step; s < x1 - 2; s += step * 2) {
          c.beginPath();
          c.arc(x + s, cy, r, 0, Math.PI * 2);
          c.stroke();
        }
      }
    };
    // Bay A: moulded surround (chambranle), a cornice hood on consoles with
    // a carved keystone, a bright sill, an iron rail.
    let x = at("upper");
    ashlar(x, 6);
    rect(x + 66, 38, 124, 204, "#fbf7ef");
    rect(x + 66, 38, 124, 2, "#c4b8a6");
    rect(x + 66, 38, 2, 204, "#cfc3b1");
    rect(x + 188, 38, 2, 204, "#b8ac9a");
    french(x, [PARIS_PANE[0], 52, PARIS_PANE[2], 234]);
    // Hood: a cornice slab with its shadow, on two consoles.
    rect(x + 56, 22, 144, 10, "#fffcf6");
    rect(x + 56, 32, 144, 3, "#8c8070");
    const hoodShade = c.createLinearGradient(0, 35, 0, 44);
    hoodShade.addColorStop(0, "rgba(80,66,52,0.4)");
    hoodShade.addColorStop(1, "rgba(80,66,52,0)");
    rect(x + 56, 35, 144, 9, hoodShade);
    for (const s of [58, 188]) {
      rect(x + s, 32, 10, 22, "#f6f0e4");
      rect(x + s + 8, 32, 2, 22, "#9d917f");
    }
    // Keystone (agrafe) breaking into the head of the opening.
    c.fillStyle = "#fffaf2";
    c.beginPath();
    c.moveTo(x + 116, 35);
    c.lineTo(x + 140, 35);
    c.lineTo(x + 135, 56);
    c.lineTo(x + 121, 56);
    c.fill();
    rect(x + 134, 36, 2, 20, "#a39684");
    // Sill and the rail across the lower window.
    rect(x + 62, 234, 132, 8, "#fffbf3");
    rect(x + 62, 242, 132, 3, "#8f8373");
    ironRail(x, 74, 182, 186, 233);
    // A string course at floor level.
    rect(x, 248, STRIP, 6, "#f9f4ea");
    rect(x, 247, STRIP, 1, "#b3a794");

    // Bay B: pilasters at the bay edges, a triangular pediment over the
    // window, a lattice rail.
    x = at("upper2");
    ashlar(x, 6);
    for (const s of [0, 240]) {
      rect(x + s, 0, 16, STRIP, "#f8f2e7");
      rect(x + (s ? s : 14), 0, 2, STRIP, "#b9ad9b");
    }
    rect(x + 70, 44, 116, 198, "#fbf7ef");
    rect(x + 70, 44, 116, 2, "#c4b8a6");
    french(x, [PARIS_PANE[0], 52, PARIS_PANE[2], 234], 4);
    c.fillStyle = "#fffcf6";
    c.beginPath();
    c.moveTo(x + 58, 38);
    c.lineTo(x + 128, 8);
    c.lineTo(x + 198, 38);
    c.fill();
    rect(x + 58, 38, 140, 4, "#8c8070");
    c.strokeStyle = "#a89b88";
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(x + 72, 34);
    c.lineTo(x + 128, 14);
    c.lineTo(x + 184, 34);
    c.stroke();
    rect(x + 62, 234, 132, 8, "#fffbf3");
    rect(x + 62, 242, 132, 3, "#8f8373");
    // Lattice rail: crossed diagonals between the rails.
    ironRail(x, 74, 182, 186, 233, 12, false);
    c.strokeStyle = "#17181a";
    c.lineWidth = 2;
    for (let s = 74; s < 182; s += 12) {
      c.beginPath();
      c.moveTo(x + s, 196);
      c.lineTo(x + s + 12, 230);
      c.moveTo(x + s + 12, 196);
      c.lineTo(x + s, 230);
      c.stroke();
    }
    rect(x, 248, STRIP, 6, "#f9f4ea");
    rect(x, 247, STRIP, 1, "#b3a794");

    // Ground floor and entresol, 2.9 m by 5.2 m (49 px a metre up): channelled
    // stone, an entresol window, then the shopfront: a fascia for the sign,
    // a striped awning with a scalloped valance, the display, a stall riser.
    // The wall shader colours the fascia, frame and awning per shop and
    // letters the sign from the "signs" sheet.
    x = at("shop");
    ashlar(x, 12, true);
    rect(x + 50, 12, 156, 58, "#fbf7ef");
    french(x, [58, 20, 198, 62], 1);
    rect(x + 4, 72, 248, 34, "#d4d4d4");
    rect(x + 4, 72, 248, 3, "#f4f4f4");
    rect(x + 4, 103, 248, 3, "#8a8a8a");
    rect(x + 10, 76, 236, 26, "#9a9a9a");
    glass(x + PARIS_SHOP[0], 106, PARIS_SHOP[2] - PARIS_SHOP[0], 134);
    rect(x + 12, 106, 8, 138, "#9a9a9a");
    rect(x + 236, 106, 8, 138, "#9a9a9a");
    rect(x + 126, 140, 4, 100, "#9a9a9a");
    rect(x + 12, 236, 232, 8, "#8a8a8a");
    // Awning: lit from above, darker toward the valance, scallops at the
    // foot (the glass shows between them).
    const canvasShade = c.createLinearGradient(0, 106, 0, 134);
    canvasShade.addColorStop(0, "#f6f6f6");
    canvasShade.addColorStop(1, "#c6c6c6");
    rect(x + 6, 106, 244, 26, canvasShade);
    c.fillStyle = "#bcbcbc";
    for (let s = 6; s < 250; s += 20) {
      c.beginPath();
      c.arc(x + s + 10, 131, 10, 0, Math.PI);
      c.fill();
    }
    rect(x, 244, STRIP, 12, "#5f5850");

    // Shop signs, one per 32 px row, white on black: the shader reads the
    // brightness as ink.
    x = at("signs");
    rect(x, 0, STRIP, STRIP, "#000000");
    c.fillStyle = "#ffffff";
    c.textAlign = "center";
    c.textBaseline = "middle";
    const words = ["BOULANGERIE", "CAFÉ", "PHARMACIE", "BRASSERIE", "FLEURISTE", "LIBRAIRIE", "FROMAGERIE", "PÂTISSERIE"];
    words.forEach((word, k) => {
      c.font = "bold 24px Georgia, 'Times New Roman', serif";
      const w = c.measureText(word).width;
      c.save();
      c.translate(x + 128, k * 32 + 17);
      c.scale(Math.min(1, 228 / w), 1);
      c.fillText(word, 0, 0);
      c.restore();
    });

    // Mansard bay (2.9 m by the brisis, about 3.4 m up the slope; v runs
    // from the cornice to the break): zinc with standing seams, a stone
    // dormer with a segmental head and a lit window, its shade on the
    // right. Painted near neutral (blue would read as glass); the roof
    // quads add the cool zinc tint.
    x = at("mansard");
    rect(x, 0, STRIP, STRIP, "#878a8d");
    for (let s = 0; s < STRIP; s += 26) {
      rect(x + s, 0, 2, STRIP, "#aaadb0");
      rect(x + s + 2, 0, 1, STRIP, "#55585b");
    }
    const sky = c.createLinearGradient(0, 0, 0, STRIP);
    sky.addColorStop(0, "rgba(255,255,255,0.12)");
    sky.addColorStop(1, "rgba(0,0,0,0.12)");
    rect(x, 0, STRIP, STRIP, sky);
    const shade = c.createLinearGradient(x + 166, 0, x + 196, 0);
    shade.addColorStop(0, "rgba(24,24,26,0.55)");
    shade.addColorStop(1, "rgba(24,24,26,0)");
    rect(x + 166, 70, 30, 176, shade);
    rect(x + 88, 92, 80, 150, "#efe6d6");
    rect(x + 88, 92, 4, 150, "#fffaf0");
    rect(x + 164, 92, 4, 150, "#a89c8a");
    c.fillStyle = "#f7efe2";
    c.beginPath();
    c.moveTo(x + 80, 100);
    c.quadraticCurveTo(x + 128, 50, x + 176, 100);
    c.lineTo(x + 176, 108);
    c.lineTo(x + 80, 108);
    c.fill();
    c.strokeStyle = "#5e6164";
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(x + 78, 99);
    c.quadraticCurveTo(x + 128, 48, x + 178, 99);
    c.stroke();
    rect(x + 80, 108, 96, 3, "#8c8070");
    french(x, [104, 118, 152, 226], 2);
    rect(x + 84, 232, 88, 8, "#fbf5ea");
    rect(x + 84, 240, 88, 3, "#6d6457");
    ironRail(x, 100, 156, 204, 228, 8, false);

    // Haussmann frieze under the cornice: modillions over a plain fascia.
    x = at("frieze");
    ashlar(x, 2);
    rect(x, 30, STRIP, 26, "#fffbf4");
    rect(x, 56, STRIP, 4, "#8f8373");
    for (let s = 6; s < STRIP; s += 32) {
      rect(x + s, 60, 18, 46, "#f7f1e6");
      rect(x + s + 16, 60, 3, 46, "#9c907e");
      rect(x + s, 104, 18, 4, "#a69a88");
    }
    rect(x, 196, STRIP, 14, "#fbf6ec");
    rect(x, 210, STRIP, 3, "#a09481");
  }

  // Relief and gloss are derived from the painting: dark means recessed, and
  // the blue-grey of the panes marks glass.
  const width = canvas.width,
    source = c.getImageData(0, 0, width, STRIP).data,
    height = new Float32Array(width * STRIP);
  const relief = c.createImageData(width, STRIP),
    gloss = c.createImageData(width, STRIP);
  for (let i = 0; i < height.length; i++) {
    const r = source[i * 4],
      g = source[i * 4 + 1],
      b = source[i * 4 + 2];
    height[i] = (r + g + b) / 765;
    // Glass, except the clock dial, which is pale blue but not a window.
    const glass = b > r + 7 && Math.floor((i % width) / STRIP) !== STRIPS.indexOf("clock");
    gloss.data.set([0, glass ? 26 : 226, glass ? 150 : 0, 255], i * 4);
  }
  // Soften the height with a 5 px box blur (rows clamp at the strip ends,
  // columns wrap since tiles repeat upward), so painted steps become bevels:
  // reveals, sills and mouldings then catch light along a rounded edge.
  const blurred = new Float32Array(height.length);
  for (let y = 0; y < STRIP; y++)
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let k = -2; k <= 2; k++) sum += height[y * width + Math.min(width - 1, Math.max(0, x + k))];
      blurred[y * width + x] = sum / 5;
    }
  for (let y = 0; y < STRIP; y++)
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let k = -2; k <= 2; k++) sum += blurred[((y + k + STRIP) % STRIP) * width + x];
      height[y * width + x] = sum / 5;
    }
  for (let y = 0; y < STRIP; y++)
    for (let x = 0; x < width; x++) {
      const at = (dx, dy) =>
        height[
          ((y + dy + STRIP) % STRIP) * width +
            Math.min(width - 1, Math.max(0, x + dx))
        ];
      const nx = Math.max(-0.9, Math.min(0.9, -(at(1, 0) - at(-1, 0)) * 5.0)),
        ny = Math.max(-0.9, Math.min(0.9, (at(0, 1) - at(0, -1)) * 5.0)),
        nz = Math.sqrt(Math.max(0.05, 1 - nx * nx - ny * ny));
      relief.data.set(
        [128 + nx * 127, 128 + ny * 127, 128 + nz * 127, 255],
        (y * width + x) * 4,
      );
    }
  function derived(pixels) {
    const sheet = document.createElement("canvas");
    sheet.width = width;
    sheet.height = STRIP;
    sheet.getContext("2d").putImageData(pixels, 0, 0);
    const texture = new T.CanvasTexture(sheet);
    texture.wrapT = T.RepeatWrapping;
    texture.anisotropy = anisotropy;
    return texture;
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.wrapT = T.RepeatWrapping;
  map.anisotropy = anisotropy;
  return { map, normalMap: derived(relief), surface: derived(gloss) };
}

const STYLES = {
  // The tuff ensemble has a giant arcade spanning the two lower storeys
  // (arches about 8.75 m to the crown), then tall storeys above it.
  tuff: { ground: "arcade", upper: "upper", first: 10, floor: 4.8, bay: 5.2 },
  cream: { ground: "arcade", upper: "upper", first: 10, floor: 4.8, bay: 5.2 },
  modern: { ground: "modern", upper: "modern", first: 4, floor: 3.5, bay: 3.6 },
  city: { ground: "shop", upper: "upper", first: 4.3, floor: 3.3, bay: 3.4 },
  // LONDON29 WORLD: Westminster's Portland stone offices (tall ground floor,
  // 3.8 m storeys, narrow sash bays) and London stock and red brick terraces.
  portland: { ground: "shop", upper: "upper", first: 5.2, floor: 3.8, bay: 3.2 },
  brick: { ground: "shop", upper: "upper", first: 4, floor: 3.2, bay: 3 },
  // PARIS DC35 WORLD: Haussmann blocks: a tall ground floor and entresol
  // behind shopfronts, then storeys of tall French windows in narrow bays,
  // under a zinc mansard (buildingGeometry, mansard).
  haussmann: { ground: "shop", upper: "upper", first: 5.2, floor: 3.0, bay: 2.9 },
  // DC43 WORLD: Downtown Dubai mid-rises: a tall warm shopfront podium
  // storey, then sand-render storeys with balconies, flat roofs.
  dubai: { ground: "shop", upper: "upper", first: 5.6, floor: 3.3, bay: 3.4 },
};
// sRGB tones; the facade atlas and the tuff photo average near white, so the
// tone is the wall colour. Government House is rose tuff; the Marriott, the
// former Foreign Affairs building, the History Museum and the other arcs are
// pale cream felsite (photos S8 to S10 in review/yerevan-reference.md).
const TONES = {
  tuff: [0xcf9a86],
  cream: [0xd9c7a3, 0xd5c09a],
  modern: [0xb9c7d0, 0xc9cdc8, 0xa9bac6],
  city: [0xd3bda8, 0xdcc9b2, 0xc4a995, 0xd6ad99, 0xcbbbad, 0xbfa590],
  // Portland stone weathers from cream to soot grey; London stock brick is
  // yellow-brown, the Victorian mansion blocks a deep red.
  portland: [0xd6d0bf, 0xcdc6b2, 0xdcd6c6, 0xc2bba8],
  brick: [0xa8835c, 0x9a5a44, 0xb39470, 0x8e5440, 0xa27552],
  // Lutetian limestone: warm cream, some fronts cleaned near white, some
  // greyer with age.
  haussmann: [0xe0d3b8, 0xd8c8a8, 0xe6dcc6, 0xcfc0a2, 0xdccdb0, 0xd2c6b0],
  // DC43 WORLD: Dubai sand render, beige limestone cladding, warm white.
  dubai: [0xe2cfae, 0xd9c09a, 0xeadcc4, 0xcdb08a, 0xe6d6bb, 0xd4b896],
};
// DC43 WORLD: Dubai glass towers: blue-green, bronze, silver and grey
// curtain walls (the "modern" atlas front, tinted).
// DC43 TOWNS: the tone is the tower's glass colour (DUBAI_WINDOWS): blue
// steel, sapphire, champagne, bronze, silver, teal, smoky grey, pale gold.
if (DUBAI) TONES.modern = [0x86a3bc, 0x6f8daa, 0xcdb68e, 0xb08d68, 0xbfc8ce, 0x84a8aa, 0x9ca4aa, 0xd4c29c];

// The ensemble round the square, as built: the two-storey arcade, then two
// window storeys and the attic loggia (five storeys in all) under a 23 to
// 26 m cornice. map-data.json gives 5 to 7 floors from OpenStreetMap, which
// read as uniform small windows.
// The History Museum and National Gallery is different (photo A13-5, 10 Dec
// 2023, frontal from the oval; also A3, 31 Dec 2018, and A10, 17 Jan 2020):
// its front is one giant arcade of nine bays under a blank frieze and a
// cornice at about 18 m, with no window storeys over it; everything taller
// is the set-back central block (see buildingGeometry, grand).
const MUSEUM_CORNICE = 18;
function ensemble(source) {
  if (source.s !== "tuff" && source.s !== "cream") return source;
  const grand = source.k === "gallery",
    rose = source.k === "government" || source.n === "Government of RA";
  return {
    ...source,
    s: rose ? "tuff" : "cream",
    l: grand ? 2 : 4,
    h: grand ? MUSEUM_CORNICE : Math.min(source.h ?? 26, 26),
  };
}
const SOURCES = data.buildings.map(ensemble);

// Writes quads into growing arrays; every vertex carries a facade strip and tint.
function geometryWriter() {
  const position = [],
    normal = [],
    uv = [],
    color = [],
    seed = [],
    index = [];
  const tint = new T.Color();
  // One random value per wall quad, so windows can differ bay by bay.
  let bays = 0;
  const nextSeed = () => {
    bays++;
    return ((Math.imul(bays, 2654435761) >>> 0) % 10007) / 10007;
  };
  const span = (strip) => {
    const s = STRIPS.indexOf(strip);
    return [
      (s * STRIP + GUTTER) / (STRIP * STRIPS.length),
      ((s + 1) * STRIP - GUTTER) / (STRIP * STRIPS.length),
    ];
  };
  let toneHex = 0xffffff,
    toneGain = 1,
    fill = "plain",
    lift = 0;
  return {
    tone(hex, gain = 1) {
      toneHex = hex;
      toneGain = gain;
      tint.setHex(hex).multiplyScalar(gain);
    },
    // Scales the current tone for the next faces (baked sky occlusion).
    dim(factor) {
      tint.setHex(toneHex).multiplyScalar(toneGain * factor);
    },
    // Strip that quads without a rect take: plain ashlar or dressed stone.
    fill(strip) {
      fill = strip;
    },
    // PARIS DC41 STYLE: whole storeys added to the next walls' seeds. The
    // Paris wall shader reads floor(seed) as the top wall floor of an atlas
    // front (its continuous balcony); hashes of the seed stay random.
    lift(n) {
      lift = n;
    },
    // a and b are the bottom corners, seen left to right from outside.
    wall(ax, az, bx, bz, y0, y1, strip, v0, v1, nx, nz) {
      const base = position.length / 3,
        [u0, u1] = span(strip);
      position.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      const s = nextSeed() + lift;
      for (let k = 0; k < 4; k++) {
        seed.push(s);
        normal.push(nx, 0, nz);
        color.push(tint.r, tint.g, tint.b);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    },
    cap(ring, y, facing = 1) {
      const base = position.length / 3,
        u = (STRIPS.indexOf("plain") + 0.5) / STRIPS.length;
      for (const p of ring) {
        position.push(p.x, y, p.y);
        seed.push(0);
        normal.push(0, facing, 0);
        uv.push(u, 0.5);
        color.push(tint.r, tint.g, tint.b);
      }
      for (const [a, b, c] of T.ShapeUtils.triangulateShape(ring, [])) {
        const p = ring[a],
          q = ring[b],
          r = ring[c];
        // Face upward whatever order the triangulation returns.
        const up =
          ((q.y - p.y) * (r.x - p.x) - (q.x - p.x) * (r.y - p.y)) * facing > 0;
        index.push(base + a, base + (up ? b : c), base + (up ? c : b));
      }
    },
    // Any flat polygon, points as [x, y, z, ...]. hint says which way it faces.
    // With scale, the strip spans the face once across and repeats every
    // scale metres up it; without, the face takes plain stone.
    face(points, hint, strip = "plain", scale = 0) {
      const count = points.length / 3,
        base = position.length / 3;
      let nx = 0,
        ny = 0,
        nz = 0;
      for (let i = 0; i < count; i++) {
        const j = ((i + 1) % count) * 3,
          k = i * 3;
        nx += (points[k + 1] - points[j + 1]) * (points[k + 2] + points[j + 2]);
        ny += (points[k + 2] - points[j + 2]) * (points[k] + points[j]);
        nz += (points[k] - points[j]) * (points[k + 1] + points[j + 1]);
      }
      const flip = nx * hint[0] + ny * hint[1] + nz * hint[2] < 0 ? -1 : 1,
        length = Math.hypot(nx, ny, nz),
        nl = (length === 0 ? 1 : length) * flip;
      nx /= nl;
      ny /= nl;
      nz /= nl;
      // In-plane axes: e1 level, e2 up the face.
      let ex = nz,
        ez = -nx;
      const el = Math.hypot(ex, ez);
      if (el < 1e-4) {
        ex = 1;
        ez = 0;
      } else {
        ex /= el;
        ez /= el;
      }
      const fx = ny * ez,
        fy = nz * ex - nx * ez,
        fz = -ny * ex;
      const flat = [];
      let low = Infinity,
        high = -Infinity;
      for (let i = 0; i < count; i++) {
        const x = points[i * 3],
          y = points[i * 3 + 1],
          z = points[i * 3 + 2],
          a = x * ex + z * ez;
        flat.push(new T.Vector2(a, x * fx + y * fy + z * fz));
        low = Math.min(low, a);
        high = Math.max(high, a);
      }
      const [u0, u1] = span(strip);
      flat.forEach((p, i) => {
        position.push(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]);
        seed.push(0);
        normal.push(nx, ny, nz);
        color.push(tint.r, tint.g, tint.b);
        if (scale)
          uv.push(u0 + ((p.x - low) / Math.max(high - low, 1e-3)) * (u1 - u0), p.y / scale);
        else uv.push((u0 + u1) / 2, 0.5);
      });
      for (const [a, b, c] of T.ShapeUtils.triangulateShape(flat, [])) {
        const ax = points[a * 3],
          ay = points[a * 3 + 1],
          az = points[a * 3 + 2];
        const qx = points[b * 3] - ax,
          qy = points[b * 3 + 1] - ay,
          qz = points[b * 3 + 2] - az,
          rx = points[c * 3] - ax,
          ry = points[c * 3 + 1] - ay,
          rz = points[c * 3 + 2] - az;
        const out =
          (qy * rz - qz * ry) * nx +
            (qz * rx - qx * rz) * ny +
            (qx * ry - qy * rx) * nz >
          0;
        index.push(base + a, base + (out ? b : c), base + (out ? c : b));
      }
    },
    // A fresh per-window random value for the window shader (see shadeCity).
    fresh: nextSeed,
    // Atlas rectangle [u0, v0, u1, v1] of a canvas-pixel box inside a strip.
    // floor lifts v by whole tiles, which the window shader reads as a storey.
    rect(strip, x0, y0, x1, y1, floor = 0) {
      const s = STRIPS.indexOf(strip) * STRIP,
        w = STRIP * STRIPS.length;
      return [(s + x0) / w, floor + (STRIP - y1) / STRIP, (s + x1) / w, floor + (STRIP - y0) / STRIP];
    },
    // Any planar quad, corners [x, y, z] in order round it, with an exact
    // normal n. rect maps a, b, c, d to its corners (a bottom left); without
    // it the quad takes plain stone. Winding follows n.
    quad(a, b, c, d, n, rect = null, s = 0) {
      const base = position.length / 3;
      position.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
      if (rect) uv.push(rect[0], rect[1], rect[2], rect[1], rect[2], rect[3], rect[0], rect[3]);
      else {
        const u = (STRIPS.indexOf(fill) + 0.5) / STRIPS.length;
        uv.push(u, 0.5, u, 0.5, u, 0.5, u, 0.5);
      }
      for (let k = 0; k < 4; k++) {
        seed.push(s);
        normal.push(n[0], n[1], n[2]);
        color.push(tint.r, tint.g, tint.b);
      }
      const qx = b[0] - a[0], qy = b[1] - a[1], qz = b[2] - a[2],
        rx = c[0] - a[0], ry = c[1] - a[1], rz = c[2] - a[2];
      if ((qy * rz - qz * ry) * n[0] + (qz * rx - qx * rz) * n[1] + (qx * ry - qy * rx) * n[2] >= 0)
        index.push(base, base + 1, base + 2, base, base + 2, base + 3);
      else index.push(base, base + 2, base + 1, base, base + 3, base + 2);
    },
    // An upright disc (a fan of `sides` triangles) centred on c, facing n,
    // with s the level axis across it seen from outside; rect maps the
    // disc's bounding square, so a round picture in it fits exactly.
    disc(c, s, n, r, rect, sides = 20) {
      const base = position.length / 3,
        mu = (rect[0] + rect[2]) / 2,
        mv = (rect[1] + rect[3]) / 2,
        hu = (rect[2] - rect[0]) / 2,
        hv = (rect[3] - rect[1]) / 2;
      for (let k = -1; k < sides; k++) {
        const a = (k * Math.PI * 2) / sides,
          x = k < 0 ? 0 : Math.cos(a),
          y = k < 0 ? 0 : Math.sin(a);
        position.push(c[0] + s[0] * r * x, c[1] + r * y, c[2] + s[2] * r * x);
        uv.push(mu + hu * x, mv + hv * y);
        normal.push(n[0], n[1], n[2]);
        color.push(tint.r, tint.g, tint.b);
        seed.push(0);
      }
      // Counter-clockwise seen from outside: s is right, y is up.
      for (let k = 0; k < sides; k++) index.push(base, base + 1 + k, base + 1 + ((k + 1) % sides));
    },
    // A round shaft with smooth normals, wrapped once by the column strip.
    // from and to (radians, x toward z) cut it to an engaged half column.
    column(cx, cz, y0, y1, radius, sides = 8, from = 0, to = Math.PI * 2) {
      const [u0, u1] = span("column");
      for (let k = 0; k < sides; k++) {
        const base = position.length / 3,
          a0 = from + (k / sides) * (to - from),
          a1 = from + ((k + 1) / sides) * (to - from);
        const c0 = Math.cos(a0),
          s0 = Math.sin(a0),
          c1 = Math.cos(a1),
          s1 = Math.sin(a1);
        position.push(
          cx + radius * c1, y0, cz + radius * s1,
          cx + radius * c0, y0, cz + radius * s0,
          cx + radius * c0, y1, cz + radius * s0,
          cx + radius * c1, y1, cz + radius * s1,
        );
        normal.push(c1, 0, s1, c0, 0, s0, c0, 0, s0, c1, 0, s1);
        const ua = u0 + ((sides - k - 1) / sides) * (u1 - u0),
          ub = u0 + ((sides - k) / sides) * (u1 - u0);
        uv.push(ua, 0, ub, 0, ub, 1, ua, 1);
        for (let i = 0; i < 4; i++) {
          color.push(tint.r, tint.g, tint.b);
          seed.push(0);
        }
        index.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    },
    build() {
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(position, 3));
      g.setAttribute("normal", new T.Float32BufferAttribute(normal, 3));
      g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
      g.setAttribute("color", new T.Float32BufferAttribute(color, 3));
      g.setAttribute("seed", new T.Float32BufferAttribute(seed, 1));
      g.setIndex(index);
      return g;
    },
  };
}

// Festive string colours (see string() in buildingGeometry).
// The roof line of breakable buildings (GAMER-1 G1): cool, dimmer than the
// festive strings so it reads as a marker, not a decoration.
const BREAK_LIGHT = new T.Color(0x9fe6ff).multiplyScalar(PHONE ? 1 : 0.5);
const WARM_LIGHT = new T.Color(0xffe6bc),
  GOLD_LIGHT = new T.Color(0xffb13c),
  BULB_SPACING = 0.45;
// PLAYER-22 FACADE (owner's night photos 1 and 2): the clock tower in a
// dense gold LED curtain with ice-blue stars round a luminous blue dial, a
// glowing amber portal under it, lit loggias, arches outlined warm gold.
const ARCH_LIGHT = new T.Color(0xffd79a),
  CURTAIN_LIGHT = new T.Color(0xffbf4d),
  ICE_LIGHT = new T.Color(0x52c4ff),
  DIAL_LIGHT = new T.Color(0x38c2ff),
  DIAL_INK = new T.Color(0x0b1830),
  AMBER_GLOW = new T.Color(0xff9d3a);
// One bulb per texture repeat: a bright core fading to a dimmer wire glow
// (not black, so far strings average to a steady warm line).
function bulbTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 4;
  const c = canvas.getContext("2d"),
    g = c.createLinearGradient(0, 0, 32, 0);
  g.addColorStop(0, "#c2c2c2");
  g.addColorStop(0.3, "#cfcfcf");
  g.addColorStop(0.5, "#ffffff");
  g.addColorStop(0.7, "#cfcfcf");
  g.addColorStop(1, "#c2c2c2");
  c.fillStyle = g;
  c.fillRect(0, 0, 32, 4);
  const texture = new T.CanvasTexture(canvas);
  texture.wrapS = T.RepeatWrapping;
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// Loggias on the landmark fronts: the wall steps back behind a row of supports.
const PORCHES = {
  // History Museum and National Gallery, the arcade toward the fountains
  // (A13-5, 10 Dec 2023): nine arches whose crowns sit at about two thirds
  // of the 18 m cornice, the central one 1.6 times as wide and rising into
  // the frieze under a low pediment, each a single tall void (no shopfronts).
  // A13-5 also shows a lower end pavilion at each end, about a seventh of the
  // front wide with three round-headed openings, its cornice near the side
  // arches' crowns (about two thirds of the 18 m cornice). The pavilions
  // cut the front (see pavilionShape), so the arcade keeps its nine arches
  // on the 53 m left between them.
  gallery: {
    target: [78, -65], minLength: 20, slack: 10,
    depth: 3.2, margin: 0, pitch: 5.9, storeys: 1, high: 14.8, arches: true,
    crown: 11.8, centre: 1.6, voids: true, pediment: 2.4,
    pavilion: { wide: 9.5, top: 12.2, out: 0.6, bays: 3, spring: 7.6 },
  },
  // Government House, deep arches toward the oval, two storeys high like the
  // arcades round them but wider.
  government: {
    target: [-5.5, 7.3], minLength: 8, slack: 20,
    depth: 3.6, margin: 1.4, pitch: 6.6, storeys: 1, arches: true,
  },
};
// Pale grey sheet metal, as on the roofs round the square.
const ROOF_TONES = [0xb8bcbd, 0xa8adb0, 0xc3c5c2, 0x9ea4a7, 0xb2b1ab];

// Edges whose outside faces a point, the nearest and any within slack of it.
function facingEdges(b, [tx, tz], minLength, slack) {
  const found = [];
  for (let i = 0; i < b.n; i++) {
    const k = (i + 1) % b.n;
    const ax = b.p[i * 2],
      az = b.p[i * 2 + 1],
      bx = b.p[k * 2],
      bz = b.p[k * 2 + 1];
    const length = Math.hypot(bx - ax, bz - az);
    if (length < minLength) continue;
    const mx = (ax + bx) / 2 - tx,
      mz = (az + bz) / 2 - tz,
      distance = Math.hypot(mx, mz);
    const facing = -((bz - az) * mx - (bx - ax) * mz) / (length * distance);
    if (facing > 0.85) found.push({ i, distance });
  }
  const nearest = Math.min(...found.map((e) => e.distance));
  return new Set(
    found.filter((e) => e.distance < nearest + slack).map((e) => e.i),
  );
}

// The museum's end pavilions (A13-5): lower wings at both ends of the arcade
// front, standing PORCHES.gallery.pavilion.out in front of the wall line.
// outline takes them in, so they collide; upper is the outline the 18 m block
// stands on, both ends of the front cut back to the depth of the wing behind
// them, so nothing rises over the wings. on maps each upper edge to the
// outline edge it lies on (for its detail tier); notch lists the upper edges
// that stand over a wing. pavilions lists each wing as a ring with its open
// edges.
function pavilionShape(points) {
  const spec = PORCHES.gallery,
    W = spec.pavilion,
    b = prepare(points),
    [i] = facingEdges(b, spec.target, spec.minLength, spec.slack);
  if (i === undefined) return null;
  const n = b.n,
    k = (i + 1) % n,
    j = (i + n - 1) % n,
    m = (k + 1) % n,
    m2 = (m + 1) % n,
    P = (v) => [b.p[v * 2], b.p[v * 2 + 1]],
    [ax, az] = P(i),
    [bx, bz] = P(k),
    L = Math.hypot(bx - ax, bz - az),
    dx = (bx - ax) / L,
    dz = (bz - az) / L,
    // Into the building (outside is to the right of each edge).
    ix = -dz,
    iz = dx;
  const at = (u, d) => [ax + dx * u + ix * d, az + dz * u + iz * d],
    depth = ([x, z]) => (x - ax) * ix + (z - az) * iz,
    along = ([x, z]) => (x - ax) * dx + (z - az) * dz,
    // The point at depth d on the line from corner c through neighbour o.
    onSide = (c, o, d) => {
      const dc = depth(c),
        t = (d - dc) / (depth(o) - dc);
      return [c[0] + (o[0] - c[0]) * t, c[1] + (o[1] - c[1]) * t];
    };
  const A = P(i),
    B = P(k),
    wide = W.wide,
    out = -W.out,
    // At the first end the wing behind joins the side wing, so the block
    // can only step back to it; just short, so no corner lands twice.
    deepA = depth(P(j)) - 0.05,
    // At the other end the front range ends at a back wall parallel to the
    // front: there the block stops short of the pavilion altogether.
    backParallel = depth(P(m)) > 3 && Math.abs(depth(P(m)) - depth(P(m2))) < 1.5 && along(P(m2)) < L - wide,
    deepB = Math.min(depth(P(m)), deepA);
  if (deepA < 3 || L < wide * 2 + 20) return null;
  const endB = backParallel
    ? (() => {
        const t = (L - wide - along(P(m))) / (along(P(m2)) - along(P(m)));
        return [P(m)[0] + (P(m2)[0] - P(m)[0]) * t, P(m)[1] + (P(m2)[1] - P(m)[1]) * t];
      })()
    : null;
  const front = [onSide(A, P(j), out), at(wide, out), at(wide, 0), at(L - wide, 0), at(L - wide, out), onSide(B, P(m), out)],
    upperA = [onSide(A, P(j), deepA), at(wide, deepA), at(wide, 0)],
    upperB = endB ? [at(L - wide, 0), endB] : [at(L - wide, 0), at(L - wide, deepB), onSide(B, P(m), deepB)];
  const outline = [],
    upper = [];
  for (let v = 0; v < n; v++) {
    if (v === i) {
      front.slice(0, 3).forEach((q) => outline.push(...q));
      upperA.forEach((q) => upper.push(...q));
    } else if (v === k) {
      front.slice(3).forEach((q) => outline.push(...q));
      upperB.forEach((q) => upper.push(...q));
    } else {
      outline.push(...P(v));
      if (!(endB && v === m)) upper.push(...P(v));
    }
  }
  // Each upper edge takes the detail tier of the outline edge it lies on;
  // edges that lie on none are the block's walls over the wings (notch).
  const on = [],
    notch = [],
    nu = upper.length / 2,
    no = outline.length / 2;
  for (let e = 0; e < nu; e++) {
    const f = (e + 1) % nu,
      mx = (upper[e * 2] + upper[f * 2]) / 2,
      mz = (upper[e * 2 + 1] + upper[f * 2 + 1]) / 2;
    let best = 0,
      gap = Infinity;
    for (let o = 0; o < no; o++) {
      const g = (o + 1) % no,
        px = outline[o * 2],
        pz = outline[o * 2 + 1],
        qx = outline[g * 2] - px,
        qz = outline[g * 2 + 1] - pz,
        ll = qx * qx + qz * qz || 1,
        t = Math.max(0, Math.min(1, ((mx - px) * qx + (mz - pz) * qz) / ll)),
        d = Math.hypot(px + qx * t - mx, pz + qz * t - mz);
      if (d < gap) {
        gap = d;
        best = o;
      }
    }
    on.push(best);
    if (gap > 0.3) notch.push(e);
  }
  const wingA = { ring: [upperA[0], front[0], front[1], front[2], upperA[1]], open: [0, 1, 2], front: 1, edge: i },
    wingB = endB
      ? { ring: [front[3], front[4], front[5], P(m), endB], open: [0, 1, 2, 3], front: 1, edge: (i + 4) % (n + 4) }
      : { ring: [front[3], front[4], front[5], upperB[2], upperB[1]], open: [0, 1, 2], front: 1, edge: (i + 4) % (n + 4) };
  return { outline, upper, on, notch, pavilions: [wingA, wingB] };
}

// Ground the dinosaur can walk over that is not flat paving (GAMER-1 G1):
// the drained fountain basins. Each walkable record carries walkable: true,
// floor (the drained floor's height, 0.04 m), rim (the coping top, 0.42 m)
// and cope (the coping's width, 0.6 m, inside the outline). groundAt gives
// the height to stand on at (x, z): rim on the coping, floor inside it, 0
// elsewhere. Filled by buildCity.
const WALKABLE = [];
export function groundAt(x, z) {
  for (const b of WALKABLE)
    if (contains(b, x, z)) return closest(b, x, z).distance < b.cope ? b.rim : b.floor;
  // DC43 WORLD: Dubai's Mall and Souk terrace and the bridge (dubai-layout.js).
  if (DUBAI) return dubaiGround(x, z);
  return LONDON ? parkHeight(x, z) : 0; // Paris: CORE adds the gardens' rise
}

// DC43 WORLD: a tiny triangle standing in for a hidden collider in the
// batches (one slot per record keeps every index lined up).
function hiddenStub(b) {
  const x = b.p[0],
    z = b.p[1];
  return { ...prepare([x, z, x + 0.1, z, x + 0.1, z + 0.1], { h: 0.05 }), tiers: new Uint8Array(3) };
}

// Distance from the middle of the square to the nearest corner or edge
// midpoint of an outline.
function centreGap(b) {
  let best = Infinity;
  for (let i = 0; i < b.n; i++) {
    const k = (i + 1) % b.n;
    best = Math.min(
      best,
      Math.hypot(b.p[i * 2], b.p[i * 2 + 1]),
      Math.hypot((b.p[i * 2] + b.p[k * 2]) / 2, (b.p[i * 2 + 1] + b.p[k * 2 + 1]) / 2),
    );
  }
  return best;
}

// Unit vector along the longest edge, and the outline's extent on it and across.
function mainAxis(ring) {
  let ux = 1,
    uz = 0,
    best = 0;
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length],
      length = Math.hypot(q.x - p.x, q.y - p.y);
    if (length > best) {
      best = length;
      ux = (q.x - p.x) / length;
      uz = (q.y - p.y) / length;
    }
  });
  const extent = () => {
    let s0 = Infinity,
      s1 = -Infinity,
      w0 = Infinity,
      w1 = -Infinity;
    for (const p of ring) {
      const s = p.x * ux + p.y * uz,
        w = -p.x * uz + p.y * ux;
      s0 = Math.min(s0, s);
      s1 = Math.max(s1, s);
      w0 = Math.min(w0, w);
      w1 = Math.max(w1, w);
    }
    return { ux, uz, s0, s1, w0, w1 };
  };
  let axis = extent();
  if (axis.s1 - axis.s0 < axis.w1 - axis.w0) {
    [ux, uz] = [-uz, ux];
    axis = extent();
  }
  return axis;
}

function buildingGeometry(record, source, order) {
  // The museum's 18 m block stands on its notched outline; its pavilions are
  // drawn on their own after the walls (see pavilionShape).
  const b = record.upper
      ? {
          ...record,
          p: record.upper.p,
          n: record.upper.n,
          area: record.upper.area,
          tiers: record.tiers && Uint8Array.from(record.upperOn, (e) => record.tiers[e]),
        }
      : record,
    notch = new Set(record.notch ?? []);
  const style = STYLES[source.s],
    tones = TONES[source.s],
    tone = tones[order % tones.length];
  // Rubble in demolition.js takes the wall colour.
  b.tone = record.tone = tone;
  const out = geometryWriter();
  const top = b.h,
    eave = top - 0.7,
    stone = source.s !== "modern",
    grand = source.k === "gallery",
    storey = (eave - style.first) / Math.max(1, source.l - 1),
    // The ensemble round the square ends in a colonnaded top floor.
    loggia = (source.s === "tuff" || source.s === "cream") && source.l >= 4;
  const v2 = (x, z) => new T.Vector2(x, z);
  // The outline pushed outward, mitred at the corners, for ledges.
  function pushed(by) {
    const ring = [];
    for (let i = 0; i < b.n; i++) {
      const j = (i + b.n - 1) % b.n,
        k = (i + 1) % b.n;
      const x = b.p[i * 2],
        z = b.p[i * 2 + 1];
      let ax = x - b.p[j * 2],
        az = z - b.p[j * 2 + 1],
        bx = b.p[k * 2] - x,
        bz = b.p[k * 2 + 1] - z;
      const al = Math.hypot(ax, az) || 1,
        bl = Math.hypot(bx, bz) || 1;
      ax /= al;
      az /= al;
      bx /= bl;
      bz /= bl;
      let nx = az + bz,
        nz = -ax - bx;
      const nl = Math.hypot(nx, nz);
      if (nl < 1e-4) {
        nx = az;
        nz = -ax;
      } else {
        nx /= nl;
        nz /= nl;
      }
      const reach = by / Math.max(0.45, nx * az - nz * ax);
      ring.push(new T.Vector2(x + nx * reach, z + nz * reach));
    }
    return ring;
  }
  // Upright walls around a counter-clockwise ring, optionally capped.
  function prism(ring, y0, y1, strip = "plain", v1 = 1, capped = true) {
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length],
        length = Math.hypot(q.x - p.x, q.y - p.y);
      if (length < 0.01) return;
      out.wall(
        q.x, q.y, p.x, p.y, y0, y1, strip, 0, v1,
        (q.y - p.y) / length, -(q.x - p.x) / length,
      );
    });
    if (capped) out.cap(ring, y1);
  }
  // A box centred on (cx, cz), half sizes hu along (ux, uz) and hv across it.
  function box(cx, cz, ux, uz, hu, hv, y0, y1, capped = true) {
    const corner = (s, w) => v2(cx + ux * s - uz * w, cz + uz * s + ux * w);
    prism([corner(-hu, -hv), corner(hu, -hv), corner(hu, hv), corner(-hu, hv)], y0, y1, "plain", 1, capped);
  }
  // -------------------------------------------------------------------------
  // Near facades. Edges the camera sees up close (b.tiers, set in buildCity)
  // are built as real relief instead of the painted atlas:
  //   tier 2  the fronts round the square: recessed windows with stone
  //           surrounds, sills and hoods or pediments, deep arcades with
  //           voussoirs, imposts and rusticated piers, a colonnaded loggia,
  //           balconies, string courses and a carved frieze;
  //   tier 1  other walls inside the round: recessed windows with sills,
  //           plain deep arches, string courses;
  //   tier 0  far walls: the atlas, one quad per bay.
  // Openings keep the atlas glass (and the window shader's lit rooms and
  // blinds); everything else is plain stone under the world-tiled photo.
  // -------------------------------------------------------------------------
  const UP = [0, 1, 0],
    DOWN = [0, -1, 0],
    GLASS = 0xdde2e5,
    BASALT = 0x5f5955,
    IRON = 0x232527,
    haus = source.s === "haussmann",
    TOP = 1,
    BOTTOM = 2,
    LEFT = 4,
    RIGHT = 8,
    FRONT = 16,
    tuffy = source.s === "tuff" || source.s === "cream";
  let edgeTier = 0,
    edgeIndex = 0;
  const pane = (floor) => (PARIS ? out.rect("upper", ...PARIS_PANE, floor) : out.rect("upper", 89, 59, 167, 205, floor)),
    shopGlass = () => (PARIS ? out.rect("shop", ...PARIS_SHOP) : out.rect("shop", 28, 78, 228, 228));
  // Local frame on one outline edge a -> b: s runs left to right as seen from
  // outside (from b toward a), y is up, t points out of the wall.
  function edgeFrame(ax, az, bx, bz) {
    const L = Math.hypot(bx - ax, bz - az),
      dx = (ax - bx) / L,
      dz = (az - bz) / L,
      nx = (bz - az) / L,
      nz = -(bx - ax) / L;
    return {
      L,
      n: [nx, 0, nz],
      d: [dx, 0, dz],
      nd: [-dx, 0, -dz],
      // A direction given in (s, y, t) components, as a world vector.
      dir: (s, y, t) => [dx * s + nx * t, y, dz * s + nz * t],
      P: (s, y, t) => [bx + dx * s + nx * t, y, bz + dz * s + nz * t],
    };
  }
  // A quad parallel to the wall at depth t.
  function fq(F, s0, s1, y0, y1, t, rect = null, sd = 0) {
    if (s1 - s0 < 1e-3 || y1 - y0 < 1e-3) return;
    out.quad(F.P(s0, y0, t), F.P(s1, y0, t), F.P(s1, y1, t), F.P(s0, y1, t), F.n, rect, sd);
  }
  // A block standing out of the wall between t0 and t1: front, top, bottom
  // and both ends (skip bits drop faces nobody sees). No back face.
  function slab(F, s0, s1, y0, y1, t0, t1, skip = 0) {
    const P = F.P;
    out.fill("dressed");
    if (!(skip & FRONT)) fq(F, s0, s1, y0, y1, t1);
    out.dim(1.06);
    if (!(skip & TOP)) out.quad(P(s0, y1, t1), P(s1, y1, t1), P(s1, y1, t0), P(s0, y1, t0), UP);
    out.dim(0.6);
    if (!(skip & BOTTOM)) out.quad(P(s0, y0, t0), P(s1, y0, t0), P(s1, y0, t1), P(s0, y0, t1), DOWN);
    out.dim(0.8);
    if (!(skip & LEFT)) out.quad(P(s0, y0, t0), P(s0, y0, t1), P(s0, y1, t1), P(s0, y1, t0), F.nd);
    if (!(skip & RIGHT)) out.quad(P(s1, y0, t1), P(s1, y0, t0), P(s1, y1, t0), P(s1, y1, t1), F.d);
    out.dim(1);
    out.fill("plain");
  }
  // A wall band y0..y1 pierced by holes [s0, s1, h0, h1]: a pier between
  // holes, and the wall above and below each one.
  function pierced(F, y0, y1, holes) {
    out.tone(tone);
    let s = 0;
    for (const [a, c, h0, h1] of holes) {
      fq(F, s, a, y0, y1, 0);
      fq(F, a, c, y0, h0, 0);
      fq(F, a, c, h1, y1, 0);
      s = c;
    }
    fq(F, s, F.L, y0, y1, 0);
  }
  // The reveal of a punched opening: jambs, sill and head `depth` deep, lit
  // as from the sky (bright sill, dark head), with the glass at the back.
  function opening(F, s0, s1, y0, y1, depth, glass) {
    const P = F.P;
    out.tone(tone, 0.72);
    out.quad(P(s0, y0, 0), P(s0, y0, -depth), P(s0, y1, -depth), P(s0, y1, 0), F.d);
    out.quad(P(s1, y0, -depth), P(s1, y0, 0), P(s1, y1, 0), P(s1, y1, -depth), F.nd);
    out.tone(tone, 1.0);
    out.quad(P(s0, y0, 0), P(s1, y0, 0), P(s1, y0, -depth), P(s0, y0, -depth), UP);
    out.tone(tone, 0.5);
    out.quad(P(s0, y1, -depth), P(s1, y1, -depth), P(s1, y1, 0), P(s0, y1, 0), DOWN);
    if (glass) {
      out.tone(GLASS);
      fq(F, s0, s1, y0, y1, -depth, glass, out.fresh());
    }
    out.tone(tone);
  }
  // A triangular pediment over e0..e1 resting on y: tympanum and raking
  // cornices.
  function pediment(F, e0, e1, y) {
    const P = F.P,
      mid = (e0 + e1) / 2,
      apex = y + (e1 - e0) * 0.16,
      lip = 0.15,
      run = Math.hypot(mid - e0, apex - y),
      us = (mid - e0) / run,
      uy = (apex - y) / run;
    out.tone(tone, 0.92);
    out.face([...P(e0 + 0.1, y, 0.1), ...P(e1 - 0.1, y, 0.1), ...P(mid, apex - 0.04, 0.1)], F.n);
    out.fill("dressed");
    for (const side of [-1, 1]) {
      const foot = side < 0 ? e0 : e1;
      // Front band of the rake, then its top.
      out.tone(tone, 1.12);
      out.quad(P(foot, y, 0.2), P(mid, apex, 0.2), P(mid, apex + lip, 0.2), P(foot, y + lip, 0.2), F.n);
      out.tone(tone, 1.18);
      out.quad(P(foot, y + lip, 0.2), P(mid, apex + lip, 0.2), P(mid, apex + lip, 0), P(foot, y + lip, 0), F.dir(-uy * -side, us, 0));
    }
    out.fill("plain");
    out.tone(tone);
  }
  // Stone dressing of a window: projecting sill, then on rich fronts an
  // architrave and a cornice hood or a pediment.
  function dress(F, s0, s1, y0, y1, rich, hood) {
    out.tone(tone, 1.06);
    if (y0 > 0.3) slab(F, s0 - 0.14, s1 + 0.14, y0 - 0.12, y0, 0, 0.15);
    if (rich) {
      const w = 0.17,
        p = 0.07;
      out.tone(tone, 1.12);
      slab(F, s0 - w, s0, y0, y1, 0, p, BOTTOM | TOP);
      slab(F, s1, s1 + w, y0, y1, 0, p, BOTTOM | TOP);
      slab(F, s0 - w, s1 + w, y1, y1 + w, 0, p);
      if (hood) {
        const e0 = s0 - w - 0.14,
          e1 = s1 + w + 0.14,
          y = y1 + w;
        out.tone(tone, 1.08);
        slab(F, e0, e1, y + 0.05, y + 0.24, 0, 0.21);
        if (hood === "pediment") pediment(F, e0, e1, y + 0.24);
      }
    }
    out.tone(tone);
  }
  // A balcony on stone consoles with a balustrade, floor level y.
  function balcony(F, s0, s1, y) {
    const deep = 1.05,
      rail = y + 1.0;
    out.tone(tone, 1.04);
    slab(F, s0, s1, y - 0.2, y, 0, deep);
    out.tone(tone, 0.9);
    for (const c of [s0 + 0.28, s1 - 0.28]) slab(F, c - 0.11, c + 0.11, y - 0.6, y - 0.2, 0, deep * 0.75, TOP);
    out.tone(tone, 1.1);
    slab(F, s0, s1, rail, rail + 0.11, deep - 0.16, deep);
    slab(F, s0, s0 + 0.14, rail, rail + 0.11, 0, deep - 0.16, RIGHT);
    slab(F, s1 - 0.14, s1, rail, rail + 0.11, 0, deep - 0.16, LEFT);
    const count = Math.max(3, Math.round((s1 - s0) / 0.26));
    for (let k = 0; k < count; k++) {
      const c = s0 + 0.12 + ((s1 - s0 - 0.24) * (k + 0.5)) / count;
      slab(F, c - 0.05, c + 0.05, y, rail, deep - 0.13, deep - 0.03, TOP | BOTTOM);
    }
    for (const c of [s0 + 0.07, s1 - 0.07])
      for (let k = 1; k < 4; k++) {
        const t = ((deep - 0.16) * k) / 4;
        slab(F, c - 0.05, c + 0.05, y, rail, t - 0.05, t + 0.05, TOP | BOTTOM);
      }
    out.tone(tone);
  }
  // PARIS DC35 WORLD: a Haussmann wrought-iron balcony on a thin stone
  // slab, floor level y: top and bottom rails and balusters (every 0.55 m
  // on rich fronts, every 1.6 m otherwise), returned at both ends.
  function ironBalcony(F, s0, s1, y, rich, deep = 0.78) {
    out.tone(tone, 1.06);
    slab(F, s0, s1, y - 0.16, y, 0, deep, 0);
    out.tone(IRON);
    const rail = y + 1.0;
    slab(F, s0, s1, rail, rail + 0.06, deep - 0.08, deep, BOTTOM);
    slab(F, s0, s1, y + 0.1, y + 0.15, deep - 0.07, deep - 0.02, TOP | BOTTOM);
    if (rich) slab(F, s0, s1, rail - 0.22, rail - 0.18, deep - 0.07, deep - 0.02, TOP | BOTTOM);
    const step = rich ? 0.55 : 1.6,
      count = Math.max(2, Math.round((s1 - s0) / step));
    for (let k = 0; k <= count; k++) {
      const c = s0 + 0.04 + ((s1 - s0 - 0.08) * k) / count;
      slab(F, c - 0.025, c + 0.025, y, rail, deep - 0.065, deep - 0.025, TOP | BOTTOM | (rich ? 0 : LEFT | RIGHT));
    }
    for (const c of [s0 + 0.04, s1 - 0.04]) slab(F, c - 0.025, c + 0.025, rail, rail + 0.06, 0, deep - 0.08, BOTTOM);
    out.tone(tone);
  }
  // A low iron guard rail (garde-corps) across a French window.
  function guardRail(F, a, c, y) {
    out.tone(IRON);
    slab(F, a - 0.06, c + 0.06, y + 0.92, y + 0.97, 0.02, 0.1, BOTTOM);
    slab(F, a - 0.06, c + 0.06, y + 0.32, y + 0.36, 0.03, 0.08, TOP | BOTTOM | LEFT | RIGHT);
    out.tone(tone);
  }
  // Rusticated pier faces between s0 and s1: a basalt plinth, then stone
  // courses with sunk joints up to y1, and an impost block above when given.
  function rusticate(F, s0, s1, plinth, y1, impost) {
    if (s1 - s0 < 0.2) return;
    out.tone(BASALT);
    slab(F, s0, s1, 0, plinth, 0, 0.1, BOTTOM);
    out.tone(tone, 1.02);
    const count = Math.max(1, Math.round((y1 - plinth) / 0.62)),
      h = (y1 - plinth) / count;
    for (let k = 0; k < count; k++)
      slab(F, s0, s1, plinth + k * h + 0.035, plinth + (k + 1) * h - 0.035, 0, 0.05);
    if (impost) {
      out.tone(tone, 1.12);
      slab(F, s0 - 0.05, s1 + 0.05, y1, y1 + 0.34, 0, 0.15);
    }
    out.tone(tone);
  }
  // A ring of voussoirs round an arch centred on c, springing at `spring`.
  // Blocks alternate in projection and tone; the keystone stands out.
  function voussoirs(F, c, spring, r, count = 9, ring = 0.6) {
    const P = F.P;
    const at = (a, radius, t) => P(c + radius * Math.cos(a), spring + radius * Math.sin(a), t),
      // A sunk joint about 4 cm wide between neighbouring blocks.
      gap = 0.02 / r;
    out.fill("dressed");
    for (let j = 0; j < count; j++) {
      const hi = Math.PI - (j * Math.PI) / count - (j === 0 ? 0 : gap),
        lo = Math.PI - ((j + 1) * Math.PI) / count + (j === count - 1 ? 0 : gap),
        mid = (hi + lo) / 2,
        key = j === (count - 1) / 2,
        R = r + ring + (key ? 0.28 : 0),
        p = key ? 0.17 : j % 2 ? 0.08 : 0.12;
      out.tone(tone, key ? 1.18 : j % 2 ? 0.96 : 1.12);
      out.quad(at(hi, r, p), at(lo, r, p), at(lo, R, p), at(hi, R, p), F.n);
      out.dim(0.85);
      out.quad(at(lo, R, 0), at(hi, R, 0), at(hi, R, p), at(lo, R, p), F.dir(Math.cos(mid), Math.sin(mid), 0));
      out.dim(0.6);
      out.quad(at(hi, r, 0), at(lo, r, 0), at(lo, r, p), at(hi, r, p), F.dir(-Math.cos(mid), -Math.sin(mid), 0));
      out.dim(0.7);
      out.quad(at(hi, r, 0), at(hi, R, 0), at(hi, R, p), at(hi, r, p), F.dir(-Math.sin(hi), Math.cos(hi), 0));
      out.quad(at(lo, R, 0), at(lo, r, 0), at(lo, r, p), at(lo, R, p), F.dir(Math.sin(lo), -Math.cos(lo), 0));
    }
    out.fill("plain");
    out.tone(tone);
  }
  // Bays of an edge: count and width.
  const bayOf = (F) => {
    const count = Math.max(1, Math.round(F.L / style.bay));
    return [count, F.L / count];
  };
  // Festive light strings (Codex Request 18, after the Armenpress gallery of
  // 12 Dec 2026): warm white along each arch and its jambs, gold along the
  // upper colonnades. Thin ribbons standing a little proud of the stone,
  // kept apart from the stone so they draw unlit in their own batch, one
  // instance per building that follows it down when it collapses. The bulbs
  // are a repeating texture along each ribbon (u counts bulbs), so a straight
  // run is one quad however long it is.
  const glow = { position: [], color: [], uv: [], index: [] };
  function string(F, pts, t, hue, width = 0.2) {
    // Phones have no bloom, so their strings are wider instead, and wider
    // still with distance from the oval, so the museum's (100-170 m from the
    // lobby camera) stay about 2-3 px wide at 375x812.
    const [mx, , mz] = F.P(pts[0][0], 0, 0),
      far = Math.hypot(mx, mz),
      // (The roof line of breakable buildings stays thin: it is a marker.)
      grow = hue === BREAK_LIGHT ? (PHONE ? 1.4 : 1) : PHONE ? 1.6 * Math.max(1, far / 70) : Math.max(1, far / 140),
      half = (width / 2) * grow;
    // Gold is darker than warm white: lift it on desktop so its bulbs
    // still reach the bloom threshold.
    const k = hue === GOLD_LIGHT && !PHONE ? 1.6 : 1;
    let u = 0;
    for (let j = 0; j + 1 < pts.length; j++) {
      const [s0, y0] = pts[j],
        [s1, y1] = pts[j + 1],
        l = Math.hypot(s1 - s0, y1 - y0);
      if (l < 1e-3) continue;
      const ps = (-(y1 - y0) / l) * half,
        py = ((s1 - s0) / l) * half,
        base = glow.position.length / 3,
        u1 = u + l / BULB_SPACING;
      for (const [s, y, uu, v] of [[s0 - ps, y0 - py, u, 0], [s1 - ps, y1 - py, u1, 0], [s1 + ps, y1 + py, u1, 1], [s0 + ps, y0 + py, u, 1]]) {
        glow.position.push(...F.P(s, y, t));
        glow.color.push(hue.r * k, hue.g * k, hue.b * k);
        glow.uv.push(uu, v);
      }
      glow.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
      u = u1;
    }
  }
  // A straight run: one quad, the bulbs come from the texture.
  const run = (s0, y0, s1, y1) => [[s0, y0], [s1, y1]];
  // Up one jamb from foot, round the arch of radius r on c, down the other.
  // ry gives an elliptical head (the atlas arches of tier-0 fronts).
  function archLights(F, c, spring, r, foot, t, ry = r) {
    const arc = Array.from({ length: 9 }, (_, j) => {
      const a = Math.PI - (j * Math.PI) / 8;
      return [c + r * Math.cos(a), spring + ry * Math.sin(a)];
    });
    string(F, [...run(c - r, foot, c - r, spring).slice(0, -1), ...arc, ...run(c + r, spring, c + r, foot).slice(1)], t, ARCH_LIGHT);
  }
  // PLAYER-22 FACADE: a solid glowing patch (u at the bulb texture's bright
  // centre, so no beads): a convex polygon in the frame's (s, y) at depth t,
  // fanned from its first point. k scales the colour.
  function glowPoly(F, pts, t, hue, k = 1) {
    const base = glow.position.length / 3;
    for (const [ps, py] of pts) {
      glow.position.push(...F.P(ps, py, t));
      glow.color.push(hue.r * k, hue.g * k, hue.b * k);
      glow.uv.push(0.5, 0.5);
    }
    for (let j = 1; j + 1 < pts.length; j++) glow.index.push(base, base + j, base + j + 1);
  }
  // A five-pointed star of radius R, point up.
  function starLight(F, sc, yc, t, R, hue, k = 1) {
    const pts = [[sc, yc]];
    for (let j = 0; j <= 10; j++) {
      const a = Math.PI / 2 + (j * Math.PI) / 5,
        r = j % 2 ? R * 0.42 : R;
      pts.push([sc - r * Math.cos(a), yc + r * Math.sin(a)]);
    }
    glowPoly(F, pts, t, hue, k);
  }
  // Gold LED curtain: close vertical bead strands over s0..s1, y0..y1,
  // leaving out a disc (the dial) when given.
  function curtain(F, s0, s1, y0, y1, t, hole = null, gap = 0.3) {
    const n = Math.max(1, Math.round((s1 - s0) / gap));
    for (let k = 0; k <= n; k++) {
      const sk = s0 + ((s1 - s0) * k) / n;
      let cut = null;
      if (hole) {
        const dx = sk - hole[0];
        if (Math.abs(dx) < hole[2]) {
          const dy = Math.sqrt(hole[2] * hole[2] - dx * dx);
          cut = [hole[1] - dy, hole[1] + dy];
        }
      }
      const spans = cut ? [[y0, Math.min(y1, cut[0])], [Math.max(y0, cut[1]), y1]] : [[y0, y1]];
      for (const [a, c] of spans) if (c - a > 0.3) string(F, run(sk, a, sk, c), t, CURTAIN_LIGHT, 0.07);
    }
    // Cross strands make the net: its knots read as close points of light.
    const m = Math.max(1, Math.round((y1 - y0) / 0.42));
    for (let k = 0; k <= m; k++) {
      const yk = y0 + ((y1 - y0) * k) / m;
      let cut = null;
      if (hole) {
        const dy = yk - hole[1];
        if (Math.abs(dy) < hole[2]) {
          const dx = Math.sqrt(hole[2] * hole[2] - dy * dy);
          cut = [hole[0] - dx, hole[0] + dx];
        }
      }
      const spans = cut ? [[s0, Math.min(s1, cut[0])], [Math.max(s0, cut[1]), s1]] : [[s0, s1]];
      for (const [a, c] of spans) if (c - a > 0.3) string(F, run(a, yk, c, yk), t + 0.01, CURTAIN_LIGHT, 0.045);
    }
  }
  // Where the clock tower stands over this edge, if it does: the tower's
  // centre along the edge (s) and whether this edge faces the square.
  const towerFoot = (() => {
    if (!source.tower) return null;
    let cx = 0,
      cz = 0,
      best = Infinity;
    for (let i = 0; i < b.n; i++) {
      const d = Math.hypot(b.p[i * 2] - 60, b.p[i * 2 + 1] + 10);
      if (d < best) {
        best = d;
        cx = b.p[i * 2];
        cz = b.p[i * 2 + 1];
      }
    }
    const inward = Math.hypot(b.x - cx, b.z - cz);
    return { x: cx + ((b.x - cx) / inward) * 7, z: cz + ((b.z - cz) / inward) * 7, half: 3.6 };
  })();
  function towerBay(F) {
    if (!towerFoot) return null;
    const [ox, , oz] = F.P(0, 0, 0),
      [dx, , dz] = F.dir(1, 0, 0),
      rx = towerFoot.x - ox,
      rz = towerFoot.z - oz,
      at = rx * dx + rz * dz,
      depth = -(rx * F.n[0] + rz * F.n[2]),
      h = towerFoot.half;
    // The corner under the tower is cut in short edges: each takes the part
    // of the tower's width that falls on it.
    const s0 = Math.max(0, at - h),
      s1 = Math.min(F.L, at + h);
    if (depth < 0 || depth > 12 || s1 - s0 < 1.2) return null;
    // Toward the square (its middle is near the origin).
    const toward = -(towerFoot.x * F.n[0] + towerFoot.z * F.n[2]) / Math.hypot(towerFoot.x, towerFoot.z);
    return { s: at, s0, s1, front: toward > 0.5 };
  }
  // The curtain and stars down the facade under the tower, from the arcade
  // top to the cornice.
  function towerFront(F) {
    const bay = towerBay(F);
    if (!bay) return;
    const h = towerFoot.half,
      y0 = style.first + 0.15,
      y1 = eave - 0.25;
    curtain(F, bay.s0 + 0.15, bay.s1 - 0.15, y0, y1, 0.32);
    const rows = Math.max(2, Math.round((y1 - y0) / 4.2));
    for (let r = 0; r < rows; r++)
      for (const side of [-1, 0, 1]) {
        const ss = bay.s + side * h * 0.62;
        if ((r + side) % 2 || ss < bay.s0 + 0.7 || ss > bay.s1 - 0.7) continue;
        starLight(F, bay.s + side * h * 0.62, y0 + ((r + 0.5) * (y1 - y0)) / rows, 0.36, 0.75, ICE_LIGHT, PHONE ? 1 : 0.9);
      }
  }
  // One upper floor of windows from floor level y. f counts upper floors
  // from 0 (the first above the ground floor).
  function windowRow(F, y, f, rich) {
    const [count, bw] = bayOf(F),
      w = tuffy ? Math.min(1.9, bw * 0.36) : Math.min(1.5, bw * 0.42),
      h0 = y + (tuffy ? storey * 0.27 : Math.min(0.9, storey * 0.28)),
      // On tuff fronts the head stays low enough for a pediment.
      h1 = y + storey * (tuffy ? 0.72 : 0.8),
      depth = rich ? 0.34 : 0.26;
    // Balconies on the middle bays of some city blocks, every other floor.
    const balconies = !haus && rich && !tuffy && source.l >= 4 && f % 2 === 1 && f <= source.l - 3 && order % 3 !== 1,
      // Haussmann: French windows on every floor, continuous iron balconies
      // on the second and the top wall floor, guard rails elsewhere.
      runBalcony = haus && (f === 1 || (f === source.l - 2 && f > 1)),
      // The middle bay, and on long fronts a symmetric pair further out.
      middle = (k) => {
        const off = Math.abs(k - (count - 1) / 2);
        return (count >= 3 && off < 0.6) || (count >= 9 && Math.abs(off - Math.round(count / 4)) < 0.6);
      };
    const hood = rich ? (tuffy ? (f === 0 ? "pediment" : "cornice") : f === 0 ? "cornice" : null) : null;
    const holes = [];
    for (let k = 0; k < count; k++) {
      const c = (k + 0.5) * bw,
        door = haus || (balconies && middle(k));
      holes.push([c - w / 2, c + w / 2, door ? y + 0.05 : h0, h1, door]);
    }
    pierced(F, y, y + storey, holes);
    for (const [a, c, lo, hi, door] of holes) {
      opening(F, a, c, lo, hi, depth, pane(f + 1));
      dress(F, a, c, lo, hi, rich, hood);
      if (haus) {
        if (!runBalcony) guardRail(F, a, c, y);
      } else if (door) balcony(F, a - 0.45, c + 0.45, y + 0.05);
    }
    if (runBalcony) ironBalcony(F, 0.15, F.L - 0.15, y + 0.05, rich);
  }
  // Colonnaded top floor of the tuff ensemble: deep loggia bays with a
  // window in the back wall, a balustrade, engaged half columns on the piers.
  function loggiaRow(F, y, rich) {
    const [count, bw] = bayOf(F),
      pier = Math.min(1.15, bw * 0.24),
      o0 = y + 0.15,
      o1 = eave - 1.25,
      deep = 1.5,
      holes = [];
    for (let k = 0; k < count; k++) {
      const c = (k + 0.5) * bw;
      holes.push([c - (bw - pier) / 2, c + (bw - pier) / 2, o0, o1]);
    }
    pierced(F, y, eave, holes);
    for (const [a, c] of holes) {
      opening(F, a, c, o0, o1, deep, null);
      const mid = (a + c) / 2;
      out.tone(tone, 0.7);
      fq(F, a, c, o0, o1, -deep);
      out.tone(GLASS);
      fq(F, mid - 0.7, mid + 0.7, o0 + 0.3, o1 - 0.4, -deep + 0.02, pane(source.l), out.fresh());
      // PLAYER-22 FACADE: the loggia lit from within, warm round its window.
      const lk = PHONE ? 0.35 : 0.13,
        lt = -deep + 0.05;
      glowPoly(F, [[a, o0 + 1.07], [mid - 0.7, o0 + 1.07], [mid - 0.7, o1], [a, o1]], lt, AMBER_GLOW, lk);
      glowPoly(F, [[mid + 0.7, o0 + 1.07], [c, o0 + 1.07], [c, o1], [mid + 0.7, o1]], lt, AMBER_GLOW, lk);
      glowPoly(F, [[mid - 0.7, o1 - 0.4], [mid + 0.7, o1 - 0.4], [mid + 0.7, o1], [mid - 0.7, o1]], lt, AMBER_GLOW, lk);
      out.tone(tone, 1.08);
      if (rich) {
        slab(F, a, c, o0, o0 + 0.16, -0.42, -0.06, LEFT | RIGHT);
        slab(F, a, c, o0 + 0.95, o0 + 1.07, -0.42, -0.06, LEFT | RIGHT);
        const n = Math.max(3, Math.round((c - a) / 0.3));
        for (let k = 0; k < n; k++) {
          const s = a + ((c - a) * (k + 0.5)) / n;
          slab(F, s - 0.055, s + 0.055, o0 + 0.16, o0 + 0.95, -0.3, -0.18, TOP | BOTTOM);
        }
      } else slab(F, a, c, o0, o0 + 1.0, -0.35, -0.1, LEFT | RIGHT);
    }
    if (rich) {
      // Engaged half columns on the piers between bays, on bases, under
      // capitals that carry the frieze.
      const angle = Math.atan2(F.n[2], F.n[0]),
        r = Math.min(0.3, pier * 0.28);
      for (let k = 1; k < count; k++) {
        const s = k * bw,
          [cx, , cz] = F.P(s, 0, 0);
        out.tone(tone, 1.06);
        slab(F, s - r - 0.12, s + r + 0.12, o0, o0 + 0.34, 0, r + 0.12);
        out.column(cx, cz, o0 + 0.34, o1 - 0.3, r, 6, angle - Math.PI / 2, angle + Math.PI / 2);
        out.tone(tone, 1.14);
        slab(F, s - r - 0.16, s + r + 0.16, o1 - 0.3, o1, 0, r + 0.16);
        string(F, run(s, o0 + 0.4, s, o1 - 0.35), r + 0.05, GOLD_LIGHT, 0.18);
      }
    } else for (const [a, c] of holes) for (const s of [a, c]) string(F, run(s, o0 + 1.1, s, o1), 0.05, GOLD_LIGHT, 0.18);
    // A gold line along the frieze over the colonnade.
    string(F, run(0.1, o1 + 0.2, F.L - 0.1, o1 + 0.2), 0.06, GOLD_LIGHT, 0.24);
    out.tone(tone);
  }
  // Two-storey street arcade of the tuff ensemble: deep round arches on
  // piers, a darker soffit, a glazed screen set at the back.
  function arcadeRow(F, rich) {
    const [count, bw] = bayOf(F),
      P = F.P,
      pier = Math.min(1.6, bw * 0.3),
      r = (bw - pier) / 2,
      crown = style.first - 1.25,
      spring = crown - r,
      D = rich ? 2.4 : 1.6,
      segments = rich ? 10 : 6,
      top = style.first;
    const piers = [];
    let last = 0;
    for (let k = 0; k < count; k++) {
      const sL = k * bw,
        sR = sL + bw,
        o0 = sL + pier / 2,
        o1 = sR - pier / 2,
        c = (o0 + o1) / 2;
      piers.push([last, o0]);
      last = o1;
      const arc = [];
      for (let j = 0; j <= segments; j++) {
        const a = Math.PI - (j * Math.PI) / segments;
        arc.push([c + r * Math.cos(a), spring + r * Math.sin(a), a]);
      }
      const inner = arc.slice(1, -1).map(([s, y]) => [s, y]);
      out.tone(tone);
      out.face(
        [[sL, 0], [o0, 0], [o0, spring], ...inner, [o1, spring], [o1, 0], [sR, 0], [sR, top], [sL, top]]
          .flatMap(([s, y]) => P(s, y, 0)),
        F.n,
      );
      out.tone(tone, 0.78);
      out.quad(P(o0, 0, 0), P(o0, 0, -D), P(o0, spring, -D), P(o0, spring, 0), F.d);
      out.quad(P(o1, 0, -D), P(o1, 0, 0), P(o1, spring, 0), P(o1, spring, -D), F.nd);
      out.tone(tone, 0.58);
      for (let j = 0; j < segments; j++) {
        const [sa, ya] = arc[j],
          [sb, yb] = arc[j + 1],
          m = Math.PI - ((j + 0.5) * Math.PI) / segments;
        out.quad(P(sa, ya, 0), P(sb, yb, 0), P(sb, yb, -D), P(sa, ya, -D), F.dir(-Math.cos(m), -Math.sin(m), 0));
      }
      // Back wall in the shade of the arcade, with a shopfront below and a
      // mezzanine window in the arch head.
      out.tone(tone, 0.68);
      out.face(
        [[o0, 0], [o1, 0], [o1, spring], ...inner.slice().reverse(), [o0, spring]].flatMap(([s, y]) => P(s, y, -D)),
        F.n,
      );
      const g0 = Math.min(4.3, spring - 1.3);
      out.tone(GLASS);
      fq(F, o0 + 0.3, o1 - 0.3, 0, g0, -D + 0.04, shopGlass(), out.fresh());
      fq(F, o0 + 0.5, o1 - 0.5, g0 + 0.55, spring + r * 0.45, -D + 0.04, pane(1), out.fresh());
      out.tone(tone, 0.8);
      slab(F, o0 + 0.2, o1 - 0.2, g0, g0 + 0.55, -D, -D + 0.12);
      if (rich) voussoirs(F, c, spring, r);
      archLights(F, c, spring, r + 0.07, 0.6, 0.22);
      // PLAYER-22 FACADE: the arch under the clock tower glows amber.
      const portal = towerBay(F);
      if (portal?.front && c >= portal.s0 && c <= portal.s1 && Math.abs(c - portal.s) <= bw)
        glowPoly(F, [[o0, 0], [o1, 0], [o1, spring], ...inner.slice().reverse(), [o0, spring]], -D + 0.08, AMBER_GLOW, PHONE ? 0.6 : 0.22);
    }
    piers.push([last, F.L]);
    if (rich) for (const [s0, s1] of piers) rusticate(F, s0, s1, 0.5, spring - 0.34, true);
    out.tone(tone);
  }
  // Street floor of the city blocks: shop windows under sign bands.
  function shopRow(F, rich) {
    const [count, bw] = bayOf(F),
      w = bw - (rich ? 0.95 : 0.8),
      y0 = 0.42,
      y1 = style.first - 1.2,
      holes = [],
      piers = [];
    let last = 0;
    for (let k = 0; k < count; k++) {
      const c = (k + 0.5) * bw;
      holes.push([c - w / 2, c + w / 2, y0, y1]);
      piers.push([last, c - w / 2]);
      last = c + w / 2;
    }
    piers.push([last, F.L]);
    pierced(F, 0, style.first, holes);
    for (const [a, c] of holes) {
      opening(F, a, c, y0, y1, 0.42, shopGlass());
      if (haus) {
        // PARIS DC41 STYLE: the atlas shop's fascia flat on the wall and its
        // awning tilted out over the window (two quads), one seed, so the
        // wall shader paints this shop's colours and sign on both.
        const sd = out.fresh(),
          f0 = y1 + 0.12,
          f1 = f0 + 0.6,
          drop = 0.7,
          reach = 1.0,
          L = Math.hypot(drop, reach);
        out.tone(tone);
        fq(F, a - 0.12, c + 0.12, f0, f1, 0.08, out.rect("shop", 4, 75, 252, 104), sd);
        out.quad(
          F.P(a - 0.1, f0 - drop, reach), F.P(c + 0.1, f0 - drop, reach), F.P(c + 0.1, f0, 0.06), F.P(a - 0.1, f0, 0.06),
          F.dir(0, reach / L, drop / L), out.rect("shop", 6, 107, 250, 139), sd,
        );
        continue;
      }
      if (rich) {
        out.tone(tone, 0.86);
        slab(F, a - 0.08, c + 0.08, y1 + 0.14, y1 + 0.62, 0, 0.07);
      }
    }
    if (rich) for (const [s0, s1] of piers) rusticate(F, s0, s1, 0.42, style.first - 0.3, false);
    else {
      out.tone(BASALT);
      for (const [s0, s1] of piers) if (s1 - s0 > 0.2) slab(F, s0, s1, 0, 0.42, 0, 0.06, BOTTOM);
    }
    out.tone(tone);
  }
  // Floor courses, and on rich fronts the carved frieze under the cornice.
  function bands(F, rich, from) {
    const lift = (edgeIndex % 2) * 0.004;
    out.tone(tone, 1.08);
    for (let f = Math.max(1, from); f < source.l - 1; f++) {
      const y = style.first + f * storey + lift,
        strong = loggia && f === source.l - 2;
      slab(F, -0.1, F.L + 0.1, y - (strong ? 0.12 : 0.06), y + 0.14, 0, strong ? 0.2 : 0.11);
    }
    if (rich && !grand) {
      const y0 = eave - 1.0 + lift,
        y1 = eave - 0.42,
        tiles = Math.max(1, Math.round(F.L / ((y1 - y0) * 2)));
      out.tone(tone, 1.04);
      slab(F, -0.1, F.L + 0.1, y0, y1, 0, 0.1, FRONT);
      fq(F, -0.1, 0, y0, y1, 0.1);
      fq(F, F.L, F.L + 0.1, y0, y1, 0.1);
      const frieze = out.rect("frieze", GUTTER, 0, STRIP - GUTTER, STRIP);
      for (let k = 0; k < tiles; k++) fq(F, (F.L * k) / tiles, (F.L * (k + 1)) / tiles, y0, y1, 0.1, frieze);
    }
    out.tone(tone);
  }
  // A whole near edge from the ground (or from y0 for porch upper floors).
  function richUpper(F, y0, rich) {
    // The museum's frieze over its arcade is blank stone.
    if (grand) return pierced(F, y0, eave, []);
    const from = Math.round((y0 - style.first) / storey);
    for (let f = from; f < source.l - 1; f++) {
      const y = style.first + f * storey;
      if (loggia && f === source.l - 2) loggiaRow(F, y, rich);
      else windowRow(F, y, f, rich);
    }
  }

  // Upper floors of one edge between y0 and the eave, bay by bay.
  function upperWall(ax, az, bx, bz, nx, nz, y0, v0) {
    const length = Math.hypot(bx - ax, bz - az),
      bays = Math.max(1, Math.round(length / style.bay)),
      windowed = length > style.bay * 0.6;
    if (edgeTier && windowed) {
      const F = edgeFrame(ax, az, bx, bz);
      richUpper(F, y0, edgeTier === 2);
      bands(F, edgeTier === 2, Math.round((y0 - style.first) / storey));
      towerFront(F);
      return;
    }
    // PARIS DC41 STYLE: a third of the Haussmann blocks take the second bay
    // design, and the seeds carry the top wall floor for the balconies.
    const upperStrip = haus && order % 3 === 1 ? "upper2" : style.upper;
    if (haus) out.lift(Math.max(1, source.l - 2));
    // DC44 FACADE: Dubai seeds carry the top wall floor (mod 128) and one of
    // eight facade designs per building (/ 128), so a block reads as one
    // design with a crown; fract(seed) stays the per-bay random.
    if (DUBAI) out.lift(Math.min(127, Math.max(1, source.l - 2)) + 128 * (Math.imul(order + 1, 2654435761) >>> 29));
    for (let bay = 0; bay < bays; bay++) {
      const sx = ax + ((bx - ax) * bay) / bays,
        sz = az + ((bz - az) * bay) / bays,
        ex = ax + ((bx - ax) * (bay + 1)) / bays,
        ez = az + ((bz - az) * (bay + 1)) / bays;
      if (loggia && windowed && eave - storey > y0 + 1) {
        out.wall(ex, ez, sx, sz, y0, eave - storey, style.upper, v0, source.l - 2, nx, nz);
        out.wall(ex, ez, sx, sz, eave - storey, eave, "loggia", 0, 1, nx, nz);
      } else
        out.wall(
          ex, ez, sx, sz, y0, eave,
          windowed && !grand ? upperStrip : "plain", v0, source.l - 1, nx, nz,
        );
    }
    out.lift(0);
  }
  // A loggia on one edge: piers at the ends, a recessed back wall with doors,
  // and columns under a beam or piers under arches on the wall line.
  function porch(ax, az, bx, bz, nx, nz, length, spec) {
    const dx = (bx - ax) / length,
      dz = (bz - az) / length;
    const at = (s, inset) => v2(ax + dx * s - nx * inset, az + dz * s - nz * inset);
    const s0 = spec.margin,
      s1 = length - spec.margin,
      run = s1 - s0,
      high = spec.high ?? style.first + (spec.storeys - 1) * storey,
      deep = spec.depth;
    const S = at(s0, 0),
      E = at(s1, 0),
      Si = at(s0, deep),
      Ei = at(s1, deep);
    out.tone(tone);
    out.wall(S.x, S.y, ax, az, 0, high, "plain", 0, 2, nx, nz);
    out.wall(bx, bz, E.x, E.y, 0, high, "plain", 0, 2, nx, nz);
    upperWall(ax, az, bx, bz, nx, nz, high, spec.storeys - 1);
    // The back wall sits in shade, so tint it down a little.
    out.tone(tone, 0.88);
    const bays = Math.max(1, Math.round(run / style.bay));
    // Arch layout along the run: pier centres, and for each bay its radius
    // and springing. spec.centre widens the middle bay of an odd count;
    // spec.crown sets the other crowns lower than the ceiling.
    const posts = Math.max(spec.arches ? 1 : 2, Math.round(run / spec.pitch)),
      half = 0.6,
      mid = spec.centre && posts % 2 ? (posts - 1) / 2 : -1,
      weights = Array.from({ length: posts }, (_, k) => (k === mid ? spec.centre : 1)),
      unit = (run - 2 * half) / weights.reduce((a, w) => a + w, 0),
      piers = [s0 + half];
    weights.forEach((w) => piers.push(piers.at(-1) + w * unit));
    const arches = weights.map((w, k) => {
      const radius = (piers[k + 1] - piers[k]) / 2 - half,
        crown = k === mid || spec.crown === undefined ? high - 0.7 : spec.crown;
      return { centre: (piers[k] + piers[k + 1]) / 2, radius, spring: crown - radius };
    });
    if (edgeTier && spec.voids) {
      // Behind each arch a single tall void up to the springing, its back in
      // deep shade, as the arches read in A13-5 (no shopfronts or windows).
      const F = edgeFrame(Si.x, Si.y, Ei.x, Ei.y),
        holes = arches
          .map(({ centre, radius, spring }) => [s1 - centre - radius - 0.1, s1 - centre + radius + 0.1, 0, spring + radius - 0.05])
          .reverse();
      pierced(F, 0, high, holes);
      for (const [a, c, lo, hi] of holes) {
        opening(F, a, c, lo, hi, 1.4, null);
        out.tone(0x2b2724);
        fq(F, a, c, lo, hi, -1.4);
        out.tone(tone);
      }
    } else if (edgeTier) {
      // Back wall under the loggia: tall glazed doors with a window over
      // each, then the upper storeys of the loggia as real window rows.
      const rich = edgeTier === 2,
        F = edgeFrame(Si.x, Si.y, Ei.x, Ei.y),
        [count, bw] = bayOf(F),
        doors = [],
        lights = [],
        split = Math.min(4.9, style.first * 0.55);
      for (let k = 0; k < count; k++) {
        const c = (k + 0.5) * bw;
        doors.push([c - 1.0, c + 1.0, 0, split - 0.5]);
        lights.push([c - 0.85, c + 0.85, split + 0.45, style.first - 0.9]);
      }
      pierced(F, 0, split, doors);
      pierced(F, split, style.first, lights);
      for (const [a, c, lo, hi] of doors) {
        opening(F, a, c, lo, hi, 0.3, shopGlass());
        if (rich) {
          out.tone(tone, 1.1);
          slab(F, a - 0.16, c + 0.16, hi, hi + 0.2, 0, 0.08);
          out.tone(tone);
        }
      }
      for (const [a, c, lo, hi] of lights) {
        opening(F, a, c, lo, hi, 0.3, pane(1));
        dress(F, a, c, lo, hi, rich, null);
      }
      for (let f = 0; f < spec.storeys - 1; f++) windowRow(F, style.first + f * storey, f, rich);
      // A loggia taller than its storeys: close the back wall up to its ceiling.
      const filled = style.first + (spec.storeys - 1) * storey;
      if (high > filled + 0.01) pierced(F, filled, high, []);
    }
    for (let k = 0; k < bays && !edgeTier; k++) {
      const p = at(s0 + (run * k) / bays, deep),
        q = at(s0 + (run * (k + 1)) / bays, deep);
      out.wall(q.x, q.y, p.x, p.y, 0, style.first, style.ground, 0, 1, nx, nz);
      if (high > style.first)
        out.wall(q.x, q.y, p.x, p.y, style.first, high, style.upper, 0, spec.storeys - 1, nx, nz);
    }
    out.tone(tone, 0.8);
    out.wall(Si.x, Si.y, S.x, S.y, 0, high, "plain", 0, 2, dx, dz);
    out.wall(E.x, E.y, Ei.x, Ei.y, 0, high, "plain", 0, 2, -dx, -dz);
    out.cap([S, E, Ei, Si], high, -1);
    out.tone(tone, 1.05);
    if (!spec.arches) {
      // Beam on the wall line, then a column between every pair of bays.
      const beam = 1.1,
        Sb = at(s0, beam),
        Eb = at(s1, beam);
      out.wall(E.x, E.y, S.x, S.y, high - beam, high, "plain", 0.1, 0.3, nx, nz);
      out.wall(Sb.x, Sb.y, Eb.x, Eb.y, high - beam, high, "plain", 0.1, 0.3, -nx, -nz);
      out.cap([S, E, Eb, Sb], high - beam, -1);
      const foot = 0.45,
        head = high - beam - 0.4;
      for (let k = 0; k <= posts; k++) {
        const c = at(s0 + 0.7 + ((run - 1.4) * k) / posts, 0.6);
        box(c.x, c.y, dx, dz, 0.62, 0.62, 0, foot);
        box(c.x, c.y, dx, dz, 0.64, 0.64, head, high - beam, false);
        out.cap(
          [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, w]) =>
            v2(c.x + (dx * s - dz * w) * 0.64, c.y + (dz * s + dx * w) * 0.64),
          ),
          head,
          -1,
        );
        out.column(c.x, c.y, foot, head, 0.42, 8);
      }
      // A step along the front.
      out.tone(tone, 0.95);
      const St = at(s0, -0.9),
        Et = at(s1, -0.9);
      out.wall(Et.x, Et.y, St.x, St.y, 0, 0.3, "plain", 0.1, 0.2, nx, nz);
      out.cap([St, Et, E, S], 0.3);
      return;
    }
    // Arcade: piers carry round arches, the spandrels fill up to the ceiling.
    const thick = 0.9,
      segments = 8;
    const point = (s, y, inset) => {
      const p = at(s, inset);
      return [p.x, y, p.y];
    };
    const P3 = point;
    const front = edgeFrame(ax, az, bx, bz);
    // A pier stands as high as the lower of the two arches it carries.
    const pierTop = piers.map((_, k) =>
      Math.min(arches[k - 1]?.spring ?? Infinity, arches[k]?.spring ?? Infinity),
    );
    piers.forEach((u, k) => {
      const c = at(u, thick / 2);
      box(c.x, c.y, dx, dz, half, thick / 2, 0, pierTop[k], false);
      if (edgeTier === 2) {
        // Impost blocks where the arches spring.
        const s = length - u;
        out.tone(tone, 1.14);
        slab(front, s - half - 0.08, s + half + 0.08, pierTop[k] - 0.34, pierTop[k], 0, 0.14);
        out.tone(tone, 1.05);
      }
    });
    arches.forEach(({ centre, radius, spring }, k) => {
      const left = k === 0 ? s0 : piers[k],
        right = k === posts - 1 ? s1 : piers[k + 1],
        lowL = pierTop[k],
        lowR = pierTop[k + 1],
        o0 = centre - radius,
        o1 = centre + radius;
      const arc = [];
      for (let j = 0; j <= segments; j++) {
        const a = Math.PI - (j * Math.PI) / segments;
        arc.push([centre + radius * Math.cos(a), spring + radius * Math.sin(a), a]);
      }
      // A taller arch than its piers rises on jambs above them.
      const outline = [[left, lowL], [o0, lowL], ...arc.map(([s, y]) => [s, y]), [o1, lowR], [right, lowR], [right, high], [left, high]]
        .filter(([s, y], i, all) => i === 0 || Math.hypot(s - all[i - 1][0], y - all[i - 1][1]) > 1e-3);
      for (const [inset, side] of [[0, 1], [thick, -1]])
        out.face(outline.flatMap(([s, y]) => point(s, y, inset)), [nx * side, 0, nz * side]);
      // The soffit is in shade on near fronts, under a ring of voussoirs.
      if (edgeTier) out.tone(tone, 0.6);
      for (let j = 0; j < segments; j++) {
        const [sa, ya] = arc[j],
          [sb, yb, a] = arc[j + 1],
          m = a + Math.PI / segments / 2;
        out.face(
          [...point(sa, ya, 0), ...point(sb, yb, 0), ...point(sb, yb, thick), ...point(sa, ya, thick)],
          [-dx * Math.cos(m), -Math.sin(m), -dz * Math.cos(m)],
        );
      }
      if (spring > lowL + 1e-3) out.quad(P3(o0, lowL, 0), P3(o0, spring, 0), P3(o0, spring, thick), P3(o0, lowL, thick), [dx, 0, dz]);
      if (spring > lowR + 1e-3) out.quad(P3(o1, lowR, thick), P3(o1, spring, thick), P3(o1, spring, 0), P3(o1, lowR, 0), [-dx, 0, -dz]);
      if (edgeTier === 2) voussoirs(front, length - centre, spring, radius, k === mid ? 13 : 9, Math.min(0.55, half * 0.9));
      // On every tier: the museum is far from the oval, often tier 0 on phones.
      archLights(front, length - centre, spring, radius + 0.07, 0.6, 0.24);
      out.tone(tone, 1.05);
    });
    if (spec.pediment && mid >= 0) {
      // A low pediment over the central bay, rising from the parapet that
      // stands on the cornice (grand: 1.4 m wall plus coping, 1.1 m out).
      const c = length - arches[mid].centre,
        w = arches[mid].radius * 2.6,
        y = top + 0.8 + 1.54,
        apex = y + spec.pediment,
        F = front;
      // Tympanum a shade darker, under a raking cornice that stands out
      // 0.3 m with a shaded soffit, so the gable reads in daylight.
      out.tone(tone, 0.94);
      out.face([...F.P(c - w, y, 1.15), ...F.P(c + w, y, 1.15), ...F.P(c, apex, 1.15)], F.n);
      out.tone(tone, 0.9);
      out.face([...F.P(c - w, y, 0.55), ...F.P(c + w, y, 0.55), ...F.P(c, apex, 0.55)], F.n.map((v) => -v));
      const band = 0.4;
      for (const side of [-1, 1]) {
        const foot = c + side * w,
          rake = Math.hypot(w, spec.pediment),
          up = F.dir((side * spec.pediment) / rake, w / rake, 0);
        out.tone(tone, 1.22);
        out.quad(F.P(foot, y - band, 1.45), F.P(c, apex - band, 1.45), F.P(c, apex, 1.45), F.P(foot, y, 1.45), F.n);
        out.tone(tone, 1.3);
        out.quad(F.P(foot, y, 1.45), F.P(c, apex, 1.45), F.P(c, apex, 0.5), F.P(foot, y, 0.5), up);
        out.tone(tone, 0.55);
        out.quad(F.P(foot, y - band, 1.15), F.P(c, apex - band, 1.15), F.P(c, apex - band, 1.45), F.P(foot, y - band, 1.45), up.map((v) => -v));
      }
      out.tone(tone);
    }
    if (spec.pavilion && edgeTier) {
      // Frieze over the arches (A13-5): a small window over each side arch,
      // and a roundel either side of the central arch's shoulders.
      const F = front,
        lo = spec.crown + 1.4,
        hi = lo + 1.1,
        glass = pane(2);
      arches.forEach(({ centre }, k) => {
        if (k === mid) return;
        const c = length - centre;
        out.tone(GLASS);
        fq(F, c - 0.55, c + 0.55, lo, hi, 0.03, glass, out.fresh());
        dress(F, c - 0.55, c + 0.55, lo, hi, edgeTier === 2, null);
      });
      if (mid >= 0) {
        const { centre, radius, spring } = arches[mid],
          y = lo + 0.55,
          ring = radius + 0.6,
          shoulder = Math.sqrt(Math.max(0, ring * ring - (y - spring) ** 2)),
          side = arches[mid + 1].centre - centre - 0.55,
          r = Math.min(0.8, (side - shoulder) / 2 - 0.2),
          dot = out.rect("dressed", 100, 100, 140, 140);
        for (const sign of [-1, 1]) {
          const c = F.P(length - centre + sign * (shoulder + side) / 2, y, 0);
          // Moulded ring, sunk field, raised boss: three discs on one centre.
          for (const [rr, t, shade] of [[r, 0.05, 1.16], [r * 0.74, 0.07, 0.9], [r * 0.32, 0.12, 1.22]]) {
            out.tone(tone, shade);
            out.disc([c[0] + F.n[0] * t, y, c[2] + F.n[2] * t], F.d, F.n, rr, dot, 16);
          }
        }
      }
      out.tone(tone);
    }
  }

  // One end pavilion of the museum (pavilionShape): plain sides, the front
  // with three round-headed openings, plinth, pilasters, frieze, cornice and
  // a low attic round its open edges, and a flat roof.
  function wing({ ring, open, front, edge }) {
    const W = PORCHES.gallery.pavilion,
      ph = W.top,
      deep = 0.5,
      tier = stone ? (b.tiers?.[edge] ?? 0) : 0,
      corners = ring.map(([x, z]) => v2(x, z));
    for (const e of open) {
      const [ax, az] = ring[e],
        [bx, bz] = ring[(e + 1) % ring.length],
        length = Math.hypot(bx - ax, bz - az),
        Fe = edgeFrame(ax, az, bx, bz);
      if (length < 0.05) continue;
      out.tone(tone);
      if (e !== front || !tier) out.wall(bx, bz, ax, az, 0, ph, "plain", 0, 2, (bz - az) / length, -(bx - ax) / length);
      else {
        const Fp = Fe,
          L = length,
          w = L / W.bays,
          r = Math.min(0.95, w * 0.3),
          holes = [];
        for (let k = 0; k < W.bays; k++) {
          const c = (k + 0.5) * w;
          holes.push([c - r, c + r, 0.5, W.spring + r + 0.25]);
        }
        pierced(Fp, 0, ph, holes);
        for (const [a, c, lo, hi] of holes) {
          const m = (a + c) / 2,
            arc = [];
          for (let j = 0; j <= 8; j++) {
            const ang = Math.PI - (j * Math.PI) / 8;
            arc.push([m + r * Math.cos(ang), W.spring + r * Math.sin(ang), ang]);
          }
          // Wall over the round head, then jambs, sill and curved soffit,
          // the back in deep shade like the arcade's voids.
          out.face([...Fp.P(a, hi, 0), ...arc.flatMap(([s, y]) => Fp.P(s, y, 0)), ...Fp.P(c, hi, 0)], Fp.n);
          out.tone(tone, 0.72);
          out.quad(Fp.P(a, lo, 0), Fp.P(a, lo, -deep), Fp.P(a, W.spring, -deep), Fp.P(a, W.spring, 0), Fp.d);
          out.quad(Fp.P(c, lo, -deep), Fp.P(c, lo, 0), Fp.P(c, W.spring, 0), Fp.P(c, W.spring, -deep), Fp.nd);
          out.tone(tone, 1.0);
          out.quad(Fp.P(a, lo, 0), Fp.P(c, lo, 0), Fp.P(c, lo, -deep), Fp.P(a, lo, -deep), UP);
          out.tone(tone, 0.55);
          for (let j = 0; j < 8; j++) {
            const [sa, ya] = arc[j],
              [sb, yb, ang] = arc[j + 1],
              q = ang + Math.PI / 16;
            out.quad(Fp.P(sa, ya, 0), Fp.P(sb, yb, 0), Fp.P(sb, yb, -deep), Fp.P(sa, ya, -deep), Fp.dir(-Math.cos(q), -Math.sin(q), 0));
          }
          out.tone(0x2b2724);
          out.face([...Fp.P(a, lo, -deep), ...Fp.P(c, lo, -deep), ...[...arc].reverse().flatMap(([s, y]) => Fp.P(s, y, -deep))], Fp.n);
          out.tone(tone);
          if (tier === 2) voussoirs(Fp, m, W.spring, r, 7, 0.32);
          archLights(Fp, m, W.spring, r + 0.06, 0.6, 0.2);
        }
        out.tone(tone, 1.06);
        for (const s of [0, L - 0.55]) slab(Fp, s, s + 0.55, 0.5, ph - 1.2, 0, 0.1, BOTTOM);
      }
      // Plinth, frieze and cornice on every open side; the short return
      // takes only the cornice.
      const L = length,
        wide = L > 2;
      out.tone(BASALT);
      if (wide) slab(Fe, -0.02, L + 0.02, 0, 0.5, 0, 0.08, BOTTOM);
      out.tone(tone, 1.04);
      if (wide) slab(Fe, -0.05, L + 0.05, ph - 1.2, ph - 0.5, 0, 0.12);
      out.tone(tone, 1.12);
      slab(Fe, -0.25, L + 0.25, ph - 0.5, ph, 0, 0.5);
      // The attic, standing just inside the edge under a coping.
      out.tone(tone, 1.02);
      slab(Fe, 0.1, L - 0.1, ph, ph + 0.8, -0.3, -0.05, BOTTOM);
      out.tone(tone, 1.18);
      slab(Fe, 0, L, ph + 0.8, ph + 0.94, -0.35, 0.05);
    }
    out.tone(ROOF_TONES[1]);
    out.cap(corners, ph);
    out.tone(tone);
  }

  // DC45 BLOCKS: Downtown Dubai blocks in real relief on the edges the
  // camera sees (tier 1 or 2; the far LOD and District view drop them with
  // the tiers). Sand mid-rises: a podium cornice, a slab ledge per storey,
  // staggered two-bay balconies with glass balustrades and, on the top
  // storey, a shade slab over them. Glass towers: aluminium fins on the bay
  // lines and, on some, corner balconies stacked up the front. Both: a shop
  // canopy over the podium, a deeper entrance canopy on the longest seen
  // front, a deep shadow band under the cornice and a set-back screen over
  // the parapet. All of it is in the building geometry, so it cracks,
  // sinks and falls with the walls (nothing is left floating).
  const dubaiBlock = DUBAI && !source.k && !source.tower && top > 6,
    dubaiDesign = Math.imul(order + 1, 2654435761) >>> 29,
    warmBlock = ((tone >> 16) & 255) - (tone & 255) > 24;
  let dubaiEntrance = -1;
  if (dubaiBlock) {
    let best = 0;
    for (let i = 0; i < b.n; i++) {
      const k = (i + 1) % b.n,
        L = Math.hypot(b.p[k * 2] - b.p[i * 2], b.p[k * 2 + 1] - b.p[i * 2 + 1]);
      if ((b.tiers?.[i] ?? 0) > 0 && L > best) {
        best = L;
        dubaiEntrance = i;
      }
    }
  }
  // Balustrade glass takes the curtain-wall shader (tinted reflective glass
  // with posts from its fin rhythm and the sky in it): the "modern" strip
  // between its spandrel band and its louvre (t.y 0.3 to 0.5).
  const balconyGlass = () => out.rect("modern", 6, 128, 250, 179);
  // A glass balcony from s0 to s1 at floor level y, deep metres out.
  function glassBalcony(F, s0, s1, y, deep, shade) {
    const rail = y + 1.05;
    out.tone(tone, 1.12);
    slab(F, s0, s1, y - 0.18, y, 0, deep);
    out.tone(warmBlock ? 0x8d9a98 : 0x7f99a8);
    fq(F, s0, s1, y, rail, deep - 0.04, balconyGlass());
    out.quad(F.P(s0, y, 0), F.P(s0, y, deep - 0.04), F.P(s0, rail, deep - 0.04), F.P(s0, rail, 0), F.nd, balconyGlass());
    out.quad(F.P(s1, y, deep - 0.04), F.P(s1, y, 0), F.P(s1, rail, 0), F.P(s1, rail, deep - 0.04), F.d, balconyGlass());
    // DC45 DISTANCE: phones skip the handrail cap (a few pixels there).
    if (!PHONE) {
      out.tone(warmBlock ? 0x6b5a45 : 0x8e969c);
      slab(F, s0, s1, rail, rail + 0.06, deep - 0.08, deep, BOTTOM | LEFT | RIGHT);
    }
    if (shade) {
      // A shade slab over the top balconies on thin metal hangers.
      out.tone(tone, 1.08);
      slab(F, s0 - 0.25, s1 + 0.25, shade - 0.16, shade, 0, deep + 0.35);
    }
    out.tone(tone);
  }
  function dubaiEdge(F, tier, entrance) {
    const L = F.L,
      bays = Math.max(1, Math.round(L / style.bay)),
      bw = L / bays,
      floors = Math.max(0, source.l - 1),
      metal = warmBlock ? 0xb9a27c : 0xc3cbd2,
      // DC45 DISTANCE: on phones tier 1 draws a sparse version (canopies,
      // podium cornice, the lowest balconies, fins on every other bay line)
      // and tier 2 caps the balconies and ledges at the storeys the chase
      // camera reads; the shader keeps painting the floors above.
      lite = PHONE && tier < 2,
      reach = PHONE ? (lite ? 3 : 6) : floors;
    // Podium: a shop canopy along the front at the painted canopy's line.
    const cy = style.first * 0.74;
    out.tone(warmBlock ? 0x4a3f33 : 0x3b3f44);
    slab(F, 0.25, L - 0.25, cy, cy + 0.22, 0, 1.3);
    if (entrance && L > 7) {
      // Entrance: a deeper, thicker canopy on two bays with a bright fascia.
      const half = Math.min(L / 2 - 0.8, bw + 0.6),
        mid = L / 2;
      out.tone(metal, 0.9);
      slab(F, mid - half, mid + half, cy + 0.22, cy + 0.6, 0, 3.0);
      out.tone(0xf2e2c2);
      fq(F, mid - half + 0.1, mid + half - 0.1, cy + 0.3, cy + 0.52, 3.02);
    }
    if (stone) {
      // Podium cornice, then a ledge at every storey line.
      out.tone(tone, 1.1);
      slab(F, -0.7, L + 0.7, style.first - 0.15, style.first + 0.2, 0, 0.7);
      out.tone(tone, 1.04);
      if (!lite)
        for (let f = PHONE ? 2 : 1; f < floors; f += PHONE ? 2 : 1) {
          const y = style.first + f * storey;
          slab(F, -0.3, L + 0.3, y - 0.12, y + 0.04, 0, 0.3, LEFT | RIGHT);
        }
      // Staggered two-bay balconies (one bay on narrow fronts).
      const span = bays >= 4 ? 2 : 1,
        deep = 1.25 + 0.2 * (dubaiDesign & 1);
      for (let f = 0; f < Math.min(floors, reach); f++) {
        const y = style.first + f * storey + (f === 0 ? 0.25 : 0),
          shade = f === floors - 1 ? Math.min(eave - 0.2, y + storey - 0.35) : 0;
        for (let k = 0; k + span <= bays; k += span) {
          if ((k / span + f + dubaiDesign) % 2) continue;
          glassBalcony(F, k * bw + 0.35, (k + span) * bw - 0.35, y, deep, shade);
        }
      }
    } else {
      // Glass tower: fins on the bay lines (on half bays for some designs),
      // tall slim aluminium blades standing out of the curtain wall.
      const per = dubaiDesign & 1 && !PHONE ? 2 : 1,
        n = bays * per,
        deep = 0.4 + 0.2 * ((dubaiDesign >> 1) & 1);
      out.tone(metal);
      for (let k = lite ? 2 : 1; k < n; k += lite ? 2 : 1) {
        const s = (k * L) / n;
        slab(F, s - 0.07, s + 0.07, style.first, eave - 0.1, 0, deep, BOTTOM);
      }
      // Corner balconies stacked up both end bays.
      if (!lite && dubaiDesign & 4 && floors <= 16 && bays >= 3)
        for (let f = 1; f < Math.min(floors, reach + 1); f++) {
          const y = style.first + f * storey;
          glassBalcony(F, 0.2, bw - 0.2, y, 1.4, 0);
          glassBalcony(F, L - bw + 0.2, L - 0.2, y, 1.4, 0);
        }
      // A spandrel ledge every third storey reads the floors at a distance.
      out.tone(metal, 0.95);
      if (!lite)
        for (let f = 3; f < floors; f += 3) {
          const y = style.first + f * storey;
          slab(F, -0.1, L + 0.1, y - 0.1, y + 0.05, 0, deep + 0.1, LEFT | RIGHT);
        }
    }
    // Layered crown: a deep shadow band under the cornice, and a screen wall
    // set back over the parapet (two steps over the street).
    out.tone(stone ? tone : metal, 1.08);
    slab(F, -0.9, L + 0.9, eave - 0.75, eave - 0.45, 0, 0.9);
    if (!lite && L > 6) {
      out.tone(stone ? tone : metal, 0.98);
      slab(F, 1.2, L - 1.2, top + 0.3, top + 1.9, -1.4, -1.1, BOTTOM);
    }
    out.tone(tone);
  }
  // Roof: a glass penthouse under a pergola slab, a stair core, a screened
  // plant enclosure and a water tank, kept inside the outline. Three
  // designs per building; replaces the plain plant rooms on Dubai blocks.
  function dubaiRoof() {
    const { ux, uz } = axis,
      roofTop = top + 0.3,
      span = axis.s1 - axis.s0,
      depth = axis.w1 - axis.w0,
      cs = (axis.s0 + axis.s1) / 2,
      cw = (axis.w0 + axis.w1) / 2,
      at = (s, w) => [ux * s - uz * w, uz * s + ux * w];
    const fits = (cx, cz, hu, hv) =>
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([s, w]) =>
        contains(b, cx + ux * s * (hu + 1.2) - uz * w * (hv + 1.2), cz + uz * s * (hu + 1.2) + ux * w * (hv + 1.2)),
      );
    const kind = dubaiDesign % 3,
      // DC45 DISTANCE: blocks with no front in relief (far away, and every
      // block's far LOD and District version) keep the penthouse and its
      // pergola and one plant box; the stepped glass storey, the inner
      // screen box and the tank drum are a pixel or two from there.
      detailed = b.tiers?.some((t) => t > 0) ?? false;
    // Penthouse, offset toward one end of the long axis.
    let hu = Math.min(7, span * 0.22),
      hv = Math.min(4.5, depth * 0.24);
    let [px, pz] = at(cs - span * 0.12, cw);
    for (let t = 0; t < 3 && !fits(px, pz, hu, hv); t++) {
      hu *= 0.7;
      hv *= 0.7;
      [px, pz] = at(cs, cw);
    }
    if (hu > 1.4 && hv > 1.2 && fits(px, pz, hu, hv)) {
      const tall = kind === 2 ? 2.8 : 3.3,
        corner = (s, w) => v2(px + ux * s - uz * w, pz + uz * s + ux * w),
        ring = [corner(-hu, -hv), corner(hu, -hv), corner(hu, hv), corner(-hu, hv)];
      out.tone(kind === 2 ? tone : warmBlock ? 0x9a9078 : 0x86a0b0);
      prism(ring, roofTop, roofTop + tall, kind === 2 ? "plain" : "modern", 1, false);
      out.tone(tone, 1.1);
      // Pergola slab overhanging the glass by a metre on every side.
      box(px, pz, ux, uz, hu + 1, hv + 1, roofTop + tall, roofTop + tall + 0.28);
      if (detailed && kind === 1 && hu > 2.6) {
        // A second, smaller glass storey stepped back on top.
        out.tone(warmBlock ? 0x9a9078 : 0x86a0b0);
        prism(
          [corner(-hu * 0.5, -hv * 0.6), corner(hu * 0.4, -hv * 0.6), corner(hu * 0.4, hv * 0.6), corner(-hu * 0.5, hv * 0.6)],
          roofTop + tall + 0.28, roofTop + 2 * tall, "modern", 1, false,
        );
        out.tone(tone, 1.1);
        box(px - ux * hu * 0.05, pz - uz * hu * 0.05, ux, uz, hu * 0.45 + 0.6, hv * 0.6 + 0.6, roofTop + 2 * tall, roofTop + 2 * tall + 0.25);
      }
    }
    // Plant enclosure behind a louvred screen, toward the other end.
    const [qx, qz] = at(cs + span * 0.22, cw),
      su = Math.min(3, span * 0.12),
      sv = Math.min(2.4, depth * 0.16);
    if (su > 0.8 && fits(qx, qz, su, sv)) {
      out.tone(0xb4b8b8);
      box(qx, qz, ux, uz, su, sv, roofTop, roofTop + 1.9, !detailed);
      if (detailed) {
        out.tone(0x8e9394);
        box(qx, qz, ux, uz, su - 0.15, sv - 0.15, roofTop, roofTop + 1.5);
      }
      if (detailed && !PHONE && kind !== 1) {
        // A round-shouldered water tank (an eight-sided drum) beside it.
        const [tx, tz] = at(cs + span * 0.22, cw + sv + 1.1);
        if (contains(b, tx, tz)) {
          out.tone(0xd8d6cf);
          prism(Array.from({ length: 8 }, (_, k) => v2(tx + 0.7 * Math.cos((k * Math.PI) / 4), tz + 0.7 * Math.sin((k * Math.PI) / 4))), roofTop, roofTop + 1.6);
        }
      }
    }
    out.tone(tone);
  }

  let porchEdges = new Set(),
    porchSpec = null;
  if (PORCHES[source.k]) {
    porchSpec = PORCHES[source.k];
    porchEdges = facingEdges(b, porchSpec.target, porchSpec.minLength, porchSpec.slack);
  }
  const rise = grand ? 0.8 : 0.3,
    roofY = top + rise,
    cornice = pushed(grand ? 1.3 : stone ? 0.65 : 0.25),
    frieze = pushed(0.35),
    fascia = pushed(0.14),
    course = pushed(0.22);
  // Rings are counter-clockwise in map axes, so outside is to the right of each edge.
  for (let i = 0; i < b.n; i++) {
    const k = (i + 1) % b.n;
    const ax = b.p[i * 2],
      az = b.p[i * 2 + 1],
      bx = b.p[k * 2],
      bz = b.p[k * 2 + 1];
    const dx = bx - ax,
      dz = bz - az,
      length = Math.hypot(dx, dz);
    if (length < 0.05) continue;
    const nx = dz / length,
      nz = -dx / length;
    const wallA = v2(ax, az),
      wallB = v2(bx, bz);
    const porchHere = porchEdges.has(i);
    // DC45 BLOCKS: Dubai keeps the shader-painted fronts (no Yerevan punched
    // windows) and takes dubaiEdge's relief over them instead.
    edgeTier = stone && !DUBAI ? (b.tiers?.[i] ?? 0) : 0;
    edgeIndex = i;
    if (notch.has(i)) {
      // Over a pavilion the block's end and back walls rise from the wing's
      // roof; below that they stand inside the wing.
      out.tone(tone, 0.94);
      out.wall(bx, bz, ax, az, PORCHES.gallery.pavilion.top, eave, "plain", 0, 1, nx, nz);
    } else if (porchHere) porch(ax, az, bx, bz, nx, nz, length, porchSpec);
    else if (edgeTier && length > style.bay * 0.6) {
      const F = edgeFrame(ax, az, bx, bz);
      if (tuffy) arcadeRow(F, edgeTier === 2);
      else shopRow(F, edgeTier === 2);
      if (source.l > 1) upperWall(ax, az, bx, bz, nx, nz, style.first, 0);
    } else {
      const bays = Math.max(1, Math.round(length / style.bay)),
        windowed = length > style.bay * 0.6;
      out.tone(tone);
      for (let bay = 0; bay < bays; bay++) {
        const sx = ax + (dx * bay) / bays,
          sz = az + (dz * bay) / bays,
          ex = ax + (dx * (bay + 1)) / bays,
          ez = az + (dz * (bay + 1)) / bays;
        out.wall(
          ex, ez, sx, sz, 0, style.first,
          windowed ? style.ground : "plain", 0, 1, nx, nz,
        );
      }
      if (tuffy && windowed && source.l > 1) {
        // Strings round the atlas arcade's arches: per bay a round head on
        // the middle of the bay, its outer edge at 0.383 of the bay either
        // side, springing at 0.594 and topping out at 0.977 of the ground
        // floor (see the "arcade" strip in the atlas).
        const F = edgeFrame(ax, az, bx, bz);
        for (let bay = 0; bay < bays; bay++) {
          const bw = length / bays,
            c = (bay + 0.5) * bw;
          archLights(F, c, style.first * 0.594, bw * 0.4, style.first * 0.1, 0.08, style.first * 0.4);
        }
      }
      if (source.l > 1) upperWall(ax, az, bx, bz, nx, nz, style.first, 0);
    }
    if (dubaiBlock && !porchHere && !notch.has(i) && length > 4 && (b.tiers?.[i] ?? 0) > 0)
      dubaiEdge(edgeFrame(ax, az, bx, bz), b.tiers[i], i === dubaiEntrance);
    if (stone) {
      // Profiled cornice: a shallow fascia band (on grand fronts the frieze
      // below does that job), a sloped bed moulding that leans out and
      // catches the sky light, then the upright corona under the roof edge.
      const step = grand ? frieze : fascia,
        bed = eave + Math.min(0.45, (roofY - eave) * 0.5);
      if (!grand) {
        out.tone(tone, 0.78);
        out.cap([wallA, wallB, fascia[k], fascia[i]], eave - 0.4, -1);
        out.tone(tone, 1.04);
        out.wall(fascia[k].x, fascia[k].y, fascia[i].x, fascia[i].y, eave - 0.4, eave, "plain", 0.1, 0.3, nx, nz);
      }
      out.tone(tone, 0.9);
      out.face(
        [
          step[i].x, eave, step[i].y, step[k].x, eave, step[k].y,
          cornice[k].x, bed, cornice[k].y, cornice[i].x, bed, cornice[i].y,
        ],
        [nx, -1, nz],
      );
      out.tone(tone, 1.1);
      out.wall(
        cornice[k].x, cornice[k].y, cornice[i].x, cornice[i].y,
        bed, roofY, "plain", 0.1, 0.3, nx, nz,
      );
    } else {
      // Modern blocks: a plain soffit and fascia.
      out.tone(tone, 0.8);
      out.cap([wallA, wallB, cornice[k], cornice[i]], eave, -1);
      out.tone(tone, 1.1);
      out.wall(
        cornice[k].x, cornice[k].y, cornice[i].x, cornice[i].y,
        eave, roofY, "plain", 0.1, 0.3, nx, nz,
      );
    }
    if (record.breakable && Math.hypot(cornice[k].x - cornice[i].x, cornice[k].y - cornice[i].y) > 1.5) {
      // GAMER-1 G1: a breakable building wears a cool white line along its
      // roof edge, in the lights batch so it goes when the building falls.
      // Fixed buildings (outside the round) have none; the warm festive
      // strings stay at street level.
      const C = edgeFrame(cornice[i].x, cornice[i].y, cornice[k].x, cornice[k].y);
      string(C, [[0, roofY - 0.22], [C.L, roofY - 0.22]], 0.03, BREAK_LIGHT, 0.22);
    }
    if (grand) {
      // A frieze band under the deep cornice.
      out.wall(
        frieze[k].x, frieze[k].y, frieze[i].x, frieze[i].y,
        eave - 1.5, eave, "plain", 0.1, 0.4, nx, nz,
      );
      out.tone(tone, 0.8);
      out.cap([wallA, wallB, frieze[k], frieze[i]], eave - 1.5, -1);
      out.tone(tone, 1.1);
    }
    if (stone && source.l > 1 && !porchHere && !notch.has(i)) {
      // String course above the ground floor.
      out.wall(
        course[k].x, course[k].y, course[i].x, course[i].y,
        style.first - 0.2, style.first + 0.25, "plain", 0.1, 0.3, nx, nz,
      );
      out.cap([wallA, wallB, course[k], course[i]], style.first + 0.25);
    }
  }

  for (const pv of record.pavilions ?? []) wing(pv);

  // Roofs: shallow hips on simple old blocks, parapets on the rest of the
  // old town, flat tops with plant rooms on modern blocks.
  const outline = Array.from({ length: b.n }, (_, i) => v2(b.p[i * 2], b.p[i * 2 + 1]));
  const axis = mainAxis(outline);
  let convex = true;
  for (let i = 0; i < b.n; i++) {
    const p = outline[i],
      q = outline[(i + 1) % b.n],
      r = outline[(i + 2) % b.n];
    if ((q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x) < -0.5) convex = false;
  }
  const boxy = b.area / ((axis.s1 - axis.s0) * (axis.w1 - axis.w0));
  // PARIS DC35 WORLD: Haussmann blocks end in a zinc mansard.
  const mansard = haus && !source.tower;
  const hipped =
    !mansard && stone && !DUBAI && !source.tower && !source.k && b.n <= 6 && convex && boxy > 0.85 && order % 5 !== 0;

  if (hipped) {
    const ext = mainAxis(cornice),
      { ux, uz } = ext,
      width = ext.w1 - ext.w0,
      along = (ext.s0 + ext.s1) / 2,
      across = (ext.w0 + ext.w1) / 2,
      half = Math.max(0, (ext.s1 - ext.s0 - width) / 2),
      peak = roofY + Math.min(4.5, 0.38 * (width / 2));
    const ridge = (s) => [ux * s - uz * across, peak, uz * s + ux * across];
    const ends = [ridge(along - half), ridge(along + half)];
    const endOf = (p) => (p.x * ux + p.y * uz < along ? 0 : 1);
    out.tone(ROOF_TONES[order % ROOF_TONES.length]);
    cornice.forEach((p, i) => {
      const q = cornice[(i + 1) % cornice.length],
        length = Math.hypot(q.x - p.x, q.y - p.y);
      if (length < 0.01) return;
      const hint = [(q.y - p.y) / length, 1, -(q.x - p.x) / length];
      const a = endOf(p),
        c = endOf(q);
      const points = [p.x, roofY, p.y, q.x, roofY, q.y, ...ends[c]];
      if (a !== c && half > 0) points.push(...ends[a]);
      out.face(points, hint, "roof", 1.4);
    });
  } else if (mansard) {
    mansardRoof();
  } else {
    out.tone(stone ? 0x9c9a95 : 0x878c90);
    out.cap(cornice, roofY);
  }
  // A zinc mansard over the cornice (references P-ROOF in
  // review/paris-WORLD.md): a steep brisis set back from the cornice, a
  // shallow terrasson above it, stone dormers with lit windows on the fronts
  // the camera sees, and party-wall chimney stacks with terracotta pots.
  function mansardRoof() {
    const ringArea = (r) => {
      let a = 0;
      for (let i = 0; i < r.length; i++) {
        const p = r[i],
          q = r[(i + 1) % r.length];
        a += p.x * q.y - q.x * p.y;
      }
      return a / 2;
    };
    const width = Math.max(2, axis.w1 - axis.w0),
      sign = Math.sign(ringArea(outline)) || 1;
    // Insets shrink until the ring still has most of its area and its sign.
    let in1 = Math.min(1.5, width * 0.16),
      in2 = in1 + Math.min(2.4, width * 0.14);
    let foot = pushed(-0.12),
      brisis = pushed(-in1),
      top = pushed(-in2);
    for (let tries = 0; tries < 4; tries++) {
      const ok = (r, f) => Math.sign(ringArea(r)) === sign && Math.abs(ringArea(r)) > b.area * f;
      if (ok(brisis, 0.45) && ok(top, 0.25)) break;
      in1 *= 0.6;
      in2 *= 0.6;
      brisis = pushed(-in1);
      top = pushed(-in2);
    }
    const H1 = Math.min(3.3, 1.2 + storey * 0.75),
      H2 = H1 + Math.min(0.8, (in2 - in1) * 0.35);
    // The cornice ledge under the roof.
    out.tone(tone, 0.92);
    out.cap(cornice, roofY);
    const ZINC = 0x7b8692;
    const slope = (lo, hi, y0, y1, gain) => {
      out.tone(ZINC, gain);
      for (let i = 0; i < b.n; i++) {
        const k = (i + 1) % b.n,
          p = lo[i],
          q = lo[k];
        const length = Math.hypot(q.x - p.x, q.y - p.y);
        if (length < 0.05) continue;
        const hint = [(q.y - p.y) / length, 0.3, -(q.x - p.x) / length];
        out.face([p.x, y0, p.y, q.x, y0, q.y, hi[k].x, y1, hi[k].y, hi[i].x, y1, hi[i].y], hint, "roof", 1.2);
      }
    };
    brisisBays();
    slope(brisis, top, roofY + H1, roofY + H2, 1.12);
    out.tone(ZINC, 1.18);
    out.cap(top, roofY + H2);
    // A thin lead roll along the break of the slope.
    out.tone(0x4d555d);
    for (let i = 0; i < b.n; i++) {
      const k = (i + 1) % b.n,
        p = brisis[i],
        q = brisis[k],
        length = Math.hypot(q.x - p.x, q.y - p.y);
      if (length < 0.4) continue;
      const nx = (q.y - p.y) / length,
        nz = -(q.x - p.x) / length;
      out.wall(q.x + nx * 0.05, q.y + nz * 0.05, p.x + nx * 0.05, p.y + nz * 0.05, roofY + H1 - 0.06, roofY + H1 + 0.06, "plain", 0.1, 0.3, nx, nz);
    }
    // PARIS DC41 STYLE: the brisis bay by bay (one quad each, as many as
    // the old one face per edge plus one per bay), so the standing seams keep
    // their pitch instead of stretching across a whole front, and the atlas
    // fronts get a painted stone dormer over every window bay. Fronts built
    // in relief keep plain seams behind their modelled dormers.
    function brisisBays() {
      const relief = b.tiers ?? [],
        zinc = [0xdce3ea, 0xd2d9e1, 0xe3e7eb][order % 3];
      for (let i = 0; i < b.n; i++) {
        const k = (i + 1) % b.n,
          p = foot[i],
          q = foot[k],
          length = Math.hypot(q.x - p.x, q.y - p.y);
        if (length < 0.05) continue;
        const A = [p.x, roofY, p.y],
          B = [q.x, roofY, q.y],
          C = [brisis[k].x, roofY + H1, brisis[k].y],
          D = [brisis[i].x, roofY + H1, brisis[i].y];
        const e1 = [B[0] - A[0], 0, B[2] - A[2]],
          e2 = [D[0] - A[0], H1, D[2] - A[2]];
        let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        const hint = (q.y - p.y) * n[0] + 0.3 * n[1] - (q.x - p.x) * n[2],
          nl = Math.hypot(...n) * (hint < 0 ? -1 : 1);
        if (!nl) continue;
        n = n.map((v) => v / nl);
        const count = Math.round(length / style.bay),
          painted = !relief[i] && count >= 1,
          lerp = (U, V, f) => [U[0] + (V[0] - U[0]) * f, U[1] + (V[1] - U[1]) * f, U[2] + (V[2] - U[2]) * f];
        if (painted) out.tone(zinc);
        else out.tone(ZINC);
        const bays = Math.max(1, count);
        for (let d = 0; d < bays; d++) {
          const f0 = d / bays,
            f1 = (d + 1) / bays,
            wide = count ? STRIP - GUTTER : GUTTER + (STRIP - 2 * GUTTER) * (length / style.bay),
            rect = painted
              ? out.rect("mansard", GUTTER, 0, STRIP - GUTTER, STRIP, source.l)
              : out.rect("roof", GUTTER, 0, wide, STRIP);
          out.quad(lerp(A, B, f0), lerp(A, B, f1), lerp(D, C, f1), lerp(D, C, f0), n, rect, painted ? out.fresh() : 0);
        }
      }
    }
    // Dormers over the window bays of the fronts built in relief.
    const tiers = b.tiers ?? [];
    for (let i = 0; i < b.n; i++) {
      if (!tiers[i]) continue;
      const k = (i + 1) % b.n,
        ax = b.p[i * 2],
        az = b.p[i * 2 + 1],
        bx = b.p[k * 2],
        bz = b.p[k * 2 + 1],
        length = Math.hypot(bx - ax, bz - az);
      if (length < style.bay * 1.4) continue;
      const F = edgeFrame(ax, az, bx, bz),
        count = Math.max(1, Math.round(length / style.bay)),
        bw = length / count,
        rich = tiers[i] === 2,
        dw = Math.min(1.25, bw * 0.42),
        y0 = roofY + 0.25,
        y1 = roofY + Math.min(H1 - 0.35, 2.2),
        back = -in1 - 0.4,
        front = -0.35;
      for (let d = 0; d < count; d++) {
        // Every other bay on short fronts and on phones.
        if ((PHONE || count < 4) && d % 2 && count > 1) continue;
        const c = (d + 0.5) * bw,
          a = c - dw / 2,
          e = c + dw / 2;
        if (a < 0.6 || e > length - 0.6) continue;
        out.tone(tone, 1.02);
        // Stone cheeks and the front frame round the window.
        slab(F, a - 0.14, a, y0, y1, back, front, TOP | BOTTOM | FRONT);
        slab(F, e, e + 0.14, y0, y1, back, front, TOP | BOTTOM | FRONT);
        fq(F, a - 0.14, e + 0.14, y0, y0 + 0.18, front);
        fq(F, a - 0.14, a, y0 + 0.18, y1, front);
        fq(F, e, e + 0.14, y0 + 0.18, y1, front);
        out.tone(GLASS);
        fq(F, a, e, y0 + 0.18, y1, front - 0.08, pane(source.l + 1), out.fresh());
        // A small pediment-like cap; curved hoods read as a rounded top.
        out.tone(tone, 1.1);
        slab(F, a - 0.24, e + 0.24, y1, y1 + 0.2, back, front + 0.1, BOTTOM);
        if (rich) {
          out.tone(ZINC, 0.95);
          const P = F.P,
            ridge = y1 + 0.2 + dw * 0.32;
          out.face([...P(a - 0.24, y1 + 0.2, front + 0.1), ...P(e + 0.24, y1 + 0.2, front + 0.1), ...P(c, ridge, front + 0.1)], F.n, "plain");
          out.face([...P(a - 0.24, y1 + 0.2, front + 0.1), ...P(c, ridge, front + 0.1), ...P(c, ridge, back), ...P(a - 0.24, y1 + 0.2, back)], [0, 1, 0], "plain");
          out.face([...P(e + 0.24, y1 + 0.2, front + 0.1), ...P(e + 0.24, y1 + 0.2, back), ...P(c, ridge, back), ...P(c, ridge, front + 0.1)], [0, 1, 0], "plain");
          guardRail(F, a, e, y0 - 0.05);
        }
      }
    }
    // Chimney stacks along the terrasson edge, perpendicular to the fronts
    // the way Paris party walls run, each with a row of terracotta pots.
    const seen = tiers.some((t) => t > 0);
    let state = (order * 2246822519) >>> 0;
    const random = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
    let perimeter = 0;
    for (let i = 0; i < b.n; i++) {
      const k = (i + 1) % b.n;
      perimeter += Math.hypot(top[k].x - top[i].x, top[k].y - top[i].y);
    }
    const stacks = PHONE ? (seen ? 3 : 1) : seen ? Math.min(8, Math.max(2, Math.round(perimeter / 14))) : 2;
    const yb = roofY + H1 - 0.3;
    for (let n = 0; n < stacks; n++) {
      // Walk the top ring to a random point, step inward off the edge.
      let walk = random() * perimeter,
        i = 0;
      for (; i < b.n; i++) {
        const k = (i + 1) % b.n,
          L = Math.hypot(top[k].x - top[i].x, top[k].y - top[i].y);
        if (walk <= L || i === b.n - 1) break;
        walk -= L;
      }
      const k = (i + 1) % b.n,
        L = Math.max(0.01, Math.hypot(top[k].x - top[i].x, top[k].y - top[i].y)),
        ux = (top[k].x - top[i].x) / L,
        uz = (top[k].y - top[i].y) / L,
        t = Math.min(L, walk),
        long = 0.7 + random() * 0.9,
        // Inward is to the left of a counter-clockwise ring's edge; the
        // stack's outer end stands on the top ring.
        cx = top[i].x + ux * t - uz * (long + 0.1) * sign,
        cz = top[i].y + uz * t + ux * (long + 0.1) * sign;
      if (!contains(b, cx, cz)) continue;
      const tall = H2 - H1 + 1.4 + random() * 1.2;
      // Rendered buff plaster stacks, a brick band and a capping.
      out.tone(random() < 0.5 ? 0xc9ad8c : 0xb59a80);
      box(cx, cz, -uz, ux, long, 0.32, yb, roofY + H2 + tall - (H2 - H1));
      const yt = roofY + H2 + tall - (H2 - H1);
      out.tone(tone, 1.05);
      box(cx, cz, -uz, ux, long + 0.06, 0.38, yt, yt + 0.12);
      // PARIS DC41 STYLE: every block shows its pots; fronts in the atlas
      // get two per stack (one on phones).
      {
        out.tone(0xa5573a);
        const pots = seen ? Math.max(2, Math.round(long / 0.28)) : 2;
        for (let q = 0; q < pots; q++) {
          const s0 = -long + 0.15 + ((2 * long - 0.3) * (q + 0.5)) / pots;
          box(cx - uz * s0, cz + ux * s0, -uz, ux, 0.09, 0.09, yt + 0.12, yt + 0.5 + (q % 2) * 0.12);
          if (PHONE) break;
        }
      }
    }
  }
  if (!hipped && !mansard) {
    // Parapet standing on the cornice, under a coping that overhangs both
    // faces a little and throws a thin shadow line. Modern blocks get a
    // lower one with a pale metal capping.
    const reachOut = grand ? 1.1 : stone ? 0.45 : 0.22,
      reachIn = grand ? 0.65 : stone ? 0.12 : 0.02,
      wall = grand ? 1.4 : stone ? 0.8 : 0.55,
      lip = stone ? 0.08 : 0.04,
      thick = stone ? 0.14 : 0.08;
    const outer = pushed(reachOut),
      inner = pushed(reachIn),
      copeOut = pushed(reachOut + lip),
      copeIn = pushed(reachIn - lip),
      y1 = roofY + wall,
      y2 = y1 + thick;
    for (let i = 0; i < b.n; i++) {
      const k = (i + 1) % b.n,
        length = Math.hypot(outer[k].x - outer[i].x, outer[k].y - outer[i].y);
      if (length < 0.05) continue;
      const nx = (outer[k].y - outer[i].y) / length,
        nz = -(outer[k].x - outer[i].x) / length;
      out.tone(tone, 1.05);
      out.wall(outer[k].x, outer[k].y, outer[i].x, outer[i].y, roofY, y1, "plain", 0.1, 0.3, nx, nz);
      out.tone(tone, 0.9);
      out.wall(inner[i].x, inner[i].y, inner[k].x, inner[k].y, roofY, y1, "plain", 0.1, 0.3, -nx, -nz);
      if (stone) out.tone(tone, 0.75);
      else out.tone(0x8c9194);
      out.cap([outer[i], outer[k], copeOut[k], copeOut[i]], y1, -1);
      out.cap([copeIn[i], copeIn[k], inner[k], inner[i]], y1, -1);
      if (stone) out.tone(tone, 1.18);
      else out.tone(0xc8cccd);
      out.wall(copeOut[k].x, copeOut[k].y, copeOut[i].x, copeOut[i].y, y1, y2, "plain", 0.1, 0.3, nx, nz);
      out.wall(copeIn[i].x, copeIn[i].y, copeIn[k].x, copeIn[k].y, y1, y2, "plain", 0.1, 0.3, -nx, -nz);
      out.cap([copeOut[i], copeOut[k], copeIn[k], copeIn[i]], y2);
    }
  }
  // Rooftop clutter on flat roofs: stair hatches, chimney stacks, vents and
  // air-conditioning units, scattered inside the parapet. Deterministic per
  // building; each piece is one capped box (10 triangles).
  if (!hipped && !mansard && !grand && !source.tower) {
    const { ux, uz } = axis;
    let state = (order * 2654435761) >>> 0;
    const random = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
    // Every corner, pushed 1.4 m further out, must still be on the roof.
    const clear = (cx, cz, hu, hv) =>
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([s, w]) =>
        contains(
          b,
          cx + ux * s * (hu + 1.4) - uz * w * (hv + 1.4),
          cz + uz * s * (hu + 1.4) + ux * w * (hv + 1.4),
        ),
      );
    const KINDS = [
      // half along, half across, height, tone
      [1.3, 0.9, 2.3, stone ? tone : 0xb6bcbf], // stair hatch
      [0.32, 0.32, 1.5, stone ? tone : 0x9aa0a3], // chimney stack
      [0.6, 0.42, 0.85, 0xc4c7c6], // air-conditioning unit
      [0.2, 0.2, 0.7, 0x8e9396], // vent
    ];
    const pieces = Math.min(14, Math.max(3, Math.round(b.area / 70)));
    const span = axis.s1 - axis.s0,
      depth = axis.w1 - axis.w0;
    let placed = 0;
    for (let attempt = 0; attempt < pieces * 8 && placed < pieces; attempt++) {
      const kind = placed === 0 ? KINDS[0] : KINDS[1 + Math.floor(random() * 3)],
        s = axis.s0 + span * (0.15 + 0.7 * random()),
        w = axis.w0 + depth * (0.15 + 0.7 * random()),
        cx = ux * s - uz * w,
        cz = uz * s + ux * w;
      if (!clear(cx, cz, kind[0], kind[1])) continue;
      out.tone(kind[3], kind[3] === tone ? 0.95 : 1);
      box(cx, cz, ux, uz, kind[0], kind[1], roofY, roofY + kind[2]);
      if (kind === KINDS[1]) {
        // A darker flue cap on each stack.
        out.tone(0x55524f);
        box(cx, cz, ux, uz, kind[0] * 0.6, kind[1] * 0.6, roofY + kind[2], roofY + kind[2] + 0.18);
      }
      placed++;
    }
  }
  if (dubaiBlock) dubaiRoof();
  else if (!stone) {
    // Plant rooms, kept inside the outline.
    const { ux, uz } = axis,
      size = Math.min(5, Math.max(1.6, Math.sqrt(b.area) * 0.12));
    const fits = (cx, cz, hu, hv) =>
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([s, w]) =>
        contains(b, cx + (ux * s * hu - uz * w * hv) * 1.3, cz + (uz * s * hu + ux * w * hv) * 1.3),
      );
    out.tone(0x9ea4a6);
    for (const [shift, scale, tall] of [[0, 1, 3], [2.4, 0.6, 2.2], [-2.3, 0.5, 1.6]]) {
      const hu = size * scale,
        hv = size * scale * 0.7,
        cx = b.x + ux * shift * size,
        cz = b.z + uz * shift * size;
      if (fits(cx, cz, hu, hv)) box(cx, cz, ux, uz, hu, hv, roofY, roofY + tall);
    }
  }

  if (grand) {
    // The set-back central block of the History Museum and Gallery, as in
    // A13-5 (10 Dec 2023), scaled from the 18 m front cornice: a 7.7 m band
    // with a row of small windows, a cornice, a 10 m colonnade storey of tall
    // openings (about 42 % of the front's width), a second cornice, then a
    // narrower 4.8 m drum with small windows under a flat top.
    const { ux, uz } = axis,
      cx = (axis.s0 + axis.s1) / 2,
      cw = (axis.w0 + axis.w1) / 2,
      mx = ux * cx - uz * cw,
      mz = uz * cx + ux * cw,
      hu = (axis.s1 - axis.s0) * 0.21,
      hv = (axis.w1 - axis.w0) * 0.26;
    const ring = (grow, scale = 1) =>
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, w]) =>
        v2(mx + ux * s * (hu * scale + grow) - uz * w * (hv * scale + grow), mz + uz * s * (hu * scale + grow) + ux * w * (hv * scale + grow)),
      );
    // Upright walls round a ring, the strip repeated once per bay.
    const bayed = (r, y0, y1, strip, bay) =>
      r.forEach((p, i) => {
        const q = r[(i + 1) % r.length],
          length = Math.hypot(q.x - p.x, q.y - p.y),
          n = Math.max(1, Math.round(length / bay));
        for (let k = 0; k < n; k++) {
          const a = v2(p.x + ((q.x - p.x) * k) / n, p.y + ((q.y - p.y) * k) / n),
            c = v2(p.x + ((q.x - p.x) * (k + 1)) / n, p.y + ((q.y - p.y) * (k + 1)) / n);
          out.wall(c.x, c.y, a.x, a.y, y0, y1, strip, 0, 1, (q.y - p.y) / length, -(q.x - p.x) / length);
        }
      });
    const band = roofY + 7.7,
      colonnade = band + 0.6 + 10,
      drum = colonnade + 0.9 + 4.8;
    out.tone(tone);
    bayed(ring(0), roofY, band, "upper", 4.2);
    out.tone(tone, 1.1);
    prism(ring(0.5), band, band + 0.6, "plain", 0.3);
    out.tone(tone);
    bayed(ring(-0.2), band + 0.6, colonnade, "loggia", 5.8);
    out.tone(tone, 1.12);
    prism(ring(0.7), colonnade, colonnade + 0.9, "plain", 0.3);
    out.tone(tone);
    bayed(ring(0, 0.72), colonnade + 0.9, drum, "upper", 3.4);
    out.tone(tone, 1.12);
    prism(ring(0.4, 0.72), drum, drum + 0.6, "plain", 0.3, false);
    out.tone(ROOF_TONES[1]);
    out.cap(ring(0.4, 0.72), drum + 0.6);
  }

  if (source.tower) {
    // Government House clock tower, on the corner nearest the fountains.
    let cx = 0,
      cz = 0,
      best = Infinity;
    for (let i = 0; i < b.n; i++) {
      const d = Math.hypot(b.p[i * 2] - 60, b.p[i * 2 + 1] + 10);
      if (d < best) {
        best = d;
        cx = b.p[i * 2];
        cz = b.p[i * 2 + 1];
      }
    }
    // Step in from the corner so the shaft stands on the building.
    const inward = Math.hypot(b.x - cx, b.z - cz);
    cx += ((b.x - cx) / inward) * 7;
    cz += ((b.z - cz) / inward) * 7;
    // F3 and S8 put the tower about 30 m over the corner wing and about 1.2
    // times the main cornice: the shaft rises 6 m over the roof and the
    // belvedere's top lands at 36 m, about level with the New Year tree.
    const half = 3.6,
      crown = top + 6;
    const square = (h) =>
      [[-h, -h], [h, -h], [h, h], [-h, h]].map(([x, z]) => v2(cx + x, cz + z));
    out.tone(tone);
    prism(square(half), roofY, crown, "plain", 2, false);
    // A string course at the foot of the shaft, then a dial on every face:
    // a blue-white face (backlit at night) in a bronze ring, standing a
    // little proud of the stone.
    out.tone(tone, 1.1);
    prism(square(half + 0.18), roofY, roofY + 0.45, "plain", 0.2);
    const dialY = (roofY + 0.45 + crown) / 2,
      dialR = Math.min(half - 0.75, (crown - roofY - 0.45) / 2 - 0.35),
      face = out.rect("clock", 24, 24, 232, 232);
    out.tone(0xffffff);
    for (const [ox, oz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      // s runs left to right as seen from outside the face.
      out.disc([cx + ox * (half + 0.06), dialY, cz + oz * (half + 0.06)], [oz, 0, -ox], [ox, 0, oz], dialR, face, 24);
    }
    out.tone(tone);
    // PLAYER-22 FACADE: on each face of the shaft a gold LED curtain round a
    // luminous ice-blue dial with dark hands at ten past ten, and blue stars
    // in the corners. square() runs so that each edge's frame faces out.
    const ring4 = square(half);
    for (let i = 0; i < 4; i++) {
      const p = ring4[i],
        q = ring4[(i + 1) % 4],
        F = edgeFrame(p.x, p.y, q.x, q.y),
        sc = F.L / 2,
        dk = PHONE ? 0.9 : 0.22;
      curtain(F, 0.22, F.L - 0.22, roofY + 0.55, crown - 0.15, 0.05, [sc, dialY, dialR + 0.22]);
      glowPoly(F, Array.from({ length: 25 }, (_, j) => [sc + dialR * 0.88 * Math.cos((j * Math.PI) / 12), dialY + dialR * 0.88 * Math.sin((j * Math.PI) / 12)]), 0.12, DIAL_LIGHT, dk);
      const hand = (angle, len, w) => {
        const ux = Math.sin(angle),
          uy = Math.cos(angle);
        glowPoly(F, [[sc - uy * w, dialY + ux * w], [sc + ux * len - uy * w * 0.4, dialY + uy * len + ux * w * 0.4], [sc + ux * len + uy * w * 0.4, dialY + uy * len - ux * w * 0.4], [sc + uy * w, dialY - ux * w]], 0.15, DIAL_INK);
      };
      for (let m = 0; m < 12; m++) {
        const a = (m * Math.PI) / 6,
          r0 = dialR * (m % 3 ? 0.74 : 0.66),
          r1 = dialR * 0.82,
          w = m % 3 ? 0.04 : 0.07,
          ux = Math.sin(a),
          uy = Math.cos(a);
        glowPoly(F, [[sc + ux * r0 - uy * w, dialY + uy * r0 + ux * w], [sc + ux * r1 - uy * w, dialY + uy * r1 + ux * w], [sc + ux * r1 + uy * w, dialY + uy * r1 - ux * w], [sc + ux * r0 + uy * w, dialY + uy * r0 - ux * w]], 0.14, DIAL_INK);
      }
      hand((10 / 12) * 2 * Math.PI + (10 / 60) * (Math.PI / 6), dialR * 0.48, 0.11);
      hand((10 / 60) * 2 * Math.PI, dialR * 0.72, 0.08);
      for (const [ss, yy] of [[0.62, roofY + 1.05], [F.L - 0.62, roofY + 1.05], [0.62, crown - 0.75], [F.L - 0.62, crown - 0.75]])
        starLight(F, ss, yy, 0.1, 0.5, ICE_LIGHT, PHONE ? 1 : 0.9);
      // Gold along the string course at the shaft's foot.
      string(F, run(-0.18, roofY + 0.47, F.L + 0.18, roofY + 0.47), 0.2, GOLD_LIGHT, 0.2);
    }
    // An open belvedere crowns the tower: corner piers and paired columns
    // under a flat entablature, with the flagpole above, as on the real one.
    const ledge = square(half + 0.5),
      open = crown + 0.5,
      lintel = open + 2.7,
      slab = lintel + 0.55;
    out.tone(tone, 0.8);
    square(half).forEach((p, i) => {
      const q = square(half)[(i + 1) % 4];
      out.cap([p, q, ledge[(i + 1) % 4], ledge[i]], crown, -1);
    });
    out.tone(tone, 1.1);
    prism(ledge, crown, open, "plain", 0.3);
    // The floor inside the belvedere is in shade.
    out.tone(tone, 0.55);
    prism(square(half - 1.4), open, lintel, "plain", 1, false);
    // PLAYER-22 FACADE: the belvedere lit gold from within, its lintel and
    // ledge outlined.
    {
      const inner = square(half - 1.4),
        outer = square(half + 0.1),
        ledge5 = square(half + 0.5);
      for (let i = 0; i < 4; i++) {
        const Fi = edgeFrame(inner[i].x, inner[i].y, inner[(i + 1) % 4].x, inner[(i + 1) % 4].y);
        glowPoly(Fi, [[0, open], [Fi.L, open], [Fi.L, lintel], [0, lintel]], 0.04, AMBER_GLOW, PHONE ? 0.8 : 0.45);
        const Fo = edgeFrame(outer[i].x, outer[i].y, outer[(i + 1) % 4].x, outer[(i + 1) % 4].y);
        string(Fo, run(-0.1, lintel + 0.27, Fo.L + 0.1, lintel + 0.27), 0.04, GOLD_LIGHT, 0.2);
        const Fl = edgeFrame(ledge5[i].x, ledge5[i].y, ledge5[(i + 1) % 4].x, ledge5[(i + 1) % 4].y);
        string(Fl, run(-0.1, crown + 0.42, Fl.L + 0.1, crown + 0.42), 0.04, GOLD_LIGHT, 0.2);
      }
    }
    out.tone(tone, 1.05);
    const span = 2 * half;
    for (let side = 0; side < 4; side++) {
      const corners = square(half - 0.2),
        p = corners[side],
        q = corners[(side + 1) % 4];
      for (let k = 0; k <= 4; k++) {
        const t = k / 4,
          px = p.x + (q.x - p.x) * t,
          pz = p.y + (q.y - p.y) * t;
        if (k === 0 || k === 4) box(px, pz, 1, 0, 0.42, 0.42, open, lintel, false);
        else out.column(px, pz, open, lintel, 0.26 * (span / 8.4), 8);
      }
    }
    prism(square(half + 0.1), lintel, slab, "plain", 0.3, false);
    out.tone(tone, 0.85);
    out.cap(square(half + 0.1), lintel, -1);
    out.tone(tone, 1.1);
    prism(square(half + 0.45), slab, slab + 0.3, "plain", 0.2);
    out.tone(0xd9d9d6);
    out.column(cx, cz, slab + 0.3, slab + 9, 0.1, 6);
    b.tower = { x: cx, z: cz, y: slab + 0.3, half };
    TOWER_CLIP.set(cx, cz, half + 0.9, roofY - 0.1);
  }
  const built = out.build();
  if (glow.index.length) {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(glow.position, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(glow.color, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(glow.uv, 2));
    g.setIndex(glow.index);
    built.userData.glow = g;
  }
  return built;
}

// A plain block for the shadow pass: the outline up to the
// parapet, capped, and the clock tower as a box to its belvedere.
function shadowGeometry(b) {
  const out = geometryWriter(),
    top = b.h + 1.2,
    ring = Array.from({ length: b.n }, (_, i) => new T.Vector2(b.p[i * 2], b.p[i * 2 + 1]));
  const solid = (points, y0, y1) => {
    points.forEach((p, i) => {
      const q = points[(i + 1) % points.length],
        length = Math.hypot(q.x - p.x, q.y - p.y);
      if (length < 0.01) return;
      out.wall(q.x, q.y, p.x, p.y, y0, y1, "plain", 0, 1, (q.y - p.y) / length, -(q.x - p.x) / length);
    });
    out.cap(points, y1);
  };
  solid(ring, 0, top);
  if (b.tower) {
    const { x, z, y, half } = b.tower;
    solid(
      [[-half, -half], [half, -half], [half, half], [-half, half]].map(([u, v]) => new T.Vector2(x + u, z + v)),
      top - 0.5,
      y,
    );
  }
  const g = out.build();
  for (const name of ["uv", "color", "seed"]) g.deleteAttribute(name);
  return g;
}

function shape(points, y, uvScale = 0) {
  const ring = [];
  for (let i = 0; i < points.length; i += 2)
    ring.push(new T.Vector2(points[i], points[i + 1]));
  const out = geometryWriter();
  out.tone(0xffffff);
  out.cap(ring, y);
  const g = out.build();
  if (uvScale) {
    const uv = g.attributes.uv;
    for (let i = 0; i < ring.length; i++)
      uv.setXY(i, ring[i].x * uvScale, ring[i].y * uvScale);
  }
  g.deleteAttribute("color");
  return g;
}

function merge(geometries) {
  let vertices = 0,
    indices = 0;
  for (const g of geometries) {
    vertices += g.attributes.position.count;
    indices += g.index.count;
  }
  const position = new Float32Array(vertices * 3),
    normal = new Float32Array(vertices * 3),
    uv = new Float32Array(vertices * 2),
    index = new Uint32Array(indices);
  let v = 0,
    i = 0;
  for (const g of geometries) {
    position.set(g.attributes.position.array, v * 3);
    normal.set(g.attributes.normal.array, v * 3);
    uv.set(g.attributes.uv.array, v * 2);
    for (let k = 0; k < g.index.count; k++) index[i++] = g.index.getX(k) + v;
    v += g.attributes.position.count;
    g.dispose();
  }
  const out = new T.BufferGeometry();
  out.setAttribute("position", new T.BufferAttribute(position, 3));
  out.setAttribute("normal", new T.BufferAttribute(normal, 3));
  out.setAttribute("uv", new T.BufferAttribute(uv, 2));
  out.setIndex(new T.BufferAttribute(index, 1));
  return out;
}

// A flat ribbon along a street centre line, with a disc at every joint.
function ribbon(points, width, y) {
  const out = geometryWriter();
  out.tone(0xffffff);
  const half = width / 2;
  for (let i = 0; i + 3 < points.length; i += 2) {
    const ax = points[i],
      az = points[i + 1],
      bx = points[i + 2],
      bz = points[i + 3];
    const length = Math.hypot(bx - ax, bz - az);
    if (!length) continue;
    const ox = ((bz - az) / length) * half,
      oz = (-(bx - ax) / length) * half;
    out.cap(
      [
        new T.Vector2(ax + ox, az + oz),
        new T.Vector2(bx + ox, bz + oz),
        new T.Vector2(bx - ox, bz - oz),
        new T.Vector2(ax - ox, az - oz),
      ],
      y,
    );
  }
  for (let i = 0; i < points.length; i += 2)
    out.cap(
      Array.from({ length: 8 }, (_, k) => {
        const a = (k * Math.PI) / 4;
        return new T.Vector2(
          points[i] + half * Math.cos(a),
          points[i + 1] + half * Math.sin(a),
        );
      }),
      y,
    );
  const g = out.build();
  const uv = g.attributes.uv,
    position = g.attributes.position;
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, position.getX(i) / 7, position.getZ(i) / 7);
  g.deleteAttribute("color");
  return g;
}

// The stone oval in the middle of the square. It is pale granite with a
// basalt pattern laid like an Armenian rug: a dark border, then a lattice of
// lozenges with larger medallions down the middle, as seen from above.
const OVAL = { centre: [-5.5, 7.3], axis: [0.7, 0.71], halfWidth: 19, straight: 38 };

function ovalRug(anisotropy) {
  const { halfWidth: hw, straight } = OVAL,
    length = 2 * (straight + hw),
    scale = 18, // pixels per metre
    canvas = document.createElement("canvas");
  canvas.width = Math.ceil(length * scale);
  canvas.height = Math.ceil(2 * hw * scale);
  const c = canvas.getContext("2d"),
    W = canvas.width,
    H = canvas.height;
  // A stadium path inset by d metres, in canvas pixels.
  const stadium = (d) => {
    const r = (hw - d) * scale;
    c.beginPath();
    c.moveTo(hw * scale, d * scale);
    c.lineTo(W - hw * scale, d * scale);
    c.arc(W - hw * scale, H / 2, r, -Math.PI / 2, Math.PI / 2);
    c.lineTo(hw * scale, H - d * scale);
    c.arc(hw * scale, H / 2, r, Math.PI / 2, Math.PI * 1.5);
    c.closePath();
  };
  let seed = 913;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // Pale granite field. The slabs, joints and grain come from the photo
  // detail laid over it in world space (addDetail), so only broad tone
  // drifts are painted here.
  c.fillStyle = "#948f89";
  c.fillRect(0, 0, W, H);
  for (let k = 0; k < 60; k++) {
    const r = (2 + random() * 5) * scale;
    c.fillStyle = random() < 0.5 ? "rgba(170,166,160,0.12)" : "rgba(110,106,102,0.1)";
    c.beginPath();
    c.ellipse(random() * W, random() * H, r, r * 0.7, random() * 3, 0, Math.PI * 2);
    c.fill();
  }
  const basalt = "#55524f",
    tuff = "#a8806f",
    light = "#aaa498";
  // Border: basalt, a pale band, then a thin tuff line.
  c.lineJoin = "round";
  for (const [inset, width, colour] of [
    [0.9, 1.8, basalt],
    [3.1, 0.5, tuff],
    [4.2, 0.35, basalt],
  ]) {
    stadium(inset);
    c.lineWidth = width * scale;
    c.strokeStyle = colour;
    c.stroke();
  }
  c.save();
  stadium(4.6);
  c.clip();
  // Lattice of lozenges over the field.
  const cellX = 7.6 * scale,
    cellY = 5.4 * scale;
  c.strokeStyle = basalt;
  c.lineWidth = 0.55 * scale;
  for (let k = -12; k < 30; k++) {
    c.beginPath();
    c.moveTo(k * cellX, 0);
    c.lineTo(k * cellX + (H / cellY) * cellX, H);
    c.moveTo(k * cellX, H);
    c.lineTo(k * cellX + (H / cellY) * cellX, 0);
    c.stroke();
  }
  // Medallions down the long axis: a basalt lozenge, a tuff ring, a pale heart.
  const mid = H / 2;
  for (let along = -3; along <= 3; along++) {
    const x = W / 2 + along * 2 * cellX;
    for (const [grow, colour] of [
      [1.0, basalt],
      [0.78, tuff],
      [0.56, light],
      [0.3, basalt],
    ]) {
      c.fillStyle = colour;
      c.beginPath();
      c.moveTo(x, mid - cellY * grow * 1.4);
      c.lineTo(x + cellX * grow, mid);
      c.lineTo(x, mid + cellY * grow * 1.4);
      c.lineTo(x - cellX * grow, mid);
      c.closePath();
      c.fill();
    }
  }
  c.restore();
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

function plazaGeometry() {
  const { halfWidth, straight } = OVAL,
    axis = new T.Vector2(...OVAL.axis).normalize(),
    across = new T.Vector2(axis.y, -axis.x),
    centre = new T.Vector2(...OVAL.centre);
  const ring = [],
    local = [];
  for (let k = 0; k < 96; k++) {
    const a = ((k + 0.5) / 96) * Math.PI * 2,
      end = Math.cos(a) >= 0 ? 1 : -1,
      along = end * straight + halfWidth * Math.cos(a),
      side = halfWidth * Math.sin(a);
    local.push([along, side]);
    ring.push(
      new T.Vector2(
        centre.x + axis.x * along + across.x * side,
        centre.y + axis.y * along + across.y * side,
      ),
    );
  }
  const out = geometryWriter();
  out.tone(0xffffff);
  out.cap(ring, 0.07);
  const g = out.build(),
    length = straight + halfWidth;
  // Map the rug across the stadium: u along the axis, v across it.
  local.forEach(([along, side], i) =>
    g.attributes.uv.setXY(i, (along + length) / (2 * length), 1 - (side + halfWidth) / (2 * halfWidth)),
  );
  return g;
}

// DC33 WINDOWS: London's ordinary blocks on a December evening. The atlas
// glass on the brick terraces and Portland offices read almost all black
// (a dark metallic pane under an overcast sky), and the shopfronts empty.
// This lights them in the wall shader, so it costs no draw call and every
// pane falls with its own wall when a block is smashed (the clip hook cuts
// it like any other texel). Upper floors keep shadeCity's choice per window
// (dark room, blind, lit room): lit rooms glow gold under a ceiling lamp,
// some behind drawn curtains or a blind, a few with a small Christmas tree,
// a string of fairy lights or a wreath. Each street bay's shop gets one of
// six window displays (presents, trees, coats on mannequins, a cafe
// counter, a florist's wreaths, shelves of books and toys) in its own light
// colour, under an evergreen garland and a scalloped string of bulbs.
// Detail fades to the plain glow once a pane is a few pixels across.
// London only: Yerevan's walls never see this hook.
const LONDON_WINDOWS_COMMON = /* glsl */ `
float lwHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
// Festive colours: red, gold, green, white, blue.
vec3 lwPick(float k) {
  k = floor(fract(k) * 5.0);
  return k < 1.0 ? vec3(0.78, 0.06, 0.05) : k < 2.0 ? vec3(0.95, 0.66, 0.16)
    : k < 3.0 ? vec3(0.07, 0.4, 0.15) : k < 4.0 ? vec3(0.92, 0.9, 0.84) : vec3(0.12, 0.26, 0.72);
}
// A scalloped string of bulbs across a pane: n bulbs over spans scallops
// hanging from y0 with sag; returns the bulb disc, the halo in .y and the
// wire in .z. a scales x for the pane's aspect.
vec3 lwString(vec2 p, float y0, float sag, float spans, float n, float r, float a, float aa) {
  float q = fract(p.x * spans);
  float wy = y0 - sag * 4.0 * q * (1.0 - q);
  float bx = (floor(p.x * n) + 0.5) / n;
  float bq = fract(bx * spans);
  float by = y0 - sag * 4.0 * bq * (1.0 - bq) - r * 0.6;
  float d = length((p - vec2(bx, by)) * vec2(a, 1.0));
  return vec3(1.0 - smoothstep(r, r + aa, d), exp(-d / (r * 2.5)), 1.0 - smoothstep(0.0, 0.004 + aa, abs(p.y - wy)));
}`;

// PARIS DC41 STYLE: Paris panes. The dormer glass of the "mansard" tile,
// the entresol window over each shop, then the French window of "upper"
// and "upper2" (canvas 84..172 x 52..234).
const PARIS_GLASS = PARIS
  ? `(abs(strip - ${STRIPS.indexOf("mansard")}.0) < 0.5
            ? clamp(vec2((t.x - 0.406) / 0.188, (t.y - 0.117) / 0.422), 0.0, 1.0)
            : abs(strip - ${STRIPS.indexOf("shop")}.0) < 0.5
            ? clamp(vec2((t.x - 0.227) / 0.547, (t.y - 0.758) / 0.164), 0.0, 1.0)
            : clamp(vec2((t.x - 0.328) / 0.344, (t.y - 0.086) / 0.711), 0.0, 1.0))`
  : "clamp(vec2((t.x - 0.348) / 0.305, (t.y - 0.199) / 0.571), 0.0, 1.0)";

// PARIS DC41 STYLE: the rest of a Haussmann front, in the same wall shader
// (no extra draw, and it falls with its wall). On atlas fronts:
//  - a continuous wrought-iron balcony across the second floor and the top
//    wall floor (the seed carries the top floor, see geometryWriter lift),
//    on its stone slab, with the slab's shade on the storey below;
//  - each shop's colours: a painted fascia and frame (green, oxblood, navy,
//    black, teal or plum), a striped or plain awning, and a sign lettered
//    from the "signs" sheet, gold or cream, lit at night.
// Patterns are analytic and fade to their average once a tile is a few
// pixels across; the sign sample uses explicit gradients so its mip level
// matches the wall's.
const PARIS_FACADE = !PARIS
  ? ""
  : /* glsl */ `
  {
    float su = vMapUv.x * ${STRIPS.length}.0;
    float strip = floor(su);
    vec2 t = vec2(fract(su), fract(vMapUv.y));
    float storey = floor(vMapUv.y);
    vec2 duvx = dFdx(vMapUv), duvy = dFdy(vMapUv);
    float px = max(fwidth(su), fwidth(vMapUv.y));
    vec2 signGx = duvx * vec2(1.039, 0.801), signGy = duvy * vec2(1.039, 0.801);
    // The relief fronts' awnings tilt out, so the shop strip skips the
    // upright test.
    if (abs(vCityNormal.y) < 0.5 || abs(strip - ${STRIPS.indexOf("shop")}.0) < 0.5) {
      float fade = smoothstep(0.012, 0.05, px);
      if (abs(strip - ${STRIPS.indexOf("shop")}.0) < 0.5 && t.y > 0.045 && t.y < 0.72) {
        float k = lwHash(vec2(vSeed * 13.1, 4.7));
        float k2 = lwHash(vec2(vSeed * 7.3, 1.9));
        float k3 = lwHash(vec2(vSeed * 3.7, 8.1));
        vec3 shop = k < 0.2 ? vec3(0.012, 0.075, 0.035) : k < 0.38 ? vec3(0.16, 0.018, 0.02)
          : k < 0.54 ? vec3(0.012, 0.025, 0.1) : k < 0.68 ? vec3(0.012) : k < 0.84 ? vec3(0.01, 0.07, 0.075) : vec3(0.07, 0.018, 0.055);
        vec3 awning = k2 < 0.18 ? vec3(0.5, 0.03, 0.03) : k2 < 0.32 ? vec3(0.03, 0.2, 0.07)
          : k2 < 0.46 ? vec3(0.02, 0.05, 0.24) : k2 < 0.58 ? vec3(0.24, 0.02, 0.04)
          : k2 < 0.7 ? vec3(0.62, 0.36, 0.04) : k2 < 0.8 ? vec3(0.66, 0.18, 0.03) : k2 < 0.9 ? vec3(0.02) : vec3(0.05, 0.16, 0.14);
        float shut = step(0.94, lwHash(vec2(vSeed * 17.3, 2.1)));
        vec3 base = texture2D(map, vMapUv).rgb;
        float lum = dot(base, vec3(0.3333));
        float isGlass = step(0.3, texture2D(roughnessMap, vRoughnessMapUv).b);
        if (t.y > 0.594 && t.x > 0.016 && t.x < 0.984) {
          // Fascia: shop colour with its mouldings, and the sign.
          vec3 col = shop * (0.6 + 1.6 * lum);
          if (t.y > 0.6 && t.y < 0.705 && t.x > 0.04 && t.x < 0.96) {
            float row = floor(k3 * 8.0);
            vec2 lp = vec2((t.x - 0.03) / 0.94, (t.y - 0.594) / 0.117);
            vec2 suvS = vec2((${STRIPS.indexOf("signs")}.0 * 256.0 + 3.0 + lp.x * 250.0) / ${STRIPS.length * 256}.0,
              1.0 - (row * 32.0 + 4.0 + (1.0 - lp.y) * 24.0) / 256.0);
            float ink = textureGrad(map, suvS, signGx, signGy).r;
            vec3 letter = k3 > 0.5 ? vec3(0.85, 0.58, 0.16) : vec3(0.82, 0.78, 0.62);
            col = mix(col, letter, ink);
            totalEmissiveRadiance += letter * ink * 0.55 * (1.0 - shut);
          }
          diffuseColor.rgb = col;
          metalnessFactor = 0.0;
          roughnessFactor = 0.45;
        } else if (t.y > 0.453 && t.y <= 0.594 && isGlass < 0.5) {
          // Awning: stripes (a pattern that fades to its mean far away) or
          // plain, shaded by the painted canvas; lit from the shop below.
          float stripe = step(0.5, fract(t.x * 6.0));
          float striped = step(0.45, k2) * step(k2, 0.92);
          vec3 b2 = mix(awning, vec3(0.8, 0.77, 0.7), striped);
          vec3 c = mix(mix(awning, b2, stripe), (awning + b2) * 0.5, fade);
          diffuseColor.rgb = c * (0.35 + 0.75 * lum);
          totalEmissiveRadiance += c * 0.08 * (1.0 - shut) * smoothstep(0.5, 0.453, t.y);
          metalnessFactor = 0.0;
          roughnessFactor = 0.8;
        } else if (t.y <= 0.453 && isGlass < 0.5 && (t.x < 0.08 || t.x > 0.92 || abs(t.x - 0.5) < 0.012 || t.y < 0.063)) {
          // Shopfront frame, mullion and stall riser in the shop colour.
          diffuseColor.rgb = shop * (0.6 + 1.6 * lum);
          metalnessFactor = 0.0;
          roughnessFactor = 0.5;
        }
      } else if ((abs(strip - ${STRIPS.indexOf("upper")}.0) < 0.5 || abs(strip - ${STRIPS.indexOf("upper2")}.0) < 0.5) && vSeed >= 1.0) {
        float topFloor = floor(vSeed);
        float here = step(abs(storey - 1.0), 0.1) + step(abs(storey - topFloor), 0.1);
        float under = step(abs(storey - 0.0), 0.1) + step(abs(storey - topFloor + 1.0), 0.1);
        if (here > 0.0) {
          // Rails at 1.0 m and 0.25 m, balusters every 0.36 m, a band of
          // rings between them; the stone slab at the foot.
          float py = fwidth(vMapUv.y), pxx = fwidth(su);
          float band = 1.0 - smoothstep(0.0, py, abs(t.y - 0.335) - 0.011);
          band = max(band, 1.0 - smoothstep(0.0, py, abs(t.y - 0.068) - 0.008));
          band = max(band, 1.0 - smoothstep(0.0, py, abs(t.y - 0.3) - 0.004));
          float zone = step(0.06, t.y) * step(t.y, 0.346);
          float bx = abs(fract(t.x * 8.0) - 0.5) / 8.0;
          float bal = (1.0 - smoothstep(0.0, pxx, bx - 0.004)) * zone;
          vec2 q = vec2((fract(t.x * 8.0 + 0.5) - 0.5) / 8.0 * 2.9, (t.y - 0.18) * 3.0);
          float ring = (1.0 - smoothstep(0.0, max(pxx, py) * 3.0, abs(length(q) - 0.13) - 0.016)) * step(0.075, t.y) * step(t.y, 0.29);
          float cov = max(band, max(bal, ring));
          cov = mix(cov, zone * 0.42, fade);
          float slab = 1.0 - smoothstep(0.0, py, t.y - 0.05);
          diffuseColor.rgb *= 1.0 + 0.18 * slab;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.018, 0.018, 0.02), cov);
          totalEmissiveRadiance *= 1.0 - cov;
          metalnessFactor = mix(metalnessFactor, 0.3, cov);
          roughnessFactor = mix(roughnessFactor, 0.55, cov);
        } else if (under > 0.0) {
          // The slab's shade on the top of the storey below.
          diffuseColor.rgb *= 1.0 - 0.45 * smoothstep(0.9, 1.0, t.y);
        }
      }
    }
  }`;

const LONDON_WINDOWS = /* glsl */ `
#if defined(USE_ROUGHNESSMAP) && defined(USE_MAP)
  {
    float lwGlass = step(0.3, texture2D(roughnessMap, vRoughnessMapUv).b);
    if (lwGlass > 0.5 && abs(vCityNormal.y) < 0.5) {
      float su = vMapUv.x * ${STRIPS.length}.0;
      float strip = floor(su);
      vec2 t = vec2(fract(su), fract(vMapUv.y));
      float storey = floor(vMapUv.y);
      vec3 glow = vec3(0.0);
      float lwLit = 0.0;
      if (abs(strip - ${STRIPS.indexOf("shop")}.0) < 0.5${PARIS ? " && t.y < 0.6" : ""}) {
        // Shop glass: canvas box 28..228 x 78..228 of the "shop" tile, a
        // mullion down the middle (Paris: PARIS_SHOP, under the awning).
        vec2 p = clamp(vec2(${PARIS ? "(t.x - 0.078) / 0.844, (t.y - 0.0625) / 0.391" : "(t.x - 0.109) / 0.782, (t.y - 0.109) / 0.586"}), 0.0, 1.0);
        float aa = max(fwidth(p.x), fwidth(p.y));
        float detail = 1.0 - smoothstep(0.025, 0.08, aa);
        float id = lwHash(vec2(vSeed * 17.3, 2.1));
        float kind = floor(lwHash(vec2(vSeed * 5.7, 9.4)) * 6.0);
        vec3 tint = id < 0.3 ? vec3(1.0, 0.66, 0.34) : id < 0.55 ? vec3(1.0, 0.78, 0.52)
          : id < 0.72 ? vec3(1.0, 0.6, 0.5) : id < 0.88 ? vec3(0.86, 0.88, 0.95) : vec3(1.0, 0.52, 0.22);
        float hx = fract(p.x * 2.0);
        vec3 room = tint * (0.42 + 0.6 * smoothstep(0.1, 0.95, p.y)) * (0.85 + 0.15 * cityNoise(p * vec2(9.0, 5.0) + vSeed * 31.0));
        vec3 item = vec3(-1.0);
        float shine = 0.35;
        if (kind < 1.0) {
          // Presents stacked on the display floor, ribbons across each.
          vec2 c = vec2(p.x * 9.0, p.y * 11.0);
          float hgt = 1.0 + floor(lwHash(vec2(floor(c.x), vSeed)) * 3.6);
          if (c.y < hgt) {
            vec2 f = fract(c);
            item = lwPick(lwHash(floor(c) + vSeed));
            if (abs(f.x - 0.5) < 0.09 || abs(f.y - 0.5) < 0.09) item = vec3(0.96, 0.78, 0.3);
            if (f.x < 0.07 || f.y < 0.06) item *= 0.35;
            shine = 0.5;
          }
        } else if (kind < 2.0) {
          // A decorated fir in each half, baubles and a star.
          float dx = abs(hx - 0.5);
          float w = (0.86 - p.y) * 0.44 * (0.82 + 0.18 * fract(p.y * 7.0));
          if (p.y > 0.1 && p.y < 0.86 && dx < w) {
            item = vec3(0.04, 0.2, 0.08);
            shine = 0.12;
            vec2 b = vec2(hx * 11.0, p.y * 13.0);
            float h2 = lwHash(floor(b) + vSeed);
            if (h2 > 0.5 && length(fract(b) - 0.5) < 0.32) {
              item = lwPick(h2 * 7.0);
              shine = h2 > 0.78 ? 3.0 : 0.7;
            }
          }
          if (p.y < 0.1 && dx < 0.05) item = vec3(0.3, 0.17, 0.08);
          if (length((vec2(hx, p.y) - vec2(0.5, 0.88)) * vec2(0.9, 1.0)) < 0.04) { item = vec3(1.0, 0.85, 0.45); shine = 3.5; }
        } else if (kind < 3.0) {
          // Three mannequins in winter coats.
          float m = fract(p.x * 3.0) - 0.5;
          float who = floor(p.x * 3.0);
          float hc = lwHash(vec2(who, vSeed * 3.0));
          vec3 coat = hc < 0.35 ? lwPick(hc * 3.0) : hc < 0.7 ? vec3(0.55, 0.38, 0.22) : vec3(0.1, 0.1, 0.12);
          float body = 0.15 - 0.05 * smoothstep(0.42, 0.62, p.y) + 0.05 * smoothstep(0.3, 0.08, p.y);
          if (p.y > 0.08 && p.y < 0.62 && abs(m) < body) { item = coat; shine = 0.3; }
          if (abs(m) < 0.16 && abs(p.y - 0.6) < 0.025) item = lwPick(hc * 9.0 + 0.2);
          if (length(vec2(m * 1.4, p.y - 0.69)) < 0.065) { item = vec3(0.86, 0.82, 0.76); shine = 0.3; }
          if (p.y < 0.08 && abs(m) < 0.025) item = vec3(0.08);
        } else if (kind < 4.0) {
          // Cafe and bakery: counter, cakes under domes, pendant lamps.
          if (p.y < 0.26) { item = vec3(0.4, 0.23, 0.11) * (0.8 + 0.2 * step(0.5, fract(p.x * 18.0))); shine = 0.25; }
          vec2 c = vec2(fract(p.x * 6.0) - 0.5, p.y - 0.26);
          if (c.y > 0.0 && c.y < 0.13 && length(c * vec2(1.0, 1.5)) < 0.3) {
            item = lwHash(vec2(floor(p.x * 6.0), vSeed)) > 0.5 ? vec3(0.96, 0.86, 0.72) : vec3(0.55, 0.2, 0.12);
            shine = 0.55;
          }
          vec2 lp = vec2(fract(p.x * 3.0), p.y);
          if (abs(lp.x - 0.5) < 0.006 && p.y > 0.75) item = vec3(0.06);
          if (length((lp - vec2(0.5, 0.73)) * vec2(0.6, 1.0)) < 0.045) { item = vec3(1.0, 0.8, 0.45); shine = 4.0; }
        } else if (kind < 5.0) {
          // Florist: a wreath with a red bow in each half, poinsettias below.
          vec2 hp = vec2(hx, p.y);
          float r = length((hp - vec2(0.5, 0.58)) * vec2(0.9, 1.0));
          if (abs(r - 0.2) < 0.055) {
            item = vec3(0.05, 0.24, 0.09);
            shine = 0.15;
            if (lwHash(floor(hp * 32.0)) > 0.8) { item = vec3(0.85, 0.1, 0.06); shine = 0.6; }
          }
          if (length((hp - vec2(0.5, 0.37)) * vec2(0.9, 1.6)) < 0.05) { item = vec3(0.78, 0.04, 0.05); shine = 0.45; }
          if (p.y < 0.2) {
            item = lwHash(floor(vec2(p.x * 15.0, p.y * 9.0)) + vSeed) > 0.4 ? vec3(0.75, 0.04, 0.06) : vec3(0.05, 0.22, 0.08);
            shine = 0.35;
          }
        } else {
          // Books and toys on lit shelves.
          float shelf = fract(p.y * 4.0);
          float row = floor(p.y * 4.0);
          if (shelf < 0.06) { item = vec3(0.36, 0.25, 0.15); shine = 0.2; }
          else if (shelf < 0.64) {
            float hh = lwHash(vec2(floor(p.x * 38.0 + row * 3.1), row + vSeed));
            if (shelf < 0.26 + 0.38 * hh) { item = lwPick(hh * 3.7) * (0.6 + 0.4 * fract(hh * 13.0)); shine = 0.4; }
          }
        }
        vec3 col = item.r >= 0.0 ? mix(room, item * (0.3 + shine), detail) : room;
        // Evergreen garland along the head, red and gold baubles in it, and
        // a scalloped string of bulbs under it. Both stay on further out
        // than the display, so a street of shops still reads festive.
        float far = 1.0 - smoothstep(0.06, 0.22, aa);
        if (p.y > 0.86 + 0.025 * sin(p.x * 61.0)) {
          vec3 g = vec3(0.04, 0.19, 0.07) * 0.42;
          float gb = lwHash(vec2(floor(p.x * 34.0), floor(p.y * 14.0)) + vSeed);
          if (gb > 0.7) g = gb > 0.85 ? vec3(0.96, 0.7, 0.2) * 1.2 : vec3(0.82, 0.06, 0.05) * 1.2;
          col = mix(col, mix(vec3(0.3, 0.12, 0.06), g, detail), far);
        }
        vec3 bulbs = lwString(p, 0.84, 0.08, 4.0, 28.0, 0.011, 0.9, aa);
        col = mix(col, vec3(0.05), bulbs.z * detail * 0.7);
        glow = col * 1.1 + vec3(1.0, 0.72, 0.36) * (bulbs.x * 5.0 * detail + bulbs.y * 0.45 * far);
        // A few shops have shut for the night: only the display lights.
        if (id > 0.94) glow *= 0.3;
        lwLit = 1.0;
      } else {
        // Sash panes (canvas 89..167 x 59..205 of "upper") or the curtain
        // wall of the "modern" tile (8..248 x 34..230).
        bool modern = abs(strip - ${STRIPS.indexOf("modern")}.0) < 0.5;
        vec2 p = modern
          ? clamp(vec2((t.x - 0.031) / 0.938, (t.y - 0.102) / 0.765), 0.0, 1.0)
          : ${PARIS_GLASS};
        float a = modern ? 1.2 : ${PARIS ? `abs(strip - ${STRIPS.indexOf("mansard")}.0) < 0.5 ? 0.34 : abs(strip - ${STRIPS.indexOf("shop")}.0) < 0.5 ? 1.86 : 0.46` : "0.46"};
        float aa = max(fwidth(p.x), fwidth(p.y));
        float detail = 1.0 - smoothstep(0.035, 0.1, aa);
        // The same per-window pick shadeCity uses: above 0.62 a lit room,
        // 0.3 to 0.62 a blind, about half of those lit behind it.
        float pick = cityHash(vec2(vSeed * 91.7, storey + 0.5));
        float k2 = lwHash(vec2(vSeed * 3.1, storey + 7.3));
        float on = pick > 0.62 ? 1.0 : (pick > 0.3 && k2 > 0.5 ? 0.75 : 0.0);
        if (on > 0.0) {
          vec3 warm = mix(vec3(1.0, 0.5, 0.17), vec3(1.0, 0.72, 0.4), k2);
          if (modern) {
            // Offices: cooler and dimmer, and fewer of them still lit.
            warm = mix(warm, vec3(0.9, 0.88, 0.8), 0.5) * 0.45;
            on *= step(0.5, k2);
          }
          float lamp = exp(-6.0 * length((p - vec2(0.5 + 0.4 * (k2 - 0.5), 0.8)) * vec2(a, 1.0)));
          vec3 col = warm * (0.5 + 0.5 * smoothstep(0.1, 0.95, p.y) + 0.6 * lamp);
          // Curtains drawn back to the sides.
          if (k2 > 0.4 && !modern) {
            float cw = 0.12 + 0.12 * fract(k2 * 7.0);
            float cur = 1.0 - smoothstep(cw, cw + 0.04, min(p.x, 1.0 - p.x));
            col = mix(col, (lwPick(k2 * 11.0) * 0.5 + 0.12) * warm, cur * 0.85 * detail);
          }
          float deco = lwHash(vec2(vSeed * 7.7, storey + 1.3));
          if (deco < 0.18 && !modern) {
            // A small Christmas tree on the sill.
            float dx = abs(p.x - 0.5) * a * 2.0;
            if (p.y > 0.03 && p.y < 0.55 && dx < (0.55 - p.y) * 0.9) {
              col = mix(col, vec3(0.03, 0.12, 0.05), detail);
              vec2 b = vec2(p.x * 6.0, p.y * 15.0);
              float h2 = lwHash(floor(b) + storey + vSeed);
              if (h2 > 0.45 && length(fract(b) - 0.5) < 0.34) col = mix(col, lwPick(h2 * 5.0) * 3.0, detail);
            }
            if (length((p - vec2(0.5, 0.57)) * vec2(a, 1.0)) < 0.03) col = mix(col, vec3(3.0, 2.3, 1.1), detail);
          } else if (deco < 0.36) {
            // Fairy lights swagged across the head of the window.
            vec3 s = lwString(p, 0.95, 0.08, modern ? 3.0 : 1.0, modern ? 18.0 : 7.0, 0.025, a, aa);
            vec3 bc = deco < 0.27 ? vec3(1.0, 0.78, 0.4) : lwPick(floor(p.x * (modern ? 18.0 : 7.0)) * 0.37 + storey * 0.21);
            col = mix(col, vec3(0.05), s.z * 0.6 * detail);
            col += bc * (s.x * 4.0 + s.y * 0.5) * detail;
          } else if (deco < 0.48 && !modern) {
            // A wreath hung in the middle of the sash, with a red bow.
            float r = length((p - vec2(0.5, 0.6)) * vec2(a, 1.0));
            if (abs(r - 0.085) < 0.028) col = mix(col, vec3(0.04, 0.2, 0.07) * 1.5, detail);
            if (length((p - vec2(0.5, 0.51)) * vec2(a, 1.0)) < 0.022) col = mix(col, vec3(0.9, 0.06, 0.05), detail);
          }
          // A blind glows soft and amber where it hangs over the pane.
          if (cityBlind > 0.5) col = warm * vec3(0.62, 0.5, 0.36);
          glow = col * on * 1.05;
          lwLit = on;
        }
      }
      // A lit pane is seen into, not mirrored: drop the reflection and the
      // dark glass so the room's light carries.
      totalEmissiveRadiance += glow;
      diffuseColor.rgb *= 1.0 - 0.75 * lwLit;
      metalnessFactor *= 1.0 - 0.85 * lwLit;
      roughnessFactor = mix(roughnessFactor, 0.5, lwLit);
    }
  }
${PARIS_FACADE}
#endif`;

// DC43 TOWNS: Downtown Dubai facades, in the same wall shader (no extra
// draw). It replaces the festive London windows and shadeCity's per-pane
// dark rooms and white blinds, which read as a black and white checkerboard
// on glass towers. Every tower keeps one coherent curtain wall: its glass
// colour is its building tone (blue steel, champagne, bronze, silver, teal),
// and the tone also picks its fin rhythm, spandrel depth and frame metal.
//  - "modern" strip above the base: tinted reflective glass, slender
//    vertical aluminium fins with a shadow edge, spandrel panels per storey,
//    a few softly lit offices;
//  - "modern" ground storey and the "shop" strip: retail entrances, warm
//    varied interiors behind bronze frames, a canopy and a lit fascia;
//  - "upper" strip (sand-render mid-rises): a balcony band on every storey
//    (slab, tinted glass balustrade, rail) and coherent dark glass.
// Detail fades to its average once a bay is a few pixels across.
// Shopfront in tile space t (0..1 both ways). Returns the colour; glow,
// metal and rough come back through the out params. Placed after the
// DUBAI_COMMON helpers (dcBox, dcRect) it uses.
const DC_SHOP = /* glsl */ `
vec3 dcShop(vec2 t, float seed, float far, out vec3 glow, out float metal, out float rough) {
  float k = lwHash(vec2(seed * 17.3, 2.1));
  float k2 = lwHash(vec2(seed * 5.7, 9.4));
  vec3 frame = k2 < 0.5 ? vec3(0.085, 0.065, 0.045) : k2 < 0.8 ? vec3(0.04, 0.042, 0.046) : vec3(0.36, 0.3, 0.2);
  vec3 tint = k < 0.3 ? vec3(1.0, 0.74, 0.46) : k < 0.55 ? vec3(1.0, 0.86, 0.68)
    : k < 0.75 ? vec3(0.95, 0.9, 0.84) : k < 0.9 ? vec3(1.0, 0.66, 0.4) : vec3(0.86, 0.9, 1.0);
  glow = vec3(0.0);
  metal = 0.2;
  rough = 0.5;
  vec2 ft = fwidth(t); // DC45 RETAIL: outside branches, derivatives stay valid
  if (t.y < 0.045) return vec3(0.05, 0.045, 0.04); // granite plinth
  if (t.y > 0.8) {
    // Fascia: bronze or dark band, a lit letter strip in its middle.
    vec3 col = frame * 1.4;
    metal = 0.6; rough = 0.35;
    float sw = 0.16 + 0.12 * k;
    if (t.y > 0.86 && t.y < 0.94 && abs(t.x - 0.5) < sw) {
      // DC45 RETAIL: crisp block capitals instead of blurred dashes. Each
      // letter cell picks bars (left, right, top, middle, bottom, centre
      // stem) from a hash; edges are box filtered so they stay sharp close
      // up and settle to their average far away. Some cells are word gaps.
      float n = floor(7.0 + 6.0 * k2);
      vec2 c = vec2((t.x - 0.5 + sw) / (2.0 * sw) * n, (t.y - 0.86) / 0.08);
      float li = floor(c.x);
      c.x = fract(c.x);
      vec2 w = max(ft * vec2(n / (2.0 * sw), 12.5) * 1.25, vec2(1e-4));
      float h = lwHash(vec2(li, seed * 9.0));
      float g = 0.0;
      float sx = 0.17, sy = 0.15;
      float bl = step(0.5, fract(h * 2.0)), br = step(0.5, fract(h * 4.0)), bt = step(0.5, fract(h * 8.0));
      float bm = step(0.5, fract(h * 16.0)), bb = step(0.5, fract(h * 32.0));
      float bs = (1.0 - max(bl, br)); // no side bar: a centre stem (I, T)
      g = max(g, bl * dcRect(c, vec4(0.18, 0.12, 0.18 + sx, 0.88), w));
      g = max(g, br * dcRect(c, vec4(0.82 - sx, 0.12, 0.82, 0.88), w));
      g = max(g, bt * dcRect(c, vec4(0.18, 0.88 - sy, 0.82, 0.88), w));
      g = max(g, bm * dcRect(c, vec4(0.18, 0.5 - 0.5 * sy, 0.82, 0.5 + 0.5 * sy), w));
      g = max(g, bb * dcRect(c, vec4(0.18, 0.12, 0.82, 0.12 + sy), w));
      g = max(g, bs * dcRect(c, vec4(0.5 - 0.5 * sx, 0.12, 0.5 + 0.5 * sx, 0.88), w));
      g *= step(0.14, h) * step(0.1, lwHash(vec2(floor(li / 4.0), seed * 3.0)));
      g = mix(g, 0.22, far);
      vec3 ink = k2 > 0.6 ? vec3(1.0, 0.84, 0.56) : k2 > 0.3 ? vec3(0.96, 0.96, 0.93) : vec3(0.98, 0.9, 0.78);
      col = mix(col, ink, g);
      glow = ink * g * 0.55;
    }
    return col;
  }
  if (t.y > 0.72) {
    // DC44 FACADE: about half the units hang a fabric awning instead: two
    // tone stripes (forest, burgundy, navy or sand on cream), a darker
    // scalloped valance, the fold shading toward its foot.
    float ka = lwHash(vec2(seed * 3.3, 5.1));
    if (ka > 0.5) {
      vec3 cloth = ka < 0.62 ? vec3(0.1, 0.26, 0.17) : ka < 0.75 ? vec3(0.42, 0.08, 0.09)
        : ka < 0.88 ? vec3(0.08, 0.13, 0.28) : vec3(0.62, 0.46, 0.26);
      float stripe = mix(step(0.5, fract(t.x * 9.0)), 0.5, far);
      vec3 col = mix(cloth, vec3(0.86, 0.82, 0.72), stripe * step(0.4, fract(ka * 7.0)));
      float sc = fract(t.x * 9.0) - 0.5;
      float val = step(t.y, 0.745 - 0.012 * (1.0 - 4.0 * sc * sc) * (1.0 - far));
      col *= mix(0.78 + 0.3 * smoothstep(0.72, 0.8, t.y), 0.7, val);
      metal = 0.0; rough = 0.85;
      glow = col * 0.06;
      return col;
    }
    // Canopy: dark soffit with down-lights along it.
    float dl = 1.0 - smoothstep(0.08, 0.16, abs(fract(t.x * 4.0) - 0.5));
    glow = vec3(1.0, 0.78, 0.5) * dl * smoothstep(0.76, 0.72, t.y) * (1.0 - far) * 0.6;
    metal = 0.5; rough = 0.4;
    return frame * 0.9;
  }
  // DC45 RETAIL: display glass looking into a lit room. A bronze frame and
  // transom; about one bay in three is the entrance (two glass leaves, pull
  // bars, a mat) instead of a centre mullion. Behind the glass a fake room
  // box (back wall, floor, ceiling, side walls) gives depth, warm spot pools
  // and ceiling downlights, and one of five displays fills the front:
  // fashion mannequins, jewellery vitrines, a cafe, a tech store, gifts and
  // books. A soft diagonal sheen stands in for diffuse reflections.
  bool door = lwHash(vec2(seed * 2.9, 3.3)) < 0.3;
  float type = floor(lwHash(vec2(seed * 11.1, 7.7)) * 5.0);
  float m = min(t.x, 1.0 - t.x);
  if (!door) m = min(m, abs(t.x - 0.5));
  if (m < 0.03 || abs(t.y - 0.62) < 0.012) { metal = 0.6; rough = 0.35; return frame; }
  if (door) {
    float dm = min(abs(t.x - 0.5) - 0.004, abs(abs(t.x - 0.5) - 0.24));
    if (dm < 0.01 && t.y < 0.62) { metal = 0.6; rough = 0.35; return frame * 1.3; }
    if (abs(abs(t.x - 0.5) - 0.035) < 0.006 && t.y > 0.22 && t.y < 0.42) {
      metal = 0.9; rough = 0.2; return vec3(0.75, 0.66, 0.5); // pull bars
    }
    if (t.y < 0.06 && abs(t.x - 0.5) < 0.22) return vec3(0.06, 0.05, 0.045); // mat
  }
  vec2 W = max(ft * vec2(1.25, 1.85), vec2(1e-4));
  vec3 lamp = vec3(1.0, 0.82, 0.58);
  if (type == 3.0) tint = vec3(0.86, 0.92, 1.0);
  if (type == 2.0) tint = vec3(1.0, 0.7, 0.42);
  vec3 room;
  if (t.y > 0.632) {
    // Clerestory over the transom: the ceiling seen from below, downlights.
    float s = dcBox(t.x * 4.0, 0.42, 0.58, W.x * 4.0) * dcBox(t.y, 0.665, 0.69, W.y);
    room = tint * 0.1 + lamp * s * 1.6;
  } else {
    vec2 q = vec2(t.x, (t.y - 0.045) / 0.575); // 0..1 under the transom
    float dx = (abs(q.x - 0.5) - 0.3) / 0.2;
    float dyb = (0.24 - q.y) / 0.24;
    float dyt = (q.y - 0.86) / 0.14;
    float z = max(max(dx, dyb), dyt);
    if (z <= 0.0) {
      // Back wall, warm spot pools washing down it.
      float pool = smoothstep(0.32, 0.0, length(vec2(fract(q.x * 3.0) - 0.5, (q.y - 0.86) * 1.1)));
      room = tint * (0.32 + 0.9 * pool);
    } else if (dyb >= dx && dyb >= dyt) {
      // Polished floor: tile joints and the lights mirrored in it.
      float jx = (q.x - 0.5) / max(1.0 - 0.6 * (1.0 - z), 0.2);
      float tile = 1.0 - 0.25 * max(dcBox(jx * 4.0, 0.0, 0.04, W.x * 4.0), dcBox(z * 3.0, 0.0, 0.05, W.y * 18.0));
      float rf = smoothstep(0.3, 0.0, abs(fract(q.x * 3.0) - 0.5)) * (1.0 - z);
      room = tint * (0.22 + 0.16 * z) * tile + lamp * rf * 0.18;
    } else if (dyt >= dx) {
      // Ceiling with rows of downlights.
      float s = smoothstep(0.14, 0.06, length(vec2(fract(q.x * 4.0) - 0.5, (fract(z * 2.0 + 0.5) - 0.5) * 0.7)));
      room = tint * 0.12 + lamp * s * 1.4;
    } else {
      room = tint * (0.36 - 0.14 * z); // side walls
    }
    // The display in front of the room.
    float fx = fract(q.x * 3.0 + 0.5 * k) - 0.5;
    float fi = floor(q.x * 3.0 + 0.5 * k);
    bool aisle = door && abs(q.x - 0.5) < 0.2; // keep the entrance clear
    if (type == 0.0 && !aisle) {
      // Fashion: mannequins on a stone plinth, each in a spot.
      float ga = lwHash(vec2(fi, seed * 4.1));
      vec3 cloth = ga < 0.25 ? vec3(0.55, 0.08, 0.1) : ga < 0.5 ? vec3(0.06, 0.07, 0.1)
        : ga < 0.75 ? vec3(0.85, 0.8, 0.7) : vec3(0.1, 0.24, 0.32);
      float plinth = dcRect(vec2(fx, q.y), vec4(-0.38, 0.0, 0.38, 0.07), W * vec2(3.0, 1.7));
      float wv = q.y < 0.42 ? 0.05 + (0.42 - q.y) * 0.32 : 0.1 - (q.y - 0.42) * 0.12;
      float body = step(abs(fx), wv) * step(0.07, q.y) * step(q.y, 0.66);
      float head = step(length(vec2(fx, (q.y - 0.72) * 0.55)), 0.045);
      float spot = 0.7 + 0.6 * smoothstep(0.3, 0.0, abs(fx));
      room = mix(room, vec3(0.62, 0.58, 0.52) * tint, plinth);
      room = mix(room, cloth * tint * spot * 1.3, body);
      room = mix(room, vec3(0.8, 0.74, 0.66) * tint * spot, head);
    } else if (type == 1.0) {
      // Jewellery: a dim room, bright glass vitrines with sparkle.
      room *= 0.4;
      if (!aisle) {
        float vx = fract(q.x * 2.0) - 0.5;
        float vit = step(abs(vx), 0.38);
        float base = vit * step(q.y, 0.26);
        float top = vit * step(0.26, q.y) * step(q.y, 0.34);
        float sp = step(0.93, lwHash(floor(vec2(q.x * 60.0, q.y * 40.0)) + seed));
        room = mix(room, vec3(0.08, 0.05, 0.035), base);
        room = mix(room, vec3(1.0, 0.94, 0.82) * (0.75 + 0.9 * sp), top);
      }
      // Lit niches on the back wall.
      float ni = z <= 0.0 ? dcBox(q.x * 5.0, 0.3, 0.7, W.x * 5.0) * dcBox(q.y, 0.5, 0.66, W.y * 1.7) : 0.0;
      room = mix(room, lamp * 1.1, ni);
    } else if (type == 2.0) {
      // Cafe: a counter along the back, tables, chairs, pendant lamps.
      float ctr = z <= 0.0 ? step(q.y, 0.42) : 0.0;
      room = mix(room, vec3(0.16, 0.09, 0.05), ctr);
      room += lamp * ctr * dcBox(q.y, 0.4, 0.42, W.y * 1.7) * 0.8;
      if (!aisle) {
        float tbl = step(abs(fx), 0.17) * dcBox(q.y, 0.3, 0.33, W.y * 1.7) + step(abs(fx), 0.014) * step(q.y, 0.3);
        float chr = step(abs(abs(fx) - 0.26), 0.05) * step(q.y, 0.2) * step(0.17, q.y)
          + step(abs(abs(fx) - 0.3), 0.012) * step(q.y, 0.36);
        room = mix(room, vec3(0.05, 0.035, 0.025), clamp(tbl + chr, 0.0, 1.0));
      }
      float cord = step(abs(fx), 0.006) * step(0.8, q.y);
      float bulb = smoothstep(0.07, 0.04, length(vec2(fx, (q.y - 0.77) * 0.8)));
      room = mix(room, vec3(0.03), cord);
      room += lamp * bulb * 2.2;
    } else if (type == 3.0) {
      // Tech: a glowing screen wall, pale tables with devices on them.
      float scr = z <= 0.0 ? dcBox(q.x, 0.3, 0.7, W.x) * dcBox(q.y, 0.48, 0.78, W.y * 1.7) : 0.0;
      vec3 sc = mix(vec3(0.15, 0.45, 0.85), vec3(0.95, 0.4, 0.6), smoothstep(0.3, 0.7, q.x + 0.3 * sin(q.y * 9.0 + seed)));
      room = mix(room, sc * 1.1, scr);
      if (!aisle) {
        float tx = fract(q.x * 2.0) - 0.5;
        float tbl = step(abs(tx), 0.36) * dcBox(q.y, 0.24, 0.28, W.y * 1.7);
        float leg = step(abs(abs(tx) - 0.3), 0.02) * step(q.y, 0.24);
        float dev = step(abs(fract(q.x * 10.0) - 0.5), 0.22) * step(abs(tx), 0.34) * step(0.28, q.y) * step(q.y, 0.31);
        room = mix(room, vec3(0.85, 0.78, 0.66), tbl);
        room = mix(room, vec3(0.5, 0.52, 0.56), leg);
        room = mix(room, vec3(0.5, 0.75, 1.0) * 0.9, dev);
      }
    } else if (type == 4.0) {
      // Gifts and books: coloured spines on shelving, a front table.
      if (z <= 0.0 || (dx >= dyb && dx >= dyt)) {
        float row = fract(q.y * 6.0);
        float bk = lwHash(vec2(floor(q.x * 48.0), floor(q.y * 6.0) + seed));
        vec3 spine = 0.5 + 0.5 * cos(6.283 * (bk + vec3(0.0, 0.33, 0.67)));
        float sh = step(0.12, row) * step(row, 0.12 + 0.6 + 0.2 * bk) * step(0.2, q.y);
        room = mix(room, spine * tint * 0.55, sh * 0.85);
      }
      if (!aisle) {
        float tbl = step(abs(fx), 0.3) * step(q.y, 0.2);
        float stack = step(abs(fx), 0.26) * step(0.2, q.y) * step(q.y, 0.2 + 0.08 * lwHash(vec2(floor(q.x * 18.0), seed)));
        room = mix(room, vec3(0.2, 0.12, 0.07), tbl);
        room = mix(room, vec3(0.75, 0.3, 0.2) * tint, stack);
      }
    }
    if (door) room *= 1.15;
  }
  // A shut unit or two: dim, the shop light off.
  room *= k2 > 0.95 ? 0.22 : 1.0;
  room = mix(room, tint * 0.4, far);
  // Diffuse reflection: a soft diagonal sheen and the bright street low.
  float sheen = smoothstep(0.55, 1.0, 0.5 + 0.5 * sin((t.x * 1.2 + t.y * 0.8 + seed * 3.0) * 6.283));
  vec3 refl = vec3(0.62, 0.66, 0.74) * sheen * 0.07 + vec3(0.9, 0.78, 0.62) * 0.04 * smoothstep(0.35, 0.0, t.y);
  glow = room * 0.42 + refl;
  metal = 0.1;
  rough = 0.18;
  return room * 0.1 + refl;
}
`;
const DUBAI_COMMON = /* glsl */ `
// DC44 FACADE: box-filtered periodic pulses. dcBox is the share of a
// filter w wide around x that falls in [a, b] of each unit period, so a
// window grid stays crisp close up, reads at the skyline and fades to its
// true average instead of shimmering. a may be below 0, b above 1 is not.
float dcInt(float x, float a, float b) { return floor(x) * (b - a) + clamp(fract(x) - a, 0.0, b - a); }
float dcBox(float x, float a, float b, float w) {
  w = max(w, 1e-4);
  return clamp((dcInt(x - a + 0.5 * w, 0.0, b - a) - dcInt(x - a - 0.5 * w, 0.0, b - a)) / w, 0.0, 1.0);
}
float dcRect(vec2 p, vec4 r, vec2 w) { return dcBox(p.x, r.x, r.z, w.x) * dcBox(p.y, r.y, r.w, w.y); }
float dcNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lwHash(i), lwHash(i + vec2(1.0, 0.0)), f.x), mix(lwHash(i + vec2(0.0, 1.0)), lwHash(i + vec2(1.0)), f.x), f.y);
}
` + DC_SHOP;

const DUBAI_WINDOWS = /* glsl */ `
#if defined(USE_ROUGHNESSMAP) && defined(USE_MAP)
  if (abs(vCityNormal.y) < 0.5) {
    float su = vMapUv.x * ${STRIPS.length}.0;
    float strip = floor(su);
    vec2 t = vec2(fract(su), fract(vMapUv.y));
    float storey = floor(vMapUv.y);
    float pxu = fwidth(su), pxv = fwidth(vMapUv.y);
    float far = smoothstep(0.015, 0.07, max(pxu, pxv));
    // The building tone, its brightness (baked sky occlusion) taken out.
#if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
    vec3 tc = vColor.rgb;
#else
    vec3 tc = vec3(0.7, 0.74, 0.78);
#endif
    float tb = max(1e-3, max(tc.r, max(tc.g, tc.b)));
    vec3 tone = tc / tb;
    float tower = lwHash(vec2(tone.r * 7.31 + tone.b * 3.7, tone.g * 5.13));
    float warmT = clamp((tone.r - tone.b) * 3.0 + 0.5, 0.0, 1.0);
    vec3 eye = normalize(vCityWorld - cameraPosition);
    vec3 rd = reflect(eye, vCityNormal);
    float fres = pow(1.0 - clamp(dot(-eye, vCityNormal), 0.0, 1.0), 3.0);
    // Sunset sky in the glass: gold at the horizon, dusk blue overhead.
    vec3 sky = mix(vec3(1.0, 0.66, 0.36), vec3(0.34, 0.44, 0.62), smoothstep(0.0, 0.45, rd.y));
    // DC45 BLOCKS: the city across the street in the glass, a dark broken
    // skyline just over the reflected horizon, and a hot sun streak on it.
    float skyline = 0.03 + 0.13 * dcNoise(vec2(atan(rd.z, rd.x) * 11.0, 0.5)) * step(0.35, dcNoise(vec2(atan(rd.z, rd.x) * 4.0, 2.5)));
    sky = mix(vec3(0.13, 0.12, 0.12), sky, smoothstep(skyline - 0.015, skyline + 0.015, rd.y));
    sky += vec3(1.0, 0.7, 0.4) * 0.35 * smoothstep(0.035, 0.0, abs(rd.y - skyline - 0.04));
    bool modern = abs(strip - ${STRIPS.indexOf("modern")}.0) < 0.5;
    bool shop = abs(strip - ${STRIPS.indexOf("shop")}.0) < 0.5;
    bool upper = abs(strip - ${STRIPS.indexOf("upper")}.0) < 0.5;
    vec3 glow = vec3(0.0);
    // DC44 FACADE: continuous tile space for the filtered pulses (1.25 px
    // filter against shimmer), and the building's design and top wall floor
    // from its seed (upperWall); other walls fall back to the tone hash.
    vec2 P = vec2(su, vMapUv.y);
    vec2 W = vec2(pxu, pxv) * 1.25;
    bool info = vSeed >= 1.0;
    float design = info ? floor(floor(vSeed) / 128.0) : floor(tower * 8.0);
    float topF = info ? mod(floor(vSeed), 128.0) : 1e3;
    float bayR = fract(vSeed);
    bool crown = storey > topF - 0.5;
    if ((modern && vCityWorld.y < 4.3) || shop) {
      vec3 g; float mt, rg;
      vec2 st = modern ? vec2(fract(t.x * 2.0), t.y) : t;
      diffuseColor.rgb = dcShop(st, vSeed + (modern ? floor(t.x * 2.0) * 0.37 : 0.0), far, g, mt, rg);
      glow = g;
      metalnessFactor = mt;
      roughnessFactor = rg;
    } else if (modern) {
      // Curtain wall. Fins per bay 2..4, spandrel depth and frame metal per
      // tower, so neighbours differ but one tower reads as one skin.
      float nf = 2.0 + floor(tower * 3.0);
      float k3 = fract(tower * 13.7);
      float bandH = k3 < 0.35 ? 0.2 : k3 < 0.75 ? 0.1 : 0.05;
      vec3 glass = tc * (0.5 + 0.12 * fract(tower * 31.0));
      vec3 metalC = mix(vec3(0.66, 0.7, 0.74), vec3(0.78, 0.68, 0.5), warmT) * tb;
      // Faint pane-to-pane variation, like real glass batches.
      float pane = lwHash(vec2(floor(t.x * nf) + vSeed * 31.0, storey));
      glass *= 0.95 + 0.1 * pane * (1.0 - far);
      // DC44 FACADE: fins, shadow edges and bands are box filtered, so a
      // tower keeps its rhythm out to the skyline instead of going flat.
      float fw = 0.014;
      float fin = dcBox(P.x * nf + fw * nf, 0.0, 2.0 * fw * nf, W.x * nf);
      float shade = dcBox(P.x * nf, fw * nf, (fw + 0.035) * nf, W.x * nf);
      float band = dcBox(P.y, 0.0, bandH, W.y);
      float line = dcBox(P.y, bandH - 0.006, bandH + 0.006, W.y);
      // Some towers add a slim sunshade louvre at mid storey.
      float louvre = dcBox(P.y, 0.55, 0.57, W.y) * step(0.5, fract(tower * 7.1));
      vec3 col = glass * (1.0 - 0.3 * shade) * (1.0 - 0.12 * dcBox(P.y, bandH, bandH + 0.06, W.y));
      float mt = 0.75, rg = 0.14;
      col = mix(col, (k3 < 0.35 ? metalC * 0.55 : glass * 0.6), band);
      mt = mix(mt, 0.55, band); rg = mix(rg, 0.4, band);
      col = mix(col, metalC, max(max(fin, line * 0.7), louvre));
      mt = mix(mt, 0.85, fin); rg = mix(rg, 0.3, fin);
      float gm = (1.0 - band) * (1.0 - fin) * (1.0 - louvre);
      // A quarter of the towers are stone framed: broad sand piers at the
      // bay edges, a deep spandrel, punched glass with a reveal shadow and
      // a mullion, like the hotel towers along the Boulevard.
      if (info && mod(design, 4.0) > 2.5) {
        float open = dcBox(P.x, 0.11, 0.89, W.x) * dcBox(P.y, 0.24, 0.93, W.y);
        float rev = max(dcBox(P.x, 0.11, 0.16, W.x), dcBox(P.y, 0.86, 0.93, W.y)) * open;
        float mull = dcBox(P.x, 0.49, 0.51, W.x) * open;
        vec3 stone = mix(vec3(0.82, 0.74, 0.62), vec3(0.88, 0.84, 0.78), fract(tower * 3.3)) * (0.9 + 0.1 * tb);
        stone *= 1.0 - 0.1 * dcBox(P.y, 0.0, 0.02, W.y);
        vec3 gcol = mix(glass * 0.8 * (1.0 - 0.45 * rev), metalC * 0.5, mull);
        col = mix(stone, gcol, open);
        mt = mix(0.05, 0.75, open * (1.0 - mull));
        rg = mix(0.8, 0.14, open);
        gm = open * (1.0 - mull) * (1.0 - 0.5 * rev);
      }
      // Crown: the top storey closes in a metal band with a lit edge.
      if (crown) {
        float cap = dcBox(P.y, 0.64, 1.0, W.y);
        col = mix(col, metalC * 0.75, cap);
        mt = mix(mt, 0.8, cap); rg = mix(rg, 0.3, cap);
        gm *= 1.0 - cap;
        glow += vec3(1.0, 0.72, 0.4) * dcBox(P.y, 0.6, 0.64, W.y) * 0.6 * step(0.35, fract(tower * 5.7));
      }
      diffuseColor.rgb = col;
      metalnessFactor = mt;
      roughnessFactor = rg;
      glow += sky * (0.04 + 0.22 * fres) * gm * tb;
      // A few offices still lit: soft, warm or cool white, never harsh.
      float lit = step(0.9, lwHash(vec2(floor(t.x * nf) * 1.7 + vSeed * 53.0, storey * 1.31 + tower)));
      vec3 lamp = mix(vec3(1.0, 0.78, 0.52), vec3(0.85, 0.9, 1.0), step(0.6, pane));
      glow += lamp * lit * gm * (0.14 + 0.1 * smoothstep(0.1, 0.9, t.y));
      // Some towers carry a thin amber light line at each spandrel.
      glow += vec3(1.0, 0.7, 0.36) * line * step(0.72, tower) * 0.35;
    } else if (upper) {
      // DC44 FACADE: the sand mid-rise is drawn whole here, not from the
      // Yerevan sash atlas (whose shutters read as repeated brown boxes):
      // one of four designs per building, each in two variants,
      //  0 punched windows, some bays stacked with glass balconies;
      //  1 ribbon windows under a sunshade ledge, slim fins on the variant;
      //  2 stone piers framing full-height glazing and spandrel panels,
      //    pointed arches on the top storey;
      //  3 paired windows, alternate bays behind a geometric screen.
      // Every opening has a recess shadow, a sill, a frame and mullion and
      // its own room: blinds part drawn, a few lit. The crown storey ends in
      // a parapet or a glazed penthouse. All pulses are box filtered.
      normal = nonPerturbedNormal; // drop the atlas relief of the sashes
      float kind = mod(design, 4.0);
      float alt = step(3.5, design);
      float hB = lwHash(vec2(design * 3.7 + tower * 11.0, 1.3));
      float bayK = lwHash(vec2(bayR * 71.0, design + 0.5));
      float wx = dcNoise(vec2(vCityWorld.x + vCityWorld.z, vCityWorld.y * 0.4) * 0.15);
      vec3 wall = tc * (0.86 + 0.16 * wx);
      // Cladding joints: stone panels on piers and screens, render courses.
      float jn = kind > 1.5
        ? max(dcBox(P.y * 2.0, 0.0, 0.03, W.y * 2.0), dcBox(P.x * 2.0, 0.0, 0.02, W.x * 2.0))
        : dcBox(P.y, 0.0, 0.025, W.y);
      wall *= 1.0 - 0.1 * jn;
      vec3 gl = hB < 0.45 ? vec3(0.06, 0.09, 0.11) : hB < 0.8 ? vec3(0.12, 0.1, 0.075) : vec3(0.07, 0.11, 0.1);
      vec3 metalD = fract(hB * 5.3) < 0.6 ? vec3(0.05, 0.05, 0.055) : vec3(0.3, 0.25, 0.18);
      bool ribbon = kind > 0.5 && kind < 1.5;
      bool piers = kind > 1.5 && kind < 2.5;
      bool pent = crown && alt > 0.5 && !piers;
      float nx = kind < 0.5 ? (alt > 0.5 ? 2.0 : 1.0) : kind > 2.5 ? 2.0 : 1.0;
      vec4 r = kind < 0.5 ? (alt > 0.5 ? vec4(0.2, 0.22, 0.8, 0.86) : vec4(0.16, 0.22, 0.84, 0.86))
        : ribbon ? vec4(0.0, 0.3, 1.0, 0.84)
        : piers ? vec4(0.13, 0.0, 0.87, 1.0)
        : vec4(0.18, 0.2, 0.82, 0.88);
      float bal = kind < 0.5 && !pent ? step(0.45, bayK) : 0.0;
      float screen = kind > 2.5 && !pent ? step(0.5, bayK) : 0.0;
      if (bal > 0.5) r.y = 0.05;
      if (crown && !pent && !piers) r.w = min(r.w, 0.66);
      if (pent) r = vec4(0.0, 0.06, 1.0, 0.8);
      vec2 Q = vec2(P.x * nx, P.y), WQ = vec2(W.x * nx, W.y);
      float win = ribbon || pent ? dcBox(P.y, r.y, r.w, W.y) : dcRect(Q, r, WQ);
      if (crown && piers) {
        // Pointed arch heads on the top storey.
        float ax = clamp(abs(t.x - 0.5) / 0.37, 0.0, 1.0);
        float ay = 0.52 + 0.36 * pow(1.0 - ax, 0.6);
        win *= 1.0 - smoothstep(ay - pxv, ay + pxv, t.y);
      }
      float ly = clamp((t.y - r.y) / max(0.05, r.w - r.y), 0.0, 1.0);
      // Spandrel panels in the pier design.
      float spand = piers ? dcBox(P.y, 0.0, 0.24, W.y) * win : 0.0;
      if (piers) ly = clamp((t.y - 0.24) / 0.76, 0.0, 1.0);
      // Frames, mullions and transoms.
      float inner = ribbon || pent ? dcBox(P.y, r.y + 0.015, r.w - 0.015, W.y)
        : dcRect(Q, r + vec4(0.015, 0.015, -0.015, -0.015), WQ);
      float frameM = max(win - inner, 0.0);
      float mulls = ribbon ? 3.0 : pent ? 4.0 : 1.0;
      frameM = max(frameM, dcBox(P.x * nx * mulls + 0.01, 0.0, 0.02, W.x * nx * mulls) * win * (ribbon || pent ? 1.0 : 0.0));
      frameM = max(frameM, dcBox(Q.x, 0.49, 0.51, WQ.x) * win * (ribbon || pent ? 0.0 : 1.0));
      frameM = max(frameM, dcBox(P.y, 0.24, 0.255, W.y) * win * (piers ? 1.0 : 0.0));
      frameM = max(frameM, dcBox(P.y, r.y + 0.78 * (r.w - r.y), r.y + 0.78 * (r.w - r.y) + 0.012, W.y) * win * (kind < 0.5 || kind > 2.5 ? 1.0 : 0.0));
      // Recess shadow on the glass: head and the jamb away from the light.
      float shadowIn = ribbon ? dcBox(P.y, r.w - 0.07, r.w, W.y)
        : pent ? dcBox(P.y, r.w - 0.12, r.w, W.y)
        : max(dcBox(P.y, r.w - 0.07, r.w, W.y), dcBox(Q.x, r.x, r.x + 0.05, WQ.x));
      shadowIn *= win;
      // The room behind: blind part way down, some rooms lit.
      float pid = lwHash(vec2(floor(Q.x) + bayR * 97.0, storey * 1.37 + design));
      float lit = step(0.83, fract(pid * 7.3));
      float drop = pid < 0.62 ? 0.12 + 0.7 * fract(pid * 13.1) : 0.0;
      float blindM = smoothstep(1.0 - drop - 0.02, 1.0 - drop + 0.02, ly) * step(0.01, drop) * (win - spand);
      float slat = dcBox(P.y * 36.0, 0.0, 0.35, W.y * 36.0);
      vec3 blindC = (fract(pid * 3.1) < 0.5 ? vec3(0.8, 0.75, 0.64) : vec3(0.66, 0.67, 0.65)) * (1.0 - 0.22 * slat);
      vec3 gcol = gl * (0.85 + 0.3 * ly) * (1.0 - 0.5 * shadowIn);
      gcol = mix(gcol, blindC * (1.0 - 0.4 * shadowIn), blindM);
      gcol = mix(gcol, alt > 0.5 ? metalD * 1.8 : wall * 0.7, spand);
      gcol = mix(gcol, metalD, frameM);
      vec3 col = mix(wall, gcol, win);
      float gm = max(win - spand - frameM - blindM, 0.0);
      // Sill and its drip shadow under punched openings.
      if (!ribbon && !piers && !pent && bal < 0.5) {
        vec4 sl = vec4(r.x - 0.03, r.y - 0.045, r.z + 0.03, r.y);
        col *= 1.0 + 0.18 * dcRect(Q, sl, WQ) - 0.25 * dcRect(Q, vec4(sl.x, sl.y - 0.03, sl.z, sl.y), WQ);
      }
      // Ribbon: a sunshade ledge over each band; the variant adds fins.
      if (ribbon) {
        col *= 1.0 + 0.2 * dcBox(P.y, 0.84, 0.88, W.y) - 0.3 * dcBox(P.y, 0.88, 0.92, W.y) * (1.0 - win);
        if (alt > 0.5) {
          float fn = dcBox(P.x + 0.02, 0.0, 0.04, W.x);
          col = mix(col, tc * 1.1, fn);
          col *= 1.0 - 0.3 * dcBox(P.x, 0.02, 0.07, W.x) * (1.0 - fn);
          gm *= 1.0 - fn;
        }
      }
      // Piers: lighter stone, shadow inside the reveal.
      if (piers) col = mix(col, col * 1.06, 1.0 - win);
      // Geometric screen over alternate bays: a diamond lattice in bronze
      // sand, dark glass in its holes, lamp light through them.
      if (screen > 0.5) {
        float sr = dcRect(P, vec4(0.1, 0.06, 0.9, 0.94), W);
        vec2 q = vec2(P.x * 8.0, P.y * 7.0);
        float lw = fwidth(q.x + q.y);
        float d1 = abs(fract(q.x + q.y) - 0.5), d2 = abs(fract(q.x - q.y) - 0.5);
        // Diagonal bars where either diagonal crosses a whole number, with
        // a small diamond at each cell centre.
        float lat = max(smoothstep(0.38 - lw, 0.38 + lw, d1), smoothstep(0.38 - lw, 0.38 + lw, d2));
        lat = max(lat, 1.0 - smoothstep(0.12 - lw, 0.12 + lw, d1 + d2));
        lat = mix(lat, 0.45, smoothstep(0.2, 0.6, lw));
        vec3 sc = mix(vec3(0.5, 0.37, 0.22), tc * 0.85, 0.35);
        float rim = sr - dcRect(P, vec4(0.13, 0.09, 0.87, 0.91), W);
        col = mix(col, mix(gl * 0.5, sc, lat), sr);
        col = mix(col, sc * 0.7, max(rim, 0.0));
        glow += vec3(1.0, 0.72, 0.42) * lit * (1.0 - lat) * sr * 0.25;
        gm *= 1.0 - sr;
        blindM *= 1.0 - sr;
      }
      // Glass balconies stacked on a bay: slab, tinted balustrade, rail and
      // posts, and the next slab's shadow at the top of the storey.
      if (bal > 0.5) {
        float sp = dcBox(P.x, 0.05, 0.95, W.x);
        float slab = dcBox(P.y, 0.0, 0.05, W.y) * sp;
        float bg = dcBox(P.y, 0.05, 0.36, W.y) * sp;
        float rail = dcBox(P.y, 0.35, 0.375, W.y) * sp;
        float posts = dcBox(P.x * 6.0, 0.0, 0.07, W.x * 6.0) * bg;
        if (!crown) col *= 1.0 - 0.35 * dcBox(P.y, 0.9, 1.0, W.y) * sp;
        col = mix(col, gl * 1.5 + sky * 0.06, bg * 0.55);
        col = mix(col, tc * 1.15, slab);
        col = mix(col, metalD, max(rail, posts));
        gm *= 1.0 - 0.4 * bg;
      }
      // Crown: a parapet with a bright coping over a shadow groove, or a
      // penthouse set under a pergola.
      if (crown && !pent && !piers) {
        col = mix(col, tc * 1.12, dcBox(P.y, 0.94, 1.0, W.y));
        col *= 1.0 - 0.3 * dcBox(P.y, 0.86, 0.9, W.y);
      }
      if (pent) {
        float perg = dcBox(P.y, 0.86, 0.92, W.y);
        col = mix(col, tc * 1.1, perg);
        col *= 1.0 - 0.25 * dcBox(P.x * 6.0, 0.0, 0.3, W.x * 6.0) * dcBox(P.y, 0.6, 0.8, W.y);
      }
      // The podium cornice's shadow on the first upper storey.
      if (storey < 0.5) col *= 1.0 - 0.25 * dcBox(P.y, 0.0, 0.08, W.y);
      diffuseColor.rgb = col;
      metalnessFactor = 0.7 * gm + 0.5 * frameM;
      roughnessFactor = mix(0.85, 0.12, clamp(gm + 0.6 * frameM, 0.0, 1.0));
      glow += sky * (0.03 + 0.25 * fres) * gm;
      vec3 lamp = fract(pid * 5.9) < 0.7 ? vec3(1.0, 0.76, 0.5) : vec3(0.88, 0.9, 1.0);
      glow += lamp * lit * (gm * (0.12 + 0.1 * ly) + blindM * 0.22);
    }
    totalEmissiveRadiance += glow;
  }
#endif`;

function londonWindows(material) {
  const previous = material.onBeforeCompile,
    previousKey = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${LONDON_WINDOWS_COMMON}${DUBAI ? DUBAI_COMMON : ""}`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${DUBAI ? DUBAI_WINDOWS : LONDON_WINDOWS}`);
  };
  material.customProgramCacheKey = () =>
    (previousKey ? previousKey.call(material) : "") + (DUBAI ? "|dubai-windows" : "|london-windows");
}

export function buildCity(scene, { asphalt, anisotropy }) {
  // The city fades into haze just past the round, before the drawn edge.
  installRadialHaze(HAZE_NEAR, HAZE_FAR);
  // Ground: paving everywhere, with the streets laid over it. It reaches well
  // past the haze so the district view never shows its edge.
  // Photo detail sets: granite slabs for the paving and the oval, ashlar
  // tuff for the walls, a normal and roughness map for the asphalt.
  const granite = {
      albedo: photo("granite-albedo", true, anisotropy),
      surface: photo("granite-nr", false, anisotropy),
    },
    tuff = {
      albedo: photo("tuff-albedo", true, anisotropy),
      surface: photo("tuff-nr", false, anisotropy),
    },
    road = photo("asphalt-nr", false, anisotropy);
  // One photo repeat covers GRANITE_TILE metres: 0.6 m slabs.
  const GRANITE_TILE = 3;
  let disc = new T.CircleGeometry(900, 64);
  if (LONDON || PARIS) {
    // The Thames or the Seine (x 60..150, RIVER draws it at -1.6) is cut out of the
    // ground: one shape west of it and one east, same planar uvs.
    const half = (x0, sign) => {
      const s = new T.Shape(),
        a = Math.acos(x0 / 900);
      const steps = 48;
      for (let i = 0; i <= steps; i++) {
        const t = sign > 0 ? -a + (2 * a * i) / steps : a + ((2 * Math.PI - 2 * a) * i) / steps;
        const x = 900 * Math.cos(t),
          y = 900 * Math.sin(t);
        i ? s.lineTo(x, y) : s.moveTo(x, y);
      }
      return new T.ShapeGeometry(s, 1);
    };
    disc = mergeQuads([half(150, 1), half(60, -1)]);
  }
  // u east, v north (the disc is turned flat, so local y is world -z),
  // matching the planar mapping of the detail shader.
  for (let i = 0; i < disc.attributes.uv.count; i++)
    disc.attributes.uv.setXY(
      i,
      disc.attributes.position.getX(i) / GRANITE_TILE,
      disc.attributes.position.getY(i) / GRANITE_TILE,
    );
  const ground = new T.Mesh(
    disc,
    new T.MeshStandardMaterial({ map: granite.albedo, roughness: 0.9 }),
  );
  // The albedo photo averages linear 0.5; this sets sunlit grey granite.
  ground.material.color.setRGB(0.86, 0.84, 0.82);
  // London pavements: grey concrete flags, darker in the rain.
  if (LONDON) ground.material.color.setRGB(0.66, 0.66, 0.67);
  // Paris pavements: pale grey asphalt and limestone kerbs, warmer.
  if (PARIS) ground.material.color.setRGB(0.7, 0.68, 0.66);
  shadeGround(ground.material, 1, "paving");
  addDetail(ground.material, "paving", {
    ...granite, tile: GRANITE_TILE, near: 0, far: 0, bump: 0.55, rough: 0.6, fade: [25, 90],
  });
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.name = "city-ground";
  // DC43 WORLD: Dubai's floor, roads and promenade are dubai-ground.js's.
  if (!DUBAI) scene.add(ground);

  asphalt.repeat.set(1, 1);
  const streets = new T.Mesh(
    merge(data.roads.map((road) => ribbon(road.p, road.w, 0.03))),
    new T.MeshStandardMaterial({ map: asphalt, color: 0x8f8d8c, roughness: 0.92 }),
  );
  shadeGround(streets.material, 0.8, "asphalt");
  // The asphalt photo has no albedo pair here (arena.js loads asphalt.jpg),
  // so the detail only adds its grain relief and roughness.
  addDetail(streets.material, "asphalt", {
    albedo: road, surface: road, tile: 4, near: 0, far: 0, bump: 0.5, rough: 0.7, fade: [20, 70],
  });
  streets.receiveShadow = true;
  streets.name = "city-streets";
  if (!DUBAI) scene.add(streets);

  // London lawns are drawn by london-city.js with turf, kerbs and mounds.
  if (data.green.length && !LONDON) {
    const lawns = new T.Mesh(
      merge(data.green.map((points) => shape(points, 0.06))),
      new T.MeshStandardMaterial({ color: 0x6f8a4e, roughness: 1 }),
    );
    shadeGround(lawns.material, 1.6, "lawn");
    lawns.receiveShadow = true;
    lawns.name = "city-lawns";
    scene.add(lawns);
  }

  const plaza = new T.Mesh(
    plazaGeometry(),
    new T.MeshStandardMaterial({ map: ovalRug(anisotropy), roughness: 0.72 }),
  );
  shadeGround(plaza.material, 0.45, "plaza");
  // Same granite as the paving, on the same world grid, so slab joints run
  // straight through the rug pattern as on the real oval.
  addDetail(plaza.material, "plaza", {
    ...granite, tile: GRANITE_TILE, near: 0.9, far: 0.55, bump: 0.55, rough: 0.6, fade: [25, 90],
  });
  plaza.receiveShadow = true;
  plaza.name = "city-plaza";
  // LONDON29 WORLD: Republic Square's stone rug stays in Yerevan.
  if (!LONDON && !PARIS && !DUBAI) scene.add(plaza);

  // Fountain basins: a granite coping round each one, rippling water inside
  // in summer, a drained slab floor in winter (see FOUNTAINS_RUN).
  const waves = document.createElement("canvas");
  waves.width = waves.height = 128;
  const ctx = waves.getContext("2d"),
    pixels = ctx.createImageData(128, 128);
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 128; x++) {
      const a = (x * Math.PI) / 64,
        b = (y * Math.PI) / 64;
      pixels.data.set(
        [
          128 + 37 * Math.sin(3 * a + 2 * b + Math.cos(3 * b)),
          128 + 46 * Math.cos(6 * b + a + Math.sin(2 * a)),
          244,
          255,
        ],
        (y * 128 + x) * 4,
      );
    }
  ctx.putImageData(pixels, 0, 0);
  const ripples = new T.CanvasTexture(waves);
  ripples.wrapS = ripples.wrapT = T.RepeatWrapping;
  // The basin outlines stay exactly the map's (they are the colliders in
  // arena.js); the coping is built inward from them, never outward.
  // In winter (FOUNTAINS_RUN false) they are dry and walkable (groundAt).
  const basins = data.water.map((points) =>
    prepare(points, FOUNTAINS_RUN ? {} : { walkable: true, floor: 0.04, rim: 0.42, cope: 0.6 }),
  );
  WALKABLE.length = 0;
  WALKABLE.push(...basins.filter((b) => b.walkable));
  // Coping section, metres: a granite band COPE wide whose top is at TOP,
  // its two top edges chamfered by BEVEL so they catch the light, and the
  // floor FLOOR above the paving, so the inner face shows a 0.38 m drop.
  // AO is the band of floor along the inner foot that the wall shades.
  const TOP = 0.42,
    COPE = 0.6,
    BEVEL = 0.06,
    FLOOR = 0.04,
    AO = 0.9;
  // Ring offset inward by d (mitred, clamped at sharp corners). Repeated
  // points are dropped first; rings may run either way round.
  const inset = (points) => {
    const p = [];
    for (let i = 0; i < points.length; i += 2) {
      const last = p[p.length - 1];
      if (
        !last ||
        Math.hypot(points[i] - last[0], points[i + 1] - last[1]) > 0.01
      )
        p.push([points[i], points[i + 1]]);
    }
    if (Math.hypot(p[0][0] - p.at(-1)[0], p[0][1] - p.at(-1)[1]) <= 0.01)
      p.pop();
    let twice = 0;
    p.forEach(([x, z], i) => {
      const [x2, z2] = p[(i + 1) % p.length];
      twice += x * z2 - x2 * z;
    });
    const turn = Math.sign(twice);
    // Outward normal of edge i (from p[i] to p[i + 1]).
    const normals = p.map(([x, z], i) => {
      const [x2, z2] = p[(i + 1) % p.length],
        length = Math.hypot(x2 - x, z2 - z);
      return [(turn * (z2 - z)) / length, (-turn * (x2 - x)) / length];
    });
    return {
      normals,
      at(d) {
        return p.map(([x, z], i) => {
          const a = normals[(i + p.length - 1) % p.length],
            b = normals[i];
          const k = Math.min(
            3,
            1 / Math.max(0.12, 1 + a[0] * b[0] + a[1] * b[1]),
          );
          return [x - d * k * (a[0] + b[0]), z - d * k * (a[1] + b[1])];
        });
      },
    };
  };
  const rings = data.water.map(inset);
  // Summer: the fountains' own water at the old level. Winter: the basins are
  // drained for the season, a floor of wet granite slabs below the coping
  // (historical reconstruction from 21 Dec 2018 and 10 Dec 2023 photos, both
  // dry in December; no dated December 2026 photo shows the basins). It takes
  // the paving's material setup (melt water, puddles, snow in the joints),
  // but reads as its own surface: smaller 0.3 m setts instead of the
  // square's 0.6 m slabs, and two tone steps darker and cooler, damp stone
  // that sits in the coping's shade. A vertex-colour band darkens the floor
  // along the foot of every inner wall.
  let floor;
  if (FOUNTAINS_RUN) {
    floor = new T.Mesh(
      merge(data.water.map((points) => shape(points, TOP, 0.12))),
      new T.MeshStandardMaterial({
        color: 0x4d999b,
        roughness: 0.12,
        metalness: 0.34,
        normalMap: ripples,
        normalScale: new T.Vector2(0.46, 0.46),
      }),
    );
  } else {
    // Half the paving's repeat, shifted so every second sett joint lands on
    // the 0.6 m grid where shadeGround beads snow into the joints.
    const SETT_TILE = GRANITE_TILE / 2;
    const position = [], normal = [], uv = [], color = [], index = [];
    const vertex = (x, z, shade) => {
      position.push(x, FLOOR, z);
      normal.push(0, 1, 0);
      uv.push((x - 0.1425) / SETT_TILE, -z / SETT_TILE);
      color.push(shade, shade, shade);
      return position.length / 3 - 1;
    };
    for (const ring of rings) {
      const foot = ring.at(COPE),
        open = ring.at(COPE + AO),
        n = foot.length;
      // The shaded band: dark at the wall, full tone AO metres out.
      const a = foot.map(([x, z]) => vertex(x, z, 0.42)),
        b = open.map(([x, z]) => vertex(x, z, 1));
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        index.push(a[i], b[i], b[j], a[i], b[j], a[j]);
      }
      // The open floor inside the band.
      const flat = open.map(([x, z]) => new T.Vector2(x, z));
      for (const [p, q, r] of T.ShapeUtils.triangulateShape(flat, [])) index.push(b[p], b[q], b[r]);
    }
    const slabs = new T.BufferGeometry();
    slabs.setAttribute("position", new T.Float32BufferAttribute(position, 3));
    slabs.setAttribute("normal", new T.Float32BufferAttribute(normal, 3));
    slabs.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    slabs.setAttribute("color", new T.Float32BufferAttribute(color, 3));
    slabs.setIndex(index);
    floor = new T.Mesh(
      slabs,
      new T.MeshStandardMaterial({ map: granite.albedo, roughness: 0.9, vertexColors: true, side: T.DoubleSide }),
    );
    // R26 WATER: a step lighter, so the drained floor reads as damp granite
    // round the dark melt film, not an empty black bottom.
    floor.material.color.setRGB(0.5, 0.52, 0.55);
    // The coping hides much of the sky from the floor.
    floor.material.envMapIntensity = 0.5;
    // Its own winter model (shading.js "basin"): damp matte stone, old snow
    // only in the joints. The square's has walking trails, drift patches and
    // puddles, which nobody makes in a drained basin and which read as ice
    // or standing water down here.
    shadeGround(floor.material, 1, "basin");
    addDetail(floor.material, "basin", {
      // No photo relief: its world mapping cannot take the sett offset above.
      ...granite, tile: SETT_TILE, near: 0, far: 0, bump: 0, rough: 0, fade: [25, 90],
    });
  }
  floor.receiveShadow = true;
  floor.name = "city-floor";
  scene.add(floor);
  // R26 WATER, Yerevan in winter: the jets stay off and the basins stay
  // walkable, but melt from the coping's snow runs to the cast-iron drains
  // and stands round them as a thin film that mirrors the sky, with a second
  // narrow film along one inner wall foot. The drains, rime along the foot,
  // coping joints and the capped bronze jet nozzles ride in the building
  // batch with the coping (see below); the film is one small transparent
  // mesh. Its outline is clamped inside the floor, clear of the coping.
  const YEREVAN_WINTER = !FOUNTAINS_RUN && !LONDON && !PARIS && !DUBAI;
  const clear = (b, x, z, margin) => contains(b, x, z) && closest(b, x, z).distance > margin;
  const drains = [];
  if (YEREVAN_WINTER) {
    const position = [], uv = [], color = [], index = [];
    const blob = (b, cx, cz, ux, uz, ra, rb, seed) => {
      const base = position.length / 3,
        SIDES = 18,
        Y = FLOOR + 0.012;
      const push = (x, z, alpha) => {
        position.push(x, Y, z);
        uv.push(x / 4, -z / 4);
        color.push(1, 1, 1, alpha);
      };
      push(cx, cz, 0.92);
      for (let k = 0; k < SIDES; k++) {
        const a = (k / SIDES) * Math.PI * 2,
          wobble = 1 + 0.22 * Math.sin(3 * a + seed) + 0.12 * Math.sin(5 * a + 2.3 * seed);
        const s = Math.cos(a) * ra * wobble,
          w = Math.sin(a) * rb * wobble;
        let dx = s * ux - w * uz,
          dz = s * uz + w * ux,
          f = 1;
        while (f > 0.15 && !clear(b, cx + dx * f, cz + dz * f, COPE + 0.12)) f *= 0.85;
        push(cx + dx * f * 0.62, cz + dz * f * 0.62, 0.86);
        push(cx + dx * f, cz + dz * f, 0);
      }
      for (let k = 0; k < SIDES; k++) {
        const m0 = base + 1 + k * 2,
          m1 = base + 1 + ((k + 1) % SIDES) * 2;
        index.push(base, m1, m0, m0, m1, m1 + 1, m0, m1 + 1, m0 + 1);
      }
    };
    basins.forEach((b, n) => {
      const ring = [];
      for (let i = 0; i < b.n; i++) ring.push(new T.Vector2(b.p[i * 2], b.p[i * 2 + 1]));
      const axis = mainAxis(ring),
        along = axis.s1 - axis.s0,
        across = axis.w1 - axis.w0,
        mid = (axis.w0 + axis.w1) / 2;
      const at = (s, w) => [s * axis.ux - w * axis.uz, s * axis.uz + w * axis.ux];
      for (const f of along > 40 ? [0.14, 0.38, 0.62, 0.86] : along > 14 ? [0.24, 0.76] : [0.5]) {
        const [x, z] = at(axis.s0 + f * along, mid);
        if (!clear(b, x, z, COPE + 0.7)) continue;
        drains.push([x, z, axis.ux, axis.uz]);
        const r = Math.min(3.4, across / 2 - COPE - 0.2);
        if (r > 0.6) blob(b, x, z, axis.ux, axis.uz, r * 1.25, r, n * 1.7 + f * 5);
      }
      // A narrow film along the foot of one long wall, out of the sun.
      const [x, z] = at(axis.s0 + 0.5 * along, axis.w0 + COPE + 0.75);
      if (along > 6 && clear(b, x, z, COPE + 0.3))
        blob(b, x, z, axis.ux, axis.uz, Math.min(3.4, along * 0.18), 0.6, n * 2.9);
    });
    if (index.length) {
      const sheet = new T.BufferGeometry();
      sheet.setAttribute("position", new T.Float32BufferAttribute(position, 3));
      sheet.setAttribute("normal", new T.Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      sheet.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
      sheet.setAttribute("color", new T.Float32BufferAttribute(color, 4));
      sheet.setIndex(index);
      // Dark, nearly mirror smooth: the sky and the coping read in it. The
      // basin's ripple map, barely tilted and drifting, keeps it from looking
      // like glass.
      // At night the env sky alone is too dark to read on the damp floor, so
      // a faint cool emissive stands in for the glow of the lit square that
      // the film mirrors.
      const film = new T.MeshStandardMaterial({
        color: 0x4d5a66,
        emissive: 0x1a2430,
        roughness: 0.06,
        metalness: 0.2,
        normalMap: ripples,
        normalScale: new T.Vector2(0.05, 0.05),
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        side: T.DoubleSide,
      });
      film.envMapIntensity = 2.2;
      const melt = new T.Mesh(sheet, film);
      melt.receiveShadow = true;
      melt.renderOrder = 1;
      melt.name = "city-meltwater";
      scene.add(melt);
    }
  }
  // The coping, in the wall material: outer face on the outline, a lit
  // chamfer, the flat top (shadeCity puts ledge snow on it), a second
  // chamfer and the inner face down to the floor, lit at the lip and dark
  // at the foot where little sky reaches. Pale grey granite, as in the
  // Dec 2023 photo (historical reconstruction); the gains offset
  // shadeCity's darkening of everything near the ground.
  const kerb = geometryWriter();
  const UP = [0, 1, 0],
    MID = (TOP - BEVEL + FLOOR) / 2;
  for (const ring of rings) {
    const r0 = ring.at(0),
      r1 = ring.at(BEVEL),
      r2 = ring.at(COPE - BEVEL),
      r3 = ring.at(COPE),
      n = r0.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n,
        [nx, nz] = ring.normals[i],
        c = 0.7071;
      const P = (r, k, y) => [r[k][0], y, r[k][1]];
      kerb.tone(0xc6ccd6, 1.25);
      kerb.quad(P(r0, j, 0), P(r0, i, 0), P(r0, i, TOP - BEVEL), P(r0, j, TOP - BEVEL), [nx, 0, nz]);
      kerb.tone(0xeef2f6, 1.75);
      kerb.quad(P(r0, j, TOP - BEVEL), P(r0, i, TOP - BEVEL), P(r1, i, TOP), P(r1, j, TOP), [nx * c, c, nz * c]);
      kerb.tone(0xe2e7ee, 1.6);
      kerb.quad(P(r1, j, TOP), P(r1, i, TOP), P(r2, i, TOP), P(r2, j, TOP), UP);
      kerb.tone(0xeef2f6, 1.5);
      kerb.quad(P(r2, j, TOP), P(r2, i, TOP), P(r3, i, TOP - BEVEL), P(r3, j, TOP - BEVEL), [-nx * c, c, -nz * c]);
      kerb.tone(0xa8aeb8, 0.8);
      kerb.quad(P(r3, j, TOP - BEVEL), P(r3, i, TOP - BEVEL), P(r3, i, MID), P(r3, j, MID), [-nx, 0, -nz]);
      kerb.tone(0xa8aeb8, 0.48);
      kerb.quad(P(r3, j, MID), P(r3, i, MID), P(r3, i, FLOOR - 0.02), P(r3, j, FLOOR - 0.02), [-nx, 0, -nz]);
    }
  }
  // R26 WATER, Yerevan in winter: detail for the drained basins, in the
  // coping's batch (no extra draw).
  if (YEREVAN_WINTER) {
    const hash = (k) => ((Math.imul(k + 1, 2654435761) >>> 0) % 1000) / 1000;
    const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    let h = 0;
    for (const ring of rings) {
      const r0 = ring.at(0),
        r1 = ring.at(BEVEL),
        r2 = ring.at(COPE - BEVEL),
        r3 = ring.at(COPE),
        n = r0.length;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n,
          [nx, nz] = ring.normals[i];
        // A dark drip groove under the outer chamfer.
        kerb.tone(0x6a7079, 0.72);
        const o = (r, k, y) => [r[k][0] + nx * 0.004, y, r[k][1] + nz * 0.004];
        kerb.quad(o(r0, j, TOP - BEVEL - 0.075), o(r0, i, TOP - BEVEL - 0.075), o(r0, i, TOP - BEVEL - 0.045), o(r0, j, TOP - BEVEL - 0.045), [nx, 0, nz]);
        const length = Math.hypot(r3[j][0] - r3[i][0], r3[j][1] - r3[i][1]);
        // Joints between the coping blocks, about every 1.6 m.
        kerb.tone(0x7a8089, 0.85);
        const blocks = Math.max(1, Math.round(length / 1.6));
        for (let k = 1; k < blocks; k++) {
          const t0 = (k - 0.012 * blocks) / blocks,
            t1 = (k + 0.012 * blocks) / blocks;
          const a = lerp(r1[i], r1[j], t0), b = lerp(r1[i], r1[j], t1),
            c = lerp(r2[i], r2[j], t1), d = lerp(r2[i], r2[j], t0);
          kerb.quad([a[0], TOP + 0.003, a[1]], [b[0], TOP + 0.003, b[1]], [c[0], TOP + 0.003, c[1]], [d[0], TOP + 0.003, d[1]], UP);
        }
        // Rime beaded along the inner foot, broken where the sun reaches.
        kerb.tone(0xe6edf5, 1.45);
        const beads = Math.max(1, Math.round(length / 0.9));
        for (let k = 0; k < beads; k++) {
          if (hash(h++) < 0.3) continue;
          const width = 0.05 + 0.17 * hash(h++);
          const a = lerp(r3[i], r3[j], k / beads), b = lerp(r3[i], r3[j], (k + 0.92) / beads);
          kerb.quad(
            [a[0], FLOOR + 0.006, a[1]], [b[0], FLOOR + 0.006, b[1]],
            [b[0] - nx * width, FLOOR + 0.006, b[1] - nz * width], [a[0] - nx * width, FLOOR + 0.006, a[1] - nz * width],
            UP,
          );
        }
      }
    }
    // An up-facing rectangle, half sizes a along (ux, uz) and b across.
    const plate = (x, z, ux, uz, a, b, y) =>
      kerb.quad(
        [x - ux * a + uz * b, y, z - uz * a - ux * b], [x + ux * a + uz * b, y, z + uz * a - ux * b],
        [x + ux * a - uz * b, y, z + uz * a + ux * b], [x - ux * a - uz * b, y, z - uz * a + ux * b],
        UP,
      );
    // Cast-iron drain grilles: a frame, the dark sump, six bars.
    for (const [x, z, ux, uz] of drains) {
      kerb.tone(0x3a3f45, 0.9);
      plate(x, z, ux, uz, 0.42, 0.42, FLOOR + 0.008);
      kerb.tone(0x0b0d10, 0.5);
      plate(x, z, ux, uz, 0.32, 0.32, FLOOR + 0.01);
      kerb.tone(0x5d636b, 1);
      for (let k = 0; k < 6; k++) {
        const s = -0.26 + k * 0.104;
        plate(x + ux * s, z + uz * s, ux, uz, 0.022, 0.32, FLOOR + 0.02);
      }
    }
    // The summer jets' bronze nozzles in the largest basin, capped for the
    // winter, on the same 3.4 m grid the show uses.
    const main = basins.reduce((a, b) => (b.area > a.area ? b : a));
    let nozzles = 0;
    for (let x = main.minX + 1.5; x < main.maxX && nozzles < 96; x += 3.4)
      for (let z = main.minZ + 1.5; z < main.maxZ && nozzles < 96; z += 3.4) {
        if (!clear(main, x, z, COPE + 0.6)) continue;
        nozzles++;
        const R = 0.09, Y1 = FLOOR + 0.07;
        kerb.tone(0x5b4a33, 0.9);
        for (const [sx, sz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
          const ax = x + sx * R - sz * R, az = z + sz * R + sx * R,
            bx = x + sx * R + sz * R, bz = z + sz * R - sx * R;
          kerb.quad([ax, FLOOR, az], [bx, FLOOR, bz], [bx, Y1, bz], [ax, Y1, az], [sx, 0, sz]);
        }
        kerb.tone(0x9a8058, 1.15);
        plate(x, z, 1, 0, R, R, Y1);
        kerb.tone(0x16120d, 0.6);
        plate(x, z, 1, 0, 0.032, 0.032, Y1 + 0.002);
      }
  }
  const atlas = facadeAtlas(anisotropy);
  const walls = new T.MeshStandardMaterial({
    map: atlas.map,
    normalMap: atlas.normalMap,
    roughnessMap: atlas.surface,
    metalnessMap: atlas.surface,
    metalness: 1,
    vertexColors: true,
  });
  shadeCity(walls);
  // Photo tuff over the atlas: 2 m per repeat gives 0.4 m courses. The
  // joints stay faintly visible far away (mipmaps blur them), the relief
  // fades out so it does not shimmer.
  addDetail(walls, "walls", {
    ...tuff, tile: 2, near: 1, far: 0.55, bump: 0.8, rough: 0.6, fade: [30, 110], walls: true,
    // PARIS DC41 STYLE: dressed Lutetian limestone is smooth; the atlas
    // paints its fine courses, so the rough tuff photo only adds grain.
    // DC43 WORLD: Dubai render and glass are smooth too.
    ...(PARIS || DUBAI ? { near: 0.45, far: 0.18, bump: 0.35 } : {}),
  });
  // Paris shares the lit festive windows (blue hour, Christmas).
  // DC43 WORLD: and Dubai's towers glow at sunset.
  if (LONDON || PARIS || DUBAI) londonWindows(walls);
  // The coping rides in the building batch as one more instance (one draw
  // fewer); it is built from the same writer with the same material.
  const coping = kerb.build();

  // The singing fountains: a grid of jets in the largest basin that rise and
  // fall in waves. Each jet is two crossed quads with a soft spray texture.
  // Off in winter (FOUNTAINS_RUN), which also saves their draw call.
  let pulse = () => {};
  if (FOUNTAINS_RUN) {
    const main = basins.reduce((a, b) => (b.area > a.area ? b : a));
    const jets = [];
    for (let x = main.minX + 1.5; x < main.maxX; x += 3.4)
      for (let z = main.minZ + 1.5; z < main.maxZ; z += 3.4) {
        let inside = true;
        for (const [ox, oz] of [[0, 0], [1.6, 0], [-1.6, 0], [0, 1.6], [0, -1.6]])
          inside &&= contains(main, x + ox, z + oz);
        if (inside && jets.length < 96) jets.push([x, z]);
      }
    const mist = document.createElement("canvas");
    mist.width = 64;
    mist.height = 128;
    const paint = mist.getContext("2d");
    const fade = paint.createLinearGradient(0, 0, 0, 128);
    fade.addColorStop(0, "rgba(255,255,255,0)");
    fade.addColorStop(0.25, "rgba(240,250,255,0.55)");
    fade.addColorStop(1, "rgba(225,242,248,0.9)");
    paint.fillStyle = fade;
    paint.beginPath();
    paint.moveTo(10, 128);
    paint.quadraticCurveTo(22, 40, 32, 0);
    paint.quadraticCurveTo(42, 40, 54, 128);
    paint.fill();
    paint.fillStyle = "rgba(255,255,255,0.8)";
    for (let k = 0; k < 14; k++)
      paint.fillRect(24 + ((k * 5) % 17), 14 + k * 8, 1.5, 10);
    const sprayMap = new T.CanvasTexture(mist);
    sprayMap.colorSpace = T.SRGBColorSpace;
    const quad = new T.PlaneGeometry(2, 1);
    quad.translate(0, 0.5, 0);
    const crossed = mergeQuads([quad, quad.clone().rotateY(Math.PI / 2)]);
    const spray = new T.InstancedMesh(
      crossed,
      new T.MeshBasicMaterial({
        map: sprayMap,
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
      }),
      jets.length,
    );
    spray.instanceMatrix.setUsage(T.DynamicDrawUsage);
    const placed = new T.Object3D();
    pulse = (time) => {
      jets.forEach(([x, z], i) => {
        // Waves roll across the basin from the gallery side.
        const wave = Math.sin(time * 1.6 - (x + z) * 0.09);
        placed.position.set(x, 0.4, z);
        placed.rotation.y = i * 0.7;
        placed.scale.set(1, 2.4 + 4.6 * (0.5 + 0.5 * wave), 1);
        placed.updateMatrix();
        spray.setMatrixAt(i, placed.matrix);
      });
      spray.instanceMatrix.needsUpdate = true;
    };
    pulse(0);
    spray.computeBoundingSphere();
    spray.name = "city-spray";
    scene.add(spray);
  }

  // Buildings: one batched mesh, so the whole city is a single draw.
  const records = SOURCES.map((source) => {
    const style = STYLES[source.s],
      // The museum's outline takes in its end pavilions (pavilionShape).
      shape = source.k === "gallery" ? pavilionShape(source.p) : null;
    const record = prepare(shape ? shape.outline : source.p, {
      h: source.h ?? style.first + (source.l - 1) * style.floor + 0.8,
      name: source.n,
      destroyed: false,
      cut: 0,
      // DC43 WORLD: a hidden fixed collider (Dubai's landmarks and lake,
      // drawn by their own modules): solid, never drawn here.
      hidden: !!source.x,
    });
    if (shape) Object.assign(record, { upper: prepare(shape.upper), upperOn: shape.on, notch: shape.notch, pavilions: shape.pavilions });
    return record;
  });
  // Detail by distance, decided once at build time (see buildingGeometry):
  // an edge gets relief only if its outside is open ground, tier 2 if it is
  // a front round the square that faces the middle, tier 1 if it is still
  // inside the round. Everything else keeps the cheap atlas.
  // GAMER-1 G6: breakable is what game.js gets as buildings (the round's
  // targets); hp is how many stomps a building takes before it falls, for
  // staged cracks: 1 for small blocks, 2 for the usual block, 3 for the
  // big ones and the landmarks.
  for (const b of records) {
    b.breakable = !b.hidden && centreGap(b) < PLAY_RADIUS - 8;
    const source = SOURCES[records.indexOf(b)];
    b.hp = !b.breakable ? 0 : source.k || b.area > 1800 || b.h > 24 ? 3 : b.area > 500 ? 2 : 1;
  }
  for (const b of records) {
    b.tiers = new Uint8Array(b.n);
    for (let i = 0; i < b.n; i++) {
      const k = (i + 1) % b.n,
        ax = b.p[i * 2],
        az = b.p[i * 2 + 1],
        bx = b.p[k * 2],
        bz = b.p[k * 2 + 1],
        length = Math.hypot(bx - ax, bz - az);
      if (length < 0.05) continue;
      const nx = (bz - az) / length,
        nz = -(bx - ax) / length,
        mx = (ax + bx) / 2,
        mz = (az + bz) / 2,
        r = Math.hypot(mx, mz),
        px = mx + nx * 6,
        pz = mz + nz * 6;
      if (records.some((o) => contains(o, px, pz))) continue;
      const facing = -(nx * mx + nz * mz) / Math.max(r, 1);
      if (DUBAI) {
        // DC45 DISTANCE: Dubai's tiers follow the chase, not only the middle.
        // The spawn sits 150 m out, past PHONE_MEDIUM, so its blocks had no
        // relief at all. Tier 2 (full dubaiEdge relief): open fronts near the
        // spawn and, on desktop, near fronts facing the middle. Tier 1 (on
        // phones the sparse relief): other fronts facing the middle within
        // reach, and fronts facing the spawn on the way in.
        const sx = DUBAI_SPAWN.x - mx,
          sz = DUBAI_SPAWN.z - mz,
          ds = Math.hypot(sx, sz),
          toSpawn = (nx * sx + nz * sz) / Math.max(ds, 1);
        const near = ds < 45 || (ds < 70 && toSpawn > 0.2);
        if (PHONE) b.tiers[i] = near ? 2 : (facing > 0.25 && r < PHONE_MEDIUM) || (ds < 110 && toSpawn > 0.5) ? 1 : 0;
        else b.tiers[i] = near || (r < NEAR_FRONT && facing > 0.25) ? 2 : r < DETAIL_RADIUS || ds < 90 ? 1 : 0;
      } else if (PHONE) {
        const s = SOURCES[records.indexOf(b)].s,
          landmark = s === "tuff" || s === "cream";
        b.tiers[i] = facing > 0.25 ? (landmark && r < NEAR_FRONT ? 2 : r < PHONE_MEDIUM ? 1 : 0) : 0;
      } else b.tiers[i] = r < NEAR_FRONT && facing > 0.25 ? 2 : r < DETAIL_RADIUS ? 1 : 0;
    }
  }
  for (const b of records) if (b.hidden) b.tiers.fill(0);
  const geometries = records.map((b, i) => {
    if (b.hidden) {
      // A speck buried under the street keeps the batch's slot.
      const g = buildingGeometry(hiddenStub(b), SOURCES[i], i);
      g.translate(0, -40, 0);
      g.userData.glow?.dispose();
      delete g.userData.glow;
      b.tone = 0xffffff;
      b.top = b.h;
      return g;
    }
    const g = buildingGeometry(b, SOURCES[i], i);
    // Roofs and the spire rise above the wall top; the camera needs the peak.
    g.computeBoundingBox();
    // The clock tower has its own sight test, so keep it out of the roof.
    b.top = b.tower ? b.h + 3 : g.boundingBox.max.y;
    return g;
  });
  // District view sees every building at once from far away. Ordinary
  // buildings then switch to an all-atlas version (every edge at tier 0);
  // the square's ensemble, the gallery and the clock tower keep full detail.
  // Built after the full set, so nothing about the full geometry changes.
  // GAMER-1: the square's ensemble keeps its carved arcades and loggias
  // there but drops the finest tier-2 dressing (voussoirs, rustication,
  // window surrounds), which is a pixel or two from that height; the larger
  // round's District view frames more of the city.
  const distant = records.map((b, i) => {
    const source = SOURCES[i],
      square = source.s === "tuff" || source.s === "cream";
    if (b.tower || source.k === "gallery") return null;
    if (!b.tiers.some((t) => t > (square ? 1 : 0))) return null;
    b.squareFront = square;
    const full = b.tiers,
      tone = b.tone;
    b.tiers = square ? full.map((t) => Math.min(t, 1)) : new Uint8Array(b.n);
    const g = buildingGeometry(b, source, i);
    b.tiers = full;
    b.tone = tone;
    g.userData.glow?.dispose();
    if (g.index.count > geometries[i].index.count * 0.8) {
      g.dispose();
      return null;
    }
    return g;
  });
  // DC14 BREAK (perf): the clock tower and the gallery keep full detail in
  // District view, but in street view far beyond the play camera (past
  // TOWER_LOD, deep in the haze) they draw a version without the finest
  // tier-2 dressing too. Street view only; District view is unchanged.
  const streetFar = records.map((b, i) => {
    const source = SOURCES[i];
    if (!(b.tower || source.k === "gallery") || !b.tiers.some((t) => t > 1)) return null;
    const full = b.tiers,
      tone = b.tone;
    b.tiers = full.map((t) => Math.min(t, 1));
    const g = buildingGeometry(b, source, i);
    b.tiers = full;
    b.tone = tone;
    g.userData.glow?.dispose();
    if (g.index.count > geometries[i].index.count * 0.8) {
      g.dispose();
      return null;
    }
    return g;
  });
  // DC14 BREAK (perf): deep in the street-view haze (most of the fog's
  // way, see HAZE below) the square's ensemble, the tower and the gallery
  // draw an all-atlas version like ordinary buildings far away. Street view
  // only.
  const haze = records.map((b, i) => {
    const source = SOURCES[i];
    if (!(b.squareFront || b.tower || source.k === "gallery") || !b.tiers.some((t) => t > 0)) return null;
    const full = b.tiers,
      tone = b.tone;
    b.tiers = new Uint8Array(b.n);
    const g = buildingGeometry(b, source, i);
    b.tiers = full;
    b.tone = tone;
    g.userData.glow?.dispose();
    const cheaper = distant[i] ?? streetFar[i] ?? geometries[i];
    if (g.index.count > cheaper.index.count * 0.7) {
      g.dispose();
      return null;
    }
    return g;
  });
  const parts = [
    ...geometries,
    ...distant.filter(Boolean),
    ...streetFar.filter(Boolean),
    ...haze.filter(Boolean),
    coping,
  ];
  // DC14 BREAK: spare instances for the falling upper sections of buildings
  // that collapse at the same time (demolition.js, batch.userData.spare).
  const SPARE = PHONE ? 4 : 6;
  const batch = new T.BatchedMesh(
    geometries.length + 1 + SPARE,
    parts.reduce((sum, g) => sum + g.attributes.position.count, 0),
    parts.reduce((sum, g) => sum + g.index.count, 0),
    walls,
  );
  batch.castShadow = batch.receiveShadow = true;
  batch.sortObjects = false;
  const identity = new T.Matrix4();
  records.forEach((b, i) => {
    b.fullGeometry = batch.addGeometry(geometries[i]);
    b.instance = batch.addInstance(b.fullGeometry);
    batch.setMatrixAt(b.instance, identity);
    geometries[i].dispose();
    if (distant[i]) {
      b.distantGeometry = batch.addGeometry(distant[i]);
      distant[i].dispose();
    }
    if (streetFar[i]) {
      b.streetFarGeometry = batch.addGeometry(streetFar[i]);
      streetFar[i].dispose();
    }
    if (haze[i]) {
      b.hazeGeometry = batch.addGeometry(haze[i]);
      haze[i].dispose();
    }
  });
  batch.setMatrixAt(batch.addInstance(batch.addGeometry(coping)), identity);
  coping.dispose();
  const clip = addClip(walls, geometries.length + 1 + SPARE),
    spare = [];
  for (let i = 0; i < SPARE; i++) {
    const id = batch.addInstance(records[0].fullGeometry);
    batch.setVisibleAt(id, false);
    spare.push(id);
  }
  batch.userData.clip = clip;
  batch.userData.spare = spare;
  let distantShown = false;
  batch.name = "city-batch";
  scene.add(batch);
  // Distance LOD in street view: a building more than FAR_LOD from the
  // camera draws its District geometry (atlas fronts; arcades kept on the
  // square), with 12 m of hysteresis. The vet's high camera sees most of the
  // round at once, and the relief out there is a pixel or two. Buildings
  // that are cut away, damaged or falling keep what they have.
  // DC14 BREAK (perf): ordinary buildings' cheap version is the atlas
  // (relief of a few pixels past FAR_LOD from the play camera); the square's
  // ensemble keeps its arcades and loggias and loses only the finest tier-2
  // dressing past SQUARE_LOD; tower and gallery past TOWER_LOD.
  // DC43 SHADE (perf): Dubai's modern blocks have mostly flat glass fronts,
  // so their carved version only pays off close to the chase camera; the
  // phone city-batch main pass was ~146k indices at spawn.
  const FAR_LOD = DUBAI ? (PHONE ? 50 : 70) : PHONE ? 85 : 95,
    SQUARE_LOD = DUBAI ? (PHONE ? 45 : 60) : PHONE ? 65 : 75,
    TOWER_LOD = DUBAI ? (PHONE ? 70 : 100) : PHONE ? 110 : 130;
  // DC14 BREAK (perf): a building whose detailed walls (the edges whose
  // tier its cheap version lowers) all face away from the camera looks the
  // same in its cheap version, so it draws that at any distance. A wall
  // faces away when the camera is behind its plane; 1.5 m of margin, and
  // the full version comes back while the camera is still 0.5 m behind, so
  // no detailed wall is ever seen in its cheap form. The vet's high camera
  // circling outside the ensemble sees the backs of its carved fronts.
  for (const b of records) {
    b.centreX = (b.minX + b.maxX) / 2;
    b.centreZ = (b.minZ + b.maxZ) / 2;
    b.far = false;
    b.cheap = b.distantGeometry ?? b.streetFarGeometry;
    if (b.distantGeometry === undefined || !b.p || b.n < 3) continue;
    let area = 0;
    for (let i = 0; i < b.n; i++) {
      const k = (i + 1) % b.n;
      area += b.p[i * 2] * b.p[k * 2 + 1] - b.p[k * 2] * b.p[i * 2 + 1];
    }
    const edges = [];
    for (let i = 0; i < b.n; i++) {
      if (!(b.tiers[i] > (b.squareFront ? 1 : 0))) continue;
      const k = (i + 1) % b.n,
        ax = b.p[i * 2],
        az = b.p[i * 2 + 1],
        ex = b.p[k * 2] - ax,
        ez = b.p[k * 2 + 1] - az,
        len = Math.hypot(ex, ez) || 1,
        // Outward normal from the winding.
        nx = (area > 0 ? ez : -ez) / len,
        nz = (area > 0 ? -ex : ex) / len;
      edges.push(ax, az, nx, nz);
    }
    b.detailEdges = edges.length ? new Float32Array(edges) : null;
  }
  // Signed distance of the camera in front of the nearest-facing detailed
  // wall (negative: behind all of them).
  function facing(b, x, z) {
    const e = b.detailEdges;
    let best = -Infinity;
    for (let i = 0; i < e.length; i += 4) best = Math.max(best, (x - e[i]) * e[i + 2] + (z - e[i + 1]) * e[i + 3]);
    return best;
  }
  const cull = batch.onBeforeRender,
    eye = new T.Vector3(0, 1e4, 0),
    look = new T.Vector3(),
    beyond = [];
  // Buildings standing (not falling) whose whole box lies past the far plane.
  function beyondFar(camera, out) {
    out.length = 0;
    if (!camera.isPerspectiveCamera) return out;
    camera.getWorldDirection(look);
    const cx = camera.position.x,
      cy = camera.position.y,
      cz = camera.position.z,
      far = camera.far;
    for (const b of records) {
      if (b.falling || b.shown !== true || b.instance === undefined) continue;
      const hx = (b.maxX - b.minX) / 2,
        hy = ((b.top ?? b.h) + 1) / 2,
        hz = (b.maxZ - b.minZ) / 2,
        depth =
          (b.centreX - cx) * look.x + (hy - cy) * look.y + (b.centreZ - cz) * look.z -
          (hx * Math.abs(look.x) + hy * Math.abs(look.y) + hz * Math.abs(look.z));
      if (depth > far) out.push(b);
    }
    return out;
  }
  let eyeSeen = -1;
  batch.onBeforeRender = function (renderer, scene, camera, ...rest) {
    if (camera.isPerspectiveCamera) {
      eye.copy(camera.position);
      eyeSeen = performance.now();
    }
    if (!distantShown && camera.isPerspectiveCamera) {
      const x = camera.position.x,
        z = camera.position.z;
      // Haze level that every fragment of a building is at least under:
      // the larger of the linear fog at the box's smallest view depth and
      // the radial haze (installRadialHaze) at its smallest distance from
      // the middle. Past 60% (back under 52%) its relief is lost in the haze.
      const fog = scene.fog?.isFog ? scene.fog : null;
      camera.getWorldDirection(look);
      for (const b of records) {
        if (b.cheap === undefined || b.falling || b.__damage || b.cut > 0) continue;
        const d = Math.hypot(b.centreX - x, b.centreZ - z) - Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 2,
          lod = b.distantGeometry === undefined ? TOWER_LOD : b.squareFront ? SQUARE_LOD : FAR_LOD,
          was = b.lodLevel ?? 0;
        let level = (was > 0 ? d > lod - 12 : d > lod) ? 1 : 0;
        if (!level && b.detailEdges) level = (b.facing = facing(b, x, z)) < (was > 0 ? -0.5 : -1.5) ? 1 : 0;
        if (b.hazeGeometry !== undefined && fog) {
          const hx = (b.maxX - b.minX) / 2,
            hy = ((b.top ?? b.h) + 1) / 2,
            hz = (b.maxZ - b.minZ) / 2,
            depth =
              (b.centreX - x) * look.x + (hy - camera.position.y) * look.y + (b.centreZ - z) * look.z -
              (hx * Math.abs(look.x) + hy * Math.abs(look.y) + hz * Math.abs(look.z)),
            linear = (depth - fog.near) / (fog.far - fog.near),
            radial = T.MathUtils.smoothstep(Math.hypot(b.centreX, b.centreZ) - Math.hypot(hx, hz), HAZE_NEAR, HAZE_FAR),
            hazed = (b.hazed = Math.max(linear, radial));
          if (hazed > (was === 2 ? 0.52 : 0.6)) level = 2;
        }
        if (level === was) continue;
        b.lodLevel = level;
        b.far = level > 0;
        batch.setGeometryIdAt(b.instance, level === 2 ? b.hazeGeometry : level === 1 ? b.cheap : b.fullGeometry);
      }
    }
    // DC14 BREAK (perf): a building whose whole box lies past the far
    // plane draws nothing, but its bounding sphere (big for the long
    // blocks) still crosses the frustum, so the batch submitted it. Those
    // are hidden for this cull only (exact box depth along the view, so
    // nothing visible ever goes), then shown again.
    beyondFar(camera, beyond);
    for (const b of beyond) this.setVisibleAt(b.instance, false);
    const result = cull.call(this, renderer, scene, camera, ...rest);
    for (const b of beyond) this.setVisibleAt(b.instance, true);
    return result;
  };

  // Festive strings: one unlit batch, one instance per lit building, kept on
  // the same matrix and visibility as the building's carved instance (see
  // present and flow), so the trim falls and vanishes with it. Colours run
  // well above 1 so the top tier's bloom (threshold 2.1) catches them; no
  // shadows, so demolition.js still finds the carved batch first.
  const glows = records.map((_, i) => geometries[i].userData.glow ?? null);
  let lights = null;
  if (glows.some(Boolean)) {
    const lit = glows.filter(Boolean);
    lights = new T.BatchedMesh(
      lit.length,
      lit.reduce((sum, g) => sum + g.attributes.position.count, 0),
      lit.reduce((sum, g) => sum + g.index.count, 0),
      new T.MeshBasicMaterial({ vertexColors: true, map: bulbTexture(), toneMapped: false, side: T.DoubleSide, fog: false }),
    );
    // Phones draw without bloom and clamp at 1: a gain near 1, tilted warm,
    // keeps the warm and gold hues instead of washing both out to white.
    if (PHONE) lights.material.color.setRGB(1.1, 0.92, 0.72);
    else lights.material.color.setScalar(6);
    lights.sortObjects = false;
    records.forEach((b, i) => {
      if (!glows[i]) return;
      b.light = lights.addInstance(lights.addGeometry(glows[i]));
      lights.setMatrixAt(b.light, identity);
      glows[i].dispose();
    });
    lights.name = "city-lights";
    // The festive strings of buildings past the far plane are skipped the
    // same way as the buildings (beyondFar).
    const lightCull = lights.onBeforeRender,
      dark = [];
    lights.onBeforeRender = function (renderer, scene, camera, ...rest) {
      beyondFar(camera, dark);
      for (const b of dark) if (b.light !== undefined) this.setVisibleAt(b.light, false);
      const result = lightCull.call(this, renderer, scene, camera, ...rest);
      for (const b of dark) if (b.light !== undefined) this.setVisibleAt(b.light, true);
      return result;
    };
    scene.add(lights);
    batch.userData.lights = lights;
    lights.material.defines = { ...lights.material.defines, CLIP_LOOSE: "" };
    batch.userData.clipLight = addClip(lights.material, lit.length);
  }

  // The carved batch stays out of the shadow pass and a plain block per
  // building casts the shadow instead: about 30 triangles each rather than
  // thousands. Desktop too since Q7 (Request 6): the carved shadow cost
  // 0.29-0.37M indices a frame there, and the facade relief it adds is a few
  // pixels from the play camera. The flags stay set so demolition.js still finds
  // the carved batch (the first BatchedMesh that casts shadows); its
  // onBeforeShadow submits nothing (BatchedMesh draws _multiDrawCount
  // ranges), and the blocks submit nothing in the colour pass. The shadow
  // pass draws back faces, so the recesses of the carved fronts, inside the
  // block, still take the sun.
  let blocks = null;
  {
    batch.onBeforeShadow = function () {
      this._multiDrawCount = 0;
    };
    // The museum's block casts from its notched outline; the low pavilions
    // cast nothing.
    const solids = records.map((b) =>
      b.hidden
        ? shadowGeometry(hiddenStub(b)).translate(0, -40, 0)
        : shadowGeometry(b.upper ? { ...b, p: b.upper.p, n: b.upper.n } : b),
    );
    blocks = new T.BatchedMesh(
      solids.length,
      solids.reduce((sum, g) => sum + g.attributes.position.count, 0),
      solids.reduce((sum, g) => sum + g.index.count, 0),
      new T.MeshBasicMaterial(),
    );
    blocks.castShadow = true;
    blocks.sortObjects = false;
    blocks.onBeforeRender = function () {
      this._multiDrawCount = 0;
    };
    records.forEach((b, i) => {
      b.block = blocks.addInstance(blocks.addGeometry(solids[i]));
      blocks.setMatrixAt(b.block, identity);
      solids[i].dispose();
    });
    blocks.name = "city-blocks";
    scene.add(blocks);
    batch.userData.blocks = blocks;
  }
  const scratch = new T.Matrix4(),
    clipLight = batch.userData.clipLight ?? (() => {}),
    reduceMotion =
      typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };

  // A building is a target only if the dinosaur can stand beside it inside
  // the circle (b.breakable); the others along the edge are plain obstacles.
  const playable = records.filter((b) => b.breakable),
    edge = records.filter((b) => !b.breakable && centreGap(b) < PLAY_RADIUS + 4);

  // The edge of the round (GAMER-1 G1, GAMER-6): a pale band on the ground
  // and a low warm light line standing on it, so the edge reads from across
  // the square. Near the dinosaur (within about 20 m, full at 6 m) the line
  // rises from 0.9 to 2.4 m and turns into an amber and red hazard-striped
  // barrier glowing brighter, so it reads as a wall, not a painted line.
  // All of it is one mesh and one draw; the proximity is a uniform (focus),
  // fed from city.edgeFocus(x, z) each frame, or the camera if nobody does.
  const edgeFocus = new T.Vector2(0, 0);
  let focusFed = -1;
  const boundary = (() => {
    const segments = 192,
      position = [],
      color = [],
      wall = [],
      arc = [],
      index = [],
      LOW = 0.09;
    for (let k = 0; k <= segments; k++) {
      const a = (k / segments) * Math.PI * 2,
        c = Math.cos(a),
        s = Math.sin(a),
        along = a * PLAY_RADIUS;
      // Ground band: inner and outer edge; then the barrier's foot and top
      // (the top's height is set in the shader).
      position.push(c * (PLAY_RADIUS - 0.6), LOW, s * (PLAY_RADIUS - 0.6), c * (PLAY_RADIUS + 0.6), LOW, s * (PLAY_RADIUS + 0.6));
      color.push(0.55, 0.5, 0.38, 0.55, 0.5, 0.38);
      position.push(c * PLAY_RADIUS, LOW, s * PLAY_RADIUS, c * PLAY_RADIUS, 1, s * PLAY_RADIUS);
      color.push(1.0, 0.82, 0.45, 1.0, 0.82, 0.45);
      wall.push(0, 0, 0, 1);
      arc.push(along, along, along, along);
      if (k < segments) {
        const v = k * 4;
        index.push(v, v + 4, v + 1, v + 1, v + 4, v + 5, v + 2, v + 6, v + 3, v + 3, v + 6, v + 7);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(position, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(color, 3));
    g.setAttribute("wall", new T.Float32BufferAttribute(wall, 1));
    g.setAttribute("arc", new T.Float32BufferAttribute(arc, 1));
    g.setIndex(index);
    // Additive, so the band brightens what is under it and the barrier
    // fades toward its top; dark stripes are simply see-through.
    const m = new T.ShaderMaterial({
      uniforms: { focus: { value: edgeFocus }, gain: { value: PHONE ? 0.9 : 1.6 } },
      vertexShader: `
        attribute vec3 color;
        attribute float wall;
        attribute float arc;
        uniform vec2 focus;
        varying vec3 vColor;
        varying float vNear, vUp, vArc;
        void main() {
          vNear = 1.0 - smoothstep(6.0, 20.0, distance(position.xz, focus));
          vec3 p = position;
          if (wall > 0.5) p.y = mix(0.9, 2.4, vNear);
          vColor = color;
          vUp = wall;
          vArc = arc;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform float gain;
        varying vec3 vColor;
        varying float vNear, vUp, vArc;
        void main() {
          float stripe = step(0.5, fract((vArc + vUp * 1.6) / 1.6));
          vec3 hazard = mix(vec3(0.9, 0.08, 0.02), vec3(1.0, 0.6, 0.08), stripe) * (0.35 + 0.65 * stripe);
          vec3 c = mix(vColor, hazard * 2.6, vNear * step(0.9, vColor.r)); // the barrier, not the band
          float fade = 1.0 - vUp * (1.0 - 0.45 * vNear);
          gl_FragColor = vec4(c * gain * fade * (1.0 + 1.5 * vNear), 1.0);
        }`,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      side: T.DoubleSide,
    });
    const mesh = new T.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.onBeforeRender = (renderer, scene, camera) => {
      if (focusFed < performance.now() - 500) edgeFocus.set(camera.position.x, camera.position.z);
    };
    return mesh;
  })();
  boundary.renderOrder = 2;
  boundary.name = "city-boundary";
  scene.add(boundary);

    // DC14 BREAK: whether a building really stands between the camera and
  // the local player (the point city.edgeFocus is fed), body or head
  // height. The camera's sight targets ahead of the dinosaur's snout lie
  // inside the very building it is stomping, so the cut-away used to
  // remove intact buildings beyond the dinosaur as it walked up to them
  // and during the hit; those are kept standing now.
  function hides(b) {
    const now = performance.now();
    if (now - focusFed > 500 || now - eyeSeen > 500) return true;
    const top = (b.top ?? b.h) + 0.5;
    for (const y of [2.5, 7]) {
      const dx = edgeFocus.x - eye.x,
        dy = y - eye.y,
        dz = edgeFocus.y - eye.z;
      for (let i = 0; i <= 16; i++) {
        const t = i / 16,
          x = eye.x + dx * t,
          z = eye.z + dz * t;
        if (eye.y + dy * t > top || x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
        if (contains(b, x, z)) return true;
      }
    }
    return false;
  }
  batch.userData.hides = hides;

  return {
    buildings: playable,
    all: records,
    // District view: cheap fronts for ordinary buildings; street view: full.
    distant(on) {
      if (on === distantShown) return;
      distantShown = on;
      for (const b of records)
        if (b.hazeGeometry !== undefined && !b.falling && !b.__damage && !(b.cut > 0)) {
          // PLAYER-19 PERF: from the District height (about a kilometre up)
          // the square's arcades, the tower and the gallery are a pixel or
          // two on a phone: they draw their all-atlas version there too.
          batch.setGeometryIdAt(b.instance, on ? b.hazeGeometry : b.fullGeometry);
          b.far = on;
          b.lodLevel = on ? 2 : 0;
        } else if (b.distantGeometry !== undefined) {
          batch.setGeometryIdAt(
            b.instance,
            on ? b.distantGeometry : b.fullGeometry,
          );
          b.far = on;
          b.lodLevel = on ? 1 : 0;
        } else if (b.streetFarGeometry !== undefined && b.far) {
          // The tower and gallery keep full detail in District view.
          batch.setGeometryIdAt(b.instance, b.fullGeometry);
          b.far = false;
          b.lodLevel = 0;
        }
    },
    // Things that block movement but cannot be destroyed.
    // Dry basins are walkable, so they block nothing (see groundAt).
    fixed: [...basins.filter((b) => !b.walkable), ...edge],
    walkable: WALKABLE,
    // GAMER-6: where the dinosaur is, so the edge barrier near it rises and
    // glows. Call each frame with the dinosaur's x and z; without calls the
    // camera's position is used.
    edgeFocus(x, z) {
      edgeFocus.set(x, z);
      focusFed = performance.now();
    },
    trees: data.trees,
    hides,
    // Cut a building away toward the ground (cut 0..1) or remove it once
    // destroyed. DC14 BREAK: the cut lowers the building's clip window, so
    // what stays keeps its proportions (no squashed roof slab lying on the
    // paving) and the edge is dithered. The drawn cut follows a rising cut
    // at once, so the view is cleared, but comes back only after the sight
    // line has been clear for 0.7 s, and then slowly, so a camera swinging
    // past a corner no longer makes buildings flicker out and in. A damaged
    // building follows the cut exactly, so effects.crack() still starts on
    // the stub the player sees. The matrix is never touched here: it is
    // identity, or demolition.js's lean and shiver.
    present(b) {
      // demolition.js owns a building while it falls.
      if (b.falling) return;
      const visible = !b.destroyed;
      if (b.shown !== visible) {
        b.shown = visible;
        batch.setVisibleAt(b.instance, visible);
        if (b.light !== undefined) lights.setVisibleAt(b.light, visible);
        if (blocks) blocks.setVisibleAt(b.block, visible);
      }
      const now = performance.now() / 1000,
        dt = Math.min(0.1, Math.max(0, now - (b.cutClock ?? now))),
        cut = (b.cut ?? 0) > 0 && !hides(b) ? 0 : b.cut ?? 0;
      b.cutClock = now;
      let shown = b.shownCut ?? 0;
      if (b.__damage || reduceMotion.matches) shown = cut;
      else if (cut > shown) {
        shown = Math.min(cut, shown + dt * 6);
        b.cutHeld = now;
      } else if (now - (b.cutHeld ?? -1) > 0.7) shown = Math.max(cut, shown - dt * 1.4);
      b.shownCut = shown;
      if (!visible) return;
      const eased = shown * shown * (3 - 2 * shown),
        height = (b.top ?? b.h) + 1,
        top = eased > 1e-3 ? height * (1 - 0.985 * eased) : 1e4,
        band = eased > 1e-3 ? Math.min(2.5, top * 0.45) : 0;
      clip(b.instance, -1e4, top, band, 0);
      if (b.light !== undefined) clipLight(b.light, -1e4, top, band, 0);
    },
    flow(time) {
      // A falling building's lights follow the carved one down.
      if (lights)
        for (const b of records)
          if (b.light !== undefined && b.falling) {
            batch.getMatrixAt(b.instance, scratch);
            lights.setMatrixAt(b.light, scratch);
            lights.setVisibleAt(b.light, batch.getVisibleAt(b.instance));
          } else if (b.light !== undefined && b.lightFell !== b.destroyed) {
            b.lightFell = b.destroyed;
            lights.setVisibleAt(b.light, !b.destroyed);
          }
      // A falling building's block follows the carved one down.
      // (demolition.js writes a falling building's block itself.)
      if (blocks)
        for (const b of records)
          if (b.falling) continue;
          else if (b.blockFell !== b.destroyed) {
            b.blockFell = b.destroyed;
            blocks.setMatrixAt(b.block, identity);
            blocks.setVisibleAt(b.block, !b.destroyed);
          }
      if (!FOUNTAINS_RUN) {
        // R26 WATER: the melt film drifts slowly in the wind.
        if (YEREVAN_WINTER) ripples.offset.set(time * 0.004, time * 0.006);
        return;
      }
      ripples.offset.set(time * 0.012, time * 0.018);
      pulse(time);
    },
  };
}


function mergeQuads(parts) {
  const position = [],
    uv = [],
    normal = [],
    index = [];
  for (const g of parts) {
    const base = position.length / 3;
    position.push(...g.attributes.position.array);
    uv.push(...g.attributes.uv.array);
    normal.push(...g.attributes.normal.array);
    for (let i = 0; i < g.index.count; i++) index.push(g.index.getX(i) + base);
  }
  const out = new T.BufferGeometry();
  out.setAttribute("position", new T.Float32BufferAttribute(position, 3));
  out.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  out.setAttribute("normal", new T.Float32BufferAttribute(normal, 3));
  out.setIndex(index);
  return out;
}
