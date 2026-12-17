// DC32 TRAFFIC: London's evening traffic across Westminster Bridge.
//
// A left-hand stream of red double-deck buses, the odd open-top heritage
// Routemaster (decorated for Christmas, as in the December footage) and
// black cabs, running Parliament Street -> Bridge Street -> the bridge ->
// Westminster Bridge Road and back, in the real lanes: the bridge's
// carriageway is z 42.2..53.8 with lane dividers at 45.1, 48 and 50.9
// (london-river.js), so eastbound traffic keeps to the north lanes
// (z 43.65 kerb, 46.55) and westbound to the south lanes (52.35 kerb, 49.45).
//
// Everything is static geometry built here (no assets, no downloads): one
// instanced mesh per body type, one for every wheel and one for the light
// pools the lamps throw on the wet road, so 5 draw calls and no shadow pass
// (a dark contact patch is baked under each body). A vehicle appears or
// leaves only where the camera cannot see it (272 m away, past the street
// view's far plane, or outside the view), so nothing pops in. Only vehicles
// within the camera's far plane are drawn, the nearest first.
//
// Traffic is visual only: it never blocks the game. It yields instead: a
// vehicle brakes progressively for the dinosaur, the crews' vehicles and the
// rollers in its lane and stops short of them. It only ever drives forward,
// never through the vehicle ahead or a blockage. One the dinosaur steps on
// holds where it stands (bar a small bounded give, clear of the vehicle
// behind), dips and rocks on its springs, then drives on once the dinosaur
// has moved off or is clear above its roof. Braking dips the nose, flares
// the brake lights on the wet road and, when hard, throws a little spray.
//
// buildTraffic(scene, mobile) returns update(dt, camera, dino, vans, pairs):
// dino and vans/pairs are Object3Ds (position, rotation.y, visible).

import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// ---- routes ------------------------------------------------------------
// Road centre lines from london-map.json: Parliament Street and Whitehall (road
// 869, held at x 47.8, and 50.4 north of z -190, so the west kerb lane
// clears the facades and the blocks standing into the road), Bridge Street (867),
// the bridge, and Westminster Bridge Road (868) as far as x 268, where the
// compressed map sets Urbanest and Waterloo Station across the road. The
// north end lies past the play circle (radius 450); at the east end a
// vehicle arrives or leaves only out of the camera's view, and waits at
// the junction while that spot is in view.
const ROUTE = [
  [50.4, -462, 0],
  [50.4, -200, 10],
  [47.8, -184, 10],
  [47.8, 48, 10],
  [150, 48, 0],
  [268, 51, 0],
];
// Lane centres from the road centre line, to the left of travel.
const LANES = [
  { offset: 4.35, kerb: true },
  { offset: 1.45, kerb: false },
];
// Speeds (m/s): the bridge is 20 mph (8.9 m/s).
const CRUISE = { bus: 7.6, heritage: 6.8, cab: 8.6 };
// A route end is out of sight beyond this distance from the camera: the
// street camera's far plane is at most 258 m (arena.js STREET_FAR + haze),
// and from the district view's height a car is a speck.
const HIDE_AT = 272;
// Radius (m) of the sphere a vehicle at a route end must keep out of view.
const END_SPHERE = 9;
// Contact rules (m, m/s): the bumper-to-bumper gap kept in a queue, how far
// short of a blockage a vehicle stops, the most a held vehicle gives
// backwards in all and how fast, and how far the dinosaur's feet must be
// above a roof to leave the vehicle free.
const GAP = 1.5,
  STOP = 0.4,
  YIELD = 0.6,
  YIELD_V = 1.2,
  CLEAR = 0.6;
// Obstacle points along a crew vehicle (m ahead of its origin): a sleigh's
// reaches out over its reindeer team.
const VAN_REACH = [-2, 1.5],
  SLEIGH_REACH = [-2, 1.5, 5, 8.5];

// Samples the route as a smooth centre line every metre: straight runs with
// a circular fillet at each bend.
function centreLine(points) {
  const out = [];
  const push = (x, z) => {
    const last = out[out.length - 1];
    if (!last || Math.hypot(x - last[0], z - last[1]) > 1e-6) out.push([x, z]);
  };
  // Corner points replaced by fillet entry/exit with arcs.
  const pts = points.map(([x, z]) => [x, z]);
  let from = pts[0];
  push(from[0], from[1]);
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i],
      r = points[i][2];
    if (i === pts.length - 1 || !r) {
      line(from, p);
      from = p;
      continue;
    }
    const n = pts[i + 1],
      ax = p[0] - from[0],
      az = p[1] - from[1],
      bx = n[0] - p[0],
      bz = n[1] - p[1],
      la = Math.hypot(ax, az),
      lb = Math.hypot(bx, bz),
      ux = ax / la,
      uz = az / la,
      vx = bx / lb,
      vz = bz / lb,
      turn = Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz),
      cut = Math.min(r * Math.tan(Math.abs(turn) / 2), la * 0.45, lb * 0.45),
      rr = Math.abs(turn) > 1e-3 ? cut / Math.tan(Math.abs(turn) / 2) : 0,
      s = [p[0] - ux * cut, p[1] - uz * cut];
    line(from, s);
    if (rr > 0) {
      // Centre on the inside of the bend.
      const side = Math.sign(turn),
        cx = s[0] - uz * rr * side,
        cz = s[1] + ux * rr * side,
        a0 = Math.atan2(s[1] - cz, s[0] - cx),
        steps = Math.max(2, Math.ceil((Math.abs(turn) * rr) / 1));
      for (let k = 1; k <= steps; k++) {
        const a = a0 + (turn * k) / steps;
        push(cx + Math.cos(a) * rr, cz + Math.sin(a) * rr);
      }
    }
    from = [p[0] + vx * cut, p[1] + vz * cut];
  }
  return out;
  function line(a, b) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]),
      steps = Math.max(1, Math.ceil(l));
    for (let k = 1; k <= steps; k++)
      push(a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps);
  }
}
// One lane: the centre line offset to the left of travel, with arc lengths.
function makeLane(centre, offset, kerb, dir) {
  const n = centre.length,
    xs = new Float32Array(n),
    zs = new Float32Array(n),
    ss = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = centre[Math.max(0, i - 1)],
      b = centre[Math.min(n - 1, i + 1)],
      tx = b[0] - a[0],
      tz = b[1] - a[1],
      l = Math.hypot(tx, tz) || 1;
    // Left of travel: heading (tx, tz) -> left (tz, -tx).
    xs[i] = centre[i][0] + (tz / l) * offset;
    zs[i] = centre[i][1] - (tx / l) * offset;
    if (i) ss[i] = ss[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
  }
  return { xs, zs, ss, length: ss[n - 1], kerb, dir, cars: [], blocks: [], wait: 0 };
}
// Point and heading at arc length s (hint: an index near it, kept per car).
function sample(lane, s, out, hint = 0) {
  const { ss, xs, zs } = lane,
    n = ss.length;
  s = Math.max(0, Math.min(lane.length, s));
  let i = Math.max(0, Math.min(n - 2, hint));
  while (i > 0 && ss[i] > s) i--;
  while (i < n - 2 && ss[i + 1] < s) i++;
  const k = (s - ss[i]) / Math.max(1e-6, ss[i + 1] - ss[i]);
  out.x = xs[i] + (xs[i + 1] - xs[i]) * k;
  out.z = zs[i] + (zs[i + 1] - zs[i]) * k;
  out.i = i;
  return out;
}

// ---- geometry ------------------------------------------------------------
// Every vehicle is built here from flat panels and extrusions: no textures,
// no assets. A part is a non-indexed geometry with position, normal, color
// (linear), emis (vec3, added light), rough (float) and seg (float): seg > 0
// marks one stroke of a route-number display, lit or dark per vehicle by its
// route (see vehicleMaterial), so one mesh shows many route numbers.
const linear = (hex) => new T.Color(hex);
function paint(g, color, emis = [0, 0, 0], rough = 0.5, seg = 0) {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes))
    if (k !== "position" && k !== "normal") g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count,
    c = new Float32Array(n * 3),
    e = new Float32Array(n * 3),
    r = new Float32Array(n).fill(rough),
    sg = new Float32Array(n).fill(seg);
  const col = color.isColor ? color : linear(color);
  for (let i = 0; i < n; i++) {
    c.set([col.r, col.g, col.b], i * 3);
    e.set(emis, i * 3);
  }
  g.setAttribute("color", new T.BufferAttribute(c, 3));
  g.setAttribute("emis", new T.BufferAttribute(e, 3));
  g.setAttribute("rough", new T.BufferAttribute(r, 1));
  g.setAttribute("seg", new T.BufferAttribute(sg, 1));
  g.clearGroups();
  return g;
}
// A flat polygon (3 or 4 corners, [x, y, z]) facing `normal`, lifted `lift`
// metres off the surface along it: layers (window band 1.2 cm, glass 2.2,
// people 3.2, glints 4) stack without fighting.
function panel(corners, normal, color, emis, rough = 0.2, lift = 0.012, seg = 0) {
  const nx = normal[0],
    ny = normal[1],
    nz = normal[2],
    l = Math.hypot(nx, ny, nz),
    o = lift / l;
  const p = corners.map(([x, y, z]) => [x + nx * o, y + ny * o, z + nz * o]);
  const tris = p.length === 4 ? [p[0], p[1], p[2], p[0], p[2], p[3]] : p;
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]],
      cx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
      cy = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
      cz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (cx * nx + cy * ny + cz * nz < 0) [tris[t + 1], tris[t + 2]] = [c, b];
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(new Float32Array(tris.flat()), 3));
  const nn = new Float32Array(tris.length * 3);
  for (let i = 0; i < tris.length; i++) nn.set([nx / l, ny / l, nz / l], i * 3);
  g.setAttribute("normal", new T.BufferAttribute(nn, 3));
  return paint(g, color, emis, rough, seg);
}
const L1 = 0.012,
  L2 = 0.022,
  L3 = 0.032,
  L4 = 0.04;
// A face of the body as a 2D frame: u runs to the viewer's right, v up.
// to(u, v) gives the point; n is the outward normal.
const faces = (L, hw) => ({
  front: { to: (u, v) => [u, v, L], n: [0, 0, 1] },
  rear: { to: (u, v) => [-u, v, -L], n: [0, 0, -1] },
  // Nearside (+x, the kerb) seen from the pavement: front is to the left.
  near: { to: (u, v) => [hw, v, -u], n: [1, 0, 0] },
  off: { to: (u, v) => [-hw, v, u], n: [-1, 0, 0] },
});
// A rectangle on a face, from u0..u1 and v0..v1.
const rect = (f, u0, v0, u1, v1, color, emis, rough, lift = L1, seg = 0) =>
  panel([f.to(u0, v0), f.to(u1, v0), f.to(u1, v1), f.to(u0, v1)], f.n, color, emis, rough, lift, seg);
// A quad on a face from four [u, v] corners.
const quad = (f, uv, color, emis, rough, lift = L1) =>
  panel(uv.map(([u, v]) => f.to(u, v)), f.n, color, emis, rough, lift);
// A polygon (fan) of `n` corners on a face: lamps, heads, wheel nuts.
function disc(parts, f, cu, cv, r, n, color, emis, rough = 0.15, lift = L2, sy = 1) {
  const p = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + Math.PI / n;
    p.push(f.to(cu + Math.cos(a) * r, cv + Math.sin(a) * r * sy));
  }
  for (let k = 1; k < n - 1; k++) parts.push(panel([p[0], p[k], p[k + 1]], f.n, color, emis, rough, lift));
}
// A thin strip along a polyline of [u, v] points on a face (trim, seams).
function strip(parts, f, pts, w, color, emis, rough = 0.3, lift = L2) {
  for (let k = 0; k + 1 < pts.length; k++) {
    const [u0, v0] = pts[k],
      [u1, v1] = pts[k + 1],
      l = Math.hypot(u1 - u0, v1 - v0) || 1,
      nu = (-(v1 - v0) / l) * (w / 2),
      nv = ((u1 - u0) / l) * (w / 2);
    parts.push(quad(f, [[u0 - nu, v0 - nv], [u1 - nu, v1 - nv], [u1 + nu, v1 + nv], [u0 + nu, v0 + nv]], color, emis, rough, lift));
  }
}
// A box (centre, size), painted.
function box(cx, cy, cz, sx, sy, sz, color, emis, rough) {
  const g = new T.BoxGeometry(sx, sy, sz);
  g.translate(cx, cy, cz);
  return paint(g, color, emis, rough);
}
// The dark patch under a body where the road gets no light: a contact shadow
// that costs no draw call.
const under = (hw, L) =>
  panel([[-hw + 0.1, 0.012, -L + 0.2], [hw - 0.1, 0.012, -L + 0.2], [hw - 0.1, 0.012, L - 0.2], [-hw + 0.1, 0.012, L - 0.2]], [0, 1, 0], 0x050505, undefined, 1, 0);
// The body: a side profile ([z, y] polygon, forward is +z) extruded across
// the width w. The extrusion's edges are rounded inwards (bevelOffset -b),
// so the roof and the corners read soft from the high camera.
function shell(profile, w, color, rough = 0.42, b = 0.07, segs = 2) {
  const sh = new T.Shape(profile.map(([z, y]) => new T.Vector2(z, y)));
  const g = new T.ExtrudeGeometry(sh, {
    depth: w - 2 * b,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelOffset: -b,
    bevelSegments: segs,
    curveSegments: 1,
  });
  g.translate(0, 0, -(w - 2 * b) / 2);
  // shape x (forward) -> +z; extrusion z -> x (a rotation keeps winding)
  g.rotateY(-Math.PI / 2);
  g.deleteAttribute("normal");
  g.computeVertexNormals();
  return paint(g, color, [0, 0, 0], rough);
}
// A seeded stream for the build, so every peer builds the same vehicles.
function stream(seed) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

// Colours and lights. Emission is linear radiance (bloom starts near 1.35).
const RED = 0xb81d17,
  RED_DARK = 0x7a120f,
  BLACK = 0x0b0b0c,
  TYRE = 0x111111,
  GOLD = 0xd9a63a,
  GOLD_GLOW = [0.32, 0.22, 0.06],
  CHROME = 0xb9bcbf,
  // Tinted glass: dark, smooth (it takes the sky's reflection), with the
  // saloon's lights behind it; passengers stand out dark against them.
  // R26: darker glass and a dimmer saloon, so the glazing reads as dark
  // tinted glass with figures, not tan panels, from the chase camera
  GLASS = 0x0a0f13,
  INSIDE = [0.045, 0.038, 0.027],
  SEATS = [0.05, 0.042, 0.03],
  WARM = [0.11, 0.075, 0.035],
  GLINT = 0x46525a,
  SHEEN = 0x26303a,
  SHEEN_GLOW = [0.07, 0.078, 0.09],
  BEZEL = 0x2c2e31,
  HEAD = [3.4, 3.2, 2.8],
  DRL = [2.2, 2.2, 2.1],
  TAIL = [3.2, 0.12, 0.08],
  AMBER = [2.0, 0.9, 0.05],
  LED = [2.1, 1.35, 0.18],
  BLIND = [0.9, 0.65, 0.12];
// Coats, hair and hats for the passengers' silhouettes.
const COATS = [0x14161b, 0x221816, 0x2e2219, 0x18222b, 0x3a1518, 0x1d2024, 0x2a2a2e, 0x302620],
  HAIR = [0x0c0a09, 0x1e140e, 0x3a2a1c, 0x161616, 0x6a1612, 0x5a5048];

// A passenger seen through a side window, from the shoulders up: dark
// against the lit saloon behind the glass.
function person(parts, f, u, v, s, rnd) {
  const coat = COATS[Math.floor(rnd() * COATS.length)],
    hair = HAIR[Math.floor(rnd() * HAIR.length)];
  parts.push(
    quad(f, [[u - 0.23 * s, v], [u + 0.23 * s, v], [u + 0.17 * s, v + 0.2 * s], [u - 0.17 * s, v + 0.2 * s]], coat, undefined, 0.9, L3),
  );
  parts.push(rect(f, u - 0.05 * s, v + 0.18 * s, u + 0.05 * s, v + 0.25 * s, coat, undefined, 0.9, L3));
  disc(parts, f, u, v + 0.36 * s, 0.11 * s, 6, hair, undefined, 0.9, L3, 1.18);
}
// A row of windows on a face from u0 to u1 and v0 to v1, in panes about
// `w` wide: a black frame band, tinted glass with the saloon lit above the
// seat backs, a sky glint along the top, and some passengers.
function glazing(parts, f, u0, u1, v0, v1, o) {
  const { w = 1.4, inside = INSIDE, fill = 0.55, rnd, lod = 1, glint = true } = o;
  parts.push(rect(f, u0 - 0.05, v0 - 0.06, u1 + 0.05, v1 + 0.06, BLACK, undefined, 0.35, L1));
  const n = Math.max(1, Math.round((u1 - u0) / w)),
    step = (u1 - u0) / n,
    vm = v0 + (v1 - v0) * 0.34;
  for (let k = 0; k < n; k++) {
    const a = u0 + k * step + 0.05,
      b = u0 + (k + 1) * step - 0.05;
    parts.push(rect(f, a, vm, b, v1, GLASS, inside, 0.2, L2));
    parts.push(rect(f, a, v0, b, vm, GLASS, inside.map((x) => x * 0.38), 0.2, L2));
    if (glint) {
      parts.push(rect(f, a, v1 - 0.1, b, v1 - 0.04, GLINT, undefined, 0.05, L4));
      // R26: a faint diagonal sky reflection across the upper pane, so the
      // dark glazing reads as glass from the chase camera
      const d = Math.min(0.32, (b - a) * 0.3),
        s0 = a + (b - a) * 0.16;
      parts.push(quad(f, [[s0, vm + 0.04], [s0 + d, vm + 0.04], [s0 + d * 1.9, v1 - 0.12], [s0 + d * 0.9, v1 - 0.12]], SHEEN, SHEEN_GLOW, 0.05, L2 + 0.005));
    }
    // Passengers: one or two heads per pane, sized to the window.
    if (lod && rnd() < fill) {
      const s = Math.min(1, (v1 - v0) / 0.95),
        pv = v0 + (v1 - v0) * 0.18;
      const two = b - a > 0.9 && rnd() < 0.5;
      person(parts, f, two ? a + (b - a) * 0.3 : a + (b - a) * (0.35 + rnd() * 0.3), pv, s, rnd);
      if (two) person(parts, f, a + (b - a) * 0.72, pv - 0.02, s, rnd);
    }
  }
}
// A route-number display: up to three seven-segment digits in amber LEDs on
// black. Stroke `seg` ids 1..21 (digit * 7 + stroke + 1) are lit per vehicle.
function routeDigits(parts, f, u0, v0, h, lift = L3) {
  const w = h * 0.52,
    t = h * 0.15,
    gap = h * 0.2;
  for (let d = 0; d < 3; d++) {
    const x0 = u0 + d * (w + gap),
      x1 = x0 + w,
      y0 = v0,
      y1 = v0 + h,
      ym = v0 + h / 2;
    const strokes = [
      [x0, y1 - t, x1, y1],
      [x1 - t, ym, x1, y1],
      [x1 - t, y0, x1, ym],
      [x0, y0, x1, y0 + t],
      [x0, y0, x0 + t, ym],
      [x0, ym, x0 + t, y1],
      [x0, ym - t / 2, x1, ym + t / 2],
    ];
    strokes.forEach(([a, b, c, e], s) => parts.push(rect(f, a, b, c, e, BLACK, LED, 0.4, lift, d * 7 + s + 1)));
  }
  return 3 * w + 2 * gap;
}
// A destination in dot-matrix lettering: invented glyphs from two strokes
// and a bar each, which read as a line of text from the street.
function lettering(parts, f, u0, u1, v0, h, rnd, emis = LED, lift = L3) {
  const t = h * 0.16;
  let u = u0;
  while (u < u1 - h * 0.5) {
    if (rnd() < 0.16) {
      u += h * 0.45;
      continue;
    }
    const w = h * (0.38 + rnd() * 0.22);
    parts.push(rect(f, u, v0, u + t, v0 + h, BLACK, emis, 0.4, lift));
    if (rnd() < 0.7) parts.push(rect(f, u + w - t, v0, u + w, v0 + h * (rnd() < 0.5 ? 1 : 0.6), BLACK, emis, 0.4, lift));
    const bar = [v0 + h - t, v0 + h / 2 - t / 2, v0][Math.floor(rnd() * 3)];
    parts.push(rect(f, u, bar, u + w, bar + t, BLACK, emis, 0.4, lift));
    u += w + h * 0.22;
  }
}

// A modern London double-decker (New Routemaster style, 11 m, two axles):
// red with a soft roof line, black glazing bands with tinted panes and the
// people inside, the swept stair glazing at the front nearside and rear
// offside, three doors, route number and destination in amber LEDs front,
// side and rear, LED headlamps and running lights, tall tail lamps, roof
// hatches and panel seams that read from the high camera.
const BUS = { h: 4.36, len: 11.0, hw: 1.26, axles: [3.2, -2.6], r: 0.5, track: 1.0, hub: [0.85, 0.86, 0.88] };
function busGeometry(mobile) {
  const L = BUS.len / 2,
    hw = BUS.hw,
    F = faces(L, hw),
    rnd = stream(911),
    parts = [];
  parts.push(
    shell(
      // R26: rounded lower corners front and rear, and a fuller dome
      [
        [-L + 0.1, 0.34],
        [L - 0.1, 0.34],
        [L - 0.02, 0.44],
        [L, 0.58],
        [L, 3.9],
        [L - 0.04, 4.06],
        [L - 0.13, 4.2],
        [L - 0.36, 4.32],
        [L - 0.7, 4.36],
        [-L + 0.6, 4.36],
        [-L + 0.22, 4.29],
        [-L + 0.06, 4.16],
        [-L, 4.02],
        [-L, 0.58],
        [-L + 0.02, 0.44],
      ],
      hw * 2,
      RED,
      0.34,
      0.08,
      mobile ? 1 : 3,
    ),
  );
  const lowV = [1.3, 2.26],
    upV = [2.8, 3.86],
    g = (f, u0, u1, v, o = {}) => glazing(parts, f, u0, u1, v[0], v[1], { rnd, lod: 1, ...o });
  // Nearside (+x; u = -z, so the front is at u = -L): front door, stair
  // glazing, centre door, saloon, rear door; the upper deck end to end.
  const N = F.near,
    O = F.off;
  const door = (f, u0, u1) => {
    parts.push(rect(f, u0 - 0.05, 0.4, u1 + 0.05, 2.36, BLACK, undefined, 0.35, L1));
    parts.push(rect(f, u0, 0.46, (u0 + u1) / 2 - 0.02, 2.3, GLASS, INSIDE.map((x) => x * 0.5), 0.2, L2));
    parts.push(rect(f, (u0 + u1) / 2 + 0.02, 0.46, u1, 2.3, GLASS, INSIDE.map((x) => x * 0.5), 0.2, L2));
    // R26: the leaves' rubber meeting edge, a mid rail, and the red
    // door-head seam with its amber door-open lamp
    const um = (u0 + u1) / 2;
    parts.push(rect(f, um - 0.025, 0.46, um + 0.025, 2.3, 0x1a1a1a, undefined, 0.6, L3));
    for (const v of [1.12, 1.16]) parts.push(rect(f, u0 + 0.04, v, u1 - 0.04, v + 0.025, BEZEL, undefined, 0.3, L3));
    parts.push(rect(f, u0 - 0.08, 2.42, u1 + 0.08, 2.45, RED_DARK, undefined, 0.5, L2));
    parts.push(rect(f, um - 0.08, 2.38, um + 0.08, 2.41, 0xffa030, AMBER.map((x) => x * 0.15), 0.2, L3));
  };
  door(N, -L + 0.25, -3.75);
  parts.push(quad(N, [[-3.25, 1.3], [-2.05, 1.3], [-3.25, 3.86], [-4.45, 3.86]], GLASS, INSIDE, 0.2, L2));
  strip(parts, N, [[-3.25, 1.3], [-4.45, 3.86]], 0.08, BLACK, undefined, 0.4, L3);
  // The stair window crosses the upper floor: a black band, and people on
  // the stairs.
  parts.push(quad(N, [[-3.82, 2.5], [-2.62, 2.5], [-2.68, 2.64], [-3.88, 2.64]], BLACK, undefined, 0.4, L3));
  person(parts, N, -3.05, 1.55, 1, rnd);
  person(parts, N, -3.85, 2.95, 0.95, rnd);
  g(N, -1.95, -1.5, lowV, { w: 0.5, fill: 0.3 });
  door(N, -1.4, -0.2);
  g(N, -0.1, 2.0, lowV, { w: 1.05 });
  door(N, 2.5, 3.6);
  g(N, 3.7, L - 0.5, lowV, { w: 1.2 });
  g(N, -3.15, L - 0.4, upV, { w: 1.35, fill: 0.7 });
  // Offside (-x; u = +z, the front at u = +L): the driver's cab window,
  // saloon, rear stair glazing; the upper deck.
  parts.push(rect(O, 3.8, 0.95, L - 0.22, 2.3, BLACK, undefined, 0.35, L1));
  parts.push(rect(O, 3.86, 1.0, L - 0.28, 2.24, GLASS, [0.03, 0.03, 0.03], 0.06, L2));
  person(parts, O, 4.6, 1.32, 0.95, rnd);
  g(O, -2.2, 3.7, lowV, { w: 1.2 });
  parts.push(quad(O, [[-3.6, 1.3], [-2.3, 1.3], [-3.5, 3.86], [-4.8, 3.86]], GLASS, INSIDE, 0.2, L2));
  strip(parts, O, [[-2.3, 1.3], [-3.5, 3.86]], 0.08, BLACK, undefined, 0.4, L3);
  parts.push(quad(O, [[-4.16, 2.5], [-2.86, 2.5], [-2.93, 2.64], [-4.23, 2.64]], BLACK, undefined, 0.4, L3));
  person(parts, O, -3.75, 2.95, 0.95, rnd);
  g(O, -L + 0.4, -4.75, lowV, { w: 0.6, fill: 0.2 });
  g(O, -3.35, L - 0.4, upV, { w: 1.35, fill: 0.7 });
  // Both sides: skirt, wheel arches, the between-decks seam and the panel
  // joints, a route number by the front door (nearside) and on the offside.
  for (const f of [N, O]) {
    parts.push(rect(f, -L + 0.1, 0.34, L - 0.1, 0.54, BLACK, undefined, 0.7, L1));
    for (const az of BUS.axles) {
      const c = f === N ? -az : az,
        arch = [];
      for (let k = 0; k <= 6; k++) {
        const a = Math.PI - (k / 6) * Math.PI;
        arch.push([c + Math.cos(a) * 0.68, 0.5 + Math.sin(a) * 0.66]);
      }
      // Arch: the black wheel well, then a slim lip.
      for (let k = 0; k < 6; k++)
        parts.push(quad(f, [[arch[k][0], 0.34], [arch[k + 1][0], 0.34], arch[k + 1], arch[k]], 0x060606, undefined, 0.9, L2));
      strip(parts, f, arch, 0.05, RED_DARK, undefined, 0.5, L3);
    }
    strip(parts, f, [[-L + 0.1, 2.52], [L - 0.1, 2.52]], 0.025, RED_DARK, undefined, 0.5, L2);
    for (const u of [-1.0, 1.6, 4.4]) strip(parts, f, [[u, 0.56], [u, 1.22]], 0.02, RED_DARK, undefined, 0.5, L2);
  }
  parts.push(rect(N, -L + 0.4, 2.42, -L + 1.55, 2.68, BLACK, undefined, 0.4, L2));
  routeDigits(parts, N, -L + 0.48, 2.46, 0.18);
  // Front: windscreen with the driver, destination display (route number
  // and a destination), the upper deck's front window with its people,
  // LED headlamps, running lights, indicators, black bumper and plate.
  const Fr = F.front;
  parts.push(rect(Fr, -hw + 0.06, 0.92, hw - 0.06, 2.34, BLACK, undefined, 0.3, L1));
  parts.push(rect(Fr, -hw + 0.12, 0.98, hw - 0.12, 2.28, GLASS, [0.04, 0.04, 0.04], 0.05, L2));
  person(parts, Fr, -0.62, 1.3, 0.95, rnd);
  parts.push(rect(Fr, -hw + 0.12, 2.18, hw - 0.12, 2.26, GLINT, undefined, 0.05, L4));
  // R26: a broad diagonal sky reflection across the windscreen (clear of
  // the driver) and the two parked wipers
  parts.push(quad(Fr, [[0.05, 1.02], [0.42, 1.02], [0.98, 2.14], [0.61, 2.14]], SHEEN, SHEEN_GLOW, 0.05, L2 + 0.005));
  strip(parts, Fr, [[-0.95, 1.04], [-0.1, 1.1]], 0.025, 0x0c0c0c, undefined, 0.5, L3);
  strip(parts, Fr, [[0.1, 1.04], [0.95, 1.1]], 0.025, 0x0c0c0c, undefined, 0.5, L3);
  // The destination box in a dark grey frame, so it reads as a panel
  parts.push(rect(Fr, -1.05, 2.36, 1.05, 2.78, BEZEL, undefined, 0.3, L1));
  parts.push(rect(Fr, -1.0, 2.4, 1.0, 2.74, BLACK, undefined, 0.4, L2));
  const wd = routeDigits(parts, Fr, -0.94, 2.45, 0.24);
  lettering(parts, Fr, -0.94 + wd + 0.12, 0.94, 2.5, 0.13, rnd);
  glazing(parts, Fr, -hw + 0.12, hw - 0.12, 2.84, 3.84, { w: 2.4, fill: 1, rnd, lod: 1 });
  parts.push(rect(Fr, -hw, 0.34, hw, 0.58, BLACK, undefined, 0.6, L1));
  for (const sd of [1, -1]) {
    parts.push(rect(Fr, sd * (hw - 0.68), 0.6, sd * (hw - 0.08), 0.88, BEZEL, undefined, 0.2, L1 + 0.004));
    parts.push(rect(Fr, sd * (hw - 0.66), 0.62, sd * (hw - 0.1), 0.86, BLACK, undefined, 0.3, L2));
    // R26: each LED lamp as a chrome reflector ring, a pale lens and a hot
    // core, so the lamps read as lenses rather than flat discs
    for (const [cu, r] of [[hw - 0.26, 0.1], [hw - 0.5, 0.08]]) {
      disc(parts, Fr, sd * cu, 0.74, r + 0.022, 10, CHROME, undefined, 0.12, L2 + 0.004);
      disc(parts, Fr, sd * cu, 0.74, r, 10, 0xd8dde2, HEAD.map((x) => x * 0.55), 0.06, L3);
      disc(parts, Fr, sd * cu, 0.74, r * 0.45, 6, 0xffffff, HEAD, 0.05, L4);
    }
    parts.push(rect(Fr, sd * (hw - 0.64), 0.88, sd * (hw - 0.12), 0.92, 0xeeeeee, DRL, 0.2, L3));
    parts.push(rect(Fr, sd * (hw - 0.14), 0.62, sd * (hw - 0.04), 0.86, 0xffa030, AMBER.map((x) => x * 0.35), 0.2, L3));
  }
  parts.push(rect(Fr, -0.3, 0.4, 0.3, 0.54, 0xe8e8e0, [0.05, 0.05, 0.05], 0.4, L2));
  // Mirrors on stalks, ahead of the front corners.
  for (const sd of [1, -1]) {
    parts.push(box(sd * (hw + 0.12), 2.2, L - 0.05, 0.26, 0.04, 0.04, BLACK, undefined, 0.4));
    parts.push(box(sd * (hw + 0.26), 2.02, L + 0.02, 0.06, 0.36, 0.2, BLACK, undefined, 0.3));
  }
  // Rear: route number, upper window, engine grille, tail lamps, plate.
  const R = F.rear;
  parts.push(rect(R, -0.6, 3.92, 0.6, 4.14, BLACK, undefined, 0.4, L2));
  routeDigits(parts, R, -0.32, 3.95, 0.16);
  glazing(parts, R, -0.85, 0.85, 2.95, 3.75, { w: 1.8, fill: 0.8, rnd, lod: 1 });
  parts.push(rect(R, -0.9, 0.7, 0.9, 1.3, BLACK, undefined, 0.6, L1));
  for (let k = 0; k < 5; k++) parts.push(rect(R, -0.8, 0.78 + k * 0.1, 0.8, 0.82 + k * 0.1, 0x2a2a2a, undefined, 0.6, L2));
  for (const sd of [1, -1]) {
    parts.push(rect(R, sd * (hw - 0.3), 0.6, sd * (hw - 0.08), 1.8, 0x551010, TAIL, 0.2, L2));
    parts.push(rect(R, sd * (hw - 0.3), 1.84, sd * (hw - 0.08), 2.0, 0xffa030, AMBER.map((x) => x * 0.3), 0.2, L2));
  }
  parts.push(rect(R, -0.32, 1.4, 0.32, 1.54, 0xd8b821, [0.25, 0.2, 0.03], 0.4, L2));
  parts.push(rect(R, -hw, 0.34, hw, 0.56, BLACK, undefined, 0.6, L1));
  // Roof (the view from the high camera): panel seams across, two escape
  // hatches, the cooling pod over the rear, a slim gutter along each edge.
  const top = (x0, z0, x1, z1, color, rough = 0.5, lift = L2) =>
    parts.push(panel([[x0, 4.36, z0], [x1, 4.36, z0], [x1, 4.36, z1], [x0, 4.36, z1]], [0, 1, 0], color, undefined, rough, lift));
  // R26: roof seams a little wider and darker, so they read from the high
  // camera, and the two lengthwise roof-panel joints
  for (const z of [-3.2, -1.0, 1.2, 3.4]) top(-hw + 0.12, z - 0.022, hw - 0.12, z + 0.022, 0x5e0e0b);
  for (const sd of [1, -1]) top(sd * 0.62 - 0.018, -L + 2.3, sd * 0.62 + 0.018, L - 0.9, 0x5e0e0b);
  for (const z of [2.4, -1.9]) {
    top(-0.42, z - 0.42, 0.42, z + 0.42, RED_DARK, 0.45);
    top(-0.36, z - 0.36, 0.36, z + 0.36, 0x8e3a33, 0.35, L3);
  }
  parts.push(box(0, 4.42, -L + 1.45, 1.4, 0.12, 1.4, RED_DARK, undefined, 0.5));
  for (let k = 0; k < 4; k++) parts.push(box(0, 4.485, -L + 0.95 + k * 0.33, 1.2, 0.02, 0.1, 0x1a1a1a, undefined, 0.7));
  for (const sd of [1, -1]) top(sd * (hw - 0.17), -L + 0.7, sd * (hw - 0.13), L - 0.8, RED_DARK, 0.5);
  parts.push(under(hw, L));
  return mergeGeometries(parts);
}

// The open-top heritage Routemaster (8.4 m) of the December footage: red
// with gold lining along the skirt, round the wheel arches and under the
// windows, black-framed windows with people inside, an advert board along
// the upper deck, the open deck with its rail, seats and passengers in
// winter coats and hats, a Christmas garland with baubles and warm bulbs,
// the half-cab front with its radiator and round lamps.
const HERITAGE = { h: 3.4, len: 8.4, hw: 1.22, axles: [2.55, -2.35], r: 0.5, track: 0.95, hub: [0.72, 0.1, 0.08] };
function heritageGeometry(mobile) {
  const L = HERITAGE.len / 2,
    hw = HERITAGE.hw,
    F = faces(L, hw),
    rnd = stream(2412),
    parts = [];
  parts.push(
    shell(
      [
        [-L, 0.36],
        [L, 0.36],
        [L, 2.5],
        [L - 0.1, 2.62],
        [-L + 0.15, 2.62],
        [-L, 2.48],
      ],
      hw * 2,
      RED,
      0.36,
      0.08,
      mobile ? 1 : 2,
    ),
  );
  // Upper deck waist (open above) with a rounded cap rail, deck floor,
  // the front screen.
  for (const sd of [1, -1]) parts.push(box(sd * (hw - 0.04), 3.0, 0, 0.08, 0.76, HERITAGE.len - 0.1, RED, undefined, 0.36));
  parts.push(box(0, 3.0, -L + 0.06, hw * 2 - 0.08, 0.76, 0.08, RED, undefined, 0.36));
  parts.push(box(0, 3.0, L - 0.06, hw * 2 - 0.08, 0.76, 0.08, RED, undefined, 0.36));
  for (const sd of [1, -1]) parts.push(box(sd * (hw - 0.04), 3.4, 0, 0.12, 0.05, HERITAGE.len - 0.06, RED_DARK, undefined, 0.3));
  parts.push(box(0, 2.66, 0, hw * 2 - 0.16, 0.03, HERITAGE.len - 0.16, 0x2b2622, undefined, 0.8));
  parts.push(panel([[-hw + 0.1, 3.38, L - 0.1], [hw - 0.1, 3.38, L - 0.1], [hw - 0.1, 3.92, L - 0.32], [-hw + 0.1, 3.92, L - 0.32]], [0, 0.35, 1], 0x324048, [0.02, 0.02, 0.03], 0.05, 0.002));
  for (const sd of [1, -1]) parts.push(box(sd * (hw - 0.1), 3.65, L - 0.2, 0.04, 0.55, 0.04, 0x777066, undefined, 0.3));
  // Seat rows (two a side) in dark red moquette, and the passengers on
  // them, seen from above: coats, scarves, hats (a Santa hat or two).
  const rows = mobile ? 5 : 8;
  for (let k = 0; k < rows; k++) {
    const z = -L + 0.7 + ((HERITAGE.len - 1.6) * k) / (rows - 1);
    for (const sd of [1, -1]) {
      parts.push(box(sd * 0.6, 2.86, z, 0.9, 0.36, 0.42, 0x5a1d22, undefined, 0.8));
      parts.push(box(sd * 0.6, 3.14, z - 0.19, 0.9, 0.4, 0.06, 0x5a1d22, undefined, 0.8));
      for (const px of [0.35, 0.82]) {
        if (rnd() > 0.62) continue;
        const coat = COATS[Math.floor(rnd() * COATS.length)],
          x = sd * px,
          hat = rnd();
        parts.push(box(x, 3.25, z, 0.38, 0.44, 0.26, coat, undefined, 0.9));
        parts.push(box(x, 3.53, z + 0.02, 0.18, 0.2, 0.2, 0xc89a7c, undefined, 0.8));
        if (hat < 0.25) {
          parts.push(box(x, 3.66, z + 0.02, 0.2, 0.08, 0.2, 0xf0f0ea, undefined, 0.9));
          parts.push(box(x, 3.74, z - 0.02, 0.15, 0.1, 0.15, 0xb01818, undefined, 0.8));
        } else
          parts.push(box(x, 3.64, z, 0.2, 0.06, 0.22, HAIR[Math.floor(rnd() * HAIR.length)], undefined, 0.9));
      }
    }
  }
  // Garland along both rails and across the front: evergreen rope, red and
  // gold baubles, warm bulbs.
  const garland = (x0, z0, x1, z1, n) => {
    const l = Math.hypot(x1 - x0, z1 - z0);
    parts.push(box((x0 + x1) / 2, 3.47, (z0 + z1) / 2, Math.abs(x1 - x0) + 0.12, 0.12, Math.abs(z1 - z0) + 0.12, 0x1d4a26, undefined, 0.9));
    for (let k = 0; k <= n; k++) {
      const t = k / n,
        x = x0 + (x1 - x0) * t,
        z = z0 + (z1 - z0) * t,
        out = Math.abs(x1 - x0) > l / 2 ? [0, 0.07] : [Math.sign(x0) * 0.07, 0];
      parts.push(box(x + out[0], 3.5, z + out[1], 0.07, 0.07, 0.07, 0xffe0a0, [3.0, 2.2, 1.0], 0.3));
      if (k % 2)
        parts.push(box(x + out[0] * 1.4, 3.36, z + out[1] * 1.4, 0.11, 0.11, 0.11, k % 4 === 1 ? 0xb5121b : GOLD, k % 4 === 1 ? [0.06, 0, 0] : GOLD_GLOW, 0.2));
    }
  };
  for (const sd of [1, -1]) garland(sd * (hw - 0.02), -L + 0.2, sd * (hw - 0.02), L - 0.2, mobile ? 6 : 12);
  garland(-hw + 0.1, L - 0.04, hw - 0.1, L - 0.04, mobile ? 2 : 4);
  // Sides: black-framed lower windows with people, gold lining, wheel
  // arches, the advert board on the upper deck waist.
  for (const f of [F.near, F.off]) {
    const near = f === F.near;
    // u runs front to back on the nearside (-z), back to front offside.
    const u = (z) => (near ? -z : z);
    for (let k = 0; k < 5; k++) {
      const z0 = -L + 0.6 + k * 1.3,
        z1 = z0 + 1.18;
      if (near && k === 0) continue;
      const a = Math.min(u(z0), u(z1)),
        b = Math.max(u(z0), u(z1));
      glazing(parts, f, a, b, 1.35, 2.25, { w: 1.3, inside: WARM, fill: 0.7, rnd, lod: 1 });
    }
    parts.push(rect(f, -L, 0.36, L, 0.54, BLACK, undefined, 0.7, L1));
    strip(parts, f, [[-L + 0.05, 0.6], [L - 0.05, 0.6]], 0.045, GOLD, GOLD_GLOW, 0.25, L2);
    strip(parts, f, [[-L + 0.05, 1.24], [L - 0.05, 1.24]], 0.035, GOLD, GOLD_GLOW, 0.25, L2);
    strip(parts, f, [[-L + 0.05, 2.42], [L - 0.05, 2.42]], 0.035, GOLD, GOLD_GLOW, 0.25, L2);
    for (const az of HERITAGE.axles) {
      const c = u(az),
        arch = [];
      for (let k = 0; k <= 6; k++) {
        const a = Math.PI - (k / 6) * Math.PI;
        arch.push([c + Math.cos(a) * 0.66, 0.5 + Math.sin(a) * 0.64]);
      }
      for (let k = 0; k < 6; k++)
        parts.push(quad(f, [[arch[k][0], 0.36], [arch[k + 1][0], 0.36], arch[k + 1], arch[k]], 0x060606, undefined, 0.9, L2));
      strip(parts, f, arch.map(([x, y]) => [x + Math.sign(x - c) * 0.05, y + 0.04]), 0.05, GOLD, GOLD_GLOW, 0.25, L3);
    }
    // Advert board on the waist: a deep green board, a cream panel, gold
    // frame and invented lettering (no real advert).
    const fw = { to: (uu, v) => [near ? hw : -hw, v, near ? -uu : uu], n: f.n };
    const b0 = -L + 0.5,
      b1 = L - 1.0;
    parts.push(rect(fw, b0, 2.72, b1, 3.24, GOLD, GOLD_GLOW, 0.3, L1));
    parts.push(rect(fw, b0 + 0.04, 2.76, b1 - 0.04, 3.2, 0x184a30, undefined, 0.5, L2));
    parts.push(rect(fw, b0 + 0.12, 2.82, b0 + 0.12 + (b1 - b0) * 0.58, 3.14, 0xe6dcc0, [0.04, 0.035, 0.025], 0.5, L3));
    lettering(parts, fw, b0 + 0.2, b0 + (b1 - b0) * 0.6, 2.92, 0.13, rnd, [0.02, 0.02, 0.02], L4);
    for (let k = 0; k < 5; k++)
      disc(parts, fw, b0 + (b1 - b0) * (0.66 + k * 0.06), 2.98, 0.04, 5, GOLD, GOLD_GLOW.map((x) => x * 3), 0.3, L3);
  }
  // Rear platform, open on the nearside: dark, a pole, warm light inside.
  parts.push(rect(F.near, L - 1.05, 0.5, L - 0.1, 2.3, 0x1a1412, [0.12, 0.08, 0.04], 0.6, L1));
  parts.push(box(hw - 0.2, 1.4, -L + 0.55, 0.05, 1.8, 0.05, CHROME, undefined, 0.2));
  // Front: half cab on the offside with the driver, radiator, wings with
  // round headlamps, the destination box.
  const Fr = F.front;
  parts.push(rect(Fr, -hw + 0.08, 1.2, -0.12, 2.34, BLACK, undefined, 0.3, L1));
  parts.push(rect(Fr, -hw + 0.14, 1.26, -0.18, 2.28, GLASS, [0.03, 0.03, 0.03], 0.05, L2));
  person(parts, Fr, -0.62, 1.5, 0.9, rnd);
  glazing(parts, Fr, 0.05, 0.8, 1.5, 2.28, { w: 1, inside: WARM, fill: 0.6, rnd, lod: 1 });
  parts.push(rect(Fr, -0.12, 0.46, 0.62, 1.24, CHROME, undefined, 0.2, L1));
  parts.push(rect(Fr, -0.06, 0.52, 0.56, 1.18, 0x1a1a1a, undefined, 0.6, L2));
  for (let k = 0; k < 6; k++) parts.push(rect(Fr, -0.02 + k * 0.1, 0.54, 0.02 + k * 0.1, 1.16, CHROME, undefined, 0.25, L3));
  parts.push(rect(Fr, -0.62, 2.35, 0.62, 2.48, BLACK, undefined, 0.4, L2));
  lettering(parts, Fr, -0.56, 0.56, 2.375, 0.08, rnd, [1.2, 1.1, 0.85]);
  for (const sd of [1, -1]) {
    disc(parts, Fr, sd * (hw - 0.34), 0.86, 0.15, 10, CHROME, undefined, 0.2, L2);
    disc(parts, Fr, sd * (hw - 0.34), 0.86, 0.12, 10, 0xdddddd, HEAD, 0.1, L3);
    disc(parts, Fr, sd * (hw - 0.34), 1.12, 0.04, 6, 0xffa030, AMBER.map((x) => x * 0.3), 0.2, L3);
  }
  parts.push(rect(Fr, -hw, 0.36, hw, 0.5, BLACK, undefined, 0.5, L2));
  strip(parts, Fr, [[-hw + 0.05, 0.6], [-0.16, 0.6]], 0.045, GOLD, GOLD_GLOW, 0.25, L2);
  strip(parts, Fr, [[0.66, 0.6], [hw - 0.05, 0.6]], 0.045, GOLD, GOLD_GLOW, 0.25, L2);
  // Rear: window with people, tail lamps, plate.
  const R = F.rear;
  glazing(parts, R, -0.6, 0.6, 1.4, 2.2, { w: 1.2, inside: WARM, fill: 0.8, rnd, lod: 1 });
  for (const sd of [1, -1]) disc(parts, R, sd * (hw - 0.22), 0.95, 0.11, 8, 0x551010, TAIL, 0.2, L2);
  parts.push(rect(R, -0.3, 0.62, 0.3, 0.76, 0xd8b821, [0.2, 0.16, 0.02], 0.4, L2));
  strip(parts, R, [[-hw + 0.05, 0.6], [hw - 0.05, 0.6]], 0.045, GOLD, GOLD_GLOW, 0.25, L1);
  parts.push(under(hw, L));
  return mergeGeometries(parts);
}

// The black cab (4.6 m, the classic rounded London taxi): deep gloss black
// with chrome trim, the sloping screen and rounded tail, door shut lines
// and handles, mirrors, tinted glass with the driver and a fare in the back,
// the lit amber TAXI sign, round headlamps in chrome rings, the grille.
const CAB = { h: 2.07, len: 4.58, hw: 0.97, axles: [1.45, -1.45], r: 0.34, track: 0.8, hub: [0.9, 0.9, 0.92] };
function cabGeometry(mobile) {
  const L = CAB.len / 2,
    hw = CAB.hw,
    F = faces(L, hw),
    rnd = stream(77),
    parts = [];
  parts.push(
    shell(
      [
        // R26: rounded nose and tail below the bumpers, a domed bonnet
        // and a softer roof crown
        [-L + 0.08, 0.32],
        [L - 0.08, 0.32],
        [L, 0.42],
        [L, 0.78],
        [L - 0.03, 0.86],
        [L - 0.09, 0.93],
        [L - 0.3, 1.0],
        [0.95, 1.05],
        [1.15, 1.08],
        [0.55, 1.76],
        [0.3, 1.82],
        [-0.5, 1.845],
        [-1.35, 1.83],
        [-1.6, 1.76],
        [-2.08, 1.16],
        [-L + 0.04, 1.02],
        [-L, 0.9],
        [-L, 0.42],
      ],
      hw * 2,
      BLACK,
      0.12,
      0.1,
      mobile ? 1 : 3,
    ),
  );
  for (const f of [F.near, F.off]) {
    const near = f === F.near,
      u = (z) => (near ? -z : z),
      span = (z0, z1) => [Math.min(u(z0), u(z1)), Math.max(u(z0), u(z1))];
    // Glass in chrome surrounds: front door, rear door, rear quarter.
    const win = (pts, emis) => {
      const uv = pts.map(([z, y]) => [u(z), y]);
      strip(parts, f, [...uv, uv[0]], 0.035, CHROME, undefined, 0.15, L1);
      parts.push(quad(f, uv, GLASS, emis, 0.05, L2));
    };
    // R26: one diagonal sky reflection across both door windows
    const sh = (z, y) => [u(z), y];
    parts.push(quad(f, [sh(0.62, 1.2), sh(0.42, 1.2), sh(0.12, 1.62), sh(0.32, 1.62)], SHEEN, SHEEN_GLOW, 0.05, L2 + 0.005));
    parts.push(quad(f, [sh(-0.4, 1.2), sh(-0.62, 1.2), sh(-0.92, 1.64), sh(-0.7, 1.64)], SHEEN, SHEEN_GLOW, 0.05, L2 + 0.005));
    win([[0.98, 1.14], [0.05, 1.14], [0.05, 1.68], [0.56, 1.68]], [0.02, 0.02, 0.02]);
    win([[-0.05, 1.14], [-1.25, 1.14], [-1.25, 1.7], [-0.05, 1.7]], [0.05, 0.045, 0.035]);
    win([[-1.35, 1.14], [-1.95, 1.14], [-1.58, 1.68], [-1.35, 1.68]], [0.02, 0.02, 0.02]);
    // The driver (offside, front) and a fare in the back.
    if (!near) person(parts, f, u(0.5), 1.15, 0.72, rnd);
    if (rnd() < 0.75) {
      const [a, b] = span(-1.2, -0.1);
      person(parts, f, a + (b - a) * (0.3 + rnd() * 0.4), 1.12, 0.72, rnd);
    }
    // Door shut lines and handles, sill, wheel arches with flared lips.
    for (const z of [1.0, -0.02, -1.3]) strip(parts, f, [[u(z), 0.46], [u(z), 1.1]], 0.018, 0x000000, undefined, 0.6, L2);
    for (const z of [0.12, -0.2]) parts.push(rect(f, u(z) - 0.08, 1.0, u(z) + 0.08, 1.04, CHROME, undefined, 0.15, L3));
    parts.push(rect(f, -L + 0.08, 0.32, L - 0.08, 0.44, 0x1c1c1c, undefined, 0.6, L1));
    for (const az of CAB.axles) {
      const c = u(az),
        arch = [];
      for (let k = 0; k <= 6; k++) {
        const a = Math.PI - (k / 6) * Math.PI;
        arch.push([c + Math.cos(a) * 0.46, 0.36 + Math.sin(a) * 0.46]);
      }
      for (let k = 0; k < 6; k++)
        parts.push(quad(f, [[arch[k][0], 0.32], [arch[k + 1][0], 0.32], arch[k + 1], arch[k]], 0x040404, undefined, 0.9, L2));
      strip(parts, f, arch, 0.06, 0x151515, undefined, 0.3, L3);
    }
    // Side repeater and the chrome belt line.
    parts.push(rect(f, u(1.6) - 0.05, 0.86, u(1.6) + 0.05, 0.9, 0xffa030, AMBER.map((x) => x * 0.3), 0.2, L2));
    strip(parts, f, [[u(1.1), 1.1], [u(-2.0), 1.1]], 0.02, CHROME, undefined, 0.15, L2);
  }
  // Mirrors at the front of the doors.
  for (const sd of [1, -1]) parts.push(box(sd * (hw + 0.1), 1.2, 0.95, 0.14, 0.12, 0.08, BLACK, undefined, 0.15));
  // Windscreen and rear window on the slopes; the roof's chrome gutters.
  const slope = (z0, y0, z1, y1, w, n) => {
    parts.push(panel([[-w - 0.04, y0 - 0.03, z0], [w + 0.04, y0 - 0.03, z0], [w + 0.04, y1 + 0.03, z1], [-w - 0.04, y1 + 0.03, z1]], n, BLACK, undefined, 0.2, L1));
    parts.push(panel([[-w, y0, z0], [w, y0, z0], [w, y1, z1], [-w, y1, z1]], n, GLASS, [0.02, 0.02, 0.02], 0.05, L2));
  };
  slope(1.12, 1.1, 0.6, 1.72, hw - 0.12, [0, 0.52, 0.6]);
  // R26: a sky streak across the sloping windscreen, the wipers, and the
  // roof's transverse seam over the partition
  parts.push(panel([[0.05, 1.14, 1.09], [0.32, 1.14, 1.09], [0.62, 1.66, 0.64], [0.35, 1.66, 0.64]], [0, 0.52, 0.6], SHEEN, SHEEN_GLOW, 0.05, L2 + 0.005));
  for (const sd of [1, -1])
    parts.push(panel([[sd * 0.08, 1.15, 1.08], [sd * 0.62, 1.15, 1.08], [sd * 0.6, 1.18, 1.055], [sd * 0.08, 1.18, 1.055]], [0, 0.52, 0.6], 0x0c0c0c, undefined, 0.5, L3));
  parts.push(panel([[-hw + 0.14, 1.834, -0.12], [hw - 0.14, 1.834, -0.12], [hw - 0.14, 1.834, -0.09], [-hw + 0.14, 1.834, -0.09]], [0, 1, 0], 0x1c1c1e, undefined, 0.4, L2));
  slope(-2.06, 1.18, -1.62, 1.73, hw - 0.16, [0, 0.47, -0.55]);
  for (const sd of [1, -1])
    parts.push(panel([[sd * (hw - 0.12), 1.83, -1.3], [sd * (hw - 0.08), 1.83, -1.3], [sd * (hw - 0.08), 1.83, 0.3], [sd * (hw - 0.12), 1.83, 0.3]], [0, 1, 0], CHROME, undefined, 0.15, L2));
  // TAXI sign on the roof, lit amber (for hire), on a black base, with
  // its lettering in dark strokes on both faces.
  parts.push(box(0, 1.87, 0.25, 0.62, 0.06, 0.24, BLACK, undefined, 0.3));
  parts.push(box(0, 1.98, 0.25, 0.56, 0.16, 0.2, 0xffb020, [2.6, 1.55, 0.2], 0.3));
  // R26: the sign's chrome cap and end plates, and its glow on the roof
  parts.push(box(0, 2.065, 0.25, 0.6, 0.018, 0.22, CHROME, undefined, 0.12));
  for (const sd of [1, -1]) parts.push(box(sd * 0.29, 1.98, 0.25, 0.02, 0.17, 0.215, CHROME, undefined, 0.12));
  parts.push(panel([[-0.5, 1.836, -0.1], [0.5, 1.836, -0.1], [0.5, 1.82, 0.36], [-0.5, 1.82, 0.36]], [0, 1, 0], 0x0b0b0c, [0.16, 0.09, 0.012], 0.2, L1));
  for (const f of [{ to: (u, v) => [u, v, 0.35], n: [0, 0, 1] }, { to: (u, v) => [-u, v, 0.15], n: [0, 0, -1] }])
    lettering(parts, f, -0.2, 0.22, 1.93, 0.08, stream(5), [0.3, 0.16, 0.01], L1);
  // Front: grille, round headlamps in chrome rings, indicators, bumper.
  const Fr = F.front;
  parts.push(rect(Fr, -0.32, 0.46, 0.32, 0.88, CHROME, undefined, 0.15, L1));
  parts.push(rect(Fr, -0.27, 0.5, 0.27, 0.84, 0x101010, undefined, 0.5, L2));
  for (let k = 0; k < 5; k++) parts.push(rect(Fr, -0.27, 0.53 + k * 0.065, 0.27, 0.55 + k * 0.065, CHROME, undefined, 0.15, L3));
  for (const sd of [1, -1]) {
    disc(parts, Fr, sd * 0.62, 0.72, 0.15, mobile ? 10 : 14, CHROME, undefined, 0.1, L1);
    // R26: a dark reflector ring, the pale lens and a hot core, plus the
    // small sidelight beside it
    disc(parts, Fr, sd * 0.62, 0.72, 0.125, mobile ? 10 : 14, BEZEL, undefined, 0.2, L1 + 0.005);
    disc(parts, Fr, sd * 0.62, 0.72, 0.11, mobile ? 10 : 14, 0xd8dde2, HEAD.map((x) => x * 0.55), 0.06, L2);
    disc(parts, Fr, sd * 0.62, 0.72, 0.05, 8, 0xffffff, HEAD, 0.05, L3);
    disc(parts, Fr, sd * 0.4, 0.62, 0.035, 6, 0xeeeeee, DRL.map((x) => x * 0.5), 0.1, L2);
    parts.push(rect(Fr, sd * 0.82, 0.5, sd * 0.92, 0.58, 0xffa030, AMBER.map((x) => x * 0.3), 0.2, L2));
  }
  parts.push(rect(Fr, -hw + 0.06, 0.32, hw - 0.06, 0.46, CHROME, undefined, 0.1, L1));
  parts.push(rect(Fr, -hw + 0.06, 0.385, hw - 0.06, 0.4, 0x1a1a1a, undefined, 0.5, L2));
  parts.push(rect(Fr, -0.26, 0.34, 0.26, 0.44, 0xe8e8e0, [0.04, 0.04, 0.04], 0.4, L2));
  // Rear: tail lamps, plate, bumper.
  const R = F.rear;
  for (const sd of [1, -1]) {
    parts.push(rect(R, sd * (hw - 0.36), 0.7, sd * (hw - 0.1), 0.92, 0x551010, TAIL, 0.2, L1));
    parts.push(rect(R, sd * (hw - 0.36), 0.62, sd * (hw - 0.1), 0.68, 0xffa030, AMBER.map((x) => x * 0.25), 0.2, L1));
  }
  parts.push(rect(R, -0.26, 0.5, 0.26, 0.62, 0xd8b821, [0.2, 0.16, 0.02], 0.4, L1));
  parts.push(rect(R, -hw + 0.06, 0.32, hw - 0.06, 0.46, CHROME, undefined, 0.1, L1));
  parts.push(rect(R, -hw + 0.06, 0.385, hw - 0.06, 0.4, 0x1a1a1a, undefined, 0.5, L2));
  // R26: the rear screen's sky streak
  parts.push(panel([[0.1, 1.22, -2.03], [0.36, 1.22, -2.03], [0.62, 1.68, -1.66], [0.36, 1.68, -1.66]], [0, 0.47, -0.55], SHEEN, SHEEN_GLOW, 0.05, L2 + 0.005));
  parts.push(under(hw, L));
  return mergeGeometries(parts);
}
// A wheel of radius 1 and width 1 along x: tread, sidewall, a rim ring, a
// dished hub with its nut ring and centre cap on each face, and a spoke
// mark so the turn reads. The hub takes each vehicle's colour from the
// instance colour (bus silver, heritage red, cab silver); the tyre stays
// black under any tint.
function wheelGeometry(mobile) {
  const seg = mobile ? 8 : 12,
    tyre = new T.CylinderGeometry(1, 1, 1, seg, 1, true),
    parts = [];
  tyre.rotateZ(Math.PI / 2);
  parts.push(paint(tyre, TYRE, undefined, 0.85));
  for (const sd of [1, -1]) {
    const pieces = [
      [new T.RingGeometry(0.66, 1, seg, 1), 0x141414, 0.8, 0.5],
      [new T.RingGeometry(0.58, 0.66, seg, 1), 0xb4b6b9, 0.25, 0.505],
      [new T.CircleGeometry(0.58, seg), 0x8a8c90, 0.35, 0.49],
      [new T.RingGeometry(0.26, 0.34, mobile ? 6 : 8, 1), 0x2a2a2c, 0.5, 0.495],
      [new T.CircleGeometry(0.16, mobile ? 6 : 8), 0xd0d2d4, 0.2, 0.5],
    ];
    pieces.push([new T.PlaneGeometry(0.12, 1.1), 0x9a9b9e, 0.3, 0.508]);
    for (const [g, color, rough, dx] of pieces) {
      g.rotateY((sd * Math.PI) / 2);
      g.translate(sd * dx, 0, 0);
      parts.push(paint(g, color, undefined, rough));
    }
  }
  return mergeGeometries(parts);
}
// Route numbers the buses show (routes that cross Westminster Bridge), as
// masks of lit strokes over the three digits, right-aligned.
const ROUTES = [12, 53, 148, 159, 211, 453, 3, 87];
const DIGIT = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f];
const routeMask = (n) => {
  const s = String(n).padStart(3, " ");
  let m = 0;
  for (let d = 0; d < 3; d++) if (s[d] !== " ") m |= DIGIT[+s[d]] << (d * 7);
  return m;
};
function vehicleMaterial() {
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.12 });
  const masks = ROUTES.map(routeMask);
  m.onBeforeCompile = (s) => {
    s.uniforms.uRouteMask = { value: masks };
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute vec3 emis;
attribute float rough;
attribute float seg;
attribute float route;
uniform int uRouteMask[${masks.length}];
varying vec3 vEmis;
varying float vRough;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vEmis = emis;
vRough = rough;
if (seg > 0.5) {
  int m = uRouteMask[clamp(int(route + 0.5), 0, ${masks.length - 1})];
  if (((m >> (int(seg + 0.5) - 1)) & 1) == 0) vEmis = vec3(0.0);
}`,
      );
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vEmis;\nvarying float vRough;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vRough;")
      .replace(
        "#include <emissivemap_fragment>",
        // R26: a clear-coat style rim on the glossy parts (cab paint, glass,
        // chrome), so their curves catch the grey sky from the chase camera.
        `#include <emissivemap_fragment>
totalEmissiveRadiance += vEmis;
float vfr = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 4.0);
totalEmissiveRadiance += vec3(0.075, 0.08, 0.092) * vfr * smoothstep(0.32, 0.06, vRough);`,
      );
  };
  m.customProgramCacheKey = () => "london-traffic-vehicle-r26";
  return m;
}
// The soft pool a lamp throws on the wet road: a radial falloff, stretched.
function poolTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d"),
    grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.45, "rgba(255,255,255,0.35)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}

// ---- traffic ---------------------------------------------------------------
export function buildTraffic(scene, mobile = false) {
  const centre = centreLine(ROUTE),
    back = centre.slice().reverse(),
    lanes = [];
  for (const l of LANES) {
    lanes.push(makeLane(centre, l.offset, l.kerb, 1));
    lanes.push(makeLane(back, l.offset, l.kerb, -1));
  }
  // A spatial index of lane points (8 m cells), for the obstacles.
  const CELL = 8,
    grid = new Map(),
    key = (x, z) => Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);
  lanes.forEach((lane, li) => {
    for (let i = 0; i < lane.xs.length; i += 1) {
      const k = key(lane.xs[i], lane.zs[i]);
      let cell = grid.get(k);
      if (!cell) grid.set(k, (cell = []));
      cell.push(li, i);
    }
  });

  const KINDS = {
    bus: { spec: BUS, geo: busGeometry(mobile), cap: mobile ? 8 : 16 },
    heritage: { spec: HERITAGE, geo: heritageGeometry(mobile), cap: mobile ? 2 : 3 },
    cab: { spec: CAB, geo: cabGeometry(mobile), cap: mobile ? 14 : 30 },
  };
  for (const k of Object.values(KINDS)) k.pick = [];
  const group = new T.Group();
  group.name = "london-traffic";
  const material = vehicleMaterial();
  for (const k of Object.values(KINDS)) {
    k.mesh = new T.InstancedMesh(k.geo, material, k.cap);
    k.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    k.mesh.frustumCulled = false;
    // No shadow casting (3 more draw calls); a contact patch is baked in.
    k.mesh.castShadow = false;
    k.mesh.receiveShadow = true;
    k.mesh.count = 0;
    // Each bus's route number (an index into ROUTES), read by the shader.
    k.route = new T.InstancedBufferAttribute(new Float32Array(k.cap), 1);
    k.route.setUsage(T.DynamicDrawUsage);
    k.geo.setAttribute("route", k.route);
    group.add(k.mesh);
  }
  const wheelCap = (KINDS.bus.cap + KINDS.heritage.cap + KINDS.cab.cap) * 4,
    SPRAY_CAP = mobile ? 6 : 12,
    wheels = new T.InstancedMesh(wheelGeometry(mobile), material, wheelCap);
  wheels.instanceMatrix.setUsage(T.DynamicDrawUsage);
  wheels.frustumCulled = false;
  wheels.receiveShadow = true;
  wheels.count = 0;
  // Hub colours per wheel (instance colour; the tyre stays black).
  const hub = new T.Color();
  wheels.setColorAt(0, hub.setRGB(1, 1, 1));
  group.add(wheels);
  const poolGeo = new T.PlaneGeometry(1, 1);
  poolGeo.rotateX(-Math.PI / 2);
  const pools = new T.InstancedMesh(
      poolGeo,
      new T.MeshBasicMaterial({
        map: poolTexture(),
        transparent: true,
        blending: T.AdditiveBlending,
        depthWrite: false,
        fog: false,
        toneMapped: true,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      // Two lamp pools per drawn vehicle, and the tyre spray.
      wheelCap / 2 + SPRAY_CAP,
    ),
    poolColor = new T.Color();
  pools.instanceMatrix.setUsage(T.DynamicDrawUsage);
  pools.frustumCulled = false;
  pools.renderOrder = 2;
  pools.count = 0;
  group.add(pools);
  scene.add(group);

  // Seeded randomness, so every peer starts the same stream.
  let seed = 3217;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const pickKind = (lane) => {
    const r = rand();
    if (lane.kerb) return r < 0.07 ? "heritage" : r < 0.47 ? "bus" : "cab";
    return r < 0.14 ? "bus" : "cab";
  };
  const headway = () => (mobile ? 30 : 20) + rand() * (mobile ? 40 : 30);
  const newCar = (lane, s) => {
    const kind = pickKind(lane),
      spec = KINDS[kind].spec;
    return {
      kind,
      spec,
      s,
      v: CRUISE[kind] * (0.9 + 0.2 * rand()),
      cruise: CRUISE[kind] * (0.9 + 0.2 * rand()),
      roll: rand() * 6,
      route: Math.floor(rand() * ROUTES.length),
      hint: 0,
      half: spec.len / 2,
      x: 0,
      z: 0,
      a: 0,
      d: 0,
      // Contact: whether held under the dinosaur, and the furthest point
      // reached, which bounds the total give backwards to YIELD.
      held: false,
      reach: s,
      // Springs (nose pitch, side roll, body dip, with their rates) and the
      // brake-light flare and tyre spray, 0..1, with the spray's cooldown.
      pitch: 0,
      pitchV: 0,
      tilt: 0,
      tiltV: 0,
      dip: 0,
      dipV: 0,
      flare: 0,
      spray: 0,
      sprayWait: 0,
    };
  };
  // Fill the lanes end to end so the bridge is busy from the first frame.
  for (const lane of lanes) {
    let s = lane.length - 6 - rand() * 20;
    while (s > 8) {
      const car = newCar(lane, s);
      lane.cars.unshift(car);
      s -= car.half + headway();
    }
    lane.wait = rand() * 2;
  }

  const P = { x: 0, z: 0, i: 0 },
    Q = { x: 0, z: 0, i: 0 },
    m4 = new T.Matrix4(),
    q = new T.Quaternion(),
    qw = new T.Quaternion(),
    qb = new T.Quaternion(),
    eu = new T.Euler(),
    pos = new T.Vector3(),
    scl = new T.Vector3(),
    obstacles = [];

  // Marks the stretches of each lane the obstacles stand in (lane half
  // width 1.4 plus the obstacle's radius), as [from, to, floor]: arc
  // length, and the height (m) of the obstacle's underside above the road.
  function block(x, z, r, floor) {
    const reach = r + 1.4,
      c0 = Math.floor((x - reach) / CELL),
      c1 = Math.floor((x + reach) / CELL),
      r0 = Math.floor((z - reach) / CELL),
      r1 = Math.floor((z + reach) / CELL);
    for (let cx = c0; cx <= c1; cx++)
      for (let cz = r0; cz <= r1; cz++) {
        const cell = grid.get(cx * 4096 + cz);
        if (!cell) continue;
        for (let j = 0; j < cell.length; j += 2) {
          const lane = lanes[cell[j]],
            i = cell[j + 1],
            d = Math.hypot(lane.xs[i] - x, lane.zs[i] - z);
          if (d >= reach) continue;
          const half = Math.sqrt(reach * reach - d * d),
            s = lane.ss[i];
          lane.blocks.push(s - half, s + half, floor);
        }
      }
  }
  function gather(dino, vans, pairs) {
    obstacles.length = 0;
    if (dino?.visible !== false && dino?.position) {
      const { x, z } = dino.position,
        a = dino.rotation?.y ?? 0,
        fx = Math.sin(a),
        fz = Math.cos(a),
        // Its feet: once clear above a vehicle's roof, it no longer holds it.
        y = Math.max(0, dino.position.y ?? 0);
      // Body, head and tail.
      obstacles.push(
        [x, z, 3.8, y],
        [x + fx * 4.8, z + fz * 4.8, 2.4, y],
        [x - fx * 5.5, z - fz * 5.5, 2.6, y],
        [x - fx * 9.5, z - fz * 9.5, 1.6, y],
      );
    }
    // A crew's vehicle; ahead of a sleigh, its reindeer team (to 8.5 m in
    // front). Other crews' vehicles get no nose cushion, which would reach
    // across into the next lane when they stand at an angle.
    for (const v of vans ?? [])
      if (v?.visible && v.position.y < 4) {
        const a = v.rotation.y,
          fx = Math.sin(a),
          fz = Math.cos(a),
          reach = v.children?.some((c) => c.name === "santa-sleigh") ? SLEIGH_REACH : VAN_REACH;
        for (const k of reach) obstacles.push([v.position.x + fx * k, v.position.z + fz * k, 1.9, 0]);
      }
    for (const p of pairs ?? []) if (p?.position) obstacles.push([p.position.x, p.position.z, 2.4, 0]);
  }

  // Whether a route end is out of sight: past the far plane, or outside the
  // view frustum by a vehicle's size.
  const frustum = new T.Frustum(),
    viewProj = new T.Matrix4(),
    endBall = new T.Sphere(new T.Vector3(), END_SPHERE);
  function unseen(x, z, camera, hideAt) {
    if (Math.hypot(x - camera.position.x, z - camera.position.z) > hideAt) return true;
    endBall.center.set(x, 2, z);
    return !frustum.intersectsSphere(endBall);
  }
  // The dinosaur steps on a car: it squats, rocks to one side and flares its
  // brake lights, with a puff of spray (a bus, heavier, moves less). The side
  // comes from the car itself, not the shared random stream peers replay.
  function contact(car) {
    const k = car.kind === "cab" ? 1 : 0.7;
    car.dipV -= 0.9 * k;
    car.tiltV += (car.route % 2 ? 1 : -1) * 0.4 * k;
    car.pitchV += 0.12 * k;
    car.flare = 1;
    if (car.sprayWait <= 0) {
      car.spray = 0.8;
      car.sprayWait = 1.6;
    }
  }
  // Damped springs: the nose dips under braking (and lifts a touch pulling
  // away), a rock dies away, and the body sags while held. Hard braking
  // flares the brake lights and, from speed, throws spray, at most every
  // 1.6 s.
  function springs(car, dt, v0) {
    const decel = (v0 - car.v) / dt,
      pitchTo = Math.max(-0.012, Math.min(0.03, decel * 0.0045)),
      dipTo = car.held ? -0.05 : 0;
    car.pitchV += ((pitchTo - car.pitch) * 70 - car.pitchV * 10) * dt;
    car.pitch += car.pitchV * dt;
    car.tiltV += (-car.tilt * 55 - car.tiltV * 4.5) * dt;
    car.tilt += car.tiltV * dt;
    car.dipV += ((dipTo - car.dip) * 80 - car.dipV * 7) * dt;
    car.dip += car.dipV * dt;
    car.flare = Math.max(0, car.flare - 1.6 * dt);
    car.spray = Math.max(0, car.spray - 2.2 * dt);
    car.sprayWait = Math.max(0, car.sprayWait - dt);
    if (decel > 2.5) car.flare = Math.max(car.flare, Math.min(1, decel / 6));
    if (decel > 4.5 && v0 > 3 && car.sprayWait <= 0) {
      car.spray = 1;
      car.sprayWait = 1.6;
    }
  }
  function step(lane, dt, camera, hideAt) {
    const cars = lane.cars,
      blocks = lane.blocks,
      n0 = lane.xs.length - 1,
      exitFree = unseen(lane.xs[n0], lane.zs[n0], camera, hideAt);
    // In view, the far end holds its traffic as at a red light.
    // (Its stop line, STOP short of the block, matches the exit clamp below.)
    if (!exitFree) blocks.push(lane.length - 1 + STOP, lane.length + 20, 0);
    // Front to back, so each car sees where its leader has moved to.
    for (let n = cars.length - 1; n >= 0; n--) {
      const car = cars[n],
        lead = cars[n + 1],
        follow = cars[n - 1],
        rear = car.s - car.half,
        front = car.s + car.half,
        v0 = car.v;
      let gap = lead ? lead.s - lead.half - front : Infinity,
        leadV = lead ? lead.v : car.cruise,
        // The furthest the car's centre may go: short of the leader and of
        // the nearest blockage ahead.
        limit = lead ? lead.s - lead.half - car.half - GAP : Infinity,
        held = false;
      for (let b = 0; b < blocks.length; b += 3) {
        const b0 = blocks[b],
          b1 = blocks[b + 1];
        if (b1 < rear || b0 > front + 60) continue;
        // Something clear above the roof (the dinosaur mid-leap) holds nothing.
        if (blocks[b + 2] > car.spec.h + CLEAR) continue;
        if (b0 <= front) {
          // Overlapping: held when it stands on the car or over its nose;
          // one over the tail only, the car drives away from.
          if ((b0 + b1) / 2 > car.s - car.half * 0.5) held = true;
          continue;
        }
        limit = Math.min(limit, b0 - STOP - car.half);
        if (b0 - front < gap) {
          gap = b0 - front;
          leadV = 0;
        }
      }
      if (held) {
        // Stepped on: hold, giving backwards at most YIELD from the furthest
        // point reached, never past the lane's start or into the car behind.
        if (!car.held) contact(car);
        car.held = true;
        const back = Math.max(car.half, car.reach - YIELD, follow ? follow.s + follow.half + car.half + GAP : -Infinity);
        if (back < car.s) car.s = Math.max(back, car.s - YIELD_V * dt);
        car.v = 0;
        springs(car, dt, v0);
        continue;
      }
      car.held = false;
      // Car following: keep 2.5 m plus 1.1 s, braking progressively, then
      // a firm stop at the limit. Forward only: no backing up in a queue.
      const want = 2.5 + car.v * 1.1 + (car.v * (car.v - leadV)) / 6,
        free = 1 - Math.pow(car.v / car.cruise, 4),
        acc = 1.4 * (free - (want / Math.max(0.2, gap)) ** 2);
      car.v = Math.max(0, Math.min(car.cruise, car.v + Math.max(-7, acc) * dt));
      const next = Math.min(car.s + car.v * dt, limit);
      if (next <= car.s) car.v = 0;
      else {
        if (next < car.s + car.v * dt) car.v = (next - car.s) / dt;
        car.s = next;
      }
      car.reach = Math.max(car.reach, car.s);
      springs(car, dt, v0);
    }
    // Leaving at the far end, only out of sight.
    const last = cars[cars.length - 1];
    if (last && last.s >= lane.length - last.half - 1) {
      if (exitFree) cars.pop();
      else last.s = Math.min(last.s, lane.length - last.half - 1);
    }
    // Arriving at the near end, out of sight, a headway behind the last.
    lane.wait -= dt;
    const first = cars[0];
    if (lane.wait <= 0 && (!first || first.s - first.half > 26)) {
      if (unseen(lane.xs[0], lane.zs[0], camera, hideAt)) {
        const car = newCar(lane, 0);
        car.s = Math.min(car.half + 1, first ? first.s - first.half - car.half - 8 : car.half + 1);
        if (!first || car.s > car.half) {
          car.v = Math.min(car.cruise, first ? first.v : car.cruise);
          cars.unshift(car);
        }
        lane.wait = headway() / 8;
      }
    }
  }

  function update(dt, camera, dino, vans, pairs) {
    dt = Math.min(0.1, Math.max(0, dt ?? 0));
    if (!camera) return;
    const hideAt = HIDE_AT,
      drawAt = camera.far + 6,
      cx = camera.position.x,
      cz = camera.position.z;
    camera.updateMatrixWorld();
    viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProj);
    gather(dino, vans, pairs);
    for (const lane of lanes) lane.blocks.length = 0;
    for (const [x, z, r, floor] of obstacles) block(x, z, r, floor);
    if (dt > 0) for (const lane of lanes) step(lane, dt, camera, hideAt);
    // Draw the vehicles in view distance, nearest first when over capacity.
    for (const k of Object.values(KINDS)) {
      k.n = 0;
      k.pick.length = 0;
    }
    let wn = 0,
      pn = 0,
      sprays = 0;
    const fog = scene.fog,
      fogNear = fog?.near ?? 1e9,
      fogFar = fog?.far ?? 1e9;
    // Pose every car (axle points on its lane), keep those in range, and
    // when a type has more than its instances, draw the nearest.
    for (const lane of lanes)
      for (const car of lane.cars) {
        const spec = car.spec;
        sample(lane, car.s + spec.axles[0], P, car.hint);
        car.hint = P.i;
        sample(lane, car.s + spec.axles[1], Q, car.hint);
        car.px = P.x;
        car.pz = P.z;
        car.qx = Q.x;
        car.qz = Q.z;
        car.d = Math.hypot((P.x + Q.x) / 2 - cx, (P.z + Q.z) / 2 - cz);
        car.roll += (car.v * dt) / spec.r;
        if (car.d <= drawAt) KINDS[car.kind].pick.push(car);
      }
    for (const kind of Object.values(KINDS)) {
      if (kind.pick.length > kind.cap) kind.pick.sort((u, w) => u.d - w.d);
      for (let c = 0; c < Math.min(kind.cap, kind.pick.length); c++) {
        const car = kind.pick[c],
          spec = car.spec,
          dist = car.d;
        P.x = car.px;
        P.z = car.pz;
        Q.x = car.qx;
        Q.z = car.qz;
        const mx = (P.x + Q.x) / 2,
          mz = (P.z + Q.z) / 2;
        const a = Math.atan2(P.x - Q.x, P.z - Q.z),
          // The body's centre lies ax behind the midpoint of its axles.
          ax = (spec.axles[0] + spec.axles[1]) / 2,
          bx = mx - Math.sin(a) * ax,
          bz = mz - Math.cos(a) * ax;
        q.setFromAxisAngle(T.Object3D.DEFAULT_UP, a);
        // The body on its springs: pitched, rocked and dipped; the wheels
        // and the lamp pools stay on the road.
        eu.set(car.pitch, a, car.tilt, "YXZ");
        qb.setFromEuler(eu);
        pos.set(bx, car.dip, bz);
        scl.set(1, 1, 1);
        m4.compose(pos, qb, scl);
        kind.route.array[kind.n] = car.route;
        kind.mesh.setMatrixAt(kind.n++, m4);
        hub.setRGB(spec.hub[0], spec.hub[1], spec.hub[2]);
        // Wheels: rolled about their axle, steered with the body.
        const sn = Math.sin(a),
          cs = Math.cos(a);
        for (const az of spec.axles)
          for (const sd of [1, -1]) {
            if (wn >= wheelCap) break;
            const lx = sd * (spec.hw - spec.r * 0.275 + 0.03),
              lz = az - ax;
            pos.set(bx + cs * lx + sn * lz, spec.r, bz - sn * lx + cs * lz);
            eu.set(car.roll, a, 0, "YXZ");
            qw.setFromEuler(eu);
            scl.set(spec.r * 0.55, spec.r, spec.r);
            m4.compose(pos, qw, scl);
            wheels.setColorAt(wn, hub);
            wheels.setMatrixAt(wn++, m4);
          }
        // Light pools ahead (warm) and behind (red), faded with the fog.
        const fade = 1 - T.MathUtils.smoothstep(dist, fogNear, fogFar);
        if (fade > 0.02 && pn + 2 <= pools.instanceMatrix.count) {
          const hl = spec.len / 2;
          pos.set(bx + sn * (hl + 3.6), 0.04, bz + cs * (hl + 3.6));
          scl.set(spec.hw * 2.1, 1, 8);
          m4.compose(pos, q, scl);
          pools.setMatrixAt(pn, m4);
          pools.setColorAt(pn++, poolColor.setRGB(0.32 * fade, 0.29 * fade, 0.22 * fade));
          pos.set(bx - sn * (hl + 1.2), 0.04, bz - cs * (hl + 1.2));
          scl.set(spec.hw * 1.8, 1, 2.6);
          m4.compose(pos, q, scl);
          pools.setMatrixAt(pn, m4);
          // Brighter while the brake lights flare.
          const brake = 1 + 2.4 * car.flare;
          pools.setColorAt(pn++, poolColor.setRGB(0.3 * fade * brake, 0.015 * fade * brake, 0.01 * fade * brake));
          // Tyre spray: a pale sheet behind the rear wheels, spreading as it
          // fades.
          if (car.spray > 0.02 && sprays < SPRAY_CAP && pn < pools.instanceMatrix.count) {
            const k = car.spray,
              lz = spec.axles[1] - ax - 0.9 - (1 - k) * 0.8;
            pos.set(bx + sn * lz, 0.06, bz + cs * lz);
            scl.set(spec.hw * (2.3 + (1 - k) * 0.8), 1, 1.6 + (1 - k) * 2.4);
            m4.compose(pos, q, scl);
            pools.setMatrixAt(pn, m4);
            pools.setColorAt(pn++, poolColor.setRGB(0.2 * k * fade, 0.22 * k * fade, 0.25 * k * fade));
            sprays++;
          }
        }
      }
    }
    for (const k of Object.values(KINDS)) {
      k.mesh.count = k.n;
      k.mesh.instanceMatrix.needsUpdate = true;
      k.route.needsUpdate = true;
    }
    wheels.count = wn;
    wheels.instanceMatrix.needsUpdate = true;
    wheels.instanceColor.needsUpdate = true;
    pools.count = pn;
    pools.instanceMatrix.needsUpdate = true;
    if (pools.instanceColor) pools.instanceColor.needsUpdate = true;
  }
  // QA: the lanes and their vehicles, from the scene graph.
  group.userData.lanes = lanes;
  update.group = group;
  update.lanes = lanes;
  update.kinds = KINDS;
  return update;
}
