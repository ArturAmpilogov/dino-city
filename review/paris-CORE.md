# Paris DC35 CORE: arena.js, game.js, london-physics.js

Claude, 2026-12-15. No commits, no deploy. Only the three owned files were edited; London and Yerevan paths are kept.

## What changed

- `london-physics.js`: exports `PARIS`, `RIVER_MAP` (London or Paris) and `MAP` ("paris"). The river, bridge, swim, jump-out, AI routing and dry-vehicle box rules now run on `RIVER_MAP`. The Eye (`stepEye`, `kickEye`) stays London only.
- `game.js`: river gameplay checks use `RIVER`. Paris dinosaur spawns at (10,10) facing the tower (heading atan2(235,38)). The minibus parks at (21.2, 22.0) on the forecourt. Eye stepping is London only. `switchMap` allowlist adds `paris`, so a guest on the wrong map reloads onto the host's map (map sent in world/slot/lobby messages). Vans are lifted by `groundAt` on terraces.
- `arena.js`:
  - `paris-map.json` and `paris-city.js` load through eager globs (a missing file falls back without crashing). `buildParis(scene, mobile)` provides footprints, clutter (hidden in District view), `blocksTree` and per-frame `update(dt, camera, dino)`.
  - `paris-tower/gardens/river/life.js` load through lazy globs. Each module's footprints go into `city.fixed`, and `update(dt, camera, dino)` runs every frame (dt is 0 while paused; RIVER also gets `{x, z, swimDepth}`). Errors are caught, and the first frame waits for all four modules.
  - GARDENS `height(x,z)` (or `gardenHeight`) becomes `groundAt`. It lifts the dinosaur, rollers, vans (via game.js) and the chase camera.
  - Yerevan props are off in Paris: New Year tree, sky beams, street-life, Yerevan parked roads and the tree-occlusion test. London props are off too: Eye logic, routemasters, cabs and London builders.
  - Lighting is a clear winter blue hour with no rain or snow. Procedural equirect sky: deep blue zenith, pale horizon band, apricot remnant toward local +z (real SW), warm city glow. Warm key light, blue/amber hemisphere fill, blue haze, exposure 1.14, dry street roughness.
  - Camera:
    - `towerShot` is the postcard: eye 52 m behind and 12 m up on the line from the tower, with the tower stacked above the dinosaur for portrait phones. The lobby preview uses it.
    - The play opening blends from the postcard into the chase. It holds up to 6 s or until the dinosaur moves or the view is touched.
    - The first chase yaw looks down the axis.
    - Landmark avoidance now covers Paris fixed footprints.

## References (lighting only; CORE models no geometry)

- Sunset in mid-December 2026 is about 16:54 (time.how/paris/sun, timeanddate). Blue hour is set at about 17:20, with the sun's azimuth near 233°. Photo dates: none used.
- The tower's golden lighting comes on within 10 min of dark, and it sparkles 5 min on the hour (toureiffel.paris/en/the-monument/lights, …/what-time-does-eiffel-tower-light-and-sparkle). TOWER owns the sparkle.

## Tests (375x812, DPR 2, headless Chrome, dev server, other lanes mid-edit)

- Paris boots. Solo dino round starts with spawn (10,10) and heading 1.41, and the rollers are placed on the open forecourt.
- Swim: (100,0) gives swimDepth 4 and lowers the body. Jump-out from (141,0) lands on the east bank at (152.9,1.9). From mid-river (100,0) nothing is in reach, so there is no jump, as designed.
- Vans cannot stand in the river (`valid(100,0,1.3)` is false) and can stand on the deck (`valid(100,48)` is true).
- `vite build` passes. London and Yerevan still boot and play.
- Draw calls and triangles. These were measured with the round already in play; the dinosaur was moved to each spot, so the frames are the preview pose:

| View | Calls | Triangles |
| --- | --- | --- |
| spawn | 68 | 199k |
| bridge | 45 | 145k |
| under tower | 43 | 138k |
| London play (same rig) | 75 | 278k |
| Yerevan play (same rig) | 54 | 168k |

  All views are under 100 calls and 900k indices. The numbers will change as WORLD, LIFE and GARDENS finish.
- Not tested: a live two-peer mismatched-map join (needs the PeerJS cloud). The code path is the same as London's, with the allowlist extended.

## Notes to other lanes

- LIFE: `paris-life.js` threw `mergeGeometries failed ... index attribute` and then `computeBoundingSphere of null` during my runs. CORE caught the error and skipped the module.
- Assets: `london-map.json`/`london-city.js` (existing) and `paris-map.json`/`paris-city.js` (eager) are in the main bundle for every map. Lazy-loading them would need top-level await, which the default Vite target rejects.
