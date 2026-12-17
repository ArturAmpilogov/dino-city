import { existsSync, readFileSync, readdirSync } from "node:fs";

// PLAYER-21 CORE: the loader paints with the first byte of index.html, long
// before the game bundle (and i18n.js) arrives. So its few strings are
// copied from locales/<lang>/shell.json into the page at build time (and on
// every dev request), where the inline loader script picks the language.
// The locale files stay the only source; nothing else changes in the build.
const LOADER_KEYS = /^(title|loader_)/;

function loaderStrings() {
  const dir = new URL("./locales/", import.meta.url),
    out = {};
  if (!existsSync(dir)) return out;
  for (const code of readdirSync(dir)) {
    const file = new URL(`${code}/shell.json`, dir);
    if (!/^[a-z]{2}$/.test(code) || !existsSync(file)) continue;
    try {
      const all = JSON.parse(readFileSync(file, "utf8")),
        pick = {};
      for (const [k, v] of Object.entries(all)) if (LOADER_KEYS.test(k) && typeof v === "string") pick[k] = v;
      out[code] = pick;
    } catch {
      // A file another lane is still writing: English covers it.
    }
  }
  return out;
}

// LANG-URL: site-url.js is the one source of the language and map rules.
// The game imports it as a module; the loader, which runs before any module,
// gets the same file inlined as a classic script exposing window.__dcSite.
// The file keeps to top-level `export const` / `export function` (see its
// header), so dropping the keyword is enough to make it a plain script.
function siteUrlScript() {
  const src = readFileSync(new URL("./site-url.js", import.meta.url), "utf8");
  const names = [...src.matchAll(/^export (?:const|function) (\w+)/gm)].map((m) => m[1]);
  if (/^\s*(import|export)\b(?! (?:const|function) )/m.test(src))
    throw new Error("site-url.js must use only top-level export const/function and no imports");
  const body = src.replace(/^export (const|function) /gm, "$1 ");
  const js = `window.__dcSite = (function () {\n${body}\nreturn { ${names.join(", ")} };\n})();`;
  return `<script>${js.replace(/<\//g, "<\\/")}</script>`;
}

export default {
  plugins: [
    {
      name: "dc-loader-l10n",
      transformIndexHtml(html) {
        const json = JSON.stringify(loaderStrings()).replace(/</g, "\\u003c");
        return html
          .replace("<!--dc-site-url-->", siteUrlScript)
          .replace(
            "<!--dc-loader-l10n-->",
            `<script type="application/json" id="dc-loader-l10n">${json}</script>`,
          );
      },
    },
  ],
};
