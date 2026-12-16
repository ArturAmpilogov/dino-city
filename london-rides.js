// DC33 RIDES: London's roller vehicles. Original geometry, no badges or
// operator marks.
//  - routemaster(): a vintage red half-cab double decker in festive dress
//    (gold lining round the arches and skirt, a lit garland under the roof,
//    a wreath), scaled into the old minibus roller's envelope: roof 2.2,
//    wheels at z -1.4 / 1.41, 2.1 wide, 4.66 long.
//  - hackney(): a black hackney carriage with a lit yellow TAXI sign, in the
//    old taxi roller's envelope: roof 1.64, wheels at z +-1.3, 1.9 wide.
// Both draw into a group through arena.js's add(geo, colour, x, y, z, sx, sy,
// sz); arena.js bakes the group into one mesh, gives it rideMaterial() and
// prepares it for denting. The front is +z; the driver sits on the right (-x).
import * as T from "three";

// Colours the dent code and the material read: glazing (crazes when crushed),
// the TAXI sign (yields under a toe, as the old taxi's did).
export const RIDE_GLASS = 0x334b54;
export const TAXI_SIGN = 0xf6c400;
const RED = 0xa8161c,
  RED_DARK = 0x7c0f14,
  GOLD = 0xd8a640,
  BLACK = 0x111214,
  RUBBER = 0x1b1c1e,
  CHROME = 0xc9ccce,
  CREAM = 0xe8dcbc,
  LAMP = 0xfff2d2,
  BULB = 0xffc56a,
  BLIND = 0xffe6a0,
  TAIL = 0xc81e1a,
  AMBER = 0xe8902e,
  FIR = 0x1f4a2c,
  BOW = 0xc0262c,
  SKIN = 0x9a7a66,
  CAB_BLACK = 0x0c0d10,
  SIL = [0x15171c, 0x1c1a1a, 0x1a1c22, 0x221a18];

const S = T.MathUtils.smoothstep;
const box = new T.BoxGeometry(1, 1, 1),
  strip = new T.BoxGeometry(1, 1, 1, 1, 1, 12),
  ball = new T.IcosahedronGeometry(1, 1),
  bead = new T.IcosahedronGeometry(1, 0);

// A rounded shell: a subdivided box rounded in normalised space (corner
// radii r = [x, y, z] as shares of the half sizes), then stretched onto a
// side profile top(z) / bottom(z) with the half width half(y, z).
function shell(segs, r, halfL, top, bottom, half) {
  const g = new T.BoxGeometry(2, 2, 2, ...segs),
    p = g.attributes.position,
    v = new T.Vector3(),
    c = new T.Vector3(),
    d = new T.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    c.set(
      T.MathUtils.clamp(v.x, -1 + r[0], 1 - r[0]),
      T.MathUtils.clamp(v.y, -1 + r[1], 1 - r[1]),
      T.MathUtils.clamp(v.z, -1 + r[2], 1 - r[2]),
    );
    d.subVectors(v, c).divide(new T.Vector3(r[0], r[1], r[2]));
    if (d.lengthSq() > 0) d.normalize();
    v.set(c.x + d.x * r[0], c.y + d.y * r[1], c.z + d.z * r[2]);
    const z = v.z * halfL,
      lo = bottom(z),
      hi = top(z),
      y = lo + ((v.y + 1) / 2) * (hi - lo);
    p.setXYZ(i, v.x * half(y, z), y, z);
  }
  g.computeVertexNormals();
  return g;
}

// Arch lift for the shell's lower edge over each wheel.
// The shell's lower edge: the sill at base, rising round each wheel arch
// (radius r about the axle at height cy).
const sill = (z, wheels, r, cy, base) => {
  let y = base;
  for (const wz of wheels) {
    const d = Math.abs(z - wz);
    if (d < r) y = Math.max(y, cy + Math.sqrt(r * r - d * d));
  }
  return y;
};

// A road wheel: tyre, a painted or chrome hub, a ring and wheel nuts.
function wheel(add, x, y, z, r, w, hub, lite) {
  const n = lite ? 12 : 18,
    s = Math.sign(x);
  add(new T.CylinderGeometry(1, 1, 1, n, 1), RUBBER, x, y, z, r, w, r).rotation.z = Math.PI / 2;
  add(new T.CylinderGeometry(1, 1, 1, n, 1), 0x2a2b2d, x + s * (w / 2 + 0.004), y, z, r * 0.8, 0.01, r * 0.8).rotation.z = Math.PI / 2;
  add(new T.CylinderGeometry(1, 1, 1, n, 1), hub, x + s * (w / 2 + 0.012), y, z, r * 0.62, 0.016, r * 0.62).rotation.z = Math.PI / 2;
  add(new T.CylinderGeometry(1, 0.8, 1, lite ? 10 : 16, 1), CHROME, x + s * (w / 2 + 0.03), y, z, r * 0.28, 0.04, r * 0.28).rotation.z = (s * -Math.PI) / 2;
  if (!lite)
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      add(box, CHROME, x + s * (w / 2 + 0.024), y + Math.sin(a) * r * 0.42, z + Math.cos(a) * r * 0.42, 0.02, 0.035, 0.035);
    }
}

// Seven-segment digits for route numbers, facing +z (dir 1) or -z (-1),
// centred on (x, y) at face z; h is the digit height.
const SEG = { 0: "abcdef", 1: "bc", 2: "abdeg", 3: "abcdg", 4: "bcfg", 5: "acdfg", 6: "acdefg", 7: "abc", 8: "abcdefg", 9: "abcdfg" };
function digits(add, text, color, x, y, z, h, dir, along = "x") {
  const w = h * 0.5,
    t = h * 0.14,
    gap = w * 1.45;
  [...text].forEach((ch, k) => {
    const cx = (k - (text.length - 1) / 2) * gap * dir;
    const segs = {
      a: [0, h / 2, w, t],
      d: [0, -h / 2, w, t],
      g: [0, 0, w, t],
      b: [w / 2, h / 4, t, h / 2],
      c: [w / 2, -h / 4, t, h / 2],
      e: [-w / 2, -h / 4, t, h / 2],
      f: [-w / 2, h / 4, t, h / 2],
    };
    for (const s of SEG[ch] ?? "") {
      const [sx, sy, sw, sh] = segs[s];
      if (along === "x") add(box, color, x + cx + sx * dir, y + sy, z, sw, sh, 0.006);
      else add(box, color, z, y + sy, x + cx + sx * dir, 0.006, sh, sw);
    }
  });
}

// A line of illegible destination lettering: strokes of varied widths.
function lettering(add, color, x0, x1, y, z, h, seed, along = "x") {
  let x = x0,
    k = seed;
  while (x < x1) {
    k = (k * 9301 + 49297) % 233280;
    const w = h * (0.25 + 0.55 * (k / 233280));
    if (x + w > x1) break;
    if (along === "x") add(box, color, x + w / 2, y, z, w, h * (k % 3 ? 1 : 0.7), 0.006);
    else add(box, color, z, y, x + w / 2, 0.006, h * (k % 3 ? 1 : 0.7), w);
    x += w + h * (k % 5 ? 0.22 : 0.7);
  }
}

// A seated or standing passenger's silhouette against a pane: shoulders and
// a head, on the plane x = px facing out (side s).
function rider(add, s, px, y, z, k, scale = 1) {
  const c = SIL[k % SIL.length],
    h = scale;
  add(box, c, px, y + 0.06 * h, z, 0.006, 0.12 * h, 0.17 * h);
  add(bead, c, px, y + 0.19 * h, z, 0.006, 0.06 * h, 0.05 * h);
  // A winter hat or a hood on some.
  if (k % 3 === 0) add(box, k % 2 ? BOW : 0x2a3448, px + s * 0.001, y + 0.245 * h, z, 0.006, 0.03 * h, 0.09 * h);
}

// The same, seen from the front or back on the plane z = pz.
function riderFront(add, x, y, pz, k, h = 1) {
  const c = SIL[k % SIL.length];
  add(box, c, x, y + 0.06 * h, pz, 0.26 * h, 0.12 * h, 0.006);
  add(bead, c, x, y + 0.19 * h, pz, 0.065 * h, 0.07 * h, 0.006);
  if (k % 3 === 0) add(box, BOW, x, y + 0.25 * h, pz, 0.12 * h, 0.03 * h, 0.006);
}

// ---------------------------------------------------------------- Routemaster
export function routemaster(add, { lite = false } = {}) {
  const halfW = 1.04,
    halfL = 2.33,
    wheels = [-1.4, 1.41],
    roof = 2.2,
    tyreR = 0.44,
    archR = 0.52,
    // Deck heights: lower windows, the between-decks band, upper windows.
    lw = [0.98, 1.3],
    uw = [1.5, 1.86];
  const top = (z) => roof - 0.05 * S(Math.abs(z), 2.0, 2.33),
    bottom = (z) => sill(z, wheels, archR, tyreR, 0.2),
    half = (y, z) => halfW - 0.035 * S(y, 1.9, 2.2) - 0.02 * S(z, 2.1, 2.33);
  add(shell(lite ? [8, 10, 30] : [10, 14, 40], [0.26, 0.2, 0.1], halfL, top, bottom, half), RED, 0, 0, 0, 1, 1, 1);

  const out = halfW + 0.004;
  // Black window bands with the glazing set in them, pillars between bays.
  const bands = [
    [lw, [-1.95, 1.95], [[-1.9, -1.32], [-1.26, -0.6], [-0.54, 0.12], [0.18, 0.9], [0.96, 1.62]]],
    [uw, [-2.2, 2.2], [[-2.12, -1.5], [-1.44, -0.82], [-0.76, -0.14], [-0.08, 0.54], [0.6, 1.22], [1.28, 2.0]]],
  ];
  let who = 0;
  for (const s of [-1, 1])
    for (const [[y0, y1], [z0, z1], bays] of bands) {
      add(strip, BLACK, s * out, (y0 + y1) / 2, (z0 + z1) / 2, 0.014, y1 - y0 + 0.05, z1 - z0);
      for (const [a, b] of bays) {
        // The rear platform (nearside, +x, at the back) is open on the lower deck.
        if (s > 0 && y0 < 1.4 && a < -1.85) continue;
        add(box, RIDE_GLASS, s * (out + 0.006), (y0 + y1) / 2 + 0.008, (a + b) / 2, 0.008, y1 - y0 - 0.03, b - a);
        // Opening top lights on the upper deck.
        if (y0 > 1.4) add(box, BLACK, s * (out + 0.009), y1 - 0.07, (a + b) / 2, 0.006, 0.012, b - a);
        for (const f of [0.28, 0.72])
          if ((who++ * 7) % 5 < 3) rider(add, s, s * (out + 0.011), y0 + 0.02, a + (b - a) * f, who, y0 > 1.4 ? 0.95 : 0.9);
      }
    }
  // Between-deck band: gold lining above and below, a festive advert board.
  for (const s of [-1, 1]) {
    for (const y of [lw[1] + 0.05, uw[0] - 0.04]) add(strip, GOLD, s * (out + 0.004), y, 0, 0.012, 0.02, 4.3);
    add(strip, FIR, s * (out + 0.005), 1.4, -0.2, 0.01, 0.12, 2.6);
    add(strip, GOLD, s * (out + 0.008), 1.4, -0.2, 0.006, 0.135, 2.64);
    add(strip, FIR, s * (out + 0.01), 1.4, -0.2, 0.006, 0.11, 2.56);
    lettering(add, CREAM, -1.4, 0.95, 1.4, s * (out + 0.014), 0.05, s > 0 ? 7 : 3, "z");
    // Skirt lining and the gold arches.
    add(strip, GOLD, s * (out + 0.004), 0.3, 0, 0.012, 0.025, 4.5);
    for (const wz of wheels) {
      const arc = new T.TorusGeometry(archR + 0.035, 0.018, 4, lite ? 10 : 16, Math.PI);
      add(arc, GOLD, s * (out + 0.006), tyreR, wz, 1, 1, 1).rotation.y = Math.PI / 2;
    }
    // Garland under the cantrail: a twisted fir rope with warm bulbs and bows.
    const pts = [];
    for (let k = 0; k <= 16; k++) {
      const z = -2.1 + (4.2 * k) / 16;
      pts.push(new T.Vector3(s * (out + 0.03), 1.93 - 0.05 * Math.sin((k / 4) * Math.PI) ** 2, z));
    }
    const rope = new T.TubeGeometry(new T.CatmullRomCurve3(pts), lite ? 20 : 36, 0.035, lite ? 4 : 5);
    add(rope, FIR, 0, 0, 0, 1, 1, 1);
    for (let k = 0; k <= (lite ? 10 : 20); k++) {
      const q = pts[0].clone().lerp(pts[16], k / (lite ? 10 : 20));
      const kk = Math.round((k / (lite ? 10 : 20)) * 16);
      q.y = pts[kk].y - 0.035;
      add(bead, k % 3 ? BULB : 0xff8a5a, q.x + s * 0.02, q.y, q.z, 0.022, 0.022, 0.022);
    }
    for (const z of [-2.1, -0.7, 0.7, 2.1]) {
      add(box, BOW, s * (out + 0.06), 1.9, z, 0.02, 0.07, 0.11).rotation.x = 0.5;
      add(box, BOW, s * (out + 0.06), 1.9, z, 0.02, 0.07, 0.11).rotation.x = -0.5;
    }
  }
  // Roof: a thin gold cantrail line and a domed vent strip a foot can stand on.
  for (const s of [-1, 1]) add(strip, GOLD, s * (halfW - 0.035), 2.1, 0, 0.012, 0.018, 4.4);
  for (const x of [-0.6, -0.2, 0.2, 0.6]) add(strip, RED_DARK, x, roof + 0.004, -0.1, 0.03, 0.012, 3.9);

  // Front (+z): the upper-deck screens, the destination blind and route box,
  // the half cab (driver on the right, -x), the radiator and the lamps.
  const fz = halfL - 0.01;
  add(box, BLACK, 0, (uw[0] + uw[1]) / 2, fz, 1.86, uw[1] - uw[0] + 0.05, 0.02);
  for (const x of [-0.46, 0.46]) {
    add(box, RIDE_GLASS, x, (uw[0] + uw[1]) / 2, fz + 0.012, 0.86, uw[1] - uw[0] - 0.04, 0.008);
    riderFront(add, x + 0.15, uw[0] + 0.02, fz + 0.018, x > 0 ? 1 : 2, 0.95);
  }
  add(box, BLACK, 0.05, 1.395, fz + 0.005, 1.5, 0.16, 0.02);
  add(box, 0x0a0a0c, 0.2, 1.395, fz + 0.014, 0.95, 0.12, 0.008);
  lettering(add, BLIND, -0.25, 0.64, 1.395, fz + 0.02, 0.055, 11);
  add(box, 0x0a0a0c, -0.5, 1.395, fz + 0.014, 0.3, 0.12, 0.008);
  digits(add, "24", BLIND, -0.5, 1.395, fz + 0.02, 0.075, 1);
  // Half cab: windscreen on the right, the nearside wing over the left.
  add(box, BLACK, -0.55, 1.13, fz + 0.01, 0.82, 0.38, 0.02);
  add(box, RIDE_GLASS, -0.55, 1.14, fz + 0.022, 0.74, 0.3, 0.008);
  add(box, SKIN, -0.55, 1.06, fz + 0.005, 0.1, 0.1, 0.01); // the driver behind it
  riderFront(add, -0.5, 1.0, fz + 0.026, 0, 0.9);
  // Radiator: a chrome surround, dark slats, and the engine panel.
  add(box, CHROME, 0.18, 0.66, fz + 0.04, 0.52, 0.56, 0.04);
  add(box, 0x1a1b1d, 0.18, 0.66, fz + 0.055, 0.44, 0.48, 0.02);
  for (let k = 0; k < (lite ? 5 : 9); k++) add(box, CHROME, 0.18, 0.44 + k * (lite ? 0.11 : 0.055), fz + 0.068, 0.42, 0.012, 0.008);
  // Wreath on the radiator.
  add(new T.TorusGeometry(0.11, 0.035, 5, lite ? 10 : 16), FIR, 0.18, 0.98, fz + 0.06, 1, 1, 1);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    add(bead, k % 2 ? BOW : GOLD, 0.18 + Math.cos(a) * 0.11, 0.98 + Math.sin(a) * 0.11, fz + 0.09, 0.022, 0.022, 0.022);
  }
  // Headlamps in chrome rims on the wings, sidelights and indicators.
  for (const x of [-0.78, 0.78]) {
    const lamp = new T.CylinderGeometry(1, 1, 1, lite ? 12 : 18);
    add(lamp, CHROME, x, 0.68, fz + 0.04, 0.12, 0.06, 0.12).rotation.x = Math.PI / 2;
    add(lamp, LAMP, x, 0.68, fz + 0.075, 0.095, 0.02, 0.095).rotation.x = Math.PI / 2;
    add(box, AMBER, x, 0.88, fz + 0.03, 0.08, 0.05, 0.03);
  }
  // Bumper, a number plate.
  add(strip, BLACK, 0, 0.3, fz + 0.03, 0.08, 0.1, 2.02).rotation.y = Math.PI / 2;
  add(box, 0xf2efe0, 0.18, 0.3, fz + 0.075, 0.4, 0.07, 0.01);

  // Rear (-z): the open platform on the nearside with its pole, the rear
  // window, route number, brake lights.
  const bz = -halfL + 0.01;
  add(box, BLACK, 0, (uw[0] + uw[1]) / 2, bz, 1.4, uw[1] - uw[0], 0.02);
  add(box, RIDE_GLASS, 0, (uw[0] + uw[1]) / 2, bz - 0.012, 1.3, uw[1] - uw[0] - 0.06, 0.008);
  add(box, 0x0a0a0c, -0.45, 1.4, bz - 0.015, 0.34, 0.12, 0.008);
  digits(add, "24", BLIND, -0.45, 1.4, bz - 0.021, 0.075, -1);
  // Platform: a dark opening at the back right corner (nearside, +x).
  add(box, 0x1d1712, 0.66, 0.78, bz - 0.004, 0.66, 1.0, 0.02);
  add(box, 0x1d1712, out + 0.004, 0.78, -1.98, 0.02, 1.0, 0.66);
  add(box, 0xd6c49a, 0.7, 0.3, -2.05, 0.66, 0.035, 0.6);
  add(new T.CylinderGeometry(1, 1, 1, 8), CHROME, 0.98, 0.78, bz - 0.03, 0.025, 1.0, 0.025);
  add(box, 0x6b4a2a, 0.7, 1.15, -2.05, 0.5, 0.025, 0.06); // a stair rail
  rider(add, 1, out + 0.012, 0.42, -2.05, 3, 1.05);
  add(box, 0x23272f, out + 0.012, 0.2, -2.05, 0.006, 0.36, 0.13);
  for (const x of [-0.82, -0.66]) add(box, TAIL, x, 0.72, bz - 0.02, 0.1, 0.07, 0.02);
  add(box, AMBER, -0.82, 0.62, bz - 0.02, 0.1, 0.05, 0.02);
  add(strip, BLACK, 0, 0.3, bz - 0.03, 0.08, 0.1, 2.02).rotation.y = Math.PI / 2;

  // Wheels: tyres down on the road under the arches, red hubs.
  for (const s of [-1, 1]) for (const wz of wheels) wheel(add, s * (halfW - 0.17), tyreR, wz, tyreR, 0.27, RED, lite);
  // Running gear shadow under the skirt.
  add(box, 0x18191a, 0, 0.17, 0, 1.8, 0.08, 4.2);
}

// ---------------------------------------------------------------- Hackney
export function hackney(add, { lite = false } = {}) {
  const halfW = 0.95,
    halfL = 2.03,
    wheels = [-1.3, 1.31],
    tyreR = 0.37;
  // Side profile, nose (+z) to tail: a tall bonnet, an upright screen, a long
  // flat roof peaking at 1.64 (the ride height the dent code expects), an
  // upright rear window and a short boot.
  const prof = new T.SplineCurve(
    [
      [2.03, 0.62],
      [1.98, 0.95],
      [1.7, 1.02],
      [1.12, 1.07],
      [0.92, 1.25],
      [0.66, 1.6],
      [0.3, 1.638],
      [-0.6, 1.64],
      [-1.35, 1.62],
      [-1.62, 1.5],
      [-1.8, 1.08],
      [-1.98, 1.0],
      [-2.03, 0.62],
    ].map(([z, y]) => new T.Vector2(z, y)),
  );
  const table = prof.getSpacedPoints(160).sort((a, b) => a.x - b.x);
  const top = (z) => {
    let k = 0;
    while (k < table.length - 2 && table[k + 1].x < z) k++;
    const a = table[k],
      b = table[k + 1],
      t = T.MathUtils.clamp((z - a.x) / (b.x - a.x || 1), 0, 1);
    return a.y + (b.y - a.y) * t;
  };
  const bottom = (z) => sill(z, wheels, 0.44, tyreR, 0.24);
  // Tumblehome: the glasshouse leans in above the waist; flared wings.
  const half = (y, z) =>
    halfW - 0.13 * S(y, 1.08, 1.64) - 0.05 * S(Math.abs(z), 1.8, 2.03) + 0.02 * S(y, 0.5, 0.8) * (1 - S(y, 0.85, 1.0));
  add(shell(lite ? [8, 9, 26] : [10, 12, 36], [0.12, 0.18, 0.06], halfL, top, bottom, half), CAB_BLACK, 0, 0, 0, 1, 1, 1);

  // Glasshouse: windscreen, side windows (driver, partition, rear doors,
  // quarter light), rear window; set just proud of the skin on its slope.
  const waist = 1.1,
    roofY = 1.6;
  const side = (z, y) => half(y, z) + 0.006;
  for (const s of [-1, 1]) {
    const bays = [
      [0.12, 0.7],
      [-0.72, 0.04],
      [-1.38, -0.8],
    ];
    bays.forEach(([a, b], k) => {
      const y0 = waist + 0.04,
        y1 = (k === 0 ? Math.min(top(b) - 0.06, roofY - 0.04) : roofY - 0.05),
        ym = (y0 + y1) / 2,
        x = side((a + b) / 2, ym);
      const g = add(box, RIDE_GLASS, s * x, ym, (a + b) / 2, 0.008, y1 - y0, b - a);
      g.rotation.z = s * 0.2;
      add(box, CHROME, s * (x + 0.002), y0 - 0.01, (a + b) / 2, 0.01, 0.014, b - a + 0.02).rotation.z = s * 0.2;
      // Driver (front right), passengers in the back.
      if (k === 0 && s < 0) rider(add, s, s * (x + 0.006), y0 + 0.02, (a + b) / 2 - 0.05, 2, 0.95);
      if (k === 1) rider(add, s, s * (x + 0.006), y0 + 0.0, (a + b) / 2 + (s > 0 ? 0.12 : -0.08), s > 0 ? 3 : 0, 1.0);
    });
    // Door shut lines and chrome handles, the rear-hinged rear door.
    for (const z of [0.78, 0.07, -0.76]) add(box, 0x050506, s * (halfW - 0.002), 0.72, z, 0.006, 0.78, 0.012);
    for (const z of [0.12, -0.7]) add(box, CHROME, s * (halfW + 0.008), 1.0, z, 0.02, 0.025, 0.12);
    // A chrome waist line and sill.
    add(strip, CHROME, s * (halfW + 0.004), 1.05, -0.2, 0.008, 0.014, 3.2);
    add(strip, 0x050506, s * (halfW - 0.01), 0.3, 0, 0.02, 0.06, 2.6);
    // Wing mirror on the front wing.
    add(box, CAB_BLACK, s * (halfW + 0.03), 1.16, 1.0, 0.06, 0.03, 0.04);
    add(box, CAB_BLACK, s * (halfW + 0.1), 1.2, 1.0, 0.14, 0.1, 0.06);
    add(box, 0x8aa0ac, s * (halfW + 0.1), 1.2, 0.968, 0.12, 0.08, 0.006);
    // Indicator repeater.
    add(box, AMBER, s * (halfW + 0.004), 0.86, 1.62, 0.01, 0.04, 0.08);
  }
  // Windscreen and rear window, raked with the profile.
  {
    const zf = 0.88;
    add(box, RIDE_GLASS, 0, top(zf) + 0.008, zf + 0.008, 1.44, 0.6, 0.008).rotation.x = -0.71;
    add(box, 0x050506, 0, 1.08, 1.02, 1.6, 0.02, 0.08);
    add(box, 0x2a2b2d, -0.35, 1.12, 1.0, 0.5, 0.012, 0.02).rotation.z = 0.15; // wiper
    const zr = -1.71;
    add(box, RIDE_GLASS, 0, top(zr), zr - 0.012, 1.24, 0.38, 0.008).rotation.x = 0.4;
  }
  // The lit TAXI sign on the roof's front edge, dark lettering both faces.
  const sy = 1.64,
    sz = 0.45;
  add(box, 0x1b1c1e, 0, sy + 0.02, sz, 0.5, 0.04, 0.16);
  add(box, TAXI_SIGN, 0, sy + 0.115, sz, 0.48, 0.15, 0.14);
  for (const dir of [1, -1]) {
    const fz = sz + dir * 0.073,
      L = [
        // T
        [-0.165, 0.045, 0.08, 0.018],
        [-0.165, 0, 0.018, 0.09],
        // A
        [-0.07, 0, 0.018, 0.09, -0.22],
        [-0.03, 0, 0.018, 0.09, 0.22],
        [-0.05, -0.005, 0.04, 0.014],
        // X
        [0.06, 0, 0.018, 0.1, 0.5],
        [0.06, 0, 0.018, 0.1, -0.5],
        // I
        [0.15, 0, 0.018, 0.09],
      ];
    for (const [x, y, w, h, a = 0] of L) add(box, 0x2a2414, x * dir, sy + 0.115 + y, fz, w, h, 0.006).rotation.z = a * dir;
  }
  // Front: the upright chrome grille with bars, round headlamps in chrome
  // bowls, sidelights, a chrome bumper and plate.
  const fz = halfL;
  add(box, CHROME, 0, 0.74, fz - 0.03, 0.56, 0.4, 0.04);
  add(box, 0x0b0b0c, 0, 0.74, fz - 0.012, 0.48, 0.33, 0.02);
  for (let k = 0; k < (lite ? 6 : 11); k++) add(box, CHROME, -0.21 + (0.42 * k) / (lite ? 5 : 10), 0.74, fz - 0.003, 0.012, 0.32, 0.01);
  for (const x of [-0.62, 0.62]) {
    const lamp = new T.CylinderGeometry(1, 1, 1, lite ? 12 : 18);
    add(lamp, CHROME, x, 0.78, fz - 0.05, 0.13, 0.06, 0.13).rotation.x = Math.PI / 2;
    add(lamp, LAMP, x, 0.78, fz - 0.015, 0.105, 0.02, 0.105).rotation.x = Math.PI / 2;
    add(box, AMBER, x, 0.58, fz - 0.03, 0.12, 0.05, 0.03);
  }
  add(strip, CHROME, 0, 0.44, fz - 0.01, 0.07, 0.09, 1.84).rotation.y = Math.PI / 2;
  add(box, 0xf2efe0, 0, 0.44, fz + 0.03, 0.42, 0.08, 0.01);
  // Rear: tail lamps, the boot lid line, a chrome bumper and plate.
  const bz = -halfL;
  for (const x of [-0.72, 0.72]) {
    add(box, TAIL, x, 0.85, bz + 0.02, 0.12, 0.16, 0.03);
    add(box, AMBER, x, 0.73, bz + 0.02, 0.12, 0.06, 0.03);
  }
  add(box, 0x050506, 0, 0.98, bz + 0.03, 1.2, 0.012, 0.02);
  add(strip, CHROME, 0, 0.44, bz + 0.01, 0.07, 0.09, 1.84).rotation.y = Math.PI / 2;
  add(box, 0xe8c640, 0, 0.6, bz - 0.005, 0.42, 0.08, 0.01);
  // Wheels: small black tyres with chrome hubcaps.
  for (const s of [-1, 1]) for (const wz of wheels) wheel(add, s * (halfW - 0.14), tyreR, wz, tyreR, 0.2, 0xb8bcbe, lite);
  add(box, 0x0a0a0b, 0, 0.2, 0, 1.6, 0.08, 3.6);
}

// One material for both: smooth paint with vertex colours; glazing turns
// glossy with a sky sheen and (on the bus) a warm interior glow; chrome and
// gold go metallic; lamps, bulbs, the route blinds and the TAXI sign glow.
let material = null;
export function rideMaterial() {
  if (material) return material;
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.1 });
  const near = (hex) => {
    const k = new T.Color(hex);
    return `(1.0 - step(0.03, abs(vColor.r - ${k.r.toFixed(4)}) + abs(vColor.g - ${k.g.toFixed(4)}) + abs(vColor.b - ${k.b.toFixed(4)})))`;
  };
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>
        float pane = ${near(RIDE_GLASS)};
        float bright = ${near(CHROME)} + ${near(GOLD)};
        roughnessFactor = mix(roughnessFactor, 0.12, pane);
        metalnessFactor = mix(metalnessFactor, 0.0, pane);
        diffuseColor.rgb *= 1.0 - 0.55 * pane;
        roughnessFactor = mix(roughnessFactor, 0.2, bright);
        metalnessFactor = mix(metalnessFactor, 0.92, bright);
        roughnessFactor = mix(roughnessFactor, 0.16, ${near(CAB_BLACK)});`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += vColor.rgb * (1.2 * ${near(LAMP)} + 1.6 * ${near(BULB)} + 1.2 * ${near(0xff8a5a)} + 1.1 * ${near(BLIND)} + 0.9 * ${near(TAXI_SIGN)} + 0.5 * ${near(TAIL)} + 0.3 * ${near(AMBER)} + 0.12 * ${near(GOLD)});
        {
          float glaze = ${near(RIDE_GLASS)};
          float facing = abs(dot(normalize(normal), normalize(vViewPosition)));
          totalEmissiveRadiance += glaze * (vec3(0.5, 0.58, 0.68) * 0.12 * pow(1.0 - facing, 3.0) + vec3(0.045, 0.028, 0.011));
        }`,
      );
  };
  m.customProgramCacheKey = () => "london-rides";
  material = m;
  return m;
}
