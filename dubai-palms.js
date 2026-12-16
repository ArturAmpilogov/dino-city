// Dubai DC44 PALMS: date palm parts for dubai-life.js (?map=dubai only).
//
// Procedural, no external assets:
//   - one 1024 px leaf atlas drawn on a canvas: two pinnate frond variants
//     (stiff lanceolate leaflets in a V from a pale rachis, spines at the
//     base, darker towards the crown, yellowing at the tip), an old frond
//     base ("boot") and a hanging date cluster, all as alpha cutouts;
//   - one 256 px repeating bark tile: the criss-cross diamond lattice of old
//     leaf bases on a date palm trunk (also its bump map on desktop);
//   - curved frond cards (rachis line plus two raised edges, arched, twisted
//     towards the tip, narrowed at base and tip to cut overdraw), a tapered
//     trunk and a flared crown boot, all non-indexed so dubai-life's Batch
//     merges them into its ground tiles.
//
// The leaf material raises cutout alpha with the texture's mip level, so
// the thin leaflets keep their coverage at gameplay distance instead of
// thinning out and shimmering.
import * as T from "three";

const ATLAS = 1024;
// Atlas rects [u0, v0, u1, v1] (v up, a few texels of padding).
export const PALM_RECT = {
  frondA: [6 / ATLAS, 4 / ATLAS, 370 / ATLAS, 1020 / ATLAS],
  frondB: [390 / ATLAS, 4 / ATLAS, 754 / ATLAS, 1020 / ATLAS],
  stub: [772 / ATLAS, 516 / ATLAS, 1020 / ATLAS, 1020 / ATLAS],
  dates: [772 / ATLAS, 4 / ATLAS, 1020 / ATLAS, 508 / ATLAS],
};
// Bark tile height in metres (the bark rect's v span is length / BARK_M).
export const BARK_M = 0.9;

const lin = (hex) => {
  const c = new T.Color(hex);
  return [c.r, c.g, c.b];
};
// Grey-green date palm foliage, young (lighter, yellower), dry, bark tints.
export const PALM_COL = {
  leaf: [lin(0x8fae66), lin(0x9cb67a), lin(0x83a35c), lin(0xa3b884), lin(0x7f9e5e)],
  young: lin(0xb4c47a),
  dry: lin(0xc2a066),
  bark: [lin(0xf2e8dc), lin(0xe0d4c4), lin(0xf8eedf)],
  stub: lin(0xe6d6be),
  dates: lin(0xffffff),
};

const flat = (g) => (g.index ? g.toNonIndexed() : g);

// Frond card along +z (length 1), x in -0.5..0.5 (scale by width), y up.
// Centreline y = rise t - droop t^2; edges raised by `fold` in a V and the
// cross-section rolls by `twist` towards the tip.
const frondCache = new Map();
export function frondGeo(S, droop) {
  const key = S + ":" + droop;
  if (frondCache.has(key)) return frondCache.get(key);
  const pos = [], uv = [], idx = [];
  const fold = 0.045, twist = 0.35;
  for (let i = 0; i <= S; i++) {
    const t = i / S;
    // keep a short petiole, then full width, narrowing over the last third
    const wf = t < 0.12 ? 0.3 + (t / 0.12) * 0.7 : 1 - 0.6 * Math.max(0, (t - 0.68) / 0.32);
    const cy = 0.16 * t - droop * t * t;
    const roll = twist * t, cr = Math.cos(roll), sr = Math.sin(roll);
    for (const s of [-1, 0, 1]) {
      const lx = s * 0.5 * wf, ly = s ? fold * wf : 0;
      pos.push(lx * cr - ly * sr, cy + lx * sr + ly * cr, t);
      uv.push(0.5 + s * 0.5 * wf, t);
    }
  }
  for (let i = 0; i < S; i++)
    for (let j = 0; j < 2; j++) {
      const a = i * 3 + j, b = a + 1, c = a + 4, d = a + 3;
      idx.push(a, d, b, b, d, c);
    }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const out = g.toNonIndexed();
  frondCache.set(key, out);
  return out;
}

export const PALM_GEO = {
  trunk: flat(new T.CylinderGeometry(0.9, 1, 1, 8, 1, true)),
  // crown boot: flares from the trunk top (radius 0.62) to the frond ring
  boot: flat(new T.CylinderGeometry(1, 0.62, 1, 8, 1, true)),
  // card standing on its base (y 0..1) and card hanging from its top (y -1..0)
  stub: flat(new T.PlaneGeometry(1, 1).translate(0, 0.5, 0)),
  hang: flat(new T.PlaneGeometry(1, 1).translate(0, -0.5, 0)),
};

// ---- textures ---------------------------------------------------------------
function seeded(s) {
  s = (Math.floor(s) % 2147483646) + 1;
  return () => (s = (s * 48271) % 2147483647) / 2147483647;
}

function drawFrond(g, x0, w, variant, rnd) {
  const cx = x0 + w / 2, top = 8, bot = 1018;
  const yAt = (t) => bot - (bot - top) * t;
  const half = (t) => (t < 0.1 ? 9 - t * 25 : 6.5 * (1 - t) + 1.2);
  // Spines on the petiole.
  g.lineCap = "round";
  for (let i = 0; i < 12; i++) {
    const t = 0.03 + i * 0.008, side = i % 2 ? 1 : -1, oy = yAt(t);
    g.strokeStyle = `hsl(55,30%,${70 + rnd() * 12}%)`;
    g.lineWidth = 2.2;
    g.beginPath();
    g.moveTo(cx + side * half(t), oy);
    g.lineTo(cx + side * (half(t) + 22 + rnd() * 8), oy - 26 - rnd() * 10);
    g.stroke();
  }
  // Leaflets, both sides, slightly staggered.
  const n = variant ? 66 : 58;
  for (const side of [-1, 1])
    for (let i = 0; i < n; i++) {
      const t = 0.1 + (0.87 * (i + (side > 0 ? 0.5 : 0) + (rnd() - 0.5) * 0.3)) / n;
      const env = Math.pow(Math.sin(Math.PI * Math.min(1, (t - 0.06) / 0.98)), 0.55);
      const ang = (variant ? 0.5 : 0.62) + (rnd() - 0.5) * 0.14 - t * 0.16;
      const reach = (w / 2 - 10) * env * (0.86 + rnd() * 0.14);
      const L = reach / Math.sin(ang);
      const ox = cx + side * half(t), oy = yAt(t);
      const ex = ox + side * Math.sin(ang) * L, ey = Math.max(top + 2, oy - Math.cos(ang) * L);
      const dx = ex - ox, dy = ey - oy, len = Math.hypot(dx, dy) || 1;
      const px = -dy / len, py = dx / len;
      const mx = (ox + ex) / 2, my = (oy + ey) / 2 + L * 0.05; // slight droop
      const wl = (3.4 + env * 3.4) * (0.85 + rnd() * 0.3);
      const shade = 0.66 + 0.34 * Math.min(1, t * 1.4);
      const light = Math.round(30 + (0.78 + rnd() * 0.22) * shade * 52);
      const hue = t > 0.88 ? 62 + rnd() * 10 : 76 + rnd() * 16;
      g.fillStyle = `hsl(${hue},${30 + rnd() * 14}%,${light}%)`;
      g.beginPath();
      g.moveTo(ox, oy);
      g.quadraticCurveTo(mx + px * wl, my + py * wl, ex, ey);
      g.quadraticCurveTo(mx - px * wl, my - py * wl, ox, oy);
      g.fill();
      // folded midrib catches the light
      g.strokeStyle = `hsla(70,40%,${Math.min(95, light + 16)}%,0.7)`;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(ox, oy);
      g.quadraticCurveTo(mx, my, ex, ey);
      g.stroke();
    }
  // Rachis on top.
  const grad = g.createLinearGradient(0, bot, 0, top);
  grad.addColorStop(0, "#bfb784");
  grad.addColorStop(0.5, "#d9d6a4");
  grad.addColorStop(1, "#c3c98e");
  g.fillStyle = grad;
  g.beginPath();
  for (let i = 0; i <= 20; i++) g.lineTo(cx - half(i / 20), yAt(i / 20));
  for (let i = 20; i >= 0; i--) g.lineTo(cx + half(i / 20), yAt(i / 20));
  g.closePath();
  g.fill();
}

function drawStub(g, rnd) {
  // Old frond base: wide fibrous petiole cut off above the boot.
  const cx = 896, y0 = 506, y1 = 24;
  const grad = g.createLinearGradient(0, y0, 0, y1);
  grad.addColorStop(0, "#5e4630");
  grad.addColorStop(0.6, "#8d6f4b");
  grad.addColorStop(1, "#a88a60");
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(cx - 116, y0);
  g.quadraticCurveTo(cx - 92, (y0 + y1) / 2, cx - 34, y1 + 30);
  g.lineTo(cx - 10, y1);
  g.lineTo(cx + 30, y1 + 14);
  g.quadraticCurveTo(cx + 92, (y0 + y1) / 2, cx + 116, y0);
  g.closePath();
  g.fill();
  g.save();
  g.clip();
  for (let i = 0; i < 46; i++) {
    const u = rnd() * 2 - 1;
    g.strokeStyle = rnd() < 0.5 ? "rgba(60,42,26,0.45)" : "rgba(200,170,120,0.35)";
    g.lineWidth = 1 + rnd() * 2;
    g.beginPath();
    g.moveTo(cx + u * 116, y0);
    g.lineTo(cx + u * 34, y1);
    g.stroke();
  }
  g.restore();
  g.strokeStyle = "#3e2e1f";
  g.lineWidth = 3;
  g.stroke();
}

function drawDates(g, rnd) {
  const cx = 896, y0 = 524;
  g.lineCap = "round";
  g.strokeStyle = "#c39230";
  g.lineWidth = 7;
  g.beginPath();
  g.moveTo(cx, y0);
  g.lineTo(cx + 4, y0 + 70);
  g.stroke();
  const FR = ["#c8661c", "#d98a2b", "#a8481a", "#e0a040", "#b9561c"];
  for (let s = 0; s < 15; s++) {
    const ex = cx + (s / 14 - 0.5) * 210 + (rnd() - 0.5) * 16, ey = 930 + rnd() * 70;
    const sx = cx + 4, sy = y0 + 70;
    g.strokeStyle = "#b8862a";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(sx, sy);
    g.quadraticCurveTo((sx + ex) / 2, sy + 40, ex, ey);
    g.stroke();
    for (let k = 0.25; k <= 1; k += 0.07 + rnd() * 0.04) {
      const mx = (sx + ex) / 2, my = sy + 40;
      const fx = (1 - k) * (1 - k) * sx + 2 * (1 - k) * k * mx + k * k * ex;
      const fy = (1 - k) * (1 - k) * sy + 2 * (1 - k) * k * my + k * k * ey;
      g.fillStyle = FR[Math.floor(rnd() * FR.length)];
      g.beginPath();
      g.ellipse(fx + (rnd() - 0.5) * 6, fy + 4, 6, 9, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "rgba(255,230,170,0.5)";
      g.beginPath();
      g.ellipse(fx - 2, fy + 1, 2, 3, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
}

function leafAtlas() {
  const cv = document.createElement("canvas");
  cv.width = cv.height = ATLAS;
  const g = cv.getContext("2d");
  const rnd = seeded(9431);
  drawFrond(g, 6, 364, 0, rnd);
  drawFrond(g, 390, 364, 1, rnd);
  drawStub(g, rnd);
  drawDates(g, rnd);
  const tex = new T.CanvasTexture(cv);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function barkTile() {
  const N = 256, cv = document.createElement("canvas");
  cv.width = cv.height = N;
  const g = cv.getContext("2d");
  g.fillStyle = "#33271c";
  g.fillRect(0, 0, N, N);
  // Rows bottom to top so each leaf base overlaps the one below; the lattice
  // repeats every 2 columns and 4 rows, so random detail is keyed to that.
  for (let j = 4; j >= -1; j--)
    for (let i = -1; i <= 2; i++) {
      const key = (((i % 2) + 2) % 2) * 4 + (((j % 4) + 4) % 4);
      const rnd = seeded(101 + key * 977);
      const cx = i * 128 + (j % 2 ? 64 : 0), cy = j * 64 + 32;
      const hw = 64 + rnd() * 4, hh = 44 + rnd() * 4;
      const grad = g.createLinearGradient(0, cy - hh, 0, cy + hh);
      grad.addColorStop(0, "#9a8160");
      grad.addColorStop(0.45, "#7b6447");
      grad.addColorStop(1, "#4e3c2b");
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(cx, cy - hh);
      g.quadraticCurveTo(cx + hw * 0.55, cy - hh * 0.55, cx + hw, cy);
      g.quadraticCurveTo(cx + hw * 0.5, cy + hh * 0.6, cx, cy + hh);
      g.quadraticCurveTo(cx - hw * 0.5, cy + hh * 0.6, cx - hw, cy);
      g.quadraticCurveTo(cx - hw * 0.55, cy - hh * 0.55, cx, cy - hh);
      g.fill();
      g.save();
      g.clip();
      for (let k = 0; k < 14; k++) {
        const u = (rnd() * 2 - 1) * hw;
        g.strokeStyle = rnd() < 0.55 ? "rgba(40,28,18,0.4)" : "rgba(190,160,120,0.28)";
        g.lineWidth = 1 + rnd() * 2;
        g.beginPath();
        g.moveTo(cx + u, cy - hh);
        g.lineTo(cx + u * 0.6, cy + hh);
        g.stroke();
      }
      // cut scar of the old petiole, a dark crescent in the upper half
      g.fillStyle = "rgba(42,30,20,0.65)";
      g.beginPath();
      g.ellipse(cx, cy - hh * 0.18, hw * 0.55, hh * 0.2, 0, 0, Math.PI);
      g.fill();
      g.restore();
      // lit upper rim
      g.strokeStyle = "rgba(205,180,140,0.45)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(cx - hw, cy);
      g.quadraticCurveTo(cx - hw * 0.55, cy - hh * 0.55, cx, cy - hh);
      g.quadraticCurveTo(cx + hw * 0.55, cy - hh * 0.55, cx + hw, cy);
      g.stroke();
    }
  const tex = new T.CanvasTexture(cv);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

// { leaf, bark } materials, or null when canvases are unavailable.
export function palmMaterials(mobile = false) {
  let atlas, bark;
  try { atlas = leafAtlas(); bark = barkTile(); } catch (e) { console.warn("dubai palm textures", e); return null; }
  const leaf = new T.MeshStandardMaterial({
    map: atlas, vertexColors: true, alphaTest: 0.5, side: T.DoubleSide, roughness: 0.66, metalness: 0,
  });
  // Coverage-preserving cutout: scale alpha up with the mip level so the
  // leaflets stay solid (no thinning or shimmer) as the fronds recede.
  leaf.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      "#include <alphatest_fragment>",
      `#ifdef USE_MAP
        vec2 palmT = vMapUv * ${ATLAS.toFixed(1)};
        float palmL = 0.5 * log2(max(max(dot(dFdx(palmT), dFdx(palmT)), dot(dFdy(palmT), dFdy(palmT))), 1e-6));
        diffuseColor.a = clamp(diffuseColor.a * (1.0 + max(palmL, 0.0) * 0.32), 0.0, 1.0);
      #endif
      #include <alphatest_fragment>`,
    );
  };
  leaf.customProgramCacheKey = () => "dubai-palm-leaf";
  const barkMat = new T.MeshStandardMaterial({
    map: bark, vertexColors: true, roughness: 0.93, metalness: 0,
    ...(mobile ? {} : { bumpMap: bark, bumpScale: 2.2 }),
  });
  return { leaf, bark: barkMat };
}
