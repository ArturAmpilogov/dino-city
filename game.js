import { buildings, corners, dino, vans, render } from "./arena.js";

const el = (id) => document.getElementById(id),
  keys = new Set(),
  crews = new Map(),
  remoteKeys = new Map();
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
function reset() {
  state = {
    d: actor(10, 10, 0.8),
    v: [actor(-17, 13), actor(18, -13), actor(-14, -17)],
    broken: [],
    rage: 100,
    time: 90,
    hold: 0,
    result: "",
  };
}
reset();
const humanKeys = () => ({
  x:
    Number(keys.has("d") || keys.has("arrowright")) -
    Number(keys.has("a") || keys.has("arrowleft")),
  z:
    Number(keys.has("s") || keys.has("arrowdown")) -
    Number(keys.has("w") || keys.has("arrowup")),
  act: keys.has(" "),
});
const legal = (x, z, r) =>
  corners.every(([u, v], i) => {
    const [a, b] = corners[(i + 1) % 8],
      dx = a - u,
      dz = b - v;
    return (dx * (z - v) - dz * (x - u)) / Math.hypot(dx, dz) <= -r;
  });
function distanceToBuilding(x, z, b) {
  const dx = x - b.x,
    dz = z - b.z,
    cs = Math.cos(b.angle),
    sn = Math.sin(b.angle);
  return Math.hypot(
    Math.max(0, Math.abs(dx * cs - dz * sn) - b.w / 2),
    Math.max(0, Math.abs(dx * sn + dz * cs) - b.d / 2),
  );
}
function valid(x, z, r) {
  return (
    legal(x, z, r) &&
    buildings.every(
      (b, i) => state.broken.includes(i) || distanceToBuilding(x, z, b) >= r,
    ) &&
    Math.hypot(x, z) > 10 + r
  );
}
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
    speed,
    r,
    dt,
  );
}
function stomp() {
  const d = state.d;
  if (d.cool > 0) return;
  d.cool = 0.85;
  d.flash = 0.32;
  buildings.forEach((b, i) => {
    if (!state.broken.includes(i) && distanceToBuilding(d.x, d.z, b) < 8.5)
      state.broken.push(i);
  });
  state.v.forEach((v) => {
    if (Math.hypot(v.x - d.x, v.z - d.z) < 8) v.down = 6;
  });
}
function tick(dt) {
  const d = state.d,
    input = humanKeys();
  state.time -= dt;
  for (const p of [d, ...state.v])
    for (const k of ["cool", "down", "flash"]) p[k] = Math.max(0, p[k] - dt);
  if (role === "dino") {
    control(d, input, 8 + state.rage * 0.035, 2, dt);
    if (input.act) stomp();
  } else {
    const target = buildings
      .filter((_, i) => !state.broken.includes(i))
      .sort(
        (a, b) =>
          Math.hypot(d.x - a.x, d.z - a.z) - Math.hypot(d.x - b.x, d.z - b.z),
      )[0];
    if (target) {
      move(d, target.x - d.x, target.z - d.z, 6.4, 2, dt);
      if (distanceToBuilding(d.x, d.z, target) < 8) stomp();
    }
  }
  const angles = [];
  state.v.forEach((v, i) => {
    if (v.down || v.absent) return;
    const dx = d.x - v.x,
      dz = d.z - v.z,
      dist = Math.hypot(dx, dz);
    const cmd = hosted
      ? remoteKeys.get(i)
      : role === "vet" && i === 0
        ? input
        : null;
    if (cmd) control(v, cmd, 15, 1.3, dt);
    else if (!hosted) {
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
    if (firing && dist <= 22) {
      angles.push(Math.atan2(dx, dz));
      if (!v.cool) {
        v.cool = cmd ? 1.4 : 3.6;
        v.flash = 0.27;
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
  if (state.broken.length >= 10 || state.v.every((v) => v.absent || v.down > 0))
    finish("Dinosaur wins");
  else if (state.rage <= 0 || state.hold >= 5 || state.time <= 0)
    finish("Veterinarians win");
}
function panel(active) {
  el("lobby").hidden = active;
  el("room").hidden = !active;
}
function stage(value) {
  phase = value;
  document.body.classList.toggle("playing", value === "play");
  el("touch").hidden = value !== "play";
  el("hud").hidden = value !== "play";
  el("mode").textContent = {
    preview: "ARENA PREVIEW",
    waiting: "ROOM LOBBY",
    play: "LIVE ROUND",
    end: "ROUND COMPLETE",
  }[value];
  keys.clear();
}
function start() {
  reset();
  if (hosted) {
    const count = Math.max(...crews.keys()) + 1;
    state.v = state.v.slice(0, count);
    state.v.forEach((v, i) => {
      if (!crews.has(i)) v.absent = true;
    });
  }
  stage("play");
  panel(true);
  el("start").hidden = true;
  el("copy").hidden = true;
  el("status").textContent =
    role === "dino"
      ? "Stomp to destroy ten buildings."
      : "Stay in range and fire calming darts.";
  broadcast();
}
function finish(result) {
  state.result = result;
  stage("end");
  el("status").textContent = result + ".";
  el("start").textContent = "Play again ↗";
  el("start").hidden = !!link;
  broadcast();
}
function broadcast() {
  for (const c of crews.values())
    if (c.open) c.send({ type: "world", state, phase });
}
function leave() {
  generation++;
  peer?.destroy();
  link = null;
  peer = null;
  hosted = false;
  crews.clear();
  remoteKeys.clear();
  el("start").hidden = el("copy").hidden = true;
  stage("preview");
  panel(false);
  reset();
  history.replaceState(null, "", location.pathname);
}
el("back").onclick = leave;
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
async function openPeer(hostId) {
  const gen = ++generation;
  waiting(hostId ? "Joining room…" : "Opening room…");
  try {
    const { default: Peer } = await import("peerjs");
    if (gen !== generation) return;
    peer = new Peer();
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
    link = peer.connect(hostId, { reliable: true });
    link.on("data", (msg) => {
      if (gen !== generation) return;
      if (msg.type === "slot") {
        slot = msg.i;
        waiting("Connected. Waiting for the dinosaur.");
      }
      if (msg.type === "full") {
        el("status").textContent = "Room full or round in progress.";
      }
      if (msg.type === "world") {
        state = msg.state;
        if (phase !== msg.phase) {
          stage(msg.phase);
          el("status").textContent =
            phase === "play"
              ? "Stay in range and fire calming darts."
              : state.result + ".";
        }
      }
    });
    link.on("close", () => {
      if (gen === generation) {
        stage("end");
        el("status").textContent = "Room closed.";
      }
    });
  });
  peer.on("connection", (c) => {
    c.on("open", () => {
      if (gen !== generation) return;
      const i = [0, 1, 2].find((j) => !crews.has(j));
      if (i === undefined || phase === "play" || hostId) {
        c.send({ type: "full" });
        setTimeout(() => c.close(), 250);
        return;
      }
      crews.set(i, c);
      remoteKeys.set(i, { x: 0, z: 0, act: false });
      c.send({ type: "slot", i });
      el("status").textContent = crews.size + " veterinary crew(s) ready.";
      el("start").hidden = false;
      c.on("data", (m) => {
        if (m?.type === "input" && Number.isFinite(m.x) && Number.isFinite(m.z))
          remoteKeys.set(i, {
            x: Math.sign(m.x),
            z: Math.sign(m.z),
            act: m.act === true,
          });
      });
      c.on("close", () => {
        if (gen !== generation) return;
        crews.delete(i);
        remoteKeys.delete(i);
        if (state.v[i]) state.v[i].absent = true;
        if (phase === "play" && !crews.size) finish("All crews left");
        if (phase !== "play") {
          el("start").hidden = !crews.size;
          el("status").textContent = crews.size + " veterinary crew(s) ready.";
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
const room = new URLSearchParams(location.search).get("room");
if (room) {
  role = "vet";
  openPeer(room);
}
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
window.addEventListener("blur", () => keys.clear());
document.querySelectorAll("[data-key]").forEach((b) => {
  b.onpointerdown = (e) => {
    b.setPointerCapture(e.pointerId);
    keys.add(b.dataset.key);
  };
  b.onlostpointercapture = () => keys.delete(b.dataset.key);
});
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (phase === "play") {
    if (!link) tick(dt);
    networkTime += dt;
    if (networkTime >= 0.05) {
      networkTime = 0;
      if (link?.open) link.send({ type: "input", ...humanKeys() });
      else broadcast();
    }
    el("hud").textContent =
      Math.max(0, Math.ceil(state.time)) +
      "s  |  RAGE " +
      Math.ceil(state.rage) +
      "%  |  BUILDINGS " +
      state.broken.length +
      "/10" +
      (state.hold > 0 ? "  |  HOLD " + state.hold.toFixed(1) + "/5" : "");
  }
  dino.position.set(state.d.x, 0, state.d.z);
  dino.rotation.y = state.d.a;
  vans.forEach((v, i) => {
    const p = state.v[i];
    v.visible = !!p && !p.absent;
    if (v.visible) {
      v.position.set(p.x, p.down ? 0.8 : 0, p.z);
      v.rotation.set(0, p.a, p.down ? 1.5 : 0, "YXZ");
      if (p.flash) v.rotation.y = Math.atan2(state.d.x - p.x, state.d.z - p.z);
    }
  });
  buildings.forEach(
    (b, i) => (b.p.scale.y = state.broken.includes(i) ? 0.09 : 1),
  );
  render(
    phase === "play"
      ? role === "dino"
        ? state.d
        : state.v[Math.max(0, slot)]
      : null,
    now / 1000,
    state.d.flash > 0,
  );
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
