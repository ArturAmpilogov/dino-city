// Civilian traffic contact with the dinosaur: the rules London's traffic was
// tuned on (Codex Request 26), shared by London (london-traffic.js), Yerevan
// (street-life.js), Dubai (dubai-traffic.js) and Paris's parked cars
// (paris-avenues.js). Each city keeps its own streets and queueing; this
// module only decides how a vehicle meets the dinosaur and how it reacts.
//
//   - Approach: a vehicle brakes progressively for what is ahead of it and
//     stops firmly STOP short of the dinosaur (GAP behind a vehicle). It only
//     ever drives forward: forward() never moves it back or past its limit.
//   - Walking contact: a vehicle the dinosaur stands on (or over its nose)
//     is held where it is. It dips, rocks and flares its brake lights, then
//     drives on once the dinosaur has moved off. Walking never crushes it.
//   - Height: feet more than CLEAR above the roof (over the road the vehicle
//     stands on) hold nothing, so a leap over a car does not stop it.
//   - Landed stomp: arena.js calls emitStomp() once per real landing; each
//     traffic system drains its own stompFeed() and gives vehicles near the
//     landing a stronger kick (deeper squat, a squash, a big rock, spray).
//
// All of it is plain arithmetic on the vehicle's own fields: no objects per
// frame, no draws. Reactions are seeded from the vehicle (`side`), never from
// a shared random stream peers replay.

// Contact rules (m, m/s): the bumper gap kept in a queue, how far short of a
// blockage a vehicle stops, the most a held vehicle may give backwards in all
// and how fast, and how far the feet must be above a roof to leave it free.
export const GAP = 1.5,
  STOP = 0.4,
  YIELD = 0.6,
  YIELD_V = 1.2,
  CLEAR = 0.6;

// The dinosaur's footprint as discs [x, z, r, feetY]: body, head, hips and
// tail (metres; feetY is its world height). Fills and returns `out`.
export function dinoDiscs(dino, out = []) {
  out.length = 0;
  if (!dino || dino.visible === false || !dino.position) return out;
  const { x, z } = dino.position,
    a = dino.rotation?.y ?? 0,
    fx = Math.sin(a),
    fz = Math.cos(a),
    y = Number.isFinite(dino.position.y) ? dino.position.y : 0;
  out.push(
    [x, z, 3.8, y],
    [x + fx * 4.8, z + fz * 4.8, 2.4, y],
    [x - fx * 5.5, z - fz * 5.5, 2.6, y],
    [x - fx * 9.5, z - fz * 9.5, 1.6, y],
  );
  return out;
}

// Whether feet at world height feetY are clear above a roof `roof` metres
// high on ground at groundY (then the vehicle is free to drive).
export const clearAbove = (feetY, groundY, roof) => feetY - groundY > roof + CLEAR;

// How a disc (centre dx, dz from the vehicle's centre, radius r) meets a
// vehicle heading (fx, fz) with half length `half` and half width `hw`.
// Returns NONE, HELD (on the body or over the nose: hold), TAIL (over the
// tail only: drive away from it) or AHEAD (then `out.gap` is the bumper gap).
export const NONE = 0,
  HELD = 1,
  TAIL = 2,
  AHEAD = 3;
export function relate(dx, dz, r, fx, fz, half, hw, out) {
  const along = dx * fx + dz * fz,
    lat = Math.abs(dx * fz - dz * fx);
  out.gap = Infinity;
  if (lat > r + hw) return NONE;
  if (along - r > half) {
    out.gap = along - r - half;
    return AHEAD;
  }
  if (along + r < -half) return NONE;
  // Standing on the vehicle needs the foot over its body, not a graze of
  // the flank.
  if (lat > r + hw - 0.2) return NONE;
  return along > -half * 0.5 ? HELD : TAIL;
}

// Car following: keep 2.5 m plus 1.1 s, braking progressively for the gap
// (m) to something moving at leadV ahead. Returns the acceleration (m/s^2),
// at most 7 m/s^2 of braking; `gain` scales pulling away.
export function followAccel(v, cruise, gap, leadV, gain = 1.4) {
  const want = 2.5 + v * 1.1 + (v * (v - leadV)) / 6,
    free = 1 - Math.pow(v / cruise, 4);
  return Math.max(-7, gain * (free - (want / Math.max(0.2, gap)) ** 2));
}

// Moves o.s on by o.v * dt, never past `limit` and never backwards; trims
// o.v to the distance actually covered.
export function forward(o, limit, dt) {
  const next = Math.min(o.s + o.v * dt, limit);
  if (next <= o.s) o.v = 0;
  else {
    if (next < o.s + o.v * dt) o.v = (next - o.s) / dt;
    o.s = next;
  }
}

// The fields a vehicle needs for its springs: nose pitch, side roll (tilt),
// body dip and squash with their rates, brake-light flare and tyre spray
// (0..1) with the spray's cooldown, and whether it is held.
export function addRide(car) {
  car.held = false;
  car.pitch = car.pitchV = 0;
  car.tilt = car.tiltV = 0;
  car.dip = car.dipV = 0;
  car.squash = car.squashV = 0;
  car.flare = car.spray = car.sprayWait = 0;
  return car;
}

// The dinosaur steps on a vehicle: it squats, rocks to `side` (+1 or -1)
// and flares its brake lights, with a puff of spray. k < 1 for heavy ones.
export function bump(car, k, side) {
  car.dipV -= 0.9 * k;
  car.tiltV += side * 0.4 * k;
  car.pitchV += 0.12 * k;
  car.flare = 1;
  if (car.sprayWait <= 0) {
    car.spray = 0.8;
    car.sprayWait = 1.6;
  }
}

// A landed stomp k (0..1, from stompStrength) away: a hard squat, a squash
// of the body that springs back, a big rock, brake lights and spray.
export function stompHit(car, k, side) {
  if (!(k > 0)) return;
  car.dipV -= 2.4 * k;
  car.tiltV += side * 1.1 * k;
  car.pitchV += 0.3 * k;
  car.squash = Math.max(car.squash, 0.3 * k);
  car.squashV = 0;
  car.flare = 1;
  car.spray = Math.max(car.spray, k);
  car.sprayWait = 1.6;
}

// Damped springs, once per step: the nose dips under braking (decel from v0
// to car.v over dt) and lifts a touch pulling away, a rock dies away, the
// body sags while held and a squash springs back. Hard braking flares the
// brake lights and, from speed, throws spray at most every 1.6 s.
export function settle(car, dt, v0 = car.v ?? 0, held = car.held) {
  if (!(dt > 0)) return;
  const decel = (v0 - (car.v ?? 0)) / dt,
    pitchTo = Math.max(-0.012, Math.min(0.03, decel * 0.0045)),
    dipTo = held ? -0.05 : 0;
  car.pitchV += ((pitchTo - car.pitch) * 70 - car.pitchV * 10) * dt;
  car.pitch += car.pitchV * dt;
  car.tiltV += (-car.tilt * 55 - car.tiltV * 4.5) * dt;
  car.tilt += car.tiltV * dt;
  car.dipV += ((dipTo - car.dip) * 80 - car.dipV * 7) * dt;
  car.dip += car.dipV * dt;
  car.squashV += (-car.squash * 18 - car.squashV * 7) * dt;
  car.squash = Math.max(0, Math.min(0.4, car.squash + car.squashV * dt));
  car.flare = Math.max(0, car.flare - 1.6 * dt);
  car.spray = Math.max(0, car.spray - 2.2 * dt);
  car.sprayWait = Math.max(0, car.sprayWait - dt);
  if (decel > 2.5) car.flare = Math.max(car.flare, Math.min(1, decel / 6));
  if (decel > 4.5 && v0 > 3 && car.sprayWait <= 0) {
    car.spray = 1;
    car.sprayWait = 1.6;
  }
}

// Whether a vehicle's springs are back at rest (Paris frees its slot then).
export const atRest = (car) =>
  !car.held &&
  Math.abs(car.dip) + Math.abs(car.tilt) + Math.abs(car.pitch) + car.squash < 2e-3 &&
  Math.abs(car.dipV) + Math.abs(car.tiltV) + Math.abs(car.pitchV) + Math.abs(car.squashV) < 2e-2;

// Landed stomps. arena.js emits one per real landing; each traffic system
// owns a feed and drains it in its own update. A feed keeps the last few.
const feeds = new Set();
export function emitStomp(x, z, radius = 12.5, core = 4) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return;
  for (const q of feeds) {
    if (q.length >= 4) q.shift();
    q.push({ x, z, radius, core });
  }
}
const NOTHING = [];
export function stompFeed() {
  const q = [];
  feeds.add(q);
  return {
    take: () => (q.length ? q.splice(0) : NOTHING),
    close: () => feeds.delete(q),
  };
}
// How hard a stomp at distance d hits: 1 inside its core, fading to 0 at
// its radius.
export function stompStrength(d, stomp) {
  if (d >= stomp.radius) return 0;
  if (d <= stomp.core) return 1;
  return 1 - (d - stomp.core) / (stomp.radius - stomp.core);
}
