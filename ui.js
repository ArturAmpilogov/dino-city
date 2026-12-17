// The play screen's DOM: full-window play, fullscreen, keycaps, the HUD with
// its meters, toasts and the pause overlay. game.js calls these; this module
// never reads game state and draws nothing in three.js.

import { map, t } from "./i18n.js";
import { JUMP_COOLDOWN } from "./motion.js";
import "./london-hud.css";

// PLAYER-21 HUD: every player-facing string comes from locales/<lang>/hud.json
// (the action button names from game.json, shared with game.js and the
// world); the language is fixed for the page's life.
const h = (key, params) => t("hud." + key, params);
// Text going into markup is escaped (locale strings and parameters alike).
const esc = (v) =>
  String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const el = (id) => document.getElementById(id);
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const handlers = {};
// Phase-keyed CSS (lobby view hint, reset button) is right before the
// first 'dc-phase' event too.
document.body.dataset.phase ??= "preview";
let playing = false,
  lastRole = "dino",
  lastRiding = false,
  lastStuck = false,
  lastSwim = false;
// LONDON29 / DC35: the maps with a river to swim (the Thames, the Seine).
const RIVER_MAP = map === "london" || map === "paris";
// DC51 WATER: the maps where the dinosaur swims (Dubai: Burj Lake too). The
// river minimap stays London and Paris only.
const SWIM_MAP = RIVER_MAP || map === "dubai";

// What Space does: on foot, and (dino only) while riding a roller.
const ACTION = {
    dino: t("game.actionStomp"),
    vet: t("game.actionDart"),
    fire: t("game.actionSpray"),
    santa: t("game.actionSnowburst"),
  },
  RIDING = { dino: t("game.actionDismount") };
// LONDON29: in deep water the dinosaur's action jumps out onto a bank.
const actionFor = (role, riding, swim = lastSwim) =>
  role === "dino" && swim && !riding
    ? lastStuck
      ? h("keys.swimNearer")
      : t("hud.action.jumpOut")
    : ((riding ? RIDING[role] : null) ?? ACTION[role] ?? ACTION.dino);
// The dart's reach in metres, for the range meter when only a distance comes.
const DART_RANGE = 22;
const HOLD_WIN = 5;
// QA-56 C: game.js's STOMP_RECOVER (seconds from one stomp, jump out or
// jump in to the next), so stompReady's share becomes seconds left.
const STOMP_RECOVER = JUMP_COOLDOWN + 0.5;

// ---- Fullscreen (PLAYER-28). Native fullscreen where the browser grants it
// (desktop, Android, iPad), prefixed or not. Where it is missing, refused or
// silently does nothing (iPhone Safari), an immersive mode instead: the view
// edge to edge, the UI cut to the essentials (fullscreen.css), a clear Exit
// button and a one-time hint on hiding Safari's toolbar. Either way the body
// carries .immersive while it is on; .immersive-fallback marks the CSS mode.
const fullButton = el("fullscreen");
const root = document.documentElement;
const realFull = () =>
  document.fullscreenElement ?? document.webkitFullscreenElement ?? null;
const requestNative = root.requestFullscreen ?? root.webkitRequestFullscreen;
const exitNative = document.exitFullscreen ?? document.webkitExitFullscreen;
const fallbackOn = () =>
  document.body.classList.contains("immersive-fallback");
function isFull() {
  return !!realFull() || fallbackOn();
}
const ENTER_PATH = "M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4",
  EXIT_PATH = "M6 2v4H2M14 6h-4V2M10 14v-4h4M2 10h4v4";
function showFull() {
  const on = isFull();
  document.body.classList.toggle("immersive", on);
  if (!fullButton) return;
  fullButton.setAttribute("aria-pressed", String(on));
  fullButton.setAttribute("aria-label", h(on ? "full.exit" : "full.enter"));
  fullButton.title = h(on ? "full.exitTitle" : "full.enterTitle");
  fullButton.querySelector("path")?.setAttribute("d", on ? EXIT_PATH : ENTER_PATH);
  let label = fullButton.querySelector(".full-label");
  if (!label) {
    label = document.createElement("span");
    label.className = "full-label";
    label.setAttribute("aria-hidden", "true");
    fullButton.append(label);
  }
  label.textContent = h("full.exitShort");
}
// Safari on iPhone and iPad, outside a Home Screen app: its toolbar can only
// be hidden by the player, so say how, once per page.
const safariBar =
  /AppleWebKit/.test(navigator.userAgent) &&
  /iP(hone|ad|od)|Macintosh/.test(navigator.userAgent) &&
  navigator.maxTouchPoints > 0 &&
  !/CriOS|FxiOS|EdgiOS/.test(navigator.userAgent) &&
  !matchMedia("(display-mode: standalone)").matches &&
  !navigator.standalone;
let hintShown = false,
  hintTimer = 0;
function fullHint(on) {
  let hint = el("full-hint");
  if (!on) {
    if (hint) hint.hidden = true;
    clearTimeout(hintTimer);
    return;
  }
  if (hintShown || !safariBar) return;
  hintShown = true;
  if (!hint) {
    hint = document.createElement("button");
    hint.id = "full-hint";
    hint.type = "button";
    hint.onclick = () => fullHint(false);
    el("view")?.append(hint);
  }
  hint.textContent = h("full.safariHint");
  placeHint(hint);
  hint.title = h("full.hintClose");
  hint.setAttribute("aria-label", `${h("full.safariHint")} ${h("full.hintClose")}`);
  hint.hidden = false;
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => fullHint(false), 4500);
}
// The hint never covers a control: at the bottom between the thumbstick and
// the action button when there is room (landscape), else just above the
// higher of the two (portrait). Measured from the real controls, so the
// HUD lane's sizes and safe-area insets are respected; placed again on
// rotation while it shows.
function placeHint(hint = el("full-hint")) {
  const view = el("view")?.getBoundingClientRect(),
    stick = el("stick")?.getBoundingClientRect(),
    act = el("action")?.getBoundingClientRect();
  if (!hint || hint.hidden || !view) return;
  const style = hint.style;
  style.left = style.right = style.top = style.bottom = style.maxWidth = "";
  if (!stick?.width || !act?.width) return;
  const gap = 10,
    lo = stick.right - view.left + gap,
    hi = act.left - view.left - gap,
    bottom = view.bottom - Math.max(stick.bottom, act.bottom);
  if (hi - lo >= 220) {
    style.left = `${lo}px`;
    style.right = `${view.width - hi}px`;
    style.bottom = `${Math.max(0, bottom)}px`;
  } else {
    style.left = "max(12px, env(safe-area-inset-left))";
    style.right = "max(12px, env(safe-area-inset-right))";
    // Above the controls and the sound buttons stacked over the stick.
    let top = Math.min(stick.top, act.top);
    for (const b of el("audio-buttons")?.querySelectorAll("button") ?? []) {
      const r = b.getBoundingClientRect();
      if (r.width && r.height && getComputedStyle(b).display !== "none")
        top = Math.min(top, r.top);
    }
    style.bottom = `${view.bottom - top + gap}px`;
  }
}
addEventListener("resize", () => placeHint());
function setFallback(on) {
  document.body.classList.toggle("immersive-fallback", on);
  if (on) scrollTo(0, 0);
  fullHint(on);
  showFull();
}
// Native fullscreen, judged by the result: true only when the page really is
// fullscreen shortly after (a refusal, a missing gesture or an iPhone that
// resolves and does nothing all answer false).
async function tryNative() {
  if (!requestNative) return false;
  try {
    await Promise.race([
      Promise.resolve(requestNative.call(root)),
      new Promise((r) => setTimeout(r, 700)),
    ]);
  } catch {
    return false;
  }
  for (let k = 0; k < 6 && !realFull(); k++)
    await new Promise((r) => setTimeout(r, 50));
  return !!realFull();
}
let toggling = false;
async function toggleFull() {
  if (toggling) return;
  toggling = true;
  try {
    // game.js hears of it first (its blur guard), and does no toggling.
    await handlers.onFullscreen?.();
    if (isFull()) {
      if (fallbackOn()) setFallback(false);
      if (realFull())
        try {
          await exitNative?.call(document);
        } catch {}
    } else if (!(await tryNative())) setFallback(true);
  } finally {
    toggling = false;
    showFull();
  }
}
if (fullButton) fullButton.onclick = toggleFull;
for (const type of ["fullscreenchange", "webkitfullscreenchange"])
  document.addEventListener(type, () => {
    // Native fullscreen took over (or ended): the CSS mode is not needed.
    if (realFull() && fallbackOn()) setFallback(false);
    showFull();
  });
showFull();

// ---- Keycaps: shown for the first seconds of play and in the pause panel.
const keys = el("keys");
let keysTimer = 0;
// The move, act and pause cues, and the camera lines, apart (UX57-6: the
// pause panel shows the cues first and folds the camera help away).
function keycapParts(role, riding) {
  const cap = (k, wide) => `<kbd${wide ? ' class="wide"' : ""}>${k}</kbd>`;
  return {
    cues:
      `<span class="move">${esc(h("keys.clickOr"))} ${cap("W")}${cap("A")}${cap("S")}${cap("D")}<i class="arrows">/${cap("↑")}${cap("←")}${cap("↓")}${cap("→")}</i> ${esc(h("keys.move"))}</span>` +
      `<span class="act">${cap("Space", true)} ${esc(actionFor(role, riding))}</span>` +
      // A shared round never pauses: no Esc keycap in a room.
      (inRoom() ? "" : `<span class="esc">${cap("Esc", true)} ${esc(h("keys.pause"))}</span>`),
    // Camera (arena.js): left drag orbits, right or Shift drag pans, the
    // wheel or a pinch zooms, R or a double click resets; on a touch screen
    // a swipe orbits, a pinch zooms and a double tap resets.
    camera:
      `<span class="mouse">${esc(h("keys.drag"))} · ${esc(h("keys.rightDrag"))} · <span class="nw">${esc(h("keys.scroll"))}</span> · <span class="nw">${cap("R")} ${esc(h("keys.reset"))}</span></span>` +
      `<span class="pad">${esc(h("keys.trackpad"))}</span>` +
      `<span class="touch">${esc(h("keys.touch"))}</span>`,
  };
}
// Rewrites the keycap text (shown or not) and the pause guide in place.
function writeKeys() {
  const parts = keycapParts(lastRole, lastRiding),
    html = parts.cues + parts.camera;
  if (keys && keys.innerHTML !== html) keys.innerHTML = html;
  // UX57-6: the pause guide leads with one short goal and the controls
  // (touch line on a phone, keycaps with a keyboard), right under Resume,
  // Retry and Exit; the full goal, the surround rule and the camera lines
  // sit in its "How to play" disclosure.
  const r = ROLES[lastRole] ?? ROLES.dino,
    help = el("pause-keys"),
    guide =
      `<span class="goal"><b>${esc(r.name)}:</b> ${esc(r.short)}</span>` +
      `<span class="touch-ctl">${esc(r.touch)}</span>` +
      parts.cues;
  if (help && help.innerHTML !== guide) help.innerHTML = guide;
  const rules = el("pause-rules"),
    more =
      `<span class="goal-full">${esc(r.goal)}</span>` +
      `<span class="rule">${esc(SURROUND_RULE[r.team])}</span>` +
      parts.camera;
  if (rules && rules.innerHTML !== more) rules.innerHTML = more;
}
// roll: the dinosaur's roller ({ k, v }) or null; left out, the last one
// hud() saw stands.
export function showKeys(role, roll) {
  const next = ACTION[role] ? playerRole(role) : lastRole;
  // DC31: a fire crew or Santa may be named by its team ("vet"): keep the
  // crew the HUD already knows.
  lastRole = next === "vet" && (lastHud?.role === "fire" || lastHud?.role === "santa") ? lastHud.role : next;
  if (roll !== undefined) lastRiding = !!roll?.k;
  writeKeys();
  // The round's first keycaps (not a pause) come with the mission banner.
  if (overlay?.hidden && playing && !missionShown) showMission(lastRole);
  if (keys) {
    // The pause panel carries its own copy; the bar stays out of its way.
    keys.hidden = !overlay?.hidden;
    keys.classList.remove("fade");
    clearTimeout(keysTimer);
    keysTimer = setTimeout(() => {
      if (reduced.matches) keys.hidden = true;
      else keys.classList.add("fade");
    }, 6000);
  }
}

// ---- Full-window play.
export function setPlaying(on) {
  playing = !!on;
  if (!playing) missionShown = false;
  document.body.classList.toggle("full", playing);
  if (!playing) {
    showActionFrozen(0);
    showActionSwim(false);
    lastSwim = false;
    document.body.classList.remove("surrounded");
    if (keys) keys.hidden = true;
    pauseOverlay(false);
  }
}

// ---- HUD. Built once; each call only touches what changed, so calling it
// every frame is cheap. The rows keep their size whatever shows, so the
// camera framing under the HUD never jumps.
const hudBox = el("hud");
const cells = {};
function meter(name, label) {
  return `<div class="m" data-m="${name}"><b>${esc(h("meter." + label))}</b><i><u></u></i><em></em></div>`;
}
// UX57-5: a label with a long form where the row has room and a short one
// where it does not; screen readers always get the long one.
function meter2(name, long, short, bar = true) {
  return (
    `<div class="m" data-m="${name}"><b><span class="lbl-long">${esc(h("meter." + long))}</span>` +
    `<span class="lbl-short" aria-hidden="true">${esc(h("meter." + short))}</span></b>` +
    (bar ? "<i><u></u></i>" : "") +
    `<em></em></div>`
  );
}
function buildHud() {
  hudBox.classList.add("rich");
  // UX57-5: the countdown and the goal first, so they read first on a phone
  // (two a row); then rage and the role's meters. Rescuers down is a
  // temporary count (a stomped vehicle recovers in 6 s), shown last, with
  // no progress bar, and only while one is down.
  hudBox.innerHTML =
    `<div class="m t"><b>${esc(h("meter.time"))}</b><em data-v="time"></em></div>` +
    meter2("broken", "goalLong", "sections") +
    meter("rage", "rage") +
    `<div class="role-dino">${meter("stomp", "stomp")}<div class="m roll"><em data-v="roll"></em><span class="kb">${esc(h("meter.spaceDismount"))}</span></div></div>` +
    `<div class="role-vet">${meter("range", "range")}${meter("reload", "dart")}</div>` +
    `<div class="role-fire">${meter("hose", "range")}${meter("water", "water")}</div>` +
    `<div class="role-santa">${meter("reach", "range")}${meter("magic", "magic")}</div>` +
    meter2("vans", "downLong", "downShort", false) +
    `<div class="hold" data-v="hold" aria-live="polite"></div>`;
  for (const node of hudBox.querySelectorAll("[data-m]"))
    cells[node.dataset.m] = {
      bar: node.querySelector("u"),
      text: node.querySelector("em"),
      node,
      w: -1,
      s: null,
    };
  for (const node of hudBox.querySelectorAll("[data-v]"))
    cells[node.dataset.v] = { text: node, s: null };
}
function setText(cell, s) {
  if (cell && cell.s !== s) cell.text.textContent = cell.s = s;
}
function setBar(cell, f, s, state = "") {
  if (!cell) return;
  const w = Math.round(Math.min(1, Math.max(0, f)) * 100);
  if (cell.bar && cell.w !== w) cell.bar.style.width = (cell.w = w) + "%";
  setText(cell, s);
  if (cell.state !== state) cell.node.dataset.state = cell.state = state;
}
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const ROLLER = { minibus: h("roller.minibus"), taxi: h("roller.taxi"), scooter: h("roller.scooter") };
const secs = (n) => h("value.secondsShort", { n });
// DC48: the shield's length (food-spots.js FOOD_SECONDS) and each city's dish.
const FOOD_MAX = 10;
const DISH = {
  yerevan: () => h("food.yerevan"),
  paris: () => h("food.paris"),
  london: () => h("food.london"),
  dubai: () => h("food.dubai"),
};
export function hud({
  role,
  time,
  rage,
  goal,
  stompReady,
  reload,
  range,
  hold,
  holdKind,
  roll,
  fire,
  waterCool,
  frozen,
  shotBlock,
  santa,
  magicCool,
  magicMax,
  snowed,
  swimDepth,
  canExit,
  canDive,
  nav,
  foodLeft,
  foodCity,
} = {}) {
  if (!hudBox) return;
  if (nav) riverMap(nav);
  // Rebuilt if this module has not built it, or something replaced it.
  if (!cells.hold?.text.isConnected) buildHud();
  // DC31: game.js may name the player's role outright (nav.role).
  if (ACTION[nav?.role]) role = nav.role;
  role = ACTION[role] ? (santa ? "santa" : fire ? "fire" : role) : lastRole;
  // The keycaps and pause guide follow the role the HUD shows (a fire crew
  // or Santa is "vet" to showKeys(); without this their Space said Dart).
  if (role !== lastRole) {
    lastRole = role;
    writeKeys();
  }
  lastHud = { role, time, rage, goal, at: performance.now() };
  if (hudBox.dataset.role !== role) hudBox.dataset.role = role;
  setText(
    cells.time,
    num(time) === null ? "--" : secs(Math.max(0, Math.ceil(time))),
  );
  const r = num(rage) ?? 0;
  setBar(cells.rage, r / 100, h("value.percent", { n: Math.ceil(r) }), r < 25 ? "low" : "");
  // PLAYER-17: the dinosaur's goal is building sections (3 per building);
  // whole buildings levelled are counted apart and never from partial hits.
  const need = num(goal?.need) ?? 30,
    sections = num(goal?.sections) ?? 0,
    broken = num(goal?.broken) ?? 0,
    vansNeed = num(goal?.vansNeed) ?? 0,
    vansDown = num(goal?.vansDown) ?? 0;
  setBar(
    cells.broken,
    need ? sections / need : 0,
    `${sections}/${need}` + (broken ? ` · ${h("value.down", { count: broken })}` : ""),
  );
  // UX57-5: rescuers knocked down right now (each gets up after 6 s; all of
  // them down at once is a dinosaur win). Hidden while none is down; the
  // cell keeps its place so the HUD never changes size.
  setBar(
    cells.vans,
    vansNeed ? vansDown / vansNeed : 0,
    vansNeed ? `${vansDown}/${vansNeed}` : "–",
    vansDown > 0 ? "down" : "idle",
  );
  // Riding, Space only dismounts: the stomp meter goes, the speed line
  // takes the row, and the keycaps and pause guide say Dismount.
  const riding = role === "dino" && !!roll?.k;
  if (hudBox.dataset.roll !== String(riding)) hudBox.dataset.roll = riding;
  if (riding !== lastRiding) {
    lastRiding = riding;
    writeKeys();
  }
  // Water froze the dinosaur: game.js ignores Stomp until it thaws (a
  // held button stomps the moment it does). Riding, Dismount still works.
  const ice = num(frozen) ?? 0,
    iced = ice > 0 && ice < 30,
    stompIced = role === "dino" && iced && !riding;
  // LONDON29 swimming: past the bank's ramp (deeper than 1 m, game.js's
  // jump-out depth) the action leaps out of the water. game.js keeps the
  // button's own text and name; the label shows from data-swim (style.css)
  // and a description says what the press does. swimDepth comes with the
  // HUD frame, or from body[data-swim] if a lane sets that instead.
  const depth = num(swimDepth) ?? num(Number(document.body.dataset.swim)) ?? 0,
    swimming = SWIM_MAP && role === "dino" && !riding && depth > 1;
  // DC31: nav.canExit false means no bank is within a jump: the button,
  // the meter, the hint line and the keycap say to swim closer instead of
  // promising a jump out. DC51 WATER: Dubai (no minimap) sends canExit and
  // canDive at the frame's top level.
  const stuck = swimming && (nav?.canExit ?? canExit) === false,
    diving = map === "dubai" && role === "dino" && !riding && !swimming && !stompIced && canDive === true;
  // QA-56 C: game.js ignores the press while the last stomp, dive or jump
  // out recovers (stompReady < 1), so a water action still recharging says
  // so, in whole seconds, until a press can work. Too far from a bank keeps
  // Swim closer (no press works there anyway).
  const ready = num(stompReady) ?? 1,
    recharge =
      role === "dino" && ((swimming && !stuck && !stompIced) || diving) && ready < 1
        ? Math.max(1, Math.ceil((1 - ready) * STOMP_RECOVER - 1e-6))
        : 0;
  // DC40: frozen in deep water, the button's title and description give the
  // neutral timer (the press would jump out, not stomp, once it thaws).
  showActionFrozen(stompIced ? ice : 0, swimming);
  showActionSwim(swimming && !stompIced, stuck, diving, recharge);
  if (swimming !== lastSwim || stuck !== lastStuck) {
    lastSwim = swimming;
    lastStuck = stuck;
    writeKeys();
  }
  if (role === "dino") {
    // DC31: in deep water the action row reads Swim / Jump out or Swim closer.
    const label = cells.stomp?.node.querySelector("b"),
      head = h(swimming && !stompIced ? "meter.swim" : "meter.stomp");
    if (label && label.textContent !== head) label.textContent = head;
    if (swimming && !stompIced)
      // QA-56 C: right after a dive the meter fills and counts down instead
      // of reading Jump out while the press would be ignored.
      setBar(
        cells.stomp,
        stuck ? 0 : recharge ? ready : 1,
        stuck
          ? h("action.swimCloser")
          : recharge
            ? h("value.recharge", { n: recharge })
            : t("hud.action.jumpOut"),
        stuck || recharge ? "charging" : "ready",
      );
    else if (stompIced)
      setBar(cells.stomp, 0, h("value.frozen", { time: ice.toFixed(1) }), "frozen");
    else
      setBar(
        cells.stomp,
        ready,
        // DC31: London's nav.inReach says a stomp now would land on a
        // building: the ready meter says so in lime.
        ready >= 1
          ? nav?.inReach === true
            ? h("value.inReach")
            : h("value.ready")
          : h("value.percent", { n: Math.floor(ready * 100) }),
        ready >= 1 ? (nav?.inReach === true ? "reach" : "ready") : "charging",
      );
    setText(
      cells.roll,
      riding
        ? h("value.riding", { roller: ROLLER[roll.k] ?? String(roll.k).toUpperCase(), speed: Math.round(num(roll.v) ?? 0) })
        : "",
    );
  } else {
    // range: metres to the dinosaur, or { d, max }.
    const d = num(range?.d ?? range),
      max = num(range?.max) ?? DART_RANGE,
      rangeCell =
        role === "fire"
          ? cells.hose
          : role === "santa"
            ? cells.reach
            : cells.range;
    if (d === null) setBar(rangeCell, 0, "–");
    else
      setBar(
        rangeCell,
        1 - Math.min(1, d / (2 * max)),
        d <= max ? h("value.meters", { n: Math.round(d) }) : h("value.metersOf", { n: Math.round(d), max }),
        d <= max ? "ready" : "far",
      );
    // Why a shot cannot go now: game.js's shotBlock, a code ("far",
    // "blocked", "overturned", "reloading", "refilling"; the older English
    // words map to the same), else the range itself.
    shotWhy =
      typeof shotBlock === "string"
        ? blockCode(shotBlock)
        : range?.ok === false || (d !== null && d > max)
          ? "far"
          : "";
    shotDist = d;
    shotMax = max;
    const blockText =
      shotWhy === "far"
        ? h("value.closeIn")
        : shotWhy === "blocked"
          ? h("value.blocked")
          : shotWhy === "overturned"
            ? h("value.overturned")
            : "";
    // The hose: waterCool is the time (or share) left before the next
    // spray; the bar fills against the longest wait seen since the last.
    const wc = Math.max(0, num(waterCool) ?? 0);
    if (wc <= 0) waterMax = 0;
    else waterMax = Math.max(waterMax, wc);
    // Cooldown first (it is time-based), then the block, then READY.
    if (role === "fire")
      setBar(
        cells.water,
        wc > 0 ? 1 - wc / waterMax : 1,
        wc > 0 ? h("value.refill") : blockText || h("value.ready"),
        wc > 0 ? "charging" : blockText ? "far" : "ready",
      );
    // Santa's snowburst: magicCool seconds left of magicMax.
    if (role === "santa") {
      const mc = Math.max(0, num(magicCool) ?? 0),
        mm = Math.max(mc, num(magicMax) ?? 5, 0.1);
      setBar(
        cells.magic,
        1 - mc / mm,
        mc > 0 ? h("value.recharge", { n: Math.ceil(mc) }) : blockText || h("value.ready"),
        mc > 0 ? "charging" : blockText ? "far" : "ready",
      );
    }
    const loaded = num(reload) ?? 1;
    setBar(
      cells.reload,
      loaded,
      loaded < 1 ? h("value.reload") : blockText || h("value.ready"),
      loaded < 1 ? "charging" : blockText ? "far" : "ready",
    );
  }
  // DC48: the dinosaur ate the city's secret food: for FOOD_SECONDS nothing
  // the crews do can hurt it. The HUD's bottom row becomes a golden shield
  // countdown for every role (it outranks the surround, freeze and snow
  // lines, which cannot apply meanwhile). Nothing shows before it is eaten.
  const food = num(foodLeft) ?? 0,
    fed = food > 0 && food < 60;
  const held = fed ? 0 : (num(hold) ?? 0),
    kind = holdKind ?? (role === "dino" ? "escape" : "maintain");
  let line = "";
  if (fed) {
    const dish = DISH[foodCity] ?? DISH.yerevan;
    line = h(role === "dino" ? "line.foodDino" : "line.foodCrew", {
      dish: dish(),
      time: Math.ceil(food),
    });
    cells.hold.text.style.setProperty("--food", Math.min(1, food / FOOD_MAX).toFixed(3));
  }
  // Surrounded (the dinosaur's side): a loud countdown row in the HUD and a
  // pulsing frame round the view, never anything over the character.
  const escaping = held > 0 && kind === "escape",
    left = Math.max(0, HOLD_WIN - held);
  document.body.classList.toggle("surrounded", escaping);
  if (held > 0)
    line =
      kind === "escape"
        ? h("line.surrounded", { left: left.toFixed(1) })
        : h("line.keepSurrounded", { held: held.toFixed(1), total: HOLD_WIN });
  if (escaping)
    cells.hold.text.style.setProperty("--left", (left / HOLD_WIN).toFixed(3));
  // Water froze the dinosaur: everyone sees how long it lasts.
  if (!line && iced)
    line =
      role !== "dino"
        ? h("line.dinoFrozen", { time: ice.toFixed(1) })
        : riding
          ? h("line.frozenRiding", { time: ice.toFixed(1) })
          : swimming
            ? // DC40: in deep water the action jumps out, so no Stomp advice.
              h("line.dinoFrozen", { time: ice.toFixed(1) })
            : h("line.frozenHold", { time: ice.toFixed(1) });
  // Santa's snow slowed the dinosaur: a short, gentle line for everyone.
  const snow = num(snowed) ?? 0,
    snowing = snow > 0 && snow < 30;
  if (!line && snowing)
    line =
      // DC40: "Stomp still works" only on foot on land; riding (Space
      // dismounts) or swimming (it jumps out) gets the neutral timer.
      role === "dino" && !riding && !swimming
        ? h("line.snowedDino", { time: snow.toFixed(1) })
        : h("line.snowedCrew", { time: snow.toFixed(1) });
  // QA-56 C: while the jump out recharges the row says when it works again
  // instead of promising Jump out (Space).
  const swimText =
    swimming && recharge
      ? h("swim.srRecharge", { n: recharge })
      : h(lastStuck ? "line.swimStuck" : "line.swim");
  if (!line && swimming) line = swimText;
  const swimLine = !!line && swimming && line === swimText;
  // DC46 BRIEF: the mission banner (#objective, arena.js) states the goal
  // at the round's start; the HUD row repeats it only once the banner has
  // gone, so the two never show the same goal at once.
  const banner = document.getElementById("objective");
  const mission = !line && performance.now() < missionUntil && (!banner || banner.hidden);
  if (mission) line = missionText;
  // A crew out of reach or without a clear line hears how to fix it before
  // a press fails.
  let approach = false;
  if (!line && role !== "dino" && shotWhy) {
    const crew = role === "fire" || role === "santa" ? role : "vet";
    if (shotWhy === "far") {
      approach = true;
      line =
        h("line.approach." + crew, { max: shotMax }) +
        (shotDist !== null ? " · " + h("line.now", { d: Math.round(shotDist) }) : "");
    } else if (shotWhy === "blocked") {
      approach = true;
      line = h("line.noLine." + crew);
    }
  }
  setText(cells.hold, line);
  const holdState = fed
    ? "food"
    : held > 0
      ? kind
      : iced
        ? "frozen"
        : snowing
          ? "snowed"
          : swimLine
            ? "swim"
            : mission
            ? "mission"
            : approach
              ? "approach"
              : "";
  if (cells.hold.state !== holdState)
    cells.hold.text.dataset.kind = cells.hold.state = holdState;
}

// The Stomp button while swimming (LONDON29): game.js owns its text and
// accessible name, so the "Jump out" label is drawn from data-swim and the
// press is described by a screen-reader line, like the frozen badge below.
let swimWhy = null,
  swimName = null,
  swimShown = false,
  // QA-55: an aria-labelledby the button had before the water took it over
  // (null: none), put back when the water action ends.
  swimPrevBy = null;
// DC51 WATER: dive (Dubai, on the promenade facing Burj Lake) labels the
// press "Jump in" the same way.
// QA-55: game.js rewrites the button's aria-label every frame ("Stomp"), so
// while a water action shows, aria-labelledby (which wins over aria-label in
// the accessible name) points at a hidden span holding only that action.
// QA-56 C: recharge (whole seconds, 0: none) means game.js would ignore a
// press now: the label, name and description count down, then the action
// returns. The key holds the seconds so each step rewrites once, not per frame.
function showActionSwim(on, stuck = false, dive = false, recharge = 0) {
  const action = el("action");
  const base = on ? (stuck ? "stuck" : "out") : dive ? "in" : false,
    wait = base && base !== "stuck" ? recharge : 0,
    want = base && wait ? `${base}:${wait}` : base;
  if (!action || want === swimShown) return;
  const was = swimShown;
  swimShown = want;
  if (!swimWhy) {
    swimWhy = document.createElement("span");
    swimWhy.id = "action-swim";
    swimWhy.className = "sr-only";
    action.after(swimWhy);
  }
  if (!swimName) {
    swimName = document.createElement("span");
    swimName.id = "action-swim-name";
    swimName.className = "sr-only";
    // Only a name source: browse mode would otherwise read it a second time.
    swimName.setAttribute("aria-hidden", "true");
    action.after(swimName);
  }
  if (on || dive) {
    const name = wait
      ? h("value.recharge", { n: wait })
      : !on
        ? h("action.jumpIn")
        : stuck
          ? h("action.swimCloser")
          : t("hud.action.jumpOut");
    action.dataset.swim = name;
    swimName.textContent = name;
    if (!was) {
      const by = action.getAttribute("aria-labelledby");
      swimPrevBy = by === "action-swim-name" ? null : by;
    }
    action.setAttribute("aria-labelledby", "action-swim-name");
    swimWhy.textContent = wait
      ? h("swim.srRecharge", { n: wait })
      : h(!on ? "swim.srIn" : stuck ? "swim.srStuck" : "swim.sr");
    if (!action.hasAttribute("aria-describedby")) action.setAttribute("aria-describedby", "action-swim");
  } else {
    delete action.dataset.swim;
    swimWhy.textContent = "";
    swimName.textContent = "";
    if (action.getAttribute("aria-labelledby") === "action-swim-name") {
      if (swimPrevBy === null) action.removeAttribute("aria-labelledby");
      else action.setAttribute("aria-labelledby", swimPrevBy);
    }
    swimPrevBy = null;
    if (action.getAttribute("aria-describedby") === "action-swim") action.removeAttribute("aria-describedby");
  }
}

// The Stomp button while frozen: game.js owns its label, so the reason is a
// badge drawn from data-frozen, with a screen-reader description and title.
let actionWhy = null,
  actionIce = "";
function showActionFrozen(seconds, swimming = false) {
  const action = el("action");
  if (!action) return;
  const text = seconds > 0 ? secs(seconds.toFixed(1)) : "",
    key = text && (swimming ? "swim:" : "land:") + text;
  if (key === actionIce) return;
  actionIce = key;
  if (!actionWhy) {
    actionWhy = document.createElement("span");
    actionWhy.id = "action-why";
    actionWhy.className = "sr-only";
    action.after(actionWhy);
  }
  if (text) {
    action.dataset.frozen = h("frozen.badge", { time: text });
    // DC40: in deep water the press jumps out once it thaws: the neutral
    // timer instead of the Stomp advice.
    action.title = swimming ? h("line.dinoFrozen", { time: seconds.toFixed(1) }) : h("frozen.title");
    action.setAttribute("aria-describedby", "action-why");
    actionWhy.textContent = swimming
      ? h("line.dinoFrozen", { time: seconds.toFixed(1) })
      : h("frozen.sr", { time: text });
  } else {
    delete action.dataset.frozen;
    action.removeAttribute("title");
    action.removeAttribute("aria-describedby");
    actionWhy.textContent = "";
  }
}

// ---- Toasts: short confirmations under the HUD. A new one of the same kind
// replaces the last; at most three show.
const toasts = el("toasts");
const TOAST_MS = { hit: 1100, miss: 900, score: 1200, info: 2000 };
export function toast(text, kind = "info") {
  if (!toasts) return;
  if (!TOAST_MS[kind]) kind = "info";
  const box = hudBox && !hudBox.hidden ? hudBox.getBoundingClientRect() : null,
    view = el("view").getBoundingClientRect();
  toasts.style.top = (box?.height ? box.bottom - view.top + 8 : 20) + "px";
  toasts.querySelector(`[data-kind="${kind}"]`)?.remove();
  while (toasts.children.length >= 3) toasts.firstElementChild.remove();
  const item = document.createElement("div");
  item.className = "toast";
  item.dataset.kind = kind;
  item.textContent = text;
  toasts.append(item);
  setTimeout(() => {
    if (reduced.matches) return item.remove();
    item.classList.add("out");
    setTimeout(() => item.remove(), 220);
  }, TOAST_MS[kind]);
}

// Toasts belong to the round: leaving play drops any still showing, so a
// riding or edge prompt never sits over the result or the lobby (G10). Their
// pending timers then remove nodes that are already gone, which is harmless.
export function clearToasts() {
  toasts?.replaceChildren();
}

// ---- Pause overlay (solo only; game.js decides whether a pause happens).
const overlay = el("pause-overlay");
// A modal: while it is open everything else on the page is inert, so Tab
// never reaches the hidden Leave, Pause or Fullscreen buttons behind it, and
// Tab and Shift+Tab cycle through its own buttons.
let inertByPause = [];
function trapPause(on) {
  for (const node of inertByPause) node.inert = false;
  inertByPause = [];
  if (!on) return;
  const keep = new Set();
  for (let n = overlay; n && n !== document.body; n = n.parentElement)
    keep.add(n);
  for (let n = overlay; n && n !== document.body; n = n.parentElement)
    for (const sib of n.parentElement?.children ?? [])
      if (!keep.has(sib) && !sib.inert && sib.tagName !== "SCRIPT") {
        sib.inert = true;
        inertByPause.push(sib);
      }
}
overlay?.addEventListener("keydown", (e) => {
  if (e.key !== "Tab") return;
  const items = [
    ...overlay.querySelectorAll("button, summary, [href], [tabindex]"),
  ].filter((n) => n.offsetParent !== null && !n.disabled && n.tabIndex >= 0);
  if (!items.length) return;
  const first = items[0],
    last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
});
// UX57-1: the control that opened the pause (the Pause button, or the arena
// for Esc and P), so Resume can hand focus back to it. Only a keyboard
// opener counts: a mouse or touch player gets the arena back, so the next
// Space stomps instead of pressing Pause again.
let pauseOpener = null,
  pointerMode = false;
addEventListener("pointerdown", () => (pointerMode = true), true);
addEventListener("keydown", () => (pointerMode = false), true);
// The arena itself takes focus (never by Tab), so the gameplay keys keep
// working after the pause hands focus back with no control to return to.
function focusArena() {
  const view = el("view");
  if (!view) return;
  if (!view.hasAttribute("tabindex")) view.tabIndex = -1;
  view.focus({ preventScroll: true });
}
const shown = (n) =>
  !!n?.isConnected && !n.hidden && !n.disabled && !n.closest("[inert]") && n.getClientRects().length > 0;
// Where focus goes once the panel closes: back to the opener on Resume; on
// Retry the Skip intro button (else the arena); on Exit, Play in the lobby.
function settlePauseFocus() {
  const at = document.activeElement;
  if (at && at !== document.body && at !== el("view") && shown(at)) return;
  if (phase === "play") {
    if (!pointerMode && shown(pauseOpener) && pauseOpener !== el("view"))
      pauseOpener.focus({ preventScroll: true });
    else focusArena();
  } else if (phase === "intro") {
    if (shown(el("skip"))) el("skip").focus({ preventScroll: true });
    else focusArena();
  } else {
    const next = [el("play"), el("start"), el("back")].find(shown);
    next?.focus({ preventScroll: true });
  }
  pauseOpener = null;
}
export function pauseOverlay(open, roll) {
  if (!overlay) return;
  open = !!open;
  if (overlay.hidden === !open) return;
  const hadFocus = !open && overlay.contains(document.activeElement);
  if (open) {
    const at = document.activeElement;
    pauseOpener =
      !pointerMode && at && at !== document.body && !overlay.contains(at) ? at : null;
  }
  overlay.hidden = !open;
  document.body.classList.toggle("paused", open);
  trapPause(open);
  if (open) {
    showKeys(lastRole, roll);
    if (keys) keys.hidden = true;
    el("resume")?.focus({ preventScroll: true });
  } else {
    // Focus left on a now hidden button would fall to the page body.
    if (hadFocus) document.activeElement.blur();
    // Retry and Exit change the phase in the same task (game.js start() and
    // leave()), so the target is chosen once that has happened.
    queueMicrotask(settlePauseFocus);
  }
}
function askPause() {
  // Nothing to pause before the chase starts (the intro) or after it ends.
  if (phase !== "play") return;
  // A handler that answers false (a live multiplayer round) cannot pause.
  if (handlers.onPause?.() === false)
    toast(h("toast.noPause"), "info");
}

export function initUI({
  onPause,
  onResume,
  onRetry,
  onExit,
  onFullscreen,
} = {}) {
  Object.assign(handlers, { onPause, onResume, onRetry, onExit, onFullscreen });
  document.body.classList.toggle("can-pause", !!onPause);
}
const press = (id, name) => {
  const b = el(id);
  if (b) b.onclick = () => handlers[name]?.();
};
press("resume", "onResume");
press("retry", "onRetry");
press("quit", "onExit");
const pauseButton = el("pause");
if (pauseButton) pauseButton.onclick = askPause;
// UX57-1: a round's buttons pressed with a mouse or a finger hand focus back
// to the arena, so Space keeps stomping instead of pressing the same button
// again. Keyboard presses (Tab, then Space or Enter) keep their focus.
el("view")?.addEventListener("click", (e) => {
  if (!pointerMode || phase !== "play" || !overlay?.hidden) return;
  const b = e.target instanceof Element ? e.target.closest("button") : null;
  if (!b || b.closest("#pause-overlay, #end") || b.id === "pause") return;
  queueMicrotask(() => {
    if (document.activeElement === b && phase === "play") focusArena();
  });
});
// UX57-6: one return path per screen. Live solo: Pause only (its panel has
// Exit to lobby). A room never pauses: its button says Leave room. The
// intro keeps Leave beside Skip intro; the result has its own Leave.
function labelLeave(d) {
  // A guest still connecting has no link yet, only the invite's ?room=.
  const shared = !!(d?.guest || d?.hosted || (urlRoom() && d?.phase !== "preview"));
  document.body.dataset.shared = String(shared);
  const html = shared ? h("exit.roomHtml") : t("shell.leave_html"),
    b = el("exit-round");
  if (b && b.dataset.html !== html) {
    b.innerHTML = html;
    b.dataset.html = html;
  }
  // The room panel's and the result's Leave say the same in a room.
  const text = shared ? html.replace(/<[^>]*>/g, "") : t("shell.leave_arena");
  for (const id of ["back", "end-leave"]) {
    const n = el(id);
    if (n && n.textContent !== text) n.textContent = text;
  }
}

window.addEventListener("keydown", (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (
    e.target instanceof HTMLElement &&
    e.target.matches("input, select, textarea")
  )
    return;
  const code = e.code,
    key = e.key.toLowerCase();
  // Esc belongs to game.js (it pauses and resumes); P does the same here.
  if (code === "KeyP" || key === "p") {
    if (!overlay?.hidden) {
      e.preventDefault();
      handlers.onResume?.();
    } else if (playing) {
      e.preventDefault();
      askPause();
    }
  } else if (code === "KeyF" && (playing || isFull())) {
    e.preventDefault();
    toggleFull();
  } else if (code === "KeyM") {
    // sound.js binds the button itself; the key only presses it.
    e.preventDefault();
    el("music")?.click();
  }
});

// ---- Roles: one source for the lobby briefing, the in-play mission banner
// and the end screen. "fire" is the fire engine (a vet crew with a hose).
const roleText = (id, team) => ({
  name: h(`role.${id}.name`),
  team,
  goal: h(`role.${id}.goal`),
  short: h(`role.${id}.short`),
  keys: h(`role.${id}.keys`),
  keysRoom: h(`role.${id}.keysRoom`),
  touch: h(`role.${id}.touch`),
});
const ROLES = {
  dino: roleText("dino", "dino"),
  vet: roleText("vet", "vets"),
  fire: roleText("fire", "vets"),
  santa: roleText("santa", "vets"),
};
// The less obvious win: three crews keeping the dinosaur in range together.
const SURROUND_RULE = {
  dino: h("rule.dino"),
  vets: h("rule.vets"),
};
// SIM maps the fire engine to a vet slot; the solo pick or body data says
// which one this player is.
function playerRole(r) {
  // PLAYER-26: in a room the phase role is the actual tag (dino, vet, fire
  // or santa), dealt at random for every human.
  if (inRoom() && ROLES[r]) return r;
  const body = document.body.dataset.role;
  if (
    r === "vet" &&
    (body === "santa" || (soloPick() === "santa" && !inRoom()))
  )
    return "santa";
  if (r === "vet" && (body === "fire" || (soloPick() === "fire" && !inRoom())))
    return "fire";
  return ROLES[r] ? r : ROLES[body] ? body : "dino";
}
const soloPick = () => el("role")?.value ?? "dino";
// UX57-2: read live. game.js's leave() drops ?room= from the address, and a
// flag taken at page load kept a guest who left on room briefs and labels.
const urlRoom = () => new URLSearchParams(location.search).has("room");
const inRoom = () => urlRoom() || !el("room")?.hidden;
let lastHud = null,
  shotWhy = "",
  shotDist = null,
  shotMax = DART_RANGE,
  waterMax = 0,
  missionShown = false,
  phase = "preview",
  phaseDetail = null,
  eventsSeen = false;

// PLAYER-26: before the deal (the room is filling) nobody has a role yet.
function randomBriefHTML() {
  return (
    `<div class="brief-h">${esc(h("brief.yourRole"))} <b>${esc(h("brief.random"))}</b></div>` +
    `<p class="brief-goal">${esc(h("brief.randomGoal"))}</p>` +
    `<p class="brief-keys">${esc(h("brief.randomStart"))}</p>`
  );
}
// UX57-4: solo, a single line beside the role pick (name and short goal) so
// Play stays in view; the full goal and controls fold into "How to play".
function soloLineHTML(role) {
  const r = ROLES[role] ?? ROLES.dino;
  // The name is .brief-name: a phone on its side hides it (the role select
  // right above already shows it) so Play fits the first screen (UX57-4).
  return `<p class="brief-line"><b class="brief-name">${esc(r.name)}:</b> ${esc(r.short)}</p>`;
}
function howRoleHTML(role) {
  const r = ROLES[role] ?? ROLES.dino;
  return (
    `<p class="how-goal"><b>${esc(r.name)}:</b> ${esc(r.goal)}</p>` +
    `<p class="brief-keys"><span class="mouse">${esc(r.keys)}</span><span class="touch">${esc(r.touch)}</span></p>` +
    `<p class="how-rule">${esc(SURROUND_RULE[r.team])}</p>` +
    // UX57-3: the camera help too, for screens where the preview's hint
    // folds away (fitViewHint below).
    `<p class="brief-keys how-camera"><span class="mouse">${esc(h("keys.drag"))} · ${esc(h("keys.rightDrag"))} · ${esc(h("keys.scroll"))} · R ${esc(h("keys.reset"))}</span><span class="touch">${esc(h("keys.touch"))}</span></p>`
  );
}
function briefHTML(role, heading) {
  const r = ROLES[role] ?? ROLES.dino;
  return (
    `<div class="brief-h">${esc(heading)} <b>${esc(r.name)}</b></div>` +
    `<p class="brief-goal">${esc(r.goal)}</p>` +
    // A shared round never pauses: no Esc line in a room.
    `<p class="brief-keys"><span class="mouse">${esc(inRoom() ? r.keysRoom : r.keys)}</span><span class="touch">${esc(r.touch)}</span></p>`
  );
}
const briefBox = el("brief");
function writeBrief() {
  if (!briefBox) return;
  let role, heading;
  if (!inRoom()) {
    role = soloPick();
    heading = h("brief.youPlay");
  } else {
    // In a room every human, the host included, gets a random role, dealt
    // when the room is full and sent with the phase (dino, vet, fire or
    // santa). Until then the brief says "random" (below).
    role = phaseDetail?.role
      ? playerRole(phaseDetail.role)
      : ROLES[document.body.dataset.role]
        ? document.body.dataset.role
        : "dino";
    heading = h("brief.yourRole");
  }
  // Solo: between the role pick and Play. Room: above the status line.
  const home = inRoom() ? el("room") : el("lobby"),
    before = inRoom() ? home?.firstElementChild : el("play");
  if (home && before && briefBox.nextElementSibling !== before)
    home.insertBefore(briefBox, before);
  const dealing = inRoom() && (phase === "waiting" || phase === "preview");
  const html = dealing
    ? randomBriefHTML()
    : inRoom()
      ? briefHTML(role, heading)
      : soloLineHTML(role);
  if (briefBox.innerHTML !== html) briefBox.innerHTML = html;
  briefBox.dataset.role = dealing ? "random" : role;
  briefBox.dataset.mode = inRoom() ? "room" : "solo";
  writeSeats();
  if (!inRoom()) {
    const how = el("how-role"),
      more = howRoleHTML(role);
    if (how && how.innerHTML !== more) how.innerHTML = more;
    const play = el("play");
    if (play && play.firstChild?.nodeType === 3)
      play.firstChild.textContent = h("play." + (ROLES[role] ? role : "dino")) + " ";
  }
}
el("role")?.addEventListener("change", writeBrief);

// ---- PLAYER-26 host setup: how many humans (the host included), the rest
// are bots; every human gets a random role. game.js reads #humans on Host.
const ROOM_SIZE = 4;
const humansPick = () => {
  const n = Number(el("humans")?.value);
  return n >= 2 && n <= ROOM_SIZE ? n : 2;
};
function writeHostNote() {
  const sel = el("humans");
  if (!sel) return;
  for (const o of sel.options) {
    const n = Number(o.value),
      text = h("mp.option", { count: n, bots: ROOM_SIZE - n });
    if (o.textContent !== text) o.textContent = text;
  }
  const n = humansPick(),
    note = el("mp-note");
  if (note)
    note.innerHTML =
      `<span class="mp-split">${esc(h("mp.split", { friends: n - 1, bots: ROOM_SIZE - n }))}</span>` +
      `<span class="mp-how">${esc(h("mp.how"))}</span>`;
}
el("humans")?.addEventListener("change", writeHostNote);
writeHostNote();

// ---- PLAYER-26 seats: live occupancy while the room fills, from the phase
// detail (humans connected including the host, total wanted, bots).
function writeSeats() {
  const box = el("seats");
  if (!box) return;
  const d = phaseDetail ?? {},
    total = num(d.total),
    joined = num(d.humans),
    show = inRoom() && phase === "waiting" && total !== null && joined !== null;
  box.hidden = !show;
  if (!show) return;
  const bots = num(d.bots) ?? ROOM_SIZE - total,
    seats = [];
  for (let i = 0; i < total; i++) seats.push(i < joined ? "in" : "open");
  for (let i = 0; i < bots; i++) seats.push("bot");
  const label = { in: h("seat.in"), open: h("seat.open"), bot: h("seat.bot") };
  const html = seats
    .map((k) => `<li data-seat="${k}"><i aria-hidden="true"></i>${esc(label[k])}</li>`)
    .join("");
  if (box.innerHTML !== html) box.innerHTML = html;
  box.setAttribute("aria-label", t("game.roomWaiting", { count: joined, total, bots }));
}
// PLAYER-26: opening the room (Host or a joined link) swaps the lobby for
// the room panel, so a scroll position left over from the taller lobby
// would cut the heading in half. Start the panel from its top, then bring
// Copy invite and Leave into view if they still fall below the fold.
function settleRoomScroll() {
  const room = el("room"),
    aside = room?.closest("aside");
  if (!room || room.hidden || !aside) return;
  aside.scrollTop = 0;
  const leave = el("back"),
    box = aside.scrollHeight > aside.clientHeight + 1 ? aside.getBoundingClientRect() : null,
    bottom = box ? box.bottom : innerHeight,
    top = box ? box.top : 0;
  const r = leave?.getBoundingClientRect();
  if (r && r.bottom > bottom) {
    // The fewest pixels that show Leave, never past the panel's own top;
    // a title that would be cut part way goes out of view whole instead.
    const roomTop = room.getBoundingClientRect().top - top;
    let by = Math.min(r.bottom - bottom + 8, roomTop);
    // The language row, then the title, top down: one cut part way goes
    // out of view whole.
    for (const part of [el("lang")?.closest("aside > *"), aside.querySelector("h1")]) {
      const b = part?.getBoundingClientRect();
      if (b?.height && b.top - by < top && b.bottom - by > top)
        by = Math.min(Math.max(by, b.bottom - top + 4), roomTop);
    }
    if (box) aside.scrollTop += Math.max(0, by);
    else scrollBy(0, Math.max(0, by));
  }
}
// The room fills in after it opens (brief, seats, status, and Copy invite
// once the connection is up): settle again whenever it changes size, for a
// few seconds after opening only, so a player who scrolls on purpose later
// is left alone.
let settleUntil = 0,
  settleFrame = 0;
function settleSoon() {
  settleUntil = performance.now() + 8000;
  cancelAnimationFrame(settleFrame);
  settleFrame = requestAnimationFrame(settleRoomScroll);
}
if (el("room") && typeof ResizeObserver === "function")
  new ResizeObserver(() => {
    if (performance.now() < settleUntil) {
      cancelAnimationFrame(settleFrame);
      settleFrame = requestAnimationFrame(settleRoomScroll);
    }
  }).observe(el("room"));
let roomWasOpen = !el("room")?.hidden;
// The room panel opening or closing switches between solo and room roles.
if (el("room"))
  new MutationObserver(() => {
    writeBrief();
    const open = !el("room").hidden;
    if (open && !roomWasOpen) settleSoon();
    roomWasOpen = open;
  }).observe(el("room"), {
    attributes: true,
    attributeFilter: ["hidden"],
  });
writeBrief();

// ---- Mission line: the role's goal for the first seconds of play, in the
// HUD's reserved bottom row, so it never covers the scene, the dinosaur or
// the feedback chips (a hold or a freeze takes the row first).
let missionUntil = 0,
  missionText = "";
function showMission(role) {
  missionShown = true;
  missionText = h("line.mission", { goal: (ROLES[role] ?? ROLES.dino).short });
  missionUntil = performance.now() + 6000;
}
function hideMission() {
  missionUntil = 0;
}

// ---- End screen: full window over the 3D scene, which keeps orbiting the
// dinosaur. A short delay lets the celebration (or the sleep) play first.
const endBox = el("end");
const ROUND = 90;
// Reasons are game.js's language-independent codes.
const REASONS = ["destruction", "overturned", "surrounded", "calmed", "timeout", "abandoned"];
const WHY = Object.fromEntries(REASONS.map((k) => [k, h("why." + k)]));
// Losing lines and a retry tip, by the reason the round ended.
const LOSS = Object.fromEntries(
  REASONS.filter((k) => k !== "abandoned").map((k) => [k, { text: h("loss." + k), tip: h(`loss.${k}.tip`) }]),
);
// The winning side, from the reason alone (never from translated text):
// the dinosaur wins by destruction or overturning every van; the crews by
// calming it, surrounding it or holding out.
const WINNER_BY_REASON = {
  destruction: "dino",
  overturned: "dino",
  timeout: "vets",
  surrounded: "vets",
  calmed: "vets",
};
// game.js's shotBlock: a code, or one of the English words it used before.
function blockCode(v) {
  const s = String(v).toLowerCase();
  if (["far", "blocked", "overturned", "reloading", "refilling"].includes(s)) return s;
  return /far/.test(s) ? "far" : /block/.test(s) ? "blocked" : /overturn/.test(s) ? "overturned" : s;
}
let endTimer = 0;
const isGuest = () => phaseDetail?.guest ?? urlRoom();
function endStats(d) {
  const g = lastHud?.goal ?? {},
    out = [];
  const remaining = num(d?.time) ?? num(lastHud?.time);
  if (remaining !== null)
    out.push([h("stat.time"), h("value.seconds", { n: Math.max(0, Math.round(ROUND - remaining)) })]);
  const sections = num(d?.sections) ?? num(g.sections),
    broken = num(d?.broken) ?? num(g.broken);
  if (sections !== null)
    out.push([h("stat.sections"), `${sections}/${num(d?.need) ?? num(g.need) ?? 30}`]);
  if (broken !== null) out.push([h("stat.levelled"), String(broken)]);
  // The deciding count is final even if the last HUD frame came before it.
  if (num(g.vansNeed))
    out.push([
      h("stat.vansDown"),
      `${d?.reason === "overturned" ? g.vansNeed : (num(g.vansDown) ?? 0)}/${g.vansNeed}`,
    ]);
  // Calmed means zero, whatever the last HUD frame showed.
  const rage =
    d?.reason === "calmed" ? 0 : (num(d?.rage) ?? num(lastHud?.rage));
  if (rage !== null)
    out.push([h("stat.rageLeft"), h("value.percent", { n: Math.max(0, Math.ceil(rage)) })]);
  // The score is the dinosaur's (damage done), whoever reads the result.
  if (num(d?.score) !== null && d.score > 0)
    out.push([h("stat.dinoScore"), String(d.score)]);
  return out;
}
// A guest's round ended with no outcome: the host left or went silent.
const hostGone = (d) => isGuest() && !d?.reason;
function syncReplay() {
  if (!endBox) return;
  const start = el("start"),
    can = !!start && !start.hidden;
  el("end-replay").hidden = !can;
  // Only a guest whose host is still there waits for the next round.
  el("end-wait").hidden =
    can ||
    !isGuest() ||
    hostGone(phaseDetail) ||
    phaseDetail?.reason === "abandoned";
}
function fillEnd(d) {
  const reason = d?.reason ?? "",
    result = d?.result ?? "";
  // The winning side, from the reason code (or an explicit winner field),
  // never from the result line, which is in the host's language.
  const winner =
    WINNER_BY_REASON[reason] ?? (d?.winner === "dino" || d?.winner === "vets" ? d.winner : "");
  const role = playerRole(d?.role ?? lastHud?.role ?? lastRole),
    team = ROLES[role].team;
  const gone = hostGone(d);
  endBox.dataset.winner = winner || "none";
  el("end-winner").textContent = winner
    ? winner === "dino"
      ? h("end.dinoWins")
      : h("end.vetsWin")
    : gone
      ? h("end.hostGone")
      : result || h("end.stopped");
  // Why: ours for a known outcome; else the game's own line after the result
  // (never a slice of a stale status line when there is no result).
  const status = (el("status")?.textContent ?? "").trim();
  let why = WHY[reason] ?? "";
  if (!why && result && status.startsWith(result))
    why = status
      .slice(result.length)
      .replace(/^[.\s]+/, "")
      .trim();
  if (!why && gone)
    why = /host|room/i.test(status)
      ? status
      : h("end.connectionLost");
  el("end-why").textContent = why;
  const you = el("end-you"),
    tip = el("end-tip");
  if (tip) tip.textContent = "";
  if (!winner) {
    you.textContent = gone
      ? h("end.cannotContinue")
      : h("end.endedEarly");
    you.dataset.won = "";
  } else {
    const won = team === winner;
    you.dataset.won = String(won);
    const loss = LOSS[reason];
    you.textContent = won
      ? h("win." + role)
      : (loss?.text ?? h(team === "dino" ? "lose.dino" : "lose.crew"));
    if (tip && !won && loss) tip.textContent = h("end.tip", { tip: loss.tip });
    // The loss line already says why: no second line repeating it.
    if (!won && loss) el("end-why").textContent = "";
  }
  el("end-stats").hidden = gone;
  el("end-stats").innerHTML = endStats(d)
    .map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`)
    .join("");
  syncReplay();
}
function showEnd(d) {
  if (!endBox) return;
  clearTimeout(endTimer);
  hideMission();
  document.body.classList.add("ended");
  fillEnd(d);
  // game.js writes the status line just after the phase change: read it then.
  queueMicrotask(() => phase === "end" && fillEnd(phaseDetail));
  endBox.hidden = false;
  endBox.classList.remove("in");
  endTimer = setTimeout(
    () => {
      endBox.classList.add("in");
      const focus = el("end-replay").hidden
        ? el("end-leave")
        : el("end-replay");
      focus.focus({ preventScroll: true });
    },
    reduced.matches ? 300 : 1500,
  );
}
function hideEnd() {
  clearTimeout(endTimer);
  document.body.classList.remove("ended");
  if (endBox) {
    endBox.hidden = true;
    endBox.classList.remove("in");
  }
}
if (endBox && el("status"))
  new MutationObserver(() => {
    if (phase === "end" && !endBox.hidden) fillEnd(phaseDetail);
  }).observe(el("status"), {
    childList: true,
    characterData: true,
    subtree: true,
  });
if (endBox) {
  el("end-replay").onclick = () => el("start")?.click();
  el("end-leave").onclick = () => el("back")?.click();
  // game.js shows #start for whoever may start the next round (solo or host).
  if (el("start"))
    new MutationObserver(syncReplay).observe(el("start"), {
      attributes: true,
      attributeFilter: ["hidden"],
    });
}

// ---- Phases: from game.js's 'dc-phase' event; until it sends one, read the
// arena tag it already writes.
function onPhase(next, detail) {
  const prior = phase;
  phase = next;
  phaseDetail = detail ?? phaseDetail;
  document.body.dataset.phase = next;
  if (next !== prior) resetRiverMap();
  if (next === "end") {
    if (prior !== "end") showEnd(phaseDetail);
    else fillEnd(phaseDetail);
  } else {
    hideEnd();
    if (next !== "play") hideMission();
  }
  if (next === "intro" || next === "preview") missionShown = false;
  // The immersive fallback lasts through rounds and results; the lobby
  // always comes back with the page as it was.
  if ((next === "preview" || next === "waiting") && fallbackOn())
    setFallback(false);
  // A new round starts clean: toasts from the last one (a "Building down"
  // still on its timer after a quick Play again) never carry over.
  if (next !== prior && (next === "intro" || next === "play")) clearToasts();
  // Guests never get the host's keycap call: the goal comes with the phase.
  if (next === "play" && !missionShown)
    showMission(playerRole(phaseDetail?.role ?? lastRole));
  labelLeave(phaseDetail);
  writeBrief();
  fitHudSoon();
}
window.addEventListener("dc-phase", (e) => {
  eventsSeen = true;
  const d = e.detail ?? {};
  onPhase(d.phase ?? "preview", d);
  fitHintSoon();
});

// ---- UX57-3: the preview's camera hint gets its own space. Measured, not
// guessed per size: when it would touch Music, Sound, a corner button or
// the arena tag, or not fit the preview (a 320x568 phone, a phone on its
// side, a long translation), it folds away; the same help is in the
// lobby's "How to play" disclosure and the Field guide.
function fitViewHint() {
  const hint = el("view-hint"),
    view = el("view");
  if (!hint || !view) return;
  document.body.classList.remove("hint-folded");
  const r = hint.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const v = view.getBoundingClientRect(),
    pad = 6;
  const hit = [...document.querySelectorAll("#audio-buttons button, #corner button, #view > .tag")].some((b) => {
    const o = b.getBoundingClientRect();
    return (
      o.width > 0 &&
      o.height > 0 &&
      r.left < o.right + pad &&
      r.right > o.left - pad &&
      r.top < o.bottom + pad &&
      r.bottom > o.top - pad
    );
  });
  document.body.classList.toggle("hint-folded", hit || r.bottom > v.bottom - pad);
}
let hintFrame = 0;
function fitHintSoon() {
  cancelAnimationFrame(hintFrame);
  hintFrame = requestAnimationFrame(fitViewHint);
}
addEventListener("resize", fitHintSoon);
if (typeof ResizeObserver === "function")
  for (const node of [el("view"), el("audio-buttons"), el("corner")])
    if (node) new ResizeObserver(fitHintSoon).observe(node);
document.fonts?.ready?.then(fitHintSoon);
fitHintSoon();

// ---- UX57-5: the HUD keeps clear of the corner toolbar. A long translation
// (Armenian at 568x320) made the three-column card run under Reset camera
// and hide the Rage value. Measured like the hint: if the card touches a
// visible corner button it drops to two columns (.hud-2col); if it still
// does, it moves below the toolbar (.hud-below, top from --hud-top). The
// classes are cleared and set in one frame, so the ResizeObserver settles.
function fitHud() {
  const hud = el("hud"),
    view = el("view");
  if (!hud || !view) return;
  hud.classList.remove("hud-2col", "hud-below");
  if (hud.hidden || !document.body.classList.contains("playing")) return;
  const pad = 6,
    buttons = [...document.querySelectorAll("#corner button")]
      .map((b) => b.getBoundingClientRect())
      .filter((o) => o.width > 0 && o.height > 0);
  if (!buttons.length) return;
  const hits = () => {
    const r = hud.getBoundingClientRect();
    return (
      r.width > 0 &&
      buttons.some(
        // Sideways a gap of 6 px; vertically only a real overlap, so the
        // portrait layout's card just under the row (style.css) stays put.
        (o) => r.left < o.right + pad && r.right > o.left - pad && r.top < o.bottom && r.bottom > o.top,
      )
    );
  };
  if (!hits()) return;
  hud.classList.add("hud-2col");
  if (!hits()) return;
  const v = view.getBoundingClientRect(),
    low = Math.max(...buttons.map((o) => o.bottom));
  hud.style.setProperty("--hud-top", `${Math.round(low - v.top + pad)}px`);
  hud.classList.add("hud-below");
}
let hudFrame = 0;
function fitHudSoon() {
  cancelAnimationFrame(hudFrame);
  hudFrame = requestAnimationFrame(fitHud);
}
addEventListener("resize", fitHudSoon);
if (typeof ResizeObserver === "function")
  for (const node of [el("hud"), el("corner")]) if (node) new ResizeObserver(fitHudSoon).observe(node);
document.fonts?.ready?.then(fitHudSoon);
const MODE = {
  "ARENA PREVIEW": "preview",
  "ROOM LOBBY": "waiting",
  "REPUBLIC SQUARE": "intro",
  WESTMINSTER: "intro", // LONDON29: the London map's intro tag
  "TROCADÉRO": "intro", // DC35: the Paris map's intro tag
  "DOWNTOWN DUBAI": "intro", // DC43: the Dubai map's intro tag
  [t("game.modeIntro").trim().toUpperCase()]: "intro", // in the page's language
  "LIVE ROUND": "play",
};
const modeTag = el("mode");
if (modeTag)
  new MutationObserver(() => {
    if (eventsSeen) return;
    const text = modeTag.textContent.trim(),
      next = MODE[text] ?? "end";
    if (next === phase) return;
    // The fallback has no detail: take the result from the tag and the reason
    // from the status line the game writes.
    const status = el("status")?.textContent ?? "",
      result = next === "end" ? (status.split(".")[0] ?? text) : "";
    const reason =
      next === "end"
        ? (Object.keys(WHY).find((k) => status.includes(WHY_MATCH[k])) ?? "")
        : "";
    onPhase(next, {
      phase: next,
      result,
      reason,
      role: lastHud?.role ?? lastRole,
      guest: urlRoom(),
    });
  }).observe(modeTag, { childList: true, characterData: true, subtree: true });
// Words from game.js's own outcome lines, to recover the reason.
const WHY_MATCH = {
  destruction: "sections destroyed",
  overturned: "overturned",
  surrounded: "five seconds",
  calmed: "rage to zero",
  timeout: "90 seconds",
  abandoned: "All crews left",
};

// ---- Loader fallback: if 'dc-ready' never comes, a canvas that arena.js
// has put on screen (PLAYER-18 LOAD: data-presented, set after a frame drawn
// with the textures and the dinosaur in) counts as ready.
(function watchReady() {
  const loader = window.__dcLoader;
  if (!loader || loader.state !== "loading") return;
  const canvas = document.querySelector("#scene canvas");
  if (canvas?.dataset.presented === "1")
    requestAnimationFrame(() => requestAnimationFrame(() => loader.ready()));
  else setTimeout(watchReady, 250);
})();

// ---- UX30 HUD: river minimap (London; Paris since DC35). A small
// heading-up map at the top right, under the round's buttons: the river and
// its bridge, the bank the
// player is on, nearby buildings a stomp can break (amber) apart from those
// that stay (grey), and the Palace, Big Ben, the Eye and the market, pinned
// to the rim when out of view. Collapsible (remembered); redrawn at most
// about 7 times a second, and only while the round plays. River maps only.
// Landmark points (map metres, x east, z south): london-city.js HERO_BOXES,
// london-west.js (Elizabeth Tower), london-physics.js EYE, london-bank.js.
// In priority order: a label that has no room is dropped, its pin stays.
// DC35 Paris (paris35 brief): the tower at (245, 48), the Palais de
// Chaillot at (-180, 48) and the Warsaw fountains between them on the axis.
const LANDMARK_SETS = {
  london: [
    ["eye", 153, -45],
    ["palace", -336, -65],
    ["parliament", 26, 75],
    ["market", 163, -204],
  ],
  paris: [
    ["tower", 245, 48],
    ["chaillot", -180, 48],
    ["fountains", -100, 48],
  ],
};
const LANDMARKS = LANDMARK_SETS[map] ?? [];
// Which way north lies in map metres (x, z). Westminster's map has north
// at -z; the Paris map runs +x from the Trocadéro through the tower (south-
// east) and +z to the south-west, so north is half-way between -x and -z.
const NORTH = map === "paris" ? [-Math.SQRT1_2, -Math.SQRT1_2] : [0, -1];
const LMAP_VIEW = 75; // metres from the player to the map's rim
const LMAP_KEY = "dc-lmap";
let lmap = null;
function buildRiverMap() {
  const wrap = document.createElement("div");
  wrap.id = "lmap";
  wrap.setAttribute("role", "group");
  wrap.setAttribute("aria-label", h("lmap.title"));
  wrap.innerHTML =
    `<button type="button" class="lmap-toggle" aria-expanded="true" aria-controls="lmap-body">` +
    `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z M9 4v14 M15 6v14"/></svg>` +
    `<span class="lmap-label"></span></button>` +
    `<div id="lmap-body"><canvas aria-hidden="true"></canvas>` +
    `<p class="lmap-where" aria-live="polite"><span class="long"></span><span class="short"></span></p>` +
    `<p class="lmap-key"><span><i class="sw smash"></i>${esc(h("lmap.smash"))}</span> <span><i class="sw stay"></i>${esc(h("lmap.stay"))}</span></p></div>`;
  document.body.append(wrap);
  const toggle = wrap.querySelector("button"),
    canvas = wrap.querySelector("canvas");
  let open = true;
  try {
    open = localStorage.getItem(LMAP_KEY) !== "0";
  } catch {}
  lmap = { wrap, toggle, canvas, ctx: canvas.getContext("2d"), where: wrap.querySelector(".lmap-where"), at: 0, place: "", size: 0, open };
  const show = (on) => {
    lmap.open = on;
    wrap.classList.toggle("closed", !on);
    toggle.setAttribute("aria-expanded", String(on));
    const label = h(on ? "lmap.hide" : "lmap.show");
    toggle.title = label;
    toggle.setAttribute("aria-label", label);
    toggle.querySelector(".lmap-label").textContent = h("lmap.title");
    lmap.at = 0;
    try {
      localStorage.setItem(LMAP_KEY, on ? "1" : "0");
    } catch {}
  };
  toggle.addEventListener("click", () => show(!lmap.open));
  canvas.addEventListener("click", () => show(false));
  show(open);
}
// DC40: the map belongs to live play only. Outside it (lobby, intro, end,
// a room waiting) it is hidden, inert and blank, so a stale map never sits
// over Skip intro or the results; a new round starts from a clean map
// (place, timing and canvas), and the open or closed choice is kept.
function resetRiverMap() {
  if (!lmap) return;
  const live = phase === "play";
  lmap.wrap.hidden = !live;
  lmap.wrap.inert = !live;
  if (live) return;
  lmap.at = 0;
  lmap.place = "";
  lmap.where.querySelector(".long").textContent = "";
  lmap.where.querySelector(".short").textContent = "";
  delete lmap.wrap.dataset.place;
  lmap.wrap.classList.remove("tip");
  lmap.ctx.setTransform(1, 0, 0, 1, 0, 0);
  lmap.ctx.clearRect(0, 0, lmap.canvas.width, lmap.canvas.height);
}
// DC42 HUD: fixed footprints a stomp can still break (the Festival Hall)
// draw amber like buildings and count as smash targets. A footprint may lack
// minX..maxZ or x/z, so both fall back to its outline (cached per object).
// DC41 PINS: on Paris the Eiffel feet are breakable too; game.js drops
// each from world.fixed once smashed.
// DC46 BRIEF: only landmarks that count toward the 30 sections are amber
// goals (the Hall, the Burj, the Eiffel feet). Kiosks, market stalls, the
// carousel and trees score points or nothing, so they draw grey and never
// become the smash pin.
const BREAKABLE_FIXED = new Set(["london-hall", "london-county-hall", "dubai-burj"]);
const PARIS_BREAKABLE = map === "paris" ? ["paris-eiffel-"] : [];
const isTowerFixed = (b) => map === "paris" && typeof b?.kioskId === "string" && b.kioskId.startsWith("paris-eiffel-");
const isBreakableFixed = (b) => {
  const id = b?.kioskId;
  return BREAKABLE_FIXED.has(id) || (typeof id === "string" && PARIS_BREAKABLE.some((p) => id.startsWith(p)));
};
// DC41 PINS: the tower pin goes once the feet have been seen and then all
// left world.fixed (the tower is down); a new round brings them back.
let towerSeen = false;
const lmapBounds = new WeakMap();
function boundsOf(b) {
  if ([b.minX, b.maxX, b.minZ, b.maxZ].every(Number.isFinite)) return b;
  if (lmapBounds.has(b)) return lmapBounds.get(b);
  const p = b.p;
  let box = null;
  if (p && p.length >= 6) {
    box = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
    for (let i = 0; i < p.length; i += 2) {
      box.minX = Math.min(box.minX, p[i]);
      box.maxX = Math.max(box.maxX, p[i]);
      box.minZ = Math.min(box.minZ, p[i + 1]);
      box.maxZ = Math.max(box.maxZ, p[i + 1]);
    }
  }
  lmapBounds.set(b, box);
  return box;
}
function centreOf(b) {
  if (Number.isFinite(b.x) && Number.isFinite(b.z)) return { x: b.x, z: b.z };
  const box = boundsOf(b);
  return { x: (box.minX + box.maxX) / 2, z: (box.minZ + box.maxZ) / 2 };
}
function riverMap(nav) {
  if (!RIVER_MAP || !nav.world?.river || !nav.world.bridge) return;
  if (!lmap) {
    buildRiverMap();
    resetRiverMap();
  }
  if (phase !== "play") {
    if (!lmap.wrap.hidden) resetRiverMap();
    return;
  }
  if (lmap.wrap.hidden) resetRiverMap();
  const now = performance.now();
  if (now - lmap.at < 140) return;
  lmap.at = now;
  // The opening tip has the map's spot on narrow portrait screens: the map
  // folds away while the tip shows (CSS), the saved choice is untouched.
  lmap.wrap.classList.toggle("tip", now < missionUntil);
  const { x, z, a, broken, world } = nav;
  if (!Number.isFinite(x) || !Number.isFinite(z)) return;
  const river = world.river,
    bridge = world.bridge;
  // Which side of the river (the words also go to screen readers; on Paris
  // the hud.json "lmap.*@paris" wording names the Seine and its banks).
  const place =
    x <= river.west
      ? "west"
      : x >= river.east
        ? "east"
        : z >= bridge.z0 && z <= bridge.z1
          ? "bridge"
          : "river";
  if (place !== lmap.place) {
    lmap.place = place;
    lmap.where.querySelector(".long").textContent = h("lmap." + place);
    lmap.where.querySelector(".short").textContent = h("lmap." + place + "Short");
    lmap.wrap.dataset.place = place;
  }
  if (!lmap.open) return;
  const c = lmap.canvas,
    css = c.clientWidth || 104,
    dpr = Math.min(2, window.devicePixelRatio || 1),
    px = Math.round(css * dpr);
  if (lmap.size !== px) c.width = c.height = lmap.size = px;
  const g = lmap.ctx,
    R = px / 2,
    k = (R - 1) / LMAP_VIEW,
    ca = Math.cos(a ?? 0),
    sa = Math.sin(a ?? 0);
  // Heading up: the player's facing is up, their right is right.
  const sx = (wx, wz) => R + ((wx - x) * -ca + (wz - z) * sa) * k,
    sy = (wx, wz) => R - ((wx - x) * sa + (wz - z) * ca) * k;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, px, px);
  g.save();
  g.beginPath();
  g.arc(R, R, R - 1, 0, Math.PI * 2);
  g.fillStyle = "rgba(16, 20, 18, 0.82)";
  g.fill();
  g.clip();
  const quad = (x0, x1, z0, z1, fill) => {
    g.beginPath();
    g.moveTo(sx(x0, z0), sy(x0, z0));
    g.lineTo(sx(x1, z0), sy(x1, z0));
    g.lineTo(sx(x1, z1), sy(x1, z1));
    g.lineTo(sx(x0, z1), sy(x0, z1));
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  };
  quad(river.west, river.east, z - 400, z + 400, "#2e6f9e");
  quad(river.west - 2, river.east + 2, bridge.z0, bridge.z1, "#c3c9cc");
  const reach = LMAP_VIEW * 1.5,
    down = new Set(broken ?? []);
  // DC31 targets. A crew sees the dinosaur; the dinosaur, when no building
  // is close by, sees the nearest one it can smash (outlined, with a pin).
  const crew = (ACTION[nav.role] ? nav.role : lastRole) !== "dino",
    targets = [];
  let goal = -1,
    goalBlock = null;
  if (crew && Number.isFinite(nav.dino?.x) && Number.isFinite(nav.dino?.z)) {
    const d = Math.hypot(nav.dino.x - x, nav.dino.z - z);
    targets.push({ kind: "dino", wx: nav.dino.x, wz: nav.dino.z, label: h("lmap.dino", { d: Math.round(d) }) });
  } else if (!crew) {
    let best = Infinity;
    const near = (b) => {
      const box = boundsOf(b);
      if (!box) return Infinity;
      const dx = Math.max(box.minX - x, 0, x - box.maxX),
        dz = Math.max(box.minZ - z, 0, z - box.maxZ);
      return dx * dx + dz * dz;
    };
    (world.buildings ?? []).forEach((b, i) => {
      if (down.has(i)) return;
      const d = near(b);
      if (d < best) {
        best = d;
        goal = i;
        goalBlock = b;
      }
    });
    // DC42: the Festival Hall (a fixed landmark) is a smash target too;
    // game.js drops it from world.fixed once it has fallen.
    for (const b of world.fixed ?? []) {
      if (!isBreakableFixed(b)) continue;
      const d = near(b);
      if (d < best) {
        best = d;
        goal = -1;
        goalBlock = b;
      }
    }
    best = Math.sqrt(best);
    // Within 18 m the amber shapes around the arrow already say it.
    if (goalBlock && best > 18) {
      const c = centreOf(goalBlock);
      targets.push({ kind: "smash", wx: c.x, wz: c.z, label: h("lmap.target", { d: Math.round(best) }) });
    } else {
      goal = -1;
      goalBlock = null;
    }
  }
  const shape = (b, fill, outline) => {
    const bb = boundsOf(b);
    if (!bb || bb.maxX < x - reach || bb.minX > x + reach || bb.maxZ < z - reach || bb.minZ > z + reach) return;
    const p = b.p;
    if (!p || p.length < 6) return;
    g.beginPath();
    g.moveTo(sx(p[0], p[1]), sy(p[0], p[1]));
    for (let i = 2; i < p.length; i += 2) g.lineTo(sx(p[i], p[i + 1]), sy(p[i], p[i + 1]));
    g.closePath();
    g.fillStyle = fill;
    g.fill();
    if (outline) {
      g.lineWidth = 2 * dpr;
      g.strokeStyle = "#fff";
      g.stroke();
    }
  };
  let towerUp = false;
  for (const b of world.fixed ?? []) {
    if (isTowerFixed(b)) towerUp = true;
    isBreakableFixed(b) ? shape(b, "#f0a637", b === goalBlock) : shape(b, "#7c848a");
  }
  if (towerUp) towerSeen = true;
  const towerGone = towerSeen && !towerUp;
  (world.buildings ?? []).forEach((b, i) => {
    if (!down.has(i)) shape(b, "#f0a637", i === goal);
  });
  g.restore();
  // Landmarks: in view a dot, else a pin on the rim pointing at it. Pins
  // first; then each label (by priority) takes the first free spot round
  // its pin that clears the player's arrow, north, the pins and the labels
  // already placed, or is left out.
  const pin = (kind, lx, lz, label) => {
    let mx = sx(lx, lz) - R,
      my = sy(lx, lz) - R;
    const d = Math.hypot(mx, my) || 1,
      rim = R - (kind === "mark" ? 7 : 9) * dpr,
      off = d > rim,
      ux = mx / d,
      uy = my / d;
    if (off) {
      mx = ux * rim;
      my = uy * rim;
    }
    return { kind, label, x: R + mx, y: R + my, off, ux, uy };
  };
  // Targets first: their labels win a crowded rim.
  const pins = [
    ...targets.map((t) => pin(t.kind, t.wx, t.wz, t.label)),
    ...LANDMARKS.filter(([key]) => !(towerGone && key === "tower")).map(([key, lx, lz]) =>
      pin("mark", lx, lz, h("lmap." + key)),
    ),
  ];
  const nx = sx(x + NORTH[0] * 1000, z + NORTH[1] * 1000) - R,
    ny = sy(x + NORTH[0] * 1000, z + NORTH[1] * 1000) - R,
    nd = Math.hypot(nx, ny) || 1,
    nr = R - 6 * dpr,
    northX = R + (nx / nd) * nr,
    northY = R + (ny / nd) * nr;
  const box = (cx, cy, w, hh) => [cx - w / 2, cy - hh / 2, cx + w / 2, cy + hh / 2];
  const taken = [box(R, R, 14 * dpr, 16 * dpr), box(northX, northY, 11 * dpr, 11 * dpr)];
  // Target pins block labels from the start; landmark pins only once the
  // targets' labels have their places (a target's distance always shows).
  const pinBox = (p) => box(p.x, p.y, (p.kind === "mark" ? 7 : 13) * dpr, (p.kind === "mark" ? 7 : 13) * dpr);
  for (const p of pins) if (p.kind !== "mark") taken.push(pinBox(p));
  const clash = (r) =>
    r[0] < 1 ||
    r[1] < 1 ||
    r[2] > px - 1 ||
    r[3] > px - 1 ||
    taken.some((o) => r[0] < o[2] && r[2] > o[0] && r[1] < o[3] && r[3] > o[1]);
  g.font = `600 ${Math.round(9.5 * dpr)}px system-ui, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  const pulse = 1 + 0.18 * Math.sin(now / 180);
  for (const pin of [...pins].reverse()) {
    if (pin.kind === "mark") {
      g.beginPath();
      g.arc(pin.x, pin.y, 3.2 * dpr, 0, Math.PI * 2);
      g.fillStyle = "#c8f03c";
      g.fill();
      continue;
    }
    // The dinosaur (red) or the building to smash (amber): a ringed disc in
    // view, an arrow on the rim pointing its way when off the map.
    const color = pin.kind === "dino" ? "#ff3b5c" : "#f0a637";
    g.lineWidth = 1.2 * dpr;
    g.strokeStyle = "#fff";
    g.fillStyle = color;
    g.beginPath();
    if (pin.off) {
      const s = 8.5 * dpr * pulse,
        { ux, uy } = pin;
      g.moveTo(pin.x + ux * s, pin.y + uy * s);
      g.lineTo(pin.x - ux * s * 0.6 - uy * s * 0.8, pin.y - uy * s * 0.6 + ux * s * 0.8);
      g.lineTo(pin.x - ux * s * 0.6 + uy * s * 0.8, pin.y - uy * s * 0.6 - ux * s * 0.8);
      g.closePath();
    } else g.arc(pin.x, pin.y, 4.5 * dpr * pulse, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  let marksIn = false;
  for (const pin of pins) {
    if (pin.kind === "mark" && !marksIn) {
      marksIn = true;
      for (const p of pins) if (p.kind === "mark") taken.push(pinBox(p));
    }
    const label = pin.label,
      w = g.measureText(label).width + 4 * dpr,
      hh = 11 * dpr,
      size = (pin.kind === "mark" ? 4 : 8) * dpr,
      gap = size + hh / 2;
    // An arrow on the rim puts its label just inside it, toward the middle.
    const inward = pin.off
      ? [[pin.x - pin.ux * (w / 2 + size), pin.y - pin.uy * gap]]
      : [];
    const fit = (cx) => Math.min(px - w / 2 - 2, Math.max(w / 2 + 2, cx));
    const spot = [
      ...inward,
      [pin.x, pin.y - gap],
      [pin.x, pin.y + gap],
      [pin.x - w / 2 - size - 1 * dpr, pin.y],
      [pin.x + w / 2 + size + 1 * dpr, pin.y],
    ]
      .map(([cx, cy]) => box(fit(cx), cy, w, hh))
      .find((r) => !clash(r));
    if (!spot) continue;
    taken.push(spot);
    const tx = (spot[0] + spot[2]) / 2,
      ty = (spot[1] + spot[3]) / 2;
    g.lineWidth = 3 * dpr;
    g.strokeStyle = "rgba(0, 0, 0, 0.85)";
    g.strokeText(label, tx, ty);
    g.fillStyle = pin.kind === "dino" ? "#ffb3c0" : pin.kind === "smash" ? "#ffd590" : "#fff";
    g.fillText(label, tx, ty);
  }
  // North on the rim, and the player in the middle (facing up).
  g.font = `700 ${Math.round(8.5 * dpr)}px system-ui, sans-serif`;
  g.lineWidth = 3 * dpr;
  g.strokeStyle = "rgba(0, 0, 0, 0.85)";
  g.strokeText(h("lmap.north"), northX, northY);
  g.fillStyle = "#9fd3ff";
  g.fillText(h("lmap.north"), northX, northY);
  g.beginPath();
  g.moveTo(R, R - 7 * dpr);
  g.lineTo(R + 5 * dpr, R + 5 * dpr);
  g.lineTo(R, R + 2.5 * dpr);
  g.lineTo(R - 5 * dpr, R + 5 * dpr);
  g.closePath();
  g.fillStyle = "#fff";
  g.lineWidth = 1.5 * dpr;
  g.strokeStyle = "#000";
  g.stroke();
  g.fill();
}
