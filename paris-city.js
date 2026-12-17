// PARIS DC35 WORLD: the Paris map's open spaces round the Haussmann blocks
// (city.js builds those from paris-map.json, tools/paris_map.py), the Champ
// de Mars beyond the tower and (paris-depth.js) the city past the far plane.
//
// Plan (Request 22): +x from the Trocadero through the tower, +z to the
// south-west, axis z 48; the Seine x 60..150; the tower (TOWER lane) at
// x 245; the gardens, the river, the forecourt and the tower's grounds are
// other lanes'. This file draws the Champ de Mars x 272..452 z -36..132:
// the long central lawns with their low hoop fences, the stabilised-sand
// walks, the plane-tree allees either side (their trees go into the map's
// tree list, so they are street-trees.js trees that fall like the others),
// cast-iron lanterns and green benches. Sources and dates are in
// review/paris-WORLD.md.
import * as T from "three";
import { pageMap } from "./site-url.js"; // LANG-URL: ?map=, London by default
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { buildDepth } from "./paris-depth.js";
import { buildCafe } from "./paris-cafe.js";

export const PARIS = pageMap() === "paris";

// The Champ de Mars as drawn here, game metres.
const CHAMP = { x0: 272, x1: 452, z0: -36, z1: 132 };
// Central lawns (pelouses), split by Avenue Joseph Bouvard's crossing.
const LAWNS = [
  [284, 356, 16, 80],
  [366, 452, 16, 80],
];
// Outer lawns beyond the allees, with groves.
const SIDE_LAWNS = [
  [284, 356, -32, -10],
  [366, 452, -32, -10],
  [284, 356, 106, 128],
  [366, 452, 106, 128],
];
// Plane-tree rows of the allees (Allee Thomy-Thierry north-east,
// Allee Adrienne-Lecouvreur south-west), 10 m apart so arena.js keeps both.
const ALLEE_ROWS = [-2, 8, 88, 98];
const TREE_STEP = 9.6;
// Other lanes' ground (keep street trees out of them).
const HERO = [
  [-255, 32, -105, 201], // gardens
  [50, 160, -900, 900], // Seine
  [-30, 50, -20, 72], // forecourt
  [160, 272, -38, 134], // the tower's grounds
];
const inBox = (b, x, z, pad = 0) => x >= b[0] - pad && x <= b[1] + pad && z >= b[2] - pad && z <= b[3] + pad;

/** True where a street tree must not stand. */
export function blocksTree(x, z) {
  if (HERO.some((b) => inBox(b, x, z))) return true;
  // The central lawns and their walks stay open down the axis.
  return x >= CHAMP.x0 && x <= CHAMP.x1 + 40 && z > 12 && z < 84;
}

const TIDIED = new WeakSet();
/**
 * Paris only, before anything reads the map (city.js calls it): adds the
 * Champ de Mars allee trees to the map's tree list. Idempotent per object.
 */
export function tidyParisMap(data) {
  if (TIDIED.has(data)) return data;
  TIDIED.add(data);
  const keep = [];
  for (let i = 0; i < data.trees.length; i += 2) {
    const x = data.trees[i],
      z = data.trees[i + 1];
    if (!(x >= CHAMP.x0 - 4 && x <= CHAMP.x1 + 40 && z >= CHAMP.z0 && z <= CHAMP.z1)) keep.push(x, z);
  }
  for (const z of ALLEE_ROWS)
    for (let x = CHAMP.x0 + 10; x <= CHAMP.x1 + 20; x += TREE_STEP) {
      // Gaps where Avenue Joseph Bouvard crosses.
      if (x > 354 && x < 368) continue;
      keep.push(Math.round(x * 10) / 10, z);
    }
  // A few trees in the outer lawns' groves.
  let seed = 5;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const [x0, x1, z0, z1] of SIDE_LAWNS)
    for (let k = 0; k < 4; k++) keep.push(Math.round((x0 + 8 + rnd() * (x1 - x0 - 16)) * 10) / 10, Math.round((z0 + 5 + rnd() * (z1 - z0 - 10)) * 10) / 10);
  data.trees = keep;
  return data;
}

function canvasTexture(size, draw, repeat = true) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  draw(c.getContext("2d"), size);
  const t = new T.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A flat rectangle with rounded ends at height y (x along, z across). */
function roundedRect(x0, x1, z0, z1, r, y, seg = 6) {
  const s = new T.Shape();
  r = Math.min(r, (x1 - x0) / 2, (z1 - z0) / 2);
  s.moveTo(x0 + r, z0);
  s.lineTo(x1 - r, z0);
  s.absarc(x1 - r, z0 + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x1, z1 - r);
  s.absarc(x1 - r, z1 - r, r, 0, Math.PI / 2, false);
  s.lineTo(x0 + r, z1);
  s.absarc(x0 + r, z1 - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x0, z0 + r);
  s.absarc(x0 + r, z0 + r, r, Math.PI, Math.PI * 1.5, false);
  const g = new T.ShapeGeometry(s, seg);
  // Shape is in x, y; lay it in x, z (y -> z) facing up.
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i), y, p.getY(i));
  g.index.array.reverse?.();
  g.computeVertexNormals();
  for (let i = 0; i < g.attributes.normal.count; i++) g.attributes.normal.setXYZ(i, 0, 1, 0);
  // World-planar uvs, 1 per 4 m.
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 4, p.getZ(i) / 4);
  return { geo: g, points: s.getPoints(seg) };
}

/** A kerb ribbon round a closed outline [Vector2 x,z], top at y, width w. */
function kerbRibbon(points, y, w) {
  const pos = [],
    idx = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i],
      b = points[(i + 1) % n];
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 1e-3) continue;
    const nx = (b.y - a.y) / L,
      nz = -(b.x - a.x) / L,
      base = pos.length / 3;
    // Top strip and the outer face down to the sand.
    pos.push(a.x, y, a.y, b.x, y, b.y, b.x + nx * w, y, b.y + nz * w, a.x + nx * w, y, a.y + nz * w);
    pos.push(a.x + nx * w, y, a.y + nz * w, b.x + nx * w, y, b.y + nz * w, b.x + nx * w, 0, b.y + nz * w, a.x + nx * w, 0, a.y + nz * w);
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    idx.push(base + 4, base + 6, base + 5, base + 4, base + 7, base + 6);
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Builds the Paris open spaces. Returns
 *   { root, footprints: prepared fixed outlines for collision (none: the
 *     lawns, lamps and benches are walked through or trampled),
 *     clutter: objects hidden in District view, blocksTree(x, z),
 *     update(dt, camera, dino) }.
 */
export function buildParis(scene, mobile) {
  const root = new T.Group();
  root.name = "paris-city";
  scene.add(root);
  let seed = 9;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  // ---- Ground: stabilised sand walks, lawns, the Bouvard crossing --------
  // Champ de Mars walks are pale ochre "sable stabilise" over grit, tyre and
  // foot worn, darker where wet.
  const sandTex = canvasTexture(256, (g, S) => {
    g.fillStyle = "#a99577";
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 9000; i++) {
      const v = rnd();
      g.fillStyle = v < 0.5 ? "rgba(84,72,56,0.35)" : v < 0.85 ? "rgba(206,190,160,0.4)" : "rgba(60,54,48,0.5)";
      const r = 0.4 + rnd() * 1.3;
      g.fillRect(rnd() * S, rnd() * S, r, r);
    }
    for (let i = 0; i < 26; i++) {
      g.fillStyle = `rgba(70,60,48,${0.05 + rnd() * 0.07})`;
      g.beginPath();
      g.ellipse(rnd() * S, rnd() * S, 10 + rnd() * 30, 5 + rnd() * 12, rnd() * 3, 0, Math.PI * 2);
      g.fill();
    }
  });
  const grassTex = canvasTexture(256, (g, S) => {
    g.fillStyle = "#4a5f39";
    g.fillRect(0, 0, S, S);
    const cols = ["#3c5230", "#58703f", "#6a7a47", "#45603a", "#7a8150"];
    g.lineCap = "round";
    for (let i = 0; i < 11000; i++) {
      const x = rnd() * S,
        y = rnd() * S,
        a = -Math.PI / 2 + (rnd() - 0.5) * 1.2,
        l = 1.5 + rnd() * 4;
      g.strokeStyle = cols[(rnd() * cols.length) | 0];
      g.globalAlpha = 0.35 + rnd() * 0.5;
      g.lineWidth = 0.6 + rnd() * 0.8;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.stroke();
    }
    g.globalAlpha = 1;
    // Winter wear: muddy patches.
    for (let i = 0; i < 10; i++) {
      g.fillStyle = `rgba(96,84,60,${0.08 + rnd() * 0.12})`;
      g.beginPath();
      g.ellipse(rnd() * S, rnd() * S, 6 + rnd() * 16, 4 + rnd() * 9, rnd() * 3, 0, Math.PI * 2);
      g.fill();
    }
  });
  const sandMat = new T.MeshStandardMaterial({ map: sandTex, roughness: 0.97 });
  const lawnMat = new T.MeshStandardMaterial({ map: grassTex, roughness: 0.95 });
  // Kerbs and the Bouvard asphalt share one vertex-coloured draw (TRIM 37).
  const stoneMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, side: T.DoubleSide });
  const tint = (g, hex) => {
    const c = new T.Color(hex),
      n = g.attributes.position.count,
      a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new T.BufferAttribute(a, 3));
    return g;
  };

  const sand = roundedRect(CHAMP.x0, CHAMP.x1 + 60, CHAMP.z0, CHAMP.z1, 2, 0.025, 2).geo;
  const sandMesh = new T.Mesh(sand, sandMat);
  sandMesh.receiveShadow = true;
  sandMesh.name = "paris-champ-sand";
  root.add(sandMesh);

  const lawnGeos = [],
    kerbGeos = [],
    lawnOutlines = [];
  for (const [x0, x1, z0, z1] of [...LAWNS, ...SIDE_LAWNS]) {
    const { geo, points } = roundedRect(x0, x1, z0, z1, LAWNS.some((l) => l[0] === x0 && l[2] === z0) ? 9 : 4, 0.11, 6);
    lawnGeos.push(geo);
    kerbGeos.push(tint(kerbRibbon(points, 0.12, 0.22), 0xb8b0a0));
    if (z0 === 16) lawnOutlines.push(points);
  }
  const lawns = new T.Mesh(mergeGeometries(lawnGeos), lawnMat);
  lawns.receiveShadow = true;
  lawns.name = "paris-champ-lawns";
  root.add(lawns);
  // Avenue Joseph Bouvard crossing the Champ between the lawns.
  const bouvard = roundedRect(356.5, 365.5, CHAMP.z0, CHAMP.z1, 0.1, 0.035, 1).geo;
  bouvard.deleteAttribute("uv");
  kerbGeos.push(tint(bouvard, 0x4a4b4e));
  const kerbs = new T.Mesh(mergeGeometries(kerbGeos), stoneMat);
  kerbs.receiveShadow = true;
  kerbs.name = "paris-champ-kerbs";
  root.add(kerbs);

  // ---- Low hoop fences (arceaux) round the central lawns ------------------
  // Dark green bent-tube hoops, about 0.4 m high: a coarse tube (they are
  // ankle height) and none on phones, where they are a pixel tall.
  const hoopGeo = new T.TorusGeometry(0.42, 0.02, 3, 4, Math.PI);
  const hoopMat = new T.MeshStandardMaterial({ color: 0x1f3326, roughness: 0.6, metalness: 0.3 });
  const hoopSpots = [];
  const HOOP = 0.9;
  for (const pts of mobile ? [] : lawnOutlines) {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i],
        b = pts[(i + 1) % pts.length],
        L = Math.hypot(b.x - a.x, b.y - a.y);
      const n = Math.floor(L / HOOP);
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        hoopSpots.push([a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, Math.atan2(b.y - a.y, b.x - a.x)]);
      }
    }
  }
  const hoops = new T.InstancedMesh(hoopGeo, hoopMat, Math.max(1, hoopSpots.length));
  hoops.count = hoopSpots.length;
  {
    const m = new T.Matrix4(),
      q = new T.Quaternion(),
      e = new T.Euler(),
      s = new T.Vector3(1, 1, 1),
      v = new T.Vector3();
    hoopSpots.forEach(([x, z, a], i) => {
      // Torus lies in x-y: stand it up along the edge direction.
      e.set(0, -a, 0);
      q.setFromEuler(e);
      m.compose(v.set(x, 0.1, z), q, s);
      hoops.setMatrixAt(i, m);
    });
  }
  hoops.name = "paris-champ-hoops";
  // TRIM 37: ankle-high hoops and benches are drawn only near the lawns
  // (their own visibility stays with the District view's clutter switch).
  const near = new T.Group();
  near.name = "paris-champ-near";
  near.add(hoops);
  root.add(near);

  // ---- Lanterns and benches along the allees ------------------------------
  // Paris park candelabra: a fluted dark-green cast-iron post on a round
  // base, a crook and a four-sided lantern with a warm (2700 K) lamp.
  const lampSpots = [];
  for (const z of [3, 93])
    for (let x = CHAMP.x0 + 14; x < CHAMP.x1 + 30; x += 19.2) {
      if (x > 352 && x < 370) continue;
      lampSpots.push([x, z]);
    }
  for (const x of [358, 364]) for (const z of [-20, 10, 86, 116]) lampSpots.push([x, z]);
  // TRIM 37: iron and glass are one instanced draw. A per-vertex `em` marks
  // the glass: it takes the warm emissive and loses the iron's metalness.
  // The glass prism faces outwards only; the frame and cap close its ends.
  // Past LAMP_FAR a coarse post and lantern replace the detailed casting,
  // and the far lamps stop casting shadows.
  const IRON = 0x1d2a22,
    GLASS = 0xffe2a8;
  const lampPiece = (g, hex, em) => {
    g = tint(g.index ? g.toNonIndexed() : g, hex);
    g.deleteAttribute("uv");
    g.setAttribute("em", new T.BufferAttribute(new Float32Array(g.attributes.position.count).fill(em), 1));
    return g;
  };
  const glassGeo = () => new T.CylinderGeometry(0.24, 0.16, 0.6, 4, 1, true).rotateY(Math.PI / 4).translate(0, 4.68, 0);
  const lampNearGeo = mergeGeometries([
    lampPiece(new T.CylinderGeometry(0.22, 0.3, 0.6, 8).translate(0, 0.3, 0), IRON, 0),
    lampPiece(new T.CylinderGeometry(0.06, 0.1, 3.6, 8).translate(0, 2.4, 0), IRON, 0),
    lampPiece(new T.CylinderGeometry(0.12, 0.12, 0.14, 8).translate(0, 4.2, 0), IRON, 0),
    lampPiece(new T.ConeGeometry(0.3, 0.32, 4).rotateY(Math.PI / 4).translate(0, 5.12, 0), IRON, 0),
    lampPiece(new T.SphereGeometry(0.06, 6, 4).translate(0, 5.32, 0), IRON, 0),
    lampPiece(new T.CylinderGeometry(0.2, 0.13, 0.08, 4).rotateY(Math.PI / 4).translate(0, 4.36, 0), IRON, 0),
    lampPiece(glassGeo(), GLASS, 1),
  ]);
  const lampFarGeo = mergeGeometries([
    lampPiece(new T.CylinderGeometry(0.08, 0.26, 4.36, 4, 1, true).rotateY(Math.PI / 4).translate(0, 2.18, 0), IRON, 0),
    lampPiece(new T.ConeGeometry(0.3, 0.38, 4, 1, true).rotateY(Math.PI / 4).translate(0, 5.17, 0), IRON, 0),
    lampPiece(glassGeo(), GLASS, 1),
  ]);
  const glow = { value: 2.4 };
  const lampMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.4, emissive: 0xffb860 });
  lampMat.name = "paris-champ-lamp";
  lampMat.onBeforeCompile = (s) => {
    s.uniforms.uGlow = glow;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float em;\nvarying float vEm;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvEm = em;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vEm;\nuniform float uGlow;")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - vEm;")
      .replace("vec3 totalEmissiveRadiance = emissive;", "vec3 totalEmissiveRadiance = emissive * vEm * uGlow;");
  };
  lampMat.customProgramCacheKey = () => "paris-champ-lamp-trim37";
  const lamps = new T.InstancedMesh(lampNearGeo, lampMat, lampSpots.length);
  {
    const m = new T.Matrix4();
    lampSpots.forEach(([x, z], i) => {
      m.makeTranslation(x, 0, z);
      lamps.setMatrixAt(i, m);
    });
  }
  lamps.castShadow = !mobile;
  lamps.name = "paris-champ-lamps";
  root.add(lamps);
  // Soft halos: one point sprite per lantern (additive, one draw).
  const haloTex = canvasTexture(
    64,
    (g, S) => {
      const r = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
      r.addColorStop(0, "rgba(255,214,150,0.9)");
      r.addColorStop(0.25, "rgba(255,180,100,0.35)");
      r.addColorStop(1, "rgba(255,160,80,0)");
      g.fillStyle = r;
      g.fillRect(0, 0, S, S);
    },
    false,
  );
  const haloPos = new Float32Array(lampSpots.length * 3);
  lampSpots.forEach(([x, z], i) => haloPos.set([x, 4.68, z], i * 3));
  const haloGeo = new T.BufferGeometry();
  haloGeo.setAttribute("position", new T.BufferAttribute(haloPos, 3));
  const halos = new T.Points(
    haloGeo,
    new T.PointsMaterial({
      map: haloTex,
      size: 3.2,
      sizeAttenuation: true,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      color: 0xffffff,
    }),
  );
  halos.name = "paris-champ-halos";
  root.add(halos);

  // Green slatted benches facing the lawns, between the lanterns.
  const benchSpots = [];
  for (const [z, ry] of [[12.5, Math.PI], [83.5, 0]])
    for (let x = CHAMP.x0 + 23.6; x < CHAMP.x1 + 20; x += 19.2) {
      if (x > 350 && x < 372) continue;
      benchSpots.push([x, z, ry]);
    }
  const benchParts = [
    new T.BoxGeometry(1.8, 0.06, 0.45).translate(0, 0.45, 0),
    new T.BoxGeometry(1.8, 0.4, 0.05).rotateX(-0.2).translate(0, 0.72, -0.22),
    new T.BoxGeometry(0.06, 0.45, 0.5).translate(-0.82, 0.22, 0),
    new T.BoxGeometry(0.06, 0.45, 0.5).translate(0.82, 0.22, 0),
  ];
  const benches = new T.InstancedMesh(
    mergeGeometries(benchParts.map((g) => g.toNonIndexed())),
    new T.MeshStandardMaterial({ color: 0x2c4a34, roughness: 0.7, metalness: 0.2 }),
    benchSpots.length,
  );
  {
    const m = new T.Matrix4(),
      q = new T.Quaternion(),
      s = new T.Vector3(1, 1, 1),
      v = new T.Vector3(),
      up = new T.Vector3(0, 1, 0);
    benchSpots.forEach(([x, z, ry], i) => {
      q.setFromAxisAngle(up, ry);
      m.compose(v.set(x, 0, z), q, s);
      benches.setMatrixAt(i, m);
    });
  }
  benches.name = "paris-champ-benches";
  near.add(benches);
  // Box round the hoops and benches, and round the lamps, for the LOD.
  const boxOf = (pts) => pts.reduce((b, [x, z]) => [Math.min(b[0], x), Math.max(b[1], x), Math.min(b[2], z), Math.max(b[3], z)], [Infinity, -Infinity, Infinity, -Infinity]);
  const nearBox = boxOf([...hoopSpots, ...benchSpots]),
    lampBox = boxOf(lampSpots);
  const boxDist = (b, x, z) => Math.hypot(Math.max(b[0] - x, 0, x - b[1]), Math.max(b[2] - z, 0, z - b[3]));
  const NEAR_FAR = mobile ? 55 : 80,
    LAMP_FAR = mobile ? 60 : 90;
  let lampsFar = false;

  // ---- The city past the far plane (paris-depth.js) ----------------------
  // Real rooflines, street walls and landmarks round the tower, depth
  // compressed inside the street camera's far plane; two draws.
  const depth = buildDepth(scene, mobile);

  // ---- DC41 CAFE: the café corner and the Place's planted centre ---------
  // (paris-cafe.js): Le Malakoff, Carette and Café Kléber on the wedge at
  // the fork, the Métro entrance and the monument; two draws, near only.
  let cafe = null;
  try {
    cafe = buildCafe(scene, mobile);
  } catch (e) {
    console.warn("paris cafe", e);
  }

  // Lantern flicker is the only motion: warm lamps breathe a little.
  let t = 0;
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)");
  function update(dt, camera, dino) {
    depth.update(dt, camera, dino);
    if (cafe)
      try {
        cafe.update(dt, camera);
      } catch (e) {
        console.warn("paris cafe", e);
        cafe = null;
      }
    if (camera) {
      const cx = camera.position.x,
        cz = camera.position.z;
      near.visible = boxDist(nearBox, cx, cz) < NEAR_FAR;
      const f = boxDist(lampBox, cx, cz) > LAMP_FAR + (lampsFar ? -6 : 6);
      if (f !== lampsFar) {
        lampsFar = f;
        lamps.geometry = f ? lampFarGeo : lampNearGeo;
        lamps.castShadow = !mobile && !f;
      }
    }
    if (reduced?.matches) return;
    t += Math.min(dt, 0.1);
    glow.value = 2.4 + 0.12 * Math.sin(t * 2.3) * Math.sin(t * 0.7);
  }

  return {
    root,
    footprints: [],
    clutter: [hoops, benches, halos, depth.root, ...(cafe ? [cafe.root] : [])],
    blocksTree,
    update,
  };
}
