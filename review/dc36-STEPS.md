# DC36 STEPS (Request 31), London only

File: `london-steps.js` (new). No other file was touched.

## Reference

Photo 4 (`codex-clipboard-cf5a1b31`) looks north from the Westminster Bridge end down to the Queen's Walk and the Eye. It shows:

- a stone flight with a landing;
- sloping Portland coping walls ending in square piers;
- steel side rails and a centre rail;
- a crowd on every level;
- Embankment lamps and chains along the river.

Photo 2 (`2e2c2a49`) shows the same corner from the river: the terrace at the bridge end, the river wall, and the lion-head mooring rings.

## Layout

In this map the walk, the land and the bridge deck are all at y = 0, so the approach is a raised bastion. It stays inside x 151.2..163.8, between the river (x < 150) and the road (x > 165 at the bridge end), and clear of the Eye pier:

| Part | z | Height | Steps |
|---|---|---|---|
| Bridge north footway | 38.0 | 0 | South flight up: 12 risers × 0.15, treads 0.3 |
| Viewing terrace | 34.7 .. 30.0 | 1.8 | — |
| Flight A down | 30.0 .. 27.5 | 1.8 → 0.9 | 6 risers, treads 0.5 |
| Landing | 27.5 .. 25.0 | 0.9 | — |
| Flight B down | 25.0 .. 22.5 | 0.9 → 0 | 6 risers |
| Queen's Walk, toward the Eye | below 22.5 | 0 | — |

Details:

- **Treads:** granite, with dark contrasting nosings and corduroy tactile bands at the top and bottom of every flight.
- **Terrace and landing:** Portland paving with joints.
- **Coping walls:** sloping Portland ashlar on both sides, with course lines, a projecting coping, and piers with pyramid caps at the ends and turns. A steel handrail runs on brackets along the inside face.
- **Centre handrail:** steel, with posts and a mid rail on all three flights.
- **Terrace river edge:** stone bollards with hanging iron chains.
- **Lamps:** four fluted iron lamps with globes on the piers at the top of flight A and at the foot of flight B.
- **Mooring rings:** three bronze lion heads with rings on the terrace's river face. The bank below is the river lane's stepped entry, so they hang on the coping wall above it, facing the water.
- **Crowd:** 19 standing figures on desktop and 10 on phone, spread over the terrace, landing, flights and foot. They have coats, umbrellas, bags and phones, and most face the Eye.

## API

- `buildSteps(scene, mobile)` builds once per module instance and returns `{ root, update }`. HALL calls it from `buildBank`.
- `stepHeight(x, z)` gives the exact tread height in metres on the steps and 0 elsewhere.
- `STEPS_BOX` is `{ x0, x1, z0, z1 }`.

## Not yet wired (other lanes)

- **Player elevation:** nothing reads `stepHeight` yet. The player and the dinosaur still stand at y 0 on the steps, which matches the old ground. Request 31 forbids changes to `arena.js`, so whoever owns the ground height (`city.js` `groundAt`, or HALL) should add `stepHeight(x, z)` to it.
- **LIFE pedestrians:** they walk through the steps at y 0, so on the terrace and landing only their heads and coats show above the stone (seen in `phoneclose.jpg`). `london-life.js` should do one of two things:
  - add `stepHeight(x, z)` to each walker's y, or
  - keep walkers out of `STEPS_BOX`.

## Cost

| Device | Lit mesh | Lamp globes | Draws | Shadows |
|---|---|---|---|---|
| Desktop | 24.3k indices | 1.4k | 2 | casts |
| Phone | 14.9k indices | 0.4k | 2 | none |

The opening view does not change; the steps are about 140 m away and off screen.

## Shots

In `/private/tmp/dc14/36-STEPS/`:

- `desknorth.jpg`: the photo-4 view.
- `deskdown.jpg`: looking down from the terrace.
- `deskside.jpg`: from the river.
- `desklion.jpg`: the mooring rings.
- `phonewalk.jpg`: the phone view.
