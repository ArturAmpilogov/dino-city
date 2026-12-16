// DC53 SIM check: node tools/check-dc53.mjs
// Festive wearables and mystery presents in game.js: static wiring plus
// behavioural runs of the reward rules evaluated from game.js source (the
// same approach as check-dc48.mjs). Does not touch the STYLE or GIFTS lanes'
// own modules (dress-up.js, mystery-gifts.js) or their dev hooks.
import { readFileSync } from "node:fs";
import { GIFTS } from "../gift-spots.js";
import { FOOD_SPOTS } from "../food-spots.js";

// Real Burj Lake geometry: london-physics.js reads the map from location.
globalThis.location = { search: "?map=dubai" };
const dubai = await import("../london-physics.js");
// DC54: the same module per river map (a query makes a separate instance).
globalThis.location = { search: "?map=paris" };
const parisPhys = await import("../london-physics.js?paris");
globalThis.location = { search: "?map=london" };
const londonPhys = await import("../london-physics.js?london");

const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const src = read("game.js");
let bad = 0;
const ok = (cond, msg) => {
  console.log((cond ? "ok   " : "FAIL ") + msg);
  if (!cond) bad++;
};
const grab = (re, name) => {
  const m = src.match(re);
  if (!m) throw new Error("missing " + name);
  return m[0];
};
const fnSrc = (name) =>
  grab(new RegExp(`function ${name}\\([\\s\\S]*?\\n}\\n`), name);
const constSrc = (name) =>
  grab(new RegExp(`const ${name} = [\\s\\S]*?;\\n`), name);
const run = (env, body) =>
  new Function(...Object.keys(env), body)(...Object.values(env));

// ---- game.js wiring -----------------------------------------------------
ok(/import \{ createDressUp \} from "\.\/dress-up\.js"/.test(src), "imports createDressUp");
ok(/import \{ createGifts \} from "\.\/mystery-gifts\.js"/.test(src), "imports createGifts");
ok(/import \{ GIFTS \} from "\.\/gift-spots\.js"/.test(src), "imports GIFTS");
{
  const r = fnSrc("reset");
  ok(
    /sleighDowns: 0,\s*\n\s*reindeer: false,\s*\n\s*shades: false,\s*\n\s*lights: false,/.test(r),
    "reset(): rewards start off each round",
  );
  ok(
    /giftMask: 0,\s*\n\s*giftPower: "",\s*\n\s*giftUntil: 0,/.test(r),
    "reset(): presents unopened, no power",
  );
  ok(/diveSwim = false;/.test(r), "reset(): dive flag cleared");
}
ok(/eatFood\(d\);\s*\n(\s*\/\/.*\n)*\s*openGifts\(d\);\s*\n\s*earnShades\(d\);/.test(src), "presents and shades checked each tick after the food");
ok(/if \(trees\.length \|\| toppled\) earnLights\(\);/.test(src), "lights checked when trees fall or a landmark topples");
ok(/if \(jump\.dive\) \{[\s\S]{0,120}diveSwim = true;/.test(src), "a leap into the lake arms the shades test");
ok((src.match(/giftDash\(\)/g) ?? []).length >= 3, "dash applied to the player's and the AI's walking pace");
ok(/state\.broken\.includes\(i\) \|\| !builtReach\(b\)/.test(src), "bubble reach used against buildings");
ok(/LANDMARKS\[id\]\.building \? builtReach : reach/.test(src), "bubble reach only for building landmarks");
ok(/v\.down = VAN_DOWN;\s*\n(\s*\/\/.*\n)*\s*if \(v\.santa\)/.test(src), "sleigh counted where the stomp knocks it down");
ok(read("london-festive.js").includes('"tree-london-main"') && read("london-festive.js").includes('"tree-london-west"'), "London decorated tree ids exist");
ok(read("paris-life.js").includes("`tree-paris-fir-"), "Paris fir ids exist");
ok(read("arena.js").includes('kioskId: "yerevan-tree"'), "Yerevan tree landmark id exists");

// ---- gift-spots.js -------------------------------------------------------
const SPAWNS = {
  yerevan: { x: 10, z: 10 },
  paris: { x: 10, z: 10 },
  london: { x: 10, z: 10 },
  dubai: { x: -137, z: 62 },
};
const RADIUS = { yerevan: 450, paris: 450, london: 450, dubai: 300 };
ok(Object.keys(GIFTS).sort().join() === "dubai,london,paris,yerevan", "GIFTS has the four map keys");
for (const city of Object.keys(SPAWNS)) {
  const list = GIFTS[city] ?? [];
  ok(list.length === 2, `${city}: two presents`);
  ok(list.map((g) => g.power).sort().join() === "bubble,dash", `${city}: one dash, one bubble`);
  for (const g of list) {
    const tag = `${city} ${g.power}`;
    ok([g.x, g.z].every(Number.isFinite), `${tag}: finite x, z`);
    ok(Math.hypot(g.x, g.z) < RADIUS[city] - 20, `${tag}: inside the circle`);
    // DC54: Artur's spawn range, 100 through 200 m inclusive.
    const fromSpawn = Math.hypot(g.x - SPAWNS[city].x, g.z - SPAWNS[city].z);
    ok(fromSpawn >= 100 && fromSpawn <= 200, `${tag}: 100-200 m from the spawn (${fromSpawn.toFixed(0)} m)`);
    const f = FOOD_SPOTS[city];
    ok(Math.hypot(g.x - f.x, g.z - f.z) > 20, `${tag}: away from the food cart`);
  }
  if (list.length === 2)
    ok(
      Math.hypot(list[0].x - list[1].x, list[0].z - list[1].z) > 14,
      `${city}: the two are not both in one reach`,
    );
}
for (const g of GIFTS.dubai ?? [])
  ok(dubai.swimDepth(g.x, g.z) === 0, `dubai ${g.power}: dry, not in Burj Lake`);
for (const [city, phys] of [["paris", parisPhys], ["london", londonPhys]])
  for (const g of GIFTS[city] ?? [])
    ok(
      phys.MAP === city && phys.swimDepth(g.x, g.z) === 0 && phys.allowed(g.x, g.z, 3),
      `${city} ${g.power}: dry land, clear of the river`,
    );

// ---- presents: pickup, expiry, reset -------------------------------------
const giftBody =
  grab(/const GIFT_LIST = [\s\S]*?GIFT_BUBBLE_REACH = [\d.]+;\n/, "GIFT consts") +
  constSrc("giftOn") +
  constSrc("giftDash") +
  fnSrc("openGifts") +
  "return { giftOn, giftDash, openGifts, GIFT_LIST };";
function gifts(city) {
  const state = {
    clock: 20,
    giftMask: 0,
    giftPower: "",
    giftUntil: 0,
    d: { x: 0, z: 0, roll: null, swimDepth: 0, jump: null },
  };
  const events = [],
    env = {
      state,
      london: { MAP: city },
      GIFTS,
      phase: "play",
      emit: (type, f) => events.push({ type, ...f }),
    };
  return { ...run(env, giftBody), state, events, env };
}
for (const city of Object.keys(SPAWNS)) {
  const h = gifts(city),
    d = h.state.d,
    list = GIFTS[city];
  ok(h.GIFT_LIST.length === 2, `${city}: game reads both presents`);
  const at = (g, off) => {
    d.x = g.x + off;
    d.z = g.z;
  };
  at(list[0], 7.5);
  h.openGifts(d);
  ok(h.state.giftMask === 0 && h.events.length === 0, `${city}: nothing from 7.5 m`);
  at(list[0], 6.5);
  h.openGifts(d);
  ok(h.state.giftMask === 1, `${city}: present 0 opened within 7 m, bit 0 set`);
  ok(h.state.giftPower === list[0].power, `${city}: its power is granted`);
  ok(h.state.giftUntil === 28, `${city}: power until clock + 8`);
  ok(h.events.length === 1 && h.events[0].type === "gift" && h.events[0].i === 0, `${city}: one gift event`);
  h.openGifts(d);
  ok(h.events.length === 1, `${city}: an opened present does not reopen`);
  h.state.clock = 27.99;
  ok(h.giftOn(list[0].power), `${city}: power still on at 7.99 s`);
  ok(!h.giftOn(list[1].power), `${city}: the other power is off`);
  // The second present replaces the first power (one at a time).
  h.state.clock = 25;
  at(list[1], 0);
  h.openGifts(d);
  ok(h.state.giftMask === 3, `${city}: both bits set`);
  ok(h.state.giftPower === list[1].power && h.state.giftUntil === 33, `${city}: the newer power replaces the older`);
  ok(!h.giftOn(list[0].power), `${city}: the older power ends at once`);
  h.state.clock = 33;
  ok(!h.giftOn(list[1].power), `${city}: power ends after 8 s`);
  h.openGifts(d);
  ok(h.events.length === 2, `${city}: no more presents once both are open`);
}
{
  const h = gifts("london"),
    d = h.state.d,
    dash = GIFTS.london.find((g) => g.power === "dash");
  ok(h.giftDash() === 1, "dash: normal pace before any present");
  d.x = dash.x;
  d.z = dash.z;
  d.roll = { k: "taxi" };
  h.openGifts(d);
  ok(h.state.giftMask === 0, "no present while riding");
  d.roll = null;
  d.swimDepth = 2;
  h.openGifts(d);
  ok(h.state.giftMask === 0, "no present while swimming");
  d.swimDepth = 0;
  d.jump = { out: true, done: false };
  h.openGifts(d);
  ok(h.state.giftMask === 0, "no present mid jump-out");
  d.jump = null;
  // Same state, evaluated with phase "intro".
  run({ ...h.env, phase: "intro" }, giftBody).openGifts(d);
  ok(h.state.giftMask === 0, "no present outside play");
  h.openGifts(d);
  ok(h.state.giftPower === "dash" && h.giftDash() === 1.5, "dash: 1.5x on foot");
  h.state.d.roll = { k: "taxi" };
  ok(h.giftDash() === 1, "dash: no boost while riding");
  h.state.d.roll = null;
  h.state.clock = 28;
  ok(h.giftDash() === 1, "dash: back to normal on expiry");
  // A round reset (reset() literal values) clears every present.
  Object.assign(h.state, { clock: 0, giftMask: 0, giftPower: "", giftUntil: 0 });
  ok(!h.giftOn("dash") && h.giftDash() === 1, "reset: no power left over");
  h.openGifts(d);
  ok(h.state.giftMask === 1, "reset: presents can be opened again");
}

// ---- reindeer: the sleigh's second valid knockdown ------------------------
{
  const block = grab(
    /  state\.v\.forEach\(\(v, i\) => \{\n    if \(v\.absent \|\| v\.down > 0 \|\| v\.guard > 0\) return;[\s\S]*?\n  \}\);\n/,
    "knockdown loop",
  );
  const state = { v: [], sleighDowns: 0, reindeer: false, vanScored: [] },
    events = [],
    env = {
      state,
      STOMP_RADIUS: 12,
      VAN_DOWN: 6,
      VAN_PTS: 50,
      emit: (type, f) => events.push({ type, ...f }),
    };
  const knock = run(
    env,
    `return (d) => { let n = 0, pts = 0;\n${block}return n; };`,
  );
  const sleigh = { x: 5, z: 0, down: 0, guard: 0, santa: true },
    van = { x: -5, z: 0, down: 0, guard: 0 };
  state.v.push(van, sleigh);
  const d = { x: 0, z: 0 };
  knock(d);
  ok(state.sleighDowns === 1 && !state.reindeer, "reindeer: first knockdown only keeps the hat");
  van.down = van.guard = 0;
  knock(d);
  ok(state.sleighDowns === 1, "reindeer: a crew van's knockdown does not count");
  knock(d);
  ok(state.sleighDowns === 1 && !state.reindeer, "reindeer: stomping a sleigh still down does not count");
  sleigh.down = 0;
  sleigh.guard = 2;
  knock(d);
  ok(state.sleighDowns === 1 && !state.reindeer, "reindeer: nor during its guard after getting up");
  sleigh.guard = 0;
  sleigh.x = 40;
  knock(d);
  ok(state.sleighDowns === 1, "reindeer: a stomp out of reach does not count");
  sleigh.x = 5;
  knock(d);
  ok(state.sleighDowns === 2 && state.reindeer, "reindeer: the second valid knockdown earns them");
  ok(events.filter((e) => e.type === "dressUp" && e.what === "reindeer").length === 1, "reindeer: one dressUp event");
  sleigh.down = sleigh.guard = 0;
  knock(d);
  ok(state.reindeer && events.filter((e) => e.what === "reindeer").length === 1, "reindeer: kept, not re-announced");
}

// ---- lights: decorated trees vs ordinary ones ----------------------------
{
  const body =
    grab(/const SECTION_HITS = [\d.]+/, "SECTION_HITS") + ";\n" +
    constSrc("landmarkHitsOf") +
    constSrc("landmarkDown") +
    constSrc("isDecoratedTree") +
    fnSrc("earnLights") +
    "return earnLights;";
  const lights = (map, smashed, landmarkHits = {}) => {
    const state = { lights: false, smashedKiosks: smashed, landmarkHits },
      events = [],
      env = {
        state,
        LONDON: map === "london",
        PARIS: map === "paris",
        RIVER: map === "london",
        DUBAI: map === "dubai",
        emit: (type, f) => events.push({ type, ...f }),
      };
    const earn = run(env, body);
    earn();
    earn();
    return { on: state.lights, n: events.filter((e) => e.what === "lights").length };
  };
  ok(!lights("london", ["tree-london-main"]).on, "lights: one London decorated tree is not enough");
  ok(!lights("london", ["tree-london-main", "tree-london-plane-4", "tree-12"]).on, "lights: ordinary London trees do not count");
  const ld = lights("london", ["tree-12", "tree-london-west", "tree-london-main"]);
  ok(ld.on && ld.n === 1, "lights: both London decorated trees earn them, once");
  ok(!lights("paris", ["tree-paris-fir-10-20", "tree-paris-garden-3", "paris-market-fir-1"]).on, "lights: one Paris fir plus plain trees is not enough");
  ok(lights("paris", ["tree-paris-fir-10-20", "tree-paris-fir-30-40"]).on, "lights: two Paris firs earn them");
  ok(!lights("yerevan", [], { "yerevan-tree": 2 }).on, "lights: Yerevan tree not yet toppled");
  ok(lights("yerevan", ["yerevan-tree"], { "yerevan-tree": 3 }).on, "lights: Yerevan tree toppled earns them");
  ok(!lights("yerevan", ["tree-london-main", "tree-london-west"]).on, "lights: Yerevan ignores other cities' ids");
  ok(!lights("dubai", ["tree-london-main", "tree-london-west"], { "yerevan-tree": 3 }).on, "lights: none in Dubai (palms)");
}

// ---- shades: leap into Burj Lake and reach the fountain jets --------------
{
  const body =
    "let diveSwim = false;\n" +
    constSrc("JET_REACH") +
    "let jetPoints = null;\n" +
    fnSrc("lakeJets") +
    fnSrc("nearJet") +
    fnSrc("earnShades") +
    "return { lakeJets, nearJet, earnShades, arm: (v) => (diveSwim = v), armed: () => diveSwim };";
  const shades = (isDubai = true) => {
    const state = { shades: false },
      events = [];
    const api = run(
      { state, london: dubai, DUBAI: isDubai, emit: (type, f) => events.push({ type, ...f }) },
      body,
    );
    return { ...api, state, events };
  };
  const h = shades(),
    pts = h.lakeJets(),
    jets = [];
  for (let i = 0; i < pts.length; i += 2) jets.push([pts[i], pts[i + 1]]);
  ok(jets.length > 60, `shades: real jet layout (${jets.length} nozzles)`);
  ok(jets.every(([x, z]) => dubai.lakeDepth(x, z) >= 5), "shades: every nozzle 5 m inside the lake");
  ok(jets.some(([x, z]) => x === 18 && z === 16), "shades: the central cluster is a jet");
  // A nozzle far from the centre: reaching it counts, not only the centre.
  const far = jets.reduce((a, j) =>
    Math.hypot(j[0] - 18, j[1] - 16) > Math.hypot(a[0] - 18, a[1] - 16) ? j : a,
  );
  ok(Math.hypot(far[0] - 18, far[1] - 16) > 40, "shades: test nozzle is far from the centre");
  // A lake spot away from every jet.
  let open = null;
  for (let x = -60; x <= 100 && !open; x += 1)
    for (let z = -40; z <= 50 && !open; z += 1)
      if (dubai.lakeDepth(x, z) >= 3 && !h.nearJet(x, z, 6)) open = [x, z];
  ok(!!open, "shades: found open water away from the jets");
  const d = { x: far[0] + 3, z: far[1], roll: null, jump: null };
  h.earnShades(d);
  ok(!h.state.shades, "shades: swimming in without a leap does not count");
  h.arm(true);
  d.roll = { k: "roller" };
  h.earnShades(d);
  ok(!h.state.shades && !h.armed(), "shades: not while riding (the leap is spent)");
  d.roll = null;
  h.arm(true);
  if (open) {
    d.x = open[0];
    d.z = open[1];
    h.earnShades(d);
    ok(!h.state.shades && h.armed(), "shades: open water away from the jets does not count yet");
  }
  d.x = far[0] + 3;
  d.z = far[1];
  h.earnShades(d);
  ok(h.state.shades, "shades: leap in and reach an outer jet");
  ok(h.events.length === 1 && h.events[0].what === "shades", "shades: one dressUp event");
  d.x = -137;
  d.z = 62;
  h.earnShades(d);
  ok(h.state.shades && h.events.length === 1, "shades: kept on dry land, not re-announced");

  const g = shades();
  g.arm(true);
  const dry = { x: -137, z: 62, roll: null, jump: { dive: true, done: false } };
  g.earnShades(dry);
  ok(g.armed(), "shades: still armed mid-leap over the bank");
  dry.jump.done = true;
  g.earnShades(dry);
  ok(!g.armed(), "shades: a landing on dry ground spends the leap");
  g.earnShades({ x: 18, z: 16, roll: null, jump: null });
  ok(!g.state.shades, "shades: climbing out and back without a new leap does not count");
  g.arm(true);
  g.earnShades({ x: 18, z: 16, roll: null, jump: null });
  ok(g.state.shades, "shades: the central cluster counts too");

  const y = shades(false);
  y.arm(true);
  y.earnShades({ x: 18, z: 16, roll: null, jump: null });
  ok(!y.state.shades, "shades: Dubai only");
}

console.log(bad ? `\n${bad} FAILED` : "\nall DC53 checks passed");
process.exit(bad ? 1 : 0);
