import * as T from "three";
import {
  BloomEffect,
  Effect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from "postprocessing";
import { N8AOPostPass } from "n8ao";

// Night colour grade (PLAYER-22), applied after tone mapping in the same
// merged pass: indigo in the shadows and the sky, warm gold kept in the lamp
// and garland highlights, full saturation for the festive lights, and a
// gentle S-curve that lifts the toe a little so dark stone and the
// dinosaur's flanks never crush to black.
// About 20 ALU per pixel, no texture reads.
const GRADE = /* glsl */ `
uniform float contrast;
uniform float saturation;
uniform vec3 shadowTint;
uniform vec3 highlightTint;
uniform float lift;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = clamp(inputColor.rgb, 0.0, 1.0);
  // Work in a roughly perceptual space so the curve pivots on mid grey.
  vec3 p = sqrt(c);
  float l = dot(p, vec3(0.2126, 0.7152, 0.0722));
  // Split toning: shadows toward steel blue, highlights toward low sun.
  float shadows = 1.0 - smoothstep(0.0, 0.55, l);
  float highlights = smoothstep(0.5, 1.0, l);
  p += shadowTint * shadows + highlightTint * highlights;
  // PLAYER-25: lift the shadows and midtones (road, stone, the dinosaur's
  // flanks) a little; it fades out well before the lights, so neon and
  // garlands keep their glow and the sky stays night.
  p += lift * (1.0 - p) * (1.0 - smoothstep(0.2, 0.8, p));
  // S-curve around mid grey; keeps black and white where they are.
  p = mix(p, p * p * (3.0 - 2.0 * p), contrast);
  float g = dot(p, vec3(0.2126, 0.7152, 0.0722));
  p = mix(vec3(g), p, saturation);
  p = max(p, 0.0);
  outputColor = vec4(p * p, inputColor.a);
}
`;

class WinterGradeEffect extends Effect {
  constructor({
    contrast = 0.14,
    saturation = 1.04,
    shadowTint = new T.Vector3(-0.01, 0.0, 0.03),
    highlightTint = new T.Vector3(0.018, 0.008, -0.016),
    lift = 0.035,
  } = {}) {
    super("WinterGradeEffect", GRADE, {
      uniforms: new Map([
        ["contrast", new T.Uniform(contrast)],
        ["saturation", new T.Uniform(saturation)],
        ["shadowTint", new T.Uniform(shadowTint)],
        ["highlightTint", new T.Uniform(highlightTint)],
        ["lift", new T.Uniform(lift)],
      ]),
    });
  }
}

// Screen effects for the top quality tier only. This module is loaded on
// demand, so phones that start on a lower tier never download it.
// postprocessing merges the colour effects into one full-screen pass.
// Budget on a mid desktop GPU at 1080p: AO about 1.5 ms (half resolution),
// the merged bloom, tone map, grade and vignette pass about 1 ms, SMAA about
// 0.6 ms.
export function createPost(renderer, scene, camera) {
  const composer = new EffectComposer(renderer, {
    frameBufferType: T.HalfFloatType,
  });
  composer.addPass(new RenderPass(scene, camera));

  // Ambient occlusion: contact shade under the dinosaur, vans, trees and in
  // the arcades, at half resolution to keep it cheap. Snow bounces a lot of
  // light, so the shade is softer than in summer and tinted cold.
  const ao = new N8AOPostPass(scene, camera, 1, 1);
  Object.assign(ao.configuration, {
    aoRadius: 3.0,
    distanceFalloff: 1.0,
    intensity: 1.8,
    halfRes: true,
    depthAwareUpsampling: true,
    gammaCorrection: false,
    color: new T.Color(0x141a24),
    // Q7 (Request 6): no separate transparency renders. They drew every
    // transparent mesh (lights, snow, glass, decals) twice more, about 13 draw
    // calls, for AO behind glass that the snow scene does not show.
    transparencyAware: false,
  });
  ao.setQualityMode("Medium");
  composer.addPass(ao);

  // Only the lights bloom: lamps, garlands, the tree and the beams' roots
  // (emissive well above 1). Lamplit snow at night stays under about 0.8
  // before tone mapping, so the threshold keeps it from glowing.
  const bloom = new BloomEffect({
    luminanceThreshold: 1.35,
    luminanceSmoothing: 0.3,
    intensity: 0.85,
    mipmapBlur: true,
    radius: 0.7,
    levels: 6,
  });
  // PLAYER-22: a rare non-finite pixel from the passes before bloom (seen as
  // a black block during the round's opening camera move once the night
  // threshold let it in) is spread over a whole screen area by the mipmap
  // blur. The bright-pass input is made finite and capped first; same pass,
  // no extra draw call.
  const lum = bloom.luminanceMaterial;
  lum.fragmentShader = lum.fragmentShader.replace(
    "vec4 texel=texture2D(inputBuffer,vUv);",
    "vec4 texel=texture2D(inputBuffer,vUv);" +
      "if(any(isnan(texel))||any(isinf(texel)))texel=vec4(0.0);texel=min(texel,vec4(64.0));",
  );
  lum.needsUpdate = true;
  composer.addPass(
    new EffectPass(
      camera,
      bloom,
      new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }),
      new WinterGradeEffect(),
      new VignetteEffect({ offset: 0.32, darkness: 0.32 }),
    ),
  );
  // Edge smoothing runs last, on the graded image.
  composer.addPass(
    new EffectPass(camera, new SMAAEffect({ preset: SMAAPreset.MEDIUM })),
  );

  let width = 0,
    height = 0;
  return {
    render(dt, w, h) {
      if (w !== width || h !== height) {
        width = w;
        height = h;
        composer.setSize(w, h, false);
      }
      composer.render(dt);
    },
    dispose() {
      composer.dispose();
    },
  };
}
