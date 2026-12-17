#!/usr/bin/env node
// PLAYER-21 CHECK: locale completeness and agreement for every scope.
//
//   node tools/check-locales.mjs            check, print a report, exit 1 on errors
//   node tools/check-locales.mjs --json     the same findings as JSON
//   node tools/check-locales.mjs --strict   warnings fail the run too
//   node tools/check-locales.mjs --root <dir>  check another checkout
//
// Errors (exit 1):
//   - a language folder or a scope file missing in one of the five languages
//   - a file that is not UTF-8 (or has a BOM), not JSON, or not a flat
//     object of strings
//   - a scope or file name that is not lowercase, a key carrying its scope
//     prefix, a key missing from or extra to the English file
//   - an empty or whitespace-only string
//   - {placeholders} that differ from English (names or counts), or broken
//     braces such as "{count" or "{ count }"
//   - markup that differs from English (tag names and counts), unbalanced
//     tags, or a <script>/on*= attribute
//   - an em dash (the shared contract forbids them)
//   - a key used in source, t("scope.key") or data-i18n*="scope.key", that
//     no English file has
// Warnings (fail only with --strict):
//   - a non-English string identical to English (an untranslated copy),
//     unless it is a proper name, a key cap or a number
//   - ru/hy strings with letters but none of their own script
//   - leading/trailing spaces, doubled spaces, "..." instead of "…"
//   - English keys that no source file uses
//
// No dependencies: plain Node 18+.

import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// The supported languages (site-url.js LANGS; German was removed).
const LANGS = ["en", "ru", "hy", "fr", "es"];
const BASE = "en";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const rootArg = args.indexOf("--root");
const ROOT = rootArg >= 0 ? resolve(args[rootArg + 1]) : resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LOCALES = join(ROOT, "locales");

const errors = [],
  warnings = [];
const err = (where, msg) => errors.push({ where, msg });
const warn = (where, msg) => warnings.push({ where, msg });

// tools/locale-coverage.json: composed id families with their known values,
// and translations that are rightly identical to English (per language).
const COVERAGE_FILE = join(ROOT, "tools", "locale-coverage.json");
let coverage = { families: [], sameAsEnglish: {} };
if (existsSync(COVERAGE_FILE)) {
  try {
    coverage = { ...coverage, ...JSON.parse(readFileSync(COVERAGE_FILE, "utf8")) };
  } catch (e) {
    err("tools/locale-coverage.json", `invalid JSON: ${e.message}`);
  }
}


// The i18n.js placeholder grammar: {name} with \w+ names.
const PLACEHOLDER = /\{(\w+)\}/g;
const placeholders = (s) => [...s.matchAll(PLACEHOLDER)].map((m) => m[1]).sort();
const strayBraces = (s) => s.replace(PLACEHOLDER, "").match(/[{}]/g);
const TAG = /<\/?([a-zA-Z][\w-]*)\b[^>]*?(\/?)>/g;
const VOID = new Set(["br", "hr", "img", "wbr", "input"]);
function tags(s) {
  const list = [],
    stack = [];
  let balanced = true;
  for (const m of s.matchAll(TAG)) {
    const name = m[1].toLowerCase(),
      closing = m[0][1] === "/",
      self = m[2] === "/" || VOID.has(name);
    list.push((closing ? "/" : "") + name);
    if (self) continue;
    if (!closing) stack.push(name);
    else if (stack.pop() !== name) balanced = false;
  }
  return { list: list.sort(), balanced: balanced && !stack.length };
}
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// Strings that may legitimately read the same in every language.
const LETTER = /\p{L}/u;
const neutral = (raw) => {
  const s = raw.replace(PLACEHOLDER, "").replace(TAG, "").trim();
  return neutralText(s) || (s.match(/\p{L}/gu) ?? []).length <= 2 || /^\p{L}*(\p{L})\1{2,}[.…!]*$/iu.test(s); // units like "{count} m", a snore ("Zzzzzzz....", "Хррррр....")
};
const neutralText = (s) =>
  !LETTER.test(s) || // numbers, symbols, key caps like "⇧"
  /^[A-Z0-9 +\-/.:·×%]{1,6}$/.test(s) || // WASD, Esc, Space-style caps, units
  /^(OK|GPS|ID|Wi-?Fi|URL|PeerJS|LED|FPS|HUD|T\. rex|Dino City|SOS|Stop|Taxi|Minibus|Bus|Total|Score|Pause|Info|Menu|Max|Min|Solo|Points|Final)$/i.test(s);
const SCRIPT = { ru: /\p{Script=Cyrillic}/u, hy: /\p{Script=Armenian}/u };

const utf8 = new TextDecoder("utf-8", { fatal: true });
function load(file) {
  const where = relative(ROOT, file);
  let buf;
  try {
    buf = readFileSync(file);
  } catch (e) {
    err(where, `cannot read: ${e.message}`);
    return null;
  }
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) err(where, "starts with a UTF-8 BOM");
  let text;
  try {
    text = utf8.decode(buf);
  } catch {
    err(where, "not valid UTF-8");
    return null;
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    err(where, `invalid JSON: ${e.message}`);
    return null;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    err(where, "top level is not an object");
    return null;
  }
  for (const [k, v] of Object.entries(data))
    if (typeof v !== "string") err(`${where} ${k}`, `value is ${Array.isArray(v) ? "an array" : typeof v}, not a string (files must be flat)`);
  // JSON.parse keeps the last of duplicate keys silently: catch them.
  const seen = new Set();
  for (const m of text.matchAll(/[{,]\s*"((?:[^"\\]|\\.)*)"\s*:/g)) {
    if (seen.has(m[1])) err(`${where} ${m[1]}`, "duplicate key");
    seen.add(m[1]);
  }
  return data;
}

// 1. Discover languages and scopes.
if (!existsSync(LOCALES)) {
  err("locales/", "folder missing");
} else {
  for (const d of readdirSync(LOCALES)) {
    if (statSync(join(LOCALES, d)).isDirectory() && !LANGS.includes(d)) err(`locales/${d}`, `unexpected language folder (allowed: ${LANGS.join(" ")})`);
  }
}
const scopes = new Set();
for (const code of LANGS) {
  const dir = join(LOCALES, code);
  if (!existsSync(dir)) {
    if (existsSync(LOCALES)) err(`locales/${code}/`, "language folder missing");
    continue;
  }
  for (const f of readdirSync(dir)) {
    if (f.startsWith(".")) continue;
    if (!f.endsWith(".json")) {
      err(`locales/${code}/${f}`, "not a .json file");
      continue;
    }
    const scope = f.slice(0, -5);
    if (!/^[a-z][a-z0-9_-]*$/.test(scope)) err(`locales/${code}/${f}`, "scope name must be lowercase (a-z, 0-9, _ or -)");
    scopes.add(scope);
  }
}

// 2. Per scope: every language against English.
const english = {}; // scope -> keys
let keyCount = 0;
for (const scope of [...scopes].sort()) {
  const data = {};
  for (const code of LANGS) {
    const file = join(LOCALES, code, `${scope}.json`);
    if (!existsSync(file)) {
      err(`locales/${code}/${scope}.json`, `missing (scope "${scope}" exists in another language)`);
      continue;
    }
    data[code] = load(file);
  }
  const en = data[BASE];
  if (!en) continue;
  english[scope] = new Set(Object.keys(en));
  keyCount += english[scope].size;
  for (const code of LANGS) {
    const d = data[code];
    if (!d) continue;
    const where = `locales/${code}/${scope}.json`;
    for (const k of Object.keys(d)) {
      if (k.startsWith(scope + ".")) err(`${where} ${k}`, "key carries its scope prefix");
      if (!/^[A-Za-z0-9_.-]+(@london|@paris|@dubai)?$/.test(k)) err(`${where} ${k}`, "key has characters outside A-Z a-z 0-9 _ . - (plus an @london, @paris or @dubai map suffix)");
    }
    if (code !== BASE) {
      for (const k of Object.keys(en)) if (!Object.hasOwn(d, k)) err(`${where} ${k}`, "missing key");
      for (const k of Object.keys(d)) if (!Object.hasOwn(en, k)) err(`${where} ${k}`, "extra key (not in English)");
    }
    for (const [k, v] of Object.entries(d)) {
      if (typeof v !== "string") continue;
      const at = `${where} ${k}`;
      if (v.trim() === "") {
        err(at, "empty string");
        continue;
      }
      if (v.includes("—")) err(at, `em dash: ${JSON.stringify(v)}`);
      const stray = strayBraces(v);
      if (stray) err(at, `broken placeholder braces: ${JSON.stringify(v)}`);
      const tg = tags(v);
      if (!tg.balanced) err(at, `unbalanced markup: ${JSON.stringify(v)}`);
      if (/<script\b|\son\w+\s*=|javascript:/i.test(v)) err(at, "script or event handler in markup");
      if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f�]/.test(v)) err(at, "control or replacement character");
      if (v !== v.trim()) warn(at, "leading or trailing space");
      if (/ {2,}/.test(v)) warn(at, "doubled space");
      if (/\.\.\./.test(v) && !neutral(v)) warn(at, 'use "…" rather than "..."');
      if (code === BASE) continue;
      const base = en[k];
      if (typeof base !== "string") continue;
      const pe = placeholders(base),
        pv = placeholders(v);
      if (!same(pe, pv)) err(at, `placeholders {${pv.join("},{")}} differ from English {${pe.join("},{")}}`);
      const te = tags(base).list;
      if (!same(te, tg.list)) err(at, `markup <${tg.list.join("><")}> differs from English <${te.join("><")}>`);
      const sameOk = (coverage.sameAsEnglish?.[code] ?? []).includes(v);
      if (v === base && !neutral(v) && !sameOk) warn(at, `same as English: ${JSON.stringify(v)}`);
      const script = SCRIPT[code];
      if (script && /\p{L}/u.test(v.replace(PLACEHOLDER, "").replace(TAG, "")) && !script.test(v) && !neutral(v) && !sameOk)
        warn(at, `no ${code === "ru" ? "Cyrillic" : "Armenian"} letters: ${JSON.stringify(v)}`);
    }
  }
}

// 3. Keys used in source must exist in English; English keys should be used.
//
// Ids are read from calls of t() and of per-file aliases such as ui.js's
//   const h = (key, params) => t("hud." + key, params);
// The first argument of each call is parsed as JavaScript:
//   - a string literal, or a ternary of literals: each is an id, checked;
//   - a concatenation or template ("hud.why." + k, `role.${id}.name`): a
//     composed family. Its holes are filled with the string literals and
//     property names of the same file, and the matching English keys count
//     as used. tools/locale-coverage.json lists the families whose values
//     are known, and every listed id must exist (an error otherwise);
//   - a bare variable (i18n.js itself): skipped.
const SOURCE_SKIP = new Set(["node_modules", "dist", ".git", "locales", "public", "tools", "review"]);
const sources = [];
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    if (SOURCE_SKIP.has(f) || f.startsWith(".")) continue;
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(m?js|html)$/.test(f)) sources.push(p);
  }
})(ROOT);

// Reads one call argument starting at i: returns [text, index after it].
function readArg(text, i) {
  let depth = 0,
    start = i;
  const tmpl = []; // open template literals: the brace depth at each ${
  for (; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'") {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === "\\") i++;
      continue;
    }
    if (c === "`") {
      for (i++; i < text.length && text[i] !== "`"; i++) {
        if (text[i] === "\\") i++;
        else if (text[i] === "$" && text[i + 1] === "{") {
          // Skip the expression inside ${…} (one level of nesting is plenty).
          let d = 0;
          for (i += 2; i < text.length; i++) {
            if (text[i] === "{") d++;
            else if (text[i] === "}" && d-- === 0) break;
          }
        }
      }
      continue;
    }
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) {
      if (depth === 0) return [text.slice(start, i), i];
      depth--;
    } else if (c === "," && depth === 0) return [text.slice(start, i), i];
  }
  return [text.slice(start), i];
}
const STRING = /^\s*(["'])((?:[^"'\\]|\\.)*)\1\s*$/;
// Splits an expression at top-level "+" into literal text and holes.
function parts(expr) {
  expr = expr.trim();
  const tm = expr.match(/^`([^`]*)`$/);
  if (tm) {
    const out = [];
    let rest = tm[1];
    for (const m of rest.split(/(\$\{[^}]*\})/)) if (m) out.push(m.startsWith("${") ? null : m);
    return out;
  }
  const out = [];
  let depth = 0,
    from = 0,
    q = null;
  for (let i = 0; i <= expr.length; i++) {
    const c = expr[i];
    if (q) {
      if (c === "\\") i++;
      else if (c === q) q = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") q = c;
    else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if ((c === "+" && depth === 0) || i === expr.length) {
      const piece = expr.slice(from, i);
      const lit = piece.match(STRING);
      out.push(lit ? lit[2] : null);
      from = i + 1;
    }
  }
  return out;
}
const ID = /^[a-z][a-z0-9_-]*\.[A-Za-z0-9_.-]+$/;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const used = new Map(); // id -> first place
const mark = (id, place) => used.has(id) || used.set(id, place);
const calls = []; // literal-id calls and their param names
const families = []; // composed ids: { pattern, regex, place, candidates }
let variableCalls = 0;
for (const file of sources) {
  // Comments (examples in docs) blanked out, keeping line numbers.
  const blank = (m) => m.replace(/[^\n]/g, " ");
  let text = readFileSync(file, "utf8");
  text = file.endsWith(".html")
    ? text.replace(/<!--[\s\S]*?-->/g, blank)
    : text.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/(^|[^:"'`\\])\/\/[^\n]*/g, (m, pre) => pre + blank(m.slice(pre.length)));
  const rel = relative(ROOT, file);
  const lineOf = (i) => text.slice(0, i).split("\n").length;
  const note = (id, place) => used.has(id) || used.set(id, place);
  if (!file.endsWith(".html")) {
    // Aliases: NAME = (key, …) => t("scope." + key …) or t(`scope.${key}` …).
    const callers = new Map([["t", ""]]),
      skip = new Set();
    for (const m of text.matchAll(
      /(?:(?:const|let|var)\s+(\w+)\s*=\s*\(\s*(\w+)[^)]*\)\s*=>|function\s+(\w+)\s*\(\s*(\w+)[^)]*\)\s*\{\s*return)\s*(t\(\s*(?:(["'])([a-z][\w-]*\.)\6\s*\+\s*(\w+)|`([a-z][\w-]*\.)\$\{\s*(\w+)\s*\}`))/g,
    )) {
      const name = m[1] ?? m[3],
        param = m[2] ?? m[4];
      if ((m[8] ?? m[10]) !== param) continue;
      callers.set(name, m[7] ?? m[9]);
      skip.add(m.index + m[0].length - m[5].length);
    }
    // Every token a hole may take: string literals and property names.
    const candidates = new Set([
      ...[...text.matchAll(/(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)].map((m) => m[2]),
      ...[...text.matchAll(/(?:^|[{,\s])([A-Za-z_]\w*)\s*:/gm)].map((m) => m[1]),
    ]);
    const names = [...callers.keys()].map(escapeRe).join("|");
    for (const m of text.matchAll(new RegExp(`(?<![\\w.$])(${names})\\(`, "g"))) {
      if (skip.has(m.index)) continue;
      const prefix = callers.get(m[1]),
        place = `${rel}:${lineOf(m.index)}`;
      const [first, end] = readArg(text, m.index + m[0].length);
      if (!first.trim()) continue;
      let params = null;
      if (text[end] === ",") {
        const [second] = readArg(text, end + 1);
        const obj = second.trim().match(/^\{([^{}]*)\}$/);
        params = obj ? [...obj[1].matchAll(/(?:^|,)\s*(\w+)\s*(?=[:,]|$)/g)].map((x) => x[1]) : undefined; // undefined: not literal
      }
      const lit = first.match(STRING);
      if (lit) {
        const id = prefix + lit[2];
        note(id, place);
        calls.push({ id, names: params ?? [], literal: params !== undefined, place });
        continue;
      }
      const pieces = parts(first);
      if (pieces.length > 1 && pieces.some((p) => p !== null)) {
        const pattern = prefix + pieces.map((p) => (p === null ? "*" : p)).join("");
        if (!/^[a-z][\w-]*\./.test(pattern)) continue;
        const regex = new RegExp(`^${pieces.map((p) => (p === null ? "([\\w-]+)" : escapeRe(p))).join("").replace(/^/, escapeRe(prefix))}$`);
        families.push({ pattern, regex, place, candidates });
        continue;
      }
      // A ternary or ||/?? of literal ids: each literal in a result position
      // (not one being compared, as in a === "dino" ? "lose.dino" : …).
      const lits = [...first.matchAll(/(?:^|\?|:|\|\||\?\?)\s*(["'])((?:[^"'\\]|\\.)*)\1(?!\s*(?:===|!==|==|!=))/g)]
        .map((x) => prefix + x[2])
        .filter((id) => ID.test(id));
      if (lits.length) {
        for (const id of lits) {
          note(id, place);
          calls.push({ id, names: params ?? [], literal: params !== undefined, place });
        }
      } else variableCalls++;
    }
  }
  // data-i18n="id", data-i18n-html="id", data-i18n-attr="attr:id;attr:id".
  for (const m of text.matchAll(/data-i18n(?:-html)?=["']([^"']+)["']/g)) note(m[1], `${rel}:${lineOf(m.index)}`);
  for (const m of text.matchAll(/data-i18n-attr=["']([^"']+)["']/g))
    for (const pair of m[1].split(";")) {
      const id = pair.split(":")[1]?.trim();
      if (id) note(id, `${rel}:${lineOf(m.index)}`);
    }
}
// The loader's strings: vite.config.js copies the shell keys matching its
// LOADER_KEYS into the page, and index.html keeps an English fallback that
// must say the same as locales/en/shell.json.
try {
  const cfg = readFileSync(join(ROOT, "vite.config.js"), "utf8");
  const m = cfg.match(/LOADER_KEYS\s*=\s*\/((?:[^/\\\n]|\\.)+)\/([a-z]*)/);
  if (m && english.shell) {
    const re = new RegExp(m[1], m[2]);
    for (const k of english.shell) if (re.test(k)) mark(`shell.${k}`, "vite.config.js LOADER_KEYS");
  }
  const html = readFileSync(join(ROOT, "index.html"), "utf8");
  const en = html.match(/var EN = \{([\s\S]*?)\}/);
  const shellEn = JSON.parse(readFileSync(join(LOCALES, BASE, "shell.json"), "utf8"));
  if (en)
    for (const [, k, v] of en[1].matchAll(/(\w+):\s*"((?:[^"\\]|\\.)*)"/g)) {
      if (!Object.hasOwn(shellEn, k)) err("index.html loader EN", `"${k}" is not in locales/en/shell.json`);
      else if (JSON.parse(`"${v}"`) !== shellEn[k]) warn(`index.html loader EN ${k}`, `fallback differs from locales/en/shell.json: ${JSON.stringify(JSON.parse(`"${v}"`))} vs ${JSON.stringify(shellEn[k])}`);
    }
} catch {}
for (const [id, place] of used) {
  const dot = id.indexOf("."),
    scope = id.slice(0, dot),
    key = id.slice(dot + 1);
  if (!english[scope]) err(place, `uses "${id}" but locales/en/${scope}.json does not exist`);
  else if (!english[scope].has(key)) err(place, `uses "${id}", missing from locales/en/${scope}.json`);
}
const allIds = Object.entries(english).flatMap(([scope, keys]) => [...keys].map((k) => `${scope}.${k}`));
const isKnown = (id) => {
  const dot = id.indexOf(".");
  return !!english[id.slice(0, dot)]?.has(id.slice(dot + 1));
};

// Declared families: every combination must exist in English.
const declared = [];
for (const f of coverage.families ?? []) {
  const holes = [...f.ids.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  let ids = [f.ids];
  for (const hole of holes) {
    const values = f[hole];
    if (!Array.isArray(values) || !values.length) {
      err("tools/locale-coverage.json", `family "${f.ids}" has no values for {${hole}}`);
      ids = [];
      break;
    }
    ids = ids.flatMap((id) => values.map((v) => id.replace(`{${hole}}`, v)));
  }
  const missing = ids.filter((id) => !isKnown(id));
  for (const id of missing) err(`tools/locale-coverage.json ${f.ids}`, `"${id}" is missing from locales/en/${id.slice(0, id.indexOf("."))}.json`);
  for (const id of ids) if (isKnown(id)) mark(id, `family ${f.ids}`);
  declared.push({ ids: f.ids, count: ids.length, missing: missing.length, all: ids });
}

// Composed calls: keys whose holes match tokens of the same file count as
// used. A composed call no declared family covers and that matches no key
// is a real gap; one that matches keys only loosely is summarised.
const familySummary = [];
for (const f of families) {
  const loose = allIds.filter((id) => f.regex.test(id));
  const tight = loose.filter((id) => f.regex.exec(id).slice(1).every((v) => f.candidates.has(v)));
  const declaredHit = declared.find((d) => d.all.some((id) => f.regex.test(id)));
  const covered = tight.length ? tight : loose;
  for (const id of covered) mark(id, f.place);
  familySummary.push(`${f.pattern} ← ${f.place}: ${covered.length} key(s)${declaredHit ? ` (declared ${declaredHit.ids})` : ""}`);
  if (!loose.length) warn(f.place, `composed id "${f.pattern}" matches no English key`);
  else if (!declaredHit && !tight.length) warn(f.place, `composed id "${f.pattern}": hole values not found in the file; declare the family in tools/locale-coverage.json`);
}

// A literal call that passes no params, or literal params missing a
// placeholder, shows "{name}" to the player.
const englishText = {};
for (const scope of Object.keys(english)) {
  try {
    englishText[scope] = JSON.parse(readFileSync(join(LOCALES, BASE, `${scope}.json`), "utf8"));
  } catch {}
}
for (const c of calls) {
  if (!c.literal) continue;
  const dot = c.id.indexOf(".");
  const v = englishText[c.id.slice(0, dot)]?.[c.id.slice(dot + 1)];
  if (typeof v !== "string") continue;
  const missing = placeholders(v).filter((n) => !c.names.includes(n));
  if (missing.length) warn(c.place, `"${c.id}" is not given {${[...new Set(missing)].join("},{")}}`);
}
// LONDON29: "key@map" is the map's wording of "key" (i18n.js picks it on
// that map): it is used when its base key is, and the base must exist.
const MAP_VARIANT = /^(.+)@(london|paris|dubai)$/;
for (const id of allIds) {
  const m = id.match(MAP_VARIANT);
  if (!m) continue;
  if (!isKnown(m[1])) err(`locales/en/${id.slice(0, id.indexOf("."))}.json`, `"${id}" has no base key "${m[1]}"`);
  else if (used.has(m[1])) used.set(id, used.get(m[1]));
}
const unused = allIds.filter((id) => !used.has(id));
for (const id of unused) {
  const dot = id.indexOf(".");
  warn(`locales/en/${id.slice(0, dot)}.json ${id.slice(dot + 1)}`, "not used by any source file");
}
const dynamic = familySummary;

// 4. Report.
const failed = errors.length > 0 || (flag("--strict") && warnings.length > 0);
if (flag("--json")) {
  console.log(JSON.stringify({ ok: !failed, scopes: [...scopes].sort(), keys: keyCount, used: used.size, dynamic, errors, warnings }, null, 2));
} else {
  const group = (list) => {
    const by = new Map();
    for (const { where, msg } of list) {
      const file = where.split(" ")[0];
      by.has(file) || by.set(file, []);
      by.get(file).push(where.includes(" ") ? `${where.slice(file.length + 1)}: ${msg}` : msg);
    }
    for (const [file, lines] of by) {
      console.log(`  ${file}`);
      for (const l of lines.slice(0, 40)) console.log(`    ${l}`);
      if (lines.length > 40) console.log(`    … ${lines.length - 40} more`);
    }
  };
  console.log(`Locales: ${[...scopes].sort().join(", ") || "(none)"} × ${LANGS.join(" ")}; ${keyCount} English keys, ${allIds.length - unused.length} used in source.`);
  if (dynamic.length && !flag("--quiet")) console.log(`Composed ids:\n  ${dynamic.join("\n  ")}`);
  if (errors.length) {
    console.log(`\n${errors.length} error(s):`);
    group(errors);
  }
  if (warnings.length) {
    console.log(`\n${warnings.length} warning(s):`);
    group(warnings);
  }
  console.log(failed ? "\nFAIL" : "\nOK");
}
process.exit(failed ? 1 : 0);
