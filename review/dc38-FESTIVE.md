# DC38 FESTIVE (Request 22, DC38), London only

File: `london-festive.js` only.

## Contract

Each of the 21 festive chalets has one prepared fixed footprint, as before. It is still pushed into `buildLondon`'s footprints, and from there into `city.fixed`. Each footprint now also carries:

- `kioskId`: `"f0"` … `"f20"`, deterministic, in build order:

  | IDs | Market | Chalets |
  |---|---|---|
  | f0–f4 | Main market (spawn forecourt) | north row, x 5.5 … 33 |
  | f5–f7 | Main market (spawn forecourt) | Embankment side, z -26, -19.6, -13.2 |
  | f8–f13 | Queen's Walk | x 172.6, z -150 … -108.2 |
  | f14–f16 | East bank brick block | — |
  | f17–f20 | Westminster forecourt | x -5 |

- `setSmashed(on)`: visuals only.
  - `true` hides the whole stall: timber, roof, goods, shelves, gable wreaths, eave garland and its bulbs, counter and interior lights, and the glow pool in front. It shows low debris in its place: a split deck, the stump of the back wall, corner post stumps, scattered boards, a fallen roof panel and dropped goods.
  - `false` restores the stall.

  It does not touch collision. SIM removes the footprint from collision and calls this method.

The firs keep their footprints with no `kioskId`, so they are not kiosks. Posts, strings and bike docks are unchanged and stay standing.

## How

Every vertex in a market's three merged meshes has a `kid` attribute:

- the stall index + 1 for a chalet's parts;
- −(index + 1) for its debris;
- 0 for everything else.

One shared `uSmash` uniform holds the flags, packed as 12 vec4s for up to 48 stalls. The vertex shader collapses the vertices of a smashed stall and, for its debris, the vertices of a stall that is not smashed.

As a result there are no per-stall draw calls and no rebuilds. Draw calls stay at three per market. Distance culling (LOD), the phone simplifications and the twinkle are unchanged. The chalets cast no shadows, as before.

The debris uses its own random stream, so the standing stalls look exactly as they did. It adds about 0.6k indices per stall, about 5k for the main market.

## Checked

In `/private/tmp/dc14/38-FESTIVE/`, using `__arena.city.fixed` to call `setSmashed(true)` on f0–f2, f5 and f8–f10:

- `desknear.jpg`: the main market.
- `deskwalk.jpg`: the Queen's Walk.

The other stalls, the firs and the lights were unaffected.
