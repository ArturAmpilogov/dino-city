// DC53 GIFTS: two hidden mystery presents per map. Shared by game.js (SIM:
// the host decides the pickup and the power) and mystery-gifts.js (draws the
// presents and the power's effects). Keys are the lowercase map names
// (london-physics.js MAP), as in food-spots.js FOOD_SPOTS.
//
// Each present is { x, z, power }: its centre on the ground in game metres,
// and the power it grants, "dash" (faster on foot) or "bubble" (a broader
// stomp against buildings). Index i in a city's array is bit i of the
// replicated state.giftMask.
//
// Every site is dry, open ground by a landmark, 100 to 200 m from the spawn
// (DC54) and away from the city's secret food cart, checked against the
// map's building footprints (and reachable on foot from the spawn), the hero
// boxes, the pools, the river and the lake. The dash present sits
// where a long run opens up; the bubble present faces buildings worth a
// broad stomp.
export const GIFTS = {
  yerevan: [
    // DC54: Shahumyan Public Garden, on the open lawn by its north-east
    // edge (the garden pond about 15 m to the south-west), the garden's
    // long diagonal run ahead. About 112 m from the spawn.
    { x: -72, z: 87, power: "dash" },
    // DC54: Nalbandyan Street's pavement under the Government House's
    // south wing, the Singing Fountains across the street (about 30 m
    // south), a long tuff facade to stomp. About 115 m from the spawn.
    { x: 122, z: -14, power: "bubble" },
  ],
  london: [
    // Horse Guards Parade: the open gravel ground, a straight run to
    // Horse Guards' arch.
    { x: -60, z: -96, power: "dash" },
    // The Queen's Walk in front of County Hall, south of the Eye.
    { x: 164, z: 8, power: "bubble" },
  ],
  paris: [
    // DC54: the tower-side landing of the Pont d'Iena on the river
    // pavement, between the Greek and Roman warrior groups' plinths
    // (156, 33) / (156, 63), with the Quai Branly zebra and the Eiffel
    // Tower straight ahead along the axis. About 152 m from the spawn.
    { x: 157, z: 48, power: "dash" },
    // DC54: the Trocadéro gardens' middle terrace (about 7 m up), beside
    // the long pool, between the pool and the terrace rail.
    { x: -142, z: 61, power: "bubble" },
  ],
  dubai: [
    // DC54: Burj Lake's south promenade, east of the shawarma cart, about
    // 11 m back from the shore, the open shore walk towards Souk Al Bahar
    // ahead. About 169 m from the spawn by the Opera.
    { x: 31, z: 83, power: "dash" },
    // Burj Park, at the foot of the Burj Khalifa.
    { x: -45, z: -62, power: "bubble" },
  ],
};

// Seconds a power lasts after the pickup.
export const GIFT_SECONDS = 8;
// Pickup reach (m, dinosaur centre to present centre, on foot).
export const GIFT_REACH = 7;
