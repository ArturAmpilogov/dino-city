# DC33 LIFE — London pedestrians (Request 29)

File: `london-life.js` (new, LIFE only). `buildLife(scene, mobile)` returns
`update(dt, camera, dino)`; RIDES' hook in arena.js (`londonLife`) already calls it
each frame. `dino` may be an Object3D or `{ x, z }`.

## References used
- /private/tmp/dc14/post32play.jpg, phone32play.jpg: empty pavements in the player view.
- Ie3F5-PZ2pQs4000.jpg (Queen's Walk by County Hall, Dec 2026): dense two-way crowd, dark
  winter coats, beanies, scarves, cream/camel accents, groups of 2–4.
- MzHM4YIs8NYs1150.jpg (rainy dusk walk): umbrellas over most groups, dark silhouettes.
- winter-market0.jpg / winter-light0.jpg: browsing crowds at chalet counters.
All geometry is original (primitives), no reference images in game.

## What it does
- ~890 people on desktop, ~440 on phones, in groups of 1–4, along authored pavement lines:
  spawn forecourt (round FESTIVE's fir outside its post ring, along the chalet fronts, the
  forecourt's west, Bridge Street and Whitehall edges; the middle left free), Whitehall's
  pavements, both bridge footways (y 0.1), Queen's Walk (river wall, round the Eye capsules,
  middle, County Hall facade), the winter market lane and both sides, FESTIVE's Jubilee,
  Westminster-forecourt and Belvedere Road chalets, Jubilee Gardens paths (on the mounds via
  `parkHeight`), Parliament Square paths.
- Figures: shoes, legs, long coat, sleeves, hands, scarf with tail, head, knit hat or hair,
  umbrella (55% of groups, wet-gloss canopies), shopping bags (more on the South Bank).
  Legs/arms/bag swing in the vertex shader from a per-instance gait phase; the umbrella arm
  is held up. Some stand in chatting/browsing groups.
- Dino: inside 22 m they run (up to ~4 m/s) along their pavement away from it and to the far
  edge; they calm past 34 m. Between ~22 and 42 m about a third stop, turn and film it
  (arm raised). Sim: dino walking down the market at 3.5 m/s, nobody within 8 m after 20 s.

## No walking through buildings or water
A 1 m grid is built at load from: london-map.json buildings and lakes, `HERO_BOXES`,
`WEST_FOOTPRINTS`, `BANK_FOOTPRINTS`, `FESTIVE_SPOTS`, the Thames off the two bridge footways,
the traffic carriageways (Whitehall x 42–53.6, Bridge St / Westminster Bridge Rd z 41.6–54.4),
BANK's glass pavilion, the Eye's low capsules and the dino ramp. Every lane sample is checked;
a wall or water ends the lane, street trees and posts are stepped round, and each sample's
half width is narrowed to what is clear on both sides. People only move inside these
corridors. Test: 600 sim steps with a fleeing crowd, 0 positions inside a wall or water.

## Budget (live `?map=london`, integrated tree)
| | desktop | phone |
|---|---|---|
| draw calls (LIFE) | 2 | 2 |
| figure vertices near / far | 708 / 126 | 708 / 126 |
| LOD caps near / far | 64 / 300 (≤ 83k) | 30 / 130 (≤ 37.6k) |
| LOD distance near / far | 58 / 230 m | 48 / 150 m |
| default play view drawn | 18 near + 152 far ≈ 32k | 0 + 66 far ≈ 8k |
| update CPU (all people + cull) | 0.11 ms | 0.05 ms |
| build | ~70 ms | ~70 ms |
Whole-frame play max: desktop 104 calls / 1.34M, phone 73 / 837k (other lanes' work included).
No shadows cast, frustum and distance culled every frame, nearest get the detailed figure.

## Uncertainties / coordination
- FESTIVE's posts and bike docks are not exported; their DC33 positions are copied into
  london-life.js (`posts`, dock rects). If FESTIVE moves them, update those lines (or export them).
- BANK lamp posts, benches and street-furniture.js bollards have no outlines; lanes are
  placed between them by eye (inland Eye lamps x 163.5, facade globes x 174.8).
- Rollers and traffic do not block pedestrians (they flee only the dinosaur).
- london-river.js returned HTTP 500 from Vite during one phone run (EYE lane mid-edit, not LIFE).
