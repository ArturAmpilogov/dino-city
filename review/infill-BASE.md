# PARIS INFILL 37: BASE

File: `paris-base.js` (new). `buildBase(scene, mobile)` returns
`{ footprints, update(dt, camera, dino), root }`. paris-life.js (AVENUES)
already loads it through the optional `import.meta.glob` and merges the
footprints and update.

## What fills the grounds (x 211..274, z -35..131)

From aerial371 / aerial374 (the 2018-2019 base redesign) and comp1:

- Glass security walls on the quay side (x 212) and the Champ side (x 273.6):
  3 m panes on a stone sill, slim mullions, a warm LED line at the sill. Open
  across the axis (z 27..69 on the quay side; the legs on the Champ side).
- Iron railings with gilded post tips on both flanks (z -34.6, z 130.6). Each
  has a gate x 236..254 on the cross axis.
- White security pavilions on both sides of each gate. Each has a glazed and
  lit front facing the gate, a scanner and walk-through arch inside, an LED
  canopy fascia, lit "TOUR EIFFEL" boards facing the avenue and "ENTREE" /
  "SORTIE" boards under the canopy. The French and EU flags fly away from the
  opening.
- A flank garden on each side: four curved lawn islands with stone curbs,
  clipped hedges (broken where the walks enter), winding sand walks, shrubs,
  conifers and bare winter plane trees, some wrapped in fairy lights.
- A rock pond with a cascade, a sky sheen and lamp glints. North pond in the
  Champ-side island, south pond in the quay-side island.
- The Pavillon Ferrie (cream stone, slate hipped roof, lit windows) in the
  south garden.
- Bourdelle's gilded bust of Eiffel on its pedestal by the north pillar.
- Green garden lanterns along the central walks, with warm ground pools.
- Queue lanes under the tower. There is one block by each pillar (x
  229.8..238.8 and 251.2..260.2), with stanchions, red and blue belts,
  queuers, and "BILLETS" and "ASCENSEURS" boards. The cross-axis aisle x
  238.8..251.2 stays clear.
- Two kiosks with striped awnings and lit counters: SOUVENIRS by the north
  pillar and CAFE by the south one.
- About 34 static scale figures on desktop (15 on phones): queuers, people at
  the gates, people at the bust and walkers.

## Kept clear

- The axis band z 33..63 has no BASE geometry anywhere. A script checks every
  vertex.
- Cross axis x 236..254 through both gates and the flank gardens: only the
  walkers, lamp halos and high branch tips cross it. Under the tower the
  queue rails narrow the open aisle to x 238.8..251.2. Nothing in the cross
  axis collides.
- Leg pads and arches: nothing under the tower is taller than a 1 m belt,
  apart from the four sign boards by the pillars.

## Footprints (7)

- 4 pavilions (h 3.5)
- 2 kiosks (h 3.6)
- the Pavillon Ferrie (h 5.9)

Walls, railings, lawns, trees, lamps and people do not collide.

## Cost

Node count, with a vertex check of the clear bands:

| | near indices | far indices | draws |
|---|---|---|---|
| desktop | 29,886 | 7,500 | 2 |
| phone | 19,614 | 6,792 | 2 |

The budget is 30k on desktop and 20k on phones. The near and far builds are
both one lit `MeshStandardMaterial` mesh plus one light mesh. The light mesh
uses `MeshBasicMaterial` with RGBA vertex colour and a 512 px canvas sign and
glow atlas. Only one pair is visible at a time: the switch is at 125 m from
the grounds box on desktop and 80 m on phones, with 8 m of hysteresis. Fairy
lights twinkle on desktop only, and phones are fully static. No shadow
casting.

In-game draw calls and vertices per frame, desktop / phone, from
/private/tmp/paris35/BASE/base.cjs:

| view | desktop | phone |
|---|---|---|
| gate | 70 / 584k | 45 / 437k |
| aerial | 69 / 577k | 45 / 439k |
| pond | 99 / 827k | 71 / 644k |
| ngate | 76 / 562k | 48 / 442k |

These totals include the other lanes' work in progress. The test rig poses the
camera only at render time, so its hook sets the base LOD from the posed
camera.

Screenshots: /private/tmp/paris35/BASE/shots/{desk,phone}*.jpg
