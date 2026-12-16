"""Convert the OpenStreetMap extract in tools/osm/ into map-data.json.

Coordinates become metres east (x) and south (z) of the centre of Republic
Square, Yerevan. Run from the repository root: python3 tools/build_map.py
Map data (c) OpenStreetMap contributors, ODbL.
"""
import json
import math

LAT, LON = 40.17772, 44.51262
# PLAYER-17 MAP: the play circle is 450 m (city.js PLAY_RADIUS); the city is
# drawn 50 m past it, under the edge haze, so the boundary reads as a street.
PLAY = 450
DRAW = PLAY + 50  # buildings farther than this are never visible through the fog
MX = 111320 * math.cos(math.radians(LAT))
MZ = 110574

features = json.load(open("tools/osm/features.json"))["elements"]
relations = json.load(open("tools/osm/relations.json"))["elements"]


def local(p):
    return ((p["lon"] - LON) * MX, -(p["lat"] - LAT) * MZ)


def signed_area(pts):
    return sum(
        pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1]
        for i in range(len(pts))
    ) / 2


def centroid(pts):
    return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))


def simplify(pts, tolerance, closed):
    """Douglas-Peucker. A closed ring is split at its two most distant points."""
    def reduce(line):
        if len(line) < 3:
            return line
        (ax, az), (bx, bz) = line[0], line[-1]
        length = math.hypot(bx - ax, bz - az) or 1e-9
        worst, index = 0, 0
        for i in range(1, len(line) - 1):
            d = abs((bx - ax) * (az - line[i][1]) - (ax - line[i][0]) * (bz - az)) / length
            if d > worst:
                worst, index = d, i
        if worst <= tolerance:
            return [line[0], line[-1]]
        return reduce(line[: index + 1])[:-1] + reduce(line[index:])
    if not closed:
        return reduce(pts)
    far = max(range(len(pts)), key=lambda i: math.dist(pts[0], pts[i]))
    return reduce(pts[: far + 1])[:-1] + reduce(pts[far:] + [pts[0]])[:-1]


def ring(points):
    pts = [local(p) for p in points]
    if pts[0] == pts[-1]:
        pts.pop()
    return pts


def stitch(ways):
    """Join a relation's outer ways into closed rings by matching endpoints."""
    lines = [[local(p) for p in w] for w in ways]
    rings = []
    while lines:
        line = lines.pop()
        while math.dist(line[0], line[-1]) > 0.01:
            for i, other in enumerate(lines):
                if math.dist(other[0], line[-1]) < 0.01:
                    line += lines.pop(i)[1:]
                    break
                if math.dist(other[-1], line[-1]) < 0.01:
                    line += lines.pop(i)[-2::-1]
                    break
            else:
                break
        if len(line) > 3 and math.dist(line[0], line[-1]) < 0.01:
            rings.append(line[:-1])
    return rings


def ccw(pts):
    """Counter-clockwise in map axes, like building outlines."""
    return pts if signed_area(pts) > 0 else pts[::-1]


def flat(pts):
    return [round(v, 1) for p in pts for v in p]


# Stone of the ensemble around the square, by OpenStreetMap id.
PINK_TUFF = {31664493, 482593803, 31624091, 31854855, 531981199, 416538093}
CREAM = {2983284}
TOWER = 31664493  # Government House carries the clock tower

# Floors and roof height in metres for the ensemble, where OpenStreetMap has
# no height. Approximate, from photographs; not surveyed.
KNOWN = {
    31664493: (5, 26),   # Government House, main block (tower added in city.js)
    482593803: (5, 24),  # Government House, east wing
    2983284: (6, 30),    # History Museum and National Gallery, tall storeys
    31855154: (8, 31),   # Government building No. 3
    31854855: (6, 25),   # Marriott hotel arc
    531981199: (5, 23),  # office arc on the south side
    31624091: (5, 23),   # Ministry arc on the west side
    416538093: (7, 28),  # north-west arc block
}
# Landmarks that get extra detail in city.js.
FACADE = {2983284: "gallery", 31664493: "government"}
SMALL = {"kiosk", "service", "garage", "shed", "ruins"}

buildings = []
parks = []  # park and garden rings (metres): no building stands inside one


def inside(pts, x, z):
    hit = False
    for i in range(len(pts)):
        (ax, az), (bx, bz) = pts[i], pts[i - 1]
        if (az > z) != (bz > z) and x < (bx - ax) * (z - az) / (bz - az) + ax:
            hit = not hit
    return hit


for e in features:
    if e["type"] == "way" and e.get("tags", {}).get("leisure") in ("park", "garden"):
        parks.append(ring(e["geometry"]))


def default_levels(osm_id, area, tags):
    """A plausible floor count from the footprint when OSM has none."""
    if tags.get("building") in SMALL or area < 60:
        return 1
    if tags.get("building") in ("retail", "construction"):
        return 2 if area < 400 else 3
    base = 2 if area < 150 else 3 if area < 400 else 4 if area < 900 else 5 if area < 2000 else 6
    # Stable jitter so neighbours of the same size differ.
    return max(1, base + osm_id % 3 - 1)


def add_building(osm_id, pts, tags):
    if abs(signed_area(pts)) < 30 or tags.get("building") == "roof":
        return
    if signed_area(pts) < 0:
        pts.reverse()
    pts = simplify(pts, 0.35, True)
    if len(pts) < 3 or math.hypot(*centroid(pts)) > DRAW:
        return
    # Kiosks and pavilions inside a park are the park's own detail (PARK's
    # street-life modules); the map keeps the grounds open.
    cx, cz = centroid(pts)
    if any(inside(park, cx, cz) for park in parks):
        return
    height = None
    if osm_id in KNOWN:
        levels, height = KNOWN[osm_id]
    else:
        try:
            levels = max(1, round(float(tags.get("building:levels", ""))))
        except ValueError:
            levels = default_levels(osm_id, abs(signed_area(pts)), tags)
    style = (
        "tuff" if osm_id in PINK_TUFF
        else "cream" if osm_id in CREAM
        else "modern" if levels >= 10
        else "city"
    )
    entry = {"p": flat(pts), "l": levels, "s": style}
    if height:
        entry["h"] = height
    if osm_id in FACADE:
        entry["k"] = FACADE[osm_id]
    if osm_id == TOWER:
        entry["tower"] = True
    name = tags.get("name:en")
    if name:
        entry["n"] = name
    buildings.append(entry)


roads, water, green, trees = [], [], [], []
WIDTH = {"primary": 12, "primary_link": 7, "secondary": 11, "tertiary": 9,
         "residential": 7, "pedestrian": 6, "service": 4}

for e in features:
    tags = e.get("tags", {})
    if e["type"] == "node":
        if tags.get("natural") == "tree":
            x, z = local(e)
            if math.hypot(x, z) < PLAY + 20:
                trees += [round(x, 1), round(z, 1)]
        continue
    if e["type"] != "way":
        continue
    if "building" in tags:
        add_building(e["id"], ring(e["geometry"]), tags)
    elif tags.get("highway") in WIDTH:
        pts = simplify([local(p) for p in e["geometry"]], 0.4, False)
        if min(math.hypot(*p) for p in pts) < DRAW:
            roads.append({"w": WIDTH[tags["highway"]], "p": flat(pts)})
    elif tags.get("amenity") == "fountain":
        water.append(flat(ccw(simplify(ring(e["geometry"]), 0.25, True))))
    elif tags.get("landuse") == "grass" or tags.get("leisure") in ("park", "garden"):
        pts = ring(e["geometry"])
        if len(pts) > 2 and min(math.hypot(*p) for p in pts) < DRAW:
            green.append(flat(ccw(simplify(pts, 0.4, True))))

for r in relations:
    outers = [m["geometry"] for m in r["members"] if m["role"] == "outer" and "geometry" in m]
    for pts in stitch(outers):
        add_building(r["id"], pts, r["tags"])

buildings.sort(key=lambda b: math.hypot(*centroid(list(zip(b["p"][::2], b["p"][1::2])))))
json.dump(
    {"buildings": buildings, "roads": roads, "water": water, "green": green, "trees": trees},
    open("map-data.json", "w"),
    separators=(",", ":"),
)
print(len(buildings), "buildings,", len(roads), "roads,", len(water), "fountains,",
      len(green), "greens,", len(trees) // 2, "trees")
