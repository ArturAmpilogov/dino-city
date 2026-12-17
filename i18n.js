// PLAYER-21 i18n: every lane's UI text lives in locales/<lang>/<scope>.json,
// flat key/value strings without the scope prefix. Lanes read them with
//   import { t, lang } from "./i18n.js";
//   t("scope.key", { count: 3 })   // "{count}" in the string is replaced
// The language is fixed for the page's life and shown in the path (/en, /fr,
// /es, /ru, /hy): switching saves the choice and loads the same address on
// the new path (room links included). English is the default and
// the fallback for any key a language does not have yet; a key missing
// everywhere comes back as the key itself, so nothing ever throws.

// LANG-URL: the supported languages (autonyms, menu order), the maps and the
// address rules live in site-url.js, shared with the inline loader in
// index.html, so both pick the same language and map.
import { LANGS, MAPS, isLang, langHref, pageMap, startLang, LANG_STORE } from "./site-url.js";
export { LANGS, MAPS };

// Bundled at build time (and live in Vite dev), so no request is made and
// a scope another lane has not written yet simply falls back to English.
const files = import.meta.glob("./locales/*/*.json", {
  eager: true,
  import: "default",
});

const table = {};
for (const [path, data] of Object.entries(files)) {
  const m = path.match(/locales\/([a-z]{2})\/([a-z0-9_-]+)\.json$/);
  if (!m || !data || typeof data !== "object") continue;
  ((table[m[1]] ??= {})[m[2]] = data);
}

// A supported language path (/fr) wins, then a legacy ?lang=, the saved
// choice, the browser's preferences, then English; the address is replaced
// with the language path (the loader has normally done it already).
export const lang = typeof location === "undefined" ? "en" : startLang();
if (typeof document !== "undefined") document.documentElement.lang = lang;

// LONDON29: the map is fixed for the page's life, like the language:
// ?map=london is Westminster at Christmas, ?map=paris (DC35) the Trocadéro
// at Christmas, ?map=yerevan Republic Square; an address without a valid
// ?map= opens London (site-url.js DEFAULT_MAP). MAPS[0], Yerevan, owns the
// plain keys: a key may have a map's own wording as "key@london" or
// "key@paris" in the same file; on that map t() prefers it, so every place
// name follows the map without the callers knowing. A map never borrows
// another map's wording, only the plain key.
// DC43: ?map=dubai is Downtown Dubai at sunset ("key@dubai").
export const map = pageMap();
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

// A manual choice: saved, then the same address on the language's path
// (/fr?map=paris&room=...#hash), so the map, a room link, every other
// parameter and the hash survive. Replaces the history entry like a reload.
export function setLang(code) {
  if (!isLang(code) || code === lang) return;
  try {
    localStorage.setItem(LANG_STORE, code);
  } catch {}
  location.replace(langHref(location.href, code));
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
