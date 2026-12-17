// LONDON29 WORLD: the London map's own streets and open spaces, its rainy
// December dusk and the hero footprints the game collides with.
//
// Coordinates follow the Request 23 contract: x east, z south, metres
// compressed, land at y 0, Thames x 60..150. The blocks between the heroes
// come from OpenStreetMap through tools/london_map.py (london-map.json) and
// are built by city.js like Yerevan's, so they crack and fall. This file
// adds what OSM does not draw as buildings: St James's Park and its lake,
// Horse Guards Parade, Parliament Square, the Cenotaph, telephone kiosks,
// the far skyline ring, the rain and the dusk sky. Sources and dates are in
// review/london-WORLD.md.
import * as T from "three";
import { pageMap } from "./site-url.js"; // LANG-URL: ?map=, London by default
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { prepare } from "./footprint.js";
import londonData from "./london-map.json";
import { buildFestive, nearFestive } from "./london-festive.js";

export const LONDON = pageMap() === "london";

// Hero footprints (the builders draw them; these only collide). Boxes in
// game metres [x0, x1, z0, z1, height]; the Victoria Memorial is a disc.
// From the contract: palace east front x -300 facing +x, width 115 about
// z -65; Parliament x -45..54 z 69..218; County Hall x 177..255 z -84..28;
// the Abbey west of Parliament (WEST lane); the Southbank Centre halls
// north of County Hall (BANK lane; the market chalets stay walkable).
export const HERO_BOXES = {
  palace: [-372, -300, -122.5, -7.5, 26],
  // DC32 PARKS: west edge on New Palace Yard; london-west.js footprints
  // cover the Hall annexe and the Jewel Tower, so St Margaret Street and
  // Parliament Square's east side are open ground again.
  parliament: [-15, 54, 69, 218, 30],
  abbey: [-122, -62, 118, 196, 32],
  "county-hall": [177, 255, -84, 28, 30],
  "festival-hall": [192, 246, -238, -176, 24],
};
export const MEMORIAL = { x: -251, z: -65, r: 9, h: 25 };

// DC42 BANK: the Royal Festival Hall breaks in three landings. Its single
// collision outline is made here with the other hero boxes, so it blocks
// from the first frame; kioskId "london-hall" is how the game finds it.
// The game calls setLandmarkHits(0..3) and setSmashed(bool) (a retry sends
// 0 and false). london-bank.js draws the hall in a lazily loaded module and
// attaches its stage view when it lands (attachFestivalHall), receiving the
// stage so far, so a hit taken before it loads is not lost. `top` follows
// the stage for the camera's landmark tests (the stage box at intact, the
// stumps after hit 2, below their 4 m floor as rubble); collision height
// `h` stays, since the game drops the outline itself once smashed.
export const HALL_ID = "london-hall";
// R26 HALL: County Hall breaks the same way (kioskId "london-county-hall"),
// on the same footprint the hero box always gave it, so there is still one
// outline there and nothing else to stomp twice. Its top steps down with the
// roofs and turret (stage 2) and to the rubble (3).
export const COUNTY_ID = "london-county-hall";
// The river's mirror image of County Hall's front (london-river.js): x is
// its top in metres, y how much of its lit glazing still glows.
const COUNTY_MIRROR_AT = [
  [22, 1],
  [22, 0.55],
  [15, 0.15],
  [3, 0],
];
export const COUNTY_MIRROR = { value: new T.Vector2(...COUNTY_MIRROR_AT[0]) };
function stagedLandmark(key, id, name, tops, onStage) {
  const lm = { hits: 0, smashed: false, view: null, foot: null };
  const stage = () => (lm.smashed ? 3 : lm.hits);
  const show = () => {
    const s = stage();
    if (lm.foot) lm.foot.top = tops[s];
    onStage?.(s);
    try {
      lm.view?.(s);
    } catch (error) {
      console.warn(name, error);
    }
  };
  return {
    stage,
    footprint() {
      const [x0, x1, z0, z1, h] = HERO_BOXES[key];
      lm.foot = prepare([x0, z0, x1, z0, x1, z1, x0, z1], {
        h,
        top: tops[stage()],
        name,
        kioskId: id,
        // a landmark a stomp breaks (for the minimap and the HUD)
        smashable: true,
        setLandmarkHits(n) {
          const v = Number(n);
          const hits = Number.isFinite(v) ? Math.min(3, Math.max(0, Math.floor(v))) : 0;
          if (hits === lm.hits) return;
          lm.hits = hits;
          show();
        },
        setSmashed(on) {
          if (!!on === lm.smashed) return;
          lm.smashed = !!on;
          show();
        },
      });
      return lm.foot;
    },
    attach(view) {
      lm.view = typeof view === "function" ? view : null;
      show();
    },
  };
}
const hall = stagedLandmark("festival-hall", HALL_ID, "Royal Festival Hall", [27, 27, 22, 3.5]);
const county = stagedLandmark("county-hall", COUNTY_ID, "County Hall", [30, 30, 22, 4], (s) =>
  COUNTY_MIRROR.value.set(...COUNTY_MIRROR_AT[s]),
);
/** london-bank.js: the hall's stage view, view(stage 0..3); called at once
 * with the current stage, then on every change. */
export function attachFestivalHall(view) {
  hall.attach(view);
}
/** london-bank.js: County Hall's stage view, as attachFestivalHall. */
export function attachCountyHall(view) {
  county.attach(view);
}
/** Current County Hall stage, 0 standing .. 3 rubble (tests, other lanes). */
export const countyHallStage = () => county.stage();

// DC32 PARKS: OpenStreetMap ways and nodes (ODbL, API 0.6 map calls of
// 2026-12-14), warped by tools/london_map.py's spline, then fitted to the
// compressed plan (review/dc32-PARKS.md gives every transform). [x, z] game m.
const PD = {
  lake: [[-170.1,-33.3],[-136.8,-37.5],[-130.8,-39.4],[-126.3,-41.9],[-123.9,-41.8],[-121.2,-44.0],[-120.0,-44.0],[-117.1,-46.9],[-115.2,-47.2],[-114.0,-48.7],[-111.9,-48.2],[-108.8,-49.7],[-105.0,-50.1],[-98.9,-48.6],[-97.0,-49.4],[-96.4,-47.3],[-94.3,-45.8],[-93.3,-41.3],[-93.5,-35.9],[-94.9,-26.8],[-96.9,-25.9],[-99.5,-22.7],[-97.9,-19.1],[-100.8,-14.6],[-107.3,-10.4],[-116.6,-8.5],[-125.0,-10.8],[-129.2,-14.6],[-131.8,-14.8],[-134.1,-13.7],[-136.8,-11.0],[-140.4,-10.4],[-145.1,-11.7],[-161.9,-19.5],[-175.7,-21.0],[-184.5,-23.0],[-206.4,-23.2],[-207.5,-22.6],[-208.3,-20.6],[-210.0,-20.0],[-211.6,-20.6],[-215.9,-24.6],[-218.4,-25.3],[-224.9,-20.6],[-225.7,-21.1],[-227.2,-27.0],[-226.1,-30.7],[-219.8,-39.9],[-218.2,-41.4],[-215.8,-41.6],[-215.5,-42.3],[-213.2,-41.5],[-212.7,-40.5],[-203.0,-36.8],[-181.0,-33.2],[-174.2,-32.7]],
  duck: [[-100.5,-39.8],[-102.4,-40.8],[-104.5,-40.8],[-107.5,-38.5],[-111.7,-39.3],[-124.2,-35.0],[-132.0,-23.5],[-131.1,-21.1],[-128.1,-22.5],[-119.4,-23.6],[-110.3,-20.9],[-108.4,-21.0],[-106.2,-22.3],[-104.9,-25.0],[-100.4,-22.8],[-97.9,-26.6],[-99.4,-27.7],[-99.4,-36.9]],
  westIsland: [[-212.5,-26.6],[-211.5,-27.5],[-210.7,-30.1],[-210.6,-33.6],[-212.5,-35.3],[-214.4,-35.9],[-219.3,-36.3],[-221.2,-35.1],[-222.7,-31.9],[-223.1,-29.8],[-222.7,-28.1],[-215.4,-28.1]],
  blueBridge: [[-179.0,-33.0],[-177.0,-20.6]],
  parkPaths: [[[-226.8,-1.1],[-225.9,-7.6],[-211.5,-16.3],[-194.6,-20.0],[-176.9,-19.4]],[[-111.3,-60.4],[-109.5,-58.3],[-94.3,-49.2],[-90.5,-44.3]],[[-114.4,6.3],[-121.7,13.2]],[[-118.5,-4.1],[-120.3,2.2],[-139.9,13.4]],[[-179.0,-33.0],[-177.0,-20.6]],[[-214.5,-43.0],[-214.9,-57.7]],[[-92.9,-75.6],[-93.9,-79.4],[-95.2,-80.4],[-102.7,-103.4],[-103.9,-107.0]],[[-98.9,-7.1],[-114.4,6.3]],[[-90.2,-36.6],[-98.9,-7.1]],[[-119.3,-56.3],[-122.6,-59.5],[-128.0,-62.0],[-142.3,-62.2],[-164.8,-63.9],[-184.4,-66.8],[-186.2,-66.6],[-187.1,-65.3]],[[-98.9,-7.1],[-119.9,-4.1],[-127.2,-8.2],[-139.6,-9.3],[-176.9,-19.4]],[[-111.3,-60.4],[-115.1,-59.7],[-118.0,-57.7],[-123.5,-48.5],[-128.4,-42.7],[-133.3,-39.7],[-138.4,-38.0],[-145.9,-37.9],[-165.2,-43.9],[-167.8,-42.3],[-171.0,-38.7],[-179.5,-36.0],[-184.0,-36.4],[-197.6,-39.5],[-207.9,-40.5],[-216.5,-43.3],[-218.5,-42.1],[-225.0,-35.3],[-227.5,-29.9],[-228.2,-14.6],[-227.3,-10.2],[-225.9,-7.6]],[[-176.9,-19.4],[-176.0,-7.4],[-168.3,13.7]],[[-201.8,-40.0],[-201.1,-54.4]],[[-191.1,-37.8],[-195.2,-46.3],[-204.5,-60.0]],[[-164.5,-43.9],[-155.7,-52.0],[-143.5,-67.8],[-141.3,-69.3],[-121.6,-103.4]],[[-111.3,-60.4],[-100.0,-60.3],[-96.2,-61.3],[-91.3,-64.2]],[[-217.5,-59.3],[-217.4,-52.3],[-219.1,-46.7],[-224.0,-40.6],[-228.7,-37.7],[-233.0,-35.0]],[[-149.1,-63.2],[-147.3,-63.4],[-143.7,-68.2],[-141.5,-69.8],[-141.4,-68.6],[-143.0,-67.4],[-145.5,-63.7],[-145.3,-63.1],[-128.4,-62.6],[-124.2,-61.1],[-120.3,-58.5],[-121.7,-57.8],[-126.5,-59.1],[-126.8,-60.8],[-128.3,-61.5],[-147.0,-61.9],[-154.8,-52.0],[-162.1,-44.8],[-161.8,-43.6],[-146.0,-38.6],[-141.3,-38.4],[-137.1,-39.3],[-136.7,-38.6]],[[-145.3,-36.9],[-165.5,-42.7],[-170.7,-38.0],[-178.5,-35.3],[-178.5,-33.0]],[[-179.3,-33.1],[-180.7,-35.3],[-197.5,-38.8],[-207.9,-39.9],[-215.5,-42.3],[-217.6,-42.0],[-224.7,-34.8],[-227.0,-29.8],[-227.7,-14.9],[-226.9,-10.7],[-225.7,-8.6],[-225.9,-7.6],[-226.6,-7.6],[-227.7,-9.8],[-228.6,-14.4],[-228.6,-26.2],[-227.9,-30.0],[-225.9,-34.5],[-223.9,-37.1],[-218.3,-43.3],[-215.0,-44.4],[-214.6,-48.2],[-215.1,-48.9],[-214.5,-50.0],[-215.1,-57.7],[-214.6,-57.8],[-214.0,-44.4],[-212.9,-43.1],[-207.9,-41.2],[-202.9,-40.7],[-202.0,-43.6],[-201.0,-40.6],[-192.7,-38.9],[-192.2,-39.9],[-195.2,-46.6],[-190.4,-38.6],[-180.7,-36.7],[-184.1,-53.5],[-186.3,-54.0],[-186.6,-54.9],[-184.3,-54.4],[-185.7,-57.2],[-185.1,-57.4],[-188.8,-66.6],[-186.6,-67.1],[-186.9,-67.6],[-171.8,-65.4],[-171.4,-64.3],[-185.4,-66.2],[-186.0,-65.1],[-179.5,-38.3],[-178.7,-37.1],[-173.3,-38.3],[-172.4,-38.8],[-172.9,-40.0],[-171.9,-40.5],[-171.4,-39.3],[-168.3,-42.9],[-157.7,-50.6],[-148.7,-61.5],[-149.1,-63.2]],[[-187.1,-65.3],[-184.6,-58.0],[-179.5,-36.0]],[[-204.8,-60.0],[-204.8,-60.0]],[[-90.9,-54.9],[-91.8,-62.5],[-95.8,-60.3],[-99.8,-59.3],[-109.4,-59.4],[-110.0,-61.6],[-98.4,-61.6],[-92.0,-65.1],[-93.8,-77.1],[-92.8,-78.4],[-90.9,-77.9]],[[-90.6,-75.7],[-92.5,-74.6],[-91.2,-65.6]],[[-90.3,-63.6],[-90.0,-55.1]],[[-90.3,-34.7],[-91.6,-28.7],[-92.9,-26.7],[-90.1,-39.7],[-91.3,-44.7],[-95.4,-49.6],[-110.7,-58.6],[-109.6,-59.0],[-96.8,-51.4],[-92.9,-48.5],[-90.1,-44.6],[-90.9,-54.9]],[[-149.0,-62.1],[-149.0,-62.1]],[[-114.6,-72.4],[-116.2,-102.8]],[[-115.4,-102.8],[-113.1,-68.4],[-113.5,-61.9],[-113.1,-61.4],[-110.0,-61.6],[-109.4,-59.4],[-110.7,-58.6],[-113.8,-58.9],[-118.2,-55.7],[-121.2,-50.5],[-126.1,-44.2],[-126.3,-41.9]],[[-136.7,-38.6],[-137.1,-39.3],[-136.0,-40.4],[-134.6,-45.2],[-128.8,-48.5],[-128.7,-47.5],[-132.9,-45.6],[-134.3,-43.9],[-134.7,-41.7],[-134.1,-40.6],[-128.5,-44.2],[-123.3,-50.1],[-121.9,-54.0],[-121.7,-57.8],[-120.3,-58.5],[-119.3,-58.2],[-114.8,-61.6],[-114.6,-72.4]],[[-134.5,-39.3],[-135.1,-40.7],[-134.7,-44.2],[-133.0,-46.1],[-128.8,-48.0]],[[-113.9,17.0],[-114.1,12.4],[-114.4,6.3],[-115.9,0.7],[-118.5,-4.1]],[[-115.9,-103.8],[-113.7,-68.0],[-114.0,-60.1]],[[-204.5,-60.0],[-207.2,-67.6],[-221.2,-107.0]],[[-93.8,-77.1],[-93.8,-77.1]],[[-90.1,-50.1],[-91.3,-64.2]],[[-91.3,-64.2],[-92.9,-75.6]],[[-118.3,-4.6],[-118.3,-4.6]],[[-118.4,-2.9],[-118.4,-2.9]],[[-118.3,-4.6],[-118.3,-4.6]],[[-118.4,-2.9],[-118.5,-4.1],[-119.1,-3.6],[-120.7,2.0],[-141.7,13.5]],[[-139.9,13.9],[-120.0,2.9],[-118.4,-2.9]],[[-177.2,-19.8],[-177.2,-19.8]],[[-227.1,-1.5],[-227.1,-1.5]],[[-229.9,-2.5],[-225.9,-7.6],[-226.6,-7.6],[-229.4,-4.4]],[[-177.2,-19.0],[-176.9,-19.4],[-176.3,-18.7],[-175.5,-7.5],[-167.6,12.9]],[[-168.7,13.9],[-176.4,-7.3],[-177.2,-19.0]],[[-99.9,-6.6],[-99.9,-6.6]],[[-115.0,6.3],[-114.4,6.3],[-114.8,7.5],[-120.9,13.3]],[[-121.9,12.6],[-115.0,6.3]],[[-93.3,-26.5],[-93.3,-26.5]],[[-178.7,17.0],[-186.7,13.9],[-226.5,-1.5],[-226.9,-0.4],[-193.6,13.3],[-184.6,17.0]],[[-229.7,-1.2],[-229.7,0.0],[-229.1,-1.1],[-226.9,-0.4],[-226.8,-1.1],[-229.9,-2.5]],[[-141.4,-68.6],[-141.5,-69.8],[-132.2,-87.0],[-121.9,-104.3]],[[-120.2,-104.7],[-141.4,-68.6]]],
  sqGrass: [[[-46.0,62.0],[-47.2,65.4],[-34.2,68.8],[-33.0,65.4]],[[-49.3,70.2],[-57.9,92.9],[-39.6,97.7],[-38.4,97.9],[-36.6,96.7],[-29.6,74.9]],[[-59.6,57.6],[-67.2,76.9],[-70.2,76.6],[-65.1,58.7],[-62.1,51.1],[-60.0,52.3],[-61.8,56.7]]],
  sqPaths: [[[-37.0,98.3],[-36.7,99.0]],[[-36.7,99.0],[-34.0,103.3]],[[-52.5,55.3],[-51.4,60.2]],[[-49.9,66.8],[-51.3,61.0]],[[-60.3,93.1],[-51.0,69.6]],[[-27.9,71.7],[-49.9,66.8]],[[-28.8,75.5],[-28.2,75.6]],[[-28.8,69.2],[-27.9,71.7],[-28.8,75.5],[-35.5,96.5],[-36.0,97.6],[-37.0,98.3],[-39.0,98.7],[-62.5,92.2]],[[-54.7,60.7],[-54.2,61.8]],[[-54.2,61.8],[-54.0,62.3]],[[-53.7,63.3],[-53.9,62.6]],[[-51.2,61.7],[-53.7,63.3],[-62.5,87.0],[-62.3,88.8],[-61.7,89.3]],[[-50.5,68.2],[-49.9,66.8]],[[-50.2,61.0],[-46.8,62.2]],[[-51.4,60.2],[-51.4,60.7]],[[-46.8,62.2],[-48.5,67.2]],[[-51.4,60.5],[-50.2,61.0]],[[-60.6,90.3],[-59.5,91.1]]],
  sqStatues: [[-32.2,69.8,"Winston Churchill"],[-43.8,67.0,"Jan Smuts"],[-55.2,68.9,"Earl of Derby"],[-60.0,88.7,"Nelson Mandela"],[-38.2,68.5,"David Lloyd George"],[-57.7,76.8,"Earl of Beaconsfield"],[-60.1,84.8,"Sir Robert Peel"],[-47.9,64.1,"Lord Palmerston"],[-60.5,55.5,"George Canning"],[-54.8,75.8,"Millicent Fawcett"],[-58.8,80.7,"Mahatma Gandhi"]],
  whGrass: [[[27.6,-112.8],[30.9,-111.7],[30.9,-112.3],[27.6,-115.3]],[[30.9,-111.7],[34.1,-109.3],[33.9,-96.9],[32.8,-95.8],[32.0,-93.2],[31.4,-83.0],[30.6,-83.2]],[[31.4,-82.2],[30.5,-82.4],[30.4,-61.3],[31.2,-61.0]],[[31.2,-60.2],[30.3,-60.4],[30.1,-44.0],[29.9,-35.7],[30.8,-35.8]],[[35.7,-35.9],[36.6,-86.7],[35.6,-93.0],[35.0,-94.1],[34.4,-92.3],[33.8,-94.7],[33.4,-94.4],[32.5,-92.2],[32.1,-88.8],[31.5,-35.8]],[[35.2,-108.3],[35.1,-96.2],[36.4,-92.8],[37.0,-88.3],[36.3,-35.9],[37.4,-35.9],[38.3,-105.8]],[[31.7,-130.0],[30.9,-135.9],[31.2,-140.4],[32.1,-142.9],[32.6,-143.0],[33.1,-142.3],[34.0,-137.0],[33.9,-132.7],[32.8,-129.1],[32.3,-129.1]],[[33.0,-172.5],[32.3,-176.5],[32.3,-181.7],[33.4,-186.7],[33.9,-186.8],[34.4,-185.9],[35.1,-182.4],[35.1,-175.4],[34.0,-171.5]],[[36.8,-214.2],[35.4,-185.0],[34.2,-189.4],[33.4,-189.6],[32.7,-188.9],[34.1,-218.4],[35.3,-213.5],[36.1,-213.0]],[[34.8,-170.0],[34.0,-142.2],[32.7,-145.7],[31.9,-145.6],[31.2,-144.6],[32.0,-172.6],[33.3,-168.6],[34.1,-168.5]]],
  whPaths: [[[31.3,-35.7],[37.8,-35.1],[37.8,-34.1]],[[35.4,-180.3],[37.3,-218.3]],[[32.1,-183.5],[34.2,-226.3]],[[35.5,-178.0],[36.6,-176.8]],[[34.5,-104.8],[34.6,-112.0]],[[36.0,-35.0],[36.8,-87.8],[36.0,-93.2],[34.8,-95.4],[34.0,-95.7],[33.1,-95.1],[32.5,-93.8],[31.9,-89.7],[31.3,-35.7]],[[32.1,-127.8],[32.1,-127.8]],[[32.4,-185.3],[32.4,-185.3]],[[36.6,-176.8],[36.9,-176.5]],[[31.4,-123.4],[31.6,-128.7]],[[38.8,-105.5],[37.8,-35.1]],[[39.0,-105.3],[38.8,-105.5]],[[30.4,-60.8],[31.6,-60.5]],[[30.6,-82.8],[31.8,-82.5]],[[34.5,-104.8],[34.5,-104.8]],[[34.4,-95.6],[34.5,-100.9]],[[34.4,-136.1],[35.2,-174.1]],[[30.8,-140.3],[32.0,-179.3]],[[36.2,-49.3],[38.0,-48.7]],[[36.8,-84.3],[38.4,-83.5]]],
  whStatues: [[34.0,-77.8,"Fleet Air Arm Memorial"],[34.5,-102.9,"Charles George Gordon"],[35.3,-39.9,"Chindit Memorial"],[35.6,-152.7,"Samuel Plimsoll"],[32.3,-45.9,"Iraq & Afghanistan Memorial"],[34.8,-59.9,"Korean War Memorial"]],
  whTrees: [[33.0,-35.5],[38.0,-40.4],[38.4,-53.8],[38.2,-64.7],[35.5,-64.2],[33.0,-67.8],[36.0,-69.2],[38.0,-77.7],[39.3,-88.0],[38.1,-89.1],[38.2,-100.7],[36.1,-100.4],[39.5,-103.1],[35.8,-124.7],[35.8,-137.1],[31.6,-137.5],[39.0,-139.2],[35.9,-144.1],[31.6,-146.5],[39.7,-151.8],[36.4,-160.2],[39.9,-164.1],[36.8,-171.2],[37.1,-179.6],[37.2,-189.4],[33.2,-190.2],[36.7,-196.6],[33.6,-202.7],[33.5,-38.4],[30.9,-142.7],[30.6,-128.5],[33.3,-196.5],[38.5,-204.3],[37.9,-193.6],[38.1,-36.3],[38.6,-67.5],[38.5,-51.6],[38.9,-79.1],[37.1,-95.5],[36.0,-110.7],[38.3,-107.6],[39.4,-108.8],[33.7,-112.6],[37.5,-124.4],[36.1,-183.4],[35.3,-156.1],[34.8,-130.8],[29.8,-124.0],[38.7,-44.5],[33.2,-124.4]],
  jbBase: [[187.6,-90.5],[184.4,-89.2],[183.3,-121.5],[183.6,-158.4],[186.4,-170.6],[187.4,-171.1],[215.6,-160.6],[213.7,-128.9],[213.3,-102.9]],
  jbGrass: [[[187.6,-131.6],[187.8,-131.9],[188.2,-129.8],[187.9,-129.5],[189.3,-120.8],[189.2,-111.3],[189.5,-107.8],[190.6,-105.3],[192.1,-105.1],[193.5,-106.5],[194.7,-108.9],[197.4,-119.9],[199.2,-124.7],[206.5,-138.4],[207.8,-144.2],[208.0,-147.6],[207.3,-151.3],[206.5,-152.7],[205.4,-153.4],[203.6,-152.3],[200.0,-144.7],[197.9,-141.9],[198.0,-141.2],[197.0,-140.4],[196.8,-141.2],[195.6,-140.8],[194.3,-141.2],[190.2,-144.8],[188.9,-144.6],[187.9,-143.3],[187.3,-141.2]],[[187.4,-171.1],[215.6,-160.6],[214.2,-141.4],[212.3,-142.1],[211.0,-144.5],[210.6,-146.3],[210.9,-153.7],[210.2,-156.8],[208.7,-158.5],[207.3,-159.0],[205.8,-158.8],[204.2,-157.8],[202.1,-155.2],[200.3,-151.5],[198.9,-148.1],[197.8,-146.6],[195.9,-145.5],[193.9,-146.0],[194.0,-146.8],[193.1,-147.2],[193.1,-146.5],[192.2,-146.9],[189.9,-149.4],[186.7,-156.1],[185.7,-161.7],[186.0,-169.3],[186.7,-170.9]],[[183.4,-115.3],[185.0,-115.0],[186.5,-113.5],[187.7,-110.6],[188.7,-103.2],[190.1,-100.9],[191.7,-100.2],[192.6,-100.5],[193.1,-98.8],[195.3,-101.7],[194.6,-103.1],[196.7,-108.5],[197.7,-113.0],[198.6,-112.6],[196.5,-103.1],[197.0,-100.0],[198.5,-99.0],[200.6,-99.5],[202.3,-101.2],[203.2,-103.8],[203.7,-111.9],[203.2,-114.6],[201.5,-116.2],[199.3,-115.0],[198.0,-114.8],[198.6,-117.5],[199.6,-119.3],[200.6,-120.0],[201.7,-119.9],[203.4,-117.5],[204.5,-114.1],[206.1,-106.9],[205.9,-106.5],[206.7,-105.6],[206.9,-106.0],[207.9,-105.8],[209.4,-106.3],[212.1,-108.9],[213.3,-109.4],[213.3,-102.9],[184.4,-89.2]],[[214.0,-135.1],[209.4,-134.9],[207.1,-133.5],[205.2,-131.2],[203.7,-127.4],[203.3,-124.1],[203.6,-122.0],[205.2,-118.3],[206.2,-116.4],[205.9,-116.0],[206.9,-111.1],[208.2,-109.2],[210.1,-109.2],[213.3,-111.8]],[[183.6,-158.4],[185.0,-157.0],[186.0,-153.0],[185.6,-142.4],[186.1,-126.7],[185.2,-122.8],[184.6,-122.0],[183.3,-121.5]]],
  jbPaths: [[[200.9,-124.7],[204.3,-118.0],[206.4,-109.3],[207.3,-107.9],[208.6,-107.5],[209.4,-107.7],[213.3,-110.6],[216.4,-110.6]],[[209.4,-139.2],[217.6,-137.8]],[[192.4,-87.5],[195.1,-91.4],[213.3,-100.3],[214.0,-97.1]],[[187.8,-146.8],[185.0,-160.6],[183.4,-163.8],[181.3,-166.1]],[[187.7,-119.8],[181.1,-117.8]],[[213.8,-90.6],[214.0,-97.1]],[[212.3,-93.6],[213.9,-94.2]],[[214.0,-97.1],[215.0,-97.5]]],
  jbTrees: [[185.2,-131.8],[197.7,-160.9],[185.4,-126.4],[191.3,-164.9],[197.1,-151.6],[190.6,-161.8],[190.2,-119.4],[213.6,-143.7],[212.9,-147.3],[189.2,-127.3],[187.6,-163.2],[184.9,-152.7],[196.3,-148.0],[201.3,-154.4],[203.9,-139.2],[198.4,-149.9],[200.5,-153.1],[190.8,-142.0],[188.4,-139.4],[189.1,-133.3],[206.8,-144.0],[188.4,-158.1],[201.2,-156.5],[190.1,-155.0],[184.7,-141.0],[212.7,-98.2],[209.3,-96.7],[203.9,-93.9],[206.0,-95.0],[200.6,-91.9],[199.6,-91.2],[211.3,-100.5],[210.1,-100.1],[205.7,-97.8],[204.6,-97.3],[202.6,-96.1],[200.4,-94.8],[211.4,-103.5],[211.0,-112.5],[211.1,-116.4],[209.4,-117.6],[207.4,-121.0],[204.8,-122.7],[183.1,-112.5],[183.1,-122.8],[183.3,-133.5],[182.8,-170.7],[201.3,-165.9],[214.0,-163.7],[201.0,-133.1],[203.7,-134.9],[191.1,-125.7],[186.1,-104.3],[187.3,-101.2],[186.5,-97.6],[185.0,-96.4],[202.9,-93.3],[208.2,-96.2],[212.4,-101.0],[205.1,-102.3],[207.3,-103.0],[202.3,-99.1],[199.5,-97.8],[197.5,-97.1],[190.4,-95.6],[191.7,-95.3],[197.8,-111.3],[196.3,-105.9],[195.3,-114.0],[205.6,-127.1],[207.4,-129.9],[209.6,-132.1],[207.8,-116.5],[208.9,-111.6],[191.9,-154.2],[191.2,-149.6],[193.7,-150.6],[208.0,-125.6],[194.1,-95.7],[191.9,-98.6],[188.8,-92.8],[198.3,-93.4],[211.5,-97.7],[209.4,-103.7],[211.6,-105.8],[196.1,-102.1],[204.3,-107.1],[205.7,-120.3],[206.5,-116.5],[209.6,-114.0],[201.4,-161.7],[196.9,-169.2],[185.7,-101.1],[192.5,-94.8],[194.5,-98.9],[195.5,-100.2],[196.2,-97.4],[198.5,-97.5],[185.0,-146.5],[209.0,-99.6],[207.9,-99.0],[206.9,-98.4],[203.6,-96.7],[201.4,-95.4],[199.4,-94.1],[201.7,-92.5],[204.9,-94.5],[207.1,-95.6],[210.4,-97.3],[211.3,-131.8],[210.7,-128.5],[211.9,-124.6],[182.8,-97.4],[213.7,-157.1],[190.8,-111.8],[191.0,-109.9],[190.9,-108.6],[191.3,-107.0],[192.1,-106.3],[193.5,-108.4],[194.1,-109.6],[194.8,-111.9],[196.1,-111.4],[197.0,-112.1],[214.2,-114.1],[214.0,-134.9]],
};

// St James's Park lake: the OSM outline (way 374967809, relation 276130)
// with Duck Island at the east end and West Island at the west end, both
// wooded; the Blue Bridge crosses at the narrow waist.
const LAKE = PD.lake,
  ISLANDS = [PD.duck, PD.westIsland];
function inPolygon(pts, x, z) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i],
      [xj, zj] = pts[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
/** True on open water (inside the lake, off the islands). */
function onWater(x, z) {
  return inPolygon(LAKE, x, z) && !ISLANDS.some((p) => inPolygon(p, x, z));
}
/** True where a tree must not stand (the lake and its edge). */
export function blocksTree(x, z) {
  // DC33 FESTIVE: no street tree inside or against a chalet or the firs.
  if (nearFestive(x, z, 1.2)) return true;
  if (x < -235 || x > -84 || z < -60 || z > 0) return false;
  for (const [dx, dz] of [[0, 0], [2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]]) if (onWater(x + dx, z + dz)) return true;
  return false;
}

// Areas this file redraws from the references; OSM lawns, stray service
// ways and street trees inside them are replaced (tidyLondonMap).
const SQUARE_BOX = [-62, -26, 56, 104],
  WHITEHALL_BOX = [22, 56, -235, -28],
  JUBILEE_BOX = [181, 218, -174, -88],
  // The Queen's Walk is pedestrian from the bridge to the market: no
  // carriageway, markings, kerbs or street lamps on it.
  WALK_BOX = [150, 177, -236, 27],
  // OSM's own Jubilee lawns, before the fit into JUBILEE_BOX.
  JUBILEE_OSM_BOX = [160, 235, -180, -60];
const inBox = (b, x, z, pad = 0) => x >= b[0] - pad && x <= b[1] + pad && z >= b[2] - pad && z <= b[3] + pad;
function centroid(flat) {
  let x = 0,
    z = 0;
  const n = flat.length / 2;
  for (let i = 0; i < flat.length; i += 2) (x += flat[i]), (z += flat[i + 1]);
  return [x / n, z / n];
}
const TIDIED = new WeakSet();
/**
 * London only, before anything reads the map: drops duplicate and
 * replaced lawns, roads that run over the Queen's Walk, Jubilee Gardens or
 * a lawn, and the street trees inside the redrawn gardens, then adds the
 * gardens' own trees. Mutates the map object it is given; city.js and
 * street-furniture.js call it on theirs (idempotent per object).
 */
export function tidyLondonMap(data) {
  // Once per map object: the dev server can hand modules separate copies.
  if (TIDIED.has(data)) return data;
  TIDIED.add(data);
  const seen = new Set();
  data.green = data.green.filter((g) => {
    const [cx, cz] = centroid(g);
    const key = `${Math.round(cx)},${Math.round(cz)},${g.length}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return ![SQUARE_BOX, WHITEHALL_BOX, JUBILEE_BOX, JUBILEE_OSM_BOX].some((b) => inBox(b, cx, cz));
  });
  const lawns = [...PD.sqGrass, ...PD.jbGrass];
  data.roads = data.roads.filter((r) => {
    const p = r.p;
    let n = 0,
      hit = 0;
    for (let i = 0; i + 3 < p.length; i += 2)
      for (let t = 0; t <= 8; t++) {
        const x = p[i] + ((p[i + 2] - p[i]) * t) / 8,
          z = p[i + 1] + ((p[i + 3] - p[i + 1]) * t) / 8;
        n++;
        if (inBox(WALK_BOX, x, z) || inBox(JUBILEE_BOX, x, z) || lawns.some((l) => inPolygon(l, x, z))) hit++;
      }
    return hit < n * 0.5;
  });
  // Parliament Square's east (St Margaret Street) and south (Broad
  // Sanctuary) carriageways, which the map lost under the old Palace box
  // (OSM 'Parliament Square' ways, nudged off the lawn's walk). Drawn and
  // furnished only: the London traffic route is unchanged.
  data.roads.push(
    { w: 9, p: [-21.5, 60, -22.5, 72, -23.5, 86, -26, 96, -32, 103, -40, 106.5] },
    { w: 9, p: [-40, 106.5, -52, 105.5, -60, 104, -66, 102] },
  );
  const t = data.trees,
    keep = [];
  for (let i = 0; i < t.length; i += 2)
    if (!inBox(JUBILEE_BOX, t[i], t[i + 1], 2) && !inBox(WHITEHALL_BOX, t[i], t[i + 1])) keep.push(t[i], t[i + 1]);
  for (const [x, z] of [...PD.jbTrees, ...PD.whTrees]) keep.push(x, z);
  // Duck Island and West Island: a wooded belt (OSM natural=wood).
  for (const isl of ISLANDS)
    for (let x = -232; x < -86; x += 4.5)
      for (let z = -50; z < -8; z += 4.5) {
        const jx = x + 1.6 * Math.sin(z * 1.7),
          jz = z + 1.6 * Math.cos(x * 1.3);
        if ([[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]].every(([dx, dz]) => inPolygon(isl, jx + dx, jz + dz))) keep.push(jx, jz);
      }
  data.trees = keep;
  return data;
}

// Jubilee Gardens' grass is laid in low raised mounds (West 8's 2012
// scheme): the dinosaur's feet follow them through city.js groundAt.
const MOUNDS = PD.jbGrass.map((g) => {
  let x = 0,
    z = 0;
  for (const [px, pz] of g) (x += px), (z += pz);
  const n = g.length,
    cx = x / n,
    cz = z / n;
  let r = Infinity;
  for (let i = 0; i < n; i++) {
    const [ax, az] = g[i],
      [bx, bz] = g[(i + 1) % n];
    r = Math.min(r, segDist(cx, cz, ax, az, bx, bz));
  }
  return { cx, cz, r: Math.max(4, r * 1.6), g };
});
function segDist(x, z, ax, az, bx, bz) {
  const dx = bx - ax,
    dz = bz - az,
    l2 = dx * dx + dz * dz || 1,
    t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
  return Math.hypot(ax + dx * t - x, az + dz * t - z);
}
function edgeDist(g, x, z) {
  let d = Infinity;
  for (let i = 0; i < g.length; i++) {
    const [ax, az] = g[i],
      [bx, bz] = g[(i + 1) % g.length];
    d = Math.min(d, segDist(x, z, ax, az, bx, bz));
  }
  return d;
}
const LAWN_Y = 0.12; // raised lawns inside a granite kerb
/** London: no zebra stripes may land on the redrawn square's walk. */
export function nearSquare(x, z, pad = 7) {
  return inBox(SQUARE_BOX, x, z, pad);
}

/** Height of the Jubilee lawn mounds above the paving (0 elsewhere). */
export function parkHeight(x, z) {
  if (!inBox(JUBILEE_BOX, x, z)) return 0;
  for (const m of MOUNDS) {
    if (!inPolygon(m.g, x, z)) continue;
    const e = Math.min(1, Math.max(0, (edgeDist(m.g, x, z) - 0.8) / 4)),
      d = Math.hypot(x - m.cx, z - m.cz) / m.r;
    return LAWN_Y + 0.85 * e * e * (3 - 2 * e) * Math.exp(-d * d * 1.4);
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Rainy December dusk (references W1-W3: the 4 Dec Reuters fog on the
// bridge, the 2 Dec guard change under grey cloud, the rainy South Bank
// walk). An overcast sky lit from below by the city, no sun disc, no snow.
// ---------------------------------------------------------------------------
function duskSky() {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 512;
  const g = c.getContext("2d");
  // Equirectangular: row 0 is the zenith, row 256 the horizon.
  const sky = g.createLinearGradient(0, 0, 0, 512);
  sky.addColorStop(0, "#1c2232");
  sky.addColorStop(0.3, "#323a4c");
  sky.addColorStop(0.44, "#5a5f6c");
  sky.addColorStop(0.49, "#8a7a6c");
  sky.addColorStop(0.5, "#6c6460");
  sky.addColorStop(0.6, "#3a3836");
  sky.addColorStop(1, "#262524");
  g.fillStyle = sky;
  g.fillRect(0, 0, 1024, 512);
  // Last light low in the south-west (December sunset about 15:55, bearing
  // ~230 degrees), smeared by cloud; the city's sodium glow elsewhere.
  // Everything is drawn three times, a width apart, so the wrap seam of the
  // equirectangular map (u 0 = u 1) never cuts a glow or a cloud.
  const glow = (u, w, a, col) => {
    for (const off of [-1024, 0, 1024]) {
      const r = g.createRadialGradient(u * 1024 + off, 250, 4, u * 1024 + off, 250, w);
      r.addColorStop(0, `rgba(${col},${a})`);
      r.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = r;
      g.fillRect(0, 0, 1024, 512);
    }
  };
  glow(0.63, 300, 0.5, "214,150,108");
  glow(0.13, 220, 0.22, "190,140,110");
  glow(0.38, 260, 0.18, "176,150,140");
  // Rain cloud: soft low-contrast bands.
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 90; i++) {
    const y = 40 + rand() * 200,
      x = rand() * 1024,
      w = 80 + rand() * 260,
      h = 8 + rand() * 22;
    g.fillStyle = `rgba(${rand() < 0.5 ? "20,24,34" : "120,116,120"},${0.05 + rand() * 0.07})`;
    for (const off of [-1024, 0, 1024]) {
      g.beginPath();
      g.ellipse(x + off, y, w, h, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  const t = new T.CanvasTexture(c);
  t.mapping = T.EquirectangularReflectionMapping;
  t.colorSpace = T.SRGBColorSpace;
  return t;
}

/** Restyles the winter night (atmosphere.js) as London's rainy dusk. */
export function londonAtmosphere({ scene, renderer, sun, hemi, fill }) {
  const sky = duskSky();
  scene.background = sky;
  scene.environment = sky;
  scene.backgroundIntensity = 1;
  scene.environmentIntensity = 0.75;
  // Overcast: a soft cool key from the south-west, enough to model shapes.
  sun.color.setRGB(0.86, 0.84, 0.86, T.SRGBColorSpace);
  sun.intensity = 1.35;
  hemi.color.setRGB(0.55, 0.6, 0.72, T.SRGBColorSpace);
  hemi.groundColor.setRGB(0.42, 0.38, 0.34, T.SRGBColorSpace);
  hemi.intensity = 1.45;
  if (fill) fill.intensity = 0.7;
  scene.fog.color.setRGB(0.4, 0.42, 0.47, T.SRGBColorSpace);
  renderer.toneMappingExposure = 1.08;
  // Wet paving and asphalt: lower roughness picks up the sky and lamps.
  for (const name of ["city-streets", "city-ground"]) {
    const m = scene.getObjectByName(name)?.material;
    if (!m) continue;
    m.roughness = name === "city-streets" ? 0.55 : 0.82;
    m.envMapIntensity = name === "city-streets" ? 1.3 : 0.7;
    // Rain-dark flags and tarmac.
    if (name === "city-ground") m.color.setRGB(0.46, 0.46, 0.47);
    m.needsUpdate = true;
  }
  return sky;
}

// ---------------------------------------------------------------------------
// Geometry helpers: everything static merges into one mesh per material.
// ---------------------------------------------------------------------------
function flatShape(points, y, holes = []) {
  const shape = new T.Shape(points.map(([x, z]) => new T.Vector2(x, -z)));
  for (const hole of holes) shape.holes.push(new T.Path(hole.map(([x, z]) => new T.Vector2(x, -z))));
  const g = new T.ShapeGeometry(shape, 1);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}
function boxAt(list, x, y, z, w, h, d, ry = 0) {
  const g = new T.BoxGeometry(w, h, d);
  if (ry) g.rotateY(ry);
  g.translate(x, y + h / 2, z);
  list.push(g.toNonIndexed());
}
function cylAt(list, x, y, z, r0, r1, h, n = 10) {
  const g = new T.CylinderGeometry(r1, r0, h, n);
  g.translate(x, y + h / 2, z);
  list.push(g.toNonIndexed());
}
function strip(list, pts, w, y) {
  // A flat ribbon along a polyline (paths).
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[i + 1],
      L = Math.hypot(bx - ax, bz - az);
    const g = new T.PlaneGeometry(L + w * 0.5, w);
    g.rotateX(-Math.PI / 2);
    g.rotateY(-Math.atan2(bz - az, bx - ax));
    g.translate((ax + bx) / 2, y, (az + bz) / 2);
    list.push(g.toNonIndexed());
  }
}
function merged(list, material, name, { cast = false, receive = true, keepColor = false } = {}) {
  const parts = list.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(n.attributes)) if (k !== "position" && k !== "normal" && !(keepColor && k === "color")) n.deleteAttribute(k);
    if (keepColor && !n.attributes.color) {
      const c = new Float32Array(n.attributes.position.count * 3).fill(1);
      n.setAttribute("color", new T.BufferAttribute(c, 3));
    }
    // World-planar uvs (metres / 8) for the ground textures.
    const pos = n.attributes.position,
      uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = pos.getX(i) / 8;
      uv[i * 2 + 1] = pos.getZ(i) / 8;
    }
    n.setAttribute("uv", new T.BufferAttribute(uv, 2));
    return n;
  });
  const m = new T.Mesh(mergeGeometries(parts), material);
  m.name = name;
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}

// A K6 telephone kiosk (Giles Gilbert Scott, 1935): red cast iron, domed
// roof, crowned TELEPHONE fascia, glazing bars 3 x 6 per side.
function kiosk(red, dark, glass, x, z, ry) {
  const g = new T.Group();
  const add = (geo, m, px, py, pz) => {
    const mesh = new T.Mesh(geo, m);
    mesh.position.set(px, py, pz);
    mesh.castShadow = true;
    g.add(mesh);
  };
  add(new T.BoxGeometry(1.08, 0.12, 1.08), red, 0, 0.06, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(new T.BoxGeometry(0.12, 2.2, 0.12), red, sx * 0.46, 1.22, sz * 0.46);
  for (const [ry0, ox, oz] of [[0, 0, 0.47], [Math.PI / 2, 0.47, 0], [Math.PI, 0, -0.47], [-Math.PI / 2, -0.47, 0]]) {
    const pane = new T.Mesh(new T.PlaneGeometry(0.8, 1.86), glass);
    pane.position.set(ox, 1.25, oz);
    pane.rotation.y = ry0;
    g.add(pane);
    // Glazing bars: two uprights and five rails.
    for (let i = 1; i < 3; i++) {
      const bar = new T.Mesh(new T.BoxGeometry(0.03, 1.86, 0.04), red);
      bar.position.set(ox + Math.cos(ry0) * (i / 3 - 0.5) * 0.8, 1.25, oz - Math.sin(ry0) * (i / 3 - 0.5) * 0.8);
      bar.rotation.y = ry0;
      g.add(bar);
    }
    for (let i = 1; i < 6; i++) {
      const rail = new T.Mesh(new T.BoxGeometry(0.8, 0.03, 0.04), red);
      rail.position.set(ox, 0.32 + (i / 6) * 1.86, oz);
      rail.rotation.y = ry0;
      g.add(rail);
    }
    const fascia = new T.Mesh(new T.BoxGeometry(0.86, 0.2, 0.05), dark);
    fascia.position.set(ox * 1.04, 2.42, oz * 1.04);
    fascia.rotation.y = ry0;
    g.add(fascia);
  }
  add(new T.BoxGeometry(1.06, 0.3, 1.06), red, 0, 2.42, 0);
  const dome = new T.Mesh(new T.CylinderGeometry(0.01, 0.56, 0.32, 4, 1), red);
  dome.rotation.y = Math.PI / 4;
  dome.position.set(0, 2.73, 0);
  g.add(dome);
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  return g;
}

/**
 * Builds the London open spaces and props. Returns
 *   { footprints: prepared fixed outlines for collision,
 *     update(dt, camera): rain and the lake shimmer,
 *     blocksTree(x, z), clutter: objects to hide in District view }.
 */
export function buildLondon(scene, mobile) {
  const root = new T.Group();
  root.name = "london-city";
  scene.add(root);
  // Ground textures painted here (no photo assets). One 8 m repeat each;
  // the lawn shader also varies it at 90 m so the repeat does not show.
  const canvasTex = (size, draw) => {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    draw(c.getContext("2d"), size);
    const t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const spotty = (base, spots) =>
    canvasTex(256, (g) => {
      g.fillStyle = base;
      g.fillRect(0, 0, 256, 256);
      for (const [col, n, size] of spots)
        for (let i = 0; i < n; i++) {
          g.fillStyle = col;
          const x = rnd() * 256,
            y = rnd() * 256,
            r = size * (0.3 + rnd());
          for (const ox of [-256, 0, 256])
            for (const oy of [-256, 0, 256]) {
              g.beginPath();
              g.ellipse(x + ox, y + oy, r, r * (0.4 + rnd() * 0.6), rnd() * 3, 0, Math.PI * 2);
              g.fill();
            }
        }
    });
  // Winter turf: short blades in mixed greens, yellowed tips, clover and
  // worn muddy patches (St James's and Jubilee lawns in December).
  const grassTex = canvasTex(512, (g, S) => {
    g.fillStyle = "#47603a";
    g.fillRect(0, 0, S, S);
    const blot = (col, n, r0) => {
      for (let i = 0; i < n; i++) {
        g.fillStyle = col;
        const x = rnd() * S,
          y = rnd() * S,
          r = r0 * (0.4 + rnd());
        for (const ox of [-S, 0, S])
          for (const oy of [-S, 0, S]) {
            g.beginPath();
            g.ellipse(x + ox, y + oy, r, r * (0.5 + rnd() * 0.5), rnd() * 3, 0, Math.PI * 2);
            g.fill();
          }
      }
    };
    blot("rgba(92,110,58,0.35)", 60, 40);
    blot("rgba(52,72,40,0.35)", 80, 26);
    blot("rgba(104,92,64,0.22)", 14, 18);
    g.lineCap = "round";
    const cols = ["#3d5631", "#56703f", "#6a7f47", "#4b6638", "#7d8650", "#34492b"];
    for (let i = 0; i < 26000; i++) {
      const x = rnd() * S,
        y = rnd() * S,
        a = -Math.PI / 2 + (rnd() - 0.5) * 1.3,
        l = 2 + rnd() * 5;
      g.strokeStyle = cols[(rnd() * cols.length) | 0];
      g.globalAlpha = 0.35 + rnd() * 0.5;
      g.lineWidth = 0.6 + rnd() * 0.9;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.stroke();
    }
    g.globalAlpha = 1;
  });
  // Light grey-buff York stone flags in a running bond, a few renewed.
  const flagsTex = canvasTex(512, (g, S) => {
    g.fillStyle = "#6f6b63";
    g.fillRect(0, 0, S, S);
    const rows = 9;
    for (let r = 0; r < rows; r++) {
      const h = S / rows;
      let x = r % 2 ? -h * 0.6 : 0;
      while (x < S) {
        const w = h * (1 + ((rnd() * 3) | 0) * 0.5),
          v = 150 + rnd() * 40,
          tone = rnd() < 0.08 ? 0.85 : 1;
        g.fillStyle = `rgb(${v * tone + 8},${v * tone + 3},${v * tone - 8})`;
        g.fillRect(x + 1.5, r * h + 1.5, w - 3, h - 3);
        for (let k = 0; k < 30; k++) {
          g.fillStyle = `rgba(${rnd() < 0.5 ? "70,66,60" : "220,214,200"},0.12)`;
          g.fillRect(x + rnd() * w, r * h + rnd() * h, 2 + rnd() * 5, 1 + rnd() * 3);
        }
        x += w;
      }
    }
  });
  // DC32 PARKS: one lawn material for every lawn in London (the park, the
  // squares, the gardens and the OSM lawns city.js used to draw flat).
  const lawn = new T.MeshStandardMaterial({ roughness: 0.96, map: grassTex, vertexColors: true });
  lawn.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
      { vec3 m1 = texture2D(map, vMapUv * 0.091 + vec2(0.31, 0.17)).rgb;
        vec3 m2 = texture2D(map, vMapUv * 0.37 + vec2(0.63, 0.41)).rgb;
        float k = dot(m1, vec3(0.9)) + dot(m2, vec3(0.5));
        diffuseColor.rgb *= 0.62 + 0.55 * clamp(k, 0.0, 1.0); }`,
    );
  };
  lawn.customProgramCacheKey = () => "london-lawn-dc32";
  const gravel = new T.MeshStandardMaterial({
      roughness: 0.9,
      map: spotty("#b2a284", [["rgba(90,80,64,0.25)", 600, 1.5], ["rgba(220,210,190,0.3)", 500, 1.2], ["rgba(120,110,90,0.2)", 40, 14]]),
    }),
    // Royal Parks paths: buff bound gravel over tarmac, rain-darkened.
    path = new T.MeshStandardMaterial({
      roughness: 0.62,
      vertexColors: true,
      map: spotty("#a39886", [["rgba(60,56,50,0.3)", 700, 1.4], ["rgba(200,190,170,0.3)", 500, 1.2], ["rgba(80,74,66,0.25)", 30, 16]]),
    }),
    flags = new T.MeshStandardMaterial({ roughness: 0.55, map: flagsTex, vertexColors: true }),
    // Kerb and edging faces are wound either way round: both sides drawn.
    stoneV = new T.MeshStandardMaterial({ roughness: 0.8, vertexColors: true, side: T.DoubleSide }),
    iron = new T.MeshStandardMaterial({ color: 0x15171a, roughness: 0.45, metalness: 0.6 }),
    bronze = new T.MeshStandardMaterial({ color: 0x40402f, roughness: 0.42, metalness: 0.75 });

  // Vertex colour on a whole geometry (so one material can carry tints).
  const tint = (g, [r, gg, b]) => {
    const n = g.attributes.position.count,
      c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set([r, gg, b], i * 3);
    g.setAttribute("color", new T.BufferAttribute(c, 3));
    return g;
  };
  // A flat ribbon along a polyline with round joints, so branching paths
  // meet cleanly (one geometry per path).
  const ribbon = (list, pts, w, y, col) => {
    const pos = [];
    const h = w / 2;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i],
        [bx, bz] = pts[i + 1],
        L = Math.hypot(bx - ax, bz - az) || 1,
        nx = (-(bz - az) / L) * h,
        nz = ((bx - ax) / L) * h;
      pos.push(ax + nx, y, az + nz, bx - nx, y, bz - nz, bx + nx, y, bz + nz);
      pos.push(ax + nx, y, az + nz, ax - nx, y, az - nz, bx - nx, y, bz - nz);
    }
    for (const [x, z] of pts)
      for (let k = 0; k < 8; k++) {
        const a0 = (k / 8) * Math.PI * 2,
          a1 = ((k + 1) / 8) * Math.PI * 2;
        pos.push(x, y, z, x + Math.cos(a1) * h, y, z + Math.sin(a1) * h, x + Math.cos(a0) * h, y, z + Math.sin(a0) * h);
      }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    // Faces must point up whatever the path's direction.
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i += 3) {
      const ax = p.getX(i), az = p.getZ(i), bx = p.getX(i + 1), bz = p.getZ(i + 1), cx = p.getX(i + 2), cz = p.getZ(i + 2);
      if ((bx - ax) * (cz - az) - (bz - az) * (cx - ax) > 0) {
        p.setXYZ(i + 1, cx, y, cz);
        p.setXYZ(i + 2, bx, y, bz);
      }
    }
    g.computeVertexNormals();
    list.push(tint(g, col));
  };
  // Granite kerb round a lawn: a band straddling the outline, top and both
  // faces (no ends: rings are closed).
  const kerb = (list, ring, top, w = 0.24, col = [0.62, 0.61, 0.58]) => {
    const pos = [];
    const n = ring.length,
      h = w / 2;
    for (let i = 0; i < n; i++) {
      const [ax, az] = ring[i],
        [bx, bz] = ring[(i + 1) % n],
        L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      const nx = (-(bz - az) / L) * h,
        nz = ((bx - ax) / L) * h,
        e = (0.02 / L) * h * 20;
      const ex = (bx - ax) * e,
        ez = (bz - az) * e;
      const A = [ax - ex + nx, az - ez + nz],
        B = [bx + ex + nx, bz + ez + nz],
        C = [bx + ex - nx, bz + ez - nz],
        D = [ax - ex - nx, az - ez - nz];
      const q = (p0, p1, p2, p3) => pos.push(...p0, ...p1, ...p2, ...p0, ...p2, ...p3);
      q([A[0], top, A[1]], [B[0], top, B[1]], [C[0], top, C[1]], [D[0], top, D[1]]);
      q([A[0], 0, A[1]], [B[0], 0, B[1]], [B[0], top, B[1]], [A[0], top, A[1]]);
      q([C[0], 0, C[1]], [D[0], 0, D[1]], [D[0], top, D[1]], [C[0], top, C[1]]);
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    list.push(tint(g, col));
  };
  const lawnTone = (g, k = 1) => tint(g, [k, k, k]);
  const greens = [],
    paths = [],
    flagList = [],
    stones = [],
    irons = [],
    plinths = [],
    figures = [];

  // --- St James's Park -------------------------------------------------
  // Lawn from Horse Guards Road to the Memorial gardens, the lake cut out.
  greens.push(lawnTone(flatShape([[-235, -108], [-87, -108], [-87, 18], [-235, 18]], 0.05, [LAKE]), 0.95));
  // The islands: low wooded mounds, darker under the trees.
  for (const isl of ISLANDS) {
    greens.push(lawnTone(flatShape(isl, 0.32), 0.7));
    kerb(stones, isl, 0.3, 0.5, [0.3, 0.27, 0.22]);
  }
  // Paths (OSM footways and cycleways in the park, 3 m main, 2.4 m minor).
  for (const p of PD.parkPaths) {
    let L = 0;
    for (let i = 0; i + 1 < p.length; i++) L += Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]);
    ribbon(paths, p, L > 60 ? 3.4 : 2.6, 0.07, [0.98, 0.95, 0.9]);
  }

  // Lake: dark green-grey water a little below the bank, a soft muddy
  // margin and a low stone edging (the lake has hard edges at the walks).
  const lakeGeo = flatShape(LAKE, 0.025, ISLANDS);
  kerb(stones, LAKE, 0.1, 0.35, [0.36, 0.35, 0.31]);
  {
    // Muddy margin inside the edge, wider on the islands' lee.
    const inner = [];
    for (let i = 0; i < LAKE.length; i++) {
      const [ax, az] = LAKE[(i + LAKE.length - 1) % LAKE.length],
        [bx, bz] = LAKE[(i + 1) % LAKE.length],
        [x, z] = LAKE[i];
      const L = Math.hypot(bx - ax, bz - az) || 1;
      let nx = -(bz - az) / L,
        nz = (bx - ax) / L;
      if (!inPolygon(LAKE, x + nx * 0.8, z + nz * 0.8)) (nx = -nx), (nz = -nz);
      inner.push([x + nx * 0.9, z + nz * 0.9]);
    }
    const pos = [];
    for (let i = 0; i < LAKE.length; i++) {
      const j = (i + 1) % LAKE.length,
        y = 0.035;
      pos.push(LAKE[i][0], y, LAKE[i][1], inner[i][0], y, inner[i][1], inner[j][0], y, inner[j][1]);
      pos.push(LAKE[i][0], y, LAKE[i][1], inner[j][0], y, inner[j][1], LAKE[j][0], y, LAKE[j][1]);
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    stones.push(tint(g, [0.2, 0.19, 0.16]));
  }

  // Blue Bridge (1957): a slender low arch of three spans on thin piers,
  // pale blue-grey railings (OSM way 'Blue Bridge', lengthened to the banks).
  const bridgeDeck = [],
    rail = [];
  {
    const [[ax, az], [bx, bz]] = PD.blueBridge;
    const L0 = Math.hypot(bx - ax, bz - az),
      ux = (bx - ax) / L0,
      uz = (bz - az) / L0;
    // Walk out from the middle to dry land on both sides.
    const mx = (ax + bx) / 2,
      mz = (az + bz) / 2;
    let s0 = 0,
      s1 = 0;
    while (s0 < 30 && onWater(mx - ux * s0, mz - uz * s0)) s0 += 0.5;
    while (s1 < 30 && onWater(mx + ux * s1, mz + uz * s1)) s1 += 0.5;
    s0 += 2;
    s1 += 2;
    const ry = -Math.atan2(uz, ux) + Math.PI / 2,
      L = s0 + s1,
      steps = 12;
    for (let k = 0; k < steps; k++) {
      const t = (k + 0.5) / steps,
        s = -s0 + t * L,
        y = 0.12 + 0.75 * Math.sin(Math.PI * t);
      const x = mx + ux * s,
        z = mz + uz * s;
      boxAt(bridgeDeck, x, y, z, 3.4, 0.28, L / steps + 0.06, ry);
      for (const sx of [-1.6, 1.6]) {
        const rx = x + Math.cos(ry) * sx,
          rz = z - Math.sin(ry) * sx;
        boxAt(rail, rx, y + 1.1, rz, 0.07, 0.07, L / steps + 0.06, ry);
        boxAt(rail, rx, y + 0.3, rz, 0.05, 0.82, 0.05, ry);
      }
    }
    for (const t of [1 / 3, 2 / 3]) {
      const s = -s0 + t * L;
      boxAt(bridgeDeck, mx + ux * s, -0.4, mz + uz * s, 2.4, 0.4 + 0.75 * Math.sin(Math.PI * t), 0.5, ry);
    }
  }
  for (const g of bridgeDeck) tint(g, [0.75, 0.77, 0.77]);
  stones.push(...bridgeDeck);

  // --- Parliament Square ------------------------------------------------
  // The OSM lawn (way 'Parliament Square Garden'), raised in a granite kerb,
  // with the York stone walk round it and the statues on the walk's lawn
  // side, each facing the lawn (Churchill faces the Palace).
  for (const g of PD.sqGrass) {
    greens.push(lawnTone(flatShape(g, LAWN_Y), 1.05));
    kerb(stones, g, LAWN_Y + 0.03);
  }
  for (const p of PD.sqPaths) ribbon(flagList, p, 3.2, 0.06, [1, 1, 1]);

  // --- Whitehall Gardens ------------------------------------------------
  // The Victoria Embankment gardens either side of Horse Guards Avenue:
  // lawns, the long walk and the memorials (OSM, pulled west of the
  // embankment carriageway the compressed plan puts at x 40..52).
  for (const g of PD.whGrass) {
    greens.push(lawnTone(flatShape(g, LAWN_Y), 0.98));
    kerb(stones, g, LAWN_Y + 0.03);
  }
  for (const p of PD.whPaths) ribbon(paths, p, 2.4, 0.065, [0.92, 0.9, 0.86]);

  // --- Jubilee Gardens --------------------------------------------------
  // The pale paved ground with the looping walks left between the lawns,
  // the lawns raised in kerbs and swelling into low mounds.
  flagList.push(tint(flatShape(PD.jbBase, 0.05), [1.08, 1.06, 1.02]));
  for (const p of PD.jbPaths) ribbon(flagList, p, 3.6, 0.058, [1.05, 1.03, 1]);
  for (const m of MOUNDS) {
    greens.push(lawnTone(flatShape(m.g, LAWN_Y), 1));
    kerb(stones, m.g, LAWN_Y + 0.04, 0.28, [0.7, 0.69, 0.66]);
    // The mound itself: a grid inside the lawn, lifted by parkHeight.
    let x0 = Infinity,
      x1 = -Infinity,
      z0 = Infinity,
      z1 = -Infinity;
    for (const [x, z] of m.g) (x0 = Math.min(x0, x)), (x1 = Math.max(x1, x)), (z0 = Math.min(z0, z)), (z1 = Math.max(z1, z));
    const step = mobile ? 1.6 : 1.1,
      pos = [];
    const H = (x, z) => parkHeight(x, z) + 0.005;
    for (let x = x0; x < x1; x += step)
      for (let z = z0; z < z1; z += step) {
        const c = [[x, z], [x + step, z], [x + step, z + step], [x, z + step]];
        if (!c.every(([px, pz]) => inPolygon(m.g, px, pz) && edgeDist(m.g, px, pz) > 0.7)) continue;
        const v = c.map(([px, pz]) => [px, H(px, pz), pz]);
        pos.push(...v[0], ...v[2], ...v[1], ...v[0], ...v[3], ...v[2]);
      }
    if (pos.length) {
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      greens.push(lawnTone(g, 1));
    }
  }

  // --- the other London lawns (OSM, tidied in tidyLondonMap) ---------------
  for (const flat of tidyLondonMap(londonData).green) {
    const ring = [];
    for (let i = 0; i < flat.length; i += 2) ring.push([flat[i], flat[i + 1]]);
    if (ring.length < 3) continue;
    greens.push(lawnTone(flatShape(ring, 0.1), 0.92));
    kerb(stones, ring, 0.13, 0.22);
  }
  const greenMesh = merged(greens, lawn, "london-lawns", { keepColor: true });
  root.add(greenMesh);

  // Horse Guards Parade: the open gravel ground between Horse Guards Road
  // and the Horse Guards building (warped -54,-74; the building -27,-103).
  const parade = merged([flatShape([[-80, -128], [-36, -128], [-36, -62], [-80, -62]], 0.045)], gravel, "london-parade");
  root.add(parade);
  root.add(merged(paths, path, "london-paths", { keepColor: true }));
  root.add(merged(flagList, flags, "london-flags", { keepColor: true }));

  const ripples = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d"),
      img = g.createImageData(128, 128);
    for (let y = 0; y < 128; y++)
      for (let x = 0; x < 128; x++) {
        const a = (x / 128) * Math.PI * 2,
          b = (y / 128) * Math.PI * 2;
        img.data.set([128 + 30 * Math.sin(5 * a + Math.cos(3 * b)), 128 + 30 * Math.cos(4 * b + Math.sin(2 * a)), 255, 255], (y * 128 + x) * 4);
      }
    g.putImageData(img, 0, 0);
    const t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.repeat.set(0.08, 0.08);
    return t;
  })();
  const uvs = [];
  const p = lakeGeo.attributes.position;
  for (let i = 0; i < p.count; i++) uvs.push(p.getX(i), p.getZ(i));
  lakeGeo.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  const water = new T.Mesh(
    lakeGeo,
    new T.MeshStandardMaterial({ color: 0x29362f, roughness: 0.1, metalness: 0.2, normalMap: ripples, normalScale: new T.Vector2(0.35, 0.35) }),
  );
  water.name = "london-lake";
  water.receiveShadow = true;
  root.add(water);
  root.add(merged(rail, new T.MeshStandardMaterial({ color: 0x6f8fa6, roughness: 0.5, metalness: 0.4 }), "london-blue-rail"));
  // The Cenotaph (Lutyens, 1920) in the middle of Whitehall (warped -8,-8):
  // Portland stone, stepped base, tapering pylon with the empty tomb on top.
  const ceno = [];
  boxAt(ceno, -8, 0, -8, 6.4, 0.3, 4.4);
  boxAt(ceno, -8, 0.3, -8, 5.8, 0.3, 3.8);
  boxAt(ceno, -8, 0.6, -8, 5.2, 0.3, 3.2);
  for (let i = 0; i < 8; i++) boxAt(ceno, -8, 0.9 + i * 1.1, -8, 4.4 - i * 0.12, 1.1, 2.4 - i * 0.07);
  boxAt(ceno, -8, 9.7, -8, 3.6, 0.35, 1.9);
  boxAt(ceno, -8, 10.05, -8, 2.6, 0.7, 1.2);
  cylAt(ceno, -8, 10.75, -8, 0.5, 0.45, 0.15, 12);
  for (const g of ceno) stones.push(tint(g, [0.86, 0.84, 0.77]));

  // Statues (OSM historic=memorial nodes): Parliament Square's eleven round
  // the lawn and the Whitehall Gardens memorials. Granite pedestals with a
  // moulded base and cornice; bronze standing figures in frock coat or
  // robe (no likenesses), on a bronze self-base, facing the lawn.
  const figure = (x, y, z, yaw, s, robe) => {
    const parts = [];
    const add = (g, px, py, pz) => {
      g.translate(px, py, pz);
      parts.push(g);
    };
    // Legs or the robe's hem, then the coat skirt, body, shoulders, arms, head.
    if (robe) add(new T.CylinderGeometry(0.34, 0.5, 1.2, 6), 0, 0.6, 0);
    else for (const sx of [-0.13, 0.13]) add(new T.CylinderGeometry(0.1, 0.12, 0.95, 5), sx, 0.48, 0.02);
    add(new T.CylinderGeometry(0.3, robe ? 0.36 : 0.42, 0.55, 6), 0, 1.08, 0);
    add(new T.CylinderGeometry(0.3, 0.29, 0.6, 6), 0, 1.6, 0);
    add(new T.BoxGeometry(0.72, 0.2, 0.36), 0, 1.86, 0);
    for (const sx of [-0.4, 0.4]) {
      const arm = new T.CylinderGeometry(0.08, 0.1, 0.78, 4);
      arm.rotateZ(sx > 0 ? -0.12 : 0.25);
      arm.rotateX(sx > 0 ? 0 : -0.35);
      add(arm, sx, 1.48, sx > 0 ? 0 : 0.1);
    }
    add(new T.CylinderGeometry(0.07, 0.08, 0.14, 4), 0, 2.0, 0);
    const head = new T.SphereGeometry(0.15, 6, 4);
    head.scale(0.9, 1.15, 1);
    add(head, 0, 2.17, 0.01);
    add(new T.BoxGeometry(0.8, 0.1, 0.8), 0, 0.05, 0);
    for (const g of parts) {
      g.scale(s, s, s);
      g.rotateY(yaw);
      g.translate(x, y, z);
      figures.push(g.toNonIndexed());
    }
  };
  const pedestal = (x, z, h, w, yaw) => {
    const add = (ww, hh, y0, c) => {
      const g = new T.BoxGeometry(ww, hh, ww);
      g.rotateY(yaw);
      g.translate(x, y0 + hh / 2, z);
      plinths.push(tint(g.toNonIndexed(), c));
    };
    add(w + 0.7, 0.35, 0, [0.5, 0.5, 0.49]);
    add(w + 0.35, 0.3, 0.35, [0.55, 0.55, 0.53]);
    add(w, h - 0.95, 0.65, [0.6, 0.6, 0.58]);
    add(w + 0.3, 0.3, h - 0.3, [0.55, 0.55, 0.53]);
  };
  const lawnCentre = (x, z, list) => {
    let best = null,
      d = Infinity;
    for (const g of list) {
      let cx = 0,
        cz = 0;
      for (const [px, pz] of g) (cx += px), (cz += pz);
      cx /= g.length;
      cz /= g.length;
      const dd = Math.hypot(cx - x, cz - z);
      if (dd < d) (d = dd), (best = [cx, cz]);
    }
    return best ?? [x, z];
  };
  for (const [x, z, name] of PD.sqStatues) {
    const churchill = name.includes("Churchill"),
      [cx, cz] = churchill ? [26, 75] : lawnCentre(x, z, PD.sqGrass),
      yaw = Math.atan2(cx - x, cz - z),
      h = churchill ? 3.3 : 2.6;
    pedestal(x, z, h, churchill ? 1.6 : 1.25, yaw);
    figure(x, h, z, yaw, churchill ? 1.25 : 1.05, /Fawcett|Gandhi/.test(name));
  }
  for (const [x, z, name] of PD.whStatues) {
    const yaw = -Math.PI / 2; // facing the walk from the embankment side
    if (/Gordon|Plimsoll/.test(name)) {
      pedestal(x, z, 2.8, 1.2, yaw);
      figure(x, 2.8, z, yaw, 1, false);
    } else {
      // War memorials: a stone pylon on steps, a bronze group on top.
      pedestal(x, z, 3.6, 1.5, yaw);
      figure(x - 0.35, 3.6, z, yaw, 0.85, false);
      figure(x + 0.35, 3.6, z + 0.3, yaw, 0.85, false);
    }
  }
  root.add(merged(figures, bronze, "london-statues", { cast: true }));
  // Every stone part (kerbs, lake edge, bridge, pedestals) in one draw.
  root.add(merged([...stones, ...plinths], stoneV, "london-stone", { cast: true, keepColor: true }));

  // Park railings along Birdcage Walk and The Mall (black cast iron).
  for (const z of [-108.5, 18.5]) {
    boxAt(irons, -161, 1.05, z, 148, 0.05, 0.05);
    boxAt(irons, -161, 0.15, z, 148, 0.05, 0.05);
    for (let x = -234; x <= -88; x += mobile ? 3 : 2) boxAt(irons, x, 0, z, 0.04, 1.15, 0.04);
  }
  // Park furniture (Royal Parks pattern): green-black slatted benches and
  // black lamp standards with lantern heads along the lakeside walks.
  const benchWood = [],
    lanterns = [];
  const pathLen = (p) => p.reduce((a, q, i) => (i ? a + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);
  // The longer walks get the lamps and benches (OSM paths, see PD).
  const along = PD.parkPaths.filter((p) => pathLen(p) > 45);
  for (const [side, line] of along.entries())
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az] = line[i],
        [bx, bz] = line[i + 1],
        L = Math.hypot(bx - ax, bz - az),
        ux = (bx - ax) / L,
        uz = (bz - az) / L,
        ry = -Math.atan2(uz, ux),
        out = side ? 2.6 : -2.6;
      for (let d = 6; d < L - 3; d += mobile ? 18 : 12) {
        const x = ax + ux * d - uz * out,
          z = az + uz * d + ux * out,
          lamp = Math.round(d / 12) % 2 === 0;
        if (lamp) {
          cylAt(irons, x, 0, z, 0.12, 0.07, 3.6, 6);
          boxAt(irons, x, 3.6, z, 0.42, 0.08, 0.42);
          boxAt(lanterns, x, 3.68, z, 0.34, 0.5, 0.34);
          cylAt(irons, x, 4.18, z, 0.28, 0.02, 0.3, 4);
        } else {
          // Seat and back slats, cast-iron ends.
          const cx = x + uz * (side ? -0.25 : 0.25),
            cz = z - ux * (side ? -0.25 : 0.25);
          for (let k = 0; k < 3; k++) boxAt(benchWood, cx - uz * (k - 1) * 0.15 * (side ? -1 : 1), 0.45, cz + ux * (k - 1) * 0.15 * (side ? -1 : 1), 1.8, 0.04, 0.12, ry);
          boxAt(benchWood, cx + uz * 0.27 * (side ? -1 : 1), 0.62, cz - ux * 0.27 * (side ? -1 : 1), 1.8, 0.35, 0.05, ry);
          for (const e of [-0.85, 0.85]) boxAt(irons, cx + ux * e, 0, cz + uz * e, 0.06, 0.8, 0.55, ry);
        }
      }
    }
  root.add(merged(benchWood, new T.MeshStandardMaterial({ color: 0x2f3b30, roughness: 0.7 }), "london-benches", { cast: true }));
  root.add(merged(lanterns, new T.MeshStandardMaterial({ color: 0xfff1cf, emissive: 0xffd9a0, emissiveIntensity: 1.6 }), "london-lanterns"));

  // Shrubbery: the planted beds along the lake banks and park edges (holly,
  // laurel and box keep their leaves in December), one instanced draw.
  const shrubs = new T.InstancedMesh(new T.IcosahedronGeometry(1, 0), new T.MeshStandardMaterial({ color: 0x2d4127, roughness: 0.9, flatShading: true }), mobile ? 150 : 260);
  shrubs.name = "london-shrubs";
  shrubs.castShadow = shrubs.receiveShadow = true;
  {
    let seed = 5;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const m = new T.Matrix4(),
      q = new T.Quaternion(),
      v = new T.Vector3(),
      sc = new T.Vector3();
    let k = 0;
    while (k < shrubs.count) {
      let x, z;
      const r0 = rand();
      if (r0 < 0.3) {
        // Island thickets: Duck Island and West Island are planted solid.
        const isl = ISLANDS[rand() < 0.75 ? 0 : 1];
        const [ax, az] = isl[Math.floor(rand() * isl.length)],
          [bx, bz] = isl[Math.floor(rand() * isl.length)],
          t = rand();
        x = ax + (bx - ax) * t;
        z = az + (bz - az) * t;
        if (!ISLANDS.some((p) => inPolygon(p, x, z))) continue;
        sc.set(0.9 + rand() * 1.3, 0.8 + rand() * 0.9, 0.9 + rand() * 1.3);
        m.compose(v.set(x, 0.3 + sc.y * 0.5, z), q.setFromAxisAngle(v.clone().set(0, 1, 0), rand() * 6), sc);
        shrubs.setMatrixAt(k++, m);
        continue;
      } else if (r0 < 0.7) {
        // Lake banks: planted margins just outside the water's edge.
        const i = Math.floor(rand() * LAKE.length),
          [ax, az] = LAKE[i],
          [bx, bz] = LAKE[(i + 1) % LAKE.length],
          t = rand(),
          L = Math.hypot(bx - ax, bz - az) || 1;
        let nx = -(bz - az) / L,
          nz = (bx - ax) / L;
        const px = ax + (bx - ax) * t,
          pz = az + (bz - az) * t;
        if (inPolygon(LAKE, px + nx, pz + nz)) (nx = -nx), (nz = -nz);
        const o = 1.6 + rand() * 2.5;
        x = px + nx * o;
        z = pz + nz * o;
        if (PD.parkPaths.some((p) => p.some((q, j) => j && segDist(x, z, p[j - 1][0], p[j - 1][1], q[0], q[1]) < 2.8))) continue;
      } else {
        // Beds inside the railings.
        const north = rand() < 0.5;
        x = -228 + rand() * 135;
        z = north ? -104 + rand() * 4 : 11 + rand() * 4;
      }
      if (onWater(x, z)) continue;
      sc.set(1 + rand() * 1.6, 0.7 + rand() * 0.8, 1 + rand() * 1.6);
      m.compose(v.set(x, sc.y * 0.55, z), q.setFromAxisAngle(v.clone().set(0, 1, 0), rand() * 6), sc);
      shrubs.setMatrixAt(k++, m);
    }
  }
  root.add(shrubs);

  const railings = merged(irons, iron, "london-railings");
  root.add(railings);

  // K6 kiosks by Parliament Square and on Parliament Street.
  const red = new T.MeshStandardMaterial({ color: 0xb3171b, roughness: 0.45 }),
    dark = new T.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.6, emissive: 0xf2ead2, emissiveIntensity: 0.35 }),
    glass = new T.MeshStandardMaterial({ color: 0x3c4650, roughness: 0.1, metalness: 0.5, emissive: 0xffe4b0, emissiveIntensity: 0.18 });
  const kiosks = new T.Group();
  kiosks.name = "london-kiosks";
  {
    // Built as groups, then merged to one mesh per material (three draws).
    const byMat = new Map();
    for (const [x, z, ry] of [[-46, 55, 0], [-44.5, 55, 0], [-21, 38, Math.PI / 2], [-21, 26, Math.PI / 2]]) {
      const g = kiosk(red, dark, glass, x, z, ry);
      g.updateMatrixWorld(true);
      g.traverse((o) => {
        if (!o.isMesh) return;
        const geo = o.geometry.clone().applyMatrix4(o.matrixWorld);
        if (!byMat.has(o.material)) byMat.set(o.material, []);
        byMat.get(o.material).push(geo);
      });
    }
    for (const [mat, list] of byMat) kiosks.add(merged(list, mat, "london-kiosk-part", { cast: mat === red }));
  }
  root.add(kiosks);

  // Far skyline: low hazy blocks round the play circle, so the city goes
  // on into the rain instead of ending at the haze (one instanced draw).
  const ring = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshStandardMaterial({ color: 0x3f4248, roughness: 1 }), mobile ? 90 : 160);
  ring.name = "london-skyline";
  {
    const m = new T.Matrix4(),
      q = new T.Quaternion(),
      s = new T.Vector3(),
      v = new T.Vector3();
    let seed = 11;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < ring.count; i++) {
      const a = (i / ring.count) * Math.PI * 2 + rand() * 0.02,
        r = 500 + rand() * 140,
        x = Math.cos(a) * r,
        z = Math.sin(a) * r;
      if (x > 40 && x < 170) {
        // The river runs on north and south: keep the water open.
        s.set(0.001, 0.001, 0.001);
      } else s.set(18 + rand() * 30, 14 + rand() * (rand() < 0.15 ? 60 : 22), 18 + rand() * 30);
      q.setFromAxisAngle(v.set(0, 1, 0), a + rand());
      m.compose(v.set(x, s.y / 2, z), q, s);
      ring.setMatrixAt(i, m);
    }
  }
  root.add(ring);

  // Rain: streaks in a box that follows the camera; one draw of line
  // segments, about 2.5k on phones.
  const drops = mobile ? 1400 : 3200,
    BOX = 46,
    rainPos = new Float32Array(drops * 6),
    seeds = new Float32Array(drops * 3);
  for (let i = 0; i < drops; i++) {
    seeds[i * 3] = Math.random() * BOX * 2 - BOX;
    seeds[i * 3 + 1] = Math.random() * 40;
    seeds[i * 3 + 2] = Math.random() * BOX * 2 - BOX;
  }
  const rainGeo = new T.BufferGeometry();
  rainGeo.setAttribute("position", new T.BufferAttribute(rainPos, 3).setUsage(T.DynamicDrawUsage));
  const rain = new T.LineSegments(
    rainGeo,
    new T.LineBasicMaterial({ color: 0xaab4c4, transparent: true, opacity: 0.32, depthWrite: false, fog: true }),
  );
  rain.name = "london-rain";
  rain.frustumCulled = false;
  root.add(rain);
  let fallen = 0;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  // DC33 FESTIVE: the Christmas markets (london-festive.js).
  const festive = buildFestive(root, mobile);
  function update(dt, camera, high = false) {
    festive.update(dt, camera);
    ripples.offset.x += dt * 0.01;
    ripples.offset.y += dt * 0.013;
    rain.visible = !high;
    if (high) return;
    fallen += (reduced.matches ? 4 : 14) * Math.min(dt, 0.1);
    const cx = camera.position.x,
      cy = camera.position.y,
      cz = camera.position.z,
      wind = 0.12;
    for (let i = 0; i < drops; i++) {
      const sx = seeds[i * 3],
        sz = seeds[i * 3 + 2];
      // Wrap each drop into the box round the camera.
      const x = cx + (((sx - cx) % (BOX * 2)) + BOX * 3) % (BOX * 2) - BOX,
        z = cz + (((sz - cz) % (BOX * 2)) + BOX * 3) % (BOX * 2) - BOX,
        y = cy + 18 - ((seeds[i * 3 + 1] + fallen) % 40),
        o = i * 6;
      rainPos[o] = x;
      rainPos[o + 1] = Math.max(0, y);
      rainPos[o + 2] = z;
      rainPos[o + 3] = x + wind * 0.9;
      rainPos[o + 4] = Math.max(0, y - 0.9);
      rainPos[o + 5] = z + wind * 0.3;
    }
    rainGeo.attributes.position.needsUpdate = true;
  }

  // Collision: hero boxes, the memorial, the Cenotaph and the kiosks.
  const footprints = [];
  // DC42 BANK: the Festival Hall's box is its one breakable footprint.
  // R26 HALL: and County Hall's (no plain box is left behind for it).
  const breakable = { "festival-hall": hall, "county-hall": county };
  for (const [id, [x0, x1, z0, z1, h]] of Object.entries(HERO_BOXES))
    footprints.push(breakable[id]?.footprint() ?? prepare([x0, z0, x1, z0, x1, z1, x0, z1], { h }));
  const disc = [];
  for (let i = 0; i < 12; i++) {
    const a = (-i / 12) * Math.PI * 2;
    disc.push(MEMORIAL.x + Math.cos(a) * MEMORIAL.r, MEMORIAL.z + Math.sin(a) * MEMORIAL.r);
  }
  footprints.push(prepare(disc, { h: MEMORIAL.h }));
  footprints.push(prepare([-11.2, -10.2, -4.8, -10.2, -4.8, -5.8, -11.2, -5.8], { h: 11 }));
  footprints.push(...festive.footprints);
  return { root, footprints, update, blocksTree, clutter: [railings, kiosks, rain, ring, shrubs] };
}
