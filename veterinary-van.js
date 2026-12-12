import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export function makeVeterinaryVan() {
  const van = new T.Group(),
    batches = new Map();
  const finish = (color, roughness, metalness = 0) =>
    new T.MeshStandardMaterial({ color, roughness, metalness });
  const paint = finish(0xe4e2cf, 0.32, 0.23),
    trim = finish(0x262a29, 0.78),
    rubber = finish(0x282a27, 0.94),
    alloy = finish(0xa9adb0, 0.28, 0.72),
    glass = finish(0x304c58, 0.13, 0.48),
    teal = finish(0x096d67, 0.38, 0.2),
    lens = finish(0xf7deb1, 0.17, 0.2),
    red = finish(0xad3330, 0.23),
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
    if (!batches.has(material)) batches.set(material, []);
    batches
      .get(material)
      .push(geometry.index ? geometry.toNonIndexed() : geometry);
  }
  function panel(mat, x, y, z, w, h, d, r = 0.04, rx = 0, ry = 0, rz = 0) {
    place(
      mat,
      // Small trim reads the same as a plain box on a phone.
      Math.min(w, h, d) < 0.12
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
      bevelSegments: 2,
      curveSegments: 6,
    });
    place(mat, shell, width / 2, 0, 0, 0, -Math.PI / 2);
  }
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
  for (const side of [-1, 1]) {
    panel(teal, side * 1.022, 1.64, -0.91, 0.032, 0.92, 2.59, 0.016);
    panel(trim, side * 1.038, 1.32, 0.51, 0.044, 0.066, 0.2);
    panel(trim, side * 1.04, 1.38, -1.98, 0.045, 0.084, 0.19);
    panel(trim, side * 1.072, 1.48, 1.48, 0.21, 0.061, 0.086);
    panel(paint, side * 1.19, 1.56, 1.48, 0.17, 0.21, 0.24, 0.07);
    for (const z of [-1.39, 1.41]) {
      const section = [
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
      place(
        rubber,
        new T.LatheGeometry(
          section.map(([r, a]) => new T.Vector2(r, a)),
          16,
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
        new T.CylinderGeometry(0.3, 0.3, 0.032, 16),
        wheelX,
        0.51,
        z,
        0,
        0,
        Math.PI / 2,
      );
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
    panel(lens, side * 0.73, 1.16, 2.406, 0.44, 0.151, 0.044, 0.02);
    panel(trim, side * 0.47, 1.54, 1.918, 0.62, 0.023, 0.033, 0.009, 0, 0, 0.045);
    panel(trim, side * 1.023, 1.04, 0.38, 0.014, 0.78, 0.016, 0.004);
    panel(trim, side * 1.023, 0.66, 0.61, 0.014, 0.016, 0.46, 0.004);
    panel(red, side * 0.91, 1.35, -2.319, 0.126, 0.57, 0.09);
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
    panel(alloy, 0, 1.03 + i * 0.063, 2.430, 0.74, 0.015, 0.021, 0.005);
  panel(trim, 0, 2.433, 0.62, 1.43, 0.081, 0.27);
  panel(blue, 0, 2.514, 0.62, 1.39, 0.12, 0.26);
  for (const x of [-0.35, 0, 0.35])
    panel(lens, x, 2.515, 0.62, 0.085, 0.122, 0.264);
  // Two draws per van: painted parts, and the glossy glass, alloy and lenses.
  const surfaces = [
    { parts: [], material: finish(0xffffff, 0.46, 0.14), cast: true },
    { parts: [], material: finish(0xffffff, 0.17, 0.55), cast: false },
  ];
  for (const [mat, geometries] of batches) {
    const glossy = mat === glass || mat === alloy || mat === lens;
    for (const g of geometries) {
      const colors = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < colors.length; i += 3) mat.color.toArray(colors, i);
      g.setAttribute("color", new T.BufferAttribute(colors, 3));
      surfaces[Number(glossy)].parts.push(g);
    }
    mat.dispose();
  }
  for (const { parts, material, cast } of surfaces) {
    material.vertexColors = true;
    const mesh = new T.Mesh(mergeGeometries(parts), material);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    van.add(mesh);
    parts.forEach((g) => g.dispose());
  }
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
