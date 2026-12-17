#!/usr/bin/env node
// DC42 SIM regression check: the breakable landmarks ("yerevan-tree" on the
// Yerevan map, "london-hall" and R26 "london-county-hall" on ?map=london),
// against a running dev server
// (vite, DEV exposes window.__game). For each, solo dinosaur:
//   1. three landings from three different sides, the dinosaur walked up
//      against the footprint facing into it (nose to the wall), each take one
//      section: landmarkHits 1, 2, 3, sectionsDown +1 each, never stompMiss;
//   2. after the third: the id is in smashedKiosks, its footprints leave
//      collision (valid() inside), the hall counts one building levelled and
//      the tree none, the builder saw setLandmarkHits(1..3) and
//      setSmashed(true), and no kioskSmash debris event went out for it;
//   3. a fourth landing there adds nothing;
//   4. retry() restores it: hits 0, not smashed, collision back,
//      setLandmarkHits(0) and setSmashed(false).
// R26 HALL, County Hall only: once down, nothing blocks a giant inside its
// footprint, on the Eye walk in front of it or along its north end except
// the Eye's own legs; and a host snapshot (state.landmarkHits and
// smashedKiosks as a guest receives them) shows stage 2, then 3 with the
// collision gone, then 0 again.
// The builder must register the real footprint (no synthetic stand-in); the
// run fails without it. Darts and hoses cannot freeze the dinosaur during the
// check, and every wait polls on a timer (not rAF) so a slow renderer only
// slows it down.
//
//   node tools/check-dc42-sim.mjs [base-url]      default http://127.0.0.1:5207/
//   PLAYWRIGHT=/path/to/node_modules/playwright node tools/check-dc42-sim.mjs
//
// Needs Playwright (not a project dependency). Exit 1 on any failure.
import { createRequire } from "node:module";

const base = process.argv[2] ?? "http://127.0.0.1:5207/";
let pw;
try {
  pw = await import("playwright");
} catch {
  if (!process.env.PLAYWRIGHT) {
    console.error("Playwright not found: set PLAYWRIGHT to its package folder.");
    process.exit(2);
  }
  pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT);
}
const { chromium } = pw;

let failures = 0;
const check = (ok, what, extra = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${extra ? "  " + extra : ""}`);
};

async function skipIntro(page) {
  await page.waitForFunction(() => {
    const b = document.getElementById("skip");
    return document.body.dataset.phase === "play" || (!!b && !b.hidden && b.getBoundingClientRect().width > 0);
  });
  if (await page.evaluate(() => document.body.dataset.phase !== "play")) await page.click("#skip", { timeout: 3000 }).catch(() => {});
  await page.waitForFunction(() => document.body.dataset.phase === "play");
}

// Timer polling: rAF polling crawls when frames are slow.
const POLL = { polling: 100, timeout: 60000 };

async function run(browser, map, id, building) {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.setDefaultTimeout(90000);
  page.on("pageerror", (e) => check(false, `${id}: page error`, e.message));
  await page.routeWebSocket(/.*/, () => {}).catch(() => {});
  // LANG-URL: no ?map now opens London, so Yerevan is named explicitly.
  await page.goto(`${base}?map=${map === "" ? "yerevan" : map}&lang=en`);
  await page.waitForFunction(() => window.__game && !document.body.classList.contains("booting"));
  await page.selectOption("#role", "dino");
  await page.click("#play");
  await skipIntro(page);
  // The async builders (the hall) register their footprints after load.
  const found = await page
    .waitForFunction((id) => __game.fixed.some((b) => b.kioskId === id), id, POLL)
    .then(() => true, () => false);
  check(found, `${id}: footprint from builder`);
  if (!found) {
    await page.close();
    return;
  }
  await page.evaluate((id) => {
    // No dart or hose freeze holds the stomp back, and the round never runs
    // out: re-applied on a timer and on every frame.
    window.__noFreeze = () => {
      __game.refillTime?.();
      const s = __game.state;
      s.rage = 100;
      s.hold = 0;
      s.immuneUntil = 1e9;
      s.frozenUntil = 0;
    };
    setInterval(__noFreeze, 100);
    const frame = () => {
      __noFreeze();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    __noFreeze();
    const blocks = __game.fixed.filter((b) => b.kioskId === id);
    // Spy on the builder contract.
    window.__calls = [];
    for (const b of blocks) {
      const hits = b.setLandmarkHits,
        smashed = b.setSmashed;
      b.setLandmarkHits = function (n) {
        __calls.push(["hits", n]);
        return hits?.call(this, n);
      };
      b.setSmashed = function (on) {
        __calls.push(["smashed", on]);
        return smashed?.call(this, on);
      };
    }
  }, id);

  // Walks the dinosaur in from `side` (radians round the footprint's centre)
  // until its body or head meets the footprint, facing into it, as walk()
  // would stop it; returns the pose or null.
  const approach = (side) =>
    page.evaluate(
      ([id, side]) => {
        const g = __game,
          blocks = g.fixed.filter((b) => b.kioskId === id),
          b = blocks.reduce((m, q) => (q.area > m.area ? q : m)),
          a = side + Math.PI; // facing back towards the centre
        let best = null;
        // Outward from the centre: the first stance clear of every block
        // with the head clear too is where walk() would have stopped. Out to
        // 80 m: the hall's north and south walls sit 44.5 m (31 + 13.5) out,
        // County Hall's 56 m plus the body and head.
        for (let r = 0; r < 80 && !best; r += 0.25) {
          const x = b.x + Math.sin(side) * r,
            z = b.z + Math.cos(side) * r;
          if (g.valid(x, z, 2, true) && g.headDepth(x, z, a) === 0) best = { x, z, a };
        }
        if (!best) return null;
        Object.assign(g.state.d, best, { s: 0, roll: null });
        return best;
      },
      [id, side],
    );
  const stompOnce = async () => {
    const before = await page.evaluate(() => (__noFreeze(), __game.state.d.jump?.id ?? 0));
    await page.waitForFunction(() => (__noFreeze(), !(__game.state.d.cool > 0) && (!__game.state.d.jump || __game.state.d.jump.done)), null, POLL);
    // Press until the jump starts: one keydown can fall between frames.
    const deadline = Date.now() + 60000;
    let started = false;
    while (!started && Date.now() < deadline) {
      await page.evaluate(() => __noFreeze());
      await page.keyboard.down(" ");
      started = await page
        .waitForFunction((b) => (__game.state.d.jump?.id ?? 0) > b, before, { polling: 100, timeout: 3000 })
        .then(() => true, () => false);
      await page.keyboard.up(" ");
    }
    if (!started) throw new Error("stomp did not start within 60 s");
    await page.waitForFunction(() => __game.state.d.jump?.done, null, POLL);
    // Events from that landing (same clock stamp as its "land").
    return page.evaluate(() => {
      const ev = __game.state.events,
        land = [...ev].reverse().find((e) => e.type === "land");
      return ev.filter((e) => land && e.t === land.t).map((e) => ({ type: e.type, id: e.id, hits: e.hits }));
    });
  };
  const counts = () =>
    page.evaluate((id) => ({ hits: __game.landmarkHits(id), sections: __game.sectionsDown(), levelled: __game.levelled(), smashed: (__game.state.smashedKiosks ?? []).includes(id) }), id);

  const start = await counts();
  const sides = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
  let hitSide = 0;
  for (let k = 0; k < 3; k++) {
    let pose = null;
    while (!pose && hitSide < sides.length) pose = await approach(sides[hitSide++]);
    if (!pose) {
      check(false, `${id}: no side to approach for landing ${k + 1}`);
      break;
    }
    const ev = await stompOnce(),
      now = await counts();
    const types = ev.map((e) => e.type);
    check(
      now.hits === k + 1 && now.sections === start.sections + k + 1 && !types.includes("stompMiss") && types.includes("landmarkHit"),
      `${id}: landing ${k + 1} nose-in from side ${(sides[hitSide - 1] * 180 / Math.PI).toFixed(0)}°`,
      JSON.stringify({ ...now, types }),
    );
    if (k === 2)
      check(!ev.some((e) => e.type === "kioskSmash"), `${id}: no generic kiosk debris on the fall`);
  }
  const after = await counts();
  check(after.smashed, `${id}: in smashedKiosks after three`);
  check(after.levelled === start.levelled + (building ? 1 : 0), `${id}: levelled ${building ? "+1 (building)" : "+0 (not a building)"}`, `${start.levelled} -> ${after.levelled}`);
  const clear = await page.evaluate((id) => __game.fixed.filter((b) => b.kioskId === id).every((b) => __game.valid(b.x, b.z, 0.5)), id);
  check(clear, `${id}: collision cleared at its footprint`);
  if (id === "london-county-hall") {
    // A 3 m grid over the footprint, the walk in front (x 160..177) and the
    // north end's lane (z -92..-84); a giant (r 2) must stand everywhere but
    // the Eye legs' footings at x 175, z -45 +- 10.5 and the river. It stops
    // at x 247: east of that stands Two Southbank Place (OSM block, x 250..293,
    // z -102..-83), its own breakable building.
    const blocked = await page.evaluate((id) => {
      const g = __game,
        out = [];
      for (let x = 161; x <= 247; x += 3)
        for (let z = -92; z <= 26; z += 3) {
          if (Math.hypot(x - 175, z + 55.5) < 5 || Math.hypot(x - 175, z + 34.5) < 5) continue;
          if (!g.valid(x, z, 2, true)) {
            const by = g.fixed.filter((b) => b.kioskId !== id && x > b.minX - 2 && x < b.maxX + 2 && z > b.minZ - 2 && z < b.maxZ + 2).map((b) => b.kioskId ?? b.name ?? "fixed");
            out.push(`${x},${z}:${by.join("+") || "other"}`);
          }
        }
      return out;
    }, id);
    check(blocked.length === 0, `${id}: no leftover blocker in, in front of or north of the rubble`, blocked.slice(0, 12).join(" "));
  }
  if (map) {
    const onMap = await page.evaluate((id) => __game.navWorld?.fixed.some((b) => b.kioskId === id), id);
    check(!onMap, `${id}: gone from the minimap's fixed shapes`);
  }
  let calls = await page.evaluate(() => __calls.splice(0));
  check(
    [1, 2, 3].every((n) => calls.some((c) => c[0] === "hits" && c[1] === n)) && calls.some((c) => c[0] === "smashed" && c[1] === true),
    `${id}: builder got setLandmarkHits 1..3 and setSmashed(true)`,
    JSON.stringify(calls),
  );
  // A fourth landing on the wreck scores nothing for it.
  const back = await page.evaluate((id) => {
    const b = __game.fixed.find((q) => q.kioskId === id);
    Object.assign(__game.state.d, { x: b.x, z: b.z });
    return true;
  }, id);
  if (back) {
    await stompOnce();
    const four = await counts();
    check(four.hits === 3 && four.sections === after.sections, `${id}: a fourth landing adds nothing`, JSON.stringify(four));
  }
  // Retry restores it.
  await page.evaluate(() => __game.retry());
  await page.waitForFunction((id) => __game.landmarkHits(id) === 0 && !(__game.state.smashedKiosks ?? []).includes(id), id, POLL);
  await page.waitForTimeout(300);
  const restored = await page.evaluate((id) => __game.fixed.filter((b) => b.kioskId === id).some((b) => b.h && !__game.valid(b.x, b.z, 0.5)), id);
  check(restored, `${id}: retry restores collision`);
  calls = await page.evaluate(() => __calls.splice(0));
  check(calls.some((c) => c[0] === "hits" && c[1] === 0) && calls.some((c) => c[0] === "smashed" && c[1] === false), `${id}: retry calls setLandmarkHits(0), setSmashed(false)`, JSON.stringify(calls));
  if (id === "london-county-hall") {
    // A guest takes the host's state whole; syncKiosks shows it each frame.
    // Its stage from the footprint's top (london-city.js: 30, 30, 22, 4);
    // a page-side import() may be a fresh module instance after an HMR edit.
    const stageOf = () => page.evaluate((id) => ({ 30: 0, 22: 2, 4: 3 })[__game.fixed.find((b) => b.kioskId === id)?.top] ?? -1, id);
    const blocks = () => page.evaluate((id) => __game.fixed.filter((b) => b.kioskId === id).some((b) => !__game.valid(b.x, b.z, 0.5)), id);
    await page.evaluate((id) => (__game.state.landmarkHits = { ...(__game.state.landmarkHits ?? {}), [id]: 2 }), id);
    await page.waitForTimeout(400);
    const s2 = await stageOf();
    check(s2 === 2 && (await blocks()), `${id}: snapshot at 2 hits shows stage 2, still solid`, `stage ${s2}`);
    await page.evaluate((id) => {
      __game.state.landmarkHits = { ...__game.state.landmarkHits, [id]: 3 };
      __game.state.smashedKiosks = [...(__game.state.smashedKiosks ?? []), id];
    }, id);
    await page.waitForTimeout(400);
    const s3 = await stageOf();
    check(s3 === 3 && !(await blocks()), `${id}: snapshot at 3 hits shows the rubble, collision gone`, `stage ${s3}`);
    await page.evaluate(() => __game.retry());
    await page.waitForFunction((id) => __game.landmarkHits(id) === 0, id, POLL);
    await page.waitForTimeout(400);
    check((await stageOf()) === 0 && (await blocks()), `${id}: retry after a snapshot stands it again`);
  }
  await page.close();
}

// CHROME: an explicit browser binary when Playwright's own is not installed.
// No forced SwiftShader: the GPU stays in use, software only as a fallback.
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
const only = process.env.ONLY;
for (const [map, id, building] of [["", "yerevan-tree", false], ["london", "london-hall", true], ["london", "london-county-hall", true]].filter((r) => !only || r[1] === only))
  try {
    await run(browser, map, id, building);
  } catch (error) {
    check(false, `${id}: run`, error.message.split("\n")[0]);
  }
await browser.close();
console.log(failures ? `${failures} failure(s)` : "all passed");
process.exit(failures ? 1 : 0);
