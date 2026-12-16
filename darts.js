// Veterinary darts: the host simulates each dart along a fixed lob, and every
// peer draws it from the same snapshot record against a shared round clock,
// so the flight, the hit and the reaction land at the same moment everywhere.
//
// A dart record (host-authored, carried in the snapshot):
//   id, v      dart id, firing van
//   x, y, z    launch point
//   ax, ay, az aim point (where the dinosaur was predicted to be)
//   lob        extra height at mid-flight, metres
//   t0, t1     launch and arrival time on the round clock
//   out        0 in flight, "hit", "miss" or "wall"
//   ex, ey, ez end point (on the body, on the ground or in a wall)
//   te         time the dart stops (t1 for a hit)
//   dmg        rage it takes on a hit
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const DART_SPEED = 30,
  DART_HEIGHT = 2.3,
  // Hip and flank height, where a dart that hits sticks (thigh muscle).
  BODY_HEIGHT = 6.8,
  HIT_RADIUS = 2.6,
  STUCK_TIME = 1.2;

// Body outline at BODY_HEIGHT above the feet: metres from the dinosaur's
// centre to its skin every 10 degrees, clockwise from straight ahead, as
// measured on the baked mesh walking (from the outside in: the first skin a
// dart meets). Long fore and aft (chest, tail), narrow at the flanks.
// Rebake the dinosaur, re-measure this.
const OUTLINE = [
  4.8, 4.5, 3.93, 3.92, 2.61, 2.31, 2.1, 2.08, 2.73, 2.99, 3.13, 3.26, 3.42, 3.61, 3.93, 4.24, 4.44, 4.96,
  5.61, 4.95, 4.53, 4.34, 4.04, 3.71, 3.49, 3.35, 3.23, 3.1, 2.88, 2.16, 2.2, 2.42, 2.75, 3.42, 4.65, 4.63,
];
// The skin facing the point (fromX, fromZ), for a dinosaur at (x, z) heading
// a. Host and guests compute the same point, so the dart's last flight, its
// burst and the stuck shaft all meet the visible hide.
export function surfacePoint(x, z, a, fromX, fromZ, out) {
  const dx = fromX - x,
    dz = fromZ - z,
    l = Math.hypot(dx, dz) || 1;
  let ang = (Math.atan2(dx, dz) - a) / ((2 * Math.PI) / OUTLINE.length);
  ang = ((ang % OUTLINE.length) + OUTLINE.length) % OUTLINE.length;
  const i = Math.floor(ang),
    f = ang - i,
    // A few centimetres in, so the tip is seated in the hide.
    r = OUTLINE[i] * (1 - f) + OUTLINE[(i + 1) % OUTLINE.length] * f - 0.06;
  out.x = x + (dx / l) * r;
  out.z = z + (dz / l) * r;
  return out;
}

// Point along the lob at s (0 launch, 1 aim point, beyond 1 the fall).
export function dartPoint(d, s, out) {
  out.x = d.x + (d.ax - d.x) * s;
  out.z = d.z + (d.az - d.z) * s;
  out.y = d.y + (d.ay - d.y) * s + d.lob * 4 * s * (1 - s);
  return out;
}
function dartTangent(d, s, out) {
  out.x = d.ax - d.x;
  out.z = d.az - d.z;
  out.y = d.ay - d.y + d.lob * 4 * (1 - 2 * s);
  return out;
}

// Where a missed dart stops: the first wall it enters or the ground.
// `solid(x, y, z)` says whether that point is inside a standing block.
export function missEnd(d, solid) {
  const p = { x: 0, y: 0, z: 0 };
  for (let s = 1.04; s < 4; s += 0.04) {
    dartPoint(d, s, p);
    if (p.y <= 0.05) return { ...p, y: 0.05, s, kind: "miss" };
    if (solid(p.x, p.y, p.z)) return { ...p, s, kind: "wall" };
  }
  return { ...p, s: 4, kind: "miss" };
}

const MAX = 8,
  SEG = 14,
  TRAIL = 0.2;

function dartGeometry() {
  // Shaft, needle and two crossed orange fins, pointing down +z, about 2 m
  // long: large enough to read at phone size, smaller than a van.
  const parts = [];
  const paint = (g, r, gr, b) => {
    if (g.index) g = g.toNonIndexed();
    const n = g.attributes.position.count,
      c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set([r, gr, b], i * 3);
    g.setAttribute("color", new T.BufferAttribute(c, 3));
    g.deleteAttribute("uv");
    g.deleteAttribute("normal");
    return g;
  };
  const shaft = new T.CylinderGeometry(0.1, 0.1, 1.1, 6, 1);
  shaft.rotateX(Math.PI / 2);
  // A steel-grey shaft: pure white vanished against snow and read as a spear.
  parts.push(paint(shaft, 0.62, 0.68, 0.74));
  const needle = new T.ConeGeometry(0.1, 0.5, 6, 1);
  needle.rotateX(Math.PI / 2);
  needle.translate(0, 0, 0.8);
  parts.push(paint(needle, 0.55, 0.62, 0.7));
  for (const turn of [0, Math.PI / 2]) {
    const fin = new T.BufferGeometry();
    fin.setAttribute(
      "position",
      new T.BufferAttribute(
        new Float32Array([
          -0.34, 0, -0.75, 0.34, 0, -0.75, 0, 0, -0.2,
          -0.34, 0, -0.75, 0, 0, -0.2, 0.34, 0, -0.75,
        ]),
        3,
      ),
    );
    fin.rotateZ(turn);
    parts.push(paint(fin, 1, 0.38, 0.05));
  }
  return mergeGeometries(parts).scale(0.95, 0.95, 0.95);
}

export function createDarts(scene) {
  const heads = new T.InstancedMesh(
    dartGeometry(),
    new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }),
    MAX,
  );
  heads.count = 0;
  heads.frustumCulled = false;
  scene.add(heads);
  // A short, fine, fading trail behind each dart, depth-tested so it never
  // paints over the dinosaur or a building. One strip per dart, one draw call.
  const verts = MAX * SEG * 2;
  const position = new T.BufferAttribute(new Float32Array(verts * 3), 3);
  const color = new T.BufferAttribute(new Float32Array(verts * 4), 4);
  position.setUsage(T.DynamicDrawUsage);
  color.setUsage(T.DynamicDrawUsage);
  const index = [];
  for (let k = 0; k < MAX; k++)
    for (let i = 0; i < SEG - 1; i++) {
      const a = (k * SEG + i) * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  const strip = new T.BufferGeometry();
  strip.setAttribute("position", position);
  strip.setAttribute("color", color);
  strip.setIndex(index);
  const tracer = new T.Mesh(
    strip,
    new T.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
    }),
  );
  tracer.frustumCulled = false;
  tracer.renderOrder = 2;
  scene.add(tracer);

  const p = { x: 0, y: 0, z: 0 },
    q = { x: 0, y: 0, z: 0 },
    tan = { x: 0, y: 0, z: 0 },
    body = { x: 0, y: 0, z: 0 },
    m = new T.Matrix4(),
    quat = new T.Quaternion(),
    one = new T.Vector3(1, 1, 1),
    dir = new T.Vector3(),
    fwd = new T.Vector3(0, 0, 1),
    pos = new T.Vector3(),
    eye = new T.Vector3(),
    side = new T.Vector3(),
    view = new T.Vector3(),
    eyePos = new T.Vector3();
  const fired = new Map(),
    stuck = new Map();

  // The part of the body facing the dart, where a hit dart ends.
  function bodyPoint(d, dino) {
    // Toward the shooter: the side of the body the dart arrives on.
    surfacePoint(dino.x, dino.z, dino.a ?? 0, dino.x + (d.x - d.ax), dino.z + (d.z - d.az), body);
    body.y = BODY_HEIGHT + (dino.y ?? 0);
    return body;
  }
  // Flight point at clock time, bending onto the body when the dart is going
  // to hit, so it visibly ends on the moving dinosaur.
  function flight(d, s, dino, out) {
    dartPoint(d, s, out);
    const homing =
      d.out === "hit" ||
      (!d.out && Math.hypot(dino.x - d.ax, dino.z - d.az) < HIT_RADIUS);
    if (homing && s > 0.5) {
      const w = T.MathUtils.smoothstep(s, 0.5, 1);
      bodyPoint(d, dino);
      out.x += (body.x - d.ax) * w;
      out.y += (body.y - d.ay) * w;
      out.z += (body.z - d.az) * w;
    }
    return out;
  }
  function writeStrip(k, d, s0, s1, dino, camera) {
    eye.copy(camera.position);
    for (let i = 0; i < SEG; i++) {
      const u = i / (SEG - 1),
        s = s0 + (s1 - s0) * u;
      flight(d, s, dino, q);
      dartTangent(d, s, tan);
      pos.set(q.x, q.y, q.z);
      view.subVectors(eye, pos);
      side.set(tan.x, tan.y, tan.z).cross(view).normalize();
      // A fine line: a few centimetres at the tail, under 0.2 m at the fins.
      const w = (0.02 + 0.07 * u) * legible(view.length());
      const o = (k * SEG + i) * 2;
      position.setXYZ(o, q.x + side.x * w, q.y + side.y * w, q.z + side.z * w);
      position.setXYZ(o + 1, q.x - side.x * w, q.y - side.y * w, q.z - side.z * w);
      const a = 0.6 * u * Math.sqrt(u);
      color.setXYZW(o, 1, 0.5, 0.12, a);
      color.setXYZW(o + 1, 1, 0.5, 0.12, a);
    }
  }
  // Grow with distance from the camera, so a dart keeps roughly the same
  // size on screen from the close street view to the far phone view.
  const legible = (distance) => Math.min(1.5, Math.max(1, distance / 30));
  // `back` slides the dart back along its heading, so one stuck in the body
  // shows its whole shaft and fins outside it.
  function placeHead(n, x, y, z, tx, ty, tz, back = 0) {
    dir.set(tx, ty, tz).normalize();
    quat.setFromUnitVectors(fwd, dir);
    pos.set(x, y, z);
    const k = legible(pos.distanceTo(eyePos));
    pos.addScaledVector(dir, -back * k);
    one.setScalar(k);
    m.compose(pos, quat, one);
    heads.setMatrixAt(n, m);
  }

  // Draws every dart at `clock` and reports each arrival once through
  // `events` ({ type: "hit" | "miss" | "wall", dart, x, y, z }).
  // `dino` is the drawn dinosaur ({ x, z, y, a }).
  function update(active, clock, list, dino, camera, events) {
    let n = 0,
      strips = 0;
    eyePos.copy(camera.position);
    const live = active && list ? list : [];
    for (const id of fired.keys())
      if (!live.some((d) => d.id === id)) {
        fired.delete(id);
        stuck.delete(id);
      }
    for (const d of live) {
      if (n >= MAX) break;
      if (clock < d.t0) continue;
      const span = Math.max(0.05, d.t1 - d.t0);
      let s = (clock - d.t0) / span;
      const end = d.out === "hit" ? 1 : d.out ? (d.te - d.t0) / span : 1;
      // An undecided dart waits at the aim point for the host's verdict.
      const done = d.out && s >= end - 1e-6;
      if (done && !fired.has(d.id)) {
        fired.set(d.id, true);
        // A late snapshot (a guest joining, a stalled tab) skips stale bursts.
        if (clock - (d.t0 + end * span) < 0.6)
          events.push({ type: d.out, dart: d, x: d.ex, y: d.ey, z: d.ez });
        if (d.out === "hit") {
          // Pin the dart to the body in the dinosaur's own frame.
          const c = Math.cos(-dino.a),
            sn = Math.sin(-dino.a),
            ox = d.ex - dino.x,
            oz = d.ez - dino.z;
          dartTangent(d, 1, tan);
          stuck.set(d.id, {
            x: ox * c + oz * sn,
            z: -ox * sn + oz * c,
            y: d.ey - (dino.y ?? 0),
            tx: tan.x * c + tan.z * sn,
            tz: -tan.x * sn + tan.z * c,
            ty: tan.y,
          });
        }
      }
      if (done && clock - (d.t0 + end * span) > STUCK_TIME) continue;
      if (done && d.out === "hit") {
        const k = stuck.get(d.id);
        if (!k) continue;
        const c = Math.cos(dino.a),
          sn = Math.sin(dino.a);
        // The struck dart quivers in the hide for half a second: the contact
        // reads on the body itself, not only in the HUD.
        const since = clock - (d.t0 + end * span),
          quiver = 0.35 * Math.exp(-since * 7) * Math.sin(since * 55);
        placeHead(
          n++,
          dino.x + k.x * c + k.z * sn,
          (dino.y ?? 0) + k.y,
          dino.z - k.x * sn + k.z * c,
          k.tx * c + k.tz * sn - quiver * (k.tz * c - k.tx * sn),
          k.ty + quiver,
          -k.tx * sn + k.tz * c + quiver * (k.tx * c + k.tz * sn),
          0.9,
        );
        continue;
      }
      s = Math.min(s, end);
      flight(d, s, dino, p);
      dartTangent(d, s, tan);
      if (s >= 1 && d.out === "hit") {
        tan.x = body.x - d.x;
        tan.z = body.z - d.z;
      }
      placeHead(n++, p.x, p.y, p.z, tan.x, tan.y, tan.z);
      // Only in the air: a dart that has arrived (or waits for the host's
      // verdict at the body) leaves no trail lying across the dinosaur.
      if (!done && s < 1 && strips < MAX) {
        // A short trail that starts behind the fins, not on the dart.
        const len = Math.hypot(d.ax - d.x, d.az - d.z) || 1,
          k = legible(eyePos.distanceTo(pos.set(p.x, p.y, p.z))),
          s1 = Math.max(0, s - (1.4 * k) / len),
          s0 = Math.max(0, s1 - TRAIL / span);
        if (s1 > s0) writeStrip(strips++, d, s0, s1, dino, camera);
      }
    }
    heads.count = n;
    heads.instanceMatrix.needsUpdate = true;
    strip.setDrawRange(0, strips * (SEG - 1) * 6);
    position.needsUpdate = color.needsUpdate = strips > 0;
    tracer.visible = strips > 0;
  }
  return { update };
}
