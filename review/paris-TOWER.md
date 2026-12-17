# Paris DC35: TOWER lane (paris-tower.js)

Claude, 2026-12-14/15. Scope: `paris-tower.js` only. This file records the references, the decisions taken from them, the interface and the numbers. No photos are embedded or copied. All geometry and textures are original and generated in code.

## Interface

```js
import { buildTower, TOWER } from "./paris-tower.js";
const tower = buildTower(scene, mobile); // { footprints, update(dt, camera, dino), group, stats, dispose }
```

- Centre (245, 48), axes aligned, 60 m square base, antenna tip at y 155.
- `footprints`: four `prepare()` squares, one per masonry foot, `{ h: 27, name: "paris-tower-leg" }`:
  x 215..228.5 / 261.5..275 by z 18..31.5 / 64.5..78. `h` is the first-floor deck height, so the camera treats the pillars as tall.
- Walkable centre: x 228.5..261.5, z 31.5..64.5 is empty at ground level. The underside of the first floor is at about y 23.7 (deck girders), and the arch keystones are at y 23.6.
- Nothing is built outside x 215..275, z 18..78, except the beacon beams, which are unlit additive geometry.
- No scene lights. The gold is emissive in the tower's own shader, so CORE's lighting does not have to light the tower.
- `update(dt)` drives the sparkle (10 s in every 60 s, first one 8 s after load), the beacon rotation and four lift cabins. `camera` and `dino` are accepted but not used.
- The same notes were published early in `/private/tmp/paris35/TOWER.txt`.

## References used (consulted, not copied)

| Source | Date | View / content | Used for |
|---|---|---|---|
| [toureiffel.paris: Key figures](https://www.toureiffel.paris/en/the-monument/key-figures) | live page, consulted 2026-12-14 | official figures | lift counts (5 from the esplanade to floor 2, 2×2 duo-lifts from floor 2 to the top), platform heights |
| [Eiffel Tower press kit, July 2024 (PDF)](https://sete.toureiffel.paris/sites/default/files/2024-07/The%20Eiffel%20Tower%20Press%20Kit%20-%20July%202024.pdf) | 2024-07 | operator facts | 345 steps esplanade to floor 1, 359 from floor 1 to floor 2 (sets how many flights there are), stair pillar |
| [Structurae: Eiffel Tower](https://structurae.net/en/structures/20000021) | unknown | technical data | platform 1 at 57.63 m, platform 2 at 115.73 m, top at 276 m, 125 m base |
| [Grace's Guide: Eiffel Tower](https://www.gracesguide.co.uk/Eiffel_Tower) | unknown (historical) | engineering description | pillars run straight to the first-stage girder at about 48 m; the arches are decorative and not structural |
| [Wikipedia: Eiffel Tower](https://wikipedia.com/wiki/Tour_Eiffel) | consulted 2026-12-14 | general, Sauvestre's design | arches between the pillars, masonry piers at the feet, the curved profile |
| [toureiffel.paris: The lifts](https://www.toureiffel.paris/en/the-monument/lifts) | live page | lift history | the 1899 Fives-Lille lifts in the East and West pillars run on the inclined pillar tracks, so two diagonal pillars carry inclined runs here |
| [SETE 2022 press kit (PDF)](https://sete.toureiffel.paris/sites/default/files/2023-05/DPtourEiffel_2022_ENG.pdf) | 2022 | lift and stair notes | East and West lifts; the stair route |
| [toureiffel.paris: Illuminations](https://www.toureiffel.paris/en/the-monument/lights) | live page | night lighting | gold sodium-tone lighting from inside the structure, the hourly sparkle, the rotating beacon |
| [toureiffel.paris: When does it sparkle](https://www.toureiffel.paris/en/news/visit/what-time-does-eiffel-tower-light-and-sparkle) | live page | schedule | the sparkle runs for 5 minutes on the hour, compressed to 10 s every minute for play |
| [Flickr blue-hour photo, IdrilFirebird (via sampleshots)](https://www.sampleshots.com/flickr-photos/14033959634/) | unknown | from the Trocadéro side at blue hour | deep blue sky against the gold tower, beacon beams, which parts read brightest |
| [atmtxphoto: Eiffel Tower with Sparkle](https://blog.atmtxphoto.com/2024/10/14/eiffel-tower-with-sparkle) | 2024-10-14 | long exposure from the river side | sparkle density and colour: white points, denser on the upper shaft relative to its area |

No dated December 2025 tower photo was confirmed by search. The lighting is the same every night outside special events, so the general blue-hour references apply. Christmas dressing is the LIFE lane's job. The tower itself carries no seasonal decoration, and I found no recent photo source for any.

## What was taken from the references

- **Profile.** The real outline is 125 m at the base, about 70 m at the first floor, about 40 m at the second and about 18 m at the top. Scaled by 0.48, this fits the exponential flank `W(y) = 2.6 + 27.4·e^(−y/40)`. The pillars' inner edges close in a concave curve, `I(y)`, and meet just above the second floor, the way the four pillars join into one shaft.
- **Heights.** These are the real platform heights scaled by 0.47: first floor 27 (belt girder 24..27), second floor 54.6, top platform 129.5, beacon house about 136..138, antenna 138..155.
- **Pillars.** Each pillar has four corner chords. The outer chord is the heaviest. There are struts at every level, a fine lattice in every panel, X bracing on the outer faces (and on all faces at desktop near detail), and horizontal diagonal ties inside.
- **Arches.** Four decorative arches sit in the plane of the outer faces. Each has two curved flanges, a lattice band and a Warren rib, and the keystone touches the belt girder. They spring from about 7.5 m and overlap the pillar shoulders, as in the photos.
- **First floor.** The belt has an arcade of round-headed arches, which is the frieze band. There is a deck ring around the central opening (the glass-floor void), a lattice railing, glazed pavilions on two sides, kiosks on the others, and a ring of warm lamps around the opening.
- **Second floor.** It has an arcaded belt, the warm restaurant glazing inside it, and a glazed upper level on the deck with mullions.
- **Upper shaft.** One box from the second floor to the top, with the big X crosses per stage that give its far silhouette. A belt near the old intermediate platform sits at about 92.
- **Top.** A glazed third floor with mullions and a transom, an open deck with a railing, Eiffel's lantern box with lit windows, the beacon house, and an antenna in three tiers with red aviation lights.
- **Stairs.** Zigzag flights with treads (desktop near), stringers, handrails, landings and small landing lamps. They run inside the pillar that faces the spawn (−x, −z), from the ground to the first floor and from the first to the second. The 345 and 359 steps become about 10 flights per run. Sources disagree on which pillar holds the public stair today (one says South, the 2024 press kit says East), so the visible pillar was chosen for play.
- **Lifts.** Red cabins with a warm glazed band ride the inclined tracks in two diagonal pillars, following the East and West Fives-Lille runs: one from the ground to floor 1, one from floor 1 to floor 2. Two more run vertically in the top shaft (the duo-lifts) on guide rails. The red is the owner's art direction.
- **Riveting.** A generated rivet-plate map, with plate seams and two rows of rivet heads, runs along every member.
- **Lighting.** The gold is per-vertex emission tinted sodium-amber, slightly weaker on inner faces. The windows are unlit, warm and above 1 so they bloom. The sparkle is white points flashing on their own phases. The beacon is four beams turning together, slightly above the horizon.
- **Feet.** Four masonry feet: plinth, die and cornice, cast shoes under each chord, and two warm uplights per foot.

## Budget (measured in a headless Chromium harness, 1280×720 and 390×844)

Indices per LOD level and draw calls (the tower only):

| | iron | lattice | lamp | lifts | sparkle | beacon | total in view |
|---|---|---|---|---|---|---|---|
| desktop near (L0, < 190 m) | 67,488 | 2,736 | 2,028 | 4×144 | points | 4 beams | **~73k**, 5 draws (+1 while sparkling) |
| phone near (L1, < 330 m, includes the spawn view) | 42,246 | 2,064 | 2,016 | 4×144 | points | 4 beams | **~47k**, 5 draws (+1 while sparkling) |
| far (L2) | 17,100 | 1,296 | 1,404 | | | | ~20k |

- Phone budget: at most 95k. Measured 47k at the spawn view (10, 8, 10) and 47k anywhere within 330 m. Phones never load L0.
- Shadows: one depth-only proxy (main chords, shaft corners, three deck slabs, about 3k indices). It is drawn only in the shadow pass, and the detailed meshes cast no shadow.
- Sparkle: 1,400 points on phones and 3,200 on desktop. The draw is skipped outside its 10 s window.
- Textures: rivet map 64² on phones and 128² on desktop, lattice map 64² / 128². Both are generated canvases.

## Notes for other lanes

- **CORE:** The pillar footprints use `h = 27`. Under the tower the first-floor underside is at about 23.7, so keep the camera below about 22 there or let it pass through the lattice. The beams and the sparkle use `fog: false` shader materials. The lit gold is about 0.9–1.3 before tone mapping, under the 1.35 bloom threshold. Windows, the sparkle, the beacon root and the aviation lights bloom.
- **LIFE / WORLD:** Keep props out of x 212..278, z 15..81.

REVIEW PLEASE
