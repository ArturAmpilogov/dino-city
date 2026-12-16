// DC34 STATION: the London Eye's boarding station and river pier, for the
// ?map=london scene. Visual only (no physics, no state): buildStation(scene,
// mobile) is called once by arena.js and returns the Group it added.
//
// Contract coordinates (review/CODEX.md Request 23): x east, z south, land
// y = 0, the Thames between x = 60 and 150 (surface y = -1.6). The Eye's hub
// is (153, 41, -45), axis X, rim radius 39 (lowest rim point y = 2); its pods
// sweep x 150.5..155.5 and the wheel may break free and roll north (-z)
// along that band (DC34 SIM/EYE), so nothing here stands in x 149.8..156.3
// below the rim: the boarding strip and the wheel's runaway path stay open,
// and the dinosaur walks everywhere (nothing here blocks it).
//
// What is drawn, from the reference photos (original geometry, no branding):
//  - a glass boarding pavilion along the land side of the rim (x 157..162.5):
//    white steel posts and mullions, a green-tinted glass roof on white ribs
//    that runs out as a canopy towards the rim, timber-clad booths inside,
//    lit ceiling bars and stainless queue rails;
//  - two elevated white drive platforms, one either side of the rim, on
//    round white columns with angular undersides, railings, a spiral stair
//    and yellow drive machinery (motor housings, arms, tyre bogies) reaching
//    in towards the rim;
//  - a magenta pop-up ticket tent with belt-post queue lanes and people in
//    winter coats, and a free-standing lane sign;
//  - blue boat-ticket boards on white frames and a timber kiosk at the head
//    of a white lattice covered gangway down to a floating pontoon
//    (x 132..141) with a glazed waiting room, pink roof band, fenders,
//    railings, guide piles and lifebuoys;
//  - black Victorian lamp standards with warm lanterns.
//
// Cost: every part is merged per cluster (land, river) into one opaque and
// one glass mesh, so at most 4 draw calls, each frustum-culled as a whole;
// no textures, no shadow casting (a dark contact patch is baked under the
// platforms). Phones get fewer mullions, treads, people and lattice bars.

import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const EYE = { x: 153, y: 41, z: -45, r: 39 };
const SURFACE = -1.6;
// Rim height above the ground at z (the lower arc), for the drive bogies.
const rimY = (z) => EYE.y - Math.sqrt(Math.max(0, EYE.r * EYE.r - (z - EYE.z) ** 2));

// ---- palette (sRGB hex; Color converts to linear) -----------------------
const C = {
  white: 0xeef1f2,
  whiteShade: 0xc9cfd3,
  steel: 0xa9b0b6,
  chrome: 0xd5dade,
  dark: 0x26292d,
  tread: 0x4a4f55,
  granite: 0x8e8c88,
  slab: 0xb9b6ae,
  timber: 0x4b3527,
  timberLine: 0x2b1d14,
  yellow: 0xf2b705,
  yellowDark: 0xb98a06,
  tyre: 0x111214,
  magenta: 0xc4146e,
  magentaDark: 0x8c0d4e,
  pink: 0xe2367f,
  belt: 0xb3123f,
  blue: 0x1f5aa6,
  blueLight: 0x6fa8dc,
  sky: 0x9fc6e8,
  hull: 0x2a2f36,
  fender: 0x0d0d0f,
  orange: 0xe8590c,
  lamp: 0x101214,
  skin: [0xe0b090, 0xb07850, 0x7a4f35, 0xf0c8a8],
  coats: [0x14161b, 0x2e2219, 0x18222b, 0x3a1518, 0x2a2a2e, 0x5a1a2a, 0x1f3a2a, 0x40362a],
  glass: 0x9cc9c0,
  glassRoof: 0x7fb5a5,
  glassPod: 0xa8c8d8,
};
const WARM = [1.6, 1.15, 0.7];
const COOL = [1.3, 1.4, 1.5];
const PINKGLOW = [0.9, 0.12, 0.45];

// ---- geometry builder -----------------------------------------------------
// Every part is non-indexed with colour, emissive (emis) and roughness per
// vertex, merged into one mesh per builder.
class Builder {
  constructor() {
    this.parts = [];
  }
  add(g, color, emis = [0, 0, 0], rough = 0.6) {
    g = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count,
      col = new T.Color(color),
      c = new Float32Array(n * 3),
      e = new Float32Array(n * 3),
      r = new Float32Array(n).fill(rough);
    for (let i = 0; i < n; i++) {
      c[i * 3] = col.r;
      c[i * 3 + 1] = col.g;
      c[i * 3 + 2] = col.b;
      e[i * 3] = emis[0];
      e[i * 3 + 1] = emis[1];
      e[i * 3 + 2] = emis[2];
    }
    g.setAttribute("color", new T.BufferAttribute(c, 3));
    g.setAttribute("emis", new T.BufferAttribute(e, 3));
    g.setAttribute("rough", new T.BufferAttribute(r, 1));
    g.clearGroups();
    this.parts.push(g);
    return this;
  }
  // Axis-aligned box from two corners.
  box(x0, y0, z0, x1, y1, z1, color, emis, rough) {
    const g = new T.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    return this.add(g, color, emis, rough);
  }
  // Box by centre and size, turned `ry` about Y.
  boxC(cx, cy, cz, sx, sy, sz, color, emis, rough, ry = 0) {
    const g = new T.BoxGeometry(sx, sy, sz);
    if (ry) g.rotateY(ry);
    g.translate(cx, cy, cz);
    return this.add(g, color, emis, rough);
  }
  // Cylinder from point a to b ([x, y, z]), radius r (or [ra, rb]).
  rod(a, b, r, seg, color, emis, rough, open = false) {
    const [ra, rb] = Array.isArray(r) ? r : [r, r];
    const d = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
      len = d.length();
    if (len < 1e-4) return this;
    const g = new T.CylinderGeometry(rb, ra, len, seg, 1, open);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()));
    g.translate(a[0], a[1], a[2]);
    return this.add(g, color, emis, rough);
  }
  // A polyline of rods (handrails, chords).
  line(pts, r, seg, color, emis, rough) {
    for (let k = 0; k + 1 < pts.length; k++) this.rod(pts[k], pts[k + 1], r, seg, color, emis, rough);
    return this;
  }
  // A profile in the x-y plane ([[x, y], ...]) extruded along z from z0 to z1.
  prismZ(profile, z0, z1, color, emis, rough) {
    const g = new T.ExtrudeGeometry(new T.Shape(profile.map(([x, y]) => new T.Vector2(x, y))), {
      depth: z1 - z0,
      bevelEnabled: false,
    });
    g.translate(0, 0, z0);
    return this.add(g, color, emis, rough);
  }
  // A flat quad from four corners, both faces.
  quad(p, color, emis, rough) {
    const g = new T.BufferGeometry();
    const tri = [p[0], p[1], p[2], p[0], p[2], p[3], p[0], p[2], p[1], p[0], p[3], p[2]];
    g.setAttribute("position", new T.BufferAttribute(new Float32Array(tri.flat()), 3));
    g.computeVertexNormals();
    return this.add(g, color, emis, rough);
  }
  geometry() {
    return this.parts.length ? mergeGeometries(this.parts, false) : null;
  }
}

// MeshStandardMaterial reading per-vertex emissive and roughness.
function stationMaterial(glass) {
  const m = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: glass ? 0.06 : 0.6,
    metalness: glass ? 0.25 : 0.08,
    transparent: glass,
    opacity: glass ? 0.34 : 1,
    depthWrite: !glass,
    side: glass ? T.DoubleSide : T.FrontSide,
  });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec3 emis;\nattribute float rough;\nvarying vec3 vEmis;\nvarying float vRough;",
      )
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvEmis = emis;\nvRough = rough;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vEmis;\nvarying float vRough;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vRough;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vEmis;");
  };
  m.customProgramCacheKey = () => (glass ? "dc34-station-glass" : "dc34-station");
  return m;
}

// ---- small shared pieces --------------------------------------------------
function rnd(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// A standing person in a winter coat, facing `ry` (0 = +z), ~1.75 m.
function person(b, x, z, ry, r, y = 0, mobile = false) {
  const coat = C.coats[Math.floor(r() * C.coats.length)],
    skin = C.skin[Math.floor(r() * C.skin.length)],
    s = 0.92 + r() * 0.16,
    c = Math.cos(ry),
    sn = Math.sin(ry);
  const at = (u, w) => [x + u * c + w * sn, z - u * sn + w * c];
  // legs
  for (const u of [-0.1, 0.1]) {
    const [px, pz] = at(u, 0);
    b.boxC(px, y + 0.42 * s, pz, 0.13, 0.84 * s, 0.15, C.dark, undefined, 0.8, ry);
  }
  // coat (a little flared), arms
  b.boxC(x, y + 1.12 * s, z, 0.46, 0.62 * s, 0.28, coat, undefined, 0.85, ry);
  b.boxC(x, y + 0.86 * s, z, 0.5, 0.16 * s, 0.31, coat, undefined, 0.85, ry);
  if (!mobile)
    for (const u of [-0.29, 0.29]) {
      const [px, pz] = at(u, 0.02);
      b.boxC(px, y + 1.1 * s, pz, 0.11, 0.56 * s, 0.13, coat, undefined, 0.85, ry);
    }
  // scarf, head, hat or hair
  b.boxC(x, y + 1.46 * s, z, 0.3, 0.09, 0.22, r() < 0.5 ? C.pink : 0x8a1c1c, undefined, 0.9, ry);
  b.boxC(x, y + 1.6 * s, z, 0.2, 0.24, 0.22, skin, undefined, 0.7, ry);
  b.boxC(x, y + 1.75 * s, z, 0.22, 0.08, 0.24, r() < 0.35 ? C.magenta : 0x1b1b1b, undefined, 0.9, ry);
  // a shopping bag now and then
  if (r() < 0.3) {
    const [px, pz] = at(0.33, 0);
    b.boxC(px, y + 0.62 * s, pz, 0.08, 0.36, 0.3, r() < 0.5 ? 0xd9c6a1 : C.magentaDark, undefined, 0.9, ry);
  }
}

// Steel railing along a polyline at deck height y: posts, top and mid rails.
function railing(b, pts, y, mobile, h = 1.1, color = C.chrome) {
  const step = mobile ? 3 : 1.5;
  for (let k = 0; k + 1 < pts.length; k++) {
    const [ax, az] = pts[k],
      [bx, bz] = pts[k + 1],
      n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / step));
    for (let i = 0; i <= n; i++) {
      if (i === n && k + 2 < pts.length) continue;
      const t = i / n;
      b.rod([ax + (bx - ax) * t, y, az + (bz - az) * t], [ax + (bx - ax) * t, y + h, az + (bz - az) * t], 0.035, 4, color, undefined, 0.3);
    }
  }
  const at = (yy) => pts.map(([x, z]) => [x, y + yy, z]);
  b.line(at(h), 0.04, 5, color, undefined, 0.25);
  b.line(at(h * 0.5), 0.022, 4, color, undefined, 0.3);
  if (!mobile) b.line(at(0.12), 0.022, 4, color, undefined, 0.3);
}

// Glass infill between rails (into the glass builder).
function glassRail(g, pts, y, h = 1.0) {
  for (let k = 0; k + 1 < pts.length; k++) {
    const [ax, az] = pts[k],
      [bx, bz] = pts[k + 1];
    g.quad([[ax, y + 0.1, az], [bx, y + 0.1, bz], [bx, y + h, bz], [ax, y + h, az]], C.glass, undefined, 0.05);
  }
}

// Black Victorian lamp standard with a warm four-sided lantern.
function lampStandard(b, x, z, mobile) {
  b.rod([x, 0, z], [x, 0.55, z], [0.24, 0.2], 8, C.lamp, undefined, 0.5);
  b.rod([x, 0.55, z], [x, 3.6, z], [0.1, 0.07], mobile ? 6 : 8, C.lamp, undefined, 0.45);
  for (const y of [1.2, 3.3]) b.rod([x, y, z], [x, y + 0.12, z], 0.13, 8, C.lamp, undefined, 0.45);
  b.boxC(x, 3.72, z, 0.26, 0.12, 0.26, C.lamp, undefined, 0.45);
  b.rod([x, 3.78, z], [x, 4.32, z], [0.2, 0.27], mobile ? 6 : 8, C.dark, WARM, 0.3);
  b.rod([x, 4.32, z], [x, 4.6, z], [0.3, 0.06], 8, C.lamp, undefined, 0.45);
  b.rod([x, 4.6, z], [x, 4.85, z], 0.03, 4, C.lamp, undefined, 0.45);
}

// Belt-post queue barrier along a polyline: chrome posts, coloured belts.
function beltQueue(b, pts, mobile, belt = C.belt) {
  const step = 2.2;
  for (let k = 0; k + 1 < pts.length; k++) {
    const [ax, az] = pts[k],
      [bx, bz] = pts[k + 1],
      n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / step));
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        px = ax + (bx - ax) * t,
        pz = az + (bz - az) * t;
      b.rod([px, 0, pz], [px, 0.03, pz], 0.17, mobile ? 6 : 10, C.dark, undefined, 0.5);
      b.rod([px, 0.03, pz], [px, 0.98, pz], 0.03, mobile ? 4 : 6, C.chrome, undefined, 0.2);
    }
    b.rod([ax, 0.92, az], [bx, 0.92, bz], 0.026, 3, belt, undefined, 0.7);
  }
}

// ---- the pavilion ---------------------------------------------------------
const PAV = { x0: 157.0, x1: 162.5, z0: -64, z1: -26, h: 3.4, canopy: 156.35 };
function pavilion(b, g, mobile, r) {
  const { x0, x1, z0, z1, h, canopy } = PAV;
  // floor: pale slab with a dark border
  b.box(x0 - 0.2, 0, z0 - 0.2, x1 + 0.2, 0.08, z1 + 0.2, C.slab, undefined, 0.7);
  b.box(x0, 0.08, z0, x1, 0.1, z1, 0x7c7a75, undefined, 0.75);
  // warm light pools on the floor (cheap glow)
  for (let z = z0 + 3; z < z1 - 2; z += mobile ? 8 : 4)
    b.box(x0 + 1.2, 0.101, z, x1 - 1.2, 0.104, z + 1.6, 0x8c7a60, [0.12, 0.08, 0.04], 0.6);
  // posts: round white columns on both long sides
  const postStep = 6.33;
  for (let z = z0; z <= z1 + 1e-6; z += postStep)
    for (const x of [x0, x1]) b.rod([x, 0.08, z], [x, h + 0.25, z], 0.13, mobile ? 6 : 10, C.white, undefined, 0.35);
  // edge beams carrying the roof
  b.box(x1 - 0.15, h + 0.12, z0 - 0.1, x1 + 0.15, h + 0.42, z1 + 0.1, C.white, undefined, 0.35);
  b.box(x0 - 0.12, h + 0.32, z0 - 0.1, x0 + 0.12, h + 0.58, z1 + 0.1, C.white, undefined, 0.35);
  // roof ribs: white I-section beams out over the canopy, slightly rising
  const ribStep = mobile ? 3.2 : 1.6,
    yEast = h + 0.42,
    yWest = h + 0.75;
  for (let z = z0; z <= z1 + 1e-6; z += ribStep) {
    b.rod([x1 + 0.2, yEast, z], [canopy, yWest, z], 0.07, 4, C.white, undefined, 0.35);
    if (!mobile) b.rod([x1 + 0.2, yEast - 0.14, z], [canopy + 0.3, yWest - 0.12, z], 0.035, 3, C.whiteShade, undefined, 0.4);
  }
  // canopy tip beam and its slender props down to the posts line
  b.rod([canopy, yWest, z0 - 0.1], [canopy, yWest, z1 + 0.1], 0.1, 6, C.white, undefined, 0.35);
  for (let z = z0; z <= z1 + 1e-6; z += postStep) b.rod([x0, h + 0.4, z], [canopy + 0.15, yWest - 0.05, z], 0.05, 4, C.white, undefined, 0.35);
  // glass roof, green tinted, in two pitches
  g.quad([[x1 + 0.2, yEast + 0.08, z0], [canopy, yWest + 0.08, z0], [canopy, yWest + 0.08, z1], [x1 + 0.2, yEast + 0.08, z1]], C.glassRoof, [0.02, 0.05, 0.04], 0.05);
  // fritted glass bands on the roof (read as panes from the high camera)
  for (let z = z0 + 0.8; z < z1; z += mobile ? 3.2 : 1.6)
    b.box(x0 + 0.3, yEast + 0.2 + 0.0, z - 0.04, x1 - 0.3, yEast + 0.24, z + 0.04, C.whiteShade, undefined, 0.4);
  // lit ceiling bars under the roof
  for (let z = z0 + 2; z < z1 - 1; z += mobile ? 6 : 3)
    b.box(x0 + 0.8, h - 0.02, z, x1 - 0.8, h + 0.06, z + 0.25, C.white, COOL, 0.3);
  // glass walls: east face and both ends, mullions and transoms; doors
  const mull = mobile ? 3.2 : 1.6;
  const doors = [[-49, -45.5], [-36.5, -33]];
  const inDoor = (z) => doors.some(([a, c]) => z > a + 0.05 && z < c - 0.05);
  for (let z = z0; z <= z1 + 1e-6; z += mull) if (!inDoor(z)) b.box(x1 - 0.05, 0.08, z - 0.04, x1 + 0.05, h + 0.12, z + 0.04, C.white, undefined, 0.35);
  for (const [a, c] of doors) {
    b.box(x1 - 0.07, 0.08, a - 0.08, x1 + 0.07, h + 0.12, a + 0.08, C.white, undefined, 0.35);
    b.box(x1 - 0.07, 0.08, c - 0.08, x1 + 0.07, h + 0.12, c + 0.08, C.white, undefined, 0.35);
    b.box(x1 - 0.07, 2.45, a, x1 + 0.07, 2.6, c, C.white, undefined, 0.35);
    // warm door spill on the walk
    b.box(x1 + 0.3, 0.012, a + 0.3, x1 + 2.6, 0.016, c - 0.3, 0x6b5b45, [0.1, 0.07, 0.035], 0.7);
  }
  b.box(x1 - 0.04, 1.05, z0, x1 + 0.04, 1.13, z1, C.white, undefined, 0.35);
  let za = z0;
  for (const [a, c] of [...doors, [z1, z1]]) {
    if (a > za) g.quad([[x1, 0.1, za], [x1, 0.1, a], [x1, h + 0.1, a], [x1, h + 0.1, za]], C.glass, [0.03, 0.025, 0.02], 0.05);
    g.quad([[x1, 2.6, a], [x1, 2.6, c], [x1, h + 0.1, c], [x1, h + 0.1, a]], C.glass, undefined, 0.05);
    za = c;
  }
  for (const z of [z0, z1]) {
    for (let x = x0; x <= x1 + 1e-6; x += mull / 1.6 > 1.5 ? 1.83 : 1.1) b.box(x - 0.04, 0.08, z - 0.05, x + 0.04, h + 0.12, z + 0.05, C.white, undefined, 0.35);
    g.quad([[x0, 0.1, z], [x1, 0.1, z], [x1, h + 0.1, z], [x0, h + 0.1, z]], C.glass, undefined, 0.05);
  }
  // rim side: a glass balustrade, open above for boarding
  b.box(x0 - 0.06, 1.05, z0, x0 + 0.06, 1.12, z1, C.chrome, undefined, 0.25);
  for (let z = z0; z <= z1 + 1e-6; z += mull) b.box(x0 - 0.04, 0.08, z - 0.03, x0 + 0.04, 1.08, z + 0.03, C.chrome, undefined, 0.3);
  glassRail(g, [[x0, z0], [x0, z1]], 0.05, 1.0);
  // timber-clad booths (ticket desks, staff rooms) with slat lines
  for (const [bz0, bz1] of [[-60.5, -54], [-42.5, -38.5], [-31.5, -28.5]]) {
    const bx0 = x0 + 1.4, bx1 = x1 - 1.1;
    b.box(bx0, 0.1, bz0, bx1, 2.85, bz1, C.timber, undefined, 0.8);
    b.box(bx0 - 0.04, 2.85, bz0 - 0.04, bx1 + 0.04, 3.0, bz1 + 0.04, C.white, undefined, 0.4);
    if (!mobile)
      for (let y = 0.4; y < 2.8; y += 0.3) {
        b.box(bx0 - 0.012, y, bz0, bx0, y + 0.03, bz1, C.timberLine, undefined, 0.9);
        b.box(bx1, y, bz0, bx1 + 0.012, y + 0.03, bz1, C.timberLine, undefined, 0.9);
      }
    // lit service hatch on the rim side
    b.box(bx0 - 0.02, 1.0, bz0 + 0.8, bx0, 2.0, bz1 - 0.8, 0x3a3226, WARM.map((v) => v * 0.55), 0.4);
  }
  // queue rails inside: stainless posts and belts zig-zagging to the boarding
  const lanes = mobile ? 2 : 4;
  for (let k = 0; k < lanes; k++) {
    const x = x0 + 1.0 + k * ((x1 - x0 - 2.2) / Math.max(1, lanes - 1));
    beltQueue(b, [[x, -52.5], [x, -44.5]], mobile, 0x2a2a2e);
  }
  // people waiting inside and boarding at the rim edge
  const n = mobile ? 6 : 16;
  for (let k = 0; k < n; k++) {
    const z = -52 + (k / n) * 8 + r() * 0.6,
      x = x0 + 0.9 + (k % 4) * 1.15 + r() * 0.3;
    person(b, x, z, Math.PI * (r() < 0.6 ? 1 : 0.5), r, 0.1, mobile);
  }
}

// ---- the elevated drive platforms ----------------------------------------
// side +1 is the land side (x > rim), -1 the river side (over the pier).
function drivePlatform(b, side, mobile, r) {
  const inner = side > 0 ? 156.45 : 149.55,
    outer = side > 0 ? 160.6 : 145.4,
    z0 = -53.5,
    z1 = -36.5,
    base = side > 0 ? 0 : -0.02,
    deck = 7.2;
  const xl = Math.min(inner, outer),
    xr = Math.max(inner, outer);
  // deck slab with an angular underside (a deep wedge to the columns)
  b.box(xl, deck - 0.45, z0, xr, deck, z1, C.white, undefined, 0.45);
  const xm = (xl + xr) / 2;
  const wedge = [[xl + 0.4, deck - 0.45], [xr - 0.4, deck - 0.45], [xm + 0.7, deck - 2.4], [xm - 0.7, deck - 2.4]];
  b.prismZ(wedge, z0 + 1.2, z1 - 1.2, C.whiteShade, undefined, 0.5);
  // fascia band and kerb
  b.box(xl - 0.04, deck - 0.12, z0 - 0.04, xr + 0.04, deck + 0.12, z1 + 0.04, C.white, undefined, 0.4);
  b.box(xl, deck, z0, xr, deck + 0.02, z1, 0x9aa0a4, undefined, 0.8);
  // round columns on footings
  const cx = side > 0 ? xr - 1.4 : xl + 1.4;
  for (const z of [z0 + 2.5, z1 - 2.5]) {
    b.rod([cx, base, z], [cx, deck - 2.3, z], 0.55, mobile ? 10 : 16, C.white, undefined, 0.4);
    b.box(cx - 0.9, base, z - 0.9, cx + 0.9, base + 0.35, z + 0.9, C.granite, undefined, 0.8);
  }
  // a raking strut from each column foot to the deck edge towards the rim
  for (const z of [z0 + 2.5, z1 - 2.5])
    b.rod([cx, base + 1.5, z], [inner - side * 0.4, deck - 0.6, z], 0.18, mobile ? 6 : 8, C.white, undefined, 0.4);
  // contact shadow under the platform
  b.box(xl + 0.3, base + 0.006, z0 + 0.5, xr - 0.3, base + 0.01, z1 - 0.5, 0x2c2c2c, undefined, 1);
  // railings round the deck (open on the rim side where the machinery is)
  railing(b, [[inner, z0 + 0.1], [outer, z0 + 0.1], [outer, z1 - 0.1], [inner, z1 - 0.1]].map(([x, z]) => [x - side * 0.08, z]), deck, mobile);
  // yellow drive machinery: motor housings, gearboxes, arms and tyre bogies
  const bogies = mobile ? [-49, -41] : [-50.5, -47, -43, -39.5];
  for (const z of bogies) {
    const hx = inner + side * 1.3;
    b.boxC(hx, deck + 0.55, z, 1.3, 1.1, 1.7, C.yellow, undefined, 0.45);
    b.boxC(hx + side * 0.75, deck + 0.4, z, 0.3, 0.8, 0.9, C.yellowDark, undefined, 0.5);
    b.rod([hx, deck + 1.1, z], [hx, deck + 1.35, z], 0.18, 8, C.dark, undefined, 0.5);
    // arm down to the bogie beside the rim
    const by = Math.max(rimY(z) + 1.3, 3.0),
      bx = inner - side * 0.05;
    b.rod([hx - side * 0.4, deck - 0.3, z], [bx, by + 0.6, z], 0.16, mobile ? 6 : 8, C.yellow, undefined, 0.45);
    b.rod([hx, deck - 0.3, z + 0.5], [bx, by + 0.6, z + 0.4], 0.09, 6, C.yellowDark, undefined, 0.5);
    // bogie frame and a pair of tyres (axes across x)
    b.boxC(bx, by + 0.6, z, 0.36, 0.3, 1.9, C.yellow, undefined, 0.45);
    for (const dz of [-0.55, 0.55]) {
      b.rod([bx - 0.18, by, z + dz], [bx + 0.18, by, z + dz], 0.5, mobile ? 10 : 16, C.tyre, undefined, 0.9);
      b.rod([bx - 0.2, by, z + dz], [bx + 0.2, by, z + dz], 0.2, 8, C.steel, undefined, 0.3);
    }
  }
  // warning stripes along the machinery edge
  if (!mobile)
    for (let z = z0 + 0.4; z < z1 - 0.4; z += 0.9)
      b.box(inner + side * 0.05 - 0.05, deck + 0.02, z, inner + side * 0.05 + 0.05, deck + 0.04, z + 0.45, C.yellow, undefined, 0.6);
  // deck lights (cool) along the outer rail
  for (let z = z0 + 2; z < z1; z += mobile ? 8 : 4) b.boxC(outer - side * 0.25, deck + 0.18, z, 0.2, 0.2, 0.2, C.white, COOL, 0.3);
  // a pair of crew figures in hi-vis
  if (!mobile)
    for (const z of [-45 - 3 * side, -42 + 2 * side]) {
      const px = inner + side * 2.6;
      b.boxC(px, deck + 0.45, z, 0.3, 0.9, 0.2, C.dark, undefined, 0.8);
      b.boxC(px, deck + 1.15, z, 0.48, 0.6, 0.3, 0xd9f20a, [0.08, 0.1, 0], 0.7);
      b.boxC(px, deck + 1.6, z, 0.22, 0.26, 0.22, C.skin[Math.floor(r() * 4)], undefined, 0.7);
      b.boxC(px, deck + 1.78, z, 0.26, 0.1, 0.28, 0xf4f4f4, undefined, 0.5);
    }
  return { cx, z0, z1, deck, base, outer, xl, xr };
}

// A spiral stair from the ground up to a platform deck (photo 1).
function spiralStair(b, x, z, y0, y1, mobile) {
  const R = 1.55,
    turns = 1.6,
    n = mobile ? 18 : 40,
    rise = y1 - y0;
  b.rod([x, y0, z], [x, y1 + 1.1, z], 0.16, 10, C.white, undefined, 0.4);
  const rail = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n,
      a = t * turns * Math.PI * 2,
      y = y0 + t * rise,
      mx = x + Math.cos(a) * R * 0.55,
      mz = z + Math.sin(a) * R * 0.55;
    if (k < n) b.boxC(mx, y + 0.05, mz, R, 0.07, 0.42, C.tread, undefined, 0.7, -a);
    rail.push([x + Math.cos(a) * R, y + 1.0, z + Math.sin(a) * R]);
    if (k % (mobile ? 3 : 2) === 0) b.rod([x + Math.cos(a) * R, y + 0.05, z + Math.sin(a) * R], rail[k], 0.03, 4, C.white, undefined, 0.35);
  }
  b.line(rail, 0.045, 5, C.white, undefined, 0.3);
  // the stair's outer white cage panels (every other bay), as in the photos
  if (!mobile)
    for (let k = 0; k < n; k += 4) {
      const p = rail[k],
        q = rail[Math.min(n, k + 2)];
      b.rod([p[0], p[1] - 0.5, p[2]], [q[0], q[1] - 0.5, q[2]], 0.025, 3, C.white, undefined, 0.35);
    }
}

// ---- the ticket tent and queues ---------------------------------------
function ticketTent(b, x, z, mobile, r) {
  const hw = 2.25,
    post = 2.35,
    peak = 3.5;
  for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]])
    b.rod([x + dx * hw, 0, z + dz * hw], [x + dx * hw, post, z + dz * hw], 0.045, 6, C.white, undefined, 0.35);
  // pyramid roof (four sloped quads), magenta, a little glow from inside
  const c = [[x - hw - 0.1, post, z - hw - 0.1], [x + hw + 0.1, post, z - hw - 0.1], [x + hw + 0.1, post, z + hw + 0.1], [x - hw - 0.1, post, z + hw + 0.1]];
  const top = [x, peak, z];
  for (let k = 0; k < 4; k++) {
    const a = c[k], d = c[(k + 1) % 4];
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(new Float32Array([...a, ...d, ...top, ...a, ...top, ...d]), 3));
    g.computeVertexNormals();
    b.add(g, C.magenta, [0.05, 0.0, 0.02], 0.8);
  }
  // valance: a deep magenta band with a white pinstripe and a lit underside
  for (const [a, d] of [[c[0], c[1]], [c[1], c[2]], [c[2], c[3]], [c[3], c[0]]]) {
    b.quad([[a[0], post, a[2]], [d[0], post, d[2]], [d[0], post - 0.42, d[2]], [a[0], post - 0.42, a[2]]], C.magenta, [0.06, 0, 0.025], 0.8);
    const lo = (p) => [p[0] + (x - p[0]) * 0.001, post - 0.3, p[2] + (z - p[2]) * 0.001];
    b.rod(lo(a), lo(d), 0.018, 3, 0xffffff, [0.4, 0.4, 0.4], 0.6);
  }
  b.box(x - hw, post - 0.04, z - hw, x + hw, post - 0.02, z + hw, C.pink, PINKGLOW, 0.8);
  // counter with a lit top and a back panel
  b.box(x - 1.5, 0, z - 0.35 + 1.1, x + 1.5, 1.05, z + 0.35 + 1.1, C.magentaDark, undefined, 0.7);
  b.box(x - 1.55, 1.05, z + 0.7, x + 1.55, 1.1, z + 1.5, C.white, [0.5, 0.45, 0.45], 0.4);
  b.box(x - hw + 0.05, 0.9, z + hw - 0.08, x + hw - 0.05, 1.75, z + hw - 0.03, 0xf2f2f2, [0.12, 0.1, 0.11], 0.9);
  // two staff behind the counter
  person(b, x - 0.6, z + 1.9, Math.PI, r, 0, mobile);
  if (!mobile) person(b, x + 0.7, z + 1.9, Math.PI, r, 0, mobile);
}

// A free-standing lane sign: grey board on a heavy foot, white letter block.
function laneSign(b, x, z, ry) {
  b.boxC(x, 0.06, z, 0.9, 0.12, 0.5, C.dark, undefined, 0.6, ry);
  b.boxC(x, 0.75, z, 0.75, 1.2, 0.06, 0x50555c, undefined, 0.6, ry);
  b.boxC(x, 1.1, z, 0.5, 0.12, 0.07, 0xffffff, [0.2, 0.2, 0.2], 0.5, ry);
  b.boxC(x, 0.7, z, 0.2, 0.55, 0.07, 0xffffff, [0.2, 0.2, 0.2], 0.5, ry);
}

// A blue ticket board on a white frame (photo 3): header bar, two picture
// panels and text rules; no real lettering.
function blueBoard(b, x, z, w, h, ry, emis = 0.1) {
  const c = Math.cos(ry), s = Math.sin(ry);
  const at = (u) => [x + u * c, z - u * s];
  for (const u of [-w / 2 - 0.08, w / 2 + 0.08]) {
    const [px, pz] = at(u);
    b.rod([px, 0, pz], [px, h + 0.2, pz], 0.06, 6, C.white, undefined, 0.35);
  }
  b.boxC(x, h / 2 + 0.25, z, w, h - 0.3, 0.08, C.blue, [0.02 * emis * 10, 0.05 * emis * 10, 0.12 * emis * 10], 0.5, ry);
  b.boxC(x, h - 0.3, z, w * 0.92, 0.22, 0.1, 0xffffff, [0.25, 0.25, 0.25], 0.5, ry);
  b.boxC(x, h * 0.58, z, w * 0.8, h * 0.22, 0.1, C.sky, [0.05, 0.08, 0.1], 0.4, ry);
  b.boxC(x, h * 0.3, z, w * 0.8, h * 0.16, 0.1, C.blueLight, [0.03, 0.06, 0.1], 0.4, ry);
  for (const v of [0.45, 0.5]) b.boxC(x, h * v - 0.08, z, w * 0.7, 0.03, 0.1, 0xffffff, undefined, 0.5, ry);
}

// ---- the river pier: gangways and the floating pontoon --------------------
// The main gangway's line (z): clear of the wheel's footprint.
const GW = -3;
const PONT = { x0: 132, x1: 141, z0: -40, z1: 1, deck: SURFACE + 0.55 };
// A covered lattice gangway from a (land or pier, [x, y, z]) to b, width w.
function gangway(b, g, a, e, w, mobile) {
  const dx = e[0] - a[0], dz = e[2] - a[2], len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
  const nx = -uz * (w / 2), nz = ux * (w / 2), H = 2.5;
  const P = (t, side, y) => [a[0] + dx * t + nx * side, a[1] + (e[1] - a[1]) * t + y, a[2] + dz * t + nz * side];
  // deck plate
  b.quad([P(0, -1, 0), P(1, -1, 0), P(1, 1, 0), P(0, 1, 0)], 0x6a6f74, undefined, 0.8);
  b.quad([P(0, -1, -0.18), P(1, -1, -0.18), P(1, 1, -0.18), P(0, 1, -0.18)], C.whiteShade, undefined, 0.6);
  const bays = Math.max(2, Math.round(len / (mobile ? 2.4 : 1.2)));
  for (const side of [-1, 1]) {
    // chords
    b.rod(P(0, side, 0), P(1, side, 0), 0.09, 5, C.white, undefined, 0.35);
    b.rod(P(0, side, H), P(1, side, H), 0.09, 5, C.white, undefined, 0.35);
    b.rod(P(0, side, 1.0), P(1, side, 1.0), 0.04, 4, C.chrome, undefined, 0.25);
    for (let k = 0; k <= bays; k++) {
      const t = k / bays;
      b.rod(P(t, side, 0), P(t, side, H), 0.05, 4, C.white, undefined, 0.35);
      if (k < bays) b.rod(P(t, side, 0), P((k + 1) / bays, side, H), 0.035, 3, C.white, undefined, 0.35);
      if (k < bays && !mobile) b.rod(P(t, side, H), P((k + 1) / bays, side, 0), 0.035, 3, C.white, undefined, 0.35);
    }
    g.quad([P(0, side, 0.1), P(1, side, 0.1), P(1, side, H - 0.1), P(0, side, H - 0.1)], C.glass, undefined, 0.05);
  }
  // roof: cross ribs (slightly arched) and a light glazed cover
  for (let k = 0; k <= bays; k++) {
    const t = k / bays;
    b.line([P(t, -1, H), P(t, -0.5, H + 0.28), P(t, 0.5, H + 0.28), P(t, 1, H)], 0.04, 3, C.white, undefined, 0.35);
  }
  g.quad([P(0, -1, H + 0.02), P(1, -1, H + 0.02), P(1, 0, H + 0.32), P(0, 0, H + 0.32)], C.glassRoof, undefined, 0.05);
  g.quad([P(0, 0, H + 0.32), P(1, 0, H + 0.32), P(1, 1, H + 0.02), P(0, 1, H + 0.02)], C.glassRoof, undefined, 0.05);
  // a strip of lights along the roof ridge
  for (let k = 0; k < bays; k += mobile ? 2 : 1) {
    const p = P((k + 0.5) / bays, 0, H + 0.12);
    b.boxC(p[0], p[1], p[2], 0.18, 0.06, 0.18, C.white, WARM, 0.3);
  }
}

function pontoon(b, g, mobile, r) {
  const { x0, x1, z0, z1, deck } = PONT;
  // hull, with a darker waterline band and fender tubes
  b.box(x0, SURFACE - 0.55, z0, x1, deck - 0.05, z1, C.hull, undefined, 0.7);
  b.box(x0 - 0.02, SURFACE - 0.06, z0 - 0.02, x1 + 0.02, SURFACE + 0.08, z1 + 0.02, 0x15181c, undefined, 0.8);
  b.box(x0, deck - 0.05, z0, x1, deck, z1, 0x8b8f93, undefined, 0.8);
  for (const x of [x0 - 0.12, x1 + 0.12]) b.rod([x, deck - 0.3, z0 + 0.3], [x, deck - 0.3, z1 - 0.3], 0.16, 6, C.fender, undefined, 0.9);
  for (let z = z0 + 1.5; z < z1 - 1; z += mobile ? 6 : 3) b.boxC(x0 - 0.2, deck - 0.45, z, 0.25, 0.55, 0.4, C.fender, undefined, 0.9);
  // guide piles that hold the pontoon (it rides up and down on them)
  for (const z of [z0 + 3, z1 - 3]) {
    b.rod([x1 + 0.6, -3.4, z], [x1 + 0.6, 2.6, z], 0.38, mobile ? 8 : 12, C.white, undefined, 0.45);
    b.rod([x1 + 0.6, 2.6, z], [x1 + 0.6, 2.9, z], [0.42, 0.2], 10, C.white, undefined, 0.45);
    b.box(x1, deck, z - 0.6, x1 + 0.98, deck + 0.4, z + 0.6, C.whiteShade, undefined, 0.5);
  }
  // waiting room: white frame, glass walls, lit interior, white roof with a
  // pink band
  const w0 = x0 + 1.2, w1 = x1 - 1.4, r0 = z0 + 5, r1 = z1 - 5, h = 2.7;
  b.box(w0, deck, r0, w1, deck + 0.05, r1, 0x9a8a70, [0.1, 0.07, 0.04], 0.7);
  for (let z = r0; z <= r1 + 1e-6; z += mobile ? 4.4 : 2.2)
    for (const x of [w0, w1]) b.box(x - 0.06, deck, z - 0.06, x + 0.06, deck + h, z + 0.06, C.white, undefined, 0.35);
  for (const z of [r0, r1]) for (const x of [w0, (w0 + w1) / 2, w1]) b.box(x - 0.06, deck, z - 0.06, x + 0.06, deck + h, z + 0.06, C.white, undefined, 0.35);
  for (const x of [w0, w1]) g.quad([[x, deck + 0.1, r0], [x, deck + 0.1, r1], [x, deck + h, r1], [x, deck + h, r0]], C.glass, [0.08, 0.06, 0.04], 0.05);
  for (const z of [r0, r1]) g.quad([[w0, deck + 0.1, z], [w1, deck + 0.1, z], [w1, deck + h, z], [w0, deck + h, z]], C.glass, [0.08, 0.06, 0.04], 0.05);
  b.box(w0 - 0.5, deck + h, r0 - 0.6, w1 + 0.5, deck + h + 0.3, r1 + 0.6, C.white, undefined, 0.4);
  b.box(w0 - 0.52, deck + h + 0.06, r0 - 0.62, w1 + 0.52, deck + h + 0.2, r1 + 0.62, C.pink, [0.18, 0.02, 0.08], 0.6);
  // roof graphic: a pink script band (abstract), as seen from the air
  {
    const xm = (w0 + w1) / 2, pts = [];
    for (let z = r0 + 1, k = 0; z <= r1 - 1; z += 1.1, k++) pts.push([xm + (k % 2 ? 0.7 : -0.7) * (0.6 + 0.4 * Math.sin(k * 1.7)), deck + h + 0.33, z]);
    b.line(pts, 0.08, 4, C.pink, [0.12, 0.01, 0.05], 0.6);
    b.rod([w0 + 0.2, deck + h + 0.33, r0 + 0.6], [w0 + 0.2, deck + h + 0.33, r1 - 0.6], 0.09, 4, C.pink, undefined, 0.6);
  }
  for (let z = r0 + 1; z < r1 - 1; z += mobile ? 4 : 2) b.box(w0 + 0.3, deck + h - 0.08, z, w1 - 0.3, deck + h - 0.02, z + 0.25, C.white, WARM, 0.3);
  // benches and a few passengers waiting inside
  for (let z = r0 + 1.5; z < r1 - 1; z += 4) b.box(w0 + 0.4, deck, z, w0 + 0.9, deck + 0.45, z + 2.4, C.timber, undefined, 0.8);
  const n = mobile ? 4 : 9;
  for (let k = 0; k < n; k++) person(b, w0 + 1.4 + r() * (w1 - w0 - 2.4), r0 + 1 + r() * (r1 - r0 - 2), r() * 6.28, r, deck, mobile);
  // railings round the open deck, broken on the river side for boarding
  const y = deck;
  railing(b, [[x1 - 0.1, z0 + 0.1], [x0 + 0.1, z0 + 0.1], [x0 + 0.1, r0 - 1]], y, mobile);
  railing(b, [[x0 + 0.1, r1 + 1], [x0 + 0.1, z1 - 0.1], [x1 - 0.1, z1 - 0.1]], y, mobile);
  // bollards and lifebuoys
  for (const z of [z0 + 1.2, r0 - 2, r1 + 2, z1 - 1.2]) {
    b.rod([x0 + 0.6, y, z], [x0 + 0.6, y + 0.45, z], [0.18, 0.14], 8, C.dark, undefined, 0.5);
    b.rod([x0 + 0.6, y + 0.45, z], [x0 + 0.6, y + 0.5, z], 0.22, 8, C.dark, undefined, 0.5);
  }
  for (const z of [r0 - 0.6, r1 + 0.6]) {
    const t = new T.TorusGeometry(0.32, 0.08, 6, mobile ? 10 : 16);
    t.rotateY(Math.PI / 2);
    t.translate(w0 - 0.1, y + 1.3, z);
    b.add(t, C.orange, [0.05, 0.01, 0], 0.7);
  }
  // navigation lights at the corners (green downstream, red upstream) and
  // deck lamps
  for (const [z, c] of [[z0 + 0.3, [0.1, 1.2, 0.35]], [z1 - 0.3, [1.4, 0.08, 0.06]]]) {
    b.rod([x0 + 0.3, y, z], [x0 + 0.3, y + 1.6, z], 0.04, 4, C.white, undefined, 0.35);
    b.boxC(x0 + 0.3, y + 1.7, z, 0.18, 0.2, 0.18, 0x222222, c, 0.3);
  }
}

// ---- buildStation ---------------------------------------------------------
export function buildStation(scene, mobile = false) {
  const group = new T.Group();
  group.name = "london-station";
  const opaque = stationMaterial(false),
    glassM = stationMaterial(true);
  const r = rnd(3401);

  // land cluster: pavilion, platforms, tent, queues, lamps, boat boards
  const land = new Builder(),
    landGlass = new Builder();
  pavilion(land, landGlass, mobile, r);
  const east = drivePlatform(land, 1, mobile, r);
  drivePlatform(land, -1, mobile, r);
  // spiral stair on the walk beside the pavilion, a bridge across to the deck
  {
    const sx = PAV.x1 + 1.75, sz = east.z0 + 1.6;
    spiralStair(land, sx, sz, 0, east.deck, mobile);
    land.box(east.xr, east.deck - 0.25, sz - 0.7, sx - 1.2, east.deck, sz + 0.7, C.white, undefined, 0.45);
    railing(land, [[east.xr, sz - 0.7], [sx - 1.2, sz - 0.7]], east.deck, mobile);
    railing(land, [[east.xr, sz + 0.7], [sx - 1.2, sz + 0.7]], east.deck, mobile);
  }
  // a straight service flight up the river-side platform from the pier
  {
    const x = 145.0, y0 = -0.02, y1 = 7.2, za = -36.5, zb = -27.5, n = mobile ? 10 : 22;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, yt = y1 - (y1 - y0) * t, zt = za + (zb - za) * t;
      land.box(x - 0.7, yt - 0.07, zt - (zb - za) / n / 2, x + 0.7, yt, zt + (zb - za) / n / 2, C.tread, undefined, 0.7);
    }
    for (const dx of [-0.75, 0.75]) {
      land.rod([x + dx, y1, za], [x + dx, y0, zb], 0.09, 5, C.white, undefined, 0.35);
      land.rod([x + dx, y1 + 1.0, za], [x + dx, y0 + 1.0, zb], 0.04, 4, C.chrome, undefined, 0.25);
    }
    land.rod([x, y0, zb], [x, y0 + 3.6, zb - 2.6], 0.12, 6, C.white, undefined, 0.35);
  }
  // magenta ticket tent, queue lanes and the people in them
  const tx = 168.5, tz = -21.5;
  ticketTent(land, tx, tz, mobile, r);
  const laneX = [164.2, 165.6, 167.0, 168.4];
  for (const x of laneX) beltQueue(land, [[x, -24], [x, -33.5]], mobile);
  beltQueue(land, [[laneX[0], -33.5], [laneX[3], -33.5]], mobile);
  laneSign(land, 163.2, -24.5, Math.PI / 2);
  const q = mobile ? 7 : 16;
  for (let k = 0; k < q; k++) {
    const lane = k % 3,
      x = (laneX[lane] + laneX[lane + 1]) / 2 + (r() - 0.5) * 0.25,
      z = -25 - Math.floor(k / 3) * 1.35 - r() * 0.3;
    person(land, x, z, r() < 0.8 ? 0 : Math.PI, r, 0, mobile);
  }
  // loose groups along the walk, looking up at the wheel
  for (let k = 0; k < (mobile ? 3 : 8); k++) person(land, 163.6 + r() * 5, -60 + r() * 24, -Math.PI / 2 + (r() - 0.5), r, 0, mobile);
  // Victorian lamp standards along the walk and at the gangway head
  for (const z of [-62, -47, -32]) lampStandard(land, 163.8, z, mobile);
  // boat ticket point at the gangway head, south of the wheel's footprint
  // (the rim spans z -84..-6), so the ground under the wheel stays open
  lampStandard(land, 151.0, GW - 3.4, mobile);
  {
    const k0 = GW + 2.4, k1 = GW + 6.4;
    land.box(152.6, 0, k0, 155.4, 2.6, k1, C.timber, undefined, 0.8);
    land.box(152.5, 2.6, k0 - 0.1, 155.5, 2.75, k1 + 0.1, C.white, undefined, 0.4);
    if (!mobile) for (let y = 0.35; y < 2.55; y += 0.28) land.box(152.6, y, k0 - 0.02, 155.4, y + 0.03, k0, C.timberLine, undefined, 0.9);
    land.box(153.0, 1.0, k0 - 0.03, 155.0, 1.9, k0 - 0.01, 0x3a3226, WARM.map((v) => v * 0.6), 0.4);
    // portal over the gangway head with a blue lintel sign
    for (const z of [GW - 1.6, GW + 1.6]) land.rod([151.2, 0, z], [151.2, 3.1, z], 0.08, 6, C.white, undefined, 0.35);
    land.boxC(151.2, 3.25, GW, 0.12, 0.5, 3.6, C.blue, [0.03, 0.06, 0.14], 0.5);
    for (const dx of [-0.07, 0.07]) land.boxC(151.2 + dx, 3.25, GW, 0.02, 0.08, 2.8, 0xffffff, [0.3, 0.3, 0.3], 0.5);
    // blue boards along the north rail, facing the queue
    blueBoard(land, 152.4, GW - 2.3, 1.2, 2.6, 0);
    blueBoard(land, 153.8, GW - 2.3, 1.2, 2.6, 0);
    blueBoard(land, 156.4, GW + 3.2, 1.0, 2.2, Math.PI / 2);
    // rails flanking the approach, glass on the north side
    railing(land, [[157.0, GW - 1.7], [150.2, GW - 1.7]], 0, mobile);
    railing(land, [[152.4, GW + 1.7], [150.2, GW + 1.7]], 0, mobile);
    glassRail(landGlass, [[157.0, GW - 1.7], [150.2, GW - 1.7]], 0);
    // a short queue for the boats
    for (let k = 0; k < (mobile ? 2 : 5); k++) person(land, 155.8 - k * 0.95, GW + (r() - 0.5) * 0.6, Math.PI / 2, r, 0, mobile);
  }

  // river cluster: gangways and the pontoon
  const river = new Builder(),
    riverGlass = new Builder();
  gangway(river, riverGlass, [150.1, 0, GW], [PONT.x1, PONT.deck, GW], 2.6, mobile);
  gangway(river, riverGlass, [144.2, -0.02, -22.0], [PONT.x1, PONT.deck, -22.0], 2.2, mobile);
  pontoon(river, riverGlass, mobile, r);

  const add = (bld, mat, name, order) => {
    const geo = bld.geometry();
    if (!geo) return;
    geo.computeBoundingSphere();
    const mesh = new T.Mesh(geo, mat);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = !mobile && !mat.transparent;
    mesh.castShadow = false;
    if (order) mesh.renderOrder = order;
    group.add(mesh);
  };
  add(land, opaque, "station-land");
  add(river, opaque, "station-river");
  add(landGlass, glassM, "station-land-glass", 2);
  add(riverGlass, glassM, "station-river-glass", 2);
  group.updateMatrixWorld(true);
  group.matrixAutoUpdate = false;
  scene.add(group);
  return group;
}
