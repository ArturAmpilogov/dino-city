# LONDON29 SIM: sources and the physics built from them

Owner: SIM lane (game.js, london-physics.js). All sources were accessed on
2026-12-14. Most pages give no capture date or author date; where none is
given, "capture date unknown" is written. Every figure below was checked
against at least two of these sources before it went into code.

## Sources

| # | URL | Capture / page date | Angle (what it shows) | Details used |
|---|-----|--------------------|-----------------------|--------------|
| 1 | https://en.wikipedia.org/wiki/London_Eye | revision current on access, capture date unknown | text and infobox; photos from the Westminster (west) bank looking east | Wheel 120 m across, 135 m tall, a turn takes about 30 min, the wheel never stops for boarding (~0.26 m/s at the rim), 32 capsules, cantilevered from the east bank (A-frame on the land side) |
| 2 | https://www.londoneye.com/about-us/history/ | capture date unknown | operator's own history page | Opened 2000. Speed: one rotation ~30 min. Slow turn while passengers board |
| 3 | https://structurae.net/structures/london-eye | capture date unknown | engineering data sheet | Diameter 120 m (some sheets say 135 m overall height), steel rim, spindle on a single A-frame on the east bank |
| 4 | https://astarmathsandphysics.com/ib-maths-notes/trigonometry/5006-position-of-point-on-london-eye-relative-to-ground.html | capture date unknown | worked example | Rim about 0.26 m/s and the lowest rim point just above the boarding platform. Used to check `EYE.base` = 0.26 / 60 rad/s on our 39 m half-scale wheel ≈ the real 2π / 1800 s (0.0035 rad/s) times 1.24, a little faster on purpose so it reads as turning |
| 5 | https://structurae.net/structures/westminster-bridge-1862 | capture date unknown | engineering data sheet | 1862 cast-iron bridge, seven elliptical arches, ~252 m long, ~26 m wide |
| 6 | https://en.wikipedia.org/wiki/Westminster_Bridge | revision current on access, capture date unknown | text, photos from the South Bank looking west at the Palace | Length 250 m, width 26 m, seven arches, deck level with both embankment roads (no ramps), painted green to match the Commons |
| 7 | https://londonist.com/2016/08/secrets-of-westminster-bridge | 2016-08 (article date) | photo essay, deck level | Stone parapets topped with railings and lamps; the deck is level with the roads at both ends |
| 8 | https://www.gracesguide.co.uk/Westminster_Bridge,_London | capture date unknown | historical engineering notes | Thomas Page design; 26 m (84 ft) width check |

Timestamps checked: none. No video was used; all sources are stills or text.

## What the simulation takes from them (map units: 1 m)

- **The Eye.** The hub is at (153, 41, -45), on the east bank beside the
  river, as the contract gives it. It turns about the X axis (the wheel's
  plane runs north-south along the bank, as in the photos from the
  Westminster side). Radius 39 m, so the lowest rim is at y 2, at boarding
  height. That is a 0.65 scale of the real 60 m. It turns slowly all the
  time (`EYE.base`). A body touches the rim when it stands within 4 m (plus its own radius) of
  the wheel's plane at x 153 and inside the 39 m circle in z, and its top
  reaches the rim's lower edge above that point. A body that touches drags
  the rim along with its own velocity along z, converted to a turn rate at
  that point. The push then fades with a 9 s time constant back to the base
  turn. The real wheel never stops and has no free spin; the
  push is a game liberty, kept slow (the clamp is ±0.31 rad/s).
- **The bridge.** The deck centre is at z 48 and the band runs z 36..60
  (24 m wide, about the real 26 m). The deck is level with the land (y 0),
  with no ramps, as sources 6 and 7 show. The parapet acts as a hard wall:
  nothing on the deck leaves it sideways, and nothing in the water climbs
  onto it, except a dinosaur jumping out with the action.
- **The river.** x 60..150 (90 m; the real Thames at Westminster is about
  250 m, scaled down for play). A 6 m sloping entry on both banks leads to
  water 4 m deep (`SWIM_DEPTH`) at the surface y -1.6.

## Vehicle extents kept dry (LONDON29 QA)

Only the dinosaur may enter the water. A vehicle's whole drawn body must
stay over land or over the deck, not just its 1.3 m collision circle.
Front and back are measured along the heading:

| Body | front | back | half width | From |
|------|-------|------|-----------|------|
| van (dart vet, fire engine) | 2.5 | 2.5 | 1.15 | game.js van footprint 4.9 × 2.2 m |
| Santa's sleigh with two reindeer | 4.6 | 1.8 | 1.25 | santa.js: deer centres at z 3.05 (heads to ~4.4), x ±0.58 (±0.5 body) |
| minibus pair | 2.6 | 2.6 | 4.05 | arena.js PAIR_HALF 2.28 + halfW 1.06, toe-out 0.28 |
| taxi pair | 2.3 | 2.3 | 3.8 | as above, halfW 0.95 |
| scooter pair | 0.95 | 0.95 | 2.6 | as above, halfW 0.23 |
