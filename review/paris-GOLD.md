# Paris DC35 QA: GOLD (paris-tower.js only)

Date: 2026-12-15. Scope: night lighting of the tower. No geometry, draw-call or texture-size change.

## References used

- `/private/tmp/paris35/ref2.jpg`, `ref3.jpg` (owner close-ups looking up between the pillars, blue hour / night; date unknown). Used: dark brown iron, bright gold on the member edges, sky visible through the lattice, arch flanges reading as lines.
- Real-photo facts noted in `review/paris-TOWER.md` (toureiffel.paris illuminations and sparkle pages). Used: projectors sit at the foot of each stage and shine up, so each stage is brightest low down and darker under the next platform; the sparkle is short white flashes.
- QA renders `phone9play.jpg`, `quick9play.jpg` (before): pale peach solid block, beacon read as a crossed rotor.

## Changes

- Darker paint (`IRON`, `IRON_D`, `DECK`), so unlit iron reads as dark brown.
- Gold tint changed from (2.45, 1.12, 0.28) to (2.15, 1.08, 0.10). It stays saturated gold after ACES tone mapping instead of clipping to cream.
- Per-quad shading, computed once at build time and stored in the existing `glow` attribute:
  - `band(y)`: brightest low in each stage, a dark band under the first and second floors and through the middle of the shaft, friezes lit hard.
  - `cellHash`: ±15% variation per 2.6 m cell.
  - The fine lattice is scaled to about 0.4, so it reads as dark iron with a faint warm fill.
- Lit edges: outer corner chords (1.2), X bracing on the outer faces (1.08), shaft chords and X bars, and the arch flanges and ribs (1.12–1.3) now carry the gold against the dark lattice.
- Lattice texture: thinner bars with darker flanges.
- Far lattice: the old alpha boost turned the lattice into a solid sheet at range. It is now a stable screen-space dither (interleaved gradient noise) at the lattice's true coverage, so sky shows between the lit members near and far. This is shader-only.
- Beacon: narrower root and 10 radial segments instead of 12 (−48 indices). Fade is pow 4, shaft alpha 0.05, a small root glow, and the hard crossed lines are gone.
- Sparkle: larger points (minimum 2.4 px), brighter, 12 s in every 50 s (first at 6 s). The point count is unchanged.

## Measured (owner `qa.cjs`, copy in `/private/tmp/paris35/GOLD`)

| view | calls | indices |
| --- | --- | --- |
| desktop play (10,10) | 96 | 947,218 (was 945,110; the difference is other lanes' concurrent edits, the tower geometry is unchanged) |
| desktop tower | 69 | 659,728 |
| phone tower | 35 | 404,477 (phone9 403,271) |
| phone bridge | 48 | 463,093 |

Tower draws are unchanged: 3 LOD materials, lifts, beacon, and the sparkle only while it runs.

## Shots

Shots are in `/private/tmp/paris35/GOLD`:
- `quickGplay.jpg`, `phonequickGplay.jpg`: the distant opening view.
- `phoneGbridge.jpg`, `deskGbridge.jpg`: mid range.
- `phoneGtower.jpg`, `deskGtower.jpg`: under the tower, compared against `ref2` and `ref3`.

The backup of the previous file is `GOLD/paris-tower.before.js`.

## Known

- The camera can sit inside a corner chord in the under-tower spot (the orange slab in `phone9tower` and `phoneGtower`). That is camera and collision, not lighting, and outside this lane.
