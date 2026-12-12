import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export function plantStreetTrees(scene, sites) {
  // The cut-out's transparent pixels are white, and mipmaps average them into
  // the leaves, which turns distant crowns silver. Fill them with leaf green.
  const foliage = new T.TextureLoader().load("/materials/foliage.webp", (texture) => {
    const image = texture.image,
      canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const c = canvas.getContext("2d");
    c.drawImage(image, 0, 0);
    const pixels = c.getImageData(0, 0, canvas.width, canvas.height);
    const d = pixels.data;
    for (let i = 0; i < d.length; i += 4)
      if (d[i + 3] < 200) {
        d[i] = 88;
        d[i + 1] = 104;
        d[i + 2] = 52;
      }
    // Upload the pixel array itself: a canvas would premultiply the fill away.
    texture.image = pixels;
    texture.needsUpdate = true;
  });
  foliage.colorSpace = T.SRGBColorSpace;
  const leaves = new T.MeshStandardMaterial({
    map: foliage,
    vertexColors: true,
    alphaTest: 0.32,
    alphaToCoverage: true,
    side: T.DoubleSide,
    roughness: 1,
    color: 0x9fb08a,
    // Sky reflections wash leaves out to yellow from above.
    envMapIntensity: 0.4,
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
      // Darker than the photo so leaves stay green in full sun under the
      // filmic tone map; tips catch light, the inner crown is in shade.
      const tint = new T.Color().setRGB(
        0.42 + rand() * 0.18,
        0.5 + rand() * 0.2,
        0.34 + rand() * 0.14,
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
        const lit = 0.62 + 0.38 * v;
        colors.push(tint.r * lit, tint.g * lit, tint.b * lit);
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
