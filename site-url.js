// LANG-URL: the one place that turns an address into the page's language and
// map. Dependency-free and side-effect-free on purpose:
//   - i18n.js and every module with a per-map flag (city.js, london-physics.js,
//     street-trees.js, ...) import it as an ES module, and so do the Node
//     checks in tools/ (they set globalThis.location first);
//   - vite.config.js also inlines this file into index.html as a classic
//     script (window.__dcSite), so the loader that paints before any module
//     picks the same language and map and normalizes the address first.
// Keep it inlinable: only top-level `export const` / `export function`, no
// imports, no other export forms, nothing that needs a module scope.

// Supported languages: autonyms in menu order. A language path (/en, /fr,
// ...) exists for each; vercel.json rewrites the same five to index.html.
export const LANGS = {
  en: "English",
  ru: "Русский",
  hy: "Հայերեն",
  fr: "Français",
  es: "Español",
};
export const DEFAULT_LANG = "en";
export const LANG_STORE = "dc-lang";

// MAPS[0] (Yerevan) owns the plain translation keys; the others use
// "key@<map>" (i18n.js). DEFAULT_MAP is what an address without a valid
// ?map= opens. MAP_ORDER is the header rail's presentation order.
export const MAPS = ["yerevan", "london", "paris", "dubai"];
export const DEFAULT_MAP = "london";
export const MAP_ORDER = ["london", "paris", "dubai", "yerevan"];

export function isLang(code) {
  return typeof code === "string" && Object.prototype.hasOwnProperty.call(LANGS, code);
}

function param(search, name) {
  try {
    return new URLSearchParams(search ?? "").get(name);
  } catch (e) {
    return null;
  }
}

// ?map=<id> when it names a map, else DEFAULT_MAP.
export function mapFrom(search) {
  const m = param(search, "map");
  return MAPS.indexOf(m) >= 0 ? m : DEFAULT_MAP;
}

// The map for the current page. Reads location on every call, so a module
// evaluated under another globalThis.location (the Node checks) sees its own.
export function pageMap() {
  const loc = globalThis.location;
  return mapFrom(loc ? loc.search : "");
}

// "/fr" (or "/fr/") -> "fr"; anything else -> null.
export function pathLang(pathname) {
  const m = /^\/([a-z]{2})\/?$/.exec(pathname ?? "");
  return m && isLang(m[1]) ? m[1] : null;
}

// A browser tag by its primary subtag: "hy-AM" -> "hy", "fr-CA" -> "fr".
export function primaryLang(tag) {
  const code = String(tag ?? "").toLowerCase().split(/[-_]/)[0];
  return isLang(code) ? code : null;
}

// A supported language path wins; otherwise a supported legacy ?lang=, the
// saved choice, the first supported browser preference, then English.
export function resolveLang(pathname, search, saved, prefs) {
  const fromPath = pathLang(pathname);
  if (fromPath) return fromPath;
  const legacy = param(search, "lang");
  if (isLang(legacy)) return legacy;
  if (isLang(saved)) return saved;
  for (const tag of prefs ?? []) {
    const code = primaryLang(tag);
    if (code) return code;
  }
  return DEFAULT_LANG;
}

// The same address on the language's path, without the obsolete ?lang=.
// Every other parameter (map, room, ...) and the hash are kept as they are.
export function langHref(href, code) {
  const u = new URL(href);
  u.pathname = "/" + code;
  if (u.searchParams.has("lang")) u.searchParams.delete("lang");
  return u.href;
}

// The browser's language preferences, most wanted first.
export function browserLangs() {
  const nav = globalThis.navigator;
  if (!nav) return [];
  if (nav.languages && nav.languages.length) return nav.languages;
  return nav.language ? [nav.language] : [];
}

// The saved manual choice, or null when storage is blocked.
export function savedLang() {
  try {
    return globalThis.localStorage ? globalThis.localStorage.getItem(LANG_STORE) : null;
  } catch (e) {
    return null;
  }
}

// Startup: the page's language from the current address, and the address
// normalized to its language path (replacing the history entry, so no extra
// load or Back step). Idempotent: the loader runs it first, i18n.js again
// (a no-op then). Returns the language code.
export function startLang() {
  const loc = globalThis.location;
  if (!loc) return DEFAULT_LANG;
  const code = resolveLang(loc.pathname, loc.search, savedLang(), browserLangs());
  try {
    const next = langHref(loc.href, code);
    if (next !== loc.href && globalThis.history)
      globalThis.history.replaceState(globalThis.history.state, "", next);
  } catch (e) {}
  return code;
}
