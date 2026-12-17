# LONDON29 WORLD: references

Lane: WORLD (arena.js, london-city.js, city.js London switch, tools/london_map.py, london-map.json).
Compiled 2026-12-14. "Checked" means the page or data was opened on this date; I did not watch the
videos frame by frame, so the video rows list only what Request 23 says about them.

## Geometry source (primary)

| # | Source | Capture date | Used for |
|---|--------|--------------|----------|
| G1 | OpenStreetMap API 0.6 `map` calls, 24 tiles over lat 51.4925..51.5095, lon -0.1470..-0.1060 (https://api.openstreetmap.org/api/0.6/map?bbox=...). The Overpass endpoints overpass-api.de, overpass.kumi.systems, maps.mail.ru and overpass.private.coffee were all at capacity or timed out. | OSM database state when downloaded, 2026-12-14 18:20 local | Every non-hero building outline and its height or level count, the street network and road classes, lawns and gardens, and street trees. 94k nodes and 18k ways. Map data (c) OpenStreetMap contributors, ODbL. |
| G2 | The same extract: anchor coordinates from named OSM ways and nodes | 2026-12-14 | Elizabeth Tower way 51.50071,-0.12455; Victoria Tower way 51.49832,-0.12537; Westminster Bridge way 51.50093,-0.12398 (the anchor point used is the mid-span 51.50093,-0.12227); Victoria Memorial way 51.50184,-0.14059; London Eye way 51.50346,-0.11964; Royal Festival Hall way 51.50581,-0.11704; Westminster Abbey way 51.49941,-0.12743; Horse Guards way 51.50477,-0.12705; HM Treasury node 51.50177,-0.12929; Portcullis House way 51.50131,-0.12477. |

**Warp.** tools/london_map.py fits a thin-plate spline through 19 anchors that map real lat/lon to the Request 23 game plan (for example, Elizabeth Tower to (26,75) and the Victoria Memorial to (-251,-65)). The fit is exact at every anchor; the generator's printout confirms Elizabeth Tower lands at (26,75).

OSM features in these areas are dropped and left to their lanes: the hero boxes, the Thames x 52..158, the park, the bridge approaches and the Memorial ring. The spawn forecourt round (10,10) is also cleared.

Heights are OSM `height` (or levels × 3.6 m) × 0.72, because the plan is compressed about 2×.

**Styles from OSM tags:**
- `portland`: government, civic and office buildings, plus everything in the Whitehall strip.
- `brick`: other buildings.
- `modern`: buildings over 40 m, and very large sheds such as the Waterloo roof.

## Facade and detail references

| # | URL | Date of capture | Angle | Details used |
|---|-----|-----------------|-------|--------------|
| F1 | https://www.wikipedia.org/wiki/100_Parliament_Street and https://britishlistedbuildings.co.uk/101066103 (GOGGS listing) | Listing text, undated; checked 2026-12-14 | Text: the Parliament Square elevation | Portland stone cladding, leaded and slate roofs. The `portland` tone set (cream to soot grey) and its narrower bays (3.2 m) and taller ground floor (5.2 m). |
| F2 | https://historicengland.org.uk/images-books/photos/item/AA065894 | 1959 | Elevated view south along Whitehall from Great Scotland Yard | Whitehall runs as a wide straight street of uniform stone blocks with the Cenotaph in the carriageway (built at the warped OSM position -8,-8). |
| F3 | https://en.wikipedia.org/wiki/Birdcage_Walk and https://www.graftingardeners.co.uk/st-james-park/ | Text, undated | Text | Birdcage Walk and The Mall frame the park; London planes dominate; Horse Guards Road is the east edge. The park railings, its plane trees (bare in December) and the two edge roads. |
| F4 | https://api.parliament.uk/historic-hansard/written_answers/1956/dec/18/birdcage-walk-trees | 18 Dec 1956 | Text | A double row of planes along Birdcage Walk, consistent with OSM's tree nodes there. |
| F5 | OSM water and park outlines of St James's Park (G1) | 2026-12-14 | Plan | The long east–west lake, Blue Bridge position (-159,-38 warped), Duck Island at the east end, the west tip near the Memorial gardens. |

## December 2026 and weather evidence (from Request 23)

| # | URL | Date | Use here |
|---|-----|------|----------|
| W1 | Reuters Connect, foggy morning on Westminster Bridge (link in Request 23) | 4 Dec 2026 | Wet, low-contrast grey light, used for the overcast palette and the haze colour. Not opened in a browser; the date and description are from Request 23. |
| W2 | https://www.youtube.com/watch?v=mUw94dGGuNk and https://x.com/KingsGuardTours/status/2130352538415231099 | 2 Dec 2026 | Overcast sky at the Palace. The Palace tree itself is the PALACE lane's. Not watched; the date is from Request 23. |
| W3 | https://www.youtube.com/watch?v=MzHM4YIs8NY and https://www.youtube.com/watch?v=Ie3F5-PZ2pQ | Dec 2026 (per Request 23) | Rain, and wet reflective paving and asphalt. Used for the rain streaks, the lower ground roughness and the darker rain-wet flags. Not watched; the timestamps are unknown. |
| W4 | https://www.southbankcentre.co.uk/activity/winter-market/?eventId=925038, https://southbank.london/christmas | Season 2026 | The market is the BANK lane's; nothing from it is in WORLD. |

## Not used, by rule

- No snow: `setSnow(0)` in London, and no snow collars on the trees.
- No speculative lights: no LED strings on the trees and no Yerevan searchlights.
- No Yerevan objects: no New Year tree, no street life and no parked cars.
- The rest comes from OSM or is drawn in code from the sources above.
- The dusk sky and the ground and lawn textures are painted procedurally in code; no photographs or copied assets.
