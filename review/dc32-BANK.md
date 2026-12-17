# DC32 BANK — london-bank.js (Request 26)

Checked 2026-12-14. No reference images are shipped in the game. All geometry is original and batched.

## References inspected

| File | Source | What it shows | Used for |
|---|---|---|---|
| Ie3F5-PZ2pQs4180.jpg | YouTube Ie3F5-PZ2pQs, 69:40 (t=4180s), daylight | Queen's Walk at the Eye: crowded, lamp standards on pedestals in the walk, festoon overhead, County Hall on the right | Inland lamp line round the Eye, more people |
| MzHM4YIs8NYs1092.jpg | https://www.youtube.com/watch?v=MzHM4YIs8NY&t=1092s (18:12), rainy dusk | Eye forecourt: dolphin lamp on a granite pedestal, granite cube seats, lit glass pavilion, wet reflective stone | Cube seats, glass pavilion, wet paving and glints |
| MzHM4YIs8NYs1210.jpg | https://www.youtube.com/watch?v=MzHM4YIs8NY&t=1210s (20:10), rainy dusk | Stone parapet with lamp pedestals; warm festoons scalloped lamp to lamp; long gold reflections on wet paving | Parapet profile, 12 m lamp rhythm, swags with flex, reflection streaks |
| winter-light0.jpg | https://southbank.london/whats-on/winter-light (page capture) | Purple luminous rectangular outlines hung in the riverside trees | Purple rectangles in the walk's plane trees and over the market lane |
| winter-market0.jpg, winter-market2.jpg | https://southbank.london/whats-on/winter-market (page capture) | Chalets heavy with fir garlands and warm bulbs; icicle curtains over the lane; dense crowd | Swagged fir garlands with baubles, wreaths, warm bulb curtains kept |
| Organiser text (relayed by the owner) | southbank.london winter-light | Colourful dome; winter neon motifs on Southbank Centre glazing | Our own ribbed dome with coloured panes; star, snowflake, fir and crescent neon outlines on the Festival Hall upper glazing |
| pre32walk/bank/market.jpg | Owner's pre-DC32 renders | Bare walk at the Eye, flat neon-green band, plain chalet fronts | What needed fixing |

## Changes

- **Parapet:** granite plinth, panelled dado with dies every ~3.2 m, moulded coping and drip. It now runs the whole County Hall front. Gaps: the bridge ramp (z 8..35) and the Eye's lowest capsules (z -62..-28).
- **Lamps and festoons:** a dolphin lamp on a pedestal every 12 m, from the bridge ramp to the market's north end. Round the Eye (z -72..-18) the line steps inland to x = 163.5. Warm festoons with a visible flex are scalloped lamp to lamp along the whole chain.
- **Seating:** timber and iron benches face the river between lamps. Granite cube seats sit by the Eye.
- **Glass pavilion:** lit glazed pavilion against the north wing (x 170.6..176.8, z -82..-66), with shop bays, people and a blue head strip.
- **Paving:** darker and glossier for the wet look. Lamps, festoons, the dome and the purple frames get warm reflection streaks in the paving. These go in the existing bulb sprite draw (negative size), so no new draw.
- **County Hall wash:** stays green to cyan (owner confirms it is real). It is now an uplight from the foot, fading out by about 7.5 m, broken into pools per bay, with no diffuse dimming. Stone texture and shadows still read.
- **Market:** chalets get swagged fir garlands with red and gold baubles, and a wreath on each counter front. Purple Winter Light outlines hang over the lane every 12 m. The bulb curtains are kept.
- **Southbank:** purple rectangles hang in the walk's plane trees, replacing the white trunk frames. Added a coloured light dome at (183.5, -169) and the neon motifs on the Festival Hall glazing.

## Uncertainties

- The glass pavilion's exact footprint and use are a guess from one rainy frame.
- The dome's position and the motif designs are our own. Only their existence is confirmed (organiser text). Their placements are not.
- The purple frames' count and sizes are estimated from one photo.
- The grey lane stripes on the walk and the green lawn by the Eye in the renders are not drawn by BANK.

## Numbers (live ?map=london, this session, other lanes' work in progress included)

| | Desktop | Phone |
|---|---|---|
| Bank indices | 189,883 (was 141,837) | 118,823 (was 88,964) |
| Play max | 98 calls, 1,122,844 indices | 69 calls, 846,533 indices |
| Bank draw calls | unchanged | unchanged |
| Page errors | none | none |

The desktop play total is over 900k because of the combined London work in progress. BANK adds about 48k of it.
