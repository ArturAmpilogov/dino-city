// PARIS INFILL 37 AVENUES: the streets round the Eiffel Tower district
// (?map=paris only, built from paris-life.js).
//
// Plan: local +x from Chaillot through the tower (245, 48) to the Champ de
// Mars, +z to the south-west (downstream). References (review/infill-AVENUES.md):
// the 2025 aerial (aerial371.jpg), the winter quay photographs (quai370.jpg,
// quai376.jpg) and the Pont d'Iena views (comp4.jpg).
//
//   - Quai Branly, x 162..174 z -42..138: the carriageway the map cut out in
//     front of the tower, restored with limestone kerbs, lane markings, the
//     wide zebra and traffic lights at the Pont d'Iena landing (no traffic onto
//     the pedestrian bridge), side zebras at both ends, a bus shelter on the
//     river pavement and anti-ram bollards on the tower side.
//   - The edge streets (Bourdonnais side z < -37, Suffren side z > 135, x
//     176..445): placed at load time along whatever paris-map.json roads lie
//     there, so a re-drawn map keeps working. Parked French cars along the
//     kerb, zebras with bollards and signals at junctions, Paris lanterns, bus
//     shelters, green newspaper kiosks, a Morris column, Velib' docks and
//     bicycle hoops. Nothing goes on a building, another road, a map tree, the
//     tower grounds (x 211..274 z -35..131) or the lawns (x 160..452 z -37..133).
//   - Pedestrian loops across the zebras, walked by paris-life.js's crowd.
//
// Cost: one lit mesh and one emissive mesh (2 draws, no shadows cast). Each is
// ordered coarse first, then fine detail (bollards, bicycles, signs, car trim),
// and the draw range drops the fine part when the camera is far from the
// district.
//
// R26 parked cars: they stay parked and baked into the lit mesh, but each
// car's vertices carry its id and car-local position (carPose), so the
// vertex shader can move a car's body on its springs: up to RIDE_SLOTS cars
// at a time, from a small uniform array, at no extra draw. The dinosaur
// stepping onto one makes it squat and rock (civil-contact.js bump); a
// landed stomp nearby squashes and kicks it harder (stompHit). Both settle
// back; the tyres stay on the road.
//
// buildAvenues(scene, mobile) -> { footprints, update(dt, camera, dino), loops, root, stats }

import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { prepare, near, contains } from "./footprint.js";
// R26: the contact rules shared by every city's civilian traffic.
import * as civil from "./civil-contact.js";

let MAP = null;
try {
  MAP =
    Object.values(
      import.meta.glob("./paris-map.json", { eager: true, import: "default" }),
    )[0] ?? null;
} catch {
  MAP = null;
}

// ---- layout --------------------------------------------------------------
export const QUAI = { x0: 162, x1: 174, z0: -42, z1: 138 };
const CROSS_MAIN = { z0: 37, z1: 59 }; // Pont d'Iena landing, edges 36 / 60
const CROSS_SIDE = [
  { z0: -40, z1: -36 },
  { z0: 132, z1: 136 },
];
const GROUNDS = [211, 274, -35, 131];
const LAWNS = [160, 452, -37, 133];
const BAND = { x0: 176, x1: 445, nz: [-90, -37], sz: [135, 180] };

const lin = (hex) => {
  const c = new T.Color(hex);
  return [c.r, c.g, c.b];
};
const COL = {
  asphalt: lin(0x45464a),
  asphaltPatch: lin(0x3d3e42),
  paint: lin(0xd9dad4),
  kerb: lin(0xc8c4b8),
  iron: lin(0x1c211f),
  anthracite: lin(0x2c2e30),
  bollard: lin(0x3a2d24),
  brass: lin(0xa88a46),
  green: lin(0x264534),
  greenLight: lin(0x3c6a50),
  glass: lin(0x5d6d78),
  glassDark: lin(0x161a20),
  tyre: lin(0x141414),
  hub: lin(0x8a8c90),
  seat: lin(0x5a5c60),
  red: lin(0xa01c1c),
  white: lin(0xe8e8e4),
  blue: lin(0x1f4f9a),
  velib: lin(0x6aa6c8),
  velibGreen: lin(0x5c8f4e),
  zinc: lin(0x7c8288),
  cars: [
    lin(0x8c9096), // silver
    lin(0xdcdcd8), // white
    lin(0x1a1c20), // black
    lin(0x243650), // navy
    lin(0x5a5f66), // gunmetal
    lin(0x7a1c1e), // dark red
    lin(0x9aa3a8), // pale grey
    lin(0x2e3a2c), // dark green
  ],
};
// Above 1 so the bloom picks them out.
const LIGHT = {
  lantern: [3.0, 2.2, 1.1],
  ad: [2.2, 2.35, 2.5],
  adWarm: [2.4, 1.9, 1.2],
  press: [2.6, 1.9, 0.6],
  red: [3.2, 0.25, 0.15],
  amberOff: [0.25, 0.15, 0.04],
  greenMan: [0.3, 2.6, 1.2],
  redMan: [0.5, 0.05, 0.03],
  screen: [0.6, 1.6, 2.2],
  sign: [1.4, 1.5, 1.6],
  taxi: [0.4, 2.4, 1.0],
  rear: [1.0, 0.06, 0.04],
};

// ---- geometry helpers ----------------------------------------------------
const _q = new T.Quaternion(),
  _e = new T.Euler(),
  _p = new T.Vector3(),
  _s = new T.Vector3();
function M(
  x = 0,
  y = 0,
  z = 0,
  ry = 0,
  sx = 1,
  sy = 1,
  sz = 1,
  rx = 0,
  rz = 0,
) {
  _e.set(rx, ry, rz, "YXZ");
  _q.setFromEuler(_e);
  return new T.Matrix4().compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
}

// Part lists merged into one geometry in window order (DC41 STREET):
//   Cf Cc | Qc | Ec Ef
// C = Chaillot streets (right bank, x < 0), Q = the right-bank quay by the
// forecourt (x 33..56), E = the tower district (Quai Branly, edge streets,
// flanks). Any set of shown sections maps to one contiguous draw range,
// because a fine part sits on the outer side of its coarse part and the
// districts are ordered west to east, so one draw call per mesh stays.
const ORDER = ["Cf", "Cc", "Qc", "Ec", "Ef"];
class Bin {
  constructor() {
    this.parts = Object.fromEntries(ORDER.map((k) => [k, []]));
    this.fineOn = false;
    this.sec = "E";
    this.count = { C: 0, Q: 0, E: 0 };
    this.box = { C: null, Q: null, E: null };
    // R26: the car being added (id from 1, 0 for none) and its frame.
    this.car = 0;
    this.frame = null;
    // R26 news kiosks: +k tags kiosk k's intact parts, -k its wreck, 0 none.
    this.news = 0;
  }
  key() {
    return this.sec === "Q" ? "Qc" : this.sec + (this.fineOn ? "f" : "c");
  }
  add(geo, m, col) {
    const g = geo.clone();
    g.deleteAttribute("uv");
    if (m) g.applyMatrix4(m);
    const n = g.attributes.position.count,
      c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set(col, i * 3);
    g.setAttribute("color", new T.BufferAttribute(c, 3));
    // R26: car id and car-local (along, across) position, for the springs.
    const pose = new Float32Array(n * 3);
    if (this.car) {
      const f = this.frame,
        p = g.attributes.position;
      for (let i = 0; i < n; i++) {
        const dx = p.getX(i) - f.x,
          dz = p.getZ(i) - f.z;
        pose[i * 3] = this.car;
        pose[i * 3 + 1] = dx * f.c - dz * f.s;
        pose[i * 3 + 2] = dx * f.s + dz * f.c;
      }
    }
    g.setAttribute("carPose", new T.BufferAttribute(pose, 3));
    // Build-time only: mesh() reads it into vertex lists, then drops it.
    g.setAttribute(
      "newsTag",
      new T.BufferAttribute(new Float32Array(n).fill(this.news), 1),
    );
    this.parts[this.key()].push(g);
    // A kiosk wreck (R26) sits inside its kiosk's plan and stays out of the
    // dressing budgets, so the street layout is the same as without it.
    if (this.news < 0) return;
    this.count[this.sec] += g.index.count;
    // Section bounds in plan, for the camera distance test.
    const p = g.attributes.position;
    let b = this.box[this.sec];
    if (!b) b = this.box[this.sec] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < p.count; i += 7) {
      const x = p.getX(i),
        z = p.getZ(i);
      if (x < b[0]) b[0] = x;
      if (x > b[1]) b[1] = x;
      if (z < b[2]) b[2] = z;
      if (z > b[3]) b[3] = z;
    }
  }
  mesh(mat, name) {
    const parts = ORDER.flatMap((k) => this.parts[k]);
    if (!parts.length) return null;
    const ranges = {};
    let at = 0;
    for (const k of ORDER) {
      let n = 0;
      for (const g of this.parts[k]) n += g.index.count;
      ranges[k] = [at, at + n];
      at += n;
    }
    const g = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    // R26: each news kiosk tag -> its vertex indices in the merged mesh.
    const news = new Map(),
      tag = g.attributes.newsTag.array;
    for (let i = 0; i < tag.length; i++)
      if (tag[i]) {
        let l = news.get(tag[i]);
        if (!l) news.set(tag[i], (l = []));
        l.push(i);
      }
    g.deleteAttribute("newsTag");
    g.computeBoundingSphere();
    const m = new T.Mesh(g, mat);
    m.name = name;
    m.userData.ranges = ranges;
    m.userData.coarse = ranges.Ec[1] - ranges.Cc[0];
    m.userData.full = g.index.count;
    m.userData.news = news;
    return m;
  }
}

// A box whose top face is shrunk to (tx, tz) of the bottom: car cabins, roofs.
function frustum(tx, tz) {
  const g = new T.BoxGeometry(1, 1, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++)
    if (p.getY(i) > 0) p.setXYZ(i, p.getX(i) * tx, p.getY(i), p.getZ(i) * tz);
  g.computeVertexNormals();
  return g;
}

/**
 * Builds the avenue details under their own root in `scene`.
 */
export function buildAvenues(scene, mobile = false, map = MAP) {
  let seed = 3707;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const seg = (desk, phone) => (mobile ? phone : desk);

  const root = new T.Group();
  root.name = "paris-avenues";
  scene.add(root);
  const footprints = [];
  const loops = [];

  const lit = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.05,
  });
  lit.name = "paris-avenues-lit";
  const glow = new T.MeshBasicMaterial({
    vertexColors: true,
    toneMapped: false,
    fog: true,
  });
  glow.name = "paris-avenues-lights";

  const S = new Bin(),
    L = new Bin();
  const fine = (on) => (S.fineOn = L.fineOn = on);

  const box = new T.BoxGeometry(1, 1, 1);
  const flat = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const cyl = (n, open = false) => new T.CylinderGeometry(1, 1, 1, n, 1, open);
  const cyl6 = cyl(6),
    cyl6o = cyl(6, true),
    cyl8 = cyl(seg(10, 8)),
    cyl8o = cyl(seg(10, 8), true),
    taper = new T.CylinderGeometry(0.62, 1, 1, 6, 1, true),
    cone6 = new T.ConeGeometry(1, 1, 6, 1, true),
    cone4 = new T.ConeGeometry(1, 1, 4, 1, true),
    dome = new T.SphereGeometry(
      1,
      seg(10, 8),
      3,
      0,
      Math.PI * 2,
      0,
      Math.PI / 2,
    ),
    ball = new T.SphereGeometry(1, 5, 3),
    cabin = frustum(0.66, 0.8),
    cabinVan = frustum(0.92, 0.9),
    face = new T.PlaneGeometry(1, 1).rotateY(Math.PI / 2),
    lantern = new T.CylinderGeometry(1, 0.62, 1, 6, 1, true);

  // Local placement: origin (x, z), local +x along `ry`.
  const at = (x, z, ry) => {
    const base = M(x, 0, z, ry);
    return (lx, y, lz, sx, sy, sz, rx = 0, rz = 0, lry = 0) =>
      base.clone().multiply(M(lx, y, lz, lry, sx, sy, sz, rx, rz));
  };
  const yawOf = (ux, uz) => Math.atan2(-uz, ux);

  // ---- placement tests -----------------------------------------------------
  const roads = (map?.roads ?? []).map((r) => ({ w: r.w ?? 6, p: r.p }));
  const buildings = [];
  for (const b of map?.buildings ?? [])
    if (b.p?.length >= 6) buildings.push(prepare(b.p));
  const trees = map?.trees ?? [];
  const taken = []; // [x, z, r]
  const inRect = (r, x, z, pad) =>
    x > r[0] - pad && x < r[1] + pad && z > r[2] - pad && z < r[3] + pad;
  function segDist(x, z, ax, az, bx, bz) {
    const dx = bx - ax,
      dz = bz - az,
      l2 = dx * dx + dz * dz || 1,
      t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    return Math.hypot(x - ax - dx * t, z - az - dz * t);
  }
  // Clearance from carriageways (skip = the road the item belongs to).
  function offRoads(x, z, r, skip) {
    for (const rd of roads) {
      if (rd === skip) continue;
      const p = rd.p;
      for (let i = 0; i + 3 < p.length; i += 2)
        if (
          segDist(x, z, p[i], p[i + 1], p[i + 2], p[i + 3]) <
          rd.w / 2 + r + 0.3
        )
          return false;
    }
    // The restored quay carriageway.
    return !inRect([QUAI.x0, QUAI.x1, QUAI.z0, QUAI.z1], x, z, r + 0.3);
  }
  function free(x, z, r, skip = null, ownRoad = false) {
    if (inRect(LAWNS, x, z, r + 0.5) || inRect(GROUNDS, x, z, r + 1))
      return false;
    if (x < BAND.x0 - 16 || x > BAND.x1) return false;
    for (const b of buildings) if (near(b, x, z, r + 0.6)) return false;
    for (let i = 0; i < trees.length; i += 2)
      if (
        Math.abs(trees[i] - x) < r + 1.2 &&
        Math.abs(trees[i + 1] - z) < r + 1.2
      )
        return false;
    for (const t of taken)
      if (Math.hypot(t[0] - x, t[1] - z) < t[2] + r) return false;
    return ownRoad ? offRoads(x, z, r, skip) : offRoads(x, z, r, null);
  }
  const take = (x, z, r) => taken.push([x, z, r]);

  // ---- pieces --------------------------------------------------------------
  // Paris street lantern ("candelabre"): fluted foot, slim column, lantern.
  function lamp(x, z) {
    S.add(taper, M(x, 0.45, z, 0, 0.2, 0.9, 0.2), COL.iron);
    S.add(cyl6o, M(x, 2.9, z, 0, 0.07, 4.2, 0.07), COL.iron);
    S.add(cone6, M(x, 5.6, z, 0, 0.34, 0.3, 0.34), COL.iron);
    L.add(lantern, M(x, 5.15, z, 0, 0.26, 0.62, 0.26), LIGHT.lantern);
  }

  // Anti-ram / kerb bollard: brown cast iron with a brass ring.
  function bollard(x, z) {
    S.add(cyl6o, M(x, 0.5, z, 0, 0.075, 1.0, 0.075), COL.bollard);
    S.add(cone4, M(x, 1.05, z, Math.PI / 4, 0.08, 0.1, 0.08), COL.bollard);
  }

  // French saloon / hatchback / van / G7 taxi. Original simple shapes.
  function car(x, z, ry, kind, col) {
    const P = at(x, z, ry);
    const K = [
      { l: 3.95, w: 1.74, h: 0.6, ch: 0.52, cl: 2.15, co: -0.35, ct: 0.7 }, // hatch
      { l: 4.5, w: 1.8, h: 0.6, ch: 0.5, cl: 2.3, co: -0.15, ct: 0.62 }, // saloon
      { l: 4.3, w: 1.82, h: 0.75, ch: 0.85, cl: 3.0, co: -0.55, ct: 0.92 }, // small van
    ][kind % 3];
    const yb = 0.24,
      yt = yb + K.h;
    // R26: tag the body's parts with this car (the tyres stay untagged).
    const id = parked.length + 1;
    parked.push(civil.addRide({ id, x, z, ry, fx: Math.cos(ry), fz: -Math.sin(ry), half: K.l / 2, hw: K.w / 2, h: yt + K.ch, slot: -1, v: 0 }));
    tagCar(id);
    S.add(box, P(0, yb + K.h / 2, 0, K.l, K.h, K.w), col);
    // Sloped bonnet front.
    S.add(
      frustumNose,
      P(K.l / 2 - 0.45, yt - 0.06, 0, 0.9, 0.12, K.w * 0.98),
      col,
    );
    // Cabin in the body colour with a band of glass round it (windscreen,
    // side and rear windows), the pillars and roof left painted.
    const van = kind % 3 === 2,
      cab = van ? cabinVan : cabin;
    S.add(cab, P(K.co, yt + K.ch / 2, 0, K.cl, K.ch, K.w * 0.94), col);
    S.add(
      cab,
      P(K.co, yt + K.ch * 0.42, 0, K.cl * 1.015, K.ch * 0.66, K.w * 0.955),
      COL.glassDark,
    );
    // Axles (tyre + hub caps).
    S.car = 0;
    for (const ax of [-K.l / 2 + 0.75, K.l / 2 - 0.75])
      S.add(
        cyl6,
        P(ax, 0.31, 0, 0.31, K.w + 0.04, 0.31, Math.PI / 2),
        COL.tyre,
      );
    S.car = id;
    fine(true);
    // Lamps and plate as flat faces (a quad each).
    S.add(
      face,
      P(-K.l / 2 - 0.01, yb + 0.3, 0, 1, 0.11, 0.52, 0, 0, Math.PI),
      COL.white,
    );
    for (const sd of [-1, 1]) {
      S.add(
        face,
        P(K.l / 2 + 0.01, yt - 0.18, sd * (K.w / 2 - 0.25), 1, 0.1, 0.32),
        COL.white,
      );
      S.add(
        face,
        P(
          -K.l / 2 - 0.01,
          yt - 0.18,
          sd * (K.w / 2 - 0.2),
          1,
          0.12,
          0.26,
          0,
          0,
          Math.PI,
        ),
        COL.red,
      );
    }
    fine(false);
    S.car = 0;
  }
  const frustumNose = frustum(1, 0.96);
  // R26: the parked cars (id - 1), and tagging a car's parts in either bin.
  const parked = [];
  function tagCar(id, bins = [S]) {
    const c = parked[id - 1];
    for (const b of bins) {
      b.car = id;
      b.frame = { x: c.x, z: c.z, c: Math.cos(c.ry), s: Math.sin(c.ry) };
    }
  }

  // Bus shelter: glass back and ends, slim roof, lit advert at one end,
  // bench. Opens towards local +z (the kerb).
  function shelter(x, z, ry) {
    const P = at(x, z, ry);
    const Lg = 4.4,
      D = 1.5,
      H = 2.45;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        S.add(
          box,
          P((sx * Lg) / 2, H / 2, (sz * D) / 2 - 0.05, 0.08, H, 0.08),
          COL.anthracite,
        );
    S.add(box, P(0, H + 0.06, 0.05, Lg + 0.3, 0.12, D + 0.35), COL.anthracite);
    S.add(box, P(0, 1.2, -D / 2, Lg - 0.1, 2.0, 0.04), COL.glass);
    S.add(box, P(-Lg / 2, 1.2, -0.1, 0.04, 2.0, D - 0.4), COL.glass);
    S.add(box, P(-0.5, 0.48, -D / 2 + 0.25, 2.2, 0.06, 0.38), COL.zinc);
    S.add(box, P(Lg / 2 - 0.02, 1.25, -0.15, 0.16, 1.9, 1.3), COL.anthracite);
    L.add(box, P(Lg / 2 - 0.02, 1.3, -0.15, 0.18, 1.7, 1.1), LIGHT.ad);
    L.add(box, P(0, H - 0.02, 0.05, Lg - 0.6, 0.03, 0.12), LIGHT.ad);
    fine(true);
    // Line plate on a mast at the kerb end.
    S.add(
      cyl6o,
      P(Lg / 2 + 0.5, 1.4, D / 2 + 0.2, 0.04, 2.8, 0.04),
      COL.anthracite,
    );
    L.add(box, P(Lg / 2 + 0.5, 2.6, D / 2 + 0.2, 0.05, 0.5, 0.4), LIGHT.sign);
    fine(false);
    const c = Math.cos(ry),
      s = Math.sin(ry);
    const pts = [];
    for (const [lx, lz] of [
      [-Lg / 2 - 0.1, -D / 2 - 0.1],
      [Lg / 2 + 0.1, -D / 2 - 0.1],
      [Lg / 2 + 0.1, D / 2],
      [-Lg / 2 - 0.1, D / 2],
    ])
      pts.push(x + lx * c + lz * s, z - lx * s + lz * c);
    footprints.push(prepare(pts, { h: H + 0.1, kind: "shelter" }));
  }

  // Green newspaper kiosk: panelled box, lit press band, domed roof, finial.
  const newsKiosks = [];
  // R26: one landing in reach smashes it (game.js kiosk rules: 5 points
  // once, no section). Its parts carry tag +k in both bins and the wreck -k;
  // setSmashed collapses one set to a point (no pixels, no extra draw).
  // The id comes from the position, to 0.1 m: phones and desktops place
  // different kiosk sets, and a shared kiosk must keep one id on both.
  function kiosk(x, z, ry) {
    const k = newsKiosks.length + 1,
      id = `paris-news-kiosk-${Math.round(x * 10)}_${Math.round(z * 10)}`;
    S.news = L.news = k;
    const P = at(x, z, ry);
    S.add(box, P(0, 1.1, 0, 2.8, 2.2, 2.2), COL.green);
    S.add(box, P(0, 0.08, 0, 3.0, 0.16, 2.4), COL.anthracite);
    S.add(box, P(0, 2.45, 0, 3.3, 0.14, 2.7), COL.green);
    S.add(dome, P(0, 2.5, 0, 1.55, 0.7, 1.25), COL.greenLight);
    S.add(ball, P(0, 3.3, 0, 0.12, 0.16, 0.12), COL.brass);
    L.add(box, P(0, 2.22, 0, 2.86, 0.26, 2.26), LIGHT.press);
    L.add(box, P(0, 1.2, 1.11, 2.1, 0.9, 0.02), LIGHT.adWarm);
    fine(true);
    for (const sx of [-1, 1])
      S.add(box, P(sx * 1.42, 1.1, 0, 0.06, 2.2, 2.26), COL.greenLight);
    S.add(box, P(0, 0.7, 1.25, 2.4, 0.08, 0.3), COL.green);
    fine(false);
    // The wreck: base plate, panels keeled over, the dome on its side, the
    // finial and a spill of papers. Hidden until smashed.
    S.news = L.news = -k;
    const f = k % 2 ? 1 : -1;
    S.add(box, P(0, 0.08, 0, 3.0, 0.16, 2.4), COL.anthracite);
    S.add(
      box,
      P(0.2 * f, 0.3, -0.5, 2.7, 0.14, 1.9, 0.12, 0.08 * f),
      COL.green,
    );
    S.add(
      box,
      P(-1.1 * f, 0.45, 0.6, 0.14, 0.9, 2.1, 0.5, 0.9 * f),
      COL.greenLight,
    );
    S.add(
      box,
      P(1.3 * f, 0.25, 0.9, 2.3, 0.1, 0.9, 0.2, -0.15 * f, 0.4),
      COL.green,
    );
    S.add(
      box,
      P(0.4 * f, 0.38, 1.6, 3.1, 0.12, 0.8, 0.3, 0.1, -0.25 * f),
      COL.green,
    );
    S.add(
      dome,
      P(-0.7 * f, 0.55, -1.7, 1.3, 0.6, 1.05, 1.3, 0.4 * f),
      COL.greenLight,
    );
    S.add(ball, P(1.6 * f, 0.12, -1.6, 0.12, 0.16, 0.12), COL.brass);
    for (let i = 0; i < 5; i++)
      S.add(
        box,
        P(
          -1.4 + i * 0.7,
          0.03,
          1.4 + (i % 2) * 0.5,
          0.42,
          0.02,
          0.3,
          0,
          0,
          0.5 * i * f,
        ),
        COL.white,
      );
    // A strip of the press band, still faintly lit.
    L.add(
      box,
      P(0.9 * f, 0.22, 1.25, 1.4, 0.1, 0.05, 0.2, 0, 0.3 * f),
      [0.8, 0.58, 0.18],
    );
    S.news = L.news = 0;
    const fp = prepare(disc(x, z, 1.75, 8), {
      h: 3.4,
      kind: "kiosk",
      kioskId: id,
    });
    newsKiosks.push({ k, id, x, z, on: false });
    // game.js syncKiosks contract: visual only, idempotent.
    fp.setSmashed = (on) => newsShow(k, !!on);
    footprints.push(fp);
  }

  // Morris column: green plinth, lit poster drum, fringed cap, dome.
  function morris(x, z) {
    S.add(cyl8, M(x, 0.35, z, 0, 0.72, 0.7, 0.72), COL.green);
    L.add(cyl8o, M(x, 1.65, z, 0, 0.6, 1.9, 0.6), LIGHT.adWarm);
    S.add(cyl8, M(x, 2.7, z, 0, 0.7, 0.2, 0.7), COL.green);
    S.add(dome, M(x, 2.8, z, 0, 0.6, 0.55, 0.6), COL.greenLight);
    S.add(ball, M(x, 3.42, z, 0, 0.1, 0.14, 0.1), COL.brass);
    footprints.push(prepare(disc(x, z, 0.85, 8), { h: 3.5, kind: "column" }));
  }

  // Bicycle, wheels on local x.
  function bike(P, lx, lz, col) {
    for (const wx of [-0.52, 0.52])
      S.add(
        cyl6o,
        P(lx + wx, 0.34, lz, 0.34, 0.04, 0.34, Math.PI / 2),
        COL.tyre,
      );
    S.add(box, P(lx, 0.6, lz, 1.0, 0.07, 0.06, 0, 0.35), col);
    S.add(box, P(lx - 0.18, 0.8, lz, 0.06, 0.55, 0.06), col);
    S.add(box, P(lx + 0.45, 0.95, lz, 0.08, 0.05, 0.56), COL.anthracite);
    S.add(box, P(lx + 0.62, 0.82, lz, 0.28, 0.2, 0.36), col);
  }

  // Velib' station: totem with a lit screen and a row of docked bikes.
  function velib(x, z, ry, n) {
    const P = at(x, z, ry);
    S.add(box, P(-0.6, 0.85, 0, 0.35, 1.7, 0.3), COL.anthracite);
    L.add(box, P(-0.6, 1.3, 0.16, 0.24, 0.3, 0.02), LIGHT.screen);
    fine(true);
    for (let i = 0; i < n; i++) {
      const lz = 0;
      const lx = 0.4 + i * 0.85;
      S.add(box, P(lx, 0.45, lz - 0.55, 0.12, 0.9, 0.16), COL.zinc);
      // Bikes stand across the row, wheels perpendicular to it.
      const B = at(...rot(x, z, ry, lx, 0.25), ry - Math.PI / 2);
      if (rnd() < 0.8) bike(B, 0, 0, rnd() < 0.7 ? COL.velib : COL.velibGreen);
    }
    fine(false);
  }
  // World position of local (lx, lz) in a frame at (x, z, ry).
  function rot(x, z, ry, lx, lz) {
    const c = Math.cos(ry),
      s = Math.sin(ry);
    return [x + lx * c + lz * s, z - lx * s + lz * c];
  }

  // Paris bicycle hoops ("arceaux").
  function hoops(x, z, ry, n) {
    fine(true);
    const P = at(x, z, ry);
    for (let i = 0; i < n; i++) {
      const lx = (i - (n - 1) / 2) * 1.0;
      for (const s of [-0.35, 0.35])
        S.add(cyl6o, P(lx, 0.4, s, 0.03, 0.8, 0.03), COL.anthracite);
      S.add(box, P(lx, 0.8, 0, 0.06, 0.06, 0.76), COL.anthracite);
    }
    fine(false);
  }

  // Signal head on a pole: vehicle lamps facing `ry` local +x, and a
  // pedestrian head facing across.
  function signal(x, z, ry, pedRy) {
    S.add(cyl6o, M(x, 1.55, z, 0, 0.06, 3.1, 0.06), COL.anthracite);
    const P = at(x, z, ry);
    S.add(box, P(0.12, 2.55, 0, 0.18, 0.9, 0.3), COL.anthracite);
    L.add(face, P(0.22, 2.83, 0, 1, 0.18, 0.18), LIGHT.red);
    L.add(face, P(0.22, 2.55, 0, 1, 0.18, 0.18), LIGHT.amberOff);
    L.add(face, P(0.22, 2.27, 0, 1, 0.18, 0.18), LIGHT.amberOff);
    const Q = at(x, z, pedRy);
    S.add(box, Q(0.12, 1.95, 0, 0.16, 0.6, 0.26), COL.anthracite);
    L.add(face, Q(0.21, 2.08, 0, 1, 0.2, 0.18), LIGHT.redMan);
    L.add(face, Q(0.21, 1.82, 0, 1, 0.2, 0.18), LIGHT.greenMan);
    fine(true);
    S.add(box, M(x, 1.0, z, 0, 0.14, 0.2, 0.14), COL.zinc); // push-button box
    fine(false);
  }

  // Round traffic sign on a pole (no entry / 30 zone / one way).
  function sign(x, z, ry, kind) {
    fine(true);
    S.add(cyl6o, M(x, 1.25, z, 0, 0.04, 2.5, 0.04), COL.zinc);
    const P = at(x, z, ry);
    S.add(
      cyl8,
      P(0.05, 2.35, 0, 0.32, 0.03, 0.32, 0, Math.PI / 2),
      kind === 1 ? COL.blue : COL.red,
    );
    S.add(
      cyl8,
      P(0.07, 2.35, 0, 0.24, 0.03, 0.24, 0, Math.PI / 2),
      kind === 1 ? COL.blue : COL.white,
    );
    S.add(
      box,
      P(0.09, 2.35, 0, 0.02, kind === 0 ? 0.08 : 0.3, kind === 0 ? 0.36 : 0.08),
      kind === 2 ? COL.red : COL.white,
    );
    fine(false);
  }

  function disc(x, z, r, n) {
    const p = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      p.push(x + Math.cos(a) * r, z + Math.sin(a) * r);
    }
    return p;
  }

  // Zebra: stripes 0.5 m wide every 1 m, laid across a carriageway of width w
  // centred at (x, z) with traffic along (ux, uz); `len` along the traffic.
  function zebra(x, z, ux, uz, w, len) {
    const nx = -uz,
      nz = ux,
      ry = yawOf(ux, uz),
      n = Math.max(1, Math.floor((w - 0.6) / 1.0));
    for (let i = 0; i < n; i++) {
      const o = (i - (n - 1) / 2) * 1.0;
      S.add(flat, M(x + nx * o, 0.05, z + nz * o, ry, len, 1, 0.5), COL.paint);
    }
  }

  // ---- Quai Branly ---------------------------------------------------------
  {
    const { x0, x1, z0, z1 } = QUAI,
      cx = (x0 + x1) / 2,
      len = z1 - z0;
    S.add(flat, M(cx, 0.035, (z0 + z1) / 2, 0, x1 - x0, 1, len), COL.asphalt);
    // Kerbs, dropped at the crossings.
    const gaps = [CROSS_MAIN, ...CROSS_SIDE].sort((a, b) => a.z0 - b.z0);
    for (const kx of [x0 - 0.15, x1 + 0.15]) {
      let zz = z0;
      for (const g of [...gaps, { z0: z1, z1: z1 }]) {
        if (g.z0 > zz)
          S.add(
            box,
            M(kx, 0.075, (zz + g.z0) / 2, 0, 0.3, 0.15, g.z0 - zz),
            COL.kerb,
          );
        if (g.z1 > g.z0)
          S.add(
            box,
            M(kx, 0.02, (g.z0 + g.z1) / 2, 0, 0.3, 0.04, g.z1 - g.z0),
            COL.kerb,
          );
        zz = Math.max(zz, g.z1);
      }
    }
    // Markings: double centre line, lane dashes, edge lines; all broken at
    // the crossings and stop lines before them.
    const open = (zz) => !gaps.some((g) => zz > g.z0 - 2.5 && zz < g.z1 + 2.5);
    for (let zz = z0 + 1; zz < z1 - 1; zz += 1) {
      if (!open(zz) || !open(zz + 1)) continue;
      for (const lx of [cx - 0.16, cx + 0.16])
        S.add(flat, M(lx, 0.05, zz + 0.5, 0, 0.12, 1, 1), COL.paint);
    }
    for (let zz = z0 + 2; zz < z1 - 4; zz += 8)
      if (open(zz) && open(zz + 3))
        for (const lx of [x0 + 3, x1 - 3])
          S.add(flat, M(lx, 0.05, zz + 1.5, 0, 0.12, 1, 3), COL.paint);
    for (const g of gaps) {
      zebra(cx, (g.z0 + g.z1) / 2, 0, 1, x1 - x0, g.z1 - g.z0 - 0.4);
      // Stop lines on the approach side of each half (traffic keeps right).
      // +z-bound traffic keeps to x0..cx, -z-bound to cx..x1.
      S.add(
        flat,
        M((x0 + cx) / 2, 0.05, g.z0 - 1.6, 0, cx - x0 - 0.3, 1, 0.4),
        COL.paint,
      );
      S.add(
        flat,
        M((cx + x1) / 2, 0.05, g.z1 + 1.6, 0, x1 - cx - 0.3, 1, 0.4),
        COL.paint,
      );
    }
    // Traffic lights at the Pont d'Iena crossing (vehicles red, walkers green).
    signal(x0 - 0.9, CROSS_MAIN.z0 - 1.8, Math.PI / 2, 0);
    signal(x1 + 0.9, CROSS_MAIN.z0 - 1.8, Math.PI / 2, Math.PI);
    signal(x0 - 0.9, CROSS_MAIN.z1 + 1.8, -Math.PI / 2, 0);
    signal(x1 + 0.9, CROSS_MAIN.z1 + 1.8, -Math.PI / 2, Math.PI);
    // Anti-ram bollards on the tower side of the main crossing and at the
    // side crossings' kerbs.
    fine(true);
    for (
      let zz = CROSS_MAIN.z0 + 0.6;
      zz <= CROSS_MAIN.z1 - 0.5;
      zz += seg(1.6, 2.4)
    )
      bollard(x1 + 0.6, zz);
    for (const g of CROSS_SIDE)
      for (const bx of [x0 - 0.55, x1 + 0.55])
        for (const bz of [g.z0 - 0.6, g.z1 + 0.6]) bollard(bx, bz);
    fine(false);
    // Bus stop on the river pavement, opening onto the carriageway.
    shelter(160.95, -12, Math.PI / 2);
    if (!mobile) shelter(160.95, 104, Math.PI / 2);
    sign(x0 - 0.7, z0 + 3, Math.PI / 2, 2);
    sign(x1 + 0.7, z1 - 3, -Math.PI / 2, 2);
    sign(x0 - 0.7, CROSS_MAIN.z1 + 6, Math.PI / 2, 1);
    // Walkers across the Iena crossing and back, and over the side zebras.
    loops.push({
      zone: 1,
      pts: [
        [160.9, CROSS_MAIN.z0 + 3],
        [176.2, CROSS_MAIN.z0 + 3],
        [176.2, CROSS_MAIN.z1 - 3],
        [160.9, CROSS_MAIN.z1 - 3],
      ],
      d: seg(0.14, 0.08),
      browse: null,
      idle: 0.2,
      watch: { x: 245, z: 48 },
    });
    for (const g of CROSS_SIDE) {
      const zm = (g.z0 + g.z1) / 2;
      loops.push({
        zone: 1,
        pts: [
          [160.8, zm - 1],
          [175.2, zm - 1],
          [175.2, zm + 1],
          [160.8, zm + 1],
        ],
        d: seg(0.07, 0.04),
        browse: null,
        idle: 0.3,
      });
    }
  }

  // ---- edge streets --------------------------------------------------------
  const inBandZ = (z) =>
    (z > BAND.nz[0] && z < BAND.nz[1]) || (z > BAND.sz[0] && z < BAND.sz[1]);
  const segs = [];
  for (const rd of roads) {
    const p = rd.p;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i],
        az = p[i + 1],
        bx = p[i + 2],
        bz = p[i + 3],
        mx = (ax + bx) / 2,
        mz = (az + bz) / 2,
        len = Math.hypot(bx - ax, bz - az);
      if (len < 8 || mx < BAND.x0 || mx > BAND.x1 || !inBandZ(mz) || rd.w >= 10)
        continue;
      segs.push({
        rd,
        ax,
        az,
        bx,
        bz,
        len,
        ux: (bx - ax) / len,
        uz: (bz - az) / len,
        south: mz > 48,
      });
    }
  }
  // Longest first so the main avenues get the furniture.
  segs.sort((a, b) => b.len - a.len);
  // A segment end is a junction when another road passes within reach.
  const junction = (x, z, own) =>
    roads.some((rd) => {
      if (rd === own) return false;
      const p = rd.p;
      for (let i = 0; i + 3 < p.length; i += 2)
        if (segDist(x, z, p[i], p[i + 1], p[i + 2], p[i + 3]) < rd.w / 2 + 2)
          return true;
      return false;
    }) ||
    (x > QUAI.x0 - 8 && x < QUAI.x1 + 8);
  const crossings = [];
  const caps = {
    cars: seg(20, 9),
    lamps: seg(12, 6),
    crossings: seg(8, 4),
    shelters: 1,
    kiosks: 1,
    morris: 1,
    velib: 1,
    hoops: seg(2, 1),
  };
  const counts = { N: {}, S: {} };
  const bump = (side, k) => (counts[side][k] = (counts[side][k] ?? 0) + 1);
  const room = (side, k) => (counts[side][k] ?? 0) < caps[k];
  let carCount = 0,
    lampCount = 0;

  for (const s of segs) {
    const { rd, ax, az, ux, uz, len } = s,
      w = rd.w,
      nx = -uz,
      nz = ux,
      side = s.south ? "S" : "N",
      ry = yawOf(ux, uz);
    const P = (t, o) => [ax + ux * t + nx * o, az + uz * t + nz * o];
    // The pavement side facing away from the lawns (shop side) and the one
    // facing them.
    const outer = (s.south ? nz > 0 : nz < 0) ? 1 : -1;

    // Zebras at junction ends.
    for (const [t, end] of [
      [4.5, 0],
      [len - 4.5, 1],
    ]) {
      if (len < 20 || crossings.length >= caps.crossings * 2) continue;
      const ex = end ? s.bx : ax,
        ez = end ? s.bz : az;
      if (!junction(ex, ez, rd)) continue;
      const [cx, cz] = P(t, 0);
      if (crossings.some((c) => Math.hypot(c[0] - cx, c[1] - cz) < 14))
        continue;
      if (inRect(LAWNS, cx, cz, 1) || inRect(GROUNDS, cx, cz, 1)) continue;
      crossings.push([cx, cz]);
      zebra(cx, cz, ux, uz, w, 3.2);
      take(cx, cz, 2.2);
      fine(true);
      for (const o of [-1, 1])
        for (const a of [o < 0 ? -2.3 : 2.3]) {
          const [bx, bz] = P(t + a, o * (w / 2 + 0.45));
          if (free(bx, bz, 0.1, rd, true)) bollard(bx, bz);
        }
      fine(false);
      const [sx, sz] = P(t - 2.6 * (end ? -1 : 1), outer * (w / 2 + 0.7));
      if (free(sx, sz, 0.3, rd, true)) {
        signal(
          sx,
          sz,
          end ? ry : ry + Math.PI,
          ry + (outer > 0 ? -Math.PI / 2 : Math.PI / 2),
        );
        take(sx, sz, 0.4);
      }
      // Walkers over the zebra and along the pavement.
      const wOut = w / 2 + 1.6,
        wOut2 = w / 2 + 3.0,
        dir = end ? -1 : 1;
      const pts = [
        P(t - 0.7, -wOut),
        P(t - 0.7, wOut),
        P(t + dir * 9, wOut),
        P(t + dir * 9, wOut2),
        P(t + 0.7, wOut2),
        P(t + 0.7, -wOut),
      ];
      if (
        pts.every(([x, z], i) => i < 2 || i === 5 || free(x, z, 0.3, rd, true))
      )
        loops.push({
          zone: 1,
          pts,
          d: seg(0.06, 0.035),
          browse: null,
          idle: 0.35,
        });
    }

    // Parked cars along one kerb (both on wide streets).
    for (const o of w >= 9 ? [-1, 1] : [outer]) {
      for (let t = 9; t < len - 9 && carCount < caps.cars; t += 5.6) {
        if (rnd() < 0.22) continue;
        const [cx, cz] = P(t, o * (w / 2 - 1.05));
        if (crossings.some((c) => Math.hypot(c[0] - cx, c[1] - cz) < 7))
          continue;
        if (!free(cx, cz, 1.2, rd, true)) continue;
        const r = rnd();
        const kind = r < 0.5 ? 0 : r < 0.85 ? 1 : 2;
        const taxi = !mobile && rnd() < 0.08;
        car(
          cx,
          cz,
          ry + (o > 0 ? 0 : Math.PI),
          taxi ? 1 : kind,
          taxi ? COL.cars[2] : COL.cars[Math.floor(rnd() * COL.cars.length)],
        );
        if (taxi) {
          // The roof sign rides with its car.
          tagCar(parked.length, [L]);
          L.add(box, M(cx, 1.48, cz, ry, 0.3, 0.12, 0.5), LIGHT.taxi);
          L.car = 0;
        }
        take(cx, cz, 2.1);
        carCount++;
      }
    }

    // Lanterns along both pavements.
    for (const o of [-1, 1])
      for (
        let t = 6 + (o > 0 ? 0 : 12);
        t < len - 4 && lampCount < caps.lamps;
        t += seg(24, 36)
      ) {
        const [lx, lz] = P(t, o * (w / 2 + 0.6));
        if (!free(lx, lz, 0.3, rd, true)) continue;
        lamp(lx, lz);
        take(lx, lz, 0.6);
        lampCount++;
      }

    // Street furniture on the shop side: shelter, kiosk, Morris column.
    const place = (k, t, off, r, fn) => {
      if (!room(side, k) || t < r + 2 || t > len - r - 2) return;
      const [x, z] = P(t, outer * (w / 2 + off));
      if (!free(x, z, r, rd, true)) return;
      fn(x, z);
      take(x, z, r + 0.6);
      bump(side, k);
    };
    // Shelter local +z must face the kerb: the inward normal is -outer * n.
    place("shelters", len * 0.5, 1.25, 2.4, (x, z) =>
      shelter(x, z, yawOf(ux, uz) + (outer > 0 ? Math.PI : 0)),
    );
    place("kiosks", len * 0.25, 2.2, 1.9, (x, z) =>
      kiosk(x, z, yawOf(ux, uz) + (outer > 0 ? Math.PI : 0)),
    );
    place("morris", len * 0.72, 1.6, 1.0, (x, z) => morris(x, z));
    // Velib' and hoops on the lawn side pavement.
    if (room(side, "velib") && len > 30) {
      const t = len * 0.38,
        o = -outer,
        n = seg(7, 4);
      const ok = [];
      for (let i = -1; i <= n; i++)
        ok.push(free(...P(t + i * 0.85, o * (w / 2 + 1.5)), 0.6, rd, true));
      if (ok.every(Boolean)) {
        const [vx, vz] = P(t, o * (w / 2 + 1.5));
        velib(vx, vz, ry + (o > 0 ? Math.PI : 0), n);
        for (let i = -1; i <= n; i++)
          take(...P(t + i * 0.85, o * (w / 2 + 1.5)), 0.8);
        bump(side, "velib");
      }
    }
    if (room(side, "hoops") && len > 24) {
      const [hx, hz] = P(len * 0.62, -outer * (w / 2 + 1.0));
      if (free(hx, hz, 1.6, rd, true)) {
        hoops(hx, hz, ry, 4);
        take(hx, hz, 2.2);
        bump(side, "hoops");
      }
    }
    // A no-entry or one-way sign at the far end of each long street.
    if (len > 40) {
      const [gx, gz] = P(len - 2, outer * (w / 2 + 0.5));
      if (free(gx, gz, 0.2, rd, true))
        sign(gx, gz, ry + Math.PI, rnd() < 0.5 ? 0 : 1);
    }
  }

  let dressStats = null;
  dressStreets();

  // ---- DC41 STREET: dressed streets and paving -------------------------------
  // The owner's forward camera saw bare paving and empty carriageways round
  // the Place du Trocadero (user3.png), on the right-bank quay (user2.png) and
  // behind the Champ de Mars chalets (user.png). References: the winter
  // village photos of 14 Dec 2026 (1353083, 1353113: lit firs, garlands,
  // crowds), the Pont d'Iena view (comp4.jpg, Sep 2026: tree-lined quays,
  // parked cars) and the aerial (aerial371.jpg: planted beds both flanks of
  // the tower). Placed at load time from paris-map.json roads, buildings and
  // trees, so a re-drawn map keeps working:
  //   - streets: parked cars at the kerb, kerbside planters with clipped
  //     hedges and winter flowers, lanterns in facing pairs carrying lit
  //     garlands with a star across the carriageway, cafe terraces against
  //     the facades (decking, glass screens, tables, chairs, parasols, a
  //     heater, a light strand), benches, bins, potelets at the corners,
  //     iron grilles round the street trees, kiosk clusters on wide
  //     pavements;
  //   - broad paving: planted islands aligned to the nearest street (granite
  //     kerb, hedge, shrubs, a small lit fir), bench groups, Christmas firs
  //     in timber tubs with gift stacks, leaving at least 3 m walks between;
  //   - tower flanks: hedged beds, benches and a festoon on posts behind the
  //     chalet rows, firs flanking the axis entrances;
  //   - walkers on the dressed Chaillot pavements.
  // Kept clear: the gardens, the forecourt and spawn, the carousel and the
  // big fir, the bridge plinths and walk, the Seine and quay lamps, the
  // chalet rows and their aisle, the axis walk, the tower grounds, the
  // lawns, the opening sightline and every road, building and map tree.
  // Cost: no new draws; every index budget below is capped per section.
  function dressStreets() {
    const BUDGET = {
      C: seg(88000, 48000),
      Q: seg(16000, 9000),
      E: seg(20000, 11000),
    };
    const base0 = { C: 0, Q: 0, E: S.count.E + L.count.E };
    const spent = (k) => S.count[k] + L.count[k] - base0[k];
    const secOf = (x) => (x < 0 ? "C" : x < 100 ? "Q" : "E");
    const enter = (x) => {
      const k = secOf(x);
      S.sec = L.sec = k;
      return k;
    };
    const can = (x, part = 1) => spent(secOf(x)) < BUDGET[secOf(x)] * part;

    const C2 = {
      granite: lin(0xb9b3a6),
      graniteDark: lin(0x8d877c),
      soil: lin(0x2e261e),
      hedge: lin(0x1f3d22),
      hedgeLight: lin(0x2f5530),
      shrub: lin(0x284a2a),
      flowerRed: lin(0xb0182a),
      flowerWhite: lin(0xe6e0d8),
      needle: lin(0x173f26),
      needleTip: lin(0x2d5c34),
      tub: lin(0x6b4a2e),
      tubBand: lin(0x2a2018),
      deck: lin(0x7a5a3e),
      rattan: lin(0x8a6a44),
      chairDark: lin(0x2a2a2a),
      table: lin(0x3a3c3e),
      parasol: [lin(0x6e1820), lin(0xe7dfcc), lin(0x23402e), lin(0x1e2a44)],
      screen: lin(0x8fa3ad),
      benchWood: lin(0x2f5a3e),
      gift: [lin(0xa8141e), lin(0xc9a04a), lin(0x1f5a36), lin(0xe8e6e0)],
      ribbon: lin(0xe8d27a),
      bag: lin(0x9aa0a4),
      grille: lin(0x1e2224),
    };
    const GL = {
      festoon: [2.8, 2.0, 0.95],
      star: [3.2, 2.6, 1.1],
      bulbR: [2.6, 0.35, 0.25],
      bulbG: [2.6, 2.1, 0.9],
      heater: [3.0, 1.2, 0.35],
    };

    // ---- clearance -------------------------------------------------------
    const KEEP = [
      [-257, 33, -107, 203], // Trocadero gardens (GARDENS)
      [-31, 46.5, -27, 73], // forecourt, spawn, chalets (LIFE, MARKET)
      [55.6, 161, -900, 900], // quay lamps, Seine, river walls (RIVER)
      [47, 57, 28, 38], // bridge-end plinths
      [47, 57, 58, 68],
      [54, 62, 34, 62], // the walk onto the bridge
      [174.5, 198.6, -33, 129], // Champ de Mars chalets and aisle (MARKET)
      [176, 211, 31, 65], // the axis walk between the stall blocks
      [210, 275, -36, 132], // tower grounds (BASE)
      [271, 453, -38, 134], // Champ de Mars lawns
      [QUAI.x0 - 1, QUAI.x1 + 0.6, QUAI.z0, QUAI.z1],
    ];
    const RINGS = [
      [38, -9, 8.6], // carousel (RIDE)
      [42, 27, 6.2], // big fir (RIDE)
      [187, 28, 4.2], // entrance firs
      [187, 68, 4.2],
    ];
    // LIFE's lit trees beyond the chalet backs (x 207), both tiers' steps.
    for (const [z0, z1] of [
      [-30, 26],
      [70, 126],
    ])
      for (const st of [11, 16])
        for (let zz = z0 + 8; zz < z1 + 5; zz += st) RINGS.push([207, zz, 1.9]);
    // Trees bucketed on an 8 m grid.
    const tgrid = new Map();
    const tk = (x, z) => `${Math.floor(x / 8)},${Math.floor(z / 8)}`;
    for (let i = 0; i < trees.length; i += 2) {
      const k = tk(trees[i], trees[i + 1]);
      if (!tgrid.has(k)) tgrid.set(k, []);
      tgrid.get(k).push(trees[i], trees[i + 1]);
    }
    const nearTree = (x, z, r) => {
      const gx = Math.floor(x / 8),
        gz = Math.floor(z / 8),
        n = Math.ceil((r + 1) / 8);
      for (let a = gx - n; a <= gx + n; a++)
        for (let b = gz - n; b <= gz + n; b++) {
          const l = tgrid.get(`${a},${b}`);
          if (l)
            for (let i = 0; i < l.length; i += 2)
              if (Math.hypot(l[i] - x, l[i + 1] - z) < r) return true;
        }
      return false;
    };
    // Road segments with bounds, for a quick reject.
    const rsegs = [];
    for (const rd of roads)
      for (let i = 0; i + 3 < rd.p.length; i += 2) {
        const ax = rd.p[i],
          az = rd.p[i + 1],
          bx = rd.p[i + 2],
          bz = rd.p[i + 3];
        rsegs.push({
          rd,
          ax,
          az,
          bx,
          bz,
          h: rd.w / 2,
          x0: Math.min(ax, bx) - rd.w / 2,
          x1: Math.max(ax, bx) + rd.w / 2,
          z0: Math.min(az, bz) - rd.w / 2,
          z1: Math.max(az, bz) + rd.w / 2,
        });
      }
    const roadGap = (x, z, skip = null) => {
      let best = Infinity;
      for (const s of rsegs) {
        if (s.rd === skip) continue;
        if (x < s.x0 - 12 || x > s.x1 + 12 || z < s.z0 - 12 || z > s.z1 + 12)
          continue;
        const d = segDist(x, z, s.ax, s.az, s.bx, s.bz) - s.h;
        if (d < best) best = d;
      }
      return best;
    };
    const inKeep = (x, z, r) =>
      KEEP.some((k) => inRect(k, x, z, r)) ||
      RINGS.some((c) => Math.hypot(c[0] - x, c[1] - z) < c[2] + r) ||
      segDist(x, z, 10, 10, 245, 48) < r + 4;
    const nearBuilding = (x, z, r) => buildings.some((b) => near(b, x, z, r));
    const takenNear = (x, z, r) =>
      taken.some((t) => Math.hypot(t[0] - x, t[1] - z) < t[2] + r);
    // Free ground for an item of radius r (skip: the road it belongs to).
    function ok(x, z, r, skip = null, gap = 0.3, tree = r + 1.0) {
      if (inKeep(x, z, r)) return false;
      if (nearBuilding(x, z, r + 0.6)) return false;
      if (nearTree(x, z, tree)) return false;
      if (takenNear(x, z, r)) return false;
      if (roadGap(x, z, skip) < r + gap) return false;
      if (skip && roadGap(x, z, null) < r - 0.2) return false;
      return true;
    }
    // A rectangle (local frame at x, z, ry) clear of buildings, roads, keep.
    function okRect(x, z, ry, hl, hw, skip = null) {
      for (const [a, b] of [
        [0, 0],
        [-hl, -hw],
        [hl, -hw],
        [hl, hw],
        [-hl, hw],
        [-hl, 0],
        [hl, 0],
      ]) {
        const [px, pz] = rot(x, z, ry, a, b);
        if (inKeep(px, pz, 0.2)) return false;
        if (nearBuilding(px, pz, 0.5)) return false;
        if (roadGap(px, pz, skip) < 0.3) return false;
        if (skip && roadGap(px, pz, null) < -0.2) return false;
      }
      return !takenNear(x, z, Math.min(hl, hw)) && !nearTree(x, z, hw + 0.8);
    }

    // ---- pieces ----------------------------------------------------------
    function strand(B, ax, ay, az, bx, by, bz, th, col) {
      const dx = bx - ax,
        dy = by - ay,
        dz = bz - az,
        h = Math.hypot(dx, dz);
      B.add(
        box,
        M(
          (ax + bx) / 2,
          (ay + by) / 2,
          (az + bz) / 2,
          Math.atan2(-dz, dx),
          Math.hypot(h, dy),
          th,
          th,
          0,
          Math.atan2(dy, h),
        ),
        col,
      );
    }
    // Sagging light string from (ax, y, az) to (bx, y, bz).
    function garland(ax, az, bx, bz, y, sag, n, star) {
      let px = ax,
        py = y,
        pz = az;
      for (let i = 1; i <= n; i++) {
        const t = i / n,
          x = ax + (bx - ax) * t,
          z = az + (bz - az) * t,
          yy = y - sag * 4 * t * (1 - t);
        strand(L, px, py, pz, x, yy, z, 0.07, GL.festoon);
        px = x;
        py = yy;
        pz = z;
      }
      if (star) {
        // Star motif hung under the middle of the string, facing the traffic.
        const mx = (ax + bx) / 2,
          mz = (az + bz) / 2,
          ry = Math.atan2(-(bz - az), bx - ax),
          my = y - sag - 0.55;
        strand(L, mx, y - sag, mz, mx, my + 0.45, mz, 0.04, GL.festoon);
        for (const a of [0, Math.PI / 4])
          L.add(box, M(mx, my, mz, ry, 0.9, 0.9, 0.06, 0, a), GL.star);
      }
    }
    // Kerbside planter or planted island: granite kerb, soil, clipped hedge;
    // fine: shrubs and winter flowers; `fir` adds a small lit fir.
    function planter(x, z, ry, l, w, fir = false) {
      const P = at(x, z, ry);
      S.add(box, P(0, 0.22, 0, l, 0.44, w), C2.granite);
      S.add(box, P(0, 0.46, 0, l - 0.24, 0.04, w - 0.24), C2.soil);
      S.add(box, P(0, 0.75, 0, l - 0.5, 0.6, w - 0.55), C2.hedge);
      if (fir) {
        S.add(cone6, P(0, 1.9, 0, 0.75, 1.5, 0.75), C2.needle);
        S.add(cone6, P(0, 2.6, 0, 0.5, 1.1, 0.5), C2.needleTip);
        L.add(box, P(0, 3.25, 0, 0.16, 0.16, 0.16, 0, Math.PI / 4), GL.star);
      }
      fine(true);
      S.add(box, P(0, 0.025, 0, l + 0.16, 0.05, w + 0.16), C2.graniteDark);
      const n = Math.max(2, Math.round(l / 1.6));
      for (let i = 0; i < n; i++) {
        const lx = (i - (n - 1) / 2) * ((l - 0.8) / Math.max(1, n - 1));
        if (fir && Math.abs(lx) < 0.7) continue;
        S.add(
          ball,
          P(lx, 1.12 + (i % 2) * 0.08, 0, 0.42, 0.36, 0.42),
          i % 2 ? C2.shrub : C2.hedgeLight,
        );
      }
      for (const sz of [-1, 1])
        S.add(
          box,
          P(0, 0.52, sz * (w / 2 - 0.2), l - 0.5, 0.1, 0.14),
          sz > 0 ? C2.flowerRed : C2.flowerWhite,
        );
      if (fir)
        for (let i = 0; i < 5; i++) {
          const a = i * 2.4,
            h = 1.5 + i * 0.28,
            r = 0.62 - i * 0.09;
          L.add(
            box,
            P(Math.cos(a) * r, h, Math.sin(a) * r, 0.09, 0.09, 0.09),
            i % 2 ? GL.bulbR : GL.bulbG,
          );
        }
      fine(false);
    }
    // Christmas fir in a timber tub; fine: bulbs and bows.
    function tubFir(x, z, h = 2.6) {
      S.add(cyl8, M(x, 0.3, z, 0, 0.55, 0.6, 0.55), C2.tub);
      S.add(cyl8o, M(x, 0.48, z, 0, 0.57, 0.08, 0.57), C2.tubBand);
      S.add(cyl6o, M(x, 0.75, z, 0, 0.08, 0.5, 0.08), C2.tubBand);
      for (let i = 0; i < 3; i++)
        S.add(
          cone6,
          M(
            x,
            0.95 + i * h * 0.24 + h * 0.2,
            z,
            i * 0.5,
            0.95 - i * 0.24,
            h * 0.42,
            0.95 - i * 0.24,
          ),
          i === 1 ? C2.needleTip : C2.needle,
        );
      L.add(
        box,
        M(x, 0.97 + h * 0.9, z, 0, 0.22, 0.22, 0.05, 0, Math.PI / 4),
        GL.star,
      );
      fine(true);
      for (let i = 0; i < 7; i++) {
        const a = i * 2.2,
          f = i / 7,
          y = 1.1 + f * h * 0.75,
          r = 0.85 - f * 0.6;
        L.add(
          box,
          M(x + Math.cos(a) * r, y, z + Math.sin(a) * r, 0, 0.1, 0.1, 0.1),
          i % 3 ? GL.bulbG : GL.bulbR,
        );
      }
      fine(false);
    }
    function gifts(x, z, ry) {
      const P = at(x, z, ry);
      const G = [
        [0, 0, 0.7, 0.55, 0.6],
        [0.62, 0.15, 0.5, 0.42, 0.5],
        [0.1, -0.05, 0.4, 0.32, 0.4],
      ];
      G.forEach(([lx, lz, s, h, d], i) => {
        const y = i === 2 ? 0.55 : 0;
        S.add(box, P(lx, y + h / 2, lz, s, h, d), C2.gift[i % 4]);
        fine(true);
        S.add(box, P(lx, y + h / 2, lz, s + 0.02, h + 0.02, 0.07), C2.ribbon);
        S.add(box, P(lx, y + h / 2, lz, 0.07, h + 0.02, d + 0.02), C2.ribbon);
        fine(false);
      });
    }
    // Green Paris bench, seat along local x.
    function bench(x, z, ry) {
      const P = at(x, z, ry);
      S.add(box, P(0, 0.45, 0, 1.8, 0.07, 0.46), C2.benchWood);
      S.add(box, P(0, 0.78, -0.24, 1.8, 0.42, 0.06, -0.18), C2.benchWood);
      fine(true);
      for (const sx of [-0.75, 0.75])
        S.add(box, P(sx, 0.4, -0.02, 0.07, 0.8, 0.5), COL.iron);
      fine(false);
    }
    function bin(x, z) {
      fine(true);
      S.add(cyl6o, M(x, 0.5, z, 0, 0.035, 1.0, 0.035), COL.green);
      S.add(cyl6o, M(x, 0.9, z, 0, 0.23, 0.05, 0.23), COL.green);
      S.add(cyl6, M(x, 0.6, z, 0, 0.2, 0.55, 0.2), C2.bag);
      fine(false);
    }
    // Cafe terrace against a facade: local +z toward the facade, x along it.
    function terrace(x, z, ry, l, d) {
      const P = at(x, z, ry);
      S.add(box, P(0, 0.05, 0, l, 0.1, d), C2.deck);
      // Glass screens on the street edge on planters, a gap at the middle.
      const half = (l - 1.4) / 2;
      for (const sx of [-1, 1]) {
        const cx = sx * (0.7 + half / 2);
        S.add(box, P(cx, 0.35, -d / 2 + 0.2, half, 0.5, 0.36), COL.green);
        S.add(box, P(cx, 0.68, -d / 2 + 0.2, half - 0.1, 0.18, 0.26), C2.hedge);
        S.add(box, P(cx, 1.1, -d / 2 + 0.06, half, 0.75, 0.04), C2.screen);
        L.add(box, P(cx, 1.5, -d / 2 + 0.06, half, 0.05, 0.05), GL.festoon);
      }
      const n = Math.max(2, Math.floor(l / 1.7));
      const col = C2.parasol[Math.floor(rnd() * C2.parasol.length)];
      for (let i = 0; i < n; i++) {
        const lx = (i - (n - 1) / 2) * 1.7;
        S.add(cyl6, P(lx, 0.74, 0.2, 0.32, 0.04, 0.32), C2.table);
        fine(true);
        S.add(cyl6o, P(lx, 0.42, 0.2, 0.03, 0.64, 0.03), C2.table);
        for (const sz of [-0.5, 0.5]) {
          S.add(box, P(lx + sz, 0.46, 0.2, 0.4, 0.05, 0.4), C2.rattan);
          S.add(
            box,
            P(lx + sz * 1.45, 0.72, 0.2, 0.05, 0.5, 0.4),
            C2.chairDark,
          );
        }
        fine(false);
      }
      // Square parasols and a heater.
      for (let lx = -l / 2 + 1.6; lx < l / 2 - 0.8; lx += 3.2) {
        S.add(cyl6o, P(lx, 1.2, 0.35, 0.035, 2.4, 0.035), COL.anthracite);
        S.add(cone4, P(lx, 2.45, 0.35, 1.5, 0.45, 1.5, 0, 0, Math.PI / 4), col);
      }
      S.add(
        cyl6o,
        P(l / 2 - 0.4, 1.05, d / 2 - 0.35, 0.05, 2.1, 0.05),
        COL.zinc,
      );
      L.add(
        cyl6,
        P(l / 2 - 0.4, 2.1, d / 2 - 0.35, 0.22, 0.2, 0.22),
        GL.heater,
      );
    }
    function grille(x, z) {
      S.add(flat, M(x, 0.03, z, 0, 1.7, 1, 1.7), C2.grille);
      fine(true);
      S.add(cyl6o, M(x, 0.55, z, 0, 0.32, 1.1, 0.32), COL.iron); // tree guard
      fine(false);
    }

    // Hot spots each section is dressed out from, nearest first.
    const HOT = {
      C: [
        [-288, 6],
        [-297, 48],
        [-264, 48],
        [-300, 92],
        [-314, -27],
        [-262, -17],
      ],
      Q: [
        [42, -30],
        [42, 80],
        [50, -10],
      ],
      E: [
        [203, 0],
        [203, 98],
        [190, -50],
        [190, 150],
        [260, -60],
        [260, 160],
      ],
    };
    const hot = (x, z) => {
      const k = secOf(x);
      let d = Infinity;
      for (const [hx, hz] of HOT[k])
        d = Math.min(d, Math.hypot(hx - x, hz - z));
      return d;
    };
    const region = (x, z) => {
      if (x < -480 || x > 452 || z < -480 || z > 480) return false;
      const k = secOf(x);
      if (k === "C") return x < -200 && hot(x, z) < 150;
      if (k === "Q") return x > 30 && x < 55.5 && hot(x, z) < 150;
      return x > 176 && hot(x, z) < 160;
    };

    // ---- tower flanks: behind the chalet rows ------------------------------
    S.sec = L.sec = "E";
    for (const [z0, z1] of [
      [-30, 26],
      [70, 126],
    ]) {
      // Festoon on posts along the chalet backs.
      const px = 199.3;
      let prev = null;
      for (let zz = z0 + 1; zz <= z1 - 1; zz += 7) {
        if (inKeep(px, zz, 0.1)) {
          prev = null;
          continue;
        }
        S.add(cyl6o, M(px, 1.8, zz, 0, 0.05, 3.6, 0.05), COL.iron);
        S.add(cone4, M(px, 3.66, zz, Math.PI / 4, 0.07, 0.12, 0.07), COL.iron);
        if (prev !== null) garland(px, prev, px, zz, 3.45, 0.45, 3, false);
        prev = zz;
        take(px, zz, 0.3);
      }
      // Hedged beds, benches facing the chalets and lit firs in tubs.
      let i = 0;
      for (let zz = z0 + 4; zz < z1 - 2; zz += 6.5, i++) {
        if (!can(205, 1)) break;
        const x = 202.6;
        if (i % 3 === 2) {
          if (!ok(x, zz, 1.3, null, 0.5)) continue;
          tubFir(x, zz, 2.2);
          take(x, zz, 1.4);
        } else {
          if (!okRect(x, zz, Math.PI / 2, 2.0, 0.75)) continue;
          if (inKeep(x, zz, 2.1)) continue;
          planter(x, zz, Math.PI / 2, 4.0, 1.4, i % 3 === 1);
          bench(200.6, zz, -Math.PI / 2);
          take(x, zz, 2.1);
        }
      }
    }
    // Firs flanking the axis entrances between the stall blocks.
    for (const [x, z] of [
      [179.5, 29.5],
      [195, 29.5],
      [179.5, 66.5],
      [195, 66.5],
    ])
      if (
        !RINGS.some((c) => Math.hypot(c[0] - x, c[1] - z) < c[2] + 1) &&
        !takenNear(x, z, 1.0)
      ) {
        tubFir(x, z, 2.8);
        take(x, z, 1.2);
      }
    // ---- streets ---------------------------------------------------------
    const ssegs = [];
    for (const s of rsegs) {
      const len = Math.hypot(s.bx - s.ax, s.bz - s.az),
        mx = (s.ax + s.bx) / 2,
        mz = (s.az + s.bz) / 2;
      if (len < 12) continue;
      if (s.rd.w > 14 && secOf(mx) !== "Q") continue;
      // Long avenues in pieces, so dressing grows out from the hot spots.
      const n = Math.ceil(len / 36);
      for (let i = 0; i < n; i++) {
        const a = i / n,
          b = (i + 1) / n,
          ax = s.ax + (s.bx - s.ax) * a,
          az = s.az + (s.bz - s.az) * a,
          bx = s.ax + (s.bx - s.ax) * b,
          bz = s.az + (s.bz - s.az) * b,
          cx = (ax + bx) / 2,
          cz = (az + bz) / 2;
        if (!region(cx, cz)) continue;
        ssegs.push({
          ...s,
          ax,
          az,
          bx,
          bz,
          len: len / n,
          mx: cx,
          mz: cz,
          d: hot(cx, cz),
          ends: [i === 0, i === n - 1],
        });
      }
    }
    ssegs.sort((a, b) => a.d - b.d);
    const walks = [];
    const LOOP_MAX = seg(6, 3);
    for (const s of ssegs) {
      const { rd, ax, az, len } = s,
        w = rd.w,
        ux = (s.bx - ax) / len,
        uz = (s.bz - az) / len,
        nx = -uz,
        nz = ux,
        ry = yawOf(ux, uz);
      const P = (t, o) => [ax + ux * t + nx * o, az + uz * t + nz * o];
      if (!can(s.mx, 0.62)) continue;
      enter(s.mx);
      const k = secOf(s.mx);
      // Facade distance from the road centre at t on side o (Infinity: none).
      const facade = (t, o) => {
        for (let off = w / 2 + 2; off <= w / 2 + 14; off += 0.5)
          if (nearBuilding(...P(t, o * off), 0.3)) return off;
        return Infinity;
      };
      // Garlands across the street on facing lantern pairs.
      if (w <= 14)
        for (let t = 8; t < len - 6; t += seg(26, 34)) {
          const [lx, lz] = P(t, -(w / 2 + 0.6)),
            [rx, rz] = P(t, w / 2 + 0.6);
          if (!ok(lx, lz, 0.35, rd, 0.15) || !ok(rx, rz, 0.35, rd, 0.15))
            continue;
          lamp(lx, lz);
          lamp(rx, rz);
          take(lx, lz, 0.7);
          take(rx, rz, 0.7);
          garland(lx, lz, rx, rz, 5.0, 0.7, seg(6, 4), true);
        }
      for (const o of [-1, 1]) {
        // Parked cars in the kerb lane (one side on narrow streets).
        if (w >= 9 || o > 0)
          for (let t = 8; t < len - 8; t += 5.4) {
            if (rnd() < 0.3) continue;
            const [cx, cz] = P(t, o * (w / 2 - 1.05));
            if (inKeep(cx, cz, 1.2) || takenNear(cx, cz, 1.2)) continue;
            if (roadGap(cx, cz, rd) < 1.4) continue;
            if (nearBuilding(cx, cz, 1.6)) continue;
            car(
              cx,
              cz,
              ry + (o > 0 ? 0 : Math.PI),
              rnd() < 0.55 ? 0 : rnd() < 0.8 ? 1 : 2,
              COL.cars[Math.floor(rnd() * COL.cars.length)],
            );
            take(cx, cz, 2.0);
          }
        // Pavement: terraces on the facade, planters and benches at the kerb.
        let slot = 0;
        for (let t = 6 + (o > 0 ? 2.5 : 0); t < len - 5; t += 6.5, slot++) {
          if (!can(s.mx)) break;
          const fo = facade(t, o);
          const room = fo - w / 2; // pavement width here
          if (room >= 6.4 && room < Infinity && slot % 3 !== 2) {
            const d = Math.min(3.0, room - 4.2),
              off = fo - 0.6 - d / 2,
              [tx, tz] = P(t, o * off),
              try_ = Math.atan2(o * nx, o * nz);
            if (d >= 2.2 && okRect(tx, tz, try_, 3.0, d / 2 - 0.1, rd)) {
              terrace(tx, tz, try_, 6, d);
              take(tx, tz, 2.6);
            }
          }
          // Slide along the kerb past street trees.
          let px = NaN,
            pz = NaN;
          for (const dt of [0, 1.6, -1.6, 3.2, -3.2]) {
            const tt = t + dt;
            if (tt < 4 || tt > len - 4) continue;
            const [qx, qz] = P(tt, o * (w / 2 + 1.25));
            if (!nearTree(qx, qz, 2.0) && !takenNear(qx, qz, 1.0)) {
              px = qx;
              pz = qz;
              break;
            }
          }
          if (!Number.isFinite(px)) continue;
          const pick = slot % 4;
          if (pick === 3 && room >= 3.5 && ok(px, pz, 0.6, rd, 0.4)) {
            bench(px, pz, ry + (o > 0 ? Math.PI : 0));
            take(px, pz, 1.1);
            const bx = px + ux * 1.4,
              bz = pz + uz * 1.4;
            if (ok(bx, bz, 0.25, rd, 0.3)) bin(bx, bz);
          } else if (room >= 3.2 && ok(px, pz, 1.0, rd, 0.25)) {
            const big = room >= 7 && pick === 1;
            planter(px, pz, ry, big ? 3.8 : 3.0, 1.15, big);
            take(px, pz, 1.9);
          }
          // Kiosk clusters on the widest pavements.
          if (room >= 9 && room < Infinity && pick === 2) {
            const [kx, kz] = P(t, o * (w / 2 + 3.6));
            if (ok(kx, kz, 1.9, rd, 0.8)) {
              kiosk(kx, kz, ry + (o > 0 ? Math.PI : 0));
              take(kx, kz, 2.4);
              const [mx, mz] = P(t + 4, o * (w / 2 + 3.2));
              if (ok(mx, mz, 1.0, rd, 0.8)) {
                morris(mx, mz);
                take(mx, mz, 1.4);
              }
            }
          }
        }
        // Potelets at both street ends.
        fine(true);
        for (const t0 of [3, len - 3]) {
          if (!s.ends[t0 < len / 2 ? 0 : 1]) continue;
          for (let j = -1; j <= 1; j++) {
            const [bx, bz] = P(t0 + j * 1.5, o * (w / 2 + 0.35));
            if (ok(bx, bz, 0.1, rd, 0.1)) bollard(bx, bz);
          }
        }
        fine(false);
        // Walkers along the dressed pavement, out and back.
        if (k === "C" && walks.length < LOOP_MAX && len > 30) {
          const off = w / 2 + 3.3,
            pts = [P(5, o * off), P(len - 5, o * off)];
          let clear = true;
          for (let t = 5; t <= len - 5 && clear; t += 3) {
            const [x, z] = P(t, o * off);
            if (inKeep(x, z, 0.3) || nearBuilding(x, z, 0.5)) clear = false;
            if (roadGap(x, z, null) < 0.6) clear = false;
          }
          if (clear) {
            const p2 = [P(len - 5, o * (off + 1.2)), P(5, o * (off + 1.2))];
            if (p2.every(([x, z]) => !nearBuilding(x, z, 0.4))) {
              walks.push(1);
              loops.push({
                zone: 1,
                pts: [...pts, ...p2],
                d: seg(0.05, 0.03),
                browse: null,
                idle: 0.4,
              });
            }
          }
        }
      }
    }

    // Grilles round the street trees near the dressed streets (not on lawns).
    const greens = (map?.green ?? [])
      .map((g) => g?.p ?? g)
      .filter((p) => Array.isArray(p) && p.length >= 6)
      .map((p) => prepare(p));
    for (let i = 0; i < trees.length; i += 2) {
      const x = trees[i],
        z = trees[i + 1];
      if (!region(x, z) || inKeep(x, z, 1) || !can(x, 0.7)) continue;
      if (greens.some((g) => contains(g, x, z))) continue;
      if (roadGap(x, z, null) < 0.9) continue;
      enter(x);
      grille(x, z);
    }

    // ---- broad paving ----------------------------------------------------
    const step = seg(8, 10);
    const cand = [];
    for (const [x0, x1, z0, z1] of [
      [-480, -200, -160, 260],
      [30, 56, -300, 300],
      [176, 452, -110, 200],
    ])
      for (let x = x0; x <= x1; x += step)
        for (let z = z0; z <= z1; z += step) {
          const jx = x + (rnd() - 0.5) * 3,
            jz = z + (rnd() - 0.5) * 3;
          if (region(jx, jz)) cand.push([jx, jz, hot(jx, jz)]);
        }
    cand.sort((a, b) => a[2] - b[2]);
    // Direction of the nearest street, to align islands with it.
    const along = (x, z) => {
      let best = Infinity,
        ry = 0;
      for (const s of rsegs) {
        if (x < s.x0 - 40 || x > s.x1 + 40 || z < s.z0 - 40 || z > s.z1 + 40)
          continue;
        const d = segDist(x, z, s.ax, s.az, s.bx, s.bz);
        if (d < best) {
          best = d;
          ry = Math.atan2(-(s.bz - s.az), s.bx - s.ax);
        }
      }
      return ry;
    };
    for (const [x, z] of cand) {
      if (!can(x)) continue;
      const k = secOf(x);
      // Quay strip: narrow, so islands only, kept in from the parapet.
      const r = k === "Q" ? 1.6 : 2.8;
      if (!ok(x, z, r + 1.1, null, 0.9, r + 0.4)) continue;
      if (greens.some((g) => contains(g, x, z))) continue;
      if (roadGap(x, z, null) > 26) continue; // courtyards nobody sees
      enter(x);
      const ry = along(x, z),
        u = rnd();
      if (k === "Q" || u < 0.45) {
        const l = k === "Q" ? 4.2 : 5 + rnd() * 2.5,
          wd = k === "Q" ? 1.6 : 2.4 + rnd() * 0.8;
        if (!okRect(x, z, ry, l / 2, wd / 2)) continue;
        planter(x, z, ry, l, wd, rnd() < 0.6);
        take(x, z, Math.max(l, wd) / 2 + 0.6);
      } else if (u < 0.7) {
        // Bench pair facing across a small hedge bed.
        planter(x, z, ry, 3.2, 1.2, false);
        const [ax2, az2] = rot(x, z, ry, 0, 1.45),
          [bx2, bz2] = rot(x, z, ry, 0, -1.45);
        bench(ax2, az2, ry);
        bench(bx2, bz2, ry + Math.PI);
        bin(...rot(x, z, ry, 2.2, 0));
        take(x, z, 2.6);
      } else if (u < 0.9) {
        tubFir(x, z, 2.4 + rnd() * 1.2);
        gifts(...rot(x, z, ry, 1.3, 0.4), ry + 0.4);
        if (rnd() < 0.5) bench(...rot(x, z, ry, -1.2, 1.6), ry);
        take(x, z, 2.4);
      } else {
        kiosk(x, z, ry);
        bench(...rot(x, z, ry, 3.0, 0.6), ry + Math.PI / 2);
        take(x, z, 2.8);
      }
    }

    // ---- DC41 PLAZA: winter market paving on the forecourt ----------------
    // The owner's ride camera (user2.png, midride.jpg) still saw broad bare
    // tiles round the carousel, the big fir, the spawn and above all the
    // 66 x 35 m behind the north chalet row (x -30..36, z -20..-60).
    // References: the Trocadero village photos (1353083, 1353113, 14 Dec
    // 2026: warm stone, red and gold, strings of gold bulbs). Original art:
    //   - inset stone rings round the carousel plinth with red and cream
    //     wedges echoing its canopy, a star rosette round the fir;
    //   - a red, gold and granite medallion with radial rays on the spawn
    //     ground and a bigger one behind the north row, ringed by green iron
    //     posts with red bows and gold finials carrying gold light strings;
    //   - a granite and red edging band along the north chalet backs and
    //     red diamond runners down both chalet promenades.
    // Only flat inlays at paving level (nothing to float or block when the
    // fir, carousel or stalls fall, no footprints, spawn and paths open) and
    // free-standing posts behind the north row, clear of every chalet,
    // lantern, road and lawn. Quay section (Q) of the existing two meshes:
    // no new draws, about 6k indices (fewer on phones).
    {
      S.sec = L.sec = "Q";
      fine(false);
      const PZ = {
        edge: C2.graniteDark,
        stone: lin(0xd6c8aa),
        sand: lin(0xb39a74),
        red: lin(0x8e1a1e),
        wine: lin(0x5c1016),
        gold: lin(0xc9a04a),
        bow: C2.gift[0],
        iron: lin(0x1d3326),
      };
      const RS = seg(36, 24),
        Y0 = 0.02,
        Y1 = 0.036,
        TAU = Math.PI * 2;
      const rhomb = new T.CircleGeometry(1, 4).rotateX(-Math.PI / 2);
      // Flat ring band (or arc) at paving level.
      const ring = (x, z, r0, r1, col, y = Y0, n = RS, t0 = 0, tl = TAU) => {
        const g = new T.RingGeometry(r0, r1, n, 1, t0, tl).rotateX(
          -Math.PI / 2,
        );
        S.add(g, M(x, y, z), col);
        g.dispose();
      };
      // Flat bar from radius r0 to r1 along angle a.
      const ray = (x, z, a, r0, r1, w, col, y = Y1) => {
        const rm = (r0 + r1) / 2;
        S.add(
          flat,
          M(x + Math.cos(a) * rm, y, z - Math.sin(a) * rm, a, r1 - r0, 1, w),
          col,
        );
      };
      // Eight-point star: long gold points, short red ones between.
      const star = (x, z, l, a0 = 0) => {
        for (let i = 0; i < 8; i++) {
          const a = a0 + (i * Math.PI) / 4,
            ll = i % 2 ? l * 0.6 : l;
          S.add(
            rhomb,
            M(
              x + (Math.cos(a) * ll) / 2,
              Y1 + 0.008 * (i % 2),
              z - (Math.sin(a) * ll) / 2,
              a,
              ll / 2,
              1,
              ll * 0.16,
            ),
            i % 2 ? PZ.red : PZ.gold,
          );
        }
      };
      // Medallion: granite rims, red band, gold line, warm field with rays.
      const medallion = (x, z, R, rays) => {
        const ri = R * 0.42;
        ring(x, z, R - 0.4, R, PZ.edge);
        ring(x, z, R - 1.3, R - 0.4, PZ.red);
        ring(x, z, R - 1.55, R - 1.3, PZ.gold, Y1);
        ring(x, z, ri, R - 1.55, PZ.stone);
        for (let i = 0; i < rays; i++)
          ray(
            x,
            z,
            ((i + 0.5) / rays) * TAU,
            ri + 0.3,
            R - 1.8,
            i % 2 ? 0.35 : 0.7,
            i % 2 ? PZ.gold : PZ.sand,
          );
        ring(x, z, ri - 0.35, ri, PZ.edge);
        star(x, z, ri - 0.5);
      };

      // Carousel: rings out from the plinth (r 7.1), red and cream wedges.
      {
        const x = 38,
          z = -9;
        ring(x, z, 7.3, 7.7, PZ.edge);
        ring(x, z, 7.7, 9.4, PZ.stone);
        for (let i = 0; i < 8; i++)
          ring(x, z, 7.7, 9.4, PZ.red, Y1, 3, (i * TAU) / 8, TAU / 16);
        ring(x, z, 9.4, 9.7, PZ.gold, Y1);
        ring(x, z, 9.7, 10.1, PZ.edge);
      }
      // Big fir (r 3.6 boughs over a 1.6 m planter): star rosette.
      {
        const x = 42,
          z = 27,
          n = seg(28, 20);
        ring(x, z, 3.9, 4.2, PZ.gold, Y1, n);
        ring(x, z, 4.2, 5.6, PZ.wine, Y0, n);
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4 + Math.PI / 8,
            [rx, rz] = [x + Math.cos(a) * 4.9, z - Math.sin(a) * 4.9];
          S.add(rhomb, M(rx, Y1, rz, a, 0.65, 1, 0.3), PZ.gold);
        }
        ring(x, z, 5.6, 6.0, PZ.edge, Y0, n);
      }
      // Spawn ground, between the chalet rows (flat only: vehicles, dinosaur
      // and the opening sightline unaffected).
      medallion(6, 26, 10.5, 24);

      // Behind the north row: chalet backs at z -18.7.
      ray(0, -20.6, 0, -27, 27, 0.4, PZ.edge, Y0);
      ray(0, -21.3, 0, -27, 27, 0.8, PZ.red, Y0);
      ray(0, -21.75, 0, -27, 27, 0.14, PZ.gold);
      ray(0, -22.2, 0, -27, 27, 0.4, PZ.edge, Y0);
      // Winter garden medallion and its ring of lit posts.
      const BX = 2,
        BZ = -40,
        BR = 12.5;
      medallion(BX, BZ, BR, 16);
      // Axis runner from the edging band to the medallion.
      ray(BX, -22.4, Math.PI / 2, 0, 5.1, 1.6, PZ.sand);
      ray(BX, -22.4, Math.PI / 2, 0.3, 4.8, 0.3, PZ.gold, Y1 + 0.008);
      const NP = 8,
        PR = BR + 1.3,
        tops = [];
      for (let i = 0; i < NP; i++) {
        const a = ((i + 0.5) / NP) * TAU,
          px = BX + Math.cos(a) * PR,
          pz = BZ - Math.sin(a) * PR;
        S.add(cyl6o, M(px, 1.7, pz, 0, 0.06, 3.4, 0.06), PZ.iron);
        S.add(box, M(px, 2.55, pz, Math.PI / 4, 0.24, 0.3, 0.24), PZ.bow);
        S.add(cone4, M(px, 3.55, pz, Math.PI / 4, 0.1, 0.3, 0.1), PZ.gold);
        L.add(
          box,
          M(px, 3.28, pz, Math.PI / 4, 0.17, 0.17, 0.17, 0, Math.PI / 4),
          GL.star,
        );
        take(px, pz, 0.4);
        tops.push([px, pz]);
      }
      for (let i = 0; i < NP; i++) {
        const [ax, az] = tops[i],
          [bx, bz] = tops[(i + 1) % NP];
        garland(ax, az, bx, bz, 3.15, 0.55, seg(3, 2), false);
      }

      // Promenade runners: gold lines and red diamonds down both chalet
      // fronts (north z -10, south z 61), stopping short of the arch.
      for (const zc of [-10, 61]) {
        ray(0, zc - 2.6, 0, -24, 26, 0.18, PZ.gold);
        ray(0, zc + 2.6, 0, -24, 26, 0.18, PZ.gold);
        for (let x = -22.5; x <= 25; x += seg(3.4, 4.75))
          S.add(rhomb, M(x, Y1, zc, 0, 0.9, 1, 0.9), PZ.red);
      }
      rhomb.dispose();
    }

    S.sec = L.sec = "E";
    fine(false);
    dressStats = {
      C: spent("C"),
      Q: spent("Q"),
      E: spent("E"),
      streets: ssegs.length,
      fill: cand.length,
    };
  }

  // ---- parked cars on their springs (R26) ----------------------------------
  // Slot i: (car id, dip, roll, pitch) and its squash. Id 0 matches nothing.
  const RIDE_SLOTS = 8;
  const rideU = {
    carRide: { value: Array.from({ length: RIDE_SLOTS }, () => new T.Vector4()) },
    carSquash: { value: new Float32Array(RIDE_SLOTS) },
  };
  for (const m of [lit, glow]) {
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, rideU);
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
          attribute vec3 carPose;
          uniform vec4 carRide[${RIDE_SLOTS}];
          uniform float carSquash[${RIDE_SLOTS}];`,
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          if (carPose.x > 0.5)
            for (int i = 0; i < ${RIDE_SLOTS}; i++)
              if (abs(carRide[i].x - carPose.x) < 0.5) {
                float sq = carSquash[i] * smoothstep(0.25, 1.1, transformed.y);
                transformed.y = transformed.y * (1.0 - sq) + carRide[i].y + carPose.z * carRide[i].z - carPose.y * carRide[i].w;
              }`,
        );
    };
    m.customProgramCacheKey = () => "paris-avenues-ride";
  }
  const slots = new Array(RIDE_SLOTS).fill(null),
    discs = [],
    rel = { gap: Infinity },
    stomps = civil.stompFeed();
  function wake(c) {
    if (c.slot >= 0) return true;
    const i = slots.indexOf(null);
    if (i < 0) return false;
    slots[i] = c;
    c.slot = i;
    return true;
  }
  function ride(dt, dino) {
    civil.dinoDiscs(dino, discs);
    const landed = stomps.take();
    if (!discs.length) for (const c of slots) if (c) c.held = false;
    if (discs.length)
      for (const c of parked) {
        if (Math.abs(c.x - discs[0][0]) + Math.abs(c.z - discs[0][1]) > 26) {
          c.held = false;
          continue;
        }
        let on = false;
        for (const d of discs) {
          if (civil.clearAbove(d[3], 0, c.h)) continue;
          // Parked: over the tail counts as on it too.
          const how = civil.relate(d[0] - c.x, d[1] - c.z, d[2], c.fx, c.fz, c.half, c.hw, rel);
          if (how === civil.HELD || how === civil.TAIL) on = true;
        }
        if (on && !c.held && wake(c)) civil.bump(c, 1, c.id % 2 ? 1 : -1);
        c.held = on && c.slot >= 0;
      }
    for (const st of landed)
      for (const c of parked) {
        const k = civil.stompStrength(Math.hypot(c.x - st.x, c.z - st.z), st);
        if (k > 0 && wake(c)) civil.stompHit(c, k, c.id % 2 ? 1 : -1);
      }
    for (let i = 0; i < RIDE_SLOTS; i++) {
      const c = slots[i],
        u = rideU.carRide.value[i];
      if (!c) continue;
      civil.settle(c, dt, 0, c.held);
      if (civil.atRest(c)) {
        slots[i] = null;
        c.slot = -1;
        u.set(0, 0, 0, 0);
        rideU.carSquash.value[i] = 0;
        continue;
      }
      u.set(c.id, c.dip, c.tilt, c.pitch);
      rideU.carSquash.value[i] = c.squash;
    }
  }

  // ---- meshes --------------------------------------------------------------
  const solid = S.mesh(lit, "paris-avenues-lit");
  const lights = L.mesh(glow, "paris-avenues-lights");
  for (const m of [solid, lights]) {
    if (!m) continue;
    m.castShadow = false;
    m.receiveShadow = m === solid;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    root.add(m);
  }

  // R26 news kiosks: hide a tag's vertices by collapsing them to one point
  // under the kiosk (zero-area triangles draw nothing; the meshes cast no
  // shadow), restore them from a saved copy. Each run of indices uploads as
  // its own update range.
  const newsSaved = new Map(); // mesh -> tag -> Float32Array of xyz
  function newsSet(m, tag, hide, x, z) {
    const list = m?.userData.news?.get(tag);
    if (!list) return;
    const pos = m.geometry.attributes.position,
      a = pos.array;
    let per = newsSaved.get(m);
    if (!per) newsSaved.set(m, (per = new Map()));
    let keep = per.get(tag);
    if (!keep) {
      keep = new Float32Array(list.length * 3);
      list.forEach((v, j) => keep.set(a.subarray(v * 3, v * 3 + 3), j * 3));
      per.set(tag, keep);
    }
    let from = -1,
      last = -2;
    const flush = () => {
      if (from >= 0) pos.addUpdateRange(from * 3, (last - from + 1) * 3);
    };
    list.forEach((v, j) => {
      if (hide) a.set([x, -2, z], v * 3);
      else a.set(keep.subarray(j * 3, j * 3 + 3), v * 3);
      if (v !== last + 1) {
        flush();
        from = v;
      }
      last = v;
    });
    flush();
    pos.needsUpdate = true;
  }
  function newsShow(k, on) {
    const n = newsKiosks[k - 1];
    if (!n || n.on === on) return;
    n.on = on;
    for (const m of [solid, lights]) {
      newsSet(m, k, on, n.x, n.z);
      newsSet(m, -k, !on, n.x, n.z);
    }
  }
  // Every wreck starts hidden.
  for (const n of newsKiosks)
    for (const m of [solid, lights]) newsSet(m, -n.k, true, n.x, n.z);
  // Not uploaded yet: the first upload sends the whole buffer anyway.
  for (const m of [solid, lights])
    m?.geometry.attributes.position.clearUpdateRanges();

  // Each section by camera distance to its plan bounds: [coarse, fine]. The
  // tower district's coarse part always draws (as before DC41); Chaillot is
  // 300 m from the bridge and the spawn, so it costs nothing there.
  const FAR = seg(130, 80);
  const REACH = {
    C: [seg(210, 150), seg(110, 70)],
    Q: [seg(240, 170), 0],
    E: [seg(380, 300), FAR],
  };
  const boxes = {};
  for (const k of ["C", "Q", "E"]) {
    const a = S.box[k],
      b = L.box[k];
    boxes[k] =
      a && b
        ? [
            Math.min(a[0], b[0]),
            Math.max(a[1], b[1]),
            Math.min(a[2], b[2]),
            Math.max(a[3], b[3]),
          ]
        : (a ?? b);
  }
  let shownKey = null;
  function update(dt, camera, dino) {
    if (dt > 0) ride(Math.min(0.1, dt), dino);
    const cx = camera?.position?.x,
      cz = camera?.position?.z;
    const on = new Set();
    for (const k of ["C", "Q", "E"]) {
      const b = boxes[k];
      if (!b) continue;
      let d = 0;
      if (Number.isFinite(cx) && Number.isFinite(cz))
        d = Math.hypot(
          Math.max(b[0] - cx, 0, cx - b[1]),
          Math.max(b[2] - cz, 0, cz - b[3]),
        );
      if (d < REACH[k][0]) on.add(k === "Q" ? "Qc" : k + "c");
      if (k !== "Q" && d < REACH[k][1]) on.add(k + "f");
    }
    const key = [...on].join();
    if (key === shownKey) return;
    shownKey = key;
    for (const m of [solid, lights]) {
      if (!m) continue;
      const r = m.userData.ranges;
      let lo = Infinity,
        hi = -Infinity;
      for (const k of on)
        if (r[k][1] > r[k][0]) {
          lo = Math.min(lo, r[k][0]);
          hi = Math.max(hi, r[k][1]);
        }
      if (hi > lo) m.geometry.setDrawRange(lo, hi - lo);
      else m.geometry.setDrawRange(0, 0);
    }
  }
  update(0, null);

  const stats = {
    cars: carCount,
    parkedRide: parked.length,
    newsKiosks: newsKiosks.length,
    lamps: lampCount,
    crossings: crossings.length,
    edgeSegments: segs.length,
    loops: loops.length,
    footprints: footprints.length,
    indices: (solid?.userData.full ?? 0) + (lights?.userData.full ?? 0),
    coarseIndices:
      (solid?.userData.coarse ?? 0) + (lights?.userData.coarse ?? 0),
    dressed: dressStats,
  };
  update.debug = { stats, solid, lights, parked, slots, rideU, newsKiosks };
  update.dispose = stomps.close;
  // DEV: live tests read the parked cars (held, dip, tilt, squash) here.
  if (import.meta.env?.DEV && typeof window !== "undefined") window.__parisCars = update.debug;
  return { footprints, update, loops, root, stats };
}
