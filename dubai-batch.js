// DC43 BATCH: merge the static tile meshes of dubai-ground.js and
// dubai-life.js into one indexed mesh per (parent, material, shadow flags,
// render order). Each original tile keeps its bounding sphere and its
// `visible` flag, which the lane's own update() still sets by distance. Every
// frame batch.update(camera) tests those tiles against the camera frustum and,
// only when the visible set changes, packs their index ranges into the merged
// index buffer and uploads that span. One draw per batch instead of one per
// tile.
//
// Tiles that already share one attribute set (dubai-ground tileSoup/
// tileIndexed) keep sharing it, so in-place attribute edits (the signal lens
// recolouring) still show. Tiles with their own attributes are concatenated.
// Skipped: instanced, skinned, morphing, multi-material or grouped geometry,
// lines/points, anything with a local transform (it may move), signs, and
// any batch of a single mesh.
//
// batchStatic(roots, { margin }) -> { update(camera), meshes, stats }
import * as T from "three";

const SKIP = /sign/i;
const _frustum = new T.Frustum(),
  _pv = new T.Matrix4(),
  _sphere = new T.Sphere();

function eligible(o) {
  if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.isBatchedMesh) return false;
  if (Array.isArray(o.material) || !o.material) return false;
  if (SKIP.test(o.name ?? "")) return false;
  const g = o.geometry;
  if (!g?.attributes?.position || g.groups?.length || Object.keys(g.morphAttributes ?? {}).length) return false;
  // Only meshes with no local transform (vertices already placed): a mesh
  // with its own placement may be animated.
  if (!o.matrix.equals(_identity) || !o.position.equals(_zero) || o.quaternion.x || o.quaternion.y || o.quaternion.z || !o.scale.equals(_one))
    return false;
  if (o.onBeforeRender !== T.Object3D.prototype.onBeforeRender) return false;
  return true;
}
const _identity = new T.Matrix4(),
  _zero = new T.Vector3(),
  _one = new T.Vector3(1, 1, 1);

function sig(g) {
  return Object.keys(g.attributes)
    .sort()
    .map((k) => {
      const a = g.attributes[k];
      return `${k}:${a.itemSize}:${a.array.constructor.name}:${a.normalized ? 1 : 0}`;
    })
    .join("|");
}

// The index list a tile draws (absolute vertex ids in its own attributes).
function tileIndices(g) {
  const pos = g.attributes.position;
  const start = Math.max(0, g.drawRange.start);
  if (g.index) {
    const end = Math.min(g.index.count, start + (Number.isFinite(g.drawRange.count) ? g.drawRange.count : Infinity));
    return g.index.array.subarray(start, end);
  }
  const end = Math.min(pos.count, start + (Number.isFinite(g.drawRange.count) ? g.drawRange.count : Infinity));
  const out = new Uint32Array(end - start);
  for (let i = 0; i < out.length; i++) out[i] = start + i;
  return out;
}

export function batchStatic(roots, { margin = 0 } = {}) {
  const groups = new Map();
  const shareCount = new Map();
  const attrIds = new Map();
  const attrId = (a) => {
    if (!attrIds.has(a)) attrIds.set(a, attrIds.size);
    return attrIds.get(a);
  };
  const found = [];
  for (const root of roots) {
    if (!root?.isObject3D) continue;
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (eligible(o)) found.push(o);
    });
  }
  for (const o of found) {
    const p = o.geometry.attributes.position;
    shareCount.set(p, (shareCount.get(p) ?? 0) + 1);
  }
  for (const o of found) {
    const g = o.geometry,
      p = g.attributes.position,
      shared = shareCount.get(p) > 1;
    const key = [
      o.parent.id,
      o.material.id,
      o.castShadow ? 1 : 0,
      o.receiveShadow ? 1 : 0,
      o.renderOrder,
      o.layers.mask,
      shared ? `s${attrId(p)}` : "own",
      sig(g),
    ].join("/");
    let l = groups.get(key);
    if (!l) groups.set(key, (l = []));
    l.push(o);
  }

  const batches = [];
  let removed = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const first = list[0],
      parent = first.parent;
    const sharedAttrs = shareCount.get(first.geometry.attributes.position) > 1;
    const geo = new T.BufferGeometry();
    const chunks = [];
    if (sharedAttrs && list.every((o) => o.geometry.attributes.position === first.geometry.attributes.position)) {
      for (const [k, a] of Object.entries(first.geometry.attributes)) geo.setAttribute(k, a);
      for (const o of list) chunks.push(tileIndices(o.geometry));
    } else {
      // Concatenate each tile's attributes; offset its indices.
      let verts = 0;
      for (const o of list) verts += o.geometry.attributes.position.count;
      for (const k of Object.keys(first.geometry.attributes)) {
        const a0 = first.geometry.attributes[k];
        const out = new a0.array.constructor(verts * a0.itemSize);
        let at = 0;
        for (const o of list) {
          const a = o.geometry.attributes[k];
          out.set(a.array.subarray(0, a.count * a.itemSize), at);
          at += a.count * a.itemSize;
        }
        geo.setAttribute(k, new T.BufferAttribute(out, a0.itemSize, a0.normalized));
      }
      let base = 0;
      const pos = geo.attributes.position;
      for (const o of list) {
        const src = tileIndices(o.geometry);
        const out = new Uint32Array(src.length);
        for (let i = 0; i < src.length; i++) out[i] = src[i] + base;
        chunks.push(out);
        // DC46 PALMS: where this tile's vertices now live, so its builder
        // can still edit them (dubai-life.js hides smashed kiosks and
        // topples palms: positions and normals). DC51 PALM.
        o.userData.batched = { attr: pos, norm: geo.attributes.normal ?? null, base };
        base += o.geometry.attributes.position.count;
      }
    }
    let total = 0;
    for (const c of chunks) total += c.length;
    const index = new T.BufferAttribute(new Uint32Array(total), 1);
    index.setUsage(T.DynamicDrawUsage);
    geo.setIndex(index);
    geo.setDrawRange(0, 0);
    // Whole-batch bounds (raycasts, sort); culling is per tile below.
    // Tile spheres are world space (frustum tests); the box is parent space
    // like the vertices.
    const box = new T.Box3(),
      sb = new T.Box3();
    const tiles = list.map((o, i) => {
      const g = o.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      box.union(g.boundingSphere.getBoundingBox(sb));
      const s = g.boundingSphere.clone().applyMatrix4(o.matrixWorld);
      // DC51 PALM: a fallen palm reaches past its tile; the builder grows
      // this culling sphere (world space) through the link.
      if (o.userData.batched) o.userData.batched.sphere = s;
      return { o, s, idx: chunks[i], on: false };
    });
    geo.boundingBox = box;
    geo.boundingSphere = box.getBoundingSphere(new T.Sphere());
    const mesh = new T.Mesh(geo, first.material);
    mesh.name = `${first.name || "dubai"}-batch`;
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    mesh.renderOrder = first.renderOrder;
    mesh.layers.mask = first.layers.mask;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false; // identity, like the tiles it replaces
    mesh.visible = false;
    parent.add(mesh);
    for (const o of list) {
      parent.remove(o);
      removed++;
    }
    batches.push({ mesh, tiles, index, pad: first.castShadow ? margin : 0 });
  }

  function update(camera) {
    if (!camera) return;
    camera.updateMatrixWorld();
    _pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);
    for (const b of batches) {
      let changed = false;
      for (const t of b.tiles) {
        let on = t.o.visible;
        if (on) {
          _sphere.center.copy(t.s.center);
          _sphere.radius = t.s.radius + b.pad;
          on = _frustum.intersectsSphere(_sphere);
        }
        if (on !== t.on) {
          t.on = on;
          changed = true;
        }
      }
      if (!changed) continue;
      const arr = b.index.array;
      let n = 0;
      for (const t of b.tiles) {
        if (!t.on) continue;
        arr.set(t.idx, n);
        n += t.idx.length;
      }
      b.mesh.geometry.setDrawRange(0, n);
      b.mesh.visible = n > 0;
      if (n > 0) {
        b.index.clearUpdateRanges();
        b.index.addUpdateRange(0, n);
        b.index.needsUpdate = true;
      }
    }
  }

  const stats = { batches: batches.length, tilesMerged: removed };
  return { update, meshes: batches.map((b) => b.mesh), stats };
}
