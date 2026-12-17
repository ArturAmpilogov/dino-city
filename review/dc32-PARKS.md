# DC32 PARKS: references and uncertainties

Lane: PARKS (london-city.js, city.js London switch; street-furniture.js London-only tidy hook, by owner's leave).
Compiled 2026-12-14.

## References checked

| # | Source | Capture date | Angle | Used for |
|---|--------|--------------|-------|----------|
| P1 | /private/tmp/dc14/maps32park.jpg (Google Maps satellite, St James's Park Lake) | Google imagery 2026, exact date unknown | Vertical, north up | Lake shape: wide east basin round Duck Island, narrow waist at the Blue Bridge, West Island; branching tree-lined paths. |
| P2 | maps32parl.jpg | 2026, date unknown | Vertical | Parliament Square Garden lawn, statues on the north and west walk, carriageway on all four sides. |
| P3 | maps32white.jpg | 2026, date unknown | Vertical | Whitehall Gardens: long narrow lawns on both sides of Horse Guards Avenue, oval walks, memorials, Embankment carriageway on the river side. |
| P4 | maps32jubilee.jpg | 2026, date unknown | Vertical | Jubilee Gardens: broad pale looping walks between raised lawns; winter trees on the edges. |
| P5 | maps32eye.jpg | 2026, date unknown | Vertical | Gardens' relation to the Eye and the Queen's Walk. |
| P6 | pre32park/white/square/jubilee.jpg, post32garden/circle/west/lake.jpg | Game renders, 2026-12-14 | as shot | What was wrong: straight canal lake, misplaced bright lawn rectangles, duplicate greens, zebra under the square lawn, lawns over the Embankment, scrambled Jubilee outlines, disconnected paths. |
| P7 | OpenStreetMap API 0.6 `map` calls (4 bboxes: park -0.1420,51.5000,-0.1285,51.5048; square -0.1290,51.4995,-0.1255,51.5017; Whitehall -0.1260,51.5025,-0.1215,51.5070; Jubilee -0.1215,51.5028,-0.1165,51.5058) plus `way/{374967809,4264083,4264082}/full` | OSM state downloaded 2026-12-14 20:37 local | Plan | Geometry: lake outline (relation 276130), Duck Island and West Island, park footways and cycleways, Blue Bridge way, Parliament Square grass, walks and 11 statue nodes, Whitehall Gardens grass, walks, memorial and tree nodes, Jubilee Gardens grass, outline, walks and trees. (c) OpenStreetMap contributors, ODbL. |

## Transforms (all through tools/london_map.py's spline first)

- St James's Park: x squashed [-245,-75] -> [-231,-89] so the lake ends inside the park lawn (Horse Guards Road at -80, the Memorial ring at -232). z unchanged.
- Paths: clipped to the park lawn, cut at the water, kept only if connected to the network; dead ends within 50 m of the railings run on to the edge.
- Blue Bridge: OSM way, lengthened to dry land; arched deck, three spans.
- Parliament Square: no transform. East and south carriageways added from OSM 'Parliament Square' ways (nudged off the walk), drawn only; traffic route untouched.
- Whitehall Gardens: x compressed into 29.5..39 (south) and 27.5..39 (north), so they stay west of the Embankment carriageway (traffic at x 41..53).
- Jubilee Gardens: OSM box x 154..218, z -124..-54 fitted non-uniformly to x 182..216, z -172..-90 (Request 26 footprint). The loops are stretched north-south by about 2.2:1 against true shape.

## Uncertain / judged

- Satellite imagery dates are unknown; the seasonal state (bare trees, evergreen island thickets) is judged for December.
- Statues are generic bronze standing figures on pedestals (no likenesses); Whitehall war memorials are generic pylons with figure pairs.
- Jubilee mound heights (up to about 1 m) are judged from the scheme, not measured.
- Path widths (2.4..3.6 m) are judged against the compressed plan.
