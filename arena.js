import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const scene = new T.Scene(),
  sky = 0xb7b39c;
scene.background = new T.Color(sky);
scene.fog = new T.FogExp2(sky, 0.0037);
const renderer = new T.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
document.querySelector("#scene").append(renderer.domElement);
const camera = new T.OrthographicCamera();
scene.add(new T.HemisphereLight(0xfff1ce, 0xb7aaa1, 2));
const sun = new T.DirectionalLight(0xffdbac, 2.6);
sun.position.set(-45, 80, 40);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, {
  left: -70,
  right: 70,
  top: 70,
  bottom: -70,
  far: 220,
});
sun.shadow.bias = -0.0007;
scene.add(sun);
const box = new T.BoxGeometry(1, 1, 1),
  egg = new T.IcosahedronGeometry(1, 1);
const materials = new Map();
function mesh(parent, geo, color, x, y, z, sx, sy, sz) {
  if (!materials.has(color))
    materials.set(
      color,
      new T.MeshStandardMaterial({ color, flatShading: true, roughness: 1 }),
    );
  const m = new T.Mesh(geo, materials.get(color));
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
}
const block = (p, c, x, y, z, w, h, d) => mesh(p, box, c, x, y, z, w, h, d);
const oval = (p, c, x, y, z, w, h, d) => mesh(p, egg, c, x, y, z, w, h, d);
const group = (parent) => {
  const g = new T.Group();
  parent.add(g);
  return g;
};
// Bake static geometry in local space so each building stays independently removable.
function bake(p) {
  p.updateWorldMatrix(true, true);
  const inv = p.matrixWorld.clone().invert(),
    pieces = [];
  p.traverse((m) => {
    if (!m.isMesh) return;
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    g.deleteAttribute("uv");
    g.applyMatrix4(new T.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3)
      m.material.color.toArray(colors, i);
    g.setAttribute("color", new T.BufferAttribute(colors, 3));
    pieces.push(g);
  });
  const m = new T.Mesh(
    mergeGeometries(pieces),
    new T.MeshStandardMaterial({ vertexColors: true, flatShading: true }),
  );
  m.castShadow = m.receiveShadow = true;
  p.clear();
  p.add(m);
  pieces.forEach((g) => g.dispose());
  return p;
}
const ground = group(scene);
block(ground, 0x878477, 0, -0.6, 0, 330, 1, 330);
const cylinder = (p, c, x, y, z, r, h, n = 48) =>
  mesh(p, new T.CylinderGeometry(1, 1, 1, n), c, x, y, z, r, h, r);
cylinder(ground, 0x535a56, 0, -0.11, 0, 49, 0.3, 8).rotation.y = Math.PI / 8;
cylinder(ground, 0xc49579, 0, 0.06, 0, 14, 0.15);
cylinder(ground, 0xe1c2a2, 0, 0.16, 0, 11, 0.2);
cylinder(ground, 0x56aaab, 0, 0.29, 0, 10, 0.16);
for (let i = 0; i < 18; i++) {
  const a = (i * Math.PI) / 9;
  block(
    ground,
    0xe7d8ba,
    19 * Math.sin(a),
    0.07,
    19 * Math.cos(a),
    0.32,
    0.08,
    2.2,
  ).rotation.y = a + Math.PI / 2;
}
for (let i = 0; i < 9; i++) {
  const a = i * 2.399;
  oval(
    ground,
    0xa6e3d9,
    Math.cos(a) * 4,
    0.75,
    Math.sin(a) * 4,
    0.28,
    1.5,
    0.28,
  );
}
export const buildings = [];
function building(x, z, w, d, h, angle, landmark = false, outer = false) {
  const p = group(scene);
  p.position.set(x, 0, z);
  p.rotation.y = angle;
  const stone = landmark ? 0xc88971 : 0xc89580,
    trim = 0xe7b497;
  block(p, stone, 0, h / 2, 0, w, h, d);
  block(p, trim, 0, 0.45, 0, w + 0.6, 0.9, d + 0.6);
  block(p, trim, 0, h - 0.3, 0, w + 0.7, 0.5, d + 0.7);
  block(p, 0x877872, 0, h + 0.12, 0, w * 0.95, 0.35, d * 0.94);
  for (const side of [-1, 1])
    for (let i = 1; i <= Math.floor(w / 2.1); i++) {
      const xx = -w / 2 + (i * w) / (Math.floor(w / 2.1) + 1),
        zz = side * (d / 2 + 0.07);
      block(p, 0x514f4b, xx, 1.4, zz, 1.1, 2, 0.16);
      if (!outer) oval(p, 0x514f4b, xx, 2.4, zz, 0.56, 0.6, 0.1);
      block(p, 0x696360, xx, h - 1.65, zz, 0.85, 1.2, 0.16);
    }
  if (landmark) {
    block(p, stone, 0, h + 2.5, 0, 4.8, 5, 4.8);
    block(p, trim, 0, h + 5, 0, 5.2, 0.6, 5.2);
    for (const side of [-1, 1]) {
      oval(p, 0xf9d8a0, 0, h + 3, side * 2.44, 1.25, 1.25, 0.12);
      block(p, 0x483c35, 0, h + 3.35, side * 2.58, 0.12, 0.7, 0.1);
      block(p, 0x483c35, 0.28, h + 3, side * 2.58, 0.6, 0.12, 0.1);
    }
    mesh(
      p,
      new T.ConeGeometry(1, 1, 4),
      0x6b7267,
      0,
      h + 6.4,
      0,
      3.7,
      2.5,
      3.7,
    ).rotation.y = Math.PI / 4;
  }
  bake(p);
  if (!outer) buildings.push({ p, x, z, w, d, angle });
}
for (let i = 0; i < 12; i++) {
  const a = (i * Math.PI) / 6;
  building(
    31 * Math.sin(a),
    31 * Math.cos(a),
    i % 3 === 0 ? 13 : 9,
    6,
    4.8 + (i % 3) * 0.9,
    a,
    i === 7,
  );
}
for (let i = 0; i < 42; i++) {
  const a = i * 2.399,
    r = 58 + (i % 4) * 10;
  building(
    r * Math.sin(a),
    r * Math.cos(a),
    9 + (i % 6),
    7,
    4 + (i % 7),
    a,
    false,
    true,
  );
}
// The wire mesh and collision planes use the same eight corner positions.
export const corners = Array.from({ length: 8 }, (_, i) => {
  const a = ((i + 0.5) * Math.PI) / 4;
  return [45 * Math.sin(a), 45 * Math.cos(a)];
});
const lines = [];
for (let i = 0; i < 8; i++) {
  const [x, z] = corners[i],
    [u, v] = corners[(i + 1) % 8],
    dx = u - x,
    dz = v - z,
    len = Math.hypot(dx, dz);
  const point = (s, h) => [x + (dx * s) / len, h, z + (dz * s) / len];
  for (let s = -4; s < len; s += 1.3)
    for (const flip of [false, true]) {
      const l = Math.max(0, s),
        r = Math.min(len, s + 4);
      if (r <= l) continue;
      lines.push(
        ...point(l, flip ? 4 - l + s : l - s),
        ...point(r, flip ? 4 - r + s : r - s),
      );
    }
  for (let j = 0; j < 6; j++) {
    const [px, , pz] = point((j * len) / 6, 0);
    block(ground, 0x38443e, px, 2, pz, 0.25, 4.4, 0.25);
  }
  lines.push(...point(0, 4), ...point(len, 4));
}
const wire = new T.BufferGeometry();
wire.setAttribute("position", new T.Float32BufferAttribute(lines, 3));
scene.add(
  new T.LineSegments(
    wire,
    new T.LineBasicMaterial({
      color: 0x34473f,
      transparent: true,
      opacity: 0.54,
    }),
  ),
);
for (let i = 0; i < 56; i++) {
  const a = i * 2.399,
    r = i % 2 ? 39 : 51;
  const x = r * Math.sin(a),
    z = r * Math.cos(a);
  block(ground, 0x695846, x, 1, z, 0.5, 2, 0.5);
  oval(ground, i % 3 ? 0x718657 : 0x90a16b, x, 3, z, 1.7, 2.2, 1.7);
}
function van(color, vet) {
  const p = group(scene);
  block(p, color, 0, 1.05, 0, 2.2, 1.7, 4.3);
  block(p, 0x334c50, 0, 1.5, 1.95, 1.85, 0.8, 0.47);
  for (const s of [-1, 1]) {
    block(p, 0x476067, s * 1.11, 1.5, 0, 0.1, 0.64, 2.65);
    for (const z of [-1.25, 1.25])
      oval(p, 0x303430, s * 1.09, 0.5, z, 0.34, 0.48, 0.49);
  }
  if (vet) {
    block(p, 0xc64739, 0, 1.94, -0.4, 0.4, 0.09, 1.25);
    block(p, 0xc64739, 0, 1.95, -0.4, 1.24, 0.1, 0.4);
  }
  return bake(p);
}
for (let i = 0; i < 2; i++) {
  const p = van(0xf6b63b, false);
  p.position.set(8 + i * 2.1, 0, 8 - i * 0.8);
  p.rotation.y = i - 0.4;
  p.scale.y = 0.43;
}
bake(ground);
export const vans = Array.from({ length: 3 }, () => van(0xe2e8d7, true));
export const dino = group(scene);
const green = 0x536e43,
  light = 0x829454;
oval(dino, green, 0, 4.1, 0, 2.25, 2.55, 3.7);
oval(dino, light, 0, 4.7, 1.7, 1.65, 2.4, 1.85);
oval(dino, green, 0, 6.6, 2.4, 1.55, 2.25, 1.4);
oval(dino, green, 0, 8, 3.55, 1.65, 1.38, 2);
oval(dino, green, 0, 7.9, 4.85, 1.41, 0.83, 1.55);
oval(dino, 0x593c35, 0, 7.19, 4.9, 1.05, 0.25, 1.15);
oval(dino, light, 0, 6.97, 4.65, 1.15, 0.32, 1.42);
for (const s of [-1, 1]) {
  oval(dino, 0xffd458, s * 1.36, 8.48, 3.94, 0.22, 0.32, 0.36);
  oval(dino, 0x191f17, s * 1.53, 8.48, 4, 0.09, 0.21, 0.16);
  for (let i = 0; i < 4; i++)
    mesh(
      dino,
      new T.ConeGeometry(0.14, 0.38, 4),
      0xffe7c2,
      s * 0.86,
      7.34,
      4.2 + i * 0.39,
      1,
      1,
      1,
    ).rotation.z = Math.PI;
  oval(dino, green, s * 1.55, 2.9, -0.8, 1.14, 1.95, 1.43);
  oval(dino, light, s * 1.5, 1.24, -0.8, 0.64, 1.28, 0.72);
  oval(dino, green, s * 1.5, 0.44, -0.15, 0.84, 0.44, 1.4);
  oval(dino, light, s * 1.55, 4.6, 2.25, 0.44, 0.55, 1.15);
}
for (let i = 0; i < 8; i++) {
  let t = 1 - i / 9;
  oval(
    dino,
    green,
    i * i * 0.04,
    3.8 - i * 0.19,
    -2 - i * 0.83,
    1.42 * t,
    1.45 * t,
    1.85 * t + 0.5,
  );
}
for (let i = 0; i < 6; i++)
  mesh(
    dino,
    new T.ConeGeometry(1, 1, 4),
    0x354c35,
    0,
    6.6 - i * 0.36,
    1.1 - i * 0.9,
    0.52,
    0.91,
    0.53,
  );
bake(dino);
dino.scale.setScalar(1.45);
export function render(focus, time, acting) {
  const host = renderer.domElement.parentElement,
    w = host.clientWidth,
    h = host.clientHeight;
  if (
    renderer.domElement.width !== Math.floor(w * renderer.getPixelRatio()) ||
    renderer.domElement.height !== Math.floor(h * renderer.getPixelRatio())
  )
    renderer.setSize(w, h, false);
  const aspect = w / h,
    span = focus ? Math.max(51, 60 / aspect) : Math.max(86, 112 / aspect);
  camera.left = (-span * aspect) / 2;
  camera.right = -camera.left;
  camera.top = span / 2;
  camera.bottom = -span / 2;
  camera.near = 0.1;
  camera.far = 410;
  camera.updateProjectionMatrix();
  const x = focus ? focus.x * 0.66 : 0,
    z = focus ? focus.z * 0.66 : 0;
  camera.position.set(x + 69, 81, z + 83);
  camera.lookAt(x, 1, z);
  dino.position.y = acting
    ? Math.abs(Math.sin(time * 15)) * 0.55
    : 0.09 * Math.sin(time * 2);
  renderer.render(scene, camera);
}
