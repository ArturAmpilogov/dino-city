// R26 CIVIL regression: node tools/check-r26-civil.mjs
// The shared civilian-contact rules (civil-contact.js) and each city that
// uses them, headless at a fixed 60 Hz: Yerevan's street-life cars (loaded
// through Vite's SSR loader for its JSON import), Dubai's boulevard traffic,
// Paris's parked avenue cars and London's stomp reaction. London's queue
// and walking-contact incident stay in check-r26-traffic.mjs.
import { readFileSync } from "node:fs";
import { createServer } from "vite";

const root = new URL("..", import.meta.url).pathname;
let bad = 0;
const ok = (cond, msg) => {
  console.log((cond ? "ok   " : "FAIL ") + msg);
  if (!cond) bad++;
};
const DT = 1 / 60;

// Just enough canvas for atlases and light-pool textures.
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

const vite = await createServer({
  root,
  logLevel: "error",
  server: { middlewareMode: true, hmr: false },
  appType: "custom",
});
try {
  // One module graph, so every city shares the one stomp hub.
  const load = (p) => vite.ssrLoadModule(p);
  const T = await load("three");
  const C = await load("/civil-contact.js");

  // ---- 1. The shared rules ---------------------------------------------------
  {
    const rel = {};
    // A car at the origin heading +x, 4.6 m long, 1.9 m wide.
    const at = (dx, dz, r = 2) => C.relate(dx, dz, r, 1, 0, 2.3, 0.95, rel);
    ok(at(0, 0) === C.HELD, "a foot on the roof holds the car");
    ok(at(2.6, 0) === C.HELD, "a foot over the nose holds it");
    ok(at(-2.6, 0) === C.TAIL, "a foot over the tail only lets it drive away");
    ok(at(10, 0) === C.AHEAD && Math.abs(rel.gap - 5.7) < 1e-9, `a foot 10 m ahead is a 5.7 m bumper gap (${rel.gap})`);
    ok(at(0, 3.0) === C.NONE, "a graze of the flank does not hold it");
    ok(at(-10, 0) === C.NONE && at(0, 6) === C.NONE, "behind or beside: no contact");
    ok(!C.clearAbove(2.0, 0, 1.55) && C.clearAbove(2.3, 0, 1.55), "feet clear a 1.55 m roof only above 2.15 m");
    ok(!C.clearAbove(5.0, 3.0, 1.55), "the road's own height counts (feet 5 m over a 3 m terrace)");
    const o = { s: 10, v: 8 };
    C.forward(o, 10.05, DT);
    ok(o.s === 10.05 && Math.abs(o.v - 3) < 1e-9, "forward() stops at its limit and trims the speed");
    C.forward(o, 9, DT);
    ok(o.s === 10.05 && o.v === 0, "forward() never moves back to a limit behind");
    ok(C.followAccel(10, 10, 5, 0) === -7, "following brakes at most 7 m/s^2");
    const feed = C.stompFeed();
    C.emitStomp(3, 4, 12.5, 4);
    const got = feed.take();
    ok(got.length === 1 && got[0].x === 3 && feed.take().length === 0, "a stomp reaches a feed once");
    feed.close();
    ok(C.stompStrength(2, got[0]) === 1 && C.stompStrength(12.5, got[0]) === 0, "full kick inside the core, none at the edge");
  }

  // A stand-in for the dinosaur (Object3D: position, rotation.y, visible).
  const dinoAt = (x, z, y = 0, a = 0) => {
    const d = new T.Object3D();
    d.position.set(x, y, z);
    d.rotation.y = a;
    return d;
  };

  // ---- 2. Yerevan: street-life cars -------------------------------------------
  {
    const { createStreetLife } = await load("/street-life.js");
    const fresh = () => {
      const life = createStreetLife(new T.Scene(), { all: [] }),
        { cars, graph } = life.debug;
      return { life, cars, graph };
    };
    // One car alone on the streets (the others taken off), so nothing else
    // is in its way. Streets are short graph pieces (about 6 m), so travel
    // is measured in the plane.
    const solo = (w, c) => {
      w.cars.length = 0;
      w.cars.push(c);
      return c;
    };
    const heading = (c) => [Math.cos(c.yaw), -Math.sin(c.yaw)];
    const run = (w, s, list, each) => {
      for (let t = 0; t < s; t += DT) {
        w.life(DT, false, list);
        each?.();
      }
    };
    // a. Approach: the dinosaur stands across the road 16 m ahead of each
    // car in turn. A car either stops short of it or has turned off down
    // another street first; none turns round, backs up, crushes or drives
    // into it.
    {
      const n = fresh().cars.length;
      let stopped = 0,
        turned = 0,
        uturn = 0,
        back = 0,
        inside = 0,
        crushed = 0,
        gaps = [];
      for (let k = 0; k < n; k++) {
        const w = fresh(),
          c = solo(w, w.cars[k]);
        if (c.kind === "bus") continue;
        run(w, 0.3, []);
        const [fx, fz] = heading(c),
          yaw0 = c.yaw,
          dino = dinoAt(c.x + fx * 16, c.z + fz * 16, 0, Math.atan2(fz, -fx)),
          rel = {};
        let e = c.e,
          s = c.s;
        run(w, 5, [dino], () => {
          if (c.e === e) back = Math.max(back, s - c.s);
          e = c.e;
          s = c.s;
          const d = Math.atan2(Math.sin(c.yaw - yaw0), Math.cos(c.yaw - yaw0));
          if (Math.abs(d) > (2 * Math.PI) / 3) uturn++;
          for (const disc of C.dinoDiscs(dino)) if (C.relate(disc[0] - c.x, disc[1] - c.z, disc[2], ...heading(c), c.len / 2, 0.95, rel) === C.HELD) inside++;
        });
        if (c.crushed) crushed++;
        const how = C.relate(dino.position.x - c.x, dino.position.z - c.z, 3.8, ...heading(c), c.len / 2, 0.95, rel);
        if (c.speed < 0.05 && how === C.AHEAD && rel.gap < 6) {
          stopped++;
          gaps.push(rel.gap);
        } else turned++;
      }
      ok(uturn === 0, "Yerevan: no car turns round into the oncoming lane for the dinosaur ahead");
      ok(back <= 1e-9, `Yerevan: approach is forward only (max back ${back.toFixed(4)} m)`);
      ok(inside === 0 && crushed === 0, "Yerevan: no car drives into or under the dinosaur");
      ok(stopped >= turned && Math.min(...gaps) > 0.2, `Yerevan: ${stopped} cars stop short of it (closest ${Math.min(...gaps).toFixed(2)} m), ${turned} turn off before it`);
    }
    // b. Walking onto a moving car: held on its springs, not crushed, no
    // shove, no lane slide; it drives on once the dinosaur leaves.
    {
      const w = fresh(),
        c = solo(w, w.cars.find((c) => c.kind === "sedan"));
      run(w, 0.5, []);
      const s0 = c.s,
        lane0 = c.laneCur,
        dino = dinoAt(c.x, c.z, 0, -c.yaw);
      let dip = 0,
        tilt = 0;
      run(w, 1.5, [dino], () => {
        dip = Math.min(dip, c.dip);
        tilt = Math.max(tilt, Math.abs(c.tilt));
      });
      ok(!c.crushed && c.held && c.speed === 0, "Yerevan: a walk onto a moving sedan holds it, uncrushed");
      ok(Math.abs(c.s - s0) < 0.25 && Math.abs(c.laneCur - lane0) < 1e-9, `Yerevan: held in place (moved ${(c.s - s0).toFixed(2)} m, no lane slide)`);
      ok(dip < -0.03 && tilt > 0.01, `Yerevan: visibly dips (${dip.toFixed(3)} m) and rocks (${tilt.toFixed(3)} rad)`);
      const [hx, hz] = [c.x, c.z];
      dino.position.set(c.x + 400, 0, c.z + 400);
      run(w, 3, [dino]);
      const went = Math.hypot(c.x - hx, c.z - hz);
      ok(!c.held && went > 2, `Yerevan: drives on once free (${went.toFixed(1)} m)`);
    }
    // c. Feet clear above the roof hold nothing.
    {
      const w = fresh(),
        c = solo(w, w.cars.find((c) => c.kind === "sedan"));
      run(w, 0.5, []);
      const [x0, z0] = [c.x, c.z];
      run(w, 0.5, [dinoAt(c.x, c.z, 2.6)]);
      ok(!c.held && Math.hypot(c.x - x0, c.z - z0) > 1, "Yerevan: feet 2.6 m up leave a sedan free to drive");
    }
    // d. A landed stomp flattens a car under it and kicks a bus.
    {
      const w = fresh(),
        bus = w.cars.find((c) => c.kind === "bus"),
        car = solo(w, w.cars.find((c) => c.kind === "sedan"));
      w.cars.push(bus);
      run(w, 0.2, []);
      C.emitStomp(car.x, car.z, 12.5, 4);
      C.emitStomp(bus.x, bus.z, 12.5, 4);
      let dip = 0;
      run(w, 0.4, [], () => (dip = Math.min(dip, bus.dip)));
      ok(car.crushed === 1, "Yerevan: a landed stomp flattens the car under it");
      ok(!bus.crushed && dip < -0.08, `Yerevan: a bus is kicked hard, not flattened (dip ${dip.toFixed(3)} m)`);
      w.life.reset();
      ok(!car.crushed, "Yerevan: reset puts the car back");
    }
  }

  // ---- 3. Dubai: the boulevard traffic -----------------------------------------
  {
    const { buildTraffic } = await load("/dubai-traffic.js");
    const layout = await load("/dubai-layout.js");
    const ground = (x, z) => layout.groundAt?.(x, z) ?? 0;
    const fresh = () => buildTraffic(new T.Scene(), false);
    const run = (w, s, dino, each) => {
      for (let t = 0; t < s; t += DT) {
        w.update(DT, t, null, dino);
        each?.();
      }
    };
    // Every lane of each direction keeps a positive bumper gap and nobody
    // drives backwards, a minute long, with the dinosaur standing in the
    // clockwise lanes of the north straight (by the Mall rank).
    {
      const w = fresh(),
        cars = w.cars,
        L = (c) => w.specs[c.type].L,
        last = new Map();
      const dino = dinoAt(40, -164 + 3.5, ground(40, -160), Math.PI / 2);
      let back = 0,
        overlap = Infinity,
        held = 0;
      run(w, 60, dino, () => {
        for (const c of cars) {
          const was = last.get(c);
          if (was !== undefined) {
            let d = (c.s - was) * c.dir;
            if (d < -100) d += w.loop; // across the loop's seam
            back = Math.max(back, -d);
          }
          last.set(c, c.s);
          if (c.held) held++;
        }
        // Same direction, same lane (settled), bumper to bumper.
        for (const a of cars)
          for (const b of cars) {
            if (a === b || a.dir !== b.dir || Math.abs(a.oOut - b.oOut) > 1.2) continue;
            const d = Math.abs(a.s - b.s);
            if (d < 20) overlap = Math.min(overlap, d - (L(a) + L(b)) / 2);
          }
      });
      ok(back <= 1e-6, `Dubai: traffic round the dinosaur never moves backwards (max ${back.toFixed(4)} m)`);
      ok(overlap >= 0, `Dubai: no vehicles overlap in a lane (min bumper gap ${overlap.toFixed(2)} m)`);
      const stopped = cars.filter((c) => c.dir === 1 && c.v < 0.05 && c.mode === "drive").length;
      ok(stopped > 0, `Dubai: clockwise traffic queues for the dinosaur (${stopped} stopped)`);
      // The dinosaur leaves: the queue drains.
      dino.position.set(0, -500, 0);
      run(w, 20, dino);
      const still = cars.filter((c) => c.mode === "drive" && c.v < 0.05).length;
      ok(still === 0, `Dubai: the queue drains once it leaves (${still} still stopped)`);
    }
    // Stepping onto a moving car: held, no lane slide, springs; then free.
    {
      const w = fresh(),
        c = w.cars.find((c) => c.mode === "drive" && c.oTarget === c.oOut);
      run(w, 0.2, null);
      const p = w.at(c);
      const dino = dinoAt(p.x, p.z, ground(p.x, p.z), 0);
      const s0 = c.s,
        o0 = c.oOut;
      let dip = 0;
      run(w, 1.5, dino, () => (dip = Math.min(dip, c.dip)));
      let moved = Math.abs(c.s - s0);
      if (moved > w.loop / 2) moved = w.loop - moved;
      ok(c.held && c.v === 0, "Dubai: a car the dinosaur steps on is held");
      ok(moved < 0.6 && c.oOut === o0, `Dubai: held in its lane (moved ${moved.toFixed(2)} m)`);
      ok(dip < -0.03, `Dubai: it dips on its springs (${dip.toFixed(3)} m)`);
      const s1 = c.s;
      dino.position.set(0, -500, 0);
      run(w, 3, dino);
      let gone = Math.abs(c.s - s1);
      if (gone > w.loop / 2) gone = w.loop - gone;
      ok(!c.held && gone > 2, `Dubai: pulls away once free (${gone.toFixed(1)} m)`);
    }
    // Feet clear above the roof; a landed stomp.
    {
      const w = fresh(),
        c = w.cars.find((c) => c.mode === "drive");
      run(w, 0.2, null);
      const p = w.at(c),
        g = ground(p.x, p.z);
      run(w, 0.3, dinoAt(p.x, p.z, g + w.specs[c.type].H + 1));
      ok(!c.held && c.v > 1, "Dubai: feet clear above the roof leave the car driving");
      const q = w.at(c);
      C.emitStomp(q.x, q.z, 12.5, 4);
      let dip = 0,
        squash = 0;
      run(w, 0.4, null, () => {
        dip = Math.min(dip, c.dip);
        squash = Math.max(squash, c.squash);
      });
      ok(dip < -0.08 && squash > 0.15, `Dubai: a landed stomp squats (${dip.toFixed(3)} m) and squashes (${squash.toFixed(2)}) it`);
    }
  }

  // ---- 4. Paris: parked avenue cars ---------------------------------------------
  {
    const { buildAvenues } = await load("/paris-avenues.js");
    const map = JSON.parse(readFileSync(new URL("../paris-map.json", import.meta.url), "utf8"));
    const scene = new T.Scene(),
      av = buildAvenues(scene, false, map),
      { parked, slots, rideU, solid, lights } = av.update.debug;
    const meshes = [];
    scene.traverse((o) => o.isMesh && meshes.push(o));
    ok(meshes.length === 2 && solid && lights, `Paris: still two avenue meshes (${meshes.length})`);
    const pose = solid.geometry.attributes.carPose,
      ids = new Set();
    for (let i = 0; i < pose.count; i++) if (pose.getX(i) > 0) ids.add(pose.getX(i));
    ok(ids.size === parked.length && parked.length > 20, `Paris: every parked car (${parked.length}) is tagged for its springs`);
    const camera = new T.PerspectiveCamera();
    const run = (s, dino) => {
      for (let t = 0; t < s; t += DT) av.update(DT, camera, dino);
    };
    const c = parked[5],
      x0 = c.x,
      z0 = c.z;
    const dino = dinoAt(c.x, c.z, 0);
    let dip = 0,
      slotSeen = false;
    for (let t = 0; t < 1.2; t += DT) {
      av.update(DT, camera, dino);
      dip = Math.min(dip, c.dip);
      if (c.slot >= 0 && rideU.carRide.value[c.slot].x === c.id) slotSeen = true;
    }
    ok(c.held && slotSeen && dip < -0.03, `Paris: a car stepped on squats on its springs (${dip.toFixed(3)} m) via its shader slot`);
    ok(c.x === x0 && c.z === z0, "Paris: it stays parked where it was");
    dino.position.set(-1000, 0, -1000);
    run(3);
    ok(!c.held && c.slot === -1 && slots.every((s) => s === null), "Paris: it settles and frees its slot once the dinosaur leaves");
    run(0.5, dinoAt(c.x, c.z, 3));
    ok(c.slot === -1, "Paris: feet clear above a roof do nothing");
    C.emitStomp(c.x, c.z, 12.5, 4);
    let squash = 0,
      kicked = 0;
    for (let t = 0; t < 0.4; t += DT) {
      av.update(DT, camera, null);
      squash = Math.max(squash, c.squash);
      kicked = Math.max(kicked, slots.filter(Boolean).length);
    }
    ok(squash > 0.2, `Paris: a landed stomp squashes the car under it (${squash.toFixed(2)})`);
    ok(kicked >= 1 && kicked <= 8, `Paris: the stomp wakes at most 8 cars (${kicked})`);
  }

  // ---- 5. London: a landed stomp kicks the bridge traffic --------------------------
  {
    const { buildTraffic } = await load("/london-traffic.js");
    const update = buildTraffic(new T.Scene(), false),
      camera = new T.PerspectiveCamera(60, 16 / 9, 0.5, 250);
    camera.position.set(120, 70, 130);
    camera.lookAt(120, 0, 48);
    const hidden = new T.Object3D();
    hidden.visible = false;
    update(DT, camera, hidden, [], []);
    const car = update.lanes.flatMap((l) => l.cars).find((c) => c.px !== undefined);
    const s0 = car.s;
    C.emitStomp((car.px + car.qx) / 2, (car.pz + car.qz) / 2, 12.5, 4);
    let dip = 0,
      squash = 0,
      flare = 0;
    for (let t = 0; t < 0.5; t += DT) {
      update(DT, camera, hidden, [], []);
      dip = Math.min(dip, car.dip);
      squash = Math.max(squash, car.squash);
      flare = Math.max(flare, car.flare);
    }
    ok(dip < -0.06 && squash > 0.1 && flare > 0.9, `London: a landed stomp kicks a ${car.kind} (dip ${dip.toFixed(3)}, squash ${squash.toFixed(2)})`);
    ok(car.s >= s0, "London: and never shoves it backwards");
    update.dispose();
  }
} finally {
  await vite.close();
}

if (bad) {
  console.error(`${bad} check(s) failed`);
  process.exit(1);
}
console.log("R26 civil traffic checks passed");
