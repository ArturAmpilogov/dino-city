import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Each cross section gives a centre, lateral width and depth perpendicular to the spine.
export function makeTyrannosaur() {
  const parts = [],
    legs = [];
  const hide = new T.Color(0x65704a),
    belly = new T.Color(0xc2ad7e),
    stripe = new T.Color(0x333e32);
  function sculpt(sections, skin = true, tint = hide, sides = 32) {
    const path = new T.CatmullRomCurve3(
      sections.map(([x, y, z]) => new T.Vector3(x, y, z)),
    );
    const count = (sections.length - 1) * 4,
      stride = sides + 1;
    const pos = [],
      colors = [],
      indices = [],
      uv = [];
    const tangent = new T.Vector3(),
      up = new T.Vector3(),
      right = new T.Vector3(),
      color = new T.Color();
    const length = path.getLength();
    for (let j = 0; j <= count; j++) {
      const t = j / count,
        k = Math.min(Math.floor(j / 4), sections.length - 2),
        f = j / 4 - k;
      const center = path.getPoint(t);
      path.getTangent(t, tangent);
      right.set(1, 0, 0).addScaledVector(tangent, -tangent.x).normalize();
      up.crossVectors(tangent, right).normalize();
      const rx = T.MathUtils.lerp(sections[k][3], sections[k + 1][3], f),
        ry = T.MathUtils.lerp(sections[k][4], sections[k + 1][4], f);
      for (let i = 0; i <= sides; i++) {
        const column = i % sides,
          a = (2 * Math.PI * column) / sides,
          c = Math.cos(a),
          s = Math.sin(a);
        const p = center
          .clone()
          .addScaledVector(right, c * rx)
          .addScaledVector(up, s * ry);
        pos.push(p.x, p.y, p.z);
        uv.push(i / 8, (t * length) / 2.4);
        color.copy(tint);
        if (skin) {
          color.lerp(belly, Math.max(0, -s) * 0.76);
          const bands = Math.sin(center.z * 2.6 + center.y * 0.85 + s * 4.4);
          color.lerp(
            stripe,
            Math.max(0, bands - 0.14) * Math.max(0, 0.56 + s) * 0.59,
          );
        }
        color.multiplyScalar(1 + 0.055 * Math.sin(column * 29 + j * 11));
        colors.push(color.r, color.g, color.b);
        if (j < count && i < sides) {
          const q = j * stride + i,
            r = q + 1;
          indices.push(q, r, r + stride, q, r + stride, q + stride);
        }
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const normals = geo.attributes.normal;
    for (let row = 0; row <= count; row++) {
      const left = row * stride,
        rightEdge = left + sides;
      up.fromBufferAttribute(normals, left)
        .add(right.fromBufferAttribute(normals, rightEdge))
        .normalize();
      for (const i of [left, rightEdge]) normals.setXYZ(i, up.x, up.y, up.z);
    }
    parts.push(geo.toNonIndexed());
    geo.dispose();
  }
  function detail(geometry, color, x, y, z, w, h, d, rotation = 0) {
    geometry.scale(w, h, d);
    geometry.rotateZ(rotation);
    geometry.translate(x, y, z);
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.attributes.uv.array.fill(0.5);
    const tint = new T.Color(color),
      colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
    g.setAttribute("color", new T.BufferAttribute(colors, 3));
    parts.push(g);
  }
  const orb = (...args) => detail(new T.SphereGeometry(1, 14, 10), ...args);
  // A crown narrows toward its apex and curves toward the back of the mouth.
  const crown = new T.LatheGeometry(
    [
      [0.68, -0.1],
      [1, 0.07],
      [0.83, 0.42],
      [0.46, 0.77],
      [0.025, 1],
    ].map(([r, y]) => new T.Vector2(r, y)),
    8,
  );
  const enamel = crown.attributes.position,
    enamelNormals = crown.attributes.normal,
    normal = new T.Vector3();
  for (let i = 0; i < enamel.count; i++) {
    const height = Math.max(0, enamel.getY(i));
    enamel.setZ(i, enamel.getZ(i) - 0.96 * height * height);
    normal.fromBufferAttribute(enamelNormals, i);
    normal.y += 1.92 * height * normal.z;
    normal.normalize();
    enamelNormals.setXYZ(i, normal.x, normal.y, normal.z);
  }
  function tooth(side, index, x, y, z, length, width, upper) {
    const variation = 1 + 0.13 * Math.sin(2.6 * index + side * 0.75);
    detail(
      crown.clone(),
      index % 4 === 0 ? 0xccaf82 : 0xe1cdaa,
      side * x,
      y,
      z,
      width * 0.72,
      length * variation,
      width,
      (upper ? Math.PI : 0) + side * 0.08,
    );
  }
  sculpt([
    [1.4, 3.3, -12, 0.03, 0.03],
    [0.85, 3.25, -9, 0.43, 0.38],
    [0.25, 3.4, -6, 0.85, 0.76],
    [0, 3.85, -3.3, 1.4, 1.25],
    [0, 4.0, -1.5, 1.86, 1.78],
    [0, 4.25, 0.4, 1.63, 1.72],
    [0, 4.8, 2, 1.19, 1.44],
    [0, 5.7, 3, 1.02, 1.15],
    [0, 6.25, 3.6, 1.05, 1.02],
    [0, 6.35, 4.75, 0.15, 0.17],
  ]);
  sculpt([
    [0, 6.35, 3.1, 0.18, 0.22],
    [0, 6.63, 3.65, 1.02, 1.08],
    [0, 6.86, 4.55, 1.16, 1.08],
    [0, 6.72, 5.35, 0.92, 0.79],
    [0, 6.46, 6.4, 0.83, 0.64],
    [0, 6.43, 7.08, 0.66, 0.49],
    [0, 6.4, 7.38, 0.06, 0.09],
  ]);
  const jawStart = parts.length;
  sculpt(
    [
      [0, 5.95, 3.8, 0.18, 0.14],
      [0, 5.66, 4.65, 0.95, 0.45],
      [0, 5.38, 5.7, 0.83, 0.34],
      [0, 5.37, 6.7, 0.62, 0.24],
      [0, 5.53, 7, 0.04, 0.04],
    ],
    false,
    belly,
  );
  orb(0x613b37, 0, 5.67, 5.62, 0.74, 0.18, 1.2);
  // The tongue, lower gum and recurved lower teeth rotate about the same joint.
  orb(0x934e4d, 0, 5.65, 5.94, 0.53, 0.14, 0.94);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      const t = i / 7;
      tooth(
        side,
        i,
        0.66 - 0.21 * t,
        5.62 - 0.09 * t,
        5.16 + 1.6 * t,
        0.17 + 0.16 * Math.sin(t * Math.PI),
        0.075,
        false,
      );
    }
  }
  const jawParts = parts.splice(jawStart);
  for (const side of [-1, 1]) {
    const S = (x, y, z, w, h) => [side * x, y, z, w, h];
    const stride = side * 0.43,
      firstLegPart = parts.length;
    sculpt([
      S(0.9, 4.2, -1.5, 0.3, 0.3),
      S(1.37, 3.85, -1.4, 1, 1.12),
      S(1.48, 2.6, -0.68 + stride, 0.77, 0.77),
      S(1.43, 2.1, -1 + stride, 0.55, 0.58),
      S(1.49, 1.22, -2.1 + stride, 0.41, 0.43),
      S(1.48, 0.46, -1.8 + stride, 0.3, 0.27),
      S(1.47, 0.27, -1.18 + stride, 0.45, 0.24),
    ]);
    for (let i = -1; i <= 1; i++) {
      sculpt(
        [
          S(1.47, 0.26, -1.49 + stride, 0.27, 0.19),
          S(1.47 + i * 0.27, 0.23, -0.9 + stride, 0.23, 0.18),
          S(
            1.47 + i * 0.52,
            0.14,
            -0.05 + stride - Math.abs(i) * 0.3,
            0.11,
            0.13,
          ),
          S(
            1.47 + i * 0.59,
            0.09,
            0.27 + stride - Math.abs(i) * 0.3,
            0.02,
            0.02,
          ),
        ],
        false,
        stripe,
      );
    }
    legs.push(parts.splice(firstLegPart));
    sculpt([
      S(0.94, 4.7, 1.57, 0.35, 0.43),
      S(1.34, 4.0, 1.64, 0.27, 0.34),
      S(1.45, 3.78, 2.19, 0.17, 0.19),
      S(1.44, 3.88, 2.71, 0.12, 0.14),
      S(1.45, 3.64, 2.96, 0.025, 0.025),
    ]);
    // Raised orbital ridge and cheek arch frame the recessed eye.
    sculpt(
      [
        S(0.77, 7.15, 3.93, 0.08, 0.09),
        S(1.02, 7.36, 4.32, 0.19, 0.22),
        S(1.05, 7.38, 4.68, 0.2, 0.2),
        S(0.94, 7.17, 5.17, 0.13, 0.14),
        S(0.83, 6.97, 5.58, 0.03, 0.04),
      ],
      false,
      hide,
    );
    sculpt(
      [
        S(0.88, 6.58, 3.94, 0.06, 0.07),
        S(1.12, 6.63, 4.42, 0.13, 0.15),
        S(1.05, 6.73, 4.98, 0.14, 0.12),
        S(0.88, 6.54, 5.67, 0.04, 0.05),
      ],
      false,
      hide,
    );
    orb(0x3b3c28, side * 1.09, 7.07, 4.62, 0.13, 0.155, 0.29);
    orb(0xb98a45, side * 1.17, 7.07, 4.63, 0.082, 0.119, 0.137);
    orb(0x21231b, side * 1.237, 7.072, 4.65, 0.029, 0.077, 0.077);
    orb(0xe3d4ae, side * 1.261, 7.105, 4.68, 0.012, 0.017, 0.018);
    for (const lid of [-1, 1]) {
      sculpt(
        [
          S(1.13, 7.065, 4.34, 0.02, 0.025),
          S(1.17, 7.07 + lid * 0.082, 4.47, 0.07, 0.057),
          S(1.19, 7.065 + lid * 0.115, 4.64, 0.075, 0.053),
          S(1.14, 7.056 + lid * 0.069, 4.79, 0.062, 0.05),
          S(1.08, 7.055, 4.9, 0.018, 0.025),
        ],
        false,
        lid === 1 ? hide : stripe,
        8,
      );
    }
    orb(0x34332c, side * 0.71, 6.68, 6.65, 0.08, 0.115, 0.15);
    // Soft tissue connects the tooth roots to the skull along the palate.
    sculpt(
      [
        S(0.53, 6.11, 4.89, 0.07, 0.07),
        S(0.66, 6.1, 5.37, 0.14, 0.12),
        S(0.61, 6.035, 6.05, 0.13, 0.115),
        S(0.52, 6.065, 6.65, 0.12, 0.1),
        S(0.35, 6.11, 7.03, 0.09, 0.09),
      ],
      false,
      new T.Color(0x76534a),
      8,
    );
    for (let i = 0; i < 11; i++) {
      const t = i / 10,
        arch = Math.sin(Math.PI * t);
      tooth(
        side,
        i,
        0.55 - 0.17 * t + 0.14 * arch,
        6.09 - 0.1 * arch,
        5.0 + 1.98 * t,
        0.21 + 0.29 * arch,
        0.063 + 0.043 * arch,
        true,
      );
    }
  }

  crown.dispose();
  const scales = new T.TextureLoader().load("/materials/scales.png");
  scales.wrapS = scales.wrapT = T.RepeatWrapping;
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.7,
    map: scales,
    bumpMap: scales,
    bumpScale: 0.055,
  });
  const g = new T.Group();
  function assemble(pieces, y, z) {
    const geometry = mergeGeometries(pieces);
    pieces.forEach((p) => p.dispose());
    geometry.translate(0, -y, -z);
    const m = new T.Mesh(geometry, material);
    m.castShadow = m.receiveShadow = true;
    m.position.set(0, y, z);
    g.add(m);
    return m;
  }
  const torso = assemble(parts, 0, 0);
  const jaw = assemble(jawParts, 5.94, 3.96);
  const limbs = legs.map((group) => assemble(group, 3.95, -1.48));
  // Fold the legs back and lower the head while keeping the toes above ground.
  for (const mesh of [torso, jaw, ...limbs]) {
    const rest = mesh.geometry.clone(),
      vertices = rest.attributes.position;
    for (let i = 0; i < vertices.count; i++) {
      const x = vertices.getX(i),
        y = vertices.getY(i) + mesh.position.y,
        z = vertices.getZ(i) + mesh.position.z;
      if (mesh === torso || mesh === jaw) {
        const neck = T.MathUtils.smoothstep(z, 0.5, 4.0);
        let restY = y - 1.85 - neck * 2.8;
        if (
          Math.abs(x) > 1.02 &&
          Math.abs(y - 7.08) < 0.35 &&
          Math.abs(z - 4.63) < 0.36
        )
          restY -= (y - 7.08) * 0.88;
        vertices.setXYZ(
          i,
          x + neck * 0.66,
          Math.max(0.16, restY) - mesh.position.y,
          z - mesh.position.z,
        );
      } else {
        const fold = 1 - T.MathUtils.smoothstep(y, 0.25, 3.95);
        vertices.setXYZ(
          i,
          x * (1 + 0.13 * fold),
          y * 0.53 - mesh.position.y,
          z - 1.45 * fold - mesh.position.z,
        );
      }
    }
    // Transport smooth normals through the head displacement, including the UV seam.
    if (mesh === torso || mesh === jaw) {
      const n = new T.Vector3(),
        base = mesh.geometry.attributes.position;
      for (let i = 0; i < base.count; i++) {
        const t = T.MathUtils.clamp(
          (base.getZ(i) + mesh.position.z - 0.5) / 3.5,
          0,
          1,
        );
        const slope = (6 * t * (1 - t)) / 3.5;
        n.fromBufferAttribute(mesh.geometry.attributes.normal, i);
        n.z += slope * (2.8 * n.y - 0.66 * n.x);
        n.normalize();
        rest.attributes.normal.setXYZ(i, n.x, n.y, n.z);
      }
    }
    mesh.geometry.morphAttributes.position = [vertices];
    mesh.geometry.morphAttributes.normal = [rest.attributes.normal];
    mesh.updateMorphTargets();
  }
  // A travelling bend lags at the tip. Two static shapes let the GPU combine
  // its sine and cosine components without updating the mesh each frame.
  const bodyGeometry = torso.geometry;
  const base = bodyGeometry.attributes.position;
  const baseNormal = bodyGeometry.attributes.normal;
  const n = new T.Vector3();
  let maxBend = 0;
  for (const offset of [0, Math.PI / 2]) {
    const shape = base.clone(),
      normals = baseNormal.clone();
    for (let i = 0; i < base.count; i++) {
      const distance = Math.max(0, -base.getZ(i) - 2.2);
      if (!distance) continue;
      const amplitude = 0.022 * distance ** 2;
      const angle = offset - distance * 0.17;
      const dx = amplitude * Math.cos(angle);
      const slope =
        -0.044 * distance * Math.cos(angle) -
        amplitude * 0.17 * Math.sin(angle);
      shape.setX(i, base.getX(i) + dx);
      n.fromBufferAttribute(baseNormal, i);
      n.z -= slope * n.x;
      n.normalize();
      normals.setXYZ(i, n.x, n.y, n.z);
      maxBend = Math.max(maxBend, amplitude);
    }
    bodyGeometry.morphAttributes.position.push(shape);
    bodyGeometry.morphAttributes.normal.push(normals);
  }
  torso.updateMorphTargets();
  bodyGeometry.computeBoundingSphere();
  bodyGeometry.boundingSphere.radius += maxBend;
  let phase = 0,
    amount = 0,
    lastX,
    lastZ;
  g.userData.rest = (weight) => {
    torso.morphTargetInfluences[0] = jaw.morphTargetInfluences[0] = weight;
    const sway = amount * (1 - weight);
    torso.morphTargetInfluences[1] = -Math.sin(phase) * sway;
    torso.morphTargetInfluences[2] = Math.cos(phase) * sway;
    for (const limb of limbs) limb.morphTargetInfluences[0] = weight;
  };
  g.userData.step = (x, z, dt) => {
    const distance = lastX === undefined ? 0 : Math.hypot(x - lastX, z - lastZ);
    if (distance < 2) {
      const before = Math.floor(phase / Math.PI);
      phase += distance * 0.95;
      // Each half stride puts a foot down; report it for dust and sound.
      if (Math.floor(phase / Math.PI) !== before && amount > 0.25) {
        const side = Math.floor(phase / Math.PI) % 2 ? 1 : -1,
          yaw = g.rotation.y;
        g.userData.onFootfall?.(
          x + Math.cos(yaw) * side * 1.6,
          z - Math.sin(yaw) * side * 1.6,
          amount,
        );
      }
      const speed = distance / Math.max(dt, 0.001);
      const target = T.MathUtils.clamp(speed / 4, 0, 1);
      amount = T.MathUtils.damp(amount, target, target > amount ? 14 : 8, dt);
    } else {
      phase = 0;
      amount = 0;
    }
    limbs.forEach(
      (limb, i) =>
        (limb.rotation.x = Math.sin(phase + i * Math.PI) * 0.22 * amount),
    );
    lastX = x;
    lastZ = z;
  };
  // Lift each foot from its hip, with a short forward swing on the way down.
  g.userData.poseIntro = (first, second, intro) => {
    const gape =
      T.MathUtils.smoothstep(intro, 0.575, 0.68) *
      (1 - T.MathUtils.smoothstep(intro, 0.8, 0.99));
    jaw.rotation.x = 0.37 * gape;
    limbs.forEach((limb, i) => {
      const lift = i === 0 ? first : second;
      limb.position.y = 3.95 + lift * 1.55;
      if (lift > 0) limb.rotation.x = lift * 0.34;
    });
  };
  g.scale.setScalar(1.55);
  return g;
}
