# London WEST references: Palace of Westminster, Elizabeth Tower, Westminster Abbey

Answers CODEX.md Request 23 (LONDON29, WEST lane). Written 2026-12-14. Nothing was downloaded into the project. Every texture in `london-west.js` is painted on a canvas when it loads, and all geometry is original.

## Sources

"Checked" means the date I read the source. "Capture" is the date of the imagery or data, or "unknown".

| Id | Source | Capture | Checked | Angle / kind | Details used |
| --- | --- | --- | --- | --- | --- |
| O1 | OpenStreetMap API map call, bbox -0.1290,51.4975,-0.1235,51.5012 (https://api.openstreetmap.org/api/0.6/map?bbox=-0.1290,51.4975,-0.1235,51.5012), © OpenStreetMap contributors, ODbL | Live database, 2026-12-14 18:20 (UTC+4) | 2026-12-14 | Plan: building and building:part outlines with height and min_height | Footprints and relative positions of the Elizabeth Tower, Victoria Tower, Central Tower, Westminster Hall, St Stephen's Hall and Porch, river-front ranges, the paired pavilion turrets (z 82-87/92-97, 129-134/165-169, 201-206/211-216 after mapping), the Jewel Tower, St Margaret's and the Abbey. Heights for the parts: Victoria Tower 96 m, ranges 24 and 28 m, turrets 33 and 36 m, Westminster Hall ridge 28 m. |
| F1 | https://webtest.parliament.uk/about/living-heritage/building/palace/big-ben/facts-figures (UK Parliament) | Undated text | 2026-12-14 (search extract) | Text | Elizabeth Tower 96.3 m, dials 7 m across with centres 55 m above the ground, hour figures 60 cm, Victoria Tower 98.5 m |
| F2 | https://en.wikipedia.org/wiki/Big_Ben | Lead photo captioned "July 2026, after renovations" (text only, not viewed) | 2026-12-14 | Text | 12.2 m square base. Anston limestone over brick, with a cast-iron framed spire above 61 m. Dials 6.9 m and gilded surrounds. The inscription DOMINE SALVAM FAC REGINAM NOSTRAM VICTORIAM PRIMAM under each dial. Dials and hands back in Prussian blue after the 2017–2022 work. Dials lit from dusk to dawn. Ayrton Light over the belfry. Shields above the dials. Hands 8.75 ft and 14 ft. Cast-iron roof tiles. |
| F3 | https://en.wikipedia.org/wiki/Palace_of_Westminster | Lead photo captioned "(2026)" (not viewed) | 2026-12-14 | Text (part summarised) | Central Tower is an octagon over the Central Lobby with a spire, 91 m. Victoria Tower is 98.5 m with the Sovereign's Entrance arch (15 m) and a 22 m flagstaff. Pinnacles rise between the window bays. Speaker's House at the north end, Lord Chancellor's residence at the south end. |
| F4 | https://www.thehistoryofart.org/architecture/landmarks/palace-of-westminster/ and https://structurae.net/en/structures/palace-of-westminster | Undated text | 2026-12-14 (search extract) | Text | River front about 265–300 m long. Wings and centre divided into bays by hexagonal buttresses. The north and south returns are also bayed. |
| F5 | https://www.parliament.uk towers page (https://webtest.parliament.uk/about/living-heritage/building/palace/architecture/palacestructure/towers-of-parliament) | Undated text | 2026-12-14 (search extract) | Text | Central Tower 91.4 m. It was designed as a ventilating chimney, which is why ventilator spirelets are modelled along the roofs. |
| F6 | https://en.wikipedia.org/wiki/Westminster_Abbey and https://prod-v7-archive.westminster-abbey.org/media/4101/abbey-dimensions-for-web.pdf | Undated | 2026-12-14 (search extract; the PDF itself was not opened) | Text | West towers 68.6 m (225 ft 4 in) to the pinnacles, by Hawksmoor and James, completed 1745. Highest Gothic nave in England, vault 31 m, eleven-bay nave with aisles. Two tiers of flying buttresses. North front with three porches and a rose window. Henry VII Chapel at the east end with polygonal turrets and cupolas. Portland and Reigate stone. |
| P1 | Reuters Connect, "A woman walks across Westminster Bridge on a foggy morning" (link in Request 23) | 4 Dec 2026 per Request 23 | 2026-12-14 | View from the bridge toward Elizabeth Tower | **Could not be opened**: the fetch tool refuses reutersconnect.com. No visible details were taken from it. The fog and wet light belong to WORLD. |
| P2 | YouTube MzHM4YIs8NY, "London Rainy December Evening Walk … Christmas 2026" | December 2026 (title) | 2026-12-14 | Title only | Only the page title loaded. No timestamps were checked, and I cannot watch video in this session. |
| P3 | YouTube mUw94dGGuNk; x.com/KingsGuardTours/status/2130352538415231099 | 2 Dec 2026 per Request 23 | 2026-12-14 | — | These are the Buckingham Palace tree (PALACE lane) and were not used here. |
| C1 | Wikimedia Commons, Palace of Westminster at night (https://c.enwp.org/wiki/File:PalaceOfWestminsterAtNight.jpg) | Older than 2026, unknown | 2026-12-14 (search result only) | From the south bank at night | Not viewed. Listed as the night reference to compare against when a browser view is possible. |

### Details taken from general architectural knowledge, not from a checked photo

Please verify these against December 2026 imagery.

- Elizabeth Tower:
  - five louvred lancets per belfry face;
  - two tiers of gilded lucarnes on the spire, three and two per face;
  - a crocketed gable over each dial;
  - corner pinnacles at the clock stage and the belfry.
- Each river-front pavilion has a pair of octagonal turrets with cast-iron pyramid caps.
- The river front has three window storeys over the terrace storey, carved heraldic panels under the principal-floor windows, and a panelled parapet with cresting.
- Westminster Hall has a lead roof with a louvre lantern, and its north front has a great window between two towers.
- The Abbey: a clock on the north face of the north-west tower, and a small clock on St Margaret's tower.

## Mapping to the contract

- Rotation and scale:
  - real metres around the Elizabeth Tower (OSM way, 51.50072, −0.12462), with x east and z south;
  - rotated 7.0° (atan(32/260), from the river-front line) so the front runs due south;
  - x scaled ×0.49 east of the tower (river side) and ×0.75 west of it;
  - z: `Z = 75 + w·0.505`.
- This lands:
  - the Elizabeth Tower at x 23.4–31.1, z 72.3–79.4 (contract (26, 75));
  - the river face at x ≈ 54, with pavilions to 59.6;
  - the Victoria Tower at x 3–21, z 205–217 (contract z ≤ 218).
- Heights are 0.72 of the real ones:
  - Elizabeth Tower 69 m, dial centre 39.6 m;
  - Victoria Tower 71 m to the turret caps;
  - Central Tower 66 m;
  - river front 16 m to the cresting.
  The hero towers keep their real width-to-height ratio of about 1:8.
- The Abbey has its own 0.55 scale with the axis along x and the centre line at z 158. It spans x −139.7 (west towers) to −41.6 (Henry VII apse), then shifts 1.5 m east so the west front clears Broad Sanctuary in `london-map.json`. St Margaret's is at x −93..−65, z 115..126.
