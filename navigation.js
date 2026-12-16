import { crosses } from "./footprint.js";

// Shortest paths around building footprints: a visibility graph whose nodes
// stand just outside every outward corner.
// PLAYER-17 NAV: the 450 m circle has some 470 footprints and a few thousand
// corner nodes, so the graph keeps two uniform grids (obstacles and nodes)
// and line tests only look at footprints the segment's box reaches. A
// building broken in the same round updates the graph in place (its corner
// nodes go, the hops its box blocked are tested again, neighbours' corners
// it covered are added) instead of rebuilding it; a new round rebuilds.
const CELL = 24; // obstacle grid, metres
const HOP = 90; // longest graph edge, metres (also the node grid's cell)
const key = (i, j) => i * 4096 + j;

// DC38: fixed is read live (a builder that loads late pushes its outlines
// into it, and the clean graph is then rebuilt); skip(block) leaves a block
// out of this graph (the giant's walks over fountains). sync()'s third
// argument lists fixed blocks gone this round (smashed market kiosks),
// removed in place like a broken building.
export function createNavigation(buildings, fixed, valid, radius = 1.3, skip = null) {
  let revision = null,
    round = null,
    removed = new Set(),
    cleared = new Set(),
    fixedSeen = fixed.length,
    obstacles = [],
    grid = new Map(),
    stamp = 1,
    nodes = [],
    edges = [],
    nodeGrid = new Map(),
    built = false,
    base = null,
    paths = new WeakMap();
  // Per-instance marks on the shared footprints (the vans' and the giant's
  // graphs read the same building objects).
  const SEEN = Symbol("seen"),
    GONE = Symbol("gone");
  const cellOf = (v) => Math.floor(v / CELL);

  function index() {
    grid = new Map();
    for (const h of obstacles) addToGrid(h);
  }
  function addToGrid(h) {
    for (let i = cellOf(h.minX - 3); i <= cellOf(h.maxX + 3); i++)
      for (let j = cellOf(h.minZ - 3); j <= cellOf(h.maxZ + 3); j++) {
        const k = key(i, j);
        let list = grid.get(k);
        if (!list) grid.set(k, (list = []));
        list.push(h);
      }
  }
  // Every live obstacle whose grid cells meet the box round a segment, each
  // once (marked with a running stamp).
  function* near(ax, az, bx, bz, r) {
    stamp++;
    const i0 = cellOf(Math.min(ax, bx) - r),
      i1 = cellOf(Math.max(ax, bx) + r),
      j0 = cellOf(Math.min(az, bz) - r),
      j1 = cellOf(Math.max(az, bz) + r);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const list = grid.get(key(i, j));
        if (!list) continue;
        for (const h of list) {
          if (h[SEEN] === stamp || h[GONE]) continue;
          h[SEEN] = stamp;
          yield h;
        }
      }
  }

  const own = () => (skip ? fixed.filter((h) => !skip(h)) : fixed.slice());
  function sync(r, broken, smashed = []) {
    const keyNow = r + "/" + broken.length + "/" + smashed.length + "/" + fixed.length;
    if (keyNow === revision) return;
    revision = keyNow;
    // A builder added outlines since the clean graph was made: start over.
    if (fixed.length !== fixedSeen) {
      fixedSeen = fixed.length;
      base = null;
      round = null;
    }
    const now = new Set(broken),
      gone = broken.filter((i) => !removed.has(i)),
      kept = new Set(smashed),
      freed = smashed.filter((h) => !cleared.has(h));
    // Same round and only new breaks: update in place.
    if (round === r && [...removed].every((i) => now.has(i)) && [...cleared].every((h) => kept.has(h))) {
      for (const i of gone) {
        removed.add(i);
        removeObstacle(buildings[i]);
      }
      for (const h of freed) {
        cleared.add(h);
        if (!skip?.(h)) removeObstacle(h);
      }
      paths = new WeakMap();
      return;
    }
    round = r;
    removed = new Set(broken);
    cleared = kept;
    for (const h of fixed) h[GONE] = false;
    // A new round with nothing broken starts from a copy of the clean graph
    // (built once, see warm() below), so a rematch never rebuilds it.
    if (!broken.length && !smashed.length && base) {
      for (const h of buildings) h[GONE] = false;
      obstacles = base.obstacles;
      grid = base.grid;
      restore();
      paths = new WeakMap();
      return;
    }
    for (const h of buildings) h[GONE] = false;
    obstacles = buildings.filter((_, i) => !removed.has(i)).concat(own());
    for (const h of buildings) if (!obstacles.includes(h)) h[GONE] = true;
    for (const h of cleared) h[GONE] = true;
    index();
    nodes = [];
    edges = [];
    nodeGrid = new Map();
    built = false;
    paths = new WeakMap();
  }
  function clearShot(a, b) {
    // Fountains are low enough to shoot over.
    for (const h of near(a.x, a.z, b.x, b.z, 0)) if (h.h && crosses(h, a.x, a.z, b.x, b.z)) return false;
    return true;
  }
  function driveable(a, b) {
    for (const h of near(a.x, a.z, b.x, b.z, radius)) if (crosses(h, a.x, a.z, b.x, b.z, radius)) return false;
    return true;
  }

  // Candidate corner points of one footprint.
  function corners(h, out) {
    const gap = radius + 0.65;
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
      out.push({ x: x + nx * reach, z: z + nz * reach, owner: h });
    }
  }
  const nodeCell = (p) => key(Math.floor(p.x / HOP) + 2048, Math.floor(p.z / HOP) + 2048);
  function* nodesNear(x, z) {
    const i = Math.floor(x / HOP) + 2048,
      j = Math.floor(z / HOP) + 2048;
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++) {
        const list = nodeGrid.get(key(i + di, j + dj));
        if (list) yield* list;
      }
  }
  // Adds a candidate node if it is free and not within 2.5 m of another,
  // and links it to every node it can drive to in one hop.
  function addNode(c) {
    for (const q of nodesNear(c.x, c.z)) if (!q.dead && Math.hypot(q.x - c.x, q.z - c.z) < 2.5) return;
    if (!valid(c.x, c.z, radius)) return;
    c.id = nodes.length;
    nodes.push(c);
    edges.push([]);
    link(c);
    const k = nodeCell(c);
    let list = nodeGrid.get(k);
    if (!list) nodeGrid.set(k, (list = []));
    list.push(c);
  }
  function link(c) {
    for (const q of nodesNear(c.x, c.z)) {
      if (q === c || q.dead) continue;
      const cost = Math.hypot(q.x - c.x, q.z - c.z);
      // Long hops are always replaceable by shorter ones in a city grid.
      if (cost > HOP || !driveable(c, q)) continue;
      edges[c.id].push([q.id, cost]);
      edges[q.id].push([c.id, cost]);
    }
  }
  function buildGraph() {
    nodes = [];
    edges = [];
    nodeGrid = new Map();
    const cand = [];
    for (const h of obstacles) if (!h[GONE]) corners(h, cand);
    for (const c of cand) addNode(c);
    built = true;
    if (!removed.size && !cleared.size && !base) base = { obstacles, grid, nodes: nodes.map((p) => ({ ...p })), edges: edges.map((e) => e.slice()) };
  }
  function restore() {
    nodes = base.nodes.map((p) => ({ ...p }));
    edges = base.edges.map((e) => e.slice());
    nodeGrid = new Map();
    for (const p of nodes) {
      const k = nodeCell(p);
      let list = nodeGrid.get(k);
      if (!list) nodeGrid.set(k, (list = []));
      list.push(p);
    }
    built = true;
  }
  // The clean graph is built once, off the play loop: right after the
  // module loads (while the page is still loading its textures), not at the
  // first route a vehicle asks for in a live round. An idle callback could
  // wait until play, since the lobby renders every frame.
  function warm() {
    if (base || built) return;
    if (round === null) {
      round = -1;
      removed = new Set();
      fixedSeen = fixed.length;
      obstacles = buildings.concat(own());
      index();
    }
    if (!removed.size) buildGraph();
  }
  if (typeof setTimeout === "function") setTimeout(warm, 0);
  // A building broken in this round: its own corner nodes go, hops whose box
  // meets its box are tested again, and corners of nearby footprints that it
  // covered (rejected by valid before) are tried again.
  function removeObstacle(h) {
    h[GONE] = true;
    if (!built) return;
    const pad = radius + HOP;
    for (const p of nodes) if (p.owner === h) p.dead = true;
    const near = nodes.filter((p) => !p.dead && p.x > h.minX - pad && p.x < h.maxX + pad && p.z > h.minZ - pad && p.z < h.maxZ + pad);
    for (const p of near) {
      const have = new Set(edges[p.id].map((e) => e[0]));
      for (const q of nodesNear(p.x, p.z)) {
        if (q.id <= p.id || q.dead || have.has(q.id)) continue;
        // Only hops whose box reaches the broken footprint can have opened.
        if (
          Math.max(p.x, q.x) < h.minX - radius ||
          Math.min(p.x, q.x) > h.maxX + radius ||
          Math.max(p.z, q.z) < h.minZ - radius ||
          Math.min(p.z, q.z) > h.maxZ + radius
        )
          continue;
        const cost = Math.hypot(q.x - p.x, q.z - p.z);
        if (cost > HOP || !driveable(p, q)) continue;
        edges[p.id].push([q.id, cost]);
        edges[q.id].push([p.id, cost]);
      }
    }
    const cand = [];
    for (const o of near2(h, radius + 3)) corners(o, cand);
    for (const c of cand) addNode(c);
  }
  function near2(h, pad) {
    return [...near(h.minX - pad, h.minZ - pad, h.maxX + pad, h.maxZ + pad, 0)];
  }

  // Binary heap of [cost, node] for the search.
  function route(start, goal) {
    if (!built) buildGraph();
    const n = nodes.length,
      prev = new Int32Array(n).fill(-1),
      used = new Uint8Array(n),
      cost = new Float64Array(n).fill(Infinity),
      heap = [];
    const push = (c, i) => {
      heap.push([c, i]);
      let k = heap.length - 1;
      while (k > 0) {
        const up = (k - 1) >> 1;
        if (heap[up][0] <= heap[k][0]) break;
        [heap[up], heap[k]] = [heap[k], heap[up]];
        k = up;
      }
    };
    const pop = () => {
      const top = heap[0],
        last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let k = 0;
        for (;;) {
          const l = 2 * k + 1,
            r = l + 1;
          let m = k;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === k) break;
          [heap[m], heap[k]] = [heap[k], heap[m]];
          k = m;
        }
      }
      return top;
    };
    // Entry hops: nodes within one hop first; anywhere if none is in reach.
    const seed = (list) => {
      for (const p of list) {
        if (p.dead) continue;
        const d = Math.hypot(start.x - p.x, start.z - p.z);
        if (d < cost[p.id] && driveable(start, p)) {
          cost[p.id] = d;
          push(d, p.id);
        }
      }
    };
    seed(nodesNear(start.x, start.z));
    if (!heap.length) seed(nodes);
    let best = -1,
      bestCost = Infinity;
    while (heap.length) {
      const [min, i] = pop();
      if (used[i] || min > cost[i]) continue;
      if (min >= bestCost) break;
      used[i] = 1;
      const total = min + Math.hypot(nodes[i].x - goal.x, nodes[i].z - goal.z);
      if (total < bestCost && driveable(nodes[i], goal)) {
        best = i;
        bestCost = total;
      }
      for (const [j, w] of edges[i])
        if (!nodes[j].dead && min + w < cost[j]) {
          cost[j] = min + w;
          prev[j] = i;
          push(cost[j], j);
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
  return {
    sync,
    clearShot,
    waypoint,
    // For tests and QA: a route, and the live graph's size.
    route,
    stats: () => ({ nodes: nodes.filter((p) => !p.dead).length, edges: edges.reduce((s, e) => s + e.length, 0) / 2 }),
  };
}
