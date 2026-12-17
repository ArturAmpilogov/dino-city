# PARIS INFILL 37: DEPTH (Claude, 2026-12-15)

Files: `paris-depth.js` (new), `paris-city.js` (old 2-draw random skyline ring removed; `buildDepth` called; `update(dt, camera, dino)` forwards to it; `depth.root` joins `clutter`, so District view hides it). No other file touched. Gameplay unchanged: there are no footprints and nothing is drawn inside the round.

## What it draws (1 mesh + 1 points draw)

- **Map stand-ins.** The blocks from `paris-map.json` are merged into city blocks, reduced to convex outlines of 4 to 6 corners, and drawn with walls, a mansard band and a roof cap. They are read at runtime, so whatever BLOCKS ships is picked up. They show only past the street far plane, where city.js stops drawing the real blocks.
- **OSM blocks beyond the map's 480 m reach,** out to the edge of the 16-tile extract. They are baked into the file with `/private/tmp/paris35/DEPTH/gen_depth.py`, using the same warp as `tools/paris_map.py` (the pre-BLOCKS copy).
- **Two rows of Haussmann street walls past the extract** (R 1160 and R 1700 about (105, 48)). Each has a stepped cornice line, a zinc mansard leaning back, and street gaps so the row behind shows. Passy and the Etoile sit higher to the north; Grenelle mixes in glass slabs; both rows leave a gap for the Seine.
- **Landmarks at their real places** (similarity transform through the parvis and the tower): Invalides gilded dome on its drum (left of the tower from the Trocadero, as in comp0), Ecole Militaire closing the Champ (square dome, lit colonnade, wings), UNESCO, Montparnasse with red beacons (behind the Ecole Militaire down the lawn), Front de Seine towers (right of the tower, as in comp0), the Maison de la Radio tower, Arc de Triomphe, La Defense with the Grande Arche, Pantheon, Sacre-Coeur on its butte, and the Saint-Cloud/Meudon ridge.
- **Palais de Chaillot stand-in** from the GARDENS geometry (wing arcs with a lit colonnade on the inner face, head pavilions). It is what you see through the tower's arch from the Champ (comp1). The real GARDENS meshes take over within the far plane.
- **Allees of the Champ continuing to the Ecole Militaire,** drawn as bare winter plane trees: the strings of white lights and the lanterns.
- **Points:** sodium avenue lamps, floodlight glows on the domes and the Arc, blinking aircraft beacons (they hold steady under reduced motion), and suburb lights on the hills.

## How it stays out of the way

Each vertex slides along its own eye ray into the shell 0.9865 to 0.9985 of `camera.far`, so the picture on screen does not change. Depth is spaced as 1/z. Anything nearer than 0.9 far is scaled only and then dithered out between 0.9 and 0.985 far. The real geometry therefore takes over exactly where the far plane cuts it, and parallax is exact because everything is anchored at its true position. The shell lies behind arena.js's landmark fit of the tower (deepest point at 0.985 far), so the tower always occludes it.

Geometry is written far to near, so a nearer layer wins depth ties (less-or-equal). Haze is computed from true distance toward a dimmed fog colour, and lights fade less than walls. Uniforms (`camera.far`, fog colour, pixel scale) are read in `onBeforeRender`, so the opening, lobby, play and QA cameras all work.

## Cost (built geometry, always drawn, frustum culling off)

| | mesh indices | points |
|---|---|---|
| desktop | 17 853 | 1 397 |
| phone | 14 499 | 646 |

Two draw calls. Pose sweep with `match.cjs` (calls / indices per frame, whole scene, with other lanes' concurrent changes included):

- Desktop: troca 98/750k, bridge 69/552k, champ 72/540k, lawn 65/516k, quai 76/587k.
- Phone: troca 74/624k, bridge 44/421k, champ 45/426k, lawn 41/406k, quai 59/479k.

Shots are in `/private/tmp/paris35/DEPTH/` (`desk*.jpg`, `phone*.jpg`, `ab-*.jpg`; the `ab-*-off.jpg` files have the layer hidden).

## Known limits

- Stand-ins of map blocks do not know when a building is destroyed. They only show past the far plane, so it is not noticeable in play.
- Between about 200 and 215 m, a real block fully fogged by the street fog can sit in front of its own stand-in as a fog-coloured silhouette. This is the street fog's look; arena.js was not changed.
- From the QA aerial pose, ground past the far plane is not drawn, so the far blocks stand on the background colour.
