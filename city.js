import * as T from "three";
import data from "./map-data.json";
import { prepare, contains } from "./footprint.js";

// The round is played inside this circle; the fog closes just beyond it.
export const PLAY_RADIUS = 165;

const STRIP = 256,
  STRIPS = ["upper", "arcade", "shop", "modern", "plain", "clock"],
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
  function stone(x, courses) {
    c.fillStyle = "#ece6dc";
    c.fillRect(x, 0, STRIP, STRIP);
    const rise = STRIP / courses;
    for (let row = 0; row < courses; row++)
      for (let col = -1; col < 4; col++) {
        const shade = 214 + Math.floor(random() * 30);
        c.fillStyle = `rgb(${shade},${shade - 4},${shade - 10})`;
        c.fillRect(
          Math.max(x, x + (col + (row % 2) * 0.5) * 64 + 1),
          row * rise + 1,
          62,
          rise - 2,
        );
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

  x = at("arcade");
  stone(x, 8);
  c.fillStyle = "#f6f0e6";
  c.beginPath();
  c.moveTo(x + 34, 256);
  c.lineTo(x + 34, 122);
  c.arc(x + 128, 122, 94, Math.PI, 0);
  c.lineTo(x + 222, 256);
  c.fill();
  c.save();
  c.beginPath();
  c.moveTo(x + 54, 256);
  c.lineTo(x + 54, 122);
  c.arc(x + 128, 122, 74, Math.PI, 0);
  c.lineTo(x + 202, 256);
  c.clip();
  glass(x + 54, 40, 148, 216);
  c.fillStyle = "#1c242b";
  c.fillRect(x + 54, 122, 148, 5);
  c.fillRect(x + 126, 122, 5, 134);
  c.restore();
  c.strokeStyle = "#cfc6b8";
  c.lineWidth = 2;
  for (let k = 0; k <= 8; k++) {
    const a = Math.PI + (k * Math.PI) / 8;
    c.beginPath();
    c.moveTo(x + 128 + 74 * Math.cos(a), 122 + 74 * Math.sin(a));
    c.lineTo(x + 128 + 94 * Math.cos(a), 122 + 94 * Math.sin(a));
    c.stroke();
  }
  c.fillStyle = "#f4eee4";
  c.fillRect(x, 0, STRIP, 12);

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
  tuff: { ground: "arcade", upper: "upper", first: 6.2, floor: 4.1, bay: 4.4 },
  cream: { ground: "arcade", upper: "upper", first: 6.2, floor: 3.6, bay: 4.4 },
  modern: { ground: "modern", upper: "modern", first: 4, floor: 3.5, bay: 3.6 },
  city: { ground: "shop", upper: "upper", first: 4.3, floor: 3.3, bay: 3.4 },
};
const TONES = {
  tuff: [0xdba48e],
  cream: [0xeadfc8],
  modern: [0xb9c7d0, 0xc9cdc8, 0xa9bac6],
  city: [0xd3bda8, 0xdcc9b2, 0xc4a995, 0xd6ad99, 0xcbbbad, 0xbfa590],
};

// Writes quads into growing arrays; every vertex carries a facade strip and tint.
function geometryWriter() {
  const position = [],
    normal = [],
    uv = [],
    color = [],
    index = [];
  const tint = new T.Color();
  return {
    tone(hex, gain = 1) {
      tint.setHex(hex).multiplyScalar(gain);
    },
    // a and b are the bottom corners, seen left to right from outside.
    wall(ax, az, bx, bz, y0, y1, strip, v0, v1, nx, nz) {
      const base = position.length / 3,
        s = STRIPS.indexOf(strip),
        u0 = (s * STRIP + GUTTER) / (STRIP * STRIPS.length),
        u1 = ((s + 1) * STRIP - GUTTER) / (STRIP * STRIPS.length);
      position.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      for (let k = 0; k < 4; k++) {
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
    build() {
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(position, 3));
      g.setAttribute("normal", new T.Float32BufferAttribute(normal, 3));
      g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
      g.setAttribute("color", new T.Float32BufferAttribute(color, 3));
      g.setIndex(index);
      return g;
    },
  };
}

function buildingGeometry(b, source, order) {
  const style = STYLES[source.s],
    tones = TONES[source.s],
    tone = tones[order % tones.length];
  const out = geometryWriter();
  const top = b.h,
    eave = top - 0.7,
    stone = source.s !== "modern";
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
  const cornice = pushed(stone ? 0.65 : 0.25),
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
    const bays = Math.max(1, Math.round(length / style.bay)),
      windowed = length > style.bay * 0.6;
    for (let bay = 0; bay < bays; bay++) {
      const sx = ax + (dx * bay) / bays,
        sz = az + (dz * bay) / bays,
        ex = ax + (dx * (bay + 1)) / bays,
        ez = az + (dz * (bay + 1)) / bays;
      out.tone(tone);
      out.wall(
        ex, ez, sx, sz, 0, style.first,
        windowed ? style.ground : "plain", 0, 1, nx, nz,
      );
      if (source.l > 1)
        out.wall(
          ex, ez, sx, sz, style.first, eave,
          windowed ? style.upper : "plain", 0, source.l - 1, nx, nz,
        );
    }
    const wallA = new T.Vector2(ax, az),
      wallB = new T.Vector2(bx, bz);
    // Cornice: a soffit, a fascia and a flat top that meets the roof.
    out.tone(tone, 0.8);
    out.cap([wallA, wallB, cornice[k], cornice[i]], eave, -1);
    out.tone(tone, 1.1);
    out.wall(
      cornice[k].x, cornice[k].y, cornice[i].x, cornice[i].y,
      eave, top + 0.3, "plain", 0.1, 0.3, nx, nz,
    );
    if (stone && source.l > 1) {
      // String course above the ground floor.
      out.wall(
        course[k].x, course[k].y, course[i].x, course[i].y,
        style.first - 0.2, style.first + 0.25, "plain", 0.1, 0.3, nx, nz,
      );
      out.cap([wallA, wallB, course[k], course[i]], style.first + 0.25);
    }
  }
  out.tone(stone ? 0x8a7f76 : 0x777c80);
  out.cap(cornice, top + 0.3);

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
      dial = top + 9,
      crown = top + 18;
    const corners = [
      [-half, -half],
      [half, -half],
      [half, half],
      [-half, half],
    ];
    for (let k = 0; k < 4; k++) {
      const [x0, z0] = corners[k],
        [x1, z1] = corners[(k + 1) % 4];
      const nx = (z1 - z0) / (2 * half),
        nz = -(x1 - x0) / (2 * half);
      out.tone(tone);
      out.wall(cx + x1, cz + z1, cx + x0, cz + z0, top, dial, "plain", 0, 2, nx, nz);
      out.wall(cx + x1, cz + z1, cx + x0, cz + z0, dial, crown, "clock", 0, 1, nx, nz);
    }
    out.tone(0x7d776d);
    out.cap(
      corners.map(([x, z]) => new T.Vector2(cx + x, cz + z)),
      crown,
    );
    b.tower = { x: cx, z: cz, y: crown, half };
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

// The paved oval in the middle of the square: bands of coloured stone, inlaid
// as geometry so the edges stay sharp under the camera.
function plazaGeometry() {
  const axis = new T.Vector2(0.7, 0.71).normalize(),
    across = new T.Vector2(axis.y, -axis.x),
    centre = new T.Vector2(-5.5, 7.3),
    halfWidth = 19,
    straight = 38;
  const place = (along, side) =>
    new T.Vector2(
      centre.x + axis.x * along + across.x * side,
      centre.y + axis.y * along + across.y * side,
    );
  const stadium = (inset) =>
    Array.from({ length: 56 }, (_, k) => {
      const a = ((k + 0.5) / 56) * Math.PI * 2,
        end = Math.cos(a) >= 0 ? 1 : -1,
        r = halfWidth - inset;
      return place(end * straight + r * Math.cos(a), r * Math.sin(a));
    });
  const out = geometryWriter();
  const bands = [
    [0, 0xb9ada0],
    [1.2, 0x8c5148],
    [2.4, 0xe2d2b6],
    [5.2, 0xa8685b],
    [6.4, 0xd8c4a2],
    [9.6, 0x7f4f48],
    [10.6, 0xe6d8bf],
  ];
  bands.forEach(([inset, color], i) => {
    const outer = stadium(inset);
    out.tone(color);
    if (i === bands.length - 1) return out.cap(outer, 0.07);
    const inner = stadium(bands[i + 1][0]);
    for (let k = 0; k < outer.length; k++) {
      const n = (k + 1) % outer.length;
      out.cap([outer[k], outer[n], inner[n], inner[k]], 0.07);
    }
  });
  // Medallions along the middle, like the knots of a carpet.
  for (let m = -3; m <= 3; m++)
    for (const [radius, color, lift, sides] of [
      [6.2, 0x8c5148, 0.075, 8],
      [5.1, 0xd8c4a2, 0.08, 8],
      [3.4, 0xa8685b, 0.085, 4],
      [1.5, 0xefe3cb, 0.09, 12],
    ]) {
      out.tone(color);
      out.cap(
        Array.from({ length: sides }, (_, k) => {
          const a = (k / sides) * Math.PI * 2;
          return place(m * 13 + radius * Math.cos(a), radius * Math.sin(a));
        }),
        lift,
      );
    }
  const g = out.build();
  for (let i = 0; i < g.attributes.uv.count; i++)
    g.attributes.uv.setXY(
      i,
      g.attributes.position.getX(i) / 5,
      g.attributes.position.getZ(i) / 5,
    );
  return g;
}

export function buildCity(scene, { asphalt, paving, anisotropy }) {
  // Ground: paving everywhere, with the streets laid over it.
  paving.repeat.set(1, 1);
  const disc = new T.CircleGeometry(300, 48);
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
  // The paving photograph is dark; lift it to sunlit granite.
  ground.material.color.setRGB(3.3, 3.3, 3.4);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  asphalt.repeat.set(1, 1);
  const streets = new T.Mesh(
    merge(data.roads.map((road) => ribbon(road.p, road.w, 0.03))),
    new T.MeshStandardMaterial({ map: asphalt, color: 0x8f8d8c, roughness: 0.92 }),
  );
  streets.receiveShadow = true;
  scene.add(streets);

  if (data.green.length) {
    const lawns = new T.Mesh(
      merge(data.green.map((points) => shape(points, 0.06))),
      new T.MeshStandardMaterial({ color: 0x6f8a4e, roughness: 1 }),
    );
    lawns.receiveShadow = true;
    scene.add(lawns);
  }

  const plaza = new T.Mesh(
    plazaGeometry(),
    new T.MeshStandardMaterial({
      map: paving,
      vertexColors: true,
      roughness: 0.8,
    }),
  );
  plaza.material.color.setRGB(3.6, 3.5, 3.4);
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
      const length = Math.hypot(bx - ax, bz - az) || 1;
      kerb.wall(ax, az, bx, bz, 0, 0.55, "plain", 0.1, 0.3, (bz - az) / length, -(bx - ax) / length);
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
  const kerbMaterial = walls.clone();
  kerbMaterial.side = T.DoubleSide;
  scene.add(new T.Mesh(kerb.build(), kerbMaterial));

  // The singing fountains: rows of jets in the largest basin.
  const main = basins.reduce((a, b) => (b.area > a.area ? b : a));
  const jetShape = new T.ConeGeometry(0.22, 1, 5, 1, true);
  jetShape.translate(0, 0.5, 0);
  const jets = [];
  let seed = 977;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let tries = 0; jets.length < 70 && tries < 4000; tries++) {
    const x = main.minX + random() * (main.maxX - main.minX),
      z = main.minZ + random() * (main.maxZ - main.minZ);
    // Keep jets off the kerb.
    let inside = true;
    for (const [ox, oz] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]])
      inside &&= contains(main, x + ox, z + oz);
    if (inside) jets.push([x, z, 3 + random() * 7]);
  }
  const spray = new T.InstancedMesh(
    jetShape,
    new T.MeshStandardMaterial({
      color: 0xe4f7f5,
      transparent: true,
      opacity: 0.62,
      roughness: 0.2,
      depthWrite: false,
    }),
    jets.length,
  );
  const placed = new T.Object3D();
  jets.forEach(([x, z, height], i) => {
    placed.position.set(x, 0.4, z);
    placed.scale.set(1, height, 1);
    placed.updateMatrix();
    spray.setMatrixAt(i, placed.matrix);
  });
  scene.add(spray);

  // Buildings: one batched mesh, so the whole city is a single draw.
  const records = data.buildings.map((source) => {
    const style = STYLES[source.s];
    return prepare(source.p, {
      h: style.first + (source.l - 1) * style.floor + 0.8,
      name: source.n,
      destroyed: false,
      cut: 0,
    });
  });
  const geometries = records.map((b, i) =>
    buildingGeometry(b, data.buildings[i], i),
  );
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
    },
  };
}

