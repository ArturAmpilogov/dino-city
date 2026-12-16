// DC33 FESTIVE: London's Christmas pop-up (?map=london only).
//
// An original seasonal market in the South Bank manner: a tall decorated fir
// with a star, timber chalets with lit counters, strings of warm bulbs on
// ornate black posts, wreaths, garlands, a warm glow on the wet paving, and
// cycle-hire docks. The main market fills the paved forecourt north of the
// spawn (x 0..40, z -37..-8), so it stands behind the dinosaur in the
// opening view. Smaller markets line the Queen's Walk by Jubilee Gardens, the
// paving by the east bank's brick block and the Westminster forecourt off
// Whitehall. Nothing touches the Cenotaph, the roads, the traffic route or
// the roller spots.
//
// Cost: each market is one merged lit mesh (timber, fir, iron, bikes), one
// merged light mesh (bulbs, baubles, star, counters; they twinkle in the
// vertex shader) and one additive glow mesh: three draws per market, culled
// per market. Phones get fewer bulbs and baubles and coarser segments.

import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { prepare } from "./footprint.js";

// Footprints of the chalets and firs (x, z, half width, half depth, yaw), so
// pedestrians (london-life.js) and trees can keep out of them.
export const FESTIVE_SPOTS = [];

const lin = (hex) => {
  const c = new T.Color(hex);
  return [c.r, c.g, c.b];
};
const COL = {
  timber: lin(0x5a3d26),
  timberDark: lin(0x3a271a),
  timberLight: lin(0x9a7650),
  roof: lin(0x2c3a2f),
  roofEdge: lin(0x1d241f),
  sign: lin(0xe9dfc8),
  signRed: lin(0x9c1c1c),
  iron: lin(0x161c19),
  ironGold: lin(0xb08a3a),
  needleDark: lin(0x10301c),
  needle: lin(0x1f4a2a),
  needleTip: lin(0x3d6e3d),
  trunk: lin(0x3b2a1c),
  ribbon: lin(0xa01818),
  gold: lin(0xc79a3a),
  wreath: lin(0x1c4426),
  dock: lin(0x5d666b),
  dockCap: lin(0x2b3136),
  bike: lin(0xb3161b),
  tyre: lin(0x141414),
  spokes: lin(0x8a8f94),
  goods: [lin(0xa0281f), lin(0x2d5a34), lin(0xe0cfa8), lin(0xc49234), lin(0x6b3a5c), lin(0x2f4f7a)],
};
// Light colours above 1 so the bloom (threshold 1.35) picks out the bulbs.
const LIGHT = {
  bulb: [3.2, 2.15, 0.85],
  bulbCool: [2.9, 2.5, 1.6],
  star: [4.2, 3.2, 1.2],
  red: [1.05, 0.06, 0.05],
  gold: [1.55, 1.05, 0.3],
  counter: [2.2, 1.45, 0.62],
  inside: [1.35, 0.86, 0.38],
  lantern: [3.0, 2.2, 1.1],
};

/**
 * Builds the London markets under `root`. Returns
 *   { update(dt), footprints, groups }.
 */
export function buildFestive(root, mobile) {
  let seed = 33;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const uTime = { value: 0 };
  const seg = (desk, phone) => (mobile ? phone : desk);

  // DC38: every vertex carries `kid`: stall index + 1 for a chalet's parts,
  // -(index + 1) for its debris, 0 for the rest. uSmash holds one flag per
  // stall (packed in vec4s); the vertex shader collapses a smashed stall and
  // shows its debris instead, so smashing costs no draw call.
  const MAX_KIOSKS = 48;
  const smash = { value: Array.from({ length: MAX_KIOSKS / 4 }, () => new T.Vector4()) };
  // DC46 FIRS: the big firs take flag slots from the top down, so the
  // chalets keep their "fNN" ids and slots.
  let curKid = 0,
    kiosks = 0,
    firSlots = 0;
  const withSmash = (s) => {
    s.uniforms.uSmash = smash;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\nattribute float kid;\nuniform vec4 uSmash[${MAX_KIOSKS / 4}];`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        if (abs(kid) > 0.5) {
          int ki = int(abs(kid) - 0.5);
          bool smashed = uSmash[ki / 4][ki - (ki / 4) * 4] > 0.5;
          if (smashed == (kid > 0.0)) transformed = vec3(0.0, -500.0, 0.0);
        }`,
      );
  };
  // Materials shared by every market.
  const lit = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.05 });
  lit.name = "festive-lit";
  lit.onBeforeCompile = withSmash;
  lit.customProgramCacheKey = () => "festive-lit-dc38";
  const lights = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: true });
  lights.name = "festive-lights";
  lights.onBeforeCompile = (s) => {
    withSmash(s);
    s.uniforms.uTime = uTime;
    s.vertexShader = s.vertexShader
      .replace("attribute float kid;", "attribute float kid;\nattribute float tw;\nuniform float uTime;")
      .replace(
        "#include <color_vertex>",
        `#include <color_vertex>
        if (tw >= 0.0) {
          float k = 0.62 + 0.38 * sin(uTime * (1.3 + fract(tw * 7.0) * 1.6) + tw * 6.2832);
          vColor.rgb *= k;
        }`,
      );
  };
  lights.customProgramCacheKey = () => "festive-lights-dc38";
  const glowTex = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, "rgba(255,255,255,1)");
    r.addColorStop(0.35, "rgba(255,255,255,0.55)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    return t;
  })();
  const glowMat = new T.MeshBasicMaterial({
    map: glowTex,
    vertexColors: true,
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  glowMat.name = "festive-glow";
  glowMat.onBeforeCompile = withSmash;
  glowMat.customProgramCacheKey = () => "festive-glow-dc38";

  const footprints = [];
  const groups = [];

  // One market's parts.
  function market(name) {
    const solid = [],
      shine = [],
      glow = [];
    // Geometry with its colour (and twinkle phase for lights), indexed.
    const prep = (g, col, tw) => {
      g.deleteAttribute("uv");
      if (g.attributes.uv1) g.deleteAttribute("uv1");
      if (!g.index) {
        const n = g.attributes.position.count,
          idx = new (n > 65535 ? Uint32Array : Uint16Array)(n);
        for (let i = 0; i < n; i++) idx[i] = i;
        g.setIndex(new T.BufferAttribute(idx, 1));
      }
      const n = g.attributes.position.count,
        c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.set(col, i * 3);
      g.setAttribute("color", new T.BufferAttribute(c, 3));
      if (tw !== undefined) g.setAttribute("tw", new T.BufferAttribute(new Float32Array(n).fill(tw), 1));
      g.setAttribute("kid", new T.BufferAttribute(new Float32Array(n).fill(curKid), 1));
      return g;
    };
    const put = (list, g, col, m, tw) => {
      g.applyMatrix4(m);
      list.push(prep(g, col, tw));
    };
    const M = (x, y, z, ry = 0, rx = 0, rz = 0) =>
      new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz, "YXZ")), new T.Vector3(1, 1, 1));
    return {
      solid,
      shine,
      glow,
      M,
      box: (m, w, h, d, col) => put(solid, new T.BoxGeometry(w, h, d), col, m),
      cyl: (m, r0, r1, h, n, col, open = false) => put(solid, new T.CylinderGeometry(r0, r1, h, n, 1, open), col, m),
      geo: (m, g, col) => put(solid, g, col, m),
      light: (m, g, col, tw = -1) => put(shine, g, col, m, tw),
      // A warm pool of light on the paving: an ellipse rx by rz.
      pool: (x, z, rx, rz, k = 1, y = 0.06) => {
        const g = new T.PlaneGeometry(rx * 2, rz * 2);
        g.rotateX(-Math.PI / 2);
        g.translate(x, y, z);
        const c = new Float32Array(12);
        for (let i = 0; i < 4; i++) c.set([0.62 * k, 0.4 * k, 0.17 * k], i * 3);
        g.setAttribute("color", new T.BufferAttribute(c, 3));
        g.setAttribute("kid", new T.BufferAttribute(new Float32Array(4).fill(curKid), 1));
        glow.push(g);
      },
      finish() {
        const grp = new T.Group();
        grp.name = name;
        // Parts pushed without prep (the fir tiers) stand outside any stall.
        for (const g of [...solid, ...shine, ...glow])
          if (!g.attributes.kid) g.setAttribute("kid", new T.BufferAttribute(new Float32Array(g.attributes.position.count), 1));
        if (solid.length) {
          const m = new T.Mesh(mergeGeometries(solid), lit);
          m.name = name + "-lit";
          m.castShadow = false;
          m.receiveShadow = true;
          grp.add(m);
        }
        if (shine.length) {
          const m = new T.Mesh(mergeGeometries(shine), lights);
          m.name = name + "-lights";
          grp.add(m);
        }
        if (glow.length) {
          const m = new T.Mesh(mergeGeometries(glow), glowMat);
          m.name = name + "-glow";
          m.renderOrder = 2;
          grp.add(m);
        }
        for (const g of [...solid, ...shine, ...glow]) g.dispose();
        const box = new T.Box3().setFromObject(grp),
          ctr = box.getCenter(new T.Vector3());
        grp.userData.centre = [ctr.x, ctr.z, Math.hypot(box.max.x - ctr.x, box.max.z - ctr.z)];
        root.add(grp);
        groups.push(grp);
        return grp;
      },
    };
  }

  const bulbGeo = () => new T.OctahedronGeometry(0.12, 0);
  // Bulbs every `step` metres on a sagging string from a to b.
  function festoon(mk, a, b, sag, step, cool = false) {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      dz = b[2] - a[2],
      len = Math.hypot(dx, dz),
      n = Math.max(2, Math.round(len / step));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      mk.light(
        mk.M(a[0] + dx * t, a[1] + dy * t - sag * 4 * t * (1 - t), a[2] + dz * t),
        bulbGeo(),
        cool && i % 3 === 0 ? LIGHT.bulbCool : LIGHT.bulb,
        rnd(),
      );
    }
  }

  // An ornate black post with a lantern and a small wreath; returns the
  // string anchor at its top.
  function post(mk, x, z, h = 4.6, wreathYaw = null) {
    const s = seg(6, 5);
    mk.cyl(mk.M(x, 0.3, z), 0.3, 0.36, 0.6, s, COL.iron);
    mk.cyl(mk.M(x, 0.75, z), 0.2, 0.28, 0.3, s, COL.iron, true);
    mk.cyl(mk.M(x, 0.9 + (h - 1.6) / 2, z), 0.08, 0.12, h - 1.6, s, COL.iron, true);
    mk.cyl(mk.M(x, 1.05, z), 0.15, 0.15, 0.08, s, COL.ironGold, true);
    mk.cyl(mk.M(x, h - 0.7, z), 0.15, 0.15, 0.08, s, COL.ironGold, true);
    // Cross-arm with scrolls.
    mk.box(mk.M(x, h - 0.6, z), 0.9, 0.06, 0.06, COL.iron);
    for (const sx of [-1, 1]) mk.geo(mk.M(x + sx * 0.3, h - 0.78, z, 0, 0, sx * 0.4), new T.TorusGeometry(0.14, 0.025, 3, 6, Math.PI * 1.4), COL.iron);
    // Lantern.
    mk.cyl(mk.M(x, h - 0.45, z), 0.12, 0.17, 0.12, s, COL.iron, true);
    mk.light(mk.M(x, h - 0.2, z), new T.CylinderGeometry(0.16, 0.12, 0.38, s, 1, true), LIGHT.lantern);
    mk.geo(mk.M(x, h + 0.08, z), new T.ConeGeometry(0.24, 0.3, s), COL.iron);
        if (wreathYaw !== null) wreath(mk, x + Math.sin(wreathYaw) * 0.14, 2.7, z + Math.cos(wreathYaw) * 0.14, wreathYaw, 0.36);
    mk.pool(x, z, 2.6, 2.6, 0.55);
    return [x, h - 0.05, z];
  }

  function wreath(mk, x, y, z, yaw, r = 0.45) {
    mk.geo(mk.M(x, y, z, yaw), new T.TorusGeometry(r, r * 0.3, seg(4, 3), seg(10, 8)), COL.wreath);
    // Bow and a few berries.
    const fx = Math.sin(yaw),
      fz = Math.cos(yaw);
    mk.box(mk.M(x + fx * r * 0.3, y - r * 0.9, z + fz * r * 0.3, yaw), r * 0.7, r * 0.3, 0.06, COL.ribbon);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.4,
        px = Math.cos(a) * r,
        py = Math.sin(a) * r;
      mk.light(mk.M(x + Math.cos(yaw) * px + fx * r * 0.32, y + py, z - Math.sin(yaw) * px + fz * r * 0.32), new T.OctahedronGeometry(r * 0.14, 0), i % 2 ? LIGHT.red : LIGHT.gold);
    }
  }

  // A timber chalet, front (counter) facing local +z, rotated by yaw.
  function chalet(mk, x, z, yaw, w = 4.2, d = 2.8) {
    const k = kiosks++;
    if (k >= MAX_KIOSKS - firSlots) throw new Error("festive: out of smash slots");
    curKid = k + 1;
    const cy = Math.cos(yaw),
      sy = Math.sin(yaw);
    const at = (lx, ly, lz, rx = 0, rz = 0) => mk.M(x + lx * cy + lz * sy, ly, z - lx * sy + lz * cy, yaw, rx, rz);
    const H = 2.6,
      hs = d / 2 + 0.45,
      pitch = 0.5,
      rise = hs * Math.tan(pitch);
    mk.box(at(0, 0.12, 0), w + 0.4, 0.24, d + 0.4, COL.timberDark);
    mk.box(at(0, H / 2, -d / 2 + 0.07), w, H, 0.14, COL.timber);
    for (const s of [-1, 1]) mk.box(at((s * w) / 2, H / 2, 0), 0.14, H, d, COL.timber);
    // Vertical boarding battens on the sides and back.
    if (!mobile)
      for (let i = -2; i <= 2; i++) {
        for (const s of [-1, 1]) mk.box(at(s * (w / 2 + 0.08), H / 2, (i * d) / 5), 0.04, H - 0.1, 0.05, COL.timberDark);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) mk.box(at((sx * w) / 2, H / 2, (sz * d) / 2), 0.2, H, 0.2, COL.timberLight);
    // Counter front, counter top and the board over the opening.
    mk.box(at(0, 0.55, d / 2), w, 1.0, 0.14, COL.timber);
    mk.box(at(0, 1.08, d / 2 + 0.16), w + 0.2, 0.08, 0.62, COL.timberLight);
    mk.box(at(0, H - 0.22, d / 2), w, 0.44, 0.14, COL.timber);
    mk.box(at(0, H - 0.22, d / 2 + 0.09), w * 0.62, 0.34, 0.04, COL.sign);
    mk.box(at(0, H - 0.08, d / 2 + 0.1), w * 0.62, 0.06, 0.04, COL.signRed);
    // Shutter propped open as an awning.
    mk.box(at(0, H + 0.1, d / 2 + 0.5, 0.22), w + 0.1, 0.06, 1.1, COL.timberLight);
    // Goods on two shelves and on the counter.
    for (const [sy2, sz2, n] of [
      [1.35, -d / 2 + 0.35, 5],
      [1.85, -d / 2 + 0.35, 4],
      [1.18, d / 2 + 0.2, 3],
    ]) {
      mk.box(at(0, sy2 - 0.05, sz2), w - 0.4, 0.04, 0.35, COL.timberLight);
      for (let i = 0; i < (mobile ? n - 2 : n); i++) {
        const nn = mobile ? n - 2 : n,
          gw = 0.22 + rnd() * 0.2,
          gh = 0.15 + rnd() * 0.25;
        mk.box(at(-w / 2 + 0.45 + ((w - 0.9) * (i + 0.5)) / nn, sy2 + gh / 2, sz2), gw, gh, 0.24, COL.goods[Math.floor(rnd() * COL.goods.length)]);
      }
    }
    // Lit back wall and counter strip.
    const inside = new T.PlaneGeometry(w - 0.35, 1.25);
    mk.light(at(0, 1.72, -d / 2 + 0.15), inside, LIGHT.inside);
    mk.light(at(0, 1.02, d / 2 + 0.44), new T.BoxGeometry(w, 0.05, 0.05), LIGHT.counter);
    // Pitched roof with eaves, ridge and gable ends.
    for (const s of [-1, 1]) {
      mk.box(at(0, H + rise / 2 + 0.06, (s * hs) / 2, -s * pitch), w + 0.8, 0.1, hs / Math.cos(pitch) + 0.08, COL.roof);
      mk.box(at(0, H + 0.02, s * hs, 0), w + 0.82, 0.16, 0.1, COL.roofEdge);
    }
    mk.box(at(0, H + rise + 0.1, 0), w + 0.86, 0.12, 0.16, COL.roofEdge);
    const gable = new T.Shape([new T.Vector2(-hs + 0.4, 0), new T.Vector2(hs - 0.4, 0), new T.Vector2(0, rise - 0.25)]);
    for (const s of [-1, 1]) {
      const g = new T.ShapeGeometry(gable);
      g.rotateY((s * Math.PI) / 2);
      mk.geo(at((s * w) / 2, H, 0), g, COL.timber);
      wreath(mk, x + (s * (w / 2 + 0.1)) * cy, H + rise * 0.38, z - s * (w / 2 + 0.1) * sy, yaw + (s * Math.PI) / 2, 0.38);
    }
    // Garland along the front eave, swagged between three hooks, with bulbs.
    const ex = (w + 0.7) / 2,
      ez = hs + 0.05;
    const n = seg(10, 8);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n,
        lx = -ex + 2 * ex * t,
        sw = Math.abs(Math.sin(t * Math.PI * 2)) * 0.28;
      mk.geo(at(lx, H - 0.08 - sw, ez, 0, Math.PI / 2), new T.CylinderGeometry(0.12, 0.12, (2 * ex) / n + 0.05, 4, 1, true), COL.wreath);
      mk.light(at(lx, H - 0.2 - sw, ez + 0.08), bulbGeo(), i % 3 ? LIGHT.bulb : LIGHT.red, rnd());
    }
    for (const lx of [-ex, 0, ex]) mk.box(at(lx, H - 0.25, ez + 0.05), 0.22, 0.14, 0.05, COL.ribbon);
    // Glow on the paving in front of the counter.
    mk.pool(x + sy * (d / 2 + 1.6), z + cy * (d / 2 + 1.6), w * 0.75, 2.4, 1);
    // Debris shown once smashed: a low split deck, the stump of the back
    // wall, corner post stumps, boards and a roof panel thrown about, and a
    // few goods. Its own random stream keeps the standing stalls unchanged.
    curKid = -(k + 1);
    let ds = 1009 + k * 7919;
    const dr = () => (ds = (ds * 16807) % 2147483647) / 2147483647;
    mk.box(at(-w * 0.18, 0.06, 0.1), w * 0.62, 0.12, d + 0.2, COL.timberDark);
    mk.box(at(w * 0.34, 0.05, -0.2, 0.06, 0.05), w * 0.3, 0.1, d - 0.4, COL.timberDark);
    mk.box(at(0, 0.3, -d / 2 + 0.07, 0, 0.04), w * 0.9, 0.48, 0.14, COL.timber);
    for (const [sx, sz, ph] of [
      [-1, -1, 0.7],
      [1, 1, 0.45],
      [1, -1, 0.3],
    ])
      mk.box(at((sx * w) / 2, ph / 2, (sz * d) / 2), 0.2, ph, 0.2, COL.timberLight);
    for (let i = 0; i < 7; i++) {
      const lx = (dr() - 0.5) * (w + 1.4),
        lz = (dr() - 0.5) * (d + 1.6),
        len = 1.1 + dr() * 1.3;
      const m = mk.M(x + lx * cy + lz * sy, 0.14 + dr() * 0.16, z - lx * sy + lz * cy, yaw + dr() * Math.PI, (dr() - 0.5) * 0.35, (dr() - 0.5) * 0.25);
      mk.box(m, 0.2, 0.05, len, i % 3 ? COL.timber : COL.timberLight);
    }
    mk.box(at(w * 0.1, 0.32, d / 2 + 0.6, 0.28, -0.12), w * 0.7, 0.08, 1.5, COL.roof);
    mk.box(at(-w * 0.3, 0.2, d / 2 + 0.3, 0.1, 0.5), w * 0.5, 0.06, 0.9, COL.timberLight);
    for (let i = 0; i < 4; i++) {
      const s = 0.18 + dr() * 0.16;
      mk.box(at((dr() - 0.5) * w, s / 2, d / 2 + 0.4 + dr() * 1.2), s, s, s, COL.goods[Math.floor(dr() * COL.goods.length)]);
    }
    curKid = 0;
    const hw = w / 2 + 0.4,
      hd = d / 2 + 0.4;
    FESTIVE_SPOTS.push({ x, z, hw, hd, yaw });
    const pts = [];
    for (const [a, b] of [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
    ])
      pts.push(x + a * cy + b * sy, z - a * sy + b * cy);
    // DC38: SIM removes the footprint from collision on a nearby stomp and
    // calls setSmashed; the visuals only follow it.
    footprints.push(
      prepare(pts, {
        h: H + rise,
        kioskId: "f" + k,
        setSmashed(on) {
          smash.value[k >> 2].setComponent(k & 3, on ? 1 : 0);
        },
      }),
    );
  }

  // A decorated fir: layered serrated tiers, baubles on the tier rims, a
  // spiral of warm bulbs and a star. h metres tall. DC46 FIRS: smashable by
  // kioskId `id` like a chalet: every part carries its flag, the flattened
  // remains are baked alongside (no extra draw call). Returns the top and the
  // fir's kid, for strings tied to it.
  function fir(mk, x, z, h, rb, id) {
    const k = MAX_KIOSKS - 1 - firSlots++;
    if (k < kiosks) throw new Error("festive: out of smash slots");
    const kid = k + 1;
    curKid = kid;
    const R = (t) => rb * Math.pow(1 - t, 0.92) + 0.25;
    mk.cyl(mk.M(x, 0.9, z), 0.32, 0.42, 1.8, seg(8, 6), COL.trunk);
    // Timber planter with a red band and parcels.
    const ps = seg(10, 8);
    mk.cyl(mk.M(x, 0.45, z), rb * 0.55, rb * 0.6, 0.9, ps, COL.timberDark);
    mk.cyl(mk.M(x, 0.62, z), rb * 0.56, rb * 0.585, 0.2, ps, COL.ribbon);
    mk.cyl(mk.M(x, 0.92, z), rb * 0.58, rb * 0.58, 0.08, ps, COL.gold);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.3,
        r = rb * 0.72,
        s = 0.5 + rnd() * 0.45,
        px = x + Math.cos(a) * r,
        pz = z + Math.sin(a) * r;
      const col = COL.goods[i % COL.goods.length];
      mk.box(mk.M(px, s / 2, pz, a), s, s, s, col);
      mk.box(mk.M(px, s / 2, pz, a), s + 0.02, s + 0.02, 0.1, COL.gold);
      mk.box(mk.M(px, s / 2, pz, a), 0.1, s + 0.02, s + 0.02, COL.gold);
    }
    const tiers = seg(12, 8),
      radial = seg(18, 12);
    for (let i = 0; i < tiers; i++) {
      const t0 = i / tiers,
        y0 = 1.5 + t0 * (h - 2.6),
        rr = R(t0),
        th = Math.min(3.2, 1.1 + rr * 0.9);
      const g = new T.ConeGeometry(rr, th, radial, 2, true);
      // Serrate the rim (droop alternate branch tips) and shade the tier from
      // dark inside to lighter tips.
      const p = g.attributes.position,
        c = new Float32Array(p.count * 3);
      for (let k = 0; k < p.count; k++) {
        const ly = p.getY(k),
          f = (th / 2 - ly) / th; // 0 apex .. 1 rim
        if (f > 0.99) {
          const odd = Math.round(Math.atan2(p.getZ(k), p.getX(k)) / ((Math.PI * 2) / radial)) % 2;
          const out = odd ? 1.12 : 0.9;
          p.setXYZ(k, p.getX(k) * out, ly - (odd ? 0.35 : 0) - rnd() * 0.12, p.getZ(k) * out);
        }
        const col = f > 0.85 ? COL.needleTip : f > 0.4 ? COL.needle : COL.needleDark;
        c.set(col, k * 3);
      }
      g.rotateY(rnd() * Math.PI);
      g.translate(x, y0 + th / 2, z);
      g.deleteAttribute("uv");
      g.setAttribute("color", new T.BufferAttribute(c, 3));
      g.setAttribute("kid", new T.BufferAttribute(new Float32Array(p.count).fill(kid), 1));
      g.computeVertexNormals();
      mk.solid.push(g);
      // Baubles round this tier's rim.
      const nb = Math.max(3, Math.round(rr * seg(3.2, 2.2)));
      for (let b = 0; b < nb; b++) {
        const a = (b / nb) * Math.PI * 2 + i * 0.7,
          br = rr * 0.86;
        mk.light(
          mk.M(x + Math.cos(a) * br, y0 + 0.12, z + Math.sin(a) * br),
          mobile ? new T.OctahedronGeometry(0.2 + rb * 0.025, 0) : new T.IcosahedronGeometry(0.17 + rb * 0.025, 0),
          (b + i) % 2 ? LIGHT.red : LIGHT.gold,
        );
      }
    }
    // Spiral of bulbs.
    const nbulb = Math.round(h * seg(11, 7));
    for (let i = 0; i < nbulb; i++) {
      const s = i / nbulb,
        a = s * Math.PI * 2 * 6.5,
        y = 1.9 + s * (h - 3),
        t = (y - 1.5) / (h - 2.6),
        r = R(Math.min(1, t)) * 0.78 + 0.2;
      mk.light(mk.M(x + Math.cos(a) * r, y, z + Math.sin(a) * r), bulbGeo(), i % 5 === 0 ? LIGHT.bulbCool : LIGHT.bulb, rnd());
    }
    // Star: two crossed five-point stars.
    const star = new T.Shape();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.PI / 2,
        r = i % 2 ? 0.42 : 1.0;
      if (i) star.lineTo(Math.cos(a) * r * (h / 15), Math.sin(a) * r * (h / 15));
      else star.moveTo(Math.cos(a) * r * (h / 15), Math.sin(a) * r * (h / 15));
    }
    for (const ry of [0, Math.PI / 2]) {
      const g = new T.ExtrudeGeometry(star, { depth: 0.16, bevelEnabled: false });
      g.translate(0, 0, -0.08);
      mk.light(mk.M(x, h + 0.55, z, ry), g, LIGHT.star);
    }
    mk.pool(x, z, rb * 2.4, rb * 2.4, 0.9);
    firRemains(mk, x, z, h, rb, kid);
    curKid = 0;
    FESTIVE_SPOTS.push({ x, z, hw: rb * 0.75, hd: rb * 0.75, yaw: 0 });
    const disc = [];
    for (let i = 0; i < 10; i++) {
      const a = -(i / 10) * Math.PI * 2;
      disc.push(x + Math.cos(a) * rb * 0.75, z + Math.sin(a) * rb * 0.75);
    }
    // The disc already blocked before DC46; smashed, it leaves collision.
    footprints.push(
      prepare(disc, {
        h,
        kioskId: id,
        setSmashed(on) {
          smash.value[k >> 2].setComponent(k & 3, on ? 1 : 0);
        },
      }),
    );
    return [x, h, z, kid];
  }

  // DC46 FIRS: what a stomp leaves of a fir (shown only once smashed): the
  // split planter and a stump, the crown felled flat across the paving in
  // squashed tiers, crushed parcels, baubles and a few live bulbs strewn
  // about, the star face up at the tip. Its own random stream keeps the
  // standing art unchanged. Cheap: a few dozen low-poly parts.
  function firRemains(mk, x, z, h, rb, kid) {
    curKid = -kid;
    let ds = 4243 + kid * 7919;
    const dr = () => (ds = (ds * 16807) % 2147483647) / 2147483647;
    const dim = (c, s) => [c[0] * s, c[1] * s, c[2] * s];
    const a = dr() * Math.PI * 2,
      dx = Math.cos(a),
      dz = -Math.sin(a); // local +x after a yaw of a
    const ps = seg(10, 8);
    mk.cyl(mk.M(x, 0.18, z), rb * 0.58, rb * 0.62, 0.36, ps, COL.timberDark);
    mk.cyl(mk.M(x, 0.3, z), rb * 0.59, rb * 0.6, 0.12, ps, COL.ribbon);
    for (let i = 0; i < 4; i++) {
      const b = a + 1.4 + i * 1.2 + dr() * 0.4,
        d = rb * (0.7 + dr() * 0.2);
      mk.box(mk.M(x + Math.cos(b) * d, 0.1, z - Math.sin(b) * d, b, 0, (dr() - 0.5) * 0.5), 0.9, 0.12, rb * 0.5, COL.timberDark);
    }
    mk.cyl(mk.M(x, 0.45, z), 0.32, 0.42, 0.9, seg(8, 6), COL.trunk);
    mk.geo(mk.M(x, 1.05, z, a), new T.ConeGeometry(0.3, 0.5, 5), COL.trunk);
    // The crown: tiers laid along `a`, flattened to a third of their depth.
    const n = seg(5, 3),
      len = h * 0.85;
    for (let i = 0; i < n; i++) {
      const t = i / n,
        rr = rb * (1 - t * 0.75) + 0.3,
        th = (len / n) * 1.5,
        along = 1.2 + t * len + th / 2,
        g = new T.ConeGeometry(rr, th, seg(10, 7), 1, true);
      g.rotateZ(-Math.PI / 2);
      g.scale(1, 0.32, 1);
      mk.geo(mk.M(x + dx * along, rr * 0.32 + 0.1, z + dz * along, a + (dr() - 0.5) * 0.12), g, i % 2 ? COL.needle : COL.needleDark);
    }
    const tipX = x + dx * (len + 2),
      tipZ = z + dz * (len + 2);
    // The star lies face up past the tip, still lit but dim.
    const star = new T.Shape(),
      sr = h / 15;
    for (let i = 0; i < 10; i++) {
      const b = (i / 10) * Math.PI * 2,
        r = i % 2 ? 0.42 * sr : sr;
      if (i) star.lineTo(Math.cos(b) * r, Math.sin(b) * r);
      else star.moveTo(Math.cos(b) * r, Math.sin(b) * r);
    }
    const sg = new T.ExtrudeGeometry(star, { depth: 0.12, bevelEnabled: false });
    sg.rotateX(-Math.PI / 2);
    mk.light(mk.M(tipX, 0.08, tipZ, dr() * 6.28), sg, dim(LIGHT.star, 0.55));
    // Crushed parcels near the planter.
    for (let i = 0; i < 5; i++) {
      const b = dr() * Math.PI * 2,
        d = rb * (0.9 + dr() * 0.6),
        s = 0.5 + dr() * 0.4;
      mk.box(mk.M(x + Math.cos(b) * d, s * 0.15, z - Math.sin(b) * d, b, (dr() - 0.5) * 0.3), s * 1.15, s * 0.3, s * 1.1, COL.goods[i % COL.goods.length]);
    }
    // Baubles and bulbs strewn along the felled crown.
    const nb = seg(16, 9);
    for (let i = 0; i < nb; i++) {
      const along = 1 + dr() * len,
        side = (dr() - 0.5) * rb * 2.4,
        px = x + dx * along - dz * side,
        pz = z + dz * along + dx * side;
      mk.light(mk.M(px, 0.2, pz), new T.OctahedronGeometry(0.2, 0), i % 2 ? dim(LIGHT.red, 0.7) : dim(LIGHT.gold, 0.7));
    }
    const nl = seg(14, 8);
    for (let i = 0; i < nl; i++) {
      const t = (i + 0.5) / nl,
        along = 1.2 + t * len,
        side = Math.sin(t * 17) * rb * 0.6 * (1 - t * 0.6);
      mk.light(mk.M(x + dx * along - dz * side, 0.45 + (1 - t) * 0.4, z + dz * along + dx * side), bulbGeo(), i % 3 ? dim(LIGHT.bulb, 0.35) : LIGHT.bulb, i % 3 ? -1 : dr());
    }
  }

  // A cycle-hire dock: a grey spine with n docking posts and red bikes in
  // most of them, along local +x from (x, z) at yaw.
  function bikes(mk, x, z, yaw, n) {
    const cy = Math.cos(yaw),
      sy = Math.sin(yaw);
    const at = (lx, ly, lz, ry = 0, rz = 0) => mk.M(x + lx * cy + lz * sy, ly, z - lx * sy + lz * cy, yaw + ry, 0, rz);
    const len = n * 0.85;
    mk.box(at(len / 2 - 0.4, 0.05, 0), len + 0.6, 0.1, 0.5, COL.dockCap);
    mk.box(at(-0.9, 1.1, 0), 0.5, 2.2, 0.35, COL.dock);
    mk.box(at(-0.9, 1.75, 0.18), 0.4, 0.5, 0.02, COL.bike);
    const wheel = () => new T.TorusGeometry(0.31, 0.055, 3, seg(10, 7)),
      hub = () => new T.CylinderGeometry(0.27, 0.27, 0.03, seg(8, 6));
    for (let i = 0; i < n; i++) {
      const lx = i * 0.85;
      mk.box(at(lx, 0.42, -0.05), 0.12, 0.75, 0.16, COL.dock);
      mk.box(at(lx, 0.82, -0.05), 0.16, 0.08, 0.2, COL.dockCap);
      if (i % 4 === 3) continue; // an empty dock now and then
      // Bike standing perpendicular to the spine, front wheel in the dock.
      for (const bz of [0.3, 1.38]) {
        mk.geo(at(lx, 0.36, bz, Math.PI / 2), wheel(), COL.tyre);
        mk.geo(at(lx, 0.36, bz, 0, Math.PI / 2), hub(), COL.spokes);
      }
      // Step-through frame: a low curved down tube, seat tube, rear stays,
      // mudguards, saddle, bars and the front carrier.
      mk.box(at(lx, 0.42, 0.8), 0.08, 0.08, 0.7, COL.bike);
      mk.box(at(lx, 0.62, 0.5, 0, 0), 0.08, 0.08, 0.45, COL.bike);
      mk.box(at(lx, 0.66, 1.12), 0.08, 0.6, 0.08, COL.bike);
      mk.box(at(lx, 0.5, 1.28), 0.06, 0.06, 0.32, COL.bike);
      mk.box(at(lx, 0.7, 1.38), 0.12, 0.05, 0.5, COL.bike);
      mk.box(at(lx, 0.7, 0.3), 0.12, 0.05, 0.45, COL.bike);
      mk.box(at(lx, 0.99, 1.14), 0.16, 0.07, 0.28, COL.tyre);
      mk.box(at(lx, 0.76, 0.36), 0.06, 0.6, 0.06, COL.bike);
      mk.box(at(lx, 1.06, 0.4), 0.6, 0.05, 0.05, COL.tyre);
      mk.box(at(lx, 0.86, 0.12), 0.34, 0.18, 0.26, COL.bike);
    }
  }

  // --- Main market: the forecourt behind the spawn -------------------------
  {
    const mk = market("festive-main");
    // The fir stands left of the opening view's centre, clear of the
    // objective banner on a desktop and of the dinosaur.
    const TREE = [12, -13.5];
    const top = fir(mk, TREE[0], TREE[1], 13.5, 4, "tree-london-main");
    // Chalets: a row along the north edge facing the tree, three facing
    // west off the Embankment kerb.
    for (const cx of [5.5, 11, 16.5, 27.5, 33]) chalet(mk, cx, -33.6, 0);
    for (const cz of [-26, -19.6, -13.2]) chalet(mk, 36.6, cz, -Math.PI / 2);
    // Ring of posts round the tree with swagged strings between them and
    // from each post up to the tree, like a canopy.
    const ring = [],
      np = 8;
    for (let i = 0; i < np; i++) {
      const a = (i / np) * Math.PI * 2 + 0.2;
      const px = TREE[0] + Math.cos(a) * 8.6,
        pz = TREE[1] + Math.sin(a) * 8;
      ring.push(post(mk, px, pz, 4.6, Math.atan2(4.5 - px, 31 - pz)));
    }
    const step = seg(0.5, 0.9);
    for (let i = 0; i < np; i++) {
      festoon(mk, ring[i], ring[(i + 1) % np], 0.7, step, true);
      // DC46 FIRS: strings tied to the fir go down with it.
      curKid = top[3];
      festoon(mk, ring[i], [TREE[0] + (ring[i][0] - TREE[0]) * 0.18, top[1] * 0.62, TREE[1] + (ring[i][2] - TREE[1]) * 0.18], 0.5, step);
      curKid = 0;
    }
    // Strings over the chalet row on taller posts.
    const row = [1, 8.25, 22, 30.25, 37].map((px) => post(mk, px, -30.6, 5.2, 0));
    for (let i = 0; i + 1 < row.length; i++) festoon(mk, row[i], row[i + 1], 0.8, step);
    // Cycle hire on the east kerb, clear of the rollers and the bus lanes.
    bikes(mk, 38.2, 20.5, -Math.PI / 2, seg(12, 6));
    mk.finish();
  }

  // --- Queen's Walk winter market by Jubilee Gardens -----------------------
  {
    const mk = market("festive-walk");
    const zs = [-150, -143.6, -137.2, -121, -114.6, -108.2];
    for (const cz of zs) chalet(mk, 172.6, cz, -Math.PI / 2, 4.2, 2.6);
    const poles = [-155, -140.4, -129, -117.8, -103].map((pz) => post(mk, 167.4, pz, 4.8, -Math.PI / 2));
    for (let i = 0; i + 1 < poles.length; i++) festoon(mk, poles[i], poles[i + 1], 0.8, seg(0.5, 0.75), true);
    bikes(mk, 175.5, -132, -Math.PI / 2, seg(9, 6));
    mk.finish();
  }

  // --- By the east bank's brick block (Belvedere Road paving) -------------
  {
    const mk = market("festive-east");
    for (const cz of [-111, -104.6, -98.2]) chalet(mk, 236.5, cz, -Math.PI / 2, 4.2, 2.6);
    const poles = [-115.5, -101.4, -93].map((pz) => post(mk, 232.6, pz, 4.6, -Math.PI / 2));
    for (let i = 0; i + 1 < poles.length; i++) festoon(mk, poles[i], poles[i + 1], 0.7, seg(0.5, 0.75));
    bikes(mk, 238.5, -90.5, Math.PI, seg(10, 7));
    mk.finish();
  }

  // --- Westminster forecourt off Whitehall ---------------------------------
  {
    const mk = market("festive-west");
    const TREE = [6, -157];
    const top = fir(mk, TREE[0], TREE[1], 10.5, 3, "tree-london-west");
    for (const cz of [-167, -161, -151, -145]) chalet(mk, -5, cz, Math.PI / 2, 4.0, 2.6);
    const ring = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ring.push(post(mk, TREE[0] + Math.cos(a) * 6.5, TREE[1] + Math.sin(a) * 6.5, 4.4, Math.PI / 2));
    }
    curKid = top[3]; // DC46 FIRS: as the main market's
    for (let i = 0; i < 6; i++) festoon(mk, ring[i], [TREE[0] + (ring[i][0] - TREE[0]) * 0.2, top[1] * 0.6, TREE[1] + (ring[i][2] - TREE[1]) * 0.2], 0.4, seg(0.55, 0.8));
    curKid = 0;
    bikes(mk, 12.5, -140, Math.PI / 2, seg(10, 7));
    mk.finish();
  }

  return {
    footprints,
    groups,
    // Far markets are hidden (their bulbs are under a pixel past this).
    update(dt, camera) {
      uTime.value += Math.min(dt, 0.1);
      if (!camera) return;
      const far = mobile ? 130 : 160;
      for (const g of groups) {
        const c = g.userData.centre;
        g.visible = Math.hypot(camera.position.x - c[0], camera.position.z - c[1]) < far + c[2];
      }
    },
  };
}

// Whether (x, z) is within pad metres of a chalet or fir (trees and street
// furniture keep out).
export function nearFestive(x, z, pad = 1.5) {
  for (const s of FESTIVE_SPOTS) {
    const dx = x - s.x,
      dz = z - s.z,
      c = Math.cos(s.yaw),
      sn = Math.sin(s.yaw),
      lx = dx * c - dz * sn,
      lz = dx * sn + dz * c;
    if (Math.abs(lx) < s.hw + pad && Math.abs(lz) < s.hd + pad) return true;
  }
  return false;
}
