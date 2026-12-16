import * as T from "three";

// Parked cars: kerbside parking on the streets that leave the square. The
// ring round the stone oval is a live carriageway and stays clear.
// Five procedural models, one InstancedMesh each, all sharing one material, so
// the whole car park is five draw calls. Placement is seeded, so every player
// in a room sees the same cars.
//
// The mix follows what fills Yerevan's streets: mid-size sedans (Camry,
// Forte, Elantra, C and E class), hybrid hatchbacks (Prius, Note, Tiida,
// many of them app taxis with a yellow roof sign), large SUVs (Land Cruiser,
// Lexus RX and GX, Rogue), and the Soviet survivors, the boxy 2107 sedan and
// the short Niva 4x4. Shapes are generic; no badges or brand marks.
//
// Crushed cars cave in on the GPU (the upper body squashes more than the
// lower, the sides splay), stomped cars further out are thrown by the
// shockwave, and surfaceAt() lets the dinosaur's feet stand on them.

const SEED = 20190601,
  LIMIT = 150,
  KERB_IN = 1.2, // car centre from the road edge
  KERB_STEP = 5.3,
  KERB_EMPTY = 0.05, // the ring's old share now parks at these kerbs
  JUNCTION_CLEAR = 10,
  RING_BAND = 10, // a road wholly this close to the oval is the ring
  RING_MARGIN = 0.3, // clear space between a parked car and the ring
  // Kerb cars start this far from the oval's edge, past the ring and the
  // mouth of each street that leaves it.
  ENTRANCE_CLEAR = 24,
  MIN_STREET = 6, // narrower ways are footpaths and service lanes
  // A car shorter than this on screen (CSS pixels of its length) draws as a
  // ~60-triangle block car. Cars outside the view, widened by VIEW_MARGIN
  // metres so off-screen cars still cast their shadows in, are not drawn.
  FAR_PIXELS = 30,
  VIEW_MARGIN = 8;

// The stone oval, as plazaGeometry() in city.js.
const OVAL = {
  x: -5.5,
  z: 7.3,
  ax: 0.7 / Math.hypot(0.7, 0.71),
  az: 0.71 / Math.hypot(0.7, 0.71),
  halfWidth: 19,
  straight: 38,
};

// Paint by weight. Listings of cars for sale in Armenia name black, white,
// grey and silver for nine cars in ten; Soviet cars keep their period
// colours (white, Sahara beige, cherry, dark blue, green).
const MODERN_PAINTS = [
  [0x111214, 25], // black
  [0xf0f0ec, 22], // white
  [0x55595e, 13], // dark grey
  [0x8b9095, 7], // grey
  [0xb8bcc0, 17], // silver
  [0xe2ded4, 4], // pearl
  [0x1b2a4a, 6], // dark blue
  [0x5e1a1f, 3], // maroon
  [0x6e6556, 2], // bronze
  [0x2f4a3a, 1], // dark green
];
const SOVIET_PAINTS = [
  [0xeeeeea, 22], // white
  [0xd6c9a0, 8], // Sahara beige
  [0x6b1520, 10], // cherry
  [0x1e2f5c, 9], // dark blue
  [0x3b5a3a, 9], // green
  [0xa9adb0, 10], // silver
  [0x18191b, 9], // black
  [0x6f7377, 7], // grey
  [0x9e2a1d, 4], // red
  [0x4f6e8a, 4], // light blue
];

// Each model, nose toward +x, in metres. Profiles are [x, value] polylines:
// sill = underside of the body side, deck = top of the body (boot lid, belt,
// bonnet), plan = half-width share. The glasshouse runs from the rear glass
// foot x0 up to the roof (x1..x3) and down the windscreen to its foot x4.
// side: [belt x, roof x, what follows] breakpoints along each side window
// band; P painted pillar, B black pillar, G glass, A the A-pillar.
const MODELS = [
  {
    // Mid-size Japanese sedan: long bonnet, fastback roof, short boot.
    name: "sedan",
    softArch: true, // PLAYER-19 TRAFFIC v3
    softRoof: true,
    length: 4.88,
    width: 1.84,
    wheel: 0.335,
    axles: [-1.365, 1.46],
    sill: [
      [-2.44, 0.42],
      [-2.2, 0.27],
      [-1.8, 0.2],
      [1.85, 0.2],
      [2.25, 0.25],
      [2.44, 0.34],
    ],
    deck: [
      [-2.44, 0.86],
      [-2.3, 0.99],
      [-2.0, 1.02],
      [-1.3, 1.0],
      [1.0, 0.97],
      [1.5, 0.92],
      [2.1, 0.83],
      [2.36, 0.76],
      [2.44, 0.66],
    ],
    plan: [
      [-2.44, 0.84],
      [-2.3, 0.96],
      [-1.9, 1.0],
      [1.7, 1.0],
      [2.2, 0.96],
      [2.36, 0.9],
      [2.44, 0.8],
    ],
    glass: {
      x0: -1.78,
      x1: -1.0,
      x3: 0.35,
      x4: 1.15,
      roof: 1.45,
      roofRear: 1.42,
      tumble: 0.79,
      side: [
        [-1.78, -1.0, "P"],
        [-1.32, -0.72, "G"],
        [-0.16, -0.15, "B"],
        [-0.06, -0.05, "G"],
        [1.03, 0.28, "A"],
        [1.15, 0.35],
      ],
    },
    front: "modern",
    rim: "alloy",
    paints: MODERN_PAINTS,
    taxi: 0.1,
    weight: 38,
  },
  {
    // Hybrid hatchback: one wedge from the bonnet to a high, cut-off tail.
    name: "hybrid",
    softArch: true, // PLAYER-19 TRAFFIC v3
    softRoof: true,
    length: 4.54,
    width: 1.76,
    wheel: 0.32,
    axles: [-1.36, 1.34],
    sill: [
      [-2.27, 0.45],
      [-2.1, 0.28],
      [-1.75, 0.19],
      [1.7, 0.19],
      [2.1, 0.24],
      [2.27, 0.34],
    ],
    deck: [
      [-2.27, 0.98],
      [-2.2, 1.05],
      [-1.9, 1.04],
      [-1.2, 1.0],
      [0.6, 0.97],
      [1.2, 0.92],
      [1.9, 0.83],
      [2.2, 0.75],
      [2.27, 0.66],
    ],
    plan: [
      [-2.27, 0.86],
      [-2.12, 0.97],
      [-1.8, 1.0],
      [1.6, 1.0],
      [2.1, 0.95],
      [2.27, 0.78],
    ],
    glass: {
      x0: -2.17,
      x1: -0.95,
      x3: 0.15,
      x4: 1.45,
      roof: 1.49,
      roofRear: 1.4,
      tumble: 0.72,
      side: [
        [-2.17, -0.95, "B"],
        [-2.0, -0.92, "G"],
        [-1.35, -0.8, "P"],
        [-1.12, -0.7, "G"],
        [-0.15, -0.2, "B"],
        [-0.04, -0.12, "G"],
        [1.3, 0.08, "A"],
        [1.45, 0.15],
      ],
    },
    front: "wedge",
    rim: "alloy",
    paints: MODERN_PAINTS,
    taxi: 0.32,
    weight: 22,
  },
  {
    // Large body-on-frame SUV: tall flanks, upright glass, D-pillar.
    name: "suv",
    length: 4.95,
    width: 1.97,
    wheel: 0.39,
    axles: [-1.305, 1.545],
    sill: [
      [-2.475, 0.55],
      [-2.3, 0.42],
      [-1.9, 0.36],
      [1.95, 0.36],
      [2.35, 0.42],
      [2.475, 0.52],
    ],
    deck: [
      [-2.475, 1.08],
      [-2.4, 1.16],
      [-1.8, 1.18],
      [0.9, 1.16],
      [1.6, 1.12],
      [2.3, 1.04],
      [2.475, 0.96],
    ],
    plan: [
      [-2.475, 0.9],
      [-2.35, 0.98],
      [-1.9, 1.0],
      [1.9, 1.0],
      [2.35, 0.97],
      [2.475, 0.88],
    ],
    glass: {
      x0: -2.38,
      x1: -2.15,
      x3: 0.45,
      x4: 1.3,
      roof: 1.88,
      tumble: 0.82,
      side: [
        [-2.38, -2.15, "P"],
        [-2.05, -1.95, "G"],
        [-1.4, -1.4, "B"],
        [-1.28, -1.3, "G"],
        [-0.18, -0.2, "B"],
        [-0.06, -0.1, "G"],
        [1.18, 0.38, "A"],
        [1.3, 0.45],
      ],
    },
    front: "suv",
    rim: "alloy",
    rails: true,
    paints: MODERN_PAINTS,
    taxi: 0,
    weight: 20,
  },
  {
    // Boxy Soviet sedan: flat panels, thin pillars, chrome bumpers and grille.
    name: "boxy",
    length: 4.145,
    width: 1.62,
    wheel: 0.3,
    axles: [-1.18, 1.24],
    sill: [
      [-2.07, 0.4],
      [-1.98, 0.28],
      [-1.6, 0.24],
      [1.6, 0.24],
      [1.98, 0.28],
      [2.07, 0.4],
    ],
    deck: [
      [-2.07, 0.86],
      [-1.98, 0.92],
      [-1.2, 0.94],
      [0.9, 0.93],
      [1.9, 0.87],
      [2.07, 0.82],
    ],
    plan: [
      [-2.07, 0.93],
      [-1.95, 1.0],
      [1.95, 1.0],
      [2.07, 0.94],
    ],
    glass: {
      x0: -1.3,
      x1: -0.84,
      x3: 0.45,
      x4: 0.92,
      roof: 1.44,
      tumble: 0.86,
      side: [
        [-1.3, -0.84, "P"],
        [-1.06, -0.72, "G"],
        [-0.06, -0.06, "P"],
        [0.04, 0.03, "G"],
        [0.85, 0.4, "A"],
        [0.92, 0.45],
      ],
    },
    front: "soviet",
    rim: "steel",
    paints: SOVIET_PAINTS,
    taxi: 0,
    weight: 12,
  },
  {
    // Short Soviet 4x4: two boxes, tall wheels, round lamps, three doors.
    name: "fourbyfour",
    length: 3.74,
    width: 1.68,
    wheel: 0.355,
    axles: [-1.07, 1.13],
    sill: [
      [-1.87, 0.5],
      [-1.78, 0.4],
      [-1.45, 0.36],
      [1.4, 0.36],
      [1.75, 0.42],
      [1.87, 0.5],
    ],
    deck: [
      [-1.87, 1.0],
      [-1.8, 1.04],
      [0.6, 1.04],
      [1.75, 0.98],
      [1.87, 0.92],
    ],
    plan: [
      [-1.87, 0.94],
      [-1.75, 1.0],
      [1.75, 1.0],
      [1.87, 0.94],
    ],
    glass: {
      x0: -1.82,
      x1: -1.7,
      x3: 0.42,
      x4: 0.88,
      roof: 1.64,
      tumble: 0.86,
      side: [
        [-1.82, -1.7, "P"],
        [-1.6, -1.55, "G"],
        [-0.55, -0.55, "P"],
        [-0.42, -0.45, "G"],
        [0.82, 0.38, "A"],
        [0.88, 0.42],
      ],
    },
    front: "round",
    rim: "steel",
    paints: SOVIET_PAINTS,
    taxi: 0,
    weight: 10,
  },
];

// Vertex finishes: [paint share, roughness, metalness, flag]. Paint takes the
// instance colour; everything else keeps its vertex colour on every car.
// Flag 1 marks the taxi sign (hidden on other cars), 2 the ground shadow
// patch (hidden while a car is airborne or off its wheels).
const PAINT = [1, 0.32, 0.45, 0],
  GLASS = [0, 0.1, 0.25, 0], // partly metallic so the glass mirrors the sky
  RUBBER = [0, 0.92, 0, 0],
  ALLOY = [0, 0.3, 0.6, 0],
  STEEL = [0, 0.5, 0.4, 0],
  CHROME = [0, 0.12, 1, 0],
  PLASTIC = [0, 0.7, 0, 0],
  LENS = [0, 0.15, 0, 0],
  SIGN = [0, 0.45, 0, 1],
  PATCH = [0, 1, 0, 2];
const WHITE = [1, 1, 1],
  GLASS_TINT = [0.06, 0.07, 0.08],
  BLACK = [0.025, 0.026, 0.028],
  TYRE = [0.03, 0.03, 0.032],
  RIM = [0.62, 0.63, 0.64],
  RIM_GAP = [0.05, 0.05, 0.055],
  RIM_STEEL = [0.36, 0.37, 0.38],
  CHROME_TINT = [0.8, 0.81, 0.82],
  ARCH = [0.01, 0.01, 0.011],
  UNDER = [0.018, 0.018, 0.02],
  HEAD = [0.85, 0.86, 0.84],
  TAIL = [0.42, 0.015, 0.012],
  AMBER = [0.6, 0.22, 0.02],
  GRILLE = [0.03, 0.032, 0.035],
  PLATE = [0.7, 0.7, 0.68],
  TAXI_YELLOW = [0.92, 0.6, 0.02];

// Thrown cars: fixed-step rigid boxes, so every peer integrates the same
// flight whatever its frame rate.
const FLY = 32,
  STEP = 1 / 120,
  GRAVITY = 9.81,
  SETTLE_TIME = 0.35,
  MAX_FLIGHT = 5,
  CELL = 4, // surface grid, metres
  CRUSH_FIRST = 0.6,
  CRUSH_TIME = 0.22,
  SHADOW_ONLY = 1e9; // a draw range start past any geometry: three skips the draw

export function parkCars(
  scene,
  data,
  { reach = 160, blocked = () => false } = {},
) {
  const random = seeded(SEED);
  const spots = placeCars(data, reach, blocked, random);
  // Development check: no parked footprint may touch the ring carriageway.
  const ring = ringRoad(data);
  const ringViolations = spots.filter((s) =>
    onRing(ring, s.x, s.z, s.yaw, MODELS[s.model]),
  ).length;
  if (import.meta.env?.DEV && ringViolations)
    console.error(`parked-cars: ${ringViolations} parked cars on the ring road`);
  const material = carMaterial(),
    depthMaterial = carDepthMaterial();
  const shapes = MODELS.map(shapeOf);
  const meshes = [],
    slots = [];
  const m = new T.Matrix4(),
    q = new T.Quaternion(),
    q2 = new T.Quaternion(),
    e = new T.Euler(),
    at = new T.Vector3(),
    v = new T.Vector3(),
    up = new T.Vector3(0, 1, 0),
    one = new T.Vector3(1, 1, 1),
    color = new T.Color();

  // Each model has a near mesh (full detail) and a far one (block car). A
  // car sits in one of them; s.mesh, s.i and s.state say where.
  const lods = [];
  function lodMesh(geometry, size, name) {
    // Per car: taxi sign, crush amount, dent seed, off its wheels.
    geometry.setAttribute(
      "carState",
      new T.InstancedBufferAttribute(new Float32Array(size * 4), 4),
    );
    const mesh = new T.InstancedMesh(geometry, material, size);
    mesh.customDepthMaterial = depthMaterial;
    mesh.name = name;
    mesh.setColorAt(0, color.setHex(0xffffff));
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    return mesh;
  }
  MODELS.forEach((model, k) => {
    const mine = spots.filter((s) => s.model === k);
    if (!mine.length) return;
    const mesh = lodMesh(
        withShadowBlock(carGeometry(model, shapes[k]), shadowCarGeometry(model, shapes[k])),
        mine.length,
        "parked-" + model.name,
      ),
      far = lodMesh(
        farCarGeometry(model, shapes[k]),
        mine.length,
        "parked-" + model.name + "-far",
      );
    // The shadow pass (top tier only) draws the block at the front of the
    // near geometry; the colour pass skips it.
    mesh.onBeforeShadow = (renderer, object, camera, shadowCamera, geometry) =>
      geometry.setDrawRange(0, geometry.userData.shadow);
    mesh.onAfterShadow = (renderer, object, camera, shadowCamera, geometry) =>
      geometry.setDrawRange(geometry.userData.shadow, Infinity);
    const state = mesh.geometry.attributes.carState;
    const lod = { near: mesh, far, list: [] };
    lods.push(lod);
    mine.forEach((s, i) => {
      const quat = new T.Quaternion().setFromEuler(e.set(0, s.yaw, 0));
      m.compose(at.set(s.x, 0, s.z), quat, one);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, color.setHex(s.paint));
      const seed = hash(s.x, s.z);
      state.setXYZW(i, s.taxi ? 1 : 0, 0, seed, 0);
      lod.list.push(slots.length);
      slots.push({
        mesh,
        state,
        i,
        k,
        taxi: s.taxi,
        view: 1, // 0 not drawn, 1 near mesh, 2 far mesh
        shape: shapes[k],
        home: { x: s.x, z: s.z, yaw: s.yaw },
        // Footprint centre, heading, origin and pose; these change when a
        // car is thrown.
        x: s.x,
        z: s.z,
        fx: Math.cos(s.yaw),
        fz: -Math.sin(s.yaw),
        ox: s.x,
        oy: 0,
        oz: s.z,
        q: quat,
        rest: 0, // 0 on its wheels, 1 on its roof, 2 on its side
        paint: s.paint,
        seed,
        crushed: false,
        // Peer sync: the pose before the crush (to undo one the host never
        // had), when this peer crushed it, and whether the host turned down
        // this peer's own crush of it this round.
        before: { ox: s.x, oy: 0, oz: s.z, q: quat.clone() },
        crushedAt: 0,
        veto: false,
        fly: -1,
        cells: [],
      });
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    // Thrown cars leave their bays; leave room so the mesh is not culled.
    mesh.boundingSphere.radius += 25;
    far.boundingSphere = mesh.boundingSphere.clone();
    far.count = 0;
    far.visible = false;
    scene.add(mesh, far);
    meshes.push(mesh, far);
  });

  // ---------------------------------------------------------------- shadow
  // Every near car's shadow in one draw: one model's shadow block, scaled per
  // instance to each model's block, with the car's matrix and crush state.
  // Drawn only in the shadow pass (an empty colour-pass draw range makes three
  // skip it). The near meshes themselves no longer cast; the arena turns this
  // one on with them on the top tier.
  const blockBox = (geometry) => {
    const p = geometry.attributes.position,
      n = geometry.userData.shadow ?? p.count,
      box = new T.Box3();
    for (let i = 0; i < n; i++) box.expandByPoint(v.fromBufferAttribute(p, i));
    return box.getSize(new T.Vector3());
  };
  const castShadows = { on: false };
  let shadowAll = null;
  if (lods.length) {
    const baseK = slots[lods[0].list[0]].k,
      shape = shadowCarGeometry(MODELS[baseK], shapes[baseK]),
      baseSize = blockBox(shape);
    shape.setAttribute(
      "carState",
      new T.InstancedBufferAttribute(new Float32Array(slots.length * 4), 4),
    );
    shape.setDrawRange(SHADOW_ONLY, 0);
    for (const lod of lods) {
      const size = blockBox(lod.near.geometry);
      lod.shadowScale = new T.Matrix4().makeScale(
        size.x / baseSize.x,
        size.y / baseSize.y,
        size.z / baseSize.z,
      );
    }
    shadowAll = new T.InstancedMesh(shape, material, slots.length);
    shadowAll.customDepthMaterial = depthMaterial;
    shadowAll.name = "parked-shadow";
    shadowAll.receiveShadow = false;
    shadowAll.castShadow = false;
    shadowAll.count = 0;
    shadowAll.frustumCulled = false;
    shadowAll.onBeforeRender = (renderer, scene, camera, geometry) =>
      geometry.setDrawRange(SHADOW_ONLY, 0);
    shadowAll.onBeforeShadow = (renderer, object, camera, shadowCamera, geometry) =>
      geometry.setDrawRange(0, Infinity);
    shadowAll.onAfterShadow = (renderer, object, camera, shadowCamera, geometry) =>
      geometry.setDrawRange(SHADOW_ONLY, 0);
    scene.add(shadowAll);
  }
  const shadowMatrix = new T.Matrix4();
  function syncShadow() {
    if (!shadowAll) return;
    shadowAll.castShadow = castShadows.on;
    if (!castShadows.on) return;
    const out = shadowAll.geometry.attributes.carState;
    let n = 0;
    for (const lod of lods) {
      const near = lod.near,
        state = near.geometry.attributes.carState;
      if (!near.visible) continue;
      for (let i = 0; i < near.count; i++, n++) {
        near.getMatrixAt(i, shadowMatrix);
        shadowAll.setMatrixAt(n, shadowMatrix.multiply(lod.shadowScale));
        out.setXYZW(n, state.getX(i), state.getY(i), state.getZ(i), state.getW(i));
      }
    }
    shadowAll.count = n;
    shadowAll.instanceMatrix.needsUpdate = true;
    out.needsUpdate = true;
  }

  // ------------------------------------------------------------------- LOD
  // Rewrites a car's matrix, colour and state where it now sits.
  function writeSlot(s) {
    if (s.fly >= 0) writeFlying(s.fly);
    else writePose(s);
    s.mesh.setColorAt(
      s.i,
      color.setHex(s.paint).multiplyScalar(s.crushed ? 0.55 : 1),
    );
    s.state.setXYZW(
      s.i,
      s.taxi ? 1 : 0,
      s.crushed ? (s.k ?? 1) : 0,
      s.seed,
      s.fly >= 0 || s.rest !== 0 ? 1 : 0,
    );
  }
  const frustum = new T.Frustum(),
    viewProjection = new T.Matrix4(),
    ball = new T.Sphere();
  // Sorts every car into the near mesh, the far mesh or neither. Buffers are
  // rewritten only for models whose sorting changed. A car that is not drawn
  // keeps a slot past the near mesh's count, so crush() and friends can
  // still write to it.
  function relod(camera, renderer) {
    const e = camera.matrixWorld.elements,
      height = renderer.domElement.clientHeight || 800,
      perMetre =
        (height * camera.zoom) / (2 * Math.tan((camera.fov * Math.PI) / 360));
    viewProjection.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    frustum.setFromProjectionMatrix(viewProjection);
    for (const lod of lods) {
      let changed = false;
      for (const n of lod.list) {
        const s = slots[n];
        let view = 1;
        // Airborne cars move faster than the sort; keep them drawn in full.
        if (s.fly < 0) {
          ball.center.set(s.x, 0.8, s.z);
          ball.radius = s.shape.length / 2 + VIEW_MARGIN;
          if (!frustum.intersectsSphere(ball)) view = 0;
          else {
            const d = Math.hypot(s.x - e[12], 0.8 - e[13], s.z - e[14]),
              far = (s.shape.length * perMetre) / FAR_PIXELS;
            view = d > (s.view === 2 ? far * 0.9 : far) ? 2 : 1;
          }
        }
        if (view !== s.view) {
          s.view = view;
          changed = true;
        }
      }
      if (!changed) continue;
      let near = 0,
        far = 0;
      for (const n of lod.list) {
        const s = slots[n];
        if (s.view === 0) continue;
        s.mesh = s.view === 2 ? lod.far : lod.near;
        s.i = s.view === 2 ? far++ : near++;
        s.state = s.mesh.geometry.attributes.carState;
        writeSlot(s);
      }
      let spare = near;
      for (const n of lod.list) {
        const s = slots[n];
        if (s.view !== 0) continue;
        s.mesh = lod.near;
        s.i = spare++;
        s.state = s.mesh.geometry.attributes.carState;
        writeSlot(s);
      }
      for (const [mesh, count] of [
        [lod.near, near],
        [lod.far, far],
      ]) {
        mesh.count = count;
        mesh.visible = count > 0;
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor.needsUpdate = true;
        mesh.geometry.attributes.carState.needsUpdate = true;
      }
    }
  }
  // Runs before the scene is culled and uploaded, with this frame's camera,
  // so a car never draws from a stale slot.
  const chained = scene.onBeforeRender;
  scene.onBeforeRender = function (renderer, sc, camera, target) {
    chained.call(this, renderer, sc, camera, target);
    if (camera?.isPerspectiveCamera) {
      relod(camera, renderer);
      // After the LOD pick and before the shadow pass, so the shadow batch
      // holds exactly this frame's near cars.
      syncShadow();
    }
  };

  // ------------------------------------------------------------ surface grid
  const cells = new Map();
  const cellKey = (i, j) => i * 4096 + j;
  function footprint(s) {
    const sh = s.shape;
    return [sh.length / 2, s.rest === 2 ? sh.height / 2 : sh.width / 2];
  }
  function gridAdd(n) {
    const s = slots[n],
      [hl, hw] = footprint(s),
      r = Math.hypot(hl, hw);
    for (
      let i = Math.floor((s.x - r) / CELL);
      i <= Math.floor((s.x + r) / CELL);
      i++
    )
      for (
        let j = Math.floor((s.z - r) / CELL);
        j <= Math.floor((s.z + r) / CELL);
        j++
      ) {
        const key = cellKey(i, j);
        let list = cells.get(key);
        if (!list) cells.set(key, (list = []));
        list.push(n);
        s.cells.push(key);
      }
  }
  function gridRemove(n) {
    const s = slots[n];
    for (const key of s.cells) {
      const list = cells.get(key),
        at = list.indexOf(n);
      if (at >= 0) list.splice(at, 1);
    }
    s.cells.length = 0;
  }
  slots.forEach((_, n) => gridAdd(n));

  // Top of whatever car stands at (x, z), in metres; 0 where there is none.
  // Cars in flight are not in the grid.
  function surfaceAt(x, z) {
    const list = cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return 0;
    let top = 0;
    for (let n = 0; n < list.length; n++) {
      const s = slots[list[n]],
        dx = x - s.x,
        dz = z - s.z,
        lx = dx * s.fx + dz * s.fz,
        lz = -dx * s.fz + dz * s.fx,
        [hl, hw] = footprint(s);
      if (Math.abs(lx) > hl || Math.abs(lz) > hw) continue;
      const sh = s.shape;
      let h;
      if (s.rest === 0) {
        h = sh.topAt(lx);
        if (s.crushed) h = crushY(lx, h, lz / hw, s.seed);
      } else if (s.rest === 1) {
        // Upside down: the floor pan is the top.
        h = s.crushed ? s.oy - 0.25 : sh.height - 0.22;
      } else h = sh.width * (s.crushed ? 1.04 : 1);
      if (h > top) top = h;
    }
    return top;
  }

  function writePose(s) {
    m.compose(at.set(s.ox, s.oy, s.oz), s.q, one);
    s.mesh.setMatrixAt(s.i, m);
  }
  function setPose(s, ox, oy, oz, quat) {
    s.ox = ox;
    s.oy = oy;
    s.oz = oz;
    s.q.copy(quat);
    // Footprint centre: the body's middle, dropped to the ground.
    v.set(0, s.shape.height / 2, 0).applyQuaternion(quat);
    s.x = ox + v.x;
    s.z = oz + v.z;
    v.set(1, 0, 0).applyQuaternion(quat);
    const flat = Math.hypot(v.x, v.z),
      l = flat === 0 ? 1 : flat;
    s.fx = v.x / l;
    s.fz = v.z / l;
  }

  // ------------------------------------------------------------------ crush
  // Flattens every car on the ground within radius. Returns the indices of
  // the cars newly crushed (an empty array when none). The tilt and dent
  // come from the car's position, so every peer sees the same wreck.
  // Cars still folding after a crush (see fold()).
  const yielding = [];
  // A car the host turned down (see applyCrushed()) is left to the host.
  function crush(x, z, radius) {
    return crushWhere(
      (s) => !s.veto && (s.x - x) ** 2 + (s.z - z) ** 2 <= radius * radius,
    );
  }
  function crushWhere(test) {
    const hit = [],
      touched = new Set();
    for (let n = 0; n < slots.length; n++) {
      const s = slots[n];
      if (s.crushed || s.fly >= 0) continue;
      if (!test(s, n)) continue;
      s.crushed = true;
      s.crushedAt = performance.now();
      s.before.ox = s.ox;
      s.before.oy = s.oy;
      s.before.oz = s.oz;
      s.before.q.copy(s.q);
      const h = s.seed;
      q2.setFromEuler(
        e.set(
          (h - 0.5) * 0.12,
          (hash(s.z, s.x) - 0.5) * 0.18,
          (hash(h, s.x) - 0.5) * 0.1,
        ),
      );
      q.copy(s.q).multiply(q2);
      let oy = s.oy;
      if (s.rest === 1) oy = crushY(0, s.shape.height, 0, s.seed) + 0.02;
      else if (s.rest === 2) oy = s.oy + s.shape.width * 0.03;
      else oy = 0.02;
      setPose(s, s.ox, oy, s.oz, q);
      writePose(s);
      // The shell gives way over a fifth of a second: most of it on the
      // frame the foot lands, the rest as the roof and pillars fold.
      s.k = CRUSH_FIRST;
      s.age = 0;
      if (!yielding.includes(s)) yielding.push(s);
      s.state.setY(s.i, s.k);
      s.mesh.setColorAt(s.i, color.setHex(s.paint).multiplyScalar(0.55));
      touched.add(s.mesh);
      hit.push(n);
    }
    for (const mesh of touched) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
      mesh.geometry.attributes.carState.needsUpdate = true;
    }
    return hit;
  }

  // ------------------------------------------------------------------- kick
  // Flight state, one row per airborne car. Nothing is allocated per frame.
  const P = new Float32Array(FLY * 3), // centre of mass
    V = new Float32Array(FLY * 3),
    W = new Float32Array(FLY * 3), // angular velocity, world axes
    Q = new Float32Array(FLY * 4),
    Q0 = new Float32Array(FLY * 4), // settle: from
    Q1 = new Float32Array(FLY * 4), // settle: to
    E = new Float32Array(FLY * 3), // box half extents
    Y01 = new Float32Array(FLY * 2), // settle: centre height from, to
    SETTLE = new Float32Array(FLY), // < 0 while flying
    AGE = new Float32Array(FLY),
    REST = new Int8Array(FLY),
    SLOT = new Int32Array(FLY);
  const meshDirty = new Uint8Array(meshes.length);
  let flying = 0,
    clock = 0;
  // Walls: the same test the layout used, cached on a 2 m grid, minus the
  // open stone oval, which thrown cars may land on.
  const wallCache = new Map();
  function wall(x, z) {
    const i = Math.floor(x / 2),
      j = Math.floor(z / 2),
      key = cellKey(i, j);
    let w = wallCache.get(key);
    if (w === undefined) {
      const cx = i * 2 + 1,
        cz = j * 2 + 1;
      w = stadiumDistance(cx, cz) > 1.5 && blocked(cx, cz, 0.4);
      wallCache.set(key, w);
    }
    return w;
  }

  // Throws the cars within radius that are still on their wheels and
  // uncrushed: away from (x, z) and up, tumbling. Deterministic from
  // (x, z, strength) and each car's index. Returns how many took off.
  function kick(x, z, radius, strength = 1) {
    const salt =
      (Math.round(x * 100) * 73856093) ^
      (Math.round(z * 100) * 19349663) ^
      (Math.round(strength * 1000) * 83492791);
    let count = 0;
    for (let n = 0; n < slots.length && flying < FLY; n++) {
      const s = slots[n];
      if (s.crushed || s.fly >= 0) continue;
      const dx = s.x - x,
        dz = s.z - z,
        d = Math.hypot(dx, dz);
      if (d > radius) continue;
      const power = strength * (1 - d / radius);
      if (power < 0.06) continue;
      const r1 = rnd(n, 1, salt),
        r2 = rnd(n, 2, salt),
        r3 = rnd(n, 3, salt),
        r4 = rnd(n, 4, salt),
        r5 = rnd(n, 5, salt);
      let ux = dx / d,
        uz = dz / d;
      if (!(d > 0.01)) {
        ux = Math.cos(r5 * 6.283);
        uz = Math.sin(r5 * 6.283);
      }
      const j = flying++,
        sh = s.shape;
      gridRemove(n);
      SLOT[j] = n;
      s.fly = j;
      // Centre of mass from the current pose.
      v.set(0, sh.height / 2, 0).applyQuaternion(s.q);
      P[j * 3] = s.ox + v.x;
      P[j * 3 + 1] = s.oy + v.y + 0.02;
      P[j * 3 + 2] = s.oz + v.z;
      const hs = power * (4 + 5 * r1),
        vy = power * (6 + 4 * r2);
      V[j * 3] = ux * hs;
      V[j * 3 + 1] = vy;
      V[j * 3 + 2] = uz * hs;
      // Tip away from the blast (axis up x out), plus some yaw and roll.
      const spin = power * (3 + 6 * r3);
      W[j * 3] = uz * spin + (r5 - 0.5) * 2 * power;
      W[j * 3 + 1] = (r4 - 0.5) * 5 * power;
      W[j * 3 + 2] = -ux * spin + (r1 - 0.5) * 2 * power;
      Q[j * 4] = s.q.x;
      Q[j * 4 + 1] = s.q.y;
      Q[j * 4 + 2] = s.q.z;
      Q[j * 4 + 3] = s.q.w;
      E[j * 3] = sh.length / 2;
      E[j * 3 + 1] = sh.height / 2;
      E[j * 3 + 2] = sh.width / 2;
      SETTLE[j] = -1;
      AGE[j] = 0;
      s.state.setW(s.i, 1);
      s.mesh.geometry.attributes.carState.needsUpdate = true;
      count++;
    }
    return count;
  }

  function stepCar(j) {
    const p = j * 3,
      o = j * 4;
    let qx = Q[o],
      qy = Q[o + 1],
      qz = Q[o + 2],
      qw = Q[o + 3];
    if (SETTLE[j] < 0) {
      V[p + 1] -= GRAVITY * STEP;
      const px = P[p],
        pz = P[p + 2];
      P[p] += V[p] * STEP;
      P[p + 1] += V[p + 1] * STEP;
      P[p + 2] += V[p + 2] * STEP;
      if (wall(P[p], P[p + 2]) && !wall(px, pz)) {
        P[p] = px;
        P[p + 2] = pz;
        V[p] *= -0.3;
        V[p + 2] *= -0.3;
      }
      // dq/dt = 0.5 * (w, 0) * q
      const wx = W[p],
        wy = W[p + 1],
        wz = W[p + 2],
        hh = 0.5 * STEP;
      const nx = qx + hh * (wx * qw + wy * qz - wz * qy),
        ny = qy + hh * (wy * qw + wz * qx - wx * qz),
        nz = qz + hh * (wz * qw + wx * qy - wy * qx),
        nw = qw + hh * (-wx * qx - wy * qy - wz * qz),
        l = Math.hypot(nx, ny, nz, nw);
      qx = nx / l;
      qy = ny / l;
      qz = nz / l;
      qw = nw / l;
      // Lowest corner of the box: world up seen in body axes (row 1 of R).
      const r10 = 2 * (qx * qy + qw * qz),
        r11 = 1 - 2 * (qx * qx + qz * qz),
        r12 = 2 * (qy * qz - qw * qx);
      const reach =
        Math.abs(r10) * E[p] +
        Math.abs(r11) * E[p + 1] +
        Math.abs(r12) * E[p + 2];
      let contact = false;
      if (P[p + 1] < reach) {
        P[p + 1] = reach;
        contact = true;
        if (V[p + 1] < 0) {
          V[p + 1] *= -0.3;
          V[p] *= 0.7;
          V[p + 2] *= 0.7;
          W[p] *= 0.62;
          W[p + 1] *= 0.62;
          W[p + 2] *= 0.62;
        }
      }
      AGE[j] += STEP;
      const speed = V[p] ** 2 + V[p + 1] ** 2 + V[p + 2] ** 2,
        turn = W[p] ** 2 + W[p + 1] ** 2 + W[p + 2] ** 2;
      if ((contact && speed < 1.2 && turn < 2.5) || AGE[j] > MAX_FLIGHT) {
        // Settle on the wheels, the roof or a side, whichever faces down
        // most; a car on its nose or tail falls onto the nearer of those.
        const k = Math.abs(r11) >= Math.abs(r12) ? 1 : 2,
          sign = (k === 1 ? r11 : r12) >= 0 ? 1 : -1;
        q.set(qx, qy, qz, qw);
        // The chosen body axis, in world space.
        if (k === 1) v.set(0, sign, 0);
        else v.set(0, 0, sign);
        v.applyQuaternion(q);
        q2.setFromUnitVectors(v, up).multiply(q);
        Q0[o] = qx;
        Q0[o + 1] = qy;
        Q0[o + 2] = qz;
        Q0[o + 3] = qw;
        Q1[o] = q2.x;
        Q1[o + 1] = q2.y;
        Q1[o + 2] = q2.z;
        Q1[o + 3] = q2.w;
        Y01[j * 2] = P[p + 1];
        Y01[j * 2 + 1] = k === 1 ? E[p + 1] : E[p + 2];
        REST[j] = k === 2 ? 2 : sign > 0 ? 0 : 1;
        SETTLE[j] = 0;
      }
    } else {
      SETTLE[j] += STEP;
      const a = Math.min(1, SETTLE[j] / SETTLE_TIME),
        s = a * a * (3 - 2 * a);
      q.set(Q0[o], Q0[o + 1], Q0[o + 2], Q0[o + 3]);
      q2.set(Q1[o], Q1[o + 1], Q1[o + 2], Q1[o + 3]);
      q.slerp(q2, s);
      qx = q.x;
      qy = q.y;
      qz = q.z;
      qw = q.w;
      P[p + 1] = Y01[j * 2] + (Y01[j * 2 + 1] - Y01[j * 2]) * s;
      P[p] += V[p] * STEP * (1 - a);
      P[p + 2] += V[p + 2] * STEP * (1 - a);
    }
    Q[o] = qx;
    Q[o + 1] = qy;
    Q[o + 2] = qz;
    Q[o + 3] = qw;
  }

  // The instance matrix puts the model origin (ground under its middle)
  // half a body height below the centre of mass, along the body's up axis.
  function writeFlying(j) {
    const s = slots[SLOT[j]],
      o = j * 4,
      p = j * 3;
    q.set(Q[o], Q[o + 1], Q[o + 2], Q[o + 3]);
    v.set(0, -s.shape.height / 2, 0).applyQuaternion(q);
    m.compose(at.set(P[p] + v.x, P[p + 1] + v.y, P[p + 2] + v.z), q, one);
    s.mesh.setMatrixAt(s.i, m);
    meshDirty[meshes.indexOf(s.mesh)] = 1;
  }

  function land(j) {
    const n = SLOT[j],
      s = slots[n],
      o = j * 4,
      p = j * 3;
    q.set(Q1[o], Q1[o + 1], Q1[o + 2], Q1[o + 3]);
    v.set(0, -s.shape.height / 2, 0).applyQuaternion(q);
    s.rest = REST[j];
    setPose(s, P[p] + v.x, P[p + 1] + v.y, P[p + 2] + v.z, q);
    writePose(s);
    meshDirty[meshes.indexOf(s.mesh)] = 1;
    s.fly = -1;
    s.state.setW(s.i, s.rest === 0 ? 0 : 1);
    s.mesh.geometry.attributes.carState.needsUpdate = true;
    gridAdd(n);
    dropFlight(j);
  }
  // Removes flight row j, swapping the last flight into it.
  function dropFlight(j) {
    const last = --flying;
    if (j !== last) {
      for (const [a, w] of [
        [P, 3],
        [V, 3],
        [W, 3],
        [E, 3],
        [Q, 4],
        [Q0, 4],
        [Q1, 4],
        [Y01, 2],
      ])
        a.copyWithin(j * w, last * w, last * w + w);
      SETTLE[j] = SETTLE[last];
      AGE[j] = AGE[last];
      REST[j] = REST[last];
      SLOT[j] = SLOT[last];
      slots[SLOT[j]].fly = j;
    }
  }

  // Advances thrown cars. A no-op while nothing is in the air.
  function fold(dt) {
    for (let j = yielding.length - 1; j >= 0; j--) {
      const s = yielding[j];
      if (!s.crushed) {
        yielding.splice(j, 1);
        continue;
      }
      s.age += Math.min(dt, 0.1);
      const u = Math.min(1, s.age / CRUSH_TIME);
      s.k = CRUSH_FIRST + (1 - CRUSH_FIRST) * (1 - (1 - u) ** 3);
      s.state.setY(s.i, s.k);
      s.state.needsUpdate = true;
      if (u >= 1) {
        s.k = 1;
        yielding.splice(j, 1);
      }
    }
  }
  function update(dt) {
    fold(dt);
    if (flying === 0) {
      clock = 0;
      return;
    }
    clock += Math.min(dt, 0.1);
    while (clock >= STEP && flying > 0) {
      clock -= STEP;
      for (let j = flying - 1; j >= 0; j--) {
        stepCar(j);
        if (SETTLE[j] >= SETTLE_TIME) land(j);
      }
    }
    for (let j = 0; j < flying; j++) writeFlying(j);
    for (let k = 0; k < meshes.length; k++)
      if (meshDirty[k]) {
        meshes[k].instanceMatrix.needsUpdate = true;
        meshDirty[k] = 0;
      }
  }

  function reset() {
    const touched = new Set();
    flying = 0;
    clock = 0;
    for (let n = 0; n < slots.length; n++) {
      const s = slots[n];
      s.veto = false;
      const moved =
        s.rest !== 0 || s.ox !== s.home.x || s.oz !== s.home.z || s.fly >= 0;
      if (!s.crushed && !moved && s.oy === 0) continue;
      if (s.fly < 0) gridRemove(n);
      s.fly = -1;
      s.crushed = false;
      s.rest = 0;
      setPose(
        s,
        s.home.x,
        0,
        s.home.z,
        q.setFromEuler(e.set(0, s.home.yaw, 0)),
      );
      writePose(s);
      s.mesh.setColorAt(s.i, color.setHex(s.paint));
      s.state.setY(s.i, 0);
      s.state.setW(s.i, 0);
      gridAdd(n);
      touched.add(s.mesh);
    }
    for (const mesh of touched) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
      mesh.geometry.attributes.carState.needsUpdate = true;
    }
  }

  // ------------------------------------------------------------ peer sync
  // Feet crush cars on each peer's own frames, so two peers can briefly
  // disagree on which cars a footfall caught. The host is the authority: it
  // sends its crushed set (a hex bitset by car index; the placement is
  // seeded, so indices match) and a guest crushes whatever it is missing, the
  // same way a foot would. A car still in the air on the guest is taken on a
  // later snapshot. A guest's own crush stands as a prediction for GRACE ms,
  // long enough for the host's confirming snapshot to arrive; if the host
  // still has the car whole by then, the guest puts it back exactly as it
  // was and leaves that car to the host for the rest of the round.
  const GRACE = 700;
  function crushedSet() {
    const bits = new Uint8Array(Math.ceil(slots.length / 8));
    slots.forEach((s, n) => {
      if (s.crushed) bits[n >> 3] |= 1 << (n & 7);
    });
    let hex = "";
    for (const b of bits) hex += b.toString(16).padStart(2, "0");
    return hex;
  }
  function applyCrushed(hex) {
    if (typeof hex !== "string" || hex.length !== Math.ceil(slots.length / 8) * 2)
      return [];
    const wanted = (n) => {
      const byte = parseInt(hex.substr((n >> 3) * 2, 2), 16);
      return byte > 0 && (byte & (1 << (n & 7))) !== 0;
    };
    // Undo this peer's crushes the host has not confirmed in time.
    const now = performance.now(),
      touched = new Set();
    for (let n = 0; n < slots.length; n++) {
      const s = slots[n];
      if (!s.crushed || wanted(n) || now - s.crushedAt < GRACE) continue;
      s.crushed = false;
      s.veto = true;
      s.k = 0;
      const b = s.before;
      setPose(s, b.ox, b.oy, b.oz, b.q);
      writePose(s);
      s.mesh.setColorAt(s.i, color.setHex(s.paint));
      s.state.setY(s.i, 0);
      touched.add(s.mesh);
    }
    for (const mesh of touched) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
      mesh.geometry.attributes.carState.needsUpdate = true;
    }
    // A car the host crushed in its bay may have been thrown here by a stomp
    // because this peer had not crushed it yet. Its pose before the throw is
    // still in the slot, so call the flight off and put it back there.
    for (let n = 0; n < slots.length; n++) {
      const s = slots[n];
      if (s.fly < 0 || s.crushed || !wanted(n)) continue;
      dropFlight(s.fly);
      s.fly = -1;
      writePose(s);
      meshDirty[meshes.indexOf(s.mesh)] = 1;
      s.state.setW(s.i, s.rest === 0 ? 0 : 1);
      s.mesh.geometry.attributes.carState.needsUpdate = true;
      gridAdd(n);
    }
    for (let k = 0; k < meshes.length; k++)
      if (meshDirty[k]) {
        meshes[k].instanceMatrix.needsUpdate = true;
        meshDirty[k] = 0;
      }
    return crushWhere((s, n) => wanted(n));
  }

  const api = {
    crush,
    // Effects (Request 6): where car n stands, for debris at a fresh crush.
    carAt: (n) => {
      const s = slots[n];
      return s && { x: s.ox, y: s.oy, z: s.oz, h: s.shape.height };
    },
    crushedSet,
    applyCrushed,
    kick,
    update,
    reset,
    surfaceAt,
    meshes,
    // The top tier sets this; the one shadow batch then casts for every near car.
    set castShadow(on) {
      castShadows.on = on;
    },
    count: slots.length,
    // Parked footprints on the ring carriageway; must be 0.
    ringViolations,
  };
  // Development handle: the arena does not expose this module.
  for (const mesh of meshes) mesh.userData.parkedCars = api;
  current = api;
  return api;
}

// The car park in play (the arena builds one), for the network code in
// game.js, which does not import the arena's instance directly.
let current = null;
export const crushedCars = () => current?.crushedSet() ?? "";
export const applyCrushedCars = (hex) => current?.applyCrushed(hex) ?? [];

// The crushed height of a body point, as crushCar() in the shader: the lower
// body squashes a little, the upper body a lot, and the roof dents deepest
// around a spot that depends on the car. z is the share of the half-width.
function crushY(x, y, z, seed) {
  const low = 0.5;
  let out = y < low ? y * 0.9 : low * 0.9 + (y - low) * 0.32;
  const d = Math.max(0, 1 - Math.abs(x - (seed - 0.5) * 1.4) / 1.9);
  const t = Math.min(1, Math.max(0, (y - 0.62) / 0.48)),
    roof = t * t * (3 - 2 * t);
  out -= 0.28 * roof * d * d * (1 - 0.5 * Math.min(1, Math.abs(z)));
  return Math.max(out, 0.05);
}

// ---------------------------------------------------------------- placement

function placeCars(data, reach, blocked, random) {
  const roads = streetSegments(data, reach);
  const junctions = junctionPoints(roads);
  const ring = ringRoad(data);
  const taken = new Grid(8);
  const spots = [];
  const pick = picker(MODELS.map((m) => m.weight)),
    paints = MODELS.map((m) => picker(m.paints.map((p) => p[1])));

  function tryCar(x, z, yaw, k) {
    if (spots.length >= LIMIT || Math.hypot(x, z) > reach) return false;
    const model = MODELS[k],
      fx = Math.cos(yaw),
      fz = -Math.sin(yaw); // local +x (the nose) in world space
    if (onRing(ring, x, z, yaw, model)) return false;
    const reachAlong = model.length / 2 - 0.9;
    // Three overlapping discs cover the long footprint better than one big one.
    for (const t of [-reachAlong, 0, reachAlong])
      if (blocked(x + fx * t, z + fz * t, model.width / 2 + 0.25)) return false;
    const box = {
      x,
      z,
      fx,
      fz,
      hl: model.length / 2 + 0.1,
      hw: model.width / 2 + 0.12,
    };
    if (taken.near(x, z).some((o) => overlap(o, box))) return false;
    taken.add(x, z, box);
    const paint = model.paints[paints[k](random)][0];
    // App taxis are private cars with a yellow roof sign.
    const taxi = model.taxi > 0 && random() < model.taxi;
    spots.push({ x, z, yaw, model: k, paint, taxi });
    return true;
  }

  // The ring round the oval is a live carriageway with no parking (owner,
  // Request 12): every car parks at a side-street kerb. Kerbside parallel
  // parking on both sides of every street. Candidates are collected first and
  // filled nearest first, so the budget goes to the streets players see most.
  const kerb = [];
  for (const s of roads) {
    if (s.w < MIN_STREET) continue;
    const offset = s.w / 2 - KERB_IN;
    for (const side of [-1, 1]) {
      // Each side keeps its own phase so the two kerbs do not mirror.
      for (let t = 3 + random() * KERB_STEP; t < s.length - 3; t += KERB_STEP) {
        if (random() < KERB_EMPTY) continue;
        const k = pick(random);
        const cx = s.ax + s.dx * t - s.dz * offset * side,
          cz = s.az + s.dz * t + s.dx * offset * side;
        if (stadiumDistance(cx, cz) < ENTRANCE_CLEAR) continue;
        if (
          junctions.some(
            (j) => (j.x - cx) ** 2 + (j.z - cz) ** 2 < JUNCTION_CLEAR ** 2,
          )
        )
          continue;
        if (onOtherRoad(roads, s.road, cx, cz)) continue;
        // Cars face the traffic on their side; a few are parked the wrong way.
        const flip = side > 0 !== random() < 0.1;
        const yaw =
          Math.atan2(-s.dz, s.dx) +
          (flip ? Math.PI : 0) +
          (random() - 0.5) * 0.03;
        kerb.push([cx, cz, yaw, k]);
      }
    }
  }
  kerb.sort((a, b) => a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2);
  for (const [x, z, yaw, k] of kerb) tryCar(x, z, yaw, k);
  return spots;
}

function streetSegments(data, reach) {
  const out = [];
  data.roads.forEach((road, index) => {
    for (let i = 0; i + 3 < road.p.length; i += 2) {
      const ax = road.p[i],
        az = road.p[i + 1],
        bx = road.p[i + 2],
        bz = road.p[i + 3],
        length = Math.hypot(bx - ax, bz - az);
      if (length < 1 || segmentDistance(0, 0, ax, az, bx, bz) > reach + 10)
        continue;
      out.push({
        road: index,
        w: road.w,
        ax,
        az,
        bx,
        bz,
        length,
        dx: (bx - ax) / length,
        dz: (bz - az) / length,
        end: i + 4 >= road.p.length,
        first: i === 0,
      });
    }
  });
  return out;
}

// Where two roads cross or one ends on another.
function junctionPoints(roads) {
  const out = [];
  for (let i = 0; i < roads.length; i++) {
    const a = roads[i];
    for (let j = i + 1; j < roads.length; j++) {
      const b = roads[j];
      if (a.road === b.road) continue;
      const p = intersect(a, b);
      if (p) out.push({ x: p[0], z: p[1] });
    }
    // A road that stops on another road's carriageway joins it there,
    // unless it simply carries straight on as the next piece of the street.
    for (const [x, z, isEnd] of [
      [a.ax, a.az, a.first],
      [a.bx, a.bz, a.end],
    ]) {
      if (!isEnd) continue;
      for (const b of roads)
        if (
          b.road !== a.road &&
          segmentDistance(x, z, b.ax, b.az, b.bx, b.bz) < b.w / 2 + 2 &&
          Math.abs(a.dx * b.dx + a.dz * b.dz) < 0.94
        )
          out.push({ x, z });
    }
  }
  return out;
}

function onOtherRoad(roads, own, x, z) {
  for (const s of roads)
    if (
      s.road !== own &&
      segmentDistance(x, z, s.ax, s.az, s.bx, s.bz) < s.w / 2 + 1.2
    )
      return true;
  return false;
}

// Height of the paving at (x, z): the stone oval stands 7 cm proud of the
// road (city.js caps it at 0.07); everything else is at 0.
export const OVAL_TOP = 0.07;
export const pavingAt = (x, z) => (stadiumDistance(x, z) <= 0 ? OVAL_TOP : 0);

function stadiumDistance(x, z) {
  const dx = x - OVAL.x,
    dz = z - OVAL.z;
  const along = dx * OVAL.ax + dz * OVAL.az,
    side = dx * OVAL.az - dz * OVAL.ax;
  const end = Math.max(-OVAL.straight, Math.min(OVAL.straight, along));
  return Math.hypot(along - end, side) - OVAL.halfWidth;
}

// The ring carriageway round the oval: the loop of map roads whose every
// point lies within RING_BAND of the oval's edge. Each piece is drawn as a
// ribbon of its width with round joins (ribbon() in city.js), so a point is
// on the carriageway where it is within w / 2 of a piece's centreline.
// `outer` is the ring's outer edge as a distance from the oval, bends
// included: distance to the oval is convex, so along each piece it peaks at
// an end point.
function ringRoad(data) {
  const pieces = [];
  let outer = 0;
  for (const road of data.roads) {
    if (road.w < MIN_STREET) continue;
    let inside = true;
    for (let i = 0; i < road.p.length && inside; i += 2)
      inside = stadiumDistance(road.p[i], road.p[i + 1]) < RING_BAND;
    if (!inside) continue;
    for (let i = 0; i < road.p.length; i += 2)
      outer = Math.max(outer, stadiumDistance(road.p[i], road.p[i + 1]) + road.w / 2);
    for (let i = 0; i + 3 < road.p.length; i += 2)
      pieces.push({
        ax: road.p[i],
        az: road.p[i + 1],
        bx: road.p[i + 2],
        bz: road.p[i + 3],
        r: road.w / 2,
      });
  }
  return { pieces, outer };
}

// True where a car's whole footprint, grown by RING_MARGIN, touches the ring
// carriageway: any of its four corners inside the ring's outer edge, or any
// ring piece's ribbon reaching into the rectangle.
function onRing(ring, x, z, yaw, model) {
  const fx = Math.cos(yaw),
    fz = -Math.sin(yaw),
    hl = model.length / 2 + RING_MARGIN,
    hw = model.width / 2 + RING_MARGIN;
  const corners = [
    [hl, hw],
    [hl, -hw],
    [-hl, -hw],
    [-hl, hw],
  ].map(([u, v]) => [x + fx * u - fz * v, z + fz * u + fx * v]);
  if (corners.some(([cx, cz]) => stadiumDistance(cx, cz) < ring.outer))
    return true;
  const edges = corners.map(([ax, az], i) => {
    const [bx, bz] = corners[(i + 1) % 4];
    return { ax, az, bx, bz };
  });
  const inBox = (px, pz) => {
    const dx = px - x,
      dz = pz - z;
    return (
      Math.abs(dx * fx + dz * fz) <= hl && Math.abs(-dx * fz + dz * fx) <= hw
    );
  };
  for (const s of ring.pieces) {
    if (inBox(s.ax, s.az) || inBox(s.bx, s.bz)) return true;
    if (edges.some((e) => intersect(e, s))) return true;
    // Apart: the gap is from a corner to the centreline or from a
    // centreline end to an edge.
    let gap = Infinity;
    for (const [cx, cz] of corners)
      gap = Math.min(gap, segmentDistance(cx, cz, s.ax, s.az, s.bx, s.bz));
    for (const e of edges)
      gap = Math.min(
        gap,
        segmentDistance(s.ax, s.az, e.ax, e.az, e.bx, e.bz),
        segmentDistance(s.bx, s.bz, e.ax, e.az, e.bx, e.bz),
      );
    if (gap < s.r) return true;
  }
  return false;
}

// Separating-axis test for two parked-car rectangles.
function overlap(a, b) {
  for (const [ax, az] of [
    [a.fx, a.fz],
    [-a.fz, a.fx],
    [b.fx, b.fz],
    [-b.fz, b.fx],
  ]) {
    const extent = (o) =>
      o.hl * Math.abs(o.fx * ax + o.fz * az) +
      o.hw * Math.abs(-o.fz * ax + o.fx * az);
    if (Math.abs((b.x - a.x) * ax + (b.z - a.z) * az) > extent(a) + extent(b))
      return false;
  }
  return true;
}

class Grid {
  constructor(size) {
    this.size = size;
    this.cells = new Map();
  }
  key(i, j) {
    return i * 4096 + j;
  }
  add(x, z, item) {
    const k = this.key(Math.floor(x / this.size), Math.floor(z / this.size));
    if (!this.cells.has(k)) this.cells.set(k, []);
    this.cells.get(k).push(item);
  }
  near(x, z) {
    const i = Math.floor(x / this.size),
      j = Math.floor(z / this.size),
      out = [];
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++)
        out.push(...(this.cells.get(this.key(i + di, j + dj)) ?? []));
    return out;
  }
}

function intersect(a, b) {
  const rx = a.bx - a.ax,
    rz = a.bz - a.az,
    sx = b.bx - b.ax,
    sz = b.bz - b.az,
    d = rx * sz - rz * sx;
  if (Math.abs(d) < 1e-9) return null;
  const t = ((b.ax - a.ax) * sz - (b.az - a.az) * sx) / d,
    u = ((b.ax - a.ax) * rz - (b.az - a.az) * rx) / d;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1
    ? [a.ax + rx * t, a.az + rz * t]
    : null;
}

function segmentDistance(px, pz, ax, az, bx, bz) {
  const dx = bx - ax,
    dz = bz - az,
    l = dx * dx + dz * dz;
  const t = l
    ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l))
    : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function picker(weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  return (random) => {
    let r = random() * total;
    for (let i = 0; i < weights.length; i++)
      if ((r -= weights[i]) < 0) return i;
    return weights.length - 1;
  };
}

function hash(a, b) {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// Integer hash to [0, 1): the same on every machine, unlike sin().
function rnd(a, b, c) {
  let h =
    Math.imul(a | 0, 0x9e3779b1) ^
    Math.imul(b | 0, 0x85ebca77) ^
    Math.imul(c | 0, 0xc2b2ae3d);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// ---------------------------------------------------------------- material

// Shared by the colour and the shadow pass: hides the taxi sign on other
// cars and the ground patch on cars off their wheels, and caves crushed cars
// in (see crushY()).
const VERTEX_COMMON = /* glsl */ `
attribute vec4 surface;
attribute vec4 carState;
vec3 crushCar(vec3 p, float k, float seed) {
  float low = 0.5;
  float y = p.y < low ? p.y * (1.0 - 0.1 * k)
                      : low * (1.0 - 0.1 * k) + (p.y - low) * (1.0 - 0.68 * k);
  float d = clamp(1.0 - abs(p.x - (seed - 0.5) * 1.4) / 1.9, 0.0, 1.0);
  float roof = smoothstep(0.62, 1.1, p.y);
  y -= k * 0.28 * roof * d * d * (1.0 - 0.5 * min(1.0, abs(p.z) / 0.9));
  // Buckled panels.
  y += k * 0.04 * step(low, p.y) * sin(p.x * 11.0 + p.z * 7.0 + seed * 30.0);
  float bulge = smoothstep(0.1, 0.55, p.y) * (1.0 - smoothstep(0.6, 1.2, p.y));
  float splay = 1.0 + k * (0.04 + 0.08 * bulge + 0.03 * sin(p.x * 3.1 + seed * 6.0));
  return vec3(p.x * (1.0 + 0.03 * k), max(y, 0.05 * k + p.y * (1.0 - k)), p.z * splay);
}`;
const VERTEX_BEGIN = /* glsl */ `#include <begin_vertex>
  if ((surface.w > 0.5 && surface.w < 1.5 && carState.x < 0.5) ||
      (surface.w > 1.5 && carState.w > 0.5))
    transformed = vec3(0.0, 0.6, 0.0);
  if (carState.y > 0.0) transformed = crushCar(transformed, carState.y, carState.z);`;

// One material for every car. The "surface" attribute carries paint share,
// roughness and metalness per vertex, so glass, tyres, chrome and paint each
// get their own finish without extra draw calls.
function carMaterial() {
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    metalness: 1,
  });
  material.onBeforeCompile = (shader) => {
    // Only painted vertices take the instance colour, so lamps, glass and
    // tyres stay true on a black car.
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vSurface;\nvarying float vCrush;" +
          VERTEX_COMMON,
      )
      .replace(
        "#include <color_vertex>",
        `#include <color_vertex>
#ifdef USE_INSTANCING_COLOR
  vColor.xyz = color.xyz * mix(vec3(1.0), instanceColor.xyz, surface.x);
#endif
  vSurface = surface.xyz;
  vCrush = carState.y;`,
      )
      // Crumpled panels: wobble the normals of crushed cars.
      .replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>
  if (carState.y > 0.0)
    objectNormal = normalize(objectNormal + carState.y * 0.5 * vec3(
      sin(position.x * 9.0 + position.z * 5.0 + carState.z * 20.0),
      0.4 * sin(position.x * 13.0),
      cos(position.x * 7.0 - position.y * 11.0)));`,
      )
      .replace("#include <begin_vertex>", VERTEX_BEGIN);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vSurface;\nvarying float vCrush;",
      )
      // Crushed glass goes milky: shattered safety glass.
      .replace(
        "#include <roughnessmap_fragment>",
        "float roughnessFactor = vSurface.y + vCrush * 0.55 * step(vSurface.y, 0.12) * step(vSurface.x, 0.01);",
      )
      .replace(
        "#include <metalnessmap_fragment>",
        "float metalnessFactor = vSurface.z;",
      );
  };
  material.customProgramCacheKey = () => "parked-cars-2";
  return material;
}

// Shadows follow the same crush and hidden parts.
function carDepthMaterial() {
  const material = new T.MeshDepthMaterial();
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>" + VERTEX_COMMON)
      .replace("#include <begin_vertex>", VERTEX_BEGIN);
  };
  material.customProgramCacheKey = () => "parked-cars-depth";
  return material;
}

// ---------------------------------------------------------------- geometry

// Collects triangles with flat or smoothed normals. Every face is turned to
// face away from a reference point, so winding never has to be tracked by hand.
function writer() {
  const position = [],
    normal = [],
    color = [],
    surface = [];
  const v = new T.Vector3(),
    w = new T.Vector3(),
    n = new T.Vector3();
  function faceNormal(a, b, c) {
    v.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    w.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    return n.crossVectors(v, w);
  }
  function facing(a, b, c, ref) {
    const f = faceNormal(a, b, c);
    const cx = (a[0] + b[0] + c[0]) / 3 - ref[0],
      cy = (a[1] + b[1] + c[1]) / 3 - ref[1],
      cz = (a[2] + b[2] + c[2]) / 3 - ref[2];
    return f.x * cx + f.y * cy + f.z * cz >= 0;
  }
  function push(p, nn, col, fin) {
    position.push(p[0], p[1], p[2]);
    normal.push(nn[0], nn[1], nn[2]);
    color.push(col[0], col[1], col[2]);
    surface.push(fin[0], fin[1], fin[2], fin[3]);
  }
  const api = {
    // col is one colour, or three (one per corner).
    tri(a, b, c, ref, col, fin) {
      if (faceNormal(a, b, c).lengthSq() < 1e-12) return;
      let [ca, cb, cc] = Array.isArray(col[0]) ? col : [col, col, col];
      if (!facing(a, b, c, ref)) [b, c, cb, cc] = [c, b, cc, cb];
      const f = faceNormal(a, b, c).normalize();
      const nn = [f.x, f.y, f.z];
      push(a, nn, ca, fin);
      push(b, nn, cb, fin);
      push(c, nn, cc, fin);
    },
    quad(a, b, c, d, ref, col, fin) {
      api.tri(a, b, c, ref, col, fin);
      api.tri(a, c, d, ref, col, fin);
    },
    // A smooth sheet through rows of points; cols(i, j) and fins(i, j) give
    // each vertex its colour and finish.
    sheet(rows, ref, cols, fins) {
      const normals = rows.map((r) => r.map(() => [0, 0, 0]));
      const faces = [];
      for (let i = 0; i + 1 < rows.length; i++)
        for (let j = 0; j + 1 < rows[i].length; j++)
          for (const t of [
            [
              [i, j],
              [i + 1, j],
              [i + 1, j + 1],
            ],
            [
              [i, j],
              [i + 1, j + 1],
              [i, j + 1],
            ],
          ]) {
            let [a, b, c] = t;
            const pa = rows[a[0]][a[1]],
              pb = rows[b[0]][b[1]],
              pc = rows[c[0]][c[1]];
            if (faceNormal(pa, pb, pc).lengthSq() < 1e-10) continue;
            if (!facing(pa, pb, pc, ref(pa, pb, pc))) [b, c] = [c, b];
            const f = faceNormal(
              rows[a[0]][a[1]],
              rows[b[0]][b[1]],
              rows[c[0]][c[1]],
            );
            for (const [x, y] of [a, b, c]) {
              normals[x][y][0] += f.x;
              normals[x][y][1] += f.y;
              normals[x][y][2] += f.z;
            }
            faces.push([a, b, c]);
          }
      for (const face of faces)
        for (const [x, y] of face) {
          const nn = normals[x][y],
            length = Math.hypot(nn[0], nn[1], nn[2]),
            l = length === 0 ? 1 : length;
          push(
            rows[x][y],
            [nn[0] / l, nn[1] / l, nn[2] / l],
            cols(x, y),
            fins(x, y),
          );
        }
    },
    count: () => position.length / 9,
    build() {
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(position, 3));
      g.setAttribute("normal", new T.Float32BufferAttribute(normal, 3));
      g.setAttribute("color", new T.Float32BufferAttribute(color, 3));
      g.setAttribute("surface", new T.Float32BufferAttribute(surface, 4));
      g.computeBoundingSphere();
      return g;
    },
  };
  return api;
}

function polyline(points, x) {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 0; i + 1 < points.length; i++) {
    const [x0, y0] = points[i],
      [x1, y1] = points[i + 1];
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return points[points.length - 1][1];
}

// Body stations and the body's height and width at any x. Stations sit at
// the ends, just inside them (to round the corners in plan) and four per
// wheel arch, where the sill climbs round the tyre.
function shapeOf(model) {
  const L2 = model.length / 2,
    W = model.width / 2,
    r = model.wheel,
    R = r * 1.17;
  const st = [];
  const station = (x, arch) => {
    const yb = polyline(model.sill, x),
      yt = polyline(model.deck, x),
      hw = polyline(model.plan, x) * W;
    st.push({ x, yb: arch ?? yb, base: yb, yt, hw });
  };
  station(-L2);
  station(-L2 + 0.12);
  // PLAYER-19 TRAFFIC v3: softArch models follow the arch's circle with
  // six stations instead of a trapezoid.
  const archSteps = model.softArch
    ? [[-1.02, null], [-0.9, 0.46], [-0.66, 0.77], [-0.3, 0.97], [0.3, 0.97], [0.66, 0.77], [0.9, 0.46], [1.02, null]]
    : [[-1.02, null], [-0.52, 0.93], [0.52, 0.93], [1.02, null]];
  for (const ax of model.axles)
    for (const [f, lift] of archSteps)
      station(ax + f * R, lift === null ? undefined : r + R * lift);
  station(L2 - 0.12);
  station(L2);
  const archTop = r + R * 0.93;
  // The belt (the widest line of the flank) clears the arches.
  for (const s of st)
    s.belt = Math.min(
      s.yt - 0.1,
      Math.max(s.base + (s.yt - s.base) * 0.5, archTop + 0.05),
    );
  const at = (x) => {
    for (let i = 0; i + 1 < st.length; i++) {
      const a = st[i],
        b = st[i + 1];
      if (x <= b.x || i + 2 === st.length) {
        const t = Math.max(0, Math.min(1, (x - a.x) / (b.x - a.x)));
        return {
          yt: a.yt + (b.yt - a.yt) * t,
          hw: a.hw + (b.hw - a.hw) * t,
          base: a.base + (b.base - a.base) * t,
        };
      }
    }
  };
  const g = model.glass;
  // The roof may fall toward its rear edge (roofRear).
  const roofY = (x) => {
    const t = Math.max(0, Math.min(1, (x - g.x1) / (g.x3 - g.x1)));
    return (g.roofRear ?? g.roof) + (g.roof - (g.roofRear ?? g.roof)) * t;
  };
  // Highest point of the car along its length, for feet standing on it.
  function topAt(x) {
    const deck = at(x).yt;
    if (x <= g.x0 || x >= g.x4) return deck;
    if (x < g.x1)
      return deck + ((roofY(g.x1) - at(g.x0).yt) * (x - g.x0)) / (g.x1 - g.x0);
    if (x > g.x3)
      return deck + ((g.roof - at(g.x4).yt) * (g.x4 - x)) / (g.x4 - g.x3);
    return roofY(x);
  }
  return {
    st,
    at,
    topAt,
    roofY,
    R,
    length: model.length,
    width: model.width,
    height: g.roof,
  };
}

// The far car: lower body as a five-bay block that follows the deck line, a
// glasshouse of four panes and a roof, square tyres and the ground patch.
// About 60 triangles against the near car's 360.
function farCarGeometry(model, shape) {
  const out = writer();
  const { at, roofY } = shape,
    g = model.glass,
    L2 = model.length / 2,
    W = model.width / 2,
    r = model.wheel;
  const xs = [-L2, -L2 + 0.12, g.x0, g.x4, L2 - 0.12, L2].sort((a, b) => a - b);
  const rows = xs.map((x) => {
    const s = at(x);
    return [
      [x, s.base, s.hw * 0.94],
      [x, s.yt, s.hw * 0.9],
      [x, s.yt, -s.hw * 0.9],
      [x, s.base, -s.hw * 0.94],
    ];
  });
  const shade = [0.45, 1, 1, 0.45];
  for (const from of [0, 1, 2])
    out.sheet(
      rows.map((row) => row.slice(from, from + 2)),
      (a, b, c) => [(a[0] + b[0] + c[0]) / 3, 0.55, 0],
      (i, j) => WHITE.map((c) => c * shade[from + j]),
      () => PAINT,
    );
  const inside = [0, 0.6, 0];
  for (const row of [rows[0], rows[rows.length - 1]]) {
    out.tri(row[0], row[1], row[2], inside, [0.9, 0.9, 0.9], PAINT);
    out.tri(row[0], row[2], row[3], inside, [0.9, 0.9, 0.9], PAINT);
  }
  const first = rows[0],
    last = rows[rows.length - 1];
  out.quad(first[0], last[0], last[3], first[3], [0, 2, 0], UNDER, RUBBER);
  const sx = L2 - 0.05;
  out.quad(
    [-sx, 0.012, W],
    [sx, 0.012, W],
    [sx, 0.012, -W],
    [-sx, 0.012, -W],
    [0, -1, 0],
    UNDER,
    PATCH,
  );
  // Lamps and a dark bumper on both ends, so the block still reads as a car.
  for (const end of [-1, 1]) {
    const x = end * (L2 + 0.006),
      s0 = at(end * L2),
      top = s0.yt - 0.03,
      lampCol = end > 0 ? HEAD : TAIL;
    for (const side of [-1, 1])
      out.quad(
        [x, top - 0.13, side * s0.hw * 0.5],
        [x, top - 0.13, side * s0.hw * 0.86],
        [x, top, side * s0.hw * 0.86],
        [x, top, side * s0.hw * 0.5],
        [0, top - 0.06, side * s0.hw * 0.68],
        lampCol,
        LENS,
      );
    out.quad(
      [x, s0.base, s0.hw * 0.9],
      [x, s0.base, -s0.hw * 0.9],
      [x, s0.base + 0.14, -s0.hw * 0.9],
      [x, s0.base + 0.14, s0.hw * 0.9],
      [0, s0.base + 0.07, 0],
      BLACK,
      PLASTIC,
    );
  }
  const foot = (x, side) => [x, at(x).yt + 0.004, side * at(x).hw * 0.86];
  const roof = (x, side) => [x, roofY(x), side * at(x).hw * g.tumble];
  const gref = [(g.x1 + g.x3) / 2, at((g.x1 + g.x3) / 2).yt - 0.2, 0];
  out.quad(roof(g.x1, 1), roof(g.x3, 1), roof(g.x3, -1), roof(g.x1, -1), gref, WHITE, PAINT);
  out.quad(foot(g.x4, 1), roof(g.x3, 1), roof(g.x3, -1), foot(g.x4, -1), gref, GLASS_TINT, GLASS);
  out.quad(foot(g.x0, 1), roof(g.x1, 1), roof(g.x1, -1), foot(g.x0, -1), gref, GLASS_TINT, GLASS);
  for (const side of [-1, 1])
    out.quad(foot(g.x0, side), foot(g.x4, side), roof(g.x3, side), roof(g.x1, side), gref, GLASS_TINT, GLASS);
  for (const ax of model.axles)
    for (const side of [-1, 1]) {
      const z = side * at(ax).hw * 0.95,
        h = r * 0.9;
      out.quad(
        [ax - h, r - h, z],
        [ax + h, r - h, z],
        [ax + h, r + h, z],
        [ax - h, r + h, z],
        [ax, r, 0],
        TYRE,
        RUBBER,
      );
    }
  return out.build();
}

// The shadow caster of a near car: body and glasshouse as a 44-triangle
// block, a few centimetres inside the skin so it never shades a lit panel.
function shadowCarGeometry(model, shape) {
  const out = writer();
  const { at, roofY } = shape,
    g = model.glass,
    L2 = model.length / 2 - 0.04;
  const xs = [-L2, -L2 + 0.12, g.x0, g.x4, L2 - 0.12, L2].sort((a, b) => a - b);
  const rows = xs.map((x) => {
    const s = at(x);
    return [
      [x, s.base + 0.03, s.hw * 0.9],
      [x, s.yt - 0.03, s.hw * 0.86],
      [x, s.yt - 0.03, -s.hw * 0.86],
      [x, s.base + 0.03, -s.hw * 0.9],
    ];
  });
  for (const from of [0, 1, 2])
    out.sheet(
      rows.map((row) => row.slice(from, from + 2)),
      (a, b, c) => [(a[0] + b[0] + c[0]) / 3, 0.55, 0],
      () => WHITE,
      () => PAINT,
    );
  for (const row of [rows[0], rows[rows.length - 1]]) {
    out.tri(row[0], row[1], row[2], [0, 0.6, 0], WHITE, PAINT);
    out.tri(row[0], row[2], row[3], [0, 0.6, 0], WHITE, PAINT);
  }
  const foot = (x, side) => [x, at(x).yt - 0.03, side * at(x).hw * 0.82];
  const roof = (x, side) => [x, roofY(x) - 0.04, side * at(x).hw * g.tumble * 0.94];
  const gref = [(g.x1 + g.x3) / 2, at((g.x1 + g.x3) / 2).yt - 0.2, 0];
  out.quad(roof(g.x1, 1), roof(g.x3, 1), roof(g.x3, -1), roof(g.x1, -1), gref, WHITE, PAINT);
  out.quad(foot(g.x4, 1), roof(g.x3, 1), roof(g.x3, -1), foot(g.x4, -1), gref, WHITE, PAINT);
  out.quad(foot(g.x0, 1), roof(g.x1, 1), roof(g.x1, -1), foot(g.x0, -1), gref, WHITE, PAINT);
  for (const side of [-1, 1])
    out.quad(foot(g.x0, side), foot(g.x4, side), roof(g.x3, side), roof(g.x1, side), gref, WHITE, PAINT);
  return out.build();
}

// Puts the shadow block in front of a car's triangles; the draw range starts
// after it, so only the shadow pass (which moves the range) sees the block.
function withShadowBlock(car, block) {
  const geometry = new T.BufferGeometry();
  for (const name of Object.keys(car.attributes)) {
    const a = block.attributes[name],
      b = car.attributes[name],
      data = new Float32Array(a.array.length + b.array.length);
    data.set(a.array);
    data.set(b.array, a.array.length);
    geometry.setAttribute(name, new T.BufferAttribute(data, b.itemSize));
  }
  geometry.userData.shadow = block.attributes.position.count;
  geometry.setDrawRange(geometry.userData.shadow, Infinity);
  geometry.computeBoundingSphere();
  car.dispose();
  block.dispose();
  return geometry;
}

// A car with its nose toward +x, standing on y = 0, centred on the origin.
function carGeometry(model, shape) {
  const out = writer();
  const { st, at, R, roofY } = shape,
    W = model.width / 2,
    r = model.wheel,
    g = model.glass;
  const inside = () => [0, 0.6, 0];

  // ---- Lower body: a loft through the stations. Each half-section runs
  // sill (tucked under), belt (widest), shoulder and deck edge; the deck
  // edges of both sides join across the bonnet and boot.
  function section(s) {
    const half = [
      [s.yb, s.hw * 0.94],
      [s.belt, s.hw],
      [s.yt - 0.055, s.hw * 0.975],
      [s.yt, s.hw * 0.86],
    ];
    return [
      ...half.map(([y, z]) => [s.x, y, z]),
      ...half.reverse().map(([y, z]) => [s.x, y, -z]),
    ];
  }
  const rows = st.map(section);
  // Darker near the sill: baked occlusion from the ground and the wheels.
  const shade = [0.4, 0.88, 1, 1, 1, 1, 0.88, 0.4];
  // Flanks and top are smoothed apart, so the shoulder keeps a crisp crease.
  for (const [from, to] of [
    [0, 3],
    [2, 6],
    [5, 8],
  ])
    out.sheet(
      rows.map((row) => row.slice(from, to)),
      (a, b, c) => [(a[0] + b[0] + c[0]) / 3, 0.55, 0],
      (i, j) => WHITE.map((c) => c * shade[from + j]),
      () => PAINT,
    );
  // Tail and nose panels.
  for (const row of [rows[0], rows[rows.length - 1]])
    for (let j = 1; j + 1 < row.length; j++)
      out.tri(row[0], row[j], row[j + 1], inside(), [0.9, 0.9, 0.9], PAINT);
  // Floor pan between the arches, so a car on its roof is not hollow, and a soft dark patch on
  // the ground that stands in for the shadow when shadows are off.
  const [rear, front] = model.axles,
    floorXs = [rear - R, front + R];
  for (let i = 0; i + 1 < floorXs.length; i++) {
    const a = floorXs[i],
      b = floorXs[i + 1],
      ya = at(a).base + 0.01,
      yb = at(b).base + 0.01,
      wa = at(a).hw * 0.92,
      wb = at(b).hw * 0.92;
    out.quad(
      [a, ya, wa],
      [b, yb, wb],
      [b, yb, -wb],
      [a, ya, -wa],
      [0, 2, 0],
      UNDER,
      RUBBER,
    );
  }
  const sx = model.length / 2 - 0.05;
  out.quad(
    [-sx, 0.012, W],
    [sx, 0.012, W],
    [sx, 0.012, -W],
    [-sx, 0.012, -W],
    [0, -1, 0],
    UNDER,
    PATCH,
  );

  // ---- Glasshouse. The side band leans in from the belt to the roof
  // (tumblehome); roof, windscreen and rear glass are bevelled at the edges.
  const footHw = (x) => at(x).hw * 0.86,
    footY = (x) => at(x).yt + 0.004,
    roofHw = (x) => at(x).hw * g.tumble;
  const belt = (x, side) => [x, footY(x), side * footHw(x)];
  const roofEdge = (x, side) => [x, roofY(x) - 0.035, side * roofHw(x)];
  const roofIn = (x, side) => [x, roofY(x), side * roofHw(x) * 0.62];
  const footIn = (x, side) => [x, footY(x) + 0.01, side * footHw(x) * 0.62];
  const gref = [(g.x1 + g.x3) / 2, footY((g.x1 + g.x3) / 2) - 0.2, 0];
  // PLAYER-19 TRAFFIC v3: softRoof models get a domed roof whose header
  // rounds down into the glass; the end rows match the plain roof exactly,
  // so the glass and side bands still meet it.
  if (model.softRoof) {
    const a = Math.min(0.2, (g.x3 - g.x1) * 0.16),
      xs = [g.x1, g.x1 + a, g.x3 - a, g.x3],
      lift = [0, 0.012, 0.028, 0.036];
    const row = (x, k, side, end) => {
      const e = roofEdge(x, side),
        i = roofIn(x, side);
      const t = [0, 0.45, 1, 1][k];
      const p = k === 3 ? [x, i[1], 0] : e.map((v, j) => v + (i[j] - v) * t);
      if (!end) p[1] += lift[k];
      return p;
    };
    for (let q = 0; q < 3; q++)
      for (const side of [-1, 1])
        for (let k = 0; k < 3; k++) {
          const xa = xs[q],
            xb = xs[q + 1],
            ea = q === 0,
            eb = q === 2;
          out.quad(row(xa, k, side, ea), row(xb, k, side, eb), row(xb, k + 1, side, eb), row(xa, k + 1, side, ea), gref, WHITE, PAINT);
        }
  } else {
  // Roof: two bevels and the crown.
  out.quad(
    roofIn(g.x1, 1),
    roofIn(g.x3, 1),
    roofIn(g.x3, -1),
    roofIn(g.x1, -1),
    gref,
    WHITE,
    PAINT,
  );
  for (const side of [-1, 1]) {
    out.quad(
      roofEdge(g.x1, side),
      roofEdge(g.x3, side),
      roofIn(g.x3, side),
      roofIn(g.x1, side),
      gref,
      WHITE,
      PAINT,
    );
  }
  }
  for (const side of [-1, 1]) {
    // Windscreen and rear glass, each in three panes that follow the bevel.
    out.quad(
      belt(g.x4, side),
      roofEdge(g.x3, side),
      roofIn(g.x3, side),
      footIn(g.x4, side),
      gref,
      GLASS_TINT,
      GLASS,
    );
    out.quad(
      belt(g.x0, side),
      roofEdge(g.x1, side),
      roofIn(g.x1, side),
      footIn(g.x0, side),
      gref,
      GLASS_TINT,
      GLASS,
    );
  }
  out.quad(
    footIn(g.x4, 1),
    roofIn(g.x3, 1),
    roofIn(g.x3, -1),
    footIn(g.x4, -1),
    gref,
    GLASS_TINT,
    GLASS,
  );
  out.quad(
    footIn(g.x0, 1),
    roofIn(g.x1, 1),
    roofIn(g.x1, -1),
    footIn(g.x0, -1),
    gref,
    GLASS_TINT,
    GLASS,
  );
  // Side band: pillars and windows between the breakpoints.
  const finishes = {
    P: [WHITE, PAINT],
    B: [BLACK, PLASTIC],
    G: [GLASS_TINT, GLASS],
    A:
      model.front === "soviet" || model.front === "round"
        ? [WHITE, PAINT]
        : [BLACK, PLASTIC],
  };
  for (const side of [-1, 1])
    for (let i = 0; i + 1 < g.side.length; i++) {
      const [b0, r0, kind] = g.side[i],
        [b1, r1] = g.side[i + 1],
        [col, fin] = finishes[kind];
      out.quad(
        belt(b0, side),
        belt(b1, side),
        roofEdge(r1, side),
        roofEdge(r0, side),
        gref,
        col,
        fin,
      );
    }
  // Roof rails.
  if (model.rails)
    for (const side of [-1, 1]) {
      const z0 = side * roofHw(0) * 0.8,
        z1 = side * roofHw(0) * 0.9,
        y = g.roof + 0.05;
      out.quad(
        [g.x1 + 0.1, y, z0],
        [g.x3 - 0.1, y, z0],
        [g.x3 - 0.1, y, z1],
        [g.x1 + 0.1, y, z1],
        [0, 0, 0],
        BLACK,
        PLASTIC,
      );
      out.quad(
        [g.x1 + 0.1, y, z1],
        [g.x3 - 0.1, y, z1],
        [g.x3 - 0.1, g.roof - 0.01, z1 + side * 0.01],
        [g.x1 + 0.1, g.roof - 0.01, z1 + side * 0.01],
        [0, 0, 0],
        BLACK,
        PLASTIC,
      );
    }

  // ---- Wheels: tread (the top is hidden in the arch), sidewall and a
  // spoked rim of alternating light and dark wedges; a dark liner fills the
  // arch above the tyre.
  // PLAYER-19 TRAFFIC: 12-sided wheels (6 soft spokes) read round up close;
  // "dark" rims are black with machined silver spokes.
  const N = 12,
    dark = model.rim === "dark",
    rimCol = model.rim === "steel" ? RIM_STEEL : dark ? RIM_GAP : RIM,
    gapCol = dark ? RIM : RIM_GAP,
    rimFin = model.rim === "steel" ? STEEL : ALLOY;
  for (const ax of model.axles)
    for (const side of [-1, 1]) {
      const hw = at(ax).hw,
        zo = side * hw * 0.95,
        zi = zo - side * 0.2,
        hub = [ax, r, side * (hw * 0.95 - 0.1)];
      const ring = (radius, z, turn = 0.5) =>
        Array.from({ length: N }, (_, k) => {
          const a = ((k + turn) / N) * Math.PI * 2;
          return [ax + Math.cos(a) * radius, r + Math.sin(a) * radius, z];
        });
      const outer = ring(r, zo),
        inner = ring(r, zi),
        rim = ring(r * 0.66, zo + side * 0.012, 0);
      for (let k = 0; k < N; k++) {
        const k2 = (k + 1) % N,
          mid = Math.sin(((k + 1) / N) * Math.PI * 2);
        if (mid < 0.1)
          out.quad(outer[k], outer[k2], inner[k2], inner[k], hub, TYRE, RUBBER);
      }
      const inward = [ax, r, zo - side];
      for (let k = 1; k + 1 < N; k++)
        out.tri(outer[0], outer[k], outer[k + 1], inward, TYRE, RUBBER);
      // PLAYER-19 TRAFFIC v2: a dark wheel well, a bright rim lip, five
      // separate spokes over real dark gaps and a hub cap.
      const steel = model.rim === "steel",
        spokeCol = steel ? RIM_STEEL : dark ? RIM : rimCol,
        lipCol = steel ? RIM_STEEL : dark ? [0.12, 0.12, 0.13] : rimCol,
        zz = (d) => zo + side * d;
      const well = ring(r * 0.68, zz(0.008), 0),
        lipIn = ring(r * 0.6, zz(0.013), 0),
        lipOut = ring(r * 0.69, zz(0.013), 0);
      for (let k = 1; k + 1 < N; k++) out.tri(well[0], well[k], well[k + 1], inward, RIM_GAP, rimFin);
      for (let k = 0; k < N; k++) {
        const k2 = (k + 1) % N;
        out.quad(lipIn[k], lipIn[k2], lipOut[k2], lipOut[k], inward, lipCol, rimFin);
      }
      const SP = steel ? 8 : 5,
        polar = (a, rad, d) => [ax + Math.cos(a) * rad, r + Math.sin(a) * rad, zz(d)];
      for (let k = 0; k < SP; k++) {
        const a = (k / SP) * Math.PI * 2 + 0.3,
          wIn = steel ? 0.3 : 0.26,
          wOut = steel ? 0.16 : 0.13,
          rIn = r * (steel ? 0.3 : 0.13),
          rOut = r * (steel ? 0.5 : 0.61);
        out.quad(polar(a - wIn, rIn, 0.017), polar(a + wIn, rIn, 0.017), polar(a + wOut, rOut, 0.015), polar(a - wOut, rOut, 0.015), inward, spokeCol, rimFin);
      }
      const hubR = r * (steel ? 0.3 : 0.15),
        hubP = Array.from({ length: 6 }, (_, k) => polar((k / 6) * Math.PI * 2, hubR, steel ? 0.03 : 0.02));
      for (let k = 1; k + 1 < 6; k++)
        out.tri(hubP[0], hubP[k], hubP[k + 1], inward, steel ? RIM_STEEL : dark ? [0.05, 0.05, 0.055] : CHROME_TINT.map((c) => c * 0.75), rimFin);
      // Dark rocker panel between the arches.
      const rx0 = rear + R * 1.02,
        rx1 = front - R * 1.02;
      if (ax === front) {
        const za = side * at(rx0).hw * 0.965,
          zb = side * at(rx1).hw * 0.965,
          ya = at(rx0).base,
          yb = at(rx1).base;
        out.quad(
          [rx0, ya + 0.005, za],
          [rx1, yb + 0.005, zb],
          [rx1, yb + (model.cladding ? 0.2 : 0.1), zb],
          [rx0, ya + (model.cladding ? 0.2 : 0.1), za],
          [0, 0.5, 0],
          BLACK,
          PLASTIC,
        );
      }
      // PLAYER-19 TRAFFIC: crossover cladding, a black band round the arch.
      if (model.cladding) {
        const M = 10;
        for (let k = 0; k < M; k++) {
          const a0 = (k / M) * Math.PI,
            a1 = ((k + 1) / M) * Math.PI;
          const pt = (a, rad) => {
            const x = ax + Math.cos(a) * rad;
            return [x, r + Math.sin(a) * rad, side * (at(x).hw * 0.985 + 0.006)];
          };
          out.quad(pt(a0, R * 1.005), pt(a1, R * 1.005), pt(a1, R * 1.005 + 0.09), pt(a0, R * 1.005 + 0.09), [ax, r, 0], BLACK, PLASTIC);
        }
      }
      const zl = side * hw * 0.8;
      // A rectangle behind the arch covers its whole half-circle.
      const RL = R * 1.05;
      out.quad(
        [ax - RL, r - 0.05, zl],
        [ax + RL, r - 0.05, zl],
        [ax + RL, r + RL, zl],
        [ax - RL, r + RL, zl],
        [ax, r, 0],
        ARCH,
        RUBBER,
      );
    }

  // ---- Lamps, grilles, bumpers and plates.
  const nose = st[st.length - 1],
    tail = st[0];
  // A rectangle on an end panel, both sides mirrored when z0 > 0.
  function onFace(cap, z0, z1, y0, y1, col, fin, mirror = true) {
    const dir = Math.sign(cap.x),
      x = cap.x + dir * 0.006,
      ref = [cap.x - dir, (y0 + y1) / 2, 0];
    for (const side of mirror ? [-1, 1] : [1])
      out.quad(
        [x, y0, side * z0],
        [x, y0, side * z1],
        [x, y1, side * z1],
        [x, y1, side * z0],
        ref,
        col,
        fin,
      );
  }
  // Modern clusters wrap from the end panel back onto the bonnet or boot,
  // so they read from the game camera above.
  function cluster(cap, next, zIn, zOut, drop, col) {
    const dir = Math.sign(cap.x),
      x = cap.x + dir * 0.006;
    for (const side of [-1, 1]) {
      const za = side * cap.hw * zIn,
        zb = side * cap.hw * zOut,
        zc = side * next.hw * zIn * 0.98,
        zd = side * next.hw * zOut * 0.98;
      out.quad(
        [x, cap.yt - drop, za],
        [x, cap.yt - drop, zb],
        [x, cap.yt + 0.004, zb],
        [x, cap.yt + 0.004, za],
        [cap.x - dir, 0.5, 0],
        col,
        LENS,
      );
      // PLAYER-19 TRAFFIC v2: the wrap over the bonnet or boot is a dark
      // lens with a slim lit edge, not a white slab.
      const f = 0.28,
        mx = x + (next.x - x) * f,
        my = cap.yt + 0.004 + (next.yt + 0.004 - cap.yt) * f,
        mzb = zb + (zd - zb) * f,
        mza = za + (zc - za) * f;
      out.quad(
        [x, cap.yt + 0.004, za],
        [x, cap.yt + 0.004, zb],
        [mx, my, mzb],
        [mx, my, mza],
        [cap.x - dir, -2, 0],
        col,
        LENS,
      );
      out.quad(
        [mx, my, mza],
        [mx, my, mzb],
        [next.x, next.yt + 0.008, zd],
        [next.x, next.yt + 0.008, zc],
        [cap.x - dir, -2, 0],
        col === HEAD ? [0.03, 0.032, 0.036] : [0.14, 0.01, 0.01],
        PLASTIC,
      );
    }
  }
  // A bumper bar standing proud of the end panel: face, top and ends.
  function bar(cap, y0, y1, depth, col, fin) {
    const dir = Math.sign(cap.x),
      x0 = cap.x - dir * 0.05,
      x1 = cap.x + dir * depth,
      z = cap.hw * 1.0,
      ref = [cap.x - dir * 0.3, (y0 + y1) / 2 - 0.05, 0];
    out.quad(
      [x1, y0, -z],
      [x1, y0, z],
      [x1, y1, z],
      [x1, y1, -z],
      ref,
      col,
      fin,
    );
    out.quad(
      [x0, y1, -z],
      [x1, y1, -z],
      [x1, y1, z],
      [x0, y1, z],
      ref,
      col,
      fin,
    );
    for (const side of [-1, 1])
      out.quad(
        [x0, y0, side * z],
        [x1, y0, side * z],
        [x1, y1, side * z],
        [x0, y1, side * z],
        ref,
        col,
        fin,
      );
  }
  const nb = nose.yb,
    nt = nose.yt,
    tb = tail.yb,
    tt = tail.yt;
  switch (model.front) {
    case "modern":
      cluster(nose, st[st.length - 2], 0.42, 0.88, 0.1, HEAD);
      cluster(tail, st[1], 0.4, 0.9, 0.14, TAIL);
      onFace(
        nose,
        0,
        nose.hw * 0.36,
        nt - 0.12,
        nt - 0.02,
        GRILLE,
        PLASTIC,
        false,
      );
      onFace(
        nose,
        0,
        nose.hw * 0.5,
        nb + 0.04,
        nb + 0.18,
        GRILLE,
        PLASTIC,
        false,
      );
      onFace(tail, 0, 0.26, tb + 0.12, tb + 0.23, PLATE, PLASTIC, false);
      break;
    case "wedge":
      cluster(nose, st[st.length - 2], 0.5, 0.92, 0.07, HEAD);
      cluster(tail, st[1], 0.28, 0.95, 0.12, TAIL);
      // The glass panel set in the tail under the spoiler.
      onFace(
        tail,
        0,
        tail.hw * 0.62,
        tt - 0.27,
        tt - 0.13,
        GLASS_TINT,
        GLASS,
        false,
      );
      onFace(
        nose,
        0,
        nose.hw * 0.55,
        nb + 0.03,
        nb + 0.16,
        GRILLE,
        PLASTIC,
        false,
      );
      onFace(tail, 0, 0.26, tb + 0.06, tb + 0.17, PLATE, PLASTIC, false);
      break;
    case "suv":
      cluster(nose, st[st.length - 2], 0.55, 0.92, 0.13, HEAD);
      cluster(tail, st[1], 0.62, 0.95, 0.24, TAIL);
      onFace(
        nose,
        0,
        nose.hw * 0.52,
        nt - 0.26,
        nt - 0.02,
        CHROME_TINT.map((c) => c * 0.35),
        CHROME,
        false,
      );
      bar(nose, nb - 0.02, nb + 0.12, 0.04, BLACK, PLASTIC);
      bar(tail, tb - 0.02, tb + 0.12, 0.04, BLACK, PLASTIC);
      onFace(tail, 0, 0.26, tt - 0.42, tt - 0.31, PLATE, PLASTIC, false);
      break;
    case "soviet":
      // Twin square lamps each side of a full-width chrome grille.
      onFace(
        nose,
        0,
        nose.hw * 0.44,
        nt - 0.17,
        nt - 0.03,
        CHROME_TINT,
        CHROME,
        false,
      );
      onFace(
        nose,
        nose.hw * 0.46,
        nose.hw * 0.92,
        nt - 0.17,
        nt - 0.03,
        HEAD,
        LENS,
      );
      onFace(
        tail,
        tail.hw * 0.4,
        tail.hw * 0.95,
        tt - 0.22,
        tt - 0.04,
        TAIL,
        LENS,
      );
      onFace(
        tail,
        tail.hw * 0.4,
        tail.hw * 0.62,
        tt - 0.22,
        tt - 0.15,
        AMBER,
        LENS,
      );
      bar(nose, 0.3, 0.41, 0.08, CHROME_TINT, CHROME);
      bar(tail, 0.31, 0.42, 0.08, CHROME_TINT, CHROME);
      onFace(tail, 0, 0.26, 0.45, 0.56, PLATE, PLASTIC, false);
      break;
    case "round": {
      // Round headlamps in a dark grille, black bumpers, small tail lamps.
      onFace(
        nose,
        0,
        nose.hw * 0.42,
        nt - 0.2,
        nt - 0.04,
        GRILLE,
        PLASTIC,
        false,
      );
      const x = nose.x + 0.008;
      for (const side of [-1, 1]) {
        const c = [x, nt - 0.12, side * nose.hw * 0.66];
        for (let k = 0; k < 6; k++) {
          const a0 = (k / 6) * Math.PI * 2,
            a1 = ((k + 1) / 6) * Math.PI * 2;
          out.tri(
            c,
            [x, c[1] + Math.sin(a0) * 0.085, c[2] + Math.cos(a0) * 0.085],
            [x, c[1] + Math.sin(a1) * 0.085, c[2] + Math.cos(a1) * 0.085],
            [0, c[1], c[2]],
            HEAD,
            LENS,
          );
        }
      }
      onFace(
        tail,
        tail.hw * 0.74,
        tail.hw * 0.96,
        tt - 0.36,
        tt - 0.06,
        TAIL,
        LENS,
      );
      bar(nose, 0.42, 0.56, 0.06, BLACK, PLASTIC);
      bar(tail, 0.42, 0.56, 0.06, BLACK, PLASTIC);
      onFace(tail, 0, 0.26, 0.6, 0.71, PLATE, PLASTIC, false);
      break;
    }
  }

  // ---- Door mirrors (PLAYER-19 TRAFFIC v3): closed solids. A black stem
  // rises from inside the door skin at the belt to a teardrop housing whose
  // dark glass faces back, so both mirrors stay joined from every side.
  const loft = (A, B, col, fin) => {
    const c = [0, 0, 0],
      n = A.length;
    for (const p of [...A, ...B]) for (let j = 0; j < 3; j++) c[j] += p[j] / (2 * n);
    for (let k = 0; k < n; k++) out.quad(A[k], A[(k + 1) % n], B[(k + 1) % n], B[k], c, col, fin);
    for (let k = 1; k + 1 < n; k++) {
      out.tri(A[0], A[k], A[k + 1], c, col, fin);
      out.tri(B[0], B[k], B[k + 1], c, col, fin);
    }
  };
  const TEAR = [[-1, -0.55], [-1, 0.55], [-0.55, 1], [0.45, 0.85], [1, 0.2], [0.85, -0.5], [0.35, -1], [-0.6, -1]];
  for (const side of [-1, 1]) {
    const x = g.x4 - 0.16,
      yb = footY(x),
      skin = footHw(x) / 0.86,
      w = 0.065,
      h = 0.075,
      cy = yb + 0.13,
      zi = side * (skin + 0.05),
      zo = side * (skin + 0.23);
    const prof = (z, k, dx = 0) => TEAR.map(([u, v]) => [x + dx + u * w * k, cy + v * h * k, z]);
    loft(prof(zi, 0.72, 0.01), prof(zo, 1), WHITE, PAINT);
    // Stem: from inside the skin at the belt up to the housing's root.
    const box = (cx, y, z, hx, hy) => [[cx - hx, y - hy, z], [cx - hx, y + hy, z], [cx + hx, y + hy, z], [cx + hx, y - hy, z]];
    loft(box(x + 0.01, yb - 0.03, side * (skin - 0.06), 0.045, 0.03), box(x + 0.005, cy - 0.03, zi + side * 0.04, 0.03, 0.022), BLACK, PLASTIC);
    // Dark glass set into the back of the housing.
    const gx = x - w - 0.004;
    out.quad([gx, cy - h * 0.6, zi + side * 0.03], [gx, cy - h * 0.6, zo - side * 0.02], [gx, cy + h * 0.65, zo - side * 0.02], [gx, cy + h * 0.65, zi + side * 0.03], [x, cy, (zi + zo) / 2], GLASS_TINT, GLASS);
  }

  // ---- PLAYER-19 TRAFFIC v2 near detail: layered lamps, grille slats,
  // bumper intake, plates, glass highlights and frames, door shut lines and
  // handles. Every piece sits a few millimetres proud of its surface.
  {
    const SHUT = [0.012, 0.012, 0.014],
      STREAK = [0.12, 0.135, 0.16],
      HOUSING = [0.02, 0.021, 0.024],
      TAIL_DARK = [0.16, 0.012, 0.012],
      BLUE_EU = [0.05, 0.12, 0.5];
    const face = (cap, off, z0, z1, y0, y1, col, fin, mirror = true) => {
      const dir = Math.sign(cap.x),
        x = cap.x + dir * off,
        ref = [cap.x - dir, (y0 + y1) / 2, 0];
      for (const sd of mirror ? [-1, 1] : [1])
        out.quad([x, y0, sd * z0], [x, y0, sd * z1], [x, y1, sd * z1], [x, y1, sd * z0], ref, col, fin);
    };
    const style = model.front,
      modern = style === "modern" || style === "wedge" || style === "suv";
    if (modern) {
      const hw = nose.hw,
        lt = nt - 0.015,
        lb = nt - (style === "suv" ? 0.15 : 0.12);
      // Headlamp: black housing, LED strip along its top, two projectors and
      // an amber corner.
      face(nose, 0.009, hw * 0.44, hw * 0.92, lb, lt, HOUSING, PLASTIC);
      face(nose, 0.012, hw * 0.46, hw * 0.9, lt - 0.028, lt - 0.006, HEAD, LENS);
      face(nose, 0.012, hw * 0.52, hw * 0.62, lb + 0.015, lt - 0.04, HEAD, LENS);
      face(nose, 0.012, hw * 0.66, hw * 0.76, lb + 0.015, lt - 0.04, HEAD, LENS);
      face(nose, 0.012, hw * 0.8, hw * 0.89, lb + 0.015, lb + 0.04, AMBER, LENS);
      // Grille: a dark recess with vertical bars and a bright surround.
      const gt = lt - 0.01,
        gb = nb + 0.2,
        gw = hw * 0.4;
      if (gt - gb > 0.08) {
        face(nose, 0.009, 0, gw, gb, gt, GRILLE, PLASTIC, false);
        face(nose, 0.011, 0, gw, gt - 0.014, gt, CHROME_TINT.map((c) => c * 0.8), CHROME, false);
        face(nose, 0.011, 0, gw, gb, gb + 0.012, CHROME_TINT.map((c) => c * 0.8), CHROME, false);
        for (let k = 1; k < 7; k++) {
          const z = (gw * k) / 7;
          face(nose, 0.012, z - 0.008, z + 0.008, gb + 0.012, gt - 0.014, CHROME_TINT.map((c) => c * 0.55), CHROME);
        }
      }
      // Lower bumper: a black lip standing proud, the intake and fog lamps.
      bar(nose, nb - 0.03, nb + 0.06, 0.06, BLACK, PLASTIC);
      face(nose, 0.009, 0, hw * 0.55, nb + 0.075, nb + 0.17, GRILLE, PLASTIC, false);
      face(nose, 0.012, hw * 0.62, hw * 0.78, nb + 0.09, nb + 0.13, HEAD, LENS);
      // Tail: dark lens housing with a bright bar and a reversing light.
      const thw = tail.hw,
        t1 = tt - 0.03,
        t0 = tt - 0.2;
      face(tail, 0.009, thw * 0.55, thw * 0.93, t0, t1, TAIL_DARK, PLASTIC);
      face(tail, 0.012, thw * 0.58, thw * 0.91, t1 - 0.05, t1 - 0.015, TAIL, LENS);
      face(tail, 0.012, thw * 0.6, thw * 0.7, t0 + 0.02, t0 + 0.06, HEAD, LENS);
      bar(tail, tb - 0.03, tb + 0.06, 0.05, BLACK, PLASTIC);
    }
    // Number plates: white with the blue band, front and rear.
    for (const [cap, y] of [
      [nose, nb + (modern ? 0.07 : 0.1)],
      [tail, tb + 0.12],
    ]) {
      face(cap, modern && cap === nose ? 0.07 : 0.014, 0, 0.24, y, y + 0.11, PLATE, PLASTIC, false);
      face(cap, modern && cap === nose ? 0.073 : 0.017, 0, 0.24, y, y + 0.11, PLATE, PLASTIC, false);
      const dir = Math.sign(cap.x),
        x = cap.x + dir * ((modern && cap === nose ? 0.075 : 0.019));
      out.quad([x, y + 0.01, -0.235], [x, y + 0.01, -0.19], [x, y + 0.1, -0.19], [x, y + 0.1, -0.235], [cap.x - dir, y, 0], BLUE_EU, PLASTIC);
    }
    // Flank surface at (x, y), from the loft section.
    const stAt = (x) => {
      for (let i = 0; i + 1 < st.length; i++)
        if (x <= st[i + 1].x || i + 2 === st.length) {
          const a = st[i],
            b = st[i + 1],
            t = Math.max(0, Math.min(1, (x - a.x) / (b.x - a.x)));
          return { base: a.base + (b.base - a.base) * t, belt: a.belt + (b.belt - a.belt) * t, yt: a.yt + (b.yt - a.yt) * t, hw: a.hw + (b.hw - a.hw) * t };
        }
    };
    const flank = (x, y, d = 0.005) => {
      const s = stAt(x);
      const k = y <= s.belt ? 0.94 + (0.06 * (y - s.base)) / Math.max(0.01, s.belt - s.base) : 1 - (0.025 * (y - s.belt)) / Math.max(0.01, s.yt - 0.055 - s.belt);
      return s.hw * k + d;
    };
    const line = (x, y0, y1, w, col, fin) => {
      for (const sd of [-1, 1]) {
        const ys = [y0, (y0 + y1) / 2, y1];
        for (let k = 0; k < 2; k++) {
          const ya = ys[k],
            yb = ys[k + 1];
          out.quad([x - w, ya, sd * flank(x - w, ya)], [x + w, ya, sd * flank(x + w, ya)], [x + w, yb, sd * flank(x + w, yb)], [x - w, yb, sd * flank(x - w, yb)], [x, 0.7, 0], col, fin);
        }
      }
    };
    // Door shut lines: front door leading edge, the B-pillar, the rear door's
    // trailing edge; handles just ahead of each trailing edge.
    const bands = g.side.filter((b) => b[2] === "B").map((b) => b[0]),
      xF = Math.min(g.x4 - 0.08, front - R * 1.08),
      xB = bands.length ? bands[bands.length - 1] : (g.x1 + g.x3) / 2,
      xR = Math.max(g.x0 + 0.12, rear + R * 1.08);
    const mid = stAt((xF + xR) / 2),
      sy0 = mid.base + 0.1,
      sy1 = mid.yt - 0.02;
    for (const x of [xF, xB, xR]) line(x, sy0, sy1, 0.006, SHUT, PLASTIC);
    for (const x of [xB + 0.12, xR + 0.12]) {
      const y = stAt(x).belt - 0.07;
      for (const sd of [-1, 1]) {
        const z = (xx) => sd * flank(xx, y, 0.012);
        out.quad([x, y, z(x)], [x + 0.17, y, z(x + 0.17)], [x + 0.17, y + 0.035, z(x + 0.17)], [x, y + 0.035, z(x)], [x, y, 0], CHROME_TINT.map((c) => c * 0.8), CHROME);
      }
    }
    // Window frames: a black belt moulding; glass highlights as two pale
    // diagonal streaks on each side pane and on the windscreen.
    for (const sd of [-1, 1]) {
      const xs = [g.x0 + 0.04, (g.x0 + g.x4) / 2, g.x4 - 0.04];
      for (let k = 0; k < 2; k++) {
        const a = xs[k],
          b = xs[k + 1],
          pa = belt(a, sd),
          pb = belt(b, sd);
        out.quad([a, pa[1] - 0.004, pa[2] * 1.004 + sd * 0.004], [b, pb[1] - 0.004, pb[2] * 1.004 + sd * 0.004], [b, pb[1] + 0.03, pb[2] * 1.0 + sd * 0.004], [a, pa[1] + 0.03, pa[2] * 1.0 + sd * 0.004], [a, 0.5, 0], BLACK, PLASTIC);
      }
      for (const [b0, r0, kind] of g.side) {
        if (kind !== "G") continue;
        const i = g.side.findIndex((q) => q[0] === b0 && q[2] === kind),
          [b1, r1] = g.side[i + 1];
        for (const f of [0.3]) {
          const w = 0.06;
          const P = (fx, up) => {
            const lo = belt(b0 + (b1 - b0) * fx, sd),
              hi = roofEdge(r0 + (r1 - r0) * fx, sd);
            const p = lo.map((v, j) => v + (hi[j] - v) * up);
            p[2] += sd * 0.006;
            return p;
          };
          out.quad(P(f, 0.12), P(f + w * 2.2, 0.12), P(f + w * 1.2 + 0.22, 0.86), P(f + 0.22, 0.86), [P(f, 0.5)[0], 0.4, 0], STREAK, GLASS);
        }
      }
    }
    // Windscreen streaks (both screen halves meet at the centre line).
    const sc = (fz, up, sd) => {
      const lo = belt(g.x4, sd).map((v, j) => v + (footIn(g.x4, sd)[j] - v) * fz),
        hi = roofEdge(g.x3, sd).map((v, j) => v + (roofIn(g.x3, sd)[j] - v) * fz);
      const p = lo.map((v, j) => v + (hi[j] - v) * up);
      return [p[0] + 0.006, p[1] + 0.006, p[2]];
    };
    out.quad(sc(0.55, 0.15, 1), sc(0.85, 0.15, 1), sc(0.6, 0.85, 1), sc(0.35, 0.85, 1), [g.x4 - 1, 0.6, 0], STREAK, GLASS);
    out.quad(sc(0.9, 0.2, -1), sc(0.6, 0.2, -1), sc(0.25, 0.8, -1), sc(0.45, 0.8, -1), [g.x4 - 1, 0.6, 0], STREAK, GLASS);
  }

  // ---- Taxi roof sign, hidden in the shader on private cars: a yellow box
  // across the roof with a dark chequer band front and back.
  if (model.taxi > 0) {
    const cx = (g.x1 + g.x3) / 2,
      hx = 0.09,
      hz = 0.3,
      top = roofY(cx),
      y0 = top - 0.01,
      ym = top + 0.05,
      y1 = top + 0.17,
      ref = [cx, top + 0.07, 0];
    out.quad(
      [cx - hx, y1, -hz],
      [cx + hx, y1, -hz],
      [cx + hx, y1, hz],
      [cx - hx, y1, hz],
      ref,
      TAXI_YELLOW,
      SIGN,
    );
    for (const dx of [-hx, hx]) {
      out.quad(
        [cx + dx, ym, -hz],
        [cx + dx, ym, hz],
        [cx + dx, y1, hz],
        [cx + dx, y1, -hz],
        ref,
        TAXI_YELLOW,
        SIGN,
      );
      out.quad(
        [cx + dx, y0, -hz],
        [cx + dx, y0, hz],
        [cx + dx, ym, hz],
        [cx + dx, ym, -hz],
        ref,
        BLACK,
        SIGN,
      );
    }
    for (const dz of [-hz, hz])
      out.quad(
        [cx - hx, y0, dz],
        [cx + hx, y0, dz],
        [cx + hx, y1, dz],
        [cx - hx, y1, dz],
        ref,
        TAXI_YELLOW,
        SIGN,
      );
  }
  const geometry = out.build();
  geometry.userData.triangles = out.count();
  return geometry;
}

// PLAYER-19 TRAFFIC BEGIN export
// Moving traffic (street-life.js) draws the same lofted bodies as the parked
// cars. CROSSOVER is the compact electric patrol crossover (raked screen,
// near-upright tailgate, thick kicked C-pillar); it is not parked.
const CROSSOVER = {
  name: "crossover",
  softArch: true, // PLAYER-19 TRAFFIC v3
  softRoof: true,
  length: 4.44,
  width: 1.86,
  wheel: 0.37,
  axles: [-1.33, 1.37],
  sill: [
    [-2.22, 0.56],
    [-2.08, 0.42],
    [-1.8, 0.36],
    [1.85, 0.36],
    [2.1, 0.42],
    [2.22, 0.52],
  ],
  deck: [
    [-2.22, 1.0],
    [-2.15, 1.07],
    [-1.9, 1.08],
    [-1.0, 1.06],
    [0.9, 1.04],
    [1.5, 1.01],
    [2.0, 0.97],
    [2.18, 0.93],
    [2.22, 0.86],
  ],
  plan: [
    [-2.22, 0.88],
    [-2.1, 0.97],
    [-1.8, 1.0],
    [1.75, 1.0],
    [2.1, 0.95],
    [2.22, 0.84],
  ],
  glass: {
    x0: -2.12,
    x1: -1.88,
    x3: 0.3,
    x4: 1.18,
    roof: 1.64,
    roofRear: 1.6,
    tumble: 0.8,
    side: [
      [-2.12, -1.88, "P"],
      [-1.64, -1.56, "G"],
      [-0.62, -0.6, "B"],
      [-0.5, -0.5, "G"],
      [1.04, 0.22, "A"],
      [1.18, 0.3],
    ],
  },
  // Slim LED strips: the wedge lamps are the shallowest clusters.
  front: "wedge",
  rim: "dark",
  cladding: true,
  rails: true,
  paints: MODERN_PAINTS,
  taxi: 0,
  weight: 0,
};
const vehicleCache = new Map();
// { near, far, shape, model } for a parked model name or "crossover". The
// geometries carry position, normal, color and surface ([paint share,
// roughness, metalness, flag]: flag 1 taxi sign, 2 ground patch).
export function vehicleModel(name) {
  if (!vehicleCache.has(name)) {
    const model = name === "crossover" ? CROSSOVER : MODELS.find((m) => m.name === name);
    if (!model) return null;
    const shape = shapeOf(model);
    vehicleCache.set(name, {
      model,
      shape,
      near: carGeometry(model, shape),
      far: farCarGeometry(model, shape),
    });
  }
  return vehicleCache.get(name);
}
export const vehicleModelNames = () => MODELS.map((m) => m.name);
// PLAYER-19 TRAFFIC END export
