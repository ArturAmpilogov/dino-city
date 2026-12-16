import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// The rescue van, about 4.7 m. One draw per van: every part is merged into a
// single geometry whose vertices carry their colour and finish (roughness,
// metalness). Past FAR metres a coarser build replaces it (no spokes, rims,
// seams or grille slats; half the tyre segments). The play camera sits about
// 100 m from the dinosaur, so FAR keeps vans near the action in full detail
// (a van there is about 40 CSS pixels long on a phone, the same rule as the
// parked cars) and only distant ones go coarse. Both builds start with a
// plain prism of the body; the shadow pass draws only that prism and the
// colour pass skips it.
const FAR = 130;

// Draws the shadow prism in the shadow pass and the rest in the colour pass.
// A subclass, so clones (the arena clones the van) keep the behaviour.
// Both builds live in one geometry, [prism | near | far], and each draw picks
// its range just before it is issued. Nothing toggles `visible`, because the
// ambient-occlusion pass hides opaque meshes that way for its transparency
// renders (THREE.LOD would show them again).
const _camera = new T.Vector3(),
  _van = new T.Vector3();
class VanMesh extends T.Mesh {
  far = false;
  onBeforeRender(renderer, scene, camera, geometry) {
    const d =
      camera.getWorldPosition(_camera).distanceTo(this.getWorldPosition(_van)) /
      (camera.zoom ?? 1);
    this.far = d > (this.far ? FAR * 0.9 : FAR);
    const r = geometry.userData;
    if (this.far) geometry.setDrawRange(r.far, r.farCount);
    else geometry.setDrawRange(r.shadow, r.near - r.shadow);
  }
  onBeforeShadow(renderer, object, camera, shadowCamera, geometry) {
    geometry.setDrawRange(0, geometry.userData.shadow);
  }
}

function vanMaterial() {
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    metalness: 1,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec2 finish;\nvarying vec2 vFinish;",
      )
      .replace(
        "#include <color_vertex>",
        "#include <color_vertex>\n  vFinish = finish;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vFinish;")
      .replace(
        "#include <roughnessmap_fragment>",
        "float roughnessFactor = vFinish.x;",
      )
      .replace(
        "#include <metalnessmap_fragment>",
        "float metalnessFactor = vFinish.y;",
      );
  };
  material.customProgramCacheKey = () => "veterinary-van-1";
  return material;
}

function buildVan(far) {
  const parts = [];
  const finish = (color, roughness, metalness = 0) => ({
    color: new T.Color(color),
    roughness,
    metalness,
  });
  const paint = finish(0xe4e2cf, 0.32, 0.23),
    trim = finish(0x262a29, 0.78),
    rubber = finish(0x282a27, 0.94),
    alloy = finish(0xa9adb0, 0.28, 0.72),
    glass = finish(0x304c58, 0.13, 0.48),
    teal = finish(0x096d67, 0.38, 0.2),
    lens = finish(0xf7deb1, 0.17, 0.2),
    red = finish(0xad3330, 0.23),
    // PLAYER-19 lamps: a dark housing, a bright LED strip, an amber indicator.
    housing = finish(0x1d2224, 0.2, 0.35),
    led = finish(0xf4f8fa, 0.15, 0.1),
    amber = finish(0xe39532, 0.22),
    blue = finish(0x357daa, 0.2);
  function place(
    material,
    geometry,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
  ) {
    geometry.rotateX(rx);
    geometry.rotateY(ry);
    geometry.rotateZ(rz);
    geometry.translate(x, y, z);
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    g.deleteAttribute("uv");
    const n = g.attributes.position.count,
      colors = new Float32Array(n * 3),
      finishes = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      material.color.toArray(colors, i * 3);
      finishes[i * 2] = material.roughness;
      finishes[i * 2 + 1] = material.metalness;
    }
    g.setAttribute("color", new T.BufferAttribute(colors, 3));
    g.setAttribute("finish", new T.BufferAttribute(finishes, 2));
    parts.push(g);
  }
  function panel(mat, x, y, z, w, h, d, r = 0.04, rx = 0, ry = 0, rz = 0) {
    const thin = Math.min(w, h, d);
    // Seams and slats vanish at a distance.
    if (far && thin < 0.05) return;
    place(
      mat,
      // Small trim reads the same as a plain box on a phone.
      far || thin < 0.12
        ? new T.BoxGeometry(w, h, d)
        : new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2, h / 2, d / 2)),
      x,
      y,
      z,
      rx,
      ry,
      rz,
    );
  }
  // The profile is drawn in longitudinal metres. The two arches are cut into the sill.
  function body(mat, shape, width, bevel) {
    const shell = new T.ExtrudeGeometry(shape, {
      depth: width,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: far ? 1 : 2,
      curveSegments: far ? 3 : 6,
    });
    place(mat, shell, width / 2, 0, 0, 0, -Math.PI / 2);
  }
  // Shadow prism: the body's outline without arches or bevels, a few
  // centimetres inside the skin so it never shades a lit panel.
  const prism = new T.Shape();
  prism.moveTo(-2.24, 0.35);
  prism.lineTo(2.22, 0.35);
  prism.lineTo(2.25, 1.14);
  prism.lineTo(1.8, 1.37);
  prism.lineTo(1.13, 2.1);
  prism.lineTo(0.78, 2.28);
  prism.lineTo(-2.0, 2.28);
  prism.lineTo(-2.22, 2.05);
  prism.closePath();
  place(
    trim,
    new T.ExtrudeGeometry(prism, { depth: 1.86, bevelEnabled: false }),
    0.93,
    0,
    0,
    0,
    -Math.PI / 2,
  );
  const shadow = parts[0].attributes.position.count;

  const s = new T.Shape();
  s.moveTo(-2.3, 0.55);
  s.lineTo(-1.96, 0.55);
  s.absarc(-1.39, 0.55, 0.57, Math.PI, 0, true);
  s.lineTo(0.84, 0.55);
  s.absarc(1.41, 0.55, 0.57, Math.PI, 0, true);
  s.lineTo(2.26, 0.55);
  s.quadraticCurveTo(2.39, 0.75, 2.31, 1.16);
  s.quadraticCurveTo(2.29, 1.35, 1.85, 1.43);
  s.lineTo(1.17, 2.17);
  s.quadraticCurveTo(1.04, 2.31, 0.8, 2.34);
  s.lineTo(-2.05, 2.34);
  s.quadraticCurveTo(-2.26, 2.34, -2.28, 2.09);
  s.closePath();
  body(paint, s, 1.93, 0.055);
  const windowShape = new T.Shape();
  windowShape.moveTo(0.43, 1.46);
  windowShape.lineTo(1.72, 1.46);
  windowShape.lineTo(1.1, 2.14);
  windowShape.quadraticCurveTo(1.03, 2.19, 0.93, 2.19);
  windowShape.lineTo(0.43, 2.19);
  windowShape.closePath();
  body(glass, windowShape, 2.05, 0.008);
  panel(glass, 0, 1.83, 1.585, 1.9, 1.02, 0.065, 0.03, -0.734);
  const section = far
    ? [
        [0.24, -0.12],
        [0.45, -0.13],
        [0.5, -0.046],
        [0.5, 0.046],
        [0.45, 0.13],
        [0.24, 0.12],
        [0.24, -0.12],
      ]
    : [
        [0.24, -0.12],
        [0.36, -0.14],
        [0.45, -0.13],
        [0.493, -0.084],
        [0.5, -0.046],
        [0.5, 0.046],
        [0.493, 0.084],
        [0.45, 0.13],
        [0.36, 0.14],
        [0.24, 0.12],
        [0.24, -0.12],
      ];
  const round = far ? 8 : 16;
  for (const side of [-1, 1]) {
    panel(teal, side * 1.022, 1.64, -0.91, 0.032, 0.92, 2.59, 0.016);
    panel(trim, side * 1.038, 1.32, 0.51, 0.044, 0.066, 0.2);
    panel(trim, side * 1.04, 1.38, -1.98, 0.045, 0.084, 0.19);
    panel(trim, side * 1.072, 1.48, 1.48, 0.21, 0.061, 0.086);
    panel(paint, side * 1.19, 1.56, 1.48, 0.17, 0.21, 0.24, 0.07);
    for (const z of [-1.39, 1.41]) {
      place(
        rubber,
        new T.LatheGeometry(
          section.map(([r, a]) => new T.Vector2(r, a)),
          round,
        ),
        side * 0.97,
        0.51,
        z,
        0,
        0,
        Math.PI / 2,
      );
      const wheelX = side * 1.102;
      place(
        trim,
        new T.CylinderGeometry(0.3, 0.3, 0.032, round),
        wheelX,
        0.51,
        z,
        0,
        0,
        Math.PI / 2,
      );
      if (far) continue;
      place(
        alloy,
        new T.TorusGeometry(0.273, 0.023, 5, 16),
        side * 1.126,
        0.51,
        z,
        0,
        Math.PI / 2,
      );
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        panel(
          alloy,
          side * 1.125,
          0.51 + 0.16 * Math.cos(a),
          z + 0.16 * Math.sin(a),
          0.038,
          0.21,
          0.069,
          0.015,
          a,
        );
      }
      place(
        alloy,
        new T.CylinderGeometry(0.106, 0.12, 0.06, 10),
        side * 1.136,
        0.51,
        z,
        0,
        0,
        Math.PI / 2,
      );
    }
    panel(trim, side * 0.73, 1.16, 2.365, 0.48, 0.203, 0.08, 0.035);
    // Headlamp: a dark housing with a round projector lens, an LED strip
    // along its top and an amber indicator at the outer end.
    panel(housing, side * 0.73, 1.16, 2.404, 0.44, 0.151, 0.044, 0.02);
    place(lens, new T.CylinderGeometry(0.052, 0.052, 0.02, far ? 8 : 16), side * 0.68, 1.15, 2.425, Math.PI / 2);
    panel(led, side * 0.76, 1.21, 2.428, 0.26, 0.02, 0.012, 0.005);
    panel(amber, side * 0.915, 1.16, 2.41, 0.05, 0.12, 0.034, 0.01);
    panel(trim, side * 0.47, 1.54, 1.918, 0.62, 0.023, 0.033, 0.009, 0, 0, 0.045);
    panel(trim, side * 1.023, 1.04, 0.38, 0.014, 0.78, 0.016, 0.004);
    panel(trim, side * 1.023, 0.66, 0.61, 0.014, 0.016, 0.46, 0.004);
    panel(red, side * 0.91, 1.35, -2.319, 0.126, 0.57, 0.09);
    panel(amber, side * 0.91, 1.17, -2.37, 0.1, 0.1, 0.012, 0.004);
    panel(led, side * 0.91, 1.07, -2.37, 0.1, 0.07, 0.012, 0.004);
    panel(glass, side * 0.474, 1.85, -2.316, 0.8, 0.57, 0.054);
    panel(trim, side * 0.54, 1.5, -2.335, 0.19, 0.043, 0.038);
    for (let j = 0; j < 4; j++)
      panel(
        teal,
        side * (0.16 + j * 0.205),
        0.98,
        -2.34,
        0.096,
        0.36,
        0.028,
        0.012,
        0,
        0,
        side * 0.55,
      );
  }
  panel(trim, 0, 1.42, -2.321, 0.027, 1.53, 0.034, 0.01);
  panel(trim, 0, 0.66, -2.34, 2.04, 0.18, 0.13);
  panel(trim, 0, 0.71, 2.31, 2.01, 0.2, 0.15);
  panel(paint, 0, 0.84, 2.406, 0.45, 0.115, 0.04, 0.014);
  panel(trim, 0, 1.1, 2.402, 0.88, 0.23, 0.043);
  for (let i = 0; i < 3; i++)
    panel(alloy, 0, 1.03 + i * 0.063, 2.43, 0.74, 0.015, 0.021, 0.005);
  panel(trim, 0, 2.433, 0.62, 1.43, 0.081, 0.27);
  panel(blue, 0, 2.514, 0.62, 1.39, 0.12, 0.26);
  for (const x of [-0.35, 0, 0.35])
    panel(lens, x, 2.515, 0.62, 0.085, 0.122, 0.264);
  const geometry = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  geometry.userData.shadow = shadow;
  geometry.setDrawRange(shadow, Infinity);
  return geometry;
}

export function makeVeterinaryVan() {
  const van = new T.Group();
  const material = vanMaterial();
  const near = buildVan(false),
    far = buildVan(true),
    geometry = mergeGeometries([near, far]),
    shadow = near.userData.shadow;
  geometry.userData = {
    shadow,
    near: near.attributes.position.count,
    // The far build's own prism is skipped.
    far: near.attributes.position.count + shadow,
    farCount: far.attributes.position.count - shadow,
  };
  near.dispose();
  far.dispose();
  const mesh = new VanMesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  van.add(mesh);
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff4d9";
  ctx.beginPath();
  ctx.ellipse(66, 92, 32, 25, 0, 0, Math.PI * 2);
  ctx.fill();
  for (const [x, y, a] of [
    [31, 66, -0.45],
    [50, 45, -0.23],
    [75, 43, 0.15],
    [96, 58, 0.46],
  ]) {
    ctx.beginPath();
    ctx.ellipse(x, y, 9, 14, a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.font = "bold 51px Arial";
  ctx.fillText("VETERINARY", 128, 78);
  ctx.font = "bold 31px Arial";
  ctx.fillText("YEREVAN RESCUE", 130, 119);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const decal = new T.MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
  });
  const plate = new T.PlaneGeometry(2.38, 0.74);
  for (const side of [-1, 1]) {
    const m = new T.Mesh(plate, decal);
    m.rotation.y = (side * Math.PI) / 2;
    m.position.set(side * 1.042, 1.64, -0.91);
    van.add(m);
  }
  return van;
}
