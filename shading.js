import * as T from "three";

// Shader additions shared by the city materials. Everything here is computed
// per pixel from world position, so it costs no textures, draws or memory.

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
  // sky photo higher up, so distant roofs fade into the sky behind them.
  C.fog_fragment = C.fog_fragment.replace(
    "gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );",
    `fogFactor = max(fogFactor, smoothstep(${near.toFixed(1)}, ${far.toFixed(1)}, length(vHazeWorld.xz)));
  vec3 hazeRay = normalize(vHazeWorld - cameraPosition);
  vec3 hazeColor = mix(fogColor, vec3(0.19, 0.26, 0.45), 0.8 * smoothstep(0.02, 0.32, hazeRay.y));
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
    "#include <common>\nvarying vec3 vCityWorld;\nvarying vec3 vCityNormal;\n" + NOISE,
  );
}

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
      );
  };
  material.customProgramCacheKey = () => "city-walls";
}

// Paving and asphalt: broad tone variation hides the photo tiling, and wear
// darkens the middle of lanes. strength is 0..1.
export function shadeGround(material, strength = 1, key = "ground") {
  material.onBeforeCompile = (shader) => {
    worldVarying(shader);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
  {
    vec2 g = vCityWorld.xz;
    float broad = cityNoise2(g * 0.035);
    float detail = cityNoise(g * 0.6);
    diffuseColor.rgb *= 1.0 + ${strength.toFixed(2)} * (0.26 * (broad - 0.5) + 0.08 * (detail - 0.5));
  }`,
    );
  };
  material.customProgramCacheKey = () => "city-" + key;
}
