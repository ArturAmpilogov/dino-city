# Paris DC35 ARCH: Trocadéro winter market entrance

File: `paris-arch.js`, `export function buildArch(scene, mobile)` returning `{ footprints, update(dt, camera, dino), root }` (CORE interface). Not wired yet; the integration pass calls it. No other source files were touched.

## Photo references (inspected, not embedded)

Source: Sortiraparis, "Village d'hiver du Trocadéro 2026: patinoire, chalets gourmands et vue sur la tour Eiffel, notre avis", report dated 14 December 2026. Exact capture times are unknown (file names suggest the night of 13/14 December 2026).
https://www.sortiraparis.com/actualites/noel-et-fetes/articles/359053-village-d-hiver-du-trocadero-2026-patinoire-chalets-gourmands-et-vue-sur-la-tour-eiffel-notre-avis

| Photo | Angle | Used for |
| --- | --- | --- |
| 1353065 | Night, at eye level from the tower side, looking at the entrance towards the Palais de Chaillot | Overall proportions (about 1.6:1), square box-truss legs and header, hanging framed panel with "Joyeuses Fêtes" script and a snowflake, a shooting star and dangling strands in each top corner, red bows about a third of the way up the legs, red ribbon spiralling down to the ground, potted firs in timber crates by the feet, floodlight cans on the header |
| 1353179 | Night, from inside the market looking out towards the tower | Back face: "Bonnes Fêtes" script with two stars; bows and spirals on that face too |
| 1353089 | Blue hour, close to the left leg looking at the tower | Truss lacing at close range, bow shape and tails, ribbon pitch, star strand shape, panel grid bars |
| 1353107 | Blue hour, wide view over the market walk towards the tower | Placement across the walk with chalets on one side, blue-hour sky tone |
| 1353044 | Blue hour, along the chalet walk towards the tower | Walk width and the white-lit chalet scale next to it |

## What was built (original geometry)

- Plane x = 30 across the walk, centred on z = 52, 15 m wide (z 44.5..59.5), 9 m tall, ground y 0.
- 0.5 m square aluminium box truss: four chords plus zig-zag lacing on every face (0.5 m bays on desktop, 0.9 m on phones), corner blocks, ballast plates, six floodlight cans with lit lenses. A per-vertex emissive keeps the truss bright white at blue hour, as in the photos.
- Panel 6.6 x 1.9 m hung under the header on two rods, a white bar frame split into four cells. The neon is a canvas atlas drawn at load: handwritten "Joyeuses Fêtes" and a snowflake face +x (the bridge); "Bonnes Fêtes" and two stars face -x (the spawn forecourt). Each face is a one-sided quad, so neither reads mirrored. Colour 1.9 with tone mapping off, so it blooms brilliant white.
- A five-point neon star in each inner top corner with a halo, and 6 strands (4 on phones) of twinkling beads hanging towards the legs.
- On both faces of each leg, a red bow (two loops, a knot and two tails) at 3.7 m, and a red ribbon spiralling down the leg 4.5 turns to 0.45 m.
- Two small firs (about 2.6 m) in banded timber crates on the bridge side at (31.6, 46.3) and (31.6, 57.7).
- An additive pool of floodlight on the paving under the portal.

## Clearances and collision

- Footprints: only the two legs (0.7 m squares, h 9). The firs, panel and bows do not collide. The walk between the legs (z 46.9..57.1) is open; headroom is 6.2 m under the panel and 8.5 m elsewhere.
- LIFE.txt: lamps sit on z 34 and z 62, the chalet rows at z -19..-11 and z 63..71, and the small trees at x 34..48. The arch (z 44.5..59.5) and the firs (x ≤ 32.2) avoid all of them. The sightline (10,10)→(245,48) crosses x = 30 near z 13, well clear. The path band z 36..60 to the bridge stays open.
- An interface note for the other lanes is in `/private/tmp/paris35/ARCH.txt`. It asks LIFE to keep obstacles out of x 28..33, z 43..61.

## Cost (measured with three.js geometry counts, node script in /private/tmp/paris35/ARCH/count.mjs)

| | solid | lights | glow | total indices | draw calls |
| --- | --- | --- | --- | --- | --- |
| Phone | 6,516 | 1,848 | 72 | 8,436 | 3 |
| Desktop | 11,400 | 5,736 | 72 | 17,208 | 3 |

No shadow casting (no extra shadow draws). `update` advances the twinkle and hides the whole arch beyond 200 m on phones (260 m on desktop) from the camera.

## Checked

- A standalone render (scratch page, both faces and a close leg view) shows the greetings reading correctly from each side, the ribbon facing outwards and the lights blooming. Screenshots are in `/private/tmp/paris35/ARCH/`.
- `vite build` passes. The module is not imported yet, so the in-game test waits for integration.

## Caveat

The script font comes from the device (`Snell Roundhand`, `Segoe Script`, `Brush Script MT`, `Dancing Script`, then generic `cursive`). The handwriting changes a little between iOS, Android and desktop, but it is always a script face.
