import { t } from "./i18n.js"; // PLAYER-21 WORLD
import { translateAudio } from "./sound.js"; // PLAYER-21 WORLD: audio labels
import { plantStreetTrees } from "./street-trees.js";
import { pageMap } from "./site-url.js"; // LANG-URL: ?map=, London by default
import { makeVeterinaryVan } from "./veterinary-van.js";
import { createDemolition } from "./demolition.js";
import { makeTyrannosaur, SLEEP_IMPACT } from "./dinosaur.js";
import { buildCity, PLAY_RADIUS, LONDON } from "./city.js";
// GAMER-1 G1: city.js publishes the walkable floor of the dry basins.
import * as cityGround from "./city.js";
import yerevanMap from "./map-data.json";
// LONDON29 WORLD: ?map=london draws Westminster (london-city.js, the hero
// builders and the warped OSM blocks in london-map.json) instead.
import londonMap from "./london-map.json";
import { buildLondon, londonAtmosphere } from "./london-city.js";
import { setSnow } from "./shading.js";
// Paris DC35 CORE: ?map=paris draws the Trocadéro to Champ de Mars axis.
// WORLD's paris-map.json and paris-city.js load through eager globs, so a
// tree without them yet still boots (on Yerevan's data, without Paris).
import { PARIS, RIVER_MAP } from "./london-physics.js";
const parisMap = PARIS ? Object.values(import.meta.glob("./paris-map.json", { eager: true, import: "default" }))[0] : null;
const parisCity = PARIS ? Object.values(import.meta.glob("./paris-city.js", { eager: true }))[0] : null;
// DC43 CORE: ?map=dubai draws Downtown Dubai. WORLD's city.js publishes
// DUBAI and dubai-layout.js the map and the floor (y 0 streets, the y 3 Mall
// and Souk terrace with its aprons, the y 3 bridge). The five lane builders
// each return { update(dt, time, camera) }. Read through the namespace so a
// city.js without DUBAI yet still boots.
import * as dubaiLayout from "./dubai-layout.js";
import { buildGround as buildDubaiGround } from "./dubai-ground.js";
import { buildHeroes as buildDubaiHeroes } from "./dubai-heroes.js";
import { buildLake as buildDubaiLake } from "./dubai-lake.js";
import { buildLife as buildDubaiLife } from "./dubai-life.js";
import { buildTraffic as buildDubaiTraffic } from "./dubai-traffic.js";
import { emitStomp } from "./civil-contact.js";
import { batchStatic as batchDubaiStatic } from "./dubai-batch.js";
const DUBAI =
  cityGround.DUBAI ??
  (pageMap() === "dubai");
// Any map that is not Yerevan: no Yerevan searchlights, New Year tree,
// street life, park trees or parked cars.
const FOREIGN = RIVER_MAP || DUBAI;
// Maps whose opening and lobby frame a hero tower over the dinosaur.
const HERO_MAP = PARIS || DUBAI;
const dubaiGround = DUBAI && typeof dubaiLayout.groundAt === "function" ? dubaiLayout.groundAt : null;
const mapData = DUBAI && dubaiLayout.dubaiMap ? dubaiLayout.dubaiMap : LONDON ? londonMap : (parisMap ?? yerevanMap);
// Paris DC35 CORE: GARDENS' walkable terrain (paris-gardens.js height(x, z),
// metres above the street; 0 elsewhere and until the module lands). Lifts
// the dinosaur, the crews, the rollers and the camera.
let parisTerrain = null;
// DC36 INTEGRATE: London's County Hall steps (london-steps.js stepHeight(x,
// z), metres above the street; 0 elsewhere). An eager glob, so a tree
// without the file still boots.
const londonSteps = LONDON
  ? Object.values(import.meta.glob("./london-steps.js", { eager: true }))[0]?.stepHeight
  : null;
export function groundAt(x, z) {
  if (DUBAI) {
    if (!dubaiGround) return 0;
    // DC51 WATER: Burj Lake's swimmer is measured from street level, also
    // where the lake reaches into the Mall/Souk terrace box (y 3).
    if (dubaiLayout.inLake?.(x, z)) return 0;
    const h = dubaiGround(x, z);
    return Number.isFinite(h) ? h : 0;
  }
  if (LONDON) {
    const h = typeof londonSteps === "function" ? londonSteps(x, z) : 0;
    return Number.isFinite(h) ? h : 0;
  }
  if (!parisTerrain) return 0;
  const h = parisTerrain(x, z);
  return Number.isFinite(h) ? h : 0;
}
// Paris DC35 CORE: winter blue hour over the Seine, about 17:20 in
// mid-December (sunset ~16:55 at bearing ~233 degrees). The axis is local +x
// (Trocadéro to the tower, real bearing ~133), +z real south-west, so the
// last light lies low toward +z. Clear and dry: deep blue overhead, a hazy
// violet blue at the horizon, a faint lift to the south-west, a thin warm
// glow off the city. Equirectangular: u = atan2(z, x) / 2pi + 0.5, so
// +x (the tower, the opening view) is u 0.5 and +z is u 0.75.
// Paris DC35 SKY: matched to the Sortiraparis photos of Dec 14 2026 (the
// Trocadéro at blue hour): one deep, saturated blue from the zenith down,
// lifting only slightly to a hazy violet blue at the horizon, no pale or
// brown band. Colours sit a step darker than the photos because ACES at
// exposure 1.14 lifts them on screen. Soft cloud banks (elliptical puffs,
// lit violet from below, darker above) give depth instead of hard streaks,
// and a hazy line of distant roofs, trees and the Montparnasse block with
// pin lights rests on the horizon. All painted once into the one texture:
// no geometry, no extra draws.
function blueHourSky() {
  const W = 1024,
    H = 512,
    HZ = H / 2;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#060f34");
  sky.addColorStop(0.18, "#09174a");
  sky.addColorStop(0.32, "#0f2262");
  sky.addColorStop(0.41, "#183076");
  sky.addColorStop(0.465, "#22397f");
  sky.addColorStop(0.49, "#2c4085");
  sky.addColorStop(0.5, "#30427f");
  sky.addColorStop(0.51, "#1f2a58");
  sky.addColorStop(0.58, "#171e40");
  sky.addColorStop(1, "#10152c");
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  let seed = 11;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // An elliptical soft glow (flattened radial gradient), drawn three times a
  // width apart so the wrap seam never cuts one.
  const puff = (x, y, rx, ry, col, a) => {
    for (const off of [-W, 0, W]) {
      if (x + off + rx < 0 || x + off - rx > W) continue;
      g.save();
      g.translate(x + off, y);
      g.scale(1, ry / rx);
      const r = g.createRadialGradient(0, 0, 0, 0, 0, rx);
      r.addColorStop(0, `rgba(${col},${a})`);
      r.addColorStop(0.55, `rgba(${col},${a * 0.45})`);
      r.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = r;
      g.fillRect(-rx, -rx, 2 * rx, 2 * rx);
      g.restore();
    }
  };
  // Haze over the city: a violet blue lift just above the horizon all round,
  // a touch warmer toward the last light (south-west, u 0.75) and behind the
  // tower and the Left Bank (u 0.5).
  for (let i = 0; i < 14; i++) puff((i / 14) * W, HZ - 6, 150, 30, "78,88,160", 0.3);
  puff(0.75 * W, HZ - 6, 230, 30, "140,110,160", 0.22);
  puff(0.5 * W, HZ - 4, 170, 18, "120,100,150", 0.16);
  // Soft cloud banks: a darker top then a lit violet underside, a little
  // lower, so each bank has body. Thinner and fewer high up.
  for (let i = 0; i < 46; i++) {
    const y = 140 + Math.pow(rand(), 0.7) * 85,
      x = rand() * W,
      rx = 50 + rand() * 120,
      ry = rx * (0.1 + rand() * 0.08),
      k = (y - 140) / 85;
    puff(x, y - ry * 0.35, rx, ry, "6,12,40", 0.05 + rand() * 0.05);
    puff(x + rx * 0.1, y + ry * 0.25, rx * 0.85, ry * 0.7, "96,96,170", (0.04 + rand() * 0.06) * (0.5 + k));
  }
  // The first stars, faint and only near the zenith.
  for (let i = 0; i < 70; i++) {
    const y = rand() * 120,
      x = rand() * W;
    g.fillStyle = `rgba(220,228,255,${(0.15 + rand() * 0.35) * (1 - y / 120)})`;
    g.fillRect(x, y, 1, 1);
  }
  // Distant rooftops on the horizon, ~1 to 2 degrees tall (1 px ~ 0.35
  // degree), hazy blue rather than black, with lit windows and lamps.
  const roofs = g.createLinearGradient(0, HZ - 12, 0, HZ + 2);
  roofs.addColorStop(0, "#2a3672");
  roofs.addColorStop(1, "#182049");
  g.fillStyle = roofs;
  const lights = [];
  const shape = (x, draw) => {
    for (const off of [-W, 0, W]) {
      g.save();
      g.translate(off, 0);
      g.beginPath();
      draw(x);
      g.fill();
      g.restore();
    }
  };
  for (let x = 0; x < W; ) {
    const r = rand();
    if (r < 0.28) {
      // A clump of bare trees: overlapping rounded crowns.
      const w = 6 + rand() * 12,
        h = 2 + rand() * 2.5;
      const lift = [];
      for (let t = 0; t < w; t += 3) lift.push(rand() * 1.5);
      shape(x, (x0) => {
        lift.forEach((l, j) => {
          g.moveTo(x0 + j * 3 + 4.1, HZ - h + l);
          g.ellipse(x0 + j * 3 + 1.5, HZ - h + l, 2.6, h, 0, 0, Math.PI * 2);
        });
        g.rect(x0, HZ - h * 0.6, w, h * 0.6 + 2);
      });
      x += w;
    } else {
      // A Haussmann block: flat cornice, mansard slope, a chimney now and then.
      const w = 4 + rand() * 14,
        h = 1.5 + rand() * 2.5,
        m = Math.min(1.5, w * 0.15);
      shape(x, (x0) => {
        g.moveTo(x0, HZ + 2);
        g.lineTo(x0, HZ - h);
        g.lineTo(x0 + m, HZ - h - 1.2);
        g.lineTo(x0 + w - m, HZ - h - 1.2);
        g.lineTo(x0 + w, HZ - h);
        g.lineTo(x0 + w, HZ + 2);
        g.closePath();
      });
      if (rand() < 0.35) {
        const cx = x + rand() * (w - 1);
        shape(cx, (x0) => g.rect(x0, HZ - h - 2.2, 0.9, 1.2));
      }
      for (let n = Math.floor(w / 4); n > 0; n--) if (rand() < 0.6) lights.push([x + rand() * w, HZ - rand() * h]);
      x += w + (rand() < 0.2 ? rand() * 4 : 0);
    }
  }
  // Tour Montparnasse, seen far behind the tower from the Trocadéro.
  shape(0.507 * W, (x0) => g.rect(x0, HZ - 8, 3, 10));
  // The far roofs fade into the haze, strongest at their base.
  const veil = g.createLinearGradient(0, HZ - 14, 0, HZ + 3);
  veil.addColorStop(0, "rgba(48,62,120,0)");
  veil.addColorStop(1, "rgba(48,62,120,0.45)");
  g.fillStyle = veil;
  g.fillRect(0, HZ - 14, W, 17);
  // Pin lights: warm sodium windows, a few cool white street lamps.
  for (const [x, y] of lights) {
    g.fillStyle = rand() < 0.8 ? `rgba(255,196,120,${0.45 + rand() * 0.45})` : `rgba(225,235,255,${0.5 + rand() * 0.4})`;
    for (const off of [-W, 0, W]) g.fillRect(x + off, y, 1, 1);
  }
  // A thin warm city glow hugging the roofline.
  for (let i = 0; i < 10; i++) puff((i / 10) * W + rand() * 40, HZ - 2, 90 + rand() * 60, 7, "255,176,120", 0.07 + rand() * 0.05);
  const tex = new T.CanvasTexture(c);
  tex.mapping = T.EquirectangularReflectionMapping;
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}
function parisAtmosphere({ scene, renderer, sun, hemi, fill }) {
  const sky = blueHourSky();
  scene.background = sky;
  scene.environment = sky;
  scene.backgroundIntensity = 1;
  scene.environmentIntensity = 0.8;
  // Key: the warm floodlit city from high up (cast shadows), a touch of
  // gold so limestone and the dinosaur read warm against the blue.
  sun.color.setRGB(1.0, 0.86, 0.68, T.SRGBColorSpace);
  sun.intensity = 1.75;
  // Fill: blue sky light above, warm bounce from lit paving below; bright
  // enough that phones without post-processing keep every façade readable.
  hemi.color.setRGB(0.52, 0.62, 0.92, T.SRGBColorSpace);
  hemi.groundColor.setRGB(0.7, 0.55, 0.4, T.SRGBColorSpace);
  hemi.intensity = 1.55;
  if (fill) {
    fill.color.setRGB(0.74, 0.82, 1.0, T.SRGBColorSpace);
    fill.intensity = 0.95;
  }
  // The far blocks fade into the blue band just above the horizon.
  scene.fog.color.setRGB(0.25, 0.32, 0.5, T.SRGBColorSpace);
  renderer.toneMappingExposure = 1.14;
  // Dry streets and paving: no rain sheen, a soft one from the lamps.
  for (const name of ["city-streets", "city-ground"]) {
    const m = scene.getObjectByName(name)?.material;
    if (!m) continue;
    m.roughness = name === "city-streets" ? 0.78 : 0.88;
    m.envMapIntensity = name === "city-streets" ? 1.1 : 0.7;
    m.needsUpdate = true;
  }
  return sky;
}
// DC43 Downtown Dubai's sunset sky, painted once (no geometry, no draws).
// u = atan2(z, x) / 2pi + 0.5 as blueHourSky. The sun sits just under the
// horizon a little south of west (DUBAI_SUN, placed in render()).
const DUBAI_SUN = { x: -100, y: 34, z: 20 },
  DUBAI_SUN_U = Math.atan2(DUBAI_SUN.z, DUBAI_SUN.x) / (2 * Math.PI) + 0.5;
// DC43 FRAME R1: matched to ref.png (sunset seen from the east): a clear
// twilight blue from the zenith, easing through a soft lilac grey into a
// luminous gold band on the horizon, brightest in the west behind the tower.
// No painted skyline or streaks: the real towers (HEROES) stand against it.
// Below the horizon the texture is the gold haze the fog fades into, so the
// floor's far edge and any gap read as distant haze, never a void.
const DUBAI_HAZE = "#e7b78c";
function sunsetSky() {
  const W = 1024,
    H = 512,
    HZ = H / 2;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#14234a");
  sky.addColorStop(0.14, "#223a6c");
  sky.addColorStop(0.27, "#3f5f93");
  sky.addColorStop(0.36, "#7186ad");
  sky.addColorStop(0.42, "#b3a7b0");
  sky.addColorStop(0.46, "#e2b893");
  sky.addColorStop(0.485, "#f8d29a");
  sky.addColorStop(0.5, "#ffe2a8");
  sky.addColorStop(0.505, DUBAI_HAZE);
  sky.addColorStop(0.62, "#d6a582");
  sky.addColorStop(1, "#b88d72");
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  const puff = (x, y, rx, ry, col, a) => {
    for (const off of [-W, 0, W]) {
      if (x + off + rx < 0 || x + off - rx > W) continue;
      g.save();
      g.translate(x + off, y);
      g.scale(1, ry / rx);
      const r = g.createRadialGradient(0, 0, 0, 0, 0, rx);
      r.addColorStop(0, `rgba(${col},${a})`);
      r.addColorStop(0.5, `rgba(${col},${a * 0.45})`);
      r.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = r;
      g.fillRect(-rx, -rx, 2 * rx, 2 * rx);
      g.restore();
    }
  };
  // The afterglow (u = DUBAI_SUN_U, the sun's bearing in render()): a broad
  // warm dome, a gold core and a white-gold line right on the horizon; a
  // soft gold lift all round so the east is warm too, only dimmer.
  const SUN = DUBAI_SUN_U * W;
  puff(SUN, HZ, 460, 150, "255,176,112", 0.32);
  puff(SUN, HZ - 4, 280, 70, "255,206,130", 0.5);
  puff(SUN, HZ - 1, 120, 18, "255,240,196", 0.7);
  for (let i = 0; i < 16; i++) puff((i / 16) * W, HZ - 4, 150, 22, "255,204,150", 0.2);
  const tex = new T.CanvasTexture(c);
  tex.mapping = T.EquirectangularReflectionMapping;
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}
function dubaiAtmosphere({ scene, renderer, sun, hemi, fill }) {
  const sky = sunsetSky();
  scene.background = sky;
  scene.environment = sky;
  scene.backgroundIntensity = 1;
  // DC43 FRAME R1: less ambient so the shadows read (R1 screenshots were
  // flat and pink-washed): a stronger warm key, a cool twilight-blue sky
  // fill, a modest warm bounce, a weak neutral fill light.
  scene.environmentIntensity = 0.7;
  // Key: the low golden sun, glancing in from just south of west (placed
  // every frame in render()), long warm shadows and gilded glass.
  sun.color.setRGB(1.0, 0.76, 0.5, T.SRGBColorSpace);
  sun.intensity = 3.2;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.05;
  hemi.color.setRGB(0.5, 0.6, 0.84, T.SRGBColorSpace);
  hemi.groundColor.setRGB(0.7, 0.55, 0.42, T.SRGBColorSpace);
  hemi.intensity = 0.72;
  if (fill) {
    fill.color.setRGB(0.8, 0.82, 0.92, T.SRGBColorSpace);
    fill.intensity = 0.32;
  }
  // Clear air: the far blocks fade into the gold haze on the horizon (the
  // sky texture's colour just below the horizon line).
  scene.fog.color.set(DUBAI_HAZE);
  renderer.toneMappingExposure = 1.04;
  for (const name of ["city-streets", "city-ground"]) {
    const m = scene.getObjectByName(name)?.material;
    if (!m) continue;
    m.roughness = name === "city-streets" ? 0.8 : 0.86;
    m.envMapIntensity = name === "city-streets" ? 1.0 : 0.75;
    m.needsUpdate = true;
  }
  return sky;
}
import { furnishStreets, kerbRuns } from "./street-furniture.js";
import { parkCars, pavingAt } from "./parked-cars.js";
import { shadowProxy } from "./shadow-proxy.js"; // Q7 (Request 6)
import { createChristmas } from "./christmas.js";
import { applyWinter, nightHaze, createSkyBeams, wetStreets } from "./atmosphere.js";
import { blocksSight, closest, contains, near, prepare } from "./footprint.js";
import { createEffects } from "./effects.js";
import { createDarts } from "./darts.js";
import { routemaster, hackney, rideMaterial } from "./london-rides.js"; // DC33 RIDES
import { createFoodWorld } from "./food-world.js"; // DC48 WORLD
import * as T from "three";

const scene = new T.Scene(),
  sky = 0xbbc4be;
scene.background = new T.Color(sky);
// Street views fade out into haze; nothing past the far plane is drawn. The
// 230 m circle (G6) is wider than this view, so the reach is set by the frame
// budget, not the circle: 225 m of view keeps the city batch under it.
const STREET_FOG = [95, 215],
  STREET_FAR = 228;
scene.fog = new T.Fog(0xd3ccbd, ...STREET_FOG);
const touchDevice = matchMedia("(pointer: coarse)").matches;
// PLAYER-20 START: a prominent, role-specific objective with a short
// control hint for the first seconds of every round (after the intro or a
// Skip, and on every replay). It never takes input, sits clear of the HUD
// and the touch controls, and goes when the round pauses or ends.
{
  const OBJECTIVES = {
    // PLAYER-21 WORLD: text from locales/<lang>/world.json; role ids stay.
    ...Object.fromEntries(
      // The touch hint names the on-screen action button with GAME's own
      // label (game.action*), so the two always match.
      [["dino", "Stomp", 30], ["vet", "Dart"], ["fire", "Spray"], ["santa", "Snowburst", 22]].map(([role, act, count]) => [
        role,
        ["title", "goal", "keys", "touch"].map((part) => t(`world.${role}_${part}`, { count, action: t(`game.action${act}`) })),
      ]),
    ),
  };
  const box = document.getElementById("objective"),
    view = document.getElementById("view");
  // Shown for SHOW_MS at most; the first deliberate move or action fades it
  // early, but never before READ_MS, so it can still be read.
  const SHOW_MS = 4200,
    READ_MS = 1600;
  let last = null,
    timer = 0,
    shownAt = 0,
    track = 0;
  const hide = () => {
    clearTimeout(timer);
    cancelAnimationFrame(track);
    view?.style.removeProperty("--objective-bottom");
    view?.classList.remove("objective-top");
    if (box) {
      box.hidden = true;
      box.classList.remove("out");
      box.style.marginLeft = "";
    }
  };
  const fadeAt = (ms) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      box.classList.add("out");
      timer = setTimeout(hide, 600);
    }, Math.max(0, ms));
  };
  // Top centre, clear of the HUD, the arena tag and the corner buttons: in
  // the strip between them when it is wide enough, else just under the HUD.
  // The toasts step down under it while it shows (style.css).
  const place = () => {
    if (!box || box.hidden || !view) return;
    const v = view.getBoundingClientRect(),
      rect = (sel) => {
        const e = view.querySelector(sel);
        if (!e || e.hidden) return null;
        const r = e.getBoundingClientRect();
        return r.width ? r : null;
      },
      left = [rect("#hud"), rect(".tag")].filter(Boolean),
      corner = rect("#corner"),
      w = box.offsetWidth,
      // The strip between the HUD and the corner buttons; the card centres
      // in it when the view's own centre would touch either side.
      stripL = Math.max(v.left, ...left.map((r) => r.right + 8)),
      stripR = corner ? corner.left - 8 : v.right,
      mid = v.left + (v.width - w) / 2,
      clear = stripR - stripL >= w,
      x0 = clear ? Math.min(Math.max(mid, stripL), stripR - w) : mid,
      x1 = x0 + w,
      shift = x0 - mid;
    let top = 16;
    if (matchMedia("(max-height: 520px)").matches)
      // At the bottom there (style.css): the toasts keep their place.
      view.classList.remove("objective-top");
    else {
      if (!clear)
        top = Math.max(16, ...left.map((r) => r.bottom - v.top + 10), corner ? corner.bottom - v.top + 10 : 0);
      // Toasts go under the card, and never up beside the HUD.
      view.style.setProperty(
        "--objective-bottom",
        Math.max(top + box.offsetHeight, ...left.map((r) => r.bottom - v.top)) + 8 + "px",
      );
      view.classList.add("objective-top");
    }
    box.style.top = top + "px";
    // The YOU marker can ride up into the card when the head is high in
    // the frame: slide the card sideways off it, within the clear strip.
    let dx = shift;
    const you = rect(".you-marker"),
      y0 = v.top + top,
      y1 = y0 + box.offsetHeight;
    if (you && you.bottom > y0 - 4 && you.top < y1 + 4 && you.right > x0 - 8 && you.left < x1 + 8) {
      const minX = Math.max(v.left + 8, ...left.map((r) => (r.bottom - v.top < top ? -Infinity : r.right + 8))),
        maxX = Math.min(v.right - 8, corner && corner.bottom - v.top > top ? corner.left - 8 : Infinity);
      const toLeft = you.left - 10 - x1,
        toRight = you.right + 10 - x0;
      dx += x0 + toLeft >= minX ? toLeft : x1 + toRight <= maxX ? toRight : 0;
    }
    box.style.marginLeft = dx + "px";
    track = requestAnimationFrame(place);
  };
  const early = () => {
    if (box && !box.hidden && !box.classList.contains("out"))
      fadeAt(shownAt + READ_MS - performance.now());
  };
  addEventListener("keydown", (e) => {
    if (!e.repeat && /^(w|a|s|d|arrow\w+| )$/i.test(e.key)) early();
  });
  view?.addEventListener("pointerdown", early);
  window.addEventListener("dc-phase", (e) => {
    const { phase, role, paused } = e.detail ?? {};
    const was = last;
    last = phase;
    if (!box) return;
    if (phase !== "play" || paused) return hide();
    if (was === "play") return;
    const [title, sub, keys, touch] = OBJECTIVES[role] ?? OBJECTIVES.dino;
    const coarse = matchMedia("(pointer: coarse)").matches;
    box.querySelector(".obj-title").textContent = title;
    box.querySelector(".obj-sub").textContent = sub;
    box.querySelector(".obj-hint").textContent = coarse ? touch : keys;
    box.dataset.role = role ?? "dino";
    box.classList.remove("out");
    box.hidden = false;
    shownAt = performance.now();
    cancelAnimationFrame(track);
    place();
    fadeAt(SHOW_MS);
  });
}
const renderer = new T.WebGLRenderer({
  antialias: true,
  powerPreference: "high-performance",
});
// Filmic tone mapping keeps sunlit stone from clipping and gives shadows depth.
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = touchDevice ? T.PCFShadowMap : T.PCFSoftShadowMap;
document.querySelector("#scene").append(renderer.domElement);
const camera = new T.PerspectiveCamera(47, 1, 0.35, 1000);
const loader = new T.TextureLoader();
function surface(name) {
  const map = loader.load("/materials/" + name + ".jpg");
  map.colorSpace = T.SRGBColorSpace;
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  return map;
}
let skyTexture = null;
const stoneMaterial = new T.MeshStandardMaterial({
  color: 0xd9a696,
  map: surface("stone"),
  roughness: 0.86,
});
const asphalt = surface("asphalt");
// Sky fill from above and bounce from below; applyWinter sets their colours.
const hemi = new T.HemisphereLight(0xe4ecf5, 0xa08a74, 0.85);
scene.add(hemi);
const sun = new T.DirectionalLight(0xfff0dc, 3.1);
sun.position.set(-45, 80, 40);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, {
  left: -70,
  right: 70,
  top: 70,
  bottom: -70,
  far: 220,
});
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
// December in Yerevan at night: festive lamplight, a smoky indigo sky (PLAYER-22).
const winter = applyWinter({ scene, renderer, sun, hemi });
skyTexture = winter.background;
const box = new T.BoxGeometry(1, 1, 1),
  egg = new T.IcosahedronGeometry(1, 1);
const materials = new Map();
function mesh(parent, geo, color, x, y, z, sx, sy, sz) {
  if (!materials.has(color))
    materials.set(
      color,
      new T.MeshStandardMaterial({ color, flatShading: true, roughness: 1 }),
    );
  const m = new T.Mesh(geo, materials.get(color));
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
}
const block = (p, c, x, y, z, w, h, d) => mesh(p, box, c, x, y, z, w, h, d);
const oval = (p, c, x, y, z, w, h, d) => mesh(p, egg, c, x, y, z, w, h, d);
const group = (parent) => {
  const g = new T.Group();
  parent.add(g);
  return g;
};
// Keep one draw per destructible component and retain the source vertex indices.
const bakedMaterial = new T.MeshStandardMaterial({
  vertexColors: true,
  flatShading: true,
});
function bake(p, cast = false) {
  p.updateWorldMatrix(true, true);
  const inverse = p.matrixWorld.clone().invert(),
    transform = new T.Matrix4(),
    normalMatrix = new T.Matrix3(),
    v = new T.Vector3();
  const meshes = [];
  let vertexCount = 0,
    indexCount = 0;
  p.traverse((m) => {
    if (!m.isMesh) return;
    meshes.push(m);
    const count = m.geometry.attributes.position.count;
    vertexCount += count;
    indexCount += m.geometry.index?.count ?? count;
  });
  const positions = new Float32Array(vertexCount * 3),
    normals = new Float32Array(vertexCount * 3),
    colors = new Float32Array(vertexCount * 3);
  const indices =
    vertexCount > 65535
      ? new Uint32Array(indexCount)
      : new Uint16Array(indexCount);
  let base = 0,
    cursor = 0;
  for (const mesh of meshes) {
    const { position, normal } = mesh.geometry.attributes,
      index = mesh.geometry.index;
    transform.multiplyMatrices(inverse, mesh.matrixWorld);
    normalMatrix.getNormalMatrix(transform);
    for (let i = 0; i < position.count; i++) {
      const offset = (base + i) * 3;
      v.fromBufferAttribute(position, i)
        .applyMatrix4(transform)
        .toArray(positions, offset);
      v.fromBufferAttribute(normal, i)
        .applyNormalMatrix(normalMatrix)
        .toArray(normals, offset);
      mesh.material.color.toArray(colors, offset);
    }
    const count = index?.count ?? position.count;
    for (let i = 0; i < count; i++)
      indices[cursor++] = base + (index ? index.getX(i) : i);
    base += position.count;
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new T.BufferAttribute(normals, 3));
  geometry.setAttribute("color", new T.BufferAttribute(colors, 3));
  geometry.setIndex(new T.BufferAttribute(indices, 1));
  const merged = new T.Mesh(geometry, bakedMaterial);
  merged.castShadow = cast;
  merged.receiveShadow = true;
  p.clear();
  p.add(merged);
  return p;
}
const cylinder = (p, c, x, y, z, r, h, n = 32) =>
  mesh(p, new T.CylinderGeometry(1, 1, 1, n), c, x, y, z, r, h, r);
const city = buildCity(scene, {
  asphalt,
  anisotropy: Math.min(4, renderer.capabilities.getMaxAnisotropy()),
});
// PLAYER-22 NIGHT: the far haze takes the night sky's colour, and
// searchlight fans rise from the roofs round the square (atmosphere.js).
nightHaze();
wetStreets(scene);
// LONDON29 WORLD: London's open spaces, props, rain and rainy dusk; no
// Yerevan searchlights, snow or New Year tree.
const london = LONDON ? buildLondon(scene, touchDevice) : null;
if (london) {
  setSnow(0);
  skyTexture = londonAtmosphere({ scene, renderer, sun, hemi, fill: winter.fill });
  city.fixed.push(...london.footprints);
}
// Paris DC35 CORE: WORLD's Paris (Haussmann blocks, Champ de Mars lawns),
// a clear blue-hour sky with warm lamps and façades, no rain and no snow.
let paris = null;
if (PARIS) {
  setSnow(0);
  try {
    paris = parisCity?.buildParis?.(scene, touchDevice) ?? null;
  } catch (e) {
    console.warn("paris city", e);
  }
  skyTexture = parisAtmosphere({ scene, renderer, sun, hemi, fill: winter.fill });
  for (const f of paris?.footprints ?? []) addFootprint(f);
}
// DC43 CORE: Downtown Dubai. The five lane builders run once each; their
// updates run every frame in render(). A builder that throws is dropped
// (logged), so one lane cannot take the map down.
const dubaiUpdates = [],
  dubaiClutter = [],
  dubaiFar = new Set();
// DC43 BATCH: ground and life tiles merged per material after their builders
// (dubai-batch.js); its update runs after the lanes' own tile range updates.
let dubaiBatch = null;
// DC50 SHOT: the lake builder's object, for its optional cueIntro().
let dubaiLake = null;
// DC51 RUN: the life builder's palm run-through hooks (follow, gate, reset),
// installed as the street trees' crowns.* below.
let dubaiRun = null;
const dubaiBatchRoots = [];
// DC46 BURJ: Burj Khalifa breaks in three landings like the Festival Hall.
// Its one collider is city.js's hidden "Burj Khalifa" record (from
// dubai-layout's LANDMARKS.tower), already in city.fixed as an unbreakable
// edge block; it gets kioskId "dubai-burj" here (no second collider). The
// game calls setLandmarkHits(0..3) and setSmashed(bool) (a retry sends 0 and
// false), drops the outline from collision and routing once smashed, and
// dubai-heroes.js shows the stage. `top` follows the stage for the camera's
// sight tests; collision height `h` stays.
function wireBurj(view) {
  const foot = city.all.find((b) => b.hidden && b.name === "Burj Khalifa");
  if (!foot) return console.warn("dubai burj: no collider");
  if (!city.fixed.includes(foot)) city.fixed.push(foot);
  const TOP = [218, 160, 90, 6],
    s = { hits: 0, smashed: false };
  const show = () => {
    const stage = s.smashed ? 3 : s.hits;
    foot.top = TOP[stage];
    foot.destroyed = s.smashed;
    view.setStage(stage);
  };
  Object.assign(foot, {
    kioskId: "dubai-burj",
    smashable: true,
    setLandmarkHits(n) {
      const v = Math.floor(Number(n));
      const hits = Number.isFinite(v) ? Math.min(3, Math.max(0, v)) : 0;
      if (hits === s.hits) return;
      s.hits = hits;
      show();
    },
    setSmashed(on) {
      if (!!on === s.smashed) return;
      s.smashed = !!on;
      show();
    },
  });
}
if (DUBAI) {
  setSnow(0);
  skyTexture = dubaiAtmosphere({ scene, renderer, sun, hemi, fill: winter.fill });
  for (const [name, build] of [
    ["ground", buildDubaiGround],
    ["heroes", buildDubaiHeroes],
    ["lake", buildDubaiLake],
    ["life", buildDubaiLife],
    ["traffic", buildDubaiTraffic],
  ]) {
    try {
      const made = typeof build === "function" ? build(scene, touchDevice) : null;
      if (typeof made?.update === "function") dubaiUpdates.push({ name, update: made.update.bind(made) });
      for (const f of made?.footprints ?? []) addFootprint(f);
      for (const o of made?.clutter ?? []) dubaiClutter.push(o);
      if ((name === "ground" || name === "life") && made?.root?.isObject3D) dubaiBatchRoots.push(made.root);
      if (name === "heroes" && typeof made?.burj?.setStage === "function") wireBurj(made.burj);
      if (name === "lake") dubaiLake = made;
      if (name === "life" && typeof made?.follow === "function")
        dubaiRun = { follow: made.follow.bind(made), gate: made.gate.bind(made), reset: made.reset.bind(made) };
      // Groups seen past the street far plane (Burj Khalifa, the far
      // skyline) are registered as landmarks below, once that code exists.
      for (const o of [made?.group, made?.tower, ...(made?.landmarks ?? [])]) if (o?.isObject3D) dubaiFar.add(o);
    } catch (e) {
      console.warn("dubai builder", name, e);
    }
  }
  try {
    dubaiBatch = batchDubaiStatic(dubaiBatchRoots, { margin: touchDevice ? 0 : 12 });
    if (typeof window !== "undefined") window.__dubaiBatch = dubaiBatch.stats;
  } catch (e) {
    console.warn("dubai batch", e);
  }
}
// A builder's collision outline: prepared (footprint.js) or a flat x, z list.
function addFootprint(f) {
  if (f?.p && Number.isFinite(f.minX)) city.fixed.push(f);
  else if (Array.isArray(f) && f.length >= 6) city.fixed.push(prepare(f, { h: 30 }));
}
const skyBeams = FOREIGN ? { update() {} } : createSkyBeams(scene, { buildings: city.buildings, contains, closest });
const furniture = furnishStreets(scene, DUBAI ? { ...mapData, roads: [] } : mapData, { reach: PLAY_RADIUS + 20 });
// DC43 SPEED: in Dubai the furniture module only adds Yerevan's Republic
// Square forecourt (cast-iron lamps, benches, bins, block kerbs; two to three
// draws, ~23k indices at spawn). Dubai's own lanes draw kerbs, lamps and
// benches, so take them out of the scene.
if (DUBAI) for (const o of [furniture?.kerbs, furniture?.markings, furniture?.lamps]) o?.removeFromParent();
// PLAYER-17 MAP: District view frames the whole 450 m circle from about a
// kilometre up, where kerbs, road markings, lamps, parked cars and street
// life are under a pixel on a phone. They are hidden there (not culled
// per object, they are a few large merged or instanced meshes), which keeps
// the view's index count down without touching the buildings or trees.
let clutterHidden = false,
  clutter = null;
function hideClutter(on) {
  if (on === clutterHidden) return;
  clutterHidden = on;
  clutter ??= [
    furniture?.kerbs,
    furniture?.markings,
    furniture?.lamps,
    scene.getObjectByName("street-life"),
    ...scene.children.filter((o) => o.name.startsWith("parked-")),
    ...(london?.clutter ?? []),
    ...(paris?.clutter ?? []),
    ...dubaiClutter,
  ].filter((o) => o?.isObject3D);
  for (const o of clutter) o.visible = !on;
}
// PLAYER-19 PERF: in District view the dinosaur is some twenty pixels tall on
// a phone, yet its full skin is ~56k triangles. There it draws the low-detail
// shadow proxy (same skeleton, ~5k triangles) in the flank colour instead.
let farDino = null;
const farHidden = [];
function farDinosaur(on) {
  if (!farDino && !on) return;
  let mesh = null,
    proxy = null;
  dino.traverse((o) => {
    if (!o.isSkinnedMesh || o === farDino) return;
    if (o.name === "dino-shadow-proxy") proxy ??= o;
    else mesh ??= o;
  });
  if (!mesh || !proxy) return;
  if (!farDino) {
    farDino = new T.SkinnedMesh(proxy.geometry, new T.MeshStandardMaterial({ color: 0x3d3f27, roughness: 0.85 }));
    farDino.name = "dino-far";
    farDino.bind(mesh.skeleton, mesh.bindMatrix);
    farDino.frustumCulled = false;
    // The proxy's geometry hides itself from colour passes; this one draws it.
    farDino.onBeforeRender = (renderer, scene, camera, geometry) => geometry.setDrawRange(0, Infinity);
    dino.add(farDino);
  }
  // The baked mesh replaces the proxy geometry once it loads.
  farDino.geometry = proxy.geometry;
  farDino.visible = on;
  mesh.material.visible = !on;
  // The rollers parked at the spawn (~11k vertices each) are two or three
  // pixels there too, like the parked cars hideClutter hides. Their
  // children are hidden, not the groups: the groups' visibility is what
  // the collision boxes read.
  // Only what was showing is hidden, and only that comes back.
  if (on === farHidden.length > 0) return;
  if (on) {
    for (const pair of propPairs.values())
      for (const prop of pair)
        for (const c of prop.children)
          if (c.visible) {
            c.visible = false;
            farHidden.push(c);
          }
  } else {
    for (const c of farHidden) c.visible = true;
    farHidden.length = 0;
  }
}
// The New Year tree stands in the middle of the oval in December. It blocks
// movement and shots like a building.
const beforeTrees = new Set(scene.children);
const xmas = FOREIGN
  ? { footprint: null, blocker: { x: 1e5, z: 1e5 }, setQuality() {}, update() {} }
  : createChristmas(scene, {
      x: -5.5,
      z: 7.3,
      quality: touchDevice ? 1 : 0,
      // DC42 TREE: the tree's hit and fall debris (effects is created
      // further down; these only run once play has started).
      fx: {
        hit: (n, x, z, r) => effects.treeHit?.(x, z, n, r),
        fall: (x, z, dx, dz, len) => effects.treeFall?.(x, z, dx, dz, len),
      },
    });
// DC42 TREE: the tree is a breakable landmark. game.js owns its replicated
// damage through kioskId "yerevan-tree" (collision, routing, cover, score);
// these hooks only show it. It leans and falls away from the dinosaur, and
// once down it stops counting for the camera's tree checks (TREE below).
if (xmas.footprint) {
  const away = () => [xmas.blocker.x - dino.position.x, xmas.blocker.z - dino.position.z];
  const treeDown = () => {
    const down = xmas.fallen;
    TREE.r = down ? 0 : TREE_HOME.r;
    TREE.h = down ? 0 : TREE_HOME.h;
  };
  city.fixed.push(
    prepare(xmas.footprint, {
      h: 37,
      kioskId: "yerevan-tree",
      setLandmarkHits(n) {
        xmas.setLandmarkHits(n, ...away());
        treeDown();
      },
      setSmashed(on) {
        xmas.setSmashed(on, ...away());
        treeDown();
      },
    }),
  );
}
// PLAYER-18: the tree's foliage group, hidden while it would block the sleep
// shot (the dinosaur starts right beside it).
const xmasGroup = scene.children.find(
  (o) => o.isGroup && !beforeTrees.has(o) && Math.abs(o.position.x + 5.5) < 0.01 && Math.abs(o.position.z - 7.3) < 0.01,
);
let xmasHidden = false;
// Parked cars line the side-street kerbs; the ring road round the square stays
// clear (parked-cars.js checks every footprint against it). They keep off
// buildings, basins, the stone oval and the spot where the dinosaur starts.
const ovalAxis = new T.Vector2(0.7, 0.71).normalize();
function onOval(x, z, r) {
  const dx = x + 5.5,
    dz = z - 7.3,
    along = Math.abs(dx * ovalAxis.x + dz * ovalAxis.y),
    side = dx * ovalAxis.y - dz * ovalAxis.x;
  return Math.hypot(Math.max(0, along - 38), side) < 19 + r + 0.6;
}
const parked = parkCars(scene, FOREIGN ? { ...mapData, roads: [] } : mapData, {
  reach: PLAY_RADIUS - 5,
  blocked: (x, z, r) =>
    onOval(x, z, r) ||
    Math.hypot(x - 10, z - 10) < 16 ||
    city.all.some((b) => near(b, x, z, r + 0.4)) ||
    city.fixed.some((b) => near(b, x, z, r + 0.6)),
});
export const buildings = city.buildings,
  fixed = city.fixed;
export { PLAY_RADIUS };
// Trees stand where the map has them, thinned so phones keep their frame rate.
const treeSites = [];
// LONDON29 WORLD: OSM trees whose warped spot lands on a carriageway are
// dropped (the warp moves roads and tree points by slightly different
// amounts), so no trunk stands in the road.
function onLondonRoad(x, z) {
  for (const road of mapData.roads) {
    const p = road.p,
      reach = road.w / 2 + 1.6;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
      if (x < Math.min(ax, bx) - reach || x > Math.max(ax, bx) + reach || z < Math.min(az, bz) - reach || z > Math.max(az, bz) + reach) continue;
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1,
        t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      if (Math.hypot(ax + dx * t - x, az + dz * t - z) < reach) return true;
    }
  }
  return false;
}
for (let i = 0; i < city.trees.length; i += 2) {
  const x = city.trees[i],
    z = city.trees[i + 1];
  if (
    Math.hypot(x - 10, z - 10) < 14 ||
    treeSites.some((t) => Math.hypot(t[0] - x, t[2] - z) < 9) ||
    london?.blocksTree(x, z) ||
    paris?.blocksTree?.(x, z) ||
    (RIVER_MAP && onLondonRoad(x, z)) ||
    city.fixed.some((b) => contains(b, x, z)) ||
    city.all.some((b) => contains(b, x, z))
  )
    continue;
  treeSites.push([x, 0, z, 0.9 + 0.25 * Math.abs(Math.sin(i * 12.9898))]);
}
// DC43 CORE: no Yerevan street or park trees in Dubai (LIFE plants palms).
// DC51 RUN: Dubai's palms take the trees' follow / gate / reset (no stomp:
// game.js already fells stomped palms through their kioskId).
const crowns = DUBAI ? Object.assign([], dubaiRun) : plantStreetTrees(scene, treeSites);
// G2 obstruction: trees between the camera and the player are cut away in a
// dithered tube along the line of sight (the New Year tree and the street
// trees: crowns, trunks, lights). Buildings already sink (render()). The cut
// is in the fragment shader, so it costs no draw call.
const sightCut = {
  a: { value: new T.Vector3() },
  b: { value: new T.Vector3() },
  c: { value: new T.Vector3() },
  r: { value: 0 },
};
for (const root of scene.children) {
  if (beforeTrees.has(root)) continue;
  root.traverse((o) => {
    const list = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of list) {
      if (!o.isMesh || m.userData.sightCut || m.isShaderMaterial || m.colorWrite === false)
        continue;
      if (!(m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshBasicMaterial || m.isMeshPhongMaterial))
        continue;
      m.userData.sightCut = true;
      const before = m.onBeforeCompile,
        key = m.customProgramCacheKey;
      m.onBeforeCompile = (shader, r) => {
        before?.call(m, shader, r);
        shader.uniforms.cutA = sightCut.a;
        shader.uniforms.cutB = sightCut.b;
        shader.uniforms.cutC = sightCut.c;
        shader.uniforms.cutR = sightCut.r;
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", "#include <common>\nvarying vec3 vCutW;")
          .replace(
            "#include <project_vertex>",
            `#include <project_vertex>
            vec4 cutP = vec4(transformed, 1.0);
            #ifdef USE_INSTANCING
              cutP = instanceMatrix * cutP;
            #endif
            vCutW = (modelMatrix * cutP).xyz;`,
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            "#include <common>",
            `#include <common>
            varying vec3 vCutW;
            uniform vec3 cutA, cutB, cutC;
            uniform float cutR;
            float cutTube(vec3 b) {
              vec3 ab = b - cutA;
              float t = clamp(dot(vCutW - cutA, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
              float d = length(vCutW - cutA - ab * t);
              // Full radius over the middle of the line, closing near the player.
              float r = cutR * smoothstep(0.98, 0.8, t) * smoothstep(0.0, 0.06, t);
              return 1.0 - smoothstep(r * 0.7, r, d);
            }`,
          )
          .replace(
            "#include <clipping_planes_fragment>",
            `#include <clipping_planes_fragment>
            if (cutR > 0.0) {
              float cut = max(cutTube(cutB), cutTube(cutC));
              float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
              if (cut > dither) discard;
            }`,
          );
      };
      m.customProgramCacheKey = () => (key ? key.call(m) : "") + "|sightcut";
      m.needsUpdate = true;
    }
  });
}
// Subdivisions give the metal and glazing matching crease lines at impact.
const panelBox = new T.BoxGeometry(1, 1, 1, 8, 3, 16);
const roofRib = new T.BoxGeometry(1, 1, 1, 1, 1, 16);
// Underfoot vehicles dent where a foot actually presses. Each one keeps its
// intact vertices, a top-down height map and up to four dents (a local centre,
// the foot's heading and a depth from 0 to 1). Dents only deepen, so a shell
// never springs back while loaded or after the foot has gone; the vertices are
// rebuilt only on the frames a dent grows.
const VEHICLE = {
  minibus: {
    sill: 1.04,
    roof: 2.2,
    drop: 1.05,
    sag: 0.2,
    tyre: 0.1,
    halfW: 1.06,
    halfL: 2.33,
    ra: 0.95,
    rc: 0.62,
    wheelX: 0.8,
    wheelY: 0.51,
    wheelR: 0.53,
    wheelZ: [-1.4, 1.41],
  },
  taxi: {
    sill: 0.78,
    roof: 1.64,
    drop: 0.6,
    sag: 0.16,
    tyre: 0.08,
    halfW: 0.95,
    halfL: 2.03,
    ra: 0.85,
    rc: 0.55,
    wheelX: 0.8,
    wheelY: 0.4,
    wheelR: 0.41,
    wheelZ: [-1.3, 1.31],
    // The roof sign's colour (TAXI_SIGN): it yields under a toe instead of
    // holding it.
    yields: [0xf6c400],
  },
  scooter: {
    sill: 0,
    roof: 0.42,
    drop: 0.2,
    sag: 0,
    halfW: 0.23,
    halfL: 0.75,
    ra: 0.5,
    rc: 0.4,
    wheelX: -1,
    wheelY: 0.23,
    wheelR: 0.25,
    wheelZ: [-0.8, 0.8],
    // The drawn tyre: 13 cm wide (plus 2 cm of claw margin each side) and
    // 0.23 round. Only tyreFloor uses these; wheelR still shapes the crush.
    tyreHalfW: 0.085,
    tyreR: 0.23,
    // The sole is about a metre wide, so it rests on the narrow deck even
    // when the pad centre is beside it.
    straddle: 0.6,
  },
};
// The highest surface over each 6 cm cell, rasterised once from the triangles.
// skip(k) leaves out triangles whose three vertices it marks.
function topHeights(geometry, cell = 0.06, skip = null) {
  const p = geometry.attributes.position,
    index = geometry.index;
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const nx = Math.ceil((max.x - min.x) / cell) + 1,
    nz = Math.ceil((max.z - min.z) / cell) + 1,
    top = new Float32Array(nx * nz);
  const count = index ? index.count : p.count;
  const at = (k) => (index ? index.getX(k) : k);
  for (let t = 0; t < count; t += 3) {
    const a = at(t),
      b = at(t + 1),
      c = at(t + 2);
    const ax = (p.getX(a) - min.x) / cell,
      az = (p.getZ(a) - min.z) / cell,
      bx = (p.getX(b) - min.x) / cell,
      bz = (p.getZ(b) - min.z) / cell,
      cx = (p.getX(c) - min.x) / cell,
      cz = (p.getZ(c) - min.z) / cell;
    const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    if (Math.abs(area) < 1e-6 || (skip && skip(a) && skip(b) && skip(c)))
      continue;
    const ay = p.getY(a),
      by = p.getY(b),
      cy = p.getY(c);
    for (
      let i = Math.ceil(Math.min(ax, bx, cx));
      i <= Math.max(ax, bx, cx);
      i++
    )
      for (
        let j = Math.ceil(Math.min(az, bz, cz));
        j <= Math.max(az, bz, cz);
        j++
      ) {
        const wa = ((bx - i) * (cz - j) - (cx - i) * (bz - j)) / area,
          wb = ((cx - i) * (az - j) - (ax - i) * (cz - j)) / area,
          wc = 1 - wa - wb;
        if (wa < -1e-4 || wb < -1e-4 || wc < -1e-4) continue;
        const y = wa * ay + wb * by + wc * cy;
        if (y > top[j * nx + i]) top[j * nx + i] = y;
      }
  }
  return { x0: min.x, z0: min.z, cell, nx, nz, top };
}
// Marks vertices whose baked colour is one of hexes.
function yielding(geometry, hexes) {
  const color = geometry.attributes.color;
  if (!hexes || !color) return null;
  const cs = hexes.map((hex) => new T.Color(hex));
  return (k) =>
    cs.some(
      (c) =>
        Math.abs(color.getX(k) - c.r) +
          Math.abs(color.getY(k) - c.g) +
          Math.abs(color.getZ(k) - c.b) <
        0.03,
    );
}
function prepareRoofDent(prop, type) {
  const body = prop.children[0],
    geometry = body.geometry;
  // Flat-shaded materials take their normals from the screen, smooth ones not.
  const smooth = !(
    Array.isArray(body.material) ? body.material[0] : body.material
  ).flatShading;
  if (smooth) geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  // Room for panels bowing out under load.
  geometry.boundingSphere.radius += 0.3;
  prop.userData.crush = {
    cfg: VEHICLE[type],
    geometry,
    smooth,
    base: geometry.attributes.position.array.slice(),
    // Parts that give way at once (the taxi's roof sign) carry no load: the
    // foot is held by the roof, and its print flattens them.
    grid: topHeights(geometry, 0.06, yielding(geometry, VEHICLE[type].yields)),
    yields: yielding(geometry, VEHICLE[type].yields),
    drawn: null,
    dents: [],
    imprint: null,
    handle: type === "scooter" ? prop.children[1] : null,
    prop, // effects (Request 6): places dent debris in the world
  };
  {
    const { grid } = prop.userData.crush,
      cell = 0.15,
      nx = Math.ceil((grid.nx * grid.cell) / cell) + 1,
      nz = Math.ceil((grid.nz * grid.cell) / cell) + 1;
    prop.userData.crush.imprint = {
      x0: grid.x0,
      z0: grid.z0,
      cell,
      nx,
      nz,
      h: new Float32Array(nx * nz).fill(Infinity),
    };
  }
  const color = geometry.attributes.color;
  if (color) {
    const state = prop.userData.crush;
    state.colors = color.array.slice();
    // Transparent glazing needs a fourth channel to turn solid where it breaks.
    if (color.itemSize === 3 && type === "minibus") {
      const rgba = new Float32Array(color.count * 4);
      for (let i = 0; i < color.count; i++) {
        rgba.set(state.colors.subarray(3 * i, 3 * i + 3), 4 * i);
        rgba[4 * i + 3] = 1;
      }
      geometry.setAttribute("color", new T.BufferAttribute(rgba, 4));
    }
    // Glazing is recognised by its baked colour.
    const panes = [0x455f68, 0x334b54].map((hex) => new T.Color(hex));
    state.glass = new Uint8Array(color.count);
    for (let i = 0; i < color.count; i++)
      state.glass[i] = panes.some(
        (c) =>
          Math.abs(color.getX(i) - c.r) +
            Math.abs(color.getY(i) - c.g) +
            Math.abs(color.getZ(i) - c.b) <
          0.02,
      );
    // Breakage per vertex, with the intact position the fracture pattern is
    // laid out in, so it stays on its pane as the pane folds (see crackGlass).
    if (state.glass.some(Boolean)) {
      const crack = new Float32Array(color.count * 4),
        position = geometry.attributes.position;
      for (let i = 0; i < color.count; i++)
        crack.set(
          [0, position.getX(i), position.getY(i), position.getZ(i)],
          4 * i,
        );
      state.crack = new T.BufferAttribute(crack, 4);
      geometry.setAttribute("crack", state.crack);
      const material = Array.isArray(body.material) ? null : body.material;
      if (material && !material.userData.cracks) crackGlass(material);
    }
  }
}
// The share of the load on the wheel at side x, axle wz, as the springs
// see it (the same weighting as the body's sag in deformPoint), 0 to 1.2.
function wheelLoad(cfg, dents, x, wz) {
  let sag = 0;
  for (const d of dents)
    sag +=
      d.depth *
      T.MathUtils.clamp(
        0.55 +
          (0.45 * x * d.x) / cfg.halfW ** 2 +
          (0.45 * wz * d.z) / cfg.halfL ** 2,
        0,
        1.2,
      );
  return Math.min(sag, 1.2);
}
// Moves one intact point (x, y, z) of a vehicle under its dents into out.
function deformPoint(cfg, dents, x, y, z, out, imprint = null) {
  out.set(x, y, z);
  if (Math.abs(x) > cfg.wheelX)
    for (const wz of cfg.wheelZ)
      // Tyres stay on the road but carry the load: the wheel nearest the
      // foot squats, its sidewall bulging and its tread flattening on the
      // road. Only a toe on top squashes the upper part.
      if (Math.hypot(y - cfg.wheelY, z - wz) < cfg.wheelR) {
        const squat = (cfg.tyre ?? 0) * wheelLoad(cfg, dents, x, wz);
        if (squat > 0) {
          // The whole wheel settles; the tread that would go below the road
          // flattens into a contact patch and the sidewall bulges over it.
          const low = 1 - T.MathUtils.smoothstep(y, 0, cfg.wheelY);
          out.y = Math.max(
            0.004,
            y -
              squat *
                (0.55 + 0.45 * Math.min(1, y / (cfg.wheelY + cfg.wheelR))),
          );
          out.x = x + Math.sign(x) * squat * 1.2 * low;
        }
        const h = imprint ? imprintAt(imprint, x, z) : Infinity;
        if (h < out.y)
          out.y = Math.max(h, Math.min(out.y, cfg.wheelY + 0.3 * cfg.wheelR));
        return out;
      }
  const h = T.MathUtils.clamp((y - cfg.sill) / (cfg.roof - cfg.sill), 0, 1);
  let keep = 1,
    broad = 0,
    crease = 0,
    bulge = 0,
    rail = 0,
    sag = 0,
    bowl = 0;
  // A roof spreads the load over the whole shell; a scooter deck hardly.
  const spread = cfg.straddle ? 3 : 4,
    give = cfg.straddle ? 0.18 : 0.42;
  for (const d of dents) {
    const dx = x - d.x,
      dz = z - d.z;
    const along = dx * d.ux + dz * d.uz,
      across = dz * d.ux - dx * d.uz;
    // A footprint dent (ha, hc: half its length and width) has a flat floor
    // under the whole foot, every toe and claw, and a wall around it.
    const near =
      d.ha > 0
        ? 1 -
          T.MathUtils.smoothstep(
            Math.hypot(
              Math.max(Math.abs(along) - d.ha, 0),
              Math.max(Math.abs(across) - d.hc, 0),
            ),
            0,
            // A narrow deck keeps a tight print; a roof's wall slopes away.
            (cfg.straddle ? 0.6 : 1.3) * cfg.ra,
          )
        : Math.exp(-((along / cfg.ra) ** 2) - (across / cfg.rc) ** 2);
    keep *= 1 - d.depth * near;
    // The floor under the foot is a shallow bowl, deepest under the pad,
    // with the roof skin rippling across it, not a flat shelf.
    if (d.ha > 0 && near > 0.99 && !cfg.straddle) {
      const ua = T.MathUtils.clamp(along / d.ha, -1, 1),
        uc = T.MathUtils.clamp(across / d.hc, -1, 1);
      bowl = Math.max(
        bowl,
        d.depth *
          ((1 - ua * ua) * (1 - uc * uc) * 0.7 +
            0.3 * (0.5 + 0.5 * Math.sin(9 * along - 5 * across))),
      );
    }
    // The whole roof gives a little, most on the loaded end.
    broad = Math.max(
      broad,
      d.depth *
        Math.exp(
          -((dz / (spread * cfg.ra)) ** 2) - (dx / (spread * cfg.rc)) ** 2,
        ),
    );
    // Its creases run round the wall; the floor under the foot stays flat.
    crease +=
      d.depth *
      (d.ha > 0 ? 4 * near * (1 - near) : near) *
      Math.sin(11 * along + 4 * across);
    // The roof rails on both sides bend down along the length of the load.
    rail = Math.max(rail, d.depth * Math.exp(-((dz / (1.2 * cfg.ra)) ** 2)));
    // Pillars and panels beside the load bow out, more on the loaded side.
    const loaded = T.MathUtils.clamp(d.x / cfg.halfW, -1, 1);
    bulge +=
      d.depth *
      Math.exp(-((dz / (1.3 * cfg.ra)) ** 2)) *
      (1 + 0.7 * Math.sign(x) * loaded);
    // Springs compress most at the corner nearest the foot, so the body tilts.
    sag +=
      d.depth *
      T.MathUtils.clamp(
        0.55 +
          (0.45 * x * d.x) / cfg.halfW ** 2 +
          (0.45 * z * d.z) / cfg.halfL ** 2,
        0,
        1.2,
      );
  }
  const edge = T.MathUtils.smoothstep(
      Math.abs(x),
      0.45 * cfg.halfW,
      0.85 * cfg.halfW,
    ),
    local = 1 - keep * (1 - 0.6 * rail * edge);
  dentCrush = h * local;
  dentFold = h * crease;
  const drop =
    cfg.drop * h * (give * broad + (1 - give) * local - 0.05 * crease) +
    0.06 * cfg.drop * h * bowl;
  out.x +=
    Math.sign(x) *
    cfg.drop *
    0.22 *
    Math.sin(Math.PI * h) *
    Math.min(bulge, 1.5) *
    T.MathUtils.smoothstep(Math.abs(x), 0.4 * cfg.halfW, 0.9 * cfg.halfW);
  // The springs and tyres under the body: the chassis settles with the
  // load, most at the corner nearest the foot.
  out.y -=
    drop +
    (cfg.sag + (cfg.tyre ?? 0)) *
      Math.min(sag, 1.2) *
      T.MathUtils.smoothstep(
        y,
        cfg.wheelY - 0.3 * cfg.wheelR,
        cfg.wheelY + cfg.wheelR,
      );
  // Nothing of the shell stays above a sole, toe or claw that stood on it.
  // Parts that were lower (seats, frames, trim) stay a little lower than
  // the roof skin, so they cannot flatten into its plane and show through.
  if (imprint)
    out.y = Math.min(
      out.y,
      imprintAt(imprint, x, z) -
        Math.min(0.12, Math.max(0, cfg.roof - y) * 0.15),
    );
  // A wheel arch sits on its tyre: the body above a wheel settles and takes
  // prints only down to the tyre's top (squatted, never below its squash
  // limit), or the arch and wing would cut across the wheel's face.
  if (!cfg.straddle && Math.abs(x) > cfg.wheelX - 0.12 && y > cfg.wheelY)
    for (const wz of cfg.wheelZ) {
      const u = Math.abs(z - wz);
      if (u >= cfg.wheelR) continue;
      const squat = (cfg.tyre ?? 0) * wheelLoad(cfg, dents, x, wz),
        top = Math.min(
          cfg.wheelY + Math.sqrt(cfg.wheelR ** 2 - u * u) - squat,
          Math.max(
            imprint ? imprintAt(imprint, x, z) : Infinity,
            cfg.wheelY + 0.3 * cfg.wheelR,
          ),
        );
      out.y = Math.max(out.y, Math.min(y, top + 0.015));
    }
  return out;
}
// The imprint's height over (x, z), Infinity where no foot stood.
function imprintAt(imprint, x, z) {
  const i = Math.round((x - imprint.x0) / imprint.cell),
    j = Math.round((z - imprint.z0) / imprint.cell);
  return i >= 0 && j >= 0 && i < imprint.nx && j < imprint.nz
    ? imprint.h[j * imprint.nx + i]
    : Infinity;
}
// Records foot i's sole into its vehicle's imprint (the lowest each 15 cm
// cell, and the cells round it, was stood on) and reshapes it on a change.
// dy moves the sole first (where the foot is about to be).
function imprintSole(i, prop, pose = true, dy = 0) {
  const state = prop.userData.crush,
    im = state.imprint;
  let changed = false;
  for (const q of soleOnVehicle(i, prop, pose)) {
    const ci = Math.round((q.x - im.x0) / im.cell),
      cj = Math.round((q.z - im.z0) / im.cell),
      cave = deformedTop(state, q.x, q.z, null),
      // At the sole, so the foot rests in its own print, and never deeper
      // than caveFloor: faces lower down (a floor pan) cannot follow.
      v =
        cave > 0.02
          ? Math.max(q.y + dy, caveFloor(state, q.x, q.z, cave))
          : q.y + dy - 0.02;
    // Two cells round each point: claw tips between sole points, and coarse
    // parts (seats, the roof sign) whose corners are well away from the toe,
    // would otherwise hold a face above it.
    for (let dj = -2; dj <= 2; dj++)
      for (let di = -2; di <= 2; di++) {
        const a = ci + di,
          b = cj + dj;
        if (a < 0 || b < 0 || a >= im.nx || b >= im.nz) continue;
        const k = b * im.nx + a;
        if (v < im.h[k] - 0.01) {
          im.h[k] = v;
          changed = true;
        }
      }
  }
  if (changed) reshapeVehicle(state);
}
const dentPoint = new T.Vector3();
// How far the last deformPoint call crushed its point, 0 to 1.
let dentCrush = 0,
  dentFold = 0;
// Counts every change of a vehicle shell, for the damage record peers share.
let damageVersion = 0;
function reshapeVehicle(state) {
  damageVersion++;
  state.version = (state.version ?? 0) + 1;
  const position = state.geometry.attributes.position,
    color = state.geometry.attributes.color,
    base = state.base,
    paint = state.colors;
  state.drawn = null;
  state.tris = null;
  for (let i = 0; i < position.count; i++) {
    dentCrush = 0;
    deformPoint(
      state.cfg,
      state.dents,
      base[3 * i],
      base[3 * i + 1],
      base[3 * i + 2],
      dentPoint,
      state.imprint,
    );
    position.setXYZ(i, dentPoint.x, dentPoint.y, dentPoint.z);
    if (!paint) continue;
    // Crushed metal darkens in its folds and under the toes; crushed glass
    // crazes into pale frosted specks.
    const crush = Math.min(1, dentCrush * 1.6);
    if (state.glass[i]) {
      // Glass keeps its colour (the taxi's gloss is keyed to it) and breaks
      // along the crease and where it is crushed hardest; crackGlass draws
      // the fracture lines from this.
      state.crack.setX(
        i,
        Math.min(
          1,
          1.2 * Math.max(0, dentFold) + 1.5 * Math.max(0, crush - 0.65),
        ),
      );
    } else {
      // Darker in the folds, darkest along the crease lines.
      const shade = Math.max(0.5, 1 - 0.3 * crush - 0.2 * Math.abs(dentFold));
      color.setXYZ(
        i,
        paint[3 * i] * shade,
        paint[3 * i + 1] * shade,
        paint[3 * i + 2] * shade,
      );
    }
  }
  position.needsUpdate = true;
  if (paint) color.needsUpdate = true;
  if (state.crack) state.crack.needsUpdate = true;
  if (state.smooth) state.geometry.computeVertexNormals();
  if (state.handle) {
    const load = state.dents.reduce((m, d) => Math.max(m, d.depth), 0);
    // Any load folds the column back down into the deck, its grip on the
    // road past the tail, clear of the toes that stand on the deck; unloaded
    // it stands.
    // It falls away from the toes: past the tail, or past the nose when the
    // dinosaur stands on it facing the tail (chosen when the load comes on).
    if (load <= 0) state.foldNose = false;
    else if (state.foldNose === undefined || state.foldLoad <= 0)
      state.foldNose = !!state.prop && Math.cos(state.prop.rotation.y - dino.rotation.y) < 0;
    state.foldLoad = load;
    state.handle.rotation.x =
      -0.12 + (state.foldNose ? 1 : -1) * Math.min(1, load * 4) * 1.57;
  }
}
// Intact top height under a local point, or 0 off the vehicle.
function baseTop(state, lx, lz) {
  const g = state.grid,
    i = Math.round((lx - g.x0) / g.cell),
    j = Math.round((lz - g.z0) / g.cell);
  return i < 0 || j < 0 || i >= g.nx || j >= g.nz ? 0 : g.top[j * g.nx + i];
}
const scratchDents = [0, 1, 2, 3, 4].map(() => ({
  x: 0,
  z: 0,
  ux: 0,
  uz: 1,
  depth: 0,
}));
// Dents as they would be after pressing (x, z) to depth; null leaves them be.
function dentsWith(state, press) {
  if (!press) return state.dents;
  let merged = false;
  state.dents.forEach((d, k) => {
    const s = Object.assign(scratchDents[k], d);
    s.ha = d.ha ?? 0;
    s.hc = d.hc ?? 0;
    if (!merged && Math.hypot(d.x - press.x, d.z - press.z) < 0.6) {
      s.depth = Math.max(d.depth, press.depth);
      s.ha = Math.max(s.ha, press.ha ?? 0);
      s.hc = Math.max(s.hc, press.hc ?? 0);
      merged = true;
    }
  });
  const list = scratchDents.slice(0, state.dents.length);
  if (!merged) {
    const s = Object.assign(scratchDents[state.dents.length], press);
    s.ha = press.ha ?? 0;
    s.hc = press.hc ?? 0;
    list.push(s);
  }
  return list;
}
// The top of the shell as drawn now, prints included and yielding parts left
// out; rebuilt on the first read after the shell changes.
function drawnTop(state, lx, lz, nearest = false) {
  state.drawn ??= topHeights(state.geometry, 0.06, state.yields);
  // Bilinear between the four nodes around (lx, lz); off the grid is 0. The
  // nearest node alone reads a tyre crest 3 cm past the tyre's end.
  const g = state.drawn,
    fx = (lx - g.x0) / g.cell,
    fz = (lz - g.z0) / g.cell,
    i = Math.floor(fx),
    j = Math.floor(fz),
    u = fx - i,
    v = fz - j,
    at = (a, b) =>
      a < 0 || b < 0 || a >= g.nx || b >= g.nz ? 0 : g.top[b * g.nx + a];
  // Nearest node: keeps a flat end at full height up to its edge (only for
  // reads that stay inside the shell's length).
  if (nearest) return at(Math.round(fx), Math.round(fz));
  return (
    (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) +
    (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v
  );
}
// The top of the shell as drawn now, read from its triangles at (lx, lz),
// or 0 off it. Exact where the 6 cm grid is not: at a bumper or side wall
// the grid's nodes either hold a toe in the air beside the wall or let a
// heel sink into it. Triangles are bucketed per 10 cm cell, rebuilt with
// drawnTop after the shell changes.
// With all, yielding parts count too: only a planted foot's print flattens
// them, so a swinging foot passes over them as drawn.
function meshTop(state, lx, lz, all = false) {
  if (!state.drawn || !state.tris) {
    state.drawn ??= topHeights(state.geometry, 0.06, state.yields);
    state.tris = bucketTriangles(state.geometry, 0.1, state.yields);
    state.trisAll = null;
  }
  if (all && state.yields)
    state.trisAll ??= bucketTriangles(state.geometry, 0.1);
  const b = all && state.yields ? state.trisAll : state.tris,
    i = Math.floor((lx - b.x0) / b.cell),
    j = Math.floor((lz - b.z0) / b.cell);
  if (i < 0 || j < 0 || i >= b.nx || j >= b.nz) return 0;
  const P = state.geometry.attributes.position.array,
    I = state.geometry.index.array,
    k = j * b.nx + i;
  let top = 0;
  for (let n = b.start[k]; n < b.start[k + 1]; n++) {
    const t = b.list[n],
      a = 3 * I[t],
      c = 3 * I[t + 1],
      e = 3 * I[t + 2],
      den =
        (P[c + 2] - P[e + 2]) * (P[a] - P[e]) +
        (P[e] - P[c]) * (P[a + 2] - P[e + 2]);
    if (Math.abs(den) < 1e-12) continue;
    const l1 =
        ((P[c + 2] - P[e + 2]) * (lx - P[e]) +
          (P[e] - P[c]) * (lz - P[e + 2])) /
        den,
      l2 =
        ((P[e + 2] - P[a + 2]) * (lx - P[e]) +
          (P[a] - P[e]) * (lz - P[e + 2])) /
        den,
      l3 = 1 - l1 - l2;
    if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
    top = Math.max(top, l1 * P[a + 1] + l2 * P[c + 1] + l3 * P[e + 1]);
  }
  return top;
}
// What a swinging foot's sole point must clear: the shell as drawn, roof
// sign included (only a planted print flattens it), within 5 cm of the point:
// sole points are one per 6 cm cell, and the claw tips between them reach
// over a sign's or a windshield's edge.
const SWING_RING = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [
  0.05 * Math.cos((k * Math.PI) / 4),
  0.05 * Math.sin((k * Math.PI) / 4),
]);
// A planted sole meets the same 5 cm ring, yielding parts left out, where
// the grid says the shell is within reach: a claw tip at a parked
// neighbour's bumper otherwise stands inside it.
function plantedTop(state, lx, lz) {
  let top = meshTop(state, lx, lz);
  // Only while riding (feet up on a deck, toes out over a neighbour); on
  // foot the ring would stand a planted sole up on a passing car's sill.
  if (!rideType || drawnTop(state, lx, lz) <= 0.02) return top;
  for (const [dx, dz] of SWING_RING)
    top = Math.max(top, meshTop(state, lx + dx, lz + dz));
  return top;
}
function swingTop(state, lx, lz) {
  let top = meshTop(state, lx, lz, true);
  for (const [dx, dz] of SWING_RING)
    top = Math.max(top, meshTop(state, lx + dx, lz + dz, true));
  return top;
}
// The triangles (first index of each) over each cell, as one sorted list.
function bucketTriangles(geometry, cell, skip = null) {
  const P = geometry.attributes.position.array,
    I = geometry.index.array;
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox,
    nx = Math.ceil((max.x - min.x) / cell) + 1,
    nz = Math.ceil((max.z - min.z) / cell) + 1,
    start = new Uint32Array(nx * nz + 1),
    span = (t) => {
      const a = 3 * I[t],
        b = 3 * I[t + 1],
        c = 3 * I[t + 2];
      return [
        Math.floor((Math.min(P[a], P[b], P[c]) - min.x) / cell),
        Math.floor((Math.max(P[a], P[b], P[c]) - min.x) / cell),
        Math.floor((Math.min(P[a + 2], P[b + 2], P[c + 2]) - min.z) / cell),
        Math.floor((Math.max(P[a + 2], P[b + 2], P[c + 2]) - min.z) / cell),
      ];
    },
    keep = [];
  for (let t = 0; t < I.length; t += 3) {
    if (skip && skip(I[t]) && skip(I[t + 1]) && skip(I[t + 2])) continue;
    keep.push(t);
    const [x0, x1, z0, z1] = span(t);
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) start[z * nx + x + 1]++;
  }
  for (let k = 0; k < nx * nz; k++) start[k + 1] += start[k];
  const list = new Uint32Array(start[nx * nz]),
    fill = start.slice(0, nx * nz);
  for (const t of keep) {
    const [x0, x1, z0, z1] = span(t);
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) list[fill[z * nx + x]++] = t;
  }
  return { x0: min.x, z0: min.z, cell, nx, nz, start, list };
}
function deformedTop(state, lx, lz, press) {
  const y = baseTop(state, lx, lz);
  if (y <= 0.02) return 0;
  // Without the imprint: the feet stand on the cave, and the imprint only
  // takes away shell that would be above a toe. Read with it, a foot would
  // press itself deeper every frame.
  return deformPoint(state.cfg, dentsWith(state, press), lx, y, lz, dentPoint)
    .y;
}
// Presses a dent; returns true if the shell changed. A dent never moves or
// gets shallower, so the crease stays where the foot first came down.
function pressVehicle(state, press) {
  const near = state.dents.find(
    (d) => Math.hypot(d.x - press.x, d.z - press.z) < 0.6,
  );
  let dent = near;
  if (near) {
    const wider =
      (press.ha ?? 0) > (near.ha ?? 0) + 1e-3 ||
      (press.hc ?? 0) > (near.hc ?? 0) + 1e-3;
    if (press.depth <= near.depth + 1e-4 && !wider) return false;
    near.depth = Math.max(near.depth, press.depth);
    if (wider) {
      near.ha = Math.max(near.ha ?? 0, press.ha ?? 0);
      near.hc = Math.max(near.hc ?? 0, press.hc ?? 0);
    }
  } else if (press.depth > 0) {
    if (state.dents.length >= 4)
      state.dents.sort((a, b) => b.depth - a.depth).pop();
    dent = { ...press };
    state.dents.push(dent);
  } else return false;
  reshapeVehicle(state);
  dentDebris(state, dent);
  return true;
}
// Effects (Request 6): glass and trim fly once per real deepening of a
// dent, at the dent. The standing load (STAND) is not damage; past it, each
// further 0.2 of depth sheds once.
function dentDebris(state, dent) {
  const shed = Math.max(dent.shed ?? 0, STAND);
  if (dent.depth < shed + 0.2 || !state.prop) return;
  const prop = state.prop,
    a = prop.rotation.y,
    c = Math.cos(a),
    s = Math.sin(a);
  effects.crush(
    prop.position.x + dent.x * c + dent.z * s,
    prop.position.y + baseTop(state, dent.x, dent.z),
    prop.position.z - dent.x * s + dent.z * c,
    "dent",
    dent.depth - shed,
  );
  dent.shed = dent.depth;
}
// Effects (Request 6): debris at each parked car this crush flattened.
function crushParked(x, z, radius) {
  const hit = parked.crush(x, z, radius);
  for (const n of hit) {
    const car = parked.carAt?.(n);
    if (car) effects.crush(car.x, car.y + car.h * 0.7, car.z, "car", 1);
  }
  return hit;
}
function clearVehicle(state) {
  state.contact = null;
  const printed = state.imprint?.h.some(Number.isFinite);
  state.imprint?.h.fill(Infinity);
  if (!state.dents.length && !printed) return;
  state.dents.length = 0;
  reshapeVehicle(state);
}
const minibusPaint = new T.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.56,
  metalness: 0.12,
});
const minibusGlass = new T.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.14,
  metalness: 0.2,
  transparent: true,
  opacity: 0.29,
  depthWrite: false,
});
// Crushed glass: a fine fracture pattern (3D cells about 7 cm across, laid
// out in the pane's intact position) whose cell edges turn into pale, rough,
// opaque cracks as the vertex "crack" value rises; between them the glass
// stays dark and glossy, a little darker where it is broken. Meshes without
// the attribute read 0 and draw as before. Adds to any existing patch.
function crackGlass(material) {
  const prior = material.onBeforeCompile,
    key = material.customProgramCacheKey?.() ?? "";
  material.userData.cracks = true;
  material.onBeforeCompile = (shader, renderer) => {
    prior?.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec4 crack;\nvarying vec4 vCrack;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvCrack = crack;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec4 vCrack;
        vec3 crackHash(vec3 p) {
          p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
          return fract(sin(p) * 43758.5453);
        }
        // Distance to the nearest cell edge of a 3D Voronoi pattern.
        float crackEdge(vec3 p) {
          vec3 i = floor(p), f = fract(p);
          float d1 = 8.0, d2 = 8.0;
          for (int z = -1; z <= 1; z++)
            for (int y = -1; y <= 1; y++)
              for (int x = -1; x <= 1; x++) {
                vec3 o = vec3(x, y, z), r = o + crackHash(i + o) - f;
                float d = dot(r, r);
                if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
              }
          return sqrt(d2) - sqrt(d1);
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float crackLine = 0.0;
        if (vCrack.x > 0.02) {
          float broken = smoothstep(0.02, 0.6, vCrack.x);
          crackLine = broken * (1.0 - smoothstep(0.03, 0.09, crackEdge(vCrack.yzw * 14.0)));
          // Finer secondary crazing near the worst of it.
          crackLine = max(crackLine, smoothstep(0.75, 1.0, vCrack.x) * (1.0 - smoothstep(0.02, 0.06, crackEdge(vCrack.yzw * 37.0))));
          diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.35 * broken), vec3(0.8, 0.82, 0.82), crackLine);
          diffuseColor.a = mix(diffuseColor.a, 1.0, max(crackLine, 0.25 * broken));
        }`,
      )
      .replace(
        "#include <normal_fragment_begin>",
        `roughnessFactor = mix(roughnessFactor, 0.8, crackLine);
        metalnessFactor = mix(metalnessFactor, 0.0, crackLine);
        #include <normal_fragment_begin>`,
      );
  };
  material.customProgramCacheKey = () => `${key}-cracks`;
  material.needsUpdate = true;
}
crackGlass(minibusGlass);
// Remove complete grid cells so the opening has a continuous edge under its gasket.
function cutWindowCells(geo, inside) {
  const points = geo.attributes.position,
    index = geo.index;
  const solid = [];
  for (let i = 0; i < index.count; i += 6) {
    const a = index.getX(i),
      b = index.getX(i + 5);
    // PlaneGeometry and BoxGeometry share the diagonal between indices 1 and 2.
    const lo = index.getX(i + 1),
      hi = index.getX(i + 2);
    if (
      inside(
        (points.getX(lo) + points.getX(hi)) / 2,
        (points.getY(lo) + points.getY(hi)) / 2,
        (points.getZ(lo) + points.getZ(hi)) / 2,
      )
    )
      continue;
    solid.push(a, lo, hi, index.getX(i + 3), index.getX(i + 4), b);
  }
  geo.setIndex(solid);
}
function passengerMinibus() {
  const p = group(scene),
    paint = 0xecad32,
    glass = 0x455f68,
    rubber = 0x303534;
  const skin = new T.BoxGeometry(2.12, 1.72, 4.65, 12, 8, 44);
  const points = skin.attributes.position,
    v = new T.Vector3(),
    core = new T.Vector3();
  // Form the shell from a rounded section, then rake the cab and cut both arches.
  const rake = (y) => 0.61 * T.MathUtils.smoothstep(y, 1.12, 2.18);
  for (let i = 0; i < points.count; i++) {
    v.fromBufferAttribute(points, i);
    core.set(
      T.MathUtils.clamp(v.x, -0.87, 0.87),
      T.MathUtils.clamp(v.y, -0.67, 0.67),
      T.MathUtils.clamp(v.z, -2.135, 2.135),
    );
    v.sub(core).normalize().multiplyScalar(0.19).add(core);
    v.y += 1.33;
    const dist = Math.min(Math.abs(v.z - 1.41), Math.abs(v.z + 1.4));
    const arch = dist < 0.55 ? Math.sqrt(0.55 * 0.55 - dist * dist) : 0;
    v.y += arch * (1 - T.MathUtils.smoothstep(v.y, 0.47, 1.3));
    v.z -= rake(v.y) * T.MathUtils.smoothstep(v.z, 1.23, 2.135);
    points.setXYZ(i, v.x, v.y, v.z);
  }
  const windows = [-1.71, -0.85, 0.01, 0.87];
  cutWindowCells(skin, (x, y, z) => {
    if (Math.abs(x) > 0.99 && Math.abs(y - 1.68) < 0.33)
      return windows.some((center) => Math.abs(z - center) < 0.364);
    return z > 1.62 && Math.abs(x) < 0.86 && Math.abs(y - 1.66) < 0.39;
  });
  skin.computeVertexNormals();
  mesh(p, skin, paint, 0, 0, 0, 1, 1, 1);
  function pane(w, h, r, depth) {
    const grid = new T.PlaneGeometry(w, h, 12, 8);
    const pos = grid.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i);
      const cx = T.MathUtils.clamp(x, -w / 2 + r, w / 2 - r);
      const cy = T.MathUtils.clamp(y, -h / 2 + r, h / 2 - r);
      const length = Math.hypot(x - cx, y - cy);
      const scale = length > r ? r / length : 1;
      pos.setXYZ(i, cx + (x - cx) * scale, cy + (y - cy) * scale, depth);
    }
    return grid;
  }
  const windowTrim = pane(0.79, 0.71, 0.081, 0.031),
    sideGlass = pane(0.734, 0.653, 0.063, 0.024);
  cutWindowCells(
    windowTrim,
    (x, y) => Math.abs(x) < 0.34 && Math.abs(y) < 0.31,
  );
  block(p, 0x4f4b42, 0, 0.86, -0.02, 1.99, 0.14, 4.2);
  block(p, 0x49463e, 0, 1.44, -2.18, 1.94, 0.99, 0.07);
  mesh(p, panelBox, 0x575449, 0, 2.105, -0.23, 1.87, 0.06, 3.77);
  block(p, 0x3b4240, 0, 1.2, 1.66, 1.88, 0.13, 0.56);
  const steering = new T.TorusGeometry(0.17, 0.023, 4, 12);
  mesh(p, steering, 0x333735, -0.54, 1.39, 1.44, 1, 1, 1).rotation.x = -0.48;
  for (const a of [-1.05, 1.05, Math.PI]) {
    block(
      p,
      rubber,
      -0.54 + 0.08 * Math.sin(a),
      1.39 + 0.08 * Math.cos(a),
      1.443,
      0.023,
      0.165,
      0.025,
    ).rotation.z = -a;
  }
  for (const z of [-1.64, -0.78, 0.08, 0.98]) {
    for (const x of [-0.53, 0.53]) {
      block(p, 0x506466, x, 1.03, z, 0.55, 0.14, 0.48);
      block(p, 0x425455, x, 1.32, z - 0.21, 0.55, 0.53, 0.09).rotation.x =
        -0.11;
      oval(p, 0x384949, x, 1.64, z - 0.24, 0.188, 0.118, 0.068);
    }
  }
  for (const side of [-1, 1]) {
    for (const z of windows) {
      for (const [g, c, x] of [
        [windowTrim, rubber, 1.054],
        [sideGlass, glass, 1.082],
      ]) {
        mesh(p, g, c, side * x, 1.68, z, 1, 1, 1).rotation.y =
          (side * Math.PI) / 2;
      }
      block(p, 0x989e93, side * 1.112, 1.81, z, 0.012, 0.025, 0.7);
    }
    for (const z of [-1.4, 1.41]) {
      const tire = new T.LatheGeometry(
        [
          [0.23, -0.13],
          [0.4, -0.136],
          [0.47, -0.11],
          [0.5, -0.055],
          [0.5, 0.055],
          [0.47, 0.11],
          [0.4, 0.136],
          [0.23, 0.13],
        ].map(([r, y]) => new T.Vector2(r, y)),
        22,
      );
      mesh(p, tire, 0x272827, side * 0.992, 0.51, z, 1, 1, 1).rotation.z =
        Math.PI / 2;
      cylinder(
        p,
        0x747775,
        side * 1.126,
        0.51,
        z,
        0.285,
        0.032,
        14,
      ).rotation.z = Math.PI / 2;
      cylinder(
        p,
        0xb5b4a7,
        side * 1.149,
        0.51,
        z,
        0.132,
        0.052,
        10,
      ).rotation.z = Math.PI / 2;
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        cylinder(
          p,
          rubber,
          side * 1.146,
          0.51 + Math.sin(a) * 0.212,
          z + Math.cos(a) * 0.212,
          0.042,
          0.016,
          5,
        ).rotation.z = Math.PI / 2;
      }
    }
    block(p, 0x674f31, side * 1.066, 1.185, -0.17, 0.025, 0.055, 3.91);
    block(p, rubber, side * 1.071, 0.81, 0.44, 0.029, 0.62, 0.018);
    block(p, rubber, side * 1.085, 1.23, 0.63, 0.032, 0.055, 0.18);
    block(p, rubber, side * 1.125, 1.52, 1.5, 0.16, 0.052, 0.061);
    oval(p, rubber, side * 1.219, 1.58, 1.5, 0.083, 0.14, 0.093);
    // PLAYER-19: headlamp units in a chrome bezel, a dark housing with
    // twin round lenses and an amber indicator at the outer end, instead of
    // a flat cream block.
    block(p, 0x979889, side * 0.77, 1.104, 2.316, 0.41, 0.19, 0.07);
    block(p, 0x23292a, side * 0.77, 1.104, 2.334, 0.38, 0.16, 0.05);
    for (const dx of [-0.085, 0.055]) {
      cylinder(p, 0x979889, side * (0.77 + dx), 1.104, 2.357, 0.064, 0.012, 16).rotation.x = Math.PI / 2;
      cylinder(p, 0xfff1d0, side * (0.77 + dx), 1.104, 2.362, 0.052, 0.014, 16).rotation.x = Math.PI / 2;
    }
    block(p, 0xe8932e, side * 0.925, 1.104, 2.352, 0.045, 0.12, 0.03);
    // Tail lamp: a dark housing with red, amber and reversing segments.
    block(p, rubber, side * 0.89, 1.04, -2.305, 0.17, 0.43, 0.07);
    block(p, 0xa6382c, side * 0.89, 1.135, -2.33, 0.14, 0.2, 0.03);
    block(p, 0xe8932e, side * 0.89, 0.965, -2.33, 0.14, 0.09, 0.03);
    block(p, 0xe9e6dc, side * 0.89, 0.875, -2.33, 0.14, 0.06, 0.03);
    // Bumper ends wrapping round the corners, with a fog lamp.
    block(p, rubber, side * 0.97, 0.735, 2.2, 0.11, 0.18, 0.3);
    cylinder(p, 0xe9e6dc, side * 0.75, 0.735, 2.36, 0.045, 0.012, 12).rotation.x = Math.PI / 2;
  }
  // Follow the shell rake with a tessellated windscreen so the glass stays seated.
  for (const [w, h, c, z] of [
    [1.86, 0.83, rubber, 2.338],
    [1.78, 0.76, glass, 2.354],
  ]) {
    const screen = new T.PlaneGeometry(w, h, 12, 12),
      pts = screen.attributes.position;
    for (let i = 0; i < pts.count; i++) {
      const y = pts.getY(i) + 1.66;
      pts.setXYZ(i, pts.getX(i), y, z - rake(y));
    }
    if (c === rubber)
      cutWindowCells(
        screen,
        (x, y) => Math.abs(x) < 0.81 && Math.abs(y - 1.66) < 0.32,
      );
    screen.computeVertexNormals();
    mesh(p, screen, c, 0, 0, 0, 1, 1, 1);
  }
  block(p, rubber, 0, 0.735, 2.309, 2.03, 0.18, 0.1);
  // PLAYER-19: the back is no longer a blank panel: a rear window in its
  // rubber seal, a bumper, the plate, a handle and the door's shut line.
  block(p, rubber, 0, 1.62, -2.34, 1.56, 0.6, 0.04);
  block(p, glass, 0, 1.62, -2.358, 1.48, 0.52, 0.03);
  block(p, rubber, 0, 0.735, -2.3, 2.03, 0.18, 0.1);
  block(p, rubber, 0, 0.98, -2.34, 0.48, 0.14, 0.02);
  block(p, 0xefe6c7, 0, 0.98, -2.354, 0.44, 0.11, 0.02);
  block(p, 0x979889, 0.32, 1.22, -2.345, 0.16, 0.035, 0.03);
  for (const x of [-0.8, 0.8])
    block(p, rubber, x, 1.3, -2.335, 0.014, 1.0, 0.02);
  block(p, rubber, 0, 1.05, 2.327, 0.88, 0.2, 0.042);
  for (const y of [0.992, 1.052, 1.112])
    block(p, 0x979889, 0, y, 2.354, 0.79, 0.019, 0.023);
  block(p, 0xefe6c7, 0, 0.845, 2.338, 0.44, 0.111, 0.038);
  for (const x of [-0.65, -0.33, 0, 0.33, 0.65])
    mesh(p, roofRib, 0xe8ab43, x, 2.201, -0.33, 0.029, 0.03, 3.36);
  // Keep the dent indexed across material groups so glazing follows the same crease.
  const panels = p.children.slice();
  const glassParts = panels.filter((m) => m.material === materials.get(glass));
  for (const m of glassParts) {
    p.remove(m);
    p.add(m);
  }
  const glassIndices = glassParts.reduce(
    (sum, m) =>
      sum + (m.geometry.index?.count ?? m.geometry.attributes.position.count),
    0,
  );
  bake(p, true);
  const body = p.children[0],
    geometry = body.geometry;
  const split = geometry.index.count - glassIndices;
  geometry.addGroup(0, split, 0);
  geometry.addGroup(split, glassIndices, 1);
  body.material = [minibusPaint, minibusGlass];
  return p;
}
// PLAYER-18/19 TAXI: a white electric sedan (the Yerevan fleet's Hongqi,
// from the owner's photo; shape and livery only, no badge): a long sculpted
// bonnet, a flowing rounded roof, flared wheel arches, split curved LED
// lamps in black C-shaped surrounds, a dark grille slotted by raised white
// bars, a thin red stripe down the bonnet and a lit TAXI roof sign.
const TAXI_SIGN = 0xf6c400,
  TAXI_LED = 0xf3fbff;
function taxi() {
  const p = group(scene),
    paint = 0xf0f1ec,
    // The dent code recognises glazing by this colour and crazes it.
    glass = 0x334b54,
    trim = 0x1d2221,
    chrome = 0xc4c8c8,
    S = T.MathUtils.smoothstep,
    lerp = T.MathUtils.lerp,
    clamp = T.MathUtils.clamp;
  const halfL = 2.025,
    round = [0.24, 0.13, 0.34],
    { wheelZ } = VEHICLE.taxi;
  // PLAYER-19: side profile as one smooth spline, nose to tail: a long low
  // bonnet, a raked windscreen flowing into a rounded roof that peaks at
  // 1.635 (the ride height the dent code expects), a sloping rear screen
  // and a short high boot. Sampled once into a table read by top().
  const profile = new T.SplineCurve(
    [
      [2.025, 0.76],
      [1.93, 0.85],
      [1.6, 0.915],
      [1.15, 0.955],
      [0.88, 0.985],
      [0.3, 1.42],
      [-0.25, 1.635],
      [-0.75, 1.6],
      [-1.32, 1.12],
      [-1.62, 1.075],
      [-1.95, 1.04],
      [-2.025, 0.97],
    ].map(([z, y]) => new T.Vector2(z, y)),
  );
  const table = profile.getSpacedPoints(600).sort((a, b) => a.x - b.x);
  const line = (z) => {
    let lo = 0,
      hi = table.length - 1;
    if (z <= table[0].x) return table[0].y;
    if (z >= table[hi].x) return table[hi].y;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (table[m].x <= z) lo = m;
      else hi = m;
    }
    const a = table[lo],
      b = table[hi];
    return a.y + ((z - a.x) / Math.max(1e-6, b.x - a.x)) * (b.y - a.y);
  };
  const top = (z) => (line(z - 0.03) + line(z) + line(z + 0.03)) / 3;
  // Underside, lifted into round arches over the wheels at the flanks.
  const ARCH = 0.47;
  const bottom = (X, Z) => {
    const f = S(Math.abs(X), 0.58, 0.8);
    let y = 0.25;
    for (const wz of wheelZ) {
      const d = Math.abs(Z - wz);
      if (d < ARCH)
        y = Math.max(y, 0.25 + f * (0.16 + Math.sqrt(ARCH * ARCH - d * d)));
    }
    return y;
  };
  // Half width at a height: flanks bowed out to their widest at 0.6 m and
  // tucked in at the sill, a crisp shoulder at the belt, then a glasshouse
  // leaning in to a narrow rounded roof.
  const half = (y) =>
    0.95 -
    0.05 * ((Math.min(y, 0.97) - 0.6) / 0.37) ** 2 -
    0.025 * S(y, 0.96, 1.02) -
    0.215 * clamp((y - 1.0) / 0.635, 0, 1) ** 0.9;
  // Wheel-arch flares over each axle on the lower flank.
  const flare = (y, Z) => {
    let f = 0;
    for (const wz of wheelZ) f = Math.max(f, Math.exp(-(((Z - wz) / 0.62) ** 2)));
    return 1 + 0.03 * f * (1 - S(y, 0.82, 0.98));
  };
  // Two raised ribs down the bonnet, as on the car's sculpted hood.
  const ribs = (X, Z) =>
    0.028 *
    Math.exp(-(((Math.abs(X) - 0.6) / 0.12) ** 2)) *
    S(Z, 0.95, 1.35) *
    (1 - S(Z, 1.8, 2.0));
  const o = new T.Vector3();
  // A point of a 1.9 x 1 x 4.05 box, rounded at its edges and then bent into
  // the car. Everything that hugs the body goes through here, so it lies on
  // the same surface and the glass has smooth, straight-cut edges.
  function shell(X, Y, Z) {
    const cx = clamp(X, round[0] - 0.95, 0.95 - round[0]),
      cy = clamp(Y, round[1] - 0.5, 0.5 - round[1]),
      cz = clamp(Z, round[2] - halfL, halfL - round[2]);
    const dx = (X - cx) / round[0],
      dy = (Y - cy) / round[1],
      dz = (Z - cz) / round[2],
      len = Math.hypot(dx, dy, dz);
    if (len > 1e-9) {
      X = cx + (dx / len) * round[0];
      Y = cy + (dy / len) * round[1];
      Z = cz + (dz / len) * round[2];
    }
    const b = bottom(X, Z),
      t = top(Z) + ribs(X, Z) * S(Y, 0.25, 0.5),
      y = b + (Y + 0.5) * (t - b - 0.045 * (X / 0.95) ** 2),
      plan = 1 - 0.075 * S(Z, 1.2, halfL) ** 1.5 - 0.05 * S(-Z, 1.3, halfL);
    return o.set((X * half(y) * plan * flare(y, Z)) / 0.95, y, Z);
  }
  // The box coordinate Y that lands at height y over (X, Z).
  const level = (y, X, Z) => {
    const b = bottom(X, Z);
    return (y - b) / (top(Z) - b) - 0.5;
  };
  const skin = new T.BoxGeometry(1.9, 1, 2 * halfL, 12, 12, 60),
    pts = skin.attributes.position;
  for (let i = 0; i < pts.count; i++) {
    shell(pts.getX(i), pts.getY(i), pts.getZ(i));
    pts.setXYZ(i, o.x, o.y, o.z);
  }
  skin.computeVertexNormals();
  mesh(p, skin, paint, 0, 0, 0, 1, 1, 1);
  // A grid laid on the shell (at gives box coordinates for u, v in 0..1),
  // lifted off it along its normal, facing out towards dir.
  function patch(color, ns, nt, at, lift, dir) {
    const g = new T.PlaneGeometry(1, 1, ns, nt),
      q = g.attributes.position;
    for (let i = 0; i < q.count; i++) {
      shell(...at(q.getX(i) + 0.5, q.getY(i) + 0.5));
      q.setXYZ(i, o.x, o.y, o.z);
    }
    g.computeVertexNormals();
    const n = g.attributes.normal,
      k = q.count >> 1;
    if (n.getX(k) * dir[0] + n.getY(k) * dir[1] + n.getZ(k) * dir[2] < 0) {
      const idx = g.index.array;
      for (let i = 0; i < idx.length; i += 3)
        [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
      g.computeVertexNormals();
    }
    for (let i = 0; i < q.count; i++)
      q.setXYZ(
        i,
        q.getX(i) + n.getX(i) * lift,
        q.getY(i) + n.getY(i) * lift,
        q.getZ(i) + n.getZ(i) * lift,
      );
    g.computeVertexNormals();
    return mesh(p, g, color, 0, 0, 0, 1, 1, 1);
  }
  // Parameters running across the nose or tail and round its corners.
  const around = (a, end) => {
    const w = Math.abs(a);
    return w <= 0.95
      ? [a, end * halfL]
      : [Math.sign(a) * 0.95, end * (halfL - (w - 0.95))];
  };
  const onEnd = (end, a0, a1, y0, y1) => (u, v) => {
    const [X, Z] = around(lerp(a0, a1, u), end);
    return [X, level(lerp(y0, y1, v), X, Z), Z];
  };
  const onTop = (x0, x1, z0, z1) => (u, v) => [
    lerp(x0, x1, u),
    0.5,
    lerp(z0, z1, v),
  ];
  const onBottom = (x0, x1, z0, z1) => (u, v) => [
    lerp(x0, x1, u),
    -0.5,
    lerp(z0, z1, v),
  ];
  // Either height may follow the roof line: a function of Z.
  const onSide = (s, z0, z1, y0, y1) => (u, v) => {
    const Z = lerp(z0, z1, u),
      X = s * 0.95,
      low = typeof y0 === "function" ? y0(Z) : y0,
      high = typeof y1 === "function" ? y1(Z) : y1;
    return [X, level(lerp(low, high, v), X, Z), Z];
  };
  const up = [0, 1, 0],
    down = [0, -1, 0],
    ahead = [0, 0, 1],
    behind = [0, 0, -1];
  // Windscreen and rear screen, each in a black surround, set into the
  // raked shell; a black cowl strip at the windscreen's foot.
  patch(trim, 10, 10, onTop(-0.82, 0.82, 0.22, 0.92), 0.006, up);
  patch(glass, 10, 10, onTop(-0.76, 0.76, 0.27, 0.88), 0.012, up);
  patch(trim, 8, 1, onTop(-0.7, 0.7, 0.93, 0.99), 0.005, up);
  patch(trim, 10, 8, onTop(-0.8, 0.8, -1.33, -0.8), 0.006, up);
  patch(glass, 10, 8, onTop(-0.74, 0.74, -1.29, -0.84), 0.012, up);
  // A small lip spoiler on the boot's trailing edge.
  patch(trim, 8, 1, onTop(-0.72, 0.72, -2.0, -1.96), 0.01, up);
  // Nose: a dark grille box with raised white vertical bars, so each slot
  // reads as a recess; a black intake with a chrome lip under it and the
  // plate on the intake.
  patch(0x15191a, 12, 3, onEnd(1, -0.6, 0.6, 0.43, 0.6), 0.004, ahead);
  for (let k = 0; k < 13; k++) {
    const x = -0.54 + k * 0.09,
      h = 0.15 - 0.045 * (x / 0.54) ** 2,
      zf = 2.022 - 0.07 * (x / 0.95) ** 2;
    block(p, paint, x, 0.443 + h / 2, zf, 0.026, h, 0.05);
    block(p, chrome, x, 0.443 + h / 2, zf + 0.026, 0.009, h, 0.004);
  }
  patch(trim, 12, 2, onEnd(1, -0.76, 0.76, 0.26, 0.41), 0.006, ahead);
  patch(chrome, 12, 1, onEnd(1, -0.68, 0.68, 0.335, 0.348), 0.011, ahead);
  block(p, trim, 0, 0.27, 1.98, 1.5, 0.05, 0.1);
  block(p, trim, 0, 0.385, 2.03, 0.54, 0.13, 0.02);
  block(p, 0xf1f1ea, 0, 0.385, 2.037, 0.5, 0.105, 0.02);
  block(p, 0x2f4f9c, -0.225, 0.385, 2.048, 0.05, 0.105, 0.004);
  // The red stripe down the middle of the bonnet, to its leading edge.
  patch(0xa3161c, 1, 12, onTop(-0.022, 0.022, 1.42, 1.98), 0.006, up);
  // A strip laid along a curve on an end: pts are [a, y] (a across the end
  // and round its corner, as around() takes it), w its width.
  const strip = (color, s, pts, w, lift, n = 14, end = 1) => {
    const c = new T.CatmullRomCurve3(pts.map(([a, y]) => new T.Vector3(a, y, 0))),
      q = new T.Vector3(),
      t = new T.Vector3();
    patch(
      color,
      n,
      1,
      (u, v) => {
        c.getPointAt(u, q);
        c.getTangentAt(u, t);
        const a = q.x - t.y * (v - 0.5) * w,
          y = q.y + t.x * (v - 0.5) * w,
          [X, Z] = around(s * a, end);
        return [X, level(y, X, Z), Z];
      },
      lift,
      end > 0 ? ahead : behind,
    );
  };
  for (const s of [-1, 1]) {
    // Black C round each lamp: along the bonnet's edge, round the corner
    // and back in under the lamp to the intake.
    strip(trim, s, [[0.44, 0.662], [0.8, 0.668], [0.95, 0.625], [0.985, 0.52], [0.92, 0.42], [0.74, 0.37]], 0.03, 0.008, 22);
    // Split LED: a long upper blade and a shorter one under it, each lit in
    // a black slot.
    strip(trim, s, [[0.5, 0.632], [0.79, 0.638], [0.92, 0.605]], 0.03, 0.01);
    strip(TAXI_LED, s, [[0.51, 0.632], [0.79, 0.638], [0.91, 0.607]], 0.018, 0.014);
    strip(trim, s, [[0.6, 0.595], [0.79, 0.6], [0.88, 0.578]], 0.024, 0.01, 10);
    strip(TAXI_LED, s, [[0.61, 0.595], [0.79, 0.6], [0.87, 0.58]], 0.013, 0.014, 10);
    // The main lamp: a lens in a black pocket low at the corner.
    strip(trim, s, [[0.76, 0.47], [0.93, 0.478]], 0.1, 0.009, 4);
    strip(0x2a2f33, s, [[0.79, 0.47], [0.9, 0.476]], 0.06, 0.012, 4);
    strip(0xdfe6ea, s, [[0.825, 0.471], [0.865, 0.473]], 0.04, 0.016, 2);
    // Tail: a lamp cluster wrapping round each corner.
    strip(trim, s, [[0.5, 0.875], [0.8, 0.88], [1.0, 0.86], [1.12, 0.84]], 0.085, 0.008, 12, -1);
    strip(0xa3302b, s, [[0.52, 0.875], [0.8, 0.88], [0.99, 0.86], [1.1, 0.842]], 0.055, 0.012, 12, -1);
    strip(0xe9a27a, s, [[0.62, 0.873], [0.76, 0.875]], 0.018, 0.016, 4, -1);
  }
  // A red light bar right across the tail between the clusters, a chrome
  // strip under it, the plate recess and a black diffuser.
  patch(0x7c1d1c, 10, 1, onEnd(-1, -0.52, 0.52, 0.867, 0.887), 0.01, behind);
  patch(chrome, 10, 1, onEnd(-1, -0.42, 0.42, 0.79, 0.8), 0.008, behind);
  patch(trim, 12, 2, onEnd(-1, -0.95, 0.95, 0.26, 0.38), 0.006, behind);
  block(p, trim, 0, 0.58, -2.03, 0.54, 0.14, 0.02);
  block(p, 0xf1f1ea, 0, 0.58, -2.037, 0.5, 0.11, 0.02);
  // Top of the side glass: under the roof, down the pillars.
  const sill = (Z) => Math.min(1.53, top(Z) - 0.09);
  for (const s of [-1, 1]) {
    const side = [s, 0, 0];
    // Side glass with its black surround, a chrome strip round its top
    // edge, the B pillar and a chrome belt line under it.
    patch(trim, 18, 4, onSide(s, -1.27, 0.86, 0.975, (Z) => sill(Z) + 0.03), 0.006, side);
    patch(glass, 18, 4, onSide(s, -1.22, 0.81, 1.0, sill), 0.012, side);
    patch(chrome, 18, 1, onSide(s, -1.25, 0.84, (Z) => sill(Z) + 0.018, (Z) => sill(Z) + 0.034), 0.014, side);
    patch(chrome, 16, 1, onSide(s, -1.22, 0.8, 0.982, 0.994), 0.014, side);
    patch(trim, 1, 4, onSide(s, -0.2, -0.1, 0.985, (Z) => sill(Z) + 0.03), 0.018, side);
    // Door shut lines, a sculpted crease along the doors and a black rocker.
    for (const [z, y0] of [
      [0.86, 0.33],
      [-0.15, 0.33],
      [-1.03, 0.76],
    ])
      patch(trim, 1, 4, onSide(s, z - 0.006, z + 0.006, y0, 0.985), 0.005, side);
    patch(0xdcded9, 14, 1, onSide(s, -1.45, 1.45, 0.775, 0.79), 0.004, side);
    patch(
      trim,
      8,
      2,
      (u, v) => {
        const Z = lerp(-0.86, 0.86, u),
          X = s * 0.95;
        return [X, lerp(-0.5, level(0.31, X, Z), v), Z];
      },
      0.005,
      side,
    );
    // Wheel wells, flush door handles.
    for (const wz of wheelZ)
      patch(trim, 4, 12, onBottom(s * 0.5, s * 0.72, wz - 0.49, wz + 0.49), 0.01, down);
    for (const z of [0.42, -0.6])
      block(p, chrome, s * 0.952, 0.915, z, 0.02, 0.028, 0.16);
    // Door mirror: a slim arm and a rounded housing with a lamp strip.
    block(p, trim, s * 0.9, 1.04, 0.72, 0.14, 0.03, 0.05);
    oval(p, paint, s * 0.98, 1.06, 0.7, 0.085, 0.048, 0.065);
    block(p, TAXI_LED, s * 1.0, 1.047, 0.758, 0.045, 0.007, 0.01);
    block(p, 0x8a9496, s * 0.98, 1.06, 0.638, 0.07, 0.035, 0.006);
  }
  patch(trim, 1, 1, onBottom(-0.6, 0.6, -1.95, 1.95), 0.01, down);
  // Tyres with a rounded sidewall; ten-spoke alloys with a dark dish, a
  // brake disc and caliper behind, a chrome rim and a centre cap. The
  // tyres stay outside wheelX so the dent code keeps them on the road.
  const tyre = new T.LatheGeometry(
    [
      [0.21, -0.08],
      [0.235, -0.088],
      [0.31, -0.092],
      [0.36, -0.08],
      [0.383, -0.05],
      [0.39, 0],
      [0.383, 0.05],
      [0.36, 0.08],
      [0.31, 0.092],
      [0.235, 0.088],
      [0.21, 0.08],
    ].map(([a, b]) => new T.Vector2(a, b)),
    24,
  );
  const lip = new T.RingGeometry(0.2, 0.235, 24, 1),
    dish = new T.CircleGeometry(0.205, 20),
    disc = new T.CircleGeometry(0.15, 16);
  const { wheelY } = VEHICLE.taxi;
  for (const s of [-1, 1])
    for (const z of wheelZ) {
      mesh(p, tyre, 0x232625, s * 0.886, wheelY, z, 1, 1, 1).rotation.z = Math.PI / 2;
      mesh(p, disc, 0x6d6f6c, s * 0.915, wheelY, z, 1, 1, 1).rotation.y = (s * Math.PI) / 2;
      block(p, 0xa3161c, s * 0.92, wheelY + 0.1, z - s * 0.05, 0.03, 0.09, 0.07);
      mesh(p, dish, 0x2c2f31, s * 0.932, wheelY, z, 1, 1, 1).rotation.y = (s * Math.PI) / 2;
      mesh(p, lip, chrome, s * 0.968, wheelY, z, 1, 1, 1).rotation.y = (s * Math.PI) / 2;
      for (let k = 0; k < 10; k++) {
        const a = ((k + (k % 2 ? 0.18 : -0.18) / 2) * 2 * Math.PI) / 10;
        block(
          p,
          chrome,
          s * 0.952,
          wheelY + Math.cos(a) * 0.12,
          z + Math.sin(a) * 0.12,
          0.022,
          0.16,
          0.032,
        ).rotation.x = a;
      }
      cylinder(p, chrome, s * 0.958, wheelY, z, 0.06, 0.04, 14).rotation.z = Math.PI / 2;
      cylinder(p, trim, s * 0.976, wheelY, z, 0.035, 0.012, 10).rotation.z = Math.PI / 2;
    }
  // Roof sign on a black plinth, seated on the roof at its peak. Both are
  // subdivided, so they fold under a toe and follow the print instead of
  // bridging it with one large triangle.
  const signZ = -0.25,
    signY = top(signZ) + 0.005;
  mesh(p, panelBox, trim, 0, signY + 0.02, signZ, 0.56, 0.04, 0.2);
  mesh(p, panelBox, TAXI_SIGN, 0, signY + 0.155, signZ, 0.66, 0.22, 0.25);
  // "TAXI" in strokes [x, y, width, height, angle] within a 9 x 12 cm letter.
  const L = Math.hypot(0.068, 0.12),
    slant = Math.atan2(0.12, 0.068);
  const letters = [
    [
      [0.045, 0.109, 0.09, 0.022],
      [0.045, 0.049, 0.022, 0.098],
    ],
    [
      [0.011, 0.06, 0.022, 0.12],
      [0.079, 0.06, 0.022, 0.12],
      [0.045, 0.109, 0.09, 0.022],
      [0.045, 0.06, 0.09, 0.02],
    ],
    [
      [0.045, 0.06, L, 0.022, slant],
      [0.045, 0.06, L, 0.022, -slant],
    ],
    [[0.045, 0.06, 0.022, 0.12]],
  ];
  const plate = new T.PlaneGeometry(1, 1);
  for (const face of [1, -1])
    letters.forEach((strokes, i) => {
      for (const [x, y, w, h, angle = 0] of strokes) {
        const lx = -0.2325 + i * 0.125 + x;
        mesh(
          p,
          plate,
          trim,
          face * lx,
          signY + 0.095 + y,
          signZ + face * 0.128,
          w,
          h,
          1,
        ).rotation.set(0, face < 0 ? Math.PI : 0, angle);
      }
    });
  bake(p, true);
  // Smooth paint with a clear-coat sheen; the glazing turns glossy and
  // mirror-like, the chrome metallic, picked out by their colours.
  taxi.paint ??= (() => {
    const m = new T.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.3,
        metalness: 0.12,
      }),
      near = (hex) => {
        const k = new T.Color(hex);
        return `(1.0 - step(0.03, abs(vColor.r - ${k.r.toFixed(4)}) + abs(vColor.g - ${k.g.toFixed(4)}) + abs(vColor.b - ${k.b.toFixed(4)})))`;
      };
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <metalnessmap_fragment>",
        `#include <metalnessmap_fragment>
        float pane = ${near(glass)};
        float bright = ${near(chrome)};
        roughnessFactor = mix(roughnessFactor, 0.05, pane);
        metalnessFactor = mix(metalnessFactor, 0.55, pane);
        roughnessFactor = mix(roughnessFactor, 0.22, bright);
        metalnessFactor = mix(metalnessFactor, 0.95, bright);`,
      );
      // The LED blades and the roof sign glow faintly, picked out the same way.
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += vColor.rgb * (0.9 * ${near(TAXI_LED)} + 0.35 * ${near(TAXI_SIGN)} + 0.25 * ${near(0xa3302b)});
        // Glazing picks up a pale sky sheen at grazing angles and on its
        // upward-facing slopes, so it reads as glass instead of black paint.
        {
          float glaze = ${near(glass)};
          float facing = abs(dot(normalize(normal), normalize(vViewPosition)));
          totalEmissiveRadiance += glaze * vec3(0.55, 0.62, 0.7) * (0.05 + 0.32 * pow(1.0 - facing, 2.5));
        }`,
      );
    };
    m.customProgramCacheKey = () => "taxi-glass";
    return m;
  })();
  p.children[0].material = taxi.paint;
  prepareRoofDent(p, "taxi");
  return p;
}
// The scooter's steering column, in its own frame (y up the column, from the
// hinge at pivot on the deck): tubes [from, to, radius] and boxes [x, y, z,
// width, height, depth]. Folded down by a load, it lies along the deck.
const COLUMN = {
  pivot: [0, 0.29, 0.7],
  tubes: [
    [0, 1.12, 0.095, 0x45ae96],
    [1.085, 1.635, 0.064, 0x455457],
  ],
  boxes: [
    [0, 1.66, 0, 0.89, 0.12, 0.14, 0x313737],
    [0, 1.57, 0.1, 0.16, 0.13, 0.1, 0xe8dbb6],
  ],
};
// The top of the folded column over (lx, lz) in the scooter's frame, or 0.
// It is a separate part the shell does not hold, so a sole on the deck would
// otherwise sink through it. An upright column is left to the stomp to fold.
function columnTop(state, lx, lz) {
  const r = state.handle.rotation.x,
    c = Math.cos(r),
    s = Math.sin(r);
  if (Math.abs(s) < 0.7) return 0;
  const [px, py, pz] = COLUMN.pivot,
    dx = lx - px,
    dz = lz - pz;
  let top = 0;
  // Axis (0, c, s): a point (dx, dy, dz) is on a tube where its distance
  // from the axis, dx² + (dy·s − dz·c)², is the radius squared.
  for (const [y0, y1, rad] of COLUMN.tubes) {
    if (dx * dx >= rad * rad) continue;
    const dy = (dz * c + Math.sign(s) * Math.sqrt(rad * rad - dx * dx)) / s,
      t = dy * c + dz * s;
    if (t >= y0 && t <= y1) top = Math.max(top, py + dy);
  }
  // A box: the column frame's y and z along the vertical line are linear in
  // its height dy; keep the heights inside both slabs.
  for (const [bx, by, bz, w, h, d] of COLUMN.boxes) {
    if (Math.abs(dx - bx) > w / 2) continue;
    let lo = -Infinity,
      hi = Infinity;
    for (const [k, k0, mid, half] of [
      [c, dz * s, by, h / 2],
      [-s, dz * c, bz, d / 2],
    ]) {
      if (Math.abs(k) < 1e-6) {
        if (Math.abs(k0 - mid) > half) lo = Infinity;
        continue;
      }
      const a = (mid - half - k0) / k,
        b = (mid + half - k0) / k;
      lo = Math.max(lo, Math.min(a, b));
      hi = Math.min(hi, Math.max(a, b));
    }
    if (lo <= hi) top = Math.max(top, py + hi);
  }
  return top;
}
function scooter() {
  const p = group(scene);
  // Subdivided so the deck can bend between the wheels.
  mesh(p, panelBox, 0x45ae96, 0, 0.32, 0, 0.45, 0.14, 1.46);
  mesh(p, panelBox, 0x2c4144, 0, 0.404, 0, 0.36, 0.03, 1.17);
  for (const z of [-0.8, 0.8]) {
    cylinder(p, 0x282f31, 0, 0.23, z, 0.23, 0.13, 16).rotation.z = Math.PI / 2;
    cylinder(p, 0xaaa899, 0, 0.23, z, 0.105, 0.146, 16).rotation.z =
      Math.PI / 2;
  }
  bake(p);
  const handle = group(p);
  for (const [y0, y1, r, c] of COLUMN.tubes)
    cylinder(handle, c, 0, (y0 + y1) / 2, 0, r, y1 - y0, 12);
  for (const [x, y, z, w, h, d, c] of COLUMN.boxes)
    block(handle, c, x, y, z, w, h, d);
  bake(handle, true);
  handle.position.set(...COLUMN.pivot);
  prepareRoofDent(p, "scooter");
  return p;
}
const propPairs = new Map();
// GAMER-1 G5 / GAMER-7 G10: no Underfoot choice and no pair under the spawn.
// The dinosaur starts on bare paving; three rollers, a minibus, a taxi and a
// scooter pair, stand beside it where game.js puts them (state.rollers). It
// steps onto one and rides it like skates, a vehicle under each foot. The
// opening's driven stance and the dent sync below served the old underfoot
// pair: with none, vehicleDamage() returns null and the stance never runs.
const activeProp = "spawn";
// Pair axis (the dinosaur's heading at the spawn) and the vehicles' toe-out.
// Paris DC35 CORE: the dinosaur's spawn heading (game.js reset()).
const PAIR_AXIS = DUBAI ? 2.25 : PARIS ? Math.atan2(235, 38) : -0.95,
  PAIR_SPLAY = 0.28,
  PAIR_HALF = 1.47 * 1.55;
// Fallback roller spots, as game.js lays them (PLAYER-18: the taxis 8 m to
// the spawn's right, the scooters 6 m to its left and 7 m back, the
// minibuses at the 2750 garden's entry), for a frame before state.rollers
// arrives.
export const ROLLER_SPOTS = [
  // LONDON29 WORLD: in London the minibus waits on the spawn forecourt.
  // Paris DC35 CORE: and on the Trocadéro forecourt, as game.js lays it.
  // DC43 CORE: in Dubai on the dry plaza by the spawn (-137, 62).
  DUBAI
    ? { k: "minibus", x: -150, z: 46, a: 2.25, taken: false }
    : LONDON
    ? { k: "minibus", x: 20, z: 27, a: -1.085, taken: false }
    : PARIS
      ? { k: "minibus", x: 21.2, z: 22, a: Math.atan2(235, 38), taken: false }
      : { k: "minibus", x: -71.9, z: 63.0, a: -1.085, taken: false },
  ...[
    ["taxi", 8, 0],
    ["scooter", -6, -7],
  ].map(([k, out, along]) => ({
    k,
    x: (DUBAI ? (dubaiLayout.SPAWN?.x ?? -137) : 10) + out * Math.cos(PAIR_AXIS) + along * Math.sin(PAIR_AXIS),
    z: (DUBAI ? (dubaiLayout.SPAWN?.z ?? 62) : 10) - out * Math.sin(PAIR_AXIS) + along * Math.cos(PAIR_AXIS),
    a: PAIR_AXIS,
    taken: false,
  })),
];
function buildPair(type) {
  return [-1, 1].map((side) => {
    let prop;
    // DC33 RIDES: in London the minibus pair is a pair of festive Routemaster
    // double deckers and the taxis black hackney cabs (london-rides.js), in
    // the same envelopes, wheel stations and roof heights the dent code uses.
    if (LONDON && type !== "scooter") {
      prop = group(scene);
      (type === "taxi" ? hackney : routemaster)(
        (geo, color, x, y, z, sx, sy, sz) => mesh(prop, geo, color, x, y, z, sx, sy, sz),
        { lite: touchDevice },
      );
      bake(prop, true);
      prop.children[0].material = rideMaterial();
      prepareRoofDent(prop, type);
      // The shared roller shadow casts for it (one box).
      prop.children[0].castShadow = false;
    }
    else if (type === "taxi") {
      prop = taxi(side);
      // A box in the shared roller shadow casts for the 31k-index shell.
      prop.children[0].castShadow = false;
    }
    else if (type === "scooter") prop = scooter();
    else {
      prop = passengerMinibus();
      const body = prop.children[0],
        source = body.geometry,
        windowGroup = source.groups[1];
      const glassGeometry = new T.BufferGeometry();
      for (const [key, value] of Object.entries(source.attributes))
        glassGeometry.setAttribute(key, value);
      glassGeometry.setIndex(source.index);
      glassGeometry.setDrawRange(windowGroup.start, windowGroup.count);
      source.setDrawRange(0, windowGroup.start);
      source.clearGroups();
      body.material = minibusPaint;
      // The glass shares the shell's vertices, so it follows every dent.
      prepareRoofDent(prop, "minibus");
      glassGeometry.setAttribute("color", source.attributes.color);
      glassGeometry.setAttribute("crack", source.attributes.crack);
      const windows = new T.Mesh(glassGeometry, minibusGlass);
      glassGeometry.boundingSphere = source.boundingSphere;
      prop.add(windows);
      // Q7 (Request 6): a plain box casts the shadow instead of the
      // 27k-index shell, a few centimetres inside it (the shared roller
      // shadow below, one draw for all six vehicles).
      body.castShadow = false;
    }
    // The scooter's column casts through the shared roller shadow too.
    prop.traverse((o) => o.isMesh && (o.castShadow = false));
    prop.userData.side = side;
    prop.userData.rollType = type;
    return prop;
  });
}
// Stands a pair at its spot: the two vehicles either side of the centre,
// toed out, on the paving actually under each (the raised stone oval).
function parkPair(pair, x, z, a) {
  for (const prop of pair) {
    const lx = prop.userData.side * PAIR_HALF;
    prop.position.set(
      x + lx * Math.cos(a),
      0,
      z - lx * Math.sin(a),
    );
    prop.rotation.set(0, a + PAIR_SPLAY, 0);
    prop.position.y = pavingAt(prop.position.x, prop.position.z) + groundAt(prop.position.x, prop.position.z);
  }
}
function rollerPair(type) {
  if (!propPairs.has(type)) {
    const pair = buildPair(type),
      spot = ROLLER_SPOTS.find((r) => r.k === type);
    parkPair(pair, spot.x, spot.z, spot.a);
    pair.ride = {
      mode: "parked",
      blend: 1,
      spin: 0,
      lean: 0,
      pitch: 0,
      dust: 0,
      from: null,
      drop: null,
      sleepOut: 0,
    };
    propPairs.set(type, pair);
    // effects.js finds the props for their contact shadows by this.
    scene.userData.moversVersion = (scene.userData.moversVersion ?? 0) + 1;
  }
  return propPairs.get(type);
}
// Every roller vehicle's shadow as one box each, in a single shadow-only draw
// rewritten each frame: 6 vehicles cast for one call instead of 6 to 8.
const SHADOW_BOX = {
  minibus: [2.0, 1.75, 4.5, 1.225],
  taxi: [1.85, 1.3, 3.95, 0.9],
  scooter: [0.42, 1.0, 1.45, 0.5],
};
const boxTemplate = new T.BoxGeometry(1, 1, 1).toNonIndexed().attributes.position,
  ROLLER_BOXES = 9,
  rollerShadow = shadowProxy(1, 1, 1);
rollerShadow.geometry.dispose();
rollerShadow.geometry = new T.BufferGeometry();
rollerShadow.geometry.setAttribute(
  "position",
  new T.BufferAttribute(new Float32Array(ROLLER_BOXES * boxTemplate.count * 3), 3),
);
rollerShadow.geometry.setDrawRange(1e9, 0);
rollerShadow.frustumCulled = false;
rollerShadow.name = "roller-shadow";
scene.add(rollerShadow);
const boxPoint = new T.Vector3();
function castRollerShadows() {
  const out = rollerShadow.geometry.attributes.position;
  let k = 0;
  for (const pair of propPairs.values())
    for (const prop of pair) {
      if (!prop.visible || k >= ROLLER_BOXES) continue;
      const [w, h, d, y] = SHADOW_BOX[prop.userData.rollType];
      prop.updateMatrixWorld();
      for (let i = 0; i < boxTemplate.count; i++, k += 0) {
        boxPoint
          .set(boxTemplate.getX(i) * w, boxTemplate.getY(i) * h + y, boxTemplate.getZ(i) * d)
          .applyMatrix4(prop.matrixWorld);
        out.setXYZ(k * boxTemplate.count + i, boxPoint.x, boxPoint.y, boxPoint.z);
      }
      k++;
    }
  // The three vet vans cast through it as well (one box each, from their
  // bounds; vans tilt over when overturned, which the box follows).
  for (const van of vans) {
    if (!van.visible || k >= ROLLER_BOXES || !vanBox) continue;
    van.updateMatrixWorld();
    for (let i = 0; i < boxTemplate.count; i++) {
      boxPoint
        .set(
          boxTemplate.getX(i) * vanBox[0] + vanBox[3],
          boxTemplate.getY(i) * vanBox[1] + vanBox[4],
          boxTemplate.getZ(i) * vanBox[2] + vanBox[5],
        )
        .applyMatrix4(van.matrixWorld);
      out.setXYZ(k * boxTemplate.count + i, boxPoint.x, boxPoint.y, boxPoint.z);
    }
    k++;
  }
  // Unused boxes collapse to a point.
  for (let i = k * boxTemplate.count; i < out.count; i++) out.setXYZ(i, 0, -50, 0);
  out.needsUpdate = true;
}
// Spinning hub caps over the ridden pair's wheels: the vehicles are each one
// merged mesh, so their own wheels cannot turn. One instanced draw, shown
// only while a pair rolls.
const HUBS = 16;
const hubGeometry = (() => {
  const disc = new T.CylinderGeometry(1, 1, 0.06, 18).rotateZ(Math.PI / 2),
    spokeA = new T.BoxGeometry(0.1, 1.7, 0.22),
    spokeB = new T.BoxGeometry(0.1, 0.22, 1.7);
  const paint = (g, c) => {
    const col = new T.Color(c),
      n = g.attributes.position.count,
      a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.toArray(a, i * 3);
    g.setAttribute("color", new T.BufferAttribute(a, 3));
    return g.toNonIndexed();
  };
  const parts = [paint(disc, 0xb9bbb6), paint(spokeA, 0x24282a), paint(spokeB, 0x24282a)];
  const out = new T.BufferGeometry();
  for (const key of ["position", "normal", "color"]) {
    const size = parts[0].attributes[key].itemSize,
      total = parts.reduce((t, g) => t + g.attributes[key].count, 0),
      a = new Float32Array(total * size);
    let o = 0;
    for (const g of parts) {
      a.set(g.attributes[key].array, o);
      o += g.attributes[key].array.length;
    }
    out.setAttribute(key, new T.BufferAttribute(a, size));
  }
  return out;
})();
const hubs = new T.InstancedMesh(
  hubGeometry,
  new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.6 }),
  HUBS,
);
hubs.count = 0;
hubs.visible = false;
hubs.frustumCulled = false;
hubs.name = "roller-hubs";
scene.add(hubs);
const hubMatrix = new T.Matrix4(),
  hubLocal = new T.Matrix4(),
  hubSpin = new T.Matrix4(),
  hubPos = new T.Vector3();
let hubCount = 0;
function addHubs(prop, spin) {
  const cfg = prop.userData.crush?.cfg;
  if (!cfg) return;
  const xs = cfg.wheelX < 0 ? [-(cfg.tyreHalfW ?? 0.07) - 0.035, (cfg.tyreHalfW ?? 0.07) + 0.035] : [-cfg.halfW - 0.02, cfg.halfW + 0.02],
    r = (cfg.tyreR ?? cfg.wheelR) * (cfg.wheelX < 0 ? 0.62 : 0.55);
  prop.updateMatrixWorld();
  for (const wz of cfg.wheelZ)
    for (const x of xs) {
      if (hubCount >= HUBS) return;
      hubLocal.makeTranslation(x, cfg.wheelY, wz);
      hubSpin.makeRotationX(spin);
      hubMatrix
        .multiplyMatrices(prop.matrixWorld, hubLocal)
        .multiply(hubSpin)
        .scale(hubPos.set(cfg.wheelX < 0 ? 0.5 : 1, r, r));
      hubs.setMatrixAt(hubCount++, hubMatrix);
    }
}
// The stance a ridden pair carries: each foot square under the hips, as the
// opening stands them (restFeet) or as the walk does at rest.
function stanceFoot(i, out) {
  const c = Math.cos(dino.rotation.y),
    sn = Math.sin(dino.rotation.y),
    side = dino.userData.feet?.[i]?.side ?? (i ? 1 : -1),
    [lx, lz] = latchOf(i)?.foot ?? restFeet?.[i] ?? [1.42 * side * 1.55, 0.3 * 1.55];
  out.x = dino.position.x + lx * c + lz * sn;
  out.z = dino.position.z - lx * sn + lz * c;
  return out;
}
const stanceAt = { x: 0, z: 0 },
  rideFrom = [new T.Vector3(), new T.Vector3()],
  // A pair mounted by landing on it: per foot, where that foot stood in the
  // body's frame and in its vehicle's frame, and the vehicle's turn from the
  // body. The ride keeps all three, so the vehicle never slides or turns
  // under a foot that is already on it (its print stays under the sole).
  rideLatch = [null, null];
// The latch of the vehicle foot i landed on (a pair landed on facing the
// other way has each foot on the other side's vehicle).
const latchOf = (i) => (rideLatch[0]?.by === i ? rideLatch[0] : rideLatch[1]?.by === i ? rideLatch[1] : null);
let rideType = null,
  rideClock = 0,
  lastRideX = NaN,
  lastRideZ = NaN,
  lastRideYaw = 0,
  rideSpeed = 0,
  rideTurn = 0;
// Places every roller pair for this frame: parked at its spot (state.rollers,
// else ROLLER_SPOTS), under the dinosaur's feet while ridden, left where it
// was dropped after a dismount, and rolled out from under a sleeping dinosaur.
// Returns the pairs a foot may stand on this frame.
const livePairs = [],
  sleepFootY = [NaN, NaN];
let sleepEase = 0;
function placeRollers(list, roll, sleeping, opening, started, dt) {
  dt = Math.min(0.05, Math.max(0, dt ?? 0.016));
  const want = !sleeping && !opening && started ? (roll?.k ?? null) : null;
  // Speed and turn rate of the body, for the wheels, the lean and the dust.
  const moved = Math.hypot(dino.position.x - lastRideX, dino.position.z - lastRideZ);
  if (dt > 0 && moved < 3) {
    rideSpeed += (moved / dt - rideSpeed) * Math.min(1, dt * 8);
    let turn = dino.rotation.y - lastRideYaw;
    turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
    rideTurn += (turn / dt - rideTurn) * Math.min(1, dt * 6);
  }
  lastRideX = dino.position.x;
  lastRideZ = dino.position.z;
  lastRideYaw = dino.rotation.y;
  const speed = Number.isFinite(roll?.v) ? Math.abs(roll.v) : rideSpeed;
  if (want !== rideType) {
    // Mount: the pair slides in under the feet over a short hop. Dismount:
    // it stays where it was ridden to.
    rideLatch[0] = rideLatch[1] = null;
    if (rideType) {
      const old = rollerPair(rideType);
      old.ride.mode = "dropped";
      old.ride.drop = list.find((r) => r.k === rideType) ?? null;
      old.ride.dropAt = old.ride.drop ? { x: old.ride.drop.x, z: old.ride.drop.z } : null;
    }
    if (want) {
      const pair = rollerPair(want);
      pair.ride.mode = "ridden";
      pair.ride.blend = 0;
      pair.forEach((p, i) => rideFrom[i].set(p.position.x, p.rotation.y, p.position.z));
      rideClock = 0;
      const feet = dino.userData.feet,
        dc = Math.cos(dino.rotation.y),
        ds = Math.sin(dino.rotation.y);
      // A pair landed on facing the other way is ridden that way round.
      const off = pair[0].rotation.y - dino.rotation.y;
      pair.ride.flip = Math.abs(off - Math.round(off / (2 * Math.PI)) * 2 * Math.PI) > Math.PI / 2;
      pair.forEach((p, i) => {
        const state = p.userData.crush;
        // The scooter's deck is narrow and its folded column thin: it slides
        // in under the stance instead (its deck takes no deep print).
        if (!state || state.cfg.straddle) return;
        const a = p.rotation.y,
          c = Math.cos(a),
          sn = Math.sin(a);
        for (const j of [i, 1 - i]) {
          const f = feet?.[j];
          if (!f || rideLatch.some((l) => l?.by === j)) continue;
          const dx = f.x - p.position.x,
            dz = f.z - p.position.z,
            lx = dx * c - dz * sn,
            lz = dx * sn + dz * c;
          // Landed on it: over its shell and up at its top, not on the road
          // beside or under a bumper.
          const top = drawnTop(state, lx, lz);
          if (top <= 0.3 || f.y < p.position.y + top - 0.25) continue;
          const bx = f.x - dino.position.x,
            bz = f.z - dino.position.z;
          rideLatch[i] = {
            by: j,
            foot: [bx * dc - bz * ds, bx * ds + bz * dc],
            local: [lx, lz],
            turn: a - dino.rotation.y,
          };
          break;
        }
      });
    }
    rideType = want;
  }
  rideClock += dt;
  hubCount = 0;
  livePairs.length = 0;
  for (const rec of list.length ? list : ROLLER_SPOTS) {
    const k = rec?.k;
    if (k !== "minibus" && k !== "taxi" && k !== "scooter")
      continue;
    const pair = rollerPair(k),
      ride = pair.ride;
    // A new round or the lobby: every pair back at its spot, undamaged mode.
    if (!started || opening) {
      if (ride.mode !== "parked") ride.mode = "parked";
      ride.sleepOut = 0;
    }
    if (ride.mode === "ridden") {
      ride.blend = Math.min(1, ride.blend + dt / 0.3);
      const e = ride.blend * ride.blend * (3 - 2 * ride.blend),
        // Lean into the turn and sit back under acceleration, a few degrees.
        lean = T.MathUtils.clamp(-rideTurn * speed * 0.004, -0.035, 0.035);
      ride.lean += (lean - ride.lean) * Math.min(1, dt * 6);
      ride.spin += (speed * dt) / ((pair[0].userData.crush?.cfg.wheelR ?? 0.4) * 0.95);
      pair.forEach((prop, i) => {
        const latch = rideLatch[i];
        stanceFoot(latch ? latch.by : i, stanceAt);
        if (latch) {
          // Rigid with the foot that landed on it.
          const yaw = dino.rotation.y + latch.turn,
            c = Math.cos(yaw),
            sn = Math.sin(yaw),
            [lx, lz] = latch.local;
          prop.position.x = stanceAt.x - (lx * c + lz * sn);
          prop.position.z = stanceAt.z - (-lx * sn + lz * c);
          prop.position.y = roadAt(prop.position.x, prop.position.z);
          prop.rotation.set(0, yaw, ride.lean, "YXZ");
          prop.visible = true;
          addHubs(prop, ride.spin);
          return;
        }
        const yaw = dino.rotation.y + prop.userData.side * 0.04 + (ride.flip ? Math.PI : 0),
          // The pad stands 0.3 m behind the middle of the roof (the opening's
          // default dent), so the long toes lie along it.
          cx = stanceAt.x + Math.sin(yaw) * 0.3,
          cz = stanceAt.z + Math.cos(yaw) * 0.3,
          f = rideFrom[i];
        let ay = f.y + (yaw - f.y - Math.round((yaw - f.y) / (2 * Math.PI)) * 2 * Math.PI) * e;
        prop.position.x = f.x + (cx - f.x) * e;
        prop.position.z = f.z + (cz - f.z) * e;
        prop.position.y = roadAt(prop.position.x, prop.position.z);
        prop.rotation.set(0, ay, ride.lean, "YXZ");
        prop.visible = true;
        addHubs(prop, ride.spin);
      });
      // Dust off the back wheels (effects.rollDust is rate-limited inside;
      // older effects fall back to footfall puffs).
      ride.dust -= dt;
      for (const prop of pair) {
        const cfg = prop.userData.crush?.cfg,
          back = cfg ? cfg.wheelZ[0] : -1,
          x = prop.position.x + Math.sin(prop.rotation.y) * back,
          z = prop.position.z + Math.cos(prop.rotation.y) * back;
        if (effects.rollDust) effects.rollDust(x, z, speed);
        else if (speed > 4 && ride.dust <= 0)
          effects.step?.(x, z, Math.min(0.6, 0.15 + speed * 0.02));
      }
      if (ride.dust <= 0) ride.dust = T.MathUtils.clamp(1.6 / Math.max(speed, 1), 0.08, 0.3);
    } else {
      if (ride.mode === "dropped") {
        // Left where it was ridden to, until the host moves its record.
        const d = ride.dropAt;
        if (d && (Math.abs(rec.x - d.x) > 0.5 || Math.abs(rec.z - d.z) > 0.5))
          ride.mode = "parked";
        for (const prop of pair) prop.rotation.set(0, prop.rotation.y, 0);
      }
      if (ride.mode === "parked") parkPair(pair, rec.x, rec.z, rec.a ?? PAIR_AXIS);
      ride.lean = 0;
      for (const prop of pair) prop.visible = true;
    }
    // GAMER-2: a sleeping dinosaur is never left balanced on a roller: any
    // pair under it rolls out sideways over 0.8 s, so the kneel is on the
    // ground and reads clearly.
    if (sleeping) {
      const near = pair.some(
        (p) => Math.hypot(p.position.x - dino.position.x, p.position.z - dino.position.z) < 7,
      );
      if (near || ride.sleepOut > 0) {
        const step = reducedMotion.matches ? 1 : dt / 0.8;
        const before = ride.sleepOut;
        ride.sleepOut = Math.min(1, ride.sleepOut + step);
        const push = 4.2 * (ride.sleepOut - before) * (2 - ride.sleepOut - before);
        for (const prop of pair) {
          const dx = prop.position.x - dino.position.x,
            dz = prop.position.z - dino.position.z,
            l = Math.hypot(dx, dz) || 1;
          prop.position.x += (dx / l) * push;
          prop.position.z += (dz / l) * push;
          prop.position.y = roadAt(prop.position.x, prop.position.z);
        }
        if (ride.sleepOut < 1) ride.spin += push / 0.4;
        if (ride.sleepOut < 1) for (const prop of pair) addHubs(prop, ride.spin);
      }
    } else if (started) ride.sleepOut = 0;
    for (const prop of pair)
      if (
        prop.visible &&
        Math.hypot(prop.position.x - dino.position.x, prop.position.z - dino.position.z) < 10
      )
        livePairs.push(prop);
  }
  // While sleeping, feet come down off a departing roof at 7 m/s.
  sleepEase = sleeping && !reducedMotion.matches ? 7 * Math.max(dt, 0.001) : 0;
  castRollerShadows();
  hubs.count = hubCount;
  hubs.visible = hubCount > 0;
  if (hubCount) hubs.instanceMatrix.needsUpdate = true;
  dino.userData.riding = rideType;
  return livePairs;
}
const rescueVan = makeVeterinaryVan();
// The van's shadow is a box in the shared shadow draw (castRollerShadows):
// three vans cast for no extra call. Size and centre, slightly inset.
let vanBox = null;
{
  const bb = new T.Box3().setFromObject(rescueVan),
    size = bb.getSize(new T.Vector3()),
    mid = bb.getCenter(new T.Vector3());
  if (Number.isFinite(size.x) && size.x > 0) {
    vanBox = [size.x * 0.96, size.y * 0.92, size.z * 0.97, mid.x, mid.y, mid.z];
    rescueVan.traverse((o) => o.isMesh && (o.castShadow = false));
  }
}
export const vans = [rescueVan, rescueVan.clone(), rescueVan.clone()];
scene.add(...vans);
export const dino = makeTyrannosaur();
crowns.follow?.(dino); // PLAYER-20 FALL: trees the body passes through fall
scene.add(dino);
const effects = createEffects(scene);
// game.js drives the replicated event effects (stompHit, land, score) through it.
export { effects };
// Feet plant on parked cars and flatten them. Every peer runs the same walk
// cycle from the same snapshots, so the crushed cars match between players.
// The underfoot vehicles take part too: the feet stand on their dented tops and
// a step onto one presses a new dent under the pad.
const toVehicle = { x: 0, z: 0, ux: 0, uz: 1, depth: 1 };
// World point and the dinosaur's heading into a vehicle's frame.
function vehicleFrame(prop, x, z, yaw = dino.rotation.y) {
  const a = prop.rotation.y,
    c = Math.cos(a),
    s = Math.sin(a),
    dx = x - prop.position.x,
    dz = z - prop.position.z,
    fx = Math.sin(yaw),
    fz = Math.cos(yaw);
  toVehicle.ux = fx * c - fz * s;
  toVehicle.uz = fx * s + fz * c;
  // The long toes carry most of the load, so the dent centres ahead of the pad.
  toVehicle.x = dx * c - dz * s + TOES * toVehicle.ux;
  toVehicle.z = dx * s + dz * c + TOES * toVehicle.uz;
  return toVehicle;
}
const TOES = 0.55;
// Highest dented top under the sole, in world height (the vehicle may stand
// on the raised oval), or 0 off the vehicle.
function soleTop(state, f, press = null) {
  const top = soleTopLocal(state, f, press);
  return top > 0.02 ? top + (state.prop?.position.y ?? 0) : 0;
}
// The same in the vehicle's own frame: the pad, or the toe tips ahead of it.
function soleTopLocal(state, f, press = null) {
  const px = f.x - TOES * f.ux,
    pz = f.z - TOES * f.uz,
    tx = px + 2 * TOES * f.ux,
    tz = pz + 2 * TOES * f.uz;
  if (!state.cfg.straddle)
    return Math.max(
      deformedTop(state, px, pz, press),
      deformedTop(state, tx, tz, press) - 0.05,
    );
  // A narrow vehicle holds the sole wherever any of it lies over the deck, so
  // the pad, a step beside or past the deck, still reads the deck's height.
  // Read the sole at five points, each moved onto the deck's centre strip.
  const { halfW, halfL, straddle } = state.cfg;
  let top = 0;
  for (let k = 0; k <= 4; k++) {
    const x = px + (k / 4) * (tx - px),
      z = pz + (k / 4) * (tz - pz);
    // Past the deck the hold fades out over the straddle, so the sole tips
    // off the edge smoothly instead of dropping at a line.
    const out = Math.max(Math.abs(x) - halfW, Math.abs(z) - halfL, 0),
      hold = 1 - T.MathUtils.smoothstep(out, 0.5 * straddle, straddle);
    if (hold <= 0) continue;
    top = Math.max(
      top,
      hold *
        deformedTop(
          state,
          T.MathUtils.clamp(x, -0.5 * halfW, 0.5 * halfW),
          T.MathUtils.clamp(z, -0.9 * halfL, 0.9 * halfL),
          press,
        ) -
        0.0125 * k,
    );
  }
  return top;
}
// Every visible roller vehicle within reach of (x, z).
function vehiclesNear(x, z, reach = 4) {
  nearVehicles.length = 0;
  for (const pair of propPairs.values())
    for (const prop of pair)
      if (
        prop.visible &&
        Math.abs(prop.position.x - x) < reach &&
        Math.abs(prop.position.z - z) < reach
      )
        nearVehicles.push(prop);
  return nearVehicles;
}
const nearVehicles = [];
function underfootTop(x, z) {
  let top = 0;
  for (const prop of vehiclesNear(x, z))
    top = Math.max(top, soleTop(prop.userData.crush, vehicleFrame(prop, x, z)));
  return top;
}
function stepOnVehicles(x, z) {
  for (const prop of vehiclesNear(x, z).slice()) {
    const state = prop.userData.crush,
      f = vehicleFrame(prop, x, z);
    if (soleTop(state, f) <= 0.02) continue;
    f.depth = 1;
    pressVehicle(state, f);
  }
}
// city.js lays the streets as ribbons STREET_TOP above the ground: each
// segment a strip of the road's width, each point a round join. A foot on a
// street stands on that, not on the ground under it.
const STREET_TOP = 0.03,
  STREET_CELL = 8,
  streetCells = new Map();
for (const road of mapData.roads)
  for (let i = 0; i + 1 < road.p.length; i += 2) {
    const ax = road.p[i],
      az = road.p[i + 1],
      bx = road.p[i + 2] ?? ax,
      bz = road.p[i + 3] ?? az,
      r = road.w / 2;
    if (Math.hypot(ax, az) > PLAY_RADIUS + 40) continue;
    const seg = { ax, az, bx, bz, r };
    for (
      let cx = Math.floor((Math.min(ax, bx) - r) / STREET_CELL);
      cx <= Math.floor((Math.max(ax, bx) + r) / STREET_CELL);
      cx++
    )
      for (
        let cz = Math.floor((Math.min(az, bz) - r) / STREET_CELL);
        cz <= Math.floor((Math.max(az, bz) + r) / STREET_CELL);
        cz++
      ) {
        const key = cx * 4096 + cz;
        if (!streetCells.has(key)) streetCells.set(key, []);
        streetCells.get(key).push(seg);
      }
  }
function streetAt(x, z) {
  const list = streetCells.get(
    Math.floor(x / STREET_CELL) * 4096 + Math.floor(z / STREET_CELL),
  );
  for (const s of list ?? []) {
    const ex = s.bx - s.ax,
      ez = s.bz - s.az,
      t = Math.max(
        0,
        Math.min(
          1,
          ((x - s.ax) * ex + (z - s.az) * ez) / (ex * ex + ez * ez || 1),
        ),
      );
    if (Math.hypot(x - s.ax - ex * t, z - s.az - ez * t) <= s.r)
      return STREET_TOP;
  }
  return 0;
}
// street-furniture.js draws a kerb, KERB_WIDTH wide and KERB_HEIGHT high, out
// from the edge of each wide street: [ax, az, bx, bz, nx, nz] per run. Found
// on first use, with the reach furnishStreets is given above.
const KERB_WIDTH = 0.3,
  KERB_HEIGHT = 0.15;
let kerbCells = null;
function kerbsNear(x, z) {
  if (!kerbCells) {
    kerbCells = new Map();
    for (const run of DUBAI ? [] : kerbRuns(mapData, PLAY_RADIUS + 20)) {
      const [ax, az, bx, bz] = run,
        pad = KERB_WIDTH + 1;
      for (
        let cx = Math.floor((Math.min(ax, bx) - pad) / STREET_CELL);
        cx <= Math.floor((Math.max(ax, bx) + pad) / STREET_CELL);
        cx++
      )
        for (
          let cz = Math.floor((Math.min(az, bz) - pad) / STREET_CELL);
          cz <= Math.floor((Math.max(az, bz) + pad) / STREET_CELL);
          cz++
        ) {
          const key = cx * 4096 + cz;
          if (!kerbCells.has(key)) kerbCells.set(key, []);
          kerbCells.get(key).push(run);
        }
    }
  }
  return kerbCells.get(
    Math.floor(x / STREET_CELL) * 4096 + Math.floor(z / STREET_CELL),
  );
}
function kerbAt(x, z) {
  for (const [ax, az, bx, bz, nx, nz] of kerbsNear(x, z) ?? []) {
    const ex = bx - ax,
      ez = bz - az,
      along = (x - ax) * ex + (z - az) * ez,
      out = (x - ax) * nx + (z - az) * nz;
    if (
      along >= 0 &&
      along <= ex * ex + ez * ez &&
      out >= 0 &&
      out <= KERB_WIDTH
    )
      return KERB_HEIGHT;
  }
  return 0;
}
// The drawn road surface: the stone oval, a street, a kerb or the paving.
const roadAt = (x, z) =>
  Math.max(
    cityGround.groundAt?.(x, z) ?? 0,
    parked.surfaceAt?.(x, z) ?? 0,
    pavingAt(x, z),
    streetAt(x, z),
    kerbAt(x, z),
  );
dino.userData.groundAt = (x, z) => Math.max(roadAt(x, z), underfootTop(x, z));
dino.userData.onFootfall = (x, z, amount) => {
  // dinosaur.js can report a foot that touched down just before take-off
  // again on every frame in the air; a foot in the air makes no footfall.
  // (It reports from step(), before render() lifts the body, so jump.air
  // reads the ground there: base.air is the frame last rendered.)
  if (dino.userData.jump?.base?.air) return;
  // DC14 AUDIO contract: a giant footfall cue (sound.js, optional).
  window.dcAudio?.footfall?.(amount);
  effects.step(x, z, 0.8 + 0.5 * amount);
  crushParked(x, z, 1.6);
  stepOnVehicles(x, z);
};
// Load on the underfoot vehicles from the lobby to the chase. Standing, the
// dinosaur already presses each roof part way. In the opening each foot lifts
// and stamps through to a full crush, then the walk takes the feet from where
// they stand. Dents only deepen until a new round puts the dinosaur back on
// fresh vehicles in a single cut.
const STAND = 0.5;
let footBones = null,
  footPads = null,
  wasDriven = false,
  liftType = null,
  restFeet = null,
  wasStarted = false,
  lastDinoX = NaN,
  lastDinoZ = NaN;
const lifts = [0.4, 0.4],
  tops = [0, 0],
  standing = [false, false],
  pads = [new T.Vector3(), new T.Vector3()],
  loads = [
    { press: 0, raise: 0 },
    { press: 0, raise: 0 },
  ],
  presses = [0, 1].map(() => ({
    x: 0,
    z: 0,
    ux: 0,
    uz: 1,
    depth: 0,
    ha: 0,
    hc: 0,
  }));
// Sole, toe and claw points of each foot, taken from the skinned mesh: in
// each 9 cm cell of the bind pose's foot (below 0.55), its lowest vertex
// under 0.2 and its lowest above. Each roof gives way under all of them.
let soleMesh = null,
  soleGeometry = null;
const soleIndex = [[], []],
  soleLocal = [[], []],
  soleWorldPoints = [[], []];
function soleSamples() {
  if (soleMesh && soleMesh.geometry === soleGeometry)
    return soleIndex[0].length > 0;
  soleMesh = null;
  dino.traverse((o) => {
    if (
      o.isSkinnedMesh &&
      o.geometry.attributes.position.count >
        (soleMesh?.geometry.attributes.position.count ?? 0)
    )
      soleMesh = o;
  });
  if (!soleMesh) return false;
  soleGeometry = soleMesh.geometry;
  const pos = soleGeometry.attributes.position,
    cells = new Map();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y >= 0.55) continue;
    // Claws curl below the pad when the toes bend: layers keep them apart.
    const key = `${pos.getX(i) < 0},${Math.round(pos.getX(i) / 0.06)},${Math.round(pos.getZ(i) / 0.06)},${Math.floor(y / 0.12)}`,
      best = cells.get(key);
    if (best === undefined || y < pos.getY(best)) cells.set(key, i);
  }
  soleIndex[0].length = soleIndex[1].length = 0;
  for (const i of cells.values()) soleIndex[pos.getX(i) < 0 ? 0 : 1].push(i);
  for (let s = 0; s < 2; s++) {
    soleLocal[s] = soleIndex[s].map(() => new T.Vector3());
    soleWorldPoints[s] = soleIndex[s].map(() => new T.Vector3());
  }
  return soleIndex[0].length > 0;
}
// Foot i's sole points as posed now, in the frame vehicleFrame uses.
// With pose false it reuses the world points of the last soleWorld(i).
function soleOnVehicle(i, prop, pose = true) {
  if (pose) soleWorld(i);
  const a = prop.rotation.y,
    c = Math.cos(a),
    s = Math.sin(a),
    list = soleLocal[i];
  soleWorldPoints[i].forEach((w, j) => {
    const dx = w.x - prop.position.x,
      dz = w.z - prop.position.z;
    list[j].set(dx * c - dz * s, w.y - prop.position.y, dx * s + dz * c);
  });
  return list;
}
// Foot i's sole points as posed now, in world space.
function soleWorld(i) {
  const list = soleWorldPoints[i];
  soleIndex[i].forEach((k, j) =>
    soleMesh.getVertexPosition(k, list[j]).applyMatrix4(soleMesh.matrixWorld),
  );
  return list;
}
// After the opening the walk places the feet: each planted foot near the
// vehicles is set so its lowest toe, claw or sole point meets what is under
// it (a roof's cave, a tyre, a parked car or the road), and it leaves its
// print on every vehicle it touches. A swinging foot only rises out of
// whatever is under it: the walk's arc can hang the claws of a toe-down foot
// below the street.
// How far the body is lowered so a planted leg reaches its foot (see below).
let reachDrop = 0;
function standLive(props) {
  const feet = dino.userData.feet,
    jump = dino.userData.jump;
  if (!feet || !soleSamples()) return;
  // PLAYER-18: lying on its side the legs fold off the paving on purpose;
  // the sleep scene rests the body itself (render, sleepGround).
  if (dino.userData.scene?.on && dino.userData.scene.lie > 0) {
    reachDrop = 0;
    return;
  }
  // Pose first: it reads the jump from the body height set this frame (a
  // footfall in step() posed it at the ground height).
  dino.updateMatrixWorld(true);
  // In the air the jump owns the feet and the body, but a foot coming down
  // beside or onto a vehicle is lifted out of its shell as drawn: the roof
  // only gives way at touchdown, so the toes must not reach in before it.
  if (jump?.air) {
    reachDrop = 0;
    for (let i = 0; i < 2; i++) {
      const f = feet[i];
      for (let pass = 0; pass < 3; pass++) {
        soleWorld(i);
        const need = soleNeed(i, props, null, true);
        if (!(need > 0.005)) break;
        f.y += need;
        dino.updateMatrixWorld(true);
      }
    }
    return;
  }
  const near = props.some(
    (p) =>
      Math.hypot(
        p.position.x - dino.position.x,
        p.position.z - dino.position.z,
      ) < 9,
  );
  // Off the vehicles a planted foot stands where the walk put it, at the
  // height under its pad; only toes reaching over a kerb lift it. With the
  // rollers beside the spawn (G5), "near" is judged per foot: a foot 6 m from
  // every vehicle is not pulled down toward one the body happens to pass.
  const footNear = feet.map((f) =>
    props.some((p) => Math.hypot(p.position.x - f.x, p.position.z - f.z) < 6),
  );
  // Since G10 no vehicle stands at the spawn, so every foot is settled:
  // the walk alone lifts a trailing planted foot early on bare paving.
  const check = [true, true];

  let short = 0;
  const overAt = [false, false];
  for (let i = 0; i < 2; i++) {
    if (!check[i]) continue;
    soleWorld(i);
    const close = near && footNear[i];
    const { over, hang } = settleFoot(i, close ? props : [], close);
    overAt[i] = over && close;
    short = Math.max(short, hang);
  }
  // Then the body sinks until that leg reaches, at once (a hanging foot is
  // worse than a quick dip), and rises back gently once both legs reach.
  reachDrop = Math.min(0.6, Math.max(short, reachDrop - 0.01));
  if (reachDrop > 0) {
    dino.position.y -= reachDrop;
    dino.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) {
      if (!check[i] || feet[i].swing) continue;
      soleWorld(i);
      const close = near && footNear[i];
      settleFoot(i, close ? props : [], close, false);
    }
  }
  // The print is stamped from the pose as it stands at the end of the frame,
  // the frame the foot comes down included: a yielding part (the taxi's roof
  // sign) is left out of a planted foot's floor, so it must give way at once
  // or the toes stand inside it as drawn. A print that lowers the roof under
  // the sole is met again on this frame, so the foot never hovers behind.
  for (let i = 0; i < 2; i++) {
    if (!overAt[i] || feet[i].swing) continue;
    const version = damageVersion;
    soleWorld(i);
    for (const prop of props) imprintSole(i, prop, false);
    if (damageVersion !== version) {
      dino.updateMatrixWorld(true);
      soleWorld(i);
      settleFoot(i, props, true);
    }
  }
}
// Moves foot i (its sole points from the last soleWorld) to meet what is
// under it; with down false it only lifts a buried foot. Returns the first
// need, whether that sole was over a vehicle, and how far a planted foot
// hangs short of its pad (0 if it followed).
function settleFoot(i, list, near, down = true) {
  const f = dino.userData.feet[i];
  let need = soleNeed(i, list),
    hang = 0;
  const first = need,
    over = soleOver,
    // Each height tried, with what the sole still needs from it.
    tried = [[f.y, need]],
    measure = () => {
      dino.updateMatrixWorld(true);
      soleWorld(i);
      const left = soleNeed(i, list);
      tried.push([f.y, left]);
      return left;
    };
  for (let pass = 0; pass < 3 && Math.abs(need) >= 0.01; pass++) {
    // A swinging foot is never pulled down. A planted one over or beside the
    // vehicles comes down off any height groundAt read under its toes.
    if (!(need > 0 || (down && !f.swing && (soleOver || near)))) break;
    f.y += need;
    // The leg is not rigid: moving the pad tilts the foot and swings its toes
    // over other heights (a turn on a wreck's edge), so meet the surface
    // again from the new pose.
    const left = measure();
    // A foot that did not follow its pad down hangs from a straight leg: the
    // hips, raised for the height it stood at, are too high to reach.
    if (!f.swing && need < -0.01 && left < 0.5 * need) {
      hang = -left;
      break;
    }
    need = left;
  }
  // Astride a side wall the tilt can flip the sole between the road and the
  // panel, so the steps above swing between hanging and buried: close in on
  // the contact between the highest buried and the lowest clear height.
  for (let k = 0; k < 4; k++) {
    let lo = -Infinity,
      hi = Infinity;
    for (const [y, n] of tried)
      if (n > 0.01) lo = Math.max(lo, y);
      else if (n < -0.01) hi = Math.min(hi, y);
    if (!(lo < hi && hi - lo >= 0.01 && hi < Infinity && lo > -Infinity)) break;
    f.y = (lo + hi) / 2;
    measure();
  }
  // Stand at the height that leaves the sole closest to its surface: hanging,
  // or at most 4.5 cm into it where a panel's rounded shoulder flips the sole
  // from the road to the panel within a centimetre (else the one height that
  // lifts it out).
  let best = null;
  for (const [y, n] of tried)
    if (n <= 0.045 && (!best || Math.abs(n) < Math.abs(best[1]))) best = [y, n];
  if (!best)
    for (const [y, n] of tried) if (!best || y + n > best[0]) best = [y + n, 0];
  if (best[0] !== f.y) {
    f.y = best[0];
    dino.updateMatrixWorld(true);
    soleWorld(i);
  }
  return { first, over, hang };
}
// How far foot i must rise (negative: sink) so its lowest sole, toe or claw
// point meets what is under it: the road or a parked car, or a vehicle's
// shell (below), never a tyre squashed past what it can take. Uses the points
// of the last soleWorld(i); soleOver is set when any is above a vehicle.
let soleOver = false;
function soleNeed(i, props, press = null, air = false) {
  // In the air nothing has yielded yet: a foot coming down, planted-flagged
  // or not, clears the shell as drawn, roof sign included.
  const swing = !press && (air || dino.userData.feet[i].swing);
  let need = -Infinity;
  soleOver = false;
  for (const w of soleWorldPoints[i]) {
    let floor = roadAt(w.x, w.z);
    for (const prop of props) {
      const state = prop.userData.crush,
        q = soleOnVehicleAt(prop, w),
        t = deformedTop(state, q.x, q.z, prop === press?.prop ? press : null),
        // The shell as drawn: a car's from its triangles (a grid either holds
        // a toe beside a bumper in the air or lets a heel into it).
        shell = press
          ? 0
          : state.cfg.straddle
            ? Math.max(
                drawnTop(state, q.x, q.z),
                state.handle ? columnTop(state, q.x, q.z) : 0,
              )
            : swing
              ? swingTop(state, q.x, q.z)
              : plantedTop(state, q.x, q.z);
      // Standing, a sole over the shell as drawn is over the vehicle too.
      if (t <= 0.02 && (press || shell <= 0.02)) continue;
      soleOver = true;
      // Weighing a press still to come, only the cave can say; standing, the
      // sole meets the shell as drawn, which a coarse panel can hold above
      // the cave, and whose prints are where soles stood (never below the
      // cave, so a print cannot lead a foot down).
      // Vehicle heights are in its own frame; it may stand on the raised oval.
      floor = Math.max(
        floor,
        prop.position.y +
          Math.max(
            press
              ? Math.min(
                  t - 0.03,
                  Math.max(
                    imprintAt(state.imprint, q.x, q.z),
                    caveFloor(state, q.x, q.z, t, PRINT_REST),
                  ) + (state.cfg.straddle ? 0.04 : 0),
                )
              : Math.max(
                  shell,
                  // At a car's crushed ends and sides the shell is drawn
                  // lower than the cave, so there only the drawn shell holds.
                  state.cfg.straddle ||
                    (Math.abs(q.x) < state.cfg.halfW - CAVE_EDGE &&
                      Math.abs(q.z) < state.cfg.halfL - CAVE_EDGE)
                    ? caveFloor(state, q.x, q.z, t, PRINT_REST)
                    : 0,
                ),
            // A claw tip between sole points could still reach into a tyre that
            // is the top: keep the sole 1 cm clear of its squash limit. The
            // deck the crush flattens to that limit (within the wheel circle)
            // cannot dent below it either, but holds only where it is drawn.
            Math.max(
              tyreFloor(state.cfg, q.x, q.z),
              Math.abs(q.z) > state.cfg.halfL
                ? 0
                : Math.min(
                    tyreFloor(state.cfg, q.x, q.z, true),
                    drawnTop(state, q.x, q.z, true),
                  ),
            ) + (state.cfg.straddle ? 0.01 : 0),
          ),
      );
    }
    need = Math.max(need, floor - w.y);
  }
  return need;
}
// The deepest a print may go at (x, z) where the cave is t: 8 cm into it
// (claw tips reach below the sole points), or
// down to its squash limit on a tyre that is itself the top (the scooter's).
// A sole may rest deeper, in a print a neighbouring toe made (PRINT_REST).
const PRINT_REST = 0.15,
  // The cave holds a standing sole only this far inside the vehicle outline.
  CAVE_EDGE = 0.35;
function caveFloor(state, x, z, t, depth = 0.08) {
  const tyre = state.cfg.straddle ? tyreFloor(state.cfg, x, z) : 0;
  return tyre > 0 ? Math.min(tyre, t - 0.04) : t - depth;
}
// The lowest a tyre's top can be squashed to under (x, z), or 0 off them.
// wide: the crush's own circle (wheelR at any x past wheelX), which is where
// deformPoint flattens the shell to the squash limit.
function tyreFloor(cfg, x, z, wide = false) {
  if (Math.abs(x) <= cfg.wheelX) return 0;
  // A narrow tyre (the scooter's) holds nothing beside its tread.
  // A car's tyre ends at the body's side: past it is only the road.
  if (!wide && Math.abs(x) > (cfg.tyreHalfW ?? cfg.halfW)) return 0;
  // Follow the drawn tyre down at its ends, not the wider crush circle.
  const r = wide ? cfg.wheelR : (cfg.tyreR ?? cfg.wheelR);
  let top = 0;
  for (const wz of cfg.wheelZ) {
    const u = Math.abs(z - wz);
    if (u < r)
      top = Math.max(
        top,
        Math.min(
          cfg.wheelY + Math.sqrt(r ** 2 - u * u),
          cfg.wheelY + 0.3 * cfg.wheelR,
        ),
      );
  }
  return top;
}
const atVehicle = new T.Vector3();
function soleOnVehicleAt(prop, w) {
  const a = prop.rotation.y,
    c = Math.cos(a),
    s = Math.sin(a),
    dx = w.x - prop.position.x,
    dz = w.z - prop.position.z;
  return atVehicle.set(dx * c - dz * s, w.y - prop.position.y, dx * s + dz * c);
}
// Fits a footprint dent (centre, ha, hc along the heading ux, uz) round
// foot i as posed now. With keep, the centre stays and the print grows to
// reach the whole foot from it.
function fitFootprint(i, prop, dent, keep = false) {
  if (keep) {
    let ha = 0,
      hc = 0;
    for (const p of soleOnVehicle(i, prop)) {
      const dx = p.x - dent.x,
        dz = p.z - dent.z;
      ha = Math.max(ha, Math.abs(dx * dent.ux + dz * dent.uz));
      hc = Math.max(hc, Math.abs(dz * dent.ux - dx * dent.uz));
    }
    dent.ha = ha + 0.08;
    dent.hc = hc + 0.08;
    return dent;
  }
  let a0 = Infinity,
    a1 = -Infinity,
    c0 = Infinity,
    c1 = -Infinity;
  for (const p of soleOnVehicle(i, prop)) {
    const along = p.x * dent.ux + p.z * dent.uz,
      across = p.z * dent.ux - p.x * dent.uz;
    a0 = Math.min(a0, along);
    a1 = Math.max(a1, along);
    c0 = Math.min(c0, across);
    c1 = Math.max(c1, across);
  }
  const am = (a0 + a1) / 2,
    cm = (c0 + c1) / 2;
  dent.x = am * dent.ux - cm * dent.uz;
  dent.z = am * dent.uz + cm * dent.ux;
  dent.ha = (a1 - a0) / 2 + 0.08;
  dent.hc = (c1 - c0) / 2 + 0.08;
  return dent;
}
// dinosaur.js names its feet: footBones[i] (0 = left, model -x, the footIndex
// of onFootfall) and padOffsets[i], the pad centre in that bone's frame.
function findFeet() {
  const { footBones: bones, padOffsets: offsets } = dino.userData;
  if (
    bones?.length === 2 &&
    offsets?.length === 2 &&
    bones.every((b) => b?.isBone)
  ) {
    footBones = bones;
    footPads = offsets;
    return true;
  }
  if (import.meta.env.DEV && !findFeet.warned) {
    findFeet.warned = true;
    console.error(
      "arena.js: dino.userData.footBones/padOffsets missing; feet cannot stand on the vehicles",
    );
  }
  return false;
}
function measurePads(introValue) {
  dino.userData.poseIntro(lifts[0], lifts[1], introValue);
  dino.updateMatrixWorld(true);
  for (let i = 0; i < 2; i++)
    pads[i].copy(footPads[i]).applyMatrix4(footBones[i].matrixWorld);
}
function footLoad(i, intro, out) {
  out.press = STAND;
  out.raise = 0;
  if (intro === null) return;
  const strike = i ? 0.49 : 0.27,
    u = T.MathUtils.clamp((intro - strike + 0.1) / 0.1, 0, 1);
  // A slow lift and a fast fall: the foot is still moving when it lands.
  out.raise =
    u < 0.6 ? T.MathUtils.smoothstep(u, 0, 0.6) : 1 - ((u - 0.6) / 0.4) ** 2;
  out.press +=
    (1 - STAND) * T.MathUtils.smoothstep(intro, strike, strike + 0.07);
}
function standOnVehicles(props, live, intro, started) {
  const opening = intro !== null,
    introValue = opening ? intro : 0;
  const jumped =
    Math.hypot(dino.position.x - lastDinoX, dino.position.z - lastDinoZ) >= 2;
  lastDinoX = dino.position.x;
  lastDinoZ = dino.position.z;
  // Leaving a round wipes its damage, so a replay starts from the same half
  // load and collapses afresh (the dinosaur may not have moved at all).
  if (wasStarted && !started) {
    for (const pair of propPairs.values())
      for (const prop of pair) clearVehicle(prop.userData.crush);
    wasDriven = false;
  }
  wasStarted = started;
  // A guest takes the host's damage only within a round.
  if (started) adoptDamage(props);
  else damagePending = null;
  // GAMER-7 G10: nothing stands under the spawn any more, so the opening's
  // driven stance (props.length === 2) no longer runs; its code stays for a
  // pair under the spawn, should one return.
  const driven =
    props.length === 2 &&
    Math.hypot(dino.position.x - 10, dino.position.z - 10) < 0.5 &&
    (opening || !started) &&
    (footBones || findFeet());
  if (!driven) {
    if (wasDriven)
      // The walk takes over each foot where it stands, so nothing slides.
      dino.userData.feet?.forEach((f, i) => {
        f.x = pads[i].x;
        f.z = pads[i].z;
        f.y = pads[i].y;
        f.swing = false;
      });
    wasDriven = false;
    dino.userData.poseIntro(0, 0, introValue);
    // Once the round is on, every vehicle carries the full opening crush where
    // the foot first stood: after the whole opening, after a skip that cut it
    // short (the standing dent deepens in place) and for vehicles first seen
    // later (a late join, a new choice). It is a no-op once the dent is full.
    if (started)
      for (const prop of props) {
        const state = prop.userData.crush;
        if (state.contact) pressVehicle(state, state.contact);
        else if (!state.dents.length)
          pressVehicle(state, { x: 0, z: -0.3, ux: -0.28, uz: 0.96, depth: 1 });
      }
    // Riding a roller pair (G5): each foot stands square under the hips on
    // its own vehicle, like skates; the walk does not step. standLive then
    // meets each sole with the roof as drawn and prints it.
    if (rideType && !dino.userData.jump?.air)
      dino.userData.feet?.forEach((f, i) => {
        stanceFoot(i, stanceAt);
        f.x = stanceAt.x;
        f.z = stanceAt.z;
        f.swing = false;
      });
    standLive(live);
    // A pair rolling out from under a sleeping dinosaur lets each foot down
    // at up to 7 m/s instead of dropping it 2 m in a frame.
    const feet = dino.userData.feet;
    if (feet && sleepEase)
      for (let i = 0; i < 2; i++) {
        const prev = sleepFootY[i];
        if (Number.isFinite(prev) && feet[i].y < prev - sleepEase)
          feet[i].y = prev - sleepEase;
        sleepFootY[i] = feet[i].y;
      }
    else sleepFootY.fill(NaN);
    return;
  }
  if (jumped)
    for (const pair of propPairs.values())
      for (const prop of pair) clearVehicle(prop.userData.crush);
  const fresh = jumped || !wasDriven || liftType !== activeProp,
    feet = dino.userData.feet ?? [],
    c = Math.cos(dino.rotation.y),
    sn = Math.sin(dino.rotation.y);
  // The walk's feet blend into a low lift and set the hips. They start the
  // session square under the body; put them back there on every arrival or
  // new choice, so the stance never depends on how the last round ended.
  if (!restFeet)
    restFeet = feet.map((f) => {
      const dx = f.x - dino.position.x,
        dz = f.z - dino.position.z;
      return [dx * c - dz * sn, dx * sn + dz * c];
    });
  feet.forEach((f, i) => {
    if (fresh && restFeet[i]) {
      const [lx, lz] = restFeet[i];
      f.x = dino.position.x + lx * c + lz * sn;
      f.z = dino.position.z - lx * sn + lz * c;
      f.swing = false;
    }
    // The opening owns the feet: a step left over from the last round must
    // not swing one through the first frames. Keep them on whatever is
    // under them now (a new choice changes it).
    f.swing = false;
    f.y = dino.userData.groundAt(f.x, f.z);
  });
  // On arrival or a new choice, and until each foot has found its vehicle,
  // start from the lift whose pad comes closest to standing on it.
  const lost = props.map((p) => fresh || !p.userData.crush.contact);
  if (lost[0] || lost[1]) {
    const best = [Infinity, Infinity],
      pick = [lifts[0], lifts[1]],
      found = [null, null];
    for (let lift = 0.04; lift < 1.3; lift += 0.04) {
      lifts.fill(lift);
      measurePads(introValue);
      for (let i = 0; i < 2; i++) {
        const state = props[i].userData.crush,
          top = soleTop(state, vehicleFrame(props[i], pads[i].x, pads[i].z));
        // Prefer a stance whose dent lands on the vehicle, not just a toe tip.
        const miss =
          top > 0.02
            ? Math.abs(pads[i].y - top) +
              (baseTop(state, toVehicle.x, toVehicle.z) > 0.02 ? 0 : 1)
            : Infinity;
        if (lost[i] && miss < best[i]) {
          best[i] = miss;
          pick[i] = lift;
          found[i] = { ...toVehicle };
        }
      }
    }
    lifts[0] = pick[0];
    lifts[1] = pick[1];
    // On a roof the dent is the whole foot's print, every toe and claw in it.
    if (
      soleSamples() &&
      found.some((f, i) => f && !props[i].userData.crush.cfg.straddle)
    ) {
      measurePads(introValue);
      found.forEach(
        (f, i) =>
          f &&
          !props[i].userData.crush.cfg.straddle &&
          fitFootprint(i, props[i], f),
      );
    }
    // Settle at once: the standing dent goes where the scan found the foot,
    // so a new choice or an arrival is dented on the same frame every time.
    for (let i = 0; i < 2; i++) {
      const state = props[i].userData.crush;
      if (state.contact)
        pressVehicle(state, { ...state.contact, depth: STAND });
      else if (found[i]) {
        // A narrow vehicle under the toe tips still takes the dent on itself.
        const { halfW, halfL } = state.cfg;
        found[i].x = T.MathUtils.clamp(found[i].x, -0.8 * halfW, 0.8 * halfW);
        found[i].z = T.MathUtils.clamp(found[i].z, -0.9 * halfL, 0.9 * halfL);
        state.contact = { ...found[i], depth: 1 };
        pressVehicle(state, { ...found[i], depth: STAND });
      }
    }
  }
  liftType = activeProp;
  wasDriven = true;
  for (let i = 0; i < 2; i++) footLoad(i, intro, loads[i]);
  // Each lift is solved so the pad meets the dented top, or hangs above it by
  // the raise: a bracket grown from last frame's lift, then bisection. The
  // pad slides along the vehicle as the lift changes, so steps that assume a
  // smooth slope overshoot on a narrow deck; bisection cannot.
  const miss = [0, 0],
    soleReady = soleSamples();
  // A dent made before the mesh loaded (or by an older build) is widened in
  // place to the whole foot's print.
  if (
    soleReady &&
    props.some(
      (p) =>
        p.userData.crush.contact &&
        !p.userData.crush.contact.ha &&
        !p.userData.crush.cfg.straddle,
    )
  ) {
    measurePads(introValue);
    props.forEach((p, i) => {
      const state = p.userData.crush,
        contact = state.contact;
      if (!contact || contact.ha || state.cfg.straddle) return;
      fitFootprint(i, p, contact, true);
      const dent = state.dents.find(
        (d) => Math.hypot(d.x - contact.x, d.z - contact.z) < 0.6,
      );
      if (dent) pressVehicle(state, { ...contact, depth: dent.depth });
    });
  }
  const evaluate = () => {
    measurePads(introValue);
    for (let i = 0; i < 2; i++) {
      const state = props[i].userData.crush,
        foot = vehicleFrame(props[i], pads[i].x, pads[i].z),
        // The dent stays where the foot first came down this round.
        press = Object.assign(presses[i], state.contact ?? foot);
      press.ha = state.contact?.ha ?? 0;
      press.hc = state.contact?.hc ?? 0;
      press.depth = loads[i].raise > 0 ? 0 : loads[i].press;
      let top = soleTop(state, foot, press.depth > 0 ? press : null);
      // A raised foot can swing past the end of its vehicle: measure the lift
      // from the last top it stood on. A planted one off it meets the road.
      standing[i] = top > 0.02;
      if (standing[i]) tops[i] = top;
      else if (loads[i].raise > 0) top = tops[i];
      else top = dino.userData.groundAt(pads[i].x, pads[i].z);
      const raise = loads[i].raise * (0.25 + 0.8 * state.cfg.drop);
      miss[i] = pads[i].y - (top + raise);
      // On a roof the whole sole stands: its lowest toe, claw or pad point
      // meets the cave, so no toe has to be printed deep into the shell.
      if (standing[i] && soleReady) {
        soleWorld(i);
        press.prop = props[i];
        const need = soleNeed(i, [props[i]], press.depth > 0 ? press : null);
        if (soleOver) miss[i] = -need - raise;
      }
    }
  };
  evaluate();
  const lo = [NaN, NaN],
    hi = [NaN, NaN],
    open = [Math.abs(miss[0]) > 0.004, Math.abs(miss[1]) > 0.004],
    from = [lifts[0], lifts[1]],
    down = [miss[0] > 0, miss[1] > 0];
  for (let i = 0; i < 2; i++) (down[i] ? hi : lo)[i] = lifts[i];
  for (let k = 0, span = 0.03; k < 6 && (open[0] || open[1]); k++, span *= 2) {
    for (let i = 0; i < 2; i++)
      if (open[i])
        lifts[i] = T.MathUtils.clamp(
          from[i] + (down[i] ? -span : span),
          0.02,
          1.6,
        );
    evaluate();
    for (let i = 0; i < 2; i++) {
      if (!open[i]) continue;
      if (miss[i] > 0 === down[i]) {
        (down[i] ? hi : lo)[i] = lifts[i];
        // At the end of the range: stay there.
        if (lifts[i] === 0.02 || lifts[i] === 1.6) open[i] = false;
      } else {
        (down[i] ? lo : hi)[i] = lifts[i];
        open[i] = false;
      }
    }
  }
  const bracketed = [0, 1].map(
    (i) =>
      !Number.isNaN(lo[i]) && !Number.isNaN(hi[i]) && Math.abs(miss[i]) > 0.004,
  );
  for (let k = 0; k < 9 && (bracketed[0] || bracketed[1]); k++) {
    for (let i = 0; i < 2; i++)
      if (bracketed[i]) lifts[i] = (lo[i] + hi[i]) / 2;
    evaluate();
    for (let i = 0; i < 2; i++) {
      if (!bracketed[i]) continue;
      if (Math.abs(miss[i]) <= 0.004) bracketed[i] = false;
      else if (miss[i] > 0) hi[i] = lifts[i];
      else lo[i] = lifts[i];
    }
  }
  for (let i = 0; i < 2; i++) {
    const state = props[i].userData.crush,
      press = presses[i];
    // Only a foot that stands on the vehicle presses it.
    if (
      press.depth > 0 &&
      standing[i] &&
      baseTop(state, press.x, press.z) > 0.02
    ) {
      pressVehicle(state, press);
      state.contact = { ...press, depth: 1 };
    }
  }
  dino.userData.poseIntro(lifts[0], lifts[1], introValue);
  // Every toe and claw on a roof leaves its print: the shell gives way
  // under each, so none sinks into it.
  if (soleReady) {
    dino.updateMatrixWorld(true);
    // A foot at the lowest lift stands as the walk put it, on the reading of
    // groundAt; its whole sole then meets the shell as drawn.
    let moved = false;
    for (let i = 0; i < 2; i++) {
      // A foot raised in the air is left where the lift puts it, except that
      // it never passes through the roof: on its last frame down it may
      // otherwise land up to 7 cm inside before it is planted.
      const lifted = lifts[i] > 0.021 || dino.userData.feet[i].swing;
      soleWorld(i);
      const need = soleNeed(i, props);
      if (!soleOver || Math.abs(need) < 0.002 || (lifted && need <= 0))
        continue;
      dino.userData.feet[i].y += need;
      moved = true;
    }
    if (moved) {
      dino.userData.poseIntro(lifts[0], lifts[1], introValue);
      dino.updateMatrixWorld(true);
    }
    for (let i = 0; i < 2; i++)
      // A planted foot whose pad came down beside its vehicle still crushes
      // the edge its toes are over.
      // Not on the first frame after a teleport: the foot is not yet where
      // it will stand.
      if (presses[i].depth > 0 && !fresh) imprintSole(i, props[i]);
  }
  // QA handle: the solved lifts and pads of the last driven frame.
  if (import.meta.env.DEV) {

    window.__q1dbg = {
      lifts: [...lifts],
      pads: pads.map((p) => p.toArray()),
      standing: [...standing],
      contact: props.map((p) => p.userData.crush.contact),
      intro,
    };
  }
}
// Peers (dent sync): the host's dents and sole prints on the two starting
// vehicles are the ones that last. vehicleDamage() gives the host's record
// when it changed, and again every 40th call (the channel may drop it), else
// null: per vehicle its dents (7 Int16 each) and its print grid in cm, zero
// runs packed. A guest keeps its own shell while its dinosaur stands on a
// vehicle, and takes the host's once the feet are off it.
const DAMAGE_TYPES = ["minibus", "taxi", "scooter"];
let damageSent = -1,
  damageCalls = 0,
  damageSeen = 0,
  damagePending = null;
const NO_PAIR = [];
export function vehicleDamage() {
  if (!propPairs.has(activeProp)) return null;
  if (damageVersion === damageSent && ++damageCalls % 40) return null;
  damageSent = damageVersion;
  const out = [];
  const u16 = (v) => out.push(v & 255, (v >> 8) & 255),
    i16 = (v) => u16(Math.max(-32767, Math.min(32767, Math.round(v))) & 0xffff);
  u16(damageVersion & 0xffff);
  u16(damageVersion >>> 16);
  out.push(0); // the spawn pair: minibuses
  for (const prop of propPairs.get(activeProp)) {
    const state = prop.userData.crush;
    out.push(state.dents.length);
    for (const d of state.dents) {
      i16(d.x * 1000);
      i16(d.z * 1000);
      i16(d.ux * 10000);
      i16(d.uz * 10000);
      i16(d.depth * 10000);
      i16((d.ha ?? 0) * 1000);
      i16((d.hc ?? 0) * 1000);
    }
    const h = state.imprint.h;
    for (let k = 0; k < h.length;) {
      if (Number.isFinite(h[k])) {
        out.push(Math.max(1, Math.min(255, 1 + Math.round(h[k] * 100))));
        k++;
        continue;
      }
      let run = 0;
      while (k < h.length && run < 255 && !Number.isFinite(h[k])) (run++, k++);
      out.push(0, run);
    }
  }
  // QA handle: the sizes of the records sent.
  if (import.meta.env.DEV) (window.__dentBytes ??= []).push(out.length);
  return Uint8Array.from(out);
}
export function applyVehicleDamage(record) {
  const bytes = record instanceof Uint8Array ? record : new Uint8Array(record);
  const version =
    bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24);
  // The channel is unordered: an older record arriving late is dropped.
  if (version >>> 0 < damageSeen) return;
  damageSeen = version >>> 0;
  damagePending = bytes;
}
// Applies the last host record to each vehicle no local foot stands on.
function adoptDamage(props) {
  const bytes = damagePending;
  if (!bytes || DAMAGE_TYPES[bytes[4]] !== "minibus") return;
  // Kept: a later local press on a vehicle is undone once the feet leave it.
  if (
    props.every(
      (p) =>
        p.userData.damageFrom === bytes &&
        p.userData.damageAt === p.userData.crush.version,
    )
  )
    return;
  const i16 = (o) => {
    const v = bytes[o] | (bytes[o + 1] << 8);
    return v > 32767 ? v - 65536 : v;
  };
  let o = 5;
  for (const prop of props) {
    const state = prop.userData.crush,
      dents = [];
    for (let n = bytes[o++]; n > 0; n--, o += 14)
      dents.push({
        x: i16(o) / 1000,
        z: i16(o + 2) / 1000,
        ux: i16(o + 4) / 10000,
        uz: i16(o + 6) / 10000,
        depth: i16(o + 8) / 10000,
        ha: i16(o + 10) / 1000,
        hc: i16(o + 12) / 1000,
      });
    const h = new Float32Array(state.imprint.h.length).fill(Infinity);
    for (let k = 0; k < h.length;) {
      const b = bytes[o++];
      if (b) h[k++] = (b - 1) / 100;
      else k += bytes[o++];
    }
    if (
      prop.userData.damageFrom === bytes &&
      prop.userData.damageAt === state.version
    )
      continue;
    if (localFootOn(prop)) continue;
    state.dents.length = 0;
    state.dents.push(...dents.map((d) => ({ ...d, shed: d.depth })));
    state.imprint.h.set(h);
    state.contact = null;
    reshapeVehicle(state);
    prop.userData.damageFrom = bytes;
    prop.userData.damageAt = state.version;
  }
}
// Whether a planted foot of the local dinosaur stands over prop.
function localFootOn(prop) {
  const feet = dino.userData.feet;
  if (!feet) return false;
  const state = prop.userData.crush;
  return feet.some((f) => {
    if (f.swing) return false;
    const dx = f.x - prop.position.x,
      dz = f.z - prop.position.z,
      a = prop.rotation.y,
      x = dx * Math.cos(a) - dz * Math.sin(a),
      z = dx * Math.sin(a) + dz * Math.cos(a);
    return (
      Math.abs(x) < state.cfg.halfW + 0.6 && Math.abs(z) < state.cfg.halfL + 0.6
    );
  });
}
// Leaving a round or starting a new intro puts the street back: parked
// wrecks, smoke and debris go. Dents stay through a round and its result.
// The chase camera's current turn, for camera-relative steering.
export const viewYaw = () => chaseYaw + orbitYaw;
// G2: the player's hand on the chase camera. orbit(dx, dy) takes a drag in
// CSS pixels: sideways turns the view round the player, down lowers it and
// then looks up (DC47), up raises it. recenter() eases it home; setFraming(on) turns the vet's
// target framing on or off (on by default). takeTurn() hands game.js the
// yaw the player has turned the view since the last call, so a held direction
// turns with the player's own orbit (never with an automatic swing); while
// `holding` is set the view does not drift home by itself.
export const cameraInput = {
  holding: false,
  takeTurn() {
    const t = userTurn;
    userTurn = 0;
    return t;
  },
  orbit(dx, dy) {
    if (!(Number.isFinite(dx) && Number.isFinite(dy))) return;
    const before = orbitYaw;
    // DC15: the turn is continuous (wrapped, so it never stops at 180°).
    orbitYaw = before - dx * 0.0065;
    userTurn += orbitYaw - before;
    orbitYaw -= Math.round(orbitYaw / (2 * Math.PI)) * 2 * Math.PI;
    // DC47 CAMERA: dragging down looks up, dragging up looks down. In the
    // gameplay chase a drag down past the lowest orbit runs on into the
    // look-up (about one viewport height to the top); a drag up unwinds the
    // look-up first, then raises the orbit.
    const span = 0.85 * (renderer.domElement.clientHeight || 600);
    let dp = -dy * 0.004;
    if (dp < 0 && lookLive && camInputOK) {
      const room = Math.max(0, orbitPitch + 0.3);
      if (-dp > room) {
        lookUp = Math.min(1, lookUp + (-dp - room) / 0.004 / span);
        dp = -room;
      }
    } else if (dp > 0 && lookUp > 0) {
      const px = dp / 0.004,
        need = lookUp * span;
      if (px <= need) {
        lookUp -= px / span;
        dp = 0;
      } else {
        lookUp = 0;
        dp = (px - need) * 0.004;
      }
    }
    orbitPitch = T.MathUtils.clamp(orbitPitch + dp, -0.3, 0.7);
    orbitAt = camTouchedAt = performance.now() / 1000;
    recentering = false;
  },
  // DC15: f > 1 pulls the camera back, f < 1 closes in.
  zoom(f) {
    if (!(f > 0 && Number.isFinite(f))) return;
    camZoom = T.MathUtils.clamp(camZoom * f, 0.55, 1.9);
    camTouchedAt = performance.now() / 1000;
    recentering = false;
  },
  // DC15: a drag in CSS pixels slides the look point over the ground, the
  // ground following the pointer, bounded so the player stays in frame.
  pan(dx, dy) {
    if (!(Number.isFinite(dx) && Number.isFinite(dy))) return;
    const e = camera.matrixWorld.elements,
      rx = e[0],
      rz = e[2],
      rl = Math.hypot(rx, rz) || 1,
      fx = -e[8],
      fz = -e[10],
      fl = Math.hypot(fx, fz) || 1,
      h = renderer.domElement.clientHeight || 600,
      d = Math.max(10, camera.position.distanceTo(panPivot)),
      m = (2 * d * Math.tan((camera.fov * Math.PI) / 360)) / h;
    camPanX += (-dx * rx / rl + dy * fx / fl * 1.4) * m;
    camPanZ += (-dx * rz / rl + dy * fz / fl * 1.4) * m;
    camTouchedAt = performance.now() / 1000;
    recentering = false;
  },
  get state() {
    return { yaw: orbitYaw, pitch: orbitPitch, look: lookUp, zoom: camZoom, panX: camPanX, panZ: camPanZ, live: camInputOK };
  },
  recenter() {
    recentering = true;
    orbitAt = -Infinity;
    orbitYaw -= Math.round(orbitYaw / (2 * Math.PI)) * 2 * Math.PI;
  },
  setFraming(on) {
    framing = !!on;
  },
  get framing() {
    return framing;
  },
};
// Staged cracks before a collapse (stage 1 or 2), on every peer (SIM calls
// this for each replicated buildingStage event; FX draws them).
let damaged = false;
export function crackBuilding(id, stage, x, z) {
  const b = buildings[id];
  if (!b) return;
  // Marked damaged: the camera cut-away keeps its lower storeys (render()).
  b.__damage = Math.max(b.__damage ?? 0, stage);
  damaged = true;
  effects.crack?.(b, stage, x, z);
}
// A brief camera jolt, power 0..1 or more; none under reduced motion.
export function shake(power = 0.5) {
  if (reducedMotion.matches || !(power > 0)) return;
  effects.shake(0.3 * power, focusX, focusZ, 0.35 * power);
}
export function resetStreet() {
  parked.reset();
  eyeElapsed = null;
  crowns.reset?.(); // PLAYER-20 FALL: felled trees stand again
  effects.clear?.();
}
export const STOMP_RADIUS = 8.5,
  STOMP_TIME = 0.32,
  DART_TIME = 0.27;
const darts = createDarts(scene);
const combatEvents = [];
const dartView = { x: 0, y: 0, z: 0, a: 0 };
let lastJump = 0,
  wasActive = false;
// Every one-off combat effect fires once, when the shared round clock passes
// the contact time the host wrote into the snapshot, so the host and every
// guest see the landing and each dart arrive at the same moment. Returns this
// frame's events for sound, HUD and reactions.
export function showCombatEffects(active, dinosaur, crews, view = {}) {
  const clock = view.clock ?? 0;
  // LONDON29 WORLD: the swim depth (SIM: state.d.swimDepth, metres below the
  // ground) lowers the dinosaur in render(); the Eye angle turns the wheel.
  // DC51 WATER: Dubai's Burj Lake swimmer sinks the same way.
  if (RIVER_MAP || DUBAI) swimTarget = Number.isFinite(dinosaur?.swimDepth) ? Math.max(0, dinosaur.swimDepth) : 0;
  if (LONDON) {
    const eye = view.eyeAngle ?? dinosaur?.eyeAngle ?? globalThis.__dcLondon?.eyeAngle;
    if (Number.isFinite(eye)) eyeAngle = eye;
    // DC34 INTEGRATE: seconds since the dinosaur stomped the Eye free (SIM's
    // eyeElapsed), or null before the launch and in the lobby.
    const ee = view.eyeElapsed;
    const next = Number.isFinite(ee) && ee >= 0 ? ee : null;
    eyeElapsed = next;
  }
  combatEvents.length = 0;
  if (active && !wasActive) parked.reset();
  wasActive = active;
  const jump = dinosaur.jump;
  // While a jump is in the air the camera already frames its targets.
  jumpPending = !!(active && jump && !jump.done);
  // The camera keeps its stomp view while the snow is still in the air.
  stompView = !!(active && jump && (!jump.done || clock - jump.hit < 0.9));
  if (
    active &&
    jump?.done &&
    jump.id !== lastJump &&
    clock >= jump.hit - 1e-6
  ) {
    lastJump = jump.id;
    // A guest that joins late does not replay an old landing.
    // DC51 WATER: a leap into Burj Lake lands in the water: only the jolt
    // (no snow from the feet, no crush, kick or felled trees on the bank).
    if (jump.dive) {
      if (clock - jump.hit < 0.6) effects.shake(0.15, jump.x, jump.z, 0.25);
    } else if (clock - jump.hit < 0.6) {
      // Snow bursts from under each foot, so both contacts read even when
      // the body hides the ground between them. The skeleton still holds the
      // last frame's pose, whose feet were still reaching for the ground:
      // pose it from this frame's planted feet first.
      if (dino.userData.footPad) {
        dino.updateMatrixWorld(true);
        for (let i = 0; i < 2; i++) {
          dino.userData.footPad(i, stompFoot);
          effects.stomp(stompFoot.x, stompFoot.z);
        }
      } else effects.stomp(jump.x, jump.z);
      crushParked(jump.x, jump.z, 4);
      // The shockwave throws the cars just beyond the crush.
      parked.kick?.(jump.x, jump.z, STOMP_RADIUS + 4, 1);
      // DC46 STREET: and fells the street trees near the landing.
      crowns.stomp?.(jump.x, jump.z, STOMP_RADIUS + 1.5);
      // R26: and every city's civilian traffic feels it (civil-contact.js):
      // a hard kick inside the crush, fading out to the shockwave's edge.
      emitStomp(jump.x, jump.z, STOMP_RADIUS + 4, 4);
      // A short damped jolt; effects skips it under reduced motion.
      effects.shake(0.3, jump.x, jump.z, 0.35);
      // G4: and the chase view dips with the landing.
      if (!reducedMotion.matches) {
        landKick = Math.min(1.2, 0.6 + 0.4 * (jump.power ?? 1));
        landKickT = 0;
      }
      combatEvents.push({ type: "stomp", x: jump.x, z: jump.z });
    }
  }
  // effects.stomp draws the shockwave ring itself.
  dartView.x = dino.position.x;
  dartView.z = dino.position.z;
  dartView.y = view.lift ?? 0;
  dartView.a = dino.rotation.y;
  const first = combatEvents.length;
  darts.update(active, clock, view.darts, dartView, camera, combatEvents);
  for (let i = first; i < combatEvents.length; i++) {
    const e = combatEvents[i];
    if (e.type === "hit") effects.dart(e.x, e.y, e.z);
    // A miss shows where the dart really struck, wall or ground.
    else effects.miss(e.x, e.y ?? 0, e.z, e.type === "wall");
  }
  return combatEvents;
}
export const updateDemolition = createDemolition(
  scene,
  buildings,
  stoneMaterial,
  // Collapse schedules its own floor-by-floor dust, debris and shakes,
  // leaning away from the stomp that broke it.
  (b, dx, dz) => effects.collapse(b, dx, dz),
);
translateAudio(t); // PLAYER-21 WORLD: sound.js stays free of i18n and locales
const surveyButton = document.getElementById("survey");
surveyButton.textContent = t("world.view_district"); // PLAYER-21 WORLD
let survey = false;
surveyButton.onclick = () => {
  survey = !survey;
  surveyButton.textContent = t(survey ? "world.view_street" : "world.view_district");
  surveyButton.setAttribute("aria-pressed", String(survey));
};
const sightTargets = Array.from({ length: 14 }, () => new T.Vector3());
let sightCount = 0;
function aim(x, y, z) {
  sightTargets[sightCount++].set(x, y, z);
}
// Quality tiers trade resolution and shadows for frame time. The tier only
// moves down, so a struggling phone settles instead of oscillating.
const tiers = [
  { pixels: 1.5, shadows: true, crowns: true, shadowMap: 2048, post: true },
  { pixels: 1.25, shadows: true, crowns: false, shadowMap: 1024 },
  { pixels: 1, shadows: false, crowns: false, shadowMap: 1024 },
];
// Screen effects load on demand for the top tier only.
let post = null,
  postLoading = false;
let tier,
  pace = 1 / 60,
  slow = 0,
  settle = 2;
function setTier(next) {
  tier = next;
  const quality = tiers[tier];
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality.pixels));
  sun.castShadow = quality.shadows;
  renderer.domElement.parentElement.classList.toggle("vignette", !quality.post);
  if (!quality.post && post) {
    post.dispose();
    post = null;
  }
  // Phones cast shadows over a smaller square round the player: fewer
  // buildings go through the shadow pass and the map stays sharper.
  const reach = quality.post ? 50 : 42;
  Object.assign(sun.shadow.camera, {
    left: -reach,
    right: reach,
    top: reach,
    bottom: -reach,
  });
  sun.shadow.camera.updateProjectionMatrix();
  if (sun.shadow.mapSize.x !== quality.shadowMap) {
    sun.shadow.mapSize.set(quality.shadowMap, quality.shadowMap);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  }
  // Only near cars cast: far block cars sit in fog, and their shadow draws
  // pushed the top tier past 100 calls on the approach.
  for (const car of parked.meshes) car.castShadow = false;
  parked.castShadow = quality.crowns;
  xmas.setQuality(next);
  effects.setQuality(next);
  updateDemolition?.setQuality?.(next);
  for (const crown of crowns) {
    crown.castShadow = quality.crowns;
    // Alpha to coverage needs a multisampled target. The post-processing
    // buffer has none, and the leaves' partial alpha would let the page show
    // through, so leaves fall back to a hard alpha test there.
    if (crown.material.alphaToCoverage === quality.post) {
      crown.material.alphaToCoverage = !quality.post;
      crown.material.needsUpdate = true;
    }
  }
}
setTier(touchDevice ? 1 : 0);
function paceQuality(dt) {
  // Skipped frames and tab switches say nothing about rendering cost.
  if (!(dt > 0) || dt > 0.1) return;
  if (settle > 0) {
    settle -= dt;
    return;
  }
  pace += (dt - pace) * 0.05;
  // Below 27 fps is a struggling GPU; a steady 30 is usually a battery-saver cap.
  slow = pace > 1 / 27 ? slow + dt : Math.max(0, slow - dt);
  if (slow > 2 && tier < tiers.length - 1) {
    setTier(tier + 1);
    slow = 0;
    settle = 1.5;
    pace = 1 / 60;
  }
}
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const openingEye = new T.Vector3(),
  openingAim = new T.Vector3();
// Extremities of the dinosaur in world space: snout, tail tip and both feet.
// The skeleton is read once; bone order is pelvis, chest, two neck bones,
// head, jaw, then six tail bones.
let dinoBones = null,
  chaseOffX = 18,
  chaseOffZ = 23,
  chaseYaw = 0,
  chaseFit = 1,
  chaseDistance = 0;
// An arrow at the edge of the screen that points a vet crew to a dinosaur
// outside the shot. It is made here so the page markup stays unchanged.
const dinoArrow = document.createElement("div");
dinoArrow.setAttribute("aria-hidden", "true");
dinoArrow.style.cssText =
  "position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;display:none;" +
  "border-left:13px solid transparent;border-right:13px solid transparent;" +
  "border-bottom:26px solid #ff8a1f;filter:drop-shadow(0 1px 2px #0009);z-index:3";
const arrowLabel = document.createElement("span");
arrowLabel.style.cssText =
  "position:absolute;left:-30px;top:28px;width:60px;text-align:center;font:600 11px/1.2 system-ui,sans-serif;" +
  "color:#fff;text-shadow:0 1px 2px #000";
dinoArrow.append(arrowLabel);
renderer.domElement.parentElement?.append(dinoArrow);
// DC38 SLEEP: the classic comic sleep trail. Seven separate letters
// (world.sleep_zzz, "zzzzZZZ") rise from just above the sleeping dinosaur's
// snout: tiny at the nose, growing as they climb a short, mostly vertical
// curve, each drifting and fading on its own beat. The trail is laid out in
// screen space every frame from the projected snout, its size from the
// projected metre there, so it stays on the head as the camera moves. To keep
// clear of the result text it bends to the other side or shortens; the first
// letter never leaves the snout. Reduced motion: a still trail.
// Spans, not divs: the result hides the scene's aria-hidden divs (the arrow
// and its kin, style.css), and this one stays through the result.
const zzz = document.createElement("span");
zzz.className = "sleep-zzz";
zzz.setAttribute("aria-hidden", "true");
const zzzLetters = [];
{
  // Seven letters, whatever the locale's string holds (no dots).
  const raw = t("world.sleep_zzz");
  let letters = [...raw.replace(/[.…\s]/g, "")];
  if (!letters.length) letters = [..."zzzzZZZ"];
  while (letters.length < 7) letters.unshift(letters[0]);
  letters = letters.slice(0, 7);
  for (const ch of letters) {
    const span = document.createElement("span");
    span.textContent = ch;
    zzz.append(span);
    zzzLetters.push(span);
  }
  const style = document.createElement("style");
  style.textContent = `
.sleep-zzz{position:absolute;left:0;top:0;width:0;height:0;z-index:3;pointer-events:none;display:none}
.sleep-zzz span{position:absolute;left:0;top:0;white-space:nowrap;opacity:0;will-change:transform,opacity;
  font:900 20px/1 ui-rounded,"SF Pro Rounded","Arial Rounded MT Bold",system-ui,sans-serif;color:#f4f8ff;
  -webkit-text-stroke:.09em #2b3a7a;paint-order:stroke fill;text-shadow:0 0 .35em #9fc4ff99;
  filter:drop-shadow(0 2px 3px #0a1230aa)}`;
  document.head.append(style);
}
renderer.domElement.parentElement?.append(zzz);
const zzzHead = new T.Vector3(),
  zzzUp = new T.Vector3();
let zzzSide = 1,
  zzzLen = 1,
  zzzAvoid = [],
  zzzCheckedAt = -1,
  zzzShown = false;
function sleepZzz(sleepTime, frameSeconds) {
  const show = sleepTime != null && (reducedMotion.matches || sleepTime >= SLEEP_IMPACT + 0.5);
  const host = renderer.domElement.parentElement;
  if (!show || !host || !dinosaurExtremities()) {
    if (zzzShown) {
      zzz.style.display = "none";
      zzzShown = false;
    }
    return;
  }
  if (zzz.parentElement !== host) host.append(zzz);
  if (!zzzShown) {
    zzz.style.display = "block";
    zzzShown = true;
    zzzCheckedAt = -1;
  }
  const W = host.clientWidth,
    H = host.clientHeight,
    origin = host.getBoundingClientRect(),
    still = reducedMotion.matches,
    // Seconds the trail has shown (reduced motion: shown whole at once).
    ts = still ? 99 : sleepTime - SLEEP_IMPACT - 0.5,
    now = performance.now();
  // The result's text and buttons, measured a few times a second.
  if (now - zzzCheckedAt > 250) {
    zzzCheckedAt = now;
    zzzAvoid = [];
    const end = document.getElementById("end");
    if (end && !end.hidden)
      for (const el of end.querySelectorAll(".end-top > *, .end-bottom > *")) {
        if (el.hidden || !el.textContent.trim()) continue;
        const r = el.getBoundingClientRect();
        if (r.width && r.height)
          zzzAvoid.push([r.left - origin.left - 8, r.top - origin.top - 8, r.right - origin.left + 8, r.bottom - origin.top + 8]);
      }
  }
  // The anchor: 0.9 m above the snout tip (extremity[0], the head bone's
  // local (0, -0.4, 3.7)); the scale: one metre there, in pixels.
  zzzHead.copy(extremity[0]);
  zzzHead.y += 0.9;
  zzzUp.copy(zzzHead);
  zzzUp.y += 1;
  zzzHead.project(camera);
  zzzUp.project(camera);
  const hx = (zzzHead.x * 0.5 + 0.5) * W,
    hy = (-zzzHead.y * 0.5 + 0.5) * H,
    perM = T.MathUtils.clamp(Math.hypot(zzzUp.x - zzzHead.x, zzzUp.y - zzzHead.y) * 0.5 * H, 4, 60),
    // A trail about 9 m tall at the head, held between 22% and 45% of the
    // view's height so it reads on a phone and never fills the screen.
    unit = T.MathUtils.clamp(perM, (0.22 * H) / 9, (0.45 * H) / 9);
  // The layout of letter k for a side (+1 right, -1 left) and a length.
  const place = (k, side, len) => {
    const u = k / 6,
      rise = unit * len * (0.6 + 8.4 * Math.pow(u, 1.15)),
      bend = side * unit * len * (0.5 * u + 1.9 * u * u),
      size = T.MathUtils.clamp(unit * (0.55 + 1.75 * u) * (0.7 + 0.3 * len), 7, 0.16 * H);
    return [hx + bend, hy - rise, size];
  };
  const overlap = (side, len) => {
    let c = 0;
    for (let k = 1; k < 7; k++) {
      const [x, y, sz] = place(k, side, len),
        l = x - sz * 0.35,
        r = x + sz * 0.35,
        t = y - sz * 0.5,
        b = y + sz * 0.5;
      if (l < 0 || r > W || t < 0) c += 200;
      for (const [al, at, ar, ab] of zzzAvoid) {
        const ox = Math.min(r, ar) - Math.max(l, al),
          oy = Math.min(b, ab) - Math.max(t, at);
        if (ox > 0 && oy > 0) c += 1000 + ox * oy;
      }
    }
    return c;
  };
  // The bend side and the length that best stay clear (the right side and
  // the full trail win ties), eased so the curve swings, never jumps.
  let goal = [1, 1],
    goalCost = Infinity;
  for (const len of [1, 0.75, 0.55])
    for (const side of [1, -1]) {
      const c = overlap(side, len) + (side < 0 ? 1 : 0) + (1 - len) * 40;
      if (c < goalCost) {
        goalCost = c;
        goal = [side, len];
      }
    }
  const ease = still ? 1 : 1 - Math.exp(-(frameSeconds ?? 0.016) / 0.35);
  zzzSide += (goal[0] - zzzSide) * ease;
  zzzLen += (goal[1] - zzzLen) * ease;
  for (let k = 0; k < 7; k++) {
    const [x, y, size] = place(k, zzzSide, zzzLen),
      // Staggered in: each letter 0.22 s after the one below it.
      a = T.MathUtils.clamp((ts - k * 0.22) / 0.45, 0, 1),
      inn = a * a * (3 - 2 * a);
    let dx = 0,
      dy = 0,
      rot = -8 + 4 * k * (zzzSide < 0 ? -1 : 1),
      alpha = inn;
    if (!still) {
      // A gentle drift up and sway, and a breathing fade, out of step.
      const ph = (sleepTime ?? 0) * 2.4 - k * 0.7;
      dy = -0.12 * size * (0.5 + 0.5 * Math.sin(ph)) - (1 - inn) * 0.5 * size;
      dx = 0.06 * size * Math.sin(ph * 0.7 + 1.3);
      rot += 7 * Math.sin(ph * 0.8);
      alpha *= k === 0 ? 1 : 0.78 + 0.22 * Math.sin(ph + 1.6);
    }
    const el = zzzLetters[k];
    el.style.fontSize = `${size.toFixed(1)}px`;
    el.style.opacity = alpha.toFixed(3);
    el.style.transform =
      `translate(${(x + dx).toFixed(1)}px, ${(y + dy).toFixed(1)}px) translate(-50%, -50%) ` +
      `rotate(${rot.toFixed(1)}deg) scale(${(0.4 + 0.6 * inn).toFixed(3)})`;
  }
}
const arrowProbe = new T.Vector3();
// The marker with its turning label fits in a circle of this radius (px).
const ARROW_REACH = 46;
// Moves a marker centred at (sx, sy) up out of the touch controls (the
// thumbstick bottom left, the action button bottom right), if they show.
function clearOfControls(sx, sy) {
  const host = renderer.domElement.parentElement;
  if (!host) return sy;
  const origin = host.getBoundingClientRect();
  for (const id of ["stick", "action"]) {
    const box = document.getElementById(id)?.getBoundingClientRect();
    if (!box?.width) continue;
    const left = box.left - origin.left - 8,
      right = box.right - origin.left + 8,
      top = box.top - origin.top - 8,
      bottom = box.bottom - origin.top + 8,
      nx = T.MathUtils.clamp(sx, left, right),
      ny = T.MathUtils.clamp(sy, top, bottom);
    if (Math.hypot(sx - nx, sy - ny) < ARROW_REACH) sy = top - ARROW_REACH;
  }
  return sy;
}
// The chase camera's yaw: 0 normally. While a jump is in the air, or a
// building falls, it swings to the nearest view in which no target building
// stands between the camera and the dinosaur, and the camera is not inside a
// block. Targets: falling buildings, and during a jump every standing building
// the landing can reach.
const stompFoot = new T.Vector3();
let jumpPending = false,
  stompView = false;
const YAWS = [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4],
  yawTargets = [];
function chaseTargets(dx, dz) {
  yawTargets.length = 0;
  for (const b of city.all) {
    if (b.falling) yawTargets.push(b);
    else if (
      jumpPending &&
      !b.destroyed &&
      (near(b, dx, dz, STOMP_RADIUS + 1.5) ||
        near(
          b,
          dx + Math.sin(dino.rotation.y) * 10.5,
          dz + Math.cos(dino.rotation.y) * 10.5,
          STOMP_RADIUS + 1.5,
        ))
    )
      yawTargets.push(b);
  }
  return yawTargets;
}
const HEAD_AHEAD = 6.2,
  SNOUT_AHEAD = 11.6;
// Whether the New Year tree stands behind a point as seen from an eye: the
// line from the eye through the point, carried on past it, enters the cone.
function treeBehind(ex, ey, ez, px, py, pz) {
  for (let i = 1; i <= 20; i++) {
    const t = 1 + i * 0.1,
      x = ex + (px - ex) * t,
      y = ey + (py - ey) * t,
      z = ez + (pz - ez) * t;
    if (y < 0) return false;
    if (y > TREE.h) continue;
    if (Math.hypot(x - TREE.x, z - TREE.z) < TREE.r * (1 - y / TREE.h) + 1.5)
      return true;
  }
  return false;
}
let calmPick = false,
  chaseFresh = true,
  roarYaw = null;
const CALM_YAWS = [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4];
// PLAYER-16 VIEW: a vet crew also tries side-on turns, so a New Year tree
// between its vehicle and the dinosaur can stand between them on screen.
const VET_YAWS = [...CALM_YAWS, 1.75, -1.75];
// Whether the New Year tree's cone stands on the line from the eye to a point.
function treeOnLine(ex, ey, ez, px, py, pz) {
  for (let i = 1; i < 24; i++) {
    const t = i / 24,
      y = ey + (py - ey) * t;
    if (y < 0 || y > TREE.h) continue;
    if (Math.hypot(ex + (px - ex) * t - TREE.x, ez + (pz - ez) * t - TREE.z) < TREE.r * (1 - y / TREE.h) + 1.8)
      return true;
  }
  return false;
}
// DC31 CAMERA: London's landmarks never sink like the city blocks, so the
// chase must not stand inside them or look through them. Two kinds: the
// fixed outlines (County Hall, Parliament, the Abbey, the palace and its
// memorial, as handed to city.fixed with a height) and the London Eye, which
// is open: only its rim, hub and A-frame legs hide anything. Eye from the
// contract: hub (153, 41, -45), wheel in the plane x = 153, rim radius 39
// plus the capsules; legs from footings at x 175, z -45 +- 10.5 to the apex
// at x 161.8 (london-river.js).
const LM_EYE = { x: 153, y: 41, z: -45, r: 40, half: 3.2 },
  LM_LEGS = [-1, 1].map((s) => [175, 0.6, -45 + 10.5 * s, 161.8, 40.6, -45 + s]);
const lmNear = [];
let lmEyeNear = false;
// The landmarks within reach of the dinosaur this frame (none outside London).
function landmarksNear(dx, dz, reach) {
  lmNear.length = 0;
  lmEyeNear = false;
  // Paris DC35 CORE: Paris's landmarks (the tower's feet, Chaillot) too.
  if (!FOREIGN) return 0;
  for (const b of city.fixed)
    if ((b.top ?? b.h ?? 0) >= 4 && near(b, dx, dz, reach)) lmNear.push(b);
  lmEyeNear = LONDON && Math.hypot(dx - LM_EYE.x, dz - LM_EYE.z) < reach + LM_EYE.r + 25;
  return lmNear.length + (lmEyeNear ? 1 : 0);
}
function segDist(px, py, pz, s) {
  const ax = s[0], ay = s[1], az = s[2],
    vx = s[3] - ax, vy = s[4] - ay, vz = s[5] - az,
    t = T.MathUtils.clamp(((px - ax) * vx + (py - ay) * vy + (pz - az) * vz) / (vx * vx + vy * vy + vz * vz), 0, 1);
  return Math.hypot(px - ax - vx * t, py - ay - vy * t, pz - az - vz * t);
}
// How deep an eye stands in a landmark: 0 clear, 0.3 within 3.5 m of a wall
// (it never pulls the eye in), 1 within 2 m (a lead, so the eased pull-in
// is out before the near plane cuts the wall), 1 to 3 inside.
function lmEyeCost(ex, ey, ez) {
  let c = 0;
  for (const b of lmNear) {
    const top = b.top ?? b.h;
    if (ey > top + 2.5) continue;
    if (contains(b, ex, ez)) c += 1 + Math.min(2, (top + 2.5 - ey) / 10);
    else if (near(b, ex, ez, 2)) c += 1;
    else if (near(b, ex, ez, 3.5)) c += 0.3;
  }
  if (lmEyeNear) {
    const { x, y, z, r, half } = LM_EYE,
      off = Math.abs(ex - x),
      rad = Math.hypot(ey - y, ez - z);
    // In the wheel's own plane: among the rim, the capsules or the spokes.
    // DC34: once the wheel has broken free (eyeElapsed), only the legs stay.
    if (eyeElapsed == null) {
      if (off < half + 3 && rad < r + 5) c += rad > r - 6 ? 2 : 1;
      // Beside the hub and spindle.
      if (Math.abs(ex - x) < 12 && rad < 5) c += 1.5;
    }
    for (const s of LM_LEGS) if (segDist(ex, ey, ez, s) < 4.5) c += 1.5;
  }
  return c;
}
// Whether a landmark stands on the line from the eye to a point: 1 for a
// solid building, 0.8 for one of the Eye's thick legs, 0.35 for its open rim.
function lmLineCost(ex, ey, ez, px, py, pz) {
  let c = 0;
  for (const b of lmNear) if (blocksSight(b, ex, ey, ez, px, py, pz)) c += 1;
  if (lmEyeNear) {
    const { x, y, z, r, half } = LM_EYE;
    const dx = px - ex;
    if (Math.abs(dx) > 1e-3 && eyeElapsed == null) {
      const t = (x - ex) / dx;
      if (t > 0.04 && t < 0.96) {
        const rad = Math.hypot(ey + (py - ey) * t - y, ez + (pz - ez) * t - z);
        if (Math.abs(rad - r) < half + 1.5) c += 0.35;
      }
    }
    for (let i = 1; i < 12; i++) {
      const t = i / 12,
        qx = ex + (px - ex) * t,
        qy = ey + (py - ey) * t,
        qz = ez + (pz - ez) * t;
      if (LM_LEGS.some((s) => segDist(qx, qy, qz, s) < 1.6)) {
        c += 0.8;
        break;
      }
    }
  }
  return c;
}
// The whole cost of an eye: standing in a landmark, then the body, head and
// feet (and a responder's vehicle) hidden behind one.
function lmCost(ex, ey, ez, dx, dz, hx, hz, lift) {
  // A responder's own vehicle counts like the body.
  const crew = Math.hypot(dx - focusX, dz - focusZ) > 3;
  return (
    3 * lmEyeCost(ex, ey, ez) +
    (crew ? lmLineCost(ex, ey, ez, focusX, 1.5, focusZ) : 0) +
    lmLineCost(ex, ey, ez, dx, 6 + lift, dz) +
    0.7 * lmLineCost(ex, ey, ez, hx, 10 + lift, hz) +
    0.3 * lmLineCost(ex, ey, ez, dx, 1 + lift, dz)
  );
}
// The yaw every candidate turns from: 0 (the street view), or for a vet crew
// with target framing the turn that puts the dinosaur beyond its van.
// Paris DC35 CORE: the Eiffel Tower (TOWER lane: centre 245, 48, 155 m to
// the antenna tip) framed over the dinosaur. towerYaw is the chase turn whose
// eye stands behind the dinosaur on the line from the tower (the chase
// offset at yaw 0 is +18 x, +23 z). towerShot is the postcard: the eye low
// behind the dinosaur, the body in the lower third, the tip near the top.
// DC43 CORE: in Dubai the hero is Burj Khalifa (HEROES: the tower rectangle
// x -116..-50, z -131..-69, 218 m to the spire tip). Its opening is aerial:
// the eye high, well back and swung east (side), so the whole tower stands
// over the dinosaur with the gold sky behind.
const TOWER = DUBAI ? { x: -83, z: -100, h: 218 } : { x: 245, z: 48, h: 155 },
  SHOT = DUBAI ? { back: 118, side: 42, rise: 46 } : { back: 52, side: 3, rise: 12 },
  LOBBY = DUBAI ? { near: 90, far: 170, side: 30, rise: 14 } : { near: 46, far: 78, side: 3, rise: 5.5 };
function towerYaw(dx, dz) {
  return Math.atan2(dz - TOWER.z, dx - TOWER.x) - Math.atan2(23, 18);
}
// DC43 FRAME R1: the Dubai opening is an elevated three-quarter view, not a
// distant aerial. FOV-aware pitch: the dinosaur's feet sit at NDC -0.6 (well
// inside the frame, clear of the bottom HUD), and the tower rises as far as
// the frame allows; when the spire fits under NDC 0.82 the pitch splits the
// difference. The eye swings a little east so the tower stands beside the
// head, not behind it. DUBAI_OPEN_FOV widens the lens while the opening holds.
const DUBAI_SHOT = { back: 58, side: 17, rise: 21 },
  DUBAI_OPEN_FOV = 62;
let dubaiOpenK = 0;
// DC47 CAMERA: how far the chase view is tilted up by the manual look-up
// (0..1), so render() can open the far plane and haze to the sky line.
let lookTilt = 0;
function dubaiTowerShot(eye, aim, cx, cy, cz) {
  const tx = TOWER.x - cx,
    tz = TOWER.z - cz,
    tl = Math.hypot(tx, tz) || 1,
    ux = tx / tl,
    uz = tz / tl,
    { back, side } = DUBAI_SHOT,
    ex = cx - ux * back - uz * side,
    ez = cz - uz * back + ux * side,
    g = groundAt(cx, cz),
    ey = Math.max(g + DUBAI_SHOT.rise, groundAt(ex, ez) + 6, cy + 9),
    t = Math.tan((DUBAI_OPEN_FOV * Math.PI) / 360),
    down = Math.atan2(g - ey, Math.hypot(cx - ex, cz - ez)),
    up = Math.atan2(TOWER.h - ey, Math.hypot(TOWER.x - ex, TOWER.z - ez)),
    pd = down + Math.atan(0.6 * t),
    pt = up - Math.atan(0.82 * t),
    pitch = pt <= pd ? (pt + pd) / 2 : pd;
  eye.set(ex, ey, ez);
  // Horizontal aim halfway between the dinosaur and the tower's foot, so
  // both share the frame on a portrait phone too.
  const ax = (cx + TOWER.x) / 2 - ex,
    az = (cz + TOWER.z) / 2 - ez,
    bx = cx - ex,
    bz = cz - ez,
    k = Math.min(1, 0.35 * (Math.hypot(bx, bz) / (Math.hypot(ax, az) || 1))),
    hx = bx + (ax - bx) * k,
    hz = bz + (az - bz) * k,
    hl = Math.hypot(hx, hz) || 1,
    c = Math.cos(pitch) * 30;
  aim.set(ex + (hx / hl) * c, ey + Math.sin(pitch) * 30, ez + (hz / hl) * c);
}
// DC51 CAMERA: the postcard and its hard cut are gone; players could not
// find the dinosaur in it. The intro now opens close on the whole dinosaur
// (a sphere fit on the narrower half-angle, so portrait and landscape both
// hold snout to tail) and then, in one continuous move, orbits round it and
// zooms out (log distance, eased elevation) to land exactly on the tower
// shot (previewPose), which the chase's opening hold continues from. The
// swing is picked once per intro: a path whose sampled eyes stay clear of
// roofs and see the body, preferring the fountain and Burj Khalifa behind
// the dinosaur and the face toward the lens. Any roof the path still meets
// lifts the eye along a precomputed profile, so the lift never pops.
// Reduced motion holds the tower shot still for the whole intro.
// DC51 ANGLE: the first frame is no longer the tower shot's bearing plus a
// small swing (that opened on the tail, half behind a palm, and barely
// turned). It is a broadside three-quarter view across the body, a little
// toward the face, from whichever side keeps buildings and the plaza palms
// out of the line of sight; the body spans ~45% of the width (log zoom from
// there), the eye starts ~18-22 m up, over the palm crowns, and the path
// must turn at least ~40 degrees on its way to the tower shot.
const DUBAI_INTRO = {
    fountain: new T.Vector3(18, 0, 16),
    hold: 0.1,
    width: 0.45, // share of the frame width the body spans on the first frame
    eyeUp: 18, // lowest first-frame eye height above the ground (palm tops ~15)
    toFace: [0.6, 0.35, 0.9], // radians from broadside toward the head
    minTurn: 0.7,
    maxTurn: 2.4,
    samples: 24,
    // Crowns of the spawn plaza's two palm rows (dubai-life.js: palm(-158, z)
    // and palm(-124, z + 7) for z = 26..116 step 15), as sight spheres.
    palms: (() => {
      const out = [];
      for (let z = 26; z <= 116; z += 15) out.push([-158, z], [-124, z + 7]);
      return out;
    })(),
    palmY: 10.5,
    palmR: 3.8,
  },
  dubaiIntroEye = new T.Vector3(),
  dubaiIntroAim = new T.Vector3(),
  dubaiIntroDir = new T.Vector3(),
  dubaiOrbit = { last: null, swing: 0, lift: new Float32Array(25) };
function dubaiRoofLift(x, y, z) {
  let need = groundAt(x, z) + 2.5;
  for (const list of [city.all, city.fixed])
    for (const b of list)
      if (!b.destroyed && near(b, x, z, 4)) need = Math.max(need, (b.top ?? b.h ?? 0) + 4);
  return Math.max(0, need - y);
}
function dubaiSees(ex, ey, ez, px, py, pz) {
  for (const list of [city.all, city.fixed])
    for (const b of list) if (!b.destroyed && blocksSight(b, ex, ey, ez, px, py, pz)) return false;
  return true;
}
// DC51 ANGLE: does a plaza palm crown cut the segment eye -> point?
function dubaiPalmBlocks(ex, ey, ez, px, py, pz) {
  const { palms, palmY, palmR } = DUBAI_INTRO,
    dx = px - ex,
    dy = py - ey,
    dz = pz - ez,
    l2 = dx * dx + dy * dy + dz * dz || 1;
  for (const [x, z] of palms) {
    const y = groundAt(x, z) + palmY,
      t = T.MathUtils.clamp(((x - ex) * dx + (y - ey) * dy + (z - ez) * dz) / l2, 0, 1),
      qx = ex + dx * t - x,
      qy = ey + dy * t - y,
      qz = ez + dz * t - z;
    if (qx * qx + qy * qy + qz * qz < palmR * palmR) return true;
  }
  return false;
}
// The orbit eye at progress k (0 close, 1 the tower shot) for a swing (the
// first frame's bearing minus the tower shot's), from the first frame's
// horizontal distance d0 and elevation e0.
function dubaiOrbitEye(out, k, swing, c, end, d0, e0) {
  const ex = end.x - c.x,
    ez = end.z - c.z,
    d1 = Math.max(1, Math.hypot(ex, ez)),
    e1 = Math.atan2(end.y - c.y, d1),
    yaw = Math.atan2(ex, ez) + swing * (1 - k),
    d = d0 * Math.pow(d1 / d0, k),
    e = e0 + (e1 - e0) * k;
  return out.set(c.x + Math.sin(yaw) * d, c.y + Math.tan(e) * d, c.z + Math.cos(yaw) * d);
}
function dubaiIntroShot(intro) {
  // The deep view (render()) and the opening lens hold for the whole intro,
  // so the chase's opening hold starts from the same lens and view.
  dubaiOpenK = 1;
  camera.fov = DUBAI_OPEN_FOV;
  camera.updateProjectionMatrix();
  previewPose(previewEye, previewAim, true);
  if (reducedMotion.matches) {
    camera.position.copy(previewEye);
    camera.lookAt(previewAim);
    return;
  }
  const c = dubaiIntroAim.copy(dino.position).add(dinoCentre),
    half = (camera.fov * Math.PI) / 360,
    across = Math.atan(Math.tan(half) * camera.aspect),
    R = dinoRadius || 9,
    // Body length ~1.7 R spans `width` of the frame across (portrait too),
    // never so close that it overflows the height.
    d0 = Math.max((0.85 * R) / (DUBAI_INTRO.width * Math.tan(across)), (0.85 * R) / Math.tan(half)),
    g0 = groundAt(c.x, c.z),
    e0 = Math.atan2(Math.max(g0 + DUBAI_INTRO.eyeUp, g0 + 0.7 * d0) - c.y, d0),
    { samples, minTurn, maxTurn } = DUBAI_INTRO,
    o = dubaiOrbit;
  if (o.last === null || intro < o.last) {
    // A new intro (or a retry): choose the start bearing and bake the lift.
    const f = DUBAI_INTRO.fountain,
      yaw = dino.rotation.y,
      fx = Math.sin(yaw),
      fz = Math.cos(yaw),
      head = [c.x + fx * 6, c.y + 3, c.z + fz * 6],
      tail = [c.x - fx * 6, c.y, c.z - fz * 6],
      endYaw = Math.atan2(previewEye.x - c.x, previewEye.z - c.z),
      sees = (p, q) => dubaiSees(p.x, p.y, p.z, q[0], q[1], q[2]) && !dubaiPalmBlocks(p.x, p.y, p.z, q[0], q[1], q[2]);
    let best = -Infinity;
    for (const sideSign of [1, -1])
      for (const [n, a] of DUBAI_INTRO.toFace.entries()) {
        // Unit bearing from the body to the eye: broadside, turned a toward the head.
        const sx = sideSign * fz,
          sz = -sideSign * fx,
          bx = sx * Math.cos(a) + fx * Math.sin(a),
          bz = sz * Math.cos(a) + fz * Math.sin(a);
        let swing = Math.atan2(bx, bz) - endYaw;
        swing -= Math.round(swing / (2 * Math.PI)) * 2 * Math.PI;
        const turn = Math.abs(swing);
        let score = -0.4 * n;
        if (turn < minTurn) score -= 3 * (minTurn - turn) + 2;
        if (turn > maxTurn) score -= 2 * (turn - maxTurn);
        for (let i = 0; i <= 6; i++) {
          const p = dubaiOrbitEye(dubaiIntroEye, i / 6, swing, c, previewEye, d0, e0),
            w = i < 3 ? 2 : 1; // the opening frames matter most
          if (dubaiRoofLift(p.x, p.y, p.z) > 0) score -= 3 * w;
          if (!sees(p, [c.x, c.y, c.z])) score -= 5 * w;
          if (i < 3 && !sees(p, head)) score -= 3;
          if (i < 2 && !sees(p, tail)) score -= 2;
        }
        // The first frame: fountain and tower behind the body if possible.
        const vx = -bx,
          vz = -bz,
          dir = (x, z) => (vx * (x - c.x) + vz * (z - c.z)) / (Math.hypot(x - c.x, z - c.z) || 1);
        score += 0.6 * dir(f.x, f.z) + 0.3 * dir(TOWER.x, TOWER.z);
        if (score > best) {
          best = score;
          o.swing = swing;
        }
      }
    for (let i = 0; i <= samples; i++) {
      const p = dubaiOrbitEye(dubaiIntroEye, i / samples, o.swing, c, previewEye, d0, e0);
      o.lift[i] = dubaiRoofLift(p.x, p.y, p.z);
    }
    // Spread each lift to its neighbours so the eye rises before a roof.
    for (let pass = 0; pass < 2; pass++)
      for (let i = 0; i <= samples; i++)
        o.lift[i] = Math.max(o.lift[i], 0.7 * (o.lift[i - 1] ?? 0), 0.7 * (o.lift[i + 1] ?? 0));
  }
  o.last = intro;
  const u = T.MathUtils.clamp((intro - DUBAI_INTRO.hold) / (1 - DUBAI_INTRO.hold), 0, 1),
    k = u * u * u * (u * (u * 6 - 15) + 10),
    eye = dubaiOrbitEye(dubaiIntroEye, k, o.swing, c, previewEye, d0, e0),
    s = k * samples,
    i0 = Math.min(samples - 1, Math.floor(s));
  eye.y += o.lift[i0] + (o.lift[i0 + 1] - o.lift[i0]) * (s - i0);
  // Aim: on the body's centre, turning onto the tower shot's aim as it lands.
  const a = T.MathUtils.smoothstep(k, 0.35, 1),
    look = dubaiIntroDir.copy(c).sub(eye).normalize(),
    ax = previewAim.x - previewEye.x,
    ay = previewAim.y - previewEye.y,
    az = previewAim.z - previewEye.z,
    al = Math.hypot(ax, ay, az) || 1;
  look.multiplyScalar(1 - a);
  look.set(look.x + (ax / al) * a, look.y + (ay / al) * a, look.z + (az / al) * a).normalize();
  camera.position.copy(eye);
  camera.lookAt(eye.x + look.x * 30, eye.y + look.y * 30, eye.z + look.z * 30);
}
// DC50 SHOT: each new Dubai intro tells the lake (dubai-lake.js) once, so its
// fountain can start a show on the first frame whatever the lobby time was.
let dubaiIntroLast = null;
function cueDubaiIntro(intro) {
  const opening = intro !== null;
  if (opening && (dubaiIntroLast === null || intro < dubaiIntroLast)) {
    try {
      dubaiLake?.cueIntro?.();
    } catch (e) {
      console.warn("dubai lake cueIntro", e);
    }
  }
  dubaiIntroLast = opening ? intro : null;
  // DC51 CAMERA: a skip or a finished intro forgets the orbit, so a retry
  // chooses its swing again for wherever the dinosaur now stands.
  if (!opening) dubaiOrbit.last = null;
}
function towerShot(eye, aim, cx, cy, cz) {
  if (DUBAI) return dubaiTowerShot(eye, aim, cx, cy, cz);
  // Portrait phones see only ~24 degrees across, so the two stack: the eye
  // 52 m behind and 12 m up, straight down the axis, puts the tower's foot
  // just over the dinosaur's head and the tip under the top edge (the
  // dinosaur 2 to 13 degrees below the horizon, the tip ~26 above; the
  // aim sits a little above the middle, clear of the HUD at the top).
  const tx = TOWER.x - cx,
    tz = TOWER.z - cz,
    tl = Math.hypot(tx, tz) || 1,
    ux = tx / tl,
    uz = tz / tl,
    back = SHOT.back,
    side = SHOT.side,
    ex = cx - ux * back - uz * side,
    ez = cz - uz * back + ux * side,
    g = groundAt(cx, cz),
    ey = g + Math.max(SHOT.rise, (cy - g) * 1.2);
  eye.set(ex, ey, ez);
  // Pitch: halfway between the dinosaur's feet and the tower's tip.
  const far = Math.hypot(TOWER.x - ex, TOWER.z - ez),
    up = Math.atan2(TOWER.h - ey, far),
    down = Math.atan2(g - ey, back),
    pitch = down + (up - down) * 0.56,
    ax = TOWER.x - ex,
    az = TOWER.z - ez,
    al = Math.hypot(ax, az) || 1;
  aim.set(ex + (ax / al) * 30, ey + Math.tan(pitch) * 30, ez + (az / al) * 30);
}
// Paris DC35 LOBBY: the lobby preview's postcard, fitted to the canvas part
// the preview controls leave free. The tag, hint and corner buttons sit over
// the top of the canvas; lobbyTop is the NDC height just under the lowest of
// them that crosses the centre column (where the tower's upper half stands).
// lobbyTowerShot then takes the nearest pull-back (46 to 78 m) at which the
// tip fits under that line and the dinosaur's feet stay above the bottom
// edge, pitching halfway between the two limits; when no pull-back fits (a
// short phone canvas) the dinosaur wins and the tip rises as far as it can.
// It returns the lowest orbit elevation, so the orbit keeps the upward look.
let lobbyTopAt = -1e9,
  lobbyTopN = 0.9;
function lobbyTop() {
  const now = performance.now();
  if (now - lobbyTopAt < 500) return lobbyTopN;
  lobbyTopAt = now;
  lobbyTopN = 0.9;
  const box = renderer.domElement.getBoundingClientRect();
  if (!(box.height > 0)) return lobbyTopN;
  const l = box.left + box.width * 0.42,
    r = box.left + box.width * 0.58;
  let low = box.top;
  for (const sel of ["#view > .tag", "#corner", "#view-hint"]) {
    const el = document.querySelector(sel);
    if (!el) continue;
    const b = el.getBoundingClientRect();
    if (b.width > 0 && b.height > 0 && b.right > l && b.left < r && b.top < box.top + box.height * 0.5)
      low = Math.max(low, b.bottom + 6);
  }
  lobbyTopN = T.MathUtils.clamp(1 - (2 * (low - box.top)) / box.height, 0.2, 0.9);
  return lobbyTopN;
}
// DC43 FRAME R1: the Dubai lobby is the postcard aerial from the east,
// looking west-north-west over the Souk and the lake to the tower, the Mall
// to the right, the gold horizon behind (ref.png). The eye stands high
// enough to see the water and the tower's foot; the pitch puts the spire
// under the lobby controls. The pivot is on the tower's axis, so the orbit
// circles Burj Khalifa. Returns the lowest orbit elevation.
const DUBAI_LOBBY = { x: 285, y: 100, z: 68 };
function dubaiLobbyShot(eye, aim) {
  const t = Math.tan((camera.fov * Math.PI) / 360),
    top = Math.atan((lobbyTop() - 0.05) * t),
    { x: ex, y: ey, z: ez } = DUBAI_LOBBY,
    far = Math.hypot(TOWER.x - ex, TOWER.z - ez),
    up = Math.atan2(TOWER.h - ey, far),
    // The middle of the lake (40, -10) stays above NDC -0.75.
    lake = Math.atan2(-ey, Math.hypot(40 - ex, -10 - ez)) + Math.atan(0.75 * t),
    pitch = Math.max(Math.min(up - top, 0), lake);
  eye.set(ex, ey, ez);
  aim.set(TOWER.x, ey + Math.tan(pitch) * far, TOWER.z);
  return Math.min(0.08, -pitch - 0.01);
}
function lobbyTowerShot(eye, aim) {
  if (DUBAI) return dubaiLobbyShot(eye, aim);
  const t =Math.tan((camera.fov * Math.PI) / 360),
    top = Math.atan(lobbyTop() * t),
    bottom = Math.atan(-0.86 * t),
    cx = dino.position.x + dinoCentre.x,
    cz = dino.position.z + dinoCentre.z,
    feet = dino.position.y,
    tx = TOWER.x - cx,
    tz = TOWER.z - cz,
    tl = Math.hypot(tx, tz) || 1,
    ux = tx / tl,
    uz = tz / tl;
  let pitch = 0;
  for (let back = LOBBY.near; back <= LOBBY.far; back += 4) {
    const ex = cx - ux * back - uz * LOBBY.side,
      ez = cz - uz * back + ux * LOBBY.side,
      ey = Math.max(feet + LOBBY.rise, groundAt(ex, ez) + 2.5),
      up = Math.atan2(TOWER.h - ey, Math.hypot(TOWER.x - ex, TOWER.z - ez)),
      lo = up - top,
      hi = Math.atan2(feet - ey, back) - bottom;
    eye.set(ex, ey, ez);
    pitch = lo <= hi ? (lo + hi) / 2 : hi;
    if (lo <= hi) break;
  }
  const ax = TOWER.x - eye.x,
    az = TOWER.z - eye.z,
    al = Math.hypot(ax, az) || 1,
    c = Math.cos(pitch) * 30;
  aim.set(eye.x + (ax / al) * c, eye.y + Math.sin(pitch) * 30, eye.z + (az / al) * c);
  return Math.min(0.08, -pitch - 0.01);
}
const towerEye = new T.Vector3(),
  towerAim = new T.Vector3(),
  towerQ = new T.Quaternion(),
  towerFrom = new T.Vector3();
let chooseBase = 0;
function chooseYaw(mx, mz, r, dx, dz, lift) {
  const targets = chaseTargets(dx, dz),
    B = chooseBase;
  const hs = Math.sin(dino.rotation.y),
    hc = Math.cos(dino.rotation.y),
    hx = dx + hs * HEAD_AHEAD,
    hz = dz + hc * HEAD_AHEAD,
    sx = dx + hs * SNOUT_AHEAD,
    sz = dz + hc * SNOUT_AHEAD;
  // Near the crushed vehicles, the head and neck must not cover either.
  const near = !poseBodySpheres()
    ? []
    : livePairs.filter(
        (p) => Math.hypot(p.position.x - dx, p.position.z - dz) < 12,
      );
  calmPick = !targets.length && !stompView;
  // DC31 CAMERA: beside a London landmark, turn to the clearest view: the eye
  // outside every landmark, the body and head not behind one, the Eye's rim
  // and legs counted lightly so the wheel can share the frame. Among clear
  // turns the face-on one nearest the current turn wins, and the current
  // turn keeps a bonus, so the view settles. A view that is hidden now turns
  // at once (not as a calm drift), even while the player is exploring.
  // DC31 CAMERA: a London responder (vet, fire engine, sleigh) turns from
  // the framing turn in which W drives at the dinosaur. Its first chase frame
  // takes that turn as it is (the pull-in below keeps the eye out of the
  // landmarks); later frames leave it only for a real landmark occlusion,
  // never for the dinosaur's face (that rule is the dinosaur's own).
  const responder = FOREIGN && Math.hypot(dx - focusX, dz - focusZ) > 3;
  if (responder && !targets.length && !stompView && chaseFresh) return B;
  // Paris DC35 CORE: the Paris dinosaur's first chase frame looks down the
  // axis over its shoulder, across Pont d'Iéna to the tower.
  if (HERO_MAP && !responder && !targets.length && chaseFresh) return towerYaw(dx, dz);
  if (!targets.length && landmarksNear(dx, dz, 24 * r + 40)) {
    const ey = 24 * r * camRise,
      cost = (yaw) =>
        lmCost(
          mx + (18 * Math.cos(yaw) - 23 * Math.sin(yaw)) * r,
          ey,
          mz + (18 * Math.sin(yaw) + 23 * Math.cos(yaw)) * r,
          dx, dz, hx, hz, lift,
        ),
      here = cost(chaseYaw);
    // Only a real occlusion turns the view (an eye inside or against a wall,
    // or the body behind one); a near miss does not.
    if (here >= 1) {
      let best = chaseYaw,
        bestScore = -Infinity;
      for (const y0 of [...VET_YAWS, 2.1, -2.1]) {
        const yaw = y0 + B,
          ox = 18 * Math.cos(yaw) - 23 * Math.sin(yaw),
          oz = 18 * Math.sin(yaw) + 23 * Math.cos(yaw),
          front = (ox * hs + oz * hc) / Math.hypot(ox, oz),
          score =
            -4 * cost(yaw) +
            0.3 * front -
            0.2 * Math.abs(y0) -
            0.25 * Math.abs(yaw - chaseYaw);
        if (score > bestScore) {
          bestScore = score;
          best = yaw;
        }
      }
      calmPick = false;
      return best;
    }
    // Clear now: go home only when the home turn and both its neighbours are
    // clear too (a margin, so the view does not swing back and forth at a
    // corner); otherwise stay.
    if (!near.length || responder)
      return cost(B) < 1 && cost(B + 0.35) < 1 && cost(B - 0.35) < 1 ? B : chaseYaw;
  }
  if (responder && !targets.length && !stompView) return B;
  if (!targets.length && stompView) {
    // A stomp: look from behind the shoulders, so the head and jaws cannot
    // hide either foot's contact or the snow thrown from it.
    let best = chaseYaw,
      bestScore = -Infinity;
    for (const y0 of CALM_YAWS) {
      const yaw = y0 + B,
        ox = 18 * Math.cos(yaw) - 23 * Math.sin(yaw),
        oz = 18 * Math.sin(yaw) + 23 * Math.cos(yaw),
        front = (ox * hs + oz * hc) / Math.hypot(ox, oz),
        score = -Math.max(front, -0.5) - 0.2 * Math.abs(yaw - chaseYaw);
      if (score > bestScore) {
        bestScore = score;
        best = yaw;
      }
    }
    return best;
  }
  if (!targets.length) {
    // Nothing falling: near the tree, turn the view until the head reads
    // against the square instead of the tree's lights. Steering is camera-
    // relative (game.js), so up stays up the screen.
    // PLAYER-16 VIEW: a vet crew near the tree weighs whether the tree hides
    // its own vehicle or the dinosaur from each turn.
    const crew = Math.hypot(dx - focusX, dz - focusZ) > 3 &&
      Math.min(Math.hypot(focusX - TREE.x, focusZ - TREE.z), Math.hypot(dx - TREE.x, dz - TREE.z)) < 45;
    if (Math.hypot(hx - TREE.x, hz - TREE.z) > 40 && !near.length && !crew) return B;
    // Among clear turns prefer one that sees the face, not the back of the
    // head; keep the current turn while it stays clear, so the view settles.
    let best = B,
      bestScore = -Infinity;
    for (const y0 of crew ? VET_YAWS : CALM_YAWS) {
      const yaw = y0 + B,
        ox = 18 * Math.cos(yaw) - 23 * Math.sin(yaw),
        oz = 18 * Math.sin(yaw) + 23 * Math.cos(yaw),
        ex = mx + ox * r,
        ey = 24 * r,
        ez = mz + oz * r;
      if (crew) {
        // The eye at the height the chase actually uses (a far dinosaur
        // lowers it).
        const ey = 24 * r * camRise;
        // The crew's own vehicle and the dinosaur's body and head must not be
        // behind the trunk; an eye beside the trunk sees only needles. Among
        // clear turns, the one nearest the framing turn (behind the vehicle)
        // and the current turn wins, so the view settles.
        const hide =
          (treeOnLine(ex, ey, ez, focusX, 1.5, focusZ) ? 2 : 0) +
          (treeOnLine(ex, ey, ez, dx, 3 + lift, dz) ? 0.5 : 0) +
          (treeOnLine(ex, ey, ez, dx, 7 + lift, dz) ? 0.7 : 0) +
          (treeOnLine(ex, ey, ez, hx, 10 + lift, hz) ? 0.5 : 0) +
          (ey < TREE.h && Math.hypot(ex - TREE.x, ez - TREE.z) < TREE.r + 12 ? 2 : 0),
          score =
            -3 * hide -
            0.3 * Math.abs(y0) -
            0.25 * Math.abs(yaw - chaseYaw) +
            (Math.abs(yaw - chaseYaw) < 0.05 ? 0.5 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = yaw;
        }
        continue;
      }
      // A face against the tree's lights costs less than a hidden vehicle.
      let hidden =
        treeBehind(ex, ey, ez, hx, 10 + lift, hz) ||
        treeBehind(ex, ey, ez, sx, 9.5 + lift, sz)
          ? 0.7
          : 0;
      for (const p of near)
        if (bodyHides(ex, ey, ez, p.position.x, 1.4, p.position.z)) hidden++;
      const front = (ox * hs + oz * hc) / Math.hypot(ox, oz),
        score =
          front -
          3 * hidden -
          0.25 * Math.abs(yaw - chaseYaw) +
          (Math.abs(yaw - chaseYaw) < 0.05 ? 0.5 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = yaw;
      }
    }
    return best;
  }
  const order = YAWS.map((y) => y + B).sort(
    (a, b) => Math.abs(a - chaseYaw) - Math.abs(b - chaseYaw),
  );
  // Two passes: first also keep the crushed vehicles in sight, then without.
  for (const keepProps of near.length ? [true, false] : [false])
    for (const yaw of order) {
      const ox = 18 * Math.cos(yaw) - 23 * Math.sin(yaw),
        oz = 18 * Math.sin(yaw) + 23 * Math.cos(yaw),
        ex = mx + ox * r,
        ey = 24 * r,
        ez = mz + oz * r;
      let clear =
        !keepProps ||
        !near.some((p) =>
          bodyHides(ex, ey, ez, p.position.x, 1.4, p.position.z),
        );
      if (clear)
        for (const b of targets)
          if (
            blocksSight(b, ex, ey, ez, dx, 6 + lift, dz) ||
            blocksSight(b, ex, ey, ez, dx, 0.5, dz) ||
            blocksSight(b, ex, ey, ez, hx, 10 + lift, hz) ||
            blocksSight(b, ex, ey, ez, sx, 9.5 + lift, sz)
          ) {
            clear = false;
            break;
          }
      if (clear)
        for (const b of city.all)
          if (!b.destroyed && ey < (b.top ?? b.h) && contains(b, ex, ez)) {
            clear = false;
            break;
          }
      if (clear) return yaw;
    }
  return chaseYaw;
}

// Whether the dinosaur's chest, neck or head, as posed now, stands between
// the eye and a point (a crushed vehicle at its feet): the line is sampled
// against spheres round the chest, neck and head bones and the snout.
const bodySpheres = Array.from({ length: 6 }, () => [new T.Vector3(), 0]);
function poseBodySpheres() {
  if (!dinoBones) return false;
  const r = [2.0, 1.6, 1.6, 1.8, 1.5, 1.1];
  [1, 2, 3, 4].forEach((b, i) =>
    dinoBones[b].getWorldPosition(bodySpheres[i][0]),
  );
  bodySpheres[5][0].copy(extremity[0]);
  bodySpheres[4][0].lerpVectors(bodySpheres[3][0], extremity[0], 0.5);
  bodySpheres.forEach((s, i) => (s[1] = r[i]));
  return true;
}
function bodyHides(ex, ey, ez, px, py, pz) {
  for (let i = 1; i < 20; i++) {
    const t = i / 20,
      x = ex + (px - ex) * t,
      y = ey + (py - ey) * t,
      z = ez + (pz - ez) * t;
    for (const [c, r] of bodySpheres)
      if (Math.hypot(x - c.x, y - c.y, z - c.z) < r) return true;
  }
  return false;
}
// Whether the New Year tree stands between the camera and a point: the line
// is sampled against the tree's cone.
const TREE = FOREIGN ? { x: 1e5, z: 1e5, r: 0, h: 0 } : { x: -5.5, z: 7.3, r: 7.2, h: 37 },
  // DC42 TREE: TREE's standing size; a fallen tree zeroes r and h.
  TREE_HOME = { ...TREE };
function treeHides(px, py, pz) {
  const c = camera.position;
  for (let i = 1; i < 24; i++) {
    const t = i / 24,
      x = c.x + (px - c.x) * t,
      y = c.y + (py - c.y) * t,
      z = c.z + (pz - c.z) * t;
    if (y < 0 || y > TREE.h) continue;
    if (Math.hypot(x - TREE.x, z - TREE.z) < TREE.r * (1 - y / TREE.h))
      return true;
  }
  return false;
}
function pointToDinosaur(vet) {
  if (!vet) {
    dinoArrow.style.display = "none";
    return;
  }
  // The same anchors as the game's dart range: dinosaur root to van.
  const dx = dino.position.x,
    dz = dino.position.z,
    label = t("world.distance", { count: Math.round(Math.hypot(dx - focusX, dz - focusZ)) });
  arrowProbe.set(dx, 5, dz).project(camera);
  // Behind the camera the projection flips; mirror it back.
  if (arrowProbe.z > 1) arrowProbe.multiplyScalar(-1);
  const canvas = renderer.domElement,
    w = canvas.clientWidth,
    h = canvas.clientHeight;
  const inside = Math.abs(arrowProbe.x) < 0.92 && Math.abs(arrowProbe.y) < 0.85;
  if (inside) {
    // DC14: on screen but under the HUD panel (a short landscape screen):
    // a marker just below the panel, pointing up at the dinosaur.
    const hud = document.getElementById("hud");
    if (hud && !hud.hidden && hud.offsetWidth) {
      const r = hud.getBoundingClientRect(),
        o = canvas.getBoundingClientRect(),
        px = ((arrowProbe.x + 1) / 2) * w,
        // The body (5 m up) stands under the panel.
        py = ((1 - arrowProbe.y) / 2) * h,
        l = r.left - o.left,
        rr = r.right - o.left,
        b = r.bottom - o.top;
      if (px > l - 6 && px < rr + 6 && py < b + 6 && b < h * 0.8) {
        const sx = T.MathUtils.clamp(px, l + 20, rr - 20),
          sy = b + 17;
        dinoArrow.style.display = "block";
        dinoArrow.style.transform = `translate(${sx - 13}px, ${sy - 13}px) rotate(0rad)`;
        arrowLabel.style.transform = "rotate(0rad)";
        arrowLabel.textContent = label;
        return;
      }
    }
    // On screen but behind the tree: a small marker over where it stands.
    // The tree is cut away along the line to the dinosaur (sightCut), so
    // no marker is needed then either.
    if (sightCut.r.value > 0 || (!treeHides(dx, 5, dz) && !treeHides(dx, 9, dz))) {
      dinoArrow.style.display = "none";
      return;
    }
    // Kept clear of the HUD row at the top and the controls at the bottom.
    const sx = ((arrowProbe.x + 1) / 2) * w,
      sy = clearOfControls(
        sx,
        T.MathUtils.clamp(((1 - arrowProbe.y) / 2) * h - 46, 120, h - 80),
      );
    dinoArrow.style.display = "block";
    dinoArrow.style.transform = `translate(${sx - 13}px, ${sy - 13}px) rotate(${Math.PI}rad)`;
    arrowLabel.style.transform = `rotate(${-Math.PI}rad)`;
    arrowLabel.textContent = label;
    return;
  }
  const k = 0.86 / Math.max(Math.abs(arrowProbe.x), Math.abs(arrowProbe.y)),
    sx = ((arrowProbe.x * k + 1) / 2) * w,
    sy = clearOfControls(sx, ((1 - arrowProbe.y * k) / 2) * h),
    angle = Math.atan2(arrowProbe.x, arrowProbe.y);
  dinoArrow.style.display = "block";
  dinoArrow.style.transform = `translate(${sx - 13}px, ${sy - 13}px) rotate(${angle}rad)`;
  arrowLabel.style.transform = `rotate(${-angle}rad)`;
  arrowLabel.textContent = label;
}
const vetPoints = [
    new T.Vector3(),
    new T.Vector3(),
    new T.Vector3(),
    new T.Vector3(),
  ],
  dinoPoints = [];
let focusX = 0,
  focusZ = 0;
// G2 chase camera state: the focus velocity and the lead it gives, the rise
// at speed and through a collapse, the player's orbit and the landing dip.
let sleepView = null,
  chasing = false,
  viewDepth = 0,
  lastFocusX = NaN,
  lastFocusZ = NaN,
  focusVX = 0,
  focusVZ = 0,
  aheadX = 0,
  aheadZ = 0,
  speedRise = 0,
  collapseRise = 0,
  camRise = 1,
  orbitYaw = 0,
  orbitPitch = 0,
  // DC47 CAMERA: the manual look-up past the lowest orbit (0..1; lookK is
  // its eased value), live only in the gameplay chase.
  lookUp = 0,
  lookK = 0,
  lookLive = false,
  orbitAt = -Infinity,
  recentering = false,
  userTurn = 0,
  // DC15 CAMERA: wheel/pinch zoom (a multiplier on the chase distance), a
  // bounded ground pan of the look point, whether the scene takes camera
  // input this frame, the last input time, and the round key that resets it.
  camZoom = 1,
  camPanX = 0,
  camPanZ = 0,
  camInputOK = false,
  camTouchedAt = -Infinity,
  camKey = "",
  exploreDist = 0,
  youUntil = 0,
  framing = true,
  landKick = 0,
  landKickT = 0,
  // DC14 CAMERA: the yaw the chase is heading for (committed after a short
  // dwell, so a pick that flickers between frames never swings the view),
  // the spring's angular velocity, and the eased framing centre and fit.
  yawGoal = 0,
  yawPending = 0,
  yawPendingT = 0,
  yawVel = 0,
  fitVel = 0,
  vanGuard = 0,
  liftEase = 0,
  groundT = 0,
  cineQ = new T.Quaternion(),
  cineFrom = new T.Vector3(),
  openWide = 0, // DC34 INTEGRATE: London opening pull-back (1 eases to 0)
  openX = 0,
  openZ = 0,
  openT = 0,
  lmPull = 1, // DC31 CAMERA: eased London landmark pull-in and rise
  lmRise = 0,
  lmLastX = 0,
  lmPullGoal = 1,
  lmRiseGoal = 0,
  lmHold = 0,
  lmPullVel = 0,
  lmRiseVel = 0,
  lmLastZ = 0,
  chaseFresh0 = false,
  centreX = 0,
  centreZ = 0,
  centreY = 3,
  endA0 = null;
const panPivot = new T.Vector3(),
  exploreOff = new T.Vector3(),
  youProbe = new T.Vector3();
// PLAYER-18 SLEEP (PLAYER-24: belly down): the dinosaur sinks onto its
// belly; sleepSide (model x: -1 left, 1 right) is the side the camera
// keeps clear and the head turns a little toward; the orbit waits for the
// scene.
const SLEEP_HOLD = 6;
let sleepSide = 1,
  sleepLast = -1,
  // Lift that rests the lowest skin on the paving (sleepGround), so no
  // part sinks in whatever the pose.
  sleepLift = 0,
  sleepMesh = null;
const sleepVertex = new T.Vector3();
function sleepGround() {
  // The drawn skin, not the shadow proxy (that one poses at render time).
  if (!sleepMesh) dino.traverse((o) => o.isSkinnedMesh && !sleepMesh && o.name !== "dino-shadow-proxy" && (sleepMesh = o));
  const pos = sleepMesh?.geometry.attributes.position;
  if (!pos || pos.count < 100) return 0;
  let min = Infinity;
  for (let i = 0, step = Math.ceil(pos.count / 900); i < pos.count; i += step) {
    sleepMesh.getVertexPosition(i, sleepVertex).applyMatrix4(sleepMesh.matrixWorld);
    if (sleepVertex.y < min) min = sleepVertex.y;
  }
  return min;
}
// DC39 SLEEP: the eased tilt that frames the sleeping head (see render()).
const sleepSnout = new T.Vector3();
let sleepTilt = 0,
  sleepBand = [0, 0],
  sleepBandAt = -1;
const sleepFromPos = new T.Vector3(),
  sleepFromQ = new T.Quaternion(),
  endFrom = new T.Quaternion(),
  endTo = new T.Quaternion(),
  endLook = new T.Vector3();
// DC14 LIFE: street life, while street-life.js is in development, loads only
// if the file exists (an empty glob otherwise); render() calls its update.
let streetLife = null,
  // PLAYER-18 LOAD: the first frame shown waits for it (see present()).
  lifeSettled = true;
// LONDON29 WORLD: the hero builders of the other lanes, each
// build*(scene, mobile), loaded as they land on the tree; a missing one is
// skipped. RIVER's buildRiver returns update(dt, dino, eyeAngle).
let riverUpdate = null,
  londonPending = 0,
  swimTarget = 0,
  swimEase = 0,
  eyeAngle = 0,
  // DC34 INTEGRATE: the runaway wheel (see showCombatEffects).
  eyeElapsed = null;
const riverDino = { x: 10, z: 10, swimDepth: 0 };
if (LONDON) {
  const builders = import.meta.glob(["./london-palace.js", "./london-west.js", "./london-bank.js", "./london-river.js"]);
  for (const [path, load] of Object.entries(builders)) {
    londonPending++;
    load()
      .then((m) => {
        const build = m.buildPalace ?? m.buildWest ?? m.buildBank ?? m.buildRiver;
        if (typeof build !== "function") return;
        const made = build(scene, touchDevice);
        if (path.includes("river") && typeof made === "function") riverUpdate = made;
        else if (typeof made?.update === "function" && path.includes("river"))
          riverUpdate = (dt, d, a, e) => made.update(dt, d, a, e);
        // A builder may hand back its own collision outlines.
        for (const f of made?.footprints ?? []) {
          if (f?.p && Number.isFinite(f.minX)) city.fixed.push(f);
          else if (Array.isArray(f) && f.length >= 6) city.fixed.push(prepare(f, { h: 30 }));
        }
      })
      .catch((e) => console.warn("london builder", path, e))
      .finally(() => londonPending--);
  }
}
// DC32 TRAFFIC: London's buses and cabs across Westminster Bridge
// (london-traffic.js, visual only); the first frame waits for it.
let trafficUpdate = null;
for (const load of LONDON ? Object.values(import.meta.glob("./london-traffic.js")) : []) {
  londonPending++;
  load()
    .then((m) => {
      trafficUpdate = m.buildTraffic?.(scene, touchDevice) ?? null;
    })
    .catch((e) => console.warn("london traffic", e))
    .finally(() => londonPending--);
}
// DC34 INTEGRATE: the Eye's boarding station (london-station.js, built once)
// and the river boats (london-boats.js, update(dt, camera, dino)); an absent
// module is simply skipped.
let boatsUpdate = null;
for (const [path, load] of LONDON
  ? Object.entries(import.meta.glob(["./london-station.js", "./london-boats.js"]))
  : []) {
  londonPending++;
  load()
    .then((m) => {
      if (path.includes("station")) m.buildStation?.(scene, touchDevice);
      else {
        const made = m.buildBoats?.(scene, touchDevice);
        boatsUpdate = typeof made === "function" ? made : typeof made?.update === "function" ? made.update.bind(made) : null;
      }
    })
    .catch((e) => console.warn("london", path, e))
    .finally(() => londonPending--);
}
// DC33 LIFE: London's pedestrians (london-life.js, visual only); an absent
// module is simply skipped.
let londonLife = null;
for (const load of LONDON ? Object.values(import.meta.glob("./london-life.js")) : []) {
  londonPending++;
  load()
    .then((m) => {
      londonLife = m.buildLife?.(scene, touchDevice) ?? null;
    })
    .catch((e) => console.warn("london life", e))
    .finally(() => londonPending--);
}
// Paris DC35 CORE: the Paris hero lanes, each build*(scene, mobile) ->
// { footprints, update(dt, camera, dino) } (a bare function is the update);
// GARDENS also hands back height(x, z), the walkable terraces. Loaded as
// they land on the tree, so a missing or broken one is skipped; the first
// frame waits for all of them (londonPending).
const parisUpdates = [];
// Paris DC35 FRAME: landmarks seen past the street far plane. The street view
// stops at STREET_FAR (the city batch budget), but the tower stands ~270 m
// from the opening camera and ~430 m from the Chaillot terrace. Each frame a
// landmark too deep for the far plane is scaled about the eye (same angles on
// screen, so it looks unchanged) until its back fits inside it; only that
// one group is drawn far, nothing else of the city. Its haze is set from its
// true distance (a lighter curve than the street fog, which ends before the
// far plane), so it stays a hazy gold silhouette instead of a fog-blue cut.
const LANDMARK_HAZE = [120, 900],
  landmarks = [];
let landmarkSurvey = false;
function addLandmark(group) {
  if (!group?.isObject3D) return;
  group.updateMatrixWorld(true);
  // Bounds from the drawn structure only (not beacon beams or sparkle).
  const box = new T.Box3();
  group.traverse((o) => {
    if (o.isMesh && o.frustumCulled && !o.castShadow) box.expandByObject(o);
  });
  if (box.isEmpty()) box.setFromObject(group);
  const pts = [];
  for (let i = 0; i < 8; i++)
    pts.push(new T.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
  const L = { group, home: group.position.clone(), scale: group.scale.x, pts, s: 1, casters: [] };
  const saved = { near: 0, far: 0 };
  const before = (renderer, sc) => {
    if (landmarkSurvey || !sc.fog) return;
    saved.near = sc.fog.near;
    saved.far = sc.fog.far;
    sc.fog.near = LANDMARK_HAZE[0] * L.s;
    sc.fog.far = LANDMARK_HAZE[1] * L.s;
  };
  const after = (renderer, sc) => {
    if (landmarkSurvey || !sc.fog) return;
    sc.fog.near = saved.near;
    sc.fog.far = saved.far;
  };
  group.traverse((o) => {
    if (o.castShadow) L.casters.push(o);
    if (!o.isMesh && !o.isPoints) return;
    if (!o.material?.fog) return;
    const b0 = o.onBeforeRender,
      a0 = o.onAfterRender;
    o.onBeforeRender = function (...a) {
      before(...a);
      b0.apply(this, a);
    };
    o.onAfterRender = function (...a) {
      a0.apply(this, a);
      after(...a);
    };
  });
  landmarks.push(L);
}
const landmarkV = new T.Vector3();
function placeLandmarks(survey) {
  landmarkSurvey = survey;
  if (!landmarks.length) return;
  camera.updateMatrixWorld();
  const limit = camera.far * 0.985;
  for (const L of landmarks) {
    let depth = 0;
    for (const p of L.pts) {
      landmarkV.copy(p).applyMatrix4(camera.matrixWorldInverse);
      depth = Math.max(depth, -landmarkV.z);
    }
    const s = survey || depth <= limit ? 1 : limit / depth;
    L.s = s;
    // Scaled about the eye: P' = C + s (P - C).
    L.group.position.copy(L.home).sub(camera.position).multiplyScalar(s).add(camera.position);
    L.group.scale.setScalar(L.scale * s);
    L.group.updateMatrixWorld(true);
    // A pulled-in shadow would land in the wrong place; it only casts at home.
    for (const o of L.casters) o.castShadow = s > 0.999;
  }
}
for (const [path, load] of PARIS
  ? Object.entries(
      import.meta.glob(["./paris-tower.js", "./paris-gardens.js", "./paris-river.js", "./paris-life.js", "./paris-arch.js"]),
    )
  : []) {
  londonPending++;
  load()
    .then((m) => {
      const build = m.buildTower ?? m.buildGardens ?? m.buildRiver ?? m.buildLife ?? m.buildArch;
      if (typeof build !== "function") return;
      const made = build(scene, touchDevice);
      const update = typeof made === "function" ? made : typeof made?.update === "function" ? made.update.bind(made) : null;
      if (update) parisUpdates.push({ path, update, river: path.includes("river") });
      if (path.includes("tower")) addLandmark(made?.group ?? scene.getObjectByName("paris-tower"));
      for (const f of made?.footprints ?? []) addFootprint(f);
      if (path.includes("gardens")) {
        const height = typeof made?.height === "function" ? made.height : m.gardenHeight;
        if (typeof height === "function") parisTerrain = height;
      }
    })
    .catch((e) => console.warn("paris builder", path, e))
    .finally(() => londonPending--);
}
// DC43 CORE: Dubai's far groups (HEROES: returned as group / tower /
// landmarks, or named dubai-burj / dubai-skyline) draw past the far plane.
if (DUBAI) {
  for (const name of ["dubai-burj", "dubai-skyline", "dubai-opera"]) {
    const o = scene.getObjectByName(name);
    if (o) dubaiFar.add(o);
  }
  for (const o of dubaiFar) if (o.parent === scene) addLandmark(o);
}
for (const load of FOREIGN ? [] : Object.values(import.meta.glob("./street-life.js"))) {
  lifeSettled = false;
  load()
    .then((m) => {
      streetLife = m.createStreetLife?.(scene, city) ?? null;
      // R26 STALLS: the fair huts' and kiosks' stomp targets.
      for (const f of streetLife?.footprints ?? []) addFootprint(f);
    })
    .catch((e) => console.warn("street life", e))
    .finally(() => (lifeSettled = true));
}
const wallPoints = [new T.Vector3(), new T.Vector3()];
const extremity = [
    new T.Vector3(),
    new T.Vector3(),
    new T.Vector3(),
    new T.Vector3(),
    new T.Vector3(),
  ],
  snoutOffset = new T.Vector3(0, -0.4, 3.7),
  probe = new T.Vector3(),
  tailStep = new T.Vector3();
function dinosaurExtremities() {
  if (!dinoBones)
    dino.traverse((o) => {
      if (o.isSkinnedMesh) dinoBones = o.skeleton.bones;
    });
  if (!dinoBones) return 0;
  dino.updateMatrixWorld();
  const head = dinoBones[4],
    tip = dinoBones[11],
    before = dinoBones[10];
  extremity[0].copy(snoutOffset);
  head.localToWorld(extremity[0]);
  tip.getWorldPosition(extremity[1]);
  before.getWorldPosition(tailStep);
  // The tail's tapered point runs on past its last bone by about 0.7 of
  // the last segment.
  extremity[1].add(
    tailStep.subVectors(extremity[1], tailStep).multiplyScalar(0.7),
  );
  dino.userData.footPad?.(0, extremity[2]);
  dino.userData.footPad?.(1, extremity[3]);
  head.getWorldPosition(extremity[4]).y += 1.5;
  // The skull crown, from real skinned vertices, so the top of the head clears
  // the HUD through a jump arc.
  if (!crownIndices) {
    crownIndices = [];
    dino.traverse((o) => {
      if (!o.isSkinnedMesh || crownMesh || o.name === "dino-shadow-proxy")
        return;
      const pos = o.geometry.attributes.position;
      const found = [];
      for (let i = 0; i < pos.count; i++)
        if (pos.getZ(i) > 4.1 && pos.getY(i) > 6.3)
          found.push([pos.getY(i), i]);
      if (!found.length) return;
      crownMesh = o;
      // Spread the samples over the whole skull top, not only its highest
      // bind-pose ridge: a pitched head shows a different crown.
      found.sort((a, b) => a[1] - b[1]);
      const step = Math.max(1, Math.floor(found.length / crownPoints.length));
      for (let k = 0; k < crownPoints.length && k * step < found.length; k++)
        crownIndices.push(found[k * step][1]);
    });
  }
  crownCount = 0;
  if (crownMesh)
    for (const i of crownIndices) {
      crownMesh.getVertexPosition(i, crownPoints[crownCount]);
      crownMesh.localToWorld(crownPoints[crownCount++]);
    }
  return extremity.length;
}
// DC48 WORLD: the secret food cart. The food flies to the mouth: between the
// lips, a little behind the snout tip (snoutOffset) on the head bone.
const mouthOffset = new T.Vector3(0, -0.55, 2.6);
function foodMouth(out) {
  if (!dinoBones)
    dino.traverse((o) => {
      if (o.isSkinnedMesh) dinoBones = o.skeleton.bones;
    });
  if (!dinoBones?.[4]) {
    const yaw = dino.rotation.y;
    out.set(dino.position.x + Math.sin(yaw) * 10.5, dino.position.y + 6, dino.position.z + Math.cos(yaw) * 10.5);
    return true;
  }
  dino.updateMatrixWorld();
  dinoBones[4].localToWorld(out.copy(mouthOffset));
  return true;
}
let foodWorld = null;
try {
  foodWorld = createFoodWorld({
    scene,
    city: DUBAI ? "dubai" : LONDON ? "london" : PARIS ? "paris" : "yerevan",
    groundAt,
    mouthAt: foodMouth,
    reduced: reducedMotion,
  });
} catch (e) {
  console.warn("food world", e);
}
let crownIndices = null,
  crownMesh = null,
  crownCount = 0;
const crownPoints = Array.from({ length: 32 }, () => new T.Vector3());
// How much farther the chase camera must stand for every extremity to sit
// inside 82% of the frame, for a camera placed at the given room.
// The live HUD covers the top of a short landscape screen. Points above its
// bottom edge count as out of frame, so the head stays below it. Measured
// from the page at most twice a second.
let hudTop = 1,
  hudCheckedAt = -1,
  viewShift = 0;
// The HUD's box in normalised screen space: points inside its column must
// stay 10 px below its bottom edge.
const hudBox = { l: 2, r: 2, b: 1, px: 0 },
  // The touch sound button sits low in the middle: points in its column stay
  // 10 px above its top edge (t, normalised; -2 when it is not there).
  lowBox = { l: 2, r: 2, t: -2 };
function hudLimit(margin) {
  const now = performance.now();
  if (now - hudCheckedAt > 500) {
    hudCheckedAt = now;
    hudTop = 1;
    hudBox.l = hudBox.r = 2;
    hudBox.b = 1;
    lowBox.l = lowBox.r = 2;
    lowBox.t = -2;
    const hud = document.getElementById("hud"),
      box = renderer.domElement.getBoundingClientRect();
    if (hud && !hud.hidden && box.height > 0) {
      const r = hud.getBoundingClientRect();
      if (r.bottom > box.top && r.right > r.left) {
        hudBox.l = (2 * (r.left - box.left)) / box.width - 1;
        hudBox.r = (2 * (r.right - box.left)) / box.width - 1;
        hudBox.b = 1 - (2 * (r.bottom - box.top + 10)) / box.height;
        hudBox.px = 2 / box.height;
        // A HUD across a third of a short screen also moves the view centre.
        if (r.right - r.left > box.width * 0.3) hudTop = hudBox.b;
      }
    }
    const low = document.getElementById("sound");
    if (low && box.height > 0 && document.body.classList.contains("playing")) {
      const r = low.getBoundingClientRect();
      if (r.width > 0 && r.top > box.top + box.height * 0.6 && r.top < box.bottom) {
        lowBox.l = (2 * (r.left - box.left)) / box.width - 1;
        lowBox.r = (2 * (r.right - box.left)) / box.width - 1;
        lowBox.t = 1 - (2 * (r.top - box.top - 10)) / box.height;
      }
    }
  }
  return Math.min(margin, hudTop);
}
function fitDinosaur(mx, mz, room, lift, aimY, points, margin = 0.82) {
  const count = points.length;
  if (!count) return 1;
  hudLimit(margin);
  // In a jump the head rises fast and the fit sees last frame's pose, so it
  // keeps 16 px more room below the HUD.
  const under = Math.min(margin, hudBox.b - (jumpPending ? 16 * hudBox.px : 0)),
    underScale = margin / Math.max(0.2, under),
    overScale = margin / Math.max(0.2, -lowBox.t);
  let need = 1;
  for (let pass = 0; pass < 5; pass++) {
    const r = room * need;
    camera.position.set(mx + chaseOffX * r, 24 * r * camRise, mz + chaseOffZ * r);
    camera.lookAt(mx, aimY, mz);
    camera.updateMatrixWorld();
    let worst = 0;
    for (let i = 0; i < count; i++) {
      probe.copy(points[i]).project(camera);
      const inHud = probe.x > hudBox.l - 0.02 && probe.x < hudBox.r + 0.02,
        inLow = probe.x > lowBox.l - 0.02 && probe.x < lowBox.r + 0.02;
      worst = Math.max(
        worst,
        Math.abs(probe.x),
        inLow ? -probe.y * overScale : -probe.y,
        inHud ? probe.y * underScale : probe.y,
      );
    }
    if (worst <= margin) break;
    need *= 1 + (worst - margin) * 1.1;
  }
  return need;
}

// The preview frames the whole dinosaur, snout to tail and toes to roofs, from
// a front three-quarter view on the side away from the New Year tree, so the
// face reads against the buildings instead of the lights.
const dinoBounds = new T.Box3(),
  dinoCentre = new T.Vector3();
let dinoRadius = 0;
const previewEye = new T.Vector3(),
  previewAim = new T.Vector3();
// DC15 CAMERA: R, a double click or tap or the Reset camera button eases the
// orbit, zoom and pan home over about 0.25 s.
function stepRecenter(fdt) {
  if (recentering) {
    const k = 1 - Math.exp(-fdt / 0.25);
    // The player asked for a recenter: a held direction turns with it.
    userTurn -= orbitYaw * k;
    orbitYaw -= orbitYaw * k;
    orbitPitch -= orbitPitch * k;
    lookUp -= lookUp * k;
    camZoom += (1 - camZoom) * k;
    camPanX -= camPanX * k;
    camPanZ -= camPanZ * k;
    if (Math.abs(orbitYaw) + Math.abs(orbitPitch) + lookUp + Math.abs(camZoom - 1) + Math.abs(camPanX) + Math.abs(camPanZ) < 0.01) {
      userTurn -= orbitYaw;
      orbitYaw = orbitPitch = lookUp = camPanX = camPanZ = 0;
      camZoom = 1;
      recentering = false;
    }
  }
}
// DC15 CAMERA: the lobby's preview and District view take the same orbit,
// zoom and pan around their own look point.
function exploreAround(pivot, frameSeconds, panLimit, minDist, maxDist, lowest = 0.08) {
  lookLive = false;
  lookUp = lookK = 0;
  stepRecenter(T.MathUtils.clamp(frameSeconds ?? 0.016, 0, 0.05));
  const pl = Math.hypot(camPanX, camPanZ);
  if (pl > panLimit) {
    camPanX *= panLimit / pl;
    camPanZ *= panLimit / pl;
  }
  exploreOff.subVectors(camera.position, pivot);
  const flat = Math.hypot(exploreOff.x, exploreOff.z),
    d0 = Math.max(1, exploreOff.length());
  // Keep the zoom itself inside the bounds, so scrolling past one is not
  // stored up and the opposite scroll answers at once.
  camZoom = T.MathUtils.clamp(camZoom, Math.min(1, minDist / d0), Math.max(1, maxDist / d0));
  const dist = d0 * camZoom,
    a = Math.atan2(exploreOff.x, exploreOff.z) + orbitYaw,
    elev = T.MathUtils.clamp(Math.atan2(exploreOff.y, flat) + orbitPitch, lowest, 1.5);
  pivot.x += camPanX;
  pivot.z += camPanZ;
  camera.position.set(
    pivot.x + Math.sin(a) * Math.cos(elev) * dist,
    pivot.y + Math.sin(elev) * dist,
    pivot.z + Math.cos(a) * Math.cos(elev) * dist,
  );
  camera.lookAt(pivot);
  exploreDist = dist;
}
function previewPose(eye, aim, avoidTree = false) {
  if (!dinoRadius) {
    dinoBounds.setFromObject(dino);
    dinoRadius = dinoBounds.getSize(dinoCentre).length() * 0.5;
    dinoBounds.getCenter(dinoCentre).sub(dino.position);
    // PLAYER-18 LOAD: until public/models/dino.bin arrives the dinosaur has
    // no vertices, and a zero radius put the camera inside it. Frame a
    // dinosaur-sized space instead and measure again next frame.
    if (!(dinoRadius > 0)) {
      dinoRadius = 0;
      dinoCentre.set(0, 4, 0);
    }
  }
  const radius = dinoRadius || 9;
  const yaw = dino.rotation.y,
    tx = xmas.blocker.x - dino.position.x,
    tz = xmas.blocker.z - dino.position.z;
  // Pick the side that keeps the tree out of the view line.
  let best = -Infinity,
    dx = 0,
    dz = 0;
  const tl = Math.hypot(tx, tz),
    reach = avoidTree
      ? radius /
        Math.sin(
          Math.min(
            (camera.fov * Math.PI) / 360,
            Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect),
          ),
        )
      : 0;
  for (const turn of avoidTree
    ? [0.5, -0.5, 0.95, -0.95, 1.4, -1.4]
    : [0.95, -0.95]) {
    const cx = Math.sin(yaw + turn),
      cz = Math.cos(yaw + turn);
    let score;
    if (avoidTree) {
      // The head should read against buildings: maximise the angle between
      // the head and the tree as seen from this camera, toward the snout side.
      const hx = Math.sin(yaw) * 9 - cx * reach,
        hz = Math.cos(yaw) * 9 - cz * reach,
        bx = tx - cx * reach,
        bz = tz - cz * reach;
      score = -(
        (hx * bx + hz * bz) /
        (Math.hypot(hx, hz) * Math.hypot(bx, bz))
      );
      // Reject a view through the tree: its cone near head height is ~6 m wide.
      const ex = cx * reach,
        ez = cz * reach;
      for (const [px, pz] of [
        [0, 0],
        [Math.sin(yaw) * 9, Math.cos(yaw) * 9],
      ]) {
        const sx = px - ex,
          sz = pz - ez,
          t = Math.max(
            0,
            Math.min(
              1,
              ((tx - ex) * sx + (tz - ez) * sz) / (sx * sx + sz * sz),
            ),
          ),
          gap = Math.hypot(ex + sx * t - tx, ez + sz * t - tz);
        if (gap < 7) score -= 10;
      }
    } else {
      // Neither in front of the camera nor behind the dinosaur: side-on.
      score = -Math.abs(cx * tx + cz * tz) / tl;
    }
    if (score > best) {
      best = score;
      dx = cx;
      dz = cz;
    }
  }
  const half = (camera.fov * Math.PI) / 360,
    across = Math.atan(Math.tan(half) * camera.aspect),
    distance = radius / Math.sin(Math.min(half, across)),
    rise = 0.26;
  const cx = dino.position.x + dinoCentre.x,
    cy = dino.position.y + dinoCentre.y,
    cz = dino.position.z + dinoCentre.z;
  if (HERO_MAP) {
    towerShot(eye, aim, cx, cy, cz);
    return;
  }
  if (LONDON) {
    // LONDON29 WORLD: the opening picture is the postcard one: the dinosaur
    // in the foreground, Elizabeth Tower and the bridge behind it to the
    // south-east, seen from up Parliament Street, looking a little up so
    // the clock reads over the dinosaur's shoulder.
    const tx = 26 - cx,
      tz = 75 - cz,
      tl = Math.hypot(tx, tz) || 1,
      ux = tx / tl,
      uz = tz / tl,
      back = distance * 1.25,
      side = distance * 0.42;
    eye.set(cx - ux * back - uz * side, Math.max(2.2, cy + distance * 0.1), cz - uz * back + ux * side);
    aim.set(cx + ux * distance * 0.55 + uz * side * 0.35, cy + distance * 0.32, cz + uz * distance * 0.55 - ux * side * 0.35);
    return;
  }
  eye.set(
    cx + dx * distance * Math.cos(rise),
    Math.max(2.2, cy + distance * Math.sin(rise)),
    cz + dz * distance * Math.cos(rise),
  );
  aim.set(cx, cy, cz);
}
// DC14 PERF: distance detail for the dinosaur and the vehicles. Each mesh
// with many indices gets a simplified index list (meshoptimizer, per
// material group, built once in idle time). It shares the vertex data, so
// skinning, dents and materials are untouched. It is drawn only while its
// measured geometric error projects under 0.6 px on screen (back to full
// detail above 0.9 px), so the swap cannot be seen. Desktop vehicle views
// that frame a dinosaur 150-250 m away save most of its 158k indices.
const lods = [],
  lodSeen = new WeakSet(),
  lodQueue = [],
  lodSphere = new T.Sphere(),
  lodByGeometry = new WeakMap(),
  LOD_SKIP = /^(city|street|parked|lamps|christmas|xmas)/;
let lodTool = null,
  lodScanAt = 0;
import("three/examples/jsm/libs/meshopt_simplifier.module.js")
  .then(async ({ MeshoptSimplifier }) => {
    await MeshoptSimplifier.ready;
    lodTool = MeshoptSimplifier;
  })
  .catch((e) => console.warn("lod", e));
function lodCandidate(o) {
  // PLAYER-22 BUDGET: skinned meshes (the dinosaur) always keep their own
  // geometry; the per-draw swap on a SkinnedMesh was one suspect of the
  // round-6 black frame, and the dinosaur stays full detail near the player.
  if (!o.isMesh || o.isInstancedMesh || o.isBatchedMesh || o.isSkinnedMesh || lodSeen.has(o)) return false;
  const g = o.geometry,
    pos = g?.attributes?.position;
  if (!g?.index || g.index.count < 6000 || !pos || pos.itemSize !== 3) return false;
  if (g.morphAttributes?.position || LOD_SKIP.test(o.name ?? "") || o.name === "dino-shadow-proxy")
    return false;
  // A geometry drawn by range (the minibus glass) keeps its one index.
  if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;
  if (!g.boundingSphere) g.computeBoundingSphere();
  return g.boundingSphere.radius < 30;
}
function buildLod(o) {
  // Clones share one geometry (the vans): one entry serves them all.
  const shared = lodByGeometry.get(o.geometry);
  if (shared) {
    shared.meshes.push(o);
    return;
  }
  const g = o.geometry,
    pos = g.attributes.position,
    n = pos.count,
    xyz = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    xyz[i * 3] = pos.getX(i);
    xyz[i * 3 + 1] = pos.getY(i);
    xyz[i * 3 + 2] = pos.getZ(i);
  }
  const src = g.index.array,
    ranges = g.groups.length
      ? g.groups.map((r) => [r.start, Math.min(r.count, src.length - r.start), r.materialIndex])
      : [[0, src.length, 0]],
    parts = [],
    groups = [];
  let error = 0,
    total = 0;
  for (const [start, count, materialIndex] of ranges) {
    const slice = new Uint32Array(src.subarray(start, start + count)),
      want = Math.max(3, Math.floor((count * 0.3) / 3) * 3),
      [out, e] = count >= 900 ? lodTool.simplify(slice, xyz, 3, want, 0.01) : [slice, 0];
    error = Math.max(error, e);
    parts.push(out);
    groups.push({ start: total, count: out.length, materialIndex });
    total += out.length;
  }
  if (total > 0.8 * src.length) return;
  const far = new Uint32Array(total);
  let at = 0;
  for (const part of parts) {
    far.set(part, at);
    at += part.length;
  }
  const entry = {
    meshes: [o],
    geometry: g,
    far: lodGeometry(g, far, g.groups.length ? groups : []),
    // World-space error: relative error times the mesh's extent.
    error: error * lodTool.getScale(xyz, 3),
    isFar: false,
  };
  lods.push(entry);
  lodByGeometry.set(g, entry);
}
// The far geometry shares every attribute and differs only in its index.
// It is put on the meshes for the draw alone (lodSwap), so foot placement
// and dents, which read the geometry's index, always see the full mesh.
function lodGeometry(g, index, groups) {
  const f = new T.BufferGeometry();
  for (const [key, value] of Object.entries(g.attributes)) f.setAttribute(key, value);
  f.setIndex(new T.BufferAttribute(index, 1));
  for (const r of groups) f.addGroup(r.start, r.count, r.materialIndex);
  f.boundingSphere = g.boundingSphere.clone();
  if (g.boundingBox) f.boundingBox = g.boundingBox.clone();
  return f;
}
function setLod(l, far) {
  l.isFar = far;
}
function lodSwap(on) {
  if (!LOD_ON) return;
  for (const l of lods) {
    if (!l.isFar) continue;
    for (const m of l.meshes) m.geometry = on ? l.far : l.geometry;
  }
}
// DC14: the LOD was off after the District-view black-frame regression.
// PLAYER-22 BUDGET: back on for rigid meshes only (vehicles, rideable props,
// the sleigh), with neither round-6 suspect left: no skinned swap, no dispose.
const LOD_ON = true;
function updateLods(h) {
  if (!LOD_ON) return;
  const now = performance.now();
  if (lodTool && now - lodScanAt > 3000) {
    lodScanAt = now;
    scene.traverse((o) => {
      if (lodCandidate(o)) {
        lodSeen.add(o);
        lodQueue.push(o);
      }
    });
  }
  // One mesh a frame, so building never stalls a frame for long.
  if (lodTool && lodQueue.length) {
    const o = lodQueue.shift();
    try {
      buildLod(o);
    } catch (e) {
      console.warn("lod", o.name, e);
    }
  }
  const px = (h * renderer.getPixelRatio()) / 2 / Math.tan((camera.fov * Math.PI) / 360);
  for (let i = lods.length - 1; i >= 0; i--) {
    const l = lods[i];
    // A mesh that changed geometry (a rebuilt vehicle) leaves the entry.
    l.meshes = l.meshes.filter((m) => m.geometry === l.geometry);
    if (!l.meshes.length) {
      // PLAYER-22 BUDGET: never dispose the far geometry. It shares every
      // attribute with the full one, and disposing a geometry frees its
      // attributes' GPU buffers too (the other round-6 suspect), which would
      // leave a vehicle still drawing the full geometry with deleted data.
      // Only its small index list is left to the garbage collector.
      lods.splice(i, 1);
      lodByGeometry.delete(l.geometry);
      continue;
    }
    // Far only while every mesh drawing this geometry is far.
    let far = true;
    for (const m of l.meshes) {
      if (!m.parent) continue;
      lodSphere.copy(l.geometry.boundingSphere).applyMatrix4(m.matrixWorld);
      const d = Math.max(1, lodSphere.center.distanceTo(camera.position) - lodSphere.radius);
      if ((l.error / d) * px >= (l.isFar ? 0.9 : 0.6)) {
        far = false;
        break;
      }
    }
    if (far !== l.isFar) setLod(l, far);
  }
}
export function render(
  focus,
  time,
  acting,
  intro,
  started,
  sleepTime,
  propChoice, // obsolete (G5): the Underfoot choice is gone
  frameSeconds,
  rollers = null,
  roll = undefined,
  paused = false,
  endSeconds = null,
  foodUntil = 0, // DC48: state.foodUntil (simulation s; 0 = not eaten)
  foodClock = 0, // DC48: state.clock (simulation s)
) {
  paceQuality(frameSeconds);
  // PLAYER-20 FALL: tree falls pause with the game; felling only in live play.
  crowns.gate?.(!paused, started && intro == null && sleepTime == null && endSeconds == null && !paused);
  // DC14: eased camera state never keeps a non-finite value: one bad frame
  // (a degenerate projection) would otherwise latch a black view for good.
  if (
    !Number.isFinite(viewShift + vanGuard + chaseYaw + yawVel + yawGoal + chaseFit + fitVel +
      centreX + centreZ + centreY + liftEase + aheadX + aheadZ + focusVX + focusVZ +
      speedRise + collapseRise + orbitYaw + orbitPitch + lookUp + lookK) ||
    !Number.isFinite(camera.position.x + camera.position.y + camera.position.z)
  ) {
    console.warn("camera state reset", { viewShift, vanGuard, chaseYaw, chaseFit, centreX });
    viewShift = vanGuard = yawVel = fitVel = centreX = centreZ = liftEase = lmRise = lmRiseGoal = lmHold = lmPullVel = lmRiseVel = 0;
    lmPull = lmPullGoal = 1;
    aheadX = aheadZ = focusVX = focusVZ = speedRise = collapseRise = orbitYaw = orbitPitch = lookUp = lookK = 0;
    chaseYaw = yawGoal = yawPending = 0;
    chaseFit = 1;
    centreY = 3;
    lastFocusX = NaN;
    chaseFresh = true;
    camera.position.set(0, 60, 60);
    camera.quaternion.identity();
  }
  if (typeof streetLife === "function") {
    try {
      streetLife(frameSeconds ?? 0, paused);
    } catch (e) {
      console.warn("street life", e);
      streetLife = null;
    }
  }
  const host = renderer.domElement.parentElement,
    w = host.clientWidth,
    h = host.clientHeight;
  if (
    renderer.domElement.width !== Math.floor(w * renderer.getPixelRatio()) ||
    renderer.domElement.height !== Math.floor(h * renderer.getPixelRatio())
  )
    renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = focus ? 51 : 48;
  dubaiOpenK = 0;
  lookTilt = 0;
  // In play, centre the view on the part of the screen the HUD leaves free.
  // The shift eases, so a HUD change never cuts the view.
  // DC14: the end orbit centres the dinosaur on the whole window.
  const orbiting =
      typeof endSeconds === "number" &&
      endSeconds > (sleepTime != null ? (reducedMotion.matches ? 3.2 : SLEEP_HOLD) : 2.4),
    free = focus && intro === null && !orbiting ? hudLimit(1) : 1,
    // A vet crew's van held low in the frame takes most of the shift back.
    want = free < 0.9 ? -((1 - free) / 2) * (h / 2) * (1 - 0.7 * vanGuard) : 0;
  viewShift =
    intro !== null
      ? want
      : viewShift +
        (want - viewShift) * Math.min(1, (frameSeconds ?? 0.016) * 3);
  if (Math.abs(viewShift) > 0.5) camera.setViewOffset(w, h, 0, viewShift, w, h);
  else camera.clearViewOffset();
  camera.updateProjectionMatrix();
  const x = focus ? focus.x : 4,
    z = focus ? focus.z : 4;
  focusX = x;
  focusZ = z;
  if (!focus) {
    dinoArrow.style.display = "none";
    chaseDistance = 0;
  }
  const spread = Math.max(1, 0.93 / camera.aspect);
  chasing = !!focus && intro === null && sleepTime == null;
  // DC15 CAMERA: the scene takes camera input in live play (not in the
  // opening, a pause, the kneel or the end) and in the lobby's preview and
  // District view. A new round, the lobby or a view change forgets the
  // player's orbit, zoom and pan.
  camInputOK = intro === null && !paused && endSeconds == null && sleepTime == null;
  // DC47 CAMERA: only the gameplay chase below turns this back on.
  lookLive = false;
  {
    const key = `${!!focus}|${!!started}|${!focus && survey}`;
    if (key !== camKey) {
      if (focus && !camKey.startsWith("true")) youUntil = performance.now() / 1000 + 3;
      camKey = key;
      orbitYaw = orbitPitch = camPanX = camPanZ = userTurn = lookUp = lookK = 0;
      camZoom = 1;
      recentering = false;
      camTouchedAt = -Infinity;
    }
  }
  if (intro !== null) youUntil = performance.now() / 1000 + 3;
  {
    const want = !camInputOK ? "" : orbitPointer !== null ? (orbitMode === "pan" ? "move" : "grabbing") : "grab";
    if (canvas.style.cursor !== want) canvas.style.cursor = want;
  }
  // A new round or the lobby forgets the last round's cracks.
  if (damaged && (!started || intro !== null)) {
    for (const b of buildings) b.__damage = 0;
    damaged = false;
  }
  const opening = intro !== null;
  if (DUBAI) cueDubaiIntro(intro);
  const surveyView = !opening && !focus && survey;
  city.distant(surveyView);
  hideClutter(surveyView);
  farDinosaur(surveyView);
  // The circle's edge barrier shows near the local player (city.js).
  if (focus) city.edgeFocus?.(x, z);
  // The feet are set on the vehicles below, once the body's height is known.
  // The minibus pair under the opening, then every roller pair (G5).
  const sleeping = sleepTime != null;
  if (!sleeping) {
    sleepView = null;
    sleepLast = -1;
    sleepLift = 0;
  }
  const underfoot = NO_PAIR;
  const live = placeRollers(
    Array.isArray(rollers) && rollers.length ? rollers : ROLLER_SPOTS,
    roll !== undefined ? roll : (focus?.roll ?? null),
    sleeping,
    opening,
    started,
    paused ? 0 : frameSeconds,
  );
  // Reduced motion shows the dinosaur already asleep on its side.
  const sceneT = sleeping ? (reducedMotion.matches ? 9 : sleepTime) : null;
  dino.userData.rest(0);
  dino.userData.sleepScene?.(sceneT, sleepSide);
  const sleepPose = dino.userData.scene,
    weight = sleeping ? (sleepPose?.fold ?? 1) : 0,
    lie = sleeping && sleepPose ? Math.min(1, sleepPose.lie) : 0;
  if (sleeping) {
    // G6 sleep result: a low front three-quarter view of the kneel, its
    // side picked once, where neither the New Year tree nor a standing
    // building stands between the eye and the head or body, nor the tree's
    // lights behind the face.
    if (sleepView === null) {
      // DC14: the kneel view is reached from the last chase pose in 1.2 s.
      sleepFromPos.copy(camera.position);
      sleepFromQ.copy(camera.quaternion);
      const yaw = dino.rotation.y,
        // PLAYER-18: far enough back that the last call, head high, stays
        // in frame, and the fall stays in the clear middle of the result.
        d = 26 * spread,
        hy = 6,
        head = [x + Math.sin(yaw) * HEAD_AHEAD, z + Math.cos(yaw) * HEAD_AHEAD];
      let best = -Infinity;
      for (const turn of [0.75, -0.75, 1.1, -1.1, 0.4, -0.4, 1.5, -1.5, 2.2, -2.2]) {
        const a = yaw + turn,
          ex = x + Math.sin(a) * d,
          ez = z + Math.cos(a) * d,
          ey = 9.5 * spread;
        let score = Math.cos(turn) * 2;
        camera.position.set(ex, ey, ez);
        if (treeHides(head[0], hy, head[1]) || treeHides(x, 3, z)) score -= 6;
        if (treeBehind(ex, ey, ez, head[0], hy, head[1])) score -= 2;
        for (const b of city.all)
          if (
            !b.destroyed &&
            (contains(b, ex, ez) ||
              blocksSight(b, ex, ey, ez, x, 3, z) ||
              blocksSight(b, ex, ey, ez, head[0], hy, head[1]))
          ) {
            score -= 4;
            break;
          }
        if (score > best) {
          best = score;
          sleepView = [Math.sin(a) * d, ey, Math.cos(a) * d];
        }
      }
      // It falls away from the camera, so the face, belly and legs show,
      // unless a building stands where it would land.
      const rx = Math.cos(yaw),
        rz = -Math.sin(yaw),
        away = sleepView[0] * rx + sleepView[2] * rz > 0 ? -1 : 1,
        blocked = (sd) =>
          Math.hypot(x + rx * sd * 4.5 - TREE.x, z + rz * sd * 4.5 - TREE.z) < TREE.r + 2 ||
          city.all.some((b) => !b.destroyed && (contains(b, x + rx * sd * 4.5, z + rz * sd * 4.5) || contains(b, x + rx * sd * 4.5 + Math.sin(yaw) * 5, z + rz * sd * 4.5 + Math.cos(yaw) * 5)));
      sleepSide = blocked(away) && !blocked(-away) ? -away : away;
      dino.userData.sleepScene?.(sceneT, sleepSide);
      // No view clear of the tree: the tree steps out of the shot instead.
      camera.position.set(x + sleepView[0], sleepView[1], z + sleepView[2]);
      const lx = x + Math.cos(yaw) * sleepSide * 2.5,
        lz = z - Math.sin(yaw) * sleepSide * 2.5;
      xmasHidden =
        treeHides(head[0], hy, head[1]) ||
        treeHides(x, 3, z) ||
        treeHides(lx, 1.5, lz) ||
        treeHides(x - Math.sin(yaw) * 6, 1.5, z - Math.cos(yaw) * 6) ||
        Math.hypot(x - TREE.x, z - TREE.z) < TREE.r + 9;
    }
    camera.position.set(x + sleepView[0], sleepView[1], z + sleepView[2]);
    // The aim follows the body down onto its belly.
    {
      const yaw = dino.rotation.y,
        across = sleepSide * 0.4 * lie;
      camera.lookAt(
        x + Math.sin(yaw) * 2.5 + Math.cos(yaw) * across,
        4.4 - 3 * lie + 2.2 * (sleepPose?.call ?? 0),
        z + Math.cos(yaw) * 2.5 - Math.sin(yaw) * across,
      );
    }
    const u = !(sleepFromPos.lengthSq() > 0) ? 1 : Math.min(1, sleepTime / (reducedMotion.matches ? 1.8 : 1.2)),
      k = u * u * (3 - 2 * u);
    if (k < 1) {
      camera.position.lerpVectors(sleepFromPos, camera.position, k);
      // The target is copied first: slerpQuaternions copies its first
      // argument into the output before reading the second.
      endTo.copy(camera.quaternion);
      camera.quaternion.slerpQuaternions(sleepFromQ, endTo, k);
    }
  } else if (opening && DUBAI) {
    // DC49 INTRO: Dubai's own opening shot (dubaiIntroShot); the chase state
    // is cleared as in the shared opening below.
    chaseFresh = true;
    lastFocusX = NaN;
    focusVX = focusVZ = aheadX = aheadZ = speedRise = collapseRise = 0;
    orbitYaw = orbitPitch = yawVel = yawPendingT = lookUp = lookK = 0;
    lookLive = false;
    camZoom = 1;
    camPanX = camPanZ = 0;
    dubaiIntroShot(intro);
  } else if (opening) {
    chaseFresh = true;
    lastFocusX = NaN;
    focusVX = focusVZ = aheadX = aheadZ = speedRise = collapseRise = 0;
    orbitYaw = orbitPitch = yawVel = yawPendingT = lookUp = lookK = 0;
    lookLive = false;
    camZoom = 1;
    camPanX = camPanZ = 0;
    const pull = reducedMotion.matches
      ? 1
      : T.MathUtils.smoothstep(intro, 0.5, 0.95);
    camera.position.set(
      10 + (-8 + 21 * pull) * spread,
      3.2 + 9 * pull,
      10 + (15 + 10 * pull) * spread,
    );
    const face = T.MathUtils.smoothstep(intro, 0.49, 0.7);
    // A narrow portrait screen centres on the head, or the jaw leaves frame.
    const headOffset = (camera.aspect < 0.8 ? 8 : 5.5) * face;
    openingAim.set(
      10 + Math.sin(dino.rotation.y) * headOffset,
      2 + 5.7 * face,
      10 + Math.cos(dino.rotation.y) * headOffset,
    );
    // For the roar the camera swings round the dinosaur, a little or more,
    // until neither the head nor the open jaws have the tree's lights behind
    // them. The turn is chosen once per opening, so the view never hunts.
    if (face > 0 && !reducedMotion.matches) {
      if (roarYaw === null) {
        const hs = Math.sin(dino.rotation.y),
          hc = Math.cos(dino.rotation.y),
          hy = 9.3 + Math.max(0, dino.position.y);
        roarYaw = 0;
        for (const a of [0, -0.3, 0.3, -0.55, 0.55, -0.8, 0.8, -1.05, 1.05]) {
          const c = Math.cos(a),
            sn = Math.sin(a),
            ox = camera.position.x - 10,
            oz = camera.position.z - 10,
            ex = 10 + ox * c + oz * sn,
            ez = 10 - ox * sn + oz * c;
          // Head, snout and a margin either side of the open jaws.
          const clear = [
            [HEAD_AHEAD, 0, 0],
            [SNOUT_AHEAD, -0.8, 0],
            [SNOUT_AHEAD - 1, -0.8, 3],
            [SNOUT_AHEAD - 1, -0.8, -3],
            [HEAD_AHEAD, 1.5, 3],
            [HEAD_AHEAD, 1.5, -3],
          ].every(
            ([f, dy, l]) =>
              !treeBehind(
                ex,
                camera.position.y,
                ez,
                10 + hs * f + hc * l,
                hy + dy,
                10 + hc * f - hs * l,
              ),
          );
          if (clear) {
            roarYaw = a;
            break;
          }
        }
      }
      const a = roarYaw * face,
        c = Math.cos(a),
        sn = Math.sin(a),
        ox = camera.position.x - 10,
        oz = camera.position.z - 10;
      camera.position.x = 10 + ox * c + oz * sn;
      camera.position.z = 10 - ox * sn + oz * c;
    } else if (intro < 0.45) roarYaw = null;
    // Around both landings (0.27, 0.49) the camera swings round to a low
    // three-quarter view from the side, so the buckled roofs read in
    // silhouette with both feet on them; it is back in front for the roar.
    // Reduced motion keeps its one still view.
    const side = reducedMotion.matches
      ? 0
      : T.MathUtils.smoothstep(intro, 0.1, 0.24) -
        T.MathUtils.smoothstep(intro, 0.56, 0.72);
    if (side > 0) {
      const yaw = dino.rotation.y + 1.6,
        d = 6 + 4.5 * spread,
        mx = dino.position.x,
        mz = dino.position.z;
      openingEye.set(
        mx + Math.sin(yaw) * d,
        3.4 + 0.9 * spread,
        mz + Math.cos(yaw) * d,
      );
      camera.position.lerp(openingEye, side);
      openingAim.lerp(openingEye.set(mx, 1.7, mz), side);
    }
    // The last beat settles on the whole body, snout to tail, from the side
    // away from the New Year tree, so the face never reads against its lights.
    const settle = reducedMotion.matches
      ? 0
      : T.MathUtils.smoothstep(intro, 0.74, 0.92);
    if (settle > 0) {
      previewPose(previewEye, previewAim, true);
      camera.position.lerp(previewEye, settle);
      openingAim.lerp(previewAim, settle);
    }
    camera.lookAt(openingAim);
  } else if (focus) {
    // The dinosaur frames its whole body, snout to tail tip. A vet crew frames
    // its own van with the dinosaur's head and torso while a dart can reach
    // (22 m); past 36 m, with target framing on (G2), the camera turns behind
    // the van so the dinosaur stays in the shot beyond it, and lowers its
    // pitch for a far one; with framing off an edge arrow points to it.
    const lift = Math.max(0, dino.position.y),
      have = dinosaurExtremities(),
      dx = dino.position.x,
      dz = dino.position.z,
      gap = Math.hypot(dx - x, dz - z),
      vet = gap > 3,
      share = vet ? 1 - T.MathUtils.smoothstep(gap, 24, 36) : 1,
      fdt = T.MathUtils.clamp(frameSeconds ?? 0.016, 0, 0.05),
      framed = vet && framing,
      far = framed ? T.MathUtils.smoothstep(gap, 30, 95) : 0;
    let mx, mz, aimY, points;
    if (vet) {
      // Torso: the root lifted to the hips; the head from the snout anchor.
      vetPoints[0].set(x, 1.5, z);
      vetPoints[1].set(dx, 5.5 + lift, dz);
      vetPoints[2].copy(have ? extremity[0] : vetPoints[1]);
      vetPoints[3].set(dx, 0, dz);
      const cx = (dx + (have ? extremity[0].x : dx)) / 2,
        cz = (dz + (have ? extremity[0].z : dz)) / 2,
        pull = framed ? Math.max(share, 0.55 * T.MathUtils.smoothstep(gap, 24, 40)) : share;
      mx = x + (cx - x) * 0.5 * pull;
      mz = z + (cz - z) * 0.5 * pull;
      aimY = 2 + 2 * Math.max(share, far);
      points = share > 0.05 || framed ? vetPoints : [vetPoints[0]];
      // Framing: the turn that puts the camera behind the van, away from the
      // dinosaur. It is updated only while the two are apart, so a dinosaur
      // circling close by never spins the view.
      // DC31 CAMERA: in London the turn is the one in which W (camera-
      // relative steering, game.js) drives straight at the dinosaur, so a
      // responder's first key press heads for it; the dinosaur stays in the
      // fitted frame. The first chase frame takes it at any gap.
      if (framed && (gap > 18 || (FOREIGN && chaseFresh))) {
        let want = FOREIGN
          ? Math.atan2(dx - x, z - dz)
          : Math.atan2(z - dz, x - dx) - Math.atan2(23, 18);
        want += Math.round((chaseYaw - want) / (2 * Math.PI)) * 2 * Math.PI;
        chooseBase = want;
      } else if (!framed) chooseBase = 0;
    } else {
      chooseBase = 0;
      mx = have ? (extremity[0].x + extremity[1].x) / 2 : dx;
      mz = have ? (extremity[0].z + extremity[1].z) / 2 : dz;
      aimY = 3 + lift * 0.6;
      dinoPoints.length = 0;
      if (have) dinoPoints.push(...extremity);
      for (let k = 0; k < crownCount; k++) dinoPoints.push(crownPoints[k]);
      // Keep the near face of a falling building in frame, so the hit and
      // the fall read together with the whole body.
      let walls = 0;
      for (const b of city.all) {
        if (!b.falling || walls >= wallPoints.length) continue;
        const c = closest(b, dx, dz);
        if (c.distance > 20) continue;
        const w = wallPoints[walls++].set(c.x, 7, c.z);
        dinoPoints.push(w);
        mx += (w.x - mx) * 0.2;
        mz += (w.z - mz) * 0.2;
      }
      points = dinoPoints;
    }
    // G2 forward visibility: the view leads the player along its travel, up
    // to 9 m, through a 0.7 s lag, so a reversal swings the lead smoothly
    // back through the middle instead of cutting. At speed the camera rises
    // and pulls back a little, looking further down the street.
    if (Number.isFinite(lastFocusX) && fdt > 0) {
      const jx = x - lastFocusX,
        jz = z - lastFocusZ;
      if (Math.hypot(jx, jz) < 6) {
        const k = 1 - Math.exp(-fdt / 0.25);
        focusVX += (jx / fdt - focusVX) * k;
        focusVZ += (jz / fdt - focusVZ) * k;
      }
    }
    lastFocusX = x;
    lastFocusZ = z;
    const speed = Math.hypot(focusVX, focusVZ),
      lead = Math.min(vet ? 7 : 9, speed * 0.55),
      ease = chaseFresh ? 1 : 1 - Math.exp(-fdt / 0.7);
    aheadX += ((speed > 0.5 ? (focusVX / speed) * lead : 0) - aheadX) * ease;
    aheadZ += ((speed > 0.5 ? (focusVZ / speed) * lead : 0) - aheadZ) * ease;
    mx += aheadX;
    mz += aheadZ;
    // DC14: the framing centre (offset from the focus) and the look height
    // ease over 0.3 s, so a wall point joining the frame, a vet's framing
    // pull or a jump's lift never steps the view.
    {
      const k = chaseFresh ? 1 : 1 - Math.exp(-fdt / (reducedMotion.matches ? 0.5 : 0.3));
      if (chaseFresh) {
        centreX = centreZ = 0;
        centreY = aimY;
      }
      // A vet crew's own van always stays in the frame: the centre leans
      // toward a far dinosaur by at most 9 m (scaled with the screen), and
      // the edge arrow or the turn behind the van shows the rest.
      let tx = mx - x,
        tz = mz - z;
      if (vet) {
        const lean = Math.hypot(tx, tz),
          // Short screens (the HUD takes the top third) lean less, and
          // vanGuard takes the lean back while the van sits low in the
          // frame, so the player's own vehicle stays clear of near roofs
          // and the touch controls.
          most = (h < 520 ? 4 : 9 * Math.min(spread, 1.6)) * (1 - vanGuard);
        if (lean > most) {
          tx *= most / lean;
          tz *= most / lean;
        }
      }
      centreX += (tx - centreX) * k;
      centreZ += (tz - centreZ) * k;
      centreY += (aimY - centreY) * k;
      mx = x + centreX;
      mz = z + centreZ;
      aimY = centreY;
    }
    speedRise +=
      (T.MathUtils.smoothstep(speed, 4, 16) - speedRise) *
      (chaseFresh ? 1 : 1 - Math.exp(-fdt / 0.8));
    // G6: a building coming down near the dinosaur lifts the view a little,
    // so the player reads above the dust and debris.
    let falling = 0;
    for (const b of city.all)
      if (b.falling && closest(b, dx, dz).distance < 25) falling = 1;
    collapseRise += (falling - collapseRise) * (1 - Math.exp(-fdt / 0.6));
    // Orbit, zoom and pan (DC15): the view no longer drifts home by itself;
    // only R, a double click or tap, the Reset camera button or a new round
    // recenter it.
    const now = performance.now() / 1000;
    stepRecenter(fdt);
    // DC47 CAMERA: the look-up eases (0.12 s), so a drag never jumps.
    lookLive = true;
    lookK = chaseFresh ? lookUp : lookK + (lookUp - lookK) * (1 - Math.exp(-fdt / 0.12));
    if (lookK < 1e-4 && lookUp === 0) lookK = 0;
    // DC14: the speed pull-back fades out as the fit widens (none from a fit
    // of 2.2), so the two never stack into a 90 m portrait view.
    const speedGain = speedRise * T.MathUtils.clamp((2.2 - chaseFit) / 1.2, 0, 1);
    camRise = T.MathUtils.clamp(
      (1 + 0.22 * speedGain + 0.12 * collapseRise + orbitPitch) * (1 - 0.12 * far),
      0.5,
      1.6,
    );
    // DC14: the room follows the jump height as an envelope (up in 0.35 s,
    // down in 1.2 s), not frame by frame.
    liftEase = chaseFresh
      ? lift
      : liftEase + (lift - liftEase) * (1 - Math.exp(-fdt / (lift > liftEase ? 0.35 : 1.2)));
    const room =
      (camera.aspect < 0.8 ? spread * 0.72 : spread * 0.85) *
      (1 + liftEase * 0.05) *
      (1 + 0.12 * speedGain);
    // A building falling between the camera and the dinosaur would hide the
    // hit; swing the view sideways until the wall and the dinosaur both show.
    // The first chase frame after the opening takes its turn at once (it is a
    // cut anyway); later turns ease.
    // DC14 CAMERA: the pick is unwrapped next to the current yaw, committed
    // only once it has held for a dwell (0.12 s with a target to clear, 0.35 s
    // otherwise), then followed by a critically damped spring whose speed is
    // capped in rad/s, so stomps, reversals, occlusion and collapses turn the
    // view smoothly at any frame rate. The first chase frame cuts.
    let pick = chooseYaw(mx, mz, room * chaseFit, dx, dz, lift);
    pick += Math.round((chaseYaw - pick) / (2 * Math.PI)) * 2 * Math.PI;
    const urgent = !calmPick;
    chaseFresh0 = chaseFresh;
    if (chaseFresh) {
      yawGoal = pick;
      yawPendingT = 0;
    } else if (
      calmPick &&
      (now - camTouchedAt < 2.5 || orbitYaw !== 0 || orbitPitch !== 0 || camZoom !== 1 || camPanX !== 0 || camPanZ !== 0)
    ) {
      // DC15: while the player is exploring (a recent input, or a view away
      // from home), calm automatic turns wait; turns that clear the sight
      // line to the player or a target still run.
      yawPendingT = 0;
    } else if (Math.abs(pick - yawGoal) > 0.06) {
      if (Math.abs(pick - yawPending) < 0.06) yawPendingT += fdt;
      else {
        yawPending = pick;
        yawPendingT = 0;
      }
      if (yawPendingT >= (urgent ? 0.12 : 0.35)) {
        yawGoal = yawPending;
        yawPendingT = 0;
      }
    } else yawPendingT = 0;
    if (chaseFresh) {
      chaseYaw = yawGoal;
      yawVel = 0;
    } else if (reducedMotion.matches && calmPick && !framed) {
      // Reduced motion: calm drifts are not taken at all.
      yawVel = 0;
    } else {
      // Reduced motion still turns for clear sight or target framing, but
      // slowly and never as a snap.
      const rm = reducedMotion.matches,
        tau = rm ? 1.1 : calmPick ? 0.9 : jumpPending ? 0.32 : 0.45,
        // The cap is also an arc speed: the eye never sweeps faster than
        // 60 m/s (35 m/s reduced), so a wide portrait view turns slower.
        arc = (rm ? 35 : 60) / Math.max(1, 29.2 * room * chaseFit),
        maxRate = Math.min(arc, rm ? 0.5 : calmPick && !framed ? 0.5 : jumpPending ? 1.7 : 1.2),
        w = 2 / tau,
        diff = yawGoal - chaseYaw;
      yawVel += (w * w * diff - 2 * w * yawVel) * fdt;
      yawVel = T.MathUtils.clamp(yawVel, -maxRate, maxRate);
      // Never overshoot the goal.
      const step = yawVel * fdt;
      if (Math.abs(step) >= Math.abs(diff)) {
        chaseYaw = yawGoal;
        yawVel = 0;
      } else chaseYaw += step;
    }
    chaseFresh = false;
    const yaw = chaseYaw + orbitYaw;
    chaseOffX = 18 * Math.cos(yaw) - 23 * Math.sin(yaw);
    chaseOffZ = 18 * Math.sin(yaw) + 23 * Math.cos(yaw);
    // Pull back until every point projects inside the frame, up to a cap.
    // The margin grows at once and relaxes slowly, so the view does not pump.
    const fitCap = vet ? (framed ? 1.6 : 2.4) : 2.2,
      fitMargin = vet ? 0.62 + 0.2 * far : 0.82,
      fit = Math.min(fitCap, Math.max(1, fitDinosaur(mx, mz, room, lift, aimY, points, fitMargin)));
    // DC14: the fit follows a damped spring, capped in fit units a second
    // (widening 0.55/s, closing 0.25/s), with a 4% dead band. It never
    // closes in while a jump is pending, in the air, or within 0.6 s of a
    // landing, so repeated hops cannot ratchet or pump the zoom. The first
    // chase frame (a cut) takes the fit at once.
    groundT = lift < 0.25 && !jumpPending ? groundT + fdt : 0;
    let fitGoal = fit;
    if (fitGoal < chaseFit && groundT < 0.6) fitGoal = chaseFit;
    if (Math.abs(fitGoal - chaseFit) < 0.04 * chaseFit) fitGoal = chaseFit;
    if (chaseFresh0) {
      chaseFit = fit;
      fitVel = 0;
    } else {
      const grow = fitGoal > chaseFit,
        w = 2 / (grow ? 0.45 : 1.4),
        cap = (grow ? 0.55 : 0.25) * (reducedMotion.matches ? 0.6 : 1);
      fitVel += (w * w * (fitGoal - chaseFit) - 2 * w * fitVel) * fdt;
      fitVel = T.MathUtils.clamp(fitVel, -cap, cap);
      const step = fitVel * fdt;
      if (Math.abs(step) >= Math.abs(fitGoal - chaseFit)) {
        chaseFit = fitGoal;
        fitVel = 0;
      } else chaseFit += step;
    }
    // DC15: the player's zoom scales the distance; the pan slides the look
    // point, bounded so the player stays inside the frame.
    // DC15 extremes: zooming out stops where the eye would pass 100 m
    // (never below the automatic framing), so the player stays inside the
    // street haze; zooming in stops before the eye enters the dinosaur's
    // body or head (pushed back along the arm below).
    // DC37 CAMERA: the dinosaur's chase (every map, on foot, riding or
    // swimming) stands 28% further back, for room to see where to go.
    // Responders keep their framing.
    const dinoBack = vet ? 1 : 1.28,
      base = room * chaseFit,
      zMax = Math.max(1, 100 / (Math.hypot(18, 24 * camRise, 23) * base * dinoBack));
    if (camZoom > zMax) camZoom = zMax;
    // A chase view closes in to 0.7 of the framing at most.
    if (camZoom < 0.7) camZoom = 0.7;
    // DC34 INTEGRATE: the London dinosaur's opening stands a little further
    // back (the whole Christmas tree and the buses in frame), then eases in to
    // the close chase over 1.4 s once the dinosaur moves, the player touches
    // the view, or 2.5 s pass.
    if (chaseFresh0) {
      openWide = (LONDON || HERO_MAP) && !vet ? 1 : 0;
      openX = dx;
      openZ = dz;
      openT = 0;
    } else if (openWide > 0) {
      openT += fdt;
      // Once the ease starts it runs to the end.
      if (openWide < 1 || openT > (HERO_MAP ? 6 : 2.5) || Math.hypot(dx - openX, dz - openZ) > 2 || now - camTouchedAt < 0.2)
        openWide = Math.max(0, openWide - fdt / (reducedMotion.matches ? 2 : 1.4));
    }
    const openK = openWide * openWide * (3 - 2 * openWide);
    // DC34 INTEGRATE: the Eye breaking free. The dinosaur's own player (never
    // a responder, never under reduced motion), within 90 m of the hub,
    // watches it from over the Thames (eye 51, 49, -6 toward 153, 32, -65):
    // blended in over the first second, held to 3.5 s, back to the chase by
    // 4.7 s. Nothing is locked: the chase yaw, and so the steering, runs on
    // underneath and the view returns to it.
    let cine = 0;
    if (LONDON && !vet && !reducedMotion.matches && eyeElapsed != null && eyeElapsed < 4.7 && Math.hypot(dx - LM_EYE.x, dz - LM_EYE.z) < 90) {
      const t = eyeElapsed,
        a = Math.min(1, t / 1),
        b = Math.min(1, Math.max(0, (4.7 - t) / 1.2));
      cine = a * a * (3 - 2 * a) * (b * b * (3 - 2 * b));
    }
    // Both widen the view without touching the stored zoom.
    // DC37: the London opening's 1.45 is the whole pull, not stacked on the
    // dinosaur's 1.28; it eases down to it.
    const wide = Math.max(dinoBack, 1 + (HERO_MAP ? 0 : 0.45) * openK);
    let r = base * camZoom * wide;
    {
      const hs = Math.sin(dino.rotation.y),
        hc = Math.cos(dino.rotation.y),
        dy0 = Math.max(0, dino.position.y),
        inside = (rr) => {
          const pm = 0.3 * Math.hypot(18, 23) * rr,
            pl = Math.hypot(camPanX, camPanZ),
            pk = pl > pm ? pm / pl : 1,
            ex = mx + camPanX * pk + chaseOffX * rr,
            ey = 24 * rr * camRise,
            ez = mz + camPanZ * pk + chaseOffZ * rr;
          return (
            Math.hypot(ex - dino.position.x, ey - 6 - dy0, ez - dino.position.z) < 13 ||
            Math.hypot(ex - dino.position.x - hs * HEAD_AHEAD, ey - 10 - dy0, ez - dino.position.z - hc * HEAD_AHEAD) < 8 ||
            (vet && Math.hypot(ex - x, ey - 3, ez - z) < 9) ||
            ey < 4
          );
        };
      for (let i = 0; i < 24 && inside(r); i++) r *= 1.08;
      if (r > base * camZoom * wide) camZoom = Math.min(zMax, r / (base * wide));
      // DC15 extremes: an orbit that puts the New Year tree between the eye
      // and the player closes in (to 0.45 of the framing at most, never into
      // the dinosaur) until the tree is behind the eye. The stored zoom is
      // left alone, so the view pulls back once the tree is clear.
      const ty = vet ? 1.5 : 6 + dy0,
        hidden = (rr) => {
          const ex = mx + chaseOffX * rr,
            ey = 24 * rr * camRise,
            ez = mz + chaseOffZ * rr;
          // An eye beside the tree, below its top, sees mostly needles.
          if (ey < TREE.h && Math.hypot(ex - TREE.x, ez - TREE.z) < TREE.r * (1 - ey / TREE.h) + 10) return true;
          for (let i = 0; i <= 24; i++) {
            const t = i / 24,
              px = ex + (x - ex) * t,
              py = ey + (ty - ey) * t,
              pz = ez + (z - ez) * t;
            if (py > 0 && py < TREE.h && Math.hypot(px - TREE.x, pz - TREE.z) < TREE.r * (1 - py / TREE.h)) return true;
          }
          return false;
        };
      if (hidden(r)) {
        let rr = r;
        while (rr > base * 0.45 && hidden(rr)) {
          const next = rr * 0.92;
          if (inside(next)) break;
          rr = next;
        }
        if (!hidden(rr)) r = rr;
      }
      // DC31 CAMERA: while the turn is still on its way (or no turn clears),
      // an eye inside a London landmark, or one that loses the dinosaur
      // behind it, closes in (to 0.4 of the framing at most, never into the
      // dinosaur) and, if that is not enough, rises over the roof. Both
      // follow eased, speed-capped factors, so the view slides instead of
      // jumping, and the stored zoom is left alone.
      let pullGoal = 1,
        riseGoal = 0;
      if (landmarksNear(dx, dz, 24 * r + 40)) {
        const hx = dino.position.x + hs * HEAD_AHEAD,
          hz = dino.position.z + hc * HEAD_AHEAD,
          // The eye also 0.3 s ahead on the dinosaur's run, so the eased
          // response starts before a wall reaches it.
          ax = T.MathUtils.clamp((dx - lmLastX) / Math.max(fdt, 1e-3), -20, 20) * 0.3,
          az = T.MathUtils.clamp((dz - lmLastZ) / Math.max(fdt, 1e-3), -20, 20) * 0.3,
          cost = (rr, up) =>
            Math.max(
              lmCost(mx + chaseOffX * rr, 24 * rr * camRise + up, mz + chaseOffZ * rr, dx, dz, hx, hz, lift),
              3 * lmEyeCost(mx + ax + chaseOffX * rr, 24 * rr * camRise + up, mz + az + chaseOffZ * rr),
            );
        if (cost(r, 0) >= 1) {
          let rr = r,
            bestR = r,
            bestC = cost(r, 0);
          while (rr > base * 0.4) {
            const next = rr * 0.92;
            if (inside(next)) break;
            rr = next;
            const c = cost(rr, 0);
            if (c < bestC - 0.01) {
              bestC = c;
              bestR = rr;
            }
            if (c < 0.5) break;
          }
          pullGoal = bestR / r;
          if (bestC >= 1) {
            // Still inside or behind a roof: lift the eye above it.
            for (let up = 4; up <= 40; up += 4)
              if (cost(bestR, up) < 0.5) {
                riseGoal = up;
                break;
              }
            if (!riseGoal) pullGoal = 1;
          }
        }
      }
      lmLastX = dx;
      lmLastZ = dz;
      // A goal that closes in (or rises) holds for 0.5 s before it may
      // relax, so a flickering occlusion cannot pump the eye in and out.
      if (pullGoal < lmPullGoal - 0.01 || riseGoal > lmRiseGoal + 0.1) lmHold = 0.5;
      if (lmHold > 0 && !chaseFresh0) {
        lmHold -= fdt;
        pullGoal = Math.min(pullGoal, lmPullGoal);
        riseGoal = Math.max(riseGoal, lmRiseGoal);
      }
      lmPullGoal = pullGoal;
      lmRiseGoal = riseGoal;
      if (chaseFresh0) {
        lmPull = pullGoal;
        lmRise = riseGoal;
        lmPullVel = lmRiseVel = 0;
      } else {
        // Critically damped springs (they start gently, so the onset has no
        // kink), capped so the eye never slides faster than 28 m/s in (12 m/s
        // back out) or rises faster than 16 m/s (8 m/s down).
        const span = Math.max(1, Math.hypot(18, 24 * camRise, 23) * r),
          wp = 2 / (pullGoal < lmPull ? 0.2 : 0.7),
          wr = 2 / (riseGoal > lmRise ? 0.25 : 0.8);
        lmPullVel += (wp * wp * (pullGoal - lmPull) - 2 * wp * lmPullVel) * fdt;
        lmPullVel = T.MathUtils.clamp(lmPullVel, -28 / span, 12 / span);
        lmPull += lmPullVel * fdt;
        lmRiseVel += (wr * wr * (riseGoal - lmRise) - 2 * wr * lmRiseVel) * fdt;
        lmRiseVel = T.MathUtils.clamp(lmRiseVel, -8, 16);
        lmRise = Math.max(0, lmRise + lmRiseVel * fdt);
        lmPull = T.MathUtils.clamp(lmPull, 0.3, 1);
      }
      r *= lmPull;
    }
    const panMax = 0.3 * Math.hypot(18, 23) * r,
      panLen = Math.hypot(camPanX, camPanZ);
    if (panLen > panMax) {
      camPanX *= panMax / panLen;
      camPanZ *= panMax / panLen;
    }
    mx += camPanX;
    mz += camPanZ;
    // Paris DC35 CORE: the view rides up GARDENS' terraces with the player.
    const terrainY = groundAt(mx, mz);
    aimY += terrainY;
    panPivot.set(mx, aimY, mz);
    camera.position.set(mx + chaseOffX * r, 24 * r * camRise + lmRise + terrainY, mz + chaseOffZ * r);
    // G4: a landing dips the view and springs back (none under reduced motion).
    if (landKick > 0.001) {
      camera.position.y -= 0.5 * landKick * Math.sin(Math.min(1, landKickT / 0.12) * Math.PI * 0.5);
      landKickT += fdt;
      if (landKickT > 0.12) landKick *= Math.exp(-fdt / 0.16);
    } else landKick = 0;
    // DC47 CAMERA: the manual look-up first lowers the eye (the first 45% of
    // its travel) to a safe street-level height behind the player: above the
    // terrain under the eye, any landmark roof lift, and out of every London
    // landmark. Then the view tilts up on its own, to 69° above the horizon
    // at the top, enough for a spire overhead. The defaults (lookK 0) are
    // untouched.
    const lowK = T.MathUtils.smoothstep(lookK, 0, 0.45),
      tiltK = T.MathUtils.smoothstep(lookK, 0.3, 1);
    lookTilt = tiltK;
    if (lowK > 0) {
      const ex = camera.position.x,
        ez = camera.position.z;
      let low = Math.max(groundAt(ex, ez), terrainY) + lmRise + (vet ? 2.6 : 4.5) + Math.max(0, dino.position.y) * 0.6;
      for (let i = 0; i < 12 && low < camera.position.y && lmEyeCost(ex, low, ez) >= 0.5; i++) low += 3;
      if (low < camera.position.y) camera.position.y += (low - camera.position.y) * lowK;
    }
    camera.lookAt(mx, aimY, mz);
    if (tiltK > 0) {
      const p = camera.position,
        hx = mx - p.x,
        hz = mz - p.z,
        hl = Math.hypot(hx, hz) || 1,
        p0 = Math.atan2(aimY - p.y, hl),
        p1 = p0 + (1.2 - p0) * tiltK;
      camera.lookAt(p.x + (hx / hl) * Math.cos(p1) * 30, p.y + Math.sin(p1) * 30, p.z + (hz / hl) * Math.cos(p1) * 30);
    }
    // Paris DC35 CORE: the opening holds the postcard (the tower over the
    // dinosaur's shoulder, the festive forecourt round it) and eases into the
    // chase with openWide, so nothing cuts and steering runs underneath.
    if (HERO_MAP && openK > 0.001) {
      if (DUBAI) {
        // DC43 FRAME: the wider opening lens and the deeper view (render())
        // ease back to the chase with the shot.
        dubaiOpenK = openK;
        camera.fov += (DUBAI_OPEN_FOV - camera.fov) * openK;
      }
      towerShot(towerEye, towerAim, dino.position.x, dino.position.y + 6, dino.position.z);
      towerQ.copy(camera.quaternion);
      towerFrom.copy(camera.position);
      camera.position.copy(towerEye);
      camera.lookAt(towerAim);
      camera.position.lerpVectors(towerFrom, towerEye, openK);
      camera.quaternion.slerpQuaternions(towerQ, camera.quaternion.clone(), openK);
    }
    if (cine > 0) {
      cineQ.copy(camera.quaternion);
      cineFrom.copy(camera.position);
      camera.position.set(51, 49, -6);
      camera.lookAt(153, 32, -65);
      camera.position.lerpVectors(cineFrom, camera.position, cine);
      camera.quaternion.slerpQuaternions(cineQ, camera.quaternion.clone(), cine);
    }
    camera.updateMatrixWorld();
    // DC14: a vet crew's van low in the frame (below NDC -0.45) eases the
    // lean back over 0.4 s; it returns over 1.5 s once the van is clear.
    if (vet) {
      arrowProbe.set(x, 1.2, z).project(camera);
      const low = arrowProbe.y < -0.45 || Math.abs(arrowProbe.x) > 0.8;
      vanGuard += ((low ? 1 : arrowProbe.y > -0.25 ? 0 : vanGuard) - vanGuard) *
        (1 - Math.exp(-fdt / (low ? 0.4 : 1.5)));
    } else vanGuard = 0;
    chaseDistance = Math.hypot(18 * r, 24 * r * camRise, 23 * r);
    // A framing camera stands far back and looks across the city: it draws
    // only as deep as the dinosaur plus a margin, and the haze closes there.
    viewDepth = framed
      ? T.MathUtils.clamp(camera.position.distanceTo(dino.position) + 22, 100, STREET_FAR)
      : 0;
    pointToDinosaur(vet);
  } else if (surveyView) {
    const distance =
      (PLAY_RADIUS * 1.12) /
      Math.tan((camera.fov * Math.PI) / 360) /
      Math.min(1, camera.aspect);
    camera.position.set(0.15 * distance, 0.82 * distance, 0.55 * distance);
    // DC15 extremes: District view zooms between 0.45 and 1.4 of its fitted
    // distance; the haze and the far plane follow the eye (below).
    exploreAround(panPivot.set(0, 0, 0), frameSeconds, PLAY_RADIUS * 0.5, 0.45 * distance, 1.4 * distance);
  } else {
    previewPose(previewEye, previewAim, true);
    // Paris DC35 LOBBY: the postcard looks up at the tower; fit it to the
    // free canvas and let the orbit start below its pivot.
    const lowest = HERO_MAP ? lobbyTowerShot(previewEye, previewAim) : 0.08;
    camera.position.copy(previewEye);
    // The preview stays outside the dinosaur and inside the street haze.
    // DC43 FRAME: the Dubai aerial orbits the tower ~420 m out; zoom runs
    // from 160 m (the tower fills the frame) to 520 m, pan within 60 m.
    if (DUBAI) exploreAround(panPivot.copy(previewAim), frameSeconds, 60, 160, 520, lowest);
    else exploreAround(panPivot.copy(previewAim), frameSeconds, 14, 22, 88, lowest);
  }
  // DC14 CAMERA: every finished round, the dinosaur's win included, holds
  // the celebration or the kneel (2.4 s, 3.2 s asleep), then pulls back
  // over 3 s into a slow, high bird's-eye orbit around the dinosaur. The
  // blend runs from the live chase or sleep pose, so nothing cuts. Reduced
  // motion pulls back more slowly (4 s) and does not turn.
  if (typeof endSeconds === "number" && focus && !opening) {
    const hold = sleeping ? (reducedMotion.matches ? 3.2 : SLEEP_HOLD) : 2.4,
      t = endSeconds - hold,
      still = reducedMotion.matches;
    if (t <= 0) endA0 = null;
    else {
      const ox = dino.position.x,
        oz = dino.position.z;
      if (endA0 === null)
        endA0 = Math.atan2(camera.position.x - ox, camera.position.z - oz);
      const u = Math.min(1, t / (still ? 4 : 3)),
        k = u * u * u * (u * (u * 6 - 15) + 10),
        s = Math.min(spread, 1.25),
        // The turn eases in with the pull-back: 0.09 rad/s once settled.
        a = endA0 + (still ? 0 : 0.09 * Math.max(0, t - 1.5 * (1 - Math.min(1, t / 3)))),
        R = 30 * s,
        H = 46 * s;
      endFrom.copy(camera.quaternion);
      const fx = camera.position.x,
        fy = camera.position.y,
        fz = camera.position.z;
      camera.position.set(ox + Math.sin(a) * R, H, oz + Math.cos(a) * R);
      endLook.set(ox, 3, oz);
      camera.lookAt(endLook);
      endTo.copy(camera.quaternion);
      camera.quaternion.slerpQuaternions(endFrom, endTo, k);
      camera.position.set(
        fx + (camera.position.x - fx) * k,
        fy + (camera.position.y - fy) * k,
        fz + (camera.position.z - fz) * k,
      );
      camera.updateMatrixWorld();
      chaseDistance = Math.max(chaseDistance, camera.position.distanceTo(endLook) * k);
    }
  } else endA0 = null;
  // DC39 SLEEP: the sleeping head (and so the first z of its trail) sits in
  // the open band between the result's text and its stats, not behind
  // them: after the kneel or the end orbit has placed the camera, an eased
  // tilt brings the snout to 70% of the way down that band. The gameplay
  // camera never takes it.
  if (sleeping && focus && !opening && dinosaurExtremities()) {
    const host = renderer.domElement.parentElement,
      H = host?.clientHeight ?? 0,
      now = performance.now();
    if (H > 0) {
      if (now - sleepBandAt > 250) {
        sleepBandAt = now;
        const o = host.getBoundingClientRect(),
          end = document.getElementById("end");
        sleepBand = [0.1 * H, 0.9 * H];
        if (end && !end.hidden) {
          for (const el of end.querySelectorAll(".end-top > *")) {
            const r = el.getBoundingClientRect();
            if (!el.hidden && r.height) sleepBand[0] = Math.max(sleepBand[0], r.bottom - o.top);
          }
          for (const el of end.querySelectorAll(".end-bottom > *")) {
            const r = el.getBoundingClientRect();
            if (!el.hidden && r.height) sleepBand[1] = Math.min(sleepBand[1], r.top - o.top);
          }
        }
        if (sleepBand[1] - sleepBand[0] < 0.2 * H) sleepBand = [0.1 * H, 0.9 * H];
      }
      const tanH = Math.tan((camera.fov * Math.PI) / 360);
      camera.updateMatrixWorld();
      sleepSnout.copy(extremity[0]).project(camera);
      const want = sleepBand[0] + 0.7 * (sleepBand[1] - sleepBand[0]),
        ndc = 1 - (2 * want) / H,
        goal =
          sleepSnout.z < 1
            ? T.MathUtils.clamp(Math.atan(sleepSnout.y * tanH) - Math.atan(ndc * tanH), -0.35, 0.35)
            : 0;
      // From level, eased, so the kneel blend never jumps.
      sleepTilt += (goal - sleepTilt) * (1 - Math.exp(-Math.min(0.05, frameSeconds ?? 0.016) / (reducedMotion.matches ? 0.9 : 0.4)));
      camera.rotateX(sleepTilt);
      camera.updateMatrixWorld();
    }
  } else sleepTilt = 0;
  placeYouMarker(focus, chasing && !paused && endSeconds == null);
  // Trees on the line from the eye to the player (and, for a vet, to the
  // dinosaur) are cut away; none in the lobby, the opening or District view.
  if (focus && !surveyView) {
    sightCut.a.value.copy(camera.position);
    sightCut.b.value.set(x, sleeping ? 3 : 2.5, z);
    if (Math.hypot(dino.position.x - x, dino.position.z - z) > 3 || sleeping)
      sightCut.c.value.set(dino.position.x, 6, dino.position.z);
    else sightCut.c.value.set(dino.position.x, 8, dino.position.z);
    sightCut.r.value = 4.5;
  } else sightCut.r.value = 0;
  // Sink any block that hides the ground the player needs to see: the focus
  // and, in play, the strip toward the camera that lies under the controls.
  sightCount = 0;
  if (focus && !sleeping) {
    const bx = camera.position.x - x,
      bz = camera.position.z - z,
      reach = Math.hypot(bx, bz);
    const widen = 0.8 * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect;
    for (const back of [0, 0.22, 0.44, 0.62]) {
      // Reach toward the screen edges, which are narrow on a portrait phone.
      const half = Math.min(
        14,
        widen * Math.hypot(reach * (1 - back), camera.position.y),
      );
      for (const side of [-half, 0, half])
        aim(
          x + bx * back - (bz / reach) * side,
          back ? 0 : 3,
          z + bz * back + (bx / reach) * side,
        );
    }
  } else if (focus) aim(x, 3, z);
  else aim(dino.position.x, 6, dino.position.z);
  // The head stands 6 m ahead and 10 m up: a wall in front of it must sink too.
  if (focus && !sleeping) {
    const hs = Math.sin(dino.rotation.y),
      hc = Math.cos(dino.rotation.y);
    aim(
      dino.position.x + hs * HEAD_AHEAD,
      10,
      dino.position.z + hc * HEAD_AHEAD,
    );
    aim(
      dino.position.x + hs * SNOUT_AHEAD,
      9.5,
      dino.position.z + hc * SNOUT_AHEAD,
    );
  }
  // Deepest cut-away for a building being broken: about a third of it stays
  // (idea from the /private/tmp/dino-demolition candidate; effects.js starts
  // its cracks on that stub).
  const DAMAGED_CUT = 0.6;
  const sink = reducedMotion.matches
    ? 1
    : Math.min(0.05, frameSeconds ?? 0.016) / 0.16;
  const eye = camera.position;
  for (const b of city.all) {
    // The clock tower rises above the roof, so it needs its own sight test.
    if (b.tower && !b.shaft) {
      const { x, z, y, half } = b.tower;
      b.shaft = prepare(
        [
          x - half,
          z - half,
          x + half,
          z - half,
          x + half,
          z + half,
          x - half,
          z + half,
        ],
        { h: y },
      );
    }
    let blocked = false;
    if (b.falling) {
      // A falling building is shown whole so its fall reads, but never put
      // back across the line to the dinosaur: the camera swings round it
      // instead, and until then it stays cut.
      const hides =
        blocksSight(
          b,
          eye.x,
          eye.y,
          eye.z,
          dino.position.x,
          6,
          dino.position.z,
        ) ||
        blocksSight(
          b,
          eye.x,
          eye.y,
          eye.z,
          dino.position.x,
          0.5,
          dino.position.z,
        ) ||
        blocksSight(
          b,
          eye.x,
          eye.y,
          eye.z,
          dino.position.x + Math.sin(dino.rotation.y) * HEAD_AHEAD,
          10,
          dino.position.z + Math.cos(dino.rotation.y) * HEAD_AHEAD,
        ) ||
        blocksSight(
          b,
          eye.x,
          eye.y,
          eye.z,
          dino.position.x + Math.sin(dino.rotation.y) * SNOUT_AHEAD,
          9.5,
          dino.position.z + Math.cos(dino.rotation.y) * SNOUT_AHEAD,
        );
      // A building the camera had cut away does not spring back to full
      // height when it starts to fall; it falls from its damaged stub.
      b.fallCut ??= Math.min(b.cut, DAMAGED_CUT);
      b.cut = T.MathUtils.clamp(
        b.cut + (hides ? sink : -sink * 3),
        b.fallCut,
        b.fallCut > 0 ? DAMAGED_CUT : 1,
      );
      city.present(b);
      continue;
    }
    b.fallCut = undefined;
    if (!surveyView && !b.destroyed) {
      blocked = eye.y < (b.top ?? b.h) && contains(b, eye.x, eye.z);
      for (let i = 0; i < sightCount && !blocked; i++) {
        const t = sightTargets[i];
        blocked =
          blocksSight(b, eye.x, eye.y, eye.z, t.x, t.y, t.z) ||
          (b.shaft && blocksSight(b.shaft, eye.x, eye.y, eye.z, t.x, t.y, t.z));
      }
    }
    // A cracked building beside the dinosaur keeps its lower storeys, so its
    // cracks, dust and lean read on every hit.
    const beingBroken =
      b.__damage &&
      !b.destroyed &&
      Math.hypot(dino.position.x - b.x, dino.position.z - b.z) <
        Math.sqrt((b.area ?? 200) / Math.PI) + 16;
    b.cut = T.MathUtils.clamp(
      b.cut + (blocked ? sink : -sink),
      0,
      beingBroken ? DAMAGED_CUT : 1,
    );
    city.present(b);
  }
  // A pulled-back chase camera pushes the haze back by the same amount, up to
  // 30 m, so the players stay clear and the far blocks still fade.
  if (!focus || sleeping || opening) viewDepth = 0;
  const haze = viewDepth ? viewDepth - STREET_FAR : Math.min(30, Math.max(0, chaseDistance - 70));
  // DC15 extremes: District view's far plane and haze are set from the eye's
  // distance to the circle's centre (the city spans ±PLAY_RADIUS around it),
  // so every zoom and aspect, a 375 px portrait phone included, shows it.
  const surveyD = Math.max(exploreDist, 200);
  camera.far = surveyView ? surveyD + 1.9 * PLAY_RADIUS : STREET_FAR + haze;
  camera.near = surveyView ? 1 : 0.35;
  // District view draws the whole circle from the air: the shadow pass is
  // skipped there (the map keeps its last street view; shadows are lost at
  // that height anyway), which keeps it inside the budget. Pausing the
  // update, not the light, avoids recompiling every material on the toggle.
  renderer.shadowMap.autoUpdate = !surveyView;
  // From the air the horizon is haze, not the lower half of the sky photo.
  scene.background = surveyView || !skyTexture ? scene.fog.color : skyTexture;
  camera.updateProjectionMatrix();
  // A pulled-back chase camera pushes the haze back by the same amount, so
  // the players stay clear and the far blocks still fade.
  // A framing view clears to the dinosaur and closes just past the far plane.
  scene.fog.near = surveyView ? surveyD - 0.55 * PLAY_RADIUS : viewDepth ? Math.min(STREET_FOG[0], viewDepth - 25) : STREET_FOG[0] + haze;
  scene.fog.far = surveyView ? surveyD + 1.2 * PLAY_RADIUS : viewDepth ? Math.min(STREET_FOG[1], viewDepth + 12) : STREET_FOG[1] + haze;
  // DC43 FRAME R1: the Dubai lobby aerial and the opening see the whole
  // downtown and the far skyline (360 to 600 m out): the far plane opens to
  // 1300 m (lobby) or 760 m (opening, easing back with the shot) and the gold
  // haze moves out with it, so nothing is clipped and the floor's edge
  // (900 m) melts into the horizon. The street chase is unchanged.
  if (DUBAI && !surveyView) {
    const wide = focus ? dubaiOpenK : 1;
    if (wide > 0.001) {
      camera.far = T.MathUtils.lerp(camera.far, focus ? 760 : 1300, wide);
      scene.fog.near = T.MathUtils.lerp(scene.fog.near, focus ? 240 : 360, wide);
      scene.fog.far = T.MathUtils.lerp(scene.fog.far, focus ? 740 : 1080, wide);
      camera.updateProjectionMatrix();
    }
  }
  // DC47 CAMERA: a view tilted up by the manual look-up sees roofs and
  // spires far overhead (the Dubai tower's tip is over 250 m from a close
  // eye): the far plane opens to 560 m and the haze follows, weighted by the
  // square of the tilt, so a moderate tilt barely changes the street.
  if (focus && !surveyView && !sleeping && lookTilt > 0.001) {
    const w = lookTilt * lookTilt;
    camera.far = Math.max(camera.far, T.MathUtils.lerp(camera.far, 560, w));
    scene.fog.near = Math.max(scene.fog.near, T.MathUtils.lerp(scene.fog.near, 260, w));
    scene.fog.far = Math.max(scene.fog.far, T.MathUtils.lerp(scene.fog.far, 540, w));
    camera.updateProjectionMatrix();
  }
  sun.target.position.set(x, 0, z);
  winter.placeSun(x, z);
  // DC43 CORE: the Dubai sun lies low in the west-south-west, so its light
  // glances along the boulevard and gilds the east faces' edges.
  if (DUBAI) sun.position.set(x + DUBAI_SUN.x, DUBAI_SUN.y, z + DUBAI_SUN.z);
  skyBeams.update(time, camera, surveyView);
  winter.follow(camera);
  city.flow(time);
  dino.position.y = sleeping
    ? reducedMotion.matches
      ? 0
      : 0.045 * Math.sin(time * 1.3) * weight * (1 - lie)
    : acting
      ? acting // the stomp jump's body height, from game.js
      : 0.09 * Math.sin(time * 2);
  if (sleeping && lie > 0) {
    // PLAYER-24: belly down, level, the body sinking straight onto the
    // paving (dinosaur.js lowers it and folds the legs).
    dino.rotation.z = 0;
    // Measured on this frame's pose: the lowest skin rests on the paving
    // all through the roll, so nothing sinks in or hangs above it.
    const k = T.MathUtils.smoothstep(lie, 0.02, 0.3),
      base = dino.position.y;
    if (lie > 0.02) {
      // A few passes: part of the pose still depends on the height.
      for (let pass = 0; pass < 3; pass++) {
        dino.position.y = base + sleepLift * k;
        dino.updateMatrixWorld(true);
        const low = sleepGround(),
          fix = low < 50 ? (0.04 - low) / Math.max(k, 0.05) : 0;
        sleepLift = T.MathUtils.clamp(sleepLift + fix, -1.5, 2.5);
        if (Math.abs(fix * k) < 0.03) break;
      }
    }
    dino.position.y = base + sleepLift * k;
  }
  // LONDON29 WORLD: swimming. The body sinks to the SIM's depth (eased, so
  // the slope in and the climb out read as wading) and rolls gently.
  // Paris DC35 CORE: on GARDENS' terraces the body stands on their height.
  dino.position.y += groundAt(dino.position.x, dino.position.z);
  if (RIVER_MAP || DUBAI) {
    const fdt = T.MathUtils.clamp(frameSeconds ?? 0.016, 0, 0.05);
    swimEase += (swimTarget - swimEase) * (1 - Math.exp(-fdt / 0.25));
    if (swimEase > 0.02) {
      dino.position.y -= swimEase;
      if (!sleeping && !reducedMotion.matches)
        dino.position.y += 0.18 * Math.min(1, swimEase) * Math.sin(time * 1.7);
    }
    riverDino.x = dino.position.x;
    riverDino.z = dino.position.z;
    riverDino.swimDepth = swimEase;
  }
  if (PARIS) {
    const pdt = paused ? 0 : (frameSeconds ?? 0.016);
    try {
      paris?.update?.(pdt, camera, dino);
    } catch (e) {
      console.warn("paris city", e);
      paris = null;
    }
    for (let i = parisUpdates.length - 1; i >= 0; i--) {
      const u = parisUpdates[i];
      try {
        // RIVER reads the swimmer from its third argument ({ x, z,
        // swimDepth }, RIVER.txt); CORE.txt put it fourth. Both get it.
        if (u.river) u.update(pdt, camera, riverDino, riverDino);
        else u.update(pdt, camera, dino);
      } catch (e) {
        console.warn("paris builder", u.path, e);
        parisUpdates.splice(i, 1);
      }
    }
  }
  if (DUBAI) {
    const ddt = paused ? 0 : (frameSeconds ?? 0.016);
    for (let i = dubaiUpdates.length - 1; i >= 0; i--) {
      const u = dubaiUpdates[i];
      try {
        // R26: the traffic brakes for and reacts to the dinosaur.
        u.update(ddt, time, camera, dino);
      } catch (e) {
        console.warn("dubai builder", u.name, e);
        dubaiUpdates.splice(i, 1);
      }
    }
    try {
      dubaiBatch?.update(camera);
    } catch (e) {
      console.warn("dubai batch", e);
      dubaiBatch = null;
    }
  }
  if (LONDON) {
    try {
      riverUpdate?.(frameSeconds ?? 0.016, riverDino, eyeAngle, eyeElapsed);
    } catch (e) {
      console.warn("london river", e);
      riverUpdate = null;
    }
    london?.update(frameSeconds ?? 0.016, camera, surveyView);
    try {
      trafficUpdate?.(paused ? 0 : (frameSeconds ?? 0.016), camera, dino, vans, livePairs);
    } catch (e) {
      console.warn("london traffic", e);
      trafficUpdate = null;
    }
    try {
      boatsUpdate?.(paused ? 0 : (frameSeconds ?? 0.016), camera, dino);
    } catch (e) {
      console.warn("london boats", e);
      boatsUpdate = null;
    }
    try {
      londonLife?.(paused ? 0 : (frameSeconds ?? 0.016), camera, dino);
    } catch (e) {
      console.warn("london life", e);
      londonLife = null;
    }
  }
  // The thump: snow bursts out along the body and the camera jolts once.
  if (sleeping && !reducedMotion.matches && sleepLast < SLEEP_IMPACT && sleepTime >= SLEEP_IMPACT && sleepLast >= 0) {
    // Belly down, it bursts out on both flanks.
    const yaw = dino.rotation.y;
    for (const sd of [1, -1]) {
      const sx = Math.cos(yaw) * sd,
        sz = -Math.sin(yaw) * sd;
      effects.slump?.(dino.position.x + sx * 1.2, dino.position.z + sz * 1.2, Math.sin(yaw), Math.cos(yaw), sx, sz);
    }
  }
  if (sleeping) sleepLast = sleepTime;
  // The tree stays out of the result; it returns at once on a rematch.
  {
    const hide = sleeping && xmasHidden;
    if (xmasGroup && xmasGroup.visible === hide) xmasGroup.visible = !hide;
    // The result banner waits until the body has settled (style.css).
    document.body.classList.toggle("sleep-scene", sleeping && !reducedMotion.matches && sleepTime < SLEEP_IMPACT + 1.2);
  }
  standOnVehicles(underfoot, live, intro, started);
  effects.update(frameSeconds ?? 0.016, camera);
  // DC48 WORLD: the food cart, the swoop into the jaws and the shield.
  if (foodWorld) {
    try {
      foodWorld.update(frameSeconds ?? 0.016, {
        foodUntil: Number.isFinite(foodUntil) ? foodUntil : 0,
        clock: Number.isFinite(foodClock) ? foodClock : 0,
        paused,
        dino,
        live: started && intro == null && sleepTime == null,
      });
    } catch (e) {
      console.warn("food world", e);
      foodWorld = null;
    }
  }
  parked.update?.(frameSeconds ?? 0.016);
  xmas.update(frameSeconds ?? 0.016, camera);
  sleepZzz(sleeping ? sleepTime : null, frameSeconds);
  if (tiers[tier].post && !post && !postLoading) {
    postLoading = true;
    import("./post.js")
      .then((m) => {
        if (tiers[tier].post) post = m.createPost(renderer, scene, camera);
      })
      .catch(() => {})
      .finally(() => (postLoading = false));
  }
  // PLAYER-18 LOAD: the canvas is shown with its first complete frame:
  // textures and dinosaur in, street life built, and post-processing on for
  // a tier that has it (unless post.js failed). While it is hidden and still
  // waiting, one frame is enough (it compiles the shaders); the rest would
  // only take the CPU and GPU from decoding and uploading.
  const waiting =
    !presented &&
    !gaveUp &&
    !(assetsIn && lifeSettled && londonPending === 0 && (post || !tiers[tier].post || !postLoading));
  if (waiting && drewHidden) return;
  drewHidden = true;
  placeLandmarks(surveyView);
  updateLods(h);
  lodSwap(true);
  try {
    if (post) post.render(frameSeconds ?? 0.016, w, h);
    else renderer.render(scene, camera);
  } finally {
    lodSwap(false);
  }
  if (!waiting && !presented) present();
}
// PLAYER-18 LOAD: frames drawn before the textures and the dinosaur arrive
// look broken, so the canvas stays hidden (under the page's loader) until a
// frame has been drawn with everything in. render() shows the canvas right
// after that frame, in the same task, so the compositor's first picture of
// it is that frame; once it is on screen (see present()) scenePresented()
// lets game.js release the loader and the controls. A request that stalls gives up (below) and draws
// what it has.
const canvas = renderer.domElement;
canvas.style.opacity = "0";
let assetsIn = false,
  presented = false,
  drewHidden = false,
  gaveUp = false;
T.DefaultLoadingManager.onLoad = () => (assetsIn = true);
// Slow is fine while files keep arriving; 20 s with none finishing means
// one is stuck, and the city is shown with what it has.
let stallTimer = 0;
const stalled = () => {
  clearTimeout(stallTimer);
  if (!assetsIn) stallTimer = setTimeout(() => (gaveUp = true), 20000);
};
T.DefaultLoadingManager.onProgress = stalled;
stalled();
let shown = false;
function present() {
  presented = true;
  canvas.style.opacity = "1";
  // The frame reaches the screen a frame or two later (sooner on a fast
  // GPU): the loader starts to fade only once two more frames have begun,
  // so it never uncovers an empty canvas.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      shown = true;
      canvas.dataset.presented = "1";
    }),
  );
}
export const scenePresented = () => shown;
// G2 / DC15 CAMERA: mouse, trackpad and touch on the scene move the camera,
// in live play and in the lobby's preview and District view (never in the
// opening, a pause, the kneel or the end). A left drag (a swipe on touch)
// orbits; a right drag or Shift + left drag pans within bounds; the wheel
// or a vertical two-finger scroll zooms, a horizontal one turns, and a
// trackpad pinch zooms. The stick and the action button are their own
// elements over the canvas, so their touches never reach here. A primary
// click that travels at most 6 px is left alone and bubbles on (game.js
// takes it as click-to-move). A double tap or double click, R, or the
// #reset-camera button recenters.
let orbitPointer = null,
  orbitMode = "orbit",
  orbitLastX = 0,
  orbitLastY = 0,
  orbitMoved = 0,
  lastTapAt = -1,
  lastTapX = 0,
  lastTapY = 0;
// DC15: two fingers on the canvas pinch to zoom (no turn, no tap). Touches
// on the stick and the action button never reach the canvas, so they are
// not counted. After a pinch, the view stays still until every finger on
// the canvas has lifted, so the last finger does not swing it.
const canvasTouches = new Map();
let pinching = false,
  pinchDist = 0;
const touchSpread = () => {
  const [a, b] = canvasTouches.values();
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
};
canvas.style.touchAction = "none";
canvas.addEventListener("pointerdown", (e) => {
  if (!camInputOK) return;
  if (e.pointerType === "touch") {
    canvasTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (canvasTouches.size >= 2 || pinching) {
      canvas.setPointerCapture?.(e.pointerId);
      if (!pinching) {
        pinching = true;
        orbitPointer = null;
        lastTapAt = -1;
      }
      pinchDist = touchSpread();
      return;
    }
  }
  if (orbitPointer !== null) return;
  const mouse = e.pointerType === "mouse";
  if (mouse && e.button !== 0 && e.button !== 2) return;
  orbitPointer = e.pointerId;
  orbitMode = mouse && (e.button === 2 || e.shiftKey) ? "pan" : "orbit";
  orbitLastX = e.clientX;
  orbitLastY = e.clientY;
  orbitMoved = 0;
  canvas.setPointerCapture?.(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => {
  const touch = canvasTouches.get(e.pointerId);
  if (touch) {
    touch.x = e.clientX;
    touch.y = e.clientY;
  }
  if (pinching) {
    const d = touchSpread();
    if (camInputOK && d > 0 && pinchDist > 0) cameraInput.zoom(pinchDist / d);
    pinchDist = d;
    return;
  }
  if (e.pointerId !== orbitPointer) return;
  const dx = e.clientX - orbitLastX,
    dy = e.clientY - orbitLastY;
  orbitLastX = e.clientX;
  orbitLastY = e.clientY;
  orbitMoved += Math.abs(dx) + Math.abs(dy);
  if (!camInputOK) return;
  // A few pixels of jitter in a tap or click do not move the view.
  if (orbitMoved <= 6) return;
  if (orbitMode === "pan") cameraInput.pan(dx, dy);
  else cameraInput.orbit(dx, dy);
});
const endOrbit = (e) => {
  if (canvasTouches.delete(e.pointerId) && pinching) {
    if (canvas.hasPointerCapture?.(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    pinchDist = touchSpread();
    if (canvasTouches.size === 0) pinching = false;
    return;
  }
  if (e.pointerId !== orbitPointer) return;
  orbitPointer = null;
  if (canvas.hasPointerCapture?.(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  if (e.type !== "pointerup" || orbitMoved > 12 || orbitMode === "pan" || !camInputOK) return;
  const t = performance.now();
  if (t - lastTapAt < 350 && Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 40) {
    cameraInput.recenter();
    lastTapAt = -1;
  } else {
    lastTapAt = t;
    lastTapX = e.clientX;
    lastTapY = e.clientY;
  }
};
canvas.addEventListener("pointerup", endOrbit);
canvas.addEventListener("pointercancel", endOrbit);
canvas.addEventListener("lostpointercapture", endOrbit);
// The right button pans, so the scene keeps the context menu to itself.
canvas.addEventListener("contextmenu", (e) => {
  if (camInputOK) e.preventDefault();
});
// The wheel and two-finger trackpad scrolls (a pinch arrives as a wheel with
// ctrlKey in Chromium and Firefox). Only the canvas listens, and only while
// it takes camera input, so the page scrolls normally everywhere else.
canvas.addEventListener(
  "wheel",
  (e) => {
    if (!camInputOK) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1,
      wx = e.deltaX * unit,
      wy = e.deltaY * unit;
    if (e.ctrlKey) {
      cameraInput.zoom(Math.exp(T.MathUtils.clamp(wy, -60, 60) * 0.01));
      return;
    }
    // Shift + wheel scrolls sideways on many mice: take it as a turn.
    const sx = e.shiftKey && wx === 0 ? wy : wx,
      sy = e.shiftKey && wx === 0 ? 0 : wy;
    if (Math.abs(sx) > Math.abs(sy) * 0.5 && sx !== 0) cameraInput.orbit(T.MathUtils.clamp(sx, -120, 120) * 0.6, 0);
    if (Math.abs(sy) > Math.abs(sx) * 0.5 && sy !== 0)
      cameraInput.zoom(Math.exp(T.MathUtils.clamp(sy, -120, 120) * 0.0022));
  },
  { passive: false },
);
// Safari's trackpad pinch.
let gestureScale = 1;
canvas.addEventListener("gesturestart", (e) => {
  if (!camInputOK) return;
  e.preventDefault();
  gestureScale = 1;
});
canvas.addEventListener("gesturechange", (e) => {
  if (!camInputOK) return;
  e.preventDefault();
  const sc = e.scale > 0 ? e.scale : 1;
  cameraInput.zoom(gestureScale / sc);
  gestureScale = sc;
});
addEventListener("keydown", (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code !== "KeyR" && e.key?.toLowerCase() !== "r") return;
  const t = e.target;
  if (t?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName ?? "")) return;
  if (camInputOK) cameraInput.recenter();
});
// UI owns the visible Reset camera button (#reset-camera); it may be added
// after this module runs, so the click is caught on the document.
document.addEventListener("click", (e) => {
  if (e.target instanceof Element && e.target.closest("#reset-camera")) cameraInput.recenter();
});
// DC15 CAMERA: a brief YOU marker over the player's own character or
// vehicle for 3 s from the start of play. It is drawn here (pointer events
// off) so it follows the projected position every frame.
const youMarker = document.createElement("div");
youMarker.setAttribute("aria-hidden", "true");
youMarker.className = "you-marker";
youMarker.style.cssText =
  "position:absolute;left:0;top:0;pointer-events:none;display:none;z-index:3;transform:translate(-50%,-100%);" +
  "font:800 15px/1 system-ui,sans-serif;letter-spacing:0.08em;color:#fff;background:#ff8a1f;" +
  "padding:5px 9px 6px;border-radius:7px;box-shadow:0 2px 6px #0008;text-align:center;transition:opacity 0.3s";
youMarker.textContent = t("world.you");
youMarker.insertAdjacentHTML(
  "beforeend",
  '<span style="position:absolute;left:50%;bottom:-9px;margin-left:-8px;border-left:8px solid transparent;' +
  'border-right:8px solid transparent;border-top:9px solid #ff8a1f"></span>',
);
canvas.parentElement?.append(youMarker);
function placeYouMarker(focus, playing) {
  const left = youUntil - performance.now() / 1000;
  if (!focus || !playing || left <= 0) {
    if (youMarker.style.display !== "none") youMarker.style.display = "none";
    return;
  }
  const vet = Math.hypot(dino.position.x - focus.x, dino.position.z - focus.z) > 3,
    y = vet ? 3.4 : Math.max(0, dino.position.y) + 12.5;
  youProbe.set(focus.x, y, focus.z).project(camera);
  const host = canvas.parentElement,
    w = host.clientWidth,
    h = host.clientHeight;
  if (youProbe.z > 1 || Math.abs(youProbe.x) > 1.05 || Math.abs(youProbe.y) > 1.05) {
    youMarker.style.display = "none";
    return;
  }
  const sx = ((youProbe.x + 1) / 2) * w,
    sy = ((1 - youProbe.y) / 2) * h - 10;
  youMarker.style.display = "block";
  youMarker.style.left = `${sx.toFixed(1)}px`;
  youMarker.style.top = `${Math.max(30, sy).toFixed(1)}px`;
  youMarker.style.opacity = left < 0.4 ? String(Math.max(0, left / 0.4)) : "1";
}
// QA handle for foot contact (the roller pairs and the road).
if (import.meta.env.DEV) {
  window.__q1fn = {
    deformedTop,
    imprintAt,
    baseTop,
    drawnTop,
    columnTop,
    meshTop,
    roadAt,
    topHeights,
    tyreFloor,
    caveFloor,
    soleWorld,
    soleOnVehicleAt,
    pts: soleWorldPoints,
    parked,
  };
}
// Development handle for measuring scene cost from the console.
if (import.meta.env.DEV)
  window.__arena = {
    scene,
    renderer,
    camera,
    setTier,
    tier: () => tier,
    dino,
    vans,
    effects,
    city,
    parked,
    xmas,
    winter,
    post: () => post,
    cameraInput,
    shake,
    // Paris DC35 FRAME: QA re-fits the landmarks after moving the camera.
    placeLandmarks: () => placeLandmarks(false),
    landmarkScales: () => landmarks.map((l) => +l.s.toFixed(3)),
    lodState: () => lods.map((l) => [l.meshes[0].name || l.meshes[0].type, l.meshes.length, l.geometry.index.count, l.far.index.count, +l.error.toFixed(3), l.isFar]),
    camState: () => ({ chaseYaw, orbitYaw, orbitPitch, lookUp, lookK, lookTilt, camRise, aheadX, aheadZ, chaseFit, chooseBase, framing, rideType }),
  };
