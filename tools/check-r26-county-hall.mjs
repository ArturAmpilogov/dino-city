// R26 HALL regression: node tools/check-r26-county-hall.mjs
// County Hall by the London Eye is a staged landmark ("london-county-hall"),
// headless through Vite's SSR loader:
//   1. london-city.js gives exactly one footprint for it (the old hero box,
//      now breakable): kioskId, smashable, setLandmarkHits/setSmashed clamp,
//      ignore repeats, step `top` and the river mirror, and a retry (0,
//      false) restores both; the Festival Hall still works the same way.
//   2. no other London footprint (city, festive, bank chalets) overlaps it,
//      so nothing keeps blocking once it falls; the Eye walk in front
//      (x 150..177) and the north end (z < -84) hold no County Hall collider.
//   3. london-bank.js (desktop and phone): stage 0 looks as before (no
//      damage or rubble vertex drawn, every building vertex in place, signs
//      shown); 1 and 2 add damage, 2 drops the turret and central roof; 3
//      hides the whole building, signs and its shadow massing and shows a
//      low heap inside the footprint; stage changes add no draw calls; a
//      retry back to 0 restores every original vertex.
// The in-game landings, collision, minimap and retry run in
// tools/check-dc42-sim.mjs (needs a dev server and Playwright).
import { createServer } from "vite";

const root = new URL("..", import.meta.url).pathname;
let bad = 0;
const ok = (cond, msg) => {
  console.log((cond ? "ok   " : "FAIL ") + msg);
  if (!cond) bad++;
};

// Just enough canvas for the city's and the bank's textures.
const ctx = new Proxy(
  {},
  {
    get: (t, k) =>
      k === "createImageData"
        ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h })
        : k === "getImageData"
          ? (x, y, w = 1, h = 1) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h })
        : k === "measureText"
          ? () => ({ width: 10 })
          : typeof k === "string" && k.startsWith("create")
            ? () => ({ addColorStop() {} })
            : () => {},
    set: () => true,
  },
);
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
globalThis.window ??= globalThis;
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

const vite = await createServer({
  root,
  logLevel: "error",
  server: { middlewareMode: true, hmr: false },
  appType: "custom",
});
try {
  const load = (p) => vite.ssrLoadModule(p);
  const T = await load("three");
  const city = await load("/london-city.js");
  const bank = await load("/london-bank.js");
  const BOX = city.HERO_BOXES["county-hall"];
  const [X0, X1, Z0, Z1] = BOX;
  const TURRET = [202, -30]; // london-bank.js turret(): CX + CR + 15, CZ

  // ---- 1. the footprint and its stages ---------------------------------------
  const world = city.buildLondon(new T.Scene(), false);
  const inBox = (b, x0, x1, z0, z1) => {
    const p = b.p ?? [];
    let mx = Infinity,
      Mx = -Infinity,
      mz = Infinity,
      Mz = -Infinity;
    for (let i = 0; i < p.length; i += 2) {
      mx = Math.min(mx, p[i]);
      Mx = Math.max(Mx, p[i]);
      mz = Math.min(mz, p[i + 1]);
      Mz = Math.max(Mz, p[i + 1]);
    }
    return Mx > x0 && mx < x1 && Mz > z0 && mz < z1;
  };
  const county = world.footprints.filter((b) => b.kioskId === city.COUNTY_ID);
  ok(city.COUNTY_ID === "london-county-hall", "County Hall id is london-county-hall");
  ok(county.length === 1, `one County Hall footprint (${county.length})`);
  const foot = county[0];
  ok(!!foot?.smashable && typeof foot.setLandmarkHits === "function" && typeof foot.setSmashed === "function", "it is a smashable landmark with the builder contract");
  ok(foot && Math.abs(foot.x - (X0 + X1) / 2) < 1e-6 && Math.abs(foot.z - (Z0 + Z1) / 2) < 1e-6 && foot.h === BOX[4], "same box and height as the old fixed outline");
  const others = world.footprints.filter((b) => b !== foot && inBox(b, X0, X1, Z0, Z1));
  ok(others.length === 0, `no other London-city footprint overlaps it (${others.map((b) => b.name ?? b.kioskId ?? "?").join(", ")})`);
  const hallFoot = world.footprints.filter((b) => b.kioskId === city.HALL_ID);
  ok(hallFoot.length === 1 && hallFoot[0].smashable, "the Festival Hall keeps its one breakable footprint");

  const seen = [];
  city.attachCountyHall((s) => seen.push(s));
  ok(seen.join() === "0", "attaching hands over stage 0");
  const mirror = () => [...city.COUNTY_MIRROR.value.toArray()];
  const top0 = foot.top,
    m0 = mirror();
  foot.setLandmarkHits(1);
  foot.setLandmarkHits(1);
  ok(city.countyHallStage() === 1 && seen.join() === "0,1", `hit 1 is stage 1, a repeat is ignored (${seen})`);
  foot.setLandmarkHits(2);
  ok(foot.top < top0 && mirror()[0] < m0[0] && mirror()[1] < m0[1], `hit 2 lowers top ${top0}->${foot.top} and the mirror ${m0}->${mirror()}`);
  foot.setLandmarkHits(3);
  foot.setSmashed(true);
  ok(city.countyHallStage() === 3 && foot.top <= 4.5 && mirror()[1] === 0, `smashed: stage 3, top ${foot.top}, unlit mirror ${mirror()}`);
  foot.setLandmarkHits(99);
  foot.setLandmarkHits("x");
  ok(city.countyHallStage() === 3, "nonsense hits leave the fallen building down");
  foot.setLandmarkHits(0);
  foot.setSmashed(false);
  ok(city.countyHallStage() === 0 && foot.top === top0 && mirror().join() === m0.join(), "retry (0, false) restores stage, top and mirror");
  // a hit taken before the bank module lands is handed over on attach
  foot.setLandmarkHits(2);
  const late = [];
  city.attachCountyHall((s) => late.push(s));
  ok(late.join() === "2", `a late view gets the current stage (${late})`);
  foot.setLandmarkHits(0);

  // ---- 2. bank colliders: none in County Hall, none on the Eye walk ---------
  const scene = new T.Scene();
  const built = bank.buildBank(scene, false);
  const bankIn = built.footprints.filter((b) => inBox(b, X0, X1, Z0, Z1));
  ok(bankIn.length === 0, `no bank footprint inside County Hall (${bankIn.length})`);
  const walk = [...built.footprints, ...world.footprints].filter((b) => b !== foot && inBox(b, 150, X0, -100, Z1));
  ok(walk.length === 0, `no collider on the Eye walk in front (${walk.map((b) => b.name ?? b.kioskId).join(", ")})`);
  // the 8 m lane along the north end, from the Eye walk to the back (the
  // Jubilee festive chalets start 11 m further north)
  const northEnd = [...built.footprints, ...world.footprints].filter((b) => b !== foot && inBox(b, 150, X1, Z0 - 8, Z0));
  ok(northEnd.length === 0, `no collider along the north end (${northEnd.map((b) => b.name ?? b.kioskId).join(", ")})`);

  // ---- 3. the bank's stage view --------------------------------------------
  for (const mobile of [false, true]) {
    const tag = mobile ? "phone" : "desktop";
    const sc = new T.Scene();
    // a fresh module state per build: the view attaches to the shared city
    // landmark, so the last build is the one driven below
    bank.buildBank(sc, mobile);
    const g = sc.getObjectByName("london-bank");
    const parts = g.userData.countyParts,
      stage = g.userData.countyStage;
    ok(Array.isArray(parts) && parts.length >= 6 && stage() === 0, `${tag}: County Hall parts recorded (${parts?.length}), stage 0`);
    const byName = {};
    g.traverse((o) => {
      if (o.geometry?.attributes?.position) byName[o.name.replace("bank-", "")] = o.geometry;
    });
    const draws = g.children.length;
    const snap = {};
    for (const [k, geo] of Object.entries(byName)) snap[k] = geo.attributes.position.array.slice();
    // vertices of the parts shown at a stage (range per accumulator name)
    // turret: max over its axis (the pavilions' cupolas stand to 41 m);
    // out: damage and rubble vertices beyond the footprint (the standing
    // pavilions and end bays have always stood 1.2 m proud of it)
    const verts = (on) => {
      let shown = 0,
        hidden = 0,
        max = -Infinity,
        turret = -Infinity,
        out = 0;
      for (const pc of parts) {
        const vis = on >= pc.from && on < pc.to;
        for (const [k, [v0, v1]] of Object.entries(pc.r)) {
          const a = byName[k === "hallSign" ? "hall-sign" : k]?.attributes.position.array;
          if (!a) continue;
          for (let v = v0; v < v1; v++) {
            const y = a[v * 3 + 1];
            if (y === -40) hidden++;
            else shown++;
            if (vis && y !== -40 && k !== "shadow") {
              max = Math.max(max, y);
              const x = a[v * 3],
                z = a[v * 3 + 2];
              if (Math.hypot(x - TURRET[0], z - TURRET[1]) < 6) turret = Math.max(turret, y);
              if (pc.from > 0 && (x < X0 - 2.5 || x > X1 + 1 || z < Z0 - 2 || z > Z1 + 1)) out++;
            }
          }
        }
      }
      return { shown, hidden, max, turret, out };
    };
    const signs = g.children.filter((m) => m.name === "bank-letters" || m.name === "bank-arch-sign");
    ok(signs.length >= 2 && signs.every((m) => m.visible), `${tag}: County Hall lettering and arch signs shown (${signs.length})`);
    // stage 0: every part with from 0 is in place, every later part hidden
    const misplaced = parts.filter((pc) => pc.from > 0).some((pc) => Object.entries(pc.r).some(([k, [v0, v1]]) => {
      const a = byName[k]?.attributes.position.array;
      for (let v = v0; v < v1; v++) if (a && a[v * 3 + 1] !== -40) return true;
      return false;
    }));
    ok(!misplaced, `${tag}: stage 0 draws no damage or rubble`);
    const view = (s) => foot.setLandmarkHits(s);
    view(1);
    const s1 = verts(1);
    ok(stage() === 1 && s1.out === 0, `${tag}: stage 1 shows damage, all near the building (${s1.out} outside)`);
    view(2);
    const s2 = verts(2);
    ok(s1.turret > 50, `${tag}: stage 1 keeps the turret (${s1.turret.toFixed(1)} m)`);
    ok(stage() === 2 && s2.turret < 34 && s2.out === 0, `${tag}: stage 2 drops the turret (${s2.turret.toFixed(1)} m over its axis), damage stays near the building`);
    view(3);
    foot.setSmashed(true);
    const s3 = verts(3);
    ok(stage() === 3 && s3.max <= 8 && s3.out === 0, `${tag}: stage 3 is a low heap (top ${s3.max.toFixed(1)} m) inside the footprint (${s3.out} outside)`);
    ok(signs.every((m) => !m.visible), `${tag}: signs gone with the building`);
    const shadowOn = parts.filter((pc) => pc.r.shadow && 3 >= pc.from && 3 < pc.to);
    ok(shadowOn.length === 0, `${tag}: no County Hall shadow massing on the rubble`);
    ok(g.children.length === draws, `${tag}: no meshes added by the stages (${draws})`);
    // the Festival Hall is untouched by County Hall's stage
    ok(g.userData.hallStage() === 0, `${tag}: Festival Hall still standing`);
    foot.setLandmarkHits(0);
    foot.setSmashed(false);
    let same = true;
    for (const [k, geo] of Object.entries(byName)) {
      const a = geo.attributes.position.array,
        b = snap[k];
      if (a.length !== b.length || a.some((v, i) => v !== b[i])) {
        same = false;
        console.log(`  differs: ${k}`);
      }
    }
    ok(stage() === 0 && same && signs.every((m) => m.visible), `${tag}: retry restores every vertex and sign`);
  }
} finally {
  await vite.close();
}
console.log(bad ? `${bad} failure(s)` : "all passed");
process.exit(bad ? 1 : 0);
