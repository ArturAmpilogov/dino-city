import * as T from "three";

// A box that only the shadow pass draws: its colour-pass draw range lies past
// the end of the geometry, so three skips the draw call entirely, and the
// shadow pass widens the range to the whole box. Give a detailed mesh
// castShadow = false and add one of these beside it.
const DEPTH_ONLY = new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
const SKIP = 1e9;

class ShadowProxy extends T.Mesh {
  onBeforeRender(renderer, scene, camera, geometry) {
    geometry.setDrawRange(SKIP, 0);
  }
  onBeforeShadow(renderer, object, camera, shadowCamera, geometry) {
    geometry.setDrawRange(0, Infinity);
  }
  onAfterShadow(renderer, object, camera, shadowCamera, geometry) {
    geometry.setDrawRange(SKIP, 0);
  }
}

export function shadowProxy(width, height, depth, x = 0, y = height / 2, z = 0) {
  const geometry = new T.BoxGeometry(width, height, depth);
  geometry.translate(x, y, z);
  geometry.setDrawRange(SKIP, 0);
  const proxy = new ShadowProxy(geometry, DEPTH_ONLY);
  proxy.castShadow = true;
  proxy.receiveShadow = false;
  proxy.name = "shadow-proxy";
  return proxy;
}
