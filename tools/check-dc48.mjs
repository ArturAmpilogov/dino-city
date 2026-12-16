// DC48 SIM check: node tools/check-dc48.mjs
// Static wiring checks on game.js plus food-spots.js sanity, and a small
// behavioural run of foodLeft/fed/eatFood evaluated from game.js source.
import { readFileSync } from "node:fs";
import { FOOD_SPOTS, FOOD_SECONDS } from "../food-spots.js";

const src = readFileSync(new URL("../game.js", import.meta.url), "utf8");
let bad = 0;
const ok = (cond, msg) => {
  console.log((cond ? "ok   " : "FAIL ") + msg);
  if (!cond) bad++;
};

// ---- food-spots.js ------------------------------------------------------
ok(FOOD_SECONDS === 10, "FOOD_SECONDS is 10");
const SPAWNS = {
  yerevan: { x: 10, z: 10 },
  paris: { x: 10, z: 10 },
  london: { x: 10, z: 10 },
  dubai: { x: -137, z: 62 },
};
const RADIUS = { yerevan: 450, paris: 450, london: 450, dubai: 300 };
for (const city of ["yerevan", "paris", "london", "dubai"]) {
  const s = FOOD_SPOTS[city];
  ok(
    !!s && [s.x, s.z, s.yaw].every(Number.isFinite),
    `${city} spot has finite x, z, yaw`,
  );
  if (!s) continue;
  ok(Math.hypot(s.x, s.z) < RADIUS[city] - 20, `${city} spot inside the circle`);
  const sp = SPAWNS[city];
  ok(
    Math.hypot(s.x - sp.x, s.z - sp.z) > 60,
    `${city} spot far from the spawn (no early bite)`,
  );
}
ok(
  Object.keys(FOOD_SPOTS).sort().join() === "dubai,london,paris,yerevan",
  "exactly the four map keys",
);

// ---- game.js wiring -----------------------------------------------------
ok(/import \{ FOOD_SPOTS, FOOD_SECONDS \} from "\.\/food-spots\.js"/.test(src), "imports the shared contract");
ok(/foodUntil: 0,/.test(src), "foodUntil resets to 0 each round (reset())");
ok(/FOOD_SPOTS\[FOOD_CITY\]/.test(src) && /FOOD_CITY = london\.MAP/.test(src), "cart picked by lowercase map key");
ok(/land\(\);\s*\n(\s*\/\/.*\n)*\s*eatFood\(d\);/.test(src), "eaten on foot each tick, no stomp needed");
ok(/state\.foodUntil > 0 \|\| phase !== "play" \|\| d\.roll/.test(src), "once a round, play only, not riding");
ok(/swimDepth \?\? 0\) > 0\.5/.test(src), "not while swimming");
ok(/foodSight\(d\.x, d\.z\)/.test(src) && /foodSight\(sx, sz\)/.test(src), "no bite through walls");
ok(/if \(fed\(\)\) dart\.shielded = true;\s*\n\s*else \{\s*\n\s*state\.rage = Math\.max\(0, state\.rage - dart\.dmg\)/.test(src), "darts shielded");
ok(/function spray\(i, v, person\) \{\s*\n.*\n\s*if \(fed\(\)\) \{/.test(src), "hose shielded");
ok(/function snowburst\(i, v, person\) \{[\s\S]{0,200}if \(fed\(\)\) \{/.test(src), "snow shielded");
ok(/return fed\(\) \? 1 : iceShare\(\) \* snowShare\(\)/.test(src), "no lingering slow while fed");
ok(/surround && !grace && !fed\(\)/.test(src), "surround does not count while fed");
ok(/foodLeft: \+foodLeft\(viewClock\)\.toFixed\(2\),\s*\n\s*foodCity: FOOD_CITY,/.test(src), "HUD gets foodLeft and foodCity");
ok(/state\.foodUntil \?\? 0,\s*\n\s*viewClock,\s*\n\s*\);/.test(src), "render gets foodUntil and the clock last");
ok(/case "food":/.test(src) && /emit\("food"/.test(src), "food event and its bite sound");

// ---- behaviour, evaluated from source ------------------------------------
const grab = (re, name) => {
  const m = src.match(re);
  if (!m) throw new Error("missing " + name);
  return m[0];
};
const fnSrc = (name) =>
  grab(new RegExp(`function ${name}\\([\\s\\S]*?\\n}\\n`), name);
const constSrc = (name) =>
  grab(new RegExp(`const ${name} = [\\s\\S]*?;\\n`), name);
const foodConsts = grab(/const FOOD_CITY = [\s\S]*?FOOD_NEAR = [\d.]+;\n/, "FOOD consts");

function harness(city, walls = []) {
  const state = {
    clock: 20,
    foodUntil: 0,
    frozenUntil: 21,
    snowUntil: 21.5,
    hold: 2,
    events: [],
    d: { x: 0, z: 0, a: 0, roll: null, swimDepth: 0 },
  };
  const events = [];
  const env = {
    state,
    london: { MAP: city },
    FOOD_SPOTS,
    FOOD_SECONDS,
    phase: "play",
    emit: (type, f) => events.push({ type, ...f }),
    headDepth: () => 0,
    // Walls: axis-aligned boxes [x0, x1, z0, z1].
    solid: (x, y, z) =>
      walls.some((w) => x >= w[0] && x <= w[1] && z >= w[2] && z <= w[3]),
  };
  const body =
    foodConsts +
    constSrc("foodLeft") +
    constSrc("fed") +
    fnSrc("foodSight") +
    fnSrc("eatFood") +
    "return { foodLeft, fed, eatFood, FOOD };";
  const api = new Function(...Object.keys(env), body)(...Object.values(env));
  return { ...api, state, events };
}

for (const city of ["yerevan", "paris", "london", "dubai"]) {
  const h = harness(city),
    s = FOOD_SPOTS[city];
  // Far away: nothing.
  h.state.d.x = s.x + 30;
  h.state.d.z = s.z;
  ok(!h.eatFood(h.state.d) && h.state.foodUntil === 0, `${city}: no bite from 30 m`);
  // Body within 8 m (facing away, so only the body test can pass).
  h.state.d.x = s.x + 7;
  h.state.d.a = Math.PI / 2;
  ok(h.eatFood(h.state.d), `${city}: body within 8 m eats`);
  ok(h.state.foodUntil === 30, `${city}: shield until clock + 10`);
  ok(h.state.frozenUntil === 20 && h.state.snowUntil === 20, `${city}: freeze and snow cleared`);
  ok(h.events.length === 1 && h.events[0].type === "food" && h.events[0].city === city, `${city}: one food event`);
  ok(!h.eatFood(h.state.d) && h.events.length === 1, `${city}: only once a round`);
  ok(h.fed() && Math.abs(h.foodLeft() - 10) < 1e-9, `${city}: fed, 10 s left`);
  h.state.clock = 30.01;
  ok(!h.fed() && h.foodLeft() === 0, `${city}: protection ends after 10 s`);
}
{
  // Snout: body 15 m away, facing the cart, snout 11.6 m ahead.
  const h = harness("yerevan"),
    s = FOOD_SPOTS.yerevan;
  h.state.d.x = s.x - 14;
  h.state.d.z = s.z;
  h.state.d.a = Math.PI / 2;
  ok(h.eatFood(h.state.d), "snout within 4 m eats");
}
{
  // A wall between body and cart blocks the bite.
  const s = FOOD_SPOTS.paris,
    h = harness("paris", [[s.x + 3.5, s.x + 4.5, s.z - 10, s.z + 10]]);
  h.state.d.x = s.x + 7;
  h.state.d.z = s.z;
  ok(!h.eatFood(h.state.d) && h.state.foodUntil === 0, "no bite through a wall");
}
{
  const h = harness("london"),
    s = FOOD_SPOTS.london;
  h.state.d.x = s.x + 5;
  h.state.d.z = s.z;
  h.state.d.roll = { k: "taxi" };
  ok(!h.eatFood(h.state.d), "no bite while riding");
  h.state.d.roll = null;
  h.state.d.swimDepth = 2;
  ok(!h.eatFood(h.state.d), "no bite while swimming");
}

console.log(bad ? `${bad} FAILED` : "all DC48 SIM checks pass");
process.exit(bad ? 1 : 0);
