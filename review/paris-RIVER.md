# Paris DC35 RIVER: `paris-river.js`

Lane: RIVER only (Claude). Owns x 50..160, all z. No other source file edited.
Scratch: `/private/tmp/paris35/RIVER` (smoke test and headless viewer, not part of the build).

## Interface

```js
import { buildRiver, RIVER, riverBedY } from "./paris-river.js";
const river = buildRiver(scene, mobile); // { footprints, update(dt, camera, dino), group, stats }
river.update(dt, camera, { x, z, swimDepth });
```

- `RIVER`: west 60, east 150, surface -1.6, ramp 6, bed -3.2, bridge z 48 (36..60), deck 0. These are the same numbers as `london-physics.js`, so the swim physics carries over unchanged.
- `footprints`: four sculpture plinths (`prepare()` rings, h 7.5), 5 x 5 m centred at (54,33), (54,63), (156,33), (156,63).
- No scene lights. All glow is emissive. The water's lamp glints are shader slots.

## What is built

- **Pont d'Iéna**: five segmental limestone arches (14.8 m spans in the compressed frame) with voussoir rings and keystones. Four piers with rounded cutwaters and capping courses. An imperial eagle in a laurel wreath on each pier face (8). A cornice with modillions (desktop), a solid parapet with panel recesses, and lamp pedestals over each pier and at each end. Cast-iron lamp standards: a fluted column, a cross bar with two hanging bulb lanterns, and a top lantern. Deck: asphalt road, raised pavements, lane markings.
- **Four sculpture groups**: a standing warrior holding a horse by the bridle, on stepped plinths with panels. The horse paws with one foreleg. The groups are Gaul (oval shield), Roman (rectangular shield, crest), Greek (round shield, crest) and Arab (turban, curved sword). Each faces the land, with the warrior on the bridge-mouth side. Original low-poly geometry, not copies of the real sculptures.
- **Quays**: within 130 m of the bridge there are stepped limestone river stairs, broken by smooth cobbled ramps. West ramps: z 14..26 (nearest spawn), -118..-106, 96..108. East ramps: z 70..82, -150..-138, 120..132. Beyond 130 m the bank is a sloped stone revetment. There is limestone coping, mooring bollards every 12 m (desktop near the bridge), and Paris quay lamps every 22 m (33 m on mobile). The bank profile is the physics ramp, so every entry is walkable.
- **Port de la Bourdonnais / Port de Suffren**: three pontoons (east bank at z -42, -98, 104) with fenders, rails, a gangway to the coping, a lit ticket hut and lanterns. A moored sightseeing boat lies at each one.
- **Sightseeing boats**: 4 under way, 2 on each reach. They loop with U-turns before the bridge (lanes x 87.5 and 122.5) and do not pass under it, because the compressed arches clear the water by only ~1.2 m. Boat design: navy hull with a gold stripe and a white gunwale; fully glazed cabin with an arched glass roof and black mullions; warm interior with tables, table lamps and seated passengers; an open stern deck with people standing at the rail; a wheelhouse forward on the roof; red/green sidelights, white masthead and stern lights; deck lamps along the gunwale. LOD by distance: near boats are detailed (at most 1 on mobile, 3 on desktop) and far boats are simplified. Draws: near solid, far solid, glass.
- **Water** (one shader draw): blue-hour sky from the scene fog, current flowing to +z. Mirrored analytically: the floodlit bridge face and arches, the gold Eiffel Tower lattice with open base arches, platform bands and top beacon (plane x = 245), and the floodlit Chaillot wings (plane x = -170). Boat wakes: bow wave, Kelvin V arms, transverse waves and prop wash. Pier foam with downstream streaks, bank lapping, and lamp and boat-cabin glint columns. Dinosaur swimming: ripples, a bow-foam Kelvin wake, and splashes on entering and leaving the water.

## Budget (indices, measured with the headless smoke test)

| | mobile | desktop |
|---|---|---|
| static (bridge, statues, quays, lamps, pontoons) | 45,420 | 96,012 near / 68,304 beyond 130 m |
| boat near / far / glass (each) | 6,465 / 3,129 / 126 | 17,103 / 3,129 / 126 |
| worst visible: all boats in view, max near | ~72k | ~161k |

The mobile figure stays under the 85k target. The worst case is pessimistic, because most boats are usually outside the frustum or far away. There are 5 draw calls in all: static, water, boats near, boats far, and glass. Splash points add a 6th, drawn only when droplets are alive.

## Sources (researched 2026-12-14; no images embedded or copied)

| Source | Date | Used for |
|---|---|---|
| [Wikipedia: Pont d'Iéna](https://en.wikipedia.org/wiki/Pont_d%27I%C3%A9na) | page undated (accessed 2026-12-14) | five arches of ~28 m and four piers; imperial eagles on the tympana; four equestrian groups at the ends (Gaul, Roman, Greek, Arab); 1937 widening (14 to 35 m) |
| [Sortir à Paris: Pont d'Iéna history](https://www.sortiraparis.com/en/what-to-visit-in-paris/history-heritage/articles/173592-pont-d-iena-the-parisian-bridge-the-prussians-tried-to-blow-up) | unknown | eagle carving, sculptors, statues reoriented in 1937 |
| [Paris.fr: restoration of the Pont d'Iéna horsemen](https://www.paris.fr/pages/lifting-reussi-pour-les-cavaliers-du-pont-d-iena-27479) | unknown | the groups are warrior-and-horse in pale stone |
| [laculturegenerale.com: les ponts de Paris](https://www.laculturegenerale.com/les-ponts-de-paris-sur-la-seine/) | unknown | lamp posts with suspended bulb-shaped lanterns (1942 change) |
| [Structurae: Jena Bridge](https://structurae.net/en/structures/jena-bridge) | unknown | stone construction, span and length |
| [Paris je t'aime: Bateaux Parisiens](https://parisjetaime.com/eng/activity/bateaux-parisiens-p3817) | unknown | boarding at Port de la Bourdonnais at the foot of the tower; illuminated night cruises |
| [eutouring: Port de la Bourdonnais](https://www.eutouring.com/images_river_seine_42.html), [ticket booth](https://www.eutouring.com/images_paris_city_life_53.html), [boats](https://eutouring.com/images_bateaux_parisiens.html) | unknown | numbered pontoons, ticket kiosks, glass-roofed boats moored at dusk |

Viewing angles: the descriptions are of the downstream (south-west) face and from the quays. I could not fetch the photo pages themselves (no subagents and no fetch tool in this session). So the lamp standard design, the parapet (solid stone with panels), the cutwater caps and the sculpture poses are my own simplifications from the written descriptions and general knowledge of Paris bridges. They are not taken from a specific dated photograph. For the same reason I added no Christmas decoration on the river: I found no dated photo showing festive lights on the Pont d'Iéna or the boats. The warm lamps and lit boat cabins carry the winter evening look.

## Choices worth checking in the integrated scene

- The deck at y 0 over water at -1.6 makes the arches very shallow. The springing sits under the water so each arch reads as a segment. The eagles are small (wreath radius 0.46 m).
- The tower reflection assumes the tower at x 245 with a 60 m base and 155 m height (TOWER.txt). The Chaillot reflection is a soft band at x -170, z -95..191, leaving out the central gap.
- The water reads `scene.fog.color` each frame for its sky, as London does. CORE's blue-hour fog drives it.
- The boats have no footprints. The dinosaur can swim through them. The wakes stay inside the lanes and away from the piers.
