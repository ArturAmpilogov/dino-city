#!/usr/bin/env node
// DC40 SIM regression check: steering away from the Thames bank, against a
// running dev server (vite, DEV exposes window.__game). London, solo Santa:
//   1. the owner's keyboard run (camera-relative steering): skip intro, W, W,
//      D, S, then A+W for 6 s; the sleigh must not stay locked in place;
//   2. from the exact trapped pose of that run (x 55.32, z 17.22, yaw 2.026,
//      nose corner on the west bank at x 60), each of the 8 key directions in
//      world steering for 4 s: every direction that leads onto dry ground
//      must get the sleigh 2 m away;
//   3. the same for the dinosaur riding a cab nosed into the bank.
// Every frame the driven body's box must stay dry (london-physics allowedBox)
// and no page error may occur.
//
//   node tools/check-dc40-sim.mjs [base-url]      default http://127.0.0.1:5207/
//   PLAYWRIGHT=/path/to/node_modules/playwright node tools/check-dc40-sim.mjs
//
// Needs Playwright (not a project dependency): `playwright` if it resolves,
// else the PLAYWRIGHT path. Exit 1 on any failure.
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

// Key combos as [x, z] in rawKeys terms (x: D - A, z: S - W).
const COMBOS = {
  w: [0, -1],
  "w+d": [1, -1],
  d: [1, 0],
  "s+d": [1, 1],
  s: [0, 1],
  "s+a": [-1, 1],
  a: [-1, 0],
  "w+a": [-1, -1],
};
// The exact pose the owner's run locked at (rounded, x 55.32 puts the nose
// corner a hair over the bank and the safety pass moves the body).
const TRAP = { x: 55.31914934508444, z: 17.2227991622227, a: 2.026456277438987 };

// Skip the intro when its button shows (a click may race its end, which is
// fine); else the intro runs out by itself.
async function skipIntro(page) {
  await page.waitForFunction(() => {
    const b = document.getElementById("skip");
    return document.body.dataset.phase === "play" || (!!b && !b.hidden && b.getBoundingClientRect().width > 0);
  });
  if (await page.evaluate(() => document.body.dataset.phase !== "play")) await page.click("#skip", { timeout: 3000 }).catch(() => {});
  await page.waitForFunction(() => document.body.dataset.phase === "play");
}
async function start(browser, role) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 780 } });
  page.setDefaultTimeout(90000);
  page.on("pageerror", (e) => check(false, `${role}: page error`, e.message));
  await page.routeWebSocket(/.*/, () => {}).catch(() => {});
  await page.goto(`${base}?map=london&lang=en`);
  await page.waitForFunction(() => window.__game && !document.body.classList.contains("booting"));
  await page.selectOption("#role", role);
  await page.click("#play");
  await skipIntro(page);
  // Keep the round alive and the computer's dinosaur and vans out of it.
  await page.evaluate(async () => {
    const lp = await import("/london-physics.js");
    window.__lp = lp;
    window.__wet = [];
    // The round's 90 s is a wall-clock deadline: keep refilling it (DEV hook).
    setInterval(() => __game.refillTime?.(), 1000);
    const s = () => __game.state;
    s().time = 1e6;
    s().immuneUntil = 1e9;
    // Every frame: the driven body's box must be dry.
    const watch = () => {
      const st = s(),
        d = st.d;
      const body = window.__watch === "roll" ? d.roll && { p: d, e: lp.EXTENT[d.roll.k] } : window.__watch === "van" ? { p: st.v[0], e: lp.EXTENT.santa } : null;
      if (body && !lp.allowedBox(body.p.x, body.p.z, body.p.a, body.e))
        window.__wet.push([+body.p.x.toFixed(2), +body.p.z.toFixed(2), +body.p.a.toFixed(3)]);
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  });
  return page;
}
const hold = async (page, keys, ms) => {
  for (const k of keys) await page.keyboard.down(k);
  await page.waitForTimeout(ms);
  for (const k of keys) await page.keyboard.up(k);
};
// Held for this many seconds of game clock (a slow headless frame rate runs
// the simulation slower than the wall clock: dt is capped per frame).
const holdSim = async (page, keys, seconds) => {
  const c0 = await page.evaluate(() => __game.state.clock);
  for (const k of keys) await page.keyboard.down(k);
  await page.waitForFunction((t) => __game.state.clock >= t || document.body.dataset.phase !== "play", c0 + seconds, { timeout: 120000 });
  for (const k of keys) await page.keyboard.up(k);
  const left = await page.evaluate(() => (document.body.dataset.phase === "play" ? "" : document.body.dataset.phase + " " + __game.state.reason));
  if (left) throw new Error("round left play: " + left);
};
const keysOf = (name) => name.split("+");

// Whether driving straight off along this combo's world heading is dry
// ground for the box (a direction into the river is a wall, not a trap).
const opens = (page, combo, kind, T) =>
  page.evaluate(
    ([[x, z], kind, T]) => {
      const lp = window.__lp,
        e = kind === "van" ? lp.EXTENT.santa : lp.EXTENT[__game.state.d.roll.k],
        dx = x * 0.77 + z * 0.64,
        dz = -x * 0.64 + z * 0.77,
        g = Math.atan2(dx, dz);
      return [3, 6].every((r) => lp.allowedBox(T.x + Math.sin(g) * r, T.z + Math.cos(g) * r, g, e));
    },
    [combo, kind, T],
  );

// A fresh round (the 90 s limit is a wall-clock deadline, and a slow
// headless frame rate makes the checks longer than one round): end this one,
// Play again, skip the intro; the dinosaur mounts its cab again.
async function freshRound(page, kind) {
  if (await page.evaluate(() => document.body.dataset.phase === "play")) await page.evaluate(() => (__game.state.rage = 0));
  await page.waitForFunction(() => document.body.classList.contains("ended"));
  await page.waitForSelector("#end-replay", { state: "visible" });
  await page.click("#end-replay");
  await skipIntro(page);
  if (kind === "roll") await mount(page);
}
const mount = (page) =>
  page.evaluate(() => {
    const st = __game.state,
      r = st.rollers.find((q) => q.k === "taxi") ?? st.rollers[0];
    if (!r) return null;
    r.taken = true;
    st.d.roll = { k: r.k, v: 0 };
    return r.k;
  });

async function fromTrap(page, kind) {
  await page.evaluate(() => (__game.worldSteer = true));
  // The cab nosed in the same way, its front corner just short of the bank.
  const T =
    kind === "van"
      ? TRAP
      : await page.evaluate((T) => {
          const e = window.__lp.EXTENT[__game.state.d.roll.k];
          return { ...T, x: window.__lp.RIVER.west - 0.05 - (e.front * Math.sin(T.a) + e.side * Math.abs(Math.cos(T.a))) };
        }, TRAP);
  for (const [name, combo] of Object.entries(COMBOS)) {
    await freshRound(page, kind);
    await page.evaluate(() => (__game.worldSteer = true));
    // The body at the trapped pose, at rest.
    await page.evaluate(
      ([kind, T]) => {
        const st = __game.state;
        // Keep the round going: no timeout, and the computer's dinosaur
        // never reaches its goal or calms down during the checks.
        st.time = 1e6;
        st.rage = 100;
        st.broken = [];
        st.dmg = {};
        const p = kind === "van" ? st.v[0] : st.d;
        Object.assign(p, { x: T.x, z: T.z, a: T.a });
        if (kind === "roll") {
          st.d.roll.v = 0;
          const r = st.rollers.find((q) => q.taken);
          if (r) Object.assign(r, { x: T.x, z: T.z, a: T.a });
        }
        window.__watch = kind;
        window.__wet = [];
      },
      [kind, T],
    );
    await page.waitForTimeout(300);
    const at = await page.evaluate((kind) => {
      const p = kind === "van" ? __game.state.v[0] : __game.state.d;
      return [p.x, p.z, p.a];
    }, kind);
    await holdSim(page, keysOf(name), 4);
    const end = await page.evaluate((kind) => {
      const p = kind === "van" ? __game.state.v[0] : __game.state.d;
      return [p.x, p.z, p.a];
    }, kind);
    const moved = Math.hypot(end[0] - at[0], end[1] - at[1]),
      wet = await page.evaluate(() => window.__wet.length),
      open = await opens(page, combo, kind, T);
    const off = Math.hypot(at[0] - T.x, at[1] - T.z);
    check(off < 0.05 && Math.abs(at[2] - T.a) < 0.01, `${kind} ${name}: starts at the trap pose`, `off ${off.toFixed(3)} m`);
    const extra = `start ${at.map((v) => v.toFixed(2))} end ${end.map((v) => v.toFixed(2))} moved ${moved.toFixed(1)} m`;
    check(!wet, `${kind} ${name}: box stays dry`, wet ? `${wet} wet frames` : "");
    if (open) check(moved > 2, `${kind} ${name}: steers off the bank`, extra);
    else console.log(`     ${kind} ${name}: into the river (wall)  ${extra}`);
  }
  await page.evaluate(() => (__game.worldSteer = false));
}

const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
try {
  // 1 and 2: Santa's sleigh.
  {
    const page = await start(browser, "santa");
    await page.evaluate(() => {
      window.__watch = "van";
      window.__wet = [];
    });
    await page.waitForTimeout(310);
    await hold(page, ["w"], 1900);
    await page.waitForTimeout(180);
    await hold(page, ["w"], 1900);
    await page.waitForTimeout(180);
    await hold(page, ["d"], 1900);
    await page.waitForTimeout(180);
    await hold(page, ["s"], 1450);
    const at = await page.evaluate(() => [__game.state.v[0].x, __game.state.v[0].z, __game.state.v[0].a]);
    await page.keyboard.down("a");
    await page.keyboard.down("w");
    await page.waitForTimeout(1000);
    const mid = await page.evaluate(() => [__game.state.v[0].x, __game.state.v[0].z, __game.state.v[0].a]);
    await page.waitForTimeout(5000);
    await page.keyboard.up("a");
    await page.keyboard.up("w");
    const end = await page.evaluate(() => [__game.state.v[0].x, __game.state.v[0].z, __game.state.v[0].a]);
    const free = Math.hypot(end[0] - mid[0], end[1] - mid[1]) > 2 || Math.abs(end[2] - mid[2]) > 0.3;
    check(free, "keyboard run: A+W is never locked", `before ${at.map((v) => v.toFixed(2))} at 1 s ${mid.map((v) => v.toFixed(2))} at 6 s ${end.map((v) => v.toFixed(2))}`);
    const wet = await page.evaluate(() => window.__wet.length);
    check(!wet, "keyboard run: sleigh box stays dry", wet ? `${wet} wet frames` : "");
    await fromTrap(page, "van");
    await page.close();
  }
  // 3: the dinosaur on a cab.
  {
    const page = await start(browser, "dino");
    const mounted = await mount(page);
    check(!!mounted, "dino mounted a roller", String(mounted));
    if (mounted) await fromTrap(page, "roll");
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(failures ? `${failures} failure(s)` : "all passed");
process.exit(failures ? 1 : 0);
