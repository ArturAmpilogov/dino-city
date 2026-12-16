// Bakes the procedural tyrannosaur into public/models/dino.bin, so phones
// load a small file instead of building the mesh at startup.
// Run after any change to the builder in dinosaur.js (and bump BAKE_VERSION):
//   node tools/bake-dino.mjs
import { writeFileSync, mkdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import * as T from "three";

// No images in Node: the builder only needs texture objects to exist.
T.TextureLoader.prototype.load = () => new T.Texture();
const { makeTyrannosaur, encodeTyrannosaurGeometry, BAKE_VERSION } = await import("../dinosaur.js");

const started = performance.now();
const dino = makeTyrannosaur({ procedural: true });
const [mesh, shadow] = dino.children;
const bones = mesh.skeleton.bones.length;
blendHandClaws(mesh.geometry);
const main = encodeTyrannosaurGeometry(mesh.geometry, bones),
  proxy = encodeTyrannosaurGeometry(shadow.geometry, bones);
// Visible mesh, then the shadow proxy (see dinosaur.js).
const raw = new Uint8Array(main.length + proxy.length);
raw.set(main);
raw.set(proxy, main.length);
const packed = gzipSync(raw, { level: 9 });
const out = fileURLToPath(new URL("../public/models/dino.bin", import.meta.url));
mkdirSync(new URL("../public/models/", import.meta.url), { recursive: true });
writeFileSync(out, packed);
const s = dino.userData.stats;
console.log(
  `dino.bin v${BAKE_VERSION}: ${s.vertices} vertices, ${s.triangles} triangles, ${s.bones} bones, ` +
    `${(raw.length / 1024).toFixed(0)} KiB raw, ${(packed.length / 1024).toFixed(0)} KiB gzipped, ` +
    `${Math.round(performance.now() - started)} ms`,
);

// The hand claws are separate tubes pushed into the digit ends, so their
// dark keratin met the skin along the line where the two surfaces cross.
// Here the claw roots take the digit's skin colour and fade to keratin over
// a short distance, and the digit tip darkens toward the claw, so the change
// is a soft gradient with no seam. Model units, bind pose; the geometry and
// triangle count are untouched.
function blendHandClaws(geo) {
  const P = geo.attributes.position,
    C = geo.attributes.color,
    K = geo.attributes.skin;
  const KERATIN = 0.32;
  const smooth = (x, a, b) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  // The end ring of each digit, where its claw comes out (see the arm in dinosaur.js).
  const roots = [];
  for (const s of [-1, 1]) for (const f of [-1, 1]) roots.push(new T.Vector3(s * (1.09 + f * 0.07), 3.555, 3.215));
  const p = new T.Vector3();
  const near = (i) => {
    p.fromBufferAttribute(P, i);
    if (p.y < 3.0 || p.y > 3.8 || p.z < 3.0 || Math.abs(p.x) < 0.9 || Math.abs(p.x) > 1.3) return null;
    let best = Infinity,
      k = 0;
    roots.forEach((r, j) => {
      const d = r.distanceTo(p);
      if (d < best) [best, k] = [d, j];
    });
    return { d: best, k, claw: Math.abs(K.getX(i) - KERATIN) < 0.01 };
  };
  // Per root: the digit skin colour just behind the tip, and the claw root colour.
  const skin = roots.map(() => [0, 0, 0, 0]),
    horn = roots.map(() => [0, 0, 0, 0]);
  for (let i = 0; i < P.count; i++) {
    const n = near(i);
    if (!n || n.d > 0.12) continue;
    const acc = n.claw ? horn[n.k] : skin[n.k];
    acc[0] += C.getX(i);
    acc[1] += C.getY(i);
    acc[2] += C.getZ(i);
    acc[3]++;
  }
  const mean = (a) => new T.Color(a[0] / a[3], a[1] / a[3], a[2] / a[3]);
  const skinC = skin.map(mean),
    hornC = horn.map(mean),
    c = new T.Color(),
    tmpC = new T.Color();
  let changed = 0;
  for (let i = 0; i < P.count; i++) {
    const n = near(i);
    if (!n || n.d > 0.16) continue;
    c.fromBufferAttribute(C, i);
    if (n.claw) {
      // Only the root zone fades: a mid-tone between skin and keratin where
      // it leaves the digit, full keratin over the outer three quarters.
      const w = smooth(n.d, 0.035, 0.075);
      c.lerp(tmpC.copy(skinC[n.k]).lerp(hornC[n.k], 0.5), 1 - w);
      K.setX(i, KERATIN * (0.5 + 0.5 * w));
    } else {
      // The digit's last ring darkens toward the claw.
      const w = 0.45 * (1 - smooth(n.d, 0.03, 0.085));
      if (w <= 0) continue;
      c.lerp(hornC[n.k], w);
    }
    C.setXYZ(i, c.r, c.g, c.b);
    changed++;
  }
  // Taper the digit's end: its last ring closes in toward the claw root and
  // the ring before it a little, so the outline steps down smoothly instead
  // of ending in a collar. Hands are far below the dart band.
  let tapered = 0;
  for (let i = 0; i < P.count; i++) {
    const n = near(i);
    if (!n || n.claw || n.d > 0.075) continue;
    const f = n.d < 0.05 ? 0.78 : 1 - 0.22 * (1 - smooth(n.d, 0.05, 0.075));
    p.fromBufferAttribute(P, i).sub(roots[n.k]).multiplyScalar(f).add(roots[n.k]);
    P.setXYZ(i, p.x, p.y, p.z);
    tapered++;
  }
  C.needsUpdate = K.needsUpdate = P.needsUpdate = true;
  console.log(`hand digits: ${tapered} end-ring vertices tapered`);
  console.log(`hand claws: ${changed} vertices blended`);
}
