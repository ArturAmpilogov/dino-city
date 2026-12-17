# DC33 WINDOWS: London ordinary building windows

An extra lane for Request 29, separate from RIDES, LIFE, FESTIVE and TRAFFIC. Only `city.js` changed.

## Problem (old33west.jpg, old33go.jpg)

The ordinary destructible blocks are the brick terraces on the South Bank and the Portland stone offices in Westminster. Nearly all their windows showed black, because the atlas glass is a dark metallic pane that reflects an overcast sky. The shopfronts were empty grey glass.

## Change

`londonWindows(walls)` adds one more shader hook to the shared wall material. It chains after `shadeCity` and `addDetail` and runs only when `LONDON` is true, so Yerevan never compiles it.

- **No new geometry, meshes, textures or draw calls.** The lit panes are part of the wall texels, so they crack, clip and fall with each block. Demolition is untouched.
- **Upper windows** keep shadeCity's choice per window (dark room, blind, lit room):
  - Lit rooms glow gold under a ceiling-lamp hotspot, in a colour temperature that differs window to window.
  - About half of the windows with a blind are lit behind it, and the blind glows amber.
  - Some windows have curtains drawn to the sides.
  - A few windows have a small Christmas tree with baubles and a star, fairy lights (warm or coloured), or a wreath with a red bow.
  - On the modern curtain wall the offices are cooler and dimmer, and fewer of them are lit.
- **Shopfronts:** each street bay gets one of six displays, each in its own light colour:
  - presents with ribbons
  - decorated firs with a star
  - mannequins in winter coats
  - a cafe counter with cakes and pendant lamps
  - a florist's wreaths and poinsettias
  - shelves of books and toys
- **Every shop** has an evergreen garland with red and gold baubles and a scalloped string of warm bulbs. These stay visible further out than the display does.
- **Closed shops:** about 6% of shops are shut and show only a dim glow.
- **Distance fade:** detail fades to a plain glow once a pane is only a few pixels across (`fwidth`), so there is no shimmer at distance.
- **Lit panes stop mirroring the sky:** they lose most of their metalness and their dark glass colour.

## Not changed

- Landmarks, which are drawn by the london-*.js builders with their own materials.
- Yerevan.
- Demolition and the clip shader.

## Checks

These were desktop and phone runs on the shared dev server, from `/private/tmp/dc14/33-WIN/shot.cjs`. Shots `b*` to `e*` are in that folder.

- No page or console errors.
- **Draw calls:** unchanged by this lane, since it adds no meshes. Totals moved during the runs only because other lanes were editing in parallel.
- **Fragment cost:** the extra shader work applies only to glass texels.

## Uncertainties

- The share of lit windows is about 50% of upper panes. That is a judgement for a December evening, not taken from a reference.
- The displays are generic London high-street types, not copies of real shops.
- I did not test on a physical phone. The phone emulation renders correctly.
