# PARIS INFILL 37: BLOCKS

Claude, 2026-12-15. Files: `tools/paris_map.py`, `paris-map.json` only.

## Why the tower looked empty

1. `outline_of` kept the merged loop with the most nodes. For some blocks that was a courtyard,
   so a 458 m² block became a 29 m² sliver and was dropped as too small
   (for example the block between Bourdonnais and Allée Paul Deschanel at x 253..275).
2. A merged group was dropped whole when one parcel touched a hero box (the Seine x 35..175, the Champ).
   The quay-side blocks at x 175..200 were lost this way.
3. At the tower end, OSM puts the Champ gardens about 25 m wider than the game's tower grounds
   (z -38..134). That left bare paving between the grounds and the first streets.
   Bourdonnais and Suffren were measured with and without the river warp. Their positions
   (z -106 / 206) are true to OSM at scale 0.69, so the warp is not what stretched this.

## Fixes

- The loop with the largest area is kept. A group whose outline loses more than 15% of its
  parcels' area is emitted parcel by parcel.
- A group that reaches into a hero area is split into its parcels. A single parcel is clipped
  along the box side it crosses least, and kept if 35% of it survives.
- Tower-end pull, inside `warp()` so buildings, roads, greens and trees move together.
  It is full at x < 268, fades out by x 300 and fades in from the quay at x 158..176.
  - North-east: z -106..-38 maps piecewise (-106 → -106, -66 → -50, -38 → -38).
  - South-west: (134 → 134, 161 → 145, 206 → 206).
  - Bourdonnais and Suffren are the fixed points, so the avenues stay straight. Only the
    pedestrian Allée Paul Deschanel bends where it meets Élisée Reclus at x 290.
  - Street trees in the pulled bands that land on a carriageway are dropped. Trees elsewhere are untouched.
- Kerb trim: a building face that grazes a road ribbon is cut back to the kerb plus 0.3 m,
  if the cut keeps at least 75% of the block. Grazing overlaps went from 17 to 2; both are
  far west, outside the district.
- Sports pitches (Centre Émile Anthoine, Grenelle) are now green.

## Result

- Map: 336 buildings (was 308), 4345 outline vertices (was 4076, +6.6%), 205 roads, 38 greens, 1284 trees.
- Tower district: 56 buildings (was 43).
- The Champ box x 160..450 z -38..134 still has no building or road in it.
- Quai Branly is unchanged: x 168, broken z -42..138, so AVENUES' carriageway does not double it.
- Edge street alignment for AVENUES is in `/private/tmp/paris35/BLOCKS.txt`.
- Buildings are ordinary map buildings, so the existing destructible machinery applies.
  Draw calls are unchanged because city.js batches them.

Whole-scene numbers, measured with `match.cjs` while the other lanes were still editing
(calls / indices per frame):

| pose | desktop | phone |
|---|---|---|
| troca | 98 / 743k | 74 / 624k |
| quai | 76 / 579k | 60 / 481k |
| aerial | 69 / 546k | 45 / 425k |

All poses are inside the 100 / 900k limit. Screenshots are in `/private/tmp/paris35/BLOCKS/blocksD*.jpg` and `phone*.jpg`.
