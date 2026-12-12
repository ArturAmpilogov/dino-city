import * as T from "three";
import { contains } from "./footprint.js";

const piecesPerBuilding = 72;

function fragments(b, id) {
  let seed = id + 17;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  // Roof slabs start anywhere over the footprint, wall slabs along its outline.
  const slab = Math.min(4.2, Math.max(2.2, Math.sqrt(b.area) * 0.12));
  let perimeter = 0;
  const lengths = [];
  for (let i = 0; i < b.n; i++) {
    const k = (i + 1) % b.n;
    lengths.push(
      Math.hypot(b.p[k * 2] - b.p[i * 2], b.p[k * 2 + 1] - b.p[i * 2 + 1]),
    );
    perimeter += lengths[i];
  }
  return Array.from({ length: piecesPerBuilding }, (_, i) => {
    const roof = i < 16;
    let x = b.x,
      z = b.z,
      yaw = 0;
    if (roof) {
      for (let tries = 0; tries < 12; tries++) {
        const px = b.minX + random() * (b.maxX - b.minX),
          pz = b.minZ + random() * (b.maxZ - b.minZ);
        if (!contains(b, px, pz)) continue;
        x = px;
        z = pz;
        break;
      }
      yaw = random() * Math.PI;
    } else {
      let along = random() * perimeter,
        edge = 0;
      while (along > lengths[edge] && edge < b.n - 1) along -= lengths[edge++];
      const k = (edge + 1) % b.n,
        t = lengths[edge] ? along / lengths[edge] : 0;
      const dx = b.p[k * 2] - b.p[edge * 2],
        dz = b.p[k * 2 + 1] - b.p[edge * 2 + 1];
      x = b.p[edge * 2] + dx * t;
      z = b.p[edge * 2 + 1] + dz * t;
      yaw = Math.atan2(-dz, dx);
    }
    return {
      x,
      z,
      toX: x + (b.x - x) * 0.14 + (random() - 0.5) * 3,
      toZ: z + (b.z - z) * 0.14 + (random() - 0.5) * 3,
      height: roof ? b.h : b.h * (0.12 + 0.82 * random()),
      width: roof ? slab : 1.4 + random() * 3.2,
      depth: roof ? slab : 0.5 + random(),
      thickness: roof ? 0.3 : 0.35 + random() * 0.6,
      yaw,
      twist: (random() - 0.5) * 1.4,
      tilt: (random() - 0.5) * 0.4,
      delay: random() * 0.17,
      pile: random() * 0.38,
      color: roof ? 0xdadbd8 : i % 5 === 0 ? 0xfff7ec : 0xead8cd,
    };
  });
}

export function createDemolition(scene, buildings, material, onCollapse) {
  // Cut corners off a rectangular block using an eight-sided prism.
  const geometry = new T.CylinderGeometry(
    1,
    1,
    1,
    8,
    1,
    false,
    Math.PI / 8,
  ).toNonIndexed();
  const vertices = geometry.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i),
      z = vertices.getZ(i);
    vertices.setXYZ(
      i,
      Math.sign(x) * Math.sqrt(Math.abs(x)) * 0.52,
      vertices.getY(i),
      Math.sign(z) * Math.sqrt(Math.abs(z)) * 0.52,
    );
  }
  geometry.computeVertexNormals();
  const rubble = new T.InstancedMesh(
    geometry,
    material,
    buildings.length * piecesPerBuilding,
  );
  rubble.count = 0;
  rubble.instanceMatrix.setUsage(T.DynamicDrawUsage);
  // All districts occupy the same fixed arena. Active slots change as houses fall.
  rubble.frustumCulled = false;
  rubble.receiveShadow = true;
  rubble.castShadow = false;
  scene.add(rubble);
  const layouts = buildings.map(fragments),
    transform = new T.Object3D(),
    color = new T.Color();
  const impacts = [];
  let round;
  return function update(broken, roundId, seconds, immediate) {
    const newRound = round !== roundId;
    if (newRound || broken.length < impacts.length) {
      round = roundId;
      impacts.length = 0;
      buildings.forEach((b) => {
        b.destroyed = false;
      });
    }
    rubble.count = piecesPerBuilding * broken.length;
    let changed = false,
      added = false;
    for (let slot = 0; slot < broken.length; slot++) {
      const id = broken[slot],
        fresh = !impacts[slot];
      if (fresh) {
        impacts[slot] = { start: seconds, settled: false };
        buildings[id].destroyed = true;
        added = true;
        // Effects only for buildings that fall now, not when a guest catches up.
        if (!immediate && !newRound) onCollapse?.(buildings[id]);
      }
      const impact = impacts[slot];
      if (impact.settled) continue;
      const elapsed = immediate || newRound ? 2 : seconds - impact.start;
      layouts[id].forEach((p, j) => {
        const t = T.MathUtils.clamp((elapsed - p.delay) / 0.7, 0, 1);
        const index = slot * piecesPerBuilding + j;
        transform.position.set(
          T.MathUtils.lerp(p.x, p.toX, t),
          T.MathUtils.lerp(p.height, p.pile + p.thickness * 0.52, t * t),
          T.MathUtils.lerp(p.z, p.toZ, t),
        );
        transform.scale.set(p.width, p.thickness, p.depth);
        transform.rotation.set(
          p.tilt * t,
          p.yaw + p.twist * t,
          -p.tilt * t,
          "YXZ",
        );
        transform.updateMatrix();
        rubble.setMatrixAt(index, transform.matrix);
        if (fresh) rubble.setColorAt(index, color.setHex(p.color));
      });
      impact.settled = elapsed >= 0.87;
      changed = true;
    }
    if (changed) rubble.instanceMatrix.needsUpdate = true;
    if (added) rubble.instanceColor.needsUpdate = true;
  };
}
