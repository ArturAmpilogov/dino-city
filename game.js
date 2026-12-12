import { createMotionBuffer } from "./motion.js";
import { createNavigation } from "./navigation.js";
import { introAudio } from "./sound.js";
import { distance, near } from "./footprint.js";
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
  phase = "preview",
  state,
  hosted = false,
  generation = 0,
  networkTime = 0;
const actor = (x, z, a = 0) => ({ x, z, a, down: 0, cool: 0, flash: 0 });
const propNames = new Map([
  ["minibus", "minibuses"],
  ["taxi", "taxis"],
  ["scooter", "electric scooters"],
]);
function chooseProp(value) {
  state.prop = propNames.has(value) ? value : "minibus";
  el("prop-name").textContent = propNames.get(state.prop);
}
el("prop").onchange = () => chooseProp(el("prop").value);
function reset() {
  state = {
    d: actor(10, 10, -0.95),
    v: [actor(-17, 13), actor(18, -13), actor(-14, -17)],
    broken: [],
    rage: 100,
    time: 90,
    hold: 0,
    result: "",
    reason: "",
  };
  chooseProp(el("prop").value);
}
reset();
const touchInput = { x: 0, z: 0, act: false };
const humanKeys = () => ({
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
  act: keys.has(" ") || touchInput.act,
});
function valid(x, z, r) {
  if (Math.hypot(x, z) > PLAY_RADIUS - r) return false;
  for (let i = 0; i < buildings.length; i++)
    if (!state.broken.includes(i) && near(buildings[i], x, z, r)) return false;
  for (const block of fixed) if (near(block, x, z, r)) return false;
  return true;
}
const navigation = createNavigation(buildings, fixed, valid);
const dinoNavigation = createNavigation(buildings, fixed, valid, 2);
function move(p, dx, dz, speed, r, dt) {
  const len = Math.hypot(dx, dz);
  if (!len) return;
  const vx = (dx / len) * speed * dt,
    vz = (dz / len) * speed * dt;
  p.a = Math.atan2(dx, dz);
  if (valid(p.x + vx, p.z, r)) p.x += vx;
  if (valid(p.x, p.z + vz, r)) p.z += vz;
}
function control(p, input, speed, r, dt) {
  move(
    p,
    input.x * 0.77 + input.z * 0.64,
    -input.x * 0.64 + input.z * 0.77,
    speed * Math.min(1, Math.hypot(input.x, input.z)),
    r,
    dt,
  );
}
function stomp() {
  const d = state.d;
  if (d.cool > 0) return;
  d.cool = 0.85;
  d.flash = STOMP_TIME;
  d.impact = { x: d.x, z: d.z };
  buildings.forEach((b, i) => {
    if (
      !state.broken.includes(i) &&
      distance(b, d.x, d.z) < STOMP_RADIUS
    )
      state.broken.push(i);
  });
  state.v.forEach((v) => {
    if (Math.hypot(v.x - d.x, v.z - d.z) < STOMP_RADIUS) v.down = 6;
  });
}
// A guest that stops sending (locked phone, stalled network) must not keep
// driving and firing on its last input.
const idleInput = { x: 0, z: 0, act: false };
function current(input) {
  if (!input) return input;
  return performance.now() - (input.at ?? 0) < 400 ? input : idleInput;
}
function tick(dt) {
  const d = state.d,
    input = humanKeys();
  for (const p of [d, ...state.v])
    for (const k of ["cool", "down", "flash"]) p[k] = Math.max(0, p[k] - dt);
  if (role === "dino") {
    control(d, input, 8 + state.rage * 0.035, 2, dt);
    if (input.act) stomp();
  } else {
    // Aim for the nearest stretch of wall that can be reached inside the circle.
    let reach = Infinity,
      wallX = 0,
      wallZ = 0;
    buildings.forEach((b, i) => {
      if (state.broken.includes(i)) return;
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
          }
        }
      }
    });
    if (reach < 6.5) stomp();
    else if (reach < Infinity) {
      const pull = (reach - 4) / reach;
      dinoNavigation.sync(state.round, state.broken);
      const step = dinoNavigation.waypoint(
        d,
        { x: d.x + (wallX - d.x) * pull, z: d.z + (wallZ - d.z) * pull },
        dt,
      );
      move(d, step.x - d.x, step.z - d.z, 6.4, 2, dt);
    }
  }
  navigation.sync(state.round, state.broken);
  const angles = [];
  state.v.forEach((v, i) => {
    if (v.down || v.absent) return;
    const dx = d.x - v.x,
      dz = d.z - v.z,
      dist = Math.hypot(dx, dz);
    const cmd = hosted
      ? current(remoteKeys.get(i))
      : role === "vet" && i === 0
        ? input
        : null;
    if (cmd) control(v, cmd, 15, 1.3, dt);
    else if (!hosted && (dist > 22 || !navigation.clearShot(v, d))) {
      const goal = navigation.waypoint(v, d, dt);
      move(v, goal.x - v.x, goal.z - v.z, 7, 1.3, dt);
    } else if (!hosted) {
      const a = Math.atan2(dx, dz),
        dr = dist > 17 ? 1 : dist < 12 ? -1 : 0;
      move(
        v,
        Math.sin(a) * dr + Math.cos(a) * 0.6,
        Math.cos(a) * dr - Math.sin(a) * 0.6,
        7,
        1.3,
        dt,
      );
    }
    const firing = cmd ? cmd.act : !hosted;
    if (
      firing &&
      Math.hypot(d.x - v.x, d.z - v.z) <= 22 &&
      navigation.clearShot(v, d)
    ) {
      angles.push(Math.atan2(dx, dz));
      if (!v.cool) {
        v.cool = cmd ? 1.4 : 3.6;
        v.flash = DART_TIME;
        v.shot = { x: v.x, z: v.z, targetX: d.x, targetZ: d.z };
        state.rage = Math.max(0, state.rage - (cmd ? 6 : 2.8));
      }
    }
  });
  angles.sort((a, b) => a - b);
  const surround =
    angles.length === 3 &&
    angles.every(
      (a, i) =>
        (angles[(i + 1) % 3] - a + Math.PI * 2) % (Math.PI * 2) < Math.PI,
    );
  state.hold = surround ? state.hold + dt : 0;
  if (state.broken.length >= 10) finish("destruction");
  else if (state.v.every((v) => v.absent || v.down > 0)) finish("overturned");
  else if (state.hold >= 5) finish("surrounded");
  else if (state.rage <= 0) finish("calmed");
}
function panel(active) {
  el("lobby").hidden = active;
  el("room").hidden = !active;
}
const outcomes = {
  destruction: ["Dinosaur wins", "Ten buildings destroyed."],
  overturned: ["Dinosaur wins", "Every veterinary van is overturned."],
  surrounded: [
    "Veterinarians win",
    "Three crews held the dinosaur in their sights for five seconds.",
  ],
  calmed: [
    "Veterinarians win",
    "The darts brought the dinosaur’s rage to zero.",
  ],
  timeout: ["Veterinarians win", "The crews held out for 90 seconds."],
  abandoned: ["All crews left", "The room is waiting for a crew."],
};
let endStarted = 0;
function outcomeText() {
  return [state.result + ".", outcomes[state.reason]?.[1]]
    .filter(Boolean)
    .join(" ");
}
function stage(value) {
  guestMotion.clear();
  audio.reset();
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
  el("mode").textContent = {
    preview: "ARENA PREVIEW",
    waiting: "ROOM LOBBY",
    intro: "REPUBLIC SQUARE",
    play: "LIVE ROUND",
    end: state.result ? state.result.toUpperCase() : "ROUND COMPLETE",
  }[value];
  if (
    (value === "play" || value === "intro") &&
    matchMedia("(max-width: 740px)").matches
  )
    el("view").scrollIntoView({ block: "start" });
  clearInput();
  el("action").textContent = role === "dino" ? "Stomp" : "Fire dart";
}
const INTRO_MS = 3200;
let introStarted = 0;
let roundDeadline = 0;
let roundNumber = 0;
function beginChase() {
  roundDeadline = performance.now() + state.time * 1000;
  stage("play");
  el("status").textContent =
    role === "dino"
      ? "Stomp to destroy ten buildings."
      : "Stay in range and fire calming darts.";
  broadcast();
}
el("skip").onclick = () => {
  if (phase === "intro" && !link) beginChase();
};
function start() {
  audio.unlock();
  reset();
  state.round = ++roundNumber;
  for (const i of crews.keys()) remoteKeys.set(i, { x: 0, z: 0, act: false });
  if (hosted) {
    const count = Math.max(...crews.keys()) + 1;
    state.v = state.v.slice(0, count);
    state.v.forEach((v, i) => {
      if (!crews.has(i)) v.absent = true;
    });
  }
  introStarted = performance.now();
  state.intro = 0;
  stage("intro");
  panel(true);
  el("start").hidden = true;
  el("copy").hidden = true;
  el("status").textContent = "The dinosaur has reached Republic Square.";
  broadcast();
}
function finish(reason) {
  state.reason = reason;
  state.result = outcomes[reason][0];
  stage("end");
  el("status").textContent = outcomeText();
  el("start").textContent = "Play again ↗";
  el("start").hidden = !!link;
  broadcast();
}
// Channels are unordered, so every snapshot and input carries a sequence number.
let worldSeq = 0,
  inputSeq = 0;
function broadcast() {
  const message = { type: "world", seq: ++worldSeq, state, phase };
  for (const c of crews.values()) if (c.open) c.send(message);
}
function leave() {
  generation++;
  peer?.destroy();
  link = null;
  peer = null;
  hosted = false;
  crews.clear();
  remoteKeys.clear();
  slot = -1;
  el("start").hidden = el("copy").hidden = true;
  stage("preview");
  panel(false);
  reset();
  history.replaceState(null, "", location.pathname);
}
el("back").onclick = el("exit-round").onclick = leave;
el("play").onclick = () => {
  role = el("role").value;
  start();
};
el("start").onclick = start;
function waiting(msg) {
  panel(true);
  stage("waiting");
  el("status").textContent = msg;
}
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
    ? "Stay in range and fire calming darts."
    : phase === "intro"
      ? "The dinosaur has reached Republic Square."
      : outcomeText();
}
async function openPeer(hostId) {
  const gen = ++generation;
  let refused = false,
    newest = 0;
  waiting(hostId ? "Joining room…" : "Opening room…");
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
      el("status").textContent = "Multiplayer could not load.";
    return;
  }
  peer.on("error", (e) => {
    if (gen === generation)
      el("status").textContent =
        "Connection unavailable (" +
        e.type +
        "). Leave the arena to try again.";
  });
  peer.on("open", (id) => {
    if (gen !== generation) return;
    if (!hostId) {
      const u = new URL(location.href);
      u.searchParams.set("room", id);
      history.replaceState(null, "", u);
      waiting("Invite up to three veterinary crews.");
      el("copy").hidden = false;
      return;
    }
    // Unordered delivery: a lost packet must not hold back newer snapshots.
    link = peer.connect(hostId, { reliable: false });
    link.on("data", (msg) => {
      if (gen !== generation) return;
      if (msg.type === "slot") {
        slot = msg.i;
        chooseProp(msg.prop);
        waiting("Connected. Waiting for the dinosaur.");
      }
      if (msg.type === "full") {
        refused = true;
        el("status").textContent = "Room full or round in progress.";
      }
      if (msg.type === "world" && msg.seq > newest) {
        newest = msg.seq;
        lastWorld = performance.now();
        if (stalled) {
          stalled = false;
          el("status").textContent = guestStatus();
        }
        const priorProp = state.prop;
        state = msg.state;
        if (priorProp !== state.prop) chooseProp(state.prop);
        if (phase !== msg.phase) {
          stage(msg.phase);
          el("status").textContent = guestStatus();
        }
        if (msg.phase === "play") guestMotion.receive(state, performance.now());
      }
    });
    link.on("close", () => {
      if (gen === generation && !refused) {
        stage("end");
        el("status").textContent = "Room closed.";
      }
    });
  });
  peer.on("connection", (c) => {
    c.on("open", () => {
      if (gen !== generation) return;
      const i = [0, 1, 2].find((j) => !crews.has(j));
      if (i === undefined || phase === "play" || phase === "intro" || hostId) {
        c.send({ type: "full" });
        setTimeout(() => c.close(), 250);
        return;
      }
      crews.set(i, c);
      remoteKeys.set(i, { x: 0, z: 0, act: false });
      c.send({ type: "slot", i, prop: state.prop });
      let newestInput = 0;
      el("status").textContent = crews.size + " veterinary crew(s) ready.";
      el("start").hidden = false;
      c.on("data", (m) => {
        if (
          phase === "play" &&
          m?.type === "input" &&
          m.round === state.round &&
          m.seq > newestInput &&
          Number.isFinite(m.x) &&
          Number.isFinite(m.z)
        ) {
          newestInput = m.seq;
          remoteKeys.set(i, {
            x: Math.max(-1, Math.min(1, m.x)),
            z: Math.max(-1, Math.min(1, m.z)),
            act: m.act === true,
            at: performance.now(),
          });
        }
      });
      c.on("close", () => {
        if (gen !== generation) return;
        crews.delete(i);
        remoteKeys.delete(i);
        if (state.v[i]) state.v[i].absent = true;
        if ((phase === "play" || phase === "intro") && !crews.size)
          finish("abandoned");
        if (phase !== "play" && phase !== "intro") {
          el("start").hidden = !crews.size;
          el("status").textContent =
            phase === "end" && state.reason
              ? outcomeText()
              : crews.size + " veterinary crew(s) ready.";
        }
      });
    });
  });
}
el("host").onclick = () => {
  hosted = true;
  role = "dino";
  openPeer();
};
el("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    el("status").textContent = "Invite link copied.";
  } catch {
    el("status").textContent = location.href;
  }
};
for (const type of ["keydown", "keyup"])
  window.addEventListener(type, (e) => {
    if (
      phase !== "play" ||
      (e.target.tagName === "BUTTON" && e.key === "Enter")
    )
      return;
    const k = e.key.toLowerCase();
    if (
      [
        "w",
        "a",
        "s",
        "d",
        "arrowleft",
        "arrowright",
        "arrowup",
        "arrowdown",
        " ",
      ].includes(k)
    ) {
      e.preventDefault();
      if (type === "keydown") keys.add(k);
      else keys.delete(k);
    }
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
    if (owner !== null || phase !== "play" || event.button !== 0) return;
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
  },
  () => {
    thumb.style.transform = "";
    touchInput.x = touchInput.z = 0;
  },
);
const releaseAction = bindControl(
  action,
  () => {
    touchInput.act = true;
    action.classList.add("held");
  },
  () => {
    touchInput.act = false;
    action.classList.remove("held");
  },
);
function clearInput() {
  keys.clear();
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
window.addEventListener("blur", clearInput);
// The simulation stops while the page is hidden, so the clocks stop with it.
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    clearInput();
    hiddenAt = performance.now();
  } else if (hiddenAt) {
    const away = performance.now() - hiddenAt;
    hiddenAt = 0;
    roundDeadline += away;
    introStarted += away;
  }
});
if (room) {
  role = "vet";
  openPeer(room);
}
const prefersReducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const hud = el("hud");
let last = performance.now(),
  frame = 0;
function loop(now) {
  const elapsed = (now - last) / 1000,
    dt = Math.min(0.05, elapsed);
  last = now;
  // A guest hears from the host twenty times a second while a round is live.
  if (link && (phase === "play" || phase === "intro")) {
    const silence = now - lastWorld;
    if (silence > LOST_MS) {
      stage("end");
      el("status").textContent = "The host did not come back.";
    } else if (silence > STALL_MS && !stalled) {
      stalled = true;
      el("status").textContent = "Waiting for the host…";
    }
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
    if (!link) {
      state.time = Math.max(0, Math.min(90, (roundDeadline - now) / 1000));
      if (state.time === 0) finish("timeout");
      else tick(dt);
    }
    networkTime += dt;
    if (networkTime >= 0.05) {
      networkTime %= 0.05;
      if (link?.open)
        link.send({
          type: "input",
          seq: ++inputSeq,
          round: state.round,
          ...humanKeys(),
        });
      else broadcast();
    }
    const hudText =
      Math.max(0, Math.ceil(state.time)) +
      "s  |  RAGE " +
      Math.ceil(state.rage) +
      "%  |  BUILDINGS " +
      state.broken.length +
      "/10" +
      (state.hold > 0 ? "  |  HOLD " + state.hold.toFixed(1) + "/5" : "");
    if (hud.textContent !== hudText) hud.textContent = hudText;
  }
  guestMotion.sample(now);
  const visualDino = guestMotion.pose(state.d, 0);
  dino.position.set(visualDino.x, 0, visualDino.z);
  dino.rotation.y = visualDino.a;
  dino.userData.step(visualDino.x, visualDino.z, dt);
  vans.forEach((v, i) => {
    const p = state.v[i];
    v.visible = !!p && !p.absent;
    if (v.visible) {
      const visual = guestMotion.pose(p, i + 1);
      v.position.set(visual.x, p.down ? 0.8 : 0, visual.z);
      v.rotation.set(0, visual.a, p.down ? 1.5 : 0, "YXZ");
      if (p.flash && p.shot)
        v.rotation.y = Math.atan2(
          p.shot.targetX - p.shot.x,
          p.shot.targetZ - p.shot.z,
        );
    }
  });
  updateDemolition(
    state.broken,
    state.round,
    now / 1000,
    prefersReducedMotion.matches,
  );
  if (phase === "intro") audio.update(state.intro, state.prop);
  showCombatEffects(phase === "play", state.d, state.v);
  const finished =
    phase === "end" && !!state.reason && state.reason !== "abandoned";
  const asleep =
    finished && ["calmed", "surrounded", "timeout"].includes(state.reason);
  render(
    finished
      ? state.d
      : phase === "play"
        ? role === "dino"
          ? state.d
          : vans[Math.max(0, slot)].position
        : null,
    now / 1000,
    state.d.flash > 0,
    phase === "intro" ? state.intro : null,
    phase === "play" || phase === "end",
    asleep ? Math.max(0, (now - endStarted) / 1000) : null,
    state.prop,
    idle ? undefined : elapsed,
  );
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
