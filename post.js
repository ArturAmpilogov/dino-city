import * as T from "three";
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from "postprocessing";
import { N8AOPostPass } from "n8ao";

// Screen effects for the top quality tier only. This module is loaded on
// demand, so phones that start on a lower tier never download it.
// postprocessing merges the colour effects into one full-screen pass.
export function createPost(renderer, scene, camera) {
  const composer = new EffectComposer(renderer, {
    frameBufferType: T.HalfFloatType,
  });
  composer.addPass(new RenderPass(scene, camera));

  // Ambient occlusion: contact shade under the dinosaur, vans, trees and in
  // the arcades, at half resolution to keep it cheap.
  const ao = new N8AOPostPass(scene, camera, 1, 1);
  Object.assign(ao.configuration, {
    aoRadius: 3.5,
    distanceFalloff: 1.2,
    intensity: 2.2,
    halfRes: true,
    depthAwareUpsampling: true,
    gammaCorrection: false,
    color: new T.Color(0x1a1612),
  });
  ao.setQualityMode("Medium");
  composer.addPass(ao);

  composer.addPass(
    new EffectPass(
      camera,
      // Only the brightest highlights bloom: sun glints on water and glass.
      new BloomEffect({
        luminanceThreshold: 0.92,
        luminanceSmoothing: 0.12,
        intensity: 0.55,
        mipmapBlur: true,
        radius: 0.7,
      }),
      new VignetteEffect({ offset: 0.32, darkness: 0.42 }),
      new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }),
    ),
  );
  // Edge smoothing runs last, on the tone-mapped image.
  composer.addPass(new EffectPass(camera, new SMAAEffect()));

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
