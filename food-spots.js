// DC48 secret food carts: one hidden street-food cart per map. Shared by
// game.js (SIM: the host decides the bite) and the WORLD lane (draws the
// cart). Keys are the lowercase map names (london-physics.js MAP).
//
// Each spot is the cart's centre on the ground, game metres, and its yaw:
// the cart's front faces +Z rotated by yaw, i.e. towards
// (sin(yaw), cos(yaw)). All four stand on dry, open footpaths away from the
// spawn, the rollers and the breakable targets.
export const FOOD_SPOTS = {
  // Republic Square: on the paving west of the big fountain pool, facing
  // back across the square towards the spawn.
  yerevan: { x: 35, z: -64, yaw: -0.33 },
  // Champ de Mars: the open strip between the tower's grounds and the
  // first lawn, just south of the axis, facing the axis walk.
  paris: { x: 279, z: 38, yaw: 0 },
  // South Bank: on the Queen's Walk between the Eye and the Jubilee winter
  // market, facing the river.
  london: { x: 167, z: -88, yaw: -Math.PI / 2 },
  // Burj Lake's south promenade, between the shore lamps and palms where
  // the central spine meets the lake, facing inland.
  dubai: { x: 3.5, z: 73, yaw: -0.42 },
};

// Seconds of protection after the bite.
export const FOOD_SECONDS = 10;
