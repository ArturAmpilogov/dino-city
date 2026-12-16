// PARIS INFILL 37 DEPTH: the city past the street far plane.
//
// The street camera stops at 228 m (fog ends at 215 m), so from the
// Trocadero, the bridge or the Champ de Mars the city round the tower was
// sky. This draws what stands out there, at its real place on the game plan
// (tools/paris_map.py's warp, OSM extract of 2026-12-14), in two draws:
//   1. one opaque mesh: stand-ins of the map's own blocks (paris-map.json,
//      shown only where the real blocks are past the far plane), the OSM
//      blocks beyond the map's reach out to the extract's edge, two rows of
//      Haussmann street walls with mansards past it, the landmarks that
//      anchor the tower in photographs (Invalides dome, Ecole Militaire,
//      Montparnasse, Front de Seine, Palais de Chaillot from the Champ,
//      Arc de Triomphe, La Defense, Pantheon, Sacre-Coeur) and the hills of
//      Saint-Cloud and Meudon;
//   2. one additive point draw: street lamps, floodlights, aircraft beacons.
//
// Depth compression: each vertex is moved along its own eye ray (so its
// place on screen is unchanged) into a thin shell just inside the far plane,
// behind the tower (arena.js fits the tower inside 0.985 far). Nearer than
// ~0.9 far a fragment is dithered out, so real geometry takes over with
// parallax intact, and nothing here is ever drawn inside the playable round.
// Haze is from the true distance, lighter than the street fog.
//
// References: Wikimedia Commons "Tour Eiffel illuminee depuis la terrasse
// du Trocadero" (2025-11-13), "Eiffel Tower Paris Aug 2026", "Bridges, seen
// from Eiffel Tower (2026-09-03)"; sortiraparis.com Trocadero winter village
// 2026; aerial photographs listed in /private/tmp/paris35/ref37.txt. Data
// generator: /private/tmp/paris35/DEPTH/gen_depth.py. Map data (c)
// OpenStreetMap contributors, ODbL.
import * as T from "three";

// The map's buildings (WORLD/BLOCKS), loaded the same way as arena.js.
const MAP = Object.values(import.meta.glob("./paris-map.json", { eager: true, import: "default" }))[0] ?? null;

// OSM blocks beyond the map's reach (480 m), largest first:
// [height, modern, x0, z0, x1, z1, ...] (convex outline, game metres).
const OUTER = 
[[14,0,236,622,316,606,355,682,361,713,305,771,250,739],[15,0,432,-437,493,-493,605,-435,591,-407,570,-391,430,-421],[17,0,552,-307,561,-339,583,-374,687,-323,662,-251,659,-250],[15,0,-676,-172,-622,-183,-519,-102,-519,-99,-637,-61,-639,-62],[15,0,-878,46,-863,-19,-856,-29,-781,-9,-808,108,-855,123],[24,0,617,247,677,226,733,227,706,289,698,297,630,291],[24,1,298,498,300,488,379,507,396,546,391,567,320,572],[14,0,-442,409,-437,277,-392,281,-356,302,-357,346,-381,405],[14,0,-629,351,-519,317,-509,316,-491,412,-572,420,-598,402],[16,0,-587,-22,-538,-86,-497,-85,-488,-15,-558,31,-575,13],[14,0,-755,-14,-610,-60,-606,-58,-578,28,-584,36,-755,-12],[18,0,-235,511,-193,442,-143,464,-146,538,-149,540,-235,529],[19,0,293,415,338,350,348,350,371,471,368,473,299,457],[18,0,-42,730,-6,671,10,688,13,793,-18,813,-39,800],[14,0,-586,-221,-586,-258,-549,-255,-495,-189,-496,-112,-536,-136],[15,0,-599,-310,-551,-362,-520,-381,-503,-268,-507,-265,-582,-266],[19,0,350,-412,358,-439,458,-519,480,-497,387,-408,362,-405],[16,0,-402,575,-296,567,-281,574,-326,624,-370,651,-386,640],[14,0,-409,517,-394,515,-295,523,-266,543,-277,567,-404,565],[15,0,-503,-326,-428,-339,-404,-265,-405,-263,-494,-264,-496,-266],[16,0,-227,-650,-225,-652,-153,-654,-146,-596,-198,-576,-225,-575],[16,0,-810,189,-790,114,-745,101,-740,104,-725,163,-764,192],[17,0,367,-329,388,-364,453,-328,401,-261,399,-260,362,-316],[18,0,-270,583,-255,549,-247,538,-149,550,-150,572,-260,594],[14,0,-346,-485,-324,-583,-302,-586,-257,-533,-254,-516,-345,-483],[15,0,-497,321,-467,299,-447,300,-448,409,-483,412,-495,347],[21,0,190,-650,193,-684,208,-756,233,-770,249,-750,200,-647],[16,0,694,-128,722,-178,740,-180,818,-138,814,-124,695,-126],[15,0,-481,423,-433,417,-429,420,-419,495,-423,502,-469,513],[20,0,-479,217,-435,208,-408,254,-408,273,-436,270,-476,259],[13,0,464,304,508,285,596,300,597,332,470,328,465,327],[18,0,-211,637,-205,615,-146,615,-136,653,-146,667,-209,667],[15,0,-622,245,-597,156,-551,141,-549,142,-538,188,-617,243],[18,0,-287,606,-275,597,-217,637,-216,665,-217,667,-282,667],[16,0,-741,0,-605,37,-606,50,-634,58,-650,57,-757,18],[16,0,-304,-626,-246,-652,-239,-652,-236,-650,-233,-552,-238,-550],[16,0,-642,74,-635,67,-584,52,-577,59,-599,137,-618,154],[18,0,-265,719,-216,710,-205,711,-150,741,-171,754,-260,745],[16,0,1010,5,1011,-53,1012,-93,1047,-92,1052,-10,1047,5],[14,0,230,-686,274,-778,300,-766,304,-722,276,-693,250,-666],[16,0,432,-209,438,-226,460,-233,503,-216,483,-156,468,-154],[11,0,454,226,464,218,536,218,539,259,492,281,461,283],[16,0,442,600,461,564,509,553,512,562,486,632,475,640],[13,0,469,453,470,431,538,433,539,477,492,503,474,496],[15,0,-312,456,-302,454,-256,488,-242,505,-262,541,-311,513],[12,0,-314,-447,-239,-476,-232,-460,-232,-409,-291,-409,-312,-426],[21,0,740,179,822,181,828,186,827,211,807,210,740,207],[20,0,-142,840,-138,824,-100,845,-86,875,-123,892,-140,877],[16,0,-801,-122,-771,-150,-748,-143,-773,-42,-775,-41,-777,-43],[15,0,-94,-490,-83,-561,-80,-563,-32,-559,-54,-500,-71,-488],[16,0,-489,-120,-488,-196,-447,-206,-445,-196,-451,-148,-486,-118],[15,0,482,-404,489,-414,568,-377,570,-372,551,-345,498,-370],[15,0,-546,54,-483,54,-472,107,-494,114,-524,93,-541,79],[16,0,-101,511,-27,507,-24,509,-24,527,-90,562,-99,563],[19,0,743,-80,744,-108,801,-107,830,-107,830,-84,824,-79],[15,0,516,-227,539,-284,571,-268,585,-230,582,-223,532,-221],[18,0,-132,-686,-130,-690,-101,-720,-71,-719,-82,-655,-87,-653],[14,0,772,-191,783,-210,807,-214,854,-196,854,-153,844,-153],[16,0,-542,141,-529,132,-476,116,-465,138,-526,179,-533,180],[16,0,-753,30,-752,29,-658,63,-658,65,-734,87,-736,86],[23,0,-354,398,-353,375,-344,350,-313,361,-307,395,-346,402],[16,0,-48,-771,-16,-785,24,-773,26,-741,-21,-737,-46,-762],[16,0,-215,-528,-190,-537,-132,-492,-134,-486,-196,-480,-199,-482],[14,0,-494,-254,-493,-256,-421,-255,-419,-222,-489,-204,-489,-204],[16,0,433,-258,524,-282,526,-279,507,-228,505,-227,434,-254],[16,0,356,591,356,589,396,580,412,595,428,645,409,654],[20,0,653,-83,654,-109,691,-108,728,-108,728,-80,654,-81],[16,0,895,184,940,184,1004,186,1048,187,1048,203,895,200],[18,0,423,431,458,428,465,493,462,496,435,489,432,486],[14,0,669,-247,684,-287,754,-253,740,-229,677,-241,670,-245],[17,0,212,539,240,536,242,538,247,606,220,615,218,614],[14,0,-939,41,-902,42,-883,55,-867,110,-880,114,-935,55],[16,0,-139,-619,-118,-641,-90,-620,-90,-605,-121,-573,-136,-578],[16,0,659,-204,660,-212,672,-216,718,-191,700,-155,680,-157],[17,0,-350,663,-334,639,-295,614,-290,644,-291,667,-347,668],[13,0,551,468,551,458,552,402,591,403,607,427,609,436],[18,0,653,194,653,176,724,178,724,203,724,206,660,204],[16,0,-300,405,-271,399,-251,409,-240,418,-252,440,-296,445],[13,0,-366,-400,-330,-430,-285,-394,-294,-381,-351,-380,-367,-390],[14,0,-431,-443,-378,-462,-368,-435,-376,-398,-378,-398,-429,-432],[14,0,-510,-360,-452,-376,-438,-377,-430,-349,-431,-347,-504,-334],[16,0,399,519,405,513,454,524,458,553,418,563,413,560],[15,0,421,-269,462,-323,463,-324,493,-308,490,-284,422,-266],[16,0,-225,-574,-190,-591,-145,-591,-145,-573,-220,-551,-224,-554],[18,0,331,-458,350,-478,382,-511,392,-501,401,-490,344,-444],[13,0,-327,697,-320,673,-288,672,-274,672,-271,738,-274,739],[16,0,-638,308,-604,284,-599,283,-548,301,-546,308,-637,323],[14,0,496,-168,501,-184,502,-184,560,-164,554,-126,539,-126],[17,0,-164,673,-134,675,-130,710,-132,732,-139,732,-169,701],[14,0,233,441,234,424,242,412,286,406,292,454,290,455],[16,0,-112,786,-73,744,-60,750,-60,802,-62,804,-110,790],[17,0,-398,480,-358,461,-352,464,-358,502,-373,509,-400,504],[17,0,-133,-566,-100,-564,-97,-560,-105,-509,-126,-503,-134,-558],[17,0,-594,143,-576,81,-569,63,-552,130,-554,133,-592,146],[15,0,689,354,704,317,753,322,752,336,709,363,691,362],[14,0,-49,-491,-23,-559,-9,-560,16,-542,16,-540,-45,-488],[16,0,-392,468,-367,415,-340,408,-340,430,-348,451,-384,470],[18,0,-611,-195,-597,-215,-568,-205,-557,-197,-554,-190,-572,-165],[14,0,474,-347,487,-370,512,-358,548,-337,549,-334,539,-313],[19,0,505,-103,508,-109,564,-109,563,-82,519,-82,517,-83],[14,0,-386,-319,-374,-366,-356,-373,-330,-355,-349,-322,-378,-319],[16,0,546,218,593,220,601,237,599,241,550,261,547,259],[10,0,-634,331,-536,304,-528,318,-555,343,-565,344,-631,345],[18,0,-506,274,-479,274,-450,279,-450,299,-502,305,-508,278],[18,0,579,-82,580,-109,632,-109,633,-107,632,-82,588,-82],[15,0,595,-226,608,-248,653,-225,650,-204,635,-199,596,-214],[18,0,-50,696,-50,645,-46,641,-7,639,-4,644,-47,698],[12,0,-766,248,-735,235,-714,234,-710,283,-742,284,-767,255],[16,0,-862,134,-813,119,-811,121,-820,162,-840,168,-857,150],[18,0,-207,581,-150,581,-146,601,-148,604,-205,604,-207,602],[14,0,-788,99,-772,15,-768,15,-751,74,-762,94,-786,102],[14,0,740,-210,762,-251,781,-261,789,-257,790,-237,766,-194],[15,0,507,-508,525,-525,560,-503,556,-480,551,-471,513,-491],[16,0,209,472,216,468,223,470,239,489,241,525,211,528],[18,0,-442,596,-433,560,-426,544,-413,542,-406,593,-440,598],[14,0,-512,-380,-497,-398,-455,-425,-446,-402,-497,-368,-509,-365],[18,0,573,202,574,174,624,175,624,189,624,193,615,203],[18,0,-16,-602,-7,-639,15,-662,28,-650,9,-614,-10,-597],[15,0,-754,-54,-750,-69,-748,-75,-706,-69,-697,-41,-722,-33],[18,0,435,-564,453,-582,481,-569,486,-561,469,-542,451,-544],[16,0,-702,259,-667,250,-655,259,-651,267,-697,299,-698,297],[16,0,-689,-212,-673,-224,-642,-200,-651,-173,-657,-171,-681,-186],[14,0,-508,490,-501,444,-489,442,-477,515,-492,520,-506,500],[18,0,-81,-573,-76,-603,-71,-606,-26,-576,-29,-568,-79,-570],[16,0,-11,-796,-10,-836,20,-839,22,-796,20,-794,-10,-795],[16,0,404,260,404,256,430,216,444,216,446,217,447,261],[13,0,-863,-46,-848,-88,-829,-84,-818,-59,-825,-31,-851,-39],[14,0,-679,-250,-677,-259,-631,-258,-626,-236,-630,-220,-634,-214],[15,0,573,-193,576,-204,582,-213,636,-192,637,-181,633,-171],[16,0,465,342,541,345,541,346,540,354,537,363,467,360],[14,0,-416,-388,-398,-401,-380,-389,-379,-386,-393,-327,-397,-327],[16,0,470,399,498,398,537,400,537,419,490,418,472,417],[16,0,-626,-219,-617,-258,-592,-258,-591,-238,-591,-234,-612,-207],[16,0,-584,270,-538,238,-522,247,-518,266,-519,268,-583,272],[13,0,573,-179,577,-187,643,-163,642,-151,620,-148,578,-163],[16,0,467,-529,488,-550,505,-544,517,-531,493,-508,488,-508],[16,0,-644,-283,-615,-297,-605,-301,-593,-269,-595,-266,-643,-267],[17,0,708,308,715,292,739,282,757,290,753,314,709,310],[16,0,-43,-799,-34,-850,-19,-853,-17,-831,-19,-797,-41,-796],[46,1,254,708,263,707,270,707,274,731,265,732,258,732],[18,0,-565,-159,-546,-184,-542,-185,-529,-174,-534,-146,-540,-139],[11,0,407,330,422,315,448,309,449,363,439,365,409,336],[10,0,-910,-33,-884,-43,-870,-35,-867,-28,-876,16,-891,17],[16,0,819,238,822,227,851,226,854,230,851,267,835,266],[16,0,-826,-95,-825,-101,-805,-110,-792,-67,-815,-60,-817,-61],[17,0,-126,765,-124,760,-105,721,-88,739,-91,748,-116,775],[15,0,623,-365,628,-373,664,-364,688,-350,696,-337,691,-331],[14,0,550,484,551,480,590,459,599,468,561,514,559,514],[15,0,-268,672,-243,672,-235,700,-235,709,-266,708,-268,686],[16,0,-243,788,-243,778,-158,787,-158,797,-176,797,-232,791],[15,0,-526,20,-504,6,-489,22,-485,43,-520,43,-522,40],[13,0,-385,-519,-367,-525,-347,-520,-356,-480,-369,-474,-371,-475],[21,0,-102,828,-100,806,-76,808,-60,813,-59,826,-84,828],[19,0,-421,416,-397,414,-384,419,-396,445,-403,446,-422,425],[18,0,416,292,421,272,446,273,448,295,446,298,419,307],[18,0,-467,524,-466,521,-452,518,-439,540,-448,562,-461,564],[13,0,656,-65,702,-65,727,-64,727,-49,665,-48,653,-49],[16,0,-48,-684,-28,-704,-11,-688,-9,-683,-30,-660,-48,-677],[14,0,-228,-672,-183,-681,-152,-666,-152,-662,-225,-661,-228,-663],[16,0,687,-294,695,-317,697,-318,724,-304,724,-287,719,-278],[16,0,-439,-465,-417,-488,-407,-492,-399,-465,-400,-463,-433,-452],[16,0,878,-65,880,-95,892,-95,892,-65,891,-23,880,-23],[17,0,-693,-158,-680,-162,-665,-116,-673,-114,-687,-121,-689,-125],[16,0,692,370,723,371,730,374,733,384,724,392,692,392],[16,0,-260,474,-248,453,-231,459,-218,466,-230,485,-257,481],[20,0,692,-233,699,-246,726,-235,736,-220,732,-214,730,-213],[16,0,-410,-530,-398,-534,-379,-472,-380,-470,-390,-467,-392,-468],[18,0,-74,496,-74,480,-47,479,-32,478,-25,486,-25,494],[12,0,-381,514,-333,519,-334,526,-342,538,-375,545,-381,545],[18,0,216,-805,220,-831,231,-829,249,-827,245,-812,236,-801],[16,0,765,225,803,226,808,229,808,255,800,255,769,233],[17,0,380,464,416,459,420,483,418,485,385,477,382,475],[15,0,-748,205,-726,199,-718,197,-715,228,-741,231,-746,225],[13,0,648,323,649,300,659,301,693,308,692,319,687,327],[14,0,662,159,662,145,676,145,688,146,724,147,724,161],[22,1,-82,-796,-72,-814,-55,-812,-60,-785,-62,-782,-67,-783],[16,0,552,344,594,346,594,352,591,365,553,363,550,350],[8,0,907,-79,908,-94,1004,-93,1004,-77],[18,0,412,-542,424,-553,427,-553,449,-531,449,-528,435,-517],[16,0,242,688,246,684,265,683,269,701,256,721,248,722],[14,0,348,-339,348,-344,365,-373,381,-366,374,-351,358,-323],[16,0,-245,444,-235,428,-202,439,-202,441,-214,457,-245,446],[16,0,-132,623,-115,622,-107,634,-107,639,-118,664,-126,664],[14,0,-62,-690,-60,-698,-56,-724,-50,-726,-29,-705,-52,-681],[18,0,509,504,539,487,542,489,550,513,547,516,510,507],[14,0,-584,280,-574,279,-538,277,-538,288,-544,292,-583,301],[11,0,358,626,368,621,375,630,382,678,384,695,373,695],[16,0,560,-145,566,-160,582,-156,590,-152,583,-126,573,-126],[22,1,290,723,304,719,329,720,331,728,306,734,292,731],[14,0,592,-140,597,-151,640,-135,640,-128,638,-126,595,-126],[13,0,-99,578,-89,578,-77,619,-76,626,-77,629,-95,630],[21,0,258,551,263,551,268,551,272,600,268,602,262,602],[13,0,585,-382,607,-421,620,-414,613,-393,602,-375,594,-377],[16,0,-70,-644,-64,-679,-61,-680,-42,-662,-63,-635,-68,-638],[16,0,-130,666,-126,665,-102,669,-103,694,-114,694,-127,682],[23,0,-34,614,-27,609,-11,606,-9,627,-17,627,-34,621],[16,0,503,-190,510,-210,531,-202,534,-193,536,-186,533,-179],[18,0,483,-130,488,-144,499,-143,518,-137,521,-126,486,-126],[10,0,-723,-115,-721,-126,-704,-154,-697,-152,-692,-107,-698,-105],[16,0,-144,-701,-143,-721,-119,-721,-119,-705,-119,-696,-122,-696],[18,0,-201,673,-178,673,-178,684,-188,697,-195,696,-200,695],[16,0,609,353,610,322,616,322,632,352,632,358,616,357],[16,0,-548,119,-512,102,-507,117,-521,123,-543,130,-545,128],[16,0,-175,-709,-170,-729,-158,-729,-151,-727,-153,-701,-156,-700],[16,0,387,-394,401,-408,406,-408,420,-402,409,-380,387,-392],[16,0,-718,-200,-711,-228,-702,-229,-701,-227,-693,-201,-705,-196],[8,0,371,416,377,413,452,400,457,416,422,419,372,422],[15,0,-282,472,-278,452,-259,450,-256,450,-261,475,-282,477],[17,0,-244,606,-238,597,-226,588,-216,587,-216,602,-232,614],[16,0,598,378,599,366,624,367,635,368,634,381,626,381],[16,0,-762,-22,-762,-25,-755,-48,-739,-44,-734,-29,-760,-20],[9,0,877,158,879,128,890,128,890,200,879,200,877,170],[14,0,-544,426,-525,425,-504,425,-502,435,-537,440,-544,440],[8,0,424,-373,426,-378,435,-394,456,-386,468,-380,456,-356],[20,1,281,587,282,583,315,574,318,583,283,593],[18,0,505,182,514,172,521,172,522,186,522,200,509,200],[8,0,429,-404,431,-408,447,-409,478,-396,495,-385,491,-373],[14,0,-577,429,-554,427,-550,440,-553,447,-561,448,-576,445],[12,0,590,-51,591,-65,632,-64,633,-59,633,-55,632,-51],[12,0,586,157,587,143,611,144,628,144,628,158],[8,0,-928,14,-923,0,-907,-1,-894,30,-898,34,-920,33],[16,0,359,345,366,338,377,365,378,375,368,377,362,362],[15,0,-652,363,-648,346,-640,343,-638,342,-627,370,-636,372],[16,0,-532,279,-521,277,-515,282,-512,299,-528,302,-532,297],[18,0,545,201,546,173,548,173,558,174,558,201,557,201],[16,0,473,530,478,530,512,538,512,541,484,548,479,548],[18,0,-777,224,-757,221,-748,224,-748,232,-756,233,-775,235],[31,1,250,481,267,480,268,489,268,491,263,491,251,491],[16,0,606,224,609,220,637,221,638,227,614,236,610,234],[16,0,267,-632,286,-651,295,-643,276,-623],[16,0,-193,-469,-192,-472,-162,-475,-162,-469,-165,-464,-190,-460],[14,0,-559,74,-552,72,-547,71,-537,98,-552,102,-556,83],[16,0,-504,214,-492,206,-481,221,-481,232,-485,232,-498,224],[16,0,609,412,615,410,632,410,632,416,616,429,610,429],[18,0,-668,329,-648,315,-647,316,-648,317,-654,342,-661,340],[16,0,-37,583,-30,577,-18,574,-16,595,-28,594,-36,589],[16,0,-368,-536,-367,-549,-352,-548,-341,-546,-344,-535,-350,-535],[12,0,742,-54,743,-63,772,-62,771,-49,754,-49,743,-49],[16,0,419,578,422,573,435,570,437,576,434,592,424,594],[16,0,421,-225,432,-244,441,-241,438,-229,433,-222,426,-218]];

// Landmarks, game metres (gen_depth.py: warp inside the extract, the
// similarity through the parvis and the tower outside it).
const MARK = {
  invalides: [1083, -408],
  ecole: [926, 66],
  unesco: [1151, 113],
  montparnasse: [2125, -19],
  beaugrenelle: [334, 990],
  radio: [-31, 942],
  defense: [-3735, 204],
  arc: [-571, -840],
  pantheon: [2797, -1102],
  sacre: [510, -3265],
};
// The OSM extract's corners: inside it the blocks are real (OUTER, MAP).
const EXTRACT = [
  [33, 1041],
  [1066, 50],
  [95, -963],
  [-939, 30],
];
// Real compass directions on the game plan (+x runs south-east).
const NORTH = [-0.69, -0.72],
  EAST = [0.72, -0.69];
// Centre of the street-wall rows: the middle of the round, on the river.
const C = [105, 48];
// Palais de Chaillot as GARDENS builds it (GARDENS.txt): wing arcs about
// (-70, 48), radius 113..127, 14..80 degrees off -x, roof 20; head
// pavilions x -236..-182, |z - 48| 20..50, 24 high.
const CHAILLOT = { cx: -70, r0: 113, r1: 127, a0: 14, a1: 80, roof: 20, pav: [-236, -182, 20, 50, 24] };

const inPoly = (poly, x, z) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i],
      [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
};

function hull(pts) {
  const p = [...pts].sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [],
    up = [];
  for (const q of p) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
    up.push(q);
  }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

// Drop the corner that cuts the least area until n are left (stays convex).
function reduce(h, n) {
  h = h.slice();
  while (h.length > n) {
    let best = Infinity,
      k = 0;
    for (let i = 0; i < h.length; i++) {
      const a = h[(i + h.length - 1) % h.length],
        b = h[i],
        c = h[(i + 1) % h.length];
      const ar = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
      if (ar < best) [best, k] = [ar, i];
    }
    h.splice(k, 1);
  }
  return h;
}

const polyArea = (p) => {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, z0] = p[i],
      [x1, z1] = p[(i + 1) % p.length];
    a += x0 * z1 - x1 * z0;
  }
  return Math.abs(a) / 2;
};

/** The map's blocks merged into city blocks (buildings that touch). */
function mapBlocks(data) {
  const list = [];
  for (const b of data?.buildings ?? []) {
    const p = b.p;
    if (!p || p.length < 6) continue;
    const pts = [];
    for (let i = 0; i < p.length; i += 2) pts.push([p[i], p[i + 1]]);
    list.push({ pts, h: b.h ?? 16, modern: b.s === "modern", a: polyArea(pts) });
  }
  const parent = list.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const grid = new Map(),
    CELL = 2;
  list.forEach((b, i) => {
    for (const [x, z] of b.pts) {
      const gx = Math.floor(x / CELL),
        gz = Math.floor(z / CELL);
      for (let dx = -1; dx <= 1; dx++)
        for (let dz = -1; dz <= 1; dz++)
          for (const [j, px, pz] of grid.get(`${gx + dx},${gz + dz}`) ?? [])
            if (j !== i && (px - x) ** 2 + (pz - z) ** 2 < 2.6) parent[find(i)] = find(j);
      const key = `${gx},${gz}`;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push([i, x, z]);
    }
  });
  const groups = new Map();
  list.forEach((b, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(b);
  });
  const out = [];
  for (const g of groups.values()) {
    let A = 0,
      H = 0;
    for (const b of g) {
      A += b.a;
      H += b.a * b.h;
    }
    const h = hull(g.flatMap((b) => b.pts));
    if (h.length < 3) continue;
    // A merged block much bigger than its buildings is a hull over a street
    // or a court: keep the members apart then.
    if (g.length > 1 && polyArea(h) > A * 2.2) {
      for (const b of g) out.push({ pts: hull(b.pts), h: b.h, modern: b.modern, a: b.a });
      continue;
    }
    out.push({ pts: h, h: H / A, modern: g.some((b) => b.modern), a: A });
  }
  return out;
}

// ---- Geometry: one indexed buffer -----------------------------------------
// uv = (metres along the wall, metres up); info = (kind, top of the facade,
// seed, lit share). Kinds: 0 Haussmann stone with windows and a mansard
// band, 1 plain (roofs, trees, hills), 2 floodlit (domes, monuments),
// 3 lit colonnade, 4 modern glass.
class Builder {
  constructor() {
    this.pos = [];
    this.uv = [];
    this.col = [];
    this.info = [];
    this.idx = [];
  }
  get n() {
    return this.pos.length / 3;
  }
  v(x, y, z, u, w, c, info) {
    this.pos.push(x, y, z);
    this.uv.push(u, w);
    this.col.push(c[0], c[1], c[2]);
    this.info.push(info[0], info[1], info[2], info[3]);
    return this.n - 1;
  }
  // A triangle wound to face away from `inside` (a point in the solid).
  tri(a, b, c, inside) {
    const P = this.pos;
    const ax = P[a * 3],
      ay = P[a * 3 + 1],
      az = P[a * 3 + 2];
    const e1 = [P[b * 3] - ax, P[b * 3 + 1] - ay, P[b * 3 + 2] - az],
      e2 = [P[c * 3] - ax, P[c * 3 + 1] - ay, P[c * 3 + 2] - az];
    const nx = e1[1] * e2[2] - e1[2] * e2[1],
      ny = e1[2] * e2[0] - e1[0] * e2[2],
      nz = e1[0] * e2[1] - e1[1] * e2[0];
    const cx = (ax + P[b * 3] + P[c * 3]) / 3 - inside[0],
      cy = (ay + P[b * 3 + 1] + P[c * 3 + 1]) / 3 - inside[1],
      cz = (az + P[b * 3 + 2] + P[c * 3 + 2]) / 3 - inside[2];
    if (nx * cx + ny * cy + nz * cz >= 0) this.idx.push(a, b, c);
    else this.idx.push(a, c, b);
  }
  quad(a, b, c, d, inside) {
    this.tri(a, b, c, inside);
    this.tri(a, c, d, inside);
  }
  /** A wall from (ax,az) to (bx,bz), y0..y1, its back towards `inside`. */
  wall(ax, az, bx, bz, y0, y1, u0, col, info, inside, y1b = y1) {
    const L = Math.hypot(bx - ax, bz - az);
    const a = this.v(ax, y0, az, u0, y0, col, info),
      b = this.v(bx, y0, bz, u0 + L, y0, col, info),
      c = this.v(bx, y1b, bz, u0 + L, y1b, col, info),
      d = this.v(ax, y1, az, u0, y1, col, info);
    this.quad(a, b, c, d, inside);
    return L;
  }
  /** A block: walls round a convex outline, optionally a roof cap. */
  prism(pts, y0, y1, col, info, roofCol, cap = true) {
    let cx = 0,
      cz = 0;
    for (const [x, z] of pts) {
      cx += x;
      cz += z;
    }
    cx /= pts.length;
    cz /= pts.length;
    const inside = [cx, (y0 + y1) / 2, cz];
    let u = 0;
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i],
        [bx, bz] = pts[(i + 1) % pts.length];
      u += this.wall(ax, az, bx, bz, y0, y1, u, col, info, inside);
    }
    if (!cap) return;
    const roof = [1, info[1], info[2], 0];
    const first = this.n;
    for (const [x, z] of pts) this.v(x, y1, z, x, z, roofCol, roof);
    for (let i = 1; i < pts.length - 1; i++) this.tri(first, first + i, first + i + 1, [cx, y1 - 1, cz]);
  }
  box(cx, cz, w, d, y0, y1, ang, col, info, roofCol, cap = true) {
    const c = Math.cos(ang),
      s = Math.sin(ang);
    const p = [
      [-w / 2, -d / 2],
      [w / 2, -d / 2],
      [w / 2, d / 2],
      [-w / 2, d / 2],
    ].map(([x, z]) => [cx + x * c - z * s, cz + x * s + z * c]);
    this.prism(p, y0, y1, col, info, roofCol, cap);
  }
  /** A surface of revolution: profile [[r, y], ...] bottom to top. */
  lathe(cx, cz, profile, seg, col, info, rot = 0) {
    const first = this.n;
    for (const [r, y] of profile)
      for (let k = 0; k < seg; k++) {
        const a = rot + (k / seg) * Math.PI * 2;
        this.v(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r, k * r * 0.8, y, col, info);
      }
    for (let j = 0; j < profile.length - 1; j++) {
      const inside = [cx, (profile[j][1] + profile[j + 1][1]) / 2 - 0.01, cz];
      for (let k = 0; k < seg; k++) {
        const a = first + j * seg + k,
          b = first + j * seg + ((k + 1) % seg),
          c = b + seg,
          d = a + seg;
        if (profile[j + 1][0] < 1e-3) this.tri(a, b, d, inside);
        else this.quad(a, b, c, d, inside);
      }
    }
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new T.Float32BufferAttribute(this.col, 3));
    g.setAttribute("info", new T.Float32BufferAttribute(this.info, 4));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

// Same compression in both shaders. The view-space depth z is mapped into
// [S0, S1] far (1/z spacing, like the depth buffer); nearer than D0 the
// point is only scaled by S0/D0 (and dithered out in the fragment shader).
const COMPRESS = /* glsl */ `
  uniform float uFar;
  varying float vZ;
  varying float vDist;
  vec4 depthCompress(vec3 world) {
    vec4 mv = viewMatrix * vec4(world, 1.0);
    float z = -mv.z;
    vZ = z;
    vDist = length(mv.xyz);
    float D0 = uFar * 0.9, S0 = uFar * 0.9865, S1 = uFar * 0.9985;
    float k = z <= D0 ? S0 / D0 : (S0 + (S1 - S0) * (1.0 - D0 / z)) / z;
    mv.xyz *= k;
    return mv;
  }
`;
// Fade in where the street view's own blocks end, ordered 4x4 dither.
const FADE = /* glsl */ `
  uniform float uFar;
  varying float vZ;
  varying float vDist;
  float bayer4(vec2 p) {
    vec2 q = mod(floor(p), 4.0);
    float v = mod(q.x, 2.0) * 8.0 + mod(q.y, 2.0) * 4.0 + mod(floor(q.x / 2.0), 2.0) * 2.0 + mod(floor(q.y / 2.0), 2.0);
    return (v + 0.5) / 16.0;
  }
  float depthFade() {
    return smoothstep(uFar * 0.9, uFar * 0.985, vZ);
  }
  float hazeOf(float d) {
    return 0.22 + 0.66 * (1.0 - exp(-max(d - 150.0, 0.0) / 1500.0));
  }
`;

const VERT = /* glsl */ `
  attribute vec4 info;
  varying vec2 vUv;
  varying vec3 vCol;
  varying vec4 vInfo;
  varying vec3 vN;
  ${COMPRESS}
  void main() {
    vUv = uv;
    vCol = color;
    vInfo = info;
    vN = normal;
    vec4 mv = depthCompress((modelMatrix * vec4(position, 1.0)).xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uFog;
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vCol;
  varying vec4 vInfo;
  varying vec3 vN;
  ${FADE}
  float h21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  // A rectangle mask in a cell's local [0,1]^2, softened by the pixel size.
  float rect(vec2 f, vec4 r, vec2 aa) {
    vec2 a = smoothstep(r.xy - aa, r.xy + aa, f) * (1.0 - smoothstep(r.zw - aa, r.zw + aa, f));
    return a.x * a.y;
  }
  vec3 lamp(float r) {
    // Mostly warm interiors (2700-3200 K), some cool LED, a few dim.
    vec3 warm = mix(vec3(1.0, 0.62, 0.3), vec3(1.0, 0.78, 0.5), fract(r * 7.0));
    return (r > 0.86 ? vec3(0.78, 0.86, 1.0) : warm) * (0.7 + 0.8 * fract(r * 13.0));
  }
  void main() {
    if (depthFade() < bayer4(gl_FragCoord.xy)) discard;
    float kind = vInfo.x, top = vInfo.y, seed = vInfo.z, litShare = vInfo.w;
    vec3 n = normalize(vN);
    // Blue-hour light: cold sky from above, the last warm glow low from the
    // south-west (+z), city glow bouncing up.
    float sky = 0.5 + 0.5 * n.y;
    float west = max(dot(n, normalize(vec3(-0.2, 0.25, 1.0))), 0.0);
    vec3 light = vec3(0.085, 0.105, 0.19) * (0.6 + 0.55 * sky) + vec3(0.3, 0.2, 0.14) * west * 0.3;
    vec3 base = vCol;
    vec3 emit = vec3(0.0);
    vec2 px = fwidth(vUv);
    if (kind < 0.5) {
      // Haussmann: shopfronts, five storeys of tall windows with balcony
      // lines on the second and fifth, zinc mansard with dormers.
      float v = vUv.y, u = vUv.x;
      float far = smoothstep(0.35, 0.9, px.x / 3.1);
      if (v > top - 2.8) {
        base = vec3(0.3, 0.34, 0.4);
        vec2 cell = vec2(floor(u / 3.1), 0.0);
        vec2 f = vec2(fract(u / 3.1), (v - top + 2.8) / 2.8);
        float on = step(h21(cell + seed), litShare * 0.6);
        float w = rect(f, vec4(0.36, 0.2, 0.64, 0.75), px / vec2(3.1, 2.8));
        float r = h21(cell + seed + 3.1);
        emit = mix(w * on * lamp(r) * 0.9, vec3(0.1, 0.07, 0.04) * litShare, far);
        base = mix(base, base * 0.5, w * (1.0 - far));
      } else if (v < 4.4) {
        vec2 cell = vec2(floor(u / 4.2), -1.0);
        vec2 f = vec2(fract(u / 4.2), v / 4.4);
        float w = rect(f, vec4(0.12, 0.06, 0.88, 0.78), px / vec2(4.2, 4.4));
        float on = step(h21(cell + seed), 0.72);
        emit = mix(w * on * vec3(1.0, 0.7, 0.42) * 1.2, vec3(0.3, 0.2, 0.11), far);
        base = mix(base, base * 0.3, w * (1.0 - far));
      } else {
        float fl = floor((v - 4.4) / 3.05);
        vec2 cell = vec2(floor(u / 3.1), fl);
        vec2 f = vec2(fract(u / 3.1), fract((v - 4.4) / 3.05));
        vec2 aa = px / vec2(3.1, 3.05);
        float w = rect(f, vec4(0.3, 0.16, 0.7, 0.8), aa);
        float bal = (abs(fl - 1.0) < 0.5 || abs(fl - 4.0) < 0.5) ? rect(f, vec4(-0.1, 0.1, 1.1, 0.17), aa) : 0.0;
        float r = h21(cell + seed);
        float on = step(r, litShare);
        emit = mix(w * on * lamp(h21(cell + seed + 7.7)) * 0.8, lamp(0.5) * 0.1 * litShare, far);
        base = mix(base, vec3(0.08, 0.09, 0.12), (w + bal * 0.7) * (1.0 - far));
        base = mix(base, base * 0.8, far * 0.3);
      }
    } else if (kind < 1.5) {
      // Plain: nothing to add.
    } else if (kind < 2.5) {
      // Floodlit from below: brighter low down and on the sides facing out.
      float rise = clamp(vUv.y / max(top, 1.0), 0.0, 1.0);
      emit = vCol * (1.15 - 0.45 * rise) * (0.75 + 0.25 * abs(n.y));
      base *= 0.4;
    } else if (kind < 3.5) {
      // Colonnade: warm-lit bays between columns, a plain attic.
      vec2 f = vec2(fract(vUv.x / 4.0), vUv.y / max(top, 1.0));
      vec2 aa = px / vec2(4.0, max(top, 1.0));
      float far = smoothstep(0.3, 0.8, px.x / 4.0);
      float bay = rect(f, vec4(0.3, 0.08, 0.7, 0.78), aa);
      emit = mix(bay * vec3(1.0, 0.72, 0.42) * 1.1, vec3(0.45, 0.32, 0.19), far) + vCol * 0.28;
    } else {
      // Glass slab: ribbon windows, cool and warm offices, some floors dark.
      float fl = floor(vUv.y / 3.4);
      vec2 cell = vec2(floor(vUv.x / 6.0), fl);
      vec2 f = vec2(fract(vUv.x / 6.0), fract(vUv.y / 3.4));
      float far = smoothstep(0.3, 0.8, px.y / 3.4);
      float w = rect(f, vec4(-0.1, 0.25, 1.1, 0.88), px / vec2(6.0, 3.4));
      float r = h21(cell + seed);
      float on = step(r, litShare);
      vec3 c = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.85, 0.62), step(0.6, h21(cell.yy + seed)));
      emit = mix(w * on * c * 0.95, c * 0.3 * litShare, far);
      base = mix(base, vec3(0.06, 0.08, 0.11), w * (1.0 - far));
    }
    vec3 color = base * light;
    float hz = hazeOf(vDist);
    // Haze towards a dimmed fog colour: at blue hour the far city reads
    // darker than the sky low down, its lights still showing.
    color = mix(color, uFog * vec3(0.42, 0.47, 0.6), hz) + emit * (1.0 - 0.72 * hz);
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const PVERT = /* glsl */ `
  attribute vec4 glow; // size m, blink phase (<0 steady), r g packed below
  attribute vec3 tint;
  uniform float uPix;
  uniform float uTime;
  varying vec3 vTint;
  varying float vA;
  ${COMPRESS}
  void main() {
    vec4 mv = depthCompress((modelMatrix * vec4(position, 1.0)).xyz);
    gl_Position = projectionMatrix * mv;
    float s = glow.x * uPix / max(vDist, 1.0);
    float blink = glow.y < 0.0 ? 1.0 : 0.25 + 0.75 * step(0.55, fract(uTime * 0.75 + glow.y));
    gl_PointSize = clamp(s, 1.6, 64.0);
    // Light below a pixel and a half keeps its energy as a dimmer dot.
    vA = blink * min(1.0, s / 1.6) * glow.z;
    vTint = tint;
  }
`;
const PFRAG = /* glsl */ `
  varying vec3 vTint;
  varying float vA;
  ${FADE}
  void main() {
    float f = depthFade();
    if (f < 0.02) discard;
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float d = dot(q, q);
    float k = exp(-d * 5.0) + 0.6 * exp(-d * 28.0);
    if (k < 0.01) discard;
    float hz = hazeOf(vDist);
    gl_FragColor = vec4(vTint * k * vA * f * (1.0 - 0.6 * hz), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const STONE = [0.8, 0.73, 0.6],
  STONE2 = [0.74, 0.69, 0.6],
  ZINC = [0.27, 0.31, 0.37],
  GLASS = [0.32, 0.38, 0.46],
  TREES = [0.05, 0.075, 0.07],
  HILL = [0.07, 0.085, 0.1],
  GOLD = [1.0, 0.66, 0.24],
  FLOOD = [0.95, 0.76, 0.52],
  WHITE = [0.95, 0.92, 0.86];

/**
 * Builds the depth layer. Returns { root, mesh, lights, stats,
 * update(dt, camera, dino) }. Two draws; static geometry, no footprints.
 */
export function buildDepth(scene, mobile = false) {
  let seed = 37;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const B = new Builder();
  // Lights: position, glow (size, blink, strength, 0), tint.
  const lp = [],
    lg = [],
    lt = [];
  const light = (x, y, z, size, tint, strength = 1, blink = -1) => {
    lp.push(x, y, z);
    lg.push(size, blink, strength, 0);
    lt.push(tint[0], tint[1], tint[2]);
  };
  const SODIUM = [1.0, 0.62, 0.3],
    LED = [0.95, 0.9, 0.8],
    RED = [1.0, 0.12, 0.08];
  const facade = (lit, top) => [0, top, rnd() * 50, lit];
  const tone = (c, k = 0.06) => {
    const t = 1 + (rnd() - 0.5) * k * 2;
    return [c[0] * t, c[1] * t, c[2] * (t + (rnd() - 0.5) * k)];
  };
  // Lamps along an outline's edges, a few metres out (the avenue).
  const lampsAlong = (pts, step, budget) => {
    let cx = 0,
      cz = 0;
    for (const [x, z] of pts) {
      cx += x;
      cz += z;
    }
    cx /= pts.length;
    cz /= pts.length;
    let n = 0;
    for (let i = 0; i < pts.length && n < budget; i++) {
      const [ax, az] = pts[i],
        [bx, bz] = pts[(i + 1) % pts.length];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < step) continue;
      let nx = -(bz - az) / L,
        nz = (bx - ax) / L;
      if (nx * ((ax + bx) / 2 - cx) + nz * ((az + bz) / 2 - cz) < 0) [nx, nz] = [-nx, -nz];
      for (let t = step / 2; t < L && n < budget; t += step, n++)
        light(ax + ((bx - ax) * t) / L + nx * 4, 4.6, az + ((bz - az) * t) / L + nz * 4, 1.6, SODIUM, 0.9);
    }
  };

  // Draw order: far to near, so a near layer wins depth ties in the thin
  // shell (the depth test is less-or-equal).
  // ---- Hills: Saint-Cloud, Meudon, the Bois de Boulogne -----------------
  {
    const R = 3800,
      a0 = (62 * Math.PI) / 180,
      a1 = (150 * Math.PI) / 180,
      n = mobile ? 26 : 36;
    let prev = null,
      u = 0;
    const inside = [C[0], 0, C[1]];
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      // Higher to the south (Meudon, Saint-Cloud), lower over the Bois.
      const t = i / n;
      const h = 55 + 45 * Math.sin(t * Math.PI * 0.9) + 14 * Math.sin(i * 1.7) + 8 * Math.sin(i * 3.9);
      const x = C[0] + Math.cos(a) * R,
        z = C[1] + Math.sin(a) * R;
      // The ridge faces the round: its "inside" is further out.
      if (prev) u += B.wall(prev[0], prev[1], x, z, -6, prev[2], u, HILL, [1, 0, 0, 0], [C[0] + Math.cos(a) * R * 2, 0, C[1] + Math.sin(a) * R * 2], h);
      prev = [x, z, h];
      // Suburb lights on the slopes.
      if (i % 2 === 0) for (let k = 0; k < 3; k++) light(x + (rnd() - 0.5) * 120, h * (0.2 + 0.6 * rnd()), z + (rnd() - 0.5) * 120, 9, k ? SODIUM : LED, 0.55);
    }
  }
  // ---- La Defense on the north-west horizon, behind Chaillot -----------
  {
    const [dx, dz] = MARK.defense;
    for (let i = 0; i < (mobile ? 7 : 11); i++) {
      const x = dx + (rnd() - 0.5) * 260,
        z = dz + (i - 5) * 52 + (rnd() - 0.5) * 30;
      const h = 55 + rnd() * 55;
      B.box(x, z, 26 + rnd() * 16, 22 + rnd() * 10, -4, h, rnd() * 1.5, GLASS, [4, h, rnd() * 50, 0.45], ZINC, false);
      if (i % 3 === 0) light(x, h + 1, z, 7, RED, 1, rnd());
    }
    // La Grande Arche: a hollow cube on the axis.
    const ax = dx - 160,
      az = dz,
      s = 52;
    B.box(ax, az - s / 2 + 5, 14, 10, -4, s, 0, WHITE, [2, s, 0, 0], WHITE, false);
    B.box(ax, az + s / 2 - 5, 14, 10, -4, s, 0, WHITE, [2, s, 0, 0], WHITE, false);
    B.box(ax, az, 14, s, s - 8, s, 0, WHITE, [2, s, 0, 0], WHITE, false);
  }
  // ---- Sacre-Coeur on Montmartre, far to the north-east ----------------
  {
    const [x, z] = MARK.sacre;
    B.lathe(x, z, [[420, -4], [300, 22], [160, 38], [40, 44], [0, 45]], mobile ? 8 : 10, HILL, [1, 0, 0, 0]);
    B.box(x, z, 34, 24, 40, 58, 0.6, WHITE, [2, 70, 0, 0], WHITE, false);
    B.lathe(x, z, [[8, 58], [8, 64], [6.5, 70], [3, 74], [0, 76]], 8, WHITE, [2, 76, 0, 0]);
    light(x, 74, z, 26, LED, 0.7);
  }
  // ---- Street walls past the extract: two rows of Haussmann frontage ----
  // Each segment faces the round, wall + zinc mansard sloping back, the
  // roof line stepped block by block; street openings show the row behind.
  const rowsOf = [
    { R: 1700, w: mobile ? 80 : 62, hBase: 14, gap: 0.1 },
    { R: 1160, w: mobile ? 46 : 36, hBase: 13, gap: 0.14 },
  ];
  for (const row of rowsOf) {
    const step = row.w / row.R;
    let u = 0;
    for (let a = 0; a < Math.PI * 2; a += step) {
      const a2 = a + step;
      const x0 = C[0] + Math.cos(a) * row.R,
        z0 = C[1] + Math.sin(a) * row.R,
        x1 = C[0] + Math.cos(a2) * row.R,
        z1 = C[1] + Math.sin(a2) * row.R;
      const mx = (x0 + x1) / 2,
        mz = (z0 + z1) / 2;
      // The Seine runs on upstream and downstream; the extract is real.
      if (Math.abs(mx - 105) < 95) continue;
      if (inPoly(EXTRACT, mx, mz)) continue;
      if (rnd() < row.gap) continue;
      // Sector character: Passy and the Etoile on their hill to the north
      // (-x -z), Grenelle's slabs to the south-west (+z), the 7th's even
      // cornices to the east (+x).
      const north = mx < 0 && mz < 48,
        grenelle = mz > 600 && mx > -300 && mx < 900;
      const lift = north ? 6 + 10 * Math.min(1, -mz / 1500) : 0;
      let h = row.hBase + rnd() * 4 + lift;
      const modern = grenelle && rnd() < 0.35;
      if (modern) h += 10 + rnd() * 16;
      const inside = [C[0] + Math.cos(a + step / 2) * (row.R + 50), 0, C[1] + Math.sin(a + step / 2) * (row.R + 50)];
      const info = modern ? [4, h, rnd() * 50, 0.4] : facade(0.32 + rnd() * 0.22, h + 3);
      const col = modern ? GLASS : tone(STONE);
      if (modern) {
        B.wall(x0, z0, x1, z1, -4, h, u, col, info, inside);
      } else {
        // Wall up to the cornice; the mansard leans back 2.4 m over 3 m.
        const top = h + 3;
        const infoW = [0, top + 50, info[2], info[3]];
        B.wall(x0, z0, x1, z1, -4, h, u, col, infoW, inside);
        const bx = Math.cos(a + step / 2) * 2.4,
          bz = Math.sin(a + step / 2) * 2.4;
        const m = [0, top, info[2], info[3]];
        const p = B.n;
        B.v(x0, h, z0, u, h, ZINC, m);
        B.v(x1, h, z1, u + row.w, h, ZINC, m);
        B.v(x1 + bx, top, z1 + bz, u + row.w, top, ZINC, m);
        B.v(x0 + bx, top, z0 + bz, u, top, ZINC, m);
        B.quad(p, p + 1, p + 2, p + 3, inside);
      }
      u += row.w;
      // Avenue lamps at the foot.
      if (rnd() < (mobile ? 0.5 : 0.8)) {
        const t = rnd();
        light(x0 + (x1 - x0) * t - Math.cos(a) * 6, 4.5, z0 + (z1 - z0) * t - Math.sin(a) * 6, 2.2, SODIUM, 0.9);
      }
    }
  }
  // ---- Montparnasse, Pantheon, Invalides, Ecole Militaire, UNESCO -------
  {
    const [x, z] = MARK.montparnasse;
    B.box(x, z, 36, 22, -4, 96, 0.35, GLASS, [4, 96, 3.3, 0.35], ZINC, true);
    for (const [ox, oz] of [[-14, -8], [14, 8], [-14, 8], [14, -8]]) light(x + ox, 97, z + oz, 4, RED, 1, rnd());
  }
  {
    const [x, z] = MARK.pantheon;
    B.box(x, z, 60, 80, -4, 18, -0.75, FLOOD, [2, 18, 0, 0], ZINC, true);
    B.lathe(x, z, [[11, 18], [11, 30], [10, 33], [7.5, 38], [3, 41], [1.6, 43], [0, 46]], 10, FLOOD, [2, 46, 0, 0]);
    light(x, 34, z, 30, [1.0, 0.8, 0.55], 0.6);
  }
  {
    // Hotel des Invalides: the long courtyard front faces north (the
    // esplanade), the Dome church stands behind it to the south.
    const [x, z] = MARK.invalides;
    const ang = Math.atan2(EAST[1], EAST[0]);
    const hx = x + NORTH[0] * 95,
      hz = z + NORTH[1] * 95;
    B.box(hx, hz, 135, 110, -4, 14, ang, tone(STONE2), facade(0.25, 14), ZINC, true);
    B.box(x, z, 42, 42, -4, 16, ang, FLOOD, [2, 16, 0, 0], ZINC, true);
    // Drum, gilded dome with its ribs lit, lantern and spire (107 m real).
    B.lathe(x, z, [[11, 16], [11, 26], [9.6, 27], [9.6, 30]], 12, FLOOD, [2, 30, 0, 0]);
    B.lathe(x, z, [[9.6, 30], [9.2, 33], [8, 36.5], [6, 39.5], [3.4, 41.6], [2, 42.2]], 12, GOLD, [2, 46, 0, 0]);
    B.lathe(x, z, [[2, 42.2], [2, 45], [1.2, 46], [0.25, 50], [0, 51]], 6, GOLD, [2, 46, 0, 0]);
    light(x, 37, z, 36, [1.0, 0.72, 0.32], 0.85);
    light(x, 47, z, 8, [1.0, 0.85, 0.5], 1);
  }
  {
    // Ecole Militaire closes the Champ de Mars: the central pavilion's
    // square dome on the axis, lit colonnade, long wings either side.
    const [x, z] = MARK.ecole;
    B.box(x + 10, z, 22, 34, -4, 19, 0, FLOOD, [3, 19, 0, 0], ZINC, true);
    B.lathe(x + 10, z, [[13, 19], [11, 24], [7, 29], [1.5, 31.5], [0, 33]], 4, ZINC, [1, 33, 0, 0], Math.PI / 4);
    light(x + 2, 12, z, 32, [1.0, 0.75, 0.45], 0.45);
    for (const s of [-1, 1]) {
      B.box(x + 14, z + s * 70, 18, 106, -4, 13, 0, tone(STONE), facade(0.3, 13), ZINC, true);
      B.box(x + 12, z + s * 128, 22, 16, -4, 16, 0, FLOOD, [3, 16, 0, 0], ZINC, true);
      for (let k = 0; k < 6; k++) light(x - 8, 4.5, z + s * (22 + k * 22), 2.4, SODIUM, 0.9);
    }
    // The Champ's allees run on to it: bare plane trees in winter, read at
    // this distance as their strings of white lights, and the lanterns.
    for (const tz of [-2, 8, 88, 98])
      for (let tx = 466; tx <= x - 16; tx += 9.6) {
        const n = mobile ? 1 : 3;
        for (let k = 0; k < n; k++) light(tx + (rnd() - 0.5) * 3, 6 + rnd() * 7, tz + (rnd() - 0.5) * 3, 0.9, LED, 0.75);
        if (tz === 8 || tz === 88) if (Math.round((tx - 466) / 9.6) % 2 === 0) light(tx, 4.4, tz + (tz < 48 ? -5 : 5), 1.7, SODIUM, 0.9);
      }
    const [ux, uz] = MARK.unesco;
    B.box(ux, uz - 40, 70, 16, -4, 17, 0.5, GLASS, [4, 17, 7.1, 0.5], ZINC, true);
    B.box(ux, uz + 40, 70, 16, -4, 17, -0.5, GLASS, [4, 17, 8.3, 0.5], ZINC, true);
  }
  // ---- Front de Seine towers (Beaugrenelle) and the Radio tower --------
  {
    const [x, z] = MARK.beaugrenelle;
    for (let i = 0; i < (mobile ? 8 : 12); i++) {
      const tx = x + (i % 4) * 62 - 90 + (rnd() - 0.5) * 20,
        tz = z + Math.floor(i / 4) * 70 - 60 + (rnd() - 0.5) * 20;
      const h = 38 + rnd() * 10;
      B.box(tx, tz, 22, 20, -4, h, 0.4 + rnd() * 0.3, GLASS, [4, h, rnd() * 50, 0.5], ZINC, true);
      if (i % 2 === 0) light(tx, h + 1, tz, 3.5, RED, 1, rnd());
    }
    const [rx, rz] = MARK.radio;
    B.box(rx, rz, 20, 20, -4, 32, 0, WHITE, [4, 32, 2.2, 0.55], ZINC, true);
    light(rx, 33, rz, 3.5, RED, 1, 0.3);
  }
  // ---- Arc de Triomphe at the Etoile, floodlit ---------------------------
  {
    const [x, z] = MARK.arc;
    const ang = Math.atan2(NORTH[1], NORTH[0]) + 0.35;
    const c = Math.cos(ang),
      s = Math.sin(ang);
    const at = (lx, lz) => [x + lx * c - lz * s, z + lx * s + lz * c];
    for (const side of [-1, 1]) {
      const [px, pz] = at(0, side * 7.5);
      B.box(px, pz, 11, 8, 6, 20, ang, FLOOD, [2, 26, 0, 0], ZINC, false);
    }
    const [tx, tz] = at(0, 0);
    B.box(tx, tz, 11, 23, 20, 26, ang, FLOOD, [2, 26, 0, 0], ZINC, true);
    light(tx, 18, tz, 22, [1.0, 0.8, 0.55], 0.6);
  }
  // ---- OSM blocks beyond the map's reach ---------------------------------
  const outerBudget = mobile ? 3600 : 5400;
  let used = 0;
  const outerAll = OUTER.map((r) => {
    const pts = [];
    for (let i = 2; i < r.length; i += 2) pts.push([r[i], r[i + 1]]);
    return { h: r[0], modern: r[1] === 1, pts, d: Math.hypot(pts[0][0] - C[0], pts[0][1] - C[1]) };
  });
  const outer = [];
  for (const b of outerAll) {
    const cost = b.pts.length * 6;
    if (used + cost > outerBudget) continue;
    used += cost;
    outer.push(b);
  }
  outer.sort((a, b) => b.d - a.d);
  for (const b of outer) {
    const info = b.modern ? [4, b.h, rnd() * 50, 0.45] : facade(0.3 + rnd() * 0.25, b.h);
    B.prism(b.pts, -4, b.h, b.modern ? GLASS : tone(STONE), info, ZINC, false);
    if (!mobile || rnd() < 0.6) lampsAlong(b.pts, 30, 3);
  }
  // ---- Palais de Chaillot, for the view back from the Champ -------------
  {
    const { cx, r0, r1, a0, a1, roof, pav } = CHAILLOT;
    const seg = mobile ? 6 : 9;
    for (const s of [-1, 1]) {
      let u = 0;
      for (let i = 0; i < seg; i++) {
        const p0 = ((a0 + ((a1 - a0) * i) / seg) * Math.PI) / 180,
          p1 = ((a0 + ((a1 - a0) * (i + 1)) / seg) * Math.PI) / 180;
        const P = (phi, r) => [cx - r * Math.cos(phi), 48 + s * r * Math.sin(phi)];
        const [ix0, iz0] = P(p0, r0),
          [ix1, iz1] = P(p1, r0),
          [ox0, oz0] = P(p0, r1),
          [ox1, oz1] = P(p1, r1);
        const mid = P((p0 + p1) / 2, (r0 + r1) / 2);
        const inside = [mid[0], roof / 2, mid[1]];
        // Inner face: the lit colonnade over the gardens; outer: windows.
        u += B.wall(ix0, iz0, ix1, iz1, 0, roof, u, FLOOD, [3, roof, 0, 0], inside);
        B.wall(ox0, oz0, ox1, oz1, 0, roof, u, tone(STONE), [0, roof + 40, rnd() * 50, 0.25], inside);
        const q = B.n,
          rf = [1, 0, 0, 0];
        B.v(ix0, roof, iz0, 0, 0, STONE2, rf);
        B.v(ix1, roof, iz1, 0, 0, STONE2, rf);
        B.v(ox1, roof, oz1, 0, 0, STONE2, rf);
        B.v(ox0, roof, oz0, 0, 0, STONE2, rf);
        B.quad(q, q + 1, q + 2, q + 3, [mid[0], roof - 1, mid[1]]);
        light((ix0 + ix1) / 2, 2.5, (iz0 + iz1) / 2, 3, SODIUM, 0.6);
      }
      // Head pavilion on the parvis (y 11), its end towards the Seine.
      const [x0, x1, v0, v1, ph] = pav;
      const pts = [
        [x0, 48 + s * v0],
        [x1, 48 + s * v0],
        [x1, 48 + s * v1],
        [x0, 48 + s * v1],
      ];
      B.prism(pts, 0, ph, FLOOD, [3, ph, 0, 0], STONE2, true);
    }
  }
  // ---- Stand-ins for the map's own blocks --------------------------------
  const inner = mapBlocks(MAP);
  const innerBudget = mobile ? 5200 : 7000;
  used = 0;
  inner.sort((a, b) => b.a * b.h - a.a * a.h);
  const innerKept = [];
  for (const b of inner) {
    const pts = reduce(b.pts, b.a > 1500 ? 6 : b.a > 300 ? 5 : 4);
    const cost = (pts.length * 3 - 2) * 3;
    if (used + cost > innerBudget) continue;
    used += cost;
    innerKept.push({ ...b, pts, d: Math.hypot(pts[0][0] - C[0], pts[0][1] - C[1]) });
  }
  innerKept.sort((a, b) => b.d - a.d);
  for (const b of innerKept) {
    // The map's mansard is part of h; its band sits in the top 2.8 m.
    const info = b.modern ? [4, b.h, rnd() * 50, 0.45] : [0, b.h, rnd() * 50, 0.3 + rnd() * 0.25];
    B.prism(b.pts, -2, b.h, b.modern ? GLASS : tone(STONE), info, ZINC, true);
  }

  const geo = B.geometry();
  const uniforms = {
    uFar: { value: 228 },
    uFog: { value: new T.Color(0x23305a) },
    uTime: { value: 0 },
    uPix: { value: 800 },
  };
  const mat = new T.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    vertexColors: true,
    fog: false,
    lights: false,
  });
  const mesh = new T.Mesh(geo, mat);
  mesh.name = "paris-depth";
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = -2;

  const pgeo = new T.BufferGeometry();
  pgeo.setAttribute("position", new T.Float32BufferAttribute(lp, 3));
  pgeo.setAttribute("glow", new T.Float32BufferAttribute(lg, 4));
  pgeo.setAttribute("tint", new T.Float32BufferAttribute(lt, 3));
  const pmat = new T.ShaderMaterial({
    uniforms,
    vertexShader: PVERT,
    fragmentShader: PFRAG,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    fog: false,
    lights: false,
  });
  const lights = new T.Points(pgeo, pmat);
  lights.name = "paris-depth-lights";
  lights.frustumCulled = false;
  lights.matrixAutoUpdate = false;

  const root = new T.Group();
  root.name = "paris-depth-root";
  root.add(mesh, lights);
  scene.add(root);

  // Uniforms from the camera that actually draws (street, opening, QA).
  const size = new T.Vector2();
  mesh.onBeforeRender = (renderer, sc, camera) => {
    uniforms.uFar.value = camera.far;
    if (sc.fog?.color) uniforms.uFog.value.copy(sc.fog.color);
    renderer.getDrawingBufferSize(size);
    const fov = camera.isPerspectiveCamera ? camera.getEffectiveFOV() : 50;
    uniforms.uPix.value = size.y / (2 * Math.tan((fov * Math.PI) / 360));
  };
  lights.onBeforeRender = mesh.onBeforeRender;

  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)");
  function update(dt) {
    // Beacons blink; with reduced motion they hold steady (time frozen).
    if (!reduced?.matches) uniforms.uTime.value += Math.min(dt, 0.1);
  }
  const stats = {
    indices: geo.index.count,
    lights: lp.length / 3,
    outer: outer.length,
    inner: innerKept.length,
  };
  return { root, mesh, lights, stats, update };
}
