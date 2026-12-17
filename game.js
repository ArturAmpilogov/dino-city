import {
  createMotionBuffer,
  poseJump,
  JUMP_CONTACT,
  JUMP_COOLDOWN,
} from "./motion.js";
import { createNavigation } from "./navigation.js";
// PLAYER-21 i18n: every visible string here comes from locales/<lang>/game.json.
// Network state, events and the HUD/phase contracts keep their stable English
// identifiers (state.result, shotBlocked() reasons, roller ids); only what is
// shown is translated.
import { t } from "./i18n.js";
import { introAudio } from "./sound.js";
import { crushedCars, applyCrushedCars } from "./parked-cars.js"; // Q7 crush sync
import {
  vehicleDamage,
  applyVehicleDamage,
  resetStreet,
  viewYaw,
} from "./arena.js"; // dent sync
import { contains, distance, near, prepare } from "./footprint.js";
// LONDON29: the London map's river, bridge, swimming and Eye (?map=london).
import * as london from "./london-physics.js";
import {
  DART_SPEED,
  DART_HEIGHT,
  BODY_HEIGHT,
  surfacePoint,
  HIT_RADIUS,
  STUCK_TIME,
  missEnd,
} from "./darts.js";
import {
  buildings,
  fixed,
  PLAY_RADIUS,
  dino,
  vans,
  render,
  updateDemolition,
  showCombatEffects,
  STOMP_RADIUS,
  STOMP_TIME,
  DART_TIME,
} from "./arena.js";
import { missFeedback } from "./effects.js";
// DC48: the secret food cart per map and its protection time.
import { FOOD_SPOTS, FOOD_SECONDS } from "./food-spots.js";
// DC53 SIM: festive wearables (STYLE lane) and mystery presents (GIFTS lane).
import { createDressUp } from "./dress-up.js";
import { createGifts } from "./mystery-gifts.js";
import { GIFTS } from "./gift-spots.js";
import * as T from "three";
// arena.js exports crackBuilding(id, stage, x, z) for the staged cracks; a
// namespace import keeps the game booting on a tree without it yet.
import * as arenaExports from "./arena.js";
// ui.js (DOM only) draws the HUD, toasts, keycaps and the pause overlay. It
// is optional here so the game still runs while it is being written.
const uiModule = import.meta.glob("./ui.js", { eager: true })["./ui.js"];
// fire-engine.js (FIRE lane) draws the engine, its ladder and the jet, and
// decides whether a spray lands. Optional, like ui.js, with a local fallback.
const fireModule = import.meta.glob("./fire-engine.js", { eager: true })[
  "./fire-engine.js"
];
// santa.js (ART lane) draws the sleigh, reindeer and snowburst fireworks. It
// loads lazily after boot as its own chunk; the game runs without it.
const santaLoader = import.meta.glob("./santa.js")["./santa.js"];
// DC52 HAT: santa-hat.js crowns the dinosaur once Santa's sleigh is knocked
// down; loaded lazily with santa.js, visual only.
const hatLoader = import.meta.glob("./santa-hat.js")["./santa-hat.js"];
const noop = () => {};
const LONDON = london.LONDON;
// Paris DC35 CORE: Paris (?map=paris) shares London's river rules (the Seine
// in the Thames's place, Pont d'Iéna on the deck band) but not the Eye.
const PARIS = london.PARIS,
  RIVER = london.RIVER_MAP,
  // DC43 GAME: Downtown Dubai (?map=dubai), dry like Yerevan, the lake fixed.
  DUBAI = london.DUBAI,
  SPAWN = DUBAI
    ? london.DUBAI_SPAWN
    : { x: 10, z: 10, a: PARIS ? Math.atan2(235, 38) : -0.95 };
// DC43 BANKFIX: Burj Lake keeps every body out (no swimming in Dubai).
// city.js lists the lake's low slabs (name "Burj Lake") among the fixed
// blocks, so circles collide with them as with any block; the drawn boxes of
// vans, the sleigh and roller pairs are kept dry by london-physics (BOXED).
// BOXED: maps where a vehicle's whole drawn body must stay off the water.
const BOXED = RIVER || DUBAI;
// DC51 WATER: maps where the dinosaur on foot swims (the river, Burj Lake).
// On Dubai it jumps in from the promenade (london.jumpIn) and out again;
// while its root is in the lake, lakeSwim (set in move()) makes valid() and
// overlap() keep its whole body in the water instead of on land.
const SWIM = RIVER || DUBAI;
let lakeSwim = false;
// LONDON29: set while a body moves, read by valid(), which reset() already
// calls at load (so declared before it). onWheels: the dinosaur rides a
// roller (the roller's rules apply). riverBody: the body whose whole drawn
// extent (a van's nose, the sleigh's reindeer, a roller pair) must stay off
// the water; null for the dinosaur on foot and outside London.
let onWheels = false,
  riverBody = null;
// DC38 kiosk state (see syncKiosks): declared before the first reset(),
// whose placeRollers() runs valid().
let smashedSet = new Set(),
  kioskGone = [],
  kioskKey = null;
const kioskShown = new WeakMap();
// DC46 PALMSYNC state (see syncPalms): palms this peer felled from the
// replayed Dubai landings, the ring's bound, and the replay's cache keys.
const DUBAI_STOMP_CAP = 64,
  PALM_PREFIX = "tree-dubai-";
let palmFallen = new Set(),
  palmRev = 0,
  palmSeen = 0,
  palmRound = null,
  palmFixedLen = -1,
  palmList = [];
// DC46: a footprint flagged trigger (stomp target only, e.g. a palm) never
// stands in anyone's way: no collision, head clearance or dart cover.
const standing = (block) =>
  !block.trigger && !(block.kioskId && smashedSet.has(block.kioskId));
const ui = {
  initUI: uiModule?.initUI ?? noop,
  setPlaying: uiModule?.setPlaying ?? noop,
  showKeys: uiModule?.showKeys ?? noop,
  hud: uiModule?.hud ?? noop,
  toast: uiModule?.toast ?? noop,
  pauseOverlay: uiModule?.pauseOverlay ?? noop,
  clearToasts: uiModule?.clearToasts ?? noop,
};
// The jump timing lives in motion.js; re-exported for older importers.
export {
  poseJump,
  JUMP_CROUCH,
  JUMP_AIRTIME,
  JUMP_CONTACT,
  JUMP_END,
  JUMP_HEIGHT,
  JUMP_GRAVITY,
  JUMP_COOLDOWN,
} from "./motion.js";

const el = (id) => document.getElementById(id),
  keys = new Set(),
  crews = new Map(),
  remoteKeys = new Map();
const room = new URLSearchParams(location.search).get("room");
const audio = introAudio(el("sound"), !!room);
const guestMotion = createMotionBuffer();
let peer,
  link,
  slot = -1,
  role = "dino",
  // The solo fire engine: role stays "vet" (slot 0), this flag says hose.
  fireRole = false,
  // The solo Santa sleigh: role stays "vet" (slot 0), this flag says magic.
  santaRole = false,
  phase = "preview",
  state,
  hosted = false,
  generation = 0,
  networkTime = 0;
// PLAYER-26 rooms: the host picks 2-4 humans (itself included). Every round
// deals the four seats, the dinosaur ("d") and crews 0 (dart vet), 1 (Santa)
// and 2 (fire engine): one random human is the dinosaur, the other humans
// take random crews, and the computer drives every seat left (null).
// Owners are "host" or a guest's peer id. crews is keyed by peer id;
// remoteKeys and remoteLatch by seat.
const SEATS = ["d", 0, 1, 2];
let seats = {},
  wanted = 2,
  // A guest's view of the room's occupancy, from the host's lobby messages.
  lobbyInfo = null;
const seatOf = (owner) => SEATS.find((s) => seats[s] === owner);
const humanCount = () => crews.size + 1;
const roomStatus = () =>
  t("game.roomWaiting", {
    count: humanCount(),
    total: wanted,
    bots: 4 - wanted,
  });
// Plays the given seat on this peer: role, crew slot and the crew's tool.
function takeSeat(s) {
  role = s === "d" ? "dino" : "vet";
  slot = s === "d" ? -1 : s;
  santaRole = s === 1;
  fireRole = s === 2;
}
function deal() {
  const humans = ["host", ...crews.keys()],
    dinoOwner = humans.splice(Math.floor(Math.random() * humans.length), 1)[0],
    open = [0, 1, 2];
  for (let k = open.length - 1; k > 0; k--) {
    const j = Math.floor(Math.random() * (k + 1));
    [open[k], open[j]] = [open[j], open[k]];
  }
  seats = { d: dinoOwner };
  open.forEach((s, k) => (seats[s] = humans[k] ?? null));
  takeSeat(seatOf("host"));
}
const actor = (x, z, a = 0) => ({ x, z, a, down: 0, cool: 0, flash: 0 });
// The Underfoot choice is gone (G5): the opening scene keeps its minibuses
// until arena.js stops reading this, and the rollers stand beside them.
const UNDERFOOT = "minibus";
// Host-only: the dinosaur's smoothed velocity for leading darts, and ids.
let dinoVX = 0,
  dinoVZ = 0,
  jumpId = 0,
  dartId = 0,
  eventId = 0,
  roarCount = 0,
  // Roars: the next planned one (round clock) and the last of any kind.
  nextRoar = 0,
  lastRoar = -9,
  mountCool = 0,
  // The roller just left, until the dinosaur is clear of it.
  steppedOff = null,
  // Each fresh press of the action starts a new hold (miss cues, GAMER-6).
  holdId = 0,
  // Seconds until the next "edge of the arena" event may go out.
  edgeCool = 0,
  // The AI dinosaur's chosen wall point, refreshed four times a second.
  aiWall = null;
// PLAYER-17: every building takes SECTION_HITS landed stomps, each knocking
// one section off (buildingStage 1, 2, then 3, the last of it). The dinosaur
// wins at GOAL_NEED sections, worth ten whole buildings. Sections are read
// from the replicated state (3 per broken building plus the partial hits in
// dmg), so host and guests can never count differently.
const SECTION_HITS = 3,
  GOAL_NEED = 30,
  SECTION_PTS = 20,
  LEVEL_BONUS = 80;
// DC46 SIM: a stomped crew is down VAN_DOWN s (never a win by itself), then
// gets up clear of trouble with VAN_GUARD s in which no stomp knocks it
// down again. Its VAN_PTS count once per van per round.
const VAN_DOWN = 6,
  VAN_GUARD = 2,
  VAN_PTS = 50;
// DC41 SIM: Paris adds towerHits (0..SECTION_HITS) to the same sum: one
// section per landing at an Eiffel foot; the third levels the tower, which
// then counts as one building levelled. Older snapshots lack it (0).
// DC46: the market stalls' section credit is gone (KIOSK_PTS below).
const MARKET_PREFIX = "paris-market-",
  TOWER_PREFIX = "paris-eiffel-",
  TOWER_FEET = [0, 1, 2, 3].map((i) => TOWER_PREFIX + i);
const towerHitsOf = (s) =>
  Math.min(SECTION_HITS, Math.max(0, s.towerHits ?? 0));
const towerDown = (s) => towerHitsOf(s) >= SECTION_HITS;
// DC42 SIM: special breakable landmarks on the same fixed-kiosk plumbing.
// Each takes SECTION_HITS landings in reach of any of its footprints (one
// goal section each; builders show it through setLandmarkHits(n)); the last
// adds its id to smashedKiosks (setSmashed(true), collision gone). Only a
// building counts as levelled (the Royal Festival Hall); the Yerevan tree
// is three sections and a topple. state.landmarkHits is { id: n }, host
// decided; older snapshots lack it, so every count falls back to 0.
const LANDMARKS = {
  "yerevan-tree": { building: false },
  "london-hall": { building: true },
  // R26 HALL: County Hall by the Eye, three landings and a fall like the
  // Festival Hall (london-city.js; its one footprint is the old hero box).
  "london-county-hall": { building: true },
  // DC46 SIM: the Burj takes three landings like the Hall (dubai-heroes.js).
  "dubai-burj": { building: true },
};
// DC46 SIM: what one landing does to a smashable footprint that is neither
// a landmark nor an Eiffel foot. Actual kiosks (Paris market stalls, the
// London festive "fNN" and bank "bNN" chalets, Dubai kiosks) are worth
// KIOSK_PTS each, once (an id joins smashedKiosks only once), never a goal
// section. Trees ("tree-" ids and the Paris market firs) and other scenery
// (the carousel) break for nothing. Only kiosks and scenery leave the
// generic timber debris; foliage has its own wreck.
const KIOSK_PTS = 5;
const isTreeId = (id) =>
  id.startsWith("tree-") || id.startsWith(MARKET_PREFIX + "fir-");
const isKioskId = (id) =>
  !isTreeId(id) &&
  (/^paris-market-(upper-)?\d+$/.test(id) ||
    /^[fb]\d+$/.test(id) ||
    id.startsWith("paris-news-kiosk-") ||
    id.startsWith("yerevan-hut-") ||
    id.startsWith("yerevan-kiosk-") ||
    id.startsWith("dubai-kiosk-"));
const LANDMARK_IDS = Object.keys(LANDMARKS);
const isLandmark = (b) => !!b.kioskId && Object.hasOwn(LANDMARKS, b.kioskId);
const landmarkHitsOf = (s, id) =>
  Math.min(SECTION_HITS, Math.max(0, s.landmarkHits?.[id] ?? 0));
const landmarkDown = (s, id) => landmarkHitsOf(s, id) >= SECTION_HITS;
const landmarkSections = (s) =>
  LANDMARK_IDS.reduce((a, id) => a + landmarkHitsOf(s, id), 0);
const landmarksLevelled = (s) =>
  LANDMARK_IDS.filter((id) => LANDMARKS[id].building && landmarkDown(s, id))
    .length;
// DC46 SIM: Paris market credit no longer counts (kiosks are points only);
// an older host's marketCredit is ignored, so every peer counts the same.
const sectionsDown = (s) =>
  (s.broken?.length ?? 0) * SECTION_HITS +
  Object.values(s.dmg ?? {}).reduce((a, n) => a + n, 0) +
  towerHitsOf(s) +
  landmarkSections(s);
// Buildings levelled, the Eiffel Tower and the Festival Hall included once
// each falls.
const levelledOf = (s) =>
  (s.broken?.length ?? 0) + (towerDown(s) ? 1 : 0) + landmarksLevelled(s);
const isTowerFoot = (b) => !!b.kioskId?.startsWith(TOWER_PREFIX);
// Roller props (G5): the dinosaur steps onto one and rides it like a skate.
// top speed (m/s), acceleration (m/s^2), turn rate (rad/s), pickup radius (m).
const ROLLERS = {
  minibus: { top: 21, accel: 8, turn: 1.7, r: 2.8 },
  taxi: { top: 24, accel: 11, turn: 2.3, r: 2.5 },
  scooter: { top: 22, accel: 15, turn: 3.2, r: 1.8 },
};
// PLAYER-18 TAXI: the taxi pair stands 8 m to the dinosaur's right and the
// scooters 6 m to its left and 7 m behind, all facing its way: 16 m apart
// with the dinosaur between them, so a step towards one never brushes the
// other, neither is under it at the start, and both are in the opening
// view on a phone and on a desktop. The minibus pair waits at the 2750
// garden's north-east entry plaza (parks.js GARDEN u 6, v -2: clear of the
// blue pavilion, bins and rental scooters), facing down its promenades.
// arena.js ROLLER_SPOTS mirrors this for frames before the state arrives.
const ROLLER_PLACE = {
  minibus: { x: -71.9, z: 63.0, a: -1.085 },
  taxi: { out: 8, along: 0 },
  scooter: { out: -6, along: -7 },
};
function placeRollers(d) {
  const sx = Math.cos(d.a),
    sz = -Math.sin(d.a),
    fx = Math.sin(d.a),
    fz = Math.cos(d.a);
  return Object.keys(ROLLERS).map((k) => {
    // London has no 2750 garden: its minibus waits ahead on the left.
    // Paris DC35 CORE: nor has Paris; the same spot on the forecourt.
    const at =
      // DC43 GAME: Dubai's ahead on the right (the Opera fills the left).
      k !== "minibus"
        ? ROLLER_PLACE[k]
        : DUBAI
          ? { out: 10, along: 14 }
          : RIVER
            ? { out: -10, along: 13 }
            : ROLLER_PLACE[k];
    let x, z, a;
    if (at.out !== undefined) {
      // Further out on its own side until the pair has room.
      const side = Math.sign(at.out);
      let out = Math.abs(at.out);
      const ax = d.x + fx * at.along,
        az = d.z + fz * at.along;
      while (out < 20 && !valid(ax + side * sx * out, az + side * sz * out, 2.6))
        out += 1;
      x = ax + side * sx * out;
      z = az + side * sz * out;
      a = d.a;
      // DC33: London's double-deckers sat mostly off the left edge of the
      // opening shot. Nudge them 4 m east and 2.9 m north, into the frame
      // beside the dinosaur, when that spot is clear (else keep the old one).
      if (LONDON && k === "minibus" && valid(x + 4, z - 2.9, 2.6)) {
        x += 4;
        z -= 2.9;
      }
    } else {
      // Back along its heading (towards the square) if anything has moved in.
      let back = 0;
      while (
        back < 10 &&
        !valid(at.x - Math.sin(at.a) * back, at.z - Math.cos(at.a) * back, 2.6)
      )
        back += 1;
      x = at.x - Math.sin(at.a) * back;
      z = at.z - Math.cos(at.a) * back;
      a = at.a;
    }
    return { k, x: +x.toFixed(2), z: +z.toFixed(2), a, taken: false };
  });
}
// Readers written to the contract's name: state.dino is state.d. Not
// enumerable, so it is never sent twice in a snapshot.
function alias(s) {
  if (s && !("dino" in s))
    Object.defineProperty(s, "dino", { get: () => s.d, enumerable: false });
  return s;
}
// DC41 SPAWN: the fixed crew poses above were drawn for Republic Square. In
// Paris they fell in the Trocadero market (the fire engine stood inside a
// stall at (-14, -17)). Each Paris crew instead takes the first open spot
// out from the dinosaur, nearest its usual bearing first: the body fits with
// a metre to spare, a straight drive to the dinosaur and 6 m behind (the
// chase camera) are open, and it keeps 7 m from the other crews and 5 m from
// the rollers. 24 m first: past the 22 m spray and dart range, so nobody
// scores before the first move, yet one short drive in. Runs at load, before
// the navigation graph exists, so it checks with valid() alone.
const PARIS_REACH = [24, 26, 28, 22, 31],
  PARIS_CREW_R = 2.3; // VAN_RADIUS (1.3, declared later) plus 1 m
// DC41 BOOT: the load-time reset() runs before dryBody and walkable (used by
// valid) are declared. Until crewsReady is set below valid(), reset() skips
// the crew search; the first placement then runs right there.
let crewsReady = false;
function placeParisCrews() {
  const d = state.d;
  for (const v of state.v) {
    const home = Math.atan2(v.x - d.x, v.z - d.z);
    let done = false;
    for (const reach of PARIS_REACH) {
      for (let k = 0; k < 36 && !done; k++) {
        const a = home + ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI) / 18,
          ux = Math.sin(a),
          uz = Math.cos(a),
          x = d.x + ux * reach,
          z = d.z + uz * reach,
          face = Math.atan2(d.x - x, d.z - z);
        if (
          !valid(x, z, PARIS_CREW_R) ||
          !dryBody(v, x, z, face) ||
          state.v.some((o) => o !== v && Math.hypot(o.x - x, o.z - z) < 7) ||
          state.rollers.some((o) => Math.hypot(o.x - x, o.z - z) < 5)
        )
          continue;
        let open = true;
        for (let t = -6; open && t <= reach - 6; t += 1)
          open = valid(x - ux * t, z - uz * t, 1.3);
        if (!open) continue;
        v.x = +x.toFixed(2);
        v.z = +z.toFixed(2);
        v.a = face;
        done = true;
      }
      if (done) break;
    }
  }
}
function reset() {
  state = alias({
    // Paris DC35 CORE: the Paris dinosaur faces down the axis, across Pont
    // d'Iéna to the Eiffel Tower at (245, 48).
    // DC43 GAME: Dubai starts by the Opera (-137, 62) facing north-east.
    d: { ...actor(SPAWN.x, SPAWN.z, SPAWN.a), s: 0, roll: null },
    // The crews keep the Yerevan offsets from the spawn (Dubai then searches
    // the nearest open spot out from there, as Paris does).
    v: [
      actor(SPAWN.x - 27, SPAWN.z + 3),
      actor(SPAWN.x + 8, SPAWN.z - 23),
      actor(SPAWN.x - 24, SPAWN.z - 27),
    ],
    broken: [],
    // Stomps taken by standing buildings, by index (staged damage, G6).
    dmg: {},
    rage: 100,
    time: 90,
    hold: 0,
    result: "",
    reason: "",
    // Seconds of simulated play. Jump contacts and dart arrivals are stamped
    // with it, so guests fire each effect when their own view reaches it.
    clock: 0,
    darts: [],
    paused: false,
    rollers: [],
    goal: { sections: 0, broken: 0, need: GOAL_NEED, vansDown: 0, vansNeed: 3 },
    score: 0,
    // DC34: round clock (s) when a landing broke the London Eye free; null
    // until then. Host decides; guests read it from the snapshot.
    eyeLaunch: null,
    // DC38: market kiosks (fixed footprints with a kioskId) a landing has
    // smashed this round, by id. Host decides; guests apply the snapshot.
    smashedKiosks: [],
    // DC41 SIM: Eiffel Tower landings (0..3; at 3 all four feet join
    // smashedKiosks). Host decides. DC46: marketCredit stays 0 (kept for
    // older peers' HUDs); market stalls are points only now.
    marketCredit: 0,
    // DC46 SIM: crew slots whose knockdown has scored this round (once each).
    vanScored: [],
    towerHits: 0,
    // DC42 SIM: landings taken by each LANDMARKS id (0..3). Host decides.
    landmarkHits: {},
    // DC46 PALMSYNC: Dubai landings this round as flat [x, z, a, press]
    // quads (the last DUBAI_STOMP_CAP), and their total count. Host
    // decides; each peer fells its own decorative palms in their reach.
    dubaiStomps: [],
    dubaiStompN: 0,
    // DC48 SIM: round clock (s) the secret food's protection ends; 0 while
    // the cart is untouched, > 0 once eaten (even after it runs out), so
    // it is eaten once a round. Host decides; guests read the snapshot.
    foodUntil: 0,
    // DC53 SIM: festive rewards, host decided, kept for the round once set.
    // sleighDowns counts the sleigh's knockdowns (each needs it upright and
    // out of its guard, so the second comes after a recovery); the second
    // earns reindeer. shades: a leap into Burj Lake swum to the fountain
    // jets. lights: two decorated firs felled (London, Paris) or the big
    // Yerevan tree toppled.
    sleighDowns: 0,
    reindeer: false,
    shades: false,
    lights: false,
    // DC53 SIM: mystery presents (gift-spots.js): bit i set once GIFTS[map][i]
    // is opened; the power it gave ('dash' or 'bubble', "" before any) runs
    // while giftUntil > clock. One at a time: a new present replaces it.
    giftMask: 0,
    giftPower: "",
    giftUntil: 0,
    // Recent one-off events, each { seq, type, t, ... }; see emit().
    events: [],
  });
  // DC38: every kiosk stands again (collision and visuals) before the
  // rollers are placed against it.
  syncKiosks();
  state.rollers = placeRollers(state.d);
  if ((PARIS || DUBAI) && crewsReady) placeParisCrews();
  // LONDON29: metres the dinosaur stands under water, and the Eye's turn.
  state.d.swimDepth = 0;
  if (LONDON) london.resetEye(state);
  dinoVX = dinoVZ = 0;
  lastRoar = -9;
  nextRoar = 2.5 + Math.random() * 2;
  mountCool = 0;
  steppedOff = null;
  edgeCool = 0;
  diveSwim = false;
}
// DC53 SIM: host-only, the dinosaur is in Burj Lake by a leap (not reset by
// the snapshot; cleared on dry ground and by reset()).
let diveSwim = false;
reset();
const touchInput = { x: 0, z: 0, act: false };
// DC15 click-to-move state (see groundUnder and travelTo below).
let travel = null,
  viewCamera = null,
  hookedScene = null,
  marker = null,
  // A click waiting out the double-click window: { x, y, timer } in client px.
  pendingClick = null,
  // Where and when a walk last arrived, so a roller mounted just after it
  // (the dinosaur carries on into the clicked taxi) still brakes there.
  arrival = null;
// A press shorter than one frame (or one network sample) would be missed if
// only the held state were read, so each press is latched: it counts as
// "act" for the next local sample (host) or the next two sends (guest, in case
// one packet is lost; the cooldown keeps that to one action).
let actLatch = 0;
// Why the vet's last press could not fire, shown on the button for a moment.
const fireCue = { until: 0, text: "", pendingAt: 0, mark: 0 };
// This crew's last dart missed: an amber "Missed" chip above the fire control
// (the status line on a desktop) for 1.2 s. A new launch does not cancel it,
// so it stays readable with fire held; this crew's next hit or miss replaces
// it. `where` says why the van also gave a dud puff ("" when in view).
const missCue = { until: 0, id: 0, where: "" };
const MISS_SHOW_MS = 1200;
const resultChip = document.createElement("span");
resultChip.id = "result-chip";
resultChip.textContent = t("game.chipMissed");
resultChip.hidden = true;
resultChip.setAttribute("role", "status");
el("touch").append(resultChip);
// Host side of the same latch, per crew: a press seen in any packet stays
// until the next simulation step reads it.
const remoteLatch = new Set();
// Steering follows the view: when the chase camera turns (around the tree or
// a falling wall), "up" still points up the screen.
// The turn is taken when a direction is first held and kept until release, so
// a camera swing never bends a held direction. The player's own turn of the
// view (a drag, a swipe, a recenter) is the exception: it carries the held
// direction with it, so up stays up the screen after an orbit. DEV builds can
// set __game.worldSteer to steer in fixed world terms for repeatable QA routes.
let steerYaw = null,
  worldSteer = false;
// Letting go of a diagonal is rarely two keys in the same frame. For a short
// moment after one key of a diagonal comes up, keep the diagonal, so a
// staggered release (or release into a stomp) does not whip the body 45
// degrees. Holding the remaining key past the grace turns as usual.
const RELEASE_GRACE = 0.12;
let lastDiagonal = null,
  diagonalUpAt = -1;
const settleKeys = (k) => {
  if (touchInput.x !== 0 || touchInput.z !== 0) return k;
  const now = performance.now() / 1000;
  if (k.x !== 0 && k.z !== 0) {
    lastDiagonal = { x: k.x, z: k.z };
    diagonalUpAt = -1;
    return k;
  }
  if (lastDiagonal && (k.x !== 0 || k.z !== 0)) {
    const kept = k.x === 0 ? k.z === lastDiagonal.z : k.x === lastDiagonal.x;
    if (kept) {
      if (diagonalUpAt < 0) diagonalUpAt = now;
      if (now - diagonalUpAt < RELEASE_GRACE)
        return { x: lastDiagonal.x, z: lastDiagonal.z, act: k.act };
    }
  }
  lastDiagonal = null;
  diagonalUpAt = -1;
  return k;
};
const humanKeys = () => {
  const raw = rawKeys();
  // DC15 click-to-move: a held key or the stick takes over at once; else a
  // clicked destination steers in world terms (no camera turn applies).
  if (raw.x !== 0 || raw.z !== 0) cancelTravel();
  else if (!travel && arrival && role === "dino" && state.d.roll) {
    if (performance.now() - arrival.t < 2000) {
      const now = performance.now();
      travel = { ...arrival, arrive: 3.5, start: now, best: 0, bestAt: now };
    }
    arrival = null;
  }
  if (travel && raw.x === 0 && raw.z === 0) {
    const k = travelInput(raw.act);
    if (k) {
      arenaExports.cameraInput?.takeTurn?.();
      steerYaw = null;
      return k;
    }
  }
  const k = settleKeys(raw),
    camera = arenaExports.cameraInput,
    turned = camera?.takeTurn?.() ?? 0;
  if (camera) camera.holding = k.x !== 0 || k.z !== 0;
  if (k.x === 0 && k.z === 0) {
    steerYaw = null;
    return k;
  }
  if (steerYaw !== null && !worldSteer) steerYaw += turned;
  steerYaw ??= worldSteer ? 0 : viewYaw();
  const c = Math.cos(steerYaw),
    s = Math.sin(steerYaw);
  if (steerYaw === 0) return k;
  return { x: c * k.x - s * k.z, z: s * k.x + c * k.z, act: k.act };
};
const rawKeys = () => ({
  x:
    touchInput.x !== 0
      ? touchInput.x
      : Number(keys.has("d") || keys.has("arrowright")) -
        Number(keys.has("a") || keys.has("arrowleft")),
  z:
    touchInput.z !== 0
      ? touchInput.z
      : Number(keys.has("s") || keys.has("arrowdown")) -
        Number(keys.has("w") || keys.has("arrowup")),
  act: keys.has(" ") || touchInput.act || actLatch > 0,
});
// Ground the giant can walk over (G1): the drained fountain basins (fixed
// blocks with no height) and anything city.js marks walkable. Vans still
// drive round them.
const walkable = (block) => block.walkable ?? !block.h;
// DC38: London's timber market kiosks are fixed footprints with a stable
// kioskId and setSmashed(on) (visual only). One landing in stomp reach
// smashes them: they leave collision, navigation and darts' cover, and the
// builder shows the wreck. state.smashedKiosks (ids) is the truth on every
// peer; syncKiosks() applies it each frame (snapshots, late-loading
// builders, a new round or the lobby restoring them).
// DC46 PALMSYNC: mobile and desktop place different decorative Dubai palms,
// so the host's smashedKiosks cannot name a palm only a guest has. The host
// also records each Dubai landing (recordDubaiStomp, a bounded ring per
// round); every peer replays new landings against its own "tree-dubai-"
// footprints with the same reach and fells what they reach, visual only
// (palms are trigger footprints: no collision or routing to change). Work
// happens only when a landing arrives or a builder adds footprints.
// (Its state is declared with the kiosk state, before the first reset().)
function recordDubaiStomp(d, press) {
  const log = (state.dubaiStomps ??= []);
  log.push(+d.x.toFixed(2), +d.z.toFixed(2), +d.a.toFixed(3), press ? 1 : 0);
  if (log.length > DUBAI_STOMP_CAP * 4)
    log.splice(0, log.length - DUBAI_STOMP_CAP * 4);
  state.dubaiStompN = (state.dubaiStompN ?? 0) + 1;
}
// Fells the palms in reach of the ring's quads from index `from` (quads).
function fellPalms(palms, log, from) {
  let fell = false;
  for (let q = from * 4; q + 3 < log.length; q += 4) {
    const reach = reachAt(log[q], log[q + 1], log[q + 2], !!log[q + 3]);
    for (const b of palms)
      if (!palmFallen.has(b.kioskId) && reach(b)) {
        palmFallen.add(b.kioskId);
        fell = true;
      }
  }
  if (fell) palmRev++;
}
function syncPalms() {
  if (!DUBAI) return;
  const total = state.dubaiStompN ?? 0,
    log = state.dubaiStomps ?? [];
  // A new round (or a reset ring) stands every palm again.
  if (state.round !== palmRound || total < palmSeen) {
    palmRound = state.round;
    palmSeen = 0;
    if (palmFallen.size) {
      palmFallen = new Set();
      palmRev++;
    }
  }
  // A builder added footprints: refresh the palm list and replay the whole
  // ring against it (the new palms may stand where landings already fell).
  if (fixed.length !== palmFixedLen) {
    palmFixedLen = fixed.length;
    palmList = fixed.filter((b) => b.kioskId?.startsWith(PALM_PREFIX));
    fellPalms(palmList, log, 0);
    palmSeen = total;
    return;
  }
  if (total === palmSeen) return;
  // Only the landings not seen yet (those still in the ring).
  const held = log.length / 4,
    fresh = Math.min(total - palmSeen, held);
  palmSeen = total;
  fellPalms(palmList, log, held - fresh);
}
function syncKiosks() {
  syncPalms();
  const ids = state.smashedKiosks ?? [],
    hits = towerHitsOf(state),
    marks = LANDMARK_IDS.map((id) => landmarkHitsOf(state, id)),
    key =
      ids.join("|") +
      "#" +
      fixed.length +
      "#" +
      hits +
      "#" +
      marks.join("") +
      "#" +
      palmRev;
  if (key === kioskKey) return;
  kioskKey = key;
  smashedSet = new Set(ids);
  kioskGone = [];
  for (const b of fixed) {
    if (!b.kioskId) continue;
    const want = smashedSet.has(b.kioskId);
    if (want) kioskGone.push(b);
    // DC41 SIM: every Eiffel foot shows the tower's replicated damage
    // (cheap and idempotent, so set on each change of the key).
    if (isTowerFoot(b))
      try {
        b.setTowerHits?.(hits);
      } catch (error) {
        console.warn("tower", b.kioskId, error);
      }
    // DC42 SIM: a landmark shows its replicated stage likewise (0 again on
    // a retry, before setSmashed(false) below restores it).
    else if (isLandmark(b))
      try {
        b.setLandmarkHits?.(landmarkHitsOf(state, b.kioskId));
      } catch (error) {
        console.warn("landmark", b.kioskId, error);
      }
    // DC46 PALMSYNC: a palm a replayed landing reached falls here too.
    const shown = want || palmFallen.has(b.kioskId);
    if ((kioskShown.get(b) ?? false) === shown) continue;
    kioskShown.set(b, shown);
    try {
      b.setSmashed?.(shown);
    } catch (error) {
      console.warn("kiosk", b.kioskId, error);
    }
  }
}
// While the dinosaur rides a roller, the roller's rules apply (London: no
// water), though the body is the giant's.
function bodyOf(p) {
  if (!BOXED) return null;
  if (p === state.d) return p.roll ? london.EXTENT[p.roll.k] : null;
  if (p.santa) return london.EXTENT.santa;
  if (state.v.includes(p)) return london.EXTENT.van;
  return p.k ? london.EXTENT[p.k] : null;
}
const dryBody = (p, x = p.x, z = p.z, a = p.a) => {
  const e = bodyOf(p);
  return !e || london.allowedBox(x, z, a, e);
};
function valid(x, z, r, giant = false) {
  if (Math.hypot(x, z) > PLAY_RADIUS - r) return false;
  if (lakeSwim && giant && !onWheels) return london.lakeSwimOk(x, z, r);
  if (RIVER && !london.allowed(x, z, r, giant && !onWheels)) return false;
  if (riverBody && !london.allowedBox(x, z, riverBody.p.a, riverBody.e))
    return false;
  for (let i = 0; i < buildings.length; i++)
    if (!state.broken.includes(i) && near(buildings[i], x, z, r)) return false;
  for (const block of fixed)
    if (!(giant && walkable(block)) && standing(block) && near(block, x, z, r))
      return false;
  return true;
}
// DC41 BOOT: everything valid() and dryBody() read now exists.
crewsReady = true;
if (PARIS || DUBAI) placeParisCrews();
// DC46: a footprint flagged trigger (a palm's stomp target) never blocks.
const navigation = createNavigation(
  buildings,
  fixed,
  valid,
  1.3,
  (h) => !!h.trigger,
);
const dinoNavigation = createNavigation(
  buildings,
  fixed,
  (x, z, r) => valid(x, z, r, true),
  2,
  // The giant walks over fountains: they are no obstacle in its graph.
  (h) => walkable(h) || !!h.trigger,
);
// The dinosaur's head bone is about 6 m ahead of its hips and 10 m up. The
// snout runs 11.6 m ahead at a walk and lunges to 12.7 m in a jump. These
// points along the heading must stay out of standing walls tall enough to
// reach the jaw, so the muzzle never pokes through a facade.
const HEAD_POINTS = [4.2, 6.2, 8.6, 10.7, 12.8],
  HEAD_CLEAR = 0.6,
  HEAD_LOW = 7,
  // The impact reaches a wall in front of the muzzle, and, pressed against
  // one, where the body would have stood had the head not stopped it.
  MUZZLE_AHEAD = 11,
  HEAD_HIT = 3.5,
  HEAD_PRESS = 10.5;
function headDepth(x, z, a) {
  const fx = Math.sin(a),
    fz = Math.cos(a);
  let depth = 0;
  for (const s of HEAD_POINTS) {
    const px = x + fx * s,
      pz = z + fz * s;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (
        !state.broken.includes(i) &&
        (b.top ?? b.h) > HEAD_LOW &&
        near(b, px, pz, HEAD_CLEAR)
      )
        depth++;
    }
    for (const b of fixed)
      if (b.h > HEAD_LOW && standing(b) && near(b, px, pz, HEAD_CLEAR))
        depth++;
  }
  return depth;
}
// Whether a landing here breaks a building: the hips' radius, the muzzle's
// reach, and the pressed body's reach. land() and the AI share it.
function stompPress(d) {
  return (
    headDepth(d.x + Math.sin(d.a) * 1.5, d.z + Math.cos(d.a) * 1.5, d.a) > 0
  );
}
// DC46 PALMSYNC: the same reach from a recorded landing (x, z, heading,
// pressed), so a guest replays the host's stomps against its own palms.
// DC53 SIM: `extra` metres widen every radius (the bubble present).
function reachAt(x, z, a, press, extra = 0) {
  const fx = Math.sin(a),
    fz = Math.cos(a),
    mx = x + fx * MUZZLE_AHEAD,
    mz = z + fz * MUZZLE_AHEAD,
    cx = x + fx * HEAD_PRESS,
    cz = z + fz * HEAD_PRESS,
    r = STOMP_RADIUS + extra;
  return (b) =>
    distance(b, x, z) < r ||
    (press && distance(b, cx, cz) < r) ||
    distance(b, mx, mz) < HEAD_HIT + extra;
}
function stompReach(d, press = stompPress(d), extra = 0) {
  return reachAt(d.x, d.z, d.a, press, extra);
}
// How far a body of radius r at x, z sinks into the white circle and the
// blocks around it (0 where valid()). A body already caught (a block came
// back, a sync snapped it in) may take any step that sinks it less, so it is
// never locked in place.
function overlap(x, z, r, giant) {
  let sum = Math.max(0, Math.hypot(x, z) - (PLAY_RADIUS - r));
  if (lakeSwim && giant && !onWheels)
    return sum + Math.max(0, r - london.lakeDepth(x, z));
  if (RIVER) sum += london.sink(x, z, r, giant && !onWheels);
  if (riverBody) sum += london.sinkBox(x, z, riverBody.p.a, riverBody.e);
  for (let i = 0; i < buildings.length; i++)
    if (!state.broken.includes(i) && near(buildings[i], x, z, r))
      sum += r - distance(buildings[i], x, z);
  for (const block of fixed)
    if (!(giant && walkable(block)) && standing(block) && near(block, x, z, r))
      sum += r - distance(block, x, z);
  return sum;
}
// Deflections tried, in order, when the straight step is blocked: the body
// slides along the circle, a slanted facade or a corner instead of stopping
// dead. Each is scaled by the cosine, so a slide is never faster than the
// share of the push along the wall.
const SLIDES = [0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4];
// maxSlide (rad): the sharpest deflection tried (vans keep to shallow ones,
// so a van never crabs along a wall; the dinosaur takes them all).
function move(p, ...rest) {
  const e = bodyOf(p);
  riverBody = e ? { p, e } : null;
  // DC51 WATER: the dinosaur on foot whose root is in Burj Lake swims.
  lakeSwim =
    DUBAI && p === state.d && !p.roll && london.swimDepth(p.x, p.z) > 0;
  const x0 = p.x,
    z0 = p.z;
  try {
    moveBody(p, ...rest);
    // A body heading onto the bridge that catches its corner on the deck's
    // edge (the river beside it) eases sideways onto the deck instead of
    // sticking there.
    const [dx, dz, speed, r, dt] = rest;
    const want = Math.hypot(dx, dz) * (speed ?? 0) * (dt ?? 0);
    if (e && want > 0.01 && Math.hypot(p.x - x0, p.z - z0) < want * 0.5) {
      const ease = london.funnel(p.x, p.z, p.a, e);
      if (ease) {
        const step = Math.sign(ease) * Math.min(Math.abs(ease), want);
        if (london.funnelAxis === "x") {
          if (valid(p.x + step, p.z, r)) p.x += step;
        } else if (valid(p.x, p.z + step, r)) p.z += step;
      }
    }
  } finally {
    riverBody = null;
    lakeSwim = false;
  }
}
function moveBody(p, dx, dz, speed, r, dt, head = false, maxSlide = Infinity) {
  const len = Math.hypot(dx, dz);
  if (!len) return;
  const vx = (dx / len) * speed * dt,
    vz = (dz / len) * speed * dt;
  p.a = Math.atan2(dx, dz);
  let depth = head ? headDepth(p.x, p.z, p.a) : 0;
  const caught = !valid(p.x, p.z, r, head),
    sunk = caught ? overlap(p.x, p.z, r, head) : 0;
  const ok = (x, z) => {
    if (!valid(x, z, r, head)) {
      if (!caught || overlap(x, z, r, head) >= sunk - 1e-4) return false;
    }
    if (!head) return true;
    const next = headDepth(x, z, p.a);
    // A caught body may push its head in to get its hips out.
    if (next > depth && !caught) return false;
    depth = next;
    return true;
  };
  let stepped = speed > 0 && ok(p.x + vx, p.z + vz);
  if (stepped) {
    p.x += vx;
    p.z += vz;
  } else if (speed > 0) {
    for (const turn of SLIDES) {
      if (Math.abs(turn) > maxSlide) break;
      const c = Math.cos(turn),
        s = Math.sin(turn),
        sx = (vx * c + vz * s) * c,
        sz = (-vx * s + vz * c) * c;
      if (ok(p.x + sx, p.z + sz)) {
        p.x += sx;
        p.z += sz;
        stepped = true;
        break;
      }
    }
  }
  if (!stepped && speed > 0 && maxSlide === Infinity) {
    if (ok(p.x + vx, p.z)) p.x += vx;
    if (ok(p.x, p.z + vz)) p.z += vz;
  }
  // Turned to face a wall while close: step back until the head is clear.
  if (depth > 0) {
    const back = Math.max(speed, 6) * dt,
      bx = p.x - Math.sin(p.a) * back,
      bz = p.z - Math.cos(p.a) * back;
    if (valid(bx, bz, r, head) && headDepth(bx, bz, p.a) <= depth) {
      p.x = bx;
      p.z = bz;
    }
  }
}
// The dinosaur turns at most this fast (rad/s). An instant half turn would
// throw a foot about to land metres round the body in one frame.
const DINO_TURN = 5.5,
  // Walking (G4): top speed 11 m/s calm to 13 m/s at full rage, reached and
  // shed over about a second rather than at once.
  DINO_ACCEL = 14,
  DINO_BRAKE = 20;
const dinoTop = () => 11 + state.rage * 0.02;
// The player's dinosaur: turns towards the stick at a limited rate and
// carries its speed, so a released stick coasts to a stop.
function walk(d, input, dt) {
  const dx = input.x * 0.77 + input.z * 0.64,
    dz = -input.x * 0.64 + input.z * 0.77,
    amount = Math.min(1, Math.hypot(input.x, input.z));
  let turn = amount ? Math.atan2(dx, dz) - d.a : 0;
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  const step = Math.max(-DINO_TURN * dt, Math.min(DINO_TURN * dt, turn)),
    a = d.a + step,
    // LONDON29: slower in the water, easing in down the bank's slope.
    // DC51 WATER: Burj Lake is full depth from its rim.
    swim = DUBAI
      ? london.swimDepth(d.x, d.z) / london.LAKE_SWIM
      : RIVER
        ? london.swimDepth(d.x, d.z) / london.SWIM_DEPTH
        : 0,
    target =
      dinoTop() *
      thaw() *
      giftDash() *
      (1 - (1 - london.SWIM_SPEED) * swim) *
      amount *
      Math.max(0, Math.cos(turn - step));
  d.s += Math.max(-DINO_BRAKE * dt, Math.min(DINO_ACCEL * dt, target - d.s));
  const x = d.x,
    z = d.z;
  move(d, Math.sin(a), Math.cos(a), d.s, 2, dt, true);
  // A wall head-on takes the speed; sliding along one keeps it.
  const moved = Math.hypot(d.x - x, d.z - z);
  if (amount) atEdge(d, a, moved < 0.3 * Math.max(d.s, 1) * dt);
  if (dt > 0 && moved < d.s * dt * 0.25) d.s = moved / dt;
}
// One-off events for the HUD, effects and sound, on every peer: each has a
// sequence number (seq) and the round clock it happened at (t), and stays in
// the snapshot for 1.5 s so a guest sees it however packets fall. Readers act
// on each seq once.
function emit(type, fields = {}) {
  state.events.push({
    ...fields,
    seq: ++eventId,
    type,
    t: +state.clock.toFixed(3),
  });
}
// Roars: a planned one every 8-14 s while the round runs (either role, idle
// or not), and reactive ones (a collapse, a dart, the hose, a mount). Any roar
// restarts the plan, and none comes within ROAR_GAP of the last, so they stay
// frequent without stacking. Variants cycle so two in a row always differ.
const ROAR_GAP = 3.5,
  ROAR_ORDER = [0, 2, 1, 3];
function roar(chance, why = "react") {
  if (state.clock - lastRoar < ROAR_GAP || Math.random() >= chance)
    return false;
  lastRoar = state.clock;
  nextRoar = state.clock + 8 + Math.random() * 6;
  emit("roar", { variant: ROAR_ORDER[roarCount++ % 4], why });
  return true;
}
// Seconds between stomps: the jump settles, then a breath (G6 pace: a
// guided route clears the 10-building goal in about 70-85 s).
const STOMP_RECOVER = JUMP_COOLDOWN + 0.5;
// The AI dinosaur's walk in a solo crew round, as a share of a player's top:
// the vet's round (idle: lost at ~80 s) and the fire engine's, whose AI vet
// crews calm the dinosaur more slowly, so it walks a little slower.
// A solo Santa calms more gently than a vet's darts, so likewise a touch slower.
const aiDinoPace = () => (fireRole ? 0.78 : santaRole ? 0.85 : 1);
// Seconds at the start of a solo dinosaur round before a surround counts.
const SURROUND_GRACE = 10;
// DC31 CHASE: seconds at the start of every round before a computer crew
// fires, so a human dinosaur is never frozen or darted before it has moved
// and a human crew gets the round's first shot. Human crews fire at once.
const BOT_OPENING = 3;
function stomp(fresh = false, dry = false) {
  const d = state.d;
  // The cooldown outlasts the jump, so a held button jumps again only after
  // the last landing has settled.
  if (d.cool > 0 || (d.jump && !d.jump.done) || frozenLeft() > 0) return;
  // LONDON29: in deep water the action jumps out, onto the nearest bank or
  // the bridge deck within reach (facing side first); nothing near, no jump.
  let out = null,
    dive = false;
  if (SWIM && london.swimDepth(d.x, d.z) > 1) {
    out = london.jumpOut(d, (x, z) => valid(x, z, 2.4, true));
    if (!out) return;
  } else if (DUBAI && !d.roll && !dry) {
    // DC51 WATER: on the promenade facing the lake close ahead, the action
    // leaps in, leaning towards the fountain; elsewhere it stomps.
    out = london.jumpIn(d, (x, z) => Math.hypot(x, z) <= PLAY_RADIUS - 2.4);
    dive = !!out;
  }
  if (out) {
    d.a = Math.atan2(out.x - d.x, out.z - d.z);
    d.s = 0;
  }
  d.cool = STOMP_RECOVER;
  d.jump = {
    id: ++jumpId,
    t0: state.clock,
    hit: state.clock + JUMP_CONTACT,
    done: false,
    x: 0,
    z: 0,
    hold: holdId,
    fresh,
  };
  if (out) {
    d.jump.out = out;
    d.jump.from = { x: +d.x.toFixed(2), z: +d.z.toFixed(2) };
    // DC51 WATER: dive marks a leap into the lake (arena.js and land() read it).
    if (dive) d.jump.dive = true;
    emit("swimJump", { x: d.jump.from.x, z: d.jump.from.z, to: out, dive });
  }
}
// The jump out of the water carries the body from the water to its landing
// spot over the jump's airtime, over the parapet or the bank's edge.
function carryJump(d) {
  const jump = d.jump;
  if (!jump?.out || jump.done) return false;
  const k = Math.min(
    1,
    Math.max(0, (state.clock - jump.t0) / (jump.hit - jump.t0)),
  );
  d.x = jump.from.x + (jump.out.x - jump.from.x) * k;
  d.z = jump.from.z + (jump.out.z - jump.from.z) * k;
  return true;
}
// DC34: the Eye's hub on the ground plane, and the secret's worth.
const EYE_HUB = { x: london.EYE.x, z: london.EYE.z },
  EYE_SECRET = 25;
// DC48 SIM: the secret food cart (food-spots.js). The dinosaur on foot and
// on dry ground (not riding, swimming or leaping out of the river) with its
// body within FOOD_BODY m of the cart, or its snout within FOOD_SNOUT m, and
// nothing standing in between, eats it, no stomp needed: once a round, host
// only (tick() runs on the host). It clears any freeze or snow and shields
// the dinosaur for FOOD_SECONDS of simulated time (darts, hose, snow, the
// surround).
const FOOD_CITY = london.MAP,
  FOOD = FOOD_SPOTS[FOOD_CITY] ?? null,
  FOOD_BODY = 8,
  FOOD_SNOUT = 4,
  SNOUT_AHEAD = 11.6,
  // The sight line stops this far short of the cart's centre, so the cart's
  // own footprint (if the world registers one) never hides it.
  FOOD_NEAR = 2.8;
function foodSight(x, z) {
  const dx = FOOD.x - x,
    dz = FOOD.z - z,
    len = Math.hypot(dx, dz) - FOOD_NEAR;
  for (let s = 0; s < len; s += 0.5) {
    const k = s / (len + FOOD_NEAR);
    if (solid(x + dx * k, 1.5, z + dz * k)) return false;
  }
  return true;
}
function eatFood(d) {
  if (!FOOD || state.foodUntil > 0 || phase !== "play" || d.roll) return false;
  if ((d.swimDepth ?? 0) > 0.5 || (d.jump?.out && !d.jump.done)) return false;
  const sx = d.x + Math.sin(d.a) * SNOUT_AHEAD,
    sz = d.z + Math.cos(d.a) * SNOUT_AHEAD,
    byBody =
      Math.hypot(FOOD.x - d.x, FOOD.z - d.z) <= FOOD_BODY &&
      foodSight(d.x, d.z),
    bySnout =
      !byBody &&
      Math.hypot(FOOD.x - sx, FOOD.z - sz) <= FOOD_SNOUT &&
      // The head reached it past no wall: body to snout, snout to cart.
      headDepth(d.x, d.z, d.a) === 0 &&
      foodSight(sx, sz);
  if (!byBody && !bySnout) return false;
  state.foodUntil = +(state.clock + FOOD_SECONDS).toFixed(3);
  // The bite thaws the ice and shakes off the snow at once.
  if ((state.frozenUntil ?? 0) > state.clock)
    state.frozenUntil = +state.clock.toFixed(3);
  if ((state.snowUntil ?? 0) > state.clock)
    state.snowUntil = +state.clock.toFixed(3);
  state.hold = 0;
  emit("food", {
    city: FOOD_CITY,
    x: FOOD.x,
    z: FOOD.z,
    until: state.foodUntil,
  });
  return true;
}
// Resolves the landing once, where the dinosaur actually comes down.
function land() {
  const d = state.d,
    jump = d.jump;
  if (!jump || jump.done || state.clock < jump.hit - 1e-6) return;
  jump.done = true;
  jump.x = d.x;
  jump.z = d.z;
  // DC51 WATER: a leap into Burj Lake lands in the water: a splash, no stomp
  // (nothing to break or knock down out there, and no missed-stomp prompt).
  if (jump.dive) {
    d.swimDepth = london.swimDepth(d.x, d.z);
    diveSwim = true;
    safeAt.set(d, { x: d.x, z: d.z, a: d.a });
    emit("swimSplash", { x: +d.x.toFixed(2), z: +d.z.toFixed(2) });
    return;
  }
  d.flash = STOMP_TIME;
  const press = stompPress(d),
    reach = stompReach(d, press),
    // DC53 SIM: the bubble present widens the stomp against buildings only.
    builtReach = giftOn("bubble")
      ? stompReach(d, press, GIFT_BUBBLE_REACH)
      : reach;
  if (DUBAI) recordDubaiStomp(d, press);
  let n = 0,
    pts = 0,
    sections = 0,
    collapsed = 0;
  buildings.forEach((b, i) => {
    if (state.broken.includes(i) || !builtReach(b)) return;
    n++;
    // One section per landed stomp: stages 1 and 2 take a section each, 3
    // takes the rest. A landing counts once per building it reaches.
    const hits = Math.min(SECTION_HITS, (state.dmg[i] ?? 0) + 1);
    emit("buildingStage", {
      id: i,
      stage: hits,
      x: +d.x.toFixed(2),
      z: +d.z.toFixed(2),
    });
    sections++;
    pts += SECTION_PTS;
    if (hits >= SECTION_HITS) {
      state.broken.push(i);
      delete state.dmg[i];
      pts += LEVEL_BONUS;
      collapsed++;
    } else state.dmg[i] = hits;
  });
  // DC46 SIM: a stomp knocks an upright crew down for VAN_DOWN seconds. A
  // van already down (or in its brief protection after getting up) is not
  // hit again, so the timer is never refreshed. Points once per van a round.
  state.v.forEach((v, i) => {
    if (v.absent || v.down > 0 || v.guard > 0) return;
    if (Math.hypot(v.x - d.x, v.z - d.z) >= STOMP_RADIUS) return;
    n++;
    v.down = VAN_DOWN;
    // DC53 SIM: the sleigh's second knockdown (it got up in between, as the
    // down and guard test above demands) earns the reindeer for the round.
    if (v.santa) {
      state.sleighDowns = (state.sleighDowns ?? 0) + 1;
      if (state.sleighDowns >= 2 && !state.reindeer) {
        state.reindeer = true;
        emit("dressUp", { what: "reindeer" });
      }
    }
    if (!(state.vanScored ??= []).includes(i)) {
      state.vanScored.push(i);
      pts += VAN_PTS;
    }
  });
  // DC38: market kiosks in reach break (no points, not part of the goal).
  // DC41 SIM: Paris market stalls also credit one section per landing
  // (capped); the Eiffel feet are not kiosks to smash one by one.
  syncKiosks();
  const kiosks = [],
    // DC46 SIM: trees in reach fall without debris, points or sections.
    trees = [],
    // DC42 SIM: landmark ids in reach (any of their footprints), once each.
    marks = new Set(),
    seen = new Set();
  let foot = null,
    toppled = false,
    kioskPts = 0;
  for (const b of fixed) {
    const id = b.kioskId;
    if (!id || smashedSet.has(id) || seen.has(id)) continue;
    // DC53 SIM: a building landmark (the Hall, the Burj) feels the bubble.
    if (!(isLandmark(b) && LANDMARKS[id].building ? builtReach : reach)(b))
      continue;
    if (isTowerFoot(b)) foot ??= b;
    else if (isLandmark(b)) marks.add(id);
    else {
      // One entry per id even if a builder registers several footprints.
      seen.add(id);
      if (isTreeId(id)) trees.push(b);
      else {
        kiosks.push(b);
        if (isKioskId(id)) kioskPts += KIOSK_PTS;
      }
    }
  }
  // DC42 SIM: one section off each landmark reached; its third lands it in
  // smashedKiosks by id (no generic kiosk debris at its centre: the
  // builder's own collapse and the landing's hit burst show it).
  for (const id of marks) {
    if (landmarkDown(state, id)) continue;
    const hits = landmarkHitsOf(state, id) + 1;
    state.landmarkHits = { ...(state.landmarkHits ?? {}), [id]: hits };
    n++;
    sections++;
    pts += SECTION_PTS;
    emit("landmarkHit", {
      id,
      hits,
      x: +d.x.toFixed(2),
      z: +d.z.toFixed(2),
    });
    if (hits >= SECTION_HITS) {
      if (!smashedSet.has(id))
        state.smashedKiosks = [...(state.smashedKiosks ?? []), id];
      if (LANDMARKS[id].building) {
        pts += LEVEL_BONUS;
        collapsed++;
      } else toppled = true;
    }
  }
  if (marks.size) syncKiosks();
  // DC41 SIM: a landing in reach of any Eiffel foot takes one section off
  // the tower (the same foot again counts); the third brings all four down.
  if (PARIS && foot && !towerDown(state)) {
    state.towerHits = towerHitsOf(state) + 1;
    n++;
    sections++;
    pts += SECTION_PTS;
    const feet = fixed.filter(isTowerFoot);
    emit("towerHit", {
      hits: state.towerHits,
      x: +foot.x.toFixed(1),
      z: +foot.z.toFixed(1),
    });
    if (towerDown(state)) {
      pts += LEVEL_BONUS;
      collapsed++;
      kiosks.push(...feet.filter((b) => !smashedSet.has(b.kioskId)));
      // Feet the builder has not registered yet still fall by id.
      const have = new Set(kiosks.map((b) => b.kioskId));
      for (const id of TOWER_FEET)
        if (!have.has(id) && !smashedSet.has(id))
          state.smashedKiosks = [...(state.smashedKiosks ?? []), id];
    }
    syncKiosks();
  }
  if (kiosks.length || trees.length) {
    state.smashedKiosks = [
      ...(state.smashedKiosks ?? []),
      ...kiosks.map((b) => b.kioskId),
      ...trees.map((b) => b.kioskId),
    ];
    syncKiosks();
  }
  if (kiosks.length)
    emit("kioskSmash", {
      n: kiosks.length,
      // DC46: the kiosk points this landing earned (0 for scenery alone).
      pts: kioskPts,
      x: +d.x.toFixed(2),
      z: +d.z.toFixed(2),
      at: kiosks.map((b) => [+b.x.toFixed(1), +b.z.toFixed(1)]),
    });
  if (trees.length)
    emit("treeSmash", {
      n: trees.length,
      x: +d.x.toFixed(2),
      z: +d.z.toFixed(2),
      at: trees.map((b) => [+b.x.toFixed(1), +b.z.toFixed(1)]),
    });
  pts += kioskPts;
  emit("land", { x: +d.x.toFixed(2), z: +d.z.toFixed(2), power: 1 });
  let freed = false;
  if (LONDON && state.eyeLaunch == null) {
    london.kickEye(d.x, d.z);
    // DC34 secret: a landing at the foot of the Eye (beside or under the
    // lower rim) snaps the wheel free. Once a round, host only (land() runs
    // on the host), worth EYE_SECRET points.
    if (Math.abs(d.x - EYE_HUB.x) <= 9 && Math.abs(d.z - EYE_HUB.z) <= 17) {
      state.eyeLaunch = +state.clock.toFixed(3);
      freed = true;
      state.score += EYE_SECRET;
      emit("eyeEscape", { pts: EYE_SECRET, x: EYE_HUB.x, z: EYE_HUB.z });
      emit("score", { pts: EYE_SECRET, x: EYE_HUB.x, z: EYE_HUB.z });
    }
  }
  const at = { x: +d.x.toFixed(2), z: +d.z.toFixed(2), hold: jump.hold },
    // Nothing to hit out by the white circle: the edge prompt, not a miss.
    edge = nearEdge(d.x, d.z);
  // The totals after this landing ride with it, so every peer's toast reads
  // the same numbers whatever snapshot it has.
  if (n)
    emit("stompHit", {
      n,
      ...at,
      sections,
      collapsed,
      total: sectionsDown(state),
      levelled: levelledOf(state),
    });
  // DC31: a jump out of the Thames that lands clear of every building is a
  // climb, not a missed stomp (its landing still damages what it reaches).
  // DC34: nor is the landing that freed the Eye (its own toast says so).
  // DC38: nor one that smashed a market kiosk (debris and a crack say so).
  // DC46: nor one that felled a tree.
  else if (!jump.out && !freed && !kiosks.length && !trees.length)
    emit("stompMiss", { ...at, fresh: !!jump.fresh, edge });
  if (pts) {
    state.score += pts;
    emit("score", { pts, x: +d.x.toFixed(2), z: +d.z.toFixed(2) });
  }
  const fell = collapsed || toppled;
  roar(fell ? 1 : n ? 0.35 : 0, fell ? "collapse" : "hit");
  if (trees.length || toppled) earnLights();
}
// DC53 SIM: festive rewards and mystery presents (host only, tick()).
// Decorated firs by id: London's two (london-festive.js) and the Paris
// market's tall firs (paris-life.js bigFir). The plain garden trees and
// palms are not decorated and do not count.
const isDecoratedTree = (id) =>
  id === "tree-london-main" ||
  id === "tree-london-west" ||
  id.startsWith("tree-paris-fir-");
function earnLights() {
  if (state.lights) return;
  const lit =
    LONDON || PARIS
      ? (state.smashedKiosks ?? []).filter(isDecoratedTree).length >= 2
      : !RIVER && !DUBAI && landmarkDown(state, "yerevan-tree");
  if (!lit) return;
  state.lights = true;
  emit("dressUp", { what: "lights" });
}
// The Burj Lake fountain's nozzles, as dubai-lake.js fountainJets() lays
// them out (desktop counts, the denser of the two): two curves, five rings
// and the central cluster, none within 5 m of the rim or by the bridge.
// Built on the first use, Dubai only.
const JET_REACH = 4.5;
let jetPoints = null;
function lakeJets() {
  if (jetPoints) return jetPoints;
  const pts = [],
    PI = Math.PI,
    ok = (x, z) =>
      london.lakeSwimOk(x, z, 5) &&
      !(x > 100 && x < 138 && z > -56 && z < 24),
    line = (n, f, closed = false) => {
      const span = closed ? n : n - 1;
      for (let i = 0; i < n; i++) {
        const [x, z] = f(i / span);
        if (ok(x, z)) pts.push(x, z);
      }
    };
  line(56, (u) => [-52 + u * 142, -24 + 15 * Math.sin(PI * u)]);
  line(34, (u) => [-30 + u * 96, 40 + 5 * Math.sin(PI * u)]);
  for (const [cx, cz, r, n] of [
    [18, 16, 13, 34],
    [-30, 10, 8, 20],
    [60, 14, 9.5, 24],
    [-52, 4, 5, 14],
    [86, 8, 5.5, 14],
  ])
    line(
      n,
      (u) => [cx + r * Math.cos(u * 2 * PI), cz + r * Math.sin(u * 2 * PI)],
      true,
    );
  pts.push(18, 16);
  return (jetPoints = pts);
}
function nearJet(x, z, reach = JET_REACH) {
  const pts = lakeJets();
  for (let i = 0; i < pts.length; i += 2)
    if (Math.hypot(pts[i] - x, pts[i + 1] - z) <= reach) return true;
  return false;
}
function earnShades(d) {
  if (!DUBAI || state.shades) return;
  const wet = london.swimDepth(d.x, d.z) > 0;
  // Out on dry land (or riding) the leap is spent.
  if (!wet || d.roll) {
    if (!(d.jump?.dive && !d.jump.done)) diveSwim = false;
    return;
  }
  if (!diveSwim || !nearJet(d.x, d.z)) return;
  state.shades = true;
  emit("dressUp", { what: "shades" });
}
// Presents: on foot within GIFT_REACH m of one not yet opened.
const GIFT_LIST = (GIFTS?.[london.MAP] ?? []).slice(0, 30),
  GIFT_REACH = 7,
  GIFT_SECONDS = 8,
  GIFT_DASH = 1.5,
  GIFT_BUBBLE_REACH = 4;
const giftOn = (power, clock = state.clock) =>
  state.giftPower === power && (state.giftUntil ?? 0) > clock;
const giftDash = () => (!state.d.roll && giftOn("dash") ? GIFT_DASH : 1);
function openGifts(d) {
  if (!GIFT_LIST.length || phase !== "play" || d.roll) return;
  if ((d.swimDepth ?? 0) > 0.5 || (d.jump?.out && !d.jump.done)) return;
  const mask = state.giftMask ?? 0;
  // One present a step, so two side by side never stack (the later wins).
  const i = GIFT_LIST.findIndex(
    (g, k) =>
      !(mask & (1 << k)) &&
      (g.power === "dash" || g.power === "bubble") &&
      Math.hypot(g.x - d.x, g.z - d.z) <= GIFT_REACH,
  );
  if (i >= 0) {
    const g = GIFT_LIST[i];
    state.giftMask = mask | (1 << i);
    state.giftPower = g.power;
    state.giftUntil = +(state.clock + GIFT_SECONDS).toFixed(3);
    emit("gift", {
      i,
      power: g.power,
      x: g.x,
      z: g.z,
      until: state.giftUntil,
    });
  }
}
// Heading out against the white circle: tell the player, now and then.
// The edge zone: the last stretch inside the white circle, where the
// buildings past it cannot be broken and the ring stops the dinosaur.
const nearEdge = (x, z) => Math.hypot(x, z) > PLAY_RADIUS - 14;
function atEdge(d, a, blocked) {
  if (edgeCool > 0) return;
  const out =
    Math.hypot(d.x + Math.sin(a) * 1.5, d.z + Math.cos(a) * 1.5) >
    PLAY_RADIUS - 2;
  if (!out && !(blocked && nearEdge(d.x, d.z))) return;
  edgeCool = 4;
  emit("edge", { x: +d.x.toFixed(2), z: +d.z.toFixed(2) });
}
// Rollers (G5). Walking onto one mounts it; Space jumps off.
function mount(d, r) {
  r.taken = true;
  d.roll = { k: r.k, v: Math.max(d.s, ROLLERS[r.k].top * 0.6) };
  emit("mount", { k: r.k });
  roar(0.6, "mount");
}
function dismount(d) {
  const r = state.rollers.find((q) => q.taken && q.k === d.roll.k);
  if (r) {
    r.taken = false;
    r.x = +d.x.toFixed(2);
    r.z = +d.z.toFixed(2);
    r.a = +d.a.toFixed(3);
  }
  d.s = Math.min(dinoTop(), d.roll.v);
  emit("dismount", { k: d.roll.k });
  d.roll = null;
  // The press that jumps off does not also stomp, and the dinosaur must
  // step off before it can mount again.
  d.cool = Math.max(d.cool, 0.4);
  mountCool = 1.2;
  steppedOff = r;
}
// Momentum on wheels: the stick steers at the roller's turn rate and pushes
// the speed up; letting go coasts, pulling back brakes, a wall stops it.
function ride(d, input, dt) {
  const spec = ROLLERS[d.roll.k],
    roll = d.roll,
    dx = input.x * 0.77 + input.z * 0.64,
    dz = -input.x * 0.64 + input.z * 0.77,
    amount = Math.min(1, Math.hypot(input.x, input.z));
  if (amount) {
    let turn = Math.atan2(dx, dz) - d.a;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    // Nearly stopped, the dinosaur swings the board round on the spot (a
    // pivot as quick as on foot); at speed it carves at the roller's rate.
    const slow = Math.max(0, 1 - roll.v / 5),
      rate =
        spec.turn * (0.6 + 0.4 * Math.min(1, roll.v / spec.top)) * (1 - slow) +
        DINO_TURN * 0.8 * slow;
    let step = Math.max(-rate * dt, Math.min(rate * dt, turn));
    // DC40: on a river map the board's box stays dry through the turn,
    // pivoting off the bank when turning in place would wet it.
    onWheels = true;
    try {
      if (step && !dryTurn(d, d.a, d.a + step, 2, true)) step = 0;
    } finally {
      onWheels = false;
    }
    const push = Math.cos(turn - step);
    // Pulling back brakes at speed; from a crawl it means "turn round and go",
    // so the push resumes as soon as the board faces within a right angle.
    if (push > 0) roll.v += spec.accel * (1 + slow * 0.8) * push * amount * dt;
    else if (roll.v > 3) roll.v -= 16 * -push * amount * dt;
  }
  roll.v -= (0.5 + roll.v * 0.08) * dt;
  roll.v = Math.max(0, Math.min(spec.top * thaw(), roll.v));
  const x = d.x,
    z = d.z;
  // London: a roller stops at the river's edge like at a wall.
  onWheels = true;
  try {
    move(d, Math.sin(d.a), Math.cos(d.a), roll.v, 2, dt, true);
  } finally {
    onWheels = false;
  }
  const stuck = Math.hypot(d.x - x, d.z - z) < roll.v * dt * 0.5;
  if (amount || roll.v > 1) atEdge(d, d.a, stuck);
  if (dt > 0 && stuck) roll.v *= 0.35;
  roll.v = +roll.v.toFixed(2);
  d.s = 0;
  const r = state.rollers.find((q) => q.taken && q.k === roll.k);
  if (r) {
    r.x = +d.x.toFixed(2);
    r.z = +d.z.toFixed(2);
    r.a = +d.a.toFixed(3);
  }
}
// A point inside a standing block, for darts that fly on past the dinosaur.
function solid(x, y, z) {
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!state.broken.includes(i) && y < (b.top ?? b.h) && contains(b, x, z))
      return true;
  }
  for (const b of fixed)
    if (b.h && y < b.h && standing(b) && contains(b, x, z)) return true;
  return false;
}
// Fires a dart that leads the dinosaur: aim where it will be when the dart
// arrives. The host decides the arrival time now and the verdict on arrival.
function launchDart(i, v, dmg) {
  const d = state.d,
    a = Math.atan2(d.x - v.x, d.z - v.z),
    x = v.x + Math.sin(a) * 1.6,
    z = v.z + Math.cos(a) * 1.6;
  let ax = d.x,
    az = d.z;
  for (let k = 0; k < 3; k++) {
    const flight = Math.hypot(ax - x, az - z) / DART_SPEED;
    ax = d.x + dinoVX * flight;
    az = d.z + dinoVZ * flight;
  }
  if (!navigation.clearShot({ x, z }, { x: ax, z: az })) {
    ax = d.x;
    az = d.z;
  }
  const reach = Math.hypot(ax - x, az - z);
  state.darts.push({
    id: ++dartId,
    v: i,
    x,
    y: DART_HEIGHT,
    z,
    ax,
    ay: BODY_HEIGHT,
    az,
    lob: 0.5 + reach * 0.06,
    t0: state.clock,
    t1: state.clock + Math.max(0.25, reach / DART_SPEED),
    out: 0,
    ex: 0,
    ey: 0,
    ez: 0,
    te: 0,
    dmg,
  });
  if (state.darts.length > 8) state.darts.shift();
}
// Arrival: a hit if the body is still over the aim point, else the dart
// flies on into the ground or a wall. Rage drops here, not at launch.
const hitPoint = { x: 0, z: 0 };
function resolveDarts() {
  const d = state.d;
  for (const dart of state.darts) {
    if (dart.out || state.clock < dart.t1 - 1e-6) continue;
    if (Math.hypot(d.x - dart.ax, d.z - dart.az) < HIT_RADIUS) {
      const dx = dart.ax - dart.x,
        dz = dart.az - dart.z,
        l = Math.hypot(dx, dz) || 1;
      dart.out = "hit";
      // The hide facing the shooter: the same point the guests draw.
      surfacePoint(d.x, d.z, d.a ?? 0, d.x - dx / l, d.z - dz / l, hitPoint);
      dart.ex = hitPoint.x;
      dart.ey = BODY_HEIGHT + poseJump(state.clock - (d.jump?.t0 ?? -9)).lift;
      dart.ez = hitPoint.z;
      dart.te = dart.t1;
      // DC48: the food's shield takes the dart; no calming while fed.
      if (fed()) dart.shielded = true;
      else {
        state.rage = Math.max(0, state.rage - dart.dmg);
        roar(0.3, "dart");
      }
    } else {
      const end = missEnd(dart, solid);
      dart.out = end.kind;
      dart.ex = end.x;
      dart.ey = end.y;
      dart.ez = end.z;
      dart.te = dart.t0 + end.s * (dart.t1 - dart.t0);
    }
  }
  state.darts = state.darts.filter(
    (dart) => !dart.out || state.clock < dart.te + STUCK_TIME + 0.3,
  );
}
// The fire engine's hose (FIRE contract). SIM picks when to spray (range,
// sight line, cooldown); fire-engine.js decides the hit and stamps
// state.water, state.frozenUntil and state.immuneUntil. Water freezes the
// dinosaur for a moment (slow, no stomps), takes some rage, and then leaves it
// immune for a while, so the hose helps calm it but never pins it down.
const FIRE_RANGE = 22,
  FIRE_COOL = 4,
  FIRE_COOL_AI = 9,
  FREEZE_TIME = 1.6,
  FREEZE_MAX = 2.5,
  IMMUNE_TIME = 4,
  IMMUNE_MIN = 2.5,
  FIRE_CALM = 5,
  FIRE_CALM_AI = 3,
  FROZEN_SPEED = 0.18,
  THAW_TIME = 0.8;
const frozenLeft = (clock = state.clock) =>
  Math.max(0, (state.frozenUntil ?? 0) - clock);
// DC48 SIM: seconds of food protection left (0 before the bite and after).
const foodLeft = (clock = state.clock) =>
  state.foodUntil > 0 ? Math.max(0, state.foodUntil - clock) : 0;
const fed = () => foodLeft() > 0;
// Speed share while frozen and thawing: 0.18 frozen, back to 1 over 0.8 s.
// DC48: the fed dinosaur shrugs off any slow.
function thaw() {
  return fed() ? 1 : iceShare() * snowShare();
}
function iceShare() {
  if (!state.frozenUntil) return 1;
  const since = state.clock - state.frozenUntil;
  if (since < 0) return FROZEN_SPEED;
  return since >= THAW_TIME
    ? 1
    : FROZEN_SPEED + ((1 - FROZEN_SPEED) * since) / THAW_TIME;
}
function sprayFallback(s, slot) {
  const hit = s.clock >= (s.immuneUntil ?? 0);
  s.water = { slot, start: s.clock, hit };
  if (hit) {
    s.frozenUntil = s.clock + FREEZE_TIME;
    s.immuneUntil = s.frozenUntil + IMMUNE_TIME;
  }
  return hit;
}
function spray(i, v, person) {
  // DC48: the fed dinosaur is only wet: no freeze, no immunity, no calming.
  if (fed()) {
    state.water = { slot: i, start: state.clock, hit: false };
    emit("spray", {
      v: i,
      hit: false,
      shielded: true,
      x: +v.x.toFixed(2),
      z: +v.z.toFixed(2),
    });
    return;
  }
  const frozenBefore = state.frozenUntil ?? 0,
    immuneBefore = state.immuneUntil ?? 0,
    immune = state.clock < immuneBefore;
  let hit = false;
  try {
    hit = (fireModule?.spray ?? sprayFallback)(state, i) === true;
  } catch {
    hit = sprayFallback(state, i);
  }
  // One hit per freeze: an immune dinosaur is wet, not frozen again.
  if (immune && hit) {
    state.frozenUntil = frozenBefore;
    state.immuneUntil = immuneBefore;
    hit = false;
  }
  if (!state.water || state.water.start !== state.clock)
    state.water = { slot: i, start: state.clock, hit };
  state.water.hit = hit;
  if (hit) {
    const until = Math.min(
      state.clock + FREEZE_MAX,
      state.frozenUntil > state.clock
        ? state.frozenUntil
        : state.clock + FREEZE_TIME,
    );
    state.frozenUntil = +until.toFixed(3);
    state.immuneUntil = +Math.max(
      state.immuneUntil ?? 0,
      until + IMMUNE_MIN,
    ).toFixed(3);
    state.rage = Math.max(0, state.rage - (person ? FIRE_CALM : FIRE_CALM_AI));
    // The jet stops the dinosaur dead: its stride and any roll go too.
    state.d.s = Math.min(state.d.s, 2);
    if (state.d.roll) state.d.roll.v = Math.min(state.d.roll.v, 4);
  }
  emit("spray", {
    v: i,
    hit,
    x: +v.x.toFixed(2),
    z: +v.z.toFixed(2),
  });
  if (hit) roar(0.8, "freeze");
}
// Santa's snowburst (SANTA contract): magical snowflake fireworks over the
// dinosaur. It takes some rage and slows the dinosaur for a moment, but never
// stops it or its stomps, and the slow cannot be stacked into a lock.
const SANTA_COOL = 5,
  SANTA_COOL_AI = 7,
  SANTA_CALM = 8,
  SANTA_CALM_AI = 4,
  SNOW_TIME = 2.2,
  SNOW_MAX = 3,
  SNOW_SPEED = 0.55;
const snowLeft = (clock = state.clock) =>
  Math.max(0, (state.snowUntil ?? 0) - clock);
// Speed share while snowed on: 0.55, easing back to 1 over the last 0.5 s.
function snowShare() {
  const left = snowLeft();
  return left <= 0 ? 1 : 1 - (1 - SNOW_SPEED) * Math.min(1, left / 0.5);
}
function snowburst(i, v, person) {
  const d = state.d;
  // DC48: the fireworks still go up, but the fed dinosaur is not slowed or
  // calmed by them.
  if (fed()) {
    emit("sparkle", {
      v: i,
      x: +v.x.toFixed(2),
      z: +v.z.toFixed(2),
      tx: +d.x.toFixed(2),
      tz: +d.z.toFixed(2),
      hit: false,
      shielded: true,
    });
    return;
  }
  state.snowUntil = +Math.min(
    state.clock + SNOW_MAX,
    Math.max(state.snowUntil ?? 0, state.clock) + SNOW_TIME,
  ).toFixed(3);
  state.rage = Math.max(0, state.rage - (person ? SANTA_CALM : SANTA_CALM_AI));
  emit("sparkle", {
    v: i,
    x: +v.x.toFixed(2),
    z: +v.z.toFixed(2),
    tx: +d.x.toFixed(2),
    tz: +d.z.toFixed(2),
    hit: true,
  });
}
// A guest that stops sending (locked phone, stalled network) must not keep
// driving and firing on its last input.
const idleInput = { x: 0, z: 0, act: false };
function current(input) {
  if (!input) return input;
  return performance.now() - (input.at ?? 0) < 400 ? input : idleInput;
}
// Upright vans never drive into each other. After every step, each pair
// whose footprints overlap is pushed apart along the axis of least overlap
// (see separateVans() for who gives way). The
// footprint is the drawn body without its mirrors (2.2 by 4.9 m) at the
// drawn heading. Guests draw the host's separated positions and headings.
const VAN_HALF_WIDTH = 1.1,
  VAN_HALF_LENGTH = 2.45,
  VAN_RADIUS = 1.3,
  // A van's drawn heading turns at most this fast (rad/s) towards the way it
  // drives, or towards its shot during a dart flash, so the footprint never
  // swings into a neighbour in one frame.
  VAN_TURN = 10;
// PLAYER-18 DRIVE: a van is a vehicle, not a puck. It only ever moves along
// its nose (forward, or backward when backing out), its heading turns at a
// steering rate (quicker at a crawl), it slows for a sharp turn and stops to
// turn round past a right angle, and a wall slide turns the nose along the
// wall. Every van uses it: the player's, a crew's in a room, the computer's
// and the fire engine. Speed is host-only, kept out of the snapshot.
const VAN_ACCEL = 14,
  VAN_BRAKE = 26,
  VAN_STEER_SLOW = 4.2,
  VAN_STEER_FAST = 2.3,
  vanSpeed = new WeakMap();
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// DC40: turns a body from heading `from` to `to` without wetting its box
// (vans, the sleigh, a ridden roller). Turned in place against the bank, a
// long box's corner swings over the water and the turn used to be undone
// every frame: a vehicle nosed into the bank with more than a right angle
// to turn could never steer away. Now the same turn may pivot about another
// point instead: the body shifts back along its nose, forward, or sideways
// by no more than its own corners swing this step, onto ground valid() and
// the box test allow (and, for a van, no deeper into another van). Returns
// false, heading unchanged, when no such pivot exists.
const PIVOT_SHARES = [0.25, 0.5, 1];
function dryTurn(p, from, to, r, giant = false) {
  p.a = to;
  if (dryBody(p)) return true;
  const e = bodyOf(p);
  p.a = from;
  if (!e) return false;
  const swing =
      Math.abs(wrapAngle(to - from)) * Math.max(e.front, e.back, e.side) +
      0.01,
    fx = Math.sin(to),
    fz = Math.cos(to),
    x = p.x,
    z = p.z,
    van = state.v.includes(p),
    crowd = van ? crowding(p) : 0;
  for (const share of PIVOT_SHARES) {
    const d = swing * share;
    for (const [ox, oz] of [
      [-fx, -fz],
      [fx, fz],
      [fz, -fx],
      [-fz, fx],
    ]) {
      const nx = x + ox * d,
        nz = z + oz * d;
      if (!dryBody(p, nx, nz, to) || !valid(nx, nz, r, giant)) continue;
      p.x = nx;
      p.z = nz;
      p.a = to;
      if (!van || crowding(p) <= crowd + 1e-6) return true;
      p.x = x;
      p.z = z;
      p.a = from;
    }
  }
  return false;
}
function vanDrive(p, dx, dz, top, dt, reverse = false, yieldVans = true) {
  let s = vanSpeed.get(p) ?? 0;
  const want = Math.hypot(dx, dz) > 1e-6 ? top : 0;
  let err = want ? wrapAngle(Math.atan2(dx, dz) - p.a) : 0,
    dir = 1;
  // Backing out (stuck recovery): a goal nearly behind is reached in reverse.
  if (reverse && want && Math.abs(err) > 2 && s <= 0.5) {
    dir = -1;
    err = wrapAngle(err + Math.PI);
  }
  const rate =
    VAN_STEER_SLOW +
    (VAN_STEER_FAST - VAN_STEER_SLOW) * Math.min(1, Math.abs(s) / 10);
  const step = Math.max(-rate * dt, Math.min(rate * dt, err));
  // London: a van turning on the spot at the bank never swings its nose
  // out over the water.
  // DC40: pivoting off the bank if the turn in place would wet the box.
  const was = p.a,
    turned = step === 0 || dryTurn(p, was, wrapAngle(was + step), VAN_RADIUS);
  // Brake for the turn still to make: full speed straight on, none past
  // about 70 degrees (it turns on the spot first, at a crawl).
  const align = Math.cos(err - (turned ? step : 0)),
    target = want * (align > 0.35 ? align * align : 0) * (dir < 0 ? 0.5 : 1);
  // DC40: wedged so that it can neither turn nor drive on (bank and a wall
  // both), it backs off slowly along its tail, then turns.
  const signed =
    !turned && want && align <= 0.35 ? -want * 0.25 : target * dir;
  s += Math.max(-VAN_BRAKE * dt, Math.min(VAN_ACCEL * dt, signed - s));
  const heading = p.a,
    x = p.x,
    z = p.z,
    crowdBefore = yieldVans ? crowding(p) : 0;
  if (Math.abs(s) > 1e-3) {
    const back = s < 0 ? -1 : 1;
    move(
      p,
      Math.sin(heading) * back,
      Math.cos(heading) * back,
      Math.abs(s),
      VAN_RADIUS,
      dt,
      false,
      0.4,
    );
  }
  p.a = heading;
  // A computer van brakes rather than drive into another van (it would be
  // shoved back out along its own axis, which reads as reversing).
  if (yieldVans && crowding(p) > crowdBefore + 1e-4) {
    p.x = x;
    p.z = z;
  }
  const mx = p.x - x,
    mz = p.z - z,
    moved = Math.hypot(mx, mz);
  if (dt > 0 && moved < Math.abs(s) * dt * 0.98) {
    // A wall took some of the step: keep only the speed actually made, and
    // turn the nose (or tail, backing) along the way it slid.
    if (moved > Math.abs(s) * dt * 0.2) {
      const slide = wrapAngle(
        Math.atan2(mx, mz) + (s < 0 ? Math.PI : 0) - heading,
      );
      p.a = wrapAngle(
        heading + Math.max(-rate * dt, Math.min(rate * dt, slide)),
      );
    }
    s = (Math.sign(s) * moved) / dt;
  }
  vanSpeed.set(p, s);
}
function turnVan(p, from, dt) {
  turnVanBody(p, from, dt);
  if (BOXED && !dryBody(p)) p.a = dryBody(p, p.x, p.z, from) ? from : p.a;
}
function turnVanBody(p, from, dt) {
  // A dart flash aims the van at its shot only when it is nearly stopped:
  // a moving van keeps its nose on its way.
  const goal =
    p.flash && p.shot && Math.abs(vanSpeed.get(p) ?? 0) < 1.5
      ? Math.atan2(p.shot.targetX - p.shot.x, p.shot.targetZ - p.shot.z)
      : p.a;
  let turn = goal - from;
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  const step = Math.max(-VAN_TURN * dt, Math.min(VAN_TURN * dt, turn));
  // A van alongside another turns only as far as its corners stay clear (a
  // long body swung round would shove its neighbour sideways in one frame).
  p.a = from;
  const before = crowding(p);
  for (const share of [1, 0.5, 0.25]) {
    p.a = from + step * share;
    if (crowding(p) <= before + 1e-6) return;
  }
  p.a = from;
}
// How far a van's footprint overlaps the other upright vans, summed.
function crowding(p) {
  let sum = 0;
  for (const q of state.v)
    if (q !== p && !q.down && !q.absent) sum += vanOverlap(p, q)?.depth ?? 0;
  return sum;
}
const vanAxes = [
  [0, 0],
  [0, 0],
  [0, 0],
  [0, 0],
];
// Overlap of two van footprints on the separating axes: the depth on the
// shallowest axis and that axis, or null when they are clear.
function vanOverlap(a, b) {
  const ya = a.a,
    yb = b.a,
    reach = (yaw, ux, uz) =>
      VAN_HALF_LENGTH * Math.abs(Math.sin(yaw) * ux + Math.cos(yaw) * uz) +
      VAN_HALF_WIDTH * Math.abs(Math.cos(yaw) * ux - Math.sin(yaw) * uz);
  vanAxes[0][0] = Math.sin(ya);
  vanAxes[0][1] = Math.cos(ya);
  vanAxes[1][0] = Math.cos(ya);
  vanAxes[1][1] = -Math.sin(ya);
  vanAxes[2][0] = Math.sin(yb);
  vanAxes[2][1] = Math.cos(yb);
  vanAxes[3][0] = Math.cos(yb);
  vanAxes[3][1] = -Math.sin(yb);
  const dx = b.x - a.x,
    dz = b.z - a.z;
  let depth = Infinity,
    ux = 0,
    uz = 0;
  for (const [x, z] of vanAxes) {
    const along = dx * x + dz * z,
      over = reach(ya, x, z) + reach(yb, x, z) - Math.abs(along);
    if (over <= 0) return null;
    if (over < depth) {
      depth = over;
      // Point the axis from a to b.
      ux = along < 0 ? -x : x;
      uz = along < 0 ? -z : z;
    }
  }
  return { depth, ux, uz };
}
// PLAYER-18: separation shoves a van along its own nose freely but only a
// few millimetres a step across it, so a crowded van eases aside instead of
// crabbing; the computer drivers steer apart first (avoidVans()).
const VAN_LATERAL_STEP = 0.008,
  VAN_ALONG_STEP = 0.01,
  lateralUsed = new Map(),
  alongUsed = new Map();
function shiftVan(p, dx, dz, hard = false) {
  const fx = Math.sin(p.a),
    fz = Math.cos(p.a),
    side = dx * fz - dz * fx,
    room = hard
      ? Infinity
      : Math.max(0, VAN_LATERAL_STEP - (lateralUsed.get(p) ?? 0)),
    lat = Math.max(-room, Math.min(room, side)),
    roomA = hard
      ? Infinity
      : Math.max(0, VAN_ALONG_STEP - (alongUsed.get(p) ?? 0)),
    along = Math.max(-roomA, Math.min(roomA, dx * fx + dz * fz)),
    mx = fx * along + fz * lat,
    mz = fz * along - fx * lat;
  const e = bodyOf(p);
  riverBody = e ? { p, e } : null;
  const fits = valid(p.x + mx, p.z + mz, VAN_RADIUS);
  riverBody = null;
  if (!fits) return false;
  lateralUsed.set(p, (lateralUsed.get(p) ?? 0) + Math.abs(lat));
  alongUsed.set(p, (alongUsed.get(p) ?? 0) + Math.abs(along));
  p.x += mx;
  p.z += mz;
  return true;
}
// A computer van's wish, bent away from the other upright vans near it, so
// pursuers fan out rather than meet nose to door.
function avoidVans(p, dx, dz) {
  const l = Math.hypot(dx, dz) || 1;
  let ax = dx / l,
    az = dz / l;
  for (const q of state.v) {
    if (q === p || q.down || q.absent) continue;
    const ox = p.x - q.x,
      oz = p.z - q.z,
      gap = Math.hypot(ox, oz);
    if (gap > 9 || gap < 1e-3) continue;
    const w = ((9 - gap) / 9) * 1.6;
    ax += (ox / gap) * w;
    az += (oz / gap) * w;
  }
  return [ax, az];
}
// Vans this step moved by a person's input (host's own or a crew's).
const driven = [false, false, false];
function separateVans() {
  const vs = state.v;
  lateralUsed.clear();
  alongUsed.clear();
  for (let pass = 0; pass < 3; pass++) {
    let clear = true;
    for (let i = 0; i < vs.length; i++)
      for (let j = i + 1; j < vs.length; j++) {
        const a = vs[i],
          b = vs[j];
        if (a.down || a.absent || b.down || b.absent) continue;
        const o = vanOverlap(a, b);
        if (!o) continue;
        clear = false;
        // A van a person drives keeps its line where it can: a computer van
        // beside it gives way alone.
        const push = o.depth + 0.002,
          shareA = driven[i] === driven[j] ? 0.5 : driven[i] ? 0 : 1,
          // A person's van ramming a computer van shoves it for real.
          hard = driven[i] || driven[j],
          movedA =
            !shareA ||
            shiftVan(a, -o.ux * push * shareA, -o.uz * push * shareA, hard),
          movedB =
            shareA === 1 ||
            shiftVan(
              b,
              o.ux * push * (1 - shareA),
              o.uz * push * (1 - shareA),
              hard,
            );
        // Whatever one van could not take (a wall), the other takes.
        if (!movedA)
          shiftVan(b, o.ux * push * shareA, o.uz * push * shareA, hard);
        if (!movedB)
          shiftVan(
            a,
            -o.ux * push * (1 - shareA),
            -o.uz * push * (1 - shareA),
            hard,
          );
      }
    if (clear) return;
  }
}
// Computer drivers that push for 2 s without getting 1.5 m from where they
// were (a corner, a van alongside, a stale route, jitter between two walls)
// back off inwards and to one side for a moment. Kept outside the snapshot.
const stuckness = new WeakMap();
function drive(p, dt, speed, r, head, steer) {
  const m = stuckness.get(p) ?? { t: 0, out: 0, side: 1, x: p.x, z: p.z };
  stuckness.set(p, m);
  if (m.out > 0) {
    m.out -= dt;
    // Inwards and to one side, so the next try comes at the wall anew.
    const l = Math.hypot(p.x, p.z) || 1,
      ix = -p.x / l,
      iz = -p.z / l;
    // A van turns round at a crawl and drives out nose first.
    if (!head) vanDrive(p, ix + iz * m.side, iz - ix * m.side, speed, dt);
    else move(p, ix + iz * m.side, iz - ix * m.side, speed, r, dt, head);
    return;
  }
  steer();
  if (Math.hypot(p.x - m.x, p.z - m.z) > 1.5 || speed <= 0) {
    m.x = p.x;
    m.z = p.z;
    m.t = 0;
  } else if ((m.t += dt) > 2) {
    m.t = 0;
    m.out = 0.9;
    m.side = -m.side;
  }
}
// LONDON29: the Eye's angle to draw. The host draws its own; a guest runs
// on at the rate the snapshots show, 100 ms behind them like positions, and
// eases onto them, so the wheel never steps at 20 Hz.
const TAU = Math.PI * 2;
let eyeShown = null,
  eyeSeen = null,
  eyeSeenAt = 0,
  eyeRate = 0;
function eyeView(now, elapsed) {
  const a = state.eyeAngle;
  if (!Number.isFinite(a)) return undefined;
  if (!link) return (eyeShown = a);
  if (eyeSeen === null || Math.abs(wrapAngle(a - eyeSeen)) > 1) {
    eyeSeen = eyeShown = a;
    eyeSeenAt = now;
    eyeRate = 0;
  } else if (a !== eyeSeen) {
    const gap = (now - eyeSeenAt) / 1000;
    if (gap > 0.01 && gap < 1)
      eyeRate += (wrapAngle(a - eyeSeen) / gap - eyeRate) * 0.5;
    eyeSeen = a;
    eyeSeenAt = now;
  }
  const ahead = Math.min(0.4, (now - eyeSeenAt) / 1000) - 0.1,
    target = eyeSeen + eyeRate * ahead,
    off = wrapAngle(target - eyeShown);
  eyeShown =
    Math.abs(off) > 0.5
      ? target
      : eyeShown + off * Math.min(1, Math.max(0, elapsed) * 8);
  return ((eyeShown % TAU) + TAU) % TAU;
}
// LONDON29: after every step, whatever moved a body (a person, the AI, a
// shove between vans, a stomp, a roller, a snapped sync) must leave it where
// it may stand; else it goes back to its last safe spot. The dinosaur's
// swimming depth and the London Eye's turn are settled here too.
const safeAt = new WeakMap(),
  lastAt = new WeakMap();
function keepSafe(dt) {
  const d = state.d,
    air = !!(d.jump && !d.jump.done);
  const hold = (p, r, giant) => {
    if (london.allowed(p.x, p.z, r, giant) && dryBody(p))
      safeAt.set(p, { x: p.x, z: p.z, a: p.a });
    else {
      const back = safeAt.get(p);
      if (back) {
        p.x = back.x;
        p.z = back.z;
        p.a = back.a;
        if (p === d) d.s = 0;
        else vanSpeed.set(p, 0);
      }
    }
  };
  if (!air) hold(d, 2, !d.roll);
  for (const v of state.v) if (!v.absent) hold(v, VAN_RADIUS, false);
  for (const r of state.rollers) if (!r.taken) hold(r, 2, false);
  d.swimDepth = london.swimDepth(d.x, d.z);
  const bodies = [
    {
      x: d.x,
      z: d.z,
      vx: dinoVX,
      vz: dinoVZ,
      r: 2.5,
      top: (d.roll ? 11 : 9.5) - d.swimDepth,
    },
  ];
  for (const v of state.v) {
    if (v.absent) continue;
    const was = lastAt.get(v) ?? { x: v.x, z: v.z };
    bodies.push({
      x: v.x,
      z: v.z,
      vx: dt > 0 ? (v.x - was.x) / dt : 0,
      vz: dt > 0 ? (v.z - was.z) / dt : 0,
      r: VAN_RADIUS,
      top: v.santa ? 4 : 2.8,
    });
    lastAt.set(v, { x: v.x, z: v.z });
  }
  // DC34: once the wheel has broken free nothing pushes it round any more.
  if (LONDON && state.eyeLaunch == null) london.stepEye(state, dt, bodies);
}
// DC46 SIM: where a van gets up after a knockdown. Its own spot if that is
// clear; else the nearest spot out from it (away from the dinosaur first)
// where the body fits with room to spare, on dry ground (either bank), out
// of stomp reach and clear of the other crews. Then VAN_GUARD s protected.
function recoverVan(v) {
  const d = state.d,
    e = bodyOf(v),
    away = Math.atan2(v.x - d.x, v.z - d.z);
  const fits = (x, z) => {
    if (Math.hypot(x - d.x, z - d.z) < STOMP_RADIUS + 3) return false;
    for (const q of state.v)
      if (q !== v && !q.absent && Math.hypot(q.x - x, q.z - z) < 6) return false;
    riverBody = e ? { p: v, e } : null;
    const ok = valid(x, z, VAN_RADIUS + 0.4) && dryBody(v, x, z, v.a);
    riverBody = null;
    return ok && (!BOXED || london.allowed(x, z, VAN_RADIUS, false));
  };
  let spot = fits(v.x, v.z) ? { x: v.x, z: v.z } : null;
  for (let r = 2; !spot && r <= 40; r += 2)
    for (let k = 0; k < 24 && !spot; k++) {
      const a = away + ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI) / 12,
        x = v.x + Math.sin(a) * r,
        z = v.z + Math.cos(a) * r;
      if (fits(x, z)) spot = { x, z };
    }
  if (spot) {
    v.x = +spot.x.toFixed(2);
    v.z = +spot.z.toFixed(2);
    safeAt.set(v, { x: v.x, z: v.z, a: v.a });
    lastAt.set(v, { x: v.x, z: v.z });
  }
  vanSpeed.set(v, 0);
  stuckness.delete(v);
  v.guard = VAN_GUARD;
}
function tick(dt) {
  const d = state.d,
    input = humanKeys(),
    fromX = d.x,
    fromZ = d.z;
  // This step has read the latched press. A latched press is a fresh one;
  // an action key or button merely held down repeats the stomp.
  let fresh = actLatch > 0;
  actLatch = 0;
  // PLAYER-26: whoever holds the dinosaur's seat steers it; a room whose
  // dinosaur left hands it to the AI below.
  const dinoOwner = hosted ? seats.d : role === "dino" ? "host" : null,
    dinoIn =
      dinoOwner === "host"
        ? input
        : dinoOwner
          ? { ...(current(remoteKeys.get("d")) ?? idleInput) }
          : null;
  if (dinoIn && dinoOwner !== "host") {
    fresh = remoteLatch.has("d");
    dinoIn.act ||= fresh;
  }
  if (fresh && dinoIn) holdId++;
  state.clock += dt;
  for (const p of [d, ...state.v])
    for (const k of ["cool", "down", "flash"]) p[k] = Math.max(0, p[k] - dt);
  // DC46 SIM: a van whose knockdown just ran out gets up somewhere safe,
  // briefly protected.
  for (const v of state.v) {
    if (v.guard > 0) v.guard = Math.max(0, v.guard - dt);
    if (v.wasDown && !v.down && !v.absent) recoverVan(v);
    v.wasDown = v.down > 0;
  }
  mountCool = Math.max(0, mountCool - dt);
  edgeCool = Math.max(0, edgeCool - dt);
  state.events = state.events.filter((e) => e.t > state.clock - 1.5);
  // LONDON29: a jump out of the river carries the body; nothing steers it.
  // DC51 WATER: so does a leap into or out of Burj Lake.
  const leaping = SWIM && carryJump(d);
  if (leaping) {
    // In the air over the bank or the parapet.
  } else if (dinoIn) {
    if (d.roll) {
      if (dinoIn.act) dismount(d);
      else ride(d, dinoIn, dt);
    }
    if (!d.roll) {
      walk(d, dinoIn, dt);
      if (dinoIn.act) stomp(fresh);
      // Stepping onto a roller mounts it (not mid-jump).
      if (
        steppedOff &&
        Math.hypot(steppedOff.x - d.x, steppedOff.z - d.z) >
          ROLLERS[steppedOff.k].r + 0.5
      )
        steppedOff = null;
      const r =
        !mountCool && (!d.jump || d.jump.done)
          ? state.rollers.find(
              (q) =>
                !q.taken &&
                q !== steppedOff &&
                Math.hypot(q.x - d.x, q.z - d.z) < ROLLERS[q.k].r,
            )
          : null;
      if (r) mount(d, r);
    }
    // Now and then, at speed, a roar.
    roar(d.s > 6 || d.roll ? dt / 10 : 0, "run");
  } else if (DUBAI && london.swimDepth(d.x, d.z) > 1) {
    // DC51 WATER: a computer dinosaur left in Burj Lake (its player gone)
    // jumps out when a bank is in reach, else swims for the nearest shore.
    stomp();
    const shore = !d.jump || d.jump.done ? london.lakeShore(d.x, d.z) : null;
    if (shore) {
      const speed = (solo() ? aiDinoPace() * dinoTop() : 6.4) * thaw();
      move(d, shore.x - d.x, shore.z - d.z, speed * london.SWIM_SPEED, 2, dt, true);
    }
  } else {
    // Aim for the nearest stretch of wall that can be reached inside the circle.
    // PLAYER-17: the city is far bigger now, so the full search runs four
    // times a second (or when its building falls); between, the cached wall
    // point is kept and only its distance is updated.
    let reach = Infinity,
      wallX = 0,
      wallZ = 0,
      wallId = -1;
    const cached =
      aiWall &&
      aiWall.round === state.round &&
      state.clock - aiWall.at < 0.25 &&
      !state.broken.includes(aiWall.id);
    if (cached) {
      wallX = aiWall.x;
      wallZ = aiWall.z;
      wallId = aiWall.id;
      reach = Math.hypot(wallX - d.x, wallZ - d.z);
    } else
      buildings.forEach((b, i) => {
        if (state.broken.includes(i)) return;
        // Too far to beat the best wall found so far: skip its edges.
        if (reach < Infinity && distance(b, d.x, d.z) > reach) return;
        for (let j = 0; j < b.n; j++) {
          const k = (j + 1) % b.n,
            ax = b.p[j * 2],
            az = b.p[j * 2 + 1],
            ex = b.p[k * 2] - ax,
            ez = b.p[k * 2 + 1] - az;
          const along =
            ((d.x - ax) * ex + (d.z - az) * ez) / (ex * ex + ez * ez || 1);
          for (const t of [0, 0.5, Math.max(0, Math.min(1, along))]) {
            const x = ax + ex * t,
              z = az + ez * t,
              gap = Math.hypot(x - d.x, z - d.z);
            if (gap < reach && Math.hypot(x, z) < PLAY_RADIUS - 6) {
              reach = gap;
              wallX = x;
              wallZ = z;
              wallId = i;
            }
          }
        }
      });
    if (!cached)
      aiWall =
        wallId >= 0
          ? {
              x: wallX,
              z: wallZ,
              id: wallId,
              at: state.clock,
              round: state.round,
            }
          : null;
    // Jump when the landing would break something, with the same test the
    // landing uses, so clearance can never leave the AI short of a wall.
    const hits = stompReach(d);
    if (
      reach < 6.5 ||
      buildings.some((b, i) => !state.broken.includes(i) && hits(b))
    )
      // DC51 WATER: the computer dinosaur never leaps into the lake.
      stomp(false, true);
    else if (reach < Infinity) {
      const pull = (reach - 4) / reach;
      dinoNavigation.sync(state.round, state.broken, kioskGone);
      const step = dinoNavigation.waypoint(
        d,
        { x: d.x + (wallX - d.x) * pull, z: d.z + (wallZ - d.z) * pull },
        dt,
      );
      // PLAYER-17 balance: a solo crew round's AI dinosaur walks like a
      // player's (dinoTop, slowed by calming and the freeze), so an idle
      // crew loses near 75-85 s and the player's darts decide the round.
      // A room runs this AI only after its dinosaur player has left.
      const speed =
        (solo() ? aiDinoPace() * dinoTop() : 6.4) * thaw() * giftDash();
      drive(d, dt, speed, 2, true, () =>
        move(d, step.x - d.x, step.z - d.z, speed, 2, dt, true),
      );
    }
  }
  // The planned roar, on either role (the AI dinosaur roars too).
  if (state.clock >= nextRoar) roar(1, "idle");
  // Steering carries on through the jump; the landing uses where it ends up.
  land();
  // DC48: walking up to the secret cart eats its food (no stomp needed).
  eatFood(d);
  // DC53 SIM: presents underfoot and the fountain-jet shades.
  openGifts(d);
  earnShades(d);
  if (dt > 0) {
    const k = Math.min(1, dt * 8);
    dinoVX += ((d.x - fromX) / dt - dinoVX) * k;
    dinoVZ += ((d.z - fromZ) / dt - dinoVZ) * k;
  }
  navigation.sync(state.round, state.broken, kioskGone);
  const angles = [];
  state.v.forEach((v, i) => {
    if (v.down || v.absent) return;
    const heading = v.a;
    const dx = d.x - v.x,
      dz = d.z - v.z,
      dist = Math.hypot(dx, dz);
    // PLAYER-26: a seat's human drives it; the computer drives the rest.
    const owner = hosted ? seats[i] : role === "vet" && i === 0 ? "host" : null,
      cmd =
        owner === "host"
          ? input
          : owner
            ? (current(remoteKeys.get(i)) ?? idleInput)
            : null;
    driven[i] = !!cmd;
    if (cmd) {
      // The same isometric turn walk() and ride() apply to the stick.
      const amount = Math.min(1, Math.hypot(cmd.x, cmd.z));
      vanDrive(
        v,
        cmd.x * 0.77 + cmd.z * 0.64,
        -cmd.x * 0.64 + cmd.z * 0.77,
        15 * amount,
        dt,
        false,
        false,
      );
    } else if (dist > 22 || !navigation.clearShot(v, d)) {
      // LONDON29: across the river by the bridge; a swimmer from the bank.
      // DC51 WATER: a Burj Lake swimmer from the nearest dry promenade spot.
      const goal = navigation.waypoint(v, SWIM ? london.route(v, d) : d, dt);
      drive(v, dt, 7, 1.3, false, () =>
        vanDrive(v, ...avoidVans(v, goal.x - v.x, goal.z - v.z), 7, dt),
      );
    } else {
      const a = Math.atan2(dx, dz),
        // Circling the dinosaur, the way the last back-off chose, so a van
        // that met the tree or a kerb goes round the other way.
        side = 0.6 * (stuckness.get(v)?.side ?? 1),
        // The fire engine works closer in: its jet is the same 22 m but
        // it wants a clean line.
        far = v.fire ? 15 : 17,
        close = v.fire ? 9 : 12,
        dr = dist > far ? 1 : dist < close ? -1 : 0;
      drive(v, dt, 7, 1.3, false, () =>
        vanDrive(
          v,
          ...avoidVans(
            v,
            Math.sin(a) * dr + Math.cos(a) * side,
            Math.cos(a) * dr - Math.sin(a) * side,
          ),
          7,
          dt,
        ),
      );
    }
    const firing = cmd
      ? cmd.act || (owner !== "host" && remoteLatch.has(i))
      : state.clock >= BOT_OPENING;
    if (
      firing &&
      Math.hypot(d.x - v.x, d.z - v.z) <= (v.fire ? FIRE_RANGE : 22) &&
      navigation.clearShot(v, d)
    ) {
      angles.push(Math.atan2(dx, dz));
      // A computer fire crew saves its water while the dinosaur is immune.
      // A computer Santa likewise waits until the last snowburst wears off.
      const wasted =
        !cmd &&
        (v.fire
          ? state.clock < (state.immuneUntil ?? 0)
          : v.santa && snowLeft() > 0.5);
      if (!v.cool && !wasted) {
        v.flash = DART_TIME;
        v.shot = { x: v.x, z: v.z, targetX: d.x, targetZ: d.z };
        if (v.santa) {
          v.cool = cmd ? SANTA_COOL : SANTA_COOL_AI;
          snowburst(i, v, !!cmd);
        } else if (v.fire) {
          v.cool = cmd ? FIRE_COOL : FIRE_COOL_AI;
          spray(i, v, !!cmd);
        } else {
          v.cool = cmd ? 1.4 : 3.6;
          // A computer crew's dart is lighter, so a solo dinosaur that keeps
          // stomping lasts about 85 s against them (G6 pace).
          launchDart(i, v, cmd ? 6 : 2.2);
        }
      }
    }
    turnVan(v, heading, dt);
  });
  separateVans();
  if (BOXED) keepSafe(dt);
  // Every crew's latched press has had its one chance, so none goes stale
  // (an overturned van does not fire on a press from seconds ago).
  remoteLatch.clear();
  resolveDarts();
  angles.sort((a, b) => a - b);
  const surround =
    angles.length === 3 &&
    angles.every(
      (a, i) =>
        (angles[(i + 1) % 3] - a + Math.PI * 2) % (Math.PI * 2) < Math.PI,
    );
  // DC15: a solo dinosaur gets the first SURROUND_GRACE seconds of the round
  // to learn the camera before the surround clock can run. The 5 s rule is
  // unchanged after that, and rooms and the crew roles never had a grace.
  const grace = solo() && role === "dino" && state.clock < SURROUND_GRACE;
  // DC48: no surround counts while the food's shield is up.
  state.hold = surround && !grace && !fed() ? state.hold + dt : 0;
  const present = state.v.filter((v) => !v.absent);
  const sections = sectionsDown(state);
  state.goal = {
    sections,
    broken: levelledOf(state),
    need: GOAL_NEED,
    vansDown: present.filter((v) => v.down > 0).length,
    vansNeed: present.length,
  };
  // DC46 SIM: only destruction wins for the dinosaur. Crews all down at once
  // is a pause for the rescuers, not a loss (the "overturned" outcome stays
  // in the tables below for older peers' results only).
  if (sections >= GOAL_NEED) finish("destruction");
  else if (state.hold >= 5) finish("surrounded");
  else if (state.rage <= 0) finish("calmed");
}
function panel(active) {
  el("lobby").hidden = active;
  el("room").hidden = !active;
}
const outcomes = {
  destruction: ["Dinosaur wins", "30 building sections destroyed."],
  overturned: ["Dinosaur wins", "All rescue vehicles were overturned."],
  surrounded: [
    "Rescuers win",
    "Three crews held the dinosaur in their sights for five seconds.",
  ],
  calmed: [
    "Rescuers win",
    "The crews brought the dinosaur’s rage to zero.",
  ],
  timeout: ["Rescuers win", "The crews held out for 90 seconds."],
  abandoned: ["All crews left", "The room is waiting for a crew."],
};
// The localized title and line of each outcome. state.result stays the
// English token above: it travels to guests and in the dc-phase event, and
// older listeners read it.
const OUTCOME_KEYS = {
  destruction: ["winDino", "reasonDestruction"],
  overturned: ["winDino", "reasonOverturned"],
  surrounded: ["winVets", "reasonSurrounded"],
  calmed: ["winVets", "reasonCalmed"],
  timeout: ["winVets", "reasonTimeout"],
  abandoned: ["allLeft", "reasonAbandoned"],
};
// The winning side from the reason, for listeners that should not parse the
// English result line: "dino", "vets" or "".
const winnerOf = (reason) =>
  OUTCOME_KEYS[reason]?.[0] === "winDino"
    ? "dino"
    : OUTCOME_KEYS[reason]?.[0] === "winVets"
      ? "vets"
      : "";
function outcomeTitle() {
  const k = OUTCOME_KEYS[state.reason];
  return k ? t("game." + k[0]) : state.result ?? "";
}
let endStarted = 0;
function outcomeText() {
  const k = OUTCOME_KEYS[state.reason];
  if (!k) return state.result ? state.result + "." : "";
  return t("game.outcomeLine", {
    result: t("game." + k[0]),
    detail: t("game." + k[1], { need: GOAL_NEED }),
  });
}
function stage(value) {
  const prior = phase;
  guestMotion.clear();
  audio.reset();
  // Host and guest both clear the street on the way into a new intro or back
  // to the lobby; the result screen keeps the wrecks.
  if (
    value !== phase &&
    (value === "intro" || value === "preview" || value === "waiting")
  )
    resetStreet();
  phase = value;
  if (value === "end") endStarted = performance.now();
  document.body.classList.toggle(
    "playing",
    value === "play" || value === "intro",
  );
  el("skip").hidden = value !== "intro" || !!link;
  el("touch").hidden = value !== "play";
  el("hud").hidden = value !== "play";
  el("survey").hidden =
    value === "end" && !!state.reason && state.reason !== "abandoned";
  el("mode").textContent = (
    {
      preview: t("game.modePreview"),
      waiting: t("game.modeWaiting"),
      intro: t("game.modeIntro"),
      play: t("game.modePlay"),
      end: state.result ? outcomeTitle() : t("game.modeEnd"),
    }[value] ?? ""
  ).toLocaleUpperCase(document.documentElement.lang || undefined);
  if (
    (value === "play" || value === "intro") &&
    matchMedia("(max-width: 740px)").matches
  )
    el("view").scrollIntoView({ block: "start" });
  ui.setPlaying(value === "play" || value === "intro");
  // Toasts belong to the round: none over the result, the lobby or a retry.
  if (prior === "play" && value !== "play") ui.clearToasts();
  if (value !== "play") ui.pauseOverlay(false);
  // Movement held through the intro carries into play (G7); an old action
  // press never fires on its own.
  cancelTravel();
  if (value === "play" && (prior === "intro" || prior === "play")) dropAction();
  else clearInput();
  el("action").textContent =
    role === "dino" ? t("game.actionStomp") : vetActionName();
  el("action").classList.remove("unavailable");
  resultChip.hidden = true;
  el("action").removeAttribute("aria-label");
  fireCue.until = fireCue.pendingAt = missCue.until = 0;
  labelExit();
  announce();
}
// The page's role tag and the phase event (contract): UI and audio listen.
function announce() {
  const tag =
    role === "dino" ? "dino" : santaRole ? "santa" : fireRole ? "fire" : "vet";
  if (document.body.dataset.role !== tag) document.body.dataset.role = tag;
  window.dispatchEvent(
    new CustomEvent("dc-phase", {
      detail: {
        phase,
        role: tag,
        reason: state.reason ?? "",
        result: state.result ?? "",
        // PLAYER-21: language-independent winner and the shown title.
        winner: winnerOf(state.reason),
        resultText: state.reason ? outcomeTitle() : "",
        score: state.score ?? 0,
        broken: levelledOf(state),
        sections: sectionsDown(state),
        need: GOAL_NEED,
        time: Math.max(0, Math.ceil(state.time ?? 0)),
        guest: !!link,
        hosted,
        // PLAYER-26: this peer's crew slot (-1: the dinosaur, or solo before
        // a crew is picked), its tool, and the room's occupancy (null solo).
        slot,
        fire: role === "vet" && fireRole,
        santa: role === "vet" && santaRole,
        humans: hosted ? humanCount() : (lobbyInfo?.count ?? null),
        total: hosted ? wanted : (lobbyInfo?.total ?? null),
        bots: hosted ? 4 - wanted : (lobbyInfo?.bots ?? null),
        // Leaving a paused round (retry, exit) lifts the audio pause too.
        paused: phase === "play" && !!state.paused,
      },
    }),
  );
}
const INTRO_MS = 3200;
let introStarted = 0;
let roundDeadline = 0;
let roundNumber = 0;
function beginChase() {
  roundDeadline = performance.now() + state.time * 1000;
  stage("play");
  ui.showKeys(role, state.d.roll ?? null);
  el("status").textContent =
    role === "dino"
      ? t("game.goalDino", { need: GOAL_NEED })
      : vetLine();
  broadcast();
}
function vetLine() {
  if (santaRole) return t("game.goalSanta", { range: 22 });
  return fireRole ? t("game.goalFire", { range: 22 }) : t("game.goalVet");
}
// The vet role's action, as shown on its button.
function vetActionName() {
  return santaRole
    ? t("game.actionSnowburst")
    : fireRole
      ? t("game.actionSpray")
      : t("game.actionDart");
}
el("skip").onclick = () => {
  if (phase === "intro" && !link) beginChase();
};
// A player's Santa starts on the dinosaur's side of every tree and wall: the
// first spot about 24 m out (nearest the usual corner first) from which a
// straight flight reaches the dinosaur, so it is in range within a second.
function placeSanta(v) {
  placeCrew(v, [24, 20, 28], 1.8);
}
// DC31 CHASE: places a crew facing the dinosaur, `reach` metres out (the
// first that works, nearest its usual corner first), where a straight line
// to the dinosaur stays clear for a body of radius r and the shot is clear.
// `behind` metres beyond the spot must be open too (vans: the chase camera
// frames from there, so up the screen points at the dinosaur and W drives
// at it). Other crews keep 7 m away. Returns false when nothing fits.
function placeCrew(v, reaches, r, behind = 0) {
  const d = state.d,
    home = Math.atan2(v.x - d.x, v.z - d.z);
  navigation.sync(state.round, state.broken, kioskGone);
  for (const reach of reaches)
    for (let k = 0; k < 24; k++) {
      const a = home + ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI) / 12,
        ux = Math.sin(a),
        uz = Math.cos(a),
        x = d.x + ux * reach,
        z = d.z + uz * reach,
        face = Math.atan2(d.x - x, d.z - z);
      let open = true;
      for (let t = -behind; open && t <= reach - 5; t += 1)
        open = valid(x - ux * t, z - uz * t, r);
      if (
        open &&
        dryBody(v, x, z, face) &&
        navigation.clearShot({ x, z }, d) &&
        state.v.every((o) => o === v || Math.hypot(o.x - x, o.z - z) > 7)
      ) {
        v.x = +x.toFixed(2);
        v.z = +z.toFixed(2);
        v.a = face;
        return true;
      }
    }
  return false;
}
// DC31 CHASE: a solo London player's crew (vet, fire engine or Santa)
// starts on the flank of the AI dinosaur's opening run (from its spawn north
// to the wall near 14, -21), about (0, -6): 17-21 m from the dinosaur and in
// range of both ends of the run, facing it, so the first press fires and
// stays in range for the first seconds. The spot must fit the body, have a
// clear shot to the dinosaur and the run's end, and keep 7 m from the other
// crews and 5 m from the rollers. Falls back to placeCrew() at 22-25 m.
const FLANK = { x: 0, z: -6 },
  RUN_END = { x: 14, z: -21 };
function placeFlank(v) {
  const d = state.d,
    r = v.santa ? 1.8 : VAN_RADIUS;
  navigation.sync(state.round, state.broken, kioskGone);
  for (let ring = 0; ring <= 8; ring += 1)
    for (let k = 0; k < (ring ? 12 : 1); k++) {
      const x = FLANK.x + Math.sin((k * Math.PI) / 6) * ring,
        z = FLANK.z + Math.cos((k * Math.PI) / 6) * ring,
        gap = Math.hypot(d.x - x, d.z - z),
        face = Math.atan2(d.x - x, d.z - z);
      if (
        gap >= 17 &&
        gap <= 21 &&
        Math.hypot(RUN_END.x - x, RUN_END.z - z) <= 21 &&
        valid(x, z, r) &&
        dryBody(v, x, z, face) &&
        navigation.clearShot({ x, z }, d) &&
        navigation.clearShot({ x, z }, RUN_END) &&
        state.v.every((o) => o === v || Math.hypot(o.x - x, o.z - z) > 7) &&
        state.rollers.every((o) => Math.hypot(o.x - x, o.z - z) > 5)
      ) {
        v.x = +x.toFixed(2);
        v.z = +z.toFixed(2);
        v.a = face;
        return true;
      }
    }
  return v.santa
    ? placeCrew(v, [20, 22, 24], 1.8)
    : placeCrew(v, [22, 25], VAN_RADIUS);
}
function start() {
  audio.unlock();
  reset();
  state.round = ++roundNumber;
  remoteKeys.clear();
  remoteLatch.clear();
  // Solo play brings one fire engine instead of a third vet crew: the
  // player's own slot when the player picked it, else the last computer crew.
  // Rooms keep three vet crews, as older guests expect.
  if (!hosted && !link) state.v[fireRole ? 0 : 2].fire = true;
  // Solo Santa (PLAYER-18) takes the middle computer vet's place, or the
  // player's own slot when the player picked Santa: still three crews.
  if (!hosted && !link) state.v[santaRole ? 0 : 1].santa = true;
  if (!hosted && !link && santaRole && !LONDON) placeSanta(state.v[0]);
  if (!hosted && !link && LONDON && role === "vet") placeFlank(state.v[0]);
  // PLAYER-26: a room keeps all four roles, a fresh deal every round.
  if (hosted) {
    deal();
    state.v[1].santa = true;
    state.v[2].fire = true;
    if (seats[1]) placeSanta(state.v[1]);
    for (const s of SEATS)
      if (seats[s] && seats[s] !== "host")
        remoteKeys.set(s, { x: 0, z: 0, act: false });
    for (const [id, c] of crews)
      if (c.open) c.send({ type: "seat", seat: seatOf(id) ?? null });
  }
  introStarted = performance.now();
  state.intro = 0;
  stage("intro");
  panel(true);
  el("start").hidden = true;
  el("copy").hidden = true;
  el("status").textContent = t("game.introStatus");
  broadcast();
}
function finish(reason) {
  state.reason = reason;
  state.result = outcomes[reason][0];
  stage("end");
  el("status").textContent = outcomeText();
  el("start").textContent = t("game.playAgain");
  // A room deals again on Play again, and only while it is full. A short
  // room shows the result for a moment, then goes back to the invite.
  el("start").hidden = !!link || (hosted && humanCount() < wanted);
  broadcast();
  if (hosted && humanCount() < wanted) {
    const gen = generation,
      round = state.round;
    setTimeout(() => {
      if (gen === generation && phase === "end" && state.round === round)
        roomChanged();
    }, 4000);
  }
}
// Channels are unordered, so every snapshot and input carries a sequence number.
let worldSeq = 0,
  inputSeq = 0;
function broadcast() {
  // PLAYER-26: the deal rides with every snapshot, so a lost seat message
  // cannot leave a guest in the wrong role.
  const message = {
    type: "world",
    seq: ++worldSeq,
    state,
    phase,
    seats,
    // LONDON29: the host's map, so a guest on the other one reloads.
    map: london.MAP,
  };
  // Q7 crush sync: the host's crushed parked cars, from half a second into a
  // round (by then every peer has reset its cars), so guests converge.
  if (phase === "play" && state.clock > 0.5) message.crushed = crushedCars();
  // Dent sync: the host's dents and prints on the starting vehicles, sent
  // when they change (and now and then again).
  const dents = vehicleDamage();
  if (dents) message.dents = dents;
  for (const c of crews.values()) if (c.open) c.send(message);
}
function leave() {
  if (link?.open) link.send({ type: "bye" });
  for (const c of crews.values()) if (c.open) c.send({ type: "bye" });
  // QA-56 A: Leave gives the place up; a later visit joins afresh.
  const roomId = new URLSearchParams(location.search).get("room");
  if (roomId && !hosted) forgetRejoin(roomId);
  clearRejoins();
  generation++;
  peer?.destroy();
  link = null;
  peer = null;
  hosted = false;
  crews.clear();
  remoteKeys.clear();
  remoteLatch.clear();
  seats = {};
  lobbyInfo = null;
  slot = -1;
  el("start").hidden = el("copy").hidden = true;
  stage("preview");
  panel(false);
  reset();
  // LONDON29: back to the lobby on the same map (and language).
  const home = new URL(location.href);
  home.searchParams.delete("room");
  history.replaceState(null, "", home.pathname + home.search + home.hash);
}
el("back").onclick = leave;
// PLAYER-16: the in-round Leave sits beside Pause, so in a live solo round
// one stray tap must not throw the run away: it opens the pause screen, whose
// Resume and Exit to lobby buttons decide. Everywhere else (the intro, the
// result, any room) it leaves at once, as before.
el("exit-round").onclick = () => {
  if (phase === "play" && solo()) {
    if (!state.paused) setPaused(true);
    return;
  }
  leave();
};
// A title that says what the button will do right now.
function labelExit() {
  const b = el("exit-round"),
    soft = phase === "play" && solo(),
    text = soft
      ? t("game.exitSoft")
      : link || hosted
        ? t("game.exitShared")
        : t("game.exitSolo");
  b.title = text;
  b.setAttribute("aria-label", text);
}
// Solo rounds pause (G3); a room keeps running for everyone in it.
const solo = () => !link && !hosted;
let pausedAt = 0;
function setPaused(on) {
  if (!solo() || phase !== "play" || !!state.paused === on) return false;
  state.paused = on;
  if (on) {
    pausedAt = performance.now();
    clearInput();
  } else roundDeadline += performance.now() - pausedAt;
  // AUDIO: dims the music and ambience and stops the roller loop.
  audio.setPaused?.(on);
  ui.pauseOverlay(on, state.d.roll ?? null);
  if (on) ui.showKeys(role, state.d.roll ?? null);
  return true;
}
function retry() {
  if (!solo()) return;
  ui.pauseOverlay(false);
  start();
}
function exitRound() {
  ui.pauseOverlay(false);
  leave();
}
// PLAYER-28: ui.js owns the fullscreen toggle (native, prefixed, or its
// immersive fallback); this only tells the blur guard a change is coming.
function toggleFullscreen() {
  fullscreenAt = performance.now();
  return false;
}
ui.initUI({
  onPause: () => setPaused(true),
  onResume: () => setPaused(false),
  onRetry: retry,
  onExit: exitRound,
  onFullscreen: toggleFullscreen,
});
el("play").onclick = () => {
  const pick = el("role").value;
  fireRole = pick === "fire";
  santaRole = pick === "santa";
  role = pick === "dino" ? "dino" : "vet";
  start();
};
el("start").onclick = start;
function waiting(msg) {
  panel(true);
  stage("waiting");
  el("status").textContent = msg;
  el("retry-join").hidden = true;
}
// QA-56 B: a guest refused (room full or a round running) asks the same room
// again: the refused attempt's peer and channel go, a fresh one joins. Each
// retry replaces the last, so repeated refusals leave no peer behind.
function retryJoin() {
  const hostId = new URLSearchParams(location.search).get("room");
  if (!hostId || hosted) return;
  const hadFocus = document.activeElement === el("retry-join");
  generation++; // the refused attempt's handlers go quiet
  try {
    link?.close();
  } catch {}
  peer?.destroy();
  link = null;
  peer = null;
  lobbyInfo = null;
  openPeer(hostId);
  // The button hides while joining; keep keyboard focus on a visible control.
  if (hadFocus) el("back").focus({ preventScroll: true });
}
el("retry-join").onclick = retryJoin;
// PeerJS falls back to its shared public relay. A private TURN server can be
// supplied at build time with VITE_TURN_URL, VITE_TURN_USERNAME and
// VITE_TURN_CREDENTIAL.
const turn = import.meta.env.VITE_TURN_URL;
const STALL_MS = 1500,
  LOST_MS = 20000;
let lastWorld = 0,
  stalled = false;
function guestStatus() {
  return phase === "play"
    ? role === "dino"
      ? t("game.goalDino", { need: GOAL_NEED })
      : vetLine()
    : phase === "intro"
      ? t("game.introStatus")
      : outcomeText();
}
async function openPeer(hostId) {
  const gen = ++generation;
  let refused = false,
    newest = 0;
  waiting(hostId ? t("game.joining") : t("game.opening"));
  try {
    const { default: Peer } = await import("peerjs");
    if (gen !== generation) return;
    peer = turn
      ? new Peer({
          config: {
            iceServers: [
              { urls: "stun:stun.l.google.com:19302" },
              {
                urls: turn.split(","),
                username: import.meta.env.VITE_TURN_USERNAME,
                credential: import.meta.env.VITE_TURN_CREDENTIAL,
              },
            ],
          },
        })
      : new Peer();
  } catch {
    if (gen === generation)
      el("status").textContent = t("game.mpFailed");
    return;
  }
  peer.on("error", (e) => {
    if (gen === generation)
      el("status").textContent = t("game.connError", { error: e.type });
  });
  peer.on("open", (id) => {
    if (gen !== generation) return;
    if (!hostId) {
      const u = new URL(location.href);
      // LANG-URL: the invite names its map explicitly (and keeps the
      // language path), so every client opens the same city.
      u.searchParams.set("map", london.MAP);
      u.searchParams.set("room", id);
      history.replaceState(null, "", u);
      waiting(roomStatus());
      el("copy").hidden = false;
      return;
    }
    // Unordered delivery: a lost packet must not hold back newer snapshots.
    // QA-56 A: a tab that held a place in this room shows its rejoin token,
    // so a refresh (a new peer id) gets the same seat back.
    const rejoin = savedRejoin(hostId);
    link = peer.connect(hostId, {
      reliable: false,
      ...(rejoin && { metadata: { rejoin } }),
    });
    link.on("data", (msg) => {
      if (gen !== generation) return;
      // QA-56 A: kept before a map switch, so the reload rejoins as well.
      if (REJOIN_RE.test(msg?.token ?? "")) saveRejoin(hostId, msg.token);
      // LONDON29: a guest on the other map than the host's reloads onto it,
      // still joining the same room.
      if (typeof msg?.map === "string" && msg.map !== london.MAP)
        return switchMap(msg.map, hostId);
      if (msg.type === "slot") waiting(t("game.connected"));
      // PLAYER-26: the room's occupancy, for everyone waiting.
      if (msg.type === "lobby") {
        const n = (v) => (Number.isInteger(v) ? v : null);
        lobbyInfo = {
          count: n(msg.count),
          total: n(msg.total),
          bots: n(msg.bots),
        };
        const short = lobbyInfo.count < lobbyInfo.total;
        if (phase === "waiting") {
          el("status").textContent = t("game.roomWaiting", lobbyInfo);
          announce();
        } else if (phase === "end" && short)
          waiting(t("game.roomWaiting", lobbyInfo));
      }
      // The deal for the coming round; the snapshots repeat it.
      if (msg.type === "seat" && SEATS.includes(msg.seat)) takeSeat(msg.seat);
      if (msg.type === "bye") {
        link?.close();
        if (!refused) {
          stage("end");
          el("status").textContent = t("game.roomClosed");
        }
        refused = true;
      }
      if (msg.type === "full") {
        refused = true;
        el("status").textContent = t("game.roomFull");
        // QA-56 B: the refusal is not final; offer to ask the room again.
        const again = el("retry-join");
        again.hidden = false;
        if (!document.activeElement || document.activeElement === document.body)
          again.focus({ preventScroll: true });
      }
      if (msg.type === "world" && msg.seq > newest) {
        newest = msg.seq;
        lastWorld = performance.now();
        if (stalled) {
          stalled = false;
          el("status").textContent = guestStatus();
        }
        state = alias(msg.state);
        clockSeen = state.clock ?? 0;
        clockAt = performance.now();
        const mine = SEATS.find((s) => msg.seats?.[s] === peer.id),
          had = role === "dino" ? "d" : slot;
        if (mine !== undefined) takeSeat(mine);
        if (phase !== msg.phase) {
          stage(msg.phase);
          el("status").textContent = guestStatus();
        } else if (mine !== undefined && mine !== had) {
          // A late deal mid-phase: relabel and tell the UI.
          el("action").textContent =
            role === "dino" ? t("game.actionStomp") : vetActionName();
          el("status").textContent = guestStatus();
          announce();
        }
        if (msg.phase === "play") guestMotion.receive(state, performance.now());
        // Q7 crush sync: the host is the authority. Crush the cars the host has
        // crushed and this guest has not; undo this guest's own crushes the host
        // has not confirmed within the grace time (parked-cars.js).
        if (msg.phase === "play" && msg.crushed) applyCrushedCars(msg.crushed);
        if (msg.dents) applyVehicleDamage(msg.dents); // dent sync
      }
    });
    link.on("close", () => {
      if (gen === generation && !refused) {
        stage("end");
        el("status").textContent = t("game.roomClosed");
      }
    });
  });
  peer.on("connection", (c) => {
    c.on("open", () => {
      if (gen !== generation) return;
      // QA-56 A: a known token takes its place back (seat and all), even
      // mid-round; anyone else follows the PLAYER-26 rule below.
      const token = String(c.metadata?.rejoin ?? ""),
        back = !hostId && REJOIN_RE.test(token) && resume(c, token);
      // PLAYER-26: no joining mid-round, past the chosen size, or twice.
      if (
        !back &&
        (hostId ||
          phase === "play" ||
          phase === "intro" ||
          humanCount() >= wanted ||
          crews.has(c.peer))
      ) {
        c.send({ type: "full" });
        setTimeout(() => c.close(), 250);
        return;
      }
      if (!back) {
        crews.set(c.peer, c);
        tokens.set(c.peer, newRejoin());
      }
      heard.set(c.peer, performance.now());
      c.send({
        type: "slot",
        i: -1,
        map: london.MAP,
        token: tokens.get(c.peer),
      });
      let newestInput = 0;
      roomChanged();
      c.on("data", (m) => {
        // QA-56 A: a channel replaced by a rejoin is deaf from then on, so
        // its late input or bye cannot steer or free the seat.
        if (crews.get(c.peer) !== c) return;
        heard.set(c.peer, performance.now());
        // A refreshing or closing tab says "away" (a grace period); Leave
        // says a plain bye and gives the place up at once.
        if (m?.type === "bye") return dropCrew(c, m.away === true);
        const s = seatOf(c.peer);
        if (
          s !== undefined &&
          phase === "play" &&
          m?.type === "input" &&
          m.round === state.round &&
          m.seq > newestInput &&
          Number.isFinite(m.x) &&
          Number.isFinite(m.z)
        ) {
          newestInput = m.seq;
          remoteKeys.set(s, {
            x: Math.max(-1, Math.min(1, m.x)),
            z: Math.max(-1, Math.min(1, m.z)),
            act: m.act === true,
            at: performance.now(),
          });
          if (m.act === true) remoteLatch.add(s);
        }
      });
      c.on("close", () => gen === generation && dropCrew(c, true));
    });
  });
}
// QA-56 A: rejoin after a refresh. The host deals each admitted guest an
// unguessable token; the guest keeps it in sessionStorage (this tab only,
// scoped to the room) and shows it when it connects again. The host honours
// a token only while it owns a live place (handoff) or a seat in grace.
const REJOIN_RE = /^[0-9a-f]{32}$/,
  REJOIN_GRACE_MS = 15000,
  // Host: peer id -> token, and token -> { seat, round, timer } in grace.
  tokens = new Map(),
  away = new Map();
const rejoinKey = (roomId) => `dino-city:rejoin:${roomId}`;
function savedRejoin(roomId) {
  try {
    const v = sessionStorage.getItem(rejoinKey(roomId));
    return REJOIN_RE.test(v ?? "") ? v : null;
  } catch {
    return null;
  }
}
function saveRejoin(roomId, token) {
  try {
    sessionStorage.setItem(rejoinKey(roomId), token);
  } catch {}
}
function forgetRejoin(roomId) {
  try {
    sessionStorage.removeItem(rejoinKey(roomId));
  } catch {}
}
function newRejoin() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
// Host: c shows token. A live owner (the new peer id often opens before the
// old channel's close or bye arrives) hands its place over; a seat in grace
// comes back if it is still the same round. The old channel is closed and
// ignored, its seat's stale input dropped, so one peer drives a seat at most.
function resume(c, token) {
  if (crews.has(c.peer)) return false;
  const live = phase === "play" || phase === "intro",
    oldId = [...tokens].find(([id, t]) => t === token && crews.has(id))?.[0];
  let s;
  if (oldId !== undefined) {
    const old = crews.get(oldId);
    s = seatOf(oldId);
    crews.delete(oldId);
    heard.delete(oldId);
    tokens.delete(oldId);
    try {
      if (old.open) old.send({ type: "bye" });
    } catch {}
    setTimeout(() => {
      try {
        old.close();
      } catch {}
    }, 250);
  } else {
    const held = away.get(token);
    if (!held) return false;
    clearTimeout(held.timer);
    away.delete(token);
    // Between rounds a place is free anyway: join as anyone would.
    if (!live || held.round !== state.round) return false;
    if (seats[held.seat] === null) s = held.seat;
  }
  crews.set(c.peer, c);
  tokens.set(c.peer, token);
  if (s !== undefined) {
    seats[s] = c.peer;
    remoteKeys.set(s, { x: 0, z: 0, act: false });
    remoteLatch.delete(s);
  }
  return true;
}
// Host: the guest's seat goes to the computer while it is away; after the
// grace the place is given up for good.
function holdSeat(token, seat) {
  const entry = { seat, round: state.round },
    gen = generation;
  entry.timer = setTimeout(() => {
    if (away.get(token) !== entry) return;
    away.delete(token);
    if (gen !== generation || !hosted) return;
    if ((phase === "play" || phase === "intro") && !crews.size && !away.size)
      finish("abandoned");
    roomChanged();
  }, REJOIN_GRACE_MS);
  away.set(token, entry);
}
function clearRejoins() {
  for (const a of away.values()) clearTimeout(a.timer);
  away.clear();
  tokens.clear();
}
// Host: a guest left (Leave, a closed tab's bye, a closed channel, or
// silence between rounds). The computer takes its seat for the rest of the
// round, and its place in the room is free at once.
const heard = new Map();
// QA-56 A: brief (a refresh, a closed tab or channel) keeps a seated guest's
// seat for REJOIN_GRACE_MS in a live round; Leave (brief false) does not.
function dropCrew(c, brief = false) {
  if (crews.get(c.peer) !== c) return;
  crews.delete(c.peer);
  heard.delete(c.peer);
  const token = tokens.get(c.peer);
  tokens.delete(c.peer);
  const s = seatOf(c.peer),
    live = phase === "play" || phase === "intro";
  if (s !== undefined) {
    seats[s] = null;
    remoteKeys.delete(s);
    remoteLatch.delete(s);
  }
  try {
    c.close();
  } catch {}
  if (brief && live && s !== undefined && token) holdSeat(token, s);
  if (live && !crews.size && !away.size) finish("abandoned");
  roomChanged();
}
// A closed tab may never close its channel (unreliable delivery, no ICE
// teardown for many seconds), so between rounds a guest silent for
// GUEST_SILENT_MS loses its place. Guests ping every second (a timer, so a
// hidden tab still answers); a live round keeps the old rule (the van idles).
const GUEST_SILENT_MS = 5000;
setInterval(() => {
  if (!hosted || phase === "play" || phase === "intro") return;
  const now = performance.now();
  for (const c of [...crews.values()])
    if (now - (heard.get(c.peer) ?? now) > GUEST_SILENT_MS) dropCrew(c);
}, 1000);
setInterval(() => {
  if (link?.open) link.send({ type: "ping" });
}, 1000);
// Closing or leaving the page says goodbye at once, both ways.
addEventListener("pagehide", () => {
  // QA-56 A: "away", as this tab may be back in a moment (a refresh).
  if (link?.open) link.send({ type: "bye", away: true });
  for (const c of crews.values()) if (c.open) c.send({ type: "bye" });
  if (link || hosted) setTimeout(() => peer?.destroy(), 0);
});
// A page restored from the back-forward cache has a dead peer: start over.
addEventListener("pageshow", (e) => {
  if (e.persisted && (room || hosted)) location.reload();
});
// Host: the occupancy to every guest (also once a second while waiting,
// as the channel is unordered and lossy).
function sendLobby() {
  const msg = {
    type: "lobby",
    map: london.MAP,
    count: humanCount(),
    total: wanted,
    bots: 4 - wanted,
  };
  // QA-56 A: each guest's own rejoin token rides along, as "slot" may be lost.
  for (const [id, c] of crews)
    if (c.open) c.send({ ...msg, token: tokens.get(id) });
}
let lobbyBeat = 0;
// Host: someone joined or left. Between rounds the status shows the count;
// a full room starts by itself (the first round, or after a refill).
function roomChanged() {
  sendLobby();
  if (phase === "play" || phase === "intro") return;
  const full = humanCount() >= wanted;
  if (phase === "end" && full) {
    el("start").hidden = false;
    el("status").textContent = outcomeText();
  } else {
    // Short between rounds: back to the invite, for everyone.
    if (phase !== "waiting") waiting(roomStatus());
    el("start").hidden = true;
    el("copy").hidden = false;
    el("status").textContent = roomStatus();
    announce();
  }
  if (full && phase === "waiting") {
    const gen = generation;
    setTimeout(() => {
      if (
        gen === generation &&
        hosted &&
        phase !== "play" &&
        phase !== "intro" &&
        humanCount() >= wanted
      )
        start();
    }, 800);
  }
}
let switching = false;
function switchMap(map, hostId) {
  // Paris DC35 CORE: paris is the third map a guest may be moved to.
  // DC43 GAME: and dubai the fourth.
  if (switching || !london.MAPS.includes(map)) return;
  switching = true;
  const u = new URL(location.href);
  // LANG-URL: always explicit (an address without ?map opens London); the
  // language path and the other parameters stay as they are.
  u.searchParams.set("map", map);
  u.searchParams.set("room", hostId);
  el("status").textContent = t("game.joining");
  location.replace(u.href);
}
el("host").onclick = () => {
  hosted = true;
  role = "dino";
  slot = -1;
  fireRole = santaRole = false;
  seats = {};
  // PLAYER-26: humans wanted, the host included; the computer plays the rest.
  const n = parseInt(el("humans")?.value ?? "2", 10);
  wanted = [2, 3, 4].includes(n) ? n : 2;
  openPeer();
};
el("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    // The occupancy stays in view after copying.
    el("status").textContent =
      hosted && phase === "waiting"
        ? `${t("game.linkCopied")} ${roomStatus()}`
        : t("game.linkCopied");
    if (hosted && phase === "waiting") announce();
  } catch {
    el("status").textContent = location.href;
  }
};
// Keys by physical position (G7): WASD stay WASD under any layout (a
// Russian layout sends key "ц" with code KeyW). e.key is the fallback for
// events without a code. A key is released by the same physical key that
// pressed it, so a layout switch mid-hold cannot leave it stuck.
const CODES = {
  KeyW: "w",
  KeyA: "a",
  KeyS: "s",
  KeyD: "d",
  ArrowUp: "arrowup",
  ArrowDown: "arrowdown",
  ArrowLeft: "arrowleft",
  ArrowRight: "arrowright",
  Space: " ",
};
const NAMES = new Set(Object.values(CODES));
// Physical key (code, else key) -> the name it pressed.
const held = new Map();
function keyName(e) {
  const byCode = CODES[e.code];
  if (byCode) return byCode;
  const k = (e.key ?? "").toLowerCase();
  return NAMES.has(k) ? k : null;
}
for (const type of ["keydown", "keyup"])
  window.addEventListener(type, (e) => {
    // UX57-1: Space and Enter on a focused control (Pause, the action
    // button, a link, a field) are that control's own activation: no move,
    // no attack, and no preventDefault, which would swallow the click. A
    // Space already held for play is still released here.
    if (
      (e.key === "Enter" || e.key === " " || e.code === "Space") &&
      e.target instanceof Element &&
      e.target.closest("button, a[href], summary, input, select, textarea, [role='button']")
    ) {
      const was = type === "keyup" ? held.get(e.code || e.key) : null;
      if (was) {
        held.delete(e.code || e.key);
        keys.delete(was);
      }
      return;
    }
    if (type === "keydown" && e.key === "Escape" && phase === "play") {
      // A held Esc pauses once; its auto-repeat must not resume and re-pause.
      if (e.repeat) return;
      if (!setPaused(!state.paused) && !solo())
        ui.toast(t("game.sharedRuns"), "info");
      return;
    }
    const id = e.code || e.key;
    if (type === "keyup") {
      const name = held.get(id) ?? keyName(e);
      held.delete(id);
      if (name) {
        keys.delete(name);
        e.preventDefault();
      } else if (!e.code && keys.size) {
        // A release we cannot place (no code, unknown key): a layout
        // changed under a held key. Drop the stale keys.
        keys.clear();
        held.clear();
      }
      return;
    }
    // Held movement counts during the intro too, so it carries into play.
    if ((phase !== "play" && phase !== "intro") || state.paused) return;
    const name = keyName(e);
    if (!name) return;
    e.preventDefault();
    held.set(id, name);
    // A movement key, however short the tap, ends a clicked destination.
    if (name !== " ") cancelTravel();
    if (name === " ") {
      // Actions only in play. A key tapped between two frames still acts once.
      if (phase !== "play") return;
      if (!e.repeat) {
        actLatch = 2;
        explainShot();
      }
    }
    keys.add(name);
  });
function bindControl(control, update, reset) {
  let owner = null;
  const release = (event) => {
    if (owner === null || (event && event.pointerId !== owner)) return;
    const id = owner;
    owner = null;
    if (control.hasPointerCapture(id)) control.releasePointerCapture(id);
    reset();
  };
  control.onpointerdown = (event) => {
    if (
      owner !== null ||
      (phase !== "play" && phase !== "intro") ||
      event.button !== 0
    )
      return;
    owner = event.pointerId;
    control.setPointerCapture(owner);
    update(event);
  };
  control.onpointermove = (event) => {
    if (event.pointerId === owner) update(event);
  };
  control.onpointerup =
    control.onpointercancel =
    control.onlostpointercapture =
      release;
  return release;
}
const stick = el("stick"),
  thumb = el("thumb"),
  action = el("action");
const releaseStick = bindControl(
  stick,
  (event) => {
    const box = stick.getBoundingClientRect(),
      radius = (box.width - thumb.offsetWidth) / 2;
    const dx = (event.clientX - box.left - box.width / 2) / radius,
      dz = (event.clientY - box.top - box.height / 2) / radius;
    const length = Math.hypot(dx, dz),
      scale = 1 / Math.max(1, length);
    thumb.style.transform =
      "translate(" + dx * scale * radius + "px," + dz * scale * radius + "px)";
    const gain =
      Math.max(0, Math.min(1, (length - 0.16) / 0.84)) /
      Math.max(length, 0.001);
    touchInput.x = dx * gain;
    touchInput.z = dz * gain;
    if (gain > 0) cancelTravel();
  },
  () => {
    thumb.style.transform = "";
    touchInput.x = touchInput.z = 0;
  },
);
const releaseAction = bindControl(
  action,
  (event) => {
    // Latch only the press itself, not the moves while it is held.
    if (event.type === "pointerdown") {
      actLatch = 2;
      explainShot();
    }
    touchInput.act = true;
    action.classList.add("held");
  },
  () => {
    touchInput.act = false;
    action.classList.remove("held");
  },
);
// UX57-1: Space or Enter on the focused action button arrives as a keyboard
// click (detail 0) and acts once, like a tap. A pointer press already acted
// on pointerdown, so its click (detail 1 or more) is ignored here, and a
// held Enter's auto-repeat never fires again.
action.addEventListener("click", (event) => {
  if (event.detail !== 0 || phase !== "play" || state.paused) return;
  actLatch = 2;
  explainShot();
});
action.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && event.repeat) event.preventDefault();
});
// DC15 click-to-move. A single primary mouse click (no modifier, at most
// 6 px of travel) on the scene in a live round walks or drives the player's
// own character towards that ground point. The click waits 350 ms first, so
// a double click stays the camera reset; drags stay the camera's. It stops on
// arrival, when progress stalls (a wall) or after a timeout, and keys, the
// stick, blur, pause and any phase change cancel it. It only shapes the
// ordinary input, so host and guests share the same locomotion and protocol.
const CLICK_SLOP = 6,
  CLICK_WAIT = 350,
  TRAVEL_TIMEOUT = 15000,
  TRAVEL_STALL = 1500;
// The arena's camera, read as each frame is drawn (the same chained hook the
// street modules use), so a click can be cast into the scene.
function hookCamera() {
  let root = dino;
  while (root.parent) root = root.parent;
  if (!root.isScene || root === hookedScene) return;
  hookedScene = root;
  const chained = root.onBeforeRender;
  root.onBeforeRender = function (renderer, sc, camera, target) {
    chained?.call(this, renderer, sc, camera, target);
    if (camera?.isPerspectiveCamera) viewCamera = camera;
  };
}
hookCamera();
function ownBody() {
  if (role === "dino") return dino.position;
  return vans[Math.max(0, slot)]?.position ?? null;
}
function showMarker(x, z, opacity = 0.9) {
  if (!hookedScene) return;
  if (!marker) {
    const ring = new T.RingGeometry(1.1, 1.7, 32);
    ring.rotateX(-Math.PI / 2);
    marker = new T.Mesh(
      ring,
      new T.MeshBasicMaterial({
        color: 0xffe066,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        // Drawn over bodies and walls: the destination must stay readable.
        depthTest: false,
        fog: false,
      }),
    );
    marker.name = "click-target";
    marker.renderOrder = 5;
    marker.frustumCulled = false;
    hookedScene.add(marker);
  }
  marker.position.set(x, surfaceAt(x, z) + 0.12, z);
  marker.material.opacity = opacity;
  marker.visible = true;
}
function cancelTravel() {
  travel = null;
  arrival = null;
  if (pendingClick) clearTimeout(pendingClick.timer);
  pendingClick = null;
  if (marker) marker.visible = false;
}
function travelInput(act) {
  const me = ownBody(),
    now = performance.now();
  if (!me || phase !== "play" || state.paused) return (cancelTravel(), null);
  const dx = travel.x - me.x,
    dz = travel.z - me.z,
    dist = Math.hypot(dx, dz);
  // On wheels (a roller mounted on the way, or the clicked taxi itself) the
  // board coasts far once let go, so inside its stopping distance pull back
  // against its heading to brake, and end only once it is down to a crawl.
  const roll = role === "dino" ? state.d.roll : null;
  if (roll && dist < travel.arrive + (roll.v * roll.v) / 20) {
    if (roll.v <= 3 || now - travel.start > TRAVEL_TIMEOUT)
      return (cancelTravel(), null);
    travel.bestAt = now;
    return {
      x: -(0.77 * Math.sin(state.d.a) - 0.64 * Math.cos(state.d.a)),
      z: -(0.64 * Math.sin(state.d.a) + 0.77 * Math.cos(state.d.a)),
      act,
    };
  }
  if (dist < travel.arrive) {
    const at = { x: travel.x, z: travel.z, t: now };
    cancelTravel();
    if (role === "dino") arrival = at;
    return null;
  }
  if (
    now - travel.start > TRAVEL_TIMEOUT ||
    (dist >= travel.best - 0.6 && now - travel.bestAt > TRAVEL_STALL)
  )
    return (cancelTravel(), null);
  if (dist < travel.best - 0.6) {
    travel.best = dist;
    travel.bestAt = now;
  }
  // Ease in over the last metres; the inverse of the isometric turn that
  // walk(), ride() and vanDrive() apply to the input.
  const amount = Math.min(1, 0.45 + dist / 10),
    wx = dx / dist,
    wz = dz / dist;
  return {
    x: (0.77 * wx - 0.64 * wz) * amount,
    z: (0.64 * wx + 0.77 * wz) * amount,
    act,
  };
}
// QA-55: the map's terrain (Paris gardens and Trocadéro, London steps, the
// Dubai terrace and bridge; 0 on flat maps), metres above the street.
function terrainAt(x, z) {
  const h = arenaExports.groundAt?.(x, z) ?? 0;
  return Number.isFinite(h) ? h : 0;
}
// The drawn walking surface: the terrain plus the street-level road, kerb
// and paving on it, as the dinosaur's own height is composed.
function surfaceAt(x, z) {
  const local = dino.userData.groundAt?.(x, z) ?? 0;
  return terrainAt(x, z) + (Number.isFinite(local) ? local : 0);
}
// The ground point under a client position, or null (sky, off the circle).
const ray = new T.Raycaster(),
  ndc = new T.Vector2(),
  groundPlane = new T.Plane(new T.Vector3(0, 1, 0), 0),
  hit = new T.Vector3();
// The terrain band the ray is marched through (metres above the street), the
// march's step bounds, and the bisection count that refines a crossing.
const TERRAIN_TOP = 40,
  TERRAIN_FLOOR = -10,
  MARCH_STEP = 0.5,
  MARCH_MAX = 400,
  MARCH_REFINE = 14;
function groundUnder(canvas, clientX, clientY) {
  if (!viewCamera) return null;
  const box = canvas.getBoundingClientRect();
  if (!box.width || !box.height) return null;
  ndc.set(
    ((clientX - box.left) / box.width) * 2 - 1,
    -((clientY - box.top) / box.height) * 2 + 1,
  );
  ray.setFromCamera(ndc, viewCamera);
  const { origin: o, direction: d } = ray.ray;
  // Looking level or up never meets the street (as the flat plane before).
  if (!ray.ray.intersectPlane(groundPlane, hit)) return null;
  // Flat case, cheap: no terrain where the street plane is hit, and none on
  // the way there (sampled every few metres), so the plane hit stands.
  // Otherwise march the ray through the terrain band from the camera (or the
  // band's top) and take the first crossing below the surface, so a terrace
  // or a stair in front wins over the street hidden behind it.
  const hFlat = terrainAt(hit.x, hit.z);
  let point = null;
  if (hFlat === 0) {
    const tPlane = hit.distanceTo(o),
      n = Math.min(64, Math.ceil(tPlane / 4));
    let clear = true;
    for (let i = 1; i < n && clear; i++) {
      const t = (tPlane * i) / n;
      if (terrainAt(o.x + d.x * t, o.z + d.z * t) !== 0) clear = false;
    }
    if (clear) point = { x: hit.x, z: hit.z };
  }
  if (!point) {
    const tStart = Math.max(0, (o.y - TERRAIN_TOP) / -d.y),
      tEnd = (o.y - TERRAIN_FLOOR) / -d.y,
      step = Math.max(MARCH_STEP, (tEnd - tStart) / MARCH_MAX),
      below = (t) =>
        o.y + d.y * t <= terrainAt(o.x + d.x * t, o.z + d.z * t);
    // A camera already under the surface (clipped into a slope) uses the
    // plain plane hit rather than its own position.
    if (below(tStart)) point = { x: hit.x, z: hit.z };
    for (let a = tStart; !point && a < tEnd; a += step) {
      let b = Math.min(tEnd, a + step);
      if (!below(b)) continue;
      // Refine to the crossing between a (above) and b (below); a riser
      // converges on its edge.
      let lo = a;
      for (let i = 0; i < MARCH_REFINE; i++) {
        const mid = (lo + b) / 2;
        if (below(mid)) b = mid;
        else lo = mid;
      }
      point = { x: o.x + d.x * b, z: o.z + d.z * b };
    }
    if (!point) return null;
  }
  if (Math.hypot(point.x, point.z) > PLAY_RADIUS - 1) return null;
  return point;
}
function travelTo(point) {
  const me = ownBody();
  if (!me) return cancelTravel();
  const now = performance.now();
  // PLAYER-18 TAXI: a tap on a free roller pair (on either vehicle) walks
  // the dinosaur onto it: its centre, closer than the usual stop, since the
  // scooters' pickup radius is under it.
  const pick =
    role === "dino" && !state.d.roll
      ? state.rollers.find(
          (q) =>
            !q.taken &&
            Math.hypot(q.x - point.x, q.z - point.z) < ROLLERS[q.k].r + 3,
        )
      : null;
  if (pick) point = { x: pick.x, z: pick.z };
  travel = {
    x: point.x,
    z: point.z,
    arrive: pick ? ROLLERS[pick.k].r * 0.6 : role === "dino" ? 3.5 : 2.5,
    start: now,
    best: Math.hypot(point.x - me.x, point.z - me.z),
    bestAt: now,
  };
  if (travel.best < travel.arrive) return cancelTravel();
  showMarker(point.x, point.z);
}
{
  const canvas = document.querySelector("#scene canvas");
  // The arena's double-tap reset uses the same window and distance.
  const NEAR = 40;
  let press = null;
  const live = () => phase === "play" && !state.paused;
  canvas?.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse") return;
    // A second press near a waiting click is a double click: the camera's
    // reset. A press anywhere else is a new click (or a drag) of its own.
    if (
      pendingClick &&
      Math.hypot(e.clientX - pendingClick.x, e.clientY - pendingClick.y) < NEAR
    ) {
      cancelTravel();
      press = null;
      return;
    }
    press =
      e.button === 0 &&
      !e.shiftKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      live()
        ? { id: e.pointerId, x: e.clientX, y: e.clientY }
        : null;
  });
  canvas?.addEventListener("pointermove", (e) => {
    if (!press || e.pointerId !== press.id) return;
    // A drag is the camera's, from its first pixel past the slop.
    if (
      Math.hypot(e.clientX - press.x, e.clientY - press.y) > CLICK_SLOP ||
      e.buttons !== 1
    )
      press = null;
  });
  canvas?.addEventListener("pointerup", (e) => {
    const p = press;
    press = null;
    if (!p || e.pointerId !== p.id || e.button !== 0 || !live()) return;
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > CLICK_SLOP) return;
    // Cast now, while this view is the one the player clicked on.
    const point = groundUnder(canvas, e.clientX, e.clientY);
    if (!point) return;
    // The latest click wins: the marker shows at once (faint while the
    // double-click window runs), the walk starts when the window closes.
    cancelTravel();
    showMarker(point.x, point.z, 0.5);
    pendingClick = {
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => {
        pendingClick = null;
        if (live()) travelTo(point);
        else cancelTravel();
      }, CLICK_WAIT),
    };
  });
  canvas?.addEventListener("pointercancel", () => (press = null));
  canvas?.addEventListener("dblclick", () => {
    if (pendingClick) cancelTravel();
    press = null;
  });
}
function clearInput() {
  cancelTravel();
  keys.clear();
  held.clear();
  actLatch = 0;
  releaseStick();
  releaseAction();
  // The frame loop stops in a hidden tab, so tell the host now.
  if (link?.open && phase === "play")
    link.send({
      type: "input",
      seq: ++inputSeq,
      round: state.round,
      ...idleInput,
    });
}
// PLAYER-16: leaving the window lets go of every held key and the stick, and
// a solo live round pauses until the player resumes it (a room keeps running).
// Entering or leaving fullscreen can blur the window for a moment in some
// browsers, so a blur right after a fullscreen change, or one the page has
// already recovered from, does not pause.
let fullscreenAt = -Infinity;
document.addEventListener("fullscreenchange", () => {
  fullscreenAt = performance.now();
});
document.addEventListener("webkitfullscreenchange", () => {
  fullscreenAt = performance.now();
});
window.addEventListener("blur", () => {
  clearInput();
  setTimeout(() => {
    if (document.hasFocus() || performance.now() - fullscreenAt < 1000) return;
    if (phase === "play" && solo() && !state.paused) setPaused(true);
  }, 150);
});
// A keyboard layout switch can strand a held key's release.
window.addEventListener("languagechange", clearInput);
// Entering play: keep held movement, forget any action press.
function dropAction() {
  keys.delete(" ");
  for (const [id, name] of held) if (name === " ") held.delete(id);
  actLatch = 0;
  touchInput.act = false;
}
// The simulation stops while the page is hidden, so the clocks stop with it.
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    clearInput();
    hiddenAt = performance.now();
    // A solo round pauses while the page is away.
    setPaused(true);
  } else if (hiddenAt) {
    const away = performance.now() - hiddenAt;
    hiddenAt = 0;
    if (!state.paused) roundDeadline += away;
    introStarted += away;
  }
});
if (room) {
  role = "vet";
  fireRole = santaRole = false;
  openPeer(room);
}
const prefersReducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const hud = el("hud");
// The round clock this peer draws at. The host draws at its own clock; a
// guest runs a smoothed copy 100 ms behind the newest snapshot, the same
// delay the motion buffer uses for positions.
let endedAt = -1;
let viewClock = 0,
  clockSeen = 0,
  clockAt = 0,
  clockRound = -1;
function followClock(now, elapsed) {
  if (!link) return (viewClock = state.clock ?? 0);
  const target = clockSeen + (now - clockAt) / 1000 - 0.1;
  if (state.round !== clockRound || Math.abs(target - viewClock) > 0.5) {
    if (state.round !== clockRound) launched = 0;
    clockRound = state.round;
    viewClock = target;
  } else {
    const ahead = viewClock + elapsed;
    // Never run backwards: a late snapshot slows the clock instead.
    viewClock = Math.max(
      viewClock,
      ahead + (target - ahead) * Math.min(1, elapsed * 4),
    );
  }
  return viewClock;
}
// Rage shown in the HUD: a dart counts when this peer sees it land.
function shownRage() {
  let rage = state.rage;
  for (const dart of state.darts ?? [])
    if (dart.out === "hit" && dart.t1 > viewClock) rage += dart.dmg;
  return Math.min(100, rage);
}
// Why this vet cannot fire right now, from the snapshot alone (the same range,
// sight-line and reload rules the host applies), or "" when a shot would go.
function shotBlocked() {
  if (role !== "vet" || phase !== "play") return "";
  const v = state.v[Math.max(0, slot)],
    d = state.d;
  if (!v || v.absent) return "";
  if (v.down) return "Overturned";
  if (Math.hypot(d.x - v.x, d.z - v.z) > 22) return "Too far";
  navigation.sync(state.round, state.broken, kioskGone);
  if (!navigation.clearShot(v, d)) return "Blocked";
  if (v.cool > 0)
    return v.santa ? "Recharging" : v.fire ? "Refilling" : "Reloading";
  return "";
}
// Newest dart this crew has in the snapshot: proof the host fired.
function newestDart() {
  const mine = Math.max(0, slot);
  let id = 0;
  for (const d of state.darts ?? []) if (d.v === mine && d.id > id) id = d.id;
  return id;
}
// A press that cannot fire says why, on the button, for 0.8 s. The reason is
// not shown at once: a guest waits until the host has had time to answer
// (its own prediction can be a frame or a packet out of date), and drops the
// cue if a dart from this crew appears or the shot becomes possible.
function explainShot() {
  if (role !== "vet" || phase !== "play" || !shotBlocked()) return;
  fireCue.pendingAt = performance.now();
  fireCue.mark = newestDart();
}
// Button text, accessible name and the desktop status line are all derived
// here from one state each frame, so they never disagree.
// The touch controls are showing (a phone or tablet), not a keyboard layout.
const touchControls = () => action.offsetParent !== null;
// The dinosaur's button: Stomp on foot, Dismount on a roller (G9). Every
// peer derives it from the snapshot, so it flips on mount and dismount.
function showStompState() {
  if (role !== "dino") return;
  const text = state.d.roll ? t("game.actionDismount") : t("game.actionStomp");
  if (action.textContent !== text) action.textContent = text;
  if (action.getAttribute("aria-label") !== text)
    action.setAttribute("aria-label", text);
}
// The last cue line showFireState wrote into the status line.
let fireStatus = "";
// shotBlocked() keeps its English identifiers (HUD contract); shown text.
const BLOCK_KEYS = {
  "Too far": "blockTooFar",
  Blocked: "blockBlocked",
  Overturned: "blockOverturned",
  Recharging: "blockRecharging",
  Refilling: "blockRefilling",
  Reloading: "blockReloading",
};
const blockText = (reason) =>
  BLOCK_KEYS[reason] ? t("game." + BLOCK_KEYS[reason]) : reason;
function showFireState() {
  if (role !== "vet") return;
  const now = performance.now(),
    reason = shotBlocked(),
    newest = newestDart();
  if (fireCue.pendingAt) {
    if (newest > fireCue.mark || !reason) fireCue.pendingAt = 0;
    else if (now - fireCue.pendingAt >= (link ? 300 : 0)) {
      fireCue.pendingAt = 0;
      fireCue.text = reason;
      fireCue.until = now + 800;
    }
  }
  // A cue that no longer matches the situation (now in range, a dart went
  // out, a different reason) is stale and goes at once.
  if (
    fireCue.until &&
    (now >= fireCue.until || fireCue.text !== reason || newest > fireCue.mark)
  )
    fireCue.until = 0;
  if (missCue.until && now >= missCue.until) missCue.until = 0;
  // The button keeps the current state (reload cue included); the last
  // result has its own chip.
  const cue = fireCue.until ? fireCue.text : "",
    missed = !!missCue.until,
    name = vetActionName(),
    text = cue ? blockText(cue) : name,
    label = reason
      ? t("game.actionUnavailable", { action: name, reason: blockText(reason) })
      : name;
  if (action.textContent !== text) action.textContent = text;
  // Unavailable dims the ring, not the words, so the reason stays readable.
  action.classList.toggle("unavailable", !!reason);
  if (resultChip.hidden === missed) resultChip.hidden = !missed;
  if (action.getAttribute("aria-label") !== label)
    action.setAttribute("aria-label", label);
  // On a desktop the touch button is hidden, so the cue goes in the status
  // line beside the view instead.
  if (action.offsetParent === null) {
    const status = el("status"),
      line = vetLine(),
      missLine = fireRole ? t("game.missSpray") : t("game.missDart"),
      // On the single status line "Missed" outranks a "Reloading" press cue
      // (a crew that just fired is always reloading) but not a new reason
      // such as "Too far".
      want =
        missed && (!cue || cue === "Reloading")
          ? missLine
          : cue
            ? t(santaRole ? "game.cueSnow" : fireRole ? "game.cueSpray" : "game.cueDart", {
                reason: blockText(cue),
              })
            : line;
    // Only a line this function owns is replaced (the goal, the miss or the
    // last cue it wrote), never another message, in any language.
    if (
      (status.textContent === line ||
        status.textContent === missLine ||
        status.textContent === fireStatus) &&
      status.textContent !== want
    )
      status.textContent = fireStatus = want;
  }
}
let flinchAt = -9,
  flinchSide = 0,
  launched = 0;
function react(events) {
  for (const e of events) {
    // The stomp's sound is the land event's thud (eventEffects).
    if (e.type === "stomp") continue;
    if (e.type === "hit") {
      audio.cue("scooter", 1.7);
      flinchAt = viewClock;
      // Lean away from the side the dart came from.
      const from = Math.atan2(e.dart.ax - e.dart.x, e.dart.az - e.dart.z);
      flinchSide = Math.sin(from - dino.rotation.y) >= 0 ? 1 : -1;
      // The HUD box pulses dart-orange as the rage figure drops.
      hud.animate([{ background: "#e8641aef" }, { background: "#19201cef" }], {
        duration: 450,
        easing: "ease-out",
      });
      // This crew's hit replaces its last miss report.
      if (role === "vet" && e.dart.v === (Math.max(0, slot))) missCue.until = 0;
    } else if (
      role === "vet" &&
      e.dart.v === (Math.max(0, slot)) &&
      (e.type === "miss" || e.type === "wall")
    ) {
      // This crew missed. The impact puff can fall outside the frame or
      // behind the tree or the dinosaur; then the van gives a dud puff too.
      // Feedback only: no reaction, no damage, the host's verdict untouched.
      missCue.until = performance.now() + MISS_SHOW_MS;
      resultChip.textContent = t("game.chipMissed");
      resultChip.hidden = false;
      missCue.id = e.dart.id;
      const van = vans[e.dart.v]?.position;
      missCue.where = van
        ? missFeedback(e.x, e.y ?? 0, e.z, van.x, van.z, {
            x: dino.position.x,
            z: dino.position.z,
            r: 2.2,
            h: 5,
          })
        : "";
    }
  }
  for (const dart of state.darts ?? [])
    if (dart.id > launched && dart.t0 <= viewClock) {
      launched = dart.id;
      if (viewClock - dart.t0 < 0.3) audio.cue("scooter", 2.6);
    }
}
// HUD (G3): ui.js draws the role's bars from these fields; the text line
// stays as a fallback and for tests. The surround timer reads as a threat
// to the dinosaur and a target to the crews.
// UX30 HUD: the London minimap's world, handed over by reference (ui.js
// imports nothing from the game). buildings are the ones a stomp can break;
// fixed are landmarks and the ring's edge.
// DC42 SIM: a levelled landmark (the Festival Hall) leaves the minimap's
// fixed shapes; everything else, Paris included, draws as before.
let navFixedKey = null,
  navFixed = fixed;
const navWorld = RIVER
  ? {
      buildings,
      get fixed() {
        if (navFixedKey !== kioskKey) {
          navFixedKey = kioskKey;
          // DC41 PINS: on Paris every smashed kiosk (market pieces, the
          // fallen tower's feet) leaves too; London keeps its kiosks.
          const gone = (b) => (PARIS || isLandmark(b)) && !standing(b);
          navFixed = fixed.some(gone) ? fixed.filter((b) => !gone(b)) : fixed;
        }
        return navFixed;
      },
      river: london.RIVER,
      bridge: london.BRIDGE,
    }
  : null;
// DC31: whether the dinosaur player's action would jump out of the river
// right now: swimming deeper than 1 m (stomp()'s test) and london.jumpOut()
// finds a landing. The search is a few hundred probes, so it is cached for
// 0.15 s of wall time and for the same spot and heading.
// The last nav object handed to the HUD (DEV handle: __game.nav).
let hudNavShown = null;
const exitCache = { at: -1, x: NaN, z: NaN, a: NaN, ok: false };
function exitable() {
  const d = state.d;
  if (!SWIM || role !== "dino" || !(london.swimDepth(d.x, d.z) > 1))
    return false;
  const now = performance.now();
  if (
    now - exitCache.at < 150 ||
    (d.x === exitCache.x && d.z === exitCache.z && d.a === exitCache.a)
  )
    return exitCache.ok;
  exitCache.at = now;
  exitCache.x = d.x;
  exitCache.z = d.z;
  exitCache.a = d.a;
  exitCache.ok = !!london.jumpOut(d, (x, z) => valid(x, z, 2.4, true));
  return exitCache.ok;
}
// DC51 WATER: whether the dinosaur player's action would leap into Burj Lake
// now (on foot, on the promenade facing the water close ahead), cached like
// exitable().
const diveCache = { at: -1, x: NaN, z: NaN, a: NaN, ok: false };
function divable() {
  const d = state.d;
  if (!DUBAI || role !== "dino" || d.roll || (d.jump && !d.jump.done))
    return false;
  if (london.swimDepth(d.x, d.z) > 0) return false;
  const now = performance.now();
  if (
    now - diveCache.at < 150 ||
    (d.x === diveCache.x && d.z === diveCache.z && d.a === diveCache.a)
  )
    return diveCache.ok;
  Object.assign(diveCache, { at: now, x: d.x, z: d.z, a: d.a });
  diveCache.ok = !!london.jumpIn(
    d,
    (x, z) => Math.hypot(x, z) <= PLAY_RADIUS - 2.4,
  );
  return diveCache.ok;
}
// DC31: whether a stomp from where the dinosaur player stands now would
// reach a standing building, by the landing's own test (stompReach), for the
// London HUD. On foot only (not riding, not swimming deep enough to jump
// out). Coarse filter: footprints whose box is within the test's furthest
// reach; cached for 0.1 s and for the same pose and broken count.
const REACH_COARSE = Math.max(HEAD_PRESS + STOMP_RADIUS, MUZZLE_AHEAD + HEAD_HIT);
const reachCache = { at: -1, x: NaN, z: NaN, a: NaN, n: -1, ok: false };
function inReach() {
  const d = state.d;
  if (!RIVER || role !== "dino" || d.roll || london.swimDepth(d.x, d.z) > 1)
    return false;
  const now = performance.now(),
    // DC41 SIM: Paris tower hits also change it.
    n =
      state.broken.length * 64 +
      towerHitsOf(state) * 8 +
      // DC42 SIM: landmark hits too.
      landmarkSections(state) * 4096;
  if (
    n === reachCache.n &&
    (now - reachCache.at < 100 ||
      (d.x === reachCache.x && d.z === reachCache.z && d.a === reachCache.a))
  )
    return reachCache.ok;
  Object.assign(reachCache, { at: now, x: d.x, z: d.z, a: d.a, n });
  let hits = null;
  reachCache.ok = buildings.some((b, i) => {
    if (state.broken.includes(i) || !near(b, d.x, d.z, REACH_COARSE))
      return false;
    hits ??= stompReach(d);
    return hits(b);
  });
  // DC41 SIM: a standing Eiffel foot is in reach too. DC42 SIM: so is a
  // standing landmark. DC46: kiosks and trees are no goal sections.
  if (!reachCache.ok)
    reachCache.ok = fixed.some((b) => {
      if (!b.kioskId || smashedSet.has(b.kioskId)) return false;
      const scores = isLandmark(b)
        ? !landmarkDown(state, b.kioskId)
        : PARIS && isTowerFoot(b) && !towerDown(state);
      if (!scores || !near(b, d.x, d.z, REACH_COARSE)) return false;
      hits ??= stompReach(d);
      return hits(b);
    });
  return reachCache.ok;
}
function showHud() {
  const me = role === "vet" ? state.v[Math.max(0, slot)] : null,
    d = state.d,
    dist = me ? Math.hypot(d.x - me.x, d.z - me.z) : 0,
    goal = state.goal ?? {
      sections: sectionsDown(state),
      broken: levelledOf(state),
      need: GOAL_NEED,
    },
    holdKind = role === "dino" ? "escape" : "maintain";
  const self = role === "dino" ? state.d : state.v[Math.max(0, slot)];
  hudNavShown = null;
  ui.hud({
    // UX30: where this player is and which buildings are down (London).
    // DC31: the dinosaur's spot, this player's role, and whether the action
    // would jump out of the river now (exitable()).
    nav:
      navWorld && self
        ? (hudNavShown = {
            x: self.x,
            z: self.z,
            a: self.a,
            broken: state.broken,
            world: navWorld,
            dino: { x: d.x, z: d.z },
            // DC31: the seat actually played (ui.js reads it for the HUD):
            // dino, vet, fire or santa, also for a room's dealt crews.
            role:
              role === "dino"
                ? "dino"
                : me?.santa
                  ? "santa"
                  : me?.fire
                    ? "fire"
                    : "vet",
            canExit: exitable(),
            // DC31: a stomp here would reach a standing building (inReach()).
            inReach: inReach(),
          })
        : null,
    // LONDON29: the UI's "Jump out" label and swim hint (over 1 m: the
    // action jumps out of the river).
    swimDepth: role === "dino" ? +(state.d.swimDepth ?? 0).toFixed(2) : 0,
    // DC51 WATER: Dubai has no minimap nav, so these ride at the top level.
    canExit: DUBAI ? exitable() : undefined,
    canDive: divable(),
    role,
    time: Math.max(0, Math.ceil(state.time)),
    rage: Math.ceil(shownRage()),
    goal,
    stompReady:
      role === "dino" ? 1 - Math.min(1, (d.cool ?? 0) / STOMP_RECOVER) : null,
    reload:
      me && !me.fire && !me.santa
        ? 1 - Math.min(1, (me.cool ?? 0) / 1.4)
        : null,
    range: me ? { d: +dist.toFixed(1), max: 22, ok: dist <= 22 } : null,
    // PLAYER-16 HUD contract: why this crew's press would not fire right
    // now ("Too far", "Blocked", "Reloading", "Refilling", "Overturned"),
    // "" when it would. Always "" for the dinosaur.
    shotBlock: me ? shotBlocked() : "",
    // FIRE contract: the hose's cooldown and the freeze, in seconds left.
    fire: !!me?.fire,
    waterCool: me?.fire ? +(me.cool ?? 0).toFixed(2) : 0,
    frozen: +frozenLeft(viewClock).toFixed(2),
    // SANTA contract: the snowburst's recharge and the dinosaur's slow.
    santa: !!me?.santa,
    magicCool: me?.santa ? +(me.cool ?? 0).toFixed(2) : 0,
    magicMax: me?.santa ? SANTA_COOL : 0,
    snowed: +snowLeft(viewClock).toFixed(2),
    // DC48 HUD contract: seconds of food protection left (0 when none) and
    // the map key naming the dish (yerevan, paris, london, dubai).
    foodLeft: +foodLeft(viewClock).toFixed(2),
    foodCity: FOOD_CITY,
    hold: state.hold,
    holdKind,
    roll: d.roll ?? null,
    score: state.score ?? 0,
    paused: !!state.paused,
  });
  const hudText =
    Math.max(0, Math.ceil(state.time)) +
    "s  |  RAGE " +
    Math.ceil(shownRage()) +
    "%  |  SECTIONS " +
    (goal.sections ?? sectionsDown(state)) +
    "/" +
    goal.need +
    "  |  LEVELLED " +
    goal.broken +
    (state.hold > 0
      ? (holdKind === "escape" ? "  |  ESCAPE THE AIM " : "  |  KEEP AIM ") +
        state.hold.toFixed(1) +
        "/5"
      : "") +
    (state.paused ? "  |  PAUSED" : "");
  // With ui.js the box holds its bars; the line stays readable for tests
  // (in English, a stable test hook). Without it the fallback box shows the
  // same line in the page's language.
  if (uiModule) hud.dataset.line = hudText;
  else {
    const shown = [
      t("game.hudTime", { time: Math.max(0, Math.ceil(state.time)) }),
      t("game.hudRage", { rage: Math.ceil(shownRage()) }),
      t("game.hudSections", { sections: goal.sections ?? sectionsDown(state), need: goal.need }),
      t("game.hudLevelled", { broken: goal.broken }),
      ...(state.hold > 0
        ? [t(holdKind === "escape" ? "game.hudEscape" : "game.hudKeep", { hold: state.hold.toFixed(1) })]
        : []),
      ...(state.paused ? [t("game.hudPaused")] : []),
    ].join("  |  ");
    if (hud.textContent !== shown) hud.textContent = shown;
  }
}
// Roller ids (network) to their shown "Riding the ..." line.
const RIDE_KEYS = { minibus: "rideMinibus", taxi: "rideTaxi", scooter: "rideScooter" };
// One-off events from the host (see emit()), each acted on once, when this
// peer's clock reaches it: toasts here; effects and sound read the same list.
let seenEvent = 0,
  eventRound = -1,
  lastSuccess = -9,
  lastEdgeToast = -9,
  missHold = -1;
function readEvents() {
  if (state.round !== eventRound) {
    eventRound = state.round;
    seenEvent = 0;
    lastSuccess = lastEdgeToast = -9;
    missHold = -1;
  }
  for (const e of state.events ?? []) {
    if (e.seq <= seenEvent) continue;
    if (e.t > viewClock + 1e-6) break;
    seenEvent = e.seq;
    if (viewClock - e.t > 1) continue;
    if (e.type === "stompHit" || (e.type === "buildingStage" && e.stage === 3))
      lastSuccess = e.t;
    // A held button's repeat miss stays quiet: once per hold, and never
    // over a success still showing. A deliberate press always says so.
    const quietMiss =
      e.type === "stompMiss" &&
      !e.edge &&
      !e.fresh &&
      (e.t - lastSuccess < 1.5 || e.hold === missHold);
    if (e.type === "stompMiss" && !quietMiss && !e.edge) missHold = e.hold;
    eventEffects(e, quietMiss);
    if (e.type === "spray") {
      const mine = role === "vet" && e.v === (Math.max(0, slot));
      if (e.hit && (role === "dino" || mine))
        ui.toast(
          role === "dino" ? t("game.frozenDino") : t("game.frozenHit"),
          role === "dino" ? "miss" : "hit",
        );
      else if (!e.hit && mine) {
        resultChip.textContent = t("game.chipWet");
        missCue.until = performance.now() + MISS_SHOW_MS;
        resultChip.hidden = false;
      }
      continue;
    }
    if (e.type === "sparkle") {
      const mine = role === "vet" && e.v === (Math.max(0, slot));
      // DC48: a burst on the fed dinosaur slows nothing, so no toast.
      if (e.hit !== false) {
        if (role === "dino") ui.toast(t("game.snowDino"), "miss");
        else if (mine) ui.toast(t("game.snowHit"), "hit");
      }
      continue;
    }
    if (e.type === "eyeEscape") {
      ui.toast(t("game.eyeEscape", { pts: e.pts }), "score");
      continue;
    }
    if (e.type === "stompHit" && e.collapsed)
      ui.toast(
        e.collapsed > 1
          ? t("game.buildingsDown", { count: e.collapsed, total: e.total, need: GOAL_NEED })
          : t("game.buildingDown", { total: e.total, need: GOAL_NEED }),
        "score",
      );
    else if (role !== "dino") continue;
    else if (e.type === "edge" || (e.type === "stompMiss" && e.edge)) {
      if (e.t - lastEdgeToast >= 3) {
        lastEdgeToast = e.t;
        ui.toast(t("game.edge"), "info");
      }
    } else if (e.type === "stompMiss") {
      if (!quietMiss) ui.toast(t("game.stompMiss"), "miss");
    } else if (e.type === "stompHit" && e.sections) {
      // Partial damage: which section of the building this was. DC42 TOAST:
      // a landmark (tree, hall) or Eiffel landing has no buildingStage; its
      // own landmarkHit / towerHit of this landing carries the count.
      const same = (type) =>
        state.events.find((q) => q.type === type && q.t === e.t);
      const stage =
        same("buildingStage")?.stage ??
        same("landmarkHit")?.hits ??
        same("towerHit")?.hits ??
        1;
      ui.toast(
        e.sections > 1
          ? t("game.sectionsOff", { count: e.sections, total: e.total, need: GOAL_NEED })
          : t("game.sectionOff", { stage, total: e.total, need: GOAL_NEED }),
        "hit",
      );
    } else if (e.type === "stompHit") ui.toast(t("game.hit"), "hit");
    else if (e.type === "mount")
      ui.toast(
        t(touchControls() ? "game.rideTouch" : "game.rideKeys", {
          ride: RIDE_KEYS[e.k] ? t("game." + RIDE_KEYS[e.k]) : e.k,
        }),
        "info",
      );
  }
}
// The effects and sound of one event, once, on every peer. Cracks 1 and 2
// go through arena.js; the collapse itself runs from the broken list.
function eventEffects(e, quietMiss) {
  const fx = arenaExports.effects;
  switch (e.type) {
    case "stompHit":
      fx?.stompHit?.(e.x, e.z, e.n);
      audio.hit?.(e.n);
      break;
    case "stompMiss":
      if (quietMiss) break;
      fx?.stompMiss?.(e.x, e.z);
      audio.miss?.();
      break;
    case "land":
      fx?.landing?.(e.x, e.z, e.power);
      audio.thud?.(e.power);
      break;
    // DC51 WATER: the leap into Burj Lake (no snow or cracks on the water).
    case "swimSplash":
      audio.thud?.(0.6);
      break;
    case "score":
      fx?.score?.(e.pts, e.x, e.z);
      audio.score?.();
      break;
    // DC38: market kiosks smashed: debris at each, a timber crack.
    case "kioskSmash":
      for (const [x, z] of e.at ?? [[e.x, e.z]]) fx?.stompHit?.(x, z, 1);
      audio.crack?.(2);
      break;
    // DC46 SIM: trees felled (their builders show the fall; no timber pile).
    case "treeSmash":
      fx?.treeSmash?.(e.at ?? [[e.x, e.z]]);
      audio.crack?.(1);
      break;
    // DC41 SIM: a landing at the Eiffel Tower's feet: crack by stage
    // (the fall itself is the kioskSmash of all four feet).
    case "towerHit":
      fx?.stompHit?.(e.x, e.z, 1);
      audio.crack?.(Math.min(3, e.hits ?? 1));
      break;
    // DC42 SIM: a landing on a breakable landmark (the Yerevan tree, the
    // Festival Hall): its builder stages the damage from the replicated
    // hits; here the sound, and effects.js's own cue when it has one.
    case "landmarkHit":
      fx?.landmarkHit?.(e.id, e.hits, e.x, e.z);
      if ((e.hits ?? 1) < SECTION_HITS) audio.crack?.(e.hits ?? 1);
      else audio.collapse?.(LANDMARKS[e.id]?.building ? 1 : 0.7);
      break;
    // DC34: the London Eye broke free (once a round, on every peer).
    case "eyeEscape":
      audio.eyeEscape?.();
      break;
    case "roar":
      // On every peer: the jaw moves even when muted (audio.roar keeps its
      // own cooldown and mute). Never once the round is decided.
      if (!state.reason) {
        audio.roar?.(e.variant ?? 0, 1.5);
        dino.userData.roar?.(e.variant ?? 0);
      }
      break;
    case "spray":
      audio.water?.();
      if (e.hit) audio.freeze?.();
      break;
    // Santa's snowburst: a festive chime from the existing cues.
    case "sparkle":
      audio.score?.();
      if (e.hit !== false) audio.freeze?.();
      break;
    // DC48: the secret food eaten: a crunchy bite, then the secret chime.
    case "food":
      audio.cue?.("crack1", 1.7, 0.55, 0.1);
      audio.cue?.("secret", 1.12, 0.6, 0.3);
      audio.score?.();
      break;
    case "mount":
      audio.mount?.();
      break;
    case "dismount":
      audio.dismount?.();
      break;
    case "buildingStage":
      if (e.stage < 3) {
        arenaExports.crackBuilding?.(e.id, e.stage, e.x, e.z);
        audio.crack?.(e.stage);
      } else audio.collapse?.((buildings[e.id]?.h ?? 18) / 30);
  }
}
let last = performance.now(),
  frame = 0,
  readySent = false;
// FIRE contract: the engine's own drawing (ladder, jet, frost), after poses.
let fireUpdate = null;
try {
  fireUpdate = fireModule?.createFireEngine?.(vans, dino) ?? null;
} catch (error) {
  console.warn("fire-engine.js", error);
}
// SANTA contract: santa.js is fetched once the first frames are up, so it
// costs the cold start nothing; until it arrives the slot is a plain van.
let santaUpdate = null;
setTimeout(() => {
  santaLoader?.()
    .then((m) => {
      santaUpdate = m?.createSanta?.(vans, dino) ?? null;
    })
    .catch((error) => console.warn("santa.js", error));
  hatLoader?.()
    .then((m) => {
      hatUpdate = m?.createSantaHat?.(dino) ?? null;
    })
    .catch((error) => console.warn("santa-hat.js", error));
}, 1500);
// DC52 HAT contract: update(state, nowSeconds) every frame after santa.js.
let hatUpdate = null;
// DC53 SIM: the same contract for the wearables and the presents. The scene
// is the dinosaur's parent (arena.js adds it at load).
const lane53 = (name, make) => {
  try {
    return make() ?? null;
  } catch (error) {
    console.warn(name, error);
    return null;
  }
};
let dressUpdate = lane53("dress-up.js", () => createDressUp(dino)),
  giftsUpdate = lane53("mystery-gifts.js", () =>
    createGifts(dino.parent, dino, arenaExports.groundAt),
  );
function loop(now) {
  const elapsed = (now - last) / 1000,
    dt = Math.min(0.05, elapsed);
  last = now;
  syncKiosks();
  // A guest hears from the host twenty times a second while a round is live.
  if (link && (phase === "play" || phase === "intro")) {
    const silence = now - lastWorld;
    if (silence > LOST_MS) {
      stage("end");
      el("status").textContent = t("game.hostGone");
    } else if (silence > STALL_MS && !stalled) {
      stalled = true;
      el("status").textContent = t("game.hostWait");
    }
  }
  if (
    hosted &&
    phase !== "play" &&
    phase !== "intro" &&
    now - lobbyBeat > 1000
  ) {
    lobbyBeat = now;
    sendLobby();
  }
  // Nothing but the fountain moves in the lobby, so draw it at half rate.
  const idle = phase === "preview" || phase === "waiting";
  if (idle && frame++ % 2) {
    requestAnimationFrame(loop);
    return;
  }
  if (phase === "intro" && !link) {
    state.intro = Math.min(1, Math.max(0, (now - introStarted) / INTRO_MS));
    if (state.intro >= 1) beginChase();
    else if ((networkTime += dt) >= 0.05) {
      networkTime = 0;
      broadcast();
    }
  } else if (phase === "play") {
    if (!link && !state.paused) {
      state.time = Math.max(0, Math.min(90, (roundDeadline - now) / 1000));
      if (state.time === 0) finish("timeout");
      else tick(dt);
    }
    networkTime += dt;
    if (networkTime >= 0.05) {
      networkTime %= 0.05;
      if (link?.open) {
        link.send({
          type: "input",
          seq: ++inputSeq,
          round: state.round,
          ...humanKeys(),
        });
        actLatch = Math.max(0, actLatch - 1);
      } else broadcast();
    }
    followClock(now, Math.min(0.25, Math.max(0, elapsed)));
    showHud();
    showStompState();
    showFireState();
  }
  guestMotion.sample(now);
  if (phase !== "play") followClock(now, Math.min(0.25, Math.max(0, elapsed)));
  const visualDino = guestMotion.pose(state.d, 0);
  // LONDON29: a guest's swim depth follows the drawn body (100 ms behind the
  // snapshot, like its position); the host's is the simulated one.
  if (
    SWIM &&
    link &&
    phase === "play" &&
    !(state.d.jump && !state.d.jump.done)
  )
    state.d.swimDepth = london.swimDepth(visualDino.x, visualDino.z);
  dino.position.set(visualDino.x, 0, visualDino.z);
  // Jump and flinch tilt the body about its own axes, after the heading.
  const live = phase === "play";
  // The last landing or the calming dart can arrive just after the round
  // ends (a guest draws 100 ms behind), so effects run 0.7 s past the end
  // on a clock that keeps going from the end time.
  if (phase !== "end") endedAt = -1;
  else if (endedAt < 0) endedAt = now;
  const endGrace =
    phase === "end" &&
    !!state.reason &&
    state.reason !== "abandoned" &&
    now - endedAt < 700;
  const effectsClock = endGrace
    ? Math.max(viewClock, (state.clock ?? 0) + (now - endedAt) / 1000)
    : viewClock;
  const jumpView = poseJump(
    live && state.d.jump ? viewClock - state.d.jump.t0 : -1,
  );
  const since = viewClock - flinchAt,
    flinch =
      live && since >= 0 && since < 0.6
        ? Math.sin(since * 24) * Math.exp(-7 * since)
        : 0;
  dino.rotation.set(
    jumpView.pitch - 0.05 * Math.abs(flinch),
    visualDino.a,
    0.11 * flinch * flinchSide,
    "YXZ",
  );
  dino.userData.step(visualDino.x, visualDino.z, dt);
  vans.forEach((v, i) => {
    const p = state.v[i];
    v.visible = !!p && !p.absent;
    if (v.visible) {
      const visual = guestMotion.pose(p, i + 1);
      // LONDON29: a chord drawn between snapshots round a bank corner is
      // pushed back onto dry ground (vans and the sleigh with its reindeer).
      if (BOXED) {
        const dry = london.clampBox(visual.x, visual.z, visual.a, bodyOf(p));
        visual.x = dry.x;
        visual.z = dry.z;
      }
      // Paris DC35 CORE: on GARDENS' terraces (0 elsewhere).
      v.position.set(
        visual.x,
        (p.down ? 0.8 : 0) + (arenaExports.groundAt?.(visual.x, visual.z) ?? 0),
        visual.z,
      );
      // The heading already faces the shot during a dart flash (turnVan()).
      v.rotation.set(0, visual.a, p.down ? 1.5 : 0, "YXZ");
    }
  });
  if (fireUpdate)
    try {
      fireUpdate(state, now / 1000);
    } catch (error) {
      console.warn("fire-engine.js", error);
      fireUpdate = null;
    }
  // SANTA contract: the sleigh's own drawing, after the fire engine's.
  if (santaUpdate)
    try {
      santaUpdate(state, now / 1000);
    } catch (error) {
      console.warn("santa.js", error);
      santaUpdate = null;
    }
  if (hatUpdate)
    try {
      hatUpdate(state, now / 1000);
    } catch (error) {
      console.warn("santa-hat.js", error);
      hatUpdate = null;
    }
  // DC53 SIM: festive wearables and mystery presents, alongside the hat.
  if (dressUpdate)
    try {
      dressUpdate(state, now / 1000);
    } catch (error) {
      console.warn("dress-up.js", error);
      dressUpdate = null;
    }
  if (giftsUpdate)
    try {
      giftsUpdate(state, now / 1000);
    } catch (error) {
      console.warn("mystery-gifts.js", error);
      giftsUpdate = null;
    }
  updateDemolition(
    state.broken,
    state.round,
    now / 1000,
    prefersReducedMotion.matches,
    // The landing that broke the buildings: collapses lean away from it.
    state.d.jump?.done ? state.d.jump : undefined,
  );
  if (phase === "intro") audio.update(state.intro, UNDERFOOT);
  const lift = jumpView.lift;
  if (live || endGrace) readEvents();
  react(
    showCombatEffects(live || endGrace, state.d, state.v, {
      clock: effectsClock,
      darts: state.darts,
      lift,
      // G1-G6 events and rollers, for effects and sound (see emit()).
      events: state.events,
      rollers: state.rollers,
      roll: state.d.roll,
      // LONDON29: the wheel's angle (radians), smoothed on a guest.
      eyeAngle: eyeView(now, elapsed),
      // DC34: seconds since the Eye broke free (null before), on this peer's
      // smoothed clock, so it runs smoothly on a guest and stops on pause.
      eyeElapsed:
        state.eyeLaunch == null
          ? null
          : Math.max(0, effectsClock - state.eyeLaunch),
    }),
  );
  const finished =
    phase === "end" && !!state.reason && state.reason !== "abandoned";
  const asleep =
    finished && ["calmed", "surrounded", "timeout"].includes(state.reason);
  // Looping voices: the roller's wheels and the sleeping dinosaur's breath.
  audio.wheel?.(phase === "play" ? (state.d.roll?.v ?? 0) : 0);
  audio.sleep?.(asleep);
  render(
    finished
      ? state.d
      : phase === "play"
        ? role === "dino"
          ? state.d
          : vans[Math.max(0, slot)].position
        : null,
    now / 1000,
    live ? lift : 0,
    phase === "intro" ? state.intro : null,
    phase === "play" || phase === "end",
    asleep ? Math.max(0, (now - endStarted) / 1000) : null,
    UNDERFOOT,
    idle ? undefined : elapsed,
    state.rollers,
    state.d.roll ?? null,
    !!state.paused,
    // CAMERA contract: seconds since the round was decided (any outcome),
    // for the closing pull-back into the bird's-eye orbit; else null.
    finished ? Math.max(0, (now - endStarted) / 1000) : null,
    // DC48 WORLD contract: when the food's shield ends (0: cart untouched)
    // and the simulation clock to compare it with (this peer's smoothed
    // view of state.clock, so a guest's shield fades in step and a pause
    // holds it).
    state.foodUntil ?? 0,
    viewClock,
  );
  // PLAYER-18 LOAD: the loader and the controls wait until arena.js has put
  // a finished frame on screen (textures and dinosaur in), not the first
  // hidden one.
  if (!readySent && (arenaExports.scenePresented?.() ?? true)) {
    readySent = true;
    window.dispatchEvent(new CustomEvent("dc-ready"));
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
// Development handle for testing rounds from the console.
if (import.meta.env.DEV)
  window.__game = {
    get worldSteer() {
      return worldSteer;
    },
    set worldSteer(v) {
      worldSteer = !!v;
      steerYaw = null;
    },
    get state() {
      return state;
    },
    get clock() {
      return viewClock;
    },
    missCue,
    shotBlock: () => shotBlocked(),
    get travel() {
      return travel;
    },
    get marker() {
      return marker;
    },
    groundUnder: (x, y) =>
      groundUnder(document.querySelector("#scene canvas"), x, y),
    keys,
    touchInput,
    poseJump,
    // LONDON29 QA: the Eye angle this peer draws.
    eyeShown: () => eyeShown,
    // Tests: give the round its full time again (slow software renderers).
    refillTime: () => (roundDeadline = performance.now() + 90000),
    setPaused,
    retry,
    PLAY_RADIUS,
    audio,
    valid,
    headDepth,
    get held() {
      return held;
    },
    // DC31 QA: the nav fields the HUD last received.
    get nav() {
      return hudNavShown;
    },
    // DC42 QA: footprints (landmarks by kioskId) and the replicated counts.
    fixed,
    navWorld,
    landmarkHits: (id) => landmarkHitsOf(state, id),
    // DC48 QA: the cart, the shield's seconds left, and the bite test.
    food: FOOD,
    foodLeft: () => foodLeft(viewClock),
    eatFood: () => eatFood(state.d),
    // DC53 QA: festive rewards, presents and the fountain-jet test.
    dc53: () => ({
      sleighDowns: state.sleighDowns ?? 0,
      reindeer: !!state.reindeer,
      shades: !!state.shades,
      lights: !!state.lights,
      giftMask: state.giftMask ?? 0,
      giftPower: state.giftPower ?? "",
      giftLeft: Math.max(0, (state.giftUntil ?? 0) - viewClock),
      gifts: GIFT_LIST,
      diveSwim,
      dash: giftDash(),
    }),
    nearJet: (x, z) => DUBAI && nearJet(x, z),
    sectionsDown: () => sectionsDown(state),
    levelled: () => levelledOf(state),
    stompReach: () => stompReach(state.d),
  };
