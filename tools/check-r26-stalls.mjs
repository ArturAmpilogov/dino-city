// R26 STALLS regression: node tools/check-r26-stalls.mjs
// Yerevan's New Year fair huts and street kiosks (street-life.js) are stomp
// targets on the fixed-kiosk plumbing: a trigger-only outline each with a
// stable "yerevan-hut-" / "yerevan-kiosk-" id and setSmashed(on), registered
// by arena.js and scored by game.js as a kiosk (KIOSK_PTS once, no section).
// A walk-through still only squashes a prop locally.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

// STALL_IDS=1: print the first build's ids and stop (a fresh page each).
const IDS_ONLY = process.env.STALL_IDS === "1";

const root = new URL("..", import.meta.url).pathname;
let bad = 0;
const ok = (cond, msg) => {
  console.log((cond ? "ok   " : "FAIL ") + msg);
  if (!cond) bad++;
};

// Just enough canvas for the atlas.
const ctx = new Proxy(
  {},
  {
    get: (t, k) =>
      k === "getImageData"
        ? () => ({ data: new Uint8ClampedArray(4) })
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

// ---- 1. Wiring in game.js and arena.js -----------------------------------
if (!IDS_ONLY) {
  const game = readFileSync(new URL("../game.js", import.meta.url), "utf8");
  const grab = (name) => {
    const m = game.match(new RegExp(`const ${name} = [\\s\\S]*?;\\n`));
    if (!m) throw new Error("missing " + name);
    return m[0];
  };
  const { isTreeId, isKioskId } = new Function(
    "MARKET_PREFIX",
    grab("isTreeId") + grab("isKioskId") + "return { isTreeId, isKioskId };",
  )("paris-market-");
  ok(isKioskId("yerevan-hut-123_-456"), "a fair hut id is a kiosk (5 points)");
  ok(isKioskId("yerevan-kiosk--379_228"), "a street kiosk id is a kiosk (5 points)");
  ok(!isKioskId("yerevan-tree") && !isTreeId("yerevan-hut-1_2"), "the New Year tree stays a landmark, a hut is no tree");
  ok(/"yerevan-tree": \{ building: false \}/.test(game), "the tree landmark is unchanged");
  const arena = readFileSync(new URL("../arena.js", import.meta.url), "utf8");
  ok(
    /streetLife = m\.createStreetLife[^\n]*\n[^\n]*\n\s*for \(const f of streetLife\?\.footprints \?\? \[\]\) addFootprint\(f\);/.test(arena),
    "arena.js registers street life's stall outlines in city.fixed",
  );
}

const vite = await createServer({
  root,
  logLevel: "error",
  server: { middlewareMode: true, hmr: false },
  appType: "custom",
});
try {
  const load = (p) => vite.ssrLoadModule(p);
  const T = await load("three");
  const F = await load("/footprint.js");
  const { createStreetLife } = await load("/street-life.js");
  const life = createStreetLife(new T.Scene(), { all: [] });
  if (IDS_ONLY) {
    console.log("IDS " + life.footprints.map((f) => f.kioskId).join(" "));
    await vite.close();
    process.exit(0);
  }
  const { huts, kiosks } = life.debug;
  const feet = life.footprints ?? [];
  const mesh = life.mesh;
  const m = new T.Matrix4(),
    sc = new T.Vector3();
  const scaleY = (s) => {
    mesh.getMatrixAt(s.instance, m);
    m.decompose(new T.Vector3(), new T.Quaternion(), sc);
    return sc.y;
  };
  const colourOf = (s) => {
    const c = new T.Color();
    mesh.getColorAt(s.instance, c);
    return c.r;
  };

  // ---- 2. One stable trigger outline per stall ------------------------------
  ok(huts.length > 0 && kiosks.length > 0, `stalls placed (${huts.length} huts, ${kiosks.length} kiosks)`);
  ok(feet.length === huts.length + kiosks.length, `one outline per stall (${feet.length})`);
  const ids = feet.map((f) => f.kioskId);
  ok(new Set(ids).size === ids.length, "ids are unique");
  ok(
    ids.every((id) => /^yerevan-(hut|kiosk)-(-?\d+)_(-?\d+)$/.test(id)),
    "ids are yerevan-hut-/yerevan-kiosk-<x10>_<z10>",
  );
  ok(feet.every((f) => f.trigger === true && f.walkable === true && f.h === 0), "outlines are trigger-only (no collision, routing or cover)");
  ok(feet.every((f) => typeof f.setSmashed === "function" && Number.isFinite(f.minX)), "outlines are prepared with setSmashed");
  const stalls = [...huts, ...kiosks];
  ok(
    stalls.every((o, i) => F.contains(feet[i], o.x, o.z) && feet[i].area > 7 && feet[i].area < 12),
    "each outline covers its own stall (about the propClear size)",
  );
  // Every page builds street life once; a fresh desktop page and a fresh
  // phone page (fewer stalls) agree on every id they share, so a host's
  // smashed list means the same stalls to its guests.
  const page = (phone) => {
    const out = execFileSync(
      process.execPath,
      [...(phone ? ["--import", "data:text/javascript,globalThis.matchMedia=()=>({matches:true})"] : []), fileURLToPath(import.meta.url)],
      { env: { ...process.env, STALL_IDS: "1" }, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    return out.split("\n").find((l) => l.startsWith("IDS "))?.slice(4).split(" ") ?? [];
  };
  const desk = page(false),
    phone = page(true);
  ok(desk.length === ids.length && desk.every((id) => ids.includes(id)), "a fresh desktop page builds the same ids");
  ok(phone.length > 0 && phone.length < desk.length && phone.every((id) => desk.includes(id)), `a phone page's ids (${phone.length}) are among the desktop's`);

  // ---- 3. Stomp reach from the QA spot (7 m, facing the stall) --------------
  // game.js reachAt: outline distance < STOMP_RADIUS (8.5) from the feet.
  for (const [o, f] of [[huts[0], feet[0]], [kiosks[0], feet[huts.length]]]) {
    const a = 0.7,
      x = o.x - Math.sin(a) * 7,
      z = o.z - Math.cos(a) * 7;
    ok(F.distance(f, x, z) < 8.5, `${f.kioskId} is in stomp reach from 7 m (${F.distance(f, x, z).toFixed(2)} m)`);
  }

  // ---- 4. setSmashed, walk squash, reset ------------------------------------
  const hut = huts[0].static,
    hutFoot = feet[0],
    kiosk = kiosks[0].static,
    kioskFoot = feet[huts.length];
  ok(Math.abs(scaleY(hut) - 1) < 1e-6, "hut starts upright");
  hutFoot.setSmashed(true);
  ok(scaleY(hut) < 0.15 && hut.crushed && hut.smashed, `stomped hut is flattened (y scale ${scaleY(hut).toFixed(2)})`);
  const flatColour = colourOf(hut);
  hutFoot.setSmashed(true);
  ok(scaleY(hut) < 0.15 && colourOf(hut) === flatColour, "setSmashed(true) again is idempotent");
  life.reset();
  ok(scaleY(hut) < 0.15, "the street's own reset keeps a stomped hut down");
  life(1 / 60, false, [{ x: huts[0].x, z: huts[0].z, r: 3 }]);
  ok(scaleY(hut) < 0.15 && colourOf(hut) === flatColour, "walking over a stomped hut leaves it as it is");
  hutFoot.setSmashed(false);
  ok(Math.abs(scaleY(hut) - 1) < 1e-6 && !hut.crushed && !hut.smashed, "setSmashed(false) (retry/snapshot) stands it up");

  // Walking still squashes a kiosk locally (no game state), and a later
  // stomp marks it smashed and flatter; the retry restores it.
  life(1 / 60, false, [{ x: kiosks[0].x, z: kiosks[0].z, r: 3 }]);
  const walked = scaleY(kiosk);
  ok(walked > 0.15 && walked < 0.3 && kiosk.crushed && !kiosk.smashed, `walking squashes a kiosk locally (y scale ${walked.toFixed(2)})`);
  kioskFoot.setSmashed(true);
  ok(scaleY(kiosk) < 0.15 && kiosk.smashed, "a stomp after the walk still smashes it");
  kioskFoot.setSmashed(false);
  ok(Math.abs(scaleY(kiosk) - 1) < 1e-6, "and the retry restores it");
  life(1 / 60, false, [{ x: kiosks[0].x, z: kiosks[0].z, r: 3 }]);
  life.reset();
  ok(Math.abs(scaleY(kiosk) - 1) < 1e-6 && !kiosk.crushed, "a walk-squashed kiosk comes back on the street reset");
} finally {
  await vite.close();
}
console.log(bad ? `${bad} failed` : "all ok");
process.exit(bad ? 1 : 0);
