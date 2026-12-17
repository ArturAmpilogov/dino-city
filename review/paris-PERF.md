# Paris DC35 PERF (paris-life.js only)

Done after the LIFE lane finished (LIFE.log result line, 2026-12-15 00:03).
I changed only `paris-life.js`. The interface is unchanged: `buildLife(scene, mobile)` still returns `{ footprints, update, root }` with the same 11 footprints.

## Changes
- **LOD zones.** The forecourt and the Champ de Mars are each built twice: a near version and a cheap far version with the same layout. Each piece seeds its random numbers from its own position, so colours and branch angles match between the two. `update` shows one or the other by the camera's distance to the zone's ground rectangle (100 m desktop, 60 m phone, with ±6 m hysteresis). The far version drops pools, glazing meshes, signs, garlands, bows, bollards and lamp detail, and draws glows as sprites. It costs one to two fewer calls and about a third of the indices.
- **Shoppers.** There are now two instanced meshes, a near figure and a far figure, shared by both zones and refilled each frame by distance to the camera. Near is under 42 m desktop / 26 m phone. Far is under 150 m desktop / 90 m phone. Beyond that nobody is drawn. Each mesh's bounding sphere is fitted every frame.
- **Shadows.** No LIFE mesh casts shadows any more; the forecourt and carousel each cost a shadow-pass call. They still receive shadows.
- **Carousel.** The static plinth, bollards, kiosk and pool are merged into the forecourt zone, saving two calls. This also fixes the kiosk light, which used to turn with the ride. The horse body is now a 6×4 sphere, and the separate mane strip is gone.
- **Christmas fir** (no added calls). It now has two counter-wound lit gold ribbons and a larger star, both in the existing lights mesh. Bulbs and baubles are larger, and the dark tiers are lifted a little.

## Measured (browser, `profile.cjs` / `qa.cjs`, spawn play view, camera (-42,12,5))

| | LIFE calls / indices per frame | Whole scene |
|---|---|---|
| Desktop before (QA) | ~17 / ~313k (incl. 2 shadow-pass calls) | 96 / 945,110 |
| Desktop after | 11 / ~105k | 92 / 757,586 |
| Phone after | 8 / ~52.5k | 54 / 628,957 |

The whole-scene numbers also include other lanes' changes made in the meantime. LIFE alone saves about 6 calls and about 208k indices at the desktop spawn.

Desktop qa.cjs after: play 92/757k, bridge 75/638k, tower 67/574k, stairs 100/724k (most of that is gardens), west 67/476k, east 69/518k.

Headless, LIFE only, desktop calls / indices:

| View | Before | After |
|---|---|---|
| Play | 15 / 255k | 11 / 105k |
| Bridge | 15 / 255k | 11 / 120k |
| Tower | 15 / 255k | 10 / 105k |
| Market | 15 / 255k | 11 / 123k |

## Not done / limits
- The carousel ride mesh (16k desktop) stays the same at every distance. Giving it a far version would cost another mesh.
- The Champ de Mars near build on phone was already detail 0, so on phone its far version saves only about 13k.
