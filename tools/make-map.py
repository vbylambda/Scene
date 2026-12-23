"""Redraws the streets under the venues map (src/assets/map.json).

Only needed if a venue lands outside the area below, or the streets change:

    pip install pyarrow shapely
    python tools/make-map.py

The streets come from Overture Maps (https://overturemaps.org), which is built
from OpenStreetMap. Both must stay credited under the map.
"""
import collections
import json
import math
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pyarrow.compute as pc
import pyarrow.fs as pafs
import pyarrow.parquet as pq
from shapely import transform, wkb
from shapely.geometry import Polygon, box
from shapely.ops import linemerge, unary_union

RELEASE = "2026-12-16.0"  # the current ones are listed at https://docs.overturemaps.org/release-calendar/
WEST, SOUTH, EAST, NORTH = -2.645, 51.422, -2.52, 51.478
OUT = Path(__file__).parent.parent / "src/assets/map.json"

# Map units are half metres from this point, x to the east and y to the south.
LNG, LAT = -2.592, 51.455
SCALE_X, SCALE_Y = 2 * 111320 * math.cos(math.radians(LAT)), 2 * 111195

LEVELS = {"motorway": 0, "trunk": 0, "primary": 0, "secondary": 1, "tertiary": 1, "residential": 2, "unclassified": 2,
          "living_street": 2, "pedestrian": 2, "steps": 3, "footway": 3, "path": 3, "cycleway": 3}
WATER = {"river", "canal", "water", "dock", "lake", "basin", "pond", "ocean", "sea"}
# Names written on the map: every part of the city, and these smaller places. The rest are estates and the like.
PLACES = {"Old City", "Old Market", "St Jude's", "Stokes Croft", "Clifton Village", "Wapping Wharf", "Lawrence Hill", "Paintworks", "The Dings"}
WATERS = {"Floating Harbour", "River Avon", "New Cut", "River Frome", "Feeder Canal"}
GREEN = {"park", "recreation_ground", "nature_reserve", "cemetery", "grave_yard", "allotments", "golf_course"}

s3 = pafs.S3FileSystem(anonymous=True, region="us-west-2")


def fetch(theme, kind):
    """Everything of one kind that touches the area. Reads only the parts of each file that can hold some."""
    def near(group):
        edge = {}
        for c in range(group.num_columns):
            column = group.column(c)
            if column.path_in_schema.startswith("bbox."):
                edge[column.path_in_schema[5:]] = column.statistics
        return edge["xmin"].min <= EAST and edge["xmax"].max >= WEST and edge["ymin"].min <= NORTH and edge["ymax"].max >= SOUTH

    def read(path):
        file = pq.ParquetFile(s3.open_input_file(path))
        groups = [i for i in range(file.num_row_groups) if near(file.metadata.row_group(i))]
        if not groups:
            return []
        table = file.read_row_groups(groups, columns=["geometry", "bbox", "subtype", "class", "names"])
        b = table["bbox"].combine_chunks()
        across = pc.and_(pc.less(b.field("xmin"), EAST), pc.greater(b.field("xmax"), WEST))
        down = pc.and_(pc.less(b.field("ymin"), NORTH), pc.greater(b.field("ymax"), SOUTH))
        return table.filter(pc.and_(across, down)).to_pylist()

    folder = f"overturemaps-us-west-2/release/{RELEASE}/theme={theme}/type={kind}/"
    paths = [f.path for f in s3.get_file_info(pafs.FileSelector(folder)) if f.path.endswith(".parquet")]
    with ThreadPoolExecutor(12) as pool:
        return [row for rows in pool.map(read, paths) for row in rows]


def project(points):
    return (points - [LNG, LAT]) * [SCALE_X, -SCALE_Y]


def shape(row):
    return transform(wkb.loads(row["geometry"]), project)


FRAME = transform(box(WEST, SOUTH, EAST, NORTH), project)


def steps(coords):
    """Whole-number steps from each point to the next, which take less room than positions."""
    out, px, py = [], 0, 0
    for x, y in coords:
        x, y = round(x), round(y)
        if out and (x, y) == (px, py):
            continue
        out += [x - px, y - py]
        px, py = x, y
    return out


def lines(shapes, detail, shortest=0):
    merged = unary_union(shapes).intersection(FRAME)
    if merged.geom_type == "MultiLineString":
        merged = linemerge(merged)
    return [steps(p.simplify(detail).coords) for p in getattr(merged, "geoms", [merged])
            if p.geom_type == "LineString" and p.length >= shortest]


def areas(rows, classes, detail, smallest):
    shapes = [shape(r).buffer(0) for r in rows if r["class"] in classes and "Polygon" in wkb.loads(r["geometry"]).geom_type]
    joined = unary_union(shapes).intersection(FRAME).simplify(detail)
    return [[steps(ring.coords) for ring in [p.exterior, *(i for i in p.interiors if Polygon(i).area > 800)]]
            for p in getattr(joined, "geoms", [joined]) if p.geom_type == "Polygon" and p.area >= smallest]


streets, rail = collections.defaultdict(list), []
for row in fetch("transportation", "segment"):
    name, level = (row["names"] or {}).get("primary") or "", LEVELS.get(row["class"])
    if row["subtype"] == "rail" and row["class"] == "standard_gauge":
        rail.append(shape(row))
    elif row["subtype"] == "road" and level is not None and (level < 3 or name):
        streets[level, name].append(shape(row))

places = []
for row in fetch("divisions", "division"):
    name, point = (row["names"] or {}).get("primary"), shape(row)
    if FRAME.contains(point) and (row["subtype"] == "macrohood" or name in PLACES):
        places.append([name, round(point.x), round(point.y)])

water, flows = fetch("base", "water"), collections.defaultdict(list)
for row in water:
    name = (row["names"] or {}).get("primary")
    if name in WATERS and "LineString" in wkb.loads(row["geometry"]).geom_type:
        flows[name].append(shape(row))

names = sorted({name for _, name in streets if name})
where = {name: i for i, name in enumerate(names)}
roads = [[level, where.get(name, -1), line] for (level, name), shapes in sorted(streets.items())
         for line in lines(shapes, 3 if level < 3 else 4, 0 if name else 24)]

OUT.write_text(json.dumps({
    "at": [LNG, LAT], "scale": [round(SCALE_X, 2), SCALE_Y], "box": [round(n) for n in FRAME.bounds],
    "names": names, "roads": roads, "rail": lines(rail, 4, 60),
    "places": sorted(places), "flows": [[name, line] for name, shapes in sorted(flows.items()) for line in lines(shapes, 6, 200)],
    "water": areas(water, WATER, 3, 1200),
    "green": areas(fetch("base", "land_use"), GREEN, 6, 6000),
}, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
print(f"{OUT.name}: {OUT.stat().st_size // 1024} KB, {len(roads)} lines")
