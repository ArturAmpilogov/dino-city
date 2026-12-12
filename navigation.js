import { crosses } from "./footprint.js";

// Shortest paths around building footprints: a visibility graph whose nodes
// stand just outside every outward corner.
export function createNavigation(buildings, fixed, valid, radius = 1.3) {
  let revision,
    obstacles = [],
    nodes = [],
    edges = [],
    paths = new WeakMap();
  function sync(round, broken) {
    const key = round + "/" + broken.length;
    if (key === revision) return;
    revision = key;
    obstacles = buildings.filter((_, i) => !broken.includes(i)).concat(fixed);
    nodes = [];
    edges = [];
    paths = new WeakMap();
  }
  function clearShot(a, b) {
    // Fountains are low enough to shoot over.
    for (const h of obstacles)
      if (h.h && crosses(h, a.x, a.z, b.x, b.z)) return false;
    return true;
  }
  function driveable(a, b) {
    for (const h of obstacles)
      if (crosses(h, a.x, a.z, b.x, b.z, radius)) return false;
    return true;
  }
  function buildGraph() {
    const gap = radius + 0.65;
    for (const h of obstacles)
      for (let i = 0; i < h.n; i++) {
        const j = (i + h.n - 1) % h.n,
          k = (i + 1) % h.n;
        const x = h.p[i * 2],
          z = h.p[i * 2 + 1];
        let ax = x - h.p[j * 2],
          az = z - h.p[j * 2 + 1],
          bx = h.p[k * 2] - x,
          bz = h.p[k * 2 + 1] - z;
        const al = Math.hypot(ax, az),
          bl = Math.hypot(bx, bz);
        if (!al || !bl) continue;
        ax /= al;
        az /= al;
        bx /= bl;
        bz /= bl;
        // Only corners that point outward can lie on a shortest path.
        if (ax * bz - az * bx < 0.05) continue;
        let nx = az + bz,
          nz = -ax - bx;
        const nl = Math.hypot(nx, nz);
        nx /= nl;
        nz /= nl;
        const reach = gap / Math.max(0.5, nx * az - nz * ax);
        const px = x + nx * reach,
          pz = z + nz * reach;
        if (
          valid(px, pz, radius) &&
          !nodes.some((p) => Math.hypot(p.x - px, p.z - pz) < 2.5)
        )
          nodes.push({ x: px, z: pz });
      }
    edges = nodes.map(() => []);
    for (let i = 0; i < nodes.length; i++)
      for (let j = 0; j < i; j++) {
        const cost = Math.hypot(
          nodes[i].x - nodes[j].x,
          nodes[i].z - nodes[j].z,
        );
        // Long hops are always replaceable by shorter ones in a city grid.
        if (cost > 90 || !driveable(nodes[i], nodes[j])) continue;
        edges[i].push([j, cost]);
        edges[j].push([i, cost]);
      }
  }
  function route(start, goal) {
    if (!nodes.length) buildGraph();
    const n = nodes.length,
      prev = new Int16Array(n).fill(-1),
      used = new Uint8Array(n);
    const cost = nodes.map((p) =>
      driveable(start, p) ? Math.hypot(start.x - p.x, start.z - p.z) : Infinity,
    );
    let best = -1,
      bestCost = Infinity;
    while (true) {
      let i = -1,
        min = bestCost;
      for (let j = 0; j < n; j++)
        if (!used[j] && cost[j] < min) {
          i = j;
          min = cost[j];
        }
      if (i === -1) break;
      used[i] = 1;
      const total = min + Math.hypot(nodes[i].x - goal.x, nodes[i].z - goal.z);
      if (total < bestCost && driveable(nodes[i], goal)) {
        best = i;
        bestCost = total;
      }
      for (const [j, w] of edges[i])
        if (min + w < cost[j]) {
          cost[j] = min + w;
          prev[j] = i;
        }
    }
    const path = [];
    while (best >= 0) {
      path.push(nodes[best]);
      best = prev[best];
    }
    return path.reverse();
  }
  function waypoint(v, goal, dt) {
    if (driveable(v, goal)) return goal;
    let plan = paths.get(v);
    if (
      !plan ||
      (plan.refresh <= 0 &&
        (Math.hypot(goal.x - plan.x, goal.z - plan.z) > 2 || !plan.path.length))
    ) {
      plan = { ...goal, path: route(v, goal), refresh: 0.35 };
      paths.set(v, plan);
    }
    plan.refresh -= dt;
    if (
      plan.path.length &&
      Math.hypot(v.x - plan.path[0].x, v.z - plan.path[0].z) < 0.42
    )
      plan.path.shift();
    return plan.path[0] ?? goal;
  }
  return { sync, clearShot, waypoint };
}
