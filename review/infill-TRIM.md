# PARIS INFILL 37 TRIM

Files: paris-arch.js, paris-base.js (one material flag), paris-city.js Champ de Mars props. Nothing else touched.

## Changes

- paris-base.js: `glowMat.forceSinglePass = true`. The transparent double-sided lights were drawn twice (back, then front). They are flat, non-intersecting layers, so one pass is enough. -1 call wherever the base is in view, near or far.
- paris-arch.js: the gateway's three draws stop at 145 m (135 m phone) instead of 260 m (200 m). Past that distance it is a few pixels inside the fog.
- paris-city.js, Champ props:
  - The Bouvard asphalt is merged into the kerb mesh with vertex colours. -1 call, same look.
  - Lamp iron and glass are one instanced draw. A per-vertex `em` gives the glass the warm emissive and no metalness. The flicker runs through a uniform. The glass faces outwards only; the frame and cap close its ends. -1 call.
  - Lamp LOD: more than 90 m (60 m phone) from the lamp rows, a coarse post, cap and lantern (120 indices) replace the casting (492). The far lamps also stop casting shadows (-1 shadow call, -13k shadow indices).
  - Hoops (41k indices) and benches sit in a `paris-champ-near` group that is drawn only within 80 m (55 m phone) of the lawns. Their own `visible` flag still belongs to the District view clutter switch. -2 calls.
  - The halos stay (1 draw, 28 points) so the distant lamps still glow.

## Measured (district.cjs copy, port 5235, Chrome desktop 1100x650)

Quay view: dino at x196 z57, camera orbited to x161 z53, looking +x at the tower and Champ.

| | calls | indices |
|---|---|---|
| before | 80 | 706k |
| after | 74 | 638k |

That is -6 calls and -68k indices in this view, plus 1 shadow-pass call and 13k shadow indices. The baseline was taken in the same session, but parallel edits shift the totals between runs. QA's 101/854k came from a later tree. Phone, same pose: 46 calls, 441k. No page or shader errors on desktop or phone.

Near look is unchanged at x370 (hoops, benches, lit lanterns, dark Bouvard asphalt).

Not done: the pool glow is `paris-life-champ-pools` (paris-life.js), outside this lane.
