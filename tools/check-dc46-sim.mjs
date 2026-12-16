// DC46 SIM static check: node tools/check-dc46-sim.mjs
// Reads game.js and asserts the DC46 rules are wired; exercises the kiosk
// and tree id classifiers by evaluating their source lines.
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../game.js", import.meta.url), "utf8");
let bad = 0;
const ok = (cond, msg) => {
  console.log((cond ? "ok   " : "FAIL ") + msg);
  if (!cond) bad++;
};

ok(!/finish\("overturned"\)/.test(src), "no instant overturned win");
ok(/finish\("destruction"\)/.test(src), "destruction victory kept");
ok(/GOAL_NEED = 30/.test(src), "goal is 30 sections");
ok(/VAN_DOWN = 6/.test(src), "knockdown lasts 6 s");
ok(/v\.down > 0 \|\| v\.guard > 0\) return/.test(src), "no timer refresh while down or guarded");
ok(/vanScored/.test(src), "vehicle score once per van per round");
ok(/function recoverVan/.test(src) && /recoverVan\(v\)/.test(src), "vans recover to a safe spot");
ok(/EYE_SECRET = 25/.test(src), "Eye bonus 25");
ok(/KIOSK_PTS = 5/.test(src), "kiosks +5");
ok(!/marketCredit \?\? 0\) \+\s*\n?\s*towerHitsOf/.test(src) && !/MARKET_CAP/.test(src), "market credit out of progression");
ok(/"dubai-burj": \{ building: true \}/.test(src), "Burj is a landmark building");
ok(/emit\("treeSmash"/.test(src), "trees fall without kiosk debris");

// Classifiers, evaluated from source.
const grab = (name) => {
  const m = src.match(new RegExp(`const ${name} = [\\s\\S]*?;\\n`));
  if (!m) throw new Error("missing " + name);
  return m[0];
};
const MARKET_PREFIX = "paris-market-";
const { isTreeId, isKioskId } = new Function(
  "MARKET_PREFIX",
  grab("isTreeId") + grab("isKioskId") + "return { isTreeId, isKioskId };",
)(MARKET_PREFIX);
const cases = [
  ["paris-market-3", "kiosk"],
  ["paris-market-upper-2", "kiosk"],
  ["f12", "kiosk"],
  ["b4", "kiosk"],
  ["dubai-kiosk-7", "kiosk"],
  ["paris-market-carousel", "scenery"],
  ["paris-market-fir-1", "tree"],
  ["tree-dubai-12", "tree"],
  ["paris-eiffel-0", "scenery"],
];
for (const [id, want] of cases) {
  const got = isTreeId(id) ? "tree" : isKioskId(id) ? "kiosk" : "scenery";
  ok(got === want, `${id} is ${want} (got ${got})`);
}
// DC46 PALMSYNC: a palm only the guest has (desktop and mobile place
// different decorative palms) falls from the host's replicated landing.
ok(/if \(DUBAI\) recordDubaiStomp\(d, press\)/.test(src), "host records Dubai landings");
ok(/dubaiStomps: \[\],\s*\n\s*dubaiStompN: 0/.test(src), "stomp ring resets each round");
ok(/syncPalms\(\);/.test(src), "syncKiosks replays landings");
{
  const fn = (name) => {
    const m = src.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}\\n`));
    if (!m) throw new Error("missing function " + name);
    return m[0];
  };
  const decl = src.match(/const DUBAI_STOMP_CAP = [\s\S]*?palmList = \[\];\n/);
  if (!decl) throw new Error("missing palm state");
  const env = new Function(
    "state",
    "fixed",
    decl[0] +
      `const DUBAI = true, STOMP_RADIUS = 6.5, MUZZLE_AHEAD = 11, HEAD_HIT = 3.5, HEAD_PRESS = 10.5;
       const distance = (b, x, z) => Math.hypot(b.x - x, b.z - z) - (b.r ?? 0);` +
      fn("reachAt") +
      fn("recordDubaiStomp") +
      fn("fellPalms") +
      fn("syncPalms") +
      "return { recordDubaiStomp, syncPalms, fallen: () => palmFallen, rev: () => palmRev, cap: DUBAI_STOMP_CAP };",
  );
  // Host: no palm at (40, 0). Guest: a palm there and one far away.
  const host = { round: 1, dubaiStomps: [], dubaiStompN: 0 };
  const hostSim = env(host, []);
  const guestPalm = { kioskId: "tree-dubai-400_0", x: 40, z: 0 },
    farPalm = { kioskId: "tree-dubai-0_900", x: 0, z: 90 },
    guestFixed = [guestPalm, farPalm, { kioskId: "dubai-kiosk-1", x: 40, z: 0 }];
  let guestState = structuredClone(host);
  const guest = env(guestState, guestFixed);
  guest.syncPalms();
  ok(guest.fallen().size === 0, "guest palms stand before any landing");
  hostSim.recordDubaiStomp({ x: 38, z: 1, a: 0 }, false);
  // Snapshot: the guest's state object is replaced by the host's copy.
  Object.assign(guestState, structuredClone(host));
  guest.syncPalms();
  ok(guest.fallen().has(guestPalm.kioskId), "guest-only palm in reach falls");
  ok(!guest.fallen().has(farPalm.kioskId), "palm out of reach stands");
  ok(!guest.fallen().has("dubai-kiosk-1"), "only palms are replayed");
  const rev = guest.rev();
  guest.syncPalms();
  ok(guest.rev() === rev, "no rescan without a new landing");
  // Muzzle reach: a landing 11 m behind the far palm, facing it.
  hostSim.recordDubaiStomp({ x: 0, z: 79, a: 0 }, false);
  Object.assign(guestState, structuredClone(host));
  guest.syncPalms();
  ok(guest.fallen().has(farPalm.kioskId), "muzzle reach fells a palm");
  // Bounded ring, no duplicates.
  for (let i = 0; i < 200; i++) hostSim.recordDubaiStomp({ x: 300, z: 300, a: 0 }, false);
  ok(host.dubaiStomps.length === hostSim.cap * 4, "ring bounded at cap");
  ok(host.dubaiStompN === 202, "total counts every landing once");
  // New round: every palm stands again.
  Object.assign(guestState, { round: 2, dubaiStomps: [], dubaiStompN: 0 });
  guest.syncPalms();
  ok(guest.fallen().size === 0, "new round stands every palm");
  // A late builder: a palm added after the landing still falls.
  Object.assign(guestState, { dubaiStomps: [38, 1, 0, 0], dubaiStompN: 1 });
  guest.syncPalms();
  guestFixed.push({ kioskId: "tree-dubai-late", x: 36, z: 0 });
  guest.syncPalms();
  ok(guest.fallen().has("tree-dubai-late"), "late-registered palm replays the ring");
}
if (bad) {
  console.error(bad + " check(s) failed");
  process.exit(1);
}
console.log("all DC46 SIM checks passed");
