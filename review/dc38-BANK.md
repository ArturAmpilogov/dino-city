# DC38 BANK (london-bank.js only)

## What changed
- **Footprints:** `buildBank(scene, mobile)` now returns `footprints`: one footprint per riverside market chalet, 36 in total covering both rows.
  - Each comes from `prepare()` in footprint.js, with `h: 3.4`, `name: "chalet"`, `kioskId: "b0"…"b35"` and `setSmashed(boolean)`.
  - Ids follow `chaletLayout()` order, which has no randomness or device branch, so the same ids appear on desktop, phone, host and guest.
  - Each footprint is the chalet's own box. The lane between the rows and the two crossings stay open.
- **No other new collisions:** County Hall and the Festival Hall still collide through london-city.js's hero boxes.
- **`BANK_FOOTPRINTS`:** the export is unchanged for pedestrians.
- **`setSmashed(true)` (visual only, idempotent):**
  - The chalet's walls, roof, counter, goods, lit back and garland are hidden, along with its eave bulbs, garland sprites and its box in the shadow proxy.
  - Low wreckage appears in their place: a fallen roof panel, strewn boards, post stumps, a snapped counter top, spilled goods and a torn sign.
  - `setSmashed(false)` restores everything exactly.
- **How hiding works:** vertex ranges are recorded per chalet in the shared buckets. Hiding collapses those vertices below the paving and restoring copies the originals back, with `addUpdateRange` uploads.
  - There are no per-stall draw calls or objects. Market LOD (the far draw-range cut) is unchanged.
  - The wreckage is built hidden in the same timber bucket.
  - The shadow proxy now uses one box per chalet instead of two whole-row boxes.
- **Not hidden:** the shoppers at the counters stay, standing by the wreck. They are part of the shared crowd, not the stall.

## Checked (headless shell 1254, localhost:5197 London)
- 36 kiosk footprints in `city.fixed`, all with unique ids and a `setSmashed` function.
- Smashing b0–b3 and b20–b22 hid those chalets and showed their wreckage; toggling false/true/false restored them.
- No page errors.
- Screenshots: /private/tmp/dc14/29-UI/ks-sheet.jpg (before, smashed, restored).
