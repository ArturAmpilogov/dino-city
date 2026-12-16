import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { addSnow } from "./shading.js";
import { PARK_TREES, inPark } from "./parks.js";
import mapData from "./map-data.json";
import { prepare, near } from "./footprint.js";
// LONDON29 WORLD: London trees are the bare planes alone, no Yerevan park
// rows, snow or LED strings (no evidence for them; Request 23).
const LONDON = typeof location !== "undefined" && new URLSearchParams(location.search).get("map") === "london";
// DC35 PARKFIX: Paris keeps its own trees; the Yerevan park rows and park
// exclusions (parks.js coordinates) would stand on the Trocadero ice rink.
const PARIS = typeof location !== "undefined" && new URLSearchParams(location.search).get("map") === "paris";

const SKIP_DRAW = 1e9;
// A small solid bark square in the twig atlas's top-left corner: the far
// and district trunks sample it, so they draw in the crown batch.
const BARK_TEXEL = [1.5 / 1024, 1.5 / 512]; // DataTexture: v 0 is canvas row 0

// Street trees in December: the square's planes and ashes stand bare, with a
// few dry leaves left and snow caught on top of the branches after the 8 Dec
// storm. Each tree is a 3D trunk and limbs (bark) plus upright alpha cards of
// a procedural twig texture (crown). Three variants, two draw calls each.
const BARK = [104, 96, 84]; // twig grey-brown, as plane twigs in winter
// PLAYER-19 TREE. Mature London planes, as on Vazgen Sargsyan street and in
// the two parks: a tall, clean, mottled trunk (cream, olive and grey bark
// plates), two or three leaders and long limbs arching out over the walks,
// bare twig fans with seed balls and a little snow. Plus snow-capped blue
// spruces in clusters. Every tree has three looks, picked per frame:
//   near: trunk, leaders, limbs and twigs in 3D, 34 twig cards;
//   far: trunk and leaders only, 12 big twig cards (about a seventh of near);
//   none: out of the view.
// A tree shorter than FAR_PIXELS on screen (CSS pixels) is far.
const FAR_PIXELS = 260,
  // Shorter than this (CSS pixels), the district look: a thin trunk and
  // four crossed crown cards, about 40 indices (the district and high views).
  DIST_PIXELS = 70,
  VIEW_MARGIN = 10,
  // Apex height (m) at scale 1, per kind.
  PLANE_HEIGHT = 13.2,
  FIR_HEIGHT = 8.6;
// Cool blue-white LED strings on the planes: most on the outer crown, the
// rest along the limbs. Points per tree; all trees in one draw.
const LIGHTS_OUTER = 14,
  LIGHTS_LIMB = 6;

// Plane bark: a procedural texture of flaking plates (olive grey, cream,
// grey-brown) with dark seams, also used as the bump map. The vertex colour
// is a linear multiplier: grimy and wet at the foot, clean higher up. The
// texture's top-left corner is pure white, for the snow round the foot.
function barkTexture() {
  const W = 256,
    H = 512,
    canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d");
  let seed = 9173;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  c.fillStyle = "#6f6b55";
  c.fillRect(0, 0, W, H);
  const tones = ["#8a8568", "#a9a17f", "#c4ba98", "#625d4a", "#77705a", "#929079", "#565141"];
  // Plates: irregular blobs, wrapped across the seam (u repeats round the trunk).
  for (let k = 0; k < 520; k++) {
    const x = rand() * W,
      y = rand() * H,
      r = 4 + 16 * rand() * rand() + 3,
      tone = tones[(rand() * tones.length) | 0];
    for (const dx of [-W, 0, W]) {
      c.fillStyle = tone;
      c.beginPath();
      const n = 7;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2,
          rr = r * (0.6 + 0.5 * rand());
        c.lineTo(x + dx + Math.cos(a) * rr * 0.75, y + Math.sin(a) * rr * 1.7);
      }
      c.closePath();
      c.fill();
      c.strokeStyle = "rgba(40,36,28,0.22)";
      c.lineWidth = 0.8;
      c.stroke();
    }
  }
  // Soften the plate edges, then the fine grain.
  c.filter = "blur(1.2px)";
  c.drawImage(canvas, 0, 0);
  c.filter = "none";
  for (let k = 0; k < 2500; k++) {
    c.fillStyle = rand() < 0.5 ? "rgba(30,28,22,0.18)" : "rgba(235,230,210,0.14)";
    c.fillRect(rand() * W, rand() * H, 1 + 2 * rand(), 1 + 3 * rand());
  }
  c.fillStyle = "#f4f7fb";
  c.fillRect(0, 0, 6, 6);
  const texture = new T.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
function paintBark(geometry, snowFrom = Infinity) {
  const pos = geometry.attributes.position,
    col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    // Wet grime and soil splash at the foot, clean bark above about 1.8 m.
    const clean = Math.min(1, Math.max(0, (y + 0.2) / 2));
    const k = i >= snowFrom ? 1 : 0.42 + 0.58 * clean;
    col.set([k, k * 0.98, k * 0.94], i * 3);
  }
  geometry.setAttribute("color", new T.BufferAttribute(col, 3));
  return geometry;
}
// A ragged ring of snow round the foot of the trunk (uv on the white texel).
function snowCollar(list, radius, sides) {
  const g = new T.CylinderGeometry(radius * 0.55, radius, 0.22, sides, 1, true);
  const p = g.attributes.position,
    uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getX(i), p.getZ(i)),
      w = 1 + 0.3 * Math.sin(a * 3 + 1) + 0.15 * Math.sin(a * 7);
    p.setXYZ(i, p.getX(i) * w, p.getY(i) + 0.02 + 0.05 * Math.sin(a * 5), p.getZ(i) * w);
    uv.setXY(i, 0.005, 0.995);
  }
  g.computeVertexNormals();
  list.push(g);
}

const up = new T.Vector3(0, 1, 0);
// A tapered tube from a to b (open ends), into a list.
function limb(list, a, b, wide, thin, sides) {
  const axis = b.clone().sub(a);
  const g = new T.CylinderGeometry(thin, wide, axis.length(), sides, 1, true);
  g.applyQuaternion(new T.Quaternion().setFromUnitVectors(up, axis.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  list.push(g);
}
// Upright twig cards (see twigAtlas): in the vertical plane at azimuth
// `angle`, from `inner` to `outer` metres off the trunk axis, y0 to y1.
function cards() {
  const coords = [],
    normals = [],
    colors = [],
    uv = [],
    indices = [];
  return {
    add(angle, inner, outer, y0, y1, half) {
      const ox = Math.sin(angle),
        oz = Math.cos(angle),
        start = coords.length / 3;
      for (const [s, t] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ]) {
        const r = inner + (outer - inner) * s;
        coords.push(ox * r, y0 + (y1 - y0) * t, oz * r);
        // Lit from the crown's centre outward and up: one rounded crown.
        const n = new T.Vector3(ox * (0.4 + 0.5 * s), 0.8, oz * (0.4 + 0.5 * s)).normalize();
        normals.push(n.x, n.y, n.z);
        const lit = 0.72 + 0.28 * t;
        colors.push(lit, lit, lit);
        uv.push(half * 0.5 + s * 0.5, 1 - t);
      }
      indices.push(start, start + 1, start + 3, start, start + 3, start + 2);
    },
    geometry() {
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(coords, 3));
      g.setAttribute("normal", new T.Float32BufferAttribute(normals, 3));
      g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
      g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
      g.setIndex(indices);
      g.computeBoundingSphere();
      return g;
    },
  };
}

// One plane variant at scale 1 (apex about 13 m, crown about 11 m across).
function buildPlane(variant) {
  let seed = 857 + variant * 751;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  let lightSeed = 61 + variant * 977;
  const lightRand = () => {
    lightSeed = (Math.imul(lightSeed, 1664525) + 1013904223) >>> 0;
    return lightSeed / 4294967296;
  };
  const V = (x, y, z) => new T.Vector3(x, y, z);
  const near = [],
    far = [],
    nearCards = cards(),
    farCards = cards(),
    rim = [],
    strand = [];
  const string = (a, b, n) => {
    for (let k = 0; k < n; k++) strand.push(a.clone().lerp(b, (k + lightRand()) / n));
  };
  // Trunk: a root flare sunk into the bed (raised beds never float it), a
  // gentle lean, the fork at 4.4 to 5.2 m.
  const lean = V((rand() - 0.5) * 0.5, 0, (rand() - 0.5) * 0.5);
  const base = V(0, -0.6, 0),
    knee = V(lean.x * 0.4, 2.2, lean.z * 0.4),
    fork = V(lean.x, 4.4 + 0.8 * rand(), lean.z);
  limb(near, base, V(0, 0.55, 0), 0.62, 0.36, 9);
  limb(near, V(0, 0.5, 0), knee, 0.36, 0.31, 9);
  limb(near, knee, fork, 0.31, 0.26, 8);
  limb(far, base, fork, 0.5, 0.26, 6);
  // Leaders: two or three, climbing and spreading in a vase.
  const leaders = 2 + (variant % 2 === 0 ? 1 : 0) + (rand() < 0.3 ? 1 : 0),
    a0 = rand() * 6.28;
  for (let l = 0; l < leaders; l++) {
    const a = a0 + (l / leaders) * 6.283 + (rand() - 0.5) * 0.5,
      sx = Math.sin(a),
      sz = Math.cos(a),
      spread = 1.3 + 0.6 * rand();
    const mid = fork.clone().add(V(sx * spread, 3.1 + rand(), sz * spread)),
      top = mid.clone().add(V(sx * (1 + 0.5 * rand()), 2.7 + 1.2 * rand(), sz * (1 + 0.5 * rand())));
    limb(near, fork, mid, 0.22, 0.16, 7);
    limb(near, mid, top, 0.16, 0.07, 6);
    limb(far, fork, mid, 0.22, 0.15, 4);
    limb(far, mid, top, 0.15, 0.07, 3);
    string(fork, mid, 1);
    // Limbs off the leader: long, then arching out and up at the tip.
    const limbs = 4 + (rand() < 0.5 ? 1 : 0);
    for (let k = 0; k < limbs; k++) {
      const t = 0.15 + (k / limbs) * 0.85,
        from = t < 0.5 ? fork.clone().lerp(mid, t * 2) : mid.clone().lerp(top, (t - 0.5) * 2),
        b = a + (k % 2 ? 1 : -1) * (0.55 + 0.5 * rand()),
        reach = (2.6 - 1.2 * t) * (0.85 + 0.35 * rand()),
        elbow = from.clone().add(V(Math.sin(b) * reach * 0.6, 0.35 + 0.4 * rand(), Math.cos(b) * reach * 0.6)),
        tip = from.clone().add(V(Math.sin(b) * reach, 1.1 + 0.9 * rand() - 0.3 * (1 - t), Math.cos(b) * reach));
      limb(near, from, elbow, 0.1 - 0.03 * t, 0.07, 5);
      limb(near, elbow, tip, 0.07, 0.035, 4);
      string(from, tip, 1);
      // Twigs and the fan cards that continue them.
      for (const side of [-1, 1]) {
        const c = b + side * (0.4 + 0.4 * rand()),
          twig = tip.clone().add(V(0.6 * Math.sin(c), 0.35 + 0.3 * rand(), 0.6 * Math.cos(c)));
        limb(near, tip, twig, 0.035, 0.012, 3);
        const r = Math.hypot(tip.x, tip.z);
        nearCards.add(
          Math.atan2(tip.x, tip.z) + side * 0.3 * rand(),
          Math.max(0.1, r * 0.45),
          r + 1.7 + 0.6 * rand(),
          elbow.y - 0.2,
          tip.y + 1.9 + 0.6 * rand(),
          (k + (side > 0 ? 1 : 0)) % 2,
        );
        const out = r + 1.4;
        for (let q = 0; q < 2; q++)
          rim.push(V(Math.sin(c) * out * (0.75 + 0.25 * lightRand()), tip.y + 1.2 * lightRand(), Math.cos(c) * out * (0.75 + 0.25 * lightRand())));
      }
    }
    // The far crown: four big cards per leader standing in for its limbs.
    const R = Math.hypot(top.x, top.z) + 2.6;
    for (let q = 0; q < 4; q++) {
      const c = a + (q - 1.5) * 0.75;
      farCards.add(c, 0.2, R + 0.3 * q, fork.y + 1.2, top.y + 1.6, q % 2);
    }
    nearCards.add(a + 0.4, 0.05, Math.hypot(top.x, top.z) + 1.4, top.y - 1.2, top.y + 1.9, l % 2);
    nearCards.add(a - 1.2, 0.05, Math.hypot(top.x, top.z) + 1.2, top.y - 1.0, top.y + 1.7, (l + 1) % 2);
  }
  // The snow ring goes last, so its vertices are the tail of the buffer.
  const barkCount = (list) => list.reduce((n, g) => n + (g.index ? g.index.count : g.attributes.position.count), 0);
  const nearSnowFrom = barkCount(near.map((g) => g.toNonIndexed()));
  if (!LONDON) snowCollar(near, 0.95, 10);
  const farSnowFrom = barkCount(far.map((g) => g.toNonIndexed()));
  if (!LONDON) snowCollar(far, 0.95, 6);
  // District look: the trunk to the fork as a three-sided strut, and the
  // crown as two crossed planes of twig cards over its full width.
  const dist = [];
  limb(dist, base, fork.clone().add(V(0, 2.5, 0)), 0.45, 0.2, 3);
  const distTrunk = paintBark(mergeGeometries(dist.map((g) => g.toNonIndexed())));
  dist.forEach((g) => g.dispose());
  const distCards = cards(),
    crownR = 5.4,
    a1 = rand() * 3;
  for (const a of [a1, a1 + Math.PI / 2])
    for (const side of [0, Math.PI]) distCards.add(a + side, 0, crownR, fork.y + 0.6, PLANE_HEIGHT + 0.8, side ? 1 : 0);
  const trunk = paintBark(mergeGeometries(near.map((g) => g.toNonIndexed())), nearSnowFrom),
    farTrunk = paintBark(mergeGeometries(far.map((g) => g.toNonIndexed())), farSnowFrom);
  near.forEach((g) => g.dispose());
  far.forEach((g) => g.dispose());
  return { trunk, farTrunk, distTrunk, crown: nearCards.geometry(), farCrown: farCards.geometry(), distCrown: distCards.geometry(), rim, strand, lightRand };
}

// Snow-dusted blue spruces at scale 1 (about 8.6 m), two variants. Each
// whorl is a ring of drooping branch fronds of uneven length and angle (a
// low wedge from the trunk out to a lowered tip), so the outline is ragged
// and layered, not a stack of cones. Snow lies in patches on the upper
// faces; the undersides stay dark blue-green.
function buildFir(variant) {
  let seed = 4409 + variant * 313;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pos = [],
    col = [];
  const NEEDLE = [0.03, 0.075, 0.06],
    NEEDLE_LIT = [0.06, 0.13, 0.1],
    SNOW = [0.62, 0.68, 0.76],
    BARKC = [0.06, 0.045, 0.035];
  const tri = (a, b, c, color) => {
    pos.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) col.push(...color);
  };
  // A frond from the trunk at height y, azimuth a, length r, droop d.
  function frond(y, a, r, d, w, snowy, lit) {
    const ca = Math.cos(a),
      sa = Math.sin(a),
      side = (t) => [Math.sin(a + t), Math.cos(a + t)];
    const root = [0, y, 0],
      tip = [sa * r, y - d, ca * r],
      [lx, lz] = side(w),
      [rx, rz] = side(-w),
      mid = 0.62 * r,
      left = [lx * mid, y - d * 0.45 + 0.08, lz * mid],
      right = [rx * mid, y - d * 0.45 + 0.08, rz * mid],
      under = [sa * mid * 0.8, y - d * 0.75 - 0.35, ca * mid * 0.8];
    const top = snowy ? SNOW : lit;
    tri(root, left, tip, rand() < 0.75 ? top : lit);
    tri(root, tip, right, rand() < 0.75 ? top : lit);
    tri(left, under, tip, NEEDLE);
    tri(tip, under, right, NEEDLE);
    tri(root, under, left, NEEDLE);
    tri(root, right, under, NEEDLE);
  }
  function tree(whorls, perWhorl, far) {
    // Trunk, a dark stub showing under the lowest whorl.
    const h = 0.9;
    for (let k = 0; k < 5; k++) {
      const a0 = (k / 5) * Math.PI * 2,
        a1 = ((k + 1) / 5) * Math.PI * 2,
        r = 0.16;
      const p0 = [Math.sin(a0) * r, -0.4, Math.cos(a0) * r],
        p1 = [Math.sin(a1) * r, -0.4, Math.cos(a1) * r],
        q0 = [p0[0] * 0.6, h, p0[2] * 0.6],
        q1 = [p1[0] * 0.6, h, p1[2] * 0.6];
      tri(p0, p1, q1, BARKC);
      tri(p0, q1, q0, BARKC);
    }
    for (let w = 0; w < whorls; w++) {
      const f = w / whorls,
        y = 0.8 + f * 7.1 + (rand() - 0.5) * 0.2,
        n = Math.max(4, Math.round(perWhorl * (1 - 0.55 * f))),
        twist = rand() * 6.28;
      for (let k = 0; k < n; k++) {
        const a = twist + (k / n) * Math.PI * 2 + (rand() - 0.5) * 0.5,
          r = (2.3 * (1 - f) + 0.35) * (0.75 + 0.45 * rand()),
          d = r * (0.45 + 0.25 * rand()),
          snowy = rand() < 0.3 + 0.3 * f;
        frond(y, a, r, d, far ? 0.45 : 0.2 + 0.1 * rand(), snowy, rand() < 0.5 ? NEEDLE_LIT : NEEDLE);
      }
    }
    // The leader.
    frond(8.1, 0, 0.12, -0.9, 1.2, rand() < 0.5, NEEDLE_LIT);
  }
  const build = (whorls, perWhorl, far) => {
    pos.length = col.length = 0;
    tree(whorls, perWhorl, far);
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(col, 3));
    // Soft, rounded shading: normals point out from the axis and up, as on
    // a dense crown, rather than per facet.
    const n = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i],
        z = pos[i + 2],
        l = Math.hypot(x, 0.9, z);
      n[i] = x / l;
      n[i + 1] = 0.9 / l;
      n[i + 2] = z / l;
    }
    g.setAttribute("normal", new T.BufferAttribute(n, 3));
    g.computeBoundingSphere();
    return g;
  };
  // District: one ragged whorl stack of six fronds per three levels.
  return { trunk: build(13 + variant, 12, false), farTrunk: build(6, 7, true), distTrunk: build(3, 5, true) };
}

export function plantStreetTrees(scene, sites) {
  // PLAYER-17 PARK: the parks' own rows replace the map's scattered park
  // trees, so paths, basins and monuments stay clear. The caller's array is
  // updated in place (it may use it for collision).
  if (!LONDON && !PARIS) {
    const keep = sites.filter((t) => !inPark(t[0], t[2], -1.5));
    // Pavilions the map has inside the parks keep a clear ring.
    const huts = mapData.buildings.filter((b) => inPark(b.p[0], b.p[1], -30)).map((b) => prepare(b.p));
    for (const [x, z, s, kind] of PARK_TREES)
      if (!huts.some((h) => near(h, x, z, 2.5)) && keep.every((t) => Math.hypot(t[0] - x, t[2] - z) > 3.5))
        keep.push(kind ? [x, 0, z, s, kind] : [x, 0, z, s]);
    sites.length = 0;
    sites.push(...keep);
  }
  const twigs = twigAtlas();
  const crownMaterial = new T.MeshStandardMaterial({
    map: twigs,
    vertexColors: true,
    alphaTest: 0.5,
    alphaToCoverage: true,
    side: T.DoubleSide,
    roughness: 1,
    envMapIntensity: 0.4,
  });
  crownMaterial.name = "street-tree-crown";
  const barkMap = barkTexture();
  const bark = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, map: barkMap, bumpMap: barkMap, bumpScale: 3 });
  bark.name = "street-tree-bark";
  // Snow on the top of the limbs; none on the trunk below the fork.
  addSnow(bark, "plane-bark", 4.6);
  const needles = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: T.DoubleSide });
  needles.name = "street-tree-fir";
  const crowns = [],
    lights = [],
    lightRanges = new Map(),
    shadowSets = [];
  const pose = new T.Object3D();
  const place = (x, y, z, size, i) => {
    pose.position.set(x, y, z);
    pose.rotation.y = i * 2.399;
    pose.scale.setScalar(size);
    pose.updateMatrix();
    return pose.matrix;
  };
  // PLAYER-20 FALL: a tree the dinosaur's body walks, runs or rides
  // through tips over about its foot, away from the hit, and lies there
  // until the street resets. `fallen` maps a site (the array in `sites`)
  // to its fall; tilt() turns a standing tree's matrix into the fallen one.
  const fallen = new Map(),
    _axis = new T.Vector3(),
    _rot = new T.Matrix4(),
    _move = new T.Matrix4();
  let falling = 0, // trees still moving
    fallDirty = false;
  const fallAngle = (f, now) => {
    const t = now - f.start;
    if (t < f.span) return f.max * (t / f.span) * (t / f.span);
    const u = t - f.span;
    // A short bounce as the crown hits the ground, then still.
    if (u < 0.9) return f.max - 0.06 * Math.exp(-5 * u) * Math.abs(Math.sin(13 * u));
    f.done = true;
    return f.max;
  };
  const tilt = (site, m) => {
    const f = fallen.get(site);
    if (!f || f.angle <= 0) return m;
    _axis.set(f.dz, 0, -f.dx);
    _rot.makeRotationAxis(_axis, f.angle);
    _move.makeTranslation(site[0], site[1], site[2]).multiply(_rot);
    _rot.makeTranslation(-site[0], -site[1], -site[2]);
    _move.multiply(_rot);
    return m.premultiply(_move);
  };
  const planes = sites.filter((t) => t[4] !== "fir"),
    firs = sites.filter((t) => t[4] === "fir");
  // Near: each plane variant draws its own trunk and crown (6 calls). Far
  // and district: every plane shares variant 0's look, trunk folded into the
  // crown batch (bark from a solid texel of the twig atlas), one call each.
  // Spruces: two near variants, one shared far and one district batch.
  const builds = [0, 1, 2].map((v) => buildPlane(v));
  const groups = builds.map((build, v) => ({ build, list: planes.filter((_, i) => i % 3 === v) }));
  const withBarkTexel = (trunkGeometry, crownGeometry) => {
    const t = trunkGeometry.clone(),
      uv = t.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, BARK_TEXEL[0], BARK_TEXEL[1]);
    const c = crownGeometry.toNonIndexed();
    const g = mergeGeometries([t, c]);
    t.dispose();
    c.dispose();
    g.computeBoundingSphere();
    return g;
  };
  const kinds = [];
  const batch = (geometry, material, n, name) => {
    const m = new T.InstancedMesh(geometry, material, Math.max(1, n));
    m.instanceMatrix.setUsage(T.DynamicDrawUsage);
    // Shadows come from the shared shadow-only batches below.
    m.castShadow = false;
    m.receiveShadow = true;
    m.count = 0;
    m.visible = false;
    m.frustumCulled = false;
    m.name = name;
    scene.add(m);
    return m;
  };
  const planeFar = batch(withBarkTexel(builds[0].farTrunk, builds[0].farCrown), crownMaterial, planes.length, "street-tree-far"),
    planeDist = batch(withBarkTexel(builds[0].distTrunk, builds[0].distCrown), crownMaterial, planes.length, "street-tree-district");
  for (const { build, list } of groups) {
    const { trunk, crown, rim, strand, lightRand } = build;
    // An even pick of each list, the same for each tree of the variant.
    const pick = (src, n) => {
      const a = src.slice();
      for (let k = a.length - 1; k > 0; k--) {
        const j = (lightRand() * (k + 1)) | 0;
        [a[k], a[j]] = [a[j], a[k]];
      }
      return a.slice(0, n);
    };
    const points = [...pick(rim, LIGHTS_OUTER), ...pick(strand, LIGHTS_LIMB)];
    list.forEach((site, i) => {
      const [x, y, z, size] = site;
      const m = place(x, y, z, size, i);
      lightRanges.set(site, { start: lights.length, points, base: m.clone() });
      for (const point of points) lights.push(point.clone().applyMatrix4(m));
    });
    kinds.push({
      list,
      height: PLANE_HEIGHT,
      view: list.map(() => -1),
      looks: [
        [batch(trunk, bark, list.length, "street-tree-near"), batch(crown, crownMaterial, list.length, "street-tree-near")],
        [planeFar],
        [planeDist],
      ],
    });
  }
  if (planes.length) shadowSets.push({ shape: builds[0].distCrown, material: crownMaterial, list: planes });
  if (firs.length) {
    const fir = [buildFir(0), buildFir(1)];
    const firFar = batch(fir[0].farTrunk, needles, firs.length, "street-tree-far"),
      firDist = batch(fir[0].distTrunk, needles, firs.length, "street-tree-district");
    for (let v = 0; v < 2; v++) {
      const list = firs.filter((_, i) => i % 2 === v);
      if (!list.length) continue;
      kinds.push({
        list,
        height: FIR_HEIGHT,
        view: list.map(() => -1),
        looks: [[batch(fir[v].trunk, needles, list.length, "street-tree-near")], [firFar], [firDist]],
      });
    }
    shadowSets.push({ shape: fir[0].distTrunk, material: needles, list: firs });
  }
  const meshes = [...new Set(kinds.flatMap((k) => k.looks.flat()))];

  // Sorts every tree into near, far, district or not drawn (kind.view 1, 2,
  // 3, 0) before the scene is culled, with this frame's camera. Matrices are
  // rewritten only when some tree's look changes, so the extra renders of
  // the post-processing pass find nothing to change.
  const frustum = new T.Frustum(),
    viewProjection = new T.Matrix4(),
    ball = new T.Sphere();
  function relod(camera, renderer) {
    const e = camera.matrixWorld.elements,
      height = renderer.domElement.clientHeight || 800,
      perMetre = (height * camera.zoom) / (2 * Math.tan((camera.fov * Math.PI) / 360));
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProjection);
    let changed = fallDirty;
    fallDirty = false;
    for (const kind of kinds)
      kind.list.forEach((site, i) => {
        const [x, y, z, size] = site;
        const h = kind.height * size;
        ball.center.set(x, y + h / 2, z);
        // A fallen tree lies anywhere within its height of the foot.
        ball.radius = (fallen.has(site) ? h : h / 2) + VIEW_MARGIN;
        let view = 0;
        if (frustum.intersectsSphere(ball)) {
          const d = Math.hypot(x - e[12], y + h / 2 - e[13], z - e[14]),
            far = (h * perMetre) / FAR_PIXELS,
            dist = (h * perMetre) / DIST_PIXELS,
            was = kind.view[i];
          view = d > (was === 3 ? dist * 0.9 : dist) ? 3 : d > (was >= 2 ? far * 0.9 : far) ? 2 : 1;
        }
        if (view !== kind.view[i]) (kind.view[i] = view), (changed = true);
      });
    if (!changed) return;
    for (const mesh of meshes) mesh.count = 0;
    for (const kind of kinds)
      kind.list.forEach((site, i) => {
        const look = kind.view[i];
        if (!look) return;
        const [x, y, z, size] = site;
        const m = tilt(site, place(x, y, z, size, i));
        for (const mesh of kind.looks[look - 1]) mesh.setMatrixAt(mesh.count++, m);
      });
    for (const mesh of meshes) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
  const chained = scene.onBeforeRender;
  scene.onBeforeRender = function (renderer, sc, camera, target) {
    chained.call(this, renderer, sc, camera, target);
    knock();
    if (camera?.isPerspectiveCamera) relod(camera, renderer);
    for (const cull of shadowCulls) cull();
  };
  const shadowCulls = [],
    shadowRefresh = [];
  // Each kind's shadow in one draw, from its cheap far shape. Drawn only in
  // the shadow pass: the colour-pass draw range is empty, so three skips the
  // draw call. Only trees inside the sun's shadow box cast.
  let sun = null;
  for (const { shape: source, material, list } of shadowSets) {
    if (!list.length) continue;
    const shape = source.clone();
    shape.setDrawRange(SKIP_DRAW, 0);
    const bases = list.map(([x, y, z, size], i) => place(x, y, z, size, i).clone()),
      matrices = bases.map((m) => m.clone());
    const shadow = new T.InstancedMesh(shape, material, matrices.length);
    shadow.name = "crown-shadow";
    shadow.castShadow = true;
    shadow.receiveShadow = false;
    shadow.frustumCulled = false;
    shadow.onBeforeRender = (renderer, scene, camera, geometry) => geometry.setDrawRange(SKIP_DRAW, 0);
    shadow.onBeforeShadow = (renderer, object, camera, shadowCamera, geometry) => geometry.setDrawRange(0, Infinity);
    shadow.onAfterShadow = (renderer, object, camera, shadowCamera, geometry) => geometry.setDrawRange(SKIP_DRAW, 0);
    const centres = matrices.map((m) => new T.Vector3().setFromMatrixPosition(m));
    let lastBox = "";
    // A fall moves this batch's matrices and shadow centres; recull.
    shadowRefresh.push((all) => {
      let moved = false;
      list.forEach((site, i) => {
        if (!all && !fallen.has(site)) return;
        matrices[i].copy(bases[i]);
        tilt(site, matrices[i]);
        centres[i].setFromMatrixPosition(matrices[i]);
        if (fallen.has(site)) {
          // The crown's middle, not the foot, for the shadow box test.
          const f = fallen.get(site);
          centres[i].x += f.dx * 5 * Math.sin(f.angle);
          centres[i].z += f.dz * 5 * Math.sin(f.angle);
        }
        moved = true;
      });
      if (moved) lastBox = "";
    });
    const box = new T.Frustum(),
      boxMatrix = new T.Matrix4(),
      probe = new T.Sphere();
    shadowCulls.push(() => {
      sun ??= (() => {
        let found = null;
        scene.traverse((o) => {
          if (!found && o.isDirectionalLight && o.castShadow) found = o;
        });
        return found ?? false;
      })();
      if (!sun || !sun.castShadow) return;
      const cam = sun.shadow.camera,
        e = cam.matrixWorld.elements;
      const key = [e[12], e[13], e[14]].map((v) => Math.round(v / 3)).join(",") + ":" + cam.right + ":" + cam.top;
      if (key === lastBox) return;
      lastBox = key;
      boxMatrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      box.setFromProjectionMatrix(boxMatrix);
      let n = 0;
      centres.forEach((c, i) => {
        probe.center.set(c.x, c.y + 7, c.z);
        probe.radius = 13;
        if (box.intersectsSphere(probe)) shadow.setMatrixAt(n++, matrices[i]);
      });
      shadow.count = n;
      shadow.visible = n > 0;
      shadow.instanceMatrix.needsUpdate = true;
    });
    scene.add(shadow);
    crowns.push(shadow);
  }
  let lightPoints = null;
  if (lights.length && !LONDON) scene.add((lightPoints = treeLights(lights)));

  // Each frame: which trees the dinosaur's body is passing through, and the
  // trees still falling. The body is a capsule along its heading (hips and
  // chest, not the swinging tail), and the dinosaur must be moving: standing
  // next to a tree, or roaring at it, does not fell it.
  let body = null,
    lastX = 0,
    lastZ = 0,
    lastT = -1,
    speed = 0;
  // The fall clock stops while the game is paused; felling is allowed only
  // in live play (not the intro, sleep, the result or a pause): see gate().
  let clock = 0,
    lastReal = -1,
    running = true,
    felling = false;
  const BODY_BACK = 4.5,
    BODY_FRONT = 3.5,
    BODY_RADIUS = 2.4,
    _p = new T.Vector3();
  // Starts a standing tree's fall along (ux, uz), from the fall clock `now`.
  function fell(site, ux, uz, now) {
    const ul = Math.hypot(ux, uz) || 1;
    const h = (site[4] === "fir" ? FIR_HEIGHT : PLANE_HEIGHT) * (site[3] ?? 1);
    fallen.set(site, {
      start: now,
      dx: ux / ul,
      dz: uz / ul,
      angle: 0,
      // Taller trees take longer to come down; they rest on the crown.
      span: 0.9 + 0.045 * h,
      max: site[4] === "fir" ? 1.5 : 1.42,
      done: false,
    });
    falling++;
  }
  function knock() {
    const real = performance.now() / 1000;
    if (running && lastReal >= 0) clock += Math.min(0.1, real - lastReal);
    lastReal = real;
    const now = clock;
    if (body && !(running && felling)) lastT = -1;
    else if (body) {
      const x = body.position.x,
        z = body.position.z,
        dt = lastT < 0 ? 0 : now - lastT;
      if (dt > 0) {
        const step = Math.hypot(x - lastX, z - lastZ);
        // A teleport (respawn, a new round) is not a charge through a row.
        speed = step > 8 ? 0 : speed + (step / dt - speed) * Math.min(1, dt * 8);
      }
      const vx = dt > 0 ? x - lastX : 0,
        vz = dt > 0 ? z - lastZ : 0;
      lastX = x;
      lastZ = z;
      lastT = now;
      // Moving now, not just turning on the spot or easing to a stop.
      const pace = dt > 0 ? Math.hypot(vx, vz) / dt : 0;
      if (speed > 0.8 && pace > 1 && body.visible !== false) {
        // The body's axis is its direction of travel (mounted or on foot).
        const vl = Math.hypot(vx, vz) || 1,
          fx = vx / vl,
          fz = vz / vl;
        for (const site of sites) {
          if (fallen.has(site)) continue;
          const dx = site[0] - x,
            dz = site[2] - z;
          if (Math.abs(dx) > 10 || Math.abs(dz) > 10) continue;
          const along = Math.max(-BODY_BACK, Math.min(BODY_FRONT, dx * fx + dz * fz)),
            ox = dx - fx * along,
            oz = dz - fz * along,
            off = Math.hypot(ox, oz);
          if (off > BODY_RADIUS + 0.35 * (site[3] ?? 1)) continue;
          // Away from the body, mostly the way it is going.
          let ux = 0.65 * (vx / vl) + 0.35 * (off > 0.01 ? ox / off : fx),
            uz = 0.65 * (vz / vl) + 0.35 * (off > 0.01 ? oz / off : fz);
          fell(site, ux, uz, now);
        }
      }
    }
    if (!falling) return;
    falling = 0;
    for (const [site, f] of fallen) {
      if (f.done) continue;
      f.angle = fallAngle(f, now);
      if (!f.done) falling++;
      // Lights go down with their tree.
      const r = lightRanges.get(site);
      if (r && lightPoints) {
        const pos = lightPoints.geometry.attributes.position,
          m = tilt(site, r.base.clone());
        r.points.forEach((point, k) => {
          _p.copy(point).applyMatrix4(m);
          pos.setXYZ(r.start + k, _p.x, _p.y, _p.z);
        });
        pos.needsUpdate = true;
      }
    }
    fallDirty = true;
    for (const refresh of shadowRefresh) refresh(false);
  }
  // Wiring for arena.js: the dinosaur to follow, and the street reset.
  crowns.follow = (object) => {
    body = object;
    lastT = -1;
  };
  crowns.gate = (run, fell) => {
    running = run;
    felling = fell;
  };
  // DC46 STREET: a landed stomp at (x, z) fells every standing tree within
  // `radius` of it, outward from the impact, stationary landings included.
  // arena.js calls this from the replicated landing event on every peer; the
  // direction depends only on the site and the impact, so peers agree. The
  // fall clock is per peer, like the run-through falls.
  crowns.stomp = (x, z, radius) => {
    let n = 0;
    sites.forEach((site, i) => {
      if (fallen.has(site)) return;
      const dx = site[0] - x,
        dz = site[2] - z,
        d = Math.hypot(dx, dz);
      if (d > radius + 0.35 * (site[3] ?? 1)) return;
      // A tree right under the foot falls its own fixed way.
      if (d > 0.05) fell(site, dx, dz, clock);
      else fell(site, Math.cos(i * 2.399), Math.sin(i * 2.399), clock);
      n++;
    });
    return n;
  };
  crowns.reset = () => {
    if (!fallen.size) return;
    for (const site of fallen.keys()) {
      const r = lightRanges.get(site);
      if (!r || !lightPoints) continue;
      const pos = lightPoints.geometry.attributes.position;
      r.points.forEach((point, k) => {
        _p.copy(point).applyMatrix4(r.base);
        pos.setXYZ(r.start + k, _p.x, _p.y, _p.z);
      });
      pos.needsUpdate = true;
    }
    fallen.clear();
    falling = 0;
    fallDirty = true;
    for (const refresh of shadowRefresh) refresh(true);
    lastT = -1;
  };
  crowns.fallen = () => fallen.size;
  // QA: felled trees and their fall state.
  scene.userData.treeFall = {
    count: () => fallen.size,
    moving: () => falling,
    nearest: (x, z) => sites.filter((t) => !fallen.has(t)).sort((a, b) => Math.hypot(a[0] - x, a[2] - z) - Math.hypot(b[0] - x, b[2] - z))[0],
    list: () =>
      [...fallen].map(([t, f]) => {
        // The highest lamp of this tree, and its farthest from the foot.
        const r = lightRanges.get(t),
          pos = lightPoints?.geometry.attributes.position;
        let top = 0,
          reach = 0;
        if (r && pos)
          for (let k = 0; k < r.points.length; k++) {
            top = Math.max(top, pos.getY(r.start + k));
            reach = Math.max(reach, Math.hypot(pos.getX(r.start + k) - t[0], pos.getZ(r.start + k) - t[2]));
          }
        return [t[0], t[2], f.angle, f.dx, f.dz, top, reach];
      }) };
  return crowns;
}

// All the street-tree lights as one batch of GPU points: a hot cool-white
// core with a soft blue halo, at least a few pixels wide so distant trees
// still sparkle, twinkling from the clock with no per-frame CPU work.
function treeLights(list) {
  const position = new Float32Array(list.length * 3),
    phase = new Float32Array(list.length);
  let seed = 3307;
  list.forEach((p, i) => {
    position.set([p.x, p.y, p.z], i * 3);
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    phase[i] = seed / 4294967296;
  });
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(position, 3));
  geometry.setAttribute("aPhase", new T.BufferAttribute(phase, 1));
  geometry.computeBoundingSphere();
  const uniforms = T.UniformsUtils.merge([
    T.UniformsLib.fog,
    { uTime: { value: 0 }, uViewport: { value: 800 }, uPixelRatio: { value: 1 } },
  ]);
  const material = new T.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute float aPhase;
      uniform float uTime;
      uniform float uViewport;
      uniform float uPixelRatio;
      varying float vGlow;
      #include <fog_pars_vertex>
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        // Half a metre toward the eye, so the twigs a lamp hangs on never
        // hide it in the depth test.
        mvPosition.xyz *= max(0.0, 1.0 - 0.5 / length(mvPosition.xyz));
        // A 0.24 m glow card. At play distance it is never under 6 CSS
        // pixels; far away (the district view) the floor drops to 1.5 px and
        // the lamp dims, so distant trees glint instead of turning to blobs.
        float px = 0.24 * projectionMatrix[1][1] * 0.5 * uViewport / -mvPosition.z;
        float near = smoothstep(1.0, 4.0, px / uPixelRatio);
        // Far trees also keep only a third of their lamps, so the overlapping
        // halos of a whole crown do not add up to a white puff.
        if (aPhase > mix(0.3, 1.0, near)) {
          gl_PointSize = 0.0;
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        gl_PointSize = clamp(px, mix(1.5, 6.0, near) * uPixelRatio, 40.0);
        vGlow = (0.75 + 0.25 * sin(uTime * 1.9 + aPhase * 40.0)) * mix(0.4, 1.0, near);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying float vGlow;
      #include <fog_pars_fragment>
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float core = smoothstep(0.5, 0.12, d);
        float halo = exp(-d * d * 5.0) * 0.6;
        if (core + halo < 0.01) discard;
        // A cool white point with an ice-blue halo, bright enough to read
        // against the daylight sky and pale facades.
        vec3 color = (vec3(0.8, 0.9, 1.0) * core * 6.0 + vec3(0.42, 0.62, 1.0) * halo) * vGlow;
        #ifdef USE_FOG
          #ifdef FOG_EXP2
            float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          #else
            float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
          #endif
          // Additive light fades out in haze rather than turning haze-coloured;
          // squared, so it holds through the near haze at play distance.
          color *= 1.0 - fogFactor * fogFactor;
        #endif
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    fog: true,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  const points = new T.Points(geometry, material);
  points.name = "street-tree-lights";
  const size = new T.Vector2(),
    start = performance.now();
  points.onBeforeRender = (renderer) => {
    uniforms.uViewport.value = renderer.getDrawingBufferSize(size).y;
    uniforms.uPixelRatio.value = renderer.getPixelRatio();
    uniforms.uTime.value = ((performance.now() - start) / 1000) % 3600;
  };
  return points;
}

// Two bare twig fans side by side, 512 px each: a limb enters at the bottom
// left and forks up and out into ever finer twigs. Snow lies along the top of
// the near-level branches; a few dry leaves hang on. Mipmaps are built here so
// that the alpha-tested twigs keep their coverage with distance instead of
// thinning to nothing (the crown would vanish at 40 m otherwise).
function twigAtlas() {
  const W = 1024,
    H = 512,
    canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d");
  c.lineCap = "round";
  let seed = 4021;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const snowStrokes = [],
    leaves = [];
  function grow(ox, x, y, angle, length, width, depth) {
    // Bend a little on the way; keep inside this half with a small margin.
    const bend = (rand() - 0.5) * 0.35;
    let ex = x + Math.cos(angle) * length,
      ey = y + Math.sin(angle) * length;
    ex = Math.min(ox + 506, Math.max(ox + 6, ex));
    ey = Math.max(6, ey);
    const mx = (x + ex) / 2 - Math.sin(angle) * length * bend * 0.3,
      my = (y + ey) / 2 + Math.cos(angle) * length * bend * 0.3;
    const shade = 0.85 + rand() * 0.3;
    c.strokeStyle = `rgb(${(BARK[0] * shade) | 0},${(BARK[1] * shade) | 0},${(BARK[2] * shade) | 0})`;
    c.lineWidth = width;
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(mx, my, ex, ey);
    c.stroke();
    // Snow settles on the upper side of branches that are not too steep.
    const level = 1 - Math.abs(Math.sin(angle));
    if (width > 1.6 && level > 0.25) snowStrokes.push([x, y, mx, my, ex, ey, width, level]);
    if (depth >= 6 || width < 0.9) {
      if (rand() < 0.1) leaves.push([ex, ey]);
      return;
    }
    const kids = depth < 2 ? 2 : 2 + (rand() < 0.45 ? 1 : 0);
    for (let k = 0; k < kids; k++) {
      const spread = (k - (kids - 1) / 2) * (0.5 + rand() * 0.35);
      // Children lean back toward vertical: planes and ashes grow upward.
      const toward = -Math.PI / 2 - angle;
      grow(ox, ex, ey, angle + spread + toward * 0.18, length * (0.68 + rand() * 0.14), width * 0.66, depth + 1);
    }
  }
  for (const ox of [0, 512]) {
    // The limb itself, then side shoots from along it.
    grow(ox, ox + 26, H - 4, -Math.PI / 2 + 0.62 + rand() * 0.15, 150, 11, 0);
    grow(ox, ox + 90, H - 70, -Math.PI / 2 + 0.15 + rand() * 0.2, 120, 7, 1);
    grow(ox, ox + 150, H - 120, -0.35 - rand() * 0.2, 110, 6, 1);
    grow(ox, ox + 60, H - 30, -Math.PI / 2 - 0.1, 90, 5, 2);
  }
  // Snow: a thinner white line along the top edge of each level branch.
  c.strokeStyle = "#f2f5fa";
  for (const [x, y, mx, my, ex, ey, width, level] of snowStrokes) {
    const lift = width * 0.42;
    c.lineWidth = Math.max(1, width * 0.55 * level);
    c.beginPath();
    c.moveTo(x, y - lift);
    c.quadraticCurveTo(mx, my - lift, ex, ey - lift);
    c.stroke();
  }
  // Plane seed balls on thin stalks, and a few dry leaves still hanging on.
  for (const [x, y] of leaves) {
    if (rand() < 0.65) {
      c.strokeStyle = "#5d5040";
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + 1, y + 9);
      c.stroke();
      c.fillStyle = rand() < 0.5 ? "#6a5232" : "#7b6040";
      c.beginPath();
      c.arc(x + 1, y + 12, 4.2, 0, Math.PI * 2);
      c.fill();
    } else {
      c.fillStyle = rand() < 0.5 ? "#8a6a3a" : "#a07c48";
      c.beginPath();
      c.ellipse(x, y + 3, 2.6, 4, rand() * Math.PI, 0, Math.PI * 2);
      c.fill();
    }
  }

  c.fillStyle = `rgb(${BARK[0]},${BARK[1]},${BARK[2]})`;
  c.fillRect(0, 0, 4, 4);
  // Level 0 from the canvas; transparent pixels take the bark colour so that
  // filtering never darkens or lightens the twig edges.
  const level0 = c.getImageData(0, 0, W, H).data;
  for (let i = 0; i < level0.length; i += 4)
    if (level0[i + 3] < 8) {
      level0[i] = BARK[0];
      level0[i + 1] = BARK[1];
      level0[i + 2] = BARK[2];
      level0[i + 3] = 0;
    }
  const CUT = 0.5 * 255;
  const coverage = (a) => {
    let n = 0;
    for (let i = 3; i < a.length; i += 4) if (a[i] >= CUT) n++;
    return n / (a.length / 4);
  };
  const target = coverage(level0);
  const mipmaps = [{ data: level0, width: W, height: H }];
  let prev = mipmaps[0];
  while (prev.width > 1 || prev.height > 1) {
    const w = Math.max(1, prev.width >> 1),
      h = Math.max(1, prev.height >> 1),
      data = new Uint8ClampedArray(w * h * 4),
      alphas = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let r = 0,
          g = 0,
          b = 0,
          a = 0;
        for (let dy = 0; dy < 2; dy++)
          for (let dx = 0; dx < 2; dx++) {
            const sx = Math.min(prev.width - 1, x * 2 + dx),
              sy = Math.min(prev.height - 1, y * 2 + dy),
              j = (sy * prev.width + sx) * 4,
              pa = prev.data[j + 3] + 1;
            r += prev.data[j] * pa;
            g += prev.data[j + 1] * pa;
            b += prev.data[j + 2] * pa;
            a += pa;
          }
        const i = (y * w + x) * 4;
        data[i] = r / a;
        data[i + 1] = g / a;
        data[i + 2] = b / a;
        alphas[y * w + x] = a / 4 - 1;
      }
    // Scale alpha so the share of pixels passing the alpha test stays the
    // same as at full size (coverage-preserving mipmaps).
    const sorted = Float32Array.from(alphas).sort().reverse(),
      k = Math.min(sorted.length - 1, Math.floor(target * sorted.length)),
      scale = sorted[k] > 1 ? Math.min(8, CUT / sorted[k]) : 1;
    for (let p = 0; p < alphas.length; p++) data[p * 4 + 3] = alphas[p] * scale;
    prev = { data, width: w, height: h };
    mipmaps.push(prev);
  }
  const texture = new T.DataTexture(level0, W, H);
  texture.mipmaps = mipmaps;
  texture.generateMipmaps = false;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.magFilter = T.LinearFilter;
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
