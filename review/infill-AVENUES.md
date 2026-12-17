# PARIS INFILL 37: AVENUES

Files: `paris-avenues.js` (new) and `paris-life.js` (wiring, one moved tree row).

## What is there

- **Quai Branly, x 162..174 z -42..138.** The map cut this carriageway out in front of the tower. It is now drawn again and joins map roads 206 and 207 end to end. It has 2+2 lanes, a double centre line, lane dashes, limestone kerbs that drop at crossings, and stop lines (traffic keeps right). The wide zebra at the Pont d'Iéna landing (z 37..59) has four signal poles: vehicles show red, walkers show green. Side zebras sit at z -40..-36 and 132..136. Brown anti-ram bollards line the tower-side kerb of the main crossing. A bus shelter with a lit advert stands on the river pavement (a second one on desktop). The no-entry and one-way signs are generic types, with no text. No traffic runs onto the pedestrian bridge.
- **Edge streets (Bourdonnais side z < -37, Suffren side z > 135, x 176..445).** These are placed at load time along whatever `paris-map.json` roads lie there, so BLOCKS' new streets are picked up without code changes. Along them:
  - parked French cars (hatchback, saloon, small van, a G7 taxi with a lit roof sign)
  - zebras with bollards and signals at junctions
  - Paris lanterns
  - one bus shelter, one green newspaper kiosk with a lit press band, one Morris column, Vélib' docks with bikes, and bicycle hoops on each side.

  Nothing is placed on a map building, another road, a map tree, the tower grounds (x 211..274 z -35..131) or the lawns (x 160..452 z -37..133).
- **People.** Walking loops across the Iéna zebra, the side zebras and the edge zebras are appended to the LIFE crowd's `LOOPS`. They reuse the instanced crowd, so they add no draws, and they scatter from the dinosaur like the rest.
- **Solid objects.** Shelters, kiosks and the Morris column get `prepare()`d footprints. Cars, bollards and signs are visual only.
- **LIFE.** The lit trees that stood at x 168 (now the roadway) moved to the tower-side pavement at x 175.6.
- **BASE wiring.** `./paris-base.js` loads through an optional `import.meta.glob` eager call. `buildBase(scene, mobile)` footprints are merged, and `update(dt, camera, dino)` runs from LIFE's update. Avenues and BASE are each wrapped in try/catch.

## Cost

There are 2 draws (one lit mesh, one emissive mesh), and neither casts shadows. Each mesh is ordered coarse first, then fine. Fine detail covers bollards, bikes, hoops, signs and car lamps; its draw range is dropped beyond 130 m (desktop) or 80 m (phone) from the district.

Measured in the game with the avenues root shown and hidden, at full detail:

| pose | desktop | phone |
| --- | --- | --- |
| quai | 74/565k → 76/583k | 59/463k → 61/476k |
| iena2 | 80/596k → 82/614k | 68/532k → 70/545k |
| troca | 97/743k unchanged (culled) | 74/615k unchanged |

So the avenues add +2 calls, 18.5k indices on desktop and 13.3k on phone. With BLOCKS' in-progress map it is 23.2k on desktop. Other lanes' work is included in the absolute numbers.

## References

- aerial371.jpg: quay carriageway width, the plane-tree pavement on the tower side, and the edge streets with parked cars.
- quai370.jpg and quai376.jpg: Paris lantern columns and the stone quay parapet.
- comp4.jpg: the Iéna landing crossing.
