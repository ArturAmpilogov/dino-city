# Paris DC35 LIFE: paris-life.js

Owner: Claude, LIFE lane. File: `paris-life.js` only. No other source touched. No photos embedded; all geometry is original.

## Interface

`buildLife(scene, mobile)` returns `{ footprints, update(dt, camera, dino), root }`.
- `footprints`: `prepare()` rings from `footprint.js` with `h` (London fixed format). 11 total: 5 chalet rows (one ring per row), carousel disc (r 7.1, h 11.6), 3 lit firs.
- `update` reads `dino.position.x/z` or `{x, z}`, and accepts `camera` null.
- Named exports `CAROUSEL`, `FIR` (positions) for the other lanes.

## Layout (local metres)

| Item | Where |
|---|---|
| Two-tier carousel | centre (38, -9), r 6.2; gate and kiosk face the spawn |
| Hero lit fir | (42, 27), h 13.5, right of the tower sightline |
| Chalet rows | north x -27..27 z -17.5 (fronts +z); south x -27..30 z 67.8 (fronts -z); west x -25.5 z 8..32 (fronts +x) |
| Globe lamps | z -10 and z 61 promenades, (34/46, 37.5/59) at the bridge walk |
| Lit bare trees | forecourt edges, avoiding the river plinths and the arch |
| Champ de Mars village | 64 chalets in two blocks, z -30..26 and z 70..126, facing an aisle at x 187; lanterns, bulb strings across the aisle, lit trees along x 168 / 207, lit firs at (187, 28) and (187, 68). z 32..64 left clear |
| Shoppers | loops along the chalet fronts, around the carousel and fir, along the bridge walk (z 47..51, through the ARCH walkway), and the Champ aisles. They browse, face the stalls or the carousel, and scatter from the dinosaur |

Checked headless for both phone and desktop: no footprint enters x -6..30 z -4..36, the (10,10)→(245,48) sightline ±2 m, or the bridge mouth. All footprints stay inside the forecourt or the Champ de Mars zones. Lamps and trees are not footprints. Also kept clear: ARCH x 28..33 z 43..61, RIVER plinths x 48..56, TOWER x 212..278.

## Cost (measured)

| | phone | desktop |
|---|---|---|
| LIFE meshes (draws) | 12 meshes + 3 Points | same |
| LIFE indices, all built | 86 967 | 248 994 |
| LIFE indices visible in opening view (Champ crowd hidden past 90 m on phone) | ~81 k | not measured |
| Whole scene in play view (playwright, `?map=paris`) | 64 calls, 537 k | 93 calls, 861 k |
| Market / carousel / south / Champ / fir views | 73/602k, 60/487k, 55/484k, 43/367k, 51/474k | 101/925k, 87/806k, 82/800k, 67/590k, 75/804k |

Every bulb and halo is a Points vertex (no indices): 2.4 k on phone, 4.2 k on desktop. Horses bob, bulbs twinkle or chase, and shoppers walk, all in the vertex shader. The CPU writes one matrix and a gait vec2 per shopper. Phone chalets use detail 1 in front and detail 0 behind the camera and on the Champ de Mars. Baubles are points, and figures are 342 indices each.
Desktop market view reaches 925 k scene-wide, over the 900 k guide. The desktop budget is not set in the brief. If needed, the Champ de Mars chalets can drop to detail 0 on desktop too, which saves about 20 k.

## Photo references (viewed, not embedded)

| Source | Date | View | Used for |
|---|---|---|---|
| Sortir à Paris, "Village de Noël 2026 du Trocadéro", photos 1353044 and 1353083 (cdn.sortiraparis.com/images/1001/115998/…) | taken 14 Dec 2026, dusk (blue hour) | esplanade at the foot of the gardens, looking SE along the chalet row to the tower | chalet style: light pine walls, pale/white roofs, gable over the open front outlined with fir garland and warm bulbs, red bows, fairy lights on the counter, warm orange interiors; tall slim poles with white globe lamps; dark winter coats, berets, shopping bags |
| same set, photo 1353170 | 14 Dec 2026, night | from the lawns looking NW at the row below the Palais de Chaillot | row reads as a saw-tooth of lit gables (ridge runs front to back); people queueing along the counters |
| same set, photo 1353119 | 14 Dec 2026 | inside a stall | red curtains, wreath, baskets of sweets (summarised as lit interior and coloured goods) |
| eutouring.com "HD photograph of traditional carousel in Jardins du Trocadéro looking south west" | unknown | from the gardens toward the river | carousel next to the Warsaw fountain, at the foot of the gardens |
| Image captions in jimsteinhart.com "Carousels of France"; bonjourparis.com "9 Beautiful Carousels in Paris" (photo credited Wikimedia Commons user cstb) | unknown | from the Palais de Chaillot | two-level carousel with horses and a biplane on the upper deck |
| evous.fr, citizenkid.com "Village de Noël 2024 du Champ-de-Mars"; sortiraparis.com "2026 Christmas Market at the foot of the Eiffel Tower" | Dec 2024 (listing); 5 Dec 2026 – 3 Jan 2027 (announcement) | text, no photo used | Champ de Mars village of about 60 wooden chalets facing the tower → 64 chalets in two blocks |
| france-hotel-guide.com and bonjourparis.com guides to the Tuileries / Champs-Élysées lights | 2024–25 season | text | bare trees wrapped in warm-white LEDs (lit trees) |
| paris.fr "Une patinoire de glace au cœur des jardins du Trocadéro" | 5 Dec 2026 – 10 Jan 2027 | text | the rink is on the Trocadéro basins, which the GARDENS lane owns. Not built here; noted in `/private/tmp/paris35/LIFE.txt` |

Paris cast-iron lanterns with a ladder bar (Champ de Mars aisle) follow the city's standard lamp form. The reference is general knowledge, not a specific photo.

Not built because there was no supporting photo: snow, illuminated arches (the ARCH lane owns the gateway), and an ice rink in the forecourt.

## Not verified

- Collision feel when walking into the chalet rows and carousel in play. Footprints are registered, but I did not test them by walking the dinosaur.
- Shopper scatter was run headless (300 frames with a moving dino, no NaN) but not watched in the browser.
