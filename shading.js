import * as T from "three";
import mapData from "./map-data.json";

// Shader additions shared by the city materials. Everything here is computed
// per pixel from world position, so it costs no draws. The only texture is the
// small snow-drift mask below, sampled by the ground materials.

// ---------------------------------------------------------------------------
// Winter: snow on everything that faces up, wet asphalt and slush.
// One uniform drives it all; setSnow() changes it at run time without
// recompiling any shader.
// ---------------------------------------------------------------------------
const SNOW_EXTENT = 512; // the mask covers x and z in [-512, 512] metres (PLAYER-17: 450 m circle)
const snowUniforms = {
  uSnow: { value: 0.6 },
  uSnowMask: { value: null },
};

/** Snow cover, 0 (dry autumn street) to 1 (a full overnight fall). 0.6 is a
 * light Yerevan December cover: white roofs and lawns, dusted paving, wet
 * asphalt with slush along the kerbs. */
export function setSnow(amount) {
  snowUniforms.uSnow.value = T.MathUtils.clamp(amount, 0, 1);
}
export function getSnow() {
  return snowUniforms.uSnow.value;
}

// Drift mask, baked once from the map: red is closeness to a building wall
// (snow piles against walls where nobody walks), green is the road surface
// with a soft edge, so the kerb line is where green crosses one half.
// 1024 px over 1024 m, 1 m per texel, which the linear filter smooths.
function snowMask() {
  if (snowUniforms.uSnowMask.value) return snowUniforms.uSnowMask.value;
  const size = 1024,
    scale = size / (2 * SNOW_EXTENT);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d");
  c.fillStyle = "#000";
  c.fillRect(0, 0, size, size);
  c.globalCompositeOperation = "lighter";
  c.lineJoin = c.lineCap = "round";
  const toPx = (v) => (v + SNOW_EXTENT) * scale;
  const path = (p, close) => {
    c.beginPath();
    c.moveTo(toPx(p[0]), toPx(p[1]));
    for (let i = 2; i < p.length; i += 2) c.lineTo(toPx(p[i]), toPx(p[i + 1]));
    if (close) c.closePath();
  };
  // Walls: strokes of growing width add up to a ramp that falls from the
  // wall to zero about 4.5 m out.
  const wallSteps = 6;
  for (let k = 1; k <= wallSteps; k++) {
    c.lineWidth = ((2 * 4.5 * k) / wallSteps) * scale;
    c.strokeStyle = `rgb(${Math.floor(255 / wallSteps)},0,0)`;
    for (const b of mapData.buildings) {
      path(b.p, true);
      c.stroke();
    }
  }
  // Roads: a ramp from 1.6 m inside the kerb to 1.6 m outside it.
  const roadSteps = 5;
  for (let k = 0; k < roadSteps; k++) {
    const grow = -1.6 + (3.2 * (k + 0.5)) / roadSteps;
    c.strokeStyle = `rgb(0,${Math.floor(255 / roadSteps)},0)`;
    for (const r of mapData.roads) {
      c.lineWidth = Math.max(0.5, r.w + 2 * grow) * scale;
      path(r.p, false);
      c.stroke();
    }
  }
  const texture = new T.CanvasTexture(canvas);
  texture.flipY = false;
  texture.colorSpace = T.NoColorSpace;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.magFilter = T.LinearFilter;
  snowUniforms.uSnowMask.value = texture;
  return texture;
}

const SNOW_GLSL = /* glsl */ `
uniform float uSnow;
// Fresh snow is a slightly blue white; packed or old snow greys a little.
const vec3 SNOW_COLOR = vec3(0.80, 0.85, 0.93);
// A step from bare to snow-covered at threshold t: crisp up close, never
// sharper than about a pixel, so distant edges do not shimmer.
float snowEdge(float t, float v) {
  float w = max(0.01, 0.75 * fwidth(v));
  return smoothstep(t - w, t + w, v);
}
// Fractal breakup for snow patches, mean about 0.5. base is the coarsest
// octave cityNoise(p), which the caller has already evaluated; the four finer
// octaves are domain-warped by it, so patch edges curl and fray like
// wind-sorted snow instead of closing into round blobs. Four noise calls.
// fine is the sum of the two finest octaves alone, 0..1.
float snowFbm(vec2 p, float base, out float fine) {
  vec2 q = p + (base - 0.5) * vec2(0.85, -0.65);
  fine = 0.6 * cityNoise(q * 27.0 + 9.1) + 0.4 * cityNoise(q * 95.0 + 3.9);
  return 0.47 * base
    + 0.25 * cityNoise(q * 3.3 + 5.7)
    + 0.14 * cityNoise(q * 9.1 + 1.3)
    + 0.14 * fine;
}
// How much snow sits on a surface with world normal n at point w (0..1).
// Steeper faces hold less, so the patches fray and thin toward the slope
// instead of fading out evenly. rim is the band of wet bare surface just
// outside a patch, depth how thick the snow is within it (both 0..1).
float roofSnow(vec3 w, vec3 n, out float rim, out float depth) {
  vec2 p = w.xz * 0.32 + w.y * 0.13;
  float base = cityNoise(p);
  float fine;
  float v = snowFbm(p, base, fine) - 0.7 * (1.0 - smoothstep(0.6, 0.92, n.y));
  float t = 0.96 - 1.15 * uSnow;
  float cover = snowEdge(t, v) * smoothstep(0.42, 0.55, n.y);
  rim = (1.0 - cover) * smoothstep(t - 0.14, t, v) * step(0.42, n.y);
  depth = smoothstep(t, t + 0.3, v);
  return cover * (0.62 + 0.38 * depth);
}
`;

// Relief and glints for a snow cover `snow` (0..1) with height snowH (metres),
// after SNOW_APPLY. The patch stands about a centimetre proud of the surface,
// so its frayed margin catches the sun on one side and shades on the other
// (bump from screen-space derivatives, as three.js does for bump maps). A few
// ice crystals per square decimetre turn smooth facets at random angles and
// glint when one lines up between sun and eye. Faded out where the 3 cm
// crystal cells get smaller than a pixel, so the distance does not fizz.
const SNOW_DETAIL = /* glsl */ `
  {
    vec2 dH = vec2(dFdx(snowH), dFdy(snowH));
    vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
    vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
    float det = dot(sx, r1) * faceDirection;
    normal = normalize(abs(det) * normal - sign(det) * (dH.x * r1 + dH.y * r2));
    vec3 cellPos = vCityWorld * 34.0;
    vec3 cell = floor(cellPos);
    float cellsPerPixel = 34.0 * length(fwidth(vCityWorld));
    // A round crystal in the middle of the cell, not the whole square.
    float crystal = 1.0 - smoothstep(0.12, 0.3, length(fract(cellPos.xz) - 0.5));
    float glint = step(0.955, cityHash(cell.xz + cell.y * 7.13)) * snow
      * mix(crystal, 0.25, smoothstep(0.2, 0.6, cellsPerPixel))
      * (1.0 - smoothstep(0.45, 1.1, cellsPerPixel));
    vec2 tilt = vec2(cityHash(cell.xz + 1.7), cityHash(cell.zx + 4.3)) - 0.5;
    vec3 facet = normalize(vCityNormal + vec3(tilt.x, 0.0, tilt.y) * 1.1);
    normal = normalize(mix(normal, (viewMatrix * vec4(facet, 0.0)).xyz, glint));
    roughnessFactor = mix(roughnessFactor, 0.13, glint);
  }
`;

// Puts snow into a fragment already lit by the material's own textures.
// Runs after <normal_fragment_maps>, so sills and cornices drawn only in the
// normal map catch snow too. `snow` is the cover 0..1, `snowColor` its colour.
const SNOW_APPLY = /* glsl */ `
  diffuseColor.rgb = mix(diffuseColor.rgb, snowColor, snow);
  roughnessFactor = mix(roughnessFactor, 0.78, snow);
  metalnessFactor = mix(metalnessFactor, 0.0, snow);
  // Snow lies smooth over the tile and brick relief below it.
  normal = normalize(mix(normal, normalize((viewMatrix * vec4(vCityNormal, 0.0)).xyz), 0.75 * snow));
`;

// Value noise, cheap enough for phones: four hashes per octave.
const NOISE = /* glsl */ `
float cityHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float cityNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(cityHash(i), cityHash(i + vec2(1.0, 0.0)), f.x),
    mix(cityHash(i + vec2(0.0, 1.0)), cityHash(i + vec2(1.0, 1.0)), f.x),
    f.y);
}
float cityNoise2(vec2 p) {
  return 0.65 * cityNoise(p) + 0.35 * cityNoise(p * 2.7 + 17.0);
}
`;

// Haze by distance from the centre of the square as well as from the camera,
// so the drawn circle dissolves into the horizon in every view instead of
// ending at a hard edge. The world position comes from the view-space position
// every fog-enabled shader already has, so custom shaders keep working.
export function installRadialHaze(near, far) {
  const C = T.ShaderChunk;
  if (C.fog_vertex.includes("vHazeWorld")) return;
  C.fog_pars_vertex += "\n#ifdef USE_FOG\nvarying vec3 vHazeWorld;\n#endif\n";
  C.fog_vertex += `
#ifdef USE_FOG
  vHazeWorld = cameraPosition + transpose(mat3(viewMatrix)) * mvPosition.xyz;
#endif
`;
  C.fog_pars_fragment += "\n#ifdef USE_FOG\nvarying vec3 vHazeWorld;\n#endif\n";
  // Haze is the horizon colour (fogColor) low down and the clear blue of the
  // winter sky (atmosphere.js, at 0.3 rad up) higher up, so distant roofs
  // fade into the sky behind them.
  C.fog_fragment = C.fog_fragment.replace(
    "gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );",
    `fogFactor = max(fogFactor, smoothstep(${near.toFixed(1)}, ${far.toFixed(1)}, length(vHazeWorld.xz)));
  vec3 hazeRay = normalize(vHazeWorld - cameraPosition);
  vec3 hazeColor = mix(fogColor, vec3(0.50, 0.62, 0.80), 0.8 * smoothstep(0.02, 0.32, hazeRay.y));
  gl_FragColor.rgb = mix( gl_FragColor.rgb, hazeColor, fogFactor );`,
  );
  if (!C.fog_fragment.includes("hazeRay")) throw new Error("fog chunk changed");
}

// Adds a world-position varying to a standard material's vertex shader.
// Batched and instanced matrices are applied when the material uses them.
function worldVarying(shader) {
  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <common>",
      "#include <common>\nvarying vec3 vCityWorld;\nvarying vec3 vCityNormal;",
    )
    .replace(
      "#include <project_vertex>",
      `#include <project_vertex>
  vec4 cityWorld = vec4(transformed, 1.0);
  vec3 cityNormal = objectNormal;
#ifdef USE_BATCHING
  cityWorld = batchingMatrix * cityWorld;
  cityNormal = mat3(batchingMatrix) * cityNormal;
#endif
#ifdef USE_INSTANCING
  cityWorld = instanceMatrix * cityWorld;
  cityNormal = mat3(instanceMatrix) * cityNormal;
#endif
  vCityWorld = (modelMatrix * cityWorld).xyz;
  vCityNormal = normalize(mat3(modelMatrix) * cityNormal);`,
    );
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <common>",
    "#include <common>\nvarying vec3 vCityWorld;\nvarying vec3 vCityNormal;\n" + NOISE + SNOW_GLSL,
  );
  shader.uniforms.uSnow = snowUniforms.uSnow;
}

// World normal of the shaded fragment, normal map included.
const WORLD_NORMAL = "vec3 snowN = normalize(inverseTransformDirection(normal, viewMatrix));";

// Buildings and kerbs: contact shade at the foot of every wall, weathering,
// roof surfaces, and windows that differ from bay to bay and floor to floor.
// Expects a `seed` vertex attribute (one random value per wall quad) and the
// facade atlas gloss map, where glass is marked in the blue channel.
export function shadeCity(material) {
  material.onBeforeCompile = (shader) => {
    worldVarying(shader);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute float seed;\nvarying float vSeed;",
      )
      .replace("#include <project_vertex>", "#include <project_vertex>\n  vSeed = seed;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vSeed;\nfloat cityBlind = 0.0;")
      .replace(
        "#include <map_fragment>",
        /* glsl */ `#include <map_fragment>
  {
    vec3 w = vCityWorld;
    float upward = vCityNormal.y;
    // Grime and sun bleaching vary slowly across a facade.
    float weather = cityNoise2(vec2(w.x + w.z, w.y * 0.35) * 0.18);
    diffuseColor.rgb *= 0.9 + 0.16 * weather;
    // Rain streaks under sills and cornices.
    float streak = cityNoise(vec2((w.x - w.z) * 2.3, w.y * 0.08));
    diffuseColor.rgb *= 1.0 - 0.07 * smoothstep(0.55, 0.95, streak) * (1.0 - abs(upward));
#ifdef USE_ROUGHNESSMAP
    float glass = step(0.3, texture2D(roughnessMap, vRoughnessMapUv).b);
    if (glass > 0.5 && abs(upward) < 0.5) {
      float pick = cityHash(vec2(vSeed * 91.7, floor(vMapUv.y) + 0.5));
      float inPane = fract(vMapUv.y);
      if (pick < 0.3) {
        // Dark room behind the glass.
        diffuseColor.rgb *= 0.45;
      } else if (pick < 0.62) {
        // A blind or curtain drawn part way down the pane.
        float drop = 0.79 - (0.12 + 0.45 * cityHash(vec2(pick * 37.0, vSeed))) * 0.594;
        if (inPane > drop && inPane < 0.8) {
          cityBlind = 1.0;
          vec3 cloth = mix(vec3(0.86, 0.8, 0.68), vec3(0.72, 0.74, 0.7), cityHash(vec2(vSeed, 3.0)));
          diffuseColor.rgb = cloth * (0.82 + 0.18 * smoothstep(drop, drop + 0.04, inPane));
        }
      } else {
        diffuseColor.rgb *= 0.85 + 0.3 * pick;
      }
    }
#endif
    if (upward > 0.9 && w.y > 2.5) {
      // Roof membrane: patched and stained, with gravel speckle.
      float patches = cityNoise2(w.xz * 0.21);
      float grit = cityHash(floor(w.xz * 9.0));
      diffuseColor.rgb *= 0.78 + 0.3 * patches + 0.08 * (grit - 0.5);
    }
    // Contact shade where walls meet the paving: ambient light is blocked there.
    diffuseColor.rgb *= mix(0.58, 1.0, smoothstep(0.0, 3.2, w.y));
  }`,
      )
      .replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>
  if (cityBlind > 0.5) { metalnessFactor = 0.0; roughnessFactor = 0.85; }`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `#include <normal_fragment_maps>
  {
    ${WORLD_NORMAL}
    vec3 w = vCityWorld;
    // Melt water and road splash darken the foot of every wall.
    float side = 1.0 - abs(vCityNormal.y);
    diffuseColor.rgb *= 1.0 - 0.22 * uSnow * side * (1.0 - smoothstep(0.05, 0.6, w.y));
    // Roofs, ledges, cornices, sills and kerb tops. Lower than 0.3 m is the
    // ground's job.
    float rim, depth;
    float high = step(0.3, w.y);
    float snow = roofSnow(w, snowN, rim, depth) * high;
    // Melt water darkens the roof around each patch.
    diffuseColor.rgb *= 1.0 - 0.3 * uSnow * rim * high;
    roughnessFactor = mix(roughnessFactor, 0.35, uSnow * rim * high);
    vec3 snowColor = SNOW_COLOR;
    float snowH = snow * (0.006 + 0.008 * depth);
    ${SNOW_APPLY}
    ${SNOW_DETAIL}
  }`,
      );
  };
  material.customProgramCacheKey = () => "city-walls-winter";
}

// Paving and asphalt: broad tone variation hides the photo tiling, and wear
// darkens the middle of lanes. strength is 0..1.
// Winter, by key (the 9 to 12 Dec look after the 8 Dec storm, roads ploughed
// and salted): "asphalt" is bare, dark and wet with puddles and a narrow slush
// bank on each kerb; "lawn" is almost fully white; "plaza" (the walked oval)
// is bare wet stone with a faint white in the joints; anything else is wet
// paving with snow drifted against walls, on the kerb line and in the joints;
// "basin" (the drained fountain floor, city.js) is damp matte stone in the
// coping's shade, nobody walks or sweeps it: no trails, no puddles, a little
// old snow in the joints.
const GROUND_KIND = { paving: 0, asphalt: 1, lawn: 2, plaza: 3, basin: 4 };
export function shadeGround(material, strength = 1, key = "ground") {
  const kind = GROUND_KIND[key] ?? 0;
  snowMask();
  material.onBeforeCompile = (shader) => {
    worldVarying(shader);
    shader.uniforms.uSnowMask = snowUniforms.uSnowMask;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nuniform sampler2D uSnowMask;\n#define GROUND_KIND ${kind}`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
  {
    vec2 g = vCityWorld.xz;
    float broad = cityNoise2(g * 0.035);
    float detail = cityNoise(g * 0.6);
    diffuseColor.rgb *= 1.0 + ${strength.toFixed(2)} * (0.26 * (broad - 0.5) + 0.08 * (detail - 0.5));
  }`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `#include <normal_fragment_maps>
  {
    vec2 g = vCityWorld.xz;
    vec3 drift = texture2D(uSnowMask, g * ${(0.5 / SNOW_EXTENT).toFixed(6)} + 0.5).rgb;
    float nearWall = drift.r;
    // Peaks on the kerb line, where the road ramp crosses one half.
    float kerb = 1.0 - abs(drift.g * 2.0 - 1.0);
    float snow = 0.0, snowH = 0.0;
    vec3 snowColor = SNOW_COLOR;
    // Melt and salt keep everything walked or driven wet: wetness tracks the
    // snow cover, so a dry autumn street (uSnow 0) stays dry.
    float wetAmt = clamp(uSnow * 1.7, 0.0, 1.0);
    // Road salt dries to a pale grey bloom between the damp patches.
    float saltBloom = smoothstep(0.55, 0.85, cityNoise2(g * 0.7 + 2.3));
#if GROUND_KIND == 1
    // Asphalt: ploughed, salted and driven on, so the lanes are bare, dark and
    // wet, with standing water in the dips. Slush lies only in a narrow bank,
    // about 0.7 m, against each kerb; white on top where no wheel reaches.
    float patches = 0.78 * cityNoise2(g * 0.28) + 0.22 * cityNoise(g * 1.7);
    float bank = smoothstep(0.68, 0.42, drift.g);
    float wet = wetAmt * (0.8 + 0.2 * smoothstep(0.35, 0.75, cityNoise2(g * 0.09)));
    diffuseColor.rgb *= 1.0 - 0.5 * wet;
    float puddle = smoothstep(0.6, 0.72, cityNoise2(g * 0.23 + 7.0)) * wetAmt;
    roughnessFactor = mix(roughnessFactor, mix(0.22, 0.05, puddle), wet);
    diffuseColor.rgb *= 1.0 - 0.22 * puddle;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.36, 0.35), 0.16 * saltBloom * (1.0 - puddle) * wetAmt);
    float st = 1.02 - uSnow * 0.95 * bank;
    float slush = smoothstep(st, st + 0.12, patches + 0.2 * bank) * step(0.02, bank);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.30, 0.30), slush * 0.85);
    roughnessFactor = mix(roughnessFactor, 0.3, slush);
    snow = slush * smoothstep(0.65, 1.0, bank) * smoothstep(0.5, 0.72, patches);
    snowH = 0.02 * snow;
#else
    float base = cityNoise(g * 0.22);
    float fine;
    float field = snowFbm(g * 0.22, base, fine);
  #if GROUND_KIND == 2
    // Lawns hold snow: near total cover with a few grass tufts showing.
    float t = 0.95 - uSnow;
    snow = snowEdge(t, field);
    snowH = 0.02 * snow;
  #else
    // Paving and the oval: swept, salted and walked, so mostly bare wet stone.
    // Snow stays where nobody treads: drifts against walls, a narrow bank on
    // the kerb line, and old snow in the slab joints, more of it near walls.
    // A narrow bank: kerb peaks on the kerb line and falls off within ~0.8 m.
    float bankLine = kerb * kerb * kerb;
    #if GROUND_KIND == 3
    // The oval: bare, wet polished stone, a faint white in the joints, and
    // snow left round the foot of the tree inside and just outside its fence.
    float fence = 1.0 - smoothstep(9.0, 10.3, distance(g, vec2(-5.5, 7.3)));
    float pile = 0.1 + 0.8 * bankLine + 1.4 * fence;
    float jointSnow = 0.16 + 0.6 * fence;
    float trail = 0.0;
    #elif GROUND_KIND == 4
    float pile = 0.1;
    float jointSnow = 0.3;
    float trail = 0.0;
    #else
    float pile = 0.2 + 1.2 * nearWall + 0.7 * bankLine;
    float jointSnow = 0.15 + 0.8 * smoothstep(0.05, 0.55, nearWall);
    // Walking lines: meandering metre-wide trails, away from the drifts by
    // the walls, where feet have packed what is left grey and wet.
    float lane = cityNoise(g * 0.045 + 11.0);
    float trail = (1.0 - smoothstep(0.03, 0.1, abs(lane - 0.5))) * (1.0 - smoothstep(0.2, 0.6, nearWall));
    #endif
    float tramp = trail * uSnow;
    float t = 0.95 - uSnow * pile;
    float v = field - 0.2 * tramp;
    float cover = snowEdge(t, v);
    float depth = smoothstep(t, t + 0.3, v);
    snow = cover * (0.5 + 0.5 * depth) * (1.0 - 0.45 * tramp);
    // Slab joints on the granite photo's world grid (city.js addDetail):
    // GRANITE_TILE 3 m holds 5 x 5 slabs of 0.6 m, u = x / 3 and v = -z / 3,
    // and the photo's joint columns sit 0.475 slab east of a tile edge.
    // jd is the distance to the nearest joint, in metres. Snow and salt
    // crust fill them a few centimetres wide, in broken beads; where slabs
    // shrink toward a pixel the pattern would only alias, so it fades to its
    // average.
    vec2 slab = abs(fract(vec2(g.x / 0.6 - 0.475, g.y / 0.6) + 0.5) - 0.5) * 0.6;
    float jd = min(slab.x, slab.y);
    float jw = 0.032 * smoothstep(0.3, 0.8, fine);
    float joint = (1.0 - smoothstep(0.25 * jw, jw + 0.003, jd)) * step(0.004, jw);
    joint = mix(joint, 0.07, smoothstep(0.03, 0.12, fwidth(g.x) + fwidth(g.y)));
    float jointCover = joint * jointSnow * wetAmt * (1.0 - tramp);
    snow = max(snow, jointCover);
    // Grain: wind crust and shadowed hollows, a few percent either way.
    snowColor = mix(SNOW_COLOR * (0.9 + 0.16 * fine), vec3(0.5, 0.52, 0.55), tramp);
    snowH = cover * (0.004 + 0.01 * depth) * (1.0 - 0.6 * tramp) + 0.002 * jointCover;
    // Wet: damp everywhere off the snow, darker on the trails and round each
    // patch, with shallow puddles in the dips that mirror the sky.
    float rim = smoothstep(t - 0.16, t, v) * (1.0 - cover);
    // The dips are broken up by a finer noise (about 1 m) and fade in over a
    // wide band, so from above they read as scattered wet patches rather than
    // a few large flat shapes.
    float dip = 0.72 * cityNoise2(g * 0.19 + 3.0) + 0.28 * cityNoise(g * 1.1 + 5.0);
    float puddle = smoothstep(0.6, 0.8, dip) * (1.0 - cover) * wetAmt;
    float damp = wetAmt * max(max(0.62 + 0.2 * base, rim), 0.9 * trail);
    #if GROUND_KIND == 4
    // The drained basin: no standing water (none is documented), only damp
    // that varies a little from setts to a few metres, no larger.
    puddle = 0.0;
    damp *= 0.82 + 0.22 * cityNoise(g * 0.9 + 9.0) + 0.12 * cityNoise(g * 3.1 + 2.0);
    #endif
    #if GROUND_KIND == 3
    // Polished granite holds a film of water: darker and glossier.
    float wetRough = 0.14, wetDark = 0.5;
    #elif GROUND_KIND == 4
    // Damp, not filmed: out of the wind and sun it stays dark but matte.
    float wetRough = 0.5, wetDark = 0.35;
    #else
    float wetRough = 0.24, wetDark = 0.42;
    #endif
    diffuseColor.rgb *= 1.0 - wetDark * damp - 0.15 * puddle;
    roughnessFactor = mix(roughnessFactor, wetRough, damp);
    roughnessFactor = mix(roughnessFactor, 0.08, 0.8 * puddle);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.5, 0.49), 0.1 * saltBloom * (1.0 - puddle) * (1.0 - cover) * wetAmt);
  #endif
#endif
    ${SNOW_APPLY}
    ${SNOW_DETAIL}
  }`,
      );
  };
  material.customProgramCacheKey = () => "city-" + key + "-winter";
}

/** Adds roof snow to any other MeshStandardMaterial (parked cars, benches,
 * lamp heads, bus shelters, tree crowns): white on faces that look up, none on
 * the sides. Keeps the material's own onBeforeCompile and cache key. Skip it
 * for materials that already went through shadeCity or shadeGround, and for
 * the dinosaur and vans, which move. minHeight keeps it off things near the
 * ground, in world metres. */
export function addSnow(material, key, minHeight = 0.3) {
  const previous = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    if (shader.vertexShader.includes("vCityWorld")) return;
    if (!shader.fragmentShader.includes("#include <normal_fragment_maps>")) return;
    worldVarying(shader);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_maps>",
      /* glsl */ `#include <normal_fragment_maps>
  {
    ${WORLD_NORMAL}
    float rim, depth;
    float snow = roofSnow(vCityWorld, snowN, rim, depth) * step(${minHeight.toFixed(2)}, vCityWorld.y);
    vec3 snowColor = SNOW_COLOR;
    float snowH = snow * (0.006 + 0.008 * depth);
    ${SNOW_APPLY}
    ${SNOW_DETAIL}
  }`,
    );
  };
  material.customProgramCacheKey = () =>
    (previousKey ? previousKey.call(material) : "") + "|snow-" + key;
  material.needsUpdate = true;
}
