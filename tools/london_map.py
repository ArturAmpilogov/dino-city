"""LONDON29 WORLD: build london-map.json (same schema as map-data.json) from
OpenStreetMap, warped onto the compressed game plan of Request 23.

Fetch the extract once as OSM API tiles (Overpass was at capacity on
2026-12-14), 4 x 6 tiles over lat 51.4925..51.5095, lon -0.1470..-0.1060:
  https://api.openstreetmap.org/api/0.6/map?bbox=<lon0>,<lat0>,<lon1>,<lat1>
then: python3 tools/london_map.py <dir with t*.osm>
Map data (c) OpenStreetMap contributors, ODbL.

The game plan is compressed and the Thames is straight (x 60..150), so real
positions are moved by a thin-plate spline through the contract anchors
below (real lat/lon -> game x east, z south). Buildings keep their OSM
outlines after the warp; anything falling on a hero footprint, the river,
the park or the bridge is dropped (the hero builders draw those).
"""
import glob
import json
import math
import sys
import xml.etree.ElementTree as ET

import numpy as np

# Real (lat, lon) -> game (x, z). Real points checked against OSM node and
# way centroids in the extract (names in comments).
ANCHORS = [
    ((51.50071, -0.12455), (26, 75)),  # Elizabeth Tower (way, OSM)
    ((51.49832, -0.12537), (0, 212)),  # Victoria Tower (way)
    ((51.50093, -0.12227), (105, 48)),  # Westminster Bridge mid-span (way)
    ((51.50329, -0.11945), (153, -45)),  # London Eye hub
    ((51.50200, -0.11800), (216, -28)),  # County Hall centre (nodes)
    ((51.50581, -0.11704), (196, -205)),  # Royal Festival Hall (way)
    ((51.50184, -0.14059), (-251, -65)),  # Victoria Memorial (way)
    ((51.50135, -0.14165), (-300, -65)),  # Buckingham Palace east front
    ((51.50150, -0.12960), (-85, 20)),  # Horse Guards Rd / Birdcage Walk
    ((51.50530, -0.13000), (-85, -110)),  # Horse Guards Rd / The Mall
    ((51.50020, -0.13770), (-235, 20)),  # Birdcage Walk / Buckingham Gate
    ((51.50420, -0.13800), (-235, -110)),  # The Mall at Marlborough Road
    ((51.49941, -0.12743), (-78, 145)),  # Westminster Abbey (way)
    ((51.50330, -0.12640), (-15, -35)),  # Whitehall at Downing Street
    ((51.49850, -0.11800), (215, 170)),  # St Thomas' Hospital
    ((51.50800, -0.12810), (-40, -360)),  # Trafalgar Square (outer)
    ((51.50310, -0.11320), (390, -60)),  # Waterloo station (outer)
    ((51.49650, -0.14400), (-340, 260)),  # Victoria Street west (outer)
    ((51.49500, -0.11970), (205, 330)),  # Lambeth Palace (outer)
]
LAT0, LON0 = 51.5007, -0.1246
MX = 111320 * math.cos(math.radians(LAT0))
MZ = 110574


def metres(lat, lon):
    return (lon - LON0) * MX, -(lat - LAT0) * MZ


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


SRC = np.array([metres(*a) for a, _ in ANCHORS])
DST = np.array([b for _, b in ANCHORS], float)
warp = tps_fit(SRC, DST)

REACH = 480
# Hero and reserved areas (game coords, axis boxes, with margin). The hero
# builders and RIVER draw everything inside these.
HEROES = {
    "thames": (52, 158, -900, 900),
    "bridge-approach-w": (30, 60, 30, 66),
    "bridge-approach-e": (150, 178, 30, 66),
    "bridge-street": (-15, 60, 39, 57),
    # The spawn (contract: keep near 10,10) opens onto a cleared forecourt.
    "spawn": (-6, 34, -12, 34),
    # PALACE draws the forecourt, the Memorial and the ring road round it.
    "memorial-ring": (-300, -232, -132, 2),
    "palace": (-370, -290, -130, 0),
    "palace-forecourt": (-292, -238, -112, -18),
    "st-james-park": (-235, -85, -110, 20),
    "parliament": (-47, 58, 64, 222),
    "abbey": (-130, -50, 110, 205),
    "county-hall": (172, 258, -88, 30),
    "eye-gardens": (156, 180, -150, -20),
    "southbank-centre": (156, 262, -260, -150),
}


def in_box(x, z, box, pad=0.0):
    x0, x1, z0, z1 = box
    return x0 - pad <= x <= x1 + pad and z0 - pad <= z <= z1 + pad


def area(pts):
    """Signed like tools/build_map.py: positive is the outline order city.js
    builds walls from."""
    return 0.5 * sum(pts[i - 1][0] * pts[i][1] - pts[i][0] * pts[i - 1][1] for i in range(len(pts)))


def simplify(pts, tol):
    if len(pts) < 4:
        return pts
    def rdp(line):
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
        return rdp(line[: k + 1])[:-1] + rdp(line[k:])
    out = rdp(pts + [pts[0]])[:-1]
    return out if len(out) >= 3 else pts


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


def game(nodes, refs):
    pts = [metres(nodes[r][0], nodes[r][1]) for r in refs if r in nodes]
    if len(pts) != len(refs) or not pts:
        return None
    return [tuple(round(float(c), 1) for c in p) for p in warp(pts)]


def flat(pts):
    return [c for p in pts for c in p]


ROAD_W = {
    "motorway": 14, "trunk": 13, "primary": 12, "secondary": 10, "tertiary": 9,
    "residential": 7, "unclassified": 7, "living_street": 6, "pedestrian": 6,
}
CIVIC = {"government", "civic", "public", "palace", "cathedral", "church", "museum", "university", "hospital", "hotel", "office", "commercial"}


def main(folder):
    nodes, ways, tags = load(folder)
    buildings, roads, green, water, trees = [], [], [], [], []
    for wid, t in tags.items():
        refs = ways[wid]
        if "building" in t and refs and refs[0] == refs[-1] and t.get("building") not in ("roof", "construction"):
            pts = game(nodes, refs[:-1])
            if not pts or len(pts) < 3:
                continue
            cx = sum(p[0] for p in pts) / len(pts)
            cz = sum(p[1] for p in pts) / len(pts)
            if math.hypot(cx, cz) > REACH:
                continue
            if any(in_box(x, z, b) for b in HEROES.values() for x, z in pts):
                continue
            pts = simplify(pts, 0.6)
            a = area(pts)
            far = math.hypot(cx, cz) > 300
            if abs(a) < (90 if far else 45):
                continue
            if a < 0:
                pts.reverse()
            try:
                levels = max(1, round(float(t.get("building:levels", "").split(";")[0])))
            except ValueError:
                levels = None
            h = None
            try:
                h = float(t.get("height", "").replace("m", "").strip())
            except ValueError:
                pass
            if levels is None:
                levels = round(h / 3.6) if h else (6 if abs(a) > 600 else 5 if abs(a) > 150 else 4)
            if h is None:
                h = 3.6 * levels + 1.5
            # The plan is compressed about 2x: heights shrink less, so
            # streets keep their canyon feel without needle blocks.
            h = max(8.0, min(h * 0.72, 80.0))
            levels = max(2, min(levels, round(h / 3.6)))
            kind = t.get("building")
            if abs(a) > 9000:
                # Station sheds and the like: a low modern hall.
                h, levels, style = 14.0, 3, "modern"
            elif h > 40:
                style = "modern"
            elif kind in CIVIC or t.get("amenity") or t.get("office") or t.get("government") or (-120 < cx < 60 and cz < 64):
                style = "portland"
            else:
                style = "brick"
            entry = {"p": flat(pts), "l": levels, "s": style, "h": round(h, 1)}
            if t.get("name"):
                entry["n"] = t["name"]
            buildings.append(entry)
        elif t.get("highway") in ROAD_W:
            pts = game(nodes, refs)
            if not pts:
                continue
            # Split at the river and the hero boxes the roads cross.
            run = []
            def flush():
                if len(run) >= 2:
                    # Fewer, longer ribbon segments: the road mesh is drawn
                    # in every view, so its vertex count is budget.
                    line = rdp_open(run, 1.2)
                    if sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(line, line[1:])) >= 6:
                        roads.append({"w": ROAD_W[t["highway"]], "p": flat(line)})
            for p in pts:
                blocked = math.hypot(*p) > REACH or in_box(p[0], p[1], HEROES["thames"], -2) or any(
                    in_box(p[0], p[1], HEROES[k]) for k in ("parliament", "county-hall", "palace", "abbey", "southbank-centre", "memorial-ring")) or in_box(
                    p[0], p[1], HEROES["st-james-park"], -5)
                if blocked:
                    flush()
                    run = []
                else:
                    run.append(p)
            flush()
        elif (t.get("leisure") in ("park", "garden") or t.get("landuse") == "grass") and refs and refs[0] == refs[-1]:
            pts = game(nodes, refs[:-1])
            if not pts or len(pts) < 3:
                continue
            cx = sum(p[0] for p in pts) / len(pts)
            cz = sum(p[1] for p in pts) / len(pts)
            if math.hypot(cx, cz) > REACH or in_box(cx, cz, HEROES["thames"]) or in_box(cx, cz, HEROES["st-james-park"]):
                continue
            if any(in_box(x, z, HEROES["thames"]) or in_box(x, z, HEROES["st-james-park"], -1) for x, z in pts):
                continue
            pts = simplify(pts, 0.8)
            if abs(area(pts)) < 40:
                continue
            if area(pts) < 0:
                pts.reverse()
            green.append(flat(pts))
    for nid, (lat, lon, t) in nodes.items():
        if t.get("natural") == "tree":
            (x, z), = warp([metres(lat, lon)])
            x, z = float(x), float(z)
            if math.hypot(x, z) < REACH and not any(in_box(x, z, HEROES[k]) for k in HEROES if k != "st-james-park"):
                trees += [round(x, 1), round(z, 1)]
    # Street links the warp cannot place exactly: Bridge Street and
    # Westminster Bridge Road meet the bridge deck (z 36..60) square on,
    # the embankments run along both banks, and The Mall and Birdcage Walk
    # frame the park (Request 23 contract).
    roads += [
        {"w": 14, "p": [-12, 48, 60, 48]},
        {"w": 14, "p": [150, 48, 300, 52]},
        {"w": 12, "p": [46, 34, 46, -460]},
        {"w": 11, "p": [166, 66, 166, 330]},
        {"w": 9, "p": [166, -150, 166, -20, 176, 30]},
        {"w": 14, "p": [-232, -116, -85, -116, -40, -170]},
        {"w": 10, "p": [-232, 26, -85, 26, -45, 40]},
        {"w": 9, "p": [-80, -110, -80, 22]},
    ]
    # Buckingham Palace garden lawn behind the palace (west of PALACE's box).
    garden = [(-470, 60), (-372, 60), (-372, -170), (-470, -170)]
    if area(garden) < 0:
        garden.reverse()
    green.append(flat(garden))
    out = {"buildings": buildings, "roads": roads, "water": water, "green": green, "trees": trees}
    json.dump(out, open("london-map.json", "w"), separators=(",", ":"))
    print(len(buildings), "buildings", len(roads), "roads", len(green), "green", len(trees) // 2, "trees")
    for name, (lat, lon) in [("Elizabeth Tower", (51.50071, -0.12455)), ("Horse Guards", (51.50477, -0.12705)), ("HM Treasury", (51.50177, -0.12929)), ("Portcullis House", (51.50131, -0.12477))]:
        print(name, [round(float(c)) for c in warp([metres(lat, lon)])[0]])


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".")
