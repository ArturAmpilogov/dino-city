// LONDON29 WEST: the Palace of Westminster river front, Elizabeth Tower,
// Victoria Tower, the Central Tower, Westminster Hall, Westminster Abbey and
// St Margaret's Church, for the London map (?map=london).
//
// Contract (review/CODEX.md Request 23): x east, z south, metres compressed,
// land at y = 0. Elizabeth Tower stands at (26, 75); the Palace fills
// x -45..54, z 69..218 with its river front facing the Thames (x 60..150);
// the Abbey lies west of it. buildWest(scene, mobile) adds everything and
// returns { footprints, update(dt), setFloodlight(k), setLitWindows(f) }.
//
// Layout: OpenStreetMap footprints (ODbL) rotated 7 degrees so the river
// front runs due south, then compressed (x by 0.49 east of the tower and by
// 0.75 west of it, z by 0.505). Heights are 0.72 of the real ones, the hero
// towers keep their real proportions. Sources: review/london-WEST.md.
//
// Draws: every building region (north, south, abbey) is merged into at most
// four meshes (carved stone, cast-iron roofs, metal, lit ornament), plus two
// instanced meshes for the clock hands: 14 draws at most, about 6 to 9 in a
// usual view. All textures are painted here on canvases at load.

import * as T from "three";
import { prepare } from "./footprint.js";

const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
// Footprints for collision, navigation and street layout (axis aligned).
// Static, so other lanes can import them without building anything.
// ---------------------------------------------------------------------------
export const WEST_FOOTPRINTS = [
  { name: "Elizabeth Tower", x0: 22.8, x1: 31.6, z0: 71.4, z1: 80.2, h: 70 },
  { name: "Speaker's House north front", x0: 25, x1: 54, z0: 80.5, z1: 98, h: 17 },
  { name: "Speaker's House pavilion", x0: 54, x1: 59.6, z0: 81.5, z1: 98, h: 30 },
  { name: "River front north wing", x0: 41.5, x1: 54, z0: 98, z1: 130, h: 17 },
  { name: "Centre pavilion", x0: 41.5, x1: 54.6, z0: 129, z1: 169.5, h: 32 },
  { name: "River front south wing", x0: 41.5, x1: 54, z0: 169.5, z1: 201.5, h: 17 },
  { name: "Lord Chancellor's pavilion", x0: 54, x1: 59.6, z0: 201.5, z1: 216.5, h: 30 },
  { name: "South range", x0: 19, x1: 54, z0: 204.5, z1: 216.5, h: 17 },
  { name: "Victoria Tower", x0: 4.6, x1: 19.6, z0: 203.6, z1: 218.4, h: 72 },
  { name: "Lords west range", x0: 3.2, x1: 12, z0: 153, z1: 204, h: 17 },
  { name: "Inner courts", x0: 12, x1: 41.5, z0: 104, z1: 204.5, h: 20 },
  { name: "Westminster Hall", x0: -15, x1: 6, z0: 102.5, z1: 145, h: 20 },
  { name: "Hall annexe", x0: -29, x1: -15, z0: 105, z1: 143, h: 8 },
  { name: "St Stephen's Porch", x0: -22.5, x1: 12, z0: 142.8, z1: 153.2, h: 21 },
  { name: "Jewel Tower", x0: -45, x1: -37.5, z0: 204, z1: 211.2, h: 11 },
  // The Abbey group is built 1.5 m east of its layout (ABBEY_SHIFT) to keep
  // the west front clear of Broad Sanctuary in london-map.json; included here.
  { name: "Westminster Abbey west towers", x0: -139.7, x1: -131.1, z0: 147.8, z1: 168.2, h: 49 },
  { name: "Westminster Abbey nave and choir", x0: -131.1, x1: -58, z0: 148.8, z1: 167.2, h: 29 },
  { name: "Abbey transepts", x0: -98.9, x1: -87.7, z0: 135.6, z1: 180.6, h: 29 },
  { name: "Henry VII's Chapel", x0: -61.9, x1: -41.6, z0: 150.5, z1: 165.5, h: 21 },
  { name: "Abbey cloisters", x0: -128.5, x1: -99.5, z0: 167, z1: 189, h: 7 },
  { name: "Chapter House", x0: -89, x1: -76, z0: 180.4, z1: 193.6, h: 17 },
  { name: "St Margaret's Church", x0: -92.9, x1: -65.5, z0: 115, z1: 126, h: 21 },
];

// ---------------------------------------------------------------------------
// Painted textures
// ---------------------------------------------------------------------------
function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

// Pseudo random, repeatable.
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

// Height canvas to tangent-space normal map.
function normalsFrom(heightCanvas, strength) {
  const w = heightCanvas.width,
    h = heightCanvas.height;
  const src = heightCanvas.getContext("2d").getImageData(0, 0, w, h).data;
  const out = canvas(w, h);
  const ctx = out.getContext("2d");
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const H = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength,
        dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      d[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      d[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      d[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      d[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return out;
}

function texture(c, srgb, repeat = true) {
  const t = new T.CanvasTexture(c);
  if (srgb) t.colorSpace = T.SRGBColorSpace;
  t.wrapS = repeat ? T.RepeatWrapping : T.ClampToEdgeWrapping;
  t.wrapT = T.ClampToEdgeWrapping;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = T.LinearMipmapLinearFilter;
  return t;
}

// Facade atlas: one column (one bay wide, repeated along walls) and a stack of
// rows, one per storey type. A wall storey maps to exactly one row, so only
// the horizontal direction wraps.
const ROW = {
  PLINTH: 0, // terrace storey: squat four-centred windows over a moulded base
  MAIN: 1, // principal floor: tall two-light window, transom, carved panel band
  UPPER: 2, // upper floor: shorter window under a band of blind panels
  PARAPET: 3, // panelled parapet with quatrefoils and cresting line
  BLIND: 4, // tower shaft: blind cusped panels, two per bay
  SLIT: 5, // tower stage with a narrow lancet window between panels
  BELFRY: 6, // open belfry: louvred lancets
  ABBEY: 7, // abbey aisle: two-light lancet with a cusped circle (Geometric)
  CLERE: 8, // abbey clerestory: tall lancet pair with trefoil
  ASHLAR: 9, // plain coursed stone
  TUDOR: 10, // Perpendicular bay with heavy panelling (Henry VII Chapel, St Margaret's)
};
const ROWS = 11;
const PAD = 0.012; // keep away from row seams (mip bleed)
const rowV = (r) => [1 - (r + 1) / ROWS + PAD / ROWS, 1 - r / ROWS - PAD / ROWS];

function paintFacade(size) {
  const W = size,
    R = size; // one row is a square cell, stretched by the UVs
  const a = canvas(W, R * ROWS),
    hgt = canvas(W, R * ROWS),
    e = canvas(W, R * ROWS);
  const A = a.getContext("2d"),
    H = hgt.getContext("2d"),
    E = e.getContext("2d");
  const k = W / 256; // all drawing below is in a 256-unit cell
  const rand = rng(29);
  A.fillStyle = "#e4dccb";
  A.fillRect(0, 0, W, R * ROWS);
  H.fillStyle = "#808080";
  H.fillRect(0, 0, W, R * ROWS);
  E.fillStyle = "#000";
  E.fillRect(0, 0, W, R * ROWS);
  // Stone grain and ashlar courses everywhere.
  for (let i = 0; i < 9000 * k * k; i++) {
    const x = rand() * W,
      y = rand() * R * ROWS,
      v = 200 + rand() * 50;
    A.fillStyle = `rgba(${v},${v - 8},${v - 22},0.18)`;
    A.fillRect(x, y, 1.5 * k, 1.5 * k);
  }
  const each = (fn) => (row) => {
    for (const C of [A, H, E]) {
      C.save();
      C.translate(0, row * R);
      C.scale(k, k);
    }
    fn();
    for (const C of [A, H, E]) C.restore();
  };
  const rect = (C, style, x, y, w, h) => {
    C.fillStyle = style;
    C.fillRect(x, y, w, h);
  };
  const gray = (v) => `rgb(${v},${v},${v})`;
  // Courses: a joint line every ~32 units, staggered vertical joints.
  const courses = (y0, y1, step = 32) => {
    for (let y = y0; y < y1; y += step) {
      rect(A, "rgba(120,104,80,0.28)", 0, y, 256, 1.2);
      rect(H, gray(110), 0, y, 256, 1.2);
      const off = (y / step) % 2 ? 0 : 64;
      for (let x = off; x < 256; x += 128) {
        rect(A, "rgba(120,104,80,0.22)", x, y, 1.2, step);
        rect(H, gray(112), x, y, 1.2, step);
      }
    }
  };
  // A pointed (or four-centred) arch path, sitting on spring line ys.
  const archPath = (C, x, ys, w, rise, yb) => {
    C.beginPath();
    C.moveTo(x, yb);
    C.lineTo(x, ys);
    C.quadraticCurveTo(x, ys - rise * 0.9, x + w / 2, ys - rise);
    C.quadraticCurveTo(x + w, ys - rise * 0.9, x + w, ys);
    C.lineTo(x + w, yb);
    C.closePath();
  };
  // Window opening: moulded surround, glass, mullions, transom, cusping.
  // lights: number of lights; tudor: flatter head.
  // tr: tracery albedo (DC42: lighter on the Abbey-only row).
  const windowAt = (x, y, w, h, lights, rise, transom = true, tr = "#d9cfba") => {
    const ys = y + rise;
    // Surround: three receding orders. Request 26 (second pass): the orders
    // step darker inwards in the albedo too, ending in a shadowed reveal, so
    // an unlit window reads as a deep black recess and not a flat patch.
    for (let o = 3; o >= 1; o--) {
      archPath(H, x - o * 2.4, ys, w + o * 4.8, rise + o * 1.6, y + h + o * 1.2);
      H.fillStyle = gray(150 - o * 14);
      H.fill();
      archPath(A, x - o * 2.4, ys, w + o * 4.8, rise + o * 1.6, y + h + o * 1.2);
      A.fillStyle = o === 3 ? "rgba(246,238,220,0.5)" : `rgba(96,82,62,${0.5 - o * 0.12})`;
      A.fill();
    }
    archPath(A, x - 1.8, ys, w + 3.6, rise + 1.2, y + h + 1);
    A.fillStyle = "rgba(38,32,26,0.75)";
    A.fill();
    // Glass.
    archPath(A, x, ys, w, rise, y + h);
    A.fillStyle = "#283039";
    A.fill();
    archPath(H, x, ys, w, rise, y + h);
    H.fillStyle = gray(52);
    H.fill();
    archPath(E, x, ys, w, rise, y + h);
    E.fillStyle = "#fff";
    E.fill();
    // Leaded quarries: faint diagonal lattice on albedo, dark breaks on emission.
    A.strokeStyle = "rgba(160,170,180,0.12)";
    E.strokeStyle = "rgba(0,0,0,0.35)";
    for (const C of [A, E]) {
      C.save();
      archPath(C, x, ys, w, rise, y + h);
      C.clip();
      C.lineWidth = 0.6;
      for (let d = -h; d < w + h; d += 5) {
        C.beginPath();
        C.moveTo(x + d, y);
        C.lineTo(x + d + h, y + h);
        C.moveTo(x + d, y + h);
        C.lineTo(x + d + h, y);
        C.stroke();
      }
      C.restore();
    }
    // Mullions and transom in stone.
    const mw = 3;
    const stone = (C, style) => {
      C.fillStyle = style;
      for (let i = 1; i < lights; i++) C.fillRect(x + (w * i) / lights - mw / 2, ys - rise * 0.55, mw, h - rise * 0.45 + rise);
      if (transom) C.fillRect(x, y + h * 0.56, w, mw);
    };
    stone(A, tr);
    stone(H, gray(178));
    stone(E, "#000");
    // Cusped heads under the transom and the arch: small trefoil bumps.
    const cusp = (C, style) => {
      C.fillStyle = style;
      for (let i = 0; i < lights; i++) {
        const lx = x + (w * i) / lights,
          lw = w / lights;
        for (const yy of transom ? [ys + 2, y + h * 0.56 + 3] : [ys + 2]) {
          C.beginPath();
          C.arc(lx + lw * 0.25, yy, lw * 0.18, 0, TAU);
          C.arc(lx + lw * 0.75, yy, lw * 0.18, 0, TAU);
          C.fill();
        }
      }
    };
    cusp(A, tr);
    cusp(H, gray(170));
    cusp(E, "#000");
    // Sill.
    rect(A, "#cfc4ad", x - 6, y + h, w + 12, 4);
    rect(H, gray(200), x - 6, y + h, w + 12, 3);
    rect(H, gray(70), x - 6, y + h + 3, w + 12, 2);
  };
  // Blind cusped panel (Perpendicular panelling).
  // Request 26 (second pass): the recess is painted into the albedo as well
  // as the normal map (normals vanish at play distance): a pale moulded
  // frame, a dark interior shaded deepest under the arched head and along
  // the left jamb, a lit right jamb and sill. shade 0..1 sets how deep.
  const panel = (x, y, w, h, depth = 96, shade = 0.42) => {
    archPath(H, x, y + w * 0.6, w, w * 0.6, y + h);
    H.fillStyle = gray(depth);
    H.fill();
    archPath(A, x - 3, y + w * 0.6, w + 6, w * 0.6 + 2.4, y + h + 2);
    A.fillStyle = `rgba(248,240,222,${0.3 + shade * 0.35})`;
    A.fill();
    A.save();
    archPath(A, x, y + w * 0.6, w, w * 0.6, y + h);
    A.clip();
    const g = A.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, `rgba(34,28,22,${0.25 + shade * 0.7})`);
    g.addColorStop(0.35, `rgba(52,44,34,${0.1 + shade * 0.55})`);
    g.addColorStop(1, `rgba(70,60,46,${shade * 0.45})`);
    A.fillStyle = g;
    A.fillRect(x, y, w, h);
    const j = Math.max(2, w * 0.12);
    A.fillStyle = `rgba(28,22,18,${shade * 0.45})`;
    A.fillRect(x, y, j, h);
    A.fillStyle = `rgba(240,228,204,${shade * 0.35})`;
    A.fillRect(x + w - j * 0.6, y + w * 0.6, j * 0.6, h);
    A.restore();
    rect(A, `rgba(250,244,228,${0.25 + shade * 0.4})`, x - 2, y + h - 1, w + 4, 3);
    // Cusps.
    H.fillStyle = gray(150);
    H.beginPath();
    H.arc(x + w * 0.5, y + w * 0.62, w * 0.16, 0, TAU);
    H.fill();
    A.fillStyle = `rgba(236,226,204,${0.2 + shade * 0.5})`;
    A.beginPath();
    A.arc(x + w * 0.5, y + w * 0.62, w * 0.16, 0, TAU);
    A.fill();
    // Frame.
    H.strokeStyle = gray(176);
    H.lineWidth = 1.6;
    H.strokeRect(x - 1, y - 1, w + 2, h + 2);
  };
  // Shadow cast across the bay edge by a buttress or attached shaft.
  const edgeShadow = (a = 0.4) => {
    const g = A.createLinearGradient(0, 0, 256, 0);
    g.addColorStop(0, `rgba(44,36,28,${a})`);
    g.addColorStop(0.07, "rgba(44,36,28,0)");
    g.addColorStop(0.95, "rgba(44,36,28,0)");
    g.addColorStop(1, `rgba(44,36,28,${a * 0.6})`);
    A.fillStyle = g;
    A.fillRect(0, 0, 256, 256);
  };
  const shield = (cx, cy, s) => {
    for (const [C, style] of [
      [H, gray(205)],
      [A, "rgba(255,248,232,0.35)"],
    ]) {
      C.beginPath();
      C.moveTo(cx - s, cy - s);
      C.lineTo(cx + s, cy - s);
      C.lineTo(cx + s, cy);
      C.quadraticCurveTo(cx + s, cy + s * 0.9, cx, cy + s * 1.35);
      C.quadraticCurveTo(cx - s, cy + s * 0.9, cx - s, cy);
      C.closePath();
      C.fillStyle = style;
      C.fill();
    }
    // Quartering lines (the royal arms are quartered).
    rect(H, gray(160), cx - 0.6, cy - s, 1.2, s * 2.2);
    rect(H, gray(160), cx - s, cy - 0.2, s * 2, 1.2);
  };
  const quatrefoil = (cx, cy, r) => {
    for (const [C, style] of [
      [H, gray(84)],
      [A, "rgba(90,78,60,0.25)"],
    ]) {
      C.fillStyle = style;
      C.beginPath();
      for (let i = 0; i < 4; i++) C.arc(cx + Math.cos((i * TAU) / 4) * r * 0.5, cy + Math.sin((i * TAU) / 4) * r * 0.5, r * 0.5, 0, TAU);
      C.fill();
    }
  };
  // Buttress shading at the cell edges (the bay boundary), so walls read as
  // bays even where no buttress is modelled.
  const bayEdges = () => {
    const g = H.createLinearGradient(0, 0, 256, 0);
    g.addColorStop(0, gray(150));
    g.addColorStop(0.06, gray(128));
    g.addColorStop(0.94, gray(128));
    g.addColorStop(1, gray(150));
    H.fillStyle = g;
    H.globalCompositeOperation = "lighten";
    H.fillRect(0, 0, 256, 256);
    H.globalCompositeOperation = "source-over";
  };

  each(() => {
    courses(0, 256);
    bayEdges();
    // Moulded base course along the bottom.
    rect(H, gray(190), 0, 220, 256, 6);
    rect(H, gray(160), 0, 226, 256, 30);
    rect(A, "rgba(150,135,110,0.25)", 0, 226, 256, 30);
    // Request 26 (second pass): lit weathering of the base course over a
    // shadow line, and a weathered (darker, greyer) plinth below.
    rect(A, "rgba(252,246,230,0.45)", 0, 220, 256, 5);
    rect(A, "rgba(40,34,28,0.55)", 0, 225, 256, 3);
    rect(A, "rgba(92,86,78,0.3)", 0, 228, 256, 28);
    windowAt(64, 60, 128, 140, 3, 22, false);
    panel(18, 50, 30, 160);
    panel(208, 50, 30, 160);
  })(ROW.PLINTH);
  each(() => {
    courses(0, 256);
    bayEdges();
    windowAt(70, 18, 116, 168, 2, 36, true);
    panel(16, 18, 34, 168);
    panel(206, 18, 34, 168);
    // Carved panel band under the sill: shield between traceried panels.
    rect(H, gray(170), 0, 204, 256, 4);
    for (let i = 0; i < 6; i++) if (i !== 2 && i !== 3) panel(8 + i * 41, 212, 34, 38, 104);
    shield(128, 222, 14);
    rect(H, gray(190), 0, 252, 256, 4);
  })(ROW.MAIN);
  each(() => {
    courses(0, 256);
    bayEdges();
    for (let i = 0; i < 7; i++) panel(6 + i * 35.5, 10, 28, 64, 104);
    rect(H, gray(185), 0, 80, 256, 5);
    windowAt(78, 98, 100, 132, 2, 28, true);
    panel(20, 98, 30, 132);
    panel(206, 98, 30, 132);
  })(ROW.UPPER);
  each(() => {
    bayEdges();
    rect(H, gray(200), 0, 226, 256, 10); // string course
    rect(H, gray(80), 0, 236, 256, 4);
    // Request 26 (second pass): lit string course over a dark drip shadow,
    // and the cresting cut out against shadowed gaps, so the roof edge reads.
    rect(A, "rgba(250,244,228,0.45)", 0, 226, 256, 10);
    rect(A, "rgba(40,32,24,0.6)", 0, 236, 256, 5);
    for (let i = 0; i < 4; i++) {
      panel(10 + i * 62, 70, 52, 140, 100, 0.5);
      quatrefoil(36 + i * 62, 100, 26);
    }
    // Cresting line on top.
    rect(A, "rgba(46,38,30,0.45)", 0, 4, 256, 20);
    for (let x = 0; x < 256; x += 16) {
      rect(H, gray(190), x + 4, 6, 8, 18);
      rect(A, "rgba(255,248,230,0.7)", x + 4, 6, 8, 18);
    }
    rect(H, gray(196), 0, 24, 256, 8);
    rect(A, "rgba(252,246,230,0.5)", 0, 24, 256, 5);
    rect(A, "rgba(40,32,24,0.45)", 0, 29, 256, 4);
  })(ROW.PARAPET);
  each(() => {
    courses(0, 256, 40);
    bayEdges();
    edgeShadow(0.5);
    // Request 26 (second pass): the Elizabeth Tower's blind lancets, deep
    // and dark with a pale central mullion carrying a Y of tracery, so each
    // pair reads as two arched lights in a frame and not a gold band.
    panel(18, 14, 96, 228, 92, 0.85);
    panel(142, 14, 96, 228, 92, 0.85);
    for (const mx of [66, 190]) {
      rect(H, gray(170), mx - 3, 14, 6, 228);
      rect(A, "rgba(250,242,224,0.82)", mx - 3, 70, 6, 172);
      rect(A, "rgba(40,32,26,0.5)", mx + 3, 70, 2, 172);
      A.strokeStyle = "rgba(250,242,224,0.75)";
      A.lineWidth = 4;
      for (const s of [-1, 1]) {
        A.beginPath();
        A.moveTo(mx, 72);
        A.quadraticCurveTo(mx + s * 20, 52, mx + s * 44, 66);
        A.stroke();
      }
    }
    // Lit sill band under the pair.
    rect(A, "rgba(252,246,230,0.55)", 0, 242, 256, 4);
    rect(A, "rgba(40,32,24,0.5)", 0, 246, 256, 3);
  })(ROW.BLIND);
  each(() => {
    courses(0, 256, 40);
    bayEdges();
    edgeShadow(0.5);
    panel(14, 14, 60, 228, 92, 0.8);
    panel(182, 14, 60, 228, 92, 0.8);
    windowAt(104, 30, 48, 190, 1, 26, true);
  })(ROW.SLIT);
  each(() => {
    bayEdges();
    // Louvred lancet: dark void with sloping boards.
    const x = 50,
      y = 20,
      w = 156,
      h = 214;
    archPath(H, x - 8, y + 50, w + 16, 58, y + h + 6);
    H.fillStyle = gray(160);
    H.fill();
    archPath(A, x, y + 46, w, 46, y + h);
    A.fillStyle = "#1c1f22";
    A.fill();
    archPath(H, x, y + 46, w, 46, y + h);
    H.fillStyle = gray(30);
    H.fill();
    for (let yy = y + 50; yy < y + h; yy += 12) {
      rect(A, "#3a3c3e", x, yy, w, 3);
      rect(H, gray(80), x, yy, w, 3);
    }
    rect(A, "#d6cbb4", x + w / 2 - 3, y + 30, 6, h - 30);
    rect(H, gray(170), x + w / 2 - 3, y + 30, 6, h - 30);
  })(ROW.BELFRY);
  each(() => {
    courses(0, 256, 28);
    bayEdges();
    // Geometric two-light window with a cusped circle in the head.
    const x = 60,
      y = 24,
      w = 136,
      h = 200,
      rise = 70;
    // DC42: pale, slimmer bar tracery so it reads against the dark glass.
    windowAt(x, y, w, h, 2, rise, false, "#ece5d4");
    for (const [C, style] of [
      [A, "#ece5d4"],
      [H, gray(182)],
      [E, "#000"],
    ]) {
      C.strokeStyle = style;
      C.lineWidth = 4;
      C.beginPath();
      C.arc(x + w / 2, y + rise * 0.62, 24, 0, TAU);
      C.stroke();
      for (const s of [-1, 1]) {
        C.beginPath();
        C.moveTo(x + w / 2 + s * 4, y + rise + 30);
        C.quadraticCurveTo(x + w / 2 + s * w * 0.25, y + rise * 0.55, x + w / 2 + s * w * 0.48, y + rise + 4);
        C.stroke();
      }
    }
  })(ROW.ABBEY);
  each(() => {
    courses(0, 256, 28);
    bayEdges();
    windowAt(40, 30, 76, 200, 1, 50, false);
    windowAt(140, 30, 76, 200, 1, 50, false);
    for (const [C, style] of [
      [H, gray(84)],
      [A, "rgba(90,78,60,0.3)"],
    ]) {
      C.fillStyle = style;
      C.beginPath();
      C.arc(128, 26, 14, 0, TAU);
      C.fill();
    }
  })(ROW.CLERE);
  each(() => {
    courses(0, 256);
  })(ROW.ASHLAR);
  each(() => {
    courses(0, 256, 24);
    bayEdges();
    // Dense Perpendicular grid of panels round a four-light window.
    windowAt(56, 30, 144, 180, 4, 22, true);
    for (let i = 0; i < 2; i++) {
      panel(8, 30 + i * 92, 32, 84, 100);
      panel(216, 30 + i * 92, 32, 84, 100);
    }
    for (let i = 0; i < 6; i++) panel(8 + i * 41, 224, 34, 28, 104);
  })(ROW.TUDOR);

  return { albedo: a, normal: normalsFrom(hgt, 2.4 * k), emissive: e };
}

// Cast-iron roof plates: small overlapping plates with raised seams.
function paintRoof(size) {
  const a = canvas(size, size),
    h = canvas(size, size);
  const A = a.getContext("2d"),
    H = h.getContext("2d");
  const rand = rng(7);
  A.fillStyle = "#8d949a";
  A.fillRect(0, 0, size, size);
  H.fillStyle = "#808080";
  H.fillRect(0, 0, size, size);
  const n = 8,
    s = size / n;
  for (let r = 0; r < n; r++)
    for (let c = 0; c <= n; c++) {
      const x = c * s - (r % 2 ? s / 2 : 0),
        y = r * s;
      const v = 125 + rand() * 30;
      A.fillStyle = `rgb(${v},${v + 6},${v + 12})`;
      A.fillRect(x + 1, y + 1, s - 2, s - 2);
      const g = H.createLinearGradient(0, y, 0, y + s);
      g.addColorStop(0, "#9a9a9a");
      g.addColorStop(0.85, "#707070");
      g.addColorStop(1, "#404040");
      H.fillStyle = g;
      H.fillRect(x + 1, y + 1, s - 2, s - 2);
    }
  const t = texture(a, true);
  t.wrapT = T.RepeatWrapping;
  const nt = texture(normalsFrom(h, 3), false);
  nt.wrapT = T.RepeatWrapping;
  return { map: t, normalMap: nt };
}

// Ornament atlas: clock dial and frame, inscription, shield band, lantern,
// rose window, great window, flag. Emission in a second canvas.
const ORN = {
  dial: [0, 0, 0.5, 0.5],
  inscription: [0, 0.5, 0.5, 0.578],
  shields: [0, 0.578, 0.5, 0.656],
  glow: [0.02, 0.68, 0.1, 0.76],
  blue: [0.15, 0.68, 0.23, 0.76],
  rose: [0.5, 0, 1, 0.5],
  great: [0.5, 0.5, 0.75, 1],
  flag: [0.75, 0.5, 1, 0.625],
  abbeyDial: [0.75, 0.655, 1, 0.905], // DC42: the Abbey's blue and gold clock
};
function paintOrnament(size) {
  const a = canvas(size, size),
    e = canvas(size, size);
  const A = a.getContext("2d"),
    E = e.getContext("2d");
  const k = size / 1024;
  for (const C of [A, E]) C.scale(k, k);
  A.fillStyle = "#1f355f";
  A.fillRect(0, 0, 1024, 1024);
  E.fillStyle = "#000";
  E.fillRect(0, 0, 1024, 1024);
  const GOLD = "#d8b25a",
    BLUE = "#1f355f", // Prussian blue, the 2017-2022 colour scheme
    IRON = "#24365a";
  // --- Dial: a gilded square frame with traceried spandrels round the
  // opal-glass dial in an iron frame; Roman numerals; minute ring.
  {
    const cx = 256,
      cy = 256;
    // Request 26: the surround reads as gilt tracery on Prussian blue (UK
    // Parliament east-dial photos), not a dark square: a broad gilded frame
    // with ball flowers, and pierced gilt foils filling each spandrel.
    A.fillStyle = BLUE;
    A.fillRect(0, 0, 512, 512);
    A.fillStyle = GOLD;
    A.fillRect(0, 0, 512, 20);
    A.fillRect(0, 492, 512, 20);
    A.fillRect(0, 0, 20, 512);
    A.fillRect(492, 0, 20, 512);
    A.fillStyle = BLUE;
    for (let t = 34; t < 480; t += 26)
      for (const [x, y] of [
        [t, 10],
        [t, 502],
        [10, t],
        [502, t],
      ]) {
        A.beginPath();
        A.arc(x, y, 4, 0, TAU);
        A.fill();
      }
    A.strokeStyle = GOLD;
    A.lineWidth = 4;
    A.strokeRect(32, 32, 448, 448);
    for (const [sx, sy] of [
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ]) {
      const ox = cx + sx * 196,
        oy = cy + sy * 196;
      // Quatrefoil boss, pierced blue at its heart.
      A.fillStyle = GOLD;
      A.beginPath();
      for (let i = 0; i < 4; i++) A.arc(ox + Math.cos((i * TAU) / 4 + TAU / 8) * 17, oy + Math.sin((i * TAU) / 4 + TAU / 8) * 17, 17, 0, TAU);
      A.fill();
      A.fillStyle = BLUE;
      A.beginPath();
      A.arc(ox, oy, 9, 0, TAU);
      A.fill();
      A.fillStyle = GOLD;
      A.beginPath();
      A.arc(ox, oy, 4, 0, TAU);
      A.fill();
      // Two mouchettes curling along the ring to the frame.
      A.strokeStyle = GOLD;
      A.lineWidth = 7;
      for (const swap of [0, 1]) {
        const ax = swap ? sx * 236 : sx * 120,
          ay = swap ? sy * 120 : sy * 236;
        A.beginPath();
        A.moveTo(cx + ax, cy + ay);
        A.quadraticCurveTo(cx + sx * 222, cy + sy * 222, ox, oy);
        A.stroke();
      }
      A.lineWidth = 3;
      A.beginPath();
      A.arc(ox, oy, 40, 0, TAU);
      A.stroke();
    }
    // Gilded outer ring with cusping round the glass.
    A.fillStyle = GOLD;
    A.beginPath();
    A.arc(cx, cy, 240, 0, TAU);
    A.fill();
    A.fillStyle = BLUE;
    A.beginPath();
    A.arc(cx, cy, 230, 0, TAU);
    A.fill();
    A.fillStyle = GOLD;
    for (let i = 0; i < 48; i++) {
      const t = (i / 48) * TAU;
      A.beginPath();
      A.arc(cx + Math.sin(t) * 226, cy - Math.cos(t) * 226, 5, 0, TAU);
      A.fill();
    }
    // Opal glass: lit softly, so the dial no longer blooms past its frame.
    A.fillStyle = "#e8dfc8";
    A.beginPath();
    A.arc(cx, cy, 220, 0, TAU);
    A.fill();
    E.fillStyle = "#8c7a58";
    E.beginPath();
    E.arc(cx, cy, 220, 0, TAU);
    E.fill();
    // Iron tracery over the glass: rings and radial bars, small panes.
    for (const C of [A, E]) {
      C.strokeStyle = C === A ? IRON : "#000";
      C.lineWidth = 4;
      for (const r of [218, 176, 150, 62, 22]) {
        C.beginPath();
        C.arc(cx, cy, r, 0, TAU);
        C.stroke();
      }
      C.lineWidth = 2;
      for (let i = 0; i < 60; i++) {
        const t = (i / 60) * TAU,
          r0 = i % 5 ? 204 : 186;
        C.beginPath();
        C.moveTo(cx + Math.sin(t) * r0, cy - Math.cos(t) * r0);
        C.lineTo(cx + Math.sin(t) * 216, cy - Math.cos(t) * 216);
        C.stroke();
      }
      C.lineWidth = 3;
      for (let i = 0; i < 24; i++) {
        const t = (i / 24) * TAU;
        C.beginPath();
        C.moveTo(cx + Math.sin(t) * 24, cy - Math.cos(t) * 24);
        C.lineTo(cx + Math.sin(t) * 150, cy - Math.cos(t) * 150);
        C.stroke();
      }
      // Star of cusped arcs between the inner rings.
      C.lineWidth = 2.5;
      for (let i = 0; i < 12; i++) {
        const t = (i / 12) * TAU;
        C.beginPath();
        C.arc(cx + Math.sin(t) * 106, cy - Math.cos(t) * 106, 44, 0, TAU);
        C.stroke();
      }
      // Roman numerals, upright towards the centre.
      C.fillStyle = C === A ? IRON : "#000";
      C.font = "bold 30px Georgia, 'Times New Roman', serif";
      C.textAlign = "center";
      C.textBaseline = "middle";
      const numerals = ["XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
      numerals.forEach((n, i) => {
        const t = (i / 12) * TAU;
        C.save();
        C.translate(cx + Math.sin(t) * 163, cy - Math.cos(t) * 163);
        C.rotate(t);
        C.fillText(n, 0, 0);
        C.restore();
      });
    }
    // Gilded central boss.
    A.fillStyle = GOLD;
    A.beginPath();
    A.arc(cx, cy, 14, 0, TAU);
    A.fill();
  }
  // --- Inscription under the dial (Latin, as cut in 1859).
  {
    const [u0, v0, u1, v1] = ORN.inscription.map((x) => x * 1024);
    A.fillStyle = BLUE;
    A.fillRect(u0, v0, u1 - u0, v1 - v0);
    A.strokeStyle = GOLD;
    A.lineWidth = 3;
    A.strokeRect(u0 + 4, v0 + 4, u1 - u0 - 8, v1 - v0 - 8);
    A.fillStyle = GOLD;
    A.font = "bold 19px Georgia, 'Times New Roman', serif";
    A.textAlign = "center";
    A.textBaseline = "middle";
    A.fillText("DOMINE SALVAM FAC REGINAM", (u0 + u1) / 2, v0 + 26);
    A.fillText("NOSTRAM VICTORIAM PRIMAM", (u0 + u1) / 2, v0 + 56);
  }
  // --- Band of shields above the dial.
  {
    const [u0, v0, u1, v1] = ORN.shields.map((x) => x * 1024);
    A.fillStyle = BLUE;
    A.fillRect(u0, v0, u1 - u0, v1 - v0);
    const colours = ["#b8322a", "#e8dcc0", "#2a5aa0", "#d8b25a"];
    for (let i = 0; i < 13; i++) {
      const cx = u0 + 20 + i * 39,
        cy = v0 + 26;
      A.fillStyle = GOLD;
      A.beginPath();
      A.moveTo(cx - 14, cy - 18);
      A.lineTo(cx + 14, cy - 18);
      A.lineTo(cx + 14, cy + 2);
      A.quadraticCurveTo(cx + 14, cy + 18, cx, cy + 26);
      A.quadraticCurveTo(cx - 14, cy + 18, cx - 14, cy + 2);
      A.fill();
      A.fillStyle = colours[i % 4];
      A.fillRect(cx - 10, cy - 14, 20, 18);
    }
  }
  // --- Plain glow and plain Prussian blue swatches.
  {
    const [u0, v0, u1, v1] = ORN.glow.map((x) => x * 1024);
    A.fillStyle = "#fff6e0";
    A.fillRect(u0, v0, u1 - u0, v1 - v0);
    E.fillStyle = "#fff0c8";
    E.fillRect(u0, v0, u1 - u0, v1 - v0);
  }
  // --- Rose window: twelve-fold tracery, jewel glass, faint interior light.
  {
    const cx = 768,
      cy = 256;
    A.fillStyle = "#cfc6b2";
    A.fillRect(512, 0, 512, 512);
    const jewels = ["#2c4fa0", "#a8282c", "#d6a640", "#2f7a52", "#6a3a8a", "#1f6a9a"];
    const rand = rng(12);
    for (let ring = 0; ring < 4; ring++) {
      const r0 = 30 + ring * 55,
        r1 = r0 + 52;
      const n = 12 * (ring > 1 ? 2 : 1);
      for (let i = 0; i < n; i++) {
        const t0 = (i / n) * TAU,
          t1 = ((i + 1) / n) * TAU;
        const col = jewels[Math.floor(rand() * jewels.length)];
        for (const [C, style] of [
          [A, col],
          [E, col],
        ]) {
          C.globalAlpha = C === A ? 0.7 : 0.32;
          C.fillStyle = style;
          C.beginPath();
          C.arc(cx, cy, r1 - 3, t0 + 0.02, t1 - 0.02);
          C.arc(cx, cy, r0 + 3, t1 - 0.02, t0 + 0.02, true);
          C.closePath();
          C.fill();
          C.globalAlpha = 1;
        }
      }
    }
    for (const C of [A, E]) {
      C.fillStyle = C === A ? "#d8ceb6" : "#000";
      C.strokeStyle = C.fillStyle;
      C.lineWidth = 7;
      for (const r of [30, 85, 140, 195, 248]) {
        C.beginPath();
        C.arc(cx, cy, r, 0, TAU);
        C.stroke();
      }
      C.lineWidth = 5;
      for (let i = 0; i < 24; i++) {
        const t = (i / 24) * TAU;
        C.beginPath();
        C.moveTo(cx + Math.cos(t) * (i % 2 ? 140 : 30), cy + Math.sin(t) * (i % 2 ? 140 : 30));
        C.lineTo(cx + Math.cos(t) * 248, cy + Math.sin(t) * 248);
        C.stroke();
      }
      C.lineWidth = 4;
      for (let i = 0; i < 12; i++) {
        const t = ((i + 0.5) / 12) * TAU;
        C.beginPath();
        C.arc(cx + Math.cos(t) * 112, cy + Math.sin(t) * 112, 26, 0, TAU);
        C.stroke();
      }
      C.beginPath();
      C.arc(cx, cy, 20, 0, TAU);
      C.fill();
    }
    // Outside the circle is wall.
    A.save();
    A.beginPath();
    A.rect(512, 0, 512, 512);
    A.arc(cx, cy, 252, 0, TAU, true);
    A.clip();
    A.clearRect(512, 0, 512, 512);
    A.restore();
    E.save();
    E.beginPath();
    E.rect(512, 0, 512, 512);
    E.arc(cx, cy, 250, 0, TAU, true);
    E.clip();
    E.fillStyle = "#000";
    E.fillRect(512, 0, 512, 512);
    E.restore();
  }
  // --- Great Perpendicular window (Westminster Hall, St Stephen's Porch,
  // Abbey west window): pointed head, many lights, transoms, panel tracery.
  {
    const x0 = 512,
      y0 = 512,
      w = 256,
      h = 512;
    A.clearRect(x0, y0, w, h);
    const path = (C, inset) => {
      C.beginPath();
      C.moveTo(x0 + 16 + inset, y0 + h - 8);
      C.lineTo(x0 + 16 + inset, y0 + 170);
      C.quadraticCurveTo(x0 + 16 + inset, y0 + 40 + inset, x0 + w / 2, y0 + 14 + inset);
      C.quadraticCurveTo(x0 + w - 16 - inset, y0 + 40 + inset, x0 + w - 16 - inset, y0 + 170);
      C.lineTo(x0 + w - 16 - inset, y0 + h - 8);
      C.closePath();
    };
    path(A, 0);
    A.fillStyle = "#b9ae96";
    A.fill();
    path(A, 8);
    A.fillStyle = "#2a3340";
    A.fill();
    // Stained glass: small panes in jewel colours, lit softly from inside.
    {
      const rand = rng(1245);
      const jewels = ["#2c4fa0", "#a8282c", "#d6a640", "#2f7a52", "#6a3a8a", "#c8b070"];
      for (const C of [A, E]) {
        C.save();
        path(C, 8);
        C.clip();
      }
      for (let y = y0; y < y0 + h; y += 10)
        for (let x = x0; x < x0 + w; x += 8) {
          const c = jewels[Math.floor(rand() * jewels.length)];
          A.globalAlpha = 0.3;
          A.fillStyle = c;
          A.fillRect(x + 0.5, y + 0.5, 7, 9);
          E.globalAlpha = 0.18 + rand() * 0.2;
          E.fillStyle = c;
          E.fillRect(x + 0.5, y + 0.5, 7, 9);
        }
      A.globalAlpha = E.globalAlpha = 1;
      A.restore();
      E.restore();
    }
    for (const C of [A, E]) {
      C.save();
      path(C, 8);
      C.clip();
      C.fillStyle = C === A ? "#cfc6b2" : "#000";
      for (let i = 1; i < 7; i++) C.fillRect(x0 + 24 + (i * (w - 48)) / 7 - 2, y0, 4, h);
      for (const ty of [250, 360, 440]) C.fillRect(x0, y0 + ty, w, 4);
      C.strokeStyle = C.fillStyle;
      C.lineWidth = 3;
      for (let i = 0; i < 7; i++) {
        const lx = x0 + 24 + (i * (w - 48)) / 7,
          lw = (w - 48) / 7;
        for (const ty of [250, 360, 440]) {
          C.beginPath();
          C.arc(lx + lw / 2, y0 + ty + 10, lw * 0.32, Math.PI, 0);
          C.stroke();
        }
      }
      // Panel tracery in the head.
      for (let i = 0; i < 9; i++) {
        C.beginPath();
        C.moveTo(x0 + w / 2, y0 + 30);
        C.lineTo(x0 + 24 + (i * (w - 48)) / 8, y0 + 250);
        C.stroke();
      }
      C.restore();
    }
  }
  // --- Union Flag on the Victoria Tower staff (flown when Parliament sits).
  {
    const [u0, v0, u1, v1] = ORN.flag.map((x) => x * 1024);
    const w = u1 - u0,
      h = v1 - v0;
    A.save();
    A.beginPath();
    A.rect(u0, v0, w, h);
    A.clip();
    A.fillStyle = "#012169";
    A.fillRect(u0, v0, w, h);
    const diag = (width, style) => {
      A.strokeStyle = style;
      A.lineWidth = width;
      A.beginPath();
      A.moveTo(u0, v0);
      A.lineTo(u1, v1);
      A.moveTo(u1, v0);
      A.lineTo(u0, v1);
      A.stroke();
    };
    diag(h * 0.2, "#fff");
    // Counterchanged red saltire: thin red strips offset in each quarter.
    A.strokeStyle = "#c8102e";
    A.lineWidth = h * 0.067;
    const o = h * 0.034;
    A.beginPath();
    A.moveTo(u0, v0 + o);
    A.lineTo(u0 + w / 2, v0 + h / 2 + o);
    A.moveTo(u1, v1 - o);
    A.lineTo(u0 + w / 2, v0 + h / 2 - o);
    A.moveTo(u1 - o * 2, v0);
    A.lineTo(u0 + w / 2 - o * 2, v0 + h / 2);
    A.moveTo(u0 + o * 2, v1);
    A.lineTo(u0 + w / 2 + o * 2, v0 + h / 2);
    A.stroke();
    A.fillStyle = "#fff";
    A.fillRect(u0 + w / 2 - h / 6, v0, h / 3, h);
    A.fillRect(u0, v0 + h / 3, w, h / 3);
    A.fillStyle = "#c8102e";
    A.fillRect(u0 + w / 2 - h / 10, v0, h / 5, h);
    A.fillRect(u0, v0 + h * 0.4, w, h / 5);
    A.restore();
  }
  // --- DC42: the clock on the west face of the Abbey's north-west tower: a
  // dark blue face, gilded ring, Roman numerals and minute marks (photo
  // Westminster_Abbey1.jpg). The hands are the shared instanced ones.
  {
    const [u0, v0, u1] = ORN.abbeyDial.map((x) => x * 1024);
    const s = u1 - u0,
      cx = u0 + s / 2,
      cy = v0 + s / 2;
    A.fillStyle = "#c9c1ad";
    A.fillRect(u0, v0, s, s);
    A.fillStyle = "#c9a24e";
    A.beginPath();
    A.arc(cx, cy, s * 0.48, 0, TAU);
    A.fill();
    A.fillStyle = "#16244a";
    A.beginPath();
    A.arc(cx, cy, s * 0.445, 0, TAU);
    A.fill();
    A.strokeStyle = "#c9a24e";
    A.lineWidth = 2;
    for (const r of [0.4, 0.3]) {
      A.beginPath();
      A.arc(cx, cy, s * r, 0, TAU);
      A.stroke();
    }
    for (let i = 0; i < 60; i++) {
      const t = (i / 60) * TAU,
        r0 = s * (i % 5 ? 0.415 : 0.395);
      A.lineWidth = i % 5 ? 1.4 : 3;
      A.beginPath();
      A.moveTo(cx + Math.sin(t) * r0, cy - Math.cos(t) * r0);
      A.lineTo(cx + Math.sin(t) * s * 0.44, cy - Math.cos(t) * s * 0.44);
      A.stroke();
    }
    A.fillStyle = "#d8b25a";
    A.font = `bold ${Math.round(s * 0.085)}px Georgia, 'Times New Roman', serif`;
    A.textAlign = "center";
    A.textBaseline = "middle";
    ["XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI"].forEach((n, i) => {
      const t = (i / 12) * TAU;
      A.save();
      A.translate(cx + Math.sin(t) * s * 0.35, cy - Math.cos(t) * s * 0.35);
      A.rotate(t);
      A.fillText(n, 0, 0);
      A.restore();
    });
    A.beginPath();
    A.arc(cx, cy, s * 0.04, 0, TAU);
    A.fill();
  }
  return { albedo: a, emissive: e };
}

// ---------------------------------------------------------------------------
// Geometry kit: everything is appended to typed buckets per region and
// merged at the end, so the whole landmark set costs a few draws.
// ---------------------------------------------------------------------------
class Bucket {
  constructor() {
    this.p = [];
    this.n = [];
    this.uv = [];
    this.c = [];
    this.i = [];
  }
  get count() {
    return this.p.length / 3;
  }
}

const REGIONS = ["north", "south", "abbey"];
const ABBEY_SHIFT = 1.5; // metres east, applied to the whole abbey region

function createKit(mobile) {
  const regions = Object.fromEntries(
    REGIONS.map((r) => [r, { facade: new Bucket(), roof: new Bucket(), metal: new Bucket(), ornament: new Bucket() }]),
  );
  let region = regions.north;
  let ink = [1, 1, 1];
  let roofInk = new T.Color(0x59626b).toArray();
  const rand = rng(1859);
  const kit = {
    mobile,
    sides: mobile ? 6 : 8,
    use(name) {
      region = regions[name];
    },
    tint(hex, jitter = 0.04) {
      const c = new T.Color(hex);
      ink = [c.r, c.g, c.b];
      kit.jitter = jitter;
    },
    jitter: 0.04,
    roofTint(hex) {
      roofInk = new T.Color(hex).toArray();
    },
    rand,
    regions,
    bucket: (name) => region[name],
  };
  const col = (bucket) => {
    const j = 1 + (rand() - 0.5) * 2 * kit.jitter;
    const c = bucket === "roof" ? roofInk : ink;
    return [c[0] * j, c[1] * j, c[2] * j];
  };
  const v3 = new T.Vector3(),
    w3 = new T.Vector3();
  // Quad a b c d counter-clockwise from the front.
  kit.quad = (bucket, a, b, c, d, uv, colour = col(bucket)) => {
    const B = region[bucket];
    const base = B.count;
    v3.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    w3.set(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    v3.cross(w3).normalize();
    for (const p of [a, b, c, d]) {
      B.p.push(p[0], p[1], p[2]);
      B.n.push(v3.x, v3.y, v3.z);
      B.c.push(...colour);
    }
    B.uv.push(...uv);
    B.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  kit.tri = (bucket, a, b, c, uv, colour = col(bucket)) => {
    const B = region[bucket];
    const base = B.count;
    v3.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    w3.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    v3.cross(w3).normalize();
    for (const p of [a, b, c]) {
      B.p.push(p[0], p[1], p[2]);
      B.n.push(v3.x, v3.y, v3.z);
      B.c.push(...colour);
    }
    B.uv.push(...uv);
    B.i.push(base, base + 1, base + 2);
  };
  // Any three.js geometry, transformed. For the facade bucket the UVs are
  // squeezed into one atlas row (default plain ashlar); for metal, u picks
  // gold (0.75) or painted iron (0.25); for ornament, uv maps into a region.
  const m4 = new T.Matrix4(),
    n3 = new T.Matrix3();
  kit.add = (bucket, geometry, matrix, { row = ROW.ASHLAR, metal, orn, colour, uScale = 1 } = {}) => {
    const B = region[bucket];
    const g = geometry;
    const pos = g.attributes.position,
      nor = g.attributes.normal,
      uv = g.attributes.uv;
    m4.copy(matrix);
    n3.getNormalMatrix(m4);
    const base = B.count;
    const [v0, v1] = rowV(row);
    const c =
      colour ??
      (bucket === "metal" ? (metal === "gold" ? [1, 0.82, 0.48] : [0.17, 0.2, 0.27]) : bucket === "ornament" ? [1, 1, 1] : col(bucket));
    for (let i = 0; i < pos.count; i++) {
      v3.fromBufferAttribute(pos, i).applyMatrix4(m4);
      B.p.push(v3.x, v3.y, v3.z);
      w3.fromBufferAttribute(nor, i).applyMatrix3(n3).normalize();
      B.n.push(w3.x, w3.y, w3.z);
      B.c.push(...c);
      const u = uv ? uv.getX(i) : 0,
        v = uv ? uv.getY(i) : 0;
      if (bucket === "facade") B.uv.push(u * uScale, v0 + v * (v1 - v0));
      else if (bucket === "metal") B.uv.push(metal === "gold" ? 0.75 : 0.25, 0.5);
      else if (bucket === "ornament") {
        const [a0, b0, a1, b1] = ORN[orn ?? "glow"];
        B.uv.push(a0 + u * (a1 - a0), 1 - (b1 - v * (b1 - b0)));
      } else B.uv.push(u * uScale, v * uScale);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) B.i.push(base + g.index.getX(i));
    else for (let i = 0; i < pos.count; i++) B.i.push(base + i);
  };
  return kit;
}

// --- Building helpers ------------------------------------------------------

// A vertical wall from (x0,z0) to (x1,z1); outward normal is (-dz, dx).
// rows: [[ROW id, height], ...] stacked upwards from y0. Bays: whole numbers.
function wall(kit, x0, z0, x1, z1, y0, rows, bay = 3.6, uOffset = 0) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(1, Math.round(len / bay));
  let y = y0;
  for (const [row, h] of rows) {
    const [v0, v1] = rowV(row);
    kit.quad("facade", [x0, y, z0], [x1, y, z1], [x1, y + h, z1], [x0, y + h, z0], [uOffset, v0, uOffset + n, v0, uOffset + n, v1, uOffset, v1]);
    y += h;
  }
  return y;
}

const rowsHeight = (rows) => rows.reduce((s, r) => s + r[1], 0);

// A rectangular block: four walls; sides listed in outward order N, E, S, W
// can be skipped with skip = "N" etc. Returns top y.
function block(kit, x0, z0, x1, z1, y0, rows, { bay = 3.6, skip = "", cap = true } = {}) {
  const off = Math.floor(kit.rand() * 7);
  if (!skip.includes("W")) wall(kit, x0, z0, x0, z1, y0, rows, bay, off);
  if (!skip.includes("S")) wall(kit, x0, z1, x1, z1, y0, rows, bay, off + 1);
  if (!skip.includes("E")) wall(kit, x1, z1, x1, z0, y0, rows, bay, off + 2);
  if (!skip.includes("N")) wall(kit, x1, z0, x0, z0, y0, rows, bay, off + 3);
  const top = y0 + rowsHeight(rows);
  if (cap) flat(kit, x0, z0, x1, z1, top);
  return top;
}

// Flat lead roof.
function flat(kit, x0, z0, x1, z1, y) {
  kit.quad("roof", [x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [x0 / 3, z1 / 3, x1 / 3, z1 / 3, x1 / 3, z0 / 3, x0 / 3, z0 / 3]);
}

// Steep pitched roof over a rectangle, ridge along "x" or "z", optionally
// hipped. Gable ends are stone.
function pitched(kit, x0, z0, x1, z1, y, rise, axis = "z", hip = 0) {
  const s = 1 / 2.2; // roof texture: one tile column per 2.2 m
  if (axis === "z") {
    const xm = (x0 + x1) / 2,
      za = z0 + hip,
      zb = z1 - hip;
    const slope = Math.hypot(rise, (x1 - x0) / 2);
    // East slope.
    kit.quad("roof", [x1, y, z1], [x1, y, z0], [xm, y + rise, za], [xm, y + rise, zb], [z1 * s, 0, z0 * s, 0, za * s, slope * s, zb * s, slope * s]);
    // West slope.
    kit.quad("roof", [x0, y, z0], [x0, y, z1], [xm, y + rise, zb], [xm, y + rise, za], [z0 * s, 0, z1 * s, 0, zb * s, slope * s, za * s, slope * s]);
    if (hip > 0) {
      const sl = Math.hypot(rise, hip);
      kit.tri("roof", [x0, y, z0], [xm, y + rise, za], [x1, y, z0], [x0 * s, 0, xm * s, sl * s, x1 * s, 0]);
      kit.tri("roof", [x1, y, z1], [xm, y + rise, zb], [x0, y, z1], [x1 * s, 0, xm * s, sl * s, x0 * s, 0]);
    } else {
      gableEnd(kit, [x1, y, z0], [x0, y, z0], [xm, y + rise, z0]);
      gableEnd(kit, [x0, y, z1], [x1, y, z1], [xm, y + rise, z1]);
    }
    ridge(kit, xm, y + rise, za, xm, y + rise, zb);
  } else {
    const zm = (z0 + z1) / 2,
      xa = x0 + hip,
      xb = x1 - hip;
    const slope = Math.hypot(rise, (z1 - z0) / 2);
    kit.quad("roof", [x0, y, z1], [x1, y, z1], [xb, y + rise, zm], [xa, y + rise, zm], [x0 * s, 0, x1 * s, 0, xb * s, slope * s, xa * s, slope * s]);
    kit.quad("roof", [x1, y, z0], [x0, y, z0], [xa, y + rise, zm], [xb, y + rise, zm], [x1 * s, 0, x0 * s, 0, xa * s, slope * s, xb * s, slope * s]);
    if (hip > 0) {
      const sl = Math.hypot(rise, hip);
      kit.tri("roof", [x0, y, z1], [xa, y + rise, zm], [x0, y, z0], [z1 * s, 0, zm * s, sl * s, z0 * s, 0]);
      kit.tri("roof", [x1, y, z0], [xb, y + rise, zm], [x1, y, z1], [z0 * s, 0, zm * s, sl * s, z1 * s, 0]);
    } else {
      gableEnd(kit, [x0, y, z0], [x0, y, z1], [x0, y + rise, zm]);
      gableEnd(kit, [x1, y, z1], [x1, y, z0], [x1, y + rise, zm]);
    }
    ridge(kit, xa, y + rise, zm, xb, y + rise, zm);
  }
}

function gableEnd(kit, a, b, apex) {
  const [v0, v1] = rowV(ROW.ASHLAR);
  kit.tri("facade", a, b, apex, [0, v0, 2, v0, 1, v1]);
}

// Iron ridge cresting with small gilded fleurons.
function ridge(kit, x0, y, z0, x1, y1, z1) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 0.5) return;
  const g = new T.BoxGeometry(len, 0.35, 0.12);
  const m = new T.Matrix4().makeRotationY(-Math.atan2(z1 - z0, x1 - x0));
  m.setPosition((x0 + x1) / 2, y + 0.17, (z0 + z1) / 2);
  kit.add("metal", g, m, { metal: "iron", colour: [0.2, 0.22, 0.26] });
  if (kit.mobile) return;
  const fl = new T.OctahedronGeometry(0.16, 0);
  const n = Math.floor(len / 2.4);
  for (let i = 1; i < n; i++) {
    const t = i / n;
    kit.add("metal", fl, new T.Matrix4().makeTranslation(x0 + (x1 - x0) * t, y + 0.5, z0 + (z1 - z0) * t), { metal: "gold", colour: [1, 0.86, 0.55] });
  }
}

// Regular polygon points (CCW in the x-east z-south frame as seen from above,
// i.e. walls built in this order face outward).
function ring(cx, cz, r, n, phase = 0) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = phase - (i / n) * TAU;
    pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
  }
  return pts;
}

// Prism walls around a polygon (outward), stacked rows, bays per face.
function prism(kit, pts, y0, rows, baysPerFace = 1) {
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i],
      [x1, z1] = pts[(i + 1) % pts.length];
    const len = Math.hypot(x1 - x0, z1 - z0);
    wall(kit, x0, z0, x1, z1, y0, rows, len / baysPerFace, i);
  }
  return y0 + rowsHeight(rows);
}

// Pyramid or spire over a polygon, to the apex height; bucket roof or facade.
function spire(kit, pts, y0, apexY, bucket = "roof", top = null) {
  let cx = 0,
    cz = 0;
  for (const [x, z] of pts) {
    cx += x / pts.length;
    cz += z / pts.length;
  }
  const [tx, tz] = top ?? [cx, cz];
  const [v0, v1] = rowV(ROW.ASHLAR);
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i],
      [x1, z1] = pts[(i + 1) % pts.length];
    const len = Math.hypot(x1 - x0, z1 - z0),
      sl = Math.hypot(apexY - y0, Math.hypot((x0 + x1) / 2 - tx, (z0 + z1) / 2 - tz));
    if (bucket === "roof") kit.tri("roof", [x0, y0, z0], [x1, y0, z1], [tx, apexY, tz], [0, 0, len / 2.2, 0, len / 4.4, sl / 2.2]);
    else kit.tri("facade", [x0, y0, z0], [x1, y0, z1], [tx, apexY, tz], [0, v0, 1, v0, 0.5, v1]);
  }
}

// Stone pinnacle: shaft, gabletted cap, crocketed spirelet, gilded finial on
// the larger ones.
function pinnacle(kit, x, z, y, r, h, gold = false) {
  const n = kit.sides;
  const shaft = ring(x, z, r, n, Math.PI / n);
  prism(kit, shaft, y, [[ROW.ASHLAR, h * 0.45]]);
  const capPts = ring(x, z, r * 1.25, n, Math.PI / n);
  prism(kit, capPts, y + h * 0.45, [[ROW.ASHLAR, h * 0.06]]);
  spire(kit, capPts, y + h * 0.51, y + h, "facade");
  if (!kit.mobile && r > 0.3) {
    // Crockets: little knobs up the arrises.
    const kn = new T.TetrahedronGeometry(r * 0.32, 0);
    for (let i = 0; i < n; i += 2)
      for (const t of [0.3, 0.6]) {
        const [px, pz] = capPts[i];
        kit.add("facade", kn, new T.Matrix4().makeTranslation(px + (x - px) * t, y + h * (0.51 + 0.49 * t), pz + (z - pz) * t));
      }
  }
  if (gold) kit.add("metal", new T.OctahedronGeometry(r * 0.5, 0), new T.Matrix4().makeScale(1, 2, 1).setPosition(x, y + h + r * 0.6, z), { metal: "gold", colour: [1, 0.86, 0.55] });
}

// Octagonal turret with a cast-iron ogee/pyramid cap and gilded vane.
function turret(kit, x, z, r, y0, h, capH, rows = null) {
  const pts = ring(x, z, r, 8, Math.PI / 8);
  const per = h / Math.max(1, Math.round(h / 5));
  const stack = rows ?? Array.from({ length: Math.max(1, Math.round(h / 5)) }, (_, i) => [i === 0 ? ROW.BLIND : ROW.SLIT, per]);
  const top = prism(kit, pts, y0, stack);
  // Parapet band.
  const pp = ring(x, z, r * 1.08, 8, Math.PI / 8);
  prism(kit, pp, top, [[ROW.PARAPET, 1.4]]);
  for (const [px, pz] of pp) pinnacle(kit, px, pz, top + 1.4, r * 0.11, 2.6);
  spire(kit, ring(x, z, r * 0.96, 8, Math.PI / 8), top + 1.4, top + 1.4 + capH, "roof");
  vane(kit, x, z, top + 1.4 + capH);
  return top;
}

function vane(kit, x, z, yTop) {
  kit.add("metal", new T.CylinderGeometry(0.05, 0.05, 2.2, 4), new T.Matrix4().makeTranslation(x, yTop + 1.1, z), { metal: "gold" });
  kit.add("metal", new T.SphereGeometry(0.22, 6, 4), new T.Matrix4().makeTranslation(x, yTop + 0.7, z), { metal: "gold" });
  kit.add("metal", new T.BoxGeometry(0.9, 0.35, 0.03), new T.Matrix4().makeTranslation(x + 0.3, yTop + 1.9, z), { metal: "gold" });
}

// Hexagonal buttress against a wall facing direction (nx, nz), from y0 to
// y1, with a pinnacle rising past the parapet.
function buttress(kit, x, z, nx, nz, y0, y1, pin = 3.2, r = 0.42) {
  const cx = x + nx * r * 0.55,
    cz = z + nz * r * 0.55;
  const pts = ring(cx, cz, r, 6, Math.atan2(nz, nx));
  const h = y1 - y0;
  const per = h / Math.max(1, Math.round(h / 4));
  prism(kit, pts, y0, Array.from({ length: Math.max(1, Math.round(h / 4)) }, () => [ROW.ASHLAR, per]));
  if (pin > 0) pinnacle(kit, cx, cz, y1, r * 0.8, pin, pin > 3);
}

// String course: thin projecting band along a wall.
function string(kit, x0, z0, x1, z1, y, out = 0.18, h = 0.28) {
  const nx = -(z1 - z0),
    nz = x1 - x0,
    l = Math.hypot(nx, nz);
  const ox = (nx / l) * out,
    oz = (nz / l) * out;
  const [v0, v1] = rowV(ROW.ASHLAR);
  const len = Math.hypot(x1 - x0, z1 - z0) / 4;
  kit.quad("facade", [x0 + ox, y, z0 + oz], [x1 + ox, y, z1 + oz], [x1 + ox, y + h, z1 + oz], [x0 + ox, y + h, z0 + oz], [0, v0, len, v0, len, v0 + 0.1 * (v1 - v0), 0, v0 + 0.1 * (v1 - v0)]);
  kit.quad("facade", [x0 + ox, y + h, z0 + oz], [x1 + ox, y + h, z1 + oz], [x1, y + h, z1], [x0, y + h, z0], [0, v0, len, v0, len, v0 + 0.05 * (v1 - v0), 0, v0 + 0.05 * (v1 - v0)]);
}

// Ornament plane: a rectangle facing (nx, nz) centred at (x, y, z).
function plaque(kit, orn, x, y, z, nx, nz, w, h, out = 0.02) {
  const g = new T.PlaneGeometry(w, h);
  const m = new T.Matrix4().makeRotationY(Math.atan2(nx, nz));
  m.setPosition(x + nx * out, y, z + nz * out);
  kit.add("ornament", g, m, { orn, colour: [1, 1, 1] });
}

// Pointed arch panel (door or recess), facing (nx, nz); bucket metal (dark).
function archPanel(kit, x, y, z, nx, nz, w, h, colour = [0.12, 0.11, 0.1]) {
  const s = new T.Shape();
  const r = h - w * 0.75;
  s.moveTo(-w / 2, 0);
  s.lineTo(-w / 2, r);
  s.quadraticCurveTo(-w / 2, h - w * 0.15, 0, h);
  s.quadraticCurveTo(w / 2, h - w * 0.15, w / 2, r);
  s.lineTo(w / 2, 0);
  s.closePath();
  const g = new T.ShapeGeometry(s, 3);
  const m = new T.Matrix4().makeRotationY(Math.atan2(nx, nz));
  m.setPosition(x + nx * 0.03, y, z + nz * 0.03);
  kit.add("metal", g, m, { metal: "iron", colour });
}

// ---------------------------------------------------------------------------
// Buildings
// ---------------------------------------------------------------------------
const ANSTON = 0xd1bd93; // sand-coloured Anston limestone, cleaned
const ANSTON_OLD = 0xbca983; // weathered inner ranges
const ABBEY_STONE = 0xc2bcac; // Portland and Reigate stone, greyer

// River-front storey stack: terrace storey, principal floor, upper floor,
// parapet. 16.1 m to the cresting.
const FRONT = [
  [ROW.PLINTH, 4.5],
  [ROW.MAIN, 5.5],
  [ROW.UPPER, 4.5],
  [ROW.PARAPET, 1.6],
];
const FRONT_TALL = [
  [ROW.PLINTH, 4.5],
  [ROW.MAIN, 5.5],
  [ROW.UPPER, 4.5],
  [ROW.UPPER, 4.2],
  [ROW.PARAPET, 1.6],
];
const INNER = [
  [ROW.ASHLAR, 4],
  [ROW.MAIN, 5],
  [ROW.UPPER, 4.2],
  [ROW.PARAPET, 1.4],
];

function elizabethTower(kit) {
  kit.use("north");
  kit.tint(0xd6c093, 0.03);
  const cx = 27.2,
    cz = 75.8,
    s = 4.2; // half width: 8.4 m square (12.2 m real, scaled 0.69)
  // Plinth and shaft: blind panelling with narrow lights, corner shafts.
  block(kit, cx - s - 0.3, cz - s - 0.3, cx + s + 0.3, cz + s + 0.3, 0, [[ROW.ASHLAR, 2.4]], { bay: 2.2, cap: false });
  const shaft = [];
  for (let i = 0; i < 6; i++) shaft.push([i % 2 ? ROW.SLIT : ROW.BLIND, 5]);
  const shaftTop = block(kit, cx - s, cz - s, cx + s, cz + s, 2.4, shaft, { bay: 2.8, cap: false }); // 32.4
  // Corner buttress shafts run up to the clock stage.
  for (const [sx, sz] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ]) {
    const pts = ring(cx + sx * s, cz + sz * s, 0.62, kit.sides, Math.PI / 8);
    prism(kit, pts, 0, Array.from({ length: 8 }, () => [ROW.ASHLAR, shaftTop / 8]));
  }
  // Request 26: pronounced relief on the shaft. Attached vertical shafts at
  // the panel bay edges and bolder stage bands, so the faces cast shadow
  // lines instead of reading as flat beige bands.
  const faces4 = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  const rib = new T.BoxGeometry(0.3, shaftTop - 2.4, 0.3);
  for (const [nx, nz] of faces4)
    for (const o of [-1.4, 1.4]) {
      const m = new T.Matrix4().makeRotationY(Math.atan2(nx, nz));
      m.setPosition(cx + nx * (s + 0.15) + nz * o, 2.4 + (shaftTop - 2.4) / 2, cz + nz * (s + 0.15) - nx * o);
      kit.add("facade", rib, m, { uScale: 0.2 });
    }
  for (let y = 7.4; y < shaftTop; y += 5) {
    const out = (y - 7.4) % 10 ? 0.34 : 0.4,
      h = (y - 7.4) % 10 ? 0.26 : 0.42;
    string(kit, cx - s, cz - s, cx - s, cz + s, y, out, h);
    string(kit, cx - s, cz + s, cx + s, cz + s, y, out, h);
    string(kit, cx + s, cz + s, cx + s, cz - s, y, out, h);
    string(kit, cx + s, cz - s, cx - s, cz - s, y, out, h);
  }
  // Clock stage: projects 0.35 m; dials 5.2 m across (6.9 m real), centres
  // 39.6 m up (54.9 m real, scaled 0.72).
  const c = s + 0.35,
    y0 = shaftTop,
    dialY = 39.6;
  block(kit, cx - c, cz - c, cx + c, cz + c, y0, [
    [ROW.ASHLAR, 1.2],
    [ROW.BLIND, 11.6],
  ], { bay: 3, cap: false });
  const clockTop = y0 + 12.8; // 45.2
  const faces = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  const dials = [];
  for (const [nx, nz] of faces) {
    const fx = cx + nx * c,
      fz = cz + nz * c;
    plaque(kit, "dial", fx, dialY, fz, nx, nz, 7.4, 7.4, 0.06);
    plaque(kit, "inscription", fx, dialY - 4.5, fz, nx, nz, 7.4, 1.15, 0.06);
    dials.push({ x: fx + nx * 0.12, y: dialY, z: fz + nz * 0.12, nx, nz });
    // Request 26: a moulded stone surround projecting round the gilt square,
    // with a cusped sill, so the dial sits in a deep frame at play distance.
    const rot = new T.Matrix4().makeRotationY(Math.atan2(nx, nz));
    const tx = nz,
      tz = -nx; // along the face
    kit.tint(0xdcc79b, 0.02);
    for (const [w, h, ox, oy, d] of [
      [7.8, 0.3, 0, 3.75, 0.3],
      [7.8, 0.34, 0, -3.77, 0.36],
      [0.3, 7.2, -3.75, 0, 0.3],
      [0.3, 7.2, 3.75, 0, 0.3],
    ]) {
      const m = rot.clone().setPosition(fx + nx * 0.12 + tx * ox, dialY + oy, fz + nz * 0.12 + tz * ox);
      kit.add("facade", new T.BoxGeometry(w, h, d), m, { uScale: 0.3 });
    }
    // Gabled crocketed hood over each dial, as on the tower.
    const ex = fx + nx * 0.33,
      ez = fz + nz * 0.33;
    kit.tint(0xd6c093, 0.02);
    kit.tri("facade", [ex - tx * 3.9, dialY + 3.7, ez - tz * 3.9], [ex + tx * 3.9, dialY + 3.7, ez + tz * 3.9], [ex, dialY + 5.4, ez], [0, rowV(ROW.ASHLAR)[0], 2, rowV(ROW.ASHLAR)[0], 1, rowV(ROW.ASHLAR)[1]]);
    // Gilded edge on the gable.
    const edge = new T.BoxGeometry(4.3, 0.16, 0.16);
    for (const sgn of [-1, 1]) {
      const m = new T.Matrix4().makeRotationY(Math.atan2(nx, nz));
      m.multiply(new T.Matrix4().makeRotationZ(-sgn * Math.atan2(1.7, 3.9)));
      m.setPosition(ex + tx * sgn * 1.95, dialY + 4.55, ez + tz * sgn * 1.95);
      kit.add("metal", edge, m, { metal: "gold" });
    }
  }
  // Corner turrets of the clock stage with pinnacles.
  for (const [sx, sz] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ]) {
    const pts = ring(cx + sx * c, cz + sz * c, 0.7, kit.sides, Math.PI / 8);
    prism(kit, pts, y0, [[ROW.ASHLAR, clockTop - y0]]);
    pinnacle(kit, cx + sx * c, cz + sz * c, clockTop, 0.6, 4.2, true);
  }
  // Balcony with the band of shields.
  const b = c + 0.25;
  kit.tint(0xd6c093, 0.02);
  block(kit, cx - b, cz - b, cx + b, cz + b, clockTop, [[ROW.PARAPET, 1.0]], { bay: 1.6, cap: true });
  for (const [nx, nz] of faces) plaque(kit, "shields", cx + nx * b, clockTop + 0.5, cz + nz * b, nx, nz, 2 * b - 0.4, 0.9, 0.03);
  // Belfry: open louvred lancets, five per side behind the balcony.
  const f = s - 0.1;
  const belfryTop = block(kit, cx - f, cz - f, cx + f, cz + f, clockTop + 1.0, [[ROW.BELFRY, 6.4]], { bay: 1.6, cap: false }); // 52.6
  for (const [sx, sz] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ])
    pinnacle(kit, cx + sx * f, cz + sz * f, belfryTop - 1, 0.45, 4.6, true);
  // Request 26: belfry piers between the five lancets, a drip band over
  // them and a pinnacle on each pier, so the belfry and roof foot break the
  // skyline instead of ending in a plain box.
  const pier = new T.BoxGeometry(0.26, 6.4, 0.34);
  for (const [nx, nz] of faces) {
    const rot = new T.Matrix4().makeRotationY(Math.atan2(nx, nz));
    for (let i = 1; i < 5; i++) {
      const o = -f + (2 * f * i) / 5;
      const px = cx + nx * (f + 0.17) + nz * o,
        pz = cz + nz * (f + 0.17) - nx * o;
      kit.add("facade", pier, rot.clone().setPosition(px, clockTop + 1.0 + 3.2, pz), { uScale: 0.2 });
      pinnacle(kit, px, pz, belfryTop, 0.16, 1.6);
    }
  }
  string(kit, cx - f, cz - f, cx - f, cz + f, belfryTop - 0.35, 0.36, 0.35);
  string(kit, cx - f, cz + f, cx + f, cz + f, belfryTop - 0.35, 0.36, 0.35);
  string(kit, cx + f, cz + f, cx + f, cz - f, belfryTop - 0.35, 0.36, 0.35);
  string(kit, cx + f, cz - f, cx - f, cz - f, belfryTop - 0.35, 0.36, 0.35);
  // Steep cast-iron spire roof with two tiers of gilded lucarnes.
  const roofBase = belfryTop + 0.4;
  kit.tint(0x2d3440, 0.02);
  kit.roofTint(0x2c3341); // tower roof plates, blue-black
  block(kit, cx - f, cz - f, cx + f, cz + f, belfryTop, [[ROW.ASHLAR, 0.4]], { bay: 2, cap: false });
  const roofPts = [
    [cx - f, cz - f],
    [cx - f, cz + f],
    [cx + f, cz + f],
    [cx + f, cz - f],
  ];
  const apex = 63.2;
  spire(kit, roofPts, roofBase, apex, "roof");
  for (const [tier, count, y, w] of [
    [0, 3, roofBase + 2.4, 0.85],
    [1, 2, roofBase + 5.6, 0.7],
  ]) {
    const inset = f * (1 - (y - roofBase) / (apex - roofBase));
    for (const [nx, nz] of faces) {
      const tx = nz,
        tz = -nx;
      for (let i = 0; i < count; i++) {
        const o = (i - (count - 1) / 2) * inset * 0.62;
        const x = cx + nx * inset + tx * o,
          z = cz + nz * inset + tz * o;
        // Dormer: small gabled box with a lit window and gilded finial.
        const m = new T.Matrix4().makeRotationY(Math.atan2(nx, nz)).setPosition(x, y, z);
        kit.add("metal", new T.BoxGeometry(w, 1.4, 0.9), m, { metal: "iron", colour: [0.17, 0.2, 0.28] });
        plaque(kit, "glow", x + nx * 0.46, y - 0.1, z + nz * 0.46, nx, nz, w * 0.5, 0.8, 0);
        const roofG = new T.ConeGeometry(w * 0.72, 0.9, 4, 1);
        roofG.rotateY(Math.PI / 4);
        kit.add("metal", roofG, new T.Matrix4().makeTranslation(x, y + 1.15, z), { metal: "gold" });
      }
      if (tier === 0) kit.add("metal", new T.BoxGeometry(2 * inset + 0.2, 0.12, 0.12), new T.Matrix4().makeRotationY(Math.atan2(nx, nz)).setPosition(cx + nx * (inset + 0.05), y - 0.9, cz + nz * (inset + 0.05)), { metal: "gold" });
    }
  }
  // Gilded hip arrises.
  for (const [px, pz] of roofPts) {
    const len = Math.hypot(apex - roofBase, Math.hypot(px - cx, pz - cz));
    const g = new T.BoxGeometry(0.12, len, 0.12);
    const dir = new T.Vector3(cx - px, apex - roofBase, cz - pz).normalize();
    const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), dir);
    const m = new T.Matrix4().compose(new T.Vector3((px + cx) / 2, (roofBase + apex) / 2, (pz + cz) / 2), q, new T.Vector3(1, 1, 1));
    kit.add("metal", g, m, { metal: "gold" });
  }
  // Ayrton Light: glazed octagonal lantern, then the spirelet, orb and cross.
  const lanternY = apex - 1.9;
  kit.add("ornament", new T.CylinderGeometry(0.95, 0.95, 1.8, 8, 1, true), new T.Matrix4().makeTranslation(cx, lanternY + 0.9, cz), { orn: "glow" });
  kit.add("metal", new T.CylinderGeometry(1.15, 1.15, 0.2, 8), new T.Matrix4().makeTranslation(cx, lanternY, cz), { metal: "gold" });
  kit.add("metal", new T.CylinderGeometry(1.1, 1.1, 0.2, 8), new T.Matrix4().makeTranslation(cx, lanternY + 1.9, cz), { metal: "gold" });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + Math.PI / 8;
    kit.add("metal", new T.BoxGeometry(0.1, 1.8, 0.1), new T.Matrix4().makeTranslation(cx + Math.cos(a) * 1.0, lanternY + 0.9, cz + Math.sin(a) * 1.0), { metal: "iron", colour: [0.17, 0.2, 0.28] });
  }
  kit.add("metal", new T.ConeGeometry(0.95, 4.2, 8), new T.Matrix4().makeTranslation(cx, lanternY + 4.0, cz), { metal: "iron", colour: [0.17, 0.2, 0.28] });
  kit.add("metal", new T.SphereGeometry(0.32, 8, 6), new T.Matrix4().makeTranslation(cx, lanternY + 6.2, cz), { metal: "gold" });
  kit.add("metal", new T.BoxGeometry(0.12, 1.4, 0.12), new T.Matrix4().makeTranslation(cx, lanternY + 7.1, cz), { metal: "gold" });
  kit.add("metal", new T.BoxGeometry(0.7, 0.12, 0.12), new T.Matrix4().makeTranslation(cx, lanternY + 7.3, cz), { metal: "gold" });
  kit.roofTint(0x59626b);
  return dials;
}

// River front, north pavilion to south pavilion, plus the north return.
function riverFront(kit) {
  const X = 54; // river face
  // ---------------- North half ----------------
  kit.use("north");
  kit.tint(ANSTON, 0.035);
  // North return facing the bridge (Speaker's House north front).
  block(kit, 25, 80.6, 54, 98, 0, FRONT, { bay: 3.4, skip: "E" });
  pitched(kit, 25, 80.6, 54, 98, 16.1, 6.4, "x", 3);
  // Request 26: buttresses on the painted bay edges (the old 3.4 m step
  // drifted onto the windows); none inside the Elizabeth Tower.
  for (let k = 1; k < 9; k++) {
    const x = 54 - (k * 29) / 9;
    if (x > 32.6) buttress(kit, x, 80.6, 0, -1, 0, 16.1);
  }
  dressBays(kit, 54, 80.6, 25, 80.6, 9, FRONT, (x) => x > 32);
  string(kit, 54, 80.6, 25, 80.6, 4.5);
  string(kit, 54, 80.6, 25, 80.6, 10);
  // Speaker's House pavilion projecting to the river, between two turrets.
  block(kit, X, 82.6, 59.4, 97, 0, FRONT_TALL, { bay: 3.6 });
  pitched(kit, X, 82.6, 59.4, 97, 20.3, 7.6, "z", 2.2);
  turret(kit, 57.2, 84.4, 2.4, 0, 22.4, 7);
  turret(kit, 57.2, 95.2, 2.4, 0, 22.4, 7);
  dressBays(kit, 59.4, 97, 59.4, 82.6, 4, FRONT_TALL, (x, z) => z > 86.8 && z < 92.8);
  // North wing of the front.
  frontRange(kit, 98, 129.6, X);
  // ---------------- Centre and south ----------------
  kit.use("south");
  kit.tint(ANSTON, 0.035);
  // Centre section: taller, between two turrets.
  block(kit, 41.6, 133.8, X + 0.4, 165, 0, FRONT_TALL, { bay: 3.5, skip: "W" });
  pitched(kit, 41.6, 133.8, X + 0.4, 165, 20.3, 8.2, "z", 0);
  for (let z = 133.8 + 3.47; z < 165; z += 3.47) buttress(kit, X + 0.4, z, 1, 0, 0, 20.3, 3.6);
  for (const y of [4.5, 10, 14.5]) string(kit, X + 0.4, 165, X + 0.4, 133.8, y);
  for (const [za, zb] of [
    [129.6, 133.8],
    [165, 169.4],
  ]) {
    block(kit, 41.6, za, 50, zb, 0, FRONT, { bay: 3.4, skip: "NS" });
    pitched(kit, 41.6, za, 50, zb, 16.1, 5, "x", 0);
  }
  turret(kit, 51.9, 131.6, 2.3, 0, 18.7, 6.2);
  turret(kit, 51.9, 167.2, 2.3, 0, 18.7, 6.2);
  frontRange(kit, 169.4, 201.6, X);
  // Lord Chancellor's pavilion at the south end.
  block(kit, X, 202.2, 59.4, 215.6, 0, FRONT_TALL, { bay: 3.6 });
  pitched(kit, X, 202.2, 59.4, 215.6, 20.3, 7.6, "z", 2.2);
  turret(kit, 57.2, 204, 2.3, 0, 22.4, 7);
  turret(kit, 57.2, 213.8, 2.3, 0, 22.4, 7);
  // South range back to the Victoria Tower.
  block(kit, 19.6, 204.6, 54, 216.4, 0, FRONT, { bay: 3.4, skip: "EN" });
  pitched(kit, 19.6, 204.6, 54, 216.4, 16.1, 6, "x", 0);
  for (let k = 1; k < 10; k++) buttress(kit, 19.6 + (k * 34.4) / 10, 216.4, 0, 1, 0, 16.1);
}

// Request 26: projecting dressings over the painted openings of one wall
// (jamb shafts, a label mould with drops, a sill), so near bays read as
// recessed tracery with real shadow lines. Wall from (x0,z0) to (x1,z1) as
// built by wall(), n bays, storey stack rows; keep(x, z) filters bay centres.
// Window extents per row, in the 256-unit atlas cell: x0, x1, top, bottom.
const WINDOW_CELL = {
  [ROW.PLINTH]: [64, 192, 60, 200],
  [ROW.MAIN]: [70, 186, 18, 186],
  [ROW.UPPER]: [78, 178, 98, 230],
};
function dressBays(kit, x0, z0, x1, z1, n, rows, keep = () => true) {
  const len = Math.hypot(x1 - x0, z1 - z0),
    ux = (x1 - x0) / len,
    uz = (z1 - z0) / len;
  const nx = -uz,
    nz = ux; // outward, as in wall()
  const rot = new T.Matrix4().makeRotationY(Math.atan2(nx, nz));
  const bay = len / n;
  const at = (t, y, out, g) => {
    const m = rot.clone().setPosition(x0 + ux * t + nx * out, y, z0 + uz * t + nz * out);
    kit.add("facade", g, m, { uScale: 0.25 });
  };
  for (let i = 0; i < n; i++) {
    const tc = (i + 0.5) * bay;
    if (!keep(x0 + ux * tc, z0 + uz * tc)) continue;
    let y = 0;
    for (const [row, h] of rows) {
      const cell = WINDOW_CELL[row];
      if (cell) {
        const w = ((cell[1] - cell[0]) / 256) * bay,
          top = y + h * (1 - cell[2] / 256),
          bot = y + h * (1 - cell[3] / 256);
        at(tc, top + 0.12, 0.11, new T.BoxGeometry(w + 0.5, 0.16, 0.22));
        at(tc, bot - 0.06, 0.13, new T.BoxGeometry(w + 0.36, 0.14, 0.26));
        if (!kit.mobile)
          for (const sg of [-1, 1]) {
            at(tc + sg * (w / 2 + 0.07), (top + bot) / 2, 0.08, new T.BoxGeometry(0.14, top - bot, 0.16));
            at(tc + sg * (w / 2 + 0.18), top - 0.12, 0.1, new T.BoxGeometry(0.14, 0.42, 0.2));
          }
      }
      y += h;
    }
  }
}

// A wing of the river front: regular bays between hexagonal buttresses with
// pinnacles, three window storeys and a panelled parapet, then a steep iron
// roof with ventilating spirelets.
function frontRange(kit, z0, z1, X) {
  block(kit, 41.6, z0, X, z1, 0, FRONT, { bay: 3.4, skip: "NS" });
  pitched(kit, 41.6, z0, X, z1, 16.1, 6.6, "z", 0);
  const bays = Math.round((z1 - z0) / 3.4),
    step = (z1 - z0) / bays;
  for (let i = 1; i < bays; i++) if (i < 4 || (i - 4) % 8 || i >= bays - 2) buttress(kit, X, z0 + i * step, 1, 0, 0, 16.1, i % 4 === 0 ? 4.2 : 3);
  for (const y of [4.5, 10, 14.5]) string(kit, X, z1, X, z0, y);
  // Request 26: the wing seen from Westminster Bridge gets real window
  // dressings; oriel bays are covered by the oriels.
  if (z0 < 130) dressBays(kit, X, z1, X, z0, bays, FRONT, (x, z) => (z - z0 - 4 * step) ** 2 > 3.4);
  // Small projecting oriel towers every eight bays break the length, as on
  // the real front.
  for (let i = 4; i < bays - 2; i += 8) {
    const z = z0 + i * step;
    block(kit, X, z - 1.7, X + 1.3, z + 1.7, 0, FRONT, { bay: 3.4, skip: "W" });
    flat(kit, X, z - 1.7, X + 1.3, z + 1.7, 16.1);
    pinnacle(kit, X + 1.1, z - 1.5, 16.1, 0.35, 3.4, true);
    pinnacle(kit, X + 1.1, z + 1.5, 16.1, 0.35, 3.4, true);
  }
  // Roof spirelets (ventilators) along the ridge.
  for (let z = z0 + 6; z < z1 - 3; z += 11) {
    const pts = ring(47.8, z, 0.9, kit.sides, Math.PI / 8);
    prism(kit, pts, 21, [[ROW.SLIT, 2.6]]);
    spire(kit, pts, 23.6, 28.2, "roof");
    kit.add("metal", new T.SphereGeometry(0.16, 6, 4), new T.Matrix4().makeTranslation(47.8, 28.3, z), { metal: "gold" });
  }
  // Riverside terrace balustrade (low, so it never hides the dinosaur).
  terrace(kit, z0, z1);
}

function terrace(kit, z0, z1) {
  const x = 59.4;
  const [v0, v1] = rowV(ROW.PARAPET);
  const n = Math.round((z1 - z0) / 1.6);
  kit.quad("facade", [x, 0, z1], [x, 0, z0], [x, 1.05, z0], [x, 1.05, z1], [0, v0, n, v0, n, v0 + (v1 - v0) * 0.55, 0, v0 + (v1 - v0) * 0.55]);
  kit.quad("facade", [x - 0.4, 0, z0], [x - 0.4, 0, z1], [x - 0.4, 1.05, z1], [x - 0.4, 1.05, z0], [0, v0, n, v0, n, v0 + (v1 - v0) * 0.55, 0, v0 + (v1 - v0) * 0.55]);
  flat(kit, x - 0.4, z0, x, z1, 1.05);
  for (let z = z0; z <= z1; z += 9) {
    kit.add("facade", new T.BoxGeometry(0.7, 1.35, 0.7), new T.Matrix4().makeTranslation(x - 0.2, 0.67, z));
  }
}

function innerPalace(kit) {
  kit.use("north");
  kit.tint(ANSTON_OLD, 0.05);
  // Link from the tower to the palace and the ranges round the courts.
  block(kit, 25, 98, 41.6, 104.4, 0, INNER, { bay: 3.4 });
  pitched(kit, 25, 98, 41.6, 104.4, 14.6, 4.6, "x", 0);
  block(kit, 27.4, 104.4, 35.6, 128, 0, [...INNER.slice(0, 3), [ROW.UPPER, 4], [ROW.PARAPET, 1.4]], { bay: 3.4 });
  pitched(kit, 27.4, 104.4, 35.6, 128, 18.6, 5.4, "z", 0);
  block(kit, 7.7, 104.4, 27.4, 109.4, 0, INNER, { bay: 3.4 });
  pitched(kit, 7.7, 104.4, 27.4, 109.4, 14.6, 4, "x", 0);
  block(kit, 9, 109.4, 21, 128.6, 0, [[ROW.ASHLAR, 4], [ROW.UPPER, 4.4], [ROW.PARAPET, 1.4]], { bay: 3.4 });
  block(kit, 21, 126, 41.6, 135.5, 0, INNER, { bay: 3.4 });
  pitched(kit, 21, 126, 41.6, 135.5, 14.6, 5, "x", 0);
  westminsterHall(kit);
  kit.use("south");
  kit.tint(ANSTON_OLD, 0.05);
  // St Stephen's Hall and Porch, on the axis to the Central Lobby.
  block(kit, -22.4, 142.8, 26, 153.2, 0, [[ROW.ASHLAR, 3.4], [ROW.MAIN, 6.4], [ROW.UPPER, 4.6], [ROW.PARAPET, 1.4]], { bay: 3.6 });
  pitched(kit, -22.4, 142.8, 26, 153.2, 15.8, 6.2, "x", 0);
  for (let x = -18.8; x < 26; x += 3.6) {
    buttress(kit, x, 142.8, 0, -1, 0, 15.8, 2.6, 0.36);
    buttress(kit, x, 153.2, 0, 1, 0, 15.8, 2.6, 0.36);
  }
  // St Stephen's Porch: great window to Old Palace Yard between turrets.
  plaque(kit, "great", -22.4, 11.4, 148, -1, 0, 6.4, 12.2, 0.05);
  archPanel(kit, -22.4, 0, 148, -1, 0, 3.4, 5.2);
  turret(kit, -22.4, 142.8, 1.3, 0, 17.6, 4.2);
  turret(kit, -22.4, 153.2, 1.3, 0, 17.6, 4.2);
  // Central Tower: octagonal lantern over the Central Lobby, stone spire.
  centralTower(kit);
  // Courts and ranges, south half.
  block(kit, 36, 135.5, 41.6, 169.4, 0, INNER, { bay: 3.4, skip: "E" });
  block(kit, 3.2, 153.2, 12, 204.6, 0, [[ROW.PLINTH, 4.4], [ROW.MAIN, 5.4], [ROW.UPPER, 4.4], [ROW.PARAPET, 1.4]], { bay: 3.5 });
  pitched(kit, 3.2, 153.2, 12, 204.6, 15.6, 5.2, "z", 0);
  for (let z = 156.7; z < 204; z += 3.5) buttress(kit, 3.2, z, -1, 0, 0, 15.6, 2.8);
  block(kit, 25.5, 155, 36, 204.6, 0, INNER, { bay: 3.4 });
  pitched(kit, 25.5, 155, 36, 204.6, 14.6, 5, "z", 0);
  block(kit, 12, 164, 25.5, 171, 0, [[ROW.ASHLAR, 4], [ROW.UPPER, 4.4], [ROW.PARAPET, 1.4]], { bay: 3.4 });
  block(kit, 12, 184.6, 25.5, 193, 0, [[ROW.ASHLAR, 4], [ROW.UPPER, 4.4], [ROW.PARAPET, 1.4]], { bay: 3.4 });
  block(kit, 36, 169.4, 41.6, 204.6, 0, INNER, { bay: 3.4, skip: "E" });
  flat(kit, 36, 135.5, 41.6, 204.6, 14.8);
  // Jewel Tower (14th century, across Abingdon Street).
  kit.tint(0xb8ad94, 0.05);
  block(kit, -45, 204, -37.6, 211.2, 0, [[ROW.ASHLAR, 4.2], [ROW.CLERE, 4.4], [ROW.ASHLAR, 1.4]], { bay: 3.6 });
  for (let x = -44.6; x < -37.6; x += 1.4) kit.add("facade", new T.BoxGeometry(0.7, 0.7, 0.7), new T.Matrix4().makeTranslation(x + 0.35, 10.35, 204.2));
  for (let x = -44.6; x < -37.6; x += 1.4) kit.add("facade", new T.BoxGeometry(0.7, 0.7, 0.7), new T.Matrix4().makeTranslation(x + 0.35, 10.35, 211));
}

function westminsterHall(kit) {
  // 1097 hall, the 1390s hammerbeam roof: low walls with buttresses, a
  // very steep roof with a louvre lantern, and the north front with its
  // great window between two towers.
  kit.tint(0xbfae8a, 0.04);
  const x0 = -12.6,
    x1 = 3.2,
    z0 = 104.2,
    z1 = 145;
  block(kit, x0, z0, x1, z1, 0, [[ROW.ASHLAR, 4.5], [ROW.CLERE, 5.5], [ROW.PARAPET, 1.2]], { bay: 3.4, skip: "N" });
  for (let z = z0 + 3.4; z < z1; z += 3.4) {
    buttress(kit, x0, z, -1, 0, 0, 9.2, 0, 0.6);
    buttress(kit, x1, z, 1, 0, 0, 9.2, 0, 0.6);
  }
  kit.roofTint(0x7d8389); // lead
  pitched(kit, x0, z0, x1, z1, 11.2, 9, "z", 0);
  // Louvre lantern on the ridge.
  kit.tint(0x8a8d8c, 0.02);
  const lz = (z0 + z1) / 2;
  const lp = ring((x0 + x1) / 2, lz, 1.4, 6, 0);
  prism(kit, lp, 19.8, [[ROW.BELFRY, 2.4]]);
  spire(kit, lp, 22.2, 25.2, "roof");
  vane(kit, (x0 + x1) / 2, lz, 25.2);
  // North front.
  kit.tint(0xc9b78f, 0.03);
  wall(kit, x1, z0, x0, z0, 0, [[ROW.ASHLAR, 11.2]], 3.6);
  gableEnd(kit, [x1, 11.2, z0], [x0, 11.2, z0], [(x0 + x1) / 2, 20.2, z0]);
  plaque(kit, "great", (x0 + x1) / 2, 9.2, z0, 0, -1, 8.6, 11, 0.06);
  archPanel(kit, (x0 + x1) / 2, 0, z0, 0, -1, 3.6, 5.6);
  turret(kit, x0 - 0.6, z0 + 0.6, 1.9, 0, 16.4, 2.4, [[ROW.BLIND, 5.5], [ROW.SLIT, 5.5], [ROW.SLIT, 5.4]]);
  turret(kit, x1 + 0.6, z0 + 0.6, 1.9, 0, 16.4, 2.4, [[ROW.BLIND, 5.5], [ROW.SLIT, 5.5], [ROW.SLIT, 5.4]]);
  // Annexe along the west side (low).
  kit.roofTint(0x59626b);
  kit.tint(ANSTON_OLD, 0.05);
  block(kit, -29, 105.4, -15, 143, 0, [[ROW.PLINTH, 4.4], [ROW.PARAPET, 1.2]], { bay: 3.4 });
}

function centralTower(kit) {
  const cx = 31.3,
    cz = 149.4;
  kit.tint(0xcbb78f, 0.03);
  // Base box, then the octagon with tall two-light windows.
  block(kit, cx - 5.6, cz - 5.6, cx + 5.6, cz + 5.6, 0, [[ROW.ASHLAR, 4], [ROW.MAIN, 5], [ROW.UPPER, 4.4], [ROW.PARAPET, 1.4]], { bay: 3.7 });
  const oct = ring(cx, cz, 5.4, 8, Math.PI / 8);
  const top = prism(kit, oct, 14.8, [[ROW.SLIT, 6], [ROW.SLIT, 6], [ROW.PARAPET, 1.6]]);
  // Pinnacles on each angle of the octagon.
  for (const [px, pz] of ring(cx, cz, 5.6, 8, Math.PI / 8)) pinnacle(kit, px, pz, top, 0.55, 6.2, true);
  // Stone spire with ribs and gabled lucarnes near the base; 66 m overall.
  const sp = ring(cx, cz, 4.8, 8, Math.PI / 8);
  spire(kit, sp, top, 63.8, "facade");
  for (const [px, pz] of sp) {
    const len = Math.hypot(63.8 - top, Math.hypot(px - cx, pz - cz));
    const dir = new T.Vector3(cx - px, 63.8 - top, cz - pz).normalize();
    const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), dir);
    kit.add("facade", new T.BoxGeometry(0.28, len, 0.28), new T.Matrix4().compose(new T.Vector3((px + cx) / 2, (top + 63.8) / 2, (pz + cz) / 2), q, new T.Vector3(1, 1, 1)));
  }
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 - ((i + 0.5) / 8) * TAU;
    const r = 4.1,
      x = cx + Math.cos(a) * r,
      z = cz + Math.sin(a) * r;
    const m = new T.Matrix4().makeRotationY(Math.atan2(Math.cos(a), Math.sin(a))).setPosition(x, top + 2.2, z);
    kit.add("facade", new T.BoxGeometry(1.4, 2.6, 0.8), m);
    const g = new T.ConeGeometry(1.0, 1.6, 4);
    g.rotateY(Math.PI / 4);
    kit.add("facade", g, new T.Matrix4().makeRotationY(Math.atan2(Math.cos(a), Math.sin(a))).setPosition(x, top + 4.3, z));
  }
  kit.add("metal", new T.SphereGeometry(0.4, 8, 6), new T.Matrix4().makeTranslation(cx, 64.1, cz), { metal: "gold" });
  kit.add("metal", new T.CylinderGeometry(0.06, 0.06, 2.4, 4), new T.Matrix4().makeTranslation(cx, 65.3, cz), { metal: "gold" });
}

function victoriaTower(kit) {
  kit.use("south");
  kit.tint(0xcdb88e, 0.03);
  const cx = 12.1,
    cz = 211,
    s = 7; // 14 m square (23 m real), 71 m to the turret caps
  const stack = [
    [ROW.ASHLAR, 2],
    [ROW.BLIND, 9.4],
    [ROW.MAIN, 6],
    [ROW.BLIND, 6],
    [ROW.SLIT, 7],
    [ROW.BLIND, 6],
    [ROW.SLIT, 7],
    [ROW.SLIT, 7],
    [ROW.BLIND, 4],
  ];
  const top = block(kit, cx - s, cz - s, cx + s, cz + s, 0, stack, { bay: 2.8, cap: false }); // 54.4
  for (const [nx, nz, x, z] of [
    [0, 1, cx, cz + s],
    [-1, 0, cx - s, cz],
    [1, 0, cx + s, cz],
    [0, -1, cx, cz - s],
  ]) {
    for (let y = 11.4; y < top; y += 13) string(kit, x - nz * s, z + nx * s, x + nz * s, z - nx * s, y);
  }
  // Sovereign's Entrance: the great arch, 11 m (15 m real), on the south and
  // west faces, with gilded royal arms above.
  archPanel(kit, cx, 0, cz + s, 0, 1, 6.6, 10.8, [0.1, 0.09, 0.08]);
  archPanel(kit, cx - s, 0, cz, -1, 0, 6.6, 10.8, [0.1, 0.09, 0.08]);
  plaque(kit, "shields", cx, 12.3, cz + s, 0, 1, 7, 0.9, 0.05);
  // Octagonal corner turrets rising above the parapet, with iron caps.
  for (const [sx, sz] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ]) {
    const x = cx + sx * (s - 0.2),
      z = cz + sz * (s - 0.2);
    const pts = ring(x, z, 1.35, 8, Math.PI / 8);
    const tt = prism(kit, pts, 0, Array.from({ length: 12 }, (_, i) => [i % 3 ? ROW.BLIND : ROW.ASHLAR, 5.2]));
    prism(kit, ring(x, z, 1.5, 8, Math.PI / 8), tt, [[ROW.PARAPET, 1.2]]);
    spire(kit, ring(x, z, 1.4, 8, Math.PI / 8), tt + 1.2, tt + 6.6, "roof");
    vane(kit, x, z, tt + 6.6);
  }
  // Pierced parapet with pinnacles between the turrets; low iron roof.
  block(kit, cx - s, cz - s, cx + s, cz + s, top, [[ROW.PARAPET, 2.2]], { bay: 1.8, cap: false });
  for (const [nx, nz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ])
    for (const o of [-3.5, 0, 3.5]) pinnacle(kit, cx + nx * s + nz * o, cz + nz * s - nx * o, top + 2.2, 0.32, 3.4, true);
  spire(kit, ring(cx, cz, s * 1.3, 4, Math.PI / 4), top + 0.4, top + 4.6, "roof");
  // Flagstaff, 16 m (22 m real), with the Union Flag.
  kit.add("metal", new T.CylinderGeometry(0.12, 0.18, 16, 6), new T.Matrix4().makeTranslation(cx, top + 4.6 + 8, cz), { metal: "gold" });
  const flag = new T.PlaneGeometry(6.4, 3.2, 8, 1);
  const p = flag.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = (p.getX(i) + 3.2) / 6.4;
    p.setZ(i, Math.sin(u * 5.2) * 0.45 * u);
    p.setY(i, p.getY(i) - u * u * 0.6);
  }
  flag.computeVertexNormals();
  kit.add("ornament", flag, new T.Matrix4().makeTranslation(cx + 3.3, top + 4.6 + 14, cz), { orn: "flag" });
  const back = flag.clone();
  back.scale(1, 1, -1).rotateY(Math.PI);
  kit.add("ornament", back, new T.Matrix4().makeTranslation(cx + 3.3, top + 4.6 + 14, cz), { orn: "flag" });
}

// --- DC42 Abbey detail helpers ---------------------------------------------
// Extruded mouldings are stone solids with one flat UV (plain ashlar tone),
// so they never smear the facade atlas. All of them land in the Abbey's
// facade bucket: no extra draws.
// shade < 1 darkens deep reveals (baked occlusion, no extra cost).
const ABBEY_RGB = new T.Color(ABBEY_STONE);
function stoneSolid(kit, g, matrix, shade = 1) {
  const uv = g.attributes.uv;
  if (uv) for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.3, 0.4);
  kit.add("facade", g, matrix, { colour: [ABBEY_RGB.r * shade, ABBEY_RGB.g * shade, ABBEY_RGB.b * shade] });
}

// Wall frame at (x, y, z): local x along the wall, y up, +z out along
// (nx, nz). Local x maps to world (nz, 0, -nx).
function onWall(nx, nz, x, y, z) {
  return new T.Matrix4().makeRotationY(Math.atan2(nx, nz)).setPosition(x, y, z);
}

// Pointed arch outline from the left foot over the apex to the right foot,
// base at y = 0, springing at h - 0.75 w (the archPanel curve). h > 0.75 w.
function archPts(cx, w, h, seg) {
  const r = h - w * 0.75;
  const bez = (p0, p1, p2, t) => new T.Vector2((1 - t) * (1 - t) * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0], (1 - t) * (1 - t) * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]);
  const L = [cx - w / 2, r],
    Lc = [cx - w / 2, h - w * 0.15],
    A = [cx, h],
    Rc = [cx + w / 2, h - w * 0.15],
    R = [cx + w / 2, r];
  const pts = [new T.Vector2(cx - w / 2, 0)];
  for (let i = 0; i <= seg; i++) pts.push(bez(L, Lc, A, i / seg));
  for (let i = 1; i <= seg; i++) pts.push(bez(A, Rc, R, i / seg));
  pts.push(new T.Vector2(cx + w / 2, 0));
  return pts;
}

const extrude = (shape, depth) => new T.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 });

// One moulded order: an arch-shaped ring projecting `depth` from the wall.
function archRing(kit, M, wOut, hOut, wIn, hIn, depth, seg, y0 = 0, shade = 1) {
  const g = extrude(new T.Shape(archPts(0, wOut, hOut, seg).concat(archPts(0, wIn, hIn, seg).reverse())), depth);
  g.translate(0, y0, 0);
  stoneSolid(kit, g, M, shade);
}

// Recessed portal: stepped orders, each deeper than the one inside it, out
// to `depth`, with a dark door on the wall plane. Returns the outer opening.
function portal(kit, nx, nz, x, z, w, h, orders, step, depth, seg) {
  const M = onWall(nx, nz, x, 0, z);
  for (let k = 0; k < orders; k++) archRing(kit, M, w + 2 * (k + 1) * step, h + (k + 1) * step, w + 2 * k * step, h + k * step, (depth * (k + 1)) / orders, seg, 0, 0.62 + (0.3 * k) / Math.max(1, orders - 1));
  archPanel(kit, x, 0, z, nx, nz, w, h, [0.1, 0.085, 0.07]);
  return { w: w + 2 * orders * step, h: h + orders * step };
}

// Porch slab W x H pierced by arch openings that stand on the ground.
function archSlab(kit, M, W, H, holes, depth, seg) {
  const pts = [new T.Vector2(-W / 2, 0), new T.Vector2(-W / 2, H), new T.Vector2(W / 2, H), new T.Vector2(W / 2, 0)];
  for (const o of [...holes].sort((a, b) => b.cx - a.cx)) pts.push(...archPts(o.cx, o.w, o.h, seg).reverse());
  stoneSolid(kit, extrude(new T.Shape(pts), depth), M);
}

// Triangular gable prism in a wall frame.
function gablet(kit, M, cx, y, w, rise, depth) {
  stoneSolid(kit, extrude(new T.Shape([new T.Vector2(cx - w / 2, y), new T.Vector2(cx + w / 2, y), new T.Vector2(cx, y + rise)]), depth), M);
}

// Square frame with a round opening (rose windows, the clock).
function roundFrame(kit, M, size, r, depth, y) {
  const s = new T.Shape([new T.Vector2(-size / 2, y - size / 2), new T.Vector2(size / 2, y - size / 2), new T.Vector2(size / 2, y + size / 2), new T.Vector2(-size / 2, y + size / 2)]);
  const hole = new T.Path();
  hole.absarc(0, y, r, 0, TAU, true);
  s.holes.push(hole);
  stoneSolid(kit, new T.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: kit.mobile ? 8 : 14 }), M);
}

// Square stone bar from a to b.
function beam(kit, a, b, w, h) {
  const d = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = d.length();
  const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), d.normalize());
  stoneSolid(kit, new T.BoxGeometry(w, h, len), new T.Matrix4().compose(new T.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, new T.Vector3(1, 1, 1)));
}

// Gabled hood mould over an opening centred at (x, z) on a wall facing
// (nx, nz), springing at y.
function hood(kit, nx, nz, x, z, y, w, rise, out = 0.14) {
  const P = (u, yy) => [x + nz * u + nx * out, yy, z - nx * u + nz * out];
  beam(kit, P(-w / 2, y), P(0, y + rise), 0.22, 0.22);
  beam(kit, P(0, y + rise), P(w / 2, y), 0.22, 0.22);
}

// Belt course round a rectangle (block wall order, so each faces out).
function belt(kit, x0, z0, x1, z1, y) {
  string(kit, x0, z0, x0, z1, y);
  string(kit, x0, z1, x1, z1, y);
  string(kit, x1, z1, x1, z0, y);
  string(kit, x1, z0, x0, z0, y);
}

// Clasping buttress at a corner: square stages [half width, y0, y1] that
// step in, each lower stage capped by a sloped weathering.
function steppedPier(kit, x, z, stages) {
  stages.forEach(([hs, y0, y1], i) => {
    block(kit, x - hs, z - hs, x + hs, z + hs, y0, [[ROW.ASHLAR, y1 - y0]], { bay: 2 * hs, cap: false });
    if (i < stages.length - 1) spire(kit, ring(x, z, hs * Math.SQRT2, 4, Math.PI / 4), y1, y1 + hs * 0.9, "facade");
  });
}

// Westminster Abbey: west towers, nave with aisles and two tiers of flying
// buttresses, transepts with the north rose, chevet, Henry VII's Chapel.
// Axis along x, centre line z = 158, 0.55 scale.
function abbey(kit) {
  kit.use("abbey");
  kit.tint(ABBEY_STONE, 0.05);
  kit.roofTint(0x6c7177); // lead
  const seg = kit.mobile ? 3 : 5; // points per arch flank on extruded mouldings
  const abbeyDials = [];
  const zc = 158,
    nave = 4.6, // half width of the central vessel
    aisle = 4.4,
    wallH = 23, // clerestory top (vault 31 m real)
    aisleH = 11.5;
  const n0 = zc - nave,
    n1 = zc + nave,
    a0 = n0 - aisle,
    a1 = n1 + aisle;
  const westX = -132.6,
    crossW = -100.4,
    crossE = -89.2,
    choirE = -70;
  const vessel = [
    [ROW.ASHLAR, 3],
    [ROW.ASHLAR, aisleH - 3],
    [ROW.CLERE, wallH - aisleH - 1.4],
    [ROW.PARAPET, 1.4],
  ];
  const aisleRows = [
    [ROW.ABBEY, aisleH - 1.2],
    [ROW.PARAPET, 1.2],
  ];
  // Nave and choir (central vessel), interrupted by the crossing.
  for (const [x0, x1] of [
    [westX, crossW],
    [crossE, choirE],
  ]) {
    block(kit, x0, n0, x1, n1, 0, vessel, { bay: 3.1, skip: "WE", cap: false });
    pitched(kit, x0, n0, x1, n1, wallH, 6.2, "x", 0);
    // Aisles with lean-to roofs.
    block(kit, x0, a0, x1, n0, 0, aisleRows, { bay: 3.1, skip: "SWE", cap: false });
    block(kit, x0, n1, x1, a1, 0, aisleRows, { bay: 3.1, skip: "NWE", cap: false });
    leanTo(kit, x0, x1, a0, n0, aisleH, aisleH + 2.4);
    leanTo(kit, x0, x1, a1, n1, aisleH, aisleH + 2.4);
    kit.tint(ABBEY_STONE, 0.05);
    // DC42: string course under the aisle parapets.
    string(kit, x1, a0, x0, a0, aisleH - 1.25);
    string(kit, x0, a1, x1, a1, aisleH - 1.25);
    // Two tiers of flying buttresses over the aisles, from tall piers.
    const bays = Math.round((x1 - x0) / 3.1),
      step = (x1 - x0) / bays;
    for (let i = 1; i < bays; i++) {
      const x = x0 + i * step;
      for (const [zEdge, zWall, s] of [
        [a0, n0, -1],
        [a1, n1, 1],
      ]) {
        const pier = ring(x, zEdge + s * 0.5, 0.75, 4, Math.PI / 4);
        prism(kit, pier, 0, [
          [ROW.ASHLAR, 8],
          [ROW.ASHLAR, aisleH + 4 - 8],
        ]);
        pinnacle(kit, x, zEdge + s * 0.5, aisleH + 4, 0.5, 4.4, false);
        if (kit.mobile && i % 2) continue;
        for (const [yLow, yHigh] of [
          [aisleH + 1.6, wallH - 7.4],
          [aisleH + 3.6, wallH - 2.6],
        ]) {
          const ax = [x, yLow, zEdge + s * 0.5],
            bx = [x, yHigh, zWall];
          const len = Math.hypot(bx[1] - ax[1], bx[2] - ax[2]);
          const dir = new T.Vector3(0, bx[1] - ax[1], bx[2] - ax[2]).normalize();
          const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), dir);
          kit.add("facade", new T.BoxGeometry(0.45, 0.6, len), new T.Matrix4().compose(new T.Vector3(x, (ax[1] + bx[1]) / 2, (ax[2] + bx[2]) / 2), q, new T.Vector3(1, 1, 1)));
        }
      }
    }
  }
  // Transepts: taller fronts north and south. DC42: the north front
  // (Solomon's Porch, facing Parliament Square) has three recessed portals
  // in a projecting porch with gables and pinnacles; the wall with the rose,
  // in a square moulded frame, stands 1.8 m behind it. The porch face stays
  // on the old front line, so the collision box is unchanged.
  const t0 = 135.6,
    t1 = 180.6,
    tf = t0 + 1.8;
  block(kit, crossW, tf, crossE, n0, 0, vessel, { bay: 3.7, skip: "S", cap: false });
  block(kit, crossW, n1, crossE, t1, 0, vessel, { bay: 3.7, skip: "N", cap: false });
  pitched(kit, crossW, tf, crossE, t1, wallH, 6.2, "z", 0);
  kit.tint(ABBEY_STONE, 0.05);
  const rx = (crossW + crossE) / 2;
  plaque(kit, "rose", rx, 16.6, tf, 0, -1, 9.6, 9.6, 0.06);
  plaque(kit, "rose", rx, 16.6, t1, 0, 1, 9.6, 9.6, 0.06);
  roundFrame(kit, onWall(0, -1, rx, 0, tf), 10.6, 4.95, 0.35, 16.6);
  roundFrame(kit, onWall(0, 1, rx, 0, t1), 10.6, 4.95, 0.35, 16.6);
  {
    const depth = tf - t0,
      orders = kit.mobile ? 2 : 3;
    // Local x runs west along a north face (world x = rx - u).
    const holes = [
      { cx: 0, w: 2.2, h: 5.0 },
      { cx: -3.9, w: 1.2, h: 3.6 },
      { cx: 3.9, w: 1.2, h: 3.6 },
    ].map((d) => ({ cx: d.cx, ...portal(kit, 0, -1, rx - d.cx, tf, d.w, d.h, orders, 0.3, depth, seg) }));
    archSlab(kit, onWall(0, -1, rx, 0, tf), crossE - crossW, 8.4, holes, depth, seg);
    beam(kit, [crossW, 8.4, t0 - 0.08], [crossE, 8.4, t0 - 0.08], 0.32, 0.32);
    const G = onWall(0, -1, rx, 0, t0 + 0.55);
    gablet(kit, G, 0, 8.4, 4.4, 3.2, 0.55);
    gablet(kit, G, -3.9, 8.4, 3.2, 2.1, 0.55);
    gablet(kit, G, 3.9, 8.4, 3.2, 2.1, 0.55);
    for (const u of [-5.45, -2.25, 2.25, 5.45]) pinnacle(kit, rx - u, t0 + 0.35, 8.4, 0.36, 3.8, true);
  }
  for (const sx of [crossW - 0.4, crossE + 0.4]) {
    turret(kit, sx, t0 + 0.4, 1.25, 0, wallH + 4.5, 4.6, [[ROW.BLIND, 9], [ROW.SLIT, 9.5], [ROW.BLIND, 9]]);
  }
  // Crossing: the low lantern, just above the roofs.
  block(kit, crossW, n0, crossE, n1, 0, [[ROW.ASHLAR, wallH], [ROW.CLERE, 5], [ROW.PARAPET, 1.4]], { bay: 3.7, cap: false });
  spire(kit, ring(rx, zc, 7.9, 4, Math.PI / 4), wallH + 6.4, wallH + 8.6, "roof");
  kit.tint(ABBEY_STONE, 0.05);
  for (const [px, pz] of [
    [crossW, n0],
    [crossE, n0],
    [crossW, n1],
    [crossE, n1],
  ])
    pinnacle(kit, px, pz, wallH + 6.4, 0.55, 4.4, true);
  // West front: Hawksmoor and James's towers (68 m real, 49 m here). DC42,
  // after Westminster_Abbey1.jpg: each tower steps through six stages
  // marked by belt courses, with stepped clasping buttresses at the corners
  // ending in tall crocketed pinnacles, paired belfry lights under gabled
  // hoods, and in the stage below them the clock (north tower, west face)
  // or a roundel (south tower) in a moulded frame with a small pediment.
  // Between the towers the central wall stands 1.6 m back: the great west
  // window in two moulded orders, a band of ten niches with figures, and a
  // deep portal of four orders in a porch flush with the tower fronts.
  const xF = westX - 8.6, // tower fronts and porch face (collision line)
    xC = westX - 7.0; // the central wall behind the porch
  const towerRows = [
    [ROW.ASHLAR, 3],
    [ROW.ABBEY, 8.4],
    [ROW.BLIND, 6],
    [ROW.CLERE, 8.6],
    [ROW.ASHLAR, 6.6],
    [ROW.BELFRY, 8.4],
    [ROW.PARAPET, 1.6],
  ]; // 42.6
  const clockY = 3 + 8.4 + 6 + 8.6 + 3.3; // centre of the clock stage
  for (const [z0, z1] of [
    [a0 - 1.2, n0 + 0.4],
    [n1 - 0.4, a1 + 1.2],
  ]) {
    const north = z0 < zc;
    const tx0 = xF,
      tx1 = westX,
      zm = (z0 + z1) / 2;
    const tt = block(kit, tx0, z0, tx1, z1, 0, towerRows, { bay: 2.9, cap: false });
    for (const y of [3, 11.4, 17.4, 26, 32.6]) belt(kit, tx0, z0, tx1, z1, y);
    for (const [px, pz] of [
      [tx0, z0],
      [tx1, z0],
      [tx0, z1],
      [tx1, z1],
    ]) {
      steppedPier(kit, px, pz, [
        [0.7, 0, 17.4],
        [0.6, 17.4, 32.6],
        [0.5, 32.6, tt],
      ]);
      pinnacle(kit, px, pz, tt, 0.68, 8.4, true);
    }
    flat(kit, tx0, z0, tx1, z1, tt - 0.2);
    kit.tint(ABBEY_STONE, 0.05);
    // Gabled hoods over the belfry lights (one per texture bay), and a
    // small pinnacle mid-parapet on each face.
    for (const [nx, nz, fx, fz, len] of [
      [-1, 0, tx0, zm, z1 - z0],
      [1, 0, tx1, zm, z1 - z0],
      [0, -1, (tx0 + tx1) / 2, z0, tx1 - tx0],
      [0, 1, (tx0 + tx1) / 2, z1, tx1 - tx0],
    ]) {
      const bays = Math.max(1, Math.round(len / 2.9)),
        bw = len / bays;
      for (let i = 0; i < bays; i++) {
        const u = -len / 2 + bw * (i + 0.5);
        hood(kit, nx, nz, fx + nz * u, fz - nx * u, 38.4, bw * 0.68, 2.9);
      }
      if (!kit.mobile) pinnacle(kit, fx + nx * 0.12, fz + nz * 0.12, tt, 0.28, 3.2, false);
    }
    const M = onWall(-1, 0, tx0, 0, zm);
    roundFrame(kit, M, 3.9, 1.62, 0.22, clockY);
    gablet(kit, M, 0, clockY + 1.95, 4.3, 1.1, 0.3);
    if (north) {
      plaque(kit, "abbeyDial", tx0, clockY, zm, -1, 0, 3.3, 3.3, 0.06);
      abbeyDials.push({ x: tx0 - 0.1 + ABBEY_SHIFT, y: clockY, z: zm, nx: -1, nz: 0, s: 0.47, gold: true });
    } else plaque(kit, "rose", tx0, clockY, zm, -1, 0, 3.0, 3.0, 0.06);
  }
  const midZ0 = n0 - 0.2,
    midZ1 = n1 + 0.2,
    gap0 = n0 + 0.4, // inner faces of the towers
    gap1 = n1 - 0.4;
  wall(kit, xC, midZ0, xC, midZ1, 0, [[ROW.ASHLAR, wallH], [ROW.PARAPET, 1.4]], 3);
  gableEnd(kit, [xC, wallH + 1.4, midZ0], [xC, wallH + 1.4, midZ1], [xC, wallH + 6.6, zc]);
  flat(kit, xC, midZ0, westX, midZ1, wallH + 1.4);
  // Gable coping and the cross on the apex.
  beam(kit, [xC - 0.12, wallH + 1.4, gap0], [xC - 0.12, wallH + 6.75, zc], 0.32, 0.32);
  beam(kit, [xC - 0.12, wallH + 6.75, zc], [xC - 0.12, wallH + 1.4, gap1], 0.32, 0.32);
  stoneSolid(kit, new T.BoxGeometry(0.28, 1.8, 0.28), new T.Matrix4().makeTranslation(xC - 0.12, wallH + 7.6, zc));
  stoneSolid(kit, new T.BoxGeometry(0.28, 0.28, 1.1), new T.Matrix4().makeTranslation(xC - 0.12, wallH + 7.95, zc));
  // Great west window in two moulded orders (9.0 to 22.4 m).
  const W = onWall(-1, 0, xC, 0, zc);
  plaque(kit, "great", xC, 15.4, zc, -1, 0, 6.4, 12.4, 0.06);
  archRing(kit, W, 7.1, 12.9, 6.2, 12.45, 0.42, seg, 9.0, 0.8);
  archRing(kit, W, 7.9, 13.4, 7.1, 12.9, 0.22, seg, 9.0, 0.92);
  // Band of ten niches over the porch, figures on desktop.
  string(kit, xC, gap0, xC, gap1, 8.95, 0.24, 0.26);
  for (let i = 0; i < 10; i++) {
    const z = gap0 + 0.6 + (i * (gap1 - gap0 - 1.2)) / 9;
    archPanel(kit, xC, 7.25, z, -1, 0, 0.56, 1.5, [0.2, 0.18, 0.16]);
    if (kit.mobile) continue;
    stoneSolid(kit, new T.CylinderGeometry(0.13, 0.17, 1.0, 5), new T.Matrix4().makeTranslation(xC - 0.2, 7.8, z));
    stoneSolid(kit, new T.SphereGeometry(0.1, 5, 3), new T.Matrix4().makeTranslation(xC - 0.2, 8.42, z));
  }
  // The west porch: a slab flush with the tower fronts, pierced by the
  // outer order of the portal.
  const door = portal(kit, -1, 0, xC, zc, 2.8, 4.9, kit.mobile ? 3 : 4, 0.34, xC - xF, seg);
  archSlab(kit, W, gap1 - gap0, 7.0, [{ cx: 0, ...door }], xC - xF, seg);
  beam(kit, [xF - 0.1, 7.0, gap0], [xF - 0.1, 7.0, gap1], 0.3, 0.3);
  // Chevet: polygonal apse with radiating chapels.
  const apse = [];
  for (let i = 0; i <= 5; i++) {
    const a = -Math.PI / 2 + (i / 5) * Math.PI;
    apse.push([choirE + Math.cos(a) * nave, zc + Math.sin(a) * nave]);
  }
  for (let i = 0; i < apse.length - 1; i++) {
    const [x0, z0] = apse[i + 1],
      [x1, z1] = apse[i];
    wall(kit, x0, z0, x1, z1, 0, vessel, 3, i);
    kit.tri("roof", [x0, wallH, z0], [x1, wallH, z1], [choirE, wallH + 6.2, zc], [0, 0, 1, 0, 0.5, 2]);
    kit.tint(ABBEY_STONE, 0.05);
    const mx = (x0 + x1) / 2,
      mz = (z0 + z1) / 2;
    const dx = mx - choirE,
      dz = mz - zc,
      l = Math.hypot(dx, dz);
    const chapel = ring(choirE + (dx / l) * (nave + 3.2), zc + (dz / l) * (nave + 3.2), 2.8, kit.sides, Math.atan2(dz, dx));
    prism(kit, chapel, 0, aisleRows);
    spire(kit, chapel, aisleH, aisleH + 2.6, "roof");
    kit.tint(ABBEY_STONE, 0.05);
  }
  // Ambulatory walls joining the aisles to the chapels.
  // Henry VII's Lady Chapel: lower, richly panelled, polygonal turrets with
  // cupolas between the bays, its own flying buttresses.
  kit.tint(0xcfc6b0, 0.04);
  const hx0 = -62.4,
    hx1 = -50.6,
    hz0 = zc - 7,
    hz1 = zc + 7;
  block(kit, hx0, hz0, hx1, hz1, 0, [[ROW.ASHLAR, 2], [ROW.TUDOR, 7.6], [ROW.TUDOR, 6.4], [ROW.PARAPET, 1.4]], { bay: 2.95, skip: "E", cap: false });
  pitched(kit, hx0, hz0, hx1, hz1, 17.4, 3.6, "x", 0);
  kit.tint(0xcfc6b0, 0.04);
  const he = [];
  for (let i = 0; i <= 4; i++) {
    const a = -Math.PI / 2 + (i / 4) * Math.PI;
    he.push([hx1 + Math.cos(a) * 7, zc + Math.sin(a) * 7]);
  }
  for (let i = 0; i < he.length - 1; i++) {
    const [x0, z0] = he[i + 1],
      [x1, z1] = he[i];
    wall(kit, x0, z0, x1, z1, 0, [[ROW.ASHLAR, 2], [ROW.TUDOR, 7.6], [ROW.TUDOR, 6.4], [ROW.PARAPET, 1.4]], 2.95, i);
    kit.tri("roof", [x0, 17.4, z0], [x1, 17.4, z1], [hx1, 21, zc], [0, 0, 1, 0, 0.5, 1.6]);
    kit.tint(0xcfc6b0, 0.04);
  }
  const cupola = (x, z) => {
    const pts = ring(x, z, 0.85, kit.sides, Math.PI / 8);
    prism(kit, pts, 0, [
      [ROW.BLIND, 9],
      [ROW.SLIT, 9.6],
    ]);
    const dome = new T.SphereGeometry(0.95, kit.sides, 4, 0, TAU, 0, Math.PI / 2);
    kit.add("facade", dome, new T.Matrix4().makeScale(1, 1.6, 1).setPosition(x, 18.6, z));
    kit.add("metal", new T.ConeGeometry(0.2, 1.1, 4), new T.Matrix4().makeTranslation(x, 20.6, z), { metal: "gold" });
  };
  for (let x = hx0 + 2.95; x < hx1; x += 2.95) {
    cupola(x, hz0 - 0.5);
    cupola(x, hz1 + 0.5);
  }
  for (const [x, z] of he) cupola(x + (x - hx1) * 0.08, z + (z - zc) * 0.08);
  // Cloisters and the octagonal Chapter House on the south side.
  kit.tint(0xb3ad9d, 0.05);
  block(kit, -130, a1, -101, a1 + 4.6, 0, [[ROW.ABBEY, 6], [ROW.PARAPET, 1]], { bay: 3 });
  block(kit, -130, a1 + 17.4, -101, a1 + 22, 0, [[ROW.ABBEY, 6], [ROW.PARAPET, 1]], { bay: 3 });
  block(kit, -130, a1 + 4.6, -125.4, a1 + 17.4, 0, [[ROW.ABBEY, 6], [ROW.PARAPET, 1]], { bay: 3 });
  block(kit, -105.6, a1 + 4.6, -101, a1 + 17.4, 0, [[ROW.ABBEY, 6], [ROW.PARAPET, 1]], { bay: 3 });
  const ch = ring(-84, 187, 5.6, 8, Math.PI / 8);
  const chTop = prism(kit, ch, 0, [[ROW.ASHLAR, 3], [ROW.CLERE, 9], [ROW.PARAPET, 1.2]]);
  spire(kit, ch, chTop, chTop + 4.4, "roof");
  kit.tint(0xb3ad9d, 0.05);
  for (const [px, pz] of ring(-84, 187, 6.6, 8, Math.PI / 8)) buttress(kit, px, pz, (px + 84) / 6.6, (pz - 187) / 6.6, 0, chTop - 1, 2.4, 0.45);
  // St Margaret's Church, between the Abbey and Parliament Square:
  // Perpendicular nave and aisles, west tower.
  kit.tint(0xc4b9a0, 0.04);
  const sm = { x0: -88, x1: -67, z0: 115, z1: 126 };
  block(kit, sm.x0, sm.z0, sm.x1, sm.z1, 0, [[ROW.ASHLAR, 2.2], [ROW.TUDOR, 7], [ROW.PARAPET, 1.2]], { bay: 3, cap: false });
  pitched(kit, sm.x0, sm.z0, sm.x1, sm.z1, 10.4, 2.6, "x", 0);
  kit.tint(0xc4b9a0, 0.04);
  const smt = block(kit, sm.x0 - 6.4, 117.3, sm.x0, 123.7, 0, [[ROW.ASHLAR, 3], [ROW.BLIND, 6], [ROW.SLIT, 6], [ROW.BELFRY, 3.6], [ROW.PARAPET, 1.2]], { bay: 3.2 });
  for (const [px, pz] of [
    [sm.x0 - 6.4, 117.3],
    [sm.x0, 117.3],
    [sm.x0 - 6.4, 123.7],
    [sm.x0, 123.7],
  ])
    pinnacle(kit, px, pz, smt, 0.45, 3.4, true);
  plaque(kit, "dial", sm.x0 - 3.2, 14.2, 117.3, 0, -1, 1.7, 1.7, 0.04);
  plaque(kit, "great", sm.x1, 6.8, 120.5, 1, 0, 4.4, 7.6, 0.05);
  return abbeyDials;
}

// ---------------------------------------------------------------------------
// New Palace Yard: the forecourt west of the Elizabeth Tower, closed to
// Bridge Street and St Margaret Street by tall black railings with gilded
// tips on a stone dwarf wall, stone piers and the Carriage Gates. In
// December 2026 it holds Parliament's Christmas tree, a 40 ft Sitka spruce
// felled in Kielder Forest (ITV, 2026-11-20) and lit once it is in place.
// review/dc32-WEST.md lists what is checked and what is judged.

const BLACK_IRON = [0.055, 0.058, 0.065];
const YARD = { x0: -15, x1: 21.8, z0: 69.9, z1: 102.4 };
const KIELDER = { x: 13.6, z: 80.6, h: 9.4, r: 3.3 };

function railRun(kit, x0, z0, x1, z1, { gap = [], height = 2.5 } = {}) {
  const len = Math.hypot(x1 - x0, z1 - z0),
    dx = (x1 - x0) / len,
    dz = (z1 - z0) / len,
    yaw = Math.atan2(-dz, dx);
  const step = kit.mobile ? 0.3 : 0.19;
  // Open four-sided bars and spear tips: nothing below or inside is seen.
  const bar = new T.CylinderGeometry(0.03, 0.03, 1, 4, 1, true),
    tip = new T.ConeGeometry(0.055, 0.2, 4, 1, true),
    rail = new T.BoxGeometry(1, 0.07, 0.06);
  const inGap = (s) => gap.some(([a, b]) => s > a && s < b);
  const m = new T.Matrix4(),
    q = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), yaw);
  // Dwarf wall with a coping.
  kit.tint(0xc8bb9e, 0.02);
  let s0 = 0;
  const cuts = [...gap.map(([a, b]) => [a, b]), [len, len]];
  for (const [a, b] of cuts) {
    if (a - s0 > 0.1) {
      const cx = x0 + dx * (s0 + a) * 0.5,
        cz = z0 + dz * (s0 + a) * 0.5;
      m.compose(new T.Vector3(cx, 0.28, cz), q, new T.Vector3(a - s0, 0.56, 0.5));
      kit.add("facade", new T.BoxGeometry(1, 1, 1), m, { row: ROW.ASHLAR, uScale: 0.3 });
      // Iron rails, low and high.
      for (const y of [0.78, height - 0.32]) {
        m.compose(new T.Vector3(cx, y, cz), q, new T.Vector3(a - s0, 1, 1));
        kit.add("metal", rail, m, { metal: "iron", colour: BLACK_IRON });
      }
    }
    s0 = b;
  }
  for (let s = step / 2; s < len; s += step) {
    if (inGap(s)) continue;
    const x = x0 + dx * s,
      z = z0 + dz * s;
    m.compose(new T.Vector3(x, 0.56 + (height - 0.56) / 2, z), q, new T.Vector3(1, height - 0.56, 1));
    kit.add("metal", bar, m, { metal: "iron", colour: BLACK_IRON });
    kit.add("metal", tip, new T.Matrix4().makeTranslation(x, height + 0.1, z), { metal: "gold" });
  }
}

function yardPier(kit, x, z, h, lantern) {
  kit.tint(0xcdbf9f, 0.03);
  block(kit, x - 0.5, z - 0.5, x + 0.5, z + 0.5, 0, [[ROW.ASHLAR, h]], { bay: 2, cap: false });
  kit.add("facade", new T.BoxGeometry(1.25, 0.25, 1.25), new T.Matrix4().makeTranslation(x, h + 0.12, z));
  kit.add("facade", new T.ConeGeometry(0.75, 0.7, 4, 1), new T.Matrix4().makeRotationY(Math.PI / 4).setPosition(x, h + 0.6, z));
  if (!lantern) {
    kit.add("metal", new T.OctahedronGeometry(0.16, 0), new T.Matrix4().makeScale(1, 1.8, 1).setPosition(x, h + 1.1, z), { metal: "gold" });
    return;
  }
  // Cast-iron lamp standard with a glazed lantern, lit after dark.
  kit.add("metal", new T.CylinderGeometry(0.07, 0.11, 1.6, 6), new T.Matrix4().makeTranslation(x, h + 1.6, z), { metal: "iron" });
  kit.add("ornament", new T.CylinderGeometry(0.26, 0.2, 0.62, 6, 1, true), new T.Matrix4().makeTranslation(x, h + 2.7, z), { orn: "glow" });
  kit.add("metal", new T.ConeGeometry(0.36, 0.42, 6), new T.Matrix4().makeTranslation(x, h + 3.22, z), { metal: "iron" });
  kit.add("metal", new T.OctahedronGeometry(0.1, 0), new T.Matrix4().makeScale(1, 2, 1).setPosition(x, h + 3.55, z), { metal: "gold" });
  kit.add("metal", new T.TorusGeometry(0.26, 0.03, 4, 8), new T.Matrix4().makeRotationX(Math.PI / 2).setPosition(x, h + 2.38, z), { metal: "gold" });
}

function newPalaceYard(kit) {
  kit.use("north");
  const { x0, x1, z0, z1 } = YARD;
  // Bridge Street side (north), from the corner to the tower.
  railRun(kit, x0, z0, x1, z0, { gap: [[24.2, 29.4]] });
  for (const x of [x0 + 9, x0 + 18, x0 + 34]) yardPier(kit, x, z0, 2.9, false);
  // Members' entrance gate opposite Portcullis House, between lamp piers.
  for (const x of [x0 + 23.6, x0 + 30]) yardPier(kit, x, z0, 3.3, true);
  // St Margaret Street side (west) with the Carriage Gates.
  railRun(kit, x0, z0, x0, z1, { gap: [[6.4, 13.2]] });
  for (const z of [z0 + 20, z0 + 28]) yardPier(kit, x0, z, 2.9, false);
  for (const z of [z0 + 5.8, z0 + 13.8]) yardPier(kit, x0, z, 3.6, true);
  yardPier(kit, x0, z0, 3.3, true);
  // Carriage Gates: two black leaves with a gilded crown rail.
  const m = new T.Matrix4();
  for (const [a, b] of [
    [z0 + 6.4, z0 + 9.7],
    [z0 + 9.9, z0 + 13.2],
  ]) {
    for (let z = a + 0.1; z < b; z += kit.mobile ? 0.28 : 0.14)
      kit.add("metal", new T.BoxGeometry(0.05, 2.9, 0.05), m.makeTranslation(x0, 1.45, z), { metal: "iron", colour: BLACK_IRON });
    for (const y of [0.25, 1.2, 2.85]) kit.add("metal", new T.BoxGeometry(0.08, 0.09, b - a), m.makeTranslation(x0, y, (a + b) / 2), { metal: y > 2 ? "gold" : "iron", colour: y > 2 ? undefined : BLACK_IRON });
    kit.add("metal", new T.TorusGeometry(0.5, 0.05, 4, 12), m.makeRotationY(Math.PI / 2).setPosition(x0, 2.0, (a + b) / 2), { metal: "gold" });
  }
}

// The Kielder spruce: tiered, drooping Sitka boughs with warm-white bulbs
// hung on them. Foliage is its own small mesh; the bulbs share the lit
// ornament draw.
function kielderTree(kit) {
  kit.use("north");
  const { x, z, h: H, r: R } = KIELDER;
  const rand = rng(2611);
  const leaf = new Bucket();
  const tiers = kit.mobile ? 9 : 15,
    seg = kit.mobile ? 8 : 12;
  const putGeom = (g, px, py, pz, c) => {
    const pos = g.attributes.position,
      nor = g.attributes.normal,
      base = leaf.count;
    for (let i = 0; i < pos.count; i++) {
      leaf.p.push(pos.getX(i) + px, pos.getY(i) + py, pos.getZ(i) + pz);
      leaf.n.push(nor.getX(i), nor.getY(i), nor.getZ(i));
      leaf.uv.push(0, 0);
      const k = 0.8 + 0.4 * Math.min(1, Math.max(0, pos.getY(i) + 0.5));
      leaf.c.push(c[0] * k, c[1] * k, c[2] * k);
    }
    for (let i = 0; i < g.index.count; i++) leaf.i.push(base + g.index.getX(i));
  };
  // Trunk and a low timber collar where it is set into the ground.
  putGeom(new T.CylinderGeometry(0.16, 0.24, 2.2, 6), x, 1.1, z, [0.24, 0.17, 0.11]);
  putGeom(new T.CylinderGeometry(0.9, 1.0, 0.45, 8), x, 0.22, z, [0.2, 0.14, 0.09]);
  const bulbs = [];
  for (let t = 0; t < tiers; t++) {
    const f = t / tiers,
      y0 = 1.4 + f * (H - 2.2),
      r = R * Math.pow(1 - f, 1.05) * (0.88 + rand() * 0.18) + 0.25,
      th = (H - 1.4) / tiers + 0.95;
    const g = new T.ConeGeometry(r, th, seg, 2, true);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const yy = p.getY(i);
      if (yy < -th / 2 + 0.01) {
        const j = 0.78 + rand() * 0.42;
        p.setXYZ(i, p.getX(i) * j, yy - 0.15 - rand() * 0.45, p.getZ(i) * j);
      } else if (yy < th / 2 - 0.01) p.setXYZ(i, p.getX(i) * (0.9 + rand() * 0.22), yy, p.getZ(i) * (0.9 + rand() * 0.22));
    }
    g.computeVertexNormals();
    const shade = 0.75 + rand() * 0.35;
    putGeom(g, x, y0 + th / 2, z, [0.07 * shade, 0.16 * shade, 0.085 * shade]);
    // Bulbs on the outer edge of this tier, along the drooping bough tips.
    const nb = Math.round((kit.mobile ? 11 : 22) * (r / R) + 2);
    for (let k = 0; k < nb; k++) {
      const a = rand() * TAU,
        rr = r * (0.82 + rand() * 0.16),
        yy = y0 + th * (0.08 + rand() * 0.32);
      bulbs.push([x + Math.cos(a) * rr, yy - (rr / r) * 0.2, z + Math.sin(a) * rr]);
    }
  }
  putGeom(new T.ConeGeometry(0.14, 1.0, 5), x, H + 0.35, z, [0.07, 0.16, 0.085]);
  const bg = new T.OctahedronGeometry(kit.mobile ? 0.17 : 0.13, 0);
  for (const [bx, by, bz] of bulbs) kit.add("ornament", bg, new T.Matrix4().makeTranslation(bx, by, bz), { orn: "glow" });
  return leaf;
}

function leanTo(kit, x0, x1, zOut, zIn, yOut, yIn) {
  // Slope from the aisle wall (zOut, yOut) up to the clerestory (zIn, yIn).
  const s = 1 / 2.2,
    sl = Math.hypot(yIn - yOut, zIn - zOut) * s;
  if (zOut < zIn) kit.quad("roof", [x0, yOut, zOut], [x0, yIn, zIn], [x1, yIn, zIn], [x1, yOut, zOut], [x0 * s, 0, x0 * s, sl, x1 * s, sl, x1 * s, 0]);
  else kit.quad("roof", [x1, yOut, zOut], [x1, yIn, zIn], [x0, yIn, zIn], [x0, yOut, zOut], [x1 * s, 0, x1 * s, sl, x0 * s, sl, x0 * s, 0]);
}

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------
function facadeMaterial(tex, uniforms) {
  const m = new T.MeshStandardMaterial({
    map: texture(tex.albedo, true),
    normalMap: texture(tex.normal, false),
    emissiveMap: texture(tex.emissive, true),
    emissive: 0xffc77a,
    emissiveIntensity: 1.25,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0,
  });
  m.normalScale.set(0.9, 0.9);
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWestPos;\nvarying vec3 vWestN;")
      .replace(
        "#include <worldpos_vertex>",
        "#include <worldpos_vertex>\n  vWestPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  vWestN = normalize(mat3(modelMatrix) * objectNormal);",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vWestPos;
varying vec3 vWestN;
uniform float uLit;
uniform float uFlood;
float westHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `{
    vec4 glow = texture2D(emissiveMap, vEmissiveMapUv);
    // One lighting state per window: bay index, storey, wall.
    vec3 cell = vec3(floor(vEmissiveMapUv.x), floor(vWestPos.y / 4.4), floor((vWestPos.x + vWestPos.z * 1.7) / 9.0) + floor(vWestN.x * 2.0 + vWestN.z * 5.0));
    float h = westHash(cell);
    // Request 26: limestone variation. Block-to-block tone (courses
    // staggered, fading out with distance so it never shimmers) and broad
    // weathering patches, darker at the foot of the walls.
    vec3 sp = (vWestPos - vWestN * 0.05) * vec3(1.0 / 0.9, 1.0 / 0.45, 1.0 / 0.9);
    sp.xz += 0.5 * mod(floor(sp.y), 2.0);
    float stoneV = westHash(floor(sp)) - 0.5;
    float broad = westHash(floor((vWestPos - vWestN * 0.05) * vec3(0.16, 0.1, 0.16))) - 0.5;
    float stoneNear = 1.0 - smoothstep(50.0, 150.0, length(vViewPosition));
    diffuseColor.rgb *= (1.0 + stoneV * 0.12 * stoneNear + broad * 0.07) * mix(0.86, 1.0, smoothstep(0.0, 5.0, vWestPos.y));
    // Request 26 (second pass): Parliament's limestone toward a cool taupe
    // (rain-darkened at dusk), not a flat yellow; churches keep their tone.
    float churchTone = 1.0 - step(-36.0, vWestPos.x);
    float stoneLum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
    diffuseColor.rgb = mix(diffuseColor.rgb, stoneLum * vec3(1.02, 0.97, 0.9), 0.38 * (1.0 - churchTone));
    // Rooms facing Westminster Bridge and the north river front are more
    // often lit and a little warmer: the view the player arrives at.
    float bridgeSide = step(20.0, vWestPos.x) * (1.0 - smoothstep(128.0, 140.0, vWestPos.z));
    float lit = step(h, uLit * (1.0 + 0.55 * bridgeSide));
    vec3 warm = mix(vec3(1.0, 0.78, 0.5), vec3(1.0, 0.92, 0.78), westHash(cell + 7.1));
    warm *= 1.0 + 0.2 * bridgeSide;
    // Churches (the Abbey and St Margaret's, west of x = -46): every window
    // glows faintly through stained glass instead of rooms being lit.
    float church = 1.0 - step(-36.0, vWestPos.x);
    lit = mix(lit, 1.0, church);
    warm = mix(warm, vec3(0.85, 0.66, 0.46), church);
    totalEmissiveRadiance *= glow.rgb * warm * mix(0.02, mix(0.75 + 0.5 * westHash(cell + 3.3), 0.06 + 0.08 * westHash(cell + 5.0), church), lit);
    // DC42: Abbey glass only (z 130..198 leaves out St Margaret's and the
    // Jewel Tower): deep, cool, slightly glossy and dim, with per-window and
    // per-patch variation, instead of the warm glow that read as brown doors.
    float abbey = church * step(130.0, vWestPos.z) * (1.0 - step(198.0, vWestPos.z));
    float pane = smoothstep(0.03, 0.3, glow.r) * abbey;
    float pv = westHash(vec3(floor(vEmissiveMapUv.x * 6.0), floor(vEmissiveMapUv.y * 66.0), cell.z));
    vec3 deep = mix(vec3(0.010, 0.016, 0.031), vec3(0.013, 0.021, 0.025), westHash(cell + 9.2));
    deep *= (0.8 + 0.4 * pv) * mix(0.55, 1.0, glow.r); // patches; leading between quarries
    diffuseColor.rgb = mix(diffuseColor.rgb, deep, pane);
    roughnessFactor = mix(roughnessFactor, 0.4, pane);
    vec3 jewel = mix(vec3(0.16, 0.26, 0.55), vec3(0.42, 0.16, 0.2), step(0.86, pv));
    jewel = mix(jewel, vec3(0.46, 0.36, 0.12), step(0.95, pv));
    totalEmissiveRadiance = mix(totalEmissiveRadiance, glow.rgb * jewel * (0.004 + 0.05 * uFlood), abbey);
    // Floodlighting from below, warm, strongest on the lower storeys and
    // on faces turned to the river.
    float side = 1.0 - abs(vWestN.y);
    // The river front is lit from the Thames; the Elizabeth Tower is lit on
    // every face to the belfry, and the Abbey from Parliament Square and
    // Broad Sanctuary (north and west fronts).
    float face = 0.35 + 0.65 * smoothstep(-0.2, 1.0, vWestN.x);
    face = mix(face, 0.5 + 0.5 * smoothstep(-0.2, 0.9, max(-vWestN.z, -vWestN.x)), church);
    float tower = 1.0 - step(6.5, length(vWestPos.xz - vec2(27.2, 75.8)));
    // Request 26 (second pass): selective flood. Each tower face takes a
    // different share (river face brightest, west face in shade) so the
    // corners read; the palace is lit at its foot and falls off upward; the
    // tower shaft fades up from its plinth and is picked out again at the
    // clock stage. Light is a paler sodium-white, not gold.
    float towerFace = 0.62 + 0.38 * vWestN.x - 0.14 * abs(vWestN.z);
    face = mix(face, towerFace, tower);
    float palaceFade = 0.25 + 0.75 * (1.0 - smoothstep(2.0, 20.0, vWestPos.y));
    float towerFade = 0.3 + 0.7 * (1.0 - smoothstep(3.0, 30.0, vWestPos.y)) + 0.45 * smoothstep(31.0, 34.0, vWestPos.y) * (1.0 - smoothstep(44.0, 47.0, vWestPos.y));
    float churchFade = 0.7 + 0.3 * (1.0 - smoothstep(10.0, 60.0, vWestPos.y));
    float fade = mix(mix(palaceFade, churchFade, church), towerFade, tower);
    float flood = uFlood * side * face * fade * (1.0 + 0.25 * church);
    totalEmissiveRadiance += diffuseColor.rgb * mix(vec3(1.0, 0.86, 0.66), vec3(1.0, 0.8, 0.52), church) * flood * (1.0 - glow.r * 0.8);
  }`,
      );
  };
  m.customProgramCacheKey = () => "london-west-facade";
  return m;
}

function metalMaterial() {
  // Metalness and roughness from a 2x1 map: left texel painted iron, right
  // texel gilding.
  const c = canvas(2, 1);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "rgb(0,150,70)"; // g roughness 0.59, b metalness 0.27
  ctx.fillRect(0, 0, 1, 1);
  ctx.fillStyle = "rgb(0,90,160)"; // roughness 0.35, metalness 0.63
  ctx.fillRect(1, 0, 1, 1);
  const t = new T.CanvasTexture(c);
  t.magFilter = t.minFilter = T.NearestFilter;
  t.generateMipmaps = false;
  return new T.MeshStandardMaterial({ vertexColors: true, roughnessMap: t, metalnessMap: t, roughness: 1, metalness: 1, envMapIntensity: 1.4 });
}

// ---------------------------------------------------------------------------
// Clock
// ---------------------------------------------------------------------------
const londonTime = (() => {
  let fmt = null;
  try {
    fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23" });
  } catch {
    fmt = null;
  }
  return () => {
    const d = new Date();
    if (!fmt) return [d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()];
    const parts = fmt.formatToParts(d);
    const get = (type) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    return [get("hour"), get("minute"), get("second")];
  };
})();

function makeHands(dials) {
  // Blades with a pierced Gothic tip; hour 2.0 m, minute 3.2 m (8.75 ft and
  // 14 ft real, scaled to the dial). Prussian blue as restored.
  const blade = (len, w) => {
    const s = new T.Shape();
    s.moveTo(-w * 0.5, -len * 0.18);
    s.lineTo(w * 0.5, -len * 0.18);
    s.lineTo(w * 0.32, len * 0.72);
    s.lineTo(w * 0.9, len * 0.8);
    s.lineTo(0, len);
    s.lineTo(-w * 0.9, len * 0.8);
    s.lineTo(-w * 0.32, len * 0.72);
    s.closePath();
    return new T.ShapeGeometry(s);
  };
  // Per-dial colour and size (DC42): Elizabeth Tower Prussian blue at full
  // size; the Abbey clock (d.gold, d.s) gilded and smaller. Same two draws.
  const mat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.3, side: T.DoubleSide });
  const hour = new T.InstancedMesh(blade(1.75, 0.34), mat, dials.length);
  const minute = new T.InstancedMesh(blade(2.55, 0.22), mat, dials.length);
  hour.frustumCulled = minute.frustumCulled = false;
  const blue = new T.Color(0x1f355f),
    gold = new T.Color(0xd2a74c);
  dials.forEach((d, i) => {
    hour.setColorAt(i, d.gold ? gold : blue);
    minute.setColorAt(i, d.gold ? gold : blue);
  });
  const m = new T.Matrix4(),
    q = new T.Quaternion(),
    qz = new T.Quaternion(),
    pos = new T.Vector3(),
    one = new T.Vector3(1, 1, 1),
    zAxis = new T.Vector3(0, 0, 1);
  const set = () => {
    const [h, mi, s] = londonTime();
    const minuteA = ((mi + s / 60) / 60) * TAU,
      hourA = (((h % 12) + mi / 60) / 12) * TAU;
    dials.forEach((d, i) => {
      // Face the dial normal; clockwise as seen from outside.
      q.setFromUnitVectors(zAxis, new T.Vector3(d.nx, 0, d.nz));
      for (const [mesh, a, out] of [
        [hour, hourA, 0.06],
        [minute, minuteA, 0.12],
      ]) {
        qz.setFromAxisAngle(zAxis, -a);
        pos.set(d.x + d.nx * out, d.y, d.z + d.nz * out);
        m.compose(pos, q.clone().multiply(qz), one.setScalar(d.s ?? 1));
        mesh.setMatrixAt(i, m);
      }
    });
    hour.instanceMatrix.needsUpdate = minute.instanceMatrix.needsUpdate = true;
  };
  set();
  return { hour, minute, set };
}

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------
export function buildWest(scene, mobile = false) {
  const kit = createKit(mobile);
  const dials = elizabethTower(kit);
  riverFront(kit);
  innerPalace(kit);
  newPalaceYard(kit);
  const spruce = kielderTree(kit);
  victoriaTower(kit);
  dials.push(...abbey(kit)); // DC42: the Abbey clock shares the hand meshes

  const uniforms = { uLit: { value: 0.42 }, uFlood: { value: 0.32 } };
  const facadeTex = paintFacade(mobile ? 128 : 256);
  const roofTex = paintRoof(mobile ? 128 : 256);
  const ornTex = paintOrnament(mobile ? 512 : 1024);
  const materials = {
    facade: facadeMaterial(facadeTex, uniforms),
    roof: new T.MeshStandardMaterial({ map: roofTex.map, normalMap: roofTex.normalMap, color: 0xffffff, vertexColors: true, roughness: 0.62, metalness: 0.35 }),
    metal: metalMaterial(),
    ornament: new T.MeshStandardMaterial({
      map: texture(ornTex.albedo, true, false),
      emissiveMap: texture(ornTex.emissive, true, false),
      emissive: 0xffffff,
      emissiveIntensity: 1.1,
      vertexColors: true,
      roughness: 0.45,
      metalness: 0.1,
      alphaTest: 0.5,
      side: T.DoubleSide,
    }),
  };
  materials.roof.map.repeat.set(1, 1);
  const root = new T.Group();
  root.name = "london-west";
  let triangles = 0;
  for (const B of Object.values(kit.regions.abbey)) for (let i = 0; i < B.p.length; i += 3) B.p[i] += ABBEY_SHIFT;
  for (const name of REGIONS)
    for (const [kind, B] of Object.entries(kit.regions[name])) {
      if (!B.i.length) continue;
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(B.p, 3));
      g.setAttribute("normal", new T.Float32BufferAttribute(B.n, 3));
      g.setAttribute("uv", new T.Float32BufferAttribute(B.uv, 2));
      g.setAttribute("color", new T.Float32BufferAttribute(B.c, 3));
      g.setIndex(B.count > 65535 ? new T.Uint32BufferAttribute(B.i, 1) : new T.Uint16BufferAttribute(B.i, 1));
      g.computeBoundingSphere();
      const mesh = new T.Mesh(g, materials[kind]);
      mesh.name = `west-${name}-${kind}`;
      // Phones: only the stone casts (the roofs sit on it, so the shadow
      // shape barely changes) to save shadow-pass draws.
      mesh.castShadow = kind === "facade" || (kind === "roof" && !mobile);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      root.add(mesh);
      triangles += B.i.length / 3;
    }
  {
    // Parliament's Christmas tree (one draw): needles take a little of the
    // bulbs' warm light so the cone reads lit from a distance.
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(spruce.p, 3));
    g.setAttribute("normal", new T.Float32BufferAttribute(spruce.n, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(spruce.c, 3));
    g.setIndex(spruce.i);
    g.computeBoundingSphere();
    const mesh = new T.Mesh(g, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, emissive: 0x3a2208, emissiveIntensity: 0.55 }));
    mesh.name = "west-north-spruce";
    mesh.castShadow = !mobile;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    root.add(mesh);
    triangles += spruce.i.length / 3;
  }
  const hands = makeHands(dials);
  root.add(hands.hour, hands.minute);
  scene.add(root);

  // The clock keeps London time by itself: the arena does not call update()
  // for this builder, so the hands are refreshed (at most once a second)
  // whenever they are drawn.
  let lastSet = 0;
  hands.minute.onBeforeRender = () => {
    const now = performance.now();
    if (now - lastSet < 1000) return;
    lastSet = now;
    hands.set();
  };
  return {
    group: root,
    // Collision outlines in the shape arena.js accepts from builders.
    footprints: WEST_FOOTPRINTS.map((f) => prepare([f.x0, f.z0, f.x1, f.z0, f.x1, f.z1, f.x0, f.z1], { h: f.h, name: f.name })),
    triangles,
    /** Optional; the hands already follow London time on their own. */
    update() {
      lastSet = 0;
    },
    /** Warm floodlight on the stone, 0 (off, daylight) to about 0.6. */
    setFloodlight(k) {
      uniforms.uFlood.value = k;
    },
    /** Share of windows lit, 0..1. */
    setLitWindows(f) {
      uniforms.uLit.value = f;
    },
  };
}
