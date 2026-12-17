# Yerevan reference: Republic Square, December 2026

Answers CODEX.md Request 4, item "R27 to R31 / Q6 P1, Yerevan". Written 2026-12-12 (night of the tree lighting).
The photos are reference only. Nothing was downloaded into the project.

## Sources

| Id | Date of photo | What it shows | URL |
| --- | --- | --- | --- |
| S1 | 4 Dec 2026, dusk | Fir tree, unlit, with David of Sassoun statue in front (TASS 102189744) | https://www.tassphoto.com/ru/feature/589211/page/1 |
| S2 | 4 Dec 2026, sunset | Same kind of tree as a silhouette (TASS 102189741, 15/38) | https://www.tassphoto.com/ru/feature/589211/page/1 |
| S3 | 12 Dec 2026, night | Sputnik video, 0:52: lighting ceremony, fireworks, arcades | https://arm.sputniknews.ru/20261212/shqegh-hravarutjun-u-lujseri-par-erevanum-varvecin-erkri-glkhavvor-tvonatsari-lujsery-110385614.html |
| S4 | 12 Dec 2026, night | Sputnik gallery, 12 frames (published 22:14) | https://arm.sputniknews.ru/20261212/heqiatajin-mjuziql-ev-hravarutjun-hajastani-glkhavvor-tvonatsari-lujsery-lusankarnerum-110387352.html |
| S5 | Dec 2023, wet night | Government House with seasonal lights, wet paving | https://commons.wikimedia.org/wiki/File:Украшенная_Площадь_Республики_в_декабре_2023_1.jpg |
| S6 | Dec 2023, wet night | Marriott corner, ring road, zebra crossing | https://commons.wikimedia.org/wiki/File:Украшенная_Площадь_Республики_в_декабре_2023_4.jpg |
| S7 | 17 Jan 2020 (EXIF), snow | The 2018 tree by day, History Museum behind | https://commons.wikimedia.org/wiki/File:Christmas_Tree_in_snow,_Yerevan.jpg |
| S8 | 2019, summer | Government House and clock tower by day | https://commons.wikimedia.org/wiki/File:Yerevan-Republic_Square-10-Government-2019-gje.jpg |
| S9 | 2019, summer | Marriott and Foreign Affairs arcades, lawn, lamps | https://commons.wikimedia.org/wiki/File:Yerevan-Republic_Square-36-Marriott-Foreign_Affairs-2019-gje.jpg |
| S10 | 2019, summer | History Museum, fountain pool, paving | https://commons.wikimedia.org/wiki/File:Yerevan-Republic_Square-02-Museum-2019-gje.jpg |

Sizes and weather:

| Id | Fact | URL |
| --- | --- | --- |
| F1 | 2018 tree: 35 m plus a 2 m top (37 m overall), 14.4 m base diameter, made by Russian Green Trees | https://panarmenian.net/m/eng/news/262994 , https://www.aysor.am/en/news/2018/12/03/տոնածառ/1498742 |
| F2 | The tree in use is still the 2018 one; its branches and lights were all replaced in 2025 (about 50 million AMD) | S3 text |
| F3 | Government House: 25 m high, with a clock tower "30-meter high" facing the square | https://visityerevan.am/places/details/531/en |
| W1 | 8 Dec 2026, 11:36: heavy snow, traffic trouble, City Hall clearing roads with salt and sand overnight | https://armenpress.am/en/article/1267702 |
| W2 | 9 Dec 2026, 15:03: no snow in Yerevan in the daytime on 9 and 10 Dec; snow forecast for the evening of 11 Dec, the night of 12 Dec, and 13 to 14 Dec; black ice 9 to 10 Dec | https://armenpress.am/en/article/1267860 |
| W3 | Model data for the city (Open-Meteo archive): see the table in "Observed weather" | https://archive-api.open-meteo.com/v1/archive?latitude=40.18&longitude=44.51&start_date=2026-11-28&end_date=2026-12-12&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum,snow_depth_max,weather_code&timezone=Asia/Yerevan |

Caution on S1 and S2. TASS captions both say "Republic Square", but S1 has the David of Sassoun statue and Soviet housing behind the tree. That statue stands on the station square (Sasuntsi Davit), not on Republic Square. S2 is from the same shoot, so treat it as a tree of the same type, not proof about the Republic Square tree. All Republic Square tree evidence below comes from S3, S4 and S7.

## Game captures

Saved to `/private/tmp/claude-501/s/215283272357/scratchpad/qa/q6/`:

- `game-preview-oval-tree.png`: the start preview (oval, tree, minibuses, fountains)
- `game-survey-district.png`: the `survey` district view
- `game-tree-from-south.png`: eye level, 65 m south of the tree
- `game-tree-up-close.png`: eye level, 27 m from the tree
- `game-government-house-tower.png`: Government House and clock tower across the ring road
- `game-road-government-house.png`: ring road and paving toward the tower
- `game-arcades-west-oval-paving.png`: the arcaded block west of the oval over the oval paving
- `game-oval-paving-tree-base.png`: oval paving and the fence at the tree's foot

How they were made: the dev server was reloading every few seconds, because other edits were in progress. For two minutes a null-geometry mesh (an empty dart `InstancedMesh`) crashed `render()`. To get the frames, I hid that mesh in the page and drew the six eye-level views with `renderer.render(scene, camera)` from a cloned camera at 1100x800, with the dinosaur hidden. Those six views therefore skip the post pass (grade, bloom). The preview and survey captures are the game's own frames. No source file was touched.

## Observed weather versus artistic snow

| Date (2026) | Max / min °C | Precip. mm | Snowfall cm | Snow depth | Code |
| --- | --- | --- | --- | --- | --- |
| 4 Dec | 5.7 / 1.4 | 1.2 | 0 | 0 | 51 drizzle |
| 5 Dec | 4.7 / 0.5 | 0.3 | 0 | 0 | 51 |
| 6 Dec | 3.5 / 1.2 | 3.6 | 0.8 | 1 cm | 73 snow |
| 7 Dec | 8.3 / 1.5 | 7.9 | 1.1 | 0 | 73 |
| 8 Dec | 1.8 / -3.2 | 23.8 | 14.4 | 10 cm | 75 heavy snow |
| 9 Dec | -2.1 / -8.5 | 2.4 | 1.7 | 11 cm | 73 |
| 10 Dec | -1.0 / -7.8 | 0 | 0 | 8 cm | 3 overcast |
| 11 Dec | 0.1 / -7.7 | 0.3 | 0.2 | 5 cm | 71 |
| 12 Dec | 2.5 / -2.6 | 2.8 | 2.0 | 6 cm | 73 |

(W3. These are model values for a grid cell, not a station reading. The 8 Dec storm is confirmed by W1 and W2.)

- **4 Dec (S1, S2):** no snow on the ground. Cold, damp, light drizzle, +1 to +6 °C. S2 shows a clear sky with broken clouds at sunset. Paving would be damp or wet.
- **8 to 9 Dec:** real heavy snowfall, the main snow event of the month so far. The city ploughed and salted overnight (W1).
- **10 to 11 Dec:** dry and frosty (down to -8 °C), with snow lying and black ice on roads (W2).
- **12 Dec (S3, S4):** snow still lies on unswept surfaces: the low roof left of Government House reads white in S4 frame 7. Light snow was forecast for that night (W2). The square's floor is hidden by the crowd. Its roads were cleared and salted, so expect dark wet asphalt and slush, with white roofs, ledges, lawns and kerb banks.
- **Verdict:** the game's snow cover (`uSnow` 0.6 in `shading.js`: white roofs and lawns, dusted paving, wet asphalt) matches 9 to 12 Dec, not 4 Dec. The falling snow in `christmas.js` is artistic licence. It is plausible for the night of 11 to 12 Dec, but no photo shows it falling during the ceremony. Fixes are under D5.

## Differences, ranked by visual impact

### D1. Tree scale and silhouette (high)

- **Photos:** S3 and S4 frames 6 and 8 (12 Dec 2026), S2 (4 Dec 2026), S7 (Jan 2020), F1.
  - Very straight, narrow cone with a crisp outline and a small top star.
  - In S4 frame 6 the cone measures about 2.8 : 1 (height to base width). The camera is high, which shortens the height, so the real cone is at least that slender.
  - F1 gives 35 m of foliage on a 14.4 m base (2.43 : 1, or 2.57 : 1 with the 2 m top). The 2025 branch replacement (F2) may have slimmed it.
  - In S4 frame 8 and S7 the tip rises well above the cornices of the arcade blocks and the History Museum. F3 puts the Government House tower at about 30 m, so the real tree is about as tall as the tower, or taller.
- **Game:** `game-tree-from-south.png`, `game-tree-up-close.png`.
  - `HEIGHT = 30`, `RADIUS = 6.4` (12.8 m base): 2.34 : 1, squatter and about 5 to 7 m short.
  - The clock tower's belvedere slab is near 49 m (`city.js` tower: roof 26 m, dial +7, crown +15.5, belvedere about 7.4 m). The game's tree reaches about 0.6 of the tower; the real one is about 1.0 to 1.2 of it.
  - The outline is ragged from branch sprays. The real one is smooth.
- **Fix (`christmas.js`):**
  - Set `HEIGHT = 35` (foliage tip) and keep the star as an extra 2 m. Set `RADIUS = 6.6` to 7.2 (13.2 to 14.4 m base), which gives about 2.5 : 1. Check the result against S4 frame 6.
  - Keep the cone exponent near 1. Halve the outward jitter on the outer sprays so the outline stays crisp.
  - Scale `FENCE_R` to about `RADIUS + 2.2`. Update the tree blocker and footprint in `arena.js` (`createChristmas` call; the tree "blocks movement and shots like a building") to the new radius.
- **Fix (`city.js`):** bring the Government House tower down to match F3 and S8. In S8 the tower top is about 1.2 times the main cornice height. Reduce `crown = top + 15.5` to about `top + 6`, so the belvedere roof lands near 34 to 36 m. The real tower stands on a lower corner wing, so 30 m may be measured from there. Then the tree and the tower read at their real ratio.

### D2. Tree lights: density, pattern, colour (high)

- **Photos:** S4 frames 5, 6 and 8, S3 (12 Dec 2026).
  - Unlit (S4 frame 5), the light strings hang as horizontal swags at regular height steps, ring above ring. They do not run as a few helices.
  - Lit (frames 6 and 8), the cone is a dense, even field of tiny points, with no visible strands. The colour is champagne to warm white, with cool-white sparkle. Under the show's blue searchlights it reads silver-white.
  - Baubles cannot be picked out at night. S1 (4 Dec, the station tree) shows sparse red, blue and gold baubles. S7 (2020) shows sparse red ones.
- **Game:** `game-tree-up-close.png`.
  - 2645 glow cards on 6 helical strands, 8.5 turns, 0.42 m apart (`createBulbs`). In daylight they read as spiral threads.
  - The colour is `setRGB(1, 0.72..0.84, 0.36..0.54)`, which is amber, too orange.
  - 130 large baubles dominate by day (`createBaubles`).
- **Fix (`christmas.js`, `createBulbs`):**
  - Replace the 6 helices with horizontal swag rings: about every 1.1 m of height (about 30 rings), each sagging about 0.25 m between 12 to 16 virtual ribs.
  - Keep about 3000 to 3600 cards on desktop. Keep the prefix order, so phones draw about 2000.
  - For the "tiny dense" look without more cards, add a cheap emissive speckle to the needle atlas (`needleAtlas`): one channel of the alpha-tested texture, driven by the same `uTime` twinkle and only visible at night or at low sun. This costs no extra draw call.
  - Colour: about 75 % warm white `(1.0, 0.86, 0.66)` and 25 % cool white `(0.86, 0.92, 1.0)`. Keep the 12 % sparkle.
  - Cut the baubles to about 90, at 70 % of the current radius. Keep red, gold, silver and blue.

### D3. Landmark façades: storey count, arcade scale, stone colour (high)

- **Photos:** S8, S9, S10 (2019), S5, S6 (Dec 2023), S4 frames 7 to 9 (12 Dec 2026).
  - The square's blocks are 4 to 5 storeys of dressed tuff.
  - At ground level, giant arcades span two storeys (Marriott and Foreign Affairs: 5 to 6 bays; Government House: 3 central bays). An attic loggia or colonnade runs along the top.
  - Government House is rose-pink tuff with darker red rustication. The Marriott, Foreign Affairs and the History Museum are pale cream to ochre felsite.
- **Game:** `game-arcades-west-oval-paving.png`, `game-government-house-tower.png`.
  - The blocks are 6 to 7 storeys of uniform small windows, in one pink-brick tone.
  - The arches are one storey high and read as dark doorways.
  - The tower is centred on a curved front. The real tower sits on the corner nearest the fountains, which the code already intends.
- **Fix (`city.js`):**
  - For buildings flagged as square landmarks (the named "Government of RA", "National Gallery", and the Marriott and Foreign Affairs footprints), set the "arcade" strip to span the lower two storeys, with an arch height of about 8 to 9 m.
  - Limit their window rows to 4 above the arcade.
  - Give the Government House group the rose tuff tone. Give the others a cream tone (about `#d9c7a3`), both on the existing `tuff-albedo.webp`.
  - Check that the tower corner search in `if (source.tower)` (nearest to `(60, -10)`) lands on the fountain-side corner, not on the middle of the curve.

### D4. Night look: the photos are night, the game is day (high for this comparison)

- **Photos:** all 12 Dec frames, plus S5 and S6.
  - Permanent architectural lighting (also present in 2023, S5 and S6): warm continuous LED lines trace every arch and the cornice and roof bands, warm floodlight sits on the tuff, and the clock face is backlit blue-white.
  - Seasonal (2023 and 2026): cool blue-white icicle strings along the cornices, a warm-white light curtain on the tower and the end pavilions, and cool blue-white wraps on the street-tree trunks and the lamp posts.
  - Temporary, 12 Dec only, do not model as permanent: the projection-mapped cartoon on the façades, the small projected stars on the tower, the blue searchlight beams, the fireworks, the stage truss and scaffold, the crowd with phone "stars", and the Christmas market stalls with a lit arch at the north end.
- **Game:** daylight with a low sun (`atmosphere.js`). The façade lighting cannot be seen.
- **Fix:** if a dusk or night variant is in scope, add one emissive "light line" atlas strip in `city.js`: a thin warm line along the arch intrados and the cornice bands, sampled only where the "arcade" and "frieze" strips are. Add an emissive clock dial (`#cfe3ff`). It needs no new draw calls. Leave out all temporary show elements. If the game stays daytime, skip this.

### D5. Ground: wet, salted and cleared versus evenly dusted (medium)

- **Photos:** S5 and S6 (Dec 2023, a wet night): the oval and the ring road are dark, wet and mirror-like, with long reflections of the façade lights. The weather section shows that 12 Dec 2026 means cleared and salted roads with snow lying on roofs, ledges, lawns and kerb banks.
- **Game:** `game-road-government-house.png`, `game-oval-paving-tree-base.png`, `game-survey-district.png`.
  - Snow lies in broad patches across the oval paving.
  - The pedestrian area by the ring road is almost fully white.
  - The district view is uniformly snow-white on every roof and plot.
- **Fix (`shading.js`):**
  - In the snow mask, keep the walked oval and the roads mostly bare and wet. Lower the snow threshold for "road" and "oval" pixels so cover stays under about 15 %, in thin banks along kerbs and the oval's edge and around the tree fence.
  - Leave roofs, lawns and sills at the current cover.
  - Lower the wet-surface roughness to about 0.15 to 0.25 on asphalt and polished stone, so the low sun gives long streak reflections.
  - Keep `uSnow` 0.6 for the 9 to 12 Dec look. A "4 Dec" preset would be `uSnow` 0 with wet ground.
- **Fix (`christmas.js`):** cap the falling-snow density at the phone level on every tier (`SNOW` `[2500, 1500, 900]`). It is licence, so keep it light.

### D6. Street trees in winter (medium)

- **Photos:** S9 (summer) shows clipped round crowns. In S4 frame 5 (12 Dec 2026) the square's trees have mostly bare branch crowns, with a few leaves left. S5 (Dec 2023) shows the trees in front of Government House with cool-white wraps on trunk and branches. After the 8 Dec storm, the remaining leaves would be gone or brown.
- **Game:** full dark-green leafy crowns everywhere (`street-trees.js`, foliage cut-out with leaf-green fill), reading as evergreens in snow. See `game-arcades-west-oval-paving.png` and `game-survey-district.png`.
- **Fix (`street-trees.js`):**
  - Swap in a winter crown: the same crown cards with a bare-twig texture (brown-grey branches with transparent gaps).
  - Or keep the geometry and tint the leaves to dry brown, at 30 % alpha coverage, by raising `alphaTest` to drop most pixels.
  - Add a snow cap on the upper side through the existing `shading.js` hook.
  - Optional: cool-white emissive points on trees near the square, only in a night variant.

### D7. Fountains running in December (medium, verify)

- **Photos:** no dated December 2026 photo shows the fountain pool. Yerevan's singing fountains are a summer-season attraction. In S5 and S6 (Dec 2023) no jets show.
- **Game:** `game-preview-oval-tree.png` shows the singing-fountain jets running beside snow (`city.js`, "The singing fountains" grid of 96 jets).
- **Fix (`city.js`):** in the winter build, hide the jets mesh (one draw call saved). Make the basin water still and darker, or drained grey stone with a thin ice sheen. Check this against a December photo of the pool before changing.

### D8. Oval paving pattern (low to medium)

- **Photos:** S5 (Dec 2023) shows the oval as a large-format grid of grey stone slabs, with lighter frame lines and a central "rug" motif. S10 (2019) shows the paving by the museum: dark grey basalt with cream felsite bands forming large rectangular frames. The tones are grey and cream, with little red.
- **Game:** `game-oval-paving-tree-base.png`, `game-arcades-west-oval-paving.png`. The rug layout reads correctly from the air (survey). At eye level the dark cross bands are very wide and the red-brown frames are saturated.
- **Fix (`city.js`, the `plazaGeometry` paving texture):** reduce the saturation of the red-brown frame bands toward pinkish-grey tuff (`#9c8478`). Narrow the dark cross bands by about 40 %. Add the light cream band edging (`#d8d0bf`) seen in S10.

### D9. Tree base (low)

- **Photos:** in the 12 Dec frames the base is hidden by the crowd and the stage lights. S5 (Dec 2023) shows a lit white and blue lattice fence near the tree. The code comment cites 2024 and 2025 photos of red light panels with snowflakes. No 2026 daylight photo of the base was found.
- **Game:** `game-oval-paving-tree-base.png` shows 20 red snowflake panels, `FENCE_R` 8.6 m, 1.5 m high.
- **Fix:** keep the panels, since no 2026 evidence contradicts them. Re-check once a 2026 daylight photo exists. Only scale `FENCE_R` with D1.

### D10. Road markings (low)

- **Photos:** S6 (Dec 2023) shows wide white zebra crossings across the ring at the Marriott and Nalbandyan corner, white edge and lane lines, and polished stone setts on part of the roadway in front of the Marriott. S8 (2019) shows a single white lane line on the Government House side. After 8 Dec, the markings would sit under slush in many places.
- **Game:** `game-road-government-house.png`, `game-oval-paving-tree-base.png`. Dashed white lane lines and parking-bay ticks show, and the markings are crisp and fully visible in snow. No zebra crossings appear in the captured views of the ring.
- **Fix (`street-furniture.js`):**
  - Check that `zebraSites` places crossings at the ring's four main corners: Marriott and Nalbandyan, Government House and Nalbandyan, Amiryan, and Abovyan.
  - Let the snow mask in `shading.js` fade the marking material near kerbs, about 50 % of the way into the lane, so lines read worn and slushy rather than freshly painted.

### D11. Cars (low)

- **Photos:** S5 and S6 (Dec 2023) show mid-size sedans and SUVs, mostly white, silver and black, parked in a line along the Government House façade and around the ring. The 12 Dec frames show the ring closed to traffic for the event.
- **Game:** `game-tree-from-south.png`, `game-oval-paving-tree-base.png`. The car mix and colours match. The models are boxy, with no snow on roofs or bonnets.
- **Fix (`parked-cars.js`):** apply the `shading.js` up-facing snow to the shared car material (a 3 to 5 cm cap on roofs and bonnets, wet on glass) for the 9 to 12 Dec look. No change to the mix.

## Adapting the winter scene (QA request, 12 Dec gallery)

The steps below are in order of value per cost:

1. **Tree** (`christmas.js`): 35 m of foliage plus a 2 m star, radius 6.6 to 7.2 (D1). Swag rings of warm-white and cool-white lights, about 3000 to 3600 cards on desktop and 2000 on phones, plus emissive needle speckle (D2). Fewer, smaller baubles.
2. **Tower** (`city.js`): lower the belvedere to about 34 to 36 m, so the tree tip meets or passes it, as in the photos (D1).
3. **Façades** (`city.js`): two-storey arcades and 4 to 5 storeys on the square's landmarks, rose tuff for Government House, cream for the rest (D3).
4. **Ground** (`shading.js`): bare, wet, salted roads and oval, with snow kept to roofs, ledges, lawns, kerb banks and car roofs (D5, D11). Lower roughness on wet stone.
5. **Trees** (`street-trees.js`): bare or brown winter crowns (D6).
6. **Fountains** (`city.js`): jets off, still or iced basin (D7, after checking).
7. **Optional dusk or night** (`atmosphere.js`, `city.js`): warm arch and cornice light lines, a blue-white clock face, cool icicle lines on cornices, cool wraps on lamp posts and street trees. Temporary show effects (projection mapping, projected stars, searchlights, fireworks, stage truss, market stalls) stay out.

Budget note: steps 1 to 6 add no draw calls. Step 6 removes one. The swag lights reuse the bulb `InstancedMesh`, the speckle lives in the needle atlas, and the light lines would live in the existing façade atlas. Measure draw calls and indices with the `REVIEW.md` snippet after each step.
