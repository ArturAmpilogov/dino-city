import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export function plantStreetTrees(scene, sites) {
  const foliage = new T.TextureLoader().load("/materials/foliage.webp");
  foliage.colorSpace = T.SRGBColorSpace;
  const leaves = new T.MeshStandardMaterial({
    map: foliage,
    vertexColors: true,
    alphaTest: 0.32,
    alphaToCoverage: true,
    side: T.DoubleSide,
    roughness: 1,
  });
  const bark = new T.MeshStandardMaterial({ color: 0x675643, roughness: 1 });
  const up = new T.Vector3(0, 1, 0),
    crowns = [];
  for (let variant = 0; variant < 3; variant++) {
    const wood = [],
      coords = [],
      normals = [],
      colors = [],
      uv = [],
      indices = [];
    let seed = 857 + variant * 751;
    function rand() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    function branch(start, end, wide, thin, sides = 4) {
      const axis = end.clone().sub(start);
      const g = new T.CylinderGeometry(thin, wide, axis.length(), sides, 1, true);
      g.applyQuaternion(
        new T.Quaternion().setFromUnitVectors(up, axis.normalize()),
      );
      g.translate(
        (start.x + end.x) / 2,
        (start.y + end.y) / 2,
        (start.z + end.z) / 2,
      );
      wood.push(g);
    }
    function spray(root, angle, tilt, size) {
      const forward = new T.Vector3(
        Math.sin(angle) * Math.cos(tilt),
        Math.sin(tilt),
        Math.cos(angle) * Math.cos(tilt),
      );
      const across = new T.Vector3(
        Math.cos(angle),
        rand() * 0.4 - 0.2,
        -Math.sin(angle),
      ).normalize();
      const start = coords.length / 3;
      const tint = new T.Color().setRGB(
        0.63 + rand() * 0.3,
        0.66 + rand() * 0.29,
        0.6 + rand() * 0.25,
      );
      for (const [u, v] of [
        [0, 0],
        [0.5, 0],
        [1, 0],
        [0, 1],
        [0.5, 1],
        [1, 1],
      ]) {
        const point = root
          .clone()
          .addScaledVector(forward, v * size)
          .addScaledVector(across, (u - 0.5) * size * 0.95);
        point.y -= v * 0.12 + Math.abs(u - 0.5) * size * 0.39;
        coords.push(point.x, point.y, point.z);
        const n = new T.Vector3(
          point.x * 0.55,
          0.85 + (point.y - 4) * 0.23,
          point.z * 0.55,
        ).normalize();
        normals.push(n.x, n.y, n.z);
        colors.push(tint.r, tint.g, tint.b);
        uv.push(u, v);
      }
      for (let half = 0; half < 2; half++) {
        const i = start + half;
        indices.push(i, i + 3, i + 1, i + 1, i + 3, i + 4);
      }
    }
    const fork = new T.Vector3(0.11, 2.25, -0.06);
    branch(new T.Vector3(), fork, 0.23, 0.158, 6);
    const apex = new T.Vector3(-0.18, 4.45, 0.13);
    branch(fork, apex, 0.158, 0.038, 6);
    // Thirteen limbs keep the crown full at a third less geometry.
    for (let i = 0; i < 13; i++) {
      const a = i * 2.399 + rand() * 0.35,
        f = i / 13,
        r = (1.32 - 0.85 * f) * (0.9 + rand() * 0.25);
      const elbow = new T.Vector3(
        r * 0.55 * Math.sin(a),
        2.75 + 1.6 * f,
        r * 0.55 * Math.cos(a),
      );
      const tip = new T.Vector3(
        r * Math.sin(a),
        3.45 + 1.8 * f,
        r * Math.cos(a),
      );
      branch(fork.clone().lerp(apex, f), elbow, 0.103 - 0.041 * f, 0.07);
      branch(elbow, tip, 0.07, 0.034);
      for (const side of [-1, 1]) {
        const b = a + side * (0.47 + rand() * 0.45);
        const twig = tip
          .clone()
          .add(
            new T.Vector3(
              0.58 * Math.sin(b),
              0.28 + rand() * 0.33,
              0.58 * Math.cos(b),
            ),
          );
        for (let j = 0; j < 4; j++)
          spray(
            twig,
            b + (j - 1.5) * 0.82,
            rand() * 1.05 - 0.27,
            1.36 + rand() * 0.85,
          );
      }
    }
    const crown = new T.BufferGeometry();
    crown.setAttribute("position", new T.Float32BufferAttribute(coords, 3));
    crown.setAttribute("normal", new T.Float32BufferAttribute(normals, 3));
    crown.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    crown.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    crown.setIndex(indices);
    const trunk = mergeGeometries(wood);
    wood.forEach((g) => g.dispose());
    const selected = sites.filter((_, i) => i % 3 === variant);
    for (const [geometry, material] of [
      [trunk, bark],
      [crown, leaves],
    ]) {
      const batch = new T.InstancedMesh(geometry, material, selected.length);
      selected.forEach(([x, y, z, size], i) => {
        const transform = new T.Object3D();
        transform.position.set(x, y, z);
        transform.rotation.y = i * 2.399;
        transform.scale.setScalar(size);
        transform.updateMatrix();
        batch.setMatrixAt(i, transform.matrix);
      });
      // Trunks are too thin to read in the shadow map; crowns cast on the high tier.
      batch.castShadow = material === leaves;
      batch.receiveShadow = true;
      if (material === leaves) crowns.push(batch);
      batch.instanceMatrix.needsUpdate = true;
      batch.computeBoundingSphere();
      scene.add(batch);
    }
  }
  return crowns;
}
