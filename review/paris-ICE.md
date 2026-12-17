# Paris DC35 ICE: Warsaw basin ice rink (paris-gardens.js, basin only)

## Sources

| Source | Date | What it shows | Used for |
|---|---|---|---|
| paris.fr event page, https://www.paris.fr/evenements/une-patinoire-de-glace-au-coeur-des-jardins-du-trocadero-128497 | December 2026 event (verified by the owner; not re-fetched in this session) | An ice rink in the Trocadéro gardens | Placing the rink on the Warsaw basin |
| Sortiraparis winter village report, https://www.sortiraparis.com/actualites/noel-et-fetes/articles/359053-village-d-hiver-du-trocadero-2026-patinoire-chalets-gourmands-et-vue-sur-la-tour-eiffel-notre-avis | Article 14 December 2026; photo capture times unknown | Text describes the rink, chalets and the tower view | Overall arrangement |
| Local copy /private/tmp/paris35/1353107-village-de-noel-2026-du-trocadero.jpg (Sortiraparis) | Blue hour, date unknown, probably the week of 14 December 2026 | Looking east down the gardens axis toward the lit tower. Low white structures lined with warm white light strings on the left, white lit edges and barriers along the path, warm chalets on the right | Warm white light lines along white barrier tops, cool blue-hour palette, golden tower glow on wet/glossy surfaces |

No photo was embedded or traced. All geometry is original.

## What was built

- **Ice surface.** The basin water quad now carries a pale blue-white vertex tint in the existing water draw (`vertexColors` on the same glossy material). The terrace pool and the seven cascade pools keep the old dark water colour exactly.
- **Boards.** White boards 1.05 m tall just inside the stone rim, closed at both ends. They go in the existing `centre-leaf` draw.
- **Lights.** A warm white light line on each rail top and a second line along the inner face just under the rail, in the existing `centre-lit` draw.
- **Entrances.** Each long side has a 3.6 m gap at x = -75 facing the garden paths, with lit gate posts.
- **Skate marks.** Frosty loops where the crowd circles, plus two small figure loops near the middle, in the existing `centre-lit` draw. They are only on the near LOD level on phones.
- **Golden tower reflection.** The existing streak is a little wider (3.8 m half-width), slightly less saturated and scrolls more slowly, so it reads as a soft smear on ice.
- **Skaters.** 18 on desktop and 12 on phones skate counter-clockwise on oval lanes, with leg push strokes and a mix of winter coats and hats. They are one merged mesh rewritten on the CPU each frame and hidden beyond 140 m (95 m on phones).
- **Removed.** The bronze cannon nozzles in the basin (30 beams) now sit under the rink deck, so they are no longer drawn.

## Cost (headless count)

| | desktop (L0) | phone (L1) |
|---|---|---|
| Skaters (new draw) | 2 700 | 1 800 |
| Boards, lights, marks (existing draws) | about 1 060 | about 730 |
| Nozzles removed | -1 080 | -1 080 |
| Extra indices, gross / net | about 3 760 / 2 680 | about 2 530 / 1 450 |
| Extra calls | 1 | 1 |

Water is still 54 indices. Gardens total: 14 draws.

## Uncertainty

- Rink outline, board style and light colour come from the sources above and are not confirmed against a direct rink photo. The evidence photo shows lit white edges, not the ice itself.
- Real rink size and exact position in the gardens are not confirmed. The rink fills the basin as the owner's request specified.
- The skater count and speeds are a design choice, not taken from a source.

## Not changed

No footprints or terrain height and no gameplay change. The cascade pools and terrace pool are untouched, and so are the TERRACE market and everything outside the basin and the water draw. `update(dt, camera)` now also takes the camera, and works with none.
