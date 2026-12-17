// DC14 LIFE: December street life round Republic Square.
//
// Traffic on the real street graph (one-way ring round the oval, two-way
// avenues, one-way narrow side streets), taxis, a police patrol with a light
// bar, a red sightseeing double-decker, pedestrians on pavements and
// footways, curbside shopfronts with Armenian signage, kiosks, a short row of
// New Year fair huts, lit snowflakes on lamp posts and garlands across the
// avenues.
//
// Everything is ONE BatchedMesh with one material and one canvas atlas, so the
// whole module costs one draw call (no shadow pass: vehicles carry a baked
// dark contact patch instead). Shopfronts and their signs vanish with the
// facade they hang on (destroyed, falling or cut away by the camera).
//
// Not every object is a verified fixture: the kiosks, fair huts, tourist
// information pavilion and the bus livery are representative of December
// Yerevan, placed on free pavement by rule, not surveyed positions.
//
// Contract: createStreetLife(scene, city) returns update(seconds, paused),
// seconds being the frame time. An optional third argument lists actors to
// yield to ({x, z} or Object3D); without it the dinosaur is found in the
// scene. update.reset() restores crushed props and cars; it also runs by
// itself when the city's destroyed buildings come back (replay). R26: a car
// is only flattened by a landed stomp (civil-contact.js emitStomp), never by
// the dinosaur walking onto it.

import * as T from "three";
import mapData from "./map-data.json";
import { contains, near, prepare } from "./footprint.js";
import { PLAY_RADIUS } from "./city.js";
import { lampSites } from "./street-furniture.js";
import * as PARK from "./parks.js";
import { vehicleModel } from "./parked-cars.js"; // PLAYER-19 TRAFFIC
// R26: the contact rules shared by every city's civilian traffic.
import * as civil from "./civil-contact.js";
import { FestLights, buildOrnament, curtain, WALK_GLOBE } from "./festive.js"; // PLAYER-22 FEST

const PHONE =
  typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
const COUNTS = PHONE
  ? { cars: 16, people: 34, shops: 34, snowflakes: 12, garlands: 5, huts: 5, kiosks: 4, curtains: 7 }
  : { cars: 28, people: 64, shops: 64, snowflakes: 22, garlands: 9, huts: 6, kiosks: 6, curtains: 10 };
// Cars live inside this radius; past it they are lost in the haze (city.js
// fades the city between PLAY_RADIUS + 20 and + 75) and come back elsewhere.
const REACH = PLAY_RADIUS + 34;
const PEOPLE_REACH = 190;
const SPAWN = { x: 10, z: 10, clear: 24 };
// F4: moving traffic keeps this far from the dinosaur (opening, play and
// sleep stay readable): routes avoid it and new cars never appear inside it.
// R26: a car already heading in brakes and stops short of it (no U-turn into
// the oncoming lane); see civil-contact.js for the shared contact rules.
const CLEAR = 24;

// The stone oval, as plazaGeometry() in city.js (and parked-cars.js).
const OVAL = {
  x: -5.5,
  z: 7.3,
  ax: 0.7 / Math.hypot(0.7, 0.71),
  az: 0.71 / Math.hypot(0.7, 0.71),
  halfWidth: 19,
  straight: 38,
};
function stadium(x, z) {
  const dx = x - OVAL.x,
    dz = z - OVAL.z;
  const along = dx * OVAL.ax + dz * OVAL.az,
    side = dx * OVAL.az - dz * OVAL.ax;
  const end = Math.max(-OVAL.straight, Math.min(OVAL.straight, along));
  return Math.hypot(along - end, side) - OVAL.halfWidth;
}

// Deterministic random, so every peer sees the same street at the start.
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ atlas */

const ATLAS = 1024;
function makeAtlas() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = ATLAS;
  const c = canvas.getContext("2d");
  const rects = {};
  let x = 0,
    y = 0,
    row = 0;
  const pad = 4;
  function region(name, w, h, draw) {
    if (x + w > ATLAS) {
      x = 0;
      y += row + pad;
      row = 0;
    }
    c.save();
    c.translate(x, y);
    c.beginPath();
    c.rect(0, 0, w, h);
    c.clip();
    draw(c, w, h);
    c.restore();
    // flipY: v = 0 is the bottom of the canvas.
    rects[name] = [
      (x + 1) / ATLAS,
      1 - (y + h - 1) / ATLAS,
      (x + w - 1) / ATLAS,
      1 - (y + 1) / ATLAS,
    ];
    x += w + pad;
    row = Math.max(row, h);
  }
  const font = (px, weight = 700) =>
    `${weight} ${px}px "Noto Sans Armenian", "Mshtakan", "Arian AMU", system-ui, sans-serif`;
  const text = (g, s, cx, cy, px, color, weight) => {
    g.font = font(px, weight);
    g.fillStyle = color;
    g.textAlign = "center";
    g.textBaseline = "middle";
    let size = px;
    while (g.measureText(s).width > g.canvas.width && size > 8) size--;
    g.fillText(s, cx, cy);
  };
  const fit = (g, s, cx, cy, px, maxW, color, weight = 700) => {
    let size = px;
    g.font = font(size, weight);
    while (g.measureText(s).width > maxW && size > 8) g.font = font(--size, weight);
    g.fillStyle = color;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(s, cx, cy);
  };

  region("white", 16, 16, (g, w, h) => {
    g.fillStyle = "#fff";
    g.fillRect(0, 0, w, h);
  });
  // Shop signs: original wording, everyday Yerevan trades.
  const SIGNS = [
    ["ԴԵՂԱՏՈՒՆ", "#1f7a46", "#fff", "cross"], // pharmacy
    ["ՍՈՒՐՃ", "#3b2418", "#f3d9a4", "cup"], // coffee
    ["ԾԱՂԻԿՆԵՐ", "#f4efe6", "#b0244a", "flower"], // flowers
    ["ՀԱՑ", "#8a4b1c", "#fff3d6", null], // bread
    ["ՄԹԵՐՔ", "#16365c", "#ffffff", null], // groceries
    ["ՔԱՂՑՐԵՂԵՆ", "#6d1630", "#ffd9e4", null], // sweets
    ["ԳՐԱԽԱՆՈՒԹ", "#1b1b1b", "#e8c66a", null], // bookshop
    ["ՀՈՒՇԱՆՎԵՐ", "#0f4f63", "#f4f1e8", null], // souvenirs
    ["ԿՈՆՅԱԿ ԵՎ ԳԻՆԻ", "#4a1220", "#e9c27b", null], // brandy and wine
    ["ԲԱՆԿ", "#0d2a4a", "#9fd3ff", null], // bank
    ["DRINKS WORLD", "#14213d", "#ffd166", null], // PLAYER-17: the theatre-corner shop
  ];
  rects.drinksSign = SIGNS.length - 1;
  SIGNS.forEach(([word, bg, fg, icon], i) =>
    region("sign" + i, 256, 56, (g, w, h) => {
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      g.strokeStyle = fg;
      g.globalAlpha = 0.35;
      g.lineWidth = 3;
      g.strokeRect(4, 4, w - 8, h - 8);
      g.globalAlpha = 1;
      let left = 0;
      if (icon) {
        left = 40;
        g.fillStyle = fg;
        if (icon === "cross") {
          g.fillRect(14, 22, 30, 12);
          g.fillRect(23, 13, 12, 30);
        } else if (icon === "cup") {
          g.fillRect(16, 20, 22, 20);
          g.fillRect(38, 24, 6, 10);
        } else {
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * Math.PI * 2;
            g.beginPath();
            g.arc(29 + Math.cos(a) * 8, 28 + Math.sin(a) * 8, 6, 0, 7);
            g.fill();
          }
        }
      }
      fit(g, word, (w + left) / 2, h / 2 + 1, 34, w - 24 - left, fg);
    }),
  );
  rects.signCount = SIGNS.length;
  // A lit shop window: shelves of goods behind glass.
  region("display", 128, 96, (g, w, h) => {
    g.fillStyle = "#2a2622";
    g.fillRect(0, 0, w, h);
    const r = seeded(7);
    for (let shelf = 0; shelf < 3; shelf++) {
      const sy = 14 + shelf * 28;
      g.fillStyle = "#c9b48e";
      g.fillRect(4, sy + 20, w - 8, 3);
      for (let gx = 6; gx < w - 10; gx += 8 + r() * 6) {
        const hue = Math.floor(r() * 360);
        g.fillStyle = `hsl(${hue},${40 + r() * 40}%,${45 + r() * 25}%)`;
        const gh = 8 + r() * 12;
        g.fillRect(gx, sy + 20 - gh, 5 + r() * 4, gh);
      }
    }
    // Glass sheen and mullion.
    g.fillStyle = "rgba(255,255,255,0.12)";
    g.beginPath();
    g.moveTo(10, 0);
    g.lineTo(40, 0);
    g.lineTo(10, h);
    g.lineTo(-20, h);
    g.fill();
    g.fillStyle = "#1a1a1a";
    g.fillRect(w / 2 - 2, 0, 4, h);
  });
  region("stripes", 64, 64, (g, w, h) => {
    for (let k = 0; k < 8; k++) {
      g.fillStyle = k % 2 ? "#ffffff" : "#9a9a9a";
      g.fillRect((k * w) / 8, 0, w / 8 + 1, h);
    }
  });
  region("taxi", 128, 40, (g, w, h) => {
    g.fillStyle = "#f6c400";
    g.fillRect(0, 0, w, h);
    for (let k = 0; k < 8; k++) {
      g.fillStyle = "#111";
      g.fillRect(k * 16 + (k % 2) * 0, k % 2 ? 0 : h - 8, 8, 8);
    }
    fit(g, "TAXI", w / 2, h / 2, 24, w - 10, "#111", 800);
  });
  // PLAYER-18 POLICE BEGIN atlas
  // PLAYER-18 POLICE: Yerevan patrol crossover livery (after the owner's
  // photo): white door panel with the blue Armenian word, red POLICE,
  // blue pinstripes and the red unit tab; rear quarter with the car
  // number; bumper pinstripes; a black turbine alloy wheel.
  const POLICE_BLUE = "#1f3f9a",
    POLICE_RED = "#d3202b";
  const pinstripes = (g, x0, x1, y0, n, gap, lw, slant = 0) => {
    g.fillStyle = POLICE_BLUE;
    for (let k = 0; k < n; k++) {
      const y = y0 + k * gap;
      g.beginPath();
      g.moveTo(x0 + slant * k, y);
      g.lineTo(x1, y);
      g.lineTo(x1, y + lw);
      g.lineTo(x0 + slant * k, y + lw);
      g.fill();
    }
  };
  region("policeDoor", 512, 104, (g, w, h) => {
    g.fillStyle = "#f5f6f7";
    g.fillRect(0, 0, w, h);
    fit(g, "ՈՍՏԻԿԱՆՈՒԹՅՈՒՆ", 210, 30, 34, 330, POLICE_BLUE, 800);
    // Unit tab after the word.
    g.fillStyle = POLICE_RED;
    g.fillRect(392, 14, 84, 32);
    fit(g, "1-02", 434, 31, 22, 70, "#ffffff", 800);
    // Red block and POLICE under the word's start.
    g.fillStyle = POLICE_RED;
    g.fillRect(36, 56, 18, 34);
    fit(g, "POLICE", 122, 74, 34, 116, POLICE_RED, 900);
    pinstripes(g, 194, w, 58, 4, 8, 4, 6);
    pinstripes(g, 0, 30, 58, 4, 8, 4);
    // Door seams.
    g.fillStyle = "rgba(20,24,30,0.55)";
    g.fillRect(268, 0, 2, h);
  });
  region("policeQuarter", 160, 56, (g, w, h) => {
    g.fillStyle = "#f5f6f7";
    g.fillRect(0, 0, w, h);
    pinstripes(g, 0, 70, 30, 4, 6, 3);
    g.strokeStyle = POLICE_BLUE;
    g.lineWidth = 3;
    g.beginPath();
    g.roundRect(84, 8, 66, 30, 8);
    g.stroke();
    fit(g, "1266", 117, 24, 22, 58, POLICE_BLUE, 800);
  });
  region("policeStripe", 96, 32, (g, w, h) => {
    g.fillStyle = "#f5f6f7";
    g.fillRect(0, 0, w, h);
    pinstripes(g, 0, w, 5, 4, 6, 3, 4);
  });
  region("policeWheel", 96, 96, (g, w, h) => {
    const cx = w / 2,
      cy = h / 2;
    g.fillStyle = "#0b0b0c";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#1b1c1e";
    g.beginPath();
    g.arc(cx, cy, 47, 0, 7);
    g.fill();
    g.fillStyle = "#111214";
    g.beginPath();
    g.arc(cx, cy, 33, 0, 7);
    g.fill();
    // Turbine spokes: machined silver faces.
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      g.fillStyle = "#c6cacf";
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * 6, cy + Math.sin(a) * 6);
      g.quadraticCurveTo(
        cx + Math.cos(a + 0.5) * 22,
        cy + Math.sin(a + 0.5) * 22,
        cx + Math.cos(a + 0.75) * 32,
        cy + Math.sin(a + 0.75) * 32,
      );
      g.lineTo(cx + Math.cos(a + 0.98) * 32, cy + Math.sin(a + 0.98) * 32);
      g.quadraticCurveTo(cx + Math.cos(a + 0.6) * 18, cy + Math.sin(a + 0.6) * 18, cx + Math.cos(a + 0.4) * 6, cy + Math.sin(a + 0.4) * 6);
      g.fill();
    }
    g.fillStyle = "#2a2c30";
    g.beginPath();
    g.arc(cx, cy, 7, 0, 7);
    g.fill();
  });
  // PLAYER-18 POLICE END atlas
  region("bus", 512, 64, (g, w, h) => {
    g.fillStyle = "#b5121b";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#f3c66b";
    g.fillRect(0, h - 6, w, 3);
    fit(g, "YEREVAN CITY TOUR  ·  ԵՐԵՎԱՆ", w / 2, h / 2 - 2, 34, w - 30, "#fff2cf", 800);
  });
  region("busfront", 128, 32, (g, w, h) => {
    g.fillStyle = "#111";
    g.fillRect(0, 0, w, h);
    fit(g, "CITY TOUR", w / 2, h / 2 + 1, 20, w - 8, "#ffb02e", 800);
  });
  region("info", 192, 96, (g, w, h) => {
    g.fillStyle = "#0e5aa7";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#fff";
    g.beginPath();
    g.arc(40, h / 2, 28, 0, 7);
    g.fill();
    fit(g, "i", 40, h / 2 + 2, 44, 40, "#0e5aa7", 800);
    fit(g, "TOURIST", 122, 30, 26, 120, "#fff", 800);
    fit(g, "INFO", 122, 62, 30, 120, "#ffd34d", 800);
  });
  region("fair", 256, 56, (g, w, h) => {
    g.fillStyle = "#7a1d1d";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#f3d27a";
    for (let k = 0; k < 16; k++) {
      g.beginPath();
      g.arc(8 + k * 16, 6, 2.5, 0, 7);
      g.arc(8 + k * 16, h - 6, 2.5, 0, 7);
      g.fill();
    }
    fit(g, "ԱՄԱՆՈՐՅԱ ՏՈՆԱՎԱՃԱՌ", w / 2, h / 2 + 1, 26, w - 20, "#fff4d8", 800);
  });
  region("goods", 128, 64, (g, w, h) => {
    // A fair counter: jars, gata, dried fruit strings, mittens.
    g.fillStyle = "#3a2516";
    g.fillRect(0, 0, w, h);
    const r = seeded(11);
    for (let k = 0; k < 18; k++) {
      g.fillStyle = ["#d9932b", "#a8322a", "#e8d3a0", "#6e3a1f", "#c9473c", "#f0b85a"][k % 6];
      const gx = 4 + (k % 9) * 13 + r() * 3,
        gy = k < 9 ? 6 : 34;
      g.beginPath();
      g.ellipse(gx + 5, gy + 11, 5, 10, 0, 0, 7);
      g.fill();
    }
  });
  region("kiosk", 192, 48, (g, w, h) => {
    g.fillStyle = "#f2efe8";
    g.fillRect(0, 0, w, h);
    fit(g, "ՄԱՄՈՒԼ · ՍՈՒՐՃ · ԾԱՂԻԿ", w / 2, h / 2 + 1, 22, w - 14, "#7b1d1d", 800);
  });

  /* PLAYER-17 PARK regions. */
  // Lawn under patchy snow: dull winter grass, drifts and bare patches.
  region("lawn", 128, 128, (g, w, h) => {
    const r = seeded(4242);
    g.fillStyle = "#56603a";
    g.fillRect(0, 0, w, h);
    for (let k = 0; k < 900; k++) {
      g.fillStyle = ["#4a5532", "#66704a", "#6d6a45", "#3f4a2c"][k % 4];
      g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 3);
    }
    // Drifts: clusters of small overlapping blobs, softened, wrapping.
    g.fillStyle = "#e9eef3";
    g.shadowColor = "rgba(233,238,243,0.9)";
    g.shadowBlur = 3;
    for (let k = 0; k < 7; k++) {
      const x0 = r() * w,
        y0 = r() * h,
        ang = r() * 3;
      for (let j = 0; j < 9; j++) {
        const t = (r() - 0.5) * 34,
          x = x0 + Math.cos(ang) * t + (r() - 0.5) * 8,
          y = y0 + Math.sin(ang) * t + (r() - 0.5) * 8,
          rad = 2 + r() * 6;
        for (const [dx, dy] of [[0, 0], [w, 0], [-w, 0], [0, h], [0, -h]]) {
          g.beginPath();
          g.ellipse(x + dx, y + dy, rad * 1.4, rad, ang, 0, 7);
          g.fill();
        }
      }
    }
    g.shadowBlur = 0;
    g.fillStyle = "rgba(255,255,255,0.35)";
    for (let k = 0; k < 400; k++) g.fillRect(r() * w, r() * h, 1, 1);
  });
  // A khachkar face: cross on a rosette, interlace border (original pattern).
  region("khachkar", 64, 128, (g, w, h) => {
    g.fillStyle = "#a0705c";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "#5e3a2c";
    g.lineWidth = 3;
    g.strokeRect(4, 4, w - 8, h - 8);
    g.lineWidth = 1.5;
    for (let y = 10; y < h - 8; y += 8) {
      g.beginPath();
      g.arc(8, y, 3, 0, 7);
      g.arc(w - 8, y, 3, 0, 7);
      g.stroke();
    }
    g.fillStyle = "#6b4333";
    const cx = w / 2;
    g.fillRect(cx - 4, 20, 8, 66);
    g.fillRect(cx - 18, 36, 36, 8);
    for (const [x, y] of [
      [cx, 18],
      [cx - 18, 40],
      [cx + 18, 40],
    ]) {
      g.beginPath();
      g.arc(x, y, 5, 0, 7);
      g.fill();
    }
    g.beginPath();
    g.arc(cx, 100, 12, 0, 7);
    g.stroke();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      g.beginPath();
      g.moveTo(cx, 100);
      g.lineTo(cx + Math.cos(a) * 12, 100 + Math.sin(a) * 12);
      g.stroke();
    }
  });
  // Cafe pavilion signs.
  for (const [name, bg, fg] of [
    ["Kolorit", "#7a1f2b", "#ffe1a8"],
    ["Mini House", "#f3ede2", "#2e4a3a"],
    ["Vika", "#24343f", "#ffd9e8"],
    ["Grace", "#2b2b2b", "#e7c88a"],
    ["Coffee House", "#e9e2d4", "#6a1b1b"],
  ])
    region("cafe:" + name, 192, 44, (g, w, h) => {
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      g.strokeStyle = fg;
      g.globalAlpha = 0.4;
      g.strokeRect(3, 3, w - 6, h - 6);
      g.globalAlpha = 1;
      fit(g, name.toUpperCase(), w / 2, h / 2 + 1, 28, w - 18, fg, 800);
    });
  region("pavsign", 128, 32, (g, w, h) => {
    g.fillStyle = "#1d5fae";
    g.fillRect(0, 0, w, h);
    fit(g, "ՍՈՒՐՃ ԵՎ ԹԵՅ", w / 2, h / 2 + 1, 18, w - 10, "#ffffff", 800);
  });
  // Vertical wood slats (tinted per pavilion by vertex colour).
  region("slats", 64, 64, (g, w, h) => {
    const r = seeded(77);
    for (let x = 0; x < w; x += 8) {
      const l = 200 + Math.floor(r() * 40);
      g.fillStyle = `rgb(${l},${l - 8},${l - 22})`;
      g.fillRect(x, 0, 7, h);
      g.fillStyle = "rgba(0,0,0,0.35)";
      g.fillRect(x + 7, 0, 1, h);
      g.fillStyle = "rgba(0,0,0,0.08)";
      for (let k = 0; k < 5; k++) g.fillRect(x + 1 + r() * 5, r() * h, 1, 6 + r() * 12);
    }
  });
  // Warm lit cafe glazing: amber interior, counter, machine, cups.
  region("cafeglass", 128, 64, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#ffd58a");
    grad.addColorStop(1, "#c9772e");
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#5a3418";
    g.fillRect(0, 44, w, 20);
    g.fillStyle = "#2a2a2a";
    g.fillRect(14, 26, 30, 18);
    g.fillStyle = "#cfcfcf";
    g.fillRect(18, 30, 22, 4);
    g.fillStyle = "#fff6e6";
    for (let x = 56; x < 118; x += 10) g.fillRect(x, 36, 6, 8);
    g.fillStyle = "#7a4a22";
    g.fillRect(52, 8, 66, 3);
    g.fillRect(52, 20, 66, 3);
    g.fillStyle = "rgba(255,255,255,0.25)";
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(30, 0);
    g.lineTo(0, 40);
    g.fill();
    g.strokeStyle = "#3a2615";
    g.lineWidth = 3;
    g.strokeRect(1, 1, w - 2, h - 2);
    g.beginPath();
    g.moveTo(w / 2, 0);
    g.lineTo(w / 2, 44);
    g.stroke();
  });
  // Granite paving: 4 m of staggered slabs, joints holding a little snow.
  region("paving", 128, 128, (g, w, h) => {
    const r = seeded(919);
    g.fillStyle = "#e4e7ea";
    g.fillRect(0, 0, w, h);
    const rows = 8,
      rh = h / rows;
    for (let j = 0; j < rows; j++) {
      const off = j % 2 ? 8 : 0;
      for (let x = -off; x < w; x += 16) {
        const l = 140 + Math.floor(r() * 34);
        g.fillStyle = `rgb(${l},${l - 3},${l - 8})`;
        g.fillRect(x + 1, j * rh + 1, 14, rh - 2);
      }
    }
    g.fillStyle = "rgba(255,255,255,0.5)";
    for (let k = 0; k < 140; k++) g.fillRect(r() * w, r() * h, 1 + r() * 2, 1);
  });
  // Ice in a basin: blue-grey, frost and cracks.
  region("ice", 128, 64, (g, w, h) => {
    const r = seeded(31);
    const grad = g.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, "#8fb4c8");
    grad.addColorStop(1, "#6d93aa");
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "rgba(240,248,255,0.55)";
    for (let k = 0; k < 9; k++) {
      g.beginPath();
      g.ellipse(r() * w, r() * h, 6 + r() * 14, 3 + r() * 6, r() * 3, 0, 7);
      g.fill();
    }
    g.strokeStyle = "rgba(255,255,255,0.7)";
    g.lineWidth = 1;
    for (let k = 0; k < 7; k++) {
      let x = r() * w,
        y = r() * h;
      g.beginPath();
      g.moveTo(x, y);
      for (let s = 0; s < 4; s++) g.lineTo((x += (r() - 0.5) * 30), (y += (r() - 0.5) * 20));
      g.stroke();
    }
  });
  // Advert lightbox poster: an original New Year poster.
  region("advert", 64, 160, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#0d2b5c");
    grad.addColorStop(1, "#3b7bd1");
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "#ffffff";
    g.lineWidth = 2;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI;
      g.beginPath();
      g.moveTo(w / 2 - Math.cos(a) * 16, 52 - Math.sin(a) * 16);
      g.lineTo(w / 2 + Math.cos(a) * 16, 52 + Math.sin(a) * 16);
      g.stroke();
    }
    fit(g, "ԱՄԱՆՈՐ", w / 2, 100, 16, w - 6, "#ffd36b", 800);
    fit(g, "2027", w / 2, 124, 18, w - 6, "#ffffff", 800);
  });

  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.generateMipmaps = true;
  texture.minFilter = T.LinearMipmapLinearFilter;
  return { texture, rects };
}

/* -------------------------------------------------------------- geometry */

// Collects boxes and quads with colour, atlas uv and a "life" attribute:
// x glow (emissive share of the raw colour), y tint (how much the instance
// colour applies), z flash mode (0 none, 1 twinkle, 2 / 3 alternating flash).
class Parts {
  constructor(white) {
    this.white = white;
    this.p = [];
    this.n = [];
    this.uv = [];
    this.c = [];
    this.l = [];
    this.i = [];
    this.m = new T.Matrix4();
    this.nm = new T.Matrix3();
    this.v = new T.Vector3();
  }
  transform(m, fn) {
    const before = this.m.clone();
    this.m.multiply(m);
    this.nm.getNormalMatrix(this.m);
    fn();
    this.m.copy(before);
    this.nm.getNormalMatrix(this.m);
  }
  quad(a, b, c, d, color, o = {}) {
    const rect = o.rect ?? null;
    const base = this.p.length / 3;
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = this.v
      .set(ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0])
      .normalize()
      .applyMatrix3(this.nm)
      .normalize();
    const nx = n.x,
      ny = n.y,
      nz = n.z;
    const w = this.white;
    const uvs = rect
      ? [
          [rect[0], rect[1]],
          [rect[2], rect[1]],
          [rect[2], rect[3]],
          [rect[0], rect[3]],
        ]
      : [
          [(w[0] + w[2]) / 2, (w[1] + w[3]) / 2],
          [(w[0] + w[2]) / 2, (w[1] + w[3]) / 2],
          [(w[0] + w[2]) / 2, (w[1] + w[3]) / 2],
          [(w[0] + w[2]) / 2, (w[1] + w[3]) / 2],
        ];
    [a, b, c, d].forEach((q, k) => {
      this.v.set(q[0], q[1], q[2]).applyMatrix4(this.m);
      this.p.push(this.v.x, this.v.y, this.v.z);
      this.n.push(nx, ny, nz);
      this.uv.push(uvs[k][0], uvs[k][1]);
      this.c.push(color[0], color[1], color[2]);
      this.l.push(o.glow ?? 0, o.tint ?? 0, o.flash ?? 0);
    });
    this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  // Axis-aligned box from (x0,y0,z0) to (x1,y1,z1). o.top scales the top face
  // about its centre ([sx, sz]); o.shift moves the top face ([dx, dz]);
  // o.faces lists which faces to keep (default all six: px nx py ny pz nz).
  box(x0, y0, z0, x1, y1, z1, color, o = {}) {
    const [sx, sz] = o.top ?? [1, 1],
      [hx, hz] = o.shift ?? [0, 0];
    const cx = (x0 + x1) / 2,
      cz = (z0 + z1) / 2;
    const P = (ix, iy, iz) => {
      let x = ix ? x1 : x0,
        z = iz ? z1 : z0;
      if (iy) {
        x = cx + (x - cx) * sx + hx;
        z = cz + (z - cz) * sz + hz;
      }
      return [x, iy ? y1 : y0, z];
    };
    const faces = o.faces ?? "px nx py ny pz nz";
    // Each face counter-clockwise seen from outside.
    if (faces.includes("px")) this.quad(P(1, 0, 1), P(1, 0, 0), P(1, 1, 0), P(1, 1, 1), color, o);
    if (faces.includes("nx")) this.quad(P(0, 0, 0), P(0, 0, 1), P(0, 1, 1), P(0, 1, 0), color, o);
    if (faces.includes("py")) this.quad(P(0, 1, 1), P(1, 1, 1), P(1, 1, 0), P(0, 1, 0), color, o);
    if (faces.includes("ny")) this.quad(P(0, 0, 0), P(1, 0, 0), P(1, 0, 1), P(0, 0, 1), color, o);
    if (faces.includes("pz")) this.quad(P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1), color, o);
    if (faces.includes("nz")) this.quad(P(1, 0, 0), P(0, 0, 0), P(0, 1, 0), P(1, 1, 0), color, o);
  }
  // A textured panel: origin, right and up vectors (normal = right x up).
  panel(o, r, u, w, h, rect, color = [1, 1, 1], opts = {}) {
    const a = o,
      b = [o[0] + r[0] * w, o[1] + r[1] * w, o[2] + r[2] * w],
      c = [b[0] + u[0] * h, b[1] + u[1] * h, b[2] + u[2] * h],
      d = [o[0] + u[0] * h, o[1] + u[1] * h, o[2] + u[2] * h];
    this.quad(a, b, c, d, color, { ...opts, rect });
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new T.Float32BufferAttribute(this.c, 3));
    g.setAttribute("life", new T.Float32BufferAttribute(this.l, 3));
    g.setIndex(this.i);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

const rgb = (hex) => {
  const c = new T.Color(hex);
  return [c.r, c.g, c.b];
};
const WHITE = [1, 1, 1],
  TYRE = [0.035, 0.035, 0.04],
  GLASS = [0.05, 0.065, 0.085],
  TRIM = [0.13, 0.13, 0.14],
  SNOW = [0.92, 0.94, 0.98],
  HEAD = [1, 0.93, 0.78],
  TAIL = [0.75, 0.04, 0.03],
  SHADOW = [0.025, 0.025, 0.028];

// Vehicles: local +x forward, +z the right-hand side, y up, centred.
function car(atlas, kind) {
  const A = new Parts(atlas.rects.white);
  A.box(-2.15, 0.015, -0.86, 2.15, 0.03, 0.86, SHADOW, { faces: "py" });
  for (const x of [-1.35, 1.38])
    for (const z of [-0.79, 0.79])
      A.box(x - 0.32, 0.02, z - 0.11, x + 0.32, 0.64, z + 0.11, TYRE);
  A.box(-2.25, 0.3, -0.88, 2.25, 0.95, 0.88, WHITE, { tint: 1, top: [1, 0.98] });
  A.box(2.2, 0.28, -0.87, 2.34, 0.52, 0.87, TRIM);
  A.box(-2.34, 0.3, -0.87, -2.2, 0.54, 0.87, TRIM);
  A.box(-1.3, 0.95, -0.8, 0.9, 1.42, 0.8, GLASS, { top: [0.74, 0.86], shift: [-0.12, 0] });
  A.box(-1.05, 1.42, -0.69, 0.53, 1.48, 0.69, WHITE, { tint: 1 });
  for (const z of [-0.62, 0.62]) {
    A.box(2.22, 0.66, z - 0.17, 2.27, 0.8, z + 0.17, HEAD, { glow: 1.2 });
    A.box(-2.27, 0.7, z - 0.16, -2.22, 0.84, z + 0.16, TAIL, { glow: 0.8 });
  }
  if (kind === "taxi") {
    A.box(-0.42, 1.48, -0.3, 0.1, 1.72, 0.3, rgb(0xf6c400), { glow: 0.25 });
    A.panel([-0.42, 1.49, 0.305], [1, 0, 0], [0, 1, 0], 0.52, 0.22, atlas.rects.taxi, WHITE, { glow: 0.25 });
    A.panel([0.1, 1.49, -0.305], [-1, 0, 0], [0, 1, 0], 0.52, 0.22, atlas.rects.taxi, WHITE, { glow: 0.25 });
  }
  return A.geometry();
}

// PLAYER-19 TRAFFIC BEGIN model
// Moving traffic uses the parked cars' lofted bodies (curved flanks, arch
// cut-outs, raked glass, round spoked wheels, wrapped lamp clusters, mirrors
// and bumpers) from parked-cars.js, converted to this batch's attributes:
// paint takes the instance colour (life.y), lamp lenses glow (life.x).
const TRAFFIC_LENS = 0.15;
function appendParked(A, geo, opts = {}) {
  const P = geo.attributes.position,
    N = geo.attributes.normal,
    C = geo.attributes.color,
    S = geo.attributes.surface;
  const w = A.white,
    u = (w[0] + w[2]) / 2,
    v = (w[1] + w[3]) / 2;
  for (let t = 0; t < P.count; t += 3) {
    const flag = S.getW(t);
    if (flag > 0.5 && flag < 1.5 && !opts.sign) continue;
    const base = A.p.length / 3;
    for (let k = t; k < t + 3; k++) {
      A.p.push(P.getX(k), P.getY(k), P.getZ(k));
      A.n.push(N.getX(k), N.getY(k), N.getZ(k));
      A.uv.push(u, v);
      const r = C.getX(k),
        g = C.getY(k),
        b = C.getZ(k);
      A.c.push(r, g, b);
      let glow = 0;
      const lens = Math.abs(S.getY(k) - TRAFFIC_LENS) < 0.01 && S.getZ(k) < 0.01 && S.getX(k) < 0.01;
      if (lens) glow = r > 0.7 && g > 0.7 ? 0.9 : r > g * 4 ? 1.3 : r > 0.4 ? 0.6 : 0;
      if (flag > 0.5 && flag < 1.5) glow = 0.35;
      A.l.push(glow, S.getX(k), 0);
    }
    A.i.push(base, base + 1, base + 2);
  }
}
// name: a parked model (sedan, hybrid, suv, boxy, fourbyfour, crossover).
function trafficCar(atlas, name, opts = {}) {
  const v = vehicleModel(name);
  const A = new Parts(atlas.rects.white);
  appendParked(A, opts.far ? v.far : v.near, opts);
  if (!opts.far && opts.sign) {
    // TAXI lettering on every face of the roof sign.
    const P = v.near.attributes.position,
      S = v.near.attributes.surface;
    const lo = [1e9, 1e9, 1e9],
      hi = [-1e9, -1e9, -1e9];
    for (let k = 0; k < P.count; k++)
      if (S.getW(k) > 0.5 && S.getW(k) < 1.5)
        [P.getX(k), P.getY(k), P.getZ(k)].forEach((q, i) => ((lo[i] = Math.min(lo[i], q)), (hi[i] = Math.max(hi[i], q))));
    if (hi[0] > lo[0]) {
      const e = 0.004,
        y0 = lo[1] + (hi[1] - lo[1]) * 0.12,
        h = (hi[1] - lo[1]) * 0.76,
        r = atlas.rects.taxi,
        o = { glow: 0.3 };
      A.panel([hi[0] + e, y0, hi[2]], [0, 0, -1], [0, 1, 0], hi[2] - lo[2], h, r, WHITE, o);
      A.panel([lo[0] - e, y0, lo[2]], [0, 0, 1], [0, 1, 0], hi[2] - lo[2], h, r, WHITE, o);
      A.panel([lo[0], y0, hi[2] + e], [1, 0, 0], [0, 1, 0], hi[0] - lo[0], h, r, WHITE, o);
      A.panel([hi[0], y0, lo[2] - e], [-1, 0, 0], [0, 1, 0], hi[0] - lo[0], h, r, WHITE, o);
    }
  }
  if (opts.far && opts.sign) {
    // The far shell has no sign: a lit block on the roof.
    const y = v.shape.roofY(-0.4);
    A.box(-0.62, y, -0.26, -0.16, y + 0.2, 0.26, rgb(0xf6c400), { glow: 0.35, faces: "px nx py pz nz" });
  }
  return A.geometry();
}

// PLAYER-19 TRAFFIC: the patrol car is the crossover body with the Yerevan
// livery (white door and rear-quarter panels following the flank's lean),
// red bumper blocks and pinstripes, and the roof strobe bar.
const POLICE_BLACK = [0.02, 0.02, 0.022],
  POLICE_WHITE = rgb(0xf3f4f5),
  POLICE_REDP = rgb(0xd3202b),
  POLICE_STROBE_R = rgb(0xff0606),
  POLICE_STROBE_B = rgb(0x1a4dff);
const POLICE_PAINT = 0x2a2c31;
function policeLivery(A, atlas, shape, far) {
  const R = atlas.rects;
  // Flank surface at (x, y): the loft's half width, by the parked section
  // [sill 0.94 hw, belt hw, belt-shoulder 0.975 hw].
  const st = shape.st;
  const stationAt = (x) => {
    for (let i = 0; i + 1 < st.length; i++)
      if (x <= st[i + 1].x || i + 2 === st.length) {
        const a = st[i],
          b = st[i + 1],
          t = Math.max(0, Math.min(1, (x - a.x) / (b.x - a.x)));
        return { yb: a.base + (b.base - a.base) * t, belt: a.belt + (b.belt - a.belt) * t, yt: a.yt + (b.yt - a.yt) * t, hw: a.hw + (b.hw - a.hw) * t };
      }
  };
  const flank = (x, y) => {
    const s = stationAt(x);
    if (y <= s.belt) return s.hw * (0.94 + (0.06 * (y - s.yb)) / Math.max(0.01, s.belt - s.yb)) + 0.009;
    return s.hw * (1 - (0.025 * (y - s.belt)) / Math.max(0.01, s.yt - 0.055 - s.belt)) + 0.009;
  };
  const sub = (r, f0, f1, g0 = 0, g1 = 1) => [r[0] + (r[2] - r[0]) * g0, r[1] + (r[3] - r[1]) * f0, r[0] + (r[2] - r[0]) * g1, r[1] + (r[3] - r[1]) * f1];
  // A textured strip from x0 to x1 between y0 and y1 on both flanks, cut
  // into rows that follow the flank. rect's v runs bottom to top.
  function strip(x0, x1, y0, y1, rect, rows) {
    const ys = [];
    for (let k = 0; k <= rows; k++) ys.push(y0 + ((y1 - y0) * k) / rows);
    const cols = far ? 1 : 4;
    for (const side of [1, -1])
      for (let k = 0; k < rows; k++)
        for (let c = 0; c < cols; c++) {
          const xa = x0 + ((x1 - x0) * c) / cols,
            xb = x0 + ((x1 - x0) * (c + 1)) / cols,
            ya = ys[k],
            yb = ys[k + 1];
          // Text reads front-to-back from either side.
          const g0 = side > 0 ? c / cols : 1 - (c + 1) / cols,
            g1 = side > 0 ? (c + 1) / cols : 1 - c / cols;
          const r = sub(rect, k / rows, (k + 1) / rows, g0, g1);
          const p = (x, y) => [x, y, side * flank(x, y)];
          if (side > 0) A.quad(p(xa, ya), p(xb, ya), p(xb, yb), p(xa, yb), WHITE, { rect: r });
          else A.quad(p(xb, ya), p(xa, ya), p(xa, yb), p(xb, yb), WHITE, { rect: r });
        }
  }
  const mid = stationAt(0);
  const top = mid.yt - 0.07,
    low = mid.yb + 0.16;
  // Doors (front door edge just behind the front arch) and the rear quarter
  // above the rear arch.
  strip(-0.86, 0.9, low, top, R.policeDoor, far ? 1 : 3);
  const rq = stationAt(-1.5);
  strip(-2.06, -0.9, rq.belt - 0.02, top, R.policeQuarter, far ? 1 : 2);
  // Roof strobe bar, blue left (-z) and red right.
  const ry = shape.roofY(-0.2);
  A.box(-0.42, ry - 0.01, -0.62, 0.02, ry + 0.045, 0.62, POLICE_BLACK, far ? { faces: "px nx py pz nz" } : {});
  A.box(-0.38, ry + 0.045, -0.6, -0.02, ry + 0.15, -0.05, POLICE_STROBE_B, { glow: 2.4, flash: 2, top: [0.9, 0.96] });
  A.box(-0.38, ry + 0.045, 0.05, -0.02, ry + 0.15, 0.6, POLICE_STROBE_R, { glow: 1.3, flash: 3, top: [0.9, 0.96] });
  if (far) return;
  A.box(-0.38, ry + 0.045, -0.05, -0.02, ry + 0.13, 0.05, POLICE_WHITE, { glow: 0.6 });
  // Nose: red lower-corner blocks and pinstripes on the bumper corners.
  const nose = stationAt(2.2);
  for (const s of [-1, 1]) {
    A.box(2.17, nose.yb + 0.02, s > 0 ? 0.42 : -0.7, 2.245, nose.yb + 0.12, s > 0 ? 0.7 : -0.42, POLICE_REDP);
    const fx0 = 1.86,
      fx1 = 2.12,
      fy0 = nose.yb + 0.15,
      fy1 = fy0 + 0.1;
    const p = (x, y) => [x, y, s * (flank(x, y) + 0.004)];
    if (s > 0) A.quad(p(fx0, fy0), p(fx1, fy0), p(fx1, fy1), p(fx0, fy1), WHITE, { rect: R.policeStripe });
    else A.quad(p(fx1, fy0), p(fx0, fy0), p(fx0, fy1), p(fx1, fy1), WHITE, { rect: R.policeStripe });
  }
}
function policeCar(atlas) {
  const v = vehicleModel("crossover");
  const A = new Parts(atlas.rects.white);
  appendParked(A, v.near);
  policeLivery(A, atlas, v.shape, false);
  return A.geometry();
}
function farPolice(atlas) {
  const v = vehicleModel("crossover");
  const A = new Parts(atlas.rects.white);
  appendParked(A, v.far);
  policeLivery(A, atlas, v.shape, true);
  return A.geometry();
}
// PLAYER-19 TRAFFIC END model
function minibus(atlas) {
  const A = new Parts(atlas.rects.white);
  A.box(-2.8, 0.015, -1.0, 2.8, 0.03, 1.0, SHADOW, { faces: "py" });
  for (const x of [-1.9, 1.85])
    for (const z of [-0.88, 0.88])
      A.box(x - 0.35, 0.02, z - 0.12, x + 0.35, 0.7, z + 0.12, TYRE);
  A.box(-2.9, 0.32, -1.0, 2.6, 1.25, 1.0, WHITE, { tint: 1 });
  A.box(1.6, 1.25, -1.0, 2.9, 1.6, 1.0, GLASS, { top: [0.45, 0.95], shift: [-0.35, 0] });
  A.box(2.6, 0.32, -1.0, 2.95, 1.25, 1.0, WHITE, { tint: 1, top: [0.4, 1], shift: [-0.1, 0] });
  A.box(-2.9, 1.25, -0.98, 1.6, 1.85, 0.98, GLASS);
  A.box(-2.9, 1.85, -1.0, 1.75, 2.25, 1.0, WHITE, { tint: 1 });
  for (let x = -2.4; x < 1.4; x += 1.0)
    for (const z of [-1.0, 0.985]) A.box(x, 1.25, z, x + 0.07, 1.85, z + 0.015, WHITE, { tint: 1 });
  for (const z of [-0.7, 0.7]) {
    A.box(2.93, 0.75, z - 0.16, 2.98, 0.9, z + 0.16, HEAD, { glow: 1.2 });
    A.box(-2.95, 0.8, z - 0.14, -2.9, 1.0, z + 0.14, TAIL, { glow: 0.8 });
  }
  return A.geometry();
}

function doubleDecker(atlas) {
  const A = new Parts(atlas.rects.white);
  const RED = rgb(0xb5121b),
    CREAM = rgb(0xf1e6c8);
  A.box(-5.2, 0.015, -1.2, 5.2, 0.03, 1.2, SHADOW, { faces: "py" });
  for (const x of [-3.2, 3.4])
    for (const z of [-1.0, 1.0])
      A.box(x - 0.5, 0.02, z - 0.16, x + 0.5, 1.0, z + 0.16, TYRE);
  A.box(-5.3, 0.35, -1.25, 5.3, 1.25, 1.25, RED);
  A.box(-5.3, 1.25, -1.24, 5.3, 2.25, 1.24, GLASS);
  A.box(-5.3, 2.25, -1.25, 5.3, 2.75, 1.25, RED);
  A.box(-5.25, 2.75, -1.24, 5.25, 3.75, 1.24, GLASS);
  A.box(-5.3, 3.75, -1.25, 5.3, 4.2, 1.25, RED, { top: [0.985, 0.96] });
  A.box(-5.3, 4.2, -1.2, 5.3, 4.24, 1.2, SNOW, { faces: "py" });
  // Window pillars on both decks.
  for (let x = -4.4; x < 5; x += 1.6)
    for (const [y0, y1] of [
      [1.25, 2.25],
      [2.75, 3.75],
    ]) {
      A.box(x, y0, -1.255, x + 0.12, y1, -1.235, RED);
      A.box(x, y0, 1.235, x + 0.12, y1, 1.255, RED);
    }
  A.box(-5.32, 1.18, -1.27, 5.32, 1.27, 1.27, CREAM);
  // Livery between the decks, both sides, reading front to back on the right.
  A.panel([-4.6, 2.27, 1.26], [1, 0, 0], [0, 1, 0], 9.2, 0.46, atlas.rects.bus);
  A.panel([4.6, 2.27, -1.26], [-1, 0, 0], [0, 1, 0], 9.2, 0.46, atlas.rects.bus);
  A.panel([5.31, 3.78, 0.6], [0, 0, -1], [0, 1, 0], 1.2, 0.32, atlas.rects.busfront, WHITE, { glow: 1.2 });
  for (const z of [-0.85, 0.85]) {
    A.box(5.3, 0.65, z - 0.18, 5.35, 0.85, z + 0.18, HEAD, { glow: 1.2 });
    A.box(-5.35, 0.7, z - 0.15, -5.3, 1.0, z + 0.15, TAIL, { glow: 0.8 });
  }
  return A.geometry();
}

// People: local +x forward. pose 0 stride, 1 together, 2 other stride,
// 3 alarm (arms up, running stride).
function person(atlas, pose) {
  const A = new Parts(atlas.rects.white);
  const LEGS = [0.07, 0.07, 0.085],
    SHOES = [0.03, 0.03, 0.03],
    SKIN = rgb(0xc89a7a),
    HAT = [0.09, 0.09, 0.1];
  A.box(-0.22, 0.012, -0.2, 0.22, 0.02, 0.2, SHADOW, { faces: "py" });
  const stride = pose === 1 ? 0 : pose === 3 ? 0.3 : 0.2;
  for (const side of [-1, 1]) {
    const swing = pose === 0 ? side * stride : pose === 2 ? -side * stride : pose === 3 ? side * stride : 0;
    const z = side * 0.09;
    A.box(-0.06 + swing, 0.0, z - 0.06, 0.06 + swing, 0.82, z + 0.06, LEGS, {
      shift: [-swing, 0],
      faces: "px nx py pz nz",
    });
    A.box(-0.07 + swing, 0, z - 0.06, 0.12 + swing, 0.07, z + 0.06, SHOES);
  }
  // Winter coat to the thigh, tinted per person.
  A.box(-0.13, 0.66, -0.2, 0.13, 1.45, 0.2, WHITE, { tint: 1, top: [0.9, 0.95] });
  // Scarf.
  A.box(-0.1, 1.38, -0.12, 0.11, 1.47, 0.12, rgb(0x7a1f2b), { tint: 0.35 });
  for (const side of [-1, 1]) {
    const z = side * 0.25;
    if (pose === 3) A.box(-0.05, 1.3, z - 0.05, 0.07, 1.9, z + 0.05, WHITE, { tint: 1, shift: [0.05, side * 0.08] });
    else {
      const swing = pose === 0 ? -side * 0.12 : pose === 2 ? side * 0.12 : 0;
      A.box(-0.05 + swing, 0.78, z - 0.05, 0.06 + swing, 1.42, z + 0.05, WHITE, { tint: 1, shift: [-swing, 0] });
    }
  }
  A.box(-0.1, 1.47, -0.09, 0.1, 1.7, 0.09, SKIN);
  A.box(-0.11, 1.64, -0.1, 0.1, 1.77, 0.1, HAT);
  return A.geometry();
}

// A shopfront: wall along local x (width w), outward +z. Display window,
// sign board above, optional striped awning (tinted per instance).
function shopfront(atlas, sign, w, awning) {
  const A = new Parts(atlas.rects.white);
  const h = w / 2;
  A.box(-h, 0, 0, h, 0.35, 0.12, rgb(0x3c3a38));
  A.panel([-h + 0.15, 0.35, 0.09], [1, 0, 0], [0, 1, 0], w - 1.4, 2.25, atlas.rects.display, WHITE, { glow: 0.55 });
  // Door.
  A.box(h - 1.15, 0.0, 0.02, h - 0.2, 2.6, 0.1, rgb(0x2b2018));
  A.box(h - 1.05, 1.1, 0.1, h - 0.3, 2.45, 0.11, GLASS, { glow: 0.15 });
  A.box(-h, 2.6, 0, h, 2.75, 0.14, rgb(0x2a2a2a));
  // Sign board, lit.
  A.box(-h + 0.1, 2.85, 0.02, h - 0.1, 3.75, 0.2, rgb(0x1c1c1c));
  A.panel([-h + 0.15, 2.88, 0.205], [1, 0, 0], [0, 1, 0], w - 0.3, 0.84, atlas.rects["sign" + sign], WHITE, { glow: 0.35 });
  if (awning) {
    // Sloping striped canvas with a snow load on top.
    A.quad([-h, 2.8, 0.12], [h, 2.8, 0.12], [h, 2.25, 1.35], [-h, 2.25, 1.35], WHITE, { rect: atlas.rects.stripes, tint: 1 });
    A.quad([h, 2.81, 0.12], [-h, 2.81, 0.12], [-h, 2.26, 1.35], [h, 2.26, 1.35], WHITE, { rect: atlas.rects.stripes, tint: 1 });
    A.quad([-h, 2.83, 0.2], [h, 2.83, 0.2], [h, 2.36, 1.25], [-h, 2.36, 1.25], SNOW, {});
    A.box(-h, 2.05, 1.33, h, 2.27, 1.37, WHITE, { tint: 1, rect: atlas.rects.stripes });
  }
  return A.geometry();
}

// Press / coffee / flower kiosk: front +z.
function kiosk(atlas, flavour) {
  const A = new Parts(atlas.rects.white);
  const body = flavour === 0 ? rgb(0x2f5d46) : flavour === 1 ? rgb(0x5a3a26) : rgb(0x8c2a2a);
  A.box(-1.25, 0.012, -1.05, 1.25, 0.02, 1.05, SHADOW, { faces: "py" });
  A.box(-1.1, 0, -0.85, 1.1, 2.4, 0.85, body);
  A.panel([-0.95, 0.95, 0.855], [1, 0, 0], [0, 1, 0], 1.9, 1.15, atlas.rects.display, WHITE, { glow: 0.6 });
  A.box(-1.1, 0.85, 0.85, 1.1, 0.95, 1.15, rgb(0xd8d2c4));
  A.box(-1.25, 2.4, -1.0, 1.25, 2.55, 1.15, rgb(0x262626));
  A.box(-1.22, 2.55, -0.97, 1.22, 2.66, 1.12, SNOW);
  A.panel([-1.1, 2.0, 0.856], [1, 0, 0], [0, 1, 0], 2.2, 0.38, atlas.rects.kiosk, WHITE, { glow: 0.3 });
  if (flavour === 2)
    // Flower buckets out front.
    for (let k = 0; k < 4; k++) {
      const x = -0.8 + k * 0.53;
      A.box(x - 0.15, 0, 1.2, x + 0.15, 0.32, 1.5, rgb(0x2d2d2d));
      A.box(x - 0.17, 0.32, 1.18, x + 0.17, 0.6, 1.52, rgb([0xd8264a, 0xf2f0e6, 0xf2b705, 0xb83280][k]), { top: [1.3, 1.3] });
    }
  else {
    // Bistro tables are December-empty; a stand of postcards instead.
    A.box(1.2, 0, 0.2, 1.5, 1.4, 0.6, rgb(0x2a2a2a));
    A.panel([1.505, 0.55, 0.6], [0, 0, -1], [0, 1, 0], 0.4, 0.8, atlas.rects.display, WHITE, { glow: 0.2 });
  }
  return A.geometry();
}

// New Year fair hut: timber, gable roof under snow, lit counter, garland.
function hut(atlas) {
  const A = new Parts(atlas.rects.white);
  const WOOD = rgb(0x8a5a33),
    DARK = rgb(0x4a2e1a);
  A.box(-1.6, 0.012, -1.3, 1.6, 0.02, 1.3, SHADOW, { faces: "py" });
  A.box(-1.5, 0, -1.15, 1.5, 2.25, 1.15, WOOD);
  for (let y = 0.3; y < 2.2; y += 0.3) A.box(-1.51, y, -1.16, 1.51, y + 0.03, 1.16, DARK);
  A.panel([-1.25, 0.95, 1.155], [1, 0, 0], [0, 1, 0], 2.5, 0.95, atlas.rects.goods, WHITE, { glow: 0.45 });
  A.box(-1.4, 0.9, 1.15, 1.4, 1.0, 1.55, DARK);
  // Counter flap.
  A.quad([-1.5, 2.15, 1.15], [1.5, 2.15, 1.15], [1.5, 2.35, 1.7], [-1.5, 2.35, 1.7], WOOD);
  // Roof prism and its snow.
  A.box(-1.7, 2.25, -1.45, 1.7, 3.25, 1.45, DARK, { top: [1, 0.02], faces: "px nx py pz nz" });
  A.box(-1.72, 2.32, -1.5, 1.72, 3.32, 1.5, SNOW, { top: [1, 0.02], faces: "py pz nz" });
  A.panel([-1.2, 2.35, 1.48], [1, 0, 0], [0, 1, 0], 2.4, 0.5, atlas.rects.fair, WHITE, { glow: 0.3 });
  // Warm bulbs along the eaves (twinkle).
  for (let x = -1.6; x <= 1.61; x += 0.32)
    for (const z of [-1.52, 1.52]) A.box(x - 0.04, 2.27, z - 0.04, x + 0.04, 2.35, z + 0.04, rgb(0xffd27a), { glow: 3, flash: 1 });
  return A.geometry();
}

function infoPavilion(atlas) {
  const A = new Parts(atlas.rects.white);
  const BLUE = rgb(0x0e5aa7);
  A.box(-1.9, 0.012, -1.4, 1.9, 0.02, 1.4, SHADOW, { faces: "py" });
  A.box(-1.7, 0, -1.2, 1.7, 2.6, 1.2, rgb(0xe9e6df));
  A.box(-1.5, 0.9, 1.2, 1.5, 2.2, 1.22, GLASS, { glow: 0.2 });
  A.box(-1.85, 2.6, -1.35, 1.85, 2.8, 1.35, BLUE);
  A.box(-1.82, 2.8, -1.32, 1.82, 2.88, 1.32, SNOW);
  A.box(-1.0, 2.88, -0.06, 1.0, 3.9, 0.06, BLUE);
  A.panel([-0.96, 2.92, 0.065], [1, 0, 0], [0, 1, 0], 1.92, 0.96, atlas.rects.info, WHITE, { glow: 0.5 });
  A.panel([0.96, 2.92, -0.065], [-1, 0, 0], [0, 1, 0], 1.92, 0.96, atlas.rects.info, WHITE, { glow: 0.5 });
  // A rack of maps.
  A.box(1.75, 0, 0.3, 2.05, 1.3, 0.9, rgb(0x2a2a2a));
  return A.geometry();
}

// A lit snowflake for a lamp post, in the local x-y plane, centred.
/* PLAYER-17 PARK props. Local +z is the front. */
// A small cafe pavilion: slatted wood walls with a coloured band, a recessed
// coffee window with a serving ledge and warm lit glazing, a striped fabric
// canopy carrying snow, sign board, roof with snow and eave lights. Every
// face seen from the road or from above is textured or coloured.
function cafePavilion(atlas, name, w, d, wall, accent) {
  const A = new Parts(atlas.rects.white);
  const R = atlas.rects;
  const h = 2.8,
    hw = w / 2,
    hd = d / 2;
  const slat = (o, r, u, len, hgt, color) => A.panel(o, r, u, len, hgt, R.slats, color, { tint: 0 });
  // Plinth.
  A.box(-hw - 0.15, 0, -hd - 0.15, hw + 0.15, 0.2, hd + 0.15, rgb(0x7d7973), { faces: "px nx py pz nz" });
  // Slatted walls: back, sides, the front piers either side of the window.
  slat([hw, 0.2, -hd], [-1, 0, 0], [0, 1, 0], w, h - 0.2, wall);
  slat([-hw, 0.2, -hd], [0, 0, 1], [0, 1, 0], d, h - 0.2, wall);
  slat([hw, 0.2, hd], [0, 0, -1], [0, 1, 0], d, h - 0.2, wall);
  const win0 = -hw + 0.5,
    win1 = hw - 1.5; // window span; door at the right
  slat([-hw, 0.2, hd], [1, 0, 0], [0, 1, 0], 0.5, h - 0.2, wall);
  slat([win1, 0.2, hd], [1, 0, 0], [0, 1, 0], hw - win1, h - 0.2, wall);
  slat([win0, 0.2, hd], [1, 0, 0], [0, 1, 0], win1 - win0, 0.85, wall); // under the ledge
  slat([win0, 2.15, hd], [1, 0, 0], [0, 1, 0], win1 - win0, h - 2.15, wall); // over the window
  // Coloured band round the base.
  A.box(-hw - 0.01, 0.2, -hd - 0.01, hw + 0.01, 0.55, hd + 0.01, accent, { faces: "px nx pz nz" });
  // Recess: reveals, sill, head, lit glazing set back 0.35 m.
  const back = hd - 0.35;
  A.box(win0, 1.05, back, win1, 2.15, back + 0.02, WHITE, { faces: "pz", rect: R.cafeglass, glow: 0.95 });
  A.box(win0, 1.0, back, win0 + 0.06, 2.15, hd, TRIM, { faces: "px" });
  A.box(win1 - 0.06, 1.0, back, win1, 2.15, hd, TRIM, { faces: "nx" });
  A.box(win0, 2.1, back, win1, 2.15, hd, rgb(0x3a2a1c), { faces: "ny" });
  // Serving ledge, sticking out over the walk, with cups.
  A.box(win0 - 0.05, 1.0, back, win1 + 0.05, 1.07, hd + 0.32, rgb(0x5b3a22), { faces: "px nx py ny pz" });
  for (let x = win0 + 0.4; x < win1 - 0.2; x += 0.7) A.box(x, 1.07, hd + 0.08, x + 0.09, 1.17, hd + 0.17, rgb(0xf3ede2), { faces: "px nx py pz nz" });
  // Door: glazed, warm.
  A.box(win1 + 0.25, 0.2, hd - 0.04, hw - 0.25, 2.2, hd + 0.01, WHITE, { faces: "pz", rect: R.cafeglass, glow: 0.55 });
  // Striped canopy over the window, snow on top, valance.
  const c0 = win0 - 0.2,
    c1 = win1 + 0.2,
    ch = 2.55,
    cd = 1.15;
  A.quad([c1, ch + 0.32, hd], [c0, ch + 0.32, hd], [c0, ch, hd + cd], [c1, ch, hd + cd], accent, { rect: R.stripes, tint: 0 });
  A.quad([c0, ch + 0.31, hd], [c1, ch + 0.31, hd], [c1, ch - 0.01, hd + cd], [c0, ch - 0.01, hd + cd], accent, { rect: R.stripes });
  A.quad([c1, ch + 0.35, hd + 0.05], [c0, ch + 0.35, hd + 0.05], [c0, ch + 0.06, hd + cd * 0.85], [c1, ch + 0.06, hd + cd * 0.85], SNOW);
  A.panel([c0, ch - 0.22, hd + cd], [1, 0, 0], [0, 1, 0], c1 - c0, 0.22, R.stripes, accent);
  // Roof slab, snow, sign board on the front fascia.
  A.box(-hw - 0.35, h, -hd - 0.35, hw + 0.35, h + 0.26, hd + 0.4, rgb(0x2c2621), { faces: "px nx ny pz nz" });
  A.box(-hw - 0.3, h + 0.26, -hd - 0.3, hw + 0.3, h + 0.38, hd + 0.35, SNOW, { faces: "py px nx pz nz" });
  A.panel([-hw + 0.15, h + 0.38, hd + 0.2], [1, 0, 0], [0, 1, 0], w - 0.3, 0.55, R["cafe:" + name], WHITE, { glow: 0.85 });
  A.panel([hw - 0.15, h + 0.38, hd + 0.16], [-1, 0, 0], [0, 1, 0], w - 0.3, 0.55, R["cafe:" + name], WHITE, { glow: 0.4 });
  A.box(-hw + 0.1, h + 0.38, hd + 0.16, hw - 0.1, h + 0.95, hd + 0.2, TRIM, { faces: "py px nx" });
  for (let x = -hw; x <= hw; x += 0.4)
    A.box(x - 0.04, h - 0.1, hd + 0.4, x + 0.04, h - 0.02, hd + 0.48, rgb(0xffd58a), { glow: 3, flash: 1, faces: "ny pz" });
  return A.geometry();
}
// A round cafe table with two stools and a folded winter umbrella.
function cafeTable(atlas, accent) {
  const A = new Parts(atlas.rects.white);
  const metal = rgb(0x2b2b2b);
  const disc = (r, y0, y1, color, n = 8) => {
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2,
        a1 = ((k + 1) / n) * Math.PI * 2;
      const p = (a, y) => [Math.cos(a) * r, y, Math.sin(a) * r];
      A.quad(p(a1, y0), p(a0, y0), p(a0, y1), p(a1, y1), color);
      A.quad([0, y1, 0], p(a1, y1), p(a0, y1), [0, y1, 0], color);
    }
  };
  disc(0.04, 0, 0.74, metal, 4);
  disc(0.36, 0.72, 0.76, rgb(0x6b4a2e));
  disc(0.3, 0.76, 0.79, SNOW, 6);
  for (const x of [-0.65, 0.65]) {
    A.box(x - 0.18, 0, -0.18, x + 0.18, 0.45, 0.18, metal, { faces: "px nx pz nz" });
    A.box(x - 0.2, 0.45, -0.2, x + 0.2, 0.5, 0.2, accent);
  }
  // Folded umbrella: pole and a slim furled canopy.
  A.box(-0.03, 0.79, -0.03, 0.03, 2.35, 0.03, metal, { faces: "px nx pz nz" });
  A.box(-0.13, 1.45, -0.13, 0.13, 2.4, 0.13, accent, { top: [0.25, 0.25], faces: "px nx pz nz" });
  A.box(-0.05, 2.4, -0.05, 0.05, 2.46, 0.05, SNOW);
  return A.geometry();
}
// The blue pavilion by the garden's north-east entry.
function bluePavilion(atlas) {
  const A = new Parts(atlas.rects.white);
  const blue = rgb(0x1d5fae);
  A.box(-1.5, 0, -1.1, 1.5, 2.5, 1.1, blue, { faces: "px nx nz pz" });
  A.panel([-1.2, 0.9, 1.11], [1, 0, 0], [0, 1, 0], 2.4, 1.1, atlas.rects.goods, WHITE, { glow: 0.45 });
  A.panel([-1.4, 2.0, 1.12], [1, 0, 0], [0, 1, 0], 2.8, 0.42, atlas.rects.pavsign, WHITE, { glow: 0.7 });
  A.box(-1.7, 2.5, -1.3, 1.7, 2.68, 1.5, rgb(0xe8ecf2), { faces: "px nx py nz pz" });
  return A.geometry();
}
// A tall vertical advert lightbox, lit on both faces.
function lightbox(atlas) {
  const A = new Parts(atlas.rects.white);
  const frame = rgb(0x2a2d31);
  A.box(-0.55, 0, -0.25, 0.55, 0.25, 0.25, frame);
  A.box(-0.5, 0.25, -0.18, 0.5, 2.9, 0.18, frame, { faces: "px nx" });
  A.panel([-0.45, 0.35, 0.181], [1, 0, 0], [0, 1, 0], 0.9, 2.45, atlas.rects.advert, WHITE, { glow: 1.1 });
  A.panel([0.45, 0.35, -0.181], [-1, 0, 0], [0, 1, 0], 0.9, 2.45, atlas.rects.advert, WHITE, { glow: 1.1 });
  A.box(-0.55, 2.9, -0.22, 0.55, 3.02, 0.22, frame);
  A.box(-0.5, 3.02, -0.18, 0.5, 3.08, 0.18, SNOW, { faces: "py" });
  return A.geometry();
}
// A rental e-scooter on its stand. Local +x forward.
function scooter(atlas) {
  const A = new Parts(atlas.rects.white);
  const body = rgb(0x31b04f);
  A.box(-0.5, 0.1, -0.09, 0.45, 0.17, 0.09, body);
  A.box(-0.6, 0, -0.04, -0.42, 0.18, 0.04, TYRE, { faces: "px nx pz nz py" });
  A.box(0.42, 0, -0.04, 0.6, 0.18, 0.04, TYRE, { faces: "px nx pz nz py" });
  A.box(0.44, 0.17, -0.03, 0.5, 1.12, 0.03, TRIM, { faces: "px nx pz nz" });
  A.box(0.42, 1.08, -0.26, 0.52, 1.13, 0.26, TRIM);
  A.box(0.5, 0.95, -0.06, 0.54, 1.02, 0.06, HEAD, { glow: 0.8, faces: "px" });
  return A.geometry();
}
// A khachkar on its plinth: carved faces both sides.
function khachkarStone(atlas) {
  const A = new Parts(atlas.rects.white);
  const tuff = rgb(0x9a6a57);
  A.box(-0.65, 0, -0.32, 0.65, 0.42, 0.32, rgb(0x7f7a74));
  A.box(-0.65, 0.42, -0.32, 0.65, 0.44, 0.32, SNOW, { faces: "py" });
  A.box(-0.45, 0.44, -0.11, 0.45, 2.3, 0.11, tuff, { faces: "px nx" });
  A.panel([-0.45, 0.44, 0.11], [1, 0, 0], [0, 1, 0], 0.9, 1.86, atlas.rects.khachkar, WHITE);
  A.panel([0.45, 0.44, -0.11], [-1, 0, 0], [0, 1, 0], 0.9, 1.86, atlas.rects.khachkar, WHITE);
  A.box(-0.52, 2.3, -0.15, 0.52, 2.46, 0.15, tuff, { top: [0.8, 0.8] });
  A.box(-0.42, 2.46, -0.12, 0.42, 2.5, 0.12, SNOW, { faces: "py" });
  return A.geometry();
}
// A bronze standing figure on a granite pedestal (generic, not a likeness).
function statue(atlas) {
  const A = new Parts(atlas.rects.white);
  const granite = rgb(0x5d5a57),
    bronze = rgb(0x4a4031);
  A.box(-1.8, 0, -1.8, 1.8, 0.3, 1.8, rgb(0x8d8a86));
  A.box(-1.0, 0.3, -1.0, 1.0, 3.0, 1.0, granite);
  A.box(-1.0, 3.0, -1.0, 1.0, 3.04, 1.0, SNOW, { faces: "py" });
  A.box(-0.28, 3.0, -0.18, -0.04, 4.0, 0.18, bronze);
  A.box(0.04, 3.0, -0.18, 0.28, 4.0, 0.18, bronze);
  A.box(-0.42, 3.7, -0.28, 0.42, 5.3, 0.28, bronze, { top: [0.92, 0.85] });
  A.box(-0.58, 4.6, -0.14, -0.4, 5.25, 0.14, bronze);
  A.box(0.4, 4.6, -0.14, 0.58, 5.25, 0.14, bronze);
  A.box(-0.13, 5.3, -0.1, 0.13, 5.42, 0.1, bronze);
  A.box(-0.17, 5.42, -0.19, 0.17, 5.82, 0.17, bronze);
  return A.geometry();
}
function bin(atlas) {
  const A = new Parts(atlas.rects.white);
  A.box(-0.24, 0, -0.24, 0.24, 0.85, 0.24, rgb(0x24412f), { faces: "px nx pz nz" });
  A.box(-0.27, 0.85, -0.27, 0.27, 0.95, 0.27, rgb(0x1b1d1f));
  return A.geometry();
}

function snowflakeParts(A, r, color) {
  // Seen face-on: the flat faces carry it; edges are millimetres.
  const bar = (len, thick) => A.box(-len / 2, -thick / 2, -0.03, len / 2, thick / 2, 0.03, color, { glow: 2.2, flash: 1, faces: "py ny pz nz" });
  for (let k = 0; k < 3; k++) {
    A.transform(new T.Matrix4().makeRotationZ((k * Math.PI) / 3), () => {
      bar(2 * r, 0.07);
      for (const s of [-1, 1])
        for (const t of [0.7])
          A.transform(
            new T.Matrix4()
              .makeTranslation(s * r * t, 0, 0)
              .multiply(new T.Matrix4().makeRotationZ(s > 0 ? Math.PI / 4 : (3 * Math.PI) / 4)),
            () => {
              A.box(0, -0.03, -0.03, r * 0.34, 0.03, 0.03, color, { glow: 2.2, flash: 1, faces: "pz nz" });
              A.transform(new T.Matrix4().makeRotationZ(-Math.PI / 2), () =>
                A.box(0, -0.03, -0.03, r * 0.34, 0.03, 0.03, color, { glow: 2.2, flash: 1, faces: "pz nz" }),
              );
            },
          );
    });
  }
}

/* -------------------------------------------------------- far versions */
// Same silhouettes and colours with far fewer faces, swapped in past a
// distance (with hysteresis), where the details are a few pixels.
const F5 = "px nx py pz nz";
function farCar(atlas, kind) {
  const A = new Parts(atlas.rects.white);
  if (kind === "bus") {
    const RED = rgb(0xb5121b);
    A.box(-5.3, 0.1, -1.25, 5.3, 1.25, 1.25, RED, { faces: F5 });
    A.box(-5.3, 1.25, -1.24, 5.3, 2.25, 1.24, GLASS, { faces: "px nx pz nz" });
    A.box(-5.3, 2.25, -1.25, 5.3, 2.75, 1.25, RED, { faces: "px nx pz nz" });
    A.box(-5.25, 2.75, -1.24, 5.25, 3.75, 1.24, GLASS, { faces: "px nx pz nz" });
    A.box(-5.3, 3.75, -1.25, 5.3, 4.2, 1.25, RED, { faces: F5 });
    return A.geometry();
  }
  if (kind === "minibus") {
    A.box(-2.9, 0.12, -1.0, 2.95, 1.25, 1.0, WHITE, { tint: 1, faces: F5 });
    A.box(-2.9, 1.25, -0.98, 2.6, 1.85, 0.98, GLASS, { faces: F5, top: [1, 1], shift: [0, 0] });
    A.box(-2.9, 1.85, -1.0, 1.75, 2.25, 1.0, WHITE, { tint: 1, faces: F5 });
    return A.geometry();
  }
  A.box(-2.25, 0.1, -0.88, 2.25, 0.95, 0.88, WHITE, { tint: 1, faces: F5 });
  A.box(-1.3, 0.95, -0.8, 0.9, 1.45, 0.8, GLASS, { top: [0.74, 0.86], shift: [-0.12, 0], faces: F5 });
  if (kind === "taxi") A.box(-0.42, 1.45, -0.3, 0.1, 1.72, 0.3, rgb(0xf6c400), { glow: 0.25, faces: F5 });
  return A.geometry();
}
function farPerson(atlas) {
  const A = new Parts(atlas.rects.white);
  A.box(-0.1, 0, -0.14, 0.1, 0.7, 0.14, [0.07, 0.07, 0.085], { faces: "px nx pz nz" });
  A.box(-0.14, 0.7, -0.24, 0.14, 1.45, 0.24, WHITE, { tint: 1, top: [0.85, 0.85], faces: F5 });
  A.box(-0.1, 1.45, -0.09, 0.1, 1.77, 0.09, rgb(0x6e5446), { faces: F5 });
  return A.geometry();
}
function farShop(atlas, sign, w, awning) {
  const A = new Parts(atlas.rects.white);
  const h = w / 2;
  A.panel([-h, 0, 0.1], [1, 0, 0], [0, 1, 0], w, 2.75, atlas.rects.display, WHITE, { glow: 0.45 });
  A.panel([-h + 0.1, 2.85, 0.2], [1, 0, 0], [0, 1, 0], w - 0.2, 0.9, atlas.rects["sign" + sign], WHITE, { glow: 0.35 });
  // Upward-facing (seen from above and the street), like the near awning's top.
  if (awning) A.quad([h, 2.81, 0.12], [-h, 2.81, 0.12], [-h, 2.26, 1.35], [h, 2.26, 1.35], WHITE, { rect: atlas.rects.stripes, tint: 1 });
  return A.geometry();
}
function farKiosk(atlas, flavour) {
  const A = new Parts(atlas.rects.white);
  const body = flavour === 0 ? rgb(0x2f5d46) : flavour === 1 ? rgb(0x5a3a26) : rgb(0x8c2a2a);
  A.box(-1.1, 0, -0.85, 1.1, 2.4, 0.85, body, { faces: "px nx pz nz" });
  A.panel([-0.95, 0.95, 0.855], [1, 0, 0], [0, 1, 0], 1.9, 1.15, atlas.rects.display, WHITE, { glow: 0.6 });
  A.box(-1.25, 2.4, -1.0, 1.25, 2.66, 1.15, SNOW, { faces: F5 });
  return A.geometry();
}
function farHut(atlas) {
  const A = new Parts(atlas.rects.white);
  A.box(-1.5, 0, -1.15, 1.5, 2.25, 1.15, rgb(0x8a5a33), { faces: "px nx pz nz" });
  A.panel([-1.25, 0.95, 1.155], [1, 0, 0], [0, 1, 0], 2.5, 0.95, atlas.rects.goods, WHITE, { glow: 0.45 });
  A.box(-1.72, 2.25, -1.5, 1.72, 3.32, 1.5, SNOW, { top: [1, 0.02], faces: "px nx py pz nz" });
  A.panel([-1.2, 2.35, 1.48], [1, 0, 0], [0, 1, 0], 2.4, 0.5, atlas.rects.fair, WHITE, { glow: 0.3 });
  for (const z of [-1.52, 1.52]) A.box(-1.6, 2.27, z - 0.04, 1.6, 2.33, z + 0.04, rgb(0xffd27a), { glow: 2, flash: 1, faces: "py pz nz" });
  return A.geometry();
}
function farInfo(atlas) {
  const A = new Parts(atlas.rects.white);
  A.box(-1.7, 0, -1.2, 1.7, 2.6, 1.2, rgb(0xe9e6df), { faces: "px nx pz nz" });
  A.box(-1.85, 2.6, -1.35, 1.85, 2.88, 1.35, rgb(0x0e5aa7), { faces: F5 });
  A.panel([-0.96, 2.92, 0.065], [1, 0, 0], [0, 1, 0], 1.92, 0.96, atlas.rects.info, WHITE, { glow: 0.5 });
  A.panel([0.96, 2.92, -0.065], [-1, 0, 0], [0, 1, 0], 1.92, 0.96, atlas.rects.info, WHITE, { glow: 0.5 });
  return A.geometry();
}

/* ------------------------------------------------------------- the street */

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax,
    dz = bz - az,
    l = dx * dx + dz * dz;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l)) : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

function surveyStreets(city) {
  const records = city.all ?? city.buildings ?? [];
  const basins = (mapData.water ?? []).map((ring) => {
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    for (let i = 0; i < ring.length; i += 2) {
      minX = Math.min(minX, ring[i]);
      maxX = Math.max(maxX, ring[i]);
      minZ = Math.min(minZ, ring[i + 1]);
      maxZ = Math.max(maxZ, ring[i + 1]);
    }
    return { p: Float32Array.from(ring), n: ring.length / 2, minX, maxX, minZ, maxZ };
  });
  const carRoads = [];
  mapData.roads.forEach((road, index) => {
    if (road.w < 6) return;
    for (let i = 0; i + 3 < road.p.length; i += 2)
      carRoads.push({ index, w: road.w, ax: road.p[i], az: road.p[i + 1], bx: road.p[i + 2], bz: road.p[i + 3] });
  });
  const inBuilding = (x, z, r) => {
    for (const b of records) if (near(b, x, z, r)) return true;
    return false;
  };
  const inWater = (x, z, r = 1) => basins.some((b) => near(b, x, z, r));
  const onCarRoad = (x, z, margin = 0) =>
    carRoads.some((s) => segDist(x, z, s.ax, s.az, s.bx, s.bz) < s.w / 2 + margin);
  const trees = [];
  for (let i = 0; i + 1 < mapData.trees.length; i += 2) trees.push(mapData.trees[i], mapData.trees[i + 1]);
  const nearTree = (x, z, r) => {
    for (let i = 0; i < trees.length; i += 2) if ((trees[i] - x) ** 2 + (trees[i + 1] - z) ** 2 < r * r) return true;
    return false;
  };
  return { records, carRoads, inBuilding, inWater, onCarRoad, nearTree };
}

// The car graph: road pieces of at most 6 m, cut where they cross the oval,
// a building or a basin, or leave the reach.
function carGraph(S) {
  const nodes = [],
    edges = [],
    index = new Map();
  const node = (x, z) => {
    const k = Math.round(x * 2) + "," + Math.round(z * 2);
    let id = index.get(k);
    if (id === undefined) {
      id = nodes.length;
      index.set(k, id);
      nodes.push({ x, z, edges: [] });
    }
    return id;
  };
  const ringRoad = new Set();
  mapData.roads.forEach((road, i) => {
    if (road.w < 7) return;
    let inside = true;
    for (let k = 0; k < road.p.length && inside; k += 2) inside = stadium(road.p[k], road.p[k + 1]) < 10;
    if (inside) ringRoad.add(i);
  });
  const ok = (x, z) =>
    Math.hypot(x, z) < REACH && stadium(x, z) > 1.2 && !S.inBuilding(x, z, 0.8) && !S.inWater(x, z, 0.5);
  mapData.roads.forEach((road, ri) => {
    if (road.w < 7) return;
    const ring = ringRoad.has(ri);
    // Narrow streets with parking both sides run one way (direction by hash).
    const oneway = ring ? 0 : road.w < 9 ? (((ri * 2654435761) >>> 0) % 2 ? 1 : -1) : 0;
    for (let k = 0; k + 3 < road.p.length; k += 2) {
      const ax = road.p[k],
        az = road.p[k + 1],
        bx = road.p[k + 2],
        bz = road.p[k + 3];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.5) continue;
      const steps = Math.max(1, Math.ceil(len / 6));
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps,
          t1 = (s + 1) / steps;
        const x0 = ax + (bx - ax) * t0,
          z0 = az + (bz - az) * t0,
          x1 = ax + (bx - ax) * t1,
          z1 = az + (bz - az) * t1;
        if (!ok(x0, z0) || !ok(x1, z1) || !ok((x0 + x1) / 2, (z0 + z1) / 2)) continue;
        const a = node(x0, z0),
          b = node(x1, z1);
        if (a === b) continue;
        const l = Math.hypot(x1 - x0, z1 - z0);
        // The ring is one way, counter-clockwise seen from above (north is -z).
        let dir = oneway;
        if (ring) {
          const cx = x0 - OVAL.x,
            cz = z0 - OVAL.z;
          const cross = cx * -(z1 - z0) - -cz * (x1 - x0); // in (x, north) axes
          dir = cross > 0 ? 1 : -1;
        }
        const lane = ring ? road.w / 4 : road.w >= 9 ? Math.min(2.8, Math.max(1.3, road.w / 2 - 3.2)) : 0;
        const e = {
          a,
          b,
          ax: x0,
          az: z0,
          bx: x1,
          bz: z1,
          len: l,
          dx: (x1 - x0) / l,
          dz: (z1 - z0) / l,
          w: road.w,
          dir,
          lane,
          lanes: ring ? 2 : 1,
          ring,
          wide: road.w >= 11,
        };
        nodes[a].edges.push(edges.length);
        nodes[b].edges.push(edges.length);
        edges.push(e);
      }
    }
  });
  // Exits: a loose end out near the haze; the car leaves and comes back.
  for (const n of nodes) n.portal = n.edges.length === 1 && Math.hypot(n.x, n.z) > REACH - 45;
  return { nodes, edges };
}

// Pedestrian paths: pavements beside the car roads and the footways.
// PLAYER-25 FEST: where the 2027 and its walk-in globes stand, in the
// Khachkar park's frame, after the owner's three marks on the map: the
// sign in the entry block across Nalbandyan from the National Gallery,
// between the long walks, and one globe on each long walk at the same
// depth, so the walks' people pass straight through them.
const FEST = { u: 10.5, v: -1.25, globeV: [14.7, -17.2] };

function walkPaths(S) {
  const paths = [];
  const okWalk = (x, z, park) =>
    Math.hypot(x, z) < (park ? PLAY_RADIUS - 8 : PEOPLE_REACH) &&
    stadium(x, z) > -15 &&
    !S.inBuilding(x, z, 0.5) &&
    !S.inWater(x, z, 0.6) &&
    Math.hypot(x - SPAWN.x, z - SPAWN.z) > 12;
  const addRun = (pts, park = false) => {
    let run = [];
    const flush = () => {
      if (run.length >= 4) {
        const cum = [0];
        for (let i = 1; i < run.length; i++) cum.push(cum[i - 1] + Math.hypot(run[i][0] - run[i - 1][0], run[i][1] - run[i - 1][1]));
        if (cum[cum.length - 1] > 12) paths.push({ pts: run, cum, len: cum[cum.length - 1] });
      }
      run = [];
    };
    for (const p of pts) {
      if (p && okWalk(p[0], p[1], park)) run.push(p);
      else flush();
    }
    flush();
  };
  for (const road of mapData.roads) {
    const footway = road.w < 6;
    const sides = footway ? [0] : [-1, 1];
    for (const side of sides) {
      const pts = [];
      for (let k = 0; k + 3 < road.p.length; k += 2) {
        const ax = road.p[k],
          az = road.p[k + 1],
          bx = road.p[k + 2],
          bz = road.p[k + 3];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.5) continue;
        const dx = (bx - ax) / len,
          dz = (bz - az) / len;
        const off = footway ? 0 : road.w / 2 + 1.8;
        const steps = Math.max(1, Math.ceil(len / 3));
        for (let s = k === 0 ? 0 : 1; s <= steps; s++) {
          const t = (s / steps) * len;
          const x = ax + dx * t - dz * off * side,
            z = az + dz * t + dx * off * side;
          // A pavement point that falls on another carriageway breaks the run.
          pts.push(!footway && S.onCarRoad(x, z, 0.4) ? null : footway && S.onCarRoad(x, z, -1) ? null : [x, z]);
        }
      }
      addRun(pts);
    }
  }
  // The oval's rim: a promenade round the square (people keep to the edge).
  const rim = [];
  for (let k = 0; k <= 64; k++) {
    const t = (k / 64) * Math.PI * 2;
    const L = OVAL.straight,
      R = OVAL.halfWidth - 2.2;
    // Stadium perimeter parameterised by angle about each end.
    const per = 2 * L * 2 + 2 * Math.PI * R;
    let d = (k / 64) * per,
      along,
      side;
    if (d < 2 * L) {
      along = -L + d;
      side = R;
    } else if ((d -= 2 * L) < Math.PI * R) {
      const a = d / R;
      along = L + Math.sin(a) * R;
      side = Math.cos(a) * R;
    } else if ((d -= Math.PI * R) < 2 * L) {
      along = L - d;
      side = -R;
    } else {
      d -= 2 * L;
      const a = d / R;
      along = -L - Math.sin(a) * R;
      side = -Math.cos(a) * R;
    }
    void t;
    rim.push([OVAL.x + OVAL.ax * along + OVAL.az * side, OVAL.z + OVAL.az * along - OVAL.ax * side]);
  }
  addRun(rim);
  // PLAYER-17 PARK: the parks' promenades and walks.
  for (const walk of PARK.PARK_WALKS) addRun(walk, true);
  return paths;
}

function pathAt(path, s, out) {
  const { pts, cum } = path;
  let lo = 0,
    hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= s) lo = mid;
    else hi = mid;
  }
  const span = cum[hi] - cum[lo] || 1,
    t = Math.max(0, Math.min(1, (s - cum[lo]) / span));
  out.x = pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t;
  out.z = pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t;
  out.dx = (pts[hi][0] - pts[lo][0]) / span;
  out.dz = (pts[hi][1] - pts[lo][1]) / span;
  return out;
}

/* ------------------------------------------------------------------ build */

export function createStreetLife(scene, city) {
  const random = seeded(1214);
  const atlas = makeAtlas();
  const S = surveyStreets(city);
  const graph = carGraph(S);
  const paths = walkPaths(S);
  const lamps = (() => {
    try {
      return lampSites(mapData, PLAY_RADIUS + 20);
    } catch {
      return [];
    }
  })();

  // Geometries.
  const G = {
    sedan: trafficCar(atlas, "sedan"),
    // PLAYER-19 TRAFFIC: other bodies for moving traffic (index 0 is sedan).
    sedans: ["hybrid", "suv", "boxy", "fourbyfour"].map((n) => trafficCar(atlas, n)),
    taxi: trafficCar(atlas, "hybrid", { sign: true }),
    police: policeCar(atlas),
    minibus: minibus(atlas),
    bus: doubleDecker(atlas),
    walk: [0, 1, 2, 3].map((p) => person(atlas, p)),
    kiosks: [0, 1, 2].map((f) => kiosk(atlas, f)),
    hut: hut(atlas),
    info: infoPavilion(atlas),
    far: {
      sedan: trafficCar(atlas, "sedan", { far: true }),
      sedans: ["hybrid", "suv", "boxy", "fourbyfour"].map((n) => trafficCar(atlas, n, { far: true })),
      taxi: trafficCar(atlas, "hybrid", { far: true, sign: true }),
      police: farPolice(atlas),
      minibus: farCar(atlas, "minibus"),
      bus: farCar(atlas, "bus"),
      person: farPerson(atlas),
      kiosks: [0, 1, 2].map((f) => farKiosk(atlas, f)),
      hut: farHut(atlas),
      info: farInfo(atlas),
    },
  };
  // Snowflakes: one local geometry per colour, placed per lamp.
  const flakeGeometry = [rgb(0xdfeeff), rgb(0xffe2a8)].map((color) => {
    const A = new Parts(atlas.rects.white);
    snowflakeParts(A, 0.55, color);
    return A.geometry();
  });
  const shopGeometries = new Map();
  const farOf = new Map(); // near geometry -> far geometry
  const shopGeometry = (sign, w, awning) => {
    const key = sign + ":" + w + ":" + awning;
    if (!shopGeometries.has(key)) {
      const near = shopfront(atlas, sign, w, awning);
      shopGeometries.set(key, near);
      farOf.set(near, farShop(atlas, sign, w, awning));
    }
    return shopGeometries.get(key);
  };

  /* Static placement first: shops, kiosks, fair, info, lamp lights. */
  const statics = []; // {geometry, matrix, color, building?}
  const taken = []; // [x, z, r] of placed props
  const free = (x, z, r) => taken.every(([tx, tz, tr]) => Math.hypot(tx - x, tz - z) > tr + r);
  const yawMatrix = (x, y, z, yaw, sx = 1, sy = 1, sz = 1) =>
    new T.Matrix4().compose(
      new T.Vector3(x, y, z),
      new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), yaw),
      new T.Vector3(sx, sy, sz),
    );
  // Local +z (front) to world (fx, fz): yaw = atan2(fx, fz).
  const faceYaw = (fx, fz) => Math.atan2(fx, fz);

  // Shopfronts (PLAYER-17 PARK): named local places only, no scattered
  // generic signs. Drinks World is in the Paronyan theatre's ground floor,
  // on the corner nearest the garden; the garden cafes are pavilions (below).
  {
    const shop = PARK.THEATRE_SHOP;
    const bi = mapData.buildings.findIndex((b) => b.n === shop.building);
    const b = bi >= 0 ? S.records[bi] : null;
    let best = null;
    if (b) {
      let area = 0;
      for (let i = 0, j = b.n - 1; i < b.n; j = i++) area += b.p[j * 2] * b.p[i * 2 + 1] - b.p[i * 2] * b.p[j * 2 + 1];
      for (let i = 0; i < b.n; i++) {
        const j = (i + 1) % b.n;
        const ax = b.p[i * 2],
          az = b.p[i * 2 + 1],
          bx = b.p[j * 2],
          bz = b.p[j * 2 + 1];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 7.5) continue;
        const ex = (bx - ax) / len,
          ez = (bz - az) / len;
        let nx = ez,
          nz = -ex;
        if (area <= 0) (nx = -nx), (nz = -nz);
        // The end of the edge nearer the garden: the corner.
        for (const t of [3.6, len - 3.6]) {
          const x = ax + ex * t + nx * 0.4,
            z = az + ez * t + nz * 0.4;
          if (S.inBuilding(x + nx * 1.4, z + nz * 1.4, 0.3) || S.onCarRoad(x + nx * 1.6, z + nz * 1.6, 0.2)) continue;
          const d = Math.hypot(x - shop.toward[0], z - shop.toward[1]);
          if (!best || d < best.d) best = { x, z, yaw: faceYaw(nx, nz), d };
        }
      }
    }
    if (best)
      statics.push({
        geometry: shopGeometry(atlas.rects.drinksSign, 6, true),
        matrix: yawMatrix(best.x, 0, best.z, best.yaw),
        color: new T.Color(0.12, 0.2, 0.42),
        building: b,
        named: shop.name,
      });
  }

  // Free pavement for kiosks and the fair: off carriageways, buildings,
  // basins, the oval, trees, lamps, the start and each other.
  const propClear = (x, z, hw, hd, yaw, margin) => {
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    for (const [u, v] of [
      [0, 0],
      [hw, hd],
      [-hw, hd],
      [hw, -hd],
      [-hw, -hd],
      [hw, 0],
      [-hw, 0],
    ]) {
      // local x -> world (c, -s), local z -> world (s, c)
      const px = x + u * c + v * s,
        pz = z - u * s + v * c;
      if (
        S.onCarRoad(px, pz, 0.9) ||
        PARK.inPark(px, pz, -2) ||
        S.inBuilding(px, pz, margin) ||
        S.inWater(px, pz, 1) ||
        stadium(px, pz) < 1.5 ||
        S.nearTree(px, pz, 1.4) ||
        lamps.some((l) => Math.hypot(l[0] - px, l[1] - pz) < 1.2) ||
        onWalk(px, pz, 1.1)
      )
        return false;
    }
    return Math.hypot(x - SPAWN.x, z - SPAWN.z) > SPAWN.clear && free(x, z, Math.max(hw, hd));
  };
  // Walkers keep their paths: no prop stands on one.
  const walkSegs = [];
  for (const p of paths)
    for (let i = 1; i < p.pts.length; i++) walkSegs.push([p.pts[i - 1][0], p.pts[i - 1][1], p.pts[i][0], p.pts[i][1]]);
  const onWalk = (x, z, r) => walkSegs.some((w) => segDist(x, z, w[0], w[1], w[2], w[3]) < r);
  // Facing: the nearest car road (front to the passers-by).
  const facingRoad = (x, z) => {
    let best = Infinity,
      fx = 0,
      fz = 1;
    for (const s of S.carRoads) {
      const dx = s.bx - s.ax,
        dz = s.bz - s.az,
        l = dx * dx + dz * dz;
      const t = l ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l)) : 0;
      const px = s.ax + dx * t - x,
        pz = s.az + dz * t - z,
        d = Math.hypot(px, pz);
      if (d < best) {
        best = d;
        fx = px / (d || 1);
        fz = pz / (d || 1);
      }
    }
    return { yaw: faceYaw(fx, fz), d: best };
  };
  const pavementSpots = [];
  for (const p of paths)
    for (let s = 2; s < p.len - 2; s += 4) {
      const q = pathAt(p, s, {});
      const r = Math.hypot(q.x, q.z);
      if (r < 35 || r > 150) continue;
      pavementSpots.push({ x: q.x, z: q.z, dx: q.dx, dz: q.dz, r, path: p, s });
    }
  // Order spots by a seeded shuffle weighted toward the square.
  pavementSpots.forEach((p) => (p.key = p.r / 150 + random() * 0.8));
  pavementSpots.sort((a, b) => a.key - b.key);

  // The fair: a short row of huts along one pavement, near the square.
  const huts = [];
  for (const spot of pavementSpots) {
    if (huts.length) break;
    if (spot.r > 120) continue;
    // Try both sides of the walkway, set back 2.6 m from its line.
    for (const side of [1, -1]) {
      const row = [];
      for (let k = 0; k < COUNTS.huts; k++) {
        const q = pathAt(spot.path, spot.s + k * 3.9, {});
        if (spot.s + k * 3.9 > spot.path.len - 2) break;
        const nx = -q.dz * side,
          nz = q.dx * side;
        const x = q.x + nx * 3.6,
          z = q.z + nz * 3.6;
        const yaw = faceYaw(-nx, -nz);
        if (!propClear(x, z, 1.75, 1.6, yaw, 0.8) || row.some((h) => Math.hypot(h.x - x, h.z - z) < 3.4)) break;
        row.push({ x, z, yaw });
      }
      if (row.length >= Math.min(4, COUNTS.huts)) {
        huts.push(...row);
        break;
      }
    }
  }
  for (const h of huts) {
    taken.push([h.x, h.z, 1.9]);
    statics.push((h.static = { geometry: G.hut, matrix: yawMatrix(h.x, 0, h.z, h.yaw), color: new T.Color(1, 1, 1) }));
  }

  // Tourist information pavilion: representative, on the pavement nearest
  // the square's south-east side (toward Nalbandyan); not the surveyed
  // office (that is at 2/1 Nalbandyan, near the metro, off this map's core).
  let info = null;
  {
    const target = { x: 60, z: 40 };
    const sorted = [...pavementSpots].sort(
      (a, b) => Math.hypot(a.x - target.x, a.z - target.z) - Math.hypot(b.x - target.x, b.z - target.z),
    );
    for (const spot of sorted) {
      const { yaw } = facingRoad(spot.x, spot.z);
      const ix = spot.x - Math.sin(yaw) * 3,
        iz = spot.z - Math.cos(yaw) * 3;
      if (propClear(ix, iz, 2.1, 1.5, yaw, 1)) {
        info = { x: ix, z: iz, yaw };
        taken.push([ix, iz, 2.6]);
        statics.push({ geometry: G.info, matrix: yawMatrix(ix, 0, iz, yaw), color: new T.Color(1, 1, 1) });
        break;
      }
    }
  }

  // Kiosks, spread out.
  const kiosks = [];
  for (const spot of pavementSpots) {
    if (kiosks.length >= COUNTS.kiosks) break;
    if (kiosks.some((k) => Math.hypot(k.x - spot.x, k.z - spot.z) < 24)) continue;
    const { yaw, d } = facingRoad(spot.x, spot.z);
    if (d > 9) continue;
    // Set back from the walkway, away from the kerb, front to the street.
    let kx = 0,
      kz = 0,
      fits = false;
    for (const back of [2.3, 3.0, 3.8, -2.6]) {
      kx = spot.x - Math.sin(yaw) * back;
      kz = spot.z - Math.cos(yaw) * back;
      if ((fits = propClear(kx, kz, 1.5, 1.4, yaw, 0.4))) break;
    }
    if (!fits) continue;
    const flavour = kiosks.length % 3;
    const st = { geometry: G.kiosks[flavour], matrix: yawMatrix(kx, 0, kz, yaw), color: new T.Color(1, 1, 1) };
    kiosks.push({ x: kx, z: kz, yaw, static: st });
    taken.push([kx, kz, 1.9]);
    statics.push(st);
  }

  // Snowflakes on lamp posts near the square, facing along the street, and
  // garlands strung between facing lamps across the avenues (one merged
  // geometry: static, never hidden).
  const deco = new Parts(atlas.rects.white);
  const decoLamps = deco;
  const modern = lamps.filter((l) => !l[3]).sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
  let flakes = 0;
  for (const l of modern) {
    if (flakes >= COUNTS.snowflakes) break;
    if (Math.hypot(l[0], l[1]) > 170) break;
    // Local -z of a lamp points at its street; local x runs along it.
    const yaw = l[2];
    const m = new T.Matrix4()
      .makeTranslation(l[0], 0, l[1])
      .multiply(new T.Matrix4().makeRotationY(yaw))
      .multiply(new T.Matrix4().makeTranslation(0, 5.0, -0.25))
      .multiply(new T.Matrix4().makeRotationY(Math.PI / 2));
    statics.push({ geometry: flakeGeometry[flakes % 3 ? 0 : 1], matrix: m, color: new T.Color(1, 1, 1), deco: true });
    flakes++;
  }
  let garlands = 0;
  const garlandList = [];
  function stringGarland(a, b, H, unused, H2 = H) {
    // Near: wire, bulbs and drops. Far: every other bulb, no wire or drops.
    const deco = new Parts(atlas.rects.white),
      far = new Parts(atlas.rects.white);
    const bestD = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.ceil(bestD / 0.65);
    const sag = Math.min(1.4, bestD * 0.05);
    let prev = null;
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const x = a[0] + (b[0] - a[0]) * t,
        z = a[1] + (b[1] - a[1]) * t,
        y = H + (H2 - H) * t - sag * 4 * t * (1 - t);
      if (prev) {
        // Wire.
        const mx = (x + prev[0]) / 2,
          my = (y + prev[1]) / 2,
          mz = (z + prev[2]) / 2;
        const len = Math.hypot(x - prev[0], y - prev[1], z - prev[2]);
        const m = new T.Matrix4().lookAt(new T.Vector3(prev[0], prev[1], prev[2]), new T.Vector3(x, y, z), new T.Vector3(0, 1, 0));
        m.setPosition(mx, my, mz);
        deco.transform(m, () => deco.box(-0.012, -0.012, -len / 2, 0.012, 0.012, len / 2, [0.05, 0.05, 0.05], { faces: "px ny" }));
      }
      const warm = k % 4 === 0 ? rgb(0xcfe4ff) : rgb(0xffdca0);
      deco.box(x - 0.045, y - 0.12, z - 0.045, x + 0.045, y - 0.03, z + 0.045, warm, { glow: 3, flash: 1, faces: "px nx ny pz nz" });
      if (k % 2 === 0) far.box(x - 0.06, y - 0.13, z - 0.06, x + 0.06, y - 0.02, z + 0.06, warm, { glow: 3, flash: 1, faces: "px ny pz" });
      // Hanging drops every few bulbs.
      if (k % 3 === 1)
        deco.box(x - 0.012, y - 0.75, z - 0.012, x + 0.012, y - 0.03, z + 0.012, warm, { glow: 2.5, flash: 1, faces: "px pz" });
      prev = [x, y, z];
    }
    garlands++;
    garlandList.push([a[0], a[1], b[0], b[1]]);
    const near = deco.geometry();
    farOf.set(near, far.geometry());
    statics.push({ geometry: near, matrix: new T.Matrix4(), color: new T.Color(1, 1, 1), deco: true, seg: [a[0], a[1], b[0], b[1]] });
  }
  // PLAYER-22 FEST: across the approach avenues, between facing lamps, a
  // canopy of icicle curtains: three layered lines of cool-white drops with
  // warm outlined stars, every bulb in the one fest-lights Points draw (no
  // wire geometry: at night only the bulbs read, as in the street itself).
  const fest = new FestLights(22);
  const curtainList = [];
  function curtainSpan(a, b, H) {
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      d = Math.hypot(dx, dz);
    const ux = dx / d,
      uz = dz / d,
      // Along the street (perpendicular to the span).
      sx = -uz,
      sz = ux;
    const layers = [
      [-1.8, 0.25, 1.5],
      [0, 0, 2.1],
      [1.8, 0.25, 1.5],
    ];
    layers.forEach(([off, lift, longest], li) => {
      const A = [a[0] + ux * 0.3 + sx * off, H + lift, a[1] + uz * 0.3 + sz * off],
        B = [b[0] - ux * 0.3 + sx * off, H + lift, b[1] - uz * 0.3 + sz * off];
      curtain(fest, A, B, Math.min(0.9, d * 0.035), curtainList.length * 7 + li, { longest, stars: li === 1 ? 3.0 : 4.2 });
    });
    curtainList.push([a[0], a[1], b[0], b[1]]);
  }
  // Where: across the avenues that run out from the square (the road's
  // direction within 35 degrees of radial), from just outside the oval out
  // to 125 m, nearest first, one canopy per 7 m of street, each spanning
  // kerb to kerb plus 1.4 m over the pavements. A span whose ends would sit
  // in a building or over another carriageway is left out.
  {
    const spans = [];
    for (const r of S.carRoads) {
      const len = Math.hypot(r.bx - r.ax, r.bz - r.az);
      if (len < 2) continue;
      const ux = (r.bx - r.ax) / len,
        uz = (r.bz - r.az) / len;
      for (let t = 1.5; t < len - 1.5; t += 3.5) {
        const mx = r.ax + ux * t,
          mz = r.az + uz * t,
          R = Math.hypot(mx, mz);
        if (R < 40 || R > 125 || stadium(mx, mz) < 8) continue;
        if (Math.abs((ux * mx + uz * mz) / R) < 0.82) continue;
        const half = r.w / 2 + 1.4,
          a = [mx - uz * half, mz + ux * half],
          b = [mx + uz * half, mz - ux * half];
        if (S.inBuilding(a[0], a[1], 0.6) || S.inBuilding(b[0], b[1], 0.6)) continue;
        if (S.onCarRoad(a[0], a[1], -0.2) || S.onCarRoad(b[0], b[1], -0.2)) continue;
        spans.push({ a, b, R });
      }
    }
    spans.sort((p, q) => p.R - q.R);
    for (const { a, b } of spans) {
      if (curtainList.length >= COUNTS.curtains) break;
      const mx = (a[0] + b[0]) / 2,
        mz = (a[1] + b[1]) / 2;
      if (curtainList.some((g) => Math.hypot((g[0] + g[2]) / 2 - mx, (g[1] + g[3]) / 2 - mz) < 7)) continue;
      curtainSpan(a, b, 6.7);
    }
  }
  // Festoons along the kerb, lamp to lamp on the same side of the street.
  const all = [...lamps].sort((p, q) => Math.hypot(p[0], p[1]) - Math.hypot(q[0], q[1]));
  for (let i = 0; i < all.length && garlands < COUNTS.garlands; i++) {
    const a = all[i];
    if (Math.hypot(a[0], a[1]) > 150) break;
    const fa = [-Math.sin(a[2]), -Math.cos(a[2])];
    let best = null,
      bestD = Infinity;
    for (let j = 0; j < all.length; j++) {
      const b = all[j];
      if (j === i) continue;
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (d < 12 || d > 42 || d > bestD) continue;
      const fb = [-Math.sin(b[2]), -Math.cos(b[2])];
      if (fa[0] * fb[0] + fa[1] * fb[1] < 0.9) continue;
      // The line between them runs along the street, not across it.
      if (Math.abs(((b[0] - a[0]) * fa[0] + (b[1] - a[1]) * fa[1]) / d) > 0.25) continue;
      if (garlandList.some((g) => (g[0] === b[0] && g[1] === b[1]) || (g[2] === b[0] && g[3] === b[1] && g[0] === a[0]))) continue;
      // PLAYER-22 FEST: the same festoon strung the other way round.
      if (garlandList.some((g) => Math.hypot(g[0] - b[0], g[1] - b[1]) < 0.5 && Math.hypot(g[2] - a[0], g[3] - a[1]) < 0.5)) continue;
      // It stays over the pavement: no point of it over a carriageway.
      let crosses = false;
      for (let t = 0.2; t < 0.85 && !crosses; t += 0.2)
        crosses = S.onCarRoad(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 0.5) || stadium(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) < 0;
      if (crosses) continue;
      best = b;
      bestD = d;
    }
    if (!best) continue;
    // Hang them on the street side of the posts.
    const off = 0.18;
    stringGarland([a[0] + fa[0] * off, a[1] + fa[1] * off], [best[0] + fa[0] * off, best[1] + fa[1] * off], a[3] ? 4.2 : 6.6, decoLamps, best[3] ? 4.2 : 6.6);
  }
  /* PLAYER-17 PARK: Shahumyan garden (2750 fountains) and Khachkar park.
     Ground, basins and monuments are world-space pieces cut into 48 m cells
     so each is frustum-culled; props are instances. */
  const parkReport = { cafes: [], skipped: [] };
  {
    // PLAYER-19 LAND: each cell has a near and a far version. Paving,
    // basins and monuments go into both (cell() hands back a tee); the
    // modelled beds put their fine lawn mesh and coping slabs in the near
    // one and a coarse stand-in in the far one.
    const cells = new Map();
    const pairOf = (x, z) => {
      const key = Math.floor(x / 48) + ":" + Math.floor(z / 48);
      if (!cells.has(key)) {
        const near = new Parts(atlas.rects.white),
          far = new Parts(atlas.rects.white);
        const tee = {
          quad: (...a) => (near.quad(...a), far.quad(...a)),
          box: (...a) => (near.box(...a), far.box(...a)),
          panel: (...a) => (near.panel(...a), far.panel(...a)),
          transform: (m, fn) => near.transform(m, () => far.transform(m, fn)),
        };
        cells.set(key, { near, far, tee });
      }
      return cells.get(key);
    };
    const cell = (x, z) => pairOf(x, z).tee;
    // PLAYER-19 LAND: small ground detail (tufts, drifts, snow on copings,
    // inset bands, hedge snow) goes in separate cells that drop out past
    // the deco distance.
    const details = new Map();
    const detailCell = (x, z) => {
      const key = Math.floor(x / 48) + ":" + Math.floor(z / 48);
      if (!details.has(key)) details.set(key, new Parts(atlas.rects.white));
      return details.get(key);
    };
    const R = atlas.rects;
    const PAVE = rgb(0xd8d4cc),
      PAVE2 = rgb(0xc4bfb6),
      RIM = rgb(0x8a8580),
      LAWN = atlas.rects.lawn;
    // A flat quad facing up from four world (x, z) corners.
    const ground = (A, pts, y, color, opts = {}, spin = 0) => {
      let q = pts.map(([x, z]) => [x, y, z]);
      const ab = [q[1][0] - q[0][0], q[1][2] - q[0][2]],
        ac = [q[2][0] - q[0][0], q[2][2] - q[0][2]];
      if (ab[1] * ac[0] - ab[0] * ac[1] < 0) q = [q[0], q[3], q[2], q[1]];
      for (let k = 0; k < spin; k++) q.push(q.shift());
      A.quad(q[0], q[1], q[2], q[3], color, opts);
    };
    const rectIn = (P, u0, u1, v0, v1) => [P.at(u0, v0), P.at(u1, v0), P.at(u1, v1), P.at(u0, v1)];
    let rnd = seeded(1750);
    // Paved strips in pieces of up to 12 m, kept where inside the outline,
    // with snow pushed to their edges.
    const pave = (P, u0, u1, v0, v1) => {
      const n = Math.max(1, Math.round((u1 - u0) / 4)),
        m = Math.max(1, Math.round((v1 - v0) / 4));
      for (let i = 0; i < n; i++)
        for (let j = 0; j < m; j++) {
          const a = u0 + ((u1 - u0) * i) / n,
            b = u0 + ((u1 - u0) * (i + 1)) / n,
            c = v0 + ((v1 - v0) * j) / m,
            d = v0 + ((v1 - v0) * (j + 1)) / m;
          const [x, z] = P.at((a + b) / 2, (c + d) / 2);
          if (!P.has(x, z, -0.5) && !P.has(...P.at(a, c)) && !P.has(...P.at(b, d))) continue;
          ground(cell(x, z), rectIn(P, a, b, c, d), 0.1, rnd() < 0.5 ? PAVE : PAVE2, { rect: R.paving }, Math.floor(rnd() * 2) * 2);
        }
      if (v1 - v0 < 8)
        for (const v of [v0, v1 - 0.4])
          for (let i = 0; i < n; i++) {
            const a = u0 + ((u1 - u0) * i) / n,
              b = u0 + ((u1 - u0) * (i + 1)) / n;
            const [x, z] = P.at((a + b) / 2, v);
            if (P.has(x, z, -0.5)) ground(cell(x, z), rectIn(P, a, b, v, v + 0.4), 0.105, SNOW);
          }
    };
    // A diagonal path, in 6 m pieces.
    const diagonal = (P, u0, v0, u1, v1, w) => {
      const L = Math.hypot(u1 - u0, v1 - v0),
        du = (u1 - u0) / L,
        dv = (v1 - v0) / L,
        n = Math.ceil(L / 6);
      for (let i = 0; i < n; i++) {
        const t0 = (L * i) / n,
          t1 = (L * (i + 1)) / n;
        const c = (t) => [u0 + du * t, v0 + dv * t];
        const [a, b] = [c(t0), c(t1)];
        const pts = [P.at(a[0] - dv * w / 2, a[1] + du * w / 2), P.at(b[0] - dv * w / 2, b[1] + du * w / 2), P.at(b[0] + dv * w / 2, b[1] - du * w / 2), P.at(a[0] + dv * w / 2, a[1] - du * w / 2)];
        const [x, z] = P.at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        if (P.has(x, z, 0.5)) ground(cell(x, z), pts, 0.098, PAVE, { rect: R.paving });
      }
    };

    /* PLAYER-19 LAND: modelled ground. Every lawn between the walks is a
       raised bed: a stone retaining wall with a coping, a gently crowned
       lawn, snow drifted against the walls, dormant grass tufts, hedges on
       the street side and a darker inset band on the paving. Beds are
       convex polygons in (u, v): the grid left between the paved strips,
       split by the Khachkar diagonals. Garden: low granite kerbs, as in the
       2750 photos; Khachkar: knee-high pale travertine walls with the
       khachkars standing on the raised lawn. */
    const LANDS = new Map([
      [PARK.GARDEN, { H: 0.3, t: 0.24, crown: 0.2, wall: rgb(0x8f8b85), cope: rgb(0xb7b2a9), band: rgb(0x77736d), hedgeV: 17, soil: 0.4 }],
      [PARK.KHACHKAR, { H: 0.5, t: 0.32, crown: 0.16, wall: rgb(0xcfc2aa), cope: rgb(0xe2d8c4), band: rgb(0x9d958a), hedgeV: 28, soil: 0 }],
    ]);
    const bedsOf = new Map([
      [PARK.GARDEN, []],
      [PARK.KHACHKAR, []],
    ]);
    const clipPoly = (poly, a, b, c) => {
      const out = [];
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i],
          q = poly[(i + 1) % poly.length];
        const dp = a * p[0] + b * p[1] + c,
          dq = a * q[0] + b * q[1] + c;
        if (dp >= 0) out.push(p);
        if (dp >= 0 !== dq >= 0) {
          const k = dp / (dp - dq);
          out.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]);
        }
      }
      return out;
    };
    const polyArea = (poly) => {
      let a = 0;
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i],
          q = poly[(i + 1) % poly.length];
        a += p[0] * q[1] - q[0] * p[1];
      }
      return a / 2;
    };
    // Edges of a counter-clockwise polygon with inward normals:
    // n . (u, v) + c is the distance inside that edge.
    const edgesOf = (poly) =>
      poly.map((p, i) => {
        const q = poly[(i + 1) % poly.length];
        const L = Math.hypot(q[0] - p[0], q[1] - p[1]),
          ex = (q[0] - p[0]) / L,
          ey = (q[1] - p[1]) / L;
        return { p, q, L, ex, ey, nx: -ey, ny: ex, c: ey * p[0] - ex * p[1] };
      });
    // Unpaved grid cells between the holes, merged along u, then cut by the
    // diagonal walks.
    const bedPolys = (P, holes, diags) => {
      const us = new Set([0, P.length]),
        vs = new Set([-P.half, P.half]);
      for (const [a, b, c, d] of holes) {
        us.add(Math.max(0, Math.min(P.length, a)));
        us.add(Math.max(0, Math.min(P.length, b)));
        vs.add(Math.max(-P.half, Math.min(P.half, c)));
        vs.add(Math.max(-P.half, Math.min(P.half, d)));
      }
      const U = [...us].sort((a, b) => a - b),
        V = [...vs].sort((a, b) => a - b);
      const hole = (u, v) => holes.some(([a, b, c, d]) => u > a && u < b && v > c && v < d);
      let polys = [];
      for (let j = 0; j + 1 < V.length; j++) {
        const v0 = V[j],
          v1 = V[j + 1];
        if (v1 - v0 < 1) continue;
        let start = null;
        for (let i = 0; i < U.length; i++) {
          const open = i + 1 < U.length && !hole((U[i] + U[i + 1]) / 2, (v0 + v1) / 2);
          if (open && start === null) start = U[i];
          if (!open && start !== null) {
            if (U[i] - start > 1.5)
              polys.push([
                [start, v0],
                [U[i], v0],
                [U[i], v1],
                [start, v1],
              ]);
            start = null;
          }
        }
      }
      for (const [u0, v0, u1, v1, w] of diags) {
        const L = Math.hypot(u1 - u0, v1 - v0),
          nx = -(v1 - v0) / L,
          ny = (u1 - u0) / L,
          c = -(nx * u0 + ny * v0);
        const lo = [Math.min(u0, u1), Math.min(v0, v1)],
          hi = [Math.max(u0, u1), Math.max(v0, v1)];
        polys = polys.flatMap((poly) => {
          const inBox = poly.every(([u, v]) => u >= lo[0] - 0.01 && u <= hi[0] + 0.01 && v >= lo[1] - 0.01 && v <= hi[1] + 0.01);
          if (!inBox) return [poly];
          return [clipPoly(poly, nx, ny, c - w / 2), clipPoly(poly, -nx, -ny, -c - w / 2)];
        });
      }
      return polys.filter((poly) => poly.length >= 3 && polyArea(poly) > 3);
    };
    const vert = (A, p, n, uv, col) => {
      A.p.push(p[0], p[1], p[2]);
      A.n.push(n[0], n[1], n[2]);
      A.uv.push(uv[0], uv[1]);
      A.c.push(col[0], col[1], col[2]);
      A.l.push(0, 0, 0);
      return A.p.length / 3 - 1;
    };
    const triUp = (A, i0, i1, i2) => {
      const q = A.p;
      const cy = (q[i1 * 3 + 2] - q[i0 * 3 + 2]) * (q[i2 * 3] - q[i0 * 3]) - (q[i1 * 3] - q[i0 * 3]) * (q[i2 * 3 + 2] - q[i0 * 3 + 2]);
      if (cy >= 0) A.i.push(i0, i1, i2);
      else A.i.push(i0, i2, i1);
    };
    const jitter = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
    const SOIL = rgb(0x6a5848),
      DRY = [rgb(0xb49a6a), rgb(0xa08655), rgb(0xc2ad80)],
      HEDGE = [rgb(0x2c4529), rgb(0x34502f), rgb(0x283f26)];
    const buildBed = (P, poly, L, hedge) => {
      const E = edgesOf(poly);
      const G = L.t + L.soil; // the lawn starts past a soil margin
      const inner = E.reduce((q, e) => clipPoly(q, e.nx, e.ny, e.c - G), poly);
      if (inner.length < 3) return;
      const depth = (u, v) => {
        let d = Infinity;
        for (const e of E) d = Math.min(d, e.nx * u + e.ny * v + e.c);
        return d - L.t;
      };
      const hAt = (u, v) => {
        const d = Math.max(0, depth(u, v));
        return L.H + 0.012 + L.crown * (1 - Math.exp(-d / 2.2)) + 0.035 * Math.sin(u * 0.83 + v * 1.37) * Math.min(1, d / 1.5);
      };
      bedsOf.get(P).push({ E, L, hAt });
      const W = (u, v, y) => {
        const [x, z] = P.at(u, v);
        return [x, y, z];
      };
      const nAt = (u, v) => {
        const e = 0.35;
        const a = W(u + e, v, hAt(u + e, v)),
          b = W(u - e, v, hAt(u - e, v)),
          c = W(u, v + e, hAt(u, v + e)),
          d = W(u, v - e, hAt(u, v - e));
        const du = [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
          dv = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
        let n = [du[1] * dv[2] - du[2] * dv[1], du[2] * dv[0] - du[0] * dv[2], du[0] * dv[1] - du[1] * dv[0]];
        const l = Math.hypot(...n) * (n[1] < 0 ? -1 : 1);
        return [n[0] / l, n[1] / l, n[2] / l];
      };
      const cu0 = poly.reduce((a, p) => a + p[0], 0) / poly.length,
        cv0 = poly.reduce((a, p) => a + p[1], 0) / poly.length;
      const pair = pairOf(...P.at(cu0, cv0)),
        A = pair.near,
        F = pair.far,
        D = detailCell(...P.at(cu0, cv0));
      // Far: the lawn as one fan at mid crown, one coping slab an edge.
      {
        const y = L.H + 0.012 + L.crown * 0.55;
        const c = [inner.reduce((a, p) => a + p[0], 0) / inner.length, inner.reduce((a, p) => a + p[1], 0) / inner.length];
        const ring = [c, ...inner, inner[0]].map(([u, v]) => vert(F, W(u, v, y), [0, 1, 0], [(LAWN[0] + LAWN[2]) / 2, (LAWN[1] + LAWN[3]) / 2], [0.8, 0.84, 0.8]));
        for (let k = 1; k + 1 < ring.length; k++) triUp(F, ring[0], ring[k], ring[k + 1]);
      }
      // Lawn: 3 m texture cells clipped to the inner outline, crowned.
      const S = 3;
      const us = inner.map((p) => p[0]),
        vs = inner.map((p) => p[1]);
      for (let cu = Math.floor(Math.min(...us) / S) * S; cu < Math.max(...us); cu += S)
        for (let cv = Math.floor(Math.min(...vs) / S) * S; cv < Math.max(...vs); cv += S) {
          let q = [
            [cu, cv],
            [cu + S, cv],
            [cu + S, cv + S],
            [cu, cv + S],
          ];
          for (const e of E) q = clipPoly(q, e.nx, e.ny, e.c - G);
          if (q.length < 3) continue;
          const flip = Math.floor(rnd() * 4);
          const idx = q.map(([u, v]) => {
            let fu = (u - cu) / S,
              fv = (v - cv) / S;
            if (flip & 1) fu = 1 - fu;
            if (flip & 2) fv = 1 - fv;
            return vert(A, W(u, v, hAt(u, v)), nAt(u, v), [LAWN[0] + (LAWN[2] - LAWN[0]) * fu, LAWN[1] + (LAWN[3] - LAWN[1]) * fv], WHITE);
          });
          for (let k = 1; k + 1 < idx.length; k++) triUp(A, idx[0], idx[k], idx[k + 1]);
        }
      // Walls, coping, snow, inset band, drifts, tufts and hedges, edge by edge.
      for (const e of E) {
        const [ax, az] = P.at(...e.p),
          [bx, bz] = P.at(...e.q);
        const len = e.L;
        const m = yawMatrix((ax + bx) / 2, 0, (az + bz) / 2, Math.atan2(-(bz - az), bx - ax));
        // Local +z in world is (-dz, dx)/len; which way is inside?
        const [mx, mz] = P.at((e.p[0] + e.q[0]) / 2 + e.nx, (e.p[1] + e.q[1]) / 2 + e.ny);
        const s = Math.sign((-(bz - az) / len) * (mx - (ax + bx) / 2) + ((bx - ax) / len) * (mz - (az + bz) / 2)) || 1;
        const zi = (d) => s * d; // local z of a point d metres inside
        const span = (d0, d1) => [Math.min(zi(d0), zi(d1)), Math.max(zi(d0), zi(d1))];
        const outer = P.at((e.p[0] + e.q[0]) / 2 - e.nx * 0.6, (e.p[1] + e.q[1]) / 2 - e.ny * 0.6);
        const onPath = P.has(outer[0], outer[1], -0.2);
        const hedgeHere = hedge && Math.abs(e.p[1]) >= L.hedgeV - 0.01 && Math.abs(e.q[1]) >= L.hedgeV - 0.01;
        // Outward face of the wall; its top and inner side are hidden.
        const outFace = s > 0 ? "nz" : "pz";
        F.transform(m, () => {
          const [w0, w1] = span(0, L.t),
            [c0, c1] = span(-0.05, L.t + 0.015);
          F.box(-len / 2, 0, w0, len / 2, L.H, w1, L.wall, { faces: outFace });
          F.box(-len / 2, L.H, c0, len / 2, L.H + 0.055, c1, L.cope, { faces: "py " + outFace });
        });
        A.transform(m, () => {
          const [w0, w1] = span(0, L.t);
          A.box(-len / 2, 0, w0, len / 2, L.H, w1, L.wall, { faces: outFace });
          // Coping slabs, each a slightly different stone.
          const n = Math.max(1, Math.round(len / 1.8));
          const [c0, c1] = span(-0.05, L.t + 0.015);
          for (let k = 0; k < n; k++) {
            const x0 = -len / 2 + (len * k) / n,
              x1 = -len / 2 + (len * (k + 1)) / n;
            A.box(x0 - 0.02, L.H, c0, x1 + 0.02, L.H + 0.055, c1, jitter(L.cope, 0.93 + rnd() * 0.12), { faces: "py " + outFace + (s > 0 ? " pz" : " nz") });
          }
        });
        D.transform(m, () => {
          const n = Math.max(1, Math.round(len / 3.2));
          for (let k = 0; k < n; k++) {
            const x0 = -len / 2 + (len * k) / n,
              x1 = -len / 2 + (len * (k + 1)) / n;
            if (rnd() < 0.6) {
              const a = x0 + rnd() * (x1 - x0) * 0.4,
                b = x1 - rnd() * (x1 - x0) * 0.3;
              const [s0, s1] = span(L.t * (0.2 + rnd() * 0.3), L.t + 0.01);
              D.box(a, L.H + 0.055, s0, b, L.H + 0.075, s1, SNOW, { faces: "py", top: [0.9, 0.8] });
            }
            if (onPath) {
              const [b0, b1] = span(-0.42, -0.05);
              D.box(x0, 0.1, b0, x1, 0.106, b1, jitter(L.band, 0.92 + rnd() * 0.14), { faces: "py" });
            }
          }
        });
        // Dark soil margin inside a garden kerb.
        if (L.soil) {
          const pt = (a, d) => P.at(e.p[0] + e.ex * a + e.nx * d, e.p[1] + e.ey * a + e.ny * d);
          const y = L.H - 0.005;
          const q = [pt(0, L.t), pt(len, L.t), pt(len, G + 0.05), pt(0, G + 0.05)].map(([x, z]) => vert(A, [x, y, z], [0, 1, 0], [R.white[0], R.white[1]], SOIL));
          triUp(A, q[0], q[1], q[2]);
          triUp(A, q[0], q[2], q[3]);
        }
        // Drifts banked against the inside of the wall: continuous runs
        // with a wavy, tapering outer edge, highest at the wall.
        {
          const pt = (a, d) => [e.p[0] + e.ex * a + e.nx * d, e.p[1] + e.ey * a + e.ny * d];
          const ph = rnd() * 50,
            amp = 0.35 + rnd() * 0.45;
          let a = L.t + 0.15 + rnd() * 1.5;
          while (a < len - L.t - 1) {
            const run = Math.min(len - L.t - 0.15 - a, 2.5 + rnd() * 6);
            const steps = Math.max(2, Math.round(run / 0.45));
            let prev = null;
            for (let k = 0; k <= steps; k++) {
              const sa = a + (run * k) / steps,
                f = k / steps;
              const taper = Math.sin(Math.PI * f) ** 0.6;
              const w = taper * (0.15 + amp * (0.55 + 0.3 * Math.sin(sa * 1.9 + ph) + 0.15 * Math.sin(sa * 4.3 + ph * 2)));
              const pi = pt(sa, L.t - 0.02),
                pm = pt(sa, L.t + w * 0.45),
                po = pt(sa, L.t + w + 0.02);
              const ids = [
                vert(D, W(pi[0], pi[1], hAt(...pi) + 0.02 + 0.06 * taper), nAt(...pi), [R.white[0], R.white[1]], SNOW),
                vert(D, W(pm[0], pm[1], hAt(...pm) + 0.012 + 0.035 * taper), nAt(...pm), [R.white[0], R.white[1]], SNOW),
                vert(D, W(po[0], po[1], hAt(...po) + 0.004), nAt(...po), [R.white[0], R.white[1]], jitter(SNOW, 0.97)),
              ];
              if (prev)
                for (let j = 0; j < 2; j++) {
                  triUp(D, prev[j], ids[j], ids[j + 1]);
                  triUp(D, prev[j], ids[j + 1], prev[j + 1]);
                }
              prev = ids;
            }
            a += run + 1.2 + rnd() * 3.5;
          }
        }
        // Dormant grass tufts a little in from the wall.
        for (let a = L.t + 0.6; a < len - L.t - 0.6; a += 3 + rnd() * 2.5) {
          if (rnd() < 0.4) continue;
          const d = L.t + (hedgeHere ? 1.2 : 0.35) + rnd() * 0.9;
          const u = e.p[0] + e.ex * a + e.nx * d,
            v = e.p[1] + e.ey * a + e.ny * d;
          if (depth(u, v) < 0.2) continue;
          tuft(D, W(u, v, hAt(u, v) - 0.02));
        }
        if (hedgeHere) {
          F.transform(m, () => {
            const [h0, h1] = span(L.t + 0.05, L.t + 0.85);
            F.box(-len / 2 + L.t, L.H - 0.05, h0, len / 2 - L.t, L.H + 0.72, h1, HEDGE[0], { faces: "py pz nz px nx", top: [0.98, 0.82] });
          });
          const n = Math.max(1, Math.round((len - 2 * L.t) / 2.2));
          A.transform(m, () => {
            for (let k = 0; k < n; k++) {
              const x0 = -len / 2 + L.t + ((len - 2 * L.t) * k) / n,
                x1 = -len / 2 + L.t + ((len - 2 * L.t) * (k + 1)) / n;
              const hh = 0.68 + rnd() * 0.18,
                y0 = L.H - 0.05;
              const [h0, h1] = span(L.t + 0.05, L.t + 0.85);
              A.box(x0 - 0.04, y0, h0, x1 + 0.04, y0 + hh, h1, HEDGE[Math.floor(rnd() * 3)], { faces: "py pz nz" + (k === 0 ? " nx" : "") + (k === n - 1 ? " px" : ""), top: [0.96, 0.82] });
              if (rnd() < 0.85) D.transform(m, () => D.box(x0 + 0.05, y0 + hh, h0 + 0.12, x1 - 0.05, y0 + hh + 0.06, h1 - 0.12, SNOW, { faces: "py pz nz", top: [0.85, 0.6] }));
            }
          });
        }
      }
      // A few tufts out on the lawn.
      const n = Math.round(Math.abs(polyArea(inner)) / 45);
      for (let k = 0; k < n; k++) {
        const u = Math.min(...us) + rnd() * (Math.max(...us) - Math.min(...us)),
          v = Math.min(...vs) + rnd() * (Math.max(...vs) - Math.min(...vs));
        if (depth(u, v) > 0.8) tuft(D, W(u, v, hAt(u, v) - 0.02));
      }
    };
    // Dormant grass: a clump of thin, arching blades of mixed straw tones,
    // sometimes two or three clumps together. Each blade is a narrow quad to
    // a bend and a tip triangle, both faces.
    const blade = (A, c, a, h, out, col) => {
      const dx = Math.cos(a),
        dz = Math.sin(a),
        px = -dz * 0.012,
        pz = dx * 0.012;
      const b0 = [c[0] - px, c[1], c[2] - pz],
        b1 = [c[0] + px, c[1], c[2] + pz];
      const mx = c[0] + dx * out * 0.45,
        mz = c[2] + dz * out * 0.45,
        my = c[1] + h * 0.62;
      const m0 = [mx - px * 0.7, my, mz - pz * 0.7],
        m1 = [mx + px * 0.7, my, mz + pz * 0.7],
        tip = [c[0] + dx * out, c[1] + h * (0.78 + rnd() * 0.12), c[2] + dz * out];
      A.quad(b0, b1, m1, m0, col);
      A.quad(b1, b0, m0, m1, col);
      A.quad(m0, m1, tip, tip, col);
      A.quad(m1, m0, tip, tip, col);
    };
    const tuft = (A, c) => {
      const clumps = rnd() < 0.45 ? 1 : rnd() < 0.7 ? 2 : 3;
      for (let j = 0; j < clumps; j++) {
        const cc = j ? [c[0] + (rnd() - 0.5) * 0.5, c[1] - 0.01, c[2] + (rnd() - 0.5) * 0.5] : c;
        const hgt = 0.22 + rnd() * 0.3,
          base = DRY[Math.floor(rnd() * 3)],
          a0 = rnd() * Math.PI * 2,
          n = 7 + Math.floor(rnd() * 4);
        for (let k = 0; k < n; k++) {
          const a = a0 + k * 2.39996 + (rnd() - 0.5) * 0.6;
          const r = [cc[0] + Math.cos(a) * 0.03 * rnd(), cc[1], cc[2] + Math.sin(a) * 0.03 * rnd()];
          blade(A, r, a, hgt * (0.55 + rnd() * 0.45), 0.06 + rnd() * 0.2, jitter(base, 0.8 + rnd() * 0.35));
        }
      }
    };
    // Surface height of the raised ground at (u, v) in park P (0 on paving).
    const groundAt = (P, u, v) => {
      for (const b of bedsOf.get(P) ?? []) {
        let d = Infinity;
        for (const e of b.E) d = Math.min(d, e.nx * u + e.ny * v + e.c);
        if (d < 0) continue;
        return d < b.L.t ? b.L.H + 0.055 : b.hAt(u, v);
      }
      return 0;
    };
    // Where a cafe pavilion stands (it slides along the walk off a map
    // building); the same search the pavilions use below.
    const cafeSpot = (P, c) => {
      for (const du of [0, 2, -2, 4, -4, 6, -6, 8, -8]) {
        const u = c.u + du;
        const corners = [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
          [0, 0],
        ].map(([a, b]) => P.at(u + (a * c.w) / 2, c.v + (b * c.d) / 2));
        if (!corners.some(([x, z]) => S.inBuilding(x, z, 1) || !P.has(x, z, 0.3))) return u;
      }
      return null;
    };
    // A paved terrace from the walk to just behind the pavilion.
    const cafePad = (P, c, walkEdge, backLimit) => {
      const u = cafeSpot(P, c);
      if (u === null) return null;
      const sg = Math.sign(c.v);
      const back = c.v + sg * (c.d / 2 + 1.2);
      const v0 = sg * walkEdge,
        v1 = sg > 0 ? Math.min(back, backLimit) : Math.max(back, -backLimit);
      return [u - c.w / 2 - 1.4, u + c.w / 2 + 1.4, Math.min(v0, v1), Math.max(v0, v1)];
    };
    // Lawns: 6 m cells of snow-patched grass inside each outline (3 m cells
    // along the edge); paving draws over them, so only fully paved cells
    // are left out.
    const lawns = (P, paved) => {
      const allIn = (pts) => pts.every(([x, z]) => P.has(x, z));
      const tile = (u, v, size) => {
        const pts = rectIn(P, u, u + size, v, v + size);
        const corners = [
          [u, v],
          [u + size, v],
          [u + size, v + size],
          [u, v + size],
          [u + size / 2, v + size / 2],
        ];
        if (corners.every(([a, b]) => paved(a, b))) return;
        if (allIn(pts)) {
          const [x, z] = P.at(u + size / 2, v + size / 2);
          ground(cell(x, z), pts, 0.085, WHITE, { rect: LAWN }, Math.floor(rnd() * 4));
        } else if (size > 3) for (const [a, b] of [[0, 0], [3, 0], [0, 3], [3, 3]]) tile(u + a, v + b, 3);
      };
      for (let u = 0; u < P.length + 6; u += 6) for (let v = -P.half - 6; v < P.half + 6; v += 6) tile(u, v, 6);
    };
    // A rectangular basin in a frame: granite rim, frozen water, snow.
    const basin = (P, u0, u1, v0, v1) => {
      const [cx, cz] = P.at((u0 + u1) / 2, (v0 + v1) / 2);
      const A = cell(cx, cz);
      const t = 0.45,
        hgt = 0.55;
      const yaw = P.yaw(0, 1); // local +z = +v, local +x = ?
      // Local x along +u: build in frame units with a matrix.
      const m = new T.Matrix4().makeBasis(new T.Vector3(P.u[0], 0, P.u[1]), new T.Vector3(0, 1, 0), new T.Vector3(P.v[0], 0, P.v[1]));
      m.setPosition(P.o[0], 0, P.o[1]);
      void yaw;
      // makeBasis with u, up, v is left-handed when u x up != v; mirror v so
      // the faces keep their winding.
      const det = P.u[0] * P.v[1] - P.u[1] * P.v[0];
      const s = det > 0 ? 1 : -1; // keep the basis a rotation (no mirror)
      if (s < 0) m.makeBasis(new T.Vector3(P.u[0], 0, P.u[1]), new T.Vector3(0, 1, 0), new T.Vector3(-P.v[0], 0, -P.v[1])).setPosition(P.o[0], 0, P.o[1]);
      const V0 = s * v0,
        V1 = s * v1,
        lo = Math.min(V0, V1),
        hi = Math.max(V0, V1);
      A.transform(m, () => {
        A.box(u0, 0, lo, u1, hgt, lo + t, RIM, { faces: "px nx py pz nz" });
        A.box(u0, 0, hi - t, u1, hgt, hi, RIM, { faces: "px nx py pz nz" });
        A.box(u0, 0, lo + t, u0 + t, hgt, hi - t, RIM, { faces: "px nx py" });
        A.box(u1 - t, 0, lo + t, u1, hgt, hi - t, RIM, { faces: "px nx py" });
        const segs = Math.max(1, Math.round((u1 - u0 - 2 * t) / 6));
        for (let k = 0; k < segs; k++) {
          const a = u0 + t + ((u1 - u0 - 2 * t) * k) / segs,
            b = u0 + t + ((u1 - u0 - 2 * t) * (k + 1)) / segs;
          A.box(a, 0.18, lo + t, b, 0.2, hi - t, WHITE, { faces: "py", rect: R.ice });
        }
        for (let k = 0; k < (u1 - u0) / 3; k++) {
          const a = u0 + t + rnd() * (u1 - u0 - 2 * t - 1.5),
            b = lo + t + rnd() * Math.max(0.1, hi - lo - 2 * t - 1);
          A.box(a, 0.2, b, a + 0.6 + rnd() * 1.2, 0.21, Math.min(hi - t, b + 0.4 + rnd() * 0.8), SNOW, { faces: "py" });
        }
        // PLAYER-19 LAND: a dark granite step round the basin and a pale
        // coping on the rim.
        const STEP = rgb(0x5f5c59),
          COPE = rgb(0xa9a49c);
        A.box(u0 - 0.55, 0, lo - 0.55, u1 + 0.55, 0.2, lo, STEP, { faces: "px nx py nz" });
        A.box(u0 - 0.55, 0, hi, u1 + 0.55, 0.2, hi + 0.55, STEP, { faces: "px nx py pz" });
        A.box(u0 - 0.55, 0, lo, u0, 0.2, hi, STEP, { faces: "nx py" });
        A.box(u1, 0, lo, u1 + 0.55, 0.2, hi, STEP, { faces: "px py" });
        A.box(u0 - 0.06, hgt, lo - 0.06, u1 + 0.06, hgt + 0.06, lo + t, COPE, { faces: "px nx py nz pz" });
        A.box(u0 - 0.06, hgt, hi - t, u1 + 0.06, hgt + 0.06, hi + 0.06, COPE, { faces: "px nx py nz pz" });
        A.box(u0 - 0.06, hgt, lo + t, u0 + t, hgt + 0.06, hi - t, COPE, { faces: "px nx py" });
        A.box(u1 - t, hgt, lo + t, u1 + 0.06, hgt + 0.06, hi - t, COPE, { faces: "px nx py" });
        // Snow along the rim tops, and the idle jets on the axis.
        A.box(u0, hgt + 0.06, lo, u1, hgt + 0.085, lo + t * 0.6, SNOW, { faces: "py" });
        A.box(u0, hgt + 0.06, hi - t * 0.6, u1, hgt + 0.085, hi, SNOW, { faces: "py" });
        const mid = (lo + hi) / 2;
        for (let a = u0 + 2; a < u1 - 1.5; a += 3) A.box(a - 0.08, 0.2, mid - 0.08, a + 0.08, 0.42, mid + 0.08, TRIM, { faces: "px nx pz nz py" });
      });
    };

    /* Garden. */
    const Gp = PARK.GARDEN;
    for (const [u0, u1, v0, v1] of PARK.GARDEN_PAVING) pave(Gp, u0, u1, v0, v1);
    {
      // Bench and lamp verges beside the promenades, cafe terraces.
      const extra = [
        [0, 178, -8.8, -7.2],
        [0, 178, 7.2, 8.8],
        ...PARK.GARDEN_CAFES.map((c) => cafePad(Gp, c, 8.8, 17)).filter(Boolean),
      ];
      for (const [u0, u1, v0, v1] of extra) pave(Gp, u0, u1, v0, v1);
      for (const poly of bedPolys(Gp, [...PARK.GARDEN_PAVING, ...extra], [])) buildBed(Gp, poly, LANDS.get(Gp), true);
    }
    for (const b of PARK.GARDEN_BASINS) basin(Gp, b.u0, b.u1, b.v0, b.v1);

    /* Khachkar park. */
    const Kp = PARK.KHACHKAR,
      F = PARK.KHACHKAR_FOUNTAIN;
    for (const [u0, u1, v0, v1] of PARK.KHACHKAR_PAVING) pave(Kp, u0, u1, v0, v1);
    for (const d of PARK.KHACHKAR_DIAGONALS) diagonal(Kp, ...d);
    const onKPaving = (u, v) =>
      Math.hypot(u - F.u, v - F.v) < F.plaza * 0.86 || PARK.KHACHKAR_PAVING.some(([a, b, c, d]) => u >= a && u <= b && v >= c && v <= d);
    {
      const plaza = [8, 46, -13.5, 13.5];
      const coffee = cafePad(Kp, { name: "Coffee House", u: PARK.COFFEE_HOUSE.u, v: PARK.COFFEE_HOUSE.v, w: 6, d: 4 }, 16, 28);
      const extra = [
        [0, 206, -3.6, -2.4],
        [0, 206, 2.4, 3.6],
        [0, 206, -16, -14.4],
        [0, 206, 11.9, 13.5],
        ...(coffee ? [coffee] : []),
      ];
      for (const [u0, u1, v0, v1] of extra) pave(Kp, u0, u1, v0, v1);
      // Flat lawn only in the corners round the hexagonal plaza.
      lawns(Kp, (u, v) => onKPaving(u, v) || !(u > plaza[0] && u < plaza[1] && v > plaza[2] && v < plaza[3]));
      for (const poly of bedPolys(Kp, [...PARK.KHACHKAR_PAVING, ...extra, plaza], PARK.KHACHKAR_DIAGONALS)) buildBed(Kp, poly, LANDS.get(Kp), true);
    }
    // Hexagonal fountain plaza and basin at the north-west end.
    {
      const [cx, cz] = Kp.at(F.u, F.v);
      const A = cell(cx, cz);
      const hex = (r, k) => {
        const a = (k / 6) * Math.PI * 2;
        return Kp.at(F.u + Math.cos(a) * r, F.v + Math.sin(a) * r);
      };
      for (let k = 0; k < 6; k++) {
        ground(A, [Kp.at(F.u, F.v), hex(F.plaza, k), hex(F.plaza, k + 1), Kp.at(F.u, F.v)], 0.1, k % 2 ? PAVE : PAVE2, { rect: R.paving });
        ground(A, [Kp.at(F.u, F.v), hex(F.r - 0.4, k), hex(F.r - 0.4, k + 1), Kp.at(F.u, F.v)], 0.2, WHITE, { rect: R.ice });
        // Rim segment.
        const [ax, az] = hex(F.r, k),
          [bx, bz] = hex(F.r, k + 1);
        const len = Math.hypot(bx - ax, bz - az);
        const m = yawMatrix((ax + bx) / 2, 0, (az + bz) / 2, Math.atan2(-(bz - az), bx - ax));
        A.transform(m, () => {
          A.box(-len / 2 - 0.2, 0, -0.25, len / 2 + 0.2, 0.6, 0.25, RIM, { faces: "py pz nz" });
          A.box(-len / 2 - 0.2, 0.6, -0.25, len / 2 + 0.2, 0.63, 0.1, SNOW, { faces: "py" });
          // PLAYER-19 LAND: a broad low step outside the rim.
          A.box(-len / 2 - 0.55, 0, -0.85, len / 2 + 0.55, 0.16, 0.85, rgb(0x6d6863), { faces: "py pz nz" });
        });
      }
      A.transform(yawMatrix(cx, 0, cz, 0), () => {
        A.box(-1.4, 0.2, -1.4, 1.4, 0.75, 1.4, RIM, { faces: "px nx py pz nz" });
        A.box(-0.5, 0.75, -0.5, 0.5, 1.9, 0.5, RIM, { faces: "px nx pz nz" });
        A.box(-1.0, 1.9, -1.0, 1.0, 2.15, 1.0, RIM);
        A.box(-0.9, 2.15, -0.9, 0.9, 2.2, 0.9, SNOW, { faces: "py" });
      });
    }
    // Old Julfa memorial: a tuff platform carrying a row of khachkars.
    {
      const J = PARK.OLD_JULFA;
      const [x, z] = Kp.at(J.u, J.v);
      const A = cell(x, z);
      A.transform(yawMatrix(x, 0, z, Kp.yaw(Math.cos(J.yaw), Math.sin(J.yaw))), () => {
        A.box(-4, 0, -1.6, 4, 0.35, 1.6, rgb(0x8f6a5a));
        A.box(-3.6, 0.35, -1.2, 3.6, 0.6, 1.2, rgb(0x9a7462));
        A.box(-3.6, 0.6, -1.2, 3.6, 0.62, 1.2, SNOW, { faces: "py" });
      });
    }

    // PLAYER-19 LAND: geometry about each cell's centre so distance detail
    // measures from the cell, not the world origin.
    const centred = (A) => {
      const g = A.geometry();
      if (!g.index.count) return null;
      const c = g.boundingSphere.center.clone();
      g.translate(-c.x, 0, -c.z);
      return { geometry: g, matrix: new T.Matrix4().makeTranslation(c.x, 0, c.z), color: new T.Color(1, 1, 1), deco: true, park: true, land: true };
    };
    for (const { near, far } of cells.values()) {
      const st = centred(near);
      if (!st) continue;
      const fg = far.geometry();
      const c = near.geometry().boundingSphere.center;
      fg.translate(-c.x, 0, -c.z);
      farOf.set(st.geometry, fg);
      statics.push(st);
    }
    const nothing = new Parts(atlas.rects.white);
    nothing.quad([0, -5, 0], [0.001, -5, 0], [0.001, -5, 0.001], [0, -5, 0.001], WHITE);
    const nothingG = nothing.geometry();
    for (const D of details.values()) {
      const st = centred(D);
      if (!st) continue;
      farOf.set(st.geometry, nothingG);
      statics.push(st);
    }

    /* Instanced props. */
    const prop = (geometry, x, z, yaw, color = new T.Color(1, 1, 1), extra = {}) =>
      statics.push({ geometry, matrix: yawMatrix(x, 0, z, yaw), color, deco: true, park: true, ...extra });
    const stoneG = khachkarStone(atlas);
    for (const [u, v, a, sc] of PARK.KHACHKAR_STONES) {
      const [x, z] = Kp.at(u, v);
      if (!Kp.has(x, z, 1)) continue;
      // PLAYER-19 LAND: they stand on the raised lawn.
      statics.push({ geometry: stoneG, matrix: yawMatrix(x, groundAt(Kp, u, v), z, Kp.yaw(Math.sin(a), Math.cos(a)), sc, sc, sc), color: new T.Color(1, 1, 1), deco: true, park: true });
    }
    {
      const J = PARK.OLD_JULFA;
      for (const off of [-2.4, 0, 2.4]) {
        const [x, z] = Kp.at(J.u + off * Math.sin(J.yaw), J.v - off * Math.cos(J.yaw));
        const m = yawMatrix(x, 0.62, z, Kp.yaw(Math.cos(J.yaw), Math.sin(J.yaw)), 1.1, 1.1, 1.1);
        statics.push({ geometry: stoneG, matrix: m, color: new T.Color(0.92, 0.88, 0.86), deco: true, park: true });
      }
    }
    const statueG = statue(atlas);
    {
      const N = PARK.NZHDEH;
      const [x, z] = Kp.at(N.u, N.v);
      prop(statueG, x, z, Kp.yaw(Math.cos(N.yaw + Math.PI / 2), Math.sin(N.yaw + Math.PI / 2)) + Math.PI);
    }
    // Cafe pavilions: Kolorit, Mini House, Vika, Grace in the garden, Coffee
    // House on the Khachkar park's north edge. A spot already taken by a map
    // building slides along the walk; no second pavilion is stacked on it.
    const cafeG = new Map(),
      tableG = new Map();
    const cafe = (P, c, wall) => {
      const front = -Math.sign(c.v); // toward the park's axis
      for (const u of [cafeSpot(P, c)]) {
        if (u === null) break;
        const key = c.name + c.w + c.d;
        if (!cafeG.has(key)) cafeG.set(key, cafePavilion(atlas, c.name, c.w, c.d, wall[0], wall[1]));
        const [x, z] = P.at(u, c.v);
        prop(cafeG.get(key), x, z, P.yaw(0, front), new T.Color(1, 1, 1), { named: c.name, u, v: c.v });
        // Two tables out front on the lawn edge, clear of the walk.
        if (!tableG.has(key)) tableG.set(key, cafeTable(atlas, wall[1]));
        for (const du of [-c.w / 4, c.w / 4]) {
          const [tx, tz] = P.at(u + du, c.v + front * (c.d / 2 + 1.7));
          if (P.has(tx, tz, 0.5)) prop(tableG.get(key), tx, tz, P.yaw(1, 0));
        }
        parkReport.cafes.push({ name: c.name, x: +x.toFixed(1), z: +z.toFixed(1), u, v: c.v });
        return;
      }
      parkReport.skipped.push(c.name);
    };
    // [slat tint, accent colour] per pavilion.
    const walls = {
      Kolorit: [rgb(0xc98a55), rgb(0x9b2335)],
      "Mini House": [rgb(0xe9dcc4), rgb(0x2f6b4f)],
      Vika: [rgb(0xa9876a), rgb(0xc2477a)],
      Grace: [rgb(0x7a5a43), rgb(0xc9a14a)],
    };
    for (const c of PARK.GARDEN_CAFES) cafe(Gp, c, walls[c.name]);
    cafe(Kp, { name: "Coffee House", u: PARK.COFFEE_HOUSE.u, v: PARK.COFFEE_HOUSE.v, w: 6, d: 4 }, [rgb(0xd9c7aa), rgb(0x7a1f1f)]);
    // The north-east entry: blue pavilion, lightbox, scooters, bins, cars.
    const E = PARK.GARDEN_ENTRY;
    {
      const [x, z] = Gp.at(E.pavilion.u, E.pavilion.v);
      prop(bluePavilion(atlas), x, z, Gp.yaw(0, -1), new T.Color(1, 1, 1), { named: "blue pavilion" });
    }
    {
      const [x, z] = Gp.at(E.lightbox.u, E.lightbox.v);
      prop(lightbox(atlas), x, z, Gp.yaw(-1, 0));
    }
    const scooterG = scooter(atlas),
      binG = bin(atlas);
    for (const sc of E.scooters) {
      const [x, z] = Gp.at(sc.u, sc.v);
      // Local +x forward: point them across the pavement.
      const d = Gp.yaw(0, 1);
      prop(scooterG, x, z, d - Math.PI / 2);
    }
    for (const b of E.bins) prop(binG, ...Gp.at(b.u, b.v), 0);
    const carPalette = [0x2b2f36, 0xb8bcc2, 0x7b1e22, 0xe9e9e6];
    E.parked.forEach((p, k) => {
      const [x, z] = Gp.at(p.u, p.v);
      if (S.inBuilding(x, z, 1)) return;
      const [dx, dz] = Gp.u;
      statics.push({ geometry: G.sedan, matrix: yawMatrix(x, 0, z, Math.atan2(-dz, dx)), color: new T.Color(carPalette[k % 4]), parkedCar: true });
    });
  }

  const decoGeometry = null;
  void deco;

  // PLAYER-22 FEST: the freestanding golden "2027" with its red ball and
  // two walk-in globes, on a snowy stone podium. PLAYER-25: in the Khachkar
  // park's entry block (FEST above), facing north-west across Nalbandyan
  // toward the National Gallery and the square's approach; the globes stand
  // 16 m out on either side on the long walks, the walks' own centre lines
  // running through their arches.
  const ornament = (() => {
    const F = PARK.KHACHKAR;
    const [x, z] = F.at(FEST.u, FEST.v),
      yaw = F.yaw(-1, 0);
    // Ornament +x is park -v (it faces park -u).
    const globeX = FEST.globeV.map((gv) => -(gv - FEST.v));
    const near = new Parts(atlas.rects.white),
      far = new Parts(atlas.rects.white);
    const matrix = yawMatrix(x, 0, z, yaw);
    const give = buildOrnament(near, far, (v) => v.applyMatrix4(matrix), {
      globeX,
      stone: [0.56, 0.5, 0.46],
      snow: SNOW,
      gold: [0.86, 0.62, 0.2],
    });
    const nearG = near.geometry();
    farOf.set(nearG, far.geometry());
    statics.push({ geometry: nearG, matrix, color: new T.Color(1, 1, 1), deco: true, park: true });
    taken.push([x, z, 5.4]);
    // The globes (ornament +x is park -v).
    for (const gv of FEST.globeV) taken.push([...F.at(FEST.u, gv), WALK_GLOBE.r + 0.6]);
    // Its bulbs are their own draw, culled with it when out of view.
    const own = new FestLights(2027);
    const bulbs = give(own);
    const points = own.build();
    points.name = "fest-ornament-lights";
    scene.add(points);
    // A stroll through both globes: up one long walk through its globe,
    // across the paving by Nalbandyan in front of the sign, and back down
    // the other walk through the other globe; walkers turn at either end.
    const route = [];
    const via = (u, v) => route.push(F.at(u, v));
    const [gA, gB] = FEST.globeV;
    for (let u = 18; u > 4; u -= 0.8) via(u, gA);
    for (let k = 0; k <= 16; k++) via(4, gA + ((gB - gA) * k) / 16);
    for (let u = 4.8; u <= 18; u += 0.8) via(u, gB);
    const cum = [0];
    for (let i = 1; i < route.length; i++) cum.push(cum[i - 1] + Math.hypot(route[i][0] - route[i - 1][0], route[i][1] - route[i - 1][1]));
    return { x, z, yaw, bulbs, route: { pts: route, cum, len: cum[cum.length - 1], fest: true } };
  })();
  if (fest.count) scene.add(fest.build());

  /* Batched mesh: sizes from the geometries we will add. */
  const plan = [];
  const add = (g) => plan.push(g);
  G.kiosks.forEach((g, k) => farOf.set(g, G.far.kiosks[k]));
  farOf.set(G.hut, G.far.hut);
  farOf.set(G.info, G.far.info);
  farOf.set(G.sedan, G.far.sedan); // PLAYER-19 TRAFFIC
  [G.sedan, ...G.sedans, G.taxi, G.police, G.minibus, G.bus, ...G.walk, ...G.kiosks, G.hut, G.info].forEach(add);
  Object.values(G.far).flat().forEach(add);
  flakeGeometry.forEach(add);
  shopGeometries.forEach(add);
  for (const st of statics) if (!plan.includes(st.geometry)) add(st.geometry);
  farOf.forEach((g) => !plan.includes(g) && add(g));
  if (decoGeometry) add(decoGeometry);
  let vertexCount = 0,
    indexCount = 0;
  for (const g of plan) {
    vertexCount += g.attributes.position.count;
    indexCount += g.index.count;
  }
  const people = COUNTS.people + kiosks.length + huts.length * 2 + (info ? 3 : 0);
  const maxInstances = COUNTS.cars + 2 + people + statics.length + 4;

  const time = { value: 0 };
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    map: atlas.texture,
    roughness: 0.62,
    metalness: 0.05,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uLifeTime = time;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec3 life;\nuniform float uLifeTime;\nvarying vec3 vLifeGlow;",
      )
      .replace(
        "#include <color_vertex>",
        `vColor = vec4( color, 1.0 );
        vec3 lifeRaw = color;
        #ifdef USE_BATCHING_COLOR
          vec3 lifeTint = getBatchingColor( getIndirectIndex( gl_DrawID ) ).rgb;
          vColor.rgb = mix( color, color * lifeTint, life.y );
        #endif
        vLifeGlow = lifeRaw * life.x;`,
      )
      .replace(
        "#include <batching_vertex>",
        `#include <batching_vertex>
        float lifeFlash = 1.0;
        {
          #ifdef USE_BATCHING
            vec3 lifeW = ( batchingMatrix * vec4( position, 1.0 ) ).xyz;
          #else
            vec3 lifeW = position;
          #endif
          float seed = fract( sin( dot( floor( lifeW * 3.1 ), vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 );
          if ( life.z > 0.5 && life.z < 1.5 ) lifeFlash = 0.45 + 0.55 * smoothstep( -0.3, 0.9, sin( uLifeTime * ( 1.6 + 2.4 * seed ) + seed * 40.0 ) );
          else if ( life.z > 1.5 && life.z < 2.5 ) lifeFlash = step( 0.5, fract( uLifeTime * 2.2 ) );
          else if ( life.z > 2.5 ) lifeFlash = 1.0 - step( 0.5, fract( uLifeTime * 2.2 ) );
        }
        vLifeGlow *= lifeFlash;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLifeGlow;")
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vLifeGlow * diffuseColor.rgb / max( vec3( 0.04 ), vColor.rgb );",
      );
  };
  material.customProgramCacheKey = () => "street-life-1";

  const mesh = new T.BatchedMesh(maxInstances, vertexCount, indexCount, material);
  mesh.name = "street-life";
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.sortObjects = false;
  mesh.perObjectFrustumCulled = true;
  const ids = new Map();
  for (const g of plan) ids.set(g, mesh.addGeometry(g));
  const id = (g) => ids.get(g);
  scene.add(mesh);
  // The camera of the last colour pass, for distance detail. BatchedMesh
  // culls in its own onBeforeRender, so that keeps running.
  const cam = new T.Vector3(0, 40, 0);
  const cull = mesh.onBeforeRender;
  mesh.onBeforeRender = function (renderer, scn, camera, geometry, mat, group) {
    cam.setFromMatrixPosition(camera.matrixWorld);
    return cull.call(this, renderer, scn, camera, geometry, mat, group);
  };

  const hiddenMatrix = new T.Matrix4().makeScale(0, 0, 0);
  for (const s of statics) {
    s.near = id(s.geometry);
    s.farId = farOf.has(s.geometry) ? id(farOf.get(s.geometry)) : null;
    s.isFar = false;
    s.instance = mesh.addInstance(s.near);
    mesh.setMatrixAt(s.instance, s.matrix);
    mesh.setColorAt(s.instance, s.color);
    s.shown = true;
  }
  if (decoGeometry) {
    const k = mesh.addInstance(id(decoGeometry));
    mesh.setMatrixAt(k, new T.Matrix4());
    mesh.setColorAt(k, new T.Color(1, 1, 1));
  }

  /* Vehicles. */
  const PAINT = [
    [0xf2f2f0, 30],
    [0x1a1b1e, 22],
    [0x9a9da2, 16],
    [0xc9ccd0, 12],
    [0x6b0f14, 4],
    [0x1d2f52, 5],
    [0x3b3f45, 7],
    [0xe7e0cf, 4],
  ];
  const paint = () => {
    let r = random() * PAINT.reduce((s, p) => s + p[1], 0);
    for (const [hex, w] of PAINT) if ((r -= w) <= 0) return new T.Color(hex);
    return new T.Color(0xf2f2f0);
  };
  const cars = [];
  const kinds = ["bus", "police"];
  for (let i = 0; i < COUNTS.cars; i++) kinds.push(i % 9 === 4 ? "minibus" : random() < 0.38 ? "taxi" : "sedan");
  for (const kind of kinds) {
    // PLAYER-19 TRAFFIC: sedans draw one of five bodies.
    const body = kind === "sedan" ? Math.floor(random() * (G.sedans.length + 1)) : 0;
    const geometry = kind === "bus" ? G.bus : kind === "police" ? G.police : kind === "minibus" ? G.minibus : kind === "taxi" ? G.taxi : body ? G.sedans[body - 1] : G.sedan;
    const c = {
      kind,
      near: id(geometry),
      farId: id(kind === "sedan" && body ? G.far.sedans[body - 1] : G.far[kind]),
      isFar: false,
      instance: mesh.addInstance(id(geometry)),
      len: kind === "bus" ? 10.6 : kind === "minibus" ? 5.9 : 4.6,
      max: kind === "bus" ? 7.5 : kind === "police" ? 10.5 : 9 + random() * 4,
      speed: 0,
      e: 0,
      dir: 1,
      s: 0,
      laneSide: 1,
      laneCur: 0,
      x: 0,
      z: 0,
      yaw: 0,
      stuck: 0,
      ghost: 0,
      crushed: 0,
      // R26: roof height (m), for the dinosaur's feet clearing it.
      h: kind === "bus" ? 4.4 : kind === "minibus" ? 2.5 : 1.55,
    };
    civil.addRide(c);
    const color =
      kind === "taxi" ? (random() < 0.55 ? new T.Color(0xf4f2ec) : new T.Color(0xf0c419)) : kind === "police" ? new T.Color(POLICE_PAINT) : kind === "bus" ? new T.Color(1, 1, 1) : kind === "minibus" ? new T.Color(0xf1f1ee) : paint();
    mesh.setColorAt(c.instance, color);
    c.color = color;
    cars.push(c);
  }
  const allowed = (e, dir) => e.dir === 0 || e.dir === dir;
  const startEdges = graph.edges.map((e, i) => i).filter((i) => graph.edges[i].len > 2);
  const carPos = (c, out) => {
    const e = graph.edges[c.e];
    const along = c.dir > 0 ? c.s : e.len - c.s;
    const fx = e.dx * c.dir,
      fz = e.dz * c.dir;
    out.x = e.ax + e.dx * along + -fz * c.laneCur;
    out.z = e.az + e.dz * along + fx * c.laneCur;
    out.fx = fx;
    out.fz = fz;
    return out;
  };
  const tmp = { x: 0, z: 0, fx: 0, fz: 0 };
  // The dinosaur's last known spots (start position until it is seen).
  const avoid = [{ x: SPAWN.x, z: SPAWN.z }];
  const inClear = (x, z, extra = 0) => avoid.some((a) => Math.hypot(a.x - x, a.z - z) < CLEAR + extra);
  const laneFor = (c, e) => (e.lanes === 2 ? (c.laneSide > 0 ? e.lane : -e.lane) : e.lane);
  function place(c, initial) {
    for (let tries = 0; tries < 60; tries++) {
      let ei, dir;
      if (initial || !graph.nodes.some((n) => n.portal)) {
        ei = startEdges[Math.floor(random() * startEdges.length)];
        const e = graph.edges[ei];
        dir = e.dir || (random() < 0.5 ? 1 : -1);
        if (c.kind === "bus" || c.kind === "police") {
          // Start them on the ring, where people see them.
          if (!e.ring && tries < 50) continue;
        }
      } else {
        const portals = graph.nodes.filter((n) => n.portal);
        const n = portals[Math.floor(random() * portals.length)];
        ei = n.edges[0];
        const e = graph.edges[ei];
        dir = e.a === graph.nodes.indexOf(n) ? 1 : -1;
        if (!allowed(e, dir)) continue;
      }
      const e = graph.edges[ei];
      c.e = ei;
      c.dir = dir;
      c.s = initial ? random() * e.len : 0;
      c.laneSide = random() < 0.5 ? 1 : -1;
      c.laneCur = laneFor(c, e);
      carPos(c, tmp);
      if (cars.some((o) => o !== c && o.placed && Math.hypot(o.x - tmp.x, o.z - tmp.z) < 14)) continue;
      if (tries < 55 && inClear(tmp.x, tmp.z, 12)) continue;
      c.x = tmp.x;
      c.z = tmp.z;
      c.yaw = Math.atan2(-tmp.fz, tmp.fx);
      c.speed = initial ? c.max * 0.7 : c.max * 0.5;
      c.placed = true;
      return true;
    }
    c.placed = true;
    return false;
  }
  if (graph.edges.length) for (const c of cars) place(c, true);

  function nextEdge(c) {
    const e = graph.edges[c.e];
    const nodeId = c.dir > 0 ? e.b : e.a;
    const n = graph.nodes[nodeId];
    if (n.portal) return place(c, false), null;
    const fx = e.dx * c.dir,
      fz = e.dz * c.dir;
    let best = null,
      bestScore = -Infinity;
    for (const ei of n.edges) {
      if (ei === c.e) continue;
      const o = graph.edges[ei];
      const dir = o.a === nodeId ? 1 : -1;
      if (!allowed(o, dir)) continue;
      const dot = o.dx * dir * fx + o.dz * dir * fz;
      if (dot < -0.35) continue; // no hairpins
      let score = dot * 1.2 + random() * 1.1;
      // Never route toward the dinosaur.
      if (inClear(dir > 0 ? o.bx : o.ax, dir > 0 ? o.bz : o.az, 8)) score -= 8;
      if (c.kind === "bus" || c.kind === "police") score += (o.ring ? 2.5 : 0) + (o.wide ? 1 : 0);
      // Keep traffic inside the round: a portal is fine, but prefer inward.
      const ox = dir > 0 ? o.bx : o.ax,
        oz = dir > 0 ? o.bz : o.az;
      if (Math.hypot(ox, oz) > REACH - 60) score -= c.kind === "bus" || c.kind === "police" ? 3 : 0.4;
      // A gentle pull toward the square, where players look.
      score += Math.max(-1, Math.min(1, (Math.hypot(n.x, n.z) - Math.hypot(ox, oz)) / (o.len || 1))) * (Math.hypot(n.x, n.z) > 90 ? 0.9 : 0.2);
      if (score > bestScore) {
        bestScore = score;
        best = { ei, dir };
      }
    }
    if (!best) {
      // Dead end: turn round on the same piece (the display eases the arc).
      if (allowed(e, -c.dir)) {
        c.dir = -c.dir;
        c.s = 0;
        c.laneCur = -c.laneCur;
        c.speed *= 0.3;
      } else place(c, false);
      return null;
    }
    const before = carPos(c, { x: 0, z: 0 });
    c.e = best.ei;
    c.dir = best.dir;
    c.s = 0;
    const o = graph.edges[c.e];
    // Keep the lateral position continuous; it eases to the new lane.
    const fx2 = o.dx * c.dir,
      fz2 = o.dz * c.dir;
    const sx = (c.dir > 0 ? o.ax : o.bx) - before.x,
      sz = (c.dir > 0 ? o.az : o.bz) - before.z;
    c.laneCur = -(sx * -fz2 + sz * fx2);
    if (Math.abs(c.laneCur) > 4) c.laneCur = laneFor(c, o);
    return null;
  }

  /* People. */
  const walkers = [];
  const addPerson = (opts) => {
    const p = {
      instance: mesh.addInstance(id(G.walk[1])),
      pose: 1,
      phase: random(),
      x: 0,
      z: 0,
      yaw: 0,
      ...opts,
    };
    const tones = [0x15161a, 0x2a2c31, 0x1b2438, 0x4a3426, 0x6f6252, 0x3a3f36, 0x8a1d24, 0xb9a98c, 0x24242a];
    const color = new T.Color(tones[Math.floor(random() * tones.length)]);
    mesh.setColorAt(p.instance, color);
    walkers.push(p);
    return p;
  };
  const pathWeights = paths.map((p) => p.len / (1 + Math.max(0, Math.hypot(p.pts[0][0], p.pts[0][1]) - 60) / 60));
  const totalWeight = pathWeights.reduce((a, b) => a + b, 0);
  const pickPath = () => {
    let r = random() * totalWeight;
    for (let i = 0; i < paths.length; i++) if ((r -= pathWeights[i]) <= 0) return paths[i];
    return paths[paths.length - 1];
  };
  if (paths.length)
    for (let i = 0; i < COUNTS.people; i++) {
      // PLAYER-24 FEST: two of them stroll through the walk-in globes.
      const fest = i < 2;
      const path = fest ? ornament.route : pickPath();
      addPerson({
        path,
        s: fest ? path.len * (0.15 + i * 0.5) : random() * path.len,
        dir: random() < 0.5 ? 1 : -1,
        base: fest ? 0.95 + i * 0.15 : 1.05 + random() * 0.5,
        side: fest ? 0 : (random() - 0.5) * 1.3,
        speed: 1.2,
        pauseLeft: 0,
      });
    }
  // Standing: vendors at kiosks and huts, customers, tourists at the info.
  const standAt = (x, z, yaw, lookYaw = yaw) =>
    addPerson({ x, z, yaw: lookYaw, stand: true, homeX: x, homeZ: z, homeYaw: lookYaw });
  const front = (o, d, lat = 0) => {
    const s = Math.sin(o.yaw),
      c = Math.cos(o.yaw);
    // local +z -> world (s, c); local +x -> world (c, -s)
    return [o.x + s * d + c * lat, o.z + c * d - s * lat];
  };
  for (const k of kiosks) {
    const [x, z] = front(k, 1.9, 0.4);
    standAt(x, z, 0, k.yaw + Math.PI - Math.PI / 2);
  }
  for (const h of huts) {
    const [x, z] = front(h, 2.2, (random() - 0.5) * 1.6);
    standAt(x, z, 0, h.yaw + Math.PI - Math.PI / 2);
    if (random() < 0.7) {
      const [x2, z2] = front(h, 2.5, (random() - 0.5) * 2.4 + 0.9);
      standAt(x2, z2, 0, h.yaw + Math.PI - Math.PI / 2 + (random() - 0.5) * 0.6);
    }
  }
  if (info)
    for (let k = 0; k < 3; k++) {
      const [x, z] = front(info, 2.2 + (k % 2) * 0.6, (k - 1) * 0.8);
      standAt(x, z, 0, info.yaw + Math.PI - Math.PI / 2 + (random() - 0.5) * 0.8);
    }
  // Standing people: their yaw is in the "local +x forward" convention.
  const personMatrix = new T.Matrix4(),
    q = new T.Quaternion(),
    up = new T.Vector3(0, 1, 0),
    pos = new T.Vector3(),
    scl = new T.Vector3(1, 1, 1);

  /* Actors: the dinosaur, found once in the scene, or given by the caller. */
  let dinoRoot = null,
    lookedFor = 0;
  const actorsTmp = [];
  const worldTmp = new T.Vector3();
  function findDino(now) {
    if (dinoRoot || now - lookedFor < 1) return dinoRoot;
    lookedFor = now;
    const proxy = scene.getObjectByName("dino-shadow-proxy");
    if (proxy) {
      let o = proxy;
      while (o.parent && o.parent !== scene) o = o.parent;
      dinoRoot = o;
    }
    return dinoRoot;
  }
  function actors(list, now) {
    actorsTmp.length = 0;
    const src = list ?? (findDino(now) ? [dinoRoot] : []);
    for (const a of src) {
      if (!a) continue;
      if (a.isObject3D) {
        if (!a.visible) continue;
        a.getWorldPosition(worldTmp);
        actorsTmp.push({ x: worldTmp.x, z: worldTmp.z, r: 3.2, y: worldTmp.y, a: a.rotation.y, body: true });
      } else if (Number.isFinite(a.x) && Number.isFinite(a.z))
        actorsTmp.push({ x: a.x, z: a.z, r: a.r ?? 3.2, y: Number.isFinite(a.y) ? a.y : 0, a: a.a ?? 0, body: a.body === true });
    }
    return actorsTmp;
  }

  /* Facades: shops follow their building. */
  function syncFacades() {
    const standing = (b) => !b.destroyed && !b.falling && !(b.cut > 0.02) && b.shown !== false;
    for (const s of statics) {
      if (!s.building && !s.buildings) continue;
      const show = s.building ? standing(s.building) : s.buildings.every(standing);
      if (show !== s.shown) {
        s.shown = show;
        mesh.setVisibleAt(s.instance, show);
      }
    }
  }

  /* Crushing and replay. */
  const crushables = statics.filter((s) => !s.building && !s.buildings && !s.deco);
  for (const s of crushables) {
    const e = new T.Vector3();
    s.matrix.decompose(e, new T.Quaternion(), new T.Vector3());
    s.x = e.x;
    s.z = e.z;
    s.crushed = false;
  }
  // Flattened look: a walk-through squashes a prop; a landed stomp on a fair
  // hut or kiosk (game.js setSmashed) flattens it further and darker.
  function flatten(s, sy, shade) {
    s.crushed = true;
    if (s.isFar) {
      s.isFar = false;
      mesh.setGeometryIdAt(s.instance, s.near);
    }
    const m = s.matrix.clone().multiply(new T.Matrix4().makeScale(1.12 + (0.22 - sy) * 0.6, sy, 1.12 + (0.22 - sy) * 0.6));
    mesh.setMatrixAt(s.instance, m);
    mesh.setColorAt(s.instance, new T.Color(shade, shade * 0.95, shade * 0.9));
  }
  function crushNear(a) {
    for (const s of crushables) {
      if (s.crushed || Math.hypot(s.x - a.x, s.z - a.z) > a.r + 1.2) continue;
      flatten(s, 0.22, 0.55);
    }
  }
  // R26 STALLS: each fair hut and street kiosk is a stomp target on the
  // fixed-kiosk plumbing (game.js): a trigger-only outline (no collision,
  // routing or cover change, so walking still only squashes it locally)
  // with a stable id from its spot and setSmashed(on) for the replicated
  // state (KIOSK_PTS once, no building section; a retry sends false).
  const footprints = [];
  const stall = (prefix, o, hw, hd) => {
    const s = o.static,
      c = Math.cos(o.yaw),
      sn = Math.sin(o.yaw),
      ring = [];
    // local x -> world (c, -s), local z -> world (s, c), as propClear.
    for (const [u, v] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) ring.push(o.x + u * c + v * sn, o.z - u * sn + v * c);
    const kioskId = `${prefix}${Math.round(o.x * 10)}_${Math.round(o.z * 10)}`;
    if (footprints.some((f) => f.kioskId === kioskId)) return;
    s.smashed = false;
    footprints.push(
      prepare(ring, {
        h: 0,
        walkable: true,
        trigger: true,
        kioskId,
        setSmashed(on) {
          on = !!on;
          if (on === s.smashed) return;
          s.smashed = on;
          if (on) flatten(s, 0.12, 0.42);
          else {
            s.crushed = false;
            mesh.setMatrixAt(s.instance, s.matrix);
            mesh.setColorAt(s.instance, s.color);
          }
        },
      }),
    );
  };
  for (const h of huts) stall("yerevan-hut-", h, 1.75, 1.6);
  for (const k of kiosks) stall("yerevan-kiosk-", k, 1.5, 1.4);
  // A landed stomp right on a car (not a bus) flattens it, hazards on,
  // until the street is put back.
  function crushCar(c) {
    c.crushed = 1;
    c.held = false;
    const m = new T.Matrix4().compose(pos.set(c.x, 0, c.z), q.setFromAxisAngle(up, c.yaw), scl.set(1.04, 0.45, 1.1));
    mesh.setMatrixAt(c.instance, m);
    mesh.setColorAt(c.instance, c.color.clone().multiplyScalar(0.55));
  }
  function reset() {
    for (const s of crushables)
      // R26 STALLS: a stomped stall stays down until game.js says otherwise.
      if (s.crushed && !s.smashed) {
        s.crushed = false;
        mesh.setMatrixAt(s.instance, s.matrix);
        mesh.setColorAt(s.instance, s.color);
      }
    for (const c of cars) {
      c.placed = false;
      c.crushed = 0;
      civil.addRide(c);
      mesh.setColorAt(c.instance, c.color);
    }
    if (graph.edges.length) for (const c of cars) place(c, true);
    for (const p of walkers) p.fleeing = 0;
  }
  let destroyedBefore = 0;
  // A new round (SIM's dc-phase event): put the street back.
  let lastPhase = null,
    lastTime = null;
  if (typeof addEventListener === "function")
    addEventListener("dc-phase", (event) => {
      const phase = event.detail?.phase;
      const fresh =
        phase !== lastPhase &&
        (phase === "intro" || phase === "preview" || phase === "waiting" || (phase === "play" && lastPhase === "end"));
      // A retry inside play shows as the round clock jumping back up.
      const time = event.detail?.time;
      const rewound = phase === "play" && lastPhase === "play" && time > (lastTime ?? Infinity) + 3;
      if (fresh || rewound) reset();
      lastPhase = phase;
      lastTime = time;
    });

  /* Distance detail, with hysteresis so nothing flickers at the edge. */
  const LOD = { person: 45, car: 75, prop: 70, deco: 65, band: 6 };
  // ?lod=0 keeps every instance at full detail (QA comparison).
  if (typeof location !== "undefined" && /[?&]lod=0\b/.test(location.search)) LOD.person = LOD.car = LOD.prop = LOD.deco = 1e9;
  const farPersonId = id(G.far.person);
  function setPose(p, pose) {
    p.pose = pose;
    p.drawnFar = p.isFar;
    mesh.setGeometryIdAt(p.instance, p.isFar ? farPersonId : id(G.walk[pose]));
  }
  const decide = (o, d, limit) => (o.isFar ? d > limit - LOD.band : d > limit + LOD.band);
  for (const s of statics) {
    if (s.farId === null) continue;
    if (s.seg) continue;
    const e = s.matrix.elements;
    s.cx = e[12];
    s.cz = e[14];
  }
  let lodFrame = 0;
  function levelOfDetail() {
    // Statics every 6th frame (they do not move); movers every frame.
    if (lodFrame++ % 6 === 0)
      for (const s of statics) {
        if (s.farId === null || s.crushed) continue;
        const d = s.seg ? segDist(cam.x, cam.z, s.seg[0], s.seg[1], s.seg[2], s.seg[3]) : Math.hypot(cam.x - s.cx, cam.z - s.cz);
        const far = decide(s, Math.hypot(d, cam.y * 0.5), s.deco ? LOD.deco : LOD.prop);
        if (far !== s.isFar) {
          s.isFar = far;
          mesh.setGeometryIdAt(s.instance, far ? s.farId : s.near);
        }
      }
    for (const c of cars) {
      const far = decide(c, Math.hypot(cam.x - c.x, cam.z - c.z, cam.y * 0.5), LOD.car);
      if (far !== c.isFar) {
        c.isFar = far;
        mesh.setGeometryIdAt(c.instance, far ? c.farId : c.near);
      }
    }
    for (const p of walkers) p.isFar = decide(p, Math.hypot(cam.x - p.x, cam.z - p.z, cam.y * 0.5), LOD.person);
  }

  /* Frame. */
  let clock = 0;
  // R26: contact scratch (civil-contact.js) and the landed-stomp feed.
  const discs = [],
    bodyDiscs = [],
    probe = { position: { x: 0, y: 0, z: 0 }, rotation: { y: 0 } },
    rel = { gap: Infinity },
    eu = new T.Euler(),
    stomps = civil.stompFeed();
  function update(seconds, paused, list) {
    const dt = Math.min(0.1, Math.max(0, Number(seconds) || 0));
    syncFacades();
    let destroyed = 0;
    for (const b of S.records) if (b.destroyed) destroyed++;
    if (destroyed < destroyedBefore) reset();
    destroyedBefore = destroyed;
    levelOfDetail();
    if (paused || dt === 0) {
      for (const p of walkers) if (p.isFar !== p.drawnFar) setPose(p, p.pose);
      return;
    }
    clock += dt;
    time.value = clock;
    const A = actors(list, clock);
    if (A.length) {
      avoid.length = 0;
      for (const a of A) avoid.push({ x: a.x, z: a.z });
    }
    for (const a of A) crushNear(a);

    // R26: the dinosaur's footprint (body, head, hips, tail) for the cars,
    // and this frame's landed stomps.
    discs.length = 0;
    for (const a of A) {
      if (!a.body) {
        discs.push([a.x, a.z, a.r, a.y]);
        continue;
      }
      probe.position.x = a.x;
      probe.position.y = a.y;
      probe.position.z = a.z;
      probe.rotation.y = a.a;
      for (const d of civil.dinoDiscs(probe, bodyDiscs)) discs.push(d);
    }
    const landed = stomps.take();

    // Cars. R26: they brake progressively for the dinosaur and stop STOP
    // short of it, only ever moving forward, and never swap to the oncoming
    // lane to escape it. One it stands on is held on its springs (a walk
    // never crushes it) and drives on once it is free; feet clear above the
    // roof hold nothing. A landed stomp flattens a car right under it and
    // kicks the others round it.
    for (const c of cars) {
      if (!graph.edges.length) break;
      if (c.crushed) continue;
      for (const st of landed) {
        const d = Math.hypot(st.x - c.x, st.z - c.z);
        if (d < st.core + c.len * 0.18 && c.kind !== "bus") crushCar(c);
        else civil.stompHit(c, civil.stompStrength(d, st) * (c.kind === "bus" ? 0.6 : 1), c.instance % 2 ? 1 : -1);
      }
      if (c.crushed) continue;
      const fx = Math.cos(c.yaw),
        fz = -Math.sin(c.yaw),
        v0 = c.speed;
      let gap = Infinity,
        leadV = c.max;
      if (c.ghost <= 0)
        for (const o of cars) {
          if (o === c) continue;
          const vx = o.x - c.x,
            vz = o.z - c.z;
          const along = vx * fx + vz * fz;
          if (along <= 0 || along > 18) continue;
          const lat = Math.abs(vx * -fz + vz * fx);
          if (lat < 2.1 && along - (o.len + c.len) / 2 < gap) {
            gap = along - (o.len + c.len) / 2;
            leadV = o.crushed ? 0 : o.speed;
          }
        }
      // How far the car may move: GAP behind the car ahead, STOP short of
      // the dinosaur.
      let room = gap - civil.GAP,
        held = false;
      for (const d of discs) {
        if (civil.clearAbove(d[3], 0, c.h)) continue;
        const how = civil.relate(d[0] - c.x, d[1] - c.z, d[2], fx, fz, c.len / 2, 0.95, rel);
        if (how === civil.HELD) held = true;
        else if (how === civil.AHEAD && rel.gap < 45) {
          room = Math.min(room, rel.gap - civil.STOP);
          if (rel.gap < gap) {
            gap = rel.gap;
            leadV = 0;
          }
        }
      }
      if (held) {
        if (!c.held) civil.bump(c, c.kind === "bus" ? 0.6 : 1, c.instance % 2 ? 1 : -1);
        c.held = true;
        c.speed = 0;
        c.stuck = 0;
      } else {
        c.held = false;
        c.speed = Math.max(0, Math.min(c.max, c.speed + civil.followAccel(c.speed, c.max, gap, leadV, 2.2) * dt));
        if (c.speed < 0.3 && gap < 6) c.stuck += dt;
        else c.stuck = Math.max(0, c.stuck - dt * 2);
        // Gridlock at a junction: one car squeezes through.
        if (c.stuck > 5 && A.every((a) => Math.hypot(a.x - c.x, a.z - c.z) > 16)) {
          c.ghost = 2.5;
          c.stuck = 0;
        }
        c.ghost -= dt;
        // Forward only, and never past its room.
        const step = Math.min(c.speed * dt, Math.max(0, room));
        if (step < c.speed * dt) c.speed = step / dt;
        c.s += step;
      }
      civil.settle(c, dt, v0, c.held);
      let guard = 0;
      while (graph.edges[c.e] && c.s >= graph.edges[c.e].len && guard++ < 4) {
        const over = c.s - graph.edges[c.e].len;
        c.s = graph.edges[c.e].len;
        nextEdge(c);
        c.s += over;
      }
      const e = graph.edges[c.e];
      const target = laneFor(c, e);
      // A held car does not slide across under the dinosaur's feet.
      if (!c.held) c.laneCur += Math.max(-1.6 * dt, Math.min(1.6 * dt, target - c.laneCur));
      carPos(c, tmp);
      // Display eases toward the lane point: corners become arcs.
      const k = 1 - Math.exp(-dt * 7);
      const nx = c.x + (tmp.x - c.x) * k,
        nz = c.z + (tmp.z - c.z) * k;
      const mx = nx - c.x,
        mz = nz - c.z;
      if (Math.hypot(tmp.x - c.x, tmp.z - c.z) > 25) {
        c.x = tmp.x;
        c.z = tmp.z;
        c.yaw = Math.atan2(-tmp.fz, tmp.fx);
      } else {
        c.x = nx;
        c.z = nz;
        if (mx * mx + mz * mz > 1e-6) {
          const yaw = Math.atan2(-mz, mx);
          let d = yaw - c.yaw;
          d = Math.atan2(Math.sin(d), Math.cos(d));
          c.yaw += d * Math.min(1, dt * 8);
        }
      }
      const bob = c.kind === "bus" ? 0 : Math.sin(clock * 9 + c.instance) * 0.006 * Math.min(1, c.speed / 6);
      // On its springs (R26): roll about the nose (+x), pitch nose down.
      q.setFromEuler(eu.set(c.tilt, c.yaw, -c.pitch, "YXZ"));
      mesh.setMatrixAt(c.instance, personMatrix.compose(pos.set(c.x, bob + c.dip, c.z), q, scl.set(1, 1 - c.squash, 1)));
    }

    // People.
    const at = { x: 0, z: 0, dx: 0, dz: 0 };
    for (const p of walkers) {
      let nearest = null,
        nd = Infinity;
      for (const a of A) {
        const d = Math.hypot(a.x - p.x, a.z - p.z);
        if (d < nd) {
          nd = d;
          nearest = a;
        }
      }
      const afraid = nearest && nd < 24;
      if (p.stand) {
        if (afraid) {
          // Step back from the beast, then come back later.
          const ax = p.x - nearest.x,
            az = p.z - nearest.z,
            l = Math.hypot(ax, az) || 1;
          p.x += (ax / l) * 3.6 * dt;
          p.z += (az / l) * 3.6 * dt;
          p.yaw = Math.atan2(-(az / l), ax / l);
          p.phase += dt * 3;
          p.fleeing = 3;
        } else if (p.fleeing > 0) {
          p.fleeing -= dt;
        } else {
          const hx = p.homeX - p.x,
            hz = p.homeZ - p.z,
            hl = Math.hypot(hx, hz);
          if (hl > 0.15) {
            p.x += (hx / hl) * Math.min(hl, 1.2 * dt);
            p.z += (hz / hl) * Math.min(hl, 1.2 * dt);
            p.yaw = Math.atan2(-hz, hx);
            p.phase += dt * 1.6;
          } else {
            p.yaw = p.homeYaw + Math.sin(clock * 0.3 + p.instance) * 0.25;
            p.phase = 0.25;
          }
        }
        const pose = afraid ? 3 : Math.abs(p.homeX - p.x) + Math.abs(p.homeZ - p.z) > 0.15 ? [0, 1, 2, 1][Math.floor(p.phase * 4) % 4] : 1;
        if (pose !== p.pose || p.isFar !== p.drawnFar) setPose(p, pose);
        mesh.setMatrixAt(p.instance, personMatrix.compose(pos.set(p.x, 0, p.z), q.setFromAxisAngle(up, p.yaw), scl.set(1, 1, 1)));
        continue;
      }
      // Walkers.
      let speed = p.base;
      if (afraid) {
        pathAt(p.path, p.s, at);
        const away = (p.x - nearest.x) * at.dx + (p.z - nearest.z) * at.dz;
        p.dir = away >= 0 ? 1 : -1;
        speed = 3.8;
        p.pauseLeft = 0;
      } else if (p.pauseLeft > 0) {
        p.pauseLeft -= dt;
        speed = 0;
      } else if (random() < dt * 0.02) p.pauseLeft = 1.5 + random() * 4;
      p.s += p.dir * speed * dt;
      if (p.s < 0) {
        p.s = -p.s;
        p.dir = 1;
      } else if (p.s > p.path.len) {
        p.s = 2 * p.path.len - p.s;
        p.dir = -1;
      }
      pathAt(p.path, p.s, at);
      const sx = -at.dz * p.side * p.dir,
        sz = at.dx * p.side * p.dir;
      p.x = at.x + sx;
      p.z = at.z + sz;
      const want = Math.atan2(-at.dz * p.dir, at.dx * p.dir);
      let d = want - p.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      p.yaw += d * Math.min(1, dt * 6);
      p.phase += (dt * speed) / 1.5;
      const pose = speed === 0 ? 1 : afraid ? (Math.floor(p.phase * 4) % 2 ? 3 : 0) : [0, 1, 2, 1][Math.floor(p.phase * 4) % 4];
      if (pose !== p.pose || p.isFar !== p.drawnFar) setPose(p, pose);
      const bob = speed ? Math.abs(Math.sin(p.phase * Math.PI * 2)) * 0.035 : 0;
      mesh.setMatrixAt(p.instance, personMatrix.compose(pos.set(p.x, bob, p.z), q.setFromAxisAngle(up, p.yaw), scl.set(1, 1, 1)));
    }
  }

  // Place everyone once so the first frame (menus, intro) is already alive.
  update(1 / 60, false, []);
  update.reset = reset;
  update.mesh = mesh;
  // R26 STALLS: the huts' and kiosks' stomp outlines (arena.js adds them to
  // city.fixed).
  update.footprints = footprints;
  update.stats = () => ({
    far: { cars: cars.filter((c) => c.isFar).length, people: walkers.filter((p) => p.isFar).length, statics: statics.filter((x) => x.isFar).length },
    cars: cars.length,
    crushedCars: cars.filter((c) => c.crushed).length,
    people: walkers.length,
    shops: statics.filter((s) => s.building).length,
    shopsShown: statics.filter((s) => s.building && s.shown).length,
    kiosks: kiosks.length,
    huts: huts.length,
    info: !!info,
    snowflakes: flakes,
    garlands,
    curtains: curtainList.length,
    festBulbs: fest.count + ornament.bulbs,
    ornament,
    graph: { nodes: graph.nodes.length, edges: graph.edges.length, portals: graph.nodes.filter((n) => n.portal).length },
    paths: paths.length,
    vertices: vertexCount,
    indices: indexCount,
    instances: mesh.instanceCount ?? null,
    // Upper bound of indices drawn per frame (every instance in view).
    drawnIndices:
      cars.reduce((n, c) => n + mesh.getGeometryRangeAt(mesh.getGeometryIdAt(c.instance)).count, 0) +
      walkers.reduce((n, p) => n + mesh.getGeometryRangeAt(mesh.getGeometryIdAt(p.instance)).count, 0) +
      statics.reduce((n, s) => n + (s.shown === false ? 0 : mesh.getGeometryRangeAt(mesh.getGeometryIdAt(s.instance)).count), 0) +
      (decoGeometry ? decoGeometry.index.count : 0),
  });
  update.debug = {
    G, // PLAYER-19 TRAFFIC: vehicle geometries for close-view checks
    parkReport, atlasRects: atlas.rects, cars, walkers, graph, paths, statics, kiosks, huts, info, garlandList, curtainList, LOD };
  void hiddenMatrix;
  if (import.meta.env?.DEV) window.__life = update;
  return update;
}
