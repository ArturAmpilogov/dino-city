# DC33 RIDES (arena.js roller section + london-rides.js)

## What changed
- **New `london-rides.js`:** original geometry, with no operator marks or badges.
  - `routemaster(add, {lite})` builds a vintage red half-cab double decker in festive dress:
    - a rounded shell with a domed roof and wheel arches cut into the skirt;
    - black window bands with dark glazing on both decks, passenger silhouettes (some in winter hats) and opening top lights on the upper deck;
    - a between-decks band with gold lining and a green festive board with cream lettering;
    - gold skirt lining and gold arch trim round all four arches;
    - a fir garland under the cantrail on both sides, with warm lit bulbs and red bows;
    - front: a half cab with the driver on the right, a lit destination blind and route number "24", a chrome radiator with slats and a wreath, round headlamps in chrome rims, indicators, bumper and plate;
    - rear: the open nearside platform with a pole, a passenger and a stair rail, plus the rear window, route number and brake lights;
    - real wheels: tyres, red hubs, chrome caps and wheel nuts.
  - `hackney(add, {lite})` builds a black hackney carriage:
    - an upright profile: tall bonnet, upright screen, long flat roof, upright rear window, short boot;
    - tumblehome glasshouse with dark glass, a driver and rear passengers;
    - a chrome upright grille with bars, round headlamps in chrome bowls, chrome bumpers, a waist line and handles;
    - door shut lines, mirrors, indicators and tail lamps;
    - the lit yellow **TAXI** roof sign, lettered on both faces;
    - chrome-capped wheels.
  - `rideMaterial()` is one shared material. Glazing is glossy with a sky sheen and a faint warm interior. Chrome and gold are metallic. Lamps, bulbs, blinds, the TAXI sign and the tail lamps glow.
- **arena.js `buildPair`:** in London, the `minibus` pair now builds Routemasters and the `taxi` pair hackneys. Each is baked to one mesh, takes `rideMaterial()` and is prepared by the existing `prepareRoofDent`. The scooter, Yerevan and all gameplay are untouched.
  - Same type keys, spots, `VEHICLE` crush configs, roof heights (2.2 / 1.64), wheel stations (z -1.4 / 1.41 and ±1.3) and envelopes.
  - Glazing uses the colour the dent code crazes (0x334b54); the TAXI sign uses the colour that yields under a toe (0xf6c400).
- **arena.js LIFE hook:** `import.meta.glob("./london-life.js")` loads it like traffic.
  - It calls `buildLife(scene, touchDevice)` and then the returned `update(dt, camera, dino)` each frame, with dt 0 when paused. It holds the first frame like traffic.
  - If the module is absent it is skipped; if it throws it is dropped with a console warning.

## Cost (per vehicle, indices; headless shell 1254)
| | Desktop | Phone (`touchDevice` → lite) |
|---|---|---|
| Routemaster | 44,376 | 33,012 |
| Hackney | 20,892 | 13,632 |

- Draw calls: one per vehicle. The old London minibus was two (shell + separate glass), so London saves 2 draws.
- Shadows still come from the shared roller shadow box.
- Total for all four London rollers: about 130k desktop and 93k phone. Roughly the same as the old minibus/taxi pair on desktop, less on phone.
- When far, they are hidden by the existing far-dino logic.

## Uncertain
- To fit the minibus envelope, the bus is compressed: about 4.7 m long, 2.2 m tall, 2.1 m wide. The real one is about 8.4 × 4.4 × 2.4 m.
- The bus wheels are drawn at r 0.44 on the road, under the crush config's wheel circle (r 0.53 at y 0.51). The tyre squat still applies to them.
- Route number "24" and the board lettering are generic and illegible on purpose.
- Renders are in /private/tmp/dc14/29-UI:
  - rd-r4-sheet.jpg (close-ups)
  - rd-r5-sheet.jpg (spawn, top and phone views)
