# Paris DC35 WORLD (Claude)

Files: `tools/paris_map.py`, `paris-map.json`, `paris-city.js`, `city.js` (Paris branches only). No hero builder imported. The notes link to photos and do not embed any.

## Map data

- OpenStreetMap API 0.6 `map` calls, fetched 2026-12-14: 4 x 4 tiles of 0.0045° lat x 0.0070° lon over lat 48.8510..48.8690, lon 2.2780..2.3060. Data © OpenStreetMap contributors, ODbL. Raw tiles are in `/private/tmp/paris35/WORLD/osm` and are not checked in.
- Command: `python3 tools/paris_map.py <dir with t*.osm>`
- Plan: a similarity transform maps the Trocadéro parvis (48.86205, 2.28850) to (-180, 48) and the Eiffel Tower (48.85826, 2.29450, way 5013364) to (245, 48). The scale is about 0.69 and +z points south-west. A thin-plate spline then straightens the Seine through these points:
  - Pont d'Iéna abutments (way 184263889) to x 60 and x 150 on z 48.
  - Passerelle Debilly to (105, -262).
  - Pont de Bir-Hakeim to (105, 425).
  - A ring of identity anchors at 900 m keeps the warp local.
- Buildings: OSM Paris is cadastral parcels. In reach there are 813 parcels. Parcels that share an edge, have a similar level count and the same civic/plain class merge into groups of up to 600 m², so each block reads as one continuous frontage. That gives **308 buildings** (305 `haussmann`, 3 `modern`) and 4.1k outline vertices (London: 484 buildings, 6.9k).
  - Heights: walls end below the mansard (OSM levels − 1), at 4.6 + 3.05 per storey, × 0.8.
- Buildings, roads and lawns are left out of:
  - the gardens: x -255..32, z -105..201
  - the Seine plus quays: x 35..175, all z
  - the Champ and the tower's grounds: x 160..450, z -38..134
  - the forecourt: x -30..50, z -20..72
- Quays are drawn straight at x 42 and x 168, with breaks at the forecourt and the tower's grounds.
- Trees: OSM street trees, thinned to one per 5.5 m (1333 trees). `tidyParisMap` adds the Champ allées.

## city.js

- `export const PARIS` (`?map=paris`). The Paris data is tidied by `tidyParisMap`.
- The ground disc has the Seine cut out of x 60..150, as in London. Pavements are a warmer grey. There is no Yerevan rug. The fountains get no data. The lit festive window shader is shared with London.
- New `haussmann` style:
  - Lutetian limestone tones, a 5.2 m ground floor plus entresol with shopfronts, 2.9 m bays.
  - French windows on every floor, with iron guard rails.
  - **Continuous wrought-iron balconies on the 2nd and top wall floors.** On rich fronts the balusters are every 0.55 m; otherwise every 1.6 m.
- **Mansard**:
  - A stone cornice ledge, then a steep zinc brisis (up to 3.3 m) set back up to 1.5 m, a lead roll at the break, and a shallow terrasson.
  - Insets shrink on narrow or odd outlines, so rings never invert.
  - Stone dormers sit over the bays on relief (tier ≥ 1) fronts only. Each has lit glazing. Tier 2 dormers also get a zinc gable and a guard rail. Phones get every other dormer.
  - Party-wall chimney stacks in buff render with a stone capping and terracotta pots. Pots only appear on buildings that have relief fronts. Phones get 1–3 stacks and one pot per stack.
- Cost: the city batch measured 514k indices on desktop and 399k on phone. Both figures include every LOD version and are not per-frame. London's batch is 1.0M on desktop.

## paris-city.js: `buildParis(scene, mobile)`

Returns `{ root, footprints: [], clutter, blocksTree, update(dt, camera, dino) }`.

The Champ de Mars layout, x 272..452 z -36..132:
- Two central lawns (z 16..80) with rounded ends and stone kerbs, split by the Avenue Joseph-Bouvard crossing.
- Outer lawns with groves.
- Stabilised-sand walks.
- Plane allées at z -2/8 and 88/98, spaced 10 m so arena.js keeps both rows.
- Low green hoop fences on desktop only (an estimated ~35k indices after cutting, down from a measured 101k; none on phones, measured 0).
- 36 cast-iron lanterns with warm glass and an additive halo draw. The lanterns flicker slightly; this is off under reduced motion.
- Green benches.
- A far ring of cream Haussmann blocks with lit windows and zinc mansard frustums, beyond the round. There are two instanced draws, and the river is kept open.

`blocksTree` keeps street trees out of the hero boxes and the central lawns.

## References (sources, dates, angles, details used)

| id | source | date | view | used for |
|---|---|---|---|---|
| P-HAUS1 | [Galeries Lafayette Haussmann: Haussmannian architecture](https://haussmann.galerieslafayette.com/en/haussmannian-architecture/) | unknown | street, frontal | zinc mansard, dormers in the brisis (former servants' rooms), stone dormers |
| P-HAUS2 | [Sortir à Paris: how to recognise Haussmann architecture](https://www.sortiraparis.com/en/what-to-visit-in-paris/history-heritage/articles/299078-haussmann-architecture-how-to-recognize-it-a-brief-history-of-these-cult-buildings) | unknown | street | continuous balconies on 2nd and 5th floors, tall French windows, cut blond stone, sculpted cornice |
| P-HAUS3 | [Homeselect: Haussmann and post-Haussmann style](https://homeselect.paris/en/blog/style-haussmannien-post-haussmannien/) | unknown | street, oblique | the 2nd-floor balcony is the richest, the 5th-floor one is plainer and runs the full length |
| P-ROOF | [Mansard roof (Wikipedia)](https://wikipedia.com/wiki/Mansard) | unknown | roofline | brisis/terrasson split, steep lower slope |
| P-CHAMP1 | [Champ de Mars (Wikipedia)](https://Www.Wikipedia.org/wiki/Champ-de-Mars) | unknown | aerial | long central lawns on the axis, allées either side |
| P-CHAMP2 | [Autodesk: Eiffel Tower park plan (GP+B)](https://www.autodesk.com/design-make/articles/eiffel-tower-park) | 2019–2022 renderings | aerial | lawns, axis promenade; renderings only, not built fact |
| P-CHAMP3 | [Sortir à Paris: redevelopment started, excluding the Champ-de-Mars](https://sortiraparis.com/en/news/in-paris/articles/270950-paris-the-eiffel-tower-s-redevelopment-project-has-started-excluding-the-champ-de-mars) | 2022 | – | kept the historic Champ layout (lawns and allées), not the renderings |
| P-GPE | [Sortir à Paris: Grand Palais Éphémère dismantling](https://www.sortiraparis.com/en/news/in-paris/articles/322287-grand-palais-ephemere-in-paris-dismantling-delayed-until-april-at-the-latest) | early 2025 | – | the temporary hall is not drawn (due out by April 2025) |

Not covered by these sources:
- I found **no dated recent (2025–2026) photo of the Champ de Mars in winter**, so its current state is unconfirmed. The allées, lanterns, benches and hoop fences follow the long-standing layout, but the details of the lanterns and hoops are from general Paris park furniture, not from a specific photo.
- Chimney pots are general Paris roofscape, with no cited photo.
- Christmas and stair details are other lanes' work. WORLD adds no festive props of its own beyond the shared lit-window shader.

## Open points for CORE

- `groundAt` stays flat in Paris; CORE adds the gardens' rise.
- Buildings past x < -255 sit at y 0. If GARDENS' plateau extends there, the two will need to meet.
- `paris.footprints` is empty: the city blocks collide through `city.js` as usual.
