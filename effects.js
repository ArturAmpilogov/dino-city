import * as T from "three";

// Dust, sparks, debris and camera shake in two draw calls: one instanced mesh of
// camera-facing sprites and one of lit rock chunks. All motion is integrated on
// the CPU; each frame the live particles are packed into the first instance
// slots so the GPU only draws what is alive, and nothing at all when idle.

const SPRITES = 400,
  CHUNKS = 160,
  MAX_DT = 0.05;
const DUST = new T.Color(0xd8cbb4),
  STONE = new T.Color(0xc9a28f);
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

// Soft lumpy puff: a few overlapping radial blobs read as a cloud, not a disc.
function puffTexture() {
  const size = 64,
    canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d"),
    blob = (x, y, r, a) => {
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, `rgba(255,255,255,${a})`);
      grad.addColorStop(0.55, `rgba(255,255,255,${a * 0.45})`);
      grad.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, size, size);
    };
  blob(32, 32, 30, 0.8);
  // Fixed offsets keep the texture identical on every load.
  const lumps = [
    [22, 26, 14],
    [41, 24, 13],
    [36, 40, 15],
    [24, 40, 12],
    [32, 30, 11],
  ];
  for (const [x, y, r] of lumps) blob(x, y, r, 0.35);
  const texture = new T.CanvasTexture(canvas);
  texture.generateMipmaps = true;
  return texture;
}

// Irregular low-poly rock: icosahedron corners pushed in or out by a hash of
// their position, so faces that share a corner still meet after the change.
function rockGeometry() {
  const geometry = new T.IcosahedronGeometry(1, 0),
    pos = geometry.attributes.position,
    v = new T.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const h = Math.sin(v.x * 12.9898 + v.y * 78.233 + v.z * 37.719) * 43758.5453;
    v.multiplyScalar(0.72 + 0.5 * (h - Math.floor(h)));
    pos.setXYZ(i, v.x, v.y * 0.75, v.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

const vertexShader = /* glsl */ `
  attribute vec4 aPosSize;   // world position, size in metres
  attribute vec4 aColAlpha;  // linear colour, opacity
  attribute vec2 aRotAdd;    // sprite roll, 1 for additive sparks
  varying vec2 vUv;
  varying vec4 vColor;
  varying float vAdd;
  varying float vShade;
  #include <fog_pars_vertex>
  void main() {
    vUv = uv;
    vColor = aColAlpha;
    vAdd = aRotAdd.y;
    // Sunlit from above: the lower half of a puff is in its own shadow. Taken
    // before the roll so the light stays on top whichever way the puff spins.
    vShade = mix(0.64, 1.08, uv.y);
    float c = cos(aRotAdd.x), s = sin(aRotAdd.x);
    vec2 corner = mat2(c, s, -s, c) * position.xy * aPosSize.w;
    vec4 mvPosition = modelViewMatrix * vec4(aPosSize.xyz, 1.0);
    mvPosition.xy += corner;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

// Premultiplied output lets dust (alpha blend) and sparks (mostly additive)
// share one draw call with ONE / ONE_MINUS_SRC_ALPHA blending. Sparks keep a
// little alpha so their green still shows over the bright sunlit paving.
const fragmentShader = /* glsl */ `
  uniform sampler2D map;
  varying vec2 vUv;
  varying vec4 vColor;
  varying float vAdd;
  varying float vShade;
  #include <fog_pars_fragment>
  void main() {
    float t = texture2D(map, vUv).a;
    // Sparks use the puff's core only, which reads as a hot point of light.
    float a = mix(t, t * t * t * 2.2, vAdd) * vColor.a;
    if (a < 0.004) discard;
    vec3 col = vColor.rgb * mix(vShade, 1.0, vAdd);
    float fog = 0.0;
    #ifdef USE_FOG
      #ifdef FOG_EXP2
        fog = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
      #else
        fog = smoothstep(fogNear, fogFar, vFogDepth);
      #endif
      // Dust takes the fog colour like the city; sparks just fade out.
      col = mix(col, fogColor, fog * (1.0 - vAdd));
      a *= 1.0 - fog * vAdd;
      // Dust right in front of the lens would white out a phone screen.
      a *= mix(smoothstep(4.0, 16.0, vFogDepth), 1.0, vAdd);
    #endif
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - 0.6 * vAdd));
  }
`;

export function createEffects(scene) {
  // --- Sprites --------------------------------------------------------------
  const texture = puffTexture();
  const spriteGeometry = new T.PlaneGeometry(1, 1);
  const posSize = new T.InstancedBufferAttribute(new Float32Array(SPRITES * 4), 4),
    colAlpha = new T.InstancedBufferAttribute(new Float32Array(SPRITES * 4), 4),
    rotAdd = new T.InstancedBufferAttribute(new Float32Array(SPRITES * 2), 2);
  for (const a of [posSize, colAlpha, rotAdd]) a.setUsage(T.DynamicDrawUsage);
  spriteGeometry.setAttribute("aPosSize", posSize);
  spriteGeometry.setAttribute("aColAlpha", colAlpha);
  spriteGeometry.setAttribute("aRotAdd", rotAdd);
  const spriteMaterial = new T.ShaderMaterial({
    uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, { map: { value: null } }]),
    vertexShader,
    fragmentShader,
    fog: true,
    transparent: true,
    depthWrite: false,
    blending: T.CustomBlending,
    blendSrc: T.OneFactor,
    blendDst: T.OneMinusSrcAlphaFactor,
  });
  spriteMaterial.uniforms.map.value = texture;
  const sprites = new T.InstancedMesh(spriteGeometry, spriteMaterial, SPRITES);
  sprites.frustumCulled = false;
  sprites.count = 0;
  sprites.visible = false;
  // Drawn after the opaque city and other transparent objects so dust sits on top.
  sprites.renderOrder = 10;
  scene.add(sprites);

  // Particle state, one slot per index. life <= 0 marks a free slot; a negative
  // age is a start delay, which lets one call emit a plume over several seconds.
  const S = {
    x: new Float32Array(SPRITES),
    y: new Float32Array(SPRITES),
    z: new Float32Array(SPRITES),
    vx: new Float32Array(SPRITES),
    vy: new Float32Array(SPRITES),
    vz: new Float32Array(SPRITES),
    age: new Float32Array(SPRITES),
    life: new Float32Array(SPRITES),
    size0: new Float32Array(SPRITES),
    size1: new Float32Array(SPRITES),
    rot: new Float32Array(SPRITES),
    spin: new Float32Array(SPRITES),
    drag: new Float32Array(SPRITES),
    lift: new Float32Array(SPRITES),
    alpha: new Float32Array(SPRITES),
    fadeIn: new Float32Array(SPRITES),
    add: new Float32Array(SPRITES),
    r: new Float32Array(SPRITES),
    g: new Float32Array(SPRITES),
    b: new Float32Array(SPRITES),
  };
  let spriteCursor = 0;

  // A free slot if there is one, otherwise the oldest spawned (the ring cursor).
  function claim(life, cursor, count) {
    for (let k = 0; k < count; k++) {
      const i = (cursor + k) % count;
      if (life[i] <= 0) return i;
    }
    return cursor % count;
  }

  function sprite(o) {
    const i = claim(S.life, spriteCursor, SPRITES);
    spriteCursor = (i + 1) % SPRITES;
    S.x[i] = o.x;
    S.y[i] = o.y;
    S.z[i] = o.z;
    S.vx[i] = o.vx ?? 0;
    S.vy[i] = o.vy ?? 0;
    S.vz[i] = o.vz ?? 0;
    S.age[i] = -(o.delay ?? 0);
    S.life[i] = o.life;
    S.size0[i] = o.size0;
    S.size1[i] = o.size1 ?? o.size0;
    S.rot[i] = Math.random() * Math.PI * 2;
    S.spin[i] = (Math.random() - 0.5) * (o.spin ?? 0.6);
    S.drag[i] = o.drag ?? 1.5;
    S.lift[i] = o.lift ?? 0;
    S.alpha[i] = o.alpha ?? 0.8;
    S.fadeIn[i] = o.fadeIn ?? 0.08;
    S.add[i] = o.add ? 1 : 0;
    const c = o.color ?? DUST,
      tint = o.tint ?? 1;
    S.r[i] = c.r * tint;
    S.g[i] = c.g * tint;
    S.b[i] = c.b * tint;
  }

  // --- Chunks ---------------------------------------------------------------
  const rockMaterial = new T.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.95,
    metalness: 0,
    flatShading: true,
  });
  const chunks = new T.InstancedMesh(rockGeometry(), rockMaterial, CHUNKS);
  chunks.frustumCulled = false;
  // No shadow casting: it would add a third draw call in the shadow pass.
  chunks.castShadow = false;
  chunks.receiveShadow = false;
  chunks.setColorAt(0, STONE);
  chunks.instanceColor.setUsage(T.DynamicDrawUsage);
  chunks.instanceMatrix.setUsage(T.DynamicDrawUsage);
  chunks.count = 0;
  chunks.visible = false;
  scene.add(chunks);

  const C = {
    x: new Float32Array(CHUNKS),
    y: new Float32Array(CHUNKS),
    z: new Float32Array(CHUNKS),
    vx: new Float32Array(CHUNKS),
    vy: new Float32Array(CHUNKS),
    vz: new Float32Array(CHUNKS),
    rx: new Float32Array(CHUNKS),
    ry: new Float32Array(CHUNKS),
    rz: new Float32Array(CHUNKS),
    wx: new Float32Array(CHUNKS),
    wy: new Float32Array(CHUNKS),
    wz: new Float32Array(CHUNKS),
    size: new Float32Array(CHUNKS),
    age: new Float32Array(CHUNKS),
    life: new Float32Array(CHUNKS),
    // 0 flying, 1 bounced once, 2 resting; rest is the time it came to rest.
    phase: new Uint8Array(CHUNKS),
    rest: new Float32Array(CHUNKS),
    r: new Float32Array(CHUNKS),
    g: new Float32Array(CHUNKS),
    b: new Float32Array(CHUNKS),
  };
  let chunkCursor = 0;

  function chunk(x, y, z, vx, vy, vz, size, delay = 0) {
    const i = claim(C.life, chunkCursor, CHUNKS);
    chunkCursor = (i + 1) % CHUNKS;
    C.x[i] = x;
    C.y[i] = y;
    C.z[i] = z;
    C.vx[i] = vx;
    C.vy[i] = vy;
    C.vz[i] = vz;
    C.rx[i] = Math.random() * 6.3;
    C.ry[i] = Math.random() * 6.3;
    C.rz[i] = Math.random() * 6.3;
    C.wx[i] = (Math.random() - 0.5) * 12;
    C.wy[i] = (Math.random() - 0.5) * 12;
    C.wz[i] = (Math.random() - 0.5) * 12;
    C.size[i] = size;
    C.age[i] = -delay;
    C.life[i] = 7;
    C.phase[i] = 0;
    C.rest[i] = 0;
    // Tuff varies from pale pink to darker rust; some chunks are plaster grey.
    const shade = 0.75 + Math.random() * 0.35,
      grey = Math.random() < 0.2 ? 0.5 : 0;
    C.r[i] = (STONE.r * (1 - grey) + 0.6 * grey) * shade;
    C.g[i] = (STONE.g * (1 - grey) + 0.6 * grey) * shade;
    C.b[i] = (STONE.b * (1 - grey) + 0.6 * grey) * shade;
  }

  // --- Effects --------------------------------------------------------------
  const rand = (a, b) => a + Math.random() * (b - a);

  function stomp(x, z) {
    // Outward ground ring. With exponential drag k a puff travels v0 / k, so
    // r0 + v0 / k lands the ring edge near 8.5 m.
    const ring = 34;
    for (let k = 0; k < ring; k++) {
      const a = (k / ring) * Math.PI * 2 + rand(-0.08, 0.08),
        c = Math.cos(a),
        s = Math.sin(a),
        v = rand(15, 18.5);
      sprite({
        x: x + c * 1.4,
        y: rand(0.4, 0.9),
        z: z + s * 1.4,
        vx: c * v,
        vy: rand(0.4, 1.4),
        vz: s * v,
        drag: 2.6,
        lift: 0.3,
        life: rand(1.1, 1.5),
        size0: 1.4,
        size1: rand(3.2, 4.2),
        alpha: 0.9,
        tint: rand(0.98, 1.08),
      });
    }
    // A low billow at the foot, so the impact point reads too.
    for (let k = 0; k < 8; k++) {
      const a = rand(0, Math.PI * 2);
      sprite({
        x: x + Math.cos(a) * rand(0, 1.5),
        y: rand(0.5, 1.5),
        z: z + Math.sin(a) * rand(0, 1.5),
        vx: Math.cos(a) * rand(1, 3),
        vy: rand(1.5, 3),
        vz: Math.sin(a) * rand(1, 3),
        drag: 1.8,
        lift: 0.4,
        life: rand(1.2, 1.7),
        size0: 2,
        size1: 4.5,
        alpha: 0.6,
      });
    }
    for (let k = 0; k < 9; k++) {
      const a = rand(0, Math.PI * 2),
        v = rand(2, 5);
      chunk(
        x + Math.cos(a) * 1.2,
        0.4,
        z + Math.sin(a) * 1.2,
        Math.cos(a) * v,
        rand(6, 10),
        Math.sin(a) * v,
        rand(0.14, 0.32),
      );
    }
  }

  function step(x, z, scale = 1) {
    for (let k = 0; k < 5; k++) {
      const a = rand(0, Math.PI * 2),
        v = rand(1.5, 3) * scale;
      sprite({
        x: x + Math.cos(a) * 0.5 * scale,
        y: 0.3 * scale,
        z: z + Math.sin(a) * 0.5 * scale,
        vx: Math.cos(a) * v,
        vy: rand(0.4, 1) * scale,
        vz: Math.sin(a) * v,
        drag: 3,
        lift: 0.2,
        life: rand(0.7, 1),
        size0: 0.7 * scale,
        size1: 1.8 * scale,
        alpha: 0.5,
      });
    }
  }

  const sparkA = new T.Color(0x5cff1a),
    sparkB = new T.Color(0xffe14a),
    flashColor = new T.Color(0xd8ff8a);
  function dart(x, y, z) {
    sprite({ x, y, z, life: 0.22, size0: 4, size1: 1.5, alpha: 1, add: true, fadeIn: 0.01, color: flashColor });
    for (let k = 0; k < 16; k++) {
      // Uniform direction on a sphere.
      const u = rand(-1, 1),
        a = rand(0, Math.PI * 2),
        r = Math.sqrt(1 - u * u),
        v = rand(5, 8);
      sprite({
        x,
        y,
        z,
        vx: r * Math.cos(a) * v,
        vy: u * v + 1.5,
        vz: r * Math.sin(a) * v,
        drag: 4.5,
        lift: -3,
        life: rand(0.4, 0.65),
        size0: rand(0.8, 1.2),
        size1: 0.15,
        alpha: 1,
        add: true,
        fadeIn: 0.01,
        spin: 0,
        color: Math.random() < 0.5 ? sparkA : sparkB,
      });
    }
  }

  // Random point inside the footprint polygon, falling back to the centre.
  const spot = { x: 0, z: 0 };
  function inside(px, pz, p, n) {
    let hit = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = p[i * 2],
        zi = p[i * 2 + 1],
        xj = p[j * 2],
        zj = p[j * 2 + 1];
      if (zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) hit = !hit;
    }
    return hit;
  }
  function footprintSpot(b) {
    for (let k = 0; k < 8; k++) {
      spot.x = rand(b.minX, b.maxX);
      spot.z = rand(b.minZ, b.maxZ);
      if (!b.p || inside(spot.x, spot.z, b.p, b.n)) return spot;
    }
    spot.x = b.x;
    spot.z = b.z;
    return spot;
  }

  function collapse(b) {
    const h = b.h ?? 15,
      radius = Math.min(26, Math.max(5, Math.sqrt((b.area ?? 200) / Math.PI))),
      // Bigger buildings make more dust, capped so stomps still find free slots.
      count = Math.round(Math.min(130, 50 + radius * 3 + h));
    for (let k = 0; k < count; k++) {
      const s = footprintSpot(b),
        dx = s.x - b.x,
        dz = s.z - b.z,
        d = Math.max(0.001, Math.hypot(dx, dz)),
        early = k < count * 0.45;
      if (early) {
        // Ground surge: the falling mass pushes dust out from the base.
        const v = rand(4, 9) * (0.6 + radius / 25);
        sprite({
          x: s.x,
          y: rand(0.5, h * 0.25),
          z: s.z,
          vx: (dx / d) * v,
          vy: rand(0.5, 2.5),
          vz: (dz / d) * v,
          drag: 1.1,
          lift: 0.9,
          life: rand(3.5, 5),
          delay: rand(0, 0.5),
          size0: radius * 0.35 + 2,
          size1: radius * 0.55 + rand(4, 7),
          alpha: 0.72,
          fadeIn: 0.15,
          spin: 0.4,
          tint: rand(0.86, 1),
        });
      } else {
        // Rising column from the collapsing walls, lighter as it climbs.
        sprite({
          x: s.x,
          y: rand(h * 0.2, h * 0.9),
          z: s.z,
          vx: (dx / d) * rand(0.5, 2),
          vy: rand(2, 5),
          vz: (dz / d) * rand(0.5, 2),
          drag: 0.8,
          lift: 1.4,
          life: rand(3.8, 5.5),
          delay: rand(0, 1.2),
          size0: radius * 0.3 + 3,
          size1: radius * 0.5 + rand(6, 9),
          alpha: 0.62,
          fadeIn: 0.25,
          spin: 0.3,
          tint: rand(0.95, 1.06),
        });
      }
    }
    const pieces = Math.round(Math.min(48, 18 + radius * 1.4));
    for (let k = 0; k < pieces; k++) {
      const s = footprintSpot(b),
        dx = s.x - b.x,
        dz = s.z - b.z,
        d = Math.max(0.001, Math.hypot(dx, dz)),
        v = rand(1, 5);
      chunk(s.x, rand(h * 0.55, h), s.z, (dx / d) * v, rand(-1, 4), (dz / d) * v, rand(0.3, 1), rand(0, 0.7));
    }
  }

  // --- Camera shake ---------------------------------------------------------
  // Trauma model: shake grows with trauma squared, so small hits stay subtle.
  let trauma = 0,
    clock = 0;
  function shake(strength) {
    trauma = Math.min(1, trauma + Math.max(0, strength));
  }
  // Sum of sines per axis: smooth, aperiodic enough, and allocation free.
  const wobble = (t, a, b, c) => (Math.sin(t * a) + Math.sin(t * b + 1.7) * 0.6 + Math.sin(t * c + 4.1) * 0.3) / 1.9;
  const right = new T.Vector3(),
    up = new T.Vector3();

  // --- Per-frame update -----------------------------------------------------
  const matrix = new T.Matrix4(),
    quat = new T.Quaternion(),
    euler = new T.Euler(),
    pos = new T.Vector3(),
    scale = new T.Vector3(),
    color = new T.Color();

  function updateSprites(dt) {
    const ps = posSize.array,
      ca = colAlpha.array,
      ra = rotAdd.array;
    let live = 0;
    for (let i = 0; i < SPRITES; i++) {
      if (S.life[i] <= 0) continue;
      const age = (S.age[i] += dt);
      if (age < 0) continue;
      const t = age / S.life[i];
      if (t >= 1) {
        S.life[i] = 0;
        continue;
      }
      const drag = Math.exp(-S.drag[i] * dt);
      S.vx[i] *= drag;
      S.vz[i] *= drag;
      S.vy[i] = S.vy[i] * drag + S.lift[i] * dt;
      S.x[i] += S.vx[i] * dt;
      S.y[i] = Math.max(0.2, S.y[i] + S.vy[i] * dt);
      S.z[i] += S.vz[i] * dt;
      S.rot[i] += S.spin[i] * dt;
      // Fast ease-out growth; fade in quickly, then out slowly over the rest.
      const grow = 1 - (1 - t) * (1 - t),
        size = S.size0[i] + (S.size1[i] - S.size0[i]) * grow,
        fadeIn = Math.min(1, age / S.fadeIn[i]),
        fadeOut = 1 - t,
        a = S.alpha[i] * fadeIn * fadeOut * (S.add[i] ? 1 : fadeOut * 0.5 + 0.5);
      const j4 = live * 4,
        j2 = live * 2;
      ps[j4] = S.x[i];
      ps[j4 + 1] = S.y[i];
      ps[j4 + 2] = S.z[i];
      ps[j4 + 3] = size;
      ca[j4] = S.r[i];
      ca[j4 + 1] = S.g[i];
      ca[j4 + 2] = S.b[i];
      ca[j4 + 3] = a;
      ra[j2] = S.rot[i];
      ra[j2 + 1] = S.add[i];
      live++;
    }
    sprites.count = live;
    sprites.visible = live > 0;
    if (live > 0) {
      for (const attr of [posSize, colAlpha, rotAdd]) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, live * attr.itemSize);
        attr.needsUpdate = true;
      }
    }
  }

  function updateChunks(dt) {
    let live = 0;
    const gravity = 22; // a bit above 9.8 so metre-scale chunks fall snappily at game scale
    for (let i = 0; i < CHUNKS; i++) {
      if (C.life[i] <= 0) continue;
      const age = (C.age[i] += dt);
      if (age < 0) continue;
      const size = C.size[i],
        floor = size * 0.55;
      if (C.phase[i] < 2) {
        const drag = Math.exp(-0.25 * dt);
        C.vx[i] *= drag;
        C.vz[i] *= drag;
        C.vy[i] -= gravity * dt;
        C.x[i] += C.vx[i] * dt;
        C.y[i] += C.vy[i] * dt;
        C.z[i] += C.vz[i] * dt;
        C.rx[i] += C.wx[i] * dt;
        C.ry[i] += C.wy[i] * dt;
        C.rz[i] += C.wz[i] * dt;
        if (C.y[i] <= floor && C.vy[i] < 0) {
          C.y[i] = floor;
          if (C.phase[i] === 0 && C.vy[i] < -2) {
            // One damped bounce, then the next touch settles it.
            C.vy[i] *= -0.32;
            C.vx[i] *= 0.55;
            C.vz[i] *= 0.55;
            C.wx[i] *= 0.5;
            C.wy[i] *= 0.5;
            C.wz[i] *= 0.5;
            C.phase[i] = 1;
          } else {
            C.phase[i] = 2;
            C.rest[i] = age;
          }
        }
      }
      // Rest a moment, then shrink into the ground; also cap total lifetime.
      let shrink = 1;
      if (C.phase[i] === 2) shrink = 1 - Math.max(0, age - C.rest[i] - 1.8) / 0.7;
      if (age > C.life[i]) shrink = 0;
      if (shrink <= 0) {
        C.life[i] = 0;
        continue;
      }
      pos.set(C.x[i], C.phase[i] === 2 ? floor * shrink : C.y[i], C.z[i]);
      quat.setFromEuler(euler.set(C.rx[i], C.ry[i], C.rz[i]));
      scale.setScalar(size * shrink);
      chunks.setMatrixAt(live, matrix.compose(pos, quat, scale));
      chunks.setColorAt(live, color.setRGB(C.r[i], C.g[i], C.b[i], T.LinearSRGBColorSpace));
      live++;
    }
    chunks.count = live;
    chunks.visible = live > 0;
    if (live > 0) {
      chunks.instanceMatrix.clearUpdateRanges();
      chunks.instanceMatrix.addUpdateRange(0, live * 16);
      chunks.instanceMatrix.needsUpdate = true;
      chunks.instanceColor.clearUpdateRanges();
      chunks.instanceColor.addUpdateRange(0, live * 3);
      chunks.instanceColor.needsUpdate = true;
    }
  }

  function updateShake(dt, camera) {
    trauma = Math.max(0, trauma - dt * 1.2);
    if (!camera || trauma <= 0 || reducedMotion.matches) return;
    const k = trauma * trauma,
      t = clock;
    // Offsets along the camera's own axes, so the shake is the same from any view.
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);
    camera.position.addScaledVector(right, k * 0.45 * wobble(t, 31, 47, 73));
    camera.position.addScaledVector(up, k * 0.35 * wobble(t, 37, 53, 79));
    camera.rotateZ(k * 0.022 * wobble(t, 29, 43, 67));
    camera.rotateX(k * 0.012 * wobble(t, 41, 59, 83));
    camera.updateMatrixWorld();
  }

  function update(dt, camera) {
    dt = Math.min(MAX_DT, Math.max(0, dt));
    clock += dt;
    updateSprites(dt);
    updateChunks(dt);
    if (camera) camera.updateMatrixWorld();
    updateShake(dt, camera);
  }

  function dispose() {
    scene.remove(sprites, chunks);
    spriteGeometry.dispose();
    spriteMaterial.dispose();
    texture.dispose();
    chunks.geometry.dispose();
    rockMaterial.dispose();
    sprites.dispose();
    chunks.dispose();
  }

  return { stomp, collapse, step, dart, shake, update, dispose };
}
