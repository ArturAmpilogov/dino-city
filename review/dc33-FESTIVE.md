# DC33 FESTIVE (Request 29), London only

Files: `london-festive.js` (new) and `london-city.js` (an import, the `buildFestive` call, a festive update in `update`, the festive footprints, and `blocksTree` keeping street trees out of the chalets). There are no changes to Yerevan, traffic, rollers or gameplay code.

## What is built

The geometry and canvas textures are original; nothing is downloaded at runtime.

- **Main market, on the paved forecourt behind the spawn (x 0..40, z -37..-5).**
  - Centrepiece: a 13.5 m fir at (12, -13.5), drawn from 8–12 serrated layered tiers with darker hearts and lighter tips.
  - Tree decoration:
    - red and gold baubles on every tier rim;
    - a spiral of warm twinkling bulbs;
    - a gold double star;
    - a timber planter with a red and gold band;
    - wrapped parcels.
  - Around the tree: a ring of 8 ornate black lamp posts with gilt collars, scrolls, lanterns and small wreaths. Bulb strings sag between the posts and rise from each post to the tree like a canopy.
  - Chalets: five timber chalets along the north edge face the tree. Three more face west off the Embankment kerb.
  - Chalet detail:
    - lit counters and glowing interiors;
    - goods on the shelves;
    - shutters propped up as awnings;
    - pitched roofs with gable wreaths;
    - a garland with bulbs and red bows along the front eave.
  - Strings of bulbs run on taller posts over the chalet row.
  - Warm additive glow pools on the paving under the tree, the posts and each counter. They read well on the wet paving.
  - A cycle-hire dock of red step-through bikes stands on the east kerb at x 38.2, z 20–30.
- **Queen's Walk market, by Jubilee Gardens.** Six chalets in two groups at x 172.6, z -150..-108, facing the river, with bulb strings on posts. A bike dock sits in the gap between the groups. The centre of the walk stays free for pedestrians.
- **East bank brick block (Belvedere Road paving).** Three chalets at x 236.5, z -111..-98, with posts, strings and a bike dock.
- **Westminster forecourt off Whitehall.** A 10.5 m fir at (6, -157), with a ring of six posts and strings, four chalets at x -5 and a bike dock.
- **What stays undecorated.**
  - The Cenotaph.
  - Roads: placements were checked against `london-map.json` road widths.
  - The traffic route.
  - The roller spots.
  - There is no snow.

## Cost

Each market is drawn as three merged meshes:

- the lit timber, fir, iron and bikes;
- the lights (bulbs, baubles, star and counters), which twinkle in the vertex shader;
- one additive glow mesh.

Markets farther than 160 m (130 m on a phone) from the camera are hidden, and phones get coarser segments, fewer bulbs and baubles, and fewer goods. Nothing casts shadows.

Measured in the opening view of the same session, with the markets toggled on and off:

| Device | Without markets | With markets | Added |
|---|---|---|---|
| Desktop | 93 / 1.235M | 96 / 1.304M | +3 draws / +69k |
| Phone | 69 / 855k | 71 / 882k | +2 draws / +27k |

The phone view stays under the 100-draw and 900k-index budget. The desktop view was already over before this lane, because of other lanes' work in progress.

## For LIFE (pedestrians)

`london-festive.js` exports two things:

- `FESTIVE_SPOTS`: one `{x, z, hw, hd, yaw}` box per chalet and fir, filled when `buildLondon` runs.
- `nearFestive(x, z, pad)`.

Pedestrians can use them to avoid the stalls and to gather in front of the counters, which face the glow pools. The chalets and firs are also in the London fixed footprints, so the dinosaur and vans collide with them. Posts, strings and bike docks have no footprint.

## Shots

In `/private/tmp/dc14/33-FESTIVE/`:

- `deskplay.jpg` and `phoneplay.jpg`: the opening view.
- `desknear.jpg`: the main market.
- `deskwalk.jpg`: the Queen's Walk market.
- `deskeast.jpg`: the east bank market.
- `deskwest.jpg`: the Westminster market.
- `deskbike.jpg`: a bike dock.
