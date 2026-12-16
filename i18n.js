// PLAYER-21 i18n: every lane's UI text lives in locales/<lang>/<scope>.json,
// flat key/value strings without the scope prefix. Lanes read them with
//   import { t, lang } from "./i18n.js";
//   t("scope.key", { count: 3 })   // "{count}" in the string is replaced
// The language is fixed for the page's life: switching saves the choice and
// reloads the same URL (room links included). English is the default and
// the fallback for any key a language does not have yet; a key missing
// everywhere comes back as the key itself, so nothing ever throws.

// Bundled at build time (and live in Vite dev), so no request is made and
// a scope another lane has not written yet simply falls back to English.
const files = import.meta.glob("./locales/*/*.json", {
  eager: true,
  import: "default",
});

// Autonyms for the selector, in menu order.
export const LANGS = {
  en: "English",
  ru: "Русский",
  hy: "Հայերեն",
  fr: "Français",
  es: "Español",
  de: "Deutsch",
};
const STORE = "dc-lang";

const table = {};
for (const [path, data] of Object.entries(files)) {
  const m = path.match(/locales\/([a-z]{2})\/([a-z0-9_-]+)\.json$/);
  if (!m || !data || typeof data !== "object") continue;
  ((table[m[1]] ??= {})[m[2]] = data);
}

function stored() {
  try {
    return localStorage.getItem(STORE);
  } catch {
    return null;
  }
}
// ?lang=xx wins (handy for testing and sharing), then the saved choice,
// then English.
function choose() {
  let wanted = null;
  try {
    wanted = new URLSearchParams(location.search).get("lang");
  } catch {}
  for (const code of [wanted, stored()])
    if (code && Object.hasOwn(LANGS, code)) return code;
  return "en";
}

export const lang = choose();
if (typeof document !== "undefined") document.documentElement.lang = lang;

// LONDON29: the map is fixed for the page's life, like the language:
// ?map=london is Westminster at Christmas, ?map=paris (DC35) the Trocadéro
// at Christmas, anything else Republic Square. A key may have a map's own
// wording as "key@london" or "key@paris" in the same file; on that map t()
// prefers it, so every place name follows the map without the callers
// knowing. A map never borrows another map's wording, only the plain key.
// DC43: ?map=dubai is Downtown Dubai at sunset ("key@dubai").
export const MAPS = ["yerevan", "london", "paris", "dubai"];
function chooseMap() {
  try {
    const m = new URLSearchParams(location.search).get("map");
    return MAPS.includes(m) ? m : MAPS[0];
  } catch {
    return MAPS[0];
  }
}
export const map = typeof location === "undefined" ? MAPS[0] : chooseMap();
if (typeof document !== "undefined") document.documentElement.dataset.map = map;
const SUFFIX = map === MAPS[0] ? "" : "@" + map;

function lookup(code, scope, key) {
  const v = table[code]?.[scope]?.[key];
  return typeof v === "string" && v !== "" ? v : undefined;
}
// The map's own wording (page language, then English) before the plain key.
function find(scope, key) {
  if (SUFFIX) {
    const v = lookup(lang, scope, key + SUFFIX) ?? lookup("en", scope, key + SUFFIX);
    if (v !== undefined) return v;
  }
  return lookup(lang, scope, key) ?? lookup("en", scope, key);
}

// t("scope.key", params): the string in the page's language, else English,
// else the key. "{name}" placeholders take params.name; unknown ones stay.
export function t(id, params) {
  const dot = String(id).indexOf(".");
  const scope = dot < 0 ? "" : id.slice(0, dot),
    key = dot < 0 ? id : id.slice(dot + 1);
  let s = find(scope, key) ?? String(id);
  if (params)
    s = s.replace(/\{(\w+)\}/g, (all, name) =>
      Object.hasOwn(params, name) && params[name] != null ? String(params[name]) : all,
    );
  return s;
}

// True when a key exists in English (or the page's language).
export const has = (id) => {
  const dot = String(id).indexOf(".");
  return find(id.slice(0, dot), id.slice(dot + 1)) !== undefined;
};

// Saves the choice and reloads the same address, so a room link survives.
// A ?lang= in the address is updated too, or it would win over the choice
// (and carries it when storage is blocked). An unchanged address reloads:
// location.replace() to the same URL with a #hash only scrolls.
export function setLang(code) {
  if (!Object.hasOwn(LANGS, code) || code === lang) return;
  try {
    localStorage.setItem(STORE, code);
  } catch {}
  let url = location.href;
  try {
    const u = new URL(location.href);
    if (u.searchParams.has("lang") || stored() !== code) {
      u.searchParams.set("lang", code);
      url = u.href;
    }
  } catch {}
  if (url === location.href) location.reload();
  else location.replace(url);
}

// Static markup: data-i18n="scope.key" sets textContent, data-i18n-html sets
// markup from trusted locale files, data-i18n-attr="aria-label:scope.key;
// title:scope.key2" sets attributes. Run once at startup (and safe to run
// again on new markup).
export function localize(root = typeof document !== "undefined" ? document : null) {
  if (!root?.querySelectorAll) return;
  for (const el of root.querySelectorAll("[data-i18n]")) {
    const id = el.getAttribute("data-i18n");
    if (has(id)) el.textContent = t(id);
  }
  for (const el of root.querySelectorAll("[data-i18n-html]")) {
    const id = el.getAttribute("data-i18n-html");
    if (has(id)) el.innerHTML = t(id);
  }
  for (const el of root.querySelectorAll("[data-i18n-attr]"))
    for (const pair of el.getAttribute("data-i18n-attr").split(";")) {
      const [attr, id] = pair.split(":").map((s) => s.trim());
      if (attr && id && has(id)) el.setAttribute(attr, t(id));
    }
}
