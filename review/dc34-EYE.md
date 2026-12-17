# DC34 EYE

This lane changed only `london-river.js`. The backup taken before the edits is `/private/tmp/dc14/34-EYE/london-river.pre.js`.

## References checked

The owner's photos are copied and resized to `/private/tmp/dc14/34-EYE/ref/`.

- **ba6a164c (pod), 32bc39f1 (machinery), 6dd1fbaf (station):** These cover the capsules, the white triangular mounting frames and the grey hull.
  - The capsules are barrel-shaped glass cabins with dark glazing bars.
  - Silver bands go round each end.
  - A pink-red stripe runs at sill height.
- **135cee6a (pink night):** The whole rim truss and the hub are washed magenta, with brighter LED dots along the chords. A strong pink column shows on the Thames.
- **7c9b6f79 (aerial):** This shows the rim proportions, the 32 pods outside the rim and the single A-frame with its spindle.

## Changes

### Look

- **Rim truss** uses a new `eyeTruss` material: white steel with a pink LED wash.
- **LED strips** are brighter pink. Every panel point on both outer chords has an LED node, and there is an inner LED ring on desktop.
- **Hub:**
  - The drum is white with a soft pink wash.
  - It has ribs along the drum, pink LED rings round both flanges and bearing collars.
- **Spindle cantilever:** it has stiffening ribs, bolted collars and LED rings at the river cap and the apex. The A-frame legs stay white.
- **Pod supports:** each one is now a closed white triangle per side (two arms and a tie, plus a mid strut on desktop).
- **Pods:**
  - black glazing bars, slightly thicker
  - two silver belts on phone too
  - silver bearing rings
  - a grey steel lower hull
  - a pink sill stripe

  Far pods use darker glass, black bars, the pink stripe and silver belts, so they no longer read as white pills.
- **Reflection on the water:**
  - The mirrored image of the rim is a broad magenta band dotted with the LED nodes, and the hub glows pink.
  - The Eye always keeps 7 of the water's light slots on desktop and 3 on phone, which gives the pink column on the river.
  - The wheel centre is the uniform `uEye`, so the reflection follows the wheel when it rolls away.

### Runaway

The signature is `update(dt, dino, eyeAngle, eyeElapsed)`. The fourth argument is null or undefined in normal play, which gives the normal behaviour.

- The animation depends only on the elapsed time and the angle the wheel had at release, so a guest that joins late sees the wheel in the same place.
- **0 to 0.45 s:** the wheel shudders on the spindle. It jitters in position and lean, and sparks spit from both bearings.
- **At 0.45 s it snaps free:**
  - A debris burst falls from the hub: 22 chunks on desktop, 10 on phone, one instanced draw.
  - The chunks tumble and stay lying on the walk.
  - Large spark bursts come off the spindle.
  - A guest that joins more than 1 s after the snap skips the burst.
- **Rolling:**
  - The wheel rolls on its lowest pods toward -z along the Queen's Walk. It accelerates at 14 m/s² up to 30 m/s, so it has gone about 44 m by 3 s, per the owner's test34 note.
  - The rim turns at angle = start - distance / rolling radius, so the contact point does not slide.
  - Each pod passing underneath gives a bump, and the wheel leans slowly as it goes.
  - The pods swing in their bearings in proportion to speed.
  - Sparks skid out behind the contact point.
- **All 32 pods travel with the wheel.**
  - Their cull sphere moves with the wheel centre.
  - The near and far pod split still runs on their live positions.
- **The A-frame and spindle stay anchored.**
- **Fade:** the reflection fades out between 300 m and 380 m of travel, and then the wheel and pods are hidden.
- **Reset:** when the value returns to null, the wheel, pods, reflection and light slots go back to their places, and the debris and sparks are cleared.

## Cost

These are indices from the scene geometry.

| | Desktop | Phone |
|---|---|---|
| Wheel | 34.5k | 16.1k |
| Far pods | 1.1k × 32 | 0.9k × 32 |
| Near pods | 11.2k each | 4.1k each |

- **Draw calls:** there are two new draws, the sparks and the debris. They draw only while the runaway is running.
- **Steady-state draws:** unchanged. The view counts in the runs matched the earlier runs (desktop about 79 to 87 in total, phone 49 to 55).
- **Fragment cost:** none added, apart from the water's mirror term.

## Checks

The shots are in `/private/tmp/dc14/34-EYE/`. `a*`, `b*` and `c*` are desktop, and `bphone*` is phone.

- A forced `state.eyeLaunch` at several times up to 9 s rolled the wheel correctly. The final timing (shudder 0.45 s, 14 m/s², 30 m/s) was rechecked at 1, 3 and 6 s.
- Setting it back to null reset the wheel.
- There were no page or console errors.

## Uncertainties

- The colours of the night scheme were matched by eye to the pink-night photo.
- The path is a straight line along x = 153. Trees and lamps on the walk are not avoided, and the wheel passes through them.
- The wheel has no collision while it rolls, which belongs to the SIM lane.
- I did not test on a physical phone.
