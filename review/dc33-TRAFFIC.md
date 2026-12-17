# DC33 TRAFFIC: London's ambient buses and cabs

Only `london-traffic.js` was changed; routes, lanes, the traffic logic and the
arena.js hook are the same as DC32. Every vehicle is still built in code from
flat panels and extrusions: no textures and no asset files.

## What changed

All three vehicles:
- **Glass:** dark tinted panes in black frame bands, with a dim saloon light
  behind them and a thin sky reflection along the top edge.
- **Passengers:** head-and-shoulders silhouettes in the windows, the driver
  at the wheel and people on the stairs.
- **Bodies:** roof and edges rounded by a bevel, so the outline is no longer
  boxy from the high camera.
- **Wheels:** a tyre, a rim ring, a dished hub with a ring of nuts, a centre
  cap and a mark that shows the wheel turning. The hub colour comes from each
  vehicle: silver on buses and cabs, red on the heritage bus.

Red bus (New Routemaster style):
- Route number and destination on amber LED displays: front, by the front
  door and at the rear. The route number varies from bus to bus (12, 53,
  148, 159, 211, 453, 3, 87). The shader lights each digit's strokes per
  vehicle, so this costs no extra draw call.
- Panel seams, a line between the decks, darker wheel-arch lips.
- Roof seen from above: seams, two hatches, a rear cooling pod and the edge
  gutters.
- Lights: LED headlamps, a running-light strip, indicators, tall tail lamps.
- Mirrors on stalks, a slatted rear engine grille.

Heritage open-top bus (as in Ie3F5-PZ2pQs3800):
- Gold lining along the skirt, under and over the windows, and round the
  wheel arches.
- An advert board on the upper deck in green and cream, with invented
  lettering (no real advert).
- A garland on both rails and across the front, with red and gold baubles
  and warm bulbs.
- On the open deck, seated passengers in coats, some in Santa hats; seen
  from above.
- Front: a chrome radiator with slats, round headlamps in chrome rings, a lit
  destination box and the driver in the half cab.

Black cab:
- A more rounded body.
- Chrome trim round the windows, along the belt line and on the roof
  gutters.
- Door shut lines, handles, mirrors and flared wheel arches.
- A chrome grille with slats, round headlamps in chrome rings, indicators.
- The lit TAXI sign has lettering.

## Cost

| Item | DC32 | DC33 |
|---|---|---|
| Draw calls (3 bodies, wheels, light pools) | 5 | 5 (unchanged) |
| No shadow pass | yes | yes (unchanged) |
| Triangles per bus / heritage / cab, desktop | — | 1058 / 2742 / 560 |
| Triangles per bus / heritage / cab, phone | — | 1022 / 2078 / 508 |

- Phones also keep the lower vehicle caps of 8 buses, 2 heritage buses and 14
  cabs, with 8-segment wheels and fewer deck passengers and bulbs.
- Desktop at full caps adds at most about 33k body triangles plus about 31k
  wheel triangles. Only vehicles within the camera's far plane are drawn.

## Checks

- `lanes.cjs`: all 4 lanes clear of buildings, water and pavements (0 bad
  points).
- Desktop round: spawn view and bridge view. Traffic still stops for the
  dinosaur and there are no page errors.
- Phone render (844x390) shows no errors.
- Screenshots are in `/private/tmp/dc14/33-TRAFFIC/`.
