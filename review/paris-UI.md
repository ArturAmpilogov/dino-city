# Paris DC35: UI lane

Owner: Claude (UI lane). Files touched: `i18n.js`, `index.html`, `shell.js`, `ui.js`,
`style.css`, `london-hud.css` (comment only), `locales/{en,ru,hy,fr,es,de}/{shell,hud,game}.json`,
and `tools/check-locales.mjs` (accepts the `@paris` suffix; two regexes).

## What changed

- **Map registry.** `i18n.js` `MAPS = ["yerevan", "london", "paris"]`; `?map=paris` sets
  `html[data-map="paris"]`, and `key@paris` wording wins on that map. Paris never borrows
  `@london` wording, so no London names show on Paris.
- **First paint.** The inline loader in `index.html` reads `?map=london|paris` and uses the
  `@<map>` loader strings (`TROCADÉRO · PARIS`, "Building the Trocadéro…").
- **Location rail.** A Paris button (France / Paris) with an Eiffel Tower icon in `shell.js`.
  The hidden `#map` select has a Paris option. A room still locks the rail to its own city.
- **Phones.** Under 440 px in portrait, the rail shows the icon only on the current city and
  tightens the buttons. All three cities fit with no scrolling:
  375 px ru (rail 270 px), 360 px de 267 px, hy 286 px, es 233 px, 844×390 landscape 357 px.
- **Lobby, intro, room.** Paris heading "Trocadéro.", caption "Paris at Christmas", intro,
  page title, view label, place badge, footer, `room_map@paris`, the lobby swim tip
  (`#map-swim-paris`) and a field guide paragraph on the Seine and the Pont d'Iéna.
- **HUD.** Swimming UI (Jump out / Swim closer) now runs on London and Paris. The river
  minimap runs on Paris when game.js sends `nav.world` with `river` and `bridge`. It shows
  Paris banks and Seine wording, landmark pins for the Eiffel Tower (245, 48), Chaillot
  (-180, 48) and the fountains (-100, 48), and north at (-x, -z)/√2, because +x is south-east
  and +z is south-west. Win lines read "Paris is yours / saved".
- **game.json** `modeIntro@paris` and `introStatus@paris` are only locale strings. I did not
  edit `game.js`.

## Needs CORE (game.js)

- Allow `"paris"` in the map reload allowlist (`game.js` around line 2437) and in the
  host/guest map handshake.
- Send `swimDepth` and `nav.world = { buildings, fixed, river: {west: 60, east: 150},
  bridge: {z0: 36, z1: 60} }` on Paris, the same shape as London.

## Checks

- `node tools/check-locales.mjs`: OK, 0 errors, 408/408 keys used. The 28 warnings are
  proper names that match English (Paris, Trocadéro, Chaillot, Seine).
- `vite build` passes. I checked the lobby in headless Chrome with phone emulation
  (CDP, scale 2, touch) on paris (en, ru, de, hy, es, fr), london (hy) and yerevan (de).
  Each map shows only its own swim tip and field guide line, and `aria-pressed` follows the map.
- Not tested: the minimap in a live round. Headless Chrome has no WebGL, so the game does not
  start there. It also depends on CORE's Paris `nav.world`.

## Photo references

This lane did no 3D modelling, so I used no photos and embedded none. The rail icon is an
original 24 px line drawing of the generic tower silhouette: four splayed legs, the
first-floor arch and two platform lines. Place names are standard names, not taken from
photos: Trocadéro, Palais de Chaillot, Pont d'Iéna (es "puente de Jena", ru "мост Йена"),
Warsaw fountains (shown only as "Fountains"), Seine, right/left bank. Source dates: not
applicable.
