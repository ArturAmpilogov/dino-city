#!/usr/bin/env node
// DC40 UI regression check, against a running dev server (vite, DEV handles
// window.__game / __arena). For London and Paris, at a desktop and a phone
// size, a solo dinosaur round:
//   1. intro: the river map (#lmap) is hidden and inert; Skip intro is the
//      element at its own centre (nothing stale over it);
//   2. play: the map shows, with a place;
//   3. frozen and snowed while swimming, then while riding: the HUD line,
//      the action button's title and its description never give Stomp advice
//      (the neutral timers instead); Jump out / Swim closer come back after;
//   4. pause, Retry round: the intro again, map hidden, blank, place reset;
//   5. end (rage 0): map hidden; Play again: intro again, map hidden;
//   6. a room's lobby phase (dc-phase "waiting"): map hidden.
//
//   node tools/check-dc40.mjs [base-url]      default http://127.0.0.1:5197/
//   PLAYWRIGHT=/path/to/node_modules/playwright node tools/check-dc40.mjs
//
// Needs Playwright (not a project dependency): `playwright` if it resolves,
// else the PLAYWRIGHT path. Exit 1 on any failure.

import { createRequire } from "node:module";

const base = process.argv[2] ?? "http://127.0.0.1:5197/";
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

// English Stomp advice must not show while swimming or riding.
const STOMP = /stomp/i;

async function run(browser, mapName, size) {
  const tag = `${mapName} ${size.width}x${size.height}`;
  const phone = size.width < 900;
  const page = await browser.newPage({ viewport: size, hasTouch: phone, isMobile: phone });
  page.setDefaultTimeout(60000);
  page.on("pageerror", (e) => check(false, `${tag}: page error`, e.message));
  await page.routeWebSocket(/.*/, () => {}).catch(() => {});
  await page.goto(`${base}?map=${mapName}&lang=en`);
  await page.waitForFunction(() => window.__game && !document.body.classList.contains("booting"));

  const mapState = () =>
    page.evaluate(() => {
      const m = document.getElementById("lmap");
      if (!m) return { exists: false, shown: false };
      const r = m.getBoundingClientRect();
      return {
        exists: true,
        shown: getComputedStyle(m).display !== "none" && r.width > 0,
        hidden: m.hidden,
        inert: m.inert,
        place: m.dataset.place ?? "",
        where: m.querySelector(".lmap-where")?.textContent ?? "",
      };
    });
  const skipClear = () =>
    page.evaluate(() => {
      const s = document.getElementById("skip");
      if (!s || s.hidden) return null;
      const r = s.getBoundingClientRect(),
        hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit === s || s.contains(hit) ? "" : hit?.id || hit?.className || hit?.tagName;
    });
  const introChecks = async (when) => {
    await page.waitForFunction(() => document.body.dataset.phase === "intro");
    await page.waitForTimeout(400);
    const m = await mapState();
    check(!m.shown && (!m.exists || (m.hidden && m.inert)), `${tag}: ${when} intro, map hidden and inert`, JSON.stringify(m));
    check(!m.place && !m.where, `${tag}: ${when} intro, stale place cleared`, JSON.stringify(m));
    const blocker = await skipClear();
    check(blocker === "" || blocker === null, `${tag}: ${when} intro, Skip intro not covered`, String(blocker));
  };
  const hud = () =>
    page.evaluate(() => {
      const a = document.getElementById("action");
      return {
        line: document.querySelector('#hud [data-kind]')?.textContent ?? "",
        hold: [...document.querySelectorAll("#hud *")].find((n) => n.dataset?.kind !== undefined)?.textContent ?? "",
        title: a?.title ?? "",
        why: document.getElementById("action-why")?.textContent ?? "",
        swim: a?.dataset.swim ?? "",
      };
    });
  const holdText = () =>
    page.evaluate(() => {
      const n = document.querySelector("#hud [data-kind]");
      return { kind: n?.dataset.kind ?? "", text: n?.textContent ?? "" };
    });
  const setDino = (props) =>
    page.evaluate((p) => {
      const s = __game.state;
      s.immuneUntil = 1e9;
      s.v.forEach((v) => (v.cool = 1e9));
      Object.assign(s.d, { s: 0, jump: null, cool: 0 }, p);
    }, props);

  await page.click("#play");
  await introChecks("first");
  await page.click("#skip");
  await page.waitForFunction(() => document.body.dataset.phase === "play" && __game.state.clock > 0.3);
  await page.evaluate(() => __game.refillTime?.());
  await page.waitForTimeout(500);
  {
    const m = await mapState();
    check(m.exists && !m.hidden && !m.inert && !!m.place, `${tag}: play, map live with a place`, JSON.stringify(m));
  }

  // Swimming: the middle of the river, level with the dinosaur's spawn.
  const river = await page.evaluate(() => __game.nav?.world?.river ?? null);
  check(!!river, `${tag}: nav.world.river present`);
  if (river) {
    await setDino({ x: (river.west + river.east) / 2, z: -20, roll: null });
    await page.waitForFunction(() => (__game.state.d.swimDepth ?? 0) > 1, null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(400);
    const before = await hud();
    check(!!before.swim, `${tag}: swimming, action shows Jump out or Swim closer`, before.swim);
    for (const [what, set] of [
      ["frozen", () => page.evaluate(() => (__game.state.frozenUntil = __game.state.clock + 4))],
      ["snowed", () => page.evaluate(() => {
        __game.state.frozenUntil = 0;
        __game.state.snowUntil = __game.state.clock + 4;
      })],
    ]) {
      await set();
      await page.waitForTimeout(500);
      const h = await holdText(),
        a = await hud();
      check(h.kind === what && !STOMP.test(h.text), `${tag}: ${what} swimming, line has no Stomp advice`, `${h.kind}: ${h.text}`);
      check(!STOMP.test(a.title) && !STOMP.test(a.why), `${tag}: ${what} swimming, button title and description`, `${a.title} | ${a.why}`);
    }
    await page.evaluate(() => {
      __game.state.frozenUntil = 0;
      __game.state.snowUntil = 0;
    });
    await page.waitForTimeout(500);
    const after = await hud();
    check(!!after.swim && !after.title, `${tag}: thawed, Jump out back, no frozen title`, `${after.swim} | ${after.title}`);
  }

  // Riding: onto the minibus, then snowed and frozen.
  const bus = await page.evaluate(() => __game.state.rollers.find((r) => r.k === "minibus"));
  if (bus) {
    await setDino({ x: bus.x, z: bus.z, a: bus.a, roll: null });
    await page.waitForFunction(() => __game.state.d.roll?.k, null, { timeout: 8000 }).catch(() => {});
    const riding = await page.evaluate(() => !!__game.state.d.roll?.k);
    check(riding, `${tag}: mounted the minibus`);
    if (riding) {
      await page.evaluate(() => (__game.state.snowUntil = __game.state.clock + 4));
      await page.waitForTimeout(500);
      let h = await holdText();
      check(h.kind === "snowed" && !STOMP.test(h.text), `${tag}: snowed riding, no Stomp advice`, h.text);
      await page.evaluate(() => (__game.state.frozenUntil = __game.state.clock + 4));
      await page.waitForTimeout(500);
      h = await holdText();
      check(h.kind === "frozen" && !STOMP.test(h.text), `${tag}: frozen riding, Dismount line kept`, h.text);
      await page.evaluate(() => {
        __game.state.frozenUntil = 0;
        __game.state.snowUntil = 0;
      });
    }
  }

  // Pause, Retry round.
  if (!phone) {
    await page.keyboard.press("Escape");
    await page.waitForSelector("#retry", { state: "visible" });
    await page.click("#retry");
    await introChecks("retry");
    await page.click("#skip");
    await page.waitForFunction(() => document.body.dataset.phase === "play");
  }

  // End, then Play again.
  await page.evaluate(() => (__game.state.rage = 0));
  await page.waitForFunction(() => document.body.classList.contains("ended"));
  await page.waitForTimeout(300);
  {
    const m = await mapState();
    check(!m.shown, `${tag}: end screen, map hidden`, JSON.stringify(m));
  }
  await page.waitForSelector("#end-replay", { state: "visible" });
  await page.click("#end-replay");
  await introChecks("replay");

  // A room's lobby: the same gate (simulated phase; no PeerJS needed).
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("dc-phase", { detail: { phase: "waiting" } })));
  await page.waitForTimeout(200);
  {
    const m = await mapState();
    check(!m.shown && (!m.exists || m.hidden), `${tag}: room lobby, map hidden`, JSON.stringify(m));
  }
  await page.close();
}

const browser = await chromium.launch({
  channel: process.env.PW_CHANNEL ?? "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  for (const mapName of ["london", "paris"])
    for (const size of [
      { width: 1440, height: 780 },
      { width: 844, height: 376 },
    ])
      await run(browser, mapName, size);
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} failure(s)` : "\nOK");
process.exit(failures ? 1 : 0);
