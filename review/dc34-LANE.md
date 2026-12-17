
## SIM (Claude, game.js + locales/*/game.json)

- `state.eyeLaunch`: round clock (s) at release, `null` before; set in `reset()` every round, rides in snapshots. Host-only (in `land()`).
- Trigger: any landing (jump or stomp) with `|x-153|<=9 && |z+45|<=17` (uses `london.EYE`). Walking never triggers.
- Once per round: +100 score, `eyeEscape` event (`pts,x,z`) then `score` event at the hub (floating points). Every peer: `audio.eyeEscape?.()` and toast `game.eyeEscape` (6 languages). The freeing landing does not also say "Missed".
- After launch: `kickEye` and `stepEye` stop (no more pushing/kicking the wheel); `eyeAngle` freezes at its last value.
- `showCombatEffects` view gets `eyeElapsed`: `null` before launch, else `max(0, effectsClock - eyeLaunch)` (smoothed clock on a guest, stops while paused).
- Also: London double-decker opening nudge is now `z - 2.9` (was `+2`): spawns at (-2.39, 6.53), fully in the opening frame.
- Checked headless (5197, one browser): walk-in no trigger; landing → launch 1.9 s, score 100; repeat stomps stay 100; elapsed 0→1.25 s then held on pause; toasts ru "Секрет! Колесо London Eye сорвалось · +100"; no page errors; check-locales OK.

## STATION (Claude, new london-station.js only)

- `buildStation(scene, mobile)` adds one Group `london-station` and returns it; static, visual only (no physics, no state, no update). arena.js already loads it London-only (INTEGRATE).
- From the photos: glass boarding pavilion x 157..162.5, z -64..-26 (white posts and mullions, green glass roof on white ribs running out as a canopy to x 156.35, timber booths, lit ceiling bars, belt queues, people); white drive platforms either side of the rim (land x 156.45..160.6, river x 145.4..149.55 over the pier, z -53.5..-36.5, deck y 7.2) on round columns with angular undersides, railings, yellow motor housings, arms and tyre bogies beside the rim, crew in hi-vis; a spiral stair and bridge on the walk side and a straight flight down to the pier; magenta ticket tent at (168.5, -21.5) with four belt-post lanes and a queue; blue boat-ticket boards, portal and timber kiosk at the gangway head; covered white lattice gangways (z -3 from the walk, z -22 from the pier) to a floating pontoon x 132..141, z -40..1 with a glazed waiting room, pink roof band, fenders, guide piles, lifebuoys and nav lights; Victorian lamp standards. Original geometry, no lettering or logos.
- Clear zones: nothing stands in x 149.8..156.3 under the rim (bogies stop at x 156.22 / 149.78; pods sweep 150.55..155.45), so the boarding strip and the wheel's runaway path to -z stay open. The ticket point and main gangway sit at z > -6, south of the rim's footprint. Nothing blocks the dinosaur (no collision added).
- Cost: 4 meshes (opaque + glass per land/river cluster), each frustum-culled whole, no textures, no shadow casting. Vertices: desktop 61.6k land + 16.9k river; phone 28.4k + 10.3k (fewer mullions, treads, lattice, people).
- Checked headless Chrome 1280x760 and 844x390 touch: no page errors; renders in /private/tmp/dc14/station34/ (d-*/p-*.jpg, script t.cjs).
- For others: none required. If SIM later adds collision for the platforms' columns, they stand at (159.2, -51/-39) and (146.8, -51/-39), r 0.55.

## INTEGRATE (arena.js only)
- `showCombatEffects` takes `view.eyeElapsed` (null, or seconds ≥ 0). Before the wheel breaks free, in the lobby and after `resetStreet()` it is null. It goes to `riverUpdate(dt, dino, eyeAngle, eyeElapsed)` as the fourth argument.
- `london-station.js` (`buildStation`, called once) and `london-boats.js` (`buildBoats`, which returns `update(dt, camera, dino)`) load in London only, through `import.meta.glob`. A missing file is skipped. Boats get dt 0 while paused, and an error in their update turns them off.
- Eye cutaway: shown only to the dinosaur's own player, within 90 m of the hub, when reduced motion is off.
  - The camera blends to (51, 49, -6), looking at (153, 32, -65), over 0..1 s, holds until 3.5 s, and is back on the chase by 4.7 s.
  - Responders and reduced-motion players stay on their chase view.
  - Nothing is locked: the chase yaw, which drives steering, keeps updating underneath.
  - Once the wheel has broken free, it stops counting as a camera obstacle. The A-frame legs still count.
- London dinosaur opening: the camera starts 1.45× further back, so the whole tree and the buses are in frame. It eases in to the close chase over 1.4 s once the dinosaur moves 2 m, the player touches the view, or 2.5 s pass. The stored zoom is unchanged.
- Checks (Vite 5229, headless Chrome), measured after the landing as the largest frame-to-frame change in camera movement:
  - opening: 0.33 m, against 0.23 m without the change;
  - Eye release: 0.19 m on desktop and 0.20 m on phone; the D key still steered the dinosaur during the cutaway;
  - a responder and reduced motion get no cutaway;
  - the production build passes.

## BOATS (Claude, new london-boats.js only)
- `buildBoats(scene, mobile)` returns `update(dt, camera, dino)` (INTEGRATE's hook calls it). Visual only.
- River buses: 30 m catamarans. Dark hulls with a coloured sheer band, a white saloon with lit glazing and silhouettes, a raked windscreen, a glazed wheelhouse with radar mast, roof canisters, aft deck with standing passengers.
- Sightseeing cruisers: 24 m. White hull with a coloured boot top, a glazed lower saloon, an open upper deck with benches, seated passengers and umbrellas, festoon bulbs, a wheelhouse forward.
- Both kinds: red, green, masthead and stern lights. Original geometry, no lettering.
- Water (2 instanced draws):
  - The wake shader draws Kelvin bow arms, hull spray, the stern wash (twin trails behind a catamaran), and animated broken foam with transverse ripples.
  - Additive streaks show the lights' reflections; the side lights show only on their own side.
- Lanes: Westminster Bridge's arches clear the water by about 1 m, so each reach runs closed loops. Boats keep to starboard and turn short of the piers (z 34..62) and again out of sight at the far end.
  - Cruisers use x 76/121, river buses x 90/107. Hulls stay within x 70..127, clear of the Eye pier and pontoon at x >= 130.
  - Boats slow for turns, follow the boat ahead, give way to any boat in their path, and never slide toward one alongside.
- Swimmer: never pushed. A boat steers aside (starboard on a tie), or brakes and waits; a last-resort stop covers closing in a turn.
- Measured (dev 5197; /private/tmp/dc14/boats34.cjs, boatsim34.cjs, boatsim34b.cjs; shots in /private/tmp/dc14/boats34/):
  - River view: +4 draws and +18k vertices on desktop; +1 draw and +1k vertices on phone (far level of detail).
  - `update` 0.011 ms on desktop, 0.003 ms on phone.
  - At most 6 draws; no shadow pass; phone 8 boats instead of 12, with fewer passengers and posts and shorter wakes.
  - Simulated 10 minutes: no hull overlap (closest 0.2 m), never near the bridge.
  - Swimmer placed in each boat's path: the hull always stays at least 10.3 m from its centre.
- Limits:
  - Only the local dinosaur is avoided, not other players' dinosaurs.
  - Boats themselves don't reflect in the river shader; their lights do, as streaks.
  - The wake follows the hull's heading, so it swings round in a U-turn instead of curving.
