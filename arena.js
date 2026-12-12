import { plantStreetTrees } from "./street-trees.js";
import { makeVeterinaryVan } from "./veterinary-van.js";
import { createDemolition } from "./demolition.js";
import { makeTyrannosaur } from "./dinosaur.js";
import { buildCity, PLAY_RADIUS } from "./city.js";
import mapData from "./map-data.json";
import { furnishStreets } from "./street-furniture.js";
import { parkCars } from "./parked-cars.js";
import { blocksSight, contains, near, prepare } from "./footprint.js";
import { createEffects } from "./effects.js";
import * as T from "three";

const scene = new T.Scene(),
  sky = 0xbbc4be;
scene.background = new T.Color(sky);
// Street views fade out just past the playable circle, so nothing beyond it is drawn.
const STREET_FOG = [105, 250],
  STREET_FAR = 265;
scene.fog = new T.Fog(0xd3ccbd, ...STREET_FOG);
const touchDevice = matchMedia("(pointer: coarse)").matches;
const renderer = new T.WebGLRenderer({
  antialias: true,
  powerPreference: "high-performance",
});
// Filmic tone mapping keeps sunlit stone from clipping and gives shadows depth.
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = touchDevice ? T.PCFShadowMap : T.PCFSoftShadowMap;
document.querySelector("#scene").append(renderer.domElement);
const camera = new T.PerspectiveCamera(47, 1, 0.35, 1000);
const loader = new T.TextureLoader();
function surface(name) {
  const map = loader.load("/materials/" + name + ".jpg");
  map.colorSpace = T.SRGBColorSpace;
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  return map;
}
let skyTexture = null;
loader.load("/materials/sky.jpg", (texture) => {
  texture.colorSpace = T.SRGBColorSpace;
  texture.mapping = T.EquirectangularReflectionMapping;
  skyTexture = texture;
  scene.background = texture;
  scene.environment = texture;
  scene.environmentIntensity = 0.7;
  // Haze takes the colour of the sky just above the horizon, so the fogged
  // city meets the sky without a seam.
  const probe = document.createElement("canvas");
  probe.width = 64;
  probe.height = 1;
  const c = probe.getContext("2d");
  const image = texture.image;
  c.drawImage(image, 0, image.height * 0.47, image.width, 2, 0, 0, 64, 1);
  const row = c.getImageData(0, 0, 64, 1).data;
  let r = 0,
    g = 0,
    b = 0;
  for (let i = 0; i < row.length; i += 4) {
    r += row[i];
    g += row[i + 1];
    b += row[i + 2];
  }
  scene.fog.color.setRGB(r / 64 / 255, g / 64 / 255, b / 64 / 255, T.SRGBColorSpace);
});
const stoneMaterial = new T.MeshStandardMaterial({
  color: 0xd9a696,
  map: surface("stone"),
  roughness: 0.86,
});
const asphalt = surface("asphalt"),
  paving = surface("paving");
// Sky fill from above, warm bounce from the tuff paving below; the sun does
// the modelling, so facades read in light and shade.
scene.add(new T.HemisphereLight(0xe4ecf5, 0xa08a74, 0.85));
const sun = new T.DirectionalLight(0xfff0dc, 3.1);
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
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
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
// Keep one draw per destructible component and retain the source vertex indices.
const bakedMaterial = new T.MeshStandardMaterial({
  vertexColors: true,
  flatShading: true,
});
function bake(p, cast = false) {
  p.updateWorldMatrix(true, true);
  const inverse = p.matrixWorld.clone().invert(),
    transform = new T.Matrix4(),
    normalMatrix = new T.Matrix3(),
    v = new T.Vector3();
  const meshes = [];
  let vertexCount = 0,
    indexCount = 0;
  p.traverse((m) => {
    if (!m.isMesh) return;
    meshes.push(m);
    const count = m.geometry.attributes.position.count;
    vertexCount += count;
    indexCount += m.geometry.index?.count ?? count;
  });
  const positions = new Float32Array(vertexCount * 3),
    normals = new Float32Array(vertexCount * 3),
    colors = new Float32Array(vertexCount * 3);
  const indices =
    vertexCount > 65535
      ? new Uint32Array(indexCount)
      : new Uint16Array(indexCount);
  let base = 0,
    cursor = 0;
  for (const mesh of meshes) {
    const { position, normal } = mesh.geometry.attributes,
      index = mesh.geometry.index;
    transform.multiplyMatrices(inverse, mesh.matrixWorld);
    normalMatrix.getNormalMatrix(transform);
    for (let i = 0; i < position.count; i++) {
      const offset = (base + i) * 3;
      v.fromBufferAttribute(position, i)
        .applyMatrix4(transform)
        .toArray(positions, offset);
      v.fromBufferAttribute(normal, i)
        .applyNormalMatrix(normalMatrix)
        .toArray(normals, offset);
      mesh.material.color.toArray(colors, offset);
    }
    const count = index?.count ?? position.count;
    for (let i = 0; i < count; i++)
      indices[cursor++] = base + (index ? index.getX(i) : i);
    base += position.count;
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new T.BufferAttribute(normals, 3));
  geometry.setAttribute("color", new T.BufferAttribute(colors, 3));
  geometry.setIndex(new T.BufferAttribute(indices, 1));
  const merged = new T.Mesh(geometry, bakedMaterial);
  merged.castShadow = cast;
  merged.receiveShadow = true;
  p.clear();
  p.add(merged);
  return p;
}
const cylinder = (p, c, x, y, z, r, h, n = 32) =>
  mesh(p, new T.CylinderGeometry(1, 1, 1, n), c, x, y, z, r, h, r);
const city = buildCity(scene, {
  asphalt,
  paving,
  anisotropy: Math.min(4, renderer.capabilities.getMaxAnisotropy()),
});
furnishStreets(scene, mapData, { reach: PLAY_RADIUS + 20 });
// Parked cars fill the ring round the oval and the kerbs, as in photos of the
// square. They keep off buildings, basins, the stone oval and the spot where
// the dinosaur starts.
const ovalAxis = new T.Vector2(0.7, 0.71).normalize();
function onOval(x, z, r) {
  const dx = x + 5.5,
    dz = z - 7.3,
    along = Math.abs(dx * ovalAxis.x + dz * ovalAxis.y),
    side = dx * ovalAxis.y - dz * ovalAxis.x;
  return Math.hypot(Math.max(0, along - 38), side) < 19 + r + 0.6;
}
const parked = parkCars(scene, mapData, {
  reach: PLAY_RADIUS - 5,
  blocked: (x, z, r) =>
    onOval(x, z, r) ||
    Math.hypot(x - 10, z - 10) < 16 ||
    city.all.some((b) => near(b, x, z, r + 0.4)) ||
    city.fixed.some((b) => near(b, x, z, r + 0.6)),
});
export const buildings = city.buildings,
  fixed = city.fixed;
export { PLAY_RADIUS };
// Trees stand where the map has them, thinned so phones keep their frame rate.
const treeSites = [];
for (let i = 0; i < city.trees.length; i += 2) {
  const x = city.trees[i],
    z = city.trees[i + 1];
  if (
    Math.hypot(x - 10, z - 10) < 14 ||
    treeSites.some((t) => Math.hypot(t[0] - x, t[2] - z) < 9) ||
    city.all.some((b) => contains(b, x, z))
  )
    continue;
  treeSites.push([x, 0, z, 0.9 + 0.25 * Math.abs(Math.sin(i * 12.9898))]);
}
const crowns = plantStreetTrees(scene, treeSites);
// Subdivisions give the metal and glazing matching crease lines at impact.
const panelBox = new T.BoxGeometry(1, 1, 1, 8, 3, 16);
const roofRib = new T.BoxGeometry(1, 1, 1, 1, 1, 16);
function prepareRoofDent(bus, side, sill = 1.04) {
  const body = bus.children[0],
    geometry = body.geometry;
  const dent = geometry.clone(),
    points = dent.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i),
      y = points.getY(i),
      z = points.getZ(i);
    const height = Math.max(0, y - sill);
    if (!height) continue;
    const longitudinal = z + 0.34 - 0.18 * side * x;
    const contact = Math.exp(
      -0.53 * longitudinal ** 4 - 0.15 * (x - side * 0.24) ** 2,
    );
    const fold = Math.sin(10 * longitudinal + 0.8 * x) * contact;
    points.setXYZ(
      i,
      x + Math.sign(x) * height * contact * (0.17 + 0.055 * fold),
      y - height * (0.12 + 0.82 * contact) + height * fold * 0.055,
      z + height * contact * (0.1 * Math.sign(longitudinal) + 0.055 * fold),
    );
  }
  dent.computeVertexNormals();
  geometry.morphAttributes.position = [points];
  geometry.morphAttributes.normal = [dent.attributes.normal];
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  body.updateMorphTargets();
}
const minibusPaint = new T.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.56,
  metalness: 0.12,
});
const minibusGlass = new T.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.14,
  metalness: 0.2,
  transparent: true,
  opacity: 0.29,
  depthWrite: false,
});
// Remove complete grid cells so the opening has a continuous edge under its gasket.
function cutWindowCells(geo, inside) {
  const points = geo.attributes.position,
    index = geo.index;
  const solid = [];
  for (let i = 0; i < index.count; i += 6) {
    const a = index.getX(i),
      b = index.getX(i + 5);
    // PlaneGeometry and BoxGeometry share the diagonal between indices 1 and 2.
    const lo = index.getX(i + 1),
      hi = index.getX(i + 2);
    if (
      inside(
        (points.getX(lo) + points.getX(hi)) / 2,
        (points.getY(lo) + points.getY(hi)) / 2,
        (points.getZ(lo) + points.getZ(hi)) / 2,
      )
    )
      continue;
    solid.push(a, lo, hi, index.getX(i + 3), index.getX(i + 4), b);
  }
  geo.setIndex(solid);
}
function passengerMinibus() {
  const p = group(scene),
    paint = 0xecad32,
    glass = 0x455f68,
    rubber = 0x303534;
  const skin = new T.BoxGeometry(2.12, 1.72, 4.65, 12, 8, 44);
  const points = skin.attributes.position,
    v = new T.Vector3(),
    core = new T.Vector3();
  // Form the shell from a rounded section, then rake the cab and cut both arches.
  const rake = (y) => 0.61 * T.MathUtils.smoothstep(y, 1.12, 2.18);
  for (let i = 0; i < points.count; i++) {
    v.fromBufferAttribute(points, i);
    core.set(
      T.MathUtils.clamp(v.x, -0.87, 0.87),
      T.MathUtils.clamp(v.y, -0.67, 0.67),
      T.MathUtils.clamp(v.z, -2.135, 2.135),
    );
    v.sub(core).normalize().multiplyScalar(0.19).add(core);
    v.y += 1.33;
    const dist = Math.min(Math.abs(v.z - 1.41), Math.abs(v.z + 1.4));
    const arch = dist < 0.55 ? Math.sqrt(0.55 * 0.55 - dist * dist) : 0;
    v.y += arch * (1 - T.MathUtils.smoothstep(v.y, 0.47, 1.3));
    v.z -= rake(v.y) * T.MathUtils.smoothstep(v.z, 1.23, 2.135);
    points.setXYZ(i, v.x, v.y, v.z);
  }
  const windows = [-1.71, -0.85, 0.01, 0.87];
  cutWindowCells(skin, (x, y, z) => {
    if (Math.abs(x) > 0.99 && Math.abs(y - 1.68) < 0.33)
      return windows.some((center) => Math.abs(z - center) < 0.364);
    return z > 1.62 && Math.abs(x) < 0.86 && Math.abs(y - 1.66) < 0.39;
  });
  skin.computeVertexNormals();
  mesh(p, skin, paint, 0, 0, 0, 1, 1, 1);
  function pane(w, h, r, depth) {
    const grid = new T.PlaneGeometry(w, h, 12, 8);
    const pos = grid.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i);
      const cx = T.MathUtils.clamp(x, -w / 2 + r, w / 2 - r);
      const cy = T.MathUtils.clamp(y, -h / 2 + r, h / 2 - r);
      const length = Math.hypot(x - cx, y - cy);
      const scale = length > r ? r / length : 1;
      pos.setXYZ(i, cx + (x - cx) * scale, cy + (y - cy) * scale, depth);
    }
    return grid;
  }
  const windowTrim = pane(0.79, 0.71, 0.081, 0.031),
    sideGlass = pane(0.734, 0.653, 0.063, 0.024);
  cutWindowCells(
    windowTrim,
    (x, y) => Math.abs(x) < 0.34 && Math.abs(y) < 0.31,
  );
  block(p, 0x4f4b42, 0, 0.86, -0.02, 1.99, 0.14, 4.2);
  block(p, 0x49463e, 0, 1.44, -2.18, 1.94, 0.99, 0.07);
  mesh(p, panelBox, 0x575449, 0, 2.105, -0.23, 1.87, 0.06, 3.77);
  block(p, 0x3b4240, 0, 1.2, 1.66, 1.88, 0.13, 0.56);
  const steering = new T.TorusGeometry(0.17, 0.023, 4, 12);
  mesh(p, steering, 0x333735, -0.54, 1.39, 1.44, 1, 1, 1).rotation.x = -0.48;
  for (const a of [-1.05, 1.05, Math.PI]) {
    block(
      p,
      rubber,
      -0.54 + 0.08 * Math.sin(a),
      1.39 + 0.08 * Math.cos(a),
      1.443,
      0.023,
      0.165,
      0.025,
    ).rotation.z = -a;
  }
  for (const z of [-1.64, -0.78, 0.08, 0.98]) {
    for (const x of [-0.53, 0.53]) {
      block(p, 0x506466, x, 1.03, z, 0.55, 0.14, 0.48);
      block(p, 0x425455, x, 1.32, z - 0.21, 0.55, 0.53, 0.09).rotation.x =
        -0.11;
      oval(p, 0x384949, x, 1.64, z - 0.24, 0.188, 0.118, 0.068);
    }
  }
  for (const side of [-1, 1]) {
    for (const z of windows) {
      for (const [g, c, x] of [
        [windowTrim, rubber, 1.054],
        [sideGlass, glass, 1.082],
      ]) {
        mesh(p, g, c, side * x, 1.68, z, 1, 1, 1).rotation.y =
          (side * Math.PI) / 2;
      }
      block(p, 0x989e93, side * 1.112, 1.81, z, 0.012, 0.025, 0.7);
    }
    for (const z of [-1.4, 1.41]) {
      const tire = new T.LatheGeometry(
        [
          [0.23, -0.13],
          [0.4, -0.136],
          [0.47, -0.11],
          [0.5, -0.055],
          [0.5, 0.055],
          [0.47, 0.11],
          [0.4, 0.136],
          [0.23, 0.13],
        ].map(([r, y]) => new T.Vector2(r, y)),
        14,
      );
      mesh(p, tire, 0x272827, side * 0.992, 0.51, z, 1, 1, 1).rotation.z =
        Math.PI / 2;
      cylinder(
        p,
        0x747775,
        side * 1.126,
        0.51,
        z,
        0.285,
        0.032,
        14,
      ).rotation.z = Math.PI / 2;
      cylinder(
        p,
        0xb5b4a7,
        side * 1.149,
        0.51,
        z,
        0.132,
        0.052,
        10,
      ).rotation.z = Math.PI / 2;
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        cylinder(
          p,
          rubber,
          side * 1.146,
          0.51 + Math.sin(a) * 0.212,
          z + Math.cos(a) * 0.212,
          0.042,
          0.016,
          5,
        ).rotation.z = Math.PI / 2;
      }
    }
    block(p, 0x674f31, side * 1.066, 1.185, -0.17, 0.025, 0.055, 3.91);
    block(p, rubber, side * 1.071, 0.81, 0.44, 0.029, 0.62, 0.018);
    block(p, rubber, side * 1.085, 1.23, 0.63, 0.032, 0.055, 0.18);
    block(p, rubber, side * 1.125, 1.52, 1.5, 0.16, 0.052, 0.061);
    oval(p, rubber, side * 1.219, 1.58, 1.5, 0.083, 0.14, 0.093);
    block(p, 0xffe6b7, side * 0.77, 1.104, 2.322, 0.37, 0.16, 0.07);
    block(p, 0xa6382c, side * 0.89, 1.04, -2.309, 0.15, 0.4, 0.07);
  }
  // Follow the shell rake with a tessellated windscreen so the glass stays seated.
  for (const [w, h, c, z] of [
    [1.86, 0.83, rubber, 2.338],
    [1.78, 0.76, glass, 2.354],
  ]) {
    const screen = new T.PlaneGeometry(w, h, 12, 12),
      pts = screen.attributes.position;
    for (let i = 0; i < pts.count; i++) {
      const y = pts.getY(i) + 1.66;
      pts.setXYZ(i, pts.getX(i), y, z - rake(y));
    }
    if (c === rubber)
      cutWindowCells(
        screen,
        (x, y) => Math.abs(x) < 0.81 && Math.abs(y - 1.66) < 0.32,
      );
    screen.computeVertexNormals();
    mesh(p, screen, c, 0, 0, 0, 1, 1, 1);
  }
  block(p, rubber, 0, 0.735, 2.309, 2.03, 0.18, 0.1);
  block(p, rubber, 0, 1.05, 2.327, 0.88, 0.2, 0.042);
  for (const y of [0.992, 1.052, 1.112])
    block(p, 0x979889, 0, y, 2.354, 0.79, 0.019, 0.023);
  block(p, 0xefe6c7, 0, 0.845, 2.338, 0.44, 0.111, 0.038);
  for (const x of [-0.65, -0.33, 0, 0.33, 0.65])
    mesh(p, roofRib, 0xe8ab43, x, 2.201, -0.33, 0.029, 0.03, 3.36);
  // Keep the dent indexed across material groups so glazing follows the same crease.
  const panels = p.children.slice();
  const glassParts = panels.filter((m) => m.material === materials.get(glass));
  for (const m of glassParts) {
    p.remove(m);
    p.add(m);
  }
  const glassIndices = glassParts.reduce(
    (sum, m) =>
      sum + (m.geometry.index?.count ?? m.geometry.attributes.position.count),
    0,
  );
  bake(p, true);
  const body = p.children[0],
    geometry = body.geometry;
  const split = geometry.index.count - glassIndices;
  geometry.addGroup(0, split, 0);
  geometry.addGroup(split, glassIndices, 1);
  body.material = [minibusPaint, minibusGlass];
  return p;
}
function taxi(side) {
  const p = group(scene),
    paint = 0xedb243;
  block(p, paint, 0, 0.65, 0, 1.9, 0.7, 4.05);
  mesh(p, panelBox, 0x334b54, 0, 1.17, -0.17, 1.63, 0.74, 1.96);
  mesh(p, panelBox, paint, 0, 1.57, -0.21, 1.63, 0.14, 1.77);
  block(p, 0xf5e7a4, 0, 1.77, -0.08, 0.69, 0.26, 0.27);
  for (const side of [-1, 1]) {
    block(p, paint, side * 0.823, 1.22, -0.18, 0.043, 0.63, 0.09);
    for (let i = 0; i < 7; i++)
      block(
        p,
        i % 2 ? 0xd49b36 : 0x313533,
        side * 0.953,
        0.84,
        -0.91 + i * 0.29,
        0.028,
        0.13,
        0.29,
      );
    block(p, 0xffe3a6, side * 0.64, 0.72, 2.04, 0.37, 0.18, 0.06);
    block(p, 0x9f4038, side * 0.68, 0.73, -2.04, 0.32, 0.18, 0.06);
    for (const z of [-1.3, 1.31]) {
      cylinder(p, 0x262b2b, side * 0.91, 0.4, z, 0.38, 0.18, 16).rotation.z =
        Math.PI / 2;
      cylinder(p, 0xadb1a8, side * 0.94, 0.4, z, 0.23, 0.17, 16).rotation.z =
        Math.PI / 2;
    }
  }
  bake(p, true);
  prepareRoofDent(p, side, 0.78);
  return p;
}
function scooter() {
  const p = group(scene);
  block(p, 0x45ae96, 0, 0.32, 0, 0.45, 0.14, 1.46);
  block(p, 0x2c4144, 0, 0.404, 0, 0.36, 0.03, 1.17);
  for (const z of [-0.8, 0.8]) {
    cylinder(p, 0x282f31, 0, 0.23, z, 0.23, 0.13, 16).rotation.z = Math.PI / 2;
    cylinder(p, 0xaaa899, 0, 0.23, z, 0.105, 0.146, 16).rotation.z =
      Math.PI / 2;
  }
  bake(p);
  const handle = group(p);
  cylinder(handle, 0x45ae96, 0, 0.56, 0, 0.095, 1.12, 12);
  cylinder(handle, 0x455457, 0, 1.36, 0, 0.064, 0.55, 12);
  block(handle, 0x313737, 0, 1.66, 0, 0.89, 0.12, 0.14);
  block(handle, 0xe8dbb6, 0, 1.57, 0.1, 0.16, 0.13, 0.1);
  bake(handle, true);
  handle.position.set(0, 0.29, 0.7);
  return p;
}
const propPairs = new Map();
let activeProp;
function openingProps(choice) {
  const type = choice === "taxi" || choice === "scooter" ? choice : "minibus";
  if (type !== activeProp) {
    if (activeProp)
      propPairs.get(activeProp).forEach((p) => (p.visible = false));
    if (!propPairs.has(type)) {
      const pair = [-1, 1].map((side) => {
        let prop;
        if (type === "taxi") prop = taxi(side);
        else if (type === "scooter") prop = scooter();
        else {
          prop = passengerMinibus();
          prepareRoofDent(prop, side);
          const body = prop.children[0],
            source = body.geometry,
            windowGroup = source.groups[1];
          const glassGeometry = new T.BufferGeometry();
          for (const [key, value] of Object.entries(source.attributes))
            glassGeometry.setAttribute(key, value);
          glassGeometry.setIndex(source.index);
          glassGeometry.morphAttributes = source.morphAttributes;
          glassGeometry.setDrawRange(windowGroup.start, windowGroup.count);
          source.setDrawRange(0, windowGroup.start);
          source.clearGroups();
          body.material = minibusPaint;
          const windows = new T.Mesh(glassGeometry, minibusGlass);
          windows.morphTargetInfluences = body.morphTargetInfluences;
          prop.add(windows);
        }
        const angle = -0.95,
          lx = side * 1.47 * 1.55,
          lz = -0.65 * 1.55;
        prop.position.set(
          10 + lx * Math.cos(angle) + lz * Math.sin(angle),
          0,
          10 - lx * Math.sin(angle) + lz * Math.cos(angle),
        );
        prop.rotation.y = angle + 0.28;
        return prop;
      });
      propPairs.set(type, pair);
    }
    propPairs.get(type).forEach((p) => (p.visible = true));
    activeProp = type;
  }
  return propPairs.get(type);
}
const rescueVan = makeVeterinaryVan();
export const vans = [rescueVan, rescueVan.clone(), rescueVan.clone()];
scene.add(...vans);
export const dino = makeTyrannosaur();
scene.add(dino);
const effects = createEffects(scene);
dino.userData.onFootfall = (x, z, amount) => effects.step(x, z, 0.8 + 0.5 * amount);
export const STOMP_RADIUS = 8.5,
  STOMP_TIME = 0.32,
  DART_TIME = 0.27;
const ripple = new T.Mesh(
  new T.RingGeometry(0.92, 1, 48),
  new T.MeshBasicMaterial({
    color: 0xffde79,
    transparent: true,
    depthWrite: false,
  }),
);
ripple.rotation.x = -Math.PI / 2;
scene.add(ripple);
const dartGeometry = new T.ConeGeometry(0.28, 2.4, 5);
dartGeometry.rotateX(Math.PI / 2);
const dartMaterial = new T.MeshBasicMaterial({ color: 0xeaff91 });
const darts = vans.map(() => {
  const dart = new T.Mesh(dartGeometry, dartMaterial);
  scene.add(dart);
  return dart;
});

// Read effect lifetimes from the host snapshot. Repeated snapshots are idempotent.
let lastStomp = 0,
  wasActive = false;
const lastDarts = [0, 0, 0];
export function showCombatEffects(active, dinosaur, crews) {
  // Snapshots repeat, so fire one-off effects on the rising edge of a flash.
  if (active && !wasActive) parked.reset();
  wasActive = active;
  if (active && dinosaur.impact && dinosaur.flash > lastStomp + 0.01) {
    effects.stomp(dinosaur.impact.x, dinosaur.impact.z);
    parked.crush(dinosaur.impact.x, dinosaur.impact.z, 4);
    effects.shake(0.45);
  }
  lastStomp = active ? dinosaur.flash : 0;
  for (let i = 0; i < lastDarts.length; i++) {
    const crew = crews[i],
      flash = active && crew && !crew.absent && crew.shot ? crew.flash : 0;
    // The dart lands as its flight ends.
    if (lastDarts[i] > 0.04 && flash <= 0.04 && crew?.shot)
      effects.dart(crew.shot.targetX, 5, crew.shot.targetZ);
    lastDarts[i] = flash;
  }
  ripple.visible = Boolean(active && dinosaur.flash > 0 && dinosaur.impact);
  if (ripple.visible) {
    const t = 1 - dinosaur.flash / STOMP_TIME;
    ripple.position.set(dinosaur.impact.x, 0.48, dinosaur.impact.z);
    ripple.scale.setScalar(STOMP_RADIUS * (0.22 + 0.78 * t));
    ripple.material.opacity = 1 - t * t;
  }
  for (let i = 0; i < darts.length; i++) {
    const dart = darts[i],
      crew = crews[i];
    dart.visible = Boolean(
      active && crew && !crew.absent && crew.flash > 0 && crew.shot,
    );
    if (!dart.visible) continue;
    const { x, z, targetX, targetZ } = crew.shot;
    const t = 1 - crew.flash / DART_TIME;
    dart.position.set(x + (targetX - x) * t, 2 + 3 * t, z + (targetZ - z) * t);
    dart.lookAt(targetX, 5, targetZ);
  }
}
export const updateDemolition = createDemolition(
  scene,
  buildings,
  stoneMaterial,
  (b) => {
    effects.collapse(b);
    effects.shake(0.8);
  },
);
const surveyButton = document.getElementById("survey");
let survey = false;
surveyButton.onclick = () => {
  survey = !survey;
  surveyButton.textContent = survey ? "Street view" : "District view";
  surveyButton.setAttribute("aria-pressed", String(survey));
};
const sightTargets = Array.from({ length: 12 }, () => new T.Vector3());
let sightCount = 0;
function aim(x, y, z) {
  sightTargets[sightCount++].set(x, y, z);
}
// Quality tiers trade resolution and shadows for frame time. The tier only
// moves down, so a struggling phone settles instead of oscillating.
const tiers = [
  { pixels: 1.5, shadows: true, crowns: true, shadowMap: 2048, post: true },
  { pixels: 1.25, shadows: true, crowns: false, shadowMap: 1024 },
  { pixels: 1, shadows: false, crowns: false, shadowMap: 1024 },
];
// Screen effects load on demand for the top tier only.
let post = null,
  postLoading = false;
let tier,
  pace = 1 / 60,
  slow = 0,
  settle = 2;
function setTier(next) {
  tier = next;
  const quality = tiers[tier];
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality.pixels));
  sun.castShadow = quality.shadows;
  renderer.domElement.parentElement.classList.toggle("vignette", !quality.post);
  if (!quality.post && post) {
    post.dispose();
    post = null;
  }
  if (sun.shadow.mapSize.x !== quality.shadowMap) {
    sun.shadow.mapSize.set(quality.shadowMap, quality.shadowMap);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  }
  for (const car of parked.meshes) car.castShadow = quality.crowns;
  for (const crown of crowns) {
    crown.castShadow = quality.crowns;
    // Alpha to coverage needs a multisampled target. The post-processing
    // buffer has none, and the leaves' partial alpha would let the page show
    // through, so leaves fall back to a hard alpha test there.
    if (crown.material.alphaToCoverage === quality.post) {
      crown.material.alphaToCoverage = !quality.post;
      crown.material.needsUpdate = true;
    }
  }
}
setTier(touchDevice ? 1 : 0);
function paceQuality(dt) {
  // Skipped frames and tab switches say nothing about rendering cost.
  if (!(dt > 0) || dt > 0.1) return;
  if (settle > 0) {
    settle -= dt;
    return;
  }
  pace += (dt - pace) * 0.05;
  // Below 27 fps is a struggling GPU; a steady 30 is usually a battery-saver cap.
  slow = pace > 1 / 27 ? slow + dt : Math.max(0, slow - dt);
  if (slow > 2 && tier < tiers.length - 1) {
    setTier(tier + 1);
    slow = 0;
    settle = 1.5;
    pace = 1 / 60;
  }
}
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
export function render(
  focus,
  time,
  acting,
  intro,
  started,
  sleepTime,
  propChoice,
  frameSeconds,
) {
  paceQuality(frameSeconds);
  const host = renderer.domElement.parentElement,
    w = host.clientWidth,
    h = host.clientHeight;
  if (
    renderer.domElement.width !== Math.floor(w * renderer.getPixelRatio()) ||
    renderer.domElement.height !== Math.floor(h * renderer.getPixelRatio())
  )
    renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = focus ? 51 : 48;
  camera.updateProjectionMatrix();
  const x = focus ? focus.x : 4,
    z = focus ? focus.z : 4;
  const spread = Math.max(1, 0.93 / camera.aspect);
  const opening = intro !== null;
  const surveyView = !opening && !focus && survey;
  const crushA = opening
    ? T.MathUtils.smoothstep(intro, 0.27, 0.34)
    : Number(started);
  const crushB = opening
    ? T.MathUtils.smoothstep(intro, 0.49, 0.56)
    : Number(started);
  openingProps(propChoice).forEach((prop, i) => {
    const crush = i === 0 ? crushA : crushB;
    if (activeProp === "scooter")
      prop.children[1].rotation.x = -0.12 - crush * 1.42;
    else prop.children[0].morphTargetInfluences[0] = crush;
  });
  const onBuses =
    1 -
    T.MathUtils.smoothstep(
      Math.hypot(dino.position.x - 10, dino.position.z - 10),
      0,
      2.2,
    );
  const footLift =
    activeProp === "scooter" ? 0.81 : activeProp === "taxi" ? 0.88 : 1.04;
  const restLift =
    activeProp === "scooter" ? 0.07 : activeProp === "taxi" ? 0.29 : 0.4;
  dino.userData.poseIntro(
    onBuses * T.MathUtils.lerp(footLift, restLift, crushA),
    onBuses * T.MathUtils.lerp(footLift, restLift, crushB),
    opening ? intro : 0,
  );
  const sleeping = sleepTime != null;
  const weight = sleeping
    ? reducedMotion.matches
      ? 1
      : T.MathUtils.smoothstep(sleepTime, 0, 1.35)
    : 0;
  dino.userData.rest(weight);
  if (sleeping) {
    camera.position.set(x + 22 * spread, 12 * spread, z + 24 * spread);
    camera.lookAt(x, 3.2, z);
  } else if (opening) {
    const pull = reducedMotion.matches
      ? 1
      : T.MathUtils.smoothstep(intro, 0.5, 0.95);
    camera.position.set(
      10 + (-8 + 21 * pull) * spread,
      3.2 + 9 * pull,
      10 + (15 + 10 * pull) * spread,
    );
    const face = T.MathUtils.smoothstep(intro, 0.49, 0.7);
    const headOffset = 5.5 * face;
    camera.lookAt(
      10 + Math.sin(dino.rotation.y) * headOffset,
      2 + 5.7 * face,
      10 + Math.cos(dino.rotation.y) * headOffset,
    );
  } else if (focus) {
    camera.position.set(x + 18 * spread, 24 * spread, z + 23 * spread);
    camera.lookAt(x, 3, z);
  } else if (surveyView) {
    const distance =
      (PLAY_RADIUS * 1.12) / Math.tan((camera.fov * Math.PI) / 360) / Math.min(1, camera.aspect);
    camera.position.set(0.15 * distance, 0.82 * distance, 0.55 * distance);
    camera.lookAt(0, 0, 0);
  } else {
    camera.position.set(x + 28 * spread, 10.4 * spread, z + 32 * spread);
    camera.lookAt(8, 5.4, 8);
  }
  // Sink any block that hides the ground the player needs to see: the focus
  // and, in play, the strip toward the camera that lies under the controls.
  sightCount = 0;
  if (focus && !sleeping) {
    const bx = camera.position.x - x,
      bz = camera.position.z - z,
      reach = Math.hypot(bx, bz);
    const widen =
      0.8 * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect;
    for (const back of [0, 0.22, 0.44, 0.62]) {
      // Reach toward the screen edges, which are narrow on a portrait phone.
      const half = Math.min(
        14,
        widen * Math.hypot(reach * (1 - back), camera.position.y),
      );
      for (const side of [-half, 0, half])
        aim(
          x + bx * back - (bz / reach) * side,
          back ? 0 : 3,
          z + bz * back + (bx / reach) * side,
        );
    }
  } else if (focus) aim(x, 3, z);
  else aim(dino.position.x, 6, dino.position.z);
  const sink = reducedMotion.matches
    ? 1
    : Math.min(0.05, frameSeconds ?? 0.016) / 0.16;
  const eye = camera.position;
  for (const b of city.all) {
    // The clock tower rises above the roof, so it needs its own sight test.
    if (b.tower && !b.shaft) {
      const { x, z, y, half } = b.tower;
      b.shaft = prepare(
        [x - half, z - half, x + half, z - half, x + half, z + half, x - half, z + half],
        { h: y },
      );
    }
    let blocked = false;
    if (!surveyView && !b.destroyed) {
      blocked = eye.y < (b.top ?? b.h) && contains(b, eye.x, eye.z);
      for (let i = 0; i < sightCount && !blocked; i++) {
        const t = sightTargets[i];
        blocked =
          blocksSight(b, eye.x, eye.y, eye.z, t.x, t.y, t.z) ||
          (b.shaft && blocksSight(b.shaft, eye.x, eye.y, eye.z, t.x, t.y, t.z));
      }
    }
    b.cut = T.MathUtils.clamp(b.cut + (blocked ? sink : -sink), 0, 1);
    city.present(b);
  }
  camera.far = surveyView ? 1000 : STREET_FAR;
  // From the air the horizon is haze, not the lower half of the sky photo.
  scene.background = surveyView || !skyTexture ? scene.fog.color : skyTexture;
  camera.updateProjectionMatrix();
  scene.fog.near = surveyView ? 450 : STREET_FOG[0];
  scene.fog.far = surveyView ? 850 : STREET_FOG[1];
  sun.target.position.set(x, 0, z);
  sun.position.set(x - 48, 62, z + 30);
  city.flow(time);
  dino.position.y = sleeping
    ? reducedMotion.matches
      ? 0
      : 0.045 * Math.sin(time * 1.3) * weight
    : acting
      ? Math.abs(Math.sin(time * 15)) * 0.55
      : 0.09 * Math.sin(time * 2);
  effects.update(frameSeconds ?? 0.016, camera);
  if (tiers[tier].post && !post && !postLoading) {
    postLoading = true;
    import("./post.js")
      .then((m) => {
        if (tiers[tier].post) post = m.createPost(renderer, scene, camera);
      })
      .catch(() => {})
      .finally(() => (postLoading = false));
  }
  if (post) post.render(frameSeconds ?? 0.016, w, h);
  else renderer.render(scene, camera);
}
// Frames drawn before the textures arrive look broken on a slow connection,
// so the canvas stays hidden until they have loaded.
const canvas = renderer.domElement;
canvas.style.opacity = "0";
canvas.style.transition = "opacity 0.3s";
const reveal = () => (canvas.style.opacity = "1");
T.DefaultLoadingManager.onLoad = reveal;
setTimeout(reveal, 8000);
// Development handle for measuring scene cost from the console.
if (import.meta.env.DEV)
  window.__arena = {
    scene,
    renderer,
    camera,
    setTier,
    tier: () => tier,
    dino,
    vans,
    effects,
    city,
    post: () => post,
  };
