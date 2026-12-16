import * as T from "three";

// Night light for Republic Square: a festive December night in Yerevan
// (PLAYER-22, owner photos 1, 2 and 4). A smoky indigo-charcoal sky lit warm
// from below by the city, soft blue-white searchlight fans from the roofs
// round the square, warm gold lamplight against cool sky fill.
//
// Integration (arena.js):
//
//   import { applyWinter, nightHaze, createSkyBeams } from "./atmosphere.js";
//   const winter = applyWinter({ scene, renderer, sun, hemi });
//   nightHaze();                         // after buildCity (radial haze)
//   const beams = createSkyBeams(scene); // once
//   beams.update(time, camera, surveyView) // every frame
//   winter.placeSun(x, z)                // every frame, as before
//
// The directional light stays the shadow caster. At night it is the key: the
// warm-neutral wash of the square's floodlights and lamps from high up, so
// shadows are short and soft under the dinosaur, vans and trees instead of
// long sun shadows; the hemisphere light is the fill, cool indigo from the
// sky and warm amber bounced off lit snow and stone.

// The map has x to the east and z to the south (tools/build_map.py). The key
// comes from high in the south-west, where the government building's
// floodlit facade and the tree's lamps stand.
const SUN_ELEVATION = T.MathUtils.degToRad(58);
const SUN_AZIMUTH = T.MathUtils.degToRad(215);
const SUN_DISTANCE = 110;

const sunDirection = new T.Vector3(
  Math.cos(SUN_ELEVATION) * Math.sin(SUN_AZIMUTH),
  Math.sin(SUN_ELEVATION),
  -Math.cos(SUN_ELEVATION) * Math.cos(SUN_AZIMUTH),
);

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

// Periodic value noise, so the sky has no seam where the panorama wraps.
function noiseField(period, seed) {
  // PLAYER-18 PERF: lattice values are memoised (the sky reads each one
  // thousands of times); the values are unchanged.
  const memo = new Map();
  const hash = (x, y) => {
    const w = ((x % period) + period) % period;
    const key = w * 1048576 + y;
    let v = memo.get(key);
    if (v === undefined) {
      const s = Math.sin(w * 127.1 + y * 311.7 + seed) * 43758.5453;
      v = s - Math.floor(s);
      memo.set(key, v);
    }
    return v;
  };
  return (x, y) => {
    const ix = Math.floor(x),
      iy = Math.floor(y);
    let fx = x - ix,
      fy = y - iy;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy),
      b = hash(ix + 1, iy),
      c = hash(ix, iy + 1),
      d = hash(ix + 1, iy + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

// PLAYER-22 NIGHT: a festive December night over the square (owner photos
// 1, 2 and 4). A smoky indigo-charcoal sky with low cloud lit warm from the
// city below, no stars and no moon disc; the city and the beams carry it.
const N_ZENITH = [0.085, 0.092, 0.135];
const N_HORIZON = [0.2, 0.19, 0.215];
const N_GLOW = [0.36, 0.28, 0.21]; // warm city light on the low haze
const N_BELOW = [0.1, 0.1, 0.13];
const N_CLOUD = [0.24, 0.235, 0.27];
const NIGHT_SKY_INTENSITY = 1.0;

function nightSkyColor(elevation) {
  let c;
  if (elevation >= 0) {
    const t = Math.pow(Math.min(1, elevation / (Math.PI / 2)), 0.45);
    c = mix(N_HORIZON, N_ZENITH, t);
    c = mix(c, N_GLOW, 0.55 * Math.exp(-elevation / 0.09));
  } else c = mix(N_HORIZON, N_BELOW, Math.min(1, -elevation / 0.08));
  return c;
}

function makeSky() {
  const width = 1024,
    height = 512;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext("2d");
  const image = c.createImageData(width, height);
  const px = image.data;
  const cloudA = noiseField(10, 1.7),
    cloudB = noiseField(36, 9.3),
    cloudC = noiseField(64, 4.1);
  const us = new Float64Array(width);
  for (let x = 0; x < width; x++) us[x] = (x + 0.5) / width;
  for (let y = 0; y < height; y++) {
    // three.js equirectangular: row 0 is straight up.
    const elevation = Math.PI / 2 - (y + 0.5) * (Math.PI / height);
    const [br, bg, bb] = nightSkyColor(elevation);
    const h = elevation * 7;
    // Smoky low cloud: long soft drifts, thickest a little above the
    // horizon, lit from below by the city (warmer and brighter lower down).
    const band = Math.min(1, Math.max(0, elevation) / 0.1) * (1 - Math.min(1, Math.max(0, elevation) / 1.25));
    const lit = Math.exp(-Math.max(0, elevation) / 0.35);
    const cr = N_CLOUD[0] + (N_GLOW[0] - N_CLOUD[0]) * 0.45 * lit,
      cg = N_CLOUD[1] + (N_GLOW[1] - N_CLOUD[1]) * 0.45 * lit,
      cb = N_CLOUD[2] + (N_GLOW[2] - N_CLOUD[2]) * 0.45 * lit;
    for (let x = 0; x < width; x++) {
      const u = us[x];
      let r = br,
        g = bg,
        b = bb;
      if (band > 0) {
        const n = 0.5 * cloudA(u * 10, h) + 0.32 * cloudB(u * 36, h * 2.6) + 0.18 * cloudC(u * 64, h * 5);
        const t = Math.max(0, Math.min(1, (n - 0.42) / 0.36)) * band * 0.7;
        r += (cr - r) * t;
        g += (cg - g) * t;
        b += (cb - b) * t;
      }
      const i = (y * width + x) * 4;
      px[i] = r * 255;
      px[i + 1] = g * 255;
      px[i + 2] = b * 255;
      px[i + 3] = 255;
    }
  }
  c.putImageData(image, 0, 0);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.mapping = T.EquirectangularReflectionMapping;
  texture.generateMipmaps = false;
  texture.minFilter = T.LinearFilter;
  return texture;
}

let sky = null;

/**
 * Sets night light on the scene (the name is kept for arena.js). Returns
 *   { background, environment, sunDirection, placeSun(x, z), fogColor }.
 * background and environment are the same procedural night sky texture; it
 * is already assigned to scene.background and scene.environment.
 */
export function applyWinter({ scene, renderer, sun, hemi }) {
  sky ??= makeSky();
  scene.background = sky;
  scene.backgroundIntensity = NIGHT_SKY_INTENSITY;
  scene.environment = sky;
  // A dark sky gives little image light; reflections pick up the warm glow
  // low on the horizon, which reads as the wet sheen of lit streets.
  scene.environmentIntensity = 0.9;

  // Key: warm-neutral lamplight and floodlight from high up. Bright enough
  // to model the dinosaur and the vans, not so warm that snow turns orange.
  sun.color.setRGB(1.0, 0.84, 0.64, T.SRGBColorSpace);
  // PLAYER-25: a little brighter, with the fills below, so the road and the
  // dinosaur read better at night; emissive lights are not touched.
  sun.intensity = 1.7;
  sun.shadow.normalBias = 0.05;
  sun.shadow.bias = -0.0005;

  if (hemi) {
    // Fill: cool indigo sky above, warm amber bounce from lit snow below.
    hemi.color.setRGB(0.5, 0.58, 0.86, T.SRGBColorSpace);
    hemi.groundColor.setRGB(0.66, 0.52, 0.38, T.SRGBColorSpace);
    hemi.intensity = 1.3;
  }

  // Haze is the sky just above the horizon, so the far city fades into the
  // smoky night without a seam, never into a white veil.
  if (scene.fog) {
    scene.fog.color
      .setRGB(...nightSkyColor(0.03), T.SRGBColorSpace)
      .multiplyScalar(NIGHT_SKY_INTENSITY);
  }

  renderer.toneMappingExposure = 1.16;

  // Fill: a soft, cool, shadowless light from over the viewer's shoulder,
  // like the glow of the lamps and the lit square behind the camera, so the
  // side of the dinosaur, the vans and the trees that faces the player never
  // drops into black (phones without post-processing included). No extra
  // draw call; one more light in the standard shaders.
  const fill = new T.DirectionalLight(0xffffff, 0.95);
  fill.color.setRGB(0.78, 0.84, 1.0, T.SRGBColorSpace);
  fill.name = "night-fill";
  scene.add(fill, fill.target);
  const toward = new T.Vector3();
  const follow = (camera) => {
    // From behind and above the camera, aimed along its view.
    camera.getWorldDirection(toward);
    toward.y = Math.min(toward.y, -0.35);
    toward.normalize();
    fill.target.position.copy(camera.position).addScaledVector(toward, 30);
    fill.position.copy(camera.position).addScaledVector(toward, -20);
    fill.position.y += 25;
    fill.target.updateMatrixWorld();
  };

  const placeSun = (x, z) => {
    sun.target.position.set(x, 0, z);
    sun.position.set(x, 0, z).addScaledVector(sunDirection, SUN_DISTANCE);
  };
  // Move it now, too, in case the frame loop has not been changed yet.
  placeSun(sun.target.position.x, sun.target.position.z);
  return {
    background: sky,
    environment: sky,
    sunDirection: sunDirection.clone(),
    placeSun,
    follow,
    fill,
    fogColor: scene.fog?.color,
  };
}

// Wet streets: thawing snow leaves the asphalt damp at night, so it takes a
// soft sheen of the lamps and the warm glow low in the sky (owner photo 4).
// The streets are city.js's mesh; only its roughness and reflection change.
export function wetStreets(scene) {
  const streets = scene.getObjectByName("city-streets");
  const m = streets?.material;
  if (!m?.isMeshStandardMaterial) return;
  // PLAYER-25: a little rougher, so the asphalt also takes more of the lamp
  // and fill light instead of reflecting only the dark sky.
  m.roughness = 0.72;
  m.envMapIntensity = 1.8;
  m.needsUpdate = true;
}

// The radial haze (shading.js installRadialHaze) blends far roofs toward a
// clear-day blue higher up. At night that blue would glow, so it becomes the
// night sky's colour a little above the horizon. Call after the city is
// built, before the first frame compiles the shaders.
export function nightHaze() {
  const C = T.ShaderChunk;
  const [r, g, b] = nightSkyColor(0.3).map((v) => Math.pow(v, 2.2) * NIGHT_SKY_INTENSITY);
  C.fog_fragment = C.fog_fragment.replace(
    "vec3(0.50, 0.62, 0.80)",
    `vec3(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`,
  );
}

// Searchlight fans: soft blue-white beams rising from the roofs round the
// square and sweeping slowly, as in the owner's photos. One additive mesh,
// one draw call, two triangles a beam; each beam is a ribbon turned to face
// the camera about its own axis, widening and fading with height. Not in the
// fog (they are in the sky) and hidden in District view, where they would
// cross the map.
const BEAM_SOURCES = [
  // [x, roof y, z, base yaw (rad, 0 = north/-z), beams]
  [115, 31, 78, -2.6, 5], // government clock tower
  [107, 25, 15, -1.9, 4], // Government House east wing
  [14, 27, 112, 3.0, 4],
  [-60, 27, -95, 0.4, 4],
  [-120, 29, -30, -0.9, 4],
  [-90, 30, -135, 0.1, 4],
];
//
// Each fan stands on a roof: pass the city's buildings and every source is
// tied to the building under it (the one whose footprint holds it, else the
// nearest within 15 m) and starts at that roof's height. A fan goes out on
// the first damage to its building, while it falls and once it is levelled,
// and comes back when the round resets the building.
export function createSkyBeams(scene, { buildings = [], contains, closest } = {}) {
  const supports = BEAM_SOURCES.map(([x, , z]) => {
    let best = null,
      bestD = 15;
    for (const b of buildings) {
      if (contains?.(b, x, z)) return b;
      const d = closest?.(b, x, z)?.distance ?? Infinity;
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  });
  const beams = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  BEAM_SOURCES.forEach(([x, roof, z, yaw, n], source) => {
    const b = supports[source],
      y = b ? (b.top ?? b.h ?? roof) + 0.3 : roof;
    for (let k = 0; k < n; k++)
      beams.push({
        source,
        x,
        y,
        z,
        yaw: yaw + (k - (n - 1) / 2) * 0.3 + (rnd() - 0.5) * 0.16,
        tilt: 0.42 + 0.3 * rnd(), // from vertical, rad
        sweep: 0.18 + 0.2 * rnd(),
        speed: 0.07 + 0.08 * rnd(),
        phase: rnd() * 6.283,
        len: 300 + 120 * rnd(),
      });
  });
  const count = beams.length;
  const corner = new Float32Array(count * 4 * 2),
    origin = new Float32Array(count * 4 * 3),
    shape = new Float32Array(count * 4 * 4),
    motion = new Float32Array(count * 4 * 2),
    sourceOf = new Float32Array(count * 4),
    index = [];
  beams.forEach((bm, i) => {
    for (let v = 0; v < 4; v++) {
      const j = i * 4 + v;
      corner.set([v < 2 ? 0 : 1, v % 2 ? 1 : -1], j * 2);
      origin.set([bm.x, bm.y, bm.z], j * 3);
      shape.set([bm.yaw, bm.tilt, bm.sweep, bm.len], j * 4);
      motion.set([bm.speed, bm.phase], j * 2);
      sourceOf[j] = bm.source;
    }
    const o = i * 4;
    index.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
  });
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(origin, 3));
  geo.setAttribute("corner", new T.Float32BufferAttribute(corner, 2));
  geo.setAttribute("shape", new T.Float32BufferAttribute(shape, 4));
  geo.setAttribute("motion", new T.Float32BufferAttribute(motion, 2));
  geo.setAttribute("source", new T.Float32BufferAttribute(sourceOf, 1));
  geo.setIndex(index);
  geo.boundingSphere = new T.Sphere(new T.Vector3(0, 250, 0), 900);
  const material = new T.ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      strength: { value: 1 },
      // The camera's far plane: beams fade out before it clips them.
      far: { value: 228 },
      tint: { value: new T.Color().setRGB(0.62, 0.78, 1.0) },
      // 1 while the source's building stands whole, 0 once it is hit.
      lit: { value: BEAM_SOURCES.map(() => 1) },
    },
    vertexShader: /* glsl */ `
      attribute vec2 corner;
      attribute vec4 shape;
      attribute vec2 motion;
      attribute float source;
      uniform float lit[${BEAM_SOURCES.length}];
      uniform float time;
      uniform float far;
      varying vec2 vUv;
      varying float vFacing;
      varying float vDepth;
      void main() {
        float yaw = shape.x + shape.z * sin(time * motion.x + motion.y);
        float tilt = shape.y + 0.08 * sin(time * motion.x * 0.7 + motion.y * 1.7);
        vec3 dir = vec3(sin(tilt) * sin(yaw), cos(tilt), -sin(tilt) * cos(yaw));
        float along = corner.x * shape.w;
        vec3 p = position + dir * along;
        vec3 toCam = normalize(cameraPosition - p);
        vec3 side = normalize(cross(dir, toCam));
        float on = 0.0;
        for (int i = 0; i < ${BEAM_SOURCES.length}; i++) if (abs(source - float(i)) < 0.5) on = lit[i];
        // An unlit fan collapses to its root, which sits inside the roof.
        float width = mix(0.45, 11.0, corner.x) * on;
        p = mix(position, p, on);
        p += side * corner.y * width;
        // Seen end-on a ribbon thins to a line: fade it rather than flash.
        vFacing = length(cross(dir, toCam));
        vUv = corner;
        vec4 view = viewMatrix * vec4(p, 1.0);
        vDepth = -view.z;
        // Beams from roofs past the far plane would be clipped away: slide
        // those vertices toward the eye along their own sight line, which
        // leaves them where they are on screen, to just inside the far plane.
        float limit = 0.97 * far;
        if (vDepth > limit) view.xyz *= limit / vDepth;
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 tint;
      uniform float strength;
      uniform float far;
      varying vec2 vUv;
      varying float vFacing;
      varying float vDepth;
      void main() {
        // Clamped: interpolation can step a hair past the ribbon's edge, and
        // pow() of a negative is NaN, which bloom's blur spreads into a block.
        float across = clamp(1.0 - abs(vUv.y), 0.0, 1.0);
        float core = pow(across, 2.2);
        // Bright near the roof, a long soft fall-off into the smoke.
        float fall = pow(clamp(1.0 - vUv.x, 0.0, 1.0), 1.6) * smoothstep(0.0, 0.02, vUv.x);
        float a = core * fall * smoothstep(0.08, 0.5, vFacing) * strength;
        // Distant fans dim gently, like the far city in the smoke.
        a *= 1.0 - 0.6 * smoothstep(0.6 * far, 2.2 * far, vDepth);
        gl_FragColor = vec4(tint * a * 0.42, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    // The ribbon turns to the camera, so either winding can face it.
    side: T.DoubleSide,
    fog: false,
  });
  const mesh = new T.Mesh(geo, material);
  mesh.name = "sky-beams";
  mesh.userData.supports = supports; // dev: which building holds each fan
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  scene.add(mesh);
  return {
    mesh,
    update(time, camera, survey) {
      material.uniforms.time.value = time;
      const lit = material.uniforms.lit.value;
      supports.forEach((b, i) => {
        // A fan with no roof under it (map change) is never drawn.
        lit[i] = !b || b.__damage || b.falling || b.destroyed ? 0 : 1;
      });
      material.uniforms.far.value = camera.far;
      mesh.visible = !survey && camera.position.y < 220;
    },
  };
}
