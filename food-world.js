// DC48 WORLD: the secret food cart in the world. Places the city's cart
// (food-cart.js buildFoodCart) at its spot (food-spots.js FOOD_SPOTS), floats
// and spins the hero food with a few gold sparkles, swoops it into the
// dinosaur's mouth when eaten (shrinking, then a short gold burst), and wraps
// the dinosaur in a faint golden shield while the protection lasts.
//
// Every timed beat runs on the simulation clock (state.clock, state.foodUntil),
// so pause freezes it and a guest sees what the host sees. The idle float uses
// its own unpaused time. No map markers.
//
// DC51 COOK: where the cart has a presenting cook (Yerevan, Dubai), he
// turns on the spot to face an approaching dinosaur and keeps lifting the
// dish out on his extended arm. Purely visual: he has no footprint and does
// not change where the food is picked up.
//
// DC51 OFFER: his dish is HUGE (food-cart.js OFFER_LEN). As the dinosaur
// nears he raises it high overhead, pumping it, then lowers it out to the
// jaws; on the bite that same dish leaves his hand, arcs over the head and
// shrinks into the mouth (the floating hero food just goes). Reset puts it
// back in his hand.
//
// Request 25: Yerevan's kebab is about 11 m long and held out to the cook's
// side, raised high. It keeps that tall side-on angle through the lift (exact
// counter-rotation), and flies on a higher arc, shrinking about its middle.
//
// Both sibling modules load through an eager glob, so a tree without them
// still boots (the cart simply does not appear).
import * as T from "three";

const spotsModule = Object.values(import.meta.glob("./food-spots.js", { eager: true }))[0] ?? null;
const cartModule = Object.values(import.meta.glob("./food-cart.js", { eager: true }))[0] ?? null;

// Seconds the food takes to fly into the mouth, and the burst after it.
const SWOOP = 0.9,
  BURST = 0.7,
  // The shield fades out over the last seconds of the protection.
  FADE = 2.5,
  SPARKLES = 18,
  BURST_N = 36,
  // The cook turns to a dinosaur this close, within this yaw range (cart
  // local; 0 faces the cart's front, positive turns away from the cart).
  COOK_SEE = 45,
  COOK_MIN = -1.2,
  COOK_MAX = 1.4,
  // DC51 OFFER: distances (m, dinosaur to cook) where the dish starts up,
  // is fully overhead, starts out to the jaws and is fully held out; the
  // arm pitch above rest when overhead and when held out; the flight's arc.
  OFFER_FAR = 42,
  OFFER_LIFT = 26,
  OFFER_OUT = 17,
  OFFER_NEAR = 9,
  LIFT_PITCH = 1.3,
  OUT_PITCH = 0.55,
  ARC = 3.5,
  // DC51 SINGLE: where the cook holds a dish, the floating hero food is the
  // far clue only; it shrinks away between these distances as the approach
  // starts, and the sparkles move from it onto the held dish.
  SWAP_FAR = OFFER_FAR,
  SWAP_NEAR = OFFER_FAR - 8;

// 0 at a, 1 at b (either order), smooth between.
function band(v, a, b) {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

let sprite = null;
function sparkTexture() {
  if (sprite || typeof document === "undefined") return sprite;
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d"),
    r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  r.addColorStop(0, "rgba(255,255,235,1)");
  r.addColorStop(0.25, "rgba(255,214,110,0.9)");
  r.addColorStop(1, "rgba(255,170,40,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 32, 32);
  sprite = new T.CanvasTexture(c);
  sprite.colorSpace = T.SRGBColorSpace;
  return sprite;
}

function sparkMaterial(size) {
  return new T.PointsMaterial({
    size,
    map: sparkTexture(),
    color: 0xffd36a,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    sizeAttenuation: true,
    fog: false,
  });
}

// A fresnel rim: clear in the middle, so the dinosaur stays fully visible,
// glowing gold at the silhouette, with slow bands drifting up the body.
function shieldMaterial() {
  return new T.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uAlpha: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying float vY;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        vY = position.y;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uAlpha;
      varying vec3 vN; varying vec3 vV; varying float vY;
      void main() {
        float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        float rim = pow(f, 2.6);
        float band = 0.5 + 0.5 * sin(vY * 9.0 - uTime * 3.2);
        float a = (rim * 0.55 + rim * band * 0.25 + 0.025) * uAlpha;
        vec3 col = mix(vec3(1.0, 0.72, 0.25), vec3(1.0, 0.95, 0.7), rim);
        gl_FragColor = vec4(col * a, a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.FrontSide,
  });
}

// scene: the three.js scene. city: lowercase map key. groundAt(x, z): ground
// height. mouthAt(out): writes the dinosaur's mouth in world space.
// reduced: a matchMedia for reduced motion (or null).
export function createFoodWorld({ scene, city, groundAt, mouthAt, reduced = null }) {
  const spot = spotsModule?.FOOD_SPOTS?.[city],
    seconds = spotsModule?.FOOD_SECONDS ?? 10;
  let cart = null;
  if (spot && typeof cartModule?.buildFoodCart === "function") {
    try {
      cart = cartModule.buildFoodCart(city);
    } catch (e) {
      console.warn("food cart", e);
      cart = null;
    }
  }
  if (!cart?.root || !cart?.food) return { update() {}, root: null };
  const { root, food } = cart,
    cook = cart.cook ?? null,
    // DC51 OFFER: the dish that flies into the jaws: the cook's own HUGE
    // offered dish where there is one, else the floating hero food.
    dish = cook?.dish ?? null,
    flyer = dish ?? food,
    dishPos = dish?.position.clone(),
    dishQuat = dish?.quaternion.clone(),
    dishScale = dish?.scale.clone(),
    // Request 25: how much of the arm's lift the dish counter-rotates (1
    // keeps Yerevan's HUGE kebab at its tall side-on angle), the dish-local
    // middle it flies and shrinks about (else the fist), and its flight arc.
    // Set (Yerevan): an exact quaternion counter-rotation of the whole arm,
    // since a pitch alone leaves the splayed arm tipping the kebab forward.
    upright = cook?.upright ?? null,
    armRestQ = cook?.arm.quaternion.clone(),
    centre = dish ? (cook?.centre ?? null) : null,
    arc = cook?.arc ?? ARC;
  root.name = "food-cart";
  const ground = Number.isFinite(groundAt?.(spot.x, spot.z)) ? groundAt(spot.x, spot.z) : 0;
  root.position.set(spot.x, ground, spot.z);
  root.rotation.y = spot.yaw ?? 0;
  scene.add(root);
  root.updateMatrixWorld(true);
  const restPos = food.position.clone(),
    restQuat = food.quaternion.clone(),
    restScale = food.scale.clone(),
    foodParent = food.parent;

  // Idle sparkles: a loose ring that drifts up round the floating food.
  const sparkGeo = new T.BufferGeometry(),
    sparkPos = new Float32Array(SPARKLES * 3),
    sparkSeed = new Float32Array(SPARKLES * 3);
  for (let i = 0; i < SPARKLES; i++) {
    sparkSeed[i * 3] = (i / SPARKLES) * Math.PI * 2 + Math.random() * 0.4;
    sparkSeed[i * 3 + 1] = Math.random();
    sparkSeed[i * 3 + 2] = 1.6 + Math.random() * 1.2;
  }
  sparkGeo.setAttribute("position", new T.BufferAttribute(sparkPos, 3));
  const sparks = new T.Points(sparkGeo, sparkMaterial(0.45));
  sparks.frustumCulled = false;
  sparks.renderOrder = 3;
  foodParent.add(sparks);

  // The burst at the mouth: one draw call, hidden when idle.
  const burstGeo = new T.BufferGeometry(),
    burstPos = new Float32Array(BURST_N * 3),
    burstVel = new Float32Array(BURST_N * 3);
  for (let i = 0; i < BURST_N; i++) {
    const u = Math.random() * 2 - 1,
      a = Math.random() * Math.PI * 2,
      s = Math.sqrt(1 - u * u),
      v = 4 + Math.random() * 5;
    burstVel[i * 3] = s * Math.cos(a) * v;
    burstVel[i * 3 + 1] = Math.abs(u) * v * 0.8 + 1.5;
    burstVel[i * 3 + 2] = s * Math.sin(a) * v;
  }
  burstGeo.setAttribute("position", new T.BufferAttribute(burstPos, 3));
  const burstMat = sparkMaterial(0.8),
    burst = new T.Points(burstGeo, burstMat);
  burst.frustumCulled = false;
  burst.visible = false;
  burst.renderOrder = 3;
  scene.add(burst);

  // The shield: a low ellipsoid round the body, fit to the T. rex's size.
  const shieldMat = shieldMaterial(),
    shield = new T.Mesh(new T.SphereGeometry(1, 28, 18), shieldMat);
  shield.name = "food-shield";
  shield.visible = false;
  shield.renderOrder = 2;
  shield.frustumCulled = false;
  scene.add(shield);

  const mouth = new T.Vector3(),
    from = new T.Vector3(),
    fromScale = new T.Vector3(),
    burstAt = new T.Vector3(),
    tmpQ = new T.Quaternion(),
    tmpS = new T.Vector3(),
    tmpC = new T.Vector3(),
    holdQ = new T.Quaternion(),
    seen = new T.Vector3(),
    sparkAt = new T.Vector3();
  let idle = 0,
    eatenAt = null, // simulation clock when the food was eaten
    flying = false,
    gone = false,
    lift = 0, // DC51 OFFER: smoothed 0..1, dish raised overhead
    out = 0, // smoothed 0..1, dish held out to the jaws
    swap = 0; // DC51 SINGLE: smoothed 0..1, floating food swapped for the held dish

  function restore() {
    if (food.parent !== foodParent) foodParent.attach(food);
    food.position.copy(restPos);
    food.quaternion.copy(restQuat);
    food.scale.copy(restScale);
    food.visible = true;
    if (dish) {
      if (dish.parent !== cook.arm) cook.arm.add(dish);
      dish.position.copy(dishPos);
      dish.quaternion.copy(dishQuat);
      dish.scale.copy(dishScale);
      dish.visible = true;
    }
    sparks.visible = true;
    burst.visible = false;
    shield.visible = false;
    burstAt.set(0, 0, 0);
    eatenAt = null;
    flying = gone = false;
  }

  function startFlight() {
    flyer.updateWorldMatrix(true, false);
    flyer.matrixWorld.decompose(from, tmpQ, fromScale);
    if (flyer === dish && centre) dish.localToWorld(from.copy(centre));
    scene.attach(flyer);
    flying = true;
    sparks.visible = false;
    // The cook's dish flies; the floating hero food simply goes.
    if (flyer !== food) food.visible = false;
  }

  // The cook faces a dinosaur within COOK_SEE m (never turning his back on
  // the cart), else drifts back to his rest yaw. DC51 OFFER: as it nears he
  // lifts the HUGE dish high overhead (clear above a dinosaur that stands
  // between him and the chase camera) and pumps it, then lowers it out
  // towards the jaws; after the bite his empty arm settles back.
  function animateCook(step, still, dino) {
    let want = cook.yaw,
      d = Infinity;
    if (dino?.position) {
      seen.copy(dino.position);
      root.worldToLocal(seen);
      const dx = seen.x - cook.group.position.x,
        dz = seen.z - cook.group.position.z;
      d = Math.hypot(dx, dz);
      if (d < COOK_SEE && d > 0.5) want = Math.min(COOK_MAX, Math.max(COOK_MIN, Math.atan2(dx, dz)));
    }
    const g = cook.group;
    g.rotation.y += (want - g.rotation.y) * (1 - Math.exp(-step * 3));
    const holding = !!dish && eatenAt == null,
      k = 1 - Math.exp(-step * 4);
    // Held through the bite and reset, so the marker does not pop back.
    if (holding) swap += (band(d, SWAP_FAR, SWAP_NEAR) - swap) * k;
    lift += ((holding ? band(d, OFFER_FAR, OFFER_LIFT) : 0) - lift) * k;
    out += ((holding ? band(d, OFFER_OUT, OFFER_NEAR) : 0) - out) * k;
    const beat = still ? 0 : Math.sin(idle * 2.4),
      high = cook.rest - LIFT_PITCH - (still ? 0 : 0.1 * Math.sin(idle * 6)),
      reach = cook.rest - OUT_PITCH,
      idlePitch = still ? cook.rest : cook.rest - 0.16 - 0.16 * beat,
      raised = high + (reach - high) * out;
    cook.arm.rotation.x = idlePitch + (raised - idlePitch) * Math.max(lift, out);
    cook.arm.rotation.z = still ? 0 : 0.06 * Math.sin(idle * 1.2) * (1 - lift);
    // Keep the dish nearer upright as the arm swings up.
    if (holding && upright != null) {
      holdQ.copy(cook.arm.quaternion).invert().multiply(armRestQ).multiply(dishQuat);
      dish.quaternion.copy(dishQuat).slerp(holdQ, upright);
    } else if (holding) dish.rotation.x = -(cook.arm.rotation.x - cook.rest) * 0.6;
  }

  // foodUntil, clock: simulation seconds. dino: the dinosaur object (for the
  // shield). live: the round is on (shield only then).
  function update(dt, { foodUntil = 0, clock = 0, paused = false, dino = null, live = true } = {}) {
    const step = paused ? 0 : Math.min(0.1, dt ?? 0);
    idle += step;
    const still = !!reduced?.matches;
    if (!(foodUntil > 0)) {
      if (eatenAt != null || gone || flying) restore();
    } else if (eatenAt == null) {
      eatenAt = foodUntil - seconds;
      // Seen late (a guest joining, a long hitch): no flight, just gone.
      if (clock - eatenAt > SWOOP) {
        gone = true;
        food.visible = sparks.visible = false;
        if (dish) dish.visible = false;
      } else startFlight();
    }

    if (cook) animateCook(step, still, dino);

    if (eatenAt == null) {
      // Float and turn over the canopy; sparkles drift up round it.
      const bob = still ? 0 : Math.sin(idle * 1.6) * 0.22;
      food.position.set(restPos.x, restPos.y + bob, restPos.z);
      food.quaternion.copy(restQuat);
      if (!still) food.rotateY(idle * 0.6);
      // DC51 SINGLE: one HUGE dish on approach. The floating food shrinks
      // away and the sparkles follow the cook's held dish instead.
      sparkAt.copy(restPos);
      if (dish) {
        food.scale.copy(restScale).multiplyScalar(1 - swap);
        food.visible = swap < 0.98;
        if (swap > 0) {
          if (centre) dish.localToWorld(tmpS.copy(centre));
          else dish.getWorldPosition(tmpS);
          foodParent.worldToLocal(tmpS);
          sparkAt.lerp(tmpS, swap);
        }
      }
      for (let i = 0; i < SPARKLES; i++) {
        const a = sparkSeed[i * 3] + idle * 0.35,
          rise = (sparkSeed[i * 3 + 1] + idle * 0.18) % 1,
          r = sparkSeed[i * 3 + 2] * (1 - rise * 0.35);
        sparkPos[i * 3] = sparkAt.x + Math.cos(a) * r;
        sparkPos[i * 3 + 1] = sparkAt.y - 1.2 + rise * 3.2;
        sparkPos[i * 3 + 2] = sparkAt.z + Math.sin(a) * r;
      }
      sparkGeo.attributes.position.needsUpdate = true;
      sparks.material.opacity = 0.55 + 0.35 * Math.sin(idle * 2.3);
    } else if (flying) {
      const p = Math.min(1, Math.max(0, (clock - eatenAt) / SWOOP));
      if (!mouthAt?.(mouth)) mouth.copy(from);
      // Ease in, then snap into the jaws, on a raised arc.
      const e = p * p * (3 - 2 * p);
      flyer.position.lerpVectors(from, mouth, e);
      if (flyer === food) {
        flyer.position.y += Math.sin(p * Math.PI) * 2.5;
        tmpS.copy(fromScale).multiplyScalar(Math.max(0.02, (1 - e) ** 1.5));
        flyer.rotateY(step * 9);
      } else {
        // The HUGE dish arcs up over the dinosaur's head, staying big most
        // of the way, then shrinks into the jaws (no spin: it reads as the
        // same dish leaving the hand).
        flyer.position.y += Math.sin(p * Math.PI) * arc;
        tmpS.copy(fromScale).multiplyScalar(Math.max(0.02, 1 - e ** 2.5));
      }
      flyer.scale.copy(tmpS);
      // Request 25: `from` and the mouth are the dish's middle, so offset the
      // origin (the fist end) back from it at the current scale.
      if (flyer === dish && centre) flyer.position.sub(tmpC.copy(centre).multiply(tmpS).applyQuaternion(flyer.quaternion));
      if (p >= 1) {
        flying = false;
        gone = true;
        flyer.visible = false;
        burstAt.copy(mouth);
      }
    }

    // The gold burst, timed from the end of the flight.
    if (eatenAt != null) {
      const b = clock - eatenAt - SWOOP;
      if (b >= 0 && b < BURST && !still && gone) {
        if (!burst.visible && burstAt.lengthSq() === 0 && mouthAt?.(mouth)) burstAt.copy(mouth);
        burst.visible = true;
        for (let i = 0; i < BURST_N; i++) {
          burstPos[i * 3] = burstAt.x + burstVel[i * 3] * b;
          burstPos[i * 3 + 1] = burstAt.y + burstVel[i * 3 + 1] * b - 4.9 * b * b;
          burstPos[i * 3 + 2] = burstAt.z + burstVel[i * 3 + 2] * b;
        }
        burstGeo.attributes.position.needsUpdate = true;
        burstMat.opacity = 1 - b / BURST;
      } else burst.visible = false;
    }

    // The shield, while the protection lasts.
    const left = foodUntil > 0 ? foodUntil - clock : 0;
    if (live && dino && left > 0 && gone) {
      shield.visible = true;
      const yaw = dino.rotation.y,
        s = dino.scale.x || 1;
      shield.position.set(
        dino.position.x + Math.sin(yaw) * 1.2 * s,
        dino.position.y + 4.6 * s,
        dino.position.z + Math.cos(yaw) * 1.2 * s,
      );
      shield.rotation.set(0, yaw, 0);
      const pulse = still ? 1 : 1 + Math.sin(idle * 4) * 0.025;
      shield.scale.set(4.6 * s * pulse, 4.8 * s * pulse, 9.6 * s * pulse);
      shieldMat.uniforms.uTime.value = still ? 0 : idle;
      // Fade in over the burst; near expiry fade out with a soft flicker.
      const inK = Math.min(1, (clock - eatenAt - SWOOP) / 0.4 + 0.2),
        outK = left < FADE ? (left / FADE) * (still ? 1 : 0.75 + 0.25 * Math.cos(idle * 14)) : 1;
      shieldMat.uniforms.uAlpha.value = Math.max(0, Math.min(1, inK) * outK);
    } else shield.visible = false;
  }

  return { update, root };
}
