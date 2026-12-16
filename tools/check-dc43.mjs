#!/usr/bin/env node
// DC43 BANKFIX regression check (deterministic, no browser): Burj Lake's dry
// boundary on ?map=dubai.
//   1. dubai-layout's dubaiMap carries the lake as hidden fixed slabs named
//      "Burj Lake" (city.js puts them in fixed); they cover the lake (minus
//      the bridge) and leave the bridge band x 110..128 open, and
//      london-physics no longer ships its own duplicate pieces;
//   2. the drawn boxes (van, sleigh, roller pairs) fit the bridge deck, are
//      refused over the water and where only a nose pokes over the bank;
//   3. a wet box always has a step that sinks it less (never locked), and
//      clampBox finds a dry spot close by;
//   4. funnel eases a van caught on the deck's corner sideways (along x).
//
//   node tools/check-dc43.mjs        exit 1 on any failure
globalThis.location = { search: "?map=dubai" };
const layout = await import("../dubai-layout.js");
const phys = await import("../london-physics.js");
const { contains, near, prepare } = await import("../footprint.js");

let failures = 0;
const check = (ok, what) => {
  console.log((ok ? "ok   " : "FAIL ") + what);
  if (!ok) failures++;
};

check(phys.DUBAI && phys.MAP === "dubai", "london-physics reads ?map=dubai");
check(!("DUBAI_LAKE" in phys), "no duplicate lake pieces in london-physics");

// 1. Slabs.
const slabs = layout.dubaiMap.buildings.filter((b) => b.n === "Burj Lake");
check(slabs.length >= 4, `lake slabs registered (${slabs.length})`);
check(slabs.every((b) => b.x && b.h > 0 && b.h < 2), "slabs hidden, solid and low");
const blocks = slabs.map((b) => prepare(b.p, { h: b.h }));
const [bx0, bx1, bz0, bz1] = layout.BRIDGE;
let uncovered = 0,
  onDeck = 0,
  samples = 0;
for (let x = -80; x <= 160; x += 1.5)
  for (let z = -70; z <= 80; z += 1.5) {
    const deck = x > bx0 + 0.5 && x < bx1 - 0.5 && z > bz0 && z < bz1;
    const hit = blocks.some((b) => contains(b, x, z));
    if (deck && hit) onDeck++;
    if (!layout.inLake(x, z) || phys.lakeDepth(x, z) < 1) continue;
    samples++;
    if (!hit) uncovered++;
  }
check(samples > 1000 && uncovered === 0, `slabs cover the lake (${uncovered}/${samples} open)`);
check(onDeck === 0, "bridge band left open");

// 2. Boxes.
const E = phys.EXTENT,
  N = Math.PI; // heading north (-z)
for (const k of ["van", "santa", "minibus", "taxi", "scooter"])
  for (const z of [-40, -15, 10])
    check(phys.allowedBox(119, z, N, E[k]), `${k} fits the deck at z ${z}`);
check(phys.allowedBox(-137, 62, 2.25, E.van), "van dry at the spawn");
check(!phys.allowedBox(20, 10, 0, E.van), "van refused mid-lake");
check(!phys.allowedBox(119 - 9.6, -15, N, E.minibus), "minibus pair refused over the deck's edge");
// A van whose circle is clear of every slab but whose nose is over the water.
{
  const x = 20,
    z = 72.2, // 1.5 m off the south bank (27, 73)..(-14, 59), at z 70.6 here
    a = Math.PI; // facing north, into the lake
  const circleClear = !blocks.some((b) => near(b, x, z, 1.3));
  check(circleClear && !phys.allowedBox(x, z, a, E.van), "bank: nose over the water refused");
  check(phys.sinkBox(x, z, a - 1.25, E.van) < phys.sinkBox(x, z, a, E.van),
    "bank: turning along the bank is drier");
}

// 3. Never locked, clamp nearby.
for (const [x, z, a, k] of [
  [20, 70, Math.PI, "van"],
  [105, 15, 0.7, "santa"],
  [-60, 30, 2, "minibus"],
  [112, -44, N, "taxi"],
]) {
  const s = phys.sinkBox(x, z, a, E[k]);
  if (s === 0) continue;
  let better = false;
  for (let i = 0; i < 16 && !better; i++) {
    const t = (i / 16) * Math.PI * 2;
    better = phys.sinkBox(x + Math.cos(t) * 0.5, z + Math.sin(t) * 0.5, a, E[k]) < s - 1e-6;
  }
  const c = phys.clampBox(x, z, a, E[k]);
  check(better, `${k} at ${x},${z}: a 0.5 m step sinks it less`);
  check(phys.allowedBox(c.x, c.z, a, E[k]) && Math.hypot(c.x - x, c.z - z) <= 12,
    `${k} at ${x},${z}: clamp to a dry spot ${Math.hypot(c.x - x, c.z - z).toFixed(1)} m off`);
}

// 4. Funnel onto the deck.
check(phys.funnelAxis === "x", "funnel eases along x on Dubai");
check(phys.funnel(110.5, -47, 0, E.van) > 0, "van on the deck's NW corner eased east");
check(phys.funnel(127.5, 14, N, E.van) < 0, "van on the deck's SE corner eased west");
check(phys.funnel(119, -15, N, E.van) === 0, "no ease mid-deck");

console.log(failures ? `${failures} failure(s)` : "all DC43 bank checks passed");
process.exit(failures ? 1 : 0);
