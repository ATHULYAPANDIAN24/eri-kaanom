"""The 3D city on the page: every building's outline, height and first year, the streets, and the sea.

Outlines come from Overture Maps. The first year and the height come from Google's Open Buildings 2.5D Temporal
(2016 to 2023), read at 4 m. Inside lakes the outlines are traced from that same yearly map at 1 m, because the
newest buildings there are often on no open map yet. All of it is cut into map squares that the page loads as it
flies over them.
"""
import collections
import concurrent.futures as cf
import math
import re
import time

import numpy as np
import rasterio
import shapely
from rasterio.enums import Resampling
from rasterio.features import shapes
from rasterio.transform import from_origin
from rasterio.windows import from_bounds
from scipy import ndimage

from . import area, buildings, history, lakes, overture, state

SQUARE = 14                                    # map zoom of one square, about 2.4 km wide
UNITS = 4096                                   # steps across a square: 0.6 m
YEARS = list(buildings.YEARS)
HEIGHT, PRESENCE = 2, 3                        # bands of Google's map
FINE = 4                                       # metres per cell for the whole city
SITE_PLAN = 1500                               # square metres: a shape this big that no year shows is a plan, not a building


# ---------------------------------------------------------------------------------------------- Google's yearly map

def _window(tiles, box, cell):
    """(height in half metres, presence 0-250) of one year inside `box` (metres), `cell` metres per value."""
    x0, y0, x1, y1 = box
    height = np.zeros(((y1 - y0) // cell, (x1 - x0) // cell), np.uint8)
    presence = np.zeros_like(height)
    for url, (left, low, right, top) in tiles:
        a0, a1 = x0 + cell * max(0, math.ceil((left - x0) / cell)), x0 + cell * min(height.shape[1], math.floor((right - x0) / cell))
        b0, b1 = y0 + cell * max(0, math.ceil((low - y0) / cell)), y0 + cell * min(height.shape[0], math.floor((top - y0) / cell))
        if a1 <= a0 or b1 <= b0:
            continue
        for wait in (1, 2, 4, None):
            try:
                with rasterio.open(url) as src:
                    h, p = src.read([HEIGHT, PRESENCE], window=from_bounds(a0, b0, a1, b1, src.transform), masked=True,
                                    out_shape=(2, (b1 - b0) // cell, (a1 - a0) // cell), resampling=Resampling.average).filled(0)
                break
            except rasterio.errors.RasterioError:
                if wait is None:
                    raise
                time.sleep(wait)
        here = slice((y1 - b1) // cell, (y1 - b0) // cell), slice((a0 - x0) // cell, (a1 - x0) // cell)
        height[here] = np.maximum(height[here], (np.clip(h, 0, 125) * 2).round().astype(np.uint8))
        presence[here] = np.maximum(presence[here], (np.clip(p, 0, 1) * 250).round().astype(np.uint8))
    return height, presence


def whole_city(year):
    """One year of the whole map area at 4 m."""
    tiles = list(buildings.tiles(year))
    height = np.zeros(((area.Y1 - area.Y0) // FINE, (area.X1 - area.X0) // FINE), np.uint8)
    presence = np.zeros_like(height)
    strips = [(area.X0, y, area.X1, min(y + 5320, area.Y1)) for y in range(area.Y0, area.Y1, 5320)]
    with cf.ThreadPoolExecutor(8) as pool:
        for box, (h, p) in zip(strips, pool.map(lambda b: _window(tiles, b, FINE), strips)):
            rows = slice((area.Y1 - box[3]) // FINE, (area.Y1 - box[1]) // FINE)
            height[rows], presence[rows] = h, p
    return height, presence


def first_year(presence):
    """`presence`: one row per building, one column per year, 0-1. Returns (index of the first year, never seen).

    The best single step from "not there" to "there". Index 0 means it was there from the first year on.
    """
    best, when = np.full(len(presence), np.inf), np.zeros(len(presence), np.uint8)
    for k in range(presence.shape[1]):
        after = presence[:, k:].mean(1)
        before = presence[:, :k].mean(1) if k else np.zeros(len(presence))
        miss = ((presence[:, k:] - after[:, None]) ** 2).sum(1) + ((presence[:, :k] - before[:, None]) ** 2).sum(1)
        better = (miss < best) & ((k == 0) | ((after - before >= .25) & (before <= .4) & (after >= .4)))
        best[better], when[better] = miss[better], k
    return when, presence.max(1) < .25


def year_code(when):
    """What a tile stores: 17 = there by 2017, then 18 to 23. Google's 2016 map is weaker, so 2016 and 2017 count as one."""
    return np.maximum(np.asarray(YEARS)[when] - 2000, 17).astype(np.uint8)


# ---------------------------------------------------------------------------------------------- outlines

def outlines():
    """Every building on the open map: (ring in degrees, year code, height in half metres), lakes left out."""
    import pyarrow.compute as pc
    import pyarrow.dataset as ds
    west, south, east, north = area.degrees_box()
    side = lambda name: pc.field('bbox', name)
    where = (side('xmin') < east) & (side('xmax') > west) & (side('ymin') < north) & (side('ymax') > south)
    folder = f'{overture.BUCKET}/release/{overture.latest_release()}/theme=buildings/type=building/'
    raw = ds.dataset(folder, filesystem=overture._s3(), format='parquet').to_table(columns=['geometry'], filter=where)
    ring = shapely.from_wkb(raw['geometry'].to_numpy(zero_copy_only=False))
    ring = np.where(shapely.get_type_id(ring) == 6, shapely.get_geometry(ring, 0), ring)
    middle = shapely.centroid(ring)
    x, y = map(np.asarray, area.to_metres(shapely.get_x(middle), shapely.get_y(middle)))
    size = shapely.area(ring) * 110_600 * 108_500
    keep = (x > area.X0 + 8) & (x < area.X1 - 8) & (y > area.Y0 + 8) & (y < area.Y1 - 8) & (size >= 15)
    lake = state.Cells.load().lake
    keep[keep] &= lake[((area.Y1 - y[keep]) // area.CELL).astype(int), ((x[keep] - area.X0) // area.CELL).astype(int)] == 0
    ring, x, y, size = ring[keep], x[keep], y[keep], size[keep]

    col, row = (x - area.X0) / FINE - .5, (area.Y1 - y) / FINE - .5
    seen, tall = np.zeros((len(ring), len(YEARS)), np.float32), np.zeros((len(ring), len(YEARS)), np.float32)
    for k, year in enumerate(YEARS):
        height, presence = whole_city(year)
        look = lambda grid: ndimage.map_coordinates(grid, (row, col), np.float32, order=1, mode='nearest')
        seen[:, k], tall[:, k] = look(presence) / 250, look(height)
        print('city', year, round(float((presence > 125).mean()), 4), flush=True)
    when, never = first_year(seen)
    good = ~never | (size < SITE_PLAN)
    high = np.where(seen[:, -1] > .3, tall[:, -1], tall[:, -2])
    return shapely.simplify(ring[good], 4e-6), year_code(when[good]), high[good].clip(5, 250).astype(np.uint8)


def traced(lake_shapes, had_buildings):
    """Buildings inside lakes, traced at 1 m: [(polygon in metres, year code, height, lake)]."""
    tiles = {y: list(buildings.tiles(y)) for y in YEARS}

    def box(shape):
        x0, y0, x1, y1 = (int(v) for v in shape.bounds)
        return x0 - 6, y0 - 6, x1 + 7, y1 + 7
    jobs = [(i, y) for i in had_buildings for y in YEARS]
    seen = collections.defaultdict(dict)
    out = []
    with cf.ThreadPoolExecutor(28) as pool:
        for (i, y), got in zip(jobs, pool.map(lambda j: _window(tiles[j[1]], box(lake_shapes[j[0]]), 1), jobs)):
            seen[i][y] = got
            if y == YEARS[-1]:
                out += trace(lake_shapes[i], box(lake_shapes[i]), seen.pop(i), i)
    return out


def trace(shape, box, by_year, lake):
    """One lake. A shape that nearly fills its tightest rectangle becomes that rectangle: buildings have straight walls."""
    height, last = by_year[YEARS[-1]]
    label, count = ndimage.label(last > 115)
    if not count:
        return []
    ids = np.arange(1, count + 1)
    seen = np.stack([ndimage.mean(by_year[y][1], label, ids) for y in YEARS], 1) / 250
    when, never = first_year(seen)
    high = ndimage.median(height, label, ids)
    out = []
    for ring, i in shapes(label.astype(np.int32), mask=label > 0, transform=from_origin(box[0], box[3], 1, 1)):
        part, k = shapely.Polygon(ring['coordinates'][0]), int(i) - 1
        if part.area < 25 or never[k] or not shape.contains(part.representative_point()):
            continue
        tight = part.minimum_rotated_rectangle
        part = tight if part.area > .72 * tight.area else part.simplify(2)
        out.append((part, int(year_code(when[k:k + 1])[0]), int(np.clip(high[k], 5, 250)), lake))
    return out


# ---------------------------------------------------------------------------------------------- map squares

def on_square(lon, lat, z=SQUARE):
    """Position in squares: 1234.5 is the middle of square 1234."""
    return (lon + 180) / 360 * 2 ** z, (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * 2 ** z


def pack(corners, years, heights, in_lake):
    """One square of buildings as bytes. `corners`: a list of (n, 2) whole-number arrays, in steps from the square's corner.

    Little-endian: 'ERI1', number of buildings, number of in-lake entries; then first corners (int16 x 2),
    in-lake pairs (uint16 building, uint16 lake), corner counts (uint8), years (uint8), heights (uint8, half metres),
    and the way from each corner to the next (int8 x 2).
    """
    first, count, steps = [], [], []
    for ring in corners:
        step = np.diff(ring, axis=0)
        cuts = np.maximum(1, np.ceil(np.abs(step).max(1) / 127).astype(int))            # long walls go in several steps
        if cuts.max(initial=1) > 1:
            points = [ring[0]] + [np.round(a + (b - a) * j / n).astype(int) for a, b, n in zip(ring, ring[1:], cuts) for j in range(1, n + 1)]
            ring = np.array(points)
            step = np.diff(ring, axis=0)
        if len(ring) > 250:
            continue
        first.append(ring[0])
        count.append(len(ring))
        steps.append(step)
    assert len(first) == len(corners), 'a building with too many corners'
    return b''.join([
        b'ERI1', np.array([len(corners), len(in_lake)], '<u4').tobytes(), np.array(first, '<i2').tobytes(),
        np.array(in_lake, '<u2').tobytes(), np.array(count, np.uint8).tobytes(), np.array(years, np.uint8).tobytes(),
        np.array(heights, np.uint8).tobytes(), np.concatenate(steps).astype(np.int8).tobytes()])


def squares(rings, years, heights, lake):
    """Sort buildings into squares: yields (column, row, bytes)."""
    middle = shapely.centroid(rings)
    col, row = (np.floor(v).astype(int) for v in on_square(shapely.get_x(middle), shapely.get_y(middle)))
    points, owner = shapely.get_coordinates(shapely.get_exterior_ring(rings), return_index=True)
    px, py = on_square(points[:, 0], points[:, 1])
    px, py = np.round((px - col[owner]) * UNITS).astype(int), np.round((py - row[owner]) * UNITS).astype(int)
    start = np.searchsorted(owner, np.arange(len(rings) + 1))
    order = np.lexsort((years, row, col))
    for (c, r), group in _groups(order, col, row):
        corners, kept = [], []
        for i in group:
            ring = np.column_stack([px[start[i]:start[i + 1] - 1], py[start[i]:start[i + 1] - 1]])
            ring = ring[np.any(ring != np.roll(ring, 1, 0), 1)]
            if 3 <= len(ring) <= 200 and np.abs(ring).max() < 30_000:
                corners.append(ring)
                kept.append(i)
        yield c, r, pack(corners, years[kept], heights[kept], [(k, lake[i]) for k, i in enumerate(kept) if lake[i]])


def _groups(order, col, row):
    key = np.column_stack([col[order], row[order]])
    edges = np.flatnonzero(np.any(np.diff(key, axis=0) != 0, 1)) + 1
    for part in np.split(order, edges):
        yield (int(col[part[0]]), int(row[part[0]])), part


def save_buildings():
    facts, homes = state.read('lakes.json'), state.read('homes.json')
    lake_shapes = {f['id']: lakes.to_grid(shapely.geometry.shape(f['geometry'])) for f in state.read_web('outlines.json')['features']}
    had = [f['id'] for k, f in enumerate(facts) if max(homes[y][k] for y in homes) >= 1]
    inside = traced(lake_shapes, had)
    rings, years, heights = outlines()
    rings = np.concatenate([rings, lakes.to_map(np.array([b[0] for b in inside]))])
    years = np.concatenate([years, np.array([b[1] for b in inside], np.uint8)])
    heights = np.concatenate([heights, np.array([b[2] for b in inside], np.uint8)])
    lake = np.concatenate([np.zeros(len(rings) - len(inside), np.uint16), np.array([b[3] for b in inside], np.uint16)])
    folder = state.WEB / 'city'
    folder.mkdir(parents=True, exist_ok=True)
    names, size = [], 0
    for c, r, data in squares(rings, years, heights, lake):
        (folder / f'{c}-{r}.bin').write_bytes(data)
        names.append(f'{c}-{r}')
        size += len(data)
    for old in folder.glob('*.bin'):
        if old.stem not in names:
            old.unlink()
    state.write(state.WEB / 'city.json', {'zoom': SQUARE, 'units': UNITS, 'squares': sorted(names)})
    print('city:', len(rings), 'buildings,', len(inside), 'inside lakes,', len(names), 'squares,', round(size / 1e6, 1), 'MB')


# ---------------------------------------------------------------------------------------------- streets

MAIN = {'motorway': 1, 'trunk': 1, 'primary': 2, 'secondary': 3}
SMALL = {'tertiary': 4, 'residential': 5, 'living_street': 5, 'unclassified': 5, 'unknown': 6, 'service': 6}


def _varint(n):
    out = bytearray()
    while n > 127:
        out.append(n & 127 | 128)
        n >>= 7
    out.append(n)
    return bytes(out)


def _part(number, data):
    return _varint(number << 3 | 2) + _varint(len(data)) + data


def vector_square(lines, name='streets'):
    """A Mapbox vector tile with one layer of lines. `lines`: [(array of whole-number points, rank, street name)]."""
    values, tags, body = [], {}, b''

    def tag(v):
        if v not in tags:
            tags[v] = len(values)
            values.append(_part(1, v.encode()) if isinstance(v, str) else _varint(5 << 3) + _varint(v))
        return tags[v]
    zigzag = lambda n: _varint((n << 1) ^ (n >> 63))
    for points, rank, street in lines:
        steps = np.diff(points, axis=0, prepend=[[0, 0]]).tolist()
        shape = _varint(1 << 3 | 1) + zigzag(steps[0][0]) + zigzag(steps[0][1]) + _varint(len(steps) - 1 << 3 | 2)
        shape += b''.join(zigzag(a) + zigzag(b) for a, b in steps[1:])
        marks = _varint(0) + _varint(tag(rank)) + (_varint(1) + _varint(tag(street)) if street else b'')
        body += _part(2, _part(2, marks) + _varint(3 << 3) + _varint(2) + _part(4, shape))
    layer = _varint(15 << 3) + _varint(2) + _part(1, name.encode()) + body + _part(3, b'rank') + _part(3, b'name')
    return _part(3, layer + b''.join(_part(4, v) for v in values) + _varint(5 << 3) + _varint(UNITS))


def save_streets():
    raw = overture.rows('transportation', 'segment', ['geometry', 'subtype', 'class', 'names'])
    raw = [r for r in raw if r['subtype'] == 'road' and (r['class'] in MAIN or r['class'] in SMALL)]
    line = shapely.from_wkb([r['geometry'] for r in raw])
    rank = np.array([MAIN.get(r['class']) or SMALL[r['class']] for r in raw])
    names = [re.sub(r'\s+', ' ', lakes.names(r['names'])[0]).strip() for r in raw]
    west, south, east, north = area.degrees_box()

    main = collections.defaultdict(list)
    for g, k, n in zip(line, rank, names):
        if k <= 3:
            main[int(k), n].append(g)
    features = []
    for (k, n), parts in sorted(main.items()):
        joined = shapely.simplify(shapely.line_merge(shapely.union_all(parts)), 7e-5).intersection(shapely.box(west, south, east, north))
        lines = [g for g in getattr(joined, 'geoms', [joined]) if g.geom_type == 'LineString' and g.length > 1e-3]
        if lines:
            features.append({'type': 'Feature', 'properties': {'rank': k, 'name': n},
                             'geometry': {'type': 'MultiLineString', 'coordinates': [[[round(a, 4), round(b, 4)] for a, b in g.coords] for g in lines]}})
    state.write(state.WEB / 'roads.json', {'type': 'FeatureCollection', 'features': features})

    folder = state.WEB / 'streets'
    folder.mkdir(parents=True, exist_ok=True)
    bounds = shapely.bounds(line)
    c0, r1 = on_square(bounds[:, 0], bounds[:, 1])
    c1, r0 = on_square(bounds[:, 2], bounds[:, 3])
    inside = collections.defaultdict(list)
    for i in range(len(line)):
        for c in range(int(c0[i]), int(c1[i]) + 1):
            for r in range(int(r0[i]), int(r1[i]) + 1):
                inside[c, r].append(i)
    (left, top), (right, low) = ([int(v) for v in on_square(*p)] for p in ((west, north), (east, south)))
    count = size = 0
    edge = shapely.box(-64, -64, UNITS + 64, UNITS + 64)
    for c, r in ((c, r) for c in range(left, right + 1) for r in range(top, low + 1)):      # empty squares get a file too
        members = inside[c, r]
        together = collections.defaultdict(list)
        for i in members:
            together[int(rank[i]), names[i]].append(line[i])
        found = []
        for (k, n), parts in sorted(together.items()):
            local = shapely.transform(shapely.union_all(parts) if n else shapely.MultiLineString(parts), lambda p: np.column_stack(
                [(v - o) * UNITS for v, o in zip(on_square(p[:, 0], p[:, 1]), (c, r))]))
            joined = shapely.simplify(shapely.line_merge(local), 1.5).intersection(edge)
            for g in getattr(joined, 'geoms', [joined]):
                if g.geom_type == 'LineString' and not g.is_empty:
                    points = np.round(shapely.get_coordinates(g)).astype(int)
                    points = points[np.r_[True, np.any(np.diff(points, axis=0) != 0, 1)]]
                    if len(points) > 1:
                        found.append((points, k, n))
        data = vector_square(found)
        (folder / f'{c}-{r}.pbf').write_bytes(data)
        count, size = count + 1, size + len(data)
    print('streets:', len(raw), 'pieces,', count, 'squares,', round(size / 1e6, 1), 'MB; main roads', len(features))


# ---------------------------------------------------------------------------------------------- the sea

def save_sea():
    """The Bay of Bengal: water on the newest land map that touches the map's east edge, drawn on past the edge."""
    year = history.land_years()[-1]
    with rasterio.open(f'/vsicurl/{history.LAND}44P_{year}.tif') as src:
        water = src.read(1, window=from_bounds(*area.BOUNDS, src.transform), out_shape=(area.ROWS, area.COLS), boundless=True, fill_value=1) == 1
    label, _ = ndimage.label(ndimage.binary_opening(water, iterations=4))
    edge = np.bincount(label[:, -20:].ravel())
    edge[0] = 0
    sea = ndimage.binary_closing(np.pad(label == edge.argmax(), 8, mode='edge'), iterations=5)[8:-8, 8:-8]
    parts = [shapely.geometry.shape(s) for s, v in shapes(sea.astype(np.uint8), mask=sea, transform=lakes.GRID) if v]
    shape = max(parts, key=lambda p: p.area)
    shape = shapely.Polygon(shape.exterior).simplify(25).buffer(0)
    out = lakes.to_map(shape)
    out = shapely.union_all([out, shapely.box(80.335, 12.55, 81.4, 13.5)]).buffer(2e-4).simplify(1e-4)
    out = max(getattr(out, 'geoms', [out]), key=lambda p: p.area)
    state.write(state.WEB / 'sea.json', {'type': 'Polygon', 'coordinates': [[[round(a, 5), round(b, 5)] for a, b in out.exterior.coords]]})
    print('sea:', year, len(out.exterior.coords), 'corners')
