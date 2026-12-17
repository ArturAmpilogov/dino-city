# DC32 WEST: references, changes and uncertainties

Lane files: `london-west.js`, `london-palace.js`. Checked 2026-12-14. Original geometry only, textures painted in code, no reference image in the game.

## Compared before coding
- Owner's pre32 shots: `/private/tmp/dc14/pre32palace.jpg`, `pre32gate.jpg`, `pre32bridge.jpg`, `pre32river.jpg`.
- My own pre-change views: `/private/tmp/dc14/32-WEST/predesk*.jpg`.
- References: `review/london-PALACE.md`, `review/london-WEST.md`, and the King's Guard video frames `/private/tmp/dc14/mUw94dGGuNk*.jpg`.
- The video was captured 2026-12-02, in daylight.

**What the comparison showed:**
- New Palace Yard was empty paving: no railings, no gates, no Christmas tree.
- The Victoria Memorial bronzes rendered as black blobs. They used a metallic material, which went black at dusk.
- The marble figures carried ashlar joint lines.
- The Buckingham spruce was narrow.
- The Abbey and the Elizabeth Tower were floodlit only on faces turned to the river.

## Sources

| # | Source | Date | Used for |
|---|---|---|---|
| S1 | ITV News, "Timber! Speaker attends felling of Parliament's Christmas tree in Kielder Forest", https://www.itv.com/news/2026-11-20/timber-speaker-attends-felling-of-parliaments-christmas-tree-in-kielder-forest (search summary; the page itself was not opened) | 2026-11-20 | A 40 ft Sitka spruce from Kielder Forest is the centrepiece of the New Palace Yard Christmas display. The Speaker says "when it gets its lights on…", so the tree is lit. |
| S2 | ITV Tyne Tees, 2023-11-27, "Christmas tree from Kielder Forest craned into place beside Big Ben" (search summary) | 2023 | Position: beside the Elizabeth Tower, inside New Palace Yard. Lit after it is craned in. |
| S3 | parliament.uk archive, "Christmas tree on YouTube" (search summary) | 2008 | Past decoration was about 1000 LED lights. |
| S4 | King's Guard Tours video mUw94dGGuNk, frames 0:00, 0:15 and 0:30 (also row 1 of london-PALACE.md) | 2026-12-02 | The Buckingham forecourt spruce is natural and undecorated, with no visible strings or bulbs in a close daylight frame. Kept unlit. |
| S5 | Wikimedia, "Victoria Memorial at Buckingham Palace" (row 4 of london-PALACE.md) | n/a | Bronze groups with lions on the parapet piers, dark patinated bronze. The seated Queen wears a crown, with her robe falling over the plinth. |
| S6 | OSM greens in `london-map.json` | data | New Palace Yard lawns: x -14..20 at z 70..76, and x -13..9 at z 83..93. The railing lines run along the Bridge Street (z 69.9) and St Margaret Street (x -15) edges. |

I could not open the parliament.uk pages (wrong host), shorthandstories (404) or newssniffer (403).

## Changes

**`london-west.js`:**
- **New Palace Yard enclosure:**
  - Black cast-iron railings with gilded spear tips on a stone dwarf wall, along Bridge Street and St Margaret Street.
  - Stone piers with pyramid caps and gilded finials.
  - Lamp piers with glazed lanterns at the Members' gate and at the corner.
  - Carriage Gates with gilded crown rail and roundels.
- **Kielder spruce:**
  - 9.4 m tall, which is 40 ft at the map's 0.72 height scale.
  - Placed at (13.6, 80.6), beside the Elizabeth Tower, with drooping Sitka tiers.
  - About 260 warm-white bulbs on desktop and 130 on phone, on the bough tips. The bulbs share the existing lit ornament draw.
  - The foliage is one extra mesh with a faint warm cast.
- **Floodlight shader:**
  - The Elizabeth Tower is now lit on all four faces up to the belfry.
  - The Abbey and St Margaret's are lit on their north and west fronts, toward Parliament Square and Broad Sanctuary, instead of only toward the river.

**`london-palace.js`:**
- **Memorial bronzes:**
  - The four bronze groups are now matt patinated bronze (0.30, 0.25, 0.17) in the floodlit stone draw, instead of black mirror metal.
  - The lions are remodelled: chest, mane, head, muzzle, folded hind legs and tail tuft.
- **Sculpture surfaces:** the Queen, Truth, Justice, Motherhood and the bronzes use a plain UV, so ashlar joints no longer cross them.
- **The Queen:** she gets a crown with arches, a veil, and the state robe over the plinth front.
- **Forecourt spruce:** fuller and darker, 7.6 m tall with a 2.9 m spread, closer to the 0:30 frame. It stays undecorated (S4).

## Uncertainties
- **Bulb colour:** warm white is a judgement. S1 to S3 confirm the tree is lit but not the colour for 2026.
- **Tree position:** taken from the 2023 "beside Big Ben" report. The exact 2026 spot is unverified.
- **Members' gate and Carriage Gates:** their positions are judged from the OSM yard outline. Their detail is simplified.
- **Buckingham forecourt tree:** no 2026 evidence of lights, so none were added.
- **Boudica statue** (west end of Westminster Bridge): still missing. It stands outside the WEST contract area (x 45..50, z 35..45, owned by the RIVER/WORLD ground). Left for the owner to assign.
- **WORLD's parliament HERO box still covers New Palace Yard.** The new railings and tree are inside a solid box. The dinosaur cannot reach them and they need no collision of their own.

## Cost (in game, london-west group shown versus hidden, shadow pass included)
- Phone: 17 calls and about 125k indices (was 16 calls and 105 to 110k).
- Desktop: 18 to 21 calls and about 180k indices (was 16 to 19 calls and 147 to 154k).
- London Palace draws are unchanged: the bronzes moved into the stone draw.
- Screens: `/private/tmp/dc14/32-WEST/` (`pre*` before, `b*` after; desk and phone).
