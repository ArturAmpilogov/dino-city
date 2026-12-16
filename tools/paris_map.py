"""PARIS DC35 WORLD: build paris-map.json (same schema as london-map.json)
from OpenStreetMap, rotated and compressed onto the Paris game plan.

Fetch the extract once as OSM API 0.6 map tiles (2026-12-14), 4 x 4 tiles of
0.0045 deg lat x 0.0070 deg lon over lat 48.8510..48.8690, lon 2.2780..2.3060:
  https://api.openstreetmap.org/api/0.6/map?bbox=<lon0>,<lat0>,<lon1>,<lat1>
then: python3 tools/paris_map.py <dir with t*.osm>
Map data (c) OpenStreetMap contributors, ODbL.

Plan (Request 22 contract): local +x runs from the Trocadero through the
Eiffel Tower, +z to the south-west, the axis is z 48. Palais de Chaillot's
parvis lands at x -180, the tower at x 245, the Seine is straightened to
x 60..150 with the Pont d'Iena on the axis. A similarity through the parvis
and the tower (scale about 0.69) does most of it; a thin-plate spline through
the river anchors straightens the Seine, with a ring of identity anchors far
out so the warp stays local.

Paris' OSM buildings are cadastral parcels (3800 in the extract). Parcels
sharing an edge are merged into groups of up to MAX_GROUP square metres so a
block reads as continuous Haussmann frontage, keeps a London-sized building
count, and still breaks block by block.
"""
import glob
import json
import math
import sys
import xml.etree.ElementTree as ET

import numpy as np

LAT0, LON0 = 48.8600, 2.2920
MX = 111320 * math.cos(math.radians(LAT0))
MZ = 111200


def metres(lat, lon):
    """Real metres, x east, z south, about (LAT0, LON0)."""
    return (lon - LON0) * MX, -(lat - LAT0) * MZ


# Landmarks (lat, lon), checked against the extract: the parvis between the
# Chaillot wings (Place du Trocadero pedestrian ways), the tower (way
# 5013364 centroid), the Pont d'Iena (way 184263889, ends at the quays),
# Passerelle Debilly (way 183944559) and Pont de Bir-Hakeim (way 183602168).
PARVIS = (48.86205, 2.28850)
EIFFEL = (48.85826, 2.29450)
IENA_N = (48.8601788, 2.2911360)  # right-bank abutment
IENA_S = (48.8594390, 2.2930106)  # left-bank abutment
DEBILLY = (48.86248, 2.29698)
BIRHAKEIM = (48.85558, 2.28770)

P0 = np.array(metres(*PARVIS))
P1 = np.array(metres(*EIFFEL))
G0 = np.array([-180.0, 48.0])
G1 = np.array([245.0, 48.0])
_d = P1 - P0
SCALE = float(np.linalg.norm(G1 - G0) / np.linalg.norm(_d))
UX = _d / np.linalg.norm(_d)  # real direction of game +x
UZ = np.array([-UX[1], UX[0]])  # 90 degrees clockwise on the map: south-west


def similar(pts):
    pts = np.asarray(pts, float) - P0
    return np.stack([pts @ UX, pts @ UZ], axis=1) * SCALE + G0


def tps_fit(src, dst):
    n = len(src)

    def U(r):
        with np.errstate(divide="ignore", invalid="ignore"):
            v = r * r * np.log(r)
        return np.nan_to_num(v)

    K = U(np.linalg.norm(src[:, None] - src[None], axis=2))
    P = np.hstack([np.ones((n, 1)), src])
    A = np.zeros((n + 3, n + 3))
    A[:n, :n] = K + np.eye(n) * 1e-3
    A[:n, n:] = P
    A[n:, :n] = P.T
    b = np.zeros((n + 3, 2))
    b[:n] = dst
    w = np.linalg.solve(A, b)

    def warp(pts):
        pts = np.asarray(pts, float)
        r = np.linalg.norm(pts[:, None] - src[None], axis=2)
        return U(r) @ w[:n] + np.hstack([np.ones((len(pts), 1)), pts]) @ w[n:]

    return warp


def _anchors():
    pairs = [
        (PARVIS, (-180, 48)),
        (EIFFEL, (245, 48)),
        (IENA_N, (60, 48)),
        (IENA_S, (150, 48)),
        (DEBILLY, (105, -262)),
        (BIRHAKEIM, (105, 425)),
    ]
    src = [similar([metres(*a)])[0] for a, _ in pairs]
    dst = [b for _, b in pairs]
    # Identity ring far out keeps the warp local to the river.
    for k in range(16):
        a = 2 * math.pi * k / 16
        p = (900 * math.cos(a), 48 + 900 * math.sin(a))
        src.append(p)
        dst.append(p)
    return np.array(src, float), np.array(dst, float)


SRC, DST = _anchors()
_tps = tps_fit(SRC, DST)

# PARIS INFILL 37 BLOCKS: the tower end of the Champ de Mars. The gardens
# beside the tower are wider in OSM than the game's tower grounds (z -38..134),
# which left 25 m of bare paving between the grounds and the first streets
# (Allee Paul Deschanel north-east, Allee Leon Bourgeois south-west). Near the
# tower only (x < 300, fading out by x 300 and in from the quay), pull those
# allees and the blocks behind them in toward the grounds. Avenue de la
# Bourdonnais (z -106) and Avenue de Suffren (z 206) are fixed points, so the
# avenues stay straight; the blocks between them deepen slightly.
FLANK_NE = ((-106.0, -106.0), (-66.0, -50.0), (-38.0, -38.0))
FLANK_SW = ((134.0, 134.0), (161.0, 145.0), (206.0, 206.0))


def _smooth(e0, e1, x):
    t = min(1.0, max(0.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def _piecewise(z, pts):
    for (a, fa), (b, fb) in zip(pts, pts[1:]):
        if a <= z <= b:
            return fa + (fb - fa) * (z - a) / (b - a)
    return z


def flank(pts):
    out = np.array(pts, float)
    for p in out:
        w = _smooth(158.0, 176.0, p[0]) * (1.0 - _smooth(268.0, 300.0, p[0]))
        if w <= 0:
            continue
        z = p[1]
        if -106 < z < -38:
            p[1] = z + w * (_piecewise(z, FLANK_NE) - z)
        elif 134 < z < 206:
            p[1] = z + w * (_piecewise(z, FLANK_SW) - z)
    return out


def warp(real_pts):
    return flank(_tps(similar(real_pts)))


REACH = 480
# Hero and reserved areas (game coordinates, axis boxes x0, x1, z0, z1).
HEROES = {
    "gardens": (-255, 32, -105, 201),
    # The Seine (RIVER x 50..160) and the straight quays either side of it.
    "seine": (35, 175, -900, 900),
    "champ": (160, 450, -38, 134),
    # LIFE's forecourt between the gardens and the bridge, left clear.
    "forecourt": (-30, 50, -20, 72),
}


def in_box(x, z, box, pad=0.0):
    x0, x1, z0, z1 = box
    return x0 - pad <= x <= x1 + pad and z0 - pad <= z <= z1 + pad


def hero(x, z, pad=0.0):
    return any(in_box(x, z, b, pad) for b in HEROES.values())


def area(pts):
    return 0.5 * sum(pts[i - 1][0] * pts[i][1] - pts[i][0] * pts[i - 1][1] for i in range(len(pts)))


def rdp_open(line, tol):
    if len(line) < 3:
        return line
    (ax, az), (bx, bz) = line[0], line[-1]
    L = math.hypot(bx - ax, bz - az) or 1e-9
    best, k = 0, 0
    for i in range(1, len(line) - 1):
        d = abs((bx - ax) * (az - line[i][1]) - (ax - line[i][0]) * (bz - az)) / L
        if d > best:
            best, k = d, i
    if best <= tol:
        return [line[0], line[-1]]
    return rdp_open(line[: k + 1], tol)[:-1] + rdp_open(line[k:], tol)


def simplify(pts, tol):
    if len(pts) < 4:
        return pts
    # Split the ring at the point farthest from the first one, so neither
    # open half starts and ends at the same point.
    k = max(range(len(pts)), key=lambda i: (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2)
    a = rdp_open(pts[: k + 1], tol)
    b = rdp_open(pts[k:] + [pts[0]], tol)
    out = a[:-1] + b[:-1]
    return out if len(out) >= 3 else pts


def simplify_pinned(pts, fixed, tol):
    """simplify(), but vertices flagged in `fixed` (party-wall nodes shared
    with a neighbouring parcel) are kept, so both sides of a shared wall
    simplify to the same line and neighbouring blocks never overlap."""
    keys = [i for i, f in enumerate(fixed) if f]
    if len(keys) < 2:
        return simplify(pts, tol)
    n, out = len(pts), []
    for a, b in zip(keys, keys[1:] + [keys[0] + n]):
        chain = [pts[i % n] for i in range(a, b + 1)]
        out += rdp_open(chain, tol)[:-1]
    return out if len(out) >= 3 else pts


def load(folder):
    nodes, ways, tags = {}, {}, {}
    for f in sorted(glob.glob(folder + "/t*.osm")):
        root = ET.parse(f).getroot()
        for n in root.findall("node"):
            t = {x.get("k"): x.get("v") for x in n.findall("tag")}
            nodes[n.get("id")] = (float(n.get("lat")), float(n.get("lon")), t)
        for w in root.findall("way"):
            ways[w.get("id")] = [nd.get("ref") for nd in w.findall("nd")]
            tags[w.get("id")] = {x.get("k"): x.get("v") for x in w.findall("tag")}
    return nodes, ways, tags


# DC41 BLOCK: Paris maps many whole blocks (the Kleber / Raymond Poincare
# wedge off Place du Trocadero, most of Passy and Chaillot) as building
# multipolygon relations, not ways. Their outer rings are read as parcels;
# courtyards (inner rings) are filled, so each block is one solid frontage.
# The Palais de Chaillot is the GARDENS lane's own model.
REL_SKIP = {"6826569"}


def load_relations(folder):
    """Building relations: {id: (tags, [(way id, role), ...])}, members merged across tiles."""
    rels = {}
    for f in sorted(glob.glob(folder + "/t*.osm")):
        for r in ET.parse(f).getroot().findall("relation"):
            t = {x.get("k"): x.get("v") for x in r.findall("tag")}
            if "building" not in t or r.get("id") in REL_SKIP:
                continue
            entry = rels.setdefault(r.get("id"), (t, []))
            for m in r.findall("member"):
                key = (m.get("ref"), m.get("role"))
                if m.get("type") == "way" and key not in entry[1]:
                    entry[1].append(key)
    return rels


def outer_rings(members, ways):
    """Join a relation's outer ways end to end into closed rings of node ids."""
    segs = [list(ways[w]) for w, role in members if role == "outer" and w in ways and ways[w]]
    out = []
    while segs:
        cur = segs.pop(0)
        while cur[0] != cur[-1]:
            for i, s in enumerate(segs):
                if s[0] == cur[-1]:
                    cur += s[1:]
                elif s[-1] == cur[-1]:
                    cur += s[::-1][1:]
                elif s[-1] == cur[0]:
                    cur = s + cur[1:]
                elif s[0] == cur[0]:
                    cur = s[::-1] + cur[1:]
                else:
                    continue
                segs.pop(i)
                break
            else:
                break
        if cur[0] == cur[-1] and len(cur) > 3:
            out.append(cur)
    return out


def game(nodes, refs):
    if not refs or any(r not in nodes for r in refs):
        return None
    pts = warp([metres(nodes[r][0], nodes[r][1]) for r in refs])
    return [(round(float(x), 2), round(float(z), 2)) for x, z in pts]


def flat(pts):
    return [round(c, 1) for p in pts for c in p]


ROAD_W = {
    "motorway": 14, "trunk": 14, "primary": 13, "secondary": 11, "tertiary": 9,
    "residential": 7, "unclassified": 7, "living_street": 6, "pedestrian": 6,
}
CIVIC = {"government", "civic", "public", "museum", "university", "hospital", "school", "church", "cathedral", "hotel"}
# Ground, entresol and five storeys under a mansard: the classic R+5+combles.
MAX_GROUP = 600  # game m^2 per merged frontage group
SKIP = {"roof", "construction", "kiosk", "shed", "garage", "garages", "hut", "tower", "transportation", "train_station"}


class DSU:
    def __init__(self):
        self.p = {}

    def find(self, a):
        self.p.setdefault(a, a)
        while self.p[a] != a:
            self.p[a] = self.p[self.p[a]]
            a = self.p[a]
        return a


def clip_half(pts, axis, value, keep_below):
    """Sutherland-Hodgman clip of a polygon by the line coord[axis] = value."""
    inside = (lambda p: p[axis] <= value) if keep_below else (lambda p: p[axis] >= value)
    out = []
    for i in range(len(pts)):
        a, b = pts[i - 1], pts[i]
        if inside(b):
            if not inside(a):
                t = (value - a[axis]) / (b[axis] - a[axis])
                out.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
            out.append(b)
        elif inside(a):
            t = (value - a[axis]) / (b[axis] - a[axis])
            out.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
    return out


def clip_out_of(pts, box):
    """Cut a polygon off the box along the box side it crosses least (a block
    that only grazes a hero area keeps the rest of its frontage)."""
    x0, x1, z0, z1 = box
    best = None
    for axis, value, below in ((0, x0, True), (0, x1, False), (1, z0, True), (1, z1, False)):
        c = clip_half(pts, axis, value, below)
        if len(c) >= 3 and (best is None or abs(area(c)) > abs(area(best))):
            best = c
    return best


def outline_of(polys, pos):
    """Outer boundary of edge-adjacent rings (each a list of node ids, CCW in
    game axes). Shared edges cancel; the loop with the largest area is kept
    (the longest one by node count can be a courtyard)."""
    edges = {}
    for ring in polys:
        for i in range(len(ring)):
            a, b = ring[i], ring[(i + 1) % len(ring)]
            if a == b:
                continue
            if (b, a) in edges:
                del edges[(b, a)]
            else:
                edges[(a, b)] = True
    nxt = {}
    for a, b in edges:
        if a in nxt:
            return None  # pinched vertex: give up, keep parcels apart
        nxt[a] = b
    loops, seen = [], set()
    for start in nxt:
        if start in seen:
            continue
        loop, a = [], start
        while a not in seen and a in nxt:
            seen.add(a)
            loop.append(a)
            a = nxt[a]
        if a == start:
            loops.append(loop)
        else:
            return None
    return max(loops, key=lambda loop: area([pos(r) for r in loop])) if loops else None


def main(folder):
    nodes, ways, tags = load(folder)
    gpos = {}

    def gp(ref):
        if ref not in gpos:
            lat, lon, _ = nodes[ref]
            x, z = warp([metres(lat, lon)])[0]
            gpos[ref] = (float(x), float(z))
        return gpos[ref]

    # ---- buildings: parcels -> merged groups --------------------------------
    parcels = []
    sources = [(wid, t, ways[wid]) for wid, t in tags.items()]
    seen_rings = {frozenset(ways[wid]) for wid, t in tags.items() if "building" in t}
    for rid, (t, members) in load_relations(folder).items():
        for k, refs in enumerate(outer_rings(members, ways)):
            if frozenset(refs) not in seen_rings:
                sources.append(("r%s.%d" % (rid, k), t, refs))
    for wid, t, refs in sources:
        if "building" not in t or t.get("building") in SKIP or not refs or refs[0] != refs[-1]:
            continue
        ring = refs[:-1]
        if len(ring) < 3 or any(r not in nodes for r in ring):
            continue
        pts = [gp(r) for r in ring]
        cx = sum(p[0] for p in pts) / len(pts)
        cz = sum(p[1] for p in pts) / len(pts)
        if math.hypot(cx, cz) > REACH:
            continue
        a = area(pts)
        if a < 0:
            ring = ring[::-1]
            a = -a
        if a < 6:
            continue
        try:
            levels = max(1, round(float(t.get("building:levels", "").split(";")[0])))
        except ValueError:
            levels = None
        civic = t.get("building") in CIVIC or bool(t.get("amenity") or t.get("tourism") or t.get("office"))
        parcels.append({"id": wid, "ring": ring, "a": a, "l": levels, "c": civic, "n": t.get("name"), "kind": t.get("building")})
    print(len(parcels), "parcels in reach")
    node_owners = {}
    for i, p in enumerate(parcels):
        for r in p["ring"]:
            node_owners.setdefault(r, set()).add(i)

    def party_walls(ring):
        """Party-wall nodes (shared with another parcel). Keeping them all
        makes both sides of a wall identical; pinning only the wall ends
        still let RDP pick different points per side (13 m2 of overlap)."""
        o = [node_owners[r] for r in ring]
        n = len(o)
        return [len(o[k]) > 1 for k in range(n)]
    # Adjacency by shared edges.
    edge_owner = {}
    for i, p in enumerate(parcels):
        r = p["ring"]
        for k in range(len(r)):
            edge_owner.setdefault(frozenset((r[k], r[(k + 1) % len(r)])), []).append(i)
    dsu = DSU()
    size = {i: p["a"] for i, p in enumerate(parcels)}
    order = sorted(edge_owner.items(), key=lambda kv: min(parcels[i]["a"] for i in kv[1]))
    for _, owners in order:
        if len(owners) != 2:
            continue
        a, b = dsu.find(owners[0]), dsu.find(owners[1])
        if a == b:
            continue
        la, lb = parcels[owners[0]]["l"], parcels[owners[1]]["l"]
        if la and lb and abs(la - lb) > 2:
            continue
        if parcels[owners[0]]["c"] != parcels[owners[1]]["c"]:
            continue
        if size[a] + size[b] > MAX_GROUP:
            continue
        dsu.p[b] = a
        size[a] += size[b]
    groups = {}
    for i in range(len(parcels)):
        groups.setdefault(dsu.find(i), []).append(i)

    buildings = []

    def emit(members, ring):
        """Add one building; False when a merged group should be emitted
        parcel by parcel instead (its outline lost area, or it reaches into a
        hero area)."""
        pts = [gp(r) for r in ring]
        whole = sum(parcels[m]["a"] for m in members)
        if len(members) > 1 and area(pts) < 0.85 * whole:
            return False
        pts = simplify_pinned(pts, party_walls(ring), 1.0)
        if len(pts) < 3:
            return True
        if area(pts) < 0:
            pts.reverse()
        if any(hero(x, z) for x, z in pts):
            if len(members) > 1:
                return False
            # A single parcel that grazes a hero area keeps the part outside.
            for box in HEROES.values():
                if len(pts) >= 3 and any(in_box(x, z, box) for x, z in pts):
                    pts = clip_out_of(pts, (box[0] - 0.6, box[1] + 0.6, box[2] - 0.6, box[3] + 0.6)) or []
            if len(pts) < 3 or any(hero(x, z) for x, z in pts) or area(pts) < 0.35 * whole:
                return True
            pts = [(round(x, 2), round(z, 2)) for x, z in pts]
        a = area(pts)
        cx = sum(p[0] for p in pts) / len(pts)
        cz = sum(p[1] for p in pts) / len(pts)
        far = math.hypot(cx, cz) > 320
        if a < (70 if far else 35):
            return True
        ms = [parcels[m] for m in members]
        lv = [m["l"] for m in ms if m["l"]]
        levels = round(sum(lv) / len(lv)) if lv else 7
        civic = any(m["c"] for m in ms)
        name = next((m["n"] for m in ms if m["n"]), None)
        # OSM Paris counts the mansard as levels; the wall stops under it.
        walls = max(2, levels - 1 if levels >= 6 else levels)
        h_real = 4.6 + 3.05 * (walls - 1)
        h = max(8.0, min(h_real * 0.8, 30.0))
        if a > 6000 or levels >= 12:
            style, h = "modern", min(max(h, 14.0), 34.0)
        else:
            style = "haussmann"
        entry = {"p": flat(pts), "l": max(2, min(walls, round((h - 3.7) / 2.45) + 1)), "s": style, "h": round(h, 1)}
        if civic and style != "modern":
            entry["k"] = "civic"
        if name:
            entry["n"] = name
        buildings.append(entry)
        return True

    for members in groups.values():
        if len(members) == 1:
            emit(members, parcels[members[0]]["ring"])
            continue
        ring = outline_of([parcels[m]["ring"] for m in members], gp)
        if not (ring and len(ring) >= 3 and emit(members, ring)):
            for m in members:
                emit([m], parcels[m]["ring"])

    # ---- roads, green, trees ------------------------------------------------
    roads, green, water, trees = [], [], [], []
    for wid, t in tags.items():
        refs = ways[wid]
        hw = t.get("highway")
        if hw in ROAD_W and t.get("area") != "yes" and not t.get("tunnel") and t.get("layer", "0") in ("0", "1"):
            pts = game(nodes, refs)
            if not pts:
                continue
            run = []

            def flush():
                if len(run) >= 2:
                    line = rdp_open(run, 1.0)
                    if sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(line, line[1:])) >= 6:
                        roads.append({"w": ROAD_W[hw], "p": flat(line)})

            for p in pts:
                if math.hypot(*p) > REACH or hero(p[0], p[1], 3):
                    flush()
                    run = []
                else:
                    run.append(p)
            flush()
        elif (t.get("leisure") in ("park", "garden", "pitch") or t.get("landuse") == "grass") and refs and refs[0] == refs[-1]:
            pts = game(nodes, refs[:-1])
            if not pts or len(pts) < 3:
                continue
            cx = sum(p[0] for p in pts) / len(pts)
            cz = sum(p[1] for p in pts) / len(pts)
            if math.hypot(cx, cz) > REACH or any(hero(x, z) for x, z in pts):
                continue
            pts = simplify(pts, 0.8)
            if abs(area(pts)) < 30:
                continue
            if area(pts) < 0:
                pts.reverse()
            green.append(flat(pts))
    kept = []
    for nid, (lat, lon, t) in nodes.items():
        if t.get("natural") != "tree":
            continue
        (x, z), = warp([metres(lat, lon)])
        x, z = float(x), float(z)
        if math.hypot(x, z) > REACH or hero(x, z, 1):
            continue
        # The compression packs the street rows; keep one tree per 5.5 m.
        if any((x - a) ** 2 + (z - b) ** 2 < 30 for a, b in kept[-40:]):
            continue
        kept.append((x, z))
    # No street tree on a carriageway (the tower-end pull packs the allee rows).
    segs = []
    for r in roads:
        q = r["p"]
        for i in range(0, len(q) - 2, 2):
            segs.append((q[i], q[i + 1], q[i + 2], q[i + 3], r["w"] / 2 + 0.8))

    def on_road(x, z):
        for ax, az, bx, bz, h in segs:
            if min(ax, bx) - h > x or max(ax, bx) + h < x or min(az, bz) - h > z or max(az, bz) + h < z:
                continue
            dx, dz = bx - ax, bz - az
            t = max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz or 1e-9)))
            if math.hypot(x - ax - t * dx, z - az - t * dz) < h:
                return True
        return False

    for x, z in kept:
        pulled = 158 <= x <= 300 and (-106 < z < -38 or 134 < z < 206)
        if not (pulled and on_road(x, z)):
            trees += [round(x, 1), round(z, 1)]
    # Quays the warp cannot place square to the straightened Seine: Avenue
    # de New York on the right bank, Quai Branly on the left, each broken
    # where the forecourt and the tower's grounds take over.
    roads += [
        {"w": 12, "p": [42, -470, 42, -24]},
        {"w": 12, "p": [42, 76, 42, 470]},
        {"w": 12, "p": [168, -470, 168, -42]},
        {"w": 12, "p": [168, 138, 168, 470]},
    ]
    # Trim building faces that graze a carriageway: cut along the kerb line
    # (the road's edge plus 0.3 m) when the cut keeps most of the block.
    def kerb_trim(pts):
        for r in roads:
            q, h = r["p"], r["w"] / 2 + 0.3
            for i in range(0, len(q) - 2, 2):
                ax, az, bx, bz = q[i], q[i + 1], q[i + 2], q[i + 3]
                L = math.hypot(bx - ax, bz - az)
                if L < 1e-6:
                    continue
                nx, nz = -(bz - az) / L, (bx - ax) / L
                # Only where the polygon lies along this segment.
                along = [((x - ax) * (bx - ax) + (z - az) * (bz - az)) / L for x, z in pts]
                if max(along) < 0 or min(along) > L:
                    continue
                side = [(x - ax) * nx + (z - az) * nz for x, z in pts]
                cx = sum(side) / len(side)
                sgn = 1 if cx >= 0 else -1
                pen = h - min(sgn * v for v in side)
                if pen <= 0.3:
                    continue
                if min(sgn * v for v in side) < -h:
                    continue  # the road runs through it: leave to the overlap report
                # Rotate into the segment's frame, clip, rotate back.
                loc = [(((x - ax) * nx + (z - az) * nz) * sgn, (x - ax) * (bx - ax) / L + (z - az) * (bz - az) / L) for x, z in pts]
                cut = clip_half(loc, 0, h, False)
                if len(cut) < 3 or abs(area(cut)) < 0.75 * abs(area(loc)):
                    continue
                pts = [(round(ax + sgn * u * nx + v * (bx - ax) / L, 2), round(az + sgn * u * nz + v * (bz - az) / L, 2)) for u, v in cut]
        return pts

    for bld in buildings:
        q = bld["p"]
        pts = kerb_trim([(q[i], q[i + 1]) for i in range(0, len(q), 2)])
        if area(pts) < 0:
            pts.reverse()
        bld["p"] = flat(pts)

    # DC41 BLOCK: no street tree inside a building (the relation blocks cover a few).
    def in_poly(x, z, f):
        c = False
        for i in range(0, len(f), 2):
            ax, az, bx, bz = f[i - 2], f[i - 1], f[i], f[i + 1]
            if (az > z) != (bz > z) and x < (bx - ax) * (z - az) / (bz - az) + ax:
                c = not c
        return c

    boxes = [(min(b["p"][0::2]), max(b["p"][0::2]), min(b["p"][1::2]), max(b["p"][1::2]), b["p"]) for b in buildings]
    trees = [c for i in range(0, len(trees), 2) for c in trees[i:i + 2]
             if not any(x0 <= trees[i] <= x1 and z0 <= trees[i + 1] <= z1 and in_poly(trees[i], trees[i + 1], f) for x0, x1, z0, z1, f in boxes)]
    out = {"buildings": buildings, "roads": roads, "water": water, "green": green, "trees": trees}
    json.dump(out, open("paris-map.json", "w"), separators=(",", ":"))
    import collections
    print(len(buildings), "buildings", collections.Counter(b["s"] for b in buildings), len(roads), "roads", len(green), "green", len(trees) // 2, "trees")
    for name, ll in [("parvis", PARVIS), ("eiffel", EIFFEL), ("iena N", IENA_N), ("iena S", IENA_S), ("debilly", DEBILLY), ("bir-hakeim", BIRHAKEIM), ("Ecole Militaire", (48.85204, 2.30386)), ("Palais d'Iena", (48.86379, 2.29204))]:
        print(name, [round(float(c)) for c in warp([metres(*ll)])[0]])


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".")
