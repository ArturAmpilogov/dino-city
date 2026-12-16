"""Turn an OpenStreetMap API extract (map.osm) into tools/osm/features.json and
tools/osm/relations.json, in the shape Overpass `out geom` gives, so
tools/build_map.py reads it unchanged.

Fetch the extract once (one request, 1.1 km box round Republic Square):
  curl -o map.osm "https://api.openstreetmap.org/api/0.6/map?bbox=44.50604,40.17266,44.51920,40.18278"
Then: python3 tools/osm_from_api.py map.osm
Map data (c) OpenStreetMap contributors, ODbL.
"""
import json
import math
import sys
import xml.etree.ElementTree as ET

LAT, LON = 40.17772, 44.51262
REACH = 560  # metres from the centre: the 450 m play circle and its haze ring
MX = 111320 * math.cos(math.radians(LAT))
MZ = 110574

root = ET.parse(sys.argv[1] if len(sys.argv) > 1 else "map.osm").getroot()
stamp = root.find("meta")
nodes, ways = {}, {}


def tags_of(el):
    return {t.get("k"): t.get("v") for t in el.findall("tag")}


def near(lat, lon):
    return math.hypot((lon - LON) * MX, (lat - LAT) * MZ) < REACH


for n in root.findall("node"):
    nodes[n.get("id")] = (float(n.get("lat")), float(n.get("lon")), tags_of(n))


def wanted_way(t):
    return (
        "building" in t
        or "highway" in t
        or t.get("amenity") == "fountain"
        or t.get("landuse") == "grass"
        or t.get("leisure") in ("park", "garden")
    )


features = []
for n_id, (lat, lon, t) in nodes.items():
    if t.get("natural") == "tree" and near(lat, lon):
        features.append({"type": "node", "id": int(n_id), "lat": lat, "lon": lon, "tags": t})
for w in root.findall("way"):
    refs = [nd.get("ref") for nd in w.findall("nd")]
    geom = [{"lat": nodes[r][0], "lon": nodes[r][1]} for r in refs if r in nodes]
    ways[w.get("id")] = geom
    t = tags_of(w)
    if not wanted_way(t) or len(geom) < 2 or len(geom) != len(refs):
        continue
    if not any(near(p["lat"], p["lon"]) for p in geom):
        continue
    features.append({"type": "way", "id": int(w.get("id")), "tags": t, "geometry": geom})

relations = []
for r in root.findall("relation"):
    t = tags_of(r)
    if "building" not in t and t.get("leisure") not in ("park", "garden"):
        continue
    members = []
    for m in r.findall("member"):
        if m.get("type") != "way":
            continue
        entry = {"type": "way", "ref": int(m.get("ref")), "role": m.get("role")}
        if m.get("ref") in ways and ways[m.get("ref")]:
            entry["geometry"] = ways[m.get("ref")]
        members.append(entry)
    pts = [p for m in members for p in m.get("geometry", [])]
    if pts and any(near(p["lat"], p["lon"]) for p in pts):
        relations.append({"type": "relation", "id": int(r.get("id")), "tags": t, "members": members})

meta = {
    "copyright": "The data included in this document is from www.openstreetmap.org. "
    "The data is made available under ODbL.",
    "source": "api.openstreetmap.org/api/0.6/map, converted by tools/osm_from_api.py",
}
for name, elements in (("features", features), ("relations", relations)):
    json.dump(
        {"version": 0.6, "generator": "tools/osm_from_api.py", "osm3s": meta, "elements": elements},
        open(f"tools/osm/{name}.json", "w"),
        indent=1,
    )
print(len(features), "features,", len(relations), "relations")
