#!/usr/bin/env node
// R26 STALLS live check, Yerevan, solo dinosaur, against a running dev
// server (vite DEV exposes window.__game and window.__life):
//   1. street life registers its fair hut and kiosk outlines in __game.fixed
//      as trigger-only kiosks (a giant still stands inside them);
//   2. Space from 7 m, facing a hut, then a kiosk (the QA reproduction):
//      +5 points each, the id joins smashedKiosks, a kioskSmash event with
//      pts 5, no building section, and the prop is drawn flattened;
//   3. a second landing there adds nothing;
//   4. retry() stands both up and clears them; a host snapshot (the ids in
//      smashedKiosks as a guest receives them) flattens them again.
//
//   node tools/check-r26-stalls-live.mjs [base-url]   default http://127.0.0.1:5207/
//   PLAYWRIGHT=/path/to/node_modules/playwright node tools/check-r26-stalls-live.mjs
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
let failures = 0;
const check = (ok, what, extra = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${extra ? "  " + extra : ""}`);
};
const POLL = { polling: 100, timeout: 60000 };

const browser = await pw.chromium.launch({ args: ["--enable-unsafe-swiftshader"], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.setDefaultTimeout(90000);
  page.on("pageerror", (e) => check(false, "page error", e.message));
  await page.routeWebSocket(/.*/, () => {}).catch(() => {});
  await page.goto(`${base}?map=yerevan&lang=en`);
  await page.waitForFunction(() => window.__game && !document.body.classList.contains("booting"));
  await page.selectOption("#role", "dino");
  await page.click("#play");
  await page.waitForFunction(() => {
    const b = document.getElementById("skip");
    return document.body.dataset.phase === "play" || (!!b && !b.hidden && b.getBoundingClientRect().width > 0);
  });
  if (await page.evaluate(() => document.body.dataset.phase !== "play")) await page.click("#skip", { timeout: 3000 }).catch(() => {});
  await page.waitForFunction(() => document.body.dataset.phase === "play");

  const found = await page
    .waitForFunction(() => __game.fixed.some((b) => /^yerevan-hut-/.test(b.kioskId ?? "")) && __game.fixed.some((b) => /^yerevan-kiosk-/.test(b.kioskId ?? "")), null, POLL)
    .then(() => true, () => false);
  check(found, "hut and kiosk outlines registered in fixed");
  if (!found) throw new Error("no stall outlines");
  const reg = await page.evaluate(() => {
    const st = __game.fixed.filter((b) => /^yerevan-(hut|kiosk)-/.test(b.kioskId ?? ""));
    return { n: st.length, life: __life.footprints.length, trig: st.every((b) => b.trigger), free: st.every((b) => __game.valid(b.x, b.z, 2, true)) };
  });
  check(reg.n === reg.life && reg.n > 0, `every street-life stall is registered once (${reg.n})`);
  check(reg.trig && reg.free, "outlines are trigger-only: a giant stands inside each");

  await page.evaluate(() => {
    window.__noFreeze = () => {
      __game.refillTime?.();
      const s = __game.state;
      s.rage = 100;
      s.hold = 0;
      s.immuneUntil = 1e9;
      s.frozenUntil = 0;
    };
    setInterval(__noFreeze, 100);
  });
  const stompOnce = async () => {
    const before = await page.evaluate(() => (__noFreeze(), __game.state.d.jump?.id ?? 0));
    await page.waitForFunction(() => (__noFreeze(), !(__game.state.d.cool > 0) && (!__game.state.d.jump || __game.state.d.jump.done)), null, POLL);
    const deadline = Date.now() + 60000;
    let started = false;
    while (!started && Date.now() < deadline) {
      await page.keyboard.down(" ");
      started = await page
        .waitForFunction((b) => (__game.state.d.jump?.id ?? 0) > b, before, { polling: 100, timeout: 3000 })
        .then(() => true, () => false);
      await page.keyboard.up(" ");
    }
    if (!started) throw new Error("stomp did not start within 60 s");
    await page.waitForFunction(() => __game.state.d.jump?.done, null, POLL);
    return page.evaluate(() => {
      const ev = __game.state.events,
        land = [...ev].reverse().find((e) => e.type === "land");
      return ev.filter((e) => land && e.t === land.t).map((e) => ({ type: e.type, pts: e.pts }));
    });
  };
  // Stand 7 m from the stall's centre, facing it, on a clear spot.
  const standOff = (prefix) =>
    page.evaluate((prefix) => {
      const g = __game,
        b = g.fixed.find((q) => q.kioskId?.startsWith(prefix) && !(g.state.smashedKiosks ?? []).includes(q.kioskId));
      for (let k = 0; k < 32; k++) {
        const side = (k / 32) * Math.PI * 2,
          x = b.x + Math.sin(side) * 7,
          z = b.z + Math.cos(side) * 7,
          a = side + Math.PI;
        if (g.valid(x, z, 2, true) && g.headDepth(x, z, a) === 0) {
          Object.assign(g.state.d, { x, z, a, s: 0, roll: null });
          return b.kioskId;
        }
      }
      return null;
    }, prefix);
  const tally = () =>
    page.evaluate(() => ({ score: __game.state.score, sections: __game.state.goal?.sections ?? 0, smashed: [...(__game.state.smashedKiosks ?? [])] }));
  const flat = (id) =>
    page.evaluate((id) => {
      const [, kind, x, z] = id.match(/^yerevan-(hut|kiosk)-(-?\d+)_(-?\d+)$/),
        list = kind === "hut" ? __life.debug.huts : __life.debug.kiosks,
        o = list.find((q) => Math.round(q.x * 10) === +x && Math.round(q.z * 10) === +z);
      return !!o?.static.smashed;
    }, id);

  const ids = [];
  for (const prefix of ["yerevan-hut-", "yerevan-kiosk-"]) {
    const id = await standOff(prefix);
    check(!!id, `${prefix}: a clear stance 7 m out`);
    if (!id) continue;
    ids.push(id);
    const a = await tally(),
      ev = await stompOnce(),
      b = await tally(),
      smash = ev.find((e) => e.type === "kioskSmash");
    check(b.smashed.includes(id), `${id}: smashed by Space from 7 m`);
    // The fair huts stand 3.9 m apart, so one landing may take several:
    // 5 points for each stall newly smashed, and only stalls.
    const fresh = b.smashed.filter((s) => !a.smashed.includes(s));
    check(
      fresh.every((s) => /^yerevan-(hut|kiosk)-/.test(s)) && smash?.pts === 5 * fresh.length && b.score - a.score === 5 * fresh.length,
      `${id}: +5 points per stall smashed`,
      `${fresh.length} smashed, score ${a.score} -> ${b.score}`,
    );
    check(b.sections === a.sections && !ev.some((e) => e.type === "buildingStage" || e.type === "landmarkHit"), `${id}: no building section`, `${a.sections} -> ${b.sections}`);
    check(await flat(id), `${id}: drawn flattened`);
    const ev2 = await stompOnce(),
      c = await tally();
    check(c.score === b.score && !ev2.some((e) => e.type === "kioskSmash"), `${id}: a second landing adds nothing`, `score ${c.score}`);
  }
  await page.evaluate(() => __game.retry());
  await page.waitForFunction(() => !(__game.state.smashedKiosks ?? []).length, null, POLL);
  await page.waitForTimeout(400);
  for (const id of ids) check(!(await flat(id)), `${id}: retry stands it up`);
  await page.evaluate((ids) => {
    __game.state.smashedKiosks = [...(__game.state.smashedKiosks ?? []), ...ids];
  }, ids);
  await page.waitForTimeout(400);
  for (const id of ids) check(await flat(id), `${id}: a host snapshot flattens it`);
  await page.evaluate(() => __game.retry());
  await page.waitForTimeout(400);
  for (const id of ids) check(!(await flat(id)), `${id}: retry after the snapshot stands it again`);
  await page.close();
} catch (error) {
  check(false, "run", error.message.split("\n")[0]);
}
await browser.close();
console.log(failures ? `${failures} failure(s)` : "all passed");
process.exit(failures ? 1 : 0);
