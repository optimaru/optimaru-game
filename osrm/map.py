# /// script
# requires-python = ">=3.12"
# dependencies = ["osmium==4.4.0", "osrm-bindings==26.10.0"]
# ///
"""Makes the map of Gangnam Run from an OpenStreetMap extract: the road network OSRM answers from, the places a
puzzle picks its stops from, and the shapes the board draws under them. docs/road-map.md explains every step.

    uv run osrm/map.py <south-korea.osm.pbf> [--work .cache/osrm-map]

Writes public/osrm/gangnam.roads, src/games/gangnam-run/map.json and, for the tests, src/lib/roads/native.json. The extract is OpenStreetMap data (ODbL 1.0,
https://www.openstreetmap.org/copyright), and so is everything made from it.
"""

import argparse
import gzip
import hashlib
import json
import math
import re
import subprocess
import tarfile
from pathlib import Path

import osmium

import osrm

ROOT = Path(__file__).resolve().parents[1]
RELEASE = "26.10.0"
DISTRICT = 2410520  # the boundary relation of Gangnam-gu

# What is taken out of the extract: the roads and what a place or a shape of the board is told by.
KEYS = ("highway", "natural", "waterway", "leisure", "landuse", "amenity", "railway")

# The board, a square of 5.8 km: west, south, east, north in degrees.
BOARD = (127.0165, 37.4815, 127.0821, 37.5338)
# The roads reach further than the board, so that a way that is quicker around the outside is found.
ROADS = (127.000, 37.468, 127.100, 37.545)
FIELD = 1000  # the board in the units of the page
# No place closer to the edge of the board than this, in the same units.
MARGIN = 45

# ---------------------------------------------------------------------------------------------------------
# The road network


def cut(source: Path, target: Path, box: tuple[float, float, float, float]) -> None:
    """Whole ways that have a node in the box, the nodes they need, and the relations (turn restrictions) on them."""
    west, south, east, north = box
    inside: set[int] = set()
    for o in osmium.FileProcessor(str(source), osmium.osm.NODE):
        if west <= o.location.lon <= east and south <= o.location.lat <= north:
            inside.add(o.id)
    wanted = osmium.IdTracker()
    # The outline of a big shape, the river for one, is made of ways that carry no tag of their own.
    outlines: dict[int, list[int]] = {}
    for o in osmium.FileProcessor(str(source), osmium.osm.RELATION).with_filter(osmium.filter.KeyFilter(*KEYS)):
        if o.tags.get("type") == "multipolygon":
            outlines[o.id] = [m.ref for m in o.members if m.type == "w"]
    untagged = osmium.IdTracker()
    for refs in outlines.values():
        for ref in refs:
            untagged.add_way(ref)
    ways: set[int] = set()
    # Buildings are half of the map and none of them is shown.
    for ways_filter in (osmium.filter.KeyFilter(*KEYS), untagged.id_filter()):
        for o in osmium.FileProcessor(str(source), osmium.osm.WAY).with_filter(ways_filter):
            if any(n.ref in inside for n in o.nodes):
                ways.add(o.id)
                wanted.add_way(o.id)
    for o in osmium.FileProcessor(str(source), osmium.osm.NODE).with_filter(osmium.filter.KeyFilter(*KEYS)):
        if o.id in inside:
            wanted.add_node(o.id)
    # A shape is kept whole, however far it reaches; a turn restriction with the ways it is about.
    for relation, refs in outlines.items():
        if any(ref in ways for ref in refs):
            wanted.add_relation(relation)
            for ref in refs:
                wanted.add_way(ref)
    for o in osmium.FileProcessor(str(source), osmium.osm.RELATION).with_filter(osmium.filter.KeyFilter("restriction")):
        if any(m.type == "w" and m.ref in ways for m in o.members):
            wanted.add_relation(o.id)
    write(source, target, wanted)


def write(source: Path, target: Path, wanted: osmium.IdTracker) -> None:
    """The objects of the tracker, with the nodes of its ways."""
    for o in osmium.FileProcessor(str(source), osmium.osm.WAY).with_filter(wanted.id_filter()):
        wanted.add_references(o)
    with osmium.SimpleWriter(str(target), overwrite=True) as writer:
        for o in osmium.FileProcessor(str(source)).with_filter(wanted.id_filter()):
            writer.add(o)


def prepare(extract: Path) -> Path:
    """OSRM's own preprocessing with its own car profile, on one thread, so that a second run gives the same bytes."""
    home = Path(osrm.__file__).parent
    base = extract.with_name(extract.name.removesuffix(".osm.pbf") + ".osrm")
    profile = home / "share" / "profiles" / "car.lua"
    for command in (["osrm-extract", "-t", "1", "-p", profile, extract], ["osrm-contract", "-t", "1", base]):
        subprocess.run([home / "bin" / command[0], *command[1:]], check=True, stdout=subprocess.DEVNULL)
    return base


# What a table and a route need. Lanes and bearings are for directions in words, which nobody asks for here.
BLOCKS = {
    "names": ["/common/names/*"],
    "edges": ["/common/turn_data/*"],
    "hsgr": ["/ch/connectivity_checksum", "/ch/metrics/*/contracted_graph/*", "/ch/metrics/*/exclude/0/edge_filter"],
    "properties": ["/common/properties"],
    "timestamp": ["/common/timestamp"],
    "nbg_nodes": ["/common/nbn_data/coordinates"],
    "ramIndex": ["/common/rtree/*"],
    "ebg_nodes": ["/common/ebg_node_data/*"],
    "turn_weight_penalties": ["/common/turn_penalty/weight"],
    "turn_duration_penalties": ["/common/turn_penalty/duration"],
    "geometry": ["/common/segment_data/*"],
    "datasource_names": ["/common/data_sources_names"],
    "maneuver_overrides": ["/common/maneuver_overrides/*"],
}


def pack(base: Path, target: Path) -> None:
    """One file with a head of text, "name entries bytes offset" a line, and the blocks as OSRM lays them out."""
    blocks: list[tuple[str, int, bytes]] = []
    for suffix, patterns in BLOCKS.items():
        wanted = [re.compile("^" + re.escape(p).replace(r"\*", ".*") + "$") for p in patterns]
        with tarfile.open(f"{base}.{suffix}") as tar:
            files = {m.name: tar.extractfile(m).read() for m in tar.getmembers() if m.isfile()}
        for name, data in files.items():
            path = name if name.startswith("/") else "/" + name
            if name.endswith(".meta") or not any(w.match(path) for w in wanted):
                continue
            blocks.append((path, int.from_bytes(files[name + ".meta"][:8], "little"), data))
    # The numbers of the nodes in OpenStreetMap: OSRM wants the block to exist, and no answer here mentions them.
    blocks.append(("/common/nbn_data/osm_node_ids/packed", 0, b""))
    blocks.append(("leaves", 0, Path(f"{base}.fileIndex").read_bytes()))

    def head(start: int) -> tuple[bytes, list[int]]:
        lines, offsets, at = [f"osrm-play 1 {RELEASE}"], [], start
        for name, entries, data in blocks:
            offsets.append(at)
            lines.append(f"{name} {entries} {len(data)} {at}")
            at += (len(data) + 63) // 64 * 64
        return ("\n".join(lines) + "\n\n").encode(), offsets

    start = 64 * 128
    text, offsets = head(start)
    if len(text) > start:
        raise SystemExit("the head of the packed file is longer than the room left for it")
    out = bytearray(text.ljust(start, b"\0"))
    for (_, _, data), offset in zip(blocks, offsets, strict=True):
        out.extend(b"\0" * (offset - len(out)))
        out.extend(data)
    out.extend(b"\0" * (-len(out) % 64))
    target.parent.mkdir(parents=True, exist_ok=True)
    # Compressed here, not by the host: hosts compress by the ending of a name, and this one is ours.
    target.write_bytes(gzip.compress(bytes(out), 9, mtime=0))


def native_answers(base: Path, places: list[dict]) -> dict:
    """What OSRM itself answers on this computer. The unit tests hold the WebAssembly module to it."""
    engine = osrm.OSRM(storage_config=str(base), algorithm="CH", use_shared_memory=False)
    at = [(place["at"][0] / 1e6, place["at"][1] / 1e6) for place in places]
    answers: dict = {"osrm": RELEASE}
    for approach in ("curb", "unrestricted"):
        table = engine.Table(osrm.TableParameters(coordinates=at, approaches=[approach] * len(at)))
        answers[approach] = [cell for row in table["durations"] for cell in row]
    answers["routes"] = []
    for i in range(0, len(at) - 1, 9):
        found = engine.Route(
            osrm.RouteParameters(
                coordinates=[at[i], at[i + 1]], approaches=["curb"] * 2, overview="full", geometries="geojson"
            )
        )["routes"][0]
        line = [part for point in found["geometry"]["coordinates"] for part in point]
        answers["routes"].append([i, i + 1, found["duration"], found["distance"], line])
    return answers


# ---------------------------------------------------------------------------------------------------------
# The places and the shapes

ROAD_CLASSES = {
    "trunk": 0,
    "trunk_link": 1,
    "primary": 0,
    "primary_link": 1,
    "secondary": 1,
    "tertiary": 2,
    "residential": 3,
    "living_street": 3,
    "unclassified": 3,
}
GREEN = {"leisure": ("park",), "landuse": ("forest",), "natural": ("wood",)}
# Public places by kind: the tag, and what the Korean name has to look like. Shops and firms are left out.
PLACES = {
    "station": ({"railway": ("station",)}, r"."),
    "school": ({"amenity": ("school",)}, r"(초등|중|고등)학교$"),
    "library": ({"amenity": ("library",)}, r"도서관$"),
    "post": ({"amenity": ("post_office",)}, r"우체국$"),
    "office": ({"amenity": ("townhall",)}, r"(주민센터|구청)$"),
    "police": ({"amenity": ("police",)}, r"경찰서$"),
    "fire": ({"amenity": ("fire_station",)}, r"(소방서|119안전센터)$"),
    "park": ({"leisure": ("park",)}, r"공원$"),
}

# Places whose English name in OpenStreetMap is another place's or no name at all, and one that is there twice.
LEFT_OUT = {
    "강남구립논현도서관",
    "강남구청담도서관",
    "별마당도서관",
    "책만드는도서관",
    "행복한도서관",
    "서울역삼초등학교",
    "휘문중고등학교",
}


def project(lon: float, lat: float) -> tuple[float, float]:
    west, south, east, north = BOARD
    return (lon - west) / (east - west) * FIELD, (north - lat) / (north - south) * FIELD


def simplify(points: list[tuple[float, float]], tolerance: float) -> list[tuple[float, float]]:
    """Douglas and Peucker: the fewest of the points with no other further than the tolerance from the line."""
    if len(points) < 3:
        return points
    (ax, ay), (bx, by) = points[0], points[-1]
    dx, dy = bx - ax, by - ay
    length = math.hypot(dx, dy)
    far, at = 0.0, 0
    for i, (x, y) in enumerate(points[1:-1], 1):
        d = abs(dx * (y - ay) - dy * (x - ax)) / length if length else math.hypot(x - ax, y - ay)
        if d > far:
            far, at = d, i
    if far <= tolerance:
        return [points[0], points[-1]]
    return simplify(points[: at + 1], tolerance)[:-1] + simplify(points[at:], tolerance)


def clip_ring(points: list[tuple[float, float]], low: float, high: float) -> list[tuple[float, float]]:
    """The part of a closed shape inside the square low..high (Sutherland and Hodgman)."""
    for axis, limit, keep_above in ((0, low, True), (0, high, False), (1, low, True), (1, high, False)):
        out: list[tuple[float, float]] = []
        for i, b in enumerate(points):
            a = points[i - 1]
            ia, ib = ((p[axis] >= limit) if keep_above else (p[axis] <= limit) for p in (a, b))
            if ia != ib:
                t = (limit - a[axis]) / (b[axis] - a[axis])
                out.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
            if ib:
                out.append(b)
        points = out
        if not points:
            break
    return points


def clip_line(points: list[tuple[float, float]], low: float, high: float) -> list[list[tuple[float, float]]]:
    """The stretches of a line that have a point in the square, each with the point before and after it."""
    inside = [low <= x <= high and low <= y <= high for x, y in points]
    runs: list[list[tuple[float, float]]] = []
    run: list[tuple[float, float]] = []
    for i, p in enumerate(points):
        near = inside[i] or (i > 0 and inside[i - 1]) or (i + 1 < len(points) and inside[i + 1])
        if near:
            run.append(p)
        elif run:
            runs.append(run)
            run = []
    if run:
        runs.append(run)
    return [r for r in runs if len(r) > 1]


def flat(points: list[tuple[float, float]]) -> list[int]:
    """Whole tenths of a unit, each point as its step from the one before: short numbers, which pack well."""
    out: list[int] = []
    px = py = 0
    for x, y in points:
        qx, qy = round(x * 10), round(y * 10)
        if out and qx == px and qy == py:
            continue
        out += [qx - px, qy - py]
        px, py = qx, qy
    return out


def inside_rings(lon: float, lat: float, rings: list[list[tuple[float, float]]]) -> bool:
    odd = False
    for ring in rings:
        for (ax, ay), (bx, by) in zip(ring, ring[1:], strict=False):
            if (ay > lat) != (by > lat) and lon < (bx - ax) * (lat - ay) / (by - ay) + ax:
                odd = not odd
    return odd


def english(name: str | None, kind: str) -> str | None:
    if not name or not re.fullmatch(r"[\x20-\x7e]+", name):
        return None
    name = " ".join(name.split())
    return f"{name} Station" if kind == "station" and not name.endswith("Station") else name


def shapes(extract: Path, boundary: Path) -> dict:
    district: list[list[tuple[float, float]]] = []
    for o in osmium.FileProcessor(str(boundary)).with_areas():
        if o.is_area() and not o.from_way() and o.orig_id() == DISTRICT:
            district = [[(n.lon, n.lat) for n in ring] for ring in o.outer_rings()]
    if not district:
        raise SystemExit(f"the extract has no boundary {DISTRICT}")

    roads: list[tuple[int, list[int]]] = []
    water: list[list[int]] = []
    green: list[list[int]] = []
    places: dict[str, dict] = {}

    def add_place(tags: dict, lon: float, lat: float) -> None:
        for kind, (wanted, pattern) in PLACES.items():
            if not any(tags.get(key) in values for key, values in wanted.items()):
                continue
            ko = " ".join(tags.get("name:ko", tags.get("name", "")).split())
            en = english(tags.get("name:en"), kind)
            if not ko or not en or ko in LEFT_OUT or not re.search(pattern, ko):
                return
            if kind == "station" and not ko.endswith("역"):
                ko += "역"
            x, y = project(lon, lat)
            if not (MARGIN <= x <= FIELD - MARGIN and MARGIN <= y <= FIELD - MARGIN):
                return
            if inside_rings(lon, lat, district) and ko not in places:
                places[ko] = {"kind": kind, "ko": ko, "en": en, "at": [round(lon * 1e6), round(lat * 1e6)]}
            return

    for o in osmium.FileProcessor(str(extract)).with_locations().with_areas():
        tags = dict(o.tags)
        if o.is_node():
            add_place(tags, o.location.lon, o.location.lat)
        elif o.is_way() and "highway" in tags:
            road = ROAD_CLASSES.get(tags["highway"])
            if road is None or tags.get("tunnel") == "yes":
                continue
            line = [project(n.lon, n.lat) for n in o.nodes if n.location.valid()]
            for run in clip_line(line, -10, FIELD + 10):
                roads.append((road, flat(simplify(run, 0.5))))
        elif o.is_area():
            is_water = tags.get("natural") == "water" or tags.get("waterway") == "riverbank"
            is_green = any(tags.get(key) in values for key, values in GREEN.items())
            rings = [[(n.lon, n.lat) for n in ring] for ring in o.outer_rings()]
            if rings and rings[0]:
                lons, lats = [p[0] for p in rings[0]], [p[1] for p in rings[0]]
                add_place(tags, (min(lons) + max(lons)) / 2, (min(lats) + max(lats)) / 2)
            if not (is_water or is_green):
                continue
            for ring in rings:
                shape = clip_ring([project(*p) for p in ring[:-1]], -10, FIELD + 10)
                if len(shape) < 3:
                    continue
                area = (
                    abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(shape, shape[1:] + shape[:1], strict=True))) / 2
                )
                if area < 40:
                    continue
                (water if is_water else green).append(flat(simplify([*shape, shape[0]], 0.7)[:-1]))

    roads.sort(key=lambda r: (-r[0], r[1]))
    return {
        "roads": [[line for road, line in roads if road == c] for c in range(4)],
        "water": sorted(water),
        "green": sorted(green),
        "places": sorted(places.values(), key=lambda p: (p["kind"], p["ko"])),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("extract", type=Path)
    parser.add_argument("--work", type=Path, default=ROOT / ".cache" / "osrm-map")
    options = parser.parse_args()
    options.work.mkdir(parents=True, exist_ok=True)
    extract = options.work / "gangnam.osm.pbf"
    if not extract.exists() or extract.stat().st_mtime < options.extract.stat().st_mtime:
        cut(options.extract, extract, ROADS)
    roads = ROOT / "public" / "osrm" / "gangnam.roads"
    base = prepare(extract)
    pack(base, roads)

    with osmium.io.Reader(str(options.extract)) as reader:
        date = reader.header().get("osmosis_replication_timestamp")[:10]
    target = ROOT / "src" / "games" / "gangnam-run" / "map.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    # The boundary of the district reaches beyond the roads that were cut, so it is read from the whole extract.
    boundary = options.work / "district.osm.pbf"
    if not boundary.exists():
        cut_boundary(options.extract, boundary)
    data = {
        "source": "OpenStreetMap contributors, ODbL 1.0",
        "date": date,
        "board": [round(v * 1e6) for v in BOARD],
        "roadsFile": {"bytes": roads.stat().st_size, "sha256": hashlib.sha256(roads.read_bytes()).hexdigest()},
        **shapes(extract, boundary),
    }
    target.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")
    native = ROOT / "src" / "lib" / "roads" / "native.json"
    native.parent.mkdir(parents=True, exist_ok=True)
    native.write_text(json.dumps(native_answers(base, data["places"]), separators=(",", ":")) + "\n")
    counts = {key: len(data[key]) for key in ("water", "green", "places")}
    print(f"{date}: {roads.stat().st_size} bytes of roads, {target.stat().st_size} bytes of map, {counts}")


def cut_boundary(source: Path, target: Path) -> None:
    """The boundary relation with its ways and their nodes."""
    wanted = osmium.IdTracker()
    wanted.add_relation(DISTRICT)
    for o in osmium.FileProcessor(str(source), osmium.osm.RELATION).with_filter(wanted.id_filter()):
        wanted.add_references(o)
    write(source, target, wanted)


if __name__ == "__main__":
    main()
