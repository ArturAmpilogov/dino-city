import * as T from "three";
import data from "./map-data.json";
import { prepare, contains } from "./footprint.js";
import { installRadialHaze, shadeCity, shadeGround } from "./shading.js";

// The round is played inside this circle; the fog closes just beyond it.
export const PLAY_RADIUS = 165;

const STRIP = 256,
  STRIPS = ["upper", "arcade", "shop", "modern", "plain", "clock", "column", "roof", "loggia"],
  GUTTER = 3;

// One facade tile per strip. Tiles repeat upward floor by floor, so a wall
// needs one quad per bay instead of one per window.
function facadeAtlas(anisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = STRIP * STRIPS.length;
  canvas.height = STRIP;
  const c = canvas.getContext("2d");
  let seed = 4721;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // Ashlar tuff: blocks of slightly different hue and size, as on the real
  // facades, where pink, orange and grey stones sit side by side. The
  // average stays near white so the per-building tint sets the colour.
  const TUFF = [
    [250, 236, 228],
    [255, 230, 212],
    [236, 232, 228],
    [244, 222, 214],
    [252, 240, 224],
    [228, 214, 206],
  ];
  function stone(x, courses) {
    c.fillStyle = "#d9d0c6";
    c.fillRect(x, 0, STRIP, STRIP);
    const rise = STRIP / courses;
    for (let row = 0; row < courses; row++) {
      let col = -((row * 37) % 48);
      while (col < STRIP) {
        const width = 40 + Math.floor(random() * 3) * 12,
          [r, g, b] = TUFF[Math.floor(random() * TUFF.length)],
          shade = 0.95 + random() * 0.07;
        c.fillStyle = `rgb(${r * shade},${g * shade},${b * shade})`;
        c.fillRect(Math.max(x, x + col + 1), row * rise + 1, Math.min(width - 2, STRIP - col - 1), rise - 2);
        // Pitted tuff: a scatter of darker pores on every block.
        c.fillStyle = "rgba(120,96,84,0.1)";
        for (let k = 0; k < 6; k++)
          c.fillRect(x + col + random() * width, row * rise + random() * rise, 2, 2);
        col += width;
      }
    }
    c.clearRect(x + STRIP, 0, STRIP, STRIP);
  }
  function glass(x, y, w, h) {
    const tone = c.createLinearGradient(x, y, x + w, y + h);
    tone.addColorStop(0, "#5d7284");
    tone.addColorStop(0.45, "#2c3944");
    tone.addColorStop(1, "#46596a");
    c.fillStyle = tone;
    c.fillRect(x, y, w, h);
  }
  const at = (name) => STRIPS.indexOf(name) * STRIP;

  let x = at("upper");
  stone(x, 6);
  c.fillStyle = "#f7f2e9";
  c.fillRect(x + 74, 44, 108, 172);
  glass(x + 84, 54, 88, 152);
  c.fillStyle = "#e9e2d4";
  c.fillRect(x + 126, 54, 4, 152);
  c.fillRect(x + 84, 112, 88, 4);
  c.fillStyle = "#fbf7ef";
  c.fillRect(x + 66, 214, 124, 12);
  c.fillStyle = "#b9b0a3";
  c.fillRect(x + 66, 226, 124, 4);
  c.fillStyle = "#f4eee4";
  c.fillRect(x, 0, STRIP, 10);

  // Ground arcade: one tall round arch per bay spanning two floors, with a
  // two-level glazed screen set deep inside and a dark basalt plinth.
  x = at("arcade");
  stone(x, 10);
  c.fillStyle = "#4b4644";
  c.fillRect(x, 232, STRIP, 24);
  c.fillStyle = "#c9bfb3";
  c.beginPath();
  c.moveTo(x + 30, 232);
  c.lineTo(x + 30, 104);
  c.arc(x + 128, 104, 98, Math.PI, 0);
  c.lineTo(x + 226, 232);
  c.fill();
  c.save();
  c.beginPath();
  c.moveTo(x + 46, 232);
  c.lineTo(x + 46, 104);
  c.arc(x + 128, 104, 82, Math.PI, 0);
  c.lineTo(x + 210, 232);
  c.clip();
  glass(x + 46, 20, 164, 212);
  c.fillStyle = "#1d2328";
  c.fillRect(x + 46, 128, 164, 7);
  c.fillRect(x + 46, 176, 164, 4);
  for (const m of [86, 126, 166]) c.fillRect(x + m, 22, 4, 210);
  c.restore();
  // Voussoirs round the arch head.
  c.strokeStyle = "#b5aa9c";
  c.lineWidth = 2;
  for (let k = 0; k <= 12; k++) {
    const a = Math.PI + (k * Math.PI) / 12;
    c.beginPath();
    c.moveTo(x + 128 + 82 * Math.cos(a), 104 + 82 * Math.sin(a));
    c.lineTo(x + 128 + 98 * Math.cos(a), 104 + 98 * Math.sin(a));
    c.stroke();
  }
  c.fillStyle = "#f2ebe0";
  c.fillRect(x, 0, STRIP, 8);

  x = at("shop");
  stone(x, 5);
  c.fillStyle = "#3a3f42";
  c.fillRect(x + 20, 62, 216, 194);
  glass(x + 28, 78, 200, 150);
  c.fillStyle = "#23292d";
  c.fillRect(x + 126, 78, 5, 178);
  c.fillRect(x + 28, 228, 200, 28);
  c.fillStyle = "#f1e9da";
  c.fillRect(x + 12, 40, 232, 22);

  x = at("modern");
  c.fillStyle = "#dfe5e8";
  c.fillRect(x, 0, STRIP, STRIP);
  glass(x + 8, 34, 240, 196);
  c.fillStyle = "#e4e9ec";
  c.fillRect(x + 84, 34, 6, 196);
  c.fillRect(x + 166, 34, 6, 196);
  c.fillStyle = "#b9c3c9";
  c.fillRect(x, 230, STRIP, 26);

  stone(at("plain"), 6);

  x = at("clock");
  stone(x, 6);
  c.fillStyle = "#8b6f58";
  c.beginPath();
  c.arc(x + 128, 128, 104, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#f5e6c4";
  c.beginPath();
  c.arc(x + 128, 128, 92, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#3b3027";
  for (let k = 0; k < 12; k++) {
    c.save();
    c.translate(x + 128, 128);
    c.rotate((k * Math.PI) / 6);
    c.fillRect(-4, -86, 8, 20);
    c.restore();
  }
  for (const [angle, length, width] of [
    [-1.04, 50, 10],
    [0.98, 74, 6],
  ]) {
    c.save();
    c.translate(x + 128, 128);
    c.rotate(angle);
    c.fillRect(-width / 2, -length, width, length + 10);
    c.restore();
  }

  // Fluted shaft: light ridges between shaded grooves.
  x = at("column");
  for (let k = 0; k < 8; k++) {
    const flute = c.createLinearGradient(x + k * 32, 0, x + k * 32 + 32, 0);
    flute.addColorStop(0, "#d4cabb");
    flute.addColorStop(0.2, "#f7f1e7");
    flute.addColorStop(0.6, "#e4dbcd");
    flute.addColorStop(1, "#c4b9a9");
    c.fillStyle = flute;
    c.fillRect(x + k * 32, 0, 32, STRIP);
  }

  // Standing-seam sheet metal, light so the vertex tint sets the colour.
  x = at("roof");
  c.fillStyle = "#e9e9e6";
  c.fillRect(x, 0, STRIP, STRIP);
  for (let col = 0; col < 8; col++) {
    const sheet = c.createLinearGradient(x + col * 32, 0, x + col * 32 + 32, 0);
    sheet.addColorStop(0, "#dcdcd8");
    sheet.addColorStop(0.5, "#f1f1ee");
    sheet.addColorStop(1, "#d4d4d0");
    c.fillStyle = sheet;
    c.fillRect(x + col * 32, 0, 32, STRIP);
    c.fillStyle = "#9c9d9a";
    c.fillRect(x + col * 32, 0, 2, STRIP);
  }

  // Top-floor loggia: half columns at the bay edges, a shaded recess behind,
  // and a window in its back wall.
  x = at("loggia");
  stone(x, 6);
  c.fillStyle = "#6d625b";
  c.fillRect(x + 34, 30, 188, 208);
  c.fillStyle = "#544a45";
  c.fillRect(x + 34, 30, 188, 26);
  glass(x + 84, 78, 88, 150);
  c.fillStyle = "#3c3430";
  c.fillRect(x + 126, 78, 4, 150);
  for (const edge of [0, 222]) {
    const shaft = c.createLinearGradient(x + edge, 0, x + edge + 34, 0);
    shaft.addColorStop(0, "#d2c8ba");
    shaft.addColorStop(0.45, "#f7f1e7");
    shaft.addColorStop(1, "#c2b6a6");
    c.fillStyle = shaft;
    c.fillRect(x + edge, 30, 34, 208);
  }
  c.fillStyle = "#efe7db";
  c.fillRect(x, 0, STRIP, 30);
  c.fillRect(x, 238, STRIP, 18);

  // Relief and gloss are derived from the painting: dark means recessed, and
  // the blue-grey of the panes marks glass.
  const width = canvas.width,
    source = c.getImageData(0, 0, width, STRIP).data,
    height = new Float32Array(width * STRIP);
  const relief = c.createImageData(width, STRIP),
    gloss = c.createImageData(width, STRIP);
  for (let i = 0; i < height.length; i++) {
    const r = source[i * 4],
      g = source[i * 4 + 1],
      b = source[i * 4 + 2];
    height[i] = (r + g + b) / 765;
    const glass = b > r + 7;
    gloss.data.set([0, glass ? 26 : 226, glass ? 150 : 0, 255], i * 4);
  }
  for (let y = 0; y < STRIP; y++)
    for (let x = 0; x < width; x++) {
      const at = (dx, dy) =>
        height[
          ((y + dy + STRIP) % STRIP) * width +
            Math.min(width - 1, Math.max(0, x + dx))
        ];
      const dx = at(1, 0) - at(-1, 0),
        dy = at(0, 1) - at(0, -1);
      relief.data.set(
        [128 - dx * 330, 128 + dy * 330, 255, 255],
        (y * width + x) * 4,
      );
    }
  function derived(pixels) {
    const sheet = document.createElement("canvas");
    sheet.width = width;
    sheet.height = STRIP;
    sheet.getContext("2d").putImageData(pixels, 0, 0);
    const texture = new T.CanvasTexture(sheet);
    texture.wrapT = T.RepeatWrapping;
    texture.anisotropy = anisotropy;
    return texture;
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.wrapT = T.RepeatWrapping;
  map.anisotropy = anisotropy;
  return { map, normalMap: derived(relief), surface: derived(gloss) };
}

const STYLES = {
  // The tuff ensemble has a two-storey arcade at street level.
  tuff: { ground: "arcade", upper: "upper", first: 9.2, floor: 4.0, bay: 5.2 },
  cream: { ground: "arcade", upper: "upper", first: 9.2, floor: 3.8, bay: 5.2 },
  modern: { ground: "modern", upper: "modern", first: 4, floor: 3.5, bay: 3.6 },
  city: { ground: "shop", upper: "upper", first: 4.3, floor: 3.3, bay: 3.4 },
};
const TONES = {
  tuff: [0xcaa391, 0xc49a88],
  cream: [0xe6d4b0],
  modern: [0xb9c7d0, 0xc9cdc8, 0xa9bac6],
  city: [0xd3bda8, 0xdcc9b2, 0xc4a995, 0xd6ad99, 0xcbbbad, 0xbfa590],
};

// Writes quads into growing arrays; every vertex carries a facade strip and tint.
function geometryWriter() {
  const position = [],
    normal = [],
    uv = [],
    color = [],
    seed = [],
    index = [];
  const tint = new T.Color();
  // One random value per wall quad, so windows can differ bay by bay.
  let bays = 0;
  const nextSeed = () => {
    bays++;
    return ((Math.imul(bays, 2654435761) >>> 0) % 10007) / 10007;
  };
  const span = (strip) => {
    const s = STRIPS.indexOf(strip);
    return [
      (s * STRIP + GUTTER) / (STRIP * STRIPS.length),
      ((s + 1) * STRIP - GUTTER) / (STRIP * STRIPS.length),
    ];
  };
  return {
    tone(hex, gain = 1) {
      tint.setHex(hex).multiplyScalar(gain);
    },
    // a and b are the bottom corners, seen left to right from outside.
    wall(ax, az, bx, bz, y0, y1, strip, v0, v1, nx, nz) {
      const base = position.length / 3,
        [u0, u1] = span(strip);
      position.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      const s = nextSeed();
      for (let k = 0; k < 4; k++) {
        seed.push(s);
        normal.push(nx, 0, nz);
        color.push(tint.r, tint.g, tint.b);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    },
    cap(ring, y, facing = 1) {
      const base = position.length / 3,
        u = (STRIPS.indexOf("plain") + 0.5) / STRIPS.length;
      for (const p of ring) {
        position.push(p.x, y, p.y);
        seed.push(0);
        normal.push(0, facing, 0);
        uv.push(u, 0.5);
        color.push(tint.r, tint.g, tint.b);
      }
      for (const [a, b, c] of T.ShapeUtils.triangulateShape(ring, [])) {
        const p = ring[a],
          q = ring[b],
          r = ring[c];
        // Face upward whatever order the triangulation returns.
        const up =
          ((q.y - p.y) * (r.x - p.x) - (q.x - p.x) * (r.y - p.y)) * facing > 0;
        index.push(base + a, base + (up ? b : c), base + (up ? c : b));
      }
    },
    // Any flat polygon, points as [x, y, z, ...]. hint says which way it faces.
    // With scale, the strip spans the face once across and repeats every
    // scale metres up it; without, the face takes plain stone.
    face(points, hint, strip = "plain", scale = 0) {
      const count = points.length / 3,
        base = position.length / 3;
      let nx = 0,
        ny = 0,
        nz = 0;
      for (let i = 0; i < count; i++) {
        const j = ((i + 1) % count) * 3,
          k = i * 3;
        nx += (points[k + 1] - points[j + 1]) * (points[k + 2] + points[j + 2]);
        ny += (points[k + 2] - points[j + 2]) * (points[k] + points[j]);
        nz += (points[k] - points[j]) * (points[k + 1] + points[j + 1]);
      }
      const flip = nx * hint[0] + ny * hint[1] + nz * hint[2] < 0 ? -1 : 1,
        length = Math.hypot(nx, ny, nz),
        nl = (length === 0 ? 1 : length) * flip;
      nx /= nl;
      ny /= nl;
      nz /= nl;
      // In-plane axes: e1 level, e2 up the face.
      let ex = nz,
        ez = -nx;
      const el = Math.hypot(ex, ez);
      if (el < 1e-4) {
        ex = 1;
        ez = 0;
      } else {
        ex /= el;
        ez /= el;
      }
      const fx = ny * ez,
        fy = nz * ex - nx * ez,
        fz = -ny * ex;
      const flat = [];
      let low = Infinity,
        high = -Infinity;
      for (let i = 0; i < count; i++) {
        const x = points[i * 3],
          y = points[i * 3 + 1],
          z = points[i * 3 + 2],
          a = x * ex + z * ez;
        flat.push(new T.Vector2(a, x * fx + y * fy + z * fz));
        low = Math.min(low, a);
        high = Math.max(high, a);
      }
      const [u0, u1] = span(strip);
      flat.forEach((p, i) => {
        position.push(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]);
        seed.push(0);
        normal.push(nx, ny, nz);
        color.push(tint.r, tint.g, tint.b);
        if (scale)
          uv.push(u0 + ((p.x - low) / Math.max(high - low, 1e-3)) * (u1 - u0), p.y / scale);
        else uv.push((u0 + u1) / 2, 0.5);
      });
      for (const [a, b, c] of T.ShapeUtils.triangulateShape(flat, [])) {
        const ax = points[a * 3],
          ay = points[a * 3 + 1],
          az = points[a * 3 + 2];
        const qx = points[b * 3] - ax,
          qy = points[b * 3 + 1] - ay,
          qz = points[b * 3 + 2] - az,
          rx = points[c * 3] - ax,
          ry = points[c * 3 + 1] - ay,
          rz = points[c * 3 + 2] - az;
        const out =
          (qy * rz - qz * ry) * nx +
            (qz * rx - qx * rz) * ny +
            (qx * ry - qy * rx) * nz >
          0;
        index.push(base + a, base + (out ? b : c), base + (out ? c : b));
      }
    },
    // A round shaft with smooth normals, wrapped once by the column strip.
    column(cx, cz, y0, y1, radius, sides = 8) {
      const [u0, u1] = span("column");
      for (let k = 0; k < sides; k++) {
        const base = position.length / 3,
          a0 = (k / sides) * Math.PI * 2,
          a1 = ((k + 1) / sides) * Math.PI * 2;
        const c0 = Math.cos(a0),
          s0 = Math.sin(a0),
          c1 = Math.cos(a1),
          s1 = Math.sin(a1);
        position.push(
          cx + radius * c1, y0, cz + radius * s1,
          cx + radius * c0, y0, cz + radius * s0,
          cx + radius * c0, y1, cz + radius * s0,
          cx + radius * c1, y1, cz + radius * s1,
        );
        normal.push(c1, 0, s1, c0, 0, s0, c0, 0, s0, c1, 0, s1);
        const ua = u0 + ((sides - k - 1) / sides) * (u1 - u0),
          ub = u0 + ((sides - k) / sides) * (u1 - u0);
        uv.push(ua, 0, ub, 0, ub, 1, ua, 1);
        for (let i = 0; i < 4; i++) {
          color.push(tint.r, tint.g, tint.b);
          seed.push(0);
        }
        index.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    },
    build() {
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(position, 3));
      g.setAttribute("normal", new T.Float32BufferAttribute(normal, 3));
      g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
      g.setAttribute("color", new T.Float32BufferAttribute(color, 3));
      g.setAttribute("seed", new T.Float32BufferAttribute(seed, 1));
      g.setIndex(index);
      return g;
    },
  };
}

// Loggias on the landmark fronts: the wall steps back behind a row of supports.
const PORCHES = {
  // History Museum and National Gallery, a colonnade toward the fountains.
  gallery: {
    target: [78, -65], minLength: 20, slack: 10,
    depth: 3.2, margin: 3, pitch: 5.2, storeys: 2, arches: true,
  },
  // Government House, tall arches toward the oval.
  government: {
    target: [-5.5, 7.3], minLength: 8, slack: 20,
    depth: 3.6, margin: 1.4, pitch: 5.4, storeys: 2, arches: true,
  },
};
// Pale grey sheet metal, as on the roofs round the square.
const ROOF_TONES = [0xb8bcbd, 0xa8adb0, 0xc3c5c2, 0x9ea4a7, 0xb2b1ab];

// Edges whose outside faces a point, the nearest and any within slack of it.
function facingEdges(b, [tx, tz], minLength, slack) {
  const found = [];
  for (let i = 0; i < b.n; i++) {
    const k = (i + 1) % b.n;
    const ax = b.p[i * 2],
      az = b.p[i * 2 + 1],
      bx = b.p[k * 2],
      bz = b.p[k * 2 + 1];
    const length = Math.hypot(bx - ax, bz - az);
    if (length < minLength) continue;
    const mx = (ax + bx) / 2 - tx,
      mz = (az + bz) / 2 - tz,
      distance = Math.hypot(mx, mz);
    const facing = -((bz - az) * mx - (bx - ax) * mz) / (length * distance);
    if (facing > 0.85) found.push({ i, distance });
  }
  const nearest = Math.min(...found.map((e) => e.distance));
  return new Set(
    found.filter((e) => e.distance < nearest + slack).map((e) => e.i),
  );
}

// Unit vector along the longest edge, and the outline's extent on it and across.
function mainAxis(ring) {
  let ux = 1,
    uz = 0,
    best = 0;
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length],
      length = Math.hypot(q.x - p.x, q.y - p.y);
    if (length > best) {
      best = length;
      ux = (q.x - p.x) / length;
      uz = (q.y - p.y) / length;
    }
  });
  const extent = () => {
    let s0 = Infinity,
      s1 = -Infinity,
      w0 = Infinity,
      w1 = -Infinity;
    for (const p of ring) {
      const s = p.x * ux + p.y * uz,
        w = -p.x * uz + p.y * ux;
      s0 = Math.min(s0, s);
      s1 = Math.max(s1, s);
      w0 = Math.min(w0, w);
      w1 = Math.max(w1, w);
    }
    return { ux, uz, s0, s1, w0, w1 };
  };
  let axis = extent();
  if (axis.s1 - axis.s0 < axis.w1 - axis.w0) {
    [ux, uz] = [-uz, ux];
    axis = extent();
  }
  return axis;
}

function buildingGeometry(b, source, order) {
  const style = STYLES[source.s],
    tones = TONES[source.s],
    tone = tones[order % tones.length];
  const out = geometryWriter();
  const top = b.h,
    eave = top - 0.7,
    stone = source.s !== "modern",
    grand = source.k === "gallery",
    storey = (eave - style.first) / Math.max(1, source.l - 1),
    // The ensemble round the square ends in a colonnaded top floor.
    loggia = (source.s === "tuff" || source.s === "cream") && source.l >= 4;
  const v2 = (x, z) => new T.Vector2(x, z);
  // The outline pushed outward, mitred at the corners, for ledges.
  function pushed(by) {
    const ring = [];
    for (let i = 0; i < b.n; i++) {
      const j = (i + b.n - 1) % b.n,
        k = (i + 1) % b.n;
      const x = b.p[i * 2],
        z = b.p[i * 2 + 1];
      let ax = x - b.p[j * 2],
        az = z - b.p[j * 2 + 1],
        bx = b.p[k * 2] - x,
        bz = b.p[k * 2 + 1] - z;
      const al = Math.hypot(ax, az) || 1,
        bl = Math.hypot(bx, bz) || 1;
      ax /= al;
      az /= al;
      bx /= bl;
      bz /= bl;
      let nx = az + bz,
        nz = -ax - bx;
      const nl = Math.hypot(nx, nz);
      if (nl < 1e-4) {
        nx = az;
        nz = -ax;
      } else {
        nx /= nl;
        nz /= nl;
      }
      const reach = by / Math.max(0.45, nx * az - nz * ax);
      ring.push(new T.Vector2(x + nx * reach, z + nz * reach));
    }
    return ring;
  }
  // Upright walls around a counter-clockwise ring, optionally capped.
  function prism(ring, y0, y1, strip = "plain", v1 = 1, capped = true) {
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length],
        length = Math.hypot(q.x - p.x, q.y - p.y);
      if (length < 0.01) return;
      out.wall(
        q.x, q.y, p.x, p.y, y0, y1, strip, 0, v1,
        (q.y - p.y) / length, -(q.x - p.x) / length,
      );
    });
    if (capped) out.cap(ring, y1);
  }
  // A box centred on (cx, cz), half sizes hu along (ux, uz) and hv across it.
  function box(cx, cz, ux, uz, hu, hv, y0, y1, capped = true) {
    const corner = (s, w) => v2(cx + ux * s - uz * w, cz + uz * s + ux * w);
    prism([corner(-hu, -hv), corner(hu, -hv), corner(hu, hv), corner(-hu, hv)], y0, y1, "plain", 1, capped);
  }
  // Upper floors of one edge between y0 and the eave, bay by bay.
  function upperWall(ax, az, bx, bz, nx, nz, y0, v0) {
    const length = Math.hypot(bx - ax, bz - az),
      bays = Math.max(1, Math.round(length / style.bay)),
      windowed = length > style.bay * 0.6;
    for (let bay = 0; bay < bays; bay++) {
      const sx = ax + ((bx - ax) * bay) / bays,
        sz = az + ((bz - az) * bay) / bays,
        ex = ax + ((bx - ax) * (bay + 1)) / bays,
        ez = az + ((bz - az) * (bay + 1)) / bays;
      if (loggia && windowed && eave - storey > y0 + 1) {
        out.wall(ex, ez, sx, sz, y0, eave - storey, style.upper, v0, source.l - 2, nx, nz);
        out.wall(ex, ez, sx, sz, eave - storey, eave, "loggia", 0, 1, nx, nz);
      } else
        out.wall(
          ex, ez, sx, sz, y0, eave,
          windowed ? style.upper : "plain", v0, source.l - 1, nx, nz,
        );
    }
  }
  // A loggia on one edge: piers at the ends, a recessed back wall with doors,
  // and columns under a beam or piers under arches on the wall line.
  function porch(ax, az, bx, bz, nx, nz, length, spec) {
    const dx = (bx - ax) / length,
      dz = (bz - az) / length;
    const at = (s, inset) => v2(ax + dx * s - nx * inset, az + dz * s - nz * inset);
    const s0 = spec.margin,
      s1 = length - spec.margin,
      run = s1 - s0,
      high = style.first + (spec.storeys - 1) * storey,
      deep = spec.depth;
    const S = at(s0, 0),
      E = at(s1, 0),
      Si = at(s0, deep),
      Ei = at(s1, deep);
    out.tone(tone);
    out.wall(S.x, S.y, ax, az, 0, high, "plain", 0, 2, nx, nz);
    out.wall(bx, bz, E.x, E.y, 0, high, "plain", 0, 2, nx, nz);
    upperWall(ax, az, bx, bz, nx, nz, high, spec.storeys - 1);
    // The back wall sits in shade, so tint it down a little.
    out.tone(tone, 0.88);
    const bays = Math.max(1, Math.round(run / style.bay));
    for (let k = 0; k < bays; k++) {
      const p = at(s0 + (run * k) / bays, deep),
        q = at(s0 + (run * (k + 1)) / bays, deep);
      out.wall(q.x, q.y, p.x, p.y, 0, style.first, style.ground, 0, 1, nx, nz);
      if (high > style.first)
        out.wall(q.x, q.y, p.x, p.y, style.first, high, style.upper, 0, spec.storeys - 1, nx, nz);
    }
    out.tone(tone, 0.8);
    out.wall(Si.x, Si.y, S.x, S.y, 0, high, "plain", 0, 2, dx, dz);
    out.wall(E.x, E.y, Ei.x, Ei.y, 0, high, "plain", 0, 2, -dx, -dz);
    out.cap([S, E, Ei, Si], high, -1);
    out.tone(tone, 1.05);
    const posts = Math.max(spec.arches ? 1 : 2, Math.round(run / spec.pitch));
    if (!spec.arches) {
      // Beam on the wall line, then a column between every pair of bays.
      const beam = 1.1,
        Sb = at(s0, beam),
        Eb = at(s1, beam);
      out.wall(E.x, E.y, S.x, S.y, high - beam, high, "plain", 0.1, 0.3, nx, nz);
      out.wall(Sb.x, Sb.y, Eb.x, Eb.y, high - beam, high, "plain", 0.1, 0.3, -nx, -nz);
      out.cap([S, E, Eb, Sb], high - beam, -1);
      const foot = 0.45,
        head = high - beam - 0.4;
      for (let k = 0; k <= posts; k++) {
        const c = at(s0 + 0.7 + ((run - 1.4) * k) / posts, 0.6);
        box(c.x, c.y, dx, dz, 0.62, 0.62, 0, foot);
        box(c.x, c.y, dx, dz, 0.64, 0.64, head, high - beam, false);
        out.cap(
          [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, w]) =>
            v2(c.x + (dx * s - dz * w) * 0.64, c.y + (dz * s + dx * w) * 0.64),
          ),
          head,
          -1,
        );
        out.column(c.x, c.y, foot, head, 0.42, 8);
      }
      // A step along the front.
      out.tone(tone, 0.95);
      const St = at(s0, -0.9),
        Et = at(s1, -0.9);
      out.wall(Et.x, Et.y, St.x, St.y, 0, 0.3, "plain", 0.1, 0.2, nx, nz);
      out.cap([St, Et, E, S], 0.3);
      return;
    }
    // Arcade: piers carry round arches, the spandrels fill up to the ceiling.
    const half = 0.6,
      thick = 0.9,
      segments = 8,
      step = (run - 2 * half) / posts,
      radius = step / 2 - half,
      spring = high - 0.7 - radius;
    const point = (s, y, inset) => {
      const p = at(s, inset);
      return [p.x, y, p.y];
    };
    for (let k = 0; k <= posts; k++) {
      const c = at(s0 + half + step * k, thick / 2);
      box(c.x, c.y, dx, dz, half, thick / 2, 0, spring, false);
    }
    for (let k = 0; k < posts; k++) {
      const centre = s0 + half + step * (k + 0.5),
        left = k === 0 ? s0 : s0 + half + step * k,
        right = k === posts - 1 ? s1 : s0 + half + step * (k + 1);
      const arc = [];
      for (let j = 0; j <= segments; j++) {
        const a = Math.PI - (j * Math.PI) / segments;
        arc.push([centre + radius * Math.cos(a), spring + radius * Math.sin(a), a]);
      }
      for (const [inset, side] of [[0, 1], [thick, -1]]) {
        const outline = [
          [left, spring], ...arc.map(([s, y]) => [s, y]), [right, spring],
          [right, high], [left, high],
        ];
        out.face(
          outline.flatMap(([s, y]) => point(s, y, inset)),
          [nx * side, 0, nz * side],
        );
      }
      for (let j = 0; j < segments; j++) {
        const [sa, ya] = arc[j],
          [sb, yb, a] = arc[j + 1],
          mid = a + Math.PI / segments / 2;
        out.face(
          [...point(sa, ya, 0), ...point(sb, yb, 0), ...point(sb, yb, thick), ...point(sa, ya, thick)],
          [-dx * Math.cos(mid), -Math.sin(mid), -dz * Math.cos(mid)],
        );
      }
    }
  }

  let porchEdges = new Set(),
    porchSpec = null;
  if (PORCHES[source.k]) {
    porchSpec = PORCHES[source.k];
    porchEdges = facingEdges(b, porchSpec.target, porchSpec.minLength, porchSpec.slack);
  }
  const rise = grand ? 0.8 : 0.3,
    roofY = top + rise,
    cornice = pushed(grand ? 1.3 : stone ? 0.65 : 0.25),
    frieze = pushed(0.35),
    course = pushed(0.22);
  // Rings are counter-clockwise in map axes, so outside is to the right of each edge.
  for (let i = 0; i < b.n; i++) {
    const k = (i + 1) % b.n;
    const ax = b.p[i * 2],
      az = b.p[i * 2 + 1],
      bx = b.p[k * 2],
      bz = b.p[k * 2 + 1];
    const dx = bx - ax,
      dz = bz - az,
      length = Math.hypot(dx, dz);
    if (length < 0.05) continue;
    const nx = dz / length,
      nz = -dx / length;
    const wallA = v2(ax, az),
      wallB = v2(bx, bz);
    const porchHere = porchEdges.has(i);
    if (porchHere) porch(ax, az, bx, bz, nx, nz, length, porchSpec);
    else {
      const bays = Math.max(1, Math.round(length / style.bay)),
        windowed = length > style.bay * 0.6;
      out.tone(tone);
      for (let bay = 0; bay < bays; bay++) {
        const sx = ax + (dx * bay) / bays,
          sz = az + (dz * bay) / bays,
          ex = ax + (dx * (bay + 1)) / bays,
          ez = az + (dz * (bay + 1)) / bays;
        out.wall(
          ex, ez, sx, sz, 0, style.first,
          windowed ? style.ground : "plain", 0, 1, nx, nz,
        );
      }
      if (source.l > 1) upperWall(ax, az, bx, bz, nx, nz, style.first, 0);
    }
    // Cornice: a soffit, a fascia and a flat top that meets the roof.
    out.tone(tone, 0.8);
    out.cap([wallA, wallB, cornice[k], cornice[i]], eave, -1);
    out.tone(tone, 1.1);
    out.wall(
      cornice[k].x, cornice[k].y, cornice[i].x, cornice[i].y,
      eave, roofY, "plain", 0.1, 0.3, nx, nz,
    );
    if (grand) {
      // A frieze band under the deep cornice.
      out.wall(
        frieze[k].x, frieze[k].y, frieze[i].x, frieze[i].y,
        eave - 1.5, eave, "plain", 0.1, 0.4, nx, nz,
      );
      out.tone(tone, 0.8);
      out.cap([wallA, wallB, frieze[k], frieze[i]], eave - 1.5, -1);
      out.tone(tone, 1.1);
    }
    if (stone && source.l > 1 && !porchHere) {
      // String course above the ground floor.
      out.wall(
        course[k].x, course[k].y, course[i].x, course[i].y,
        style.first - 0.2, style.first + 0.25, "plain", 0.1, 0.3, nx, nz,
      );
      out.cap([wallA, wallB, course[k], course[i]], style.first + 0.25);
    }
  }

  // Roofs: shallow hips on simple old blocks, parapets on the rest of the
  // old town, flat tops with plant rooms on modern blocks.
  const outline = Array.from({ length: b.n }, (_, i) => v2(b.p[i * 2], b.p[i * 2 + 1]));
  const axis = mainAxis(outline);
  let convex = true;
  for (let i = 0; i < b.n; i++) {
    const p = outline[i],
      q = outline[(i + 1) % b.n],
      r = outline[(i + 2) % b.n];
    if ((q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x) < -0.5) convex = false;
  }
  const boxy = b.area / ((axis.s1 - axis.s0) * (axis.w1 - axis.w0));
  const hipped =
    stone && !source.tower && !source.k && b.n <= 6 && convex && boxy > 0.85 && order % 5 !== 0;

  if (hipped) {
    const ext = mainAxis(cornice),
      { ux, uz } = ext,
      width = ext.w1 - ext.w0,
      along = (ext.s0 + ext.s1) / 2,
      across = (ext.w0 + ext.w1) / 2,
      half = Math.max(0, (ext.s1 - ext.s0 - width) / 2),
      peak = roofY + Math.min(4.5, 0.38 * (width / 2));
    const ridge = (s) => [ux * s - uz * across, peak, uz * s + ux * across];
    const ends = [ridge(along - half), ridge(along + half)];
    const endOf = (p) => (p.x * ux + p.y * uz < along ? 0 : 1);
    out.tone(ROOF_TONES[order % ROOF_TONES.length]);
    cornice.forEach((p, i) => {
      const q = cornice[(i + 1) % cornice.length],
        length = Math.hypot(q.x - p.x, q.y - p.y);
      if (length < 0.01) return;
      const hint = [(q.y - p.y) / length, 1, -(q.x - p.x) / length];
      const a = endOf(p),
        c = endOf(q);
      const points = [p.x, roofY, p.y, q.x, roofY, q.y, ...ends[c]];
      if (a !== c && half > 0) points.push(...ends[a]);
      out.face(points, hint, "roof", 1.4);
    });
  } else {
    out.tone(stone ? 0x9c9a95 : 0x878c90);
    out.cap(cornice, roofY);
  }
  if (stone && !hipped) {
    // Low parapet standing on the cornice.
    const outer = pushed(grand ? 1.1 : 0.45),
      inner = pushed(grand ? 0.65 : 0.12),
      wall = grand ? 1.4 : 0.8;
    out.tone(tone, 1.05);
    for (let i = 0; i < b.n; i++) {
      const k = (i + 1) % b.n,
        length = Math.hypot(outer[k].x - outer[i].x, outer[k].y - outer[i].y);
      if (length < 0.05) continue;
      const nx = (outer[k].y - outer[i].y) / length,
        nz = -(outer[k].x - outer[i].x) / length;
      out.wall(outer[k].x, outer[k].y, outer[i].x, outer[i].y, roofY, roofY + wall, "plain", 0.1, 0.3, nx, nz);
      out.wall(inner[i].x, inner[i].y, inner[k].x, inner[k].y, roofY, roofY + wall, "plain", 0.1, 0.3, -nx, -nz);
      out.cap([outer[i], outer[k], inner[k], inner[i]], roofY + wall);
    }
  }
  if (!stone) {
    // Plant rooms, kept inside the outline.
    const { ux, uz } = axis,
      size = Math.min(5, Math.max(1.6, Math.sqrt(b.area) * 0.12));
    const fits = (cx, cz, hu, hv) =>
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([s, w]) =>
        contains(b, cx + (ux * s * hu - uz * w * hv) * 1.3, cz + (uz * s * hu + ux * w * hv) * 1.3),
      );
    out.tone(0x9ea4a6);
    for (const [shift, scale, tall] of [[0, 1, 3], [2.4, 0.6, 2.2], [-2.3, 0.5, 1.6]]) {
      const hu = size * scale,
        hv = size * scale * 0.7,
        cx = b.x + ux * shift * size,
        cz = b.z + uz * shift * size;
      if (fits(cx, cz, hu, hv)) box(cx, cz, ux, uz, hu, hv, roofY, roofY + tall);
    }
  }

  if (grand) {
    // The History Museum and Gallery rise in a stepped central block above
    // the arcades, with a low hipped top.
    const { ux, uz } = axis,
      cx = (axis.s0 + axis.s1) / 2,
      cw = (axis.w0 + axis.w1) / 2,
      mx = ux * cx - uz * cw,
      mz = uz * cx + ux * cw,
      hu = (axis.s1 - axis.s0) * 0.2,
      hv = (axis.w1 - axis.w0) * 0.26;
    const ring = (grow) =>
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, w]) =>
        v2(mx + ux * s * (hu + grow) - uz * w * (hv + grow), mz + uz * s * (hu + grow) + ux * w * (hv + grow)),
      );
    const base = roofY + 1.4,
      upper = base + 8.4;
    out.tone(tone);
    prism(ring(0.9), roofY, base, "plain", 0.4);
    prism(ring(0), base, upper, "upper", 2, false);
    out.tone(tone, 0.8);
    out.cap(ring(0), upper, -1);
    out.tone(tone, 1.1);
    prism(ring(0.7), upper, upper + 0.9, "plain", 0.3);
    out.tone(ROOF_TONES[1]);
    const peak = upper + 0.9 + Math.min(3, hv * 0.35),
      top = ring(0.7);
    top.forEach((p, i) => {
      const q = top[(i + 1) % 4],
        length = Math.hypot(q.x - p.x, q.y - p.y);
      const hint = [(q.y - p.y) / length, 1, -(q.x - p.x) / length];
      out.face([p.x, upper + 0.9, p.y, q.x, upper + 0.9, q.y, mx + (q.x - mx) * 0.35, peak, mz + (q.y - mz) * 0.35, mx + (p.x - mx) * 0.35, peak, mz + (p.y - mz) * 0.35], hint, "roof", 1.4);
    });
    out.cap(ring(0.7).map((p) => v2(mx + (p.x - mx) * 0.35, mz + (p.y - mz) * 0.35)), peak);
  }

  if (source.tower) {
    // Government House clock tower, on the corner nearest the fountains.
    let cx = 0,
      cz = 0,
      best = Infinity;
    for (let i = 0; i < b.n; i++) {
      const d = Math.hypot(b.p[i * 2] - 60, b.p[i * 2 + 1] + 10);
      if (d < best) {
        best = d;
        cx = b.p[i * 2];
        cz = b.p[i * 2 + 1];
      }
    }
    // Step in from the corner so the shaft stands on the building.
    const inward = Math.hypot(b.x - cx, b.z - cz);
    cx += ((b.x - cx) / inward) * 7;
    cz += ((b.z - cz) / inward) * 7;
    const half = 4.2,
      dial = top + 7,
      crown = top + 15.5;
    const square = (h) =>
      [[-h, -h], [h, -h], [h, h], [-h, h]].map(([x, z]) => v2(cx + x, cz + z));
    out.tone(tone);
    prism(square(half), roofY, dial, "plain", 2, false);
    prism(square(half), dial, crown, "clock", 1, false);
    // An open belvedere crowns the tower: corner piers and paired columns
    // under a flat entablature, with the flagpole above, as on the real one.
    const ledge = square(half + 0.5),
      open = crown + 0.6,
      lintel = open + 5.2,
      slab = lintel + 1.1;
    out.tone(tone, 0.8);
    square(half).forEach((p, i) => {
      const q = square(half)[(i + 1) % 4];
      out.cap([p, q, ledge[(i + 1) % 4], ledge[i]], crown, -1);
    });
    out.tone(tone, 1.1);
    prism(ledge, crown, open, "plain", 0.3);
    // The floor inside the belvedere is in shade.
    out.tone(tone, 0.55);
    prism(square(half - 1.4), open, lintel, "plain", 1, false);
    out.tone(tone, 1.05);
    const span = 2 * half;
    for (let side = 0; side < 4; side++) {
      const corners = square(half - 0.2),
        p = corners[side],
        q = corners[(side + 1) % 4];
      for (let k = 0; k <= 4; k++) {
        const t = k / 4,
          px = p.x + (q.x - p.x) * t,
          pz = p.y + (q.y - p.y) * t;
        if (k === 0 || k === 4) box(px, pz, 1, 0, 0.5, 0.5, open, lintel, false);
        else out.column(px, pz, open, lintel, 0.26 * (span / 8.4), 8);
      }
    }
    prism(square(half + 0.1), lintel, slab, "plain", 0.3, false);
    out.tone(tone, 0.85);
    out.cap(square(half + 0.1), lintel, -1);
    out.tone(tone, 1.1);
    prism(square(half + 0.55), slab, slab + 0.45, "plain", 0.2);
    out.tone(0xd9d9d6);
    out.column(cx, cz, slab + 0.45, slab + 14, 0.12, 6);
    b.tower = { x: cx, z: cz, y: slab + 0.45, half };
  }
  return out.build();
}

function shape(points, y, uvScale = 0) {
  const ring = [];
  for (let i = 0; i < points.length; i += 2)
    ring.push(new T.Vector2(points[i], points[i + 1]));
  const out = geometryWriter();
  out.tone(0xffffff);
  out.cap(ring, y);
  const g = out.build();
  if (uvScale) {
    const uv = g.attributes.uv;
    for (let i = 0; i < ring.length; i++)
      uv.setXY(i, ring[i].x * uvScale, ring[i].y * uvScale);
  }
  g.deleteAttribute("color");
  return g;
}

function merge(geometries) {
  let vertices = 0,
    indices = 0;
  for (const g of geometries) {
    vertices += g.attributes.position.count;
    indices += g.index.count;
  }
  const position = new Float32Array(vertices * 3),
    normal = new Float32Array(vertices * 3),
    uv = new Float32Array(vertices * 2),
    index = new Uint32Array(indices);
  let v = 0,
    i = 0;
  for (const g of geometries) {
    position.set(g.attributes.position.array, v * 3);
    normal.set(g.attributes.normal.array, v * 3);
    uv.set(g.attributes.uv.array, v * 2);
    for (let k = 0; k < g.index.count; k++) index[i++] = g.index.getX(k) + v;
    v += g.attributes.position.count;
    g.dispose();
  }
  const out = new T.BufferGeometry();
  out.setAttribute("position", new T.BufferAttribute(position, 3));
  out.setAttribute("normal", new T.BufferAttribute(normal, 3));
  out.setAttribute("uv", new T.BufferAttribute(uv, 2));
  out.setIndex(new T.BufferAttribute(index, 1));
  return out;
}

// A flat ribbon along a street centre line, with a disc at every joint.
function ribbon(points, width, y) {
  const out = geometryWriter();
  out.tone(0xffffff);
  const half = width / 2;
  for (let i = 0; i + 3 < points.length; i += 2) {
    const ax = points[i],
      az = points[i + 1],
      bx = points[i + 2],
      bz = points[i + 3];
    const length = Math.hypot(bx - ax, bz - az);
    if (!length) continue;
    const ox = ((bz - az) / length) * half,
      oz = (-(bx - ax) / length) * half;
    out.cap(
      [
        new T.Vector2(ax + ox, az + oz),
        new T.Vector2(bx + ox, bz + oz),
        new T.Vector2(bx - ox, bz - oz),
        new T.Vector2(ax - ox, az - oz),
      ],
      y,
    );
  }
  for (let i = 0; i < points.length; i += 2)
    out.cap(
      Array.from({ length: 8 }, (_, k) => {
        const a = (k * Math.PI) / 4;
        return new T.Vector2(
          points[i] + half * Math.cos(a),
          points[i + 1] + half * Math.sin(a),
        );
      }),
      y,
    );
  const g = out.build();
  const uv = g.attributes.uv,
    position = g.attributes.position;
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, position.getX(i) / 7, position.getZ(i) / 7);
  g.deleteAttribute("color");
  return g;
}

// The stone oval in the middle of the square. It is pale granite with a
// basalt pattern laid like an Armenian rug: a dark border, then a lattice of
// lozenges with larger medallions down the middle, as seen from above.
const OVAL = { centre: [-5.5, 7.3], axis: [0.7, 0.71], halfWidth: 19, straight: 38 };

function ovalRug(anisotropy) {
  const { halfWidth: hw, straight } = OVAL,
    length = 2 * (straight + hw),
    scale = 18, // pixels per metre
    canvas = document.createElement("canvas");
  canvas.width = Math.ceil(length * scale);
  canvas.height = Math.ceil(2 * hw * scale);
  const c = canvas.getContext("2d"),
    W = canvas.width,
    H = canvas.height;
  // A stadium path inset by d metres, in canvas pixels.
  const stadium = (d) => {
    const r = (hw - d) * scale;
    c.beginPath();
    c.moveTo(hw * scale, d * scale);
    c.lineTo(W - hw * scale, d * scale);
    c.arc(W - hw * scale, H / 2, r, -Math.PI / 2, Math.PI / 2);
    c.lineTo(hw * scale, H - d * scale);
    c.arc(hw * scale, H / 2, r, Math.PI / 2, Math.PI * 1.5);
    c.closePath();
  };
  let seed = 913;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // Granite slabs, a metre and a half by one, each a slightly different
  // grey, with tight joints that only read up close.
  c.fillStyle = "#7f7b77";
  c.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += scale) {
    const offset = (y / scale) % 2 ? scale * 0.75 : 0;
    for (let x = -offset; x < W; x += scale * 1.5) {
      const g = 138 + Math.floor(random() * 14);
      c.fillStyle = `rgb(${g + 3},${g},${g - 4})`;
      c.fillRect(x + 0.5, y + 0.5, scale * 1.5 - 1, scale - 1);
    }
  }
  const basalt = "#55524f",
    tuff = "#a8806f",
    light = "#aaa498";
  // Border: basalt, a pale band, then a thin tuff line.
  c.lineJoin = "round";
  for (const [inset, width, colour] of [
    [0.9, 1.8, basalt],
    [3.1, 0.5, tuff],
    [4.2, 0.35, basalt],
  ]) {
    stadium(inset);
    c.lineWidth = width * scale;
    c.strokeStyle = colour;
    c.stroke();
  }
  c.save();
  stadium(4.6);
  c.clip();
  // Lattice of lozenges over the field.
  const cellX = 7.6 * scale,
    cellY = 5.4 * scale;
  c.strokeStyle = basalt;
  c.lineWidth = 0.55 * scale;
  for (let k = -12; k < 30; k++) {
    c.beginPath();
    c.moveTo(k * cellX, 0);
    c.lineTo(k * cellX + (H / cellY) * cellX, H);
    c.moveTo(k * cellX, H);
    c.lineTo(k * cellX + (H / cellY) * cellX, 0);
    c.stroke();
  }
  // Medallions down the long axis: a basalt lozenge, a tuff ring, a pale heart.
  const mid = H / 2;
  for (let along = -3; along <= 3; along++) {
    const x = W / 2 + along * 2 * cellX;
    for (const [grow, colour] of [
      [1.0, basalt],
      [0.78, tuff],
      [0.56, light],
      [0.3, basalt],
    ]) {
      c.fillStyle = colour;
      c.beginPath();
      c.moveTo(x, mid - cellY * grow * 1.4);
      c.lineTo(x + cellX * grow, mid);
      c.lineTo(x, mid + cellY * grow * 1.4);
      c.lineTo(x - cellX * grow, mid);
      c.closePath();
      c.fill();
    }
  }
  c.restore();
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

function plazaGeometry() {
  const { halfWidth, straight } = OVAL,
    axis = new T.Vector2(...OVAL.axis).normalize(),
    across = new T.Vector2(axis.y, -axis.x),
    centre = new T.Vector2(...OVAL.centre);
  const ring = [],
    local = [];
  for (let k = 0; k < 96; k++) {
    const a = ((k + 0.5) / 96) * Math.PI * 2,
      end = Math.cos(a) >= 0 ? 1 : -1,
      along = end * straight + halfWidth * Math.cos(a),
      side = halfWidth * Math.sin(a);
    local.push([along, side]);
    ring.push(
      new T.Vector2(
        centre.x + axis.x * along + across.x * side,
        centre.y + axis.y * along + across.y * side,
      ),
    );
  }
  const out = geometryWriter();
  out.tone(0xffffff);
  out.cap(ring, 0.07);
  const g = out.build(),
    length = straight + halfWidth;
  // Map the rug across the stadium: u along the axis, v across it.
  local.forEach(([along, side], i) =>
    g.attributes.uv.setXY(i, (along + length) / (2 * length), 1 - (side + halfWidth) / (2 * halfWidth)),
  );
  return g;
}

export function buildCity(scene, { asphalt, paving, anisotropy }) {
  // The city fades into haze just past the round, before the drawn edge.
  installRadialHaze(PLAY_RADIUS + 25, PLAY_RADIUS + 110);
  // Ground: paving everywhere, with the streets laid over it. It reaches well
  // past the haze so the district view never shows its edge.
  paving.repeat.set(1, 1);
  const disc = new T.CircleGeometry(900, 64);
  for (let i = 0; i < disc.attributes.uv.count; i++)
    disc.attributes.uv.setXY(
      i,
      disc.attributes.position.getX(i) / 5,
      disc.attributes.position.getY(i) / 5,
    );
  const ground = new T.Mesh(
    disc,
    new T.MeshStandardMaterial({ map: paving, roughness: 0.94 }),
  );
  // The paving photograph is dark and warm; lift it to sunlit grey granite.
  ground.material.color.setRGB(1.85, 2.05, 2.45);
  shadeGround(ground.material, 1, "paving");
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  asphalt.repeat.set(1, 1);
  const streets = new T.Mesh(
    merge(data.roads.map((road) => ribbon(road.p, road.w, 0.03))),
    new T.MeshStandardMaterial({ map: asphalt, color: 0x8f8d8c, roughness: 0.92 }),
  );
  shadeGround(streets.material, 0.8, "asphalt");
  streets.receiveShadow = true;
  scene.add(streets);

  if (data.green.length) {
    const lawns = new T.Mesh(
      merge(data.green.map((points) => shape(points, 0.06))),
      new T.MeshStandardMaterial({ color: 0x6f8a4e, roughness: 1 }),
    );
    shadeGround(lawns.material, 1.6, "lawn");
    lawns.receiveShadow = true;
    scene.add(lawns);
  }

  const plaza = new T.Mesh(
    plazaGeometry(),
    new T.MeshStandardMaterial({ map: ovalRug(anisotropy), roughness: 0.72 }),
  );
  shadeGround(plaza.material, 0.45, "plaza");
  plaza.receiveShadow = true;
  scene.add(plaza);

  // Fountain basins: a stone kerb around rippling water.
  const waves = document.createElement("canvas");
  waves.width = waves.height = 128;
  const ctx = waves.getContext("2d"),
    pixels = ctx.createImageData(128, 128);
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 128; x++) {
      const a = (x * Math.PI) / 64,
        b = (y * Math.PI) / 64;
      pixels.data.set(
        [
          128 + 37 * Math.sin(3 * a + 2 * b + Math.cos(3 * b)),
          128 + 46 * Math.cos(6 * b + a + Math.sin(2 * a)),
          244,
          255,
        ],
        (y * 128 + x) * 4,
      );
    }
  ctx.putImageData(pixels, 0, 0);
  const ripples = new T.CanvasTexture(waves);
  ripples.wrapS = ripples.wrapT = T.RepeatWrapping;
  const water = new T.Mesh(
    merge(data.water.map((points) => shape(points, 0.42, 0.12))),
    new T.MeshStandardMaterial({
      color: 0x4d999b,
      roughness: 0.12,
      metalness: 0.34,
      normalMap: ripples,
      normalScale: new T.Vector2(0.46, 0.46),
    }),
  );
  scene.add(water);
  const kerb = geometryWriter();
  kerb.tone(0xe2d3bd);
  const basins = data.water.map((points) => prepare(points));
  for (const basin of basins)
    for (let i = 0; i < basin.n; i++) {
      const j = (i + 1) % basin.n;
      const ax = basin.p[i * 2],
        az = basin.p[i * 2 + 1],
        bx = basin.p[j * 2],
        bz = basin.p[j * 2 + 1];
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 0.01) continue;
      const nx = (bz - az) / length,
        nz = -(bx - ax) / length;
      // Rings are counter-clockwise: the outer face, then the face inside the basin.
      kerb.wall(bx, bz, ax, az, 0, 0.55, "plain", 0.1, 0.3, nx, nz);
      kerb.wall(ax, az, bx, bz, 0, 0.55, "plain", 0.1, 0.3, -nx, -nz);
    }
  const atlas = facadeAtlas(anisotropy);
  const walls = new T.MeshStandardMaterial({
    map: atlas.map,
    normalMap: atlas.normalMap,
    roughnessMap: atlas.surface,
    metalnessMap: atlas.surface,
    metalness: 1,
    vertexColors: true,
  });
  shadeCity(walls);
  scene.add(new T.Mesh(kerb.build(), walls));

  // The singing fountains: a grid of jets in the largest basin that rise and
  // fall in waves. Each jet is two crossed quads with a soft spray texture.
  const main = basins.reduce((a, b) => (b.area > a.area ? b : a));
  const jets = [];
  for (let x = main.minX + 1.5; x < main.maxX; x += 3.4)
    for (let z = main.minZ + 1.5; z < main.maxZ; z += 3.4) {
      let inside = true;
      for (const [ox, oz] of [[0, 0], [1.6, 0], [-1.6, 0], [0, 1.6], [0, -1.6]])
        inside &&= contains(main, x + ox, z + oz);
      if (inside && jets.length < 96) jets.push([x, z]);
    }
  const mist = document.createElement("canvas");
  mist.width = 64;
  mist.height = 128;
  const paint = mist.getContext("2d");
  const fade = paint.createLinearGradient(0, 0, 0, 128);
  fade.addColorStop(0, "rgba(255,255,255,0)");
  fade.addColorStop(0.25, "rgba(240,250,255,0.55)");
  fade.addColorStop(1, "rgba(225,242,248,0.9)");
  paint.fillStyle = fade;
  paint.beginPath();
  paint.moveTo(10, 128);
  paint.quadraticCurveTo(22, 40, 32, 0);
  paint.quadraticCurveTo(42, 40, 54, 128);
  paint.fill();
  paint.fillStyle = "rgba(255,255,255,0.8)";
  for (let k = 0; k < 14; k++)
    paint.fillRect(24 + ((k * 5) % 17), 14 + k * 8, 1.5, 10);
  const sprayMap = new T.CanvasTexture(mist);
  sprayMap.colorSpace = T.SRGBColorSpace;
  const quad = new T.PlaneGeometry(2, 1);
  quad.translate(0, 0.5, 0);
  const crossed = mergeQuads([quad, quad.clone().rotateY(Math.PI / 2)]);
  const spray = new T.InstancedMesh(
    crossed,
    new T.MeshBasicMaterial({
      map: sprayMap,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
    }),
    jets.length,
  );
  spray.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const placed = new T.Object3D();
  function pulse(time) {
    jets.forEach(([x, z], i) => {
      // Waves roll across the basin from the gallery side.
      const wave = Math.sin(time * 1.6 - (x + z) * 0.09);
      placed.position.set(x, 0.4, z);
      placed.rotation.y = i * 0.7;
      placed.scale.set(1, 2.4 + 4.6 * (0.5 + 0.5 * wave), 1);
      placed.updateMatrix();
      spray.setMatrixAt(i, placed.matrix);
    });
    spray.instanceMatrix.needsUpdate = true;
  }
  pulse(0);
  spray.computeBoundingSphere();
  scene.add(spray);

  // Buildings: one batched mesh, so the whole city is a single draw.
  const records = data.buildings.map((source) => {
    const style = STYLES[source.s];
    return prepare(source.p, {
      h: source.h ?? style.first + (source.l - 1) * style.floor + 0.8,
      name: source.n,
      destroyed: false,
      cut: 0,
    });
  });
  const geometries = records.map((b, i) => {
    const g = buildingGeometry(b, data.buildings[i], i);
    // Roofs and the spire rise above the wall top; the camera needs the peak.
    g.computeBoundingBox();
    // The clock tower has its own sight test, so keep it out of the roof.
    b.top = b.tower ? b.h + 3 : g.boundingBox.max.y;
    return g;
  });
  const batch = new T.BatchedMesh(
    geometries.length,
    geometries.reduce((sum, g) => sum + g.attributes.position.count, 0),
    geometries.reduce((sum, g) => sum + g.index.count, 0),
    walls,
  );
  batch.castShadow = batch.receiveShadow = true;
  batch.sortObjects = false;
  const identity = new T.Matrix4(),
    squash = new T.Matrix4();
  records.forEach((b, i) => {
    b.instance = batch.addInstance(batch.addGeometry(geometries[i]));
    batch.setMatrixAt(b.instance, identity);
    geometries[i].dispose();
  });
  scene.add(batch);

  // A building is a target only if the dinosaur can stand beside it inside
  // the circle; the others along the edge are plain obstacles.
  const closestToCentre = (b) => {
    let best = Infinity;
    for (let i = 0; i < b.n; i++) {
      const k = (i + 1) % b.n;
      best = Math.min(
        best,
        Math.hypot(b.p[i * 2], b.p[i * 2 + 1]),
        Math.hypot(
          (b.p[i * 2] + b.p[k * 2]) / 2,
          (b.p[i * 2 + 1] + b.p[k * 2 + 1]) / 2,
        ),
      );
    }
    return best;
  };
  const playable = records.filter((b) => closestToCentre(b) < PLAY_RADIUS - 8),
    edge = records.filter(
      (b) => !playable.includes(b) && closestToCentre(b) < PLAY_RADIUS + 4,
    );

  // A pale ring on the ground marks the edge of the round.
  const boundary = new T.Mesh(
    new T.RingGeometry(PLAY_RADIUS - 0.5, PLAY_RADIUS + 0.5, 96),
    new T.MeshBasicMaterial({ color: 0xf0e2b0, transparent: true, opacity: 0.55 }),
  );
  boundary.rotation.x = -Math.PI / 2;
  boundary.position.y = 0.09;
  scene.add(boundary);

  return {
    buildings: playable,
    all: records,
    // Things that block movement but cannot be destroyed.
    fixed: [...basins, ...edge],
    trees: data.trees,
    // Sink a building toward the ground (cut 0..1) or remove it once destroyed.
    present(b) {
      const visible = !b.destroyed;
      if (b.shown === visible && b.drawnCut === b.cut) return;
      b.shown = visible;
      b.drawnCut = b.cut;
      batch.setVisibleAt(b.instance, visible);
      const eased = b.cut * b.cut * (3 - 2 * b.cut);
      batch.setMatrixAt(
        b.instance,
        squash.makeScale(1, 1 - 0.985 * eased, 1),
      );
    },
    flow(time) {
      ripples.offset.set(time * 0.012, time * 0.018);
      pulse(time);
    },
  };
}


function mergeQuads(parts) {
  const position = [],
    uv = [],
    normal = [],
    index = [];
  for (const g of parts) {
    const base = position.length / 3;
    position.push(...g.attributes.position.array);
    uv.push(...g.attributes.uv.array);
    normal.push(...g.attributes.normal.array);
    for (let i = 0; i < g.index.count; i++) index.push(g.index.getX(i) + base);
  }
  const out = new T.BufferGeometry();
  out.setAttribute("position", new T.Float32BufferAttribute(position, 3));
  out.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  out.setAttribute("normal", new T.Float32BufferAttribute(normal, 3));
  out.setIndex(index);
  return out;
}
