// R26 TRAFFIC regression: node tools/check-r26-traffic.mjs
// Runs london-traffic.js's own simulation headless at a fixed 60 Hz and
// replays the reported incident: a cab queued 2.1 m behind a stopped bus on
// the bridge, the dinosaur steps onto the bus, then walks off ahead. Also
// checks forward-only queues, the airborne release, and that only a sleigh
// projects its reindeer team ahead of a crew vehicle.
import * as T from "three";

// Just enough canvas for the light-pool texture.
globalThis.document ??= {
  createElement: () => ({
    getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }),
  }),
};
const { buildTraffic } = await import("../london-traffic.js");

let bad = 0;
const ok = (cond, msg) => {
  console.log((cond ? "ok   " : "FAIL ") + msg);
  if (!cond) bad++;
};
const DT = 1 / 60;

function world() {
  const scene = new T.Scene(),
    update = buildTraffic(scene, false),
    camera = new T.PerspectiveCamera(60, 16 / 9, 0.5, 250);
  camera.position.set(120, 70, 130);
  camera.lookAt(120, 0, 48);
  const dino = new T.Object3D();
  dino.visible = false;
  return { update, camera, dino, lanes: update.lanes };
}
const run = (w, seconds, vans = [], each) => {
  for (let t = 0; t < seconds; t += DT) {
    w.update(DT, w.camera, w.dino, vans, []);
    each?.();
  }
};
// A lane point on the bridge (x about 120) and the lane's heading there.
function onBridge(lane) {
  const i = lane.xs.findIndex((x, k) => k > 0 && Math.abs(x - 120) < 0.6 && Math.abs(lane.zs[k] - 48) < 8);
  const a = Math.atan2(lane.xs[i + 1] - lane.xs[i], lane.zs[i + 1] - lane.zs[i]);
  return { i, s: lane.ss[i], x: lane.xs[i], z: lane.zs[i], a };
}
const all = (lanes) => lanes.flatMap((l) => l.cars);

// 1. Normal queues: forward only, never overlapping, over a minute.
{
  const w = world(),
    last = new Map();
  let back = 0,
    overlap = Infinity;
  run(w, 60, [], () => {
    for (const lane of w.lanes) {
      for (let n = 0; n < lane.cars.length; n++) {
        const c = lane.cars[n],
          was = last.get(c);
        if (was !== undefined) back = Math.max(back, was - c.s);
        last.set(c, c.s);
        const lead = lane.cars[n + 1];
        if (lead) overlap = Math.min(overlap, lead.s - lead.half - (c.s + c.half));
      }
    }
  });
  ok(back <= 1e-9, `free traffic never moves backwards (max ${back.toFixed(4)} m)`);
  ok(overlap >= 0, `free traffic never overlaps (min gap ${overlap.toFixed(2)} m)`);
}

// 2. The incident: bus stopped, cab 2.1 m behind, dinosaur steps on the bus.
function incident(kind) {
  const w = world(),
    lane = w.lanes[0],
    cars = all(w.lanes),
    car = cars.find((c) => c.kind === kind),
    follower = cars.find((c) => c.kind === "cab" && c !== car),
    p = onBridge(lane);
  for (const l of w.lanes) l.cars = l.cars.filter((c) => c !== car && c !== follower);
  car.s = car.reach = p.s;
  follower.s = follower.reach = p.s - car.half - follower.half - 2.1;
  car.v = follower.v = 0;
  // Keep the bridge lane to these two (the far end is a long way off).
  lane.cars = [...lane.cars.filter((c) => c.s < follower.s - follower.half - 40), follower, car];
  const along = (m) => [p.x + Math.sin(p.a) * m, p.z + Math.cos(p.a) * m];
  w.dino.visible = true;
  w.dino.position.set(...[along(2.5)].map(([x, z]) => [x, 0, z])[0]);
  w.dino.rotation.y = p.a + Math.PI / 2;
  let minGap = Infinity,
    maxBackV = 0,
    lowest = car.s,
    dip = 0,
    tilt = 0,
    flare = 0,
    spray = 0,
    prev = [car.s, follower.s];
  const watch = () => {
    minGap = Math.min(minGap, car.s - car.half - (follower.s + follower.half));
    maxBackV = Math.max(maxBackV, (prev[0] - car.s) / DT, (prev[1] - follower.s) / DT);
    prev = [car.s, follower.s];
    lowest = Math.min(lowest, car.s);
    dip = Math.min(dip, car.dip);
    tilt = Math.max(tilt, Math.abs(car.tilt));
    flare = Math.max(flare, car.flare);
    spray = Math.max(spray, car.spray);
  };
  run(w, 1.5, [], watch);
  const heldAt = car.s,
    settled = Math.abs(car.dip + 0.05) < 0.01 && Math.abs(car.tilt) < 0.01;
  // The dinosaur walks off 38 m ahead (as in the reported repro).
  const [x2, z2] = along(38);
  w.dino.position.set(x2, 0, z2);
  w.dino.rotation.y = p.a;
  run(w, 2.8, [], watch);
  const label = `${kind} stepped on, cab 2.1 m behind`;
  ok(car.held === false, `${label}: released`);
  ok(minGap >= 0, `${label}: never overlaps the cab (min gap ${minGap.toFixed(2)} m)`);
  ok(maxBackV <= 1.25, `${label}: no backward shove (max ${maxBackV.toFixed(2)} m/s)`);
  ok(p.s - lowest <= 0.6 + 1e-6, `${label}: total give ${(p.s - lowest).toFixed(2)} m <= 0.6 m`);
  ok(dip < -0.03 && tilt > 0.01, `${label}: visibly dips (${dip.toFixed(3)} m) and rocks (${tilt.toFixed(3)} rad)`);
  ok(settled, `${label}: settles while held`);
  ok(flare > 0.9 && spray > 0.5, `${label}: brake lights flare and spray puffs`);
  ok(car.s - heldAt > 0.4, `${label}: drives on after release (${(car.s - heldAt).toFixed(2)} m)`);
  ok(car.s + car.half < p.s + 38 - 3.8 - 1.4, `${label}: stops short of the dinosaur ahead`);
  return w;
}
incident("bus");
incident("cab");

// 3. Airborne: feet clear above the roof free the vehicle; on the roof holds.
for (const [y, held] of [
  [4.4, true],
  [5.2, false],
]) {
  const w = world(),
    lane = w.lanes[0],
    car = all(w.lanes).find((c) => c.kind === "bus"),
    p = onBridge(lane);
  for (const l of w.lanes) l.cars = l.cars.filter((c) => c !== car);
  lane.cars = [...lane.cars.filter((c) => c.s < p.s - 40), car];
  car.s = car.reach = p.s;
  car.v = 0;
  w.dino.visible = true;
  w.dino.position.set(p.x, y, p.z);
  run(w, 0.5);
  ok(car.held === held, `dinosaur feet at ${y} m over a bus: ${held ? "held" : "free to drive"}`);
}

// 4. A crew vehicle across a kerb lane: only a sleigh reaches the far lane.
for (const sleigh of [false, true]) {
  const w = world(),
    lane = w.lanes[0],
    far = w.lanes[1],
    p = onBridge(lane),
    van = new T.Object3D();
  if (sleigh) van.add(Object.assign(new T.Group(), { name: "santa-sleigh" }));
  // Facing across the road towards the opposite kerb lane, 8.7 m away.
  const ax = p.a + Math.PI / 2,
    probe = (turn) => {
      van.rotation.y = ax + turn;
      van.position.set(p.x, 0, p.z);
      w.update(0, w.camera, w.dino, [van], []);
      return far.blocks.length;
    };
  const n = Math.max(probe(0), probe(Math.PI));
  ok(sleigh ? n > 0 : n === 0, `${sleigh ? "sleigh" : "van"} facing across: ${sleigh ? "reindeer reach" : "no reach into"} the far lane (${n / 3} spans)`);
}

if (bad) {
  console.error(`${bad} check(s) failed`);
  process.exit(1);
}
console.log("R26 traffic checks passed");
