# PARIS INFILL 37: PILLARS

Owner: Claude. File: `paris-tower.js` only.

## What changed

- `pillarOffices()` builds a ticket or lift station on both inner faces of each masonry foot, for 8 fronts in total. References: under370/374/375 (Pilier Est office: charcoal front, yellow CAISSES fascia, dark canopy, PILIER name board, Vauban barriers and a queue).
  - Body: a charcoal kiosk set 3.2 m into the pad, 5 cm proud of the stone, y 0..3.3, along the face 19..27.6 m from the tower axis. This keeps it clear of the inner and outer corner chords and their shoes.
  - Glass ticket windows (3 on desktop, 2 on phone): a lit back office above a darker counter band, posts, a ledge, a transom, and a lit glazed door at the outer end.
  - An ochre fascia, a charcoal canopy (y 3.35..3.5, 0.75 m overhang), and downlights under the fascia.
  - Signs. x faces (seen along the main axis) say "CAISSES · BILLETS · TICKETS". z faces say "PILIER NORD / EST / SUD / OUEST", matching the real compass with x towards the Champ and +z southwest. A small plaque on the canopy says "ASCENSEUR · LIFT" on the two lift pillars (EST, OUEST) or "ESCALIER · STAIRS" on the others.
  - z faces: a grey crowd-rail run 1.5 m out, closed at the inner end, with a 5-person queue (3 on phone). x faces: 2 people at the windows (1 on phone), ending before the stanchions of the paris-base.js queues, which start 1.3 m off the pad.
- The sign text lives in a small white canvas map on the existing lamp material (512x256, or 256x128 on phone), with no mipmaps. Every existing lamp quad samples the white centre texel, so the rest of the tower is unchanged. This adds no new draw, material or mesh.
- `buildLevel(L, near)`: the offices go into the near level only (desktop L0, phone L1). Far levels are unchanged.

## Budget (measured)

| Level | Before | After | Extra |
|---|---|---|---|
| Desktop near L0 | 72,252 | 78,516 | +6,264 (≤8k) |
| Phone near L1 | 46,326 | 50,670 | +4,344 |

- Draw calls: unchanged (iron, lattice and lamp are the same 3 LOD meshes).
- Headless Chrome, desktop: axis views 65-69 calls, 0.48-0.53M indices per frame. Phone: 41-47 calls, 0.41-0.45M.
- Screenshots are in /private/tmp/paris35/PILLARS/{desk,phone}*.jpg.

## Clearances

- The bodies are inside the existing leg footprints. No new collision, and no gameplay change.
- The furthest anything reaches towards the centre: rails at world z 33 / 63, people at z 32.8 / 63.2, canopy at z 32.25 / 63.75. The z 34..62 band stays open.
- No edits to other modules. No U+2014.
