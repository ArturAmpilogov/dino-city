import * as T from "three";

// DC52 HAT: a landing that knocks Santa's sleigh down crowns the dinosaur
// with a festive Santa hat for the rest of the round. Visual only.
//
// Contract:
//   createSantaHat(dino) -> update(state, nowSeconds), every frame after
//   santa.js. The hat is worn while some slot in state.vanScored (the host's
//   replicated "this crew's knockdown scored" list) is a `santa` crew, and
//   stays on until state.vanScored empties (reset: lobby, retry, new round),
//   so guests see it from the snapshot alone and a sleigh that later leaves
//   does not take it back.
//
// It hangs off the head bone (dino.userData.headBone), so it follows the
// baked and the procedural mesh, the far proxy, sleep and swimming alike.
// Draws: the hat is one mesh (felt, trim and pom-pom merged, the floppy tip
// bent in the vertex shader); the gold star burst is one instanced draw for
// under a second after the hat lands, hidden otherwise. Geometry is built on
// the first hat, not at boot. Reduced motion: no pop, burst or wobble.
//
// DC53 STYLE: while dino.userData.hatYield is true (a crown or beret from
// dress-up.js), the hat is hidden but still earned.
//
// Test hooks (dev builds): window.__santaHat.force(true | false | null)
// overrides the state test (null returns to it); window.__santaHat.info()
// reports { worn, earned, popping, sway }.

// Hat-local units are the dinosaur's model units (the head bone's frame).
const BRIM = 0.6,
  RINGS = 22,
  SIDES = 18,
  POP = 0.75,
  BURST = 0.95,
  STARS = 14;
// Where the hat sits on the skull (model units) and how it leans: back and
// to the dinosaur's left, the tip flopping further that way.
const SEAT = new T.Vector3(0, 7.36, 4.42),
  LEAN = new T.Euler(-0.14, 0.2, -0.26),
  SIZE = 1.12;

const RED = new T.Color(0xe0141e),
  DEEP = new T.Color(0x9a0c14),
  IVORY = new T.Color(0xfbf4e2),
  GOLD = 0xffcc33;

// The spine of the felt cone: up, then flopping back (-z) and to the side.
const P0 = new T.Vector3(0, 0, 0),
  P1 = new T.Vector3(0, 1.25, 0.05),
  P2 = new T.Vector3(0.42, 1.18, -0.92);
const spine = (t, out = new T.Vector3()) =>
  out
    .copy(P0)
    .multiplyScalar((1 - t) * (1 - t))
    .addScaledVector(P1, 2 * t * (1 - t))
    .addScaledVector(P2, t * t);
const spineTangent = (t, out = new T.Vector3()) =>
  out
    .copy(P1)
    .sub(P0)
    .multiplyScalar(2 * (1 - t))
    .addScaledVector(P2.clone().sub(P1), 2 * t)
    .normalize();
const fluff = (x, y, z) => Math.sin(x * 13.1 + y * 5.3) * Math.sin(y * 11.7 - z * 9.1) * Math.sin(z * 7.9 + x * 6.2);

function buildHat() {
  const pos = [],
    nrm = [],
    col = [],
    bend = [],
    idx = [];
  const push = (p, n, c, b) => {
    pos.push(p.x, p.y, p.z);
    nrm.push(n.x, n.y, n.z);
    col.push(c.r, c.g, c.b);
    bend.push(b);
  };
  // Felt: rings along the spine, parallel-transported so they never twist.
  const c = new T.Color(),
    p = new T.Vector3(),
    n = new T.Vector3(),
    tan = new T.Vector3(),
    side = new T.Vector3(1, 0, 0),
    up = new T.Vector3();
  let prevTan = new T.Vector3(0, 1, 0);
  for (let i = 0; i <= RINGS; i++) {
    const t = i / RINGS;
    spine(t, p);
    spineTangent(t, tan);
    // Transport the side axis from the last ring's tangent to this one's.
    side.applyQuaternion(new T.Quaternion().setFromUnitVectors(prevTan, tan)).normalize();
    up.crossVectors(tan, side).normalize();
    prevTan = tan.clone();
    // A soft taper that stays plump low down, with a slight sag ripple.
    const r = BRIM * Math.pow(1 - t, 0.85) * (1 + 0.04 * Math.sin(t * 9)) + 0.035;
    for (let j = 0; j <= SIDES; j++) {
      const a = (j / SIDES) * Math.PI * 2;
      n.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
      // Felt folds: darker in the creases of the flop, lighter on top.
      const crease = Math.max(0, -n.y) * t;
      c.copy(RED).lerp(DEEP, Math.min(0.6, crease * 0.9 + 0.12 * Math.max(0, Math.sin(a * 3 + t * 6))));
      push(p.clone().addScaledVector(n, r), n, c, t);
    }
  }
  for (let i = 0; i < RINGS; i++)
    for (let j = 0; j < SIDES; j++) {
      const a = i * (SIDES + 1) + j,
        b = a + SIDES + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  // Trim: a fat, lumpy torus round the brim.
  const trimMajor = BRIM + 0.04,
    trimTube = 0.17,
    TU = 40,
    TV = 12,
    base = pos.length / 3;
  for (let i = 0; i <= TU; i++) {
    const u = (i / TU) * Math.PI * 2;
    for (let j = 0; j <= TV; j++) {
      const v = (j / TV) * Math.PI * 2,
        cu = Math.cos(u),
        su = Math.sin(u);
      n.set(cu * Math.cos(v), Math.sin(v), su * Math.cos(v));
      const cx = cu * trimMajor,
        cz = su * trimMajor,
        r = trimTube * (1 + 0.16 * fluff(cx + n.x, n.y, cz + n.z));
      p.set(cx + n.x * r, 0.05 + n.y * r, cz + n.z * r);
      c.copy(IVORY).multiplyScalar(0.92 + 0.08 * Math.max(0, n.y));
      push(p, n, c, 0);
    }
  }
  for (let i = 0; i < TU; i++)
    for (let j = 0; j < TV; j++) {
      const a = base + i * (TV + 1) + j,
        b = a + TV + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  // Pom-pom: a fluffy ball just past the tip; bend 1 so it rides the tip.
  const pom = new T.IcosahedronGeometry(0.22, 2),
    pp = pom.attributes.position,
    tip = spine(1).addScaledVector(spineTangent(1), 0.12),
    pb = pos.length / 3;
  for (let i = 0; i < pp.count; i++) {
    n.fromBufferAttribute(pp, i).normalize();
    const r = 0.22 * (1 + 0.14 * fluff(n.x * 2, n.y * 2, n.z * 2));
    c.copy(IVORY).multiplyScalar(0.93 + 0.07 * Math.max(0, n.y));
    push(p.copy(tip).addScaledVector(n, r), n, c, 1);
  }
  const pi = pom.index;
  if (pi) for (let i = 0; i < pi.count; i++) idx.push(pb + pi.getX(i));
  else for (let i = 0; i < pp.count; i++) idx.push(pb + i);
  pom.dispose();

  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(nrm, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(col, 3));
  g.setAttribute("aBend", new T.Float32BufferAttribute(bend, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  // The sway moves the tip up to ~0.4; keep the bounds honest.
  g.boundingSphere.radius += 0.5;
  return { geometry: g, tip };
}

function hatMaterial(sway) {
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uSway = sway;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aBend;\nuniform vec3 uSway;")
      .replace(
        "#include <begin_vertex>",
        // Felt bends more towards the tip; the pom-pom (bend 1) rides it.
        "#include <begin_vertex>\ntransformed += uSway * (aBend * aBend);",
      );
  };
  m.customProgramCacheKey = () => "santa-hat-1";
  return m;
}

function starGeometry() {
  const s = new T.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2,
      r = i % 2 ? 0.07 : 0.17;
    if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return new T.ShapeGeometry(s);
}

export function createSantaHat(dino) {
  const head = dino?.userData?.headBone,
    bind = dino?.userData?.headBind;
  if (!head || !bind) return null;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let root = null,
    hat = null,
    stars = null,
    sway = null,
    tip = null,
    worn = false,
    earned = false,
    forced = null,
    popAt = -1,
    lastNow = 0;
  const swayX = new T.Vector3(),
    swayV = new T.Vector3(),
    lastPos = new T.Vector3(),
    lastVel = new T.Vector3(),
    world = new T.Vector3(),
    vel = new T.Vector3(),
    acc = new T.Vector3(),
    q = new T.Quaternion(),
    m4 = new T.Matrix4(),
    starDir = [];
  let primed = false;

  function build() {
    root = new T.Group();
    root.name = "santa-hat";
    root.position.copy(SEAT).sub(bind);
    root.rotation.copy(LEAN);
    root.scale.setScalar(SIZE);
    sway = { value: new T.Vector3() };
    const built = buildHat();
    tip = built.tip;
    hat = new T.Mesh(built.geometry, hatMaterial(sway));
    hat.name = "santa-hat-felt";
    hat.castShadow = false;
    hat.receiveShadow = false;
    root.add(hat);
    stars = new T.InstancedMesh(
      starGeometry(),
      new T.MeshBasicMaterial({ color: GOLD, side: T.DoubleSide, toneMapped: false }),
      STARS,
    );
    stars.name = "santa-hat-stars";
    stars.frustumCulled = false;
    stars.visible = false;
    for (let i = 0; i < STARS; i++) {
      // Spread over a dome above the brim, a little random.
      const a = (i / STARS) * Math.PI * 2 + Math.sin(i * 7.3) * 0.3,
        y = 0.35 + 0.55 * ((i * 0.618) % 1);
      starDir.push(new T.Vector3(Math.cos(a), y, Math.sin(a)).normalize().multiplyScalar(1.6 + 0.6 * ((i * 0.37) % 1)));
    }
    root.add(stars);
    root.visible = false;
    head.add(root);
  }

  const wantHat = (state) => {
    const scored = state?.vanScored,
      vs = state?.v;
    if (!scored?.length) {
      earned = false;
      return false;
    }
    if (!earned) earned = scored.some((i) => vs?.[i]?.santa);
    return earned;
  };

  const tmpS = new T.Vector3(),
    tmpP = new T.Vector3(),
    tmpQ = new T.Quaternion(),
    tmpE = new T.Euler();

  function update(state, now) {
    const dt = Math.min(0.05, Math.max(0, now - lastNow));
    lastNow = now;
    const want = forced ?? wantHat(state);
    if (want && !root) build();
    if (!root) return;
    if (want !== worn) {
      worn = want;
      root.visible = want;
      primed = false;
      swayX.set(0, 0, 0);
      swayV.set(0, 0, 0);
      popAt = want && !reduced.matches ? now : -1;
      if (!want) stars.visible = false;
    }
    if (!worn) return;
    // DC53 STYLE: a crown or beret (dress-up.js) takes the skull; the hat
    // steps aside while it is worn and comes back when it goes.
    const show = !dino.userData.hatYield;
    if (root.visible !== show) root.visible = show;
    if (!show) return;
    const still = reduced.matches;

    // Pop: a hop and an elastic grow as the hat lands on the skull.
    const pt = popAt < 0 ? 1 : (now - popAt) / POP;
    if (pt < 1) {
      const s = 1 - Math.exp(-6 * pt) * Math.cos(13 * pt);
      root.scale.setScalar(SIZE * Math.max(0.01, s));
      root.position.copy(SEAT).sub(bind);
      root.position.y += 0.9 * Math.max(0, Math.sin(Math.PI * Math.min(1, pt * 1.8))) * (1 - pt);
    } else if (popAt >= 0 && pt >= 1) {
      root.scale.setScalar(SIZE);
      root.position.copy(SEAT).sub(bind);
    }

    // Star burst: gold stars spin out from the brim and shrink away.
    const bt = popAt < 0 ? 1 : (now - popAt) / BURST;
    stars.visible = bt < 1;
    if (stars.visible) {
      const ease = 1 - (1 - bt) * (1 - bt),
        size = Math.sin(Math.PI * Math.min(1, bt * 1.15)) * 1.3 + 0.001;
      for (let i = 0; i < STARS; i++) {
        tmpP.copy(starDir[i]).multiplyScalar(ease);
        tmpP.y += 0.4 - 0.5 * bt * bt;
        tmpE.set(0.3 * i, now * 7 + i, 0);
        tmpQ.setFromEuler(tmpE);
        tmpS.setScalar(size * (0.8 + 0.4 * ((i * 0.53) % 1)));
        stars.setMatrixAt(i, m4.compose(tmpP, tmpQ, tmpS));
      }
      stars.instanceMatrix.needsUpdate = true;
    }

    // Wobble: the tip lags the head's acceleration on a soft spring, with
    // a lazy idle sway, all in the hat's own frame.
    if (still) {
      sway.value.set(0, 0, 0);
      return;
    }
    root.getWorldPosition(world);
    if (dt > 0) {
      vel.copy(world).sub(lastPos).divideScalar(dt);
      if (primed) {
        acc.copy(vel).sub(lastVel).divideScalar(dt);
        // Fling a teleport or a respawn away instead of whipping the tip.
        if (acc.lengthSq() > 4e4) acc.set(0, 0, 0);
        root.getWorldQuaternion(q).invert();
        acc.applyQuaternion(q);
        acc.divideScalar(root.getWorldScale(tmpS).x);
      } else acc.set(0, 0, 0);
      primed = true;
      lastVel.copy(vel);
      // Spring: stiff enough to settle in about a second, under-damped.
      const k = 30,
        c = 3.6;
      swayV.addScaledVector(swayX, -k * dt).addScaledVector(swayV, -c * dt).addScaledVector(acc, -1.2 * dt);
      swayX.addScaledVector(swayV, dt);
      if (swayX.length() > 0.38) swayX.setLength(0.38);
    }
    lastPos.copy(world);
    sway.value
      .copy(swayX)
      .add(tmpP.set(0.05 * Math.sin(now * 1.7), 0.02 * Math.sin(now * 2.3), 0.04 * Math.sin(now * 1.3 + 1)));
  }

  if (import.meta.env?.DEV && typeof window !== "undefined")
    window.__santaHat = {
      force: (on = true) => {
        forced = on === null ? null : !!on;
      },
      info: () => ({
        worn,
        earned,
        popping: popAt >= 0 && lastNow - popAt < Math.max(POP, BURST),
        sway: sway ? sway.value.toArray().map((v) => +v.toFixed(3)) : null,
        tip: tip?.toArray(),
      }),
    };
  return update;
}
