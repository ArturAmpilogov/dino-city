// PLAYER-21 CORE: localizes index.html (data-i18n attributes, from
// locales/<lang>/shell.json) and runs the lobby's language picker. Loaded
// before game.js, so the page is in its language before the game draws.
import { LANGS, MAPS, lang, localize, map, setLang, t } from "./i18n.js";
import { MAP_ORDER } from "./site-url.js";

localize(document);

// The solo role and the room size chosen before a reload (a language or a
// map switch) survive it.
const KEEP = { role: "dc-lang-role", humans: "dc-lang-humans" };
for (const [id, key] of Object.entries(KEEP))
  try {
    const v = sessionStorage.getItem(key),
      sel = document.getElementById(id);
    sessionStorage.removeItem(key);
    if (v && sel && [...sel.options].some((o) => o.value === v)) sel.value = v;
  } catch {}
function keepChoices() {
  for (const [id, key] of Object.entries(KEEP))
    try {
      sessionStorage.setItem(key, document.getElementById(id)?.value ?? "");
    } catch {}
}
document.title = t("shell.title");

// LONDON29 / UX30 CHOICE / DC31 LOCATION: the destination rail in the
// header. The map is fixed for the page's life (i18n.js reads ?map=), so
// picking one reloads the same address with an explicit ?map=<city> (Yerevan
// included: an address without ?map opens London, site-url.js); the
// language path, the solo role, the room size and the other parameters
// carry over. PLACES is the one list
// of destinations: a city in MAPS gets a button here (made from its
// shell.city_<id>, _country and _aria strings when index.html has none) and its
// small landmark icon. The hidden #map select stays as a compatibility
// path. A room keeps its map: while one is open (or an invite is being
// joined) the rail shows only that city, locked, and the select is locked.
const ICON = {
  // Republic Square: the arcaded government house and its clock tower.
  yerevan:
    '<path d="M3 21h18M4.5 21v-8h15v8M7 21v-3.2a1.3 1.3 0 0 1 2.6 0V21M14.4 21v-3.2a1.3 1.3 0 0 1 2.6 0V21M10 13V6.5h4V13M12 6.5V3.5"/><circle cx="12" cy="9.3" r="1.3"/>',
  // Westminster: the clock tower and its spire.
  london:
    '<path d="M9.2 21V9.5h5.6V21M7.5 21h9M9.2 9.5 12 3l2.8 6.5M9.2 16h5.6M11 21v-2.6h2V21"/><circle cx="12" cy="12.6" r="1.5"/>',
  // DC35 Trocadéro: the iron tower, its first-floor arch and its platforms.
  paris:
    '<path d="M12 2.5v2M10.9 4.5h2.2l1 6.5 3.4 10H5.5l3.4-10zM8.6 12h6.8M7.4 16h9.2"/><path d="M9.3 21a2.7 3 0 0 1 5.4 0"/>',
  // DC43 Downtown Dubai: the stepped needle tower and its spire.
  dubai:
    '<path d="M12 1.8V5M10.8 5h2.4l.6 4 1 .6.4 4.4 1.3.8.5 6.2H6.9l.6-6.2 1.3-.8.4-4.4 1-.6zM4 21h16"/><path d="M10.2 13.4h3.6M9 17.6h6"/>',
  // Any later destination until it has its own: a map pin.
  pin: '<path d="M12 21s-6-5.6-6-10.5a6 6 0 0 1 12 0C18 15.4 12 21 12 21Z"/><circle cx="12" cy="10.5" r="2.2"/>',
};
// Presentation order (London, Paris, Dubai, Yerevan, site-url.js MAP_ORDER):
// London is the default map; MAPS[0], Yerevan, keeps the plain translation
// keys in i18n.js but is shown last. index.html lists its static buttons in
// this same order.
const PLACES = MAP_ORDER.filter((id) => MAPS.includes(id)).map((id) => ({
  id,
  icon: ICON[id] ?? ICON.pin,
}));
const mapPick = document.getElementById("map"),
  rail = document.getElementById("destinations"),
  places = document.getElementById("locations");
const icon = (svg) =>
  `<svg class="city-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${svg}</svg>`;
const cities = places
  ? PLACES.map(({ id, icon: svg }) => {
      let b = places.querySelector(`button[data-city="${id}"]`);
      if (!b) {
        b = document.createElement("button");
        b.type = "button";
        b.dataset.city = id;
        b.setAttribute("aria-label", t(`shell.city_${id}_aria`));
        const txt = document.createElement("span"),
          country = document.createElement("small"),
          name = document.createElement("b");
        txt.className = "city-txt";
        country.className = "city-country";
        name.className = "city-name";
        country.textContent = t(`shell.city_${id}_country`);
        name.textContent = t(`shell.city_${id}`);
        txt.append(country, name);
        b.append(txt);
        places.append(b);
      }
      if (!b.querySelector(".city-icon"))
        b.insertAdjacentHTML("afterbegin", icon(svg));
      return b;
    })
  : [];
// Keep DOM (Tab) order equal to PLACES (arrow/Home/End) order even if the
// static markup ever drifts; a no-op when index.html already matches.
if (places && cities.some((b, i) => b.previousElementSibling !== (cities[i - 1] ?? null)))
  places.append(...cities);
const roomOpen = () =>
  new URLSearchParams(location.search).has("room") ||
  document.getElementById("room")?.hidden === false;
function goMap(next) {
  if (!MAPS.includes(next)) return false;
  if (next === map || roomOpen()) return false;
  if ((document.body.dataset.phase ?? "preview") !== "preview")
    try {
      if (!window.confirm(t("shell.map_confirm"))) return false;
    } catch {}
  keepChoices();
  const u = new URL(location.href);
  u.searchParams.set("map", next);
  u.searchParams.delete("room");
  u.hash = "";
  location.replace(u.href);
  return true;
}
for (const b of cities) {
  b.setAttribute("aria-pressed", String(b.dataset.city === map));
  b.addEventListener("click", () => {
    if (b.dataset.city !== map) goMap(b.dataset.city);
  });
}
// Arrow keys, Home and End move along the rail; Tab still visits each.
places?.addEventListener("keydown", (e) => {
  const shown = cities.filter((b) => !b.hidden),
    at = shown.indexOf(document.activeElement);
  if (at < 0) return;
  const to = {
    ArrowLeft: at - 1,
    ArrowRight: at + 1,
    Home: 0,
    End: shown.length - 1,
  }[e.key];
  if (to === undefined || !shown[to]) return;
  e.preventDefault();
  shown[to].focus();
});
// More cities than fit: fades and step arrows show on the side that has
// more, and the current city starts in view.
function railEdges() {
  if (!rail || !places) return;
  const max = places.scrollWidth - places.clientWidth;
  rail.dataset.more =
    max <= 1
      ? ""
      : places.scrollLeft <= 1
        ? "end"
        : places.scrollLeft >= max - 1
          ? "start"
          : "both";
}
let railTouched = false;
if (rail && places) {
  for (const step of rail.querySelectorAll(".rail-step"))
    step.addEventListener("click", () =>
      places.scrollBy({
        left: Number(step.dataset.step) * places.clientWidth * 0.75,
        behavior: "smooth",
      }),
    );
  places.addEventListener("scroll", railEdges, { passive: true });
  // Any touch, wheel, key, focus or arrow on the rail is the player's: from
  // then on only the edges follow, never the start-up reveal.
  for (const type of ["pointerdown", "touchstart", "wheel", "keydown", "focusin"])
    rail.addEventListener(type, () => (railTouched = true), { passive: true });
  const settle = () => revealHere();
  const ro = new ResizeObserver(settle);
  ro.observe(places);
  for (const b of cities) ro.observe(b);
  new MutationObserver(settle).observe(places, { childList: true });
  revealHere();
  requestAnimationFrame(settle);
  document.fonts?.ready.then(settle, () => {});
  addEventListener("load", settle, { once: true });
}
// The current city starts fully in view. Showing or hiding a step arrow
// changes the rail's width, so the edges are set first, the city centred
// (a centre snap point, or clamped to either end, so scroll-snap keeps it),
// and both repeated until neither changes. Re-run as layout settles (fonts,
// resize, the room lock) until the player first uses the rail.
function revealHere() {
  if (!rail || !places) return;
  const here = cities.find((b) => b.dataset.city === map && !b.hidden);
  if (railTouched || !here) return railEdges();
  for (let i = 0; i < 4; i++) {
    const was = rail.dataset.more;
    railEdges();
    const box = places.getBoundingClientRect(),
      r = here.getBoundingClientRect(),
      max = places.scrollWidth - places.clientWidth,
      want = Math.round(
        Math.max(
          0,
          Math.min(
            max,
            places.scrollLeft + r.left - box.left - (places.clientWidth - r.width) / 2,
          ),
        ),
      );
    if (rail.dataset.more === was && Math.abs(want - places.scrollLeft) <= 1) return;
    places.scrollTo({ left: want, behavior: "instant" });
  }
  railEdges();
}
function lockMap() {
  const locked = roomOpen();
  if (mapPick) mapPick.disabled = locked;
  if (rail) rail.dataset.locked = String(locked);
  for (const b of cities) {
    b.hidden = locked && b.dataset.city !== map;
    if (locked) b.setAttribute("aria-disabled", "true");
    else b.removeAttribute("aria-disabled");
  }
  revealHere();
  const note = document.getElementById("map-note");
  if (note)
    note.textContent = t(locked ? "shell.map_locked" : "shell.map_note");
}
lockMap();
{
  const room = document.getElementById("room");
  if (room)
    new MutationObserver(lockMap).observe(room, {
      attributes: true,
      attributeFilter: ["hidden"],
    });
}
if (mapPick) {
  mapPick.value = map;
  mapPick.addEventListener("change", () => {
    if (!goMap(mapPick.value)) mapPick.value = map;
  });
}

// The inline loader script now asks i18n.js for its strings too.
window.__dcT = t;
window.__dcLoader?.redraw?.();

const pick = document.getElementById("lang");
if (pick) {
  pick.replaceChildren(
    ...Object.entries(LANGS).map(([code, name]) => {
      const o = new Option(name, code, code === lang, code === lang);
      o.lang = code;
      return o;
    }),
  );
  pick.value = lang;
  pick.setAttribute("aria-label", t("shell.language"));
  // A round or a room in progress would end on the reload: ask first.
  const busy = () =>
    document.getElementById("room")?.hidden === false ||
    (document.body.dataset.phase ?? "preview") !== "preview";
  pick.addEventListener("change", () => {
    const code = pick.value;
    if (code === lang) return;
    let ok = true;
    if (busy())
      try {
        ok = window.confirm(t("shell.language_confirm"));
      } catch {}
    if (!ok) {
      pick.value = lang;
      return;
    }
    keepChoices();
    setLang(code);
  });
}

// About: a modal popup opened from the lobby. The browser's <dialog> gives
// Escape and the focus trap; Close is a method="dialog" submit; a tap on the
// backdrop closes it too. Focus always returns to About on close.
{
  const opener = document.getElementById("about-open"),
    about = document.getElementById("about");
  if (opener && about && typeof about.showModal === "function") {
    opener.addEventListener("click", () => {
      if (about.open) return;
      about.showModal();
      document.getElementById("about-close")?.focus();
    });
    about.addEventListener("close", () => opener.focus());
    // Keys pressed inside the open dialog must not reach the game's window
    // shortcuts (M in ui.js, R in arena.js, moves in game.js), which all
    // listen in the bubble phase. Stop propagation only: no preventDefault,
    // so native Escape, Tab and Enter keep working. Window capture listeners
    // (sound unlock, pointer mode) run before this and are unaffected, and
    // keyup is left alone so game.js still releases any held key.
    about.addEventListener("keydown", (e) => e.stopPropagation());
    about.addEventListener("click", (e) => {
      if (e.target !== about) return;
      const r = about.getBoundingClientRect();
      const inside =
        e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inside) about.close();
    });
  } else if (opener) opener.hidden = true;
}
