// Paris DC35 ARCH: the lit entrance gateway of the Trocadéro winter market.
//
// After the December 2026 photos of the Trocadéro winter village entrance
// (see review/paris-ARCH.md): a square aluminium box-truss portal, two legs
// and a header, lit brilliant white; a framed panel hanging under the header
// with a handwritten neon greeting ("Joyeuses Fêtes" and a snowflake towards
// the bridge, "Bonnes Fêtes" and stars towards the forecourt); a shooting
// star with dangling light strands in each top corner; a big red bow on each
// leg with a red ribbon spiralling down it; and a small potted fir in a timber
// crate by each foot. All geometry is original.
//
// Placement (local metres): plane x = 30 across the market walk, centred on
// z = 52, 15 m wide (z 44.5..59.5), 9 m tall. Only the two legs collide; the
// walkway between them (z 46.9..57.1) stays open.
//
// Cost: three draws. Solid parts are one merged mesh (truss, crates, firs,
// bows; a per-vertex emissive keeps the truss and bows lit at blue hour),
// lights are one merged mesh (stars, strands; the strands twinkle in the
// vertex shader), and the neon text, snowflake, stars and halos are one
// additive mesh on a small canvas atlas. Phone: ~6k indices.

import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { prepare } from "./footprint.js";

const X = 30; // plane of the arch
const ZC = 52; // centre of the walk
const HALF = 7.5; // half the outer width
const H = 9; // top of the header
const TW = 0.5; // truss width
const LEG_Z = [ZC - HALF + TW / 2, ZC + HALF - TW / 2];
const HEAD_LO = H - TW; // underside of the header

const lin = (hex) => {
  const c = new T.Color(hex);
  return [c.r, c.g, c.b];
};
const COL = {
  truss: lin(0xd3d8de),
  joint: lin(0xb9bfc6),
  plate: lin(0x34383c),
  frame: lin(0xe9edf2),
  can: lin(0x1b1d20),
  red: lin(0xb0121b),
  redDark: lin(0x7c0a10),
  crate: lin(0x8c6a44),
  crateDark: lin(0x5c432b),
  soil: lin(0x2a1e15),
  trunk: lin(0x3b2a1c),
  needle: lin(0x1b4427),
  needleTip: lin(0x2d5c34),
};
// Emissive share per part, so the floodlit truss reads white at blue hour.
const EM = { truss: 0.42, frame: 0.6, red: 0.22, wood: 0.06, none: 0 };
// Light colours above 1 so the bloom picks them out.
const LIGHT = {
  star: [3.4, 3.4, 3.6],
  strand: [2.8, 2.85, 3.1],
  lens: [3.0, 2.8, 2.4],
};

/** Canvas atlas: two greetings, a snowflake, a star and a soft halo. */
function atlas() {
  const S = 1024;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  g.fillStyle = "#000";
  g.fillRect(0, 0, S, S);
  g.strokeStyle = g.fillStyle = "#fff";
  g.lineCap = g.lineJoin = "round";
  const font = (px) => `italic 400 ${px}px "Snell Roundhand", "Segoe Script", "Brush Script MT", "Dancing Script", "Apple Chancery", cursive`;
  // Neon script: a blurred pass for the gas glow, then the bright tube.
  const write = (text, y0) => {
    let px = 170;
    g.font = font(px);
    const w = g.measureText(text).width;
    if (w > 940) px = Math.floor((px * 940) / w);
    g.font = font(px);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.save();
    g.shadowColor = "rgba(225,235,255,0.95)";
    g.shadowBlur = 26;
    g.fillText(text, 512, y0 + 128);
    g.shadowBlur = 10;
    g.fillText(text, 512, y0 + 128);
    g.restore();
    // A thin stroke over the fill gives the script the weight of a neon tube.
    g.lineWidth = 4;
    g.strokeText(text, 512, y0 + 128);
    g.fillText(text, 512, y0 + 128);
  };
  write("Joyeuses Fêtes", 0);
  write("Bonnes Fêtes", 256);
  // Snowflake: six arms with two pairs of branches each.
  {
    g.save();
    g.translate(128, 640);
    g.shadowColor = "rgba(225,235,255,0.95)";
    g.shadowBlur = 14;
    g.lineWidth = 7;
    for (let i = 0; i < 6; i++) {
      g.save();
      g.rotate((i * Math.PI) / 3);
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, -104);
      for (const [d, l] of [
        [44, 30],
        [74, 22],
      ]) {
        g.moveTo(0, -d);
        g.lineTo(-l, -d - l);
        g.moveTo(0, -d);
        g.lineTo(l, -d - l);
      }
      g.stroke();
      g.restore();
    }
    g.beginPath();
    g.arc(0, 0, 14, 0, Math.PI * 2);
    g.stroke();
    g.restore();
  }
  // Star outline.
  {
    g.save();
    g.translate(384, 648);
    g.shadowColor = "rgba(225,235,255,0.95)";
    g.shadowBlur = 14;
    g.lineWidth = 8;
    g.beginPath();
    for (let i = 0; i <= 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5,
        r = i % 2 ? 46 : 112;
      g[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r);
    }
    g.stroke();
    g.restore();
  }
  // Soft halo.
  {
    const r = g.createRadialGradient(640, 640, 0, 640, 640, 128);
    r.addColorStop(0, "rgba(255,255,255,1)");
    r.addColorStop(0.35, "rgba(255,255,255,0.5)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(512, 512, 256, 256);
  }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const REG = {
  joy: [0, 0, 1024, 256],
  bonnes: [0, 256, 1024, 256],
  flake: [0, 512, 256, 256],
  star: [256, 512, 256, 256],
  halo: [512, 512, 256, 256],
};

/**
 * Builds the gateway. Returns { footprints, update(dt, camera, dino), root }.
 */
export function buildArch(scene, mobile) {
  let seed = 35;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const uTime = { value: 0 };
  const root = new T.Group();
  root.name = "paris-arch";

  // --- Materials ------------------------------------------------------------
  const solidMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.08 });
  solidMat.name = "arch-solid";
  solidMat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float em;\nvarying float vEm;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvEm = em;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vEm;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vEm;");
  };
  solidMat.customProgramCacheKey = () => "arch-solid-dc35";
  const lightMat = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  lightMat.name = "arch-lights";
  lightMat.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float tw;\nuniform float uTime;").replace(
      "#include <color_vertex>",
      `#include <color_vertex>
      if (tw >= 0.0) vColor.rgb *= 0.55 + 0.45 * step(0.35, fract(uTime * (0.45 + fract(tw * 7.0) * 0.5) + tw));`,
    );
  };
  lightMat.customProgramCacheKey = () => "arch-lights-dc35";
  const glowMat = new T.MeshBasicMaterial({
    map: atlas(),
    vertexColors: true,
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  glowMat.name = "arch-glow";

  // --- Geometry helpers -----------------------------------------------------
  const solid = [],
    shine = [],
    glow = [];
  const index = (g) => {
    if (!g.index) {
      const n = g.attributes.position.count,
        idx = new Uint16Array(n);
      for (let i = 0; i < n; i++) idx[i] = i;
      g.setIndex(new T.BufferAttribute(idx, 1));
    }
    return g;
  };
  const fill = (g, name, v, size) => {
    const n = g.attributes.position.count,
      a = new Float32Array(n * size);
    for (let i = 0; i < n; i++) a.set(v, i * size);
    g.setAttribute(name, new T.BufferAttribute(a, size));
  };
  const addSolid = (g, col, em) => {
    g.deleteAttribute("uv");
    index(g);
    fill(g, "color", col, 3);
    fill(g, "em", [em], 1);
    solid.push(g);
  };
  const addLight = (g, col, tw = -1) => {
    g.deleteAttribute("uv");
    g.deleteAttribute("normal");
    index(g);
    fill(g, "color", col, 3);
    fill(g, "tw", [tw], 1);
    shine.push(g);
  };
  const UP = new T.Vector3(0, 1, 0);
  const tmpA = new T.Vector3(),
    tmpB = new T.Vector3();
  // A rod between two points: a prism of `sides` faces, open ended.
  const rod = (a, b, r, sides) => {
    tmpA.set(...a);
    tmpB.set(...b).sub(tmpA);
    const len = tmpB.length();
    const g = new T.CylinderGeometry(r, r, len, sides, 1, true);
    if (sides === 4) g.rotateY(Math.PI / 4);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(UP, tmpB.normalize()));
    g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    return g;
  };
  const box = (x, y, z, w, h, d, col, em, ry = 0) => {
    const g = new T.BoxGeometry(w, h, d);
    if (ry) g.rotateY(ry);
    g.translate(x, y, z);
    addSolid(g, col, em);
  };

  // --- Box truss --------------------------------------------------------------
  // A square truss from point o along unit axis `ax`, with side axes u and v.
  const bay = mobile ? 0.9 : 0.5;
  const truss = (o, ax, u, v, len) => {
    const h = TW / 2 - 0.035;
    const corners = [
      [-h, -h],
      [h, -h],
      [h, h],
      [-h, h],
    ];
    const at = (c, t) => [0, 1, 2].map((k) => o[k] + ax[k] * t + u[k] * c[0] + v[k] * c[1]);
    for (const c of corners) addSolid(rod(at(c, 0), at(c, len), 0.038, 4), COL.truss, EM.truss);
    const n = Math.max(2, Math.round(len / bay)),
      step = len / n;
    for (let f = 0; f < 4; f++) {
      const c0 = corners[f],
        c1 = corners[(f + 1) % 4];
      for (let k = 0; k < n; k++) {
        const flip = (k + f) % 2;
        const a = at(flip ? c1 : c0, k * step),
          b = at(flip ? c0 : c1, (k + 1) * step);
        addSolid(rod(a, b, 0.017, 3), COL.truss, EM.truss);
      }
    }
  };
  const PX = [1, 0, 0],
    PY = [0, 1, 0],
    PZ = [0, 0, 1];
  // Legs from a ballast plate to the header; the header between corner blocks.
  const BASE = 0.12;
  for (const z of LEG_Z) {
    truss([X, BASE, z], PY, PX, PZ, HEAD_LO - BASE);
    box(X, BASE / 2, z, 1.6, BASE, 1.15, COL.plate, EM.none);
    box(X, BASE + 0.03, z, TW + 0.06, 0.06, TW + 0.06, COL.joint, EM.truss);
    box(X, HEAD_LO + TW / 2, z, TW + 0.06, TW + 0.06, TW + 0.06, COL.joint, EM.truss);
  }
  truss([X, HEAD_LO + TW / 2, LEG_Z[0] + TW / 2 + 0.03], PZ, PX, PY, LEG_Z[1] - LEG_Z[0] - TW - 0.06);

  // Floodlight cans on top of the header, aimed down at the walk.
  for (let i = 0; i < 6; i++) {
    const z = LEG_Z[0] + 0.9 + (i * (LEG_Z[1] - LEG_Z[0] - 1.8)) / 5;
    box(X, H + 0.1, z, 0.22, 0.2, 0.26, COL.can, EM.none);
    const lens = new T.BoxGeometry(0.16, 0.03, 0.18);
    lens.translate(X + (i % 2 ? 0.08 : -0.08), H + 0.215, z);
    addLight(lens, LIGHT.lens);
  }

  // --- Sign panel -----------------------------------------------------------
  const PT = 8.15,
    PB = 6.25,
    PZ0 = ZC - 3.3,
    PZ1 = ZC + 3.3,
    PY_ = (PT + PB) / 2,
    BAR = 0.05;
  box(X, PT, ZC, BAR, BAR, PZ1 - PZ0, COL.frame, EM.frame);
  box(X, PB, ZC, BAR, BAR, PZ1 - PZ0, COL.frame, EM.frame);
  for (const z of [PZ0, ZC - 1.65, ZC, ZC + 1.65, PZ1]) box(X, PY_, z, BAR, PT - PB, BAR, COL.frame, EM.frame);
  for (const z of [PZ0 + 0.8, PZ1 - 0.8]) box(X, (PT + HEAD_LO) / 2, z, 0.03, HEAD_LO - PT, 0.03, COL.frame, EM.frame);

  // --- Glow quads (atlas) ---------------------------------------------------
  // A quad of w x h centred at (x, y, z) facing +x (side 1) or -x (side -1).
  const quad = (reg, x, y, z, w, h, side, col) => {
    const g = new T.PlaneGeometry(w, h);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (reg[0] + uv.getX(i) * reg[2]) / 1024, 1 - (reg[1] + (1 - uv.getY(i)) * reg[3]) / 1024);
    }
    g.rotateY((side * Math.PI) / 2);
    g.translate(x, y, z);
    g.deleteAttribute("normal");
    fill(g, "color", col, 3);
    glow.push(g);
  };
  const NEON = [1.9, 1.9, 2.05];
  // Bridge side (+x): greeting left of a snowflake (viewer's left is +z).
  quad(REG.joy, X + 0.06, PY_ + 0.05, ZC + 0.8, 4.9, 1.225, 1, NEON);
  quad(REG.flake, X + 0.06, PY_, ZC - 2.35, 1.45, 1.45, 1, NEON);
  // Forecourt side (-x): greeting left (viewer's left is -z), two stars right.
  quad(REG.bonnes, X - 0.06, PY_ + 0.05, ZC - 0.8, 4.9, 1.225, -1, NEON);
  quad(REG.star, X - 0.06, PY_ + 0.25, ZC + 2.05, 0.95, 0.95, -1, NEON);
  quad(REG.star, X - 0.06, PY_ - 0.35, ZC + 2.75, 0.7, 0.7, -1, NEON);
  for (const s of [1, -1]) quad(REG.halo, X + s * 0.1, PY_, ZC, 8.4, 3.4, s, [0.16, 0.17, 0.2]);

  // --- Corner shooting stars with light strands ---------------------------
  const starAt = (zc, yc, R) => {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const a = Math.PI / 2 + (i * Math.PI) / 5,
        r = i % 2 ? R * 0.42 : R;
      pts.push([X, yc + Math.sin(a) * r, zc + Math.cos(a) * r]);
    }
    for (let i = 0; i < 10; i++) addLight(rod(pts[i], pts[(i + 1) % 10], 0.03, 4), LIGHT.star);
  };
  const strands = mobile ? 4 : 6,
    beads = mobile ? 6 : 10;
  for (const [i, z0] of LEG_Z.entries()) {
    const inward = i ? -1 : 1,
      zc = z0 + inward * 0.95,
      yc = HEAD_LO - 0.75;
    starAt(zc, yc, 0.52);
    for (const s of [1, -1]) quad(REG.halo, X + s * 0.1, yc, zc, 2.2, 2.2, s, [0.34, 0.35, 0.4]);
    // Strands fall from the star towards the leg, wavy, of uneven length.
    for (let k = 0; k < strands; k++) {
      const len = 1.5 + rnd() * 1.3,
        zs = zc + inward * (-0.45 + (k / (strands - 1)) * 0.7),
        ph = rnd() * 6.28;
      let prev = [X, yc - 0.3, zs];
      for (let b = 1; b <= beads; b++) {
        const t = b / beads,
          p = [X + Math.sin(ph + t * 9) * 0.04, yc - 0.3 - t * len, zs + Math.sin(ph + t * 7) * 0.1 - inward * t * 0.25];
        // The wire is under a pixel on phones; only the beads are drawn there.
        if (!mobile) addLight(rod(prev, p, 0.008, 3), [0.9, 0.92, 1.0]);
        const bead = new T.OctahedronGeometry(mobile ? 0.045 : 0.035, 0);
        bead.translate(...p);
        addLight(bead, LIGHT.strand, rnd());
        prev = p;
      }
    }
  }

  // --- Red bows and spiral ribbons on both faces of each leg --------------
  const ribbon = (z, y0, y1, turns, r, w) => {
    const per = mobile ? 6 : 10,
      n = Math.round(turns * per),
      pos = [],
      idx = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        a = t * turns * Math.PI * 2,
        y = y1 - t * (y1 - y0);
      for (const dy of [-w / 2, w / 2]) pos.push(X + Math.cos(a) * r, y + dy - Math.sin(a * 0.5) * 0.02, z + Math.sin(a) * r);
    }
    // Descending helix with angle rising: wind so the strip faces outwards.
    for (let i = 0; i < n; i++) {
      const l0 = i * 2,
        u0 = l0 + 1,
        l1 = l0 + 2,
        u1 = l0 + 3;
      idx.push(l0, u0, l1, u0, u1, l1);
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    addSolid(g, COL.red, EM.red);
  };
  const bow = (z, y, side) => {
    const fx = X + side * (TW / 2 + 0.08);
    const seg = mobile ? [4, 8] : [6, 12];
    for (const s of [-1, 1]) {
      const loop = new T.TorusGeometry(0.27, 0.12, seg[0], seg[1]);
      loop.scale(1, 0.78, 0.5);
      loop.rotateZ(s * 0.5);
      loop.rotateY(Math.PI / 2);
      loop.translate(fx, y + 0.1, z + s * 0.3);
      addSolid(loop, COL.red, EM.red);
      const tail = new T.BoxGeometry(0.03, 0.75, 0.16);
      tail.rotateX(s * 0.38);
      tail.translate(fx, y - 0.38, z + s * 0.17);
      addSolid(tail, COL.redDark, EM.red);
    }
    const knot = new T.SphereGeometry(0.12, seg[0] + 2, seg[0]);
    knot.scale(0.8, 1, 1);
    knot.translate(fx, y, z);
    addSolid(knot, COL.redDark, EM.red);
  };
  for (const z of LEG_Z) {
    for (const side of [1, -1]) bow(z, 3.7, side);
    ribbon(z, 0.45, 3.45, 4.5, 0.38, 0.13);
  }

  // --- Potted firs by the feet, bridge side -------------------------------
  const fir = (x, z) => {
    const cw = 1.1,
      ch = 0.6;
    box(x, ch / 2, z, cw, ch, cw, COL.crate, EM.wood);
    for (const y of [0.16, 0.44]) box(x, y, z, cw + 0.03, 0.035, cw + 0.03, COL.crateDark, EM.wood);
    box(x, ch - 0.02, z, cw - 0.12, 0.04, cw - 0.12, COL.soil, EM.none);
    const trunk = new T.CylinderGeometry(0.05, 0.07, 0.5, 5, 1, true);
    trunk.translate(x, ch + 0.2, z);
    addSolid(trunk, COL.trunk, EM.none);
    const tiers = mobile ? 4 : 5,
      seg = mobile ? 7 : 10;
    for (let t = 0; t < tiers; t++) {
      const k = t / tiers,
        r = 0.78 * (1 - k * 0.78),
        y = ch + 0.3 + k * 1.55,
        hh = 0.95 - k * 0.3;
      const cone = new T.CylinderGeometry(0, r, hh, seg, 1, true);
      cone.rotateY(rnd() * 6.28);
      cone.translate(x, y + hh / 2, z);
      addSolid(cone, t % 2 ? COL.needleTip : COL.needle, 0.03);
    }
  };
  fir(X + 1.6, LEG_Z[0] + 1.55);
  fir(X + 1.6, LEG_Z[1] - 1.55);

  // Floodlit paving under the portal.
  {
    const g = new T.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    g.scale(9, 1, 15);
    const uv = g.attributes.uv,
      R = REG.halo;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (R[0] + uv.getX(i) * R[2]) / 1024, 1 - (R[1] + (1 - uv.getY(i)) * R[3]) / 1024);
    g.translate(X, 0.05, ZC);
    g.deleteAttribute("normal");
    fill(g, "color", [0.32, 0.32, 0.34], 3);
    glow.push(g);
  }

  // --- Merge into three meshes -----------------------------------------------
  const mk = (list, mat, name) => {
    const g = mergeGeometries(list);
    for (const p of list) p.dispose();
    const m = new T.Mesh(g, mat);
    m.name = name;
    root.add(m);
    return m;
  };
  const solidMesh = mk(solid, solidMat, "arch-solid");
  solidMesh.receiveShadow = true;
  mk(shine, lightMat, "arch-lights");
  mk(glow, glowMat, "arch-glow").renderOrder = 2;
  scene.add(root);

  const leg = (z) => prepare([X - 0.35, z - 0.35, X + 0.35, z - 0.35, X + 0.35, z + 0.35, X - 0.35, z + 0.35], { h: H });
  const footprints = LEG_Z.map(leg);

  // TRIM 37: past ~145 m the portal is a few pixels deep in the fog, so its
  // three draws stop there (they were drawn to 260 m).
  const far = mobile ? 135 : 145;
  return {
    footprints,
    root,
    update(dt, camera) {
      uTime.value += Math.min(dt, 0.1);
      if (camera) root.visible = Math.hypot(camera.position.x - X, camera.position.z - ZC) < far;
    },
  };
}
